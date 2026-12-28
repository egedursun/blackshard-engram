use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Runtime};

use crate::error::{AppError, AppResult};
pub use crate::pyengine::Layout;
use crate::pyengine::{run_uv, Spec, Texts};

pub const INSTALL_EVENT: &str = "music://install-progress";
pub const PROGRESS_EVENT: &str = "music://progress";
pub const MODEL: &str = "ace-step-1.5";
pub const REVISION: &str = "4dd08792cb0b1ac5f35a3094a7e3667e57a9537a";
pub const RECOMMENDED_MEMORY: u64 = 24 * 1024 * 1024 * 1024;
pub const MAX_LINES: usize = 400;
pub const MAX_LINE_CHARS: usize = 300;
const LINE_SLACK_MS: i64 = 1_000;
const CPU_RUNTIME_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const CUDA_RUNTIME_BYTES: u64 = 7 * 1024 * 1024 * 1024;

pub static SPEC: Spec = Spec {
    root_env: "BS_MUSIC_ROOT",
    threads_env: "BS_MUSIC_THREADS",
    ready_timeout: Duration::from_secs(300),
    job_timeout: Duration::from_secs(3 * 3600),
    idle_shutdown: crate::pyengine::ACTIVE_IDLE,
    private_torch_home: true,
    threads: crate::pyengine::worker_threads,
    low_priority: false,
    texts: Texts {
        app_dir_missing: "core.music.app_dir_missing",
        installer_missing: "core.music.installer_missing",
        installer_start_failed: "core.music.installer_start_failed",
        components_failed: "core.music.components_failed",
        cancelled: "core.music.cancelled",
        stopped: "core.music.stopped",
        start_failed: "core.music.start_failed",
        start_failed_detail: "core.music.start_failed_detail",
        stdin_failed: "core.music.stdin_failed",
        stdout_failed: "core.music.stdout_failed",
        busy: "core.music.busy",
        request_failed: "core.music.request_failed",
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
        concat!("https://huggingface.co/egedursun/blackshard-models/resolve/4dd08792cb0b1ac5f35a3094a7e3667e57a9537a/", $path)
    };
}

const ASSETS: &[Asset] = &[
    Asset {
        url: mirror!("ace-step-1.5/LICENSE"),
        name: "ace-LICENSE",
        path: "ace-step-1.5/LICENSE",
        bytes: 1_064,
        sha256: "05a6bce42a62636d2cfb24139cc008b6b899754e244175814bb5dd2f4a485357",
    },
    Asset {
        url: mirror!("ace-step-1.5/Qwen3-Embedding-0.6B/added_tokens.json"),
        name: "ace-Qwen3-Embedding-0-6B-added_tokens-json",
        path: "ace-step-1.5/Qwen3-Embedding-0.6B/added_tokens.json",
        bytes: 707,
        sha256: "c0284b582e14987fbd3d5a2cb2bd139084371ed9acbae488829a1c900833c680",
    },
    Asset {
        url: mirror!("ace-step-1.5/Qwen3-Embedding-0.6B/chat_template.jinja"),
        name: "ace-Qwen3-Embedding-0-6B-chat_template-jinja",
        path: "ace-step-1.5/Qwen3-Embedding-0.6B/chat_template.jinja",
        bytes: 4_116,
        sha256: "87a2728cb8dc9fe424d624542f6060ec05a1d285ebbec578bb078900e33396b5",
    },
    Asset {
        url: mirror!("ace-step-1.5/Qwen3-Embedding-0.6B/config.json"),
        name: "ace-Qwen3-Embedding-0-6B-config-json",
        path: "ace-step-1.5/Qwen3-Embedding-0.6B/config.json",
        bytes: 1_359,
        sha256: "bb23c1607cfe059a58d8f0196cf1cebb52082b1056b8e358a579da80a5759420",
    },
    Asset {
        url: mirror!("ace-step-1.5/Qwen3-Embedding-0.6B/merges.txt"),
        name: "ace-Qwen3-Embedding-0-6B-merges-txt",
        path: "ace-step-1.5/Qwen3-Embedding-0.6B/merges.txt",
        bytes: 1_671_853,
        sha256: "8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5",
    },
    Asset {
        url: mirror!("ace-step-1.5/Qwen3-Embedding-0.6B/model.safetensors"),
        name: "ace-Qwen3-Embedding-0-6B-model-safetensors",
        path: "ace-step-1.5/Qwen3-Embedding-0.6B/model.safetensors",
        bytes: 1_191_586_416,
        sha256: "0437e45c94563b09e13cb7a64478fc406947a93cb34a7e05870fc8dcd48e23fd",
    },
    Asset {
        url: mirror!("ace-step-1.5/Qwen3-Embedding-0.6B/special_tokens_map.json"),
        name: "ace-Qwen3-Embedding-0-6B-special_tokens_map-json",
        path: "ace-step-1.5/Qwen3-Embedding-0.6B/special_tokens_map.json",
        bytes: 613,
        sha256: "76862e765266b85aa9459767e33cbaf13970f327a0e88d1c65846c2ddd3a1ecd",
    },
    Asset {
        url: mirror!("ace-step-1.5/Qwen3-Embedding-0.6B/tokenizer.json"),
        name: "ace-Qwen3-Embedding-0-6B-tokenizer-json",
        path: "ace-step-1.5/Qwen3-Embedding-0.6B/tokenizer.json",
        bytes: 11_423_705,
        sha256: "def76fb086971c7867b829c23a26261e38d9d74e02139253b38aeb9df8b4b50a",
    },
    Asset {
        url: mirror!("ace-step-1.5/Qwen3-Embedding-0.6B/tokenizer_config.json"),
        name: "ace-Qwen3-Embedding-0-6B-tokenizer_config-json",
        path: "ace-step-1.5/Qwen3-Embedding-0.6B/tokenizer_config.json",
        bytes: 5_404,
        sha256: "443bfa629eb16387a12edbf92a76f6a6f10b2af3b53d87ba1550adfcf45f7fa0",
    },
    Asset {
        url: mirror!("ace-step-1.5/Qwen3-Embedding-0.6B/vocab.json"),
        name: "ace-Qwen3-Embedding-0-6B-vocab-json",
        path: "ace-step-1.5/Qwen3-Embedding-0.6B/vocab.json",
        bytes: 2_776_833,
        sha256: "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-5Hz-lm-1.7B/added_tokens.json"),
        name: "ace-acestep-5Hz-lm-1-7B-added_tokens-json",
        path: "ace-step-1.5/acestep-5Hz-lm-1.7B/added_tokens.json",
        bytes: 2_217_787,
        sha256: "db08b66a515fb5d6acca0b3492d25bb44e0deda6241fc1113ac0679d40558c48",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-5Hz-lm-1.7B/chat_template.jinja"),
        name: "ace-acestep-5Hz-lm-1-7B-chat_template-jinja",
        path: "ace-step-1.5/acestep-5Hz-lm-1.7B/chat_template.jinja",
        bytes: 4_168,
        sha256: "a55ee1b1660128b7098723e0abcd92caa0788061051c62d51cbe87d9cf1974d8",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-5Hz-lm-1.7B/config.json"),
        name: "ace-acestep-5Hz-lm-1-7B-config-json",
        path: "ace-step-1.5/acestep-5Hz-lm-1.7B/config.json",
        bytes: 1_385,
        sha256: "73515ca4bfd86a5b56f28bf680311d1911e159c85d7f7ceb2188e310007c9010",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-5Hz-lm-1.7B/merges.txt"),
        name: "ace-acestep-5Hz-lm-1-7B-merges-txt",
        path: "ace-step-1.5/acestep-5Hz-lm-1.7B/merges.txt",
        bytes: 1_671_853,
        sha256: "8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-5Hz-lm-1.7B/model.safetensors"),
        name: "ace-acestep-5Hz-lm-1-7B-model-safetensors",
        path: "ace-step-1.5/acestep-5Hz-lm-1.7B/model.safetensors",
        bytes: 3_708_521_528,
        sha256: "f161689da73e5ecefa28ff780d51c2d92a00f056d021d7933c779ed5c6cd7db8",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-5Hz-lm-1.7B/special_tokens_map.json"),
        name: "ace-acestep-5Hz-lm-1-7B-special_tokens_map-json",
        path: "ace-step-1.5/acestep-5Hz-lm-1.7B/special_tokens_map.json",
        bytes: 1_824_199,
        sha256: "76e233bfc357b0b03d7b6e6ba8e799244f358552575a7cdadb78d3d19106b298",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-5Hz-lm-1.7B/tokenizer.json"),
        name: "ace-acestep-5Hz-lm-1-7B-tokenizer-json",
        path: "ace-step-1.5/acestep-5Hz-lm-1.7B/tokenizer.json",
        bytes: 24_321_939,
        sha256: "35af56c3f5cb3ea2cc578aa28a8937770981d504f183ac5c8c38baf4bbd4af4d",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-5Hz-lm-1.7B/tokenizer_config.json"),
        name: "ace-acestep-5Hz-lm-1-7B-tokenizer_config-json",
        path: "ace-step-1.5/acestep-5Hz-lm-1.7B/tokenizer_config.json",
        bytes: 14_072_925,
        sha256: "6cd70cdd89425971794f5235562edcc608b0629a6c4686ae51a8b8c8b8ba5e95",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-5Hz-lm-1.7B/vocab.json"),
        name: "ace-acestep-5Hz-lm-1-7B-vocab-json",
        path: "ace-step-1.5/acestep-5Hz-lm-1.7B/vocab.json",
        bytes: 2_776_833,
        sha256: "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-v15-turbo/config.json"),
        name: "ace-acestep-v15-turbo-config-json",
        path: "ace-step-1.5/acestep-v15-turbo/config.json",
        bytes: 1_968,
        sha256: "74745ff704ea49164c3d2d1c99fc0670f3fc635a869f0aec2d1311e6a52d400a",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-v15-turbo/configuration_acestep_v15.py"),
        name: "ace-acestep-v15-turbo-configuration_acestep_v15-py",
        path: "ace-step-1.5/acestep-v15-turbo/configuration_acestep_v15.py",
        bytes: 212,
        sha256: "5f15aa79fe793bba3c00b6992dd193a269954950603d5031ecd7703b0fa69da1",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-v15-turbo/model.safetensors"),
        name: "ace-acestep-v15-turbo-model-safetensors",
        path: "ace-step-1.5/acestep-v15-turbo/model.safetensors",
        bytes: 4_787_825_604,
        sha256: "3f6e0797fad420a39bd33979eb6e840e30989e34a3794e843d23b60ec6e422d7",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-v15-turbo/modeling_acestep_v15_turbo.py"),
        name: "ace-acestep-v15-turbo-modeling_acestep_v15_turbo-py",
        path: "ace-step-1.5/acestep-v15-turbo/modeling_acestep_v15_turbo.py",
        bytes: 108_712,
        sha256: "71b22e01b490bd9e149e4c0c5da2e1f512126f3ab3316e0ae97779af84d19512",
    },
    Asset {
        url: mirror!("ace-step-1.5/acestep-v15-turbo/silence_latent.pt"),
        name: "ace-acestep-v15-turbo-silence_latent-pt",
        path: "ace-step-1.5/acestep-v15-turbo/silence_latent.pt",
        bytes: 3_841_215,
        sha256: "a778e9dd942f5e8b2c09c55370782d318834432b03dabbcdf70e6ed49ad6358b",
    },
    Asset {
        url: mirror!("ace-step-1.5/config.json"),
        name: "ace-config-json",
        path: "ace-step-1.5/config.json",
        bytes: 1_968,
        sha256: "74745ff704ea49164c3d2d1c99fc0670f3fc635a869f0aec2d1311e6a52d400a",
    },
    Asset {
        url: mirror!("ace-step-1.5/vae/config.json"),
        name: "ace-vae-config-json",
        path: "ace-step-1.5/vae/config.json",
        bytes: 425,
        sha256: "14e019904df567f26df750317a70e2bd08f9f8f3c40ff4a24c97d1cd3f20ccd2",
    },
    Asset {
        url: mirror!("ace-step-1.5/vae/diffusion_pytorch_model.safetensors"),
        name: "ace-vae-diffusion_pytorch_model-safetensors",
        path: "ace-step-1.5/vae/diffusion_pytorch_model.safetensors",
        bytes: 337_431_388,
        sha256: "da17edb604c40deaf09e9b24974e590d1ca83a374070e5d0884cfa4bed9a99b0",
    },
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicStatus {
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
    pub accelerator: String,
    pub memory_bytes: Option<u64>,
    pub recommended_memory_bytes: u64,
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
pub struct ComposeProgress {
    pub job: String,
    pub stage: String,
    pub progress: f64,
}

pub fn layout(models_dir: &Path) -> Layout {
    Layout::new(models_dir, "music")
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
    let dir = crate::seams::resource_dir(app)?.join("music-engine");
    (dir.join("engine").join("worker.py").is_file() && dir.join("ace-step").join("acestep").is_dir()).then_some(dir)
}

pub fn memory_bytes() -> Option<u64> {
    let mut system = sysinfo::System::new().ok()?;
    system.refresh_memory();
    Some(system.total_memory()).filter(|m| *m > 0)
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

fn runtime_ready(l: &Layout, engine: Option<&Path>, cuda: bool) -> bool {
    let Some(engine) = engine else { return false };
    l.python().is_file() && fs::read_to_string(runtime_marker(l)).map(|v| v.trim() == requirements_hash(engine, cuda)).unwrap_or(false)
}

fn downloaded_bytes(l: &Layout) -> u64 {
    ASSETS
        .iter()
        .map(|a| if asset_done(l, a) { a.bytes } else { crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes) })
        .sum()
}

fn required_bytes(l: &Layout, runtime_ready: bool, cuda: bool) -> u64 {
    let pending: u64 = ASSETS.iter().filter(|a| !asset_done(l, a)).map(|a| a.bytes - crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes)).sum();
    pending + if runtime_ready { 0 } else if cuda { CUDA_RUNTIME_BYTES } else { CPU_RUNTIME_BYTES }
}

pub fn discard_partial(models_dir: &Path) {
    let _ = fs::remove_dir_all(layout(models_dir).downloads);
}

pub fn supported() -> bool {
    !cfg!(all(target_os = "macos", target_arch = "x86_64"))
}

fn cuda_marked(l: &Layout) -> bool {
    fs::read_to_string(l.base.join(".runtime.kind")).map(|k| k.trim() == "cuda").unwrap_or(false)
}

pub fn ready<R: Runtime>(app: &AppHandle<R>, models_dir: &Path) -> bool {
    let l = layout(models_dir);
    let engine = engine_dir(app);
    supported() && ASSETS.iter().all(|a| asset_done(&l, a)) && runtime_ready(&l, engine.as_deref(), cuda_marked(&l))
}

pub fn status<R: Runtime>(app: &AppHandle<R>, models_dir: &Path, installing: bool) -> MusicStatus {
    let l = layout(models_dir);
    let engine = engine_dir(app);
    let models_ready = ASSETS.iter().all(|a| asset_done(&l, a));
    let installed_kind = cuda_marked(&l);
    let runtime_ready = runtime_ready(&l, engine.as_deref(), installed_kind);
    let accelerator = if runtime_ready { if cfg!(target_os = "macos") { "mps" } else if installed_kind { "cuda" } else { "cpu" } } else { crate::imagegen::accelerator() };
    MusicStatus {
        supported: supported(),
        ready: supported() && models_ready && runtime_ready && engine.is_some(),
        models_ready,
        runtime_ready,
        installing,
        engine_available: engine.is_some() && crate::pyengine::uv_path(&SPEC.texts).is_ok(),
        downloaded_bytes: downloaded_bytes(&l),
        expected_bytes: expected_bytes(),
        required_bytes: required_bytes(&l, runtime_ready, accelerator == "cuda"),
        free_bytes: crate::fetch::free_space(models_dir),
        accelerator: accelerator.into(),
        memory_bytes: memory_bytes(),
        recommended_memory_bytes: RECOMMENDED_MEMORY,
    }
}

fn emit_install<R: Runtime>(app: &AppHandle<R>, stage: &str, done: u64, total: u64) {
    crate::alerts::emit_global(app, INSTALL_EVENT, InstallProgress { stage: stage.into(), downloaded_bytes: done, total_bytes: total });
}

pub async fn install<R: Runtime>(app: AppHandle<R>, models_dir: PathBuf, transfer: std::sync::Arc<crate::fetch::Transfer>) -> AppResult<()> {
    if !supported() {
        return Err(AppError::Model(crate::t!("core.music.unsupported")));
    }
    let engine = engine_dir(&app).ok_or_else(|| AppError::Model(crate::t!("core.music.engine_missing")))?;
    let uv = crate::pyengine::uv_path(&SPEC.texts)?;
    let l = layout(&models_dir);
    let cuda = crate::imagegen::accelerator() == "cuda";
    fs::create_dir_all(&l.base)?;
    fs::create_dir_all(l.root.join("models"))?;
    let runtime_done = runtime_ready(&l, Some(&engine), cuda) && cuda_marked(&l) == cuda;
    crate::fetch::ensure_space(&models_dir, required_bytes(&l, runtime_done, cuda))?;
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
                AppError::Validation(_) => AppError::Model(crate::t!("core.music.download_unverified")),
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
            AppError::Validation(_) => AppError::Model(crate::t!("core.music.download_unverified")),
            other => other,
        })?;
    }
    if !runtime_done {
        emit_install(&app, "runtime", total, total);
        let env = l.env.to_string_lossy().into_owned();
        let list = requirements(&engine, cuda).to_string_lossy().into_owned();
        let layout_c = layout(&models_dir);
        let transfer_c = std::sync::Arc::clone(&transfer);
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            let _ = fs::remove_dir_all(&layout_c.env);
            run_uv(&uv, &layout_c, &["venv", "--python", "3.12", "--seed", "--quiet", &env], &transfer_c, &SPEC.texts)?;
            crate::pyengine::pip_install(&uv, &layout_c, Path::new(&list), &transfer_c, &SPEC.texts)
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
        fs::write(runtime_marker(&l), requirements_hash(&engine, cuda))?;
        fs::write(l.base.join(".runtime.kind"), if cuda { "cuda" } else { "cpu" })?;
        let _ = fs::remove_dir_all(&l.cache);
    }
    let _ = fs::remove_dir_all(&l.downloads);
    emit_install(&app, "done", total, total);
    Ok(())
}

pub fn remove(engine: &Engine, models_dir: &Path) -> AppResult<()> {
    engine.shutdown();
    let base = layout(models_dir).base;
    if base.exists() {
        fs::remove_dir_all(&base)?;
    }
    Ok(())
}

#[derive(Debug, Clone)]
pub struct Composed {
    pub duration_ms: i64,
    pub bpm: Option<i64>,
    pub keyscale: Option<String>,
    pub timesignature: Option<String>,
    pub bytes: i64,
    pub lines: Vec<LyricLine>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
}

pub fn lines_of(reply: &Value, duration_ms: i64) -> Vec<LyricLine> {
    let Some(items) = reply.get("lines").and_then(Value::as_array) else { return Vec::new() };
    if items.len() > MAX_LINES {
        return Vec::new();
    }
    let mut out: Vec<LyricLine> = Vec::with_capacity(items.len());
    for item in items {
        let text = item.get("text").and_then(Value::as_str).map(str::trim).unwrap_or_default();
        let (Some(start), Some(end)) = (item.get("start_ms").and_then(Value::as_i64), item.get("end_ms").and_then(Value::as_i64)) else { return Vec::new() };
        let tag = text.starts_with('[') && text.ends_with(']');
        if text.is_empty() || tag || start < 0 || end < start || start > duration_ms || end > duration_ms + LINE_SLACK_MS || out.last().is_some_and(|l| start < l.start_ms) {
            return Vec::new();
        }
        out.push(LyricLine { start_ms: start, end_ms: end.min(duration_ms), text: text.chars().take(MAX_LINE_CHARS).collect() });
    }
    out
}

pub struct Request<'a> {
    pub style: &'a str,
    pub lyrics: Option<&'a str>,
    pub language: Option<&'a str>,
    pub duration: Option<f64>,
    pub bpm: Option<i64>,
    pub keyscale: Option<&'a str>,
    pub timesignature: Option<&'a str>,
    pub reference: Option<&'a Path>,
    pub seed: u64,
    pub output: &'a Path,
}

pub fn compose<R: Runtime>(app: &AppHandle<R>, profile: &str, engine: &Engine, models_dir: &Path, job: &str, request: &Request<'_>) -> AppResult<Composed> {
    if !ready(app, models_dir) {
        return Err(AppError::Validation(crate::t!("core.music.not_installed")));
    }
    let engine_root = engine_dir(app).ok_or_else(|| AppError::Model(crate::t!("core.music.engine_missing")))?;
    let l = layout(models_dir);
    let log = l.base.join("engine.log");
    let body = json!({
        "op": "compose",
        "caption": request.style,
        "lyrics": request.lyrics.unwrap_or_default(),
        "instrumental": request.lyrics.is_none(),
        "language": request.language,
        "duration": request.duration,
        "bpm": request.bpm,
        "keyscale": request.keyscale,
        "timesignature": request.timesignature,
        "reference": request.reference.map(|p| p.to_string_lossy().into_owned()),
        "seed": request.seed,
        "output": request.output.to_string_lossy(),
    });
    let _ = fs::remove_file(request.output);
    engine.arm();
    let reply = engine.run(&l, &engine_root, &log, body, |stage, value| {
        crate::alerts::emit_for(app, profile, PROGRESS_EVENT, ComposeProgress { job: job.to_string(), stage: stage.to_string(), progress: value });
    })?;
    let bytes = fs::metadata(request.output).map(|m| m.len() as i64).unwrap_or(0);
    if bytes == 0 {
        return Err(AppError::Model(crate::t!("core.music.engine_error", detail = crate::t!("core.music.unknown_error"))));
    }
    let word = |k: &str| reply.get(k).and_then(Value::as_str).map(str::trim).filter(|v| !v.is_empty()).map(str::to_string);
    let seconds = reply.get("seconds").and_then(Value::as_f64).unwrap_or(0.0);
    let duration_ms = (seconds * 1000.0).round().max(1.0) as i64;
    Ok(Composed {
        duration_ms,
        lines: if request.lyrics.is_some() { lines_of(&reply, duration_ms) } else { Vec::new() },
        bpm: reply.get("bpm").and_then(Value::as_i64).filter(|b| *b > 0),
        keyscale: word("keyscale"),
        timesignature: word("timesignature"),
        bytes,
    })
}

fn engine_error(kind: &str, reply: &Value) -> AppError {
    match kind {
        "memory" => AppError::Model(crate::t!("core.music.memory")),
        "bad_request" => AppError::Validation(crate::t!("core.music.bad_request", detail = reply.get("message").and_then(Value::as_str).unwrap_or(""))),
        _ => {
            let unknown = crate::t!("core.music.unknown_error");
            let message = reply.get("message").and_then(Value::as_str).unwrap_or("");
            AppError::Model(crate::t!("core.music.engine_error", detail = message.lines().next().filter(|l| !l.is_empty()).unwrap_or(&unknown)))
        }
    }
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
    fn every_music_file_comes_from_the_pinned_mirror_with_a_unique_name() {
        for asset in ASSETS {
            assert!(asset.url.contains("/egedursun/blackshard-models/resolve/4dd08792cb0b1ac5f35a3094a7e3667e57a9537a/ace-step-1.5/"), "{}", asset.name);
            assert!(asset.url.ends_with(asset.path) && asset.sha256.len() == 64 && asset.bytes > 0, "{}", asset.name);
        }
        let names: std::collections::HashSet<_> = ASSETS.iter().map(|a| a.name).collect();
        assert_eq!(names.len(), ASSETS.len(), "partial downloads would collide");
        assert!(expected_bytes() > 10_000_000_000);
    }

    #[test]
    fn sung_lines_are_kept_only_when_every_line_is_timed_in_order_inside_the_song() {
        let line = |a: i64, b: i64, t: &str| json!({ "start_ms": a, "end_ms": b, "text": t });
        let good = json!({ "lines": [line(0, 2_000, " Deniz "), line(2_000, 5_000, "kenarında"), line(9_000, 10_400, "yaz")] });
        assert_eq!(
            lines_of(&good, 10_000),
            vec![LyricLine { start_ms: 0, end_ms: 2_000, text: "Deniz".into() }, LyricLine { start_ms: 2_000, end_ms: 5_000, text: "kenarında".into() }, LyricLine { start_ms: 9_000, end_ms: 10_000, text: "yaz".into() }],
            "a last line a little past the end is held to the song's length"
        );
        for bad in [
            json!({ "lines": [line(3_000, 4_000, "b"), line(1_000, 2_000, "a")] }),
            json!({ "lines": [line(1_000, 500, "a")] }),
            json!({ "lines": [line(-1, 500, "a")] }),
            json!({ "lines": [line(0, 500, "  ")] }),
            json!({ "lines": [line(0, 500, "[Chorus]")] }),
            json!({ "lines": [line(0, 12_000, "a")] }),
            json!({ "lines": [{ "start_ms": 0, "text": "a" }] }),
            json!({ "lines": "[00:01.00]a" }),
            json!({}),
        ] {
            assert!(lines_of(&bad, 10_000).is_empty(), "{bad}");
        }
        let many: Vec<Value> = (0..=MAX_LINES as i64).map(|i| line(i, i, "a")).collect();
        assert!(lines_of(&json!({ "lines": many }), 10_000).is_empty());
        let long = "a".repeat(MAX_LINE_CHARS + 50);
        assert_eq!(lines_of(&json!({ "lines": [line(0, 1, &long)] }), 10).first().map(|l| l.text.chars().count()), Some(MAX_LINE_CHARS));
    }
}

#[cfg(test)]
mod engine_tests {
    use super::*;
    use crate::media_harness::{direct_install_rejects_tampering, engine_files, fake_uv, seams_for, FileServer, ManualClock, TempDir};

    const WORKER: &str = r#"import json, sys
print(json.dumps({'event': 'ready'}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    if r.get('op') == 'shutdown':
        break
    rid = r['id']
    if r['caption'] == 'bad':
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'bad_request', 'message': 'no style'}), flush=True)
        continue
    if r['caption'] == 'broken':
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'runtime', 'message': 'decoder failed\nstack'}), flush=True)
        continue
    open(r['output'], 'wb').write(b'RIFF' + b'0' * 40)
    lines = [] if r['instrumental'] else [{'start_ms': 1500, 'end_ms': 4200, 'text': ' la la '}]
    print(json.dumps({'event': 'done', 'id': rid, 'seconds': 31.25 if r['instrumental'] else 12.0, 'bpm': r['bpm'] or 0, 'keyscale': ' C major ', 'timesignature': '', 'lines': lines}), flush=True)
"#;

    mod integration {
        use super::*;

        #[test]
        fn a_song_is_installed_composed_and_its_metadata_cleaned() {
            let resources = TempDir::new("music-res");
            let tools = TempDir::new("music-uv");
            let models = TempDir::new("music-models");
            let server = FileServer::start();
            let _seams = seams_for(resources.path(), Some(tools.path()), Some(&server));
            let app = tauri::test::mock_app();
            let handle = app.handle().clone();
            let engine = Engine::with_clock(&SPEC, std::sync::Arc::new(ManualClock::default()));
            let out = models.join("song.wav");
            let request = |style: &'static str, lyrics: Option<&'static str>, bpm: Option<i64>| Request { style, lyrics, language: Some("en"), duration: Some(30.0), bpm, keyscale: None, timesignature: None, reference: None, seed: 1, output: &out };
            assert!(matches!(compose(&handle, "profil", &engine, models.path(), "j", &request("jazz", None, None)), Err(AppError::Validation(m)) if m == crate::t!("core.music.not_installed")));
            engine_files(resources.path(), "music-engine", WORKER, &["ace-step/acestep/__init__.py"]);
            fake_uv(tools.path(), false);
            let transfer = std::sync::Arc::new(crate::fetch::Transfer::default());
            direct_install_rejects_tampering(&server, &test_assets(models.path()), &crate::t!("core.music.download_unverified"), || install(handle.clone(), models.path().to_path_buf(), std::sync::Arc::clone(&transfer)));
            let st = status(&handle, models.path(), true);
            assert!(st.ready && st.installing && st.recommended_memory_bytes > 0, "{st:?}");
            let song = compose(&handle, "profil", &engine, models.path(), "j", &request("jazz", None, Some(120))).unwrap();
            assert_eq!((song.duration_ms, song.bpm, song.keyscale.as_deref(), song.timesignature.as_deref(), song.bytes), (31_250, Some(120), Some("C major"), None, 44));
            let sung = compose(&handle, "profil", &engine, models.path(), "j", &request("pop", Some("la la"), None)).unwrap();
            assert_eq!((sung.duration_ms, sung.bpm), (12_000, None), "a zero tempo is unknown");
            assert_eq!(sung.lines, vec![LyricLine { start_ms: 1500, end_ms: 4200, text: "la la".into() }], "the sung lines come back with their times");
            assert!(song.lines.is_empty(), "an instrumental has no lines");
            assert!(matches!(compose(&handle, "profil", &engine, models.path(), "j", &request("bad", None, None)), Err(AppError::Validation(m)) if m == crate::t!("core.music.bad_request", detail = "no style")));
            let Err(AppError::Model(message)) = compose(&handle, "profil", &engine, models.path(), "j", &request("broken", None, None)) else { panic!("an engine failure is a model error") };
            assert!(message.contains("decoder failed") && !message.contains("stack"));
            remove(&engine, models.path()).unwrap();
            assert!(!status(&handle, models.path(), false).models_ready);
        }
    }
}
