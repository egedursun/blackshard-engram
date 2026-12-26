mod busy;
mod machine;
mod schedule;
pub mod source;
#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_updater::{Error as PluginError, Update, Updater, UpdaterExt};
use tokio::sync::Notify;

pub use machine::{Failure, Phase, Status};
#[cfg(test)]
use machine::Job;
use machine::Machine;
use source::Source;

pub const EVENT: &str = "updates://status";
const DIR: &str = "updates";
const PENDING_JSON: &str = "pending.json";
const PENDING_BIN: &str = "pending.bin";
const STATE_JSON: &str = "state.json";
const WATCH_EVERY: Duration = Duration::from_secs(3);
const PROGRESS_EVERY: Duration = Duration::from_millis(200);
const CONNECT_WAIT: Duration = Duration::from_secs(30);
const STALL_WAIT: Duration = Duration::from_secs(60);

static TRIGGER: OnceLock<Arc<Notify>> = OnceLock::new();

pub fn trigger() {
    if let Some(notify) = TRIGGER.get() {
        notify.notify_one();
    }
}

pub struct Updates {
    machine: Mutex<Machine>,
    pending: Mutex<Option<Pending>>,
    source: Source,
    dir: PathBuf,
    trigger: Arc<Notify>,
}

#[derive(Clone)]
struct Pending {
    update: Update,
    file: PathBuf,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Saved {
    last_check: Option<i64>,
    last_failure: Option<Failure>,
}

impl Updates {
    pub fn new(dir: PathBuf, source: Source, self_update: bool) -> Arc<Updates> {
        let saved = read_saved(&dir);
        Arc::new(Updates { machine: Mutex::new(Machine::new(crate::VERSION, &source, self_update, saved.last_check)), pending: Mutex::new(None), source, dir, trigger: Arc::new(Notify::new()) })
    }

    pub fn status(&self) -> Status {
        crate::state::lock(&self.machine).status()
    }

    fn with<T>(&self, f: impl FnOnce(&mut Machine) -> T) -> T {
        f(&mut crate::state::lock(&self.machine))
    }

    fn pending(&self) -> Option<Pending> {
        crate::state::lock(&self.pending).clone()
    }

    fn set_pending(&self, pending: Option<Pending>) {
        *crate::state::lock(&self.pending) = pending;
    }
}

pub fn self_updating(bundle: Option<tauri::utils::config::BundleType>, appimage: bool, exe: &Path, debug: bool) -> bool {
    use tauri::utils::config::BundleType;
    if debug {
        return false;
    }
    match bundle {
        Some(BundleType::App) => in_app_bundle(exe),
        Some(BundleType::Nsis) => true,
        Some(BundleType::AppImage) => appimage,
        _ => false,
    }
}

fn in_app_bundle(exe: &Path) -> bool {
    let mut parts = exe.ancestors().skip(1);
    let macos = parts.next().and_then(Path::file_name).is_some_and(|n| n == "MacOS");
    let contents = parts.next().and_then(Path::file_name).is_some_and(|n| n == "Contents");
    let app = parts.next().and_then(Path::extension).is_some_and(|e| e == "app");
    macos && contents && app
}

fn appimage<R: Runtime>(app: &AppHandle<R>) -> bool {
    #[cfg(target_os = "linux")]
    {
        app.env().appimage.is_some()
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        false
    }
}

pub fn start<R: Runtime>(app: &AppHandle<R>) {
    let Ok(data) = app.path().app_data_dir() else { return };
    let exe = std::env::current_exe().unwrap_or_default();
    let updates = Updates::new(data.join(DIR), source::current(), self_updating(tauri::utils::platform::bundle_type(), appimage(app), &exe, cfg!(debug_assertions)));
    install_at_launch(app, &updates);
    let _ = TRIGGER.set(updates.trigger.clone());
    app.manage(updates.clone());
    spawn(app, updates);
}

fn spawn<R: Runtime>(app: &AppHandle<R>, updates: Arc<Updates>) {
    let handle = app.clone();
    let looped = updates.clone();
    tauri::async_runtime::spawn(schedule::run(updates.trigger.clone(), move |_| {
        let app = handle.clone();
        let updates = looped.clone();
        async move {
            crate::kept::step("update_check", "", check(&app, &updates, false)).await;
        }
    }));
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(WATCH_EVERY).await;
            crate::kept::step("update_watch", "", watch(&handle, &updates)).await;
        }
    });
}

async fn watch<R: Runtime>(app: &AppHandle<R>, updates: &Arc<Updates>) {
    if updates.with(|m| m.phase()) != Phase::Ready {
        return;
    }
    let job = busy::running(app);
    if updates.with(|m| m.wait_for(job)) {
        emit(app, updates);
    }
    if updates.with(|m| m.install_now()) {
        install(app, updates).await;
    }
}

pub fn emit<R: Runtime>(app: &AppHandle<R>, updates: &Updates) {
    crate::alerts::emit_desktop(app, EVENT, updates.status());
}

pub fn refresh<R: Runtime>(app: &AppHandle<R>, updates: &Updates) -> Status {
    if updates.with(|m| m.phase()) == Phase::Ready {
        let job = busy::running(app);
        updates.with(|m| m.wait_for(job));
    }
    updates.status()
}

pub fn check_in_background<R: Runtime>(app: &AppHandle<R>, updates: &Arc<Updates>, asked: bool) -> Status {
    if !updates.with(|m| m.begin(asked)) {
        emit(app, updates);
        return updates.status();
    }
    emit(app, updates);
    let handle = app.clone();
    let shared = updates.clone();
    tauri::async_runtime::spawn(async move { finish_check(&handle, &shared).await });
    updates.status()
}

pub async fn check<R: Runtime>(app: &AppHandle<R>, updates: &Arc<Updates>, asked: bool) {
    if !updates.with(|m| m.begin(asked)) {
        emit(app, updates);
        return;
    }
    emit(app, updates);
    finish_check(app, updates).await;
}

async fn finish_check<R: Runtime>(app: &AppHandle<R>, updates: &Arc<Updates>) {
    let outcome = crate::kept::step("update_fetch", "", fetch(app, updates)).await.unwrap_or(Err(Failure::Server));
    if let Err(failure) = outcome {
        updates.with(|m| m.failed(failure));
        save_failure(&updates.dir, failure);
    }
    emit(app, updates);
    if updates.with(|m| m.install_now()) {
        install(app, updates).await;
    }
}

fn updater<R: Runtime>(app: &AppHandle<R>, url: &str) -> Result<Updater, Failure> {
    let url = url::Url::parse(url).map_err(|_| Failure::Address)?;
    let handle = app.clone();
    app.updater_builder()
        .endpoints(vec![url])
        .map_err(|e| classify(&e))?
        .configure_client(|client| client.connect_timeout(CONNECT_WAIT).read_timeout(STALL_WAIT))
        .on_before_exit(move || {
            crate::release(&handle);
            handle.cleanup_before_exit();
        })
        .build()
        .map_err(|e| classify(&e))
}

async fn fetch<R: Runtime>(app: &AppHandle<R>, updates: &Arc<Updates>) -> Result<(), Failure> {
    let url = updates.source.url().ok_or(Failure::Address)?;
    let found = updater(app, url)?.check().await.map_err(|e| classify(&e))?;
    let now = crate::commands::now_ms();
    save_check(&updates.dir, now);
    let Some(update) = found else {
        updates.set_pending(None);
        forget_pending(&updates.dir);
        updates.with(|m| m.nothing_new(now));
        return Ok(());
    };
    updates.with(|m| m.found(&update.version, update.body.clone(), now));
    emit(app, updates);
    if !updates.status().self_update {
        return Ok(());
    }
    let file = match cached(&updates.dir, &update) {
        Some(file) => file,
        None => download(app, updates, &update).await?,
    };
    updates.set_pending(Some(Pending { update, file }));
    let job = busy::running(app);
    updates.with(|m| {
        m.ready();
        m.wait_for(job);
    });
    Ok(())
}

async fn download<R: Runtime>(app: &AppHandle<R>, updates: &Arc<Updates>, update: &Update) -> Result<PathBuf, Failure> {
    let mut last = Instant::now();
    let bytes = update
        .download(
            |chunk, total| {
                updates.with(|m| m.progress(chunk as u64, total));
                if last.elapsed() >= PROGRESS_EVERY {
                    last = Instant::now();
                    emit(app, updates);
                }
            },
            || {},
        )
        .await
        .map_err(|e| classify(&e))?;
    save_pending(&updates.dir, &update.raw_json, &bytes).map_err(|e| io_failure(&e))
}

pub async fn install<R: Runtime>(app: &AppHandle<R>, updates: &Arc<Updates>) {
    let job = busy::running(app);
    updates.with(|m| m.wait_for(job));
    let Some(pending) = updates.pending() else {
        emit(app, updates);
        return;
    };
    if !updates.with(|m| m.installing()) {
        emit(app, updates);
        return;
    }
    emit(app, updates);
    remember_installer_language(app);
    let applied = tauri::async_runtime::spawn_blocking(move || apply(&pending, true)).await.unwrap_or(Err(Failure::Install));
    match applied {
        Ok(()) => {
            updates.set_pending(None);
            forget_pending(&updates.dir);
            crate::tray::restart(app);
        }
        Err(failure) => {
            if failure == Failure::Signature {
                updates.set_pending(None);
                forget_pending(&updates.dir);
            }
            updates.with(|m| m.install_failed(failure));
            save_failure(&updates.dir, failure);
            emit(app, updates);
        }
    }
}

pub fn installer_language(lang: crate::i18n::Lang) -> &'static str {
    match lang {
        crate::i18n::Lang::Tr => "1055",
        crate::i18n::Lang::En => "1033",
    }
}

const BUNDLE_CONFIG: &str = include_str!("../../tauri.conf.json");

fn bundled_publisher() -> Option<String> {
    let config: serde_json::Value = serde_json::from_str(BUNDLE_CONFIG).ok()?;
    config["bundle"]["publisher"].as_str().filter(|p| !p.is_empty()).map(str::to_string)
}

fn installer_key<R: Runtime>(app: &AppHandle<R>) -> String {
    let config = app.config();
    let product = config.product_name.clone().unwrap_or_else(|| app.package_info().name.clone());
    let manufacturer = config.bundle.publisher.clone().or_else(bundled_publisher).unwrap_or_else(|| config.identifier.split('.').nth(1).unwrap_or(&product).to_string());
    format!("HKCU\\Software\\{manufacturer}\\{product}")
}

fn remember_installer_language<R: Runtime>(app: &AppHandle<R>) {
    if !cfg!(windows) {
        return;
    }
    let key = installer_key(app);
    let known = std::process::Command::new("reg").args(["query", &key, "/v", "Installer Language"]).output().is_ok_and(|out| out.status.success());
    if !known {
        let _ = std::process::Command::new("reg").args(["add", &key, "/v", "Installer Language", "/t", "REG_SZ", "/d", installer_language(crate::i18n::interface()), "/f"]).output();
    }
}

fn apply(pending: &Pending, restart: bool) -> Result<(), Failure> {
    let bytes = std::fs::read(&pending.file).map_err(|e| io_failure(&e))?;
    pending.update.clone().restart_after_install(restart).install(bytes).map_err(|e| classify(&e))
}

pub fn install_later<R: Runtime>(app: &AppHandle<R>, updates: &Arc<Updates>) -> Status {
    updates.with(|m| m.defer());
    emit(app, updates);
    updates.status()
}

pub fn install_soon<R: Runtime>(app: &AppHandle<R>, updates: &Arc<Updates>) -> Status {
    updates.with(|m| m.want_install());
    if updates.with(|m| m.phase()) == Phase::Ready {
        let handle = app.clone();
        let shared = updates.clone();
        tauri::async_runtime::spawn(async move { install(&handle, &shared).await });
        return refresh(app, updates);
    }
    check_in_background(app, updates, true)
}

pub fn on_exit<R: Runtime>(app: &AppHandle<R>) {
    let Some(updates) = app.try_state::<Arc<Updates>>() else { return };
    let Some(pending) = updates.pending() else { return };
    updates.set_pending(None);
    remember_installer_language(app);
    if apply(&pending, false).is_ok() {
        forget_pending(&updates.dir);
    }
}

fn restore<R: Runtime>(app: &AppHandle<R>, updates: &Updates) -> Option<Pending> {
    let raw = read_pending(&updates.dir)?;
    let restored = updates.source.url().ok_or(Failure::Address).and_then(|url| updater(app, url)).and_then(|updater| updater.restore_update(raw).map_err(|e| classify(&e)));
    let file = updates.dir.join(PENDING_BIN);
    let verified = match restored {
        Ok(Some(update)) => std::fs::read(&file).ok().filter(|bytes| update.verify(bytes).is_ok()).map(|_| update),
        _ => None,
    };
    if verified.is_none() {
        forget_pending(&updates.dir);
    }
    verified.map(|update| Pending { update, file })
}

fn install_at_launch<R: Runtime>(app: &AppHandle<R>, updates: &Arc<Updates>) {
    let Some(pending) = restore(app, updates) else { return };
    remember_installer_language(app);
    let applied = apply(&pending, true);
    forget_pending(&updates.dir);
    match applied {
        Ok(()) => {
            app.cleanup_before_exit();
            tauri::process::restart(&app.env());
        }
        Err(failure) => save_failure(&updates.dir, failure),
    }
}

fn cached(dir: &Path, update: &Update) -> Option<PathBuf> {
    let raw = read_pending(dir)?;
    if raw.get("version").and_then(|v| v.as_str()).map(|v| v.trim_start_matches('v')) != Some(update.version.as_str()) {
        return None;
    }
    let file = dir.join(PENDING_BIN);
    let bytes = std::fs::read(&file).ok()?;
    update.verify(&bytes).ok().map(|_| file)
}

fn read_pending(dir: &Path) -> Option<serde_json::Value> {
    let text = std::fs::read(dir.join(PENDING_JSON)).ok()?;
    let raw: serde_json::Value = serde_json::from_slice(&text).ok()?;
    dir.join(PENDING_BIN).is_file().then_some(raw)
}

fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let part = path.with_extension("part");
    std::fs::write(&part, bytes)?;
    std::fs::rename(&part, path)
}

fn save_pending(dir: &Path, raw: &serde_json::Value, bytes: &[u8]) -> std::io::Result<PathBuf> {
    std::fs::create_dir_all(dir)?;
    let _ = std::fs::remove_file(dir.join(PENDING_JSON));
    let file = dir.join(PENDING_BIN);
    write_atomic(&file, bytes)?;
    write_atomic(&dir.join(PENDING_JSON), &serde_json::to_vec(raw).unwrap_or_default())?;
    Ok(file)
}

fn forget_pending(dir: &Path) {
    let _ = std::fs::remove_file(dir.join(PENDING_JSON));
    let _ = std::fs::remove_file(dir.join(PENDING_BIN));
}

fn read_saved(dir: &Path) -> Saved {
    std::fs::read(dir.join(STATE_JSON)).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
}

fn write_saved(dir: &Path, saved: &Saved) {
    if std::fs::create_dir_all(dir).is_ok() {
        let _ = write_atomic(&dir.join(STATE_JSON), &serde_json::to_vec(saved).unwrap_or_default());
    }
}

fn save_check(dir: &Path, at: i64) {
    write_saved(dir, &Saved { last_check: Some(at), last_failure: None });
}

fn save_failure(dir: &Path, failure: Failure) {
    let saved = read_saved(dir);
    write_saved(dir, &Saved { last_failure: Some(failure), ..saved });
}

const DISK_FULL: &[i32] = if cfg!(windows) { &[39, 112] } else { &[28] };

fn io_failure(error: &std::io::Error) -> Failure {
    if error.kind() == std::io::ErrorKind::StorageFull || error.raw_os_error().is_some_and(|code| DISK_FULL.contains(&code)) {
        Failure::Disk
    } else {
        Failure::Install
    }
}

pub fn classify(error: &PluginError) -> Failure {
    match error {
        PluginError::Reqwest(e) if e.is_status() || e.is_decode() => Failure::Server,
        PluginError::Reqwest(_) => Failure::Offline,
        PluginError::Network(_) | PluginError::ReleaseNotFound | PluginError::TargetNotFound(_) | PluginError::TargetsNotFound(_) | PluginError::Serialization(_) | PluginError::Semver(_) | PluginError::UrlParse(_) => Failure::Server,
        PluginError::Minisign(_) | PluginError::Base64(_) | PluginError::SignatureUtf8(_) | PluginError::SignedVersionMismatch { .. } | PluginError::MissingSignedVersion => Failure::Signature,
        PluginError::InsecureTransportProtocol | PluginError::EmptyEndpoints => Failure::Address,
        PluginError::Io(e) => io_failure(e),
        _ => Failure::Install,
    }
}
