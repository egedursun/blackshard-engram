use rusqlite::{params, Connection};

use crate::error::AppResult;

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
