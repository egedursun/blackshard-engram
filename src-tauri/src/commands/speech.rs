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
