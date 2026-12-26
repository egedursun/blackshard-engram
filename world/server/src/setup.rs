use std::collections::{HashMap, VecDeque};
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::{ConnectInfo, Path, Query, Request, State};
use axum::http::header::ORIGIN;
use axum::http::StatusCode;
use axum::middleware::{from_fn, from_fn_with_state, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post};
use axum::{Extension, Json, Router};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::app::App;
use crate::blackshard;
use crate::protocol::HookState;
use crate::rules::{
    ADMIN_FILE, ADMIN_HEADER, API_SUFFIXES, BLOCKER_NO_MODEL, EXPIRED_KEY_CODE, INVALID_KEY_CODE, KEY_CHECK_EVERY_MS, MCP_PATH, MCP_REFUSALS_KEPT,
    MCP_REFUSED_RECENT_MS, MOVE_KEYS_MAX, NOT_FOUND_CODE, SIGNED_OUT_STATUS,
};
use crate::store;
use crate::vault::{digest, same, secret};

pub const NAME_CHARS: usize = 60;
pub const CHECK_WAIT_MS: u64 = 3_000;

#[derive(Clone, Copy, Debug)]
pub struct Listen(pub SocketAddr);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum SetupCode {
    LocalOnly,
    NameMissing,
    NameTaken,
    BadAddress,
    ConnectionInUse,
    UnknownConnection,
    Storage,
    OriginRefused,
    AdminRequired,
    KeyNeeded,
    KeyRefused,
    KeyExpired,
    KeyLimited,
    SignedOut,
    ApiOff,
    WrongAddress,
    Unreachable,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SetupText {
    pub code: SetupCode,
    pub tr: String,
    pub en: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct SetupError {
    pub error: SetupText,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct SetupConnection {
    pub connection_id: i64,
    pub name: String,
    pub base_url: String,
    pub created_at: i64,
    pub worlds: i64,
    pub engram: Option<crate::protocol::EngramView>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct SetupView {
    pub listen: String,
    pub mcp_url: String,
    pub default_base_url: String,
    pub hook_protocol: u64,
    pub connections: Vec<SetupConnection>,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize, TS)]
pub struct ConnectionDraft {
    #[serde(default)]
    #[ts(optional)]
    pub name: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub base_url: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub api_key: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ConnectionSecret {
    pub connection: SetupConnection,
    pub mcp_url: String,
    pub header_name: String,
    pub header_value: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ApiCheck {
    Ready,
    On,
    NoModel,
    SignedOut,
    OtherProfile,
    KeyExpired,
    OpenaiOff,
    WrongAddress,
    Unreachable,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ServiceState {
    On,
    Off,
    Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum CheckState {
    Ok,
    Waiting,
    Failed,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct SetupChecks {
    pub connection_id: i64,
    pub api: CheckState,
    pub api_detail: ApiCheck,
    pub blackshard_mcp: ServiceState,
    pub mcp: CheckState,
    pub mcp_refused: bool,
    pub hooks: CheckState,
    pub hook_state: HookState,
    pub hook_protocol: u64,
    #[ts(optional)]
    pub blackshard_hook_protocol: Option<u64>,
    pub person: CheckState,
    pub keys: i64,
    pub keys_refused: bool,
}

#[derive(Default)]
pub struct SetupState {
    refusals: Mutex<VecDeque<(Instant, Option<String>)>>,
    retired: Mutex<HashMap<String, i64>>,
    probes: Mutex<HashMap<i64, Probed>>,
}

#[derive(Clone)]
struct Probed {
    at: Instant,
    base_url: String,
    key_row: i64,
    listed: Option<blackshard::Listed>,
}

fn held<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl SetupState {
    pub fn refused(&self, token: Option<&str>) {
        let mut all = held(&self.refusals);
        all.push_back((Instant::now(), token.map(digest)));
        while all.len() > MCP_REFUSALS_KEPT {
            all.pop_front();
        }
    }

    pub fn retire(&self, token_hash: &str, connection_id: i64) {
        held(&self.retired).insert(token_hash.to_string(), connection_id);
    }

    pub fn refused_for(&self, connection_id: i64, only_unseen: bool, window: Duration) -> bool {
        let retired = held(&self.retired);
        held(&self.refusals)
            .iter()
            .filter(|(at, _)| at.elapsed() < window)
            .any(|(_, hash)| match hash.as_ref().and_then(|h| retired.get(h)) {
                Some(owner) => *owner == connection_id,
                None => only_unseen,
            })
    }

    fn probed(&self, connection_id: i64, base_url: &str, key_row: i64) -> Option<Option<blackshard::Listed>> {
        let probes = held(&self.probes);
        let found = probes.get(&connection_id)?;
        let fresh = found.at.elapsed() < Duration::from_millis(KEY_CHECK_EVERY_MS);
        (fresh && found.base_url == base_url && found.key_row == key_row).then(|| found.listed.clone())
    }

    fn remember(&self, connection_id: i64, base_url: &str, key_row: i64, listed: Option<blackshard::Listed>) {
        held(&self.probes).insert(
            connection_id,
            Probed {
                at: Instant::now(),
                base_url: base_url.to_string(),
                key_row,
                listed,
            },
        );
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct CheckQuery {
    #[serde(default)]
    pub now: bool,
}

fn words(code: SetupCode) -> (&'static str, &'static str) {
    match code {
        SetupCode::LocalOnly => (
            "Sunucu ayarları yalnızca sunucunun çalıştığı bilgisayardan değişir.",
            "Server settings can only be changed on the computer the server runs on.",
        ),
        SetupCode::NameMissing => ("Bağlantıya bir ad ver.", "Give the connection a name."),
        SetupCode::NameTaken => ("Bu adla bir bağlantı zaten var.", "A connection with this name already exists."),
        SetupCode::BadAddress => (
            "Adres http:// ya da https:// ile başlamalı. BlackShard'daki “API adresi”ni olduğu gibi yapıştırabilirsin, örneğin http://127.0.0.1:7731/v1.",
            "The address must start with http:// or https://. You can paste BlackShard's “API address” as it is, for example http://127.0.0.1:7731/v1.",
        ),
        SetupCode::ConnectionInUse => (
            "Bu bağlantıda evrenler var. Kayıtları korumak için silinemez; adını ya da adresini değiştirebilirsin.",
            "This connection has worlds. It can't be removed so their records stay; you can change its name or address.",
        ),
        SetupCode::UnknownConnection => ("Bu bağlantı yok.", "There is no such connection."),
        SetupCode::Storage => ("Veritabanına yazılamıyor.", "The database can't be written."),
        SetupCode::OriginRefused => (
            "Sunucu ayarları yalnızca Engram World ekranından ya da uygulamasından değişir.",
            "Server settings can only be changed from the Engram World screen or app.",
        ),
        SetupCode::AdminRequired => (
            "Sunucu ayarları için yönetici anahtarı gerekir. Engram World uygulamasını kullan.",
            "Server settings need the admin token. Use the Engram World app.",
        ),
        SetupCode::KeyNeeded => (
            "Bu bağlantıda evrenler var ama sunucuda bu bağlantıya ait açılabilen bir anahtar yok. Adresini değiştirmek için bu bağlantıyla girdiğin BlackShard API anahtarını gir; yeni adresteki BlackShard onu kabul etmeli.",
            "This connection has worlds, but the server holds no key for it that it can open. To change its address, enter the BlackShard API key you signed in with on this connection; the BlackShard at the new address must accept it.",
        ),
        SetupCode::KeyRefused => (
            "Yeni adresteki BlackShard, bu bağlantıyla girilmiş anahtarların hiçbirini tanımıyor; bu bağlantıda hiç kullanılmamış bir anahtar da sayılmaz. Adresin bu bağlantının profiline ait olduğunu denetle: BlackShard'da Sohbet ayarları → API ve MCP'deki “API adresi”ni yapıştır.",
            "The BlackShard at the new address knows none of the keys used to sign in on this connection; a key never used on this connection doesn't count. Check that the address belongs to this connection's profile: paste the “API address” from Chat settings → API & MCP in BlackShard.",
        ),
        SetupCode::KeyExpired => (
            "Yeni adresteki BlackShard anahtarı tanıdı ama süresi dolmuş. BlackShard'da süresini uzat: Sohbet ayarları → API ve MCP → Anahtarlar'da anahtarı düzenleyip “Geçerlilik süresi”ni değiştir, sonra yeniden dene.",
            "The BlackShard at the new address knows the key, but it has expired. Extend it in BlackShard: in Chat settings → API & MCP → Keys, edit the key and change “Active for”, then try again.",
        ),
        SetupCode::KeyLimited => (
            "Yeni adresteki BlackShard anahtarı tanıdı ama anahtarın dakikalık istek sınırı dolu. Bir dakika bekleyip yeniden dene.",
            "The BlackShard at the new address knows the key, but its per-minute request limit is used up. Wait a minute and try again.",
        ),
        SetupCode::SignedOut => (
            "Yeni adresteki BlackShard açık ama o profilde oturum kapalı. BlackShard'da o profille giriş yapıp yeniden dene.",
            "The BlackShard at the new address is open, but that profile is signed out. Sign in to it in BlackShard and try again.",
        ),
        SetupCode::ApiOff => (
            "Yeni adresteki BlackShard cevap veriyor ama API'si kapalı. BlackShard'da Sohbet ayarları → API ve MCP'de OpenAI uyumlu API'yi açıp yeniden dene.",
            "The BlackShard at the new address answers, but its API is off. Turn on the OpenAI-compatible API in BlackShard under Chat settings → API & MCP and try again.",
        ),
        SetupCode::WrongAddress => (
            "Yeni adresteki sunucu BlackShard gibi cevap vermiyor. BlackShard'daki Sohbet ayarları → API ve MCP'deki “API adresi”ni yapıştır.",
            "The server at the new address doesn't answer like BlackShard. Paste the “API address” from BlackShard's Chat settings → API & MCP.",
        ),
        SetupCode::Unreachable => (
            "Yeni adresteki BlackShard'a ulaşılamıyor: o adreste hiçbir şey cevap vermiyor.",
            "The BlackShard at the new address can't be reached: nothing answers there.",
        ),
    }
}

pub fn setup_text(code: SetupCode) -> SetupText {
    let (tr, en) = words(code);
    SetupText {
        code,
        tr: tr.to_string(),
        en: en.to_string(),
    }
}

fn refuse(code: SetupCode) -> Response {
    let status = match code {
        SetupCode::LocalOnly | SetupCode::OriginRefused | SetupCode::AdminRequired | SetupCode::KeyRefused => StatusCode::FORBIDDEN,
        SetupCode::NameMissing | SetupCode::BadAddress | SetupCode::KeyNeeded | SetupCode::KeyExpired => StatusCode::BAD_REQUEST,
        SetupCode::Unreachable | SetupCode::SignedOut | SetupCode::ApiOff => StatusCode::SERVICE_UNAVAILABLE,
        SetupCode::WrongAddress => StatusCode::BAD_GATEWAY,
        SetupCode::KeyLimited => StatusCode::TOO_MANY_REQUESTS,
        SetupCode::NameTaken | SetupCode::ConnectionInUse => StatusCode::CONFLICT,
        SetupCode::UnknownConnection => StatusCode::NOT_FOUND,
        SetupCode::Storage => StatusCode::INTERNAL_SERVER_ERROR,
    };
    (status, Json(SetupError { error: setup_text(code) })).into_response()
}

pub fn is_local(peer: &SocketAddr) -> bool {
    peer.ip().to_canonical().is_loopback()
}

async fn local_only(ConnectInfo(peer): ConnectInfo<SocketAddr>, request: Request, next: Next) -> Response {
    if !is_local(&peer) {
        return refuse(SetupCode::LocalOnly);
    }
    next.run(request).await
}

pub fn admin_secret(data_dir: &std::path::Path) -> std::io::Result<String> {
    let path = data_dir.join(ADMIN_FILE);
    if let Ok(found) = std::fs::read_to_string(&path) {
        let found = found.trim().to_string();
        if found.len() == crate::rules::RULES.secret_bytes * 2 && found.chars().all(|c| c.is_ascii_hexdigit()) {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&path, std::fs::Permissions::from_mode(crate::rules::PRIVATE_FILE_MODE))?;
            }
            return Ok(found);
        }
        std::fs::remove_file(&path)?;
    }
    crate::db::private_dir(data_dir)?;
    crate::db::private_file(&path)?;
    let token = secret();
    std::fs::write(&path, &token)?;
    Ok(token)
}

async fn admin_only(State(app): State<Arc<App>>, request: Request, next: Next) -> Response {
    let origin = request.headers().get(ORIGIN).and_then(|v| v.to_str().ok());
    let host = request.headers().get(axum::http::header::HOST).and_then(|v| v.to_str().ok());
    if origin.is_some() && !app.origin_fits(origin, host) {
        return refuse(SetupCode::OriginRefused);
    }
    let presented = request.headers().get(ADMIN_HEADER).and_then(|v| v.to_str().ok()).map(str::trim).unwrap_or("");
    if presented.is_empty() || !same(&digest(presented), app.admin_hash()) {
        app.note("setup_refused", &[]);
        return refuse(SetupCode::AdminRequired);
    }
    next.run(request).await
}

pub fn mcp_url(listen: SocketAddr, tls: bool) -> String {
    let host = if listen.ip().is_unspecified() {
        "127.0.0.1".to_string()
    } else {
        listen.ip().to_string()
    };
    let host = if listen.is_ipv6() && !listen.ip().is_unspecified() {
        format!("[{host}]")
    } else {
        host
    };
    let scheme = if tls { "https" } else { "http" };
    format!("{scheme}://{host}:{}{MCP_PATH}", listen.port())
}

fn clean_name(name: Option<&str>) -> Result<String, SetupCode> {
    let name: String = name.unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() {
        return Err(SetupCode::NameMissing);
    }
    Ok(name.chars().take(NAME_CHARS).collect())
}

pub fn clean_address(address: Option<&str>, fallback: &str) -> Result<String, SetupCode> {
    let given = address.map(str::trim).filter(|a| !a.is_empty()).unwrap_or(fallback);
    let scheme = ["http://", "https://"]
        .into_iter()
        .find(|s| given.get(..s.len()).is_some_and(|p| p.eq_ignore_ascii_case(s)))
        .ok_or(SetupCode::BadAddress)?;
    let address = format!("{scheme}{}", &given[scheme.len()..]);
    let address = address.as_str();
    let rest = &address[scheme.len()..];
    let host = rest.split('/').next().unwrap_or("");
    if host.is_empty() || host.contains(char::is_whitespace) || address.contains(['?', '#']) {
        return Err(SetupCode::BadAddress);
    }
    let origin = address.len() - rest.len() + host.len();
    let mut base = address.trim_end_matches('/');
    for suffix in API_SUFFIXES {
        let Some(cut) = base.len().checked_sub(suffix.len()).filter(|cut| *cut >= origin) else {
            continue;
        };
        if base.is_char_boundary(cut) && base[cut..].eq_ignore_ascii_case(suffix) {
            base = base[..cut].trim_end_matches('/');
            break;
        }
    }
    Ok(base.to_string())
}

fn worlds_on(app: &App, connection_id: i64) -> i64 {
    app.db()
        .query_row("SELECT COUNT(*) FROM worlds WHERE connection_id = ?1", [connection_id], |r| r.get(0))
        .unwrap_or(0)
}

fn created_at(app: &App, connection_id: i64) -> i64 {
    app.db()
        .query_row("SELECT created_at FROM connections WHERE id = ?1", [connection_id], |r| r.get(0))
        .optional()
        .ok()
        .flatten()
        .unwrap_or(0)
}

fn name_taken(app: &App, name: &str, except: Option<i64>) -> bool {
    app.links().iter().any(|l| l.name.to_lowercase() == name.to_lowercase() && Some(l.id) != except)
}

fn view_of(app: &App, connection_id: i64) -> Option<SetupConnection> {
    let link = app.link(connection_id)?;
    Some(SetupConnection {
        connection_id,
        name: link.name,
        base_url: link.base_url,
        created_at: created_at(app, connection_id),
        worlds: worlds_on(app, connection_id),
        engram: app.engram_view(connection_id),
    })
}

async fn overview(State(app): State<Arc<App>>, Extension(Listen(listen)): Extension<Listen>) -> Response {
    let connections = app.links().iter().filter_map(|l| view_of(&app, l.id)).collect();
    Json(SetupView {
        listen: listen.to_string(),
        mcp_url: mcp_url(listen, app.tls()),
        default_base_url: app.rules.default_base_url.to_string(),
        hook_protocol: app.rules.hook_protocol,
        connections,
    })
    .into_response()
}

fn secret_answer(app: &App, connection_id: i64, token: String, listen: SocketAddr) -> Response {
    match view_of(app, connection_id) {
        Some(connection) => Json(ConnectionSecret {
            connection,
            mcp_url: mcp_url(listen, app.tls()),
            header_name: "Authorization".to_string(),
            header_value: format!("Bearer {token}"),
        })
        .into_response(),
        None => refuse(SetupCode::UnknownConnection),
    }
}

async fn add(
    State(app): State<Arc<App>>,
    Extension(Listen(listen)): Extension<Listen>,
    body: Result<Json<ConnectionDraft>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let Ok(Json(draft)) = body else { return refuse(SetupCode::NameMissing) };
    let name = match clean_name(draft.name.as_deref()) {
        Ok(name) => name,
        Err(code) => return refuse(code),
    };
    let base_url = match clean_address(draft.base_url.as_deref(), app.rules.default_base_url) {
        Ok(url) => url,
        Err(code) => return refuse(code),
    };
    if name_taken(&app, &name, None) {
        return refuse(SetupCode::NameTaken);
    }
    match app.add_connection(&name, &base_url) {
        Ok((id, token)) => {
            let mut answer = secret_answer(&app, id, token, listen);
            *answer.status_mut() = StatusCode::CREATED;
            answer
        }
        Err(_) => refuse(SetupCode::Storage),
    }
}

async fn change(State(app): State<Arc<App>>, Path(id): Path<i64>, body: Result<Json<ConnectionDraft>, axum::extract::rejection::JsonRejection>) -> Response {
    let Ok(Json(draft)) = body else { return refuse(SetupCode::NameMissing) };
    let Some(link) = app.link(id) else {
        return refuse(SetupCode::UnknownConnection);
    };
    let name = match draft.name.as_deref() {
        Some(name) => match clean_name(Some(name)) {
            Ok(name) => name,
            Err(code) => return refuse(code),
        },
        None => link.name.clone(),
    };
    let base_url = match draft.base_url.as_deref() {
        Some(url) => match clean_address(Some(url), &link.base_url) {
            Ok(url) => url,
            Err(code) => return refuse(code),
        },
        None => link.base_url.clone(),
    };
    if name_taken(&app, &name, Some(id)) {
        return refuse(SetupCode::NameTaken);
    }
    if base_url != link.base_url && worlds_on(&app, id) > 0 {
        if let Err(code) = proven(&app, id, &base_url, draft.api_key.as_deref()).await {
            return refuse(code);
        }
    }
    let saved = app
        .db()
        .execute("UPDATE connections SET name = ?2, base_url = ?3 WHERE id = ?1", params![id, name, base_url]);
    if saved.is_err() {
        return refuse(SetupCode::Storage);
    }
    app.update_link(id, &name, &base_url);
    match view_of(&app, id) {
        Some(view) => Json(view).into_response(),
        None => refuse(SetupCode::UnknownConnection),
    }
}

pub async fn prove(http: &reqwest::Client, known: Option<store::KeyRow>, base_url: &str, key: &str, wait: Duration) -> Result<i64, SetupCode> {
    let Some(known) = known else { return Err(SetupCode::KeyRefused) };
    match blackshard::check_key(http, base_url, key, wait).await {
        blackshard::Check::Valid => Ok(known.id),
        blackshard::Check::Expired => Err(SetupCode::KeyExpired),
        blackshard::Check::Invalid => Err(SetupCode::KeyRefused),
        blackshard::Check::Limited(_) => Err(SetupCode::KeyLimited),
        blackshard::Check::SignedOut => Err(SetupCode::SignedOut),
        blackshard::Check::ApiOff => Err(SetupCode::ApiOff),
        blackshard::Check::Foreign => Err(SetupCode::WrongAddress),
        blackshard::Check::Unreachable => Err(SetupCode::Unreachable),
    }
}

fn weight(code: SetupCode) -> u8 {
    match code {
        SetupCode::KeyExpired => 3,
        SetupCode::KeyLimited => 2,
        SetupCode::KeyRefused => 1,
        _ => 0,
    }
}

pub fn candidates(
    conn: &rusqlite::Connection,
    sealer: &crate::vault::Sealer,
    id: i64,
    pasted: Option<&str>,
) -> Result<Vec<(Option<store::KeyRow>, String)>, SetupCode> {
    let pasted = pasted.map(str::trim).filter(|k| !k.is_empty());
    let mut tried = Vec::new();
    if let Some(key) = pasted {
        tried.push((store::key_by_hash(conn, id, &digest(key)).map_err(|_| SetupCode::Storage)?, key.to_string()));
    }
    let skip = pasted.map(digest);
    for (row, hash, sealed) in store::sealed_keys(conn, id, MOVE_KEYS_MAX).map_err(|_| SetupCode::Storage)? {
        if skip.as_deref() == Some(hash.as_str()) {
            continue;
        }
        if let Some(key) = sealer.open(&sealed) {
            tried.push((Some(row), key));
        }
    }
    Ok(tried)
}

pub async fn prove_any(http: &reqwest::Client, tried: Vec<(Option<store::KeyRow>, String)>, base_url: &str, wait: Duration) -> Result<i64, SetupCode> {
    if tried.is_empty() {
        return Err(SetupCode::KeyNeeded);
    }
    let mut worst = SetupCode::KeyRefused;
    for (known, key) in tried {
        match prove(http, known, base_url, &key, wait).await {
            Ok(row) => return Ok(row),
            Err(code @ (SetupCode::Unreachable | SetupCode::SignedOut | SetupCode::ApiOff | SetupCode::WrongAddress)) => return Err(code),
            Err(code) if weight(code) > weight(worst) => worst = code,
            Err(_) => {}
        }
    }
    Err(worst)
}

async fn proven(app: &App, id: i64, base_url: &str, api_key: Option<&str>) -> Result<(), SetupCode> {
    let tried = candidates(&app.db(), &app.sealer, id, api_key)?;
    match prove_any(&app.http, tried, base_url, Duration::from_millis(app.rules.login_check_ms)).await {
        Ok(row) => store::revive_key(&app.db(), row).map_err(|_| SetupCode::Storage),
        Err(code) => {
            app.note("setup_key_refused", &[]);
            Err(code)
        }
    }
}

async fn remove(State(app): State<Arc<App>>, Path(id): Path<i64>) -> Response {
    if app.link(id).is_none() {
        return refuse(SetupCode::UnknownConnection);
    }
    if worlds_on(&app, id) > 0 {
        return refuse(SetupCode::ConnectionInUse);
    }
    if app.db().execute("DELETE FROM connections WHERE id = ?1", [id]).is_err() {
        return refuse(SetupCode::Storage);
    }
    app.drop_link(id);
    StatusCode::NO_CONTENT.into_response()
}

async fn new_secret(State(app): State<Arc<App>>, Extension(Listen(listen)): Extension<Listen>, Path(id): Path<i64>) -> Response {
    if app.link(id).is_none() {
        return refuse(SetupCode::UnknownConnection);
    }
    let token = secret();
    let hash = digest(&token);
    if let Some(old) = app.link(id) {
        app.setup.retire(&old.token_hash, id);
    }
    if app
        .db()
        .execute("UPDATE connections SET mcp_token_hash = ?2 WHERE id = ?1", params![id, hash])
        .is_err()
    {
        return refuse(SetupCode::Storage);
    }
    app.retoken_link(id, &hash);
    secret_answer(&app, id, token, listen)
}

pub fn api_check(listed: Option<&blackshard::Listed>, keyed: bool) -> ApiCheck {
    let Some(listed) = listed else { return ApiCheck::Unreachable };
    let code = listed.code.as_deref();
    let blackshard_code = matches!(code, Some(EXPIRED_KEY_CODE) | Some(INVALID_KEY_CODE));
    match listed.status {
        200 if !listed.ours => ApiCheck::WrongAddress,
        200 if listed.blocker.as_deref() == Some(BLOCKER_NO_MODEL) => ApiCheck::NoModel,
        200 => ApiCheck::Ready,
        401 | 403 if !blackshard_code => ApiCheck::WrongAddress,
        401 | 403 if keyed && code == Some(EXPIRED_KEY_CODE) => ApiCheck::KeyExpired,
        401 | 403 if keyed => ApiCheck::OtherProfile,
        401 | 403 | 429 => ApiCheck::On,
        404 if code == Some(NOT_FOUND_CODE) => ApiCheck::OpenaiOff,
        SIGNED_OUT_STATUS => ApiCheck::SignedOut,
        _ => ApiCheck::WrongAddress,
    }
}

fn bare(base_url: &str) -> bool {
    base_url.split("://").nth(1).is_some_and(|rest| !rest.contains('/'))
}

async fn keyed_check(app: &App, link: &crate::app::Link, now: bool) -> Option<ApiCheck> {
    let (row, sealed) = store::probe_key(&app.db(), link.id).ok().flatten()?;
    let listed = match app.setup.probed(link.id, &link.base_url, row).filter(|_| !now) {
        Some(listed) => listed,
        None => {
            let key = app.sealer.open(&sealed)?;
            let listed = blackshard::list(&app.http, &link.base_url, Some(&key), Duration::from_millis(CHECK_WAIT_MS), app.rules.model).await;
            app.setup.remember(link.id, &link.base_url, row, listed.clone());
            listed
        }
    };
    listed.as_ref().map(|l| api_check(Some(l), true))
}

pub async fn checks_of(app: &App, id: i64, now: bool) -> Option<SetupChecks> {
    let link = app.link(id)?;
    let wait = Duration::from_millis(CHECK_WAIT_MS);
    let (open, service) = tokio::join!(
        blackshard::list(&app.http, &link.base_url, None, wait, app.rules.model),
        blackshard::mcp_service(&app.http, &link.base_url, wait)
    );
    let blackshard_mcp = match service {
        blackshard::Service::On => ServiceState::On,
        blackshard::Service::Off => ServiceState::Off,
        blackshard::Service::Unknown => ServiceState::Unknown,
    };
    let api_detail = match api_check(open.as_ref(), false) {
        ApiCheck::On => keyed_check(app, &link, now).await.unwrap_or(ApiCheck::On),
        ApiCheck::OpenaiOff if blackshard_mcp != ServiceState::On && !bare(&link.base_url) => ApiCheck::WrongAddress,
        found => found,
    };
    let api = match api_detail {
        ApiCheck::Ready | ApiCheck::On if blackshard_mcp != ServiceState::Off => CheckState::Ok,
        _ => CheckState::Failed,
    };
    let hook_state = App::hook_state(&link);
    let unseen: Vec<i64> = app.links().iter().filter(|l| !l.linked && !l.seen).map(|l| l.id).collect();
    let refused = app.setup.refused_for(id, unseen == [id], Duration::from_millis(MCP_REFUSED_RECENT_MS));
    let mcp = if link.linked || link.seen {
        CheckState::Ok
    } else if refused {
        CheckState::Failed
    } else {
        CheckState::Waiting
    };
    let hooks = match hook_state {
        HookState::Linked if link.their_protocol.is_some_and(|p| p != app.rules.hook_protocol) => CheckState::Failed,
        HookState::Linked if link.their_protocol.is_none() => CheckState::Waiting,
        HookState::Linked => CheckState::Ok,
        HookState::Unknown => CheckState::Waiting,
        HookState::Setup | HookState::Reconnect => CheckState::Failed,
    };
    let (people, keys, stored, valid): (i64, i64, i64, i64) = app
        .db()
        .query_row(
            "SELECT (SELECT COUNT(person_id) FROM worlds WHERE connection_id = ?1), (SELECT COUNT(*) FROM worlds WHERE connection_id = ?1), COUNT(k.id), COUNT(k.id) - COUNT(k.invalid_at) FROM world_keys k JOIN worlds w ON w.id = k.world_id WHERE w.connection_id = ?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .unwrap_or((0, 0, 0, 0));
    let keys_refused = stored > 0 && valid == 0;
    Some(SetupChecks {
        connection_id: id,
        api,
        api_detail,
        blackshard_mcp,
        mcp,
        mcp_refused: mcp != CheckState::Ok && refused,
        hooks,
        hook_state,
        hook_protocol: app.rules.hook_protocol,
        blackshard_hook_protocol: link.their_protocol,
        person: if keys_refused {
            CheckState::Failed
        } else if people > 0 {
            CheckState::Ok
        } else {
            CheckState::Waiting
        },
        keys,
        keys_refused,
    })
}

async fn checks(State(app): State<Arc<App>>, Path(id): Path<i64>, Query(asked): Query<CheckQuery>) -> Response {
    match checks_of(&app, id, asked.now).await {
        Some(found) => Json(found).into_response(),
        None => refuse(SetupCode::UnknownConnection),
    }
}

pub fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/api/setup", get(overview))
        .route("/api/setup/connections", post(add))
        .route("/api/setup/connections/{id}", patch(change).delete(remove))
        .route("/api/setup/connections/{id}/secret", post(new_secret))
        .route("/api/setup/connections/{id}/checks", get(checks))
        .route_layer(from_fn_with_state(Arc::clone(&app), admin_only))
        .route_layer(from_fn(local_only))
        .with_state(app)
}

pub fn export(config: &ts_rs::Config) -> Result<(), String> {
    SetupView::export_all(config).map_err(|e| e.to_string())?;
    SetupError::export_all(config).map_err(|e| e.to_string())?;
    ConnectionDraft::export_all(config).map_err(|e| e.to_string())?;
    ConnectionSecret::export_all(config).map_err(|e| e.to_string())?;
    SetupChecks::export_all(config).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_must_be_http_and_names_are_trimmed() {
        assert_eq!(clean_address(None, "http://127.0.0.1:7731").unwrap(), "http://127.0.0.1:7731");
        assert_eq!(clean_address(Some(" https://ev.local:7731/ "), "x").unwrap(), "https://ev.local:7731");
        for bad in ["127.0.0.1:7731", "ftp://x", "http://", "http://a b", "http://x/?q=1"] {
            assert_eq!(clean_address(Some(bad), "x"), Err(SetupCode::BadAddress), "{bad}");
        }
        assert_eq!(clean_name(Some("  Ev   profili ")).unwrap(), "Ev profili");
        assert_eq!(clean_name(Some("   ")), Err(SetupCode::NameMissing));
        assert_eq!(clean_name(Some(&"a".repeat(90))).unwrap().len(), NAME_CHARS);
    }

    #[test]
    fn only_loopback_peers_count_as_this_computer() {
        assert!(is_local(&"127.0.0.1:5000".parse().unwrap()));
        assert!(is_local(&"[::1]:5000".parse().unwrap()));
        assert!(is_local(&"[::ffff:127.0.0.1]:5000".parse().unwrap()));
        assert!(!is_local(&"192.168.1.20:5000".parse().unwrap()));
        assert!(!is_local(&"[::ffff:10.0.0.2]:5000".parse().unwrap()));
        assert_eq!(mcp_url("127.0.0.1:7740".parse().unwrap(), false), "http://127.0.0.1:7740/mcp");
        assert_eq!(
            mcp_url("0.0.0.0:7740".parse().unwrap(), true),
            "https://127.0.0.1:7740/mcp",
            "the copied setting follows TLS"
        );
    }
}
