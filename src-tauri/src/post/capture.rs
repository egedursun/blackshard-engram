use rusqlite::{params, Connection, OptionalExtension};

use crate::agent::{speaker_key, summary};
use crate::chat::store;
use crate::error::AppResult;

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub seq: i64,
    pub at_ms: i64,
    pub is_self: bool,
    pub label: String,
    pub text: String,
}

fn day_and_time(ms: i64) -> (String, String) {
    let local = chrono::DateTime::from_timestamp_millis(ms).map(|d| d.with_timezone(&chrono::Local));
    match local {
        Some(d) => (d.format("%Y-%m-%d").to_string(), d.format("%H:%M").to_string()),
        None => (super::today(), "00:00".into()),
    }
}

fn source_of(conn: &Connection, session: &str) -> AppResult<&'static str> {
    if crate::collective::threads::thread_of_session(conn, session)?.is_some_and(|t| t.direction == "in") {
        return Ok("collective");
    }
    let api: bool = conn.query_row("SELECT EXISTS (SELECT 1 FROM settings WHERE key LIKE 'serve.work.%' AND value = ?1)", params![session], |r| r.get(0))?;
    Ok(if api { "api" } else { "chat" })
}

pub fn experience_of(conn: &Connection, session: &str) -> AppResult<Option<String>> {
    Ok(conn.query_row("SELECT id FROM post_experiences WHERE session_id = ?1", params![session], |r| r.get(0)).optional()?)
}

pub fn capture(conn: &Connection, session: &str, now: i64) -> AppResult<Option<String>> {
    let Some(meta) = store::get_session(conn, session)? else { return Ok(None) };
    let last_done: Option<i64> = conn.query_row("SELECT MAX(seq) FROM chat_messages WHERE session_id = ?1 AND role = 'assistant' AND status IN ('done', 'stopped')", params![session], |r| r.get(0))?;
    let existing: Option<(String, i64)> = conn.query_row("SELECT id, captured_seq FROM post_experiences WHERE session_id = ?1", params![session], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
    let after = existing.as_ref().map(|e| e.1).unwrap_or(0);
    let Some(upto) = last_done.filter(|u| *u > after) else { return Ok(existing.map(|e| e.0)) };
    let raw = crate::agent::session_speaker(conn, session)?.map(|s| s.0);
    let speaker = raw.as_deref().map(|r| crate::agent::speaker_name(conn, r));
    let key = raw.as_deref().map(speaker_key);
    let other = speaker.clone().unwrap_or_else(|| crate::t!("ai.agent.summary.unknown_speaker"));
    let me = crate::t!("core.experience.self_label");
    let segments: Vec<Segment> = store::messages(conn, session)?
        .iter()
        .filter(|m| m.seq > after && m.seq <= upto && m.parent_session.is_none())
        .filter_map(|m| {
            let text = summary::message_body(m)?;
            let is_self = m.role != "user";
            Some(Segment { seq: m.seq, at_ms: m.created_at, is_self, label: if is_self { me.clone() } else { other.chars().take(120).collect() }, text })
        })
        .collect();
    let id = match existing {
        Some((id, _)) => id,
        None => {
            if segments.is_empty() {
                return Ok(None);
            }
            let id = crate::chat::store::new_id();
            let (day, time) = day_and_time(meta.created_at);
            let title: String = meta.title.chars().take(200).collect();
            conn.execute(
                "INSERT INTO post_experiences (id, occurred_on, start_time, title, session_id, speaker, speaker_key, source, actor, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'auto', ?9, ?9)",
                params![id, day, time, title, session, speaker, key, source_of(conn, session)?, now],
            )?;
            id
        }
    };
    for s in &segments {
        conn.execute(
            "INSERT OR REPLACE INTO post_experience_segments (experience_id, seq, at_ms, is_self, label, text) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, s.seq, s.at_ms, s.is_self as i64, s.label, s.text],
        )?;
    }
    conn.execute(
        "UPDATE post_experiences SET captured_seq = ?2,
            message_count = (SELECT COUNT(*) FROM post_experience_segments WHERE experience_id = ?1),
            word_count = (SELECT COALESCE(SUM(length(text) - length(replace(text, ' ', '')) + 1), 0) FROM post_experience_segments WHERE experience_id = ?1),
            last_message_at = (SELECT MAX(at_ms) FROM post_experience_segments WHERE experience_id = ?1),
            speaker = COALESCE(speaker, ?3), speaker_key = COALESCE(speaker_key, ?4),
            updated_at = ?5
         WHERE id = ?1",
        params![id, upto, speaker, key, now],
    )?;
    Ok(Some(id))
}

pub fn set_summary(conn: &Connection, session: &str, text: &str, covered: i64, now: i64) -> AppResult<bool> {
    let id = match capture(conn, session, now)? {
        Some(id) => id,
        None => return Ok(false),
    };
    let changed = conn.execute(
        "UPDATE post_experiences SET summary = ?2, summary_covered_seq = ?3, updated_at = ?4 WHERE id = ?1 AND owner_edited_at IS NULL AND (summary IS NOT ?2 OR summary_covered_seq <> ?3)",
        params![id, text, covered, now],
    )?;
    Ok(changed > 0)
}

pub fn clear_summary(conn: &Connection, session: &str, now: i64) -> AppResult<()> {
    conn.execute("UPDATE post_experiences SET summary = NULL, summary_covered_seq = 0, updated_at = ?2 WHERE session_id = ?1 AND owner_edited_at IS NULL AND summary IS NOT NULL", params![session, now])?;
    Ok(())
}

pub fn rewind(conn: &Connection, session: &str, from_seq: i64) -> AppResult<()> {
    super::taken_back(conn, session, from_seq, crate::commands::now_ms())?;
    if let Some(id) = experience_of(conn, session)? {
        conn.execute("DELETE FROM post_experience_segments WHERE experience_id = ?1 AND seq >= ?2", params![id, from_seq])?;
        conn.execute(
            "UPDATE post_experiences SET captured_seq = MIN(captured_seq, ?2),
                message_count = (SELECT COUNT(*) FROM post_experience_segments WHERE experience_id = ?1),
                updated_at = ?3 WHERE id = ?1",
            params![id, from_seq - 1, crate::commands::now_ms()],
        )?;
    }
    Ok(())
}

pub fn forget_session(conn: &Connection, session: &str) -> AppResult<usize> {
    Ok(conn.execute("DELETE FROM post_experiences WHERE session_id = ?1", params![session])?)
}

#[cfg(test)]
pub fn summary_of(conn: &Connection, session: &str) -> AppResult<Option<String>> {
    Ok(conn.query_row("SELECT summary FROM post_experiences WHERE session_id = ?1", params![session], |r| r.get::<_, Option<String>>(0)).optional()?.flatten())
}

pub fn segments(conn: &Connection, experience_id: &str) -> AppResult<Vec<Segment>> {
    let mut stmt = conn.prepare("SELECT seq, at_ms, is_self, label, text FROM post_experience_segments WHERE experience_id = ?1 ORDER BY seq")?;
    let rows = stmt.query_map(params![experience_id], |r| Ok(Segment { seq: r.get(0)?, at_ms: r.get(1)?, is_self: r.get::<_, i64>(2)? == 1, label: r.get(3)?, text: r.get(4)? }))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn transcript(conn: &Connection, experience_id: &str) -> AppResult<String> {
    Ok(segments(conn, experience_id)?
        .iter()
        .map(|s| {
            let (_, time) = day_and_time(s.at_ms);
            format!("[{time}] {}: {}", s.label, s.text)
        })
        .collect::<Vec<_>>()
        .join("\n"))
}

type LegacySummary = (String, Option<String>, Option<String>, Option<String>, String, i64, Option<i64>, i64, i64);
type LegacyPiece = (String, Option<String>, Option<String>, String, i64);

pub fn carry_over(conn: &Connection, conversations: bool, now: i64) -> AppResult<usize> {
    let mut moved = 0;
    let sessions: Vec<String> = if !conversations {
        Vec::new()
    } else {
        let mut stmt = conn.prepare("SELECT id FROM chat_sessions s WHERE EXISTS (SELECT 1 FROM chat_messages m WHERE m.session_id = s.id) AND NOT EXISTS (SELECT 1 FROM post_experiences e WHERE e.session_id = s.id)")?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        rows.collect::<Result<_, _>>()?
    };
    for session in sessions {
        if capture(conn, &session, now)?.is_some() {
            moved += 1;
        }
    }
    let summaries: Vec<LegacySummary> = {
        let mut stmt = conn.prepare("SELECT id, session_id, speaker, speaker_key, content, covered_seq, started_at, created_at, updated_at FROM agent_memory WHERE kind = 'summary'")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?)))?;
        rows.collect::<Result<_, _>>()?
    };
    for (memory_id, session, speaker, key, content, covered, started, created, updated) in summaries {
        let tx = conn.unchecked_transaction()?;
        let target = match session.as_deref() {
            Some(s) => capture(&tx, s, now)?,
            None => None,
        };
        match target {
            Some(id) => {
                tx.execute("UPDATE post_experiences SET summary = COALESCE(summary, ?2), summary_covered_seq = MAX(summary_covered_seq, ?3) WHERE id = ?1", params![id, content, covered])?;
            }
            None => {
                let (day, time) = day_and_time(started.unwrap_or(created));
                tx.execute(
                    "INSERT INTO post_experiences (id, occurred_on, start_time, summary, summary_covered_seq, session_id, speaker, speaker_key, source, actor, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, NULL, ?6, ?7, 'migration', 'migration', ?8, ?9)",
                    params![crate::chat::store::new_id(), day, time, content, covered, speaker.as_deref().map(|s| crate::agent::speaker_name(conn, s)), key, created, updated],
                )?;
            }
        }
        tx.execute("DELETE FROM agent_memory WHERE id = ?1", params![memory_id])?;
        tx.commit()?;
        moved += 1;
    }
    let pieces: Vec<LegacyPiece> = {
        let mut stmt = conn.prepare("SELECT a.id, a.session_id, a.speaker, a.source, a.created_at FROM artifacts a WHERE NOT EXISTS (SELECT 1 FROM post_writings w WHERE w.artifact_id = a.id)")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?;
        rows.collect::<Result<_, _>>()?
    };
    for (id, session, speaker, source, created) in pieces {
        let key = speaker.as_deref().map(speaker_key);
        let speaker = speaker.as_deref().map(|s| crate::agent::speaker_name(conn, s));
        let origin = super::Origin { session, message_seq: None, speaker, speaker_key: key, source: if source == "api" { "api" } else if source == "mcp" { "mcp" } else { "chat" }, actor: "clone".into() };
        let linked = super::link_artifact(conn, &id, None, &origin, created)?;
        conn.execute("UPDATE post_writings SET created_at = ?2 WHERE id = ?1", params![linked.id, created])?;
        moved += 1;
    }
    Ok(moved)
}
