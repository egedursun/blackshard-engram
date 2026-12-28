use std::collections::{HashMap, VecDeque};
use std::convert::Infallible;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::{from_fn_with_state, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use rmcp::model::{
    CallToolRequestParams, CallToolResult, ReadResourceRequestParams, ReadResourceResponse, ReadResourceResult, ResourceContents, ServerCapabilities,
    ServerConfig,
};
use rmcp::service::{RequestContext, RoleClient, RoleServer, RunningService};
use rmcp::transport::streamable_http_client::{StreamableHttpClientTransport, StreamableHttpClientTransportConfig};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::ServiceExt;
use serde_json::{json, Value};
use tokio::sync::{mpsc, oneshot, Notify};

#[derive(Clone, Debug)]
pub struct FakeKey {
    pub secret: String,
    pub key_id: String,
    pub person_id: Option<String>,
    pub name: String,
    pub revoked: bool,
    pub expired: bool,
}

#[derive(Clone, Debug)]
pub struct FakeTool {
    pub name: String,
    pub input: Value,
    pub result: String,
}

#[derive(Clone, Debug)]
pub enum Fail {
    Status {
        status: u16,
        code: &'static str,
        message: String,
        retry_after: Option<u64>,
    },
    ModelError {
        message: String,
        step_limit: bool,
    },
    Break,
}

#[derive(Clone, Debug)]
pub struct FakeFile {
    pub ext: String,
    pub mime: String,
    pub label: String,
    pub bytes: Vec<u8>,
}

type KeptFile = (String, String, Vec<u8>);

#[derive(Clone, Debug, Default)]
pub struct FakeChat {
    pub key_id: String,
    pub messages: Vec<Value>,
    pub offers: Vec<Value>,
    pub tracked: Vec<Value>,
    pub peer: String,
    pub name: String,
    pub room: Value,
    pub said: Vec<Value>,
}

#[derive(Clone, Default)]
pub struct FakeRobot {
    pub title: String,
    pub tools: Vec<FakeTool>,
    pub tell: Option<String>,
    pub report: String,
    pub status: Option<&'static str>,
    pub go: Option<Arc<Notify>>,
    pub hold: Option<Arc<Notify>>,
}

#[derive(Clone)]
pub struct FakeApproval {
    pub tool: usize,
    pub state: &'static str,
    pub gate: Option<Arc<Notify>>,
    pub suggestion: Option<String>,
}

#[derive(Clone, Default)]
pub struct FakeRun {
    pub run_id: String,
    pub robots: Vec<FakeRobot>,
    pub wait: bool,
}

#[derive(Clone)]
struct Helper {
    job: Value,
    running: bool,
}

#[derive(Clone, Default)]
pub struct Turn {
    pub answer: String,
    pub tools: Vec<FakeTool>,
    pub silent_hooks: bool,
    pub started: Option<Arc<Notify>>,
    pub hold: Option<Arc<Notify>>,
    pub pause: Option<Arc<Notify>>,
    pub fail: Option<Fail>,
    pub files: Vec<FakeFile>,
    pub ignore_stop: bool,
    pub late_tool: Option<FakeTool>,
    pub prompt_tokens: Option<u64>,
    pub run: Option<FakeRun>,
    pub resume: Vec<FakeRobot>,
    pub approvals: Vec<FakeApproval>,
    pub progress: Vec<(String, f64)>,
    pub progress_hold: Option<Arc<Notify>>,
    pub pictures: Vec<(usize, Vec<FakePicture>)>,
    pub holds: Vec<(usize, Arc<Notify>)>,
    pub stream: Option<(usize, u64)>,
}

#[derive(Clone, Debug)]
pub struct FakePicture {
    pub mime: String,
    pub bytes: Vec<u8>,
    pub width: Option<i64>,
    pub height: Option<i64>,
}

struct Asked {
    listed: Value,
    reply: oneshot::Sender<Value>,
}

type Client = RunningService<RoleClient, ()>;

#[derive(Debug)]
struct NoResume;

impl rmcp::transport::common::client_side_sse::SseRetryPolicy for NoResume {
    fn retry(&self, _times: usize) -> Option<Duration> {
        None
    }
}

struct Hooked {
    hooks: Client,
    tools: Client,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Voicing {
    Ready,
    NoModel,
    NoClone,
    Absent,
}

pub const SPOKEN_MS_PER_CHAR: i64 = 40;

pub fn spoken_wav(ms: i64) -> Vec<u8> {
    let rate: u32 = 16_000;
    let samples = (ms.max(0) as u64 * rate as u64 / 1000) as u32;
    let data = samples * 2;
    let mut out = Vec::with_capacity(44 + data as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&rate.to_le_bytes());
    out.extend_from_slice(&(rate * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data.to_le_bytes());
    out.resize(44 + data as usize, 0);
    out
}

#[derive(Clone, Debug, PartialEq)]
pub enum Hearing {
    Spoken,
    Text(String),
    NoModel,
    Absent,
}

struct Inner {
    keys: Mutex<Vec<FakeKey>>,
    hearing: Mutex<Hearing>,
    heard: Mutex<Vec<String>>,
    voicing: Mutex<Voicing>,
    said: Mutex<Vec<Value>>,
    turns: Mutex<VecDeque<Turn>>,
    hooked: Mutex<Option<Arc<Hooked>>>,
    silent_models: AtomicBool,
    locked: AtomicBool,
    rooms_fail: AtomicBool,
    agent: Mutex<Option<String>>,
    failing_events: Mutex<usize>,
    lost_files: AtomicBool,
    openai_off: AtomicBool,
    mcp_off: AtomicBool,
    blocker: Mutex<Option<&'static str>>,
    limited: Mutex<Option<u64>>,
    protocol: Mutex<Option<u64>>,
    models_asked: Mutex<Vec<bool>>,
    calls: Mutex<Vec<(String, Value, Value)>>,
    answers: Mutex<Vec<(String, Value, i64)>>,
    chats: Mutex<Vec<(Value, Value)>>,
    ran: AtomicUsize,
    files: Mutex<HashMap<String, (String, Vec<u8>)>>,
    gone: Mutex<Vec<(String, i64)>>,
    base: Mutex<String>,
    world_results: Mutex<Vec<(String, Value, Value, i64)>>,
    profile: Mutex<Value>,
    profile_reads: AtomicUsize,
    photo: Mutex<Option<Vec<u8>>>,
    photo_full: Mutex<Option<Vec<u8>>>,
    small_photo_only: AtomicBool,
    photo_reads: AtomicUsize,
    summary_turns: Mutex<VecDeque<Turn>>,
    wake_turns: Mutex<VecDeque<Turn>>,
    game_turns: Mutex<VecDeque<Turn>>,
    asked: Mutex<Vec<(String, Value, Value)>>,
    helpers: Mutex<HashMap<(String, i64), Helper>>,
    helper_change: Notify,
    made: Mutex<Vec<(String, Value)>>,
    feed: Mutex<Vec<Value>>,
    fed: Notify,
    file_asks: Mutex<Vec<(String, Option<String>)>>,
    feed_asks: Mutex<Vec<HashMap<String, String>>>,
    engram: Mutex<HashMap<String, FakeChat>>,
    collective_calls: Mutex<Vec<(String, String, Value)>>,
    agent_threads: Mutex<Vec<Value>>,
    people: Mutex<HashMap<String, Value>>,
    message_reads: AtomicUsize,
    engram_files: Mutex<HashMap<String, KeptFile>>,
    file_reads: Mutex<Vec<String>>,
    accept_gate: Mutex<Option<Arc<Notify>>>,
    controls: Mutex<Controls>,
    questions: Mutex<Vec<(String, Asked)>>,
    answered: Mutex<Vec<(String, Value)>>,
    deciding: Mutex<HashMap<String, oneshot::Sender<String>>>,
    decided: Mutex<Vec<(String, String, String)>>,
    approvals_old: AtomicBool,
    keep_alive_ms: AtomicU64,
}

#[derive(Clone)]
pub struct Fake {
    pub base_url: String,
    inner: Arc<Inner>,
}

pub fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn event(job: &Value, extra: Value) -> Value {
    let mut base = json!({ "event_id": uuid::Uuid::new_v4().to_string(), "at": now_iso(), "job": job });
    if let (Some(b), Some(e)) = (base.as_object_mut(), extra.as_object()) {
        b.extend(e.clone());
    }
    base
}

fn answer_of(result: &CallToolResult) -> Value {
    let text: String = result
        .content
        .iter()
        .filter_map(|c| c.as_text().map(|t| t.text.clone()))
        .collect::<Vec<_>>()
        .join("\n");
    serde_json::from_str(text.trim())
        .ok()
        .or_else(|| result.structured_content.clone())
        .unwrap_or(Value::Null)
}

fn expired() -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({ "error": { "message": "This API key has expired.", "type": "invalid_request_error", "param": null, "code": "expired_api_key" } })),
    )
        .into_response()
}

fn unauthorized() -> Response {
    (StatusCode::UNAUTHORIZED, Json(json!({ "error": { "message": "The key is missing, wrong or revoked.", "type": "invalid_request_error", "param": null, "code": "invalid_api_key" } }))).into_response()
}

fn missing() -> Response {
    (
        StatusCode::NOT_FOUND,
        Json(json!({ "error": { "message": "Not found.", "type": "invalid_request_error", "param": null, "code": "not_found" } })),
    )
        .into_response()
}

fn owner_only() -> Response {
    (
        StatusCode::FORBIDDEN,
        Json(json!({ "error": { "message": "Only the owner's key.", "type": "invalid_request_error", "param": null, "code": "owner_only" } })),
    )
        .into_response()
}

fn chat_of(inner: &Inner, headers: &HeaderMap, id: &str) -> Result<(FakeKey, FakeChat), Response> {
    let key = inner.key_of(headers).ok_or_else(unauthorized)?;
    let chat = inner
        .engram
        .lock()
        .unwrap()
        .get(id)
        .cloned()
        .filter(|c| c.key_id == key.key_id)
        .ok_or_else(missing)?;
    Ok((key, chat))
}

async fn chat_messages(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    axum::extract::Query(q): axum::extract::Query<HashMap<String, String>>,
) -> Response {
    let (_, chat) = match chat_of(&inner, &headers, &id) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    inner.message_reads.fetch_add(1, Ordering::SeqCst);
    let after: i64 = q.get("after_seq").and_then(|a| a.parse().ok()).unwrap_or(0);
    let limit: usize = q.get("limit").and_then(|a| a.parse().ok()).unwrap_or(50).clamp(1, 200);
    let later: Vec<Value> = chat.messages.iter().filter(|m| m["seq"].as_i64().unwrap_or(0) > after).cloned().collect();
    let more = later.len() > limit;
    let page: Vec<Value> = later.into_iter().take(limit).collect();
    let last = page.last().and_then(|m| m["seq"].as_i64()).unwrap_or(after);
    Json(json!({ "conversation": id, "messages": page, "more": more, "next_after_seq": last })).into_response()
}

async fn collective_conversations(State(inner): State<Arc<Inner>>, headers: HeaderMap, axum::extract::Path(id): axum::extract::Path<String>) -> Response {
    let (key, chat) = match chat_of(&inner, &headers, &id) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    let thread = json!({ "direction": "out", "peer": chat.peer, "conversation": format!("conv-{id}"), "kind": "a2a", "sessionId": id, "specters": ["expert"], "createdAt": 1 });
    let person = json!({ "peer": chat.peer, "name": chat.name, "photo": null, "saved": false, "blocked": false, "updatedAt": 1 });
    let specters = json!({ "expert": { "kind": "expert", "name": null }, "custom-law": { "kind": "custom", "name": "Hukuk danışmanı" } });
    if !chat.room.is_null() {
        return Json(json!({ "conversations": [], "owner": key.person_id.is_none(), "specters": specters })).into_response();
    }
    Json(json!({ "conversations": [{ "thread": thread, "person": person, "messages": chat.tracked }], "owner": key.person_id.is_none(), "specters": specters }))
        .into_response()
}

async fn collective_rooms(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    axum::extract::Query(q): axum::extract::Query<HashMap<String, String>>,
) -> Response {
    let (key, chat) = match chat_of(&inner, &headers, &id) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    inner.collective_calls.lock().unwrap().push((key.key_id, format!("rooms/{id}"), json!(q)));
    if inner.rooms_fail.load(Ordering::SeqCst) {
        return (
            StatusCode::CONFLICT,
            Json(json!({ "error": { "message": "The room couldn't be read.", "type": "invalid_request_error", "param": null, "code": "refused" } })),
        )
            .into_response();
    }
    let number = |k: &str| q.get(k).and_then(|v| v.parse::<i64>().ok());
    let limit = number("limit").unwrap_or(100).clamp(1, 200) as usize;
    let changed = number("changed_after");
    let changed_at = chat.tracked.iter().filter_map(|m| m["updatedAt"].as_i64()).fold(changed.unwrap_or(0), i64::max);
    if chat.room.is_null() {
        return Json(json!({ "rooms": [], "changedAt": changed_at })).into_response();
    }
    let seq = |l: &Value| l["seq"].as_i64().unwrap_or(0);
    let (said, before, after): (Vec<Value>, bool, bool) = match number("after_seq") {
        Some(a) => {
            let newer: Vec<Value> = chat.said.iter().filter(|l| seq(l) > a).cloned().collect();
            (newer.iter().take(limit).cloned().collect(), false, newer.len() > limit)
        }
        None => {
            let older: Vec<Value> = chat.said.iter().filter(|l| number("before_seq").is_none_or(|b| seq(l) < b)).cloned().collect();
            let start = older.len().saturating_sub(limit);
            (older[start..].to_vec(), start > 0, false)
        }
    };
    let messages: Vec<Value> = chat
        .tracked
        .iter()
        .filter(|m| changed.is_none_or(|c| m["updatedAt"].as_i64().unwrap_or(0) >= c))
        .cloned()
        .collect();
    let spent: i64 = chat.tracked.iter().filter_map(|m| m["chargedMicro"].as_i64()).sum();
    let mut room = chat.room.clone();
    room["messages"] = json!(messages);
    room["said"] = json!(said);
    room["moreBefore"] = json!(before);
    room["moreAfter"] = json!(after);
    room["spentMicro"] = json!(spent);
    Json(json!({ "rooms": [room], "changedAt": changed_at })).into_response()
}

async fn collective_offers(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    axum::extract::Query(q): axum::extract::Query<HashMap<String, String>>,
) -> Response {
    let id = q.get("conversation").cloned().unwrap_or_default();
    match chat_of(&inner, &headers, &id) {
        Ok((_, chat)) => Json(json!({ "offers": chat.offers })).into_response(),
        Err(refused) => refused,
    }
}

fn chat_with_offer(inner: &Inner, headers: &HeaderMap, offer: &str) -> Result<(FakeKey, String), Response> {
    let key = inner.key_of(headers).ok_or_else(unauthorized)?;
    let found = inner
        .engram
        .lock()
        .unwrap()
        .iter()
        .find(|(_, c)| c.key_id == key.key_id && c.offers.iter().any(|o| o["id"] == offer))
        .map(|(id, _)| id.clone())
        .ok_or_else(missing)?;
    Ok((key, found))
}

async fn collective_offer(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    axum::extract::Path((id, verb)): axum::extract::Path<(String, String)>,
) -> Response {
    if verb == "withdraw" {
        return agent_withdraw(&inner, &headers, &id);
    }
    let (key, chat) = match chat_with_offer(&inner, &headers, &id) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    inner
        .collective_calls
        .lock()
        .unwrap()
        .push((key.key_id.clone(), format!("offers/{id}/{verb}"), json!({})));
    let gate = inner.accept_gate.lock().unwrap().clone();
    if let (Some(gate), "accept") = (gate, verb.as_str()) {
        gate.notified().await;
    }
    let mut engram = inner.engram.lock().unwrap();
    let Some(offer) = engram.get_mut(&chat).and_then(|c| c.offers.iter_mut().find(|o| o["id"] == id.as_str())) else {
        return missing();
    };
    if offer["state"] != "open" {
        return (
            StatusCode::CONFLICT,
            Json(json!({ "error": { "message": "This offer isn't open.", "type": "invalid_request_error", "param": null, "code": "not_open" } })),
        )
            .into_response();
    }
    offer["state"] = json!(if verb == "accept" { "accepted" } else { "declined" });
    Json(json!({ "offer": offer.clone() })).into_response()
}

async fn collective_message(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    axum::extract::Path((id, verb)): axum::extract::Path<(String, String)>,
    Json(body): Json<Value>,
) -> Response {
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    let mut engram = inner.engram.lock().unwrap();
    let Some(tracked) = engram
        .values_mut()
        .filter(|c| c.key_id == key.key_id)
        .find_map(|c| c.tracked.iter_mut().find(|t| t["id"] == id.as_str()))
    else {
        return missing();
    };
    if verb == "rate" {
        tracked["rating"] = body["score"].clone();
        tracked["ratingState"] = json!("pending");
        tracked["ratingBy"] = json!("owner");
    } else {
        tracked["state"] = json!("cancelled");
    }
    let message = tracked.clone();
    drop(engram);
    inner.collective_calls.lock().unwrap().push((key.key_id, format!("messages/{id}/{verb}"), body));
    Json(json!({ "message": message })).into_response()
}

async fn collective_report(State(inner): State<Arc<Inner>>, headers: HeaderMap, Json(body): Json<Value>) -> Response {
    let id = body["conversation"].as_str().unwrap_or("").to_string();
    let (key, _) = match chat_of(&inner, &headers, &id) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    inner.collective_calls.lock().unwrap().push((key.key_id, "report".into(), body));
    Json(json!({ "reference": "R-1", "verified": 0 })).into_response()
}

async fn collective_letters(State(inner): State<Arc<Inner>>, headers: HeaderMap, axum::extract::Path(id): axum::extract::Path<String>) -> Response {
    match chat_of(&inner, &headers, &id) {
        Ok(_) => Json(json!({ "letters": [{ "id": "l1", "text": "Merhaba", "files": [], "signed": true, "receivedAt": 1 }] })).into_response(),
        Err(refused) => refused,
    }
}

async fn collective_block(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    axum::extract::Path(peer): axum::extract::Path<String>,
    Json(body): Json<Value>,
) -> Response {
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    if key.person_id.is_some() {
        return owner_only();
    }
    inner
        .collective_calls
        .lock()
        .unwrap()
        .push((key.key_id, format!("people/{peer}/block"), body.clone()));
    Json(json!({ "peer": peer, "blocked": body["blocked"].as_bool().unwrap_or(true) })).into_response()
}

async fn collective_person(State(inner): State<Arc<Inner>>, headers: HeaderMap, axum::extract::Path(peer): axum::extract::Path<String>) -> Response {
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    inner.collective_calls.lock().unwrap().push((key.key_id, format!("people/{peer}"), Value::Null));
    match inner.people.lock().unwrap().get(&peer) {
        Some(found) => Json(found.clone()).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": { "message": "not found" } }))).into_response(),
    }
}

async fn collective_search(State(inner): State<Arc<Inner>>, headers: HeaderMap, Json(body): Json<Value>) -> Response {
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    inner.collective_calls.lock().unwrap().push((key.key_id, "search".into(), body.clone()));
    let page = body["page"].as_u64().unwrap_or(0);
    Json(json!({ "total": 40, "partial": false, "criteria": 1, "page": page + 1, "pages": 3, "people": [{ "id": "e".repeat(32), "name": format!("Sayfa {}", page + 1), "prestige": "new", "specters": [], "matched_fields": [], "card_quotes": [], "criteria_met": 1 }] })).into_response()
}

async fn collective_inspect(State(inner): State<Arc<Inner>>, headers: HeaderMap, Json(body): Json<Value>) -> Response {
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    inner.collective_calls.lock().unwrap().push((key.key_id, "inspect".into(), body.clone()));
    let people: Vec<Value> = body["ids"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|id| json!({ "id": id, "found": true, "name": "Ayşe", "specters": [{ "id": "s1", "kind": "expert", "card": "## Kariyer\nŞef." }] }))
        .collect();
    Json(json!({ "people": people, "extra": "kept out" })).into_response()
}

fn agent_withdraw(inner: &Inner, headers: &HeaderMap, id: &str) -> Response {
    let Some(key) = inner.key_of(headers) else { return unauthorized() };
    if key.person_id.is_some() {
        return owner_only();
    }
    inner
        .collective_calls
        .lock()
        .unwrap()
        .push((key.key_id, format!("offers/{id}/withdraw"), json!({})));
    let mut threads = inner.agent_threads.lock().unwrap();
    let Some(offer) = threads
        .iter_mut()
        .flat_map(|t| t["offers"].as_array_mut().into_iter().flatten())
        .find(|o| o["id"] == id)
    else {
        return missing();
    };
    if offer["state"] != "open" {
        return (
            StatusCode::CONFLICT,
            Json(json!({ "error": { "message": "This offer isn't open.", "type": "invalid_request_error", "param": null, "code": "not_open" } })),
        )
            .into_response();
    }
    offer["state"] = json!("withdrawn");
    Json(json!({ "offer": offer.clone() })).into_response()
}

async fn collective_agent_threads(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    if key.person_id.is_some() {
        return owner_only();
    }
    inner.collective_calls.lock().unwrap().push((key.key_id, "agent-threads".into(), Value::Null));
    let threads: Vec<Value> = inner
        .agent_threads
        .lock()
        .unwrap()
        .iter()
        .map(|t| json!({ "thread": t["thread"], "person": t["person"], "messages": t["messages"], "offers": t["offers"] }))
        .collect();
    Json(json!({ "threads": threads, "specters": {} })).into_response()
}

async fn collective_agent_thread(State(inner): State<Arc<Inner>>, headers: HeaderMap, axum::extract::Path(session): axum::extract::Path<String>) -> Response {
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    if key.person_id.is_some() {
        return owner_only();
    }
    inner
        .collective_calls
        .lock()
        .unwrap()
        .push((key.key_id, format!("agent-threads/{session}"), Value::Null));
    match inner
        .agent_threads
        .lock()
        .unwrap()
        .iter()
        .find(|t| t["thread"]["sessionId"] == session.as_str())
    {
        Some(t) => Json(t.clone()).into_response(),
        None => missing(),
    }
}

async fn collective_settings(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    if key.person_id.is_some() {
        return owner_only();
    }
    Json(json!({ "payLimitMicro": 2_000_000 })).into_response()
}

fn chunk(delta: Value, finish: Value) -> String {
    let body = json!({ "id": "chatcmpl-fake", "object": "chat.completion.chunk", "created": 1764900000, "model": "blackshard", "choices": [{ "index": 0, "delta": delta, "finish_reason": finish }] });
    format!("data: {body}\n\n")
}

async fn send_text(tx: &mpsc::UnboundedSender<String>, text: &str, stream: Option<(usize, u64)>) {
    let Some((size, gap)) = stream.filter(|(size, _)| *size > 0) else {
        let _ = tx.send(chunk(json!({ "content": text }), Value::Null));
        return;
    };
    let chars: Vec<char> = text.chars().collect();
    for piece in chars.chunks(size) {
        let _ = tx.send(chunk(json!({ "content": piece.iter().collect::<String>() }), Value::Null));
        tokio::time::sleep(Duration::from_millis(gap)).await;
    }
}

impl Inner {
    fn key_of(&self, headers: &HeaderMap) -> Option<FakeKey> {
        let presented = headers.get("authorization")?.to_str().ok()?.strip_prefix("Bearer ")?.to_string();
        self.keys
            .lock()
            .unwrap()
            .iter()
            .find(|k| k.secret == presented && !k.revoked && !k.expired)
            .cloned()
    }

    fn expired_key(&self, headers: &HeaderMap) -> bool {
        let presented = headers
            .get("authorization")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .unwrap_or("");
        self.keys.lock().unwrap().iter().any(|k| k.secret == presented && !k.revoked && k.expired)
    }
}

async fn file(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    axum::extract::Path(name): axum::extract::Path<String>,
    axum::extract::RawQuery(query): axum::extract::RawQuery,
) -> Response {
    let signed = query.unwrap_or_default().contains("sig=");
    if !signed && inner.key_of(&headers).is_none() {
        return unauthorized();
    }
    let range = headers.get("range").and_then(|v| v.to_str().ok()).map(str::to_string);
    inner.file_asks.lock().unwrap().push((name.clone(), range));
    let owned = inner.engram_files.lock().unwrap().get(&name).cloned();
    if let Some((key_id, mime, bytes)) = owned {
        let mine = inner.key_of(&headers).is_some_and(|k| k.key_id == key_id);
        if !mine {
            return missing();
        }
        inner.file_reads.lock().unwrap().push(name);
        return ([("content-type", mime)], bytes).into_response();
    }
    let kept = (!inner.lost_files.load(Ordering::SeqCst))
        .then(|| inner.files.lock().unwrap().get(&name).cloned())
        .flatten();
    match kept {
        Some((mime, bytes)) => ([("content-type", mime)], bytes).into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": { "message": "No such file.", "type": "invalid_request_error", "param": null, "code": "file_not_found" } })),
        )
            .into_response(),
    }
}

const FEED_PAGE: usize = 200;

fn feed_page(feed: &[Value], after: u64, limit: usize, kinds: &[String], conversation: Option<&str>) -> Value {
    let cursor = |e: &Value| e["cursor"].as_str().and_then(|c| c.parse::<u64>().ok()).unwrap_or(0);
    let wanted = |e: &Value| {
        let kind = e["kind"].as_str().unwrap_or("");
        let family = kind.split('.').next().unwrap_or(kind);
        let kind_ok = kinds.is_empty() || kinds.iter().any(|k| k == kind || k == family);
        let conversation_ok = conversation.is_none_or(|c| e["conversation"].as_str() == Some(c));
        kind_ok && conversation_ok
    };
    let mut events = Vec::new();
    let mut next = after;
    let mut more = false;
    for item in feed.iter().filter(|e| cursor(e) > after) {
        if events.len() >= limit {
            more = true;
            break;
        }
        next = cursor(item);
        if wanted(item) {
            events.push(item.clone());
        }
    }
    if next == after && !more {
        next = feed.last().map(|e| cursor(e).max(after)).unwrap_or(after);
    }
    json!({ "events": events, "next_cursor": next.to_string(), "more": more, "gap": false })
}

async fn events(State(inner): State<Arc<Inner>>, headers: HeaderMap, axum::extract::Query(q): axum::extract::Query<HashMap<String, String>>) -> Response {
    if inner.key_of(&headers).is_none() {
        return unauthorized();
    }
    inner.feed_asks.lock().unwrap().push(q.clone());
    let failing = {
        let mut left = inner.failing_events.lock().unwrap();
        let fail = *left > 0;
        *left = left.saturating_sub(1);
        fail
    };
    if failing {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": { "message": "busy", "code": "unavailable" } })),
        )
            .into_response();
    }
    let after: u64 = q.get("after").or_else(|| q.get("cursor")).and_then(|a| a.parse().ok()).unwrap_or(0);
    let limit = q.get("limit").and_then(|l| l.parse::<usize>().ok()).unwrap_or(FEED_PAGE).clamp(1, FEED_PAGE);
    let kinds: Vec<String> = q
        .get("kinds")
        .map(|k| k.split(',').map(str::trim).filter(|k| !k.is_empty()).map(str::to_string).collect())
        .unwrap_or_default();
    let conversation = q.get("conversation").map(String::as_str).filter(|c| !c.is_empty());
    let wait = q.get("wait").and_then(|w| w.parse::<u64>().ok()).unwrap_or(0).min(30);
    let deadline = tokio::time::Instant::now() + Duration::from_secs(wait);
    loop {
        let fed = inner.fed.notified();
        let page = feed_page(&inner.feed.lock().unwrap(), after, limit, &kinds, conversation);
        let empty = page["events"].as_array().is_none_or(Vec::is_empty);
        if !empty || tokio::time::Instant::now() >= deadline {
            return Json(page).into_response();
        }
        let _ = tokio::time::timeout_at(deadline, fed).await;
    }
}

fn work_of(key: &FakeKey) -> String {
    format!("work-{}", key.key_id)
}

async fn questions(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    let mine = work_of(&key);
    let listed: Vec<Value> = inner
        .questions
        .lock()
        .unwrap()
        .iter()
        .map(|(_, a)| a.listed.clone())
        .filter(|q| q["conversation"] == mine.as_str())
        .collect();
    Json(json!({ "questions": listed, "next_offset": null })).into_response()
}

async fn answer_question(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    Json(body): Json<Value>,
) -> Response {
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    let missing = || {
        (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": { "message": "No such question.", "type": "invalid_request_error", "param": null, "code": "not_found" } })),
        )
            .into_response()
    };
    let mut all = inner.questions.lock().unwrap();
    let Some(at) = all.iter().position(|(qid, a)| *qid == id && a.listed["conversation"] == work_of(&key).as_str()) else {
        return missing();
    };
    let count = all[at].1.listed["questions"].as_array().map(Vec::len).unwrap_or(0);
    let answers = body.get("answers").and_then(Value::as_array).cloned().unwrap_or_default();
    if answers.len() != count {
        return (
            StatusCode::BAD_REQUEST,
            Json(
                json!({ "error": { "message": "Every question needs an answer.", "type": "invalid_request_error", "param": null, "code": "invalid_answer" } }),
            ),
        )
            .into_response();
    }
    let (_, asked) = all.remove(at);
    drop(all);
    let conversation = asked.listed["conversation"].clone();
    inner.answered.lock().unwrap().push((id.clone(), body.clone()));
    let _ = asked.reply.send(body);
    Json(json!({ "answered": true, "question": id, "conversation": conversation })).into_response()
}

async fn state(
    State(inner): State<Arc<Inner>>,
    headers: HeaderMap,
    axum::extract::Path(kind): axum::extract::Path<String>,
    axum::extract::Query(page): axum::extract::Query<HashMap<String, String>>,
) -> Response {
    if inner.key_of(&headers).is_none() {
        return unauthorized();
    }
    let offset = page.get("offset").and_then(|v| v.parse::<usize>().ok()).unwrap_or(0);
    let limit = page.get("limit").and_then(|v| v.parse::<usize>().ok()).unwrap_or(100).clamp(1, 200);
    let caller = inner.key_of(&headers).map(|k| k.key_id).unwrap_or_default();
    let all: Vec<Value> = inner
        .made
        .lock()
        .unwrap()
        .iter()
        .rev()
        .filter(|(k, _)| *k == kind)
        .map(|(_, v)| {
            let mut v = v.clone();
            v["own"] = json!(v["ownerKey"].as_str() == Some(caller.as_str()));
            v
        })
        .collect();
    let total = all.len();
    let items: Vec<Value> = all.into_iter().skip(offset).take(limit).collect();
    let shown = offset + items.len();
    Json(json!({ "kind": kind, "items": items, "total": total, "next_offset": (shown < total).then_some(shown) })).into_response()
}

async fn transcriptions(State(inner): State<Arc<Inner>>, headers: HeaderMap, body: axum::body::Bytes) -> Response {
    if inner.key_of(&headers).is_none() {
        return unauthorized();
    }
    let hearing = inner.hearing.lock().unwrap().clone();
    if hearing == Hearing::Absent {
        return (axum::http::StatusCode::NOT_FOUND, "").into_response();
    }
    let form = String::from_utf8_lossy(&body).to_string();
    let has_file = form.contains("name=\"file\"");
    inner.heard.lock().unwrap().push(form.clone());
    match hearing {
        _ if !has_file => (
            axum::http::StatusCode::BAD_REQUEST,
            Json(json!({ "error": { "type": "invalid_request_error", "code": "invalid_audio", "message": "no audio" } })),
        )
            .into_response(),
        Hearing::NoModel => (
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": { "type": "server_error", "code": "speech_model_missing", "message": "The speech model is not installed." } })),
        )
            .into_response(),
        Hearing::Text(text) => Json(json!({ "text": text })).into_response(),
        Hearing::Spoken => Json(
            json!({ "text": if form.contains("name=\"language\"\r\n\r\nen") { "There's a meeting tomorrow morning" } else { "Yarın sabah toplantı var" } }),
        )
        .into_response(),
        Hearing::Absent => (axum::http::StatusCode::NOT_FOUND, "").into_response(),
    }
}

fn voice_refusal(voicing: Voicing) -> Option<Response> {
    match voicing {
        Voicing::Ready => None,
        Voicing::Absent => Some((axum::http::StatusCode::NOT_FOUND, "").into_response()),
        Voicing::NoModel => Some(
            (
                axum::http::StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({ "error": { "type": "server_error", "code": "voice_model_missing", "message": "The voice model is not installed." } })),
            )
                .into_response(),
        ),
        Voicing::NoClone => Some(
            (
                axum::http::StatusCode::CONFLICT,
                Json(json!({ "error": { "type": "invalid_request_error", "code": "no_voice_clone", "message": "There is no voice clone." } })),
            )
                .into_response(),
        ),
    }
}

async fn voice_state(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    if inner.key_of(&headers).is_none() {
        return unauthorized();
    }
    let voicing = *inner.voicing.lock().unwrap();
    match voicing {
        Voicing::Absent => (axum::http::StatusCode::NOT_FOUND, "").into_response(),
        Voicing::Ready => Json(json!({ "ready": true, "code": null })).into_response(),
        Voicing::NoModel => Json(json!({ "ready": false, "code": "voice_model_missing" })).into_response(),
        Voicing::NoClone => Json(json!({ "ready": false, "code": "no_voice_clone" })).into_response(),
    }
}

async fn speech(State(inner): State<Arc<Inner>>, headers: HeaderMap, body: axum::body::Bytes) -> Response {
    if inner.key_of(&headers).is_none() {
        return unauthorized();
    }
    let voicing = *inner.voicing.lock().unwrap();
    if let Some(refused) = voice_refusal(voicing) {
        return refused;
    }
    let asked: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
    inner.said.lock().unwrap().push(asked.clone());
    let chars = asked["input"].as_str().unwrap_or("").chars().count() as i64;
    ([(axum::http::header::CONTENT_TYPE, "audio/wav")], spoken_wav(chars * SPOKEN_MS_PER_CHAR)).into_response()
}

async fn models(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    if inner.silent_models.load(Ordering::SeqCst) {
        tokio::time::sleep(Duration::from_secs(3600)).await;
    }
    inner.models_asked.lock().unwrap().push(headers.contains_key("authorization"));
    if inner.expired_key(&headers) {
        return expired();
    }
    let Some(_) = inner.key_of(&headers) else { return unauthorized() };
    if let Some(seconds) = *inner.limited.lock().unwrap() {
        let mut response = (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": { "message": "Too many requests.", "type": "requests", "param": null, "code": "rate_limit_exceeded" } })),
        )
            .into_response();
        response.headers_mut().insert("retry-after", seconds.to_string().parse().unwrap());
        return response;
    }
    let mut list = json!({ "object": "list", "data": [{ "id": "blackshard", "object": "model", "created": 1764900000, "owned_by": "blackshard" }] });
    if let Some(blocker) = *inner.blocker.lock().unwrap() {
        list["blocker"] = json!(blocker);
    }
    Json(list).into_response()
}

#[derive(Clone)]
struct ProfileServer {
    inner: Arc<Inner>,
}

impl rmcp::ServerHandler for ProfileServer {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_resources().build())
    }

    async fn read_resource(&self, request: ReadResourceRequestParams, _context: RequestContext<RoleServer>) -> Result<ReadResourceResponse, rmcp::ErrorData> {
        let full = request.uri == crate::rules::PROFILE_PHOTO_FULL_URI;
        if full && self.inner.small_photo_only.load(Ordering::SeqCst) {
            return Err(rmcp::ErrorData::resource_not_found("unknown resource", None));
        }
        if full || request.uri == crate::rules::PROFILE_PHOTO_URI {
            let kept = if full { &self.inner.photo_full } else { &self.inner.photo };
            let Some(bytes) = kept.lock().unwrap().clone() else {
                return Err(rmcp::ErrorData::resource_not_found("no photo", None));
            };
            self.inner.photo_reads.fetch_add(1, Ordering::SeqCst);
            let blob = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, bytes);
            return Ok(ReadResourceResult::new(vec![ResourceContents::blob(blob, request.uri.to_string()).with_mime_type("image/jpeg")]).into());
        }
        if request.uri != crate::rules::PROFILE_URI {
            return Err(rmcp::ErrorData::resource_not_found("unknown resource", None));
        }
        self.inner.profile_reads.fetch_add(1, Ordering::SeqCst);
        let text = serde_json::to_string_pretty(&*self.inner.profile.lock().unwrap()).unwrap_or_default();
        Ok(ReadResourceResult::new(vec![ResourceContents::text(text, crate::rules::PROFILE_URI)]).into())
    }
}

async fn keyed(State(inner): State<Arc<Inner>>, request: axum::extract::Request, next: Next) -> Response {
    if inner.key_of(request.headers()).is_none() {
        return unauthorized();
    }
    next.run(request).await
}

async fn services(State(inner): State<Arc<Inner>>, request: axum::extract::Request, next: Next) -> Response {
    let agent = request
        .headers()
        .get(axum::http::header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    *inner.agent.lock().unwrap() = agent;
    if inner.locked.load(Ordering::SeqCst) {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": { "message": "No one is signed in to this profile.", "type": "server_error", "param": null, "code": "signed_out" } })),
        )
            .into_response();
    }
    let path = request.uri().path();
    let off = (path.starts_with("/v1/") && inner.openai_off.load(Ordering::SeqCst)) || (path == crate::rules::MCP_PATH && inner.mcp_off.load(Ordering::SeqCst));
    if off {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": { "message": "Not found.", "type": "invalid_request_error", "param": null, "code": "not_found" } })),
        )
            .into_response();
    }
    next.run(request).await
}

async fn completions(State(inner): State<Arc<Inner>>, headers: HeaderMap, Json(body): Json<Value>) -> Response {
    if inner.expired_key(&headers) {
        return expired();
    }
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    let mut owner = json!({ "type": "key", "key_id": key.key_id, "name": key.name });
    if let Some(person) = &key.person_id {
        owner["person_id"] = json!(person);
    }
    let mut job = json!({ "id": uuid::Uuid::new_v4().to_string(), "source": "api", "owner": owner, "conversation_id": format!("work-{}", key.key_id) });
    if let Some(metadata) = body.get("metadata").filter(|m| m.is_object()) {
        job["metadata"] = metadata.clone();
    }
    let kind = body.pointer("/metadata/world_kind").and_then(Value::as_str).unwrap_or("").to_string();
    let turn = match kind.as_str() {
        "summary" => {
            let n = inner.asked.lock().unwrap().iter().filter(|(k, _, _)| k == "summary").count() + 1;
            inner.asked.lock().unwrap().push((kind.clone(), body, job.clone()));
            inner.summary_turns.lock().unwrap().pop_front().unwrap_or_else(|| Turn {
                answer: format!("Özet {n}"),
                ..Turn::default()
            })
        }
        "wake" => {
            inner.asked.lock().unwrap().push((kind.clone(), body, job.clone()));
            inner.wake_turns.lock().unwrap().pop_front().unwrap_or_default()
        }
        "game" => {
            inner.asked.lock().unwrap().push((kind.clone(), body, job.clone()));
            inner.game_turns.lock().unwrap().pop_front().unwrap_or_default()
        }
        _ => {
            inner.chats.lock().unwrap().push((body, job.clone()));
            inner.turns.lock().unwrap().pop_front().unwrap_or_else(|| Turn {
                answer: "Merhaba".into(),
                ..Turn::default()
            })
        }
    };
    if let Some(Fail::Status {
        status,
        code,
        message,
        retry_after,
    }) = &turn.fail
    {
        let mut response = (
            StatusCode::from_u16(*status).unwrap(),
            Json(json!({ "error": { "message": message, "type": "server_error", "param": null, "code": code } })),
        )
            .into_response();
        if let Some(seconds) = retry_after {
            response.headers_mut().insert("retry-after", seconds.to_string().parse().unwrap());
        }
        return response;
    }
    let (tx, rx) = mpsc::unbounded_channel::<String>();
    let fake = Fake {
        base_url: String::new(),
        inner: Arc::clone(&inner),
    };
    let every = Duration::from_millis(inner.keep_alive_ms.load(Ordering::SeqCst));
    tokio::spawn(async move {
        let alive = tx.clone();
        let playing = fake.play(job, turn, tx);
        tokio::pin!(playing);
        loop {
            tokio::select! {
                _ = &mut playing => break,
                _ = tokio::time::sleep(every) => {
                    let _ = alive.send(": keep-alive\n\n".to_string());
                }
            }
        }
    });
    let stream = futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|line| (Ok::<_, Infallible>(line), rx)) });
    Response::builder()
        .header("content-type", "text/event-stream")
        .body(Body::from_stream(stream))
        .unwrap()
}

impl Fake {
    pub async fn start() -> Fake {
        let inner = Arc::new(Inner {
            keys: Mutex::new(Vec::new()),
            hearing: Mutex::new(Hearing::Spoken),
            heard: Mutex::new(Vec::new()),
            voicing: Mutex::new(Voicing::Ready),
            said: Mutex::new(Vec::new()),
            turns: Mutex::new(VecDeque::new()),
            hooked: Mutex::new(None),
            silent_models: AtomicBool::new(false),
            locked: AtomicBool::new(false),
            rooms_fail: AtomicBool::new(false),
            agent: Mutex::new(None),
            failing_events: Mutex::new(0),
            lost_files: AtomicBool::new(false),
            openai_off: AtomicBool::new(false),
            mcp_off: AtomicBool::new(false),
            blocker: Mutex::new(None),
            limited: Mutex::new(None),
            protocol: Mutex::new(Some(crate::rules::RULES.hook_protocol)),
            models_asked: Mutex::new(Vec::new()),
            calls: Mutex::new(Vec::new()),
            answers: Mutex::new(Vec::new()),
            chats: Mutex::new(Vec::new()),
            ran: AtomicUsize::new(0),
            files: Mutex::new(HashMap::new()),
            gone: Mutex::new(Vec::new()),
            base: Mutex::new(String::new()),
            world_results: Mutex::new(Vec::new()),
            profile: Mutex::new(json!({ "name": "Deniz", "birthDate": "1990-04-02", "gender": "female", "language": "tr", "textIndex": "deniz-text" })),
            profile_reads: AtomicUsize::new(0),
            photo: Mutex::new(None),
            photo_full: Mutex::new(None),
            small_photo_only: AtomicBool::new(false),
            photo_reads: AtomicUsize::new(0),
            summary_turns: Mutex::new(VecDeque::new()),
            wake_turns: Mutex::new(VecDeque::new()),
            game_turns: Mutex::new(VecDeque::new()),
            asked: Mutex::new(Vec::new()),
            helpers: Mutex::new(HashMap::new()),
            helper_change: Notify::new(),
            made: Mutex::new(Vec::new()),
            feed: Mutex::new(Vec::new()),
            fed: Notify::new(),
            file_asks: Mutex::new(Vec::new()),
            feed_asks: Mutex::new(Vec::new()),
            engram: Mutex::new(HashMap::new()),
            collective_calls: Mutex::new(Vec::new()),
            agent_threads: Mutex::new(Vec::new()),
            people: Mutex::new(HashMap::new()),
            message_reads: AtomicUsize::new(0),
            engram_files: Mutex::new(HashMap::new()),
            file_reads: Mutex::new(Vec::new()),
            accept_gate: Mutex::new(None),
            controls: Mutex::new(Controls::default()),
            questions: Mutex::new(Vec::new()),
            answered: Mutex::new(Vec::new()),
            deciding: Mutex::new(HashMap::new()),
            decided: Mutex::new(Vec::new()),
            approvals_old: AtomicBool::new(false),
            keep_alive_ms: AtomicU64::new(crate::rules::BLACKSHARD_KEEP_ALIVE_MS),
        });
        let server = ProfileServer { inner: Arc::clone(&inner) };
        let service = StreamableHttpService::new(
            move || Ok(server.clone()),
            Arc::new(LocalSessionManager::default()),
            StreamableHttpServerConfig::default(),
        );
        let mcp = Router::new()
            .route_service("/mcp", service)
            .route_layer(from_fn_with_state(Arc::clone(&inner), keyed));
        let router = Router::new()
            .route("/v1/models", get(models))
            .route("/v1/chat/completions", post(completions))
            .route("/v1/files/{name}", get(file))
            .route("/v1/state/{kind}", get(state))
            .route("/v1/events", get(events))
            .route("/v1/conversations/{id}/messages", get(chat_messages))
            .route("/v1/collective/conversations/{id}", get(collective_conversations))
            .route("/v1/collective/offers", get(collective_offers))
            .route("/v1/collective/agent-threads", get(collective_agent_threads))
            .route("/v1/collective/agent-threads/{session}", get(collective_agent_thread))
            .route("/v1/collective/offers/{id}/{verb}", post(collective_offer))
            .route("/v1/collective/messages/{id}/{verb}", post(collective_message))
            .route("/v1/collective/report", post(collective_report))
            .route("/v1/collective/letters/{id}", get(collective_letters))
            .route("/v1/collective/people/{peer}", get(collective_person))
            .route("/v1/collective/people/{peer}/block", post(collective_block))
            .route("/v1/collective/settings", get(collective_settings))
            .route("/v1/collective/rooms/{id}", get(collective_rooms))
            .route("/v1/collective/search", post(collective_search))
            .route("/v1/collective/inspect", post(collective_inspect))
            .route("/v1/audio/transcriptions", axum::routing::post(transcriptions))
            .route("/v1/audio/speech", axum::routing::post(speech))
            .route("/v1/audio/voice", get(voice_state))
            .merge(control_routes())
            .route("/v1/questions", get(questions))
            .route("/v1/questions/{id}/answer", post(answer_question))
            .with_state(Arc::clone(&inner))
            .merge(mcp)
            .layer(from_fn_with_state(Arc::clone(&inner), services))
            .layer(axum::extract::DefaultBodyLimit::max(crate::rules::RULES.request_body_bytes));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        *inner.base.lock().unwrap() = format!("http://{addr}");
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        Fake {
            base_url: format!("http://{addr}"),
            inner,
        }
    }

    pub fn key(&self, key_id: &str, person: Option<&str>) -> String {
        let secret = format!("bsk_{}", uuid::Uuid::new_v4().simple());
        self.inner.keys.lock().unwrap().push(FakeKey {
            secret: secret.clone(),
            key_id: key_id.into(),
            person_id: person.map(str::to_string),
            name: format!("{key_id} name"),
            revoked: false,
            expired: false,
        });
        secret
    }

    pub fn engram_chat(&self, key_id: &str, chat_id: &str, peer: &str, name: &str) {
        self.inner.engram.lock().unwrap().entry(chat_id.to_string()).or_insert_with(|| FakeChat {
            key_id: key_id.into(),
            peer: peer.into(),
            name: name.into(),
            ..FakeChat::default()
        });
    }

    pub fn engram_message(&self, chat_id: &str, role: &str, status: &str, text: &str, content: Value) -> String {
        let mut engram = self.inner.engram.lock().unwrap();
        let chat = engram.get_mut(chat_id).expect("engram chat");
        let seq = chat.messages.last().and_then(|m| m["seq"].as_i64()).unwrap_or(0) + 1;
        let id = format!("bs-{chat_id}-{seq}");
        chat.messages.push(json!({ "id": id, "sessionId": chat_id, "seq": seq, "role": role, "status": status, "text": text, "content": content, "createdAt": crate::db::now_ms() }));
        id
    }

    pub fn engram_reply(&self, chat_id: &str, text: &str, offer: Option<Value>, files: Vec<Value>) -> String {
        let (peer, name) = {
            let engram = self.inner.engram.lock().unwrap();
            let chat = engram.get(chat_id).expect("engram chat");
            (chat.peer.clone(), chat.name.clone())
        };
        let tracked = format!("t-{chat_id}-{}", uuid::Uuid::new_v4().simple());
        let mut origin = json!({ "kind": "collective_reply", "peer": peer, "name": name, "conversation": format!("conv-{chat_id}"), "message": tracked, "reply": uuid::Uuid::new_v4().simple().to_string(), "specters": ["expert"] });
        if let Some(offer) = &offer {
            origin["offer"] = offer.clone();
        }
        let content = json!({ "text": text, "attachments": files, "origin": origin });
        {
            let mut engram = self.inner.engram.lock().unwrap();
            let chat = engram.get_mut(chat_id).expect("engram chat");
            chat.tracked.push(json!({ "id": tracked, "direction": "out", "peer": peer, "conversation": format!("conv-{chat_id}"), "sessionId": chat_id, "chatMessage": null, "specters": ["expert"], "priceMicro": 1_000_000, "heldMicro": 0, "chargedMicro": 1_000_000, "state": "answered", "reason": null, "createdAt": crate::db::now_ms(), "updatedAt": crate::db::now_ms(), "rating": null, "ratingState": null, "ratingBy": null, "ratingUntil": null }));
            if let Some(offer) = &offer {
                chat.offers.push(json!({ "id": offer["offer_id"], "conversation": format!("conv-{chat_id}"), "direction": "out", "peer": peer, "peerName": name, "specters": ["expert"], "priceMicro": (offer["price_credits"].as_f64().unwrap_or(1.0) * 1_000_000.0) as i64, "deliveryHours": offer["delivery_hours"], "state": "open", "createdAt": 1, "expiresAt": crate::db::now_ms() + 86_400_000, "acceptedAt": null, "deadlineAt": null, "closedAt": null, "acceptedBy": null, "declinedBy": null, "spec": offer["spec"], "sessionId": chat_id, "deliveryChat": null, "earnedMicro": null, "refundedMicro": null, "cause": null, "updatedAt": 1 }));
            }
        }
        self.engram_message(chat_id, "user", "done", text, content)
    }

    pub fn engram_room(&self, chat_id: &str, room_id: &str, people: Vec<Value>) {
        let mut engram = self.inner.engram.lock().unwrap();
        let chat = engram.get_mut(chat_id).expect("engram chat");
        chat.room = json!({ "room": { "id": room_id, "sessionId": chat_id, "kind": "a2a", "createdAt": 1, "updatedAt": 1 }, "people": people });
    }

    fn room_line(chat: &mut FakeChat, line: Value) -> i64 {
        let seq = chat.said.last().and_then(|l| l["seq"].as_i64()).unwrap_or(0) + 1;
        let mut line = line;
        line["seq"] = json!(seq);
        chat.said.push(line);
        seq
    }

    pub fn room_ask(&self, chat_id: &str, to: &[&str], text: &str) -> Vec<String> {
        let at = crate::db::now_ms();
        let mut engram = self.inner.engram.lock().unwrap();
        let chat = engram.get_mut(chat_id).expect("engram chat");
        let people = chat.room["people"].as_array().cloned().unwrap_or_default();
        let mut ids = Vec::new();
        for peer in to {
            let conversation = people
                .iter()
                .find(|p| p["peer"] == *peer)
                .and_then(|p| p["conversation"].as_str())
                .unwrap_or("")
                .to_string();
            let price = people
                .iter()
                .find(|p| p["peer"] == *peer)
                .and_then(|p| p["priceMicro"].as_i64())
                .unwrap_or(1_000_000);
            let id = format!("t-{}", uuid::Uuid::new_v4().simple());
            chat.tracked.push(json!({ "id": id, "direction": "out", "peer": peer, "conversation": conversation, "sessionId": chat_id, "chatMessage": null, "specters": ["expert"], "priceMicro": price, "heldMicro": price, "chargedMicro": null, "state": "queued", "reason": null, "createdAt": at, "updatedAt": at, "rating": null, "ratingState": null, "ratingBy": null, "ratingUntil": null }));
            ids.push(id);
        }
        Fake::room_line(
            chat,
            json!({ "speaker": null, "to": to, "text": text, "files": 0, "kind": "said", "message": null, "hidden": false, "at": at, "asked": ids }),
        );
        ids
    }

    pub fn room_reply(&self, chat_id: &str, peer: &str, text: &str, files: Vec<Value>, offer: Option<Value>) -> String {
        let at = crate::db::now_ms();
        let reply = uuid::Uuid::new_v4().simple().to_string();
        let origin = {
            let mut engram = self.inner.engram.lock().unwrap();
            let chat = engram.get_mut(chat_id).expect("engram chat");
            let person = chat.room["people"]
                .as_array()
                .and_then(|l| l.iter().find(|p| p["peer"] == peer).cloned())
                .unwrap_or(Value::Null);
            let conversation = person["conversation"].as_str().unwrap_or("").to_string();
            let tracked = chat.tracked.iter_mut().rev().find(|m| m["peer"] == peer && m["state"] != "answered");
            let message = match tracked {
                Some(m) => {
                    m["state"] = json!("answered");
                    m["chargedMicro"] = m["priceMicro"].clone();
                    m["heldMicro"] = json!(0);
                    m["updatedAt"] = json!(at);
                    m["id"].clone()
                }
                None => Value::Null,
            };
            let room = chat.room["room"]["id"].clone();
            let delivers = offer.as_ref().and_then(|o| o["delivers"].as_str().map(str::to_string));
            Fake::room_line(
                chat,
                json!({ "speaker": peer, "to": [], "text": text, "files": files.len(), "kind": if delivers.is_some() { "delivered" } else { "said" }, "message": reply, "hidden": person["removed"] == json!(true), "at": at, "asked": [] }),
            );
            let mut origin = json!({ "kind": "collective_reply", "peer": peer, "name": person["name"], "conversation": conversation, "message": message, "reply": reply, "specters": person["specters"], "room": room });
            if let Some(o) = offer.as_ref().filter(|o| o.get("offer_id").is_some()) {
                origin["offer"] = o.clone();
            }
            if let Some(d) = &delivers {
                origin["delivers"] = json!(d);
            }
            origin
        };
        self.engram_message(chat_id, "user", "done", text, json!({ "text": text, "attachments": files, "origin": origin }))
    }

    pub fn room_dropped(&self, chat_id: &str, peer: &str) -> String {
        let (name, room) = {
            let mut engram = self.inner.engram.lock().unwrap();
            let chat = engram.get_mut(chat_id).expect("engram chat");
            if let Some(m) = chat.tracked.iter_mut().rev().find(|m| m["peer"] == peer && m["state"] == "queued") {
                m["state"] = json!("dropped");
                m["reason"] = json!("unreachable");
                m["heldMicro"] = json!(0);
                m["updatedAt"] = json!(crate::db::now_ms());
            }
            let person = chat.room["people"]
                .as_array()
                .and_then(|l| l.iter().find(|p| p["peer"] == peer).cloned())
                .unwrap_or(Value::Null);
            (person["name"].clone(), chat.room["room"]["id"].clone())
        };
        self.engram_message(
            chat_id,
            "user",
            "done",
            "",
            json!({ "origin": { "kind": "collective_dropped", "peer": peer, "name": name, "reason": "unreachable", "room": room } }),
        )
    }

    pub fn engram_react(&self, chat_id: &str, text: &str) -> String {
        self.engram_message(chat_id, "assistant", "done", text, json!({ "blocks": [{ "type": "text", "text": text }] }))
    }

    pub fn engram_file(&self, chat_id: &str, id: &str, name: &str, mime: &str, bytes: Vec<u8>) -> Value {
        let key = self.inner.engram.lock().unwrap().get(chat_id).map(|c| c.key_id.clone()).unwrap_or_default();
        let ext = name.rsplit_once('.').map(|(_, e)| e.to_string()).unwrap_or_else(|| "bin".into());
        let size = bytes.len();
        self.inner
            .engram_files
            .lock()
            .unwrap()
            .insert(format!("{id}.{ext}"), (key, mime.to_string(), bytes));
        json!({ "id": id, "name": name, "mime": mime, "size": size })
    }

    pub fn engram_job(chat_id: &str, key_id: &str, person: Option<&str>) -> Value {
        json!({ "id": uuid::Uuid::new_v4().to_string(), "source": "chat", "owner": Fake::owner(key_id, person), "conversation_id": chat_id })
    }

    pub fn collective_person(&self, peer: &str, name: &str, photo: Option<&[u8]>) {
        let photo = photo.map(|b| base64::Engine::encode(&base64::engine::general_purpose::STANDARD, b));
        self.inner
            .people
            .lock()
            .unwrap()
            .insert(peer.to_string(), json!({ "id": peer, "name": name, "photo": photo }));
    }

    pub fn agent_thread(&self, thread: Value) {
        self.inner.agent_threads.lock().unwrap().push(thread);
    }

    pub fn collective_calls(&self) -> Vec<(String, String, Value)> {
        self.inner.collective_calls.lock().unwrap().clone()
    }

    pub fn message_reads(&self) -> usize {
        self.inner.message_reads.load(Ordering::SeqCst)
    }

    pub fn file_reads(&self) -> Vec<String> {
        self.inner.file_reads.lock().unwrap().clone()
    }

    pub fn hold_accept(&self, gate: Option<Arc<Notify>>) {
        *self.inner.accept_gate.lock().unwrap() = gate;
    }

    pub fn models_asked(&self) -> Vec<bool> {
        self.inner.models_asked.lock().unwrap().clone()
    }

    pub fn expire(&self, key_id: &str) {
        for key in self.inner.keys.lock().unwrap().iter_mut().filter(|k| k.key_id == key_id) {
            key.expired = true;
        }
    }

    pub fn extend(&self, key_id: &str) {
        for key in self.inner.keys.lock().unwrap().iter_mut().filter(|k| k.key_id == key_id) {
            key.expired = false;
        }
    }

    pub fn block_model(&self, blocker: Option<&'static str>) {
        *self.inner.blocker.lock().unwrap() = blocker;
    }

    pub fn limit(&self, retry_after: Option<u64>) {
        *self.inner.limited.lock().unwrap() = retry_after;
    }

    pub fn speak_protocol(&self, protocol: Option<u64>) {
        *self.inner.protocol.lock().unwrap() = protocol;
    }

    pub fn revoke(&self, key_id: &str) {
        for key in self.inner.keys.lock().unwrap().iter_mut().filter(|k| k.key_id == key_id) {
            key.revoked = true;
        }
    }

    pub fn reassign(&self, key_id: &str, person: Option<&str>) {
        for key in self.inner.keys.lock().unwrap().iter_mut().filter(|k| k.key_id == key_id) {
            key.person_id = person.map(str::to_string);
        }
    }

    pub fn hear(&self, hearing: Hearing) {
        *self.inner.hearing.lock().unwrap() = hearing;
    }

    pub fn heard(&self) -> Vec<String> {
        self.inner.heard.lock().unwrap().clone()
    }

    pub fn voice(&self, voicing: Voicing) {
        *self.inner.voicing.lock().unwrap() = voicing;
    }

    pub fn said(&self) -> Vec<Value> {
        self.inner.said.lock().unwrap().clone()
    }

    pub fn switch_services(&self, openai: bool, mcp: bool) {
        self.inner.openai_off.store(!openai, Ordering::SeqCst);
        self.inner.mcp_off.store(!mcp, Ordering::SeqCst);
    }

    pub fn fail_events(&self, times: usize) {
        *self.inner.failing_events.lock().unwrap() = times;
    }

    pub fn fail_rooms(&self, failing: bool) {
        self.inner.rooms_fail.store(failing, Ordering::SeqCst);
    }

    pub fn lock_profile(&self, locked: bool) {
        self.inner.locked.store(locked, Ordering::SeqCst);
    }

    pub fn last_agent(&self) -> Option<String> {
        self.inner.agent.lock().unwrap().clone()
    }

    pub fn silence_models(&self, silent: bool) {
        self.inner.silent_models.store(silent, Ordering::SeqCst);
    }

    pub fn lose_files(&self, lost: bool) {
        self.inner.lost_files.store(lost, Ordering::SeqCst);
    }

    pub fn turn(&self, turn: Turn) {
        self.inner.turns.lock().unwrap().push_back(turn);
    }

    pub fn set_profile(&self, profile: Value) {
        *self.inner.profile.lock().unwrap() = profile;
    }

    pub fn portrait() -> Vec<u8> {
        let text: String = include_str!("engram.jpg.b64").split_whitespace().collect();
        base64::Engine::decode(&base64::engine::general_purpose::STANDARD, text).unwrap_or_default()
    }

    pub fn set_photo(&self, photo: Option<Vec<u8>>, updated_at: i64) {
        let mut profile = self.inner.profile.lock().unwrap();
        profile["photo"] = if photo.is_some() {
            json!({ "uri": crate::rules::PROFILE_PHOTO_URI, "updatedAt": updated_at })
        } else {
            Value::Null
        };
        *self.inner.photo_full.lock().unwrap() = photo.clone();
        *self.inner.photo.lock().unwrap() = photo;
    }

    pub fn set_full_photo(&self, photo: Option<Vec<u8>>) {
        *self.inner.photo_full.lock().unwrap() = photo;
    }

    pub fn small_photo_only(&self, only: bool) {
        self.inner.small_photo_only.store(only, Ordering::SeqCst);
    }

    pub fn jpeg_weighing(width: u16, height: u16, bytes: usize) -> Vec<u8> {
        let mut out = Self::jpeg_sized(width, height);
        out.truncate(out.len() - 2);
        let mut seed = 0x9e37_79b9_u32;
        while out.len() + 4 < bytes {
            let n = (bytes - out.len() - 4).min(65_533);
            out.extend_from_slice(&[0xff, 0xe1]);
            out.extend_from_slice(&((n + 2) as u16).to_be_bytes());
            for _ in 0..n {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                out.push(seed as u8);
            }
        }
        out.extend_from_slice(&[0xff, 0xd9]);
        out
    }

    pub fn jpeg_sized(width: u16, height: u16) -> Vec<u8> {
        let mut out = vec![0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08];
        out.extend_from_slice(&height.to_be_bytes());
        out.extend_from_slice(&width.to_be_bytes());
        out.extend_from_slice(&[0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9]);
        out
    }

    pub fn photo_reads(&self) -> usize {
        self.inner.photo_reads.load(Ordering::SeqCst)
    }

    pub fn profile_reads(&self) -> usize {
        self.inner.profile_reads.load(Ordering::SeqCst)
    }

    pub fn summary_turn(&self, turn: Turn) {
        self.inner.summary_turns.lock().unwrap().push_back(turn);
    }

    pub fn wake_turn(&self, turn: Turn) {
        self.inner.wake_turns.lock().unwrap().push_back(turn);
    }

    pub fn game_turn(&self, turn: Turn) {
        self.inner.game_turns.lock().unwrap().push_back(turn);
    }

    pub fn asked(&self, kind: &str) -> Vec<(Value, Value)> {
        self.inner
            .asked
            .lock()
            .unwrap()
            .iter()
            .filter(|(k, _, _)| k == kind)
            .map(|(_, body, job)| (body.clone(), job.clone()))
            .collect()
    }

    pub fn chats(&self) -> Vec<(Value, Value)> {
        self.inner.chats.lock().unwrap().clone()
    }

    pub fn calls(&self) -> Vec<(String, Value, Value)> {
        self.inner.calls.lock().unwrap().clone()
    }

    pub fn answers(&self) -> Vec<(String, Value, i64)> {
        self.inner.answers.lock().unwrap().clone()
    }

    pub fn answered_at(&self, call_id: &str) -> Option<i64> {
        self.answers().into_iter().find(|(c, _, _)| c == call_id).map(|(_, _, at)| at)
    }

    pub fn world_results(&self) -> Vec<(String, Value, Value, i64)> {
        self.inner.world_results.lock().unwrap().clone()
    }

    pub async fn world_tool(&self, tool: &str, arguments: Value, job: &Value) -> (bool, Value) {
        let result = self.ordinary(tool, arguments.clone(), Some(job)).await.unwrap();
        let answer = answer_of(&result);
        let failed = result.is_error == Some(true);
        let shown = if failed {
            Value::String(
                result
                    .content
                    .iter()
                    .filter_map(|c| c.as_text().map(|t| t.text.clone()))
                    .collect::<Vec<_>>()
                    .join("\n"),
            )
        } else {
            answer
        };
        self.inner
            .world_results
            .lock()
            .unwrap()
            .push((tool.to_string(), arguments, shown.clone(), crate::db::now_ms()));
        (failed, shown)
    }

    pub fn gone(&self) -> Vec<(String, i64)> {
        self.inner.gone.lock().unwrap().clone()
    }

    pub fn ran(&self) -> usize {
        self.inner.ran.load(Ordering::SeqCst)
    }

    pub fn owner(key_id: &str, person: Option<&str>) -> Value {
        let mut owner = json!({ "type": "key", "key_id": key_id, "name": format!("{key_id} name") });
        if let Some(person) = person {
            owner["person_id"] = json!(person);
        }
        owner
    }

    pub fn helper(owner: Value, parent: &str, index: i64) -> Value {
        json!({ "id": uuid::Uuid::new_v4().to_string(), "source": "helper", "owner": owner, "conversation_id": "work", "helper": { "run_id": "run-1", "index": index, "title": format!("robot {index}"), "parent_job_id": parent } })
    }

    pub fn job(source: &str, owner: Value) -> Value {
        json!({ "id": uuid::Uuid::new_v4().to_string(), "source": source, "owner": owner, "conversation_id": "app-chat" })
    }

    pub async fn connect(&self, url: &str, token: &str) -> Result<u64, String> {
        self.connect_with(url, token, reqwest::Client::new()).await
    }

    pub async fn connect_with(&self, url: &str, token: &str, client: reqwest::Client) -> Result<u64, String> {
        let open = || async {
            let mut config = StreamableHttpClientTransportConfig::with_uri(url.to_string());
            config.retry_config = Arc::new(NoResume);
            config.custom_headers = HashMap::from([(
                http::header::AUTHORIZATION,
                http::HeaderValue::from_str(&format!("Bearer {token}")).map_err(|e| e.to_string())?,
            )]);
            let transport = StreamableHttpClientTransport::with_client(client.clone(), config);
            ().serve(transport).await.map_err(|e| e.to_string())
        };
        let hooks = open().await?;
        let tools = open().await?;
        let listed = hooks.list_all_tools().await.map_err(|e| e.to_string())?;
        for name in crate::hooks::EVENTS.into_iter().chain([crate::hooks::INFO]) {
            if !listed.iter().any(|t| t.name == name) {
                return Err(format!("{name} is not offered"));
            }
        }
        let own = *self.inner.protocol.lock().unwrap();
        let arguments = own.map(|p| json!({ "protocol": p })).unwrap_or_else(|| json!({}));
        let params: CallToolRequestParams = serde_json::from_value(json!({ "name": crate::hooks::INFO, "arguments": arguments })).unwrap();
        let info = hooks.peer().call_tool(params).await.map_err(|e| e.to_string())?;
        let protocol = answer_of(&info).get("protocol").and_then(Value::as_u64).ok_or("no protocol")?;
        if protocol != own.unwrap_or(crate::rules::RULES.hook_protocol) {
            return Err(format!("protocol {protocol}"));
        }
        *self.inner.hooked.lock().unwrap() = Some(Arc::new(Hooked { hooks, tools }));
        Ok(protocol)
    }

    fn hooked(&self) -> Option<Arc<Hooked>> {
        self.inner.hooked.lock().unwrap().clone()
    }

    pub async fn send(&self, tool: &str, payload: Value) -> Result<Value, String> {
        let hooked = self.hooked().ok_or("not hooked")?;
        let params: CallToolRequestParams = serde_json::from_value(json!({ "name": tool, "arguments": payload })).map_err(|e| e.to_string())?;
        let result = hooked.hooks.peer().call_tool(params).await.map_err(|e| e.to_string())?;
        if result.is_error == Some(true) {
            return Err(format!("{result:?}"));
        }
        let answer = answer_of(&result);
        if tool == crate::hooks::TOOL_START {
            let call = payload["tool"]["call_id"].as_str().unwrap_or("").to_string();
            self.inner.answers.lock().unwrap().push((call, answer.clone(), crate::db::now_ms()));
        }
        self.inner.calls.lock().unwrap().push((tool.to_string(), payload, answer.clone()));
        Ok(answer)
    }

    pub async fn ordinary(&self, tool: &str, arguments: Value, job: Option<&Value>) -> Result<CallToolResult, String> {
        let hooked = self.hooked().ok_or("not hooked")?;
        let mut body = json!({ "name": tool, "arguments": arguments });
        if let Some(job) = job {
            body["_meta"] = json!({ "blackshard/job": job });
        }
        let params: CallToolRequestParams = serde_json::from_value(body).map_err(|e| e.to_string())?;
        hooked.tools.peer().call_tool(params).await.map_err(|e| e.to_string())
    }

    pub async fn job_start(&self, job: &Value) -> Result<Value, String> {
        self.send(crate::hooks::JOB_START, event(job, json!({}))).await
    }

    pub async fn tool_start(&self, job: &Value, call_id: &str, name: &str, input: Value) -> Result<Value, String> {
        self.send(
            crate::hooks::TOOL_START,
            event(job, json!({ "tool": { "call_id": call_id, "name": name, "input": input } })),
        )
        .await
    }

    pub fn questions_waiting(&self) -> Vec<Value> {
        self.inner.questions.lock().unwrap().iter().map(|(_, a)| a.listed.clone()).collect()
    }

    pub fn questions_answered(&self) -> Vec<(String, Value)> {
        self.inner.answered.lock().unwrap().clone()
    }

    pub fn ask(&self, conversation: &str, input: &Value) -> (String, oneshot::Receiver<Value>) {
        let raw: Vec<Value> = match input.get("questions").and_then(Value::as_array) {
            Some(list) => list.clone(),
            None => vec![input.clone()],
        };
        let items: Vec<Value> = raw
            .iter()
            .map(|q| {
                let options: Vec<Value> = q["options"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|o| json!({ "label": o["label"], "description": o.get("description").cloned().unwrap_or(Value::Null), "preview": o.get("preview").cloned().unwrap_or(Value::Null) }))
                    .collect();
                json!({ "question": q["question"], "header": q.get("header").cloned().unwrap_or(Value::Null), "options": options, "multiSelect": q["multi_select"].as_bool().unwrap_or(false) })
            })
            .collect();
        let id = uuid::Uuid::new_v4().simple().to_string();
        let (reply, answered) = oneshot::channel();
        let listed = json!({ "id": id, "conversation": conversation, "sessionId": conversation, "questions": items, "createdAt": crate::db::now_ms(), "status": "pending" });
        self.inner.questions.lock().unwrap().push((id.clone(), Asked { listed, reply }));
        self.feed("resource.changed", Some(conversation), json!({ "resource": "questions", "id": null }));
        (id, answered)
    }

    fn told(input: &Value, answer: &Value) -> String {
        let asked: Vec<String> = match input.get("questions").and_then(Value::as_array) {
            Some(list) => list.iter().map(|q| q["question"].as_str().unwrap_or("").to_string()).collect(),
            None => vec![input["question"].as_str().unwrap_or("").to_string()],
        };
        let replies = answer["answers"].as_array().cloned().unwrap_or_default();
        let answers: Vec<Value> = asked
            .iter()
            .zip(replies.iter())
            .map(|(q, r)| {
                let mut said: Vec<String> = r["choices"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|c| c.as_str().map(str::to_string))
                    .collect();
                if let Some(other) = r["other"].as_str().filter(|o| !o.trim().is_empty()) {
                    said.push(other.trim().to_string());
                }
                json!({ "question": q, "choices": r["choices"], "other": r["other"], "answer": said.join(", ") })
            })
            .collect();
        json!({ "answers": answers }).to_string()
    }

    fn keep_pictures(&self, pictures: &[FakePicture]) -> Vec<Value> {
        pictures
            .iter()
            .map(|p| {
                let ext = if p.mime == "image/png" { "png" } else { "jpg" };
                let name = format!("tool-{}.{ext}", uuid::Uuid::new_v4().simple());
                self.inner.files.lock().unwrap().insert(name.clone(), (p.mime.clone(), p.bytes.clone()));
                json!({ "url": format!("/v1/files/{name}"), "mime": p.mime, "width": p.width, "height": p.height })
            })
            .collect()
    }

    pub async fn tool_end_pictured(
        &self,
        job: &Value,
        call_id: &str,
        name: &str,
        status: &str,
        result: &str,
        pictures: &[FakePicture],
    ) -> Result<Value, String> {
        let mut tool = json!({ "call_id": call_id, "name": name, "status": status, "result": result });
        if !pictures.is_empty() {
            tool["images"] = Value::Array(self.keep_pictures(pictures));
        }
        self.send(crate::hooks::TOOL_END, event(job, json!({ "tool": tool }))).await
    }

    pub async fn tool_end(&self, job: &Value, call_id: &str, name: &str, status: &str, result: &str) -> Result<Value, String> {
        self.send(
            crate::hooks::TOOL_END,
            event(job, json!({ "tool": { "call_id": call_id, "name": name, "status": status, "result": result } })),
        )
        .await
    }

    pub fn put_file(&self, name: &str, mime: &str, bytes: Vec<u8>) {
        self.inner.files.lock().unwrap().insert(name.to_string(), (mime.to_string(), bytes));
    }

    pub fn file_asks(&self) -> Vec<(String, Option<String>)> {
        self.inner.file_asks.lock().unwrap().clone()
    }

    pub fn feed_asks(&self) -> Vec<HashMap<String, String>> {
        self.inner.feed_asks.lock().unwrap().clone()
    }

    pub fn feed(&self, kind: &str, conversation: Option<&str>, data: Value) {
        let mut feed = self.inner.feed.lock().unwrap();
        let cursor = feed.len() + 1;
        feed.push(json!({ "cursor": cursor.to_string(), "at": now_iso(), "kind": kind, "conversation": conversation, "data": data }));
        drop(feed);
        self.inner.fed.notify_waiters();
    }

    pub fn write_task(&self, tool: &FakeTool, owner: &str) {
        if tool.name != "task_create" {
            return;
        }
        let result: Value = serde_json::from_str(&tool.result).unwrap_or(Value::Null);
        let id = result["task"]["id"]
            .as_str()
            .map(str::to_string)
            .unwrap_or_else(|| uuid::Uuid::new_v4().simple().to_string());
        let now = crate::db::now_ms();
        let task = json!({ "id": id, "title": tool.input["title"], "details": tool.input["details"].as_str().unwrap_or(""), "status": tool.input["status"].as_str().unwrap_or("open"), "due": tool.input["due"], "createdAt": now, "updatedAt": now, "ownerKey": owner });
        self.inner.made.lock().unwrap().push(("tasks".to_string(), task));
    }

    pub fn write_artifact(&self, tool: &FakeTool, owner: &str) {
        if !tool.name.starts_with("artifact_") {
            return;
        }
        let result: Value = serde_json::from_str(&tool.result).unwrap_or(Value::Null);
        let Some(id) = result["artifact"]["id"].as_str().or(tool.input["id"].as_str()).map(str::to_string) else {
            return;
        };
        let kind = tool.input["kind"].as_str().or(result["artifact"]["kind"].as_str()).unwrap_or("document");
        let ext = match kind {
            "sheet" => "csv",
            "html" => "html",
            "svg" => "svg",
            "code" => "txt",
            _ => "md",
        };
        let name = format!("{id}.{ext}");
        let mut files = self.inner.files.lock().unwrap();
        let before = files.get(&name).map(|(_, b)| String::from_utf8_lossy(b).to_string()).unwrap_or_default();
        let after = match tool.name.as_str() {
            "artifact_create" => tool.input["content"].as_str().unwrap_or("").to_string(),
            "artifact_str_replace" => before.replacen(tool.input["old_str"].as_str().unwrap_or(""), tool.input["new_str"].as_str().unwrap_or(""), 1),
            "artifact_insert" => {
                let at = tool.input["insert_line"].as_u64().unwrap_or(0) as usize;
                let mut lines: Vec<String> = before.lines().map(str::to_string).collect();
                lines.insert(at.min(lines.len()), tool.input["text"].as_str().unwrap_or("").to_string());
                lines.join("\n")
            }
            _ => return,
        };
        let now = chrono::Utc::now().timestamp_millis();
        let mut made = self.inner.made.lock().unwrap();
        let prior = made
            .iter()
            .position(|(k, v)| k == "artifacts" && v["id"] == id.as_str())
            .map(|i| made.remove(i).1);
        let title = result["artifact"]["title"]
            .as_str()
            .or(tool.input["title"].as_str())
            .map(str::to_string)
            .or_else(|| prior.as_ref().and_then(|b| b["title"].as_str().map(str::to_string)))
            .unwrap_or_default();
        let version = result["artifact"]["version"]
            .as_i64()
            .unwrap_or_else(|| prior.as_ref().and_then(|b| b["version"].as_i64()).unwrap_or(0) + 1);
        let created = prior.as_ref().and_then(|b| b["createdAt"].as_i64()).unwrap_or(now);
        made.push((
            "artifacts".to_string(),
            json!({ "id": id, "sessionId": null, "speaker": null, "source": "api", "kind": kind, "language": tool.input["language"], "title": title, "version": version, "chars": after.chars().count(), "lines": after.lines().count(), "createdAt": created, "updatedAt": now, "ownerKey": owner }),
        ));
        files.insert(name, ("text/plain".to_string(), after.into_bytes()));
    }

    pub async fn approval(&self, job: &Value, call_id: &str, name: &str, state: &str) -> Result<Value, String> {
        self.approval_of(job, call_id, name, &json!({}), state).await
    }

    pub async fn approval_of(&self, job: &Value, call_id: &str, name: &str, input: &Value, state: &str) -> Result<Value, String> {
        self.approval_asked(job, call_id, name, input, state, &Value::Null).await
    }

    pub async fn approval_asked(&self, job: &Value, call_id: &str, name: &str, input: &Value, state: &str, approval: &Value) -> Result<Value, String> {
        self.send(
            crate::hooks::APPROVAL,
            event(
                job,
                json!({ "tool": { "call_id": call_id, "name": name, "input": input }, "state": state, "approval": approval }),
            ),
        )
        .await
    }

    pub fn decided(&self) -> Vec<(String, String, String)> {
        self.inner.decided.lock().unwrap().clone()
    }

    pub fn set_keep_alive(&self, every: Duration) {
        self.inner.keep_alive_ms.store(every.as_millis() as u64, Ordering::SeqCst);
    }

    pub fn set_approvals_old(&self, old: bool) {
        self.inner.approvals_old.store(old, Ordering::SeqCst);
    }

    pub async fn job_end(&self, job: &Value, status: &str, final_text: &str) -> Result<Value, String> {
        self.send(
            crate::hooks::JOB_END,
            event(job, json!({ "status": status, "final_text": final_text, "error": null })),
        )
        .await
    }

    pub fn keep_file(&self, name: &str, mime: &str, bytes: Vec<u8>) {
        self.inner.files.lock().unwrap().insert(name.to_string(), (mime.to_string(), bytes));
    }

    pub fn robot_job(&self, run_id: &str, index: i64) -> Option<Value> {
        self.inner.helpers.lock().unwrap().get(&(run_id.to_string(), index)).map(|h| h.job.clone())
    }

    pub fn robots_running(&self, run_id: &str) -> usize {
        self.inner.helpers.lock().unwrap().iter().filter(|((r, _), h)| r == run_id && h.running).count()
    }

    pub async fn until_robots_done(&self, run_id: &str, limit: Duration) {
        let deadline = tokio::time::Instant::now() + limit;
        loop {
            let changed = self.inner.helper_change.notified();
            tokio::pin!(changed);
            changed.as_mut().enable();
            if self.robots_running(run_id) == 0 || tokio::time::Instant::now() >= deadline {
                return;
            }
            let _ = tokio::time::timeout_at(deadline, changed).await;
        }
    }

    pub fn spawn_robot(&self, parent: &Value, run_id: &str, index: i64, robot: FakeRobot) -> tokio::task::JoinHandle<()> {
        self.launch_robot(parent, run_id, index, robot).1
    }

    fn launch_robot(&self, parent: &Value, run_id: &str, index: i64, robot: FakeRobot) -> (Arc<Notify>, tokio::task::JoinHandle<()>) {
        let begun = Arc::new(Notify::new());
        let told = Arc::clone(&begun);
        let mut job = json!({
            "id": uuid::Uuid::new_v4().to_string(),
            "source": "helper",
            "owner": parent["owner"],
            "conversation_id": parent["conversation_id"],
            "helper": { "run_id": run_id, "index": index, "title": robot.title, "parent_job_id": parent["id"] }
        });
        if let Some(metadata) = parent.get("metadata") {
            job["metadata"] = metadata.clone();
        }
        self.inner.helpers.lock().unwrap().insert(
            (run_id.to_string(), index),
            Helper {
                job: job.clone(),
                running: true,
            },
        );
        let fake = self.clone();
        let key = (run_id.to_string(), index);
        let handle = tokio::spawn(async move {
            let _ = fake.job_start(&job).await;
            told.notify_one();
            if let Some(go) = &robot.go {
                go.notified().await;
            }
            for (i, tool) in robot.tools.iter().enumerate() {
                let call_id = format!("robot-{index}-{i}-{}", uuid::Uuid::new_v4().simple());
                let run = fake
                    .tool_start(&job, &call_id, &tool.name, tool.input.clone())
                    .await
                    .map(|a| a["decision"] == "run")
                    .unwrap_or(true);
                if run {
                    fake.inner.ran.fetch_add(1, Ordering::SeqCst);
                    let _ = fake.tool_end(&job, &call_id, &tool.name, "done", &tool.result).await;
                }
            }
            if let Some(tell) = &robot.tell {
                let call_id = format!("tell-{index}-{}", uuid::Uuid::new_v4().simple());
                let _ = fake.tool_start(&job, &call_id, crate::tools::PARENT_MESSAGE, json!({ "message": tell })).await;
                let _ = fake.tool_end(&job, &call_id, crate::tools::PARENT_MESSAGE, "done", "{\"sent\":true}").await;
            }
            if let Some(hold) = &robot.hold {
                hold.notified().await;
            }
            let _ = fake.job_end(&job, robot.status.unwrap_or("done"), &robot.report).await;
            if let Some(h) = fake.inner.helpers.lock().unwrap().get_mut(&key) {
                h.running = false;
            }
            fake.inner.helper_change.notify_waiters();
        });
        (begun, handle)
    }

    async fn agent_run(&self, job: &Value, run: &FakeRun) {
        let call_id = format!("run-{}", uuid::Uuid::new_v4().simple());
        let tasks: Vec<Value> = run
            .robots
            .iter()
            .map(|r| json!({ "title": r.title, "prompt": format!("{} için çalış", r.title) }))
            .collect();
        let input = json!({ "tasks": tasks, "background": !run.wait });
        let go = self
            .tool_start(job, &call_id, crate::robots::AGENT_RUN, input)
            .await
            .map(|a| a["decision"] == "run")
            .unwrap_or(true);
        if !go {
            return;
        }
        self.inner.ran.fetch_add(1, Ordering::SeqCst);
        let (begun, handles): (Vec<_>, Vec<_>) = run
            .robots
            .iter()
            .enumerate()
            .map(|(i, r)| self.launch_robot(job, &run.run_id, i as i64, r.clone()))
            .unzip();
        for b in begun {
            b.notified().await;
        }
        let result = if run.wait {
            futures_util::future::join_all(handles).await;
            let reports: Vec<Value> = run
                .robots
                .iter()
                .enumerate()
                .map(|(i, r)| json!({ "index": i, "title": r.title, "status": "done", "ok": true, "report": r.report, "steps": r.tools.len() }))
                .collect();
            json!({ "run_id": run.run_id, "reports": reports }).to_string()
        } else {
            json!({ "run_id": run.run_id, "background": true }).to_string()
        };
        let _ = self.tool_end(job, &call_id, crate::robots::AGENT_RUN, "done", &result).await;
    }

    async fn left(&self, job: &Value, turn: &Turn, hooked: bool) {
        self.inner
            .gone
            .lock()
            .unwrap()
            .push((job["id"].as_str().unwrap_or("").to_string(), crate::db::now_ms()));
        if !hooked {
            return;
        }
        if turn.ignore_stop {
            if let Some(late) = &turn.late_tool {
                let call_id = format!("late-{}", uuid::Uuid::new_v4().simple());
                let run = if crate::living::WORLD_TOOLS.contains(&late.name.as_str()) {
                    !self.world_tool(&late.name, late.input.clone(), job).await.0
                } else {
                    self.tool_start(job, &call_id, &late.name, late.input.clone())
                        .await
                        .map(|a| a["decision"] == "run")
                        .unwrap_or(true)
                };
                if run {
                    self.inner.ran.fetch_add(1, Ordering::SeqCst);
                }
            }
            return;
        }
        let _ = self.job_end(job, "stopped", "").await;
    }

    async fn play(&self, job: Value, turn: Turn, tx: mpsc::UnboundedSender<String>) {
        let _ = tx.send(": keep-alive\n\n".into());
        let hooked = !turn.silent_hooks && self.hooked().is_some();
        if hooked {
            let _ = tokio::time::timeout(Duration::from_secs(5), self.job_start(&job)).await;
        }
        if let Some(started) = &turn.started {
            started.notify_one();
        }
        if let Some(hold) = &turn.hold {
            tokio::select! {
                _ = hold.notified() => {}
                _ = tx.closed() => return self.left(&job, &turn, hooked).await,
            }
        }
        if let (true, Some(run)) = (hooked, &turn.run) {
            self.agent_run(&job, run).await;
        }
        let mut resume = turn.resume.clone().into_iter();
        for (i, tool) in turn.tools.iter().enumerate() {
            if hooked && crate::living::WORLD_TOOLS.contains(&tool.name.as_str()) {
                self.world_tool(&tool.name, tool.input.clone(), &job).await;
                continue;
            }
            let call_id = format!("call-{i}-{}", uuid::Uuid::new_v4().simple());
            let run = if hooked {
                self.tool_start(&job, &call_id, &tool.name, tool.input.clone())
                    .await
                    .map(|a| a["decision"] == "run")
                    .unwrap_or(true)
            } else {
                true
            };
            if tx.is_closed() {
                return self.left(&job, &turn, hooked).await;
            }
            let asked = turn.approvals.iter().find(|a| a.tool == i).filter(|_| hooked && run);
            let run = match asked {
                None => run,
                Some(ask) => {
                    let approval_id = format!("ap{}", call_id.chars().filter(char::is_ascii_alphanumeric).collect::<String>());
                    let approval = json!({ "id": approval_id, "scope": tool.name.starts_with("shell_").then_some("shell"), "suggestion": ask.suggestion, "cwd": tool.input.get("cwd") });
                    let (answer, decision) = oneshot::channel::<String>();
                    self.inner.deciding.lock().unwrap().insert(approval_id.clone(), answer);
                    let _ = self.approval_asked(&job, &call_id, &tool.name, &tool.input, "waiting", &approval).await;
                    let mut state = ask.state;
                    if let Some(gate) = &ask.gate {
                        tokio::select! {
                            _ = gate.notified() => {}
                            Ok(choice) = decision => state = if choice == "deny" { "denied" } else { "allowed" },
                            _ = tx.closed() => {
                                self.inner.deciding.lock().unwrap().remove(&approval_id);
                                let _ = self.approval_asked(&job, &call_id, &tool.name, &tool.input, "cancelled", &approval).await;
                                return self.left(&job, &turn, hooked).await;
                            }
                        }
                    }
                    self.inner.deciding.lock().unwrap().remove(&approval_id);
                    let _ = self.approval_asked(&job, &call_id, &tool.name, &tool.input, state, &approval).await;
                    if state != "allowed" {
                        let _ = self.tool_end(&job, &call_id, &tool.name, "cancelled", "").await;
                    }
                    state == "allowed"
                }
            };
            if run {
                self.inner.ran.fetch_add(1, Ordering::SeqCst);
                if ["draw", "compose", "listen_audio"].contains(&tool.name.as_str()) && !turn.progress.is_empty() {
                    let conversation = job["conversation_id"].as_str().map(str::to_string);
                    for (stage, value) in &turn.progress {
                        tokio::time::sleep(Duration::from_millis(250)).await;
                        self.feed(
                            "tool.progress",
                            conversation.as_deref(),
                            json!({ "job": "gen-1", "tool": tool.name, "stage": stage, "progress": value }),
                        );
                    }
                    if let Some(hold) = &turn.progress_hold {
                        tokio::select! {
                            _ = hold.notified() => {}
                            _ = tx.closed() => return self.left(&job, &turn, hooked).await,
                        }
                    }
                }
                if let Some((_, hold)) = turn.holds.iter().find(|(at, _)| *at == i) {
                    tokio::select! {
                        _ = hold.notified() => {}
                        _ = tx.closed() => return self.left(&job, &turn, hooked).await,
                    }
                }
                let run_id = tool.input["run_id"].as_str().unwrap_or("").to_string();
                if tool.name == crate::robots::AGENT_WAIT {
                    let seconds = tool.input["timeout"].as_u64().unwrap_or(5);
                    self.until_robots_done(&run_id, Duration::from_secs(seconds)).await;
                }
                if tool.name == crate::robots::AGENT_MESSAGE {
                    let index = tool.input["index"].as_i64().unwrap_or(0);
                    let finished = self.inner.helpers.lock().unwrap().get(&(run_id.clone(), index)).is_some_and(|h| !h.running);
                    if let (true, Some(robot)) = (finished, resume.next()) {
                        self.spawn_robot(&job, &run_id, index, robot);
                    }
                }
                let owner = job["owner"]["key_id"].as_str().unwrap_or("").to_string();
                self.write_artifact(tool, &owner);
                self.write_task(tool, &owner);
                let mut result = tool.result.clone();
                if hooked && tool.name == crate::asking::ASK {
                    let conversation = job["conversation_id"].as_str().unwrap_or("").to_string();
                    let (_, answered) = self.ask(&conversation, &tool.input);
                    let mut answered = answered;
                    let mut beat = tokio::time::interval(Duration::from_secs(5));
                    let answer = loop {
                        tokio::select! {
                            a = &mut answered => break a.ok(),
                            _ = tx.closed() => break None,
                            _ = beat.tick() => {
                                let _ = tx.send(": keep-alive\n\n".into());
                            }
                        }
                    };
                    match answer {
                        Some(answer) => result = Self::told(&tool.input, &answer),
                        None => {
                            self.inner
                                .questions
                                .lock()
                                .unwrap()
                                .retain(|(_, a)| a.listed["conversation"] != conversation.as_str());
                            let _ = self.tool_end(&job, &call_id, &tool.name, "cancelled", "").await;
                            return self.left(&job, &turn, hooked).await;
                        }
                    }
                }
                if hooked {
                    let pictures = turn.pictures.iter().find(|(at, _)| *at == i).map(|(_, p)| p.as_slice()).unwrap_or(&[]);
                    let _ = self.tool_end_pictured(&job, &call_id, &tool.name, "done", &result, pictures).await;
                }
            }
        }
        let _ = tx.send(chunk(json!({ "role": "assistant", "content": "" }), Value::Null));
        let middle = turn.answer.char_indices().nth(turn.answer.chars().count() / 2).map(|(i, _)| i).unwrap_or(0);
        let (first, second) = (&turn.answer[..middle], &turn.answer[middle..]);
        if !first.is_empty() {
            send_text(&tx, first, turn.stream).await;
        }
        if let Some(pause) = &turn.pause {
            tokio::select! {
                _ = pause.notified() => {}
                _ = tx.closed() => return self.left(&job, &turn, hooked).await,
            }
        }
        match &turn.fail {
            Some(Fail::Break) => {
                drop(tx);
                if hooked {
                    let _ = self.job_end(&job, "error", "").await;
                }
                return;
            }
            Some(Fail::ModelError { message, step_limit }) => {
                let _ = tx.send(format!(
                    "data: {}\n\n",
                    json!({ "error": { "message": message, "type": "server_error", "param": null, "code": "model_error" } })
                ));
                let _ = tx.send("data: [DONE]\n\n".into());
                drop(tx);
                if hooked {
                    let status = if *step_limit { "step_limit" } else { "error" };
                    let _ = self
                        .send(
                            crate::hooks::JOB_END,
                            event(&job, json!({ "status": status, "final_text": "", "error": message })),
                        )
                        .await;
                }
                return;
            }
            _ => {}
        }
        if !second.is_empty() {
            send_text(&tx, second, turn.stream).await;
        }
        if !turn.files.is_empty() {
            let base = self.inner.base.lock().unwrap().clone();
            let mut links = String::new();
            for f in &turn.files {
                let id = uuid::Uuid::new_v4().simple().to_string();
                let name = format!("{id}.{}", f.ext);
                self.inner.files.lock().unwrap().insert(name.clone(), (f.mime.clone(), f.bytes.clone()));
                let now = chrono::Utc::now().timestamp_millis();
                match f.ext.as_str() {
                    "png" => self.inner.made.lock().unwrap().push(("drawings".to_string(), json!({ "id": id, "title": f.label, "prompt": f.label, "depicts": null, "width": 512, "height": 512, "createdAt": now }))),
                    "mp3" => self.inner.made.lock().unwrap().push(("songs".to_string(), json!({ "id": id, "title": f.label, "style": "pop", "about": null, "bpm": 120, "keyscale": "C major", "timesignature": "4", "durationMs": 60000, "createdAt": now }))),
                    _ => {}
                }
                let url = format!("{base}/v1/files/{name}?sig=s{id}");
                links.push_str(&match f.ext.as_str() {
                    "png" => format!("\n\n![{}]({url})", f.label),
                    "mp3" => format!("\n\n**{}**: [MP3]({url})", f.label),
                    other => format!("\n\n**{}**: [{}]({url})", f.label, other.to_uppercase()),
                });
            }
            let _ = tx.send(chunk(json!({ "content": links }), Value::Null));
        }
        let _ = tx.send(chunk(json!({}), json!("stop")));
        let prompt = turn.prompt_tokens.unwrap_or(1);
        let _ = tx.send(format!("data: {}\n\n", json!({ "id": "chatcmpl-fake", "object": "chat.completion.chunk", "choices": [], "usage": { "prompt_tokens": prompt, "completion_tokens": 2, "total_tokens": prompt + 2 } })));
        let _ = tx.send("data: [DONE]\n\n".into());
        drop(tx);
        if hooked {
            let _ = self.job_end(&job, "done", &turn.answer).await;
        }
    }
}

#[derive(Default)]
struct Controls {
    jobs: Vec<(Value, String, String)>,
    runs: Vec<(Value, Value, String)>,
    changed: Vec<(i64, String)>,
    specters: Value,
    rules: Value,
    asked: Vec<(String, String, Value)>,
}

fn key_id(inner: &Inner, headers: &HeaderMap) -> Option<String> {
    inner.key_of(headers).map(|k| k.key_id)
}

fn not_own() -> Response {
    (StatusCode::NOT_FOUND, Json(json!({ "error": { "message": "There is no such item, or it isn't this key's own work.", "type": "invalid_request_error", "param": null, "code": "not_found" } }))).into_response()
}

fn noted(inner: &Inner, method: &str, path: String, body: Value) {
    inner.controls.lock().unwrap().asked.push((method.to_string(), path, body));
}

type Inn = State<Arc<Inner>>;
type Id = axum::extract::Path<String>;
type Pair = axum::extract::Path<(String, String)>;
type Q = axum::extract::Query<HashMap<String, String>>;
type Sent = Option<Json<Value>>;

fn body(b: Sent) -> Value {
    b.map(|Json(v)| v).unwrap_or_else(|| json!({}))
}

fn control_routes() -> Router<Arc<Inner>> {
    Router::new()
        .route("/v1/shells", get(shells))
        .route("/v1/shells/{id}/output", get(shell_output))
        .route("/v1/shells/{id}/stop", post(shell_stop))
        .route("/v1/helpers", get(helpers_list))
        .route("/v1/helpers/{run}/{index}", get(helper_transcript))
        .route("/v1/helpers/{run}/{index}/message", post(helper_message))
        .route("/v1/helpers/{run}/{index}/stop", post(helper_stop))
        .route("/v1/tasks/{id}/status", post(task_status))
        .route("/v1/approvals/{id}/decide", post(approval_decide))
        .route("/v1/rewind", get(rewind_preview).post(rewind))
        .route("/v1/specters", get(specters))
        .route("/v1/permissions", get(permissions))
        .route("/v1/artifacts/{id}", get(artifact_view).post(artifact_save).delete(artifact_delete))
        .route("/v1/artifacts/{id}/restore", post(artifact_restore))
        .route("/v1/artifacts/{id}/cell", post(artifact_cell))
        .route("/v1/made", get(written))
        .route("/v1/made/{id}/forget", post(forget))
}

async fn shells(State(inner): Inn, headers: HeaderMap) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    let jobs: Vec<Value> = inner
        .controls
        .lock()
        .unwrap()
        .jobs
        .iter()
        .filter(|(_, _, owner)| *owner == me)
        .map(|(j, _, _)| j.clone())
        .collect();
    Json(json!({ "jobs": jobs })).into_response()
}

async fn shell_output(State(inner): Inn, headers: HeaderMap, axum::extract::Path(id): Id, axum::extract::Query(q): Q) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    let since = q.get("since").and_then(|s| s.parse::<usize>().ok()).unwrap_or(0);
    let c = inner.controls.lock().unwrap();
    let Some((job, out, _)) = c.jobs.iter().find(|(j, _, owner)| *owner == me && j["id"] == id.as_str()) else {
        return not_own();
    };
    let from = since.min(out.len());
    Json(json!({ "job": job, "output": &out[from..], "offset": out.len(), "more": false })).into_response()
}

async fn shell_stop(State(inner): Inn, headers: HeaderMap, axum::extract::Path(id): Id) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    noted(&inner, "POST", format!("/v1/shells/{id}/stop"), json!({}));
    let mut c = inner.controls.lock().unwrap();
    let Some((job, _, _)) = c.jobs.iter_mut().find(|(j, _, owner)| *owner == me && j["id"] == id.as_str()) else {
        return not_own();
    };
    let running = job["status"] == "running";
    if running {
        job["status"] = json!("stopped");
        job["finishedAt"] = json!(crate::db::now_ms());
    }
    Json(json!({ "stopped": running })).into_response()
}

async fn helpers_list(State(inner): Inn, headers: HeaderMap) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    let helpers: Vec<Value> = inner
        .controls
        .lock()
        .unwrap()
        .runs
        .iter()
        .filter(|(_, _, owner)| *owner == me)
        .map(|(h, _, _)| h.clone())
        .collect();
    Json(json!({ "helpers": helpers })).into_response()
}

fn run_of(c: &mut Controls, me: &str, run: &str, index: &str) -> Option<usize> {
    let index: i64 = index.parse().ok()?;
    c.runs.iter().position(|(h, _, owner)| owner == me && h["runId"] == run && h["index"] == index)
}

async fn helper_transcript(State(inner): Inn, headers: HeaderMap, axum::extract::Path((run, index)): Pair) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    let mut c = inner.controls.lock().unwrap();
    let Some(at) = run_of(&mut c, &me, &run, &index) else { return not_own() };
    let (helper, blocks, _) = &c.runs[at];
    Json(json!({ "helper": helper, "blocks": blocks })).into_response()
}

async fn helper_message(State(inner): Inn, headers: HeaderMap, axum::extract::Path((run, index)): Pair, b: Sent) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    let b = body(b);
    noted(&inner, "POST", format!("/v1/helpers/{run}/{index}/message"), b.clone());
    let mut c = inner.controls.lock().unwrap();
    let Some(at) = run_of(&mut c, &me, &run, &index) else { return not_own() };
    let (helper, blocks, _) = &mut c.runs[at];
    let state = if helper["status"] == "running" { "running" } else { "resumed" };
    helper["status"] = json!("running");
    if let Some(list) = blocks.as_array_mut() {
        list.push(json!({ "type": "steer", "text": b["text"], "from": "person" }));
    }
    Json(json!({ "sent": true, "state": state })).into_response()
}

async fn helper_stop(State(inner): Inn, headers: HeaderMap, axum::extract::Path((run, index)): Pair) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    noted(&inner, "POST", format!("/v1/helpers/{run}/{index}/stop"), json!({}));
    let mut c = inner.controls.lock().unwrap();
    let Some(at) = run_of(&mut c, &me, &run, &index) else { return not_own() };
    let helper = &mut c.runs[at].0;
    let running = helper["status"] == "running";
    if running {
        helper["status"] = json!("stopped");
    }
    Json(json!({ "stopped": usize::from(running) })).into_response()
}

fn own_made(inner: &Inner, me: &str, kind: &str, id: &str) -> Option<usize> {
    inner
        .made
        .lock()
        .unwrap()
        .iter()
        .position(|(k, v)| k == kind && v["id"] == id && v["ownerKey"].as_str() == Some(me))
}

async fn task_status(State(inner): Inn, headers: HeaderMap, axum::extract::Path(id): Id, b: Sent) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    let b = body(b);
    noted(&inner, "POST", format!("/v1/tasks/{id}/status"), b.clone());
    let Some(at) = own_made(&inner, &me, "tasks", &id) else { return not_own() };
    let mut made = inner.made.lock().unwrap();
    made[at].1["status"] = b["status"].clone();
    made[at].1["updatedAt"] = json!(crate::db::now_ms());
    Json(json!({ "task": made[at].1 })).into_response()
}

async fn approval_decide(State(inner): Inn, headers: HeaderMap, axum::extract::Path(id): Id, b: Sent) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    if inner.approvals_old.load(Ordering::SeqCst) {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": { "code": "not_found" } }))).into_response();
    }
    let b = body(b);
    noted(&inner, "POST", format!("/v1/approvals/{id}/decide"), b.clone());
    let Some(choice) = b["choice"].as_str().filter(|c| crate::rules::APPROVAL_CHOICES.contains(c)).map(str::to_string) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": { "code": "invalid_choice" } }))).into_response();
    };
    let Some(answer) = inner.deciding.lock().unwrap().remove(&id) else {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": { "code": crate::rules::APPROVAL_GONE } }))).into_response();
    };
    inner.decided.lock().unwrap().push((me, id.clone(), choice.clone()));
    let _ = answer.send(choice);
    Json(json!({ "decided": true, "approval": id })).into_response()
}

async fn rewind_preview(State(inner): Inn, headers: HeaderMap, axum::extract::Query(q): Q) -> Response {
    if key_id(&inner, &headers).is_none() {
        return unauthorized();
    }
    let since = q.get("since").and_then(|s| s.parse::<i64>().ok()).unwrap_or(i64::MAX);
    let files: Vec<String> = inner
        .controls
        .lock()
        .unwrap()
        .changed
        .iter()
        .filter(|(at, _)| *at >= since)
        .map(|(_, p)| p.clone())
        .collect();
    Json(json!({ "files": files, "messages": 0 })).into_response()
}

async fn rewind(State(inner): Inn, headers: HeaderMap, b: Sent) -> Response {
    if key_id(&inner, &headers).is_none() {
        return unauthorized();
    }
    let b = body(b);
    noted(&inner, "POST", "/v1/rewind".into(), b.clone());
    if b["mode"] != "files" {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": { "code": "invalid_mode" } }))).into_response();
    }
    let since = b["since"].as_i64().unwrap_or(i64::MAX);
    let mut c = inner.controls.lock().unwrap();
    let restored: Vec<String> = c.changed.iter().filter(|(at, _)| *at >= since).map(|(_, p)| p.clone()).collect();
    c.changed.retain(|(at, _)| *at < since);
    Json(json!({ "text": "", "restored": restored })).into_response()
}

async fn specters(State(inner): Inn, headers: HeaderMap) -> Response {
    if key_id(&inner, &headers).is_none() {
        return unauthorized();
    }
    let book = inner.controls.lock().unwrap().specters.clone();
    Json(if book.is_null() {
        json!({ "engraved": false, "workspace_supported": true, "specters": [] })
    } else {
        book
    })
    .into_response()
}

async fn permissions(State(inner): Inn, headers: HeaderMap) -> Response {
    if key_id(&inner, &headers).is_none() {
        return unauthorized();
    }
    let rules = inner.controls.lock().unwrap().rules.clone();
    Json(if rules.is_null() {
        json!({ "rules": [], "blocked_apps": ["1Password"] })
    } else {
        rules
    })
    .into_response()
}

fn file_of(inner: &Inner, id: &str) -> Option<String> {
    inner.files.lock().unwrap().keys().find(|k| k.split('.').next() == Some(id)).cloned()
}

fn history_of(inner: &Inner, a: &Value, id: &str) -> Vec<String> {
    match a["history"].as_array() {
        Some(list) => list.iter().map(|c| c.as_str().unwrap_or("").to_string()).collect(),
        None => vec![file_of(inner, id)
            .and_then(|n| inner.files.lock().unwrap().get(&n).map(|(_, b)| String::from_utf8_lossy(b).to_string()))
            .unwrap_or_default()],
    }
}

fn versions_of(history: &[String]) -> Value {
    json!(history
        .iter()
        .enumerate()
        .map(|(i, _)| json!({ "version": i + 1, "op": if i == 0 { "create" } else { "edit" }, "byAssistant": i == 0, "createdAt": i + 1 }))
        .collect::<Vec<_>>())
}

fn piece(inner: &Inner, id: &str, content: String) -> Value {
    let found = inner
        .made
        .lock()
        .unwrap()
        .iter()
        .find(|(k, v)| k == "artifacts" && v["id"] == id)
        .map(|(_, v)| v.clone());
    let Some(before) = found else { return Value::Null };
    let mut history = history_of(inner, &before, id);
    history.push(content.clone());
    let mut made = inner.made.lock().unwrap();
    let Some((_, a)) = made.iter_mut().find(|(k, v)| k == "artifacts" && v["id"] == id) else {
        return Value::Null;
    };
    a["history"] = json!(history);
    let version = a["version"].as_i64().unwrap_or(1) + 1;
    a["version"] = json!(version);
    a["lines"] = json!(content.lines().count());
    a["chars"] = json!(content.chars().count());
    let artifact = a.clone();
    drop(made);
    if let Some(name) = file_of(inner, id) {
        inner
            .files
            .lock()
            .unwrap()
            .insert(name, ("text/plain".to_string(), content.clone().into_bytes()));
    }
    json!({ "artifact": artifact, "version": version, "content": content, "versions": versions_of(&history) })
}

async fn artifact_view(State(inner): Inn, headers: HeaderMap, axum::extract::Path(id): Id, axum::extract::Query(q): Q) -> Response {
    if key_id(&inner, &headers).is_none() {
        return unauthorized();
    }
    noted(&inner, "GET", format!("/v1/artifacts/{id}"), json!(q));
    let found = inner
        .made
        .lock()
        .unwrap()
        .iter()
        .find(|(k, v)| k == "artifacts" && v["id"] == id)
        .map(|(_, v)| v.clone());
    let Some(artifact) = found else { return not_own() };
    let history = history_of(&inner, &artifact, &id);
    let version = q.get("version").and_then(|v| v.parse::<usize>().ok()).unwrap_or(history.len());
    let Some(content) = version.checked_sub(1).and_then(|i| history.get(i)) else {
        return not_own();
    };
    Json(json!({ "artifact": artifact, "version": version, "content": content, "versions": versions_of(&history) })).into_response()
}

async fn artifact_restore(State(inner): Inn, headers: HeaderMap, axum::extract::Path(id): Id, b: Sent) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    let b = body(b);
    noted(&inner, "POST", format!("/v1/artifacts/{id}/restore"), b.clone());
    let Some(at) = own_made(&inner, &me, "artifacts", &id) else {
        return not_own();
    };
    let artifact = inner.made.lock().unwrap()[at].1.clone();
    let history = history_of(&inner, &artifact, &id);
    let Some(content) = b["version"]
        .as_u64()
        .and_then(|v| (v as usize).checked_sub(1))
        .and_then(|i| history.get(i))
        .cloned()
    else {
        return (StatusCode::BAD_REQUEST, Json(json!({}))).into_response();
    };
    Json(piece(&inner, &id, content)).into_response()
}

async fn artifact_save(State(inner): Inn, headers: HeaderMap, axum::extract::Path(id): Id, b: Sent) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    let b = body(b);
    noted(&inner, "POST", format!("/v1/artifacts/{id}"), b.clone());
    if own_made(&inner, &me, "artifacts", &id).is_none() {
        return not_own();
    }
    let Some(content) = b["content"].as_str() else {
        return (StatusCode::BAD_REQUEST, Json(json!({}))).into_response();
    };
    Json(piece(&inner, &id, content.to_string())).into_response()
}

async fn artifact_cell(State(inner): Inn, headers: HeaderMap, axum::extract::Path(id): Id, b: Sent) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    let b = body(b);
    noted(&inner, "POST", format!("/v1/artifacts/{id}/cell"), b.clone());
    if own_made(&inner, &me, "artifacts", &id).is_none() {
        return not_own();
    }
    let current = file_of(&inner, &id)
        .and_then(|n| inner.files.lock().unwrap().get(&n).map(|(_, b)| String::from_utf8_lossy(b).to_string()))
        .unwrap_or_default();
    let (row, col) = (b["row"].as_u64().unwrap_or(0) as usize, b["col"].as_u64().unwrap_or(0) as usize);
    let mut rows: Vec<Vec<String>> = current.lines().map(|l| l.split(',').map(str::to_string).collect()).collect();
    if row > rows.len() {
        return (StatusCode::BAD_REQUEST, Json(json!({}))).into_response();
    }
    if row == rows.len() {
        rows.push(Vec::new());
    }
    if rows[row].len() <= col {
        rows[row].resize(col + 1, String::new());
    }
    rows[row][col] = b["value"].as_str().unwrap_or("").to_string();
    let next = rows.iter().map(|r| r.join(",")).collect::<Vec<_>>().join("\n");
    Json(piece(&inner, &id, next)).into_response()
}

async fn artifact_delete(State(inner): Inn, headers: HeaderMap, axum::extract::Path(id): Id) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    noted(&inner, "DELETE", format!("/v1/artifacts/{id}"), json!({}));
    let Some(at) = own_made(&inner, &me, "artifacts", &id) else {
        return not_own();
    };
    inner.made.lock().unwrap().remove(at);
    Json(json!({ "deleted": true })).into_response()
}

async fn written(State(inner): Inn, headers: HeaderMap, axum::extract::Query(q): Q) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    let offset = q.get("offset").and_then(|v| v.parse::<usize>().ok()).unwrap_or(0);
    let limit = q.get("limit").and_then(|v| v.parse::<usize>().ok()).unwrap_or(100);
    let all: Vec<Value> = inner
        .made
        .lock()
        .unwrap()
        .iter()
        .filter(|(k, v)| k == "written" && v["ownerKey"].as_str() == Some(me.as_str()))
        .map(|(_, v)| v.clone())
        .collect();
    let total = all.len();
    let items: Vec<Value> = all.into_iter().skip(offset).take(limit).collect();
    let shown = offset + items.len();
    Json(json!({ "items": items, "total": total, "next_offset": (shown < total).then_some(shown) })).into_response()
}

async fn forget(State(inner): Inn, headers: HeaderMap, axum::extract::Path(id): Id) -> Response {
    let Some(me) = key_id(&inner, &headers) else { return unauthorized() };
    noted(&inner, "POST", format!("/v1/made/{id}/forget"), json!({}));
    let Some(at) = own_made(&inner, &me, "written", &id) else { return not_own() };
    inner.made.lock().unwrap().remove(at);
    Json(json!({ "forgotten": true })).into_response()
}

impl Fake {
    pub fn add_job(&self, job: Value, output: &str, owner: &str) {
        self.inner.controls.lock().unwrap().jobs.push((job, output.to_string(), owner.to_string()));
    }

    pub fn add_run(&self, helper: Value, blocks: Value, owner: &str) {
        self.inner.controls.lock().unwrap().runs.push((helper, blocks, owner.to_string()));
    }

    pub fn changed_file(&self, at: i64, path: &str) {
        self.inner.controls.lock().unwrap().changed.push((at, path.to_string()));
    }

    pub fn set_specters(&self, book: Value) {
        self.inner.controls.lock().unwrap().specters = book;
    }

    pub fn set_rules(&self, rules: Value) {
        self.inner.controls.lock().unwrap().rules = rules;
    }

    pub fn add_made(&self, kind: &str, item: Value) {
        self.inner.made.lock().unwrap().push((kind.to_string(), item));
    }

    pub fn add_file(&self, name: &str, text: &str) {
        self.inner
            .files
            .lock()
            .unwrap()
            .insert(name.to_string(), ("text/plain".to_string(), text.as_bytes().to_vec()));
    }

    pub fn controls_asked(&self) -> Vec<(String, String, Value)> {
        self.inner.controls.lock().unwrap().asked.clone()
    }

    pub fn made_now(&self, kind: &str) -> Vec<Value> {
        self.inner
            .made
            .lock()
            .unwrap()
            .iter()
            .filter(|(k, _)| k == kind)
            .map(|(_, v)| v.clone())
            .collect()
    }

    pub fn job_now(&self, id: &str) -> Option<Value> {
        self.inner
            .controls
            .lock()
            .unwrap()
            .jobs
            .iter()
            .find(|(j, _, _)| j["id"] == id)
            .map(|(j, _, _)| j.clone())
    }
}
