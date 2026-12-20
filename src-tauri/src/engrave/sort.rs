use rusqlite::{params, Connection};
use serde_json::{json, Value};

use crate::agent::{Kind as AgentKind, Record};
use crate::error::AppResult;
use crate::i18n::Lang;
use crate::post::{self, Origin, PersonInput};

pub const BATCH: usize = 25;
const OPENING: usize = 400;

pub struct Piece {
    pub writing_id: String,
    pub title: String,
    pub opening: String,
}

#[derive(Default)]
pub struct Batch {
    pub notes: Vec<Record>,
    pub pieces: Vec<Piece>,
    pub people: Vec<crate::people::PersonRow>,
}

impl Batch {
    pub fn is_empty(&self) -> bool {
        self.notes.is_empty() && self.pieces.is_empty() && self.people.is_empty()
    }
}

pub fn pending(conn: &Connection, people_on: bool) -> AppResult<Batch> {
    let notes: Vec<Record> = crate::agent::all(conn, &[AgentKind::Note])?.into_iter().take(BATCH).collect();
    let mut stmt = conn.prepare("SELECT w.id, a.id, a.title FROM post_writings w JOIN artifacts a ON a.id = w.artifact_id WHERE w.category IS NULL ORDER BY w.created_at LIMIT ?1")?;
    let rows: Vec<(String, String, String)> = stmt.query_map(params![BATCH as i64], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<_, _>>()?;
    let pieces = rows
        .into_iter()
        .map(|(writing_id, artifact, title)| {
            let text = crate::agent::artifacts::content(conn, &artifact, None).unwrap_or_default();
            Piece { writing_id, title, opening: text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(OPENING).collect() }
        })
        .collect();
    let people = if people_on { crate::people::list(conn)?.into_iter().filter(|p| p.rol.is_none() || p.yakinlik.is_none()).take(BATCH).collect() } else { Vec::new() };
    Ok(Batch { notes, pieces, people })
}

fn flat(text: &str, max: usize) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(max).collect()
}

pub fn task(batch: &Batch, lang: Lang) -> String {
    let mut items = Vec::new();
    for (i, note) in batch.notes.iter().enumerate() {
        let with = note.speaker.clone().unwrap_or_else(|| crate::i18n::t_in(lang, "ai.engrave.sort.nobody"));
        items.push(format!("- n{}: ({}, {}) {}", i + 1, crate::chat::iso_day(note.created_at), with, flat(&note.content, 2000)));
    }
    for (i, piece) in batch.pieces.iter().enumerate() {
        items.push(format!("- w{}: «{}» {}", i + 1, flat(&piece.title, 200), piece.opening));
    }
    for (i, person) in batch.people.iter().enumerate() {
        let about = [person.relation.as_deref(), person.nickname.as_deref(), person.title.as_deref(), person.organization.as_deref(), person.description.as_deref()].into_iter().flatten().collect::<Vec<_>>().join(" · ");
        items.push(format!("- p{}: {} — {}", i + 1, person.name, flat(&about, 600)));
    }
    crate::tf_in!(lang, "ai.engrave.sort.task", items = items.join("\n"))
}

fn parse(text: &str) -> Option<Value> {
    let start = text.find('{')?;
    let end = text.rfind('}')?;
    (end > start).then(|| serde_json::from_str(&text[start..=end]).ok()).flatten()
}

fn field<'a>(item: &'a Value, key: &str) -> Option<&'a str> {
    item.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

fn index(reference: &str, prefix: char) -> Option<usize> {
    reference.strip_prefix(prefix)?.parse::<usize>().ok()?.checked_sub(1)
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Sorted {
    pub notes: usize,
    pub pieces: usize,
    pub people: usize,
}

fn origin_of(note: &Record) -> Origin {
    let source = match note.source.as_str() {
        "api" => "api",
        "mcp" => "mcp",
        _ => "chat",
    };
    Origin { session: note.session_id.clone(), message_seq: None, speaker: note.speaker.clone(), source, actor: "engrave".into() }
}

fn move_note(conn: &Connection, note: &Record, item: &Value, birth: Option<&str>, now: i64) -> AppResult<bool> {
    let origin = origin_of(note);
    let tx = conn.unchecked_transaction()?;
    let made = match field(item, "kind") {
        Some("memory") => {
            let at = post::when(field(item, "when").or(Some(&crate::chat::iso_day(note.created_at))), birth, &post::today()).or_else(|_| post::when(None, birth, &crate::chat::iso_day(note.created_at)))?;
            post::save_memory(&tx, &origin, &note.content, &at, now)?
        }
        Some("person") => {
            let name = field(item, "name");
            let person_id = match name {
                Some(n) => crate::people::list(&tx)?.into_iter().find(|p| crate::agent::speaker_key(&p.name) == crate::agent::speaker_key(n)).map(|p| p.id),
                None => None,
            };
            let input = PersonInput {
                person_id: person_id.clone(),
                name: if person_id.is_some() { None } else { name.map(str::to_string) },
                relation: field(item, "relation").map(str::to_string),
                rol: field(item, "rol").filter(|r| post::ROLES.contains(r)).map(str::to_string),
                yakinlik: field(item, "yakinlik").filter(|y| post::CLOSENESS.contains(y)).map(str::to_string),
                note: Some(note.content.chars().take(post::MAX_TEXT).collect()),
                ..PersonInput::default()
            };
            if input.person_id.is_none() && input.name.is_none() {
                return Ok(false);
            }
            post::save_person(&tx, &origin, &input, now)?
        }
        Some("note") => post::save_note(&tx, &origin, field(item, "title"), &note.content.chars().take(post::MAX_TEXT).collect::<String>(), now)?,
        _ => return Ok(false),
    };
    tx.execute(&format!("UPDATE {} SET created_at = ?2 WHERE id = ?1", table_of(made.kind())), params![made.id, note.created_at])?;
    tx.execute("DELETE FROM agent_memory WHERE id = ?1 AND kind = 'note'", params![note.id])?;
    tx.commit()?;
    Ok(true)
}

fn table_of(kind: post::Kind) -> &'static str {
    match kind {
        post::Kind::Memory => "post_memories",
        post::Kind::Writing => "post_writings",
        post::Kind::Anecdote => "post_anecdotes",
        post::Kind::Person => "post_people",
        post::Kind::Experience => "post_experiences",
    }
}

pub fn apply(conn: &Connection, batch: &Batch, answer: &str, birth: Option<&str>, now: i64) -> AppResult<Sorted> {
    let mut sorted = Sorted::default();
    let Some(value) = parse(answer) else { return Ok(sorted) };
    for item in value.get("notes").and_then(Value::as_array).into_iter().flatten() {
        let Some(note) = field(item, "ref").and_then(|r| index(r, 'n')).and_then(|i| batch.notes.get(i)) else { continue };
        if move_note(conn, note, item, birth, now).unwrap_or(false) {
            sorted.notes += 1;
        }
    }
    for item in value.get("pieces").and_then(Value::as_array).into_iter().flatten() {
        let Some(piece) = field(item, "ref").and_then(|r| index(r, 'w')).and_then(|i| batch.pieces.get(i)) else { continue };
        if let Some(category) = field(item, "category").filter(|c| post::PIECE_CATEGORIES.contains(c)) {
            post::set_category(conn, &piece.writing_id, category, now)?;
            sorted.pieces += 1;
        }
    }
    for item in value.get("people").and_then(Value::as_array).into_iter().flatten() {
        let Some(person) = field(item, "ref").and_then(|r| index(r, 'p')).and_then(|i| batch.people.get(i)) else { continue };
        let rol = field(item, "rol").filter(|r| post::ROLES.contains(r));
        let yakinlik = field(item, "yakinlik").filter(|y| post::CLOSENESS.contains(y));
        if crate::people::fill_axes(conn, &person.id, rol, yakinlik, now)? {
            sorted.people += 1;
        }
    }
    Ok(sorted)
}

pub fn shape() -> Value {
    json!({
        "notes": [{ "ref": "n1", "kind": "memory | person | note", "when": "YYYY-MM-DD", "name": "", "relation": "", "rol": "", "yakinlik": "", "title": "" }],
        "pieces": [{ "ref": "w1", "category": post::PIECE_CATEGORIES.join(" | ") }],
        "people": [{ "ref": "p1", "rol": post::ROLES.join(" | "), "yakinlik": post::CLOSENESS.join(" | ") }]
    })
}

#[cfg(test)]
mod tests;
