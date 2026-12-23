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

fn prepare_input(slot: usize, source: &Path, work: &Path) -> AppResult<String> {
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
    Ok(input.to_string_lossy().into_owned())
}

fn prepare_inputs(sources: &[Option<PathBuf>], work: &Path) -> AppResult<Vec<String>> {
    let present: Vec<&PathBuf> = sources.iter().flatten().collect();
    std::thread::scope(|scope| {
        let jobs: Vec<_> = present.iter().enumerate().map(|(slot, source)| scope.spawn(move || prepare_input(slot, source, work))).collect();
        jobs.into_iter().map(|job| job.join().unwrap_or_else(|_| Err(AppError::Internal(crate::t!("core.body.unknown_error"))))).collect()
    })
}

#[crate::command]
pub async fn body_status<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<body::BodyStatus> {
    Ok(body::status(&app, &state.models_dir, state.body_installing.load(Ordering::SeqCst)))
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
            crate::alerts::emit_for(&app, &tenant.profile_id, body::PROGRESS_EVENT, body::JobProgress { stage: stage.into(), progress: value });
        });
        let reply = match reply {
            Ok(reply) => reply,
            Err(err) => {
                let _ = fs::remove_dir_all(&work);
                return Err(err);
            }
        };
        if !output.join("body.glb").is_file() {
            let _ = fs::remove_dir_all(&work);
            return Err(AppError::Model(crate::t!("core.body.engine_error", detail = crate::t!("core.body.unknown_error"))));
        }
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media_harness::{engine_files, fake_uv, install_rejects_tampering_then_succeeds, jpeg, place_assets, png, ready_runtime, seams_for, uv_calls, Desk, FileServer, TempDir};
    use serde_json::{json, Value};

    const BODY_WORKER: &str = r#"import json, os, sys
print(json.dumps({'event': 'ready'}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    if r.get('op') == 'shutdown':
        break
    rid = r['id']
    if r['height'] > 2.5:
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'no_person', 'frame': 2}), flush=True)
        continue
    print(json.dumps({'event': 'progress', 'id': rid, 'stage': 'fit', 'progress': 0.5}), flush=True)
    if r['height'] > 2.4:
        print(json.dumps({'event': 'done', 'id': rid}), flush=True)
        continue
    assert len(r['photos']) == 8 and all(open(p, 'rb').read(2) == b'\xff\xd8' for p in r['photos'])
    os.makedirs(r['output'], exist_ok=True)
    open(os.path.join(r['output'], 'body.glb'), 'wb').write(b'glb')
    print(json.dumps({'event': 'done', 'id': rid, 'coverage': 1.7}), flush=True)
"#;

    fn photo(desk: &Desk, slot: &str, bytes: Vec<u8>) -> Result<String, String> {
        desk.upload("save_body_photo", bytes, &[("x-slot", slot)])
    }

    fn ready(desk: &Desk, resources: &Path) {
        let engine = engine_files(resources, "body-engine", BODY_WORKER, &[]);
        place_assets(&body::test_assets(&desk.models()));
        ready_runtime(&body::layout(&desk.models()), ".runtime.done", &engine.join("requirements.txt"));
    }

    fn create(desk: &Desk, height: f64, weight: Option<f64>) -> Result<Value, String> {
        desk.call("create_body_clone", json!({ "heightCm": height, "weightKg": weight }))
    }

    mod integration {
        use super::*;

        #[test]
        fn photos_are_validated_kept_one_per_view_and_removed_on_request() {
            let desk = Desk::open("body-photos");
            assert_eq!(photo(&desk, "8", png(600, 800)).unwrap_err(), crate::t!("core.commands.body.invalid_slot"));
            assert_eq!(photo(&desk, "front", png(600, 800)).unwrap_err(), crate::t!("core.commands.body.invalid_slot"));
            assert_eq!(photo(&desk, "0", b"not an image".to_vec()).unwrap_err(), crate::t!("core.commands.body.photo_unreadable"));
            assert_eq!(photo(&desk, "0", png(400, 800)).unwrap_err(), crate::t!("core.commands.body.photo_too_small", min = MIN_PHOTO_EDGE));
            let first = photo(&desk, "0", png(600, 800)).unwrap();
            assert!(first.ends_with("0.png"));
            let second = photo(&desk, "0", jpeg(600, 800)).unwrap();
            assert!(second.ends_with("0.jpg") && !Path::new(&first).exists(), "a new photo replaces the old one");
            let listed: Vec<Option<String>> = desk.call("body_photos", json!({})).unwrap();
            assert_eq!(listed.len(), PHOTO_SLOTS);
            assert_eq!(listed[0].as_deref(), Some(second.as_str()));
            assert!(listed[1..].iter().all(Option::is_none));
            assert_eq!(desk.call::<()>("delete_body_photo", json!({ "slot": 9 })).unwrap_err(), crate::t!("core.commands.body.invalid_slot"));
            desk.call::<()>("delete_body_photo", json!({ "slot": 0 })).unwrap();
            desk.call::<()>("delete_body_photo", json!({ "slot": 0 })).unwrap();
            assert!(!Path::new(&second).exists());
        }

        #[test]
        fn a_body_is_built_from_all_eight_views_and_notices_when_a_photo_changes() {
            let desk = Desk::open("body-create");
            let resources = TempDir::new("body-res");
            let _seams = seams_for(resources.path(), None, None);
            assert_eq!(create(&desk, 30.0, None).unwrap_err(), crate::t!("core.commands.body.height_range", min = MIN_HEIGHT_CM, max = MAX_HEIGHT_CM));
            assert_eq!(create(&desk, 170.0, Some(1.0)).unwrap_err(), crate::t!("core.commands.body.weight_range", min = MIN_WEIGHT_KG, max = MAX_WEIGHT_KG));
            assert_eq!(create(&desk, 170.0, None).unwrap_err(), crate::t!("core.body.engine_missing"));
            engine_files(resources.path(), "body-engine", BODY_WORKER, &[]);
            assert_eq!(create(&desk, 170.0, None).unwrap_err(), crate::t!("core.commands.body.install_first"));
            ready(&desk, resources.path());
            let status: Value = desk.call("body_status", json!({})).unwrap();
            assert_eq!(status["ready"], true, "{status}");
            for slot in 0..PHOTO_SLOTS - 1 {
                photo(&desk, &slot.to_string(), png(480, 480)).unwrap();
            }
            assert_eq!(create(&desk, 170.0, None).unwrap_err(), crate::t!("core.commands.body.photo_missing", photo = PHOTO_SLOTS));
            photo(&desk, "7", png(2060, 480)).unwrap();
            let made = create(&desk, 172.0, Some(68.5)).unwrap();
            assert_eq!((made["heightCm"].as_f64(), made["weightKg"].as_f64(), made["coverage"].as_f64()), (Some(172.0), Some(68.5), Some(1.0)));
            assert_eq!(made["photosChanged"], false);
            assert!(Path::new(made["modelPath"].as_str().unwrap()).is_file());
            assert!(!work_dir(&desk.data()).exists(), "the work folder is cleaned up");
            let tenant = desk.data();
            assert!(!view_changed(&tenant, 3));
            photo(&desk, "3", jpeg(480, 480)).unwrap();
            assert!(view_changed(&tenant, 3) && !view_changed(&tenant, 2));
            let fetched: Option<Value> = desk.call("get_body_clone", json!({})).unwrap();
            assert_eq!(fetched.unwrap()["photosChanged"], true);
            let again = create(&desk, 180.0, None).unwrap();
            assert_eq!(again["photosChanged"], false, "rebuilding replaces the model and its photo record");
            desk.call::<()>("delete_body_clone", json!({})).unwrap();
            assert!(desk.call::<Option<Value>>("get_body_clone", json!({})).unwrap().is_none());
            assert!(desk.data().body_dir.is_dir());
        }

        #[test]
        fn engine_failures_keep_the_previous_body_and_name_the_photo() {
            let desk = Desk::open("body-fail");
            let resources = TempDir::new("body-res");
            let _seams = seams_for(resources.path(), None, None);
            ready(&desk, resources.path());
            for slot in 0..PHOTO_SLOTS {
                photo(&desk, &slot.to_string(), png(480, 480)).unwrap();
            }
            let made = create(&desk, 170.0, None).unwrap();
            assert_eq!(create(&desk, 255.0, None).unwrap_err(), crate::t!("core.body.no_person", photo = 3));
            assert_eq!(create(&desk, 245.0, None).unwrap_err(), crate::t!("core.body.engine_error", detail = crate::t!("core.body.unknown_error")), "a reply without a model is a failure, not a missing-file error");
            assert!(Path::new(made["modelPath"].as_str().unwrap()).is_file(), "a failed rebuild keeps the body that was there");
            let kept: Option<Value> = desk.call("get_body_clone", json!({})).unwrap();
            assert_eq!(kept.unwrap()["heightCm"].as_f64(), Some(170.0));
            CREATING.store(true, Ordering::SeqCst);
            assert_eq!(photo(&desk, "1", png(480, 480)).unwrap_err(), crate::t!("core.body.busy"));
            assert_eq!(desk.call::<()>("delete_body_clone", json!({})).unwrap_err(), crate::t!("core.body.busy"));
            assert_eq!(create(&desk, 170.0, None).unwrap_err(), crate::t!("core.body.busy"));
            CREATING.store(false, Ordering::SeqCst);
            desk.call::<()>("cancel_body", json!({})).unwrap();
            desk.state().body_engine.shutdown();
        }

        #[test]
        fn installing_rejects_a_tampered_model_and_builds_the_runtime() {
            let desk = Desk::open("body-install");
            let resources = TempDir::new("body-res");
            let tools = TempDir::new("body-uv");
            let server = FileServer::start();
            let _seams = seams_for(resources.path(), Some(tools.path()), Some(&server));
            engine_files(resources.path(), "body-engine", BODY_WORKER, &[]);
            fake_uv(tools.path(), false);
            let status = install_rejects_tampering_then_succeeds(&desk, &server, "body_install", &body::test_assets(&desk.models()), &crate::t!("core.body.download_unverified"));
            assert_eq!(status["ready"], true, "{status}");
            assert!(uv_calls(tools.path())[0].starts_with("venv --python 3.11"));
            let l = body::layout(&desk.models());
            assert!(!l.downloads.exists());
            fs::remove_file(l.base.join(".runtime.done")).unwrap();
            fake_uv(tools.path(), true);
            let failed = desk.call::<Value>("body_install", json!({})).unwrap_err();
            assert!(failed.contains("no matching distribution"), "{failed}");
            let status: Value = desk.call("body_status", json!({})).unwrap();
            assert_eq!((status["ready"].as_bool(), status["runtimeReady"].as_bool(), status["modelsReady"].as_bool()), (Some(false), Some(false), Some(true)));
        }
    }
}
