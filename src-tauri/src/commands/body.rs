use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{ipc::Request, AppHandle, State};

use super::common::{blocking, header, now_ms, path_string, raw_body, Busy};
use crate::body::{self, photos, photos_dir, slot_photo, PHOTO_SLOTS};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

const MAX_PHOTO_BYTES: usize = 40 * 1024 * 1024;
const MIN_PHOTO_EDGE: u32 = 480;
const MAX_ENGINE_EDGE: u32 = 2048;
const MIN_HEIGHT_CM: f64 = 50.0;
const MAX_HEIGHT_CM: f64 = 260.0;
const MIN_WEIGHT_KG: f64 = 2.0;
const MAX_WEIGHT_KG: f64 = 400.0;

static CREATING: AtomicBool = AtomicBool::new(false);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BodyCloneDto {
    pub height_cm: f64,
    pub weight_kg: Option<f64>,
    pub coverage: f64,
    pub generation_ms: i64,
    pub created_at: i64,
    pub model_path: String,
    pub photos_changed: bool,
}

fn model_dir(tenant: &UserData) -> PathBuf {
    tenant.body_dir.join("model")
}

fn model_file(tenant: &UserData) -> PathBuf {
    model_dir(tenant).join("body.glb")
}

fn work_dir(tenant: &UserData) -> PathBuf {
    tenant.body_dir.join("work")
}

const PHOTOS_SIGNATURE: &str = "photos.json";

fn photo_signature(paths: &[Option<PathBuf>]) -> Vec<Option<String>> {
    paths.iter().map(|p| p.as_ref().and_then(|p| fs::read(p).ok()).map(|bytes| hex::encode(Sha256::digest(&bytes)))).collect()
}

pub fn view_changed(tenant: &UserData, slot: usize) -> bool {
    let Ok(saved) = fs::read(model_dir(tenant).join(PHOTOS_SIGNATURE)) else { return false };
    let Ok(saved) = serde_json::from_slice::<Vec<Option<String>>>(&saved) else { return false };
    let current = photos(tenant).into_iter().nth(slot).flatten();
    saved.get(slot).cloned().flatten() != photo_signature(&[current]).into_iter().next().flatten()
}

fn photos_changed(tenant: &UserData) -> bool {
    let Ok(saved) = fs::read(model_dir(tenant).join(PHOTOS_SIGNATURE)) else { return false };
    let Ok(saved) = serde_json::from_slice::<Vec<Option<String>>>(&saved) else { return false };
    saved != photo_signature(&photos(tenant))
}

fn clone_dto(row: body::CloneRow, tenant: &UserData) -> BodyCloneDto {
    let photos_changed = photos_changed(tenant);
    BodyCloneDto {
        height_cm: row.height_cm,
        weight_kg: row.weight_kg,
        coverage: row.coverage,
        generation_ms: row.generation_ms,
        created_at: row.created_at,
        model_path: path_string(&model_file(tenant)),
        photos_changed,
    }
}

fn check_slot(slot: usize) -> AppResult<()> {
    if slot < PHOTO_SLOTS {
        Ok(())
    } else {
        Err(AppError::Validation(crate::t!("core.commands.body.invalid_slot")))
    }
}

fn not_while_creating() -> AppResult<()> {
    if CREATING.load(Ordering::SeqCst) {
        Err(AppError::Validation(crate::t!("core.body.busy")))
    } else {
        Ok(())
    }
}

fn prepare_inputs(sources: &[Option<PathBuf>], work: &Path) -> AppResult<Vec<String>> {
    let mut inputs = Vec::with_capacity(PHOTO_SLOTS);
    for (slot, source) in sources.iter().flatten().enumerate() {
        let bytes = fs::read(source)?;
        let (decoded, _) = crate::photo::decode_oriented(&bytes).map_err(|_| AppError::Validation(crate::t!("core.body.bad_image", photo = slot + 1)))?;
        let prepared = if decoded.width().max(decoded.height()) > MAX_ENGINE_EDGE {
            decoded.resize(MAX_ENGINE_EDGE, MAX_ENGINE_EDGE, image::imageops::FilterType::Lanczos3)
        } else {
            decoded
        };
        let input = work.join(format!("{slot}.jpg"));
        let mut out = fs::File::create(&input)?;
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 95)
            .encode_image(&prepared.to_rgb8())
            .map_err(|e| AppError::Internal(e.to_string()))?;
        inputs.push(input.to_string_lossy().into_owned());
    }
    Ok(inputs)
}

#[crate::command]
pub async fn body_status<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<body::BodyStatus> {
    Ok({
    body::status(&app, &state.models_dir, state.body_installing.load(Ordering::SeqCst))
})
}

#[crate::command]
pub async fn body_install<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<body::BodyStatus> {
    let inner = state.clone_inner();
    let _busy = Busy::acquire(&inner.body_installing, super::common::already_downloading)?;
    inner.body_transfer.begin();
    let result = body::install(app.clone(), inner.models_dir.clone(), std::sync::Arc::clone(&inner.body_transfer)).await;
    super::speech::finish_transfer(result, &inner.body_transfer, || body::discard_partial(&inner.models_dir))?;
    Ok(body::status(&app, &inner.models_dir, false))
}

#[crate::command]
pub async fn body_photos(state: State<'_, AppState>) -> AppResult<Vec<Option<String>>> {
    let tenant = state.active_data()?;
    blocking(move || Ok(photos(&tenant).iter().map(|p| p.as_deref().map(path_string)).collect())).await
}

#[crate::command]
pub async fn save_body_photo(state: State<'_, AppState>, request: Request<'_>) -> AppResult<String> {
    let tenant = state.active_data()?;
    let slot: usize = header(&request, "x-slot").and_then(|v| v.parse().ok()).ok_or_else(|| AppError::Validation(crate::t!("core.commands.body.invalid_slot")))?;
    check_slot(slot)?;
    not_while_creating()?;
    let bytes = raw_body(&request, || crate::t!("core.commands.photo.raw_body"))?;
    if bytes.len() > MAX_PHOTO_BYTES {
        return Err(AppError::Validation(crate::t!("core.commands.body.photo_too_large")));
    }
    blocking(move || {
        let format = image::guess_format(&bytes).map_err(|_| AppError::Validation(crate::t!("core.commands.body.photo_unreadable")))?;
        let (decoded, _) = crate::photo::decode_oriented(&bytes).map_err(|_| AppError::Validation(crate::t!("core.commands.body.photo_unreadable")))?;
        if decoded.width().min(decoded.height()) < MIN_PHOTO_EDGE {
            return Err(AppError::Validation(crate::t!("core.commands.body.photo_too_small", min = MIN_PHOTO_EDGE)));
        }
        let extension = format.extensions_str().first().copied().unwrap_or("img");
        let dir = photos_dir(&tenant);
        fs::create_dir_all(&dir)?;
        let target = dir.join(format!("{slot}.{extension}"));
        let staging = dir.join(format!("{slot}.{extension}.tmp"));
        let previous = slot_photo(&tenant, slot).filter(|p| *p != target);
        fs::write(&staging, &bytes)?;
        if let Err(err) = fs::rename(&staging, &target) {
            let _ = fs::remove_file(&staging);
            return Err(err.into());
        }
        if let Some(previous) = previous {
            let _ = fs::remove_file(previous);
        }
        Ok(path_string(&target))
    })
    .await
}

#[crate::command]
pub async fn delete_body_photo(state: State<'_, AppState>, slot: usize) -> AppResult<()> {
    let tenant = state.active_data()?;
    check_slot(slot)?;
    not_while_creating()?;
    blocking(move || {
        if let Some(path) = slot_photo(&tenant, slot) {
            fs::remove_file(path)?;
        }
        Ok(())
    })
    .await
}

#[crate::command]
pub async fn get_body_clone(state: State<'_, AppState>) -> AppResult<Option<BodyCloneDto>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let row = {
            let conn = tenant.conn()?;
            body::get_clone(&conn)?
        };
        Ok(row.filter(|_| model_file(&tenant).is_file()).map(|r| clone_dto(r, &tenant)))
    })
    .await
}

#[crate::command]
pub async fn create_body_clone<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, height_cm: f64, weight_kg: Option<f64>) -> AppResult<BodyCloneDto> {
    if !(MIN_HEIGHT_CM..=MAX_HEIGHT_CM).contains(&height_cm) {
        return Err(AppError::Validation(crate::t!("core.commands.body.height_range", min = MIN_HEIGHT_CM, max = MAX_HEIGHT_CM)));
    }
    if weight_kg.is_some_and(|w| !(MIN_WEIGHT_KG..=MAX_WEIGHT_KG).contains(&w)) {
        return Err(AppError::Validation(crate::t!("core.commands.body.weight_range", min = MIN_WEIGHT_KG, max = MAX_WEIGHT_KG)));
    }
    let tenant = state.active_data()?;
    let inner = state.clone_inner();
    let engine_dir = body::engine_dir(&app).ok_or_else(|| AppError::Model(crate::t!("core.body.engine_missing")))?;
    if !body::status(&app, &inner.models_dir, false).ready {
        return Err(AppError::Model(crate::t!("core.commands.body.install_first")));
    }
    let _creating = Busy::acquire(&CREATING, || AppError::Validation(crate::t!("core.body.busy")))?;
    inner.body_engine.arm();
    blocking(move || {
        let sources = photos(&tenant);
        if let Some(missing) = sources.iter().position(Option::is_none) {
            return Err(AppError::Validation(crate::t!("core.commands.body.photo_missing", photo = missing + 1)));
        }
        let work = work_dir(&tenant);
        let _ = fs::remove_dir_all(&work);
        fs::create_dir_all(&work)?;
        let inputs = match prepare_inputs(&sources, &work) {
            Ok(inputs) => inputs,
            Err(err) => {
                let _ = fs::remove_dir_all(&work);
                return Err(err);
            }
        };
        let signature = serde_json::to_vec(&photo_signature(&sources)).map_err(|e| AppError::Internal(e.to_string()))?;
        let output = work.join("out");
        let layout = body::layout(&inner.models_dir);
        let started = Instant::now();
        let request = serde_json::json!({
            "op": "create_body",
            "photos": inputs,
            "height": height_cm / 100.0,
            "output": output.to_string_lossy(),
        });
        let reply = inner.body_engine.run(&layout, &engine_dir, &inner.models_dir.join("body-engine.log"), request, |stage, value| {
            crate::alerts::emit_all(&app, body::PROGRESS_EVENT, body::JobProgress { stage: stage.into(), progress: value });
        });
        let reply = match reply {
            Ok(reply) => reply,
            Err(err) => {
                let _ = fs::remove_dir_all(&work);
                return Err(err);
            }
        };
        let coverage = reply.get("coverage").and_then(serde_json::Value::as_f64).unwrap_or(0.0).clamp(0.0, 1.0);
        if let Err(err) = fs::write(output.join(PHOTOS_SIGNATURE), &signature) {
            let _ = fs::remove_dir_all(&work);
            return Err(err.into());
        }
        let target = model_dir(&tenant);
        let previous = tenant.body_dir.join("model.old");
        let _ = fs::remove_dir_all(&previous);
        if target.is_dir() {
            fs::rename(&target, &previous)?;
        }
        if let Err(err) = fs::rename(&output, &target) {
            let _ = fs::rename(&previous, &target);
            return Err(err.into());
        }
        let _ = fs::remove_dir_all(&previous);
        let _ = fs::remove_dir_all(&work);
        let row = body::CloneRow { height_cm, weight_kg, coverage, generation_ms: started.elapsed().as_millis() as i64, created_at: now_ms() };
        {
            let conn = tenant.conn()?;
            body::set_clone(&conn, &row)?;
        }
        Ok(clone_dto(row, &tenant))
    })
    .await
    .inspect(|_| state.search.brain_changed())
}

#[crate::command]
pub async fn delete_body_clone(state: State<'_, AppState>) -> AppResult<()> {
    let tenant = state.active_data()?;
    not_while_creating()?;
    blocking(move || {
        {
            let conn = tenant.conn()?;
            body::clear_clone(&conn)?;
        }
        let _ = fs::remove_dir_all(&tenant.body_dir);
        fs::create_dir_all(&tenant.body_dir)?;
        Ok(())
    })
    .await
    .inspect(|_| state.search.brain_changed())
}

#[crate::command]
pub async fn cancel_body(state: State<'_, AppState>) -> AppResult<()> {
    state.body_engine.cancel();
    Ok(())
}
