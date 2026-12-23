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
pub enum Character {
    Male,
    Female,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Language {
    Tr,
    En,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
pub struct PreferenceLimits {
    pub wake_minutes_min: u32,
    pub wake_minutes_max: u32,
    pub hour_max: u8,
    pub summary_every_min: u32,
    pub summary_every_max: u32,
    pub context_size_min: u32,
    pub context_size_max: u32,
}

pub const LIMITS: PreferenceLimits = PreferenceLimits {
    wake_minutes_min: 1,
    wake_minutes_max: 999,
    hour_max: 23,
    summary_every_min: 1,
    summary_every_max: 50,
    context_size_min: 200_000,
    context_size_max: 1_000_000,
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stored {
    pub wake: bool,
    pub wake_minutes: u32,
    pub quiet_from: u8,
    pub quiet_to: u8,
    pub summary_every: u32,
    pub context_size: u32,
    pub sound: bool,
    pub character: Option<Character>,
    pub language: Option<Language>,
}

pub const DEFAULTS: Stored = Stored {
    wake: true,
    wake_minutes: 5,
    quiet_from: 22,
    quiet_to: 9,
    summary_every: 5,
    context_size: 200_000,
    sound: true,
    character: None,
    language: None,
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct Preferences {
    pub wake: bool,
    pub wake_minutes: u32,
    pub quiet_from: u8,
    pub quiet_to: u8,
    pub summary_every: u32,
    pub context_size: u32,
    pub sound: bool,
    pub character: Option<Character>,
    pub language: Option<Language>,
    pub limits: PreferenceLimits,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, TS)]
pub struct PreferencesPatch {
    #[serde(default)]
    #[ts(optional)]
    pub wake: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub wake_minutes: Option<u32>,
    #[serde(default)]
    #[ts(optional)]
    pub quiet_from: Option<u8>,
    #[serde(default)]
    #[ts(optional)]
    pub quiet_to: Option<u8>,
    #[serde(default)]
    #[ts(optional)]
    pub summary_every: Option<u32>,
    #[serde(default)]
    #[ts(optional)]
    pub context_size: Option<u32>,
    #[serde(default)]
    #[ts(optional)]
    pub sound: Option<bool>,
    #[serde(default, with = "maybe")]
    #[ts(as = "Option<Character>", optional = nullable)]
    pub character: Option<Option<Character>>,
    #[serde(default, with = "maybe")]
    #[ts(as = "Option<Language>", optional = nullable)]
    pub language: Option<Option<Language>>,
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
        wake: stored.wake,
        wake_minutes: stored.wake_minutes,
        quiet_from: stored.quiet_from,
        quiet_to: stored.quiet_to,
        summary_every: stored.summary_every,
        context_size: stored.context_size,
        sound: stored.sound,
        character: stored.character,
        language: stored.language,
        limits: LIMITS,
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
    let within = |v: u32, lo: u32, hi: u32| if (lo..=hi).contains(&v) { Ok(v) } else { Err(Code::BadRequest) };
    let hour = |h: u8| if h <= LIMITS.hour_max { Ok(h) } else { Err(Code::BadRequest) };
    if let Some(v) = patch.wake {
        stored.wake = v;
    }
    if let Some(v) = patch.wake_minutes {
        stored.wake_minutes = within(v, LIMITS.wake_minutes_min, LIMITS.wake_minutes_max)?;
    }
    if let Some(v) = patch.quiet_from {
        stored.quiet_from = hour(v)?;
    }
    if let Some(v) = patch.quiet_to {
        stored.quiet_to = hour(v)?;
    }
    if let Some(v) = patch.summary_every {
        stored.summary_every = within(v, LIMITS.summary_every_min, LIMITS.summary_every_max)?;
    }
    if let Some(v) = patch.context_size {
        stored.context_size = within(v, LIMITS.context_size_min, LIMITS.context_size_max)?;
    }
    if let Some(v) = patch.sound {
        stored.sound = v;
    }
    if let Some(v) = patch.character {
        stored.character = v;
    }
    if let Some(v) = patch.language {
        stored.language = v;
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
    fn a_patch_changes_only_what_it_names_and_keeps_to_the_limits() {
        let patch: PreferencesPatch = serde_json::from_str(r#"{"wake_minutes": 30, "character": "female"}"#).unwrap();
        let next = apply(DEFAULTS, &patch).unwrap();
        assert_eq!((next.wake_minutes, next.character, next.quiet_from), (30, Some(Character::Female), 22));
        let cleared: PreferencesPatch = serde_json::from_str(r#"{"character": null}"#).unwrap();
        assert_eq!(apply(next.clone(), &cleared).unwrap().character, None);
        let untouched: PreferencesPatch = serde_json::from_str("{}").unwrap();
        assert_eq!(apply(next.clone(), &untouched).unwrap(), next);
        for bad in [
            r#"{"wake_minutes": 0}"#,
            r#"{"quiet_to": 24}"#,
            r#"{"summary_every": 51}"#,
            r#"{"context_size": 100000}"#,
        ] {
            let patch: PreferencesPatch = serde_json::from_str(bad).unwrap();
            assert_eq!(apply(DEFAULTS, &patch), Err(Code::BadRequest), "{bad}");
        }
    }
}
