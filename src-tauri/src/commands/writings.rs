use tauri::{ipc::Request, State};

use super::common::{blocking, decoded_header, new_id, now_ms, poking, raw_body, remove_files_in, validate_id};
use crate::db;
use crate::error::{AppError, AppResult};
use crate::extract;
use crate::state::AppState;
use crate::writing::{self, WritingDto, WritingInput};

fn validate_writing_id(id: &str) -> AppResult<()> {
    validate_id(id, || crate::t!("core.commands.writing.invalid_id"))
}

#[tauri::command]
pub async fn list_writings(state: State<'_, AppState>) -> AppResult<Vec<WritingDto>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        Ok(writing::list(&conn)?.into_iter().map(WritingDto::from).collect())
    })
    .await
}

#[tauri::command]
pub async fn create_writing(state: State<'_, AppState>, input: WritingInput) -> AppResult<WritingDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        let birth = state.active_birth_date()?;
        let data = writing::clean(input, birth.as_deref())?;
        blocking(move || {
            let conn = tenant.conn()?;
            Ok(WritingDto::from(writing::insert(&conn, &new_id(), &data, now_ms())?))
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn update_writing(state: State<'_, AppState>, id: String, input: WritingInput) -> AppResult<WritingDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_writing_id(&id)?;
        let birth = state.active_birth_date()?;
        let data = writing::clean(input, birth.as_deref())?;
        blocking(move || {
            let conn = tenant.conn()?;
            Ok(WritingDto::from(writing::update(&conn, &id, &data, now_ms())?))
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn delete_writing(state: State<'_, AppState>, id: String) -> AppResult<()> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_writing_id(&id)?;
        blocking(move || {
            let (photos, media) = {
                let conn = tenant.conn()?;
                db::atomically(&conn, || {
                    let photos = db::delete_photos_for_owner(&conn, "writing", &id)?;
                    let media = db::delete_media_for_owner(&conn, "writing", &id)?;
                    writing::delete(&conn, &id)?;
                    Ok((photos, media))
                })?
            };
            remove_files_in(&tenant.photos_dir, photos);
            crate::media::remove_files(&tenant, media);
            Ok(())
        })
        .await
    })
    .await
}

#[tauri::command]
pub async fn import_formats() -> Vec<extract::FormatGroup> {
    extract::supported_formats()
}

#[tauri::command]
pub async fn extract_file(request: Request<'_>) -> AppResult<extract::Extracted> {
    let file_name = decoded_header(&request, "x-file-name").ok_or_else(|| AppError::Validation(crate::t!("core.commands.file.missing_name")))?;
    let bytes = raw_body(&request, || crate::t!("core.commands.file.raw_body"))?;
    if bytes.len() > extract::MAX_IMPORT_BYTES {
        return Err(AppError::Validation(crate::t!("core.commands.file.too_large")));
    }
    blocking(move || extract::extract(&file_name, &bytes)).await
}
