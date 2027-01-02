pub mod fake;

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::Value;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;

use crate::app::App;
use crate::log::{Memory, Sink};
use crate::rules::{Rules, COOKIE, MCP_PATH, RULES};
use crate::store::{self, ActivityRow, JobRow};
use crate::{db, http, vault};

pub use fake::{Fail, Fake, FakeApproval, FakeFile, FakeRobot, FakeRun, FakeTool, Hearing, Turn, Voicing, SPOKEN_MS_PER_CHAR};

pub const WAIT: Duration = Duration::from_secs(20);
pub const SOON: Duration = Duration::from_secs(5);
pub const LONG: Duration = Duration::from_secs(60);

pub fn quick() -> Rules {
    Rules {
        liveness_every_ms: 100,
        liveness_dead_ms: 3_000,
        login_check_ms: 2_000,
        screen_grace_ms: 150,
        pace_permille: 10,
        pong_engram_wait_ms: 250,
        ..RULES
    }
}

pub struct TestWorld {
    pub app: Arc<App>,
    pub addr: SocketAddr,
    pub logs: Arc<Memory>,
    pub http: reqwest::Client,
    _dir: Option<tempfile::TempDir>,
}

pub struct Login {
    pub status: u16,
    pub cookie: Option<String>,
    pub set_cookie: String,
    pub body: Value,
}

pub struct Screen {
    ws: tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>,
    pub seen: Vec<Value>,
    cursor: usize,
}

pub async fn start() -> TestWorld {
    start_with(quick()).await
}

pub async fn start_with(rules: Rules) -> TestWorld {
    start_serving(rules, axum::Router::new()).await
}

pub async fn start_serving(rules: Rules, screen: axum::Router) -> TestWorld {
    let dir = tempfile::tempdir().unwrap();
    let conn = db::open(&dir.path().join("world.db")).unwrap();
    let logs = Arc::new(Memory::default());
    let sink: Arc<dyn Sink> = logs.clone();
    let app = App::new(conn, &vault::Memory::fresh(), rules, sink).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let (addr, _) = http::serve_until(Arc::clone(&app), listener, screen, std::future::pending()).await.unwrap();
    TestWorld {
        app,
        addr,
        logs,
        http: reqwest::Client::new(),
        _dir: Some(dir),
    }
}

pub async fn start_on(rules: Rules, path: std::path::PathBuf, runtime: &tokio::runtime::Runtime) -> TestWorld {
    start_on_with(rules, path, runtime, Box::new(vault::Memory::fresh())).await
}

pub async fn start_on_with(rules: Rules, path: std::path::PathBuf, runtime: &tokio::runtime::Runtime, keys: Box<dyn vault::Vault>) -> TestWorld {
    let (tx, rx) = tokio::sync::oneshot::channel();
    runtime.spawn(async move {
        let conn = db::open(&path).unwrap();
        let logs = Arc::new(Memory::default());
        let sink: Arc<dyn Sink> = logs.clone();
        let app = App::new(conn, keys.as_ref(), rules, sink).unwrap();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = http::serve(Arc::clone(&app), listener).await.unwrap();
        let _ = tx.send((app, addr, logs));
    });
    let (app, addr, logs) = rx.await.unwrap();
    TestWorld {
        app,
        addr,
        logs,
        http: reqwest::Client::new(),
        _dir: None,
    }
}

pub async fn eventually(what: &str, mut check: impl FnMut() -> bool) {
    let deadline = tokio::time::Instant::now() + WAIT;
    while !check() {
        assert!(tokio::time::Instant::now() < deadline, "timed out waiting for {what}");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}

impl TestWorld {
    pub fn url(&self, path: &str) -> String {
        format!("http://{}{path}", self.addr)
    }

    pub fn mcp(&self) -> String {
        self.url(MCP_PATH)
    }

    pub fn origin(&self) -> String {
        format!("http://{}", self.addr)
    }

    pub fn admin(&self) -> String {
        crate::setup::admin_secret(&self.app.data_dir).unwrap()
    }

    pub async fn health(&self) -> serde_json::Value {
        self.http
            .get(self.url("/health"))
            .header(crate::rules::ADMIN_HEADER, self.admin())
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap()
    }

    pub async fn profile(&self, name: &str) -> (Fake, i64) {
        let (fake, id, token) = self.unhooked(name).await;
        fake.connect(&self.mcp(), &token).await.unwrap();
        (fake, id)
    }

    pub async fn unhooked(&self, name: &str) -> (Fake, i64, String) {
        let fake = Fake::start().await;
        let (id, token) = self.app.add_connection(name, &fake.base_url).unwrap();
        (fake, id, token)
    }

    pub async fn login(&self, connection_id: i64, key: &str) -> Login {
        self.login_from(connection_id, key, None).await
    }

    pub async fn login_from(&self, connection_id: i64, key: &str, origin: Option<&str>) -> Login {
        let mut request = self
            .http
            .post(self.url("/api/login"))
            .json(&serde_json::json!({ "connection_id": connection_id, "api_key": key }));
        if let Some(origin) = origin {
            request = request.header("origin", origin);
        }
        let response = request.send().await.unwrap();
        let status = response.status().as_u16();
        let set_cookie = response.headers().get("set-cookie").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
        let cookie = set_cookie
            .split(';')
            .next()
            .and_then(|pair| pair.trim().strip_prefix(&format!("{COOKIE}=")))
            .filter(|v| !v.is_empty())
            .map(str::to_string);
        let body = response.json().await.unwrap_or(Value::Null);
        Login {
            status,
            cookie,
            set_cookie,
            body,
        }
    }

    pub async fn signed_in(&self, connection_id: i64, key: &str) -> (String, i64) {
        let login = self.login(connection_id, key).await;
        assert_eq!(login.status, 200, "{:?}", login.body);
        (login.cookie.unwrap(), login.body["world_id"].as_i64().unwrap())
    }

    pub async fn screen(&self, cookie: &str) -> Screen {
        self.screen_from(cookie, None).await.unwrap()
    }

    pub async fn screen_from(&self, cookie: &str, origin: Option<&str>) -> Result<Screen, String> {
        let mut request = format!("ws://{}/ws", self.addr).into_client_request().unwrap();
        request
            .headers_mut()
            .insert("cookie", HeaderValue::from_str(&format!("{COOKIE}={cookie}")).unwrap());
        if let Some(origin) = origin {
            request.headers_mut().insert("origin", HeaderValue::from_str(origin).unwrap());
        }
        let (ws, _) = tokio_tungstenite::connect_async(request).await.map_err(|e| e.to_string())?;
        Ok(Screen {
            ws,
            seen: Vec::new(),
            cursor: 0,
        })
    }

    pub fn jobs(&self, world_id: i64) -> Vec<JobRow> {
        store::jobs_of(&self.app.db(), world_id).unwrap()
    }

    pub fn activity(&self, world_id: i64) -> Vec<ActivityRow> {
        store::activity(&self.app.db(), world_id).unwrap()
    }

    pub fn world(&self, world_id: i64) -> Option<store::WorldRow> {
        store::world(&self.app.db(), world_id).unwrap()
    }

    pub fn holds(&self, connection_id: i64, wire: &Value) -> Vec<i64> {
        self.released(connection_id, wire).into_iter().map(|(_, ms)| ms).collect()
    }

    pub fn released(&self, connection_id: i64, wire: &Value) -> Vec<(i64, i64)> {
        let id = store::job_by_blackshard(&self.app.db(), connection_id, wire["id"].as_str().unwrap_or(""))
            .ok()
            .flatten()
            .map(|j| j.id)
            .unwrap_or_default();
        self.logs
            .all()
            .lines()
            .filter_map(|l| serde_json::from_str::<Value>(l).ok())
            .filter(|v| v["event"] == "held" && v["job"] == id.as_str())
            .filter_map(|v| Some((v["at"].as_i64()?, v["ms"].as_i64()?)))
            .collect()
    }

    pub fn session_world(&self, cookie: &str) -> Option<i64> {
        self.app.session(cookie).map(|s| s.world_id)
    }
}

impl Screen {
    pub async fn next(&mut self) -> Option<Value> {
        self.next_before(tokio::time::Instant::now() + WAIT).await
    }

    pub async fn next_before(&mut self, deadline: tokio::time::Instant) -> Option<Value> {
        let deadline = deadline.min(tokio::time::Instant::now() + WAIT);
        loop {
            match tokio::time::timeout_at(deadline, self.ws.next()).await.ok()?? {
                Ok(Message::Text(text)) => {
                    let value: Value = serde_json::from_str(text.as_str()).unwrap();
                    self.seen.push(value.clone());
                    return Some(value);
                }
                Ok(Message::Close(_)) | Err(_) => return None,
                Ok(_) => {}
            }
        }
    }

    /// Waits for the next event that matches, after the last one a wait returned. An event read
    /// before that point is history, even one that matches: a wait for something a later trigger
    /// causes must never be met by an older copy. Call `mark` before a trigger when the events
    /// read since the last wait came from before it. For an event that may already be in `seen`,
    /// because one trigger sends events in either order, use `seen_or_until`.
    pub async fn until(&mut self, what: &str, check: impl Fn(&Value) -> bool) -> Value {
        let from = self.cursor.min(self.seen.len());
        self.wait_from(from, what, check).await
    }

    /// Returns the first match from `from` on, or waits for one. Take `from` with `mark` just
    /// before the trigger. Then events that trigger sends in either order are all found, and
    /// nothing from before it is.
    pub async fn until_from(&mut self, from: usize, what: &str, check: impl Fn(&Value) -> bool) -> Value {
        self.wait_from(from.min(self.seen.len()), what, check).await
    }

    /// Returns the first match anywhere in `seen`, or waits for one. Use it only to look back on
    /// purpose, such as at the first snapshot. Use `until` or `until_from` for anything a
    /// trigger causes.
    pub async fn seen_or_until(&mut self, what: &str, check: impl Fn(&Value) -> bool) -> Value {
        self.wait_from(0, what, check).await
    }

    async fn wait_from(&mut self, from: usize, what: &str, check: impl Fn(&Value) -> bool) -> Value {
        if let Some(k) = self.seen[from..].iter().position(&check) {
            self.cursor = self.cursor.max(from + k + 1);
            return self.seen[from + k].clone();
        }
        let deadline = tokio::time::Instant::now() + LONG;
        loop {
            match self.next_before(deadline).await {
                Some(value) if check(&value) => {
                    self.cursor = self.seen.len();
                    return value;
                }
                Some(_) => {}
                None => panic!("the screen closed or went quiet before {what}; saw {:#?}", self.seen),
            }
        }
    }

    /// Everything read so far is history to the next `until`. Call it just before a trigger.
    pub fn mark(&mut self) -> usize {
        self.cursor = self.seen.len();
        self.cursor
    }

    /// Drops what was read so far, and its cursor with it. Use it instead of clearing `seen`.
    pub fn forget(&mut self) {
        self.seen.clear();
        self.cursor = 0;
    }

    /// Reads `seen` up to a marker instead of waiting for silence, which a living world never
    /// gives. It asks for a fresh snapshot and reads until that snapshot arrives. The server
    /// builds and queues it under the same lock and on the same queue as every event, so
    /// everything sent before the request is in `seen` when this returns.
    pub async fn caught_up(&mut self) -> Value {
        self.say(serde_json::json!({ "type": "snapshot" })).await;
        let deadline = tokio::time::Instant::now() + LONG;
        loop {
            match self.next_before(deadline).await {
                Some(value) if of_type("snapshot")(&value) => {
                    self.cursor = self.seen.len();
                    return value;
                }
                Some(_) => {}
                None => panic!("the screen closed or went quiet before the marker snapshot"),
            }
        }
    }

    /// Reads until `check` holds over everything seen from `from` on. Use it for events that the
    /// body's own tasks send later. `LONG` is only a guard against a hang.
    pub async fn until_seen(&mut self, from: usize, what: &str, check: impl Fn(&[Value]) -> bool) {
        let deadline = tokio::time::Instant::now() + LONG;
        while !check(&self.seen[from.min(self.seen.len())..]) {
            if self.next_before(deadline).await.is_none() {
                panic!(
                    "the screen closed or went quiet before {what}; saw {:#?}",
                    &self.seen[from.min(self.seen.len())..]
                );
            }
        }
        self.cursor = self.seen.len();
    }

    /// Keeps reading the screen while `work` runs, as a live screen does, and returns what `work` returns. A long
    /// computation in a test never leaves the socket unread up to the server's idle limit (`screen_idle_ms`), past
    /// which the server takes the screen for gone and closes the world.
    pub async fn reading_while<T>(&mut self, work: impl std::future::Future<Output = T>) -> T {
        tokio::pin!(work);
        loop {
            tokio::select! {
                done = &mut work => return done,
                read = tokio::time::timeout(SOON, self.ws.next()) => match read {
                    Ok(Some(Ok(Message::Text(text)))) => self.seen.push(serde_json::from_str(text.as_str()).unwrap()),
                    Ok(None) | Ok(Some(Err(_))) | Ok(Some(Ok(Message::Close(_)))) => return work.await,
                    _ => {}
                },
            }
        }
    }

    pub async fn closes(&mut self) -> bool {
        loop {
            match tokio::time::timeout(WAIT, self.ws.next()).await {
                Ok(None) | Ok(Some(Err(_))) | Ok(Some(Ok(Message::Close(_)))) => return true,
                Ok(Some(Ok(Message::Text(text)))) => self.seen.push(serde_json::from_str(text.as_str()).unwrap()),
                Ok(Some(Ok(_))) => {}
                Err(_) => return false,
            }
        }
    }

    pub async fn say(&mut self, value: Value) {
        self.ws.send(Message::Text(value.to_string().into())).await.unwrap();
    }

    pub async fn say_text(&mut self, text: &str) {
        self.ws.send(Message::Text(text.to_string().into())).await.unwrap();
    }

    pub async fn pong_within(&mut self, wait: std::time::Duration) -> bool {
        self.ws.send(Message::Ping(b"ping".to_vec().into())).await.unwrap();
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            match tokio::time::timeout_at(deadline, self.ws.next()).await {
                Ok(Some(Ok(Message::Pong(_)))) => return true,
                Ok(Some(Ok(Message::Text(text)))) => self.seen.push(serde_json::from_str(text.as_str()).unwrap()),
                Ok(Some(Ok(_))) => {}
                _ => return false,
            }
        }
    }
}

/// Makes events late, as a loaded machine does. It holds every world's body for `ms` on a thread
/// of its own, so the body's tasks send later, and it holds the screen writer for as long, so
/// what is already queued is delivered later. Tests call it right after a trigger, so the
/// late-event case runs on every pass.
pub fn lag(app: &Arc<App>, ms: u64) {
    *crate::app::lock(&app.screen_gap) = Some(std::time::Instant::now() + Duration::from_millis(ms));
    let app = Arc::clone(app);
    let (held, holding) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let stages = app.body.guard();
        let _ = held.send(());
        std::thread::sleep(Duration::from_millis(ms));
        drop(stages);
    });
    let _ = holding.recv();
}

/// Holds the screen writer from now until `release_in` lets it go, as a writer starved through a
/// whole trigger is. Every event the trigger sends is then still queued when the trigger returns.
pub struct HeldScreens(Arc<App>);

pub fn hold_screens(app: &Arc<App>) -> HeldScreens {
    *crate::app::lock(&app.screen_gap) = Some(std::time::Instant::now() + Duration::from_secs(3_600));
    HeldScreens(Arc::clone(app))
}

impl HeldScreens {
    pub fn release_in(self, ms: u64) {
        *crate::app::lock(&self.0.screen_gap) = Some(std::time::Instant::now() + Duration::from_millis(ms));
    }
}

impl Drop for HeldScreens {
    fn drop(&mut self) {
        let mut gap = crate::app::lock(&self.0.screen_gap);
        if gap.is_some_and(|until| until > std::time::Instant::now() + Duration::from_secs(60)) {
            *gap = None;
        }
    }
}

pub fn of_type(kind: &'static str) -> impl Fn(&Value) -> bool {
    move |v| v["event"]["type"] == kind
}

pub struct Relay {
    pub addr: SocketAddr,
    target: Arc<std::sync::Mutex<SocketAddr>>,
    pipes: Arc<std::sync::Mutex<Vec<tokio::task::AbortHandle>>>,
    accepting: tokio::task::JoinHandle<()>,
}

impl Relay {
    pub async fn to(target: SocketAddr) -> Relay {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let target = Arc::new(std::sync::Mutex::new(target));
        let pipes: Arc<std::sync::Mutex<Vec<tokio::task::AbortHandle>>> = Arc::default();
        let (to, kept) = (Arc::clone(&target), Arc::clone(&pipes));
        let accepting = tokio::spawn(async move {
            while let Ok((mut near, _)) = listener.accept().await {
                let at = *to.lock().unwrap();
                let pipe = tokio::spawn(async move {
                    if let Ok(Ok(mut far)) = tokio::time::timeout(SOON, tokio::net::TcpStream::connect(at)).await {
                        let _ = tokio::io::copy_bidirectional(&mut near, &mut far).await;
                    }
                });
                kept.lock().unwrap().push(pipe.abort_handle());
            }
        });
        Relay {
            addr,
            target,
            pipes,
            accepting,
        }
    }

    pub fn url(&self, path: &str) -> String {
        format!("http://{}{path}", self.addr)
    }

    pub fn point(&self, target: SocketAddr) {
        *self.target.lock().unwrap() = target;
        for pipe in self.pipes.lock().unwrap().drain(..) {
            pipe.abort();
        }
    }
}

impl Drop for Relay {
    fn drop(&mut self) {
        self.accepting.abort();
        for pipe in self.pipes.lock().unwrap().drain(..) {
            pipe.abort();
        }
    }
}

pub struct OwnedRuntime(Option<tokio::runtime::Runtime>);

impl Default for OwnedRuntime {
    fn default() -> OwnedRuntime {
        OwnedRuntime(Some(
            tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap(),
        ))
    }
}

impl OwnedRuntime {
    pub fn get(&self) -> &tokio::runtime::Runtime {
        self.0.as_ref().unwrap()
    }
}

impl Drop for OwnedRuntime {
    fn drop(&mut self) {
        if let Some(runtime) = self.0.take() {
            runtime.shutdown_background();
        }
    }
}
