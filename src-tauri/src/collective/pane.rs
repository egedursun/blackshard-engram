use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::error::AppResult;

pub const CONTACT: &str = "contact";
pub const ROOM: &str = "room";
pub const BACKFILL_VERSION: i64 = 61;

pub fn own_session(conn: &Connection, session: &str) -> bool {
    conn.query_row(
        "SELECT NOT EXISTS (SELECT 1 FROM collective_threads WHERE session_id = ?1 AND kind IN ('h2a', 'in'))
            AND NOT EXISTS (SELECT 1 FROM collective_rooms WHERE session_id = ?1 AND kind = 'h2a')
            AND NOT EXISTS (SELECT 1 FROM collective_rooms_in WHERE session_id = ?1)",
        params![session],
        |r| r.get::<_, bool>(0),
    )
    .unwrap_or(false)
}

pub fn pane_of(conn: &Connection, session: &str, room: Option<&str>) -> Option<&'static str> {
    own_session(conn, session).then_some(if room.is_some() { ROOM } else { CONTACT })
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Backfill {
    pub moved: Vec<String>,
    pub left: Vec<(String, String)>,
}

fn reason_left(conn: &Connection, session: &str, origin: &Value) -> AppResult<Option<&'static str>> {
    let text = |k: &str| origin.get(k).and_then(Value::as_str).filter(|v| !v.is_empty());
    if let Some(room) = text("room") {
        let found: Option<i64> = conn.query_row("SELECT 1 FROM collective_rooms WHERE id = ?1 AND session_id = ?2 AND kind = 'a2a'", params![room, session], |r| r.get(0)).optional()?;
        return Ok(found.is_none().then_some("room_missing"));
    }
    let (Some(peer), Some(conversation)) = (text("peer"), text("conversation")) else { return Ok(Some("origin_incomplete")) };
    let found: Option<i64> = conn
        .query_row("SELECT 1 FROM collective_threads WHERE direction = 'out' AND kind = 'a2a' AND room IS NULL AND peer = ?1 AND conversation = ?2 AND session_id = ?3", params![peer, conversation, session], |r| r.get(0))
        .optional()?;
    Ok(found.is_none().then_some("thread_missing"))
}

fn tag(conn: &Connection, rows: Vec<(String, String, String)>, now: i64, done: &mut Backfill) -> AppResult<()> {
    for (id, session, content) in rows {
        if !own_session(conn, &session) {
            continue;
        }
        let parsed: Value = serde_json::from_str(&content).unwrap_or(Value::Null);
        let origin = parsed.get("origin").cloned().unwrap_or(Value::Null);
        if let Some(reason) = reason_left(conn, &session, &origin)? {
            done.left.push((id, reason.to_string()));
            continue;
        }
        let pane = if origin.get("room").and_then(Value::as_str).is_some_and(|r| !r.is_empty()) { ROOM } else { CONTACT };
        conn.execute("INSERT OR IGNORE INTO collective_pane_backup (message_id, session_id, content, at) VALUES (?1, ?2, ?3, ?4)", params![id, session, content, now])?;
        conn.execute("UPDATE chat_messages SET content = json_set(content, '$.origin.pane', ?2) WHERE id = ?1", params![id, pane])?;
        done.moved.push(id);
    }
    Ok(())
}

pub fn backfill(conn: &Connection, now: i64) -> AppResult<Backfill> {
    let rows: Vec<(String, String, String)> = {
        let mut stmt = conn.prepare(
            "SELECT id, session_id, content FROM chat_messages WHERE role = 'user' AND json_valid(content) AND json_extract(content, '$.origin.kind') = 'collective_reply' AND json_extract(content, '$.origin.pane') IS NULL ORDER BY session_id, seq",
        )?;
        let found = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        found.collect::<Result<_, _>>()?
    };
    let mut done = Backfill::default();
    conn.execute_batch("BEGIN;")?;
    match tag(conn, rows, now, &mut done) {
        Ok(()) => conn.execute_batch("COMMIT;")?,
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK;");
            return Err(e);
        }
    }
    for (id, reason) in &done.left {
        eprintln!("collective pane backfill left {id}: {reason}");
    }
    Ok(done)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn hex(n: u8) -> String {
        format!("{n:02x}").repeat(16)
    }

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        crate::db::migrate(&conn, crate::db::migrations()).unwrap();
        conn
    }

    fn session(conn: &Connection, title: &str) -> String {
        crate::chat::store::create_session(conn, title, 1).unwrap().id
    }

    fn reply(conn: &Connection, session: &str, origin: Value) -> String {
        let content = json!({ "text": "Deniz'in cevabı", "attachments": [], "origin": origin });
        crate::chat::store::insert_message(conn, crate::chat::store::NewMessage { session_id: session, role: "user", content: &content, status: "done", parent_session: None, model: None, provider: None, now: 2 }).unwrap().id
    }

    fn thread(conn: &Connection, session: &str, peer: &str, conversation: &str, kind: &str, direction: &str) {
        crate::collective::threads::add_thread(conn, &crate::collective::threads::Thread { direction: direction.into(), peer: peer.into(), conversation: conversation.into(), kind: kind.into(), session_id: session.into(), specters: vec!["expert".into()], created_at: 1 }).unwrap();
    }

    fn origin_of(conn: &Connection, id: &str) -> Value {
        let content: String = conn.query_row("SELECT content FROM chat_messages WHERE id = ?1", [id], |r| r.get(0)).unwrap();
        serde_json::from_str::<Value>(&content).unwrap()["origin"].clone()
    }

    #[test]
    fn old_replies_in_the_clones_chats_join_their_contact_pane_once_with_a_backup_and_odd_ones_are_left_and_listed() {
        let conn = db();
        let own = session(&conn, "Kendi");
        thread(&conn, &own, &hex(1), &hex(2), "a2a", "out");
        let contact = reply(&conn, &own, json!({ "kind": "collective_reply", "peer": hex(1), "name": "Deniz", "conversation": hex(2), "message": hex(3), "reply": hex(4) }));
        let orphan = reply(&conn, &own, json!({ "kind": "collective_reply", "peer": hex(5), "name": "Can", "conversation": hex(6), "message": hex(7), "reply": hex(8) }));
        let broken = reply(&conn, &own, json!({ "kind": "collective_reply", "name": "Ali" }));
        let lost_room = reply(&conn, &own, json!({ "kind": "collective_reply", "peer": hex(1), "name": "Deniz", "conversation": hex(9), "room": hex(10) }));
        let incoming = session(&conn, "Gelen");
        thread(&conn, &incoming, &hex(11), &hex(12), "in", "in");
        let chain = reply(&conn, &incoming, json!({ "kind": "collective_reply", "peer": hex(1), "name": "Deniz", "conversation": hex(13), "message": hex(14), "reply": hex(15) }));
        let before_chain = origin_of(&conn, &chain);

        let first = backfill(&conn, 5).unwrap();
        assert_eq!(first.moved, vec![contact.clone()]);
        let mut left = first.left.clone();
        left.sort();
        let mut want = vec![(orphan.clone(), "thread_missing".to_string()), (broken.clone(), "origin_incomplete".to_string()), (lost_room.clone(), "room_missing".to_string())];
        want.sort();
        assert_eq!(left, want, "ambiguous replies are left as they are and listed with why");
        assert_eq!(origin_of(&conn, &contact)["pane"], CONTACT);
        assert_eq!(origin_of(&conn, &contact)["reply"], hex(4), "the rest of the origin is kept");
        for id in [&orphan, &broken, &lost_room] {
            assert!(origin_of(&conn, id).get("pane").is_none(), "{id} is untouched");
        }
        assert_eq!(origin_of(&conn, &chain), before_chain, "a Gelen chain keeps its replies as they were");
        let backup: String = conn.query_row("SELECT content FROM collective_pane_backup WHERE message_id = ?1", [&contact], |r| r.get(0)).unwrap();
        assert!(serde_json::from_str::<Value>(&backup).unwrap()["origin"].get("pane").is_none(), "the backup holds the row as it was before");
        let text: String = conn.query_row("SELECT json_extract(content, '$.text') FROM chat_messages WHERE id = ?1", [&contact], |r| r.get(0)).unwrap();
        assert_eq!(text, "Deniz'in cevabı", "the clone still has the reply as a fact");

        let again = backfill(&conn, 6).unwrap();
        assert!(again.moved.is_empty(), "a second run moves nothing");
        assert_eq!(again.left.len(), 3);
        let backups: i64 = conn.query_row("SELECT COUNT(*) FROM collective_pane_backup", [], |r| r.get(0)).unwrap();
        assert_eq!(backups, 1);
    }

    #[test]
    fn the_update_snapshots_the_profile_before_tagging_old_replies() {
        let dir = crate::testing::TempDir::new("pane-backfill-update");
        let path = dir.path().join("blackshard.db");
        let conn = crate::db::connect(&path).unwrap();
        let all = crate::db::migrations();
        let at = all.iter().position(|(v, _)| *v == BACKFILL_VERSION).unwrap();
        crate::db::migrate(&conn, &all[..at]).unwrap();
        let own = session(&conn, "Kendi");
        thread(&conn, &own, &hex(1), &hex(2), "a2a", "out");
        let id = reply(&conn, &own, json!({ "kind": "collective_reply", "peer": hex(1), "name": "Deniz", "conversation": hex(2), "message": hex(3), "reply": hex(4) }));
        let upgraded = crate::db::guarded(&path, conn, crate::db::latest_version(), crate::db::upgrade).unwrap();
        assert_eq!(origin_of(&upgraded, &id)["pane"], CONTACT);
        drop(upgraded);
        let snapshot = Connection::open(crate::db::before_update(&path)).unwrap();
        assert!(origin_of(&snapshot, &id).get("pane").is_none(), "the snapshot taken before the update holds the reply untouched");
    }

    #[test]
    fn a_room_reply_in_a_clones_room_joins_the_room_pane() {
        let conn = db();
        let own = session(&conn, "Kendi");
        let room = hex(20);
        conn.execute("INSERT INTO collective_rooms (id, session_id, kind, created_at, updated_at) VALUES (?1, ?2, 'a2a', 1, 1)", params![room, own]).unwrap();
        let id = reply(&conn, &own, json!({ "kind": "collective_reply", "peer": hex(1), "name": "Deniz", "conversation": hex(21), "message": hex(22), "reply": hex(23), "room": room }));
        assert_eq!(backfill(&conn, 3).unwrap().moved, vec![id.clone()]);
        assert_eq!(origin_of(&conn, &id)["pane"], ROOM);
    }

    #[test]
    fn only_the_clones_own_chats_get_a_pane() {
        let conn = db();
        let own = session(&conn, "Kendi");
        let out = session(&conn, "Giden");
        thread(&conn, &out, &hex(1), &hex(2), "h2a", "out");
        let incoming = session(&conn, "Gelen");
        thread(&conn, &incoming, &hex(3), &hex(4), "in", "in");
        assert_eq!(pane_of(&conn, &own, None), Some(CONTACT));
        assert_eq!(pane_of(&conn, &own, Some(&hex(9))), Some(ROOM));
        assert_eq!(pane_of(&conn, &out, None), None);
        assert_eq!(pane_of(&conn, &incoming, None), None);
    }
}
