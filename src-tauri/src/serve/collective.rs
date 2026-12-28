use std::collections::HashMap;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::response::Response;
use axum::routing::{get, post};
use axum::Router;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Runtime};

use super::rest::{access, answer_with, args, body_of};
use super::surface::{Access, Done, Refusal};
use super::Ctx;
use crate::collective::offers;
use crate::collective::threads;
use crate::state::AppState;

pub(super) fn routes<R: Runtime>(router: Router<Ctx<R>>) -> Router<Ctx<R>> {
    router
        .route(
            "/v1/collective/conversations/{chat}",
            get(conversations_route::<R>),
        )
        .route("/v1/collective/offers", get(offers_route::<R>))
        .route("/v1/collective/offers/{id}/accept", post(accept_route::<R>))
        .route(
            "/v1/collective/offers/{id}/decline",
            post(decline_route::<R>),
        )
        .route("/v1/collective/messages/{id}/rate", post(rate_route::<R>))
        .route(
            "/v1/collective/messages/{id}/cancel",
            post(cancel_route::<R>),
        )
        .route("/v1/collective/letters/{chat}", get(letters_route::<R>))
        .route("/v1/collective/report", post(report_route::<R>))
        .route("/v1/collective/people/{peer}", get(person_route::<R>))
        .route("/v1/collective/people/{peer}/block", post(block_route::<R>))
        .route("/v1/collective/settings", get(settings_route::<R>))
        .route("/v1/collective/rooms/{chat}", get(rooms_route::<R>))
        .route("/v1/collective/search", post(search_route::<R>))
        .route("/v1/collective/inspect", post(inspect_route::<R>))
        .route("/v1/collective/agent-threads", get(agent_threads_route::<R>))
        .route("/v1/collective/agent-threads/{session}", get(agent_thread_route::<R>))
        .route("/v1/collective/offers/{id}/withdraw", post(withdraw_route::<R>))
}

fn missing() -> Refusal {
    Refusal::new(
        404,
        "not_found",
        crate::t!("core.serve.surface.conversation_missing"),
    )
}

fn owner_only() -> Refusal {
    Refusal::new(
        403,
        "owner_only",
        crate::t!("core.serve.surface.owner_only"),
    )
}

fn refused(e: crate::error::AppError) -> Refusal {
    match e {
        crate::error::AppError::Validation(m) => Refusal::new(409, "refused", m),
        other => Refusal::from(other),
    }
}

fn state_of<R: Runtime>(app: &AppHandle<R>) -> Done<tauri::State<'_, AppState>> {
    app.try_state::<AppState>()
        .ok_or_else(|| Refusal::new(503, "unavailable", crate::t!("core.serve.not_ready")))
}

fn mine(access: &Access, chat: &str) -> Done<()> {
    let conn = access.data.conn()?;
    if access.owns_engram_chat(&conn, chat) {
        Ok(())
    } else {
        Err(missing())
    }
}

fn told(app: &AppHandle<impl Runtime>, access: &Access, chat: &str) {
    crate::alerts::emit_for(
        app,
        access.profile(),
        crate::collective::incoming::CHANGED_EVENT,
        (),
    );
    crate::collective::changed_in(&access.data, &[chat]);
}

pub async fn conversations<R: Runtime>(app: &AppHandle<R>, access: &Access, chat: &str) -> Done<Value> {
    mine(access, chat)?;
    let mut list = Vec::new();
    {
        let conn = access.data.conn()?;
        for thread in threads::agent_threads(&conn, chat)? {
            let person = threads::person(&conn, &thread.peer)?;
            let messages = threads::tracked_conversation(&conn, &thread.peer, &thread.conversation)?;
            list.push(crate::commands::talk::AgentConversation { thread, person, messages });
        }
    }
    let mut specters = serde_json::Map::new();
    for peer in list.iter().map(|c| c.thread.peer.clone()).collect::<std::collections::BTreeSet<_>>() {
        if let Value::Object(found) = names_of(app, access, &peer).await {
            specters.extend(found);
        }
    }
    Ok(json!({ "conversations": list, "owner": access.owner, "specters": specters }))
}

fn names() -> &'static std::sync::Mutex<HashMap<String, (std::time::Instant, Value)>> {
    static NAMES: std::sync::OnceLock<std::sync::Mutex<HashMap<String, (std::time::Instant, Value)>>> = std::sync::OnceLock::new();
    NAMES.get_or_init(Default::default)
}

async fn names_of<R: Runtime>(app: &AppHandle<R>, access: &Access, peer: &str) -> Value {
    let line = format!("{}:{peer}", access.profile());
    let fresh = std::time::Duration::from_secs(crate::rules::LOCAL.collective_names_seconds as u64);
    if let Some((at, known)) = crate::state::lock(names()).get(&line) {
        if at.elapsed() < fresh {
            return known.clone();
        }
    }
    let Some(state) = app.try_state::<AppState>() else { return json!({}) };
    let Ok(found) = crate::collective::discovery::inspect(&state, &access.data, vec![peer.to_string()]).await else { return json!({}) };
    let known: serde_json::Map<String, Value> = found.people.iter().filter(|p| p.id == peer && p.found).flat_map(|p| p.specters.iter()).map(|s| (s.id.clone(), json!({ "kind": s.kind, "name": s.name }))).collect();
    let known = Value::Object(known);
    crate::state::lock(names()).insert(line, (std::time::Instant::now(), known.clone()));
    known
}

pub fn offer_list<R: Runtime>(app: &AppHandle<R>, access: &Access, chat: &str) -> Done<Value> {
    mine(access, chat)?;
    if let Some(state) = app.try_state::<AppState>() {
        if crate::collective::load(&state, access.profile()).started
            && !offers::synced_once(&format!("view:{}", access.profile()))
        {
            offers::kick(app, Arc::clone(&access.data));
        }
    }
    let conn = access.data.conn()?;
    Ok(json!({ "offers": offers::views_for(&conn, access.profile(), chat)? }))
}

fn offer_in(access: &Access, id: &str) -> Done<(offers::Kept, String)> {
    let id = crate::collective::client::record_id(id)
        .map_err(|_| missing())?
        .to_string();
    let conn = access.data.conn()?;
    let kept = offers::get(&conn, &id)?.ok_or_else(missing)?;
    let chat = kept
        .session_id
        .clone()
        .filter(|s| access.owns_engram_chat(&conn, s))
        .ok_or_else(missing)?;
    if kept.caller != access.data.profile_id
        || !threads::agent_threads(&conn, &chat)?
            .iter()
            .any(|t| t.conversation == kept.conversation)
    {
        return Err(missing());
    }
    Ok((kept, chat))
}

fn not_open() -> Refusal {
    Refusal::new(
        409,
        "not_open",
        crate::t!("core.collective.offers.errors.not_open"),
    )
}

pub async fn accept<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str) -> Done<Value> {
    let (kept, chat) = offer_in(access, id)?;
    if kept.state != collective_protocol::offers::OfferState::Open {
        return Err(not_open());
    }
    let state = state_of(app)?;
    if offers::asks_first(&access.data, kept.price_micro) {
        let hub = state.tools_for(access.profile())?;
        let who = access
            .data
            .conn()
            .ok()
            .and_then(|c| threads::name_of(&c, &kept.owner))
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| kept.owner.clone());
        let detail = crate::t!(
            "core.collective.tools.offer_ask",
            name = who,
            price = crate::collective::format_credits(kept.price_micro),
            hours = kept.delivery_hours
        );
        let suggestion = kept.price_micro.to_string();
        let asking = crate::tools::approval::Asking {
            session: &chat,
            scope: crate::tools::approval::Scope::Pay,
            tool: crate::tools::collective::OFFER_ACCEPT,
            detail: &detail,
            cwd: None,
            agent: None,
            suggestion: Some(suggestion),
            remote: true,
            job: None,
        };
        if hub.approvals().ask(Some(app), asking, None).await
            != crate::tools::approval::Outcome::Allowed
        {
            return Err(Refusal::new(
                409,
                "denied",
                crate::t!("core.collective.offers.errors.denied"),
            ));
        }
    }
    let done = offers::accept(
        app,
        &state,
        &access.data,
        offers::Accepting {
            id: &kept.id,
            by: collective_protocol::conversations::SentBy::Human,
            chain: None,
        },
    )
    .await
    .map_err(refused)?;
    told(app, access, &chat);
    let conn = access.data.conn()?;
    Ok(json!({ "offer": offers::view(&conn, access.profile(), done) }))
}

pub async fn decline<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str) -> Done<Value> {
    let (kept, chat) = offer_in(access, id)?;
    if kept.state != collective_protocol::offers::OfferState::Open {
        return Err(not_open());
    }
    let state = state_of(app)?;
    let done = offers::decline(
        app,
        &state,
        &access.data,
        &kept.id,
        collective_protocol::conversations::SentBy::Human,
    )
    .await
    .map_err(refused)?;
    told(app, access, &chat);
    let conn = access.data.conn()?;
    Ok(json!({ "offer": offers::view(&conn, access.profile(), done) }))
}

fn message_in(access: &Access, id: &str) -> Done<threads::Tracked> {
    if !crate::chat::store::is_id(id) {
        return Err(missing());
    }
    let conn = access.data.conn()?;
    let tracked = threads::tracked(&conn, id)?
        .filter(|t| t.direction == "out" && access.owns_engram_chat(&conn, &t.session_id))
        .ok_or_else(missing)?;
    Ok(tracked)
}

pub async fn rate<R: Runtime>(
    app: &AppHandle<R>,
    access: &Access,
    id: &str,
    body: &Value,
) -> Done<Value> {
    let tracked = message_in(access, id)?;
    let score = body.get("score").and_then(Value::as_i64).ok_or_else(|| {
        Refusal::new(
            400,
            "invalid_request",
            crate::t!("core.collective.rating.score"),
        )
    })?;
    let state = state_of(app)?;
    let rated = crate::collective::ratings::give(
        &state,
        &access.data,
        &tracked.id,
        score,
        crate::collective::ratings::BY_OWNER,
    )
    .await
    .map_err(refused)?;
    told(app, access, &tracked.session_id);
    Ok(json!({ "message": rated }))
}

pub async fn cancel<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str) -> Done<Value> {
    let tracked = message_in(access, id)?;
    if !matches!(tracked.state.as_str(), "sending" | "queued") {
        return Err(Refusal::new(
            409,
            "not_waiting",
            crate::t!("core.collective.talk.not_waiting"),
        ));
    }
    let state = state_of(app)?;
    crate::collective::outgoing::cancel(&state, &access.data, &tracked.id)
        .await
        .map_err(refused)?;
    told(app, access, &tracked.session_id);
    let conn = access.data.conn()?;
    Ok(json!({ "message": threads::tracked(&conn, &tracked.id)? }))
}

fn peer_of(access: &Access, chat: &str) -> Done<String> {
    mine(access, chat)?;
    let conn = access.data.conn()?;
    threads::agent_threads(&conn, chat)?
        .into_iter()
        .next()
        .map(|t| t.peer)
        .ok_or_else(missing)
}

pub fn letters(access: &Access, chat: &str) -> Done<Value> {
    let peer = peer_of(access, chat)?;
    let conn = access.data.conn()?;
    Ok(json!({ "letters": threads::letters_in(&conn, &peer, chat)? }))
}

pub async fn report<R: Runtime>(app: &AppHandle<R>, access: &Access, body: &Value) -> Done<Value> {
    let chat = body
        .get("conversation")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let peer = peer_of(access, &chat)?;
    let mut report: crate::commands::talk::Report =
        serde_json::from_value(body.clone()).map_err(|_| {
            Refusal::new(
                400,
                "invalid_request",
                crate::t!("core.collective.report.incomplete"),
            )
        })?;
    if report.peer.trim().to_lowercase() != peer {
        return Err(missing());
    }
    let allowed: Vec<String> = {
        let conn = access.data.conn()?;
        threads::letters_in(&conn, &peer, &chat)?
            .into_iter()
            .map(|l| l.id)
            .collect()
    };
    if report.letters.iter().any(|l| !allowed.contains(l)) {
        return Err(missing());
    }
    report.peer = peer;
    let state = state_of(app)?;
    let opened = crate::commands::talk::file_report(&state, &access.data, report)
        .await
        .map_err(refused)?;
    Ok(json!({ "reference": opened.reference, "verified": opened.verified }))
}

pub async fn block<R: Runtime>(
    app: &AppHandle<R>,
    access: &Access,
    peer: &str,
    body: &Value,
) -> Done<Value> {
    if !access.owner {
        return Err(owner_only());
    }
    let blocked = body.get("blocked").and_then(Value::as_bool).unwrap_or(true);
    let state = state_of(app)?;
    crate::commands::talk::block(&state, &access.data, peer, blocked)
        .await
        .map_err(refused)?;
    crate::alerts::emit_for(
        app,
        access.profile(),
        crate::collective::incoming::CHANGED_EVENT,
        (),
    );
    Ok(json!({ "peer": peer.trim().to_lowercase(), "blocked": blocked }))
}

fn no_person() -> Refusal {
    Refusal::new(404, "not_found", crate::t!("core.specters.not_found"))
}

pub async fn person<R: Runtime>(app: &AppHandle<R>, access: &Access, peer: &str) -> Done<Value> {
    let peer = peer.trim().to_lowercase();
    if !crate::profiles::is_valid_id(&peer) || peer == access.data.profile_id {
        return Err(no_person());
    }
    let state = state_of(app)?;
    let me = crate::collective::talk::Me::of(&state, &access.data).map_err(refused)?;
    match crate::collective::talk::profile(&me, &peer).await {
        Ok(found) => Ok(json!({ "id": found.id, "name": found.name, "photo": found.photo })),
        Err(crate::collective::client::Fail::Api(body))
            if body.code == collective_protocol::ErrorCode::UnknownId =>
        {
            Err(no_person())
        }
        Err(fail) => Err(refused(crate::collective::talk::failure(fail))),
    }
}

fn invalid(message: String) -> Refusal {
    Refusal::new(400, "invalid_request", message)
}

pub async fn search<R: Runtime>(app: &AppHandle<R>, access: &Access, body: &Value) -> Done<Value> {
    if access.viewer.as_specter() {
        return Err(missing());
    }
    let request: collective_protocol::discovery::SearchRequest = serde_json::from_value(body.clone())
        .map_err(|_| invalid(crate::t!("core.serve.invalid_json")))?;
    let state = state_of(app)?;
    let result = crate::collective::discovery::search(&state, &access.data, &request)
        .await
        .map_err(refused)?;
    Ok(crate::tools::collective::for_agent(&result, crate::i18n::current()))
}

pub async fn inspect<R: Runtime>(app: &AppHandle<R>, access: &Access, body: &Value) -> Done<Value> {
    if access.viewer.as_specter() {
        return Err(missing());
    }
    let max = collective_protocol::discovery::MAX_INSPECT;
    let mut ids: Vec<String> = body
        .get("ids")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(Value::as_str)
                .map(|i| i.trim().to_lowercase())
                .filter(|i| crate::profiles::is_valid_id(i))
                .collect()
        })
        .unwrap_or_default();
    ids.dedup();
    if ids.is_empty() || ids.len() > max {
        return Err(invalid(crate::t!("core.collective.search.bad_ids", max = max)));
    }
    let state = state_of(app)?;
    let found = crate::collective::discovery::inspect(&state, &access.data, ids)
        .await
        .map_err(refused)?;
    serde_json::to_value(found).map_err(|e| Refusal::from(crate::error::AppError::Internal(e.to_string())))
}

fn cursor(args: &Value, key: &str) -> Done<Option<i64>> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => v
            .as_i64()
            .or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
            .filter(|n| *n >= 0)
            .map(Some)
            .ok_or_else(|| {
                Refusal::new(
                    400,
                    "invalid_request",
                    crate::t!("core.serve.surface.cursor_invalid"),
                )
            }),
    }
}

fn person_line(p: &crate::collective::rooms::PersonView) -> Value {
    json!({
        "peer": p.peer,
        "name": p.name,
        "conversation": p.conversation,
        "specters": p.specters,
        "names": p.names,
        "priceMicro": p.price_micro,
        "removed": p.removed,
        "joinedAt": p.joined_at,
    })
}

pub fn rooms(access: &Access, chat: &str, args: &Value) -> Done<Value> {
    mine(access, chat)?;
    let limit = args
        .get("limit")
        .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok())))
        .unwrap_or(super::surface::PAGE)
        .clamp(1, super::surface::MAX_LIST as u64) as usize;
    let before = cursor(args, "before_seq")?;
    let after = cursor(args, "after_seq")?;
    let changed = cursor(args, "changed_after")?;
    let conn = access.data.conn()?;
    let mut changed_at = changed.unwrap_or(0);
    let mut out = Vec::new();
    for room in crate::collective::rooms::in_session(&conn, chat)? {
        let view = crate::collective::rooms::view(&conn, &room)?;
        let peers: Vec<&str> = view.people.iter().map(|p| p.peer.as_str()).collect();
        let (lines, more_before, more_after) = match after {
            Some(after) => {
                let newer: Vec<_> = view.said.iter().filter(|s| s.seq > after).collect();
                (newer.iter().take(limit).copied().collect::<Vec<_>>(), false, newer.len() > limit)
            }
            None => {
                let older: Vec<_> = view.said.iter().filter(|s| before.is_none_or(|b| s.seq < b)).collect();
                let start = older.len().saturating_sub(limit);
                (older[start..].to_vec(), start > 0, false)
            }
        };
        let said: Vec<Value> = lines
            .iter()
            .map(|s| {
                let caller = !peers.contains(&s.speaker.as_str());
                let asked: Vec<&str> = if caller {
                    view.messages
                        .iter()
                        .filter(|m| m.created_at == s.at && s.to.contains(&m.peer))
                        .map(|m| m.id.as_str())
                        .collect()
                } else {
                    Vec::new()
                };
                json!({
                    "seq": s.seq,
                    "speaker": if caller { None } else { Some(&s.speaker) },
                    "to": s.to,
                    "text": s.text,
                    "files": s.files.len(),
                    "kind": s.kind,
                    "message": s.message,
                    "hidden": s.hidden,
                    "at": s.at,
                    "asked": asked,
                })
            })
            .collect();
        let spent: i64 = view.messages.iter().filter_map(|m| m.charged_micro).sum();
        changed_at = view.messages.iter().map(|m| m.updated_at).fold(changed_at, i64::max);
        let messages: Vec<&threads::Tracked> = view
            .messages
            .iter()
            .filter(|m| changed.is_none_or(|c| m.updated_at >= c))
            .collect();
        out.push(json!({
            "room": view.room,
            "people": view.people.iter().map(person_line).collect::<Vec<_>>(),
            "messages": messages,
            "said": said,
            "moreBefore": more_before,
            "moreAfter": more_after,
            "spentMicro": spent,
        }));
    }
    Ok(json!({ "rooms": out, "changedAt": changed_at }))
}

pub fn settings(access: &Access) -> Done<Value> {
    if !access.owner {
        return Err(owner_only());
    }
    Ok(json!({ "payLimitMicro": offers::pay_limit(&access.data) }))
}

fn own_specters(access: &Access) -> Value {
    let Ok(conn) = access.data.conn() else { return json!({}) };
    let Ok(book) = crate::specters::load(&conn) else { return json!({}) };
    let known: serde_json::Map<String, Value> = book.specters.iter().map(|s| (s.id.clone(), json!({ "kind": s.kind, "name": s.name }))).collect();
    Value::Object(known)
}

pub fn agent_thread_list(access: &Access) -> Done<Value> {
    if !access.owner {
        return Err(owner_only());
    }
    let conn = access.data.conn()?;
    let mut list = Vec::new();
    for thread in threads::agent_sent_threads(&conn)? {
        let person = threads::person(&conn, &thread.peer)?;
        let messages = threads::tracked_conversation(&conn, &thread.peer, &thread.conversation)?;
        let offers = offers::views_for(&conn, access.profile(), &thread.session_id)?;
        let last = crate::chat::store::messages(&conn, &thread.session_id)?.pop();
        let preview = last.as_ref().and_then(|m| crate::chat::store::preview_of(&m.content));
        let updated_at = last.as_ref().map_or(thread.created_at, |m| m.updated_at);
        list.push(json!({ "thread": thread, "person": person, "messages": messages, "offers": offers, "preview": preview, "updatedAt": updated_at }));
    }
    list.sort_by_key(|v| std::cmp::Reverse(v["updatedAt"].as_i64().unwrap_or(0)));
    Ok(json!({ "threads": list, "specters": own_specters(access) }))
}

pub fn agent_thread(access: &Access, session: &str) -> Done<Value> {
    if !access.owner {
        return Err(owner_only());
    }
    if !crate::chat::store::is_id(session) {
        return Err(missing());
    }
    let conn = access.data.conn()?;
    let thread = threads::agent_sent_thread(&conn, session)?.ok_or_else(missing)?;
    let person = threads::person(&conn, &thread.peer)?;
    let messages = threads::tracked_conversation(&conn, &thread.peer, &thread.conversation)?;
    let offers = offers::views_for(&conn, access.profile(), session)?;
    let chat = crate::chat::store::messages(&conn, session)?;
    Ok(json!({ "thread": thread, "person": person, "messages": messages, "offers": offers, "chat": chat, "specters": own_specters(access) }))
}

pub async fn withdraw<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str) -> Done<Value> {
    if !access.owner {
        return Err(owner_only());
    }
    let id = crate::collective::client::record_id(id).map_err(|_| missing())?.to_string();
    let session = {
        let conn = access.data.conn()?;
        let kept = offers::get(&conn, &id)?.ok_or_else(missing)?;
        let session = kept.session_id.clone().filter(|s| threads::agent_sent_thread(&conn, s).ok().flatten().is_some()).ok_or_else(missing)?;
        if kept.owner != access.data.profile_id {
            return Err(missing());
        }
        if kept.state != collective_protocol::offers::OfferState::Open {
            return Err(not_open());
        }
        session
    };
    let state = state_of(app)?;
    let done = offers::withdraw(app, &state, &access.data, &id).await.map_err(refused)?;
    told(app, access, &session);
    let conn = access.data.conn()?;
    Ok(json!({ "offer": offers::view(&conn, access.profile(), done) }))
}

async fn agent_threads_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(agent_thread_list(&a)),
        Err(r) => r,
    }
}

async fn agent_thread_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(session): Path<String>) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(agent_thread(&a, &session)),
        Err(r) => r,
    }
}

async fn withdraw_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(withdraw(&ctx.app, &a, &id).await),
        Err(r) => r,
    }
}

async fn conversations_route<R: Runtime>(
    State(ctx): State<Ctx<R>>,
    headers: HeaderMap,
    Path(chat): Path<String>,
) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(conversations(&ctx.app, &a, &chat).await),
        Err(r) => r,
    }
}

async fn offers_route<R: Runtime>(
    State(ctx): State<Ctx<R>>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
) -> Response {
    let query = args(query);
    let chat = query
        .get("conversation")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(offer_list(&ctx.app, &a, &chat)),
        Err(r) => r,
    }
}

async fn accept_route<R: Runtime>(
    State(ctx): State<Ctx<R>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(accept(&ctx.app, &a, &id).await),
        Err(r) => r,
    }
}

async fn decline_route<R: Runtime>(
    State(ctx): State<Ctx<R>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(decline(&ctx.app, &a, &id).await),
        Err(r) => r,
    }
}

async fn rate_route<R: Runtime>(
    State(ctx): State<Ctx<R>>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Response {
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(rate(&ctx.app, &a, &id, &body).await),
        Err(r) => r,
    }
}

async fn cancel_route<R: Runtime>(
    State(ctx): State<Ctx<R>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(cancel(&ctx.app, &a, &id).await),
        Err(r) => r,
    }
}

async fn letters_route<R: Runtime>(
    State(ctx): State<Ctx<R>>,
    headers: HeaderMap,
    Path(chat): Path<String>,
) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(letters(&a, &chat)),
        Err(r) => r,
    }
}

async fn report_route<R: Runtime>(
    State(ctx): State<Ctx<R>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(report(&ctx.app, &a, &body).await),
        Err(r) => r,
    }
}

async fn block_route<R: Runtime>(
    State(ctx): State<Ctx<R>>,
    headers: HeaderMap,
    Path(peer): Path<String>,
    body: Bytes,
) -> Response {
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(block(&ctx.app, &a, &peer, &body).await),
        Err(r) => r,
    }
}

async fn person_route<R: Runtime>(
    State(ctx): State<Ctx<R>>,
    headers: HeaderMap,
    Path(peer): Path<String>,
) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(person(&ctx.app, &a, &peer).await),
        Err(r) => r,
    }
}

async fn rooms_route<R: Runtime>(
    State(ctx): State<Ctx<R>>,
    headers: HeaderMap,
    Path(chat): Path<String>,
    Query(query): Query<HashMap<String, String>>,
) -> Response {
    let query = args(query);
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(rooms(&a, &chat, &query)),
        Err(r) => r,
    }
}

async fn settings_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(settings(&a)),
        Err(r) => r,
    }
}

async fn search_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, body: Bytes) -> Response {
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(search(&ctx.app, &a, &body).await),
        Err(r) => r,
    }
}

async fn inspect_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, body: Bytes) -> Response {
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(inspect(&ctx.app, &a, &body).await),
        Err(r) => r,
    }
}
