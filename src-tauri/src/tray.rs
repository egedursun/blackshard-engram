use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime, Window, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::state::AppState;

const ID: &str = "main";
#[cfg(target_os = "macos")]
const APP_QUIT: &str = "app-quit";
const CLOSE_NOTE: &str = ".close-note-shown";

static TRAY: AtomicBool = AtomicBool::new(false);

pub fn installed() -> bool {
    TRAY.load(Ordering::SeqCst)
}
static QUITTING: AtomicBool = AtomicBool::new(false);

fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let open = MenuItem::with_id(app, "open", crate::t!("core.tray.open"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", crate::t!("core.tray.quit"), true, None::<&str>)?;
    Menu::with_items(app, &[&open, &quit])
}

#[cfg(target_os = "linux")]
fn shown() -> bool {
    let Ok(session) = zbus::blocking::Connection::session() else { return false };
    let Ok(bus) = zbus::blocking::fdo::DBusProxy::new(&session) else { return false };
    zbus::names::BusName::try_from("org.kde.StatusNotifierWatcher").ok().and_then(|name| bus.name_has_owner(name).ok()).unwrap_or(false)
}

#[cfg(not(target_os = "linux"))]
fn shown() -> bool {
    true
}

pub fn install<R: Runtime>(app: &AppHandle<R>) {
    let built = menu(app).and_then(|menu| {
        let mut builder = TrayIconBuilder::with_id(ID)
            .tooltip("BlackShard")
            .menu(&menu)
            .show_menu_on_left_click(cfg!(target_os = "macos"))
            .on_menu_event(|app, event| match event.id().as_ref() {
                "open" => show(app),
                "quit" => request_quit(app),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                    if !cfg!(target_os = "macos") {
                        show(tray.app_handle());
                    }
                }
            });
        if cfg!(target_os = "macos") {
            builder = builder.icon_templated(tauri::include_image!("icons/tray.png"));
        } else if let Some(icon) = app.default_window_icon() {
            builder = builder.icon(icon.clone());
        }
        builder.build(app)
    });
    TRAY.store(built.is_ok() && shown(), Ordering::SeqCst);
    #[cfg(target_os = "macos")]
    let _ = install_app_menu(app);
}

#[cfg(target_os = "macos")]
fn install_app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    use tauri::menu::MenuItemKind;
    let menu = Menu::default(app)?;
    if let Some(MenuItemKind::Submenu(first)) = menu.items()?.into_iter().next() {
        if let Some(last @ MenuItemKind::Predefined(_)) = first.items()?.pop() {
            first.remove(&last)?;
        }
        first.append(&MenuItem::with_id(app, APP_QUIT, crate::t!("core.tray.quit_app"), true, Some("CmdOrCtrl+Q"))?)?;
    }
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id().as_ref() == APP_QUIT {
            request_quit(app);
        }
    });
    Ok(())
}

pub fn relabel<R: Runtime>(app: &AppHandle<R>) {
    if let Some(tray) = app.tray_by_id(ID) {
        if let Ok(menu) = menu(app) {
            let _ = tray.set_menu(Some(menu));
        }
    }
    #[cfg(target_os = "macos")]
    if let Some(tauri::menu::MenuItemKind::Submenu(first)) = app.menu().and_then(|m| m.items().ok()).and_then(|items| items.into_iter().next()) {
        if let Some(tauri::menu::MenuItemKind::MenuItem(quit)) = first.get(APP_QUIT) {
            let _ = quit.set_text(crate::t!("core.tray.quit_app"));
        }
    }
}

pub fn show<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        if QUITTING.load(Ordering::SeqCst) {
            return;
        }
        api.prevent_close();
        let _ = window.hide();
        note_once(window.app_handle());
    }
}

fn note_once<R: Runtime>(app: &AppHandle<R>) {
    let Ok(dir) = app.path().app_data_dir() else { return };
    let marker = dir.join(CLOSE_NOTE);
    if marker.exists() || std::fs::write(&marker, b"").is_err() {
        return;
    }
    let body = if cfg!(target_os = "macos") {
        crate::t!("core.tray.closed_macos")
    } else if TRAY.load(Ordering::SeqCst) {
        crate::t!("core.tray.closed_tray")
    } else {
        crate::t!("core.tray.closed_no_tray")
    };
    app.dialog().message(body).title(crate::t!("core.tray.closed_title")).kind(MessageDialogKind::Info).show(|_| {});
}

pub fn request_quit<R: Runtime>(app: &AppHandle<R>) {
    let open = app.try_state::<AppState>().map(|s| s.open_runtimes().len()).unwrap_or(0);
    if open == 0 {
        quit(app);
        return;
    }
    let handle = app.clone();
    app.dialog()
        .message(crate::t!("core.tray.quit_body", count = open))
        .title(crate::t!("core.tray.quit_title"))
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(crate::t!("core.tray.quit_action"), crate::t!("core.tray.cancel")))
        .show(move |confirmed| {
            if confirmed {
                quit(&handle);
            }
        });
}

fn quit<R: Runtime>(app: &AppHandle<R>) {
    if crate::desktop::ending::ending() {
        quit_now(app);
        return;
    }
    let waiting = app.try_state::<AppState>().map(|s| crate::collective::syncing_on_leave(&s, s.open_runtimes().iter().map(|r| r.data.profile_id.clone()))).unwrap_or_default();
    if waiting.is_empty() {
        quit_now(app);
        return;
    }
    show(app);
    crate::alerts::emit_desktop(app, crate::collective::LEAVE_EVENT, "quit");
}

pub fn restart<R: Runtime>(app: &AppHandle<R>) {
    QUITTING.store(true, Ordering::SeqCst);
    app.request_restart();
}

pub fn quit_now<R: Runtime>(app: &AppHandle<R>) {
    QUITTING.store(true, Ordering::SeqCst);
    app.exit(0);
}

pub fn on_exit_requested<R: Runtime>(app: &AppHandle<R>, api: &tauri::ExitRequestApi) {
    if QUITTING.load(Ordering::SeqCst) {
        return;
    }
    if crate::desktop::ending::ending() {
        QUITTING.store(true, Ordering::SeqCst);
        return;
    }
    api.prevent_exit();
    request_quit(app);
}
