pub mod collective;
mod controls;
#[cfg(test)]
mod controls_tests;
mod files;
pub mod feed;
pub mod functions;
pub mod live;
pub mod rest;
pub mod slots;
pub mod surface;
#[cfg(test)]
mod surface_tests;
#[cfg(test)]
mod hooks_off_golden_tests;
pub mod mcp;
pub mod openai;
pub mod stdio;
pub mod store;
pub mod waiting;
mod speech;
mod transcriptions;

pub use files::keep_tool_image;

use std::collections::HashMap;
use std::convert::Infallible;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicI64, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::Router;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};
use tokio::sync::{mpsc, oneshot};
use tokio_util::sync::CancellationToken;

use crate::chat::engine::TurnEvent;
use crate::chat::{Backend, Provider};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use openai::RequestError;
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use store::{Access, Limiter, McpMode};
pub use store::{Config, CreatedKey, KeyLimits, KeyView};

pub const STATUS_EVENT: &str = "serve://status";
const MAX_BODY_BYTES: usize = crate::rules::LOCAL.serve_body_mb as usize * 1024 * 1024;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Blocker {
    SignedOut,
    NoApiModel,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub config: Config,
    pub running: bool,
    pub address: Option<String>,
    pub lan_address: Option<String>,
    pub mcp_address: Option<String>,
    pub lan_mcp_address: Option<String>,
    pub executable: Option<String>,
    pub persona: Option<String>,
    pub model: &'static str,
    pub blocker: Option<Blocker>,
    pub error: Option<String>,
    pub requests: u64,
    pub active: u64,
    pub last_request_at: Option<i64>,
    pub keys: Vec<KeyView>,
}

struct Running {
    config: Config,
    shutdown: Option<oneshot::Sender<()>>,
    cancel: CancellationToken,
    stats: Arc<Stats>,
    limiter: Arc<Limiter>,
    waiting: bool,
}

#[derive(Default)]
struct Stats {
    requests: AtomicU64,
    active: AtomicU64,
    last_request_at: AtomicI64,
}

#[derive(Default)]
pub struct Server {
    running: Mutex<HashMap<String, Running>>,
    errors: Mutex<HashMap<String, String>>,
    app: OnceLock<AppHandle>,
    gate: tokio::sync::Mutex<()>,
    knocks: Mutex<HashMap<String, i64>>,
}

struct Ctx<R: tauri::Runtime = tauri::Wry> {
    app: AppHandle<R>,
    owner: String,
    stats: Arc<Stats>,
    cancel: CancellationToken,
    slots: Arc<slots::Slots>,
    limiter: Arc<Limiter>,
    port: u16,
    sessions: Arc<Mutex<HashMap<String, std::collections::HashSet<String>>>>,
}

impl<R: tauri::Runtime> Clone for Ctx<R> {
    fn clone(&self) -> Self {
        Self { app: self.app.clone(), owner: self.owner.clone(), stats: Arc::clone(&self.stats), cancel: self.cancel.clone(), slots: Arc::clone(&self.slots), limiter: Arc::clone(&self.limiter), port: self.port, sessions: Arc::clone(&self.sessions) }
    }
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn now_ms() -> i64 {
    crate::commands::now_ms()
}

fn lan_ip() -> Option<IpAddr> {
    let socket = std::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 80)).ok()?;
    socket.local_addr().ok().map(|a| a.ip()).filter(|ip| !ip.is_loopback() && !ip.is_unspecified())
}

impl Server {
    pub fn configure(&self, app: AppHandle) {
        let _ = self.app.set(app);
    }

    fn notify(&self) {
        if let Some(app) = self.app.get() {
            crate::alerts::emit_global(app, STATUS_EVENT, ());
        }
    }

    pub fn stop(&self) {
        let all: Vec<String> = lock(&self.running).keys().cloned().collect();
        for profile in all {
            self.stop_profile(&profile);
        }
    }

    pub fn stop_profile(&self, profile: &str) {
        if let Some(mut running) = lock(&self.running).remove(profile) {
            running.cancel.cancel();
            if let Some(tx) = running.shutdown.take() {
                let _ = tx.send(());
            }
            running.limiter.clear();
        }
        lock(&self.errors).remove(profile);
        self.notify();
    }

    pub fn port_owner(&self, port: u16, except: &str) -> Option<String> {
        lock(&self.running).iter().find(|(owner, r)| owner.as_str() != except && r.config.port == port).map(|(owner, _)| owner.clone())
    }

    pub fn config_for(&self, state: &AppState, data: &crate::user_data::UserData) -> AppResult<Config> {
        let conn = data.conn()?;
        let config = store::load_config(&conn)?;
        if store::config_saved(&conn)? {
            return Ok(config);
        }
        drop(conn);
        let mut taken: Vec<u16> = lock(&self.running).iter().filter(|(owner, _)| owner.as_str() != data.profile_id).map(|(_, r)| r.config.port).collect();
        for runtime in state.open_runtimes().into_iter().filter(|r| r.data.profile_id != data.profile_id) {
            if let Ok(conn) = runtime.data.conn() {
                if store::config_saved(&conn).unwrap_or(false) {
                    if let Ok(other) = store::load_config(&conn) {
                        taken.push(other.port);
                    }
                }
            }
        }
        Ok(Config { port: store::first_free_port(&taken), ..config })
    }

    pub fn taken_message(&self, state: &AppState, port: u16, owner: &str) -> String {
        let name = state.registry_conn().ok().and_then(|c| crate::profiles::get(&c, owner).ok().flatten()).map(|p| p.display_name).unwrap_or_default();
        crate::t!("core.serve.port_taken_by_profile", port = port, profile = name)
    }

    pub async fn sync(&self, state: &AppState) -> AppResult<()> {
        let open = state.open_runtimes();
        let gone: Vec<String> = lock(&self.running).iter().filter(|(owner, r)| !r.waiting && !open.iter().any(|o| o.data.profile_id == **owner)).map(|(owner, _)| owner.clone()).collect();
        for owner in gone {
            self.stop_profile(&owner);
        }
        let mut outcome = Ok(());
        for runtime in open {
            let result = self.sync_profile(state, &runtime.data).await;
            if outcome.is_ok() && state.active_profile_id().ok().flatten().as_deref() == Some(runtime.data.profile_id.as_str()) {
                outcome = result;
            }
        }
        self.wait_locked(state).await;
        outcome
    }

    pub async fn wait_locked(&self, state: &AppState) {
        if let Some(app) = self.app.get().cloned() {
            self.wait_with(app, state).await;
        }
    }

    pub(crate) async fn wait_with<R: tauri::Runtime>(&self, app: AppHandle<R>, state: &AppState) {
        let _gate = self.gate.lock().await;
        let open: Vec<String> = state.open_runtimes().iter().map(|r| r.data.profile_id.clone()).collect();
        for profile in state.list_profiles().unwrap_or_default().into_iter().filter(|p| !open.contains(&p.id)) {
            if lock(&self.running).contains_key(&profile.id) {
                continue;
            }
            let Some(spot) = waiting::remembered(&state.users_root, &profile.id) else { continue };
            if self.port_owner(spot.port, &profile.id).is_some() {
                continue;
            }
            let ip = if spot.lan { IpAddr::V4(Ipv4Addr::UNSPECIFIED) } else { IpAddr::V4(Ipv4Addr::LOCALHOST) };
            let Ok(listener) = waiting::bind(SocketAddr::new(ip, spot.port), true).await else { continue };
            let router = waiting::routes(app.clone(), profile.id.clone());
            let (tx, rx) = oneshot::channel::<()>();
            tauri::async_runtime::spawn(async move {
                let _ = axum::serve(listener, router).with_graceful_shutdown(async move {
                    let _ = rx.await;
                }).await;
            });
            let config = Config { enabled: true, port: spot.port, lan: spot.lan, ..Config::default() };
            lock(&self.running).insert(profile.id, Running { config, shutdown: Some(tx), cancel: CancellationToken::new(), stats: Arc::default(), limiter: Arc::default(), waiting: true });
        }
    }

    pub fn knock(&self, owner: &str, headers: &HeaderMap) {
        if !waiting::from_world(headers) {
            return;
        }
        let fresh = !self.world_waiting(owner);
        lock(&self.knocks).insert(owner.to_string(), now_ms());
        let Some(app) = self.app.get().cloned().filter(|_| fresh) else { return };
        crate::alerts::emit_global(&app, crate::state::PROFILES_EVENT, ());
        let owner = owner.to_string();
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_millis(crate::rules::LOCAL.world_wait_ms() as u64)).await;
                if !app.state::<AppState>().serve.world_waiting(&owner) {
                    crate::alerts::emit_global(&app, crate::state::PROFILES_EVENT, ());
                    break;
                }
            }
        });
    }

    pub fn world_waiting(&self, owner: &str) -> bool {
        lock(&self.knocks).get(owner).is_some_and(|at| now_ms() - at < crate::rules::LOCAL.world_wait_ms())
    }

    pub async fn sync_profile(&self, state: &AppState, data: &Arc<crate::user_data::UserData>) -> AppResult<()> {
        let app = self.app.get().cloned();
        self.sync_with(app, state, data).await
    }

    pub(crate) async fn sync_with<R: tauri::Runtime>(&self, app: Option<AppHandle<R>>, state: &AppState, data: &Arc<crate::user_data::UserData>) -> AppResult<()> {
        let _gate = self.gate.lock().await;
        let owner = data.profile_id.clone();
        let config = self.config_for(state, data)?;
        let binding = |c: Config| Config { mcp_mode: McpMode::Persona, ..c };
        let was_waiting = lock(&self.running).get(&owner).is_some_and(|r| r.waiting);
        let current = lock(&self.running).get(&owner).filter(|r| !r.waiting).map(|r| binding(r.config));
        let wanted = config.enabled.then(|| binding(config));
        if current == wanted && !was_waiting {
            return Ok(());
        }
        self.stop_profile(&owner);
        let Some(config) = wanted else {
            waiting::forget(&state.users_root, &owner);
            return Ok(());
        };
        if let Some(other) = self.port_owner(config.port, &owner) {
            let message = self.taken_message(state, config.port, &other);
            lock(&self.errors).insert(owner, message.clone());
            self.notify();
            return Err(AppError::Validation(message));
        }
        let ip = if config.lan { IpAddr::V4(Ipv4Addr::UNSPECIFIED) } else { IpAddr::V4(Ipv4Addr::LOCALHOST) };
        let listener = match waiting::bind(SocketAddr::new(ip, config.port), was_waiting).await {
            Ok(l) => l,
            Err(e) => {
                let message = if e.kind() == std::io::ErrorKind::AddrInUse { crate::t!("core.serve.port_in_use", port = config.port) } else { crate::t!("core.serve.bind_failed", detail = e) };
                lock(&self.errors).insert(owner, message.clone());
                self.notify();
                return Err(AppError::Validation(message));
            }
        };
        let app = app.ok_or_else(|| AppError::Internal(crate::t!("core.serve.not_ready")))?;
        let cancel = CancellationToken::new();
        let stats = Arc::new(Stats::default());
        let limiter = Arc::new(Limiter::default());
        let ctx = Ctx {
            app: app.clone(),
            owner: owner.clone(),
            stats: Arc::clone(&stats),
            cancel: cancel.clone(),
            slots: slots::Slots::standard(),
            limiter: Arc::clone(&limiter),
            port: config.port,
            sessions: Arc::default(),
        };
        let router = routes(hooks(&ctx), config, ctx);
        let (tx, rx) = oneshot::channel::<()>();
        tauri::async_runtime::spawn(async move {
            let _ = axum::serve(listener, router.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(async move {
                let _ = rx.await;
            }).await;
        });
        waiting::remember(&state.users_root, &owner, config);
        lock(&self.running).insert(owner, Running { config, shutdown: Some(tx), cancel, stats, limiter, waiting: false });
        self.notify();
        Ok(())
    }

    pub fn webhook_base(&self, profile: &str) -> Option<String> {
        let config = lock(&self.running).get(profile).filter(|r| !r.waiting).map(|r| r.config)?;
        if config.lan {
            if let Some(ip) = lan_ip() {
                return Some(format!("http://{ip}:{}", config.port));
            }
        }
        Some(format!("http://127.0.0.1:{}", config.port))
    }

    pub fn status(&self, state: &AppState) -> AppResult<Status> {
        let owner = state.active_profile_id()?.unwrap_or_default();
        let (config, keys, blocker) = match state.active_data() {
            Ok(data) => {
                let config = self.config_for(state, &data)?;
                let conn = data.conn()?;
                let keys = store::list_keys(&conn)?;
                drop(conn);
                let blocker = model_blocker(&crate::chat::load_settings(&data)?);
                (config, keys, blocker)
            }
            Err(_) => (Config::default(), Vec::new(), Some(Blocker::SignedOut)),
        };
        let (running, stats) = match lock(&self.running).get(&owner) {
            Some(r) => (Some(r.config), Some(Arc::clone(&r.stats))),
            None => (None, None),
        };
        let lan = running.filter(|c| c.lan).and_then(|c| lan_ip().map(|ip| (ip, c.port)));
        let address = running.filter(|c| c.openai).map(|c| format!("http://127.0.0.1:{}/v1", c.port));
        let lan_address = running.filter(|c| c.openai).and(lan).map(|(ip, port)| format!("http://{ip}:{port}/v1"));
        let mcp_address = running.filter(|c| c.mcp).map(|c| format!("http://127.0.0.1:{}/mcp", c.port));
        let lan_mcp_address = running.filter(|c| c.mcp).and(lan).map(|(ip, port)| format!("http://{ip}:{port}/mcp"));
        let persona = crate::commands::common::persona(state).ok().map(|p| p.name);
        let last = stats.as_ref().map(|s| s.last_request_at.load(Ordering::SeqCst)).unwrap_or(0);
        Ok(Status {
            config,
            running: running.is_some(),
            address,
            lan_address,
            mcp_address,
            lan_mcp_address,
            executable: executable(),
            persona,
            model: openai::MODEL_ID,
            blocker,
            error: lock(&self.errors).get(&owner).cloned(),
            requests: stats.as_ref().map(|s| s.requests.load(Ordering::SeqCst)).unwrap_or(0),
            active: stats.as_ref().map(|s| s.active.load(Ordering::SeqCst)).unwrap_or(0),
            last_request_at: (last > 0).then_some(last),
            keys,
        })
    }
}

fn routes<R: tauri::Runtime>(base: Router<Ctx<R>>, config: Config, ctx: Ctx<R>) -> Router {
    let mut router = base;
    if config.openai {
        router = rest::routes(router.route("/v1/models", get(models::<R>)).route("/v1/chat/completions", post(completions::<R>)).route("/v1/audio/transcriptions", post(transcriptions::transcriptions::<R>)).route("/v1/audio/speech", post(speech::speech::<R>)).route("/v1/audio/voice", get(speech::voice::<R>)).route("/v1/files/{name}", get(files::file::<R>)));
    }
    if config.mcp {
        let persona = mcp::PersonaServer::new(ctx.app.clone(), ctx.owner.clone(), Arc::clone(&ctx.stats), ctx.cancel.child_token(), Arc::clone(&ctx.slots));
        let mut http = StreamableHttpServerConfig::default()
            .with_legacy_session_mode(true)
            .with_json_response(true)
            .with_cancellation_token(ctx.cancel.child_token())
            .with_max_request_body_bytes(MAX_BODY_BYTES)
            .with_allowed_origins(MCP_ORIGINS);
        http = if config.lan { http.disable_allowed_hosts() } else { http.with_allowed_hosts(MCP_HOSTS) };
        let manager = Arc::new(LocalSessionManager::default());
        let service = StreamableHttpService::new(move || Ok(persona.clone()), Arc::clone(&manager), http);
        tauri::async_runtime::spawn(close_revoked(ctx.clone(), manager));
        let mcp_router = Router::new().route_service("/mcp", service).route_layer(axum::middleware::from_fn_with_state(ctx.clone(), mcp_guard::<R>));
        router = router.merge(mcp_router);
    }
    router.fallback(not_found).layer(axum::middleware::from_fn_with_state(ctx.clone(), key_first::<R>)).layer(DefaultBodyLimit::max(MAX_BODY_BYTES)).with_state(ctx)
}

fn hooks<R: tauri::Runtime>(ctx: &Ctx<R>) -> Router<Ctx<R>> {
    Router::new().route("/hooks/{token}", post(hook::<R>)).route_layer(axum::middleware::from_fn_with_state(ctx.clone(), hook_first::<R>))
}

fn carries_body(method: &Method) -> bool {
    method != Method::GET && method != Method::HEAD && method != Method::OPTIONS
}

async fn key_first<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, request: axum::extract::Request, next: axum::middleware::Next) -> Response {
    if carries_body(request.method()) && request.uri().path().starts_with("/v1/") {
        if let Err(e) = authorize(&ctx, request.headers(), 0).await {
            return error_response(&e);
        }
    }
    next.run(request).await
}

async fn hook_first<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, axum::extract::Path(token): axum::extract::Path<String>, request: axum::extract::Request, next: axum::middleware::Next) -> Response {
    let known = token.len() == 64
        && token.chars().all(|c| c.is_ascii_hexdigit())
        && ctx.app.state::<AppState>().runtime(&ctx.owner).is_some_and(|r| r.data.conn().ok().and_then(|c| crate::agent::triggers::by_token(&c, &token).ok().flatten()).is_some_and(|t| t.enabled));
    if !known {
        return not_found().await;
    }
    next.run(request).await
}

const MCP_HOSTS: [&str; 4] = ["localhost", "127.0.0.1", "::1", "host.docker.internal"];
const MCP_ORIGINS: [&str; 4] = ["http://localhost:*", "https://localhost:*", "http://127.0.0.1:*", "http://[::1]:*"];
const METERED: [&str; 3] = ["tools/call", "prompts/get", "resources/read"];

fn executable() -> Option<String> {
    std::env::var("APPIMAGE").ok().filter(|p| !p.is_empty()).or_else(|| std::env::current_exe().ok().map(|p| p.to_string_lossy().into_owned()))
}

fn mcp_cost(body: &[u8]) -> usize {
    let metered = |m: &Value| m.get("method").and_then(Value::as_str).is_some_and(|name| METERED.contains(&name));
    match serde_json::from_slice::<Value>(body) {
        Ok(Value::Array(items)) => items.iter().filter(|m| metered(m)).count(),
        Ok(message) => usize::from(metered(&message)),
        Err(_) => 0,
    }
}

async fn mcp_guard<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, request: axum::extract::Request, next: axum::middleware::Next) -> Response {
    let (mut parts, body) = request.into_parts();
    if let Err(e) = authorize(&ctx, &parts.headers, 0).await {
        return error_response(&e);
    }
    let bytes = if parts.method == Method::POST {
        match axum::body::to_bytes(body, MAX_BODY_BYTES).await {
            Ok(b) => b,
            Err(_) => return error_response(&RequestError::invalid("invalid_json", crate::t!("core.serve.invalid_json"))),
        }
    } else {
        Bytes::new()
    };
    match authorize(&ctx, &parts.headers, mcp_cost(&bytes)).await {
        Ok((_, key)) => {
            if let Some(session) = parts.headers.get("mcp-session-id").and_then(|v| v.to_str().ok()) {
                lock(&ctx.sessions).entry(key.clone()).or_default().insert(session.to_string());
            }
            parts.extensions.insert(mcp::ClientKey(key));
            let forwarded = ["forwarded", "x-forwarded-for", "x-real-ip", "cf-connecting-ip", "true-client-ip"].iter().any(|h| parts.headers.contains_key(*h));
            let container = parts.headers.get(header::HOST).and_then(|v| v.to_str().ok()).is_some_and(|h| h.split(':').next().is_some_and(|name| name.eq_ignore_ascii_case("host.docker.internal")));
            let local = !forwarded && !container && parts.extensions.get::<axum::extract::ConnectInfo<SocketAddr>>().is_some_and(|c| c.0.ip().to_canonical().is_loopback());
            parts.extensions.insert(mcp::Local(local));
        }
        Err(e) => return error_response(&e),
    }
    next.run(axum::extract::Request::from_parts(parts, Body::from(bytes))).await
}

async fn close_revoked<R: tauri::Runtime>(ctx: Ctx<R>, manager: Arc<LocalSessionManager>) {
    use rmcp::transport::streamable_http_server::session::SessionManager;
    let mut changes = store::watch_keys();
    loop {
        tokio::select! {
            _ = ctx.cancel.cancelled() => return,
            changed = changes.changed() => {
                if changed.is_err() {
                    return;
                }
            }
            _ = tokio::time::sleep(Duration::from_secs(crate::rules::LOCAL.mcp_list_check_seconds as u64)) => {}
        }
        let Some(data) = ctx.app.state::<AppState>().runtime(&ctx.owner).map(|r| Arc::clone(&r.data)) else { continue };
        let keys: Vec<String> = lock(&ctx.sessions).keys().cloned().collect();
        for key in keys {
            let live = data.conn().ok().and_then(|c| store::key_live(&c, &key, now_ms()).ok()).unwrap_or(true);
            if live {
                continue;
            }
            let ids = lock(&ctx.sessions).remove(&key).unwrap_or_default();
            for id in ids {
                let _ = manager.close_session(&Arc::<str>::from(id.as_str())).await;
            }
        }
    }
}

fn json_response(status: StatusCode, body: &Value) -> Response {
    (status, [(header::CONTENT_TYPE, "application/json")], body.to_string()).into_response()
}

fn error_response(e: &RequestError) -> Response {
    let mut response = json_response(StatusCode::from_u16(e.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR), &e.body());
    if let Some(seconds) = e.retry_after {
        if let Ok(value) = HeaderValue::from_str(&seconds.to_string()) {
            response.headers_mut().insert(header::RETRY_AFTER, value);
        }
    }
    if e.status == 401 {
        response.headers_mut().insert(header::WWW_AUTHENTICATE, HeaderValue::from_static("Bearer"));
    }
    response
}

fn unavailable(message: String) -> RequestError {
    RequestError::new(503, "server_error", "unavailable", message)
}

fn unavailable_from(e: AppError) -> RequestError {
    match e {
        AppError::Validation(m) | AppError::Model(m) => unavailable(m),
        other => {
            crate::logs::line("serve_unavailable", &[("kind", other.code().into())]);
            unavailable(crate::t!("core.serve.internal_error"))
        }
    }
}

fn signed_out() -> RequestError {
    RequestError::new(503, "server_error", crate::rules::SIGNED_OUT_CODE, crate::t!("core.serve.signed_out"))
}

async fn not_found() -> Response {
    error_response(&RequestError::new(404, "invalid_request_error", "not_found", crate::t!("core.serve.not_found")))
}

async fn authorize<R: tauri::Runtime>(ctx: &Ctx<R>, headers: &HeaderMap, cost: usize) -> Result<(Arc<crate::user_data::UserData>, String), RequestError> {
    let state = ctx.app.state::<AppState>();
    let data = state.runtime(&ctx.owner).map(|r| Arc::clone(&r.data)).ok_or_else(|| {
        state.serve.knock(&ctx.owner, headers);
        signed_out()
    })?;
    let invalid = || RequestError::new(401, "invalid_request_error", "invalid_api_key", crate::t!("core.serve.invalid_key"));
    let secret = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer ").or_else(|| v.strip_prefix("bearer ")))
        .map(|v| v.trim().to_string())
        .ok_or_else(invalid)?;
    let tenant = Arc::clone(&data);
    let access = tauri::async_runtime::spawn_blocking(move || {
        let conn = tenant.conn()?;
        store::authorize(&conn, &secret, now_ms())
    })
    .await
    .map_err(internal)?
    .map_err(internal)?;
    match access {
        Access::Denied => Err(invalid()),
        Access::Expired => Err(RequestError::new(401, "invalid_request_error", "expired_api_key", crate::t!("core.serve.expired_key"))),
        Access::Granted { id, rate_limit } => {
            if let Some(limit) = rate_limit {
                if let Err(seconds) = ctx.limiter.admit(&id, limit, cost, now_ms()) {
                    return Err(RequestError::new(429, "requests", "rate_limit_exceeded", crate::t!("core.serve.rate_limited", seconds = seconds)).retry_after(seconds));
                }
            }
            Ok((data, id))
        }
    }
}

fn model_blocker(settings: &crate::chat::ChatSettings) -> Option<Blocker> {
    (settings.provider == Provider::Api && settings.api_model.trim().is_empty()).then_some(Blocker::NoApiModel)
}

async fn models<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap) -> Response {
    match authorize(&ctx, &headers, 0).await {
        Ok((data, _)) => {
            let blocker = crate::chat::load_settings(&data).ok().as_ref().and_then(model_blocker);
            json_response(StatusCode::OK, &openai::models(now_ms() / 1000, blocker))
        }
        Err(e) => error_response(&e),
    }
}

struct Prepared<R: tauri::Runtime = tauri::Wry> {
    backend: Backend,
    settings: crate::chat::ChatSettings,
    prompt: String,
    reminder: String,
    options: crate::chat::api::TurnOptions,
    input: crate::chat::TurnInput,
    history: Vec<(String, String)>,
    asked: String,
    format: openai::Format,
    functions: Option<Arc<functions::Functions>>,
    job: Option<crate::tools::hook::JobGuard>,
    keep: Option<KeySpeaker<R>>,
    made: Arc<crate::agent::SpeakerCell>,
    data: Arc<crate::user_data::UserData>,
    scratch: Scratch,
    route: crate::tools::server::Route,
}

struct Scratch(std::path::PathBuf);

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

struct KeySpeaker<R: tauri::Runtime = tauri::Wry> {
    data: Arc<crate::user_data::UserData>,
    key: String,
    on_key: bool,
    known: Option<String>,
    cell: Arc<crate::agent::SpeakerCell>,
    app: AppHandle<R>,
    sent: Vec<String>,
}

impl<R: tauri::Runtime> KeySpeaker<R> {
    fn persist(&self) {
        let now = self.cell.plain();
        if now == self.known {
            return;
        }
        if let Ok(conn) = self.data.conn() {
            if self.on_key && store::set_key_speaker(&conn, &self.key, now.as_deref()).is_ok() {
                crate::alerts::emit_for(&self.app, &self.data.profile_id, STATUS_EVENT, ());
            }
            if let Some(name) = self.cell.get().as_deref() {
                let drawn = crate::agent::drawings::claim(&conn, &self.cell.made(), name).is_ok_and(|n| n > 0) | crate::agent::songs::claim(&conn, &self.cell.made(), name).is_ok_and(|n| n > 0);
                if crate::agent::claim(&conn, &self.sent, name).is_ok_and(|n| n > 0) || drawn {
                    self.app.state::<AppState>().search.agent_changed_for(&self.data.profile_id);
                    crate::alerts::emit_for(&self.app, &self.data.profile_id, crate::agent::CHANGED_EVENT, ());
                }
            }
        }
    }
}

trait FailureKind {
    fn kind(&self) -> &'static str;
}

impl FailureKind for AppError {
    fn kind(&self) -> &'static str {
        self.code()
    }
}

impl FailureKind for &AppError {
    fn kind(&self) -> &'static str {
        self.code()
    }
}

impl FailureKind for std::io::Error {
    fn kind(&self) -> &'static str {
        "io"
    }
}

impl FailureKind for tauri::Error {
    fn kind(&self) -> &'static str {
        "task"
    }
}

fn internal(e: impl FailureKind) -> RequestError {
    crate::logs::line("serve_internal", &[("kind", e.kind().into())]);
    RequestError::new(500, "server_error", "internal", crate::t!("core.serve.internal_error"))
}

fn image_extension(mime: &str) -> &'static str {
    match mime {
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        _ => "jpg",
    }
}

fn incoming(images: Vec<openai::Image>, audios: Vec<openai::Audio>, files: Vec<openai::File>) -> Vec<crate::chat::sent::Incoming> {
    let images = images.into_iter().enumerate().map(|(i, image)| crate::chat::sent::Incoming { name: format!("{}.{}", crate::t!("core.serve.image_name", n = i + 1), image_extension(&image.mime)), mime: image.mime, bytes: image.bytes });
    let audios = audios.into_iter().enumerate().map(|(i, audio)| {
        let extension = if audio.format == "webm" { "weba".to_string() } else { audio.format.clone() };
        crate::chat::sent::Incoming { name: crate::t!("core.serve.audio_name", n = i + 1, format = extension), mime: format!("audio/{}", audio.format), bytes: audio.bytes }
    });
    let files = files.into_iter().map(|file| crate::chat::sent::Incoming { name: file.name, mime: file.mime, bytes: file.bytes });
    images.chain(audios).chain(files).collect()
}

fn instructions(functions: Option<&functions::Functions>, choice: &openai::Choice, format: &openai::Format) -> Vec<String> {
    let mut notes = Vec::new();
    if let Some(functions) = functions {
        let names = functions.names().iter().map(|n| format!("`{n}`")).collect::<Vec<_>>().join(", ");
        notes.push(crate::t!("ai.api.functions", names = names));
        match choice {
            openai::Choice::Required => notes.push(crate::t!("ai.api.required", names = names)),
            openai::Choice::Named(name) => notes.push(crate::t!("ai.api.named", name = name)),
            openai::Choice::Auto => {}
        }
    }
    match format {
        openai::Format::Json => notes.push(crate::t!("ai.api.json")),
        openai::Format::Schema(schema) => notes.push(crate::t!("ai.api.schema", schema = schema)),
        openai::Format::Text => {}
    }
    notes
}

async fn prepare<R: tauri::Runtime>(ctx: &Ctx<R>, data: Arc<crate::user_data::UserData>, parsed: openai::Parsed, key: &str, token: &CancellationToken) -> Result<Prepared<R>, RequestError> {
    let state = ctx.app.state::<AppState>();
    let metadata = parsed.metadata.clone();
    let options = parsed.options;
    let mut settings = crate::chat::load_settings(&data).map_err(unavailable_from)?;
    if let Some(effort) = &options.effort {
        settings.effort = effort.clone();
    }
    if options.overrides != openai::Overrides::default() {
        settings = options.overrides.apply(settings).validate().map_err(|e| match e {
            AppError::Validation(message) => RequestError::invalid("invalid_parameter", message),
            other => unavailable(other.to_string()),
        })?;
    }
    let specter = match options.overrides.specter.as_deref().filter(|s| !s.is_empty()) {
        Some(_) => {
            let conn = data.conn().map_err(unavailable_from)?;
            let chosen = crate::specters::chat_choice(&conn, &settings).map_err(|e| match e {
                AppError::Validation(message) => RequestError::invalid("invalid_parameter", message),
                other => unavailable(other.to_string()),
            })?;
            Some(chosen.ok_or_else(|| RequestError::invalid("invalid_parameter", crate::t!("core.serve.specter_unknown")))?.id)
        }
        None => None,
    };
    let persona = crate::commands::common::persona_of(&state, &data.profile_id).map_err(unavailable_from)?;
    let scope = data.conn().and_then(|c| store::key_scope(&c, key)).map_err(unavailable_from)?;
    if parsed.learned.is_some() && data.conn().and_then(|c| store::forget_key_speaker(&c, key)).map_err(unavailable_from)? {
        crate::alerts::emit_for(&ctx.app, &data.profile_id, STATUS_EVENT, ());
    }
    let (speaker, mut keep) = match (parsed.user.clone(), parsed.learned.clone()) {
        (Some(user), _) => (crate::agent::SpeakerCell::bound(Some(user), true, scope, key), None),
        (None, learned) => {
            let on_key = learned.is_none();
            let known = match learned {
                Some(name) => name,
                None => data.conn().and_then(|c| store::key_speaker(&c, key)).map_err(unavailable_from)?,
            };
            let cell = crate::agent::SpeakerCell::bound(known.clone(), false, scope, key);
            let keep = KeySpeaker { data: Arc::clone(&data), key: key.to_string(), on_key, known, cell: Arc::clone(&cell), app: ctx.app.clone(), sent: Vec::new() };
            (cell, Some(keep))
        }
    };
    let work = data.conn().and_then(|c| store::work_session(&c, key, speaker.get().as_deref(), now_ms())).map_err(unavailable_from)?;
    speaker.set_work(Some(work));
    speaker.set_specters(specter.map(|id| vec![id]));
    speaker.set_asks(options.questions && !options.tools_off);
    speaker.set_own_conversation(parsed.learned.is_some());
    crate::alerts::emit_for(&ctx.app, &data.profile_id, crate::chat::SESSIONS_EVENT, ());
    let functions = (!options.tools_off && !options.functions.is_empty()).then(|| functions::Functions::new(options.functions.clone(), options.parallel, token.clone()));
    speaker.set_functions(functions.clone());
    let caller = crate::agent::Caller::Api(Arc::clone(&speaker));
    let route = crate::tools::server::route(caller.clone());
    speaker.set_route(Some(route.id().to_string()));
    let mut backend = crate::commands::chat::backend_for(&state, &data, &settings, caller.clone()).await.map_err(unavailable_from)?;
    if options.tools_off {
        match &mut backend {
            Backend::Claude { tools_url, .. } | Backend::Codex { tools_url, .. } | Backend::Grok { tools_url, .. } => *tools_url = None,
            Backend::Api { tools, .. } => {
                let memory = state.search.memory_tools_for(&data.profile_id).ok_or_else(|| unavailable(crate::t!("core.commands.chat.memory_not_ready")))?.with_caller(caller.clone());
                *tools = Arc::new(crate::tools::Toolbox::memory_only(memory));
            }
        }
    }
    let api = matches!(backend, Backend::Api { .. });
    let viewer = data.conn().and_then(|c| caller.viewer(&c)).map_err(unavailable_from)?;
    let inner = crate::agent::inner::chat(&data);
    let prompt = format!("{}{}", crate::specters::render_prompt(&state, &data, &persona, &settings, !options.tools_off, &viewer).await.map_err(unavailable_from)?, inner.rules);
    let recalling = if parsed.asked.trim().is_empty() { parsed.text.clone() } else { parsed.asked.clone() };
    let (recalled, style) = tokio::join!(crate::chat::association::recall(&state.search, &data, &settings, &viewer, &recalling), crate::style::for_caller(&state.search, &data, &caller, None));
    let owner = crate::agent::Owner { source: crate::agent::Source::Api, session: None, speaker: speaker.get() };
    let received = crate::chat::sent::receive(&ctx.app, &data, owner, incoming(parsed.images, parsed.audios, parsed.files), parsed.text).await.map_err(|e| match e {
        AppError::Validation(message) => RequestError::invalid("invalid_file", crate::t!("core.serve.file_failed", error = message)),
        other => internal(other),
    })?;
    if let Some(keep) = keep.as_mut() {
        keep.sent = received.kept.iter().map(|a| a.id.clone()).collect();
    }
    let job_scope = format!("api:{}", crate::chat::store::new_id());
    speaker.set_job(Some(job_scope.clone()));
    let work_session = speaker.work();
    let begin = crate::tools::hook::Begin { scope: job_scope.clone(), source: "api", key: Some(key), conversation: work_session.as_deref(), metadata, trigger: None, helper: None, owner: None, run: None };
    let (hook_note, job) = crate::tools::hook::begin(&data, begin).await;
    let mut reminder = crate::chat::hidden_note(&recalled, &inner.tail, &style);
    for note in hook_note.into_iter().chain(instructions(functions.as_deref(), &options.choice, &options.format)) {
        reminder = format!("{reminder}\n\n{note}");
    }
    let history = parsed.history;
    let mut input = crate::chat::TurnInput { text: received.text, images: received.images, history: None };
    if !api {
        input.history = crate::chat::engine::render_history(&history);
    }
    let options_for = if api { crate::chat::api::TurnOptions { max_output_tokens: options.max_tokens, sampling: options.sampling } } else { crate::chat::api::TurnOptions::default() };
    let scratch = Scratch(crate::chat::chat_dir(&data).join(format!("system-{}.md", job_scope.replace(':', "-"))));
    Ok(Prepared { backend, settings, prompt, reminder, options: options_for, input, history, asked: parsed.asked, format: options.format, functions, job, keep, made: speaker, data, scratch, route })
}

struct Activity<R: tauri::Runtime = tauri::Wry>(Arc<Stats>, AppHandle<R>, String);

impl<R: tauri::Runtime> Activity<R> {
    fn begin(stats: &Arc<Stats>, app: &AppHandle<R>, profile: &str) -> Self {
        stats.requests.fetch_add(1, Ordering::SeqCst);
        stats.active.fetch_add(1, Ordering::SeqCst);
        stats.last_request_at.store(now_ms(), Ordering::SeqCst);
        crate::alerts::emit_for(app, profile, STATUS_EVENT, ());
        Self(Arc::clone(stats), app.clone(), profile.to_string())
    }
}

impl<R: tauri::Runtime> Drop for Activity<R> {
    fn drop(&mut self) {
        let mut current = self.0.active.load(Ordering::SeqCst);
        while current > 0 {
            match self.0.active.compare_exchange_weak(current, current - 1, Ordering::SeqCst, Ordering::SeqCst) {
                Ok(_) => break,
                Err(actual) => current = actual,
            }
        }
        crate::alerts::emit_for(&self.1, &self.2, STATUS_EVENT, ());
    }
}

fn keep_exchange<R: tauri::Runtime>(app: &AppHandle<R>, data: &crate::user_data::UserData, key: &str, speaker: Option<&str>, asked: &str, reply: &str) {
    let Ok(conn) = data.conn() else { return };
    if !store::key_keeps(&conn, key).unwrap_or(false) || asked.trim().is_empty() {
        return;
    }
    let Ok(session) = store::work_session(&conn, key, speaker, now_ms()) else { return };
    let said = serde_json::json!({ "text": asked });
    let answered = serde_json::json!({ "blocks": [{ "type": "text", "text": reply }] });
    let message = |role: &str, content: &Value, provider: Option<&str>| crate::chat::store::insert_message(&conn, crate::chat::store::NewMessage { session_id: &session, role, content, status: "done", parent_session: None, model: None, provider, now: now_ms() });
    let (Ok(user), Ok(assistant)) = (message("user", &said, None), message("assistant", &answered, Some("api"))) else { return };
    let _ = crate::chat::store::touch_session(&conn, &session, now_ms());
    drop(conn);
    crate::chat::emit(app, &data.profile_id, &user);
    crate::chat::emit(app, &data.profile_id, &assistant);
    crate::alerts::emit_for(app, &data.profile_id, crate::chat::SESSIONS_EVENT, ());
}

fn rejects_sampling(error: Option<&str>) -> bool {
    let Some(error) = error.map(str::to_lowercase) else { return false };
    let named = ["temperature", "top_p", "presence_penalty", "frequency_penalty", "seed", "logit_bias", "stop"].iter().any(|p| error.contains(p));
    let rejected = ["unsupported", "not supported", "does not support", "invalid", "not allowed", "unknown parameter", "unrecognized", "cannot both", "only the default", "cannot be used"].iter().any(|w| error.contains(w));
    named && rejected
}

fn failure(error: Option<String>) -> RequestError {
    RequestError::new(502, "server_error", "model_error", error.unwrap_or_else(|| crate::t!("core.serve.model_failed")))
}

async fn hook<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, axum::extract::Path(token): axum::extract::Path<String>, body: Bytes) -> Response {
    if token.len() != 64 || !token.chars().all(|c| c.is_ascii_hexdigit()) {
        return not_found().await;
    }
    let text = String::from_utf8_lossy(&body).into_owned();
    match crate::agent::triggers::fire_webhook(&ctx.app, &ctx.owner, &token, text).await {
        Ok(true) => json_response(StatusCode::ACCEPTED, &serde_json::json!({ "accepted": true })),
        Ok(false) => not_found().await,
        Err(e) => error_response(&unavailable_from(e)),
    }
}

struct Finished {
    outcome: crate::chat::TurnOutcome,
    full: String,
    rest: Option<String>,
    calls: Vec<functions::Call>,
    before: (String, String),
}

fn client_function(functions: Option<&functions::Functions>, event: &TurnEvent) -> bool {
    let TurnEvent::ToolUse { name, .. } = event else { return false };
    let prefix = format!("mcp__{}__", crate::chat::names::TOOLS);
    let bare = name.strip_prefix(prefix.as_str()).or_else(|| name.strip_prefix(prefix.trim_start_matches("mcp__"))).unwrap_or(name);
    functions.is_some_and(|f| f.has(bare))
}

async fn drive<R: tauri::Runtime>(prepared: Prepared<R>, token: CancellationToken, mut emit: impl FnMut(String) -> bool + Send) -> (Finished, Arc<crate::agent::SpeakerCell>, Arc<crate::user_data::UserData>, String, openai::Format) {
    let Prepared { backend, settings, prompt, reminder, mut options, input, history, asked, format, functions, job, keep, made, data, scratch, route } = prepared;
    let workdir = crate::chat::turn_dir(&data);
    let rc = crate::chat::RunContext { settings: &settings, prompt: &prompt, prompt_path: &scratch.0, workdir: &workdir, token: token.clone(), max_turns: settings.max_turns, reminder, observe: made.job().map(|scope| (data.profile_id.clone(), scope)), busy: made.work() };
    let hold = format != openai::Format::Text;
    let mut answer: openai::Answer;
    let mut before: Option<(String, String)>;
    let outcome = loop {
        answer = openai::Answer::holding(hold);
        before = None;
        let mut sent = false;
        let mut emitted = String::new();
        let mut waiting: Option<String> = None;
        let mut quiet = false;
        let mut settled = false;
        let mut on_event = |event: TurnEvent| {
            if settled {
                return;
            }
            let handed = functions.as_ref().is_some_and(|f| f.handed());
            if client_function(functions.as_deref(), &event) {
                if !quiet {
                    let full = answer.said();
                    let unsent = full.strip_prefix(emitted.as_str()).unwrap_or(full.as_str()).to_string();
                    before = Some((full, unsent));
                }
                quiet = true;
                if handed {
                    settled = true;
                    return;
                }
                if let TurnEvent::ToolUse { id, .. } = &event {
                    waiting = Some(id.clone());
                }
            } else if handed && waiting.is_some() {
                settled = true;
                return;
            }
            match &event {
                TurnEvent::ToolResult { id, .. } => {
                    quiet = false;
                    if waiting.as_deref() == Some(id.as_str()) {
                        waiting = None;
                    }
                }
                TurnEvent::TextDelta(_) | TurnEvent::TextBlock(_) => quiet = false,
                _ => {}
            }
            let tool = matches!(event, TurnEvent::ToolUse { .. });
            if let Some(piece) = answer.push(event) {
                if !handed {
                    sent = true;
                    emitted.push_str(&piece);
                    if !emit(piece) {
                        token.cancel();
                    }
                }
            }
            if tool {
                emitted.clear();
            }
        };
        let outcome = crate::chat::run_backend_with(&backend, &rc, options.clone(), None, input.clone(), history.clone(), &mut on_event).await;
        if !outcome.ok && !outcome.stopped && !sent && !options.sampling.is_empty() && rejects_sampling(outcome.error.as_deref()) {
            options.sampling.clear();
            continue;
        }
        break outcome;
    };
    drop(rc);
    drop(scratch);
    drop(route);
    let calls = functions.as_ref().map(|f| f.calls()).unwrap_or_default();
    let (full, rest) = answer.finish();
    if let Some(job) = job {
        if calls.is_empty() {
            job.finish(&full, outcome.end, outcome.error.clone()).await;
        } else {
            job.finish("", crate::chat::engine::End::Completed, None).await;
        }
    }
    if let Some(keep) = &keep {
        keep.persist();
    }
    if let (false, Some(session)) = (matches!(backend, Backend::Api { .. }), outcome.session.clone()) {
        let forgotten = vec![(backend.provider().as_str().to_string(), session)];
        tauri::async_runtime::spawn(crate::chat::engine::forget(forgotten, crate::chat::transcript_dirs(&data), crate::chat::engine::Home::of(&data)));
    }
    made.set_functions(None);
    made.set_route(None);
    (Finished { outcome, full, rest, calls, before: before.unwrap_or_default() }, made, data, asked, format)
}

fn shaped(format: &openai::Format, text: String) -> String {
    if *format == openai::Format::Text {
        text
    } else {
        openai::unfence(&text)
    }
}

async fn completions<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, body: Bytes) -> Response {
    let (data, key) = match authorize(&ctx, &headers, 1).await {
        Ok(found) => found,
        Err(e) => return error_response(&e),
    };
    let body: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(_) => return error_response(&RequestError::invalid("invalid_json", crate::t!("core.serve.invalid_json"))),
    };
    let mut parsed = match openai::parse(&body) {
        Ok(p) => p,
        Err(e) => return error_response(&e),
    };
    if let Err(e) = openai::fetch_images(&mut parsed).await {
        return error_response(&e);
    }
    let stream = parsed.stream;
    let include_usage = parsed.include_usage;
    let legacy = parsed.options.legacy;
    let permit = match slots::Lease::try_take(&ctx.slots, &key) {
        Some(permit) => permit,
        None if stream => return queued(ctx, headers, data, parsed, key, include_usage, legacy),
        None => match slots::Lease::take(&ctx.slots, &key).await {
            Some(permit) => permit,
            None => return error_response(&unavailable(crate::t!("core.serve.stopped"))),
        },
    };
    let activity = Activity::begin(&ctx.stats, &ctx.app, &ctx.owner);
    let token = ctx.cancel.child_token();
    let prepared = match prepare(&ctx, data, parsed, &key, &token).await {
        Ok(p) => p,
        Err(e) => return error_response(&e),
    };
    let id = format!("chatcmpl-{}", crate::chat::store::new_id());
    let created = now_ms() / 1000;
    prepared.made.set_stop(Some(token.clone()));
    prepared.made.set_lease(Some(Arc::clone(&permit)));
    let run = prepared.made.job().map(|scope| crate::tools::running::Run::new(&prepared.data.profile_id, scope, token.clone()));
    if !stream {
        let gone = token.clone().drop_guard();
        let (tx, rx) = oneshot::channel();
        let turn = token.clone();
        tauri::async_runtime::spawn(async move {
            let finished = drive(prepared, turn, |_| true).await;
            drop(run);
            let _ = tx.send(finished);
        });
        let Ok((finished, made, prepared_data, asked, format)) = rx.await else {
            return error_response(&failure(None));
        };
        gone.disarm();
        drop(permit);
        drop(activity);
        let Finished { outcome, full, calls, before, .. } = finished;
        let links = files::appended(&prepared_data, &headers, ctx.port, &made.made(), &made.written());
        if !calls.is_empty() {
            return json_response(StatusCode::OK, &openai::handed(&id, created, &format!("{}{links}", before.0), &calls, legacy, openai::usage(outcome.usage.as_ref())));
        }
        if !outcome.ok {
            return error_response(&failure(outcome.error));
        }
        let text = shaped(&format, full);
        keep_exchange(&ctx.app, &prepared_data, &key, made.get().as_deref(), &asked, &text);
        return json_response(StatusCode::OK, &openai::completion(&id, created, &format!("{text}{links}"), openai::usage(outcome.usage.as_ref())));
    }
    let (tx, rx) = mpsc::unbounded_channel::<Event>();
    stream_turn(Turned { ctx, headers, key, prepared, permit, activity, token, run, id, created, include_usage, legacy }, tx);
    events_of(rx)
}

struct Turned<R: tauri::Runtime> {
    ctx: Ctx<R>,
    headers: HeaderMap,
    key: String,
    prepared: Prepared<R>,
    permit: Arc<slots::Lease>,
    activity: Activity<R>,
    token: CancellationToken,
    run: Option<crate::tools::running::Run>,
    id: String,
    created: i64,
    include_usage: bool,
    legacy: bool,
}

fn events_of(rx: mpsc::UnboundedReceiver<Event>) -> Response {
    let events = futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|e| (Ok::<Event, Infallible>(e), rx)) });
    Sse::new(events).keep_alive(KeepAlive::new().interval(Duration::from_secs(crate::rules::LOCAL.serve_keep_alive_seconds as u64)).text("keep-alive")).into_response()
}

fn queued<R: tauri::Runtime>(ctx: Ctx<R>, headers: HeaderMap, data: Arc<crate::user_data::UserData>, parsed: openai::Parsed, key: String, include_usage: bool, legacy: bool) -> Response {
    let (tx, rx) = mpsc::unbounded_channel::<Event>();
    tauri::async_runtime::spawn(async move {
        let refuse = |tx: &mpsc::UnboundedSender<Event>, e: RequestError| {
            let _ = tx.send(Event::default().data(e.body().to_string()));
            let _ = tx.send(Event::default().data("[DONE]"));
        };
        let permit = tokio::select! {
            permit = slots::Lease::take(&ctx.slots, &key) => permit,
            _ = tx.closed() => return,
        };
        let Some(permit) = permit else { return refuse(&tx, unavailable(crate::t!("core.serve.stopped"))) };
        let activity = Activity::begin(&ctx.stats, &ctx.app, &ctx.owner);
        let token = ctx.cancel.child_token();
        let prepared = match prepare(&ctx, data, parsed, &key, &token).await {
            Ok(p) => p,
            Err(e) => return refuse(&tx, e),
        };
        let id = format!("chatcmpl-{}", crate::chat::store::new_id());
        let created = now_ms() / 1000;
        prepared.made.set_stop(Some(token.clone()));
        prepared.made.set_lease(Some(Arc::clone(&permit)));
        let run = prepared.made.job().map(|scope| crate::tools::running::Run::new(&prepared.data.profile_id, scope, token.clone()));
        stream_turn(Turned { ctx, headers, key, prepared, permit, activity, token, run, id, created, include_usage, legacy }, tx);
    });
    events_of(rx)
}

fn stream_turn<R: tauri::Runtime>(turned: Turned<R>, tx: mpsc::UnboundedSender<Event>) {
    let Turned { ctx, headers, key, prepared, permit, activity, token, run, id, created, include_usage, legacy } = turned;
    let data_event = |v: Value| Event::default().data(v.to_string());
    let _ = tx.send(data_event(openai::chunk(&id, created, serde_json::json!({ "role": "assistant", "content": "" }), None)));
    let gone = tx.clone();
    let stopper = token.clone();
    let finished = CancellationToken::new();
    let settled = finished.clone();
    tauri::async_runtime::spawn(async move {
        tokio::select! {
            _ = gone.closed() => stopper.cancel(),
            _ = settled.cancelled() => {}
        }
    });
    tauri::async_runtime::spawn(async move {
        let _finished = finished.drop_guard();
        let _permit = permit;
        let _activity = activity;
        let sender = tx.clone();
        let chunk_id = id.clone();
        let (done, made, prepared_data, asked, format) = drive(prepared, token, move |piece| sender.send(data_event(openai::chunk(&chunk_id, created, serde_json::json!({ "content": piece }), None))).is_ok()).await;
        drop(run);
        let Finished { outcome, full, rest, calls, before } = done;
        let links = files::appended(&prepared_data, &headers, ctx.port, &made.made(), &made.written());
        if !calls.is_empty() {
            let said = format!("{}{links}", before.1);
            if !said.is_empty() {
                let _ = tx.send(data_event(openai::chunk(&id, created, serde_json::json!({ "content": said }), None)));
            }
            let _ = tx.send(data_event(openai::chunk(&id, created, openai::call_deltas(&calls, legacy), None)));
            let _ = tx.send(data_event(openai::chunk(&id, created, serde_json::json!({}), Some(openai::handed_reason(legacy)))));
            if include_usage {
                let _ = tx.send(data_event(openai::usage_chunk(&id, created, openai::usage(outcome.usage.as_ref()))));
            }
        } else if outcome.ok {
            let held = format != openai::Format::Text;
            let full = shaped(&format, full);
            keep_exchange(&ctx.app, &prepared_data, &key, made.get().as_deref(), &asked, &full);
            let rest = if held { Some(full).filter(|t| !t.is_empty()) } else { rest };
            if let Some(rest) = rest {
                let _ = tx.send(data_event(openai::chunk(&id, created, serde_json::json!({ "content": rest }), None)));
            }
            if !links.is_empty() {
                let _ = tx.send(data_event(openai::chunk(&id, created, serde_json::json!({ "content": links }), None)));
            }
            let _ = tx.send(data_event(openai::chunk(&id, created, serde_json::json!({}), Some("stop"))));
            if include_usage {
                let _ = tx.send(data_event(openai::usage_chunk(&id, created, openai::usage(outcome.usage.as_ref()))));
            }
        } else if !outcome.stopped {
            let _ = tx.send(data_event(failure(outcome.error).body()));
        }
        let _ = tx.send(Event::default().data("[DONE]"));
    });
}

#[cfg(test)]
pub(crate) async fn serve_for_test<R: tauri::Runtime>(app: AppHandle<R>, data: &crate::user_data::UserData) -> (String, String) {
    serve_for_test_with(app, data, slots::Slots::standard()).await
}

#[cfg(test)]
fn test_servers() -> &'static Mutex<HashMap<String, Vec<CancellationToken>>> {
    static SERVERS: OnceLock<Mutex<HashMap<String, Vec<CancellationToken>>>> = OnceLock::new();
    SERVERS.get_or_init(Default::default)
}

#[cfg(test)]
fn test_stats() -> &'static Mutex<HashMap<String, Arc<Stats>>> {
    static STATS: OnceLock<Mutex<HashMap<String, Arc<Stats>>>> = OnceLock::new();
    STATS.get_or_init(Default::default)
}

#[cfg(test)]
pub(crate) fn active_for_test(profile: &str) -> u64 {
    lock(test_stats()).get(profile).map(|s| s.active.load(Ordering::SeqCst)).unwrap_or(0)
}

#[cfg(test)]
pub(crate) fn stop_test_servers(profile: &str) {
    for token in lock(test_servers()).remove(profile).unwrap_or_default() {
        token.cancel();
    }
}

#[cfg(test)]
pub(crate) async fn serve_for_test_with<R: tauri::Runtime>(app: AppHandle<R>, data: &crate::user_data::UserData, slots: Arc<slots::Slots>) -> (String, String) {
    let secret = store::create_key(&data.conn().unwrap(), "Test istemcisi", store::KeyLimits { rate_limit: None, expires_at: None }, now_ms()).unwrap().secret;
    let cancel = CancellationToken::new();
    lock(test_servers()).entry(data.profile_id.clone()).or_default().push(cancel.clone());
    let stats: Arc<Stats> = Arc::default();
    lock(test_stats()).insert(data.profile_id.clone(), Arc::clone(&stats));
    let ctx = Ctx { app, owner: data.profile_id.clone(), stats, cancel, slots, limiter: Arc::default(), port: 7911, sessions: Arc::default() };
    let ctx_stop = ctx.cancel.clone();
    let router = routes(hooks(&ctx), store::Config { enabled: true, ..store::Config::default() }, ctx);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let stop = ctx_stop;
    tokio::spawn(async move {
        let _ = axum::serve(listener, router.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(async move { stop.cancelled().await }).await;
    });
    (base, secret)
}

#[cfg(test)]
mod tests {
    use super::{mcp_cost, rejects_sampling};

    #[test]
    fn only_mcp_calls_that_do_work_count_against_the_rate_limit() {
        assert_eq!(mcp_cost(br#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}"#), 0);
        assert_eq!(mcp_cost(br#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#), 0);
        assert_eq!(mcp_cost(br#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#), 0);
        assert_eq!(mcp_cost(br#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"x"}}"#), 1);
        assert_eq!(mcp_cost(br#"[{"id":4,"method":"prompts/get"},{"id":5,"method":"resources/read"},{"id":6,"method":"ping"}]"#), 2);
        assert_eq!(mcp_cost(b"not json"), 0);
    }

    #[test]
    fn recognises_models_that_refuse_sampling_parameters() {
        assert!(rejects_sampling(Some("Unsupported parameter: 'temperature' is not supported with this model.")));
        assert!(rejects_sampling(Some("400: top_p is not allowed for reasoning models")));
        assert!(rejects_sampling(Some("`temperature` and `top_p` cannot both be specified for this model.")));
        assert!(!rejects_sampling(Some("Rate limit exceeded")));
        assert!(!rejects_sampling(Some("invalid api key")));
        assert!(!rejects_sampling(None));
    }

    mod integration {
        use super::super::*;

        const FAKE_GATEWAY: &str = r#"#!/usr/bin/env python3
import json, os, socketserver, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class S(ThreadingHTTPServer):
    def server_bind(self):
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]
args = sys.argv[1:]
port = int(args[args.index('-port') + 1])
class H(BaseHTTPRequestHandler):
    timeout = 10
    def log_message(self, *a):
        pass
    def send(self, code, body, kind='application/json'):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        if self.path == '/health':
            return self.send(200, {'status': 'ok'})
        self.send(200, {'data': [{'id': 'test/model', 'name': 'Test', 'context_length': 32000, 'architecture': {'input_modalities': ['text'], 'output_modalities': ['text']}, 'supported_parameters': ['tools']}]})
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', '0'))) or b'{}')
        usage = {'prompt_tokens': 12, 'completion_tokens': 3, 'total_tokens': 15}
        said = json.dumps(body.get('messages', []))
        if 'temperature' in body:
            return self.send(400, {'error': {'message': 'temperature is not supported for this model'}})
        if 'BOZUK' in said:
            return self.send(400, {'error': {'message': 'the model broke'}})
        if body.get('stream'):
            events = [{'choices': [{'index': 0, 'delta': {'role': 'assistant', 'content': 'Merhaba, '}}]}, {'choices': [{'index': 0, 'delta': {'content': 'ben Deniz.'}}]}, {'choices': [{'index': 0, 'delta': {}, 'finish_reason': 'stop'}], 'usage': usage}]
            data = ''.join('data: ' + json.dumps(e) + '\n\n' for e in events) + 'data: [DONE]\n\n'
            return self.send(200, data.encode(), 'text/event-stream')
        self.send(200, {'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'Merhaba, ben Deniz.'}, 'finish_reason': 'stop'}], 'usage': usage})
S(('127.0.0.1', port), H).serve_forever()
"#;
        use crate::collective::testkit;
        use serde_json::json;

        struct Served {
            base: String,
            http: reqwest::Client,
            cancel: CancellationToken,
            held: std::sync::Weak<crate::user_data::UserData>,
            baseline: usize,
            _app: tauri::App<tauri::test::MockRuntime>,
            _profile: testkit::Profile,
        }

        impl Drop for Served {
            fn drop(&mut self) {
                self.cancel.cancel();
                let deadline = std::time::Instant::now() + Duration::from_secs(10);
                while self.held.strong_count() > self.baseline && std::time::Instant::now() < deadline {
                    std::thread::sleep(Duration::from_millis(50));
                }
            }
        }

        async fn serve(p: testkit::Profile, config: Config) -> Served {
            let app = p.app();
            let cancel = CancellationToken::new();
            let ctx = Ctx { app: app.handle().clone(), owner: p.id.clone(), stats: Arc::default(), cancel: cancel.clone(), slots: slots::Slots::standard(), limiter: Arc::default(), port: 7911, sessions: Arc::default() };
            let router = routes(Router::new(), config, ctx);
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let base = format!("http://{}", listener.local_addr().unwrap());
            let stop = cancel.clone();
            tokio::spawn(async move {
                let _ = axum::serve(listener, router.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(async move { stop.cancelled().await }).await;
            });
            let held = Arc::downgrade(&p.data);
            let baseline = Arc::strong_count(&p.data);
            Served { base, http: reqwest::Client::new(), cancel, held, baseline, _app: app, _profile: p }
        }

        fn key(p: &testkit::Profile, limits: KeyLimits) -> String {
            store::create_key(&p.data.conn().unwrap(), "Test istemcisi", limits, now_ms()).unwrap().secret
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn every_route_wants_a_live_key_and_says_why_it_refuses() {
            let p = testkit::profile("serve-keys");
            let good = key(&p, KeyLimits { rate_limit: Some(1), expires_at: None });
            let old = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let conn = p.data.conn().unwrap();
            let mut keys = store::list_keys(&conn).unwrap();
            keys.sort_by_key(|k| k.created_at);
            drop(conn);
            let server = serve(p, Config { enabled: true, ..Config::default() }).await;
            let get = |path: &str, bearer: Option<&str>| {
                let mut request = server.http.get(format!("{}{path}", server.base));
                if let Some(b) = bearer {
                    request = request.bearer_auth(b);
                }
                request.send()
            };
            let none = get("/v1/models", None).await.unwrap();
            assert_eq!(none.status(), 401);
            assert_eq!(none.headers().get("www-authenticate").unwrap(), "Bearer");
            let body: serde_json::Value = none.json().await.unwrap();
            assert_eq!(body["error"]["code"], "invalid_api_key");
            assert_eq!(get("/v1/models", Some("bsk_not-a-key")).await.unwrap().status(), 401);
            assert_eq!(get("/v1/models", Some("sk-other-vendor")).await.unwrap().status(), 401);
            let models: serde_json::Value = get("/v1/models", Some(&good)).await.unwrap().json().await.unwrap();
            assert_eq!(models["data"][0]["id"], openai::MODEL_ID);
            let missing = get("/v1/nothing", Some(&good)).await.unwrap();
            assert_eq!(missing.status(), 404);

            let post = |bearer: &str, body: &str| server.http.post(format!("{}/v1/chat/completions", server.base)).bearer_auth(bearer).header("content-type", "application/json").body(body.to_string()).send();
            let broken = post(&good, "{not json").await.unwrap();
            assert_eq!(broken.status(), 400);
            let limited = post(&good, "{}").await.unwrap();
            assert_eq!(limited.status(), 429, "a key with one request a minute is held to it");
            assert!(limited.headers().get("retry-after").is_some());
            crate::chat::engine::test_cli::set("claude", None);
            let engine = post(&old, &json!({ "model": openai::MODEL_ID, "messages": [{ "role": "user", "content": "Merhaba" }] }).to_string()).await.unwrap();
            assert_eq!(engine.status(), 503, "a subscription engine is driven like any other, and a missing one says so");
            let body: serde_json::Value = engine.json().await.unwrap();
            assert_eq!(body["error"]["code"], "unavailable");
            assert_eq!(body["error"]["message"], crate::t!("core.commands.chat.claude_missing_hint"));
            let invalid = post(&old, &json!({ "messages": [] }).to_string()).await.unwrap();
            assert_eq!(invalid.status(), 400);

            let file = get(&format!("/v1/files/{}.png?sig=00", "ab".repeat(16)), Some(&old)).await.unwrap();
            assert_eq!(file.status(), 404);
            let traversal = get("/v1/files/..%2F..%2Fprofile.db", Some(&old)).await.unwrap();
            assert_eq!(traversal.status(), 404);

            store::expire_all(&server._profile.data.conn().unwrap(), now_ms()).unwrap();
            let expired: serde_json::Value = get("/v1/models", Some(&old)).await.unwrap().json().await.unwrap();
            assert_eq!(expired["error"]["code"], "expired_api_key");
        }

        async fn rpc(server: &Served, bearer: &str, session: Option<&str>, body: serde_json::Value) -> (reqwest::StatusCode, Option<String>, serde_json::Value) {
            let mut request = server.http.post(format!("{}/mcp", server.base)).bearer_auth(bearer).header("accept", "application/json, text/event-stream").header("content-type", "application/json").json(&body);
            if let Some(id) = session {
                request = request.header("mcp-session-id", id);
            }
            let response = request.send().await.unwrap();
            let status = response.status();
            let session = response.headers().get("mcp-session-id").and_then(|v| v.to_str().ok()).map(str::to_string);
            let text = response.text().await.unwrap();
            let value = serde_json::from_str(&text).or_else(|_| serde_json::from_str(text.lines().filter_map(|l| l.strip_prefix("data:")).map(str::trim).rfind(|l| !l.is_empty()).unwrap_or("null"))).unwrap_or_else(|_| serde_json::Value::String(text.clone()));
            (status, session, value)
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_mcp_server_introduces_the_persona_and_lists_its_tools_prompts_and_resources() {
            let p = testkit::profile("serve-mcp");
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let server = serve(p, Config { enabled: true, openai: false, ..Config::default() }).await;
            let (status, _, _) = rpc(&server, "bsk_wrong", None, json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} })).await;
            assert_eq!(status, 401);
            let init = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } } });
            let (status, session, hello) = rpc(&server, &secret, None, init).await;
            assert_eq!(status, 200, "{hello}");
            assert!(hello["result"]["serverInfo"]["name"].is_string(), "{hello}");
            let session = session.as_deref();
            let _ = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
            let (_, _, tools) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).await;
            let names: Vec<&str> = tools["result"]["tools"].as_array().map(|t| t.iter().filter_map(|x| x["name"].as_str()).collect()).unwrap_or_default();
            assert!(names.contains(&mcp::BECOME), "{tools}");
            let (_, _, prompts) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 3, "method": "prompts/list" })).await;
            assert_eq!(prompts["result"]["prompts"][0]["name"], mcp::PROMPT);
            let (_, _, resources) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 4, "method": "resources/list" })).await;
            assert!(resources["result"]["resources"].as_array().is_some_and(|r| r.iter().any(|x| x["uri"] == mcp::PERSONA_URI)), "{resources}");
            let (_, _, persona) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 5, "method": "resources/read", "params": { "uri": mcp::PROFILE_URI } })).await;
            assert!(persona.to_string().contains("Deniz Aksu"), "{persona}");
            let profile: Value = serde_json::from_str(persona["result"]["contents"][0]["text"].as_str().unwrap_or("{}")).unwrap();
            assert!(profile["photo"].is_null(), "{profile}");
            assert!(!resources.to_string().contains(mcp::PROFILE_PHOTO_URI), "{resources}");
            let (_, _, no_photo) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 10, "method": "resources/read", "params": { "uri": mcp::PROFILE_PHOTO_URI } })).await;
            assert!(no_photo.get("error").is_some(), "{no_photo}");
            let (_, _, prompt) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 6, "method": "prompts/get", "params": { "name": mcp::PROMPT } })).await;
            assert!(prompt["result"]["messages"].is_array(), "{prompt}");
            let (_, _, became) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": { "name": mcp::BECOME, "arguments": {} } })).await;
            assert!(became["result"]["content"].is_array(), "{became}");
            let (_, _, unknown) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 8, "method": "tools/call", "params": { "name": "no_such_tool", "arguments": {} } })).await;
            assert!(unknown.get("error").is_some() || unknown["result"]["isError"] == true, "{unknown}");
            let (_, _, missing) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 9, "method": "resources/read", "params": { "uri": "blackshard://archive/../../etc" } })).await;
            assert!(missing.get("error").is_some(), "{missing}");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_full_size_photo_is_the_same_square_crop_at_its_own_size_up_to_1024_px_and_the_small_one_stays_256() {
            use base64::Engine as _;
            let p = testkit::profile("serve-mcp-photo-full");
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let picture = |w: u32, h: u32| {
                let image = image::RgbImage::from_fn(w, h, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 90]));
                let mut out = std::io::Cursor::new(Vec::new());
                image.write_to(&mut out, image::ImageFormat::Png).unwrap();
                out.into_inner()
            };
            let crop = crate::profile_photo::Crop { x: 0.0, y: 0.0, width: 0.75, height: 1.0 };
            crate::profile_photo::save(&p.data, &picture(1600, 1200), crop, None, None, 1_700_000_000_000).unwrap();
            let server = serve(p, Config { enabled: true, openai: false, ..Config::default() }).await;
            let init = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } } });
            let (_, session, _) = rpc(&server, &secret, None, init).await;
            let session = session.as_deref();
            let _ = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
            let edges = |id: u64, uri: &'static str| {
                let server = &server;
                let secret = &secret;
                async move {
                    let (_, _, read) = rpc(server, secret, session, json!({ "jsonrpc": "2.0", "id": id, "method": "resources/read", "params": { "uri": uri } })).await;
                    let blob = &read["result"]["contents"][0];
                    assert_eq!((blob["mimeType"].as_str(), blob["uri"].as_str()), (Some("image/jpeg"), Some(uri)), "{read}");
                    let bytes = base64::engine::general_purpose::STANDARD.decode(blob["blob"].as_str().unwrap_or_default()).unwrap();
                    assert_eq!(image::guess_format(&bytes).unwrap(), image::ImageFormat::Jpeg);
                    let shown = image::load_from_memory(&bytes).unwrap();
                    (shown.width(), shown.height())
                }
            };

            let (_, _, resources) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 2, "method": "resources/list" })).await;
            let listed = resources["result"]["resources"].as_array().and_then(|r| r.iter().find(|x| x["uri"] == mcp::PROFILE_PHOTO_FULL_URI).cloned()).unwrap_or_default();
            assert_eq!(listed["mimeType"], "image/jpeg", "the full-size photo is listed: {resources}");
            assert_eq!(mcp::PROFILE_PHOTO_FULL_URI, "blackshard://profile/photo/full");
            assert_eq!(crate::profile_photo::FULL_EDGE, 1024);
            assert_eq!(edges(3, mcp::PROFILE_PHOTO_FULL_URI).await, (1024, 1024), "a 1200 px crop is served at 1024 px");
            assert_eq!(edges(4, mcp::PROFILE_PHOTO_URI).await, (256, 256), "the small photo is unchanged");

            crate::profile_photo::save(&server._profile.data, &picture(960, 720), crop, None, None, 1_700_000_100_000).unwrap();
            assert_eq!(edges(5, mcp::PROFILE_PHOTO_FULL_URI).await, (720, 720), "a 720 px crop is never enlarged");
            assert_eq!(edges(6, mcp::PROFILE_PHOTO_URI).await, (256, 256));
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_profile_photo_is_listed_with_its_date_served_as_a_small_jpeg_bumped_by_a_new_crop_and_a_broken_one_says_so() {
            use base64::Engine as _;
            let p = testkit::profile("serve-mcp-photo");
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let picture = {
                let image = image::RgbImage::from_fn(960, 720, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 90]));
                let mut out = std::io::Cursor::new(Vec::new());
                image.write_to(&mut out, image::ImageFormat::Png).unwrap();
                out.into_inner()
            };
            let crop = crate::profile_photo::Crop { x: 0.0, y: 0.0, width: 0.75, height: 1.0 };
            crate::profile_photo::save(&p.data, &picture, crop, None, None, 1_700_000_000_000).unwrap();
            let server = serve(p, Config { enabled: true, openai: false, ..Config::default() }).await;
            let init = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } } });
            let (_, session, _) = rpc(&server, &secret, None, init).await;
            let session = session.as_deref();
            let _ = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
            let profile = |id: u64| {
                let server = &server;
                let secret = &secret;
                async move {
                    let (_, _, read) = rpc(server, secret, session, json!({ "jsonrpc": "2.0", "id": id, "method": "resources/read", "params": { "uri": mcp::PROFILE_URI } })).await;
                    serde_json::from_str::<Value>(read["result"]["contents"][0]["text"].as_str().unwrap_or("{}")).unwrap()
                }
            };

            let (_, _, resources) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 2, "method": "resources/list" })).await;
            let listed = resources["result"]["resources"].as_array().and_then(|r| r.iter().find(|x| x["uri"] == mcp::PROFILE_PHOTO_URI).cloned()).unwrap_or_default();
            assert_eq!(listed["mimeType"], "image/jpeg", "the photo is listed: {resources}");
            let first = profile(3).await;
            assert_eq!(first["photo"]["uri"], mcp::PROFILE_PHOTO_URI, "{first}");
            assert_eq!(first["photo"]["updatedAt"], 1_700_000_000_000_i64, "{first}");

            let (_, _, read) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 4, "method": "resources/read", "params": { "uri": mcp::PROFILE_PHOTO_URI } })).await;
            let blob = &read["result"]["contents"][0];
            assert_eq!(blob["mimeType"], "image/jpeg", "{read}");
            let bytes = base64::engine::general_purpose::STANDARD.decode(blob["blob"].as_str().unwrap_or_default()).unwrap();
            assert_eq!(image::guess_format(&bytes).unwrap(), image::ImageFormat::Jpeg);
            let avatar = image::load_from_memory(&bytes).unwrap();
            assert_eq!((avatar.width(), avatar.height()), (crate::profile_photo::AVATAR_EDGE, crate::profile_photo::AVATAR_EDGE));
            assert_eq!(crate::profile_photo::AVATAR_EDGE, 256);

            crate::profile_photo::set_crop(&server._profile.data, crate::profile_photo::Crop { x: 0.25, y: 0.0, width: 0.75, height: 1.0 }, 1_700_000_500_000).unwrap();
            let moved = profile(5).await;
            assert_eq!(moved["photo"]["updatedAt"], 1_700_000_500_000_i64, "a new crop is a new photo for the reader: {moved}");

            std::fs::write(crate::profile_photo::path(&server._profile.data), b"not a photo").unwrap();
            let (_, _, broken) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 6, "method": "resources/read", "params": { "uri": mcp::PROFILE_PHOTO_URI } })).await;
            let message = broken["error"]["message"].as_str().unwrap_or_default().to_string();
            assert!(!message.is_empty(), "{broken}");
            assert_ne!(message, crate::t!("core.serve.unknown_resource", uri = mcp::PROFILE_PHOTO_URI), "a photo that can't be made is not an unknown resource");
            assert!(message.contains(&crate::t!("core.talk.photo_unreadable")), "{broken}");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_server_starts_with_its_config_moves_ports_and_reports_its_status() {
            let p = testkit::profile("serve-sync");
            let app = p.app();
            let server = Server::default();
            let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
            assert!(server.config_for(&p.state, &p.data).unwrap().port >= 1024);
            store::save_config(&p.data.conn().unwrap(), Config { enabled: true, port, ..Config::default() }).unwrap();
            assert!(server.sync_with::<tauri::test::MockRuntime>(None, &p.state, &p.data).await.is_err(), "no app, no server");
            server.sync_with(Some(app.handle().clone()), &p.state, &p.data).await.unwrap();
            server.sync_with(Some(app.handle().clone()), &p.state, &p.data).await.unwrap();
            assert_eq!(server.port_owner(port, "someone-else").as_deref(), Some(p.id.as_str()));
            assert_eq!(server.webhook_base(&p.id), Some(format!("http://127.0.0.1:{port}")));
            let status = server.status(&p.state).unwrap();
            assert!(status.running);
            assert_eq!(status.address, Some(format!("http://127.0.0.1:{port}/v1")));
            assert_eq!(status.mcp_address, Some(format!("http://127.0.0.1:{port}/mcp")));
            assert_eq!(status.blocker, None, "every engine the clone can use serves the API");
            let hook = reqwest::Client::new().post(format!("http://127.0.0.1:{port}/hooks/{}", "a".repeat(64))).body("olay").send().await.unwrap();
            assert_eq!(hook.status(), 404, "an unknown webhook is not found");
            let short = reqwest::Client::new().post(format!("http://127.0.0.1:{port}/hooks/abc")).send().await.unwrap();
            assert_eq!(short.status(), 404);

            let (other, other_data) = p.another("Ayşe Kaya");
            store::save_config(&other_data.conn().unwrap(), Config { enabled: true, port, ..Config::default() }).unwrap();
            let taken = server.sync_with(Some(app.handle().clone()), &p.state, &other_data).await.unwrap_err();
            assert!(taken.to_string().contains(&port.to_string()), "{taken}");
            assert!(server.status(&p.state).unwrap().error.is_some(), "the active profile is told its port is taken");
            server.stop_profile(&other);
            let blocker = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            store::save_config(&other_data.conn().unwrap(), Config { enabled: true, port: blocker.local_addr().unwrap().port(), ..Config::default() }).unwrap();
            assert!(server.sync_with(Some(app.handle().clone()), &p.state, &other_data).await.is_err(), "a port another program holds is refused");

            store::save_config(&p.data.conn().unwrap(), Config { enabled: false, port, ..Config::default() }).unwrap();
            server.sync_with(Some(app.handle().clone()), &p.state, &p.data).await.unwrap();
            assert!(server.port_owner(port, "x").is_none());
            server.stop();
            assert!(server.webhook_base(&p.id).is_none());
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_locked_profile_keeps_its_port_saying_signed_out_hears_world_waiting_and_a_sign_in_takes_the_port_back() {
            let p = testkit::profile("serve-waiting");
            let app = p.app();
            let server = Server::default();
            let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
            store::save_config(&p.data.conn().unwrap(), Config { enabled: true, port, ..Config::default() }).unwrap();
            server.sync_with(Some(app.handle().clone()), &p.state, &p.data).await.unwrap();
            assert_eq!(waiting::remembered(&p.state.users_root, &p.id), Some(waiting::Spot { port, lan: false }), "the port is remembered outside the locked data");
            let http = reqwest::Client::new();
            let models = format!("http://127.0.0.1:{port}/v1/models");
            let world = |r: reqwest::RequestBuilder| r.header(header::USER_AGENT, format!("{}0.0.1", crate::rules::WORLD_AGENT));
            p.state.lock_all();
            let quiet = http.get(&models).send().await.unwrap();
            assert_eq!(quiet.status(), 503);
            assert_eq!(quiet.json::<Value>().await.unwrap()["error"]["code"], "signed_out", "a live server of a locked profile names it");
            assert!(!p.state.serve.world_waiting(&p.id), "only Engram World counts as waiting");
            assert_eq!(world(http.get(&models)).send().await.unwrap().status(), 503, "a locked profile says it is signed out");
            assert!(p.state.serve.world_waiting(&p.id));
            server.stop();

            let restarted = Server::default();
            restarted.wait_with(app.handle().clone(), &p.state).await;
            assert_eq!(restarted.port_owner(port, "someone-else").as_deref(), Some(p.id.as_str()), "after a restart the locked profile holds its port");
            assert!(restarted.webhook_base(&p.id).is_none(), "a waiting port takes no webhooks");
            let locked = world(http.get(&models)).send().await.unwrap();
            assert_eq!(locked.status(), 503);
            let body: Value = locked.json().await.unwrap();
            assert_eq!(body["error"]["code"], "signed_out", "a client tells a signed-out profile from other outages");
            assert_eq!(body["error"]["message"], crate::t!("core.serve.signed_out"));
            let mcp = world(http.post(format!("http://127.0.0.1:{port}/mcp"))).body("{}").send().await.unwrap();
            assert_eq!(mcp.status(), 503, "the MCP door says the same and gives nothing away");

            p.state.sign_in(&p.id, testkit::PASSWORD, 5).unwrap();
            let data = p.state.active_data().unwrap();
            restarted.sync_with(Some(app.handle().clone()), &p.state, &data).await.unwrap();
            let open = http.get(&models).send().await.unwrap();
            assert_eq!(open.status(), 401, "after the sign-in the real server answers on the same port");
            assert_eq!(restarted.webhook_base(&p.id), Some(format!("http://127.0.0.1:{port}")));

            store::save_config(&data.conn().unwrap(), Config { enabled: false, port, ..Config::default() }).unwrap();
            restarted.sync_with(Some(app.handle().clone()), &p.state, &data).await.unwrap();
            assert_eq!(waiting::remembered(&p.state.users_root, &p.id), None, "a server turned off is forgotten");
            p.state.lock_all();
            restarted.wait_with(app.handle().clone(), &p.state).await;
            assert!(restarted.port_owner(port, "someone-else").is_none(), "nothing waits for a server that was off");
            restarted.stop();
        }

        #[test]
        fn only_engram_worlds_own_agent_counts_as_world_waiting() {
            let with = |agent: &str| {
                let mut headers = HeaderMap::new();
                headers.insert(header::USER_AGENT, HeaderValue::from_str(agent).unwrap());
                waiting::from_world(&headers)
            };
            assert!(with(&format!("{}1.2.3", crate::rules::WORLD_AGENT)));
            assert!(!with("curl/8.0"));
            assert!(!with("my-engram-world/1"));
            assert!(!waiting::from_world(&HeaderMap::new()));
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_model_list_says_when_the_api_engine_has_no_model_yet() {
            let p = testkit::profile("serve-models-blocker");
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let choose = |model: &str| {
                let mut settings = crate::chat::load_settings(&p.data).unwrap();
                settings.provider = Provider::Api;
                settings.api_model = model.into();
                crate::chat::save_settings(&p.data, settings).unwrap();
            };
            choose("  ");
            let data = Arc::clone(&p.data);
            let server = serve(p, Config { enabled: true, ..Config::default() }).await;
            let list = || async { server.http.get(format!("{}/v1/models", server.base)).bearer_auth(&secret).send().await.unwrap().json::<serde_json::Value>().await.unwrap() };
            let blocked = list().await;
            assert_eq!(blocked["data"][0]["id"], openai::MODEL_ID, "the list still names the model");
            assert_eq!(blocked["blocker"], "no_api_model");
            let mut settings = crate::chat::load_settings(&data).unwrap();
            settings.api_model = "test/model".into();
            crate::chat::save_settings(&data, settings).unwrap();
            let ready = list().await;
            assert!(ready.get("blocker").is_none(), "{ready}");
            drop(data);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_completion_with_an_api_model_but_no_gateway_answers_unavailable() {
            let p = testkit::profile("serve-completion");
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            {
                let mut settings = crate::chat::load_settings(&p.data).unwrap();
                settings.provider = Provider::Api;
                settings.api_model = "test/model".into();
                crate::chat::save_settings(&p.data, settings).unwrap();
            }
            let server = serve(p, Config { enabled: true, ..Config::default() }).await;
            let answer = server.http.post(format!("{}/v1/chat/completions", server.base)).bearer_auth(&secret).json(&json!({ "model": openai::MODEL_ID, "messages": [{ "role": "user", "content": "Merhaba" }], "user": "Ayşe" })).send().await.unwrap();
            assert!(answer.status() == 503 || answer.status() == 502, "{}", answer.status());
            let body: serde_json::Value = answer.json().await.unwrap();
            assert!(body["error"]["message"].is_string());
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_request_can_change_chat_settings_for_itself_and_the_saved_settings_never_move() {
            let p = testkit::profile("serve-overrides");
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let saved = {
                let mut settings = crate::chat::load_settings(&p.data).unwrap();
                settings.provider = Provider::Api;
                settings.api_model = "test/model".into();
                crate::chat::save_settings(&p.data, settings).unwrap()
            };
            let data = Arc::clone(&p.data);
            let server = serve(p, Config { enabled: true, ..Config::default() }).await;
            let ask = |extra: serde_json::Value| server.http.post(format!("{}/v1/chat/completions", server.base)).bearer_auth(&secret).json(&json!({ "model": openai::MODEL_ID, "messages": [{ "role": "user", "content": "Merhaba" }], "blackshard": extra })).send();
            for (extra, why) in [
                (json!({ "max_turns": 0 }), "turns start at one"),
                (json!({ "max_turns": 101 }), "turns end at a hundred"),
                (json!({ "query_count": 11 }), "searches end at ten"),
                (json!({ "retrieval_size": 2 }), "results start at three"),
                (json!({ "context_tokens": 1000 }), "the context has a floor"),
                (json!({ "specter": "../kitap" }), "a Specter id is plain"),
                (json!({ "specter": "yok-boyle-biri" }), "an unknown Specter is named"),
                (json!({ "summary_every": 3 }), "a setting a request can't change is refused"),
            ] {
                let answer = ask(extra).await.unwrap();
                assert_eq!(answer.status(), 400, "{why}");
                let body: serde_json::Value = answer.json().await.unwrap();
                assert!(body["error"]["code"] == "invalid_parameter" || body["error"]["code"] == "unsupported_parameter", "{why}: {body}");
                assert!(body["error"]["message"].as_str().is_some_and(|m| !m.is_empty()));
            }
            let answer = ask(json!({ "max_turns": 3, "query_count": 2, "retrieval_size": 4, "association": false, "association_size": 1, "context_tokens": 300_000, "specter": "" })).await.unwrap();
            assert_ne!(answer.status(), 400, "valid settings pass and the request goes on to the model");
            assert_eq!(crate::chat::load_settings(&data).unwrap(), saved, "the saved chat settings stay exactly as they were");
            drop(data);
        }

        #[cfg(unix)]
        #[tokio::test(flavor = "multi_thread")]
        async fn a_completion_runs_the_turn_through_the_gateway_and_answers_at_once_or_streamed() {
            use std::os::unix::fs::PermissionsExt;
            let p = testkit::profile("serve-answer");
            let exe = crate::chat::api::gateway::binary_path(&p.state.models_dir);
            std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
            std::fs::write(&exe, FAKE_GATEWAY).unwrap();
            std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
            crate::chat::api::save_connection(&p.data, "openrouter", Some("sk-or-v1-gizli-anahtar-0123456789"), None, 1).unwrap();
            {
                let mut settings = crate::chat::load_settings(&p.data).unwrap();
                settings.provider = Provider::Api;
                settings.api_model = "test/model".into();
                crate::chat::save_settings(&p.data, settings).unwrap();
            }
            let _indices = crate::testing::Indices::of_profile(&p.id);
            let Some(port) = crate::testing::search_port() else { return };
            p.state.search.open_profile(Arc::clone(&p.data), crate::i18n::Lang::Tr);
            p.state.search.attach_test_node(port);
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let state = p.state.clone();
            let server = serve(p, Config { enabled: true, ..Config::default() }).await;
            let ask = |stream: bool| server.http.post(format!("{}/v1/chat/completions", server.base)).bearer_auth(&secret).json(&json!({ "model": openai::MODEL_ID, "stream": stream, "stream_options": { "include_usage": true }, "messages": [{ "role": "user", "content": "Sen kimsin?" }] })).send();
            let answer = ask(false).await.unwrap();
            let status = answer.status();
            let body: serde_json::Value = answer.json().await.unwrap();
            assert_eq!(status, 200, "{body}");
            assert_eq!(body["choices"][0]["message"]["content"], "Merhaba, ben Deniz.");
            assert_eq!(body["usage"]["total_tokens"], 15);
            let streamed = ask(true).await.unwrap().text().await.unwrap();
            assert!(streamed.contains("Merhaba, ") && streamed.contains("ben Deniz.") && streamed.trim_end().ends_with("data: [DONE]"), "{streamed}");
            assert!(streamed.contains("\"finish_reason\":\"stop\""));
            let send = |body: serde_json::Value| server.http.post(format!("{}/v1/chat/completions", server.base)).bearer_auth(&secret).json(&body).send();
            let png = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, "Bodrum notu".as_bytes());
            let retried = send(json!({ "model": openai::MODEL_ID, "temperature": 0.2, "user": "Ayşe", "tool_choice": "none", "messages": [{ "role": "user", "content": [{ "type": "text", "text": "Şuna bak" }, { "type": "file", "file": { "filename": "not.txt", "file_data": format!("data:text/plain;base64,{png}") } }] }] })).await.unwrap();
            let retried_status = retried.status();
            let retried: serde_json::Value = retried.json().await.unwrap();
            assert!(retried_status == 200 || retried["error"]["code"].is_string(), "{retried}");
            if retried_status == 200 {
                assert_eq!(retried["choices"][0]["message"]["content"], "Merhaba, ben Deniz.", "a model that refuses sampling is asked again without it");
            }
            let again = send(json!({ "model": openai::MODEL_ID, "temperature": 0.2, "messages": [{ "role": "user", "content": "Tekrar" }] })).await.unwrap();
            assert_eq!(again.status(), 200, "{:?}", again.text().await);
            let broken = send(json!({ "model": openai::MODEL_ID, "messages": [{ "role": "user", "content": "BOZUK" }] })).await.unwrap();
            assert_eq!(broken.status(), 502);
            let broken: serde_json::Value = broken.json().await.unwrap();
            assert_eq!(broken["error"]["code"], "model_error", "{broken}");
            let broken_stream = send(json!({ "model": openai::MODEL_ID, "stream": true, "messages": [{ "role": "user", "content": "BOZUK" }] })).await.unwrap().text().await.unwrap();
            assert!(broken_stream.contains("model_error") && broken_stream.trim_end().ends_with("data: [DONE]"), "{broken_stream}");
            let sampled_stream = send(json!({ "model": openai::MODEL_ID, "stream": true, "temperature": 0.5, "messages": [{ "role": "user", "content": "Akış" }] })).await.unwrap().text().await.unwrap();
            assert!(sampled_stream.contains("ben Deniz."), "{sampled_stream}");
            state.chat.gateway.stop().await;
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn mcp_memory_tools_search_the_engram_once_its_index_is_ready() {
            let p = testkit::profile("serve-memory");
            let _indices = crate::testing::Indices::of_profile(&p.id);
            let Some(client) = crate::testing::search_client() else { return };
            {
                let conn = p.data.conn().unwrap();
                let author = crate::agent::Author { source: crate::agent::Source::Chat, session: None, speaker: None };
                crate::agent::store_note(&conn, &author, "Bodrum'da denize girmeyi severim.", 1).unwrap();
            }
            crate::agent::index::sync(&client, &p.data).await.unwrap();
            let Some(port) = crate::testing::search_port() else { return };
            p.state.search.open_profile(Arc::clone(&p.data), crate::i18n::Lang::Tr);
            p.state.search.attach_test_node(port);
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let server = serve(p, Config { enabled: true, openai: false, ..Config::default() }).await;
            let init = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } } });
            let (_, session, _) = rpc(&server, &secret, None, init).await;
            let session = session.as_deref();
            let _ = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
            let (_, _, tools) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).await;
            let list = tools["result"]["tools"].as_array().cloned().unwrap_or_default();
            assert!(list.len() > 1, "memory tools join the persona tool: {tools}");
            for tool in list.iter().filter(|t| t["name"] != mcp::BECOME).take(6) {
                let name = tool["name"].as_str().unwrap();
                let (_, _, called) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": name, "arguments": { "query": "Bodrum", "queries": ["Bodrum"], "q": "Bodrum" } } })).await;
                assert!(called.get("result").is_some() || called.get("error").is_some(), "{name}: {called}");
            }
            let (_, _, resources) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 4, "method": "resources/read", "params": { "uri": mcp::PERSONA_URI } })).await;
            assert!(resources["result"]["contents"].is_array(), "{resources}");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn an_mcp_client_sends_files_reads_the_archive_and_calls_data_tools() {
            use base64::Engine as _;
            let p = testkit::profile("serve-files-mcp");
            let piece = {
                let conn = p.data.conn().unwrap();
                let author = crate::agent::Author { source: crate::agent::Source::Mcp, session: None, speaker: None };
                crate::agent::artifacts::create(&conn, &author, &crate::agent::artifacts::NewArtifact { kind: "document", language: None, title: "Plan", content: "# Plan\nadım" }, None, 1).unwrap()
            };
            let on_disk = p.data.profile_dir.join("gelen.txt");
            std::fs::write(&on_disk, "diskten gelen not").unwrap();
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let server = serve(p, Config { enabled: true, openai: false, ..Config::default() }).await;
            let init = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } } });
            let (_, session, _) = rpc(&server, &secret, None, init).await;
            let session = session.as_deref();
            let _ = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
            let (_, _, tools) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).await;
            let names: Vec<String> = tools["result"]["tools"].as_array().map(|t| t.iter().filter_map(|x| x["name"].as_str().map(str::to_string)).collect()).unwrap_or_default();
            let call = |id: u32, name: &str, arguments: serde_json::Value| json!({ "jsonrpc": "2.0", "id": id, "method": "tools/call", "params": { "name": name, "arguments": arguments } });
            let (_, _, instructions) = rpc(&server, &secret, session, call(3, mcp::INSTRUCTIONS, json!({}))).await;
            assert!(instructions["result"]["content"].is_array(), "{instructions}");
            assert!(names.iter().any(|n| n == crate::tools::documents::FILE_SEND), "{names:?}");
            {
                let send = crate::tools::documents::FILE_SEND;
                for (args, why) in [
                    (json!({}), "Give path"),
                    (json!({ "path": "x", "data": "eA==" }), "not both"),
                    (json!({ "data": "eA==" }), "name is required"),
                    (json!({ "data": "%%%", "name": "a.txt" }), "base64"),
                    (json!({ "path": "/no/such/file.txt" }), "no file"),
                ] {
                    let (_, _, refused) = rpc(&server, &secret, session, call(4, send, args)).await;
                    assert_eq!(refused["result"]["isError"], true, "{refused}");
                    assert!(refused.to_string().contains(why), "{why}: {refused}");
                }
                let data = base64::engine::general_purpose::STANDARD.encode("Bodrum notları");
                let (_, _, kept) = rpc(&server, &secret, session, call(5, send, json!({ "data": format!("data:text/plain;base64,{data}"), "name": "notlar.txt" }))).await;
                assert!(kept.to_string().contains("Kept in their archive"), "{kept}");
                let (_, _, from_disk) = rpc(&server, &secret, session, call(6, send, json!({ "path": on_disk.to_string_lossy() }))).await;
                assert!(from_disk.to_string().contains("gelen.txt"), "{from_disk}");
            }
            for name in names.iter().filter(|n| n.as_str() != mcp::BECOME && n.as_str() != mcp::INSTRUCTIONS && n.as_str() != crate::tools::documents::FILE_SEND).take(8) {
                let (_, _, done) = rpc(&server, &secret, session, call(7, name, json!({}))).await;
                assert!(done.get("result").is_some() || done.get("error").is_some(), "{name}: {done}");
            }
            let (_, _, listed) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 8, "method": "resources/list" })).await;
            let uris: Vec<String> = listed["result"]["resources"].as_array().map(|r| r.iter().filter_map(|x| x["uri"].as_str().map(str::to_string)).collect()).unwrap_or_default();
            let artifact = format!("{}{}", mcp::ARTIFACT_URI, piece.id);
            assert!(uris.contains(&artifact), "{uris:?}");
            assert!(uris.iter().filter(|u| u.starts_with(mcp::ARCHIVE_URI)).count() >= 2, "{uris:?}");
            {
                let (_, _, read) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 9, "method": "resources/read", "params": { "uri": artifact } })).await;
                assert_eq!(read["result"]["contents"][0]["mimeType"], "text/markdown", "{read}");
            }
            for uri in uris.iter().filter(|u| u.starts_with(mcp::ARCHIVE_URI)) {
                let (_, _, read) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 10, "method": "resources/read", "params": { "uri": uri } })).await;
                assert!(read["result"]["contents"].is_array(), "{read}");
            }
            for uri in [format!("{}{}", mcp::DRAWING_URI, "ab".repeat(16)), format!("{}{}", mcp::SONG_URI, "ab".repeat(16)), format!("{}{}", mcp::ARTIFACT_URI, "ab".repeat(16))] {
                let (_, _, missing) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 11, "method": "resources/read", "params": { "uri": uri } })).await;
                assert!(missing.get("error").is_some(), "{missing}");
            }
            let (_, _, wrong) = rpc(&server, &secret, session, json!({ "jsonrpc": "2.0", "id": 12, "method": "prompts/get", "params": { "name": "other" } })).await;
            assert!(wrong.get("error").is_some(), "{wrong}");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn drawings_and_written_pieces_are_served_by_signed_link_or_key_and_never_otherwise() {
            let p = testkit::profile("serve-file-route");
            let drawing_id = "d0".repeat(16);
            let (piece, slides) = {
                let conn = p.data.conn().unwrap();
                let author = crate::agent::Author { source: crate::agent::Source::Api, session: None, speaker: None };
                let piece = crate::agent::artifacts::create(&conn, &author, &crate::agent::artifacts::NewArtifact { kind: "sheet", language: None, title: "Çalışma Bütçesi", content: "ad,tutar\nkira,10\n" }, None, 1).unwrap();
                let slides = crate::agent::artifacts::create(&conn, &author, &crate::agent::artifacts::NewArtifact { kind: "slides", language: None, title: "Sunum", content: "# Bir\n\n---\n\n# İki\n" }, None, 1).unwrap();
                std::fs::create_dir_all(crate::agent::drawings::dir(&p.data)).unwrap();
                std::fs::write(crate::agent::drawings::dir(&p.data).join("d.png"), b"\x89PNG fake").unwrap();
                crate::agent::drawings::insert(&conn, &crate::agent::drawings::NewDrawing { id: &drawing_id, session: None, speaker: None, source: "api", reason: "request", title: "Deniz", prompt: "deniz", depicts: None, seed: 1, model: "m", revision: "r", width: 1, height: 1, steps: 1, file_name: "d.png", byte_size: 10, message_id: None }, 1).unwrap();
                (piece, slides)
            };
            let text = files::appended(&p.data, &axum::http::HeaderMap::new(), 7911, std::slice::from_ref(&drawing_id), &[piece.id.clone(), slides.id.clone()]);
            let links: Vec<String> = text.split("http://127.0.0.1:7911").skip(1).map(|rest| rest.split(')').next().unwrap().to_string()).collect();
            assert_eq!(links.len(), 5, "{text}");
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let server = serve(p, Config { enabled: true, ..Config::default() }).await;
            for link in &links {
                let got = server.http.get(format!("{}{link}", server.base)).send().await.unwrap();
                assert_eq!(got.status(), 200, "{link}");
                let disposition = got.headers().get("content-disposition").map(|v| v.to_str().unwrap().to_string());
                let bytes = got.bytes().await.unwrap();
                assert!(!bytes.is_empty(), "{link}");
                if link.contains(".csv") {
                    assert!(disposition.unwrap().contains("filename=\"Calisma Butcesi.csv\""), "a Turkish name gets an ASCII fallback");
                }
                let forged = link.replace("sig=", "sig=0");
                assert_eq!(server.http.get(format!("{}{forged}", server.base)).send().await.unwrap().status(), 404, "{forged}");
            }
            let keyed = server.http.get(format!("{}/v1/files/{drawing_id}.png", server.base)).bearer_auth(&secret).send().await.unwrap();
            assert_eq!(keyed.status(), 200, "a key sees what it may see");
            assert_eq!(keyed.bytes().await.unwrap().as_ref(), b"\x89PNG fake");
            let piece_by_key = server.http.get(format!("{}/v1/files/{}.xlsx", server.base, piece.id)).bearer_auth(&secret).send().await.unwrap();
            assert_eq!(piece_by_key.status(), 200);
            let wrong_format = server.http.get(format!("{}/v1/files/{}.exe", server.base, piece.id)).bearer_auth(&secret).send().await.unwrap();
            assert_ne!(wrong_format.status(), 200);
            assert_eq!(server.http.get(format!("{}/v1/files/{}.mp3", server.base, "e0".repeat(16))).bearer_auth(&secret).send().await.unwrap().status(), 404);
            assert_eq!(server.http.get(format!("{}/v1/files/{drawing_id}.png", server.base)).send().await.unwrap().status(), 401);
        }

        const BOUNDARY: &str = "blackshard-test-boundary";

        fn form(file: Option<(&str, &str, &[u8])>, fields: &[(&str, &str)]) -> Vec<u8> {
            let mut body = Vec::new();
            for (name, value) in fields {
                body.extend_from_slice(format!("--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").as_bytes());
            }
            if let Some((name, mime, bytes)) = file {
                body.extend_from_slice(format!("--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{name}\"\r\nContent-Type: {mime}\r\n\r\n").as_bytes());
                body.extend_from_slice(bytes);
                body.extend_from_slice(b"\r\n");
            }
            body.extend_from_slice(format!("--{BOUNDARY}--\r\n").as_bytes());
            body
        }

        fn wav(samples: &[f32]) -> Vec<u8> {
            let dir = crate::testdir::TempDir::new("transcription-clip");
            let path = dir.join("clip.wav");
            crate::audio::write_wav(&path, samples).unwrap();
            std::fs::read(path).unwrap()
        }

        async fn transcribe(server: &Served, bearer: Option<&str>, body: Vec<u8>) -> (u16, Value) {
            let mut request = server.http.post(format!("{}/v1/audio/transcriptions", server.base)).header("content-type", format!("multipart/form-data; boundary={BOUNDARY}")).body(body);
            if let Some(b) = bearer {
                request = request.bearer_auth(b);
            }
            let response = request.send().await.unwrap();
            let status = response.status().as_u16();
            (status, response.json().await.unwrap())
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_transcription_wants_a_key_and_refuses_audio_it_cannot_take() {
            let p = testkit::profile("serve-transcribe-refuse");
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let limited = key(&p, KeyLimits { rate_limit: Some(1), expires_at: None });
            let server = serve(p, Config { enabled: true, ..Config::default() }).await;
            let clip = wav(&crate::media_harness::tone(1_000, 0.3));

            let (status, body) = transcribe(&server, None, form(Some(("clip.wav", "audio/wav", &clip)), &[])).await;
            assert_eq!((status, body["error"]["code"].as_str()), (401, Some("invalid_api_key")));
            let (status, _) = transcribe(&server, Some("bsk_wrong"), form(Some(("clip.wav", "audio/wav", &clip)), &[])).await;
            assert_eq!(status, 401);

            let (status, body) = transcribe(&server, Some(&secret), form(Some(("clip.wav", "audio/wav", &clip)), &[("model", "whisper-1"), ("language", "tr")])).await;
            assert_eq!(status, 503, "{body}");
            assert_eq!(body["error"]["code"], "speech_model_missing");
            assert_eq!(body["error"]["type"], "server_error");
            assert_eq!(body["error"]["message"], crate::t!("core.serve.speech_model_missing"));

            let not_form = server.http.post(format!("{}/v1/audio/transcriptions", server.base)).bearer_auth(&secret).json(&json!({ "file": "x" })).send().await.unwrap();
            assert_eq!(not_form.status(), 400);
            let body: Value = not_form.json().await.unwrap();
            assert_eq!(body["error"]["code"], "invalid_audio");
            for (case, body) in [("no file part", form(None, &[("language", "tr")])), ("an empty file", form(Some(("clip.webm", "audio/webm", b"")), &[])), ("noise", form(Some(("clip.webm", "audio/webm;codecs=opus", b"not audio at all")), &[]))] {
                let (status, body) = transcribe(&server, Some(&secret), body).await;
                assert_eq!((status, body["error"]["code"].as_str()), (400, Some("invalid_audio")), "{case}: {body}");
            }
            let (status, body) = transcribe(&server, Some(&secret), form(Some(("clip.wav", "audio/wav", &clip)), &[("language", "klingon")])).await;
            assert_eq!((status, body["error"]["code"].as_str()), (400, Some("invalid_parameter")));

            let huge = vec![0u8; transcriptions::MAX_BYTES + 1];
            let (status, body) = transcribe(&server, Some(&secret), form(Some(("clip.wav", "audio/wav", &huge)), &[])).await;
            assert_eq!(status, 413, "{body}");
            assert_eq!(body["error"]["code"], "audio_too_large");
            assert_eq!(body["error"]["message"], crate::t!("core.serve.audio_too_large"));

            let (first, _) = transcribe(&server, Some(&limited), form(None, &[])).await;
            assert_eq!(first, 400);
            let response = server.http.post(format!("{}/v1/audio/transcriptions", server.base)).bearer_auth(&limited).header("content-type", format!("multipart/form-data; boundary={BOUNDARY}")).body(form(None, &[])).send().await.unwrap();
            assert_eq!(response.status(), 429, "a transcription counts against the key's request limit");
            assert!(response.headers().get("retry-after").is_some());
            let body: Value = response.json().await.unwrap();
            assert_eq!(body["error"]["code"], "rate_limit_exceeded");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_transcription_answers_the_filtered_text_in_the_language_asked_or_the_profiles() {
            let p = testkit::profile("serve-transcribe-heard");
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let models = p.state.models_dir.clone();
            transcriptions::test_heard::set(&models, &["  Merhaba, ben Deniz. ", "merhaba ben deniz", "Altyazı M.K.", "", "Thanks for watching!", "Bugün denize gittik."]);
            let server = serve(p, Config { enabled: true, ..Config::default() }).await;
            let clip = wav(&crate::media_harness::tone(1_000, 0.3));

            let (status, body) = transcribe(&server, Some(&secret), form(Some(("blob", "audio/wav", &clip)), &[("model", "whisper-1"), ("response_format", "json")])).await;
            assert_eq!(status, 200, "{body}");
            assert_eq!(body, json!({ "text": "Merhaba, ben Deniz. Bugün denize gittik." }));
            let (status, _) = transcribe(&server, Some(&secret), form(Some(("clip.wav", "audio/wav", &clip)), &[("language", "en-US")])).await;
            assert_eq!(status, 200);
            assert_eq!(transcriptions::test_heard::languages(&models), ["tr", "en"], "without a language the profile's own is heard");

            let quiet = wav(&vec![0.0; 16_000]);
            let (status, body) = transcribe(&server, Some(&secret), form(Some(("clip.wav", "audio/wav", &quiet)), &[])).await;
            assert_eq!((status, body), (200, json!({ "text": "" })), "silence is an empty transcript");
            let short = wav(&crate::media_harness::tone(100, 0.3));
            let (status, body) = transcribe(&server, Some(&secret), form(Some(("clip.wav", "audio/wav", &short)), &[])).await;
            assert_eq!((status, body), (200, json!({ "text": "" })), "a clip too short to hold a word is an empty transcript");
        }

        async fn speak(server: &Served, bearer: Option<&str>, body: Value) -> reqwest::Response {
            let mut request = server.http.post(format!("{}/v1/audio/speech", server.base)).json(&body);
            if let Some(b) = bearer {
                request = request.bearer_auth(b);
            }
            request.send().await.unwrap()
        }

        async fn voice(server: &Served, bearer: &str) -> Value {
            server.http.get(format!("{}/v1/audio/voice", server.base)).bearer_auth(bearer).send().await.unwrap().json().await.unwrap()
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn speech_wants_a_key_and_says_when_the_voice_model_or_the_clone_is_missing() {
            let p = testkit::profile("serve-speech-refuse");
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let limited = key(&p, KeyLimits { rate_limit: Some(1), expires_at: None });
            let models = p.state.models_dir.clone();
            let data = Arc::clone(&p.data);
            let server = serve(p, Config { enabled: true, ..Config::default() }).await;

            assert_eq!(speak(&server, None, json!({ "input": "Merhaba" })).await.status(), 401);
            assert_eq!(server.http.get(format!("{}/v1/audio/voice", server.base)).send().await.unwrap().status(), 401);
            assert_eq!(voice(&server, &secret).await, json!({ "ready": false, "code": "voice_model_missing" }));
            let response = speak(&server, Some(&secret), json!({ "input": "Merhaba" })).await;
            assert_eq!(response.status(), 503);
            let body: Value = response.json().await.unwrap();
            assert_eq!(body["error"]["code"], "voice_model_missing");
            assert_eq!(body["error"]["message"], crate::t!("core.serve.voice_model_missing"));
            for (case, sent, code) in [("empty", json!({ "input": " ** " }), "invalid_input"), ("no input", json!({ "text": "x" }), "invalid_input"), ("mp3", json!({ "input": "x", "response_format": "mp3" }), "invalid_parameter")] {
                let response = speak(&server, Some(&secret), sent).await;
                assert_eq!(response.status(), 400, "{case}");
                let body: Value = response.json().await.unwrap();
                assert_eq!(body["error"]["code"], code, "{case}");
            }
            assert_eq!(speak(&server, Some(&limited), json!({})).await.status(), 400);
            assert_eq!(speak(&server, Some(&limited), json!({ "input": "Merhaba" })).await.status(), 429, "speech counts against the key's request limit");
            assert_eq!(voice(&server, &limited).await, json!({ "ready": false, "code": "voice_model_missing" }), "asking whether there is a voice is free");

            let resources = crate::testdir::TempDir::new("serve-speech-res");
            let _seams = crate::seams::test::install(crate::seams::test::Seams { resources: Some(resources.path().to_path_buf()), ..Default::default() });
            crate::commands::voice::voice_for_test(&models, resources.path(), &data);
            data.conn().unwrap().execute("DELETE FROM voice_clone", []).unwrap();
            assert_eq!(voice(&server, &secret).await, json!({ "ready": false, "code": "no_voice_clone" }));
            let response = speak(&server, Some(&secret), json!({ "input": "Merhaba" })).await;
            assert_eq!(response.status(), 409);
            let body: Value = response.json().await.unwrap();
            assert_eq!(body["error"]["code"], "no_voice_clone");
            drop(data);
            drop(server);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn speech_reads_the_text_in_the_clones_own_voice_as_wav() {
            let p = testkit::profile("serve-speech-voice");
            let secret = key(&p, KeyLimits { rate_limit: None, expires_at: None });
            let resources = crate::testdir::TempDir::new("serve-speech-res");
            let _seams = crate::seams::test::install(crate::seams::test::Seams { resources: Some(resources.path().to_path_buf()), ..Default::default() });
            crate::commands::voice::voice_for_test(&p.state.models_dir, resources.path(), &p.data);
            let serve_dir = p.data.voice_dir.join("serve");
            let server = serve(p, Config { enabled: true, ..Config::default() }).await;
            assert_eq!(voice(&server, &secret).await, json!({ "ready": true, "code": null }));
            let response = speak(&server, Some(&secret), json!({ "model": "tts-1", "voice": "alloy", "input": "## Merhaba\n\nBugün **denize** gittik, `kod` yok.", "response_format": "wav" })).await;
            assert_eq!(response.status(), 200);
            assert_eq!(response.headers().get("content-type").unwrap(), "audio/wav");
            let told: i64 = response.headers().get("x-audio-duration-ms").unwrap().to_str().unwrap().parse().unwrap();
            let wav = response.bytes().await.unwrap();
            assert_eq!(&wav[..4], b"RIFF");
            let dir = crate::testdir::TempDir::new("serve-speech-out");
            std::fs::write(dir.join("said.wav"), &wav).unwrap();
            let (samples, rate) = crate::audio::read_wav_any(&dir.join("said.wav")).unwrap();
            assert!(told > 0 && (samples.len() as i64 * 1000 / rate as i64 - told).abs() <= 1, "{told} ms told for {} samples", samples.len());
            assert!(std::fs::read_dir(&serve_dir).map(|d| d.count()).unwrap_or(0) == 0, "nothing is kept");
            server._profile.state.voice_engine.shutdown();
        }
    }
}
