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
    app.try_state::<AppState>().and_then(|s| s.screen_profile_id()).as_deref() == Some(profile)
}

pub fn emit_shown<R: Runtime, S: Serialize + Clone>(app: &AppHandle<R>, profile: &str, event: &str, payload: S) {
    crate::mobile::forward(Some(profile), event, &payload);
    if shown(app, profile) {
        use tauri::Emitter;
        let _ = app.emit(event, payload);
    }
}

pub fn emit_for<R: Runtime, S: Serialize + Clone>(app: &AppHandle<R>, profile: &str, event: &str, payload: S) {
    crate::mobile::forward(Some(profile), event, &payload);
    use tauri::Emitter;
    let _ = app.emit(event, payload);
}

pub fn emit_desktop<R: Runtime, S: Serialize + Clone>(app: &AppHandle<R>, event: &str, payload: S) {
    use tauri::Emitter;
    let _ = app.emit(event, payload);
}

pub fn emit_all<R: Runtime, S: Serialize + Clone>(app: &AppHandle<R>, event: &str, payload: S) {
    crate::mobile::forward(None, event, &payload);
    use tauri::Emitter;
    let _ = app.emit(event, payload);
}

pub fn send<R: Runtime>(app: &AppHandle<R>, profile: &str, kind: Kind, title: &str, body: &str) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let Some(runtime) = state.runtime(profile) else { return };
    let allowed = load(&runtime.data).unwrap_or_default().allows(kind);
    if !allowed || body.trim().is_empty() {
        return;
    }
    if matches!(kind, Kind::Proactive | Kind::Waiting) {
        crate::mobile::notify(profile, title, body, "chat");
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

#[cfg(test)]
mod tests {
    #[test]
    fn every_event_leaves_through_these_helpers_so_a_phone_hears_only_its_own_profile() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut stack = vec![root.clone()];
        let mut raw = Vec::new();
        while let Some(dir) = stack.pop() {
            for entry in std::fs::read_dir(&dir).unwrap().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    stack.push(path);
                    continue;
                }
                let rel = path.strip_prefix(&root).unwrap().to_string_lossy().replace('\\', "/");
                if path.extension().is_none_or(|e| e != "rs") || rel == "alerts.rs" || rel == "serve/stdio.rs" {
                    continue;
                }
                let text = std::fs::read_to_string(&path).unwrap();
                for (n, line) in text.lines().enumerate() {
                    if line.contains(".emit(") || line.contains("Emitter::emit(") || line.contains(".emit_to(") {
                        raw.push(format!("{rel}:{}", n + 1));
                    }
                }
            }
        }
        assert!(raw.is_empty(), "emit through crate::alerts (emit_all, emit_for, emit_shown or emit_desktop): {raw:?}");
    }
}
