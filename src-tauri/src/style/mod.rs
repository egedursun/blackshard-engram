pub mod block;
pub mod label;
pub mod sample;
pub mod schema;
pub mod store;
pub mod units;

use std::sync::Arc;

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::agent::{Caller, Viewer};
use crate::error::AppResult;
use crate::user_data::UserData;
use units::{Cell, Channel, Form};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormCount {
    pub paragraphs: usize,
    pub sends: bool,
    pub units: usize,
    pub needed: usize,
    pub sampled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CellView {
    pub rol: &'static str,
    pub yakinlik: &'static str,
    pub chat: FormCount,
    pub long: FormCount,
    pub people: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub cells: Vec<CellView>,
    #[serde(rename = "self")]
    pub own: FormCount,
    pub public: FormCount,
}

fn count(counts: &std::collections::HashMap<String, usize>, shares: &std::collections::BTreeMap<String, sample::Share>, form: Form) -> FormCount {
    let key = form.key();
    let paragraphs = counts.get(&key).copied().unwrap_or(0);
    let share = shares.get(&key).copied().unwrap_or_default();
    FormCount { paragraphs, sends: paragraphs as i64 >= block::HABIT, units: share.units, needed: share.needed, sampled: share.sampled }
}

pub fn overview(conn: &Connection, now: i64) -> AppResult<Overview> {
    store::ensure(conn, now)?;
    let counts = store::counts(conn)?;
    let shares = sample::shares(conn)?;
    let mut people = units::People::new(conn);
    let mut stmt = conn.prepare("SELECT id FROM people ORDER BY id")?;
    let ids: Vec<String> = stmt.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    let mut per_cell: std::collections::HashMap<Cell, usize> = std::collections::HashMap::new();
    for id in ids {
        *per_cell.entry(people.cell(Some(&id))?).or_insert(0) += 1;
    }
    let cells = Cell::all()
        .map(|cell| CellView { rol: cell.rol, yakinlik: cell.yakinlik, chat: count(&counts, &shares, Form::Cell(Channel::Chat, cell)), long: count(&counts, &shares, Form::Cell(Channel::Long, cell)), people: per_cell.get(&cell).copied().unwrap_or(0) })
        .collect();
    Ok(Overview { cells, own: count(&counts, &shares, Form::Own), public: count(&counts, &shares, Form::Public) })
}

pub fn cell_of(conn: &Connection, caller: &Caller) -> AppResult<Cell> {
    Ok(crate::agent::person::effective(conn, caller)?.map(|e| Cell::of(e.rol.as_deref(), e.yakinlik.as_deref())).unwrap_or(Cell::DEFAULT))
}

pub fn form_for(cell: Cell, writing: Option<Option<&str>>) -> Form {
    match writing {
        None => Form::Cell(Channel::Chat, cell),
        Some(Some("not")) => Form::Own,
        Some(Some(category)) if units::PUBLIC_CATEGORIES.contains(&category) => Form::Public,
        Some(_) => Form::Cell(Channel::Long, cell),
    }
}

pub fn focus(conn: &Connection, session: &str, before: i64) -> AppResult<Option<Option<String>>> {
    let raw: Option<String> = conn
        .query_row("SELECT content FROM chat_messages WHERE session_id = ?1 AND role = 'user' AND seq < ?2 ORDER BY seq DESC LIMIT 1", params![session, before], |r| r.get(0))
        .optional()?;
    let Some(id) = raw.and_then(|c| serde_json::from_str::<serde_json::Value>(&c).ok()).and_then(|v| v.pointer("/artifact/id").and_then(serde_json::Value::as_str).map(str::to_string)) else { return Ok(None) };
    let category: Option<String> = conn.query_row("SELECT category FROM post_writings WHERE artifact_id = ?1", params![id], |r| r.get(0)).optional()?.flatten();
    Ok(Some(category))
}

pub fn turn_form(conn: &Connection, caller: &Caller, writing: Option<Option<&str>>) -> AppResult<Form> {
    Ok(form_for(cell_of(conn, caller)?, writing))
}

pub async fn reminder(search: &crate::search::Service, data: &Arc<UserData>, viewer: &Viewer, form: Form) -> String {
    let lang = crate::i18n::current();
    let prepared = data.conn().and_then(|conn| {
        store::ensure(&conn, crate::commands::now_ms())?;
        let mut rng = rand::rng();
        let Some(lines) = block::lines(&conn, form, lang, &mut rng)? else { return Ok(None) };
        let candidates = block::candidates(&conn, form, &mut rng)?;
        Ok(Some((lines, candidates)))
    });
    let Ok(Some((lines, candidates))) = prepared else { return String::new() };
    let sight = block::Sight::of(search, &data.profile_id, viewer).await;
    let example = sight.pick(data, candidates).await;
    block::render(lang, &lines, example.as_deref())
}

pub async fn for_caller(search: &crate::search::Service, data: &Arc<UserData>, caller: &Caller, writing: Option<Option<&str>>) -> String {
    let resolved = data.conn().and_then(|conn| Ok((caller.viewer(&conn)?, turn_form(&conn, caller, writing)?)));
    let Ok((viewer, form)) = resolved else { return String::new() };
    reminder(search, data, &viewer, form).await
}

#[cfg(test)]
mod tests;
