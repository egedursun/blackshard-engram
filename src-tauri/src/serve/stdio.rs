use std::io::{BufRead, Write};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};

pub const COMMAND: &str = "mcp";
pub const KEY_VAR: &str = "BLACKSHARD_API_KEY";
pub const URL_VAR: &str = "BLACKSHARD_MCP_URL";
const DEFAULT_URL: &str = "http://127.0.0.1:7731/mcp";
const UNREACHABLE: i64 = -32000;
const PARSE_ERROR: i64 = -32700;

pub fn requested() -> bool {
    std::env::args().nth(1).as_deref() == Some(COMMAND)
}

#[derive(Default)]
struct Session {
    id: Option<String>,
    protocol: Option<String>,
    init: Option<Value>,
    listening: u64,
}

struct Bridge {
    client: reqwest::Client,
    url: String,
    key: String,
    session: Mutex<Session>,
    out: Mutex<Box<dyn Write + Send>>,
}

fn rpc_error(id: Value, code: i64, message: String) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

fn sse_messages(body: &str) -> Vec<Value> {
    let mut messages = Vec::new();
    let mut data = String::new();
    for line in body.lines().chain(std::iter::once("")) {
        if line.is_empty() {
            if let Ok(value) = serde_json::from_str::<Value>(data.trim()) {
                messages.push(value);
            }
            data.clear();
        } else if let Some(rest) = line.strip_prefix("data:") {
            if !data.is_empty() {
                data.push('\n');
            }
            data.push_str(rest.strip_prefix(' ').unwrap_or(rest));
        }
    }
    messages
}

fn http_error_message(status: reqwest::StatusCode, body: &str) -> String {
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v.pointer("/error/message").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_else(|| format!("HTTP {status}"))
}

impl Bridge {
    fn emit(&self, message: &Value) {
        let mut out = self.out.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let _ = writeln!(out, "{message}");
        let _ = out.flush();
    }

    fn session(&self) -> std::sync::MutexGuard<'_, Session> {
        self.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn post(&self, message: &Value, initialize: bool) -> reqwest::RequestBuilder {
        let mut request = self
            .client
            .post(&self.url)
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .header(reqwest::header::ACCEPT, "application/json, text/event-stream")
            .header(reqwest::header::AUTHORIZATION, format!("Bearer {}", self.key))
            .body(message.to_string());
        let session = self.session();
        if let Some(sid) = &session.id {
            request = request.header("mcp-session-id", sid);
        }
        if let Some(version) = session.protocol.as_ref().filter(|_| !initialize) {
            request = request.header("mcp-protocol-version", version);
        }
        request
    }

    async fn forward(self: &Arc<Self>, message: Value) {
        self.forward_once(message, true).await;
    }

    async fn forward_once(self: &Arc<Self>, message: Value, retry: bool) {
        let id = message.get("id").cloned().filter(|_| message.get("method").is_some());
        let initialize = message.get("method").and_then(Value::as_str) == Some("initialize");
        if initialize {
            let mut session = self.session();
            session.init = Some(message.clone());
            session.id = None;
        }
        let had_session = self.session().id.is_some();
        let response = match self.post(&message, initialize).send().await {
            Ok(r) => r,
            Err(_) => {
                if let Some(id) = id {
                    self.emit(&rpc_error(id, UNREACHABLE, crate::t!("core.serve.bridge_unreachable", url = self.url)));
                }
                return;
            }
        };
        if response.status() == reqwest::StatusCode::NOT_FOUND && had_session && !initialize && retry && self.reinitialize().await {
            return Box::pin(self.forward_once(message, false)).await;
        }
        if let Some(sid) = response.headers().get("mcp-session-id").and_then(|v| v.to_str().ok()) {
            self.session().id = Some(sid.to_string());
        }
        let status = response.status();
        let event_stream = response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).is_some_and(|v| v.starts_with("text/event-stream"));
        let body = response.text().await.unwrap_or_default();
        if !status.is_success() {
            if let Some(id) = id {
                self.emit(&rpc_error(id, UNREACHABLE, http_error_message(status, &body)));
            }
            return;
        }
        let messages = if event_stream {
            sse_messages(&body)
        } else {
            match serde_json::from_str::<Value>(&body) {
                Ok(Value::Array(items)) => items,
                Ok(value) => vec![value],
                Err(_) => Vec::new(),
            }
        };
        for reply in messages {
            if initialize {
                if let Some(version) = reply.pointer("/result/protocolVersion").and_then(Value::as_str) {
                    self.session().protocol = Some(version.to_string());
                }
            }
            self.emit(&reply);
        }
        if initialize && self.session().id.is_some() {
            self.start_listening();
        }
    }

    async fn reinitialize(self: &Arc<Self>) -> bool {
        let Some(init) = self.session().init.clone() else { return false };
        self.session().id = None;
        let Ok(response) = self.post(&init, true).send().await else { return false };
        let Some(sid) = response.headers().get("mcp-session-id").and_then(|v| v.to_str().ok()).map(str::to_string) else { return false };
        if !response.status().is_success() {
            return false;
        }
        self.session().id = Some(sid);
        let initialized = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
        if self.post(&initialized, false).send().await.is_err() {
            return false;
        }
        self.start_listening();
        true
    }

    fn start_listening(self: &Arc<Self>) {
        let generation = {
            let mut session = self.session();
            session.listening += 1;
            session.listening
        };
        let bridge = Arc::clone(self);
        tokio::spawn(async move { bridge.listen(generation).await });
    }

    async fn listen(&self, generation: u64) {
        loop {
            let (sid, version) = {
                let session = self.session();
                if session.listening != generation {
                    return;
                }
                let Some(sid) = session.id.clone() else { return };
                (sid, session.protocol.clone())
            };
            let mut request = self
                .client
                .get(&self.url)
                .header(reqwest::header::ACCEPT, "text/event-stream")
                .header(reqwest::header::AUTHORIZATION, format!("Bearer {}", self.key))
                .header("mcp-session-id", sid);
            if let Some(version) = version {
                request = request.header("mcp-protocol-version", version);
            }
            match request.send().await {
                Ok(mut response) if response.status().is_success() => {
                    let mut buffer: Vec<u8> = Vec::new();
                    while let Ok(Some(chunk)) = response.chunk().await {
                        if self.session().listening != generation {
                            return;
                        }
                        buffer.extend_from_slice(&chunk);
                        while let Some(at) = buffer.windows(2).position(|w| w == b"\n\n") {
                            let block: Vec<u8> = buffer.drain(..at + 2).collect();
                            for message in sse_messages(&String::from_utf8_lossy(&block)) {
                                self.emit(&message);
                            }
                        }
                    }
                }
                Ok(response) if matches!(response.status().as_u16(), 404 | 405) => return,
                _ => {}
            }
            tokio::time::sleep(Duration::from_secs(crate::rules::LOCAL.bridge_retry_seconds as u64)).await;
        }
    }
}

fn in_order(message: &Value) -> bool {
    let method = message.get("method").and_then(Value::as_str);
    method == Some("initialize") || (method.is_some_and(|m| m != "notifications/cancelled") && message.get("id").is_none())
}

pub fn run() -> i32 {
    let url = std::env::var(URL_VAR).ok().filter(|u| !u.trim().is_empty()).unwrap_or_else(|| DEFAULT_URL.to_string());
    let key = std::env::var(KEY_VAR).unwrap_or_default().trim().to_string();
    if key.is_empty() {
        eprintln!("{}", crate::t!("core.serve.bridge_no_key"));
    }
    let Ok(runtime) = tokio::runtime::Builder::new_current_thread().enable_all().build() else { return 1 };
    let Ok(client) = reqwest::Client::builder().no_proxy().connect_timeout(Duration::from_secs(crate::rules::LOCAL.bridge_connect_seconds as u64)).build() else { return 1 };
    let bridge = Arc::new(Bridge { client, url, key, session: Mutex::new(Session::default()), out: Mutex::new(Box::new(std::io::stdout())) });
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            if tx.send(line).is_err() {
                break;
            }
        }
    });
    runtime.block_on(async move {
        let mut tasks = tokio::task::JoinSet::new();
        while let Some(line) = rx.recv().await {
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            match serde_json::from_str::<Value>(line) {
                Ok(message) if in_order(&message) => {
                    while tasks.join_next().await.is_some() {}
                    bridge.forward(message).await;
                }
                Ok(message) => {
                    let bridge = Arc::clone(&bridge);
                    tasks.spawn(async move { bridge.forward(message).await });
                }
                Err(e) => bridge.emit(&rpc_error(Value::Null, PARSE_ERROR, e.to_string())),
            }
            while tasks.try_join_next().is_some() {}
        }
        while tasks.join_next().await.is_some() {}
    });
    0
}

#[cfg(test)]
#[derive(Clone, Default)]
struct Captured(Arc<Mutex<Vec<u8>>>);

#[cfg(test)]
impl Write for Captured {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[cfg(test)]
pub(crate) struct Relay {
    bridge: Arc<Bridge>,
    out: Captured,
}

#[cfg(test)]
impl Relay {
    pub(crate) fn new(url: &str, key: &str) -> Self {
        let out = Captured::default();
        let bridge = Arc::new(Bridge { client: reqwest::Client::new(), url: url.to_string(), key: key.to_string(), session: Mutex::new(Session::default()), out: Mutex::new(Box::new(out.clone())) });
        Self { bridge, out }
    }

    pub(crate) async fn send(&self, message: Value) -> Option<Value> {
        let before = self.lines().len();
        self.bridge.forward(message).await;
        self.lines().get(before).cloned()
    }

    pub(crate) fn lines(&self) -> Vec<Value> {
        String::from_utf8_lossy(&self.out.0.lock().unwrap()).lines().filter_map(|l| serde_json::from_str(l).ok()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initialize_and_notifications_go_in_order_requests_in_parallel() {
        assert!(in_order(&json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize" })));
        assert!(in_order(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })));
        assert!(!in_order(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })));
        assert!(!in_order(&json!({ "jsonrpc": "2.0", "id": 3, "result": {} })));
        assert!(!in_order(&json!({ "jsonrpc": "2.0", "method": "notifications/cancelled", "params": { "requestId": 2 } })), "a cancellation must not wait for the call it cancels");
    }

    mod integration {
        use super::*;

        #[test]
        fn event_streams_are_split_into_messages() {
            let body = "retry: 3000\ndata:\n\nid: 1\ndata: {\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{}}\n\ndata: {\"jsonrpc\":\"2.0\",\ndata: \"id\":2,\"result\":{}}\n";
            let messages = sse_messages(body);
            assert_eq!(messages.len(), 2);
            assert_eq!(messages[1]["id"], 2);
            assert_eq!(http_error_message(reqwest::StatusCode::UNAUTHORIZED, r#"{"error":{"message":"bad key"}}"#), "bad key");
            assert_eq!(http_error_message(reqwest::StatusCode::BAD_GATEWAY, "oops"), "HTTP 502 Bad Gateway");
        }

        #[derive(Clone, Default)]
        struct Out(Arc<Mutex<Vec<u8>>>);

        impl Write for Out {
            fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
                self.0.lock().unwrap().extend_from_slice(bytes);
                Ok(bytes.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }

        impl Out {
            fn lines(&self) -> Vec<Value> {
                String::from_utf8_lossy(&self.0.lock().unwrap()).lines().filter_map(|l| serde_json::from_str(l).ok()).collect()
            }
        }

        type Call = (String, Option<String>, Option<String>);

        #[derive(Default)]
        struct Upstream {
            sessions: Mutex<u32>,
            live: Mutex<Option<String>>,
            seen: Mutex<Vec<Call>>,
        }

        async fn upstream() -> (String, Arc<Upstream>) {
            use axum::http::{HeaderMap, StatusCode};
            use axum::response::IntoResponse;
            let state = Arc::new(Upstream::default());
            let post = {
                let state = Arc::clone(&state);
                move |headers: HeaderMap, body: String| {
                    let state = Arc::clone(&state);
                    async move {
                        let message: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
                        let sid = headers.get("mcp-session-id").and_then(|v| v.to_str().ok()).map(str::to_string);
                        let method = message["method"].as_str().unwrap_or("").to_string();
                        state.seen.lock().unwrap().push((method.clone(), sid.clone(), headers.get("authorization").and_then(|v| v.to_str().ok()).map(str::to_string)));
                        if headers.get("authorization").and_then(|v| v.to_str().ok()) != Some("Bearer bsk_test") {
                            return (StatusCode::UNAUTHORIZED, [("content-type", "application/json")], r#"{"error":{"message":"bad key"}}"#.to_string()).into_response();
                        }
                        if method == "initialize" {
                            let id = { let mut n = state.sessions.lock().unwrap(); *n += 1; format!("s{n}") };
                            *state.live.lock().unwrap() = Some(id.clone());
                            let reply = json!({ "jsonrpc": "2.0", "id": message["id"], "result": { "protocolVersion": "2025-06-18" } });
                            return (StatusCode::OK, [("content-type", "text/event-stream"), ("mcp-session-id", id.as_str())], format!("data: {reply}\n\n")).into_response();
                        }
                        if sid != *state.live.lock().unwrap() {
                            return (StatusCode::NOT_FOUND, [("content-type", "application/json")], "{}".to_string()).into_response();
                        }
                        if message.get("id").is_none() {
                            return (StatusCode::ACCEPTED, [("content-type", "application/json")], String::new()).into_response();
                        }
                        let reply = json!([{ "jsonrpc": "2.0", "id": message["id"], "result": { "method": method } }]);
                        (StatusCode::OK, [("content-type", "application/json")], reply.to_string()).into_response()
                    }
                }
            };
            let get = |headers: HeaderMap| async move {
                let _ = headers;
                (StatusCode::METHOD_NOT_ALLOWED, "").into_response()
            };
            let app = axum::Router::new().route("/mcp", axum::routing::post(post).get(get));
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("http://{}/mcp", listener.local_addr().unwrap());
            tokio::spawn(async move {
                let _ = axum::serve(listener, app).await;
            });
            (url, state)
        }

        fn bridge(url: &str, key: &str, out: &Out) -> Arc<Bridge> {
            Arc::new(Bridge { client: reqwest::Client::new(), url: url.to_string(), key: key.to_string(), session: Mutex::new(Session::default()), out: Mutex::new(Box::new(out.clone())) })
        }

        #[tokio::test]
        async fn the_bridge_relays_json_rpc_keeps_the_session_and_reconnects_once_it_is_lost() {
            let (url, upstream) = upstream().await;
            let out = Out::default();
            let b = bridge(&url, "bsk_test", &out);
            b.forward(json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} })).await;
            b.forward(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
            b.forward(json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).await;
            assert_eq!(out.lines().iter().map(|m| m["id"].clone()).collect::<Vec<_>>(), [json!(1), json!(2)]);
            assert_eq!(b.session().protocol.as_deref(), Some("2025-06-18"));
            *upstream.live.lock().unwrap() = Some("restarted".into());
            b.forward(json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call" })).await;
            assert_eq!(out.lines().last().unwrap()["result"]["method"], "tools/call", "a lost session is opened again and the call retried");
            assert_eq!(*upstream.sessions.lock().unwrap(), 2);
            assert!(upstream.seen.lock().unwrap().iter().all(|(_, _, key)| key.as_deref() == Some("Bearer bsk_test")));
        }

        #[tokio::test]
        async fn a_wrong_key_or_a_missing_server_answers_the_client_with_an_error() {
            let (url, _) = upstream().await;
            let out = Out::default();
            bridge(&url, "bsk_wrong", &out).forward(json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/list" })).await;
            let refused = &out.lines()[0];
            assert_eq!((refused["id"].clone(), refused["error"]["message"].as_str()), (json!(7), Some("bad key")));
            let gone = Out::default();
            let missing = bridge("http://127.0.0.1:9/mcp", "bsk_test", &gone);
            missing.forward(json!({ "jsonrpc": "2.0", "id": 8, "method": "tools/list" })).await;
            missing.forward(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
            let lines = gone.lines();
            assert_eq!(lines.len(), 1, "a notification gets no error back");
            assert_eq!(lines[0]["error"]["code"], UNREACHABLE);
            assert!(!missing.clone().reinitialize().await, "nothing to reinitialize without an initialize");
        }

        #[tokio::test]
        async fn server_messages_on_the_listening_stream_reach_the_client() {
            use axum::http::{HeaderMap, StatusCode};
            use axum::response::IntoResponse;
            type Opened = (Option<String>, Option<String>);
            let asked: Arc<Mutex<Vec<Opened>>> = Arc::default();
            let seen = Arc::clone(&asked);
            let post = |body: String| async move {
                let message: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
                if message["method"] == "initialize" {
                    let reply = json!({ "jsonrpc": "2.0", "id": message["id"], "result": { "protocolVersion": "2025-06-18" } });
                    return (StatusCode::OK, [("content-type", "application/json"), ("mcp-session-id", "live")], reply.to_string()).into_response();
                }
                (StatusCode::OK, [("content-type", "application/json"), ("mcp-session-id", "live")], "not json".to_string()).into_response()
            };
            let get = move |headers: HeaderMap| {
                let seen = Arc::clone(&seen);
                async move {
                    let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).map(str::to_string);
                    seen.lock().unwrap().push((header("mcp-session-id"), header("mcp-protocol-version")));
                    let note = json!({ "jsonrpc": "2.0", "method": "notifications/tools/list_changed" });
                    (StatusCode::OK, [("content-type", "text/event-stream")], format!(": hi\n\ndata: {note}\n\n")).into_response()
                }
            };
            let app = axum::Router::new().route("/mcp", axum::routing::post(post).get(get));
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("http://{}/mcp", listener.local_addr().unwrap());
            tokio::spawn(async move {
                let _ = axum::serve(listener, app).await;
            });
            let out = Out::default();
            let b = bridge(&url, "bsk_test", &out);
            b.forward(json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} })).await;
            b.forward(json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).await;
            let started = std::time::Instant::now();
            while !out.lines().iter().any(|m| m["method"] == "notifications/tools/list_changed") {
                assert!(started.elapsed() < Duration::from_secs(10), "{:?}", out.lines());
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            assert_eq!(asked.lock().unwrap()[0], (Some("live".to_string()), Some("2025-06-18".to_string())), "the stream is opened for the live session and version");
            assert_eq!(out.lines().iter().filter(|m| m.get("id").is_some()).count(), 1, "an unreadable answer sends nothing");
            b.session().listening += 1;
        }
    }
}
