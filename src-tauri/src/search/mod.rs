pub mod bridge;
pub mod chunk;
pub mod indexer;
pub mod install;
pub mod node;
pub mod people_index;
pub mod photo_mcp;
mod media_worker;
mod photo_worker;
mod vision_setup;
pub mod photos;
pub mod schema;
pub mod scopes;
pub mod specter_scope;
pub mod tags;
pub mod secure;
pub mod sight;
#[cfg(test)]
mod integration;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::AppHandle;
use tokio::sync::Notify;

use crate::error::{AppError, AppResult};
use crate::user_data::UserData;
pub use indexer::IndexStats;

pub const BRAIN_EVENT: &str = "brain://changed";
pub const STATUS_EVENT: &str = "search://status";
const SYNC_INTERVAL: Duration = Duration::from_secs(90);
const DEBOUNCE: Duration = Duration::from_millis(700);
const MAX_RESTARTS: usize = 3;
const RESTART_WINDOW: Duration = Duration::from_secs(600);

#[derive(Clone, Debug)]
pub struct Paths {
    pub models: PathBuf,
    pub engine: PathBuf,
    pub resources: PathBuf,
    pub state: PathBuf,
    pub data: PathBuf,
    pub logs: PathBuf,
    pub tmp: PathBuf,
}

impl Paths {
    pub fn new(models_dir: &std::path::Path, resources: PathBuf, data_dir: &std::path::Path) -> Self {
        let state = data_dir.join("search");
        Self {
            models: models_dir.to_path_buf(),
            engine: models_dir.join("search"),
            resources,
            data: state.join("data"),
            logs: state.join("logs"),
            tmp: state.join("tmp"),
            state,
        }
    }
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    #[default]
    Idle,
    Unsupported,
    Installing,
    Starting,
    Ready,
    Failed,
}

#[derive(Clone, Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchStatus {
    pub phase: Phase,
    pub stage: Option<String>,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub error: Option<String>,
    pub stats: Option<IndexStats>,
    pub syncing: bool,
    pub sync_done: usize,
    pub sync_total: usize,
    pub last_sync_at: Option<i64>,
    pub failed_records: usize,
    pub rebuilt_at: Option<i64>,
    pub photos: PhotoProgress,
    pub media: MediaProgress,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum MediaPhase {
    #[default]
    Off,
    Indexing,
    Waiting,
    Ready,
    Failed,
}

#[derive(Clone, Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MediaProgress {
    pub phase: MediaPhase,
    pub stage: Option<String>,
    pub done: usize,
    pub total: usize,
    pub current: f64,
    pub stats: Option<crate::perception::worker::Stats>,
    pub error: Option<String>,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum PhotoPhase {
    #[default]
    Idle,
    Unsupported,
    Installing,
    Embedding,
    Captioning,
    Ready,
    Failed,
}

#[derive(Clone, Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PhotoProgress {
    pub phase: PhotoPhase,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub done: usize,
    pub total: usize,
    pub stats: Option<photos::PhotoStats>,
    pub error: Option<String>,
}

pub type ProfileLister = Arc<dyn Fn() -> Option<Vec<String>> + Send + Sync>;

const IDLE_MODEL_RELEASE: Duration = crate::pyengine::ACTIVE_IDLE;

#[derive(Default)]
struct Shared {
    paths: OnceLock<Paths>,
    app: OnceLock<AppHandle>,
    profiles: OnceLock<ProfileLister>,
    status: Mutex<SearchStatus>,
    remembered: Mutex<std::collections::HashMap<String, (IndexStats, i64, usize)>>,
    node: Mutex<Option<node::Node>>,
    active: Mutex<Option<Arc<UserData>>>,
    scopes: Mutex<BTreeMap<String, Arc<scopes::Scope>>>,
    specter_users: Mutex<std::collections::HashMap<String, secure::Credentials>>,
    specter_scopes: tokio::sync::Mutex<std::collections::HashMap<String, Arc<specter_scope::SpecterScope>>>,
    isolated_for: Mutex<Option<Vec<String>>>,
    notify: Notify,
    retry_now: Notify,
    photo_notify: Notify,
    running: AtomicBool,
    photo_running: AtomicBool,
    shutting_down: AtomicBool,
    vision: OnceLock<crate::vision::Layout>,
    embedder: Mutex<Option<Arc<crate::vision::Embedder>>>,
    captioner: tokio::sync::Mutex<Option<(crate::vision::Captioner, Instant)>>,
    photo_backoff: Mutex<Option<(Instant, u32)>>,
    agent_sync: tokio::sync::Mutex<()>,
    vision_lock: tokio::sync::Mutex<()>,
    vision_transfer: crate::fetch::Transfer,
    vision_installing: AtomicBool,
    vision_paused: AtomicBool,
    #[cfg(test)]
    launcher: OnceLock<Arc<dyn Fn() -> AppResult<node::Node> + Send + Sync>>,
}

#[derive(Clone, Default)]
pub struct Service(Arc<Shared>);

struct Reporter {
    service: Service,
    last: Mutex<Instant>,
}

impl install::Progress for Reporter {
    fn report(&self, stage: &str, done: u64, total: u64) {
        let mut last = self.last.lock().unwrap_or_else(|p| p.into_inner());
        let terminal = stage != "download";
        if !terminal && last.elapsed() < Duration::from_millis(250) {
            return;
        }
        *last = Instant::now();
        drop(last);
        self.service.update(|s| {
            s.stage = Some(stage.to_string());
            s.downloaded_bytes = done;
            s.total_bytes = total;
        });
    }
}

struct Flag<'a>(&'a AtomicBool);

impl Drop for Flag<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn backoff(attempt: u32) -> Duration {
    Duration::from_secs(match attempt {
        0 | 1 => 30,
        2 => 60,
        3 => 180,
        4 => 600,
        _ => 1800,
    })
}

impl Service {
    pub fn start(&self, app: AppHandle, paths: Paths, vision: crate::vision::Layout, profiles: ProfileLister) {
        let _ = self.0.app.set(app);
        self.configure(paths, vision, profiles);
    }

    fn configure(&self, paths: Paths, vision: crate::vision::Layout, profiles: ProfileLister) {
        let _ = self.0.vision.set(vision);
        let _ = self.0.paths.set(paths);
        let _ = self.0.profiles.set(profiles);
        if !install::supported() {
            self.update(|s| {
                s.phase = Phase::Unsupported;
                s.error = Some(crate::t!("core.search.unsupported_platform"));
            });
            return;
        }
        self.launch();
        self.launch_photos();
    }

    fn launch(&self) {
        if self.0.running.swap(true, Ordering::SeqCst) {
            return;
        }
        let service = self.clone();
        tauri::async_runtime::spawn(async move {
            let _flag = Flag(&service.0.running);
            service.supervise().await;
        });
    }

    fn launch_photos(&self) {
        if self.0.photo_running.swap(true, Ordering::SeqCst) {
            return;
        }
        let service = self.clone();
        tauri::async_runtime::spawn(async move {
            let _flag = Flag(&service.0.photo_running);
            service.photo_worker().await;
        });
    }

    pub fn retry(&self) {
        if self.status().phase == Phase::Failed {
            self.update(|s| {
                s.error = None;
                s.phase = Phase::Starting;
            });
            self.0.retry_now.notify_one();
            self.launch();
        }
        if self.status().photos.phase == PhotoPhase::Failed {
            if let Ok(mut b) = self.0.photo_backoff.lock() {
                *b = None;
            }
            self.0.photo_notify.notify_one();
            self.launch_photos();
        }
    }

    pub fn status(&self) -> SearchStatus {
        self.0.status.lock().map(|s| s.clone()).unwrap_or_default()
    }

    pub fn status_for(&self, profile: Option<&str>) -> SearchStatus {
        let shown = self.status();
        let Some(profile) = profile.filter(|p| self.active_profile().as_deref() != Some(*p)) else { return shown };
        let remembered = self.0.remembered.lock().ok().and_then(|r| r.get(profile).cloned());
        SearchStatus {
            stats: remembered.as_ref().map(|(stats, _, _)| stats.clone()),
            last_sync_at: remembered.as_ref().map(|(_, at, _)| *at),
            failed_records: remembered.map(|(_, _, failed)| failed).unwrap_or(0),
            syncing: false,
            sync_done: 0,
            sync_total: 0,
            rebuilt_at: None,
            photos: PhotoProgress::default(),
            media: MediaProgress::default(),
            ..shown
        }
    }

    pub fn base_url(&self) -> Option<String> {
        self.0.node.lock().ok()?.as_ref().map(|n| n.base_url())
    }

    fn http_port(&self) -> Option<u16> {
        self.0.node.lock().ok()?.as_ref().map(|n| n.http_port)
    }

    pub fn client(&self) -> Option<indexer::Client> {
        let (base, creds) = {
            let node = self.0.node.lock().ok()?;
            let node = node.as_ref()?;
            (node.base_url(), node.credentials.clone())
        };
        indexer::Client::new(base, Some(creds)).ok()
    }

    pub fn tagger(&self) -> Option<Arc<crate::tagging::Tagger>> {
        let paths = self.paths()?;
        match crate::tagging::shared(&paths.models) {
            Ok(tagger) => tagger,
            Err(e) => {
                self.update(|s| s.error = Some(e.to_string()));
                None
            }
        }
    }

    pub fn embedder(&self) -> Option<Arc<crate::vision::Embedder>> {
        self.0.embedder.lock().ok()?.clone()
    }

    pub async fn ready_embedder(&self) -> Result<Arc<crate::vision::Embedder>, String> {
        if let Some(embedder) = self.embedder() {
            return Ok(embedder);
        }
        if !crate::vision::supported() {
            return Err("Photo analysis is not supported on this computer, so photos can only be found by their captions.".into());
        }
        let layout = self.0.vision.get().cloned().ok_or("Photo analysis is still starting; try again in a few seconds.")?;
        if !crate::vision::installed(&layout) {
            let (done, total) = (crate::vision::downloaded_bytes(&layout), crate::vision::total_bytes().max(1));
            if self.vision_paused() {
                return Err(format!("Downloading the photo analysis models was paused at {}%; it can be resumed from the Gallery page. Meanwhile find photos by their captions on the photo index.", done * 100 / total));
            }
            self.install_vision_in_background();
            return Err(format!("The photo analysis models are downloading ({}%); meanwhile find photos by their captions on the photo index.", done * 100 / total));
        }
        let loaded = tauri::async_runtime::spawn_blocking(move || crate::vision::Embedder::load(&layout)).await.map_err(|e| e.to_string())?.map_err(|e| format!("The photo analysis models could not be loaded: {e}"))?;
        let mut slot = self.0.embedder.lock().map_err(|e| e.to_string())?;
        Ok(Arc::clone(slot.get_or_insert_with(|| Arc::new(loaded))))
    }

    pub fn set_active(&self, data: Option<Arc<UserData>>) {
        if let Ok(mut slot) = self.0.active.lock() {
            *slot = data;
        }
        if let Ok(mut b) = self.0.photo_backoff.lock() {
            *b = None;
        }
        self.update(|s| {
            s.stats = None;
            s.last_sync_at = None;
            s.failed_records = 0;
            s.syncing = false;
            s.photos = PhotoProgress::default();
            s.media = MediaProgress::default();
        });
        self.0.notify.notify_one();
    }

    pub fn poke(&self) {
        self.0.notify.notify_one();
        self.brain_changed();
    }

    pub fn agent_changed(&self) {
        self.0.notify.notify_one();
        self.0.photo_notify.notify_one();
        self.brain_changed();
    }

    pub fn agent_changed_for(&self, profile: &str) {
        self.0.notify.notify_one();
        self.0.photo_notify.notify_one();
        self.brain_changed_for(profile);
    }

    pub async fn sync_agent_for(&self, data: &Arc<UserData>) -> AppResult<()> {
        if self.status().phase != Phase::Ready {
            return Err(AppError::Validation(crate::t!("core.agent.search_starting")));
        }
        let client = self.client().ok_or_else(|| AppError::Validation(crate::t!("core.agent.search_starting")))?;
        let data = Arc::clone(data);
        let _guard = self.0.agent_sync.lock().await;
        crate::agent::index::sync(&client, &data).await?;
        crate::post::index::sync(&client, &data).await?;
        crate::perception::index::sync(&client, &data, crate::perception::store::Scope::Agent).await
    }

    pub fn brain_changed(&self) {
        match self.active_profile() {
            Some(profile) => self.brain_changed_for(&profile),
            None => {
                if let Some(app) = self.0.app.get() {
                    crate::alerts::emit_desktop(app, BRAIN_EVENT, ());
                }
            }
        }
    }

    pub fn brain_changed_for(&self, profile: &str) {
        if let Some(app) = self.0.app.get() {
            crate::alerts::emit_for(app, profile, BRAIN_EVENT, ());
        }
    }

    pub fn profiles_changed(&self) {
        self.invalidate_isolation();
    }

    fn invalidate_isolation(&self) {
        if let Ok(mut iso) = self.0.isolated_for.lock() {
            *iso = None;
        }
        self.0.notify.notify_one();
    }

    fn release_idle_captioner(&self) {
        let Ok(mut slot) = self.0.captioner.try_lock() else { return };
        if slot.as_ref().is_some_and(|(_, used)| used.elapsed() >= IDLE_MODEL_RELEASE) {
            if let Some((captioner, _)) = slot.take() {
                std::thread::spawn(move || captioner.stop());
            }
        }
    }

    pub fn shutdown(&self) {
        self.close_down();
        crate::procs::kill_all();
    }

    pub fn close_down(&self) {
        self.0.shutting_down.store(true, Ordering::SeqCst);
        if let Ok(mut slot) = self.0.captioner.try_lock() {
            if let Some((captioner, _)) = slot.take() {
                captioner.stop();
            }
        }
        for scope in self.scopes() {
            scope.close();
        }
        let node = self.0.node.lock().ok().and_then(|mut n| n.take());
        if let Some(node) = node {
            node.stop();
        }
    }

    fn update(&self, f: impl FnOnce(&mut SearchStatus)) {
        let snapshot = {
            let Ok(mut status) = self.0.status.lock() else { return };
            f(&mut status);
            status.clone()
        };
        if let Some(app) = self.0.app.get() {
            match self.active_profile() {
                Some(profile) => crate::alerts::emit_for(app, &profile, STATUS_EVENT, snapshot),
                None => crate::alerts::emit_global(app, STATUS_EVENT, snapshot),
            }
        }
    }

    fn update_photos(&self, profile: &str, f: impl FnOnce(&mut PhotoProgress)) {
        if self.active_profile().as_deref() == Some(profile) {
            self.update(|s| f(&mut s.photos));
        }
    }

    fn update_shared_photos(&self, f: impl FnOnce(&mut PhotoProgress)) {
        self.update(|s| f(&mut s.photos));
    }

    fn update_media(&self, profile: &str, f: impl FnOnce(&mut MediaProgress)) {
        if self.active_profile().as_deref() == Some(profile) {
            self.update(|s| f(&mut s.media));
        }
    }

    pub fn media_changed(&self) {
        self.0.photo_notify.notify_one();
    }

    fn paths(&self) -> Option<Paths> {
        self.0.paths.get().cloned()
    }

    pub fn app(&self) -> Option<AppHandle> {
        self.0.app.get().cloned()
    }

    pub fn java(&self) -> Option<std::path::PathBuf> {
        self.paths().and_then(|p| install::java_executable(&p))
    }

    fn stopping(&self) -> bool {
        self.0.shutting_down.load(Ordering::SeqCst)
    }

    async fn stop_node(&self) {
        let node = self.0.node.lock().ok().and_then(|mut n| n.take());
        if let Some(node) = node {
            let _ = tokio::task::spawn_blocking(move || node.stop()).await;
        }
    }

    async fn bring_up(&self) -> AppResult<()> {
        let paths = self.paths().ok_or_else(|| AppError::Internal(crate::t!("core.search.paths_missing")))?;
        let node = match self.fake_node() {
            Some(made) => made?,
            None => self.install_and_start(&paths).await?,
        };
        self.adopt_node(node).await
    }

    #[cfg(test)]
    pub fn attach_test_node(&self, port: u16) {
        *self.0.node.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(node::Node::fake(port, Arc::new(std::sync::atomic::AtomicUsize::new(usize::MAX))));
        self.update(|s| s.phase = Phase::Ready);
    }

    #[cfg(test)]
    fn fake_node(&self) -> Option<AppResult<node::Node>> {
        self.0.launcher.get().map(|launch| launch())
    }

    #[cfg(not(test))]
    fn fake_node(&self) -> Option<AppResult<node::Node>> {
        None
    }

    async fn install_and_start(&self, paths: &Paths) -> AppResult<node::Node> {
        let paths = paths.clone();
        if !install::installed(&paths) {
            self.update(|s| {
                s.phase = Phase::Installing;
                s.stage = Some("download".into());
                s.total_bytes = install::download_bytes();
                s.downloaded_bytes = install::downloaded_bytes(&paths);
                s.error = None;
            });
            let reporter = Reporter { service: self.clone(), last: Mutex::new(Instant::now()) };
            install::install(paths.clone(), &reporter).await?;
        }
        self.update(|s| {
            s.phase = Phase::Starting;
            s.stage = None;
            s.error = None;
        });
        node::start(&paths).await
    }

    async fn adopt_node(&self, node: node::Node) -> AppResult<()> {
        if let Ok(mut slot) = self.0.node.lock() {
            if let Some(old) = slot.replace(node) {
                drop(old);
            }
        }
        if let Ok(mut iso) = self.0.isolated_for.lock() {
            *iso = None;
        }
        if let Ok(mut users) = self.0.specter_users.lock() {
            users.clear();
        }
        self.release_all_specter_scopes().await;
        for scope in self.scopes() {
            scope.close_bridge();
        }
        if let Some(client) = self.client() {
            let open: Vec<String> = self.scopes().iter().map(|s| s.profile_id().to_string()).collect();
            if let Err(e) = scopes::revoke_others(&client, &open).await {
                self.stop_node().await;
                return Err(e);
            }
        }
        let rebuilt = self.paths().and_then(|p| secure::rebuilt_at(&p));
        self.update(|s| {
            s.phase = Phase::Ready;
            s.error = None;
            s.rebuilt_at = rebuilt;
        });
        self.0.photo_notify.notify_one();
        Ok(())
    }

    async fn supervise(&self) {
        let mut failures: u32 = 0;
        let mut crashes: Vec<Instant> = Vec::new();
        loop {
            if self.stopping() {
                return;
            }
            match self.bring_up().await {
                Ok(()) => {
                    failures = 0;
                    self.run().await;
                    if self.stopping() {
                        return;
                    }
                    self.stop_node().await;
                    crashes.retain(|t| t.elapsed() < RESTART_WINDOW);
                    crashes.push(Instant::now());
                    if crashes.len() <= MAX_RESTARTS {
                        self.update(|s| s.phase = Phase::Starting);
                        continue;
                    }
                    failures += 1;
                    self.update(|s| {
                        s.phase = Phase::Failed;
                        s.syncing = false;
                        s.error = Some(crate::t!("core.search.crash_loop"));
                    });
                }
                Err(e) => {
                    if self.stopping() {
                        return;
                    }
                    self.stop_node().await;
                    failures += 1;
                    self.update(|s| {
                        s.phase = Phase::Failed;
                        s.syncing = false;
                        s.error = Some(e.to_string());
                    });
                }
            }
            tokio::select! {
                _ = self.0.retry_now.notified() => {}
                _ = crate::clock::sleep(backoff(failures)) => {}
            }
            crashes.clear();
        }
    }

    fn alive(&self) -> bool {
        self.0.node.lock().ok().and_then(|mut n| n.as_mut().map(|n| n.alive())).unwrap_or(false)
    }

    fn active_profile(&self) -> Option<String> {
        self.0.active.lock().ok().and_then(|a| a.as_ref().map(|d| d.profile_id.clone()))
    }

    async fn run(&self) {
        let mut first = true;
        loop {
            if !first {
                tokio::select! {
                    _ = self.0.notify.notified() => {}
                    _ = crate::clock::sleep(SYNC_INTERVAL) => {}
                }
                crate::clock::sleep(DEBOUNCE).await;
            }
            first = false;
            if self.stopping() || !self.alive() {
                return;
            }
            self.release_idle_captioner();
            if let Some(embedder) = self.embedder() {
                embedder.release_idle(IDLE_MODEL_RELEASE);
            }
            if let Some(tagger) = self.tagger() {
                tagger.release_idle(IDLE_MODEL_RELEASE);
            }
            let Some(client) = self.client() else { return };
            let open = self.scopes();
            if let Err(e) = self.isolate(&client, open.iter().map(|s| s.profile_id().to_string()).collect()).await {
                if !self.alive() {
                    return;
                }
                self.update(|s| s.error = Some(e.to_string()));
                continue;
            }
            for scope in open {
                if self.stopping() || !self.alive() {
                    return;
                }
                if scope.closed() {
                    continue;
                }
                let lang = scope.lang();
                crate::i18n::scope(lang, self.sync_scope(&client, &scope)).await;
            }
        }
    }

    async fn sync_scope(&self, client: &indexer::Client, scope: &Arc<scopes::Scope>) {
        let data = Arc::clone(&scope.data);
        let profile = data.profile_id.clone();
        let shown = || self.active_profile().as_deref() == Some(profile.as_str());
        if let Err(e) = self.provision(scope).await {
            if shown() {
                self.update(|s| s.error = Some(e.to_string()));
            }
        }
        if shown() {
            self.update(|s| {
                s.syncing = true;
                s.sync_done = 0;
                s.sync_total = 0;
            });
        }
        let last = Mutex::new(Instant::now() - Duration::from_secs(1));
        let reporter = |done: usize, total: usize| {
            if !shown() {
                return;
            }
            let Ok(mut at) = last.lock() else { return };
            if done != total && done != 0 && at.elapsed() < Duration::from_millis(150) {
                return;
            }
            *at = Instant::now();
            drop(at);
            self.update(|s| {
                s.sync_done = done;
                s.sync_total = total;
            });
        };
        let tagger = self.tagger();
        let outcome = indexer::sync(client, &data, tagger.as_ref(), &reporter).await;
        let agent_outcome = {
            let _guard = self.0.agent_sync.lock().await;
            let outcome = crate::agent::index::sync(client, &data).await;
            let media = crate::perception::index::sync(client, &data, crate::perception::store::Scope::Agent).await;
            outcome.and_then(|n| media.map(|_| n))
        };
        let people_outcome = people_index::sync(client, &data, tagger.as_ref()).await;
        let people_outcome = match people_outcome {
            Ok(n) => crate::post::index::sync(client, &data).await.map(|m| n + m),
            Err(e) => Err(e),
        };
        let media_outcome = crate::perception::index::sync_tagged(client, &data, crate::perception::store::Scope::Engram, tagger.as_ref()).await;
        let still_active = shown();
        if let (Err(e), true) = (&media_outcome, still_active) {
            self.update(|s| s.media.error = Some(e.to_string()));
        }
        if let (Err(e), true) = (&agent_outcome, still_active) {
            self.update(|s| s.error = Some(e.to_string()));
        }
        match outcome {
            Ok(o) => {
                if let Ok(mut remembered) = self.0.remembered.lock() {
                    remembered.insert(data.profile_id.clone(), (o.stats.clone(), now_ms(), o.failed));
                }
                let agent_error = agent_outcome.as_ref().err().or(people_outcome.as_ref().err()).map(|e| e.to_string()).or(o.tag_error.clone());
                if still_active && o.failed == 0 {
                    if let Some(paths) = self.paths() {
                        secure::rebuilt_done(&paths);
                    }
                }
                if still_active {
                    self.update(|s| {
                        if o.failed == 0 {
                            s.rebuilt_at = None;
                        }
                        s.syncing = false;
                        s.stats = Some(o.stats);
                        s.last_sync_at = Some(now_ms());
                        s.failed_records = o.failed;
                        s.error = agent_error;
                    });
                }
                self.0.photo_notify.notify_one();
            }
            Err(e) => {
                if self.alive() && still_active {
                    self.update(|s| {
                        s.syncing = false;
                        s.error = Some(e.to_string());
                    });
                }
            }
        }
    }

    async fn isolate(&self, client: &indexer::Client, open: Vec<String>) -> AppResult<()> {
        if self.0.isolated_for.lock().map(|i| i.as_ref() == Some(&open)).unwrap_or(false) {
            return Ok(());
        }
        let known: Option<Vec<String>> = self.0.profiles.get().and_then(|f| f());
        for (index, status) in client.indices("bs-*").await? {
            let Some(owner) = schema::profile_of_index(&index) else { continue };
            if let Some(known) = &known {
                if !known.iter().any(|k| k == owner) && !open.iter().any(|o| o == owner) {
                    client.delete_index(&index).await?;
                    continue;
                }
            }
            let mine = open.iter().any(|o| o == owner);
            match (mine, status.as_str()) {
                (true, "close") => client.open_index(&index).await?,
                (false, "open") => client.close_index(&index).await?,
                _ => {}
            }
        }
        if let Ok(mut iso) = self.0.isolated_for.lock() {
            *iso = Some(open);
        }
        Ok(())
    }
}

#[cfg(test)]
mod lifecycle_tests;


#[cfg(test)]
mod specter_tests;
