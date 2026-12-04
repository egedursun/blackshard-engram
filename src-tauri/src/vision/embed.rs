use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use image::imageops::FilterType;
use ndarray::{Array2, Array4};
use ort::session::Session;
use ort::value::Tensor;
use tokenizers::Tokenizer;

use super::{Layout, EMBED_DIM};
use crate::error::{AppError, AppResult};

const IMAGE_SIZE: u32 = 256;
const TEXT_LENGTH: usize = 64;

pub struct Embedder {
    env: ort::environment::Environment,
    layout: Layout,
    vision: Mutex<Option<(Session, Instant)>>,
    text: Mutex<Option<(Session, Instant)>>,
    tokenizer: Tokenizer,
}

fn model_error(e: impl std::fmt::Display) -> AppError {
    AppError::Model(crate::t!("core.embed.run_failed", error = e))
}

fn threads() -> usize {
    std::thread::available_parallelism().map(|n| (n.get() / 2).clamp(1, 8)).unwrap_or(2)
}

fn session(env: &ort::environment::Environment, path: &Path) -> AppResult<Session> {
    Session::builder(env)
        .map_err(model_error)?
        .with_intra_threads(threads())
        .map_err(model_error)?
        .commit_from_file(path)
        .map_err(model_error)
}

fn normalize(mut v: Vec<f32>) -> Vec<f32> {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 0.0 {
        for x in &mut v {
            *x /= norm;
        }
    }
    v
}

fn poisoned() -> AppError {
    AppError::Internal(crate::t!("core.embed.lock_poisoned"))
}

impl Embedder {
    pub fn load(layout: &Layout) -> AppResult<Self> {
        let tokenizer = Tokenizer::from_file(layout.file("embed/tokenizer.json")).map_err(model_error)?;
        let env = crate::onnx::env()?;
        Ok(Self { env, layout: layout.clone(), vision: Mutex::new(None), text: Mutex::new(None), tokenizer })
    }

    pub fn release_idle(&self, idle: Duration) {
        for slot in [&self.vision, &self.text] {
            if let Ok(mut guard) = slot.try_lock() {
                if guard.as_ref().map(|(_, at)| at.elapsed() > idle).unwrap_or(false) {
                    *guard = None;
                }
            }
        }
    }

    pub fn embed_image(&self, bytes: &[u8]) -> AppResult<Vec<f32>> {
        let img = image::load_from_memory(bytes).map_err(|e| AppError::Validation(crate::t!("core.embed.photo_unreadable", error = e)))?;
        let rgb = img.resize_exact(IMAGE_SIZE, IMAGE_SIZE, FilterType::Triangle).to_rgb8();
        let side = IMAGE_SIZE as usize;
        let mut input = Array4::<f32>::zeros((1, 3, side, side));
        for (x, y, px) in rgb.enumerate_pixels() {
            for c in 0..3 {
                input[[0, c, y as usize, x as usize]] = (px[c] as f32 / 255.0 - 0.5) / 0.5;
            }
        }
        let tensor = Tensor::from_array(input).map_err(model_error)?;
        let mut guard = self.vision.lock().map_err(|_| poisoned())?;
        if guard.is_none() {
            *guard = Some((session(&self.env, &self.layout.file("embed/vision.onnx"))?, Instant::now()));
        }
        let (session, used) = guard.as_mut().expect("vision session");
        *used = Instant::now();
        let outputs = session.run(ort::inputs!["pixel_values" => tensor]).map_err(model_error)?;
        let (_, data) = outputs["pooler_output"].try_extract_tensor::<f32>().map_err(model_error)?;
        Self::check(data.to_vec())
    }

    pub fn embed_text(&self, text: &str) -> AppResult<Vec<f32>> {
        let encoding = self.tokenizer.encode(text.trim().to_lowercase(), true).map_err(model_error)?;
        let mut ids: Vec<i64> = encoding.get_ids().iter().take(TEXT_LENGTH).map(|&i| i as i64).collect();
        ids.resize(TEXT_LENGTH, 0);
        let input = Array2::from_shape_vec((1, TEXT_LENGTH), ids).map_err(model_error)?;
        let tensor = Tensor::from_array(input).map_err(model_error)?;
        let mut guard = self.text.lock().map_err(|_| poisoned())?;
        if guard.is_none() {
            *guard = Some((session(&self.env, &self.layout.file("embed/text.onnx"))?, Instant::now()));
        }
        let (session, used) = guard.as_mut().expect("text session");
        *used = Instant::now();
        let outputs = session.run(ort::inputs!["input_ids" => tensor]).map_err(model_error)?;
        let (_, data) = outputs["pooler_output"].try_extract_tensor::<f32>().map_err(model_error)?;
        Self::check(data.to_vec())
    }

    fn check(v: Vec<f32>) -> AppResult<Vec<f32>> {
        if v.len() != EMBED_DIM || v.iter().any(|x| !x.is_finite()) {
            return Err(AppError::Model(crate::t!("core.embed.bad_output")));
        }
        Ok(normalize(v))
    }
}

pub fn to_blob(v: &[f32]) -> Vec<u8> {
    v.iter().flat_map(|x| x.to_le_bytes()).collect()
}

pub fn from_blob(b: &[u8]) -> Option<Vec<f32>> {
    if b.len() != EMBED_DIM * 4 {
        return None;
    }
    Some(b.as_chunks::<4>().0.iter().map(|c| f32::from_le_bytes(*c)).collect())
}
