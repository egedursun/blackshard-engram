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

pub fn schedule<R: Runtime>(app: &AppHandle<R>, lang: Lang) {
    let (key, url) = (pubkey(), endpoint());
    if !enabled(tauri::is_dev(), key.as_deref(), url.as_ref()) {
        return;
    }
    let (Some(key), Some(url)) = (key, url) else { return };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(first_check()).await;
        loop {
            if let Some(update) = find(&app, &key, &url).await {
                deliver(&app, lang, update).await;
            }
            tokio::time::sleep(EVERY).await;
        }
    });
}

fn window_shown<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.get_webview_window(crate::shell::MAIN)
        .is_some_and(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false))
        && !crate::shell::resting(app)
}

async fn find<R: Runtime>(app: &AppHandle<R>, key: &str, url: &Url) -> Option<Update> {
    let stopping = app.clone();
    let mut builder = app
        .updater_builder()
        .pubkey(key)
        .timeout(TIMEOUT)
        .on_before_exit(move || crate::shell::stop(&stopping));
    if let Some(target) = exact_target(tauri::utils::platform::bundle_type(), std::env::consts::ARCH) {
        builder = builder.target(target);
    }
    let updater = match builder.endpoints(vec![url.clone()]).and_then(|b| b.build()) {
        Ok(updater) => updater,
        Err(_) => {
            crate::shell::note(app, "update_setup_failed");
            return None;
        }
    };
    match updater.check().await {
        Ok(Some(update)) => {
            crate::shell::note(app, "update_found");
            Some(update)
        }
        Ok(None) => None,
        Err(_) => {
            crate::shell::note(app, "update_check_failed");
            None
        }
    }
}

async fn deliver<R: Runtime>(app: &AppHandle<R>, lang: Lang, update: Update) {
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
        .message(lang.update_body(&update.version, &update.current_version))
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
            crate::shell::note(app, "update_failed");
            if tell {
                app.dialog()
                    .message(lang.update_failed(&e.to_string()))
                    .title(lang.update_title())
                    .kind(MessageDialogKind::Error)
                    .buttons(MessageDialogButtons::OkCustom(lang.ok().into()))
                    .show(|_| {});
            }
        }
    }
}
