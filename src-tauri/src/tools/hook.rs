use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock, Weak};

use rmcp::model::{CallToolResult, ContentBlock as Content};
use serde::Serialize;
use serde_json::{json, Value};

use super::remote::Remote;
use super::{registry, Hub, Inner};
use crate::agent::Caller;
use crate::user_data::UserData;

pub const JOB_STARTING: &str = "blackshard_job_starting";
pub const TOOL_STARTING: &str = "blackshard_tool_starting";
pub const APPROVAL: &str = "blackshard_approval";
pub const TOOL_FINISHED: &str = "blackshard_tool_finished";
pub const JOB_FINISHED: &str = "blackshard_job_finished";
pub const NAMES: [&str; 5] = [JOB_STARTING, TOOL_STARTING, APPROVAL, TOOL_FINISHED, JOB_FINISHED];
pub const NOTE_EVENT: &str = "tools://hook";
pub const META_JOB: &str = "blackshard/job";
pub const META_OWNER: &str = "blackshard/owner";
pub const META_HELPER: &str = "blackshard/helper";

#[derive(Debug, Clone, Serialize)]
pub struct Job {
    pub id: Option<String>,
    pub source: &'static str,
    pub owner: Value,
    pub conversation: Option<String>,
    pub metadata: Option<Value>,
    pub helper: Option<Value>,
}

impl Job {
    fn wire(&self) -> Value {
        json!({ "job_id": self.id, "source": self.source, "owner": self.owner, "conversation": self.conversation, "metadata": self.metadata, "helper": self.helper })
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub server: String,
    pub tool: String,
    pub call_id: String,
    pub outcome: &'static str,
    pub reason: Option<String>,
    pub session_id: Option<String>,
}

fn hubs() -> &'static Mutex<HashMap<String, Weak<Inner>>> {
    static HUBS: OnceLock<Mutex<HashMap<String, Weak<Inner>>>> = OnceLock::new();
    HUBS.get_or_init(Default::default)
}

fn jobs() -> &'static Mutex<HashMap<String, Arc<Job>>> {
    static JOBS: OnceLock<Mutex<HashMap<String, Arc<Job>>>> = OnceLock::new();
    JOBS.get_or_init(Default::default)
}

pub(super) fn register(profile: &str, hub: &Hub) {
    crate::state::lock(hubs()).insert(profile.to_string(), Arc::downgrade(&hub.0));
}

pub fn hub_of(profile: &str) -> Option<Hub> {
    crate::state::lock(hubs()).get(profile).and_then(Weak::upgrade).map(Hub)
}

pub fn is_hook(name: &str) -> bool {
    NAMES.contains(&name)
}

pub fn scope_of(caller: &Caller) -> Option<String> {
    match caller {
        Caller::Chat(session) => Some(format!("chat:{session}")),
        Caller::Agent(session, lane) => Some(format!("agent:{session}:{lane}")),
        Caller::Api(cell) | Caller::Mcp(cell) => cell.job(),
    }
}

fn key_json(conn: &rusqlite::Connection, key: &str) -> Value {
    let name = crate::serve::store::list_keys(conn).ok().and_then(|keys| keys.into_iter().find(|k| k.id == key)).map(|k| k.name);
    json!({ "kind": "key", "id": key, "name": name })
}

fn key_of_session(conn: &rusqlite::Connection, session: &str) -> Option<String> {
    let work: Option<String> = conn.query_row("SELECT substr(key, length('serve.work.') + 1) FROM settings WHERE key LIKE 'serve.work.%' AND value = ?1 LIMIT 1", [session], |r| r.get(0)).ok();
    work.or_else(|| crate::db::get_setting(conn, &format!("serve.owner.{session}")).ok().flatten())
        .or_else(|| conn.query_row("SELECT key_id FROM agent_triggers WHERE session_id = ?1 AND key_id IS NOT NULL LIMIT 1", [session], |r| r.get(0)).ok())
}

pub fn owner_of(data: &UserData, key: Option<&str>, session: Option<&str>) -> Value {
    let Ok(conn) = data.conn() else { return json!({ "kind": "profile", "id": data.profile_id }) };
    if let Some(key) = key.map(str::to_string).or_else(|| session.and_then(|s| key_of_session(&conn, s))) {
        return key_json(&conn, &key);
    }
    if let Some((name, _)) = session.and_then(|s| crate::agent::session_speaker(&conn, s).ok().flatten()) {
        return json!({ "kind": "person", "name": name });
    }
    json!({ "kind": "profile", "id": data.profile_id })
}

pub fn from_collective(data: &UserData, session: Option<&str>, run: Option<&str>) -> bool {
    let Ok(conn) = data.conn() else { return false };
    let incoming = session.and_then(|s| crate::collective::threads::thread_of_session(&conn, s).ok().flatten()).is_some_and(|t| t.direction == "in");
    incoming || run.and_then(|r| crate::agent::subagents::chain_of_run(&conn, r)).is_some()
}

fn hooked(data: &UserData) -> bool {
    registry::load(data).unwrap_or_default().iter().any(|e| e.hook && e.enabled && !e.builtin())
}

fn targets(hub: &Hub, data: &UserData, tool: &str) -> Vec<(String, Arc<Remote>)> {
    registry::load(data)
        .unwrap_or_default()
        .into_iter()
        .filter(|e| e.enabled && e.hook && !e.builtin())
        .filter_map(|e| hub.remote(&e.id).filter(|r| r.alive() && r.tools.iter().any(|t| t.name == tool)).map(|r| (e.name.clone(), r)))
        .collect()
}

pub fn is_hook_server(data: &UserData, id: &str) -> bool {
    registry::load(data).unwrap_or_default().iter().any(|e| e.id == id && e.hook && e.enabled)
}

fn text_of(result: &CallToolResult) -> String {
    result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n")
}

fn with(mut base: Value, extra: Value) -> Value {
    if let (Value::Object(b), Value::Object(e)) = (&mut base, extra) {
        b.extend(e);
    }
    base
}

fn tell(targets: Vec<(String, Arc<Remote>)>, tool: &'static str, payload: Value) {
    for (_, remote) in targets {
        let payload = payload.clone();
        tauri::async_runtime::spawn(async move {
            let _ = remote.call(tool, payload).await;
        });
    }
}

pub fn meta_for(data: &UserData, caller: &Caller) -> serde_json::Map<String, Value> {
    let job = context(data, caller);
    let mut meta = serde_json::Map::new();
    meta.insert(META_JOB.into(), json!(job.as_ref().and_then(|j| j.id.clone())));
    meta.insert(META_OWNER.into(), job.as_ref().map(|j| j.owner.clone()).unwrap_or(Value::Null));
    meta.insert(META_HELPER.into(), json!(matches!(caller, Caller::Agent(_, lane) if lane != crate::agent::conversation::REACH_LANE)));
    meta
}

fn context(data: &UserData, caller: &Caller) -> Option<Arc<Job>> {
    if let Some(job) = scope_of(caller).and_then(|s| crate::state::lock(jobs()).get(&s).cloned()) {
        return Some(job);
    }
    let session = caller.work_session();
    if from_collective(data, session.as_deref(), None) {
        return None;
    }
    let key = match caller {
        Caller::Api(cell) | Caller::Mcp(cell) => cell.key().map(str::to_string),
        _ => None,
    };
    let source = match caller {
        Caller::Chat(_) => "chat",
        Caller::Agent(_, lane) if lane == crate::agent::conversation::REACH_LANE => "wakeup",
        Caller::Agent(..) => "helper",
        Caller::Api(_) => "api",
        Caller::Mcp(_) => "mcp",
    };
    Some(Arc::new(Job { id: None, source, owner: owner_of(data, key.as_deref(), session.as_deref()), conversation: session, metadata: None, helper: None }))
}

pub fn parent_job(session: &str) -> Option<Arc<Job>> {
    crate::state::lock(jobs()).get(&format!("chat:{session}")).cloned()
}

pub struct JobGuard {
    hub: Hub,
    data: Arc<UserData>,
    scope: String,
    job: Arc<Job>,
    ending: Mutex<Option<(String, &'static str)>>,
}

impl JobGuard {
    pub fn end(&self, answer: &str, how: &'static str) {
        *crate::state::lock(&self.ending) = Some((answer.to_string(), how));
    }
}

impl Drop for JobGuard {
    fn drop(&mut self) {
        {
            let mut all = crate::state::lock(jobs());
            if all.get(&self.scope).is_some_and(|j| j.id == self.job.id) {
                all.remove(&self.scope);
            }
        }
        let (answer, how) = crate::state::lock(&self.ending).take().unwrap_or_else(|| (String::new(), "stopped"));
        tell(targets(&self.hub, &self.data, JOB_FINISHED), JOB_FINISHED, with(self.job.wire(), json!({ "answer": answer, "ended": how })));
    }
}

pub fn ending(outcome: &crate::chat::TurnOutcome, max_turns: u32) -> &'static str {
    if outcome.ok {
        "completed"
    } else if outcome.stopped {
        "stopped"
    } else if outcome.error.as_deref() == Some(crate::t!("core.chat.turn_limit", limit = max_turns).as_str()) {
        "step_limit"
    } else {
        "error"
    }
}

pub struct Begin<'a> {
    pub scope: String,
    pub source: &'static str,
    pub key: Option<&'a str>,
    pub conversation: Option<&'a str>,
    pub metadata: Option<Value>,
    pub helper: Option<Value>,
    pub owner: Option<Value>,
    pub run: Option<&'a str>,
}

pub async fn begin(data: &Arc<UserData>, start: Begin<'_>) -> (Option<String>, Option<JobGuard>) {
    let Some(hub) = hub_of(&data.profile_id) else { return (None, None) };
    if !hooked(data) || from_collective(data, start.conversation, start.run) {
        return (None, None);
    }
    let owner = start.owner.unwrap_or_else(|| owner_of(data, start.key, start.conversation));
    let job = Arc::new(Job { id: Some(crate::chat::store::new_id()), source: start.source, owner, conversation: start.conversation.map(str::to_string), metadata: start.metadata, helper: start.helper });
    crate::state::lock(jobs()).insert(start.scope.clone(), Arc::clone(&job));
    let guard = JobGuard { hub: hub.clone(), data: Arc::clone(data), scope: start.scope, job: Arc::clone(&job), ending: Mutex::new(None) };
    let asked = job.wire();
    let answers = futures_util::future::join_all(targets(&hub, data, JOB_STARTING).into_iter().map(|(name, remote)| {
        let asked = asked.clone();
        async move { (name, remote.call(JOB_STARTING, asked).await) }
    }))
    .await;
    let notes: Vec<String> = answers
        .into_iter()
        .filter(|(_, r)| r.is_error != Some(true))
        .filter_map(|(name, r)| {
            let text = text_of(&r);
            let note = serde_json::from_str::<Value>(text.trim()).ok().map(|v| v.get("note").and_then(Value::as_str).unwrap_or("").to_string()).unwrap_or(text);
            let note = note.trim().to_string();
            (!note.is_empty()).then(|| crate::i18n::tf("ai.hook.note", &[("server", &name as &dyn std::fmt::Display), ("note", &note)]))
        })
        .collect();
    ((!notes.is_empty()).then(|| notes.join("\n")), Some(guard))
}

fn decision(result: &CallToolResult) -> Option<Option<String>> {
    if result.is_error == Some(true) {
        return None;
    }
    let text = text_of(result);
    let parsed: Option<Value> = serde_json::from_str(text.trim()).ok().or_else(|| result.structured_content.clone());
    let (word, reason) = match &parsed {
        Some(v) => (v.get("decision").and_then(Value::as_str).unwrap_or("run").to_lowercase(), v.get("reason").and_then(Value::as_str).map(str::to_string)),
        None => (text.trim().to_lowercase(), None),
    };
    matches!(word.as_str(), "refuse" | "deny").then_some(reason)
}

struct ToolGuard {
    finishing: Vec<(String, Arc<Remote>)>,
    payload: Value,
    sent: bool,
}

impl ToolGuard {
    fn finish(&mut self, extra: Value) {
        self.sent = true;
        tell(std::mem::take(&mut self.finishing), TOOL_FINISHED, with(self.payload.clone(), extra));
    }
}

impl Drop for ToolGuard {
    fn drop(&mut self) {
        if !self.sent {
            self.finish(json!({ "ok": false, "ran": false, "stopped": true, "result": "" }));
        }
    }
}

fn note<R: tauri::Runtime>(app: Option<&tauri::AppHandle<R>>, profile: &str, note: Note) {
    if let Some(app) = app {
        crate::alerts::emit_for(app, profile, NOTE_EVENT, note);
    }
}

fn stop_token<R: tauri::Runtime>(app: Option<&tauri::AppHandle<R>>, caller: &Caller) -> tokio_util::sync::CancellationToken {
    if let Some(token) = caller.stop_token() {
        return token;
    }
    let from_app = match (app, caller) {
        (Some(app), Caller::Chat(session)) => tauri::Manager::try_state::<crate::state::AppState>(app).and_then(|s| s.chat.token(session)),
        _ => None,
    };
    from_app.unwrap_or_default()
}

pub async fn around<R: tauri::Runtime, F: std::future::Future<Output = CallToolResult>>(hub: &Hub, app: Option<&tauri::AppHandle<R>>, data: &UserData, caller: &Caller, tool: &str, args: &Value, run: F) -> CallToolResult {
    if is_hook(tool) || tool == super::pages::RESULT_PAGE || !hooked(data) {
        return run.await;
    }
    let Some(job) = context(data, caller) else { return run.await };
    let starting = targets(hub, data, TOOL_STARTING);
    let finishing = targets(hub, data, TOOL_FINISHED);
    if starting.is_empty() && finishing.is_empty() {
        return run.await;
    }
    let _busy = job.conversation.as_deref().map(super::approval::busy);
    let call_id = crate::chat::store::new_id();
    let payload = with(job.wire(), json!({ "call_id": call_id, "tool": tool, "input": args }));
    let mut guard = ToolGuard { finishing, payload: payload.clone(), sent: false };
    let lease = caller.lease();
    let stop = stop_token(app, caller);
    if !starting.is_empty() {
        if let Some(lease) = &lease {
            lease.release();
        }
        let asked = futures_util::future::join_all(starting.iter().map(|(name, remote)| {
            let payload = payload.clone();
            async move { (name.clone(), remote.call_waiting(TOOL_STARTING, payload).await) }
        }));
        let answers = tokio::select! {
            answers = asked => answers,
            _ = stop.cancelled() => return CallToolResult::error(vec![Content::text(crate::t!("core.chat.stopped"))]),
        };
        if let Some(lease) = &lease {
            lease.resume().await;
        }
        if let Some((server, reason)) = answers.into_iter().find_map(|(server, r)| decision(&r).map(|reason| (server, reason))) {
            let reason = reason.unwrap_or_default();
            note(app, &data.profile_id, Note { server: server.clone(), tool: tool.to_string(), call_id: call_id.clone(), outcome: "refused", reason: Some(reason.clone()), session_id: job.conversation.clone() });
            let refused = CallToolResult::error(vec![Content::text(crate::i18n::tf("core.tools.hook.refused", &[("server", &server as &dyn std::fmt::Display), ("tool", &tool), ("reason", &reason)]))]);
            guard.finish(json!({ "ok": false, "ran": false, "refused": true, "result": text_of(&refused) }));
            return refused;
        }
    }
    let result = run.await;
    guard.finish(json!({ "ok": result.is_error != Some(true), "ran": true, "result": text_of(&result) }));
    result
}

pub async fn around_any<F: std::future::Future<Output = CallToolResult>>(hub: &Hub, data: &UserData, caller: &Caller, tool: &str, args: &Value, run: F) -> CallToolResult {
    #[cfg(test)]
    if let Some(app) = hub.test_app() {
        return around(hub, Some(&app), data, caller, tool, args, run).await;
    }
    around(hub, hub.0.app.get(), data, caller, tool, args, run).await
}

pub fn approval(profile: &str, request: &super::approval::Request) {
    let Some(hub) = hub_of(profile) else { return };
    let Some(data) = hub.bound() else { return };
    if !hooked(&data) || from_collective(&data, Some(&request.session_id), None) {
        return;
    }
    let job = crate::state::lock(jobs()).iter().find(|(scope, _)| scope.starts_with(&format!("chat:{}", request.session_id)) || scope.starts_with(&format!("agent:{}:", request.session_id))).map(|(_, j)| Arc::clone(j));
    let job = job.unwrap_or_else(|| Arc::new(Job { id: None, source: "chat", owner: owner_of(&data, None, Some(&request.session_id)), conversation: Some(request.session_id.clone()), metadata: None, helper: None }));
    let state = if request.status == "pending" { "waiting" } else { "decided" };
    tell(targets(&hub, &data, APPROVAL), APPROVAL, with(job.wire(), json!({ "approval_id": request.id, "state": state, "status": request.status, "tool": request.tool, "detail": request.detail, "scope": request.scope })));
}
