use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::time::Instant;

use serde::Serialize;
use tauri::{ipc::Request, AppHandle, Emitter, State};

use super::common::{blocking, header, now_ms, path_string, raw_body, validate_id, Busy};
use super::voice::sample_path;
use crate::error::{AppError, AppResult};
use crate::face;
use crate::state::{AppState, Inner};
use crate::user_data::UserData;

const MAX_SOURCE_BYTES: usize = 40 * 1024 * 1024;
const MIN_SOURCE_EDGE: u32 = 256;
const MAX_SOURCE_EDGE: u32 = 1600;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceCloneDto {
    pub source_kind: String,
    pub generation_ms: i64,
    pub created_at: i64,
    pub package_path: String,
    pub preview_path: Option<String>,
}

fn face_package(tenant: &UserData) -> PathBuf {
    tenant.face_dir.join("avatar.zip")
}

fn face_preview(tenant: &UserData) -> PathBuf {
    tenant.face_dir.join("preview.png")
}

fn expressions_dir(tenant: &UserData) -> PathBuf {
    tenant.face_dir.join("expressions")
}

fn face_dto(row: face::CloneRow, tenant: &UserData) -> FaceCloneDto {
    let preview = face_preview(tenant);
    FaceCloneDto {
        source_kind: row.source_kind,
        generation_ms: row.generation_ms,
        created_at: row.created_at,
        package_path: path_string(&face_package(tenant)),
        preview_path: preview.is_file().then(|| path_string(&preview)),
    }
}

pub(super) fn ready_engine(app: &AppHandle, inner: &Inner) -> AppResult<PathBuf> {
    let engine_dir = face::engine_dir(app).ok_or_else(|| AppError::Model(crate::t!("core.commands.face.engine_missing")))?;
    if !face::status(app, &inner.models_dir, false).ready {
        return Err(AppError::Model(crate::t!("core.commands.face.install_first")));
    }
    Ok(engine_dir)
}

fn emit_progress(app: &AppHandle, job: &str, stage: &str, progress: f64) {
    let _ = app.emit(face::PROGRESS_EVENT, face::JobProgress { job: job.into(), stage: stage.into(), progress });
}

pub(super) fn expressions_track(app: &AppHandle, inner: &Inner, engine_dir: &Path, audio: &Path, output: &Path) -> AppResult<String> {
    if output.is_file() {
        return Ok(path_string(output));
    }
    let layout = face::layout(&inner.models_dir);
    face::sync_sources(engine_dir, &layout)?;
    let staging = output.with_extension("tmp.json");
    let request = serde_json::json!({"op": "expressions", "audio": audio.to_string_lossy(), "output": staging.to_string_lossy()});
    inner.face_engine.arm();
    if let Err(err) = inner
        .face_engine
        .run(&layout, engine_dir, &inner.models_dir.join("face-engine.log"), request, |stage, value| emit_progress(app, "expressions", stage, value))
        .and_then(|_| Ok(fs::rename(&staging, output)?))
    {
        let _ = fs::remove_file(&staging);
        return Err(err);
    }
    Ok(path_string(output))
}

#[tauri::command]
pub async fn face_status(app: AppHandle, state: State<'_, AppState>) -> AppResult<face::FaceStatus> {
    Ok({
    face::status(&app, &state.models_dir, state.face_installing.load(Ordering::SeqCst))
})
}

#[tauri::command]
pub async fn face_install(app: AppHandle, state: State<'_, AppState>) -> AppResult<face::FaceStatus> {
    let inner = state.clone_inner();
    let _busy = Busy::acquire(&inner.face_installing, super::common::already_downloading)?;
    inner.face_transfer.begin();
    let result = face::install(app.clone(), inner.models_dir.clone(), std::sync::Arc::clone(&inner.face_transfer)).await;
    super::speech::finish_transfer(result, &inner.face_transfer, || face::discard_partial(&inner.models_dir))?;
    Ok(face::status(&app, &inner.models_dir, false))
}

#[tauri::command]
pub async fn get_face_clone(state: State<'_, AppState>) -> AppResult<Option<FaceCloneDto>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let row = {
            let conn = tenant.conn()?;
            face::get_clone(&conn)?
        };
        Ok(row.filter(|_| face_package(&tenant).is_file()).map(|r| face_dto(r, &tenant)))
    })
    .await
}

#[tauri::command]
pub async fn create_face_clone(app: AppHandle, state: State<'_, AppState>, request: Request<'_>) -> AppResult<FaceCloneDto> {
    let tenant = state.active_data()?;
    let source_kind = match header(&request, "x-source").as_deref() {
        Some("camera") => "camera",
        Some("profile") => "profile",
        _ => "upload",
    };
    let body = if source_kind == "profile" { None } else { Some(raw_body(&request, || crate::t!("core.commands.photo.raw_body"))?) };
    if body.as_ref().is_some_and(|b| b.len() > MAX_SOURCE_BYTES) {
        return Err(AppError::Validation(crate::t!("core.commands.face.photo_too_large")));
    }
    let inner = state.clone_inner();
    let engine_dir = ready_engine(&app, &inner)?;
    blocking(move || {
        let bytes = match body {
            Some(bytes) => bytes,
            None => {
                let photo = crate::profile_photo::path(&tenant);
                if crate::profile_photo::get(&tenant)?.is_none() {
                    return Err(AppError::Validation(crate::t!("core.profile_photo.missing")));
                }
                fs::read(&photo)?
            }
        };
        let (decoded, _) = crate::photo::decode_oriented(&bytes).map_err(|_| AppError::Validation(crate::t!("core.commands.face.photo_unreadable")))?;
        if decoded.width() < MIN_SOURCE_EDGE || decoded.height() < MIN_SOURCE_EDGE {
            return Err(AppError::Validation(crate::t!("core.commands.face.photo_too_small", min = MIN_SOURCE_EDGE)));
        }
        let prepared = if decoded.width().max(decoded.height()) > MAX_SOURCE_EDGE {
            decoded.resize(MAX_SOURCE_EDGE, MAX_SOURCE_EDGE, image::imageops::FilterType::Lanczos3)
        } else {
            decoded
        };
        let source = tenant.face_dir.join("source.png");
        prepared.to_rgb8().save(&source).map_err(|e| AppError::Internal(e.to_string()))?;
        let layout = face::layout(&inner.models_dir);
        face::sync_sources(&engine_dir, &layout)?;
        let staging = tenant.face_dir.join("avatar.next.zip");
        let preview_next = tenant.face_dir.join("preview.next.png");
        let _ = fs::remove_file(&staging);
        let started = Instant::now();
        let request = serde_json::json!({
            "op": "create_avatar",
            "image": source.to_string_lossy(),
            "output": staging.to_string_lossy(),
            "preview": preview_next.to_string_lossy(),
            "name": "avatar",
        });
        inner.face_engine.arm();
        let result = inner
            .face_engine
            .run(&layout, &engine_dir, &inner.models_dir.join("face-engine.log"), request, |stage, value| emit_progress(&app, "avatar", stage, value));
        if let Err(err) = result {
            let _ = fs::remove_file(&staging);
            let _ = fs::remove_file(&preview_next);
            return Err(err);
        }
        fs::rename(&staging, face_package(&tenant))?;
        if preview_next.is_file() {
            fs::rename(&preview_next, face_preview(&tenant))?;
        }
        if let Ok(entries) = fs::read_dir(expressions_dir(&tenant)) {
            for entry in entries.flatten() {
                let _ = fs::remove_file(entry.path());
            }
        }
        let row = face::CloneRow { source_kind: source_kind.to_string(), generation_ms: started.elapsed().as_millis() as i64, created_at: now_ms() };
        {
            let conn = tenant.conn()?;
            face::set_clone(&conn, &row)?;
        }
        Ok(face_dto(row, &tenant))
    })
    .await
    .inspect(|_| state.search.brain_changed())
}

#[tauri::command]
pub async fn delete_face_clone(state: State<'_, AppState>) -> AppResult<()> {
    let tenant = state.active_data()?;
    blocking(move || {
        {
            let conn = tenant.conn()?;
            face::clear_clone(&conn)?;
        }
        let _ = fs::remove_dir_all(&tenant.face_dir);
        fs::create_dir_all(expressions_dir(&tenant))?;
        Ok(())
    })
    .await
    .inspect(|_| state.search.brain_changed())
}

#[tauri::command]
pub async fn face_expressions(app: AppHandle, state: State<'_, AppState>, sample_id: String) -> AppResult<String> {
    let tenant = state.active_data()?;
    validate_id(&sample_id, || crate::t!("core.commands.voice.invalid_sample_id"))?;
    let inner = state.clone_inner();
    let engine_dir = ready_engine(&app, &inner)?;
    blocking(move || {
        let output = expressions_dir(&tenant).join(format!("{sample_id}.json"));
        if output.is_file() {
            return Ok(path_string(&output));
        }
        let audio = {
            let row = {
                let conn = tenant.conn()?;
                crate::voice::get_sample(&conn, &sample_id)?
            };
            let row = row.ok_or_else(|| AppError::Validation(crate::t!("core.commands.face.sample_not_found")))?;
            sample_path(&tenant, &row.file_name)?
        };
        expressions_track(&app, &inner, &engine_dir, &audio, &output)
    })
    .await
}

#[tauri::command]
pub async fn cancel_face(state: State<'_, AppState>) -> AppResult<()> {
    state.face_engine.cancel();
    Ok(())
}
