use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::{AppHandle, Runtime};

use crate::words::Lang;

pub const OPEN: &str = "open";
pub const QUIT: &str = "quit";
pub const ABOUT: &str = "about";
pub const LOGS: &str = "logs";
pub const STATUS: &str = "status";
pub const CHECK: &str = "check_updates";

pub struct StatusItem<R: Runtime>(pub std::sync::Mutex<MenuItem<R>>);

impl<R: Runtime> StatusItem<R> {
    pub fn set(&self, item: MenuItem<R>) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = item;
    }

    pub fn text(&self, text: &str) {
        let _ = self.0.lock().unwrap_or_else(|e| e.into_inner()).set_text(text);
    }
}

pub fn tray<R: Runtime>(app: &AppHandle<R>, lang: Lang, status: &str) -> tauri::Result<(Menu<R>, MenuItem<R>)> {
    let open = MenuItem::with_id(app, OPEN, lang.open(), true, None::<&str>)?;
    let state = MenuItem::with_id(app, STATUS, status, false, None::<&str>)?;
    let about = MenuItem::with_id(app, ABOUT, lang.about(), true, None::<&str>)?;
    let check = MenuItem::with_id(app, CHECK, lang.update_check(), true, None::<&str>)?;
    let logs = MenuItem::with_id(app, LOGS, lang.open_logs(), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT, lang.quit(), true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &open,
            &state,
            &PredefinedMenuItem::separator(app)?,
            &about,
            &check,
            &logs,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    Ok((menu, state))
}

#[cfg(target_os = "macos")]
pub fn app<R: Runtime>(app: &AppHandle<R>, lang: Lang) -> tauri::Result<Menu<R>> {
    use tauri::menu::Submenu;
    let w = lang.menu();
    let name = crate::shell::TITLE;
    let main = Submenu::with_items(
        app,
        name,
        true,
        &[
            &MenuItem::with_id(app, ABOUT, lang.about(), true, None::<&str>)?,
            &MenuItem::with_id(app, CHECK, lang.update_check(), true, None::<&str>)?,
            &MenuItem::with_id(app, LOGS, lang.open_logs(), true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, Some(w.services))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, Some(w.hide))?,
            &PredefinedMenuItem::hide_others(app, Some(w.hide_others))?,
            &PredefinedMenuItem::show_all(app, Some(w.show_all))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, QUIT, w.quit, true, Some("CmdOrCtrl+Q"))?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        w.edit,
        true,
        &[
            &PredefinedMenuItem::undo(app, Some(w.undo))?,
            &PredefinedMenuItem::redo(app, Some(w.redo))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some(w.cut))?,
            &PredefinedMenuItem::copy(app, Some(w.copy))?,
            &PredefinedMenuItem::paste(app, Some(w.paste))?,
            &PredefinedMenuItem::select_all(app, Some(w.select_all))?,
        ],
    )?;
    let view = Submenu::with_items(app, w.view, true, &[&PredefinedMenuItem::fullscreen(app, Some(w.fullscreen))?])?;
    let window = Submenu::with_items(
        app,
        w.window,
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some(w.minimize))?,
            &PredefinedMenuItem::maximize(app, Some(w.zoom))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, Some(w.close_window))?,
        ],
    )?;
    Menu::with_items(app, &[&main, &edit, &view, &window])
}
