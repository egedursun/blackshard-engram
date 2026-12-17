use serde::Serialize;
use tauri::{ipc::Request, AppHandle, State};

use super::common::{
    audio_body, blocking, clean_text, decoded_header, file_in, header, now_ms, path_string, peak_bins, poking, recording_of, remove_entry_files, remove_files_in,
    store_recording, transcribe_recording, unique_stamp, validate_id, word_count,
};
use crate::audio;
use crate::db::{self, AnswerStatus};
use crate::error::{AppError, AppResult};
use crate::memory::{self, Book, MemoryRow, When};
use crate::people::{self, Teller};
use crate::state::AppState;

const PROGRESS_EVENT: &str = "memory://progress";
const ANECDOTE_PROGRESS_EVENT: &str = "anecdote://progress";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress {
    memory_id: String,
    percent: u8,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryDto {
    pub id: String,
    pub when: String,
    pub precision: &'static str,
    pub date_from: String,
    pub date_to: String,
    pub has_audio: bool,
    pub status: AnswerStatus,
    pub duration_ms: i64,
    pub raw_text: Option<String>,
    pub edited_text: Option<String>,
    pub transcribed_at: Option<i64>,
    pub edited_at: Option<i64>,
    pub transcription_ms: Option<i64>,
    pub word_count: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub teller: Option<Teller>,
}

impl From<MemoryRow> for MemoryDto {
    fn from(row: MemoryRow) -> Self {
        MemoryDto {
            status: row.status(),
            has_audio: row.audio_file.is_some(),
            precision: memory::precision_of(&row.date_spec).as_str(),
            id: row.id,
            when: row.date_spec,
            date_from: row.date_from,
            date_to: row.date_to,
            duration_ms: row.duration_ms,
            raw_text: row.raw_text,
            edited_text: row.edited_text,
            transcribed_at: row.transcribed_at,
            edited_at: row.edited_at,
            transcription_ms: row.transcription_ms,
            word_count: row.word_count,
            created_at: row.created_at,
            updated_at: row.updated_at,
            teller: None,
        }
    }
}

fn invalid_id(book: Book) -> String {
    match book {
        Book::Memories => crate::t!("core.commands.memory.invalid_id"),
        Book::Anecdotes => crate::t!("core.commands.anecdote.invalid_id"),
    }
}

fn not_found(book: Book) -> String {
    match book {
        Book::Memories => crate::t!("core.commands.memory.not_found"),
        Book::Anecdotes => crate::t!("core.commands.anecdote.not_found"),
    }
}

fn valid_id(book: Book, id: &str) -> AppResult<()> {
    validate_id(id, || invalid_id(book))
}

fn existing(conn: &rusqlite::Connection, book: Book, id: &str) -> AppResult<MemoryRow> {
    memory::get_entry(conn, book, id)?.ok_or_else(|| AppError::Validation(not_found(book)))
}

fn to_dto(conn: &rusqlite::Connection, book: Book, row: MemoryRow) -> AppResult<MemoryDto> {
    let teller = match book {
        Book::Memories => None,
        Book::Anecdotes => people::teller(conn, &row.id)?,
    };
    Ok(MemoryDto { teller, ..MemoryDto::from(row) })
}

fn reload(conn: &rusqlite::Connection, book: Book, id: &str, missing: impl FnOnce() -> String) -> AppResult<MemoryDto> {
    let row = memory::get_entry(conn, book, id)?.ok_or_else(|| AppError::Internal(missing()))?;
    to_dto(conn, book, row)
}

fn when_for(conn: &rusqlite::Connection, book: Book, id: &str, spec: Option<&str>, birth: Option<&str>) -> AppResult<When> {
    if let Some(row) = memory::get_entry(conn, book, id)? {
        return Ok(row.when());
    }
    let spec = spec.ok_or_else(|| AppError::Validation(crate::t!("core.commands.memory.missing_date")))?;
    memory::resolve(spec, birth)
}

fn teller_for(conn: &rusqlite::Connection, book: Book, id: &str, teller: Option<&str>) -> AppResult<Option<String>> {
    if book != Book::Anecdotes || memory::get_entry(conn, book, id)?.is_some() {
        return Ok(None);
    }
    let person = teller.ok_or_else(|| AppError::Validation(crate::t!("core.commands.anecdote.missing_teller")))?;
    validate_id(person, || crate::t!("core.people.not_found"))?;
    if !people::exists(conn, person)? {
        return Err(AppError::Validation(crate::t!("core.people.not_found")));
    }
    Ok(Some(person.to_string()))
}

fn attach_teller(conn: &rusqlite::Connection, id: &str, teller: Option<&str>) -> AppResult<()> {
    match teller {
        Some(person) => people::set_teller(conn, id, person),
        None => Ok(()),
    }
}

async fn list(state: &AppState, book: Book) -> AppResult<Vec<MemoryDto>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        let mut tellers = match book {
            Book::Memories => Default::default(),
            Book::Anecdotes => people::tellers(&conn)?,
        };
        Ok(memory::list_entries(&conn, book)?
            .into_iter()
            .map(|row| {
                let teller = tellers.remove(&row.id);
                MemoryDto { teller, ..MemoryDto::from(row) }
            })
            .collect())
    })
    .await
}

fn save_samples(tenant: &crate::user_data::UserData, book: Book, id: &str, spec: Option<&str>, teller: Option<&str>, birth: Option<&str>, samples: &[f32]) -> AppResult<MemoryDto> {
    let (when, teller) = {
        let conn = tenant.conn()?;
        (when_for(&conn, book, id, spec, birth)?, teller_for(&conn, book, id, teller)?)
    };
    let file_name = format!("{}-{id}-{}.wav", book.kind(), unique_stamp());
    store_recording(tenant, &file_name, samples, |conn, duration| {
        let tx = conn.unchecked_transaction()?;
        let previous = memory::upsert_recording(&tx, book, id, &when, &file_name, duration, now_ms())?;
        attach_teller(&tx, id, teller.as_deref())?;
        tx.commit()?;
        Ok(previous)
    })?;
    let conn = tenant.conn()?;
    reload(&conn, book, id, || crate::t!("core.commands.memory.saved_unreadable"))
}

async fn save_recording(state: &AppState, request: &Request<'_>, book: Book) -> AppResult<MemoryDto> {
    poking(state, async {
        let tenant = state.active_data()?;
        let id = header(request, "x-memory-id").ok_or_else(|| AppError::Validation(invalid_id(book)))?;
        valid_id(book, &id)?;
        let spec = header(request, "x-memory-when");
        let teller = header(request, "x-memory-teller");
        let bytes = audio_body(request)?;
        let birth = state.active_birth_date()?;
        blocking(move || {
            let samples = audio::decode_f32_le(&bytes)?;
            save_samples(&tenant, book, &id, spec.as_deref(), teller.as_deref(), birth.as_deref(), &samples)
        })
        .await
    })
    .await
}

async fn import_audio(state: &AppState, request: &Request<'_>, book: Book) -> AppResult<MemoryDto> {
    poking(state, async {
        let tenant = state.active_data()?;
        let id = header(request, "x-memory-id").ok_or_else(|| AppError::Validation(invalid_id(book)))?;
        valid_id(book, &id)?;
        let spec = header(request, "x-memory-when");
        let teller = header(request, "x-memory-teller");
        let name = decoded_header(request, "x-file-name").unwrap_or_default();
        let bytes = audio_body(request)?;
        let birth = state.active_birth_date()?;
        blocking(move || {
            let samples = crate::experience::audio_in::decode_upload(&bytes, &name, audio::MAX_DURATION_MS)?;
            save_samples(&tenant, book, &id, spec.as_deref(), teller.as_deref(), birth.as_deref(), &samples)
        })
        .await
    })
    .await
}

async fn transcribe(app: AppHandle, state: &AppState, book: Book, id: String, force: bool) -> AppResult<MemoryDto> {
    poking(state, async {
        let tenant = state.active_data()?;
        valid_id(book, &id)?;
        let row = existing(&*tenant.conn()?, book, &id)?;
        if row.edited_text.is_some() && !force {
            return Err(AppError::Validation(crate::t!("core.commands.memory.retranscribe_confirm")));
        }
        let inner = state.clone_inner();
        let event = match book {
            Book::Memories => PROGRESS_EVENT,
            Book::Anecdotes => ANECDOTE_PROGRESS_EVENT,
        };
        blocking(move || {
            let path = recording_of(&tenant, row.audio_file.as_deref())?;
            let emit = move |percent: i32| {
                crate::alerts::emit_all(&app, event, Progress { memory_id: id.clone(), percent: percent.clamp(0, 100) as u8 });
            };
            emit(0);
            let transcript = transcribe_recording(&inner, &path, emit)?;
            let conn = tenant.conn()?;
            let expected = db::Expected {
                audio_file: row.audio_file.as_deref().unwrap_or_default(),
                raw_text: row.raw_text.as_deref(),
                edited_text: row.edited_text.as_deref(),
            };
            memory::set_transcript(&conn, book, &row.id, &expected, &transcript.text, transcript.elapsed_ms, transcript.words, now_ms())?;
            reload(&conn, book, &row.id, || crate::t!("core.commands.text.not_saved"))
        })
        .await
    })
    .await
}

async fn save_edit(state: &AppState, book: Book, id: String, text: String) -> AppResult<MemoryDto> {
    poking(state, async {
        let tenant = state.active_data()?;
        valid_id(book, &id)?;
        let text = clean_text(&text)?;
        blocking(move || {
            let conn = tenant.conn()?;
            memory::set_edit(&conn, book, &id, &text, now_ms())?;
            reload(&conn, book, &id, || crate::t!("core.commands.text.edit_not_saved"))
        })
        .await
    })
    .await
}

async fn save_text(state: &AppState, book: Book, id: String, when: Option<String>, teller: Option<String>, text: String) -> AppResult<MemoryDto> {
    poking(state, async {
        let tenant = state.active_data()?;
        valid_id(book, &id)?;
        let text = clean_text(&text)?;
        let birth = state.active_birth_date()?;
        blocking(move || {
            let conn = tenant.conn()?;
            if memory::get_entry(&conn, book, &id)?.is_some_and(|row| row.raw_text.is_some()) {
                return Err(AppError::Validation(crate::t!("core.commands.memory.text_exists")));
            }
            let when = when_for(&conn, book, &id, when.as_deref(), birth.as_deref())?;
            let teller = teller_for(&conn, book, &id, teller.as_deref())?;
            let tx = conn.unchecked_transaction()?;
            memory::set_manual_text(&tx, book, &id, &when, &text, word_count(&text), now_ms())?;
            attach_teller(&tx, &id, teller.as_deref())?;
            tx.commit()?;
            reload(&conn, book, &id, || crate::t!("core.commands.text.not_saved"))
        })
        .await
    })
    .await
}

async fn set_when(state: &AppState, book: Book, id: String, when: String) -> AppResult<MemoryDto> {
    poking(state, async {
        let tenant = state.active_data()?;
        valid_id(book, &id)?;
        let birth = state.active_birth_date()?;
        let resolved = memory::resolve(&when, birth.as_deref())?;
        blocking(move || {
            let conn = tenant.conn()?;
            memory::set_when(&conn, book, &id, &resolved, now_ms())?;
            reload(&conn, book, &id, || crate::t!("core.commands.memory.unreadable"))
        })
        .await
    })
    .await
}

async fn remove_audio(state: &AppState, book: Book, id: String) -> AppResult<Option<MemoryDto>> {
    poking(state, async {
        let tenant = state.active_data()?;
        valid_id(book, &id)?;
        blocking(move || {
            let conn = tenant.conn()?;
            let row = existing(&conn, book, &id)?;
            if row.raw_text.is_none() {
                let (photos, media, previous) = db::atomically(&conn, || {
                    let photos = db::delete_photos_for_owner(&conn, book.kind(), &id)?;
                    let media = db::delete_media_for_owner(&conn, book.kind(), &id)?;
                    Ok((photos, media, memory::delete(&conn, book, &id)?))
                })?;
                drop(conn);
                remove_entry_files(&tenant, previous, photos, media);
                return Ok(None);
            }
            let previous = memory::clear_audio(&conn, book, &id, now_ms())?;
            let dto = reload(&conn, book, &id, || crate::t!("core.commands.memory.unreadable"))?;
            drop(conn);
            remove_files_in(&tenant.recordings_dir, previous);
            Ok(Some(dto))
        })
        .await
    })
    .await
}

async fn delete(state: &AppState, book: Book, id: String) -> AppResult<()> {
    poking(state, async {
        let tenant = state.active_data()?;
        valid_id(book, &id)?;
        blocking(move || {
            let (previous, photos, media) = {
                let conn = tenant.conn()?;
                db::atomically(&conn, || {
                    let photos = db::delete_photos_for_owner(&conn, book.kind(), &id)?;
                    let media = db::delete_media_for_owner(&conn, book.kind(), &id)?;
                    Ok((memory::delete(&conn, book, &id)?, photos, media))
                })?
            };
            remove_entry_files(&tenant, previous, photos, media);
            Ok(())
        })
        .await
    })
    .await
}

async fn recording_file(state: &AppState, book: Book, id: String) -> AppResult<Option<String>> {
    let tenant = state.active_data()?;
    valid_id(book, &id)?;
    blocking(move || {
        let conn = tenant.conn()?;
        let file = memory::get_entry(&conn, book, &id)?.and_then(|r| r.audio_file);
        Ok(file.and_then(|f| file_in(&tenant.recordings_dir, &f).ok()).map(|p| path_string(&p)))
    })
    .await
}

async fn recording_peaks(state: &AppState, book: Book, id: String, bins: u32) -> AppResult<Vec<f32>> {
    let tenant = state.active_data()?;
    valid_id(book, &id)?;
    let bins = peak_bins(bins);
    blocking(move || {
        let row = existing(&*tenant.conn()?, book, &id)?;
        let samples = audio::read_wav(&recording_of(&tenant, row.audio_file.as_deref())?)?;
        Ok(audio::peaks(&samples, bins))
    })
    .await
}

#[crate::command]
pub async fn list_memories(state: State<'_, AppState>) -> AppResult<Vec<MemoryDto>> {
    list(&state, Book::Memories).await
}

#[crate::command]
pub async fn memory_save_recording(state: State<'_, AppState>, request: Request<'_>) -> AppResult<MemoryDto> {
    save_recording(&state, &request, Book::Memories).await
}

#[crate::command]
pub async fn memory_import_audio(state: State<'_, AppState>, request: Request<'_>) -> AppResult<MemoryDto> {
    import_audio(&state, &request, Book::Memories).await
}

#[crate::command]
pub async fn memory_transcribe(app: AppHandle, state: State<'_, AppState>, memory_id: String, force: bool) -> AppResult<MemoryDto> {
    transcribe(app, &state, Book::Memories, memory_id, force).await
}

#[crate::command]
pub async fn memory_save_edit(state: State<'_, AppState>, memory_id: String, text: String) -> AppResult<MemoryDto> {
    save_edit(&state, Book::Memories, memory_id, text).await
}

#[crate::command]
pub async fn memory_save_text(state: State<'_, AppState>, memory_id: String, when: Option<String>, text: String) -> AppResult<MemoryDto> {
    save_text(&state, Book::Memories, memory_id, when, None, text).await
}

#[crate::command]
pub async fn memory_set_when(state: State<'_, AppState>, memory_id: String, when: String) -> AppResult<MemoryDto> {
    set_when(&state, Book::Memories, memory_id, when).await
}

#[crate::command]
pub async fn memory_remove_audio(state: State<'_, AppState>, memory_id: String) -> AppResult<Option<MemoryDto>> {
    remove_audio(&state, Book::Memories, memory_id).await
}

#[crate::command]
pub async fn memory_delete(state: State<'_, AppState>, memory_id: String) -> AppResult<()> {
    delete(&state, Book::Memories, memory_id).await
}

#[crate::command]
pub async fn memory_recording_file(state: State<'_, AppState>, memory_id: String) -> AppResult<Option<String>> {
    recording_file(&state, Book::Memories, memory_id).await
}

#[crate::command]
pub async fn memory_recording_peaks(state: State<'_, AppState>, memory_id: String, bins: u32) -> AppResult<Vec<f32>> {
    recording_peaks(&state, Book::Memories, memory_id, bins).await
}

#[crate::command]
pub async fn list_anecdotes(state: State<'_, AppState>) -> AppResult<Vec<MemoryDto>> {
    list(&state, Book::Anecdotes).await
}

#[crate::command]
pub async fn anecdote_save_recording(state: State<'_, AppState>, request: Request<'_>) -> AppResult<MemoryDto> {
    save_recording(&state, &request, Book::Anecdotes).await
}

#[crate::command]
pub async fn anecdote_import_audio(state: State<'_, AppState>, request: Request<'_>) -> AppResult<MemoryDto> {
    import_audio(&state, &request, Book::Anecdotes).await
}

#[crate::command]
pub async fn anecdote_transcribe(app: AppHandle, state: State<'_, AppState>, anecdote_id: String, force: bool) -> AppResult<MemoryDto> {
    transcribe(app, &state, Book::Anecdotes, anecdote_id, force).await
}

#[crate::command]
pub async fn anecdote_save_edit(state: State<'_, AppState>, anecdote_id: String, text: String) -> AppResult<MemoryDto> {
    save_edit(&state, Book::Anecdotes, anecdote_id, text).await
}

#[crate::command]
pub async fn anecdote_save_text(state: State<'_, AppState>, anecdote_id: String, when: Option<String>, teller: Option<String>, text: String) -> AppResult<MemoryDto> {
    save_text(&state, Book::Anecdotes, anecdote_id, when, teller, text).await
}

#[crate::command]
pub async fn anecdote_set_when(state: State<'_, AppState>, anecdote_id: String, when: String) -> AppResult<MemoryDto> {
    set_when(&state, Book::Anecdotes, anecdote_id, when).await
}

#[crate::command]
pub async fn anecdote_set_teller(state: State<'_, AppState>, anecdote_id: String, person_id: String) -> AppResult<MemoryDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        valid_id(Book::Anecdotes, &anecdote_id)?;
        validate_id(&person_id, || crate::t!("core.people.not_found"))?;
        blocking(move || {
            let conn = tenant.conn()?;
            existing(&conn, Book::Anecdotes, &anecdote_id)?;
            people::set_teller(&conn, &anecdote_id, &person_id)?;
            conn.execute("UPDATE anecdotes SET updated_at = ?2 WHERE id = ?1", rusqlite::params![anecdote_id, now_ms()])?;
            reload(&conn, Book::Anecdotes, &anecdote_id, || crate::t!("core.commands.memory.unreadable"))
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn anecdote_remove_audio(state: State<'_, AppState>, anecdote_id: String) -> AppResult<Option<MemoryDto>> {
    remove_audio(&state, Book::Anecdotes, anecdote_id).await
}

#[crate::command]
pub async fn anecdote_delete(state: State<'_, AppState>, anecdote_id: String) -> AppResult<()> {
    delete(&state, Book::Anecdotes, anecdote_id).await
}

#[crate::command]
pub async fn anecdote_recording_file(state: State<'_, AppState>, anecdote_id: String) -> AppResult<Option<String>> {
    recording_file(&state, Book::Anecdotes, anecdote_id).await
}

#[crate::command]
pub async fn anecdote_recording_peaks(state: State<'_, AppState>, anecdote_id: String, bins: u32) -> AppResult<Vec<f32>> {
    recording_peaks(&state, Book::Anecdotes, anecdote_id, bins).await
}
