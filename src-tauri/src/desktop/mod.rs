pub mod awake;
pub mod ending;
pub mod launch;

use tauri::{AppHandle, Manager, Runtime};

pub const AUTOSTART_ARG: &str = "--autostart";

pub fn started_at_login() -> bool {
    std::env::args().any(|arg| arg == AUTOSTART_ARG)
}

pub fn install<R: Runtime>(app: &AppHandle<R>, tray: bool) {
    if !(started_at_login() && tray) {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
    awake::start(app.clone());
    ending::install(app);
    launch::register_once(app);
}
