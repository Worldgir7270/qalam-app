// Скачиваемые языки. Модели берутся из открытого проекта tinyasr (GitHub, закреплённая версия)
// и кладутся в ~/Library/Application Support/Qalam/models/.
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

pub const COMMIT: &str = "27a9038d667b49350b529dfcadb45c210f98be75";

/// Язык: код (начало кода в модели), название, файл модели, размер скачивания (байт).
pub struct Item {
    pub code: &'static str,
    pub name: &'static str,
    pub file: &'static str,
    pub size: u64,
}

macro_rules! it {
    ($c:expr, $n:expr, $f:expr, $s:expr) => {
        Item { code: $c, name: $n, file: $f, size: $s }
    };
}

pub const ITEMS: &[Item] = &[
    it!("ar", "Арабский", "ar", 31288207),
    it!("tr", "Турецкий", "tr-az", 31313514),
    it!("az", "Азербайджанский", "tr-az", 31313514),
    it!("kk", "Казахский", "kk-ky", 37766871),
    it!("ky", "Киргизский", "kk-ky", 37766871),
    it!("tg", "Таджикский", "tg", 36742404),
    it!("tk", "Туркменский", "tk", 36778359),
    it!("tt", "Татарский", "tt-ba", 37754690),
    it!("ba", "Башкирский", "tt-ba", 37754690),
    it!("fa", "Персидский", "fa", 35815700),
    it!("de", "Немецкий", "fr-de", 32274593),
    it!("fr", "Французский", "fr-de", 32274593),
    it!("es", "Испанский", "en-es-it-pt", 32201841),
    it!("it", "Итальянский", "en-es-it-pt", 32201841),
    it!("pt", "Португальский", "en-es-it-pt", 32201841),
    it!("zh", "Китайский", "zh", 37248441),
    it!("yue", "Кантонский", "yue", 39728127),
    it!("ja", "Японский", "ja", 38764152),
    it!("ko", "Корейский", "ko", 37771646),
    it!("hi", "Хинди", "hi-mr-ur", 31845599),
    it!("ur", "Урду", "hi-mr-ur", 31845599),
    it!("mr", "Маратхи", "hi-mr-ur", 31845599),
    it!("he", "Иврит", "he", 37799563),
    it!("ka", "Грузинский", "ka-hy", 36813389),
    it!("hy", "Армянский", "ka-hy", 36813389),
    it!("be", "Белорусский", "be", 36771925),
    it!("pl", "Польский", "pl-cs-sk", 31813790),
    it!("cs", "Чешский", "pl-cs-sk", 31813790),
    it!("sk", "Словацкий", "pl-cs-sk", 31813790),
    it!("bg", "Болгарский", "bg-sr-hr-bs-sl-mk", 36792926),
    it!("sr", "Сербский", "bg-sr-hr-bs-sl-mk", 36792926),
    it!("hr", "Хорватский", "bg-sr-hr-bs-sl-mk", 36792926),
    it!("bs", "Боснийский", "bg-sr-hr-bs-sl-mk", 36792926),
    it!("sl", "Словенский", "bg-sr-hr-bs-sl-mk", 36792926),
    it!("mk", "Македонский", "bg-sr-hr-bs-sl-mk", 36792926),
    it!("el", "Греческий", "el", 35845004),
    it!("ro", "Румынский", "ro-sq", 36809390),
    it!("sq", "Албанский", "ro-sq", 36809390),
    it!("hu", "Венгерский", "hu-fi-et", 37774766),
    it!("fi", "Финский", "hu-fi-et", 37774766),
    it!("et", "Эстонский", "hu-fi-et", 37774766),
    it!("lt", "Литовский", "lt-lv", 36807639),
    it!("lv", "Латышский", "lt-lv", 36807639),
    it!("nl", "Нидерландский", "nl-sv-no-da-is-af", 38278216),
    it!("sv", "Шведский", "nl-sv-no-da-is-af", 38278216),
    it!("no", "Норвежский", "nl-sv-no-da-is-af", 38278216),
    it!("da", "Датский", "nl-sv-no-da-is-af", 38278216),
    it!("is", "Исландский", "nl-sv-no-da-is-af", 38278216),
    it!("af", "Африкаанс", "nl-sv-no-da-is-af", 38278216),
    it!("mn", "Монгольский", "mn", 36715471),
    it!("ku", "Курдский", "ku", 36787172),
    it!("am", "Амхарский", "am", 36730123),
    it!("id", "Индонезийский", "id-ms", 31307751),
    it!("ms", "Малайский", "id-ms", 31307751),
    it!("vi", "Вьетнамский", "vi", 36794081),
    it!("th", "Тайский", "th-lo", 36804890),
    it!("lo", "Лаосский", "th-lo", 36804890),
    it!("my", "Бирманский", "my", 35838550),
    it!("km", "Кхмерский", "en-km", 30127841),
    it!("bn", "Бенгальский", "bn", 35834382),
    it!("ta", "Тамильский", "ta-te-kn-ml", 38749394),
    it!("te", "Телугу", "ta-te-kn-ml", 38749394),
    it!("kn", "Каннада", "ta-te-kn-ml", 38749394),
    it!("ml", "Малаялам", "ta-te-kn-ml", 38749394),
    it!("gu", "Гуджарати", "gu-bn-pa-si-or-as", 38290793),
    it!("pa", "Панджаби", "gu-bn-pa-si-or-as", 38290793),
    it!("si", "Сингальский", "gu-bn-pa-si-or-as", 38290793),
];

pub fn find(code: &str) -> Option<&'static Item> {
    ITEMS.iter().find(|i| i.code == code)
}

fn downloads() -> PathBuf {
    crate::settings::data_dir().join("models")
}

fn bundled() -> Option<PathBuf> {
    let e = std::env::current_exe().ok()?;
    Some(e.parent()?.parent()?.join("Resources/models"))
}

/// Имя файла модели на диске (en-ru-uk — это встроенная ru.tzf).
fn disk_name(file: &str) -> String {
    if file == "en-ru-uk" { "ru.tzf".into() } else { format!("{file}.tzf") }
}

/// Где лежит модель: скачанная, старая (в корне данных), встроенная в приложение.
pub fn path(file: &str) -> Option<PathBuf> {
    let n = disk_name(file);
    let mut c = vec![downloads().join(&n), crate::settings::data_dir().join(&n)];
    if let Some(b) = bundled() {
        c.insert(0, b.join(&n));
    }
    c.into_iter().find(|p| p.exists())
}

/// Можно ли удалить (встроенные в приложение — нельзя).
pub fn removable(file: &str) -> bool {
    match path(file) {
        Some(p) => !bundled().is_some_and(|b| p.starts_with(b)) && file != "en-ru-uk",
        None => false,
    }
}

pub fn remove(file: &str) {
    if removable(file) {
        if let Some(p) = path(file) {
            let _ = std::fs::remove_file(p);
        }
    }
}

/// Идущие загрузки: файл → доля (0..1) или ошибка.
pub enum Dl {
    Progress(f32),
    Failed(String),
}

pub fn state() -> &'static Mutex<HashMap<String, Dl>> {
    static S: OnceLock<Mutex<HashMap<String, Dl>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Скачать модель в фоне; `tick` вызывается при каждом изменении (обновить окно).
pub fn download(file: &'static str, size: u64, tick: impl Fn() + Send + 'static) {
    {
        let mut st = state().lock().unwrap();
        if matches!(st.get(file), Some(Dl::Progress(_))) {
            return;
        }
        st.insert(file.into(), Dl::Progress(0.0));
    }
    tick();
    std::thread::spawn(move || {
        let dir = downloads();
        let _ = std::fs::create_dir_all(&dir);
        let gz = dir.join(format!("{file}.tzf.gz.part"));
        let url = format!("https://raw.githubusercontent.com/dkaraush/tinyasr/{COMMIT}/models/{file}.tzf.gz");
        let child = std::process::Command::new("/usr/bin/curl")
            .args(["-fsSL", "--retry", "3", "--connect-timeout", "15", "--speed-limit", "1024", "--speed-time", "30", "-o"])
            .arg(&gz)
            .arg(&url)
            .spawn();
        let result = match child {
            Err(e) => Err(e.to_string()),
            Ok(mut ch) => loop {
                std::thread::sleep(std::time::Duration::from_millis(400));
                let got = std::fs::metadata(&gz).map(|m| m.len()).unwrap_or(0);
                let f = if size > 0 { (got as f32 / size as f32).min(0.99) } else { 0.5 };
                state().lock().unwrap().insert(file.into(), Dl::Progress(f));
                tick();
                match ch.try_wait() {
                    Ok(Some(s)) if s.success() => break Ok(()),
                    Ok(Some(_)) => break Err("нет связи или файл недоступен".into()),
                    Ok(None) => {}
                    Err(e) => break Err(e.to_string()),
                }
            },
        };
        let result = result.and_then(|_| {
            let out = dir.join(disk_name(file));
            let tmp = dir.join(format!("{file}.tzf.part"));
            let f = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
            let ok = std::process::Command::new("/usr/bin/gunzip")
                .arg("-c")
                .arg(&gz)
                .stdout(f)
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            let _ = std::fs::remove_file(&gz);
            if !ok {
                let _ = std::fs::remove_file(&tmp);
                return Err("файл повреждён".into());
            }
            std::fs::rename(&tmp, &out).map_err(|e| e.to_string())
        });
        let _ = std::fs::remove_file(&gz);
        let mut st = state().lock().unwrap();
        match result {
            Ok(()) => {
                st.remove(file);
            }
            Err(e) => {
                crate::log(&format!("download {file}: {e}"));
                st.insert(file.into(), Dl::Failed(e));
            }
        }
        drop(st);
        tick();
    });
}

/// Список для окна настроек.
pub fn json() -> serde_json::Value {
    let st = state().lock().unwrap();
    serde_json::Value::Array(
        ITEMS
            .iter()
            .map(|i| {
                let (status, progress, error) = match st.get(i.file) {
                    Some(Dl::Progress(p)) => ("loading", *p, String::new()),
                    Some(Dl::Failed(e)) if path(i.file).is_none() => ("failed", 0.0, crate::i18n::tr_s(e)),
                    _ if path(i.file).is_some() => ("ready", 1.0, String::new()),
                    _ => ("none", 0.0, String::new()),
                };
                let with: Vec<&str> = ITEMS
                    .iter()
                    .filter(|o| o.file == i.file && o.code != i.code)
                    .map(|o| crate::i18n::tr(o.name))
                    .collect();
                serde_json::json!({
                    "code": i.code, "name": crate::i18n::tr(i.name), "mb": (i.size as f64 / 1e6).round(),
                    "status": status, "progress": progress, "error": error,
                    "removable": removable(i.file), "with": with,
                })
            })
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    // Настоящая загрузка: cargo test --release real_download -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_download() {
        let i = super::find("km").unwrap(); // en-km — небольшой файл (29 МБ)
        let (tx, rx) = std::sync::mpsc::channel();
        super::download(i.file, i.size, move || {
            let _ = tx.send(());
        });
        loop {
            rx.recv().unwrap();
            let st = super::state().lock().unwrap();
            match st.get(i.file) {
                Some(super::Dl::Progress(_)) => {}
                Some(super::Dl::Failed(e)) => panic!("failed: {e}"),
                None => break,
            }
        }
        let p = super::path(i.file).expect("file present");
        let m = tinyasr::Models::load_file(&p, crate::settings::data_dir().join("vad.onnx")).expect("loads");
        println!("downloaded {} ({} bytes), langs {:?}", p.display(), std::fs::metadata(&p).unwrap().len(), m.langs());
        assert!(super::removable(i.file));
        super::remove(i.file);
        assert!(super::path(i.file).is_none());
        println!("removed OK");
    }
}
