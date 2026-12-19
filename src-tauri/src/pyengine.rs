use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::error::{AppError, AppResult};

#[derive(Clone, Copy)]
pub struct Texts {
    pub app_dir_missing: &'static str,
    pub installer_missing: &'static str,
    pub installer_start_failed: &'static str,
    pub components_failed: &'static str,
    pub cancelled: &'static str,
    pub stopped: &'static str,
    pub start_failed: &'static str,
    pub start_failed_detail: &'static str,
    pub stdin_failed: &'static str,
    pub stdout_failed: &'static str,
    pub busy: &'static str,
    pub request_failed: &'static str,
}

impl Texts {
    #[cfg(test)]
    pub fn keys(&self) -> [&'static str; 12] {
        [
            self.app_dir_missing,
            self.installer_missing,
            self.installer_start_failed,
            self.components_failed,
            self.cancelled,
            self.stopped,
            self.start_failed,
            self.start_failed_detail,
            self.stdin_failed,
            self.stdout_failed,
            self.busy,
            self.request_failed,
        ]
    }
}

pub const ACTIVE_IDLE: Duration = Duration::from_secs(30 * 60);
pub const AFTER_JOB: Duration = Duration::ZERO;
const AFTER_JOB_GRACE: Duration = Duration::from_secs(2);

pub struct Spec {
    pub root_env: &'static str,
    pub threads_env: &'static str,
    pub ready_timeout: Duration,
    pub job_timeout: Duration,
    pub idle_shutdown: Duration,
    pub private_torch_home: bool,
    pub threads: fn() -> usize,
    pub low_priority: bool,
    pub texts: Texts,
    pub error: fn(&str, &Value) -> AppError,
}

pub struct Layout {
    pub base: PathBuf,
    pub downloads: PathBuf,
    pub root: PathBuf,
    pub env: PathBuf,
    pub python_store: PathBuf,
    pub cache: PathBuf,
}

impl Layout {
    pub fn new(models_dir: &Path, name: &str) -> Self {
        let base = models_dir.join(name);
        Layout {
            downloads: base.join("downloads"),
            root: base.join("root"),
            env: base.join("env"),
            python_store: base.join("python"),
            cache: base.join("uv-cache"),
            base,
        }
    }

    pub fn python(&self) -> PathBuf {
        if cfg!(windows) {
            self.env.join("Scripts").join("python.exe")
        } else {
            self.env.join("bin").join("python")
        }
    }
}

pub struct Progress<'a> {
    pub stage: &'a str,
    pub value: f64,
    pub part: Option<u32>,
    pub parts: Option<u32>,
}

pub fn uv_path(texts: &Texts) -> AppResult<PathBuf> {
    let exe = std::env::current_exe()?;
    let dir = exe.parent().ok_or_else(|| AppError::Internal(crate::i18n::t(texts.app_dir_missing)))?;
    let candidate = dir.join(if cfg!(windows) { "uv.exe" } else { "uv" });
    if candidate.is_file() {
        Ok(candidate)
    } else {
        Err(AppError::Model(crate::i18n::t(texts.installer_missing)))
    }
}

pub fn run_uv(uv: &Path, l: &Layout, args: &[&str], transfer: &crate::fetch::Transfer, texts: &Texts) -> AppResult<()> {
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
    let mut child = command.spawn().map_err(|e| AppError::Model(crate::i18n::tf(texts.installer_start_failed, &[("error", &e)])))?;
    crate::procs::adopt(child.id());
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
            crate::procs::unregister(child.id());
            let _ = tail.join();
            return Err(crate::fetch::stopped());
        }
        std::thread::sleep(Duration::from_millis(200));
    };
    crate::procs::unregister(child.id());
    let detail = tail.join().unwrap_or_default();
    if !status.success() {
        let tail: String = detail.lines().rev().take(6).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n");
        return Err(AppError::Model(crate::i18n::tf(texts.components_failed, &[("tail", &tail)])));
    }
    Ok(())
}

pub fn locked(requirements: &Path) -> PathBuf {
    requirements.with_extension("lock")
}

pub fn pip_install(uv: &Path, l: &Layout, requirements: &Path, transfer: &crate::fetch::Transfer, texts: &Texts) -> AppResult<()> {
    let python = l.python().to_string_lossy().into_owned();
    let list = locked(requirements).to_string_lossy().into_owned();
    run_uv(uv, l, &["pip", "install", "--quiet", "--python", &python, "--index-strategy", "unsafe-best-match", "--require-hashes", "-r", &list], transfer, texts)
}

pub fn extract_tar(archive: &Path, into: &Path) -> AppResult<()> {
    fs::create_dir_all(into)?;
    let mut magic = [0u8; 2];
    let gzipped = File::open(archive)?.read_exact(&mut magic).is_ok() && magic == [0x1f, 0x8b];
    let reader: Box<dyn Read> = if gzipped { Box::new(flate2::read::GzDecoder::new(File::open(archive)?)) } else { Box::new(File::open(archive)?) };
    let mut tar = tar::Archive::new(reader);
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

pub fn copy_tree(from: &Path, to: &Path) -> AppResult<()> {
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

pub fn worker_threads() -> usize {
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

pub fn background_threads() -> usize {
    let physical = sysinfo::System::physical_core_count().ok().filter(|n| *n > 0).or_else(|| std::thread::available_parallelism().ok().map(|n| n.get())).unwrap_or(2);
    let half = (physical / 2).max(1);
    performance_cores().map(|p| half.min(p)).unwrap_or(half).max(1)
}

#[cfg(target_os = "macos")]
fn performance_cores() -> Option<usize> {
    let read = |key: &str| Command::new("sysctl").args(["-n", key]).output().ok().and_then(|o| String::from_utf8(o.stdout).ok()).and_then(|v| v.trim().parse::<usize>().ok());
    (read("hw.nperflevels")? > 1).then(|| read("hw.perflevel0.physicalcpu")).flatten().filter(|n| *n > 0)
}

#[cfg(target_os = "linux")]
fn performance_cores() -> Option<usize> {
    let list = fs::read_to_string("/sys/devices/cpu_core/cpus").ok()?;
    let mut cores = std::collections::HashSet::new();
    for part in list.trim().split(',').filter(|p| !p.is_empty()) {
        let (a, b) = part.split_once('-').unwrap_or((part, part));
        for cpu in a.trim().parse::<usize>().ok()?..=b.trim().parse::<usize>().ok()? {
            let topology = format!("/sys/devices/system/cpu/cpu{cpu}/topology");
            let package = fs::read_to_string(format!("{topology}/physical_package_id")).unwrap_or_default();
            let core = fs::read_to_string(format!("{topology}/core_id")).ok()?;
            cores.insert((package.trim().to_string(), core.trim().to_string()));
        }
    }
    (!cores.is_empty()).then_some(cores.len())
}

#[cfg(windows)]
fn performance_cores() -> Option<usize> {
    use windows_sys::Win32::System::SystemInformation::{GetLogicalProcessorInformationEx, RelationProcessorCore, SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX};
    let mut length = 0u32;
    unsafe { GetLogicalProcessorInformationEx(RelationProcessorCore, std::ptr::null_mut(), &mut length) };
    if length == 0 {
        return None;
    }
    let mut buffer = vec![0u64; (length as usize).div_ceil(8)];
    let base = buffer.as_mut_ptr() as *mut u8;
    if unsafe { GetLogicalProcessorInformationEx(RelationProcessorCore, base as *mut SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX, &mut length) } == 0 {
        return None;
    }
    let mut classes = Vec::new();
    let mut offset = 0usize;
    while offset < length as usize {
        let entry = unsafe { &*(base.add(offset) as *const SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX) };
        if entry.Relationship == RelationProcessorCore {
            classes.push(unsafe { entry.Anonymous.Processor.EfficiencyClass });
        }
        if entry.Size == 0 {
            break;
        }
        offset += entry.Size as usize;
    }
    let top = *classes.iter().max()?;
    let low = *classes.iter().min()?;
    (top != low).then(|| classes.iter().filter(|c| **c == top).count())
}

#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
fn performance_cores() -> Option<usize> {
    None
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
    waiting: AtomicUsize,
}

impl Drop for Shared {
    fn drop(&mut self) {
        if let Ok(mut slot) = self.child.lock() {
            crate::tts_engine::reap(slot.take());
        }
    }
}

#[derive(Clone)]
pub struct Engine {
    spec: &'static Spec,
    shared: Arc<Shared>,
}

impl Engine {
    pub fn new(spec: &'static Spec) -> Self {
        Self { spec, shared: Arc::default() }
    }

    fn text(&self, key: &str) -> String {
        crate::i18n::t(key)
    }

    fn lock_child(&self) -> MutexGuard<'_, Option<Child>> {
        self.shared.child.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn kill(&self) {
        let child = self.lock_child().take();
        crate::tts_engine::reap(child);
    }

    fn alive(&self) -> bool {
        self.lock_child().as_mut().map(|c| matches!(c.try_wait(), Ok(None))).unwrap_or(false)
    }

    fn read(&self, io: &mut Io, timeout: Duration, mut on_message: impl FnMut(&Value) -> bool) -> AppResult<Value> {
        let _watchdog = crate::tts_engine::Watchdog::arm(Arc::clone(&self.shared.child), timeout);
        loop {
            let mut line = String::new();
            let read = io.stdout.read_line(&mut line);
            if self.shared.cancelled.load(Ordering::SeqCst) {
                return Err(AppError::Validation(self.text(self.spec.texts.cancelled)));
            }
            match read {
                Ok(0) | Err(_) => return Err(AppError::Model(self.text(self.spec.texts.stopped))),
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
        let texts = &self.spec.texts;
        let mut command = if self.spec.low_priority && cfg!(unix) {
            let mut nice = Command::new("nice");
            nice.args(["-n", "10"]).arg(l.python());
            nice
        } else {
            Command::new(l.python())
        };
        command
            .arg(engine.join("engine").join("worker.py"))
            .env(self.spec.root_env, &l.root)
            .env(self.spec.threads_env, (self.spec.threads)().to_string())
            .env("PYTHONUNBUFFERED", "1")
            .env("PYTHONPYCACHEPREFIX", l.base.join("pycache"))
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
        if self.spec.private_torch_home {
            command.env("TORCH_HOME", l.root.join("torch"));
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(if self.spec.low_priority { 0x0800_0000 | 0x0000_4000 } else { 0x0800_0000 });
        }
        let mut child = command.spawn().map_err(|e| AppError::Model(crate::i18n::tf(texts.start_failed_detail, &[("error", &e)])))?;
        let Some(stdin) = child.stdin.take() else {
            crate::tts_engine::reap(Some(child));
            return Err(AppError::Internal(self.text(texts.stdin_failed)));
        };
        let Some(stdout) = child.stdout.take() else {
            crate::tts_engine::reap(Some(child));
            return Err(AppError::Internal(self.text(texts.stdout_failed)));
        };
        crate::procs::adopt(child.id());
        *self.lock_child() = Some(child);
        let mut io = Io { stdin, stdout: BufReader::new(stdout) };
        let ready = self.read(&mut io, self.spec.ready_timeout, |v| matches!(v.get("event").and_then(Value::as_str), Some("ready" | "fatal")))?;
        if ready.get("event").and_then(Value::as_str) != Some("ready") {
            self.kill();
            return Err(AppError::Model(self.text(texts.start_failed)));
        }
        Ok(io)
    }

    pub fn run<F>(&self, l: &Layout, engine: &Path, log: &Path, request: Value, mut on_progress: F) -> AppResult<Value>
    where
        F: FnMut(&str, f64),
    {
        let slot = self.shared.io.try_lock().map_err(|_| AppError::Validation(self.text(self.spec.texts.busy)))?;
        self.run_in(slot, l, engine, log, request, |p| on_progress(p.stage, p.value))
    }

    pub fn run_queued<F>(&self, l: &Layout, engine: &Path, log: &Path, request: Value, mut on_progress: F) -> AppResult<Value>
    where
        F: FnMut(&str, f64),
    {
        self.queued(l, engine, log, request, false, |p| on_progress(p.stage, p.value))
    }

    pub fn run_queued_steps<F>(&self, l: &Layout, engine: &Path, log: &Path, request: Value, on_progress: F) -> AppResult<Value>
    where
        F: FnMut(&Progress<'_>),
    {
        self.queued(l, engine, log, request, true, on_progress)
    }

    fn queued<F>(&self, l: &Layout, engine: &Path, log: &Path, request: Value, arm_when_served: bool, on_progress: F) -> AppResult<Value>
    where
        F: FnMut(&Progress<'_>),
    {
        self.shared.waiting.fetch_add(1, Ordering::SeqCst);
        let slot = self.shared.io.lock().unwrap_or_else(|e| e.into_inner());
        self.shared.waiting.fetch_sub(1, Ordering::SeqCst);
        if arm_when_served {
            self.shared.cancelled.store(false, Ordering::SeqCst);
        }
        self.run_in(slot, l, engine, log, request, on_progress)
    }

    pub fn waiting(&self) -> bool {
        self.shared.waiting.load(Ordering::SeqCst) > 0
    }

    pub fn busy(&self) -> bool {
        self.shared.io.try_lock().is_err()
    }

    fn run_in<F>(&self, mut slot: MutexGuard<'_, Option<Io>>, l: &Layout, engine: &Path, log: &Path, mut request: Value, mut on_progress: F) -> AppResult<Value>
    where
        F: FnMut(&Progress<'_>),
    {
        let texts = &self.spec.texts;
        if self.shared.cancelled.load(Ordering::SeqCst) {
            return Err(AppError::Validation(self.text(texts.cancelled)));
        }
        if slot.is_none() || !self.alive() {
            *slot = None;
            on_progress(&Progress { stage: "start", value: 0.01, part: None, parts: None });
            *slot = Some(self.spawn(l, engine, log)?);
        }
        let id = uuid::Uuid::new_v4().simple().to_string();
        request["id"] = json!(id);
        let mut line = serde_json::to_string(&request).map_err(|e| AppError::Internal(e.to_string()))?;
        line.push('\n');
        let Some(io) = slot.as_mut() else { return Err(AppError::Model(self.text(texts.stopped))) };
        if io.stdin.write_all(line.as_bytes()).and_then(|_| io.stdin.flush()).is_err() {
            *slot = None;
            return Err(AppError::Model(self.text(texts.request_failed)));
        }
        let result = self.read(io, self.spec.job_timeout, |v| {
            if v.get("id").and_then(Value::as_str) != Some(id.as_str()) {
                return false;
            }
            match v.get("event").and_then(Value::as_str) {
                Some("progress") => {
                    let count = |key: &str| v.get(key).and_then(Value::as_u64).and_then(|n| u32::try_from(n).ok());
                    on_progress(&Progress {
                        stage: v.get("stage").and_then(Value::as_str).unwrap_or(""),
                        value: v.get("progress").and_then(Value::as_f64).unwrap_or(0.0),
                        part: count("part"),
                        parts: count("parts"),
                    });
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
            return Err((self.spec.error)(kind, &reply));
        }
        Ok(reply)
    }

    fn touch(&self) {
        let stamp = self.shared.activity.fetch_add(1, Ordering::SeqCst) + 1;
        let engine = self.clone();
        let idle = self.spec.idle_shutdown.max(AFTER_JOB_GRACE);
        std::thread::spawn(move || {
            std::thread::sleep(idle);
            loop {
                if engine.shared.activity.load(Ordering::SeqCst) != stamp || engine.waiting() {
                    return;
                }
                if let Ok(mut io) = engine.shared.io.try_lock() {
                    if engine.shared.activity.load(Ordering::SeqCst) == stamp {
                        engine.stop(&mut io);
                    }
                    return;
                }
                std::thread::sleep(Duration::from_millis(200));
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

    pub fn arm(&self) {
        self.shared.cancelled.store(false, Ordering::SeqCst);
    }

    pub fn cancel(&self) {
        self.shared.cancelled.store(true, Ordering::SeqCst);
        if let Some(child) = self.lock_child().as_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    pub fn shutdown(&self) {
        self.shared.cancelled.store(true, Ordering::SeqCst);
        match self.shared.io.try_lock() {
            Ok(mut io) => self.stop(&mut io),
            Err(_) => self.kill(),
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn spec(idle: Duration) -> &'static Spec {
        Box::leak(Box::new(Spec {
            root_env: "BS_TEST_ROOT",
            threads_env: "BS_TEST_THREADS",
            ready_timeout: Duration::from_secs(20),
            job_timeout: Duration::from_secs(20),
            idle_shutdown: idle,
            private_torch_home: false,
            threads: || 1,
            low_priority: false,
            texts: crate::talk::SPEC.texts,
            error: |_, _| AppError::Internal("worker error".into()),
        }))
    }

    fn stub(tag: &str) -> (Layout, PathBuf) {
        let base = std::env::temp_dir().join(format!("bs-pyengine-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let layout = Layout::new(&base, "engine");
        let engine = base.join("src");
        fs::create_dir_all(engine.join("engine")).unwrap();
        fs::create_dir_all(&layout.root).unwrap();
        fs::create_dir_all(layout.python().parent().unwrap()).unwrap();
        let real = Command::new("python3").args(["-c", "import os, sys; print(os.path.realpath(sys.executable))"]).output().expect("python3");
        let python = String::from_utf8_lossy(&real.stdout).trim().to_string();
        std::os::unix::fs::symlink(python, layout.python()).unwrap();
        fs::write(
            engine.join("engine").join("worker.py"),
            "import json, sys\nprint(json.dumps({'event': 'ready'}), flush=True)\nfor line in sys.stdin:\n    r = json.loads(line)\n    if r.get('op') == 'shutdown':\n        break\n    print(json.dumps({'event': 'done', 'id': r.get('id', '')}), flush=True)\n",
        )
        .unwrap();
        (layout, engine)
    }

    mod integration {
        use super::*;

        #[test]
        fn a_one_off_engine_closes_right_after_its_job_and_an_active_one_stays() {
            let (layout, src) = stub("idle");
            let log = layout.base.join("log.txt");
            let one_off = Engine::new(spec(AFTER_JOB));
            let active = Engine::new(spec(Duration::from_secs(600)));
            one_off.run_queued_steps(&layout, &src, &log, serde_json::json!({ "op": "work" }), |_| {}).unwrap();
            active.run_queued_steps(&layout, &src, &log, serde_json::json!({ "op": "work" }), |_| {}).unwrap();
            std::thread::sleep(AFTER_JOB_GRACE + Duration::from_millis(1500));
            assert!(!one_off.alive(), "a clone engine shuts down once its job is done");
            assert!(active.alive(), "an actively used engine keeps its model loaded");
            active.shutdown();
            let _ = fs::remove_dir_all(&layout.base);
        }

        #[test]
        fn a_job_that_follows_quickly_keeps_a_one_off_engine_running() {
            let (layout, src) = stub("queue");
            let log = layout.base.join("log.txt");
            let engine = Engine::new(spec(AFTER_JOB));
            engine.run_queued_steps(&layout, &src, &log, serde_json::json!({ "op": "work" }), |_| {}).unwrap();
            let first = engine.lock_child().as_ref().map(|c| c.id());
            std::thread::sleep(Duration::from_millis(500));
            engine.run_queued_steps(&layout, &src, &log, serde_json::json!({ "op": "work" }), |_| {}).unwrap();
            assert_eq!(engine.lock_child().as_ref().map(|c| c.id()), first, "the next queued file reuses the running worker");
            engine.shutdown();
            let _ = fs::remove_dir_all(&layout.base);
        }
    }
}

#[cfg(test)]
mod lock_tests {
    use std::collections::BTreeSet;

    fn pin_lines(text: &str) -> impl Iterator<Item = (usize, &str)> {
        text.lines().enumerate().filter(|(_, line)| line.contains("==") && !line.starts_with([' ', '#', '-']))
    }

    fn pins(text: &str) -> BTreeSet<String> {
        pin_lines(text)
            .filter_map(|(_, line)| line.split_once("=="))
            .map(|(name, rest)| {
                let version = rest.split([' ', ';', '\\']).next().unwrap_or_default();
                format!("{}=={}", name.trim().to_lowercase().replace('_', "-"), version.split('+').next().unwrap_or_default())
            })
            .collect()
    }

    #[test]
    fn every_engine_installs_from_a_hashed_lock_that_matches_its_requirements() {
        let native = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../native");
        let mut checked = 0;
        for engine in std::fs::read_dir(&native).unwrap().flatten() {
            for kind in ["requirements", "requirements-cuda"] {
                let wanted = engine.path().join(format!("{kind}.txt"));
                let Ok(text) = std::fs::read_to_string(&wanted) else { continue };
                let lock = std::fs::read_to_string(super::locked(&wanted)).unwrap_or_else(|_| panic!("{} has no lock", wanted.display()));
                let missing: Vec<_> = pins(&text).difference(&pins(&lock)).cloned().collect();
                assert!(missing.is_empty(), "{}: the lock is out of date for {missing:?}", wanted.display());
                let lines: Vec<&str> = lock.lines().collect();
                for (at, line) in pin_lines(&lock) {
                    assert!(lines.get(at + 1).is_some_and(|next| next.trim_start().starts_with("--hash=sha256:")), "{}: {line} has no hash", wanted.display());
                }
                checked += 1;
            }
        }
        assert!(checked >= 13, "found {checked} requirement files");
    }
}
