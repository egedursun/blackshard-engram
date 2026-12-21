use std::collections::HashMap;

use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};

use crate::error::AppResult;

pub const ROLES: [&str; 4] = ["partner", "ust", "esit", "alt"];
pub const CLOSENESS: [&str; 3] = ["yakin", "uzak", "hasim"];
pub const PUBLIC_CATEGORIES: [&str; 4] = ["sosyal", "gorus", "eser", "belge"];
pub const SELF: &str = "self";
pub const PUBLIC: &str = "public";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Channel {
    Chat,
    Long,
}

impl Channel {
    pub fn key(self) -> &'static str {
        match self {
            Channel::Chat => "chat",
            Channel::Long => "long",
        }
    }

    pub fn parse(raw: &str) -> Option<Channel> {
        match raw {
            "chat" => Some(Channel::Chat),
            "long" => Some(Channel::Long),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Cell {
    pub rol: &'static str,
    pub yakinlik: &'static str,
}

impl Cell {
    pub const DEFAULT: Cell = Cell { rol: "esit", yakinlik: "uzak" };

    pub fn of(rol: Option<&str>, yakinlik: Option<&str>) -> Cell {
        match (rol.and_then(|r| ROLES.iter().find(|x| **x == r)), yakinlik.and_then(|y| CLOSENESS.iter().find(|x| **x == y))) {
            (Some(rol), Some(yakinlik)) => Cell { rol, yakinlik },
            _ => Cell::DEFAULT,
        }
    }

    pub fn all() -> impl Iterator<Item = Cell> {
        ROLES.into_iter().flat_map(|rol| CLOSENESS.into_iter().map(move |yakinlik| Cell { rol, yakinlik }))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Form {
    Own,
    Public,
    Cell(Channel, Cell),
}

impl Form {
    pub fn key(self) -> String {
        match self {
            Form::Own => format!("long:{SELF}"),
            Form::Public => format!("long:{PUBLIC}"),
            Form::Cell(channel, cell) => format!("{}:{}-{}", channel.key(), cell.rol, cell.yakinlik),
        }
    }

    #[cfg_attr(not(test), allow(dead_code))]
    pub fn parse(raw: &str) -> Option<Form> {
        let (channel, rest) = raw.split_once(':')?;
        let channel = Channel::parse(channel)?;
        match (channel, rest) {
            (Channel::Long, SELF) => Some(Form::Own),
            (Channel::Long, PUBLIC) => Some(Form::Public),
            _ => {
                let (rol, yakinlik) = rest.split_once('-')?;
                let cell = Cell::of(Some(rol), Some(yakinlik));
                (cell.rol == rol && cell.yakinlik == yakinlik).then_some(Form::Cell(channel, cell))
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unit {
    pub record_key: String,
    pub ord: i64,
    pub hash: String,
    pub text: String,
    pub before: String,
    pub after: String,
    pub form: Option<Form>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Piece {
    pub text: String,
    pub code: bool,
}

pub fn hash(text: &str) -> String {
    hex::encode(Sha256::digest(text.as_bytes()))
}

fn fence(line: &str) -> bool {
    let t = line.trim_start();
    t.starts_with("```") || t.starts_with("~~~")
}

fn indented(line: &str) -> bool {
    line.starts_with("    ") || line.starts_with('\t')
}

pub fn split(text: &str) -> Vec<Piece> {
    let mut out = Vec::new();
    let mut lines: Vec<&str> = Vec::new();
    let mut open = false;
    let mut fenced = false;
    let mut flush = |lines: &mut Vec<&str>, fenced: &mut bool| {
        let body = lines.iter().map(|l| l.trim_end()).collect::<Vec<_>>().join("\n");
        let body = body.trim_matches('\n');
        let trimmed = body.trim();
        if !trimmed.is_empty() {
            let filled: Vec<&str> = body.lines().filter(|l| !l.trim().is_empty()).collect();
            let code = *fenced || filled.iter().all(|l| indented(l));
            out.push(Piece { text: if code { body.to_string() } else { trimmed.to_string() }, code });
        }
        lines.clear();
        *fenced = false;
    };
    for line in text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)) {
        if fence(line) {
            open = !open;
            fenced = true;
            lines.push(line);
            continue;
        }
        if !open && line.trim().is_empty() {
            flush(&mut lines, &mut fenced);
            continue;
        }
        lines.push(line);
    }
    flush(&mut lines, &mut fenced);
    out
}

fn units_of(record_key: &str, text: &str, keep_code: bool, form: Option<Form>, out: &mut Vec<Unit>) {
    let pieces = split(text);
    for (i, piece) in pieces.iter().enumerate() {
        if piece.code && !keep_code {
            continue;
        }
        let before = i.checked_sub(1).map(|j| pieces[j].text.clone()).unwrap_or_default();
        let after = pieces.get(i + 1).map(|p| p.text.clone()).unwrap_or_default();
        out.push(Unit { record_key: record_key.to_string(), ord: i as i64, hash: hash(&piece.text), text: piece.text.clone(), before, after, form });
    }
}

pub struct People<'a> {
    conn: &'a Connection,
    seen: HashMap<String, Cell>,
}

impl<'a> People<'a> {
    pub fn new(conn: &'a Connection) -> Self {
        People { conn, seen: HashMap::new() }
    }

    pub fn cell(&mut self, person: Option<&str>) -> AppResult<Cell> {
        let Some(person) = person else { return Ok(Cell::DEFAULT) };
        if let Some(found) = self.seen.get(person) {
            return Ok(*found);
        }
        let owner = crate::agent::Viewer::anonymous();
        let found = crate::agent::person::effective_for(self.conn, &owner, Some(person))?.map(|e| Cell::of(e.rol.as_deref(), e.yakinlik.as_deref())).unwrap_or(Cell::DEFAULT);
        self.seen.insert(person.to_string(), found);
        Ok(found)
    }

    pub fn shared(&mut self, people: &[Option<String>]) -> AppResult<Option<Cell>> {
        if people.is_empty() {
            return Ok(Some(Cell::DEFAULT));
        }
        let mut cells = Vec::new();
        for person in people {
            cells.push(self.cell(person.as_deref())?);
        }
        Ok(cells.iter().all(|c| *c == cells[0]).then_some(cells[0]))
    }
}

pub fn recipients(conn: &Connection) -> AppResult<HashMap<String, Vec<String>>> {
    let mut stmt = conn.prepare("SELECT writing_id, person_id FROM writing_recipients ORDER BY writing_id, position")?;
    let mut out: HashMap<String, Vec<String>> = HashMap::new();
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (writing, person) = row?;
        out.entry(writing).or_default().push(person);
    }
    Ok(out)
}

pub struct Typed {
    pub channel: Option<String>,
    pub target: Option<String>,
}

pub fn writing_form(category: &str, typed: &Typed, recipients: &[String], people: &mut People<'_>) -> AppResult<Option<Form>> {
    let to_cell = |channel: Channel, people: &mut People<'_>| -> AppResult<Option<Form>> {
        let given: Vec<Option<String>> = recipients.iter().map(|p| Some(p.clone())).collect();
        Ok(people.shared(&given)?.map(|cell| Form::Cell(channel, cell)))
    };
    match category {
        "not" => Ok(Some(Form::Own)),
        c if PUBLIC_CATEGORIES.contains(&c) => Ok(Some(Form::Public)),
        "mesaj" => to_cell(Channel::Chat, people),
        "mektup" => to_cell(Channel::Long, people),
        _ => match (typed.channel.as_deref().and_then(Channel::parse), typed.target.as_deref()) {
            (_, Some(SELF)) => Ok(Some(Form::Own)),
            (_, Some(PUBLIC)) => Ok(Some(Form::Public)),
            (Some(channel), Some("recipient")) => to_cell(channel, people),
            _ => Ok(None),
        },
    }
}

struct Segment {
    speaker: Option<String>,
    text: String,
}

struct Speaker {
    label: String,
    person: Option<String>,
    own: bool,
}

pub fn experience_units(conn: &Connection, id: &str, people: &mut People<'_>, out: &mut Vec<Unit>) -> AppResult<()> {
    let mut stmt = conn.prepare("SELECT s.speaker, COALESCE(NULLIF(trim(s.label), ''), p.name, s.speaker), s.person_id, s.is_self FROM experience_speakers s LEFT JOIN people p ON p.id = s.person_id WHERE s.experience_id = ?1")?;
    let speakers: HashMap<String, Speaker> = stmt
        .query_map(params![id], |r| Ok((r.get::<_, String>(0)?, Speaker { label: r.get(1)?, person: r.get(2)?, own: r.get::<_, i64>(3)? == 1 })))?
        .collect::<Result<_, _>>()?;
    let others: Vec<Option<String>> = speakers.values().filter(|s| !s.own).map(|s| s.person.clone()).collect();
    let form = people.shared(&others)?.map(|cell| Form::Cell(Channel::Chat, cell));
    let mut stmt = conn.prepare("SELECT speaker, text FROM experience_segments WHERE experience_id = ?1 ORDER BY seq")?;
    let segments: Vec<Segment> = stmt.query_map(params![id], |r| Ok(Segment { speaker: r.get(0)?, text: r.get(1)? }))?.collect::<Result<_, _>>()?;
    let own = |s: &Segment| s.speaker.as_deref().and_then(|k| speakers.get(k)).is_some_and(|x| x.own);
    let line = |s: &Segment| {
        let label = s.speaker.as_deref().and_then(|k| speakers.get(k)).map(|x| x.label.clone()).unwrap_or_else(|| "?".into());
        format!("{label}: {}", s.text.trim())
    };
    let mut groups: Vec<(bool, Vec<&Segment>)> = Vec::new();
    for segment in segments.iter().filter(|s| !s.text.trim().is_empty()) {
        let mine = own(segment);
        match groups.last_mut() {
            Some((last, items)) if *last == mine => items.push(segment),
            _ => groups.push((mine, vec![segment])),
        }
    }
    let record_key = format!("experience:{id}");
    for (i, (mine, items)) in groups.iter().enumerate() {
        if !*mine {
            continue;
        }
        let text = items.iter().map(|s| s.text.trim()).collect::<Vec<_>>().join("\n");
        let context = |j: Option<usize>| j.and_then(|j| groups.get(j)).filter(|(m, _)| !*m).map(|(_, items)| items.iter().map(|s| line(s)).collect::<Vec<_>>().join("\n")).unwrap_or_default();
        out.push(Unit { record_key: record_key.clone(), ord: i as i64, hash: hash(&text), text, before: context(i.checked_sub(1)), after: context(Some(i + 1)), form });
    }
    Ok(())
}

fn body(edited: Option<&str>, raw: Option<&str>) -> String {
    edited.filter(|t| !t.trim().is_empty()).or(raw).unwrap_or("").to_string()
}

pub fn of_record(conn: &Connection, record_key: &str, people: &mut People<'_>) -> AppResult<Vec<Unit>> {
    let mut out = Vec::new();
    let Some((kind, id)) = record_key.split_once(':') else { return Ok(out) };
    match kind {
        "answer" => {
            if let Some(row) = crate::db::get_answer(conn, id)? {
                units_of(record_key, &body(row.edited_text.as_deref(), row.raw_text.as_deref()), true, Some(Form::Own), &mut out);
            }
        }
        "memory" => {
            if let Some(row) = crate::memory::get_entry(conn, crate::memory::Book::Memories, id)? {
                units_of(record_key, &body(row.edited_text.as_deref(), row.raw_text.as_deref()), true, Some(Form::Own), &mut out);
            }
        }
        "writing" => {
            if let Some(row) = crate::writing::get(conn, id)? {
                let given = recipients_of(conn, id)?;
                writing_units(&row, &given, people, &mut out)?;
            }
        }
        "experience" => experience_units(conn, id, people, &mut out)?,
        _ => {}
    }
    Ok(out)
}

pub fn recipients_of(conn: &Connection, writing: &str) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT person_id FROM writing_recipients WHERE writing_id = ?1 ORDER BY position")?;
    let rows = stmt.query_map(params![writing], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn writing_units(row: &crate::writing::WritingRow, given: &[String], people: &mut People<'_>, out: &mut Vec<Unit>) -> AppResult<()> {
    let typed = Typed { channel: row.style_channel.clone(), target: row.style_target.clone() };
    let public = PUBLIC_CATEGORIES.contains(&row.category.as_str());
    if public && row.source_kind.as_deref() == Some("code") {
        return Ok(());
    }
    let form = writing_form(&row.category, &typed, given, people)?;
    units_of(&format!("writing:{}", row.id), &row.body, !public, form, out);
    Ok(())
}

pub fn collect(conn: &Connection) -> AppResult<Vec<Unit>> {
    let mut out = Vec::new();
    let mut people = People::new(conn);
    for row in crate::db::list_answers(conn)? {
        units_of(&format!("answer:{}", row.question_id), &body(row.edited_text.as_deref(), row.raw_text.as_deref()), true, Some(Form::Own), &mut out);
    }
    for row in crate::memory::list_entries(conn, crate::memory::Book::Memories)? {
        units_of(&format!("memory:{}", row.id), &body(row.edited_text.as_deref(), row.raw_text.as_deref()), true, Some(Form::Own), &mut out);
    }
    let given = recipients(conn)?;
    for row in crate::writing::list(conn)? {
        writing_units(&row, given.get(&row.id).map(Vec::as_slice).unwrap_or(&[]), &mut people, &mut out)?;
    }
    let mut stmt = conn.prepare("SELECT id FROM experiences WHERE status = 'ready' ORDER BY occurred_on, id")?;
    let ids: Vec<String> = stmt.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    for id in ids {
        experience_units(conn, &id, &mut people, &mut out)?;
    }
    Ok(out)
}
