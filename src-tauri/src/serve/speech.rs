use std::fs;

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{json, Value};
use tauri::Manager;

use super::openai::RequestError;
use super::{authorize, error_response, internal, json_response, Activity, Ctx};
use crate::state::AppState;
use crate::user_data::UserData;

pub(super) enum Voice {
    Ready,
    NoModel,
    NoClone,
}

pub(super) fn voice_of<R: tauri::Runtime>(app: &tauri::AppHandle<R>, inner: &crate::state::Inner, tenant: &UserData) -> Voice {
    if !crate::voice::ready(app, &inner.models_dir) {
        Voice::NoModel
    } else if crate::commands::voice::own_voice(tenant).is_none() {
        Voice::NoClone
    } else {
        Voice::Ready
    }
}

fn no_model() -> RequestError {
    RequestError::new(503, "server_error", "voice_model_missing", crate::t!("core.serve.voice_model_missing"))
}

fn no_clone() -> RequestError {
    RequestError::new(409, "invalid_request_error", "no_voice_clone", crate::t!("core.serve.no_voice_clone"))
}

fn refused(voice: Voice) -> Option<RequestError> {
    match voice {
        Voice::Ready => None,
        Voice::NoModel => Some(no_model()),
        Voice::NoClone => Some(no_clone()),
    }
}

pub(super) fn text_of(body: &[u8]) -> Result<String, RequestError> {
    let value: Value = serde_json::from_slice(body).map_err(|_| RequestError::invalid("invalid_input", crate::t!("core.serve.speech_text_missing")))?;
    if let Some(format) = value.get("response_format").filter(|f| !f.is_null()) {
        if format.as_str() != Some("wav") {
            return Err(RequestError::invalid("invalid_parameter", crate::t!("core.serve.speech_format")));
        }
    }
    let raw = value.get("input").and_then(Value::as_str).unwrap_or_default();
    if raw.chars().count() > crate::rules::LOCAL.speech_input_chars as usize {
        return Err(RequestError::new(413, "invalid_request_error", "input_too_long", crate::t!("core.serve.speech_input_too_long")));
    }
    let text = crate::chat::spoken_text(raw);
    if text.is_empty() {
        return Err(RequestError::invalid("invalid_input", crate::t!("core.serve.speech_text_missing")));
    }
    Ok(text)
}

pub(super) async fn voice<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap) -> Response {
    let (tenant, _) = match authorize(&ctx, &headers, 0).await {
        Ok(found) => found,
        Err(e) => return error_response(&e),
    };
    let inner = ctx.app.state::<AppState>().clone_inner();
    let code = refused(voice_of(&ctx.app, &inner, &tenant)).map(|e| e.code);
    json_response(StatusCode::OK, &json!({ "ready": code.is_none(), "code": code }))
}

pub(super) async fn speech<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, body: Bytes) -> Response {
    let (tenant, _) = match authorize(&ctx, &headers, 1).await {
        Ok(found) => found,
        Err(e) => return error_response(&e),
    };
    let _activity = Activity::begin(&ctx.stats, &ctx.app, &ctx.owner);
    let text = match text_of(&body) {
        Ok(text) => text,
        Err(e) => return error_response(&e),
    };
    let inner = ctx.app.state::<AppState>().clone_inner();
    let app = ctx.app.clone();
    let made = tauri::async_runtime::spawn_blocking(move || -> Result<(Vec<u8>, i64), RequestError> {
        let _job = inner.talk_job.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(e) = refused(voice_of(&app, &inner, &tenant)) {
            return Err(e);
        }
        let dir = tenant.voice_dir.join("serve");
        fs::create_dir_all(&dir).map_err(internal)?;
        let output = dir.join(format!("{}.wav", crate::commands::common::new_id()));
        let spoken = crate::commands::voice::synthesize(&app, &inner, &tenant, &text, &output, || crate::t!("core.serve.no_voice_clone"), |_| {});
        let read = spoken.and_then(|ms| Ok((fs::read(&output)?, ms)));
        let _ = fs::remove_file(&output);
        read.map_err(|e| match e {
            crate::error::AppError::Model(_) => no_model(),
            other => internal(other),
        })
    })
    .await;
    match made {
        Ok(Ok((wav, ms))) => (StatusCode::OK, [(header::CONTENT_TYPE, "audio/wav".to_string()), (header::HeaderName::from_static("x-audio-duration-ms"), ms.to_string())], wav).into_response(),
        Ok(Err(e)) => error_response(&e),
        Err(e) => error_response(&internal(e)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_input_is_cleaned_like_a_chat_reply_and_only_wav_is_made() {
        assert_eq!(text_of(r###"{"input":"## Merhaba\n\n- **bir** `iki`\n> üç"}"###.as_bytes()).unwrap(), "Merhaba\nbir iki\nüç");
        assert_eq!(text_of(br#"{"input":"Selam","response_format":"wav","voice":"own","model":"tts-1"}"#).unwrap(), "Selam");
        assert_eq!(text_of(br#"{"input":"Selam","response_format":null}"#).unwrap(), "Selam");
        let format = text_of(br#"{"input":"Selam","response_format":"mp3"}"#).unwrap_err();
        assert_eq!((format.status, format.code), (400, "invalid_parameter"));
        for body in [&br#"{"input":"  **  "}"#[..], br#"{"text":"Selam"}"#, b"not json"] {
            let e = text_of(body).unwrap_err();
            assert_eq!((e.status, e.code), (400, "invalid_input"));
        }
    }
}
