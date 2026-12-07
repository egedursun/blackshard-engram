use std::fs;
use std::path::Path;

use serde::Serialize;
use tauri::{ipc::Request, State};

use super::common::{blocking, decoded_header, header, new_id, now_ms, path_string, poking, raw_body, remove_files_in, validate_id, validate_question_id};
use crate::db::{self, PhotoFile, PhotoRow};
use crate::error::{AppError, AppResult};
use crate::photo;
use crate::state::AppState;
use crate::user_data::UserData;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoDto {
    pub id: String,
    pub owner_kind: String,
    pub owner_key: String,
    pub question_id: String,
    pub caption: Option<String>,
    pub path: String,
    pub mime: String,
    pub byte_size: i64,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub taken_on: Option<String>,
}

pub fn photo_dto(row: PhotoRow, photos_dir: &Path) -> PhotoDto {
    PhotoDto {
        path: path_string(&photos_dir.join(&row.file_name)),
        question_id: if row.owner_kind == "answer" { row.owner_key.clone() } else { String::new() },
        id: row.id,
        owner_kind: row.owner_kind,
        owner_key: row.owner_key,
        caption: row.caption,
        mime: row.mime,
        byte_size: row.byte_size,
        position: row.position,
        created_at: row.created_at,
        updated_at: row.updated_at,
        taken_on: row.taken_on,
    }
}

fn validate_photo_id(id: &str) -> AppResult<()> {
    validate_id(id, || crate::t!("core.commands.photo.invalid_id"))
}

fn photo_body(request: &Request<'_>) -> AppResult<Vec<u8>> {
    let bytes = raw_body(request, || crate::t!("core.commands.photo.raw_body"))?;
    if bytes.len() > photo::MAX_PHOTO_BYTES {
        return Err(AppError::Validation(crate::t!("core.commands.photo.too_large")));
    }
    if !photo::is_supported(&bytes) {
        return Err(AppError::Validation(crate::t!("core.commands.photo.unsupported")));
    }
    Ok(bytes)
}

pub(crate) fn validate_owner(kind: &str, key: &str) -> AppResult<()> {
    match kind {
        "answer" => validate_question_id(key),
        "memory" => validate_id(key, || crate::t!("core.commands.memory.invalid_id")),
        "writing" | "experience" | "anecdote" => validate_id(key, || crate::t!("core.commands.photo.invalid_entry_id")),
        _ => Err(AppError::Validation(crate::t!("core.commands.photo.invalid_owner"))),
    }
}

pub(crate) fn ensure_owner(tenant: &UserData, kind: &str, key: &str) -> AppResult<()> {
    let conn = tenant.conn()?;
    let exists = match kind {
        "answer" => db::get_answer(&conn, key)?.is_some(),
        "memory" => crate::memory::get_entry(&conn, crate::memory::Book::Memories, key)?.is_some(),
        "experience" => crate::experience::store::row(&conn, key)?.is_some(),
        "writing" => crate::writing::get(&conn, key)?.is_some(),
        "anecdote" => crate::memory::get_entry(&conn, crate::memory::Book::Anecdotes, key)?.is_some(),
        _ => return Err(AppError::Validation(crate::t!("core.commands.photo.invalid_owner"))),
    };
    if exists {
        return Ok(());
    }
    Err(AppError::Validation(match kind {
        "answer" => crate::t!("core.commands.photo.answer_missing"),
        "memory" => crate::t!("core.commands.photo.memory_missing"),
        "experience" => crate::t!("core.commands.photo.experience_missing"),
        "writing" => crate::t!("core.commands.photo.writing_missing"),
        "anecdote" => crate::t!("core.commands.photo.anecdote_missing"),
        _ => crate::t!("core.commands.photo.invalid_owner"),
    }))
}

pub fn store_photo(tenant: &UserData, jpeg: &[u8], insert: impl FnOnce(&rusqlite::Connection, &PhotoFile<'_>) -> AppResult<PhotoRow>) -> AppResult<PhotoDto> {
    let id = new_id();
    let file_name = format!("{id}.jpg");
    let final_path = tenant.photos_dir.join(&file_name);
    let tmp_path = tenant.photos_dir.join(format!("{file_name}.tmp"));
    if let Err(err) = fs::write(&tmp_path, jpeg).and_then(|_| fs::rename(&tmp_path, &final_path)) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err.into());
    }
    let file = PhotoFile { id: &id, file_name: &file_name, mime: "image/jpeg", byte_size: jpeg.len() as i64 };
    let inserted = {
        let conn = tenant.conn()?;
        insert(&conn, &file)
    };
    match inserted {
        Ok(row) => Ok(photo_dto(row, &tenant.photos_dir)),
        Err(err) => {
            let _ = fs::remove_file(&final_path);
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn list_photos(state: State<'_, AppState>) -> AppResult<Vec<PhotoDto>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        Ok(db::list_photos(&conn)?.into_iter().map(|row| photo_dto(row, &tenant.photos_dir)).collect())
    })
    .await
}

#[tauri::command]
pub async fn save_photo(state: State<'_, AppState>, request: Request<'_>) -> AppResult<PhotoDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        let owner_kind = header(&request, "x-owner-kind").unwrap_or_else(|| "answer".to_string());
        if owner_kind == "standalone" {
            let caption = photo::normalize_caption(decoded_header(&request, "x-caption"))?;
            let taken_on = photo::validate_taken_on(header(&request, "x-taken-on"))?;
            let bytes = photo_body(&request)?;
            return blocking(move || {
                let processed = photo::normalize_with_metadata(&bytes)?;
                let taken_on = taken_on.or(processed.taken_on);
                store_photo(&tenant, &processed.jpeg, |conn, file| db::insert_standalone_photo(conn, file, caption.as_deref(), taken_on.as_deref(), now_ms()))
            })
            .await;
        }
        let owner_key = header(&request, "x-owner-key")
            .or_else(|| header(&request, "x-question-id"))
            .ok_or_else(|| AppError::Validation(crate::t!("core.commands.photo.missing_owner")))?;
        validate_owner(&owner_kind, &owner_key)?;
        let bytes = photo_body(&request)?;
        blocking(move || {
            ensure_owner(&tenant, &owner_kind, &owner_key)?;
            let jpeg = photo::normalize(&bytes)?;
            store_photo(&tenant, &jpeg, |conn, file| db::insert_photo(conn, file, &owner_kind, &owner_key, photo::max_photos(&owner_kind), now_ms()))
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn update_photo_date(state: State<'_, AppState>, photo_id: String, taken_on: Option<String>) -> AppResult<PhotoDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_photo_id(&photo_id)?;
        let taken_on = photo::validate_taken_on(taken_on)?;
        blocking(move || {
            let conn = tenant.conn()?;
            let row = db::set_photo_taken_on(&conn, &photo_id, taken_on.as_deref(), now_ms())?;
            Ok(photo_dto(row, &tenant.photos_dir))
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn update_photo_caption(state: State<'_, AppState>, photo_id: String, caption: Option<String>) -> AppResult<PhotoDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_photo_id(&photo_id)?;
        let caption = photo::normalize_caption(caption)?;
        blocking(move || {
            let conn = tenant.conn()?;
            let row = db::set_photo_caption(&conn, &photo_id, caption.as_deref(), now_ms())?;
            Ok(photo_dto(row, &tenant.photos_dir))
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn delete_photo(state: State<'_, AppState>, photo_id: String) -> AppResult<()> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_photo_id(&photo_id)?;
        blocking(move || {
            let previous = {
                let conn = tenant.conn()?;
                db::delete_photo(&conn, &photo_id)?
            };
            remove_files_in(&tenant.photos_dir, previous);
            Ok(())
        })
        .await
    })
    .await
}
