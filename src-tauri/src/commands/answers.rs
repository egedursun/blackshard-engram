use serde::Serialize;
use tauri::{ipc::Request, AppHandle, State};

use super::common::{
    audio_body, blocking, clean_text, decoded_header, file_in, header, now_ms, path_string, peak_bins, poking, recording_of, remove_entry_files, remove_files_in,
    store_recording, transcribe_recording, unique_stamp, validate_question_id, word_count,
};
use crate::audio;
use crate::db::{self, AnswerRow, AnswerStatus};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

const PROGRESS_EVENT: &str = "transcription://progress";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress {
    question_id: String,
    percent: u8,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerDto {
    pub question_id: String,
    pub has_audio: bool,
    pub status: AnswerStatus,
    pub duration_ms: i64,
    pub raw_text: Option<String>,
    pub edited_text: Option<String>,
    pub transcribed_at: Option<i64>,
    pub edited_at: Option<i64>,
    pub updated_at: i64,
    pub transcription_ms: Option<i64>,
    pub word_count: Option<i64>,
}

impl From<AnswerRow> for AnswerDto {
    fn from(row: AnswerRow) -> Self {
        AnswerDto {
            status: row.status(),
            has_audio: row.audio_file.is_some(),
            question_id: row.question_id,
            duration_ms: row.duration_ms,
            raw_text: row.raw_text,
            edited_text: row.edited_text,
            transcribed_at: row.transcribed_at,
            edited_at: row.edited_at,
            updated_at: row.updated_at,
            transcription_ms: row.transcription_ms,
            word_count: row.word_count,
        }
    }
}

fn existing(tenant: &UserData, question_id: &str) -> AppResult<AnswerRow> {
    let conn = tenant.conn()?;
    db::get_answer(&conn, question_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.answer.not_found")))
}

fn reload(conn: &rusqlite::Connection, question_id: &str, missing: impl FnOnce() -> String) -> AppResult<AnswerDto> {
    db::get_answer(conn, question_id)?
        .map(AnswerDto::from)
        .ok_or_else(|| AppError::Internal(missing()))
}

#[crate::command]
pub async fn list_answers(state: State<'_, AppState>) -> AppResult<Vec<AnswerDto>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        Ok(db::list_answers(&conn)?.into_iter().map(AnswerDto::from).collect())
    })
    .await
}

#[crate::command]
pub async fn save_recording(state: State<'_, AppState>, request: Request<'_>) -> AppResult<AnswerDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        let question_id = header(&request, "x-question-id").ok_or_else(|| AppError::Validation(crate::t!("core.commands.answer.missing_question_id")))?;
        validate_question_id(&question_id)?;
        let bytes = audio_body(&request)?;
        blocking(move || {
            let samples = audio::decode_f32_le(&bytes)?;
            let file_name = format!("{question_id}-{}.wav", unique_stamp());
            store_recording(&tenant, &file_name, &samples, |conn, duration| db::upsert_recording(conn, &question_id, &file_name, duration, now_ms()))?;
            let conn = tenant.conn()?;
            reload(&conn, &question_id, || crate::t!("core.commands.recording.saved_unreadable"))
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn import_answer_audio(state: State<'_, AppState>, request: Request<'_>) -> AppResult<AnswerDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        let question_id = header(&request, "x-question-id").ok_or_else(|| AppError::Validation(crate::t!("core.commands.answer.missing_question_id")))?;
        validate_question_id(&question_id)?;
        let name = decoded_header(&request, "x-file-name").unwrap_or_default();
        let bytes = audio_body(&request)?;
        blocking(move || {
            let samples = crate::experience::audio_in::decode_upload(&bytes, &name, audio::MAX_DURATION_MS)?;
            let file_name = format!("{question_id}-{}.wav", unique_stamp());
            store_recording(&tenant, &file_name, &samples, |conn, duration| db::upsert_recording(conn, &question_id, &file_name, duration, now_ms()))?;
            let conn = tenant.conn()?;
            reload(&conn, &question_id, || crate::t!("core.commands.recording.saved_unreadable"))
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn transcribe_answer(app: AppHandle, state: State<'_, AppState>, question_id: String, force: bool) -> AppResult<AnswerDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_question_id(&question_id)?;
        let row = existing(&tenant, &question_id)?;
        if row.edited_text.is_some() && !force {
            return Err(AppError::Validation(crate::t!("core.commands.answer.retranscribe_confirm")));
        }
        let inner = state.clone_inner();
        blocking(move || {
            let path = recording_of(&tenant, row.audio_file.as_deref())?;
            let emit = move |percent: i32| {
                crate::alerts::emit_all(&app, PROGRESS_EVENT, Progress { question_id: question_id.clone(), percent: percent.clamp(0, 100) as u8 });
            };
            emit(0);
            let transcript = transcribe_recording(&inner, &path, emit)?;
            let conn = tenant.conn()?;
            let expected = db::Expected {
                audio_file: row.audio_file.as_deref().unwrap_or_default(),
                raw_text: row.raw_text.as_deref(),
                edited_text: row.edited_text.as_deref(),
            };
            db::set_transcript(&conn, &row.question_id, &expected, &transcript.text, transcript.elapsed_ms, transcript.words, now_ms())?;
            reload(&conn, &row.question_id, || crate::t!("core.commands.answer.transcript_not_saved"))
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn save_edit(state: State<'_, AppState>, question_id: String, text: String) -> AppResult<AnswerDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_question_id(&question_id)?;
        let text = clean_text(&text)?;
        blocking(move || {
            let conn = tenant.conn()?;
            db::set_edit(&conn, &question_id, &text, now_ms())?;
            reload(&conn, &question_id, || crate::t!("core.commands.text.edit_not_saved"))
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn save_answer_text(state: State<'_, AppState>, question_id: String, text: String) -> AppResult<AnswerDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_question_id(&question_id)?;
        let text = clean_text(&text)?;
        blocking(move || {
            let conn = tenant.conn()?;
            if db::get_answer(&conn, &question_id)?.is_some_and(|row| row.raw_text.is_some()) {
                return Err(AppError::Validation(crate::t!("core.commands.answer.text_exists")));
            }
            db::set_manual_text(&conn, &question_id, &text, word_count(&text), now_ms())?;
            reload(&conn, &question_id, || crate::t!("core.commands.text.not_saved"))
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn remove_answer_audio(state: State<'_, AppState>, question_id: String) -> AppResult<Option<AnswerDto>> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_question_id(&question_id)?;
        blocking(move || {
            let conn = tenant.conn()?;
            let row = db::get_answer(&conn, &question_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.answer.not_found")))?;
            if row.raw_text.is_none() {
                let (photos, media, previous) = db::atomically(&conn, || {
                    let photos = db::delete_photos_for_owner(&conn, "answer", &question_id)?;
                    let media = db::delete_media_for_owner(&conn, "answer", &question_id)?;
                    Ok((photos, media, db::delete_answer(&conn, &question_id)?))
                })?;
                drop(conn);
                remove_entry_files(&tenant, previous, photos, media);
                return Ok(None);
            }
            let previous = db::clear_audio(&conn, &question_id, now_ms())?;
            let dto = reload(&conn, &question_id, || crate::t!("core.commands.recording.unreadable"))?;
            drop(conn);
            remove_files_in(&tenant.recordings_dir, previous);
            Ok(Some(dto))
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn delete_answer(state: State<'_, AppState>, question_id: String) -> AppResult<()> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_question_id(&question_id)?;
        blocking(move || {
            let (previous, photos, media) = {
                let conn = tenant.conn()?;
                db::atomically(&conn, || {
                    let photos = db::delete_photos_for_owner(&conn, "answer", &question_id)?;
                    let media = db::delete_media_for_owner(&conn, "answer", &question_id)?;
                    Ok((db::delete_answer(&conn, &question_id)?, photos, media))
                })?
            };
            remove_entry_files(&tenant, previous, photos, media);
            Ok(())
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn recording_file(state: State<'_, AppState>, question_id: String) -> AppResult<Option<String>> {
    let tenant = state.active_data()?;
    validate_question_id(&question_id)?;
    blocking(move || {
        let conn = tenant.conn()?;
        let file = db::get_answer(&conn, &question_id)?.and_then(|r| r.audio_file);
        Ok(file.and_then(|f| file_in(&tenant.recordings_dir, &f).ok()).map(|p| path_string(&p)))
    })
    .await
}

#[crate::command]
pub async fn recording_peaks(state: State<'_, AppState>, question_id: String, bins: u32) -> AppResult<Vec<f32>> {
    let tenant = state.active_data()?;
    validate_question_id(&question_id)?;
    let bins = peak_bins(bins);
    blocking(move || {
        let row = existing(&tenant, &question_id)?;
        let samples = audio::read_wav(&recording_of(&tenant, row.audio_file.as_deref())?)?;
        Ok(audio::peaks(&samples, bins))
    })
    .await
}
