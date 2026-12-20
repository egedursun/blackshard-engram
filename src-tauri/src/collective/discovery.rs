use std::collections::HashSet;

use collective_protocol::discovery::{Doc, Meta, Source, SpecterCard, MAX_CONTENT_CHARS};
use serde_json::{json, Map, Value};

use crate::error::AppResult;
use crate::search::tags;
use crate::state::AppState;
use crate::user_data::UserData;

pub struct Built {
    pub docs: Vec<Doc>,
    pub cards: Vec<SpecterCard>,
}

pub struct Seer {
    pub id: String,
    pub legacy: bool,
    pub chosen: HashSet<u16>,
    pub hard: bool,
}

impl Seer {
    pub fn of(specter: &crate::specters::Specter) -> Self {
        Self { id: specter.id.clone(), legacy: specter.is_legacy(), chosen: specter.fields().into_iter().collect(), hard: specter.mode == Some(crate::specters::Mode::Hard) }
    }

    pub fn sees(&self, tags: &[u16], hidden: bool) -> bool {
        if self.legacy {
            return true;
        }
        if hidden || !tags.iter().any(|t| self.chosen.contains(t)) {
            return false;
        }
        !self.hard || tags.iter().all(|t| self.chosen.contains(t))
    }
}

pub fn seers_of(specters: &[&crate::specters::Specter]) -> Vec<Seer> {
    specters.iter().map(|s| Seer::of(s)).collect()
}

fn text(source: &Map<String, Value>, key: &str) -> Option<String> {
    source.get(key).and_then(Value::as_str).map(str::trim).filter(|t| !t.is_empty()).map(str::to_string)
}

fn number(source: &Map<String, Value>, key: &str) -> Option<i64> {
    source.get(key).and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
}

fn years(source: &Map<String, Value>) -> Vec<i32> {
    match source.get("event_year") {
        Some(Value::Array(items)) => items.iter().filter_map(Value::as_i64).map(|y| y as i32).collect(),
        Some(Value::Number(n)) => n.as_i64().map(|y| vec![y as i32]).unwrap_or_default(),
        _ => Vec::new(),
    }
}

fn names(source: &Map<String, Value>, key: &str) -> Vec<String> {
    match source.get(key) {
        Some(Value::Array(items)) => items.iter().filter_map(Value::as_str).map(str::to_string).collect(),
        Some(Value::String(s)) if !s.trim().is_empty() => vec![s.clone()],
        _ => Vec::new(),
    }
}

fn tag_list(source: &Map<String, Value>) -> Vec<u16> {
    source.get(tags::TAGS).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_u64).map(|t| t as u16).collect()).unwrap_or_default()
}

fn clipped(text: String) -> String {
    if text.chars().count() <= MAX_CONTENT_CHARS {
        text
    } else {
        text.chars().take(MAX_CONTENT_CHARS).collect()
    }
}

fn lang_of(index: &str) -> String {
    index.rsplit('-').next().filter(|c| collective_protocol::discovery::is_lang(c)).unwrap_or("und").to_string()
}

fn record_meta(source: &Map<String, Value>) -> Meta {
    Meta {
        kind: text(source, "kind"),
        record_id: text(source, "record_id"),
        record_key: text(source, "record_key"),
        chunk_index: number(source, "chunk_index"),
        chunk_count: number(source, "chunk_count"),
        token_count: number(source, "token_count"),
        word_count: number(source, "word_count"),
        section_code: text(source, "section_code"),
        section_title: text(source, "section_title"),
        question_group: text(source, "question_group"),
        writing_category: text(source, "writing_category"),
        writing_platform: text(source, "writing_platform"),
        writing_source: text(source, "writing_source"),
        event_date: text(source, "event_date"),
        event_end: text(source, "event_end"),
        event_precision: text(source, "event_precision"),
        event_year: years(source),
        event_time: text(source, "event_time"),
        participants: names(source, "participants"),
        origin: text(source, "origin"),
        teller_name: text(source, "teller_name"),
        teller_id: text(source, "teller_id"),
        photo_id: text(source, "photo_id"),
        photo_ids: names(source, "photo_ids"),
        photo_captions: names(source, "photo_captions"),
        owner_kind: text(source, "owner_kind"),
        taken_on: text(source, "taken_on"),
        mime: text(source, "mime"),
        updated_at: number(source, "updated_at"),
    }
}

pub fn record_doc(source_kind: Source, lang: &str, source: &Map<String, Value>, seers: &[Seer]) -> Option<Doc> {
    if source.get(crate::search::schema::KESIT).and_then(Value::as_str) == Some(crate::search::schema::AFTER) {
        return None;
    }
    let tags = tag_list(source);
    let hidden = source.get(tags::HIDDEN).and_then(Value::as_bool).unwrap_or(false);
    let specters: Vec<String> = seers.iter().filter(|s| s.sees(&tags, hidden)).map(|s| s.id.clone()).collect();
    if specters.is_empty() {
        return None;
    }
    let (title, content, caption) = match source_kind {
        Source::Photo => (None, text(source, "user_caption").unwrap_or_default(), text(source, "ai_caption")),
        _ => (text(source, "title"), text(source, "content").unwrap_or_default(), None),
    };
    if content.is_empty() && caption.is_none() {
        return None;
    }
    let mut meta = record_meta(source);
    if source_kind == Source::Photo {
        meta.kind = Some("photo".into());
    }
    Some(Doc { id: String::new(), source: source_kind, specters, lang: lang.to_string(), fields: tags, title, content: clipped(content), caption, meta }.sealed())
}

pub fn description_doc(specter: &str, lang: &str, text: &str) -> Option<Doc> {
    let doc = Doc { id: String::new(), source: Source::Description, specters: vec![specter.to_string()], lang: lang.to_string(), fields: Vec::new(), title: None, content: text.trim().to_string(), caption: None, meta: Meta::default() }.sealed();
    doc.is_sound().then_some(doc)
}

pub fn card_docs(specter: &str, lang: &str, rows: &[(u16, String)]) -> Vec<Doc> {
    let label = |field: u16| crate::engrave::schema::sections().iter().flat_map(|s| s.fields.iter()).find(|f| f.id == field).map(|f| f.label.get(crate::i18n::parse_or_default(lang)).to_string());
    rows.iter()
        .map(|(field, row)| Doc { id: String::new(), source: Source::Card, specters: vec![specter.to_string()], lang: lang.to_string(), fields: vec![*field], title: label(*field), content: clipped(row.clone()), caption: None, meta: Meta { kind: Some("card".into()), ..Meta::default() } }.sealed())
        .collect()
}

struct Scan<'a> {
    index: String,
    query: Value,
    sort: Value,
    excludes: &'a [&'a str],
    source: Source,
}

async fn scan_into(client: &crate::search::indexer::Client, scan: Scan<'_>, seers: &[Seer], docs: &mut Vec<Doc>) -> AppResult<()> {
    tags::scan(client, &scan.index, scan.query, json!({ "excludes": scan.excludes }), scan.sort, |hit| {
        let lang = lang_of(&hit.index);
        if let Some(doc) = record_doc(scan.source, &lang, &hit.source, seers) {
            docs.push(doc);
        }
    })
    .await
}

fn scans(profile: &str) -> [Scan<'static>; 3] {
    let by_record = json!([{ "record_key": "asc" }, { "chunk_index": "asc" }]);
    [
        Scan { index: crate::search::schema::text_alias(profile), query: crate::search::schema::before_only(), sort: by_record.clone(), excludes: &[tags::VECTOR], source: Source::Text },
        Scan { index: crate::search::photos::alias(profile), query: json!({ "match_all": {} }), sort: json!([{ "photo_id": "asc" }]), excludes: &[tags::VECTOR, "embedding"], source: Source::Photo },
        Scan { index: crate::search::people_index::alias(profile), query: json!({ "bool": { "filter": [{ "term": { "kind": "anecdote" } }], "must_not": [crate::search::schema::after_snapshot()] } }), sort: by_record, excludes: &[tags::VECTOR], source: Source::Anecdote },
    ]
}

struct OpenCard {
    id: String,
    text: String,
    lang: String,
    rows: crate::engrave::card::Rows,
}

pub async fn build(state: &AppState, data: &UserData) -> AppResult<Option<Built>> {
    let profile = data.profile_id.as_str();
    let (book, cards) = {
        let conn = data.conn()?;
        let book = crate::specters::load(&conn)?;
        let mut cards: Vec<OpenCard> = Vec::new();
        for specter in book.specters.iter().filter(|s| s.on) {
            let (Some(text), Some((lang, rows))) = (crate::engrave::store::specter_card(&conn, specter)?, crate::engrave::store::card_rows(&conn, specter)?) else { continue };
            cards.push(OpenCard { id: specter.id.clone(), text, lang: lang.code().to_string(), rows });
        }
        (book, cards)
    };
    let open: Vec<&crate::specters::Specter> = book.specters.iter().filter(|s| cards.iter().any(|c| c.id == s.id)).collect();
    let seers = seers_of(&open);
    let mut docs = Vec::new();
    for card in &cards {
        docs.extend(card_docs(&card.id, &card.lang, &card.rows));
        if let Some(text) = book.get(&card.id).filter(|s| s.kind == crate::specters::Kind::Custom).and_then(|s| s.description.as_deref()) {
            docs.extend(description_doc(&card.id, &card.lang, text));
        }
    }
    if !seers.is_empty() {
        let Some(client) = state.search.client() else { return Ok(None) };
        for scan in scans(profile) {
            scan_into(&client, scan, &seers, &mut docs).await?;
        }
    }
    let mut seen = HashSet::new();
    docs.retain(|d| seen.insert(d.id.clone()));
    Ok(Some(Built { docs, cards: cards.into_iter().map(|c| SpecterCard { id: c.id, text: c.text }).collect() }))
}

pub enum Unavailable {
    NeedsSync,
    BalanceOut,
}

pub fn unavailable(state: &AppState, profile: &str) -> Option<Unavailable> {
    unavailable_in(&super::load(state, profile))
}

pub fn unavailable_for(data: &UserData) -> Option<Unavailable> {
    unavailable_in(&super::load_for(data))
}

fn unavailable_in(local: &super::Local) -> Option<Unavailable> {
    if super::client::server_url().is_err() {
        return Some(Unavailable::NeedsSync);
    }
    if !local.started {
        return Some(Unavailable::NeedsSync);
    }
    matches!(local.note, Some(super::Note::BalanceOut | super::Note::KeyRotated)).then_some(Unavailable::BalanceOut)
}

fn languages() -> &'static std::sync::Mutex<Vec<String>> {
    static LANGUAGES: std::sync::OnceLock<std::sync::Mutex<Vec<String>>> = std::sync::OnceLock::new();
    LANGUAGES.get_or_init(|| std::sync::Mutex::new(Vec::new()))
}

pub fn known_languages() -> Vec<String> {
    languages().lock().map(|l| l.clone()).unwrap_or_default()
}

fn failure(fail: super::client::Fail) -> crate::error::AppError {
    use collective_protocol::ErrorCode;
    match fail {
        super::client::Fail::Api(body) if body.code == ErrorCode::RateLimited => crate::error::AppError::Validation(crate::t!("core.collective.search.rate_limited", seconds = body.retry_after_secs.unwrap_or(60))),
        super::client::Fail::Api(body) if body.code == ErrorCode::InsufficientBalance || body.code == ErrorCode::CreditKeyRotated => crate::error::AppError::Validation(crate::t!("core.collective.search.balance_out")),
        super::client::Fail::Api(body) if matches!(body.code, ErrorCode::CopyDeleted | ErrorCode::CopyRemoved | ErrorCode::UnknownId) => crate::error::AppError::Validation(crate::t!("core.collective.search.needs_sync")),
        other => crate::error::AppError::from(other),
    }
}

async fn signed<B: serde::Serialize, R: serde::de::DeserializeOwned>(state: &AppState, data: &UserData, method: reqwest::Method, path: &str, body: Option<&B>) -> AppResult<R> {
    match unavailable(state, &data.profile_id) {
        Some(Unavailable::NeedsSync) => return Err(crate::error::AppError::Validation(crate::t!("core.collective.search.needs_sync"))),
        Some(Unavailable::BalanceOut) => return Err(crate::error::AppError::Validation(crate::t!("core.collective.search.balance_out"))),
        None => {}
    }
    let key = super::sync::signing_key(state, &data.vault)?;
    let signer = super::client::Signer { id: &data.profile_id, key: &key };
    super::client::Client::new()?.signed(&signer, method, path, body).await.map_err(failure)
}

pub fn check(request: &collective_protocol::discovery::SearchRequest) -> Result<(), String> {
    use collective_protocol::discovery::{MAX_CRITERIA, MAX_RANK_TERMS};
    if request.criteria.is_empty() || request.criteria.len() > MAX_CRITERIA {
        return Err(crate::t!("core.collective.search.criteria_count", max = MAX_CRITERIA));
    }
    if request.rank.len() > MAX_RANK_TERMS {
        return Err(crate::t!("core.collective.search.rank_count", max = MAX_RANK_TERMS));
    }
    let mut criteria = Vec::with_capacity(request.criteria.len());
    for (n, text) in request.criteria.iter().enumerate() {
        criteria.push(collective_protocol::expr::parse(text).map_err(|e| crate::t!("core.collective.search.bad_criterion", n = n + 1, problem = e))?);
    }
    collective_protocol::expr::split_all(&criteria).map_err(|e| crate::t!("core.collective.search.bad_prestige", problem = e))?;
    for (n, term) in request.rank.iter().enumerate() {
        let parsed = collective_protocol::expr::parse(&term.text).map_err(|e| crate::t!("core.collective.search.bad_rank", n = n + 1, problem = e))?;
        collective_protocol::expr::ranks_by_prestige(&parsed).map_err(|e| crate::t!("core.collective.search.bad_rank", n = n + 1, problem = e))?;
    }
    Ok(())
}

pub async fn refresh_languages(state: &AppState, data: &UserData) {
    if let Ok(catalog) = signed::<(), collective_protocol::discovery::Catalog>(state, data, reqwest::Method::GET, collective_protocol::discovery::paths::CATALOG, None).await {
        if let Ok(mut known) = languages().lock() {
            *known = catalog.languages;
        }
    }
}

pub async fn search(state: &AppState, data: &UserData, request: &collective_protocol::discovery::SearchRequest) -> AppResult<collective_protocol::discovery::SearchResult> {
    check(request).map_err(crate::error::AppError::Validation)?;
    let result: collective_protocol::discovery::SearchResult = signed(state, data, reqwest::Method::POST, collective_protocol::discovery::paths::SEARCH, Some(request)).await?;
    refresh_languages(state, data).await;
    Ok(result)
}

pub async fn inspect(state: &AppState, data: &UserData, ids: Vec<String>) -> AppResult<collective_protocol::discovery::Inspected> {
    let request = collective_protocol::discovery::InspectRequest { ids };
    signed(state, data, reqwest::Method::POST, collective_protocol::discovery::paths::INSPECT, Some(&request)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::specters::{Kind, Mode, Specter};

    fn specter(id: &str, kind: Kind, fields: Vec<u16>, mode: Option<Mode>) -> Specter {
        let mut s = Specter::preset(kind);
        s.id = id.into();
        s.fields = fields;
        s.mode = mode;
        s
    }

    fn source(tags: &[u16], hidden: bool) -> Map<String, Value> {
        let mut map = json!({ "kind": "memory", "record_key": "memory:x", "content": "bahçe", "event_year": [2019, 2020], "participants": ["Ali"], "teller_id": "t1", "photo_ids": ["p1", "p2"], "photo_captions": ["Annemle"] }).as_object().unwrap().clone();
        if !tags.is_empty() {
            map.insert(tags::TAGS.into(), json!(tags));
        }
        if hidden {
            map.insert(tags::HIDDEN.into(), json!(true));
        }
        map
    }

    #[test]
    fn nothing_from_after_the_snapshot_reaches_the_discovery_index() {
        let legacy = [Seer::of(&specter("l", Kind::Legacy, Vec::new(), None))];
        let mut after = source(&[1], false);
        after.insert("kesit".into(), json!("sonra"));
        assert!(record_doc(Source::Text, "tr", &after, &legacy).is_none(), "not even Legacy publishes what the clone lived after its snapshot");
        assert!(record_doc(Source::Anecdote, "tr", &after, &legacy).is_none());
        after.insert("kesit".into(), json!("önce"));
        assert!(record_doc(Source::Text, "tr", &after, &legacy).is_some());
        assert!(record_doc(Source::Text, "tr", &source(&[1], false), &legacy).is_some(), "records indexed before the field existed are the engram");
        let [text, photos, anecdotes] = scans("p");
        let excluded = |q: &Value| q.to_string().contains(r#"{"must_not":[{"term":{"kesit":"sonra"}}]"#) || q.pointer("/bool/must_not").is_some_and(|m| m.to_string().contains(r#"{"term":{"kesit":"sonra"}}"#));
        assert!(excluded(&text.query) && excluded(&anecdotes.query), "{} {}", text.query, anecdotes.query);
        assert_eq!(anecdotes.query.pointer("/bool/filter/0/term/kind"), Some(&json!("anecdote")));
        assert!(photos.index.starts_with("bs-photos-"));
    }

    #[test]
    fn a_record_lists_exactly_the_open_specters_that_may_see_it_as_the_local_roles_do() {
        let legacy = specter("legacy", Kind::Legacy, vec![], None);
        let soft = specter("c1", Kind::Custom, vec![1, 2], Some(Mode::Soft));
        let hard = specter("c2", Kind::Custom, vec![1, 2], Some(Mode::Hard));
        let seers = seers_of(&[&legacy, &soft, &hard]);
        let doc = |tags: &[u16], hidden: bool| record_doc(Source::Text, "tr", &source(tags, hidden), &seers).map(|d| d.specters);
        assert_eq!(doc(&[1], false), Some(vec!["c1".into(), "c2".into(), "legacy".into()]));
        assert_eq!(doc(&[1, 3], false), Some(vec!["c1".into(), "legacy".into()]), "Hard hides a record with any field it didn't choose");
        assert_eq!(doc(&[3], false), Some(vec!["legacy".into()]));
        assert_eq!(doc(&[], false), Some(vec!["legacy".into()]), "an untagged record is Legacy's alone");
        assert_eq!(doc(&[1], true), Some(vec!["legacy".into()]), "a record kept out of Specters stays with Legacy");
        assert_eq!(record_doc(Source::Text, "tr", &source(&[3], false), &seers_of(&[&soft])), None, "a record no open Specter sees never leaves");
        let built = record_doc(Source::Text, "tr", &source(&[1], false), &seers).unwrap();
        assert_eq!((built.meta.event_year.clone(), built.meta.participants.clone(), built.meta.record_key.as_deref()), (vec![2019, 2020], vec!["Ali".to_string()], Some("memory:x")), "metadata travels as it is");
        assert_eq!((built.meta.teller_id.as_deref(), built.meta.photo_ids.clone(), built.meta.photo_captions.clone()), (Some("t1"), vec!["p1".to_string(), "p2".to_string()], vec!["Annemle".to_string()]));
        assert!(built.is_sound());
        assert_eq!(lang_of("bs-text-0123456789abcdef0123456789abcdef-v4-tr"), "tr");
    }

    #[test]
    fn a_photo_is_found_by_the_owners_caption_and_the_model_caption() {
        let legacy = specter("legacy", Kind::Legacy, vec![], None);
        let mut photo = json!({ "photo_id": "p", "user_caption": "Annemle deniz", "ai_caption": "Two people on a beach", "embedding": [0.1] }).as_object().unwrap().clone();
        let doc = record_doc(Source::Photo, "tr", &photo, &seers_of(&[&legacy])).unwrap();
        assert_eq!((doc.content.as_str(), doc.caption.as_deref(), doc.meta.kind.as_deref(), doc.meta.photo_id.as_deref()), ("Annemle deniz", Some("Two people on a beach"), Some("photo"), Some("p")));
        photo.remove("user_caption");
        photo.remove("ai_caption");
        assert!(record_doc(Source::Photo, "tr", &photo, &seers_of(&[&legacy])).is_none(), "a photo with no words has nothing to search");
    }

    #[test]
    fn every_card_row_is_one_document_of_one_field() {
        let docs = card_docs("expert", "tr", &[(57, "Derleyici yazar".into()), (57, "Rust".into()), (12, "İstanbul".into())]);
        assert_eq!(docs.len(), 3);
        assert!(docs.iter().all(|d| d.is_sound() && d.source == Source::Card && d.specters == vec!["expert".to_string()] && d.fields.len() == 1));
        let described = description_doc("c1", "tr", crate::specters::TEST_DESCRIPTION).expect("a Custom's description goes to the index");
        assert!(described.source == Source::Description && described.fields.is_empty() && described.specters == vec!["c1".to_string()]);
        assert!(description_doc("c1", "tr", "kısa").is_none(), "a description outside 100–300 characters never leaves");
    }
}
