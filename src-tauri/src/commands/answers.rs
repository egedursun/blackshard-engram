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
pub async fn transcribe_answer<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, question_id: String, force: bool) -> AppResult<AnswerDto> {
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
            let profile = tenant.profile_id.clone();
            let emit = move |percent: i32| {
                crate::alerts::emit_for(&app, &profile, PROGRESS_EVENT, Progress { question_id: question_id.clone(), percent: percent.clamp(0, 100) as u8 });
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

#[cfg(test)]
mod tests {
    mod integration {
        use crate::testdir::{pcm, Ipc, Signed};
        use serde_json::json;

        fn ipc(signed: &Signed) -> Ipc {
            Ipc::new(
                &signed.state,
                tauri::generate_handler![
                    super::super::list_answers,
                    super::super::save_recording,
                    super::super::import_answer_audio,
                    super::super::save_edit,
                    super::super::save_answer_text,
                    super::super::remove_answer_audio,
                    super::super::delete_answer,
                    super::super::recording_file,
                    super::super::recording_peaks,
                    super::super::transcribe_answer
                ],
            )
        }

        #[test]
        fn an_answer_goes_from_recording_to_edit_to_removal_through_the_real_ipc() {
            let signed = Signed::new("answers");
            let ipc = ipc(&signed);
            let saved = ipc.raw("save_recording", pcm(1.0, 0.5), &[("x-question-id", "C01-001")]).unwrap();
            assert_eq!((saved["status"].as_str(), saved["hasAudio"].as_bool(), saved["durationMs"].as_i64()), (Some("recorded"), Some(true), Some(1000)));
            let file = ipc.call("recording_file", json!({ "questionId": "C01-001" })).unwrap();
            let path = std::path::PathBuf::from(file.as_str().unwrap());
            assert!(path.starts_with(&signed.data().recordings_dir) && path.is_file());
            let peaks = ipc.call("recording_peaks", json!({ "questionId": "C01-001", "bins": 1 })).unwrap();
            assert_eq!(peaks.as_array().unwrap().len(), 16, "too few bins are raised to the smallest allowed");
            let again = ipc.raw("save_recording", pcm(2.0, 0.5), &[("x-question-id", "C01-001")]).unwrap();
            assert_eq!(again["durationMs"].as_i64(), Some(2000));
            assert!(!path.exists(), "a new recording replaces the old file");
            assert!(ipc.call("save_edit", json!({ "questionId": "C01-001", "text": "erken" })).is_err(), "there is nothing to edit before a transcript");
            {
                let data = signed.data();
                let conn = data.conn().unwrap();
                let row = crate::db::get_answer(&conn, "C01-001").unwrap().unwrap();
                let expected = crate::db::Expected { audio_file: row.audio_file.as_deref().unwrap(), raw_text: None, edited_text: None };
                crate::db::set_transcript(&conn, "C01-001", &expected, "sesten gelen", 10, 2, 5).unwrap();
            }
            let edited = ipc.call("save_edit", json!({ "questionId": "C01-001", "text": "  düzeltilmiş metin  " })).unwrap();
            assert_eq!((edited["editedText"].as_str(), edited["rawText"].as_str()), (Some("düzeltilmiş metin"), Some("sesten gelen")));
            let kept = ipc.call("remove_answer_audio", json!({ "questionId": "C01-001" })).unwrap();
            assert_eq!((kept["hasAudio"].as_bool(), kept["editedText"].as_str()), (Some(false), Some("düzeltilmiş metin")), "the transcript outlives its audio");
            ipc.raw("save_recording", pcm(1.0, 0.5), &[("x-question-id", "C01-002")]).unwrap();
            assert!(ipc.call("remove_answer_audio", json!({ "questionId": "C01-002" })).unwrap().is_null(), "an answer with no transcript goes away with its audio");
            ipc.call("delete_answer", json!({ "questionId": "C01-001" })).unwrap();
            assert!(ipc.call("list_answers", json!({})).unwrap().as_array().unwrap().is_empty());
            assert_eq!(std::fs::read_dir(&signed.data().recordings_dir).unwrap().count(), 0, "no audio is left behind");
        }

        #[test]
        fn typed_answers_keep_their_text_when_the_audio_goes() {
            let signed = Signed::new("answers-text");
            let ipc = ipc(&signed);
            let typed = ipc.call("save_answer_text", json!({ "questionId": "C02-003", "text": "Bir iki üç" })).unwrap();
            assert_eq!((typed["status"].as_str(), typed["wordCount"].as_i64()), (Some("transcribed"), Some(3)));
            assert!(ipc.call("save_answer_text", json!({ "questionId": "C02-003", "text": "ikinci" })).is_err(), "a written answer is not overwritten");
            ipc.raw("save_recording", pcm(1.0, 0.5), &[("x-question-id", "C02-003")]).unwrap();
            let kept = ipc.call("remove_answer_audio", json!({ "questionId": "C02-003" })).unwrap();
            assert_eq!((kept["hasAudio"].as_bool(), kept["rawText"].as_str()), (Some(false), Some("Bir iki üç")), "typed text survives adding and removing audio");
            ipc.call("delete_answer", json!({ "questionId": "C02-003" })).unwrap();
            assert!(ipc.call("recording_file", json!({ "questionId": "C02-003" })).unwrap().is_null());
            assert!(ipc.call("recording_peaks", json!({ "questionId": "C02-003", "bins": 32 })).is_err());
        }

        #[test]
        fn an_uploaded_recording_is_kept_and_transcription_waits_for_the_speech_model() {
            let signed = Signed::new("answers-import");
            let ipc = ipc(&signed);
            let wav = signed.dir.join("cevap.wav");
            crate::audio::write_wav(&wav, &(0..16_000).map(|i| 0.4 * (i as f32 * 0.1).sin()).collect::<Vec<_>>()).unwrap();
            let saved = ipc.raw("import_answer_audio", std::fs::read(&wav).unwrap(), &[("x-question-id", "C03-004"), ("x-file-name", "cevap%20kayd%C4%B1.wav")]).unwrap();
            assert_eq!((saved["hasAudio"].as_bool(), saved["durationMs"].as_i64()), (Some(true), Some(1000)));
            assert!(ipc.call("transcribe_answer", json!({ "questionId": "C03-004", "force": false })).is_err(), "no speech model is installed");
            assert!(ipc.call("transcribe_answer", json!({ "questionId": "C09-999", "force": false })).is_err(), "an unknown answer");
            ipc.call("save_answer_text", json!({ "questionId": "C04-001", "text": "yazılı" })).unwrap();
            assert!(ipc.call("transcribe_answer", json!({ "questionId": "C04-001", "force": true })).is_err(), "a typed answer has no audio");
        }

        #[test]
        fn malformed_requests_are_refused_before_anything_is_written() {
            let signed = Signed::new("answers-bad");
            let ipc = ipc(&signed);
            assert!(ipc.raw("save_recording", pcm(1.0, 0.5), &[]).is_err(), "the question id header is required");
            for bad in ["C1-001", "../../x", "C01-00a"] {
                assert!(ipc.raw("save_recording", pcm(1.0, 0.5), &[("x-question-id", bad)]).is_err(), "{bad}");
                assert!(ipc.call("save_edit", json!({ "questionId": bad, "text": "x" })).is_err(), "{bad}");
            }
            assert!(ipc.raw("save_recording", vec![0u8; 7], &[("x-question-id", "C01-001")]).is_err(), "misaligned samples");
            assert!(ipc.raw("save_recording", Vec::new(), &[("x-question-id", "C01-001")]).is_err(), "empty audio");
            assert!(ipc.call("save_recording", json!({ "questionId": "C01-001" })).is_err(), "audio must come as raw bytes");
            assert!(ipc.call("save_answer_text", json!({ "questionId": "C01-001", "text": "   " })).is_err());
            assert!(ipc.call("remove_answer_audio", json!({ "questionId": "C01-001" })).is_err(), "nothing to remove");
            assert!(ipc.raw("import_answer_audio", b"not audio".to_vec(), &[("x-question-id", "C01-001"), ("x-file-name", "a%20b.mp3")]).is_err());
            assert!(ipc.call("list_answers", json!({})).unwrap().as_array().unwrap().is_empty());
            assert_eq!(std::fs::read_dir(&signed.data().recordings_dir).unwrap().count(), 0);
        }

        #[test]
        fn a_phone_reaches_only_the_profile_it_names_and_only_while_that_profile_is_open() {
            let signed = Signed::new("answers-caller");
            let other = signed.another("Mert", "mertin-sifresi-1");
            let ipc = ipc(&signed);
            ipc.call("save_answer_text", json!({ "questionId": "C01-001", "text": "Elif'in cevabı" })).unwrap();
            assert!(ipc.call_as(&other, "list_answers", json!({})).is_err(), "a locked profile is not reachable");
            signed.state.open_in_background(&other, "mertin-sifresi-1", 10).unwrap();
            assert!(ipc.call_as(&other, "list_answers", json!({})).unwrap().as_array().unwrap().is_empty(), "Mert sees none of Elif's answers");
            ipc.call_as(&other, "save_answer_text", json!({ "questionId": "C01-001", "text": "Mert'in cevabı" })).unwrap();
            let mine = ipc.call("list_answers", json!({})).unwrap();
            assert_eq!(mine[0]["rawText"].as_str(), Some("Elif'in cevabı"), "the desktop still sees its own profile");
            let theirs = ipc.call_as(&other, "list_answers", json!({})).unwrap();
            assert_eq!(theirs.as_array().unwrap().len(), 1);
            assert_eq!(theirs[0]["rawText"].as_str(), Some("Mert'in cevabı"));
            assert!(ipc.call_as("ffffffffffffffffffffffffffffffff", "list_answers", json!({})).is_err());
        }
    }
}
