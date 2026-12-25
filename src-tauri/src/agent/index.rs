use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::artifacts::Artifact;
use super::{Kind, Record, Viewer};
use crate::db::{self, IndexState};
use crate::error::AppResult;
use crate::i18n::Lang;
use crate::search::indexer::Client;
use crate::search::{chunk, schema};
use crate::user_data::UserData;

pub const VERSION: u32 = 1;
const INDEX_SETTING: &str = "search.agent_index";
const BULK_BYTES: usize = crate::rules::LOCAL.index_bulk_mb as usize * 1024 * 1024;
const TEXT_KINDS: [Kind; 6] = [Kind::Note, Kind::Document, Kind::Audio, Kind::Video, Kind::Package, Kind::File];

pub fn alias(profile_id: &str) -> String {
    format!("bs-agentmem-{profile_id}")
}

pub fn index(profile_id: &str, lang: Lang) -> String {
    format!("bs-agentmem-{profile_id}-v{VERSION}-{}", lang.code())
}

fn prefix(profile_id: &str) -> String {
    format!("bs-agentmem-{profile_id}-v")
}

fn body(lang: Lang, alias_name: Option<&str>) -> Value {
    let mut body = json!({
        "settings": {
            "index": { "number_of_shards": 1, "number_of_replicas": 0, "refresh_interval": "1s", "max_ngram_diff": 16, "highlight": { "max_analyzed_offset": 2000000 } },
            "analysis": schema::analysis(lang)
        },
        "mappings": {
            "dynamic": "strict",
            "_meta": { "schema_version": VERSION, "language": lang.code(), "purpose": "Memory gathered in conversations after the person's memory was put together: summaries of those conversations, memories saved in them and documents people showed in them." },
            "properties": {
                "kind": { "type": "keyword" },
                "record_id": { "type": "keyword" },
                "record_key": { "type": "keyword" },
                "chunk_index": { "type": "integer" },
                "chunk_count": { "type": "integer" },
                "offset": { "type": "integer" },
                "title": schema::language_text(),
                "content": schema::language_text(),
                "speaker": { "type": "keyword" },
                "speaker_name": { "type": "keyword", "index": false },
                "session_id": { "type": "keyword" },
                "source": { "type": "keyword" },
                "when": { "type": "date", "format": "epoch_millis" },
                "updated_at": { "type": "date", "format": "epoch_millis" }
            }
        }
    });
    if let Some(a) = alias_name {
        body["aliases"] = json!({ a: {} });
    }
    body
}

fn record_hash(record: &Record, lang: Lang) -> String {
    let mut hasher = Sha256::new();
    hasher.update(VERSION.to_le_bytes());
    hasher.update(lang.code().as_bytes());
    for part in [record.kind.as_str(), &record.id, record.speaker.as_deref().unwrap_or(""), record.title.as_deref().unwrap_or(""), record.session_id.as_deref().unwrap_or(""), &record.source] {
        hasher.update(part.as_bytes());
        hasher.update([0u8]);
    }
    hasher.update(record.when().to_le_bytes());
    hasher.update(record.byte_size.to_le_bytes());
    hasher.update(record.chars.to_le_bytes());
    if record.kind != Kind::Document {
        hasher.update(record.content.as_bytes());
    }
    hex::encode(hasher.finalize())
}

fn chunk_id(key: &str, index: usize) -> String {
    format!("{key}#{index}")
}

struct Source<'a> {
    key: String,
    kind: &'a str,
    id: &'a str,
    title: Option<&'a str>,
    speaker: Option<&'a str>,
    session: Option<&'a str>,
    source: &'a str,
    when: i64,
    updated_at: i64,
}

fn chunks(src: &Source<'_>, text: &str) -> Vec<(String, Value)> {
    let pieces = chunk::split_indexed(text);
    let count = pieces.len();
    pieces
        .into_iter()
        .enumerate()
        .map(|(i, (offset, piece))| {
            let mut doc = json!({
                "kind": src.kind,
                "record_id": src.id,
                "record_key": src.key,
                "chunk_index": i,
                "chunk_count": count,
                "offset": offset,
                "content": piece.text,
                "source": src.source,
                "when": src.when,
                "updated_at": src.updated_at,
            });
            if let Some(title) = src.title {
                doc["title"] = json!(title);
            }
            if let Some(speaker) = src.speaker {
                doc["speaker"] = json!(super::speaker_key(speaker));
                doc["speaker_name"] = json!(speaker);
            }
            if let Some(session) = src.session {
                doc["session_id"] = json!(session);
            }
            (chunk_id(&src.key, i), doc)
        })
        .collect()
}

fn documents(data: &UserData, record: &Record) -> Vec<(String, Value)> {
    let text = match record.kind {
        Kind::Document => super::document_text(data, record).unwrap_or_default(),
        _ => record.content.clone(),
    };
    let src = Source {
        key: record.key(),
        kind: record.kind.as_str(),
        id: &record.id,
        title: record.title.as_deref(),
        speaker: record.speaker.as_deref(),
        session: record.session_id.as_deref(),
        source: &record.source,
        when: record.when(),
        updated_at: record.updated_at,
    };
    chunks(&src, &text)
}

fn artifact_hash(a: &Artifact, lang: Lang) -> String {
    let mut hasher = Sha256::new();
    hasher.update(VERSION.to_le_bytes());
    hasher.update(lang.code().as_bytes());
    for part in ["artifact", &a.id, &a.title, a.speaker.as_deref().unwrap_or(""), a.session_id.as_deref().unwrap_or(""), &a.source, &a.kind] {
        hasher.update(part.as_bytes());
        hasher.update([0u8]);
    }
    hasher.update(a.version.to_le_bytes());
    hex::encode(hasher.finalize())
}

fn artifact_documents(data: &UserData, a: &Artifact) -> Vec<(String, Value)> {
    let text = data.conn().ok().and_then(|c| super::artifacts::content(&c, &a.id, None).ok()).unwrap_or_default();
    let src = Source {
        key: a.key(),
        kind: Kind::Artifact.as_str(),
        id: &a.id,
        title: Some(&a.title),
        speaker: a.speaker.as_deref(),
        session: a.session_id.as_deref(),
        source: &a.source,
        when: a.updated_at,
        updated_at: a.updated_at,
    };
    chunks(&src, &text)
}

fn contact_hash(c: &crate::collective::work::Contact, lang: Lang) -> String {
    let mut hasher = Sha256::new();
    hasher.update(VERSION.to_le_bytes());
    hasher.update(lang.code().as_bytes());
    for part in ["contact", &c.peer, &c.name, &c.text] {
        hasher.update(part.as_bytes());
        hasher.update([0u8]);
    }
    hasher.update(c.updated_at.to_le_bytes());
    hex::encode(hasher.finalize())
}

fn contact_documents(c: &crate::collective::work::Contact) -> Vec<(String, Value)> {
    let src = Source {
        key: format!("contact:{}", c.peer),
        kind: Kind::Contact.as_str(),
        id: &c.peer,
        title: Some(&c.name),
        speaker: None,
        session: None,
        source: "auto",
        when: c.updated_at,
        updated_at: c.updated_at,
    };
    chunks(&src, &c.text)
}

enum Item {
    Record(Record),
    Artifact(Artifact),
    Contact(crate::collective::work::Contact),
}

impl Item {
    fn key(&self) -> String {
        match self {
            Item::Record(r) => r.key(),
            Item::Artifact(a) => a.key(),
            Item::Contact(c) => format!("contact:{}", c.peer),
        }
    }

    fn hash(&self, lang: Lang) -> String {
        match self {
            Item::Record(r) => record_hash(r, lang),
            Item::Artifact(a) => artifact_hash(a, lang),
            Item::Contact(c) => contact_hash(c, lang),
        }
    }

    fn documents(&self, data: &UserData) -> Vec<(String, Value)> {
        match self {
            Item::Record(r) => documents(data, r),
            Item::Artifact(a) => artifact_documents(data, a),
            Item::Contact(c) => contact_documents(c),
        }
    }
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
    db::clear_index_state(&conn, IndexState::Agent, false)?;
    db::set_setting(&conn, INDEX_SETTING, &target)?;
    Ok(target)
}

async fn settle_alias(client: &Client, data: &UserData, target: &str) -> AppResult<()> {
    let alias_name = alias(&data.profile_id);
    let pointed = client.alias_targets(&alias_name).await?;
    if !pointed.iter().any(|p| p == target) || pointed.len() > 1 {
        let stale: Vec<String> = pointed.into_iter().filter(|p| p != target).collect();
        client.swap_alias(&alias_name, target, &stale).await?;
    }
    for (old, _) in client.indices(&format!("{}*", prefix(&data.profile_id))).await? {
        if old != target {
            client.delete_index(&old).await?;
        }
    }
    Ok(())
}

struct Batch {
    lines: String,
    pending: Vec<(String, String, usize)>,
    removed: Vec<String>,
}

async fn flush(client: &Client, data: &UserData, batch: &mut Batch) -> AppResult<usize> {
    if batch.lines.is_empty() {
        batch.pending.clear();
        batch.removed.clear();
        return Ok(0);
    }
    let bad: HashSet<String> = client.bulk_checked(&batch.lines).await?.iter().map(|id| id.split('#').next().unwrap_or(id).to_string()).collect();
    batch.lines.clear();
    let now = crate::commands::now_ms();
    let conn = data.conn()?;
    let mut failed = 0;
    for (key, hash, count) in batch.pending.drain(..) {
        if bad.contains(&key) {
            failed += 1;
        } else {
            db::record_indexed(&conn, IndexState::Agent, &key, &hash, count as i64, now)?;
        }
    }
    for key in batch.removed.drain(..) {
        if bad.contains(&key) {
            failed += 1;
        } else {
            db::forget_indexed(&conn, IndexState::Agent, &key)?;
        }
    }
    Ok(failed)
}

pub async fn sync(client: &Client, data: &UserData) -> AppResult<usize> {
    let lang = crate::i18n::current();
    let target = ensure_index(client, data, lang).await?;
    let (records, state) = {
        let conn = data.conn()?;
        let mut items: Vec<Item> = super::all(&conn, &TEXT_KINDS)?.into_iter().map(Item::Record).collect();
        items.extend(super::artifacts::list(&conn, None, &super::artifacts::Filter::default())?.0.into_iter().map(Item::Artifact));
        items.extend(crate::collective::work::contacts(&conn)?.into_iter().map(Item::Contact));
        let state: HashMap<String, db::IndexedRecord> = db::load_index_state(&conn, IndexState::Agent)?.into_iter().filter(|(k, _)| !k.starts_with("image:")).collect();
        (items, state)
    };
    let live: HashSet<String> = records.iter().map(Item::key).collect();
    let mut batch = Batch { lines: String::new(), pending: Vec::new(), removed: Vec::new() };
    let mut failed = 0usize;
    let mut changed = false;
    for record in &records {
        let key = record.key();
        let hash = record.hash(lang);
        let previous = state.get(&key);
        if previous.map(|p| p.content_hash == hash).unwrap_or(false) {
            continue;
        }
        let docs = record.documents(data);
        if docs.is_empty() {
            if previous.is_some() {
                changed = true;
                for i in 0..previous.map(|p| p.chunk_count as usize).unwrap_or(0) {
                    batch.lines.push_str(&json!({ "delete": { "_index": target, "_id": chunk_id(&key, i) } }).to_string());
                    batch.lines.push('\n');
                }
                batch.removed.push(key);
            }
            continue;
        }
        changed = true;
        for (id, doc) in &docs {
            batch.lines.push_str(&json!({ "index": { "_index": target, "_id": id } }).to_string());
            batch.lines.push('\n');
            batch.lines.push_str(&doc.to_string());
            batch.lines.push('\n');
        }
        if let Some(old) = previous {
            for i in docs.len()..old.chunk_count as usize {
                batch.lines.push_str(&json!({ "delete": { "_index": target, "_id": chunk_id(&key, i) } }).to_string());
                batch.lines.push('\n');
            }
        }
        batch.pending.push((key, hash, docs.len()));
        if batch.lines.len() >= BULK_BYTES {
            failed += flush(client, data, &mut batch).await?;
        }
    }
    for (key, old) in &state {
        if live.contains(key) {
            continue;
        }
        changed = true;
        for i in 0..old.chunk_count as usize {
            batch.lines.push_str(&json!({ "delete": { "_index": target, "_id": chunk_id(key, i) } }).to_string());
            batch.lines.push('\n');
        }
        batch.removed.push(key.clone());
        if batch.lines.len() >= BULK_BYTES {
            failed += flush(client, data, &mut batch).await?;
        }
    }
    failed += flush(client, data, &mut batch).await?;
    if changed {
        client.refresh(&target).await?;
    }
    if failed == 0 {
        settle_alias(client, data, &target).await?;
    }
    Ok(failed)
}

pub struct Query<'a> {
    pub text: &'a str,
    pub kinds: &'a [Kind],
    pub from: Option<i64>,
    pub to: Option<i64>,
    pub record: Option<&'a str>,
    pub person: Option<&'a str>,
    pub limit: usize,
    pub skip: usize,
    pub per_record: bool,
}

fn filters(viewer: &Viewer, q: &Query<'_>) -> Vec<Value> {
    let mut out = vec![json!({ "terms": { "kind": q.kinds.iter().map(|k| k.as_str()).collect::<Vec<_>>() } })];
    let visible = viewer.index_filter();
    out.push(visible);
    if let Some(person) = q.person {
        out.push(json!({ "term": { "speaker": super::speaker_key(person) } }));
    }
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
    if let Some(id) = q.record {
        out.push(json!({ "term": { "record_id": id } }));
    }
    out
}

#[derive(Debug, Clone)]
pub struct Hit {
    pub id: String,
    pub kind: String,
    pub offset: usize,
    pub chunk_index: usize,
    pub chunk_count: usize,
    pub title: Option<String>,
    pub speaker: Option<String>,
    pub when: Option<i64>,
    pub passages: Vec<String>,
    pub window: Option<(i64, i64)>,
    pub modality: Option<String>,
    pub path: Option<String>,
    pub score: f64,
}

pub async fn search(client: &Client, profile_id: &str, viewer: &Viewer, q: &Query<'_>) -> AppResult<(Vec<Hit>, usize)> {
    let mut body = json!({
        "size": q.limit.clamp(1, 50),
        "from": q.skip,
        "track_total_hits": true,
        "query": {
            "bool": {
                "must": [{ "multi_match": { "query": q.text, "fields": ["title^2", "title.exact^1.5", "content^3", "content.exact^2", "content.prefix"], "type": "most_fields" } }],
                "filter": filters(viewer, q)
            }
        },
        "highlight": {
            "fields": { "content.exact": {}, "content.prefix": {}, "content": { "no_match_size": 220 } },
            "require_field_match": false,
            "fragment_size": 220,
            "number_of_fragments": 2,
            "pre_tags": [""],
            "post_tags": [""]
        },
        "_source": { "excludes": ["content"] }
    });
    if q.per_record {
        body["collapse"] = json!({ "field": "record_id" });
        body["aggs"] = json!({ "records": { "cardinality": { "field": "record_id" } } });
    }
    let media = crate::perception::index::alias(crate::perception::store::Scope::Agent, profile_id);
    let value = client.search_lenient(&format!("{},{media}", alias(profile_id)), body).await?;
    let total = if q.per_record {
        value.pointer("/aggregations/records/value").and_then(Value::as_u64).unwrap_or(0) as usize
    } else {
        value.pointer("/hits/total/value").and_then(Value::as_u64).unwrap_or(0) as usize
    };
    let hits = value
        .pointer("/hits/hits")
        .and_then(Value::as_array)
        .map(|hits| {
            hits.iter()
                .filter_map(|h| {
                    let src = h.get("_source")?;
                    let text = |k: &str| src.get(k).and_then(Value::as_str).map(str::to_string);
                    let number = |k: &str| src.get(k).and_then(Value::as_u64).unwrap_or(0) as usize;
                    let passages = ["content.exact", "content.prefix", "content"]
                        .iter()
                        .filter_map(|field| h.get("highlight").and_then(|hl| hl.get(*field)).and_then(Value::as_array).filter(|a| !a.is_empty()))
                        .next()
                        .map(|a| a.iter().filter_map(|p| p.as_str().map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))).collect())
                        .unwrap_or_default();
                    Some(Hit {
                        id: text("record_id")?,
                        kind: text("kind").unwrap_or_default(),
                        offset: number("offset"),
                        chunk_index: number("chunk_index"),
                        chunk_count: number("chunk_count").max(1),
                        title: text("title"),
                        speaker: text("speaker_name"),
                        when: src.get("when").and_then(Value::as_i64),
                        passages,
                        window: src.get("window_start_ms").and_then(Value::as_i64).zip(src.get("window_end_ms").and_then(Value::as_i64)),
                        modality: text("modality"),
                        path: text("path"),
                        score: h.get("_score").and_then(Value::as_f64).unwrap_or(0.0),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Ok((hits, total))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn index_names_carry_the_profile_language_and_version_and_viewers_filter_by_speaker() {
        assert_eq!(index("p", Lang::Tr), format!("bs-agentmem-p-v{VERSION}-tr"));
        assert!(index("p", Lang::En).starts_with(&prefix("p")) && !alias("p").contains("-v"));
        let owner = Viewer::default();
        let ayse = Viewer { speaker: Some("Ayşe".into()), ..Viewer::default() };
        let specter = Viewer { speaker: Some("Ayşe".into()), specters: Some(vec!["s".into()]), ..Viewer::default() };
        let stranger = Viewer { specters: Some(vec!["s".into()]), ..Viewer::default() };
        let q = Query { text: "x", kinds: &[Kind::Note], from: Some(1), to: Some(2), record: Some("r"), limit: 5, skip: 0, per_record: false, person: None };
        assert_eq!(filters(&owner, &q).len(), 4);
        assert_eq!(filters(&specter, &q)[1], json!({ "term": { "speaker": speaker_key_of("Ayşe") } }));
        assert_eq!(filters(&stranger, &q)[1], json!({ "match_none": {} }), "a Specter caller without a name sees nothing");
        assert_eq!(filters(&ayse, &q)[1], json!({ "match_all": {} }), "outside the Collective a chat sees everything the clone lived");
        let only_from = Query { from: Some(1), to: None, record: None, ..q };
        assert_eq!(filters(&owner, &only_from)[2], json!({ "range": { "when": { "gte": 1 } } }));
    }

    fn speaker_key_of(name: &str) -> String {
        super::super::speaker_key(name)
    }

    mod integration {
        use super::*;
        use crate::agent::{store_note, update_note, delete_note, Author, Source};

        fn author(speaker: Option<&str>) -> Author {
            Author { source: Source::Chat, session: None, speaker: speaker.map(str::to_string) }
        }

        fn ids(hits: &[Hit]) -> Vec<String> {
            let mut out: Vec<String> = hits.iter().map(|h| h.id.clone()).collect();
            out.sort();
            out.dedup();
            out
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_agent_index_follows_the_records_and_keeps_each_speaker_to_themselves() {
            let data = crate::testing::TempData::unique("agent-index");
            let _indices = crate::testing::Indices::of_profile(&data.profile_id);
            let Some(client) = crate::testing::search_client() else { return };
            let (mine, hers, his) = {
                let conn = data.conn().unwrap();
                (
                    store_note(&conn, &author(None), "Denizde yüzmeyi çok severim, özellikle Bodrum'da.", 1_000).unwrap(),
                    store_note(&conn, &author(Some("Ayşe")), "Ayşe deniz kıyısında bir ev istiyor.", 2_000).unwrap(),
                    store_note(&conn, &author(Some("Cem")), "Cem denizden korkuyor.", 3_000).unwrap(),
                )
            };
            assert_eq!(sync(&client, &data).await.unwrap(), 0);
            let search_as = |viewer: Viewer, text: &'static str| {
                let client = client.clone();
                let profile = data.profile_id.clone();
                async move { search(&client, &profile, &viewer, &Query { text, kinds: &[Kind::Note], from: None, to: None, record: None, limit: 10, skip: 0, per_record: true, person: None }).await.unwrap() }
            };
            let (owner_hits, owner_total) = search_as(Viewer::default(), "deniz").await;
            let everyone = { let mut v = vec![mine.id.clone(), hers.id.clone(), his.id.clone()]; v.sort(); v };
            assert_eq!((ids(&owner_hits), owner_total), (everyone.clone(), 3), "outside the Collective the owner's chat knows what the clone lived with everyone");
            let ayse = Viewer { speaker: Some("ayşe".into()), ..Viewer::default() };
            assert_eq!(ids(&search_as(ayse, "deniz").await.0), everyone, "so does a chat with someone else in the app");
            let specter = Viewer { speaker: Some("Ayşe".into()), specters: Some(vec!["s".into()]), ..Viewer::default() };
            assert_eq!(ids(&search_as(specter, "deniz").await.0), vec![hers.id.clone()], "inside a Specter only the caller's own words are found");
            assert!(search_as(Viewer { specters: Some(vec!["s".into()]), ..Viewer::default() }, "deniz").await.0.is_empty());
            let hit = &search_as(Viewer::default(), "Bodrum").await.0[0];
            assert!(hit.passages.iter().any(|p| p.contains("Bodrum")) && hit.kind == "note" && hit.when == Some(1_000));
            assert_eq!(sync(&client, &data).await.unwrap(), 0, "an unchanged memory is not sent again");
            {
                let conn = data.conn().unwrap();
                update_note(&conn, &Viewer::default(), &mine.id, "Dağlarda yürümeyi severim.", 4_000).unwrap();
                delete_note(&conn, &Viewer { speaker: Some("Cem".into()), ..Viewer::default() }, &his.id).unwrap();
            }
            sync(&client, &data).await.unwrap();
            assert!(search_as(Viewer::default(), "Bodrum").await.0.is_empty(), "an edited memory replaces the old text");
            assert_eq!(search_as(Viewer::default(), "dağlarda").await.0.len(), 1);
            assert!(search_as(Viewer { speaker: Some("Cem".into()), ..Viewer::default() }, "korkuyor").await.0.is_empty(), "a forgotten memory leaves the index");
            let names: Vec<String> = client.indices(&format!("{}*", prefix(&data.profile_id))).await.unwrap().into_iter().map(|(n, _)| n).collect();
            assert_eq!(names, vec![index(&data.profile_id, crate::i18n::current())]);
            assert_eq!(client.alias_targets(&alias(&data.profile_id)).await.unwrap(), names, "the alias points at the live index");
        }
    }
}
