use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::store::{self, Item, Scope, Segment};
use crate::db;
use crate::error::AppResult;
use crate::search::indexer::Client;
use crate::search::tags;
use crate::tagging::{self, Tagger};
use crate::user_data::UserData;

pub const VERSION: u32 = 2;
const BULK_BYTES: usize = 4 << 20;

fn stem(scope: Scope) -> &'static str {
    match scope {
        Scope::Engram => "bs-media-",
        Scope::Agent => "bs-agentmedia-",
    }
}

pub fn alias(scope: Scope, profile_id: &str) -> String {
    format!("{}{profile_id}", stem(scope))
}

pub fn index(scope: Scope, profile_id: &str) -> String {
    format!("{}{profile_id}-v{VERSION}", stem(scope))
}

fn prefix(scope: Scope, profile_id: &str) -> String {
    format!("{}{profile_id}-v", stem(scope))
}

fn setting(scope: Scope) -> &'static str {
    match scope {
        Scope::Engram => "search.media_index",
        Scope::Agent => "search.agent_media_index",
    }
}

fn caption_text() -> Value {
    json!({ "type": "text", "analyzer": "english", "fields": { "exact": { "type": "text", "analyzer": "standard" } } })
}

pub fn guide(scope: Scope) -> Value {
    match scope {
        Scope::Engram => json!({
            "purpose": "What can be seen and heard in the person's own videos and recordings, as written by local perception models: one document is one observation window of one file. visual = what a video shows, one caption per 16 seconds of footage; audio = sounds, music, instruments and voices (not the words; the words are in the recording's transcript), one caption per 10 seconds with 2 seconds of overlap. Captions are English and objective; they never contain names. A window is the stretch the model observed, not the exact start and end of an event.",
            "fields": {
                "segment_id": "Id of this observation.",
                "media_id": "32-character id of the video or recording.",
                "record_key": "kind:record_id of the text record the file belongs to (same values as in the text index); empty for a standalone recording. Read it for the story behind the file.",
                "owner_kind": "answer, memory, anecdote, writing, experience or standalone.",
                "modality": "visual or audio.",
                "window_start_ms / window_end_ms": "Observation window inside the file, in milliseconds from its start.",
                "content": "The English caption. Search it with content and content.exact together.",
                "name": "The file's original name.",
                "path": "The file on this computer. Pass it to describe_video, describe_audio, search_video or search_audio to look closer.",
                "event_date / event_end": "Day the file was recorded, if known (YYYY-MM-DD).",
                "model / model_revision": "Model that wrote the caption and its pinned revision.",
                "tags": "Ids of the life-story fields this file is about: from the person's own description of the file and from the record it belongs to, never from the model captions. What each Specter may see is set from these ids."
            },
            "recipes": {
                "search": { "query": { "multi_match": { "query": "<English words>", "fields": ["content^2", "content.exact"], "type": "most_fields" } }, "size": 10 },
                "one_file_in_order": { "query": { "term": { "media_id": "<media_id>" } }, "sort": [{ "modality": "asc" }, { "window_start_ms": "asc" }], "size": 50 },
                "files_of_a_record": { "query": { "term": { "record_key": "<kind:record_id>" } }, "collapse": { "field": "media_id" } }
            }
        }),
        Scope::Agent => json!({ "purpose": "What can be seen and heard in videos and recordings people sent in conversations after the person's memory was put together, written by local perception models. Searched through received_search." }),
    }
}

fn body(scope: Scope, alias_name: Option<&str>) -> Value {
    let properties = match scope {
        Scope::Engram => json!({
            "segment_id": { "type": "keyword" },
            "media_id": { "type": "keyword" },
            "record_key": { "type": "keyword" },
            "owner_kind": { "type": "keyword" },
            "modality": { "type": "keyword" },
            "window_start_ms": { "type": "long" },
            "window_end_ms": { "type": "long" },
            "content": caption_text(),
            "name": { "type": "text", "analyzer": "standard", "fields": { "keyword": { "type": "keyword" } } },
            "path": { "type": "keyword", "index": false },
            "event_date": { "type": "date", "format": "strict_date" },
            "event_end": { "type": "date", "format": "strict_date" },
            "model": { "type": "keyword" },
            "model_revision": { "type": "keyword" }
        }),
        Scope::Agent => json!({
            "segment_id": { "type": "keyword" },
            "record_id": { "type": "keyword" },
            "kind": { "type": "keyword" },
            "modality": { "type": "keyword" },
            "window_start_ms": { "type": "long" },
            "window_end_ms": { "type": "long" },
            "title": { "type": "text", "analyzer": "standard" },
            "content": caption_text(),
            "speaker": { "type": "keyword" },
            "speaker_name": { "type": "keyword", "index": false },
            "path": { "type": "keyword", "index": false },
            "when": { "type": "date", "format": "epoch_millis" },
            "model": { "type": "keyword" },
            "model_revision": { "type": "keyword" }
        }),
    };
    let mut body = json!({
        "settings": { "index": { "number_of_shards": 1, "number_of_replicas": 0 } },
        "mappings": {
            "dynamic": "strict",
            "_meta": { "schema_version": VERSION, "language": super::CAPTION_LANGUAGE, "guide": guide(scope) },
            "properties": properties
        }
    });
    if scope == Scope::Engram {
        body = tags::with_mappings(body);
    }
    if let Some(a) = alias_name {
        body["aliases"] = json!({ a: {} });
    }
    body
}

async fn ensure_index(client: &Client, data: &UserData, scope: Scope) -> AppResult<String> {
    let profile = &data.profile_id;
    let target = index(scope, profile);
    let alias_name = alias(scope, profile);
    let existing: HashMap<String, String> = client.indices(&format!("{}*", prefix(scope, profile))).await?.into_iter().collect();
    let remembered = db::get_setting(&*data.conn()?, setting(scope))?;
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
    client.create_raw(&target, body(scope, free.then_some(alias_name.as_str()))).await?;
    let conn = data.conn()?;
    db::clear_index_state(&conn, scope.index_state(), true)?;
    db::set_setting(&conn, setting(scope), &target)?;
    Ok(target)
}

type Own = (Vec<u16>, Option<Vec<f32>>);

struct Owner {
    record_key: Option<String>,
    owner_kind: String,
    taken_on: Option<String>,
    caption: Option<String>,
}

fn document(scope: Scope, segment: &Segment, item: &Item, owner: Option<&Owner>) -> Value {
    let mut doc = serde_json::Map::new();
    doc.insert("segment_id".into(), json!(segment.id));
    doc.insert("modality".into(), json!(segment.modality.as_str()));
    doc.insert("window_start_ms".into(), json!(segment.window_start_ms));
    doc.insert("window_end_ms".into(), json!(segment.window_end_ms));
    doc.insert("content".into(), json!(segment.caption));
    doc.insert("path".into(), json!(item.path.to_string_lossy()));
    doc.insert("model".into(), json!(segment.model));
    doc.insert("model_revision".into(), json!(segment.model_revision));
    match scope {
        Scope::Engram => {
            doc.insert("media_id".into(), json!(segment.parent_id));
            doc.insert("name".into(), json!(item.title));
            if let Some(o) = owner {
                doc.insert("owner_kind".into(), json!(o.owner_kind));
                if let Some(k) = &o.record_key {
                    doc.insert("record_key".into(), json!(k));
                }
                if let Some(day) = &o.taken_on {
                    doc.insert("event_date".into(), json!(day));
                    doc.insert("event_end".into(), json!(day));
                }
            }
        }
        Scope::Agent => {
            doc.insert("record_id".into(), json!(segment.parent_id));
            doc.insert("kind".into(), json!(if item.video { "video" } else { "audio" }));
            if !item.title.is_empty() {
                doc.insert("title".into(), json!(item.title));
            }
            if let Some(name) = &item.speaker {
                doc.insert("speaker".into(), json!(crate::agent::speaker_key(name)));
                doc.insert("speaker_name".into(), json!(name));
            }
            doc.insert("when".into(), json!(item.event_ms));
        }
    }
    Value::Object(doc)
}

fn owners(conn: &rusqlite::Connection) -> AppResult<HashMap<String, Owner>> {
    Ok(db::list_media(conn)?
        .into_iter()
        .map(|m| {
            let record_key = (m.owner_kind != "standalone").then(|| format!("{}:{}", m.owner_kind, m.owner_key));
            let caption = m.caption.as_deref().map(str::trim).filter(|c| !c.is_empty()).map(str::to_string);
            (m.id, Owner { record_key, owner_kind: m.owner_kind, taken_on: m.taken_on, caption })
        })
        .collect())
}

fn hash(doc: &Value, caption: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(VERSION.to_le_bytes());
    hasher.update(serde_json::to_vec(doc).unwrap_or_default());
    hasher.update(caption.as_bytes());
    hex::encode(hasher.finalize())
}

pub async fn sync(client: &Client, data: &UserData, scope: Scope) -> AppResult<()> {
    sync_tagged(client, data, scope, None).await
}

pub async fn sync_tagged(client: &Client, data: &UserData, scope: Scope, tagger: Option<&Arc<Tagger>>) -> AppResult<()> {
    let tagger = tagger.filter(|_| scope == Scope::Engram);
    let target = ensure_index(client, data, scope).await?;
    let (segments, items, owners, state) = {
        let conn = data.conn()?;
        let items: HashMap<String, Item> = store::items(data, &conn, scope)?.into_iter().map(|i| (i.id.clone(), i)).collect();
        let mut owners = if scope == Scope::Engram { owners(&conn)? } else { HashMap::new() };
        if !crate::tools::registry::people_enabled_in(&conn) {
            owners.retain(|_, o| o.owner_kind != "anecdote");
        }
        (store::indexed_segments(&conn, scope)?, items, owners, db::load_index_state(&conn, scope.index_state())?)
    };
    let records = match tagger {
        Some(_) => tags::record_tags(client, &tags::record_indices(&data.profile_id)).await?,
        None => HashMap::new(),
    };
    let hidden = if scope == Scope::Engram {
        tags::ensure_fields(client, &target).await?;
        crate::specters::hidden(&*data.conn()?)?
    } else {
        HashSet::new()
    };
    let text_index = crate::search::schema::text_alias(&data.profile_id);
    let mut examples: Option<tagging::Examples> = None;
    let mut own: HashMap<String, Option<Own>> = HashMap::new();
    let mut live = HashSet::new();
    let mut lines = String::new();
    let mut pending: Vec<(String, String)> = Vec::new();
    let mut changed = false;
    for segment in &segments {
        let Some(item) = items.get(&segment.parent_id) else { continue };
        if scope == Scope::Engram && !owners.contains_key(&segment.parent_id) {
            continue;
        }
        let key = format!("segment:{}", segment.id);
        live.insert(key.clone());
        let owner = owners.get(&segment.parent_id);
        let mut doc = document(scope, segment, item, owner);
        if scope == Scope::Engram {
            let concealed = hidden.contains(&format!("media:{}", segment.parent_id)) || owner.and_then(|o| o.record_key.as_deref()).is_some_and(|k| hidden.contains(k));
            if let Some(map) = doc.as_object_mut() {
                tags::mark_hidden(map, concealed);
            }
        }
        let caption = owner.and_then(|o| o.caption.clone()).unwrap_or_default();
        let plain = hash(&doc, &caption);
        let mut digest = tags::mixed(&plain, tagger.map(|t| &**t));
        if state.get(&key).map(|s| s.content_hash == digest).unwrap_or(false) {
            continue;
        }
        if let Some(t) = tagger {
            if !own.contains_key(&segment.parent_id) {
                let found = match owner.and_then(|o| o.caption.clone()) {
                    Some(text) => match tags::embed(t, vec![text]).await {
                        Ok(mut v) => {
                            if examples.is_none() {
                                examples = Some(tags::examples(client, t, &text_index, crate::i18n::current(), HashMap::new(), None).await?);
                            }
                            let vector = v.pop();
                            Some((vector.as_deref().map(|v| examples.as_ref().expect("examples").tags(v)).unwrap_or_default(), vector))
                        }
                        Err(_) => None,
                    },
                    None => Some((Vec::new(), None)),
                };
                own.insert(segment.parent_id.clone(), found);
            }
            match own.get(&segment.parent_id).cloned().flatten() {
                Some((mine, vector)) => {
                    let wanted = tagging::union(mine.into_iter().chain(tags::inherited(owner.and_then(|o| o.record_key.as_deref()), &records)));
                    if let Some(map) = doc.as_object_mut() {
                        tags::put(map, &wanted, vector.as_deref());
                    }
                }
                None => digest = plain,
            }
        }
        lines.push_str(&json!({ "index": { "_index": target, "_id": segment.id } }).to_string());
        lines.push('\n');
        lines.push_str(&doc.to_string());
        lines.push('\n');
        pending.push((key, digest));
        if lines.len() >= BULK_BYTES {
            changed = true;
            flush(client, data, scope, &mut lines, &mut pending, &mut Vec::new()).await?;
        }
    }
    let mut removed: Vec<String> = state.keys().filter(|k| !live.contains(*k)).cloned().collect();
    for key in &removed {
        lines.push_str(&json!({ "delete": { "_index": target, "_id": &key["segment:".len()..] } }).to_string());
        lines.push('\n');
    }
    if !lines.is_empty() {
        changed = true;
        flush(client, data, scope, &mut lines, &mut pending, &mut removed).await?;
    }
    if changed {
        client.refresh(&target).await?;
    }
    if let Some(t) = tagger {
        let job = tags::Retag { index: target.clone(), query: json!({ "match_all": {} }), sort: json!([{ "segment_id": "asc" }]), records: Some(&records) };
        tags::settle(client, data, t, job, "search.tags_settled.media").await?;
    }
    let alias_name = alias(scope, &data.profile_id);
    let pointed = client.alias_targets(&alias_name).await?;
    if !pointed.iter().any(|p| p == &target) || pointed.len() > 1 {
        let stale: Vec<String> = pointed.into_iter().filter(|p| p != &target).collect();
        client.swap_alias(&alias_name, &target, &stale).await?;
    }
    for (old, _) in client.indices(&format!("{}*", prefix(scope, &data.profile_id))).await? {
        if old != target {
            client.delete_index(&old).await?;
        }
    }
    Ok(())
}

async fn flush(client: &Client, data: &UserData, scope: Scope, lines: &mut String, pending: &mut Vec<(String, String)>, removed: &mut Vec<String>) -> AppResult<()> {
    let failed = client.bulk_checked(lines).await?;
    let conn = data.conn()?;
    let now = crate::commands::now_ms();
    for (key, digest) in pending.drain(..) {
        if !failed.contains(&key["segment:".len()..]) {
            db::record_indexed(&conn, scope.index_state(), &key, &digest, 1, now)?;
        }
    }
    for key in removed.drain(..) {
        if !failed.contains(&key["segment:".len()..]) {
            db::forget_indexed(&conn, scope.index_state(), &key)?;
        }
    }
    lines.clear();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn segment(parent: &str) -> Segment {
        Segment { id: "s1".into(), parent_id: parent.into(), modality: store::Modality::Visual, window_start_ms: 0, window_end_ms: 16_000, caption: "a dog runs".into(), language: "en".into(), model: "m".into(), model_revision: "r".into(), indexed: true, created_at: 1 }
    }

    fn item(scope: Scope, video: bool, speaker: Option<&str>) -> Item {
        Item { scope, id: "m1".into(), video, path: PathBuf::from("/media/m1.mp4"), speaker: speaker.map(str::to_string), title: "Beach day".into(), event_ms: 42 }
    }

    #[test]
    fn index_names_are_versioned_per_profile_and_scope() {
        assert_eq!(alias(Scope::Engram, "p"), "bs-media-p");
        assert_eq!(index(Scope::Agent, "p"), format!("bs-agentmedia-p-v{VERSION}"));
        assert!(index(Scope::Engram, "p").starts_with(&prefix(Scope::Engram, "p")));
        assert_ne!(setting(Scope::Engram), setting(Scope::Agent));
    }

    #[test]
    fn the_index_schema_is_strict_and_only_the_new_index_takes_the_alias() {
        let with = body(Scope::Engram, Some("bs-media-p"));
        assert_eq!(with["mappings"]["dynamic"], "strict");
        assert_eq!(with["mappings"]["_meta"]["schema_version"], VERSION);
        assert!(with["aliases"]["bs-media-p"].is_object());
        assert!(with["mappings"]["properties"]["media_id"].is_object());
        let agent = body(Scope::Agent, None);
        assert!(agent.get("aliases").is_none());
        assert!(agent["mappings"]["properties"]["speaker"].is_object());
        assert!(guide(Scope::Engram)["fields"]["content"].is_string() && guide(Scope::Agent)["purpose"].is_string());
    }

    #[test]
    fn documents_carry_the_owner_record_and_day_or_the_speaker() {
        let owner = Owner { record_key: Some("memory:abc".into()), owner_kind: "memory".into(), taken_on: Some("1999-05-01".into()), caption: None };
        let doc = document(Scope::Engram, &segment("m1"), &item(Scope::Engram, true, None), Some(&owner));
        assert_eq!((doc["media_id"].as_str(), doc["record_key"].as_str(), doc["event_date"].as_str(), doc["event_end"].as_str()), (Some("m1"), Some("memory:abc"), Some("1999-05-01"), Some("1999-05-01")));
        assert_eq!(doc["name"], "Beach day");
        let loose = document(Scope::Engram, &segment("m1"), &item(Scope::Engram, true, None), None);
        assert!(loose.get("record_key").is_none() && loose.get("owner_kind").is_none());
        let agent = document(Scope::Agent, &segment("m1"), &item(Scope::Agent, false, Some("Ayşe")), None);
        assert_eq!((agent["kind"].as_str(), agent["speaker_name"].as_str(), agent["when"].as_i64()), (Some("audio"), Some("Ayşe"), Some(42)));
        let untitled = document(Scope::Agent, &segment("m1"), &Item { title: String::new(), ..item(Scope::Agent, true, None) }, None);
        assert!(untitled.get("title").is_none() && untitled.get("speaker").is_none());
        assert_ne!(hash(&doc, ""), hash(&doc, "the owner's own caption"), "a changed caption reindexes the segment");
        assert_eq!(hash(&doc, "x"), hash(&doc, "x"));
    }

    mod integration {
        use super::*;

        fn server() -> Option<Client> {
            let Some(url) = ["BLACKSHARD_TEST_OPENSEARCH_URL", "TEST_OPENSEARCH_URL"].iter().find_map(|name| std::env::var(name).ok().filter(|v| !v.trim().is_empty())) else {
                eprintln!("skipped: no OpenSearch (set TEST_OPENSEARCH_URL to run this test)");
                return None;
            };
            Some(Client::new(url.trim_end_matches('/').to_string(), None).unwrap())
        }

        #[test]
        fn captions_are_indexed_once_updated_when_their_file_changes_and_removed_with_it() {
            let Some(client) = server() else { return };
            let dir = crate::media_harness::TempDir::new("perception-index");
            let id = uuid::Uuid::new_v4().simple().to_string();
            let data = UserData::open(dir.path(), &id, crate::vault::Vault::for_tests(&id)).unwrap();
            let media = crate::commands::common::new_id();
            std::fs::write(data.media_dir.join("clip.mp4"), b"x").unwrap();
            {
                let conn = data.conn().unwrap();
                db::insert_media(&conn, &db::MediaFile { id: &media, kind: "video", file_name: "clip.mp4", original_name: "clip.mp4", mime: "video/mp4", byte_size: 1, caption: Some("Our dog"), taken_on: Some("2010-06-01") }, "standalone", "", 100, 1).unwrap();
                let captions = [crate::perception::Caption { window_start_ms: 0, window_end_ms: 16_000, caption: "a dog runs on a beach".into() }, crate::perception::Caption { window_start_ms: 16_000, window_end_ms: 20_000, caption: "waves".into() }];
                store::save_segments(&conn, Scope::Engram, &media, store::Modality::Visual, &captions, true, 1).unwrap();
            }
            let count = |client: &Client| {
                let found = crate::media_harness::block_on(client.search(&alias(Scope::Engram, &id), json!({ "query": { "match_all": {} }, "size": 0, "track_total_hits": true }))).unwrap();
                found["hits"]["total"]["value"].as_u64().unwrap()
            };
            crate::media_harness::block_on(sync(&client, &data, Scope::Engram)).unwrap();
            assert_eq!(count(&client), 2);
            crate::media_harness::block_on(sync(&client, &data, Scope::Engram)).unwrap();
            assert_eq!(count(&client), 2, "a second pass changes nothing");
            db::delete_media(&data.conn().unwrap(), &media).unwrap();
            crate::media_harness::block_on(sync(&client, &data, Scope::Engram)).unwrap();
            assert_eq!(count(&client), 0, "captions of a deleted file leave the index");
            crate::media_harness::block_on(sync(&client, &data, Scope::Agent)).unwrap();
            for scope in [Scope::Engram, Scope::Agent] {
                let _ = crate::media_harness::block_on(client.delete_index(&index(scope, &id)));
            }
        }
    }
}
