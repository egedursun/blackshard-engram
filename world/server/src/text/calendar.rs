use crate::protocol::{DayPart, Season};

pub const MONTHS: [(&str, &str); 12] = [
    ("Ocak", "January"),
    ("Şubat", "February"),
    ("Mart", "March"),
    ("Nisan", "April"),
    ("Mayıs", "May"),
    ("Haziran", "June"),
    ("Temmuz", "July"),
    ("Ağustos", "August"),
    ("Eylül", "September"),
    ("Ekim", "October"),
    ("Kasım", "November"),
    ("Aralık", "December"),
];

pub const WEEKDAYS: [(&str, &str); 7] = [
    ("Pazartesi", "Monday"),
    ("Salı", "Tuesday"),
    ("Çarşamba", "Wednesday"),
    ("Perşembe", "Thursday"),
    ("Cuma", "Friday"),
    ("Cumartesi", "Saturday"),
    ("Pazar", "Sunday"),
];

pub fn season_name(season: Season) -> (&'static str, &'static str) {
    match season {
        Season::Winter => ("kış", "winter"),
        Season::Spring => ("ilkbahar", "spring"),
        Season::Summer => ("yaz", "summer"),
        Season::Autumn => ("sonbahar", "autumn"),
    }
}

pub fn part_name(part: DayPart) -> (&'static str, &'static str) {
    match part {
        DayPart::Morning => ("sabah", "morning"),
        DayPart::Noon => ("öğle", "midday"),
        DayPart::Evening => ("akşam", "evening"),
        DayPart::Night => ("gece", "night"),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CalendarWords {
    Fact,
    Now,
    Long,
}

pub fn calendar_words(words: CalendarWords) -> (&'static str, &'static str) {
    match words {
        CalendarWords::Fact => (
            "Bugün {day} {month} {year}, {weekday}. Saat {time}. Mevsim: {season}. Günün vakti: {part}.",
            "Today is {weekday}, {day} {month} {year}. The time is {time}. The season: {season}. The time of day: {part}.",
        ),
        CalendarWords::Now => (
            "{day} {month} {year} {weekday}, saat {time}; mevsim {season}, {part} vakti",
            "{weekday}, {day} {month} {year}, {time}; the season is {season}, {part}",
        ),
        CalendarWords::Long => ("{day} {month} {year} {weekday}, saat {time}", "{weekday}, {day} {month} {year}, {time}"),
    }
}
