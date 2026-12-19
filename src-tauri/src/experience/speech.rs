use std::path::Path;
use std::sync::Mutex;

use ndarray::{Array1, Array2, Array3};
use ort::session::Session;
use ort::value::Tensor;
use rustfft::num_complex::Complex32;
use rustfft::FftPlanner;

use super::audio_in::RATE;
use crate::error::{AppError, AppResult};

const FRAME: usize = 400;
const SHIFT: usize = 160;
const FFT: usize = 512;
const MELS: usize = 80;
const VAD_FRAME: usize = 512;
const VAD_CONTEXT: usize = 64;

fn model_error(e: impl std::fmt::Display) -> AppError {
    AppError::Model(crate::t!("core.experience.speech_failed", detail = e))
}

fn threads() -> usize {
    std::thread::available_parallelism().map(|n| (n.get() / 2).clamp(1, 6)).unwrap_or(2)
}

fn session(env: &ort::environment::Environment, path: &Path) -> AppResult<Session> {
    Session::builder(env).map_err(model_error)?.with_intra_threads(threads()).map_err(model_error)?.commit_from_file(path).map_err(model_error)
}

struct MelBank {
    filters: Vec<Vec<(usize, f32)>>,
    window: Vec<f32>,
}

fn mel(f: f32) -> f32 {
    1127.0 * (1.0 + f / 700.0).ln()
}

impl MelBank {
    fn new() -> Self {
        let low = mel(20.0);
        let high = mel(RATE as f32 / 2.0);
        let step = (high - low) / (MELS as f32 + 1.0);
        let bins = FFT / 2;
        let filters = (0..MELS)
            .map(|m| {
                let (left, center, right) = (low + step * m as f32, low + step * (m as f32 + 1.0), low + step * (m as f32 + 2.0));
                (0..bins)
                    .filter_map(|k| {
                        let f = mel(k as f32 * RATE as f32 / FFT as f32);
                        let w = if f > left && f < right {
                            if f <= center {
                                (f - left) / (center - left)
                            } else {
                                (right - f) / (right - center)
                            }
                        } else {
                            0.0
                        };
                        (w > 0.0).then_some((k, w))
                    })
                    .collect()
            })
            .collect();
        let window = (0..FRAME).map(|i| (0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (FRAME as f32 - 1.0)).cos()).powf(0.85)).collect();
        Self { filters, window }
    }

    fn compute(&self, samples: &[f32], scale: f32, planner: &mut FftPlanner<f32>) -> Vec<[f32; MELS]> {
        if samples.len() < FRAME {
            return Vec::new();
        }
        let count = 1 + (samples.len() - FRAME) / SHIFT;
        let fft = planner.plan_fft_forward(FFT);
        let mut out = Vec::with_capacity(count);
        let mut buffer = vec![Complex32::new(0.0, 0.0); FFT];
        let mut frame = [0f32; FRAME];
        for i in 0..count {
            let slice = &samples[i * SHIFT..i * SHIFT + FRAME];
            let mean = slice.iter().sum::<f32>() / FRAME as f32 * scale;
            for (j, s) in slice.iter().enumerate() {
                frame[j] = s * scale - mean;
            }
            for j in (1..FRAME).rev() {
                frame[j] -= 0.97 * frame[j - 1];
            }
            frame[0] -= 0.97 * frame[0];
            for j in 0..FFT {
                buffer[j] = Complex32::new(if j < FRAME { frame[j] * self.window[j] } else { 0.0 }, 0.0);
            }
            fft.process(&mut buffer);
            let mut row = [0f32; MELS];
            for (m, filter) in self.filters.iter().enumerate() {
                let energy: f32 = filter.iter().map(|(k, w)| buffer[*k].norm_sqr() * w).sum();
                row[m] = energy.max(f32::EPSILON).ln();
            }
            out.push(row);
        }
        out
    }
}

pub struct Embedder {
    session: Mutex<Session>,
    bank: MelBank,
    planner: Mutex<FftPlanner<f32>>,
    scale: f32,
    input: String,
    output: String,
    pub dim: usize,
}

pub fn normalize(mut v: Vec<f32>) -> Vec<f32> {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 0.0 {
        v.iter_mut().for_each(|x| *x /= norm);
    }
    v
}

pub fn cosine(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

impl Embedder {
    pub fn load(env: &ort::environment::Environment, path: &Path) -> AppResult<Self> {
        let session = session(env, path)?;
        let (scale, dim) = {
            let meta = session.metadata().map_err(model_error)?;
            let scale = if meta.custom("normalize_samples").as_deref() == Some("0") { 32768.0 } else { 1.0 };
            let dim = meta.custom("output_dim").and_then(|d| d.parse().ok()).unwrap_or(256);
            (scale, dim)
        };
        let input = session.inputs().first().map(|i| i.name().to_string()).ok_or_else(|| model_error(crate::t!("core.experience.no_input")))?;
        let output = session.outputs().first().map(|o| o.name().to_string()).ok_or_else(|| model_error(crate::t!("core.experience.no_output")))?;
        Ok(Self { session: Mutex::new(session), bank: MelBank::new(), planner: Mutex::new(FftPlanner::new()), scale, input, output, dim })
    }

    pub fn embed(&self, samples: &[f32]) -> AppResult<Option<Vec<f32>>> {
        let feats = {
            let mut planner = self.planner.lock().map_err(|_| model_error("kilit"))?;
            self.bank.compute(samples, self.scale, &mut planner)
        };
        if feats.len() < 50 {
            return Ok(None);
        }
        let mut mean = [0f32; MELS];
        for row in &feats {
            for (m, v) in row.iter().enumerate() {
                mean[m] += v;
            }
        }
        mean.iter_mut().for_each(|m| *m /= feats.len() as f32);
        let mut input = Array3::<f32>::zeros((1, feats.len(), MELS));
        for (t, row) in feats.iter().enumerate() {
            for m in 0..MELS {
                input[[0, t, m]] = row[m] - mean[m];
            }
        }
        let tensor = Tensor::from_array(input).map_err(model_error)?;
        let mut session = self.session.lock().map_err(|_| model_error("kilit"))?;
        let outputs = session.run(ort::inputs![self.input.as_str() => tensor]).map_err(model_error)?;
        let (_, data) = outputs[self.output.as_str()].try_extract_tensor::<f32>().map_err(model_error)?;
        let v: Vec<f32> = data.to_vec();
        if v.len() != self.dim || v.iter().any(|x| !x.is_finite()) {
            return Err(model_error(crate::t!("core.experience.unexpected_output")));
        }
        Ok(Some(normalize(v)))
    }

    pub fn embed_long(&self, samples: &[f32]) -> AppResult<Option<Vec<f32>>> {
        let window = RATE * 8;
        if samples.len() <= window * 2 {
            return self.embed(samples);
        }
        let mut sum = vec![0f32; self.dim];
        let mut count = 0;
        for chunk in samples.chunks(window) {
            if let Some(v) = self.embed(chunk)? {
                sum.iter_mut().zip(&v).for_each(|(s, x)| *s += x);
                count += 1;
            }
        }
        Ok((count > 0).then(|| normalize(sum)))
    }
}

pub struct Vad {
    session: Mutex<Session>,
}

impl Vad {
    pub fn load(env: &ort::environment::Environment, path: &Path) -> AppResult<Self> {
        Ok(Self { session: Mutex::new(session(env, path)?) })
    }

    pub fn probabilities(&self, samples: &[f32]) -> AppResult<Vec<f32>> {
        let mut session = self.session.lock().map_err(|_| model_error("kilit"))?;
        let mut state = Array3::<f32>::zeros((2, 1, 128));
        let mut context = vec![0f32; VAD_CONTEXT];
        let mut out = Vec::with_capacity(samples.len() / VAD_FRAME + 1);
        for frame in samples.chunks(VAD_FRAME) {
            let mut input = Vec::with_capacity(VAD_CONTEXT + VAD_FRAME);
            input.extend_from_slice(&context);
            input.extend_from_slice(frame);
            input.resize(VAD_CONTEXT + VAD_FRAME, 0.0);
            context.copy_from_slice(&input[input.len() - VAD_CONTEXT..]);
            let tensor = Tensor::from_array(Array2::from_shape_vec((1, input.len()), input).map_err(model_error)?).map_err(model_error)?;
            let state_tensor = Tensor::from_array(state.clone()).map_err(model_error)?;
            let sr = Tensor::from_array(Array1::from_vec(vec![RATE as i64]).into_shape_with_order(()).map_err(model_error)?).map_err(model_error)?;
            let outputs = session.run(ort::inputs!["input" => tensor, "state" => state_tensor, "sr" => sr]).map_err(model_error)?;
            let (_, p) = outputs["output"].try_extract_tensor::<f32>().map_err(model_error)?;
            out.push(p.first().copied().unwrap_or(0.0));
            let (_, s) = outputs["stateN"].try_extract_tensor::<f32>().map_err(model_error)?;
            if s.len() == 256 {
                state = Array3::from_shape_vec((2, 1, 128), s.to_vec()).map_err(model_error)?;
            }
        }
        Ok(out)
    }
}

pub fn speech_regions(probs: &[f32], total: usize) -> Vec<(usize, usize)> {
    let frame_ms = VAD_FRAME * 1000 / RATE;
    let min_speech = 250 / frame_ms;
    let min_silence = 600 / frame_ms;
    let pad = RATE / 5;
    let mut regions: Vec<(usize, usize)> = Vec::new();
    let mut start: Option<usize> = None;
    let mut quiet = 0usize;
    for (i, p) in probs.iter().enumerate() {
        match start {
            None if *p >= 0.5 => {
                start = Some(i);
                quiet = 0;
            }
            Some(s) if *p < 0.35 => {
                quiet += 1;
                if quiet >= min_silence {
                    let end = i + 1 - quiet;
                    if end - s >= min_speech {
                        regions.push((s, end));
                    }
                    start = None;
                }
            }
            Some(_) => quiet = 0,
            None => {}
        }
    }
    if let Some(s) = start {
        let end = probs.len() - quiet.min(probs.len() - s);
        if end > s && end - s >= min_speech {
            regions.push((s, end));
        }
    }
    let mut merged: Vec<(usize, usize)> = Vec::new();
    for (s, e) in regions {
        let (a, b) = ((s * VAD_FRAME).saturating_sub(pad), (e * VAD_FRAME + pad).min(total));
        match merged.last_mut() {
            Some(last) if a <= last.1 => last.1 = last.1.max(b),
            _ => merged.push((a, b)),
        }
    }
    merged
}

struct Group {
    sum: Vec<f32>,
    count: usize,
    members: Vec<usize>,
    unit: Vec<f32>,
}

pub fn cluster(embeddings: &[Vec<f32>], threshold: f32) -> Vec<usize> {
    let mut sums: Vec<Vec<f32>> = Vec::new();
    let mut units: Vec<Vec<f32>> = Vec::new();
    let mut counts: Vec<usize> = Vec::new();
    let mut first: Vec<usize> = Vec::with_capacity(embeddings.len());
    let tight = (threshold + 0.15).min(0.9);
    for e in embeddings {
        let best = units.iter().enumerate().map(|(i, u)| (i, cosine(u, e))).max_by(|a, b| a.1.total_cmp(&b.1));
        match best {
            Some((i, sim)) if sim >= tight => {
                sums[i].iter_mut().zip(e).for_each(|(s, x)| *s += x);
                units[i] = normalize(sums[i].clone());
                counts[i] += 1;
                first.push(i);
            }
            _ => {
                sums.push(e.clone());
                units.push(normalize(e.clone()));
                counts.push(1);
                first.push(sums.len() - 1);
            }
        }
    }
    let mut groups: Vec<Group> = sums.into_iter().zip(counts).zip(units).enumerate().map(|(i, ((sum, count), unit))| Group { sum, count, members: vec![i], unit }).collect();
    loop {
        let mut best: Option<(usize, usize, f32)> = None;
        for i in 0..groups.len() {
            for j in (i + 1)..groups.len() {
                let sim = cosine(&groups[i].unit, &groups[j].unit);
                if best.map(|b| sim > b.2).unwrap_or(true) {
                    best = Some((i, j, sim));
                }
            }
        }
        match best {
            Some((i, j, sim)) if sim >= threshold => {
                let merged = groups.remove(j);
                let target = &mut groups[i];
                target.sum.iter_mut().zip(&merged.sum).for_each(|(s, x)| *s += x);
                target.count += merged.count;
                target.members.extend(merged.members);
                target.unit = normalize(target.sum.clone());
            }
            _ => break,
        }
    }
    groups.sort_by_key(|g| std::cmp::Reverse(g.count));
    let mut map = vec![0usize; first.len().max(1)];
    let mut owner = std::collections::HashMap::new();
    for (g, group) in groups.iter().enumerate() {
        for m in &group.members {
            owner.insert(*m, g);
        }
    }
    for (i, f) in first.iter().enumerate() {
        map[i] = owner.get(f).copied().unwrap_or(0);
    }
    map.truncate(first.len());
    map
}

pub fn to_blob(v: &[f32]) -> Vec<u8> {
    v.iter().flat_map(|x| x.to_le_bytes()).collect()
}

pub fn from_blob(b: &[u8]) -> Vec<f32> {
    b.as_chunks::<4>().0.iter().map(|c| f32::from_le_bytes(*c)).collect()
}

pub struct Models {
    pub vad: Vad,
    pub embedder: Embedder,
}


static SHARED: Mutex<Option<std::sync::Arc<Models>>> = Mutex::new(None);

impl Models {
    pub fn load(vad: &Path, embedder: &Path) -> AppResult<Self> {
        let env = crate::onnx::env()?;
        Ok(Self { vad: Vad::load(&env, vad)?, embedder: Embedder::load(&env, embedder)? })
    }

    pub fn shared(models_dir: &Path) -> AppResult<std::sync::Arc<Models>> {
        let mut slot = SHARED.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(models) = slot.as_ref() {
            return Ok(std::sync::Arc::clone(models));
        }
        let dir = crate::model::speech_dir(models_dir);
        let models = std::sync::Arc::new(Self::load(&dir.join(crate::model::SPEECH_ASSETS[0].file), &dir.join(crate::model::SPEECH_ASSETS[1].file))?);
        *slot = Some(std::sync::Arc::clone(&models));
        Ok(models)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn speech_regions_drop_blips_bridge_short_pauses_and_pad_the_edges() {
        let frames = |ms: usize| ms * RATE / 1000 / VAD_FRAME;
        let mut probs = vec![0.0f32; frames(500)];
        probs.extend(vec![0.9; frames(1000)]);
        probs.extend(vec![0.1; frames(300)]);
        probs.extend(vec![0.9; frames(1000)]);
        probs.extend(vec![0.0; frames(2000)]);
        probs.extend(vec![0.9; frames(100)]);
        probs.extend(vec![0.0; frames(2000)]);
        let total = probs.len() * VAD_FRAME;
        let regions = speech_regions(&probs, total);
        assert_eq!(regions.len(), 1, "a short pause is bridged and a blip is dropped: {regions:?}");
        let (start, end) = regions[0];
        assert!(start < frames(500) * VAD_FRAME && end > frames(2800) * VAD_FRAME && end <= total);
        let trailing = vec![0.9f32; frames(1000)];
        assert_eq!(speech_regions(&trailing, trailing.len() * VAD_FRAME), vec![(0, trailing.len() * VAD_FRAME)], "speech running to the end is kept");
        assert!(speech_regions(&[], 0).is_empty());
    }

    #[test]
    fn voices_cluster_by_similarity_and_blobs_round_trip() {
        let a = normalize(vec![1.0, 0.0]);
        let b = normalize(vec![0.0, 1.0]);
        let labels = cluster(&[a.clone(), b.clone(), normalize(vec![0.99, 0.05]), b.clone(), b.clone()], 0.55);
        assert_eq!(labels, vec![1, 0, 1, 0, 0], "the bigger group gets the first label");
        assert!(cluster(&[], 0.55).is_empty());
        assert_eq!(normalize(vec![0.0, 0.0]), vec![0.0, 0.0], "a zero vector stays zero");
        assert!((cosine(&a, &a) - 1.0).abs() < 1e-6 && cosine(&a, &b).abs() < 1e-6);
        assert_eq!(from_blob(&to_blob(&[1.5, -2.25])), vec![1.5, -2.25]);
    }
}
