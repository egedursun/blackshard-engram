use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Runtime};

use crate::error::{AppError, AppResult};
pub use crate::pyengine::Layout;
use crate::pyengine::{run_uv, Spec, Texts};

const CPU_RUNTIME_BYTES: u64 = 1_500 * 1024 * 1024;
const CUDA_RUNTIME_BYTES: u64 = 4 * 1024 * 1024 * 1024;
const FRAME_MS: i64 = 40;
pub const RECOMMENDED_MS_PER_FRAME: f64 = 100.0;

pub static SPEC: Spec = Spec {
    root_env: "BS_TALK_ROOT",
    threads_env: "BS_TALK_THREADS",
    ready_timeout: Duration::from_secs(180),
    job_timeout: Duration::from_secs(900),
    idle_shutdown: crate::pyengine::ACTIVE_IDLE,
    private_torch_home: false,
    threads: crate::pyengine::worker_threads,
    low_priority: false,
    texts: Texts {
        app_dir_missing: "core.talk.app_dir_missing",
        installer_missing: "core.talk.installer_missing",
        installer_start_failed: "core.talk.installer_start_failed",
        components_failed: "core.talk.components_failed",
        cancelled: "core.talk.cancelled",
        stopped: "core.talk.stopped",
        start_failed: "core.talk.start_failed",
        start_failed_detail: "core.talk.start_failed_detail",
        stdin_failed: "core.talk.stdin_failed",
        stdout_failed: "core.talk.stdout_failed",
        busy: "core.talk.busy",
        request_failed: "core.talk.request_failed",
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
    apple_only: bool,
}

macro_rules! mirror {
    ($path:literal) => {
        concat!("https://huggingface.co/egedursun/blackshard-models/resolve/19299ad77d2d543f004e152fe4f9cbccb05e3a0c/", $path)
    };
}

const ASSETS: &[Asset] = &[
    Asset {
        url: mirror!("talkinghead/LICENSE"),
        name: "talkinghead-LICENSE",
        path: "talkinghead/LICENSE",
        bytes: 11_356,
        sha256: "43070e2d4e532684de521b885f385d0841030efa2b1a20bafb76133a5e1379c1",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/NOTICE"),
        name: "talkinghead-NOTICE",
        path: "talkinghead/NOTICE",
        bytes: 3_202,
        sha256: "8517ae4e4966e27236a2d42e41736a68dc9563f0b10e11cbd50d8b0d66d9f777",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/common/defaults.json"),
        name: "talkinghead-common-defaults-json",
        path: "talkinghead/common/defaults.json",
        bytes: 3_175,
        sha256: "29b34cb72dbfef8278863f91a2b400dcf80a9c77bebcfbe0f04e98933245c530",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/common/defaults.npz"),
        name: "talkinghead-common-defaults-npz",
        path: "talkinghead/common/defaults.npz",
        bytes: 24_830,
        sha256: "a3782863b8a9137b609bda20c522c836c1e8a3cdc6d5207a420849cd4e22439f",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/common/face_landmarker.task"),
        name: "talkinghead-common-face_landmarker-task",
        path: "talkinghead/common/face_landmarker.task",
        bytes: 3_758_596,
        sha256: "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/web/appearance.onnx"),
        name: "talkinghead-web-appearance-onnx",
        path: "talkinghead/web/appearance.onnx",
        bytes: 2_759_816,
        sha256: "c8e773cfde912cf852f7737c3ccf727a9af4c57da5eee8e8a75add11935f2401",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/web/decoder.onnx"),
        name: "talkinghead-web-decoder-onnx",
        path: "talkinghead/web/decoder.onnx",
        bytes: 31_097_525,
        sha256: "f5a6d96bf239bcc866c80055df2450be39233d28f677b8e33a917886fa286541",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/web/hubert_body.onnx"),
        name: "talkinghead-web-hubert_body-onnx",
        path: "talkinghead/web/hubert_body.onnx",
        bytes: 35_284_216,
        sha256: "d80ed0c8f61f47567ceddd7a1cb974b55abf5a9d35a789fe1a5aca3043d550d0",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/web/hubert_out.onnx"),
        name: "talkinghead-web-hubert_out-onnx",
        path: "talkinghead/web/hubert_out.onnx",
        bytes: 1_055_323,
        sha256: "1879b5c379f0de22596f8efd5f5edc89895baf634f2c369f328f621865b2f2a9",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/web/lmdm.onnx"),
        name: "talkinghead-web-lmdm-onnx",
        path: "talkinghead/web/lmdm.onnx",
        bytes: 39_069_985,
        sha256: "faa3d8d777f87c2c378862e26230581951289c8329c01ea8d8b3fcdf95b5ab5c",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/web/motion_extractor.onnx"),
        name: "talkinghead-web-motion_extractor-onnx",
        path: "talkinghead/web/motion_extractor.onnx",
        bytes: 32_951_664,
        sha256: "346ad6bf7b8cd83b246db9813674934595c71bb6b895fbb7ee63f72bda5f0d7c",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/web/stitch.onnx"),
        name: "talkinghead-web-stitch-onnx",
        path: "talkinghead/web/stitch.onnx",
        bytes: 192_562,
        sha256: "6a1bca1fb68dce95ab665b071540b20feb46045d84ebd1a7c4c0c6786cc975d3",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/web/warp.onnx"),
        name: "talkinghead-web-warp-onnx",
        path: "talkinghead/web/warp.onnx",
        bytes: 25_503_037,
        sha256: "3dd0f1475e1c101b9f4085d65d7fb7e859830e7f7bb3358c0b20f8f9fcf32f31",
        apple_only: false,
    },
    Asset {
        url: mirror!("talkinghead/coreml/decoder_ref.npz"),
        name: "talkinghead-coreml-decoder_ref-npz",
        path: "talkinghead/coreml/decoder_ref.npz",
        bytes: 922_295,
        sha256: "61008f528c09373ba9da7edfab567422d1166dcd64316c2ae58e9c633848a2f0",
        apple_only: true,
    },
    Asset {
        url: mirror!("talkinghead/coreml/decoder.mlpackage/Manifest.json"),
        name: "talkinghead-coreml-decoder-mlpackage-Manifest-json",
        path: "talkinghead/coreml/decoder.mlpackage/Manifest.json",
        bytes: 617,
        sha256: "a8ce6397dc957cca07d36c5796d4bbd8b43d5d8d7f28e5e689cc2ee08837d3c7",
        apple_only: true,
    },
    Asset {
        url: mirror!("talkinghead/coreml/decoder.mlpackage/Data/com.apple.CoreML/model.mlmodel"),
        name: "talkinghead-coreml-decoder-mlpackage-Data-com-apple-CoreML-model-mlmodel",
        path: "talkinghead/coreml/decoder.mlpackage/Data/com.apple.CoreML/model.mlmodel",
        bytes: 167_149,
        sha256: "23b0769067b9585e1bcb0b4a20f711fce9a99517fcf5721c02984364659d2432",
        apple_only: true,
    },
    Asset {
        url: mirror!("talkinghead/coreml/decoder.mlpackage/Data/com.apple.CoreML/weights/weight.bin"),
        name: "talkinghead-coreml-decoder-mlpackage-Data-com-apple-CoreML-weights-weight-bin",
        path: "talkinghead/coreml/decoder.mlpackage/Data/com.apple.CoreML/weights/weight.bin",
        bytes: 30_952_408,
        sha256: "c27f8bc0d1dad3dd7e68c6fdbbc26f5f856fcce28b05fa81a38591a09544fb49",
        apple_only: true,
    },
    Asset {
        url: mirror!("talkinghead/coreml/warp.mlpackage/Manifest.json"),
        name: "talkinghead-coreml-warp-mlpackage-Manifest-json",
        path: "talkinghead/coreml/warp.mlpackage/Manifest.json",
        bytes: 617,
        sha256: "f37b7655bc57b04c5686ec1c8ea2f0a14f0acfaf27a9c28dace9cc84b1c20b92",
        apple_only: true,
    },
    Asset {
        url: mirror!("talkinghead/coreml/warp.mlpackage/Data/com.apple.CoreML/model.mlmodel"),
        name: "talkinghead-coreml-warp-mlpackage-Data-com-apple-CoreML-model-mlmodel",
        path: "talkinghead/coreml/warp.mlpackage/Data/com.apple.CoreML/model.mlmodel",
        bytes: 80_416,
        sha256: "fd54e938b429358850494517dcb3fd7ff4c3197f5b28a145e3a875d6246ff9fc",
        apple_only: true,
    },
    Asset {
        url: mirror!("talkinghead/coreml/warp.mlpackage/Data/com.apple.CoreML/weights/weight.bin"),
        name: "talkinghead-coreml-warp-mlpackage-Data-com-apple-CoreML-weights-weight-bin",
        path: "talkinghead/coreml/warp.mlpackage/Data/com.apple.CoreML/weights/weight.bin",
        bytes: 25_697_408,
        sha256: "b0b40301a6d5d1c12d8223f81f7dd77b1c7d7d43bb6337084a2c4620bcb7c18c",
        apple_only: true,
    },
    Asset {
        url: mirror!("emotion/LICENSE"),
        name: "emotion-LICENSE",
        path: "emotion/LICENSE",
        bytes: 11_358,
        sha256: "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
        apple_only: false,
    },
    Asset {
        url: mirror!("emotion/config.json"),
        name: "emotion-config-json",
        path: "emotion/config.json",
        bytes: 2_208,
        sha256: "5ea50805734a9ce87c72f2a509a509def089f1cffa63a9e89fc9d798838dfdef",
        apple_only: false,
    },
    Asset {
        url: mirror!("emotion/tokenizer.json"),
        name: "emotion-tokenizer-json",
        path: "emotion/tokenizer.json",
        bytes: 34_363_286,
        sha256: "4379fe7f4a7af10b1ac15ffc8ae90f446f92082393699e9dd54b8c3b5ec0abad",
        apple_only: false,
    },
    Asset {
        url: mirror!("emotion/onnx/model_quantized.onnx"),
        name: "emotion-onnx-model_quantized-onnx",
        path: "emotion/onnx/model_quantized.onnx",
        bytes: 641_141_294,
        sha256: "1a5d85f0addca99bca2d187b3e88216e52227a62e74763199675c450e2321d17",
        apple_only: false,
    },
];

pub struct Parts {
    pub models_ready: bool,
    pub runtime_ready: bool,
    pub engine_available: bool,
    pub downloaded_bytes: u64,
    pub expected_bytes: u64,
    pub required_bytes: u64,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Benchmark {
    pub ms_per_frame: f64,
    pub backend: String,
    stamp: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TalkStatus {
    pub ready: bool,
    pub ms_per_frame: Option<f64>,
    pub backend: Option<String>,
    pub recommended: Option<bool>,
}

pub struct Spoken {
    pub emotion: String,
    pub duration_ms: i64,
}

fn apple_silicon() -> bool {
    cfg!(all(target_os = "macos", target_arch = "aarch64"))
}

fn assets() -> impl Iterator<Item = &'static Asset> {
    ASSETS.iter().filter(|a| !a.apple_only || apple_silicon())
}

pub fn layout(models_dir: &Path) -> Layout {
    Layout::new(models_dir, "talk")
}

fn model_path(l: &Layout, asset: &Asset) -> PathBuf {
    l.root.join("models").join(asset.path)
}

fn asset_done(l: &Layout, asset: &Asset) -> bool {
    fs::metadata(model_path(l, asset)).map(|m| m.is_file() && m.len() == asset.bytes).unwrap_or(false)
}

pub fn ffmpeg(models_dir: &Path) -> Option<PathBuf> {
    let env = layout(models_dir).env;
    let libs: Vec<PathBuf> = if cfg!(windows) { vec![env.join("Lib")] } else { fs::read_dir(env.join("lib")).ok()?.flatten().map(|e| e.path()).collect() };
    libs.into_iter()
        .filter_map(|lib| fs::read_dir(lib.join("site-packages").join("imageio_ffmpeg").join("binaries")).ok())
        .flat_map(|dir| dir.flatten().map(|e| e.path()))
        .find(|p| p.is_file() && p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("ffmpeg")))
}

pub fn engine_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let dir = crate::seams::resource_dir(app)?.join("talk-engine");
    (dir.join("engine").join("worker.py").is_file() && dir.join("ampixa_talkinghead").join("avatar.py").is_file()).then_some(dir)
}

fn cuda() -> bool {
    !cfg!(target_os = "macos") && crate::imagegen::accelerator() == "cuda"
}

fn requirements(engine: &Path, cuda: bool) -> PathBuf {
    engine.join(if cuda { "requirements-cuda.txt" } else { "requirements.txt" })
}

fn requirements_hash(engine: &Path, cuda: bool) -> String {
    let text = fs::read(requirements(engine, cuda)).unwrap_or_default();
    hex::encode(Sha256::digest(&text))
}

fn runtime_marker(l: &Layout) -> PathBuf {
    l.base.join(".runtime.done")
}

fn kind_marker(l: &Layout) -> PathBuf {
    l.base.join(".runtime.kind")
}

fn cuda_marked(l: &Layout) -> bool {
    fs::read_to_string(kind_marker(l)).map(|k| k.trim() == "cuda").unwrap_or(false)
}

fn runtime_ready(l: &Layout, engine: Option<&Path>, cuda: bool) -> bool {
    let Some(engine) = engine else { return false };
    l.python().is_file() && fs::read_to_string(runtime_marker(l)).map(|v| v.trim() == requirements_hash(engine, cuda)).unwrap_or(false)
}

fn expected_bytes() -> u64 {
    assets().map(|a| a.bytes).sum()
}

fn downloaded_bytes(l: &Layout) -> u64 {
    assets().map(|a| if asset_done(l, a) { a.bytes } else { crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes) }).sum()
}

fn required_bytes(l: &Layout, runtime_ready: bool, cuda: bool) -> u64 {
    let pending: u64 = assets().filter(|a| !asset_done(l, a)).map(|a| a.bytes - crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes)).sum();
    pending
        + if runtime_ready {
            0
        } else if cuda {
            CUDA_RUNTIME_BYTES
        } else {
            CPU_RUNTIME_BYTES
        }
}

pub fn parts<R: Runtime>(app: &AppHandle<R>, models_dir: &Path) -> Parts {
    parts_at(engine_dir(app).as_deref(), models_dir)
}

fn parts_at(engine: Option<&Path>, models_dir: &Path) -> Parts {
    let l = layout(models_dir);
    let cuda = cuda();
    let runtime_ready = runtime_ready(&l, engine, cuda_marked(&l));
    Parts {
        models_ready: assets().all(|a| asset_done(&l, a)),
        runtime_ready,
        engine_available: engine.is_some(),
        downloaded_bytes: downloaded_bytes(&l),
        expected_bytes: expected_bytes(),
        required_bytes: required_bytes(&l, runtime_ready, cuda),
    }
}

fn ready_at(engine: &Path, models_dir: &Path) -> bool {
    let p = parts_at(Some(engine), models_dir);
    p.models_ready && p.runtime_ready && p.engine_available
}

fn benchmark_path(l: &Layout) -> PathBuf {
    l.base.join("benchmark.json")
}

fn benchmark_stamp(l: &Layout) -> String {
    fs::read_to_string(runtime_marker(l)).unwrap_or_default().trim().to_string()
}

fn stored_benchmark(l: &Layout) -> Option<Benchmark> {
    let stored: Benchmark = serde_json::from_slice(&fs::read(benchmark_path(l)).ok()?).ok()?;
    (stored.stamp == benchmark_stamp(l) && stored.ms_per_frame.is_finite() && stored.ms_per_frame > 0.0).then_some(stored)
}

pub fn status<R: Runtime>(app: &AppHandle<R>, models_dir: &Path) -> TalkStatus {
    let ready = engine_dir(app).is_some_and(|root| ready_at(&root, models_dir));
    let stored = if ready { stored_benchmark(&layout(models_dir)) } else { None };
    TalkStatus {
        ready,
        ms_per_frame: stored.as_ref().map(|b| b.ms_per_frame),
        backend: stored.as_ref().map(|b| b.backend.clone()),
        recommended: stored.map(|b| b.ms_per_frame <= RECOMMENDED_MS_PER_FRAME),
    }
}

pub fn benchmark<R: Runtime>(app: &AppHandle<R>, engine: &Engine, models_dir: &Path) -> AppResult<Benchmark> {
    let root = engine_dir(app).ok_or_else(|| AppError::Model(crate::t!("core.talk.engine_missing")))?;
    benchmark_at(&root, engine, models_dir)
}

fn benchmark_at(root: &Path, engine: &Engine, models_dir: &Path) -> AppResult<Benchmark> {
    if !ready_at(root, models_dir) {
        return Err(AppError::Validation(crate::t!("core.talk.not_installed")));
    }
    let l = layout(models_dir);
    if let Some(stored) = stored_benchmark(&l) {
        return Ok(stored);
    }
    let reply = engine.run_queued_steps(&l, root, &l.base.join("engine.log"), json!({ "op": "benchmark", "seconds": 2.0 }), |_| {})?;
    let ms_per_frame = reply.get("ms_per_frame").and_then(Value::as_f64).filter(|v| v.is_finite() && *v > 0.0);
    let ms_per_frame = ms_per_frame.ok_or_else(|| AppError::Model(crate::t!("core.talk.engine_error", detail = crate::t!("core.talk.unknown_error"))))?;
    let result = Benchmark {
        ms_per_frame,
        backend: reply.get("backend").and_then(Value::as_str).unwrap_or("").to_string(),
        stamp: benchmark_stamp(&l),
    };
    let text = serde_json::to_vec(&result).map_err(|e| AppError::Internal(e.to_string()))?;
    fs::write(benchmark_path(&l), text)?;
    Ok(result)
}

pub fn discard_partial(models_dir: &Path) {
    let _ = fs::remove_dir_all(layout(models_dir).downloads);
}

pub async fn download<F>(models_dir: &Path, transfer: &crate::fetch::Transfer, report: F) -> AppResult<()>
where
    F: Fn(u64, u64) + Sync,
{
    let l = layout(models_dir);
    fs::create_dir_all(l.root.join("models"))?;
    let total = expected_bytes();
    let client = crate::fetch::client()?;
    let mut done: u64 = assets().filter(|a| asset_done(&l, a)).map(|a| a.bytes).sum();
    report(done, total);
    for asset in assets() {
        if asset_done(&l, asset) {
            continue;
        }
        let progress = |received: u64| report(done + received.min(asset.bytes), total);
        let downloaded = crate::fetch::download_controlled(&client, asset.url, asset.bytes, asset.sha256, &l.downloads, asset.name, &progress, Some(transfer))
            .await
            .map_err(|e| match e {
                AppError::Validation(_) => AppError::Model(crate::t!("core.talk.download_unverified")),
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
    for asset in assets() {
        crate::verify::ensure(&l.base, asset.name, &model_path(&l, asset), asset.sha256).map_err(|e| match e {
            AppError::Validation(_) => AppError::Model(crate::t!("core.talk.download_unverified")),
            other => other,
        })?;
    }
    let _ = fs::remove_dir_all(&l.downloads);
    Ok(())
}

pub async fn runtime<R: Runtime>(app: &AppHandle<R>, models_dir: &Path, transfer: std::sync::Arc<crate::fetch::Transfer>) -> AppResult<()> {
    let engine = engine_dir(app).ok_or_else(|| AppError::Model(crate::t!("core.talk.engine_missing")))?;
    let uv = crate::pyengine::uv_path(&SPEC.texts)?;
    runtime_at(engine, uv, models_dir.to_path_buf(), transfer).await
}

async fn runtime_at(engine: PathBuf, uv: PathBuf, models_dir: PathBuf, transfer: std::sync::Arc<crate::fetch::Transfer>) -> AppResult<()> {
    let l = layout(&models_dir);
    let cuda = cuda();
    if runtime_ready(&l, Some(&engine), cuda) && cuda_marked(&l) == cuda {
        return Ok(());
    }
    fs::create_dir_all(&l.base)?;
    let env = l.env.to_string_lossy().into_owned();
    let list = requirements(&engine, cuda).to_string_lossy().into_owned();
    let layout_c = layout(&models_dir);
    tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
        let _ = fs::remove_dir_all(&layout_c.env);
        run_uv(&uv, &layout_c, &["venv", "--python", "3.11", "--seed", "--quiet", &env], &transfer, &SPEC.texts)?;
        crate::pyengine::pip_install(&uv, &layout_c, Path::new(&list), &transfer, &SPEC.texts)
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))??;
    fs::write(runtime_marker(&l), requirements_hash(&engine, cuda))?;
    fs::write(kind_marker(&l), if cuda { "cuda" } else { "cpu" })?;
    let _ = fs::remove_dir_all(&l.cache);
    Ok(())
}

pub fn prepare<R: Runtime>(app: &AppHandle<R>, engine: &Engine, models_dir: &Path, photo: &Path) -> AppResult<()> {
    let root = engine_dir(app).ok_or_else(|| AppError::Model(crate::t!("core.talk.engine_missing")))?;
    if !ready_at(&root, models_dir) {
        return Ok(());
    }
    let l = layout(models_dir);
    engine.run_queued_steps(&l, &root, &l.base.join("engine.log"), json!({ "op": "prepare", "photo": photo.to_string_lossy() }), |_| {})?;
    Ok(())
}

const SAMPLE_TEXT: &str = "When other pleasures palled he took a theatre, and posed as a munificent patron of the dramatic art.";

pub fn speak_sample<R: Runtime>(app: &AppHandle<R>, engine: &Engine, models_dir: &Path, photo: &Path, output: &Path) -> AppResult<Spoken> {
    let root = engine_dir(app).ok_or_else(|| AppError::Model(crate::t!("core.talk.engine_missing")))?;
    let audio = root.join("sample").join("speech.wav");
    if !audio.is_file() {
        return Err(AppError::Model(crate::t!("core.talk.engine_missing")));
    }
    speak_at(&root, engine, models_dir, photo, &audio, SAMPLE_TEXT, output, None)
}

pub struct Chain<'a> {
    pub key: &'a str,
    pub index: usize,
}

#[allow(clippy::too_many_arguments)]
pub fn speak<R: Runtime>(app: &AppHandle<R>, engine: &Engine, models_dir: &Path, photo: &Path, audio: &Path, text: &str, output: &Path, chain: Option<Chain<'_>>) -> AppResult<Spoken> {
    let root = engine_dir(app).ok_or_else(|| AppError::Model(crate::t!("core.talk.engine_missing")))?;
    speak_at(&root, engine, models_dir, photo, audio, text, output, chain)
}

#[allow(clippy::too_many_arguments)]
fn speak_at(root: &Path, engine: &Engine, models_dir: &Path, photo: &Path, audio: &Path, text: &str, output: &Path, chain: Option<Chain<'_>>) -> AppResult<Spoken> {
    if !ready_at(root, models_dir) {
        return Err(AppError::Validation(crate::t!("core.talk.not_installed")));
    }
    let l = layout(models_dir);
    let log = l.base.join("engine.log");
    let request = json!({
        "op": "speak",
        "photo": photo.to_string_lossy(),
        "audio": audio.to_string_lossy(),
        "text": text,
        "output": output.to_string_lossy(),
        "chain_key": chain.as_ref().map(|c| c.key),
        "chain_index": chain.as_ref().map(|c| c.index),
    });
    let reply = engine.run_queued_steps(&l, root, &log, request, |_| {})?;
    if !output.is_file() {
        let unknown = crate::t!("core.talk.unknown_error");
        return Err(AppError::Model(crate::t!("core.talk.engine_error", detail = unknown)));
    }
    Ok(Spoken {
        emotion: reply.get("emotion").and_then(Value::as_str).unwrap_or("neutral").to_string(),
        duration_ms: reply.get("frames").and_then(Value::as_i64).unwrap_or(0) * FRAME_MS,
    })
}

fn engine_error(kind: &str, reply: &Value) -> AppError {
    match kind {
        "no_face" => AppError::Validation(crate::t!("core.talk.no_face")),
        "photo" => AppError::Validation(crate::t!("core.talk.photo_unreadable")),
        "audio" => AppError::Validation(crate::t!("core.talk.audio_unreadable")),
        "memory" => AppError::Model(crate::t!("core.talk.memory")),
        _ => {
            let unknown = crate::t!("core.talk.unknown_error");
            let message = reply.get("message").and_then(Value::as_str).unwrap_or("");
            let detail = message.lines().next().filter(|l| !l.is_empty()).unwrap_or(&unknown);
            AppError::Model(crate::t!("core.talk.engine_error", detail = detail))
        }
    }
}

#[cfg(test)]
pub fn test_assets(models_dir: &Path) -> Vec<crate::media_harness::TestAsset> {
    let l = layout(models_dir);
    assets().map(|a| crate::media_harness::TestAsset { path: model_path(&l, a), bytes: a.bytes, url: crate::media_harness::mirror_path(a.url), seal: Some((l.base.clone(), a.name.to_string(), a.sha256.to_string())) }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_talk_file_comes_from_the_pinned_mirror_with_a_unique_name() {
        for asset in ASSETS {
            assert!(asset.url.contains("/egedursun/blackshard-models/resolve/19299ad77d2d543f004e152fe4f9cbccb05e3a0c/"), "{}", asset.name);
            assert!(asset.url.ends_with(asset.path) && asset.sha256.len() == 64 && asset.bytes > 0, "{}", asset.name);
        }
        let names: std::collections::HashSet<_> = ASSETS.iter().map(|a| a.name).collect();
        assert_eq!(names.len(), ASSETS.len(), "partial downloads would collide");
    }

    #[test]
    fn talk_engine_messages_exist_in_every_language() {
        for key in SPEC.texts.keys() {
            assert_ne!(crate::i18n::t(key), key, "{key}");
        }
        for key in ["core.talk.engine_missing", "core.talk.download_unverified", "core.talk.not_installed", "core.talk.no_face", "core.talk.photo_unreadable", "core.talk.audio_unreadable", "core.talk.memory", "core.talk.unknown_error"] {
            assert_ne!(crate::i18n::t(key), key, "{key}");
        }
    }
}

#[cfg(test)]
mod engine_tests {
    use super::*;
    use crate::media_harness::{block_on, engine_files, fake_uv, place_assets, ready_runtime, uv_calls, ManualClock, TempDir};

    const WORKER: &str = r#"import json, sys
print(json.dumps({'event': 'ready'}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    if r.get('op') == 'shutdown':
        break
    rid = r['id']
    if r['op'] == 'benchmark':
        print(json.dumps({'event': 'done', 'id': rid, 'ms_per_frame': -1}), flush=True)
    elif r['op'] == 'speak':
        if 'noface' in r['photo']:
            print(json.dumps({'event': 'error', 'id': rid, 'kind': 'no_face'}), flush=True)
            continue
        if 'silent' not in r['text']:
            open(r['output'], 'wb').write(b'mp4')
        print(json.dumps({'event': 'done', 'id': rid, 'frames': 25, 'emotion': r['chain_key'] or 'calm'}), flush=True)
    else:
        print(json.dumps({'event': 'done', 'id': rid}), flush=True)
"#;

    struct Rig {
        dir: TempDir,
        root: PathBuf,
        engine: Engine,
    }

    fn rig(installed: bool) -> Rig {
        let dir = TempDir::new("talk");
        let root = engine_files(&dir.join("resources"), "talk-engine", WORKER, &["ampixa_talkinghead/avatar.py"]);
        let models = dir.join("models");
        if installed {
            place_assets(&test_assets(&models));
            ready_runtime(&layout(&models), ".runtime.done", &root.join("requirements.txt"));
        }
        Rig { dir, root, engine: Engine::with_clock(&SPEC, std::sync::Arc::new(ManualClock::default())) }
    }

    mod integration {
        use super::*;

        #[test]
        fn speaking_needs_the_install_and_reports_the_emotion_and_length() {
            let r = rig(false);
            let models = r.dir.join("models");
            let out = r.dir.join("out.mp4");
            let photo = r.dir.join("face.jpg");
            assert!(matches!(speak_at(&r.root, &r.engine, &models, &photo, &photo, "hi", &out, None), Err(AppError::Validation(m)) if m == crate::t!("core.talk.not_installed")));
            assert!(matches!(benchmark_at(&r.root, &r.engine, &models), Err(AppError::Validation(_))));
            let parts = parts_at(Some(&r.root), &models);
            assert!(!parts.models_ready && !parts.runtime_ready && parts.engine_available && parts.required_bytes > parts.expected_bytes);
            let r = rig(true);
            let models = r.dir.join("models");
            assert!(ready_at(&r.root, &models));
            let spoken = speak_at(&r.root, &r.engine, &models, &photo, &photo, "hello", &out, Some(Chain { key: "joy", index: 2 })).unwrap();
            assert_eq!((spoken.emotion.as_str(), spoken.duration_ms), ("joy", 25 * FRAME_MS));
            assert!(matches!(speak_at(&r.root, &r.engine, &models, &photo, &photo, "silent", &r.dir.join("none.mp4"), None), Err(AppError::Model(_))), "a reply without a video is a failure");
            assert!(matches!(speak_at(&r.root, &r.engine, &models, &r.dir.join("noface.jpg"), &photo, "hi", &out, None), Err(AppError::Validation(m)) if m == crate::t!("core.talk.no_face")));
            assert!(matches!(benchmark_at(&r.root, &r.engine, &models), Err(AppError::Model(_))), "a nonsense speed is not stored");
            assert!(!benchmark_path(&layout(&models)).exists());
            let stale = Benchmark { ms_per_frame: 50.0, backend: "cpu".into(), stamp: "old".into() };
            fs::write(benchmark_path(&layout(&models)), serde_json::to_vec(&stale).unwrap()).unwrap();
            assert!(stored_benchmark(&layout(&models)).is_none(), "a benchmark from another runtime is measured again");
            r.engine.shutdown();
        }

        #[test]
        fn the_runtime_is_built_once_and_ffmpeg_is_found_inside_it() {
            let r = rig(false);
            let models = r.dir.join("models");
            let tools = r.dir.join("tools");
            let _seams = crate::seams::test::install(crate::seams::test::Seams::default());
            let uv = fake_uv(&tools, false);
            let transfer = std::sync::Arc::new(crate::fetch::Transfer::default());
            block_on(runtime_at(r.root.clone(), uv.clone(), models.clone(), std::sync::Arc::clone(&transfer))).unwrap();
            assert!(uv_calls(&tools)[0].starts_with("venv --python 3.11"));
            let calls = uv_calls(&tools).len();
            block_on(runtime_at(r.root.clone(), uv, models.clone(), transfer)).unwrap();
            assert_eq!(uv_calls(&tools).len(), calls, "a ready runtime is not rebuilt");
            assert_eq!(fs::read_to_string(kind_marker(&layout(&models))).unwrap(), "cpu");
            assert!(ffmpeg(&models).is_none());
            let site = if cfg!(windows) { layout(&models).env.join("Lib") } else { layout(&models).env.join("lib").join("python3.11") };
            let binaries = site.join("site-packages").join("imageio_ffmpeg").join("binaries");
            fs::create_dir_all(&binaries).unwrap();
            fs::write(binaries.join(if cfg!(windows) { "ffmpeg-win-x86_64-v7.1.exe" } else { "ffmpeg-macos-aarch64-v7.1" }), b"").unwrap();
            assert!(ffmpeg(&models).is_some_and(|p| p.starts_with(&binaries)));
            discard_partial(&models);
        }
    }
}
