use std::sync::atomic::Ordering;

use tauri::{ipc::Request, AppHandle, State};

use super::common::{already_downloading, audio_body, blocking, with_whisper, Busy};
use crate::audio;
use crate::error::{AppError, AppResult};
use crate::model::{self, ModelStatus};
use crate::state::AppState;

const MIN_CLIP_MS: i64 = 300;

#[crate::command]
pub async fn model_status(state: State<'_, AppState>) -> AppResult<ModelStatus> {
    Ok({
    ModelStatus {
        downloading: state.downloading.load(Ordering::SeqCst),
        ..model::status(&state.models_dir)
    }
})
}

#[crate::command]
pub async fn download_model<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<ModelStatus> {
    let inner = state.clone_inner();
    let _busy = Busy::acquire(&inner.downloading, already_downloading)?;
    inner.speech_transfer.begin();
    let result = model::download(app, inner.models_dir.clone(), &inner.speech_transfer).await;
    finish_transfer(result, &inner.speech_transfer, || model::discard_partial(&inner.models_dir))?;
    inner.search.poke();
    Ok(model::status(&inner.models_dir))
}

pub(super) fn finish_transfer(result: AppResult<()>, transfer: &crate::fetch::Transfer, discard: impl FnOnce()) -> AppResult<()> {
    if matches!(result, Err(AppError::Cancelled(_))) && transfer.discarding() {
        discard();
    }
    transfer.begin();
    result
}

#[crate::command]
pub async fn download_stop(state: State<'_, AppState>, kind: String, discard: bool) -> AppResult<()> {
    let inner = state.clone_inner();
    let (running, transfer, clear): (bool, &crate::fetch::Transfer, Box<dyn FnOnce()>) = match kind.as_str() {
        "speech" => (inner.downloading.load(Ordering::SeqCst), &inner.speech_transfer, Box::new(|| model::discard_partial(&inner.models_dir))),
        "voice" => (inner.voice_installing.load(Ordering::SeqCst), &inner.voice_transfer, Box::new(|| crate::voice::discard_partial(&inner.models_dir))),
        "face" => (inner.face_installing.load(Ordering::SeqCst), &inner.face_transfer, Box::new(|| crate::face::discard_partial(&inner.models_dir))),
        "body" => (inner.body_installing.load(Ordering::SeqCst), &inner.body_transfer, Box::new(|| crate::body::discard_partial(&inner.models_dir))),
        "dna" => (inner.dna_installing.load(Ordering::SeqCst), &inner.dna_transfer, Box::new(|| crate::dna::discard_partial(&inner.models_dir))),
        "image" => (inner.image_installing.load(Ordering::SeqCst), &inner.image_transfer, Box::new(|| crate::imagegen::discard_partial(&inner.models_dir))),
        "music" => (inner.music_installing.load(Ordering::SeqCst), &inner.music_transfer, Box::new(|| crate::musicgen::discard_partial(&inner.models_dir))),
        "perception" => (inner.perception_installing.load(Ordering::SeqCst), &inner.perception_transfer, Box::new(|| crate::perception::discard_partial(&inner.models_dir))),
        "vision" => {
            inner.search.stop_vision(discard);
            return Ok(());
        }
        _ => return Err(AppError::Validation(crate::t!("core.fetch.unknown_download"))),
    };
    if running {
        transfer.request(discard);
    } else if discard {
        clear();
    }
    Ok(())
}

#[crate::command]
pub async fn transcribe_clip(state: State<'_, AppState>, request: Request<'_>) -> AppResult<String> {
    let bytes = audio_body(&request)?;
    let inner = state.clone_inner();
    blocking(move || {
        let no_speech = || AppError::Validation(crate::t!("core.commands.recording.no_speech"));
        let samples = audio::decode_f32_le(&bytes)?;
        if audio::duration_ms(samples.len()) < MIN_CLIP_MS || audio::is_effectively_silent(&samples) {
            return Err(no_speech());
        }
        let text = with_whisper(&inner, |ctx| crate::transcribe::run(ctx, &samples, |_| {}))?;
        let text = text.trim();
        if text.is_empty() {
            return Err(no_speech());
        }
        Ok(text.to_string())
    })
    .await
}

#[cfg(test)]
mod tests {
    use crate::media_harness::{wav_bytes, Desk};
    use serde_json::{json, Value};
    use std::sync::atomic::Ordering;

    mod integration {
        use super::*;

        #[test]
        fn stopping_a_download_that_is_not_running_only_discards_what_it_left() {
            let desk = Desk::open("speech-stop");
            let models = desk.models();
            let partials = [
                models.join("voice/downloads/a.part"),
                models.join("face/downloads/a.part"),
                models.join("body/downloads/a.part"),
                models.join("dna/downloads/a.part"),
                models.join("image/downloads/a.part"),
                models.join("music/downloads/a.part"),
                models.join("perception/downloads/a.part"),
                models.join("ggml-large-v3-turbo-q5_0.part"),
            ];
            for path in &partials {
                std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                std::fs::write(path, b"x").unwrap();
            }
            for kind in ["voice", "face", "body", "dna", "image", "music", "perception"] {
                desk.call::<()>("download_stop", json!({ "kind": kind, "discard": false })).unwrap();
            }
            assert!(partials.iter().all(|p| p.exists()), "a pause without a running download keeps the partial files");
            for kind in ["voice", "face", "body", "dna", "image", "music", "perception", "speech", "vision"] {
                desk.call::<()>("download_stop", json!({ "kind": kind, "discard": true })).unwrap();
            }
            assert!(partials.iter().all(|p| !p.exists()), "discarding removes every partial file");
            assert_eq!(desk.call::<()>("download_stop", json!({ "kind": "nope", "discard": true })).unwrap_err(), crate::t!("core.fetch.unknown_download"));
            desk.state().voice_installing.store(true, Ordering::SeqCst);
            desk.call::<()>("download_stop", json!({ "kind": "voice", "discard": true })).unwrap();
            assert!(desk.state().voice_transfer.stopped() && desk.state().voice_transfer.discarding(), "a running download is asked to stop and discard");
        }

        #[test]
        fn the_speech_model_status_reports_downloading_and_short_clips_are_refused_before_transcribing() {
            let desk = Desk::open("speech-status");
            let status: Value = desk.call("model_status", json!({})).unwrap();
            assert_eq!((status["ready"].as_bool(), status["downloading"].as_bool()), (Some(false), Some(false)));
            desk.state().downloading.store(true, Ordering::SeqCst);
            let status: Value = desk.call("model_status", json!({})).unwrap();
            assert_eq!(status["downloading"], true);
            assert_eq!(desk.call::<Value>("download_model", json!({})).unwrap_err(), crate::t!("core.commands.model.already_downloading"));
            desk.state().downloading.store(false, Ordering::SeqCst);
            let short: Result<String, String> = desk.upload("transcribe_clip", wav_bytes(&vec![0.3; 1_000]), &[]);
            assert_eq!(short.unwrap_err(), crate::t!("core.commands.recording.no_speech"));
            let quiet: Result<String, String> = desk.upload("transcribe_clip", wav_bytes(&vec![0.0; 16_000]), &[]);
            assert_eq!(quiet.unwrap_err(), crate::t!("core.commands.recording.no_speech"));
            let missing: Result<String, String> = desk.upload("transcribe_clip", wav_bytes(&crate::media_harness::tone(1_000, 0.3)), &[]);
            assert_eq!(missing.unwrap_err(), crate::t!("core.state.model_missing"));
        }
    }
}
