use std::path::{Path, PathBuf};
use std::sync::RwLock;

use collective_protocol::api::{paths, Checkout, Packages};
use collective_protocol::{ServerInfo, PROTOCOL, VERSION_PATH};
use serde::{Deserialize, Serialize};

use super::client::{self, Mismatch, Source};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

const FILE: &str = "collective.json";

static CHOSEN: RwLock<Option<String>> = RwLock::new(None);

#[derive(Serialize, Deserialize)]
struct Stored {
    url: String,
    changed_at: i64,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub url: Option<String>,
    pub source: Source,
    pub default_url: Option<String>,
    pub locked_by_sync: Vec<String>,
}

#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TestError {
    Insecure,
    Unreachable,
    Certificate,
    NotCollective,
    ServerOld,
    AppOld,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Tested {
    pub ok: bool,
    pub checkout: Option<Checkout>,
    pub error: Option<TestError>,
}

impl Tested {
    fn failed(error: TestError) -> Self {
        Self { ok: false, checkout: None, error: Some(error) }
    }
}

fn path_in(root: &Path) -> PathBuf {
    root.join(FILE)
}

fn path(state: &AppState) -> PathBuf {
    path_in(state.users_root.parent().unwrap_or(&state.users_root))
}

fn read(file: &Path) -> Option<String> {
    let bytes = std::fs::read(file).ok()?;
    let stored: Stored = serde_json::from_slice(&bytes).ok()?;
    client::clean(Some(&stored.url))
}

fn write(file: &Path, url: Option<&str>, now: i64) -> AppResult<()> {
    let Some(url) = url else {
        return match std::fs::remove_file(file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        };
    };
    let stored = Stored { url: url.to_string(), changed_at: now };
    let partial = file.with_extension("partial");
    std::fs::write(&partial, serde_json::to_vec(&stored).map_err(|e| AppError::Internal(e.to_string()))?)?;
    std::fs::rename(&partial, file)?;
    Ok(())
}

pub fn load(state: &AppState) {
    remember(read(&path(state)));
}

#[cfg(test)]
pub fn use_for_tests(url: &str) {
    remember(Some(url.to_string()));
}

fn remember(url: Option<String>) {
    if let Ok(mut chosen) = CHOSEN.write() {
        *chosen = url;
    }
}

pub fn chosen() -> Option<String> {
    CHOSEN.read().ok().and_then(|chosen| chosen.clone())
}

pub fn locked_by_sync(state: &AppState) -> Vec<String> {
    let Ok(profiles) = state.list_profiles() else { return Vec::new() };
    profiles.into_iter().filter(|p| super::load(state, &p.id).started).map(|p| p.display_name).collect()
}

pub fn view(state: &AppState) -> View {
    View { url: client::current_url(), source: client::current_source(), default_url: client::default_url(), locked_by_sync: locked_by_sync(state) }
}

fn well_formed(url: &str) -> bool {
    url::Url::parse(url).ok().is_some_and(|u| u.host_str().is_some_and(|h| !h.is_empty()) && matches!(u.scheme(), "http" | "https"))
}

fn changeable(state: &AppState, source: Source) -> AppResult<()> {
    if source == Source::Env {
        return Err(AppError::Validation(crate::t!("core.collective.server.locked_by_admin")));
    }
    let syncing = locked_by_sync(state);
    if !syncing.is_empty() {
        return Err(AppError::Validation(crate::t!("core.collective.server.locked_by_sync", profiles = syncing.join(", "))));
    }
    Ok(())
}

pub fn set(state: &AppState, url: Option<&str>, now: i64) -> AppResult<View> {
    changeable(state, client::current_source())?;
    let url = client::clean(url);
    if let Some(url) = &url {
        if !client::acceptable_url(url) {
            return Err(AppError::Validation(crate::t!("core.collective.insecure_url")));
        }
        if !well_formed(url) {
            return Err(AppError::Validation(crate::t!("core.collective.server.invalid")));
        }
    }
    write(&path(state), url.as_deref(), now)?;
    remember(url);
    client::forget_ranges();
    Ok(view(state))
}

pub async fn test(url: &str, version_only: bool) -> Tested {
    let http = match client::http_builder().timeout(std::time::Duration::from_secs(20)).build() {
        Ok(http) => http,
        Err(_) => return Tested::failed(TestError::Unreachable),
    };
    probe(&http, url, client::tls_only(), version_only).await
}

fn failure(error: &reqwest::Error) -> TestError {
    if client::is_certificate(error) {
        TestError::Certificate
    } else {
        TestError::Unreachable
    }
}

pub async fn probe(http: &reqwest::Client, url: &str, tls_only: bool, version_only: bool) -> Tested {
    let Some(base) = client::clean(Some(url)) else { return Tested::failed(TestError::Unreachable) };
    if !(base.starts_with("https://") || (!tls_only && base.starts_with("http://"))) {
        return Tested::failed(TestError::Insecure);
    }
    if !well_formed(&base) {
        return Tested::failed(TestError::Unreachable);
    }
    let info = match http.get(format!("{base}{VERSION_PATH}")).send().await {
        Ok(response) if response.status().is_success() => response.json::<ServerInfo>().await.ok(),
        Ok(_) => None,
        Err(error) => return Tested::failed(failure(&error)),
    };
    let Some(info) = info else { return Tested::failed(TestError::NotCollective) };
    match client::mismatch(info.protocol, PROTOCOL) {
        Some(Mismatch::ServerOld) => return Tested::failed(TestError::ServerOld),
        Some(Mismatch::AppOld) => {
            crate::updater::trigger();
            return Tested::failed(TestError::AppOld);
        }
        None => {}
    }
    if version_only {
        return Tested { ok: true, checkout: None, error: None };
    }
    let request = http
        .get(format!("{base}{}", paths::PACKAGES))
        .header(collective_protocol::headers::PROTOCOL, PROTOCOL.to_string())
        .header(collective_protocol::headers::APP_VERSION, crate::VERSION)
        .header(collective_protocol::headers::RULES, collective_protocol::rules::fingerprint());
    let packages = match request.send().await {
        Ok(response) if response.status().is_success() => response.json::<Packages>().await.ok(),
        Ok(_) => None,
        Err(error) => return Tested::failed(failure(&error)),
    };
    match packages {
        Some(packages) => Tested { ok: true, checkout: Some(packages.checkout), error: None },
        None => Tested::failed(TestError::NotCollective),
    }
}

#[cfg(test)]
mod tests;
