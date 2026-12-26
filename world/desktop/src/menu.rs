use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::{AppHandle, Runtime};

use crate::words::Lang;

pub const OPEN: &str = "open";
pub const QUIT: &str = "quit";
pub const ABOUT: &str = "about";
pub const LOGS: &str = "logs";
pub const STATUS: &str = "status";
pub const UPDATES: &str = "updates";

pub struct StatusItem<R: Runtime>(pub std::sync::Mutex<MenuItem<R>>);

impl<R: Runtime> StatusItem<R> {
    pub fn set(&self, item: MenuItem<R>) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = item;
    }

    pub fn text(&self, text: &str) {
        let _ = self.0.lock().unwrap_or_else(|e| e.into_inner()).set_text(text);
    }
}

pub const SEPARATOR: &str = "";
pub const TRAY: &[&str] = &[OPEN, STATUS, SEPARATOR, ABOUT, UPDATES, LOGS, SEPARATOR, QUIT];
pub const APP_ITEMS: &[&str] = &[ABOUT, UPDATES, LOGS, QUIT];
pub const ACTIONS: &[&str] = &[OPEN, QUIT, ABOUT, LOGS, UPDATES];

pub fn text(lang: Lang, id: &str, status: &str) -> String {
    match id {
        OPEN => lang.open().into(),
        STATUS => status.into(),
        ABOUT => lang.about().into(),
        UPDATES => lang.check_updates().into(),
        LOGS => lang.open_logs().into(),
        QUIT => lang.quit().into(),
        _ => String::new(),
    }
}

pub fn tray<R: Runtime>(app: &AppHandle<R>, lang: Lang, status: &str) -> tauri::Result<(Menu<R>, MenuItem<R>)> {
    let menu = Menu::new(app)?;
    let mut state = None;
    for id in TRAY {
        if *id == SEPARATOR {
            menu.append(&PredefinedMenuItem::separator(app)?)?;
            continue;
        }
        let item = MenuItem::with_id(app, *id, text(lang, id, status), *id != STATUS, None::<&str>)?;
        menu.append(&item)?;
        if *id == STATUS {
            state = Some(item);
        }
    }
    let state = match state {
        Some(state) => state,
        None => MenuItem::with_id(app, STATUS, status, false, None::<&str>)?,
    };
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
            &MenuItem::with_id(app, ABOUT, lang.menu_title(&text(lang, ABOUT, "")), true, None::<&str>)?,
            &MenuItem::with_id(app, UPDATES, lang.menu_title(&text(lang, UPDATES, "")), true, None::<&str>)?,
            &MenuItem::with_id(app, LOGS, lang.menu_title(&text(lang, LOGS, "")), true, None::<&str>)?,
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
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::bring_all_to_front(app, Some(w.bring_all_to_front))?,
        ],
    )?;
    Menu::with_items(app, &[&main, &edit, &view, &window])
}
