use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};

use super::bridge::Bridge;
use super::secure::Credentials;
use super::{indexer, photo_mcp, Service};
use crate::error::AppResult;
use crate::user_data::UserData;

pub struct Scope {
    pub data: Arc<UserData>,
    lang: std::sync::atomic::AtomicU8,
    bridge: Mutex<Option<Arc<Bridge>>>,
    server: Mutex<Option<photo_mcp::Running>>,
    provisioning: tokio::sync::Mutex<()>,
    closed: AtomicBool,
}

impl Scope {
    pub fn new(data: Arc<UserData>, lang: crate::i18n::Lang) -> Self {
        Self { data, lang: std::sync::atomic::AtomicU8::new(lang.index() as u8), bridge: Mutex::new(None), server: Mutex::new(None), provisioning: tokio::sync::Mutex::new(()), closed: AtomicBool::new(false) }
    }

    pub fn lang(&self) -> crate::i18n::Lang {
        crate::i18n::Lang::ALL.get(self.lang.load(Ordering::Relaxed) as usize).copied().unwrap_or(crate::i18n::DEFAULT)
    }

    pub fn close_bridge(&self) {
        if let Ok(mut bridge) = self.bridge.lock() {
            bridge.take();
        }
    }

    pub fn profile_id(&self) -> &str {
        &self.data.profile_id
    }

    pub fn bridge(&self) -> Option<Arc<Bridge>> {
        self.bridge.lock().ok()?.as_ref().filter(|b| b.alive()).map(Arc::clone)
    }

    pub fn mcp_url(&self) -> Option<String> {
        self.server.lock().ok()?.as_ref().map(photo_mcp::Running::url)
    }

    pub fn mcp_url_as(&self, caller: &crate::agent::Caller) -> Option<String> {
        self.server.lock().ok()?.as_ref().map(|r| r.url_for(caller))
    }

    pub fn close(&self) {
        self.closed.store(true, Ordering::SeqCst);
        if let Some(server) = self.server.lock().ok().and_then(|mut s| s.take()) {
            server.stop();
        }
        if let Ok(mut bridge) = self.bridge.lock() {
            bridge.take();
        }
    }

    pub fn closed(&self) -> bool {
        self.closed.load(Ordering::SeqCst)
    }
}

pub struct ScopeBackend {
    service: Service,
    scope: Arc<Scope>,
}

impl ScopeBackend {
    pub fn new(service: Service, scope: Arc<Scope>) -> Self {
        Self { service, scope }
    }
}

impl photo_mcp::PhotoBackend for ScopeBackend {
    fn active_data(&self) -> Option<Arc<UserData>> {
        (!self.scope.closed()).then(|| Arc::clone(&self.scope.data))
    }
    fn client(&self) -> Option<indexer::Client> {
        self.service.client()
    }
    fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Arc<crate::vision::Embedder>, String>> + Send + '_>> {
        Box::pin(self.service.ready_embedder())
    }
    fn bridge(&self) -> Option<Arc<Bridge>> {
        if self.scope.closed() {
            return None;
        }
        self.scope.bridge()
    }
}

pub enum Item<'a> {
    Media(&'a str),
}

pub fn user(profile_id: &str) -> String {
    format!("bs-{profile_id}")
}

pub fn index_patterns(profile_id: &str) -> [String; 4] {
    [format!("bs-text-{profile_id}*"), format!("bs-photos-{profile_id}*"), format!("bs-media-{profile_id}*"), format!("bs-people-{profile_id}*")]
}

pub fn role(profile_id: &str) -> Value {
    json!({
        "description": "BlackShard: one person's memory, read-only",
        "cluster_permissions": ["cluster:monitor/health", "cluster:monitor/state", "cluster:monitor/main", "indices:data/read/msearch", "indices:data/read/scroll", "indices:data/read/scroll/clear"],
        "index_permissions": [{
            "index_patterns": index_patterns(profile_id),
            "allowed_actions": ["read", "indices:admin/mappings/get", "indices:admin/get", "indices:admin/aliases/get", "indices:monitor/settings/get", "indices:monitor/stats"]
        }]
    })
}

fn is_profile_user(name: &str) -> bool {
    name.strip_prefix("bs-").is_some_and(crate::profiles::is_valid_id)
}

pub const HIDDEN_FIELDS: [&str; 3] = ["~phones", "~emails", "~addresses"];

pub fn specter_role_name(profile_id: &str, specter_id: &str) -> String {
    format!("bs-{profile_id}-{specter_id}")
}

fn profile_of_specter_role(name: &str) -> Option<&str> {
    let rest = name.strip_prefix("bs-")?;
    let (profile, specter) = rest.split_once('-')?;
    (crate::profiles::is_valid_id(profile) && !specter.is_empty()).then_some(profile)
}

pub fn specter_filter(specter: &crate::specters::Specter) -> Value {
    if specter.is_legacy() {
        return super::schema::before_only();
    }
    let chosen: Vec<u16> = specter.fields();
    let mut query = json!({ "bool": { "filter": [{ "terms": { "tags": chosen } }], "must_not": [{ "term": { "hidden": true } }, super::schema::after_snapshot()] } });
    if specter.mode == Some(crate::specters::Mode::Hard) {
        let all: Vec<u16> = crate::specters::Specter { kind: crate::specters::Kind::Legacy, ..specter.clone() }.fields();
        let others: Vec<u16> = all.into_iter().filter(|id| !chosen.contains(id)).collect();
        if !others.is_empty() {
            query["bool"]["must_not"].as_array_mut().expect("must_not").push(json!({ "terms": { "tags": others } }));
        }
    }
    query
}

pub fn specter_role(profile_id: &str, specter: &crate::specters::Specter) -> Value {
    let mut permission = json!({
        "index_patterns": index_patterns(profile_id),
        "allowed_actions": ["read", "indices:admin/mappings/get", "indices:admin/get", "indices:admin/aliases/get", "indices:monitor/settings/get", "indices:monitor/stats"],
        "fls": HIDDEN_FIELDS
    });
    permission["dls"] = json!(specter_filter(specter).to_string());
    json!({
        "description": "BlackShard: what one Specter may see, read-only",
        "cluster_permissions": ["cluster:monitor/health", "cluster:monitor/state", "cluster:monitor/main", "indices:data/read/msearch", "indices:data/read/scroll", "indices:data/read/scroll/clear"],
        "index_permissions": [permission]
    })
}

pub fn after_role_name(profile_id: &str) -> String {
    format!("bs-{profile_id}-sonra")
}

pub fn after_role(profile_id: &str) -> Value {
    let own = json!({ "bool": { "filter": [super::schema::after_snapshot(), { "term": { "speaker": "${attr.internal.speaker}" } }] } });
    json!({
        "description": "BlackShard: what one caller lived with the clone after its snapshot, read-only",
        "cluster_permissions": ["cluster:monitor/health", "cluster:monitor/state", "cluster:monitor/main", "indices:data/read/msearch", "indices:data/read/scroll", "indices:data/read/scroll/clear"],
        "index_permissions": [{
            "index_patterns": [format!("bs-text-{profile_id}*"), format!("bs-people-{profile_id}*")],
            "allowed_actions": ["read", "indices:admin/mappings/get", "indices:admin/get", "indices:admin/aliases/get", "indices:monitor/settings/get", "indices:monitor/stats"],
            "fls": HIDDEN_FIELDS,
            "dls": own.to_string()
        }]
    })
}

pub async fn grant_specters(client: &indexer::Client, profile_id: &str, book: &crate::specters::Book) -> AppResult<()> {
    let mut wanted: Vec<String> = book.specters.iter().map(|s| specter_role_name(profile_id, &s.id)).collect();
    let after = after_role_name(profile_id);
    client.security_put(&format!("roles/{after}"), after_role(profile_id)).await?;
    client.security_put(&format!("rolesmapping/{after}"), json!({ "backend_roles": [after.clone()] })).await?;
    wanted.push(after);
    for specter in &book.specters {
        let name = specter_role_name(profile_id, &specter.id);
        client.security_put(&format!("roles/{name}"), specter_role(profile_id, specter)).await?;
        client.security_put(&format!("rolesmapping/{name}"), json!({ "backend_roles": [name] })).await?;
    }
    for name in client.security_names("roles").await? {
        if profile_of_specter_role(&name) == Some(profile_id) && !wanted.contains(&name) && !name.contains("-as-") {
            client.security_delete(&format!("rolesmapping/{name}")).await?;
            client.security_delete(&format!("roles/{name}")).await?;
        }
    }
    Ok(())
}

async fn grant_specters_of(client: &indexer::Client, scope: &Scope) -> AppResult<()> {
    let data = Arc::clone(&scope.data);
    let book = tokio::task::spawn_blocking(move || crate::specters::load(&*data.conn()?)).await.map_err(|e| crate::error::AppError::Internal(e.to_string()))??;
    grant_specters(client, scope.profile_id(), &book).await
}

fn specter_selection(specter_ids: &[String]) -> Vec<&str> {
    let mut ids: Vec<&str> = specter_ids.iter().map(String::as_str).collect();
    ids.sort_unstable();
    ids.dedup();
    ids
}

pub(crate) fn specter_user_name(profile_id: &str, specter_ids: &[String]) -> String {
    specter_user_name_as(profile_id, specter_ids, None)
}

pub(crate) fn specter_user_name_as(profile_id: &str, specter_ids: &[String], caller: Option<&str>) -> String {
    let mut seed = specter_selection(specter_ids).join(",");
    if let Some(caller) = caller {
        seed.push('|');
        seed.push_str(caller);
    }
    format!("bs-{profile_id}-as-{}", &hex::encode(<sha2::Sha256 as sha2::Digest>::digest(seed.as_bytes()))[..16])
}

pub fn specter_user_body(profile_id: &str, specter_ids: &[String], caller: Option<&str>, password: &str) -> Value {
    let mut roles: Vec<String> = specter_selection(specter_ids).iter().map(|id| specter_role_name(profile_id, id)).collect();
    let mut body = json!({ "password": password, "description": "BlackShard Specter" });
    if let Some(caller) = caller {
        roles.push(after_role_name(profile_id));
        body["attributes"] = json!({ "speaker": caller });
    }
    body["backend_roles"] = json!(roles);
    body
}

pub async fn specter_user(client: &indexer::Client, profile_id: &str, specter_ids: &[String], caller: Option<&str>) -> AppResult<Credentials> {
    let name = specter_user_name_as(profile_id, specter_ids, caller);
    let credentials = Credentials { user: name.clone(), password: super::secure::generate_password() };
    client.security_put(&format!("internalusers/{name}"), specter_user_body(profile_id, specter_ids, caller, &credentials.password)).await?;
    Ok(credentials)
}

pub async fn grant(client: &indexer::Client, profile_id: &str) -> AppResult<Credentials> {
    let name = user(profile_id);
    let credentials = Credentials { user: name.clone(), password: super::secure::generate_password() };
    client.security_put(&format!("roles/{name}"), role(profile_id)).await?;
    client.security_put(&format!("internalusers/{name}"), json!({ "password": credentials.password, "backend_roles": [], "description": "BlackShard" })).await?;
    client.security_put(&format!("rolesmapping/{name}"), json!({ "users": [name] })).await?;
    Ok(credentials)
}

pub async fn revoke(client: &indexer::Client, profile_id: &str) -> AppResult<()> {
    let name = user(profile_id);
    client.security_delete(&format!("rolesmapping/{name}")).await?;
    client.security_delete(&format!("internalusers/{name}")).await?;
    client.security_delete(&format!("roles/{name}")).await?;
    for kind in ["internalusers", "rolesmapping", "roles"] {
        for name in client.security_names(kind).await? {
            if profile_of_specter_role(&name) == Some(profile_id) {
                client.security_delete(&format!("{kind}/{name}")).await?;
            }
        }
    }
    Ok(())
}

pub async fn revoke_others(client: &indexer::Client, keep: &[String]) -> AppResult<()> {
    for kind in ["internalusers", "rolesmapping", "roles"] {
        for name in client.security_names(kind).await? {
            let owner = if is_profile_user(&name) { name.strip_prefix("bs-") } else { profile_of_specter_role(&name) };
            if owner.is_some_and(|o| !keep.iter().any(|k| k == o)) {
                client.security_delete(&format!("{kind}/{name}")).await?;
            }
        }
    }
    Ok(())
}

impl Service {
    pub fn open_profile(&self, data: Arc<UserData>, lang: crate::i18n::Lang) {
        if let Ok(mut scopes) = self.0.scopes.lock() {
            scopes.entry(data.profile_id.clone()).or_insert_with(|| Arc::new(Scope::new(data, lang)));
        }
        self.invalidate_isolation();
    }

    pub fn set_profile_lang(&self, profile_id: &str, lang: crate::i18n::Lang) {
        if let Some(scope) = self.scope(profile_id) {
            scope.lang.store(lang.index() as u8, Ordering::Relaxed);
        }
    }

    pub fn close_profile(&self, profile_id: &str) {
        let removed = self.0.scopes.lock().ok().and_then(|mut scopes| scopes.remove(profile_id));
        if let Some(scope) = removed {
            scope.close();
        }
        if let Ok(mut users) = self.0.specter_users.lock() {
            let prefix = format!("bs-{profile_id}-as-");
            users.retain(|name, _| !name.starts_with(&prefix));
        }
        {
            let service = self.clone();
            let profile = profile_id.to_string();
            tauri::async_runtime::spawn(async move { service.release_specter_scopes(&profile).await });
        }
        self.invalidate_isolation();
        if let (Some(client), true) = (self.client(), self.status().phase == super::Phase::Ready) {
            let profile_id = profile_id.to_string();
            tauri::async_runtime::spawn(async move {
                let _ = revoke(&client, &profile_id).await;
            });
        }
    }

    pub fn scopes(&self) -> Vec<Arc<Scope>> {
        self.0.scopes.lock().map(|s| s.values().map(Arc::clone).collect()).unwrap_or_default()
    }

    pub fn scope(&self, profile_id: &str) -> Option<Arc<Scope>> {
        self.0.scopes.lock().ok()?.get(profile_id).map(Arc::clone)
    }

    pub fn is_open(&self, profile_id: &str) -> bool {
        self.scope(profile_id).is_some_and(|s| !s.closed())
    }

    pub fn memory_tools_for(&self, profile_id: &str) -> Option<photo_mcp::PhotoTools> {
        if self.status().phase != super::Phase::Ready {
            return None;
        }
        let scope = self.scope(profile_id)?;
        let backend: Arc<dyn photo_mcp::PhotoBackend> = Arc::new(ScopeBackend::new(self.clone(), scope));
        Some(photo_mcp::PhotoTools::new(backend))
    }

    pub fn mcp_url_for(&self, profile_id: &str) -> Option<String> {
        if self.status().phase != super::Phase::Ready {
            return None;
        }
        self.scope(profile_id)?.mcp_url()
    }

    pub fn mcp_url_as(&self, profile_id: &str, caller: &crate::agent::Caller) -> Option<String> {
        if self.status().phase != super::Phase::Ready {
            return None;
        }
        self.scope(profile_id)?.mcp_url_as(caller)
    }

    pub(crate) async fn specter_client(&self, profile_id: &str, specters: &[String]) -> AppResult<Option<indexer::Client>> {
        self.specter_client_as(profile_id, specters, None).await
    }

    pub(crate) async fn specter_client_as(&self, profile_id: &str, specters: &[String], caller: Option<&str>) -> AppResult<Option<indexer::Client>> {
        let (Some(credentials), Some(base)) = (self.specter_credentials_as(profile_id, specters, caller).await?, self.base_url()) else { return Ok(None) };
        indexer::Client::new(base, Some(credentials)).map(Some)
    }

    #[cfg(test)]
    pub(super) async fn specter_credentials(&self, profile_id: &str, specters: &[String]) -> AppResult<Option<Credentials>> {
        self.specter_credentials_as(profile_id, specters, None).await
    }

    pub(super) async fn specter_credentials_as(&self, profile_id: &str, specters: &[String], caller: Option<&str>) -> AppResult<Option<Credentials>> {
        let Some(admin) = self.client() else { return Ok(None) };
        let name = specter_user_name_as(profile_id, specters, caller);
        let cached = self.0.specter_users.lock().ok().and_then(|users| users.get(&name).cloned());
        let credentials = match cached {
            Some(c) => c,
            None => {
                let made = specter_user(&admin, profile_id, specters, caller).await?;
                if let Ok(mut users) = self.0.specter_users.lock() {
                    users.insert(name, made.clone());
                }
                made
            }
        };
        Ok(Some(credentials))
    }

    pub async fn visible_to(&self, profile_id: &str, specters: &[String], item: Item<'_>) -> AppResult<bool> {
        let Some(client) = self.specter_client(profile_id, specters).await? else { return Ok(false) };
        let (indices, query) = match item {
            Item::Media(id) => (format!("bs-media-{profile_id}"), json!({ "term": { "media_id": id } })),
        };
        let found = client.search_lenient(&indices, json!({ "size": 0, "track_total_hits": true, "query": query })).await?;
        Ok(found.pointer("/hits/total/value").and_then(Value::as_u64).unwrap_or(0) > 0)
    }

    pub async fn specter_archive(&self, profile_id: &str, specters: &[String], lang: crate::i18n::Lang, people_on: bool) -> AppResult<String> {
        let Some(client) = self.specter_client(profile_id, specters).await? else { return Ok(String::new()) };
        let text = client
            .search_lenient(
                &super::schema::text_alias(profile_id),
                json!({ "size": 0, "aggs": { "kinds": { "terms": { "field": "kind" }, "aggs": { "records": { "cardinality": { "field": "record_id" } } } }, "memories": { "filter": { "term": { "kind": "memory" } }, "aggs": { "first": { "min": { "field": "event_year" } }, "last": { "max": { "field": "event_year" } } } } } }),
            )
            .await?;
        let records = |found: &Value, kind: &str| -> i64 {
            found.pointer("/aggregations/kinds/buckets").and_then(Value::as_array).into_iter().flatten().find(|b| b["key"] == kind).and_then(|b| b.pointer("/records/value")).and_then(Value::as_i64).unwrap_or(0)
        };
        let year = |key: &str| text.pointer(&format!("/aggregations/memories/{key}/value")).and_then(Value::as_f64).map(|y| (y as i64).to_string());
        let photos = client.search_lenient(&super::photos::alias(profile_id), json!({ "size": 0, "track_total_hits": true })).await?;
        let people = if people_on {
            let found = client.search_lenient(&super::people_index::alias(profile_id), json!({ "size": 0, "aggs": { "kinds": { "terms": { "field": "kind" }, "aggs": { "records": { "cardinality": { "field": "record_id" } } } } } })).await?;
            Some((records(&found, "person"), records(&found, "anecdote")))
        } else {
            None
        };
        let archive = crate::chat::Archive {
            answers: records(&text, "answer"),
            memories: records(&text, "memory"),
            first: year("first"),
            last: year("last"),
            writings: records(&text, "writing"),
            experiences: records(&text, "experience"),
            photos: photos.pointer("/hits/total/value").and_then(Value::as_i64).unwrap_or(0),
            people,
        };
        Ok(crate::chat::archive_text(lang, &archive))
    }

    pub async fn grant_specters_now(&self, profile_id: &str) -> AppResult<()> {
        let (Some(scope), Some(client)) = (self.scope(profile_id), self.client()) else { return Err(crate::error::AppError::Model(crate::t!("core.engrave.search_unavailable"))) };
        let _serial = scope.provisioning.lock().await;
        grant_specters_of(&client, &scope).await
    }

    pub fn specters_changed(&self, profile_id: &str) {
        let Some(scope) = self.scope(profile_id) else { return };
        let service = self.clone();
        tokio::spawn(async move {
            let _serial = scope.provisioning.lock().await;
            if let Some(client) = service.client() {
                let _ = grant_specters_of(&client, &scope).await;
            }
        });
    }

    pub(super) async fn provision(&self, scope: &Arc<Scope>) -> AppResult<()> {
        let _serial = scope.provisioning.lock().await;
        if scope.closed() {
            return Ok(());
        }
        if let Some(client) = self.client() {
            grant_specters_of(&client, scope).await?;
        }
        if scope.bridge().is_none() {
            let (Some(client), Some(paths), Some(port)) = (self.client(), self.paths(), self.http_port()) else { return Ok(()) };
            let credentials = grant(&client, scope.profile_id()).await?;
            let bridge = super::node::start_bridge(&paths, port, scope.profile_id(), &credentials).await?;
            if scope.closed() {
                return Ok(());
            }
            if let Ok(mut slot) = scope.bridge.lock() {
                *slot = Some(Arc::new(bridge));
            }
        }
        let missing = scope.server.lock().map(|s| s.is_none()).unwrap_or(false);
        if missing {
            let backend: Arc<dyn photo_mcp::PhotoBackend> = Arc::new(ScopeBackend::new(self.clone(), Arc::clone(scope)));
            let running = photo_mcp::serve(backend).await.map_err(|e| crate::error::AppError::Model(crate::t!("core.search.photo_server_failed", detail = e)))?;
            if scope.closed() {
                running.stop();
                return Ok(());
            }
            if let Ok(mut slot) = scope.server.lock() {
                *slot = Some(running);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_specter_role_keeps_the_life_after_the_snapshot_out() {
        let id = "0123456789abcdef0123456789abcdef";
        for kind in [crate::specters::Kind::Legacy, crate::specters::Kind::Expert, crate::specters::Kind::Custom] {
            let mut specter = crate::specters::Specter::preset(kind);
            specter.fields = vec![1];
            let role = specter_role(id, &specter);
            let dls: Value = serde_json::from_str(role["index_permissions"][0]["dls"].as_str().expect("every Specter role has a document filter")).unwrap();
            let must_not = dls.pointer("/bool/must_not").and_then(Value::as_array).unwrap();
            assert!(must_not.contains(&json!({ "term": { "kesit": "sonra" } })), "{kind:?}: {dls}");
            assert_eq!(role["index_permissions"][0]["fls"], json!(HIDDEN_FIELDS));
        }
        let legacy: Value = serde_json::from_str(specter_role(id, &crate::specters::Specter::preset(crate::specters::Kind::Legacy))["index_permissions"][0]["dls"].as_str().unwrap()).unwrap();
        assert!(legacy.pointer("/bool/filter").is_none(), "Legacy still has no field filter: {legacy}");
    }

    #[test]
    fn a_caller_gets_their_own_user_whose_extra_role_opens_only_what_they_lived_with_the_clone() {
        let id = "0123456789abcdef0123456789abcdef";
        let selection = vec!["expert".to_string()];
        let caller = "a1".repeat(16);
        assert_ne!(specter_user_name_as(id, &selection, Some(&caller)), specter_user_name(id, &selection), "each caller is their own user");
        assert_ne!(specter_user_name_as(id, &selection, Some(&caller)), specter_user_name_as(id, &selection, Some(&"b2".repeat(16))));
        assert_eq!(specter_user_name_as(id, &selection, None), specter_user_name(id, &selection));
        let body = specter_user_body(id, &selection, Some(&caller), "pw");
        assert_eq!(body["backend_roles"], json!([specter_role_name(id, "expert"), after_role_name(id)]));
        assert_eq!(body["attributes"]["speaker"], json!(caller));
        let plain = specter_user_body(id, &selection, None, "pw");
        assert!(plain.get("attributes").is_none() && plain["backend_roles"] == json!([specter_role_name(id, "expert")]), "a Specter without a caller never reads the life after the snapshot");
        let role = after_role(id);
        let dls: Value = serde_json::from_str(role["index_permissions"][0]["dls"].as_str().unwrap()).unwrap();
        assert_eq!(dls, json!({ "bool": { "filter": [{ "term": { "kesit": "sonra" } }, { "term": { "speaker": "${attr.internal.speaker}" } }] } }));
        assert_eq!(role["index_permissions"][0]["fls"], json!(HIDDEN_FIELDS));
        assert_eq!(profile_of_specter_role(&after_role_name(id)), Some(id), "it leaves with the profile's other roles");
    }

    #[test]
    fn a_profile_may_read_only_its_own_memory_indices() {
        let id = "0123456789abcdef0123456789abcdef";
        let role = role(id);
        let patterns: Vec<&str> = role["index_permissions"][0]["index_patterns"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
        assert_eq!(patterns, [format!("bs-text-{id}*"), format!("bs-photos-{id}*"), format!("bs-media-{id}*"), format!("bs-people-{id}*")]);
        assert!(patterns.iter().all(|p| !p.contains("agent") && p.ends_with(&format!("{id}*"))), "what people sent the clone stays outside its memory");
        let actions: Vec<&str> = role["index_permissions"][0]["allowed_actions"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
        assert!(actions.iter().all(|a| !a.contains("write") && !a.contains("delete") && !a.contains("create") && *a != "indices_all"), "{actions:?}");
        assert!(is_profile_user(&user(id)) && !is_profile_user("BlackShard") && !is_profile_user("bs-x"));
    }
}
