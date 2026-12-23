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
use crate::pyengine::{copy_tree, extract_tar, run_uv, Spec, Texts};

pub const INSTALL_EVENT: &str = "face://install-progress";
pub const PROGRESS_EVENT: &str = "face://progress";
const ENGINE_VERSION: &str = "3";
pub static SPEC: Spec = Spec {
    root_env: "BS_FACE_ROOT",
    threads_env: "BS_FACE_THREADS",
    ready_timeout: Duration::from_secs(300),
    job_timeout: Duration::from_secs(1800),
    idle_shutdown: crate::pyengine::AFTER_JOB,
    private_torch_home: false,
    threads: crate::pyengine::worker_threads,
    low_priority: false,
    texts: Texts {
        app_dir_missing: "core.face.app_dir_missing",
        installer_missing: "core.face.installer_missing",
        installer_start_failed: "core.face.installer_start_failed",
        components_failed: "core.face.components_failed",
        cancelled: "core.face.cancelled",
        stopped: "core.face.stopped",
        start_failed: "core.face.start_failed",
        start_failed_detail: "core.face.start_failed_detail",
        stdin_failed: "core.face.stdin_failed",
        stdout_failed: "core.face.stdout_failed",
        busy: "core.face.busy",
        request_failed: "core.face.request_failed",
    },
    error: engine_error,
};

pub type Engine = crate::pyengine::Engine;

pub fn engine() -> Engine {
    Engine::new(&SPEC)
}

#[derive(Clone, Copy)]
enum Placement {
    Extract { into: &'static str, files: &'static [(&'static str, u64)] },
    File(&'static str),
}

struct Asset {
    url: &'static str,
    name: &'static str,
    bytes: u64,
    sha256: &'static str,
    placement: Placement,
}

const ASSETS: &[Asset] = &[
    Asset {
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/lam/lam-20k/config.json",
        name: "lam-config.json",
        bytes: 1_109,
        sha256: "f05d2fffa9c5a617539f21dd2a77b6b5effc18a83e455c695935b81cf2a8b0db",
        placement: Placement::File("lam/model_zoo/lam_models/releases/lam/lam-20k/step_045500/config.json"),
    },
    Asset {
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/lam/audio2exp/LAM_audio2exp_assets.tar",
        name: "LAM_audio2exp_assets.tar",
        bytes: 32_798_496,
        sha256: "f5759f080ec1352d454d88d5a32f09c0fc8aeaf50b9ac1fd9c34a4acd82acfa1",
        placement: Placement::Extract { into: "a2e", files: &[
            ("assets/images/logo.jpeg", 36_452),
            ("assets/images/snapshot.png", 2_126_974),
            ("assets/images/teaser.jpg", 669_222),
            ("assets/sample_audio/BarackObama_english.wav", 511_862),
            ("assets/sample_audio/FangXiao_japanese.wav", 1_875_500),
            ("assets/sample_audio/HillaryClinton_english.wav", 307_272),
            ("assets/sample_audio/LiBai_TTS_chinese.wav", 1_034_206),
            ("assets/sample_audio/LinJing_TTS_chinese.wav", 195_885),
            ("assets/sample_audio/Nangyanwen_chinese.wav", 2_852_382),
            ("assets/sample_audio/XitongShi_japanese.wav", 1_834_244),
            ("assets/sample_input/barbara.jpg", 317_612),
            ("assets/sample_input/james.png", 1_386_543),
            ("assets/sample_input/messi.png", 2_988_228),
            ("assets/sample_input/status.png", 1_030_321),
            ("assets/sample_input/vfhq_case1.png", 474_736),
            ("assets/sample_lam/barbara/arkitWithBSData/animation.glb", 2_221_524),
            ("assets/sample_lam/barbara/arkitWithBSData/bsData.json", 794_679),
            ("assets/sample_lam/barbara/arkitWithBSData/offset.ply", 1_361_640),
            ("assets/sample_lam/barbara/arkitWithBSData/skin.glb", 3_612_156),
            ("assets/sample_lam/barbara/arkitWithBSData/vertex_order.json", 209_090),
            ("assets/sample_lam/james/arkitWithBSData/animation.glb", 2_221_524),
            ("assets/sample_lam/james/arkitWithBSData/bsData.json", 394_932),
            ("assets/sample_lam/james/arkitWithBSData/offset.ply", 1_361_639),
            ("assets/sample_lam/james/arkitWithBSData/skin.glb", 3_612_156),
            ("assets/sample_lam/james/arkitWithBSData/vertex_order.json", 209_090),
            ("assets/sample_lam/status/arkitWithBSData/animation.glb", 2_221_524),
            ("assets/sample_lam/status/arkitWithBSData/bsData.json", 302_653),
            ("assets/sample_lam/status/arkitWithBSData/offset.ply", 1_361_639),
            ("assets/sample_lam/status/arkitWithBSData/skin.glb", 3_612_156),
            ("assets/sample_lam/status/arkitWithBSData/vertex_order.json", 209_090),
            ("assets/sample_lam/vfhq_case1/arkitWithBSData/animation.glb", 2_221_524),
            ("assets/sample_lam/vfhq_case1/arkitWithBSData/bsData.json", 395_002),
            ("assets/sample_lam/vfhq_case1/arkitWithBSData/offset.ply", 1_361_639),
            ("assets/sample_lam/vfhq_case1/arkitWithBSData/skin.glb", 3_587_228),
            ("assets/sample_lam/vfhq_case1/arkitWithBSData/vertex_order.json", 209_090),
        ] },
    },
    Asset {
        url: "https://huggingface.co/3DAIGC/LAM-assets/resolve/284d3198e8a89cefba386ef83cb5f19034ff3910/LAM_human_model.tar",
        name: "LAM_human_model.tar",
        bytes: 122_787_840,
        sha256: "f8a1e10301937ac9d6169bf46d1bb9a1e73725a31e380f67d5fca3f12f92ef24",
        placement: Placement::Extract { into: "lam", files: &[
            ("pretrained_models/human_model_files/flame_assets/shoulder_mesh.obj", 186_178),
            ("pretrained_models/human_model_files/flame_assets/teeth_jawopen_offset.npy", 1_568),
            ("pretrained_models/human_model_files/flame_assets/flame_arkit_bs.npy", 6_268_832),
            ("pretrained_models/human_model_files/flame_assets/pred_expression.json", 1_428_097),
            ("pretrained_models/human_model_files/flame_assets/flame/flame2023.pkl", 53_023_716),
            ("pretrained_models/human_model_files/flame_assets/flame/flame_arkit_bs.npy", 6_268_832),
            ("pretrained_models/human_model_files/flame_assets/flame/FLAME_masks.pkl", 215_062),
            ("pretrained_models/human_model_files/flame_assets/flame/landmark_embedding_with_eyes.npy", 32_187),
            ("pretrained_models/human_model_files/flame_assets/flame/teeth_blendshape.json", 46_121),
            ("pretrained_models/human_model_files/flame_assets/flame/oral_jawopen0p5.obj", 18_099),
            ("pretrained_models/human_model_files/flame_assets/flame/head_template_mesh.obj", 563_358),
            ("pretrained_models/human_model_files/flame_vhap/flame2023.pkl", 53_023_716),
            ("pretrained_models/human_model_files/flame_vhap/FLAME_masks.pkl", 215_062),
            ("pretrained_models/human_model_files/flame_vhap/landmark_embedding_with_eyes.npy", 32_187),
            ("pretrained_models/human_model_files/flame_vhap/tex_mean_painted.png", 487_031),
            ("pretrained_models/human_model_files/flame_vhap/head_template_mesh.obj", 583_480),
            ("pretrained_models/human_model_files/flame_vhap/uv_masks.npz", 376_790),
        ] },
    },
    Asset {
        url: "https://huggingface.co/3DAIGC/LAM-assets/resolve/284d3198e8a89cefba386ef83cb5f19034ff3910/thirdparty_models.tar",
        name: "thirdparty_models.tar",
        bytes: 969_072_640,
        sha256: "2ac5eba7c1abca0ab6c682ad900ddb8819b713506043b04874599c82572931c8",
        placement: Placement::Extract { into: "lam", files: &[
            ("model_zoo/flame_tracking_models/matting/stylematte_synth.pt", 140_040_541),
            ("model_zoo/flame_tracking_models/FaceBoxesV2.pth", 4_153_573),
            ("model_zoo/flame_tracking_models/68_keypoints_model.pkl", 245_650_943),
            ("model_zoo/flame_tracking_models/vgghead/lmks_2d.pt", 39_273_976),
            ("model_zoo/flame_tracking_models/vgghead/vgg_heads_l.trcd", 417_153_502),
            ("model_zoo/human_parametric_models/flame_assets/shoulder_mesh.obj", 186_178),
            ("model_zoo/human_parametric_models/flame_assets/teeth_jawopen_offset.npy", 1_568),
            ("model_zoo/human_parametric_models/flame_assets/flame_arkit_bs.npy", 6_268_832),
            ("model_zoo/human_parametric_models/flame_assets/pred_expression.json", 1_428_097),
            ("model_zoo/human_parametric_models/flame_assets/flame/flame2023.pkl", 53_023_716),
            ("model_zoo/human_parametric_models/flame_assets/flame/flame_arkit_bs.npy", 6_268_832),
            ("model_zoo/human_parametric_models/flame_assets/flame/FLAME_masks.pkl", 215_062),
            ("model_zoo/human_parametric_models/flame_assets/flame/landmark_embedding_with_eyes.npy", 32_187),
            ("model_zoo/human_parametric_models/flame_assets/flame/teeth_blendshape.json", 46_121),
            ("model_zoo/human_parametric_models/flame_assets/flame/oral_jawopen0p5.obj", 18_099),
            ("model_zoo/human_parametric_models/flame_assets/flame/head_template_mesh.obj", 563_358),
            ("model_zoo/human_parametric_models/flame_vhap/flame2023.pkl", 53_023_716),
            ("model_zoo/human_parametric_models/flame_vhap/FLAME_masks.pkl", 215_062),
            ("model_zoo/human_parametric_models/flame_vhap/landmark_embedding_with_eyes.npy", 32_187),
            ("model_zoo/human_parametric_models/flame_vhap/tex_mean_painted.png", 487_031),
            ("model_zoo/human_parametric_models/flame_vhap/head_template_mesh.obj", 583_480),
            ("model_zoo/human_parametric_models/flame_vhap/uv_masks.npz", 376_790),
        ] },
    },
    Asset {
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/lam/lam-20k/model.safetensors",
        name: "lam-model.safetensors",
        bytes: 2_356_556_212,
        sha256: "f527e6e78fd9743aad95cb15b221b864d8b6d356c1d174c0ffad5d74b9a95925",
        placement: Placement::File("lam/model_zoo/lam_models/releases/lam/lam-20k/step_045500/model.safetensors"),
    },
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceStatus {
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
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobProgress {
    pub job: String,
    pub stage: String,
    pub progress: f64,
}

pub fn layout(models_dir: &Path) -> Layout {
    Layout::new(models_dir, "face")
}

fn expected_bytes() -> u64 {
    ASSETS.iter().map(|a| a.bytes).sum()
}

fn marker(dir: &Path, name: &str) -> PathBuf {
    dir.join(format!(".{name}.done"))
}

fn has_file(path: &Path, bytes: u64) -> bool {
    fs::metadata(path).map(|m| m.is_file() && m.len() == bytes).unwrap_or(false)
}

fn placed(l: &Layout, asset: &Asset) -> bool {
    match asset.placement {
        Placement::File(rel) => has_file(&l.root.join(rel), asset.bytes),
        Placement::Extract { into, files } => files.iter().all(|(rel, bytes)| has_file(&l.root.join(into).join(rel), *bytes)),
    }
}

fn asset_done(l: &Layout, asset: &Asset) -> bool {
    marker(&l.base, asset.name).is_file() && placed(l, asset)
}

pub fn engine_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let dir = crate::seams::resource_dir(app)?.join("face-engine");
    dir.join("engine").join("worker.py").is_file().then_some(dir)
}

pub fn uv_path() -> AppResult<PathBuf> {
    crate::pyengine::uv_path(&SPEC.texts)
}

fn requirements_hash(engine: &Path) -> String {
    let text = fs::read(engine.join("requirements.txt")).unwrap_or_default();
    hex::encode(Sha256::digest(&text))
}

fn runtime_ready(l: &Layout, engine: Option<&Path>) -> bool {
    let Some(engine) = engine else { return false };
    l.python().is_file()
        && fs::read_to_string(marker(&l.base, "runtime")).map(|v| v.trim() == requirements_hash(engine)).unwrap_or(false)
}

const RUNTIME_BYTES: u64 = 3 * 1024 * 1024 * 1024;

fn downloaded_bytes(l: &Layout) -> u64 {
    ASSETS
        .iter()
        .map(|a| if asset_done(l, a) { a.bytes } else { crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes) })
        .sum()
}

fn required_bytes(l: &Layout, runtime_ready: bool) -> u64 {
    let pending: u64 = ASSETS
        .iter()
        .filter(|a| !asset_done(l, a))
        .map(|a| {
            let remaining = a.bytes - crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes);
            match a.placement {
                Placement::Extract { .. } => remaining + a.bytes,
                Placement::File(_) => remaining,
            }
        })
        .sum();
    pending + if runtime_ready { 0 } else { RUNTIME_BYTES }
}

pub fn discard_partial(models_dir: &Path) {
    let _ = fs::remove_dir_all(layout(models_dir).downloads);
    crate::talk::discard_partial(models_dir);
}

pub fn status<R: Runtime>(app: &AppHandle<R>, models_dir: &Path, installing: bool) -> FaceStatus {
    let l = layout(models_dir);
    let engine = engine_dir(app);
    let talk = crate::talk::parts(app, models_dir);
    let models_ready = ASSETS.iter().all(|a| asset_done(&l, a)) && talk.models_ready;
    let face_runtime = runtime_ready(&l, engine.as_deref());
    let runtime_ready = face_runtime && talk.runtime_ready;
    let engines = engine.is_some() && talk.engine_available;
    FaceStatus {
        ready: models_ready && runtime_ready && engines,
        models_ready,
        runtime_ready,
        installing,
        engine_available: engines && uv_path().is_ok(),
        downloaded_bytes: downloaded_bytes(&l) + talk.downloaded_bytes,
        expected_bytes: expected_bytes() + talk.expected_bytes,
        required_bytes: required_bytes(&l, face_runtime) + talk.required_bytes,
        free_bytes: crate::fetch::free_space(models_dir),
    }
}

fn emit_install<R: Runtime>(app: &AppHandle<R>, stage: &str, done: u64, total: u64, detail: Option<String>) {
    crate::alerts::emit_global(app,
        INSTALL_EVENT,
        InstallProgress { stage: stage.into(), downloaded_bytes: done, total_bytes: total, detail },
    );
}

const SOURCE_DIRS: [&str; 8] = ["lam", "vhap", "external", "configs", "tools", "models", "utils", "engines"];

pub fn sync_sources(engine: &Path, l: &Layout) -> AppResult<()> {
    let stamp = format!("{ENGINE_VERSION}:{}", requirements_hash(engine));
    let current = fs::read_to_string(marker(&l.base, "sources")).unwrap_or_default();
    let present = l.root.join("lam").join("lam").is_dir();
    if current.trim() == stamp && present {
        return Ok(());
    }
    for sub in SOURCE_DIRS {
        let _ = fs::remove_dir_all(l.root.join("a2e").join(sub));
        let src = engine.join("lam").join(sub);
        if src.is_dir() {
            let dst = l.root.join("lam").join(sub);
            let _ = fs::remove_dir_all(&dst);
            copy_tree(&src, &dst)?;
        }
    }
    let _ = fs::remove_dir_all(l.root.join("a2e").join("pretrained_models"));
    let _ = fs::remove_file(marker(&l.base, "LAM_audio2exp_streaming.tar"));
    fs::write(marker(&l.base, "sources"), stamp)?;
    Ok(())
}

pub async fn install<R: Runtime>(app: AppHandle<R>, models_dir: PathBuf, transfer: std::sync::Arc<crate::fetch::Transfer>, talk_engine: crate::talk::Engine) -> AppResult<()> {
    let engine = engine_dir(&app).ok_or_else(|| AppError::Model(crate::t!("core.face.engine_missing")))?;
    let uv = uv_path()?;
    let l = layout(&models_dir);
    fs::create_dir_all(&l.base)?;
    fs::create_dir_all(&l.root)?;
    let talk = crate::talk::parts(&app, &models_dir);
    crate::fetch::ensure_space(&models_dir, required_bytes(&l, runtime_ready(&l, Some(&engine))) + talk.required_bytes)?;
    let face_total = expected_bytes();
    let total = face_total + talk.expected_bytes;
    let client = crate::fetch::client()?;
    let mut done: u64 = ASSETS.iter().filter(|a| asset_done(&l, a)).map(|a| a.bytes).sum::<u64>() + talk.downloaded_bytes;
    emit_install(&app, "download", done, total, None);
    for asset in ASSETS {
        if asset_done(&l, asset) {
            continue;
        }
        let report = |received: u64| emit_install(&app, "download", done + received.min(asset.bytes), total, Some(asset.name.into()));
        let path = crate::fetch::download_controlled(&client, asset.url, asset.bytes, asset.sha256, &l.downloads, asset.name, &report, Some(&transfer)).await.map_err(|e| match e {
            AppError::Validation(_) => AppError::Model(crate::t!("core.face.download_unverified")),
            other => other,
        })?;
        emit_install(&app, "extract", done + asset.bytes, total, Some(asset.name.into()));
        let root = l.root.clone();
        let base = l.base.clone();
        let name = asset.name;
        let placement = asset.placement;
        let sha256 = asset.sha256;
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            match placement {
                Placement::Extract { into, .. } => {
                    extract_tar(&path, &root.join(into))?;
                    let _ = fs::remove_file(&path);
                }
                Placement::File(rel) => {
                    let target = root.join(rel);
                    if let Some(parent) = target.parent() {
                        fs::create_dir_all(parent)?;
                    }
                    let _ = fs::remove_file(&target);
                    fs::rename(&path, &target).or_else(|_| fs::copy(&path, &target).map(|_| ()).and_then(|_| fs::remove_file(&path)))?;
                    crate::verify::record(&base, name, &target, sha256)?;
                }
            }
            fs::write(marker(&base, name), "ok")?;
            Ok(())
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
        done += asset.bytes;
    }
    for asset in ASSETS {
        if let Placement::File(rel) = asset.placement {
            crate::verify::ensure(&l.base, asset.name, &l.root.join(rel), asset.sha256).map_err(|e| match e {
                AppError::Validation(_) => AppError::Model(crate::t!("core.face.download_unverified")),
                other => other,
            })?;
        }
    }
    crate::talk::download(&models_dir, &transfer, |received, _| emit_install(&app, "download", face_total + received, total, None)).await?;
    sync_sources(&engine, &l)?;
    emit_install(&app, "runtime", total, total, None);
    if !runtime_ready(&l, Some(&engine)) {
        let env = l.env.to_string_lossy().into_owned();
        let requirements = engine.join("requirements.txt").to_string_lossy().into_owned();
        let uv_c = uv.clone();
        let layout_c = layout(&models_dir);
        let transfer_c = std::sync::Arc::clone(&transfer);
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            let _ = fs::remove_dir_all(&layout_c.env);
            run_uv(&uv_c, &layout_c, &["venv", "--python", "3.10", "--seed", "--quiet", &env], &transfer_c, &SPEC.texts)?;
            crate::pyengine::pip_install(&uv_c, &layout_c, Path::new(&requirements), &transfer_c, &SPEC.texts)
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
        fs::write(marker(&l.base, "runtime"), requirements_hash(&engine))?;
        let _ = fs::remove_dir_all(&l.cache);
    }
    let _ = fs::remove_dir_all(&l.downloads);
    crate::talk::runtime(&app, &models_dir, transfer).await?;
    emit_install(&app, "benchmark", total, total, None);
    let bench_app = app.clone();
    let bench_models = models_dir.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || crate::talk::benchmark(&bench_app, &talk_engine, &bench_models)).await;
    emit_install(&app, "done", total, total, None);
    Ok(())
}

pub fn friendly_error(kind: &str, message: &str) -> AppError {
    match kind {
        "no_face" => AppError::Validation(crate::t!("core.face.no_face")),
        "fit_failed" => AppError::Validation(crate::t!("core.face.fit_failed")),
        _ => {
            let unknown = crate::t!("core.face.unknown_error");
            AppError::Model(crate::t!("core.face.engine_error", detail = message.lines().next().unwrap_or(&unknown)))
        }
    }
}

fn engine_error(kind: &str, reply: &Value) -> AppError {
    friendly_error(kind, reply.get("message").and_then(Value::as_str).unwrap_or(""))
}

#[derive(Debug, Clone)]
pub struct CloneRow {
    pub source_kind: String,
    pub generation_ms: i64,
    pub created_at: i64,
}

pub fn get_clone(conn: &Connection) -> AppResult<Option<CloneRow>> {
    Ok(conn
        .query_row("SELECT source_kind, generation_ms, created_at FROM face_clone WHERE id = 1", [], |row| {
            Ok(CloneRow { source_kind: row.get(0)?, generation_ms: row.get(1)?, created_at: row.get(2)? })
        })
        .optional()?)
}

pub fn set_clone(conn: &Connection, row: &CloneRow) -> AppResult<()> {
    conn.execute(
        "INSERT INTO face_clone (id, source_kind, generation_ms, created_at) VALUES (1, ?1, ?2, ?3)
         ON CONFLICT(id) DO UPDATE SET source_kind = excluded.source_kind, generation_ms = excluded.generation_ms, created_at = excluded.created_at",
        params![row.source_kind, row.generation_ms, row.created_at],
    )?;
    Ok(())
}

pub fn clear_clone(conn: &Connection) -> AppResult<()> {
    conn.execute("DELETE FROM face_clone", [])?;
    Ok(())
}

#[cfg(test)]
pub fn place_for_tests(models_dir: &Path, except: Option<&str>) -> Option<crate::media_harness::TestAsset> {
    let l = layout(models_dir);
    fs::create_dir_all(&l.base).unwrap();
    let mut skipped = None;
    for asset in ASSETS {
        if Some(asset.name) == except {
            if let Placement::File(rel) = asset.placement {
                skipped = Some(crate::media_harness::TestAsset { path: l.root.join(rel), bytes: asset.bytes, url: crate::media_harness::mirror_path(asset.url), seal: Some((l.base.clone(), asset.name.to_string(), asset.sha256.to_string())) });
            }
            continue;
        }
        match asset.placement {
            Placement::File(rel) => {
                crate::media_harness::place(&l.root.join(rel), asset.bytes);
                crate::verify::record(&l.base, asset.name, &l.root.join(rel), asset.sha256).unwrap();
            }
            Placement::Extract { into, files } => {
                for (rel, bytes) in files {
                    crate::media_harness::place(&l.root.join(into).join(rel), *bytes);
                }
            }
        }
        fs::write(marker(&l.base, asset.name), "ok").unwrap();
    }
    skipped
}

#[cfg(test)]
pub fn finish_placed_for_tests(models_dir: &Path, name: &str) {
    let l = layout(models_dir);
    fs::write(marker(&l.base, name), "ok").unwrap();
    if let Some(asset) = ASSETS.iter().find(|a| a.name == name) {
        if let Placement::File(rel) = asset.placement {
            crate::verify::record(&l.base, name, &l.root.join(rel), asset.sha256).unwrap();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use std::io::Write;

    fn temp_layout(tag: &str) -> (crate::testing::TempDir, Layout) {
        let dir = crate::testing::TempDir::new(&format!("face-{tag}"));
        let l = layout(dir.path());
        (dir, l)
    }

    fn place(path: &Path, bytes: u64) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        File::create(path).unwrap().set_len(bytes).unwrap();
    }

    fn place_asset(l: &Layout, asset: &Asset) {
        match asset.placement {
            Placement::File(rel) => place(&l.root.join(rel), asset.bytes),
            Placement::Extract { into, files } => {
                for (rel, bytes) in files {
                    place(&l.root.join(into).join(rel), *bytes);
                }
            }
        }
    }

    #[test]
    fn model_files_never_live_where_engine_sources_are_replaced() {
        for asset in ASSETS {
            if let Placement::Extract { into, files } = asset.placement {
                assert!(!files.is_empty(), "{}", asset.name);
                for (rel, _) in files {
                    let top = rel.split('/').next().unwrap();
                    assert!(!SOURCE_DIRS.contains(&top), "{into}/{rel} would be wiped when the engine sources update");
                }
            }
        }
    }

    mod integration {
        use super::*;

        #[test]
        fn a_model_counts_as_installed_only_while_every_file_it_placed_is_on_disk() {
            let (_dir, l) = temp_layout("assets");
            fs::create_dir_all(&l.base).unwrap();
            for asset in ASSETS {
                fs::write(marker(&l.base, asset.name), "ok").unwrap();
                assert!(!asset_done(&l, asset), "{}: a marker without its files is not an installed model", asset.name);
                place_asset(&l, asset);
                assert!(asset_done(&l, asset), "{}", asset.name);
            }
            let tracking = l.root.join("lam/model_zoo/flame_tracking_models/68_keypoints_model.pkl");
            fs::remove_file(&tracking).unwrap();
            assert!(!ASSETS.iter().all(|a| asset_done(&l, a)), "a missing file sends the model back to download");
            place(&tracking, 1);
            assert!(!ASSETS.iter().all(|a| asset_done(&l, a)), "a truncated file sends the model back to download");
            let weights = ASSETS.iter().find(|a| matches!(a.placement, Placement::File(_)) && a.bytes > 1_000_000).unwrap();
            let Placement::File(rel) = weights.placement else { unreachable!() };
            fs::remove_file(l.root.join(rel)).unwrap();
            assert!(!asset_done(&l, weights));
            let _ = fs::remove_dir_all(&l.base);
        }

        #[test]
        fn plain_and_gzipped_archives_both_unpack_and_skip_macos_metadata() {
            let (_dir, l) = temp_layout("tar");
            fs::create_dir_all(&l.base).unwrap();
            let mut builder = tar::Builder::new(Vec::new());
            for (name, body) in [("assets/sample/skin.glb", b"glb".as_slice()), ("assets/sample/._skin.glb", b"x".as_slice())] {
                let mut header = tar::Header::new_gnu();
                header.set_size(body.len() as u64);
                header.set_mode(0o644);
                header.set_cksum();
                builder.append_data(&mut header, name, body).unwrap();
            }
            let plain = builder.into_inner().unwrap();
            let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
            gz.write_all(&plain).unwrap();
            let gzipped = gz.finish().unwrap();
            for (tag, bytes) in [("plain", plain), ("gzip", gzipped)] {
                let archive = l.base.join(format!("{tag}.tar"));
                fs::write(&archive, bytes).unwrap();
                let into = l.root.join(tag);
                extract_tar(&archive, &into).unwrap();
                assert_eq!(fs::read(into.join("assets/sample/skin.glb")).unwrap(), b"glb", "{tag}");
                assert!(!into.join("assets/sample/._skin.glb").exists(), "{tag}");
            }
            let _ = fs::remove_dir_all(&l.base);
        }
    }
}
