use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Runtime};

use crate::error::{AppError, AppResult};
pub use crate::pyengine::Layout;
use crate::pyengine::{run_uv, Spec, Texts};

pub const INSTALL_EVENT: &str = "image://install-progress";
pub const PROGRESS_EVENT: &str = "image://progress";
pub const MODEL: &str = "z-image-turbo-bnb4";
pub const REVISION: &str = "46c16987e6b5ede9c1108441f79c2823038b86a1";
const CPU_RUNTIME_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const CUDA_RUNTIME_BYTES: u64 = 7 * 1024 * 1024 * 1024;

pub static SPEC: Spec = Spec {
    root_env: "BS_IMAGE_ROOT",
    threads_env: "BS_IMAGE_THREADS",
    ready_timeout: Duration::from_secs(300),
    job_timeout: Duration::from_secs(3600),
    idle_shutdown: crate::pyengine::ACTIVE_IDLE,
    private_torch_home: true,
    threads: crate::pyengine::worker_threads,
    low_priority: false,
    texts: Texts {
        app_dir_missing: "core.image.app_dir_missing",
        installer_missing: "core.image.installer_missing",
        installer_start_failed: "core.image.installer_start_failed",
        components_failed: "core.image.components_failed",
        cancelled: "core.image.cancelled",
        stopped: "core.image.stopped",
        start_failed: "core.image.start_failed",
        start_failed_detail: "core.image.start_failed_detail",
        stdin_failed: "core.image.stdin_failed",
        stdout_failed: "core.image.stdout_failed",
        busy: "core.image.busy",
        request_failed: "core.image.request_failed",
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
        concat!("https://huggingface.co/egedursun/blackshard-models/resolve/1673baa6c9eec70c502de06db339051379ddc03f/", $path)
    };
}

const ASSETS: &[Asset] = &[
    Asset {
        url: mirror!("z-image-turbo-bnb4/model_index.json"),
        name: "model_index-json",
        path: "z-image-turbo-bnb4/model_index.json",
        bytes: 457,
        sha256: "215479b57865bf9bddcd1a02bde92fe5eb47fed0e1b4b9b6b1369458f5417d43",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/scheduler/scheduler_config.json"),
        name: "scheduler-scheduler_config-json",
        path: "z-image-turbo-bnb4/scheduler/scheduler_config.json",
        bytes: 487,
        sha256: "ef6ae2f652e9f0cebe298f96fb3a374d47446fc3a2ef26e7d545dcae1fb33ef4",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/text_encoder/config.json"),
        name: "text_encoder-config-json",
        path: "z-image-turbo-bnb4/text_encoder/config.json",
        bytes: 2_379,
        sha256: "afa0fb36ebb19de8f6c65ef64752b714b91ae8c8318076855e8650dffac8f7cf",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/text_encoder/generation_config.json"),
        name: "text_encoder-generation_config-json",
        path: "z-image-turbo-bnb4/text_encoder/generation_config.json",
        bytes: 166,
        sha256: "86bfbbf9a2dd44263a137f785aac1285ffa31cecd7ba078624b593ec291c6586",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/text_encoder/model.safetensors"),
        name: "text_encoder-model-safetensors",
        path: "z-image-turbo-bnb4/text_encoder/model.safetensors",
        bytes: 3_324_205_698,
        sha256: "009b9b6cae0991b184986f646c26d11766b3548b1b98c49c7371d00072f89df9",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/tokenizer/added_tokens.json"),
        name: "tokenizer-added_tokens-json",
        path: "z-image-turbo-bnb4/tokenizer/added_tokens.json",
        bytes: 707,
        sha256: "c0284b582e14987fbd3d5a2cb2bd139084371ed9acbae488829a1c900833c680",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/tokenizer/chat_template.jinja"),
        name: "tokenizer-chat_template-jinja",
        path: "z-image-turbo-bnb4/tokenizer/chat_template.jinja",
        bytes: 4_168,
        sha256: "a55ee1b1660128b7098723e0abcd92caa0788061051c62d51cbe87d9cf1974d8",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/tokenizer/merges.txt"),
        name: "tokenizer-merges-txt",
        path: "z-image-turbo-bnb4/tokenizer/merges.txt",
        bytes: 1_671_853,
        sha256: "8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/tokenizer/special_tokens_map.json"),
        name: "tokenizer-special_tokens_map-json",
        path: "z-image-turbo-bnb4/tokenizer/special_tokens_map.json",
        bytes: 613,
        sha256: "76862e765266b85aa9459767e33cbaf13970f327a0e88d1c65846c2ddd3a1ecd",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/tokenizer/tokenizer_config.json"),
        name: "tokenizer-tokenizer_config-json",
        path: "z-image-turbo-bnb4/tokenizer/tokenizer_config.json",
        bytes: 5_404,
        sha256: "443bfa629eb16387a12edbf92a76f6a6f10b2af3b53d87ba1550adfcf45f7fa0",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/tokenizer/vocab.json"),
        name: "tokenizer-vocab-json",
        path: "z-image-turbo-bnb4/tokenizer/vocab.json",
        bytes: 3_383_407,
        sha256: "87a257b04b17642a0688c98cd1df89c398bda4fee532d6f88b38a659ecb4ac8d",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/transformer/config.json"),
        name: "transformer-config-json",
        path: "z-image-turbo-bnb4/transformer/config.json",
        bytes: 1_294,
        sha256: "f1dce289f37aabc4f3e4e821d0791ced62f457b05c0ffc3937df094ea83c3317",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/transformer/diffusion_pytorch_model.safetensors"),
        name: "transformer-diffusion_pytorch_model-safetensors",
        path: "z-image-turbo-bnb4/transformer/diffusion_pytorch_model.safetensors",
        bytes: 3_288_151_472,
        sha256: "95a994771b68d5880b156414a2577e05307f2080d7f42765d76f362ae60dd89a",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/vae/config.json"),
        name: "vae-config-json",
        path: "z-image-turbo-bnb4/vae/config.json",
        bytes: 936,
        sha256: "14bc3bdb7efc6a3c2d5ea1a16141ee7dc505847e7ca9937447416b738c85791e",
    },
    Asset {
        url: mirror!("z-image-turbo-bnb4/vae/diffusion_pytorch_model.safetensors"),
        name: "vae-diffusion_pytorch_model-safetensors",
        path: "z-image-turbo-bnb4/vae/diffusion_pytorch_model.safetensors",
        bytes: 167_666_902,
        sha256: "f5b59a26851551b67ae1fe58d32e76486e1e812def4696a4bea97f16604d40a3",
    },
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageStatus {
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
pub struct DrawProgress {
    pub job: String,
    pub stage: String,
    pub progress: f64,
}

pub fn layout(models_dir: &Path) -> Layout {
    Layout::new(models_dir, "image")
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
    let dir = crate::seams::resource_dir(app)?.join("image-engine");
    dir.join("engine").join("worker.py").is_file().then_some(dir)
}

pub fn nvidia() -> bool {
    static FOUND: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *FOUND.get_or_init(detect_nvidia)
}

fn detect_nvidia() -> bool {
    if cfg!(target_os = "macos") {
        return false;
    }
    let mut command = Command::new("nvidia-smi");
    command.arg("-L").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    command.status().map(|s| s.success()).unwrap_or(false)
}

pub fn accelerator() -> &'static str {
    if cfg!(target_os = "macos") {
        "mps"
    } else if nvidia() {
        "cuda"
    } else {
        "cpu"
    }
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

pub fn ready<R: Runtime>(app: &AppHandle<R>, models_dir: &Path) -> bool {
    let l = layout(models_dir);
    let engine = engine_dir(app);
    supported() && ASSETS.iter().all(|a| asset_done(&l, a)) && runtime_ready(&l, engine.as_deref(), cuda_marked(&l))
}

fn cuda_marked(l: &Layout) -> bool {
    fs::read_to_string(l.base.join(".runtime.kind")).map(|k| k.trim() == "cuda").unwrap_or(false)
}

pub fn status<R: Runtime>(app: &AppHandle<R>, models_dir: &Path, installing: bool) -> ImageStatus {
    let l = layout(models_dir);
    let engine = engine_dir(app);
    let models_ready = ASSETS.iter().all(|a| asset_done(&l, a));
    let installed_kind = cuda_marked(&l);
    let runtime_ready = runtime_ready(&l, engine.as_deref(), installed_kind);
    let accelerator = if runtime_ready { if cfg!(target_os = "macos") { "mps" } else if installed_kind { "cuda" } else { "cpu" } } else { accelerator() };
    ImageStatus {
        supported: supported(),
        ready: supported() && models_ready && runtime_ready && engine.is_some(),
        models_ready,
        runtime_ready,
        installing,
        engine_available: engine.is_some() && uv_path().is_ok(),
        downloaded_bytes: downloaded_bytes(&l),
        expected_bytes: expected_bytes(),
        required_bytes: required_bytes(&l, runtime_ready, accelerator == "cuda"),
        free_bytes: crate::fetch::free_space(models_dir),
        accelerator: accelerator.into(),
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
        return Err(AppError::Model(crate::t!("core.image.unsupported")));
    }
    let engine = engine_dir(&app).ok_or_else(|| AppError::Model(crate::t!("core.image.engine_missing")))?;
    let uv = uv_path()?;
    let l = layout(&models_dir);
    let cuda = accelerator() == "cuda";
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
                AppError::Validation(_) => AppError::Model(crate::t!("core.image.download_unverified")),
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
            AppError::Validation(_) => AppError::Model(crate::t!("core.image.download_unverified")),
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
pub struct Drawn {
    pub width: i64,
    pub height: i64,
    pub steps: i64,
    pub bytes: i64,
}

pub struct Request<'a> {
    pub prompt: &'a str,
    pub width: u32,
    pub height: u32,
    pub seed: u64,
    pub output: &'a Path,
}

pub fn draw<R: Runtime>(app: &AppHandle<R>, profile: &str, engine: &Engine, models_dir: &Path, job: &str, request: &Request<'_>) -> AppResult<Drawn> {
    if !ready(app, models_dir) {
        return Err(AppError::Validation(crate::t!("core.image.not_installed")));
    }
    let engine_root = engine_dir(app).ok_or_else(|| AppError::Model(crate::t!("core.image.engine_missing")))?;
    let l = layout(models_dir);
    let log = l.base.join("engine.log");
    let body = json!({
        "op": "draw",
        "prompt": request.prompt,
        "width": request.width,
        "height": request.height,
        "seed": request.seed,
        "output": request.output.to_string_lossy(),
    });
    let _ = fs::remove_file(request.output);
    engine.arm();
    let reply = engine.run(&l, &engine_root, &log, body, |stage, value| {
        crate::alerts::emit_for(app, profile, PROGRESS_EVENT, DrawProgress { job: job.to_string(), stage: stage.to_string(), progress: value });
    })?;
    let bytes = fs::metadata(request.output).map(|m| m.len() as i64).unwrap_or(0);
    if bytes == 0 {
        return Err(AppError::Model(crate::t!("core.image.engine_error", detail = crate::t!("core.image.unknown_error"))));
    }
    let number = |k: &str| reply.get(k).and_then(Value::as_i64).unwrap_or(0);
    Ok(Drawn { width: number("width"), height: number("height"), steps: number("steps"), bytes })
}

fn engine_error(kind: &str, reply: &Value) -> AppError {
    match kind {
        "memory" => AppError::Model(crate::t!("core.image.memory")),
        "bad_request" => AppError::Validation(crate::t!("core.image.bad_request", detail = reply.get("message").and_then(Value::as_str).unwrap_or(""))),
        _ => {
            let unknown = crate::t!("core.image.unknown_error");
            let message = reply.get("message").and_then(Value::as_str).unwrap_or("");
            AppError::Model(crate::t!("core.image.engine_error", detail = message.lines().next().filter(|l| !l.is_empty()).unwrap_or(&unknown)))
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
    fn every_model_file_comes_from_the_pinned_mirror_with_a_unique_name() {
        for asset in ASSETS {
            assert!(asset.url.contains("/egedursun/blackshard-models/resolve/1673baa6c9eec70c502de06db339051379ddc03f/z-image-turbo-bnb4/"), "{}", asset.name);
            assert!(asset.url.ends_with(asset.path) && asset.sha256.len() == 64 && asset.bytes > 0, "{}", asset.name);
        }
        let names: std::collections::HashSet<_> = ASSETS.iter().map(|a| a.name).collect();
        assert_eq!(names.len(), ASSETS.len(), "partial downloads would collide");
        assert!(expected_bytes() > 6_000_000_000);
    }
}

#[cfg(test)]
mod engine_tests {
    use super::*;
    use crate::media_harness::{direct_install_rejects_tampering, engine_files, fake_uv, seams_for, uv_calls, FileServer, ManualClock, TempDir};

    const WORKER: &str = r#"import json, sys
print(json.dumps({'event': 'ready'}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    if r.get('op') == 'shutdown':
        break
    rid = r['id']
    if 'huge' in r['prompt']:
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'memory'}), flush=True)
        continue
    if 'nothing' in r['prompt']:
        print(json.dumps({'event': 'done', 'id': rid}), flush=True)
        continue
    print(json.dumps({'event': 'progress', 'id': rid, 'stage': 'denoise', 'progress': 0.5}), flush=True)
    open(r['output'], 'wb').write(b'\x89PNG' + b'0' * 60)
    print(json.dumps({'event': 'done', 'id': rid, 'width': r['width'], 'height': r['height'], 'steps': 8}), flush=True)
"#;

    mod integration {
        use super::*;

        #[test]
        fn a_drawing_is_installed_made_and_removed() {
            let resources = TempDir::new("image-res");
            let tools = TempDir::new("image-uv");
            let models = TempDir::new("image-models");
            let server = FileServer::start();
            let _seams = seams_for(resources.path(), Some(tools.path()), Some(&server));
            let app = tauri::test::mock_app();
            let handle = app.handle().clone();
            let engine = Engine::with_clock(&SPEC, std::sync::Arc::new(ManualClock::default()));
            let out = models.join("a.png");
            let request = |prompt: &'static str| Request { prompt, width: 512, height: 768, seed: 7, output: &out };
            assert!(matches!(draw(&handle, "profil", &engine, models.path(), "j", &request("cat")), Err(AppError::Validation(m)) if m == crate::t!("core.image.not_installed")));
            assert!(!status(&handle, models.path(), false).ready);
            assert!(matches!(crate::media_harness::block_on(install(handle.clone(), models.path().to_path_buf(), Default::default())), Err(AppError::Model(m)) if m == crate::t!("core.image.engine_missing")));
            engine_files(resources.path(), "image-engine", WORKER, &[]);
            fake_uv(tools.path(), false);
            let transfer = std::sync::Arc::new(crate::fetch::Transfer::default());
            direct_install_rejects_tampering(&server, &test_assets(models.path()), &crate::t!("core.image.download_unverified"), || install(handle.clone(), models.path().to_path_buf(), std::sync::Arc::clone(&transfer)));
            assert!(uv_calls(tools.path())[0].starts_with("venv --python 3.12"));
            let ready = status(&handle, models.path(), false);
            assert!(ready.ready && ready.runtime_ready && ready.required_bytes == 0, "{ready:?}");
            let drawn = draw(&handle, "profil", &engine, models.path(), "j", &request("a cat on a roof")).unwrap();
            assert_eq!((drawn.width, drawn.height, drawn.steps, drawn.bytes), (512, 768, 8, 64));
            assert!(matches!(draw(&handle, "profil", &engine, models.path(), "j", &request("huge mural")), Err(AppError::Model(m)) if m == crate::t!("core.image.memory")));
            assert!(matches!(draw(&handle, "profil", &engine, models.path(), "j", &request("draw nothing")), Err(AppError::Model(_))), "an old file at the output path does not count as a new drawing");
            remove(&engine, models.path()).unwrap();
            assert!(!layout(models.path()).base.exists());
            assert!(!status(&handle, models.path(), false).models_ready);
        }
    }
}
