use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use super::{speaker_key, Caller, Viewer};
use crate::error::AppResult;

pub const POST: &str = "person:";
pub const BACKFILL_VERSION: i64 = 53;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Candidate {
    pub person_id: String,
    pub name: String,
    pub nickname: Option<String>,
    pub relation: Option<String>,
    pub title: Option<String>,
    pub organization: Option<String>,
}

#[cfg_attr(not(test), allow(dead_code))]
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Effective {
    pub person_id: String,
    pub rol: Option<String>,
    pub yakinlik: Option<String>,
}

#[cfg_attr(not(test), allow(dead_code))]
struct Override {
    rol: Option<String>,
    yakinlik: Option<String>,
    speaker_key: Option<String>,
}

pub fn normalize(raw: &str) -> Option<String> {
    let id = raw.trim().to_ascii_lowercase();
    let bare = id.strip_prefix(POST).unwrap_or(&id);
    crate::chat::store::is_id(bare).then_some(id)
}

fn words(name: &str) -> Vec<String> {
    speaker_key(name).split_whitespace().map(str::to_string).collect()
}

pub fn named(given: &str, name: &str, nickname: Option<&str>) -> bool {
    let wanted = words(given);
    if wanted.is_empty() {
        return false;
    }
    let full = words(name);
    if full.len() >= wanted.len() && full[..wanted.len()] == wanted[..] {
        return true;
    }
    let joined = wanted.join(" ");
    nickname.is_some_and(|n| n.split(',').any(|alias| speaker_key(alias.trim()) == joined))
}

pub fn candidates(conn: &Connection, given: &str, key: Option<&str>) -> AppResult<Vec<Candidate>> {
    let mut out = Vec::new();
    let mut stmt = conn.prepare("SELECT id, name, nickname, relation, title, organization FROM people ORDER BY id")?;
    let engram = stmt.query_map([], |r| Ok(Candidate { person_id: r.get(0)?, name: r.get(1)?, nickname: r.get(2)?, relation: r.get(3)?, title: r.get(4)?, organization: r.get(5)? }))?;
    for row in engram {
        let found = row?;
        if named(given, &found.name, found.nickname.as_deref()) {
            out.push(found);
        }
    }
    let mut stmt = conn.prepare("SELECT id, name, relation, title, organization FROM post_people WHERE person_id IS NULL AND name IS NOT NULL AND (speaker_key IS NULL OR speaker_key = ?1) ORDER BY id")?;
    let after = stmt.query_map(params![key], |r| Ok(Candidate { person_id: format!("{POST}{}", r.get::<_, String>(0)?), name: r.get(1)?, nickname: None, relation: r.get(2)?, title: r.get(3)?, organization: r.get(4)? }))?;
    for row in after {
        let found = row?;
        if named(given, &found.name, None) {
            out.push(found);
        }
    }
    Ok(out)
}

pub fn resolve(conn: &Connection, name: &str) -> AppResult<Option<String>> {
    if let Some(bound) = crate::serve::store::scoped_person(conn, name)? {
        return Ok(bound);
    }
    let found = candidates(conn, name, Some(&speaker_key(name)))?;
    Ok(match found.as_slice() {
        [only] => Some(only.person_id.clone()),
        _ => None,
    })
}

pub fn of_session(conn: &Connection, session: &str) -> AppResult<Option<String>> {
    Ok(conn.query_row("SELECT speaker_person FROM chat_sessions WHERE id = ?1", params![session], |r| r.get::<_, Option<String>>(0)).optional()?.flatten())
}

pub fn bind_session(conn: &Connection, session: &str, person: Option<&str>) -> AppResult<()> {
    let person = person.and_then(normalize);
    conn.execute("UPDATE chat_sessions SET speaker_person = ?2 WHERE id = ?1", params![session, person])?;
    Ok(())
}

pub fn unsure(conn: &Connection, viewer: &Viewer) -> AppResult<bool> {
    let (Some(session), Some(name)) = (viewer.session.as_deref(), viewer.speaker.as_deref()) else { return Ok(false) };
    if viewer.as_specter() || of_session(conn, session)?.is_some() {
        return Ok(false);
    }
    Ok(candidates(conn, name, viewer.key().as_deref())?.len() > 1)
}

pub fn of_caller(conn: &Connection, caller: &Caller) -> AppResult<Option<String>> {
    match caller {
        Caller::Chat(session) | Caller::Agent(session, _) => of_session(conn, session),
        Caller::Api(cell) | Caller::Mcp(cell) => match cell.key() {
            Some(key) => crate::serve::store::key_person(conn, key),
            None => Ok(None),
        },
    }
}

pub fn recipient(conn: &Connection, name: &str) -> AppResult<Option<String>> {
    let wanted = speaker_key(name);
    let mut stmt = conn.prepare("SELECT speaker, speaker_person FROM chat_sessions WHERE speaker IS NOT NULL AND speaker_person IS NOT NULL ORDER BY updated_at DESC, id")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    for row in rows {
        let (speaker, person) = row?;
        if speaker_key(&speaker) == wanted {
            return Ok(Some(person));
        }
    }
    resolve(conn, name)
}

#[cfg_attr(not(test), allow(dead_code))]
pub fn effective(conn: &Connection, caller: &Caller) -> AppResult<Option<Effective>> {
    let viewer = caller.viewer(conn)?;
    let person = of_caller(conn, caller)?;
    effective_for(conn, &viewer, person.as_deref())
}

#[cfg_attr(not(test), allow(dead_code))]
pub fn effective_for(conn: &Connection, viewer: &Viewer, person: Option<&str>) -> AppResult<Option<Effective>> {
    let Some(person) = person.and_then(normalize) else { return Ok(None) };
    if person.starts_with(POST) {
        let Some(entry) = crate::post::get(conn, &person)? else { return Ok(None) };
        if entry.person_id.is_some() || !entry.visible_to(viewer) {
            return Ok(None);
        }
        return Ok(Some(Effective { person_id: person, rol: entry.rol, yakinlik: entry.yakinlik }));
    }
    let base: Option<(Option<String>, Option<String>)> = conn.query_row("SELECT rol, yakinlik FROM people WHERE id = ?1", params![person], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
    let Some((rol, yakinlik)) = base else { return Ok(None) };
    let mut stmt = conn.prepare("SELECT rol, yakinlik, speaker_key FROM post_people WHERE person_id = ?1")?;
    let rows: Vec<Override> = stmt.query_map(params![person], |r| Ok(Override { rol: r.get(0)?, yakinlik: r.get(1)?, speaker_key: r.get(2)? }))?.collect::<Result<_, _>>()?;
    let key = viewer.key();
    let own = rows.iter().find(|r| r.speaker_key.is_some() && r.speaker_key == key);
    let owners = rows.iter().find(|r| r.speaker_key.is_none() && !viewer.as_specter());
    let pick = |field: fn(&Override) -> &Option<String>, engram: Option<String>| own.and_then(|r| field(r).clone()).or_else(|| owners.and_then(|r| field(r).clone())).or(engram);
    Ok(Some(Effective { person_id: person, rol: pick(|r| &r.rol, rol), yakinlik: pick(|r| &r.yakinlik, yakinlik) }))
}

pub fn backfill(conn: &Connection) -> AppResult<()> {
    crate::db::atomically(conn, || {
        crate::serve::store::backfill_people(conn)?;
        let mut stmt = conn.prepare("SELECT id, speaker FROM chat_sessions WHERE speaker IS NOT NULL AND speaker_person IS NULL ORDER BY id")?;
        let sessions: Vec<(String, String)> = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?;
        for (session, speaker) in sessions {
            if let Some(found) = resolve(conn, &speaker)? {
                bind_session(conn, &session, Some(&found))?;
            }
        }
        Ok(())
    })
}

#[cfg(test)]
mod tests;
