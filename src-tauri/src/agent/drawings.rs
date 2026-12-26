use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::{clean_speaker, speaker_key, Viewer};
use crate::db::{self, AiTable, IndexState};
use crate::error::AppResult;
use crate::i18n::Lang;
use crate::search::indexer::Client;
use crate::search::schema;
use crate::user_data::UserData;
use crate::vision::{self, EMBED_DIM};

pub const CHANGED_EVENT: &str = "drawing://changed";
pub const VERSION: u32 = 1;
const INDEX_SETTING: &str = "search.drawing_index";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Drawing {
    pub id: String,
    pub session_id: Option<String>,
    pub speaker: Option<String>,
    pub source: String,
    pub reason: String,
    pub title: String,
    pub prompt: String,
    pub depicts: Option<String>,
    pub seed: i64,
    pub model: String,
    pub revision: String,
    pub width: i64,
    pub height: i64,
    pub steps: i64,
    #[serde(skip)]
    pub file_name: String,
    pub byte_size: i64,
    pub message_id: Option<String>,
    pub created_at: i64,
}

const COLUMNS: &str = "id, session_id, speaker, source, reason, title, prompt, depicts, seed, model, revision, width, height, steps, file_name, byte_size, message_id, created_at";

fn map(r: &rusqlite::Row<'_>) -> rusqlite::Result<Drawing> {
    Ok(Drawing {
        id: r.get(0)?,
        session_id: r.get(1)?,
        speaker: r.get(2)?,
        source: r.get(3)?,
        reason: r.get(4)?,
        title: r.get(5)?,
        prompt: r.get(6)?,
        depicts: r.get(7)?,
        seed: r.get(8)?,
        model: r.get(9)?,
        revision: r.get(10)?,
        width: r.get(11)?,
        height: r.get(12)?,
        steps: r.get(13)?,
        file_name: r.get(14)?,
        byte_size: r.get(15)?,
        message_id: r.get(16)?,
        created_at: r.get(17)?,
    })
}

pub fn dir(data: &UserData) -> PathBuf {
    crate::chat::chat_dir(data).join("drawings")
}

pub fn file_path(data: &UserData, drawing: &Drawing) -> PathBuf {
    super::stored_file(&dir(data), &drawing.file_name)
}

pub fn sees(viewer: &Viewer, drawing: &Drawing) -> bool {
    viewer.sees_speaker(drawing.speaker.as_deref())
}

pub struct NewDrawing<'a> {
    pub id: &'a str,
    pub session: Option<&'a str>,
    pub speaker: Option<&'a str>,
    pub source: &'a str,
    pub reason: &'a str,
    pub title: &'a str,
    pub prompt: &'a str,
    pub depicts: Option<&'a str>,
    pub seed: i64,
    pub model: &'a str,
    pub revision: &'a str,
    pub width: i64,
    pub height: i64,
    pub steps: i64,
    pub file_name: &'a str,
    pub byte_size: i64,
    pub message_id: Option<&'a str>,
}

pub fn insert(conn: &Connection, new: &NewDrawing<'_>, now: i64) -> AppResult<Drawing> {
    let speaker = new.speaker.and_then(clean_speaker);
    let key = speaker.as_deref().map(speaker_key);
    let session = match new.session {
        Some(s) if crate::chat::store::get_session(conn, s)?.is_some() => Some(s.to_string()),
        _ => None,
    };
    let title: String = new.title.trim().to_string();
    let depicts = new.depicts.map(str::trim).filter(|d| !d.is_empty()).map(str::to_string);
    conn.execute(
        "INSERT INTO drawings (id, session_id, speaker, speaker_key, source, reason, title, prompt, depicts, seed, model, revision, width, height, steps, file_name, byte_size, message_id, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
        params![new.id, session, speaker, key, new.source, new.reason, title, new.prompt, depicts, new.seed, new.model, new.revision, new.width, new.height, new.steps, new.file_name, new.byte_size, new.message_id, now],
    )?;
    get_any(conn, new.id)?.ok_or_else(|| crate::error::AppError::Internal(crate::t!("core.agent.not_saved")))
}

pub fn get_any(conn: &Connection, id: &str) -> AppResult<Option<Drawing>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM drawings WHERE id = ?1"), params![id], map).optional()?)
}

pub fn get(conn: &Connection, viewer: &Viewer, id: &str) -> AppResult<Option<Drawing>> {
    Ok(get_any(conn, &id.trim().to_ascii_lowercase())?.filter(|d| sees(viewer, d)))
}

pub fn all(conn: &Connection) -> AppResult<Vec<Drawing>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM drawings ORDER BY created_at DESC, id"))?;
    let rows = stmt.query_map([], map)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn visible(conn: &Connection, viewer: &Viewer) -> AppResult<Vec<Drawing>> {
    Ok(all(conn)?.into_iter().filter(|d| sees(viewer, d)).collect())
}

pub fn unattached(conn: &Connection, session: &str, since: i64) -> AppResult<Vec<Drawing>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM drawings WHERE session_id = ?1 AND message_id IS NULL AND created_at >= ?2 ORDER BY created_at"))?;
    let rows = stmt.query_map(params![session, since], map)?.collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn attach(conn: &Connection, ids: &[String], message: &str) -> AppResult<()> {
    for id in ids {
        conn.execute("UPDATE drawings SET message_id = ?2 WHERE id = ?1", params![id, message])?;
    }
    Ok(())
}

pub fn rollback_messages(data: &UserData, conn: &Connection, messages: &[String]) -> AppResult<Vec<Drawing>> {
    let mut removed = Vec::new();
    for message in messages {
        let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM drawings WHERE message_id = ?1"))?;
        let found = stmt.query_map(params![message], map)?.collect::<Result<Vec<_>, _>>()?;
        for drawing in found {
            if let Some(gone) = remove(data, conn, &drawing.id)? {
                removed.push(gone);
            }
        }
    }
    Ok(removed)
}

pub fn count(conn: &Connection) -> AppResult<i64> {
    Ok(conn.query_row("SELECT COUNT(*) FROM drawings", [], |r| r.get(0))?)
}

pub fn claim(conn: &Connection, ids: &[String], speaker: &str) -> AppResult<usize> {
    let Some(name) = clean_speaker(speaker) else { return Ok(0) };
    let key = speaker_key(&name);
    let mut changed = 0;
    for id in ids {
        changed += conn.execute("UPDATE drawings SET speaker = ?2, speaker_key = ?3 WHERE id = ?1 AND speaker IS NULL", params![id, name, key])?;
    }
    Ok(changed)
}

pub fn retag(conn: &Connection, session: &str, speaker: Option<&str>) -> AppResult<()> {
    let key = speaker.map(speaker_key);
    conn.execute("UPDATE drawings SET speaker = ?2, speaker_key = ?3 WHERE session_id = ?1", params![session, speaker, key])?;
    Ok(())
}

pub fn remove(data: &UserData, conn: &Connection, id: &str) -> AppResult<Option<Drawing>> {
    let Some(drawing) = get_any(conn, id)? else { return Ok(None) };
    conn.execute("DELETE FROM drawings WHERE id = ?1", params![drawing.id])?;
    let _ = std::fs::remove_file(file_path(data, &drawing));
    Ok(Some(drawing))
}

pub fn remove_all(data: &UserData, conn: &Connection) -> AppResult<usize> {
    let removed = conn.execute("DELETE FROM drawings", [])?;
    let _ = std::fs::remove_dir_all(dir(data));
    Ok(removed)
}

pub fn sweep_orphan_files(data: &UserData, conn: &Connection) -> AppResult<()> {
    let Ok(entries) = std::fs::read_dir(dir(data)) else { return Ok(()) };
    let known: HashSet<String> = all(conn)?.into_iter().map(|d| d.file_name).collect();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if entry.path().is_file() && !known.contains(&name) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    Ok(())
}

pub fn image_files(data: &UserData, conn: &Connection) -> AppResult<Vec<(String, PathBuf)>> {
    Ok(all(conn)?.into_iter().map(|d| (d.id.clone(), file_path(data, &d))).collect())
}

pub fn alias(profile_id: &str) -> String {
    format!("bs-drawings-{profile_id}")
}

pub fn index(profile_id: &str, lang: Lang) -> String {
    format!("bs-drawings-{profile_id}-v{VERSION}-{}", lang.code())
}

fn prefix(profile_id: &str) -> String {
    format!("bs-drawings-{profile_id}-v")
}

fn body(lang: Lang, alias_name: Option<&str>) -> Value {
    let mut body = json!({
        "settings": {
            "index": { "number_of_shards": 1, "number_of_replicas": 0, "knn": true, "max_ngram_diff": 16 },
            "analysis": schema::analysis(lang)
        },
        "mappings": {
            "dynamic": "strict",
            "_meta": { "schema_version": VERSION, "language": lang.code(), "purpose": "Drawings made by hand in conversations after the person's memory was put together. Never photographs of real events." },
            "properties": {
                "drawing_id": { "type": "keyword" },
                "title": schema::language_text(),
                "depicts": schema::language_text(),
                "prompt": { "type": "text", "analyzer": "english", "fields": { "exact": { "type": "text", "analyzer": "standard" } } },
                "reason": { "type": "keyword" },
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

fn key_of(id: &str) -> String {
    format!("drawing:{id}")
}

fn drawing_doc(drawing: &Drawing, ai: Option<&db::PhotoAi>, lang: Lang) -> (Value, String) {
    let mut doc = serde_json::Map::new();
    doc.insert("drawing_id".into(), json!(drawing.id));
    doc.insert("title".into(), json!(drawing.title));
    doc.insert("prompt".into(), json!(drawing.prompt));
    doc.insert("reason".into(), json!(drawing.reason));
    if let Some(depicts) = drawing.depicts.as_deref() {
        doc.insert("depicts".into(), json!(depicts));
    }
    if let Some(speaker) = drawing.speaker.as_deref() {
        doc.insert("speaker".into(), json!(speaker_key(speaker)));
        doc.insert("speaker_name".into(), json!(speaker));
    }
    if let Some(session) = drawing.session_id.as_deref() {
        doc.insert("session_id".into(), json!(session));
    }
    doc.insert("when".into(), json!(drawing.created_at));
    let mut hasher = Sha256::new();
    hasher.update(VERSION.to_le_bytes());
    hasher.update(lang.code().as_bytes());
    if let Some(ai) = ai.filter(|ai| ai.embed_model.as_deref() == Some(vision::EMBED_MODEL)) {
        if let Some(v) = ai.embedding.as_deref().and_then(vision::from_blob) {
            hasher.update(ai.embedding.as_deref().unwrap_or_default());
            doc.insert("embedding".into(), json!(v));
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
    db::clear_index_state(&conn, IndexState::Drawings, true)?;
    db::set_setting(&conn, INDEX_SETTING, &target)?;
    Ok(target)
}

pub async fn sync(client: &Client, data: &UserData) -> AppResult<()> {
    let lang = crate::i18n::current();
    let target = ensure_index(client, data, lang).await?;
    let (drawings, ai, state) = {
        let conn = data.conn()?;
        (all(&conn)?, db::load_photo_ai(&conn, AiTable::Drawings)?, db::load_index_state(&conn, IndexState::Drawings)?)
    };
    let live: HashSet<String> = drawings.iter().map(|d| key_of(&d.id)).collect();
    let mut lines = String::new();
    let mut pending: Vec<(String, String)> = Vec::new();
    for drawing in &drawings {
        let key = key_of(&drawing.id);
        let (doc, hash) = drawing_doc(drawing, ai.get(&drawing.id), lang);
        if state.get(&key).map(|s| s.content_hash == hash).unwrap_or(false) {
            continue;
        }
        lines.push_str(&json!({ "index": { "_index": target, "_id": drawing.id } }).to_string());
        lines.push('\n');
        lines.push_str(&doc.to_string());
        lines.push('\n');
        pending.push((key, hash));
    }
    let removed: Vec<String> = state.keys().filter(|k| !live.contains(*k)).cloned().collect();
    for key in &removed {
        lines.push_str(&json!({ "delete": { "_index": target, "_id": key.trim_start_matches("drawing:") } }).to_string());
        lines.push('\n');
    }
    if !lines.is_empty() {
        let failed = client.bulk_checked(&lines).await?;
        {
            let conn = data.conn()?;
            let now = crate::commands::now_ms();
            for (key, hash) in pending {
                if !failed.contains(key.trim_start_matches("drawing:")) {
                    db::record_indexed(&conn, IndexState::Drawings, &key, &hash, 1, now)?;
                }
            }
            for key in &removed {
                if !failed.contains(key.trim_start_matches("drawing:")) {
                    db::forget_indexed(&conn, IndexState::Drawings, key)?;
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
pub struct DrawingHit {
    pub drawing_id: String,
    pub score: f64,
    pub title: Option<String>,
    pub depicts: Option<String>,
    pub prompt: Option<String>,
    pub drawn_for: Option<String>,
    pub drawn_on: Option<String>,
    pub reason: Option<String>,
}

pub struct DrawingQuery<'a> {
    pub vector: Option<Vec<f32>>,
    pub text: &'a str,
    pub limit: usize,
    pub skip: usize,
}

fn visibility(viewer: &Viewer) -> Value {
    viewer.index_filter()
}

pub async fn search(client: &Client, profile_id: &str, viewer: &Viewer, q: &DrawingQuery<'_>) -> AppResult<(Vec<DrawingHit>, Value)> {
    let size = q.limit.clamp(1, 24);
    let k = q.skip + size + 1;
    let filter = visibility(viewer);
    let text = json!({ "multi_match": { "query": q.text, "fields": ["title^3", "title.exact^2", "depicts^2", "prompt", "prompt.exact"], "type": "most_fields" } });
    let query = match &q.vector {
        Some(vector) => json!({ "bool": { "should": [{ "knn": { "embedding": { "vector": vector, "k": k, "filter": filter } } }, text], "filter": [filter], "minimum_should_match": 1 } }),
        None => json!({ "bool": { "must": [text], "filter": [filter] } }),
    };
    let body = json!({ "size": size + 1, "from": q.skip, "query": query, "_source": { "excludes": ["embedding"] } });
    let value = client.search(&alias(profile_id), body).await?;
    let mut hits: Vec<DrawingHit> = value
        .pointer("/hits/hits")
        .and_then(Value::as_array)
        .map(|hits| {
            hits.iter()
                .filter_map(|h| {
                    let src = h.get("_source")?;
                    let text = |k: &str| src.get(k).and_then(Value::as_str).map(str::to_string);
                    Some(DrawingHit {
                        drawing_id: text("drawing_id")?,
                        score: h.get("_score").and_then(Value::as_f64).unwrap_or(0.0),
                        title: text("title"),
                        depicts: text("depicts"),
                        prompt: text("prompt"),
                        drawn_for: text("speaker_name"),
                        drawn_on: src.get("when").and_then(Value::as_i64).map(crate::chat::iso_day),
                        reason: text("reason"),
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

        #[test]
        fn a_drawing_for_one_person_stays_hidden_from_others_and_unclaimed_ones_can_be_claimed_once() {
            let data = crate::testing::temp_data("drawings");
            let conn = data.conn().unwrap();
            let add = |id: &str, speaker: Option<&str>| {
                let file_name = format!("{id}.png");
                std::fs::create_dir_all(dir(&data)).unwrap();
                std::fs::write(dir(&data).join(&file_name), b"png").unwrap();
                insert(&conn, &NewDrawing { id, session: None, speaker, source: "api", reason: "request", title: "Çay", prompt: "Charcoal drawing of a tulip-shaped tea glass", depicts: None, seed: 7, model: "m", revision: "r", width: 1280, height: 720, steps: 9, file_name: &file_name, byte_size: 3, message_id: None }, 1).unwrap()
            };
            let (deniz, open) = ("a".repeat(32), "b".repeat(32));
            add(&deniz, Some("Deniz"));
            add(&open, None);
            let ali = Viewer { session: None, speaker: Some("Ali".into()), present: false, replies: true , works: false, own_conversation: false, specters: None };
            assert!(get(&conn, &ali, &deniz).unwrap().is_some(), "what was drawn for Deniz is known in Ali's chat too");
            assert!(get(&conn, &ali, &open).unwrap().is_some());
            assert_eq!(claim(&conn, &[deniz.clone(), open.clone()], "Ali").unwrap(), 1, "only the unowned drawing is claimed");
            assert_eq!(get_any(&conn, &open).unwrap().unwrap().speaker.as_deref(), Some("Ali"));
            let removed = remove(&data, &conn, &open).unwrap().unwrap();
            assert!(!file_path(&data, &removed).exists() && get_any(&conn, &open).unwrap().is_none());
            conn.execute("UPDATE drawings SET message_id = 'm' WHERE id = ?1", params![deniz]).unwrap();
            let rolled = rollback_messages(&data, &conn, &["m".to_string(), "other".to_string()]).unwrap();
            assert!(rolled.len() == 1 && get_any(&conn, &deniz).unwrap().is_none(), "a discarded reply takes its drawings with it");
            drop(conn);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn drawings_are_found_by_their_words_and_only_by_who_may_see_them() {
            let data = crate::testing::TempData::unique("drawings-index");
            let _indices = crate::testing::Indices::of_profile(&data.profile_id);
            let Some(client) = crate::testing::search_client() else { return };
            let (mine, hers) = ("c".repeat(32), "d".repeat(32));
            {
                let conn = data.conn().unwrap();
                let add = |id: &str, speaker: Option<&str>, title: &str, prompt: &str| insert(&conn, &NewDrawing { id, session: None, speaker, source: "chat", reason: "request", title, prompt, depicts: Some("deniz feneri"), seed: 1, model: "m", revision: "r", width: 64, height: 64, steps: 4, file_name: &format!("{id}.png"), byte_size: 3, message_id: None }, 5).unwrap();
                add(&mine, None, "Fener", "a lighthouse on a cliff at dusk");
                add(&hers, Some("Ayşe"), "Ayşe'nin kedisi", "a ginger cat asleep on a windowsill");
            }
            sync(&client, &data).await.unwrap();
            let query = |text| DrawingQuery { vector: None, text, limit: 5, skip: 0 };
            let (found, more) = search(&client, &data.profile_id, &Viewer::default(), &query("lighthouse")).await.unwrap();
            assert_eq!(found.iter().map(|h| h.drawing_id.clone()).collect::<Vec<_>>(), vec![mine.clone()]);
            assert!(more.is_null());
            let ayse = Viewer { speaker: Some("Ayşe".into()), specters: Some(vec!["s".into()]), ..Viewer::default() };
            assert_eq!(search(&client, &data.profile_id, &ayse, &query("cat")).await.unwrap().0.iter().map(|h| h.drawing_id.clone()).collect::<Vec<_>>(), vec![hers.clone()]);
            assert!(search(&client, &data.profile_id, &ayse, &query("lighthouse")).await.unwrap().0.is_empty());
        }
    }
}
