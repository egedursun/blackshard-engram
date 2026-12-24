use std::path::Path;

use axum::extract::multipart::MultipartError;
use axum::extract::{FromRequest, Multipart, Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use serde_json::json;
use tauri::Manager;

use super::openai::RequestError;
use super::{authorize, error_response, internal, json_response, Activity, Ctx};
use crate::audio;
use crate::error::{AppError, AppResult};
use crate::experience::audio_in::{self, AUDIO_EXTENSIONS, RATE};
use crate::i18n::Lang;
use crate::state::{AppState, Inner};

pub(super) const MAX_BYTES: usize = crate::rules::LOCAL.transcription_mb as usize * 1024 * 1024;
const MAX_SAMPLES: usize = crate::rules::LOCAL.recording_ms() as usize / 1000 * RATE;

struct Clip {
    bytes: Vec<u8>,
    ext: String,
    language: Option<String>,
}

pub(super) async fn transcriptions<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, request: Request) -> Response {
    if let Err(e) = authorize(&ctx, &headers, 1).await {
        return error_response(&e);
    }
    let _activity = Activity::begin(&ctx.stats, &ctx.app, &ctx.owner);
    match transcribe(&ctx, request).await {
        Ok(text) => json_response(StatusCode::OK, &json!({ "text": text })),
        Err(e) => error_response(&e),
    }
}

async fn transcribe<R: tauri::Runtime>(ctx: &Ctx<R>, request: Request) -> Result<String, RequestError> {
    let clip = read(request).await?;
    let language = language(clip.language.as_deref(), crate::state::lang_of(&ctx.app, &ctx.owner))?;
    let inner = ctx.app.state::<AppState>().clone_inner();
    tauri::async_runtime::spawn_blocking(move || {
        let samples = decode(&clip.bytes, &clip.ext, MAX_SAMPLES)?;
        heard(&inner, &samples, &language).map_err(refused)
    })
    .await
    .map_err(internal)?
}

fn missing() -> RequestError {
    RequestError::invalid("invalid_audio", crate::t!("core.serve.audio_missing"))
}

fn unreadable() -> RequestError {
    RequestError::invalid("invalid_audio", crate::t!("core.serve.audio_unreadable"))
}

fn too_large() -> RequestError {
    RequestError::new(413, "invalid_request_error", "audio_too_large", crate::t!("core.serve.audio_too_large"))
}

fn broken(e: MultipartError) -> RequestError {
    if e.status() == StatusCode::PAYLOAD_TOO_LARGE {
        too_large()
    } else {
        missing()
    }
}

fn refused(e: AppError) -> RequestError {
    match e {
        AppError::Model(_) => RequestError::new(503, "server_error", "speech_model_missing", crate::t!("core.serve.speech_model_missing")),
        other => internal(other),
    }
}

async fn read(request: Request) -> Result<Clip, RequestError> {
    let mut form = Multipart::from_request(request, &()).await.map_err(|_| missing())?;
    let mut file: Option<(Vec<u8>, String)> = None;
    let mut language = None;
    let mut over = false;
    while let Some(mut field) = form.next_field().await.map_err(broken)? {
        let name = field.name().unwrap_or_default().to_string();
        match name.as_str() {
            "file" => {
                let ext = extension(field.file_name(), field.content_type());
                let mut bytes = Vec::new();
                while let Some(chunk) = field.chunk().await.map_err(broken)? {
                    over |= bytes.len() + chunk.len() > MAX_BYTES;
                    if !over {
                        bytes.extend_from_slice(&chunk);
                    }
                }
                file = Some((bytes, ext));
            }
            "language" => language = Some(field.text().await.map_err(broken)?),
            _ => {}
        }
    }
    if over {
        return Err(too_large());
    }
    let (bytes, ext) = file.filter(|(bytes, _)| !bytes.is_empty()).ok_or_else(missing)?;
    Ok(Clip { bytes, ext, language })
}

fn extension(name: Option<&str>, mime: Option<&str>) -> String {
    let known = |ext: &str| AUDIO_EXTENSIONS.contains(&ext) || ext == "opus";
    let named = name.and_then(|n| Path::new(n).extension()).and_then(|e| e.to_str()).map(str::to_ascii_lowercase).map(|e| if e == "weba" { "webm".to_string() } else { e }).filter(|e| known(e.as_str()));
    let typed = || {
        let mime = mime?.split(';').next()?.trim().to_ascii_lowercase();
        let ext = match mime.as_str() {
            "audio/webm" | "video/webm" => "webm",
            "audio/ogg" | "application/ogg" => "ogg",
            "audio/opus" => "opus",
            "audio/mp4" | "audio/m4a" | "audio/x-m4a" | "video/mp4" => "m4a",
            "audio/aac" => "aac",
            "audio/wav" | "audio/wave" | "audio/x-wav" | "audio/vnd.wave" => "wav",
            "audio/mpeg" | "audio/mp3" => "mp3",
            "audio/flac" | "audio/x-flac" => "flac",
            _ => return None,
        };
        Some(ext.to_string())
    };
    named.or_else(typed).unwrap_or_default()
}

fn language(asked: Option<&str>, profile: Lang) -> Result<String, RequestError> {
    let Some(asked) = asked.map(str::trim).filter(|a| !a.is_empty()) else {
        return Ok(profile.code().to_string());
    };
    let code = asked.split(['-', '_']).next().unwrap_or_default().to_ascii_lowercase();
    if crate::transcribe::knows(&code) {
        Ok(code)
    } else {
        Err(RequestError::invalid("invalid_parameter", crate::t!("core.serve.param_invalid", param = "language")))
    }
}

fn decode(bytes: &[u8], ext: &str, max_samples: usize) -> Result<Vec<f32>, RequestError> {
    let decoded = audio_in::with_upload(bytes, ext, |path| Ok(crate::tools::listen::decode(path, max_samples + 1))).map_err(internal)?;
    let samples = decoded.map_err(|_| unreadable())?;
    if samples.len() > max_samples {
        return Err(too_large());
    }
    Ok(samples)
}

fn heard(inner: &Inner, samples: &[f32], language: &str) -> AppResult<String> {
    let quiet = audio::duration_ms(samples.len()) < audio::MIN_CLIP_MS || audio::is_effectively_silent(samples);
    #[cfg(test)]
    if let Some(pieces) = test_heard::pieces(&inner.models_dir, language) {
        return Ok(if quiet { String::new() } else { crate::transcribe::assemble(pieces) });
    }
    let text = crate::commands::common::with_whisper(inner, |ctx| if quiet { Ok(String::new()) } else { crate::transcribe::run_in(ctx, samples, language, |_| {}) })?;
    Ok(text.trim().to_string())
}

#[cfg(test)]
pub(crate) mod test_heard {
    use std::path::{Path, PathBuf};
    use std::sync::{Mutex, PoisonError};

    struct Heard {
        models_dir: PathBuf,
        pieces: Vec<String>,
        languages: Vec<String>,
    }

    static HEARD: Mutex<Vec<Heard>> = Mutex::new(Vec::new());

    pub fn set(models_dir: &Path, pieces: &[&str]) {
        let mut heard = HEARD.lock().unwrap_or_else(PoisonError::into_inner);
        heard.retain(|h| h.models_dir != models_dir);
        heard.push(Heard { models_dir: models_dir.to_path_buf(), pieces: pieces.iter().map(|p| p.to_string()).collect(), languages: Vec::new() });
    }

    pub fn languages(models_dir: &Path) -> Vec<String> {
        HEARD.lock().unwrap_or_else(PoisonError::into_inner).iter().find(|h| h.models_dir == models_dir).map(|h| h.languages.clone()).unwrap_or_default()
    }

    pub(super) fn pieces(models_dir: &Path, language: &str) -> Option<Vec<String>> {
        let mut heard = HEARD.lock().unwrap_or_else(PoisonError::into_inner);
        let found = heard.iter_mut().find(|h| h.models_dir == models_dir)?;
        found.languages.push(language.to_string());
        Some(found.pieces.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_clip_is_named_by_its_file_or_its_type_and_a_language_by_its_first_part() {
        assert_eq!(extension(Some("kayit.WEBM"), Some("application/octet-stream")), "webm");
        assert_eq!(extension(Some("clip.weba"), None), "webm");
        assert_eq!(extension(Some("blob"), Some("audio/webm;codecs=opus")), "webm");
        assert_eq!(extension(Some("dictation.exe"), Some("audio/mp4")), "m4a");
        assert_eq!(extension(None, Some("audio/ogg; codecs=opus")), "ogg");
        assert_eq!(extension(Some("x.opus"), None), "opus");
        assert_eq!(extension(None, Some("text/plain")), "");
        assert_eq!(extension(None, None), "");
        assert_eq!(language(None, Lang::Tr).unwrap(), "tr");
        assert_eq!(language(Some("  "), Lang::En).unwrap(), "en");
        assert_eq!(language(Some("en-US"), Lang::Tr).unwrap(), "en");
        assert_eq!(language(Some("TR"), Lang::En).unwrap(), "tr");
        assert_eq!(language(Some("pt_BR"), Lang::Tr).unwrap(), "pt");
        let wrong = language(Some("klingon"), Lang::Tr).unwrap_err();
        assert_eq!((wrong.status, wrong.code), (400, "invalid_parameter"));
    }

    mod integration {
        use super::*;

        #[test]
        fn a_clip_longer_than_allowed_is_too_large_and_noise_is_unreadable() {
            let dir = crate::testdir::TempDir::new("transcription-decode");
            let file = dir.join("clip.wav");
            audio::write_wav(&file, &crate::media_harness::tone(1_000, 0.3)).unwrap();
            let bytes = std::fs::read(&file).unwrap();
            assert_eq!(decode(&bytes, "wav", RATE * 2).unwrap().len(), RATE);
            let long = decode(&bytes, "wav", RATE / 2).unwrap_err();
            assert_eq!((long.status, long.code), (413, "audio_too_large"));
            let noise = decode(b"not audio at all", "webm", RATE).unwrap_err();
            assert_eq!((noise.status, noise.code), (400, "invalid_audio"));
            assert_eq!(decode(&bytes, "", RATE * 2).unwrap().len(), RATE, "a clip with no known name is read by its content");
        }
    }
}
