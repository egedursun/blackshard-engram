use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::indexer::Client;
use super::{chunk, schema, tags};
use crate::tagging::{self, Tagger};
use crate::db::{self, IndexState};
use crate::error::AppResult;
use crate::i18n::Lang;
use crate::memory::{self, Book};
use crate::people::{self, PersonRow, Teller};
use crate::user_data::UserData;

pub const VERSION: u32 = 3;
pub(crate) const INDEX_SETTING: &str = "search.people_index";
const BULK_BYTES: usize = 4 * 1024 * 1024;

pub fn alias(profile_id: &str) -> String {
    format!("bs-people-{profile_id}")
}

pub fn index(profile_id: &str, lang: Lang) -> String {
    format!("bs-people-{profile_id}-v{VERSION}-{}", lang.code())
}

fn prefix(profile_id: &str) -> String {
    format!("bs-people-{profile_id}-v")
}

fn guide() -> Value {
    json!({
        "purpose": "The people in the life of the person you embody and the anecdotes those people told about them. kind person = one person from their contacts or conversations; kind anecdote = something another person remembers about the person you embody, in that teller's words. An anecdote is not your own memory: it is how someone else saw you.",
        "fields": {
            "kind": "person or anecdote.",
            "record_id / record_key": "32-character id; record_key is kind:record_id.",
            "chunk_index / chunk_count": "Position of this chunk inside its record and how many chunks the record has.",
            "name": "person: full name. name.prefix matches beginnings of names.",
            "nickname": "person: what the person you embody calls them.",
            "relation": "person: who they are to the person you embody, in their own words (for example mother, school friend, colleague).",
            "title / organization": "person: job title and workplace, if known.",
            "dates": "person: their important days as label and date (MM-DD, or YYYY-MM-DD when the year is known).",
            "phones / emails / addresses": "person: contact details.",
            "experience_count / last_talked": "person: how many recorded conversations the person you embody had with them and the day of the latest one.",
            "anecdote_count": "person: how many anecdotes they told.",
            "photo_ids / photo_captions": "Photos of the person (kind person) or attached to the anecdote (kind anecdote), and their captions. Look at them with view_photos.",
            "teller_id / teller_name": "anecdote: the person who told it (teller_id is empty when that person was later removed from the contacts; the name stays).",
            "event_date / event_end / event_precision / event_year": "anecdote: when it happened, as for memories in the text index. Anything but day precision means the teller did not give an exact date.",
            "content": "person: the person's name, nickname, relationship, title and description. anecdote: the teller's words.",
            "origin": "anecdote: typed, transcript or edited_transcript.",
            "updated_at": "Last change (epoch milliseconds).",
            "tags": schema::TAGS_GUIDE,
            "rol / yakinlik": "person: where they stand to the person you embody (partner, ust = above, esit = equal, alt = below) and how close they are (yakin = close, uzak = distant, hasim = an adversary), if known.",
            "kesit": "önce = from the person's life before the memory was put together; sonra = learned after that: a person record with person_ref is what changed about that person and is used instead of the old values; one without person_ref is someone met after that; an anecdote is something someone told about the person in a conversation after that.",
            "person_ref": "Only for kind person with kesit sonra: the record_id of the person it updates.",
            "speaker / speaker_name / session_id / source": "Only for kesit sonra: who it belongs to, the conversation it came from and how it arrived. Results already contain only what you may see."
        },
        "recipes": {
            "find_person": { "query": { "bool": { "filter": [{ "term": { "kind": "person" } }], "must": [{ "multi_match": { "query": "<name or relationship>", "fields": ["name^3", "name.prefix^2", "nickname^3", "relation^2", "title", "organization", "content"], "type": "most_fields" } }] } } },
            "person_now": { "query": { "bool": { "should": [{ "term": { "record_id": "<person id>" } }, { "term": { "person_ref": "<person id>" } }], "minimum_should_match": 1 } } },
            "anecdotes_by": { "query": { "bool": { "filter": [{ "term": { "kind": "anecdote" } }, { "term": { "teller_id": "<person id>" } }] } }, "sort": [{ "event_date": "asc" }] },
            "search_anecdotes": { "query": { "bool": { "filter": [{ "term": { "kind": "anecdote" } }], "must": [{ "multi_match": { "query": "<words>", "fields": ["content^3", "content.exact^2", "content.prefix"], "type": "most_fields" } }] } }, "highlight": { "fields": { "content": {} }, "fragment_size": 220, "number_of_fragments": 2 }, "_source": { "excludes": ["content"] } },
            "read_whole_record": { "query": { "bool": { "filter": [{ "term": { "record_key": "<kind:record_id>" } }, { "range": { "chunk_index": { "gte": 0, "lte": 19 } } }] } }, "sort": [{ "chunk_index": "asc" }], "size": 20 }
        }
    })
}

fn body(lang: Lang, alias_name: Option<&str>) -> Value {
    let plain = json!({ "type": "text", "analyzer": "bs_plain", "fields": { "keyword": { "type": "keyword" }, "prefix": { "type": "text", "analyzer": "bs_prefix", "search_analyzer": "bs_plain" } } });
    let mut body = super::tags::with_mappings(json!({
        "settings": {
            "index": { "number_of_shards": 1, "number_of_replicas": 0, "refresh_interval": "1s", "max_ngram_diff": 16, "highlight": { "max_analyzed_offset": 2000000 } },
            "analysis": schema::analysis(lang)
        },
        "mappings": {
            "dynamic": "strict",
            "_meta": meta(lang),
            "properties": {
                "kind": { "type": "keyword" },
                "record_id": { "type": "keyword" },
                "record_key": { "type": "keyword" },
                "chunk_index": { "type": "integer" },
                "chunk_count": { "type": "integer" },
                "name": plain,
                "nickname": plain,
                "relation": { "type": "text", "analyzer": "bs_stem", "fields": { "keyword": { "type": "keyword" } } },
                "title": { "type": "text", "analyzer": "bs_stem" },
                "organization": plain,
                "dates": { "type": "keyword" },
                "phones": { "type": "keyword" },
                "emails": { "type": "keyword" },
                "addresses": { "type": "text", "analyzer": "bs_plain" },
                "experience_count": { "type": "integer" },
                "last_talked": { "type": "date", "format": "strict_date" },
                "anecdote_count": { "type": "integer" },
                "photo_ids": { "type": "keyword" },
                "photo_captions": { "type": "text", "analyzer": "bs_stem" },
                "teller_id": { "type": "keyword" },
                "teller_name": plain,
                "event_date": { "type": "date", "format": "strict_date" },
                "event_end": { "type": "date", "format": "strict_date" },
                "event_precision": { "type": "keyword" },
                "event_year": { "type": "integer" },
                "origin": { "type": "keyword" },
                "content": schema::language_text(),
                "updated_at": { "type": "date", "format": "epoch_millis" }
            }
        }
    }));
    if let (Some(props), Value::Object(extra)) = (body.pointer_mut("/mappings/properties").and_then(Value::as_object_mut), extra_fields()) {
        props.extend(extra);
    }
    if let Some(a) = alias_name {
        body["aliases"] = json!({ a: {} });
    }
    body
}

pub fn extra_fields() -> Value {
    let mut fields = schema::kesit_fields();
    for name in ["person_ref", "rol", "yakinlik"] {
        fields.insert(name.into(), json!({ "type": "keyword" }));
    }
    Value::Object(fields)
}

pub fn meta(lang: Lang) -> Value {
    json!({ "schema_version": VERSION, "language": lang.code(), "guide": guide() })
}

pub struct Item {
    pub key: String,
    pub fields: serde_json::Map<String, Value>,
    pub content: String,
    pub captions: Vec<String>,
}

impl Item {
    fn hash(&self, lang: Lang) -> String {
        let mut hasher = Sha256::new();
        hasher.update(VERSION.to_le_bytes());
        hasher.update(lang.code().as_bytes());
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
                doc.entry(schema::KESIT).or_insert(json!(schema::BEFORE));
                (format!("{}#{i}", self.key), Value::Object(doc))
            })
            .collect()
    }
}

pub fn date_text(d: &people::PersonDate) -> String {
    match d.year {
        Some(y) => format!("{} {y:04}-{:02}-{:02}", d.label, d.month, d.day),
        None => format!("{} {:02}-{:02}", d.label, d.month, d.day),
    }
}

struct Shot {
    id: String,
    caption: Option<String>,
    own: Option<String>,
}

type Photos = HashMap<String, Vec<Shot>>;

fn add_photos(f: &mut serde_json::Map<String, Value>, photos: Option<&Vec<Shot>>) -> Vec<String> {
    let photos = photos.map(Vec::as_slice).unwrap_or_default();
    f.insert("photo_ids".into(), json!(photos.iter().map(|p| &p.id).collect::<Vec<_>>()));
    let captions: Vec<&String> = photos.iter().filter_map(|p| p.caption.as_ref()).collect();
    if !captions.is_empty() {
        f.insert("photo_captions".into(), json!(captions));
    }
    photos.iter().filter_map(|p| p.own.clone()).collect()
}

fn person_item(p: &PersonRow, photos: &Photos) -> Item {
    let mut f = serde_json::Map::new();
    f.insert("kind".into(), json!("person"));
    f.insert("record_id".into(), json!(p.id));
    f.insert("name".into(), json!(p.name));
    for (key, value) in [("nickname", &p.nickname), ("relation", &p.relation), ("title", &p.title), ("organization", &p.organization), ("rol", &p.rol), ("yakinlik", &p.yakinlik)] {
        if let Some(v) = value {
            f.insert(key.into(), json!(v));
        }
    }
    f.insert("dates".into(), json!(p.dates.iter().map(date_text).collect::<Vec<_>>()));
    let of = |kind: &str| p.contacts.iter().filter(|c| c.kind == kind).map(|c| c.value.clone()).collect::<Vec<_>>();
    f.insert("phones".into(), json!(of("phone")));
    f.insert("emails".into(), json!(of("email")));
    f.insert("addresses".into(), json!(of("address")));
    f.insert("experience_count".into(), json!(p.experiences));
    if let Some(day) = &p.last_talked {
        f.insert("last_talked".into(), json!(day));
    }
    f.insert("anecdote_count".into(), json!(p.anecdotes));
    let captions = add_photos(&mut f, photos.get(&format!("person:{}", p.id)));
    f.insert("updated_at".into(), json!(p.updated_at));
    let content = [Some(p.name.clone()), p.nickname.clone(), p.relation.clone(), p.title.clone(), p.organization.clone(), p.description.clone()]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join("\n");
    Item { key: format!("person:{}", p.id), fields: f, content, captions }
}

fn anecdote_item(row: &memory::MemoryRow, teller: Option<&Teller>, photos: &Photos) -> Option<Item> {
    let text = row.edited_text.as_deref().or(row.raw_text.as_deref()).unwrap_or("").trim().to_string();
    if text.is_empty() {
        return None;
    }
    let mut f = serde_json::Map::new();
    f.insert("kind".into(), json!("anecdote"));
    f.insert("record_id".into(), json!(row.id));
    if let Some(t) = teller {
        if let Some(id) = &t.person_id {
            f.insert("teller_id".into(), json!(id));
        }
        f.insert("teller_name".into(), json!(t.name));
    }
    f.insert("event_date".into(), json!(row.date_from));
    f.insert("event_end".into(), json!(row.date_to));
    f.insert("event_precision".into(), json!(memory::precision_of(&row.date_spec).as_str()));
    f.insert("event_year".into(), json!(memory::years_between(&row.date_from, &row.date_to)));
    let origin = match (row.transcribed_at.is_some(), row.edited_text.is_some()) {
        (_, true) => "edited_transcript",
        (true, false) => "transcript",
        (false, false) => "typed",
    };
    f.insert("origin".into(), json!(origin));
    let captions = add_photos(&mut f, photos.get(&format!("anecdote:{}", row.id)));
    f.insert("updated_at".into(), json!(row.updated_at));
    Some(Item { key: format!("anecdote:{}", row.id), fields: f, content: text, captions })
}

pub fn collect(data: &UserData) -> AppResult<Vec<Item>> {
    let conn = data.conn()?;
    let ai = db::load_photo_ai(&conn, db::AiTable::Photos)?;
    let mut photos: Photos = HashMap::new();
    for photo in db::list_photos(&conn)?.into_iter().filter(|p| super::photos::is_people_photo(&p.owner_kind)) {
        let ai_caption = ai.get(&photo.id).filter(|a| a.caption_model.as_deref() == Some(crate::vision::CAPTION_MODEL)).and_then(|a| a.ai_caption.clone());
        let own = photo.caption.as_deref().map(str::trim).filter(|c| !c.is_empty()).map(str::to_string);
        let caption = [photo.caption.clone(), ai_caption].into_iter().flatten().collect::<Vec<_>>().join(" — ");
        photos.entry(format!("{}:{}", photo.owner_kind, photo.owner_key)).or_default().push(Shot { id: photo.id, caption: (!caption.is_empty()).then_some(caption), own });
    }
    let mut items: Vec<Item> = people::list(&conn)?.iter().map(|p| person_item(p, &photos)).collect();
    let tellers = people::tellers(&conn)?;
    items.extend(memory::list_entries(&conn, Book::Anecdotes)?.iter().filter_map(|row| anecdote_item(row, tellers.get(&row.id), &photos)));
    let hidden = crate::specters::hidden(&conn)?;
    for item in items.iter_mut() {
        tags::mark_hidden(&mut item.fields, hidden.contains(&item.key));
    }
    Ok(items)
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
    db::clear_index_state(&conn, IndexState::People, false)?;
    conn.execute("DELETE FROM post_people_index_state", [])?;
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

impl Batch {
    fn delete(&mut self, target: &str, key: &str, from: usize, to: usize) {
        for i in from..to {
            self.lines.push_str(&json!({ "delete": { "_index": target, "_id": format!("{key}#{i}") } }).to_string());
            self.lines.push('\n');
        }
    }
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
            db::record_indexed(&conn, IndexState::People, &key, &hash, count as i64, now)?;
        }
    }
    for key in batch.removed.drain(..) {
        if bad.contains(&key) {
            failed += 1;
        } else {
            db::forget_indexed(&conn, IndexState::People, &key)?;
        }
    }
    Ok(failed)
}

pub async fn sync(client: &Client, data: &UserData, tagger: Option<&Arc<Tagger>>) -> AppResult<usize> {
    let lang = crate::i18n::current();
    let target = ensure_index(client, data, lang).await?;
    client.put_meta(&target, meta(lang)).await?;
    tags::ensure_fields(client, &target).await?;
    let (items, state) = {
        let items = collect(data)?;
        let state = db::load_index_state(&*data.conn()?, IndexState::People)?;
        (items, state)
    };
    let live: HashSet<String> = items.iter().map(|i| i.key.clone()).collect();
    let mut batch = Batch { lines: String::new(), pending: Vec::new(), removed: Vec::new() };
    let mut failed = 0usize;
    let mut changed = false;
    let mut examples: Option<tagging::Examples> = None;
    let text_index = schema::text_alias(&data.profile_id);
    for item in &items {
        let mut hash = tags::mixed(&item.hash(lang), tagger.map(|t| &**t));
        let previous = state.get(&item.key);
        if previous.is_some_and(|p| p.content_hash == hash) {
            continue;
        }
        let mut docs = item.documents();
        if let (Some(t), false) = (tagger, docs.is_empty()) {
            let said = item.captions.join("\n");
            let texts: Vec<String> = docs.iter().map(|(_, d)| [d.get("content").and_then(Value::as_str).unwrap_or_default(), said.as_str()].iter().filter(|t| !t.trim().is_empty()).copied().collect::<Vec<_>>().join("\n")).collect();
            match tags::embed(t, texts).await {
                Ok(vectors) => {
                    if examples.is_none() {
                        examples = Some(tags::examples(client, t, &text_index, lang, HashMap::new(), None).await?);
                    }
                    let found = examples.as_ref().expect("examples");
                    for ((_, doc), vector) in docs.iter_mut().zip(vectors) {
                        if let Some(map) = doc.as_object_mut() {
                            tags::put(map, &found.tags(&vector), Some(&vector));
                        }
                    }
                }
                Err(_) => hash = item.hash(lang),
            }
        }
        changed = true;
        if docs.is_empty() {
            if let Some(old) = previous {
                batch.delete(&target, &item.key, 0, old.chunk_count as usize);
                batch.removed.push(item.key.clone());
            }
            continue;
        }
        for (id, doc) in &docs {
            batch.lines.push_str(&json!({ "index": { "_index": target, "_id": id } }).to_string());
            batch.lines.push('\n');
            batch.lines.push_str(&doc.to_string());
            batch.lines.push('\n');
        }
        if let Some(old) = previous {
            batch.delete(&target, &item.key, docs.len(), old.chunk_count as usize);
        }
        batch.pending.push((item.key.clone(), hash, docs.len()));
        if batch.lines.len() >= BULK_BYTES {
            failed += flush(client, data, &mut batch).await?;
        }
    }
    for (key, old) in &state {
        if live.contains(key) {
            continue;
        }
        changed = true;
        batch.delete(&target, key, 0, old.chunk_count as usize);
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

#[derive(Debug, Clone)]
pub struct Match {
    pub id: String,
    pub score: f64,
}

pub async fn find(client: &Client, profile_id: &str, query: &str, limit: usize) -> AppResult<Vec<Match>> {
    let body = json!({
        "size": limit.max(1),
        "_source": ["record_id"],
        "collapse": { "field": "record_id" },
        "query": {
            "bool": {
                "filter": [{ "term": { "kind": "person" } }],
                "should": [
                    { "multi_match": { "query": query, "fields": ["name^3", "nickname^3", "relation^2", "organization", "title", "content", "addresses"], "type": "most_fields" } },
                    { "multi_match": { "query": query, "fields": ["name.prefix^2", "nickname.prefix^2", "organization.prefix"], "type": "most_fields" } },
                    { "multi_match": { "query": query, "fields": ["name^2", "nickname^2"], "fuzziness": "AUTO", "prefix_length": 1 } },
                    { "terms": { "phones": [query] } },
                    { "terms": { "emails": [query] } }
                ],
                "minimum_should_match": 1
            }
        }
    });
    let value = client.search(&alias(profile_id), body).await?;
    Ok(value
        .pointer("/hits/hits")
        .and_then(Value::as_array)
        .map(|hits| {
            hits.iter()
                .filter_map(|h| Some(Match { id: h.pointer("/_source/record_id")?.as_str()?.to_string(), score: h.get("_score").and_then(Value::as_f64).unwrap_or(0.0) }))
                .collect()
        })
        .unwrap_or_default())
}

fn fold(text: &str) -> String {
    text.chars()
        .flat_map(|c| if c == 'İ' { 'i'.to_lowercase() } else { c.to_lowercase() })
        .filter(|c| *c != '\u{307}')
        .map(|c| match c {
            'ç' => 'c',
            'ğ' => 'g',
            'ı' | 'î' | 'ì' | 'í' => 'i',
            'ö' | 'ò' | 'ó' | 'ô' => 'o',
            'ş' => 's',
            'ü' | 'û' | 'ù' | 'ú' => 'u',
            'â' | 'à' | 'á' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            other => other,
        })
        .collect()
}

pub fn find_offline(all: &[PersonRow], query: &str, limit: usize) -> Vec<Match> {
    let words: Vec<String> = fold(query).split_whitespace().map(str::to_string).collect();
    if words.is_empty() {
        return Vec::new();
    }
    let contact = |p: &PersonRow| p.contacts.iter().any(|c| matches!(c.kind.as_str(), "phone" | "email") && crate::people::same_contact(&c.kind, &c.value, query));
    let mut scored: Vec<Match> = all
        .iter()
        .filter_map(|p| {
            if contact(p) {
                return Some(Match { id: p.id.clone(), score: f64::from(u32::MAX) });
            }
            let hay = fold(&[Some(p.name.as_str()), p.nickname.as_deref(), p.relation.as_deref(), p.title.as_deref(), p.organization.as_deref(), p.description.as_deref()].into_iter().flatten().collect::<Vec<_>>().join(" "));
            let tokens: Vec<&str> = hay.split(|c: char| !c.is_alphanumeric()).filter(|t| !t.is_empty()).collect();
            let hits = words.iter().filter(|w| tokens.iter().any(|t| t.starts_with(w.as_str()))).count();
            (hits > 0).then(|| Match { id: p.id.clone(), score: hits as f64 })
        })
        .collect();
    scored.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    scored.truncate(limit);
    scored
}
