use std::fs::{self, File};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{AppError, AppResult};

pub const INSTALL_EVENT: &str = "face://install-progress";
pub const PROGRESS_EVENT: &str = "face://progress";
const ENGINE_VERSION: &str = "1";
const READY_TIMEOUT: Duration = Duration::from_secs(300);
const JOB_TIMEOUT: Duration = Duration::from_secs(1800);
const IDLE_SHUTDOWN: Duration = Duration::from_secs(600);

#[derive(Clone, Copy)]
enum Placement {
    Extract(&'static str),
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
        url: "https://huggingface.co/3DAIGC/LAM-20K/resolve/a710cd3c40c86ffe3fc572e895ed12f3ead47289/config.json",
        name: "lam-config.json",
        bytes: 1_109,
        sha256: "f05d2fffa9c5a617539f21dd2a77b6b5effc18a83e455c695935b81cf2a8b0db",
        placement: Placement::File("lam/model_zoo/lam_models/releases/lam/lam-20k/step_045500/config.json"),
    },
    Asset {
        url: "https://huggingface.co/3DAIGC/LAM_audio2exp/resolve/0fe5f4dbb283ec7d9c01688681e6e4b6ac314858/LAM_audio2exp_assets.tar",
        name: "LAM_audio2exp_assets.tar",
        bytes: 32_798_496,
        sha256: "f5759f080ec1352d454d88d5a32f09c0fc8aeaf50b9ac1fd9c34a4acd82acfa1",
        placement: Placement::Extract("a2e"),
    },
    Asset {
        url: "https://huggingface.co/3DAIGC/LAM-assets/resolve/284d3198e8a89cefba386ef83cb5f19034ff3910/LAM_human_model.tar",
        name: "LAM_human_model.tar",
        bytes: 122_787_840,
        sha256: "f8a1e10301937ac9d6169bf46d1bb9a1e73725a31e380f67d5fca3f12f92ef24",
        placement: Placement::Extract("lam"),
    },
    Asset {
        url: "https://huggingface.co/3DAIGC/LAM_audio2exp/resolve/0fe5f4dbb283ec7d9c01688681e6e4b6ac314858/LAM_audio2exp_streaming.tar",
        name: "LAM_audio2exp_streaming.tar",
        bytes: 373_377_643,
        sha256: "0877f419b1b7b6856479b743b71625ad478f97434404e91288f9f0d6d516b97a",
        placement: Placement::Extract("a2e"),
    },
    Asset {
        url: "https://huggingface.co/3DAIGC/LAM-assets/resolve/284d3198e8a89cefba386ef83cb5f19034ff3910/thirdparty_models.tar",
        name: "thirdparty_models.tar",
        bytes: 969_072_640,
        sha256: "2ac5eba7c1abca0ab6c682ad900ddb8819b713506043b04874599c82572931c8",
        placement: Placement::Extract("lam"),
    },
    Asset {
        url: "https://huggingface.co/3DAIGC/LAM-20K/resolve/a710cd3c40c86ffe3fc572e895ed12f3ead47289/model.safetensors",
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

pub struct Layout {
    pub base: PathBuf,
    pub downloads: PathBuf,
    pub root: PathBuf,
    pub env: PathBuf,
    pub python_store: PathBuf,
    pub cache: PathBuf,
}

pub fn layout(models_dir: &Path) -> Layout {
    let base = models_dir.join("face");
    Layout {
        downloads: base.join("downloads"),
        root: base.join("root"),
        env: base.join("env"),
        python_store: base.join("python"),
        cache: base.join("uv-cache"),
        base,
    }
}

fn expected_bytes() -> u64 {
    ASSETS.iter().map(|a| a.bytes).sum()
}

fn marker(dir: &Path, name: &str) -> PathBuf {
    dir.join(format!(".{name}.done"))
}

fn asset_done(l: &Layout, asset: &Asset) -> bool {
    marker(&l.base, asset.name).is_file()
}

pub fn engine_dir(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().resource_dir().ok()?.join("face-engine");
    dir.join("engine").join("worker.py").is_file().then_some(dir)
}

pub fn uv_path() -> AppResult<PathBuf> {
    let exe = std::env::current_exe()?;
    let dir = exe.parent().ok_or_else(|| AppError::Internal(crate::t!("core.face.app_dir_missing")))?;
    let candidate = dir.join(if cfg!(windows) { "uv.exe" } else { "uv" });
    if candidate.is_file() {
        Ok(candidate)
    } else {
        Err(AppError::Model(crate::t!("core.face.installer_missing")))
    }
}

fn python_path(l: &Layout) -> PathBuf {
    if cfg!(windows) {
        l.env.join("Scripts").join("python.exe")
    } else {
        l.env.join("bin").join("python")
    }
}

fn requirements_hash(engine: &Path) -> String {
    let text = fs::read(engine.join("requirements.txt")).unwrap_or_default();
    hex::encode(Sha256::digest(&text))
}

fn runtime_ready(l: &Layout, engine: Option<&Path>) -> bool {
    let Some(engine) = engine else { return false };
    python_path(l).is_file()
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
                Placement::Extract(_) => remaining + a.bytes,
                Placement::File(_) => remaining,
            }
        })
        .sum();
    pending + if runtime_ready { 0 } else { RUNTIME_BYTES }
}

pub fn discard_partial(models_dir: &Path) {
    let _ = fs::remove_dir_all(layout(models_dir).downloads);
}

pub fn status(app: &AppHandle, models_dir: &Path, installing: bool) -> FaceStatus {
    let l = layout(models_dir);
    let engine = engine_dir(app);
    let downloaded = downloaded_bytes(&l);
    let models_ready = ASSETS.iter().all(|a| asset_done(&l, a));
    let runtime_ready = runtime_ready(&l, engine.as_deref());
    FaceStatus {
        ready: models_ready && runtime_ready && engine.is_some(),
        models_ready,
        runtime_ready,
        installing,
        engine_available: engine.is_some() && uv_path().is_ok(),
        downloaded_bytes: downloaded,
        expected_bytes: expected_bytes(),
        required_bytes: required_bytes(&l, runtime_ready),
        free_bytes: crate::fetch::free_space(models_dir),
    }
}

fn emit_install(app: &AppHandle, stage: &str, done: u64, total: u64, detail: Option<String>) {
    let _ = app.emit(
        INSTALL_EVENT,
        InstallProgress { stage: stage.into(), downloaded_bytes: done, total_bytes: total, detail },
    );
}

fn extract_tar(archive: &Path, into: &Path) -> AppResult<()> {
    fs::create_dir_all(into)?;
    let mut tar = tar::Archive::new(File::open(archive)?);
    for entry in tar.entries()? {
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if name.starts_with("._") || name == ".DS_Store" || path.components().any(|c| c.as_os_str() == "__MACOSX") {
            continue;
        }
        entry.unpack_in(into)?;
    }
    Ok(())
}

fn copy_tree(from: &Path, to: &Path) -> AppResult<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_tree(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

pub fn sync_sources(engine: &Path, l: &Layout) -> AppResult<()> {
    let stamp = format!("{ENGINE_VERSION}:{}", requirements_hash(engine));
    let current = fs::read_to_string(marker(&l.base, "sources")).unwrap_or_default();
    let present = l.root.join("lam").join("lam").is_dir() && l.root.join("a2e").join("models").is_dir();
    if current.trim() == stamp && present {
        return Ok(());
    }
    for part in ["lam", "a2e"] {
        for sub in ["lam", "vhap", "external", "configs", "tools", "models", "utils", "engines"] {
            let src = engine.join(part).join(sub);
            if src.is_dir() {
                let dst = l.root.join(part).join(sub);
                let _ = fs::remove_dir_all(&dst);
                copy_tree(&src, &dst)?;
            }
        }
    }
    fs::write(marker(&l.base, "sources"), stamp)?;
    Ok(())
}

fn run_uv(uv: &Path, l: &Layout, args: &[&str], transfer: &crate::fetch::Transfer) -> AppResult<()> {
    transfer.check()?;
    let mut command = Command::new(uv);
    command
        .args(args)
        .env("UV_PYTHON_INSTALL_DIR", &l.python_store)
        .env("UV_CACHE_DIR", &l.cache)
        .env("UV_NO_CONFIG", "1")
        .env_remove("VIRTUAL_ENV")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command.spawn().map_err(|e| AppError::Model(crate::t!("core.face.installer_start_failed", error = e)))?;
    let stderr = child.stderr.take();
    let tail = std::thread::spawn(move || {
        let mut out = String::new();
        if let Some(mut pipe) = stderr {
            let _ = std::io::Read::read_to_string(&mut pipe, &mut out);
        }
        out
    });
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if transfer.stopped() {
            let _ = child.kill();
            let _ = child.wait();
            let _ = tail.join();
            return Err(crate::fetch::stopped());
        }
        std::thread::sleep(std::time::Duration::from_millis(200));
    };
    let detail = tail.join().unwrap_or_default();
    if !status.success() {
        let tail: String = detail.lines().rev().take(6).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n");
        return Err(AppError::Model(crate::t!("core.face.components_failed", tail = tail)));
    }
    Ok(())
}

pub async fn install(app: AppHandle, models_dir: PathBuf, transfer: std::sync::Arc<crate::fetch::Transfer>) -> AppResult<()> {
    let engine = engine_dir(&app).ok_or_else(|| AppError::Model(crate::t!("core.face.engine_missing")))?;
    let uv = uv_path()?;
    let l = layout(&models_dir);
    fs::create_dir_all(&l.base)?;
    fs::create_dir_all(&l.root)?;
    crate::fetch::ensure_space(&models_dir, required_bytes(&l, runtime_ready(&l, Some(&engine))))?;
    let total = expected_bytes();
    let client = crate::fetch::client()?;
    let mut done: u64 = ASSETS.iter().filter(|a| asset_done(&l, a)).map(|a| a.bytes).sum();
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
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            match placement {
                Placement::Extract(sub) => {
                    extract_tar(&path, &root.join(sub))?;
                    let _ = fs::remove_file(&path);
                }
                Placement::File(rel) => {
                    let target = root.join(rel);
                    if let Some(parent) = target.parent() {
                        fs::create_dir_all(parent)?;
                    }
                    let _ = fs::remove_file(&target);
                    fs::rename(&path, &target).or_else(|_| fs::copy(&path, &target).map(|_| ()).and_then(|_| fs::remove_file(&path)))?;
                }
            }
            fs::write(marker(&base, name), "ok")?;
            Ok(())
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
        done += asset.bytes;
    }
    sync_sources(&engine, &l)?;
    if !runtime_ready(&l, Some(&engine)) {
        emit_install(&app, "runtime", total, total, None);
        let env = l.env.to_string_lossy().into_owned();
        let requirements = engine.join("requirements.txt").to_string_lossy().into_owned();
        let python = python_path(&l).to_string_lossy().into_owned();
        let uv_c = uv.clone();
        let layout_c = layout(&models_dir);
        let transfer_c = std::sync::Arc::clone(&transfer);
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            let _ = fs::remove_dir_all(&layout_c.env);
            run_uv(&uv_c, &layout_c, &["venv", "--python", "3.10", "--seed", "--quiet", &env], &transfer_c)?;
            run_uv(
                &uv_c,
                &layout_c,
                &["pip", "install", "--quiet", "--python", &python, "--index-strategy", "unsafe-best-match", "-r", &requirements],
                &transfer_c,
            )
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
        fs::write(marker(&l.base, "runtime"), requirements_hash(&engine))?;
        let _ = fs::remove_dir_all(&l.cache);
    }
    let _ = fs::remove_dir_all(&l.downloads);
    emit_install(&app, "done", total, total, None);
    Ok(())
}

fn worker_threads() -> usize {
    #[cfg(target_os = "macos")]
    {
        let performance = Command::new("sysctl")
            .args(["-n", "hw.perflevel0.physicalcpu"])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .and_then(|v| v.trim().parse::<usize>().ok());
        if let Some(n) = performance.filter(|n| *n > 0) {
            return (n + 2).clamp(2, 12);
        }
    }
    std::thread::available_parallelism().map(|n| (n.get() / 2).clamp(2, 12)).unwrap_or(4)
}

struct Io {
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

#[derive(Default)]
struct Shared {
    io: Mutex<Option<Io>>,
    child: Arc<Mutex<Option<Child>>>,
    cancelled: AtomicBool,
    activity: AtomicU64,
}

#[derive(Clone, Default)]
pub struct Engine(Arc<Shared>);

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn cancelled_error() -> AppError {
    AppError::Validation(crate::t!("core.face.cancelled"))
}

pub fn friendly_error(kind: &str, message: &str) -> AppError {
    match kind {
        "no_face" => AppError::Validation(crate::t!("core.face.no_face")),
        "fit_failed" => AppError::Validation(crate::t!("core.face.fit_failed")),
        "empty_audio" => AppError::Validation(crate::t!("core.face.empty_audio")),
        _ => {
            let unknown = crate::t!("core.face.unknown_error");
            AppError::Model(crate::t!("core.face.engine_error", detail = message.lines().next().unwrap_or(&unknown)))
        }
    }
}

impl Engine {
    fn lock_child(&self) -> MutexGuard<'_, Option<Child>> {
        self.0.child.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn kill(&self) {
        let child = self.lock_child().take();
        crate::tts_engine::reap(child);
    }

    fn alive(&self) -> bool {
        self.lock_child().as_mut().map(|c| matches!(c.try_wait(), Ok(None))).unwrap_or(false)
    }

    fn read(&self, io: &mut Io, timeout: Duration, mut on_message: impl FnMut(&Value) -> bool) -> AppResult<Value> {
        let _watchdog = crate::tts_engine::Watchdog::arm(Arc::clone(&self.0.child), timeout);
        loop {
            let mut line = String::new();
            let read = io.stdout.read_line(&mut line);
            if self.0.cancelled.load(Ordering::SeqCst) {
                return Err(cancelled_error());
            }
            match read {
                Ok(0) | Err(_) => return Err(AppError::Model(crate::t!("core.face.stopped"))),
                Ok(_) => {
                    if let Ok(value) = serde_json::from_str::<Value>(line.trim()) {
                        if on_message(&value) {
                            return Ok(value);
                        }
                    }
                }
            }
        }
    }

    fn spawn(&self, l: &Layout, engine: &Path, log: &Path) -> AppResult<Io> {
        self.kill();
        let mut command = Command::new(python_path(l));
        command
            .arg(engine.join("engine").join("worker.py"))
            .env("BS_FACE_ROOT", &l.root)
            .env("BS_FACE_THREADS", worker_threads().to_string())
            .env("PYTHONUNBUFFERED", "1")
            .env("TORCHDYNAMO_DISABLE", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .env("HF_HUB_OFFLINE", "1")
            .env("TRANSFORMERS_OFFLINE", "1")
            .env("MPLBACKEND", "Agg")
            .env("NUMBA_THREADING_LAYER", "workqueue")
            .current_dir(&l.root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::from(File::create(log)?));
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        let mut child = command.spawn().map_err(|e| AppError::Model(crate::t!("core.face.start_failed_detail", error = e)))?;
        let Some(stdin) = child.stdin.take() else {
            crate::tts_engine::reap(Some(child));
            return Err(AppError::Internal(crate::t!("core.face.stdin_failed")));
        };
        let Some(stdout) = child.stdout.take() else {
            crate::tts_engine::reap(Some(child));
            return Err(AppError::Internal(crate::t!("core.face.stdout_failed")));
        };
        crate::procs::adopt(child.id());
        *self.lock_child() = Some(child);
        let mut io = Io { stdin, stdout: BufReader::new(stdout) };
        let ready = self.read(&mut io, READY_TIMEOUT, |v| matches!(v.get("event").and_then(Value::as_str), Some("ready" | "fatal")))?;
        if ready.get("event").and_then(Value::as_str) != Some("ready") {
            self.kill();
            return Err(AppError::Model(crate::t!("core.face.start_failed")));
        }
        Ok(io)
    }

    pub fn run<F>(&self, l: &Layout, engine: &Path, log: &Path, mut request: Value, mut on_progress: F) -> AppResult<Value>
    where
        F: FnMut(&str, f64),
    {
        let mut slot = self
            .0
            .io
            .try_lock()
            .map_err(|_| AppError::Validation(crate::t!("core.face.busy")))?;
        self.0.cancelled.store(false, Ordering::SeqCst);
        if slot.is_none() || !self.alive() {
            *slot = None;
            on_progress("start", 0.01);
            *slot = Some(self.spawn(l, engine, log)?);
        }
        let id = uuid::Uuid::new_v4().simple().to_string();
        request["id"] = json!(id);
        let mut line = serde_json::to_string(&request).map_err(|e| AppError::Internal(e.to_string()))?;
        line.push('\n');
        let Some(io) = slot.as_mut() else { return Err(AppError::Model(crate::t!("core.face.stopped"))) };
        if io.stdin.write_all(line.as_bytes()).and_then(|_| io.stdin.flush()).is_err() {
            *slot = None;
            return Err(AppError::Model(crate::t!("core.face.request_failed")));
        }
        let result = self.read(io, JOB_TIMEOUT, |v| {
            if v.get("id").and_then(Value::as_str) != Some(id.as_str()) {
                return false;
            }
            match v.get("event").and_then(Value::as_str) {
                Some("progress") => {
                    let stage = v.get("stage").and_then(Value::as_str).unwrap_or("");
                    let value = v.get("progress").and_then(Value::as_f64).unwrap_or(0.0);
                    on_progress(stage, value);
                    false
                }
                Some("done" | "error") => true,
                _ => false,
            }
        });
        let reply = match result {
            Ok(v) => v,
            Err(e) => {
                *slot = None;
                self.kill();
                return Err(e);
            }
        };
        drop(slot);
        self.touch();
        if reply.get("event").and_then(Value::as_str) == Some("error") {
            let kind = reply.get("kind").and_then(Value::as_str).unwrap_or("runtime");
            let message = reply.get("message").and_then(Value::as_str).unwrap_or("");
            return Err(friendly_error(kind, message));
        }
        Ok(reply)
    }

    fn touch(&self) {
        let stamp = now_secs();
        self.0.activity.store(stamp, Ordering::SeqCst);
        let engine = self.clone();
        std::thread::spawn(move || {
            std::thread::sleep(IDLE_SHUTDOWN);
            if engine.0.activity.load(Ordering::SeqCst) == stamp {
                if let Ok(mut io) = engine.0.io.try_lock() {
                    engine.stop(&mut io);
                }
            }
        });
    }

    fn stop(&self, io: &mut Option<Io>) {
        if let Some(mut handle) = io.take() {
            let _ = handle.stdin.write_all(b"{\"op\":\"shutdown\"}\n");
            let _ = handle.stdin.flush();
            let deadline = Instant::now() + Duration::from_secs(3);
            while Instant::now() < deadline && self.alive() {
                std::thread::sleep(Duration::from_millis(50));
            }
        }
        self.kill();
    }

    pub fn cancel(&self) {
        self.0.cancelled.store(true, Ordering::SeqCst);
        if let Some(child) = self.lock_child().as_mut() {
            let _ = child.kill();
        }
    }

    pub fn shutdown(&self) {
        self.0.cancelled.store(true, Ordering::SeqCst);
        match self.0.io.try_lock() {
            Ok(mut io) => self.stop(&mut io),
            Err(_) => self.kill(),
        }
    }
}

impl Drop for Shared {
    fn drop(&mut self) {
        if let Ok(mut slot) = self.child.lock() {
            crate::tts_engine::reap(slot.take());
        }
    }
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
