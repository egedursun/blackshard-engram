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
    client.security_delete(&format!("roles/{name}")).await
}

pub async fn revoke_others(client: &indexer::Client, keep: &[String]) -> AppResult<()> {
    for kind in ["internalusers", "rolesmapping", "roles"] {
        for name in client.security_names(kind).await? {
            if is_profile_user(&name) && !keep.iter().any(|k| user(k) == name) {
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

    pub(super) async fn provision(&self, scope: &Arc<Scope>) -> AppResult<()> {
        let _serial = scope.provisioning.lock().await;
        if scope.closed() {
            return Ok(());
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
