use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::WebSocketUpgrade;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State};
use axum::http::header::{
    AUTHORIZATION, CACHE_CONTROL, CONTENT_SECURITY_POLICY, CONTENT_TYPE, COOKIE, HOST, ORIGIN, REFERER, SET_COOKIE, X_CONTENT_TYPE_OPTIONS,
};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::{from_fn_with_state, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post, put};
use axum::{Json, Router};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use serde_json::json;

use crate::app::{App, Session};
use crate::blackshard::{self, Check};
use crate::conversations;
use crate::hooks::{ConnectionId, Mcp};
use crate::protocol::{ActivityQuery, ConnectionChoice, Deleted, ErrorAnswer, LoginAnswer, LoginRequest, PersonSettings, SettingsPatch};
use crate::rules::{ADMIN_HEADER, COOKIE as COOKIE_NAME, ENGRAM_ROUTE, MCP_PATH, PHOTO_CACHE_SECONDS, SAME_ORIGIN, SEC_FETCH_SITE};
use crate::store;
use crate::text::{text, Code};
use crate::vault::{digest, same};

pub fn refuse(status: StatusCode, code: Code) -> Response {
    (status, Json(ErrorAnswer { error: text(code) })).into_response()
}

fn status_of(code: Code) -> StatusCode {
    match code {
        Code::BadRequest | Code::TooManyFiles => StatusCode::BAD_REQUEST,
        Code::FilesTooLarge | Code::RequestTooLarge | Code::MessageTooLong => StatusCode::PAYLOAD_TOO_LARGE,
        Code::UnknownConversation | Code::UnknownMessage | Code::UnknownFile | Code::QuestionGone => StatusCode::NOT_FOUND,
        Code::AnswerRefused => StatusCode::BAD_REQUEST,
        Code::InvalidKey
        | Code::KeyInvalidated
        | Code::KeyExpired
        | Code::KeyOtherProfile
        | Code::NotSignedIn
        | Code::SessionExpired
        | Code::SessionRestarted
        | Code::McpUnauthorized => StatusCode::UNAUTHORIZED,
        Code::RateLimited | Code::KeyRateLimited => StatusCode::TOO_MANY_REQUESTS,
        Code::UnknownConnection | Code::UnknownTool | Code::ActivityNotFound => StatusCode::NOT_FOUND,
        Code::ActivityBadInput | Code::ChatHistoryBadInput | Code::WakeSettingsBadInput => StatusCode::BAD_REQUEST,
        Code::Unreachable | Code::BlackshardLocked | Code::ApiOff | Code::SpeechModelMissing | Code::TranscribeUnsupported => StatusCode::SERVICE_UNAVAILABLE,
        Code::NotBlackshard => StatusCode::BAD_GATEWAY,
        Code::AudioTooLong => StatusCode::PAYLOAD_TOO_LARGE,
        Code::TranscribeFailed | Code::SpeechFailed => StatusCode::BAD_GATEWAY,
        Code::VoiceModelMissing | Code::SpeechUnsupported => StatusCode::SERVICE_UNAVAILABLE,
        Code::NoVoiceClone => StatusCode::CONFLICT,
        Code::NoSpokenText => StatusCode::BAD_REQUEST,
        Code::OriginRefused => StatusCode::FORBIDDEN,
        Code::AppChatsTaken | Code::CollectiveRefused | Code::CollectiveBusy | Code::ControlRefused | Code::RewindAnswering | Code::ApprovalsUnsupported => {
            StatusCode::CONFLICT
        }
        Code::CollectiveOwnerOnly => StatusCode::FORBIDDEN,
        Code::EngramChatGone => StatusCode::NOT_FOUND,
        Code::EngramSpeaker => StatusCode::CONFLICT,
        Code::NotThisWorlds => StatusCode::NOT_FOUND,
        Code::WorldClosedNoKey => StatusCode::CONFLICT,
        Code::GameNone | Code::GameOfferGone => StatusCode::NOT_FOUND,
        Code::GameGoing | Code::GameNotYourTurn | Code::GamePaused | Code::GameNeedPause | Code::GameDraw => StatusCode::CONFLICT,
        Code::GameIllegal => StatusCode::BAD_REQUEST,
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

pub fn session_cookie(app: &App, token: Option<&str>) -> String {
    let secure = if app.tls() { "; Secure" } else { "" };
    match token {
        Some(token) => format!("{COOKIE_NAME}={token}; HttpOnly; SameSite=Strict; Path=/{secure}"),
        None => format!("{COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0{secure}"),
    }
}

pub fn signed_in(app: &App, headers: &HeaderMap) -> Result<(String, Session), Response> {
    let token = cookie_of(headers).ok_or_else(|| failure(Code::NotSignedIn))?;
    match app.session(&token) {
        Some(session) => Ok((token, session)),
        None => Err((
            StatusCode::UNAUTHORIZED,
            [(SET_COOKIE, session_cookie(app, None))],
            Json(ErrorAnswer {
                error: text(app.lost_reason(&token).unwrap_or(Code::NotSignedIn)),
            }),
        )
            .into_response()),
    }
}

async fn origin_gate(State(app): State<Arc<App>>, request: Request, next: Next) -> Response {
    let origin = request.headers().get(ORIGIN).and_then(|v| v.to_str().ok());
    let host = request.headers().get(axum::http::header::HOST).and_then(|v| v.to_str().ok());
    if !app.origin_fits(origin, host) || !app.host_fits(host) {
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
            app.mcp_seen(id);
            request.extensions_mut().insert(ConnectionId(id));
            next.run(request).await
        }
        None => {
            app.setup.refused(token);
            app.note("mcp_refused", &[]);
            failure(Code::McpUnauthorized)
        }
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
    let Some(link) = app.link(asked.connection_id).or_else(|| {
        app.reload_links();
        app.link(asked.connection_id)
    }) else {
        return failure(Code::UnknownConnection);
    };
    let key = asked.api_key.trim();
    if key.chars().count() > crate::rules::API_KEY_CHARS_MAX {
        return failure(Code::BadRequest);
    }
    if key.is_empty() {
        app.failed(peer.ip());
        return failure(Code::InvalidKey);
    }
    match blackshard::check_key(&app.http, &link.base_url, key, Duration::from_millis(app.rules.login_check_ms)).await {
        Check::Valid => {}
        Check::Invalid => {
            app.failed(peer.ip());
            return failure(app.refused_code(link.id, &digest(key)).await);
        }
        Check::Expired => return failure(Code::KeyExpired),
        Check::Limited(_) => return failure(Code::KeyRateLimited),
        Check::SignedOut => return failure(Code::BlackshardLocked),
        Check::ApiOff => return failure(Code::ApiOff),
        Check::Foreign => return failure(Code::NotBlackshard),
        Check::Unreachable => return failure(Code::Unreachable),
    }
    let session = match app.sign_in(link.id, key) {
        Ok(session) => session,
        Err(code) => return failure(code),
    };
    if let Some(zone) = asked.time_zone.as_deref().and_then(crate::continuity::parse_zone) {
        app.kept("time_zone", crate::continuity::save_time_zone(&app.db(), session.world_id, zone));
        app.emit_calendar(session.world_id);
    }
    let answer = LoginAnswer {
        world_id: session.world_id,
        connection_id: session.connection_id,
    };
    let world = session.world_id;
    let token = app.new_session(session);
    app.emit_state(world);
    app.pump(world);
    let reader = Arc::clone(&app);
    let (connection, secret) = (link.id, key.to_string());
    crate::app::spawn_off(async move { reader.refresh_profile(connection, &secret).await });
    (StatusCode::OK, [(SET_COOKIE, session_cookie(&app, Some(&token)))], Json(answer)).into_response()
}

async fn logout(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    if let Some(world) = cookie_of(&headers).and_then(|token| app.end_session(&token)) {
        app.emit_state(world);
    }
    (StatusCode::NO_CONTENT, [(SET_COOKIE, session_cookie(&app, None))]).into_response()
}

async fn session_state(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    match cookie_of(&headers) {
        Some(token) if app.session(&token).is_some() => Json(json!({ "signed_in": true })).into_response(),
        Some(token) => match app.lost_reason(&token) {
            Some(code) => (
                [(SET_COOKIE, session_cookie(&app, None))],
                Json(json!({ "signed_in": false, "reason": text(code) })),
            )
                .into_response(),
            None => ([(SET_COOKIE, session_cookie(&app, None))], Json(json!({ "signed_in": false }))).into_response(),
        },
        None => Json(json!({ "signed_in": false })).into_response(),
    }
}

async fn connections(State(app): State<Arc<App>>, ConnectInfo(peer): ConnectInfo<SocketAddr>, headers: HeaderMap) -> Response {
    app.reload_links();
    let local = crate::setup::is_local(&peer);
    let trusted = is_admin(&app, &headers) || from_screen(&app, &headers);
    let session = signed_in(&app, &headers).ok().map(|(_, session)| session);
    let all: Vec<ConnectionChoice> = app
        .links()
        .into_iter()
        .map(|l| ConnectionChoice {
            connection_id: l.id,
            engram: app.engram_view(l.id).filter(|_| local).map(|mut engram| {
                if !may_see_photo(local, trusted, session.as_ref(), l.id) {
                    engram.photo = None;
                }
                engram
            }),
            name: l.name,
        })
        .collect();
    Json(all).into_response()
}

pub fn is_admin(app: &App, headers: &HeaderMap) -> bool {
    let presented = headers.get(ADMIN_HEADER).and_then(|v| v.to_str().ok()).map(str::trim).unwrap_or("");
    !presented.is_empty() && same(&digest(presented), app.admin_hash())
}

pub fn origin_of(url: &str) -> Option<&str> {
    let (scheme, rest) = url.split_once("://")?;
    let end = rest.find('/').map_or(url.len(), |at| scheme.len() + 3 + at);
    (!scheme.is_empty() && end > scheme.len() + 3).then(|| &url[..end])
}

pub fn from_screen(app: &App, headers: &HeaderMap) -> bool {
    let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok());
    let host = header(HOST.as_str());
    if let Some(origin) = header(ORIGIN.as_str()) {
        return app.origin_fits(Some(origin), host);
    }
    if header(SEC_FETCH_SITE).is_some_and(|site| site == SAME_ORIGIN) {
        return true;
    }
    header(REFERER.as_str())
        .and_then(origin_of)
        .is_some_and(|origin| app.origin_fits(Some(origin), host))
}

pub fn may_see_photo(local: bool, trusted: bool, session: Option<&Session>, connection_id: i64) -> bool {
    session.is_some_and(|s| s.connection_id == connection_id) || (local && trusted)
}

async fn engram_photo(State(app): State<Arc<App>>, ConnectInfo(peer): ConnectInfo<SocketAddr>, headers: HeaderMap, Path(id): Path<i64>) -> Response {
    let session = signed_in(&app, &headers).ok().map(|(_, session)| session);
    let trusted = is_admin(&app, &headers) || from_screen(&app, &headers);
    if !may_see_photo(crate::setup::is_local(&peer), trusted, session.as_ref(), id) {
        return failure(Code::NotSignedIn);
    }
    let Some(photo) = app.photo(id) else { return failure(Code::UnknownFile) };
    (
        StatusCode::OK,
        [
            (CONTENT_TYPE, photo.mime.to_string()),
            (X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
            (CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox".to_string()),
            (CACHE_CONTROL, format!("private, max-age={PHOTO_CACHE_SECONDS}")),
        ],
        photo.bytes,
    )
        .into_response()
}

async fn settings(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let (_, session) = match signed_in(&app, &headers) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    let world = store::world(&app.db(), session.world_id);
    let body = app.settings_of(session.world_id);
    let (needs, needs_open, life, life_limits) = app.person_life(session.world_id);
    let continuity = crate::continuity::load(&app.db(), session.world_id, &app.rules).unwrap_or_else(|_| crate::continuity::Continuity::defaults(&app.rules));
    let gender = app.profile_of_world(session.world_id).map(|p| p.gender).unwrap_or_default();
    let looks = app.looks_of(session.world_id);
    let time_zone = crate::continuity::time_zone(&app.db(), session.world_id)
        .ok()
        .flatten()
        .map(|z| z.name().to_string());
    let database_bytes = crate::db::size(&app.db(), &app.data_dir);
    match world {
        Ok(Some(world)) => Json(PersonSettings {
            show_app_chats: world.show_app_chats,
            walk_mode: body.walk_mode,
            walk_speed: body.speed_mms as f64 / 1000.0,
            copies: body.copies,
            needs,
            needs_open,
            forced_below: life.forced_below,
            leisure: life.leisure,
            leisure_gap_min: life.gap_min_ms / 60_000,
            leisure_gap_max: life.gap_max_ms / 60_000,
            life_limits,
            wake: continuity.wake,
            summary_every: continuity.summary_every,
            context_tokens: continuity.context_tokens,
            continuity_limits: crate::continuity::limits(&app.rules),
            gender,
            body: app.chosen_body(session.world_id),
            shown_body: app.shown_body(session.world_id),
            time_zone,
            database_bytes: Some(database_bytes),
            key_person: Some(world.person_id.is_some()),
            looks: Some(looks),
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
    let life = match crate::living::patch_life(app.life_settings_of(session.world_id), &patch, &app.rules) {
        Ok(life) => life,
        Err(code) => return failure(code),
    };
    let before = crate::continuity::load(&app.db(), session.world_id, &app.rules).unwrap_or_else(|_| crate::continuity::Continuity::defaults(&app.rules));
    let continuity = match crate::continuity::patch(before, &patch, &app.rules) {
        Ok(c) => c,
        Err(code) => return failure(code),
    };
    let zone = match patch.time_zone.as_deref() {
        Some(name) => match crate::continuity::parse_zone(name) {
            Some(zone) => Some(zone),
            None => return failure(Code::BadRequest),
        },
        None => None,
    };
    if let Some(zone) = zone {
        if crate::continuity::save_time_zone(&app.db(), session.world_id, zone).is_err() {
            return failure(Code::Storage);
        }
        app.emit_calendar(session.world_id);
    }
    if let Some(on) = patch.show_app_chats {
        if let Err(code) = app.show_app_chats(session.world_id, on) {
            return failure(code);
        }
    }
    if let Err(code) = app.set_life_settings(session.world_id, life) {
        return failure(code);
    }
    if store::save_body_settings(&app.db(), session.world_id, &body).is_err() {
        return failure(Code::Storage);
    }
    if continuity != before {
        if crate::continuity::save(&app.db(), session.world_id, &continuity).is_err() {
            return failure(Code::Storage);
        }
        if continuity.wake != before.wake {
            app.wake_reset(session.world_id);
        }
    }
    app.body_settings(session.world_id, body);
    settings(State(app), headers).await
}

fn query_of(raw: &std::collections::HashMap<String, String>) -> Result<ActivityQuery, Code> {
    let text = |k: &str| raw.get(k).map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let list = |k: &str| text(k).map(|v| v.split(',').map(|p| p.trim().to_string()).filter(|p| !p.is_empty()).collect::<Vec<_>>());
    let number = |k: &str| -> Result<Option<i64>, Code> { text(k).map(|v| v.parse::<i64>().map_err(|_| Code::ActivityBadInput)).transpose() };
    let forced = match text("forced").as_deref() {
        None => None,
        Some("true") => Some(true),
        Some("false") => Some(false),
        Some(_) => return Err(Code::ActivityBadInput),
    };
    Ok(ActivityQuery {
        id: number("id")?,
        query: text("query"),
        from: text("from"),
        to: text("to"),
        kind: text("kind"),
        names: list("names"),
        items: list("items"),
        actor: text("actor"),
        source: text("source"),
        status: text("status"),
        forced,
        job: text("job"),
        sort: text("sort"),
        offset: number("offset")?,
        limit: number("limit")?,
    })
}

async fn activity_list(State(app): State<Arc<App>>, headers: HeaderMap, Query(raw): Query<std::collections::HashMap<String, String>>) -> Response {
    let (_, session) = match signed_in(&app, &headers) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    let page = query_of(&raw).and_then(|q| app.activity_page(session.world_id, &q));
    match page {
        Ok(page) => Json(page).into_response(),
        Err(code) => failure(code),
    }
}

async fn activity_one(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<i64>) -> Response {
    let (_, session) = match signed_in(&app, &headers) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    match app.activity_record(session.world_id, id) {
        Ok(record) => Json(record).into_response(),
        Err(code) => failure(code),
    }
}

async fn activity_clear(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let (_, session) = match signed_in(&app, &headers) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    match app.activity_delete(session.world_id) {
        Ok(deleted) => Json(Deleted { deleted }).into_response(),
        Err(code) => failure(code),
    }
}

async fn screen(State(app): State<Arc<App>>, headers: HeaderMap, upgrade: WebSocketUpgrade) -> Response {
    let Some(token) = cookie_of(&headers) else {
        return failure(Code::NotSignedIn);
    };
    if app.session(&token).is_none() {
        return failure(app.lost_reason(&token).unwrap_or(Code::NotSignedIn));
    }
    let (tx, rx) = tokio::sync::mpsc::channel::<String>(app.rules.screen_queue);
    let Some(id) = app.attach(&token, tx) else {
        return failure(Code::NotSignedIn);
    };
    let left = Arc::clone(&app);
    let most = app.rules.screen_message_bytes;
    upgrade
        .max_message_size(most)
        .max_frame_size(most)
        .on_failed_upgrade(move |_| left.screen_left(id))
        .on_upgrade(move |socket| crate::app::off_worker(crate::screen::run(app, token, socket, id, rx)))
}

async fn health(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let check = app.db_async(|conn| conn.query_row("SELECT 1", [], |r| r.get::<_, i64>(0)).is_ok());
    let database = tokio::time::timeout(Duration::from_millis(app.rules.health_db_ms), check)
        .await
        .unwrap_or(false);
    let status = if database { StatusCode::OK } else { StatusCode::SERVICE_UNAVAILABLE };
    if !is_admin(&app, &headers) {
        return (status, Json(json!({ "app": crate::rules::APP_ID, "ok": database, "database": database }))).into_response();
    }
    let links: Vec<serde_json::Value> = app
        .links()
        .into_iter()
        .map(|l| json!({ "connection_id": l.id, "name": l.name, "api": l.alive, "blackshard": app.blackshard_state(&l), "hooks": App::hook_state(&l), "blackshard_hook_protocol": l.their_protocol }))
        .collect();
    (
        status,
        Json(json!({ "app": crate::rules::APP_ID, "ok": database, "database": database, "hook_protocol": app.rules.hook_protocol, "connections": links, "metrics": app.metrics.counts() })),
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
        .route("/api/logout", post(logout))
        .route("/api/connections", get(connections))
        .route("/api/session", get(session_state))
        .route(&format!("{ENGRAM_ROUTE}{{id}}/photo"), get(engram_photo))
        .route("/api/settings", get(settings).patch(change_settings))
        .route("/api/activity", get(activity_list).delete(activity_clear))
        .route("/api/activity/{id}", get(activity_one))
        .route("/ws", get(screen))
        .route("/api/conversations", get(conversations::list).post(conversations::create))
        .route("/api/conversations/{id}", patch(conversations::rename).delete(conversations::remove))
        .route("/api/conversations/{id}/speaker", put(conversations::speaker))
        .route("/api/conversations/{id}/messages", get(conversations::page))
        .route("/api/conversations/{id}/working", get(crate::collective::working))
        .route("/api/messages/{id}/retry", post(conversations::retry))
        .route("/api/files/{id}", get(conversations::file))
        .route("/api/collective/{chat}", get(crate::collective::state))
        .route("/api/collective/{chat}/offers/{id}/{verb}", post(crate::collective::offer))
        .route("/api/collective/{chat}/replies/{id}/{verb}", post(crate::collective::message))
        .route("/api/collective/{chat}/report", post(crate::collective::report))
        .route("/api/collective/{chat}/letters", get(crate::collective::letters))
        .route("/api/collective/{chat}/block", post(crate::collective::block))
        .route("/api/collective/{chat}/rooms", get(crate::collective::rooms))
        .route("/api/engram-files/{id}/{index}", get(crate::collective::file))
        .route("/api/collective-photos/{peer}", get(crate::collective::photo))
        .route("/api/collective-search", post(crate::collective::search))
        .route("/api/collective-inspect", post(crate::collective::inspect))
        .route("/api/collective-threads", get(crate::collective::agent_threads))
        .route("/api/collective-threads/{session}", get(crate::collective::agent_thread))
        .route("/api/collective-offers/{id}/withdraw", post(crate::collective::withdraw))
        .route(
            "/api/artifacts/{id}",
            get(crate::made::artifact)
                .post(crate::controls::artifact_save)
                .delete(crate::controls::artifact_delete),
        )
        .route("/api/made", get(crate::made::made))
        .route("/api/made/file/{id}", get(crate::made::made_file))
        .route("/api/made/where", get(crate::made::made_where))
        .route("/api/karaoke/{id}", get(crate::karaoke::song_view))
        .route("/api/tool-images/{record}/{n}", get(crate::pictures::tool_image))
        .route("/api/questions/{id}/answer", post(crate::asking::answer))
        .merge(crate::minigames::routes::routes())
        .route("/api/attachments/{id}", get(conversations::attachment))
        .route_layer(from_fn_with_state(Arc::clone(&app), origin_gate))
        .layer(DefaultBodyLimit::max(app.rules.api_body_bytes))
        .with_state(Arc::clone(&app));
    let uploads = Router::new()
        .route("/api/attachments", post(conversations::upload))
        .route("/api/transcribe", post(crate::dictation::transcribe))
        .route_layer(from_fn_with_state(Arc::clone(&app), origin_gate))
        .layer(DefaultBodyLimit::max(app.rules.attachments_total_bytes.max(app.rules.transcribe_bytes)))
        .with_state(Arc::clone(&app));
    let health = Router::new().route("/health", get(health)).with_state(Arc::clone(&app));
    let local = crate::setup::router(Arc::clone(&app))
        .merge(crate::prefs::router(Arc::clone(&app)))
        .route_layer(from_fn_with_state(Arc::clone(&app), origin_gate));
    hooks
        .merge(screens)
        .merge(uploads)
        .merge(health)
        .merge(local)
        .merge(
            crate::crew::router(Arc::clone(&app))
                .route_layer(from_fn_with_state(Arc::clone(&app), origin_gate))
                .layer(DefaultBodyLimit::max(app.rules.api_body_bytes)),
        )
        .merge(
            crate::diagnostics::router(Arc::clone(&app))
                .route_layer(from_fn_with_state(Arc::clone(&app), origin_gate))
                .layer(DefaultBodyLimit::max(app.rules.api_body_bytes)),
        )
        .merge(
            crate::speech::router(Arc::clone(&app))
                .route_layer(from_fn_with_state(Arc::clone(&app), origin_gate))
                .layer(DefaultBodyLimit::max(app.rules.api_body_bytes)),
        )
        .merge(
            crate::controls::router(Arc::clone(&app))
                .route_layer(from_fn_with_state(Arc::clone(&app), origin_gate))
                .layer(DefaultBodyLimit::max(app.rules.api_body_bytes)),
        )
        .layer(axum::middleware::from_fn(off_worker))
}

async fn off_worker(request: Request, next: Next) -> Response {
    crate::app::off_worker(next.run(request)).await
}

pub async fn serve(app: Arc<App>, listener: tokio::net::TcpListener) -> std::io::Result<SocketAddr> {
    serve_until(app, listener, Router::new(), std::future::pending()).await.map(|(addr, _)| addr)
}

pub fn tls_acceptor(cert: &std::path::Path, key: &std::path::Path) -> Result<tokio_rustls::TlsAcceptor, String> {
    use tokio_rustls::rustls::pki_types::pem::PemObject;
    use tokio_rustls::rustls::pki_types::{CertificateDer, PrivateKeyDer};
    let certs = CertificateDer::pem_file_iter(cert)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    if certs.is_empty() {
        return Err(cert.display().to_string());
    }
    let key = PrivateKeyDer::from_pem_file(key).map_err(|e| e.to_string())?;
    #[allow(deprecated)]
    let provider = Arc::new(tokio_rustls::rustls::crypto::ring::default_provider());
    let config = tokio_rustls::rustls::ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| e.to_string())?
        .with_no_client_auth()
        .with_single_cert(certs, key)
        .map_err(|e| e.to_string())?;
    Ok(tokio_rustls::TlsAcceptor::from(Arc::new(config)))
}

pub struct TlsListener {
    addr: SocketAddr,
    ready: tokio::sync::mpsc::Receiver<(tokio_rustls::server::TlsStream<tokio::net::TcpStream>, SocketAddr)>,
}

impl TlsListener {
    pub fn new(listener: tokio::net::TcpListener, acceptor: tokio_rustls::TlsAcceptor, handshake_ms: u64, backlog: usize) -> std::io::Result<TlsListener> {
        let addr = listener.local_addr()?;
        let (tx, ready) = tokio::sync::mpsc::channel(backlog);
        tokio::spawn(async move {
            loop {
                let Ok((tcp, peer)) = listener.accept().await else {
                    tokio::time::sleep(Duration::from_millis(handshake_ms.min(100))).await;
                    continue;
                };
                if tx.is_closed() {
                    return;
                }
                let (acceptor, tx) = (acceptor.clone(), tx.clone());
                tokio::spawn(async move {
                    if let Ok(Ok(stream)) = tokio::time::timeout(Duration::from_millis(handshake_ms), acceptor.accept(tcp)).await {
                        let _ = tx.send((stream, peer)).await;
                    }
                });
            }
        });
        Ok(TlsListener { addr, ready })
    }
}

impl axum::serve::Listener for TlsListener {
    type Io = tokio_rustls::server::TlsStream<tokio::net::TcpStream>;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        match self.ready.recv().await {
            Some(found) => found,
            None => std::future::pending().await,
        }
    }

    fn local_addr(&self) -> std::io::Result<SocketAddr> {
        Ok(self.addr)
    }
}

pub async fn serve_tls(app: Arc<App>, listener: tokio::net::TcpListener, acceptor: tokio_rustls::TlsAcceptor) -> std::io::Result<SocketAddr> {
    serve_tls_until(app, listener, acceptor, std::future::pending()).await.map(|(addr, _)| addr)
}

pub async fn serve_tls_until<F>(
    app: Arc<App>,
    listener: tokio::net::TcpListener,
    acceptor: tokio_rustls::TlsAcceptor,
    stop: F,
) -> std::io::Result<(SocketAddr, tokio::task::JoinHandle<()>)>
where
    F: std::future::Future<Output = ()> + Send + 'static,
{
    let addr = listener.local_addr()?;
    let tls = TlsListener::new(listener, acceptor, app.rules.tls_handshake_ms, app.rules.tls_backlog)?;
    let rules = app.rules;
    let router = start(Arc::clone(&app), addr, true).layer(axum::Extension(crate::setup::Listen(addr)));
    Ok((addr, tokio::spawn(run(tls, router, rules, stop))))
}

async fn run<L, F>(mut listener: L, router: Router, rules: crate::rules::Rules, stop: F)
where
    L: axum::serve::Listener<Addr = SocketAddr>,
    F: std::future::Future<Output = ()> + Send + 'static,
{
    use hyper_util::rt::{TokioIo, TokioTimer};
    let mut builder = hyper::server::conn::http1::Builder::new();
    builder
        .timer(TokioTimer::new())
        .header_read_timeout(Duration::from_millis(rules.header_read_ms));
    let room = Arc::new(tokio::sync::Semaphore::new(rules.connections_max));
    let (closing, closed) = tokio::sync::watch::channel(false);
    let mut open = tokio::task::JoinSet::new();
    let mut stop = std::pin::pin!(stop);
    loop {
        let (io, peer) = tokio::select! {
            accepted = listener.accept() => accepted,
            _ = &mut stop => break,
        };
        while open.try_join_next().is_some() {}
        let Ok(seat) = Arc::clone(&room).try_acquire_owned() else {
            drop(io);
            continue;
        };
        let router = router.clone();
        let service = hyper::service::service_fn(move |mut request: hyper::Request<hyper::body::Incoming>| {
            request.extensions_mut().insert(ConnectInfo(peer));
            let mut router = router.clone();
            async move { tower_service::Service::call(&mut router, request.map(axum::body::Body::new)).await }
        });
        let connection = builder.serve_connection(TokioIo::new(io), service).with_upgrades();
        let mut closed = closed.clone();
        open.spawn(async move {
            let mut connection = std::pin::pin!(connection);
            let shut = async move {
                let _ = closed.wait_for(|c| *c).await.map(|_| ());
            };
            tokio::select! {
                _ = connection.as_mut() => {}
                _ = shut => {
                    connection.as_mut().graceful_shutdown();
                    let _ = connection.await;
                }
            }
            drop(seat);
        });
    }
    drop(listener);
    let _ = closing.send(true);
    while open.join_next().await.is_some() {}
}

fn start(app: Arc<App>, addr: SocketAddr, tls: bool) -> Router {
    app.set_origins_on(addr.port(), tls);
    app.start_watching();
    crate::liveness::maintain(Arc::clone(&app));
    crate::liveness::sweep(Arc::clone(&app));
    crate::living::clock(Arc::clone(&app));
    crate::memory::sweep(Arc::clone(&app));
    crate::wake::clock(Arc::clone(&app));
    crate::calendar::clock(Arc::clone(&app));
    crate::minigames::play::clock(Arc::clone(&app));
    crate::profile::watch(Arc::clone(&app));
    router(app)
}

pub async fn serve_until<F>(
    app: Arc<App>,
    listener: tokio::net::TcpListener,
    screen: Router,
    stop: F,
) -> std::io::Result<(SocketAddr, tokio::task::JoinHandle<()>)>
where
    F: std::future::Future<Output = ()> + Send + 'static,
{
    let addr = listener.local_addr()?;
    let rules = app.rules;
    let router = start(app, addr, false).layer(axum::Extension(crate::setup::Listen(addr))).merge(screen);
    Ok((addr, tokio::spawn(run(listener, router, rules, stop))))
}
