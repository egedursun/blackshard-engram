use std::sync::Arc;
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::rejection::{BytesRejection, QueryRejection};
use axum::extract::{Query, State};
use axum::http::header::CONTENT_TYPE;
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::app::App;
use crate::http::{failure, signed_in};
use crate::rules::BLACKSHARD_TRANSCRIBE;
use crate::text::Code;

#[derive(Debug, Default, Deserialize)]
pub struct TranscribeQuery {
    #[serde(default)]
    pub lang: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Transcript {
    pub text: String,
}

pub fn extension_of(mime: &str) -> &'static str {
    match mime {
        "audio/ogg" => "ogg",
        "audio/mp4" | "audio/m4a" | "audio/x-m4a" => "m4a",
        "audio/wav" | "audio/x-wav" | "audio/wave" => "wav",
        "audio/mpeg" | "audio/mp3" => "mp3",
        _ => "webm",
    }
}

pub fn form(boundary: &str, mime: &str, audio: &[u8], lang: Option<&str>) -> Vec<u8> {
    let mut body = Vec::with_capacity(audio.len() + 512);
    if let Some(lang) = lang {
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\n{lang}\r\n").as_bytes());
    }
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"dictation.{}\"\r\nContent-Type: {mime}\r\n\r\n",
            extension_of(mime)
        )
        .as_bytes(),
    );
    body.extend_from_slice(audio);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    body
}

pub fn refusal(status: u16, body: &Value) -> Code {
    let code = body["error"]["code"].as_str().unwrap_or("");
    match (status, code) {
        _ if crate::blackshard::signed_out(status, body) => Code::BlackshardLocked,
        (_, "speech_model_missing") => Code::SpeechModelMissing,
        (_, "audio_too_large") | (413, _) => Code::AudioTooLong,
        (404 | 405, _) => Code::TranscribeUnsupported,
        (401 | 403, _) => Code::KeyInvalidated,
        (429, _) => Code::KeyRateLimited,
        _ => Code::TranscribeFailed,
    }
}

pub async fn transcribe(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    query: Result<Query<TranscribeQuery>, QueryRejection>,
    body: Result<Bytes, BytesRejection>,
) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let Ok(audio) = body else { return failure(Code::AudioTooLong) };
    if audio.is_empty() {
        return failure(Code::BadRequest);
    }
    if audio.len() > app.rules.transcribe_bytes {
        return failure(Code::AudioTooLong);
    }
    let mime = headers
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(';').next().unwrap_or("").trim().to_ascii_lowercase())
        .filter(|v| v.starts_with("audio/"))
        .unwrap_or_else(|| "audio/webm".to_string());
    let lang = asked.lang.filter(|l| l == "tr" || l == "en");
    let Some(reach) = app.reach(&session) else {
        return failure(Code::WorldClosedNoKey);
    };
    let boundary = format!("world-{}", uuid::Uuid::new_v4().simple());
    let sent = app
        .http
        .post(format!("{}{BLACKSHARD_TRANSCRIBE}", reach.base_url.trim_end_matches('/')))
        .bearer_auth(&reach.key)
        .header(CONTENT_TYPE, format!("multipart/form-data; boundary={boundary}"))
        .timeout(Duration::from_millis(app.rules.transcribe_ms))
        .body(form(&boundary, &mime, &audio, lang.as_deref()))
        .send()
        .await;
    let Ok(response) = sent else { return failure(Code::Unreachable) };
    let status = response.status().as_u16();
    let answer: Value = crate::blackshard::json_of(response, app.rules.upstream_json_bytes).await.unwrap_or(Value::Null);
    if !(200..300).contains(&status) {
        return failure(refusal(status, &answer));
    }
    match answer["text"].as_str() {
        Some(text) => Json(Transcript { text: text.trim().to_string() }).into_response(),
        None => failure(Code::TranscribeFailed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_form_carries_the_clip_and_the_language_and_blackshards_refusals_have_their_own_words() {
        let body = String::from_utf8_lossy(&form("b", "audio/ogg", b"OggS", Some("tr"))).to_string();
        assert!(
            body.starts_with("--b\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\ntr\r\n"),
            "{body}"
        );
        assert!(
            body.contains("filename=\"dictation.ogg\"\r\nContent-Type: audio/ogg\r\n\r\nOggS\r\n--b--"),
            "{body}"
        );
        let err = |code: &str| serde_json::json!({ "error": { "code": code } });
        assert_eq!(refusal(503, &err("speech_model_missing")), Code::SpeechModelMissing);
        assert_eq!(refusal(404, &Value::Null), Code::TranscribeUnsupported);
        assert_eq!(refusal(405, &Value::Null), Code::TranscribeUnsupported);
        assert_eq!(refusal(413, &err("audio_too_large")), Code::AudioTooLong);
        assert_eq!(refusal(400, &err("invalid_audio")), Code::TranscribeFailed);
        assert_eq!(refusal(503, &err("signed_out")), Code::BlackshardLocked);
    }
}
