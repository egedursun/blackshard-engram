use std::sync::Arc;

use serde_json::{json, Value};

use super::indexer::{self, Client};
use super::{people_index, photos, schema};
use crate::db;
use crate::testdir::TempDir;
use crate::user_data::UserData;

pub const SERVER_VAR: &str = "BLACKSHARD_TEST_OPENSEARCH_URL";

fn server() -> Option<Client> {
    let Ok(url) = std::env::var(SERVER_VAR) else {
        eprintln!("{SERVER_VAR} is not set; this OpenSearch test has nothing to talk to");
        return None;
    };
    Some(Client::new(url.trim_end_matches('/').to_string(), None).unwrap())
}

struct Profile {
    client: Client,
    data: Arc<UserData>,
    _dir: TempDir,
}

impl Profile {
    fn new(client: &Client, tag: &str) -> Self {
        let dir = TempDir::new(tag);
        let id = uuid::Uuid::new_v4().simple().to_string();
        let data = Arc::new(UserData::open(dir.path(), &id, crate::vault::Vault::for_tests(&id)).unwrap());
        Self { client: client.clone(), data, _dir: dir }
    }

    fn id(&self) -> &str {
        &self.data.profile_id
    }

    fn conn(&self) -> crate::user_data::Conn<'_> {
        self.data.conn().unwrap()
    }

    fn search(&self, index: &str, body: Value) -> Vec<Value> {
        let found = tauri::async_runtime::block_on(self.client.search(index, body)).unwrap();
        found.pointer("/hits/hits").and_then(Value::as_array).cloned().unwrap_or_default()
    }

    fn matching(&self, query: &str) -> Vec<String> {
        let mut recipe = schema::text_meta(crate::i18n::current())["guide"]["recipes"]["search"].clone();
        recipe["query"]["bool"]["must"][0]["multi_match"]["query"] = json!(query);
        recipe["_source"] = json!(["record_key"]);
        recipe["size"] = json!(50);
        let hits = self.search(&schema::text_alias(self.id()), recipe);
        let mut keys: Vec<String> = hits.iter().filter_map(|h| h.pointer("/_source/record_key").and_then(Value::as_str).map(str::to_string)).collect();
        keys.sort();
        keys.dedup();
        keys
    }

    fn sync(&self) -> indexer::SyncOutcome {
        tauri::async_runtime::block_on(indexer::sync(&self.client, &self.data, None, &|_, _| {})).unwrap()
    }
}

impl Drop for Profile {
    fn drop(&mut self) {
        let client = self.client.clone();
        let pattern = format!("bs-*-{}*", self.data.profile_id);
        tauri::async_runtime::block_on(async move {
            for (index, _) in client.indices(&pattern).await.unwrap_or_default() {
                let _ = client.delete_index(&index).await;
            }
        });
    }
}

fn when(spec: &str) -> crate::memory::When {
    crate::memory::resolve(spec, Some("1980-01-01")).unwrap()
}

#[test]
fn the_text_index_follows_every_change_and_finds_turkish_words_in_any_form() {
    let Some(client) = server() else { return };
    let elif = Profile::new(&client, "search-text");
    let memory = "c".repeat(32);
    {
        let conn = elif.conn();
        db::set_manual_text(&conn, "C01-001", "Adım Elif, İzmir'de doğdum.", 4, 1).unwrap();
        crate::memory::set_manual_text(&conn, crate::memory::Book::Memories, &memory, &when("2015-03-12"), "Babamın dükkânında son günümdü.", 4, 2).unwrap();
        let writing = crate::writing::clean(crate::writing::WritingInput { category: "mektup".into(), title: Some("Anneme".into()), platform: None, written_on: Some("1999".into()), body: "Sevgili annem, kitapları gönderiyorum.".into(), source_name: None, source_kind: None, source_format: None, links: vec![] }, Some("1980-01-01")).unwrap();
        crate::writing::insert(&conn, &"d".repeat(32), &writing, 3).unwrap();
        let talk = "e".repeat(32);
        crate::experience::store::insert(&conn, &talk, "2026-11-20", Some("19:30"), "text", None, None, 0, "ready", 4).unwrap();
        crate::experience::store::add_segment(&conn, &talk, None, None, None, "Bu hafta sonu börek yapalım.", None).unwrap();
        crate::experience::store::finish(&conn, &talk, 5).unwrap();
        db::set_manual_text(&conn, "C01-002", "   ", 0, 1).unwrap();
    }
    let first = elif.sync();
    assert_eq!((first.stats.answers, first.stats.memories, first.stats.writings, first.stats.experiences, first.failed), (1, 1, 1, 1, 0), "an empty answer is not indexed");
    assert!(first.stats.chunks >= 4 && first.stats.tokens > 0);
    assert_eq!(elif.matching("dükkan"), [format!("memory:{memory}")], "the search recipe the model is given finds a word through a circumflex and a suffix");
    assert_eq!(elif.matching("izmir"), ["answer:C01-001"], "the dotted capital İ folds like i");
    assert_eq!(elif.matching("kitap"), [format!("writing:{}", "d".repeat(32))]);
    assert_eq!(elif.matching("böreği"), [format!("experience:{}", "e".repeat(32))]);
    let index = schema::text_index(elif.id(), crate::i18n::current());
    let memory_doc = elif.search(&index, json!({ "query": { "term": { "record_key": format!("memory:{memory}") } } }));
    assert_eq!(memory_doc[0].pointer("/_source/event_year"), Some(&json!([2015])));
    assert_eq!(memory_doc[0].pointer("/_source/origin").and_then(Value::as_str), Some("typed"));
    let todo = std::sync::Mutex::new(Vec::new());
    let again = tauri::async_runtime::block_on(indexer::sync(&client, &elif.data, None, &|_, total| todo.lock().unwrap().push(total))).unwrap();
    assert_eq!(again.stats.chunks, first.stats.chunks);
    assert!(todo.lock().unwrap().iter().all(|t| *t == 0), "nothing unchanged is sent again");
    {
        let conn = elif.conn();
        crate::memory::delete(&conn, crate::memory::Book::Memories, &memory).unwrap();
        db::set_manual_text(&conn, "C01-001", "Adım Elif, Ankara'da büyüdüm.", 4, 9).unwrap();
    }
    let changed = elif.sync();
    assert_eq!((changed.stats.memories, changed.failed), (0, 0));
    assert!(elif.matching("dükkan").is_empty(), "a deleted memory leaves the index");
    assert!(elif.matching("izmir").is_empty() && elif.matching("ankara") == ["answer:C01-001"], "an edited answer replaces its old text");
    assert!(db::load_index_state(&elif.conn(), db::IndexState::Engram).unwrap().keys().all(|k| !k.starts_with("memory:")));
}

#[test]
fn each_profile_has_its_own_index_and_a_language_change_rebuilds_it() {
    let Some(client) = server() else { return };
    let elif = Profile::new(&client, "search-a");
    let mert = Profile::new(&client, "search-b");
    db::set_manual_text(&elif.conn(), "C01-001", "Elif'in gizli bahçesi", 3, 1).unwrap();
    db::set_manual_text(&mert.conn(), "C01-001", "Mert'in arabası", 2, 1).unwrap();
    elif.sync();
    mert.sync();
    assert_eq!(elif.matching("bahçe"), ["answer:C01-001"]);
    assert!(mert.matching("bahçe").is_empty(), "one profile's words never show up in another's index");
    assert_eq!(schema::profile_of_index(&schema::text_index(elif.id(), crate::i18n::Lang::Tr)), Some(elif.id()));
    let english = crate::i18n::within(crate::i18n::Lang::En, || tauri::async_runtime::block_on(indexer::sync(&client, &elif.data, None, &|_, _| {}))).unwrap();
    assert_eq!(english.stats.answers, 1);
    let indices: Vec<String> = tauri::async_runtime::block_on(client.indices(&format!("{}*", schema::text_index_prefix(elif.id())))).unwrap().into_iter().map(|(i, _)| i).collect();
    assert_eq!(indices, [schema::text_index(elif.id(), crate::i18n::Lang::En)], "the old language's index is dropped once the new one is complete");
    assert_eq!(tauri::async_runtime::block_on(client.alias_targets(&schema::text_alias(elif.id()))).unwrap(), indices);
    assert_eq!(elif.matching("bahçesi"), ["answer:C01-001"]);
}

#[test]
fn people_are_found_by_folded_names_prefixes_and_phone_numbers() {
    let Some(client) = server() else { return };
    let elif = Profile::new(&client, "search-people");
    let (ayse, cem) = {
        let conn = elif.conn();
        let ayse = crate::people::create(&conn, &crate::people::PersonInput { name: "Ayşe Yılmaz".into(), relation: Some("kardeş".into()), contacts: vec![crate::people::Contact { kind: "phone".into(), label: None, value: "+90 532 111 22 33".into() }], ..Default::default() }, "manual", 1).unwrap();
        let cem = crate::people::create(&conn, &crate::people::PersonInput { name: "Cem Karaca".into(), organization: Some("Kardeşler Ltd".into()), ..Default::default() }, "manual", 1).unwrap();
        (ayse, cem)
    };
    assert_eq!(tauri::async_runtime::block_on(people_index::sync(&client, &elif.data, None)).unwrap(), 0);
    let find = |q: &str| tauri::async_runtime::block_on(people_index::find(&client, elif.id(), q, 5)).unwrap().into_iter().map(|m| m.id).collect::<Vec<_>>();
    assert_eq!(find("ayse").first(), Some(&ayse), "ş folds to s");
    assert_eq!(find("Ayş").first(), Some(&ayse), "a prefix is enough");
    assert_eq!(find("Karaca").first(), Some(&cem));
    assert!(find("zzzzqqq").is_empty());
    crate::people::delete(&elif.conn(), &cem).unwrap();
    tauri::async_runtime::block_on(people_index::sync(&client, &elif.data, None)).unwrap();
    assert!(!find("Karaca").contains(&cem), "a deleted person leaves the index");
    let offline = people_index::find_offline(&crate::people::list(&elif.conn()).unwrap(), "AYŞE", 5);
    assert_eq!(offline.first().map(|m| m.id.clone()), Some(ayse.clone()));
    assert_eq!(people_index::find_offline(&crate::people::list(&elif.conn()).unwrap(), "0532 111 22 33", 5).first().map(|m| m.id.clone()), Some(ayse));
}

#[test]
fn captioned_photos_are_indexed_with_their_dates_and_people_photos_stay_out() {
    let Some(client) = server() else { return };
    let elif = Profile::new(&client, "search-photos");
    {
        let conn = elif.conn();
        let file = |id: &'static str, name: &'static str| db::PhotoFile { id, file_name: name, mime: "image/jpeg", byte_size: 1 };
        db::insert_standalone_photo(&conn, &file("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "a.jpg"), Some("Bodrum'da annemle"), Some("2019-08-14"), 1).unwrap();
        let person = crate::people::create(&conn, &crate::people::PersonInput { name: "Ayşe".into(), ..Default::default() }, "manual", 1).unwrap();
        db::insert_photo(&conn, &file("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "b.jpg"), "person", &person, 1, 1).unwrap();
    }
    let stats = tauri::async_runtime::block_on(photos::sync(&client, &elif.data, None)).unwrap();
    assert_eq!(stats.total, 2);
    let hits = elif.search(&photos::alias(elif.id()), json!({ "query": { "match_all": {} } }));
    assert_eq!(hits.len(), 1, "a person's portrait is not a photo of the engram");
    assert_eq!(hits[0]["_id"].as_str(), Some("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));
    db::delete_photo(&elif.conn(), "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa").unwrap();
    tauri::async_runtime::block_on(photos::sync(&client, &elif.data, None)).unwrap();
    assert!(elif.search(&photos::alias(elif.id()), json!({ "query": { "match_all": {} } })).is_empty());
}

mod fake {
    use std::collections::BTreeMap;
    use std::sync::{Arc, Mutex};

    use axum::extract::{Path, State};
    use axum::http::{header, StatusCode};
    use axum::response::IntoResponse;
    use axum::routing::{get, post, put};
    use axum::Router;
    use serde_json::{json, Value};

    #[derive(Default)]
    pub struct Cluster {
        pub indices: BTreeMap<String, String>,
        pub security: BTreeMap<String, BTreeMap<String, Value>>,
        pub calls: Vec<String>,
    }

    pub type Shared = Arc<Mutex<Cluster>>;

    fn reply(status: StatusCode, body: Value) -> impl IntoResponse {
        (status, [(header::CONTENT_TYPE, "application/json")], body.to_string())
    }

    fn matches(pattern: &str, name: &str) -> bool {
        match pattern.strip_suffix('*') {
            Some(prefix) => name.starts_with(prefix),
            None => name == pattern,
        }
    }

    async fn list(State(c): State<Shared>, Path(pattern): Path<String>) -> impl IntoResponse {
        let c = c.lock().unwrap();
        reply(StatusCode::OK, Value::Array(c.indices.iter().filter(|(n, _)| matches(&pattern, n)).map(|(n, s)| json!({ "index": n, "status": s })).collect()))
    }

    async fn open(State(c): State<Shared>, Path(index): Path<String>) -> impl IntoResponse {
        let mut c = c.lock().unwrap();
        c.calls.push(format!("open {index}"));
        c.indices.insert(index, "open".into());
        reply(StatusCode::OK, json!({ "acknowledged": true }))
    }

    async fn close(State(c): State<Shared>, Path(index): Path<String>) -> impl IntoResponse {
        let mut c = c.lock().unwrap();
        c.calls.push(format!("close {index}"));
        c.indices.insert(index, "close".into());
        reply(StatusCode::OK, json!({ "acknowledged": true }))
    }

    async fn drop_index(State(c): State<Shared>, Path(index): Path<String>) -> impl IntoResponse {
        let mut c = c.lock().unwrap();
        c.calls.push(format!("delete {index}"));
        c.indices.remove(&index);
        reply(StatusCode::OK, json!({ "acknowledged": true }))
    }

    async fn names(State(c): State<Shared>, Path(kind): Path<String>) -> impl IntoResponse {
        let c = c.lock().unwrap();
        reply(StatusCode::OK, Value::Object(c.security.get(&kind).map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect()).unwrap_or_default()))
    }

    async fn put_entity(State(c): State<Shared>, Path((kind, name)): Path<(String, String)>, body: String) -> impl IntoResponse {
        let mut c = c.lock().unwrap();
        c.calls.push(format!("put {kind}/{name}"));
        c.security.entry(kind).or_default().insert(name, serde_json::from_str(&body).unwrap_or(Value::Null));
        reply(StatusCode::OK, json!({ "status": "OK" }))
    }

    async fn delete_entity(State(c): State<Shared>, Path((kind, name)): Path<(String, String)>) -> impl IntoResponse {
        let mut c = c.lock().unwrap();
        c.calls.push(format!("delete {kind}/{name}"));
        let removed = c.security.get_mut(&kind).and_then(|m| m.remove(&name)).is_some();
        reply(if removed { StatusCode::OK } else { StatusCode::NOT_FOUND }, json!({ "message": "gone" }))
    }

    pub fn start(cluster: Cluster) -> (String, Shared) {
        let shared: Shared = Arc::new(Mutex::new(cluster));
        let app = Router::new()
            .route("/_cat/indices/{pattern}", get(list))
            .route("/{index}/_open", post(open))
            .route("/{index}/_close", post(close))
            .route("/{index}", axum::routing::delete(drop_index))
            .route("/_plugins/_security/api/{kind}", get(names))
            .route("/_plugins/_security/api/{kind}/{name}", put(put_entity).delete(delete_entity))
            .with_state(Arc::clone(&shared));
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tauri::async_runtime::spawn(async move {
            let listener = tokio::net::TcpListener::from_std(listener).unwrap();
            let _ = axum::serve(listener, app).await;
        });
        (base, shared)
    }
}

const A: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const B: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const C: &str = "cccccccccccccccccccccccccccccccc";

#[test]
fn only_the_open_profiles_indices_stay_open_and_an_unknown_profiles_are_deleted() {
    let mut cluster = fake::Cluster::default();
    for (name, status) in [(format!("bs-text-{A}-v4-tr"), "open"), (format!("bs-photos-{A}-v1-tr"), "close"), (format!("bs-text-{B}-v4-tr"), "open"), (format!("bs-people-{C}-v1-en"), "open"), ("bs-unrelated".to_string(), "open")] {
        cluster.indices.insert(name, status.into());
    }
    let (base, shared) = fake::start(cluster);
    let client = Client::new(base, None).unwrap();
    let service = super::Service::default();
    let _ = service.0.profiles.set(Arc::new(|| Some(vec![A.to_string(), B.to_string()])));
    tauri::async_runtime::block_on(service.isolate(&client, vec![A.to_string()])).unwrap();
    let state = shared.lock().unwrap().indices.clone();
    assert_eq!(state.get(&format!("bs-photos-{A}-v1-tr")).map(String::as_str), Some("open"), "the open profile's closed index is opened");
    assert_eq!(state.get(&format!("bs-text-{B}-v4-tr")).map(String::as_str), Some("close"), "a locked profile's index is closed");
    assert!(!state.contains_key(&format!("bs-people-{C}-v1-en")), "an index of a deleted profile is removed");
    assert_eq!(state.get("bs-unrelated").map(String::as_str), Some("open"), "an index that is not a profile's is left alone");
    let before = shared.lock().unwrap().calls.len();
    tauri::async_runtime::block_on(service.isolate(&client, vec![A.to_string()])).unwrap();
    assert_eq!(shared.lock().unwrap().calls.len(), before, "nothing is repeated while the open set is the same");
    service.profiles_changed();
    tauri::async_runtime::block_on(service.isolate(&client, vec![A.to_string(), B.to_string()])).unwrap();
    assert_eq!(shared.lock().unwrap().indices.get(&format!("bs-text-{B}-v4-tr")).map(String::as_str), Some("open"), "unlocking a profile opens its index again");
}

#[test]
fn each_profile_user_reads_only_its_own_indices_and_strangers_are_revoked() {
    let mut cluster = fake::Cluster::default();
    cluster.security.entry("roles".into()).or_default().insert("all_access".into(), json!({}));
    cluster.security.entry("internalusers".into()).or_default().insert("blackshard".into(), json!({}));
    let (base, shared) = fake::start(cluster);
    let client = Client::new(base, None).unwrap();
    let rt = |f: std::pin::Pin<Box<dyn std::future::Future<Output = crate::error::AppResult<()>> + Send + '_>>| tauri::async_runtime::block_on(f).unwrap();
    let a = tauri::async_runtime::block_on(super::scopes::grant(&client, A)).unwrap();
    let b = tauri::async_runtime::block_on(super::scopes::grant(&client, B)).unwrap();
    assert_eq!(a.user, format!("bs-{A}"));
    assert_ne!(a.password, b.password);
    let role = shared.lock().unwrap().security["roles"][&format!("bs-{A}")].clone();
    let patterns: Vec<String> = role["index_permissions"][0]["index_patterns"].as_array().unwrap().iter().map(|p| p.as_str().unwrap().to_string()).collect();
    assert!(patterns.iter().all(|p| p.contains(A)) && patterns.len() == 4, "a profile's user reaches only its own indices: {patterns:?}");
    assert!(!patterns.iter().any(|p| p.contains("agent")), "what others sent the clone is not readable through memory search");
    let actions = role["index_permissions"][0]["allowed_actions"].to_string();
    assert!(!actions.contains("write") && !actions.contains("delete"), "read only: {actions}");
    let specter = crate::specters::Specter { id: "s1".into(), fields: vec![1, 2], ..crate::specters::Specter::preset(crate::specters::Kind::Custom) };
    rt(Box::pin(super::scopes::grant_specters(&client, B, &crate::specters::Book { specters: vec![specter], ..Default::default() })));
    assert!(shared.lock().unwrap().security["roles"].contains_key(&super::scopes::specter_role_name(B, "s1")));
    rt(Box::pin(super::scopes::revoke_others(&client, &[A.to_string()])));
    let security = shared.lock().unwrap().security.clone();
    assert!(security["roles"].contains_key(&format!("bs-{A}")) && security["roles"].contains_key("all_access"));
    assert!(!security["roles"].keys().any(|k| k.contains(B)), "a closed profile keeps no role");
    assert!(!security["internalusers"].contains_key(&format!("bs-{B}")) && security["internalusers"].contains_key("blackshard"), "the node's own user is never touched");
    rt(Box::pin(super::scopes::revoke(&client, A)));
    let security = shared.lock().unwrap().security.clone();
    assert!(!security.values().any(|m| m.keys().any(|k| k.contains(A))));
    rt(Box::pin(super::scopes::revoke(&client, A)));
}

#[test]
fn the_service_syncs_an_open_profile_and_shows_its_numbers_only_on_its_own_screen() {
    let Some(client) = server() else { return };
    let elif = Profile::new(&client, "search-service");
    db::set_manual_text(&elif.conn(), "C01-001", "Adım Elif.", 2, 1).unwrap();
    crate::people::create(&elif.conn(), &crate::people::PersonInput { name: "Ayşe".into(), ..Default::default() }, "manual", 1).unwrap();
    let service = super::Service::default();
    service.open_profile(Arc::clone(&elif.data), crate::i18n::Lang::Tr);
    assert!(service.is_open(elif.id()));
    service.set_active(Some(Arc::clone(&elif.data)));
    let scope = service.scope(elif.id()).unwrap();
    tauri::async_runtime::block_on(service.sync_scope(&client, &scope));
    let shown = service.status();
    assert_eq!(shown.stats.as_ref().map(|s| s.answers), Some(1));
    assert!(shown.last_sync_at.is_some() && !shown.syncing && shown.failed_records == 0);
    assert!(scope.mcp_url().is_none(), "no memory server is started without a running node");
    assert!(service.mcp_url_for(elif.id()).is_none() && service.memory_tools_for(elif.id()).is_none(), "nothing is offered before the node is ready");
    let stranger = "f".repeat(32);
    assert!(service.status_for(Some(&stranger)).stats.is_none(), "another profile sees none of these numbers");
    service.set_active(None);
    assert!(service.status().stats.is_none(), "leaving the screen clears what it showed");
    assert_eq!(service.status_for(Some(elif.id())).stats.map(|s| s.answers), Some(1), "a profile in the background keeps its last numbers");
    service.set_profile_lang(elif.id(), crate::i18n::Lang::En);
    assert_eq!(scope.lang(), crate::i18n::Lang::En);
    service.close_profile(elif.id());
    assert!(!service.is_open(elif.id()) && service.scope(elif.id()).is_none() && scope.closed());
    service.retry();
    service.poke();
    service.agent_changed();
    service.media_changed();
    assert_eq!(service.status().phase, super::Phase::Idle);
    assert!(service.base_url().is_none() && service.client().is_none() && service.java().is_none());
    assert!(tauri::async_runtime::block_on(service.sync_agent_for(&elif.data)).is_err(), "the clone's memory cannot be synced before the node is ready");
}

#[test]
fn chunk_tags_follow_the_nearest_examples_and_records_pass_theirs_to_attached_items() {
    let Some(client) = server() else { return };
    let elif = Profile::new(&client, "search-tags");
    let order = crate::tagging::question_order();
    let first = order[0].id.clone();
    db::set_manual_text(&elif.conn(), &first, "İlk cevabım.", 2, 1).unwrap();
    crate::memory::set_manual_text(&elif.conn(), crate::memory::Book::Memories, &"c".repeat(32), &when("2015"), "Bir anı.", 2, 1).unwrap();
    elif.sync();
    let index = schema::text_alias(elif.id());
    let vector = |step: usize| {
        let angle = step as f32 * std::f32::consts::PI / 8000.0;
        let mut v = vec![0f32; crate::tagging::DIM];
        v[0] = angle.cos();
        v[1] = angle.sin();
        v
    };
    let mut lines = String::new();
    super::tags::scan(&client, &index, json!({ "match_all": {} }), json!(true), json!([{ "record_key": "asc" }, { "chunk_index": "asc" }]), |hit| {
        let mut doc = hit.source;
        super::tags::put(&mut doc, &[], Some(&vector(0)));
        lines.push_str(&json!({ "index": { "_index": hit.index, "_id": hit.id } }).to_string());
        lines.push('\n');
        lines.push_str(&Value::Object(doc).to_string());
        lines.push('\n');
    })
    .let_it();
    assert!(tauri::async_runtime::block_on(client.bulk_checked(&lines)).unwrap().is_empty());
    tauri::async_runtime::block_on(client.refresh(&index)).unwrap();
    let answers = tauri::async_runtime::block_on(super::tags::answer_vectors(&client, &index)).unwrap();
    assert_eq!(answers.keys().collect::<Vec<_>>(), [&first], "only answers stand as examples");
    let questions: Vec<Vec<f32>> = (0..order.len()).map(vector).collect();
    let examples = crate::tagging::Examples::build(&questions, &answers);
    let job = || super::tags::Retag { index: index.clone(), query: json!({ "bool": { "must_not": [{ "term": { "kind": "answer" } }] } }), sort: json!([{ "record_key": "asc" }, { "chunk_index": "asc" }]), records: None };
    assert_eq!(tauri::async_runtime::block_on(super::tags::retag(&client, job(), &examples)).unwrap(), 1, "the memory gets tags from its nearest examples");
    assert_eq!(tauri::async_runtime::block_on(super::tags::retag(&client, job(), &examples)).unwrap(), 0, "tags already right are not written again");
    let records = tauri::async_runtime::block_on(super::tags::record_tags(&client, &super::tags::record_indices(elif.id()))).unwrap();
    let memory_tags = records.get(&format!("memory:{}", "c".repeat(32))).cloned().unwrap_or_default();
    assert!(!memory_tags.is_empty() && memory_tags.windows(2).all(|w| w[0] < w[1]));
    assert_eq!(super::tags::inherited(Some(&format!("memory:{}", "c".repeat(32))), &records), memory_tags);
    assert!(super::tags::inherited(None, &records).is_empty());
    let generation = super::tags::generation(&elif.conn()).unwrap();
    super::tags::bump(&elif.conn()).unwrap();
    assert_ne!(super::tags::generation(&elif.conn()).unwrap(), generation);
    assert_ne!(super::tags::digest(&records, "a"), super::tags::digest(&records, "b"), "a new tagging generation invalidates the stored digest");
    assert_eq!(super::tags::digest(&records, "a"), super::tags::digest(&records.clone(), "a"));
}

trait LetIt {
    fn let_it(self);
}

impl<F: std::future::Future<Output = crate::error::AppResult<()>>> LetIt for F {
    fn let_it(self) {
        tauri::async_runtime::block_on(self).unwrap();
    }
}
