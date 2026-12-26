use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use rmcp::model::{CallToolResult, ContentBlock as Content, JsonObject, Tool, ToolAnnotations};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use tokio_util::sync::CancellationToken;

use super::Caller;
use crate::chat::{RunContext, TurnEvent, TurnInput};
use crate::error::AppResult;
use crate::state::AppState;
use crate::user_data::UserData;

pub const RUN: &str = "agent_run";
pub const WAIT: &str = "agent_wait";
pub const STOP: &str = "agent_stop";
pub const MESSAGE: &str = "agent_message";
pub const LIST: &str = "agent_list";
pub const STATUS: &str = "agent_status";
pub const PARENT: &str = "parent_message";
pub const PROGRESS_EVENT: &str = "agents://progress";
pub const PARENT_EVENT: &str = "agents://message";
const MAX_PARENT_MESSAGE: usize = crate::rules::LOCAL.helper_message_chars as usize;
const MAX_HELPERS: usize = crate::rules::LOCAL.helpers_at_once as usize;
const MAX_WAIT: u64 = crate::rules::LOCAL.tool_wait_max_seconds as u64;

fn schema(value: Value) -> Arc<JsonObject> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

fn annotations(read_only: bool) -> ToolAnnotations {
    let mut a = ToolAnnotations::new();
    a.read_only_hint = Some(read_only);
    a.destructive_hint = Some(false);
    a.open_world_hint = Some(false);
    a
}

pub fn tools() -> Vec<Tool> {
    vec![
        Tool::new(
            RUN,
            "Works on several independent parts of a bigger job at the same time. Each part is done by a helper that is you, with your memory and tools, starting fresh without this conversation, and that reports back what it found or did. By default the helpers work in the background: the conversation goes on, and their reports arrive in this conversation when they finish. agent_wait returns the reports in the current turn; with background false this call itself waits for them.",
            schema(json!({ "type": "object", "properties": {
                "tasks": { "type": "array", "minItems": 1, "maxItems": MAX_HELPERS, "items": { "type": "object", "properties": {
                    "title": { "type": "string", "description": "A short name for this part." },
                    "prompt": { "type": "string", "description": "Everything the helper needs to know to do this part on its own and what to report back; it doesn't see this conversation." }
                }, "required": ["title", "prompt"] }, "description": "The parts to work on at the same time." },
                "background": { "type": "boolean", "description": "Default true: return at once and get the reports later in this conversation. false: wait here until all reports are in." }
            }, "required": ["tasks"] })),
        )
        .with_title(crate::t!("core.subagents.tools.run"))
        .with_annotations(annotations(false)),
        Tool::new(
            WAIT,
            "Waits for helpers you started with agent_run and returns their reports. Returns when all are done, when one of them sends you a message, or after timeout seconds, with whatever is finished by then and the messages they sent you.",
            schema(json!({ "type": "object", "properties": {
                "run_id": { "type": "string" },
                "timeout": { "type": "integer", "description": "Seconds to wait, 1 to 600. Default 600." }
            }, "required": ["run_id"] })),
        )
        .with_title(crate::t!("core.subagents.tools.wait"))
        .with_annotations(annotations(true)),
        Tool::new(
            STOP,
            "Stops helpers you started with agent_run: one of them with index, or all of them.",
            schema(json!({ "type": "object", "properties": {
                "run_id": { "type": "string" },
                "index": { "type": "integer", "description": "Which helper, from 0; leave out to stop all of them." }
            }, "required": ["run_id"] })),
        )
        .with_title(crate::t!("core.subagents.tools.stop"))
        .with_annotations(annotations(false)),
        Tool::new(
            MESSAGE,
            "Sends a message to one helper you started with agent_run. A helper that is still working reads it at once and carries on with it in mind. A helper that has finished, failed or was stopped picks up again from where it left off, with everything it did and found so far, and sends a new report that arrives in this conversation like the first one (or call agent_wait). Use it to correct a helper, narrow or widen its part, or ask it to dig deeper into its report instead of starting a new helper from nothing.",
            schema(json!({ "type": "object", "properties": {
                "run_id": { "type": "string" },
                "index": { "type": "integer", "description": "Which helper, from 0." },
                "message": { "type": "string", "description": "The message for it, with everything it needs to act on it." }
            }, "required": ["run_id", "index", "message"] })),
        )
        .with_title(crate::t!("core.subagents.tools.message"))
        .with_annotations(annotations(false)),
        Tool::new(
            LIST,
            "Lists the helpers you started in this conversation, newest first: their run_id and index, title, status (running, done, error or stopped), how many steps they took, what a running helper is doing right now, and the start of each report.",
            schema(json!({ "type": "object", "properties": {
                "status": { "type": "string", "enum": ["running", "finished", "all"], "description": "Default all." },
                "limit": { "type": "integer", "description": "How many, 1 to 50. Default 20." },
                "offset": { "type": "integer", "description": crate::tools::pages::OFFSET }
            } })),
        )
        .with_title(crate::t!("core.subagents.tools.list"))
        .with_annotations(annotations(true)),
        Tool::new(
            STATUS,
            "Shows where helpers stand right now without waiting: for each one its status, steps, the tool it is using, its latest actions and what it last wrote, and the full report once it has finished. Give run_id, and index for just one of them.",
            schema(json!({ "type": "object", "properties": {
                "run_id": { "type": "string" },
                "index": { "type": "integer", "description": "Which helper, from 0; leave out for all of them." }
            }, "required": ["run_id"] })),
        )
        .with_title(crate::t!("core.subagents.tools.status"))
        .with_annotations(annotations(true)),
        Tool::new(
            PARENT,
            "Sends a short message to the agent that started you while you keep working: a finding it needs now, a question that does not block you, or how far you are. It reads it in its turn, or in its next one if it is busy. Your report at the end is separate from these messages.",
            schema(json!({ "type": "object", "properties": {
                "message": { "type": "string", "description": "The message, complete on its own." }
            }, "required": ["message"] })),
        )
        .with_title(crate::t!("core.subagents.tools.parent"))
        .with_annotations(annotations(false)),
    ]
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParentMessage {
    pub id: String,
    pub run_id: String,
    pub index: usize,
    pub title: String,
    pub session_id: String,
    pub text: String,
    pub created_at: i64,
}

fn map_message(r: &rusqlite::Row<'_>) -> rusqlite::Result<ParentMessage> {
    Ok(ParentMessage { id: r.get(0)?, run_id: r.get(1)?, index: r.get::<_, i64>(2)? as usize, title: r.get(3)?, session_id: r.get(4)?, text: r.get(5)?, created_at: r.get(6)? })
}

const MESSAGE_COLUMNS: &str = "m.id, m.run_id, m.idx, COALESCE(h.title, ''), m.session_id, m.text, m.created_at";

pub fn messages_of_run(conn: &Connection, run_id: &str, take: bool) -> AppResult<Vec<ParentMessage>> {
    let mut stmt = conn.prepare(&format!("SELECT {MESSAGE_COLUMNS} FROM agent_helper_messages m LEFT JOIN agent_helper_runs h ON h.run_id = m.run_id AND h.idx = m.idx WHERE m.run_id = ?1 AND m.delivered = 0 ORDER BY m.created_at, m.rowid"))?;
    let list: Vec<ParentMessage> = stmt.query_map(params![run_id], map_message)?.collect::<Result<_, _>>()?;
    if take && !list.is_empty() {
        conn.execute("UPDATE agent_helper_messages SET delivered = 1 WHERE run_id = ?1 AND delivered = 0", params![run_id])?;
    }
    Ok(list)
}

fn take_session_messages(conn: &Connection, session: &str) -> AppResult<Vec<ParentMessage>> {
    let mut stmt = conn.prepare(&format!("SELECT {MESSAGE_COLUMNS} FROM agent_helper_messages m LEFT JOIN agent_helper_runs h ON h.run_id = m.run_id AND h.idx = m.idx WHERE m.session_id = ?1 AND m.delivered = 0 AND COALESCE(h.parent, 'chat') = 'chat' ORDER BY m.created_at, m.rowid"))?;
    let list: Vec<ParentMessage> = stmt.query_map(params![session], map_message)?.collect::<Result<_, _>>()?;
    for m in &list {
        conn.execute("UPDATE agent_helper_messages SET delivered = 1 WHERE id = ?1", params![m.id])?;
    }
    Ok(list)
}

fn delivering() -> &'static Mutex<std::collections::HashSet<String>> {
    static DELIVERING: OnceLock<Mutex<std::collections::HashSet<String>>> = OnceLock::new();
    DELIVERING.get_or_init(Default::default)
}

async fn until_idle<R: tauri::Runtime>(app: &AppHandle<R>, data: &UserData, session: &str) -> bool {
    let started = Instant::now();
    loop {
        if app.try_state::<AppState>().and_then(|s| s.runtime(&data.profile_id)).is_none() {
            return false;
        }
        let busy = app.try_state::<AppState>().map(|s| s.chat.is_running(session)).unwrap_or(false);
        if !busy || started.elapsed() > Duration::from_secs(crate::rules::LOCAL.busy_wait_seconds as u64) {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(crate::rules::LOCAL.busy_poll_ms as u64)).await;
    }
}

fn by_origin<T>(items: Vec<T>, quiet: impl Fn(&T) -> bool) -> Vec<Vec<T>> {
    let mut groups: Vec<(bool, Vec<T>)> = Vec::new();
    for item in items {
        let side = quiet(&item);
        match groups.iter_mut().find(|(q, _)| *q == side) {
            Some((_, group)) => group.push(item),
            None => groups.push((side, vec![item])),
        }
    }
    groups.into_iter().map(|(_, group)| group).collect()
}

async fn report_back<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, session: &str, text: String, origin: Value, chain: Option<String>, via: crate::chat::Via) {
    let Some(state) = app.try_state::<AppState>() else { return };
    if let Some(wry) = crate::alerts::wry(app) {
        if crate::collective::incoming::wake(wry, data, session, text.clone(), Vec::new(), origin.clone(), chain).await.is_some() {
            return;
        }
    }
    for _ in 0..crate::rules::LOCAL.helper_send_retries {
        if state.runtime(&data.profile_id).is_none() {
            return;
        }
        match crate::commands::chat::send_via(app, &state, Arc::clone(data), session.to_string(), text.clone(), Vec::new(), None, Some(origin.clone()), via.clone()).await {
            Ok(_) => return,
            Err(_) => tokio::time::sleep(Duration::from_secs(crate::rules::LOCAL.helper_retry_seconds as u64)).await,
        }
    }
}

async fn deliver_messages<R: tauri::Runtime>(app: AppHandle<R>, data: Arc<UserData>, session: String) {
    if !lock(delivering()).insert(session.clone()) {
        return;
    }
    if !until_idle(&app, &data, &session).await {
        lock(delivering()).remove(&session);
        return;
    }
    let taken = data.conn().ok().and_then(|c| take_session_messages(&c, &session).ok()).unwrap_or_default();
    lock(delivering()).remove(&session);
    let groups = by_origin(taken, |m| quiet_helper(&data, &m.run_id, m.index));
    for (n, taken) in groups.into_iter().enumerate() {
        if n > 0 && !until_idle(&app, &data, &session).await {
            return;
        }
        let Some(first) = taken.first() else { continue };
        let body = taken.iter().map(|m| format!("### {}\n{}", m.title, m.text)).collect::<Vec<_>>().join("\n\n");
        let text = crate::t!("ai.agent.helper_messages", messages = body);
        let mut titles: Vec<String> = taken.iter().map(|m| m.title.clone()).collect();
        titles.dedup();
        let origin = json!({ "kind": "helpers", "runId": first.run_id, "titles": titles, "messages": true });
        let chain = data.conn().ok().and_then(|c| chain_of_run(&c, &first.run_id));
        let via = via_of_helper(&data, &first.run_id, first.index);
        report_back(&app, &data, &session, text, origin, chain, via).await;
    }
}

fn quiet_helper(data: &UserData, run_id: &str, index: usize) -> bool {
    let source: Option<String> = data.conn().ok().and_then(|c| c.query_row("SELECT origin_source FROM agent_helper_runs WHERE run_id = ?1 AND idx = ?2", params![run_id, index as i64], |r| r.get(0)).ok()).flatten();
    source.as_deref() == Some(crate::tools::hook::MCP_SOURCE)
}

fn via_of_helper(data: &UserData, run_id: &str, index: usize) -> crate::chat::Via {
    if quiet_helper(data, run_id, index) {
        crate::chat::Via::Mcp { lease: None }
    } else {
        crate::chat::Via::App
    }
}

async fn to_parent<R: tauri::Runtime>(ctx: &super::tools::Ctx<'_, R>, args: &Value) -> CallToolResult {
    let Caller::Agent(_, lane) = ctx.caller else { return fail("Only a helper can message the agent that started it.") };
    let Some(helper) = lock(live()).get(lane).cloned() else { return fail("Only a helper can message the agent that started it.") };
    let text: String = args.get("message").and_then(Value::as_str).unwrap_or("").trim().chars().take(MAX_PARENT_MESSAGE).collect();
    if text.is_empty() {
        return fail("message is required.");
    }
    let message = ParentMessage { id: crate::chat::store::new_id(), run_id: helper.run_id.clone(), index: helper.index, title: helper.title.clone(), session_id: helper.session.clone(), text, created_at: crate::commands::now_ms() };
    let parent = {
        let Ok(conn) = ctx.data.conn() else { return fail("The message can't be saved right now.") };
        if conn.execute("INSERT INTO agent_helper_messages (id, run_id, idx, session_id, text, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", params![message.id, message.run_id, message.index as i64, message.session_id, message.text, message.created_at]).is_err() {
            return fail("The message can't be saved right now.");
        }
        conn.query_row("SELECT COALESCE(parent, 'chat') FROM agent_helper_runs WHERE run_id = ?1 AND idx = ?2", params![message.run_id, message.index as i64], |r| r.get::<_, String>(0)).unwrap_or_else(|_| "chat".into())
    };
    if let Some(app) = ctx.app {
        crate::alerts::emit_shown(app, &ctx.data.profile_id, PARENT_EVENT, &message);
        if parent == "chat" {
            let (app, data, session) = (app.clone(), Arc::clone(ctx.data), message.session_id.clone());
            tauri::async_runtime::spawn(async move { deliver_messages(app, data, session).await });
        }
    }
    CallToolResult::success(vec![Content::text(json!({ "sent": true, "note": "The agent that started you gets this in its turn. Your report at the end is separate." }).to_string())])
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HelperView {
    pub run_id: String,
    pub index: usize,
    pub session_id: String,
    pub title: String,
    pub prompt: String,
    pub status: String,
    pub steps: usize,
    pub tool: Option<String>,
    pub report: Option<String>,
    pub started_at: i64,
    pub finished_at: Option<i64>,
}

impl HelperView {
    pub fn told(&self) -> Option<String> {
        match self.report.as_deref() {
            Some(report) if self.status == "error" => Some(crate::t!("core.subagents.failed", error = crate::i18n::for_clone(report))),
            other => other.map(str::to_string),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Transcript {
    pub helper: HelperView,
    pub blocks: Value,
}

const COLUMNS: &str = "run_id, idx, session_id, title, prompt, status, steps, tool, report, started_at, finished_at";

fn map(r: &rusqlite::Row<'_>) -> rusqlite::Result<HelperView> {
    Ok(HelperView {
        run_id: r.get(0)?,
        index: r.get::<_, i64>(1)? as usize,
        session_id: r.get(2)?,
        title: r.get(3)?,
        prompt: r.get(4)?,
        status: r.get(5)?,
        steps: r.get::<_, i64>(6)? as usize,
        tool: r.get(7)?,
        report: r.get(8)?,
        started_at: r.get(9)?,
        finished_at: r.get(10)?,
    })
}

pub fn of_run(conn: &Connection, run_id: &str) -> AppResult<Vec<HelperView>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM agent_helper_runs WHERE run_id = ?1 ORDER BY idx"))?;
    let rows = stmt.query_map(params![run_id], map)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn of_session(conn: &Connection, session: &str) -> AppResult<Vec<HelperView>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM agent_helper_runs WHERE session_id = ?1 ORDER BY started_at DESC, idx"))?;
    let rows = stmt.query_map(params![session], map)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn transcript(conn: &Connection, run_id: &str, index: usize) -> AppResult<Option<Transcript>> {
    let row = conn
        .query_row(&format!("SELECT {COLUMNS}, blocks FROM agent_helper_runs WHERE run_id = ?1 AND idx = ?2"), params![run_id, index as i64], |r| {
            let raw: String = r.get(11)?;
            Ok((map(r)?, raw))
        })
        .optional()?;
    Ok(row.map(|(helper, raw)| Transcript { helper, blocks: Value::Array(crate::lenient::values(&raw)) }))
}

fn take_delivery(conn: &Connection, run_id: &str) -> AppResult<Vec<usize>> {
    let mut stmt = conn.prepare("SELECT idx FROM agent_helper_runs WHERE run_id = ?1 AND delivered = 0")?;
    let claimed: Vec<usize> = stmt.query_map(params![run_id], |r| r.get::<_, i64>(0))?.collect::<Result<Vec<_>, _>>()?.into_iter().map(|i| i as usize).collect();
    conn.execute("UPDATE agent_helper_runs SET delivered = 1 WHERE run_id = ?1 AND delivered = 0", params![run_id])?;
    Ok(claimed)
}

struct Live {
    profile: String,
    title: String,
    session: String,
    run_id: String,
    index: usize,
    stopped: CancellationToken,
    attempt: Mutex<CancellationToken>,
    steer: Mutex<Vec<(String, bool)>>,
}

fn live() -> &'static Mutex<HashMap<String, Arc<Live>>> {
    static LIVE: OnceLock<Mutex<HashMap<String, Arc<Live>>>> = OnceLock::new();
    LIVE.get_or_init(Default::default)
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn lane_of(run_id: &str, index: usize) -> String {
    format!("{}-{index}", &run_id[..8.min(run_id.len())])
}

pub fn title_of(lane: &str) -> Option<String> {
    lock(live()).get(lane).map(|l| l.title.clone())
}

fn retire(lane: &str, helper: &Arc<Live>) {
    let mut all = lock(live());
    if all.get(lane).is_some_and(|l| Arc::ptr_eq(l, helper)) {
        all.remove(lane);
    }
}

#[cfg(test)]
pub(crate) mod finish_window {
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex, OnceLock};

    type Gate = (Arc<tokio::sync::Notify>, Arc<tokio::sync::Semaphore>, Arc<tokio::sync::Notify>);

    fn gates() -> &'static Mutex<HashMap<String, Gate>> {
        static GATES: OnceLock<Mutex<HashMap<String, Gate>>> = OnceLock::new();
        GATES.get_or_init(Default::default)
    }

    pub fn hold(session: &str) -> Gate {
        let gate = (Arc::new(tokio::sync::Notify::new()), Arc::new(tokio::sync::Semaphore::new(0)), Arc::new(tokio::sync::Notify::new()));
        super::lock(gates()).insert(session.to_string(), gate.clone());
        gate
    }

    pub(super) async fn wait(session: &str) -> Option<Arc<tokio::sync::Notify>> {
        let gate = super::lock(gates()).remove(session);
        let (reached, go, retired) = gate?;
        reached.notify_one();
        let _ = go.acquire().await.map(|p| p.forget());
        Some(retired)
    }
}

fn find(run_id: &str, index: Option<usize>) -> Vec<Arc<Live>> {
    lock(live()).values().filter(|l| l.run_id == run_id && index.is_none_or(|i| l.index == i)).cloned().collect()
}

pub fn stop(run_id: &str, index: Option<usize>) -> usize {
    let found = find(run_id, index);
    for helper in &found {
        helper.stopped.cancel();
        lock(&helper.attempt).cancel();
    }
    found.len()
}

pub fn stop_session(session: &str) {
    for helper in lock(live()).values().filter(|l| l.session == session) {
        helper.stopped.cancel();
        lock(&helper.attempt).cancel();
    }
}

pub fn stop_profile(profile: &str) {
    for helper in lock(live()).values().filter(|l| l.profile == profile) {
        helper.stopped.cancel();
        lock(&helper.attempt).cancel();
    }
}

fn steer(run_id: &str, index: usize, text: &str, from_clone: bool) -> bool {
    let Some(helper) = find(run_id, Some(index)).into_iter().next() else { return false };
    if helper.stopped.is_cancelled() {
        return false;
    }
    lock(&helper.steer).push((text.to_string(), from_clone));
    lock(&helper.attempt).cancel();
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Sent {
    Running,
    Resumed,
}

#[allow(clippy::too_many_arguments)]
pub fn message<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, run_id: &str, index: usize, text: &str, from_clone: bool, report_back: bool, made: &crate::tools::hook::Origin) -> AppResult<Sent> {
    let text = text.trim().to_string();
    if text.is_empty() {
        return Err(crate::error::AppError::Validation(crate::t!("core.subagents.empty_message")));
    }
    if steer(run_id, index, &text, from_clone) {
        return Ok(Sent::Running);
    }
    let session = resume(app, data, run_id, index, &text, from_clone, made)?;
    if !report_back {
        return Ok(Sent::Resumed);
    }
    let (app, data, run) = (app.clone(), Arc::clone(data), run_id.to_string());
    tauri::async_runtime::spawn(async move {
        loop {
            if app.try_state::<AppState>().and_then(|s| s.runtime(&data.profile_id)).is_none() {
                return;
            }
            let running = data.conn().ok().and_then(|c| of_run(&c, &run).ok()).is_some_and(|v| v.iter().any(|h| h.status == "running"));
            if !running {
                break;
            }
            tokio::time::sleep(Duration::from_millis(crate::rules::LOCAL.busy_poll_ms as u64)).await;
        }
        deliver(app, data, session, run).await;
    });
    Ok(Sent::Resumed)
}

fn resume<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, run_id: &str, index: usize, text: &str, from_clone: bool, made: &crate::tools::hook::Origin) -> AppResult<String> {
    let not_found = || crate::error::AppError::Validation(crate::t!("core.subagents.not_found"));
    let (view, blocks, engine) = {
        let conn = data.conn()?;
        let row = conn
            .query_row(&format!("SELECT {COLUMNS}, blocks, engine FROM agent_helper_runs WHERE run_id = ?1 AND idx = ?2"), params![run_id, index as i64], |r| Ok((map(r)?, r.get::<_, String>(11)?, r.get::<_, Option<String>>(12)?)))
            .optional()?
            .ok_or_else(not_found)?;
        if row.0.status == "running" || find(run_id, Some(index)).iter().any(|l| !l.stopped.is_cancelled()) {
            return Err(crate::error::AppError::Validation(crate::t!("core.subagents.still_running")));
        }
        conn.execute("UPDATE agent_helper_runs SET status = 'running', delivered = 0, finished_at = NULL, tool = NULL, parent_job = ?3, key_id = COALESCE(?4, key_id), origin_metadata = COALESCE(?5, origin_metadata), origin_source = COALESCE(?6, origin_source) WHERE run_id = ?1 AND idx = ?2", params![run_id, index as i64, made.job, made.key, made.metadata_text(), made.source])?;
        row
    };
    let helper = Arc::new(Live { profile: data.profile_id.clone(), title: view.title.clone(), session: view.session_id.clone(), run_id: run_id.to_string(), index, stopped: CancellationToken::new(), attempt: Mutex::new(CancellationToken::new()), steer: Mutex::new(Vec::new()) });
    let lane = lane_of(run_id, index);
    lock(live()).insert(lane.clone(), Arc::clone(&helper));
    let mut steps = Steps { blocks: crate::lenient::values(&blocks), count: view.steps, tool: None, last_text: view.report.clone().unwrap_or_default() };
    steps.note(text, from_clone);
    let first = crate::t!("ai.agent.subagent", title = view.title, prompt = view.prompt);
    let history = vec![("user".to_string(), first), ("assistant".to_string(), view.report.clone().unwrap_or_default())];
    let key = if from_clone { "ai.agent.followup_clone" } else { "ai.agent.followup" };
    let input = TurnInput { text: crate::i18n::tf(key, &[("text", &text as &dyn std::fmt::Display)]), images: Vec::new(), history: None };
    save(data, &helper, "running", &steps, None, None);
    emit(app, data, &helper);
    let start = Start { input, parent: engine, history, steps };
    let (app, data, session) = (app.clone(), Arc::clone(data), view.session_id.clone());
    tokio::spawn(async move {
        kept_run(app, data, Arc::clone(&helper), start).await;
        retire(&lane, &helper);
    });
    Ok(session)
}

fn short_name(name: &str) -> String {
    name.rsplit("__").next().unwrap_or(name).to_string()
}

#[derive(Default)]
struct Steps {
    blocks: Vec<Value>,
    count: usize,
    tool: Option<String>,
    last_text: String,
}

impl Steps {
    fn apply(&mut self, event: TurnEvent) {
        match event {
            TurnEvent::ToolUse { id, name, input } => {
                self.count += 1;
                let short = short_name(&name);
                self.tool = Some(short.clone());
                self.blocks.push(json!({ "type": "tool", "id": id, "name": short, "input": input, "status": "running" }));
            }
            TurnEvent::ToolResult { id, text, is_error } => {
                if let Some(block) = self.blocks.iter_mut().rev().find(|b| b["id"] == json!(id)) {
                    block["status"] = json!(if is_error { "error" } else { "done" });
                    block["result"] = json!(text);
                }
                self.tool = None;
            }
            TurnEvent::TextBlock(text) if !text.trim().is_empty() => {
                self.last_text = text.clone();
                self.blocks.push(json!({ "type": "text", "text": text }));
            }
            _ => {}
        }
    }

    fn note(&mut self, text: &str, from_clone: bool) {
        self.blocks.push(json!({ "type": "steer", "text": text, "from": if from_clone { "clone" } else { "person" } }));
    }
}

async fn kept_run<R: tauri::Runtime>(app: AppHandle<R>, data: Arc<UserData>, helper: Arc<Live>, start: Start) -> Outcome {
    let ran = crate::kept::step("helper", &data.profile_id, run_one(app.clone(), Arc::clone(&data), Arc::clone(&helper), start)).await;
    ran.unwrap_or_else(|| {
        helper.stopped.cancel();
        if let Ok(conn) = data.conn() {
            let _ = conn.execute(
                "UPDATE agent_helper_runs SET status = 'error', report = ?3, finished_at = ?4 WHERE run_id = ?1 AND idx = ?2",
                params![helper.run_id, helper.index as i64, crate::kept::text(), crate::commands::now_ms()],
            );
        }
        emit(&app, &data, &helper);
        Outcome { ok: false, end: crate::chat::engine::End::Error }
    })
}

fn save(data: &UserData, helper: &Live, status: &str, steps: &Steps, report: Option<&str>, finished: Option<i64>) {
    let saved = data.conn().and_then(|conn| {
        Ok(conn.execute(
            "UPDATE agent_helper_runs SET status = ?3, steps = ?4, tool = ?5, blocks = ?6, report = ?7, finished_at = ?8 WHERE run_id = ?1 AND idx = ?2",
            params![helper.run_id, helper.index as i64, status, steps.count as i64, steps.tool, Value::Array(steps.blocks.clone()).to_string(), report, finished],
        )?)
    });
    crate::noted::kept("helper_save", saved);
}

fn emit<R: tauri::Runtime>(app: &AppHandle<R>, data: &UserData, helper: &Live) {
    let view = data.conn().ok().and_then(|c| c.query_row(&format!("SELECT {COLUMNS} FROM agent_helper_runs WHERE run_id = ?1 AND idx = ?2"), params![helper.run_id, helper.index as i64], map).ok());
    if let Some(view) = view {
        crate::alerts::emit_shown(app, &data.profile_id, PROGRESS_EVENT, view);
    }
}

struct Outcome {
    ok: bool,
    end: crate::chat::engine::End,
}

struct Start {
    input: TurnInput,
    parent: Option<String>,
    history: Vec<(String, String)>,
    steps: Steps,
}

fn remember_engine(data: &UserData, helper: &Live, session: Option<&str>) {
    if let (Some(session), Ok(conn)) = (session, data.conn()) {
        let _ = conn.execute("UPDATE agent_helper_runs SET engine = ?3 WHERE run_id = ?1 AND idx = ?2", params![helper.run_id, helper.index as i64, session]);
    }
}

fn steering_text(items: &[(String, bool)]) -> String {
    items.iter().map(|(text, from_clone)| crate::i18n::tf(if *from_clone { "ai.agent.steer_clone" } else { "ai.agent.steer" }, &[("text", text as &dyn std::fmt::Display)])).collect::<Vec<_>>().join("\n\n")
}

fn origin_of_run(conn: &Connection, run_id: &str, index: usize) -> crate::tools::hook::Origin {
    conn.query_row("SELECT key_id, origin_source, parent_job, origin_metadata FROM agent_helper_runs WHERE run_id = ?1 AND idx = ?2", params![run_id, index as i64], |r| Ok(crate::tools::hook::Origin::read(r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).unwrap_or_default()
}

async fn run_one<R: tauri::Runtime>(app: AppHandle<R>, data: Arc<UserData>, helper: Arc<Live>, start: Start) -> Outcome {
    let lane = lane_of(&helper.run_id, helper.index);
    let scope = crate::tools::running::agent_scope(&helper.session, &lane);
    let run = crate::tools::running::Run::new(&data.profile_id, scope.clone(), helper.stopped.clone());
    let made = data.conn().map(|c| origin_of_run(&c, &helper.run_id, helper.index)).unwrap_or_default();
    let parent_id = made.job.clone();
    let owner = crate::tools::hook::owner_of(&data, made.key.as_deref(), Some(&helper.session));
    let described = json!({ "run_id": helper.run_id, "index": helper.index, "title": helper.title, "parent_job_id": parent_id });
    let quiet = made.source.as_deref() == Some(crate::tools::hook::MCP_SOURCE);
    if quiet {
        crate::tools::running::set_quiet(&scope);
    }
    let begin = crate::tools::hook::Begin { scope, source: "helper", key: made.key.as_deref(), conversation: Some(&helper.session), metadata: made.metadata.clone(), trigger: None, helper: Some(described), owner: Some(owner), run: Some(&helper.run_id) };
    let (note, job) = if quiet { (None, None) } else { crate::tools::hook::begin(&data, begin).await };
    let outcome = Box::pin(run_inner(app, Arc::clone(&data), Arc::clone(&helper), start, note)).await;
    drop(run);
    if let Some(job) = job {
        let report: String = data.conn().ok().and_then(|c| c.query_row("SELECT COALESCE(report, '') FROM agent_helper_runs WHERE run_id = ?1 AND idx = ?2", params![helper.run_id, helper.index as i64], |r| r.get(0)).ok()).unwrap_or_default();
        let error = (outcome.end != crate::chat::engine::End::Completed).then(|| report.clone()).filter(|r| !r.is_empty());
        job.finish(&report, outcome.end, error).await;
    }
    outcome
}

async fn run_inner<R: tauri::Runtime>(app: AppHandle<R>, data: Arc<UserData>, helper: Arc<Live>, start: Start, hook_note: Option<String>) -> Outcome {
    let state = app.state::<AppState>();
    let lane = lane_of(&helper.run_id, helper.index);
    let Start { input: first, parent: resumed_from, history: earlier, mut steps } = start;
    let finish = |steps: &Steps, ok: bool, report: String, status: &str, end: crate::chat::engine::End| {
        save(&data, &helper, status, steps, Some(&report), Some(crate::commands::now_ms()));
        emit(&app, &data, &helper);
        Outcome { ok, end }
    };
    let caller = Caller::Agent(helper.session.clone(), lane.clone());
    let prepared = async {
        let settings = crate::chat::load_settings(&data)?;
        let persona = crate::commands::common::persona_of(&state, &data.profile_id)?;
        let backend = crate::commands::chat::backend_for(&state, &data, &settings, caller.clone()).await?;
        let viewer = caller.viewer(&*data.conn()?)?;
        let prompt_text = crate::specters::render_prompt(&state, &data, &persona, &settings, true, &viewer).await?;
        crate::error::AppResult::Ok((settings, backend, prompt_text))
    }
    .await;
    let (settings, backend, prompt_text) = match prepared {
        Ok(v) => v,
        Err(e) => return finish(&steps, false, e.to_string(), "error", crate::chat::engine::End::Error),
    };
    let dir = crate::chat::chat_dir(&data);
    let workdir = crate::chat::turn_dir(&data);
    let prompt_path = dir.join(format!("system-agent-{}-{}.md", helper.run_id, helper.index));
    let api = matches!(backend, crate::chat::Backend::Api { .. });
    let mut input = first;
    let mut history: Vec<(String, String)> = earlier;
    let mut parent: Option<String> = if api { None } else { resumed_from };
    if !api && parent.is_none() && !history.is_empty() {
        input.history = crate::chat::engine::render_history(&history);
    }
    let outcome = loop {
        let attempt = helper.stopped.child_token();
        *lock(&helper.attempt) = attempt.clone();
        if helper.stopped.is_cancelled() {
            break None;
        }
        let reminder = match &hook_note {
            Some(note) => format!("{}\n\n{note}", crate::chat::turn_reminder()),
            None => crate::chat::turn_reminder(),
        };
        let rc = RunContext { settings: &settings, prompt: &prompt_text, prompt_path: &prompt_path, workdir: &workdir, token: attempt, max_turns: settings.max_turns, reminder, observe: Some((data.profile_id.clone(), crate::tools::running::agent_scope(&helper.session, &lane))), busy: Some(helper.session.clone()) };
        let mut last_emit = Instant::now() - Duration::from_millis(crate::rules::LOCAL.progress_every_ms as u64);
        let asked = input.text.clone();
        let mut on_event = |event: TurnEvent| {
            steps.apply(event);
            if last_emit.elapsed() >= Duration::from_millis(crate::rules::LOCAL.progress_every_ms as u64) {
                last_emit = Instant::now();
                save(&data, &helper, "running", &steps, None, None);
                emit(&app, &data, &helper);
            }
        };
        let outcome = crate::chat::run_backend(&backend, &rc, parent.clone(), input.clone(), if api { history.clone() } else { Vec::new() }, &mut on_event).await;
        crate::collective::incoming::count_usage(&data, &helper.session, outcome.usage.as_ref());
        if !api {
            remember_engine(&data, &helper, outcome.session.as_deref());
        }
        let steering: Vec<(String, bool)> = std::mem::take(&mut *lock(&helper.steer));
        if helper.stopped.is_cancelled() || steering.is_empty() {
            if api && outcome.ok {
                history.push(("user".into(), asked));
                if !steps.last_text.is_empty() {
                    history.push(("assistant".into(), steps.last_text.clone()));
                }
            }
            break Some(outcome);
        }
        for (text, from_clone) in &steering {
            steps.note(text, *from_clone);
        }
        let joined = steering_text(&steering);
        save(&data, &helper, "running", &steps, None, None);
        emit(&app, &data, &helper);
        if api || outcome.session.is_none() {
            history.push(("user".into(), asked));
            if !steps.last_text.is_empty() {
                history.push(("assistant".into(), steps.last_text.clone()));
            }
            parent = None;
        } else {
            parent = outcome.session.clone();
        }
        input = TurnInput { text: joined, images: Vec::new(), history: if parent.is_none() && !api { crate::chat::engine::render_history(&history) } else { None } };
    };
    let _ = std::fs::remove_file(&prompt_path);
    if let Ok(hub) = state.tools_for(&data.profile_id) {
        hub.end_lane(&helper.session, &lane);
    }
    let Some(outcome) = outcome.filter(|_| !helper.stopped.is_cancelled()) else {
        return finish(&steps, false, crate::t!("core.subagents.stopped"), "stopped", crate::chat::engine::End::Stopped);
    };
    let report = steps.last_text.trim().to_string();
    if outcome.ok && !report.is_empty() {
        return finish(&steps, true, report, "done", crate::chat::engine::End::Completed);
    }
    let report = outcome.error.clone().filter(|e| !e.is_empty()).unwrap_or_else(|| if outcome.stopped { crate::t!("core.subagents.stopped") } else { crate::t!("core.subagents.no_report") });
    let end = if outcome.ok { crate::chat::engine::End::Error } else { outcome.end };
    finish(&steps, false, report, "error", end)
}

fn reports_json(views: &[HelperView]) -> Value {
    json!(views.iter().map(|h| json!({ "index": h.index, "title": h.title, "status": h.status, "ok": h.status == "done", "report": h.told(), "steps": h.steps })).collect::<Vec<_>>())
}

async fn deliver<R: tauri::Runtime>(app: AppHandle<R>, data: Arc<UserData>, session: String, run_id: String) {
    if !until_idle(&app, &data, &session).await {
        return;
    }
    let views = {
        let Ok(conn) = data.conn() else { return };
        let views = of_run(&conn, &run_id).unwrap_or_default();
        let claimed = take_delivery(&conn, &run_id).unwrap_or_default();
        views.into_iter().filter(|h| claimed.contains(&h.index)).collect::<Vec<_>>()
    };
    if views.is_empty() {
        return;
    }
    let Some(state) = app.try_state::<AppState>() else { return };
    if crate::alerts::unfocused(&app) {
        let name = crate::commands::common::persona_of(&state, &data.profile_id).map(|p| p.name).unwrap_or_default();
        crate::alerts::send(&app, &data.profile_id, crate::alerts::Kind::Helpers, &name, &crate::t!("core.subagents.finished", count = views.len()));
    }
    let chain = data.conn().ok().and_then(|c| chain_of_run(&c, &run_id));
    let groups = by_origin(views, |h| quiet_helper(&data, &run_id, h.index));
    for (n, views) in groups.into_iter().enumerate() {
        if n > 0 && !until_idle(&app, &data, &session).await {
            return;
        }
        let Some(first) = views.first() else { continue };
        let titles: Vec<String> = views.iter().map(|h| h.title.clone()).collect();
        let body = views
            .iter()
            .map(|h| format!("### {} ({})\n{}", h.title, h.status, h.told().unwrap_or_default()))
            .collect::<Vec<_>>()
            .join("\n\n");
        let text = crate::t!("ai.agent.helpers_done", reports = body);
        let origin = json!({ "kind": "helpers", "runId": run_id, "titles": titles });
        let via = via_of_helper(&data, &run_id, first.index);
        report_back(&app, &data, &session, text, origin, chain.clone(), via).await;
    }
}

fn fail(m: impl Into<String>) -> CallToolResult {
    CallToolResult::error(vec![Content::text(m.into())])
}

pub fn chain_of_run(conn: &rusqlite::Connection, run_id: &str) -> Option<String> {
    conn.query_row("SELECT chain FROM agent_helper_runs WHERE run_id = ?1 AND chain IS NOT NULL LIMIT 1", params![run_id], |r| r.get(0)).ok()
}

fn start<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, session: &str, tasks: Vec<(String, String)>, parent: &str, made: &crate::tools::hook::Origin) -> AppResult<(String, Vec<tokio::task::JoinHandle<Outcome>>)> {
    let run_id = crate::chat::store::new_id();
    let now = crate::commands::now_ms();
    {
        let conn = data.conn()?;
        let chain = crate::collective::threads::thread_of_session(&conn, session)?.filter(|t| t.direction == "in").and_then(|_| crate::collective::threads::chain_of_session(&conn, session).ok().flatten());
        for (index, (title, prompt)) in tasks.iter().enumerate() {
            conn.execute(
                "INSERT INTO agent_helper_runs (run_id, idx, session_id, title, prompt, status, started_at, chain, parent, key_id, origin_source, parent_job, origin_metadata) VALUES (?1, ?2, ?3, ?4, ?5, 'running', ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![run_id, index as i64, session, title, prompt, now, chain, parent, made.key, made.source, made.job, made.metadata_text()],
            )?;
        }
    }
    let mut handles = Vec::new();
    for (index, (title, prompt)) in tasks.into_iter().enumerate() {
        let helper = Arc::new(Live { profile: data.profile_id.clone(), title, session: session.to_string(), run_id: run_id.clone(), index, stopped: CancellationToken::new(), attempt: Mutex::new(CancellationToken::new()), steer: Mutex::new(Vec::new()) });
        let lane = lane_of(&run_id, index);
        lock(live()).insert(lane.clone(), Arc::clone(&helper));
        emit(app, data, &helper);
        let (app, data) = (app.clone(), Arc::clone(data));
        let start = Start { input: TurnInput { text: crate::t!("ai.agent.subagent", title = helper.title, prompt = prompt), images: Vec::new(), history: None }, parent: None, history: Vec::new(), steps: Steps::default() };
        handles.push(tokio::spawn(async move {
            let outcome = kept_run(app, data, Arc::clone(&helper), start).await;
            #[cfg(test)]
            let retired = finish_window::wait(&helper.session).await;
            retire(&lane, &helper);
            #[cfg(test)]
            if let Some(retired) = retired {
                retired.notify_one();
            }
            outcome
        }));
    }
    Ok((run_id, handles))
}

async fn wait_for(data: &UserData, run_id: &str, timeout: Duration, cancel: &CancellationToken) -> Vec<HelperView> {
    let deadline = Instant::now() + timeout;
    loop {
        let views = data.conn().ok().and_then(|c| of_run(&c, run_id).ok()).unwrap_or_default();
        let told = data.conn().ok().and_then(|c| messages_of_run(&c, run_id, false).ok()).is_some_and(|m| !m.is_empty());
        if told || views.iter().all(|h| h.status != "running") || Instant::now() >= deadline || cancel.is_cancelled() {
            return views;
        }
        tokio::time::sleep(Duration::from_millis(crate::rules::LOCAL.helper_wait_poll_ms as u64)).await;
    }
}

pub async fn call<R: tauri::Runtime>(ctx: &super::tools::Ctx<'_, R>, name: &str, args: &Value) -> CallToolResult {
    if name == PARENT {
        return to_parent(ctx, args).await;
    }
    let (Some(app), Some(work)) = (ctx.app, ctx.caller.work_session()) else { return fail("Helpers need a conversation in BlackShard.") };
    let session = &work;
    let in_app = matches!(ctx.caller, Caller::Chat(_));
    let cancel = crate::tools::running::token_for(ctx.caller);
    let owned = |run_id: &str| ctx.data.conn().ok().and_then(|c| of_run(&c, run_id).ok()).filter(|v| v.first().is_some_and(|h| &h.session_id == session));
    match name {
        WAIT => {
            let run_id = args.get("run_id").and_then(Value::as_str).unwrap_or("").trim().to_string();
            if owned(&run_id).is_none() {
                return fail(format!("No helpers with run_id {run_id} in this conversation."));
            }
            let timeout = Duration::from_secs(args.get("timeout").and_then(Value::as_u64).unwrap_or(MAX_WAIT).clamp(1, MAX_WAIT));
            let views = wait_for(ctx.data, &run_id, timeout, &cancel).await;
            let done = views.iter().all(|h| h.status != "running");
            if done {
                if let Ok(conn) = ctx.data.conn() {
                    crate::noted::kept("helper_delivery", take_delivery(&conn, &run_id));
                }
            }
            let told = ctx.data.conn().ok().and_then(|c| messages_of_run(&c, &run_id, true).ok()).unwrap_or_default();
            let messages: Vec<Value> = told.iter().map(|m| json!({ "index": m.index, "title": m.title, "message": m.text, "at": crate::chat::iso_time(m.created_at) })).collect();
            let body = json!({ "run_id": run_id, "done": done, "reports": reports_json(&views), "messages": messages }).to_string();
            CallToolResult::success(vec![Content::text(body)])
        }
        MESSAGE => {
            let run_id = args.get("run_id").and_then(Value::as_str).unwrap_or("").trim().to_string();
            let Some(views) = owned(&run_id) else { return fail(format!("No helpers with run_id {run_id} in this conversation.")) };
            let Some(index) = args.get("index").and_then(Value::as_u64).map(|i| i as usize).filter(|i| views.iter().any(|h| h.index == *i)) else {
                return fail(format!("index is one of the helpers of this run, from 0 to {}.", views.len().saturating_sub(1)));
            };
            let text = args.get("message").and_then(Value::as_str).unwrap_or("");
            let made = crate::tools::hook::origin(ctx.data, ctx.caller);
            match message(app, ctx.data, &run_id, index, text, true, in_app, &made) {
                Ok(Sent::Running) => CallToolResult::success(vec![Content::text(json!({ "run_id": run_id, "index": index, "sent": "running", "note": "The helper got your message while working and carries on with it in mind." }).to_string())]),
                Ok(Sent::Resumed) => CallToolResult::success(vec![Content::text(json!({ "run_id": run_id, "index": index, "sent": "resumed", "note": if in_app { "The helper picked up again from where it left off. Its new report will arrive in this conversation when it finishes; call agent_wait if you need it before you answer." } else { "The helper picked up again from where it left off. Get its new report with agent_wait or agent_status." } }).to_string())]),
                Err(e) => fail(e.to_string()),
            }
        }
        LIST => {
            let wanted = args.get("status").and_then(Value::as_str).unwrap_or("all");
            let limit = args.get("limit").and_then(Value::as_u64).unwrap_or(20).clamp(1, 50) as usize;
            let skip = crate::tools::pages::offset(args);
            let views = ctx.data.conn().ok().and_then(|c| of_session(&c, session).ok()).unwrap_or_default();
            let wanted_views: Vec<_> = views
                .into_iter()
                .filter(|h| match wanted {
                    "running" => h.status == "running",
                    "finished" => h.status != "running",
                    _ => true,
                })
                .collect();
            let (page, next) = crate::tools::pages::slice(wanted_views, skip, limit);
            let helpers: Vec<Value> = page
                .into_iter()
                .map(|h| {
                    let told = h.told().unwrap_or_default();
                    let full = told.trim();
                    let mut preview: String = full.chars().take(300).collect();
                    if preview.len() < full.len() {
                        preview.push('…');
                    }
                    json!({ "run_id": h.run_id, "index": h.index, "title": h.title, "status": h.status, "steps": h.steps, "doing": h.tool, "started": crate::chat::iso_time(h.started_at), "finished": h.finished_at.map(crate::chat::iso_time), "report_start": (!preview.is_empty()).then_some(preview) })
                })
                .collect();
            let note = if helpers.is_empty() { "You haven't started any helpers in this conversation." } else { "Use agent_status for one run's details and full reports, agent_message to talk to a helper." };
            CallToolResult::success(vec![Content::text(json!({ "count": helpers.len(), "helpers": helpers, "next_offset": next, "note": note }).to_string())])
        }
        STATUS => {
            let run_id = args.get("run_id").and_then(Value::as_str).unwrap_or("").trim().to_string();
            let Some(views) = owned(&run_id) else { return fail(format!("No helpers with run_id {run_id} in this conversation.")) };
            let index = args.get("index").and_then(Value::as_u64).map(|i| i as usize);
            let now = crate::commands::now_ms();
            let details: Vec<Value> = views
                .iter()
                .filter(|h| index.is_none_or(|i| h.index == i))
                .map(|h| {
                    let blocks = ctx.data.conn().ok().and_then(|c| transcript(&c, &h.run_id, h.index).ok().flatten()).map(|t| t.blocks).unwrap_or_else(|| json!([]));
                    let list = blocks.as_array().cloned().unwrap_or_default();
                    let actions: Vec<Value> = list.iter().filter(|b| b["type"] == "tool").map(|b| json!({ "tool": b["name"], "status": b["status"], "input": b["input"] })).collect();
                    let latest = list.iter().rev().find(|b| b["type"] == "text").and_then(|b| b["text"].as_str()).map(|t| t.trim().to_string());
                    let finished = h.status != "running";
                    json!({
                        "index": h.index, "title": h.title, "status": h.status, "steps": h.steps, "doing": h.tool,
                        "seconds": (h.finished_at.unwrap_or(now) - h.started_at) / 1000,
                        "actions": actions,
                        "latest_text": if finished { None } else { latest },
                        "report": if finished { h.told() } else { None },
                    })
                })
                .collect();
            if details.is_empty() {
                return fail(format!("index is one of the helpers of this run, from 0 to {}.", views.len().saturating_sub(1)));
            }
            let told = ctx.data.conn().ok().and_then(|c| messages_of_run(&c, &run_id, true).ok()).unwrap_or_default();
            let messages: Vec<Value> = told.iter().map(|m| json!({ "index": m.index, "title": m.title, "message": m.text, "at": crate::chat::iso_time(m.created_at) })).collect();
            CallToolResult::success(vec![Content::text(json!({ "run_id": run_id, "helpers": details, "messages": messages }).to_string())])
        }
        STOP => {
            let run_id = args.get("run_id").and_then(Value::as_str).unwrap_or("").trim().to_string();
            if owned(&run_id).is_none() {
                return fail(format!("No helpers with run_id {run_id} in this conversation."));
            }
            let index = args.get("index").and_then(Value::as_u64).map(|i| i as usize);
            let stopped = stop(&run_id, index);
            CallToolResult::success(vec![Content::text(json!({ "run_id": run_id, "stopped": stopped }).to_string())])
        }
        _ => {
            let tasks: Vec<(String, String)> = args
                .get("tasks")
                .and_then(Value::as_array)
                .map(|list| {
                    list.iter()
                        .filter_map(|t| {
                            let title = t.get("title").and_then(Value::as_str)?.trim();
                            let prompt = t.get("prompt").and_then(Value::as_str)?.trim();
                            (!title.is_empty() && !prompt.is_empty()).then(|| (title.chars().take(120).collect(), prompt.to_string()))
                        })
                        .collect()
                })
                .unwrap_or_default();
            if tasks.is_empty() {
                return fail("tasks is required: one or more parts, each with a title and a prompt.");
            }
            if tasks.len() > MAX_HELPERS {
                return fail(format!("At most {MAX_HELPERS} helpers run at once; merge parts or run them in rounds."));
            }
            let background = args.get("background").and_then(Value::as_bool).unwrap_or(true);
            let titles: Vec<String> = tasks.iter().map(|(t, _)| t.clone()).collect();
            let parent = match ctx.caller {
                Caller::Api(_) => "api",
                Caller::Mcp(_) => "mcp",
                _ => "chat",
            };
            let made = crate::tools::hook::origin(ctx.data, ctx.caller);
            let (run_id, handles) = match start(app, ctx.data, session, tasks, parent, &made) {
                Ok(v) => v,
                Err(e) => return fail(e.to_string()),
            };
            if background && !in_app {
                let helpers: Vec<Value> = titles.iter().enumerate().map(|(i, t)| json!({ "index": i, "title": t })).collect();
                for handle in handles {
                    drop(handle);
                }
                return CallToolResult::success(vec![Content::text(
                    json!({ "run_id": run_id, "background": true, "helpers": helpers, "note": "The helpers are working in the background. Get their reports with agent_wait, see how far they are with agent_status, and steer one with agent_message." }).to_string(),
                )]);
            }
            if background {
                let (app, data, session, run) = (app.clone(), Arc::clone(ctx.data), session.clone(), run_id.clone());
                tauri::async_runtime::spawn(async move {
                    futures_util::future::join_all(handles).await;
                    deliver(app, data, session, run).await;
                });
                let helpers: Vec<Value> = titles.iter().enumerate().map(|(i, t)| json!({ "index": i, "title": t })).collect();
                return CallToolResult::success(vec![Content::text(
                    json!({ "run_id": run_id, "background": true, "helpers": helpers, "note": "The helpers are working in the background; their reports arrive in this conversation when they finish. agent_wait returns them in the current turn." }).to_string(),
                )]);
            }
            let outcomes = tokio::select! {
                all = futures_util::future::join_all(handles) => all,
                _ = cancel.cancelled() => {
                    stop(&run_id, None);
                    Vec::new()
                }
            };
            let views = ctx.data.conn().ok().and_then(|c| of_run(&c, &run_id).ok()).unwrap_or_default();
            if let Ok(conn) = ctx.data.conn() {
                crate::noted::kept("helper_delivery", take_delivery(&conn, &run_id));
            }
            let all_failed = outcomes.iter().all(|o| o.as_ref().map(|o| !o.ok).unwrap_or(true));
            let body = json!({ "run_id": run_id, "reports": reports_json(&views) }).to_string();
            if all_failed {
                CallToolResult::error(vec![Content::text(body)])
            } else {
                CallToolResult::success(vec![Content::text(body)])
            }
        }
    }
}

#[cfg(test)]
mod run_tests {
    mod integration {
        use super::super::*;

        #[tokio::test(flavor = "multi_thread")]
        async fn helpers_run_their_own_turns_and_keep_a_transcript() {
            let t = crate::testing::TestApp::new("helpers-run");
            let _model = crate::testing::MockModel::start(&t.profile, vec![], "Deniz mavidir.").await;
            let data = t.data();
            let session = crate::chat::store::create_session(&data.conn().unwrap(), "Ana", 1).unwrap().id;
            let (run_id, handles) = start(t.handle(), &data, &session, vec![("Deniz".into(), "Denizi anlat".into()), ("Dağ".into(), "Dağı anlat".into())], "chat", &Default::default()).unwrap();
            for handle in handles {
                assert!(handle.await.unwrap().ok);
            }
            let views = of_run(&data.conn().unwrap(), &run_id).unwrap();
            assert_eq!(views.len(), 2);
            assert!(views.iter().all(|v| v.status == "done"), "{:?}", views.iter().map(|v| v.status.clone()).collect::<Vec<_>>());
            assert!(views.iter().all(|v| v.report.as_deref().is_some_and(|r| r.contains("Deniz mavidir"))));
            assert_eq!(of_session(&data.conn().unwrap(), &session).unwrap().len(), 2);
            assert!(transcript(&data.conn().unwrap(), &run_id, 0).unwrap().is_some());
            assert_eq!(stop(&run_id, None), 0, "finished helpers have nothing to stop");
        }
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn steering_a_helper_records_the_message_and_restarts_only_the_current_attempt() {
        let mut steps = super::Steps::default();
        steps.apply(crate::chat::TurnEvent::ToolUse { id: "1".into(), name: "mcp__tools__web_search".into(), input: serde_json::json!({ "query": "x" }) });
        steps.apply(crate::chat::TurnEvent::ToolResult { id: "1".into(), text: "ok".into(), is_error: false });
        steps.apply(crate::chat::TurnEvent::TextBlock("Buldum.".into()));
        steps.note("Sadece 2026'ya bak", true);
        assert_eq!(steps.count, 1);
        assert_eq!(steps.blocks[0]["name"], "web_search");
        assert_eq!(steps.blocks[0]["status"], "done");
        assert_eq!((steps.blocks[2]["type"].as_str(), steps.blocks[2]["from"].as_str()), (Some("steer"), Some("clone")), "a note from the clone is told apart from one by the person");
        assert_eq!(steps.last_text, "Buldum.");
    }

    #[test]
    fn a_failed_helper_reaches_its_clone_as_a_fixed_fact_while_its_own_report_stays() {
        for lang in crate::i18n::Lang::ALL {
            crate::i18n::within(lang, || {
                let shown = crate::t!("core.chat.api.key_rejected", detail = "401");
                let view = |status: &str| super::HelperView { run_id: "r".into(), index: 0, session_id: "s".into(), title: "t".into(), prompt: "p".into(), status: status.into(), steps: 0, tool: None, report: Some(shown.clone()), started_at: 0, finished_at: Some(1) };
                let failed = view("error");
                assert_eq!(failed.told(), Some(crate::t!("core.subagents.failed", error = crate::t!("core.clone.chat.api.key_rejected", detail = "401"))));
                assert_eq!(failed.report.as_deref(), Some(shown.as_str()), "the person still sees the engine's own words");
                assert_eq!(view("done").told(), Some(shown.clone()), "a finished helper's report goes as it was written");
            });
        }
    }

    mod integration {
        #[test]
        fn a_resumed_helper_is_delivered_alone_and_earlier_reports_are_not_sent_twice() {
            let root = crate::testing::TempDir::new("helpers");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            let session = crate::chat::store::create_session(&conn, "x", 1).unwrap().id;
            for idx in 0..3 {
                conn.execute("INSERT INTO agent_helper_runs (run_id, idx, session_id, title, prompt, status, started_at) VALUES ('r', ?1, ?2, 't', 'p', 'done', 1)", rusqlite::params![idx, session]).unwrap();
            }
            assert_eq!(super::super::take_delivery(&conn, "r").unwrap(), vec![0, 1, 2]);
            assert!(super::super::take_delivery(&conn, "r").unwrap().is_empty(), "reports go out once");
            conn.execute("UPDATE agent_helper_runs SET delivered = 0 WHERE idx = 1", []).unwrap();
            assert_eq!(super::super::take_delivery(&conn, "r").unwrap(), vec![1], "only the helper that was picked up again reports");
            let text = super::super::steering_text(&[("<<one>>".into(), true), ("<<two>>".into(), false)]);
            assert!(text.find("<<one>>").zip(text.find("<<two>>")).is_some_and(|(a, b)| a < b), "every note reaches the helper, in order");
            drop(conn);
        }
    }
}
