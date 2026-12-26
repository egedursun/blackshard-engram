use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::rejection::{BytesRejection, JsonRejection, QueryRejection};
use axum::extract::{Path, Query, State};
use axum::http::header::{CACHE_CONTROL, CONTENT_DISPOSITION, CONTENT_SECURITY_POLICY, CONTENT_TYPE, X_CONTENT_TYPE_OPTIONS};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::json;

use crate::app::{App, Session};
use crate::http::{failure, signed_in};
use crate::messages;
use crate::protocol::{
    ConversationPage, ConversationPatch, ConversationQuery, FileKind, MessagePage, MessageStatus, NewConversation, ServerEvent, SpeakerPatch, SpeakerSource,
};
use crate::ranged;
use crate::rules::FILES_DIR;
use crate::store;
use crate::text::Code;

#[derive(Debug, Default, Deserialize)]
pub struct PageQuery {
    #[serde(default)]
    pub offset: Option<usize>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Default, Deserialize)]
pub struct UploadQuery {
    #[serde(default)]
    pub name: Option<String>,
}

fn session_of(app: &App, headers: &HeaderMap) -> Result<Session, Response> {
    signed_in(app, headers).map(|(_, s)| s)
}

fn window(app: &App, offset: Option<usize>, limit: Option<usize>) -> Option<(usize, usize)> {
    let limit = limit.unwrap_or(app.rules.page_default).clamp(1, app.rules.page_max);
    let offset = offset.unwrap_or(0);
    (i64::try_from(offset).is_ok()).then_some((offset, limit))
}

fn next_of(offset: usize, shown: usize, total: i64) -> Option<i64> {
    let next = i64::try_from(offset.checked_add(shown)?).ok()?;
    (shown > 0 && next < total).then_some(next)
}

fn owned(app: &App, session: &Session, id: i64) -> Result<crate::protocol::ConversationView, Response> {
    match store::conversation(&app.db(), id) {
        Ok(Some((world, view))) if world == session.world_id => Ok(view),
        Ok(_) => Err(failure(Code::UnknownConversation)),
        Err(_) => Err(failure(Code::Storage)),
    }
}

fn clean_title(app: &App, title: &str) -> Option<String> {
    let title: String = title.chars().filter(|c| !c.is_control()).take(app.rules.rename_chars).collect();
    let title = title.trim().to_string();
    (!title.is_empty()).then_some(title)
}

pub async fn list(State(app): State<Arc<App>>, headers: HeaderMap, query: Result<Query<ConversationQuery>, QueryRejection>) -> Response {
    let session = match session_of(&app, &headers) {
        Ok(s) => s,
        Err(refused) => return refused,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let Some((offset, limit)) = window(&app, asked.offset, asked.limit) else {
        return failure(Code::BadRequest);
    };
    if asked.query.as_deref().is_some_and(|q| !crate::search::query_fits(q)) {
        return failure(Code::BadRequest);
    }
    let found = messages::list(
        &app.db(),
        session.world_id,
        asked.query.as_deref(),
        asked.sort.unwrap_or_default(),
        offset,
        limit,
    );
    match found {
        Ok((conversations, total)) => {
            let next_offset = next_of(offset, conversations.len(), total);
            let unread = store::unread_count(&app.db(), session.world_id).unwrap_or(0);
            Json(ConversationPage {
                conversations,
                total,
                next_offset,
                unread,
            })
            .into_response()
        }
        Err(_) => failure(Code::Storage),
    }
}

pub async fn create(State(app): State<Arc<App>>, headers: HeaderMap, body: Result<Json<NewConversation>, JsonRejection>) -> Response {
    let session = match session_of(&app, &headers) {
        Ok(s) => s,
        Err(refused) => return refused,
    };
    let Ok(Json(asked)) = body else { return failure(Code::BadRequest) };
    let title = asked.title.as_deref().and_then(|t| clean_title(&app, t)).unwrap_or_default();
    let view = {
        let db = app.db();
        store::add_conversation(&db, session.world_id, &title)
            .ok()
            .and_then(|id| store::conversation(&db, id).ok().flatten())
    };
    match view {
        Some((_, view)) => {
            app.emit(session.world_id, ServerEvent::Conversation(view.clone()));
            (StatusCode::CREATED, Json(view)).into_response()
        }
        None => failure(Code::Storage),
    }
}

pub async fn rename(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<i64>, body: Result<Json<ConversationPatch>, JsonRejection>) -> Response {
    let session = match session_of(&app, &headers) {
        Ok(s) => s,
        Err(refused) => return refused,
    };
    if let Err(refused) = owned(&app, &session, id) {
        return refused;
    }
    let Ok(Json(patch)) = body else { return failure(Code::BadRequest) };
    let Some(title) = clean_title(&app, &patch.title) else {
        return failure(Code::BadRequest);
    };
    let view = {
        let db = app.db();
        messages::rename(&db, id, &title).ok().and_then(|_| store::conversation(&db, id).ok().flatten())
    };
    match view {
        Some((_, view)) => {
            app.emit(session.world_id, ServerEvent::Conversation(view.clone()));
            Json(view).into_response()
        }
        None => failure(Code::Storage),
    }
}

pub async fn speaker(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<i64>, body: Result<Json<SpeakerPatch>, JsonRejection>) -> Response {
    let session = match session_of(&app, &headers) {
        Ok(s) => s,
        Err(refused) => return refused,
    };
    let view = match owned(&app, &session, id) {
        Ok(view) => view,
        Err(refused) => return refused,
    };
    let Ok(Json(patch)) = body else { return failure(Code::BadRequest) };
    if view.engram {
        return failure(Code::EngramSpeaker);
    }
    let view = {
        let db = app.db();
        store::set_conversation_speaker(&db, id, patch.speaker.as_deref(), SpeakerSource::Person)
            .ok()
            .and_then(|change| store::conversation(&db, id).ok().flatten().map(|(_, view)| (change, view)))
    };
    match view {
        Some((change, view)) => {
            if change == store::SpeakerChange::Changed {
                app.emit(session.world_id, ServerEvent::Conversation(view.clone()));
            }
            Json(view).into_response()
        }
        None => failure(Code::Storage),
    }
}

pub async fn remove(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<i64>) -> Response {
    let session = match session_of(&app, &headers) {
        Ok(s) => s,
        Err(refused) => return refused,
    };
    match app.delete_conversation(&session, id) {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(code) => failure(code),
    }
}

pub async fn page(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<i64>, query: Result<Query<PageQuery>, QueryRejection>) -> Response {
    let session = match session_of(&app, &headers) {
        Ok(s) => s,
        Err(refused) => return refused,
    };
    if let Err(refused) = owned(&app, &session, id) {
        return refused;
    }
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let Some((offset, limit)) = window(&app, asked.offset, asked.limit) else {
        return failure(Code::BadRequest);
    };
    let found = messages::page(&app.db(), id, offset, limit);
    match found {
        Ok((mut list, total)) => {
            for m in list.iter_mut().filter(|m| m.status == MessageStatus::Streaming) {
                m.text = app.chats.shown(m.message_id).unwrap_or_default();
            }
            let next_offset = next_of(offset, list.len(), total);
            Json(MessagePage {
                messages: list,
                total,
                next_offset,
            })
            .into_response()
        }
        Err(_) => failure(Code::Storage),
    }
}

pub async fn retry(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<i64>) -> Response {
    let session = match session_of(&app, &headers) {
        Ok(s) => s,
        Err(refused) => return refused,
    };
    match app.retry(&session, id) {
        Ok(()) => (StatusCode::ACCEPTED, Json(json!({}))).into_response(),
        Err(code) => failure(code),
    }
}

fn file_name(raw: Option<&str>) -> String {
    let name: String = raw
        .unwrap_or("")
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .chars()
        .filter(|c| !c.is_control())
        .collect();
    let name = name.trim().to_string();
    if name.is_empty() {
        "file".to_string()
    } else {
        name
    }
}

pub async fn upload(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    query: Result<Query<UploadQuery>, QueryRejection>,
    body: Result<Bytes, BytesRejection>,
) -> Response {
    let session = match session_of(&app, &headers) {
        Ok(s) => s,
        Err(refused) => return refused,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let bytes = match body {
        Ok(bytes) => bytes,
        Err(_) => return failure(Code::FilesTooLarge),
    };
    if bytes.is_empty() {
        return failure(Code::BadRequest);
    }
    if bytes.len() > app.rules.attachments_total_bytes {
        return failure(Code::FilesTooLarge);
    }
    let kept = messages::world_bytes(&app.db(), session.world_id).unwrap_or(0);
    if kept + bytes.len() as i64 > app.rules.world_files_bytes {
        app.note("world_files_full", &[("world", crate::log::Field::Num(session.world_id))]);
        let mut said = crate::text::text(Code::WorldFilesFull);
        let limit = size_label(app.rules.world_files_bytes);
        said.tr = crate::text::fill(&said.tr, &[("limit", &limit)]);
        said.en = crate::text::fill(&said.en, &[("limit", &limit)]);
        return (StatusCode::PAYLOAD_TOO_LARGE, Json(crate::protocol::ErrorAnswer { error: said })).into_response();
    }
    let name: String = file_name(asked.name.as_deref()).chars().take(app.rules.rename_chars).collect();
    let mime = headers
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(';').next().unwrap_or("").trim().to_ascii_lowercase())
        .filter(|v| !v.is_empty() && v.contains('/'))
        .unwrap_or_else(|| "application/octet-stream".to_string());
    let mime = crate::request::uploaded_mime(&mime, &bytes);
    let dir = app.data_dir.join(FILES_DIR);
    let path = dir.join(format!("att-{}", uuid::Uuid::new_v4().simple()));
    if crate::db::private_dir(&dir).is_err() || crate::db::private_file(&path).is_err() || std::fs::write(&path, &bytes).is_err() {
        return failure(Code::Storage);
    }
    let path_text = path.to_string_lossy().to_string();
    let added = messages::add_attachment(&app.db(), session.world_id, &name, &mime, bytes.len() as i64, &path_text);
    match added {
        Ok(id) => (
            StatusCode::CREATED,
            Json(crate::protocol::AttachmentView {
                attachment_id: id,
                chars: messages::chars_in(&path_text, &mime, &name, bytes.len() as i64),
                name,
                mime,
                size: bytes.len() as i64,
            }),
        )
            .into_response(),
        Err(_) => {
            let _ = std::fs::remove_file(&path);
            failure(Code::Storage)
        }
    }
}

fn size_label(bytes: i64) -> String {
    const MIB: i64 = 1024 * 1024;
    match bytes {
        b if b >= 1024 * MIB => format!("{} GB", b / (1024 * MIB)),
        b if b >= MIB => format!("{} MB", b / MIB),
        b => format!("{b} B"),
    }
}

pub fn encoded(name: &str) -> String {
    name.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'.' | b'-' | b'_' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn shown_inline(kind: FileKind, mime: &str) -> bool {
    match kind {
        FileKind::Image => matches!(mime, "image/png" | "image/jpeg" | "image/gif" | "image/webp"),
        FileKind::Audio => mime.starts_with("audio/"),
        FileKind::Document => false,
    }
}

pub fn playable_video(mime: &str) -> bool {
    matches!(mime, "video/mp4" | "video/webm" | "video/ogg" | "video/quicktime")
}

fn served_headers(mime: String, disposition: String) -> HeaderMap {
    let mut headers = HeaderMap::new();
    for (name, value) in [
        (CONTENT_TYPE, mime),
        (CONTENT_DISPOSITION, disposition),
        (X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        (CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox".to_string()),
        (CACHE_CONTROL, "private".to_string()),
    ] {
        if let Ok(v) = HeaderValue::from_str(&value) {
            headers.insert(name, v);
        }
    }
    headers
}

pub async fn attachment(State(app): State<Arc<App>>, method: Method, headers: HeaderMap, Path(id): Path<i64>) -> Response {
    let session = match session_of(&app, &headers) {
        Ok(s) => s,
        Err(refused) => return refused,
    };
    let Ok(Some((name, mime, path))) = messages::attachment_file(&app.db(), session.world_id, id) else {
        return failure(Code::UnknownFile);
    };
    let inline = shown_inline(FileKind::Image, &mime) || shown_inline(FileKind::Audio, &mime) || playable_video(&mime);
    let mime = if inline { mime } else { "application/octet-stream".to_string() };
    let disposition = format!("{}; filename*=UTF-8''{}", if inline { "inline" } else { "attachment" }, encoded(&name));
    match ranged::serve(std::path::Path::new(&path), &method, &headers, served_headers(mime, disposition)).await {
        Some(response) => response,
        None => failure(Code::UnknownFile),
    }
}

pub async fn file(State(app): State<Arc<App>>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Response {
    let session = match session_of(&app, &headers) {
        Ok(s) => s,
        Err(refused) => return refused,
    };
    let found = messages::file(&app.db(), session.world_id, &id);
    let Ok(Some(found)) = found else { return failure(Code::UnknownFile) };
    let inline = shown_inline(found.kind, &found.mime);
    let mime = if inline { found.mime.clone() } else { "application/octet-stream".to_string() };
    let disposition = format!("{}; filename*=UTF-8''{}", if inline { "inline" } else { "attachment" }, encoded(&found.name));
    match ranged::serve(std::path::Path::new(&found.path), &method, &headers, served_headers(mime, disposition)).await {
        Some(response) => response,
        None => failure(Code::UnknownFile),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uploaded_names_lose_their_folders_and_downloads_are_named_safely() {
        assert_eq!(file_name(Some("../../etc/passwd")), "passwd");
        assert_eq!(file_name(Some("C:\\Users\\a\\kira sözleşmesi.pdf")), "kira sözleşmesi.pdf");
        assert_eq!(file_name(None), "file");
        assert_eq!(encoded("şarkı \"1\".mp3"), "%C5%9Fark%C4%B1%20%221%22.mp3");
        assert!(!shown_inline(FileKind::Document, "image/svg+xml"));
        assert!(!shown_inline(FileKind::Image, "image/svg+xml"));
        assert!(shown_inline(FileKind::Audio, "audio/mpeg"));
        assert!(playable_video("video/mp4") && !playable_video("video/x-msvideo") && !playable_video("text/html"));
    }
}
