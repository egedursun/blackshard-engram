use std::collections::{HashMap, HashSet};

use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::{Kind, Record, Viewer};
use crate::db::{self, AiTable, IndexState};
use crate::error::AppResult;
use crate::i18n::Lang;
use crate::search::indexer::Client;
use crate::search::schema;
use crate::user_data::UserData;
use crate::vision::{self, EMBED_DIM};

pub const VERSION: u32 = 1;
const INDEX_SETTING: &str = "search.agent_image_index";

pub fn alias(profile_id: &str) -> String {
    format!("bs-agentimg-{profile_id}")
}

pub fn index(profile_id: &str, lang: Lang) -> String {
    format!("bs-agentimg-{profile_id}-v{VERSION}-{}", lang.code())
}

fn prefix(profile_id: &str) -> String {
    format!("bs-agentimg-{profile_id}-v")
}

fn body(lang: Lang, alias_name: Option<&str>) -> Value {
    let mut body = json!({
        "settings": {
            "index": { "number_of_shards": 1, "number_of_replicas": 0, "knn": true, "max_ngram_diff": 16 },
            "analysis": schema::analysis(lang)
        },
        "mappings": {
            "dynamic": "strict",
            "_meta": { "schema_version": VERSION, "language": lang.code(), "purpose": "Images people sent the digital clone in its conversations." },
            "properties": {
                "image_id": { "type": "keyword" },
                "name": schema::language_text(),
                "ai_caption": { "type": "text", "analyzer": "english", "fields": { "exact": { "type": "text", "analyzer": "standard" } } },
                "speaker": { "type": "keyword" },
                "speaker_name": { "type": "keyword", "index": false },
                "session_id": { "type": "keyword" },
                "when": { "type": "date", "format": "epoch_millis" },
                "embedding": {
                    "type": "knn_vector",
                    "dimension": EMBED_DIM,
                    "method": { "name": "hnsw", "engine": "lucene", "space_type": "cosinesimil", "parameters": { "m": 16, "ef_construction": 128 } }
                }
            }
        }
    });
    if let Some(a) = alias_name {
        body["aliases"] = json!({ a: {} });
    }
    body
}

fn image_doc(record: &Record, ai: Option<&db::PhotoAi>, lang: Lang) -> (Value, String) {
    let mut doc = serde_json::Map::new();
    doc.insert("image_id".into(), json!(record.id));
    if let Some(name) = record.title.as_deref() {
        doc.insert("name".into(), json!(name));
    }
    if let Some(speaker) = record.speaker.as_deref() {
        doc.insert("speaker".into(), json!(super::speaker_key(speaker)));
        doc.insert("speaker_name".into(), json!(speaker));
    }
    if let Some(session) = record.session_id.as_deref() {
        doc.insert("session_id".into(), json!(session));
    }
    doc.insert("when".into(), json!(record.when()));
    let mut hasher = Sha256::new();
    hasher.update(VERSION.to_le_bytes());
    hasher.update(lang.code().as_bytes());
    if let Some(ai) = ai {
        if ai.caption_model.as_deref() == Some(vision::CAPTION_MODEL) {
            if let Some(c) = ai.ai_caption.as_deref() {
                doc.insert("ai_caption".into(), json!(c));
            }
        }
        if ai.embed_model.as_deref() == Some(vision::EMBED_MODEL) {
            if let Some(v) = ai.embedding.as_deref().and_then(vision::from_blob) {
                hasher.update(ai.embedding.as_deref().unwrap_or_default());
                doc.insert("embedding".into(), json!(v));
            }
        }
    }
    let mut without_vec = doc.clone();
    without_vec.remove("embedding");
    hasher.update(serde_json::to_vec(&without_vec).unwrap_or_default());
    (Value::Object(doc), hex::encode(hasher.finalize()))
}

async fn ensure_index(client: &Client, data: &UserData, lang: Lang) -> AppResult<String> {
    let profile = &data.profile_id;
    let target = index(profile, lang);
    let alias_name = alias(profile);
    let existing: HashMap<String, String> = client.indices(&format!("{}*", prefix(profile))).await?.into_iter().collect();
    let remembered = db::get_setting(&*data.conn()?, INDEX_SETTING)?;
    if let Some(status) = existing.get(&target) {
        if remembered.as_deref() == Some(target.as_str()) {
            if status == "close" {
                client.open_index(&target).await?;
            }
            return Ok(target);
        }
        client.delete_index(&target).await?;
    }
    let free = client.alias_targets(&alias_name).await?.into_iter().all(|t| t == target);
    client.create_raw(&target, body(lang, free.then_some(alias_name.as_str()))).await?;
    let conn = data.conn()?;
    db::clear_index_state(&conn, IndexState::Agent, true)?;
    db::set_setting(&conn, INDEX_SETTING, &target)?;
    Ok(target)
}

pub async fn sync(client: &Client, data: &UserData) -> AppResult<()> {
    let lang = crate::i18n::current();
    let target = ensure_index(client, data, lang).await?;
    let (records, ai, state) = {
        let conn = data.conn()?;
        (super::all(&conn, &[Kind::Image])?, db::load_photo_ai(&conn, AiTable::Agent)?, db::load_index_state(&conn, IndexState::Agent)?)
    };
    let live: HashSet<String> = records.iter().map(Record::key).collect();
    let mut lines = String::new();
    let mut pending: Vec<(String, String)> = Vec::new();
    for record in &records {
        let key = record.key();
        let (doc, hash) = image_doc(record, ai.get(&record.id), lang);
        if state.get(&key).map(|s| s.content_hash == hash).unwrap_or(false) {
            continue;
        }
        lines.push_str(&json!({ "index": { "_index": target, "_id": record.id } }).to_string());
        lines.push('\n');
        lines.push_str(&doc.to_string());
        lines.push('\n');
        pending.push((key, hash));
    }
    let removed: Vec<String> = state.keys().filter(|k| k.starts_with("image:") && !live.contains(*k)).cloned().collect();
    for key in &removed {
        lines.push_str(&json!({ "delete": { "_index": target, "_id": &key["image:".len()..] } }).to_string());
        lines.push('\n');
    }
    if !lines.is_empty() {
        let failed = client.bulk_checked(&lines).await?;
        {
            let conn = data.conn()?;
            let now = crate::commands::now_ms();
            for (key, hash) in pending {
                if !failed.contains(&key["image:".len()..]) {
                    db::record_indexed(&conn, IndexState::Agent, &key, &hash, 1, now)?;
                }
            }
            for key in &removed {
                if !failed.contains(&key["image:".len()..]) {
                    db::forget_indexed(&conn, IndexState::Agent, key)?;
                }
            }
        }
        client.refresh(&target).await?;
    }
    let alias_name = alias(&data.profile_id);
    let pointed = client.alias_targets(&alias_name).await?;
    if !pointed.iter().any(|p| p == &target) || pointed.len() > 1 {
        let stale: Vec<String> = pointed.into_iter().filter(|p| p != &target).collect();
        client.swap_alias(&alias_name, &target, &stale).await?;
    }
    for (old, _) in client.indices(&format!("{}*", prefix(&data.profile_id))).await? {
        if old != target {
            client.delete_index(&old).await?;
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
pub struct ImageHit {
    pub image_id: String,
    pub score: f64,
    pub name: Option<String>,
    pub ai_caption: Option<String>,
    pub shown_by: Option<String>,
    pub shown_on: Option<String>,
}

pub struct ImageQuery<'a> {
    pub vector: Option<Vec<f32>>,
    pub text: &'a str,
    pub limit: usize,
    pub skip: usize,
    pub from: Option<i64>,
    pub to: Option<i64>,
}

fn filters(viewer: &Viewer, q: &ImageQuery<'_>) -> Vec<Value> {
    let mut out = vec![match viewer.key() {
        Some(key) => json!({ "bool": { "should": [{ "bool": { "must_not": { "exists": { "field": "speaker" } } } }, { "term": { "speaker": key } }], "minimum_should_match": 1 } }),
        None => json!({ "bool": { "must_not": { "exists": { "field": "speaker" } } } }),
    }];
    if q.from.is_some() || q.to.is_some() {
        let mut range = serde_json::Map::new();
        if let Some(f) = q.from {
            range.insert("gte".into(), json!(f));
        }
        if let Some(t) = q.to {
            range.insert("lte".into(), json!(t));
        }
        out.push(json!({ "range": { "when": range } }));
    }
    out
}

pub async fn search(client: &Client, profile_id: &str, viewer: &Viewer, q: &ImageQuery<'_>) -> AppResult<(Vec<ImageHit>, Value)> {
    let size = q.limit.clamp(1, 24);
    let filter = json!({ "bool": { "filter": filters(viewer, q) } });
    let query = match &q.vector {
        Some(vector) => json!({ "knn": { "embedding": { "vector": vector, "k": q.skip + size + 1, "filter": filter } } }),
        None => json!({ "bool": { "must": [{ "multi_match": { "query": q.text, "fields": ["ai_caption^2", "ai_caption.exact", "name", "name.exact"], "type": "most_fields" } }], "filter": filters(viewer, q) } }),
    };
    let body = json!({ "size": size + 1, "from": q.skip, "query": query, "_source": { "excludes": ["embedding"] } });
    let value = client.search(&alias(profile_id), body).await?;
    let mut hits: Vec<ImageHit> = value
        .pointer("/hits/hits")
        .and_then(Value::as_array)
        .map(|hits| {
            hits.iter()
                .filter_map(|h| {
                    let src = h.get("_source")?;
                    let text = |k: &str| src.get(k).and_then(Value::as_str).map(str::to_string);
                    Some(ImageHit {
                        image_id: text("image_id")?,
                        score: h.get("_score").and_then(Value::as_f64).unwrap_or(0.0),
                        name: text("name"),
                        ai_caption: text("ai_caption"),
                        shown_by: text("speaker_name"),
                        shown_on: src.get("when").and_then(Value::as_i64).map(crate::chat::iso_day),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let more = hits.len() > size;
    hits.truncate(size);
    Ok((hits, if more { json!(q.skip + size) } else { Value::Null }))
}
