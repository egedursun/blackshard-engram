use std::sync::Arc;

use super::bridge::Bridge;
use super::scopes::Scope;
use super::{indexer, photo_mcp, Service};
use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

pub struct SpecterScope {
    profile_id: String,
    specters: Vec<String>,
    backend: Arc<SpecterBackend>,
    server: photo_mcp::Running,
}

impl SpecterScope {
    pub fn url_for(&self, caller: Option<&crate::agent::Caller>) -> String {
        caller.map(|c| self.server.url_for(c)).unwrap_or_else(|| self.server.url())
    }

    pub fn tools(&self) -> photo_mcp::PhotoTools {
        photo_mcp::PhotoTools::new(Arc::clone(&self.backend) as Arc<dyn photo_mcp::PhotoBackend>)
    }

    fn alive(&self) -> bool {
        self.backend.bridge.alive() && !self.backend.scope.closed()
    }
}

impl Drop for SpecterScope {
    fn drop(&mut self) {
        self.server.stop();
    }
}

pub struct SpecterBackend {
    service: Service,
    scope: Arc<Scope>,
    client: indexer::Client,
    bridge: Arc<Bridge>,
}

impl photo_mcp::PhotoBackend for SpecterBackend {
    fn active_data(&self) -> Option<Arc<UserData>> {
        (!self.scope.closed()).then(|| Arc::clone(&self.scope.data))
    }
    fn client(&self) -> Option<indexer::Client> {
        Some(self.client.clone())
    }
    fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Arc<crate::vision::Embedder>, String>> + Send + '_>> {
        Box::pin(self.service.ready_embedder())
    }
    fn bridge(&self) -> Option<Arc<Bridge>> {
        (!self.scope.closed() && self.bridge.alive()).then(|| Arc::clone(&self.bridge))
    }
    fn restricted(&self) -> bool {
        true
    }
}

fn unavailable() -> AppError {
    AppError::Model(crate::t!("core.engrave.search_unavailable"))
}

impl Service {
    pub async fn specter_scope(&self, profile_id: &str, specters: &[String]) -> AppResult<Arc<SpecterScope>> {
        self.specter_scope_as(profile_id, specters, None).await
    }

    pub async fn specter_scope_as(&self, profile_id: &str, specters: &[String], caller: Option<&str>) -> AppResult<Arc<SpecterScope>> {
        let name = super::scopes::specter_user_name_as(profile_id, specters, caller);
        let mut open = self.0.specter_scopes.lock().await;
        if let Some(found) = open.get(&name).filter(|s| s.alive()) {
            return Ok(Arc::clone(found));
        }
        let scope = self.scope(profile_id).filter(|s| !s.closed()).ok_or_else(unavailable)?;
        let (Some(paths), Some(port), Some(base)) = (self.paths(), self.http_port(), self.base_url()) else { return Err(unavailable()) };
        let credentials = self.specter_credentials_as(profile_id, specters, caller).await?.ok_or_else(unavailable)?;
        let client = indexer::Client::new(base, Some(credentials.clone()))?;
        let bridge = Arc::new(super::node::start_bridge(&paths, port, &name, &credentials).await?);
        let backend = Arc::new(SpecterBackend { service: self.clone(), scope, client, bridge });
        let server = photo_mcp::serve(Arc::clone(&backend) as Arc<dyn photo_mcp::PhotoBackend>).await.map_err(|e| AppError::Model(crate::t!("core.search.photo_server_failed", detail = e)))?;
        let made = Arc::new(SpecterScope { profile_id: profile_id.to_string(), specters: specters.to_vec(), backend, server });
        open.insert(name, Arc::clone(&made));
        Ok(made)
    }

    pub async fn release_specter_scope(&self, profile_id: &str, specters: &[String]) {
        let name = super::scopes::specter_user_name(profile_id, specters);
        self.0.specter_scopes.lock().await.remove(&name);
    }

    pub async fn release_specter_scopes_with(&self, profile_id: &str, specter_id: &str) {
        self.0.specter_scopes.lock().await.retain(|_, s| s.profile_id != profile_id || !s.specters.iter().any(|id| id == specter_id));
    }

    pub async fn release_specter_scopes(&self, profile_id: &str) {
        self.0.specter_scopes.lock().await.retain(|_, s| s.profile_id != profile_id);
    }

    pub(super) async fn release_all_specter_scopes(&self) {
        self.0.specter_scopes.lock().await.clear();
    }
}
