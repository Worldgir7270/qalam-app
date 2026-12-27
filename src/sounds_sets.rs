// Наборы звуков начала/конца записи. «Стекло» лежит в приложении (Resources/Sounds),
// остальные синтезируются один раз в ~/Library/Application Support/Qalam/sounds.
use std::f32::consts::PI;
use std::path::PathBuf;
#[allow(dead_code)]
pub const SETS: [(&str, &str); 6] = [("glass","Стекло"),("click","Щелчок"),("pencil","Карандаш"),("bell","Колокольчик"),("drop","Капля"),("system","Системный")];
#[allow(dead_code)]
pub fn valid(code: &str) -> bool { SETS.iter().any(|(c, _)| *c == code) }
const SR: u32 = 44100;
const VERSION: u32 = 1;
struct Noise(u32);
impl Noise { fn next(&mut self) -> f32 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 17; self.0 ^= self.0 << 5; (self.0 as f32 / u32::MAX as f32) * 2.0 - 1.0 } }
fn buf(secs: f32) -> Vec<f32> { vec![0.0; (secs * SR as f32) as usize] }
fn t(i: usize) -> f32 { i as f32 / SR as f32 }
fn tone(out: &mut [f32], at: f32, freq: f32, decay: f32, amp: f32) {
    let start = (at * SR as f32) as usize;
    for i in start..out.len() { let x = t(i - start); out[i] += amp * (2.0 * PI * freq * x).sin() * (-x / decay).exp(); }
}
fn bell_note(out: &mut [f32], at: f32, freq: f32) { tone(out, at, freq, 0.16, 1.0); tone(out, at, freq * 2.76, 0.05, 0.22); tone(out, at, freq * 5.4, 0.02, 0.08); }
fn sweep(out: &mut [f32], f0: f32, f1: f32, dur: f32, decay: f32) {
    let mut phase = 0.0f32;
    for i in 0..out.len() {
        let x = t(i); let k = (x / dur).min(1.0);
        let f = f0 + (f1 - f0) * (1.0 - (1.0 - k) * (1.0 - k));
        phase += 2.0 * PI * f / SR as f32;
        out[i] += phase.sin() * (x / 0.003).min(1.0) * (-x / decay).exp();
    }
}
fn bandpass(input: &[f32], freq: f32, q: f32) -> Vec<f32> {
    let w = 2.0 * PI * freq / SR as f32; let alpha = w.sin() / (2.0 * q);
    let (b0, b2) = (alpha, -alpha); let (a0, a1, a2) = (1.0 + alpha, -2.0 * w.cos(), 1.0 - alpha);
    let (mut x1, mut x2, mut y1, mut y2) = (0.0, 0.0, 0.0, 0.0);
    input.iter().map(|&x| { let y = (b0 * x + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x; y2 = y1; y1 = y; y }).collect()
}
fn pencil_tap(out: &mut [f32], at: f32, n: &mut Noise, loud: f32) {
    let start = (at * SR as f32) as usize;
    let raw: Vec<f32> = (start..out.len()).map(|_| n.next()).collect();
    let click = bandpass(&raw, 4200.0, 1.2);
    for (j, i) in (start..out.len()).enumerate() { let x = t(j);
        out[i] += loud * (click[j] * 1.6 * (-x / 0.004).exp() + 0.5 * (2.0 * PI * 210.0 * x).sin() * (-x / 0.018).exp()); }
}
fn synth(set: &str, start: bool) -> Vec<f32> {
    let mut n = Noise(0x9E37_79B9);
    let mut out;
    match set {
        "click" => { out = buf(0.08); let f = if start { 1750.0 } else { 1150.0 }; tone(&mut out, 0.0, f, 0.012, 1.0); tone(&mut out, 0.0, f * 2.0, 0.006, 0.3); }
        "pencil" => {
            if start { out = buf(0.09); pencil_tap(&mut out, 0.0, &mut n, 1.0); } else {
                out = buf(0.2);
                let len = (0.13 * SR as f32) as usize;
                let raw: Vec<f32> = (0..len).map(|_| n.next()).collect();
                let hiss = bandpass(&raw, 3200.0, 0.9);
                let mut grain = 0.0f32;
                for i in 0..len { let k = i as f32 / len as f32; grain = grain * 0.995 + 0.005 * n.next().abs();
                    out[i] += hiss[i] * (PI * k).sin().powf(1.5) * (0.6 + 6.0 * grain) * 1.4; }
                pencil_tap(&mut out, 0.135, &mut n, 0.45);
            }
        }
        "bell" => { out = buf(0.5); let (a, b) = if start { (880.0, 1318.5) } else { (1318.5, 880.0) }; bell_note(&mut out, 0.0, a); bell_note(&mut out, 0.075, b); }
        _ => { out = buf(0.14); if start { sweep(&mut out, 520.0, 1500.0, 0.07, 0.04); } else { sweep(&mut out, 1400.0, 480.0, 0.07, 0.04); } }
    }
    let fade = (0.004 * SR as f32) as usize; let len = out.len();
    for i in 0..fade.min(len) { out[len - 1 - i] *= i as f32 / fade as f32; }
    let peak = out.iter().fold(0.0f32, |m, x| m.max(x.abs())).max(1e-6);
    let target = if set == "pencil" { 0.75 } else { 0.55 };
    out.iter_mut().for_each(|x| *x *= target / peak);
    out
}
fn wav(samples: &[f32]) -> Vec<u8> {
    let data_len = (samples.len() * 2) as u32; let mut v = Vec::with_capacity(44 + data_len as usize);
    v.extend_from_slice(b"RIFF"); v.extend_from_slice(&(36 + data_len).to_le_bytes()); v.extend_from_slice(b"WAVEfmt ");
    v.extend_from_slice(&16u32.to_le_bytes()); v.extend_from_slice(&1u16.to_le_bytes()); v.extend_from_slice(&1u16.to_le_bytes());
    v.extend_from_slice(&SR.to_le_bytes()); v.extend_from_slice(&(SR * 2).to_le_bytes()); v.extend_from_slice(&2u16.to_le_bytes()); v.extend_from_slice(&16u16.to_le_bytes());
    v.extend_from_slice(b"data"); v.extend_from_slice(&data_len.to_le_bytes());
    for s in samples { v.extend_from_slice(&((s.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()); }
    v
}
fn system(start: bool) -> PathBuf { PathBuf::from(format!("/System/Library/Sounds/{}.aiff", if start { "Tink" } else { "Pop" })) }
/// Путь к звуку набора; синтезированные создаются при первом использовании.
pub fn file(set: &str, start: bool) -> PathBuf {
    match set {
        "system" => return system(start),
        "glass" => {
            let own = std::env::current_exe().ok().and_then(|e| {
                e.parent()?.parent().map(|c| c.join(format!("Resources/Sounds/qalam_{}.wav", if start { "start" } else { "stop" })))
            });
            return own.filter(|p| p.exists()).unwrap_or_else(|| system(start));
        }
        _ => {}
    }
    let dir = crate::settings::data_dir().join("sounds");
    let path = dir.join(format!("{set}_{}_v{VERSION}.wav", if start { "start" } else { "stop" }));
    if !path.exists() { let _ = std::fs::create_dir_all(&dir); let _ = std::fs::write(&path, wav(&synth(set, start))); }
    path
}
