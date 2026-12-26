use std::collections::HashMap;
use std::convert::Infallible;
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::Router;
use serde_json::{json, Value};
use tokio::sync::mpsc;

use super::openai::RequestError;
use super::surface::{self, Access, Refusal};
use super::{authorize, error_response, json_response, Activity, Ctx};

pub(super) fn routes<R: tauri::Runtime>(router: Router<Ctx<R>>) -> Router<Ctx<R>> {
    router
        .route("/v1/events", get(events::<R>))
        .route("/v1/events/stream", get(stream::<R>))
        .route("/v1/conversations", get(conversations::<R>).post(start::<R>))
        .route("/v1/conversations/{id}", get(conversation::<R>))
        .route("/v1/conversations/{id}/messages", get(messages::<R>).post(say::<R>))
        .route("/v1/conversations/{id}/stop", post(halt::<R>))
        .route("/v1/approvals", get(approvals::<R>))
        .route("/v1/questions", get(questions::<R>))
        .route("/v1/questions/{id}/answer", post(answer::<R>))
        .route("/v1/proactive", get(proactive::<R>))
        .route("/v1/state/{kind}", get(state::<R>))
        .merge(super::collective::routes(Router::new()))
        .merge(super::controls::routes(Router::new()))
}

fn refused(r: Refusal) -> Response {
    let kind = if r.status >= 500 { "server_error" } else { "invalid_request_error" };
    error_response(&RequestError::new(r.status, kind, r.code, r.message))
}

pub(super) fn args(query: HashMap<String, String>) -> Value {
    Value::Object(query.into_iter().map(|(k, v)| (k, Value::String(v))).collect())
}

pub(super) async fn access<R: tauri::Runtime>(ctx: &Ctx<R>, headers: &HeaderMap, cost: usize) -> Result<Access, Response> {
    let (data, key) = authorize(ctx, headers, cost).await.map_err(|e| error_response(&e))?;
    Access::of(data, Some(&key), true).map_err(refused)
}

pub(super) fn body_of(body: &Bytes) -> Result<Value, Response> {
    if body.is_empty() {
        return Ok(json!({}));
    }
    serde_json::from_slice(body).map_err(|_| error_response(&RequestError::invalid("invalid_json", crate::t!("core.serve.invalid_json"))))
}

pub(super) fn answer_with(result: Result<Value, Refusal>) -> Response {
    match result {
        Ok(v) => json_response(StatusCode::OK, &v),
        Err(r) => refused(r),
    }
}

async fn events<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Query(query): Query<HashMap<String, String>>) -> Response {
    let access = match access(&ctx, &headers, 0).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    answer_with(surface::events(&access, &args(query)).await)
}

fn sse(item: &super::feed::Item) -> Event {
    Event::default().id(item.cursor.to_string()).event(item.kind.clone()).data(surface::item_json(item).to_string())
}

async fn stream<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Query(query): Query<HashMap<String, String>>) -> Response {
    let access = match access(&ctx, &headers, 0).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let args = args(query);
    let resumed = headers.get("last-event-id").and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse::<u64>().ok());
    let mut after = resumed.unwrap_or_else(|| surface::cursor_of(&args));
    let kinds = surface::list_of(&args, "kinds");
    let conversation = args.get("conversation").and_then(Value::as_str).map(str::to_string);
    let feed = super::feed::of(access.profile());
    let mut rx = feed.subscribe();
    if after == 0 && args.get("after").is_none() && resumed.is_none() {
        after = feed.latest();
    }
    let (tx, out) = mpsc::unbounded_channel::<Event>();
    let cancel = ctx.cancel.clone();
    tauri::async_runtime::spawn(async move {
        let mut access = access;
        let mut changes = super::store::watch_keys();
        loop {
            let page = {
                let visible = access.filter();
                let wanted = |item: &super::feed::Item| item.wanted(&kinds, conversation.as_deref()) && visible(item);
                feed.page(after, super::feed::MAX_PAGE, &wanted)
            };
            for item in &page.events {
                if tx.send(sse(item)).is_err() {
                    return;
                }
            }
            after = page.next_cursor;
            if !page.more {
                break;
            }
        }
        loop {
            let visible = access.filter();
            let wanted = |item: &super::feed::Item| item.wanted(&kinds, conversation.as_deref()) && visible(item);
            let rebind = loop {
                let item = tokio::select! {
                    _ = cancel.cancelled() => return,
                    _ = tx.closed() => return,
                    changed = changes.changed() => {
                        if changed.is_err() {
                            return;
                        }
                        break true;
                    }
                    got = rx.recv() => got,
                };
                match item {
                    Ok(item) if item.cursor > after => {
                        after = item.cursor;
                        if wanted(&item) && tx.send(sse(&item)).is_err() {
                            return;
                        }
                    }
                    Ok(_) => {}
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                        let page = feed.page(after, super::feed::MAX_PAGE, &wanted);
                        for item in &page.events {
                            if tx.send(sse(item)).is_err() {
                                return;
                            }
                        }
                        after = page.next_cursor;
                    }
                    Err(_) => return,
                }
            };
            drop(visible);
            if rebind {
                match Access::of(std::sync::Arc::clone(&access.data), access.key.as_deref(), true) {
                    Ok(fresh) => access = fresh,
                    Err(_) => return,
                }
            }
        }
    });
    let events = futures_util::stream::unfold(out, |mut rx| async move { rx.recv().await.map(|e| (Ok::<Event, Infallible>(e), rx)) });
    Sse::new(events).keep_alive(KeepAlive::new().interval(Duration::from_secs(crate::rules::LOCAL.serve_keep_alive_seconds as u64)).text("keep-alive")).into_response()
}

async fn conversations<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Query(query): Query<HashMap<String, String>>) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(surface::chats(&a, &args(query))),
        Err(r) => r,
    }
}

async fn conversation<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(surface::conversation(&ctx.app, &a, &id)),
        Err(r) => r,
    }
}

async fn messages<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>, Query(query): Query<HashMap<String, String>>) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(surface::messages(&ctx.app, &a, &id, &args(query))),
        Err(r) => r,
    }
}

async fn start<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, body: Bytes) -> Response {
    send(ctx, headers, None, body).await
}

async fn say<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Response {
    send(ctx, headers, Some(id), body).await
}

async fn send<R: tauri::Runtime>(ctx: Ctx<R>, headers: HeaderMap, conversation: Option<String>, body: Bytes) -> Response {
    let access = match access(&ctx, &headers, 1).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let body: Value = if body.is_empty() { json!({}) } else {
        match serde_json::from_slice(&body) {
            Ok(v) => v,
            Err(_) => return error_response(&RequestError::invalid("invalid_json", crate::t!("core.serve.invalid_json"))),
        }
    };
    let text = body.get("text").or_else(|| body.get("content")).and_then(Value::as_str).unwrap_or("").to_string();
    if text.chars().count() > crate::rules::LOCAL.message_chars as usize {
        return error_response(&super::openai::message_too_long());
    }
    let streamed = body.get("stream").and_then(Value::as_bool).unwrap_or(false);
    let wait = body.get("wait").and_then(Value::as_bool).unwrap_or(true);
    let timeout = Duration::from_secs(body.get("timeout").and_then(Value::as_u64).unwrap_or(surface::MAX_WAIT).clamp(1, surface::MAX_WAIT));
    let activity = Activity::begin(&ctx.stats, &ctx.app, &ctx.owner);
    let mut rx = super::feed::of(access.profile()).subscribe();
    let sent = match surface::send(&ctx.app, &access, conversation.as_deref(), &text, &ctx.slots).await {
        Ok(s) => s,
        Err(r) => return refused(r),
    };
    let head = surface::sent_json(&sent);
    if !wait && !streamed {
        return json_response(StatusCode::ACCEPTED, &head);
    }
    if !streamed {
        let waited = surface::finished(&access, &sent.conversation, &sent.assistant.id, &mut rx, timeout, |_| {});
        let reply = tokio::select! {
            reply = waited => reply,
            _ = surface::revoked(&access.data, access.key.as_deref()) => {
                drop((activity, rx));
                return refused(Refusal::new(401, "invalid_api_key", crate::t!("core.serve.invalid_key")));
            }
        };
        drop((activity, rx));
        let mut out = head;
        out["reply"] = reply.as_ref().map(surface::reply_json).unwrap_or(Value::Null);
        out["done"] = json!(reply.is_some());
        return json_response(StatusCode::OK, &out);
    }
    let (tx, out) = mpsc::unbounded_channel::<Event>();
    let _ = tx.send(Event::default().event("sent").data(head.to_string()));
    tauri::async_runtime::spawn(async move {
        let sender = tx.clone();
        let waited = surface::finished(&access, &sent.conversation, &sent.assistant.id, &mut rx, timeout, |item| {
            let _ = sender.send(sse(item));
        });
        let reply = tokio::select! {
            reply = waited => reply,
            _ = surface::revoked(&access.data, access.key.as_deref()) => {
                drop((activity, rx));
                let refusal = json!({ "error": { "code": "invalid_api_key", "message": crate::t!("core.serve.invalid_key") } });
                let _ = tx.send(Event::default().event("error").data(refusal.to_string()));
                return;
            }
            _ = tx.closed() => {
                drop((activity, rx));
                return;
            }
        };
        drop((activity, rx));
        let done = json!({ "conversation": sent.conversation, "reply": reply.as_ref().map(surface::reply_json), "done": reply.is_some() });
        let _ = tx.send(Event::default().event("done").data(done.to_string()));
        let _ = tx.send(Event::default().data("[DONE]"));
    });
    let events = futures_util::stream::unfold(out, |mut rx| async move { rx.recv().await.map(|e| (Ok::<Event, Infallible>(e), rx)) });
    Sse::new(events).keep_alive(KeepAlive::new().interval(Duration::from_secs(crate::rules::LOCAL.serve_keep_alive_seconds as u64)).text("keep-alive")).into_response()
}

async fn halt<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(surface::stop(&ctx.app, &a, &id)),
        Err(r) => r,
    }
}

async fn approvals<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Query(query): Query<HashMap<String, String>>) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(surface::approvals(&ctx.app, &a, &args(query))),
        Err(r) => r,
    }
}

async fn questions<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Query(query): Query<HashMap<String, String>>) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(surface::questions(&ctx.app, &a, &args(query))),
        Err(r) => r,
    }
}

async fn answer<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Response {
    let access = match access(&ctx, &headers, 1).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let Ok(body) = serde_json::from_slice::<Value>(&body) else { return error_response(&RequestError::invalid("invalid_json", crate::t!("core.serve.invalid_json"))) };
    answer_with(surface::answer(&ctx.app, &access, &id, &body))
}

async fn proactive<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Query(query): Query<HashMap<String, String>>) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(surface::proactive(&a, &args(query))),
        Err(r) => r,
    }
}

async fn state<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(kind): Path<String>, Query(query): Query<HashMap<String, String>>) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(surface::collection(&ctx.app, &a, &kind, &args(query))),
        Err(r) => r,
    }
}

