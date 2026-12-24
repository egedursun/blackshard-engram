use std::sync::Arc;

use axum::extract::State;
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::app::App;
use crate::http::{failure, signed_in};
use crate::text::Code;

pub const KEY: &str = "preferences";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Language {
    Tr,
    En,
}

fn on() -> bool {
    true
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Effort {
    Minimal,
    Low,
    Medium,
    High,
    Xhigh,
    Max,
}

impl Effort {
    pub fn as_str(self) -> &'static str {
        match self {
            Effort::Minimal => "minimal",
            Effort::Low => "low",
            Effort::Medium => "medium",
            Effort::High => "high",
            Effort::Xhigh => "xhigh",
            Effort::Max => "max",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Alerts {
    #[serde(default = "on")]
    pub waiting: bool,
    #[serde(default = "on")]
    pub triggers: bool,
    #[serde(default = "on")]
    pub proactive: bool,
    #[serde(default = "on")]
    pub robots: bool,
}

pub const ALL_ALERTS: Alerts = Alerts {
    waiting: true,
    triggers: true,
    proactive: true,
    robots: true,
};

impl Default for Alerts {
    fn default() -> Self {
        ALL_ALERTS
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stored {
    pub sound: bool,
    pub language: Option<Language>,
    #[serde(default)]
    pub alerts: Alerts,
    #[serde(default)]
    pub effort: Option<Effort>,
}

pub const DEFAULTS: Stored = Stored {
    sound: true,
    language: None,
    alerts: ALL_ALERTS,
    effort: None,
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct Preferences {
    pub sound: bool,
    pub language: Option<Language>,
    pub alerts: Alerts,
    pub effort: Option<Effort>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, TS)]
pub struct AlertsPatch {
    #[serde(default)]
    #[ts(optional)]
    pub waiting: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub triggers: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub proactive: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub robots: Option<bool>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, TS)]
pub struct PreferencesPatch {
    #[serde(default)]
    #[ts(optional)]
    pub sound: Option<bool>,
    #[serde(default, with = "maybe")]
    #[ts(as = "Option<Language>", optional = nullable)]
    pub language: Option<Option<Language>>,
    #[serde(default)]
    #[ts(optional)]
    pub alerts: Option<AlertsPatch>,
    #[serde(default, with = "maybe")]
    #[ts(as = "Option<Effort>", optional = nullable)]
    pub effort: Option<Option<Effort>>,
}

mod maybe {
    use serde::{Deserialize, Deserializer};

    pub fn deserialize<'de, D, T>(d: D) -> Result<Option<Option<T>>, D::Error>
    where
        D: Deserializer<'de>,
        T: Deserialize<'de>,
    {
        Option::<T>::deserialize(d).map(Some)
    }
}

fn view(stored: &Stored) -> Preferences {
    Preferences {
        sound: stored.sound,
        language: stored.language,
        alerts: stored.alerts,
        effort: stored.effort,
    }
}

fn settings_json(conn: &Connection, world_id: i64) -> rusqlite::Result<Option<Value>> {
    let text: Option<String> = conn
        .query_row("SELECT settings FROM worlds WHERE id = ?1", [world_id], |r| r.get(0))
        .optional()?;
    Ok(text.map(|t| serde_json::from_str(&t).unwrap_or_else(|_| serde_json::json!({}))))
}

pub fn load(conn: &Connection, world_id: i64) -> rusqlite::Result<Option<Stored>> {
    Ok(settings_json(conn, world_id)?.map(|all| all.get(KEY).cloned().and_then(|v| serde_json::from_value(v).ok()).unwrap_or(DEFAULTS)))
}

pub fn save(conn: &Connection, world_id: i64, stored: &Stored) -> rusqlite::Result<()> {
    let mut all = settings_json(conn, world_id)?.unwrap_or_else(|| serde_json::json!({}));
    if !all.is_object() {
        all = serde_json::json!({});
    }
    all[KEY] = serde_json::to_value(stored).unwrap_or_default();
    conn.execute("UPDATE worlds SET settings = ?2 WHERE id = ?1", params![world_id, all.to_string()])?;
    Ok(())
}

pub fn apply(mut stored: Stored, patch: &PreferencesPatch) -> Result<Stored, Code> {
    if let Some(v) = patch.sound {
        stored.sound = v;
    }
    if let Some(v) = patch.language {
        stored.language = v;
    }
    if let Some(e) = patch.effort {
        stored.effort = e;
    }
    if let Some(a) = &patch.alerts {
        let mut next = stored.alerts;
        next.waiting = a.waiting.unwrap_or(next.waiting);
        next.triggers = a.triggers.unwrap_or(next.triggers);
        next.proactive = a.proactive.unwrap_or(next.proactive);
        next.robots = a.robots.unwrap_or(next.robots);
        stored.alerts = next;
    }
    Ok(stored)
}

async fn read(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let (_, session) = match signed_in(&app, &headers) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    match load(&app.db(), session.world_id) {
        Ok(Some(stored)) => Json(view(&stored)).into_response(),
        _ => failure(Code::Storage),
    }
}

async fn change(State(app): State<Arc<App>>, headers: HeaderMap, body: Result<Json<PreferencesPatch>, axum::extract::rejection::JsonRejection>) -> Response {
    let (_, session) = match signed_in(&app, &headers) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    let Ok(Json(patch)) = body else { return failure(Code::BadRequest) };
    let db = app.db();
    let stored = match load(&db, session.world_id) {
        Ok(Some(stored)) => stored,
        _ => return failure(Code::Storage),
    };
    let next = match apply(stored, &patch) {
        Ok(next) => next,
        Err(code) => return failure(code),
    };
    if save(&db, session.world_id, &next).is_err() {
        return failure(Code::Storage);
    }
    Json(view(&next)).into_response()
}

pub fn router(app: Arc<App>) -> Router {
    Router::new().route("/api/preferences", get(read).patch(change)).with_state(app)
}

pub fn export(config: &ts_rs::Config) -> Result<(), String> {
    Preferences::export_all(config).map_err(|e| e.to_string())?;
    PreferencesPatch::export_all(config).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_patch_changes_only_what_it_names_and_old_overlapping_fields_are_ignored() {
        let patch: PreferencesPatch = serde_json::from_str(r#"{"language": "en", "wake_minutes": 30}"#).unwrap();
        let next = apply(DEFAULTS, &patch).unwrap();
        assert_eq!((next.language, next.sound), (Some(Language::En), true));
        let cleared: PreferencesPatch = serde_json::from_str(r#"{"language": null}"#).unwrap();
        assert_eq!(apply(next.clone(), &cleared).unwrap().language, None);
        let untouched: PreferencesPatch = serde_json::from_str("{}").unwrap();
        assert_eq!(apply(next.clone(), &untouched).unwrap(), next);
        let old: Stored = serde_json::from_str(r#"{"wake":true,"wake_minutes":5,"quiet_from":22,"quiet_to":9,"summary_every":5,"context_size":200000,"sound":false,"character":"male","language":"tr"}"#).unwrap();
        assert_eq!(
            old,
            Stored {
                sound: false,
                language: Some(Language::Tr),
                alerts: ALL_ALERTS,
                effort: None
            }
        );
        let quiet: PreferencesPatch = serde_json::from_str(r#"{"alerts": {"robots": false}}"#).unwrap();
        let next = apply(DEFAULTS, &quiet).unwrap();
        assert_eq!(next.alerts, Alerts { robots: false, ..ALL_ALERTS });
        let back: Stored = serde_json::from_str(&serde_json::to_string(&next).unwrap()).unwrap();
        assert_eq!(back, next);
        let deep: PreferencesPatch = serde_json::from_str(r#"{"effort": "high"}"#).unwrap();
        let next = apply(next, &deep).unwrap();
        assert_eq!(next.effort, Some(Effort::High));
        let reset: PreferencesPatch = serde_json::from_str(r#"{"effort": null}"#).unwrap();
        assert_eq!(apply(next, &reset).unwrap().effort, None);
    }
}
