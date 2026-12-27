// Настройки, история и словарь. Всё хранится в ~/Library/Application Support/Qalam/.
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Mutex, OnceLock};

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Hotkey {
    pub code: i64,
    /// Флаг клавиши-модификатора (⌥ ⌘ ⇧ ⌃ Fn); 0 — обычная клавиша (F5, пробел и т.п.).
    pub mask: u64,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Lang {
    Mixed,
    Uz,
    Ru,
    En,
    /// Скачиваемый язык (код из catalog::ITEMS).
    Dl(&'static str),
}

impl Lang {
    pub const ALL: [Lang; 4] = [Lang::Mixed, Lang::Uz, Lang::Ru, Lang::En];

    pub fn code(self) -> &'static str {
        match self {
            Lang::Mixed => "mixed",
            Lang::Uz => "uz",
            Lang::Ru => "ru",
            Lang::En => "en",
            Lang::Dl(c) => c,
        }
    }

    pub fn from_code(c: &str) -> Lang {
        Lang::ALL
            .into_iter()
            .find(|l| l.code() == c)
            .or_else(|| crate::catalog::find(c).map(|i| Lang::Dl(i.code)))
            .unwrap_or(Lang::Mixed)
    }

    pub fn name(self) -> &'static str {
        match self {
            Lang::Mixed => crate::i18n::tr("Узбекский + русский + английский"),
            Lang::Uz => crate::i18n::tr("Узбекский"),
            Lang::Ru => crate::i18n::tr("Русский"),
            Lang::En => crate::i18n::tr("English"),
            Lang::Dl(c) => crate::catalog::find(c).map(|i| crate::i18n::tr(i.name)).unwrap_or("?"),
        }
    }
}

/// Как писать узбекский текст (для языков «Узбекский» и смешанного).
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum UzScript {
    /// Латиница, действующий алфавит: oʻ, gʻ, sh, ch.
    Old,
    /// Латиница, новый алфавит (закон 2026 г., с 22.04.2027): ö, ğ, ş, ç.
    New,
    /// Кириллица.
    Cyrl,
}

impl UzScript {
    pub fn code(self) -> &'static str {
        match self {
            UzScript::Old => "old",
            UzScript::New => "new",
            UzScript::Cyrl => "cyrl",
        }
    }

    pub fn from_code(c: &str) -> UzScript {
        match c {
            "new" => UzScript::New,
            "cyrl" => UzScript::Cyrl,
            _ => UzScript::Old,
        }
    }
}

/// Оформление окна настроек и плашки записи.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Theme {
    System,
    Light,
    Dark,
}

impl Theme {
    pub fn code(self) -> &'static str {
        match self {
            Theme::System => "system",
            Theme::Light => "light",
            Theme::Dark => "dark",
        }
    }

    pub fn from_code(c: &str) -> Theme {
        match c {
            "light" => Theme::Light,
            "dark" => Theme::Dark,
            _ => Theme::System,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Settings {
    pub key: Hotkey,
    pub sounds: bool,
    pub live: bool,
    pub lang: Lang,
    pub autostart: bool,
    pub theme: Theme,
    pub uz_script: UzScript,
    /// язык самой программы: "ru", "uz" или "en"
    pub ui: &'static str,
}

impl Default for Settings {
    fn default() -> Settings {
        Settings { key: Hotkey { code: 61, mask: 0x40 }, sounds: true, live: true, lang: Lang::Mixed, autostart: false, theme: Theme::System, uz_script: UzScript::Old, ui: "ru" }
    }
}

/// Пока true, следующее нажатие клавиши назначается клавишей диктовки.
pub static CAPTURE: AtomicBool = AtomicBool::new(false);

pub fn settings() -> &'static Mutex<Settings> {
    static S: OnceLock<Mutex<Settings>> = OnceLock::new();
    S.get_or_init(|| {
        let s = load();
        crate::i18n::set(s.ui);
        Mutex::new(s)
    })
}

pub fn get() -> Settings {
    settings().lock().unwrap().clone()
}

pub fn update(f: impl FnOnce(&mut Settings)) {
    let mut s = settings().lock().unwrap();
    f(&mut s);
    save(&s);
}

pub fn home() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| ".".into()))
}

pub fn data_dir() -> PathBuf {
    home().join("Library/Application Support/Qalam")
}

/// Раньше программа называлась «Диктовка», и данные лежали в папке Diktovka. Перенести их один раз
/// (настройки, история, словарь, скачанные языки), если новой папки ещё нет.
pub fn migrate_old_data() {
    let old = home().join("Library/Application Support/Diktovka");
    let new = data_dir();
    if old.is_dir() && !new.exists() {
        let _ = std::fs::rename(&old, &new);
    }
    let ol = home().join("Library/Logs/Diktovka.log");
    if ol.exists() {
        let _ = std::fs::rename(&ol, home().join("Library/Logs/Qalam.log.old"));
    }
}

/// Флаг «эта клавиша-модификатор нажата» для кода клавиши.
pub fn modifier_mask(code: i64) -> Option<u64> {
    Some(match code {
        61 => 0x40,     // правый ⌥
        58 => 0x20,     // левый ⌥
        54 => 0x10,     // правый ⌘
        55 => 0x08,     // левый ⌘
        60 => 0x04,     // правый ⇧
        56 => 0x02,     // левый ⇧
        62 => 0x2000,   // правый ⌃
        59 => 0x01,     // левый ⌃
        63 => 0x800000, // Fn
        _ => return None,
    })
}

pub const PRESETS: [i64; 6] = [61, 54, 60, 62, 63, 96];

pub fn preset(code: i64) -> Hotkey {
    Hotkey { code, mask: modifier_mask(code).unwrap_or(0) }
}

/// Можно ли сделать клавишу клавишей диктовки. Обычные клавиши (буквы, пробел, Enter…) нельзя:
/// клавиша диктовки перехватывается во всех программах и перестала бы работать для письма.
pub fn safe_key(code: i64) -> bool {
    code != 49 && !key_label(code).is_empty()
}

pub fn key_name(k: Hotkey) -> String {
    let n = key_label(k.code);
    if n.is_empty() { format!("{}{}", crate::i18n::tr("клавиша №"), k.code) } else { crate::i18n::tr(n).to_string() }
}

/// Название клавиши по-русски ("" — неизвестная клавиша).
fn key_label(code: i64) -> &'static str {
    match code {
        61 => "правый ⌥ Option",
        58 => "левый ⌥ Option",
        54 => "правый ⌘ Command",
        55 => "левый ⌘ Command",
        60 => "правый ⇧ Shift",
        56 => "левый ⇧ Shift",
        62 => "правый ⌃ Control",
        59 => "левый ⌃ Control",
        63 => "Fn 🌐",
        122 => "F1",
        120 => "F2",
        99 => "F3",
        118 => "F4",
        96 => "F5",
        97 => "F6",
        98 => "F7",
        100 => "F8",
        101 => "F9",
        109 => "F10",
        103 => "F11",
        111 => "F12",
        105 => "F13",
        107 => "F14",
        113 => "F15",
        106 => "F16",
        64 => "F17",
        79 => "F18",
        80 => "F19",
        49 => "Пробел",
        50 => "` (слева от 1)",
        10 => "§",
        _ => "",
    }
}

fn load() -> Settings {
    let mut s = Settings { ui: crate::i18n::system_default(), ..Settings::default() };
    let Ok(text) = std::fs::read_to_string(data_dir().join("settings.txt")) else { return s };
    for line in text.lines() {
        let Some((k, v)) = line.split_once('=') else { continue };
        let v = v.trim();
        match k.trim() {
            "key_code" => {
                if let Ok(c) = v.parse() {
                    // только клавиши, которые можно назначить в окне (не буквы)
                    if modifier_mask(c).is_some() || safe_key(c) {
                        s.key = preset(c);
                    }
                }
            }
            "sounds" => s.sounds = v == "1",
            "live" => {} // печатать по ходу речи — всегда включено
            "autostart" => s.autostart = v == "1",
            "lang" => {
                s.lang = Lang::from_code(v);
                // выбран скачиваемый язык, а его файла нет — смешанный режим
                if let Lang::Dl(c) = s.lang {
                    if crate::catalog::find(c).and_then(|i| crate::catalog::path(i.file)).is_none() {
                        s.lang = Lang::Mixed;
                    }
                }
            }
            "theme" => s.theme = Theme::from_code(v),
            "uz_script" => s.uz_script = UzScript::from_code(v),
            "ui" => s.ui = match v { "uz" => "uz", "en" => "en", _ => "ru" },
            _ => {}
        }
    }
    s
}

fn save(s: &Settings) {
    let b = |x: bool| if x { "1" } else { "0" };
    let lang = s.lang.code();
    let text = format!(
        "key_code={}\nsounds={}\nlive={}\nautostart={}\nlang={}\ntheme={}\nuz_script={}\nui={}\n",
        s.key.code,
        b(s.sounds),
        b(s.live),
        b(s.autostart),
        lang,
        s.theme.code(),
        s.uz_script.code(),
        s.ui
    );
    let _ = std::fs::create_dir_all(data_dir());
    let _ = std::fs::write(data_dir().join("settings.txt"), text);
}

// ---------- автозапуск ----------

fn agent_path() -> PathBuf {
    home().join("Library/LaunchAgents/com.diktovka.app.plist")
}

fn app_path() -> Option<PathBuf> {
    // .../Qalam.app/Contents/MacOS/qalam → .../Qalam.app
    let exe = std::env::current_exe().ok()?;
    let app = exe.parent()?.parent()?.parent()?.to_path_buf();
    app.extension().is_some_and(|e| e == "app").then_some(app)
}

pub fn apply_autostart(on: bool) {
    let p = agent_path();
    if !on {
        let _ = std::fs::remove_file(p);
        return;
    }
    let Some(app) = app_path() else { return };
    let plist = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.diktovka.app</string>
  <key>ProgramArguments</key>
  <array><string>/usr/bin/open</string><string>-a</string><string>{}</string></array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
"#,
        app.display().to_string().replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
    );
    let _ = std::fs::create_dir_all(p.parent().unwrap());
    let _ = std::fs::write(p, plist);
}

// ---------- история ----------

const HISTORY_MAX: usize = 20;
const SEP: &str = "\n\u{1e}\n";

pub fn history() -> Vec<String> {
    std::fs::read_to_string(data_dir().join("history.txt"))
        .map(|t| t.split(SEP).filter(|s| !s.trim().is_empty()).map(|s| s.to_string()).collect())
        .unwrap_or_default()
}

pub fn clear_history() {
    let _ = std::fs::remove_file(data_dir().join("history.txt"));
}

/// Удалить одну запись истории: номер `i`, если там всё ещё этот же текст.
pub fn remove_history(i: usize, text: &str) {
    let mut h = history();
    let pos = if h.get(i).map(|t| t == text).unwrap_or(false) { Some(i) } else { h.iter().position(|t| t == text) };
    if let Some(p) = pos {
        h.remove(p);
        if h.is_empty() {
            clear_history();
        } else {
            let _ = std::fs::write(data_dir().join("history.txt"), h.join(SEP));
        }
    }
}

pub fn push_history(text: &str) {
    let mut h = history();
    h.insert(0, text.to_string());
    h.truncate(HISTORY_MAX);
    let _ = std::fs::write(data_dir().join("history.txt"), h.join(SEP));
}

// ---------- словарь ----------

pub fn dictionary_path() -> PathBuf {
    data_dir().join("Словарь.txt")
}

pub fn ensure_dictionary() {
    let p = dictionary_path();
    if !p.exists() {
        let _ = std::fs::write(
            &p,
            "# Словарь Qalam: по одному слову или фразе в строке.\n\
             # Имена, компании, термины, которые должны распознаваться точно.\n\
             # Строки, начинающиеся с #, не учитываются. Сохраните файл — изменения подхватятся при следующей диктовке.\n\
             Uztelecom\n\
             Toshkent City\n",
        );
    }
}

pub fn dictionary() -> Vec<String> {
    std::fs::read_to_string(dictionary_path())
        .map(|t| {
            t.lines()
                .map(|l| l.trim())
                .filter(|l| !l.is_empty() && !l.starts_with("# ") && *l != "#")
                .map(|l| l.to_string())
                .collect()
        })
        .unwrap_or_default()
}

/// Записать словарь из окна настроек (строки-комментарии в начале файла сохраняются).
pub fn set_dictionary(words: &str) {
    ensure_dictionary();
    let old = std::fs::read_to_string(dictionary_path()).unwrap_or_default();
    let mut out: String = old.lines().take_while(|l| { let t = l.trim_start(); t.starts_with("# ") || t == "#" }).map(|l| format!("{l}\n")).collect();
    for l in words.lines().map(|l| l.trim()).filter(|l| !l.is_empty()) {
        out.push_str(l);
        out.push('\n');
    }
    let _ = std::fs::write(dictionary_path(), out);
}
