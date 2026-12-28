use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use axum::body::{Body, Bytes};
use axum::extract::{Path, Query, State};
use axum::http::header::{CACHE_CONTROL, CONTENT_DISPOSITION, CONTENT_LENGTH, CONTENT_SECURITY_POLICY, CONTENT_TYPE, X_CONTENT_TYPE_OPTIONS};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use base64::Engine;
use futures_util::StreamExt;
use serde_json::{json, Value};

use crate::app::{App, Session};
use crate::http::{failure, signed_in};
use crate::log::Field;
use crate::mirror::{self, ChatRow};
use crate::protocol::{CollectiveView, MessageView};
use crate::rules::{BLACKSHARD_COLLECTIVE, BLACKSHARD_FILES, PHOTO_CACHE_SECONDS, PHOTO_MAX_BYTES, RATING_MAX, RATING_MIN};
use crate::text::{text, Code};

pub const OFFER_VERBS: [&str; 2] = ["accept", "decline"];
pub const MESSAGE_VERBS: [&str; 2] = ["rate", "cancel"];

struct Reach {
    session: Session,
    row: ChatRow,
    base: String,
    key: String,
    key_row: i64,
}

fn refused(code: Code, detail: Option<String>) -> Response {
    let status = match code {
        Code::CollectiveOwnerOnly => StatusCode::FORBIDDEN,
        Code::EngramChatGone | Code::UnknownConversation | Code::UnknownFile => StatusCode::NOT_FOUND,
        Code::Unreachable | Code::BlackshardLocked => StatusCode::SERVICE_UNAVAILABLE,
        Code::KeyInvalidated => StatusCode::UNAUTHORIZED,
        Code::BadRequest => StatusCode::BAD_REQUEST,
        _ => StatusCode::CONFLICT,
    };
    (status, Json(json!({ "error": text(code), "detail": detail }))).into_response()
}

fn reach(app: &App, headers: &HeaderMap, chat: &str) -> Result<Reach, Response> {
    let (_, session) = signed_in(app, headers)?;
    let row = mirror::chat(&app.db(), session.world_id, chat)
        .ok()
        .flatten()
        .ok_or_else(|| failure(Code::UnknownConversation))?;
    let (base, key, key_row) = app.reach_of(session.world_id).ok_or_else(|| failure(Code::WorldClosedNoKey))?;
    Ok(Reach {
        session,
        row,
        base,
        key,
        key_row,
    })
}

enum Answer {
    Ok(Value),
    Failed(Response),
}

async fn call(app: &App, r: &Reach, method: reqwest::Method, path: &str, body: Option<Value>, wait: Duration) -> Answer {
    call_at(app, (&r.base, &r.key, r.key_row), method, path, body, wait).await
}

async fn call_at(app: &App, (base, key, key_row): (&str, &str, i64), method: reqwest::Method, path: &str, body: Option<Value>, wait: Duration) -> Answer {
    let url = format!("{}{path}", base.trim_end_matches('/'));
    let mut request = app.http.request(method, &url).bearer_auth(key).timeout(wait);
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = match request.send().await {
        Ok(response) => response,
        Err(_) => return Answer::Failed(refused(Code::Unreachable, None)),
    };
    let status = response.status().as_u16();
    let value: Value = crate::blackshard::json_of(response, app.rules.upstream_json_bytes).await.unwrap_or(Value::Null);
    let detail = value.pointer("/error/message").and_then(Value::as_str).map(str::to_string);
    match status {
        200..=299 => Answer::Ok(value),
        401 => {
            app.invalidate_key(key_row);
            Answer::Failed(refused(Code::KeyInvalidated, None))
        }
        403 => Answer::Failed(refused(Code::CollectiveOwnerOnly, detail)),
        404 => Answer::Failed(refused(Code::EngramChatGone, detail)),
        _ if crate::blackshard::signed_out(status, &value) => Answer::Failed(refused(Code::BlackshardLocked, None)),
        _ => Answer::Failed(refused(Code::CollectiveRefused, detail)),
    }
}

fn plain_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= crate::rules::CHAT_ID_MAX && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub async fn state(State(app): State<Arc<App>>, headers: HeaderMap, Path(chat): Path<String>) -> Response {
    let r = match reach(&app, &headers, &chat) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    let wait = Duration::from_millis(app.rules.collective_fetch_ms);
    let (talks_path, offers_path) = (
        format!("{BLACKSHARD_COLLECTIVE}conversations/{chat}"),
        format!("{BLACKSHARD_COLLECTIVE}offers?conversation={chat}"),
    );
    let talks = call(&app, &r, reqwest::Method::GET, &talks_path, None, wait);
    let offers = call(&app, &r, reqwest::Method::GET, &offers_path, None, wait);
    let (talks, offers) = tokio::join!(talks, offers);
    let talks = match talks {
        Answer::Ok(v) => v,
        Answer::Failed(response) => return response,
    };
    let offers = match offers {
        Answer::Ok(v) => v,
        Answer::Failed(response) => return response,
    };
    let owner = talks.get("owner").and_then(Value::as_bool).unwrap_or(false);
    let limit = if owner {
        match call(&app, &r, reqwest::Method::GET, &format!("{BLACKSHARD_COLLECTIVE}settings"), None, wait).await {
            Answer::Ok(v) => v.get("payLimitMicro").and_then(Value::as_i64),
            Answer::Failed(_) => None,
        }
    } else {
        None
    };
    Json(json!({
        "chat_id": r.row.chat_id,
        "conversation_id": r.row.conversation_id,
        "conversations": talks.get("conversations").cloned().unwrap_or(json!([])),
        "offers": offers.get("offers").cloned().unwrap_or(json!([])),
        "owner": owner,
        "specters": talks.get("specters").filter(|v| v.is_object()).cloned().unwrap_or(json!({})),
        "pay_limit_micro": limit,
    }))
    .into_response()
}

pub const ROOM_QUERY: [&str; 4] = ["limit", "before_seq", "after_seq", "changed_after"];
pub const ROOM_KEYS: [&str; 4] = ["id", "kind", "createdAt", "updatedAt"];
pub const ROOM_PERSON_KEYS: [&str; 8] = ["peer", "name", "conversation", "specters", "names", "priceMicro", "removed", "joinedAt"];
pub const ROOM_LINE_KEYS: [&str; 10] = ["seq", "speaker", "to", "text", "files", "kind", "message", "hidden", "at", "asked"];
pub const TALK_KEYS: [&str; 18] = [
    "id",
    "direction",
    "peer",
    "conversation",
    "sessionId",
    "chatMessage",
    "specters",
    "priceMicro",
    "heldMicro",
    "chargedMicro",
    "state",
    "reason",
    "createdAt",
    "updatedAt",
    "rating",
    "ratingState",
    "ratingBy",
    "ratingUntil",
];
pub const ROOM_PAGE_KEYS: [&str; 3] = ["moreBefore", "moreAfter", "spentMicro"];
const ROOM_NOTES: [&str; 3] = ["offer", "decision", "dropped"];

fn picked(v: &Value, keys: &[&str]) -> Value {
    Value::Object(keys.iter().filter_map(|k| v.get(*k).map(|x| (k.to_string(), x.clone()))).collect())
}

fn listed(v: Option<&Value>, keys: &[&str]) -> Vec<Value> {
    v.and_then(Value::as_array)
        .map(|l| l.iter().map(|x| picked(x, keys)).collect())
        .unwrap_or_default()
}

fn mirrored_of(app: &App, row: &ChatRow) -> Vec<MessageView> {
    let db = app.db();
    let ids: Vec<i64> = db
        .prepare("SELECT message_id FROM engram_messages WHERE conversation_id = ?1 AND chat_id = ?2 ORDER BY message_id")
        .and_then(|mut stmt| stmt.query_map(rusqlite::params![row.conversation_id, row.chat_id], |r| r.get(0))?.collect())
        .unwrap_or_default();
    ids.into_iter().filter_map(|id| crate::store::message(&db, id).ok().flatten()).collect()
}

fn view(m: &MessageView) -> Option<&CollectiveView> {
    m.collective.as_deref()
}

fn room_of(v: &Value, mirrored: &[MessageView]) -> Value {
    let id = v.pointer("/room/id").and_then(Value::as_str).unwrap_or("");
    let people = listed(v.get("people"), &ROOM_PERSON_KEYS);
    let conversations: Vec<&str> = people.iter().filter_map(|p| p.get("conversation").and_then(Value::as_str)).collect();
    let said: Vec<Value> = listed(v.get("said"), &ROOM_LINE_KEYS)
        .into_iter()
        .map(|mut line| {
            let reply = line.get("message").and_then(Value::as_str).map(str::to_string);
            let world = reply.and_then(|r| {
                mirrored
                    .iter()
                    .find(|m| view(m).is_some_and(|c| c.kind == "reply" && c.reply.as_deref() == Some(r.as_str())))
            });
            line["world"] = json!(world);
            line
        })
        .collect();
    let notes: Vec<&MessageView> = mirrored
        .iter()
        .filter(|m| {
            view(m).is_some_and(|c| {
                ROOM_NOTES.contains(&c.kind.as_str())
                    && (c.room.as_deref() == Some(id) || c.conversation.as_deref().is_some_and(|k| conversations.contains(&k)))
            })
        })
        .collect();
    let mut out = picked(v, &ROOM_PAGE_KEYS);
    out["room"] = picked(v.get("room").unwrap_or(&Value::Null), &ROOM_KEYS);
    out["people"] = json!(people);
    out["messages"] = json!(listed(v.get("messages"), &TALK_KEYS));
    out["said"] = json!(said);
    out["notes"] = json!(notes);
    out
}

pub async fn rooms(State(app): State<Arc<App>>, headers: HeaderMap, Path(chat): Path<String>, Query(asked): Query<HashMap<String, String>>) -> Response {
    let mut query: Vec<String> = Vec::new();
    for key in ROOM_QUERY {
        if let Some(value) = asked.get(key) {
            match value.trim().parse::<u64>() {
                Ok(n) if i64::try_from(n).is_ok() => query.push(format!("{key}={n}")),
                _ => return failure(Code::BadRequest),
            }
        }
    }
    let r = match reach(&app, &headers, &chat) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    let path = format!(
        "{BLACKSHARD_COLLECTIVE}rooms/{}{}{}",
        r.row.chat_id,
        if query.is_empty() { "" } else { "?" },
        query.join("&")
    );
    match call(
        &app,
        &r,
        reqwest::Method::GET,
        &path,
        None,
        Duration::from_millis(app.rules.collective_fetch_ms),
    )
    .await
    {
        Answer::Ok(v) => {
            let mirrored = mirrored_of(&app, &r.row);
            let rooms: Vec<Value> = v
                .get("rooms")
                .and_then(Value::as_array)
                .map(|l| l.iter().map(|room| room_of(room, &mirrored)).collect())
                .unwrap_or_default();
            Json(json!({
                "chat_id": r.row.chat_id,
                "conversation_id": r.row.conversation_id,
                "rooms": rooms,
                "changedAt": v.get("changedAt").and_then(Value::as_i64).unwrap_or(0),
            }))
            .into_response()
        }
        Answer::Failed(response) => response,
    }
}

pub async fn working(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<i64>) -> Response {
    let (_, session) = match signed_in(&app, &headers) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    let chats = {
        let db = app.db();
        match crate::store::conversation(&db, id) {
            Ok(Some((world, _))) if world == session.world_id => {}
            Ok(_) => return failure(Code::UnknownConversation),
            Err(_) => return failure(Code::Storage),
        }
        match mirror::chats_of_conversation(&db, id) {
            Ok(chats) => chats,
            Err(_) => return failure(Code::Storage),
        }
    };
    let mut working: Vec<Value> = Vec::new();
    if chats.is_empty() {
        return Json(json!({ "working": working })).into_response();
    }
    let Some((base, key, key_row)) = app.reach_of(session.world_id) else {
        return failure(Code::WorldClosedNoKey);
    };
    let wait = Duration::from_millis(app.rules.collective_fetch_ms);
    for row in chats {
        let path = format!("{BLACKSHARD_COLLECTIVE}offers?conversation={}", row.chat_id);
        let r = Reach {
            session: session.clone(),
            row,
            base: base.clone(),
            key: key.clone(),
            key_row,
        };
        let offers = match call(&app, &r, reqwest::Method::GET, &path, None, wait).await {
            Answer::Ok(v) => v.get("offers").and_then(Value::as_array).cloned().unwrap_or_default(),
            Answer::Failed(response) => return response,
        };
        for o in offers.iter().filter(|o| o.get("state").and_then(Value::as_str) == Some("accepted")) {
            let Some(peer) = o.get("peer").and_then(Value::as_str) else { continue };
            if working.iter().any(|w| w["peer"] == peer) {
                continue;
            }
            let name = o.get("peerName").and_then(Value::as_str).filter(|n| !n.trim().is_empty());
            working.push(json!({ "peer": peer, "name": name, "offer": o.get("id").cloned().unwrap_or(Value::Null) }));
        }
    }
    Json(json!({ "working": working })).into_response()
}

pub async fn offer(State(app): State<Arc<App>>, headers: HeaderMap, Path((chat, id, verb)): Path<(String, String, String)>) -> Response {
    if !OFFER_VERBS.contains(&verb.as_str()) || !plain_id(&id) {
        return failure(Code::BadRequest);
    }
    let r = match reach(&app, &headers, &chat) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    let guard = format!("offer:{}:{id}", r.session.world_id);
    if !app.mirror.begin_action(&guard) {
        return refused(Code::CollectiveBusy, None);
    }
    let wait = Duration::from_millis(if verb == "accept" {
        app.rules.collective_accept_ms
    } else {
        app.rules.collective_fetch_ms
    });
    let done = call(
        &app,
        &r,
        reqwest::Method::POST,
        &format!("{BLACKSHARD_COLLECTIVE}offers/{id}/{verb}"),
        Some(json!({})),
        wait,
    )
    .await;
    app.mirror.end_action(&guard);
    app.note("collective_offer", &[("world", Field::Num(r.session.world_id)), ("verb", Field::Id(&verb))]);
    match done {
        Answer::Ok(v) => {
            let offer = v.get("offer").cloned().unwrap_or(Value::Null);
            app.decided(r.session.world_id, &r.row.chat_id, &offer, verb == "accept");
            Json(json!({ "offer": offer })).into_response()
        }
        Answer::Failed(response) => response,
    }
}

pub async fn message(State(app): State<Arc<App>>, headers: HeaderMap, Path((chat, id, verb)): Path<(String, String, String)>, body: Bytes) -> Response {
    if !MESSAGE_VERBS.contains(&verb.as_str()) || !plain_id(&id) {
        return failure(Code::BadRequest);
    }
    let asked: Value = serde_json::from_slice(&body).unwrap_or(json!({}));
    let sent = if verb == "rate" {
        match asked.get("score").and_then(Value::as_i64).filter(|s| (RATING_MIN..=RATING_MAX).contains(s)) {
            Some(score) => json!({ "score": score }),
            None => return failure(Code::BadRequest),
        }
    } else {
        json!({})
    };
    let r = match reach(&app, &headers, &chat) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    let guard = format!("message:{}:{id}:{verb}", r.session.world_id);
    if !app.mirror.begin_action(&guard) {
        return refused(Code::CollectiveBusy, None);
    }
    let done = call(
        &app,
        &r,
        reqwest::Method::POST,
        &format!("{BLACKSHARD_COLLECTIVE}messages/{id}/{verb}"),
        Some(sent),
        Duration::from_millis(app.rules.collective_fetch_ms),
    )
    .await;
    app.mirror.end_action(&guard);
    match done {
        Answer::Ok(v) => {
            app.emit(
                r.session.world_id,
                crate::protocol::ServerEvent::Collective(crate::protocol::CollectiveChanged {
                    conversation_id: r.row.conversation_id,
                    chat_id: r.row.chat_id.clone(),
                }),
            );
            Json(json!({ "message": v.get("message").cloned().unwrap_or(Value::Null) })).into_response()
        }
        Answer::Failed(response) => response,
    }
}

pub async fn report(State(app): State<Arc<App>>, headers: HeaderMap, Path(chat): Path<String>, body: Bytes) -> Response {
    let Ok(mut asked) = serde_json::from_slice::<Value>(&body) else {
        return failure(Code::BadRequest);
    };
    if !asked.is_object() {
        return failure(Code::BadRequest);
    }
    let r = match reach(&app, &headers, &chat) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    asked["conversation"] = json!(r.row.chat_id);
    match call(
        &app,
        &r,
        reqwest::Method::POST,
        &format!("{BLACKSHARD_COLLECTIVE}report"),
        Some(asked),
        Duration::from_millis(app.rules.collective_fetch_ms),
    )
    .await
    {
        Answer::Ok(v) => Json(v).into_response(),
        Answer::Failed(response) => response,
    }
}

pub async fn letters(State(app): State<Arc<App>>, headers: HeaderMap, Path(chat): Path<String>) -> Response {
    let r = match reach(&app, &headers, &chat) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    match call(
        &app,
        &r,
        reqwest::Method::GET,
        &format!("{BLACKSHARD_COLLECTIVE}letters/{chat}"),
        None,
        Duration::from_millis(app.rules.collective_fetch_ms),
    )
    .await
    {
        Answer::Ok(v) => Json(v).into_response(),
        Answer::Failed(response) => response,
    }
}

pub async fn block(State(app): State<Arc<App>>, headers: HeaderMap, Path(chat): Path<String>, body: Bytes) -> Response {
    let Ok(asked) = serde_json::from_slice::<Value>(&body) else {
        return failure(Code::BadRequest);
    };
    let Some(peer) = asked.get("peer").and_then(Value::as_str).filter(|p| plain_id(p)).map(str::to_string) else {
        return failure(Code::BadRequest);
    };
    let blocked = asked.get("blocked").and_then(Value::as_bool).unwrap_or(true);
    let r = match reach(&app, &headers, &chat) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    match call(
        &app,
        &r,
        reqwest::Method::POST,
        &format!("{BLACKSHARD_COLLECTIVE}people/{peer}/block"),
        Some(json!({ "blocked": blocked })),
        Duration::from_millis(app.rules.collective_fetch_ms),
    )
    .await
    {
        Answer::Ok(v) => Json(v).into_response(),
        Answer::Failed(response) => response,
    }
}

fn reach_world(app: &App, headers: &HeaderMap) -> Result<(String, String, i64), Response> {
    let (_, session) = signed_in(app, headers)?;
    app.reach_of(session.world_id).ok_or_else(|| failure(Code::WorldClosedNoKey))
}

fn search_of(asked: &Value) -> Option<Value> {
    let criteria: Vec<&str> = asked.get("criteria")?.as_array()?.iter().map(Value::as_str).collect::<Option<_>>()?;
    if criteria.is_empty() {
        return None;
    }
    let rank = match asked.get("rank") {
        None | Some(Value::Null) => Vec::new(),
        Some(list) => list
            .as_array()?
            .iter()
            .map(|r| {
                let text = r.get("text")?.as_str()?;
                let weight = r.get("weight").and_then(Value::as_f64).unwrap_or(1.0);
                Some(json!({ "text": text, "weight": weight }))
            })
            .collect::<Option<Vec<_>>>()?,
    };
    let online = asked.get("online").and_then(Value::as_bool).unwrap_or(false);
    let page = match asked.get("page") {
        None | Some(Value::Null) => 0,
        Some(p) => p.as_u64()?,
    };
    Some(json!({ "criteria": criteria, "rank": rank, "online": online, "page": page }))
}

async fn through(app: &App, headers: &HeaderMap, method: reqwest::Method, path: &str, body: Option<Value>) -> Response {
    let reach = match reach_world(app, headers) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    match call_at(
        app,
        (&reach.0, &reach.1, reach.2),
        method,
        path,
        body,
        Duration::from_millis(app.rules.collective_fetch_ms),
    )
    .await
    {
        Answer::Ok(v) => Json(v).into_response(),
        Answer::Failed(response) => response,
    }
}

pub async fn agent_threads(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    through(&app, &headers, reqwest::Method::GET, &format!("{BLACKSHARD_COLLECTIVE}agent-threads"), None).await
}

pub async fn agent_thread(State(app): State<Arc<App>>, headers: HeaderMap, Path(session): Path<String>) -> Response {
    if !plain_id(&session) {
        return failure(Code::BadRequest);
    }
    through(
        &app,
        &headers,
        reqwest::Method::GET,
        &format!("{BLACKSHARD_COLLECTIVE}agent-threads/{session}"),
        None,
    )
    .await
}

pub async fn withdraw(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    if !plain_id(&id) {
        return failure(Code::BadRequest);
    }
    through(
        &app,
        &headers,
        reqwest::Method::POST,
        &format!("{BLACKSHARD_COLLECTIVE}offers/{id}/withdraw"),
        Some(json!({})),
    )
    .await
}

pub async fn search(State(app): State<Arc<App>>, headers: HeaderMap, body: Bytes) -> Response {
    let Some(asked) = serde_json::from_slice::<Value>(&body).ok().as_ref().and_then(search_of) else {
        return failure(Code::BadRequest);
    };
    let reach = match reach_world(&app, &headers) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    match call_at(
        &app,
        (&reach.0, &reach.1, reach.2),
        reqwest::Method::POST,
        &format!("{BLACKSHARD_COLLECTIVE}search"),
        Some(asked),
        Duration::from_millis(app.rules.collective_fetch_ms),
    )
    .await
    {
        Answer::Ok(v) => Json(v).into_response(),
        Answer::Failed(response) => response,
    }
}

pub async fn inspect(State(app): State<Arc<App>>, headers: HeaderMap, body: Bytes) -> Response {
    let Some(ids) = serde_json::from_slice::<Value>(&body).ok().and_then(|v| {
        let ids: Vec<String> = v
            .get("ids")?
            .as_array()?
            .iter()
            .map(|i| i.as_str().filter(|i| plain_id(i)).map(str::to_string))
            .collect::<Option<_>>()?;
        (!ids.is_empty()).then_some(ids)
    }) else {
        return failure(Code::BadRequest);
    };
    let reach = match reach_world(&app, &headers) {
        Ok(r) => r,
        Err(refused) => return refused,
    };
    match call_at(
        &app,
        (&reach.0, &reach.1, reach.2),
        reqwest::Method::POST,
        &format!("{BLACKSHARD_COLLECTIVE}inspect"),
        Some(json!({ "ids": ids })),
        Duration::from_millis(app.rules.collective_fetch_ms),
    )
    .await
    {
        Answer::Ok(v) => Json(json!({ "people": v.get("people").cloned().unwrap_or_else(|| json!([])) })).into_response(),
        Answer::Failed(response) => response,
    }
}

fn no_photo() -> Response {
    (
        StatusCode::NOT_FOUND,
        [(CACHE_CONTROL, format!("private, max-age={PHOTO_CACHE_SECONDS}"))],
        Json(json!({ "error": text(Code::UnknownFile), "detail": null })),
    )
        .into_response()
}

pub async fn photo(State(app): State<Arc<App>>, headers: HeaderMap, Path(peer): Path<String>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    if !plain_id(&peer) {
        return failure(Code::BadRequest);
    }
    let Some((base, key, key_row)) = app.reach_of(session.world_id) else {
        return failure(Code::WorldClosedNoKey);
    };
    let wait = Duration::from_millis(app.rules.collective_fetch_ms);
    let found = match call_at(
        &app,
        (&base, &key, key_row),
        reqwest::Method::GET,
        &format!("{BLACKSHARD_COLLECTIVE}people/{peer}"),
        None,
        wait,
    )
    .await
    {
        Answer::Ok(v) => v,
        Answer::Failed(response) if response.status() == StatusCode::NOT_FOUND => return no_photo(),
        Answer::Failed(response) => return response,
    };
    let Some(bytes) = found
        .get("photo")
        .and_then(Value::as_str)
        .and_then(|b| base64::engine::general_purpose::STANDARD.decode(b.trim()).ok())
        .filter(|b| b.len() <= PHOTO_MAX_BYTES)
    else {
        return no_photo();
    };
    let Some(mime) = crate::profile::photo_kind(&bytes) else { return no_photo() };
    (
        StatusCode::OK,
        [
            (CONTENT_TYPE, mime.to_string()),
            (X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
            (CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox".to_string()),
            (CACHE_CONTROL, format!("private, max-age={PHOTO_CACHE_SECONDS}")),
        ],
        bytes,
    )
        .into_response()
}

fn extension(name: &str) -> String {
    name.rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .filter(|e| !e.is_empty() && e.len() <= 8 && e.chars().all(|c| c.is_ascii_alphanumeric()))
        .unwrap_or_else(|| "bin".to_string())
}

fn inline(mime: &str) -> bool {
    matches!(mime, "image/png" | "image/jpeg" | "image/gif" | "image/webp") || mime.starts_with("audio/") || crate::conversations::playable_video(mime)
}

pub async fn file(State(app): State<Arc<App>>, headers: HeaderMap, Path((message, index)): Path<(i64, usize)>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let found = {
        let db = app.db();
        match crate::messages::world_of_message(&db, message) {
            Ok(Some((world, _))) if world == session.world_id => mirror::collective_of(&db, message).ok().flatten(),
            _ => None,
        }
    };
    let Some(view) = found else { return failure(Code::UnknownFile) };
    let Some(wanted) = view.files.get(index).cloned().filter(|f| plain_id(&f.id)) else {
        return failure(Code::UnknownFile);
    };
    let Some((base, key, key_row)) = app.reach_of(session.world_id) else {
        return failure(Code::WorldClosedNoKey);
    };
    let url = format!("{}{BLACKSHARD_FILES}{}.{}", base.trim_end_matches('/'), wanted.id, extension(&wanted.name));
    let sent = tokio::time::timeout(Duration::from_millis(app.rules.file_fetch_ms), app.http.get(&url).bearer_auth(&key).send()).await;
    let Ok(Ok(response)) = sent else { return failure(Code::Unreachable) };
    match response.status().as_u16() {
        200 => {}
        401 => {
            app.invalidate_key(key_row);
            return failure(Code::KeyInvalidated);
        }
        _ => return failure(Code::UnknownFile),
    }
    if response.content_length().is_some_and(|n| n as usize > app.rules.engram_file_bytes) {
        return failure(Code::FilesTooLarge);
    }
    app.note("engram_file", &[("world", Field::Num(session.world_id)), ("message", Field::Num(message))]);
    let length = response.content_length();
    let shown = inline(&wanted.mime);
    let mime = if shown { wanted.mime.clone() } else { "application/octet-stream".to_string() };
    let disposition = format!(
        "{}; filename*=UTF-8''{}",
        if shown { "inline" } else { "attachment" },
        crate::conversations::encoded(&wanted.name)
    );
    let limit = app.rules.engram_file_bytes;
    let mut sent = 0usize;
    let idle = Duration::from_millis(app.rules.file_idle_ms);
    let stream = crate::blackshard::idle_bounded(response.bytes_stream(), idle).map(move |chunk| {
        let chunk = chunk?;
        sent += chunk.len();
        if sent > limit {
            return Err(std::io::Error::other("too large"));
        }
        Ok::<_, std::io::Error>(chunk)
    });
    let mut out = (
        StatusCode::OK,
        [
            (CONTENT_TYPE, mime),
            (CONTENT_DISPOSITION, disposition),
            (X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
            (CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox".to_string()),
            (CACHE_CONTROL, "private".to_string()),
        ],
        Body::from_stream(stream),
    )
        .into_response();
    if let Some(n) = length.and_then(|n| n.to_string().parse().ok()) {
        out.headers_mut().insert(CONTENT_LENGTH, n);
    }
    out
}
