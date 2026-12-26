use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rusqlite::{params, Connection};
use serde_json::Value;
use tauri::{AppHandle, Manager, Runtime};

use crate::chat::store;
use crate::error::AppResult;
use crate::state::AppState;
use crate::user_data::UserData;

pub const IDLE: Duration = Duration::from_millis(crate::rules::LOCAL.summary_idle_ms() as u64);
const SWEEP_EVERY: Duration = Duration::from_secs(crate::rules::LOCAL.summary_sweep_seconds as u64);
const FIRST_SWEEP: Duration = Duration::from_secs(crate::rules::LOCAL.summary_first_sweep_seconds as u64);
const SWEEP_BATCH: usize = crate::rules::LOCAL.summary_sweep_batch as usize;
const TRIGGER_PERCENT: usize = crate::rules::LOCAL.compaction_percent as usize;
const COMPACT_PERCENT: usize = crate::rules::LOCAL.summary_compact_percent as usize;

#[derive(Default)]
pub struct Summarizer {
    running: Mutex<HashSet<String>>,
    started: AtomicBool,
    prompts: Mutex<HashMap<String, usize>>,
    counts: Mutex<HashMap<String, usize>>,
    compacting: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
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
        if !crate::state::lock(&self.running).insert(session.to_string()) {
            return None;
        }
        Some(Claim { owner: self, session: session.to_string() })
    }


    pub fn note_prompt(&self, session: &str, prompt: &str) {
        let tokens = tokens(prompt);
        crate::state::lock(&self.prompts).insert(session.to_string(), tokens);
    }

    fn prompt_tokens(&self, session: &str) -> usize {
        crate::state::lock(&self.prompts).get(session).copied().unwrap_or(0)
    }

    fn hold(&self, session: &str) -> Option<tokio::sync::OwnedMutexGuard<()>> {
        let lock = Arc::clone(crate::state::lock(&self.compacting).entry(session.to_string()).or_default());
        lock.try_lock_owned().ok()
    }

    pub async fn wait(&self, session: &str) -> bool {
        let lock = crate::state::lock(&self.compacting).get(session).cloned();
        let Some(lock) = lock else { return false };
        if lock.try_lock().is_ok() {
            return false;
        }
        drop(lock.lock().await);
        true
    }

    pub fn start<R: Runtime>(&self, app: AppHandle<R>) {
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

pub struct Part {
    pub kind: String,
    pub from_seq: i64,
    pub to_seq: i64,
    pub content: String,
}

pub fn parts(conn: &Connection, session: &str) -> AppResult<Vec<Part>> {
    let mut stmt = conn.prepare("SELECT kind, from_seq, to_seq, content FROM chat_summary_parts WHERE session_id = ?1 ORDER BY to_seq, kind DESC")?;
    let rows = stmt.query_map(params![session], |r| Ok(Part { kind: r.get(0)?, from_seq: r.get(1)?, to_seq: r.get(2)?, content: r.get(3)? }))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn compact_of(conn: &Connection, session: &str) -> AppResult<Option<Part>> {
    Ok(parts(conn, session)?.into_iter().find(|p| p.kind == "compact"))
}

pub fn memory_text(parts: &[Part]) -> String {
    let compact_to = parts.iter().find(|p| p.kind == "compact").map(|p| p.to_seq);
    let overridden = compact_to.is_some_and(|to| parts.iter().any(|p| p.kind == "part" && p.from_seq < to));
    parts
        .iter()
        .filter(|p| p.kind == "part" || !overridden)
        .map(|p| p.content.trim())
        .filter(|t| !t.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

pub fn add_part(conn: &Connection, session: &str, from_seq: i64, to_seq: i64, content: &str, now: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO chat_summary_parts (session_id, kind, from_seq, to_seq, content, created_at) VALUES (?1, 'part', ?2, ?3, ?4, ?5)",
        params![session, from_seq, to_seq, content, now],
    )?;
    Ok(())
}

pub fn replace_compact(conn: &Connection, session: &str, cut: i64, content: &str, now: i64) -> AppResult<()> {
    crate::db::atomically(conn, || {
        let straddles: bool = conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM chat_summary_parts WHERE session_id = ?1 AND kind = 'part' AND from_seq < ?2 AND to_seq > ?2)",
            params![session, cut],
            |r| r.get(0),
        )?;
        if straddles {
            conn.execute("DELETE FROM chat_summary_parts WHERE session_id = ?1 AND kind = 'part'", params![session])?;
        } else {
            conn.execute("DELETE FROM chat_summary_parts WHERE session_id = ?1 AND kind = 'part' AND from_seq < ?2", params![session, cut])?;
        }
        conn.execute("DELETE FROM chat_summary_parts WHERE session_id = ?1 AND kind = 'compact'", params![session])?;
        conn.execute(
            "INSERT INTO chat_summary_parts (session_id, kind, from_seq, to_seq, content, created_at) VALUES (?1, 'compact', 0, ?2, ?3, ?4)",
            params![session, cut, content, now],
        )?;
        Ok(())
    })
}

pub fn drop_from(conn: &Connection, session: &str, seq: i64) -> AppResult<()> {
    conn.execute("DELETE FROM chat_summary_parts WHERE session_id = ?1 AND to_seq >= ?2", params![session, seq])?;
    Ok(())
}

pub fn override_memory(conn: &Connection, session: &str, content: &str, now: i64) -> AppResult<()> {
    let covered = covered(conn, session)?;
    if covered <= 0 {
        return Ok(());
    }
    conn.execute("DELETE FROM chat_summary_parts WHERE session_id = ?1 AND kind = 'part'", params![session])?;
    add_part(conn, session, 0, covered, content, now)
}

pub fn sync_memory(conn: &Connection, session: &str, create: bool, now: i64) -> AppResult<bool> {
    let all = parts(conn, session)?;
    let text = memory_text(&all);
    if text.is_empty() {
        crate::post::capture::clear_summary(conn, session, now)?;
        return Ok(false);
    }
    if !create && crate::post::capture::experience_of(conn, session)?.is_none() {
        return Ok(false);
    }
    if store::get_session(conn, session)?.is_none() {
        return Ok(false);
    }
    let covered = all.iter().map(|p| p.to_seq).max().unwrap_or(0);
    crate::post::capture::set_summary(conn, session, &text, covered, now)?;
    Ok(true)
}

fn tokens(text: &str) -> usize {
    crate::search::chunk::token_count(text)
}

fn message_tokens(cache: &Mutex<HashMap<String, usize>>, message: &store::Message) -> usize {
    if let Some(known) = crate::state::lock(cache).get(&message.id) {
        return *known;
    }
    let counted = tokens(&crate::chat::message_text(message));
    crate::state::lock(cache).insert(message.id.clone(), counted);
    counted
}

fn turn_end(message: &store::Message) -> bool {
    message.role == "assistant" && matches!(message.status.as_str(), "done" | "stopped")
}

pub fn plan(conn: &Connection, session: &str, prompt_tokens: usize, window: usize, cache: &Mutex<HashMap<String, usize>>) -> AppResult<Option<i64>> {
    let messages: Vec<store::Message> = store::messages(conn, session)?.into_iter().filter(|m| m.status != "streaming" && !(m.role == "assistant" && m.status == "error")).collect();
    let Some(first) = messages.first() else { return Ok(None) };
    let all = parts(conn, session)?;
    let compact = all.iter().find(|p| p.kind == "compact");
    let compact_to = compact.map(|c| c.to_seq).unwrap_or(0);
    let compact_tokens = compact.map(|c| tokens(&c.content)).unwrap_or(0);
    let tail: Vec<(&store::Message, usize)> = messages.iter().skip(1).filter(|m| m.seq > compact_to).map(|m| (m, message_tokens(cache, m))).collect();
    let middle = compact_tokens + tail.iter().map(|(_, t)| t).sum::<usize>();
    let head = prompt_tokens + message_tokens(cache, first);
    let measured = messages
        .iter()
        .rev()
        .find(|m| turn_end(m))
        .filter(|m| m.provider.as_deref() == Some("api"))
        .and_then(|m| m.usage.as_ref()?.get("contextTokens")?.as_u64())
        .map(|t| t as usize);
    if measured.unwrap_or(head + middle) * 100 <= window * TRIGGER_PERCENT {
        return Ok(None);
    }
    let target = middle * COMPACT_PERCENT / 100;
    let last_end = tail.iter().rev().find(|(m, _)| turn_end(m)).map(|(m, _)| m.seq).unwrap_or(i64::MAX);
    let bounds: HashSet<i64> = all.iter().filter(|p| p.kind == "part").map(|p| p.to_seq).collect();
    let mut sum = compact_tokens;
    let mut candidates: Vec<(i64, usize, bool)> = Vec::new();
    for (m, t) in &tail {
        sum += t;
        if turn_end(m) && m.seq < last_end {
            candidates.push((m.seq, sum, bounds.contains(&m.seq)));
        }
    }
    let aligned: Vec<&(i64, usize, bool)> = candidates.iter().filter(|c| c.2).collect();
    let pool: Vec<&(i64, usize, bool)> = if aligned.is_empty() { candidates.iter().collect() } else { aligned };
    if compact.is_some() && compact_tokens >= target {
        return Ok(Some(compact_to));
    }
    Ok(pool.into_iter().min_by_key(|c| c.1.abs_diff(target)).map(|c| c.0))
}

pub fn finished_cycles(conn: &Connection, session: &str, after_seq: i64) -> AppResult<i64> {
    Ok(conn.query_row(
        "SELECT COUNT(*) FROM chat_messages WHERE session_id = ?1 AND role = 'assistant' AND status IN ('done', 'stopped') AND seq > ?2",
        params![session, after_seq],
        |r| r.get(0),
    )?)
}

pub fn covered(conn: &Connection, session: &str) -> AppResult<i64> {
    Ok(conn.query_row("SELECT COALESCE(MAX(to_seq), 0) FROM chat_summary_parts WHERE session_id = ?1", params![session], |r| r.get(0))?)
}

pub fn due_after_turn(conn: &Connection, session: &str, every: u32) -> AppResult<bool> {
    Ok(finished_cycles(conn, session, covered(conn, session)?)? >= every.max(1) as i64)
}

pub fn idle_sessions(conn: &Connection, cutoff_ms: i64, limit: usize) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT s.id FROM chat_sessions s
         WHERE EXISTS (
             SELECT 1 FROM chat_messages m WHERE m.session_id = s.id AND m.role = 'assistant' AND m.status IN ('done', 'stopped')
               AND m.seq > COALESCE((SELECT MAX(p.to_seq) FROM chat_summary_parts p WHERE p.session_id = s.id), 0))
           AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.session_id = s.id AND m.status = 'streaming')
           AND (SELECT MAX(m.updated_at) FROM chat_messages m WHERE m.session_id = s.id) <= ?1
         ORDER BY s.updated_at DESC LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![cutoff_ms, limit as i64], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn after_turn<R: Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, session: &str) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let Ok(settings) = crate::chat::load_settings(data) else { return };
    let prompt = state.summaries.prompt_tokens(session);
    let Some(hold) = state.summaries.hold(session) else { return };
    let app = app.clone();
    let data = Arc::clone(data);
    let session = session.to_string();
    let lang = crate::state::lang_of(&app, &data.profile_id);
    tauri::async_runtime::spawn(crate::i18n::scope(lang, async move {
        let state = app.state::<AppState>();
        let cut = data.conn().ok().and_then(|c| plan(&c, &session, prompt, settings.context_tokens as usize, &state.summaries.counts).ok().flatten());
        if let Some(cut) = cut {
            compact(&app, &data, &session, cut).await;
        }
        drop(hold);
        if enabled(&data) {
            let captured = data.conn().and_then(|c| crate::post::capture::capture(&c, &session, crate::commands::now_ms()));
            if matches!(captured, Ok(Some(_))) {
                state.search.agent_changed_for(&data.profile_id);
            }
        }
        let due = enabled(&data) && data.conn().ok().map(|c| due_after_turn(&c, &session, settings.summary_every).unwrap_or(false)).unwrap_or(false);
        if due {
            summarize(&app, &data, &session).await;
        }
    }));
}

async fn sweep<R: Runtime>(app: &AppHandle<R>) {
    let Some(state) = app.try_state::<AppState>() else { return };
    for runtime in state.open_runtimes() {
        crate::kept::step("summary_sweep", &runtime.data.profile_id, crate::i18n::scope(runtime.lang(), sweep_profile(app, &state, &runtime.data))).await;
    }
}

async fn sweep_profile<R: Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>) {
    if !enabled(data) {
        return;
    }
    let cutoff = crate::commands::now_ms() - IDLE.as_millis() as i64;
    let sessions = match data.conn().and_then(|c| idle_sessions(&c, cutoff, SWEEP_BATCH)) {
        Ok(s) => s,
        Err(_) => return,
    };
    for session in sessions {
        if state.runtime(&data.profile_id).is_none() {
            return;
        }
        if state.chat.is_running(&session) {
            continue;
        }
        summarize(app, data, &session).await;
    }
}

pub fn message_body(message: &store::Message) -> Option<String> {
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
        (!body.is_empty()).then_some(body)
    } else {
        if !matches!(message.status.as_str(), "done" | "stopped") {
            return None;
        }
        if crate::chat::is_silent(&message.content) {
            return Some(crate::t!("ai.agent.summary.silent"));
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
        (!body.is_empty()).then_some(body)
    }
}

fn speaker_line(message: &store::Message, speaker: &str, persona: &str) -> Option<String> {
    let when = chrono::DateTime::from_timestamp_millis(message.created_at).map(|d| d.with_timezone(&chrono::Local).format("%Y-%m-%d %H:%M").to_string()).unwrap_or_default();
    let who = if message.role == "user" { speaker } else { persona };
    message_body(message).map(|body| format!("[{when}] {who}: {body}"))
}

pub fn transcript(conn: &Connection, session: &str, persona: &str, after: i64, upto: i64) -> AppResult<String> {
    let speaker = super::session_speaker(conn, session)?.map(|s| super::speaker_name(conn, &s.0));
    let label = speaker.unwrap_or_else(|| crate::t!("ai.agent.summary.unknown_speaker"));
    let lines: Vec<String> = store::messages(conn, session)?.iter().filter(|m| m.seq > after && m.seq <= upto).filter_map(|m| speaker_line(m, &label, persona)).collect();
    Ok(lines.join("\n\n"))
}

fn last_finished(conn: &Connection, session: &str) -> AppResult<Option<i64>> {
    Ok(conn.query_row(
        "SELECT MAX(seq) FROM chat_messages WHERE session_id = ?1 AND role = 'assistant' AND status IN ('done', 'stopped')",
        params![session],
        |r| r.get(0),
    )?)
}

async fn write(data: &UserData, helper: &Helper, session: &str, input: &str) -> Option<String> {
    let done = crate::chat::complete(data, &helper.backend, &helper.system, input).await?;
    crate::collective::incoming::count(data, session, done.tokens);
    clean(&done.text)
}

pub fn clean(raw: &str) -> Option<String> {
    let mut text = raw.trim();
    if let Some(rest) = text.strip_prefix("```") {
        text = rest.split_once('\n').map(|(_, body)| body).unwrap_or(rest);
        text = text.trim_end().trim_end_matches("```").trim();
    }
    let lines: Vec<&str> = text.lines().map(|l| l.trim_end()).filter(|l| !l.trim_start().starts_with('#')).collect();
    let joined = lines.join("\n").trim().to_string();
    (!joined.is_empty()).then_some(joined)
}

struct Helper {
    backend: crate::chat::TitleBackend,
    system: String,
    name: String,
    with: String,
    started: String,
}

async fn helper(state: &AppState, data: &Arc<UserData>, session: &str) -> Option<(Helper, String)> {
    let persona = crate::commands::common::persona_of(state, &data.profile_id).ok()?;
    let settings = crate::chat::load_settings(data).ok()?;
    let backend = crate::commands::chat::helper_backend(state, data, &settings).await.ok()?;
    let conn = data.conn().ok()?;
    let meta = store::get_session(&conn, session).ok()??;
    let with = super::session_speaker(&conn, session).ok()?.map(|s| super::speaker_name(&conn, &s.0)).unwrap_or_else(|| crate::t!("ai.agent.summary.unknown_with"));
    let system = crate::t!("ai.agent.summary.system", name = persona.name, language = crate::i18n::current().native_name());
    Some((Helper { backend, system, name: persona.name.clone(), with, started: crate::chat::day_label(meta.created_at) }, persona.name))
}

fn finish<R: Runtime>(app: &AppHandle<R>, profile: &str, wrote: AppResult<bool>) -> bool {
    let Some(state) = app.try_state::<AppState>() else { return false };
    match wrote {
        Ok(true) => {
            state.search.agent_changed_for(profile);
            crate::alerts::emit_for(app, profile, super::CHANGED_EVENT, ());
            true
        }
        Ok(false) | Err(_) => false,
    }
}

pub async fn summarize<R: Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, session: &str) -> bool {
    let Some(state) = app.try_state::<AppState>() else { return false };
    let Some(_claim) = state.summaries.claim(session) else { return false };
    let (after, upto, previous) = match data.conn().and_then(|c| Ok((covered(&c, session)?, last_finished(&c, session)?, memory_text(&parts(&c, session)?)))) {
        Ok((after, Some(upto), previous)) if upto > after => (after, upto, previous),
        _ => return false,
    };
    let Some((helper, persona)) = helper(&state, data, session).await else { return false };
    let Ok(text) = data.conn().and_then(|c| transcript(&c, session, &persona, after, upto)) else { return false };
    if text.is_empty() {
        return false;
    }
    let input = if previous.is_empty() {
        crate::t!("ai.agent.summary.input", name = helper.name, with = helper.with, started = helper.started, transcript = text)
    } else {
        crate::t!("ai.agent.summary.part_input", name = helper.name, with = helper.with, started = helper.started, previous = previous, transcript = text)
    };
    let Some(written) = write(data, &helper, session, &input).await else { return false };
    let memory = enabled(data);
    let wrote = data.conn().and_then(|c| {
        if store::get_session(&c, session)?.is_none() || covered(&c, session)? != after {
            return Ok(false);
        }
        let now = crate::commands::now_ms();
        add_part(&c, session, after, upto, &written, now)?;
        sync_memory(&c, session, memory, now)
    });
    finish(app, &data.profile_id, wrote)
}

pub async fn compact<R: Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, session: &str, cut: i64) -> bool {
    let Some(state) = app.try_state::<AppState>() else { return false };
    let Some(_claim) = state.summaries.claim(session) else { return false };
    let Ok(previous) = data.conn().and_then(|c| compact_of(&c, session)) else { return false };
    let after = previous.as_ref().map(|p| p.to_seq).unwrap_or(0);
    if cut < after || (cut == after && previous.is_none()) {
        return false;
    }
    let Some((helper, persona)) = helper(&state, data, session).await else { return false };
    let Ok(text) = data.conn().and_then(|c| transcript(&c, session, &persona, after, cut)) else { return false };
    let input = match &previous {
        Some(p) => crate::t!("ai.agent.summary.compact_input", name = helper.name, with = helper.with, started = helper.started, previous = p.content, transcript = text),
        None if !text.is_empty() => crate::t!("ai.agent.summary.input", name = helper.name, with = helper.with, started = helper.started, transcript = text),
        None => return false,
    };
    let Some(written) = write(data, &helper, session, &input).await else { return false };
    let memory = enabled(data);
    let wrote = data.conn().and_then(|c| {
        if store::get_session(&c, session)?.is_none() || compact_of(&c, session)?.map(|p| p.to_seq).unwrap_or(0) != after {
            return Ok(false);
        }
        let now = crate::commands::now_ms();
        replace_compact(&c, session, cut, &written, now)?;
        sync_memory(&c, session, memory, now)?;
        Ok(true)
    });
    finish(app, &data.profile_id, wrote)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_summary_is_cleaned_of_fences_and_headings() {
        assert_eq!(clean("```markdown\n# Özet\nDeniz'den konuştuk.\n```").as_deref(), Some("Deniz'den konuştuk."));
        assert_eq!(clean("  düz metin  ").as_deref(), Some("düz metin"));
        assert_eq!(clean("# yalnız başlık"), None);
        assert_eq!(clean("   "), None);
    }

    #[test]
    fn the_memory_text_uses_the_newer_parts_once_they_reach_back_past_the_compact() {
        let part = |kind: &str, from: i64, to: i64, content: &str| Part { kind: kind.into(), from_seq: from, to_seq: to, content: content.into() };
        assert_eq!(memory_text(&[part("compact", 0, 10, "eski"), part("part", 10, 20, "yeni")]), "eski\n\nyeni");
        assert_eq!(memory_text(&[part("compact", 0, 10, "eski"), part("part", 0, 20, "hepsi")]), "hepsi", "a part reaching back past the compact replaces it");
        assert_eq!(memory_text(&[part("part", 1, 2, "  ")]), "");
    }

    mod integration {
        use super::*;
        use serde_json::json;

        fn say(conn: &Connection, session: &str, role: &str, content: Value, status: &str, at: i64) -> store::Message {
            let message = store::insert_message(conn, store::NewMessage { session_id: session, role, content: &content, status: "streaming", parent_session: None, model: None, provider: Some("api"), now: at }).unwrap();
            if status != "streaming" {
                store::finish_message(conn, &message.id, store::Finish { content: &content, status, error: None, engine_session: None, usage: None, now: at }).unwrap();
            }
            message
        }

        fn turn(conn: &Connection, session: &str, ask: &str, answer: &str, at: i64) -> (i64, i64) {
            let q = say(conn, session, "user", json!({ "text": ask }), "done", at);
            let a = say(conn, session, "assistant", json!({ "blocks": [{ "type": "text", "text": answer }] }), "done", at + 1);
            (q.seq, a.seq)
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_helper_model_writes_summary_parts_and_compacts_and_the_sweep_finds_idle_conversations() {
            let t = crate::testing::TestApp::new("summary-model");
            let model = crate::testing::MockModel::start(&t.profile, Vec::new(), "```\n# Özet\nAyşe ile Kaş tatilini konuştular.\n```").await;
            let data = t.data();
            let session = {
                let conn = data.conn().unwrap();
                let session = store::create_session(&conn, "Tatil", 1).unwrap().id;
                crate::agent::set_session_speaker(&conn, &session, Some("Ayşe"), true, 1).unwrap();
                turn(&conn, &session, "Kaş'a gidelim mi?", "Olur, Ağustos'ta.", 10);
                turn(&conn, &session, "Otel?", "Deniz kenarında.", 20);
                session
            };
            let state = t.state();
            let held = state.summaries.claim(&session).unwrap();
            assert!(!summarize(t.handle(), &data, &session).await, "a conversation being summarised is not summarised twice at once");
            drop(held);
            assert!(summarize(t.handle(), &data, &session).await);
            let written = parts(&data.conn().unwrap(), &session).unwrap();
            assert_eq!((written.len(), written[0].content.as_str()), (1, "Ayşe ile Kaş tatilini konuştular."), "fences and headings are cleaned away");
            let asked = model.requests.lock().unwrap().last().cloned().unwrap().to_string();
            assert!(asked.contains("Kaş'a gidelim mi?") && asked.contains("Ayşe"), "{asked}");
            assert!(!summarize(t.handle(), &data, &session).await, "nothing new, nothing written");
            let cut = last_finished(&data.conn().unwrap(), &session).unwrap().unwrap();
            assert!(compact(t.handle(), &data, &session, cut).await);
            assert_eq!(compact_of(&data.conn().unwrap(), &session).unwrap().unwrap().to_seq, cut);
            assert!(!compact(t.handle(), &data, &session, cut - 2).await, "a cut before the last compact is refused");
            let quiet = {
                let conn = data.conn().unwrap();
                let quiet = store::create_session(&conn, "Eski", 1).unwrap().id;
                turn(&conn, &quiet, "Dün ne yaptın?", "Kitap okudum.", 30);
                quiet
            };
            crate::tools::registry::set_enabled(&data, crate::tools::registry::MEMORY, false).unwrap();
            assert!(!enabled(&data));
            sweep(t.handle()).await;
            assert!(parts(&data.conn().unwrap(), &quiet).unwrap().is_empty(), "a switched-off memory is not swept");
            crate::tools::registry::set_enabled(&data, crate::tools::registry::MEMORY, true).unwrap();
            sweep(t.handle()).await;
            assert_eq!(parts(&data.conn().unwrap(), &quiet).unwrap().len(), 1, "an idle conversation gets its summary on the sweep");
            assert!(crate::post::capture::summary_of(&data.conn().unwrap(), &quiet).unwrap().is_some());
        }

        #[test]
        fn summary_parts_become_the_conversation_memory_and_follow_rewinds() {
            let data = crate::testing::temp_data("summary-parts");
            let conn = data.conn().unwrap();
            let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
            let (_, first) = turn(&conn, &session, "Merhaba", "Selam", 10);
            let (_, second) = turn(&conn, &session, "Kahve?", "Olur", 20);
            assert!(due_after_turn(&conn, &session, 2).unwrap() && !due_after_turn(&conn, &session, 3).unwrap());
            assert_eq!(idle_sessions(&conn, 100, 10).unwrap(), vec![session.clone()]);
            assert!(idle_sessions(&conn, 5, 10).unwrap().is_empty(), "a conversation still talking is not idle");
            add_part(&conn, &session, 0, first, "Selamlaştılar.", 30).unwrap();
            add_part(&conn, &session, first, second, "Kahve içtiler.", 31).unwrap();
            assert_eq!(covered(&conn, &session).unwrap(), second);
            assert!(!sync_memory(&conn, &session, false, 32).unwrap(), "without create, no memory appears by itself");
            assert!(sync_memory(&conn, &session, true, 33).unwrap());
            let memory = crate::post::capture::summary_of(&conn, &session).unwrap().unwrap();
            assert_eq!(memory, "Selamlaştılar.\n\nKahve içtiler.");
            replace_compact(&conn, &session, first, "Kısaca selam.", 34).unwrap();
            assert_eq!(compact_of(&conn, &session).unwrap().unwrap().content, "Kısaca selam.");
            assert_eq!(parts(&conn, &session).unwrap().iter().filter(|p| p.kind == "part").count(), 1, "parts the compact covers are folded into it");
            override_memory(&conn, &session, "Elle yazıldı.", 35).unwrap();
            sync_memory(&conn, &session, false, 36).unwrap();
            assert_eq!(crate::post::capture::summary_of(&conn, &session).unwrap().unwrap(), "Elle yazıldı.");
            drop_from(&conn, &session, 0).unwrap();
            assert!(!sync_memory(&conn, &session, false, 37).unwrap());
            assert!(crate::post::capture::summary_of(&conn, &session).unwrap().is_none(), "rewinding to the start leaves no memory of it");
            assert!(idle_sessions(&conn, 100, 10).unwrap().contains(&session));
        }

        #[test]
        fn a_transcript_names_each_side_and_skips_what_was_not_said() {
            let data = crate::testing::temp_data("summary-transcript");
            let conn = data.conn().unwrap();
            let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
            crate::agent::set_session_speaker(&conn, &session, Some("Ayşe"), true, 2).unwrap();
            say(&conn, &session, "user", json!({ "text": "Bak", "attachments": [{ "name": "foto.jpg" }] }), "done", 3);
            say(&conn, &session, "assistant", json!({ "blocks": [{ "type": "text", "text": "Güzel" }, { "type": "tool", "name": "artifact_create", "status": "done", "result": "{\"artifact\":{\"id\":\"a1\",\"title\":\"Şiir\"}}" }] }), "done", 4);
            say(&conn, &session, "assistant", json!({ "silent": true, "blocks": [] }), "done", 5);
            say(&conn, &session, "assistant", json!({ "blocks": [{ "type": "text", "text": "yarım" }] }), "error", 6);
            say(&conn, &session, "user", json!({ "text": "  " }), "done", 7);
            let text = transcript(&conn, &session, "Elif", 0, i64::MAX).unwrap();
            let lines: Vec<&str> = text.split("\n\n").collect();
            assert_eq!(lines.len(), 3, "{text}");
            assert!(lines[0].contains("Ayşe: Bak") && lines[0].contains("foto.jpg"));
            assert!(lines[1].contains("Elif: Güzel") && lines[1].contains("«Şiir»"));
            assert!(lines[2].contains("Elif:"));
            assert!(!text.contains("yarım"));
        }

        #[test]
        fn compaction_is_planned_only_when_the_window_fills_and_cuts_at_a_finished_turn() {
            let data = crate::testing::temp_data("summary-plan");
            let conn = data.conn().unwrap();
            let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
            let cache = Mutex::new(HashMap::new());
            assert_eq!(plan(&conn, &session, 0, 1000, &cache).unwrap(), None, "an empty conversation needs nothing");
            let long = "kelime ".repeat(400);
            let mut ends = Vec::new();
            for i in 0..6 {
                ends.push(turn(&conn, &session, &long, &long, 10 + i * 10).1);
            }
            assert_eq!(plan(&conn, &session, 0, 1_000_000, &cache).unwrap(), None, "a roomy window needs no compaction");
            let cut = plan(&conn, &session, 100, 3_000, &cache).unwrap().expect("a full window is compacted");
            assert!(ends.contains(&cut) && cut < *ends.last().unwrap(), "the cut lands on a finished turn before the last one");
            replace_compact(&conn, &session, cut, "kısa", 99).unwrap();
            let again = plan(&conn, &session, 100, 3_000, &cache).unwrap();
            assert!(again.is_none_or(|c| c >= cut));
        }
    }
}
