use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Runtime};

use crate::state::AppState;
use crate::user_data::UserData;

pub const PROGRESS_EVENT: &str = "tools://progress";
pub const CAPACITY: usize = crate::rules::LOCAL.feed_events as usize;
pub const MAX_PAGE: usize = crate::rules::LOCAL.feed_page as usize;
const MAX_TEXT: usize = crate::rules::LOCAL.feed_text_chars as usize;
const DELTA_EVERY: Duration = Duration::from_millis(crate::rules::LOCAL.feed_delta_ms as u64);
const SUMMARY: usize = crate::rules::LOCAL.feed_summary_chars as usize;
const CHANGE_EVERY: Duration = Duration::from_millis(crate::rules::LOCAL.feed_change_ms as u64);

const WATCHED: [&str; 22] = [
    crate::tools::hook::NOTE_EVENT,
    crate::chat::MESSAGE_EVENT,
    crate::chat::SESSION_EVENT,
    crate::chat::SESSIONS_EVENT,
    crate::agent::subagents::PROGRESS_EVENT,
    crate::agent::subagents::PARENT_EVENT,
    crate::agent::triggers::RUN_EVENT,
    crate::agent::triggers::CHANGED_EVENT,
    crate::agent::proactive::RUN_EVENT,
    crate::agent::proactive::CHANGED_EVENT,
    crate::tools::computer::jobs::EVENT,
    crate::tools::computer::jobs::OUTPUT_EVENT,
    crate::imagegen::PROGRESS_EVENT,
    crate::musicgen::PROGRESS_EVENT,
    PROGRESS_EVENT,
    crate::tools::approval::EVENT,
    crate::tools::question::EVENT,
    crate::agent::tasks::CHANGED_EVENT,
    crate::agent::artifacts::CHANGED_EVENT,
    crate::agent::drawings::CHANGED_EVENT,
    crate::agent::songs::CHANGED_EVENT,
    crate::agent::CHANGED_EVENT,
];

#[derive(Debug, Clone, Serialize)]
pub struct Item {
    pub cursor: u64,
    pub at: i64,
    pub kind: String,
    pub conversation: Option<String>,
    pub data: Value,
}

impl Item {
    pub fn family(&self) -> &str {
        self.kind.split('.').next().unwrap_or(&self.kind)
    }

    pub fn wanted(&self, kinds: &[String], conversation: Option<&str>) -> bool {
        let kind_ok = kinds.is_empty() || kinds.iter().any(|k| k == &self.kind || k == self.family());
        let conversation_ok = conversation.is_none_or(|c| self.conversation.as_deref() == Some(c));
        kind_ok && conversation_ok
    }

    pub fn summary(&self) -> String {
        let d = &self.data;
        let text = |k: &str| d.get(k).and_then(Value::as_str).unwrap_or("").to_string();
        let short = |s: String| -> String {
            let flat = s.split_whitespace().collect::<Vec<_>>().join(" ");
            if flat.chars().count() > SUMMARY {
                format!("{}…", flat.chars().take(SUMMARY).collect::<String>())
            } else {
                flat
            }
        };
        match self.kind.as_str() {
            "tool.started" | "tool.finished" => format!("{} {}", self.kind, text("name")),
            "tool.progress" => format!("{} {} {}%", text("tool"), text("stage"), (d.get("progress").and_then(Value::as_f64).unwrap_or(0.0) * 100.0).round()),
            "text.delta" => short(text("delta")),
            "turn.finished" => format!("{} {}", self.kind, short(text("text"))),
            "helper.finished" | "helper.message" => format!("{} {}: {}", self.kind, text("title"), short(text("report") + &text("text"))),
            "shell.output" => short(text("text")),
            _ => self.kind.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub events: Vec<Arc<Item>>,
    pub next_cursor: u64,
    pub gap: bool,
    pub more: bool,
}

#[derive(Default)]
struct MessageSeen {
    tools: HashMap<String, String>,
    texts: HashMap<usize, usize>,
    status: String,
    flushed: Option<Instant>,
}

#[derive(Default)]
struct HelperSeen {
    status: String,
    blocks: Vec<String>,
}

#[derive(Default)]
struct RunSeen {
    status: String,
    checks: Vec<(String, Vec<String>)>,
}

#[derive(Default)]
struct Seen {
    messages: HashMap<String, MessageSeen>,
    helpers: HashMap<String, HelperSeen>,
    runs: HashMap<String, RunSeen>,
    changes: HashMap<String, Instant>,
}

pub struct Feed {
    items: Mutex<VecDeque<Arc<Item>>>,
    dropped: AtomicU64,
    tx: tokio::sync::broadcast::Sender<Arc<Item>>,
    seen: Mutex<Seen>,
}

impl Default for Feed {
    fn default() -> Self {
        Self { items: Mutex::new(VecDeque::new()), dropped: AtomicU64::new(0), tx: tokio::sync::broadcast::channel(MAX_PAGE * 8).0, seen: Mutex::new(Seen::default()) }
    }
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn cursor() -> u64 {
    static NEXT: OnceLock<AtomicU64> = OnceLock::new();
    NEXT.get_or_init(|| AtomicU64::new(crate::commands::now_ms().max(1) as u64 * 1000)).fetch_add(1, Ordering::SeqCst)
}

fn feeds() -> &'static Mutex<HashMap<String, Arc<Feed>>> {
    static FEEDS: OnceLock<Mutex<HashMap<String, Arc<Feed>>>> = OnceLock::new();
    FEEDS.get_or_init(Default::default)
}

pub fn of(profile: &str) -> Arc<Feed> {
    Arc::clone(lock(feeds()).entry(profile.to_string()).or_default())
}

pub fn collective_changed(profile: &str, session: &str) {
    of(profile).changed("collective", None, Some(session.to_string()));
}

struct Tracked {
    profile: String,
    conversation: Option<String>,
    tool: String,
}

fn tracked() -> &'static Mutex<HashMap<String, Tracked>> {
    static TRACKED: OnceLock<Mutex<HashMap<String, Tracked>>> = OnceLock::new();
    TRACKED.get_or_init(Default::default)
}

pub struct Track(String);

impl Drop for Track {
    fn drop(&mut self) {
        lock(tracked()).remove(&self.0);
    }
}

pub fn track(job: &str, profile: &str, conversation: Option<&str>, tool: &str) -> Track {
    lock(tracked()).insert(job.to_string(), Tracked { profile: profile.to_string(), conversation: conversation.map(|c| c.split(':').next().unwrap_or(c).to_string()), tool: tool.to_string() });
    Track(job.to_string())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolProgress {
    pub job: String,
    pub tool: String,
    pub session_id: Option<String>,
    pub stage: String,
    pub progress: f64,
}

pub fn progress<R: Runtime>(app: &AppHandle<R>, profile: &str, conversation: Option<&str>, tool: &str, job: &str, stage: &str, value: f64) {
    crate::alerts::emit_shown(app, profile, PROGRESS_EVENT, ToolProgress { job: job.to_string(), tool: tool.to_string(), session_id: conversation.map(str::to_string), stage: stage.to_string(), progress: value.clamp(0.0, 1.0) });
}

struct Raw {
    profile: String,
    event: String,
    value: Value,
    data: Option<Arc<UserData>>,
}

fn worker() -> &'static Mutex<mpsc::Sender<Raw>> {
    static WORKER: OnceLock<Mutex<mpsc::Sender<Raw>>> = OnceLock::new();
    WORKER.get_or_init(|| {
        let (tx, rx) = mpsc::channel::<Raw>();
        let _ = std::thread::Builder::new().name("blackshard-feed".into()).spawn(move || {
            while let Ok(raw) = rx.recv() {
                crate::kept::step_blocking("feed", &raw.profile, || of(&raw.profile).derive(&raw.event, &raw.value, raw.data.as_deref()));
            }
        });
        Mutex::new(tx)
    })
}

pub fn tap<R: Runtime, S: Serialize>(app: &AppHandle<R>, profile: Option<&str>, event: &str, payload: &S) {
    if !WATCHED.contains(&event) {
        return;
    }
    let Ok(value) = serde_json::to_value(payload) else { return };
    let state = app.try_state::<AppState>();
    let profiles: Vec<String> = match profile {
        Some(p) => vec![p.to_string()],
        None => {
            let job = value.get("job").and_then(Value::as_str).unwrap_or("");
            match lock(tracked()).get(job) {
                Some(t) => vec![t.profile.clone()],
                None if value.is_null() => state.as_ref().map(|s| s.open_runtimes().into_iter().map(|r| r.data.profile_id.clone()).collect()).unwrap_or_default(),
                None => crate::caller::profile().or_else(|| state.as_ref().and_then(|s| s.screen_profile_id())).into_iter().collect(),
            }
        }
    };
    let needs_data = event == crate::agent::subagents::PROGRESS_EVENT || event == crate::chat::MESSAGE_EVENT;
    let sender = lock(worker()).clone();
    for profile in profiles {
        let data = if needs_data { state.as_ref().and_then(|s| s.runtime(&profile)).map(|r| Arc::clone(&r.data)) } else { None };
        let _ = sender.send(Raw { profile, event: event.to_string(), value: value.clone(), data });
    }
}

fn cut(value: &Value) -> Value {
    match value {
        Value::String(s) if s.len() > MAX_TEXT => {
            let end = (0..=MAX_TEXT).rev().find(|i| s.is_char_boundary(*i)).unwrap_or(0);
            Value::String(format!("{}…", &s[..end]))
        }
        Value::Array(items) => Value::Array(items.iter().map(cut).collect()),
        Value::Object(map) => Value::Object(map.iter().map(|(k, v)| (k.clone(), cut(v))).collect()),
        other => other.clone(),
    }
}

fn s(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).map(str::to_string)
}

fn conversation_of(session: Option<String>) -> Option<String> {
    session.map(|s| s.split(':').next().unwrap_or(&s).to_string()).filter(|s| !s.is_empty())
}

fn resource_of(event: &str) -> Option<&'static str> {
    Some(match event {
        crate::agent::tasks::CHANGED_EVENT => "tasks",
        crate::agent::artifacts::CHANGED_EVENT => "artifacts",
        crate::agent::drawings::CHANGED_EVENT => "drawings",
        crate::agent::songs::CHANGED_EVENT => "songs",
        crate::agent::CHANGED_EVENT => "archive",
        crate::chat::SESSIONS_EVENT | crate::chat::SESSION_EVENT => "chats",
        crate::agent::triggers::CHANGED_EVENT => "triggers",
        crate::agent::proactive::CHANGED_EVENT => "proactive",
        _ => return None,
    })
}

fn asked_before(data: &UserData, session: &str, seq: i64) -> Option<(String, String, Value, i64)> {
    let conn = data.conn().ok()?;
    let (id, raw, at): (String, String, i64) = conn
        .query_row("SELECT id, content, seq FROM chat_messages WHERE session_id = ?1 AND role = 'user' AND seq < ?2 ORDER BY seq DESC LIMIT 1", rusqlite::params![session, seq], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .ok()?;
    let content: Value = serde_json::from_str(&raw).unwrap_or(Value::Null);
    Some((id, content.get("text").and_then(Value::as_str).unwrap_or("").to_string(), content.get("origin").cloned().unwrap_or(Value::Null), at))
}

fn real_result(result: &Value) -> Value {
    match result.as_str().and_then(|r| r.strip_prefix(crate::tools::EXTERNAL_NOTE)) {
        Some(rest) => json!(rest.trim_start_matches(['\n', ' '])),
        None => result.clone(),
    }
}

fn tool_names(blocks: &[Value]) -> Vec<String> {
    blocks.iter().filter(|b| b["type"] == "tool").filter_map(|b| s(b, "name")).collect()
}

fn final_text(blocks: &[Value]) -> String {
    blocks.iter().filter(|b| b["type"] == "text").filter_map(|b| s(b, "text")).collect::<Vec<_>>().join("\n\n")
}

fn block_state(b: &Value) -> String {
    format!("{}:{}:{}", b["type"].as_str().unwrap_or(""), b["status"].as_str().unwrap_or(""), b["text"].as_str().map(str::len).unwrap_or(0))
}

fn step_of(b: &Value, before: Option<&String>) -> Option<Value> {
    match b["type"].as_str()? {
        "tool" => {
            let status = b["status"].as_str().unwrap_or("running");
            if before.is_some_and(|old| old.starts_with("tool:") && !old.starts_with("tool:running")) {
                return None;
            }
            if status == "running" {
                if before.is_some() {
                    return None;
                }
                return Some(json!({ "action": "tool_started", "id": b["id"], "name": b["name"], "input": b["input"] }));
            }
            Some(json!({ "action": "tool_finished", "id": b["id"], "name": b["name"], "input": b["input"], "status": status, "result": real_result(&b["result"]) }))
        }
        "text" | "note" if before.is_none() => Some(json!({ "action": "text", "text": b["text"] })),
        "steer" if before.is_none() => Some(json!({ "action": "note", "from": b["from"], "text": b["text"] })),
        "message" if before.is_none() => Some(json!({ "action": "message", "text": b["text"] })),
        _ => None,
    }
}

impl Feed {
    fn push(&self, kind: &str, conversation: Option<String>, data: Value) {
        let item = Arc::new(Item { cursor: cursor(), at: crate::commands::now_ms(), kind: kind.to_string(), conversation, data: cut(&data) });
        {
            let mut items = lock(&self.items);
            items.push_back(Arc::clone(&item));
            while items.len() > CAPACITY {
                if let Some(old) = items.pop_front() {
                    self.dropped.store(old.cursor, Ordering::SeqCst);
                }
            }
        }
        let _ = self.tx.send(item);
    }

    pub fn subscribe(&self) -> tokio::sync::broadcast::Receiver<Arc<Item>> {
        self.tx.subscribe()
    }

    #[cfg(test)]
    pub fn listeners(&self) -> usize {
        self.tx.receiver_count()
    }

    pub fn latest(&self) -> u64 {
        lock(&self.items).back().map(|i| i.cursor).unwrap_or(0)
    }

    pub fn page(&self, after: u64, limit: usize, wanted: &dyn Fn(&Item) -> bool) -> Page {
        let limit = limit.clamp(1, MAX_PAGE);
        let items = lock(&self.items);
        let gap = after > 0 && after < self.dropped.load(Ordering::SeqCst);
        let start = items.partition_point(|i| i.cursor <= after);
        let mut events = Vec::new();
        let mut next = after;
        let mut more = false;
        for item in items.iter().skip(start) {
            if events.len() >= limit {
                more = true;
                break;
            }
            next = item.cursor;
            if wanted(item) {
                events.push(Arc::clone(item));
            }
        }
        if next == after && !more {
            next = items.back().map(|i| i.cursor.max(after)).unwrap_or(after);
        }
        Page { events, next_cursor: next, gap, more }
    }

    pub async fn wait(&self, after: u64, limit: usize, wanted: &(dyn Fn(&Item) -> bool + Sync), timeout: Duration) -> Page {
        let mut rx = self.subscribe();
        let first = self.page(after, limit, wanted);
        if !first.events.is_empty() || timeout.is_zero() {
            return first;
        }
        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            match tokio::time::timeout_at(deadline, rx.recv()).await {
                Ok(Ok(item)) if wanted(&item) => return self.page(after, limit, wanted),
                Ok(Ok(_)) | Ok(Err(tokio::sync::broadcast::error::RecvError::Lagged(_))) => {}
                _ => return self.page(after, limit, wanted),
            }
        }
    }

    fn changed(&self, resource: &str, id: Option<String>, conversation: Option<String>) {
        let key = format!("{resource}:{}:{}", id.as_deref().unwrap_or(""), conversation.as_deref().unwrap_or(""));
        {
            let mut seen = lock(&self.seen);
            let now = Instant::now();
            if seen.changes.get(&key).is_some_and(|at| now.duration_since(*at) < CHANGE_EVERY) {
                return;
            }
            seen.changes.insert(key, now);
            if seen.changes.len() > MAX_PAGE {
                seen.changes.retain(|_, at| now.duration_since(*at) < CHANGE_EVERY);
            }
        }
        self.push("resource.changed", conversation, json!({ "resource": resource, "id": id }));
    }

    pub(crate) fn derive(&self, event: &str, v: &Value, data: Option<&UserData>) {
        match event {
            crate::chat::MESSAGE_EVENT => self.message(v, data),
            crate::agent::subagents::PROGRESS_EVENT => self.helper(v, data),
            crate::agent::subagents::PARENT_EVENT => self.push("helper.message", conversation_of(s(v, "sessionId")), v.clone()),
            crate::agent::triggers::RUN_EVENT => {
                let kind = match v["status"].as_str().unwrap_or("") {
                    "running" => "trigger.started",
                    "done" => "trigger.finished",
                    "skipped" => "trigger.skipped",
                    _ => "trigger.failed",
                };
                self.push(kind, conversation_of(s(v, "sessionId")), v.clone());
            }
            crate::agent::proactive::RUN_EVENT => self.proactive(v),
            crate::tools::computer::jobs::EVENT => {
                let kind = if v["status"] == "running" { "shell.started" } else { "shell.exited" };
                self.push(kind, conversation_of(s(v, "sessionId")), v.clone());
            }
            crate::tools::computer::jobs::OUTPUT_EVENT => self.push("shell.output", conversation_of(s(v, "sessionId")), v.clone()),
            crate::imagegen::PROGRESS_EVENT | crate::musicgen::PROGRESS_EVENT => {
                let job = s(v, "job").unwrap_or_default();
                let (tool, conversation) = match lock(tracked()).get(&job) {
                    Some(t) => (t.tool.clone(), t.conversation.clone()),
                    None => (if event == crate::imagegen::PROGRESS_EVENT { "draw".to_string() } else { "compose".to_string() }, None),
                };
                self.push("tool.progress", conversation, json!({ "job": job, "tool": tool, "stage": v["stage"], "progress": v["progress"] }));
            }
            PROGRESS_EVENT => self.push("tool.progress", conversation_of(s(v, "sessionId")), json!({ "job": v["job"], "tool": v["tool"], "stage": v["stage"], "progress": v["progress"] })),
            crate::tools::hook::NOTE_EVENT => {
                let kind = format!("hook.{}", v["outcome"].as_str().unwrap_or("note"));
                self.push(&kind, conversation_of(s(v, "sessionId")), v.clone());
            }
            crate::tools::approval::EVENT => {
                let kind = if v["status"] == "pending" { "approval.waiting" } else { "approval.decided" };
                self.push(kind, conversation_of(s(v, "sessionId")), v.clone());
                self.changed("approvals", None, conversation_of(s(v, "sessionId")));
            }
            crate::tools::question::EVENT => {
                let kind = match v["status"].as_str().unwrap_or("") {
                    "pending" => "question.asked",
                    "answered" => "question.answered",
                    _ => "question.cancelled",
                };
                self.push(kind, conversation_of(s(v, "sessionId")), v.clone());
                self.changed("questions", None, conversation_of(s(v, "sessionId")));
            }
            other => {
                if let Some(resource) = resource_of(other) {
                    let id = s(v, "id");
                    let conversation = conversation_of(s(v, "sessionId")).or_else(|| if resource == "chats" { id.clone() } else { None });
                    self.changed(resource, id, conversation);
                }
            }
        }
    }

    fn message(&self, m: &Value, data: Option<&UserData>) {
        let Some(id) = s(m, "id") else { return };
        let conversation = conversation_of(s(m, "sessionId"));
        let status = s(m, "status").unwrap_or_default();
        let blocks: Vec<Value> = m.pointer("/content/blocks").and_then(Value::as_array).cloned().unwrap_or_default();
        let base = |extra: Value| {
            let mut out = json!({ "messageId": id, "role": m["role"], "specter": m["specter"] });
            if let (Value::Object(o), Value::Object(e)) = (&mut out, extra) {
                o.extend(e);
            }
            out
        };
        if m["role"] != "assistant" {
            let text = m.pointer("/content/text").and_then(Value::as_str).unwrap_or("").to_string();
            let mut seen = lock(&self.seen);
            if seen.messages.contains_key(&id) {
                return;
            }
            seen.messages.insert(id.clone(), MessageSeen { status: "done".into(), ..Default::default() });
            drop(seen);
            self.push("chat.message", conversation.clone(), base(json!({ "text": text, "origin": m.pointer("/content/origin"), "seq": m["seq"] })));
            self.changed("chat", Some(conversation.clone().unwrap_or_default()), conversation);
            return;
        }
        let mut out: Vec<(&str, Value)> = Vec::new();
        {
            let mut seen = lock(&self.seen);
            let fresh = !seen.messages.contains_key(&id);
            let entry = seen.messages.entry(id.clone()).or_default();
            if fresh {
                if status != "streaming" {
                    let text = final_text(&blocks);
                    entry.status = status.clone();
                    out.push(("chat.message", base(json!({ "text": text, "origin": m.pointer("/content/origin"), "seq": m["seq"], "status": status, "tools": tool_names(&blocks) }))));
                } else {
                    entry.status = "streaming".into();
                    if let Some(asked) = data.and_then(|d| asked_before(d, conversation.as_deref().unwrap_or(""), m["seq"].as_i64().unwrap_or(i64::MAX))) {
                        out.push(("chat.message", json!({ "messageId": asked.0, "role": "user", "text": asked.1, "origin": asked.2, "seq": asked.3 })));
                    }
                    out.push(("turn.started", base(json!({ "model": m["model"], "provider": m["provider"], "seq": m["seq"] }))));
                }
            }
            if entry.status == "streaming" {
                let closing = status != "streaming";
                let due = closing || entry.flushed.is_none_or(|at| at.elapsed() >= DELTA_EVERY);
                for (i, b) in blocks.iter().enumerate() {
                    match b["type"].as_str().unwrap_or("") {
                        "tool" => {
                            let tool_id = s(b, "id").unwrap_or_default();
                            let now = s(b, "status").unwrap_or_else(|| "running".into());
                            if now == "running" && b.get("inputPending").and_then(Value::as_bool) == Some(true) {
                                continue;
                            }
                            match entry.tools.get(&tool_id) {
                                None => {
                                    out.push(("tool.started", base(json!({ "toolId": tool_id, "name": b["name"], "input": b["input"] }))));
                                    if now != "running" {
                                        out.push(("tool.finished", base(json!({ "toolId": tool_id, "name": b["name"], "input": b["input"], "status": now, "result": real_result(&b["result"]) }))));
                                    }
                                    entry.tools.insert(tool_id, now);
                                }
                                Some(old) if old == "running" && now != "running" => {
                                    out.push(("tool.finished", base(json!({ "toolId": tool_id, "name": b["name"], "input": b["input"], "status": now, "result": real_result(&b["result"]) }))));
                                    entry.tools.insert(tool_id, now);
                                }
                                _ => {}
                            }
                        }
                        "text" | "note" if due => {
                            let text = b["text"].as_str().unwrap_or("");
                            let flushed = entry.texts.get(&i).copied().unwrap_or(0);
                            if text.len() > flushed && text.is_char_boundary(flushed) {
                                out.push(("text.delta", base(json!({ "block": i, "delta": &text[flushed..] }))));
                                entry.texts.insert(i, text.len());
                            } else if text.len() < flushed {
                                out.push(("text.delta", base(json!({ "block": i, "replace": true, "delta": text }))));
                                entry.texts.insert(i, text.len());
                            }
                        }
                        _ => {}
                    }
                }
                if due {
                    entry.flushed = Some(Instant::now());
                }
                if closing {
                    entry.status = status.clone();
                    out.push((
                        "turn.finished",
                        base(json!({ "status": status, "error": m["error"], "text": final_text(&blocks), "silent": m.pointer("/content/silent").and_then(Value::as_bool).unwrap_or(false), "usage": m["usage"], "tools": tool_names(&blocks) })),
                    ));
                }
            }
            if seen.messages.len() > MAX_PAGE {
                seen.messages.retain(|_, e| e.status == "streaming");
            }
        }
        let ended = out.iter().any(|(k, _)| *k == "turn.finished" || *k == "chat.message");
        for (kind, data) in out {
            self.push(kind, conversation.clone(), data);
        }
        if ended {
            self.changed("chat", Some(conversation.clone().unwrap_or_default()), conversation);
        }
    }

    fn helper(&self, v: &Value, data: Option<&UserData>) {
        let (Some(run), Some(index)) = (s(v, "runId"), v["index"].as_u64()) else { return };
        let key = format!("{run}:{index}");
        let conversation = conversation_of(s(v, "sessionId"));
        let status = s(v, "status").unwrap_or_default();
        let blocks: Vec<Value> = data
            .and_then(|d| d.conn().ok().and_then(|c| crate::agent::subagents::transcript(&c, &run, index as usize).ok().flatten()))
            .and_then(|t| t.blocks.as_array().cloned())
            .unwrap_or_default();
        let head = json!({ "runId": run, "index": index, "title": v["title"] });
        let with = |extra: Value| {
            let mut out = head.clone();
            if let (Value::Object(o), Value::Object(e)) = (&mut out, extra) {
                o.extend(e);
            }
            out
        };
        let mut out: Vec<(&str, Value)> = Vec::new();
        {
            let mut seen = lock(&self.seen);
            let entry = seen.helpers.entry(key).or_default();
            if entry.status != "running" && status == "running" {
                out.push(("helper.started", with(json!({ "prompt": v["prompt"], "resumed": !entry.status.is_empty() }))));
            }
            for (i, b) in blocks.iter().enumerate() {
                let now = block_state(b);
                let before = entry.blocks.get(i).cloned();
                if before.as_deref() == Some(now.as_str()) {
                    continue;
                }
                if let Some(step) = step_of(b, before.as_ref()) {
                    out.push(("helper.step", with(step)));
                }
                if i < entry.blocks.len() {
                    entry.blocks[i] = now;
                } else {
                    entry.blocks.push(now);
                }
            }
            if entry.status == "running" && status != "running" || (entry.status.is_empty() && status != "running") {
                out.push(("helper.finished", with(json!({ "status": status, "report": v["report"], "steps": v["steps"] }))));
            }
            entry.status = status;
        }
        for (kind, data) in out {
            self.push(kind, conversation.clone(), data);
        }
    }

    fn proactive(&self, v: &Value) {
        let Some(id) = s(v, "id") else { return };
        let status = s(v, "status").unwrap_or_default();
        let checks: Vec<Value> = v["checks"].as_array().cloned().unwrap_or_default();
        let mut out: Vec<(&str, Option<String>, Value)> = Vec::new();
        {
            let mut seen = lock(&self.seen);
            let entry = seen.runs.entry(id.clone()).or_default();
            if entry.status.is_empty() {
                out.push(("proactive.started", None, json!({ "runId": id, "startedAt": v["startedAt"] })));
            }
            for (ci, check) in checks.iter().enumerate() {
                let conversation = conversation_of(s(check, "sessionId"));
                if ci >= entry.checks.len() {
                    entry.checks.push((String::new(), Vec::new()));
                }
                let blocks: Vec<Value> = check["blocks"].as_array().cloned().unwrap_or_default();
                for (i, b) in blocks.iter().enumerate() {
                    let now = block_state(b);
                    let before = entry.checks[ci].1.get(i).cloned();
                    if before.as_deref() == Some(now.as_str()) {
                        continue;
                    }
                    if let Some(step) = step_of(b, before.as_ref()) {
                        let mut step = step;
                        step["runId"] = json!(id);
                        step["person"] = check["person"].clone();
                        out.push(("proactive.step", conversation.clone(), step));
                    }
                    if i < entry.checks[ci].1.len() {
                        entry.checks[ci].1[i] = now;
                    } else {
                        entry.checks[ci].1.push(now);
                    }
                }
                let check_status = s(check, "status").unwrap_or_default();
                if check_status != "running" && entry.checks[ci].0 != check_status {
                    out.push(("proactive.check", conversation.clone(), json!({ "runId": id, "person": check["person"], "status": check_status, "text": check["text"], "reason": check["reason"], "error": check["error"] })));
                }
                entry.checks[ci].0 = check_status;
            }
            if status != "running" && entry.status != status {
                let written: Vec<Value> = checks.iter().filter(|c| c["status"] == "spoke").map(|c| json!({ "person": c["person"], "conversation": c["sessionId"], "text": c["text"] })).collect();
                let silences: Vec<Value> = checks.iter().filter(|c| c["status"] == "silent").map(|c| json!({ "person": c["person"], "reason": c["reason"] })).collect();
                out.push(("proactive.finished", None, json!({ "runId": id, "outcome": status, "error": v["error"], "written": written, "silences": silences })));
            }
            entry.status = status;
            if seen.runs.len() > MAX_PAGE {
                seen.runs.retain(|_, r| r.status == "running");
            }
        }
        for (kind, conversation, data) in out {
            self.push(kind, conversation, data);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_turn_is_told_step_by_step_from_the_messages_the_app_shows() {
        let feed = Feed::default();
        let session = "s".repeat(32);
        let message = |status: &str, blocks: Value| json!({ "id": "m1", "sessionId": session, "role": "assistant", "status": status, "content": { "blocks": blocks } });
        feed.derive(crate::chat::MESSAGE_EVENT, &json!({ "id": "u1", "sessionId": session, "role": "user", "status": "done", "content": { "text": "Merhaba" } }), None);
        feed.derive(crate::chat::MESSAGE_EVENT, &message("streaming", json!([])), None);
        feed.derive(crate::chat::MESSAGE_EVENT, &message("streaming", json!([{ "type": "tool", "id": "t1", "name": "web_search", "input": { "query": "x" }, "status": "running" }])), None);
        feed.derive(crate::chat::MESSAGE_EVENT, &message("streaming", json!([{ "type": "note", "text": "bakıyorum" }, { "type": "tool", "id": "t1", "name": "web_search", "input": { "query": "x" }, "status": "done", "result": "ok" }, { "type": "text", "text": "Sel" }])), None);
        feed.derive(crate::chat::MESSAGE_EVENT, &message("done", json!([{ "type": "note", "text": "bakıyorum" }, { "type": "tool", "id": "t1", "name": "web_search", "input": { "query": "x" }, "status": "done", "result": "ok" }, { "type": "text", "text": "Selam!" }])), None);
        let page = feed.page(0, 100, &|_| true);
        let kinds: Vec<&str> = page.events.iter().map(|e| e.kind.as_str()).collect();
        for kind in ["chat.message", "turn.started", "tool.started", "tool.finished", "text.delta", "turn.finished"] {
            assert!(kinds.contains(&kind), "{kind} missing from {kinds:?}");
        }
        let finished = page.events.iter().find(|e| e.kind == "turn.finished").unwrap();
        assert_eq!(finished.data["text"], "Selam!");
        assert_eq!(finished.conversation.as_deref(), Some(session.as_str()));
        let said: String = page.events.iter().filter(|e| e.kind == "text.delta" && e.data["block"] == 2).filter_map(|e| e.data["delta"].as_str()).collect();
        assert_eq!(said, "Selam!", "the deltas add up to the answer");
        assert_eq!(kinds.iter().filter(|k| **k == "tool.started").count(), 1, "a step is told once");
    }

    #[test]
    fn the_feed_pages_by_cursor_past_a_thousand_events_and_reports_a_gap() {
        let feed = Feed::default();
        for i in 0..1500 {
            feed.push("resource.changed", Some(if i % 2 == 0 { "a".into() } else { "b".into() }), json!({ "n": i }));
        }
        let mut after = 0;
        let mut seen = Vec::new();
        loop {
            let page = feed.page(after, 200, &|i| i.conversation.as_deref() == Some("a"));
            seen.extend(page.events.iter().map(|e| e.data["n"].as_i64().unwrap()));
            after = page.next_cursor;
            if !page.more {
                break;
            }
        }
        assert_eq!(seen.len(), 750);
        assert!(seen.windows(2).all(|w| w[1] == w[0] + 2), "in order, nothing twice");
        assert!(feed.page(after, 200, &|_| true).events.is_empty());
        for i in 0..CAPACITY {
            feed.push("x", None, json!(i));
        }
        assert!(feed.page(1, 10, &|_| true).gap, "a cursor older than what is kept says so");
    }
}
