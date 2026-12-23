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

fn emit_progress<R: tauri::Runtime>(app: &AppHandle<R>, profile: &str, job: &str, stage: &str, progress: f64) {
    crate::alerts::emit_for(app, profile, face::PROGRESS_EVENT, face::JobProgress { job: job.into(), stage: stage.into(), progress });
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
            .run(&layout, &engine_dir, &inner.models_dir.join("face-engine.log"), request, |stage, value| emit_progress(&app, &tenant.profile_id, "avatar", stage, value));
        if let Err(err) = result {
            let _ = fs::remove_file(&staging);
            let _ = fs::remove_file(&preview_next);
            return Err(err);
        }
        if !staging.is_file() {
            let _ = fs::remove_file(&preview_next);
            return Err(AppError::Model(crate::t!("core.face.engine_error", detail = crate::t!("core.face.unknown_error"))));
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;
    use crate::media_harness::{engine_files, fake_uv, place, place_assets, png, ready_runtime, seams_for, uv_calls, Desk, FileServer, Served, TempDir};
    use serde_json::{json, Value};

    const FACE_WORKER: &str = r#"import json, os, struct, sys
print(json.dumps({'event': 'ready'}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    if r.get('op') == 'shutdown':
        break
    rid = r['id']
    width = struct.unpack('>I', open(r['image'], 'rb').read()[16:20])[0]
    if width == 600:
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'no_face'}), flush=True)
        continue
    print(json.dumps({'event': 'progress', 'id': rid, 'stage': 'fit', 'progress': 0.4}), flush=True)
    if width != 700:
        open(r['output'], 'wb').write(b'PK')
        open(r['preview'], 'wb').write(b'png')
    print(json.dumps({'event': 'done', 'id': rid}), flush=True)
"#;

    const TALK_WORKER: &str = r#"import json, sys
print(json.dumps({'event': 'ready'}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    if r.get('op') == 'shutdown':
        break
    rid = r['id']
    if r['op'] == 'benchmark':
        print(json.dumps({'event': 'done', 'id': rid, 'ms_per_frame': 80.0, 'backend': 'coreml'}), flush=True)
    elif r['op'] == 'speak':
        open(r['output'], 'wb').write(b'mp4')
        print(json.dumps({'event': 'done', 'id': rid, 'frames': 50, 'emotion': 'happy'}), flush=True)
    else:
        print(json.dumps({'event': 'done', 'id': rid}), flush=True)
"#;

    struct Rig {
        desk: Desk,
        resources: TempDir,
        _seams: crate::seams::test::Installed,
    }

    fn rig(tag: &str, tools: Option<&Path>, server: Option<&FileServer>) -> Rig {
        let desk = Desk::open(tag);
        let resources = TempDir::new("face-res");
        let seams = seams_for(resources.path(), tools, server);
        engine_files(resources.path(), "face-engine", FACE_WORKER, &["lam/lam/__init__.py", "lam/configs/a.yaml"]);
        let talk = engine_files(resources.path(), "talk-engine", TALK_WORKER, &["ampixa_talkinghead/avatar.py", "sample/speech.wav"]);
        place_assets(&crate::talk::test_assets(&desk.models()));
        let _ = talk;
        Rig { desk, resources, _seams: seams }
    }

    fn finish_runtimes(r: &Rig) {
        let models = r.desk.models();
        ready_runtime(&face::layout(&models), ".runtime.done", &r.resources.join("face-engine/requirements.txt"));
        ready_runtime(&crate::talk::layout(&models), ".runtime.done", &r.resources.join("talk-engine/requirements.txt"));
    }

    fn upload(desk: &Desk, bytes: Vec<u8>, source: &str) -> Result<Value, String> {
        desk.upload("create_face_clone", bytes, &[("x-source", source)])
    }

    mod integration {
        use super::*;

        #[test]
        fn a_face_is_made_from_a_photo_and_engine_refusals_leave_nothing_behind() {
            let r = rig("face-create", None, None);
            let desk = &r.desk;
            assert_eq!(upload(desk, png(800, 800), "upload").unwrap_err(), crate::t!("core.commands.face.install_first"));
            face::place_for_tests(&desk.models(), None);
            finish_runtimes(&r);
            let status: Value = desk.call("face_status", json!({})).unwrap();
            assert_eq!(status["ready"], true, "{status}");
            assert_eq!(upload(desk, b"nope".to_vec(), "upload").unwrap_err(), crate::t!("core.commands.face.photo_unreadable"));
            assert_eq!(upload(desk, png(200, 800), "camera").unwrap_err(), crate::t!("core.commands.face.photo_too_small", min = MIN_SOURCE_EDGE));
            assert_eq!(upload(desk, vec![0u8; MAX_SOURCE_BYTES + 1], "upload").unwrap_err(), crate::t!("core.commands.face.photo_too_large"));
            assert_eq!(upload(desk, Vec::new(), "profile").unwrap_err(), crate::t!("core.profile_photo.missing"));
            assert_eq!(upload(desk, png(600, 600), "upload").unwrap_err(), crate::t!("core.face.no_face"));
            assert_eq!(upload(desk, png(700, 700), "upload").unwrap_err(), crate::t!("core.face.engine_error", detail = crate::t!("core.face.unknown_error")), "a reply without an avatar is a failure");
            let tenant = desk.data();
            assert!(!tenant.face_dir.join("avatar.next.zip").exists() && !face_package(&tenant).exists());
            let made = upload(desk, png(2000, 1800), "camera").unwrap();
            assert_eq!(made["sourceKind"], "camera");
            assert!(Path::new(made["packagePath"].as_str().unwrap()).is_file() && made["previewPath"].is_string());
            let (w, h) = image::image_dimensions(tenant.face_dir.join("source.png")).unwrap();
            assert_eq!(w.max(h), MAX_SOURCE_EDGE, "large photos are scaled down before the engine sees them");
            assert!(face::layout(&desk.models()).root.join("lam/configs/a.yaml").is_file(), "engine sources are synced into the model folder");
            let fetched: Option<Value> = desk.call("get_face_clone", json!({})).unwrap();
            assert_eq!(fetched.unwrap()["sourceKind"], "camera");
            desk.call::<()>("cancel_face", json!({})).unwrap();
            desk.call::<()>("delete_face_clone", json!({})).unwrap();
            assert!(desk.call::<Option<Value>>("get_face_clone", json!({})).unwrap().is_none());
            assert!(tenant.face_dir.is_dir());
        }

        #[test]
        fn the_talking_sample_is_benchmarked_made_once_and_cached_per_photo() {
            let r = rig("face-talk", None, None);
            let desk = &r.desk;
            let status: Value = desk.call("talk_status", json!({})).unwrap();
            assert_eq!(status["ready"], false);
            finish_runtimes(&r);
            let status: Value = desk.call("talk_status", json!({})).unwrap();
            assert_eq!((status["ready"].as_bool(), status["msPerFrame"].as_f64(), status["recommended"].as_bool()), (Some(true), Some(80.0), Some(true)), "{status}");
            assert!(desk.call::<Option<Value>>("talk_sample_cached", json!({})).unwrap().is_none());
            assert_eq!(desk.call::<Value>("talk_sample", json!({})).unwrap_err(), crate::t!("core.profile_photo.missing"));
            let crop = r#"{"x":0,"y":0,"width":1,"height":1}"#;
            let _: Value = desk.upload("save_profile_photo", png(900, 700), &[("x-crop", crop)]).unwrap();
            let sample: Value = desk.call("talk_sample", json!({})).unwrap();
            assert_eq!(sample["durationMs"].as_i64(), Some(50 * 40));
            assert!(Path::new(sample["path"].as_str().unwrap()).is_file());
            let cached: Option<Value> = desk.call("talk_sample_cached", json!({})).unwrap();
            assert_eq!(cached.unwrap()["path"], sample["path"]);
            let again: Value = desk.call("talk_sample", json!({})).unwrap();
            assert_eq!(again["generationMs"], sample["generationMs"], "the cached sample is reused");
            let _: Value = desk.upload("save_profile_photo", png(900, 800), &[("x-crop", crop)]).unwrap();
            assert!(desk.call::<Option<Value>>("talk_sample_cached", json!({})).unwrap().is_none(), "a new photo needs a new sample");
            desk.state().talk_engine.shutdown();
        }

        #[test]
        fn installing_the_face_also_installs_talking_and_rejects_a_tampered_file() {
            let tools = TempDir::new("face-uv");
            let server = FileServer::start();
            let r = rig("face-install", Some(tools.path()), Some(&server));
            let desk = &r.desk;
            fake_uv(tools.path(), false);
            let config = face::place_for_tests(&desk.models(), Some("lam-config.json")).unwrap();
            server.put(&config.url, Served::file(vec![b'{'; config.bytes as usize]));
            assert_eq!(desk.call::<Value>("face_install", json!({})).unwrap_err(), crate::t!("core.face.download_unverified"));
            assert!(!config.path.exists());
            place(&config.path, config.bytes);
            face::finish_placed_for_tests(&desk.models(), "lam-config.json");
            let status: Value = desk.call("face_install", json!({})).unwrap();
            assert_eq!(status["ready"], true, "{status}");
            let calls = uv_calls(tools.path());
            assert!(calls.iter().any(|c| c.starts_with("venv --python 3.10")) && calls.iter().any(|c| c.starts_with("venv --python 3.11")), "{calls:?}");
            let talk: Value = desk.call("talk_status", json!({})).unwrap();
            assert_eq!(talk["msPerFrame"].as_f64(), Some(80.0), "the install measured how fast the face can talk");
            desk.state().face_installing.store(true, Ordering::SeqCst);
            assert_eq!(desk.call::<Value>("face_install", json!({})).unwrap_err(), crate::t!("core.commands.model.already_downloading"));
            desk.state().talk_engine.shutdown();
        }
    }
}
