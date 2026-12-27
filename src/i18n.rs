//! Язык самой программы: русский, узбекский (латиница) или английский.
//! В коде все надписи пишутся по-русски и оборачиваются в `tr(...)`; здесь — их переводы.

use std::sync::atomic::{AtomicU8, Ordering};

static UI: AtomicU8 = AtomicU8::new(0); // 0 — ru, 1 — uz, 2 — en

pub fn set(code: &str) {
    UI.store(
        match code {
            "uz" => 1,
            "en" => 2,
            _ => 0,
        },
        Ordering::SeqCst,
    );
}

pub fn code() -> &'static str {
    match UI.load(Ordering::SeqCst) {
        1 => "uz",
        2 => "en",
        _ => "ru",
    }
}

/// Язык системы (для первого запуска): узбекский или английский, иначе русский.
pub fn system_default() -> &'static str {
    let out = std::process::Command::new("/usr/bin/defaults")
        .args(["read", "-g", "AppleLanguages"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    let first = out
        .lines()
        .map(|l| l.trim().trim_matches(|c| c == '"' || c == ',' || c == ' '))
        .find(|l| !l.is_empty() && *l != "(" && *l != ")")
        .unwrap_or("");
    if first.starts_with("uz") {
        "uz"
    } else if first.starts_with("en") {
        "en"
    } else {
        "ru"
    }
}

/// Перевод русской надписи на текущий язык программы.
pub fn tr(ru: &'static str) -> &'static str {
    let i = UI.load(Ordering::SeqCst);
    if i == 0 {
        return ru;
    }
    match T.iter().find(|(r, _, _)| *r == ru) {
        Some((_, uz, en)) => {
            if i == 1 {
                uz
            } else {
                en
            }
        }
        None => ru,
    }
}

/// Перевод уже сохранённой строки (ошибки хранятся по-русски и переводятся при показе).
pub fn tr_s(ru: &str) -> String {
    match T.iter().find(|(r, _, _)| *r == ru) {
        Some((r, _, _)) => tr(r).to_string(),
        None => {
            // «сервер обновлений ответил ошибкой 500»
            let p = "сервер обновлений ответил ошибкой ";
            match ru.strip_prefix(p) {
                Some(rest) => format!("{}{rest}", tr(p)),
                None => ru.to_string(),
            }
        }
    }
}

/// (русский, узбекский, английский)
static T: &[(&str, &str, &str)] = &[
    // меню значка и состояние
    ("Загрузка модели…", "Model yuklanmoqda…", "Loading model…"),
    ("Запись… (Esc — отмена)", "Yozilmoqda… (Esc — bekor qilish)", "Recording… (Esc to cancel)"),
    ("Распознаю…", "Matnga aylantirilmoqda…", "Transcribing…"),
    (
        "Нужны разрешения: Мониторинг ввода и Универсальный доступ",
        "Ruxsatlar kerak: Input Monitoring va Accessibility",
        "Permissions needed: Input Monitoring and Accessibility",
    ),
    (
        "Ошибка, подробности в журнале ~/Library/Logs/Qalam.log",
        "Xatolik, tafsilotlar jurnalda: ~/Library/Logs/Qalam.log",
        "Error, details in ~/Library/Logs/Qalam.log",
    ),
    ("Qalam готов к диктовке", "Qalam tayyor", "Qalam is ready"),
    ("Qalam готов · ", "Qalam tayyor · ", "Qalam ready · "),
    ("Язык: ", "Til: ", "Language: "),
    ("Настройки…", "Sozlamalar…", "Settings…"),
    ("⚠️ Дать разрешения…", "⚠️ Ruxsat berish…", "⚠️ Grant permissions…"),
    ("Выйти из Qalam", "Qalamdan chiqish", "Quit Qalam"),
    ("Закрыть окно", "Oynani yopish", "Close Window"),
    ("Выйти", "Chiqish", "Quit"),
    ("Правка", "Tahrir", "Edit"),
    ("Отменить", "Bekor qilish", "Undo"),
    ("Повторить действие", "Qaytarish", "Redo"),
    ("Вырезать", "Kesish", "Cut"),
    ("Скопировать", "Nusxa olish", "Copy"),
    ("Вставить", "Qoʻyish", "Paste"),
    ("Выбрать все", "Hammasini belgilash", "Select All"),
    ("Нажмите нужную клавишу… (Esc — отмена)", "Kerakli tugmani bosing… (Esc — bekor qilish)", "Press the key… (Esc to cancel)"),
    ("Настройки Qalam", "Qalam sozlamalari", "Qalam Settings"),
    // языки речи
    ("Узбекский + русский + английский", "Oʻzbek + rus + ingliz", "Uzbek + Russian + English"),
    ("Узбекский", "Oʻzbek tili", "Uzbek"),
    ("Русский", "Rus tili", "Russian"),
    ("English", "Ingliz tili", "English"),
    // клавиши
    ("правый ⌥ Option", "oʻng ⌥ Option", "right ⌥ Option"),
    ("левый ⌥ Option", "chap ⌥ Option", "left ⌥ Option"),
    ("правый ⌘ Command", "oʻng ⌘ Command", "right ⌘ Command"),
    ("левый ⌘ Command", "chap ⌘ Command", "left ⌘ Command"),
    ("правый ⇧ Shift", "oʻng ⇧ Shift", "right ⇧ Shift"),
    ("левый ⇧ Shift", "chap ⇧ Shift", "left ⇧ Shift"),
    ("правый ⌃ Control", "oʻng ⌃ Control", "right ⌃ Control"),
    ("левый ⌃ Control", "chap ⌃ Control", "left ⌃ Control"),
    ("Пробел", "Boʻsh joy", "Space"),
    ("` (слева от 1)", "` (1 dan chapda)", "` (left of 1)"),
    ("клавиша №", "tugma №", "key #"),
    // ошибки скачивания и обновлений
    ("нет связи или файл недоступен", "internet yoʻq yoki fayl mavjud emas", "no connection or file unavailable"),
    ("файл повреждён", "fayl buzilgan", "file is damaged"),
    ("обновления не настроены", "yangilanishlar sozlanmagan", "updates are not set up"),
    (
        "ключ обновлений истёк — нужна новая версия вручную",
        "yangilanish kaliti muddati tugagan — yangi versiyani qoʻlda oʻrnating",
        "update key expired — install the new version manually",
    ),
    ("сервер обновлений занят, попробуйте через час", "yangilanish serveri band, bir soatdan keyin urinib koʻring", "update server is busy, try again in an hour"),
    ("обновлений пока нет", "hozircha yangilanish yoʻq", "no updates yet"),
    (
        "сервер обновлений недоступен, проверьте интернет",
        "yangilanish serveri ishlamayapti, internetni tekshiring",
        "update server unreachable, check your internet",
    ),
    ("сервер обновлений ответил ошибкой ", "yangilanish serveri xato qaytardi: ", "update server returned error "),
    ("непонятный ответ сервера", "server javobi tushunarsiz", "unexpected server response"),
    ("в новой версии нет файла .dmg", "yangi versiyada .dmg fayli yoʻq", "the new version has no .dmg file"),
    ("Qalam запущен не из папки приложения", "Qalam ilovalar papkasidan ishga tushirilmagan", "Qalam is not running from an app folder"),
    ("не удалось скачать обновление", "yangilanishni yuklab boʻlmadi", "could not download the update"),
    ("файл обновления повреждён", "yangilanish fayli buzilgan", "the update file is damaged"),
    (
        "этот Qalam собран без постоянной подписи — поставьте новую версию вручную",
        "bu Qalam doimiy imzosiz yigʻilgan — yangi versiyani qoʻlda oʻrnating",
        "this Qalam has no permanent signature — install the new version manually",
    ),
    (
        "подпись обновления не совпадает — установка отменена",
        "yangilanish imzosi mos kelmadi — oʻrnatish bekor qilindi",
        "update signature does not match — installation cancelled",
    ),
    // скачиваемые языки
    ("Арабский", "Arab tili", "Arabic"),
    ("Турецкий", "Turk tili", "Turkish"),
    ("Азербайджанский", "Ozarbayjon tili", "Azerbaijani"),
    ("Казахский", "Qozoq tili", "Kazakh"),
    ("Киргизский", "Qirgʻiz tili", "Kyrgyz"),
    ("Таджикский", "Tojik tili", "Tajik"),
    ("Туркменский", "Turkman tili", "Turkmen"),
    ("Татарский", "Tatar tili", "Tatar"),
    ("Башкирский", "Boshqird tili", "Bashkir"),
    ("Персидский", "Fors tili", "Persian"),
    ("Немецкий", "Nemis tili", "German"),
    ("Французский", "Fransuz tili", "French"),
    ("Испанский", "Ispan tili", "Spanish"),
    ("Итальянский", "Italyan tili", "Italian"),
    ("Португальский", "Portugal tili", "Portuguese"),
    ("Китайский", "Xitoy tili", "Chinese"),
    ("Кантонский", "Kanton tili", "Cantonese"),
    ("Японский", "Yapon tili", "Japanese"),
    ("Корейский", "Koreys tili", "Korean"),
    ("Хинди", "Hind tili", "Hindi"),
    ("Урду", "Urdu tili", "Urdu"),
    ("Маратхи", "Marathi tili", "Marathi"),
    ("Иврит", "Ivrit tili", "Hebrew"),
    ("Грузинский", "Gruzin tili", "Georgian"),
    ("Армянский", "Arman tili", "Armenian"),
    ("Белорусский", "Belarus tili", "Belarusian"),
    ("Польский", "Polyak tili", "Polish"),
    ("Чешский", "Chex tili", "Czech"),
    ("Словацкий", "Slovak tili", "Slovak"),
    ("Болгарский", "Bolgar tili", "Bulgarian"),
    ("Сербский", "Serb tili", "Serbian"),
    ("Хорватский", "Xorvat tili", "Croatian"),
    ("Боснийский", "Bosniya tili", "Bosnian"),
    ("Словенский", "Sloven tili", "Slovenian"),
    ("Македонский", "Makedon tili", "Macedonian"),
    ("Греческий", "Grek tili", "Greek"),
    ("Румынский", "Rumin tili", "Romanian"),
    ("Албанский", "Alban tili", "Albanian"),
    ("Венгерский", "Venger tili", "Hungarian"),
    ("Финский", "Fin tili", "Finnish"),
    ("Эстонский", "Eston tili", "Estonian"),
    ("Литовский", "Litva tili", "Lithuanian"),
    ("Латышский", "Latish tili", "Latvian"),
    ("Нидерландский", "Niderland tili", "Dutch"),
    ("Шведский", "Shved tili", "Swedish"),
    ("Норвежский", "Norveg tili", "Norwegian"),
    ("Датский", "Daniya tili", "Danish"),
    ("Исландский", "Island tili", "Icelandic"),
    ("Африкаанс", "Afrikaans tili", "Afrikaans"),
    ("Монгольский", "Moʻgʻul tili", "Mongolian"),
    ("Курдский", "Kurd tili", "Kurdish"),
    ("Амхарский", "Amxar tili", "Amharic"),
    ("Индонезийский", "Indonez tili", "Indonesian"),
    ("Малайский", "Malay tili", "Malay"),
    ("Вьетнамский", "Vyetnam tili", "Vietnamese"),
    ("Тайский", "Tay tili", "Thai"),
    ("Лаосский", "Laos tili", "Lao"),
    ("Бирманский", "Birma tili", "Burmese"),
    ("Кхмерский", "Kxmer tili", "Khmer"),
    ("Бенгальский", "Bengal tili", "Bengali"),
    ("Тамильский", "Tamil tili", "Tamil"),
    ("Телугу", "Telugu tili", "Telugu"),
    ("Каннада", "Kannada tili", "Kannada"),
    ("Малаялам", "Malayalam tili", "Malayalam"),
    ("Гуджарати", "Gujarati tili", "Gujarati"),
    ("Панджаби", "Panjobi tili", "Punjabi"),
    ("Сингальский", "Singal tili", "Sinhala"),
];

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_catalog_name_translated() {
        for i in crate::catalog::ITEMS {
            assert!(T.iter().any(|(r, _, _)| *r == i.name), "нет перевода: {}", i.name);
        }
    }
}
