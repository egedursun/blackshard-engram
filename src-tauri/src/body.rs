use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Runtime};

use crate::error::{AppError, AppResult};
pub use crate::pyengine::Layout;
use crate::pyengine::{run_uv, Spec, Texts};

pub const INSTALL_EVENT: &str = "body://install-progress";
pub const PROGRESS_EVENT: &str = "body://progress";
pub const PHOTO_SLOTS: usize = 8;
const RUNTIME_BYTES: u64 = 2 * 1024 * 1024 * 1024;

pub static SPEC: Spec = Spec {
    root_env: "BS_BODY_ROOT",
    threads_env: "BS_BODY_THREADS",
    ready_timeout: Duration::from_secs(300),
    job_timeout: Duration::from_secs(3600),
    idle_shutdown: crate::pyengine::AFTER_JOB,
    private_torch_home: true,
    threads: crate::pyengine::worker_threads,
    low_priority: false,
    texts: Texts {
        app_dir_missing: "core.body.app_dir_missing",
        installer_missing: "core.body.installer_missing",
        installer_start_failed: "core.body.installer_start_failed",
        components_failed: "core.body.components_failed",
        cancelled: "core.body.cancelled",
        stopped: "core.body.stopped",
        start_failed: "core.body.start_failed",
        start_failed_detail: "core.body.start_failed_detail",
        stdin_failed: "core.body.stdin_failed",
        stdout_failed: "core.body.stdout_failed",
        busy: "core.body.busy",
        request_failed: "core.body.request_failed",
    },
    error: engine_error,
};

pub type Engine = crate::pyengine::Engine;

pub fn engine() -> Engine {
    Engine::new(&SPEC)
}

struct Asset {
    url: &'static str,
    name: &'static str,
    path: &'static str,
    bytes: u64,
    sha256: &'static str,
}

macro_rules! mirror {
    ($path:literal) => {
        concat!("https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/", $path)
    };
}

const ASSETS: &[Asset] = &[
    Asset {
        url: mirror!("sam-3d-body/model.ckpt"),
        name: "sam-3d-body",
        path: "sam-3d-body/model.ckpt",
        bytes: 2_109_129_346,
        sha256: "b5a2f9d305dd02626b967aa2e86021fba07065df66ce7a7e00ffb9664f150abf",
    },
    Asset {
        url: mirror!("sam-3d-body/assets/mhr_model.pt"),
        name: "mhr",
        path: "sam-3d-body/assets/mhr_model.pt",
        bytes: 696_110_248,
        sha256: "352e271a6c42729c68554ceaea0c955e866970160c31e35506d782dc0f7377bc",
    },
    Asset {
        url: mirror!("lama/lama_fp32.onnx"),
        name: "lama",
        path: "lama/lama_fp32.onnx",
        bytes: 208_044_816,
        sha256: "1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6",
    },
    Asset {
        url: mirror!("sam-3d-body/model_config.yaml"),
        name: "sam-3d-body-config",
        path: "sam-3d-body/model_config.yaml",
        bytes: 1_488,
        sha256: "1012fc3f39cb5e90e3f8fbadf7bded31604bfafdce0321d17a7c1a2d3f08b88d",
    },
    Asset {
        url: mirror!("sam-3d-body/LICENSE"),
        name: "sam-license",
        path: "sam-3d-body/LICENSE",
        bytes: 8_204,
        sha256: "b3a5a0e2d973ab80e6610ccf1cffc40756050d0ace3cd4fec879b3ec290b2e9b",
    },
    Asset {
        url: mirror!("sam-3d-body/assets/LICENSE-MHR"),
        name: "mhr-license",
        path: "sam-3d-body/assets/LICENSE-MHR",
        bytes: 11_358,
        sha256: "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
    },
    Asset {
        url: mirror!("lama/LICENSE"),
        name: "lama-license",
        path: "lama/LICENSE",
        bytes: 11_348,
        sha256: "4ceeeac5a802e86c413c22b16cce8e9a22027b0250c97e6f8ac97c14cf0542c0",
    },
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BodyStatus {
    pub supported: bool,
    pub ready: bool,
    pub models_ready: bool,
    pub runtime_ready: bool,
    pub installing: bool,
    pub engine_available: bool,
    pub downloaded_bytes: u64,
    pub expected_bytes: u64,
    pub required_bytes: u64,
    pub free_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgress {
    pub stage: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobProgress {
    pub stage: String,
    pub progress: f64,
}

pub fn layout(models_dir: &Path) -> Layout {
    Layout::new(models_dir, "body")
}

fn model_path(l: &Layout, asset: &Asset) -> PathBuf {
    l.root.join("models").join(asset.path)
}

fn asset_done(l: &Layout, asset: &Asset) -> bool {
    fs::metadata(model_path(l, asset)).map(|m| m.is_file() && m.len() == asset.bytes).unwrap_or(false)
}

fn expected_bytes() -> u64 {
    ASSETS.iter().map(|a| a.bytes).sum()
}

pub fn engine_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let dir = crate::seams::resource_dir(app)?.join("body-engine");
    dir.join("engine").join("worker.py").is_file().then_some(dir)
}

fn requirements_hash(engine: &Path) -> String {
    let text = fs::read(engine.join("requirements.txt")).unwrap_or_default();
    hex::encode(Sha256::digest(&text))
}

fn runtime_marker(l: &Layout) -> PathBuf {
    l.base.join(".runtime.done")
}

fn runtime_ready(l: &Layout, engine: Option<&Path>) -> bool {
    let Some(engine) = engine else { return false };
    l.python().is_file() && fs::read_to_string(runtime_marker(l)).map(|v| v.trim() == requirements_hash(engine)).unwrap_or(false)
}

fn downloaded_bytes(l: &Layout) -> u64 {
    ASSETS
        .iter()
        .map(|a| if asset_done(l, a) { a.bytes } else { crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes) })
        .sum()
}

fn required_bytes(l: &Layout, runtime_ready: bool) -> u64 {
    let pending: u64 = ASSETS.iter().filter(|a| !asset_done(l, a)).map(|a| a.bytes - crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes)).sum();
    pending + if runtime_ready { 0 } else { RUNTIME_BYTES }
}

pub fn discard_partial(models_dir: &Path) {
    let _ = fs::remove_dir_all(layout(models_dir).downloads);
}

pub fn supported() -> bool {
    !cfg!(all(target_os = "macos", target_arch = "x86_64"))
}

pub fn status<R: Runtime>(app: &AppHandle<R>, models_dir: &Path, installing: bool) -> BodyStatus {
    let l = layout(models_dir);
    let engine = engine_dir(app);
    let models_ready = ASSETS.iter().all(|a| asset_done(&l, a));
    let runtime_ready = runtime_ready(&l, engine.as_deref());
    BodyStatus {
        supported: supported(),
        ready: models_ready && runtime_ready && engine.is_some(),
        models_ready,
        runtime_ready,
        installing,
        engine_available: engine.is_some() && uv_path().is_ok(),
        downloaded_bytes: downloaded_bytes(&l),
        expected_bytes: expected_bytes(),
        required_bytes: required_bytes(&l, runtime_ready),
        free_bytes: crate::fetch::free_space(models_dir),
    }
}

pub fn uv_path() -> AppResult<PathBuf> {
    crate::pyengine::uv_path(&SPEC.texts)
}

fn emit_install<R: Runtime>(app: &AppHandle<R>, stage: &str, done: u64, total: u64) {
    crate::alerts::emit_global(app, INSTALL_EVENT, InstallProgress { stage: stage.into(), downloaded_bytes: done, total_bytes: total });
}

pub async fn install<R: Runtime>(app: AppHandle<R>, models_dir: PathBuf, transfer: std::sync::Arc<crate::fetch::Transfer>) -> AppResult<()> {
    if !supported() {
        return Err(AppError::Model(crate::t!("core.body.unsupported")));
    }
    let engine = engine_dir(&app).ok_or_else(|| AppError::Model(crate::t!("core.body.engine_missing")))?;
    let uv = uv_path()?;
    let l = layout(&models_dir);
    fs::create_dir_all(&l.base)?;
    fs::create_dir_all(l.root.join("models"))?;
    crate::fetch::ensure_space(&models_dir, required_bytes(&l, runtime_ready(&l, Some(&engine))))?;
    let total = expected_bytes();
    let client = crate::fetch::client()?;
    let mut done: u64 = ASSETS.iter().filter(|a| asset_done(&l, a)).map(|a| a.bytes).sum();
    emit_install(&app, "download", done, total);
    for asset in ASSETS {
        if asset_done(&l, asset) {
            continue;
        }
        let report = |received: u64| emit_install(&app, "download", done + received.min(asset.bytes), total);
        let downloaded = crate::fetch::download_controlled(&client, asset.url, asset.bytes, asset.sha256, &l.downloads, asset.name, &report, Some(&transfer))
            .await
            .map_err(|e| match e {
                AppError::Validation(_) => AppError::Model(crate::t!("core.body.download_unverified")),
                other => other,
            })?;
        let target = model_path(&l, asset);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        let _ = fs::remove_file(&target);
        fs::rename(&downloaded, &target).or_else(|_| fs::copy(&downloaded, &target).map(|_| ()).and_then(|_| fs::remove_file(&downloaded)))?;
        crate::verify::record(&l.base, asset.name, &target, asset.sha256)?;
        done += asset.bytes;
    }
    for asset in ASSETS.iter() {
        crate::verify::ensure(&l.base, asset.name, &model_path(&l, asset), asset.sha256).map_err(|e| match e {
            AppError::Validation(_) => AppError::Model(crate::t!("core.body.download_unverified")),
            other => other,
        })?;
    }
    if !runtime_ready(&l, Some(&engine)) {
        emit_install(&app, "runtime", total, total);
        let env = l.env.to_string_lossy().into_owned();
        let requirements = engine.join("requirements.txt").to_string_lossy().into_owned();
        let layout_c = layout(&models_dir);
        let transfer_c = std::sync::Arc::clone(&transfer);
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            let _ = fs::remove_dir_all(&layout_c.env);
            run_uv(&uv, &layout_c, &["venv", "--python", "3.11", "--seed", "--quiet", &env], &transfer_c, &SPEC.texts)?;
            crate::pyengine::pip_install(&uv, &layout_c, Path::new(&requirements), &transfer_c, &SPEC.texts)
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
        fs::write(runtime_marker(&l), requirements_hash(&engine))?;
        let _ = fs::remove_dir_all(&l.cache);
    }
    let _ = fs::remove_dir_all(&l.downloads);
    emit_install(&app, "done", total, total);
    Ok(())
}

fn engine_error(kind: &str, reply: &Value) -> AppError {
    let photo = reply.get("frame").and_then(Value::as_u64).map(|f| f + 1).unwrap_or(0);
    match kind {
        "no_person" => AppError::Validation(crate::t!("core.body.no_person", photo = photo)),
        "bad_image" => AppError::Validation(crate::t!("core.body.bad_image", photo = photo)),
        _ => {
            let unknown = crate::t!("core.body.unknown_error");
            let message = reply.get("message").and_then(Value::as_str).unwrap_or("");
            AppError::Model(crate::t!("core.body.engine_error", detail = message.lines().next().filter(|l| !l.is_empty()).unwrap_or(&unknown)))
        }
    }
}

pub const VIEWS: [&str; PHOTO_SLOTS] = ["front", "front_right", "right", "back_right", "back", "back_left", "left", "front_left"];
const VIEW_EDGE: u32 = 1024;

pub fn photos_dir(data: &crate::user_data::UserData) -> PathBuf {
    data.body_dir.join("photos")
}

pub fn slot_photo(data: &crate::user_data::UserData, slot: usize) -> Option<PathBuf> {
    let prefix = format!("{slot}.");
    fs::read_dir(photos_dir(data))
        .ok()?
        .flatten()
        .map(|e| e.path())
        .find(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(&prefix) && !n.ends_with(".tmp")))
}

pub fn photos(data: &crate::user_data::UserData) -> Vec<Option<PathBuf>> {
    (0..PHOTO_SLOTS).map(|slot| slot_photo(data, slot)).collect()
}

pub fn view_jpeg(path: &Path) -> AppResult<Vec<u8>> {
    let bytes = fs::read(path)?;
    let (decoded, _) = crate::photo::decode_oriented(&bytes)?;
    let image = if decoded.width().max(decoded.height()) > VIEW_EDGE {
        decoded.resize(VIEW_EDGE, VIEW_EDGE, image::imageops::FilterType::Triangle)
    } else {
        decoded
    };
    let mut out = std::io::Cursor::new(Vec::new());
    image.to_rgb8().write_to(&mut out, image::ImageFormat::Jpeg).map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(out.into_inner())
}

#[derive(Debug, Clone)]
pub struct CloneRow {
    pub height_cm: f64,
    pub weight_kg: Option<f64>,
    pub coverage: f64,
    pub generation_ms: i64,
    pub created_at: i64,
}

pub fn get_clone(conn: &Connection) -> AppResult<Option<CloneRow>> {
    Ok(conn
        .query_row("SELECT height_cm, weight_kg, coverage, generation_ms, created_at FROM body_clone WHERE id = 1", [], |row| {
            Ok(CloneRow { height_cm: row.get(0)?, weight_kg: row.get(1)?, coverage: row.get(2)?, generation_ms: row.get(3)?, created_at: row.get(4)? })
        })
        .optional()?)
}

pub fn set_clone(conn: &Connection, row: &CloneRow) -> AppResult<()> {
    conn.execute(
        "INSERT INTO body_clone (id, height_cm, weight_kg, coverage, generation_ms, created_at) VALUES (1, ?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET height_cm = excluded.height_cm, weight_kg = excluded.weight_kg, coverage = excluded.coverage,
         generation_ms = excluded.generation_ms, created_at = excluded.created_at",
        params![row.height_cm, row.weight_kg, row.coverage, row.generation_ms, row.created_at],
    )?;
    Ok(())
}

pub fn clear_clone(conn: &Connection) -> AppResult<()> {
    conn.execute("DELETE FROM body_clone", [])?;
    Ok(())
}

#[cfg(test)]
pub fn test_assets(models_dir: &Path) -> Vec<crate::media_harness::TestAsset> {
    let l = layout(models_dir);
    ASSETS.iter().map(|a| crate::media_harness::TestAsset { path: model_path(&l, a), bytes: a.bytes, url: crate::media_harness::mirror_path(a.url), seal: Some((l.base.clone(), a.name.to_string(), a.sha256.to_string())) }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_model_file_lives_under_the_models_folder_and_is_pinned() {
        for asset in ASSETS {
            assert!(asset.url.contains("/resolve/09b1f276df13707ae9258ada17314c126f4ba742/"), "{}", asset.name);
            assert!(asset.url.ends_with(asset.path), "{}: the file lands where the mirror keeps it", asset.name);
            assert_eq!(asset.sha256.len(), 64, "{}", asset.name);
        }
        let names: std::collections::HashSet<_> = ASSETS.iter().map(|a| a.name).collect();
        assert_eq!(names.len(), ASSETS.len(), "partial downloads would collide");
    }

    #[test]
    fn engine_messages_exist_in_every_language() {
        for key in SPEC.texts.keys().iter().chain(crate::face::SPEC.texts.keys().iter()) {
            assert_ne!(crate::i18n::t(key), *key, "{key}");
        }
    }
}
