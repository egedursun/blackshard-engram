use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use serde::Serialize;
use tauri::{ipc::Request, AppHandle, State};

use super::common::{
    already_downloading, audio_body, blocking, decoded_header, file_in, new_id, now_ms, path_string, peak_bins, remove_files_in, validate_id,
    validate_question_id, with_whisper, Busy,
};
use crate::audio;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::memory;
use crate::state::{AppState, Inner};
use crate::tts_engine;
use crate::user_data::UserData;
use crate::voice;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceCloneDto {
    pub reference_text: String,
    pub duration_ms: i64,
    pub source_kind: String,
    pub source_key: Option<String>,
    pub clip_start_ms: i64,
    pub source_duration_ms: i64,
    pub created_at: i64,
    pub path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSampleDto {
    pub id: String,
    pub text: String,
    pub duration_ms: i64,
    pub created_at: i64,
    pub path: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SynthesisSegmentEvent {
    index: usize,
    total: usize,
    path: String,
    duration_ms: i64,
}

pub(super) fn reference_path(tenant: &UserData) -> PathBuf {
    tenant.voice_dir.join("reference.wav")
}

fn samples_dir(tenant: &UserData) -> PathBuf {
    tenant.voice_dir.join("samples")
}

pub(super) fn sample_path(tenant: &UserData, file_name: &str) -> AppResult<PathBuf> {
    file_in(&samples_dir(tenant), file_name)
}

fn validate_sample_id(id: &str) -> AppResult<()> {
    validate_id(id, || crate::t!("core.commands.voice.invalid_sample_id"))
}

fn clone_dto(row: voice::CloneRow, tenant: &UserData) -> VoiceCloneDto {
    VoiceCloneDto {
        reference_text: row.reference_text,
        duration_ms: row.duration_ms,
        source_kind: row.source_kind,
        source_key: row.source_key,
        clip_start_ms: row.clip_start_ms,
        source_duration_ms: row.source_duration_ms,
        created_at: row.created_at,
        path: path_string(&reference_path(tenant)),
    }
}

fn sample_dto(row: voice::SampleRow, tenant: &UserData) -> VoiceSampleDto {
    VoiceSampleDto {
        path: path_string(&samples_dir(tenant).join(&row.file_name)),
        id: row.id,
        text: row.text,
        duration_ms: row.duration_ms,
        created_at: row.created_at,
    }
}

fn active_clone(tenant: &UserData) -> AppResult<Option<voice::CloneRow>> {
    let row = {
        let conn = tenant.conn()?;
        voice::get_clone(&conn)?
    };
    Ok(row.filter(|_| reference_path(tenant).is_file()))
}

pub(crate) fn own_voice(tenant: &UserData) -> Option<PathBuf> {
    active_clone(tenant).ok().flatten().map(|_| reference_path(tenant))
}

fn replace_reference(tenant: &UserData, write: impl FnOnce(&Path) -> AppResult<()>, row: voice::CloneRow) -> AppResult<VoiceCloneDto> {
    let final_path = reference_path(tenant);
    let tmp_path = tenant.voice_dir.join("reference.wav.tmp");
    if let Err(err) = write(&tmp_path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    let old_samples = {
        let conn = tenant.conn()?;
        let files = voice::clear_clone(&conn)?;
        fs::rename(&tmp_path, &final_path)?;
        voice::set_clone(&conn, &row)?;
        files
    };
    remove_files_in(&samples_dir(tenant), old_samples);
    Ok(clone_dto(row, tenant))
}

fn duration_ms(samples: usize, rate: u32) -> i64 {
    (samples as i64 * 1000) / rate.max(1) as i64
}

pub(super) fn synthesize<R: tauri::Runtime>(app: &AppHandle<R>, inner: &Inner, tenant: &UserData, text: &str, output: &Path, no_clone: impl FnOnce() -> String, mut on_part: impl FnMut(&tts_engine::Segment)) -> AppResult<i64> {
    if !voice::ready(app, &inner.models_dir) {
        return Err(AppError::Model(crate::t!("core.commands.voice.download_model_first")));
    }
    let engine = voice::engine_dir(app).ok_or_else(|| AppError::Model(crate::t!("core.tts.engine_missing")))?;
    let clone = active_clone(tenant)?.ok_or_else(|| AppError::Validation(no_clone()))?;
    let layout = voice::layout(&inner.models_dir);
    let result = inner.voice_engine.synthesize(
        &tts_engine::LongRequest {
            layout: &layout,
            engine: &engine,
            reference: &reference_path(tenant),
            reference_text: &clone.reference_text,
            text,
            output,
            work_dir: &tenant.voice_dir.join("jobs"),
            log_path: &layout.base.join("engine.log"),
        },
        |segment| {
            on_part(&segment);
            crate::alerts::emit_for(
                app,
                &tenant.profile_id,
                voice::SYNTHESIS_PROGRESS_EVENT,
                SynthesisSegmentEvent { index: segment.index, total: segment.total, path: path_string(&segment.path), duration_ms: segment.duration_ms },
            );
        },
    )?;
    Ok(duration_ms(result.samples, result.sample_rate))
}

pub(super) fn warm(app: &AppHandle, inner: &Inner, tenant: &UserData) -> AppResult<()> {
    if !voice::ready(app, &inner.models_dir) {
        return Ok(());
    }
    let Some(engine) = voice::engine_dir(app) else { return Ok(()) };
    let Some(clone) = active_clone(tenant)? else { return Ok(()) };
    let layout = voice::layout(&inner.models_dir);
    inner.voice_engine.prepare(&layout, &engine, &reference_path(tenant), &clone.reference_text, &layout.base.join("engine.log"))
}

pub(super) fn wav_duration_ms(path: &Path) -> AppResult<i64> {
    let (samples, rate) = audio::read_wav_any(path)?;
    Ok(duration_ms(samples.len(), rate))
}

#[crate::command]
pub async fn voice_model_status(app: AppHandle, state: State<'_, AppState>) -> AppResult<voice::VoiceModelStatus> {
    Ok(voice::status(&app, &state.models_dir, state.voice_installing.load(Ordering::SeqCst)))
}

#[crate::command]
pub async fn install_voice_model(app: AppHandle, state: State<'_, AppState>) -> AppResult<voice::VoiceModelStatus> {
    let inner = state.clone_inner();
    let _busy = Busy::acquire(&inner.voice_installing, already_downloading)?;
    inner.voice_transfer.begin();
    let result = voice::install(app.clone(), inner.models_dir.clone(), std::sync::Arc::clone(&inner.voice_transfer)).await;
    super::speech::finish_transfer(result, &inner.voice_transfer, || voice::discard_partial(&inner.models_dir))?;
    Ok(voice::status(&app, &inner.models_dir, false))
}

#[crate::command]
pub async fn get_voice_clone(state: State<'_, AppState>) -> AppResult<Option<VoiceCloneDto>> {
    let tenant = state.active_data()?;
    blocking(move || Ok(active_clone(&tenant)?.map(|r| clone_dto(r, &tenant)))).await
}

#[crate::command]
pub async fn save_voice_clone_recording(state: State<'_, AppState>, request: Request<'_>) -> AppResult<VoiceCloneDto> {
    let tenant = state.active_data()?;
    let raw_text = decoded_header(&request, "x-reference-text").ok_or_else(|| AppError::Validation(crate::t!("core.commands.voice.missing_reference_text")))?;
    let text = voice::normalize_text(&raw_text, voice::MAX_REFERENCE_TEXT_CHARS, &crate::t!("core.commands.voice.reference_text_label"))?;
    let bytes = audio_body(&request)?;
    blocking(move || {
        let samples = audio::decode_f32_le(&bytes)?;
        let duration = audio::duration_ms(samples.len());
        voice::validate_reference_duration(duration)?;
        if audio::is_effectively_silent(&samples) {
            return Err(AppError::Validation(crate::t!("core.commands.recording.no_speech_retry")));
        }
        let row = voice::CloneRow {
            reference_text: text,
            duration_ms: duration,
            source_kind: "recording".into(),
            source_key: None,
            clip_start_ms: 0,
            source_duration_ms: duration,
            created_at: now_ms(),
        };
        replace_reference(&tenant, |path| audio::write_wav(path, &samples), row)
    })
    .await
    .inspect(|_| state.search.brain_changed())
}

#[crate::command]
pub async fn create_voice_clone_from_entry(state: State<'_, AppState>, kind: String, key: String) -> AppResult<VoiceCloneDto> {
    let tenant = state.active_data()?;
    match kind.as_str() {
        "answer" => validate_question_id(&key)?,
        "memory" => validate_id(&key, || crate::t!("core.commands.memory.invalid_id"))?,
        _ => return Err(AppError::Validation(crate::t!("core.commands.voice.invalid_source"))),
    }
    let inner = state.clone_inner();
    if !crate::model::status(&inner.models_dir).ready {
        return Err(AppError::Model(crate::t!("core.commands.voice.needs_speech_model")));
    }
    blocking(move || {
        let audio_file = {
            let conn = tenant.conn()?;
            match kind.as_str() {
                "answer" => db::get_answer(&conn, &key)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.recording.not_found")))?.audio_file,
                "memory" => memory::get_entry(&conn, crate::memory::Book::Memories, &key)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.memory.not_found")))?.audio_file,
                _ => return Err(AppError::Validation(crate::t!("core.commands.voice.invalid_source"))),
            }
        }
        .ok_or_else(|| AppError::Validation(crate::t!("core.commands.recording.no_audio")))?;
        let samples = audio::read_wav(&file_in(&tenant.recordings_dir, &audio_file)?)?;
        let total_ms = audio::duration_ms(samples.len());
        if total_ms < voice::MIN_REFERENCE_MS {
            return Err(AppError::Validation(crate::t!("core.commands.voice.recording_too_short")));
        }
        let analyzed_len = samples.len().min(voice::ANALYSIS_MS as usize * audio::SAMPLE_RATE as usize / 1000);
        let analyzed = &samples[..analyzed_len];
        if audio::is_effectively_silent(analyzed) {
            return Err(AppError::Validation(crate::t!("core.commands.recording.no_speech")));
        }
        let segments = with_whisper(&inner, |ctx| crate::transcribe::segments(ctx, analyzed))?;
        let window = voice::pick_window(&segments, audio::duration_ms(analyzed_len), total_ms)
            .ok_or_else(|| AppError::Validation(crate::t!("core.commands.voice.no_clear_window")))?;
        let rate = audio::SAMPLE_RATE as i64;
        let from = ((window.start_ms * rate) / 1000).clamp(0, samples.len() as i64) as usize;
        let to = ((window.end_ms * rate) / 1000).clamp(from as i64, samples.len() as i64) as usize;
        let clip = &samples[from..to];
        let duration = audio::duration_ms(clip.len());
        voice::validate_reference_duration(duration)?;
        let text = voice::normalize_text(&window.text, voice::MAX_REFERENCE_TEXT_CHARS, &crate::t!("core.commands.voice.recording_text_label"))?;
        let row = voice::CloneRow {
            reference_text: text,
            duration_ms: duration,
            source_kind: kind,
            source_key: Some(key),
            clip_start_ms: window.start_ms,
            source_duration_ms: total_ms,
            created_at: now_ms(),
        };
        replace_reference(&tenant, |path| audio::write_wav(path, clip), row)
    })
    .await
    .inspect(|_| state.search.brain_changed())
}

#[crate::command]
pub async fn delete_voice_clone(state: State<'_, AppState>) -> AppResult<()> {
    let tenant = state.active_data()?;
    blocking(move || {
        let files = {
            let conn = tenant.conn()?;
            voice::clear_clone(&conn)?
        };
        let _ = fs::remove_file(reference_path(&tenant));
        remove_files_in(&samples_dir(&tenant), files);
        Ok(())
    })
    .await
    .inspect(|_| state.search.brain_changed())
}

#[crate::command]
pub async fn list_voice_samples(state: State<'_, AppState>) -> AppResult<Vec<VoiceSampleDto>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let rows = {
            let conn = tenant.conn()?;
            voice::list_samples(&conn)?
        };
        Ok(rows.into_iter().map(|r| sample_dto(r, &tenant)).collect())
    })
    .await
}

#[crate::command]
pub async fn synthesize_voice(app: AppHandle, state: State<'_, AppState>, text: String) -> AppResult<VoiceSampleDto> {
    let tenant = state.active_data()?;
    let text = text.trim().to_string();
    if text.is_empty() {
        return Err(AppError::Validation(crate::t!("core.commands.text.empty")));
    }
    if text.chars().count() > voice::MAX_TEXT_CHARS {
        return Err(AppError::Validation(crate::t!("core.commands.voice.text_too_long", max = voice::MAX_TEXT_CHARS)));
    }
    let inner = state.clone_inner();
    blocking(move || {
        let id = new_id();
        let file_name = format!("{id}.wav");
        let output = samples_dir(&tenant).join(&file_name);
        let duration_ms = synthesize(&app, &inner, &tenant, &text, &output, || crate::t!("core.commands.voice.create_sample_first"), |_| {})?;
        let row = voice::SampleRow { id, text, file_name, duration_ms, created_at: now_ms() };
        let inserted = {
            let conn = tenant.conn()?;
            voice::insert_sample(&conn, &row)
        };
        if let Err(err) = inserted {
            let _ = fs::remove_file(&output);
            return Err(err);
        }
        Ok(sample_dto(row, &tenant))
    })
    .await
}

#[crate::command]
pub async fn cancel_voice(state: State<'_, AppState>) -> AppResult<()> {
    state.voice_engine.cancel();
    Ok(())
}

#[crate::command]
pub async fn delete_voice_sample(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let tenant = state.active_data()?;
    validate_sample_id(&id)?;
    blocking(move || {
        let previous = {
            let conn = tenant.conn()?;
            voice::delete_sample(&conn, &id)?
        };
        remove_files_in(&samples_dir(&tenant), previous);
        Ok(())
    })
    .await
}

#[crate::command]
pub async fn voice_audio_peaks(state: State<'_, AppState>, target: String, bins: u32) -> AppResult<Vec<f32>> {
    let tenant = state.active_data()?;
    let bins = peak_bins(bins);
    if target != "reference" {
        validate_sample_id(&target)?;
    }
    blocking(move || {
        let path = if target == "reference" {
            reference_path(&tenant)
        } else {
            let row = {
                let conn = tenant.conn()?;
                voice::get_sample(&conn, &target)?
            };
            let row = row.ok_or_else(|| AppError::Validation(crate::t!("core.commands.voice.sample_not_found")))?;
            sample_path(&tenant, &row.file_name)?
        };
        let (samples, _) = audio::read_wav_any(&path)?;
        Ok(audio::peaks(&samples, bins))
    })
    .await
}
