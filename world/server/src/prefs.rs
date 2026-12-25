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

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ChatTuning {
    pub max_turns: u32,
    pub query_count: u32,
    pub retrieval_size: u32,
    pub association: bool,
    pub association_size: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
pub struct ChatLimits {
    pub max_turns_min: u32,
    pub max_turns_max: u32,
    pub query_count_min: u32,
    pub query_count_max: u32,
    pub retrieval_size_min: u32,
    pub retrieval_size_max: u32,
    pub association_size_min: u32,
    pub association_size_max: u32,
}

pub fn chat_defaults(r: &crate::rules::Rules) -> ChatTuning {
    ChatTuning {
        max_turns: r.chat_max_turns,
        query_count: r.chat_query_count,
        retrieval_size: r.chat_retrieval_size,
        association: true,
        association_size: r.chat_association_size,
    }
}

pub fn chat_limits(r: &crate::rules::Rules) -> ChatLimits {
    ChatLimits {
        max_turns_min: r.chat_max_turns_min,
        max_turns_max: r.chat_max_turns_max,
        query_count_min: r.chat_query_count_min,
        query_count_max: r.chat_query_count_max,
        retrieval_size_min: r.chat_retrieval_size_min,
        retrieval_size_max: r.chat_retrieval_size_max,
        association_size_min: r.chat_association_size_min,
        association_size_max: r.chat_association_size_max,
    }
}

impl ChatTuning {
    pub fn fits(&self, r: &crate::rules::Rules) -> bool {
        (r.chat_max_turns_min..=r.chat_max_turns_max).contains(&self.max_turns)
            && (r.chat_query_count_min..=r.chat_query_count_max).contains(&self.query_count)
            && (r.chat_retrieval_size_min..=r.chat_retrieval_size_max).contains(&self.retrieval_size)
            && (r.chat_association_size_min..=r.chat_association_size_max).contains(&self.association_size)
    }
}

pub fn specter_fits(id: &str, r: &crate::rules::Rules) -> bool {
    !id.is_empty() && id.len() <= r.specter_id_chars && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stored {
    pub sound: bool,
    pub language: Option<Language>,
    #[serde(default)]
    pub alerts: Alerts,
    #[serde(default)]
    pub effort: Option<Effort>,
    #[serde(default)]
    pub chat: Option<ChatTuning>,
    #[serde(default)]
    pub specter: Option<String>,
    #[serde(default)]
    pub auto_speak: bool,
}

pub const DEFAULTS: Stored = Stored {
    sound: true,
    language: None,
    alerts: ALL_ALERTS,
    effort: None,
    chat: None,
    specter: None,
    auto_speak: false,
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct Preferences {
    pub sound: bool,
    pub language: Option<Language>,
    pub alerts: Alerts,
    pub effort: Option<Effort>,
    pub auto_speak: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct AnswerSettings {
    pub chat: Option<ChatTuning>,
    pub specter: Option<String>,
    pub chat_defaults: ChatTuning,
    pub chat_limits: ChatLimits,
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
    #[serde(default)]
    #[ts(optional)]
    pub auto_speak: Option<bool>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, TS)]
pub struct AnswerSettingsPatch {
    #[serde(default, with = "maybe")]
    #[ts(as = "Option<ChatTuning>", optional = nullable)]
    pub chat: Option<Option<ChatTuning>>,
    #[serde(default, with = "maybe")]
    #[ts(as = "Option<String>", optional = nullable)]
    pub specter: Option<Option<String>>,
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
        auto_speak: stored.auto_speak,
    }
}

fn answering(stored: &Stored) -> AnswerSettings {
    AnswerSettings {
        chat: stored.chat,
        specter: stored.specter.clone(),
        chat_defaults: chat_defaults(&crate::rules::RULES),
        chat_limits: chat_limits(&crate::rules::RULES),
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

pub fn apply_answering(mut stored: Stored, patch: &AnswerSettingsPatch) -> Result<Stored, Code> {
    if let Some(chat) = patch.chat {
        if chat.is_some_and(|c| !c.fits(&crate::rules::RULES)) {
            return Err(Code::BadRequest);
        }
        stored.chat = chat;
    }
    if let Some(specter) = &patch.specter {
        let specter = specter.as_deref().map(str::trim).filter(|s| !s.is_empty());
        if specter.is_some_and(|s| !specter_fits(s, &crate::rules::RULES)) {
            return Err(Code::BadRequest);
        }
        stored.specter = specter.map(str::to_string);
    }
    Ok(stored)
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
    if let Some(v) = patch.auto_speak {
        stored.auto_speak = v;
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

async fn read_answering(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let (_, session) = match signed_in(&app, &headers) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    let loaded = load(&app.db(), session.world_id);
    match loaded {
        Ok(Some(stored)) => Json(answering(&stored)).into_response(),
        _ => failure(Code::Storage),
    }
}

async fn change_answering(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    body: Result<Json<AnswerSettingsPatch>, axum::extract::rejection::JsonRejection>,
) -> Response {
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
    let next = match apply_answering(stored, &patch) {
        Ok(next) => next,
        Err(code) => return failure(code),
    };
    if save(&db, session.world_id, &next).is_err() {
        return failure(Code::Storage);
    }
    Json(answering(&next)).into_response()
}

pub fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/api/preferences", get(read).patch(change))
        .route("/api/answering", get(read_answering).patch(change_answering))
        .with_state(app)
}

pub fn export(config: &ts_rs::Config) -> Result<(), String> {
    ChatTuning::export_all(config).map_err(|e| e.to_string())?;
    ChatLimits::export_all(config).map_err(|e| e.to_string())?;
    AnswerSettings::export_all(config).map_err(|e| e.to_string())?;
    AnswerSettingsPatch::export_all(config).map_err(|e| e.to_string())?;
    Preferences::export_all(config).map_err(|e| e.to_string())?;
    PreferencesPatch::export_all(config).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blackshards_chat_settings_are_kept_only_within_blackshards_own_ranges() {
        let r = &crate::rules::RULES;
        let good = ChatTuning {
            max_turns: 12,
            query_count: 3,
            retrieval_size: 20,
            association: false,
            association_size: 2,
        };
        let patch: AnswerSettingsPatch = serde_json::from_value(serde_json::json!({ "chat": good, "specter": " expert " })).unwrap();
        let next = apply_answering(DEFAULTS, &patch).unwrap();
        assert_eq!((next.chat, next.specter.as_deref()), (Some(good), Some("expert")));
        for bad in [
            ChatTuning { max_turns: 0, ..good },
            ChatTuning { query_count: 11, ..good },
            ChatTuning { retrieval_size: 2, ..good },
            ChatTuning { association_size: 11, ..good },
        ] {
            let patch: AnswerSettingsPatch = serde_json::from_value(serde_json::json!({ "chat": bad })).unwrap();
            assert_eq!(apply_answering(DEFAULTS, &patch), Err(Code::BadRequest));
        }
        let patch: AnswerSettingsPatch = serde_json::from_value(serde_json::json!({ "specter": "../kitap" })).unwrap();
        assert_eq!(apply_answering(DEFAULTS, &patch), Err(Code::BadRequest));
        let cleared: AnswerSettingsPatch = serde_json::from_value(serde_json::json!({ "chat": null, "specter": "" })).unwrap();
        let back = apply_answering(next, &cleared).unwrap();
        assert_eq!((back.chat, back.specter), (None, None));
        assert!(chat_defaults(r).fits(r), "BlackShard's own defaults fit its ranges");
        let shown = answering(&DEFAULTS);
        assert_eq!((shown.chat_defaults, shown.chat_limits.max_turns_max), (chat_defaults(r), r.chat_max_turns_max));
    }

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
                effort: None,
                chat: None,
                specter: None,
                auto_speak: false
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
        const { assert!(!DEFAULTS.auto_speak, "answers are read aloud only once the person asks, as in BlackShard") };
        let speak: PreferencesPatch = serde_json::from_str(r#"{"auto_speak": true}"#).unwrap();
        let spoken = apply(DEFAULTS, &speak).unwrap();
        assert!(spoken.auto_speak);
        assert!(view(&spoken).auto_speak);
        assert_eq!(apply(spoken.clone(), &untouched).unwrap(), spoken);
    }
}
