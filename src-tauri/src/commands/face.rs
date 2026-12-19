use std::fs;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::time::Instant;

use serde::Serialize;
use tauri::{ipc::Request, AppHandle, State};

use super::common::{blocking, header, now_ms, path_string, raw_body, Busy};
use crate::error::{AppError, AppResult};
use crate::face;
use crate::state::{AppState, Inner};
use crate::user_data::UserData;

const MAX_SOURCE_BYTES: usize = 40 * 1024 * 1024;
const MIN_SOURCE_EDGE: u32 = crate::profile_photo::MIN_EDGE;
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

fn ready_engine<R: tauri::Runtime>(app: &AppHandle<R>, inner: &Inner) -> AppResult<PathBuf> {
    let engine_dir = face::engine_dir(app).ok_or_else(|| AppError::Model(crate::t!("core.commands.face.engine_missing")))?;
    if !face::status(app, &inner.models_dir, false).ready {
        return Err(AppError::Model(crate::t!("core.commands.face.install_first")));
    }
    Ok(engine_dir)
}

fn emit_progress<R: tauri::Runtime>(app: &AppHandle<R>, job: &str, stage: &str, progress: f64) {
    crate::alerts::emit_all(app, face::PROGRESS_EVENT, face::JobProgress { job: job.into(), stage: stage.into(), progress });
}

#[crate::command]
pub async fn face_status<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<face::FaceStatus> {
    Ok({
    face::status(&app, &state.models_dir, state.face_installing.load(Ordering::SeqCst))
})
}

#[crate::command]
pub async fn face_install<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<face::FaceStatus> {
    let inner = state.clone_inner();
    let _busy = Busy::acquire(&inner.face_installing, super::common::already_downloading)?;
    inner.face_transfer.begin();
    let result = face::install(app.clone(), inner.models_dir.clone(), std::sync::Arc::clone(&inner.face_transfer), inner.talk_engine.clone()).await;
    super::speech::finish_transfer(result, &inner.face_transfer, || face::discard_partial(&inner.models_dir))?;
    Ok(face::status(&app, &inner.models_dir, false))
}

#[crate::command]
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

#[crate::command]
pub async fn create_face_clone<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, request: Request<'_>) -> AppResult<FaceCloneDto> {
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
        let _ = fs::remove_dir_all(tenant.face_dir.join("expressions"));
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

#[crate::command]
pub async fn delete_face_clone(state: State<'_, AppState>) -> AppResult<()> {
    let tenant = state.active_data()?;
    blocking(move || {
        {
            let conn = tenant.conn()?;
            face::clear_clone(&conn)?;
        }
        let _ = fs::remove_dir_all(&tenant.face_dir);
        fs::create_dir_all(&tenant.face_dir)?;
        Ok(())
    })
    .await
    .inspect(|_| state.search.brain_changed())
}

#[crate::command]
pub async fn cancel_face(state: State<'_, AppState>) -> AppResult<()> {
    state.face_engine.cancel();
    Ok(())
}

#[crate::command]
pub async fn talk_status<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<crate::talk::TalkStatus> {
    let inner = state.clone_inner();
    blocking(move || {
        let status = crate::talk::status(&app, &inner.models_dir);
        if status.ready && status.ms_per_frame.is_none() {
            crate::talk::benchmark(&app, &inner.talk_engine, &inner.models_dir)?;
            return Ok(crate::talk::status(&app, &inner.models_dir));
        }
        Ok(status)
    })
    .await
}

#[derive(Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TalkSampleDto {
    pub path: String,
    pub duration_ms: i64,
    pub generation_ms: i64,
}

fn sample_files(tenant: &UserData, stamp: &str) -> (PathBuf, PathBuf) {
    let dir = crate::profile_photo::talk_dir(tenant);
    (dir.join(format!("sample-{stamp}.mp4")), dir.join(format!("sample-{stamp}.json")))
}

fn cached_sample(tenant: &UserData) -> AppResult<Option<TalkSampleDto>> {
    let Some((_, stamp)) = crate::profile_photo::talk_face_full(tenant)? else { return Ok(None) };
    let (video, meta) = sample_files(tenant, &stamp);
    if !video.is_file() {
        return Ok(None);
    }
    let Ok(stored) = fs::read(&meta).map_err(drop).and_then(|bytes| serde_json::from_slice::<TalkSampleDto>(&bytes).map_err(drop)) else { return Ok(None) };
    Ok(Some(TalkSampleDto { path: path_string(&video), ..stored }))
}

#[crate::command]
pub async fn talk_sample_cached(state: State<'_, AppState>) -> AppResult<Option<TalkSampleDto>> {
    let tenant = state.active_data()?;
    blocking(move || cached_sample(&tenant)).await
}

#[crate::command]
pub async fn talk_sample<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<TalkSampleDto> {
    let tenant = state.active_data()?;
    let inner = state.clone_inner();
    blocking(move || {
        let _job = inner.talk_job.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(found) = cached_sample(&tenant)? {
            return Ok(found);
        }
        let (photo, stamp) = crate::profile_photo::talk_face_full(&tenant)?.ok_or_else(|| AppError::Validation(crate::t!("core.profile_photo.missing")))?;
        let (video, meta) = sample_files(&tenant, &stamp);
        let staging = video.with_extension("part.mp4");
        let _ = fs::remove_file(&staging);
        let started = Instant::now();
        let spoken = crate::talk::speak_sample(&app, &inner.talk_engine, &inner.models_dir, &photo, &staging).inspect_err(|_| {
            let _ = fs::remove_file(&staging);
        })?;
        fs::rename(&staging, &video)?;
        let sample = TalkSampleDto { path: path_string(&video), duration_ms: spoken.duration_ms, generation_ms: started.elapsed().as_millis() as i64 };
        fs::write(&meta, serde_json::to_vec(&sample).map_err(|e| AppError::Internal(e.to_string()))?)?;
        Ok(sample)
    })
    .await
}
