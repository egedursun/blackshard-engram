use serde::Serialize;
use tauri::{ipc::Request, AppHandle, Emitter, State};

use super::common::{
    audio_body, blocking, clean_text, file_in, header, now_ms, path_string, peak_bins, poking, recording_of, remove_entry_files, remove_files_in,
    store_recording, transcribe_recording, unique_stamp, validate_memory_date, word_count,
};
use crate::audio;
use crate::db::{self, AnswerStatus};
use crate::error::{AppError, AppResult};
use crate::memory::{self, MemoryRow};
use crate::state::AppState;
use crate::user_data::UserData;

const PROGRESS_EVENT: &str = "memory://progress";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress {
    memory_date: String,
    percent: u8,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryDto {
    pub memory_date: String,
    pub has_audio: bool,
    pub status: AnswerStatus,
    pub duration_ms: i64,
    pub raw_text: Option<String>,
    pub edited_text: Option<String>,
    pub transcribed_at: Option<i64>,
    pub edited_at: Option<i64>,
    pub transcription_ms: Option<i64>,
    pub word_count: Option<i64>,
    pub updated_at: i64,
}

impl From<MemoryRow> for MemoryDto {
    fn from(row: MemoryRow) -> Self {
        MemoryDto {
            status: row.status(),
            has_audio: row.audio_file.is_some(),
            memory_date: row.memory_date,
            duration_ms: row.duration_ms,
            raw_text: row.raw_text,
            edited_text: row.edited_text,
            transcribed_at: row.transcribed_at,
            edited_at: row.edited_at,
            transcription_ms: row.transcription_ms,
            word_count: row.word_count,
            updated_at: row.updated_at,
        }
    }
}

fn existing(tenant: &UserData, date: &str) -> AppResult<MemoryRow> {
    let conn = tenant.conn()?;
    memory::get_memory(&conn, date)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.memory.not_found_for_date")))
}

fn reload(conn: &rusqlite::Connection, date: &str, missing: impl FnOnce() -> String) -> AppResult<MemoryDto> {
    memory::get_memory(conn, date)?
        .map(MemoryDto::from)
        .ok_or_else(|| AppError::Internal(missing()))
}

#[tauri::command]
pub async fn list_memories(state: State<'_, AppState>) -> AppResult<Vec<MemoryDto>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        Ok(memory::list_memories(&conn)?.into_iter().map(MemoryDto::from).collect())
    })
    .await
}

#[tauri::command]
pub async fn memory_save_recording(state: State<'_, AppState>, request: Request<'_>) -> AppResult<MemoryDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        let date = header(&request, "x-memory-date").ok_or_else(|| AppError::Validation(crate::t!("core.commands.memory.missing_date")))?;
        let bytes = audio_body(&request)?;
        let birth = state.active_birth_date()?;
        memory::validate_memory_date(&date, birth.as_deref())?;
        blocking(move || {
            let samples = audio::decode_f32_le(&bytes)?;
            let file_name = format!("memory-{date}-{}.wav", unique_stamp());
            store_recording(&tenant, &file_name, &samples, |conn, duration| memory::upsert_recording(conn, &date, &file_name, duration, now_ms()))?;
            let conn = tenant.conn()?;
            reload(&conn, &date, || crate::t!("core.commands.memory.saved_unreadable"))
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn memory_transcribe(app: AppHandle, state: State<'_, AppState>, memory_date: String, force: bool) -> AppResult<MemoryDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_memory_date(&memory_date)?;
        let row = existing(&tenant, &memory_date)?;
        if row.edited_text.is_some() && !force {
            return Err(AppError::Validation(crate::t!("core.commands.memory.retranscribe_confirm")));
        }
        let inner = state.clone_inner();
        blocking(move || {
            let path = recording_of(&tenant, row.audio_file.as_deref())?;
            let emit = move |percent: i32| {
                let _ = app.emit(PROGRESS_EVENT, Progress { memory_date: memory_date.clone(), percent: percent.clamp(0, 100) as u8 });
            };
            emit(0);
            let transcript = transcribe_recording(&inner, &path, emit)?;
            let conn = tenant.conn()?;
            let expected = db::Expected {
                audio_file: row.audio_file.as_deref().unwrap_or_default(),
                raw_text: row.raw_text.as_deref(),
                edited_text: row.edited_text.as_deref(),
            };
            memory::set_transcript(&conn, &row.memory_date, &expected, &transcript.text, transcript.elapsed_ms, transcript.words, now_ms())?;
            reload(&conn, &row.memory_date, || crate::t!("core.commands.text.not_saved"))
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn memory_save_edit(state: State<'_, AppState>, memory_date: String, text: String) -> AppResult<MemoryDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_memory_date(&memory_date)?;
        let text = clean_text(&text)?;
        blocking(move || {
            let conn = tenant.conn()?;
            memory::set_edit(&conn, &memory_date, &text, now_ms())?;
            reload(&conn, &memory_date, || crate::t!("core.commands.text.edit_not_saved"))
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn memory_save_text(state: State<'_, AppState>, memory_date: String, text: String) -> AppResult<MemoryDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_memory_date(&memory_date)?;
        let text = clean_text(&text)?;
        let birth = state.active_birth_date()?;
        memory::validate_memory_date(&memory_date, birth.as_deref())?;
        blocking(move || {
            let conn = tenant.conn()?;
            if memory::get_memory(&conn, &memory_date)?.is_some_and(|row| row.raw_text.is_some()) {
                return Err(AppError::Validation(crate::t!("core.commands.memory.text_exists")));
            }
            memory::set_manual_text(&conn, &memory_date, &text, word_count(&text), now_ms())?;
            reload(&conn, &memory_date, || crate::t!("core.commands.text.not_saved"))
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn memory_remove_audio(state: State<'_, AppState>, memory_date: String) -> AppResult<Option<MemoryDto>> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_memory_date(&memory_date)?;
        blocking(move || {
            let conn = tenant.conn()?;
            let row = memory::get_memory(&conn, &memory_date)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.memory.not_found_for_date")))?;
            if row.raw_text.is_none() {
                let photos = db::delete_photos_for_owner(&conn, "memory", &memory_date)?;
                let previous = memory::delete(&conn, &memory_date)?;
                drop(conn);
                remove_entry_files(&tenant, previous, photos);
                return Ok(None);
            }
            let previous = memory::clear_audio(&conn, &memory_date, now_ms())?;
            let dto = reload(&conn, &memory_date, || crate::t!("core.commands.memory.unreadable"))?;
            drop(conn);
            remove_files_in(&tenant.recordings_dir, previous);
            Ok(Some(dto))
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn memory_delete(state: State<'_, AppState>, memory_date: String) -> AppResult<()> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_memory_date(&memory_date)?;
        blocking(move || {
            let (previous, photos) = {
                let conn = tenant.conn()?;
                let photos = db::delete_photos_for_owner(&conn, "memory", &memory_date)?;
                (memory::delete(&conn, &memory_date)?, photos)
            };
            remove_entry_files(&tenant, previous, photos);
            Ok(())
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn memory_recording_file(state: State<'_, AppState>, memory_date: String) -> AppResult<Option<String>> {
    let tenant = state.active_data()?;
    validate_memory_date(&memory_date)?;
    blocking(move || {
        let conn = tenant.conn()?;
        let file = memory::get_memory(&conn, &memory_date)?.and_then(|r| r.audio_file);
        Ok(file.and_then(|f| file_in(&tenant.recordings_dir, &f).ok()).map(|p| path_string(&p)))
    })
    .await
}

#[tauri::command]
pub async fn memory_recording_peaks(state: State<'_, AppState>, memory_date: String, bins: u32) -> AppResult<Vec<f32>> {
    let tenant = state.active_data()?;
    validate_memory_date(&memory_date)?;
    let bins = peak_bins(bins);
    blocking(move || {
        let row = existing(&tenant, &memory_date)?;
        let samples = audio::read_wav(&recording_of(&tenant, row.audio_file.as_deref())?)?;
        Ok(audio::peaks(&samples, bins))
    })
    .await
}
