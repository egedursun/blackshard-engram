use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{Datelike, Days, Months, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};

use crate::db::AnswerStatus;
use crate::error::{AppError, AppResult};

const MAX_AGE: u32 = 130;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Precision {
    Day,
    Month,
    Season,
    Year,
    Age,
    Range,
}

impl Precision {
    pub fn as_str(self) -> &'static str {
        match self {
            Precision::Day => "day",
            Precision::Month => "month",
            Precision::Season => "season",
            Precision::Year => "year",
            Precision::Age => "age",
            Precision::Range => "range",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Season {
    Winter,
    Spring,
    Summer,
    Autumn,
}

const SEASONS: [(Season, &str); 4] = [(Season::Winter, "winter"), (Season::Spring, "spring"), (Season::Summer, "summer"), (Season::Autumn, "autumn")];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Spec {
    Day(NaiveDate),
    Month(i32, u32),
    Season(i32, Season),
    Year(i32),
    Age(u32, u32),
    Range(i32, i32),
}

impl Spec {
    fn parse(raw: &str) -> Option<Spec> {
        let s = raw.trim();
        if let Some(ages) = s.strip_prefix("age:") {
            let (a, b) = ages.split_once('-').unwrap_or((ages, ages));
            let (a, b) = (number(a)? as u32, number(b)? as u32);
            return (a <= b && b <= MAX_AGE).then_some(Spec::Age(a, b));
        }
        if let Some((a, b)) = s.split_once("..") {
            let (a, b) = (year(a)?, year(b)?);
            return (a < b).then_some(Spec::Range(a, b));
        }
        if s.len() == 4 {
            return year(s).map(Spec::Year);
        }
        let (y, rest) = s.split_once('-')?;
        let y = year(y)?;
        if let Some(&(season, _)) = SEASONS.iter().find(|(_, name)| *name == rest) {
            return Some(Spec::Season(y, season));
        }
        if rest.len() == 2 {
            let m = number(rest)? as u32;
            return (1..=12).contains(&m).then_some(Spec::Month(y, m));
        }
        if is_valid_date(s) {
            return NaiveDate::parse_from_str(s, "%Y-%m-%d").ok().map(Spec::Day);
        }
        None
    }

    fn canonical(self) -> String {
        match self {
            Spec::Day(d) => iso(d),
            Spec::Month(y, m) => format!("{y:04}-{m:02}"),
            Spec::Season(y, s) => format!("{y:04}-{}", SEASONS.iter().find(|(x, _)| *x == s).map(|(_, n)| *n).unwrap_or("summer")),
            Spec::Year(y) => format!("{y:04}"),
            Spec::Age(a, b) if a == b => format!("age:{a}"),
            Spec::Age(a, b) => format!("age:{a}-{b}"),
            Spec::Range(a, b) => format!("{a:04}..{b:04}"),
        }
    }

    fn precision(self) -> Precision {
        match self {
            Spec::Day(_) => Precision::Day,
            Spec::Month(..) => Precision::Month,
            Spec::Season(..) => Precision::Season,
            Spec::Year(_) => Precision::Year,
            Spec::Age(..) => Precision::Age,
            Spec::Range(..) => Precision::Range,
        }
    }

    fn span(self, birth: NaiveDate) -> Option<(NaiveDate, NaiveDate)> {
        match self {
            Spec::Day(d) => Some((d, d)),
            Spec::Month(y, m) => Some((ymd(y, m, 1)?, month_end(y, m)?)),
            Spec::Season(y, Season::Winter) => Some((ymd(y - 1, 12, 1)?, month_end(y, 2)?)),
            Spec::Season(y, Season::Spring) => Some((ymd(y, 3, 1)?, ymd(y, 5, 31)?)),
            Spec::Season(y, Season::Summer) => Some((ymd(y, 6, 1)?, ymd(y, 8, 31)?)),
            Spec::Season(y, Season::Autumn) => Some((ymd(y, 9, 1)?, ymd(y, 11, 30)?)),
            Spec::Year(y) => Some((ymd(y, 1, 1)?, ymd(y, 12, 31)?)),
            Spec::Age(a, b) => {
                let from = birth.checked_add_months(Months::new(a * 12))?;
                let to = birth.checked_add_months(Months::new((b + 1) * 12))?.checked_sub_days(Days::new(1))?;
                Some((from, to))
            }
            Spec::Range(a, b) => Some((ymd(a, 1, 1)?, ymd(b, 12, 31)?)),
        }
    }
}

fn number(s: &str) -> Option<i64> {
    (!s.is_empty() && s.len() <= 4 && s.bytes().all(|b| b.is_ascii_digit())).then(|| s.parse().ok()).flatten()
}

fn year(s: &str) -> Option<i32> {
    (s.len() == 4).then(|| number(s)).flatten().map(|y| y as i32).filter(|y| (1800..=9999).contains(y))
}

fn ymd(y: i32, m: u32, d: u32) -> Option<NaiveDate> {
    NaiveDate::from_ymd_opt(y, m, d)
}

fn month_end(y: i32, m: u32) -> Option<NaiveDate> {
    let next = if m == 12 { ymd(y + 1, 1, 1)? } else { ymd(y, m + 1, 1)? };
    next.pred_opt()
}

fn iso(d: NaiveDate) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), d.month(), d.day())
}

fn day(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct When {
    pub spec: String,
    pub precision: Precision,
    pub from: String,
    pub to: String,
}

pub fn years_between(from: &str, to: &str) -> Vec<i64> {
    let start: i64 = from.get(0..4).and_then(|y| y.parse().ok()).unwrap_or(0);
    let end: i64 = to.get(0..4).and_then(|y| y.parse().ok()).unwrap_or(start);
    if start == 0 || end < start {
        return Vec::new();
    }
    (start..=end).collect()
}

pub fn precision_of(spec: &str) -> Precision {
    Spec::parse(spec).map(Spec::precision).unwrap_or(Precision::Day)
}

pub fn resolve(spec: &str, birth: Option<&str>) -> AppResult<When> {
    let birth = birth.ok_or_else(|| AppError::Validation(crate::t!("core.memory.birth_date_required")))?;
    let birth = day(birth).ok_or_else(|| AppError::Validation(crate::t!("core.memory.invalid_birth_date")))?;
    let parsed = Spec::parse(spec).ok_or_else(|| AppError::Validation(crate::t!("core.memory.invalid_date")))?;
    let (from, to) = parsed.span(birth).ok_or_else(|| AppError::Validation(crate::t!("core.memory.invalid_date")))?;
    let latest = day(&latest_allowed_day()).unwrap_or(to);
    if from > latest {
        return Err(AppError::Validation(crate::t!("core.memory.future_date")));
    }
    if to < birth {
        return Err(AppError::Validation(crate::t!("core.memory.before_birth")));
    }
    Ok(When { spec: parsed.canonical(), precision: parsed.precision(), from: iso(from.max(birth)), to: iso(to.min(latest)) })
}

#[derive(Debug, Clone)]
pub struct MemoryRow {
    pub id: String,
    pub date_spec: String,
    pub date_from: String,
    pub date_to: String,
    pub audio_file: Option<String>,
    pub duration_ms: i64,
    pub raw_text: Option<String>,
    pub edited_text: Option<String>,
    pub transcribed_at: Option<i64>,
    pub edited_at: Option<i64>,
    pub transcription_ms: Option<i64>,
    pub word_count: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

impl MemoryRow {
    pub fn status(&self) -> AnswerStatus {
        if self.edited_text.is_some() {
            AnswerStatus::Edited
        } else if self.raw_text.is_some() {
            AnswerStatus::Transcribed
        } else {
            AnswerStatus::Recorded
        }
    }

    pub fn when(&self) -> When {
        When { spec: self.date_spec.clone(), precision: precision_of(&self.date_spec), from: self.date_from.clone(), to: self.date_to.clone() }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Book {
    Memories,
    Anecdotes,
}

impl Book {
    pub const ALL: [Book; 2] = [Book::Memories, Book::Anecdotes];

    pub fn table(self) -> &'static str {
        match self {
            Book::Memories => "memories",
            Book::Anecdotes => "anecdotes",
        }
    }

    pub fn kind(self) -> &'static str {
        match self {
            Book::Memories => "memory",
            Book::Anecdotes => "anecdote",
        }
    }

    fn not_found(self) -> String {
        match self {
            Book::Memories => crate::t!("core.commands.memory.not_found"),
            Book::Anecdotes => crate::t!("core.commands.anecdote.not_found"),
        }
    }
}

const MEMORY_COLUMNS: &str =
    "id, date_spec, date_from, date_to, audio_file, duration_ms, raw_text, edited_text, transcribed_at, edited_at, transcription_ms, word_count, created_at, updated_at";

fn map_memory(row: &rusqlite::Row<'_>) -> rusqlite::Result<MemoryRow> {
    Ok(MemoryRow {
        id: row.get(0)?,
        date_spec: row.get(1)?,
        date_from: row.get(2)?,
        date_to: row.get(3)?,
        audio_file: row.get(4)?,
        duration_ms: row.get(5)?,
        raw_text: row.get(6)?,
        edited_text: row.get(7)?,
        transcribed_at: row.get(8)?,
        edited_at: row.get(9)?,
        transcription_ms: row.get(10)?,
        word_count: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

pub fn get_entry(conn: &Connection, book: Book, id: &str) -> AppResult<Option<MemoryRow>> {
    let sql = format!("SELECT {MEMORY_COLUMNS} FROM {} WHERE id = ?1", book.table());
    Ok(conn.query_row(&sql, params![id], map_memory).optional()?)
}

pub fn list_entries(conn: &Connection, book: Book) -> AppResult<Vec<MemoryRow>> {
    let sql = format!("SELECT {MEMORY_COLUMNS} FROM {} ORDER BY date_from DESC, date_to DESC, created_at DESC", book.table());
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], map_memory)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn upsert_recording(conn: &Connection, book: Book, id: &str, when: &When, audio_file: &str, duration_ms: i64, now_ms: i64) -> AppResult<Option<String>> {
    let previous = get_entry(conn, book, id)?.and_then(|m| m.audio_file);
    let sql = format!(
        "INSERT INTO {t} (id, date_spec, date_from, date_to, audio_file, duration_ms, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
         ON CONFLICT(id) DO UPDATE SET
           audio_file = excluded.audio_file,
           duration_ms = excluded.duration_ms,
           raw_text = CASE WHEN {t}.audio_file IS NULL THEN {t}.raw_text END,
           edited_text = CASE WHEN {t}.audio_file IS NULL THEN {t}.edited_text END,
           transcribed_at = CASE WHEN {t}.audio_file IS NULL THEN {t}.transcribed_at END,
           edited_at = CASE WHEN {t}.audio_file IS NULL THEN {t}.edited_at END,
           transcription_ms = CASE WHEN {t}.audio_file IS NULL THEN {t}.transcription_ms END,
           word_count = CASE WHEN {t}.audio_file IS NULL THEN {t}.word_count END,
           updated_at = excluded.updated_at",
        t = book.table()
    );
    conn.execute(&sql, params![id, when.spec, when.from, when.to, audio_file, duration_ms, now_ms])?;
    Ok(previous)
}

pub fn set_manual_text(conn: &Connection, book: Book, id: &str, when: &When, text: &str, word_count: i64, now_ms: i64) -> AppResult<()> {
    let sql = format!(
        "INSERT INTO {} (id, date_spec, date_from, date_to, audio_file, duration_ms, raw_text, word_count, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, NULL, 0, ?5, ?6, ?7, ?7)
         ON CONFLICT(id) DO UPDATE SET
           raw_text = excluded.raw_text,
           edited_text = NULL,
           edited_at = NULL,
           transcribed_at = NULL,
           transcription_ms = NULL,
           word_count = excluded.word_count,
           updated_at = excluded.updated_at",
        book.table()
    );
    conn.execute(&sql, params![id, when.spec, when.from, when.to, text, word_count, now_ms])?;
    Ok(())
}

pub fn set_when(conn: &Connection, book: Book, id: &str, when: &When, now_ms: i64) -> AppResult<()> {
    let sql = format!("UPDATE {} SET date_spec = ?2, date_from = ?3, date_to = ?4, updated_at = ?5 WHERE id = ?1", book.table());
    if conn.execute(&sql, params![id, when.spec, when.from, when.to, now_ms])? == 0 {
        return Err(AppError::Validation(book.not_found()));
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn set_transcript(
    conn: &Connection,
    book: Book,
    id: &str,
    expected: &crate::db::Expected<'_>,
    text: &str,
    transcription_ms: i64,
    word_count: i64,
    now_ms: i64,
) -> AppResult<()> {
    let sql = format!(
        "UPDATE {} SET raw_text = ?2, transcribed_at = ?3, edited_text = NULL, edited_at = NULL,
           transcription_ms = ?4, word_count = ?5, updated_at = ?3
         WHERE id = ?1 AND audio_file = ?6 AND raw_text IS ?7 AND edited_text IS ?8",
        book.table()
    );
    let changed = conn.execute(&sql, params![id, text, now_ms, transcription_ms, word_count, expected.audio_file, expected.raw_text, expected.edited_text])?;
    if changed == 0 {
        return Err(AppError::Validation(crate::db::changed_during_transcription()));
    }
    Ok(())
}

pub fn clear_audio(conn: &Connection, book: Book, id: &str, now_ms: i64) -> AppResult<Option<String>> {
    let previous = get_entry(conn, book, id)?.and_then(|m| m.audio_file);
    let sql = format!("UPDATE {} SET audio_file = NULL, duration_ms = 0, transcription_ms = NULL, updated_at = ?2 WHERE id = ?1 AND raw_text IS NOT NULL", book.table());
    conn.execute(&sql, params![id, now_ms])?;
    Ok(previous)
}

pub fn set_edit(conn: &Connection, book: Book, id: &str, text: &str, now_ms: i64) -> AppResult<()> {
    let sql = format!("UPDATE {} SET edited_text = ?2, edited_at = ?3, updated_at = ?3 WHERE id = ?1 AND raw_text IS NOT NULL", book.table());
    if conn.execute(&sql, params![id, text, now_ms])? == 0 {
        return Err(AppError::Validation(crate::t!("core.memory.needs_transcript")));
    }
    Ok(())
}

pub fn delete(conn: &Connection, book: Book, id: &str) -> AppResult<Option<String>> {
    let previous = get_entry(conn, book, id)?.and_then(|m| m.audio_file);
    conn.execute(&format!("DELETE FROM {} WHERE id = ?1", book.table()), params![id])?;
    Ok(previous)
}

fn specs(conn: &Connection, book: Book) -> AppResult<Vec<(String, String, String, String)>> {
    let mut stmt = conn.prepare(&format!("SELECT id, date_spec, date_from, date_to FROM {}", book.table()))?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn check_birth(conn: &Connection, birth: &str) -> AppResult<()> {
    for book in Book::ALL {
        for (_, spec, _, _) in specs(conn, book)? {
            if resolve(&spec, Some(birth)).is_err() {
                return Err(AppError::Validation(match book {
                    Book::Memories => crate::t!("core.commands.profile.birth_after_memory"),
                    Book::Anecdotes => crate::t!("core.commands.profile.birth_after_anecdote"),
                }));
            }
        }
    }
    Ok(())
}

pub fn refresh_ranges(conn: &Connection, birth: &str) -> AppResult<usize> {
    let mut changed = 0;
    for book in Book::ALL {
        for (id, spec, from, to) in specs(conn, book)? {
            let Ok(when) = resolve(&spec, Some(birth)) else { continue };
            if when.from != from || when.to != to {
                changed += conn.execute(&format!("UPDATE {} SET date_from = ?2, date_to = ?3 WHERE id = ?1", book.table()), params![id, when.from, when.to])?;
            }
        }
    }
    Ok(changed)
}

pub fn is_valid_date(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let digits = |r: std::ops::Range<usize>| b[r].iter().all(|c| c.is_ascii_digit());
    if !(digits(0..4) && digits(5..7) && digits(8..10)) {
        return false;
    }
    let year: i64 = s[0..4].parse().unwrap_or(0);
    let month: u32 = s[5..7].parse().unwrap_or(0);
    let day: u32 = s[8..10].parse().unwrap_or(0);
    if !(1..=12).contains(&month) || day == 0 {
        return false;
    }
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let days_in_month = match month {
        2 if leap => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    };
    day <= days_in_month
}

pub fn latest_allowed_day() -> String {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let (y, m, d) = civil_from_days(secs.div_euclid(86_400) + 1);
    format!("{y:04}-{m:02}-{d:02}")
}

fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

pub fn validate_birth_date(date: &str) -> AppResult<()> {
    if !is_valid_date(date) {
        return Err(AppError::Validation(crate::t!("core.memory.invalid_birth_date")));
    }
    if date < "1900-01-01" {
        return Err(AppError::Validation(crate::t!("core.memory.birth_before_1900")));
    }
    if date > latest_allowed_day().as_str() {
        return Err(AppError::Validation(crate::t!("core.memory.birth_in_future")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const BIRTH: &str = "1988-11-17";

    fn span(spec: &str) -> (String, String, &'static str) {
        let w = resolve(spec, Some(BIRTH)).unwrap_or_else(|e| panic!("{spec}: {e:?}"));
        (w.from, w.to, w.precision.as_str())
    }

    #[test]
    fn every_precision_resolves_to_a_clamped_span() {
        assert_eq!(span("2003-03-14"), ("2003-03-14".into(), "2003-03-14".into(), "day"));
        assert_eq!(span("2004-02"), ("2004-02-01".into(), "2004-02-29".into(), "month"));
        assert_eq!(span("2003-summer"), ("2003-06-01".into(), "2003-08-31".into(), "season"));
        assert_eq!(span("2004-winter"), ("2003-12-01".into(), "2004-02-29".into(), "season"));
        assert_eq!(span("1995"), ("1995-01-01".into(), "1995-12-31".into(), "year"));
        assert_eq!(span("1988"), (BIRTH.into(), "1988-12-31".into(), "year"), "doğumdan önceki kısım kırpılmalı");
        assert_eq!(span("age:7-8"), ("1995-11-17".into(), "1997-11-16".into(), "age"));
        assert_eq!(span("1995..1998"), ("1995-01-01".into(), "1998-12-31".into(), "range"));
        let leap = resolve("age:1", Some("2000-02-29")).unwrap();
        assert_eq!((leap.from.as_str(), leap.to.as_str()), ("2001-02-28", "2002-02-27"));
        let (today, now) = crate::testing::within_one_day(|| {
            let today = latest_allowed_day();
            (today.clone(), resolve(&today[0..4], Some(BIRTH)).unwrap())
        });
        assert_eq!(now.to, today, "bu yılın sonu bugüne kırpılmalı");
    }

    #[test]
    fn specs_are_canonical_and_bounded() {
        assert_eq!(resolve(" age:8-8 ", Some(BIRTH)).unwrap().spec, "age:8");
        for bad in ["", "2003-13", "2003-02-30", "2003-fall", "age:9-8", "age:", "1998..1995", "1995..1995", "03-2003", "20030314"] {
            assert!(resolve(bad, Some(BIRTH)).is_err(), "{bad} reddedilmeli");
        }
        assert!(resolve("1987", Some(BIRTH)).is_err(), "tamamı doğumdan önce");
        assert!(resolve("age:120", Some(BIRTH)).is_err(), "henüz yaşanmamış yaş");
        assert!(resolve("2999", Some(BIRTH)).is_err());
        assert!(resolve("2003", None).is_err(), "doğum tarihi şart");
    }
}
