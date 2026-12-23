use std::collections::{HashMap, VecDeque};
use std::convert::Infallible;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use rmcp::model::{CallToolRequestParams, CallToolResult};
use rmcp::service::{RoleClient, RunningService};
use rmcp::transport::streamable_http_client::{StreamableHttpClientTransport, StreamableHttpClientTransportConfig};
use rmcp::ServiceExt;
use serde_json::{json, Value};
use tokio::sync::{mpsc, Notify};

#[derive(Clone, Debug)]
pub struct FakeKey {
    pub secret: String,
    pub key_id: String,
    pub person_id: Option<String>,
    pub name: String,
    pub revoked: bool,
}

#[derive(Clone, Debug)]
pub struct FakeTool {
    pub name: String,
    pub input: Value,
    pub result: String,
}

#[derive(Clone, Default)]
pub struct Turn {
    pub answer: String,
    pub tools: Vec<FakeTool>,
    pub silent_hooks: bool,
    pub started: Option<Arc<Notify>>,
    pub hold: Option<Arc<Notify>>,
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

struct Inner {
    keys: Mutex<Vec<FakeKey>>,
    turns: Mutex<VecDeque<Turn>>,
    hooked: Mutex<Option<Arc<Hooked>>>,
    silent_models: AtomicBool,
    calls: Mutex<Vec<(String, Value, Value)>>,
    answers: Mutex<Vec<(String, Value, i64)>>,
    chats: Mutex<Vec<(Value, Value)>>,
    ran: AtomicUsize,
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

fn unauthorized() -> Response {
    (StatusCode::UNAUTHORIZED, Json(json!({ "error": { "message": "The key is missing, wrong or revoked.", "type": "invalid_request_error", "param": null, "code": "invalid_api_key" } }))).into_response()
}

fn chunk(delta: Value, finish: Value) -> String {
    let body = json!({ "id": "chatcmpl-fake", "object": "chat.completion.chunk", "created": 1764900000, "model": "blackshard", "choices": [{ "index": 0, "delta": delta, "finish_reason": finish }] });
    format!("data: {body}\n\n")
}

impl Inner {
    fn key_of(&self, headers: &HeaderMap) -> Option<FakeKey> {
        let presented = headers.get("authorization")?.to_str().ok()?.strip_prefix("Bearer ")?.to_string();
        self.keys.lock().unwrap().iter().find(|k| k.secret == presented && !k.revoked).cloned()
    }
}

async fn models(State(inner): State<Arc<Inner>>, headers: HeaderMap) -> Response {
    if inner.silent_models.load(Ordering::SeqCst) {
        tokio::time::sleep(Duration::from_secs(3600)).await;
    }
    match inner.key_of(&headers) {
        Some(_) => Json(json!({ "object": "list", "data": [{ "id": "blackshard", "object": "model", "created": 1764900000, "owned_by": "blackshard" }] }))
            .into_response(),
        None => unauthorized(),
    }
}

async fn completions(State(inner): State<Arc<Inner>>, headers: HeaderMap, Json(body): Json<Value>) -> Response {
    let Some(key) = inner.key_of(&headers) else { return unauthorized() };
    let mut owner = json!({ "type": "key", "key_id": key.key_id, "name": key.name });
    if let Some(person) = &key.person_id {
        owner["person_id"] = json!(person);
    }
    let mut job = json!({ "id": uuid::Uuid::new_v4().to_string(), "source": "api", "owner": owner, "conversation_id": format!("work-{}", key.key_id) });
    if let Some(metadata) = body.get("metadata").filter(|m| m.is_object()) {
        job["metadata"] = metadata.clone();
    }
    inner.chats.lock().unwrap().push((body, job.clone()));
    let turn = inner.turns.lock().unwrap().pop_front().unwrap_or_else(|| Turn {
        answer: "Merhaba".into(),
        ..Turn::default()
    });
    let (tx, rx) = mpsc::unbounded_channel::<String>();
    let fake = Fake {
        base_url: String::new(),
        inner: Arc::clone(&inner),
    };
    tokio::spawn(async move { fake.play(job, turn, tx).await });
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
            turns: Mutex::new(VecDeque::new()),
            hooked: Mutex::new(None),
            silent_models: AtomicBool::new(false),
            calls: Mutex::new(Vec::new()),
            answers: Mutex::new(Vec::new()),
            chats: Mutex::new(Vec::new()),
            ran: AtomicUsize::new(0),
        });
        let router = Router::new()
            .route("/v1/models", get(models))
            .route("/v1/chat/completions", post(completions))
            .with_state(Arc::clone(&inner));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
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
        });
        secret
    }

    pub fn revoke(&self, key_id: &str) {
        for key in self.inner.keys.lock().unwrap().iter_mut().filter(|k| k.key_id == key_id) {
            key.revoked = true;
        }
    }

    pub fn silence_models(&self, silent: bool) {
        self.inner.silent_models.store(silent, Ordering::SeqCst);
    }

    pub fn turn(&self, turn: Turn) {
        self.inner.turns.lock().unwrap().push_back(turn);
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
        let params: CallToolRequestParams = serde_json::from_value(json!({ "name": crate::hooks::INFO, "arguments": {} })).unwrap();
        let info = hooks.peer().call_tool(params).await.map_err(|e| e.to_string())?;
        let protocol = answer_of(&info).get("protocol").and_then(Value::as_u64).ok_or("no protocol")?;
        if protocol != 1 {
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

    pub async fn tool_end(&self, job: &Value, call_id: &str, name: &str, status: &str, result: &str) -> Result<Value, String> {
        self.send(
            crate::hooks::TOOL_END,
            event(job, json!({ "tool": { "call_id": call_id, "name": name, "status": status, "result": result } })),
        )
        .await
    }

    pub async fn approval(&self, job: &Value, call_id: &str, name: &str, state: &str) -> Result<Value, String> {
        self.send(
            crate::hooks::APPROVAL,
            event(job, json!({ "tool": { "call_id": call_id, "name": name, "input": {} }, "state": state })),
        )
        .await
    }

    pub async fn job_end(&self, job: &Value, status: &str, final_text: &str) -> Result<Value, String> {
        self.send(
            crate::hooks::JOB_END,
            event(job, json!({ "status": status, "final_text": final_text, "error": null })),
        )
        .await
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
            hold.notified().await;
        }
        for (i, tool) in turn.tools.iter().enumerate() {
            let call_id = format!("call-{i}-{}", uuid::Uuid::new_v4().simple());
            let run = if hooked {
                self.tool_start(&job, &call_id, &tool.name, tool.input.clone())
                    .await
                    .map(|a| a["decision"] == "run")
                    .unwrap_or(true)
            } else {
                true
            };
            if run {
                self.inner.ran.fetch_add(1, Ordering::SeqCst);
                if hooked {
                    let _ = self.tool_end(&job, &call_id, &tool.name, "done", &tool.result).await;
                }
            }
        }
        let _ = tx.send(chunk(json!({ "role": "assistant", "content": "" }), Value::Null));
        let middle = turn.answer.char_indices().nth(turn.answer.chars().count() / 2).map(|(i, _)| i).unwrap_or(0);
        for piece in [&turn.answer[..middle], &turn.answer[middle..]].into_iter().filter(|p| !p.is_empty()) {
            let _ = tx.send(chunk(json!({ "content": piece }), Value::Null));
        }
        let _ = tx.send(chunk(json!({}), json!("stop")));
        let _ = tx.send(format!("data: {}\n\n", json!({ "id": "chatcmpl-fake", "object": "chat.completion.chunk", "choices": [], "usage": { "prompt_tokens": 10, "completion_tokens": 2, "total_tokens": 12 } })));
        let _ = tx.send("data: [DONE]\n\n".into());
        drop(tx);
        if hooked {
            let _ = self.job_end(&job, "done", &turn.answer).await;
        }
    }
}
