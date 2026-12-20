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
    let dir = crate::seams::exe_dir().ok_or_else(|| AppError::Internal(crate::i18n::t(texts.app_dir_missing)))?;
    let candidate = dir.join(if cfg!(windows) { "uv.exe" } else { "uv" });
    if candidate.is_file() {
        Ok(candidate)
    } else {
        Err(AppError::Model(crate::i18n::t(texts.installer_missing)))
    }
}

pub fn run_uv(uv: &Path, l: &Layout, args: &[&str], transfer: &crate::fetch::Transfer, texts: &Texts) -> AppResult<()> {
    transfer.check()?;
    let mut command = crate::seams::command(uv);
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

pub trait Clock: Send + Sync {
    fn sleep(&self, duration: Duration);
}

struct RealClock;

impl Clock for RealClock {
    fn sleep(&self, duration: Duration) {
        std::thread::sleep(duration);
    }
}

struct Shared {
    io: Mutex<Option<Io>>,
    child: Arc<Mutex<Option<Child>>>,
    cancelled: AtomicBool,
    activity: AtomicU64,
    waiting: AtomicUsize,
    active: AtomicUsize,
    clock: Arc<dyn Clock>,
    reaper: Mutex<Option<std::thread::JoinHandle<()>>>,
}

impl Shared {
    fn new(clock: Arc<dyn Clock>) -> Self {
        Self {
            io: Mutex::new(None),
            child: Arc::default(),
            cancelled: AtomicBool::new(false),
            activity: AtomicU64::new(0),
            waiting: AtomicUsize::new(0),
            active: AtomicUsize::new(0),
            clock,
            reaper: Mutex::new(None),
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

struct Active<'a>(&'a AtomicUsize);

impl<'a> Active<'a> {
    fn enter(count: &'a AtomicUsize) -> Self {
        count.fetch_add(1, Ordering::SeqCst);
        Active(count)
    }
}

impl Drop for Active<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

struct Retired {
    handle: Io,
    child: Option<Child>,
}

impl Retired {
    fn finish(mut self) {
        let _ = self.handle.stdin.write_all(b"{\"op\":\"shutdown\"}\n");
        let _ = self.handle.stdin.flush();
        if let Some(mut child) = self.child.take() {
            let deadline = Instant::now() + Duration::from_secs(3);
            while Instant::now() < deadline && matches!(child.try_wait(), Ok(None)) {
                std::thread::sleep(Duration::from_millis(50));
            }
            crate::tts_engine::reap(Some(child));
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
        Self::with_clock(spec, Arc::new(RealClock))
    }

    pub fn with_clock(spec: &'static Spec, clock: Arc<dyn Clock>) -> Self {
        Self { spec, shared: Arc::new(Shared::new(clock)) }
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
        let ready = self.read(&mut io, self.spec.ready_timeout, |v| matches!(v.get("event").and_then(Value::as_str), Some("ready" | "fatal"))).inspect_err(|_| self.kill())?;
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
        if self.busy() {
            return Err(AppError::Validation(self.text(self.spec.texts.busy)));
        }
        let slot = self.shared.io.lock().unwrap_or_else(|e| e.into_inner());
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
        self.shared.active.load(Ordering::SeqCst) > 0 || self.waiting()
    }

    fn run_in<F>(&self, mut slot: MutexGuard<'_, Option<Io>>, l: &Layout, engine: &Path, log: &Path, mut request: Value, mut on_progress: F) -> AppResult<Value>
    where
        F: FnMut(&Progress<'_>),
    {
        let _active = Active::enter(&self.shared.active);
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
            self.kill();
            if self.shared.cancelled.load(Ordering::SeqCst) {
                return Err(AppError::Validation(self.text(texts.cancelled)));
            }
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
        let shared = Arc::downgrade(&self.shared);
        let spec = self.spec;
        let clock = Arc::clone(&self.shared.clock);
        let idle = spec.idle_shutdown.max(AFTER_JOB_GRACE);
        let reaper = std::thread::spawn(move || {
            clock.sleep(idle);
            loop {
                let Some(shared) = shared.upgrade() else { return };
                let engine = Engine { spec, shared };
                if engine.shared.activity.load(Ordering::SeqCst) != stamp || engine.waiting() {
                    return;
                }
                if let Ok(mut io) = engine.shared.io.try_lock() {
                    let retired = (engine.shared.activity.load(Ordering::SeqCst) == stamp).then(|| engine.retire(&mut io)).flatten();
                    drop(io);
                    if let Some(retired) = retired {
                        retired.finish();
                    }
                    return;
                }
                drop(engine);
                clock.sleep(Duration::from_millis(200));
            }
        });
        *self.shared.reaper.lock().unwrap_or_else(|e| e.into_inner()) = Some(reaper);
    }

    fn retire(&self, io: &mut Option<Io>) -> Option<Retired> {
        let handle = io.take()?;
        Some(Retired { handle, child: self.lock_child().take() })
    }

    fn stop(&self, io: &mut Option<Io>) {
        match self.retire(io) {
            Some(retired) => retired.finish(),
            None => self.kill(),
        }
    }

    pub fn arm(&self) {
        self.shared.cancelled.store(false, Ordering::SeqCst);
    }

    pub fn cancel(&self) {
        self.shared.cancelled.store(true, Ordering::SeqCst);
        self.kill();
    }

    pub fn shutdown(&self) {
        self.shared.cancelled.store(true, Ordering::SeqCst);
        match self.shared.io.try_lock() {
            Ok(mut io) => self.stop(&mut io),
            Err(_) => self.kill(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media_harness::{fake_program, link_python, write_worker, ManualClock, TempDir, ECHO_WORKER};

    fn spec(idle: Duration, job_timeout: Duration) -> &'static Spec {
        Box::leak(Box::new(Spec {
            root_env: "BS_TEST_ROOT",
            threads_env: "BS_TEST_THREADS",
            ready_timeout: Duration::from_secs(20),
            job_timeout,
            idle_shutdown: idle,
            private_torch_home: true,
            threads: || 1,
            low_priority: true,
            texts: crate::talk::SPEC.texts,
            error: |kind, reply| AppError::Validation(format!("{kind}:{}", reply.get("message").and_then(Value::as_str).unwrap_or(""))),
        }))
    }

    struct Stub {
        _dir: TempDir,
        layout: Layout,
        src: PathBuf,
        log: PathBuf,
    }

    fn stub(script: &str) -> Stub {
        let dir = TempDir::new("pyengine");
        let layout = Layout::new(dir.path(), "engine");
        let src = dir.join("src");
        write_worker(&src, script);
        fs::create_dir_all(&layout.root).unwrap();
        link_python(&layout.python());
        let log = dir.join("log.txt");
        Stub { _dir: dir, layout, src, log }
    }

    fn work(engine: &Engine, s: &Stub, request: Value) -> AppResult<Value> {
        engine.run_queued_steps(&s.layout, &s.src, &s.log, request, |_| {})
    }

    fn pid(engine: &Engine) -> Option<u32> {
        engine.lock_child().as_ref().map(|c| c.id())
    }

    fn settle(engine: &Engine) {
        if let Some(reaper) = engine.shared.reaper.lock().unwrap().take() {
            reaper.join().unwrap();
        }
    }

    #[cfg(windows)]
    fn gone(pid: u32) -> bool {
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
        const STILL_ACTIVE: u32 = 259;
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if process.is_null() {
                return true;
            }
            let mut code = STILL_ACTIVE;
            let read = GetExitCodeProcess(process, &mut code);
            CloseHandle(process);
            read == 0 || code != STILL_ACTIVE
        }
    }

    #[cfg(not(windows))]
    fn gone(pid: u32) -> bool {
        let target = sysinfo::Pid::from_u32(pid);
        let Ok(mut system) = sysinfo::System::new() else { return false };
        system.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[target]), true);
        system.process(target).is_none_or(|p| p.status() == sysinfo::ProcessStatus::Zombie)
    }

    mod integration {
        use super::*;

        #[test]
        fn a_one_off_engine_closes_once_its_grace_passes_and_an_active_one_stays() {
            let s = stub(ECHO_WORKER);
            let clock = Arc::new(ManualClock::default());
            let one_off = Engine::with_clock(spec(AFTER_JOB, Duration::from_secs(20)), clock.clone());
            let active = Engine::with_clock(spec(Duration::from_secs(600), Duration::from_secs(20)), clock.clone());
            work(&one_off, &s, json!({ "op": "work" })).unwrap();
            work(&active, &s, json!({ "op": "work" })).unwrap();
            let (first, second) = (pid(&one_off).unwrap(), pid(&active).unwrap());
            clock.wait_for_sleepers(2);
            clock.advance(AFTER_JOB_GRACE - Duration::from_millis(1));
            assert!(one_off.alive(), "the grace period is not over yet");
            clock.advance(Duration::from_millis(1));
            settle(&one_off);
            assert!(!one_off.alive(), "a clone engine shuts down once its job is done");
            assert!(gone(first) && !crate::procs::tracked(first), "the worker process is gone and no longer tracked");
            assert!(active.alive(), "an actively used engine keeps its model loaded");
            active.shutdown();
            assert!(gone(second) && !crate::procs::tracked(second));
        }

        #[test]
        fn a_job_that_follows_quickly_keeps_a_one_off_engine_running() {
            let s = stub(ECHO_WORKER);
            let clock = Arc::new(ManualClock::default());
            let engine = Engine::with_clock(spec(AFTER_JOB, Duration::from_secs(20)), clock.clone());
            work(&engine, &s, json!({ "op": "work" })).unwrap();
            let first = pid(&engine);
            work(&engine, &s, json!({ "op": "work" })).unwrap();
            assert_eq!(pid(&engine), first, "the next queued file reuses the running worker");
            clock.wait_for_sleepers(2);
            clock.advance(AFTER_JOB_GRACE);
            settle(&engine);
            assert!(!engine.alive(), "the newest job's grace period still ends the worker");
        }

        #[test]
        fn concurrent_requests_queue_on_one_loaded_worker_and_an_impatient_one_is_told_busy() {
            let s = Arc::new(stub(ECHO_WORKER));
            let engine = Engine::with_clock(spec(Duration::from_secs(600), Duration::from_secs(20)), Arc::new(ManualClock::default()));
            let started = Arc::new(std::sync::Barrier::new(4));
            let replies: Vec<_> = (0..4)
                .map(|_| {
                    let (engine, s, started) = (engine.clone(), Arc::clone(&s), Arc::clone(&started));
                    std::thread::spawn(move || {
                        started.wait();
                        work(&engine, &s, json!({ "op": "work" })).unwrap()
                    })
                })
                .collect::<Vec<_>>()
                .into_iter()
                .map(|t| t.join().unwrap())
                .collect();
            let pids: std::collections::HashSet<_> = replies.iter().map(|r| r["pid"].as_u64().unwrap()).collect();
            assert_eq!(pids.len(), 1, "every request was served by the same loaded model");
            let ids: std::collections::HashSet<_> = replies.iter().map(|r| r["id"].as_str().unwrap().to_string()).collect();
            assert_eq!(ids.len(), 4, "each caller got its own reply");
            let running = Active::enter(&engine.shared.active);
            let busy = engine.run(&s.layout, &s.src, &s.log, json!({ "op": "work" }), |_, _| {});
            assert!(matches!(busy, Err(AppError::Validation(m)) if m == crate::i18n::t(crate::talk::SPEC.texts.busy)), "a job that cannot wait is told the engine is busy");
            assert!(engine.busy());
            drop(running);
            assert!(!engine.busy());
            engine.shutdown();
        }

        #[test]
        fn a_job_that_arrives_while_an_idle_worker_shuts_down_starts_a_fresh_one_instead_of_being_refused() {
            let s = stub("import json, sys, time\nprint(json.dumps({'event': 'ready'}), flush=True)\nfor line in sys.stdin:\n    r = json.loads(line)\n    if r.get('op') == 'shutdown':\n        time.sleep(0.5)\n        break\n    print(json.dumps({'event': 'done', 'id': r['id']}), flush=True)\n");
            let clock = Arc::new(ManualClock::default());
            let engine = Engine::with_clock(spec(AFTER_JOB, Duration::from_secs(20)), clock.clone());
            engine.run(&s.layout, &s.src, &s.log, json!({ "op": "work" }), |_, _| {}).unwrap();
            let first = pid(&engine).unwrap();
            clock.wait_for_sleepers(1);
            let old_reaper = engine.shared.reaper.lock().unwrap().take().unwrap();
            clock.advance(AFTER_JOB_GRACE);
            while engine.lock_child().is_some() {
                std::thread::yield_now();
            }
            assert!(!gone(first), "the old worker is still shutting down");
            engine.run(&s.layout, &s.src, &s.log, json!({ "op": "work" }), |_, _| {}).expect("the next job does not wait for the old worker to exit");
            let second = pid(&engine).unwrap();
            assert_ne!(second, first);
            old_reaper.join().unwrap();
            assert!(gone(first) && !crate::procs::tracked(first), "the retired worker is reaped");
            assert!(engine.alive(), "the new worker is left running");
            engine.shutdown();
            assert!(gone(second));
        }

        #[test]
        fn progress_for_the_job_reaches_the_caller_and_other_lines_are_ignored() {
            let s = stub(ECHO_WORKER);
            let engine = Engine::with_clock(spec(Duration::from_secs(600), Duration::from_secs(20)), Arc::new(ManualClock::default()));
            let mut seen = Vec::new();
            engine.run_queued_steps(&s.layout, &s.src, &s.log, json!({ "op": "work" }), |p| seen.push((p.stage.to_string(), p.value, p.part, p.parts))).unwrap();
            assert_eq!(seen, vec![("start".into(), 0.01, None, None), ("work".into(), 0.5, Some(1), Some(2))]);
            let mut plain = Vec::new();
            engine.run_queued(&s.layout, &s.src, &s.log, json!({ "op": "work" }), |stage, value| plain.push((stage.to_string(), value))).unwrap();
            assert_eq!(plain, vec![("work".to_string(), 0.5)], "a running worker does not report a start again");
            engine.shutdown();
        }

        #[test]
        fn a_worker_error_is_translated_and_the_worker_stays_loaded() {
            let s = stub(ECHO_WORKER);
            let engine = Engine::with_clock(spec(Duration::from_secs(600), Duration::from_secs(20)), Arc::new(ManualClock::default()));
            let failed = work(&engine, &s, json!({ "op": "fail", "kind": "no_face", "message": "nobody here" }));
            assert!(matches!(failed, Err(AppError::Validation(m)) if m == "no_face:nobody here"));
            let first = pid(&engine);
            work(&engine, &s, json!({ "op": "fail" })).unwrap_err();
            assert_eq!(pid(&engine), first, "an engine error does not restart the model");
            engine.shutdown();
        }

        #[test]
        fn a_crashed_worker_fails_its_job_and_the_next_job_starts_a_fresh_one() {
            let s = stub(ECHO_WORKER);
            let engine = Engine::with_clock(spec(Duration::from_secs(600), Duration::from_secs(20)), Arc::new(ManualClock::default()));
            work(&engine, &s, json!({ "op": "work" })).unwrap();
            let first = pid(&engine).unwrap();
            let crashed = work(&engine, &s, json!({ "op": "crash" }));
            assert!(matches!(crashed, Err(AppError::Model(m)) if m == crate::i18n::t(crate::talk::SPEC.texts.stopped)));
            assert!(gone(first) && !crate::procs::tracked(first), "the crashed worker is reaped");
            let next = work(&engine, &s, json!({ "op": "work" })).unwrap();
            assert_ne!(next["pid"].as_u64(), Some(first as u64));
            engine.shutdown();
        }

        #[test]
        fn a_job_that_outlives_its_timeout_is_killed() {
            let s = stub(ECHO_WORKER);
            let engine = Engine::with_clock(spec(Duration::from_secs(600), Duration::from_millis(300)), Arc::new(ManualClock::default()));
            work(&engine, &s, json!({ "op": "work" })).unwrap();
            let first = pid(&engine).unwrap();
            let hung = work(&engine, &s, json!({ "op": "hang" }));
            assert!(matches!(&hung, Err(AppError::Model(_))), "{hung:?}");
            assert!(gone(first) && !crate::procs::tracked(first));
        }

        #[test]
        fn cancelling_kills_a_running_job_and_stays_cancelled_until_armed_again() {
            let s = Arc::new(stub(ECHO_WORKER));
            let engine = Engine::with_clock(spec(Duration::from_secs(600), Duration::from_secs(60)), Arc::new(ManualClock::default()));
            work(&engine, &s, json!({ "op": "work" })).unwrap();
            let first = pid(&engine).unwrap();
            let job = {
                let (engine, s) = (engine.clone(), Arc::clone(&s));
                std::thread::spawn(move || engine.run_queued(&s.layout, &s.src, &s.log, json!({ "op": "hang" }), |_, _| {}))
            };
            while !engine.busy() {
                std::thread::yield_now();
            }
            engine.cancel();
            let cancelled = job.join().unwrap();
            assert!(matches!(cancelled, Err(AppError::Validation(m)) if m == crate::i18n::t(crate::talk::SPEC.texts.cancelled)));
            assert!(gone(first) && !crate::procs::tracked(first));
            assert!(engine.run_queued(&s.layout, &s.src, &s.log, json!({ "op": "work" }), |_, _| {}).is_err(), "a cancelled engine refuses until it is armed");
            assert!(work(&engine, &s, json!({ "op": "work" })).is_ok(), "a step job arms itself when it is served");
            engine.cancel();
            engine.arm();
            assert!(engine.run_queued(&s.layout, &s.src, &s.log, json!({ "op": "work" }), |_, _| {}).is_ok());
            engine.shutdown();
        }

        #[test]
        fn a_cancel_before_the_queued_job_is_served_ends_the_idle_worker_and_forgets_it() {
            let s = Arc::new(stub(ECHO_WORKER));
            let engine = Engine::with_clock(spec(Duration::from_secs(600), Duration::from_secs(60)), Arc::new(ManualClock::default()));
            work(&engine, &s, json!({ "op": "work" })).unwrap();
            let first = pid(&engine).unwrap();
            let held = engine.shared.io.lock().unwrap();
            let job = {
                let (engine, s) = (engine.clone(), Arc::clone(&s));
                std::thread::spawn(move || engine.run_queued(&s.layout, &s.src, &s.log, json!({ "op": "work" }), |_, _| {}))
            };
            while !engine.waiting() {
                std::thread::yield_now();
            }
            engine.cancel();
            drop(held);
            let cancelled = job.join().unwrap();
            assert!(matches!(cancelled, Err(AppError::Validation(m)) if m == crate::i18n::t(crate::talk::SPEC.texts.cancelled)));
            assert!(gone(first), "the idle worker is ended");
            assert!(!crate::procs::tracked(first), "an ended worker is no longer tracked, so its pid is never signalled again");
            assert!(pid(&engine).is_none());
            engine.arm();
            assert!(engine.run_queued(&s.layout, &s.src, &s.log, json!({ "op": "work" }), |_, _| {}).is_ok(), "an armed engine starts a fresh worker");
            engine.shutdown();
        }

        #[test]
        fn a_worker_that_reports_fatal_or_never_starts_is_a_start_failure() {
            let fatal = stub("import json\nprint(json.dumps({'event': 'fatal'}), flush=True)\nimport time\ntime.sleep(60)\n");
            let engine = Engine::with_clock(spec(Duration::from_secs(600), Duration::from_secs(20)), Arc::new(ManualClock::default()));
            let failed = work(&engine, &fatal, json!({ "op": "work" }));
            assert!(matches!(failed, Err(AppError::Model(m)) if m == crate::i18n::t(crate::talk::SPEC.texts.start_failed)));
            assert!(!engine.alive(), "a worker that failed to start is not left running");
            let quits = stub("import sys\nsys.exit(1)\n");
            assert!(matches!(work(&engine, &quits, json!({ "op": "work" })), Err(AppError::Model(_))));
            let missing = stub(ECHO_WORKER);
            fs::remove_file(missing.layout.python()).unwrap();
            let refused = work(&engine, &missing, json!({ "op": "work" }));
            assert!(matches!(&refused, Err(AppError::Model(_))), "{refused:?}");
        }

        #[test]
        fn dropping_the_last_engine_handle_ends_its_worker() {
            let s = stub(ECHO_WORKER);
            let engine = Engine::with_clock(spec(Duration::from_secs(600), Duration::from_secs(20)), Arc::new(ManualClock::default()));
            work(&engine, &s, json!({ "op": "work" })).unwrap();
            let first = pid(&engine).unwrap();
            drop(engine);
            assert!(gone(first) && !crate::procs::tracked(first), "an idle timer does not keep a dropped engine alive");
        }

        #[test]
        fn the_worker_gets_its_root_thread_count_and_offline_environment() {
            let s = stub("import json, os, sys\nprint(json.dumps({'event': 'ready'}), flush=True)\nfor line in sys.stdin:\n    r = json.loads(line)\n    print(json.dumps({'event': 'done', 'id': r['id'], 'env': {k: os.environ.get(k) for k in ['BS_TEST_ROOT', 'BS_TEST_THREADS', 'HF_HUB_OFFLINE', 'TORCH_HOME']}, 'cwd': os.getcwd()}), flush=True)\n");
            let engine = Engine::with_clock(spec(Duration::from_secs(600), Duration::from_secs(20)), Arc::new(ManualClock::default()));
            let reply = work(&engine, &s, json!({ "op": "env" })).unwrap();
            let root = s.layout.root.canonicalize().unwrap();
            assert_eq!(reply["env"]["BS_TEST_ROOT"].as_str().map(PathBuf::from).unwrap().canonicalize().unwrap(), root);
            assert_eq!(reply["env"]["BS_TEST_THREADS"], "1");
            assert_eq!(reply["env"]["HF_HUB_OFFLINE"], "1", "engines never reach the network on their own");
            assert!(reply["env"]["TORCH_HOME"].as_str().is_some_and(|t| t.ends_with("torch")));
            assert_eq!(PathBuf::from(reply["cwd"].as_str().unwrap()).canonicalize().unwrap(), root);
            engine.shutdown();
        }

        #[test]
        fn installer_runs_report_their_last_lines_on_failure_and_stop_when_asked() {
            let dir = TempDir::new("uv");
            let l = Layout::new(dir.path(), "engine");
            let transfer = crate::fetch::Transfer::default();
            let texts = &crate::voice::SPEC.texts;
            let _seams = crate::seams::test::install(crate::seams::test::Seams::default());
            let script = |name: &str, body: &str| fake_program(&dir.join(name), &format!("import os, sys, time\n{body}\n"));
            let ok = script("ok", "sys.exit(0 if os.environ.get('UV_NO_CONFIG') == '1' and os.environ.get('UV_CACHE_DIR') and not os.environ.get('VIRTUAL_ENV') else 9)");
            run_uv(&ok, &l, &[], &transfer, texts).unwrap();
            let failing = script("fail", "for i in range(1, 9):\n    sys.stderr.write('line%d\\n' % i)\nsys.exit(4)");
            let Err(AppError::Model(message)) = run_uv(&failing, &l, &[], &transfer, texts) else { panic!("a failing installer is an error") };
            assert!(message.contains("line8") && message.contains("line3") && !message.contains("line2"), "{message}");
            let missing = run_uv(&dir.join("nope"), &l, &[], &transfer, texts);
            assert!(matches!(missing, Err(AppError::Model(_))));
            let slow = script("slow", "time.sleep(60)");
            let stopper = std::sync::Arc::new(crate::fetch::Transfer::default());
            let stopping = std::sync::Arc::clone(&stopper);
            let run = std::thread::spawn(move || run_uv(&slow, &Layout::new(Path::new("/nonexistent"), "x"), &[], &stopping, &crate::voice::SPEC.texts));
            stopper.request(false);
            assert!(matches!(run.join().unwrap(), Err(AppError::Cancelled(_))), "a stopped install ends at once");
            assert!(matches!(run_uv(&ok, &l, &[], &stopper, texts), Err(AppError::Cancelled(_))), "a stopped transfer does not start the installer");
            let requirements = dir.join("requirements.txt");
            let pip = script("pip", &format!("open({:?}, 'w').write(' '.join(sys.argv[1:]))", dir.join("args").to_string_lossy()));
            pip_install(&pip, &l, &requirements, &transfer, texts).unwrap();
            let args = fs::read_to_string(dir.join("args")).unwrap();
            assert!(args.contains("--require-hashes") && args.contains(&locked(&requirements).to_string_lossy().into_owned()), "{args}");
        }
    }
}

#[cfg(test)]
mod pure_tests {
    use super::*;
    use crate::media_harness::TempDir;

    #[test]
    fn a_layout_keeps_every_part_of_an_engine_under_its_own_folder() {
        let l = Layout::new(Path::new("/models"), "voice");
        for part in [&l.downloads, &l.root, &l.env, &l.python_store, &l.cache] {
            assert!(part.starts_with("/models/voice"));
        }
        assert!(l.python().starts_with(&l.env));
        assert_eq!(locked(Path::new("/e/requirements.txt")), Path::new("/e/requirements.lock"));
    }

    #[test]
    fn thread_counts_stay_in_a_sane_range() {
        assert!((2..=12).contains(&worker_threads()));
        let background = background_threads();
        assert!(background >= 1 && background <= std::thread::available_parallelism().unwrap().get());
    }

    #[test]
    fn installer_lookup_uses_the_folder_next_to_the_app() {
        let dir = TempDir::new("exe");
        let seams = crate::seams::test::install(crate::seams::test::Seams { exe_dir: Some(dir.path().to_path_buf()), ..Default::default() });
        assert!(matches!(uv_path(&crate::voice::SPEC.texts), Err(AppError::Model(_))), "no installer shipped next to the app");
        fs::write(dir.join(if cfg!(windows) { "uv.exe" } else { "uv" }), b"").unwrap();
        assert_eq!(uv_path(&crate::voice::SPEC.texts).unwrap(), dir.join(if cfg!(windows) { "uv.exe" } else { "uv" }));
        drop(seams);
    }

    mod integration {
        use super::*;

        #[test]
        fn archives_unpack_inside_their_folder_and_copies_keep_the_tree() {
            let dir = TempDir::new("tar");
            let mut builder = tar::Builder::new(Vec::new());
            for (name, body) in [("a/b.txt", b"b".as_slice()), ("__MACOSX/a/x", b"x".as_slice()), ("a/.DS_Store", b"d".as_slice())] {
                let mut header = tar::Header::new_gnu();
                header.set_size(body.len() as u64);
                header.set_mode(0o644);
                header.set_cksum();
                builder.append_data(&mut header, name, body).unwrap();
            }
            let mut header = tar::Header::new_gnu();
            header.set_size(4);
            header.set_mode(0o644);
            header.as_gnu_mut().unwrap().name[..12].copy_from_slice(b"../escape.tx");
            header.set_cksum();
            builder.append(&header, b"evil".as_slice()).unwrap();
            let archive = dir.join("a.tar");
            fs::write(&archive, builder.into_inner().unwrap()).unwrap();
            let into = dir.join("out");
            let _ = extract_tar(&archive, &into);
            assert_eq!(fs::read(into.join("a/b.txt")).unwrap(), b"b");
            assert!(!into.join("__MACOSX").exists() && !into.join("a/.DS_Store").exists());
            assert!(!dir.join("escape.tx").exists(), "an entry cannot climb out of the folder");
            let copy = dir.join("copy");
            copy_tree(&into, &copy).unwrap();
            assert_eq!(fs::read(copy.join("a/b.txt")).unwrap(), b"b");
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
