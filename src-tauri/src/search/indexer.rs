use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, LazyLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

use super::chunk;
use super::schema::{self, SCHEMA_VERSION};
use super::tags;
use crate::tagging::{self, Tagger};
use crate::db;
use crate::error::{AppError, AppResult};
use crate::i18n::Lang;
use crate::user_data::UserData;

const BULK_BYTES: usize = 4 * 1024 * 1024;
pub(crate) const INDEX_SETTING: &str = "search.text_index";

#[derive(Deserialize)]
struct RawQuestion {
    id: String,
    part: String,
    part_title: String,
    group: String,
    text: String,
}

#[derive(Deserialize)]
struct RawSet {
    questions: Vec<RawQuestion>,
}

static QUESTIONS: LazyLock<Vec<HashMap<String, RawQuestion>>> = LazyLock::new(|| {
    Lang::ALL
        .iter()
        .map(|lang| {
            let set: RawSet = serde_json::from_str(crate::i18n::question_set(*lang)).expect("question set");
            set.questions.into_iter().map(|q| (q.id.clone(), q)).collect()
        })
        .collect()
});

pub struct Record {
    pub key: String,
    pub kind: &'static str,
    pub id: String,
    meta: Map<String, Value>,
    content: String,
    pub hash: String,
}

fn digest(lang: Lang, meta: &Map<String, Value>, content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(SCHEMA_VERSION.to_le_bytes());
    hasher.update(lang.code().as_bytes());
    hasher.update(serde_json::to_vec(meta).unwrap_or_default());
    hasher.update([0u8]);
    hasher.update(content.as_bytes());
    hex::encode(hasher.finalize())
}

fn finish(lang: Lang, kind: &'static str, id: String, meta: Map<String, Value>, content: String) -> Record {
    let hash = digest(lang, &meta, &content);
    Record { key: format!("{kind}:{id}"), kind, id, meta, content, hash }
}

impl Record {
    fn rehash(&mut self, lang: Lang) {
        self.hash = digest(lang, &self.meta, &self.content);
    }
}

fn origin(transcribed_at: Option<i64>, edited: bool) -> &'static str {
    match (transcribed_at.is_some(), edited) {
        (false, _) => "typed",
        (true, false) => "transcript",
        (true, true) => "edited_transcript",
    }
}

fn written_span(value: &str) -> Option<(String, String, &'static str)> {
    match value.len() {
        10 if crate::memory::is_valid_date(value) => Some((value.to_string(), value.to_string(), "day")),
        4 if value.bytes().all(|b| b.is_ascii_digit()) => Some((format!("{value}-01-01"), format!("{value}-12-31"), "year")),
        _ => None,
    }
}

fn insert_event(meta: &mut Map<String, Value>, from: &str, to: &str, precision: &str) {
    meta.insert("event_date".into(), json!(from));
    meta.insert("event_end".into(), json!(to));
    meta.insert("event_year".into(), json!(crate::memory::years_between(from, to)));
    meta.insert("event_precision".into(), json!(precision));
}

pub fn collect(data: &UserData, lang: Lang) -> AppResult<Vec<Record>> {
    let conn = data.conn()?;
    let hidden = crate::specters::hidden(&conn)?;
    let mut out = collect_from(&conn, lang)?;
    for record in out.iter_mut() {
        if hidden.contains(&record.key) {
            record.meta.insert(tags::HIDDEN.into(), json!(true));
            record.rehash(lang);
        }
    }
    Ok(out)
}

fn collect_from(conn: &rusqlite::Connection, lang: Lang) -> AppResult<Vec<Record>> {
    let mut out = Vec::new();
    for row in db::list_answers(conn)? {
        let text = row.edited_text.as_deref().or(row.raw_text.as_deref()).unwrap_or("").trim().to_string();
        if text.is_empty() {
            continue;
        }
        let mut meta = Map::new();
        if let Some(q) = QUESTIONS[lang.index()].get(&row.question_id) {
            meta.insert("title".into(), json!(q.text));
            meta.insert("section_code".into(), json!(q.part));
            meta.insert("section_title".into(), json!(q.part_title));
            meta.insert("question_group".into(), json!(q.group));
        }
        meta.insert("origin".into(), json!(origin(row.transcribed_at, row.edited_text.is_some())));
        meta.insert("updated_at".into(), json!(row.updated_at));
        out.push(finish(lang, "answer", row.question_id.clone(), meta, text));
    }
    for row in crate::memory::list_entries(conn, crate::memory::Book::Memories)? {
        let text = row.edited_text.as_deref().or(row.raw_text.as_deref()).unwrap_or("").trim().to_string();
        if text.is_empty() {
            continue;
        }
        let mut meta = Map::new();
        insert_event(&mut meta, &row.date_from, &row.date_to, crate::memory::precision_of(&row.date_spec).as_str());
        meta.insert("origin".into(), json!(origin(row.transcribed_at, row.edited_text.is_some())));
        meta.insert("updated_at".into(), json!(row.updated_at));
        out.push(finish(lang, "memory", row.id.clone(), meta, text));
    }
    for row in crate::writing::list(conn)? {
        let text = row.body.trim().to_string();
        if text.is_empty() {
            continue;
        }
        let mut meta = Map::new();
        if let Some(title) = row.title.as_deref().filter(|t| !t.trim().is_empty()) {
            meta.insert("title".into(), json!(title));
        }
        meta.insert("writing_category".into(), json!(row.category));
        if let Some(platform) = row.platform.as_deref() {
            meta.insert("writing_platform".into(), json!(platform));
        }
        if let Some(source) = row.source_name.as_deref() {
            meta.insert("writing_source".into(), json!(source));
        }
        if let Some((from, to, precision)) = row.written_on.as_deref().and_then(written_span) {
            insert_event(&mut meta, &from, &to, precision);
        }
        meta.insert("origin".into(), json!("written"));
        meta.insert("updated_at".into(), json!(row.updated_at));
        out.push(finish(lang, "writing", row.id.clone(), meta, text));
    }
    for row in crate::experience::store::rendered(conn)? {
        if row.text.trim().is_empty() {
            continue;
        }
        let mut meta = Map::new();
        if let Some((from, to, precision)) = written_span(&row.occurred_on) {
            insert_event(&mut meta, &from, &to, precision);
        }
        if let Some(time) = &row.start_time {
            meta.insert("event_time".into(), json!(time));
        }
        if !row.participants.is_empty() {
            meta.insert("participants".into(), json!(row.participants));
        }
        meta.insert("origin".into(), json!(if row.source == "audio" { "recording" } else { "imported_transcript" }));
        meta.insert("updated_at".into(), json!(row.updated_at));
        out.push(finish(lang, "experience", row.id, meta, row.text));
    }
    Ok(out)
}

fn documents(record: &Record) -> Vec<(String, Value)> {
    let chunks = chunk::split(&record.content);
    let count = chunks.len();
    chunks
        .into_iter()
        .enumerate()
        .map(|(i, c)| {
            let mut doc = record.meta.clone();
            doc.insert("kind".into(), json!(record.kind));
            doc.insert("record_id".into(), json!(record.id));
            doc.insert("record_key".into(), json!(record.key));
            doc.insert("chunk_index".into(), json!(i));
            doc.insert("chunk_count".into(), json!(count));
            doc.insert("token_count".into(), json!(c.tokens));
            doc.insert("word_count".into(), json!(c.text.split_whitespace().count()));
            doc.insert("content".into(), json!(c.text));
            doc.insert(schema::KESIT.into(), json!(schema::BEFORE));
            (chunk_id(&record.key, i), Value::Object(doc))
        })
        .collect()
}

fn chunk_id(key: &str, index: usize) -> String {
    format!("{key}#{index}")
}

#[derive(Clone)]
pub struct Client {
    http: reqwest::Client,
    base: String,
    auth: Option<super::secure::Credentials>,
}

impl Client {
    pub fn new(base: String, auth: Option<super::secure::Credentials>) -> AppResult<Self> {
        Ok(Self { http: reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(60)).build()?, base, auth })
    }

    fn request(&self, method: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        let req = self.http.request(method, format!("{}{}", self.base, path));
        match &self.auth {
            Some(c) => req.basic_auth(&c.user, Some(&c.password)),
            None => req,
        }
    }

    async fn send(&self, method: reqwest::Method, path: &str, body: Option<Value>) -> AppResult<(u16, Value)> {
        let mut req = self.request(method, path);
        if let Some(body) = body {
            req = req.json(&body);
        }
        let res = req.send().await?;
        let status = res.status().as_u16();
        let value = res.json::<Value>().await.unwrap_or(Value::Null);
        Ok((status, value))
    }

    async fn ok(&self, method: reqwest::Method, path: &str, body: Option<Value>) -> AppResult<Value> {
        let (status, value) = self.send(method, path, body).await?;
        if (200..300).contains(&status) {
            Ok(value)
        } else {
            let reason = value.pointer("/error/reason").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| crate::t!("core.search.unknown_error"));
            Err(AppError::Model(crate::t!("core.search.request_failed", status = status, reason = reason)))
        }
    }

    async fn bulk(&self, lines: &str) -> AppResult<Value> {
        let res = self
            .request(reqwest::Method::POST, "/_bulk")
            .header("content-type", "application/x-ndjson")
            .body(lines.to_string())
            .send()
            .await?;
        let status = res.status().as_u16();
        let value: Value = res.json().await.unwrap_or(Value::Null);
        if !(200..300).contains(&status) {
            return Err(AppError::Model(crate::t!("core.search.bulk_rejected", status = status)));
        }
        Ok(value)
    }

    pub async fn security_put(&self, path: &str, body: Value) -> AppResult<()> {
        self.ok(reqwest::Method::PUT, &format!("/_plugins/_security/api/{path}"), Some(body)).await.map(|_| ())
    }

    pub async fn security_delete(&self, path: &str) -> AppResult<()> {
        let (status, value) = self.send(reqwest::Method::DELETE, &format!("/_plugins/_security/api/{path}"), None).await?;
        if status == 404 || (200..300).contains(&status) {
            return Ok(());
        }
        let reason = value.pointer("/message").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| crate::t!("core.search.unknown_error"));
        Err(AppError::Model(crate::t!("core.search.request_failed", status = status, reason = reason)))
    }

    pub async fn security_names(&self, kind: &str) -> AppResult<Vec<String>> {
        let value = self.ok(reqwest::Method::GET, &format!("/_plugins/_security/api/{kind}"), None).await?;
        Ok(value.as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default())
    }

    pub async fn indices(&self, pattern: &str) -> AppResult<Vec<(String, String)>> {
        let (status, value) = self.send(reqwest::Method::GET, &format!("/_cat/indices/{pattern}?format=json&h=index,status&expand_wildcards=all"), None).await?;
        if status == 404 {
            return Ok(Vec::new());
        }
        Ok(value
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|i| Some((i.get("index")?.as_str()?.to_string(), i.get("status")?.as_str()?.to_string())))
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn open_index(&self, index: &str) -> AppResult<()> {
        self.ok(reqwest::Method::POST, &format!("/{index}/_open?wait_for_active_shards=1"), None).await.map(|_| ())
    }

    pub async fn close_index(&self, index: &str) -> AppResult<()> {
        self.ok(reqwest::Method::POST, &format!("/{index}/_close"), None).await.map(|_| ())
    }

    pub async fn delete_index(&self, index: &str) -> AppResult<()> {
        let (status, _) = self.send(reqwest::Method::DELETE, &format!("/{index}"), None).await?;
        if status == 404 || (200..300).contains(&status) {
            Ok(())
        } else {
            Err(AppError::Model(crate::t!("core.search.delete_failed", status = status)))
        }
    }

    pub async fn alias_targets(&self, alias: &str) -> AppResult<Vec<String>> {
        let (status, value) = self.send(reqwest::Method::GET, &format!("/_alias/{alias}"), None).await?;
        if status == 404 {
            return Ok(Vec::new());
        }
        Ok(value.as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default())
    }

    async fn create_index(&self, index: &str, alias: Option<&str>, lang: Lang) -> AppResult<()> {
        let mut body = schema::text_index_body(lang);
        if let Some(alias) = alias {
            body["aliases"] = json!({ alias: {} });
        }
        self.ok(reqwest::Method::PUT, &format!("/{index}"), Some(body)).await.map(|_| ())
    }

    pub(crate) async fn swap_alias(&self, alias: &str, to: &str, from: &[String]) -> AppResult<()> {
        let mut actions = vec![json!({ "add": { "index": to, "alias": alias } })];
        for old in from {
            actions.push(json!({ "remove": { "index": old, "alias": alias } }));
        }
        self.ok(reqwest::Method::POST, "/_aliases", Some(json!({ "actions": actions }))).await.map(|_| ())
    }

    pub async fn create_raw(&self, index: &str, body: Value) -> AppResult<()> {
        self.ok(reqwest::Method::PUT, &format!("/{index}"), Some(body)).await.map(|_| ())
    }

    pub async fn put_mapping(&self, index: &str, mapping: Value) -> AppResult<()> {
        self.ok(reqwest::Method::PUT, &format!("/{index}/_mapping"), Some(mapping)).await.map(|_| ())
    }

    pub async fn put_meta(&self, index: &str, meta: Value) -> AppResult<()> {
        self.ok(reqwest::Method::PUT, &format!("/{index}/_mapping"), Some(json!({ "_meta": meta }))).await.map(|_| ())
    }

    pub async fn search(&self, index: &str, body: Value) -> AppResult<Value> {
        self.ok(reqwest::Method::POST, &format!("/{index}/_search"), Some(body)).await
    }

    pub async fn search_lenient(&self, indices: &str, body: Value) -> AppResult<Value> {
        self.ok(reqwest::Method::POST, &format!("/{indices}/_search?ignore_unavailable=true&allow_no_indices=true"), Some(body)).await
    }

    pub async fn bulk_checked(&self, lines: &str) -> AppResult<HashSet<String>> {
        let response = self.bulk(lines).await?;
        let mut bad = HashSet::new();
        if response.get("errors").and_then(Value::as_bool).unwrap_or(false) {
            for item in response.get("items").and_then(Value::as_array).into_iter().flatten() {
                let Some((op, body)) = item.as_object().and_then(|o| o.iter().next()) else { continue };
                let status = body.get("status").and_then(Value::as_u64).unwrap_or(500);
                if status >= 300 && !(op == "delete" && status == 404) {
                    if let Some(id) = body.get("_id").and_then(Value::as_str) {
                        bad.insert(id.to_string());
                    }
                }
            }
        }
        Ok(bad)
    }

    pub async fn refresh(&self, index: &str) -> AppResult<()> {
        self.ok(reqwest::Method::POST, &format!("/{index}/_refresh"), None).await.map(|_| ())
    }
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct IndexStats {
    pub answers: usize,
    pub memories: usize,
    pub writings: usize,
    pub experiences: usize,
    pub chunks: usize,
    pub tokens: usize,
    pub tagged: usize,
    pub tagging: bool,
}

pub struct SyncOutcome {
    pub stats: IndexStats,
    pub failed: usize,
    pub tag_error: Option<String>,
}

async fn ensure_index(client: &Client, data: &UserData, lang: Lang) -> AppResult<String> {
    let profile = &data.profile_id;
    let alias = schema::text_alias(profile);
    let target = schema::text_index(profile, lang);
    let existing: HashMap<String, String> = client.indices(&format!("{}*", schema::text_index_prefix(profile))).await?.into_iter().collect();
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
    let free = client.alias_targets(&alias).await?.into_iter().all(|t| t == target);
    client.create_index(&target, free.then_some(alias.as_str()), lang).await?;
    let conn = data.conn()?;
    db::clear_index_state(&conn, db::IndexState::Engram, false)?;
    conn.execute("DELETE FROM post_text_index_state", [])?;
    db::set_setting(&conn, INDEX_SETTING, &target)?;
    Ok(target)
}

async fn settle_alias(client: &Client, data: &UserData, target: &str) -> AppResult<()> {
    let alias = schema::text_alias(&data.profile_id);
    let pointed = client.alias_targets(&alias).await?;
    if !pointed.iter().any(|p| p == target) || pointed.len() > 1 {
        let stale: Vec<String> = pointed.into_iter().filter(|p| p != target).collect();
        client.swap_alias(&alias, target, &stale).await?;
    }
    for (old, _) in client.indices(&format!("{}*", schema::text_index_prefix(&data.profile_id))).await? {
        if old != target {
            client.delete_index(&old).await?;
        }
    }
    Ok(())
}

pub async fn sync(client: &Client, data: &Arc<UserData>, tagger: Option<&Arc<Tagger>>, progress: &(dyn Fn(usize, usize) + Sync)) -> AppResult<SyncOutcome> {
    let plain = tagger.map(|t| &**t);
    let lang = crate::i18n::current();
    let index = ensure_index(client, data, lang).await?;
    client.put_meta(&index, schema::text_meta(lang)).await?;
    tags::ensure_fields(client, &index).await?;
    client.put_mapping(&index, json!({ "properties": schema::text_extra_fields() })).await?;
    crate::post::index::backfill(client, data, &index).await?;
    let source = Arc::clone(data);
    let (records, state) = tokio::task::spawn_blocking(move || -> AppResult<_> {
        let records = collect(&source, lang)?;
        let state: HashMap<String, db::IndexedRecord> = db::load_index_state(&*source.conn()?, db::IndexState::Engram)?.into_iter().filter(|(key, _)| !key.starts_with("photo:")).collect();
        Ok((records, state))
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))??;
    let live: HashSet<String> = records.iter().map(|r| r.key.clone()).collect();
    let live_answers: HashSet<String> = records.iter().filter(|r| r.kind == "answer").map(|r| r.id.clone()).collect();
    let mut fresh: HashMap<String, Vec<Vec<f32>>> = HashMap::new();
    let mut examples: Option<tagging::Examples> = None;
    let mut tag_error: Option<String> = None;

    let mut stats = IndexStats::default();
    let mut pending: Vec<(String, String, usize)> = Vec::new();
    let mut deletions: Vec<String> = Vec::new();
    let mut lines = String::new();
    let mut failed = 0usize;
    let mut changed = 0usize;
    let mut chunk_counts: BTreeMap<String, usize> = BTreeMap::new();
    let removed_total = state.keys().filter(|k| !live.contains(k.as_str())).count();
    let todo_total = records.iter().filter(|r| state.get(&r.key).map(|p| p.content_hash != tags::mixed(&r.hash, plain)).unwrap_or(true)).count();
    let total = todo_total + removed_total;
    let mut done = 0usize;
    progress(0, total);

    for record in records {
        match record.kind {
            "answer" => stats.answers += 1,
            "memory" => stats.memories += 1,
            "experience" => stats.experiences += 1,
            "writing" => stats.writings += 1,
            other => return Err(AppError::Internal(format!("unknown record kind {other}"))),
        }
        let mut hash = tags::mixed(&record.hash, plain);
        let previous = state.get(&record.key).map(|p| (p.content_hash == hash, p.chunk_count as usize));
        if let Some((true, count)) = previous {
            chunk_counts.insert(record.key, count);
            continue;
        }
        let key = record.key.clone();
        let (kind, record_id) = (record.kind, record.id.clone());
        let plain_hash = record.hash.clone();
        let mut docs = tokio::task::spawn_blocking(move || documents(&record)).await.map_err(|e| AppError::Internal(e.to_string()))?;
        if docs.is_empty() {
            done += 1;
            progress(done, total);
            continue;
        }
        if let Some(t) = tagger {
            let texts: Vec<String> = docs.iter().map(|(_, d)| d.get("content").and_then(Value::as_str).unwrap_or_default().to_string()).collect();
            let tagged = match tags::embed(t, texts).await {
                Ok(vectors) if kind == "answer" => {
                    fresh.insert(record_id.clone(), vectors.clone());
                    Ok(vectors.into_iter().map(|v| (tags::answer_tags(&record_id), v)).collect::<Vec<_>>())
                }
                Ok(vectors) => {
                    if examples.is_none() {
                        examples = tags::examples(client, t, &index, lang, fresh.clone(), Some(&live_answers)).await.map(Some).unwrap_or_else(|e| {
                            tag_error.get_or_insert(e.to_string());
                            None
                        });
                    }
                    match examples.as_ref() {
                        Some(found) => Ok(vectors.into_iter().map(|v| (found.tags(&v), v)).collect()),
                        None => Err(AppError::Model(tag_error.clone().unwrap_or_default())),
                    }
                }
                Err(e) => Err(e),
            };
            match tagged {
                Ok(list) => {
                    for ((_, doc), (chunk_tags, vector)) in docs.iter_mut().zip(list) {
                        if let Some(map) = doc.as_object_mut() {
                            tags::put(map, &chunk_tags, Some(&vector));
                        }
                    }
                }
                Err(e) => {
                    tag_error.get_or_insert(e.to_string());
                    hash = plain_hash;
                }
            }
        }
        done += 1;
        progress(done, total);
        let count = docs.len();
        for (id, doc) in &docs {
            lines.push_str(&json!({ "index": { "_index": index, "_id": id } }).to_string());
            lines.push('\n');
            lines.push_str(&doc.to_string());
            lines.push('\n');
        }
        if let Some((_, old_count)) = previous {
            for i in count..old_count {
                lines.push_str(&json!({ "delete": { "_index": index, "_id": chunk_id(&key, i) } }).to_string());
                lines.push('\n');
            }
        }
        chunk_counts.insert(key.clone(), count);
        pending.push((key, hash, count));
        changed += 1;
        if lines.len() >= BULK_BYTES {
            failed += flush(client, &mut lines, &mut pending, data).await?.0;
        }
    }
    for (key, prev) in &state {
        if !live.contains(key.as_str()) {
            for i in 0..prev.chunk_count as usize {
                lines.push_str(&json!({ "delete": { "_index": index, "_id": chunk_id(key, i) } }).to_string());
                lines.push('\n');
            }
            deletions.push(key.clone());
        }
    }
    let (last_failed, bad) = flush(client, &mut lines, &mut pending, data).await?;
    failed += last_failed;
    progress(total, total);
    {
        let conn = data.conn()?;
        for key in &deletions {
            if bad.contains(key) {
                failed += 1;
            } else {
                db::forget_indexed(&conn, db::IndexState::Engram, key)?;
            }
        }
    }
    if changed > 0 || !deletions.is_empty() {
        client.refresh(&index).await?;
    }
    if failed == 0 {
        settle_alias(client, data, &index).await?;
    }
    stats.chunks = chunk_counts.values().sum();
    stats.tokens = token_total(client, &index).await.unwrap_or(0);
    stats.tagged = tagged_total(client, &index).await.unwrap_or(0);
    stats.tagging = tagger.is_some();
    Ok(SyncOutcome { stats, failed, tag_error })
}

async fn tagged_total(client: &Client, index: &str) -> AppResult<usize> {
    let value = client.ok(reqwest::Method::POST, &format!("/{index}/_count"), Some(json!({ "query": { "exists": { "field": tags::TAGS } } }))).await?;
    Ok(value.get("count").and_then(Value::as_u64).unwrap_or(0) as usize)
}

async fn token_total(client: &Client, index: &str) -> AppResult<usize> {
    let value = client
        .ok(reqwest::Method::POST, &format!("/{index}/_search"), Some(json!({ "size": 0, "aggs": { "t": { "sum": { "field": "token_count" } } } })))
        .await?;
    Ok(value.pointer("/aggregations/t/value").and_then(Value::as_f64).unwrap_or(0.0) as usize)
}

async fn flush(client: &Client, lines: &mut String, pending: &mut Vec<(String, String, usize)>, data: &UserData) -> AppResult<(usize, HashSet<String>)> {
    if lines.is_empty() {
        pending.clear();
        return Ok((0, HashSet::new()));
    }
    let bad: HashSet<String> = client.bulk_checked(lines).await?.iter().map(|id| id.split('#').next().unwrap_or(id).to_string()).collect();
    lines.clear();
    let now = chrono_ms();
    let conn = data.conn()?;
    let mut failures = 0;
    for (key, hash, count) in pending.drain(..) {
        if bad.contains(&key) {
            failures += 1;
            continue;
        }
        db::record_indexed(&conn, db::IndexState::Engram, &key, &hash, count as i64, now)?;
    }
    Ok((failures, bad))
}

fn chrono_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}
