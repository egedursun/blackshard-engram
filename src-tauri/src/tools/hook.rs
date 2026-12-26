use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock, Weak};
use std::time::Duration;

use rmcp::model::{CallToolResult, ContentBlock as Content};
use serde::Serialize;
use serde_json::{json, Value};
use tokio::sync::{mpsc, Notify};
use tokio_util::sync::CancellationToken;

use super::links::Readiness;
use super::remote::{Miss, Remote};
use super::{registry, running, Hub, Inner};
use crate::agent::Caller;
use crate::chat::engine::End;
use crate::rules::LOCAL;
use crate::user_data::UserData;

pub const INFO: &str = "hook_info";
pub const JOB_START: &str = "hook_job_start";
pub const TOOL_START: &str = "hook_tool_start";
pub const APPROVAL: &str = "hook_approval";
pub const TOOL_END: &str = "hook_tool_end";
pub const JOB_END: &str = "hook_job_end";
pub const NAMES: [&str; 6] = [INFO, JOB_START, TOOL_START, APPROVAL, TOOL_END, JOB_END];
pub const PROTOCOL: u64 = 1;
pub const NOTE_EVENT: &str = "tools://hook";
pub const META_JOB: &str = "blackshard/job";
pub const IMAGE_TEXT: &str = "[görsel]";
pub const DENIED: &str = "denied";
pub const MCP_SOURCE: &str = "mcp";

pub struct Job {
    pub id: String,
    pub source: &'static str,
    pub owner: Value,
    pub conversation: Option<String>,
    pub metadata: Option<Value>,
    pub trigger: Option<Value>,
    pub helper: Option<Value>,
    profile: String,
    silent: AtomicBool,
    servers: Mutex<Vec<Target>>,
}

impl std::fmt::Debug for Job {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Job").field("id", &self.id).field("source", &self.source).field("conversation", &self.conversation).finish()
    }
}

impl Job {
    pub fn wire(&self) -> Value {
        let mut job = serde_json::Map::new();
        job.insert("id".into(), json!(self.id));
        job.insert("source".into(), json!(self.source));
        job.insert("owner".into(), self.owner.clone());
        job.insert("conversation_id".into(), json!(self.conversation));
        for (name, part) in [("metadata", &self.metadata), ("trigger", &self.trigger), ("helper", &self.helper)] {
            if let Some(part) = part.as_ref().filter(|p| !p.is_null()) {
                job.insert(name.into(), part.clone());
            }
        }
        Value::Object(job)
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

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Origin {
    pub key: Option<String>,
    pub source: Option<String>,
    pub job: Option<String>,
    pub metadata: Option<Value>,
}

impl Origin {
    pub fn metadata_text(&self) -> Option<String> {
        self.metadata.as_ref().map(Value::to_string)
    }

    pub fn read(key: Option<String>, source: Option<String>, job: Option<String>, metadata: Option<String>) -> Origin {
        Origin { key, source, job, metadata: metadata.and_then(|m| serde_json::from_str(&m).ok()) }
    }
}

#[derive(Clone)]
struct Target {
    id: String,
    name: String,
    offers: Vec<&'static str>,
}

impl Target {
    fn of(id: &str, name: &str, link: &Remote) -> Target {
        Target { id: id.to_string(), name: name.to_string(), offers: NAMES.iter().copied().filter(|n| offers(link, n)).collect() }
    }
}

struct Call {
    profile: String,
    scope: Option<String>,
    job: Arc<Job>,
    name: String,
    finishing: Vec<Target>,
}

struct Delivery {
    server: String,
    tool: &'static str,
    payload: Value,
}

pub struct Hooks {
    servers: Vec<(String, String)>,
}

impl Hooks {
    pub fn of(entries: &[registry::ServerEntry]) -> Hooks {
        Hooks { servers: entries.iter().filter(|e| e.hook && e.enabled && !e.builtin()).map(|e| (e.id.clone(), e.name.clone())).collect() }
    }

    pub fn load(data: &UserData) -> Hooks {
        Self::of(&registry::load(data).unwrap_or_default())
    }

    pub fn any(&self) -> bool {
        !self.servers.is_empty()
    }

    pub fn has(&self, id: &str) -> bool {
        self.servers.iter().any(|(s, _)| s == id)
    }

    pub fn ids(&self) -> Vec<String> {
        self.servers.iter().map(|(id, _)| id.clone()).collect()
    }
}

struct Lane {
    tx: mpsc::UnboundedSender<Delivery>,
    stop: CancellationToken,
}

fn hubs() -> &'static Mutex<HashMap<String, Weak<Inner>>> {
    static HUBS: OnceLock<Mutex<HashMap<String, Weak<Inner>>>> = OnceLock::new();
    HUBS.get_or_init(Default::default)
}

fn jobs() -> &'static Mutex<HashMap<String, Arc<Job>>> {
    static JOBS: OnceLock<Mutex<HashMap<String, Arc<Job>>>> = OnceLock::new();
    JOBS.get_or_init(Default::default)
}

fn calls() -> &'static Mutex<HashMap<String, Call>> {
    static CALLS: OnceLock<Mutex<HashMap<String, Call>>> = OnceLock::new();
    CALLS.get_or_init(Default::default)
}

fn settled() -> &'static Notify {
    static SETTLED: OnceLock<Notify> = OnceLock::new();
    SETTLED.get_or_init(Notify::new)
}

type LaneKey = (String, String, String);
type Waiting = (Mutex<HashMap<String, usize>>, Condvar, Notify);

fn lanes() -> &'static Mutex<HashMap<LaneKey, Lane>> {
    static LANES: OnceLock<Mutex<HashMap<LaneKey, Lane>>> = OnceLock::new();
    LANES.get_or_init(Default::default)
}

fn pending() -> &'static Waiting {
    static PENDING: OnceLock<Waiting> = OnceLock::new();
    PENDING.get_or_init(|| (Mutex::new(HashMap::new()), Condvar::new(), Notify::new()))
}

fn closing() -> &'static Mutex<HashMap<String, CancellationToken>> {
    static CLOSING: OnceLock<Mutex<HashMap<String, CancellationToken>>> = OnceLock::new();
    CLOSING.get_or_init(Default::default)
}

fn closing_of(profile: &str) -> CancellationToken {
    crate::state::lock(closing()).entry(profile.to_string()).or_default().clone()
}

pub fn drain_time() -> Duration {
    Duration::from_millis(LOCAL.hook_drain_ms as u64)
}

pub fn settle_time() -> Duration {
    Duration::from_millis(LOCAL.hook_settle_ms as u64)
}

pub fn job_start_time() -> Duration {
    Duration::from_secs(LOCAL.hook_job_start_seconds as u64)
}

fn waiting(profile: &str) -> usize {
    crate::state::lock(&pending().0).get(profile).copied().unwrap_or(0)
}

fn add_pending(profile: &str) {
    *crate::state::lock(&pending().0).entry(profile.to_string()).or_default() += 1;
}

fn done_pending(profile: &str, count: usize) {
    if count == 0 {
        return;
    }
    {
        let mut all = crate::state::lock(&pending().0);
        if let Some(n) = all.get_mut(profile) {
            *n = n.saturating_sub(count);
            if *n == 0 {
                all.remove(profile);
            }
        }
    }
    pending().1.notify_all();
    pending().2.notify_waiters();
}

fn broken(profile: &str, server: &str, remote: &Arc<Remote>) {
    if let Some(hub) = hub_of(profile) {
        hub.rebuild(server, remote);
    }
}

type Retired = Mutex<HashMap<(String, String), Arc<Remote>>>;

fn retired() -> &'static Retired {
    static RETIRED: OnceLock<Retired> = OnceLock::new();
    RETIRED.get_or_init(Default::default)
}

enum Reach {
    Ready(Arc<Remote>),
    Wait,
    Gone,
}

fn reach(profile: &str, server: &str) -> Reach {
    let state = hub_of(profile).map(|hub| hub.readiness(server));
    match &state {
        Some(Readiness::Linked(link)) if link.alive() && link.protocol() == Some(PROTOCOL) => return Reach::Ready(Arc::clone(link)),
        Some(Readiness::Linked(link)) if !link.alive() => broken(profile, server, link),
        _ => {}
    }
    if let Some(link) = crate::state::lock(retired()).get(&(profile.to_string(), server.to_string())).filter(|l| l.alive()).cloned() {
        return Reach::Ready(link);
    }
    match state {
        None | Some(Readiness::Off) => Reach::Gone,
        _ => Reach::Wait,
    }
}

fn current_link(profile: &str, server: &str) -> Option<Arc<Remote>> {
    match reach(profile, server) {
        Reach::Ready(link) => Some(link),
        _ => None,
    }
}

async fn send_once(profile: &str, delivery: &Delivery, stop: &CancellationToken) -> bool {
    let first = Duration::from_millis(LOCAL.hook_retry_first_ms as u64);
    let most = Duration::from_millis(LOCAL.hook_retry_max_ms as u64);
    let deadline = tokio::time::Instant::now() + drain_time();
    let mut wait = first;
    loop {
        match reach(profile, &delivery.server) {
            Reach::Ready(link) => {
                let sent = tokio::select! {
                    _ = stop.cancelled() => return false,
                    sent = link.try_call(delivery.tool, delivery.payload.clone()) => sent,
                };
                if sent.is_ok() {
                    return true;
                }
                broken(profile, &delivery.server, &link);
            }
            Reach::Gone => return false,
            Reach::Wait => {}
        }
        if tokio::time::Instant::now() + wait > deadline {
            return false;
        }
        tokio::select! {
            _ = stop.cancelled() => return false,
            _ = tokio::time::sleep(wait) => {}
        }
        wait = (wait * 2).min(most);
    }
}

async fn work(profile: String, mut rx: mpsc::UnboundedReceiver<Delivery>, stop: CancellationToken) {
    loop {
        let next = tokio::select! {
            _ = stop.cancelled() => None,
            next = rx.recv() => next,
        };
        let Some(delivery) = next else { break };
        crate::kept::step("hook_send", &profile, send_once(&profile, &delivery, &stop)).await;
        drop(delivery);
        done_pending(&profile, 1);
        if stop.is_cancelled() {
            break;
        }
    }
    rx.close();
    let mut left = 0;
    while rx.try_recv().is_ok() {
        left += 1;
    }
    done_pending(&profile, left);
}

fn enqueue(profile: &str, lane: &str, target: &Target, tool: &'static str, payload: &Value) {
    let mut all = crate::state::lock(lanes());
    let key = (profile.to_string(), lane.to_string(), target.id.clone());
    let lane = all.entry(key).or_insert_with(|| {
        let (tx, rx) = mpsc::unbounded_channel();
        let stop = CancellationToken::new();
        tauri::async_runtime::spawn(work(profile.to_string(), rx, stop.clone()));
        Lane { tx, stop }
    });
    add_pending(profile);
    if lane.tx.send(Delivery { server: target.id.clone(), tool, payload: payload.clone() }).is_err() {
        done_pending(profile, 1);
    }
}

fn deliver(profile: &str, lane: &str, targets: &[Target], tool: &'static str, payload: &Value) {
    for target in targets {
        enqueue(profile, lane, target, tool, payload);
    }
}

async fn ask(profile: &str, target: &Target, tool: &'static str, payload: &Value) -> Result<CallToolResult, Miss> {
    let closed = closing_of(profile);
    let Some(link) = current_link(profile, &target.id) else { return Err(Miss { sent: false, text: "no hook link".into() }) };
    let answer = tokio::select! {
        _ = closed.cancelled() => return Err(Miss { sent: true, text: "the profile closed".into() }),
        answer = link.call_hook(tool, payload.clone()) => answer,
    };
    if answer.is_err() {
        broken(profile, &target.id, &link);
    }
    answer
}

fn end_lane(profile: &str, lane: &str) {
    crate::state::lock(lanes()).retain(|(p, l, _), _| !(p == profile && l == lane));
}

fn close_lanes(profile: Option<&str>) {
    let mut all = crate::state::lock(lanes());
    let gone: Vec<LaneKey> = all.keys().filter(|(p, _, _)| profile.is_none_or(|want| p == want)).cloned().collect();
    for key in gone {
        if let Some(lane) = all.remove(&key) {
            lane.stop.cancel();
        }
    }
}

pub(super) fn register(profile: &str, hub: &Hub) {
    crate::state::lock(hubs()).insert(profile.to_string(), Arc::downgrade(&hub.0));
    crate::state::lock(closing()).remove(profile);
}

pub fn hub_of(profile: &str) -> Option<Hub> {
    crate::state::lock(hubs()).get(profile).and_then(Weak::upgrade).map(Hub)
}

pub fn is_hook(name: &str) -> bool {
    NAMES.contains(&name)
}

fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn event(job: &Job, extra: Value) -> Value {
    with(json!({ "event_id": uuid::Uuid::new_v4().to_string(), "at": now_iso(), "job": job.wire() }), extra)
}

fn key_of_session(conn: &rusqlite::Connection, session: &str) -> Option<String> {
    let work: Option<String> = conn.query_row("SELECT substr(key, length('serve.work.') + 1) FROM settings WHERE key LIKE 'serve.work.%' AND value = ?1 LIMIT 1", [session], |r| r.get(0)).ok();
    work.or_else(|| crate::db::get_setting(conn, &format!("serve.owner.{session}")).ok().flatten())
        .or_else(|| conn.query_row("SELECT key_id FROM agent_triggers WHERE session_id = ?1 AND key_id IS NOT NULL LIMIT 1", [session], |r| r.get(0)).ok())
}

fn profile_name(profile: &str) -> Option<String> {
    hub_of(profile).and_then(|hub| hub.display_name(profile))
}

pub fn owner_of(data: &UserData, key: Option<&str>, session: Option<&str>) -> Value {
    let profile = || json!({ "type": "profile", "name": profile_name(&data.profile_id) });
    let Ok(conn) = data.conn() else { return profile() };
    let session_person = session.and_then(|s| crate::agent::person::of_session(&conn, s).ok().flatten());
    if let Some(key) = key.map(str::to_string).or_else(|| session.and_then(|s| key_of_session(&conn, s))) {
        let name = crate::serve::store::list_keys(&conn).ok().and_then(|keys| keys.into_iter().find(|k| k.id == key)).map(|k| k.name);
        let mut owner = json!({ "type": "key", "key_id": key, "name": name });
        if let Some(person) = crate::serve::store::key_person(&conn, &key).ok().flatten().or(session_person) {
            owner["person_id"] = json!(person);
        }
        return owner;
    }
    if let Some((name, _)) = session.and_then(|s| crate::agent::session_speaker(&conn, s).ok().flatten()) {
        let mut owner = json!({ "type": "person", "name": name });
        if let Some(person) = session_person {
            owner["person_id"] = json!(person);
        }
        return owner;
    }
    drop(conn);
    profile()
}

pub fn from_collective(data: &UserData, session: Option<&str>, run: Option<&str>) -> bool {
    let Ok(conn) = data.conn() else { return false };
    let threaded = session.and_then(|s| crate::collective::threads::thread_of_session(&conn, s).ok().flatten()).is_some();
    threaded || run.and_then(|r| crate::agent::subagents::chain_of_run(&conn, r)).is_some()
}

fn hooked(data: &UserData) -> bool {
    Hooks::load(data).any()
}

fn offers(remote: &Remote, tool: &str) -> bool {
    remote.tools().iter().any(|t| t.name == tool)
}

fn job_targets(job: &Job, hooks: &Hooks, tool: &'static str, live: bool) -> Vec<Target> {
    let servers = crate::state::lock(&job.servers).clone();
    servers
        .into_iter()
        .filter(|t| hooks.has(&t.id))
        .filter(|t| match current_link(&job.profile, &t.id) {
            Some(link) => offers(&link, tool),
            None => !live && t.offers.contains(&tool),
        })
        .collect()
}

fn ends_for(profile: &str, target: &Target) -> bool {
    match current_link(profile, &target.id) {
        Some(link) => offers(&link, TOOL_END),
        None => target.offers.contains(&TOOL_END),
    }
}

async fn linked(hub: &Hub, id: &str) -> Option<Arc<Remote>> {
    let mut ready = hub.watch_ready(id);
    loop {
        let state = ready.borrow_and_update().clone();
        match state {
            Readiness::Linked(link) if link.alive() => return (link.protocol() == Some(PROTOCOL)).then_some(link),
            Readiness::Linked(link) => hub.rebuild(id, &link),
            Readiness::Linking | Readiness::Retrying => {}
            Readiness::Off | Readiness::Down(_) => return None,
        }
        ready.changed().await.ok()?;
    }
}

pub fn protocol_issue(remote: Option<&Remote>) -> Option<String> {
    let remote = remote?;
    match remote.protocol() {
        Some(PROTOCOL) => None,
        Some(other) => Some(crate::t!("core.tools.hook.protocol_other", found = other, wanted = PROTOCOL)),
        None => Some(crate::t!("core.tools.hook.protocol_missing", wanted = PROTOCOL)),
    }
}

fn text_of(result: &CallToolResult) -> String {
    result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n")
}

pub fn shown_result(result: &CallToolResult) -> String {
    let parts: Vec<String> = result.content.iter().enumerate().filter(|(i, c)| !(*i == 0 && c.as_text().is_some_and(|t| t.text == super::EXTERNAL_NOTE))).map(|(_, c)| c.as_text().map(|t| t.text.clone()).unwrap_or_else(|| IMAGE_TEXT.to_string())).collect();
    super::pages::first_text(&parts.join("\n\n"))
}

fn with(mut base: Value, extra: Value) -> Value {
    if let (Value::Object(b), Value::Object(e)) = (&mut base, extra) {
        b.extend(e);
    }
    base
}

pub fn meta_for(caller: &Caller) -> Option<serde_json::Map<String, Value>> {
    let job = context(caller)?;
    let mut meta = serde_json::Map::new();
    meta.insert(META_JOB.into(), job.wire());
    Some(meta)
}

fn source_of(caller: &Caller) -> &'static str {
    match caller {
        Caller::Agent(_, lane) if lane == crate::agent::conversation::REACH_LANE => "wake",
        Caller::Agent(..) => "helper",
        Caller::Api(_) => "api",
        Caller::Chat(_) | Caller::Mcp(_) => "chat",
    }
}

fn new_job(data: &UserData, source: &'static str, owner: Value, conversation: Option<String>) -> Job {
    Job { id: uuid::Uuid::new_v4().to_string(), source, owner, conversation, metadata: None, trigger: None, helper: None, profile: data.profile_id.clone(), silent: AtomicBool::new(false), servers: Mutex::new(Vec::new()) }
}

fn registered(caller: &Caller) -> Option<Arc<Job>> {
    running::scope_of(caller).and_then(|s| job_of(&s))
}

fn context(caller: &Caller) -> Option<Arc<Job>> {
    if running::quiet_caller(caller) {
        return None;
    }
    registered(caller)
}

pub fn origin(data: &UserData, caller: &Caller) -> Origin {
    let quiet = running::quiet_caller(caller);
    let registered = registered(caller).filter(|_| !quiet);
    let key = match caller {
        Caller::Api(cell) | Caller::Mcp(cell) => cell.key().map(str::to_string),
        _ => None,
    }
    .or_else(|| {
        let owner = registered.as_ref().map(|j| j.owner.clone()).unwrap_or_else(|| owner_of(data, None, caller.work_session().as_deref()));
        (owner["type"] == "key").then(|| owner["key_id"].as_str().map(str::to_string)).flatten()
    });
    match registered {
        Some(job) => Origin { key, source: Some(job.source.to_string()), job: Some(job.id.clone()), metadata: job.metadata.clone() },
        None => Origin { key, source: Some(if quiet { MCP_SOURCE } else { source_of(caller) }.to_string()), job: None, metadata: None },
    }
}

pub fn job_of(scope: &str) -> Option<Arc<Job>> {
    crate::state::lock(jobs()).get(scope).cloned()
}

pub struct JobGuard {
    data: Arc<UserData>,
    scope: String,
    job: Arc<Job>,
    ending: Option<(String, End, Option<String>)>,
}

impl JobGuard {
    pub async fn finish(mut self, final_text: &str, end: End, error: Option<String>) {
        self.ending = Some((final_text.to_string(), end, error));
        settle(&self.scope, settle_time()).await;
    }
}

async fn settle(scope: &str, limit: Duration) {
    let deadline = tokio::time::Instant::now() + limit;
    loop {
        let notified = settled().notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        if !crate::state::lock(calls()).values().any(|c| c.scope.as_deref() == Some(scope)) {
            return;
        }
        if tokio::time::timeout_at(deadline, notified).await.is_err() {
            return;
        }
    }
}

fn tool_end(call_id: &str, call: &Call, status: &str, result: &str) -> Value {
    event(&call.job, json!({ "tool": { "call_id": call_id, "name": call.name, "status": status, "result": result } }))
}

fn job_end(job: &Job, end: End, final_text: &str, error: Option<&str>) -> Value {
    let status = match end {
        End::Completed if job.silent.load(Ordering::SeqCst) => "silent",
        End::Completed => "done",
        End::Stopped => "stopped",
        End::Error => "error",
        End::StepLimit => "step_limit",
    };
    event(job, json!({ "status": status, "final_text": final_text, "error": error }))
}

impl Drop for JobGuard {
    fn drop(&mut self) {
        let mut all_calls = crate::state::lock(calls());
        let owned = {
            let mut all = crate::state::lock(jobs());
            if all.get(&self.scope).is_some_and(|j| Arc::ptr_eq(j, &self.job)) {
                all.remove(&self.scope);
                true
            } else {
                false
            }
        };
        if !owned {
            return;
        }
        let left: Vec<String> = all_calls.iter().filter(|(_, c)| c.scope.as_deref() == Some(self.scope.as_str())).map(|(id, _)| id.clone()).collect();
        for id in left {
            if let Some(call) = all_calls.remove(&id) {
                deliver(&call.profile, &call.job.id, &call.finishing, TOOL_END, &tool_end(&id, &call, "cancelled", ""));
            }
        }
        let (final_text, end, error) = self.ending.take().unwrap_or((String::new(), End::Stopped, None));
        deliver(&self.job.profile, &self.job.id, &job_targets(&self.job, &Hooks::load(&self.data), JOB_END, false), JOB_END, &job_end(&self.job, end, &final_text, error.as_deref()));
        end_lane(&self.job.profile, &self.job.id);
        drop(all_calls);
        settled().notify_waiters();
    }
}

pub struct Begin<'a> {
    pub scope: String,
    pub source: &'static str,
    pub key: Option<&'a str>,
    pub conversation: Option<&'a str>,
    pub metadata: Option<Value>,
    pub trigger: Option<Value>,
    pub helper: Option<Value>,
    pub owner: Option<Value>,
    pub run: Option<&'a str>,
}

pub async fn begin(data: &Arc<UserData>, start: Begin<'_>) -> (Option<String>, Option<JobGuard>) {
    let Some(hub) = hub_of(&data.profile_id) else { return (None, None) };
    if !hooked(data) || from_collective(data, start.conversation, start.run) || closing_of(&data.profile_id).is_cancelled() {
        return (None, None);
    }
    let owner = start.owner.unwrap_or_else(|| owner_of(data, start.key, start.conversation));
    let mut job = new_job(data, start.source, owner, start.conversation.map(str::to_string));
    job.metadata = start.metadata;
    job.trigger = start.trigger;
    job.helper = start.helper;
    let job = Arc::new(job);
    crate::state::lock(jobs()).insert(start.scope.clone(), Arc::clone(&job));
    let guard = JobGuard { data: Arc::clone(data), scope: start.scope, job: Arc::clone(&job), ending: None };
    let asked = event(&job, json!({}));
    let profile = data.profile_id.clone();
    let hooks = Hooks::load(data);
    hub.warm_for_job(data, &hooks.ids());
    let answers = futures_util::future::join_all(hooks.servers.iter().map(|(id, name)| {
        let (asked, profile, hub, job) = (asked.clone(), profile.clone(), hub.clone(), Arc::clone(&job));
        async move {
            let limit = tokio::time::Instant::now() + job_start_time();
            let link = tokio::time::timeout_at(limit, linked(&hub, id)).await.ok().flatten()?;
            let target = Target::of(id, name, &link);
            drop(link);
            crate::state::lock(&job.servers).push(target.clone());
            if !target.offers.contains(&JOB_START) {
                return None;
            }
            let answer = tokio::time::timeout_at(limit, ask(&profile, &target, JOB_START, &asked)).await.unwrap_or_else(|_| Err(Miss { sent: true, text: "no answer in time".into() })).map_err(|m| m.text);
            Some((target.name, answer))
        }
    }))
    .await
    .into_iter()
    .flatten()
    .collect::<Vec<_>>();
    if job.source == "helper" {
        return (None, Some(guard));
    }
    let notes: Vec<String> = answers
        .into_iter()
        .filter_map(|(name, r)| r.ok().filter(|r| r.is_error != Some(true)).map(|r| (name, r)))
        .filter_map(|(name, r)| {
            let note = serde_json::from_str::<Value>(text_of(&r).trim()).ok().or(r.structured_content.clone()).and_then(|v| v.get("note").and_then(Value::as_str).map(str::to_string)).unwrap_or_default();
            let note = note.trim().to_string();
            (!note.is_empty()).then(|| crate::i18n::tf("ai.hook.note", &[("server", &name as &dyn std::fmt::Display), ("note", &note)]))
        })
        .collect();
    ((!notes.is_empty()).then(|| notes.join("\n")), Some(guard))
}

fn decision(answer: &Result<CallToolResult, String>) -> Option<String> {
    let result = answer.as_ref().ok().filter(|r| r.is_error != Some(true))?;
    let parsed: Value = serde_json::from_str(text_of(result).trim()).ok().or_else(|| result.structured_content.clone())?;
    (parsed.get("decision").and_then(Value::as_str) == Some("deny")).then(|| parsed.get("reason").and_then(Value::as_str).unwrap_or("").to_string())
}

fn open_call(profile: &str, scope: Option<String>, job: Arc<Job>, name: &str, finishing: Vec<Target>, call_id: &str) {
    crate::state::lock(calls()).insert(call_id.to_string(), Call { profile: profile.to_string(), scope, job, name: name.to_string(), finishing });
}

fn asked_start(profile: &str, call_id: &str, target: &Target) {
    if !ends_for(profile, target) {
        return;
    }
    if let Some(call) = crate::state::lock(calls()).get_mut(call_id) {
        call.finishing.push(target.clone());
    }
}

fn never_asked(call_id: &str, target: &Target) {
    if let Some(call) = crate::state::lock(calls()).get_mut(call_id) {
        call.finishing.retain(|t| t.id != target.id);
    }
}

fn finish_call(call_id: &str, status: &str, result: &str, images: Vec<Value>) {
    let mut all = crate::state::lock(calls());
    if let Some(call) = all.remove(call_id) {
        if status == "done" && crate::agent::conversation::is_silence(&call.name) {
            call.job.silent.store(true, Ordering::SeqCst);
        }
        let mut payload = tool_end(call_id, &call, status, result);
        if !images.is_empty() {
            payload["tool"]["images"] = Value::Array(images);
        }
        deliver(&call.profile, &call.job.id, &call.finishing, TOOL_END, &payload);
    }
    drop(all);
    settled().notify_waiters();
}

fn ending(call_id: &str) -> bool {
    crate::state::lock(calls()).get(call_id).is_some_and(|c| !c.finishing.is_empty())
}

fn pictures(data: &UserData, job: &Job, result: &CallToolResult) -> Vec<Value> {
    let key = job.owner.get("key_id").and_then(Value::as_str);
    result.content.iter().filter_map(|c| c.as_image()).filter_map(|image| crate::serve::keep_tool_image(data, job.conversation.as_deref(), key, &image.data, &image.mime_type)).collect()
}

fn forget_call(call_id: &str) {
    crate::state::lock(calls()).remove(call_id);
    settled().notify_waiters();
}

struct ToolGuard {
    call_id: Option<String>,
}

impl ToolGuard {
    fn finish(&mut self, status: &str, result: &str) {
        self.finish_with(status, result, Vec::new());
    }

    fn finish_with(&mut self, status: &str, result: &str, images: Vec<Value>) {
        if let Some(id) = self.call_id.take() {
            finish_call(&id, status, result, images);
        }
    }

    fn deny(&mut self) {
        if let Some(id) = self.call_id.take() {
            forget_call(&id);
        }
    }
}

impl Drop for ToolGuard {
    fn drop(&mut self) {
        self.finish("cancelled", "");
    }
}

fn note<R: tauri::Runtime>(app: Option<&tauri::AppHandle<R>>, profile: &str, note: Note) {
    if let Some(app) = app {
        crate::alerts::emit_for(app, profile, NOTE_EVENT, note);
    }
}

fn stopped() -> CallToolResult {
    CallToolResult::error(vec![Content::text(crate::t!("core.chat.stopped"))])
}

#[allow(clippy::too_many_arguments)]
pub async fn around<R: tauri::Runtime, F: std::future::Future<Output = CallToolResult>>(_hub: &Hub, app: Option<&tauri::AppHandle<R>>, data: &UserData, caller: &Caller, tool: &str, args: &Value, hooks: &Hooks, run: F) -> CallToolResult {
    if is_hook(tool) || tool == super::pages::RESULT_PAGE || !hooks.any() {
        return run.await;
    }
    let Some(job) = context(caller) else { return run.await };
    let starting = job_targets(&job, hooks, TOOL_START, true);
    if starting.is_empty() {
        let result = run.await;
        if result.is_error != Some(true) && crate::agent::conversation::is_silence(tool) {
            job.silent.store(true, Ordering::SeqCst);
        }
        return result;
    }
    let _busy = job.conversation.as_deref().map(super::approval::busy);
    let call_id = uuid::Uuid::new_v4().to_string();
    let scope = running::scope_of(caller).filter(|s| job_of(s).is_some_and(|j| Arc::ptr_eq(&j, &job)));
    open_call(&data.profile_id, scope.clone(), Arc::clone(&job), tool, Vec::new(), &call_id);
    let mut guard = ToolGuard { call_id: Some(call_id.clone()) };
    let lease = caller.lease().or_else(|| scope.as_deref().and_then(running::lease));
    let stop = running::token_for(caller);
    let closed = closing_of(&data.profile_id);
    {
        if let Some(lease) = &lease {
            lease.release();
        }
        let asked = event(&job, json!({ "tool": { "call_id": call_id, "name": tool, "input": args } }));
        let answers = futures_util::future::join_all(starting.iter().map(|target| {
            let (asked, call_id) = (asked.clone(), call_id.clone());
            async move {
                asked_start(&data.profile_id, &call_id, target);
                let answer = ask(&data.profile_id, target, TOOL_START, &asked).await;
                if answer.as_ref().is_err_and(|miss| !miss.sent) {
                    never_asked(&call_id, target);
                }
                (target.name.clone(), answer.map_err(|m| m.text))
            }
        }));
        let answers = tokio::select! {
            biased;
            _ = stop.cancelled() => return stopped(),
            _ = closed.cancelled() => return stopped(),
            answers = answers => answers,
        };
        if stop.is_cancelled() || closed.is_cancelled() {
            return stopped();
        }
        drop(starting);
        if let Some(lease) = &lease {
            tokio::select! {
                _ = lease.resume() => {}
                _ = stop.cancelled() => return stopped(),
                _ = closed.cancelled() => return stopped(),
            }
        }
        if let Some((server, reason)) = answers.iter().find_map(|(server, r)| decision(r).map(|reason| (server.clone(), reason))) {
            guard.deny();
            note(app, &data.profile_id, Note { server: server.clone(), tool: tool.to_string(), call_id: call_id.clone(), outcome: DENIED, reason: Some(reason.clone()), session_id: job.conversation.clone() });
            let told = if reason.trim().is_empty() { crate::i18n::tf("core.tools.hook.refused", &[("server", &server as &dyn std::fmt::Display), ("tool", &tool)]) } else { reason };
            return CallToolResult::error(vec![Content::text(told)]);
        }
    }
    let result = run.await;
    let status = if stop.is_cancelled() {
        "cancelled"
    } else if result.is_error == Some(true) {
        "error"
    } else {
        "done"
    };
    let images = if ending(&call_id) { pictures(data, &job, &result) } else { Vec::new() };
    guard.finish_with(status, &shown_result(&result), images);
    result
}

pub async fn around_any<F: std::future::Future<Output = CallToolResult>>(hub: &Hub, data: &UserData, caller: &Caller, tool: &str, args: &Value, run: F) -> CallToolResult {
    let hooks = Hooks::load(data);
    #[cfg(test)]
    if let Some(app) = hub.test_app() {
        return around(hub, Some(&app), data, caller, tool, args, &hooks, run).await;
    }
    around(hub, hub.0.app.get(), data, caller, tool, args, &hooks, run).await
}

pub struct Seen {
    pub tool: String,
    pub input: Value,
}

pub fn observed_start(profile: &str, scope: Option<&str>, call: &str, seen: &Seen) {
    let Some(hub) = hub_of(profile) else { return };
    let Some(data) = hub.bound() else { return };
    let hooks = Hooks::load(&data);
    if !hooks.any() {
        return;
    }
    let Some(job) = scope.and_then(job_of) else { return };
    let payload = event(&job, json!({ "tool": { "call_id": call, "name": seen.tool, "input": seen.input } }));
    let told = job_targets(&job, &hooks, TOOL_START, false);
    deliver(profile, &job.id, &told, TOOL_START, &payload);
    let finishing = told.into_iter().filter(|t| ends_for(profile, t)).collect();
    open_call(profile, scope.map(str::to_string), job, &seen.tool, finishing, call);
}

pub fn observed_end(call: &str, status: &str, result: &str) {
    finish_call(call, status, &super::pages::first_text(result), Vec::new());
}

pub fn approval(profile: &str, request: &super::approval::Request) {
    let Some(hub) = hub_of(profile) else { return };
    let Some(data) = hub.bound() else { return };
    let hooks = Hooks::load(&data);
    if !hooks.any() || from_collective(&data, Some(&request.session_id), None) {
        return;
    }
    let Some(job) = request.job.as_deref().and_then(job_of) else { return };
    let call_id = crate::state::lock(calls()).iter().find(|(_, c)| Arc::ptr_eq(&c.job, &job) && c.name == request.tool).map(|(id, _)| id.clone());
    let state = match request.status {
        "pending" => "waiting",
        "allowed" => "allowed",
        "denied" => "denied",
        _ => "cancelled",
    };
    let payload = event(&job, json!({ "tool": { "call_id": call_id, "name": request.tool, "input": request.detail }, "state": state, "approval": { "id": request.id, "scope": request.scope, "suggestion": request.suggestion, "cwd": request.cwd } }));
    deliver(profile, &job.id, &job_targets(&job, &hooks, APPROVAL, false), APPROVAL, &payload);
}

pub fn close_profile(profile: &str, hub: &Hub) {
    closing_of(profile).cancel();
    running::cancel_profile(profile);
    let data = hub.bound();
    let mut all_calls = crate::state::lock(calls());
    let ids: Vec<String> = all_calls.iter().filter(|(_, c)| c.profile == profile).map(|(id, _)| id.clone()).collect();
    for id in ids {
        if let Some(call) = all_calls.remove(&id) {
            deliver(profile, &call.job.id, &call.finishing, TOOL_END, &tool_end(&id, &call, "cancelled", ""));
        }
    }
    let ended: Vec<Arc<Job>> = {
        let mut all = crate::state::lock(jobs());
        let scopes: Vec<String> = all.iter().filter(|(_, j)| j.profile == profile).map(|(s, _)| s.clone()).collect();
        scopes.into_iter().filter_map(|s| all.remove(&s)).collect()
    };
    if let Some(data) = data.as_deref() {
        let hooks = Hooks::load(data);
        for job in ended {
            deliver(profile, &job.id, &job_targets(&job, &hooks, JOB_END, false), JOB_END, &job_end(&job, End::Stopped, "", None));
            end_lane(profile, &job.id);
        }
    }
    drop(all_calls);
    settled().notify_waiters();
}

fn retiring() -> &'static (Mutex<usize>, Condvar) {
    static RETIRING: OnceLock<(Mutex<usize>, Condvar)> = OnceLock::new();
    RETIRING.get_or_init(|| (Mutex::new(0), Condvar::new()))
}

pub async fn drained(profile: &str, limit: Duration) -> bool {
    let deadline = tokio::time::Instant::now() + limit;
    let empty = loop {
        let notified = pending().2.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        if waiting(profile) == 0 {
            break true;
        }
        if tokio::time::timeout_at(deadline, notified).await.is_err() {
            break waiting(profile) == 0;
        }
    };
    close_lanes(Some(profile));
    empty
}

pub(super) fn keep_retired(profile: &str, links: &[(String, Arc<Remote>)]) {
    let mut kept = crate::state::lock(retired());
    for (id, link) in links {
        kept.insert((profile.to_string(), id.clone()), Arc::clone(link));
    }
}

fn unretire(profile: &str, links: &[(String, Arc<Remote>)]) {
    let mut kept = crate::state::lock(retired());
    for (id, link) in links {
        let key = (profile.to_string(), id.clone());
        if kept.get(&key).is_some_and(|l| Arc::ptr_eq(l, link)) {
            kept.remove(&key);
        }
    }
}

pub(super) fn retire(profile: String, remotes: Vec<Arc<Remote>>, links: Vec<(String, Arc<Remote>)>) {
    if waiting(&profile) == 0 {
        close_lanes(Some(&profile));
        unretire(&profile, &links);
        drop((remotes, links));
        return;
    }
    *crate::state::lock(&retiring().0) += 1;
    tauri::async_runtime::spawn(async move {
        drained(&profile, drain_time()).await;
        unretire(&profile, &links);
        drop((remotes, links));
        let (count, wake) = retiring();
        let mut left = crate::state::lock(count);
        *left = left.saturating_sub(1);
        wake.notify_all();
    });
}

pub fn wait_all(limit: Duration) {
    let deadline = std::time::Instant::now() + limit;
    let (all, wake, _) = pending();
    let mut left = crate::state::lock(all);
    while left.values().any(|n| *n > 0) {
        let rest = deadline.saturating_duration_since(std::time::Instant::now());
        if rest.is_zero() {
            break;
        }
        left = wake.wait_timeout(left, rest).map(|(g, _)| g).unwrap_or_else(|p| p.into_inner().0);
    }
    drop(left);
    close_lanes(None);
    let (count, wake) = retiring();
    let mut retiring = crate::state::lock(count);
    while *retiring > 0 {
        let rest = deadline.saturating_duration_since(std::time::Instant::now());
        if rest.is_zero() {
            break;
        }
        retiring = wake.wait_timeout(retiring, rest).map(|(g, _)| g).unwrap_or_else(|p| p.into_inner().0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tool_end_shows_images_as_a_word_only_the_first_page_and_never_blackshards_own_note() {
        let pictured = CallToolResult::success(vec![Content::text("Fotoğraf:"), Content::image("aGVsbG8=", "image/png")]);
        assert_eq!(shown_result(&pictured), format!("Fotoğraf:\n\n{IMAGE_TEXT}"));
        let outside = CallToolResult::success(vec![Content::text(super::super::EXTERNAL_NOTE), Content::text("yürüdü")]);
        assert_eq!(shown_result(&outside), "yürüdü");
        let long: String = (0..super::super::pages::PAGE_TOKENS * 8).map(|i| format!("kelime{i} ")).collect();
        let shown = shown_result(&CallToolResult::success(vec![Content::text(long.clone())]));
        assert!(shown.len() < long.len() && shown.starts_with("kelime0 "), "a paged result sends only its first page");
        assert_eq!(shown, super::super::pages::first_text(&long));
    }

    #[test]
    fn a_refusal_without_a_reason_tells_the_clone_only_who_refused_which_tool() {
        let args: [(&str, &dyn std::fmt::Display); 2] = [("server", &"Engram World"), ("tool", &"reach_out")];
        assert_eq!(
            crate::i18n::tf_in(crate::i18n::Lang::Tr, "core.tools.hook.refused", &args),
            "Bu klona bağlı uygulama Engram World, reach_out aracının çalışmasına izin vermedi."
        );
        assert_eq!(
            crate::i18n::tf_in(crate::i18n::Lang::En, "core.tools.hook.refused", &args),
            "Engram World, the app connected to this clone, did not let reach_out run."
        );
    }
}
