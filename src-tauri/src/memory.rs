use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};

use crate::db::AnswerStatus;
use crate::error::{AppError, AppResult};


#[derive(Debug, Clone)]
pub struct MemoryRow {
    pub memory_date: String,
    pub audio_file: Option<String>,
    pub duration_ms: i64,
    pub raw_text: Option<String>,
    pub edited_text: Option<String>,
    pub transcribed_at: Option<i64>,
    pub edited_at: Option<i64>,
    pub transcription_ms: Option<i64>,
    pub word_count: Option<i64>,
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
}

const MEMORY_COLUMNS: &str = "memory_date, audio_file, duration_ms, raw_text, edited_text, transcribed_at, edited_at, transcription_ms, word_count, updated_at";

fn map_memory(row: &rusqlite::Row<'_>) -> rusqlite::Result<MemoryRow> {
    Ok(MemoryRow {
        memory_date: row.get(0)?,
        audio_file: row.get(1)?,
        duration_ms: row.get(2)?,
        raw_text: row.get(3)?,
        edited_text: row.get(4)?,
        transcribed_at: row.get(5)?,
        edited_at: row.get(6)?,
        transcription_ms: row.get(7)?,
        word_count: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

pub fn get_memory(conn: &Connection, date: &str) -> AppResult<Option<MemoryRow>> {
    let sql = format!("SELECT {MEMORY_COLUMNS} FROM memories WHERE memory_date = ?1");
    Ok(conn.query_row(&sql, params![date], map_memory).optional()?)
}

pub fn list_memories(conn: &Connection) -> AppResult<Vec<MemoryRow>> {
    let sql = format!("SELECT {MEMORY_COLUMNS} FROM memories ORDER BY memory_date DESC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], map_memory)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn upsert_recording(conn: &Connection, date: &str, audio_file: &str, duration_ms: i64, now_ms: i64) -> AppResult<Option<String>> {
    let previous = get_memory(conn, date)?.and_then(|m| m.audio_file);
    conn.execute(
        "INSERT INTO memories (memory_date, audio_file, duration_ms, raw_text, edited_text, transcribed_at, edited_at, transcription_ms, word_count, created_at, updated_at)
         VALUES (?1, ?2, ?3, NULL, NULL, NULL, NULL, NULL, NULL, ?4, ?4)
         ON CONFLICT(memory_date) DO UPDATE SET
           audio_file = excluded.audio_file,
           duration_ms = excluded.duration_ms,
           raw_text = CASE WHEN memories.audio_file IS NULL THEN memories.raw_text END,
           edited_text = CASE WHEN memories.audio_file IS NULL THEN memories.edited_text END,
           transcribed_at = CASE WHEN memories.audio_file IS NULL THEN memories.transcribed_at END,
           edited_at = CASE WHEN memories.audio_file IS NULL THEN memories.edited_at END,
           transcription_ms = CASE WHEN memories.audio_file IS NULL THEN memories.transcription_ms END,
           word_count = CASE WHEN memories.audio_file IS NULL THEN memories.word_count END,
           updated_at = excluded.updated_at",
        params![date, audio_file, duration_ms, now_ms],
    )?;
    Ok(previous)
}

pub fn set_manual_text(conn: &Connection, date: &str, text: &str, word_count: i64, now_ms: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO memories (memory_date, audio_file, duration_ms, raw_text, word_count, created_at, updated_at)
         VALUES (?1, NULL, 0, ?2, ?3, ?4, ?4)
         ON CONFLICT(memory_date) DO UPDATE SET
           raw_text = excluded.raw_text,
           edited_text = NULL,
           edited_at = NULL,
           transcribed_at = NULL,
           transcription_ms = NULL,
           word_count = excluded.word_count,
           updated_at = excluded.updated_at",
        params![date, text, word_count, now_ms],
    )?;
    Ok(())
}

pub fn set_transcript(
    conn: &Connection,
    date: &str,
    expected: &crate::db::Expected<'_>,
    text: &str,
    transcription_ms: i64,
    word_count: i64,
    now_ms: i64,
) -> AppResult<()> {
    let changed = conn.execute(
        "UPDATE memories SET raw_text = ?2, transcribed_at = ?3, edited_text = NULL, edited_at = NULL,
           transcription_ms = ?4, word_count = ?5, updated_at = ?3
         WHERE memory_date = ?1 AND audio_file = ?6 AND raw_text IS ?7 AND edited_text IS ?8",
        params![
            date,
            text,
            now_ms,
            transcription_ms,
            word_count,
            expected.audio_file,
            expected.raw_text,
            expected.edited_text
        ],
    )?;
    if changed == 0 {
        return Err(AppError::Validation(crate::db::changed_during_transcription()));
    }
    Ok(())
}

pub fn clear_audio(conn: &Connection, date: &str, now_ms: i64) -> AppResult<Option<String>> {
    let previous = get_memory(conn, date)?.and_then(|m| m.audio_file);
    conn.execute(
        "UPDATE memories SET audio_file = NULL, duration_ms = 0, transcription_ms = NULL, updated_at = ?2
         WHERE memory_date = ?1 AND raw_text IS NOT NULL",
        params![date, now_ms],
    )?;
    Ok(previous)
}

pub fn set_edit(conn: &Connection, date: &str, text: &str, now_ms: i64) -> AppResult<()> {
    let changed = conn.execute(
        "UPDATE memories SET edited_text = ?2, edited_at = ?3, updated_at = ?3
         WHERE memory_date = ?1 AND raw_text IS NOT NULL",
        params![date, text, now_ms],
    )?;
    if changed == 0 {
        return Err(AppError::Validation(crate::t!("core.memory.needs_transcript")));
    }
    Ok(())
}

pub fn earliest_date(conn: &Connection) -> AppResult<Option<String>> {
    Ok(conn.query_row("SELECT MIN(memory_date) FROM memories", [], |r| r.get(0))?)
}

pub fn delete(conn: &Connection, date: &str) -> AppResult<Option<String>> {
    let previous = get_memory(conn, date)?.and_then(|m| m.audio_file);
    conn.execute("DELETE FROM memories WHERE memory_date = ?1", params![date])?;
    Ok(previous)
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

pub fn validate_memory_date(date: &str, birth: Option<&str>) -> AppResult<()> {
    if !is_valid_date(date) {
        return Err(AppError::Validation(crate::t!("core.memory.invalid_date")));
    }
    if date > latest_allowed_day().as_str() {
        return Err(AppError::Validation(crate::t!("core.memory.future_date")));
    }
    match birth {
        None => Err(AppError::Validation(crate::t!("core.memory.birth_date_required"))),
        Some(b) if date < b => Err(AppError::Validation(crate::t!("core.memory.before_birth"))),
        Some(_) => Ok(()),
    }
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
