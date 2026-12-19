use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::{AppError, AppResult};

pub fn self_label() -> String {
    crate::t!("core.experience.self_label")
}

pub fn is_self_label(name: &str) -> bool {
    let lower = name.trim().to_lowercase();
    crate::i18n::Lang::ALL.iter().any(|l| crate::i18n::t_in(*l, "core.experience.self_label").to_lowercase() == lower)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Speaker {
    pub key: String,
    pub name: String,
    pub label: Option<String>,
    pub person_id: Option<String>,
    pub is_self: bool,
    pub automatic: bool,
    pub segments: i64,
    pub speak_ms: i64,
    pub has_voice: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Experience {
    pub id: String,
    pub occurred_on: String,
    pub start_time: Option<String>,
    pub source: String,
    pub source_name: Option<String>,
    pub has_audio: bool,
    pub duration_ms: i64,
    pub status: String,
    pub stage: Option<String>,
    pub processed_ms: i64,
    pub error: Option<String>,
    pub word_count: i64,
    pub segment_count: i64,
    pub preview: Option<String>,
    pub speakers: Vec<Speaker>,
    pub photo_count: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub seq: i64,
    pub start_ms: Option<i64>,
    pub end_ms: Option<i64>,
    pub speaker: Option<String>,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Person {
    pub id: String,
    pub name: String,
    pub has_voice: bool,
    pub samples: i64,
    pub experiences: i64,
}

pub struct Row {
    pub source: String,
    pub audio_file: Option<String>,
    pub duration_ms: i64,
    pub status: String,
    pub processed_ms: i64,
}

pub fn valid_date(date: &str) -> AppResult<()> {
    chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| AppError::Validation(crate::t!("core.experience.date_invalid")))?;
    let today = chrono::Local::now().date_naive();
    if chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").map(|d| d > today).unwrap_or(true) {
        return Err(AppError::Validation(crate::t!("core.experience.date_future")));
    }
    Ok(())
}

pub fn valid_time(time: &Option<String>) -> AppResult<Option<String>> {
    match time.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        None => Ok(None),
        Some(t) => chrono::NaiveTime::parse_from_str(t, "%H:%M").map(|_| Some(t.to_string())).map_err(|_| AppError::Validation(crate::t!("core.experience.time_invalid"))),
    }
}

pub fn speaker_name(key: &str, label: Option<&str>, person: Option<&str>, is_self: bool, index: usize) -> String {
    if is_self {
        return self_label();
    }
    if let Some(name) = person.or(label).map(str::trim).filter(|n| !n.is_empty()) {
        return name.to_string();
    }
    let _ = key;
    crate::t!("core.experience.speaker_n", n = index + 1)
}

fn speakers(conn: &Connection, id: &str) -> AppResult<Vec<Speaker>> {
    let mut stmt = conn.prepare(
        "SELECT s.speaker, s.label, s.person_id, p.name, s.is_self, s.automatic, p.voiceprint IS NOT NULL,
                (SELECT COUNT(*) FROM experience_segments g WHERE g.experience_id = s.experience_id AND g.speaker = s.speaker),
                (SELECT COALESCE(SUM(MAX(COALESCE(g.end_ms, 0) - COALESCE(g.start_ms, 0), 0)), 0) FROM experience_segments g WHERE g.experience_id = s.experience_id AND g.speaker = s.speaker),
                (SELECT MIN(g.seq) FROM experience_segments g WHERE g.experience_id = s.experience_id AND g.speaker = s.speaker)
         FROM experience_speakers s LEFT JOIN people p ON p.id = s.person_id
         WHERE s.experience_id = ?1",
    )?;
    let mut rows: Vec<(Speaker, i64)> = stmt
        .query_map(params![id], |r| {
            Ok((
                Speaker {
                    key: r.get(0)?,
                    name: String::new(),
                    label: r.get(1)?,
                    person_id: r.get(2)?,
                    is_self: r.get::<_, i64>(4)? == 1,
                    automatic: r.get::<_, i64>(5)? == 1,
                    has_voice: r.get::<_, Option<bool>>(6)?.unwrap_or(false),
                    segments: r.get(7)?,
                    speak_ms: r.get(8)?,
                },
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<i64>>(9)?.unwrap_or(i64::MAX),
            ))
        })?
        .map(|row| row.map(|(mut s, person, first)| {
            s.name = person.unwrap_or_default();
            (s, first)
        }))
        .collect::<Result<_, _>>()?;
    rows.sort_by_key(|(_, first)| *first);
    let mut others = 0usize;
    Ok(rows
        .into_iter()
        .map(|(mut s, _)| {
            let person = (!s.name.is_empty()).then(|| s.name.clone());
            s.name = speaker_name(&s.key, s.label.as_deref(), person.as_deref(), s.is_self, others);
            if !s.is_self {
                others += 1;
            }
            s
        })
        .collect())
}

const COLUMNS: &str = "id, occurred_on, start_time, source, source_name, audio_file, duration_ms, status, stage, processed_ms, error, word_count, created_at, updated_at";

fn map(conn: &Connection, r: &rusqlite::Row<'_>) -> rusqlite::Result<Experience> {
    let id: String = r.get(0)?;
    let segment_count: i64 = conn.query_row("SELECT COUNT(*) FROM experience_segments WHERE experience_id = ?1", params![id], |x| x.get(0))?;
    let preview: Option<String> = conn
        .query_row("SELECT text FROM experience_segments WHERE experience_id = ?1 ORDER BY seq LIMIT 1", params![id], |x| x.get(0))
        .optional()?
        .map(|t: String| t.chars().take(220).collect());
    let photo_count: i64 = conn.query_row("SELECT COUNT(*) FROM photos WHERE owner_kind = 'experience' AND owner_key = ?1", params![id], |x| x.get(0))?;
    Ok(Experience {
        occurred_on: r.get(1)?,
        start_time: r.get(2)?,
        source: r.get(3)?,
        source_name: r.get(4)?,
        has_audio: r.get::<_, Option<String>>(5)?.is_some(),
        duration_ms: r.get(6)?,
        status: r.get(7)?,
        stage: r.get(8)?,
        processed_ms: r.get(9)?,
        error: r.get(10)?,
        word_count: r.get(11)?,
        segment_count,
        preview,
        speakers: Vec::new(),
        photo_count,
        created_at: r.get(12)?,
        updated_at: r.get(13)?,
        id,
    })
}

pub fn list(conn: &Connection) -> AppResult<Vec<Experience>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM experiences ORDER BY occurred_on DESC, COALESCE(start_time, '99:99') DESC, created_at DESC"))?;
    let mut out: Vec<Experience> = stmt.query_map([], |r| map(conn, r))?.collect::<Result<_, _>>()?;
    for e in &mut out {
        e.speakers = speakers(conn, &e.id)?;
    }
    Ok(out)
}

pub fn get(conn: &Connection, id: &str) -> AppResult<Option<Experience>> {
    let found = conn.query_row(&format!("SELECT {COLUMNS} FROM experiences WHERE id = ?1"), params![id], |r| map(conn, r)).optional()?;
    match found {
        Some(mut e) => {
            e.speakers = speakers(conn, id)?;
            Ok(Some(e))
        }
        None => Ok(None),
    }
}

pub fn row(conn: &Connection, id: &str) -> AppResult<Option<Row>> {
    Ok(conn
        .query_row("SELECT source, audio_file, duration_ms, status, processed_ms FROM experiences WHERE id = ?1", params![id], |r| {
            Ok(Row { source: r.get(0)?, audio_file: r.get(1)?, duration_ms: r.get(2)?, status: r.get(3)?, processed_ms: r.get(4)? })
        })
        .optional()?)
}

pub fn pending(conn: &Connection) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT id FROM experiences WHERE status IN ('queued', 'processing') ORDER BY created_at")?;
    let ids = stmt.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    Ok(ids)
}

pub fn segments(conn: &Connection, id: &str) -> AppResult<Vec<Segment>> {
    let mut stmt = conn.prepare("SELECT seq, start_ms, end_ms, speaker, text FROM experience_segments WHERE experience_id = ?1 ORDER BY seq")?;
    let rows = stmt.query_map(params![id], |r| Ok(Segment { seq: r.get(0)?, start_ms: r.get(1)?, end_ms: r.get(2)?, speaker: r.get(3)?, text: r.get(4)? }))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[allow(clippy::too_many_arguments)]
pub fn insert(conn: &Connection, id: &str, date: &str, time: Option<&str>, source: &str, source_name: Option<&str>, audio_file: Option<&str>, duration_ms: i64, status: &str, now: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO experiences (id, occurred_on, start_time, source, source_name, audio_file, duration_ms, status, processed_ms, word_count, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, 0, ?9, ?9)",
        params![id, date, time, source, source_name, audio_file, duration_ms, status, now],
    )?;
    Ok(())
}

pub fn add_segment(conn: &Connection, id: &str, start: Option<i64>, end: Option<i64>, speaker: Option<&str>, text: &str, embedding: Option<&[u8]>) -> AppResult<i64> {
    let seq: i64 = conn.query_row("SELECT COALESCE(MAX(seq), -1) + 1 FROM experience_segments WHERE experience_id = ?1", params![id], |r| r.get(0))?;
    conn.execute(
        "INSERT INTO experience_segments (experience_id, seq, start_ms, end_ms, speaker, text, embedding) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, seq, start, end, speaker, text, embedding],
    )?;
    Ok(seq)
}

#[allow(clippy::too_many_arguments)]
pub fn upsert_speaker(conn: &Connection, id: &str, key: &str, label: Option<&str>, person: Option<&str>, is_self: bool, automatic: bool, centroid: Option<&[u8]>) -> AppResult<()> {
    conn.execute(
        "INSERT INTO experience_speakers (experience_id, speaker, label, person_id, is_self, automatic, centroid) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(experience_id, speaker) DO UPDATE SET label = excluded.label, person_id = excluded.person_id, is_self = excluded.is_self, automatic = excluded.automatic, centroid = COALESCE(excluded.centroid, experience_speakers.centroid)",
        params![id, key, label, person, is_self as i64, automatic as i64, centroid],
    )?;
    Ok(())
}

pub fn set_status(conn: &Connection, id: &str, status: &str, stage: Option<&str>, error: Option<&str>, now: i64) -> AppResult<()> {
    conn.execute("UPDATE experiences SET status = ?2, stage = ?3, error = ?4, updated_at = ?5 WHERE id = ?1", params![id, status, stage, error, now])?;
    Ok(())
}

pub fn set_progress(conn: &Connection, id: &str, processed_ms: i64, stage: &str) -> AppResult<()> {
    conn.execute("UPDATE experiences SET processed_ms = ?2, stage = ?3, status = 'processing' WHERE id = ?1", params![id, processed_ms, stage])?;
    Ok(())
}

pub fn set_duration(conn: &Connection, id: &str, duration_ms: i64) -> AppResult<()> {
    conn.execute("UPDATE experiences SET duration_ms = ?2 WHERE id = ?1", params![id, duration_ms])?;
    Ok(())
}

pub fn finish(conn: &Connection, id: &str, now: i64) -> AppResult<()> {
    let words: i64 = {
        let mut stmt = conn.prepare("SELECT text FROM experience_segments WHERE experience_id = ?1")?;
        let texts: Vec<String> = stmt.query_map(params![id], |r| r.get(0))?.collect::<Result<_, _>>()?;
        texts.iter().map(|t| t.split_whitespace().count() as i64).sum()
    };
    conn.execute("UPDATE experiences SET status = 'ready', stage = NULL, error = NULL, word_count = ?2, updated_at = ?3 WHERE id = ?1", params![id, words, now])?;
    Ok(())
}

pub fn update_when(conn: &Connection, id: &str, date: &str, time: Option<&str>, now: i64) -> AppResult<()> {
    let n = conn.execute("UPDATE experiences SET occurred_on = ?2, start_time = ?3, updated_at = ?4 WHERE id = ?1", params![id, date, time, now])?;
    if n == 0 {
        return Err(AppError::Validation(crate::t!("core.experience.not_found")));
    }
    Ok(())
}

pub fn update_segment(conn: &Connection, id: &str, seq: i64, text: Option<&str>, speaker: Option<Option<&str>>, now: i64) -> AppResult<()> {
    if let Some(text) = text {
        let clean = text.trim();
        if clean.is_empty() {
            conn.execute("DELETE FROM experience_segments WHERE experience_id = ?1 AND seq = ?2", params![id, seq])?;
        } else {
            conn.execute("UPDATE experience_segments SET text = ?3 WHERE experience_id = ?1 AND seq = ?2", params![id, seq, clean])?;
        }
    }
    if let Some(speaker) = speaker {
        conn.execute("UPDATE experience_segments SET speaker = ?3 WHERE experience_id = ?1 AND seq = ?2", params![id, seq, speaker])?;
    }
    conn.execute("UPDATE experiences SET updated_at = ?2 WHERE id = ?1", params![id, now])?;
    finish_words(conn, id)
}

fn finish_words(conn: &Connection, id: &str) -> AppResult<()> {
    let mut stmt = conn.prepare("SELECT text FROM experience_segments WHERE experience_id = ?1")?;
    let texts: Vec<String> = stmt.query_map(params![id], |r| r.get(0))?.collect::<Result<_, _>>()?;
    let words: i64 = texts.iter().map(|t| t.split_whitespace().count() as i64).sum();
    conn.execute("UPDATE experiences SET word_count = ?2 WHERE id = ?1", params![id, words])?;
    Ok(())
}

pub fn delete(conn: &Connection, id: &str) -> AppResult<Option<String>> {
    let audio: Option<String> = conn.query_row("SELECT audio_file FROM experiences WHERE id = ?1", params![id], |r| r.get(0)).optional()?.flatten();
    conn.execute("DELETE FROM experiences WHERE id = ?1", params![id])?;
    Ok(audio)
}

pub fn people(conn: &Connection) -> AppResult<Vec<Person>> {
    let mut stmt = conn.prepare(
        "SELECT p.id, p.name, p.voiceprint IS NOT NULL, p.samples, (SELECT COUNT(DISTINCT s.experience_id) FROM experience_speakers s WHERE s.person_id = p.id) FROM people p ORDER BY p.name COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |r| Ok(Person { id: r.get(0)?, name: r.get(1)?, has_voice: r.get(2)?, samples: r.get(3)?, experiences: r.get(4)? }))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn people_named(conn: &Connection, name: &str) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT p.id FROM people p WHERE p.name = ?1 COLLATE NOCASE
         ORDER BY p.source = 'speaker' DESC, p.voiceprint IS NOT NULL DESC, (SELECT COUNT(*) FROM experience_speakers s WHERE s.person_id = p.id) DESC, p.created_at, p.id",
    )?;
    let rows = stmt.query_map(params![name.trim()], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn person_by_name(conn: &Connection, name: &str) -> AppResult<Option<String>> {
    let found = people_named(conn, name)?;
    Ok(if found.len() == 1 { found.into_iter().next() } else { None })
}

pub fn ensure_person(conn: &Connection, name: &str, now: i64) -> AppResult<String> {
    if let Some(id) = people_named(conn, name)?.into_iter().next() {
        return Ok(id);
    }
    let id = crate::chat::store::new_id();
    conn.execute("INSERT INTO people (id, name, source, samples, created_at, updated_at) VALUES (?1, ?2, 'speaker', 0, ?3, ?3)", params![id, name.trim(), now])?;
    Ok(id)
}

pub struct Rendered {
    pub id: String,
    pub occurred_on: String,
    pub start_time: Option<String>,
    pub participants: Vec<String>,
    pub source: String,
    pub updated_at: i64,
    pub text: String,
}

fn clock(start: Option<&str>, offset_ms: i64) -> String {
    match start.and_then(|t| chrono::NaiveTime::parse_from_str(t, "%H:%M").ok()) {
        Some(base) => (base + chrono::Duration::milliseconds(offset_ms)).format("%H:%M").to_string(),
        None => {
            let secs = offset_ms / 1000;
            if secs >= 3600 {
                format!("{}:{:02}:{:02}", secs / 3600, (secs % 3600) / 60, secs % 60)
            } else {
                format!("{:02}:{:02}", secs / 60, secs % 60)
            }
        }
    }
}

pub fn rendered(conn: &Connection) -> AppResult<Vec<Rendered>> {
    let mut stmt = conn.prepare("SELECT id, occurred_on, start_time, source, updated_at FROM experiences WHERE status = 'ready'")?;
    let rows: Vec<(String, String, Option<String>, String, i64)> = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?.collect::<Result<_, _>>()?;
    let mut out = Vec::new();
    for (id, occurred_on, start_time, source, updated_at) in rows {
        let names: std::collections::HashMap<String, (String, bool, bool)> = speakers(conn, &id)?.into_iter().map(|s| {
            let named = s.is_self || s.person_id.is_some() || s.label.is_some();
            (s.key.clone(), (s.name.clone(), s.is_self, named))
        }).collect();
        let mut text = String::new();
        let mut last: Option<String> = None;
        for seg in segments(conn, &id)? {
            let who = seg.speaker.as_ref().and_then(|k| names.get(k)).map(|(n, _, _)| n.clone());
            if who.is_some() && who == last {
                text.push(' ');
                text.push_str(&seg.text);
                continue;
            }
            if !text.is_empty() {
                text.push('\n');
            }
            if let Some(start) = seg.start_ms {
                text.push_str(&format!("[{}] ", clock(start_time.as_deref(), start)));
            }
            if let Some(name) = &who {
                text.push_str(name);
                text.push_str(": ");
            }
            text.push_str(&seg.text);
            last = who;
        }
        if text.trim().is_empty() {
            continue;
        }
        let mut participants: Vec<String> = names.values().filter(|(_, is_self, named)| !is_self && *named).map(|(n, _, _)| n.clone()).collect();
        participants.sort();
        out.push(Rendered { id, occurred_on, start_time, participants, source, updated_at, text });
    }
    Ok(out)
}

pub fn count(conn: &Connection) -> AppResult<i64> {
    Ok(conn.query_row("SELECT COUNT(*) FROM experiences WHERE status = 'ready'", [], |r| r.get(0))?)
}

#[cfg(test)]
mod tests {

    mod integration {
        #[test]
        fn a_name_shared_by_two_people_is_not_guessed() {
            let dir = std::env::temp_dir().join(format!("bs-store-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let conn = crate::db::open(&dir.join("t.db")).unwrap();
            let input = crate::people::PersonInput { name: "Ahmet".into(), ..Default::default() };
            let first = crate::people::create(&conn, &input, "vcard", 1).unwrap();
            assert_eq!(super::super::person_by_name(&conn, "ahmet").unwrap(), Some(first.clone()));
            crate::people::create(&conn, &input, "manual", 2).unwrap();
            assert_eq!(super::super::person_by_name(&conn, "Ahmet").unwrap(), None, "a transcript speaker called Ahmet stays unlinked when two people share the name");
            assert_eq!(super::super::ensure_person(&conn, "Ahmet", 3).unwrap(), super::super::ensure_person(&conn, "Ahmet", 4).unwrap(), "remembering a voice picks the same person every time");
            drop(conn);
            let _ = std::fs::remove_dir_all(dir);
        }

        #[test]
        fn a_conversation_is_rendered_with_clock_times_and_speakers_and_its_people_are_counted() {
            use super::super::*;
            let dir = crate::testing::TempDir::new("store-rendered");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(dir.path(), profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            let (timed, plain) = ("a".repeat(32), "b".repeat(32));
            insert(&conn, &timed, "2026-11-20", Some("19:30"), "audio", Some("a.m4a"), Some("a.m4a"), 0, "queued", 1).unwrap();
            set_progress(&conn, &timed, 1_000, "transcribing").unwrap();
            assert_eq!(row(&conn, &timed).unwrap().unwrap().status, "processing");
            set_duration(&conn, &timed, 7_200_000).unwrap();
            assert_eq!(row(&conn, &timed).unwrap().unwrap().duration_ms, 7_200_000);
            let mom = ensure_person(&conn, "Annem", 2).unwrap();
            assert_eq!(ensure_person(&conn, "annem", 3).unwrap(), mom, "a name is one person, whatever its case");
            assert_eq!(person_by_name(&conn, "ANNEM").unwrap(), Some(mom.clone()));
            upsert_speaker(&conn, &timed, "self", None, None, true, false, None).unwrap();
            upsert_speaker(&conn, &timed, "S1", None, Some(&mom), false, true, None).unwrap();
            add_segment(&conn, &timed, Some(0), Some(1_000), Some("self"), "Merhaba", None).unwrap();
            add_segment(&conn, &timed, Some(1_500), Some(2_000), Some("self"), "anne.", None).unwrap();
            add_segment(&conn, &timed, Some(3_700_000), Some(3_701_000), Some("S1"), "Hoş geldin.", None).unwrap();
            finish(&conn, &timed, 4).unwrap();
            insert(&conn, &plain, "2026-11-21", None, "text", None, None, 0, "ready", 1).unwrap();
            add_segment(&conn, &plain, Some(3_725_000), None, None, "Uzun bir not.", None).unwrap();
            add_segment(&conn, &plain, Some(65_000), None, None, "Kısa.", None).unwrap();
            let all = rendered(&conn).unwrap();
            let first = all.iter().find(|r| r.id == timed).unwrap();
            assert!(first.text.contains("[19:30] ") && first.text.contains("Merhaba anne."), "lines of one speaker run together: {}", first.text);
            assert!(first.text.contains("[20:31] Annem: Hoş geldin."), "{}", first.text);
            assert_eq!(first.participants, vec!["Annem".to_string()]);
            let second = all.iter().find(|r| r.id == plain).unwrap();
            assert!(second.text.contains("[1:02:05]") && second.text.contains("[01:05]"), "without a start time the offset is shown: {}", second.text);
            let counted = people(&conn).unwrap();
            assert_eq!(counted.iter().find(|p| p.id == mom).map(|p| p.experiences), Some(1));
            set_status(&conn, &timed, "failed", Some("speakers"), Some("model"), 5).unwrap();
            assert_eq!(get(&conn, &timed).unwrap().unwrap().error.as_deref(), Some("model"));
            assert!(rendered(&conn).unwrap().iter().all(|r| r.id != timed), "only ready conversations are rendered");
            assert_eq!(delete(&conn, &timed).unwrap().as_deref(), Some("a.m4a"));
        }
    }
}
