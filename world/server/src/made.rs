use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::rejection::QueryRejection;
use axum::extract::{Path, Query, State};
use axum::http::header::{
    ACCEPT_RANGES, CACHE_CONTROL, CONTENT_DISPOSITION, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_SECURITY_POLICY, CONTENT_TYPE, RANGE, X_CONTENT_TYPE_OPTIONS,
};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::app::{App, Session};
use crate::blackshard;
use crate::conversations::encoded;
use crate::db::unpack;
use crate::http::{failure, signed_in};
use crate::messages;
use crate::ranged;
use crate::rules::BLACKSHARD_FILES;
use crate::search::{fold, words};
use crate::store::{self, Sql};
use crate::text::Code;

#[derive(Debug, Default, Deserialize)]
pub struct ExportQuery {
    #[serde(default)]
    pub format: Option<String>,
    #[serde(default)]
    pub download: Option<u8>,
}

pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub fn valid_format(format: &str) -> bool {
    !format.is_empty() && format.len() <= 8 && format.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
}

pub fn binary(format: &str) -> bool {
    matches!(format, "xlsx" | "pptx")
}

fn mime_of(format: &str) -> &'static str {
    match format {
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "text/plain; charset=utf-8",
    }
}

pub struct Reach {
    pub base_url: String,
    pub key: String,
}

impl App {
    pub fn reach(&self, session: &Session) -> Option<Reach> {
        let key_row = messages::world_key(&self.db(), session.world_id).ok().flatten()?;
        let key = self.key_of(key_row)?;
        let link = self.link(session.connection_id)?;
        Some(Reach { base_url: link.base_url, key })
    }
}

pub async fn artifact(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, query: Result<Query<ExportQuery>, QueryRejection>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let format = asked.format.unwrap_or_else(|| "md".to_string()).to_ascii_lowercase();
    if !valid_id(&id) || !valid_format(&format) {
        return failure(Code::BadRequest);
    }
    let Some(reach) = app.reach(&session) else {
        return failure(Code::WorldClosedNoKey);
    };
    let url = format!("{}{BLACKSHARD_FILES}{id}.{format}", reach.base_url.trim_end_matches('/'));
    let Some(fetched) = blackshard::fetch_file(
        &app.http,
        &url,
        &reach.key,
        Duration::from_millis(app.rules.file_fetch_ms),
        app.rules.file_fetch_bytes,
    )
    .await
    else {
        return failure(Code::UnknownFile);
    };
    let download = asked.download == Some(1) || binary(&format);
    let name = fetched.name.unwrap_or_else(|| format!("{id}.{format}"));
    let disposition = format!("{}; filename*=UTF-8''{}", if download { "attachment" } else { "inline" }, encoded(&name));
    let mime = if download {
        mime_of(&format).to_string()
    } else {
        "text/plain; charset=utf-8".to_string()
    };
    (
        StatusCode::OK,
        [
            (CONTENT_TYPE, mime),
            (CONTENT_DISPOSITION, disposition),
            (X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
            (CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox".to_string()),
            (CACHE_CONTROL, "no-store".to_string()),
        ],
        fetched.bytes,
    )
        .into_response()
}

pub const MADE_KINDS: [&str; 5] = ["artifacts", "drawings", "songs", "tasks", "written"];
pub const LIBRARY_KINDS: [&str; 4] = ["artifacts", "drawings", "songs", "written"];
pub const MADE_PAGE: usize = 40;
pub const MADE_PAGE_MAX: usize = 100;
pub const MADE_SCAN_PAGE: usize = 200;
pub const MADE_SCAN_MAX: usize = 400;
pub const MADE_TOOLS: [&str; 3] = ["artifact_", "draw", "compose"];
pub const MAKERS: [&str; 5] = ["artifact_create", "artifact_str_replace", "artifact_insert", "draw", "compose"];
const WHERE_ROWS: usize = 50;

type MadeRow = (String, String, Option<Vec<u8>>, Option<Vec<u8>>);

#[derive(Debug, Default, Deserialize)]
pub struct MadeQuery {
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub offset: Option<usize>,
    #[serde(default)]
    pub limit: Option<usize>,
    #[serde(default)]
    pub query: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
pub struct FileQuery {
    #[serde(default)]
    pub ext: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
pub struct WhereQuery {
    #[serde(default)]
    pub id: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Made {
    id: String,
    title: String,
    kind: Option<String>,
    language: Option<String>,
    version: Option<i64>,
    lines: Option<i64>,
    chars: Option<i64>,
    updated_at: Option<i64>,
    created_at: Option<i64>,
    prompt: Option<String>,
    width: Option<i64>,
    height: Option<i64>,
    style: Option<String>,
    bpm: Option<i64>,
    keyscale: Option<String>,
    duration_ms: Option<i64>,
    details: Option<String>,
    status: Option<String>,
    due: Option<String>,
    own: Option<bool>,
    path: Option<String>,
    folder: Option<bool>,
    missing: Option<bool>,
    bytes: Option<i64>,
    mime: Option<String>,
}

pub fn task_view(v: &Value, own: bool) -> Value {
    let mut m: Made = serde_json::from_value(v.clone()).unwrap_or_default();
    m.own = Some(own);
    m.shown("tasks")
}

impl Made {
    fn shown(&self, kind: &str) -> Value {
        match kind {
            "drawings" => {
                json!({ "id": self.id, "title": self.title, "prompt": self.prompt.clone().unwrap_or_default(), "width": self.width, "height": self.height, "created_at": self.created_at.unwrap_or(0) })
            }
            "tasks" => {
                json!({ "id": self.id, "title": self.title, "details": self.details.clone().unwrap_or_default(), "status": self.status.clone().unwrap_or_else(|| "open".to_string()), "due": self.due, "updated_at": self.updated_at.or(self.created_at).unwrap_or(0), "own": self.own.unwrap_or(false) })
            }
            "written" => {
                json!({ "id": self.id, "title": self.title, "path": self.path.clone().unwrap_or_default(), "folder": self.folder.unwrap_or(false), "missing": self.missing.unwrap_or(false), "bytes": self.bytes.unwrap_or(0), "mime": self.mime, "created_at": self.created_at.unwrap_or(0), "updated_at": self.updated_at.or(self.created_at).unwrap_or(0) })
            }
            "songs" => {
                json!({ "id": self.id, "title": self.title, "style": self.style.clone().unwrap_or_default(), "bpm": self.bpm, "key": self.keyscale, "duration_ms": self.duration_ms, "created_at": self.created_at.unwrap_or(0) })
            }
            _ => {
                json!({ "id": self.id, "title": self.title, "kind": self.kind.clone().unwrap_or_else(|| "document".to_string()), "language": self.language, "version": self.version.unwrap_or(1), "lines": self.lines, "chars": self.chars, "updated_at": self.updated_at.or(self.created_at).unwrap_or(0), "own": self.own.unwrap_or(false) })
            }
        }
    }

    fn haystack(&self) -> String {
        fold(
            &[
                Some(self.title.as_str()),
                self.prompt.as_deref(),
                self.style.as_deref(),
                self.details.as_deref(),
                self.path.as_deref(),
            ]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" "),
        )
    }
}

pub fn matches(haystack: &str, wanted: &[String]) -> bool {
    wanted.iter().all(|w| haystack.contains(w.as_str()))
}

struct Listed {
    items: Vec<Made>,
    total: usize,
    next_offset: Option<usize>,
}

async fn listed(app: &App, reach: &Reach, kind: &str, offset: usize, limit: usize) -> Result<Listed, Code> {
    let list = if kind == "written" {
        crate::rules::BLACKSHARD_MADE.to_string()
    } else {
        format!("{}{kind}", crate::rules::BLACKSHARD_STATE)
    };
    let url = format!("{}{list}?offset={offset}&limit={limit}", reach.base_url.trim_end_matches('/'));
    let response = app
        .http
        .get(&url)
        .bearer_auth(&reach.key)
        .timeout(Duration::from_millis(app.rules.file_fetch_ms))
        .send()
        .await
        .map_err(|_| Code::Unreachable)?;
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        let page = crate::blackshard::json_of(response, app.rules.upstream_json_bytes).await;
        return Err(crate::controls::refused(status, &page.unwrap_or(Value::Null)));
    }
    let page = crate::blackshard::json_answer(response, app.rules.upstream_json_bytes).await?;
    let items = page["items"]
        .as_array()
        .ok_or(Code::NotBlackshard)?
        .iter()
        .filter_map(|v| serde_json::from_value::<Made>(v.clone()).ok())
        .filter(|m| valid_id(&m.id))
        .collect();
    Ok(Listed {
        items,
        total: page["total"].as_u64().unwrap_or(0) as usize,
        next_offset: page["next_offset"].as_u64().map(|n| n as usize),
    })
}

pub async fn made(State(app): State<Arc<App>>, headers: HeaderMap, query: Result<Query<MadeQuery>, QueryRejection>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let kind = asked.kind.unwrap_or_else(|| "artifacts".to_string());
    if kind != "all" && !MADE_KINDS.contains(&kind.as_str()) {
        return failure(Code::BadRequest);
    }
    if asked.query.as_deref().is_some_and(|q| !crate::search::query_fits(q)) {
        return failure(Code::BadRequest);
    }
    let offset = asked.offset.unwrap_or(0);
    let limit = asked.limit.unwrap_or(MADE_PAGE).clamp(1, MADE_PAGE_MAX);
    let wanted = words(asked.query.as_deref().unwrap_or(""));
    let Some(reach) = app.reach(&session) else {
        return failure(Code::WorldClosedNoKey);
    };
    if kind == "all" {
        return library(&app, &reach, &wanted, offset, limit).await;
    }
    if wanted.is_empty() {
        let page = match listed(&app, &reach, &kind, offset, limit).await {
            Ok(page) => page,
            Err(code) => return failure(code),
        };
        let items: Vec<Value> = page.items.iter().map(|m| m.shown(&kind)).collect();
        return Json(json!({ "kind": kind, "items": items, "total": page.total, "next_offset": page.next_offset })).into_response();
    }
    let mut found: Vec<Made> = Vec::new();
    let mut at = 0;
    while at < MADE_SCAN_MAX {
        let page = match listed(&app, &reach, &kind, at, MADE_SCAN_PAGE.min(MADE_SCAN_MAX - at)).await {
            Ok(page) => page,
            Err(code) => return failure(code),
        };
        let seen = page.items.len();
        found.extend(page.items.into_iter().filter(|m| matches(&m.haystack(), &wanted)));
        match page.next_offset {
            Some(next) if next > at && seen > 0 => at = next,
            _ => break,
        }
    }
    let total = found.len();
    let items: Vec<Value> = found.iter().skip(offset).take(limit).map(|m| m.shown(&kind)).collect();
    let shown = offset + items.len();
    Json(json!({ "kind": kind, "items": items, "total": total, "next_offset": (shown < total).then_some(shown) })).into_response()
}

async fn library(app: &App, reach: &Reach, wanted: &[String], offset: usize, limit: usize) -> Response {
    let mut found: Vec<(&str, Made)> = Vec::new();
    for kind in LIBRARY_KINDS {
        let mut at = 0;
        while at < MADE_SCAN_MAX {
            let page = match listed(app, reach, kind, at, MADE_SCAN_PAGE.min(MADE_SCAN_MAX - at)).await {
                Ok(page) => page,
                Err(code) => return failure(code),
            };
            let seen = page.items.len();
            found.extend(page.items.into_iter().filter(|m| matches(&m.haystack(), wanted)).map(|m| (kind, m)));
            match page.next_offset {
                Some(next) if next > at && seen > 0 => at = next,
                _ => break,
            }
        }
    }
    found.sort_by_key(|(_, m)| std::cmp::Reverse(m.updated_at.or(m.created_at).unwrap_or(0)));
    let total = found.len();
    let items: Vec<Value> = found
        .iter()
        .skip(offset)
        .take(limit)
        .map(|(kind, m)| {
            let mut shown = m.shown(kind);
            shown["made"] = json!(kind);
            shown["updated_at"] = json!(m.updated_at.or(m.created_at).unwrap_or(0));
            shown
        })
        .collect();
    let shown = offset + items.len();
    Json(json!({ "kind": "all", "items": items, "total": total, "next_offset": (shown < total).then_some(shown) })).into_response()
}

fn media_mime(ext: &str) -> Option<&'static str> {
    match ext {
        "png" => Some("image/png"),
        "mp3" => Some("audio/mpeg"),
        _ => None,
    }
}

fn upstream_len(response: &reqwest::Response, name: reqwest::header::HeaderName) -> Option<u64> {
    response.headers().get(name).and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse().ok())
}

fn upstream_total(response: &reqwest::Response) -> Option<u64> {
    response
        .headers()
        .get(reqwest::header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.rsplit_once('/'))
        .and_then(|(_, total)| total.trim().parse().ok())
}

pub async fn made_file(
    State(app): State<Arc<App>>,
    method: Method,
    headers: HeaderMap,
    Path(id): Path<String>,
    query: Result<Query<FileQuery>, QueryRejection>,
) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let ext = asked.ext.unwrap_or_default().to_ascii_lowercase();
    let Some(mime) = media_mime(&ext) else { return failure(Code::BadRequest) };
    if !valid_id(&id) {
        return failure(Code::BadRequest);
    }
    let Some(reach) = app.reach(&session) else {
        return failure(Code::WorldClosedNoKey);
    };
    let url = format!("{}{BLACKSHARD_FILES}{id}.{ext}", reach.base_url.trim_end_matches('/'));
    let range = headers.get(RANGE).and_then(|v| v.to_str().ok());
    let head = method == Method::HEAD;
    let Some(upstream) = blackshard::open_file(&app.http, &url, &reach.key, Duration::from_millis(app.rules.file_fetch_ms), range, head).await else {
        return failure(Code::UnknownFile);
    };
    let most = app.rules.file_fetch_bytes as u64;
    if upstream.status() == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
        return ranged::unsatisfiable(upstream_total(&upstream).unwrap_or(0));
    }
    let name = blackshard::file_name(upstream.headers()).unwrap_or_else(|| format!("{id}.{ext}"));
    let mut out = HeaderMap::new();
    for (key, value) in [
        (CONTENT_TYPE, mime.to_string()),
        (CONTENT_DISPOSITION, format!("inline; filename*=UTF-8''{}", encoded(&name))),
        (X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        (CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox".to_string()),
        (CACHE_CONTROL, "private, max-age=600".to_string()),
    ] {
        if let Ok(v) = HeaderValue::from_str(&value) {
            out.insert(key, v);
        }
    }
    let partial = upstream.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    let (status, skip, take) = if partial {
        let Some(total) = upstream_total(&upstream).filter(|t| *t <= most) else {
            return failure(Code::UnknownFile);
        };
        let count = upstream_len(&upstream, reqwest::header::CONTENT_LENGTH);
        for key in [CONTENT_RANGE, CONTENT_LENGTH] {
            if let Some(v) = upstream.headers().get(key.as_str()).and_then(|v| HeaderValue::from_bytes(v.as_bytes()).ok()) {
                out.insert(key, v);
            }
        }
        out.insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
        (StatusCode::PARTIAL_CONTENT, 0, count.unwrap_or(total))
    } else {
        match upstream_len(&upstream, reqwest::header::CONTENT_LENGTH) {
            Some(len) if len > most => return failure(Code::UnknownFile),
            Some(len) => match ranged::framed(ranged::Span::of(&headers, len), len, &mut out) {
                Some(framed) => framed,
                None => return ranged::unsatisfiable(len),
            },
            None if head => (StatusCode::OK, 0, 0),
            None => (StatusCode::OK, 0, most),
        }
    };
    if head {
        return (status, out).into_response();
    }
    let idle = Duration::from_millis(app.rules.file_idle_ms);
    let body = ranged::window(Box::pin(blackshard::idle_bounded(upstream.bytes_stream(), idle)), skip, take);
    (status, out, Body::from_stream(body)).into_response()
}

pub fn made_tool(name: &str) -> bool {
    MADE_TOOLS.iter().any(|p| name.starts_with(p))
}

fn id_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '-' || c == '_'
}

pub fn mentions(text: &str, id: &str) -> bool {
    text.match_indices(id).any(|(at, _)| {
        let before = text[..at].chars().next_back().is_none_or(|c| !id_char(c));
        let after = text[at + id.len()..].chars().next().is_none_or(|c| !id_char(c));
        before && after
    })
}

pub fn made_in(conn: &Connection, world_id: i64, id: &str) -> Sql<Option<i64>> {
    let Some(expr) = crate::activity::match_expr(id) else { return Ok(None) };
    let mut stmt = conn.prepare(
        "SELECT a.job_id, a.name, a.input, a.result FROM activity_log a JOIN activity_fts ON activity_fts.rowid = a.id
         WHERE a.world_id = ?1 AND a.job_id IS NOT NULL AND activity_fts MATCH ?2 ORDER BY a.started_at ASC, a.id ASC LIMIT ?3",
    )?;
    let mut rows: Vec<MadeRow> = stmt
        .query_map(params![world_id, expr, WHERE_ROWS as i64], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
        .collect::<Sql<_>>()?;
    rows.retain(|(_, name, _, _)| made_tool(name));
    rows.sort_by_key(|(_, name, _, _)| !MAKERS.contains(&name.as_str()));
    for (job_id, _, input, result) in rows {
        let said = [result, input].into_iter().flatten().any(|b| mentions(&unpack(&b), id));
        if !said {
            continue;
        }
        let Some(job) = store::job(conn, &job_id)? else { continue };
        let Some(conversation) = store::job_conversation(conn, &job)? else { continue };
        let live: Option<i64> = conn
            .query_row(
                "SELECT id FROM conversations WHERE id = ?1 AND world_id = ?2 AND deleted_at IS NULL",
                params![conversation, world_id],
                |r| r.get(0),
            )
            .optional()?;
        if live.is_some() {
            return Ok(live);
        }
    }
    Ok(None)
}

pub async fn made_where(State(app): State<Arc<App>>, headers: HeaderMap, query: Result<Query<WhereQuery>, QueryRejection>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let id = asked.id.unwrap_or_default();
    if !valid_id(&id) {
        return failure(Code::BadRequest);
    }
    let found = made_in(&app.db(), session.world_id, &id);
    match found {
        Ok(conversation_id) => Json(json!({ "conversation_id": conversation_id })).into_response(),
        Err(_) => failure(Code::Internal),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_ids_and_short_formats_reach_blackshard() {
        assert!(valid_id("a1-B_2"));
        assert!(!valid_id("../x"));
        assert!(!valid_id(""));
        assert!(valid_format("xlsx"));
        assert!(valid_format("md"));
        assert!(!valid_format("x/y"));
        assert!(!valid_format("MD"));
        assert!(binary("pptx") && binary("xlsx") && !binary("csv"));
    }

    #[test]
    fn made_items_are_matched_by_every_folded_word_and_only_made_tools_count() {
        let song = Made {
            id: "s1".into(),
            title: "Akşam Şarkısı".into(),
            style: Some("Lo-fi".into()),
            ..Made::default()
        };
        assert!(matches(&song.haystack(), &words("şarki LO")));
        assert!(!matches(&song.haystack(), &words("şarkı caz")));
        assert_eq!(song.shown("songs")["key"], Value::Null);
        assert!(mentions("{\"id\":\"a1\"}", "a1") && mentions("/v1/files/a1.png", "a1") && !mentions("a1-x", "a1") && !mentions("ba1", "a1"));
        assert!(made_tool("artifact_create") && made_tool("draw") && made_tool("compose") && !made_tool("web_search"));
    }
}
