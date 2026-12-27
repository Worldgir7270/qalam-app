// Обновления по кнопке «Проверить обновления»: последняя версия на GitHub (Releases),
// скачивание Qalam.dmg, проверка подписи (только та же подпись, что у текущего Qalam) и замена приложения.
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Mutex, OnceLock};

/// Открытый репозиторий Qalam: новые версии выкладываются в его GitHub Releases. Поменять здесь, если переедет.
pub const REPO: &str = "Worldgir7270/qalam-app";
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
/// Запрос к GitHub (репозиторий открытый, ключ не нужен).
/// Возвращает HTTP-код; тело пишется в `out` (или в stdout-вектор, если out = None).
fn gh(url: &str, accept: &str, out: Option<&std::path::Path>) -> Result<(u32, Vec<u8>, Option<std::process::Child>), String> {
    use std::io::Write;
    let mut c = Command::new("/usr/bin/curl");
    c.args(["-sSL", "--retry", "2", "--connect-timeout", "15", "--speed-limit", "1024", "--speed-time", "30", "-K", "-", "-H"]).arg(format!("Accept: {accept}"));
    match out {
        Some(p) => {
            c.arg("-o").arg(p).args(["-w", "%{http_code}"]);
        }
        None => {
            c.args(["--max-time", "20", "-w", "\n%{http_code}"]);
        }
    }
    c.arg(url).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped());
    let mut ch = c.spawn().map_err(|e| e.to_string())?;
    {
        let mut si = ch.stdin.take().ok_or("curl")?;
        let _ = writeln!(si, "header = \"X-GitHub-Api-Version: 2022-11-28\"");
    }
    if out.is_some() {
        return Ok((0, Vec::new(), Some(ch)));
    }
    let o = ch.wait_with_output().map_err(|e| e.to_string())?;
    let mut body = o.stdout;
    let pos = body.iter().rposition(|&b| b == b'\n').unwrap_or(0);
    let code = String::from_utf8_lossy(&body[pos..]).trim().parse().unwrap_or(0);
    body.truncate(pos);
    Ok((code, body, None))
}

fn http_error(code: u32) -> String {
    match code {
        403 | 429 => "сервер обновлений занят, попробуйте через час".into(),
        404 => "обновлений пока нет".into(),
        0 => "сервер обновлений недоступен, проверьте интернет".into(),
        c => format!("{}{c}", "сервер обновлений ответил ошибкой "),
    }
}

#[derive(Clone)]
pub enum St {
    Idle,
    Checking,
    UpToDate,
    Available { version: String, url: String, size: u64, notes: String },
    Downloading(f32),
    Installing,
    Failed(String),
}

fn st() -> &'static Mutex<St> {
    static S: OnceLock<Mutex<St>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(St::Idle))
}

fn set(s: St, tick: &dyn Fn()) {
    *st().lock().unwrap() = s;
    tick();
}

fn newer(a: &str, b: &str) -> bool {
    let p = |s: &str| s.trim_start_matches('v').split('.').map(|x| x.parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
    p(a) > p(b)
}

/// Папка Qalam.app, из которой запущена программа.
fn app_path() -> Option<PathBuf> {
    let e = std::env::current_exe().ok()?;
    let app = e.parent()?.parent()?.parent()?.to_path_buf();
    app.extension().is_some_and(|x| x == "app").then_some(app)
}

pub fn check(tick: impl Fn() + Send + 'static) {
    if matches!(*st().lock().unwrap(), St::Checking | St::Downloading(_) | St::Installing) {
        return;
    }
    set(St::Checking, &tick);
    std::thread::spawn(move || {
        let r: Result<St, String> = (|| {
            let (code, body, _) =
                gh(&format!("https://api.github.com/repos/{REPO}/releases/latest"), "application/vnd.github+json", None)?;
            if code == 404 {
                return Ok(St::UpToDate); // выпусков ещё нет
            }
            if code != 200 {
                return Err(http_error(code));
            }
            let v: serde_json::Value = serde_json::from_slice(&body).map_err(|_| "непонятный ответ сервера")?;
            let tag = v["tag_name"].as_str().unwrap_or("").to_string();
            if !newer(&tag, VERSION) {
                return Ok(St::UpToDate);
            }
            let asset = v["assets"]
                .as_array()
                .and_then(|a| a.iter().find(|x| x["name"].as_str().is_some_and(|n| n.ends_with(".dmg"))))
                .ok_or("в новой версии нет файла .dmg")?;
            Ok(St::Available {
                version: tag.trim_start_matches('v').to_string(),
                url: asset["url"].as_str().unwrap_or("").to_string(),
                size: asset["size"].as_u64().unwrap_or(0),
                notes: v["body"].as_str().unwrap_or("").chars().take(400).collect(),
            })
        })();
        set(r.unwrap_or_else(St::Failed), &tick);
    });
}

pub fn install(tick: impl Fn() + Send + 'static, quit: impl FnOnce() + Send + 'static) {
    let (url, size) = match &*st().lock().unwrap() {
        St::Available { url, size, .. } => (url.clone(), *size),
        _ => return,
    };
    set(St::Downloading(0.0), &tick);
    std::thread::spawn(move || {
        let r = (|| -> Result<(), String> {
            let me = app_path().ok_or("Qalam запущен не из папки приложения")?;
            let dir = std::env::temp_dir().join(format!("qalam-update-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let dmg = dir.join("Qalam.dmg");
            let (_, _, ch) = gh(&url, "application/octet-stream", Some(&dmg))?;
            let mut ch = ch.ok_or("curl")?;
            loop {
                std::thread::sleep(std::time::Duration::from_millis(400));
                let got = std::fs::metadata(&dmg).map(|m| m.len()).unwrap_or(0);
                set(St::Downloading(if size > 0 { (got as f32 / size as f32).min(0.99) } else { 0.5 }), &tick);
                match ch.try_wait() {
                    Ok(Some(s)) if s.success() => {
                        let mut code = String::new();
                        if let Some(mut so) = ch.stdout.take() {
                            use std::io::Read;
                            let _ = so.read_to_string(&mut code);
                        }
                        let code: u32 = code.trim().parse().unwrap_or(0);
                        if code != 200 {
                            return Err(http_error(code));
                        }
                        break;
                    }
                    Ok(Some(_)) => return Err("не удалось скачать обновление".into()),
                    Ok(None) => {}
                    Err(e) => return Err(e.to_string()),
                }
            }
            set(St::Installing, &tick);
            let mnt = dir.join("mnt");
            let ok = Command::new("/usr/bin/hdiutil")
                .args(["attach", "-nobrowse", "-readonly", "-quiet", "-mountpoint"])
                .arg(&mnt)
                .arg(&dmg)
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            if !ok {
                return Err("файл обновления повреждён".into());
            }
            let new_app = mnt.join("Qalam.app");
            // Подпись: обновление должно быть подписано так же, как текущий Qalam.
            let req = Command::new("/usr/bin/codesign")
                .args(["-d", "-r-"])
                .arg(&me)
                .output()
                .map(|o| String::from_utf8_lossy(&o.stdout).to_string() + &String::from_utf8_lossy(&o.stderr))
                .unwrap_or_default();
            let req = req.lines().find_map(|l| l.strip_prefix("designated => ")).unwrap_or("").to_string();
            if req.contains("cdhash") {
                let _ = Command::new("/usr/bin/hdiutil").args(["detach", "-quiet"]).arg(&mnt).status();
                return Err("этот Qalam собран без постоянной подписи — поставьте новую версию вручную".into());
            }
            let signed = !req.is_empty()
                && Command::new("/usr/bin/codesign")
                    .args(["--verify", "--deep", "--strict"])
                    .arg(format!("-R={req}"))
                    .arg(&new_app)
                    .status()
                    .map(|s| s.success())
                    .unwrap_or(false);
            let id_ok = Command::new("/usr/bin/defaults")
                .arg("read")
                .arg(new_app.join("Contents/Info"))
                .arg("CFBundleIdentifier")
                .output()
                .map(|o| String::from_utf8_lossy(&o.stdout).trim() == "com.diktovka.app")
                .unwrap_or(false);
            if !(signed && id_ok) {
                let _ = Command::new("/usr/bin/hdiutil").args(["detach", "-quiet"]).arg(&mnt).status();
                return Err("подпись обновления не совпадает — установка отменена".into());
            }
            // Замена после выхода Qalam: старая копия убирается, новая копируется на её место, запуск.
            // Скрипт постоянный, пути передаются аргументами (никакой подстановки путей в текст скрипта).
            // Если копирование новой версии не удалось, недокопированная папка удаляется и старая
            // версия возвращается на место.
            let script = dir.join("swap.sh");
            let body = r#"#!/bin/bash
PID="$1"; OLD="$2"; NEW="$3"; MNT="$4"; DIR="$5"
while kill -0 "$PID" 2>/dev/null; do sleep 0.3; done
rm -rf "$OLD.old"
if mv "$OLD" "$OLD.old"; then
  if /usr/bin/ditto "$NEW" "$OLD"; then
    rm -rf "$OLD.old"
  else
    rm -rf "$OLD"
    mv "$OLD.old" "$OLD"
  fi
fi
/usr/bin/hdiutil detach -quiet "$MNT"
open "$OLD"
rm -rf "$DIR"
"#;
            std::fs::write(&script, body).map_err(|e| e.to_string())?;
            Command::new("/bin/bash")
                .arg(&script)
                .arg(std::process::id().to_string())
                .arg(&me)
                .arg(&new_app)
                .arg(&mnt)
                .arg(&dir)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .spawn()
                .map_err(|e| e.to_string())?;
            Ok(())
        })();
        match r {
            Ok(()) => quit(),
            Err(e) => {
                // убрать скачанный файл и временную папку
                let dir = std::env::temp_dir().join(format!("qalam-update-{}", std::process::id()));
                let mnt = dir.join("mnt");
                if mnt.join("Qalam.app").exists() {
                    let _ = Command::new("/usr/bin/hdiutil").args(["detach", "-quiet", "-force"]).arg(&mnt).status();
                }
                let _ = std::fs::remove_dir_all(&dir);
                crate::log(&format!("update: {e}"));
                set(St::Failed(e), &tick);
            }
        }
    });
}

pub fn json() -> serde_json::Value {
    let s = st().lock().unwrap().clone();
    let (state, extra) = match s {
        St::Idle => ("idle", serde_json::json!({})),
        St::Checking => ("checking", serde_json::json!({})),
        St::UpToDate => ("uptodate", serde_json::json!({})),
        St::Available { version, size, notes, .. } => {
            ("available", serde_json::json!({ "version": version, "mb": (size as f64 / 1e6).round(), "notes": notes }))
        }
        St::Downloading(p) => ("downloading", serde_json::json!({ "progress": p })),
        St::Installing => ("installing", serde_json::json!({})),
        St::Failed(e) => ("failed", serde_json::json!({ "error": crate::i18n::tr_s(&e) })),
    };
    let configured = true;
    serde_json::json!({ "version": VERSION, "state": state, "info": extra, "configured": configured })
}
