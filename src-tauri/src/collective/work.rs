use rusqlite::{params, Connection, OptionalExtension};

use crate::error::AppResult;

pub struct Contact {
    pub peer: String,
    pub name: String,
    pub text: String,
    pub updated_at: i64,
}

pub fn contacts(conn: &Connection) -> AppResult<Vec<Contact>> {
    let people: Vec<(String, String, bool, Option<i64>, i64)> = {
        let mut stmt = conn.prepare("SELECT peer, name, saved, blocked_at, updated_at FROM collective_people ORDER BY peer")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? != 0, r.get(3)?, r.get(4)?)))?;
        rows.collect::<Result<_, _>>()?
    };
    let book = crate::specters::load(conn).ok();
    let mut out = Vec::new();
    for (peer, name, saved, blocked, updated) in people {
        let threads: Vec<(String, String, Option<String>, i64)> = {
            let mut stmt = conn.prepare("SELECT t.direction, t.session_id, t.specters, t.created_at FROM collective_threads t WHERE t.peer = ?1 ORDER BY t.created_at")?;
            let rows = stmt.query_map(params![peer], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
            rows.collect::<Result<_, _>>()?
        };
        if !saved && threads.is_empty() {
            continue;
        }
        let shown = if name.trim().is_empty() { peer.clone() } else { name.clone() };
        let mut lines = vec![crate::t!("ai.collective.contact.who", name = shown, id = peer)];
        if saved {
            lines.push(crate::t!("ai.collective.contact.saved"));
        }
        if blocked.is_some() {
            lines.push(crate::t!("ai.collective.contact.blocked"));
        }
        let mut latest = updated;
        for (direction, session, specters, at) in &threads {
            latest = latest.max(*at);
            let list: Vec<String> = specters.as_deref().and_then(|raw| serde_json::from_str(raw).ok()).unwrap_or_default();
            let title: Option<String> = conn.query_row("SELECT title FROM chat_sessions WHERE id = ?1", params![session], |r| r.get(0)).optional()?;
            if direction == "in" {
                let names: Vec<String> = list.iter().map(|id| book.as_ref().and_then(|b| b.get(id).map(crate::specters::label)).unwrap_or_else(|| id.clone())).collect();
                lines.push(crate::t!("ai.collective.contact.wrote_to_you", specters = names.join(", ")));
                continue;
            }
            lines.push(crate::t!("ai.collective.contact.you_wrote", specters = list.join(", "), chat = title.unwrap_or_default()));
            let summary: Option<String> = conn.query_row("SELECT summary FROM post_experiences WHERE session_id = ?1 AND speaker_key IS NULL AND summary IS NOT NULL", params![session], |r| r.get(0)).optional()?;
            if let Some(summary) = summary {
                lines.push(crate::t!("ai.collective.contact.summary", text = summary.chars().take(2000).collect::<String>()));
            }
        }
        out.push(Contact { peer, name: shown, text: lines.join("\n"), updated_at: latest });
    }
    Ok(out)
}

fn callers(conn: &Connection) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT DISTINCT peer FROM collective_threads WHERE direction = 'in'")?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn forget_owned_by(conn: &Connection, peer: &str) -> AppResult<usize> {
    let key = crate::agent::speaker_key(peer);
    let tasks = conn.execute("DELETE FROM agent_tasks WHERE speaker_key = ?1", params![key])?;
    let triggers = conn.execute("DELETE FROM agent_triggers WHERE speaker_key = ?1", params![key])?;
    Ok(tasks + triggers)
}

pub fn forget_conversation(conn: &Connection, session: &str) -> AppResult<usize> {
    let Some(thread) = super::threads::thread_of_session(conn, session)?.filter(|t| t.direction == "in") else { return Ok(0) };
    let key = crate::agent::speaker_key(&thread.peer);
    let tasks = conn.execute("DELETE FROM agent_tasks WHERE session_id = ?1 AND speaker_key = ?2", params![session, key])?;
    let triggers = conn.execute("DELETE FROM agent_triggers WHERE session_id = ?1 AND speaker_key = ?2", params![session, key])?;
    Ok(tasks + triggers)
}

pub fn forget_caller(conn: &Connection, peer: &str) -> AppResult<usize> {
    forget_owned_by(conn, peer)
}

pub fn forget_all_callers(conn: &Connection) -> AppResult<usize> {
    let mut gone = 0;
    for peer in callers(conn)? {
        gone += forget_owned_by(conn, &peer)?;
    }
    Ok(gone)
}

fn may_reach(book: &crate::specters::Book, specter: &str, caller: &str) -> bool {
    book.specters.iter().any(|s| s.id == specter && (s.everyone || s.people.iter().any(|p| p.id == caller)))
}

pub fn forget_unreachable(conn: &Connection) -> AppResult<usize> {
    let book = crate::specters::load(conn)?;
    let mut gone = 0;
    for peer in callers(conn)? {
        let key = crate::agent::speaker_key(&peer);
        let triggers: Vec<(String, Option<String>)> = {
            let mut stmt = conn.prepare("SELECT id, specters FROM agent_triggers WHERE speaker_key = ?1")?;
            let rows = stmt.query_map(params![key], |r| Ok((r.get(0)?, r.get(1)?)))?;
            rows.collect::<Result<_, _>>()?
        };
        for (id, specters) in triggers {
            let bound: Vec<String> = specters.and_then(|raw| serde_json::from_str(&raw).ok()).unwrap_or_default();
            if bound.iter().any(|s| !may_reach(&book, s, &peer)) {
                gone += conn.execute("DELETE FROM agent_triggers WHERE id = ?1", params![id])?;
            }
        }
        let tasks: Vec<(String, Option<String>)> = {
            let mut stmt = conn.prepare("SELECT t.id, c.specters FROM agent_tasks t JOIN collective_threads c ON c.session_id = t.session_id AND c.direction = 'in' WHERE t.speaker_key = ?1")?;
            let rows = stmt.query_map(params![key], |r| Ok((r.get(0)?, r.get(1)?)))?;
            rows.collect::<Result<_, _>>()?
        };
        for (id, specters) in tasks {
            let bound: Vec<String> = specters.and_then(|raw| serde_json::from_str(&raw).ok()).unwrap_or_default();
            if bound.iter().any(|s| !may_reach(&book, s, &peer)) {
                gone += conn.execute("DELETE FROM agent_tasks WHERE id = ?1", params![id])?;
            }
        }
    }
    Ok(gone)
}
