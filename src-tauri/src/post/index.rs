use std::collections::HashSet;

use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

use super::{capture, Entry, Kind};
use crate::db::{self, IndexState};
use crate::error::AppResult;
use crate::search::indexer::Client;
use crate::search::{chunk, schema, tags};
use crate::user_data::UserData;

const BACKFILL_SETTING: &str = "search.kesit_backfill";
const BULK_BYTES: usize = 4 * 1024 * 1024;

pub async fn backfill(client: &Client, data: &UserData, index: &str) -> AppResult<usize> {
    let key = format!("{BACKFILL_SETTING}.{index}");
    if db::get_setting(&*data.conn()?, &key)?.is_some() {
        return Ok(0);
    }
    let count = mark_engram(client, index).await?;
    db::set_setting(&*data.conn()?, &key, "done")?;
    Ok(count)
}

pub async fn mark_engram(client: &Client, index: &str) -> AppResult<usize> {
    let mut changed: Vec<(String, String, Map<String, Value>)> = Vec::new();
    let query = json!({ "bool": { "must_not": [{ "exists": { "field": schema::KESIT } }] } });
    tags::scan(client, index, query, json!(true), json!([{ "record_key": "asc" }, { "chunk_index": "asc" }]), |hit| {
        let mut doc = hit.source;
        let held: Vec<u16> = doc.get(tags::TAGS).and_then(Value::as_array).map(|t| t.iter().filter_map(Value::as_u64).map(|v| v as u16).collect()).unwrap_or_default();
        tags::put(&mut doc, &held, hit.vector.as_deref());
        doc.insert(schema::KESIT.into(), json!(schema::BEFORE));
        changed.push((hit.index, hit.id, doc));
    })
    .await?;
    let count = changed.len();
    let mut lines = String::new();
    for (target, id, doc) in changed {
        lines.push_str(&json!({ "index": { "_index": target, "_id": id } }).to_string());
        lines.push('\n');
        lines.push_str(&Value::Object(doc).to_string());
        lines.push('\n');
        if lines.len() >= BULK_BYTES {
            client.bulk_checked(&lines).await?;
            lines.clear();
        }
    }
    if !lines.is_empty() {
        client.bulk_checked(&lines).await?;
    }
    if count > 0 {
        client.refresh(index).await?;
    }
    Ok(count)
}

struct Item {
    key: String,
    fields: Map<String, Value>,
    content: String,
}

impl Item {
    fn hash(&self) -> String {
        let mut hasher = Sha256::new();
        hasher.update(Value::Object(self.fields.clone()).to_string().as_bytes());
        hasher.update([0u8]);
        hasher.update(self.content.as_bytes());
        hex::encode(hasher.finalize())
    }

    fn documents(&self) -> Vec<(String, Value)> {
        let pieces = chunk::split(&self.content);
        let count = pieces.len();
        pieces
            .into_iter()
            .enumerate()
            .map(|(i, piece)| {
                let mut doc = self.fields.clone();
                doc.insert("record_key".into(), json!(self.key));
                doc.insert("chunk_index".into(), json!(i));
                doc.insert("chunk_count".into(), json!(count));
                doc.insert("content".into(), json!(piece.text));
                if i > 0 {
                    doc.remove("summary");
                }
                (format!("{}#{i}", self.key), Value::Object(doc))
            })
            .collect()
    }
}

fn base(entry: &Entry) -> Map<String, Value> {
    let mut f = Map::new();
    f.insert("kind".into(), json!(entry.kind().as_str()));
    f.insert("record_id".into(), json!(entry.id));
    f.insert(schema::KESIT.into(), json!(schema::AFTER));
    if let Some(key) = &entry.speaker_key {
        f.insert("speaker".into(), json!(key));
    }
    if let Some(speaker) = &entry.speaker {
        f.insert("speaker_name".into(), json!(speaker));
    }
    if let Some(session) = &entry.session_id {
        f.insert("session_id".into(), json!(session));
    }
    f.insert("source".into(), json!(entry.source));
    f.insert("updated_at".into(), json!(entry.updated_at));
    f
}

fn event(f: &mut Map<String, Value>, entry: &Entry) {
    if let (Some(from), Some(to)) = (&entry.date_from, &entry.date_to) {
        f.insert("event_date".into(), json!(from));
        f.insert("event_end".into(), json!(to));
        f.insert("event_precision".into(), json!(crate::memory::precision_of(entry.date_spec.as_deref().unwrap_or(from)).as_str()));
        f.insert("event_year".into(), json!(crate::memory::years_between(from, to)));
    }
}

fn day_of(ms: i64) -> String {
    chrono::DateTime::from_timestamp_millis(ms).map(|d| d.with_timezone(&chrono::Local).format("%Y-%m-%d").to_string()).unwrap_or_else(super::today)
}

fn text_items(data: &UserData) -> AppResult<Vec<Item>> {
    let conn = data.conn()?;
    let mut out = Vec::new();
    for entry in super::all(&conn, Kind::Memory)? {
        let mut f = base(&entry);
        event(&mut f, &entry);
        f.insert("origin".into(), json!(if entry.owner_edited_at.is_some() { "owner_edited" } else { "clone" }));
        out.push(Item { key: entry.key.clone(), fields: f, content: entry.body.clone() });
    }
    for entry in super::all(&conn, Kind::Writing)? {
        let content = match &entry.artifact_id {
            Some(id) => crate::agent::artifacts::content(&conn, id, None).unwrap_or_default(),
            None => entry.body.clone(),
        };
        if content.trim().is_empty() {
            continue;
        }
        let mut f = base(&entry);
        if let Some(title) = &entry.title {
            f.insert("title".into(), json!(title));
        }
        if let Some(category) = &entry.category {
            f.insert("writing_category".into(), json!(category));
        }
        let day = day_of(entry.created_at);
        f.insert("event_date".into(), json!(day));
        f.insert("event_end".into(), json!(day));
        f.insert("event_precision".into(), json!("day"));
        f.insert("event_year".into(), json!(crate::memory::years_between(&day, &day)));
        f.insert("origin".into(), json!(if entry.artifact_id.is_some() { "written" } else { "clone" }));
        out.push(Item { key: entry.key.clone(), fields: f, content });
    }
    for entry in super::all(&conn, Kind::Experience)? {
        let transcript = capture::transcript(&conn, &entry.id)?;
        let content = if transcript.trim().is_empty() { entry.summary.clone().unwrap_or_default() } else { transcript };
        if content.trim().is_empty() {
            continue;
        }
        let mut f = base(&entry);
        if let Some(day) = &entry.occurred_on {
            f.insert("event_date".into(), json!(day));
            f.insert("event_end".into(), json!(day));
            f.insert("event_precision".into(), json!("day"));
            f.insert("event_year".into(), json!(crate::memory::years_between(day, day)));
        }
        if let Some(time) = &entry.start_time {
            f.insert("event_time".into(), json!(time));
        }
        if let Some(title) = &entry.title {
            f.insert("title".into(), json!(title));
        }
        if let Some(summary) = entry.summary.as_deref().filter(|s| !s.trim().is_empty()) {
            f.insert("summary".into(), json!(summary));
        }
        if let Some(speaker) = &entry.speaker {
            f.insert("participants".into(), json!([speaker]));
        }
        f.insert("origin".into(), json!("conversation"));
        out.push(Item { key: entry.key.clone(), fields: f, content });
    }
    Ok(out)
}

fn people_items(data: &UserData) -> AppResult<Vec<Item>> {
    let conn = data.conn()?;
    let mut out = Vec::new();
    for entry in super::all(&conn, Kind::Person)? {
        let mut f = base(&entry);
        if let Some(pid) = &entry.person_id {
            f.insert("person_ref".into(), json!(pid));
        }
        for (key, value) in [("name", &entry.name), ("relation", &entry.relation), ("rol", &entry.rol), ("yakinlik", &entry.yakinlik), ("title", &entry.job_title), ("organization", &entry.organization)] {
            if let Some(v) = value {
                f.insert(key.into(), json!(v));
            }
        }
        let content = [entry.name.clone(), entry.relation.clone(), entry.job_title.clone(), entry.organization.clone(), Some(entry.body.clone())].into_iter().flatten().filter(|s| !s.trim().is_empty()).collect::<Vec<_>>().join("\n");
        out.push(Item { key: entry.key.clone(), fields: f, content });
    }
    for entry in super::all(&conn, Kind::Anecdote)? {
        let mut f = base(&entry);
        event(&mut f, &entry);
        if let Some(teller) = &entry.teller_person_id {
            f.insert("teller_id".into(), json!(teller));
        }
        if let Some(name) = &entry.teller_name {
            f.insert("teller_name".into(), json!(name));
        }
        f.insert("origin".into(), json!("told"));
        out.push(Item { key: entry.key.clone(), fields: f, content: entry.body.clone() });
    }
    Ok(out)
}

async fn write(client: &Client, data: &UserData, index: &str, state: IndexState, items: Vec<Item>) -> AppResult<usize> {
    let known = db::load_index_state(&*data.conn()?, state)?;
    let live: HashSet<String> = items.iter().map(|i| i.key.clone()).collect();
    let mut lines = String::new();
    let mut pending: Vec<(String, String, usize)> = Vec::new();
    let mut removed: Vec<String> = Vec::new();
    let mut written = 0;
    for item in &items {
        let hash = item.hash();
        let previous = known.get(&item.key);
        if previous.is_some_and(|p| p.content_hash == hash) {
            continue;
        }
        let docs = item.documents();
        for (id, doc) in &docs {
            lines.push_str(&json!({ "index": { "_index": index, "_id": id } }).to_string());
            lines.push('\n');
            lines.push_str(&doc.to_string());
            lines.push('\n');
        }
        for i in docs.len()..previous.map(|p| p.chunk_count as usize).unwrap_or(0) {
            lines.push_str(&json!({ "delete": { "_index": index, "_id": format!("{}#{i}", item.key) } }).to_string());
            lines.push('\n');
        }
        pending.push((item.key.clone(), hash, docs.len()));
        written += 1;
    }
    for (key, record) in &known {
        if !live.contains(key) {
            for i in 0..record.chunk_count.max(1) as usize {
                lines.push_str(&json!({ "delete": { "_index": index, "_id": format!("{key}#{i}") } }).to_string());
                lines.push('\n');
            }
            removed.push(key.clone());
        }
    }
    if lines.is_empty() {
        return Ok(0);
    }
    let bad: HashSet<String> = client.bulk_checked(&lines).await?.iter().map(|id| id.split('#').next().unwrap_or(id).to_string()).collect();
    let now = crate::commands::now_ms();
    {
        let conn = data.conn()?;
        for (key, hash, count) in pending {
            if !bad.contains(&key) {
                db::record_indexed(&conn, state, &key, &hash, count.max(1) as i64, now)?;
            }
        }
        for key in removed {
            if !bad.contains(&key) {
                db::forget_indexed(&conn, state, &key)?;
            }
        }
    }
    client.refresh(index).await?;
    Ok(written)
}

pub async fn sync(client: &Client, data: &UserData) -> AppResult<usize> {
    let (text, people) = {
        let conn = data.conn()?;
        (db::get_setting(&conn, crate::search::indexer::INDEX_SETTING)?, db::get_setting(&conn, crate::search::people_index::INDEX_SETTING)?)
    };
    let mut written = 0;
    if let Some(index) = text {
        if !client.indices(&index).await?.is_empty() {
            written += write(client, data, &index, IndexState::PostText, text_items(data)?).await?;
        }
    }
    if let Some(index) = people {
        let on = crate::tools::registry::people_enabled_in(&*data.conn()?);
        if on && !client.indices(&index).await?.is_empty() {
            client.put_mapping(&index, json!({ "properties": crate::search::people_index::extra_fields() })).await?;
            backfill(client, data, &index).await?;
            written += write(client, data, &index, IndexState::PostPeople, people_items(data)?).await?;
        }
    }
    Ok(written)
}

#[cfg(test)]
mod tests;
