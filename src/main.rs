// Qalam (бывшая «Диктовка»): зажмите (или нажмите один раз) клавишу и говорите — текст печатается в активное окно.
// Распознавание: tinyasr (узбекская модель, режим Mixed + перепроверка русских фраз русской моделью).
mod engine;
mod overlay;
mod catalog;
mod settings;
mod sounds_sets;
mod updater;
mod perms;
mod i18n;
use i18n::tr;

use std::sync::atomic::Ordering;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use core_foundation::base::TCFType;
use core_foundation::runloop::{CFRunLoop, kCFRunLoopCommonModes, kCFRunLoopDefaultMode};
use core_graphics::event::{
    CGEvent, CGEventFlags, CGEventTap, CGEventTapLocation, CGEventTapOptions, CGEventTapPlacement, CGEventType,
    CallbackResult, EventField,
};
use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use settings::{CAPTURE, Lang, data_dir, home, key_name};
use tao::event::{Event, StartCause};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::platform::macos::{ActivationPolicy, EventLoopExtMacOS, EventLoopWindowTargetExtMacOS};
use tray_icon::TrayIconBuilder;
use tao::event::WindowEvent;
use tray_icon::menu::accelerator::{Accelerator, Code, Modifiers};
use tray_icon::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};

const SETTINGS_HTML: &str = include_str!("settings.html");

/// Окно настроек: обычное окно macOS с веб-страницей внутри (settings.html).
struct SettingsWin {
    window: tao::window::Window,
    web: wry::WebView,
}

fn activate_app() {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};
    unsafe {
        if let Some(cls) = AnyClass::get(c"NSApplication") {
            let app: *mut AnyObject = msg_send![cls, sharedApplication];
            if !app.is_null() {
                let _: () = msg_send![app, activateIgnoringOtherApps: true];
            }
        }
    }
}

/// Всё, что показывает окно настроек, одной строкой JSON.
fn state_json(status: &str, state: &str) -> String {
    let s = settings::get();
    let presets: Vec<_> = settings::PRESETS
        .iter()
        .map(|&c| serde_json::json!({ "code": c, "name": key_name(settings::preset(c)) }))
        .collect();
    serde_json::json!({
        "status": status,
        "state": state,
        "key_name": key_name(s.key),
        "key_code": s.key.code,
        "capturing": CAPTURE.load(Ordering::SeqCst),
        "presets": presets,
        "lang": s.lang.code(),
        "theme": s.theme.code(),
        "uz_script": s.uz_script.code(),
        "catalog": catalog::json(),
        "update": updater::json(),
        "perms": perms::json(&perms::check()),
        "perm_seq": PERM_SEQ.load(Ordering::SeqCst),
        "perm_seen": PERM_SEEN.load(Ordering::SeqCst),
        "ui": i18n::code(),
        "wizard": WIZARD.load(Ordering::SeqCst),
        "live": s.live,
        "sounds": s.sounds,
        "autostart": s.autostart,
        "dict": settings::dictionary().join("\n"),
        "history": settings::history(),
    })
    .to_string()
}

/// Растёт каждый раз, когда окно нужно открыть на странице «Разрешения».
/// Окно настроек открыто мастером разрешений (закроется само, когда всё дано).
static WIZARD: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// Назначение клавиши: нажатый модификатор ждёт отпускания (код клавиши; 0 — нет).
static CAPTURE_MOD: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
const APP_MENU_TEXTS: [&str; 8] =
    ["Закрыть окно", "Выйти", "Отменить", "Повторить действие", "Вырезать", "Скопировать", "Вставить", "Выбрать все"];
static PERM_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
/// До какого номера окно уже показало страницу «Разрешения».
static PERM_SEEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

const MAGIC: i64 = 0x44494b54; // метка наших собственных нажатий, чтобы не реагировать на них
const TYPE_EVERY: Duration = Duration::from_millis(150);
const TAIL: Duration = Duration::from_millis(250); // дописать хвост после отпускания клавиши
const TAP: Duration = Duration::from_millis(350); // короче — это «нажал один раз»: запись продолжается до следующего нажатия
const ESC: i64 = 53;

#[derive(Debug)]
enum Key {
    /// время нажатия/отпускания берётся в момент события, а не когда его прочитал поток записи
    Down(Instant),
    Up(Instant),
    Cancel,
    Escape,
}

#[derive(Debug, Clone)]
enum Ui {
    Loading,
    Idle,
    Recording,
    Working,
    NoPermission,
    Error,
    Level(f32),
    Menu(String),
    Ipc(String),
    KeyChanged,
    LangsChanged,
    HistoryChanged,
    /// разрешения изменились (проверяются раз в секунду)
    Perms(perms::Perms),
    /// закрыть мастер разрешений после «Всё готово»
    WizardDone,
}

unsafe extern "C" {
    fn CGPreflightListenEventAccess() -> bool;
    fn CGRequestListenEventAccess() -> bool;
    fn CGPreflightPostEventAccess() -> bool;
    fn CGRequestPostEventAccess() -> bool;
    fn CGEventTapIsEnabled(tap: core_foundation::mach_port::CFMachPortRef) -> bool;
    fn CGEventTapEnable(tap: core_foundation::mach_port::CFMachPortRef, enable: bool);
}

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn AXIsProcessTrusted() -> bool;
    fn AXUIElementCreateSystemWide() -> *const std::ffi::c_void;
    fn AXUIElementCopyAttributeValue(
        e: *const std::ffi::c_void,
        attr: core_foundation::string::CFStringRef,
        out: *mut *const std::ffi::c_void,
    ) -> i32;
    fn AXUIElementCopyParameterizedAttributeValue(
        e: *const std::ffi::c_void,
        attr: core_foundation::string::CFStringRef,
        param: *const std::ffi::c_void,
        out: *mut *const std::ffi::c_void,
    ) -> i32;
    fn AXUIElementGetPid(e: *const std::ffi::c_void, pid: *mut i32) -> i32;
    fn AXUIElementSetMessagingTimeout(e: *const std::ffi::c_void, t: f32) -> i32;
    fn AXValueGetValue(v: *const std::ffi::c_void, ty: u32, out: *mut std::ffi::c_void) -> bool;
    fn AXValueCreate(ty: u32, val: *const std::ffi::c_void) -> *const std::ffi::c_void;
    fn AXUIElementCreateApplication(pid: i32) -> *const std::ffi::c_void;
    fn AXUIElementSetAttributeValue(
        e: *const std::ffi::c_void,
        attr: core_foundation::string::CFStringRef,
        v: *const std::ffi::c_void,
    ) -> i32;
}

/// pid программы на переднем плане.
fn front_pid() -> Option<i32> {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};
    // поток записи — не главный, у него нет своего autorelease pool
    objc2::rc::autoreleasepool(|_| unsafe {
        let cls = AnyClass::get(c"NSWorkspace")?;
        let ws: *mut AnyObject = msg_send![cls, sharedWorkspace];
        if ws.is_null() {
            return None;
        }
        let app: *mut AnyObject = msg_send![ws, frontmostApplication];
        if app.is_null() {
            return None;
        }
        let pid: i32 = msg_send![app, processIdentifier];
        (pid > 0).then_some(pid)
    })
}

/// Что стоит прямо перед курсором в активном поле: Some(Some(c)) — символ, Some(None) — начало поля,
/// None — программа не сообщает. Плюс pid активной программы.
fn char_before_cursor() -> (Option<Option<char>>, Option<i32>) {
    use core_foundation::base::{CFRelease, CFTypeRef};
    use core_foundation::string::CFString;
    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Range {
        loc: isize,
        len: isize,
    }
    const RANGE: u32 = 4; // kAXValueTypeCFRange
    unsafe {
        let fp = front_pid();
        let sys = match fp {
            Some(p) => {
                let app = AXUIElementCreateApplication(p);
                if !app.is_null() {
                    // Electron-программы (Claude, Slack, VS Code…) включают доступность только по просьбе
                    let a = CFString::from_static_string("AXManualAccessibility");
                    let _ = AXUIElementSetAttributeValue(
                        app,
                        a.as_concrete_TypeRef(),
                        core_foundation::boolean::CFBoolean::true_value().as_concrete_TypeRef() as *const _,
                    );
                }
                app
            }
            None => AXUIElementCreateSystemWide(),
        };
        if sys.is_null() {
            return (None, fp);
        }
        AXUIElementSetMessagingTimeout(sys, 0.25);
        let mut el: *const std::ffi::c_void = std::ptr::null();
        let a = CFString::from_static_string("AXFocusedUIElement");
        let ok = AXUIElementCopyAttributeValue(sys, a.as_concrete_TypeRef(), &mut el) == 0 && !el.is_null();
        CFRelease(sys as CFTypeRef);
        if !ok {
            return (None, fp);
        }
        let mut pid = 0;
        let pid = (AXUIElementGetPid(el, &mut pid) == 0).then_some(pid).or(fp);
        let mut res = None;
        let mut rv: *const std::ffi::c_void = std::ptr::null();
        let a = CFString::from_static_string("AXSelectedTextRange");
        if AXUIElementCopyAttributeValue(el, a.as_concrete_TypeRef(), &mut rv) == 0 && !rv.is_null() {
            let mut r = Range::default();
            if AXValueGetValue(rv, RANGE, &mut r as *mut Range as *mut _) {
                if r.loc <= 0 {
                    res = Some(None);
                } else {
                    let q = Range { loc: r.loc - 1, len: 1 };
                    let qv = AXValueCreate(RANGE, &q as *const Range as *const _);
                    if !qv.is_null() {
                        let mut sv: *const std::ffi::c_void = std::ptr::null();
                        let a = CFString::from_static_string("AXStringForRange");
                        if AXUIElementCopyParameterizedAttributeValue(el, a.as_concrete_TypeRef(), qv, &mut sv) == 0
                            && !sv.is_null()
                        {
                            let st = CFString::wrap_under_create_rule(sv as core_foundation::string::CFStringRef);
                            res = Some(st.to_string().chars().last());
                        }
                        CFRelease(qv as CFTypeRef);
                    }
                }
            }
            CFRelease(rv as CFTypeRef);
        }
        CFRelease(el as CFTypeRef);
        (res, pid)
    }
}

/// Последняя надиктовка: когда закончилась и в какой программе. Нужна, чтобы вторая надиктовка подряд
/// не слипалась с первой, если программа не сообщает, что стоит перед курсором.
struct LastDictation {
    at: Instant,
    pid: Option<i32>,
    last: Option<char>,
    /// закончилась законченным предложением (точку в конце мы не печатали)
    sentence: bool,
}
static LAST_DICTATION: Mutex<Option<LastDictation>> = Mutex::new(None);
/// Идёт запись (для Esc).
static RECORDING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Пользователь что-то напечатал или щёлкнул — курсор мог уйти, прошлую надиктовку больше не учитываем.
fn forget_last_dictation() {
    if let Ok(mut g) = LAST_DICTATION.try_lock() {
        *g = None;
    }
}

/// Что поставить перед новой надиктовкой: "", " " или ". " (если прошлое предложение закончено,
/// а точки нет — ставим точку, новое предложение начнётся с заглавной).
fn lead_in() -> &'static str {
    let (before, pid) = char_before_cursor();
    let g = LAST_DICTATION.lock().unwrap();
    let same_app = |d: &LastDictation| d.pid.is_some() && d.pid == pid;
    // курсор стоит сразу после нашей прошлой надиктовки, и она была законченным предложением
    let after_ours = |c: Option<char>| {
        g.as_ref().is_some_and(|d| {
            d.sentence
                && same_app(d)
                && d.at.elapsed() < Duration::from_secs(30 * 60)
                && (c.is_none() || c == d.last)
        })
    };
    let r = match before {
        Some(Some(c)) if c.is_alphanumeric() && after_ours(Some(c)) => ". ",
        Some(Some(c)) if c.is_whitespace() || "([{«\"'„“/-".contains(c) => "",
        Some(Some(_)) => " ",
        Some(None) => "",
        // программа не сообщает, что перед курсором: прошлая надиктовка считается «перед курсором»,
        // только если с тех пор не было ни нажатий клавиш, ни щелчков мышью (LAST_DICTATION тогда сброшен)
        None if after_ours(None) && g.as_ref().is_some_and(|d| d.at.elapsed() < Duration::from_secs(120)) => ". ",
        None => {
            if g.as_ref().is_some_and(|d| d.at.elapsed() < Duration::from_secs(120) && same_app(d)) { " " } else { "" }
        }
    };
    log(&format!("before cursor: {before:?}, lead-in {r:?}"));
    r
}

/// Первая буква — заглавная.
fn capitalize(s: &str) -> String {
    let mut c = s.chars();
    match c.next() {
        Some(f) => f.to_uppercase().chain(c).collect(),
        None => String::new(),
    }
}

pub(crate) fn log(msg: &str) {
    use std::io::Write;
    let path = home().join("Library/Logs/Qalam.log");
    // журнал не растёт бесконечно: больше 1 МБ — старый уходит в Qalam.log.old
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > 1_000_000) {
        let _ = std::fs::rename(&path, path.with_extension("log.old"));
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let _ = writeln!(f, "[{t}] {msg}");
    }
}

fn play_file(path: &std::path::Path) {
    let _ = std::process::Command::new("afplay").arg("-v").arg("0.5").arg(path).spawn();
}

/// Звук начала (start=true) или конца записи из выбранного набора.
fn play_set(start: bool) {
    if settings::get().sounds {
        play_file(&sounds_sets::file("click", start));
    }
}

fn play(sound: &str) {
    if !settings::get().sounds {
        return;
    }
    // свои звуки Qalam лежат в приложении (Contents/Resources/Sounds), иначе системные
    let own = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent()?.parent().map(|c| c.join(format!("Resources/Sounds/{sound}.wav"))))
        .filter(|p| p.exists());
    let path = match own {
        Some(p) => p.to_string_lossy().into_owned(),
        None => format!("/System/Library/Sounds/{sound}.aiff"),
    };
    let _ = std::process::Command::new("afplay").arg("-v").arg("0.5").arg(path).spawn();
}

/// Первая строка меню значка: состояние, а в покое — и клавиша диктовки.
fn status_text(u: &Ui) -> String {
    match u {
        Ui::Idle => format!("{}{}", tr("Qalam готов · "), key_name(settings::get().key)),
        _ => title_of(u).1.to_string(),
    }
}

fn main() {
    settings::migrate_old_data();
    let _ = std::fs::create_dir_all(data_dir());
    settings::ensure_dictionary();
    settings::apply_autostart(settings::get().autostart);

    let mut event_loop = EventLoopBuilder::<Ui>::with_user_event().build();
    event_loop.set_activation_policy(ActivationPolicy::Accessory); // без значка в Dock
    let proxy = event_loop.create_proxy();

    let menu_proxy = proxy.clone();
    MenuEvent::set_event_handler(Some(Arc::new(move |e: MenuEvent| {
        let _ = menu_proxy.send_event(Ui::Menu(e.id.0.clone()));
    })));

    let (key_tx, key_rx) = channel::<Key>();
    let wp = proxy.clone();
    std::thread::spawn(move || worker(key_rx, move |u| {
        let _ = wp.send_event(u);
    }));
    let pp = proxy.clone();
    std::thread::spawn(move || {
        let mut prev = None;
        loop {
            let p = perms::check();
            if prev != Some(p) {
                log(&format!("permissions: {p:?}"));
                prev = Some(p);
                if pp.send_event(Ui::Perms(p)).is_err() {
                    return;
                }
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    });
    let kp = proxy.clone();
    std::thread::spawn(move || key_listener(key_tx, move |u| {
        let _ = kp.send_event(u);
    }));

    // меню значка: состояние, быстрый выбор языка, окно настроек
    let s = settings::get();
    let status = MenuItem::with_id("status", tr("Загрузка модели…"), false, None);
    let lang_menu = Submenu::with_id("langs", format!("{}{}", tr("Язык: "), s.lang.name()), true);
    let lang_items: std::rc::Rc<std::cell::RefCell<Vec<CheckMenuItem>>> = Default::default();
    let open_settings = MenuItem::with_id(
        "settings",
        tr("Настройки…"),
        true,
        Some(Accelerator::new(Modifiers::META, Code::Comma)),
    );
    // показывается в меню, только когда какого-то разрешения нет
    let perms_item = MenuItem::with_id("perms", tr("⚠️ Дать разрешения…"), true, None);
    let menu = Menu::new();
    let mut perms_shown = false;
    let quit = MenuItem::with_id("quit", tr("Выйти из Qalam"), true, None);
    // главное меню приложения (видно, пока открыто окно настроек)
    let app_items: Vec<PredefinedMenuItem> = vec![
        PredefinedMenuItem::close_window(Some(tr(APP_MENU_TEXTS[0]))),
        PredefinedMenuItem::quit(Some(tr(APP_MENU_TEXTS[1]))),
        PredefinedMenuItem::undo(Some(tr(APP_MENU_TEXTS[2]))),
        PredefinedMenuItem::redo(Some(tr(APP_MENU_TEXTS[3]))),
        PredefinedMenuItem::cut(Some(tr(APP_MENU_TEXTS[4]))),
        PredefinedMenuItem::copy(Some(tr(APP_MENU_TEXTS[5]))),
        PredefinedMenuItem::paste(Some(tr(APP_MENU_TEXTS[6]))),
        PredefinedMenuItem::select_all(Some(tr(APP_MENU_TEXTS[7]))),
    ];
    let mut edit_menu: Option<Submenu> = None;
    let mut langs_sig = String::new();
    let refresh_langs = {
        let lang_menu = lang_menu.clone();
        let lang_items = lang_items.clone();
        move || {
            // встроенные языки + скачанные
            let cur = settings::get().lang;
            lang_menu.set_text(format!("{}{}", tr("Язык: "), cur.name()));
            let mut items = lang_items.borrow_mut();
            for it in items.drain(..) {
                let _ = lang_menu.remove(&it);
            }
            let mut langs: Vec<Lang> = Lang::ALL.to_vec();
            let mut dl: Vec<Lang> =
                catalog::ITEMS.iter().filter(|i| catalog::path(i.file).is_some()).map(|i| Lang::Dl(i.code)).collect();
            dl.sort_by_key(|l| l.name());
            langs.extend(dl);
            for l in langs {
                let it = CheckMenuItem::with_id(format!("lang:{}", l.code()), l.name(), true, l == cur, None);
                let _ = lang_menu.append(&it);
                items.push(it);
            }
        }
    };
    refresh_langs();

    let mut tray = None;
    let mut ov: Option<overlay::Overlay> = None;
    let mut last = Ui::Loading;
    let mut win: Option<SettingsWin> = None;
    let mut perms_now: Option<perms::Perms> = None;
    let mut wizard = false; // окно открыто мастером разрешений (закроется само, когда всё готово)
    let ipc_proxy = proxy.clone();
    event_loop.run(move |event, target, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::NewEvents(StartCause::Init) => {
                let _ = menu.append_items(&[
                    &status,
                    &PredefinedMenuItem::separator(),
                    &lang_menu,
                    &open_settings,
                    &PredefinedMenuItem::separator(),
                    &quit,
                ]);
                // Главное меню приложения: без него в окне настроек не работают ⌘C, ⌘V, ⌘A.
                let app_menu = Menu::new();
                let first = Submenu::with_items("Qalam", true, &[&app_items[0], &app_items[1]]);
                let edit = Submenu::with_items(
                    tr("Правка"),
                    true,
                    &[
                        &app_items[2],
                        &app_items[3],
                        &PredefinedMenuItem::separator(),
                        &app_items[4],
                        &app_items[5],
                        &app_items[6],
                        &app_items[7],
                    ],
                );
                if let (Ok(f), Ok(e)) = (first, edit) {
                    let _ = app_menu.append_items(&[&f, &e]);
                    app_menu.init_for_nsapp();
                    std::mem::forget(app_menu);
                    edit_menu = Some(e);
                }
                tray = TrayIconBuilder::new()
                    .with_menu(Box::new(menu.clone()))
                    .with_icon_templated(tray_icon(MENU_TPL))
                    .with_tooltip("Qalam")
                    .build()
                    .ok();
                if let Some(tr) = &tray {
                    set_tray(tr, &last);
                }
                ov = overlay::Overlay::new(target);
                if ov.is_none() {
                    log("overlay window not created");
                }
            }
            Event::UserEvent(Ui::Level(l)) => {
                if let Some(o) = &mut ov {
                    o.level(l);
                }
            }
            Event::UserEvent(Ui::LangsChanged) => {
                // удалили выбранный язык — вернуться к смешанному
                if let Lang::Dl(c) = settings::get().lang {
                    if catalog::find(c).and_then(|i| catalog::path(i.file)).is_none()
                        && !catalog::state().lock().unwrap().contains_key(catalog::find(c).map(|i| i.file).unwrap_or(""))
                    {
                        settings::update(|s| s.lang = Lang::Mixed);
                    }
                }
                // пока идёт скачивание, сюда приходит каждые 0,4 с — меню значка
                // перестраивать только когда список скачанных языков правда изменился
                let sig = catalog::json().as_array().into_iter().flatten().map(|i| format!("{}:{}", i["code"], i["status"] == "ready")).collect::<String>()
                    + settings::get().lang.code();
                if sig != langs_sig {
                    langs_sig = sig;
                    refresh_langs();
                }
                push_state(&win, &last);
            }
            Event::UserEvent(Ui::KeyChanged) => {
                status.set_text(status_text(&last));
                push_state(&win, &last);
            }
            Event::UserEvent(Ui::HistoryChanged) => push_state(&win, &last),
            Event::UserEvent(Ui::Perms(p)) => {
                if !p.ok() && !perms_shown {
                    let _ = menu.insert(&perms_item, 2);
                    perms_shown = true;
                } else if p.ok() && perms_shown {
                    let _ = menu.remove(&perms_item);
                    perms_shown = false;
                }
                let was_ok = perms_now.map(|x| x.ok());
                perms_now = Some(p);
                if !p.ok() && was_ok != Some(false) {
                    // при запуске чего-то нет, или разрешение пропало — открыть мастер
                    wizard = true; WIZARD.store(true, Ordering::SeqCst);
                    PERM_SEQ.fetch_add(1, Ordering::SeqCst);
                    show_settings(&mut win, target, &ipc_proxy);
                } else if p.ok() && wizard {
                    let wp = ipc_proxy.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_millis(1600));
                        let _ = wp.send_event(Ui::WizardDone);
                    });
                }
                push_state(&win, &last);
            }
            Event::UserEvent(Ui::WizardDone) => {
                if wizard && perms_now.is_some_and(|p| p.ok()) {
                    wizard = false; WIZARD.store(false, Ordering::SeqCst);
                    win = None;
                    CAPTURE.store(false, Ordering::SeqCst);
                    target.set_activation_policy_at_runtime(ActivationPolicy::Accessory);
                }
            }
            Event::WindowEvent { window_id, event: WindowEvent::CloseRequested, .. }
                if win.as_ref().is_some_and(|w| w.window.id() == window_id) =>
            {
                win = None;
                wizard = false; WIZARD.store(false, Ordering::SeqCst);
                CAPTURE.store(false, Ordering::SeqCst);
                target.set_activation_policy_at_runtime(ActivationPolicy::Accessory);
            }
            Event::WindowEvent { window_id, event: WindowEvent::Focused(false), .. }
                if win.as_ref().is_some_and(|w| w.window.id() == window_id) && CAPTURE.load(Ordering::SeqCst) =>
            {
                // ушли из окна (⌘Tab, клик в другую программу) — назначение клавиши отменяется
                CAPTURE.store(false, Ordering::SeqCst);
                push_state(&win, &last);
            }
            Event::UserEvent(Ui::Menu(id)) => match id.as_str() {
                "quit" => *control_flow = ControlFlow::Exit,
                "settings" => show_settings(&mut win, target, &ipc_proxy),
                "perms" => {
                    PERM_SEQ.fetch_add(1, Ordering::SeqCst);
                    show_settings(&mut win, target, &ipc_proxy);
                    push_state(&win, &last);
                }
                _ => {
                    if let Some(l) = id.strip_prefix("lang:") {
                        settings::update(|s| s.lang = Lang::from_code(l));
                        refresh_langs();
                        push_state(&win, &last);
                    }
                }
            },
            Event::UserEvent(Ui::Ipc(msg)) => {
                let Ok(v) = serde_json::from_str::<serde_json::Value>(&msg) else { return };
                match v["cmd"].as_str().unwrap_or("") {
                    "key" => {
                        if let Some(c) = v["code"].as_i64() {
                            settings::update(|s| s.key = settings::preset(c));
                            status.set_text(status_text(&last));
                        }
                    }
                    "capture" => {
                        CAPTURE_MOD.store(0, Ordering::SeqCst);
                        CAPTURE.store(true, Ordering::SeqCst);
                    }
                    "capture_cancel" => {
                        CAPTURE.store(false, Ordering::SeqCst);
                    }
                    "ui_lang" => {
                        let c: &'static str = match v["v"].as_str().unwrap_or("ru") {
                            "uz" => "uz",
                            "en" => "en",
                            _ => "ru",
                        };
                        settings::update(|s| s.ui = c);
                        i18n::set(c);
                        // меню значка и заголовок окна — на новом языке
                        status.set_text(status_text(&last));
                        open_settings.set_text(tr("Настройки…"));
                        perms_item.set_text(tr("⚠️ Дать разрешения…"));
                        quit.set_text(tr("Выйти из Qalam"));
                        refresh_langs();
                        if let Some(w) = &win {
                            w.window.set_title(tr("Настройки Qalam"));
                        }
                        if let Some(e) = &edit_menu {
                            e.set_text(tr("Правка"));
                        }
                        for (it, t) in app_items.iter().zip(APP_MENU_TEXTS) {
                            it.set_text(tr(t));
                        }
                    }
                    "uz_script" => {
                        settings::update(|s| s.uz_script = settings::UzScript::from_code(v["v"].as_str().unwrap_or("old")));
                    }
                    "theme" => {
                        settings::update(|s| s.theme = settings::Theme::from_code(v["v"].as_str().unwrap_or("system")));
                        if let Some(w) = &win {
                            apply_window_theme(&w.window);
                        }
                    }
                    "check_update" => {
                        let p = ipc_proxy.clone();
                        updater::check(move || {
                            let _ = p.send_event(Ui::LangsChanged);
                        });
                        return;
                    }
                    "install_update" => {
                        let p = ipc_proxy.clone();
                        let q = ipc_proxy.clone();
                        updater::install(
                            move || {
                                let _ = p.send_event(Ui::LangsChanged);
                            },
                            move || {
                                let _ = q.send_event(Ui::Menu("quit".into()));
                            },
                        );
                        return;
                    }
                    "download" => {
                        if let Some(i) = v["v"].as_str().and_then(catalog::find) {
                            let p = ipc_proxy.clone();
                            catalog::download(i.file, i.size, move || {
                                let _ = p.send_event(Ui::LangsChanged);
                            });
                        }
                        return;
                    }
                    "perm_seen" => {
                        PERM_SEEN.fetch_max(v["v"].as_u64().unwrap_or(0), Ordering::SeqCst);
                        return;
                    }
                    "perm_open" => {
                        match v["v"].as_str().unwrap_or("") {
                            "mic" => {
                                if perms::check().mic == perms::Mic::NotAsked {
                                    // системный вопрос «Разрешить доступ к микрофону?» появляется при первой записи
                                    std::thread::spawn(|| {
                                        if let Ok(r) = start_recording() {
                                            std::thread::sleep(Duration::from_millis(300));
                                            drop(r);
                                        }
                                    });
                                } else {
                                    perms::open_pane("mic");
                                }
                            }
                            "listen" => {
                                unsafe { CGRequestListenEventAccess() }; // добавляет Qalam в список
                                perms::open_pane("listen");
                            }
                            _ => {
                                unsafe { CGRequestPostEventAccess() };
                                perms::open_pane("access");
                            }
                        }
                        return;
                    }
                    "restart" => {
                        if let Some(app) = std::env::current_exe()
                            .ok()
                            .and_then(|e| Some(e.parent()?.parent()?.parent()?.to_path_buf()))
                            .filter(|a| a.extension().is_some_and(|x| x == "app"))
                        {
                            let _ = std::process::Command::new("/bin/sh")
                                .args(["-c", "sleep 1; /usr/bin/open -n \"$0\""])
                                .arg(&app)
                                .spawn();
                        }
                        *control_flow = ControlFlow::Exit;
                        return;
                    }
                    "remove_lang" => {
                        if let Some(i) = v["v"].as_str().and_then(catalog::find).filter(|i| {
                            // во время скачивания удалять нельзя: поток скачивания вернул бы файл на место
                            !matches!(catalog::state().lock().unwrap().get(i.file), Some(catalog::Dl::Progress(_)))
                        }) {
                            catalog::remove(i.file);
                            catalog::state().lock().unwrap().remove(i.file);
                        }
                        let _ = ipc_proxy.send_event(Ui::LangsChanged);
                        return;
                    }
                    "lang" => {
                        settings::update(|s| s.lang = Lang::from_code(v["v"].as_str().unwrap_or("mixed")));
                        refresh_langs();
                    }
                    "toggle" => {
                        let on = v["v"].as_bool().unwrap_or(false);
                        match v["name"].as_str().unwrap_or("") {
                            "live" => settings::update(|s| s.live = on),
                            "sounds" => settings::update(|s| s.sounds = on),
                            "autostart" => {
                                settings::update(|s| s.autostart = on);
                                settings::apply_autostart(on);
                            }
                            _ => {}
                        }
                    }
                    "dict" => {
                        settings::set_dictionary(v["text"].as_str().unwrap_or(""));
                        return; // не перерисовывать, пока человек печатает
                    }
                    "copy" => {
                        let t = v["text"]
                            .as_str()
                            .map(str::to_string)
                            .or_else(|| v["i"].as_u64().and_then(|i| settings::history().get(i as usize).cloned()));
                        if let Some(t) = t {
                            to_clipboard(&t);
                            play("qalam_copy");
                        }
                        return;
                    }
                    "clear_history" => settings::clear_history(),
                    "remove_history" => {
                        if let (Some(i), Some(t)) = (v["i"].as_u64(), v["text"].as_str()) {
                            settings::remove_history(i as usize, t);
                        }
                    }
                    _ => {} // "ready" и прочее: просто прислать состояние
                }
                push_state(&win, &last);
            }
            Event::UserEvent(u) => {
                if let Some(t) = &tray {
                    set_tray(t, &u);
                }
                status.set_text(status_text(&u));
                if let Some(o) = &mut ov {
                    if matches!(u, Ui::Recording) {
                        o.set_dark(theme_dark());
                    }
                    o.set_mode(match u {
                        Ui::Recording => overlay::Mode::Listening,
                        Ui::Working => overlay::Mode::Working,
                        _ => overlay::Mode::Hidden,
                    });
                }
                last = u;
                push_state(&win, &last);
            }
            _ => {}
        }
    });
}

fn title_of(u: &Ui) -> (&'static str, &'static str) {
    match u {
        Ui::Loading => ("⏳", tr("Загрузка модели…")),
        Ui::Recording => ("", tr("Запись… (Esc — отмена)")),
        Ui::Working => ("", tr("Распознаю…")),
        Ui::NoPermission => ("⚠️", tr("Нужны разрешения: Мониторинг ввода и Универсальный доступ")),
        Ui::Error => ("⚠️", tr("Ошибка, подробности в журнале ~/Library/Logs/Qalam.log")),
        _ => ("", tr("Qalam готов к диктовке")),
    }
}

static MENU_TPL: &[u8] = include_bytes!("../assets/menu_tpl.rgba");
static MENU_REC_LIGHT: &[u8] = include_bytes!("../assets/menu_rec_light.rgba");
static MENU_REC_DARK: &[u8] = include_bytes!("../assets/menu_rec_dark.rgba");
static MENU_WORK_LIGHT: &[u8] = include_bytes!("../assets/menu_work_light.rgba");
static MENU_WORK_DARK: &[u8] = include_bytes!("../assets/menu_work_dark.rgba");

fn tray_icon(px: &[u8]) -> tray_icon::Icon {
    tray_icon::Icon::from_rgba(px.to_vec(), 36, 36).expect("menu bar icon")
}

/// Значок в строке меню: одноцветный карандаш (macOS сама красит его под тему);
/// при записи грифель красный, при распознавании — тиффани.
fn set_tray(tr: &tray_icon::TrayIcon, u: &Ui) {
    let dark = system_dark();
    let (px, template) = match u {
        Ui::Recording => (if dark { MENU_REC_DARK } else { MENU_REC_LIGHT }, false),
        Ui::Working => (if dark { MENU_WORK_DARK } else { MENU_WORK_LIGHT }, false),
        _ => (MENU_TPL, true),
    };
    let _ = if template { tr.set_icon_templated(Some(tray_icon(px))) } else { tr.set_icon(Some(tray_icon(px))) };
    let t = title_of(u).0;
    tr.set_title(if t.is_empty() { None } else { Some(t) });
}

/// Тёмная ли сейчас тема macOS.
fn system_dark() -> bool {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};
    unsafe {
        // настройка самой системы, а не программы: выбор «Светлое/Тёмное» в Qalam
        // меняет вид всей программы и не должен влиять на значок в строке меню
        let Some(cls) = AnyClass::get(c"NSUserDefaults") else { return false };
        let Some(ns) = AnyClass::get(c"NSString") else { return false };
        let d: *mut AnyObject = msg_send![cls, standardUserDefaults];
        if d.is_null() {
            return false;
        }
        let key: *mut AnyObject = msg_send![ns, stringWithUTF8String: c"AppleInterfaceStyle".as_ptr()];
        let v: *mut AnyObject = msg_send![d, stringForKey: key];
        if v.is_null() {
            return false;
        }
        let s: *const std::ffi::c_char = msg_send![v, UTF8String];
        !s.is_null() && std::ffi::CStr::from_ptr(s).to_string_lossy().contains("Dark")
    }
}

/// Тёмное ли оформление выбрано (с учётом «как в системе»).
fn theme_dark() -> bool {
    match settings::get().theme {
        settings::Theme::Dark => true,
        settings::Theme::Light => false,
        settings::Theme::System => system_dark(),
    }
}

fn apply_window_theme(w: &tao::window::Window) {
    w.set_theme(match settings::get().theme {
        settings::Theme::Dark => Some(tao::window::Theme::Dark),
        settings::Theme::Light => Some(tao::window::Theme::Light),
        settings::Theme::System => None,
    });
}

fn ui_state(u: &Ui) -> &'static str {
    match u {
        Ui::Recording | Ui::Working => "rec",
        Ui::NoPermission | Ui::Error | Ui::Loading => "warn",
        _ => "ok",
    }
}

fn push_state(win: &Option<SettingsWin>, last: &Ui) {
    if let Some(w) = win {
        let status = if CAPTURE.load(Ordering::SeqCst) { tr("Нажмите нужную клавишу… (Esc — отмена)") } else { title_of(last).1 };
        let _ = w.web.evaluate_script(&format!("render({})", state_json(status, ui_state(last))));
    }
}

/// Открыть (или вывести вперёд) окно настроек.
fn show_settings(
    win: &mut Option<SettingsWin>,
    target: &tao::event_loop::EventLoopWindowTarget<Ui>,
    proxy: &tao::event_loop::EventLoopProxy<Ui>,
) {
    if win.is_none() {
        *win = open_settings_window(target, proxy.clone());
        if win.is_none() {
            log("settings window not created");
        }
    }
    target.set_activation_policy_at_runtime(ActivationPolicy::Regular);
    if let Some(w) = win.as_ref() {
        w.window.set_visible(true);
        w.window.set_focus();
    }
    activate_app();
}

fn open_settings_window(
    target: &tao::event_loop::EventLoopWindowTarget<Ui>,
    proxy: tao::event_loop::EventLoopProxy<Ui>,
) -> Option<SettingsWin> {
    let window = tao::window::WindowBuilder::new()
        .with_title(tr("Настройки Qalam"))
        .with_inner_size(tao::dpi::LogicalSize::new(760.0, 600.0))
        .with_min_inner_size(tao::dpi::LogicalSize::new(600.0, 420.0))
        .build(target)
        .ok()?;
    let web = wry::WebViewBuilder::new()
        .with_html(SETTINGS_HTML)
        // Окно настроек — не браузер: не уходить со страницы по ссылкам и не открывать
        // перетащенные в окно файлы (иначе страница настроек пропадает).
        .with_navigation_handler(|url| url.starts_with("about:"))
        .with_drag_drop_handler(|_| true)
        .with_ipc_handler(move |req: wry::http::Request<String>| {
            let _ = proxy.send_event(Ui::Ipc(req.into_body()));
        })
        .build(&window)
        .map_err(|e| log(&format!("webview: {e}")))
        .ok()?;
    apply_window_theme(&window);
    Some(SettingsWin { window, web })
}

fn key_listener(tx: Sender<Key>, ui: impl Fn(Ui) + Send + Sync + 'static) {
    // Разрешения запрашиваются из окна «Разрешения» (кнопки «Открыть настройки»), а не системными
    // окнами при запуске: так понятнее. Пока «Мониторинга ввода» нет, перехват клавиши пробуется каждые 3 с.
    let ui = Arc::new(ui);
    let held = Arc::new(Mutex::new(false));
    loop {
        let tx2 = tx.clone();
        let held2 = held.clone();
        let ui2 = ui.clone();
        let callback = move |_p: core_graphics::event::CGEventTapProxy, etype: CGEventType, event: &CGEvent| -> CallbackResult {
            if event.get_integer_value_field(EventField::EVENT_SOURCE_USER_DATA) == MAGIC {
                return CallbackResult::Keep;
            }
            let code = event.get_integer_value_field(EventField::KEYBOARD_EVENT_KEYCODE);
            let flags = event.get_flags().bits();
            // назначение новой клавиши
            if CAPTURE.load(Ordering::SeqCst) {
                match etype {
                    CGEventType::FlagsChanged => {
                        // модификатор назначается, когда его отпустили и между нажатием и отпусканием
                        // не было других клавиш (⌘W, ⌘Tab — это сочетания, а не выбор клавиши)
                        if let Some(m) = settings::modifier_mask(code) {
                            if flags & m != 0 {
                                let first = CAPTURE_MOD.load(Ordering::SeqCst) == 0;
                                CAPTURE_MOD.store(if first { code } else { -1 }, Ordering::SeqCst);
                            } else if CAPTURE_MOD.load(Ordering::SeqCst) == code {
                                CAPTURE_MOD.store(0, Ordering::SeqCst);
                                CAPTURE.store(false, Ordering::SeqCst);
                                settings::update(|s| s.key = settings::Hotkey { code, mask: m });
                                log(&format!("hotkey set: {code}"));
                                ui2(Ui::KeyChanged);
                            } else if flags & 0x00ff_0000 == 0 {
                                CAPTURE_MOD.store(0, Ordering::SeqCst);
                            }
                        }
                        return CallbackResult::Keep;
                    }
                    CGEventType::KeyDown => {
                        if CAPTURE_MOD.load(Ordering::SeqCst) != 0 || flags & 0x0018_0000 != 0 {
                            // сочетание с модификатором (⌘W, ⌘Q…) — пропустить как есть
                            CAPTURE_MOD.store(-1, Ordering::SeqCst);
                            return CallbackResult::Keep;
                        }
                        if code != ESC && !settings::safe_key(code) {
                            log(&format!("hotkey rejected: {code}"));
                            return CallbackResult::Keep; // не та клавиша — ждём дальше, ввод не глотаем
                        }
                        CAPTURE.store(false, Ordering::SeqCst);
                        if code != ESC {
                            settings::update(|s| s.key = settings::Hotkey { code, mask: 0 });
                            log(&format!("hotkey set: {code}"));
                        }
                        ui2(Ui::KeyChanged);
                        return CallbackResult::Drop;
                    }
                    _ => return CallbackResult::Keep,
                }
            }
            let hk = settings::get().key;
            let mut d = held2.lock().unwrap();
            match etype {
                CGEventType::FlagsChanged => {
                    if hk.mask != 0 && code == hk.code {
                        let pressed = flags & hk.mask != 0;
                        if pressed && !*d {
                            *d = true;
                            let _ = tx2.send(Key::Down(Instant::now()));
                        } else if !pressed && *d {
                            *d = false;
                            let _ = tx2.send(Key::Up(Instant::now()));
                        }
                    } else if *d {
                        // другой модификатор вместе с клавишей диктовки — это сочетание клавиш
                        *d = false;
                        let _ = tx2.send(Key::Cancel);
                    }
                    CallbackResult::Keep
                }
                CGEventType::KeyDown => {
                    if hk.mask == 0 && code == hk.code {
                        if event.get_integer_value_field(EventField::KEYBOARD_EVENT_AUTOREPEAT) == 0 && !*d {
                            *d = true;
                            let _ = tx2.send(Key::Down(Instant::now()));
                        }
                        return CallbackResult::Drop;
                    }
                    if code == ESC && RECORDING.load(Ordering::SeqCst) {
                        // Esc отменяет запись и не доходит до программы (не закрывает окно, не стирает поле)
                        let _ = tx2.send(Key::Escape);
                        return CallbackResult::Drop;
                    }
                    forget_last_dictation();
                    if *d && hk.mask != 0 {
                        *d = false;
                        let _ = tx2.send(Key::Cancel);
                    }
                    CallbackResult::Keep
                }
                CGEventType::KeyUp => {
                    if hk.mask == 0 && code == hk.code {
                        if *d {
                            *d = false;
                            let _ = tx2.send(Key::Up(Instant::now()));
                        }
                        return CallbackResult::Drop;
                    }
                    CallbackResult::Keep
                }
                CGEventType::LeftMouseDown | CGEventType::RightMouseDown => {
                    forget_last_dictation();
                    CallbackResult::Keep
                }
                _ => CallbackResult::Keep,
            }
        };
        let events = vec![
            CGEventType::FlagsChanged,
            CGEventType::KeyDown,
            CGEventType::KeyUp,
            CGEventType::LeftMouseDown,
            CGEventType::RightMouseDown,
        ];
        let tap = CGEventTap::new(
            CGEventTapLocation::HID,
            CGEventTapPlacement::HeadInsertEventTap,
            CGEventTapOptions::Default,
            events,
            callback,
        );
        match tap {
            Ok(tap) => {
                log("event tap installed");
                let src = tap.mach_port().create_runloop_source(0).expect("runloop source");
                CFRunLoop::get_current().add_source(&src, unsafe { kCFRunLoopCommonModes });
                tap.enable();
                let mut warned = false;
                loop {
                    CFRunLoop::run_in_mode(unsafe { kCFRunLoopDefaultMode }, Duration::from_secs(2), false);
                    let port = tap.mach_port().as_concrete_TypeRef();
                    if unsafe { !CGEventTapIsEnabled(port) } {
                        if !warned {
                            log("event tap was disabled by the system, re-enabling");
                            warned = true;
                        }
                        unsafe { CGEventTapEnable(port, true) };
                    }
                }
            }
            Err(()) => {
                ui(Ui::NoPermission);
                std::thread::sleep(Duration::from_secs(3));
            }
        }
    }
}

struct Recorder {
    _stream: cpal::Stream,
    buf: Arc<Mutex<Vec<f32>>>,
    rate: u32,
    started: Instant,
}

fn start_recording() -> Result<Recorder, String> {
    let host = cpal::default_host();
    let dev = host.default_input_device().ok_or("нет микрофона")?;
    let cfg = dev.default_input_config().map_err(|e| e.to_string())?;
    let rate = cfg.sample_rate();
    let ch = cfg.channels().max(1) as usize;
    let buf = Arc::new(Mutex::new(Vec::<f32>::with_capacity(rate as usize * 30)));
    let b = buf.clone();
    let sc = cfg.config();
    let stream = match cfg.sample_format() {
        cpal::SampleFormat::F32 => dev.build_input_stream(
            sc,
            move |data: &[f32], _: &cpal::InputCallbackInfo| {
                let mut v = b.lock().unwrap();
                v.extend(data.chunks(ch).map(|f| f.iter().sum::<f32>() / ch as f32));
            },
            |e| log(&format!("audio error: {e}")),
            None,
        ),
        cpal::SampleFormat::I16 => dev.build_input_stream(
            sc,
            move |data: &[i16], _: &cpal::InputCallbackInfo| {
                let mut v = b.lock().unwrap();
                v.extend(data.chunks(ch).map(|f| f.iter().map(|&s| s as f32 / 32768.0).sum::<f32>() / ch as f32));
            },
            |e| log(&format!("audio error: {e}")),
            None,
        ),
        f => return Err(format!("формат звука {f:?} не поддержан")),
    }
    .map_err(|e| e.to_string())?;
    stream.play().map_err(|e| e.to_string())?;
    Ok(Recorder { _stream: stream, buf, rate, started: Instant::now() })
}

/// Печатает текст в активное окно и исправляет его по ходу: стирает изменившийся хвост и допечатывает новый.
struct Typer {
    typed: Vec<char>,
    /// пробел перед текстом, если перед курсором уже есть слово (вторая надиктовка подряд)
    prefix: String,
    src: Option<CGEventSource>,
}

impl Typer {
    fn new() -> Typer {
        Typer { typed: Vec::new(), prefix: String::new(), src: CGEventSource::new(CGEventSourceStateID::CombinedSessionState).ok() }
    }

    fn post(&self, e: CGEvent) {
        e.set_flags(CGEventFlags::empty());
        e.set_integer_value_field(EventField::EVENT_SOURCE_USER_DATA, MAGIC);
        e.post(CGEventTapLocation::HID);
    }

    fn backspace(&self, n: usize) {
        let Some(src) = &self.src else { return };
        for _ in 0..n {
            for down in [true, false] {
                if let Ok(e) = CGEvent::new_keyboard_event(src.clone(), 51, down) {
                    self.post(e);
                }
            }
        }
    }

    fn type_chars(&self, cs: &[char]) {
        let Some(src) = &self.src else { return };
        let s: String = cs.iter().collect();
        let units: Vec<u16> = s.encode_utf16().collect();
        let mut i = 0;
        while i < units.len() {
            let mut j = (i + 16).min(units.len());
            if j < units.len() && (0xDC00..0xE000).contains(&units[j]) {
                j -= 1; // не разрывать суррогатную пару
            }
            for down in [true, false] {
                if let Ok(e) = CGEvent::new_keyboard_event(src.clone(), 0, down) {
                    e.set_string_from_utf16_unchecked(&units[i..j]);
                    self.post(e);
                }
            }
            i = j;
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    /// Привести напечатанное к `text`.
    fn update(&mut self, text: &str) {
        let (back, add) = typer_diff(&self.typed, &self.target(text));
        self.backspace(back);
        self.type_chars(&add);
        self.typed = self.target(text);
    }

    /// Что должно стоять на экране для распознанного `text` (с пробелом/точкой в начале).
    fn target(&self, text: &str) -> Vec<char> {
        let new: Vec<char> = if text.is_empty() {
            Vec::new()
        } else if self.prefix.starts_with('.') {
            self.prefix.chars().chain(capitalize(text).chars()).collect()
        } else {
            self.prefix.chars().chain(text.chars()).collect()
        };
        new
    }
}

/// Запасной путь без разрешения «Универсальный доступ»: текст кладётся в буфер обмена.
fn to_clipboard(text: &str) {
    match arboard::Clipboard::new() {
        Ok(mut cb) => {
            if let Err(e) = cb.set_text(text.to_string()) {
                log(&format!("clipboard set: {e}"));
            }
        }
        Err(e) => log(&format!("clipboard: {e}")),
    }
}

fn save_debug_audio(a: &[f32]) {
    let b: Vec<u8> = a.iter().flat_map(|x| x.to_le_bytes()).collect();
    let _ = std::fs::write(data_dir().join("last.f32"), b);
}


fn worker(rx: Receiver<Key>, ui: impl Fn(Ui)) {
    ui(Ui::Loading);
    // модели: сначала внутри приложения (Contents/Resources/models), иначе в Application Support
    let dir = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent()?.parent().map(|c| c.join("Resources/models")))
        .filter(|d| d.join("uz.tzf").exists())
        .unwrap_or_else(data_dir);
    log(&format!("models dir: {}", dir.display()));
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(8);
    let mut uz = match tinyasr::Models::load_file(dir.join("uz.tzf"), dir.join("vad.onnx")) {
        Ok(m) => m,
        Err(e) => {
            log(&format!("model load failed ({}): {e}", dir.display()));
            ui(Ui::Error);
            return;
        }
    };
    uz.set_threads(threads);
    let ru = match tinyasr::Models::load_file(dir.join("ru.tzf"), dir.join("vad.onnx")) {
        Ok(mut m) => {
            m.set_threads(threads);
            Some(m)
        }
        Err(e) => {
            log(&format!("russian model not loaded: {e}"));
            None
        }
    };
    let eng = engine::Engine {
        uz,
        ru,
        extra: Default::default(),
        vad_path: dir.join("vad.onnx"),
        threads,
    };
    if let Lang::Dl(c) = settings::get().lang {
        log(&format!("model {c} loaded: {}", eng.dl(c).is_some()));
    }
    log(&format!(
        "models loaded (ru={}), {threads} threads; accessibility={} listen={} post={}",
        eng.ru.is_some(),
        unsafe { AXIsProcessTrusted() },
        unsafe { CGPreflightListenEventAccess() },
        unsafe { CGPreflightPostEventAccess() }
    ));
    ui(Ui::Idle);

    while let Ok(k) = rx.recv() {
        let Key::Down(down_at) = k else {
            continue;
        };
        let rec = match start_recording() {
            Ok(r) => r,
            Err(e) => {
                log(&format!("record: {e}"));
                ui(Ui::Error);
                continue;
            }
        };
        ui(Ui::Recording);
        RECORDING.store(true, Ordering::SeqCst);
        play_set(true);
        let st = settings::get();
        let can_type = unsafe { AXIsProcessTrusted() || CGPreflightPostEventAccess() };
        let mut live = engine::Live::new(&eng, rec.rate, st.lang, st.uz_script, settings::dictionary());
        let mut typer = Typer::new();
        if can_type {
            typer.prefix = lead_in().into();
        }
        let mut last_typed = Instant::now();
        let mut level = 0.0f32;
        let mut toggle = false; // «нажал один раз»: запись идёт до следующего нажатия
        // запись: звук идёт в распознавание, текст печатается по ходу
        let finished = loop {
            match rx.recv_timeout(Duration::from_millis(60)) {
                Ok(Key::Up(up_at)) if !toggle => {
                    if up_at.saturating_duration_since(down_at) < TAP {
                        toggle = true;
                    } else {
                        break true;
                    }
                }
                Ok(Key::Down(_)) if toggle => break true,
                Ok(Key::Cancel) if !toggle => break false,
                Ok(Key::Escape) => break false,
                Ok(_) => {}
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
                Err(_) => return,
            }
            let chunk = std::mem::take(&mut *rec.buf.lock().unwrap());
            if !chunk.is_empty() {
                let rms = (chunk.iter().map(|x| x * x).sum::<f32>() / chunk.len() as f32).sqrt();
                level = (level * 0.4).max(((20.0 * rms.max(1e-6).log10() + 55.0) / 40.0).clamp(0.0, 1.0));
                ui(Ui::Level(level));
                live.push(&chunk);
            }
            if can_type && st.live && last_typed.elapsed() >= TYPE_EVERY {
                typer.update(&live.text());
                last_typed = Instant::now();
            }
        };
        RECORDING.store(false, Ordering::SeqCst);
        if !finished {
            typer.update("");
            play("qalam_cancel");
            ui(Ui::Idle);
            continue;
        }
        play_set(false);
        std::thread::sleep(TAIL);
        let chunk = std::mem::take(&mut *rec.buf.lock().unwrap());
        drop(rec);
        live.push(&chunk);
        ui(Ui::Working);
        let t0 = Instant::now();
        live.finish();
        let text = live.text();
        log(&format!(
            "{:.1}s audio -> {} chars, final pass {:.2}s: {text:?}",
            live.seconds(),
            text.chars().count(),
            t0.elapsed().as_secs_f32()
        ));
        save_debug_audio(live.audio());
        if can_type {
            typer.update(&text);
            if !text.is_empty() {
                *LAST_DICTATION.lock().unwrap() = Some(LastDictation {
                    at: Instant::now(),
                    pid: char_before_cursor().1,
                    last: text.chars().last(),
                    sentence: live.ended_sentence(),
                });
            }
        } else if !text.is_empty() {
            to_clipboard(&text);
            unsafe { CGRequestPostEventAccess() };
            play("Glass");
        }
        if text.is_empty() {
            play("qalam_error");
        } else {
            settings::push_history(&text);
            ui(Ui::HistoryChanged);
        }
        // нажатия во время распознавания не считаются
        while rx.try_recv().is_ok() {}
        ui(Ui::Idle);
    }
}

/// Сколько символов стереть и что допечатать, чтобы `typed` превратилось в `new`.
fn typer_diff(typed: &[char], new: &[char]) -> (usize, Vec<char>) {
    let p = typed.iter().zip(new).take_while(|(a, b)| a == b).count();
    (typed.len() - p, new[p..].to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn c(s: &str) -> Vec<char> {
        s.chars().collect()
    }
    #[test]
    fn diff() {
        assert_eq!(typer_diff(&c("привет мир"), &c("привет мира")), (0, c("а")));
        assert_eq!(typer_diff(&c("привет мир"), &c("привет всем")), (3, c("всем")));
        assert_eq!(typer_diff(&c("abc"), &c("")), (3, Vec::<char>::new()));
        assert_eq!(typer_diff(&c(""), &c("hi")), (0, c("hi")));
    }
    #[test]
    fn prefix_and_cancel() {
        let mut t = Typer { typed: Vec::new(), prefix: ". ".into(), src: None };
        assert_eq!(t.target("salom"), c(". Salom"));
        assert!(t.target("").is_empty()); // отмена стирает и точку с пробелом
        t.prefix = " ".into();
        assert_eq!(t.target("ещё"), c(" ещё"));
    }
    #[test]
    fn caps() {
        assert_eq!(capitalize("ёлка"), "Ёлка");
        assert_eq!(capitalize("oʻzbek"), "Oʻzbek");
        assert_eq!(capitalize(""), "");
    }
    #[test]
    fn safe_keys() {
        assert!(settings::safe_key(122)); // F1
        assert!(settings::safe_key(10)); // §
        assert!(!settings::safe_key(49)); // пробел
        assert!(!settings::safe_key(0)); // A
        assert!(!settings::safe_key(36)); // Enter
    }
}
