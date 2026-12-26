use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE};
use axum::http::{HeaderMap, HeaderValue, Method};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use ts_rs::TS;

use crate::app::{App, Session};
use crate::http::{failure, signed_in};
use crate::protocol::{MessageStatus, Role};
use crate::rules::{BLACKSHARD_SPEECH, BLACKSHARD_VOICE, FILES_DIR, VOICE_DIR};
use crate::text::Code;

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct VoiceView {
    pub ready: bool,
    pub code: Option<Code>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct SpeechView {
    pub message_id: i64,
    pub duration_ms: i64,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize, TS)]
pub struct SpeechPlay {
    #[serde(default)]
    #[ts(optional)]
    pub from_ms: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct SpeechTalk {
    pub talking: bool,
    pub start: Option<i64>,
    pub until: Option<i64>,
}

pub fn wav_ms(bytes: &[u8]) -> Option<i64> {
    if bytes.len() < 12 || &bytes[..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return None;
    }
    let mut at = 12;
    let mut byte_rate: Option<u32> = None;
    while at + 8 <= bytes.len() {
        let id = &bytes[at..at + 4];
        let size = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().ok()?) as usize;
        let body = at + 8;
        if id == b"fmt " && body + 12 <= bytes.len() {
            byte_rate = Some(u32::from_le_bytes(bytes[body + 8..body + 12].try_into().ok()?));
        }
        if id == b"data" {
            let rate = byte_rate.filter(|r| *r > 0)?;
            let size = size.min(bytes.len().saturating_sub(body));
            return Some(size as i64 * 1000 / rate as i64);
        }
        at = body + size + (size & 1);
    }
    None
}

pub fn refusal(status: u16, body: &Value) -> Code {
    match (status, body["error"]["code"].as_str().unwrap_or("")) {
        _ if crate::blackshard::signed_out(status, body) => Code::BlackshardLocked,
        (_, "voice_model_missing") => Code::VoiceModelMissing,
        (_, "no_voice_clone") => Code::NoVoiceClone,
        (_, "invalid_input") => Code::NoSpokenText,
        (404 | 405, _) => Code::SpeechUnsupported,
        (401 | 403, _) => Code::KeyInvalidated,
        (429, _) => Code::KeyRateLimited,
        _ => Code::SpeechFailed,
    }
}

fn digest(text: &str) -> String {
    use sha2::{Digest, Sha256};
    let hash = Sha256::digest(text.as_bytes());
    hash.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

pub fn conversation_dir(app: &App, conversation: i64) -> PathBuf {
    app.data_dir.join(FILES_DIR).join(VOICE_DIR).join(conversation.to_string())
}

pub fn cached(app: &App, conversation: i64, message: i64, text: &str) -> PathBuf {
    conversation_dir(app, conversation).join(format!("{message}-{}.wav", digest(text)))
}

pub fn forget_conversation(app: &App, conversation: i64) {
    let _ = std::fs::remove_dir_all(conversation_dir(app, conversation));
}

pub fn prune(app: &App, conversation: i64) {
    let Ok(entries) = std::fs::read_dir(conversation_dir(app, conversation)) else {
        return;
    };
    let db = app.db();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let id = name.split('-').next().and_then(|n| n.parse::<i64>().ok());
        let alive = id.is_some_and(|id| {
            crate::messages::world_of_message(&db, id)
                .ok()
                .flatten()
                .is_some_and(|(_, c)| c == conversation)
        });
        if !alive {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

struct Spoken {
    conversation: i64,
    text: String,
}

fn spoken(app: &App, session: &Session, id: i64) -> Result<Spoken, Code> {
    let db = app.db();
    let (world, conversation) = crate::messages::world_of_message(&db, id)
        .map_err(|_| Code::Storage)?
        .ok_or(Code::UnknownMessage)?;
    if world != session.world_id {
        return Err(Code::UnknownMessage);
    }
    let message = crate::store::message(&db, id).map_err(|_| Code::Storage)?.ok_or(Code::UnknownMessage)?;
    if message.role != Role::Agent || matches!(message.status, MessageStatus::Queued | MessageStatus::Streaming) {
        return Err(Code::NoSpokenText);
    }
    if message.text.trim().is_empty() {
        return Err(Code::NoSpokenText);
    }
    Ok(Spoken {
        conversation,
        text: message.text,
    })
}

async fn voice(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let Some(reach) = app.reach(&session) else {
        return Json(VoiceView {
            ready: false,
            code: Some(Code::WorldClosedNoKey),
        })
        .into_response();
    };
    let asked = app
        .http
        .get(format!("{}{BLACKSHARD_VOICE}", reach.base_url.trim_end_matches('/')))
        .bearer_auth(&reach.key)
        .timeout(Duration::from_millis(app.rules.voice_check_ms))
        .send()
        .await;
    let Ok(response) = asked else {
        return Json(VoiceView {
            ready: false,
            code: Some(Code::Unreachable),
        })
        .into_response();
    };
    let status = response.status().as_u16();
    let answer: Value = crate::blackshard::json_of(response, app.rules.upstream_json_bytes).await.unwrap_or(Value::Null);
    let view = if !(200..300).contains(&status) {
        VoiceView {
            ready: false,
            code: Some(refusal(status, &answer)),
        }
    } else if answer["ready"].as_bool() == Some(true) {
        VoiceView { ready: true, code: None }
    } else {
        VoiceView {
            ready: false,
            code: Some(refusal(409, &json!({ "error": { "code": answer["code"] } }))),
        }
    };
    Json(view).into_response()
}

async fn prepare(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<i64>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let said = match spoken(&app, &session, id) {
        Ok(s) => s,
        Err(code) => return failure(code),
    };
    let path = cached(&app, said.conversation, id, &said.text);
    if let Some(ms) = tokio::fs::read(&path).await.ok().as_deref().and_then(wav_ms) {
        return Json(SpeechView {
            message_id: id,
            duration_ms: ms,
        })
        .into_response();
    }
    let Some(reach) = app.reach(&session) else {
        return failure(Code::WorldClosedNoKey);
    };
    let sent = app
        .http
        .post(format!("{}{BLACKSHARD_SPEECH}", reach.base_url.trim_end_matches('/')))
        .bearer_auth(&reach.key)
        .timeout(Duration::from_millis(app.rules.speech_ms))
        .json(&json!({ "input": said.text, "response_format": "wav" }))
        .send()
        .await;
    let Ok(response) = sent else { return failure(Code::Unreachable) };
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        let answer: Value = crate::blackshard::json_of(response, app.rules.upstream_json_bytes).await.unwrap_or(Value::Null);
        return failure(refusal(status, &answer));
    }
    let Some(wav) = crate::blackshard::body_within(response, app.rules.speech_bytes).await else {
        return failure(Code::SpeechFailed);
    };
    let Some(ms) = wav_ms(&wav) else { return failure(Code::SpeechFailed) };
    let Some(dir) = path.parent() else { return failure(Code::Storage) };
    let part = dir.join(format!("{id}.{}.part", uuid::Uuid::new_v4().simple()));
    let written = async {
        tokio::fs::create_dir_all(dir).await?;
        tokio::fs::write(&part, &wav).await?;
        tokio::fs::rename(&part, &path).await
    }
    .await;
    if written.is_err() {
        let _ = tokio::fs::remove_file(&part).await;
        return failure(Code::Storage);
    }
    Json(SpeechView {
        message_id: id,
        duration_ms: ms,
    })
    .into_response()
}

async fn audio(State(app): State<Arc<App>>, method: Method, headers: HeaderMap, Path(id): Path<i64>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let said = match spoken(&app, &session, id) {
        Ok(s) => s,
        Err(code) => return failure(code),
    };
    let mut served = HeaderMap::new();
    served.insert(CONTENT_TYPE, HeaderValue::from_static("audio/wav"));
    served.insert(CACHE_CONTROL, HeaderValue::from_static("private"));
    match crate::ranged::serve(&cached(&app, said.conversation, id, &said.text), &method, &headers, served).await {
        Some(response) => response,
        None => failure(Code::UnknownFile),
    }
}

async fn play(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<i64>, body: Result<Json<SpeechPlay>, JsonRejection>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let asked = body.map(|Json(b)| b).unwrap_or_default();
    let said = match spoken(&app, &session, id) {
        Ok(s) => s,
        Err(code) => return failure(code),
    };
    let path = cached(&app, said.conversation, id, &said.text);
    let Some(ms) = tokio::fs::read(&path).await.ok().as_deref().and_then(wav_ms) else {
        return failure(Code::UnknownFile);
    };
    let left = (ms - asked.from_ms.unwrap_or(0).clamp(0, ms)).max(0);
    let start = app.body_voice(session.world_id, left);
    Json(SpeechTalk {
        talking: start.is_some(),
        start,
        until: start.map(|s| s + left),
    })
    .into_response()
}

async fn stop(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    app.body_voice_stop(session.world_id);
    Json(SpeechTalk {
        talking: false,
        start: None,
        until: None,
    })
    .into_response()
}

pub fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/api/voice", get(voice))
        .route("/api/voice/stop", post(stop))
        .route("/api/messages/{id}/speech", get(audio).post(prepare))
        .route("/api/messages/{id}/speech/play", post(play))
        .with_state(app)
}

pub fn export(config: &ts_rs::Config) -> Result<(), String> {
    VoiceView::export_all(config).map_err(|e| e.to_string())?;
    SpeechView::export_all(config).map_err(|e| e.to_string())?;
    SpeechPlay::export_all(config).map_err(|e| e.to_string())?;
    SpeechTalk::export_all(config).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav(rate: u32, channels: u16, bits: u16, samples: usize, extra: &[u8]) -> Vec<u8> {
        let block = channels as u32 * bits as u32 / 8;
        let data = samples as u32 * block;
        let mut out = Vec::new();
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(36 + extra.len() as u32 + data).to_le_bytes());
        out.extend_from_slice(b"WAVE");
        out.extend_from_slice(b"fmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&channels.to_le_bytes());
        out.extend_from_slice(&rate.to_le_bytes());
        out.extend_from_slice(&(rate * block).to_le_bytes());
        out.extend_from_slice(&(block as u16).to_le_bytes());
        out.extend_from_slice(&bits.to_le_bytes());
        out.extend_from_slice(extra);
        out.extend_from_slice(b"data");
        out.extend_from_slice(&data.to_le_bytes());
        out.extend(std::iter::repeat_n(0u8, data as usize));
        out
    }

    #[test]
    fn a_wav_says_how_long_it_plays_and_anything_else_is_not_one() {
        assert_eq!(wav_ms(&wav(16_000, 1, 16, 24_000, b"")), Some(1_500));
        assert_eq!(wav_ms(&wav(48_000, 2, 32, 48_000, b"LIST\x04\x00\x00\x00abcd")), Some(1_000));
        assert_eq!(wav_ms(b"RIFF\x00\x00\x00\x00WAVEdata"), None);
        assert_eq!(wav_ms(b"not a wav at all"), None);
    }

    #[test]
    fn blackshards_speech_refusals_have_their_own_words() {
        let err = |code: &str| json!({ "error": { "code": code } });
        assert_eq!(refusal(503, &err("voice_model_missing")), Code::VoiceModelMissing);
        assert_eq!(refusal(409, &err("no_voice_clone")), Code::NoVoiceClone);
        assert_eq!(refusal(400, &err("invalid_input")), Code::NoSpokenText);
        assert_eq!(refusal(404, &Value::Null), Code::SpeechUnsupported);
        assert_eq!(refusal(401, &Value::Null), Code::KeyInvalidated);
        assert_eq!(refusal(429, &Value::Null), Code::KeyRateLimited);
        assert_eq!(refusal(500, &Value::Null), Code::SpeechFailed);
        assert_eq!(refusal(503, &err("signed_out")), Code::BlackshardLocked);
    }
}
