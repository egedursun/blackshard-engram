use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use engram_world_server::log::Stderr;
use engram_world_server::vault::Vault;
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::plugin::TauriPlugin;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Manager, RunEvent, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::StateFlags;

use crate::bridge::{self, Bridge, KeyStore};
use crate::links::{self, Downloads, Route};
use crate::screen;
use crate::server::{Failure, Place, Running, Server};
use crate::words::Lang;

pub const MAIN: &str = "main";
pub const TITLE: &str = "Engram World";
pub const OPEN: &str = "open";
pub const QUIT: &str = "quit";
pub const BLANK: &str = "about:blank";
pub const SHOWN_EVENT: &str = "engram-window";
const APP_PLACES: [&str; 2] = ["tauri://localhost", "http://tauri.localhost"];

pub struct Screen {
    pub url: WebviewUrl,
    pub page: Url,
    pub server: Url,
    pub own: Vec<Url>,
}

#[derive(Default)]
pub struct Tray(pub AtomicBool);

impl Tray {
    pub fn set(&self, installed: bool) {
        self.0.store(installed, Ordering::SeqCst);
    }

    pub fn installed(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

pub fn context<R: Runtime>() -> tauri::Context<R> {
    tauri::generate_context!()
}

pub fn run() {
    tauri::Builder::default()
        .plugin(single_instance())
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED | StateFlags::FULLSCREEN)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(crate::updater::plugin())
        .invoke_handler(bridge::handler())
        .setup(|app| {
            start(app.handle());
            Ok(())
        })
        .build(context())
        .expect("Engram World failed to start")
        .run(on_event);
}

pub fn single_instance<R: Runtime>() -> TauriPlugin<R> {
    tauri_plugin_single_instance::init(|app, _, _| reveal(app))
}

pub fn screen_port(config: &tauri::Config) -> Option<u16> {
    if !tauri::is_dev() {
        return None;
    }
    config.build.dev_url.as_ref().and_then(|u| u.port_or_known_default())
}

fn vault() -> Box<dyn Vault> {
    #[cfg(feature = "probe")]
    return crate::probe::vault();
    #[cfg(not(feature = "probe"))]
    Box::new(engram_world_server::vault::Keychain)
}

fn keys() -> Box<dyn KeyStore> {
    #[cfg(feature = "probe")]
    return Box::new(bridge::Memory::default());
    #[cfg(not(feature = "probe"))]
    Box::new(bridge::Keychain)
}

fn start<R: Runtime>(app: &AppHandle<R>) {
    let lang = Lang::current();
    let place = match Place::from_env(tauri::is_dev(), screen_port(app.config())) {
        Ok(place) => place,
        Err(failure) => return refuse(app, lang, &failure),
    };
    let launched = launch(app, &place, vault().as_ref()).and_then(|url| {
        connect(app, Bridge::new(keys(), Box::new(bridge::System(app.clone())), &place.data)).map_err(|e| Failure::Listen(e.to_string()))?;
        Ok(url)
    });
    if let Err(failure) = launched {
        return refuse(app, lang, &failure);
    }
    let tray = install_tray(app, lang);
    if let Err(e) = &tray {
        eprintln!("Engram World tray: {e}");
        let _ = fallback_menu(app, lang);
    }
    app.state::<Tray>().set(tray.is_ok());
    if let Err(e) = show(app) {
        refuse(app, lang, &Failure::Listen(e.to_string()));
    }
    crate::updater::schedule(app, lang);
}

pub fn tray_image(scale: f64) -> tauri::image::Image<'static> {
    if scale >= 1.5 {
        tauri::include_image!("icons/gen/tray/tray@2x.png")
    } else {
        tauri::include_image!("icons/gen/tray/tray.png")
    }
}

pub fn launch<R: Runtime>(app: &AppHandle<R>, place: &Place, vault: &dyn Vault) -> Result<WebviewUrl, Failure> {
    let dev = tauri::is_dev();
    let assets = screen::Bundle::new(app.asset_resolver());
    let server = Server::start(place, vault, Arc::new(Stderr), |addr| {
        if dev {
            axum::Router::new()
        } else {
            screen::router(assets, addr)
        }
    })?;
    let served = server.url().parse::<Url>().map_err(|e| Failure::Listen(e.to_string()))?;
    let url = if dev {
        WebviewUrl::App("index.html".into())
    } else {
        WebviewUrl::External(served.clone())
    };
    let dev_url = app.config().build.dev_url.clone().filter(|_| dev);
    let page = dev_url.clone().unwrap_or_else(|| served.clone());
    let mut own = vec![served.clone()];
    own.extend(dev_url);
    own.extend(APP_PLACES.iter().filter_map(|p| p.parse().ok()));
    app.manage(Running::new(server));
    app.manage(Screen {
        url: url.clone(),
        page,
        server: served,
        own,
    });
    app.manage(Tray::default());
    app.manage(Downloads::default());
    Ok(url)
}

pub fn connect<R: Runtime>(app: &AppHandle<R>, bridge: Bridge) -> tauri::Result<()> {
    let remote = app.try_state::<Screen>().map(|s| s.server.clone());
    bridge::allow(app, MAIN, remote.as_ref())?;
    app.manage(bridge);
    Ok(())
}

fn own_places<R: Runtime>(app: &AppHandle<R>, url: &WebviewUrl) -> Vec<Url> {
    if let Some(screen) = app.try_state::<Screen>() {
        return screen.own.clone();
    }
    let mut own: Vec<Url> = APP_PLACES.iter().filter_map(|p| p.parse().ok()).collect();
    if let WebviewUrl::External(url) = url {
        own.push(url.clone());
    }
    own
}

fn open_elsewhere<R: Runtime>(app: &AppHandle<R>, url: &Url) {
    if let Err(e) = app.opener().open_url(url.as_str(), None::<&str>) {
        eprintln!("Engram World could not open a link: {e}");
    }
}

pub fn open_window<R: Runtime>(app: &AppHandle<R>, url: WebviewUrl) -> tauri::Result<WebviewWindow<R>> {
    let mut config = app.config().app.windows.iter().find(|w| w.label == MAIN).cloned().unwrap_or_default();
    config.label = MAIN.into();
    config.title = TITLE.into();
    let own = own_places(app, &url);
    #[cfg(feature = "probe")]
    let url = crate::probe::url(url);
    config.url = url;
    let lang = Lang::current();
    let (navigating, opening) = (app.clone(), app.clone());
    let (own_nav, own_new) = (own.clone(), own);
    let builder = WebviewWindowBuilder::from_config(app, &config)?
        .on_navigation(move |url| match links::route(url, &own_nav) {
            Route::InApp => true,
            Route::Browser => {
                open_elsewhere(&navigating, url);
                false
            }
            Route::Refuse => false,
        })
        .on_new_window(move |url, _| match links::route(&url, &own_new) {
            Route::InApp => NewWindowResponse::Allow,
            Route::Browser => {
                open_elsewhere(&opening, &url);
                NewWindowResponse::Deny
            }
            Route::Refuse => NewWindowResponse::Deny,
        })
        .on_download(move |webview, event| download(webview.app_handle(), lang, event));
    #[cfg(feature = "probe")]
    let builder = crate::probe::watch(builder);
    let window = builder.build()?;
    window.show()?;
    window.set_focus()?;
    #[cfg(feature = "probe")]
    crate::probe::start(window.clone());
    Ok(window)
}

fn download<R: Runtime>(app: &AppHandle<R>, lang: Lang, event: DownloadEvent<'_>) -> bool {
    match event {
        DownloadEvent::Requested { url, destination } => {
            let Some(dir) = app.path().download_dir().ok().or_else(|| destination.parent().map(PathBuf::from)) else {
                return false;
            };
            let target = links::destination(&dir, destination);
            *destination = target.clone();
            if let Some(downloads) = app.try_state::<Downloads>() {
                downloads.begin(&url, target);
            }
            true
        }
        DownloadEvent::Finished { url, path, success } => {
            let known = app.try_state::<Downloads>().and_then(|d| d.finish(&url));
            if let Some(path) = path.or(known) {
                confirm(app, lang, path, success);
            }
            true
        }
        _ => true,
    }
}

fn confirm<R: Runtime>(app: &AppHandle<R>, lang: Lang, path: PathBuf, success: bool) {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if !success {
        app.dialog()
            .message(lang.not_saved(&name))
            .title(TITLE)
            .kind(MessageDialogKind::Error)
            .show(|_| {});
        return;
    }
    let handle = app.clone();
    app.dialog()
        .message(lang.saved(&name))
        .title(TITLE)
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(lang.show_in_folder().into(), lang.ok().into()))
        .show(move |show| {
            if show {
                let _ = handle.opener().reveal_item_in_dir(&path);
            }
        });
}

fn install_tray<R: Runtime>(app: &AppHandle<R>, lang: Lang) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, OPEN, lang.open(), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT, lang.quit(), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut builder = TrayIconBuilder::with_id(MAIN);
    if cfg!(target_os = "macos") {
        let scale = app.primary_monitor().ok().flatten().map(|m| m.scale_factor()).unwrap_or(2.0);
        builder = builder.icon_templated(tray_image(scale));
    } else if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder
        .tooltip(TITLE)
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if !cfg!(target_os = "macos") {
                    reveal(tray.app_handle());
                }
            }
        })
        .build(app)?;
    Ok(())
}

pub fn on_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
    match id {
        OPEN => reveal(app),
        QUIT => app.exit(0),
        _ => {}
    }
}

fn fallback_menu<R: Runtime>(app: &AppHandle<R>, lang: Lang) -> tauri::Result<()> {
    let menu = if cfg!(target_os = "macos") {
        Menu::default(app)?
    } else {
        let quit = MenuItem::with_id(app, QUIT, lang.quit(), true, Some("CmdOrCtrl+Q"))?;
        Menu::with_items(app, &[&Submenu::with_items(app, TITLE, true, &[&quit])?])?
    };
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| on_menu(app, event.id().as_ref()));
    Ok(())
}

fn refuse<R: Runtime>(app: &AppHandle<R>, lang: Lang, failure: &Failure) {
    let message = lang.failure(failure);
    eprintln!("{message}");
    let handle = app.clone();
    app.dialog()
        .message(message)
        .title(TITLE)
        .kind(MessageDialogKind::Error)
        .show(move |_| handle.exit(1));
}

fn show<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<WebviewWindow<R>> {
    let Some(window) = app.get_webview_window(MAIN) else {
        let url = app
            .try_state::<Screen>()
            .map(|s| s.url.clone())
            .unwrap_or_else(|| WebviewUrl::App("index.html".into()));
        return open_window(app, url);
    };
    let resting = window.url().map(|u| u.scheme() == "about").unwrap_or(false);
    if resting {
        if let Some(screen) = app.try_state::<Screen>() {
            window.navigate(screen.page.clone())?;
        }
    }
    window.unminimize()?;
    window.show()?;
    window.set_focus()?;
    let _ = window.eval(shown_script(true));
    Ok(window)
}

pub fn shown_script(visible: bool) -> String {
    format!("window.dispatchEvent(new CustomEvent('{SHOWN_EVENT}', {{ detail: {{ visible: {visible} }} }}))")
}

pub fn tell_shown<R: Runtime>(app: &AppHandle<R>) -> Option<bool> {
    let window = app.get_webview_window(MAIN)?;
    let shown = window.is_visible().unwrap_or(true) && !window.is_minimized().unwrap_or(false);
    window.eval(shown_script(shown)).ok()?;
    Some(shown)
}

pub fn reveal<R: Runtime>(app: &AppHandle<R>) {
    if app.get_webview_window(MAIN).is_none() && app.try_state::<Screen>().is_none() {
        return;
    }
    if let Err(e) = show(app) {
        eprintln!("Engram World could not open its window: {e}");
    }
}

pub fn rest<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window(MAIN) else { return };
    let _ = window.hide();
    if let Ok(blank) = BLANK.parse() {
        let _ = window.navigate(blank);
    }
}

fn tray_installed<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.try_state::<Tray>().is_some_and(|t| t.installed())
}

pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: RunEvent) {
    match event {
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::CloseRequested { api, .. },
            ..
        } if label == MAIN && tray_installed(app) => {
            api.prevent_close();
            rest(app);
        }
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Resized(_) | WindowEvent::Focused(_),
            ..
        } if label == MAIN => {
            tell_shown(app);
        }
        RunEvent::Exit => stop(app),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen {
            has_visible_windows: false, ..
        } => reveal(app),
        _ => {}
    }
}

pub fn stop<R: Runtime>(app: &AppHandle<R>) {
    if let Some(running) = app.try_state::<Running>() {
        running.stop();
    }
}
