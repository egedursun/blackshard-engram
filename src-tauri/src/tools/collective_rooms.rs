use rmcp::model::{CallToolResult, ContentBlock as Content, Tool};
use serde_json::{json, Value};

use super::collective::{ask_to_pay, fail, schema, writes};
use crate::agent::tools::Ctx;
use crate::collective::rooms::{self, Adding, Change, Changed, Outcome, Room};
use crate::state::AppState;

pub const OPEN: &str = "engram_room_open";
pub const ASK: &str = "engram_room_ask";
pub const REMOTE_ROOM: &str = "remote_room";

pub fn tools() -> Vec<Tool> {
    vec![
        Tool::new(OPEN, crate::t!("ai.collective.rooms.open", max = collective_protocol::rooms::MAX_OTHERS), schema(json!({
            "type": "object",
            "properties": {
                "room_id": { "type": "string", "description": crate::t!("ai.collective.rooms.room_id") },
                "add": { "type": "array", "maxItems": collective_protocol::rooms::MAX_OTHERS, "items": { "type": "object", "properties": {
                    "id": { "type": "string", "description": crate::t!("ai.collective.rooms.person_id") },
                    "specters": { "type": "array", "items": { "type": "string" }, "minItems": 1, "description": crate::t!("ai.collective.rooms.specters") },
                    "price": { "type": "number", "minimum": 0, "description": crate::t!("ai.collective.rooms.price") }
                }, "required": ["id", "specters", "price"] }, "description": crate::t!("ai.collective.rooms.add") },
                "remove": { "type": "array", "items": { "type": "string" }, "description": crate::t!("ai.collective.rooms.remove") }
            }
        })))
        .with_title(crate::t!("core.collective.tools.room_open"))
        .with_annotations(writes(false)),
        Tool::new(ASK, crate::t!("ai.collective.rooms.ask"), schema(json!({
            "type": "object",
            "properties": {
                "room_id": { "type": "string", "description": crate::t!("ai.collective.rooms.room_id_given") },
                "to": { "anyOf": [{ "type": "array", "items": { "type": "string" }, "minItems": 1 }, { "type": "string", "enum": ["all"] }], "description": crate::t!("ai.collective.rooms.to") },
                "message": { "type": "string", "description": crate::t!("ai.collective.rooms.message") },
                "files": { "type": "array", "items": { "type": "string" }, "maxItems": crate::collective::cards::MAX_FILES, "description": crate::t!("ai.collective.rooms.files") }
            },
            "required": ["room_id", "to", "message"]
        })))
        .with_title(crate::t!("core.collective.tools.room_ask"))
        .with_annotations(writes(false)),
    ]
}

fn credits(micro: i64) -> f64 {
    micro as f64 / collective_protocol::api::MICRO_PER_CREDIT as f64
}

fn id_of(value: &Value) -> Option<String> {
    value.as_str().map(|s| s.trim().to_lowercase()).filter(|i| crate::profiles::is_valid_id(i))
}

async fn refused<R: tauri::Runtime>(ctx: &Ctx<'_, R>, state: &AppState, all: &[collective_protocol::rooms::Refusal]) -> CallToolResult {
    let Ok(explained) = rooms::explain(state, ctx.data, all).await else { return fail(crate::t!("core.collective.talk.unreachable")) };
    let people: Vec<Value> = explained.iter().map(|r| json!({ "id": r.peer, "name": r.name, "reason": r.reason, "text": r.text, "price": r.price_micro.map(credits), "needed": r.need_micro.map(credits) })).collect();
    let text = explained.iter().map(|r| r.text.clone()).collect::<Vec<_>>().join("\n");
    CallToolResult::error(vec![Content::text(json!({ "error": text, "refused": people, "sent_to": [] }).to_string())])
}

fn visible<R: tauri::Runtime>(ctx: &Ctx<'_, R>, id: &str) -> Option<Room> {
    let conn = ctx.data.conn().ok()?;
    let room = rooms::get(&conn, id).ok().flatten()?;
    match (super::collective::remote_of(ctx), ctx.caller.session()) {
        (Some(outside), _) => super::collective::remote_room_visible(&conn, &outside, &room).then_some(room),
        (None, Some(session)) => (room.session_id == session).then_some(room),
        (None, None) => None,
    }
}

fn names_of(found: Option<&collective_protocol::discovery::InspectedPerson>, specters: &[String]) -> Vec<String> {
    specters
        .iter()
        .map(|id| {
            let seen = found.and_then(|p| p.specters.iter().find(|s| &s.id == id));
            seen.and_then(|s| s.name.clone()).filter(|n| !n.trim().is_empty()).unwrap_or_else(|| {
                let kind = seen.map(|s| s.kind.clone()).unwrap_or_else(|| id.clone());
                let mut chars = kind.chars();
                chars.next().map(|c| c.to_uppercase().collect::<String>() + chars.as_str()).unwrap_or_default()
            })
        })
        .collect()
}

fn people_json(conn: &rusqlite::Connection, present: &[rooms::Member]) -> Vec<Value> {
    present.iter().map(|m| json!({ "id": m.peer, "name": rooms::names_of(conn, &m.peer) })).collect()
}

pub async fn open<R: tauri::Runtime>(ctx: &Ctx<'_, R>, state: &AppState, args: &Value) -> CallToolResult {
    let mut add: Vec<Adding> = Vec::new();
    for item in args.get("add").and_then(Value::as_array).into_iter().flatten() {
        let Some(peer) = item.get("id").and_then(id_of) else { return fail(crate::t!("core.collective.rooms.bad_people")) };
        let mut specters: Vec<String> = item.get("specters").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default();
        specters.sort();
        specters.dedup();
        let price = item.get("price").and_then(Value::as_f64).filter(|p| p.is_finite() && *p >= 0.0);
        let (Some(price), false) = (price, specters.is_empty()) else { return fail(crate::t!("core.collective.rooms.bad_people")) };
        add.retain(|a| a.peer != peer);
        add.push(Adding { peer, specters, names: Vec::new(), price_micro: (price * collective_protocol::api::MICRO_PER_CREDIT as f64).round() as i64 });
    }
    let remove: Vec<String> = args.get("remove").and_then(Value::as_array).into_iter().flatten().filter_map(id_of).collect();
    let mut made = None;
    let room = match args.get("room_id").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
        Some(id) => match visible(ctx, &id.trim().to_lowercase()) {
            Some(room) => room,
            None => return fail(crate::t!("core.collective.rooms.unknown_room")),
        },
        None => match new_room(ctx, &add, &mut made) {
            Ok(room) => room,
            Err(e) => return fail(e.to_string()),
        },
    };
    if !add.is_empty() {
        let ids: Vec<String> = add.iter().map(|a| a.peer.clone()).collect();
        let found = crate::collective::discovery::inspect(state, ctx.data, ids).await.ok();
        for adding in add.iter_mut() {
            adding.names = names_of(found.as_ref().and_then(|f| f.people.iter().find(|p| p.id == adding.peer)), &adding.specters);
        }
    }
    let changed = rooms::change(state, ctx.data, &room, Change { add: &add, remove: &remove }).await;
    let result = match changed {
        Ok(Changed::Done(present)) => {
            let conn = match ctx.data.conn() {
                Ok(c) => c,
                Err(e) => return fail(e.to_string()),
            };
            let value = json!({ "chat_id": room.session_id, "room_id": room.id, "people": people_json(&conn, &present) });
            CallToolResult::success(vec![Content::text(value.to_string())])
        }
        Ok(Changed::Refused(all)) => refused(ctx, state, &all).await,
        Err(e) => fail(e.to_string()),
    };
    if result.is_error == Some(true) {
        if let Some(session) = made {
            forget_empty(ctx, &session, &room.id);
        }
    } else if super::collective::remote_of(ctx).is_some() {
        record(ctx, &room.session_id, OPEN, args, &result);
    }
    changed_event(ctx);
    result
}

fn forget_empty<R: tauri::Runtime>(ctx: &Ctx<'_, R>, session: &str, room: &str) {
    if let Ok(conn) = ctx.data.conn() {
        let _ = conn.execute("DELETE FROM collective_rooms WHERE id = ?1", rusqlite::params![room]);
        let empty = conn.query_row("SELECT NOT EXISTS (SELECT 1 FROM chat_messages WHERE session_id = ?1)", rusqlite::params![session], |r| r.get::<_, bool>(0)).unwrap_or(false);
        if empty {
            let _ = crate::chat::store::delete_session(&conn, session);
        }
    }
}

fn new_room<R: tauri::Runtime>(ctx: &Ctx<'_, R>, add: &[Adding], made: &mut Option<String>) -> crate::error::AppResult<Room> {
    let conn = ctx.data.conn()?;
    let now = crate::commands::now_ms();
    let session = match (super::collective::remote_of(ctx), ctx.caller.session()) {
        (None, Some(session)) => session.to_string(),
        (None, None) => return Err(crate::error::AppError::Validation(crate::t!("core.collective.rooms.unknown_room"))),
        (Some(outside), _) => {
            let names: Vec<String> = add.iter().map(|a| rooms::names_of(&conn, &a.peer)).collect();
            let id = super::collective::remote_room_chat(ctx, &conn, &outside, &crate::t!("core.collective.rooms.title", names = names.join(", ")), now)?;
            *made = Some(id.clone());
            id
        }
    };
    rooms::create(&conn, &session, "a2a", now)
}

fn changed_event<R: tauri::Runtime>(ctx: &Ctx<'_, R>) {
    if let Some(app) = ctx.app {
        crate::alerts::emit_for(app, &ctx.data.profile_id, crate::collective::incoming::CHANGED_EVENT, ());
    }
}

fn record<R: tauri::Runtime>(ctx: &Ctx<'_, R>, session: &str, tool: &str, args: &Value, result: &CallToolResult) {
    let Ok(conn) = ctx.data.conn() else { return };
    let text = result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n");
    let now = crate::commands::now_ms();
    let block = json!({ "type": "tool", "id": format!("{tool}-{}", crate::chat::store::new_id()), "name": tool, "input": args, "status": "done", "result": text });
    let content = json!({ "blocks": [block], "origin": { "kind": REMOTE_ROOM, "via": ctx.caller.source().as_str() } });
    if let Ok(stored) = crate::chat::store::insert_message(&conn, crate::chat::store::NewMessage { session_id: session, role: "assistant", content: &content, status: "done", parent_session: None, model: None, provider: None, now }) {
        let _ = crate::chat::store::touch_session(&conn, session, now);
        if let Some(app) = ctx.app {
            crate::chat::emit(app, &ctx.data.profile_id, &stored);
        }
    }
}

pub async fn ask<R: tauri::Runtime>(ctx: &Ctx<'_, R>, state: &AppState, args: &Value) -> CallToolResult {
    let Some(room) = args.get("room_id").and_then(Value::as_str).and_then(|id| visible(ctx, &id.trim().to_lowercase())) else { return fail(crate::t!("core.collective.rooms.unknown_room")) };
    let message = args.get("message").and_then(Value::as_str).unwrap_or("").trim().to_string();
    if message.is_empty() {
        return fail(crate::t!("core.commands.chat.empty_message"));
    }
    let files: Vec<String> = args.get("files").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).map(|s| s.trim().to_lowercase()).collect();
    if files.len() > crate::collective::cards::MAX_FILES {
        return fail(crate::t!("core.commands.chat.too_many_attachments"));
    }
    let present = match ctx.data.conn().and_then(|c| rooms::present(&c, &room.id)) {
        Ok(p) => p,
        Err(e) => return fail(e.to_string()),
    };
    let to = rooms::all_or_listed(&present, args.get("to").unwrap_or(&Value::Null));
    let chosen = match rooms::recipients(&present, &to) {
        Ok(c) => c,
        Err(e) => return fail(e.to_string()),
    };
    let to: Vec<String> = chosen.iter().map(|m| m.peer.clone()).collect();
    let remote = super::collective::remote_of(ctx).is_some();
    let chain = ctx.data.conn().ok().and_then(|c| ctx.caller.session().and_then(|s| crate::collective::threads::thread_of_session(&c, s).ok().flatten().filter(|t| t.direction == "in").map(|_| crate::collective::threads::chain_of_session(&c, s).ok().flatten().unwrap_or_default())));
    let guard = match &chain {
        Some(_) => Some(super::collective::chain_lock(&ctx.data.profile_id).lock_owned().await),
        None => None,
    };
    let least: i64 = chosen.iter().map(|m| m.price_micro + collective_protocol::conversations::REPLY_TRAFFIC_HOLD_MICRO).sum();
    match chain.as_deref() {
        Some(chain) => {
            let (budget, spent) = ctx.data.conn().ok().and_then(|c| crate::collective::threads::chain_budget(&c, chain).ok()).unwrap_or((0, 0));
            if budget <= 0 {
                return fail(crate::t!("core.collective.rooms.free"));
            }
            if spent + least > budget {
                return fail(crate::t!("core.collective.rooms.budget", left = crate::collective::format_credits((budget - spent).max(0)), cost = crate::collective::format_credits(least)));
            }
        }
        None => {
            let over: Vec<&rooms::Member> = chosen.iter().filter(|m| crate::collective::offers::asks_first(ctx.data, m.price_micro)).collect();
            if !over.is_empty() {
                let lines = ctx.data.conn().map(|c| over.iter().map(|m| crate::t!("core.collective.rooms.pay_line", name = rooms::names_of(&c, &m.peer), price = crate::collective::format_credits(m.price_micro))).collect::<Vec<_>>().join("\n")).unwrap_or_default();
                let highest = over.iter().map(|m| m.price_micro).max().unwrap_or(0);
                if !ask_to_pay(ctx, state, &room.session_id, ASK, &crate::t!("core.collective.rooms.pay_ask", lines = lines), highest, remote).await {
                    return fail(crate::t!("core.collective.rooms.pay_denied"));
                }
            }
        }
    }
    let outcome = rooms::ask(state, ctx.data, rooms::Asked { room: &room, to: &to, text: &message, files: &files, chat_message: None, voice: false, face: false }).await;
    let result = match outcome {
        Ok(Outcome::Refused(all)) => refused(ctx, state, &all).await,
        Ok(Outcome::Sent(went)) => {
            let held: i64 = went.iter().map(|w| w.held_micro).sum();
            if let Some(chain) = chain.as_deref() {
                let over = ctx.data.conn().ok().and_then(|c| {
                    let (budget, before) = crate::collective::threads::chain_budget(&c, chain).ok()?;
                    for w in &went {
                        crate::collective::threads::set_chain(&c, &w.id, chain).ok()?;
                    }
                    Some((budget, before))
                });
                if let Some((budget, before)) = over.filter(|(budget, before)| before + held > *budget) {
                    for w in &went {
                        let _ = crate::collective::outgoing::cancel(state, ctx.data, &w.id).await;
                    }
                    changed_event(ctx);
                    return fail(crate::t!("core.collective.rooms.budget", left = crate::collective::format_credits((budget - before).max(0)), cost = crate::collective::format_credits(held)));
                }
            }
            let sent: Vec<String> = went.iter().map(|w| w.peer.clone()).collect();
            let messages: serde_json::Map<String, Value> = went.iter().map(|w| (w.peer.clone(), json!(w.id))).collect();
            CallToolResult::success(vec![Content::text(json!({ "chat_id": room.session_id, "room_id": room.id, "to": sent, "held_credits": credits(held), "messages": messages, "note": crate::t!("ai.collective.rooms.asked_note") }).to_string())])
        }
        Err(e) => fail(e.to_string()),
    };
    drop(guard);
    if remote && result.is_error != Some(true) {
        record(ctx, &room.session_id, ASK, args, &result);
    }
    changed_event(ctx);
    result
}
