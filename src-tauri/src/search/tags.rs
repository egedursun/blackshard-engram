use std::collections::HashMap;
use std::sync::Arc;

use serde_json::{json, Map, Value};

use super::indexer::Client;
use crate::error::{AppError, AppResult};
use crate::i18n::Lang;
use crate::tagging::{self, Examples, Tagger};

pub const TAGS: &str = "tags";
pub const VECTOR: &str = "tag_vector";
pub const HIDDEN: &str = "hidden";

pub async fn ensure_fields(client: &Client, index: &str) -> AppResult<()> {
    client.put_mapping(index, json!({ "properties": { HIDDEN: { "type": "boolean" } } })).await
}

pub fn mark_hidden(doc: &mut Map<String, Value>, hidden: bool) {
    if hidden {
        doc.insert(HIDDEN.into(), json!(true));
    } else {
        doc.remove(HIDDEN);
    }
}
const PAGE: usize = 500;

pub fn with_mappings(mut body: Value) -> Value {
    if let Some(mappings) = body.get_mut("mappings").and_then(Value::as_object_mut) {
        mappings.insert("_source".into(), json!({ "excludes": [VECTOR] }));
        if let Some(properties) = mappings.get_mut("properties").and_then(Value::as_object_mut) {
            properties.insert(TAGS.into(), json!({ "type": "short" }));
            properties.insert(HIDDEN.into(), json!({ "type": "boolean" }));
            properties.insert(VECTOR.into(), json!({ "type": "binary", "store": true }));
        }
    }
    body
}

pub fn put(doc: &mut Map<String, Value>, tags: &[u16], vector: Option<&[f32]>) {
    doc.remove(TAGS);
    doc.remove(VECTOR);
    if !tags.is_empty() {
        doc.insert(TAGS.into(), json!(tags));
    }
    if let Some(v) = vector {
        doc.insert(VECTOR.into(), json!(tagging::to_text(v)));
    }
}

pub fn mixed(hash: &str, tagger: Option<&Tagger>) -> String {
    match tagging::stamp(tagger) {
        "" => hash.to_string(),
        stamp => hex::encode(<sha2::Sha256 as sha2::Digest>::digest(format!("{hash}+{stamp}").as_bytes())),
    }
}

pub async fn embed(tagger: &Arc<Tagger>, texts: Vec<String>) -> AppResult<Vec<Vec<f32>>> {
    if texts.is_empty() {
        return Ok(Vec::new());
    }
    let tagger = Arc::clone(tagger);
    tokio::task::spawn_blocking(move || tagger.embed(&texts)).await.map_err(|e| AppError::Internal(e.to_string()))?
}

pub struct Hit {
    pub id: String,
    pub index: String,
    pub source: Map<String, Value>,
    pub vector: Option<Vec<f32>>,
}

pub async fn scan(client: &Client, index: &str, query: Value, source: Value, sort: Value, mut each: impl FnMut(Hit)) -> AppResult<()> {
    let mut after: Option<Value> = None;
    loop {
        let mut body = json!({ "size": PAGE, "query": query, "_source": source, "stored_fields": [VECTOR], "sort": sort, "track_total_hits": false });
        if let Some(a) = &after {
            body["search_after"] = a.clone();
        }
        let value = client.search_lenient(index, body).await?;
        let hits = value.pointer("/hits/hits").and_then(Value::as_array).cloned().unwrap_or_default();
        for hit in &hits {
            let vector = hit.pointer(&format!("/fields/{VECTOR}/0")).and_then(Value::as_str).and_then(tagging::from_text);
            each(Hit {
                id: hit.get("_id").and_then(Value::as_str).unwrap_or_default().to_string(),
                index: hit.get("_index").and_then(Value::as_str).unwrap_or_default().to_string(),
                source: hit.get("_source").and_then(Value::as_object).cloned().unwrap_or_default(),
                vector,
            });
        }
        if hits.len() < PAGE {
            return Ok(());
        }
        after = hits.last().and_then(|h| h.get("sort")).cloned();
        if after.is_none() {
            return Ok(());
        }
    }
}

pub async fn answer_vectors(client: &Client, text_index: &str) -> AppResult<HashMap<String, Vec<Vec<f32>>>> {
    let mut out: HashMap<String, Vec<Vec<f32>>> = HashMap::new();
    let sort = json!([{ "record_key": "asc" }, { "chunk_index": "asc" }]);
    scan(client, text_index, json!({ "term": { "kind": "answer" } }), json!(["record_id"]), sort, |hit| {
        if let (Some(id), Some(v)) = (hit.source.get("record_id").and_then(Value::as_str), hit.vector) {
            out.entry(id.to_string()).or_default().push(v);
        }
    })
    .await?;
    Ok(out)
}

pub async fn examples(client: &Client, tagger: &Arc<Tagger>, text_index: &str, lang: Lang, fresh: HashMap<String, Vec<Vec<f32>>>, live: Option<&std::collections::HashSet<String>>) -> AppResult<Examples> {
    let mut answers = answer_vectors(client, text_index).await?;
    if let Some(live) = live {
        answers.retain(|id, _| live.contains(id));
    }
    answers.extend(fresh);
    let t = Arc::clone(tagger);
    let questions = tokio::task::spawn_blocking(move || t.questions(lang)).await.map_err(|e| AppError::Internal(e.to_string()))??;
    Ok(Examples::build(&questions, &answers))
}

pub async fn record_tags(client: &Client, indices: &str) -> AppResult<HashMap<String, Vec<u16>>> {
    let mut out: HashMap<String, Vec<u16>> = HashMap::new();
    let mut after: Option<Value> = None;
    loop {
        let mut composite = json!({ "size": 1000, "sources": [{ "record": { "terms": { "field": "record_key" } } }, { "tag": { "terms": { "field": TAGS } } }] });
        if let Some(a) = &after {
            composite["after"] = a.clone();
        }
        let body = json!({ "size": 0, "aggs": { "pairs": { "composite": composite } } });
        let value = client.search_lenient(indices, body).await?;
        let buckets = value.pointer("/aggregations/pairs/buckets").and_then(Value::as_array).cloned().unwrap_or_default();
        for b in &buckets {
            let record = b.pointer("/key/record").and_then(Value::as_str);
            let tag = b.pointer("/key/tag").and_then(Value::as_u64);
            if let (Some(r), Some(t)) = (record, tag) {
                out.entry(r.to_string()).or_default().push(t as u16);
            }
        }
        after = value.pointer("/aggregations/pairs/after_key").cloned();
        if buckets.is_empty() || after.is_none() {
            break;
        }
    }
    for tags in out.values_mut() {
        *tags = tagging::union(tags.drain(..));
    }
    Ok(out)
}

pub fn inherited(record: Option<&str>, records: &HashMap<String, Vec<u16>>) -> Vec<u16> {
    record.and_then(|r| records.get(r)).cloned().unwrap_or_default()
}

pub fn answer_tags(question: &str) -> Vec<u16> {
    crate::engrave::schema::field_of(question).into_iter().collect()
}

pub const GENERATION: &str = "tagging.generation";

pub fn generation(conn: &rusqlite::Connection) -> AppResult<String> {
    Ok(crate::db::get_setting(conn, GENERATION)?.unwrap_or_default())
}

pub fn bump(conn: &rusqlite::Connection) -> AppResult<()> {
    crate::db::set_setting(conn, GENERATION, &crate::chat::store::new_id())
}

pub fn digest(records: &HashMap<String, Vec<u16>>, generation: &str) -> String {
    let mut keys: Vec<&String> = records.keys().collect();
    keys.sort();
    let mut text = format!("{generation}|{}", tagging::STAMP);
    for k in keys {
        text.push_str(&format!("|{k}:{:?}", records[k]));
    }
    hex::encode(<sha2::Sha256 as sha2::Digest>::digest(text.as_bytes()))
}

pub struct Retag<'a> {
    pub index: String,
    pub query: Value,
    pub sort: Value,
    pub records: Option<&'a HashMap<String, Vec<u16>>>,
}

pub async fn retag(client: &Client, job: Retag<'_>, examples: &Examples) -> AppResult<usize> {
    let mut changed: Vec<(String, String, Map<String, Value>)> = Vec::new();
    scan(client, &job.index, job.query, json!(true), job.sort, |hit| {
        if hit.vector.is_none() && job.records.is_none() {
            return;
        }
        let own = hit.vector.as_deref().map(|v| examples.tags(v)).unwrap_or_default();
        let record = hit.source.get("record_key").and_then(Value::as_str);
        let wanted = match job.records {
            Some(records) => tagging::union(own.into_iter().chain(inherited(record, records))),
            None => own,
        };
        let current: Vec<u16> = hit.source.get(TAGS).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_u64).map(|t| t as u16).collect()).unwrap_or_default();
        if current == wanted {
            return;
        }
        let mut doc = hit.source;
        put(&mut doc, &wanted, hit.vector.as_deref());
        changed.push((hit.index, hit.id, doc));
    })
    .await?;
    if changed.is_empty() {
        return Ok(0);
    }
    let mut lines = String::new();
    let mut failed = 0;
    let count = changed.len();
    for (target, id, doc) in changed {
        lines.push_str(&json!({ "index": { "_index": target, "_id": id } }).to_string());
        lines.push('\n');
        lines.push_str(&Value::Object(doc).to_string());
        lines.push('\n');
        if lines.len() >= 4 * 1024 * 1024 {
            failed += client.bulk_checked(&lines).await?.len();
            lines.clear();
        }
    }
    if !lines.is_empty() {
        failed += client.bulk_checked(&lines).await?.len();
    }
    client.refresh(&job.index).await?;
    if failed > 0 {
        return Err(AppError::Model(crate::t!("core.tagging.retag_failed", count = failed)));
    }
    Ok(count)
}

pub fn record_indices(profile: &str) -> String {
    format!("{},{}", super::schema::text_alias(profile), super::people_index::alias(profile))
}

pub async fn settle(client: &Client, data: &crate::user_data::UserData, tagger: &Arc<Tagger>, job: Retag<'_>, setting: &str) -> AppResult<()> {
    let Some(records) = job.records else { return Ok(()) };
    let wanted = digest(records, &generation(&*data.conn()?)?);
    if crate::db::get_setting(&*data.conn()?, setting)?.as_deref() == Some(wanted.as_str()) {
        return Ok(());
    }
    let found = examples(client, tagger, &super::schema::text_alias(&data.profile_id), crate::i18n::current(), HashMap::new(), None).await?;
    retag(client, job, &found).await?;
    crate::db::set_setting(&*data.conn()?, setting, &wanted)
}

pub async fn retag_records(client: &Client, data: &crate::user_data::UserData, tagger: &Arc<Tagger>) -> AppResult<usize> {
    let profile = &data.profile_id;
    let found = examples(client, tagger, &super::schema::text_alias(profile), crate::i18n::current(), HashMap::new(), None).await?;
    let sort = json!([{ "record_key": "asc" }, { "chunk_index": "asc" }]);
    let text = Retag { index: super::schema::text_alias(profile), query: json!({ "bool": { "must_not": [{ "term": { "kind": "answer" } }] } }), sort: sort.clone(), records: None };
    let people = Retag { index: super::people_index::alias(profile), query: json!({ "match_all": {} }), sort, records: None };
    let changed = retag(client, text, &found).await? + retag(client, people, &found).await?;
    bump(&*data.conn()?)?;
    Ok(changed)
}
