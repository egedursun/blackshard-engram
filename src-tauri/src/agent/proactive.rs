use std::sync::Arc;

use chrono::{Duration as Span, Local, Months, TimeZone, Timelike};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use super::Caller;
use crate::chat::{store, RunContext, TurnEvent, TurnInput};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub const SETTING: &str = "proactive";
pub const CHANGED_EVENT: &str = "proactive://changed";
pub const RUN_EVENT: &str = "proactive://run";
const KEPT_RUNS: i64 = crate::rules::LOCAL.proactive_runs_kept;
const PUBLISH_EVERY: std::time::Duration = std::time::Duration::from_millis(crate::rules::LOCAL.progress_every_ms as u64);
pub const MAX_EVERY: u32 = crate::rules::LOCAL.proactive_every_max as u32;
const LANE: &str = crate::agent::conversation::REACH_LANE;
const MEMORY_WAIT: std::time::Duration = std::time::Duration::from_secs(crate::rules::LOCAL.proactive_memory_wait_seconds as u64);
const MEMORY_POLL: std::time::Duration = std::time::Duration::from_secs(crate::rules::LOCAL.proactive_memory_poll_seconds as u64);
const BUSY_WAIT: std::time::Duration = std::time::Duration::from_secs(crate::rules::LOCAL.busy_wait_seconds as u64);
const BUSY_POLL: std::time::Duration = std::time::Duration::from_millis(crate::rules::LOCAL.busy_poll_ms as u64);

fn running() -> &'static std::sync::Mutex<std::collections::HashSet<String>> {
    static RUNNING: std::sync::OnceLock<std::sync::Mutex<std::collections::HashSet<String>>> = std::sync::OnceLock::new();
    RUNNING.get_or_init(Default::default)
}

fn is_running(profile: &str) -> bool {
    crate::state::lock(running()).contains(profile)
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Unit {
    Minute,
    #[default]
    Hour,
    Day,
    Week,
    Month,
}

impl Unit {
    pub const ALL: [Unit; 5] = [Unit::Minute, Unit::Hour, Unit::Day, Unit::Week, Unit::Month];

    pub fn key(self) -> &'static str {
        match self {
            Unit::Minute => "minute",
            Unit::Hour => "hour",
            Unit::Day => "day",
            Unit::Week => "week",
            Unit::Month => "month",
        }
    }

    pub fn parse(raw: &str) -> Option<Unit> {
        Unit::ALL.into_iter().find(|u| u.key() == raw.trim().to_lowercase().trim_end_matches('s'))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub enabled: bool,
    #[serde(alias = "everyHours")]
    pub every: u32,
    pub unit: Unit,
    pub quiet_from: u32,
    pub quiet_to: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self { enabled: false, every: 4, unit: Unit::Hour, quiet_from: 22, quiet_to: 9 }
    }
}

pub fn after(settings: &Settings, from: i64) -> i64 {
    let n = settings.every.clamp(1, MAX_EVERY) as i64;
    let span = match settings.unit {
        Unit::Minute => Span::minutes(n),
        Unit::Hour => Span::hours(n),
        Unit::Day => Span::days(n),
        Unit::Week => Span::weeks(n),
        Unit::Month => {
            let start = Local.timestamp_millis_opt(from).single();
            return start.and_then(|s| s.checked_add_months(Months::new(n as u32))).map(|t| t.timestamp_millis()).unwrap_or(from + n * 30 * 86_400_000);
        }
    };
    from + span.num_milliseconds()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Stored {
    pub settings: Settings,
    pub session_id: Option<String>,
    pub people: std::collections::BTreeMap<String, String>,
    pub next_at: Option<i64>,
    pub last_at: Option<i64>,
    pub last_outcome: Option<String>,
    pub last_error: Option<String>,
    pub checks: u32,
    pub reached: u32,
    pub last_reasons: Vec<Silence>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Silence {
    pub person: Option<String>,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    #[serde(flatten)]
    pub stored: Stored,
    pub running: bool,
    pub inner: Vec<super::inner::Inner>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReachPage {
    pub items: Vec<Reach>,
    pub total: usize,
    pub next_offset: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reach {
    pub session_id: String,
    pub person: Option<String>,
    pub messages: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Check {
    pub person: Option<String>,
    pub session_id: Option<String>,
    pub status: String,
    pub blocks: Vec<Value>,
    pub text: Option<String>,
    pub reason: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RunView {
    pub id: String,
    pub started_at: i64,
    pub finished_at: Option<i64>,
    pub status: String,
    pub error: Option<String>,
    pub checks: Vec<Check>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunPage {
    pub items: Vec<RunView>,
    pub total: usize,
    pub next_offset: Option<usize>,
}

fn save_run(data: &UserData, run: &RunView) {
    let Ok(conn) = data.conn() else { return };
    let checks = serde_json::to_string(&run.checks).unwrap_or_else(|_| "[]".into());
    let _ = conn.execute(
        "INSERT INTO agent_proactive_runs (id, started_at, finished_at, status, error, checks) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(id) DO UPDATE SET finished_at = excluded.finished_at, status = excluded.status, error = excluded.error, checks = excluded.checks",
        rusqlite::params![run.id, run.started_at, run.finished_at, run.status, run.error, checks],
    );
    let _ = conn.execute("DELETE FROM agent_proactive_runs WHERE id NOT IN (SELECT id FROM agent_proactive_runs ORDER BY started_at DESC, id DESC LIMIT ?1)", [KEPT_RUNS]);
}

pub fn runs(data: &UserData, offset: usize, limit: usize) -> AppResult<RunPage> {
    let conn = data.conn()?;
    let limit = limit.clamp(1, crate::rules::LOCAL.resource_page as usize);
    let total: i64 = conn.query_row("SELECT COUNT(*) FROM agent_proactive_runs", [], |r| r.get(0))?;
    let mut stmt = conn.prepare("SELECT id, started_at, finished_at, status, error, checks FROM agent_proactive_runs ORDER BY started_at DESC, id DESC LIMIT ?1 OFFSET ?2")?;
    let items: Vec<RunView> = stmt
        .query_map(rusqlite::params![limit as i64, i64::try_from(offset).unwrap_or(i64::MAX)], |r| {
            let raw: String = r.get(5)?;
            Ok(RunView { id: r.get(0)?, started_at: r.get(1)?, finished_at: r.get(2)?, status: r.get(3)?, error: r.get(4)?, checks: serde_json::from_str(&raw).unwrap_or_default() })
        })?
        .collect::<Result<_, _>>()?;
    let total = total as usize;
    let shown = offset.saturating_add(items.len());
    Ok(RunPage { items, total, next_offset: (shown < total).then_some(shown) })
}

pub fn run_cards(data: &UserData, offset: usize, limit: usize) -> AppResult<RunPage> {
    let conn = data.conn()?;
    let limit = limit.clamp(1, crate::rules::LOCAL.resource_page as usize);
    let mut stmt = conn.prepare("SELECT id, started_at, finished_at, status, error, checks FROM agent_proactive_runs ORDER BY started_at DESC, id DESC")?;
    let all: Vec<RunView> = stmt
        .query_map([], |r| {
            let raw: String = r.get(5)?;
            Ok(RunView { id: r.get(0)?, started_at: r.get(1)?, finished_at: r.get(2)?, status: r.get(3)?, error: r.get(4)?, checks: serde_json::from_str(&raw).unwrap_or_default() })
        })?
        .collect::<Result<_, _>>()?;
    let (end, mut total, mut items) = (offset.saturating_add(limit), 0usize, Vec::new());
    for run in all {
        let start = total;
        total += run.checks.len().max(1);
        let (from, to) = (offset.max(start), end.min(total));
        if from < to {
            let checks = if run.checks.is_empty() { Vec::new() } else { run.checks[from - start..to - start].to_vec() };
            items.push(RunView { checks, ..run });
        }
    }
    let shown = end.min(total);
    Ok(RunPage { items, total, next_offset: (shown < total).then_some(shown) })
}

struct Recorder {
    run: std::sync::Mutex<RunView>,
    emitted: std::sync::Mutex<std::time::Instant>,
}

impl Recorder {
    fn new(now: i64) -> Self {
        let run = RunView { id: crate::chat::store::new_id(), started_at: now, finished_at: None, status: "running".into(), error: None, checks: Vec::new() };
        Self { run: std::sync::Mutex::new(run), emitted: std::sync::Mutex::new(std::time::Instant::now()) }
    }

    fn view(&self) -> RunView {
        crate::state::lock(&self.run).clone()
    }

    fn publish<R: tauri::Runtime>(&self, app: &AppHandle<R>, data: &UserData, force: bool) {
        {
            let mut at = crate::state::lock(&self.emitted);
            if !force && at.elapsed() < PUBLISH_EVERY {
                return;
            }
            *at = std::time::Instant::now();
        }
        let view = self.view();
        save_run(data, &view);
        crate::alerts::emit_shown(app, &data.profile_id, RUN_EVENT, view);
    }

    fn begin(&self, person: Option<&str>, session: &str) -> usize {
        let mut run = crate::state::lock(&self.run);
        run.checks.push(Check { person: person.map(str::to_string), session_id: Some(session.to_string()), status: "running".into(), ..Default::default() });
        run.checks.len() - 1
    }

    fn apply(&self, at: usize, event: &TurnEvent) {
        let mut run = crate::state::lock(&self.run);
        let Some(check) = run.checks.get_mut(at) else { return };
        let short = |name: &str| name.rsplit("__").next().unwrap_or(name).to_string();
        match event {
            TurnEvent::ToolUse { id, name, input } => {
                for block in check.blocks.iter_mut().rev() {
                    if block["type"] == "text" {
                        block["type"] = json!("note");
                    } else {
                        break;
                    }
                }
                check.blocks.push(json!({ "type": "tool", "id": id, "name": short(name), "input": input, "status": "running" }));
            }
            TurnEvent::ToolResult { id, text, is_error } => {
                if let Some(block) = check.blocks.iter_mut().rev().find(|b| b["id"] == json!(id)) {
                    block["status"] = json!(if *is_error { "error" } else { "done" });
                    block["result"] = json!(text.chars().take(crate::rules::LOCAL.feed_text_chars as usize).collect::<String>());
                }
            }
            TurnEvent::TextBlock(text) if !text.trim().is_empty() => check.blocks.push(json!({ "type": "text", "text": text })),
            _ => {}
        }
    }

    fn end(&self, at: usize, status: &str, text: Option<String>, reason: Option<String>, error: Option<String>) {
        let mut run = crate::state::lock(&self.run);
        let Some(check) = run.checks.get_mut(at) else { return };
        check.status = status.to_string();
        check.text = text;
        check.reason = reason;
        check.error = error;
        for block in check.blocks.iter_mut() {
            if block["type"] == "tool" && block["status"] == "running" {
                block["status"] = json!("error");
            }
            if status != "spoke" && block["type"] == "text" {
                block["type"] = json!("note");
            }
        }
    }

    fn close(&self, status: &str, error: Option<String>) {
        let mut run = crate::state::lock(&self.run);
        run.status = status.to_string();
        run.error = error;
        run.finished_at = Some(crate::commands::now_ms());
    }
}

pub fn load(data: &UserData) -> AppResult<Stored> {
    let raw = crate::db::get_setting(&*data.conn()?, SETTING)?;
    Ok(crate::lenient::settings(raw.as_deref(), |s: &Stored| (1..=MAX_EVERY).contains(&s.settings.every) && s.settings.quiet_from <= 23 && s.settings.quiet_to <= 23))
}

pub fn store(data: &UserData, stored: &Stored) -> AppResult<()> {
    let text = serde_json::to_string(stored).map_err(|e| AppError::Internal(e.to_string()))?;
    crate::db::set_setting(&*data.conn()?, SETTING, &text)
}

pub fn view(data: &UserData) -> AppResult<View> {
    Ok(View { stored: load(data)?, running: is_running(&data.profile_id), inner: super::inner::load(data)? })
}

pub fn conversations(data: &UserData, offset: usize, limit: usize) -> AppResult<ReachPage> {
    let stored = load(data)?;
    let mut ids: Vec<String> = stored.session_id.iter().chain(stored.people.values()).cloned().collect();
    ids.sort();
    ids.dedup();
    if ids.is_empty() {
        return Ok(ReachPage { items: Vec::new(), total: 0, next_offset: None });
    }
    let conn = data.conn()?;
    let marks = vec!["?"; ids.len()].join(", ");
    let filter = format!("s.id IN ({marks}) AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.session_id = s.id)");
    let total: i64 = conn.query_row(&format!("SELECT COUNT(*) FROM chat_sessions s WHERE {filter}"), rusqlite::params_from_iter(ids.iter()), |r| r.get(0))?;
    let limit = limit.max(1);
    let mut args: Vec<rusqlite::types::Value> = ids.into_iter().map(rusqlite::types::Value::Text).collect();
    args.push(rusqlite::types::Value::Integer(limit as i64));
    args.push(rusqlite::types::Value::Integer(i64::try_from(offset).unwrap_or(i64::MAX)));
    let sql = format!(
        "SELECT s.id, s.speaker, (SELECT COUNT(*) FROM chat_messages m WHERE m.session_id = s.id), s.updated_at FROM chat_sessions s WHERE {filter} ORDER BY s.updated_at DESC, s.id LIMIT ? OFFSET ?"
    );
    let mut stmt = conn.prepare(&sql)?;
    let items: Vec<Reach> = stmt
        .query_map(rusqlite::params_from_iter(args.iter()), |r| Ok(Reach { session_id: r.get(0)?, person: r.get(1)?, messages: r.get(2)?, updated_at: r.get(3)? }))?
        .collect::<Result<_, _>>()?;
    let total = total as usize;
    let shown = offset.saturating_add(items.len());
    Ok(ReachPage { items, total, next_offset: (shown < total).then_some(shown) })
}

fn quiet(settings: &Settings, hour: u32) -> bool {
    let (from, to) = (settings.quiet_from % 24, settings.quiet_to % 24);
    if from == to {
        false
    } else if from > to {
        hour >= from || hour < to
    } else {
        hour >= from && hour < to
    }
}

pub fn next_slot(settings: &Settings, from: i64) -> i64 {
    let Some(mut at) = Local.timestamp_millis_opt(from).single() else { return from };
    for _ in 0..=collective_protocol::rules::DAY_MS / collective_protocol::rules::HOUR_MS {
        if !quiet(settings, at.hour()) {
            return at.timestamp_millis();
        }
        at = (at + Span::hours(1)).with_minute(0).and_then(|t| t.with_second(0)).unwrap_or(at + Span::hours(1));
    }
    at.timestamp_millis()
}

pub fn save(data: &UserData, settings: Settings, now: i64) -> AppResult<Stored> {
    if !(1..=MAX_EVERY).contains(&settings.every) || settings.quiet_from > 23 || settings.quiet_to > 23 {
        return Err(AppError::Validation(crate::t!("core.proactive.invalid")));
    }
    let mut stored = load(data)?;
    let changed = stored.settings != settings;
    if settings.enabled && !stored.settings.enabled {
        stored.last_at = Some(now);
    }
    stored.settings = settings;
    if !stored.settings.enabled {
        stored.next_at = None;
    } else if changed || stored.next_at.is_none() {
        stored.next_at = Some(next_slot(&stored.settings, after(&stored.settings, now)));
    }
    store(data, &stored)?;
    Ok(stored)
}

pub fn tick<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, now: i64, memory: bool) {
    let Ok(mut stored) = load(data) else { return };
    if !stored.settings.enabled {
        return;
    }
    let due = match stored.next_at {
        None => {
            stored.next_at = Some(next_slot(&stored.settings, after(&stored.settings, now)));
            crate::noted::kept("proactive_state", store(data, &stored));
            return;
        }
        Some(at) => at <= now,
    };
    if !due || !memory || is_running(&data.profile_id) {
        return;
    }
    stored.next_at = Some(next_slot(&stored.settings, after(&stored.settings, now)));
    if store(data, &stored).is_err() {
        return;
    }
    if Local.timestamp_millis_opt(now).single().is_some_and(|at| quiet(&stored.settings, at.hour())) {
        return;
    }
    let app = app.clone();
    let data = Arc::clone(data);
    tauri::async_runtime::spawn(async move { run(&app, &data).await });
}

fn session_for(conn: &rusqlite::Connection, stored: &mut Stored, person: Option<&str>, bound: Option<&str>, now: i64) -> AppResult<String> {
    let id = open_session(conn, stored, person, now)?;
    if let Some(name) = person {
        let wanted = match bound {
            Some(found) => Some(found.to_string()),
            None => super::person::recipient(conn, name)?,
        };
        if super::person::of_session(conn, &id)? != wanted {
            super::person::bind_session(conn, &id, wanted.as_deref())?;
        }
    }
    Ok(id)
}

fn open_session(conn: &rusqlite::Connection, stored: &mut Stored, person: Option<&str>, now: i64) -> AppResult<String> {
    let known = match person {
        None => stored.session_id.clone(),
        Some(name) => stored.people.get(&super::speaker_key(name)).cloned(),
    };
    if let Some(id) = known.filter(|id| store::get_session(conn, id).ok().flatten().is_some()) {
        return Ok(id);
    }
    let title = match person {
        None => crate::t!("core.proactive.session_title"),
        Some(name) => crate::t!("core.proactive.session_title_for", name = name),
    };
    let session = store::create_session(conn, &title, now)?;
    match person {
        None => stored.session_id = Some(session.id.clone()),
        Some(name) => {
            super::set_session_speaker(conn, &session.id, Some(name), true, now)?;
            stored.people.insert(super::speaker_key(name), session.id.clone());
        }
    }
    Ok(session.id)
}

pub async fn reach<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, person: Option<&str>, bound: Option<&str>, text: &str) -> AppResult<String> {
    let now = crate::commands::now_ms();
    let (session, title) = {
        let mut stored = load(data)?;
        let session = session_for(&*data.conn()?, &mut stored, person, bound, now)?;
        store(data, &stored)?;
        let title = store::get_session(&*data.conn()?, &session)?.map(|s| s.title).unwrap_or_default();
        (session, title)
    };
    let state = app.state::<AppState>();
    let mut waited = std::time::Duration::ZERO;
    while state.chat.is_running(&session) && waited < BUSY_WAIT {
        crate::clock::sleep(BUSY_POLL).await;
        waited += BUSY_POLL;
    }
    let content = json!({ "blocks": [{ "type": "text", "text": text }], "origin": { "kind": "proactive" } });
    let message = store::insert_message(&*data.conn()?, store::NewMessage { session_id: &session, role: "assistant", content: &content, status: "done", parent_session: None, model: None, provider: None, now: crate::commands::now_ms() })?;
    crate::alerts::emit_shown(app, &data.profile_id, crate::chat::MESSAGE_EVENT, &message);
    if let Ok(Some(updated)) = store::get_session(&*data.conn()?, &session) {
        crate::alerts::emit_shown(app, &data.profile_id, crate::chat::SESSION_EVENT, updated);
    }
    let name = crate::commands::common::persona_of(&state, &data.profile_id).map(|p| p.name).unwrap_or_default();
    let preview: String = text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(180).collect();
    crate::alerts::send(app, &data.profile_id, crate::alerts::Kind::Proactive, &name, &preview);
    crate::agent::summary::after_turn(app, data, &session);
    Ok(title)
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct SentMessage {
    pub sent: String,
    pub conversation: String,
    pub to: Option<String>,
    pub text: String,
}

pub fn sent(conn: &rusqlite::Connection, viewer: &super::Viewer, from: Option<i64>, to: Option<i64>, limit: usize) -> AppResult<Vec<SentMessage>> {
    let mut stmt = conn.prepare(
        "SELECT m.session_id, m.created_at, m.content, s.title FROM chat_messages m JOIN chat_sessions s ON s.id = m.session_id
         WHERE m.role = 'assistant' AND json_extract(m.content, '$.origin.kind') = 'proactive' AND m.created_at >= ?1 AND m.created_at <= ?2
         ORDER BY m.created_at DESC",
    )?;
    let rows: Vec<(String, i64, String, String)> = stmt.query_map(rusqlite::params![from.unwrap_or(0), to.unwrap_or(i64::MAX)], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<Result<_, _>>()?;
    let mut out = Vec::new();
    for (session, at, content, title) in rows {
        let speaker = super::session_speaker(conn, &session)?.map(|s| s.0);
        if !viewer.sees_speaker(speaker.as_deref()) {
            continue;
        }
        let text = match serde_json::from_str::<Value>(&content) {
            Ok(value) => value["blocks"].as_array().into_iter().flatten().filter(|b| b["type"] == "text").filter_map(|b| b["text"].as_str()).collect::<Vec<_>>().join("\n\n").trim().to_string(),
            Err(_) => crate::t!("ai.proactive.unreadable"),
        };
        out.push(SentMessage { sent: crate::chat::iso_time(at), conversation: title, to: speaker, text });
        if out.len() >= limit {
            break;
        }
    }
    Ok(out)
}

fn day_of(ms: i64) -> String {
    Local.timestamp_millis_opt(ms).single().map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default()
}

fn people(conn: &rusqlite::Connection, since: i64, now: i64) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT name FROM (
            SELECT s.speaker AS name, MAX(m.created_at) AS at FROM chat_sessions s JOIN chat_messages m ON m.session_id = s.id
            WHERE s.speaker IS NOT NULL AND m.role = 'user' AND m.created_at > ?1 AND m.created_at <= ?2 AND (CASE WHEN json_valid(m.content) THEN json_extract(m.content, '$.origin') END) IS NULL
              AND NOT EXISTS (SELECT 1 FROM collective_threads t WHERE t.session_id = s.id)
            GROUP BY s.id
            UNION ALL
            SELECT speaker AS name, updated_at AS at FROM agent_tasks
            WHERE speaker IS NOT NULL AND status IN ('open', 'in_progress')
              AND ((updated_at > ?1 AND updated_at <= ?2) OR (due IS NOT NULL AND substr(due, 1, 10) > ?3 AND substr(due, 1, 10) <= ?4))
        ) WHERE name NOT IN (SELECT peer FROM collective_threads WHERE kind = 'in') ORDER BY at DESC",
    )?;
    let names: Vec<String> = stmt.query_map(rusqlite::params![since, now, day_of(since), day_of(now)], |r| r.get(0))?.collect::<Result<_, _>>()?;
    let mut out: Vec<String> = Vec::new();
    for name in names {
        if !out.iter().any(|n| super::speaker_key(n) == super::speaker_key(&name)) {
            out.push(name);
        }
    }
    Ok(out)
}

fn last_talk(conn: &rusqlite::Connection, person: Option<&str>, now: i64) -> AppResult<Option<(i64, bool)>> {
    let mut stmt = conn.prepare(
        "SELECT s.speaker, m.role, m.created_at FROM chat_sessions s JOIN chat_messages m ON m.session_id = s.id
         WHERE m.seq = (SELECT MAX(x.seq) FROM chat_messages x WHERE x.session_id = s.id AND x.created_at <= ?1
                          AND NOT (x.role = 'user' AND (CASE WHEN json_valid(x.content) THEN json_extract(x.content, '$.origin') END) IS NOT NULL))
           AND NOT EXISTS (SELECT 1 FROM collective_threads t WHERE t.session_id = s.id)",
    )?;
    let rows: Vec<(Option<String>, String, i64)> = stmt.query_map([now], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<_, _>>()?;
    let wanted = person.map(super::speaker_key);
    Ok(rows
        .into_iter()
        .filter(|(speaker, _, _)| speaker.as_deref().map(super::speaker_key) == wanted)
        .max_by_key(|(_, _, at)| *at)
        .map(|(_, role, at)| (at, role == "user")))
}

fn last_line(talk: Option<(i64, bool)>) -> String {
    match talk {
        None => crate::t!("ai.proactive.last_never"),
        Some((at, theirs)) => {
            let when = Local.timestamp_millis_opt(at).single().map(|d| d.format("%A %Y-%m-%d %H:%M").to_string()).unwrap_or_default();
            if theirs {
                crate::t!("ai.proactive.last_theirs", when = when)
            } else {
                crate::t!("ai.proactive.last_yours", when = when)
            }
        }
    }
}

fn earlier(conn: &rusqlite::Connection, session: &str) -> String {
    let rows: Vec<(String, i64)> = conn
        .prepare(
            "SELECT content, created_at FROM chat_messages WHERE session_id = ?1 AND role = 'assistant'
             AND (CASE WHEN json_valid(content) THEN json_extract(content, '$.origin.kind') END) = 'proactive'
             ORDER BY seq",
        )
        .and_then(|mut stmt| stmt.query_map(rusqlite::params![session], |r| Ok((r.get(0)?, r.get(1)?)))?.collect())
        .unwrap_or_default();
    let said: Vec<String> = rows
        .into_iter()
        .map(|(raw, at)| {
            let when = Local.timestamp_millis_opt(at).single().map(|d| d.format("%Y-%m-%d %H:%M").to_string()).unwrap_or_default();
            let text = serde_json::from_str::<Value>(&raw).ok().and_then(|content| store::preview_of(&content)).unwrap_or_else(|| crate::t!("ai.proactive.unreadable"));
            format!("- [{when}] {text}")
        })
        .collect();
    if said.is_empty() {
        crate::t!("ai.proactive.nothing_yet")
    } else {
        said.join("\n")
    }
}

struct Released(String);

impl Drop for Released {
    fn drop(&mut self) {
        crate::state::lock(running()).remove(&self.0);
    }
}

pub async fn run<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>) {
    if !crate::state::lock(running()).insert(data.profile_id.clone()) {
        return;
    }
    let _released = Released(data.profile_id.clone());
    crate::alerts::emit_for(app, &data.profile_id, CHANGED_EVENT, ());
    memory(app, &data.profile_id).await;
    let now = crate::commands::now_ms();
    let mut reasons = Vec::new();
    let since = now - crate::rules::LOCAL.reach_lookback_ms();
    let inner = super::inner::load(data).unwrap_or_default();
    let mut felt = false;
    let recorder = Recorder::new(now);
    recorder.publish(app, data, true);
    let outcome = check(app, data, &inner, since, now, &mut reasons, &mut felt, &recorder).await;
    match &outcome {
        Ok(Some(_)) => recorder.close("spoke", None),
        Ok(None) => recorder.close("silent", None),
        Err(e) => recorder.close("error", Some(e.to_string())),
    }
    recorder.publish(app, data, true);
    if felt {
        crate::noted::kept("proactive_spend", super::inner::spend(data, &inner));
    }
    let Ok(mut stored) = load(data) else { return };
    stored.last_reasons = reasons;
    stored.last_at = Some(now);
    stored.checks += 1;
    match outcome {
        Ok(Some(_)) => {
            stored.reached += 1;
            stored.last_outcome = Some("spoke".into());
            stored.last_error = None;
        }
        Ok(None) => {
            stored.last_outcome = Some("silent".into());
            stored.last_error = None;
        }
        Err(e) => {
            stored.last_outcome = Some("error".into());
            stored.last_error = Some(e.to_string());
        }
    }
    crate::noted::kept("proactive_state", store(data, &stored));
    drop(_released);
    crate::alerts::emit_for(app, &data.profile_id, CHANGED_EVENT, ());
}

pub fn memory_ready(state: &AppState, profile: &str) -> bool {
    #[cfg(test)]
    if let Some(ready) = test_memory::ready(profile) {
        return ready;
    }
    state.search.mcp_url_for(profile).is_some()
}

async fn memory<R: tauri::Runtime>(app: &AppHandle<R>, profile: &str) {
    let state = app.state::<AppState>();
    let mut waited = std::time::Duration::ZERO;
    while !memory_ready(&state, profile) && waited < MEMORY_WAIT {
        crate::clock::sleep(MEMORY_POLL).await;
        waited += MEMORY_POLL;
    }
}

#[cfg(test)]
pub(crate) mod test_memory {
    use std::collections::HashMap;
    use std::sync::{Mutex, PoisonError};

    static AFTER: Mutex<Option<HashMap<String, usize>>> = Mutex::new(None);

    pub fn ready_after(profile: &str, checks: usize) {
        AFTER.lock().unwrap_or_else(PoisonError::into_inner).get_or_insert_with(HashMap::new).insert(profile.to_string(), checks);
    }

    pub fn never(profile: &str) {
        ready_after(profile, usize::MAX);
    }

    pub(super) fn ready(profile: &str) -> Option<bool> {
        let mut all = AFTER.lock().unwrap_or_else(PoisonError::into_inner);
        let left = all.as_mut()?.get_mut(profile)?;
        if *left == 0 {
            return Some(true);
        }
        if *left != usize::MAX {
            *left -= 1;
        }
        Some(false)
    }
}

#[allow(clippy::too_many_arguments)]
async fn check<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, inner: &[super::inner::Inner], since: i64, now: i64, reasons: &mut Vec<Silence>, felt: &mut bool, recorder: &Recorder) -> AppResult<Option<String>> {
    let mut targets: Vec<Option<String>> = vec![None];
    targets.extend(people(&*data.conn()?, since, now)?.into_iter().map(Some));
    let mut spoke = None;
    let mut failure = None;
    let mut fine = false;
    for person in targets {
        match check_one(app, data, inner, person.as_deref(), now, reasons, felt, recorder).await {
            Ok(Some(text)) => {
                fine = true;
                spoke.get_or_insert(text);
            }
            Ok(None) => fine = true,
            Err(e) => failure = Some(e),
        }
    }
    match (spoke, failure) {
        (Some(text), _) => Ok(Some(text)),
        (None, Some(e)) if !fine => Err(e),
        _ => Ok(None),
    }
}

fn drop_if_empty<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, session: &str) {
    let empty = data.conn().ok().and_then(|conn| conn.query_row("SELECT NOT EXISTS (SELECT 1 FROM chat_messages WHERE session_id = ?1)", [session], |r| r.get::<_, bool>(0)).ok()).unwrap_or(false);
    if !empty || crate::commands::chat::remove_session(data, session).is_err() {
        return;
    }
    if let Ok(mut stored) = load(data) {
        if stored.session_id.as_deref() == Some(session) {
            stored.session_id = None;
        }
        stored.people.retain(|_, id| id != session);
        crate::noted::kept("proactive_state", store(data, &stored));
    }
    crate::alerts::emit_for(app, &data.profile_id, crate::chat::SESSIONS_EVENT, ());
}

fn written_call(text: &str) -> Option<&str> {
    let text = text.trim();
    let text = text.strip_prefix("<function_calls>").and_then(|t| t.trim_end().strip_suffix("</function_calls>")).map(str::trim).unwrap_or(text);
    let (name, rest) = text.strip_prefix("<invoke name=\"")?.split_once('"')?;
    let body = rest.trim_start().strip_prefix('>')?.trim_end().strip_suffix("</invoke>")?;
    (!name.is_empty() && !body.contains("<invoke") && !body.contains("</invoke>")).then_some(name)
}

fn talks(conn: &rusqlite::Connection, person: Option<&str>, own: &str, persona: &str, memory: bool) -> AppResult<String> {
    let Some(name) = person else { return Ok(String::new()) };
    let key = super::speaker_key(name);
    let mut stmt = conn.prepare(
        "SELECT s.id, s.speaker, MAX(m.created_at) AS at FROM chat_sessions s JOIN chat_messages m ON m.session_id = s.id
         WHERE s.speaker IS NOT NULL AND s.id <> ?1 AND NOT EXISTS (SELECT 1 FROM collective_threads t WHERE t.session_id = s.id)
         GROUP BY s.id ORDER BY at DESC",
    )?;
    let rows: Vec<(String, String, i64)> = stmt.query_map([own], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<_, _>>()?;
    let theirs: Vec<&(String, String, i64)> = rows.iter().filter(|(_, speaker, _)| super::speaker_key(speaker) == key).collect();
    let Some((latest, _, at)) = theirs.first() else { return Ok(String::new()) };
    let kept = super::summary::memory_text(&super::summary::parts(conn, latest)?);
    let tail = super::summary::transcript(conn, latest, persona, super::summary::covered(conn, latest)?, i64::MAX)?;
    let when = Local.timestamp_millis_opt(*at).single().map(|d| d.format("%A %Y-%m-%d %H:%M").to_string()).unwrap_or_default();
    let mut out = crate::t!("ai.proactive.talks.latest", when = when);
    if !kept.trim().is_empty() {
        out.push_str(&crate::t!("ai.proactive.talks.memory", memory = kept.trim()));
    }
    if !tail.trim().is_empty() {
        out.push_str(&crate::t!("ai.proactive.talks.tail", tail = tail.trim()));
    }
    if memory && theirs.len() > 1 {
        out.push_str(&crate::t!("ai.proactive.talks.more", count = theirs.len() - 1, name = name));
    }
    Ok(format!("\n\n{out}"))
}

#[allow(clippy::too_many_arguments)]
async fn check_one<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, inner: &[super::inner::Inner], person: Option<&str>, now: i64, reasons: &mut Vec<Silence>, felt: &mut bool, recorder: &Recorder) -> AppResult<Option<String>> {
    let at_check = std::sync::atomic::AtomicUsize::new(usize::MAX);
    let result = Box::pin(check_inner(app, data, inner, person, now, reasons, felt, recorder, &at_check)).await;
    if let Some(at) = Some(at_check.load(std::sync::atomic::Ordering::SeqCst)).filter(|a| *a != usize::MAX) {
        match &result {
            Ok(Some(text)) => recorder.end(at, "spoke", Some(text.clone()), None, None),
            Ok(None) => {
                let reason = reasons.iter().rev().find(|r| r.person.as_deref() == person).map(|r| r.reason.clone());
                let busy = crate::state::lock(&recorder.run).checks.get(at).is_some_and(|c| c.status == "busy");
                recorder.end(at, if busy { "busy" } else { "silent" }, None, reason, None);
            }
            Err(e) => recorder.end(at, "error", None, None, Some(e.to_string())),
        }
        recorder.publish(app, data, true);
    }
    result
}

#[allow(clippy::too_many_arguments)]
async fn check_inner<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, inner: &[super::inner::Inner], person: Option<&str>, now: i64, reasons: &mut Vec<Silence>, felt: &mut bool, recorder: &Recorder, at_check: &std::sync::atomic::AtomicUsize) -> AppResult<Option<String>> {
    let target = person.map(str::to_string);
    let state = app.state::<AppState>();
    let session = {
        let mut stored = load(data)?;
        let session = session_for(&*data.conn()?, &mut stored, person, None, now)?;
        store(data, &stored)?;
        session
    };
    let at = recorder.begin(person, &session);
    at_check.store(at, std::sync::atomic::Ordering::SeqCst);
    recorder.publish(app, data, true);
    if state.chat.is_running(&session) {
        if let Some(check) = crate::state::lock(&recorder.run).checks.get_mut(at) {
            check.status = "busy".into();
        }
        return Ok(None);
    }
    let recent = earlier(&*data.conn()?, &session);
    let last = last_line(last_talk(&*data.conn()?, person, now)?);
    let settings = crate::chat::load_settings(data)?;
    let persona = crate::commands::common::persona_of(&state, &data.profile_id)?;
    let (history, talks) = {
        let conn = data.conn()?;
        (crate::chat::history(&conn, &session, i64::MAX)?, talks(&conn, person, &session, &persona.name, crate::tools::registry::agent_memory_enabled(data))?)
    };
    let caller = Caller::Agent(session.clone(), LANE.into());
    let backend = crate::commands::chat::backend_for(&state, data, &settings, caller.clone()).await?;
    let viewer = caller.viewer(&*data.conn()?)?;
    let prompt = format!("{}{}", crate::specters::render_prompt(&state, data, &persona, &settings, true, &viewer).await?, super::inner::rules(inner));
    let style = crate::style::for_caller(&state.search, data, &caller, None).await;
    let dir = crate::chat::chat_dir(data);
    let workdir = crate::chat::turn_dir(data);
    let prompt_path = dir.join(format!("system-proactive-{now}-{}.md", &session[..8]));
    let when = Local::now().format("%A %Y-%m-%d %H:%M").to_string();
    let scope = crate::tools::running::wake_scope(&session);
    let run = crate::tools::running::Run::new(&data.profile_id, scope.clone(), tokio_util::sync::CancellationToken::new());
    let begin = crate::tools::hook::Begin { scope: scope.clone(), source: "wake", key: None, conversation: Some(&session), metadata: None, trigger: None, helper: None, owner: None, run: None };
    let (hook_note, job) = crate::tools::hook::begin(data, begin).await;
    let mut reminder = crate::chat::hidden_note("", &super::inner::tail(inner), &style);
    if let Some(note) = &hook_note {
        reminder = format!("{reminder}\n\n{note}");
    }
    let rc = RunContext { settings: &settings, prompt: &prompt, prompt_path: &prompt_path, workdir: &workdir, token: run.token(), max_turns: settings.max_turns, reminder, observe: Some((data.profile_id.clone(), scope)), busy: Some(session.clone()) };
    let tool_on = |name: &str| crate::tools::registry::conversation_tool_on(data, name);
    let reaches = tool_on(crate::agent::conversation::REACH);
    let send = if reaches { crate::t!("ai.proactive.send_tool") } else { crate::t!("ai.proactive.send_text") };
    let quiet = if tool_on(crate::agent::conversation::SILENT) { crate::t!("ai.proactive.quiet_tool") } else { crate::t!("ai.proactive.quiet_text") };
    let person = person.map(|name| crate::t!("ai.proactive.person", name = name)).unwrap_or_else(|| crate::t!("ai.proactive.person_anonymous"));
    let mut input = TurnInput { text: crate::t!("ai.proactive.prompt", now = when, person = person, last = last, talks = talks, send = send, quiet = quiet, earlier = recent), images: Vec::new(), history: None };
    if !matches!(backend, crate::chat::Backend::Api { .. }) {
        input.history = crate::chat::engine::render_history(&history);
    }
    let started = crate::commands::now_ms();
    let mut words: Vec<String> = Vec::new();
    let mut sent: Option<String> = None;
    let mut silent = false;
    let mut why: Option<String> = None;
    let mut on_event = |event: TurnEvent| {
        recorder.apply(at, &event);
        recorder.publish(app, data, false);
        match event {
        TurnEvent::ToolUse { name, input, .. } => {
            if crate::agent::conversation::is_silence(&name) {
                silent = true;
                why = input.get("reason").and_then(Value::as_str).map(|r| r.trim().to_string()).filter(|r| !r.is_empty());
            }
            if name.rsplit("__").next() == Some(crate::agent::conversation::REACH) {
                sent = input.get("message").and_then(Value::as_str).map(|m| m.trim().to_string()).filter(|m| !m.is_empty()).or(sent.take());
            }
            words.clear();
        }
        TurnEvent::TextBlock(text) if !text.trim().is_empty() => words.push(text),
        _ => {}
        }
    };
    let outcome = crate::chat::run_backend(&backend, &rc, None, input, history, &mut on_event).await;
    drop(run);
    if let Some(job) = job {
        job.finish(&sent.clone().unwrap_or_else(|| words.join("\n\n")), outcome.end, outcome.error.clone()).await;
    }
    *felt |= outcome.ok;
    let _ = std::fs::remove_file(&prompt_path);
    if let Ok(hub) = state.tools_for(&data.profile_id) {
        hub.end_lane(&session, LANE);
    }
    if !outcome.ok {
        drop_if_empty(app, data, &session);
        return Err(AppError::Internal(outcome.error.unwrap_or_else(|| crate::t!("core.proactive.failed"))));
    }
    let text = match sent {
        Some(message) => message,
        None if silent || reaches => String::new(),
        None => {
            let joined = words.join("\n\n").trim().to_string();
            match written_call(&joined) {
                Some(name) => {
                    if !crate::agent::conversation::is_silence(name) {
                        eprintln!("proactive turn wrote a call to {name} as text instead of calling it; nothing was sent");
                    }
                    String::new()
                }
                None => joined,
            }
        }
    };
    if text.is_empty() {
        if let Some(reason) = why {
            reasons.push(Silence { person: target, reason });
        }
        drop_if_empty(app, data, &session);
        return Ok(None);
    }
    let provider = backend.provider().as_str().to_string();
    let model = backend.model_label(&settings);
    let drawn = crate::agent::drawings::unattached(&*data.conn()?, &session, started).unwrap_or_default();
    let mut blocks = vec![json!({ "type": "text", "text": text })];
    for d in &drawn {
        let orientation = if d.width > d.height { "landscape" } else if d.width < d.height { "portrait" } else { "square" };
        blocks.push(json!({ "type": "tool", "id": format!("draw-{}", d.id), "name": crate::tools::draw::DRAW, "input": { "title": d.title, "orientation": orientation }, "status": "done", "result": json!({ "drawing_id": d.id, "title": d.title }).to_string() }));
    }
    let composed = crate::agent::songs::unattached(&*data.conn()?, &session, started).unwrap_or_default();
    for s in &composed {
        blocks.push(json!({ "type": "tool", "id": format!("compose-{}", s.id), "name": crate::tools::compose::COMPOSE, "input": { "title": s.title }, "status": "done", "result": json!({ "song_id": s.id, "title": s.title }).to_string() }));
    }
    let content = json!({ "blocks": blocks, "origin": { "kind": "proactive" } });
    let message = {
        let conn = data.conn()?;
        let message = store::insert_message(&conn, store::NewMessage { session_id: &session, role: "assistant", content: &content, status: "done", parent_session: None, model: Some(&model), provider: Some(&provider), now: crate::commands::now_ms() })?;
        let ids: Vec<String> = drawn.iter().map(|d| d.id.clone()).collect();
        crate::agent::drawings::attach(&conn, &ids, &message.id)?;
        let sung: Vec<String> = composed.iter().map(|s| s.id.clone()).collect();
        crate::agent::songs::attach(&conn, &sung, &message.id)?;
        message
    };
    crate::alerts::emit_shown(app, &data.profile_id, crate::chat::MESSAGE_EVENT, &message);
    if let Ok(Some(updated)) = store::get_session(&*data.conn()?, &session) {
        crate::alerts::emit_shown(app, &data.profile_id, crate::chat::SESSION_EVENT, updated);
    }
    let preview: String = text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(180).collect();
    crate::alerts::send(app, &data.profile_id, crate::alerts::Kind::Proactive, &persona.name, &preview);
    crate::agent::summary::after_turn(app, data, &session);
    Ok(Some(text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wake_up_cards_page_as_one_list_across_wake_ups_and_a_wake_up_with_no_one_is_one_card() {
        let data = crate::testing::temp_data("proactive-cards");
        let check = |n: usize| Check { person: Some(format!("Kişi {n}")), ..Check::default() };
        let run = |id: &str, at: i64, people: std::ops::Range<usize>| RunView { id: id.into(), started_at: at, finished_at: Some(at), status: "silent".into(), error: None, checks: people.map(check).collect() };
        save_run(&data, &run("c", 1, 8..12));
        save_run(&data, &run("b", 2, 0..0));
        save_run(&data, &run("a", 3, 1..8));
        let names = |page: &RunPage| page.items.iter().map(|r| (r.id.clone(), r.checks.iter().filter_map(|c| c.person.clone()).collect::<Vec<_>>())).collect::<Vec<_>>();
        let first = run_cards(&data, 0, 5).unwrap();
        assert_eq!(first.total, 12);
        assert_eq!(names(&first), vec![("a".into(), (1..6).map(|n| format!("Kişi {n}")).collect())]);
        assert_eq!(first.next_offset, Some(5));
        let second = run_cards(&data, 5, 5).unwrap();
        assert_eq!(names(&second), vec![("a".into(), vec!["Kişi 6".into(), "Kişi 7".into()]), ("b".into(), vec![]), ("c".into(), vec!["Kişi 8".into(), "Kişi 9".into()])]);
        let last = run_cards(&data, 10, 5).unwrap();
        assert_eq!(names(&last), vec![("c".into(), vec!["Kişi 10".into(), "Kişi 11".into()])]);
        assert_eq!(last.next_offset, None);
        assert!(run_cards(&data, 50, 5).unwrap().items.is_empty());
    }

    #[test]
    fn a_tool_call_written_as_text_is_never_sent_as_a_message() {
        assert_eq!(written_call("<invoke name=\"stay_silent\">\n</invoke>"), Some("stay_silent"));
        assert_eq!(written_call("<function_calls>\n<invoke name=\"reach_out\">\n<parameter name=\"message\">Selam</parameter>\n</invoke>\n</function_calls>"), Some("reach_out"));
        assert_eq!(written_call("Selam Ali, nasılsın?"), None);
        assert_eq!(written_call("Selam Ali <invoke name=\"stay_silent\"></invoke>"), None, "a real message that mentions a call is still sent");
        assert_eq!(written_call("<invoke name=\"a\"></invoke><invoke name=\"b\"></invoke>"), None);
    }

    #[test]
    fn the_rhythm_is_any_number_of_minutes_hours_days_weeks_or_months() {
        let at = |y: i32, mo: u32, d: u32, h: u32| Local.with_ymd_and_hms(y, mo, d, h, 0, 0).single().unwrap().timestamp_millis();
        let every = |n: u32, unit: Unit| Settings { enabled: true, every: n, unit, ..Settings::default() };
        let from = at(2027, 1, 31, 10);
        assert_eq!(after(&every(45, Unit::Minute), from) - from, 45 * 60_000);
        assert_eq!(after(&every(3, Unit::Hour), from) - from, 3 * 3_600_000);
        assert_eq!(after(&every(2, Unit::Day), from), at(2027, 2, 2, 10));
        assert_eq!(after(&every(1, Unit::Week), from), at(2027, 2, 7, 10));
        assert_eq!(after(&every(1, Unit::Month), from), at(2027, 2, 28, 10), "a month follows the calendar");
        let old: Settings = serde_json::from_str(r#"{"enabled":true,"everyHours":8,"quietFrom":22,"quietTo":9}"#).unwrap();
        assert_eq!((old.every, old.unit), (8, Unit::Hour), "settings saved before units keep their hours");
        for lang in crate::i18n::Lang::ALL {
            for unit in Unit::ALL {
                for key in [format!("ai.agent.prompt.every.{}", unit.key()), format!("ai.agent.prompt.every_one.{}", unit.key())] {
                    let text = crate::i18n::tf_in(lang, &key, &[("n", &3)]);
                    assert!(!text.is_empty() && !text.contains('{') && text != key, "{lang:?} {key}");
                }
            }
        }
    }

    #[test]
    fn reaching_out_prompt_is_filled_in_every_language() {
        use crate::i18n::{t_in, tf_in, Lang};
        for lang in Lang::ALL {
            for (send, quiet) in [("send_tool", "quiet_tool"), ("send_text", "quiet_text")] {
                let person = tf_in(lang, "ai.proactive.person", &[("name", &"Deniz")]);
                let (send, quiet) = (t_in(lang, &format!("ai.proactive.{send}")), t_in(lang, &format!("ai.proactive.{quiet}")));
                for last in [tf_in(lang, "ai.proactive.last_theirs", &[("when", &"w")]), tf_in(lang, "ai.proactive.last_yours", &[("when", &"w")]), t_in(lang, "ai.proactive.last_never"), t_in(lang, "ai.proactive.person_anonymous")] {
                    let text = tf_in(lang, "ai.proactive.prompt", &[("now", &"now"), ("person", &person), ("last", &last), ("talks", &"TALKS"), ("send", &send), ("quiet", &quiet), ("earlier", &"-")]);
                    assert!(!text.contains('{') && !last.contains('{') && text.contains("Deniz") && text.contains(&last) && text.contains("TALKS") && text.contains(&send) && text.contains(&quiet), "{lang:?}: {text}");
                }
            }
        }
    }

    #[test]
    fn check_ins_wait_out_quiet_hours() {
        let settings = Settings { enabled: true, every: 4, unit: Unit::Hour, quiet_from: 22, quiet_to: 9 };
        let at = |h: u32, m: u32| Local.with_ymd_and_hms(2026, 12, 7, h, m, 0).single().unwrap().timestamp_millis();
        let shown = |ms: i64| Local.timestamp_millis_opt(ms).single().unwrap().format("%d %H:%M").to_string();
        assert_eq!(shown(next_slot(&settings, at(14, 30))), "07 14:30");
        assert_eq!(shown(next_slot(&settings, at(23, 10))), "08 09:00", "a late check-in waits until morning");
        assert_eq!(shown(next_slot(&settings, at(3, 0))), "07 09:00");
        let day = Settings { quiet_from: 13, quiet_to: 15, ..settings.clone() };
        assert_eq!(shown(next_slot(&day, at(14, 0))), "07 15:00");
        assert_eq!(shown(next_slot(&Settings { quiet_from: 8, quiet_to: 8, ..settings }, at(3, 0))), "07 03:00", "no quiet hours when they match");
    }

    mod run_integration {
        mod integration {
            use super::super::*;
            use crate::testing::{MockModel, TestApp};

            const HOUR: i64 = 3_600_000;

            fn enable(data: &UserData, settings: Settings) {
                let mut stored = load(data).unwrap();
                stored.settings = settings;
                store(data, &stored).unwrap();
            }

            fn daytime() -> Settings {
                Settings { enabled: true, every: 2, unit: Unit::Hour, quiet_from: 22, quiet_to: 9 }
            }

            fn at(h: u32) -> i64 {
                Local.with_ymd_and_hms(2027, 3, 10, h, 0, 0).single().unwrap().timestamp_millis()
            }

            async fn refusing_model(profile: &str) -> tokio::task::JoinHandle<()> {
                use tokio::io::{AsyncReadExt, AsyncWriteExt};
                let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
                crate::commands::chat::test_model::set(profile, Some(format!("http://{}", listener.local_addr().unwrap())));
                tokio::spawn(async move {
                    while let Ok((mut socket, _)) = listener.accept().await {
                        let mut chunk = [0u8; 65536];
                        let _ = socket.read(&mut chunk).await;
                        let body = r#"{"error":{"message":"insufficient credit"}}"#;
                        let _ = socket.write_all(format!("HTTP/1.1 402 Payment Required\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes()).await;
                        let _ = socket.shutdown().await;
                    }
                })
            }

            fn texts(data: &UserData, session: &str) -> Vec<String> {
                store::messages(&data.conn().unwrap(), session).unwrap().into_iter().map(|m| m.content["blocks"][0]["text"].as_str().unwrap_or_default().to_string()).collect()
            }

            #[tokio::test(flavor = "multi_thread")]
            async fn a_check_waits_for_memory_by_the_clock_and_a_written_reply_reaches_the_owner() {
                let t = TestApp::new("proactive-run");
                let data = t.data();
                let model = MockModel::start(&t.profile, vec![MockModel::tool("r1", crate::agent::conversation::REACH, json!({ "message": "Bugün seni düşündüm." })), MockModel::text(&[])], "Başlık").await;
                test_memory::ready_after(&t.profile, 3);
                let clock = crate::clock::Fake::new();
                clock.run(run(t.handle(), &data)).await;
                assert_eq!(clock.asked(), vec![MEMORY_POLL; 3], "the check waits for memory in one-second steps without real time passing");
                let stored = load(&data).unwrap();
                assert_eq!((stored.checks, stored.reached, stored.last_outcome.as_deref(), stored.last_error.as_deref()), (1, 1, Some("spoke"), None));
                assert!(stored.last_at.is_some() && !is_running(&t.profile));
                let session = stored.session_id.expect("the owner's proactive conversation is kept");
                let messages = store::messages(&data.conn().unwrap(), &session).unwrap();
                assert_eq!((messages.len(), messages[0].content["origin"]["kind"].as_str(), messages[0].role.as_str()), (1, Some("proactive"), "assistant"));
                assert!(messages[0].content["blocks"][0]["text"].as_str().unwrap().contains("seni düşündüm"));
                let asked = model.requests.lock().unwrap().iter().find(|r| r["stream"] == true).cloned().unwrap();
                assert!(asked.to_string().contains(&crate::t!("ai.proactive.last_never")), "the model is told it never talked to the owner yet");
            }

            #[tokio::test(flavor = "multi_thread")]
            async fn memory_that_never_comes_up_is_waited_for_five_minutes_and_silence_leaves_no_empty_conversation() {
                let t = TestApp::new("proactive-silent");
                let data = t.data();
                let _model = MockModel::start(&t.profile, vec![MockModel::tool("s1", conversation_silent(), json!({ "reason": "Daha yeni konuştuk" })), MockModel::text(&[])], "Başlık").await;
                test_memory::never(&t.profile);
                let clock = crate::clock::Fake::new();
                clock.run(run(t.handle(), &data)).await;
                let asked = clock.asked();
                assert_eq!((asked.len(), asked.iter().sum::<std::time::Duration>()), (300, MEMORY_WAIT), "the wait gives up after five minutes of clock time");
                let stored = load(&data).unwrap();
                assert_eq!((stored.checks, stored.reached, stored.last_outcome.as_deref()), (1, 0, Some("silent")));
                assert_eq!(stored.last_reasons.len(), 1);
                assert_eq!((stored.last_reasons[0].person.as_deref(), stored.last_reasons[0].reason.as_str()), (None, "Daha yeni konuştuk"));
                assert!(stored.session_id.is_none(), "a conversation the clone stayed silent in is removed again");
                assert!(store::list_sessions(&data.conn().unwrap()).unwrap().is_empty());
            }

            #[tokio::test(flavor = "multi_thread")]
            async fn with_reach_out_on_text_outside_it_is_never_sent() {
                let t = TestApp::new("proactive-thinking");
                let data = t.data();
                let _model = MockModel::start(&t.profile, vec![MockModel::text(&["Bu kişiye şimdi yazmam. Tanımıyorum."])], "Başlık").await;
                test_memory::ready_after(&t.profile, 0);
                let clock = crate::clock::Fake::new();
                clock.run(run(t.handle(), &data)).await;
                let stored = load(&data).unwrap();
                assert_eq!((stored.checks, stored.reached), (1, 0), "only reach_out sends; what the clone writes outside it is its own thinking");
                assert!(stored.session_id.is_none() && store::list_sessions(&data.conn().unwrap()).unwrap().is_empty());
            }

            fn conversation_silent() -> &'static str {
                crate::agent::conversation::SILENT
            }

            #[tokio::test(flavor = "multi_thread")]
            async fn everyone_who_wrote_lately_gets_their_own_check_and_a_reach_out_lands_in_their_conversation() {
                let t = TestApp::new("proactive-people");
                let data = t.data();
                {
                    let conn = data.conn().unwrap();
                    let now = crate::commands::now_ms();
                    let talk = store::create_session(&conn, "Ayşe ile", now - HOUR).unwrap().id;
                    crate::agent::set_session_speaker(&conn, &talk, Some("Ayşe"), true, now - HOUR).unwrap();
                    store::insert_message(&conn, store::NewMessage { session_id: &talk, role: "user", content: &json!({ "text": "Sınavım yarın" }), status: "done", parent_session: None, model: None, provider: None, now: now - HOUR }).unwrap();
                }
                let streams = vec![
                    MockModel::text(&["<invoke name=\"reach_out\">\n<parameter name=\"message\">Selam</parameter>\n</invoke>"]),
                    MockModel::tool("r1", crate::agent::conversation::REACH, json!({ "message": "Ayşe, sınavın nasıl geçti?" })),
                    MockModel::text(&[]),
                ];
                let model = MockModel::start(&t.profile, streams, "Başlık").await;
                test_memory::ready_after(&t.profile, 0);
                let clock = crate::clock::Fake::new();
                clock.run(run(t.handle(), &data)).await;
                assert!(clock.asked().is_empty());
                let stored = load(&data).unwrap();
                assert_eq!((stored.checks, stored.reached, stored.last_outcome.as_deref()), (1, 1, Some("spoke")));
                assert!(stored.session_id.is_none(), "a call written out as text is never sent, so the owner's conversation stays empty and goes");
                let ayse = stored.people.get(&crate::agent::speaker_key("Ayşe")).cloned().expect("Ayşe has her own proactive conversation");
                assert_eq!(texts(&data, &ayse), vec!["Ayşe, sınavın nasıl geçti?".to_string()]);
                assert_eq!(crate::agent::session_speaker(&data.conn().unwrap(), &ayse).unwrap().map(|s| s.0).as_deref(), Some("Ayşe"));
                let streamed: Vec<serde_json::Value> = model.requests.lock().unwrap().iter().filter(|r| r["stream"] == true).cloned().collect();
                assert!(streamed.iter().any(|r| r.to_string().contains("Ayşe")), "Ayşe's check names her to the model");
            }

            #[tokio::test(flavor = "multi_thread")]
            async fn a_refusing_model_is_recorded_as_an_error_and_a_second_check_never_overlaps() {
                let t = TestApp::new("proactive-error");
                let data = t.data();
                let server = refusing_model(&t.profile).await;
                test_memory::ready_after(&t.profile, 0);
                let clock = crate::clock::Fake::new();
                clock.run(run(t.handle(), &data)).await;
                let stored = load(&data).unwrap();
                assert_eq!((stored.checks, stored.reached, stored.last_outcome.as_deref()), (1, 0, Some("error")));
                assert!(stored.last_error.as_deref().is_some_and(|e| e.contains("insufficient credit")), "{:?}", stored.last_error);
                assert!(stored.session_id.is_none(), "a failed check leaves no empty conversation");
                crate::state::lock(running()).insert(t.profile.clone());
                run(t.handle(), &data).await;
                assert_eq!(load(&data).unwrap().checks, 1, "a check already running for this profile is not started twice");
                crate::state::lock(running()).remove(&t.profile);
                crate::commands::chat::test_model::set(&t.profile, None);
                server.abort();
            }

            #[tokio::test(flavor = "multi_thread")]
            async fn the_periodic_tick_schedules_waits_for_memory_keeps_quiet_hours_and_runs_when_due() {
                let t = TestApp::new("proactive-tick");
                let data = t.data();
                let reach = |id: &str| MockModel::tool(id, crate::agent::conversation::REACH, json!({ "message": "Günün nasıl geçti?" }));
                let _model = MockModel::start(&t.profile, vec![reach("r1"), MockModel::text(&[]), reach("r2"), MockModel::text(&[])], "Günün nasıl geçti?").await;
                test_memory::ready_after(&t.profile, 0);
                tick(t.handle(), &data, at(14), true);
                assert!(load(&data).unwrap().next_at.is_none(), "nothing is scheduled while check-ins are off");
                enable(&data, daytime());
                tick(t.handle(), &data, at(14), true);
                assert_eq!(load(&data).unwrap().next_at, Some(at(16)), "the first tick only schedules the next check");
                tick(t.handle(), &data, at(15), true);
                assert_eq!(load(&data).unwrap().next_at, Some(at(16)), "nothing happens before it is due");
                tick(t.handle(), &data, at(16), false);
                assert_eq!(load(&data).unwrap().next_at, Some(at(16)), "a due check waits while memory is not ready");
                crate::state::lock(running()).insert(t.profile.clone());
                tick(t.handle(), &data, at(16), true);
                assert_eq!(load(&data).unwrap().next_at, Some(at(16)), "a due check waits while one is still running");
                crate::state::lock(running()).remove(&t.profile);
                let mut stored = load(&data).unwrap();
                stored.next_at = Some(at(23));
                store(&data, &stored).unwrap();
                enable(&data, Settings { quiet_from: 23, quiet_to: 9, ..daytime() });
                tick(t.handle(), &data, at(23), true);
                let morning = Local.with_ymd_and_hms(2027, 3, 11, 9, 0, 0).single().unwrap().timestamp_millis();
                assert_eq!(load(&data).unwrap().next_at, Some(morning), "a slot inside quiet hours moves to the morning without a check");
                assert_eq!(load(&data).unwrap().checks, 0);
                tick(t.handle(), &data, morning, true);
                assert_eq!(load(&data).unwrap().next_at, Some(morning + 2 * HOUR));
                let ran = |n: u32| {
                    let data = std::sync::Arc::clone(&data);
                    let profile = t.profile.clone();
                    move || load(&data).map(|s| s.checks >= n).unwrap_or(false) && !is_running(&profile)
                };
                crate::testing::wait_until(&t.app, CHANGED_EVENT, ran(1)).await;
                let stored = load(&data).unwrap();
                assert_eq!((stored.checks, stored.last_outcome.as_deref()), (1, Some("spoke")));
                assert_eq!(texts(&data, stored.session_id.as_deref().unwrap()), vec!["Günün nasıl geçti?".to_string()]);
                crate::commands::automation::proactive_run(crate::testing::caller(), t.handle().clone(), t.state()).await.unwrap();
                crate::testing::wait_until(&t.app, CHANGED_EVENT, ran(2)).await;
                assert_eq!(texts(&data, load(&data).unwrap().session_id.as_deref().unwrap()).len(), 2, "a check started by hand writes into the same conversation");
            }
        }
    }

    mod reach_integration {
        mod integration {
            use super::super::*;

            fn say(conn: &rusqlite::Connection, session: &str, role: &str, content: Value, at: i64) {
                store::insert_message(conn, store::NewMessage { session_id: session, role, content: &content, status: "done", parent_session: None, model: None, provider: None, now: at }).unwrap();
            }

            #[tokio::test(flavor = "multi_thread")]
            async fn reaching_out_writes_into_that_persons_conversation() {
                let t = crate::testing::TestApp::new("proactive-send");
                let data = t.data();
                let title = reach(t.handle(), &data, Some("Ayşe"), None, "Seni düşündüm, nasılsın?").await.unwrap();
                assert!(title.contains("Ayşe"), "{title}");
                let stored = load(&data).unwrap();
                let session = stored.people.get(&crate::agent::speaker_key("Ayşe")).unwrap();
                let messages = store::messages(&data.conn().unwrap(), session).unwrap();
                assert_eq!((messages.len(), messages[0].content["origin"]["kind"].as_str()), (1, Some("proactive")));
                reach(t.handle(), &data, Some("ayşe"), None, "Bir de bu").await.unwrap();
                assert_eq!(store::messages(&data.conn().unwrap(), session).unwrap().len(), 2, "the same person gets the same conversation");
            }

            #[test]
            fn the_clone_knows_whom_it_talked_to_lately_and_what_it_already_said() {
                let data = crate::testing::temp_data("proactive-reach");
                let conn = data.conn().unwrap();
                let now = Local::now().timestamp_millis();
                let hour = 3_600_000;
                let mut stored = Stored::default();
                let owner = session_for(&conn, &mut stored, None, None, now - 10 * hour).unwrap();
                let ayse = session_for(&conn, &mut stored, Some("Ayşe"), None, now - 10 * hour).unwrap();
                assert_eq!(session_for(&conn, &mut stored, Some("ayşe"), None, now).unwrap(), ayse, "each person keeps one proactive conversation");
                assert_eq!(session_for(&conn, &mut stored, None, None, now).unwrap(), owner);
                let cem = store::create_session(&conn, "Cem ile", now).unwrap().id;
                crate::agent::set_session_speaker(&conn, &cem, Some("Cem"), true, now).unwrap();
                say(&conn, &cem, "user", json!({ "text": "Selam" }), now - 2 * hour);
                say(&conn, &ayse, "user", json!({ "text": "Nasılsın?" }), now - 3 * hour);
                say(&conn, &ayse, "assistant", json!({ "origin": { "kind": "proactive" }, "blocks": [{ "type": "text", "text": "Seni düşündüm" }] }), now - hour);
                say(&conn, &ayse, "user", json!({ "text": "tetik", "origin": { "kind": "trigger" } }), now - hour / 2);
                let lately = people(&conn, now - 24 * hour, now).unwrap();
                assert_eq!(lately, vec!["Cem".to_string(), "Ayşe".to_string()], "the most recent first, messages from triggers don't count");
                assert!(people(&conn, now - hour, now).unwrap().is_empty());
                let (at, theirs) = last_talk(&conn, Some("Ayşe"), now).unwrap().unwrap();
                assert!(at == now - hour && !theirs, "the clone spoke last to Ayşe");
                assert!(last_talk(&conn, Some("Cem"), now).unwrap().unwrap().1);
                assert!(last_talk(&conn, Some("Kimse"), now).unwrap().is_none());
                assert_eq!(last_line(None), crate::t!("ai.proactive.last_never"));
                assert!(!last_line(Some((now, true))).is_empty() && last_line(Some((now, true))) != last_line(Some((now, false))));
                assert!(earlier(&conn, &ayse).contains("Seni düşündüm"));
                assert_eq!(earlier(&conn, &owner), crate::t!("ai.proactive.nothing_yet"));
                let sees_ayse = crate::agent::Viewer { speaker: Some("Ayşe".into()), ..Default::default() };
                let list = sent(&conn, &sees_ayse, None, None, 10).unwrap();
                assert_eq!(list.len(), 1);
                assert_eq!((list[0].to.as_deref(), list[0].text.as_str()), (Some("Ayşe"), "Seni düşündüm"));
                assert!(!sent(&conn, &crate::agent::Viewer { speaker: Some("Cem".into()), ..Default::default() }, None, None, 10).unwrap().is_empty(), "the clone remembers what it wrote to Ayşe in every chat in the app");
                assert!(sent(&conn, &sees_ayse, Some(now), None, 10).unwrap().is_empty());
                store(&data, &stored).unwrap();
                let page = conversations(&data, 0, 1).unwrap();
                assert_eq!((page.total, page.items.len(), page.next_offset), (1, 1, None), "only conversations with messages are listed");
                assert_eq!(page.items[0].session_id, ayse);
                assert!(save(&data, Settings { every: 0, ..Settings::default() }, now).is_err());
                assert!(save(&data, Settings { quiet_from: 24, ..Settings::default() }, now).is_err());
                let off = save(&data, Settings { enabled: false, ..Settings::default() }, now).unwrap();
                assert!(off.next_at.is_none());
            }
        }
    }

    mod integration {
        use super::*;

        #[test]
        fn the_sent_list_shows_what_the_clone_wrote_first_and_only_to_whom_it_belongs() {
            let root = crate::testing::TempDir::new("sent");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            let write = |speaker: Option<&str>, text: &str, origin: &str, at: i64| {
                let id = store::create_session(&conn, "x", at).unwrap().id;
                if let Some(name) = speaker {
                    super::super::super::set_session_speaker(&conn, &id, Some(name), true, at).unwrap();
                }
                let content = json!({ "blocks": [{ "type": "text", "text": text }], "origin": { "kind": origin } });
                store::insert_message(&conn, store::NewMessage { session_id: &id, role: "assistant", content: &content, status: "done", parent_session: None, model: None, provider: None, now: at }).unwrap();
            };
            write(Some("Deniz"), "Deniz'e özel", "proactive", 10);
            write(None, "Herkese açık", "proactive", 20);
            write(Some("Ali"), "Ali'ye", "proactive", 30);
            write(Some("Ali"), "Normal cevap", "trigger", 40);
            let ali = super::super::super::Viewer { session: None, speaker: Some("Ali".into()), present: false, replies: true , works: false, own_conversation: false, specters: None };
            let seen: Vec<String> = sent(&conn, &ali, None, None, 10).unwrap().into_iter().map(|m| m.text).collect();
            assert_eq!(seen, vec!["Ali'ye".to_string(), "Herkese açık".to_string(), "Deniz'e özel".to_string()], "newest first, what it wrote to anyone in the app, never ordinary replies");
            assert_eq!(sent(&conn, &ali, Some(25), None, 10).unwrap().len(), 1, "the date range is applied");
            let ids: Vec<String> = store::list_sessions(&conn).unwrap().into_iter().map(|s| s.id).collect();
            let mut stored = Stored::default();
            for (i, id) in ids.iter().enumerate() {
                stored.people.insert(format!("p{i}"), id.clone());
            }
            drop(conn);
            store(&data, &stored).unwrap();
            let first = conversations(&data, 0, 3).unwrap();
            let rest = conversations(&data, 3, 3).unwrap();
            assert_eq!((first.items.len(), first.total, first.next_offset, rest.items.len(), rest.next_offset), (3, 4, Some(3), 1, None), "every conversation is reachable page by page");
            assert!(first.items.windows(2).all(|w| w[0].updated_at >= w[1].updated_at) && first.items[2].updated_at >= rest.items[0].updated_at, "newest first across pages");
        }

        #[test]
        fn a_check_in_knows_its_latest_talk_with_that_person_and_how_to_reach_the_rest() {
            let data = crate::testing::temp_data("proactive-talks");
            let conn = data.conn().unwrap();
            let talk = |speaker: &str, lines: &[(&str, &str)], at: i64| {
                let id = store::create_session(&conn, "x", at).unwrap().id;
                crate::agent::set_session_speaker(&conn, &id, Some(speaker), true, at).unwrap();
                for (i, (role, text)) in lines.iter().enumerate() {
                    let content = if *role == "user" { json!({ "text": text }) } else { json!({ "blocks": [{ "type": "text", "text": text }] }) };
                    store::insert_message(&conn, store::NewMessage { session_id: &id, role, content: &content, status: "done", parent_session: None, model: None, provider: None, now: at + i as i64 }).unwrap();
                }
                id
            };
            talk("Deniz", &[("user", "eski konuşma"), ("assistant", "eski cevap")], 10);
            let latest = talk("Deniz", &[("user", "sınavım var"), ("assistant", "başarılar"), ("user", "geçtim!"), ("assistant", "tebrikler")], 100);
            let covered = store::messages(&conn, &latest).unwrap()[1].seq;
            crate::agent::summary::add_part(&conn, &latest, 0, covered, "Deniz sınava hazırlanıyordu.", 102).unwrap();
            talk("Ali", &[("user", "Ali'nin sırrı"), ("assistant", "tamam")], 200);
            let own = talk("deniz", &[("assistant", "kendiliğinden yazdığım")], 300);
            assert_eq!(talks(&conn, None, &own, "Ben", true).unwrap(), "");
            let text = talks(&conn, Some("DENİZ"), &own, "Ben", true).unwrap();
            assert!(text.contains("Deniz sınava hazırlanıyordu.") && text.contains("geçtim!") && text.contains("tebrikler"), "{text}");
            assert!(!text.contains("sınavım var") && !text.contains("eski konuşma") && !text.contains("Ali'nin") && !text.contains("kendiliğinden"), "{text}");
            assert!(text.contains("kind experience") && text.contains("DENİZ"), "{text}");
            assert!(!talks(&conn, Some("Deniz"), &own, "Ben", false).unwrap().contains("kind experience"));
        }

        #[test]
        fn only_people_who_wrote_lately_get_their_own_private_check_in() {
            let root = crate::testing::TempDir::new("proactive");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            let now = 30 * 86_400_000;
            let said = |speaker: &str, role: &str, content: Value, at: i64| {
                let id = store::create_session(&conn, "x", at).unwrap().id;
                super::super::super::set_session_speaker(&conn, &id, Some(speaker), true, at).unwrap();
                store::insert_message(&conn, store::NewMessage { session_id: &id, role, content: &content, status: "done", parent_session: None, model: None, provider: None, now: at }).unwrap();
            };
            said("Deniz", "user", json!({ "text": "selam" }), now - 3_600_000);
            said("Ali", "user", json!({ "text": "kontrol", "origin": { "kind": "trigger" } }), now - 3_600_000);
            said("Can", "assistant", json!({ "blocks": [], "origin": { "kind": "proactive" } }), now - 3_600_000);
            said("Eda", "user", json!({ "text": "eski" }), now - 10 * 86_400_000);
            said("deniz", "user", json!({ "text": "yine ben" }), now - 7_200_000);
            let week = now - crate::rules::LOCAL.reach_lookback_ms();
            assert_eq!(people(&conn, week, now).unwrap(), vec!["Deniz".to_string()], "triggers and the clone's own messages don't count, someone quiet for longer than the look-back isn't picked, and a person is checked once");
            assert_eq!(people(&conn, week, now).unwrap(), vec!["Deniz".to_string()], "someone already thought about is thought about again at the next check");
            assert_eq!(last_talk(&conn, Some("DENIZ"), now).unwrap(), Some((now - 3_600_000, true)), "the last talk is the newest one with that person, and they wrote it");
            assert_eq!(last_talk(&conn, Some("Can"), now).unwrap(), Some((now - 3_600_000, false)), "a message the clone sent on its own makes it the last to write");
            assert_eq!(last_talk(&conn, Some("Ali"), now).unwrap(), None, "a trigger's message is not the person talking");
            let caller = "ab".repeat(16);
            said(&caller, "user", json!({ "text": "merhaba" }), now - 600);
            let incoming = conn.query_row("SELECT id FROM chat_sessions WHERE speaker = ?1", [&caller], |r| r.get::<_, String>(0)).unwrap();
            crate::collective::threads::add_thread(&conn, &crate::collective::threads::Thread { direction: "in".into(), peer: caller.clone(), conversation: "cd".repeat(16), kind: "in".into(), session_id: incoming, specters: vec!["bond".into()], created_at: now }).unwrap();
            assert!(people(&conn, now - 1_000, now).unwrap().is_empty(), "a caller from Collective is never picked for a check-in");

            let mut stored = Stored::default();
            let first = session_for(&conn, &mut stored, Some("Deniz"), None, now).unwrap();
            assert_eq!(session_for(&conn, &mut stored, Some("DENİZ"), None, now).unwrap(), first, "the same person keeps one conversation");
            assert_eq!(super::super::super::session_speaker(&conn, &first).unwrap().map(|s| s.0).as_deref(), Some("Deniz"));
            let open = session_for(&conn, &mut stored, None, None, now).unwrap();
            assert!(open != first && stored.session_id.as_deref() == Some(open.as_str()));
            drop(conn);
        }

        #[test]
        fn a_check_in_reaches_the_person_its_conversations_are_bound_to() {
            let data = crate::testing::temp_data("proactive-bound");
            let conn = data.conn().unwrap();
            let make = |name: &str| crate::people::create(&conn, &crate::people::PersonInput { name: name.into(), ..Default::default() }, "manual", 1).unwrap();
            let (demir, yilmaz) = (make("Mehmet Demir"), make("Mehmet Yılmaz"));
            let now = Local::now().timestamp_millis();
            let talk = store::create_session(&conn, "Sohbet", now).unwrap().id;
            crate::agent::set_session_speaker(&conn, &talk, Some("Mehmet"), false, now).unwrap();
            let person = crate::agent::person::of_session;
            let mut stored = Stored::default();
            let check = session_for(&conn, &mut stored, Some("Mehmet"), None, now).unwrap();
            assert_eq!(person(&conn, &check).unwrap(), None, "two Mehmets and no conversation knows which: nobody");
            crate::agent::person::bind_session(&conn, &talk, Some(&yilmaz)).unwrap();
            assert_eq!(session_for(&conn, &mut stored, Some("mehmet"), None, now).unwrap(), check);
            assert_eq!(person(&conn, &check).unwrap(), Some(yilmaz), "the check-in follows what the conversation found out");
            assert_eq!(session_for(&conn, &mut stored, Some("Mehmet"), Some(&demir), now).unwrap(), check);
            assert_eq!(person(&conn, &check).unwrap(), Some(demir), "a message sent from a conversation reaches that conversation's person");
            let owner = session_for(&conn, &mut stored, None, None, now).unwrap();
            assert_eq!(person(&conn, &owner).unwrap(), None, "the owner without a name has no person");
        }
    }
}
