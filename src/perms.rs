//! Три разрешения macOS, без которых Qalam не работает, и их проверка.

use objc2::msg_send;
use objc2::runtime::{AnyClass, AnyObject};

#[link(name = "AVFoundation", kind = "framework")]
unsafe extern "C" {}

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn AXIsProcessTrusted() -> bool;
    fn CGPreflightListenEventAccess() -> bool;
}

/// Состояние микрофона, как его сообщает macOS.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mic {
    /// ещё не спрашивали
    NotAsked,
    /// запрещено (в т.ч. ограничено профилем)
    Denied,
    Granted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Perms {
    pub mic: Mic,
    /// «Мониторинг ввода» — замечать клавишу диктовки
    pub listen: bool,
    /// «Универсальный доступ» — печатать текст в другие программы
    pub access: bool,
}

impl Perms {
    pub fn ok(&self) -> bool {
        self.mic == Mic::Granted && self.listen && self.access
    }
}

fn mic() -> Mic {
    objc2::rc::autoreleasepool(|_| unsafe {
        let (Some(dev), Some(ns)) = (AnyClass::get(c"AVCaptureDevice"), AnyClass::get(c"NSString")) else {
            return Mic::Granted; // не можем узнать — не мешаем работать
        };
        let audio: *mut AnyObject = msg_send![ns, stringWithUTF8String: c"soun".as_ptr()]; // AVMediaTypeAudio
        if audio.is_null() {
            return Mic::Granted;
        }
        let st: isize = msg_send![dev, authorizationStatusForMediaType: audio];
        match st {
            0 => Mic::NotAsked,
            3 => Mic::Granted,
            _ => Mic::Denied,
        }
    })
}

pub fn check() -> Perms {
    unsafe { Perms { mic: mic(), listen: CGPreflightListenEventAccess(), access: AXIsProcessTrusted() } }
}

/// Открыть нужный раздел «Конфиденциальность и безопасность».
pub fn open_pane(which: &str) {
    let pane = match which {
        "mic" => "Privacy_Microphone",
        "listen" => "Privacy_ListenEvent",
        _ => "Privacy_Accessibility",
    };
    let _ = std::process::Command::new("/usr/bin/open")
        .arg(format!("x-apple.systempreferences:com.apple.preference.security?{pane}"))
        .spawn();
}

pub fn json(p: &Perms) -> serde_json::Value {
    serde_json::json!({
        "mic": match p.mic { Mic::Granted => "ok", Mic::NotAsked => "ask", Mic::Denied => "no" },
        "listen": if p.listen { "ok" } else { "no" },
        "access": if p.access { "ok" } else { "no" },
        "ok": p.ok(),
    })
}
