use std::fs;
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::audio::{self, WavWriter};
use crate::error::{AppError, AppResult};
use crate::pyengine::Layout;
use crate::voice::split_text;

pub const CHUNK_CHARS: usize = 240;
const CHUNK_GAP_MS: u32 = 280;
const CHARS_PER_SECOND: f64 = 14.0;
const MAX_ATTEMPTS: usize = 3;

fn cancelled_error() -> AppError {
    AppError::Validation(crate::t!("core.tts.cancelled"))
}

#[derive(Clone)]
pub struct Engine {
    worker: crate::voice::Engine,
    lock: Arc<Mutex<()>>,
    cancelled: Arc<AtomicBool>,
}

pub struct LongRequest<'a> {
    pub layout: &'a Layout,
    pub engine: &'a Path,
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
    pub fn new() -> Self {
        Engine { worker: crate::voice::engine(), lock: Arc::default(), cancelled: Arc::default() }
    }

    fn generate(&self, request: &LongRequest<'_>, text: &str, seed: u32, scratch: &Path) -> AppResult<(Vec<f32>, u32, String)> {
        let _ = fs::remove_file(scratch);
        let message = json!({
            "op": "synthesize",
            "reference_audio": request.reference.to_string_lossy(),
            "reference_text": request.reference_text,
            "text": text,
            "output": scratch.to_string_lossy(),
            "seed": seed,
        });
        let reply = self.worker.run_queued(request.layout, request.engine, request.log_path, message, |_, _| {})?;
        if !scratch.is_file() {
            return Err(AppError::Model(crate::t!("core.tts.chunk_failed")));
        }
        let (samples, rate) = audio::read_wav_any(scratch)?;
        let _ = fs::remove_file(scratch);
        let stop = reply.get("stop_reason").and_then(Value::as_str).unwrap_or("").to_string();
        Ok((samples, rate, stop))
    }

    fn chunk(&self, request: &LongRequest<'_>, text: &str, depth: u8) -> AppResult<(Vec<f32>, u32)> {
        match self.chunk_attempts(request, text) {
            Ok(result) => Ok(result),
            Err(ChunkFailure::Split) if depth < 2 => {
                let (left, right) = halves(text).ok_or_else(|| AppError::Model(crate::t!("core.tts.chunk_failed")))?;
                let (mut a, rate) = self.chunk(request, &left, depth + 1)?;
                let (b, _) = self.chunk(request, &right, depth + 1)?;
                a.extend(std::iter::repeat_n(0.0, rate as usize * 120 / 1000));
                a.extend_from_slice(&b);
                Ok((a, rate))
            }
            Err(ChunkFailure::Split) => Err(AppError::Model(crate::t!("core.tts.chunk_failed_simplify"))),
            Err(ChunkFailure::Fatal(err)) => Err(err),
        }
    }

    fn chunk_attempts(&self, request: &LongRequest<'_>, text: &str) -> Result<(Vec<f32>, u32), ChunkFailure> {
        let scratch = request.work_dir.join("attempt.wav");
        let mut best: Option<Attempt> = None;
        let mut restarts = 0;
        let mut attempt = 0;
        while attempt < MAX_ATTEMPTS {
            if self.cancelled.load(Ordering::SeqCst) {
                return Err(ChunkFailure::Fatal(cancelled_error()));
            }
            attempt += 1;
            let seed = crate::voice::new_seed();
            match self.generate(request, text, seed, &scratch) {
                Ok((samples, rate, stop)) => {
                    let (healthy, score) = assess(text, &samples, rate, &stop);
                    if healthy {
                        return Ok((samples, rate));
                    }
                    if best.as_ref().is_none_or(|b| !b.healthy && score < b.score) && !samples.is_empty() {
                        best = Some(Attempt { samples, rate, score, healthy });
                    }
                }
                Err(err) => {
                    if self.cancelled.load(Ordering::SeqCst) {
                        return Err(ChunkFailure::Fatal(cancelled_error()));
                    }
                    if matches!(err, AppError::Validation(_)) {
                        return Err(ChunkFailure::Fatal(err));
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
            if b.score < 1.2 {
                return Ok((b.samples, b.rate));
            }
        }
        if halves(text).is_some() {
            Err(ChunkFailure::Split)
        } else {
            Err(ChunkFailure::Fatal(AppError::Model(crate::t!("core.tts.chunk_failed"))))
        }
    }

    pub fn synthesize<F>(&self, request: &LongRequest<'_>, mut on_segment: F) -> AppResult<Synthesis>
    where
        F: FnMut(Segment),
    {
        let _guard = self.lock.try_lock().map_err(|_| AppError::Validation(crate::t!("core.tts.busy")))?;
        self.cancelled.store(false, Ordering::SeqCst);
        self.worker.arm();
        let chunks = split_text(request.text, CHUNK_CHARS);
        if chunks.is_empty() {
            return Err(AppError::Validation(crate::t!("core.tts.empty_text")));
        }
        let _ = fs::remove_dir_all(request.work_dir);
        fs::create_dir_all(request.work_dir)?;
        let total = chunks.len();
        let result = (|| -> AppResult<Synthesis> {
            let mut segments: Vec<PathBuf> = Vec::with_capacity(total);
            let mut rate = 48_000;
            for (i, chunk) in chunks.iter().enumerate() {
                let (samples, chunk_rate) = self.chunk(request, chunk, 0).map_err(|err| match err {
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
            if self.cancelled.load(Ordering::SeqCst) {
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
        result
    }

    pub fn prepare(&self, layout: &Layout, engine: &Path, reference: &Path, reference_text: &str, log_path: &Path) -> AppResult<()> {
        if self.lock.try_lock().is_err() {
            return Ok(());
        }
        let message = json!({
            "op": "prepare",
            "reference_audio": reference.to_string_lossy(),
            "reference_text": reference_text,
        });
        self.worker.run_queued_steps(layout, engine, log_path, message, |_| {})?;
        Ok(())
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
        self.worker.cancel();
    }

    pub fn finish_current_part(&self) {
        if self.lock.try_lock().is_err() {
            self.cancelled.store(true, Ordering::SeqCst);
        }
    }

    pub fn shutdown(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
        self.worker.shutdown();
    }
}
