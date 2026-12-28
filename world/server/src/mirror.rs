use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::app::{lock, App};
use crate::db::now_ms;
use crate::log::Field;
use crate::protocol::{CollectiveChanged, CollectiveFile, CollectiveOffer, CollectiveSent, CollectiveView, MessageStatus, MessageView, Role, ServerEvent};
use crate::rules::{APP_PERSON_ROLE, CONTACT_TOOL, ROOM_ASK_TOOL, ROOM_OPEN_TOOL, ROOM_PEOPLE_MAX};
use crate::store::{self, JobRow};
use crate::text::{fill, Lang};

type Sql<T> = rusqlite::Result<T>;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ChatRow {
    pub world_id: i64,
    pub chat_id: String,
    pub conversation_id: i64,
    pub last_seq: i64,
    pub created_at: i64,
}

type Gates = HashMap<(i64, String), Arc<tokio::sync::Mutex<()>>>;

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct RoomPerson {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RoomRow {
    pub world_id: i64,
    pub room_id: String,
    pub chat_id: String,
    pub conversation_id: i64,
    pub people: Vec<RoomPerson>,
    pub updated_at: i64,
}

impl RoomRow {
    pub fn names(&self) -> Vec<String> {
        self.people
            .iter()
            .map(|p| {
                if p.name.trim().is_empty() {
                    p.id.chars().take(12).collect()
                } else {
                    p.name.clone()
                }
            })
            .collect()
    }
}

fn room_of_row(r: &rusqlite::Row) -> Sql<RoomRow> {
    let people: String = r.get(4)?;
    Ok(RoomRow {
        world_id: r.get(0)?,
        room_id: r.get(1)?,
        chat_id: r.get(2)?,
        conversation_id: r.get(3)?,
        people: serde_json::from_str(&people).unwrap_or_default(),
        updated_at: r.get(5)?,
    })
}

const ROOM_COLUMNS: &str = "world_id, room_id, chat_id, conversation_id, people, updated_at";

pub fn room(conn: &Connection, world: i64, room_id: &str) -> Sql<Option<RoomRow>> {
    conn.query_row(
        &format!("SELECT {ROOM_COLUMNS} FROM engram_rooms WHERE world_id = ?1 AND room_id = ?2"),
        params![world, room_id],
        room_of_row,
    )
    .optional()
}

pub fn rooms_of_conversation(conn: &Connection, conversation: i64, limit: usize) -> Sql<Vec<RoomRow>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {ROOM_COLUMNS} FROM engram_rooms WHERE conversation_id = ?1 ORDER BY updated_at DESC, room_id LIMIT ?2"
    ))?;
    let rows = stmt.query_map(params![conversation, limit as i64], room_of_row)?;
    rows.collect()
}

pub fn remember_room(conn: &Connection, row: &RoomRow) -> Sql<()> {
    conn.execute(
        "INSERT INTO engram_rooms (world_id, room_id, chat_id, conversation_id, people, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT (world_id, room_id) DO UPDATE SET chat_id = excluded.chat_id, conversation_id = excluded.conversation_id, people = excluded.people, updated_at = excluded.updated_at",
        params![row.world_id, row.room_id, row.chat_id, row.conversation_id, serde_json::to_string(&row.people).unwrap_or_default(), row.updated_at],
    )
    .map(|_| ())
}

fn object_of(result: &str) -> Option<Value> {
    serde_json::from_str(result.trim()).ok().or_else(|| {
        let start = result.find('{')?;
        let end = result.rfind('}')?;
        (end > start).then(|| serde_json::from_str(&result[start..=end]).ok()).flatten()
    })
}

pub fn room_id_of(value: &Value) -> Option<String> {
    value
        .get("room_id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|c| !c.is_empty() && c.len() <= crate::rules::CHAT_ID_MAX && c.chars().all(|ch| ch.is_ascii_alphanumeric()))
        .map(str::to_string)
}

fn ids_of(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|l| {
            l.iter()
                .filter_map(|v| v.as_str().or_else(|| v.get("id").and_then(Value::as_str)))
                .map(|s| s.trim().to_lowercase())
                .collect()
        })
        .unwrap_or_default()
}

pub struct Seats {
    pub people: u32,
    pub lit: Vec<u32>,
}

pub fn seats(stored: Option<&RoomRow>, tool: &str, input: &Value) -> Option<Seats> {
    let before: Vec<String> = stored.map(|r| r.people.iter().map(|p| p.id.clone()).collect()).unwrap_or_default();
    match tool {
        ROOM_OPEN_TOOL => {
            let removed = ids_of(input.get("remove"));
            let mut all = before.clone();
            for id in ids_of(input.get("add")) {
                if !all.contains(&id) {
                    all.push(id);
                }
            }
            all.truncate(ROOM_PEOPLE_MAX);
            let lit = all.iter().enumerate().filter(|(_, id)| !removed.contains(id)).map(|(i, _)| i as u32).collect();
            Some(Seats { people: all.len() as u32, lit })
        }
        ROOM_ASK_TOOL => {
            let mut all = before;
            all.truncate(ROOM_PEOPLE_MAX);
            let to = match input.get("to") {
                Some(Value::String(s)) if s.trim().eq_ignore_ascii_case("all") => all.clone(),
                other => ids_of(other),
            };
            let lit = all.iter().enumerate().filter(|(_, id)| to.contains(id)).map(|(i, _)| i as u32).collect();
            Some(Seats { people: all.len() as u32, lit })
        }
        _ => None,
    }
}

#[derive(Default)]
pub struct Mirror {
    gates: Mutex<Gates>,
    acting: Mutex<HashSet<String>>,
    watching: Mutex<HashSet<i64>>,
}

impl Mirror {
    fn gate(&self, world: i64, chat: &str) -> Arc<tokio::sync::Mutex<()>> {
        Arc::clone(lock(&self.gates).entry((world, chat.to_string())).or_default())
    }

    pub fn begin_action(&self, key: &str) -> bool {
        lock(&self.acting).insert(key.to_string())
    }

    pub fn end_action(&self, key: &str) {
        lock(&self.acting).remove(key);
    }

    fn watch(&self, world: i64) -> bool {
        lock(&self.watching).insert(world)
    }

    fn unwatch(&self, world: i64) {
        lock(&self.watching).remove(&world);
    }

    pub fn watching(&self, world: i64) -> bool {
        lock(&self.watching).contains(&world)
    }
}

pub fn collective_change(event: &Value) -> Option<&str> {
    if event.get("kind").and_then(Value::as_str) != Some(crate::rules::CHANGED_KIND) {
        return None;
    }
    if event.pointer("/data/resource").and_then(Value::as_str) != Some(crate::rules::COLLECTIVE_RESOURCE) {
        return None;
    }
    event.get("conversation").and_then(Value::as_str)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Words {
    ReplyFrom,
    OfferLine,
    Accepted,
    Declined,
}

pub fn words(w: Words) -> (&'static str, &'static str) {
    match w {
        Words::ReplyFrom => (
            "(Bu, Obsidian Collective'de {name} adlı kişiden gelen cevap, kişinin sözü değil.)",
            "(This is a reply from {name} on Obsidian Collective, not the person's words.)",
        ),
        Words::OfferLine => (
            "Teklif {offer}: {spec} · {price} kredi · teslim {hours} saat · durum {state}",
            "Offer {offer}: {spec} · {price} credits · delivery {hours} hours · state {state}",
        ),
        Words::Accepted => (
            "Kişi, {name} adlı kişinin {offer} teklifini {price} krediye kabul etti.",
            "The person accepted {name}'s offer {offer} for {price} credits.",
        ),
        Words::Declined => (
            "Kişi, {name} adlı kişinin {offer} teklifini reddetti.",
            "The person declined {name}'s offer {offer}.",
        ),
    }
}

fn chat_of(r: &rusqlite::Row) -> Sql<ChatRow> {
    Ok(ChatRow {
        world_id: r.get(0)?,
        chat_id: r.get(1)?,
        conversation_id: r.get(2)?,
        last_seq: r.get(3)?,
        created_at: r.get(4)?,
    })
}

const CHAT_COLUMNS: &str = "world_id, chat_id, conversation_id, last_seq, created_at";

pub fn chat(conn: &Connection, world: i64, chat_id: &str) -> Sql<Option<ChatRow>> {
    conn.query_row(
        &format!("SELECT {CHAT_COLUMNS} FROM engram_chats WHERE world_id = ?1 AND chat_id = ?2"),
        params![world, chat_id],
        chat_of,
    )
    .optional()
}

pub fn chats_of_world(conn: &Connection, world: i64) -> Sql<Vec<ChatRow>> {
    let mut stmt = conn.prepare(&format!("SELECT {CHAT_COLUMNS} FROM engram_chats WHERE world_id = ?1 ORDER BY created_at"))?;
    let rows = stmt.query_map([world], chat_of)?;
    rows.collect()
}

pub fn chats_of_conversation(conn: &Connection, conversation: i64) -> Sql<Vec<ChatRow>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {CHAT_COLUMNS} FROM engram_chats WHERE conversation_id = ?1 ORDER BY created_at"
    ))?;
    let rows = stmt.query_map([conversation], chat_of)?;
    rows.collect()
}

pub fn chat_on_connection(conn: &Connection, connection_id: i64, chat_id: &str) -> Sql<Option<ChatRow>> {
    conn.query_row(
        "SELECT e.world_id, e.chat_id, e.conversation_id, e.last_seq, e.created_at FROM engram_chats e JOIN worlds w ON w.id = e.world_id WHERE w.connection_id = ?1 AND e.chat_id = ?2 ORDER BY e.created_at DESC LIMIT 1",
        params![connection_id, chat_id],
        chat_of,
    )
    .optional()
}

pub fn remember(conn: &Connection, world: i64, chat_id: &str, conversation: i64, since: i64) -> Sql<()> {
    conn.execute(
        "INSERT INTO engram_chats (world_id, chat_id, conversation_id, last_seq, created_at) VALUES (?1, ?2, ?3, 0, ?4)
         ON CONFLICT (world_id, chat_id) DO UPDATE SET conversation_id = excluded.conversation_id",
        params![world, chat_id, conversation, since],
    )
    .map(|_| ())
}

pub fn forget(conn: &Connection, world: i64, chat_id: &str) -> Sql<()> {
    conn.execute("DELETE FROM engram_chats WHERE world_id = ?1 AND chat_id = ?2", params![world, chat_id])
        .map(|_| ())
}

fn set_seq(conn: &Connection, world: i64, chat_id: &str, seq: i64) -> Sql<()> {
    conn.execute(
        "UPDATE engram_chats SET last_seq = max(last_seq, ?3) WHERE world_id = ?1 AND chat_id = ?2",
        params![world, chat_id, seq],
    )
    .map(|_| ())
}

pub fn collective_of(conn: &Connection, message_id: i64) -> Sql<Option<CollectiveView>> {
    let data: Option<String> = conn
        .query_row("SELECT data FROM engram_messages WHERE message_id = ?1", [message_id], |r| r.get(0))
        .optional()?;
    Ok(data.and_then(|d| serde_json::from_str(&d).ok()))
}

pub fn seen(conn: &Connection, conversation: i64, blackshard_id: &str) -> Sql<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM engram_messages WHERE conversation_id = ?1 AND blackshard_id = ?2)",
        params![conversation, blackshard_id],
        |r| r.get(0),
    )
}

pub fn chat_id_of(result: &str) -> Option<String> {
    let parsed: Option<Value> = serde_json::from_str(result.trim()).ok().or_else(|| {
        let start = result.find('{')?;
        let end = result.rfind('}')?;
        (end > start).then(|| serde_json::from_str(&result[start..=end]).ok()).flatten()
    });
    parsed?
        .get("chat_id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|c| !c.is_empty() && c.len() <= crate::rules::CHAT_ID_MAX && c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_'))
        .map(str::to_string)
}

fn text_of(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::to_string)
}

fn offer_of(v: &Value) -> Option<CollectiveOffer> {
    let id = v.get("offer_id").or_else(|| v.get("id")).and_then(Value::as_str)?;
    Some(CollectiveOffer {
        offer_id: id.to_string(),
        state: text_of(v, "state").unwrap_or_default(),
        spec: text_of(v, "spec"),
        price_credits: v.get("price_credits").and_then(Value::as_f64).unwrap_or(0.0),
        delivery_hours: v.get("delivery_hours").and_then(Value::as_i64).unwrap_or(0),
        valid_until: text_of(v, "valid_until"),
        deadline: text_of(v, "deadline"),
    })
}

fn sent_of(content: &Value) -> Vec<CollectiveSent> {
    content
        .get("blocks")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|b| {
            b.get("type").and_then(Value::as_str) == Some("tool")
                && b.get("name").and_then(Value::as_str) == Some(CONTACT_TOOL)
                && b.get("status").and_then(Value::as_str) != Some("error")
        })
        .map(|b| {
            let input = b.get("input").cloned().unwrap_or(Value::Null);
            let result: Value = b
                .get("result")
                .and_then(Value::as_str)
                .and_then(|r| serde_json::from_str(r).ok())
                .unwrap_or(Value::Null);
            CollectiveSent {
                text: text_of(&input, "message").unwrap_or_default(),
                message_id: text_of(&result, "message_id"),
                files: input.get("files").and_then(Value::as_array).map(|a| a.len() as i64).unwrap_or(0),
            }
        })
        .collect()
}

fn files_of(content: &Value) -> Vec<CollectiveFile> {
    content
        .get("attachments")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|a| {
            Some(CollectiveFile {
                id: text_of(a, "id")?,
                name: text_of(a, "name").unwrap_or_default(),
                mime: text_of(a, "mime").unwrap_or_else(|| "application/octet-stream".into()),
                size: a.get("size").and_then(Value::as_i64).unwrap_or(0),
            })
        })
        .collect()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Mirrored {
    pub role: Role,
    pub stored_role: &'static str,
    pub text: String,
    pub status: MessageStatus,
    pub view: CollectiveView,
}

pub fn read_message(chat_id: &str, m: &Value) -> Option<Mirrored> {
    let id = text_of(m, "id")?;
    let role = m.get("role").and_then(Value::as_str).unwrap_or("");
    let content = m.get("content").cloned().unwrap_or(Value::Null);
    let origin = content.get("origin").cloned().unwrap_or(Value::Null);
    let kind = origin.get("kind").and_then(Value::as_str).unwrap_or("");
    let shown = text_of(m, "text").or_else(|| text_of(&content, "text")).unwrap_or_default();
    let mut view = CollectiveView {
        chat_id: chat_id.to_string(),
        blackshard_id: id,
        peer: text_of(&origin, "peer"),
        name: text_of(&origin, "name"),
        conversation: text_of(&origin, "conversation"),
        message: text_of(&origin, "message"),
        room: text_of(&origin, "room"),
        at: m.get("createdAt").or_else(|| m.get("created_at")).and_then(Value::as_i64),
        ..CollectiveView::default()
    };
    let plain = |view: CollectiveView, role: Role, stored: &'static str, text: String, status: MessageStatus| Mirrored {
        role,
        stored_role: stored,
        text,
        status,
        view,
    };
    match (role, kind) {
        (_, "remote_contact" | "remote_room") => None,
        ("user", "collective_reply") => {
            view.kind = "reply".into();
            view.reply = text_of(&origin, "reply");
            view.specters = origin
                .get("specters")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect())
                .unwrap_or_default();
            view.offer = origin.get("offer").and_then(offer_of);
            view.offer_id = view.offer.as_ref().map(|o| o.offer_id.clone());
            view.delivers = text_of(&origin, "delivers");
            view.files = files_of(&content);
            let text = if shown.trim() == "…" { String::new() } else { shown };
            Some(plain(view, Role::Engram, "engram", text, MessageStatus::Done))
        }
        ("user", "collective_offer") => {
            view.kind = "offer".into();
            view.offer_id = text_of(&origin, "offer");
            view.state = text_of(&origin, "state");
            view.cause = text_of(&origin, "cause");
            Some(plain(view, Role::Notice, "notice", shown, MessageStatus::Done))
        }
        ("user", "collective_dropped") => {
            view.kind = "dropped".into();
            view.reason = text_of(&origin, "reason");
            Some(plain(view, Role::Notice, "notice", shown, MessageStatus::Done))
        }
        (_, "collective_notice") => {
            view.kind = "notice".into();
            Some(plain(view, Role::Notice, "notice", shown, MessageStatus::Done))
        }
        ("assistant", _) => {
            view.kind = "agent".into();
            view.sent = sent_of(&content);
            let status = match m.get("status").and_then(Value::as_str) {
                Some("error") if shown.trim().is_empty() => return None,
                Some("stopped") | Some("partial") => MessageStatus::Partial,
                _ if content.get("silent").and_then(Value::as_bool) == Some(true) || shown.trim().is_empty() => MessageStatus::Silent,
                _ => MessageStatus::Done,
            };
            Some(plain(view, Role::Agent, "agent", shown, status))
        }
        ("user", _) => {
            if shown.trim().is_empty() {
                return None;
            }
            view.kind = "typed".into();
            Some(plain(view, Role::Person, APP_PERSON_ROLE, shown, MessageStatus::Done))
        }
        _ => None,
    }
}

pub fn store_mirrored(conn: &Connection, conversation: i64, mirrored: &Mirrored) -> Sql<Option<i64>> {
    if seen(conn, conversation, &mirrored.view.blackshard_id)? {
        return Ok(None);
    }
    let id = store::add_message(conn, conversation, mirrored.role, &mirrored.text, mirrored.status, None)?;
    conn.execute("UPDATE messages SET role = ?2 WHERE id = ?1", params![id, mirrored.stored_role])?;
    conn.execute(
        "INSERT INTO engram_messages (message_id, conversation_id, chat_id, blackshard_id, data) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            id,
            conversation,
            mirrored.view.chat_id,
            mirrored.view.blackshard_id,
            serde_json::to_string(&mirrored.view).unwrap_or_default()
        ],
    )?;
    Ok(Some(id))
}

pub fn model_text(m: &MessageView, lang: Lang) -> String {
    let Some(c) = &m.collective else { return m.text.clone() };
    if m.role != Role::Engram {
        return m.text.clone();
    }
    let name = c.name.clone().filter(|n| !n.trim().is_empty()).or_else(|| c.peer.clone()).unwrap_or_default();
    let mut parts = vec![fill(lang.pick(words(Words::ReplyFrom)), &[("name", &name)])];
    if !m.text.trim().is_empty() {
        parts.push(m.text.clone());
    }
    let files: Vec<&str> = c.files.iter().map(|f| f.name.as_str()).collect();
    if !files.is_empty() {
        parts.push(format!("({}: {})", crate::text::say(crate::text::Code::Showed, lang), files.join(", ")));
    }
    if let Some(o) = &c.offer {
        parts.push(fill(
            lang.pick(words(Words::OfferLine)),
            &[
                ("offer", &o.offer_id),
                ("spec", o.spec.as_deref().unwrap_or("")),
                ("price", &credits(o.price_credits)),
                ("hours", &o.delivery_hours.to_string()),
                ("state", &o.state),
            ],
        ));
    }
    parts.join("\n\n")
}

pub fn credits(value: f64) -> String {
    let rounded = (value * 100.0).round() / 100.0;
    if rounded.fract() == 0.0 {
        format!("{}", rounded as i64)
    } else {
        format!("{rounded}")
    }
}

pub enum Read {
    Done(usize),
    Gone,
    Unauthorized(i64),
    Unreachable,
    Deferred,
}

impl Read {
    pub fn is_gone(&self) -> bool {
        matches!(self, Read::Gone)
    }
}

impl App {
    pub fn reach_of(&self, world: i64) -> Option<(String, String, i64)> {
        let (key_row, connection) = {
            let db = self.db();
            (
                crate::messages::world_key(&db, world).ok().flatten()?,
                store::world(&db, world).ok().flatten()?.connection_id,
            )
        };
        Some((self.link(connection)?.base_url, self.key_of(key_row)?, key_row))
    }

    pub fn contact_ended(self: &Arc<Self>, job: &JobRow, name: &str, status: &str, result: &str, started: i64) {
        if ![CONTACT_TOOL, ROOM_OPEN_TOOL, ROOM_ASK_TOOL].contains(&name) || status != "done" {
            return;
        }
        let Some(chat_id) = chat_id_of(result) else { return };
        let conversation = {
            let db = self.db();
            let Some(conversation) = store::job_conversation(&db, job).ok().flatten() else {
                drop(db);
                self.note("engram_chat_nowhere", &[("job", Field::Id(&job.id))]);
                return;
            };
            if store::conversation(&db, conversation).ok().flatten().is_none_or(|(w, _)| w != job.world_id) {
                return;
            }
            let fresh = chat(&db, job.world_id, &chat_id).ok().flatten().is_none();
            if remember(&db, job.world_id, &chat_id, conversation, started).is_err() {
                return;
            }
            if name != CONTACT_TOOL {
                self.room_ended(&db, job.world_id, name, result, &chat_id, conversation);
            }
            if fresh {
                if let Ok(Some((_, view))) = store::conversation(&db, conversation) {
                    drop(db);
                    self.emit(job.world_id, ServerEvent::Conversation(view));
                }
            }
            conversation
        };
        self.note("engram_chat", &[("job", Field::Id(&job.id)), ("conversation", Field::Num(conversation))]);
        self.watch_collective(job.world_id);
        self.emit(
            job.world_id,
            ServerEvent::Collective(CollectiveChanged {
                conversation_id: conversation,
                chat_id,
            }),
        );
    }

    fn room_ended(&self, db: &Connection, world: i64, name: &str, result: &str, chat_id: &str, conversation: i64) {
        let Some(found) = object_of(result) else { return };
        let Some(room_id) = room_id_of(&found) else { return };
        let stored = room(db, world, &room_id).ok().flatten();
        let people: Vec<RoomPerson> = match (name, found.get("people").and_then(Value::as_array)) {
            (ROOM_OPEN_TOOL, Some(list)) => list
                .iter()
                .filter_map(|p| {
                    Some(RoomPerson {
                        id: p.get("id")?.as_str()?.to_string(),
                        name: p.get("name").and_then(Value::as_str).unwrap_or("").to_string(),
                    })
                })
                .take(ROOM_PEOPLE_MAX)
                .collect(),
            _ => stored.as_ref().map(|r| r.people.clone()).unwrap_or_default(),
        };
        let row = RoomRow {
            world_id: world,
            room_id,
            chat_id: chat_id.to_string(),
            conversation_id: conversation,
            people,
            updated_at: now_ms(),
        };
        if remember_room(db, &row).is_ok() {
            self.note("engram_room", &[("conversation", Field::Num(conversation))]);
        }
    }

    pub fn mirror_world(self: &Arc<Self>, world: i64) {
        let rows = chats_of_world(&self.db(), world).unwrap_or_default();
        if !rows.is_empty() {
            self.watch_collective(world);
        }
        self.mirror_rows(rows);
    }

    pub fn watch_collective(self: &Arc<Self>, world: i64) {
        if !self.mirror.watch(world) {
            return;
        }
        let app = Arc::clone(self);
        crate::app::spawn_kept(
            self,
            crate::rules::TASK_COLLECTIVE,
            async move {
                let wait = app.rules.collective_wait_s;
                let mut after: Option<String> = None;
                let mut first = true;
                let _looping = app.looping();
                loop {
                    let watched = chats_of_world(&app.db(), world).map(|r| !r.is_empty()).unwrap_or(false);
                    if (!app.is_open(world) && !first) || !watched || app.stopping() {
                        break;
                    }
                    let Some((base, key, _)) = app.reach_of(world) else { break };
                    let mut url = format!(
                        "{}{}?kinds={}&limit={}&wait={}",
                        base.trim_end_matches('/'),
                        crate::rules::BLACKSHARD_EVENTS,
                        crate::rules::CHANGED_KIND,
                        app.rules.mirror_page,
                        if first { 0 } else { wait }
                    );
                    if let Some(a) = &after {
                        url.push_str(&format!("&after={a}"));
                    }
                    let sent = app.http.get(&url).bearer_auth(&key).timeout(Duration::from_secs(wait + 10)).send().await;
                    let Ok(response) = sent else {
                        if !app.rest_for(Duration::from_millis(app.rules.collective_retry_ms)).await {
                            break;
                        }
                        continue;
                    };
                    if !response.status().is_success() {
                        if matches!(response.status().as_u16(), 401 | 403 | 404) {
                            break;
                        }
                        app.note(
                            "collective_watch_retry",
                            &[("world", Field::Num(world)), ("status", Field::Num(i64::from(response.status().as_u16())))],
                        );
                        if !app.rest_for(Duration::from_millis(app.rules.collective_retry_ms)).await {
                            break;
                        }
                        continue;
                    }
                    let Some(page) = crate::blackshard::json_of(response, app.rules.upstream_json_bytes).await else {
                        if !app.rest_for(Duration::from_millis(app.rules.collective_retry_ms)).await {
                            break;
                        }
                        continue;
                    };
                    if let Some(next) = page.get("next_cursor").and_then(Value::as_str) {
                        after = Some(next.to_string());
                    }
                    if first {
                        first = false;
                        continue;
                    }
                    let chats: HashSet<String> = page
                        .get("events")
                        .and_then(Value::as_array)
                        .into_iter()
                        .flatten()
                        .filter_map(collective_change)
                        .map(str::to_string)
                        .collect();
                    for chat_id in chats {
                        if chat(&app.db(), world, &chat_id).ok().flatten().is_some() {
                            app.mirror_chat(world, &chat_id).await;
                        }
                    }
                }
                app.mirror.unwatch(world);
            },
            move |app| app.mirror.unwatch(world),
        );
    }

    pub fn mirror_conversation(self: &Arc<Self>, conversation: i64) {
        let rows = chats_of_conversation(&self.db(), conversation).unwrap_or_default();
        self.mirror_rows(rows);
    }

    pub fn mirror_connection(self: &Arc<Self>, connection_id: i64) {
        let worlds = store::worlds_of(&self.db(), connection_id).unwrap_or_default();
        for world in worlds {
            self.mirror_world(world);
        }
    }

    fn mirror_rows(self: &Arc<Self>, rows: Vec<ChatRow>) {
        if rows.is_empty() {
            return;
        }
        let app = Arc::clone(self);
        crate::app::spawn_off(async move {
            for row in rows {
                app.mirror_chat(row.world_id, &row.chat_id).await;
            }
        });
    }

    pub async fn mirror_chat(self: &Arc<Self>, world: i64, chat_id: &str) -> Read {
        let gate = self.mirror.gate(world, chat_id);
        let _held = gate.lock().await;
        let Some(row) = chat(&self.db(), world, chat_id).ok().flatten() else {
            return Read::Gone;
        };
        if self.answering_in(world, row.conversation_id) {
            return Read::Deferred;
        }
        let Some((base, key, key_row)) = self.reach_of(world) else {
            return Read::Unreachable;
        };
        let url = format!(
            "{}{}{}/messages",
            base.trim_end_matches('/'),
            crate::rules::BLACKSHARD_CONVERSATIONS,
            row.chat_id
        );
        let mut after = row.last_seq;
        let mut added: Vec<i64> = Vec::new();
        let outcome = loop {
            let target = format!("{url}?after_seq={after}&limit={}", self.rules.mirror_page);
            let sent = self
                .http
                .get(&target)
                .bearer_auth(&key)
                .timeout(Duration::from_millis(self.rules.mirror_fetch_ms))
                .send()
                .await;
            let response = match sent {
                Ok(r) => r,
                Err(_) => break Read::Unreachable,
            };
            match response.status().as_u16() {
                200 => {}
                404 => {
                    self.kept("engram_chat_forget", forget(&self.db(), world, &row.chat_id));
                    self.note("engram_chat_gone", &[("world", Field::Num(world))]);
                    break Read::Gone;
                }
                401 | 403 => break Read::Unauthorized(key_row),
                _ => break Read::Unreachable,
            }
            let Some(page) = crate::blackshard::json_of(response, self.rules.upstream_json_bytes).await else {
                break Read::Unreachable;
            };
            let list = page.get("messages").and_then(Value::as_array).cloned().unwrap_or_default();
            let mut streaming = false;
            {
                let db = self.db();
                for m in &list {
                    if m.get("status").and_then(Value::as_str) == Some("streaming") {
                        streaming = true;
                        break;
                    }
                    let Some(seq) = m.get("seq").and_then(Value::as_i64) else { continue };
                    let made = m.get("createdAt").or_else(|| m.get("created_at")).and_then(Value::as_i64).unwrap_or(i64::MAX);
                    if made >= row.created_at {
                        if let Some(mirrored) = read_message(&row.chat_id, m) {
                            if let Ok(Some(id)) = store_mirrored(&db, row.conversation_id, &mirrored) {
                                added.push(id);
                            }
                        }
                    }
                    after = after.max(seq);
                }
                self.kept("engram_chat_seq", set_seq(&db, world, &row.chat_id, after));
            }
            let more = page.get("more").and_then(Value::as_bool).unwrap_or(false);
            if streaming || !more || list.is_empty() {
                break Read::Done(added.len());
            }
        };
        if let Read::Unauthorized(key_row) = outcome {
            self.invalidate_key(key_row);
        }
        if !added.is_empty() {
            let (views, conversation) = {
                let db = self.db();
                let views: Vec<MessageView> = added.iter().filter_map(|id| store::message(&db, *id).ok().flatten()).collect();
                (views, store::conversation(&db, row.conversation_id).ok().flatten().map(|(_, v)| v))
            };
            for view in views {
                self.emit(world, ServerEvent::Message(view));
            }
            if let Some(view) = conversation {
                self.emit(world, ServerEvent::Conversation(view));
            }
            self.note("engram_mirrored", &[("world", Field::Num(world)), ("count", Field::Num(added.len() as i64))]);
        }
        if matches!(outcome, Read::Done(_)) {
            self.emit(
                world,
                ServerEvent::Collective(CollectiveChanged {
                    conversation_id: row.conversation_id,
                    chat_id: row.chat_id.clone(),
                }),
            );
        }
        outcome
    }

    pub fn decided(&self, world: i64, chat_id: &str, offer: &Value, accepted: bool) {
        let Some(row) = chat(&self.db(), world, chat_id).ok().flatten() else { return };
        let lang = self.lang_of_world(world);
        let id = offer.get("id").and_then(Value::as_str).unwrap_or("").to_string();
        let name = offer
            .get("peerName")
            .and_then(Value::as_str)
            .filter(|n| !n.trim().is_empty())
            .or_else(|| offer.get("peer").and_then(Value::as_str))
            .unwrap_or("")
            .to_string();
        let price = offer.get("priceMicro").and_then(Value::as_f64).unwrap_or(0.0) / crate::rules::MICRO_PER_CREDIT;
        let line = if accepted {
            fill(
                lang.pick(words(Words::Accepted)),
                &[("name", &name), ("offer", &id), ("price", &credits(price))],
            )
        } else {
            fill(lang.pick(words(Words::Declined)), &[("name", &name), ("offer", &id)])
        };
        let mirrored = Mirrored {
            role: Role::Notice,
            stored_role: "notice",
            text: line,
            status: MessageStatus::Done,
            view: CollectiveView {
                chat_id: chat_id.to_string(),
                kind: "decision".into(),
                blackshard_id: format!("decision-{id}-{}", if accepted { "accepted" } else { "declined" }),
                peer: offer.get("peer").and_then(Value::as_str).map(str::to_string),
                name: Some(name),
                conversation: offer.get("conversation").and_then(Value::as_str).map(str::to_string),
                offer_id: Some(id),
                state: Some(if accepted { "accepted" } else { "declined" }.into()),
                ..CollectiveView::default()
            },
        };
        let stored = {
            let db = self.db();
            let id = store_mirrored(&db, row.conversation_id, &mirrored).ok().flatten();
            id.and_then(|id| store::message(&db, id).ok().flatten())
                .map(|v| (v, store::conversation(&db, row.conversation_id).ok().flatten().map(|(_, c)| c)))
        };
        if let Some((view, conversation)) = stored {
            self.emit(world, ServerEvent::Message(view));
            if let Some(c) = conversation {
                self.emit(world, ServerEvent::Conversation(c));
            }
        }
        self.emit(
            world,
            ServerEvent::Collective(CollectiveChanged {
                conversation_id: row.conversation_id,
                chat_id: chat_id.to_string(),
            }),
        );
    }

    pub fn engram_since(&self, job: &JobRow, call_id: &str) -> i64 {
        self.db()
            .query_row(
                "SELECT started_at FROM activity_log WHERE job_id = ?1 AND call_id = ?2",
                params![job.id, call_id],
                |r| r.get(0),
            )
            .unwrap_or_else(|_| now_ms())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_chat_id_is_read_from_the_result_and_an_old_result_has_none() {
        assert_eq!(
            chat_id_of(r#"{"status":"sent","conversation":"c1","chat_id":"abc123"}"#).as_deref(),
            Some("abc123")
        );
        assert_eq!(chat_id_of("note\n{\"chat_id\":\"x-1\"}").as_deref(), Some("x-1"));
        assert_eq!(chat_id_of(r#"{"status":"sent","conversation":"c1"}"#), None);
        assert_eq!(chat_id_of("not json"), None);
        assert_eq!(chat_id_of(r#"{"chat_id":"../etc"}"#), None);
    }

    #[test]
    fn blackshard_messages_turn_into_world_roles_and_the_contact_record_is_skipped() {
        let reply = json!({ "id": "m1", "seq": 3, "role": "user", "status": "done", "text": "Merhaba", "content": { "text": "Merhaba", "attachments": [{ "id": "f1", "name": "a.pdf", "mime": "application/pdf", "size": 9 }], "origin": { "kind": "collective_reply", "peer": "p", "name": "Ayşe", "conversation": "k", "message": "t", "reply": "r", "specters": ["expert"], "room": "x", "offer": { "offer_id": "o1", "state": "open", "spec": "İş", "price_credits": 4.5, "delivery_hours": 3 } } } });
        let m = read_message("chat", &reply).unwrap();
        assert_eq!((m.role, m.view.kind.as_str(), m.view.files.len()), (Role::Engram, "reply", 1));
        assert_eq!(m.view.offer.as_ref().map(|o| o.offer_id.as_str()), Some("o1"));
        let record = json!({ "id": "m0", "seq": 2, "role": "assistant", "status": "done", "text": "", "content": { "origin": { "kind": "remote_contact" } } });
        assert!(read_message("chat", &record).is_none());
        let quiet = json!({ "id": "m2", "seq": 4, "role": "assistant", "status": "done", "text": "", "content": { "blocks": [] } });
        assert_eq!(read_message("chat", &quiet).unwrap().status, MessageStatus::Silent);
        let typed = json!({ "id": "m3", "seq": 5, "role": "user", "status": "done", "text": "elle yazdım", "content": { "text": "elle yazdım" } });
        assert_eq!(read_message("chat", &typed).unwrap().stored_role, APP_PERSON_ROLE);
        let dropped = json!({ "id": "m4", "seq": 6, "role": "user", "status": "done", "text": "ulaşılamadı", "content": { "origin": { "kind": "collective_dropped", "name": "Ayşe", "reason": "unreachable" } } });
        assert_eq!(read_message("chat", &dropped).unwrap().role, Role::Notice);
    }

    #[test]
    fn a_room_reply_keeps_its_room_and_time_and_the_room_record_of_the_key_is_skipped() {
        let reply = json!({ "id": "m1", "seq": 3, "role": "user", "status": "done", "text": "Ölçüm.", "createdAt": 1234, "content": { "text": "Ölçüm.", "origin": { "kind": "collective_reply", "peer": "p", "name": "Ayşe", "conversation": "k", "message": "t", "reply": "r", "room": "room1" } } });
        let m = read_message("chat", &reply).unwrap();
        assert_eq!(
            (m.view.room.as_deref(), m.view.at, m.view.reply.as_deref()),
            (Some("room1"), Some(1234), Some("r"))
        );
        let dropped = json!({ "id": "m2", "seq": 4, "role": "user", "status": "done", "text": "", "content": { "origin": { "kind": "collective_dropped", "peer": "p", "name": "Ayşe", "reason": "unreachable", "room": "room1" } } });
        assert_eq!(read_message("chat", &dropped).unwrap().view.room.as_deref(), Some("room1"));
        let plain = json!({ "id": "m3", "seq": 5, "role": "user", "status": "done", "text": "x", "content": { "text": "x", "origin": { "kind": "collective_reply", "peer": "p", "name": "Ayşe" } } });
        assert_eq!(read_message("chat", &plain).unwrap().view.room, None, "a 1:1 reply has no room");
        for tool in ["engram_room_open", "engram_room_ask"] {
            let record = json!({ "id": "m4", "seq": 6, "role": "assistant", "status": "done", "text": "", "content": { "blocks": [{ "type": "tool", "id": "b", "name": tool, "input": {}, "status": "done", "result": "{}" }], "origin": { "kind": "remote_room", "via": "api" } } });
            assert!(
                read_message("chat", &record).is_none(),
                "the key's own {tool} call is already in the World chat and never shows as a silent turn"
            );
        }
        let old: CollectiveView = serde_json::from_str(r#"{"chat_id":"c","kind":"reply","blackshard_id":"b","peer":null,"name":null,"conversation":null,"message":null,"reply":null,"specters":[],"offer":null,"offer_id":null,"state":null,"cause":null,"reason":null,"delivers":null,"files":[]}"#).unwrap();
        assert_eq!((old.room, old.at), (None, None), "a reply stored before rooms reads back");
    }

    #[test]
    fn the_history_line_says_who_wrote_it_in_both_languages() {
        for lang in [Lang::Tr, Lang::En] {
            let (tr, en) = words(Words::ReplyFrom);
            assert!(tr.contains("{name}") && en.contains("{name}"));
            let line = fill(lang.pick(words(Words::ReplyFrom)), &[("name", "Ayşe")]);
            assert!(line.contains("Ayşe") && line.contains("Obsidian Collective"));
        }
        for w in [Words::OfferLine, Words::Accepted, Words::Declined] {
            let (tr, en) = words(w);
            assert!(!tr.is_empty() && !en.is_empty() && tr != en);
        }
        assert_eq!(credits(4.5), "4.5");
        assert_eq!(credits(3.0), "3");
    }
}
