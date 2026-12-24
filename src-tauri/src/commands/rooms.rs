use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, State};

use crate::chat::store;
use crate::collective::incoming;
use crate::collective::rooms::{self, Adding, Change, Changed, InRoom, Outcome, Refusing, RoomView};
use crate::collective::threads::{self, Tracked};
use crate::commands::{blocking, now_ms};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PersonInput {
    pub peer: String,
    pub specters: Vec<String>,
    #[serde(default)]
    pub names: Vec<String>,
    pub price_micro: i64,
    #[serde(default)]
    pub person: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomChange {
    pub view: Option<RoomView>,
    pub refused: Vec<Refusing>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomSent {
    pub message: store::Message,
    pub sent: Vec<Tracked>,
    pub refused: Vec<Refusing>,
}

async fn known_people(state: &AppState, data: &crate::user_data::UserData, people: &[PersonInput]) {
    if let Ok(conn) = data.conn() {
        for p in people {
            let peer = p.peer.trim().to_lowercase();
            if let Some(name) = p.person.as_deref().map(str::trim).filter(|n| !n.is_empty()) {
                if threads::name_of(&conn, &peer).is_none_or(|n| n.trim().is_empty()) {
                    let _ = threads::remember(&conn, &peer, name, None, now_ms());
                }
            }
        }
    }
    let peers: Vec<String> = people.iter().map(|p| p.peer.trim().to_lowercase()).collect();
    rooms::learn_names(state, data, &peers).await;
}

fn adding(people: Vec<PersonInput>, me: &str) -> AppResult<Vec<Adding>> {
    let mut out: Vec<Adding> = Vec::new();
    for p in people {
        let peer = p.peer.trim().to_lowercase();
        if !crate::profiles::is_valid_id(&peer) || p.specters.is_empty() || p.price_micro < 0 {
            return Err(AppError::Validation(crate::t!("core.collective.rooms.bad_people")));
        }
        if peer == me {
            return Err(AppError::Validation(crate::t!("core.collective.talk.self")));
        }
        out.retain(|a| a.peer != peer);
        out.push(Adding { peer, specters: p.specters, names: p.names, price_micro: p.price_micro });
    }
    Ok(out)
}

fn changed<R: tauri::Runtime>(app: &AppHandle<R>) {
    crate::alerts::emit_active(app, incoming::CHANGED_EVENT, ());
}

fn view_of(data: &crate::user_data::UserData, room: &str) -> AppResult<Option<RoomView>> {
    let conn = data.conn()?;
    rooms::get(&conn, room)?.map(|r| rooms::view(&conn, &r)).transpose()
}

#[crate::command]
pub async fn collective_room_create<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, people: Vec<PersonInput>) -> AppResult<RoomChange> {
    let data = state.active_data()?;
    known_people(&state, &data, &people).await;
    let add = adding(people, &data.profile_id)?;
    let (room, session) = {
        let conn = data.conn()?;
        let now = now_ms();
        let names: Vec<String> = add.iter().map(|a| rooms::names_of(&conn, &a.peer)).collect();
        let title: String = crate::t!("core.collective.rooms.title", names = names.join(", ")).chars().take(200).collect();
        let session = store::create_session(&conn, &title, now)?;
        (rooms::create(&conn, &session.id, "h2a", now)?, session.id)
    };
    let outcome = rooms::change(&state, &data, &room, Change { add: &add, remove: &[] }).await;
    let result = match outcome {
        Ok(Changed::Done(_)) => Ok(RoomChange { view: view_of(&data, &room.id)?, refused: Vec::new() }),
        Ok(Changed::Refused(all)) => Ok(RoomChange { view: None, refused: rooms::explain(&state, &data, &all).await? }),
        Err(e) => Err(e),
    };
    if !result.as_ref().is_ok_and(|r| r.view.is_some()) {
        let conn = data.conn()?;
        store::delete_session(&conn, &session)?;
    }
    changed(&app);
    result
}

#[crate::command]
pub async fn collective_room(state: State<'_, AppState>, session_id: String) -> AppResult<Option<RoomView>> {
    let data = state.active_data()?;
    blocking(move || {
        let conn = data.conn()?;
        rooms::in_session(&conn, &session_id)?.into_iter().next().map(|r| rooms::view(&conn, &r)).transpose()
    })
    .await
}

#[crate::command]
pub async fn collective_rooms_in(state: State<'_, AppState>, session_id: String) -> AppResult<Vec<RoomView>> {
    let data = state.active_data()?;
    blocking(move || {
        let conn = data.conn()?;
        rooms::in_session(&conn, &session_id)?.iter().map(|r| rooms::view(&conn, r)).collect()
    })
    .await
}

#[crate::command]
pub async fn collective_room_change<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, room_id: String, add: Vec<PersonInput>, remove: Vec<String>) -> AppResult<RoomChange> {
    let data = state.active_data()?;
    let room = rooms::get(&*data.conn()?, &room_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.rooms.unknown_room")))?;
    known_people(&state, &data, &add).await;
    let add = adding(add, &data.profile_id)?;
    let remove: Vec<String> = remove.into_iter().map(|p| p.trim().to_lowercase()).collect();
    let outcome = rooms::change(&state, &data, &room, Change { add: &add, remove: &remove }).await?;
    changed(&app);
    match outcome {
        Changed::Done(_) => Ok(RoomChange { view: view_of(&data, &room.id)?, refused: Vec::new() }),
        Changed::Refused(all) => Ok(RoomChange { view: view_of(&data, &room.id)?, refused: rooms::explain(&state, &data, &all).await? }),
    }
}

#[crate::command]
pub async fn collective_room_check(state: State<'_, AppState>, people: Vec<String>) -> AppResult<Vec<Refusing>> {
    let data = state.active_data()?;
    let people: Vec<String> = people.into_iter().map(|p| p.trim().to_lowercase()).collect();
    let refused = rooms::check(&state, &data, &people).await?;
    rooms::explain(&state, &data, &refused).await
}

#[crate::command]
#[allow(clippy::too_many_arguments)]
pub async fn collective_room_send<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, room_id: String, to: Vec<String>, text: String, attachments: Vec<String>, voice: bool, face: bool) -> AppResult<RoomSent> {
    let data = state.active_data()?;
    let text = text.trim().to_string();
    if text.is_empty() && attachments.is_empty() {
        return Err(AppError::Validation(crate::t!("core.commands.chat.empty_message")));
    }
    if attachments.len() > crate::collective::cards::MAX_FILES {
        return Err(AppError::Validation(crate::t!("core.commands.chat.too_many_attachments")));
    }
    let room = rooms::get(&*data.conn()?, &room_id)?.filter(|r| r.kind == "h2a").ok_or_else(|| AppError::Validation(crate::t!("core.collective.rooms.unknown_room")))?;
    let to: Vec<String> = to.into_iter().map(|p| p.trim().to_lowercase()).collect();
    rooms::recipients(&rooms::present(&*data.conn()?, &room.id)?, &to)?;
    let lookup = std::sync::Arc::clone(&data);
    let (sid, room_id_c, to_c) = (room.session_id.clone(), room.id.clone(), to.clone());
    let (user, kept) = blocking(move || {
        let (mut content, _) = crate::chat::prepare_turn(&lookup, &sid, &text, &attachments, None)?;
        let kept: Vec<String> = content["attachments"].as_array().into_iter().flatten().filter_map(|a| a.get("id").and_then(serde_json::Value::as_str).map(str::to_string)).collect();
        content["room"] = json!({ "id": room_id_c, "to": to_c });
        let conn = lookup.conn()?;
        let now = now_ms();
        let user = store::insert_message(&conn, store::NewMessage { session_id: &sid, role: "user", content: &content, status: "done", parent_session: None, model: None, provider: None, now })?;
        store::touch_session(&conn, &sid, now)?;
        store::mark_read(&conn, &sid, now)?;
        Ok((user, kept))
    })
    .await?;
    crate::chat::emit(&app, &data.profile_id, &user);
    let text = user.content.get("text").and_then(serde_json::Value::as_str).unwrap_or("").to_string();
    let outcome = rooms::ask(&state, &data, rooms::Asked { room: &room, to: &to, text: &text, files: &kept, chat_message: Some(&user.id), voice, face }).await;
    changed(&app);
    let explained = match &outcome {
        Ok(Outcome::Refused(all)) => rooms::explain(&state, &data, all).await?,
        _ => Vec::new(),
    };
    let conn = data.conn()?;
    match outcome {
        Ok(Outcome::Sent(went)) => {
            let sent = went.iter().filter_map(|w| threads::tracked(&conn, &w.id).ok().flatten()).collect();
            Ok(RoomSent { message: user, sent, refused: Vec::new() })
        }
        Ok(Outcome::Refused(_)) => {
            let mut content = user.content.clone();
            content["room"]["refused"] = serde_json::to_value(&explained).unwrap_or_default();
            conn.execute("UPDATE chat_messages SET content = ?2 WHERE id = ?1", rusqlite::params![user.id, content.to_string()])?;
            let message = store::get_message(&conn, &user.id)?.unwrap_or(user);
            crate::chat::emit(&app, &data.profile_id, &message);
            Ok(RoomSent { message, sent: Vec::new(), refused: explained })
        }
        Err(e) => Err(e),
    }
}

#[crate::command]
pub async fn collective_gelen_room(state: State<'_, AppState>, session_id: String) -> AppResult<Option<InRoom>> {
    let data = state.active_data()?;
    blocking(move || rooms::in_room_of_session(&*data.conn()?, &session_id)).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Working {
    pub peer: String,
    pub name: String,
    pub offer: String,
}

#[crate::command]
pub async fn collective_session_working(state: State<'_, AppState>, session_id: String) -> AppResult<Vec<Working>> {
    let data = state.active_data()?;
    blocking(move || {
        let conn = data.conn()?;
        let mut stmt = conn.prepare(
            "SELECT DISTINCT o.id, CASE WHEN o.owner = ?2 THEN o.caller ELSE o.owner END FROM collective_offers o WHERE o.state = 'accepted' AND (o.session_id = ?1 OR o.conversation IN (SELECT conversation FROM collective_threads WHERE session_id = ?1))",
        )?;
        let rows = stmt.query_map(rusqlite::params![session_id, data.profile_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        let found: Vec<(String, String)> = rows.collect::<Result<_, _>>()?;
        Ok(found.into_iter().map(|(offer, peer)| Working { name: rooms::names_of(&conn, &peer), peer, offer }).collect())
    })
    .await
}
