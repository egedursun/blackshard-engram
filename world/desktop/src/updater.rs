use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, Runtime, Url};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::words::Lang;

pub const URL_ENV: &str = "ENGRAM_WORLD_UPDATE_URL";
pub const PUBKEY_ENV: &str = "ENGRAM_WORLD_UPDATER_PUBKEY";
pub const DEFAULT_URL: &str = "https://github.com/egedursun/blackshard-engram/releases/download/world-latest/latest.json";
pub const EVERY: Duration = Duration::from_secs(12 * 60 * 60);
pub const BUSY_RETRY: Duration = Duration::from_secs(5 * 60);
pub const SHOWN_RETRY: Duration = Duration::from_secs(30);
const TIMEOUT: Duration = Duration::from_secs(30);

static CHECKING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trouble {
    Offline,
    Unsigned,
    Missing,
    Install,
    Disk,
    Other,
}

impl Trouble {
    pub fn name(self) -> &'static str {
        match self {
            Trouble::Offline => "offline",
            Trouble::Unsigned => "unsigned",
            Trouble::Missing => "missing",
            Trouble::Install => "install",
            Trouble::Disk => "disk",
            Trouble::Other => "other",
        }
    }
}

const DISK_FULL: &[i32] = if cfg!(windows) { &[39, 112] } else { &[28] };

pub fn disk_full(error: &std::io::Error) -> bool {
    error.kind() == std::io::ErrorKind::StorageFull || error.raw_os_error().is_some_and(|code| DISK_FULL.contains(&code))
}

pub fn trouble(error: &tauri_plugin_updater::Error) -> Trouble {
    use tauri_plugin_updater::Error as E;
    match error {
        E::Io(e) if disk_full(e) => Trouble::Disk,
        E::Reqwest(_) | E::Network(_) | E::Http(_) => Trouble::Offline,
        E::Minisign(_) | E::Base64(_) | E::SignatureUtf8(_) | E::SignedVersionMismatch { .. } | E::MissingSignedVersion => Trouble::Unsigned,
        E::ReleaseNotFound | E::TargetNotFound(_) | E::TargetsNotFound(_) | E::UnsupportedArch | E::UnsupportedOs => Trouble::Missing,
        E::Io(_)
        | E::TempDirNotOnSameMountPoint
        | E::PreviousAppNotRestored(_)
        | E::BinaryNotFoundInArchive
        | E::TempDirNotFound
        | E::AuthenticationFailed
        | E::DebInstallFailed
        | E::PackageInstallFailed
        | E::FailedToDetermineExtractPath => Trouble::Install,
        _ => Trouble::Other,
    }
}

pub enum Checked {
    Off,
    Busy,
    Current,
    Found(Box<Update>),
    Failed(Trouble),
}

pub fn automatic() -> bool {
    cfg!(feature = "updater-e2e")
}

pub fn first_check() -> Duration {
    if automatic() {
        Duration::from_secs(3)
    } else {
        Duration::from_secs(90)
    }
}

fn loopback(url: &Url) -> bool {
    url.scheme() == "http" && matches!(url.host_str(), Some("127.0.0.1") | Some("localhost"))
}

pub fn world_only(url: &Url) -> bool {
    let path = url.path();
    if automatic() && loopback(url) && path.ends_with(".json") {
        return true;
    }
    url.scheme() == "https" && path.ends_with(".json") && !path.contains("/releases/latest/") && path.split('/').any(|part| part.starts_with("world-"))
}

pub fn endpoint_from(value: Option<&str>) -> Option<Url> {
    let raw = value.map(str::trim).filter(|v| !v.is_empty()).unwrap_or(DEFAULT_URL);
    raw.parse::<Url>().ok().filter(world_only)
}

pub fn endpoint() -> Option<Url> {
    if automatic() {
        if let Some(url) = std::env::var(URL_ENV).ok().as_deref().and_then(|v| endpoint_from(Some(v))) {
            return Some(url);
        }
    }
    endpoint_from(option_env!("ENGRAM_WORLD_UPDATE_URL"))
}

pub fn pubkey_from(value: Option<&str>) -> Option<String> {
    value.map(str::trim).filter(|v| !v.is_empty()).map(str::to_string)
}

pub fn pubkey() -> Option<String> {
    pubkey_from(option_env!("ENGRAM_WORLD_UPDATER_PUBKEY"))
}

pub fn exact_target(bundle: Option<tauri::utils::config::BundleType>, arch: &str) -> Option<String> {
    use tauri::utils::config::BundleType;
    let (os, installer) = match bundle? {
        BundleType::Deb => ("linux", "deb"),
        BundleType::Rpm => ("linux", "rpm"),
        BundleType::Msi => ("windows", "msi"),
        _ => return None,
    };
    Some(format!("{os}-{arch}-{installer}"))
}

pub fn enabled(dev: bool, pubkey: Option<&str>, endpoint: Option<&Url>) -> bool {
    !dev && pubkey.is_some() && endpoint.is_some()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    WaitIdle,
    WaitWindow,
    Ask,
    Install,
}

pub fn next_step(busy: bool, window_shown: bool, automatic: bool) -> Step {
    if busy {
        Step::WaitIdle
    } else if automatic {
        Step::Install
    } else if !window_shown {
        Step::WaitWindow
    } else {
        Step::Ask
    }
}

pub fn plugin<R: Runtime>() -> TauriPlugin<R, tauri_plugin_updater::Config> {
    let builder = tauri_plugin_updater::Builder::new();
    match pubkey() {
        Some(key) => builder.pubkey(key).build(),
        None => builder.build(),
    }
}

pub fn schedule<R: Runtime>(app: &AppHandle<R>) {
    let (key, url) = (pubkey(), endpoint());
    if !enabled(tauri::is_dev(), key.as_deref(), url.as_ref()) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(first_check()).await;
        loop {
            if let Checked::Found(update) = check(&app).await {
                deliver(&app, Lang::current(), *update, false).await;
            }
            tokio::time::sleep(EVERY).await;
        }
    });
}

pub fn check_now<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let lang = Lang::current();
        match check(&app).await {
            Checked::Busy => {}
            Checked::Found(update) => deliver(&app, lang, *update, true).await,
            Checked::Current => crate::shell::say(
                &app,
                lang.up_to_date_title(),
                &lang.up_to_date(&app.package_info().version.to_string()),
                MessageDialogKind::Info,
                false,
            ),
            Checked::Off => crate::shell::say(&app, lang.updates_off_title(), &lang.updates_off(), MessageDialogKind::Info, false),
            Checked::Failed(trouble) => crate::shell::say(&app, lang.check_failed_title(), &lang.check_failed(trouble), MessageDialogKind::Warning, true),
        }
    });
}

fn window_shown<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.get_webview_window(crate::shell::MAIN)
        .is_some_and(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false))
        && !crate::shell::resting(app)
}

struct Checking;

impl Checking {
    fn begin() -> Option<Checking> {
        (!CHECKING.swap(true, Ordering::SeqCst)).then_some(Checking)
    }
}

impl Drop for Checking {
    fn drop(&mut self) {
        CHECKING.store(false, Ordering::SeqCst);
    }
}

fn failed<R: Runtime>(app: &AppHandle<R>, event: &str, trouble: Trouble) {
    crate::shell::log_line(app, crate::logs::line_with(event, &[("reason", trouble.name().into())]));
}

pub async fn check<R: Runtime>(app: &AppHandle<R>) -> Checked {
    let (key, url) = (pubkey(), endpoint());
    if !enabled(tauri::is_dev(), key.as_deref(), url.as_ref()) {
        return Checked::Off;
    }
    let (Some(key), Some(url)) = (key, url) else { return Checked::Off };
    let Some(_checking) = Checking::begin() else { return Checked::Busy };
    let stopping = app.clone();
    let mut builder = app
        .updater_builder()
        .pubkey(key)
        .timeout(TIMEOUT)
        .on_before_exit(move || crate::shell::stop(&stopping));
    if let Some(target) = exact_target(tauri::utils::platform::bundle_type(), std::env::consts::ARCH) {
        builder = builder.target(target);
    }
    let updater = match builder.endpoints(vec![url]).and_then(|b| b.build()) {
        Ok(updater) => updater,
        Err(e) => {
            failed(app, "update_setup_failed", trouble(&e));
            return Checked::Failed(trouble(&e));
        }
    };
    match updater.check().await {
        Ok(Some(update)) => {
            crate::shell::note(app, "update_found");
            Checked::Found(Box::new(update))
        }
        Ok(None) => Checked::Current,
        Err(e) => {
            failed(app, "update_check_failed", trouble(&e));
            Checked::Failed(trouble(&e))
        }
    }
}

async fn deliver<R: Runtime>(app: &AppHandle<R>, lang: Lang, update: Update, asked: bool) {
    if asked {
        if !ask(app, lang, &update).await {
            crate::shell::note(app, "update_later");
            return;
        }
        while crate::shell::status_of(app).busy() {
            tokio::time::sleep(BUSY_RETRY).await;
        }
        return install(app, lang, update, true).await;
    }
    loop {
        match next_step(crate::shell::status_of(app).busy(), window_shown(app), automatic()) {
            Step::WaitIdle => tokio::time::sleep(BUSY_RETRY).await,
            Step::WaitWindow => tokio::time::sleep(SHOWN_RETRY).await,
            Step::Install => return install(app, lang, update, false).await,
            Step::Ask => {
                if ask(app, lang, &update).await {
                    install(app, lang, update, true).await;
                } else {
                    crate::shell::note(app, "update_later");
                }
                return;
            }
        }
    }
}

async fn ask<R: Runtime>(app: &AppHandle<R>, lang: Lang, update: &Update) -> bool {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .message(lang.update_body(&update.version, &update.current_version, update.body.as_deref()))
        .title(lang.update_title())
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(lang.update_install().into(), lang.update_later().into()))
        .show(move |install| {
            let _ = tx.send(install);
        });
    rx.await.unwrap_or(false)
}

async fn install<R: Runtime>(app: &AppHandle<R>, lang: Lang, update: Update, tell: bool) {
    crate::shell::note(app, "update_downloading");
    if tell {
        if let Some(bridge) = app.try_state::<crate::bridge::Bridge>() {
            bridge.tell(lang.update_title(), lang.update_downloading(), None);
        }
    }
    match update.download_and_install(|_, _| {}, || {}).await {
        Ok(()) => {
            crate::shell::note(app, "update_installed");
            app.restart();
        }
        Err(e) => {
            failed(app, "update_failed", trouble(&e));
            if tell {
                crate::shell::say(
                    app,
                    lang.update_failed_title(),
                    &lang.update_failed(trouble(&e)),
                    MessageDialogKind::Error,
                    true,
                );
            }
        }
    }
}
