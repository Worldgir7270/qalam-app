// Распознавание «на лету»: звук с микрофона → 16 кГц → tinyasr Session (узбекская модель, режим Mixed).
// Каждое законченное предложение дополнительно проверяется русской моделью: если речь была русской, а Mixed
// написал её латиницей (транслитом), берётся русский вариант кириллицей.
use tinyasr::{Event, Models, Options, Session, Word};

pub const SR: u32 = 16000;
const LEAD: usize = 8000; // 0.5 с тишины в начале: без неё теряется первое слово
const TRAIL: usize = 9600; // 0.6 с тишины в конце

fn debug() -> bool {
    std::env::var_os("DIKT_DEBUG").is_some()
}

pub struct Engine {
    pub uz: Models,
    /// Модель en-ru-uk: русский и английский.
    pub ru: Option<Models>,
    /// Скачанные модели загружаются при первом выборе языка (экономия памяти).
    pub extra: std::sync::Mutex<std::collections::HashMap<&'static str, &'static Models>>,
    pub vad_path: std::path::PathBuf,
    pub threads: usize,
}

/// Буквы модели (новая латиница ö/ş/ç/ğ) → как выбрал человек: действующая латиница oʻ/sh/ch/gʻ
/// или без изменений (новый алфавит). Кириллицу модель пишет сама (язык uz-Cyrl).
pub fn letters(s: &str, script: crate::settings::UzScript) -> String {
    if script == crate::settings::UzScript::New {
        s.to_string()
    } else {
        fix_letters(s)
    }
}

/// Буквы модели ö/ş/ç/ğ → принятая узбекская латиница oʻ/sh/ch/gʻ.
pub fn fix_letters(s: &str) -> String {
    let mut o = String::with_capacity(s.len() + 8);
    for c in s.chars() {
        match c {
            'ö' => o.push_str("oʻ"),
            'Ö' => o.push_str("Oʻ"),
            'ğ' => o.push_str("gʻ"),
            'Ğ' => o.push_str("Gʻ"),
            'ş' => o.push_str("sh"),
            'Ş' => o.push_str("Sh"),
            'ç' => o.push_str("ch"),
            'Ç' => o.push_str("Ch"),
            _ => o.push(c),
        }
    }
    o
}

pub fn join_words<'a>(ws: impl IntoIterator<Item = &'a Word>) -> String {
    let mut s = String::new();
    for w in ws {
        if !(w.join || s.is_empty()) {
            s.push(' ');
        }
        s.push_str(&w.text);
    }
    s
}

fn word_count(s: &str) -> usize {
    s.split_whitespace().filter(|w| w.chars().any(|c| c.is_alphabetic())).count()
}

fn latin_share(s: &str) -> f32 {
    let (mut lat, mut all) = (0usize, 0usize);
    for c in s.chars().filter(|c| c.is_alphabetic()) {
        all += 1;
        if c.is_ascii_alphabetic() || "öşçğÖŞÇĞʻ".contains(c) {
            lat += 1;
        }
    }
    if all == 0 { 0.0 } else { lat as f32 / all as f32 }
}

/// Распознать готовый кусок 16 кГц целиком (с тишиной по краям).
pub fn transcribe(m: &Models, lang: &str, audio: &[f32], phrases: &[&str]) -> String {
    let mut t = tinyasr::Transcription::new(m, &[lang], tinyasr::DEFAULT_BEAM);
    if !phrases.is_empty() {
        t.set_context_phrases(phrases, 0.0);
    }
    t.push(&vec![0.0; LEAD]);
    t.push(audio);
    t.push(&vec![0.0; 24000]);
    t.finish();
    let mut s = String::new();
    for ws in t.by_ref() {
        let p = join_words(&ws);
        if !p.is_empty() {
            if !s.is_empty() {
                s.push(' ');
            }
            s.push_str(&p);
        }
    }
    s
}

impl Engine {
    /// Скачанная модель (файл из catalog). Нет файла — None (если удалили, больше не используется).
    pub fn model(&self, file: &'static str) -> Option<&'static Models> {
        // Файл удалён — язык недоступен. Уже загруженную модель не выбрасываем: она остаётся в памяти
        // и будет снова использована, если язык скачают ещё раз (без повторной загрузки и утечки памяти).
        let Some(path) = crate::catalog::path(file) else {
            return None;
        };
        if let Some(m) = self.extra.lock().unwrap().get(file) {
            return Some(*m);
        }
        match Models::load_file(&path, &self.vad_path) {
            Ok(mut m) => {
                m.set_threads(self.threads);
                let m: &'static Models = Box::leak(Box::new(m));
                self.extra.lock().unwrap().insert(file, m);
                Some(m)
            }
            Err(e) => {
                crate::log(&format!("model {file} not loaded: {e}"));
                None
            }
        }
    }

    /// Модель и код языка для скачанного языка.
    pub fn dl(&self, code: &str) -> Option<(&'static Models, &'static str)> {
        let item = crate::catalog::find(code)?;
        let m = self.model(item.file)?;
        let langs = m.langs();
        let l = langs
            .iter()
            .find(|l| **l == code)
            .or_else(|| langs.iter().find(|l| l.starts_with(code)))
            .or(langs.first())
            .copied()?;
        Some((m, l))
    }

    /// Предложение: слова Mixed-модели и звук этого предложения. Возвращает окончательный текст.
    pub fn sentence(&self, uz_text: &str, audio: &[f32], phrases: &[&str], script: crate::settings::UzScript) -> String {
        if let Some(ru) = &self.ru {
            // Проверяем русской моделью только «латинские» предложения: русское, записанное транслитом.
            if latin_share(uz_text) > 0.6 && word_count(uz_text) >= 2 {
                let r = transcribe(ru, "ru", audio, phrases);
                let (nr, nu) = (word_count(&r), word_count(uz_text));
                if latin_share(&r) < 0.3 && nr * 10 >= nu * 7 && nr <= nu * 2 + 2 {
                    return r;
                }
            }
        }
        letters(uz_text, script)
    }
}

/// Пересчёт частоты микрофона в 16 кГц (окно sinc), по мере поступления звука.
pub struct Resampler {
    from: u32,
    src: Vec<f32>,
    base: usize, // номер первого сэмпла в src (старое выбрасывается)
    pos: f64,    // позиция следующего выходного сэмпла во входных сэмплах
    half: usize,
    cutoff: f64,
}

impl Resampler {
    pub fn new(from: u32) -> Resampler {
        let cutoff = (SR as f64 / from as f64).min(1.0) * 0.92;
        Resampler { from, src: Vec::new(), base: 0, pos: 0.0, half: (12.0 / cutoff).ceil() as usize, cutoff }
    }

    pub fn push(&mut self, x: &[f32], out: &mut Vec<f32>) {
        if self.from == SR {
            out.extend_from_slice(x);
            return;
        }
        self.src.extend_from_slice(x);
        let step = self.from as f64 / SR as f64;
        let h = self.half as isize;
        loop {
            let c = self.pos.floor() as isize;
            let end = self.base as isize + self.src.len() as isize;
            if c + h >= end {
                break;
            }
            let frac = self.pos - c as f64;
            let (mut acc, mut norm) = (0.0f64, 0.0f64);
            for j in (c - h + 1)..=(c + h) {
                let d = j as f64 - c as f64 - frac;
                let xx = d * self.cutoff;
                let sinc = if xx.abs() < 1e-9 { 1.0 } else { (std::f64::consts::PI * xx).sin() / (std::f64::consts::PI * xx) };
                let win = 0.5 + 0.5 * (std::f64::consts::PI * d / (h as f64 + 1.0)).cos();
                let w = sinc * win;
                norm += w;
                let i = j - self.base as isize;
                if i >= 0 {
                    acc += w * self.src[i as usize] as f64;
                }
            }
            out.push((acc / norm) as f32);
            self.pos += step;
        }
        // выбросить уже ненужное начало
        let keep_from = (self.pos.floor() as isize - h - 2).max(self.base as isize) as usize;
        if keep_from > self.base + 4096 {
            self.src.drain(..keep_from - self.base);
            self.base = keep_from;
        }
    }
}

/// Одна диктовка: от нажатия до отпускания клавиши.
pub struct Live<'m> {
    e: &'m Engine,
    m: &'m Models,
    lang: &'static str,
    check_ru: bool,
    script: crate::settings::UzScript,
    phrases: Vec<String>,
    s: Session<'m>,
    rs: Resampler,
    audio: Vec<f32>, // весь звук 16 кГц с начала сессии (вместе с тишиной в начале)
    fed: usize,      // сколько из audio уже отдано Session
    committed: Vec<String>,
    partial: String,
    last_end: f32, // конец последнего законченного предложения (с)
}

impl<'m> Live<'m> {
    /// `lang`: Mixed — узбекская модель (узб. латиницей + русский кириллицей) с перепроверкой русских фраз;
    /// Uz — только узбекский латиницей; Ru — только русский (модель en-ru-uk). `phrases`: свой словарь.
    pub fn new(e: &'m Engine, mic_rate: u32, mode: crate::settings::Lang, script: crate::settings::UzScript, phrases: Vec<String>) -> Live<'m> {
        use crate::settings::{Lang, UzScript};
        let cyrl = script == UzScript::Cyrl;
        let dl = if let Lang::Dl(c) = mode { e.dl(c) } else { None };
        let (m, lang, check_ru) = match (mode, &e.ru, dl) {
            (Lang::Ru, Some(ru), _) => (ru, "ru", false),
            (Lang::En, Some(ru), _) => (ru, "en", false),
            (Lang::Dl(_), _, Some((m, l))) => (m, l, false),
            // кириллицей модель пишет и узбекский, и русский сама; английский остаётся латиницей
            (Lang::Uz, _, _) | (Lang::Mixed, _, _) if cyrl => (&e.uz, "uz-Cyrl", false),
            (Lang::Uz, _, _) => (&e.uz, "uz-Latn", false),
            _ => (&e.uz, "uz-Latin-Russian", true),
        };
        let t0 = std::time::Instant::now();
        let opt = Options { clock: Some(Box::new(move || t0.elapsed().as_secs_f64())), ..Options::default() };
        let mut s = Session::new(m, &[lang], opt);
        if !phrases.is_empty() {
            let p: Vec<&str> = phrases.iter().map(|x| x.as_str()).collect();
            s.set_context_phrases(&p, 0.0);
        }
        Live {
            e,
            m,
            lang,
            check_ru,
            script,
            phrases,
            s,
            rs: Resampler::new(mic_rate),
            audio: vec![0.0; LEAD],
            fed: 0,
            committed: Vec::new(),
            partial: String::new(),
            last_end: 0.0,
        }
    }

    fn finalize(&self, text: &str, audio: &[f32]) -> String {
        if self.check_ru {
            let p: Vec<&str> = self.phrases.iter().map(|x| x.as_str()).collect();
            self.e.sentence(text, audio, &p, self.script)
        } else {
            self.fix(text)
        }
    }

    /// Буквы по выбранному письму; для скачанных и не узбекских языков — как раньше.
    fn fix(&self, text: &str) -> String {
        if self.lang.starts_with("uz") {
            letters(text, self.script)
        } else {
            fix_letters(text)
        }
    }

    /// Новый звук с микрофона (моно, частота микрофона).
    pub fn push(&mut self, raw: &[f32]) {
        let mut out = Vec::with_capacity(raw.len());
        self.rs.push(raw, &mut out);
        self.audio.extend_from_slice(&out);
        let chunk = self.audio[self.fed..].to_vec();
        self.fed = self.audio.len();
        let ev = self.s.push(&chunk);
        self.handle(ev);
    }

    /// Клавиша отпущена. Недописанный хвост (после последнего законченного предложения) распознаётся заново
    /// целиком: потоковый режим в конце иногда теряет последние слова.
    pub fn finish(&mut self) {
        self.audio.extend_from_slice(&vec![0.0; TRAIL]);
        let a = ((self.last_end + 0.05) * SR as f32) as usize;
        let rest = &self.audio[a.min(self.audio.len())..];
        let mut t = tinyasr::Transcription::new(self.m, &[self.lang], tinyasr::DEFAULT_BEAM);
        if !self.phrases.is_empty() {
            let p: Vec<&str> = self.phrases.iter().map(|x| x.as_str()).collect();
            t.set_context_phrases(&p, 0.0);
        }
        t.push(&vec![0.0; LEAD]);
        t.push(rest);
        t.push(&vec![0.0; 24000]);
        t.finish();
        let mut pieces = Vec::new();
        for ws in t.by_ref() {
            if ws.is_empty() {
                continue;
            }
            let txt = join_words(&ws);
            let lead = LEAD as f32 / SR as f32;
            let s0 = ((ws[0].start - lead - 0.25).max(0.0) * SR as f32) as usize;
            let s1 = (((ws[ws.len() - 1].end - lead + 0.35).max(0.0) * SR as f32) as usize).min(rest.len());
            let fixed = self.finalize(&txt, &rest[s0.min(s1)..s1]);
            if debug() {
                eprintln!("TAIL {txt:?} -> {fixed:?}");
            }
            if !fixed.trim().is_empty() {
                pieces.push(fixed.trim().to_string());
            }
        }
        // Страховка: полный проход иногда возвращает пустоту на куске, который потоковый режим уже слышал.
        // Тогда берём то, что было на экране (потоковый текст), с той же проверкой русского.
        let full = pieces.join(" ");
        let shown = self.partial.clone();
        if word_count(&full) * 10 < word_count(&shown) * 6 {
            if debug() {
                eprintln!("TAIL fallback to partial {shown:?} (full pass gave {full:?})");
            }
            let fixed = self.finalize(&shown, rest);
            if !fixed.trim().is_empty() {
                self.committed.push(fixed.trim().to_string());
            }
        } else {
            self.committed.extend(pieces);
        }
        self.partial.clear();
    }

    fn handle(&mut self, ev: Vec<Event>) {
        for e in ev {
            match e {
                Event::Commit(ws) if !ws.is_empty() => {
                    let t = join_words(&ws);
                    let a = ((ws[0].start - 0.25).max(0.0) * SR as f32) as usize;
                    let b = (((ws[ws.len() - 1].end + 0.35) * SR as f32) as usize).min(self.audio.len());
                    let text = self.finalize(&t, &self.audio[a.min(b)..b]);
                    if debug() {
                        eprintln!("COMMIT [{:.2}-{:.2}] {t:?} -> {text:?}", ws[0].start, ws[ws.len() - 1].end);
                    }
                    self.last_end = ws[ws.len() - 1].end;
                    if !text.trim().is_empty() {
                        self.committed.push(text.trim().to_string());
                    }
                    self.partial.clear();
                }
                Event::Replace(ws) => {
                    self.committed = vec![self.fix(&join_words(&ws))];
                }
                Event::Partial { open, tail } => {
                    self.partial = join_words(open.iter().chain(tail.iter()));
                }
                _ => {}
            }
        }
    }

    /// Текст, который сейчас должен стоять на экране.
    pub fn text(&self) -> String {
        let mut s = self.committed.join(" ");
        if !self.partial.is_empty() {
            if !s.is_empty() {
                s.push(' ');
            }
            s.push_str(&self.fix(&self.partial));
        }
        // Точку в самом конце не ставим (по просьбе владельца). Многоточие, «?» и «!» остаются,
        // точки между предложениями внутри текста тоже.
        drop_final_period(&mut s);
        s
    }

    /// Закончилась ли надиктовка законченным предложением (точку в конце мы убираем, но помним о ней).
    pub fn ended_sentence(&self) -> bool {
        self.committed.last().is_some_and(|t| {
            let t = t.trim_end();
            t.ends_with('.') && !t.ends_with("..")
        })
    }

    /// Секунд звука получено.
    pub fn seconds(&self) -> f32 {
        self.audio.len().saturating_sub(LEAD) as f32 / SR as f32
    }

    /// Звук 16 кГц этой диктовки (для отладки).
    pub fn audio(&self) -> &[f32] {
        &self.audio
    }
}

#[cfg(test)]
mod tests {
    // Проверка распознавания на последней диктовке: cargo test --release recognize_last -- --ignored --nocapture
    #[test]
    #[ignore]
    fn recognize_last() {
        let d = crate::settings::data_dir();
        let b = std::fs::read(d.join("last.f32")).expect("last.f32");
        let a: Vec<f32> = b.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
        let t0 = std::time::Instant::now();
        let m = tinyasr::Models::load_file(d.join("uz.tzf"), d.join("vad.onnx")).expect("load");
        let s = super::transcribe(&m, "uz-Latin-Russian", &a, &[]);
        println!("arch {} | {:.1}s audio in {:.2}s: {s:?}", std::env::consts::ARCH, a.len() as f32 / 16000.0, t0.elapsed().as_secs_f32());
        assert!(!s.trim().is_empty());
    }
}

/// Убрать точку в самом конце (многоточие, «?» и «!» остаются) и хвостовые пробелы.
pub fn drop_final_period(s: &mut String) {
    let t = s.trim_end().len();
    s.truncate(t);
    if s.ends_with('.') && !s.ends_with("..") {
        s.pop();
    }
}

#[cfg(test)]
mod text_tests {
    use super::drop_final_period;
    fn d(x: &str) -> String {
        let mut s = x.to_string();
        drop_final_period(&mut s);
        s
    }
    #[test]
    fn uz_script_letters() {
        use crate::settings::UzScript;
        assert_eq!(super::letters("Özbekiston, şahar, çoy, ğalaba", UzScript::Old), "Oʻzbekiston, shahar, choy, gʻalaba");
        assert_eq!(super::letters("Özbekiston, şahar, çoy, ğalaba", UzScript::New), "Özbekiston, şahar, çoy, ğalaba");
    }

    #[test]
    fn final_period() {
        assert_eq!(d("Привет. Как дела."), "Привет. Как дела");
        assert_eq!(d("Salom dunyo. "), "Salom dunyo");
        assert_eq!(d("Подожди..."), "Подожди...");
        assert_eq!(d("Правда?"), "Правда?");
        assert_eq!(d("Ура!"), "Ура!");
        assert_eq!(d(""), "");
        assert_eq!(d("."), "");
    }
}
