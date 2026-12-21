use std::fs;
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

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
    done: Option<std::sync::mpsc::Sender<()>>,
}

impl Watchdog {
    pub(crate) fn arm(child: Arc<Mutex<Option<Child>>>, timeout: Duration) -> Self {
        let (done, finished) = std::sync::mpsc::channel::<()>();
        std::thread::spawn(move || {
            if matches!(finished.recv_timeout(timeout), Err(std::sync::mpsc::RecvTimeoutError::Timeout)) {
                if let Ok(mut slot) = child.lock() {
                    if let Some(c) = slot.as_mut() {
                        let _ = c.kill();
                    }
                }
            }
        });
        Watchdog { done: Some(done) }
    }
}

impl Drop for Watchdog {
    fn drop(&mut self) {
        self.done.take();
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

    pub fn busy(&self) -> bool {
        self.worker.busy()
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_take_is_healthy_only_when_it_ends_cleanly_with_a_plausible_length() {
        let rate = 16_000;
        let loud = vec![0.3f32; rate as usize * 2];
        let text = "a".repeat(28);
        assert!(assess(&text, &loud, rate, "eos").0);
        assert!(!assess(&text, &loud, rate, "max_length").0, "a take cut by the length limit is not clean");
        assert!(!assess(&text, &vec![0.3f32; rate as usize * 10], rate, "eos").0, "far too long");
        assert!(!assess(&text, &vec![0.001f32; rate as usize * 2], rate, "eos").0, "too quiet");
        assert!(assess(&text, &loud, rate, "eos").1 < assess(&text, &vec![0.3f32; rate as usize * 4], rate, "eos").1, "closer to the expected length scores better");
    }

    #[test]
    fn silence_is_trimmed_to_a_short_lead_and_tail() {
        let rate = 1000;
        let mut samples = vec![0.0f32; 500];
        samples.extend(vec![0.5f32; 100]);
        samples.extend(vec![0.0f32; 500]);
        let trimmed = trim_silence(&samples, rate);
        assert_eq!(trimmed.len(), 40 + 100 + 139);
        let quiet = vec![0.0f32; 10];
        assert_eq!(trim_silence(&quiet, rate).len(), 10, "pure silence is left alone");
    }

    #[test]
    fn halves_prefer_a_punctuation_boundary_near_the_middle() {
        assert_eq!(halves("one two three"), None);
        assert_eq!(halves("one two, three four five six").unwrap(), ("one two,".into(), "three four five six".into()));
        let (left, right) = halves("alpha beta gamma delta epsilon zeta").unwrap();
        assert_eq!(format!("{left} {right}"), "alpha beta gamma delta epsilon zeta");
        assert!(!left.is_empty() && !right.is_empty());
    }

    mod integration {
        use super::*;
        use crate::media_harness::{link_python, write_worker, TempDir, VOICE_WORKER};

        struct Rig {
            dir: TempDir,
            layout: Layout,
            engine_dir: PathBuf,
            reference: PathBuf,
        }

        fn rig() -> Rig {
            let dir = TempDir::new("tts");
            let layout = Layout::new(dir.path(), "voice");
            fs::create_dir_all(&layout.root).unwrap();
            link_python(&layout.python());
            let engine_dir = dir.join("engine-src");
            write_worker(&engine_dir, VOICE_WORKER);
            let reference = dir.join("reference.wav");
            audio::write_wav(&reference, &vec![0.2f32; 16_000 * 4]).unwrap();
            Rig { dir, layout, engine_dir, reference }
        }

        fn say<'a>(rig: &'a Rig, text: &'a str, output: &'a Path) -> LongRequest<'a> {
            LongRequest {
                layout: &rig.layout,
                engine: &rig.engine_dir,
                reference: &rig.reference,
                reference_text: "hello there",
                text,
                output,
                work_dir: output.parent().unwrap(),
                log_path: &rig.layout.base,
            }
        }

        fn takes(rig: &Rig) -> Vec<String> {
            fs::read_to_string(rig.dir.join("jobs").join("attempt.wav.log")).unwrap_or_default().lines().map(str::to_string).collect()
        }

        fn run(engine: &Engine, rig: &Rig, text: &str) -> (AppResult<Synthesis>, Vec<usize>, PathBuf) {
            let output = rig.dir.join("jobs").join("out.wav");
            fs::create_dir_all(rig.dir.join("logs")).unwrap();
            let request = LongRequest { log_path: &rig.dir.join("logs").join("engine.log"), ..say(rig, text, &output) };
            let mut parts = Vec::new();
            let result = engine.synthesize(&request, |s| parts.push(s.index));
            (result, parts, output)
        }

        #[test]
        fn long_text_is_spoken_in_parts_and_joined_into_one_file() {
            let r = rig();
            let engine = Engine::new();
            let sentence = "This sentence is long enough to count as a real part of a longer letter. ";
            let text = sentence.repeat(6);
            let (result, parts, output) = run(&engine, &r, &text);
            let synthesis = result.unwrap();
            let total = split_text(&text, CHUNK_CHARS).len();
            assert!(total > 1);
            assert_eq!(parts, (1..=total).collect::<Vec<_>>(), "every part is announced in order");
            let (samples, rate) = audio::read_wav_any(&output).unwrap();
            assert_eq!((samples.len(), rate), (synthesis.samples, synthesis.sample_rate));
            assert_eq!(takes(&r).len(), total, "healthy parts need one take each");
            engine.shutdown();
        }

        #[test]
        fn an_unhealthy_take_is_retried_and_a_clean_one_wins() {
            let r = rig();
            let engine = Engine::new();
            let (result, _, _) = run(&engine, &r, "Say this once please, my friend.");
            result.unwrap();
            assert_eq!(takes(&r).len(), 2);
            let (result, _, _) = run(&engine, &r, "Then mumble a little, kindly.");
            result.unwrap();
            assert_eq!(takes(&r).iter().filter(|t| t.contains("mumble")).count(), MAX_ATTEMPTS, "a take without a clean ending is retried, then the best is kept");
            engine.shutdown();
        }

        #[test]
        fn a_part_that_never_sounds_right_is_split_and_finally_refused() {
            let r = rig();
            let engine = Engine::new();
            let (result, _, output) = run(&engine, &r, "stretch me");
            assert!(matches!(&result, Err(AppError::Model(m)) if *m == crate::t!("core.tts.chunk_failed")), "{:?}", result.err());
            assert!(!output.exists(), "a failed synthesis leaves no file");
            let (result, _, _) = run(&engine, &r, &["stretch"; 16].join(" "));
            assert!(matches!(&result, Err(AppError::Model(m)) if *m == crate::t!("core.tts.chunk_failed_simplify")), "{:?}", result.err());
            let said = takes(&r);
            assert!(said.iter().any(|t| t.split_whitespace().count() == 8) && said.iter().any(|t| t.split_whitespace().count() == 4), "the text was halved twice: {said:?}");
            engine.shutdown();
        }

        #[test]
        fn engine_failures_are_reported_with_the_part_they_hit() {
            let r = rig();
            let engine = Engine::new();
            let (result, _, _) = run(&engine, &r, "unreadable");
            assert!(matches!(&result, Err(AppError::Validation(m)) if *m == crate::t!("core.tts.reference_unreadable")));
            assert_eq!(takes(&r).len(), 1, "a bad reference is not retried");
            let first = "A perfectly ordinary opening sentence that will be spoken without any trouble at all here. ".repeat(3);
            let (result, parts, _) = run(&engine, &r, &format!("{first}\nNow this part is broken."));
            let Err(AppError::Model(message)) = result else { panic!("a failing engine is a model error") };
            assert!(message.contains("device lost") && !message.contains("trace"), "{message}");
            assert!(message.contains(&(parts.len() + 1).to_string()), "the failing part is named: {message}");
            let (result, _, _) = run(&engine, &r, "silent words");
            assert!(matches!(&result, Err(AppError::Model(m)) if *m == crate::t!("core.tts.chunk_failed")));
            let (result, _, _) = run(&engine, &r, "   ");
            assert!(matches!(&result, Err(AppError::Validation(m)) if *m == crate::t!("core.tts.empty_text")));
            engine.shutdown();
        }

        #[test]
        fn one_synthesis_at_a_time_and_finishing_the_part_stops_after_it() {
            let r = rig();
            let engine = Engine::new();
            let guard = engine.lock.lock().unwrap();
            let (result, _, _) = run(&engine, &r, "Hello there.");
            assert!(matches!(&result, Err(AppError::Validation(m)) if *m == crate::t!("core.tts.busy")));
            engine.finish_current_part();
            assert!(engine.cancelled.load(Ordering::SeqCst), "a running synthesis is told to stop after its part");
            drop(guard);
            engine.prepare(&r.layout, &r.engine_dir, &r.reference, "hello", &r.dir.join("prepare.log")).unwrap();
            let sentence = "Every part of this letter is long enough to stand alone as one spoken piece. ";
            let output = r.dir.join("jobs").join("out.wav");
            let log = r.dir.join("engine.log");
            let text = sentence.repeat(6);
            let request = LongRequest { log_path: &log, ..say(&r, &text, &output) };
            let stopper = engine.clone();
            let result = engine.synthesize(&request, |_| stopper.cancel());
            assert!(matches!(&result, Err(AppError::Validation(m)) if *m == crate::t!("core.tts.cancelled")), "{:?}", result.err());
            assert!(!output.exists());
            engine.shutdown();
        }
    }
}
