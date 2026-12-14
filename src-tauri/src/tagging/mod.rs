use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use ndarray::Array2;
use ort::session::Session;
use ort::value::Tensor;
use sha2::{Digest, Sha256};
use tokenizers::{PaddingParams, PaddingStrategy, Tokenizer, TruncationParams};

use crate::engrave::schema;
use crate::error::{AppError, AppResult};
use crate::i18n::Lang;

pub const DIM: usize = 384;
pub const NEAREST: usize = 5;
pub const STAMP: &str = "multilingual-e5-small-int8";
const MAX_TOKENS: usize = 512;
const BATCH: usize = 8;
const PREFIX: &str = "query: ";
pub const MODEL_FILE: &str = "model_quantized.onnx";
pub const TOKENIZER_FILE: &str = "tokenizer.json";

pub fn dir(models_dir: &Path) -> PathBuf {
    models_dir.join("tagging")
}

pub fn stamp(tagger: Option<&Tagger>) -> &'static str {
    if tagger.is_some() {
        STAMP
    } else {
        ""
    }
}

fn model_error(e: impl std::fmt::Display) -> AppError {
    AppError::Model(crate::t!("core.tagging.run_failed", error = e))
}

fn threads() -> usize {
    std::thread::available_parallelism().map(|n| (n.get() / 2).clamp(1, 8)).unwrap_or(2)
}

pub fn normalize(mut v: Vec<f32>) -> Vec<f32> {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 0.0 {
        for x in &mut v {
            *x /= norm;
        }
    }
    v
}

pub fn to_text(v: &[f32]) -> String {
    let bytes: Vec<u8> = v.iter().flat_map(|x| x.to_le_bytes()).collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

pub fn from_text(text: &str) -> Option<Vec<f32>> {
    let bytes = base64::engine::general_purpose::STANDARD.decode(text).ok()?;
    (bytes.len() == DIM * 4).then(|| floats(&bytes))
}

fn floats(bytes: &[u8]) -> Vec<f32> {
    bytes.as_chunks::<4>().0.iter().map(|b| f32::from_le_bytes(*b)).collect()
}

pub struct Tagger {
    dir: PathBuf,
    env: ort::environment::Environment,
    tokenizer: Tokenizer,
    session: Mutex<Option<(Session, Instant)>>,
    questions: Mutex<HashMap<Lang, Arc<Vec<Vec<f32>>>>>,
}

static SHARED: Mutex<Option<(PathBuf, Arc<Tagger>)>> = Mutex::new(None);

pub fn ready(models_dir: &Path) -> bool {
    crate::model::tagging_ready(models_dir)
}

pub fn shared(models_dir: &Path) -> AppResult<Option<Arc<Tagger>>> {
    if !ready(models_dir) {
        return Ok(None);
    }
    let mut slot = SHARED.lock().map_err(|_| AppError::Internal("tagger lock poisoned".into()))?;
    if let Some((at, tagger)) = slot.as_ref() {
        if at == models_dir {
            return Ok(Some(Arc::clone(tagger)));
        }
    }
    let tagger = Arc::new(Tagger::load(&dir(models_dir))?);
    *slot = Some((models_dir.to_path_buf(), Arc::clone(&tagger)));
    Ok(Some(tagger))
}

impl Tagger {
    pub fn load(dir: &Path) -> AppResult<Self> {
        let mut tokenizer = Tokenizer::from_file(dir.join(TOKENIZER_FILE)).map_err(model_error)?;
        tokenizer.with_truncation(Some(TruncationParams { max_length: MAX_TOKENS, ..Default::default() })).map_err(model_error)?;
        let pad = tokenizer.token_to_id("<pad>").unwrap_or(1);
        tokenizer.with_padding(Some(PaddingParams { strategy: PaddingStrategy::BatchLongest, pad_id: pad, pad_token: "<pad>".into(), ..Default::default() }));
        Ok(Self { dir: dir.to_path_buf(), env: crate::onnx::env()?, tokenizer, session: Mutex::new(None), questions: Mutex::new(HashMap::new()) })
    }

    pub fn release_idle(&self, idle: Duration) {
        if let Ok(mut guard) = self.session.try_lock() {
            if guard.as_ref().map(|(_, at)| at.elapsed() > idle).unwrap_or(false) {
                *guard = None;
            }
        }
    }

    pub fn embed(&self, texts: &[String]) -> AppResult<Vec<Vec<f32>>> {
        let mut out = Vec::with_capacity(texts.len());
        for batch in texts.chunks(BATCH) {
            out.extend(self.embed_batch(batch)?);
        }
        Ok(out)
    }

    fn embed_batch(&self, texts: &[String]) -> AppResult<Vec<Vec<f32>>> {
        let inputs: Vec<String> = texts.iter().map(|t| format!("{PREFIX}{}", t.trim())).collect();
        let encodings = self.tokenizer.encode_batch(inputs, true).map_err(model_error)?;
        let rows = encodings.len();
        let width = encodings.first().map(|e| e.get_ids().len()).unwrap_or(0);
        let mut ids = Vec::with_capacity(rows * width);
        let mut mask = Vec::with_capacity(rows * width);
        for e in &encodings {
            ids.extend(e.get_ids().iter().map(|&i| i as i64));
            mask.extend(e.get_attention_mask().iter().map(|&m| m as i64));
        }
        let ids = Tensor::from_array(Array2::from_shape_vec((rows, width), ids).map_err(model_error)?).map_err(model_error)?;
        let attention = Array2::from_shape_vec((rows, width), mask.clone()).map_err(model_error)?;
        let types = Tensor::from_array(Array2::<i64>::zeros((rows, width))).map_err(model_error)?;
        let mut guard = self.session.lock().map_err(|_| AppError::Internal("tagger lock poisoned".into()))?;
        if guard.is_none() {
            let session = Session::builder(&self.env)
                .map_err(model_error)?
                .with_intra_threads(threads())
                .map_err(model_error)?
                .commit_from_file(self.dir.join(MODEL_FILE))
                .map_err(model_error)?;
            *guard = Some((session, Instant::now()));
        }
        let (session, used) = guard.as_mut().expect("tagging session");
        *used = Instant::now();
        let wants_types = session.inputs().iter().any(|i| i.name() == "token_type_ids");
        let attention = Tensor::from_array(attention).map_err(model_error)?;
        let outputs = if wants_types {
            session.run(ort::inputs!["input_ids" => ids, "attention_mask" => attention, "token_type_ids" => types]).map_err(model_error)?
        } else {
            session.run(ort::inputs!["input_ids" => ids, "attention_mask" => attention]).map_err(model_error)?
        };
        let (shape, data) = outputs[0].try_extract_tensor::<f32>().map_err(model_error)?;
        let dim = *shape.last().unwrap_or(&0) as usize;
        if dim != DIM || data.len() != rows * width * DIM {
            return Err(model_error(format!("unexpected output shape {shape:?}")));
        }
        let mut vectors = Vec::with_capacity(rows);
        for r in 0..rows {
            let mut sum = vec![0f32; DIM];
            let mut count = 0f32;
            for t in 0..width {
                if mask[r * width + t] == 0 {
                    continue;
                }
                count += 1.0;
                let at = (r * width + t) * DIM;
                for (s, x) in sum.iter_mut().zip(&data[at..at + DIM]) {
                    *s += x;
                }
            }
            if count == 0.0 || sum.iter().any(|x| !x.is_finite()) {
                return Err(model_error("empty or invalid output"));
            }
            vectors.push(normalize(sum.into_iter().map(|x| x / count).collect()));
        }
        Ok(vectors)
    }

    pub fn questions(&self, lang: Lang) -> AppResult<Arc<Vec<Vec<f32>>>> {
        if let Some(found) = self.questions.lock().ok().and_then(|q| q.get(&lang).cloned()) {
            return Ok(found);
        }
        let texts: Vec<String> = question_order().into_iter().map(|q| q.text[lang.index()].clone()).collect();
        let digest = {
            let mut h = Sha256::new();
            h.update(STAMP.as_bytes());
            for t in &texts {
                h.update(t.as_bytes());
                h.update([0u8]);
            }
            h.finalize().to_vec()
        };
        let cache = self.dir.join(format!("questions-{}.bin", lang.code()));
        let vectors = match read_cache(&cache, &digest, texts.len()) {
            Some(v) => v,
            None => {
                let v = self.embed(&texts)?;
                let _ = write_cache(&cache, &digest, &v);
                v
            }
        };
        let vectors = Arc::new(vectors);
        if let Ok(mut q) = self.questions.lock() {
            q.insert(lang, Arc::clone(&vectors));
        }
        Ok(vectors)
    }
}

fn read_cache(path: &Path, digest: &[u8], count: usize) -> Option<Vec<Vec<f32>>> {
    let bytes = std::fs::read(path).ok()?;
    let body = bytes.strip_prefix(digest)?;
    if body.len() != count * DIM * 4 {
        return None;
    }
    Some(floats(body).chunks(DIM).map(<[f32]>::to_vec).collect())
}

fn write_cache(path: &Path, digest: &[u8], vectors: &[Vec<f32>]) -> std::io::Result<()> {
    let mut bytes = digest.to_vec();
    for v in vectors {
        bytes.extend(v.iter().flat_map(|x| x.to_le_bytes()));
    }
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(tmp, path)
}

pub fn question_order() -> Vec<&'static schema::Question> {
    schema::sections().iter().flat_map(|s| &s.subgroups).flat_map(|g| &g.questions).collect()
}

pub struct Examples {
    fields: Vec<u16>,
    vectors: Vec<Vec<f32>>,
}

impl Examples {
    pub fn build(questions: &[Vec<f32>], answers: &HashMap<String, Vec<Vec<f32>>>) -> Self {
        let mut fields = Vec::new();
        let mut vectors = Vec::new();
        for (q, fallback) in question_order().into_iter().zip(questions) {
            let Some(field) = schema::field_of(&q.id) else { continue };
            let vector = match answers.get(&q.id).filter(|v| !v.is_empty()) {
                Some(parts) => {
                    let mut sum = vec![0f32; DIM];
                    for part in parts {
                        for (s, x) in sum.iter_mut().zip(part) {
                            *s += x;
                        }
                    }
                    normalize(sum)
                }
                None => fallback.clone(),
            };
            fields.push(field);
            vectors.push(vector);
        }
        Self { fields, vectors }
    }

    #[cfg(test)]
    pub fn len(&self) -> usize {
        self.vectors.len()
    }

    pub fn tags(&self, vector: &[f32]) -> Vec<u16> {
        let mut scored: Vec<(f32, u16)> = self.vectors.iter().zip(&self.fields).map(|(v, &f)| (v.iter().zip(vector).map(|(a, b)| a * b).sum::<f32>(), f)).collect();
        scored.sort_by(|a, b| b.0.total_cmp(&a.0));
        scored.into_iter().take(NEAREST).map(|(_, f)| f).collect::<BTreeSet<u16>>().into_iter().collect()
    }
}

pub fn union(parts: impl IntoIterator<Item = u16>) -> Vec<u16> {
    parts.into_iter().collect::<BTreeSet<u16>>().into_iter().collect()
}

#[cfg(test)]
mod tests;
