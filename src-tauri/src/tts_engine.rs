use std::fs::{self, File};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

use crate::audio::{self, WavWriter};
use crate::error::{AppError, AppResult};
use crate::voice::split_text;

pub const CHUNK_CHARS: usize = 240;
const CHUNK_GAP_MS: u32 = 280;
const FRAMES_PER_SECOND: f64 = 21.5;
const CHARS_PER_SECOND: f64 = 14.0;
const READY_TIMEOUT: Duration = Duration::from_secs(180);
const CHUNK_TIMEOUT: Duration = Duration::from_secs(420);
const IDLE_SHUTDOWN: Duration = Duration::from_secs(600);
const MAX_ATTEMPTS: usize = 3;

pub fn runtime_path() -> AppResult<PathBuf> {
    let exe = std::env::current_exe()?;
    let dir = exe
        .parent()
        .ok_or_else(|| AppError::Internal(crate::t!("core.tts.app_dir_missing")))?;
    let candidate = dir.join(if cfg!(windows) { "audio8-worker.exe" } else { "audio8-worker" });
    if candidate.is_file() {
        Ok(candidate)
    } else {
        Err(AppError::Model(crate::t!("core.tts.engine_missing")))
    }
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
            return n.clamp(2, 12);
        }
    }
    std::thread::available_parallelism()
        .map(|n| (n.get() / 2).clamp(2, 12))
        .unwrap_or(4)
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn cancelled_error() -> AppError {
    AppError::Validation(crate::t!("core.tts.cancelled"))
}

struct Io {
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    model_dir: PathBuf,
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

pub struct LongRequest<'a> {
    pub model_dir: &'a Path,
    pub reference: &'a Path,
    pub reference_text: &'a str,
    pub text: &'a str,
    pub output: &'a Path,
    pub work_dir: &'a Path,
    pub log_path: &'a Path,
}

pub struct Segment {
    pub index: usize,
    pub total: usize,
    pub path: PathBuf,
    pub duration_ms: i64,
}

pub struct Synthesis {
    pub samples: usize,
    pub sample_rate: u32,
}

struct Attempt {
    samples: Vec<f32>,
    rate: u32,
    score: f64,
    healthy: bool,
}

enum ChunkFailure {
    Split,
    Fatal(AppError),
}

type Generated = Result<(Vec<f32>, u32, String), String>;

pub(crate) struct Watchdog {
    done: Arc<AtomicBool>,
}

impl Watchdog {
    pub(crate) fn arm(child: Arc<Mutex<Option<Child>>>, timeout: Duration) -> Self {
        let done = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&done);
        std::thread::spawn(move || {
            let deadline = Instant::now() + timeout;
            while Instant::now() < deadline {
                if flag.load(Ordering::SeqCst) {
                    return;
                }
                std::thread::sleep(Duration::from_millis(200));
            }
            if !flag.load(Ordering::SeqCst) {
                if let Ok(mut slot) = child.lock() {
                    if let Some(c) = slot.as_mut() {
                        let _ = c.kill();
                    }
                }
            }
        });
        Watchdog { done }
    }
}

impl Drop for Watchdog {
    fn drop(&mut self) {
        self.done.store(true, Ordering::SeqCst);
    }
}

fn expected_seconds(text: &str) -> f64 {
    (text.chars().count() as f64 / CHARS_PER_SECOND).max(0.8)
}

fn max_frames_for(text: &str) -> u32 {
    let frames = expected_seconds(text) * FRAMES_PER_SECOND * 2.6 + 48.0;
    frames.clamp(128.0, 1_500.0) as u32
}

fn assess(text: &str, samples: &[f32], rate: u32, stop_reason: &str) -> (bool, f64) {
    let seconds = samples.len() as f64 / rate.max(1) as f64;
    let ratio = seconds / expected_seconds(text);
    let peak = samples.iter().fold(0.0f32, |m, s| m.max(s.abs()));
    let healthy = stop_reason == "eos" && (0.4..=2.3).contains(&ratio) && peak > 0.02;
    (healthy, ratio.max(1e-3).ln().abs())
}

fn trim_silence(samples: &[f32], rate: u32) -> &[f32] {
    let threshold = 0.012;
    let lead = rate as usize * 40 / 1000;
    let tail = rate as usize * 140 / 1000;
    let Some(first) = samples.iter().position(|s| s.abs() > threshold) else {
        return samples;
    };
    let last = samples.iter().rposition(|s| s.abs() > threshold).unwrap_or(first);
    &samples[first.saturating_sub(lead)..(last + tail).min(samples.len())]
}

fn halves(text: &str) -> Option<(String, String)> {
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.len() < 4 {
        return None;
    }
    let total: usize = text.chars().count();
    let mut acc = 0;
    let mut cut = words.len() / 2;
    for (i, w) in words.iter().enumerate() {
        acc += w.chars().count() + 1;
        if acc >= total / 2 {
            cut = (i + 1).clamp(1, words.len() - 1);
            break;
        }
    }
    let boundary = words[..words.len() - 1]
        .iter()
        .enumerate()
        .filter(|(_, w)| w.ends_with([',', ';', ':', '.', '!', '?']))
        .map(|(i, _)| i + 1)
        .min_by_key(|i| i.abs_diff(cut));
    let cut = boundary.filter(|b| b.abs_diff(cut) <= words.len() / 4).unwrap_or(cut);
    Some((words[..cut].join(" "), words[cut..].join(" ")))
}

pub(crate) fn reap(child: Option<Child>) {
    if let Some(mut child) = child {
        let _ = child.kill();
        let _ = child.wait();
        crate::procs::unregister(child.id());
    }
}

impl Engine {
    fn lock_child(&self) -> MutexGuard<'_, Option<Child>> {
        self.0.child.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn kill(&self) {
        let child = self.lock_child().take();
        reap(child);
    }

    fn spawn(&self, model_dir: &Path, log_path: &Path) -> AppResult<Io> {
        self.kill();
        let runtime = runtime_path()?;
        let threads = worker_threads();
        let gpu_layers = if cfg!(target_os = "macos") && cfg!(target_arch = "aarch64") { "99" } else { "0" };
        let log = File::create(log_path)?;
        let mut command = Command::new(&runtime);
        command
            .arg("--audio8-model-dir")
            .arg(model_dir)
            .args(["--threads", &threads.to_string(), "--gpu-layers", gpu_layers])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::from(log));
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        let mut child = command
            .spawn()
            .map_err(|e| AppError::Model(crate::t!("core.tts.start_failed", error = e)))?;
        let Some(stdin) = child.stdin.take() else {
            reap(Some(child));
            return Err(AppError::Internal(crate::t!("core.tts.stdin_failed")));
        };
        let Some(stdout) = child.stdout.take() else {
            reap(Some(child));
            return Err(AppError::Internal(crate::t!("core.tts.stdout_failed")));
        };
        crate::procs::adopt(child.id());
        *self.lock_child() = Some(child);
        let mut io = Io { stdin, stdout: BufReader::new(stdout), model_dir: model_dir.to_path_buf() };
        let ready = self.read_message(&mut io, READY_TIMEOUT)?;
        match ready.get("event").and_then(Value::as_str) {
            Some("ready") => Ok(io),
            _ => {
                self.kill();
                let unknown = crate::t!("core.tts.unknown_error");
                let detail = ready.get("message").and_then(Value::as_str).unwrap_or(&unknown);
                Err(AppError::Model(crate::t!("core.tts.model_load_failed", detail = detail)))
            }
        }
    }

    fn read_message(&self, io: &mut Io, timeout: Duration) -> AppResult<Value> {
        let _watchdog = Watchdog::arm(Arc::clone(&self.0.child), timeout);
        loop {
            let mut line = String::new();
            let read = io.stdout.read_line(&mut line);
            if self.0.cancelled.load(Ordering::SeqCst) {
                return Err(cancelled_error());
            }
            match read {
                Ok(0) | Err(_) => {
                    return Err(AppError::Model(crate::t!("core.tts.stopped")));
                }
                Ok(_) => {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    if let Ok(value) = serde_json::from_str::<Value>(trimmed) {
                        return Ok(value);
                    }
                }
            }
        }
    }

    fn ensure<'g>(&self, slot: &'g mut Option<Io>, model_dir: &Path, log_path: &Path) -> AppResult<&'g mut Io> {
        let alive = self.lock_child().as_mut().map(|c| matches!(c.try_wait(), Ok(None))).unwrap_or(false);
        let usable = alive && slot.as_ref().map(|io| io.model_dir == model_dir).unwrap_or(false);
        if !usable {
            *slot = None;
            *slot = Some(self.spawn(model_dir, log_path)?);
        }
        slot.as_mut().ok_or_else(|| AppError::Internal(crate::t!("core.tts.stopped")))
    }

    fn generate(
        &self,
        slot: &mut Option<Io>,
        request: &LongRequest<'_>,
        text: &str,
        seed: u32,
        scratch: &Path,
    ) -> AppResult<Generated> {
        let _ = fs::remove_file(scratch);
        let message = json!({
            "op": "synthesize",
            "id": seed.to_string(),
            "reference_audio": request.reference.to_string_lossy(),
            "reference_text": request.reference_text,
            "text": text,
            "output": scratch.to_string_lossy(),
            "seed": seed,
            "max_frames": max_frames_for(text),
        });
        let io = self.ensure(slot, request.model_dir, request.log_path)?;
        let mut line = serde_json::to_string(&message).map_err(|e| AppError::Internal(e.to_string()))?;
        line.push('\n');
        if io.stdin.write_all(line.as_bytes()).and_then(|_| io.stdin.flush()).is_err() {
            *slot = None;
            return Err(AppError::Model(crate::t!("core.tts.request_failed")));
        }
        let reply = match self.read_message(io, CHUNK_TIMEOUT) {
            Ok(reply) => reply,
            Err(err) => {
                *slot = None;
                return Err(err);
            }
        };
        match reply.get("event").and_then(Value::as_str) {
            Some("done") => {
                let stop = reply.get("stop_reason").and_then(Value::as_str).unwrap_or("").to_string();
                if !scratch.is_file() {
                    return Ok(Err("empty".into()));
                }
                let (samples, rate) = audio::read_wav_any(scratch)?;
                let _ = fs::remove_file(scratch);
                Ok(Ok((samples, rate, stop)))
            }
            Some("error") => Ok(Err(reply.get("kind").and_then(Value::as_str).unwrap_or("runtime").to_string())),
            _ => {
                *slot = None;
                Err(AppError::Model(crate::t!("core.tts.unexpected_reply")))
            }
        }
    }

    fn chunk(&self, slot: &mut Option<Io>, request: &LongRequest<'_>, text: &str, depth: u8) -> AppResult<(Vec<f32>, u32)> {
        match self.chunk_attempts(slot, request, text) {
            Ok(result) => Ok(result),
            Err(ChunkFailure::Split) if depth < 2 => {
                let (left, right) = halves(text).ok_or_else(|| AppError::Model(crate::t!("core.tts.chunk_failed")))?;
                let (mut a, rate) = self.chunk(slot, request, &left, depth + 1)?;
                let (b, _) = self.chunk(slot, request, &right, depth + 1)?;
                a.extend(std::iter::repeat_n(0.0, rate as usize * 120 / 1000));
                a.extend_from_slice(&b);
                Ok((a, rate))
            }
            Err(ChunkFailure::Split) => Err(AppError::Model(crate::t!("core.tts.chunk_failed_simplify"))),
            Err(ChunkFailure::Fatal(err)) => Err(err),
        }
    }

    fn chunk_attempts(&self, slot: &mut Option<Io>, request: &LongRequest<'_>, text: &str) -> Result<(Vec<f32>, u32), ChunkFailure> {
        let scratch = request.work_dir.join("attempt.wav");
        let mut best: Option<Attempt> = None;
        let mut restarts = 0;
        let mut wants_split = false;
        let mut attempt = 0;
        while attempt < MAX_ATTEMPTS {
            if self.0.cancelled.load(Ordering::SeqCst) {
                return Err(ChunkFailure::Fatal(cancelled_error()));
            }
            attempt += 1;
            let seed = crate::voice::new_seed();
            match self.generate(slot, request, text, seed, &scratch) {
                Ok(Ok((samples, rate, stop))) => {
                    let (healthy, score) = assess(text, &samples, rate, &stop);
                    if healthy {
                        return Ok((samples, rate));
                    }
                    if best.as_ref().is_none_or(|b| !b.healthy && score < b.score) && !samples.is_empty() {
                        best = Some(Attempt { samples, rate, score, healthy });
                    }
                    if stop == "max_frames" {
                        wants_split = true;
                    }
                }
                Ok(Err(kind)) => {
                    if kind == "context" || kind == "frame_budget" {
                        wants_split = true;
                        if kind == "context" {
                            break;
                        }
                    } else if kind == "reference" {
                        return Err(ChunkFailure::Fatal(AppError::Model(crate::t!("core.tts.reference_unreadable"))));
                    }
                }
                Err(err) => {
                    if self.0.cancelled.load(Ordering::SeqCst) {
                        return Err(ChunkFailure::Fatal(cancelled_error()));
                    }
                    restarts += 1;
                    if restarts > 2 {
                        return Err(ChunkFailure::Fatal(err));
                    }
                    attempt -= 1;
                }
            }
        }
        let _ = fs::remove_file(&scratch);
        if let Some(b) = best {
            if b.score < 1.2 || !wants_split {
                return Ok((b.samples, b.rate));
            }
        }
        if wants_split || halves(text).is_some() {
            Err(ChunkFailure::Split)
        } else {
            Err(ChunkFailure::Fatal(AppError::Model(crate::t!("core.tts.chunk_failed"))))
        }
    }

    pub fn synthesize<F>(&self, request: &LongRequest<'_>, mut on_segment: F) -> AppResult<Synthesis>
    where
        F: FnMut(Segment),
    {
        let mut guard = self
            .0
            .io
            .try_lock()
            .map_err(|_| AppError::Validation(crate::t!("core.tts.busy")))?;
        self.0.cancelled.store(false, Ordering::SeqCst);
        let chunks = split_text(request.text, CHUNK_CHARS);
        if chunks.is_empty() {
            return Err(AppError::Validation(crate::t!("core.tts.empty_text")));
        }
        let _ = fs::remove_dir_all(request.work_dir);
        fs::create_dir_all(request.work_dir)?;
        let total = chunks.len();
        let result = (|| -> AppResult<Synthesis> {
            let mut segments: Vec<PathBuf> = Vec::with_capacity(total);
            let mut rate = 44_100;
            for (i, chunk) in chunks.iter().enumerate() {
                let (samples, chunk_rate) = self.chunk(&mut guard, request, chunk, 0).map_err(|err| match err {
                    AppError::Model(message) if total > 1 => AppError::Model(crate::t!("core.tts.part_error", part = i + 1, message = message)),
                    other => other,
                })?;
                rate = chunk_rate;
                let trimmed = trim_silence(&samples, rate);
                let path = request.work_dir.join(format!("segment-{:04}.wav", i + 1));
                audio::write_wav_at(&path, trimmed, rate)?;
                segments.push(path.clone());
                on_segment(Segment {
                    index: i + 1,
                    total,
                    path,
                    duration_ms: (trimmed.len() as i64 * 1000) / rate as i64,
                });
            }
            if self.0.cancelled.load(Ordering::SeqCst) {
                return Err(cancelled_error());
            }
            let gap = vec![0.0f32; rate as usize * CHUNK_GAP_MS as usize / 1000];
            let mut writer = WavWriter::create(request.output, rate)?;
            for (i, path) in segments.iter().enumerate() {
                if i > 0 {
                    writer.write(&gap)?;
                }
                let (samples, _) = audio::read_wav_any(path)?;
                writer.write(&samples)?;
            }
            let written = writer.finish()?;
            Ok(Synthesis { samples: written, sample_rate: rate })
        })();
        if result.is_err() {
            let _ = fs::remove_file(request.output);
        }
        drop(guard);
        self.touch();
        result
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
            while Instant::now() < deadline {
                let exited = self.lock_child().as_mut().map(|c| !matches!(c.try_wait(), Ok(None))).unwrap_or(true);
                if exited {
                    break;
                }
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
            reap(slot.take());
        }
    }
}
