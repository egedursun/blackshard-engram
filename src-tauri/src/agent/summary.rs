use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use rusqlite::{params, Connection};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager};

use crate::chat::store;
use crate::error::AppResult;
use crate::state::AppState;
use crate::user_data::UserData;

pub const IDLE: Duration = Duration::from_secs(30 * 60);
const SWEEP_EVERY: Duration = Duration::from_secs(120);
const FIRST_SWEEP: Duration = Duration::from_secs(20);
const RETRY_AFTER: Duration = Duration::from_secs(15 * 60);
const SWEEP_BATCH: usize = 12;
const MAX_TRANSCRIPT_CHARS: usize = 3_000_000;

#[derive(Default)]
pub struct Summarizer {
    running: Mutex<HashSet<String>>,
    failed: Mutex<HashMap<String, Instant>>,
    started: AtomicBool,
}

struct Claim<'a> {
    owner: &'a Summarizer,
    session: String,
}

impl Drop for Claim<'_> {
    fn drop(&mut self) {
        crate::state::lock(&self.owner.running).remove(&self.session);
    }
}

impl Summarizer {
    fn claim(&self, session: &str) -> Option<Claim<'_>> {
        if crate::state::lock(&self.failed).get(session).map(|at| at.elapsed() < RETRY_AFTER).unwrap_or(false) {
            return None;
        }
        if !crate::state::lock(&self.running).insert(session.to_string()) {
            return None;
        }
        Some(Claim { owner: self, session: session.to_string() })
    }

    fn failed(&self, session: &str) {
        crate::state::lock(&self.failed).insert(session.to_string(), Instant::now());
    }

    fn succeeded(&self, session: &str) {
        crate::state::lock(&self.failed).remove(session);
    }

    pub fn reset(&self) {
        crate::state::lock(&self.failed).clear();
    }

    pub fn start(&self, app: AppHandle) {
        if self.started.swap(true, Ordering::SeqCst) {
            return;
        }
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(FIRST_SWEEP).await;
            loop {
                sweep(&app).await;
                tokio::time::sleep(SWEEP_EVERY).await;
            }
        });
    }
}

pub fn enabled(data: &UserData) -> bool {
    crate::tools::registry::agent_memory_enabled(data)
}

pub fn finished_cycles(conn: &Connection, session: &str, after_seq: i64) -> AppResult<i64> {
    Ok(conn.query_row(
        "SELECT COUNT(*) FROM chat_messages WHERE session_id = ?1 AND role = 'assistant' AND status IN ('done', 'stopped') AND seq > ?2",
        params![session, after_seq],
        |r| r.get(0),
    )?)
}

fn covered(conn: &Connection, session: &str) -> AppResult<i64> {
    Ok(super::summary_of(conn, session)?.map(|r| r.covered_seq).unwrap_or(0))
}

pub fn due_after_turn(conn: &Connection, session: &str, every: u32) -> AppResult<bool> {
    Ok(finished_cycles(conn, session, covered(conn, session)?)? >= every.max(1) as i64)
}

pub fn idle_sessions(conn: &Connection, cutoff_ms: i64, limit: usize) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT s.id FROM chat_sessions s
         WHERE EXISTS (
             SELECT 1 FROM chat_messages m WHERE m.session_id = s.id AND m.role = 'assistant' AND m.status IN ('done', 'stopped')
               AND m.seq > COALESCE((SELECT a.covered_seq FROM agent_memory a WHERE a.kind = 'summary' AND a.session_id = s.id), 0))
           AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.session_id = s.id AND m.status = 'streaming')
           AND (SELECT MAX(m.updated_at) FROM chat_messages m WHERE m.session_id = s.id) <= ?1
         ORDER BY s.updated_at DESC LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![cutoff_ms, limit as i64], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn after_turn(app: &AppHandle, data: &Arc<UserData>, session: &str) {
    let every = crate::chat::load_settings(data).map(|s| s.summary_every).unwrap_or(5);
    let due = enabled(data) && data.conn().ok().map(|c| due_after_turn(&c, session, every).unwrap_or(false)).unwrap_or(false);
    if !due {
        return;
    }
    let app = app.clone();
    let data = Arc::clone(data);
    let session = session.to_string();
    tauri::async_runtime::spawn(async move {
        summarize(&app, &data, &session).await;
    });
}

async fn sweep(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let Ok(data) = state.active_data() else { return };
    if !enabled(&data) {
        return;
    }
    let cutoff = crate::commands::now_ms() - IDLE.as_millis() as i64;
    let sessions = match data.conn().and_then(|c| idle_sessions(&c, cutoff, SWEEP_BATCH)) {
        Ok(s) => s,
        Err(_) => return,
    };
    for session in sessions {
        if state.active_profile_id().ok().flatten().as_deref() != Some(data.profile_id.as_str()) {
            return;
        }
        if state.chat.is_running(&session) {
            continue;
        }
        summarize(app, &data, &session).await;
    }
}

fn speaker_line(message: &store::Message, speaker: &str, persona: &str) -> Option<String> {
    let when = chrono::DateTime::from_timestamp_millis(message.created_at).map(|d| d.with_timezone(&chrono::Local).format("%Y-%m-%d %H:%M").to_string()).unwrap_or_default();
    if message.role == "user" {
        let text = message.content.get("text").and_then(Value::as_str).unwrap_or("").trim().to_string();
        let names: Vec<&str> = message
            .content
            .get("attachments")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|x| x.get("name").and_then(Value::as_str)).collect())
            .unwrap_or_default();
        let shown = if names.is_empty() { String::new() } else { crate::t!("ai.agent.summary.shown", names = names.join(", ")) };
        let body = [text, shown].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ");
        (!body.is_empty()).then(|| format!("[{when}] {speaker}: {body}"))
    } else {
        if !matches!(message.status.as_str(), "done" | "stopped") {
            return None;
        }
        if crate::chat::is_silent(&message.content) {
            return Some(format!("[{when}] {persona}: {}", crate::t!("ai.agent.summary.silent")));
        }
        let text = message
            .content
            .get("blocks")
            .and_then(Value::as_array)
            .map(|b| b.iter().filter(|x| x.get("type").and_then(Value::as_str) == Some("text")).filter_map(|x| x.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n\n"))
            .unwrap_or_default();
        let text = text.trim();
        let wrote: Vec<String> = crate::chat::artifact_refs(&message.content).into_iter().map(|(_, title)| format!("«{title}»")).collect();
        let wrote = if wrote.is_empty() { String::new() } else { crate::t!("ai.agent.summary.wrote", titles = wrote.join(", ")) };
        let body = [text.to_string(), wrote].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ");
        (!body.is_empty()).then(|| format!("[{when}] {persona}: {body}"))
    }
}

pub struct Transcript {
    pub text: String,
    pub message_count: i64,
    pub covered_seq: i64,
    pub started_at: i64,
    pub last_message_at: i64,
    pub speaker: Option<String>,
}

pub fn transcript(conn: &Connection, session: &str, persona: &str) -> AppResult<Option<Transcript>> {
    let Some(meta) = store::get_session(conn, session)? else { return Ok(None) };
    let messages = store::messages(conn, session)?;
    let last_done = messages.iter().filter(|m| m.role == "assistant" && matches!(m.status.as_str(), "done" | "stopped")).map(|m| m.seq).max();
    let Some(last_done) = last_done else { return Ok(None) };
    let speaker = super::session_speaker(conn, session)?.map(|s| s.0);
    let label = speaker.clone().unwrap_or_else(|| crate::t!("ai.agent.summary.unknown_speaker"));
    let included: Vec<&store::Message> = messages.iter().filter(|m| m.seq <= last_done).collect();
    let mut lines: Vec<String> = included.iter().filter_map(|m| speaker_line(m, &label, persona)).collect();
    let mut total: usize = lines.iter().map(|l| l.chars().count() + 1).sum();
    while total > MAX_TRANSCRIPT_CHARS && lines.len() > 2 {
        let dropped = lines.remove(0);
        total -= dropped.chars().count() + 1;
    }
    if lines.is_empty() {
        return Ok(None);
    }
    Ok(Some(Transcript {
        text: lines.join("\n\n"),
        message_count: included.len() as i64,
        covered_seq: last_done,
        started_at: meta.created_at,
        last_message_at: included.last().map(|m| m.created_at).unwrap_or(meta.updated_at),
        speaker,
    }))
}

pub fn clean(raw: &str) -> Option<String> {
    let mut text = raw.trim();
    if let Some(rest) = text.strip_prefix("```") {
        text = rest.split_once('\n').map(|(_, body)| body).unwrap_or(rest);
        text = text.trim_end().trim_end_matches("```").trim();
    }
    let lines: Vec<&str> = text.lines().map(|l| l.trim_end()).filter(|l| !l.trim_start().starts_with('#')).collect();
    let joined = lines.join("\n").trim().to_string();
    (!joined.is_empty()).then(|| joined.chars().take(super::MAX_SUMMARY).collect())
}

pub async fn summarize(app: &AppHandle, data: &Arc<UserData>, session: &str) -> bool {
    let Some(state) = app.try_state::<AppState>() else { return false };
    let Some(_claim) = state.summaries.claim(session) else { return false };
    let Ok(persona) = crate::commands::common::persona(&state) else { return false };
    let built = data.conn().and_then(|c| transcript(&c, session, &persona.name));
    let Ok(Some(transcript)) = built else { return false };
    if data.conn().map(|c| covered(&c, session).map(|seq| seq >= transcript.covered_seq).unwrap_or(false)).unwrap_or(false) {
        return false;
    }
    let settings = match crate::chat::load_settings(data) {
        Ok(s) => s,
        Err(_) => return false,
    };
    let backend = match crate::commands::chat::helper_backend(&state, data, &settings).await {
        Ok(b) => b,
        Err(_) => {
            state.summaries.failed(session);
            return false;
        }
    };
    let system = crate::t!("ai.agent.summary.system", name = persona.name, language = crate::i18n::current().native_name());
    let with = transcript.speaker.clone().unwrap_or_else(|| crate::t!("ai.agent.summary.unknown_with"));
    let input = crate::t!("ai.agent.summary.input", name = persona.name, with = with, started = crate::chat::day_label(transcript.started_at), transcript = transcript.text);
    let Some(raw) = crate::chat::complete(data, &backend, &system, &input).await else {
        state.summaries.failed(session);
        return false;
    };
    let Some(text) = clean(&raw) else {
        state.summaries.failed(session);
        return false;
    };
    let saved = data.conn().and_then(|c| {
        if store::get_session(&c, session)?.is_none() {
            return Ok(None);
        }
        super::save_summary(
            &c,
            &super::SummaryInput {
                session,
                content: &text,
                message_count: transcript.message_count,
                covered_seq: transcript.covered_seq,
                started_at: transcript.started_at,
                last_message_at: transcript.last_message_at,
            },
            crate::commands::now_ms(),
        )
        .map(Some)
    });
    match saved {
        Ok(Some(_)) => {
            state.summaries.succeeded(session);
            state.search.agent_changed();
            let _ = app.emit(super::CHANGED_EVENT, ());
            true
        }
        Ok(None) => false,
        Err(_) => {
            state.summaries.failed(session);
            false
        }
    }
}
