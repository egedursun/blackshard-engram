use std::sync::Arc;

use collective_protocol::conversations::{Send, SentBy, MAX_MESSAGE_BYTES};
use collective_protocol::rooms::{Refusal, Refused, RoomSend, MAX_OTHERS};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};

use super::letters::{FileHead, Letter, RoomHead, RoomLine, RoomPerson};
use super::talk::{self, Me};
use super::threads::{self, NewTracked};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub const SAID: &str = "said";
pub const DELIVERED: &str = "delivered";
const LETTER_ROOM: u64 = MAX_MESSAGE_BYTES - 1024 * 1024;
const FILE_OVERHEAD: u64 = 512;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Room {
    pub id: String,
    pub session_id: String,
    pub kind: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    pub peer: String,
    pub conversation: String,
    pub specters: Vec<String>,
    pub names: Vec<String>,
    pub price_micro: i64,
    pub joined_at: i64,
    pub removed_at: Option<i64>,
    pub seen: i64,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Said {
    pub seq: i64,
    pub speaker: String,
    pub to: Vec<String>,
    pub text: String,
    pub files: Vec<String>,
    pub kind: String,
    pub message: Option<String>,
    pub hidden: bool,
    pub at: i64,
}

fn list(raw: String) -> Vec<String> {
    serde_json::from_str(&raw).unwrap_or_default()
}

fn room_row(r: &rusqlite::Row) -> rusqlite::Result<Room> {
    Ok(Room { id: r.get(0)?, session_id: r.get(1)?, kind: r.get(2)?, created_at: r.get(3)?, updated_at: r.get(4)? })
}

const ROOM: &str = "SELECT id, session_id, kind, created_at, updated_at FROM collective_rooms";

fn member_row(r: &rusqlite::Row) -> rusqlite::Result<Member> {
    Ok(Member { peer: r.get(0)?, conversation: r.get(1)?, specters: list(r.get(2)?), names: list(r.get(3)?), price_micro: r.get(4)?, joined_at: r.get(5)?, removed_at: r.get(6)?, seen: r.get(7)? })
}

const MEMBER: &str = "SELECT peer, conversation, specters, names, price_micro, joined_at, removed_at, seen FROM collective_room_people";

fn said_row(r: &rusqlite::Row) -> rusqlite::Result<Said> {
    Ok(Said { seq: r.get(0)?, speaker: r.get(1)?, to: list(r.get(2)?), text: r.get(3)?, files: list(r.get(4)?), kind: r.get(5)?, message: r.get(6)?, hidden: r.get::<_, i64>(7)? != 0, at: r.get(8)? })
}

const SAID_ROW: &str = "SELECT seq, speaker, to_peers, text, files, kind, message, hidden, at FROM collective_room_said";

pub fn create(conn: &Connection, session: &str, kind: &str, now: i64) -> AppResult<Room> {
    let id = crate::chat::store::new_id();
    conn.execute("INSERT INTO collective_rooms (id, session_id, kind, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)", params![id, session, kind, now])?;
    Ok(Room { id, session_id: session.to_string(), kind: kind.to_string(), created_at: now, updated_at: now })
}

pub fn get(conn: &Connection, id: &str) -> AppResult<Option<Room>> {
    Ok(conn.query_row(&format!("{ROOM} WHERE id = ?1"), params![id], room_row).optional()?)
}

pub fn in_session(conn: &Connection, session: &str) -> AppResult<Vec<Room>> {
    let mut stmt = conn.prepare(&format!("{ROOM} WHERE session_id = ?1 ORDER BY created_at, id"))?;
    let rows = stmt.query_map(params![session], room_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn of_conversation(conn: &Connection, conversation: &str) -> AppResult<Option<(Room, Member)>> {
    let room: Option<String> = conn.query_row("SELECT room FROM collective_room_people WHERE conversation = ?1", params![conversation], |r| r.get(0)).optional()?;
    let Some(room) = room.and_then(|id| get(conn, &id).ok().flatten()) else { return Ok(None) };
    let member = conn.query_row(&format!("{MEMBER} WHERE conversation = ?1"), params![conversation], member_row)?;
    Ok(Some((room, member)))
}

pub fn is_room_conversation(conn: &Connection, conversation: &str) -> bool {
    conn.query_row("SELECT EXISTS (SELECT 1 FROM collective_room_people WHERE conversation = ?1)", params![conversation], |r| r.get::<_, bool>(0)).unwrap_or(false)
}

pub fn members(conn: &Connection, room: &str) -> AppResult<Vec<Member>> {
    let mut stmt = conn.prepare(&format!("{MEMBER} WHERE room = ?1 ORDER BY joined_at, peer"))?;
    let rows = stmt.query_map(params![room], member_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn present(conn: &Connection, room: &str) -> AppResult<Vec<Member>> {
    Ok(members(conn, room)?.into_iter().filter(|m| m.removed_at.is_none()).collect())
}

pub fn member(conn: &Connection, room: &str, peer: &str) -> AppResult<Option<Member>> {
    Ok(conn.query_row(&format!("{MEMBER} WHERE room = ?1 AND peer = ?2"), params![room, peer], member_row).optional()?)
}

pub struct Joining<'a> {
    pub peer: &'a str,
    pub specters: &'a [String],
    pub names: &'a [String],
    pub price_micro: i64,
}

pub fn join(conn: &Connection, room: &Room, joining: &Joining<'_>, now: i64) -> AppResult<Member> {
    let specters = serde_json::to_string(joining.specters).unwrap_or_default();
    let names = serde_json::to_string(joining.names).unwrap_or_default();
    conn.execute(
        "INSERT INTO collective_room_people (room, peer, conversation, specters, names, price_micro, joined_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT (room, peer) DO UPDATE SET specters = excluded.specters, names = excluded.names, price_micro = excluded.price_micro, removed_at = NULL",
        params![room.id, joining.peer, crate::chat::store::new_id(), specters, names, joining.price_micro, now],
    )?;
    conn.execute("UPDATE collective_rooms SET updated_at = ?2 WHERE id = ?1", params![room.id, now])?;
    member(conn, &room.id, joining.peer)?.ok_or_else(|| AppError::Internal("room member".into()))
}

pub fn leave(conn: &Connection, room: &str, peer: &str, now: i64) -> AppResult<bool> {
    let changed = conn.execute("UPDATE collective_room_people SET removed_at = ?3 WHERE room = ?1 AND peer = ?2 AND removed_at IS NULL", params![room, peer, now])? > 0;
    conn.execute("UPDATE collective_rooms SET updated_at = ?2 WHERE id = ?1", params![room, now])?;
    Ok(changed)
}

pub fn set_seen(conn: &Connection, room: &str, peer: &str, seq: i64) -> AppResult<()> {
    conn.execute("UPDATE collective_room_people SET seen = MAX(seen, ?3) WHERE room = ?1 AND peer = ?2", params![room, peer, seq])?;
    Ok(())
}

pub struct Saying<'a> {
    pub speaker: &'a str,
    pub to: &'a [String],
    pub text: &'a str,
    pub files: &'a [String],
    pub kind: &'a str,
    pub message: Option<&'a str>,
    pub hidden: bool,
}

pub fn say(conn: &Connection, room: &str, saying: &Saying<'_>, now: i64) -> AppResult<i64> {
    conn.execute(
        "INSERT OR IGNORE INTO collective_room_said (room, speaker, to_peers, text, files, kind, message, hidden, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![room, saying.speaker, serde_json::to_string(saying.to).unwrap_or_default(), saying.text, serde_json::to_string(saying.files).unwrap_or_default(), saying.kind, saying.message, saying.hidden as i64, now],
    )?;
    let seq = match saying.message {
        Some(message) => conn.query_row("SELECT seq FROM collective_room_said WHERE message = ?1", params![message], |r| r.get(0))?,
        None => conn.last_insert_rowid(),
    };
    Ok(seq)
}

pub fn said(conn: &Connection, room: &str) -> AppResult<Vec<Said>> {
    let mut stmt = conn.prepare(&format!("{SAID_ROW} WHERE room = ?1 ORDER BY seq"))?;
    let rows = stmt.query_map(params![room], said_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn transcript_for(all: &[Said], caller: &str, member: &Member) -> Vec<Said> {
    all.iter()
        .filter(|s| s.seq > member.seen && !s.hidden && s.speaker != member.peer)
        .filter(|s| !(s.speaker == caller && s.to.contains(&member.peer)))
        .cloned()
        .collect()
}

pub fn names_of(conn: &Connection, peer: &str) -> String {
    known_name(conn, peer).unwrap_or_else(|| crate::t!("core.collective.rooms.someone"))
}

fn known_name(conn: &Connection, peer: &str) -> Option<String> {
    threads::name_of(conn, peer).filter(|n| !n.trim().is_empty())
}

pub async fn learn_names(state: &AppState, data: &UserData, peers: &[String]) {
    let unknown: Vec<String> = match data.conn() {
        Ok(conn) => peers.iter().filter(|p| known_name(&conn, p).is_none()).cloned().collect(),
        Err(_) => return,
    };
    if unknown.is_empty() {
        return;
    }
    let Ok(me) = Me::of(state, data) else { return };
    for peer in unknown {
        if let Ok(found) = talk::profile(&me, &peer).await {
            if let (Ok(conn), false) = (data.conn(), found.name.trim().is_empty()) {
                let _ = threads::remember(&conn, &peer, found.name.trim(), found.photo.as_deref(), crate::commands::now_ms());
            }
        }
    }
}

pub async fn explain(state: &AppState, data: &UserData, refused: &[Refusal]) -> AppResult<Vec<Refusing>> {
    let named: Vec<String> = refused.iter().filter(|r| r.reason.names_a_person()).filter_map(|r| r.id.clone()).collect();
    learn_names(state, data, &named).await;
    Ok(explained(&*data.conn()?, refused))
}

#[cfg(test)]
pub(crate) fn test_capacity(profile: &str, bytes: u64) {
    test_capacities().lock().unwrap_or_else(|e| e.into_inner()).insert(profile.to_string(), bytes);
}

#[cfg(test)]
fn test_capacities() -> &'static std::sync::Mutex<std::collections::HashMap<String, u64>> {
    static CAPS: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, u64>>> = std::sync::OnceLock::new();
    CAPS.get_or_init(Default::default)
}

#[cfg_attr(not(test), allow(unused_variables))]
fn capacity(profile: &str) -> u64 {
    #[cfg(test)]
    if let Some(bytes) = test_capacities().lock().unwrap_or_else(|e| e.into_inner()).get(profile) {
        return *bytes;
    }
    LETTER_ROOM
}

pub struct Packed {
    pub head: Letter,
    pub pieces: Vec<Letter>,
}

pub fn split(mut head: Letter, room: RoomHead, transcript: Vec<(FileHead, Vec<u8>)>, capacity: u64, max_files: usize) -> Packed {
    let base = head.head.text.len() as u64 + serde_json::to_vec(&room).map(|v| v.len() as u64).unwrap_or(0) + FILE_OVERHEAD + head.files.iter().map(|f| f.len() as u64 + FILE_OVERHEAD).sum::<u64>();
    let mut used = base;
    let mut pieces: Vec<Letter> = Vec::new();
    let mut current: Option<(Letter, u64)> = None;
    for (file, bytes) in transcript {
        let size = bytes.len() as u64 + FILE_OVERHEAD;
        if pieces.is_empty() && current.is_none() && head.files.len() < max_files && used + size <= capacity {
            used += size;
            head.head.files.push(file);
            head.files.push(bytes);
            continue;
        }
        let fresh = match current.take() {
            Some((letter, taken)) if letter.files.len() < max_files && taken + size <= capacity => (letter, taken),
            Some((letter, _)) => {
                pieces.push(letter);
                (Letter::default(), FILE_OVERHEAD)
            }
            None => (Letter::default(), FILE_OVERHEAD),
        };
        let (mut letter, taken) = fresh;
        letter.head.files.push(file);
        letter.files.push(bytes);
        current = Some((letter, taken + size));
    }
    if let Some((letter, _)) = current {
        pieces.push(letter);
    }
    head.head.room = Some(room);
    Packed { head, pieces }
}

pub fn refusal_text(conn: &Connection, refusal: &Refusal) -> String {
    let name = refusal.id.as_deref().map(|id| names_of(conn, id)).unwrap_or_default();
    match refusal.reason {
        Refused::Balance if refusal.gift_only => crate::i18n::t("core.collective.errors.gift_only"),
        Refused::Balance => crate::t!("core.collective.rooms.refused.balance", total = super::format_credits(refusal.need_micro.unwrap_or(0))),
        Refused::PriceChanged => crate::t!("core.collective.rooms.refused.price_changed", name = name),
        Refused::Unreachable => crate::t!("core.collective.rooms.refused.unreachable", name = name),
        Refused::QueueFull => crate::t!("core.collective.rooms.refused.queue_full", name = name),
        Refused::RoomFull => crate::t!("core.collective.rooms.refused.room_full"),
        Refused::Blocked => crate::t!("core.collective.rooms.refused.blocked"),
        Refused::RoomsUnsupported => crate::t!("core.collective.rooms.refused.unsupported", name = name),
        Refused::Unknown => crate::t!("core.collective.rooms.refused.unreachable", name = name),
    }
}

pub fn why(refusal: &Refusal) -> String {
    match refusal.reason {
        Refused::Balance if refusal.gift_only => crate::i18n::t("core.collective.errors.gift_only"),
        Refused::Balance => crate::t!("core.collective.rooms.why.balance", total = super::format_credits(refusal.need_micro.unwrap_or(0))),
        Refused::PriceChanged => crate::t!("core.collective.rooms.why.price_changed", price = super::format_credits(refusal.price_micro.unwrap_or(0))),
        Refused::Unreachable | Refused::Unknown => crate::t!("core.collective.rooms.why.unreachable"),
        Refused::QueueFull => crate::t!("core.collective.rooms.why.queue_full"),
        Refused::RoomFull => crate::t!("core.collective.rooms.why.room_full"),
        Refused::Blocked => crate::t!("core.collective.rooms.why.blocked"),
        Refused::RoomsUnsupported => crate::t!("core.collective.rooms.why.unsupported"),
    }
}

pub fn reason_name(reason: Refused) -> &'static str {
    match reason {
        Refused::Balance => "balance",
        Refused::PriceChanged => "price_changed",
        Refused::Unreachable => "unreachable",
        Refused::QueueFull => "queue_full",
        Refused::RoomFull => "room_full",
        Refused::Blocked => "blocked",
        Refused::RoomsUnsupported => "rooms_unsupported",
        Refused::Unknown => "unknown",
    }
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Refusing {
    pub peer: Option<String>,
    pub name: Option<String>,
    pub reason: String,
    pub text: String,
    pub why: String,
    pub price_micro: Option<i64>,
    pub need_micro: Option<i64>,
}

pub fn explained(conn: &Connection, refused: &[Refusal]) -> Vec<Refusing> {
    refused
        .iter()
        .map(|r| {
            let named = r.id.as_ref().filter(|_| r.reason.names_a_person());
            Refusing { peer: named.cloned(), name: named.map(|id| names_of(conn, id)), reason: if r.gift_only && r.reason == Refused::Balance { "gift_only".to_string() } else { reason_name(r.reason).to_string() }, text: refusal_text(conn, r), why: why(r), price_micro: r.price_micro, need_micro: r.need_micro }
        })
        .collect()
}

pub async fn check(state: &AppState, data: &UserData, people: &[String]) -> AppResult<Vec<Refusal>> {
    if people.is_empty() {
        return Ok(Vec::new());
    }
    if people.len() > MAX_OTHERS {
        return Ok(vec![Refusal::room(Refused::RoomFull)]);
    }
    let me = Me::of(state, data)?;
    Ok(talk::room_check(&me, people).await.map_err(talk::failure)?.refused)
}

pub struct Change<'a> {
    pub add: &'a [Adding],
    pub remove: &'a [String],
}

#[derive(Clone, Debug)]
pub struct Adding {
    pub peer: String,
    pub specters: Vec<String>,
    pub names: Vec<String>,
    pub price_micro: i64,
}

pub enum Changed {
    Done(Vec<Member>),
    Refused(Vec<Refusal>),
}

pub async fn change(state: &AppState, data: &UserData, room: &Room, change: Change<'_>) -> AppResult<Changed> {
    let now = crate::commands::now_ms();
    let present: Vec<String> = present(&*data.conn()?, &room.id)?.into_iter().map(|m| m.peer).collect();
    let mut after: Vec<String> = present.iter().filter(|p| !change.remove.contains(p)).cloned().collect();
    for adding in change.add {
        if adding.peer == data.profile_id {
            return Err(AppError::Validation(crate::t!("core.collective.talk.self")));
        }
        if !after.contains(&adding.peer) {
            after.push(adding.peer.clone());
        }
    }
    let joining: Vec<String> = change.add.iter().map(|a| a.peer.clone()).filter(|p| !present.contains(p)).collect();
    if !joining.is_empty() {
        let refused = check(state, data, &after).await?;
        let relevant: Vec<Refusal> = refused.into_iter().filter(|r| r.id.as_ref().is_none_or(|id| joining.contains(id))).collect();
        if !relevant.is_empty() {
            return Ok(Changed::Refused(relevant));
        }
        let me = Me::of(state, data)?;
        for peer in &joining {
            let profile = talk::profile(&me, peer).await.map_err(talk::failure)?;
            threads::remember(&*data.conn()?, peer, &profile.name, profile.photo.as_deref(), now)?;
        }
    }
    let leaving: Vec<Member> = {
        let conn = data.conn()?;
        for adding in change.add {
            join(&conn, room, &Joining { peer: &adding.peer, specters: &adding.specters, names: &adding.names, price_micro: adding.price_micro }, now)?;
        }
        let mut gone = Vec::new();
        for peer in change.remove {
            if let Some(m) = member(&conn, &room.id, peer)?.filter(|m| m.removed_at.is_none()) {
                leave(&conn, &room.id, peer, now)?;
                gone.push(m);
            }
        }
        gone
    };
    for gone in leaving {
        cancel_waiting(state, data, &gone).await;
    }
    Ok(Changed::Done(present_after(data, &room.id)?))
}

fn present_after(data: &UserData, room: &str) -> AppResult<Vec<Member>> {
    present(&*data.conn()?, room)
}

async fn cancel_waiting(state: &AppState, data: &UserData, gone: &Member) {
    let waiting: Vec<String> = data.conn().ok().and_then(|c| threads::tracked_conversation(&c, &gone.peer, &gone.conversation).ok()).unwrap_or_default().into_iter().filter(|t| t.direction == "out" && t.state == "queued").map(|t| t.id).collect();
    for id in waiting {
        let _ = super::outgoing::cancel(state, data, &id).await;
    }
}

pub struct Asked<'a> {
    pub room: &'a Room,
    pub to: &'a [String],
    pub text: &'a str,
    pub files: &'a [String],
    pub chat_message: Option<&'a str>,
    pub voice: bool,
    pub face: bool,
}

pub struct Went {
    pub peer: String,
    pub id: String,
    pub held_micro: i64,
}

pub enum Outcome {
    Sent(Vec<Went>),
    Refused(Vec<Refusal>),
}

pub fn recipients(present: &[Member], to: &[String]) -> AppResult<Vec<Member>> {
    if present.is_empty() {
        return Err(AppError::Validation(crate::t!("core.collective.rooms.empty")));
    }
    if to.is_empty() {
        return Err(AppError::Validation(crate::t!("core.collective.rooms.choose_people")));
    }
    let mut out = Vec::new();
    for peer in to {
        match present.iter().find(|m| &m.peer == peer) {
            Some(m) if !out.iter().any(|o: &Member| o.peer == m.peer) => out.push(m.clone()),
            Some(_) => {}
            None => return Err(AppError::Validation(crate::t!("core.collective.rooms.not_in_room"))),
        }
    }
    Ok(out)
}

pub fn all_or_listed(present: &[Member], to: &Value) -> Vec<String> {
    match to {
        Value::String(s) if s.trim().eq_ignore_ascii_case("all") => present.iter().map(|m| m.peer.clone()).collect(),
        Value::Array(list) => list.iter().filter_map(Value::as_str).map(|s| s.trim().to_lowercase()).collect(),
        Value::String(s) => vec![s.trim().to_lowercase()],
        _ => Vec::new(),
    }
}

struct Prepared {
    member: Member,
    head_id: String,
    head: Vec<u8>,
    pieces: Vec<(String, Vec<u8>)>,
}

fn people_of(conn: &Connection, present: &[Member]) -> Vec<RoomPerson> {
    present.iter().map(|m| RoomPerson { id: m.peer.clone(), name: names_of(conn, &m.peer), specters: m.names.clone() }).collect()
}

fn line_of(conn: &Connection, caller: &str, said: &Said, files: Vec<u32>) -> RoomLine {
    let name = if said.speaker == caller { String::new() } else { names_of(conn, &said.speaker) };
    RoomLine { from: said.speaker.clone(), name, to: said.to.clone(), text: said.text.clone(), files, delivered: said.kind == DELIVERED, at: said.at }
}

fn prepare(data: &UserData, me: &Me, asked: &Asked<'_>, member: &Member, to_key: &str, present: &[Member], all: &[Said]) -> AppResult<Prepared> {
    let mut own = Letter::text(asked.text);
    own.head.voice = asked.voice || asked.face;
    own.head.face = asked.face;
    if !super::cards::pack(data, &asked.room.session_id, asked.files, &mut own)?.is_empty() {
        return Err(AppError::Validation(crate::t!("core.collective.talk.too_large")));
    }
    let conn = data.conn()?;
    let transcript = transcript_for(all, &data.profile_id, member);
    let mut files: Vec<(FileHead, Vec<u8>)> = Vec::new();
    let mut lines = Vec::new();
    for said in &transcript {
        let mut indices = Vec::new();
        if said.kind == SAID {
            for id in &said.files {
                if let Some(found) = super::cards::load(data, &asked.room.session_id, id)? {
                    indices.push(own.files.len() as u32 + files.len() as u32);
                    files.push(found);
                }
            }
        }
        lines.push(line_of(&conn, &data.profile_id, said, indices));
    }
    let head = RoomHead { id: asked.room.id.clone(), people: people_of(&conn, present), to: asked.to.to_vec(), said: lines, own: own.files.len() as u32, pieces: Vec::new() };
    drop(conn);
    let head_id = talk::new_id();
    let packed = split(own, head, files, capacity(&data.profile_id), super::cards::MAX_FILES);
    let piece_ids: Vec<String> = packed.pieces.iter().map(|_| talk::new_id()).collect();
    let mut head_letter = packed.head;
    if let Some(room) = head_letter.head.room.as_mut() {
        room.pieces = piece_ids.clone();
    }
    let head = talk::sealed_for(me, to_key, &head_id, &head_letter).map_err(talk::failure)?;
    let mut pieces = Vec::new();
    for (id, mut letter) in piece_ids.into_iter().zip(packed.pieces) {
        letter.head.piece_of = Some(head_id.clone());
        pieces.push((id.clone(), talk::sealed_for(me, to_key, &id, &letter).map_err(talk::failure)?));
    }
    Ok(Prepared { member: member.clone(), head_id, head, pieces })
}

pub async fn ask(state: &AppState, data: &UserData, asked: Asked<'_>) -> AppResult<Outcome> {
    let me = Me::of(state, data)?;
    let now = crate::commands::now_ms();
    let (present, all) = {
        let conn = data.conn()?;
        (present(&conn, &asked.room.id)?, said(&conn, &asked.room.id)?)
    };
    let chosen = recipients(&present, asked.to)?;
    let mut prepared = Vec::new();
    for member in &chosen {
        let profile = talk::profile(&me, &member.peer).await.map_err(talk::failure)?;
        threads::remember(&*data.conn()?, &member.peer, &profile.name, profile.photo.as_deref(), now)?;
        prepared.push(prepare(data, &me, &asked, member, &profile.public_key, &present, &all)?);
    }
    let by = if asked.room.kind == "a2a" { SentBy::Agent } else { SentBy::Human };
    let mut messages = Vec::new();
    for p in &prepared {
        messages.push(Send { id: p.head_id.clone(), conversation: p.member.conversation.clone(), to: p.member.peer.clone(), specters: p.member.specters.clone(), price_micro: p.member.price_micro, bytes: p.head.len() as u64, sent_by: by, follows: None });
        for (id, bytes) in &p.pieces {
            messages.push(Send { id: id.clone(), conversation: p.member.conversation.clone(), to: p.member.peer.clone(), specters: p.member.specters.clone(), price_micro: 0, bytes: bytes.len() as u64, sent_by: by, follows: Some(p.head_id.clone()) });
        }
    }
    let ask = RoomSend { room: asked.room.id.clone(), people: present.iter().map(|m| m.peer.clone()).collect(), messages };
    let answer = talk::room_send(&me, &ask).await.map_err(talk::failure)?;
    if !answer.refused.is_empty() {
        return Ok(Outcome::Refused(answer.refused));
    }
    let held: std::collections::HashMap<String, i64> = answer.sent.iter().map(|s| (s.id.clone(), s.held_micro)).collect();
    {
        let conn = data.conn()?;
        for p in &prepared {
            if threads::thread(&conn, "out", &p.member.peer, &p.member.conversation)?.is_none() {
                add_thread(&conn, asked.room, &p.member, now)?;
            }
            threads::track(&conn, NewTracked { id: &p.head_id, direction: "out", peer: &p.member.peer, conversation: &p.member.conversation, session_id: &asked.room.session_id, chat_message: asked.chat_message, specters: &p.member.specters, price_micro: p.member.price_micro, state: "sending" }, now)?;
            threads::set_asked(&conn, &p.head_id, asked.text)?;
            let total = held.get(&p.head_id).copied().unwrap_or(0) + p.pieces.iter().map(|(id, _)| held.get(id).copied().unwrap_or(0)).sum::<i64>();
            threads::set_money(&conn, &p.head_id, Some(total), None, now)?;
        }
        let seq = say(&conn, &asked.room.id, &Saying { speaker: &data.profile_id, to: asked.to, text: asked.text, files: asked.files, kind: SAID, message: None, hidden: false }, now)?;
        for p in &prepared {
            set_seen(&conn, &asked.room.id, &p.member.peer, seq)?;
        }
    }
    let mut went = Vec::new();
    for p in prepared {
        let mut delivered = true;
        for (id, bytes) in &p.pieces {
            if talk::deliver_sealed(&me, id, bytes).await.is_err() {
                delivered = false;
                break;
            }
        }
        if delivered && talk::deliver_sealed(&me, &p.head_id, &p.head).await.is_err() {
            delivered = false;
        }
        let conn = data.conn()?;
        if delivered {
            threads::set_state(&conn, &p.head_id, "queued", None, now)?;
            let total = threads::tracked(&conn, &p.head_id)?.map(|t| t.held_micro).unwrap_or(0);
            went.push(Went { peer: p.member.peer.clone(), id: p.head_id.clone(), held_micro: total });
        } else {
            drop(conn);
            let _ = talk::cancel(&me, &p.head_id).await;
            threads::set_state(&*data.conn()?, &p.head_id, "dropped", Some("unreachable"), now)?;
        }
    }
    Ok(Outcome::Sent(went))
}

pub fn add_thread(conn: &Connection, room: &Room, member: &Member, now: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO collective_threads (direction, peer, conversation, kind, session_id, specters, created_at, room) VALUES ('out', ?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT (direction, peer, conversation) DO UPDATE SET specters = excluded.specters",
        params![member.peer, member.conversation, room.kind, room.session_id, serde_json::to_string(&member.specters).ok(), now, room.id],
    )?;
    Ok(())
}

pub struct Heard<'a> {
    pub peer: &'a str,
    pub conversation: &'a str,
    pub text: &'a str,
    pub files: &'a [String],
    pub reply: &'a str,
    pub delivered: bool,
}

pub fn heard(conn: &Connection, heard: &Heard<'_>, now: i64) -> AppResult<Option<(String, bool)>> {
    let Some((room, member)) = of_conversation(conn, heard.conversation)? else { return Ok(None) };
    if member.peer != heard.peer {
        return Ok(None);
    }
    let hidden = member.removed_at.is_some();
    let line = if heard.delivered { crate::t!("core.collective.rooms.delivered", name = names_of(conn, heard.peer)) } else { heard.text.to_string() };
    let files: Vec<String> = if heard.delivered { Vec::new() } else { heard.files.to_vec() };
    say(conn, &room.id, &Saying { speaker: heard.peer, to: &[], text: &line, files: &files, kind: if heard.delivered { DELIVERED } else { SAID }, message: Some(heard.reply), hidden }, now)?;
    Ok(Some((room.id, hidden)))
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PersonView {
    pub peer: String,
    pub name: String,
    pub photo: Option<String>,
    pub conversation: String,
    pub specters: Vec<String>,
    pub names: Vec<String>,
    pub price_micro: i64,
    pub removed: bool,
    pub joined_at: i64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RoomView {
    pub room: Room,
    pub people: Vec<PersonView>,
    pub messages: Vec<threads::Tracked>,
    pub said: Vec<Said>,
}

pub fn view(conn: &Connection, room: &Room) -> AppResult<RoomView> {
    let people = members(conn, &room.id)?
        .into_iter()
        .map(|m| {
            let person = threads::person(conn, &m.peer).ok().flatten();
            PersonView { name: person.as_ref().map(|p| p.name.clone()).filter(|n| !n.trim().is_empty()).unwrap_or_else(|| m.peer.chars().take(12).collect()), photo: person.and_then(|p| p.photo), peer: m.peer, conversation: m.conversation, specters: m.specters, names: m.names, price_micro: m.price_micro, removed: m.removed_at.is_some(), joined_at: m.joined_at }
        })
        .collect();
    let conversations: Vec<String> = members(conn, &room.id)?.into_iter().map(|m| m.conversation).collect();
    let messages = threads::tracked_in(conn, &room.session_id)?.into_iter().filter(|t| conversations.contains(&t.conversation)).collect();
    Ok(RoomView { room: room.clone(), people, messages, said: said(conn, &room.id)? })
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InRoom {
    pub room: String,
    pub caller: String,
    pub session_id: String,
    pub people: Vec<RoomPerson>,
    pub updated_at: i64,
}

pub fn seen_in(conn: &Connection, room: &str, caller: &str, session: &str, people: &[RoomPerson], now: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO collective_rooms_in (room, caller, session_id, people, updated_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (room, caller) DO UPDATE SET people = excluded.people, updated_at = excluded.updated_at",
        params![room, caller, session, serde_json::to_string(people).unwrap_or_default(), now],
    )?;
    Ok(())
}

pub fn in_room_of_session(conn: &Connection, session: &str) -> AppResult<Option<InRoom>> {
    Ok(conn
        .query_row("SELECT room, caller, session_id, people, updated_at FROM collective_rooms_in WHERE session_id = ?1", params![session], |r| {
            Ok(InRoom { room: r.get(0)?, caller: r.get(1)?, session_id: r.get(2)?, people: serde_json::from_str(&r.get::<_, String>(3)?).unwrap_or_default(), updated_at: r.get(4)? })
        })
        .optional()?)
}

pub fn origin_of(room: &RoomHead, me: &str, caller: &str, caller_name: &str, files: &[Option<(String, String)>]) -> Value {
    let said: Vec<Value> = room
        .said
        .iter()
        .map(|line| {
            let name = if line.from == caller { caller_name.to_string() } else { room.people.iter().find(|p| p.id == line.from).map(|p| p.name.clone()).unwrap_or_else(|| line.name.clone()) };
            let staged: Vec<Value> = line.files.iter().filter_map(|i| (*i as usize).checked_sub(room.own as usize)).filter_map(|i| files.get(i).and_then(Option::as_ref)).map(|(id, name)| json!({ "id": id, "name": name })).collect();
            json!({ "from": line.from, "name": name, "to": line.to, "text": line.text, "files": staged, "delivered": line.delivered, "at": line.at })
        })
        .collect();
    json!({ "id": room.id, "me": me, "people": room.people, "to": room.to, "said": said })
}

pub async fn pieces_of(me: &Me, head: &RoomHead, from_key: &str) -> Result<Vec<Letter>, super::client::Fail> {
    if head.pieces.is_empty() {
        return Ok(Vec::new());
    }
    let waiting = talk::inbox(me).await?;
    let mut out = Vec::new();
    for id in &head.pieces {
        let Some(piece) = waiting.iter().find(|m| &m.id == id) else {
            return Err(super::client::Fail::App(AppError::Validation("missing piece".into())));
        };
        let piece = collective_protocol::conversations::Incoming { from_key: from_key.to_string(), ..piece.clone() };
        out.push(talk::read(me, &piece).await?);
    }
    Ok(out)
}

pub fn own_and_heard(mut letter: Letter, pieces: Vec<Letter>) -> (Letter, Vec<(FileHead, Vec<u8>)>) {
    let own = letter.head.room.as_ref().map(|r| r.own as usize).unwrap_or(letter.files.len()).min(letter.files.len());
    let mut heard: Vec<(FileHead, Vec<u8>)> = letter.head.files.split_off(own).into_iter().zip(letter.files.split_off(own)).collect();
    for piece in pieces {
        heard.extend(piece.head.files.into_iter().zip(piece.files));
    }
    (letter, heard)
}

pub async fn stage_all(data: &Arc<UserData>, session: &str, files: Vec<(FileHead, Vec<u8>)>) -> Vec<Option<(String, String)>> {
    let (data, session) = (Arc::clone(data), session.to_string());
    let count = files.len();
    crate::commands::off_worker(move || files.iter().map(|(head, bytes)| crate::chat::attach(&data, &session, &head.name, &head.mime, bytes).ok().map(|a| (a.id, head.name.clone()))).collect()).await.unwrap_or_else(|_| vec![None; count])
}
