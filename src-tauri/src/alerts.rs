use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub const SETTING: &str = "notifications";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Waiting,
    Triggers,
    Proactive,
    Helpers,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub waiting: bool,
    pub triggers: bool,
    pub proactive: bool,
    pub helpers: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { waiting: true, triggers: true, proactive: true, helpers: true }
    }
}

impl Settings {
    fn allows(&self, kind: Kind) -> bool {
        match kind {
            Kind::Waiting => self.waiting,
            Kind::Triggers => self.triggers,
            Kind::Proactive => self.proactive,
            Kind::Helpers => self.helpers,
        }
    }
}

pub fn load(data: &UserData) -> AppResult<Settings> {
    let raw = crate::db::get_setting(&*data.conn()?, SETTING)?;
    Ok(crate::lenient::settings(raw.as_deref(), |_: &Settings| true))
}

pub fn save(data: &UserData, settings: &Settings) -> AppResult<Settings> {
    let text = serde_json::to_string(settings).map_err(|e| AppError::Internal(e.to_string()))?;
    crate::db::set_setting(&*data.conn()?, SETTING, &text)?;
    Ok(settings.clone())
}

pub fn shown<R: Runtime>(app: &AppHandle<R>, profile: &str) -> bool {
    app.try_state::<AppState>().and_then(|s| s.active_profile_id().ok().flatten()).as_deref() == Some(profile)
}

pub fn emit_shown<R: Runtime, S: Serialize + Clone>(app: &AppHandle<R>, profile: &str, event: &str, payload: S) {
    if shown(app, profile) {
        use tauri::Emitter;
        let _ = app.emit(event, payload);
    }
}

pub fn send<R: Runtime>(app: &AppHandle<R>, profile: &str, kind: Kind, title: &str, body: &str) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let Some(runtime) = state.runtime(profile) else { return };
    let allowed = load(&runtime.data).unwrap_or_default().allows(kind);
    if !allowed || body.trim().is_empty() {
        return;
    }
    if !shown(app, profile) {
        state.note_unseen(profile);
        return;
    }
    use tauri_plugin_notification::NotificationExt;
    let _ = app.notification().builder().title(title).body(body).show();
}

pub fn unfocused<R: Runtime>(app: &AppHandle<R>) -> bool {
    !app.webview_windows().values().any(|w| w.is_focused().unwrap_or(false))
}
