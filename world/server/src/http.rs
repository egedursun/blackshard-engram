use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::WebSocketUpgrade;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Request, State};
use axum::http::header::{AUTHORIZATION, COOKIE, ORIGIN, SET_COOKIE, WWW_AUTHENTICATE};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::{from_fn_with_state, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use serde_json::json;

use crate::app::{App, Session};
use crate::blackshard::{self, Check};
use crate::conversations;
use crate::hooks::{ConnectionId, Mcp};
use crate::protocol::{ConnectionChoice, ErrorAnswer, LoginAnswer, LoginRequest, PersonSettings, SettingsPatch};
use crate::rules::{COOKIE as COOKIE_NAME, MCP_PATH};
use crate::store;
use crate::text::{text, Code};

pub fn refuse(status: StatusCode, code: Code) -> Response {
    (status, Json(ErrorAnswer { error: text(code) })).into_response()
}

fn status_of(code: Code) -> StatusCode {
    match code {
        Code::BadRequest | Code::TooManyFiles => StatusCode::BAD_REQUEST,
        Code::FilesTooLarge | Code::RequestTooLarge => StatusCode::PAYLOAD_TOO_LARGE,
        Code::UnknownConversation | Code::UnknownMessage | Code::UnknownFile => StatusCode::NOT_FOUND,
        Code::InvalidKey | Code::KeyInvalidated | Code::NotSignedIn | Code::McpUnauthorized => StatusCode::UNAUTHORIZED,
        Code::RateLimited => StatusCode::TOO_MANY_REQUESTS,
        Code::UnknownConnection | Code::UnknownTool => StatusCode::NOT_FOUND,
        Code::Unreachable => StatusCode::SERVICE_UNAVAILABLE,
        Code::OriginRefused => StatusCode::FORBIDDEN,
        Code::AppChatsTaken => StatusCode::CONFLICT,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

pub fn failure(code: Code) -> Response {
    refuse(status_of(code), code)
}

pub fn cookie_of(headers: &HeaderMap) -> Option<String> {
    headers
        .get_all(COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .find_map(|pair| {
            let (name, value) = pair.trim().split_once('=')?;
            (name == COOKIE_NAME).then(|| value.to_string())
        })
}

pub fn signed_in(app: &App, headers: &HeaderMap) -> Result<(String, Session), Response> {
    let token = cookie_of(headers).ok_or_else(|| failure(Code::NotSignedIn))?;
    match app.session(&token) {
        Some(session) => Ok((token, session)),
        None => Err((
            StatusCode::UNAUTHORIZED,
            [(SET_COOKIE, format!("{COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"))],
            Json(ErrorAnswer {
                error: text(Code::NotSignedIn),
            }),
        )
            .into_response()),
    }
}

async fn origin_gate(State(app): State<Arc<App>>, request: Request, next: Next) -> Response {
    let origin = request.headers().get(ORIGIN).and_then(|v| v.to_str().ok());
    if !app.origin_allowed(origin) {
        return failure(Code::OriginRefused);
    }
    next.run(request).await
}

async fn mcp_gate(State(app): State<Arc<App>>, mut request: Request, next: Next) -> Response {
    let token = request
        .headers()
        .get(AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim);
    match token.and_then(|t| app.connection_for_token(t)) {
        Some(id) => {
            request.extensions_mut().insert(ConnectionId(id));
            next.run(request).await
        }
        None => (
            StatusCode::UNAUTHORIZED,
            [(WWW_AUTHENTICATE, "Bearer")],
            Json(ErrorAnswer {
                error: text(Code::McpUnauthorized),
            }),
        )
            .into_response(),
    }
}

async fn login(
    State(app): State<Arc<App>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    body: Result<Json<LoginRequest>, axum::extract::rejection::JsonRejection>,
) -> Response {
    if app.limited(peer.ip()) {
        return failure(Code::RateLimited);
    }
    let Ok(Json(asked)) = body else { return failure(Code::BadRequest) };
    let Some(link) = app.link(asked.connection_id) else {
        return failure(Code::UnknownConnection);
    };
    let key = asked.api_key.trim();
    if key.is_empty() {
        app.failed(peer.ip());
        return failure(Code::InvalidKey);
    }
    match blackshard::check_key(&app.http, &link.base_url, key, Duration::from_millis(app.rules.login_check_ms)).await {
        Check::Valid => {}
        Check::Invalid => {
            app.failed(peer.ip());
            return failure(Code::InvalidKey);
        }
        Check::Unreachable => return failure(Code::Unreachable),
    }
    let session = match app.sign_in(link.id, key) {
        Ok(session) => session,
        Err(code) => return failure(code),
    };
    let answer = LoginAnswer {
        world_id: session.world_id,
        connection_id: session.connection_id,
    };
    let world = session.world_id;
    let token = app.new_session(session);
    app.emit_state(world);
    app.pump(world);
    (
        StatusCode::OK,
        [(SET_COOKIE, format!("{COOKIE_NAME}={token}; HttpOnly; SameSite=Strict; Path=/"))],
        Json(answer),
    )
        .into_response()
}

async fn connections(State(app): State<Arc<App>>) -> Response {
    let all: Vec<ConnectionChoice> = app
        .links()
        .into_iter()
        .map(|l| ConnectionChoice {
            connection_id: l.id,
            name: l.name,
        })
        .collect();
    Json(all).into_response()
}

async fn settings(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let (_, session) = match signed_in(&app, &headers) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    let world = store::world(&app.db(), session.world_id);
    let body = app.settings_of(session.world_id);
    match world {
        Ok(Some(world)) => Json(PersonSettings {
            show_app_chats: world.show_app_chats,
            walk_mode: body.walk_mode,
            walk_speed: body.speed_mms as f64 / 1000.0,
            copies: body.copies,
        })
        .into_response(),
        _ => failure(Code::Storage),
    }
}

async fn change_settings(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    body: Result<Json<SettingsPatch>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let (_, session) = match signed_in(&app, &headers) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    let Ok(Json(patch)) = body else { return failure(Code::BadRequest) };
    let mut body = app.settings_of(session.world_id);
    if let Some(mode) = patch.walk_mode {
        body.walk_mode = mode;
    }
    if let Some(speed) = patch.walk_speed {
        let mms = (speed * 1000.0).round();
        if !speed.is_finite() || mms < app.rules.walk_speed_min_mms as f64 || mms > app.rules.walk_speed_max_mms as f64 {
            return failure(Code::BadRequest);
        }
        body.speed_mms = mms as u64;
    }
    if let Some(copies) = patch.copies {
        if !(app.rules.copies_min..=app.rules.copies_max).contains(&copies) {
            return failure(Code::BadRequest);
        }
        body.copies = copies;
    }
    if let Some(on) = patch.show_app_chats {
        if let Err(code) = app.show_app_chats(session.world_id, on) {
            return failure(code);
        }
    }
    if store::save_body_settings(&app.db(), session.world_id, &body).is_err() {
        return failure(Code::Storage);
    }
    app.body_settings(session.world_id, body);
    settings(State(app), headers).await
}

async fn screen(State(app): State<Arc<App>>, headers: HeaderMap, upgrade: WebSocketUpgrade) -> Response {
    let (token, _) = match signed_in(&app, &headers) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    upgrade.on_upgrade(move |socket| crate::screen::run(app, token, socket))
}

async fn health(State(app): State<Arc<App>>) -> Response {
    let database = app.db().query_row("SELECT 1", [], |r| r.get::<_, i64>(0)).is_ok();
    let links: Vec<serde_json::Value> = app
        .links()
        .into_iter()
        .map(|l| json!({ "connection_id": l.id, "name": l.name, "api": l.alive, "hooks": App::hook_state(&l) }))
        .collect();
    let status = if database { StatusCode::OK } else { StatusCode::SERVICE_UNAVAILABLE };
    (
        status,
        Json(json!({ "database": database, "hook_protocol": app.rules.hook_protocol, "connections": links })),
    )
        .into_response()
}

pub fn router(app: Arc<App>) -> Router {
    let mcp = Mcp { app: Arc::clone(&app) };
    let config = StreamableHttpServerConfig::default()
        .with_sse_keep_alive(Some(Duration::from_millis(app.rules.mcp_keep_alive_ms)))
        .with_max_request_body_bytes(app.rules.mcp_body_bytes)
        .enforce_origin_validation();
    let service = StreamableHttpService::new(move || Ok(mcp.clone()), Arc::new(LocalSessionManager::default()), config);
    let hooks = Router::new()
        .route_service(MCP_PATH, service)
        .route_layer(from_fn_with_state(Arc::clone(&app), mcp_gate));
    let screens = Router::new()
        .route("/api/login", post(login))
        .route("/api/connections", get(connections))
        .route("/api/settings", get(settings).patch(change_settings))
        .route("/ws", get(screen))
        .route("/api/conversations", get(conversations::list).post(conversations::create))
        .route("/api/conversations/{id}", patch(conversations::rename).delete(conversations::remove))
        .route("/api/conversations/{id}/messages", get(conversations::page))
        .route("/api/messages/{id}/retry", post(conversations::retry))
        .route("/api/files/{id}", get(conversations::file))
        .route_layer(from_fn_with_state(Arc::clone(&app), origin_gate))
        .layer(DefaultBodyLimit::max(app.rules.api_body_bytes))
        .with_state(Arc::clone(&app));
    let uploads = Router::new()
        .route("/api/attachments", post(conversations::upload))
        .route_layer(from_fn_with_state(Arc::clone(&app), origin_gate))
        .layer(DefaultBodyLimit::max(app.rules.attachments_total_bytes))
        .with_state(Arc::clone(&app));
    let health = Router::new().route("/health", get(health)).with_state(Arc::clone(&app));
    hooks.merge(screens).merge(uploads).merge(health)
}

pub async fn serve(app: Arc<App>, listener: tokio::net::TcpListener) -> std::io::Result<SocketAddr> {
    let addr = listener.local_addr()?;
    app.set_origins(addr.port());
    app.start_watching();
    crate::liveness::maintain(Arc::clone(&app));
    crate::liveness::sweep(Arc::clone(&app));
    let router = router(app);
    tokio::spawn(async move {
        let _ = axum::serve(listener, router.into_make_service_with_connect_info::<SocketAddr>()).await;
    });
    Ok(addr)
}
