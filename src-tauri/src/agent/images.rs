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
            "_meta": { "schema_version": VERSION, "language": lang.code(), "purpose": "Images people sent in the person's conversations in BlackShard." },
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
    let mut out = vec![viewer.index_filter()];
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

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;

        #[tokio::test(flavor = "multi_thread")]
        async fn images_people_showed_are_found_by_their_caption_and_only_by_who_showed_them() {
            let data = crate::testing::TempData::unique("agent-images");
            let _indices = crate::testing::Indices::of_profile(&data.profile_id);
            let Some(client) = crate::testing::search_client() else { return };
            let (mine, hers) = ("c".repeat(32), "d".repeat(32));
            {
                let conn = data.conn().unwrap();
                for (id, speaker, name, caption) in [(&mine, None, "fener.jpg", "a lighthouse on a cliff"), (&hers, Some("Ayşe"), "kedi.jpg", "a ginger cat on a sofa")] {
                    conn.execute(
                        "INSERT INTO agent_memory (id, kind, speaker, speaker_key, source, title, content, file_name, created_at, updated_at) VALUES (?1, 'image', ?2, ?3, 'chat', ?4, '', ?5, 5, 5)",
                        rusqlite::params![id, speaker, speaker.map(crate::agent::speaker_key), name, format!("{id}.jpg")],
                    )
                    .unwrap();
                    db::save_photo_caption(&conn, AiTable::Agent, id, vision::CAPTION_MODEL, caption, 6).unwrap();
                }
            }
            sync(&client, &data).await.unwrap();
            let query = |text| ImageQuery { vector: None, text, limit: 5, skip: 0, from: None, to: None };
            let (found, more) = search(&client, &data.profile_id, &Viewer::default(), &query("lighthouse")).await.unwrap();
            assert_eq!(found.iter().map(|h| h.image_id.clone()).collect::<Vec<_>>(), vec![mine.clone()]);
            assert!(more.is_null() && found[0].ai_caption.as_deref() == Some("a lighthouse on a cliff"));
            let ayse = Viewer { speaker: Some("Ayşe".into()), specters: Some(vec!["s".into()]), ..Viewer::default() };
            let (theirs, _) = search(&client, &data.profile_id, &ayse, &query("cat")).await.unwrap();
            assert_eq!((theirs.len(), theirs[0].shown_by.as_deref()), (1, Some("Ayşe")));
            assert!(search(&client, &data.profile_id, &ayse, &query("lighthouse")).await.unwrap().0.is_empty());
            let dated = ImageQuery { from: Some(100), to: Some(200), ..query("lighthouse") };
            assert!(search(&client, &data.profile_id, &Viewer::default(), &dated).await.unwrap().0.is_empty(), "a date range outside the showing finds nothing");
            data.conn().unwrap().execute("DELETE FROM agent_memory WHERE id = ?1", rusqlite::params![mine]).unwrap();
            sync(&client, &data).await.unwrap();
            assert!(search(&client, &data.profile_id, &Viewer::default(), &query("lighthouse")).await.unwrap().0.is_empty(), "a removed image leaves the index");
        }
    }
}
