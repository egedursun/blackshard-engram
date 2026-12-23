use std::sync::Arc;

use engram_world_server::log::Stderr;
use engram_world_server::vault::Vault;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_window_state::StateFlags;

use crate::screen;
use crate::server::{Failure, Place, Running, Server};
use crate::words::Lang;

pub const MAIN: &str = "main";
pub const TITLE: &str = "Engram World";
const OPEN: &str = "open";
const QUIT: &str = "quit";

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| reveal(app)))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED | StateFlags::FULLSCREEN)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            start(app.handle());
            Ok(())
        })
        .on_window_event(on_window_event)
        .build(tauri::generate_context!())
        .expect("Engram World failed to start")
        .run(on_event);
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

fn start<R: Runtime>(app: &AppHandle<R>) {
    let lang = Lang::current();
    let place = Place::from_env(tauri::is_dev(), screen_port(app.config()));
    match launch(app, &place, vault().as_ref()) {
        Ok(url) => {
            let _ = install_tray(app, lang);
            if let Err(e) = open_window(app, url) {
                refuse(app, lang, &Failure::Listen(e.to_string()));
            }
        }
        Err(failure) => refuse(app, lang, &failure),
    }
}

pub fn launch<R: Runtime>(app: &AppHandle<R>, place: &Place, vault: &dyn Vault) -> Result<WebviewUrl, Failure> {
    let dev = tauri::is_dev();
    let assets = app.asset_resolver();
    let server = Server::start(place, vault, Arc::new(Stderr), |addr| {
        if dev {
            axum::Router::new()
        } else {
            screen::router(assets, addr)
        }
    })?;
    let url = if dev {
        WebviewUrl::App("index.html".into())
    } else {
        WebviewUrl::External(server.url().parse::<tauri::Url>().map_err(|e| Failure::Listen(e.to_string()))?)
    };
    app.manage(Running::new(server));
    Ok(url)
}

pub fn open_window<R: Runtime>(app: &AppHandle<R>, url: WebviewUrl) -> tauri::Result<WebviewWindow<R>> {
    let mut config = app.config().app.windows.iter().find(|w| w.label == MAIN).cloned().unwrap_or_default();
    config.label = MAIN.into();
    config.title = TITLE.into();
    #[cfg(feature = "probe")]
    let url = crate::probe::url(url);
    config.url = url;
    let builder = WebviewWindowBuilder::from_config(app, &config)?;
    #[cfg(feature = "probe")]
    let builder = crate::probe::watch(builder);
    let window = builder.build()?;
    window.show()?;
    window.set_focus()?;
    #[cfg(feature = "probe")]
    crate::probe::start(window.clone());
    Ok(window)
}

fn install_tray<R: Runtime>(app: &AppHandle<R>, lang: Lang) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, OPEN, lang.open(), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT, lang.quit(), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut builder = TrayIconBuilder::with_id(MAIN);
    if cfg!(target_os = "macos") {
        builder = builder.icon_templated(tauri::include_image!("icons/gen/tray/44x44.png"));
    } else if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder
        .tooltip(TITLE)
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| match event.id().as_ref() {
            OPEN => reveal(app),
            QUIT => app.exit(0),
            _ => {}
        })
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

pub fn reveal<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        if window.label() == MAIN {
            api.prevent_close();
            let _ = window.hide();
        }
    }
}

pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: RunEvent) {
    match event {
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
