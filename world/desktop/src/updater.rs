use std::time::Duration;

use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Runtime, Url};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;

use crate::words::Lang;

pub const URL_ENV: &str = "ENGRAM_WORLD_UPDATE_URL";
pub const PUBKEY_ENV: &str = "ENGRAM_WORLD_UPDATER_PUBKEY";
pub const DEFAULT_URL: &str = "https://github.com/egedursun/blackshard-engram/releases/download/world-latest/latest.json";
pub const FIRST_CHECK: Duration = Duration::from_secs(90);
pub const EVERY: Duration = Duration::from_secs(12 * 60 * 60);
const TIMEOUT: Duration = Duration::from_secs(30);

pub fn world_only(url: &Url) -> bool {
    let path = url.path();
    url.scheme() == "https" && path.ends_with(".json") && !path.contains("/releases/latest/") && path.split('/').any(|part| part.starts_with("world-"))
}

pub fn endpoint_from(value: Option<&str>) -> Option<Url> {
    let raw = value.map(str::trim).filter(|v| !v.is_empty()).unwrap_or(DEFAULT_URL);
    raw.parse::<Url>().ok().filter(world_only)
}

pub fn endpoint() -> Option<Url> {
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
        tokio::time::sleep(FIRST_CHECK).await;
        loop {
            if check(&app, lang, &key, &url).await {
                return;
            }
            tokio::time::sleep(EVERY).await;
        }
    });
}

async fn check<R: Runtime>(app: &AppHandle<R>, lang: Lang, key: &str, url: &Url) -> bool {
    let mut builder = app.updater_builder().pubkey(key).timeout(TIMEOUT);
    if let Some(target) = exact_target(tauri::utils::platform::bundle_type(), std::env::consts::ARCH) {
        builder = builder.target(target);
    }
    let built = builder.endpoints(vec![url.clone()]).and_then(|b| b.build());
    let updater = match built {
        Ok(updater) => updater,
        Err(e) => {
            eprintln!("Engram World updater: {e}");
            return false;
        }
    };
    let update = match updater.check().await {
        Ok(Some(update)) => update,
        Ok(None) => return false,
        Err(e) => {
            eprintln!("Engram World updater: {e}");
            return false;
        }
    };
    let handle = app.clone();
    let body = lang.update_body(&update.version, &update.current_version);
    app.dialog()
        .message(body)
        .title(lang.update_title())
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(lang.update_install().into(), lang.update_later().into()))
        .show(move |install| {
            if !install {
                return;
            }
            tauri::async_runtime::spawn(async move {
                match update.download_and_install(|_, _| {}, || {}).await {
                    Ok(()) => handle.restart(),
                    Err(e) => {
                        handle
                            .dialog()
                            .message(lang.update_failed(&e.to_string()))
                            .title(lang.update_title())
                            .kind(MessageDialogKind::Error)
                            .show(|_| {});
                    }
                }
            });
        });
    true
}
