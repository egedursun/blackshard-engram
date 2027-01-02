#![allow(dead_code)]

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use axum::body::Bytes;
use axum::http::{HeaderMap, Method, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use collective_protocol::{ErrorBody, ErrorCode};
use serde_json::Value;

use crate::state::AppState;
use crate::user_data::UserData;

pub struct TempDir(PathBuf);

impl TempDir {
    pub fn new(tag: &str) -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!("bs-{tag}-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::SeqCst)));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        crate::testing::remove_tree(&self.0);
    }
}

#[derive(Clone, Debug)]
pub struct Seen {
    pub method: String,
    pub path: String,
    pub query: String,
    pub headers: HeaderMap,
    pub body: Vec<u8>,
}

impl Seen {
    pub fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or(Value::Null)
    }

    pub fn header(&self, name: &str) -> Option<String> {
        self.headers.get(name).and_then(|v| v.to_str().ok()).map(str::to_string)
    }
}

pub type Reply = Arc<dyn Fn(&Seen) -> (u16, Vec<u8>) + Send + Sync>;

#[derive(Clone, Default)]
struct Book {
    routes: Arc<Mutex<Vec<(String, String, Reply)>>>,
    seen: Arc<Mutex<Vec<Seen>>>,
}

fn matches(pattern: &str, path: &str) -> bool {
    if let Some(prefix) = pattern.strip_suffix("/*") {
        return path == prefix || path.starts_with(&format!("{prefix}/"));
    }
    let want: Vec<&str> = pattern.split('/').collect();
    let got: Vec<&str> = path.split('/').collect();
    want.len() == got.len() && want.iter().zip(&got).all(|(w, g)| (w.starts_with('{') && w.ends_with('}') && !g.is_empty()) || w == g)
}

async fn answer(axum::extract::State(book): axum::extract::State<Book>, method: Method, uri: Uri, headers: HeaderMap, body: Bytes) -> Response {
    let seen = Seen { method: method.to_string(), path: uri.path().to_string(), query: uri.query().unwrap_or("").to_string(), headers, body: body.to_vec() };
    book.seen.lock().unwrap().push(seen.clone());
    let reply = book.routes.lock().unwrap().iter().rev().find(|(m, p, _)| m == method.as_str() && matches(p, &seen.path)).map(|(_, _, r)| Arc::clone(r));
    let (status, bytes) = match reply {
        Some(reply) => reply(&seen),
        None => (404, serde_json::to_vec(&ErrorBody::new(ErrorCode::Malformed)).unwrap()),
    };
    (StatusCode::from_u16(status).unwrap(), [(axum::http::header::CONTENT_TYPE, "application/json")], bytes).into_response()
}

pub struct Fake {
    pub url: String,
    book: Book,
    task: tokio::task::JoinHandle<()>,
    held: Option<tokio::sync::OwnedMutexGuard<()>>,
}

fn turns() -> Arc<tokio::sync::Mutex<()>> {
    static TURNS: std::sync::OnceLock<Arc<tokio::sync::Mutex<()>>> = std::sync::OnceLock::new();
    Arc::clone(TURNS.get_or_init(Arc::default))
}

pub async fn turn() -> tokio::sync::OwnedMutexGuard<()> {
    turns().lock_owned().await
}

pub fn turn_blocking() -> tokio::sync::OwnedMutexGuard<()> {
    turns().blocking_lock_owned()
}

impl Fake {
    pub async fn start() -> Self {
        let book = Book::default();
        let app = axum::Router::new().fallback(answer).with_state(book.clone());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let task = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        Self { url, book, task, held: None }
    }

    pub async fn current() -> Self {
        let turn = turn().await;
        let mut fake = Self::start().await;
        std::env::set_var(super::client::ENV, &fake.url);
        fake.held = Some(turn);
        fake
    }

    pub fn on(&self, method: &str, pattern: &str, reply: impl Fn(&Seen) -> (u16, Vec<u8>) + Send + Sync + 'static) {
        self.book.routes.lock().unwrap().push((method.to_string(), pattern.to_string(), Arc::new(reply)));
    }

    pub fn json(&self, method: &str, pattern: &str, value: Value) {
        let bytes = serde_json::to_vec(&value).unwrap();
        self.on(method, pattern, move |_| (200, bytes.clone()));
    }

    pub fn fail(&self, method: &str, pattern: &str, status: u16, code: ErrorCode) {
        let bytes = serde_json::to_vec(&ErrorBody::new(code)).unwrap();
        self.on(method, pattern, move |_| (status, bytes.clone()));
    }

    pub fn reset(&self) {
        self.book.routes.lock().unwrap().clear();
        self.book.seen.lock().unwrap().clear();
    }

    pub fn seen(&self, method: &str, pattern: &str) -> Vec<Seen> {
        self.book.seen.lock().unwrap().iter().filter(|s| s.method == method && matches(pattern, &s.path)).cloned().collect()
    }

    pub fn all(&self) -> Vec<Seen> {
        self.book.seen.lock().unwrap().clone()
    }
}

impl Drop for Fake {
    fn drop(&mut self) {
        self.task.abort();
    }
}

pub const PASSWORD: &str = "test-şifre-123";

pub struct Profile {
    pub state: AppState,
    pub id: String,
    pub data: Arc<UserData>,
    pub dir: TempDir,
}

pub fn profile(tag: &str) -> Profile {
    profile_named(tag, "Deniz Aksu")
}

pub fn profile_named(tag: &str, name: &str) -> Profile {
    let dir = TempDir::new(tag);
    let state = AppState::open(dir.path().join("app")).unwrap();
    let made = state.create_profile(name, "1988-11-17", crate::profiles::Gender::Other, PASSWORD, crate::i18n::Lang::Tr, 1).unwrap();
    state.sign_in(&made.id, PASSWORD, 2).unwrap();
    let data = state.active_data().unwrap();
    Profile { state, id: made.id, data, dir }
}

impl Drop for Profile {
    fn drop(&mut self) {
        self.state.release_files();
    }
}

impl Profile {
    pub fn another(&self, name: &str) -> (String, Arc<UserData>) {
        let made = self.state.create_profile(name, "1990-01-01", crate::profiles::Gender::Female, PASSWORD, crate::i18n::Lang::En, 3).unwrap();
        self.state.sign_in(&made.id, PASSWORD, 4).unwrap();
        let data = self.state.active_data().unwrap();
        (made.id, data)
    }

    pub fn app(&self) -> tauri::App<tauri::test::MockRuntime> {
        mock_app(self.state.clone())
    }
}

pub fn mock_app(state: AppState) -> tauri::App<tauri::test::MockRuntime> {
    use tauri::Manager;
    let app = tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
    app.manage(state);
    app
}

pub fn ok(value: Value) -> (u16, Vec<u8>) {
    (200, serde_json::to_vec(&value).unwrap())
}

pub fn error(status: u16, code: ErrorCode) -> (u16, Vec<u8>) {
    (status, serde_json::to_vec(&ErrorBody::new(code)).unwrap())
}

use collective_protocol::api::{self, paths, Balance, ChunkRef, CopyState, CopyStatus, Register};

#[derive(Clone)]
pub struct SimCopy {
    pub register: Register,
    pub generation: u64,
    pub bytes: u64,
    pub manifest: Option<ChunkRef>,
    pub status: CopyStatus,
    pub balance: Option<Balance>,
    pub reservation_micro: i64,
    pub descendants: u64,
}

#[derive(Default)]
pub struct SimState {
    pub copies: std::collections::HashMap<String, SimCopy>,
    pub chunks: std::collections::HashMap<(String, String), Vec<u8>>,
    pub tokens: std::collections::HashMap<String, String>,
    pub expire_next_chunk_read: bool,
    pub unknown_missing: Vec<String>,
    pub refuse_commit: Option<collective_protocol::ErrorCode>,
}

pub struct Sim {
    pub fake: Fake,
    pub state: Arc<Mutex<SimState>>,
}

pub fn balance(available: i64) -> Balance {
    Balance { balance_micro: available, reserved_micro: 0, available_micro: available, copies: 1, bytes: 0, index_bytes: 0, purchased_micro: available, withdrawable_micro: 0, blocked_micro: 0, next_release_at: None, next_release_micro: 0, gift_micro: 0, gift_reserved_micro: 0 }
}

pub fn prices() -> api::Prices {
    api::Prices { storage_month_micro_per_gb: 1_000_000, server_share_month_micro: 30_000_000, traffic_micro_per_gb: 4_000_000, reservation_micro_per_gb: 3_000_000, index_month_micro_per_gb: 4_000_000, index_reservation_micro_per_gb: 12_000_000, index_disk_ppm: 1_000_000 }
}

fn copy_of(path: &str) -> String {
    path.trim_start_matches("/v1/copies/").split('/').next().unwrap_or("").to_string()
}

fn signed_by(state: &SimState, seen: &Seen) -> Result<String, (u16, Vec<u8>)> {
    let signed = collective_protocol::Signed::from_headers(&seen.method, &seen.path_with_query(), |name| seen.headers.get(name).and_then(|v| v.to_str().ok())).map_err(|code| error(401, code))?;
    let id = signed.request().id.clone();
    let key = state.copies.get(&id).map(|c| c.register.public_key.clone());
    let Some(key) = key else { return Err(error(404, collective_protocol::ErrorCode::UnknownId)) };
    let key = collective_protocol::parse_public_key(&key).map_err(|code| error(401, code))?;
    signed.verify(&key, chrono::Utc::now().timestamp()).map_err(|code| error(401, code))?;
    signed.content_matches(&collective_protocol::content_digest(&seen.body)).map_err(|code| error(401, code))?;
    Ok(id)
}

impl Seen {
    pub fn path_with_query(&self) -> String {
        if self.query.is_empty() { self.path.clone() } else { format!("{}?{}", self.path, self.query) }
    }
}

impl Sim {
    pub async fn start() -> Self {
        let fake = Fake::current().await;
        let state: Arc<Mutex<SimState>> = Arc::default();
        let info = collective_protocol::ServerInfo { protocol: collective_protocol::Supported { min: collective_protocol::PROTOCOL, max: collective_protocol::PROTOCOL }, rules: None, prices: Some(prices()), packages: None, support_address: None, maintenance: None };
        fake.json("GET", collective_protocol::VERSION_PATH, serde_json::to_value(info).unwrap());
        let s = Arc::clone(&state);
        fake.on("POST", paths::COPIES, move |seen| {
            let register: Register = match serde_json::from_slice(&seen.body) { Ok(r) => r, Err(_) => return error(400, collective_protocol::ErrorCode::Malformed) };
            let Some(id) = seen.header(collective_protocol::headers::ID) else { return error(401, collective_protocol::ErrorCode::BadSignature) };
            let mut st = s.lock().unwrap();
            st.copies.insert(id.clone(), SimCopy { register, generation: 0, bytes: 0, manifest: None, status: CopyStatus::Active, balance: Some(balance(50_000_000)), reservation_micro: 0, descendants: 0 });
            drop(st);
            let st = s.lock().unwrap();
            if let Err(fail) = signed_by(&st, seen) {
                return fail;
            }
            ok(serde_json::to_value(Self::view(&st.copies[&id])).unwrap())
        });
        let s = Arc::clone(&state);
        fake.on("GET", "/v1/copies/{id}/state", move |seen| {
            let st = s.lock().unwrap();
            match signed_by(&st, seen) {
                Ok(id) => ok(serde_json::to_value(Self::view(&st.copies[&id])).unwrap()),
                Err(fail) => fail,
            }
        });
        let s = Arc::clone(&state);
        fake.on("POST", "/v1/copies/{id}/missing", move |seen| {
            let st = s.lock().unwrap();
            let id = match signed_by(&st, seen) { Ok(id) => id, Err(fail) => return fail };
            let asked: api::Chunks = serde_json::from_slice(&seen.body).unwrap();
            let mut chunks: Vec<String> = asked.chunks.into_iter().filter(|c| !st.chunks.contains_key(&(id.clone(), c.clone()))).collect();
            chunks.extend(st.unknown_missing.iter().cloned());
            ok(serde_json::to_value(api::Chunks { chunks }).unwrap())
        });
        let s = Arc::clone(&state);
        fake.on("PUT", "/v1/copies/{id}/chunks/{chunk}", move |seen| {
            let mut st = s.lock().unwrap();
            let id = match signed_by(&st, seen) { Ok(id) => id, Err(fail) => return fail };
            let chunk = seen.path.rsplit('/').next().unwrap().to_string();
            st.chunks.insert((id, chunk), seen.body.clone());
            ok(Value::Null)
        });
        let s = Arc::clone(&state);
        fake.on("POST", "/v1/copies/{id}/commit", move |seen| {
            let mut st = s.lock().unwrap();
            let id = match signed_by(&st, seen) { Ok(id) => id, Err(fail) => return fail };
            if let Some(code) = st.refuse_commit {
                return error(402, code);
            }
            let commit: api::Commit = serde_json::from_slice(&seen.body).unwrap();
            let bytes = commit.chunks.iter().map(|c| c.size).sum::<u64>() + commit.manifest.size;
            let copy = st.copies.get_mut(&id).unwrap();
            if commit.base_generation != copy.generation {
                return error(409, collective_protocol::ErrorCode::StaleGeneration);
            }
            copy.generation += 1;
            copy.bytes = bytes;
            copy.manifest = Some(commit.manifest);
            ok(serde_json::to_value(api::Committed { generation: copy.generation, bytes }).unwrap())
        });
        let s = Arc::clone(&state);
        fake.on("GET", "/v1/copies/{id}/salt", move |seen| {
            let st = s.lock().unwrap();
            match st.copies.get(&copy_of(&seen.path)) {
                Some(copy) => ok(serde_json::to_value(api::ProofSalt { salt: copy.register.proof_salt.clone() }).unwrap()),
                None => error(404, collective_protocol::ErrorCode::UnknownId),
            }
        });
        let s = Arc::clone(&state);
        fake.on("POST", "/v1/copies/{id}/open", move |seen| {
            let mut st = s.lock().unwrap();
            let id = copy_of(&seen.path);
            let Some(copy) = st.copies.get(&id).cloned() else { return error(404, collective_protocol::ErrorCode::UnknownId) };
            let open: api::Open = serde_json::from_slice(&seen.body).unwrap();
            if open.proof != copy.register.proof {
                return error(403, collective_protocol::ErrorCode::WrongPassword);
            }
            let token = format!("token-{id}-{}", st.tokens.len());
            st.tokens.insert(token.clone(), id.clone());
            ok(serde_json::to_value(api::Opened { token, expires_at: i64::MAX, status: copy.status, generation: copy.generation, manifest: copy.manifest.clone(), bytes: copy.bytes, last_sync_at: Some(5), wrapped_key: copy.register.wrapped_key.clone(), balance: copy.balance }).unwrap())
        });
        let s = Arc::clone(&state);
        fake.on("GET", "/v1/copies/{id}/chunks/{chunk}", move |seen| {
            let mut st = s.lock().unwrap();
            let token = seen.header("authorization").unwrap_or_default().trim_start_matches("Bearer ").to_string();
            let id = copy_of(&seen.path);
            if st.tokens.get(&token) != Some(&id) {
                return error(401, collective_protocol::ErrorCode::TokenExpired);
            }
            if std::mem::take(&mut st.expire_next_chunk_read) {
                st.tokens.remove(&token);
                return error(401, collective_protocol::ErrorCode::TokenExpired);
            }
            let chunk = seen.path.rsplit('/').next().unwrap().to_string();
            match st.chunks.get(&(id, chunk)) {
                Some(bytes) => (200, bytes.clone()),
                None => error(404, collective_protocol::ErrorCode::MissingChunks),
            }
        });
        let s = Arc::clone(&state);
        fake.on("POST", "/v1/copies/{id}/download", move |seen| {
            let st = s.lock().unwrap();
            let token = seen.header("authorization").unwrap_or_default().trim_start_matches("Bearer ").to_string();
            match st.tokens.get(&token).and_then(|id| st.copies.get(id)) {
                Some(copy) => ok(serde_json::to_value(Self::view(copy)).unwrap()),
                None => error(401, collective_protocol::ErrorCode::TokenExpired),
            }
        });
        let s = Arc::clone(&state);
        fake.on("GET", "/v1/copies/{id}/descendants", move |seen| {
            let st = s.lock().unwrap();
            ok(serde_json::to_value(api::Count { copies: st.copies.get(&copy_of(&seen.path)).map(|c| c.descendants).unwrap_or(0) }).unwrap())
        });
        let s = Arc::clone(&state);
        fake.on("DELETE", "/v1/copies/{id}", move |seen| {
            let mut st = s.lock().unwrap();
            let id = copy_of(&seen.path);
            let gone = st.copies.get(&id).map(|c| c.descendants + 1).unwrap_or(0);
            if let Some(copy) = st.copies.get_mut(&id) {
                copy.status = CopyStatus::Deleted;
            }
            ok(serde_json::to_value(api::Count { copies: gone }).unwrap())
        });
        fake.json("POST", "/v1/copies/{id}/index/plan", serde_json::json!({ "docs": [] }));
        fake.json("POST", "/v1/copies/{id}/index/docs", Value::Null);
        fake.json("PUT", "/v1/copies/{id}/specters", Value::Null);
        fake.json("PUT", "/v1/copies/{id}/profile", Value::Null);
        fake.json("PUT", "/v1/copies/{id}/password", Value::Null);
        Self { fake, state }
    }

    pub fn view(copy: &SimCopy) -> CopyState {
        CopyState { status: copy.status, generation: copy.generation, bytes: copy.bytes, last_sync_at: None, balance: copy.balance, reservation_micro: copy.reservation_micro, deleted_by_ancestor: false, deletion: None, locks: Vec::new(), suspension: None }
    }

    pub fn copy(&self, id: &str) -> SimCopy {
        self.state.lock().unwrap().copies[id].clone()
    }

    pub fn edit(&self, id: &str, f: impl FnOnce(&mut SimCopy)) {
        f(self.state.lock().unwrap().copies.get_mut(id).unwrap());
    }

    pub fn with(&self, f: impl FnOnce(&mut SimState)) {
        f(&mut self.state.lock().unwrap());
    }
}

pub const CREDIT_KEY: &str = "BSC-7K2M-Q9XD-4HTR-WB6N-3PZA-8FJC";

pub fn started(p: &Profile) {
    super::keys::store(&p.state, &p.data.vault, CREDIT_KEY).unwrap();
}
