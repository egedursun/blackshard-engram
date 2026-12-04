
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};
use crate::fetch::Transfer;

pub const MODEL_FILE_NAME: &str = "ggml-large-v3-turbo-q5_0.bin";
pub const MODEL_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v3-turbo-q5_0.bin";
pub const MODEL_SHA256: &str = "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2";
pub const MODEL_SIZE_BYTES: u64 = 574_041_195;

pub const PROGRESS_EVENT: &str = "model://download-progress";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    pub ready: bool,
    pub downloaded_bytes: u64,
    pub expected_bytes: u64,
    pub downloading: bool,
    pub required_bytes: u64,
    pub free_bytes: Option<u64>,
}

const PARTIAL_NAME: &str = "ggml-large-v3-turbo-q5_0";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
}

pub fn model_path(models_dir: &Path) -> PathBuf {
    models_dir.join(MODEL_FILE_NAME)
}

pub fn status(models_dir: &Path) -> ModelStatus {
    let size = fs::metadata(model_path(models_dir)).map(|m| m.len()).unwrap_or(0);
    let ready = size == MODEL_SIZE_BYTES;
    let downloaded = if ready { size } else { crate::fetch::partial_len(models_dir, PARTIAL_NAME).min(MODEL_SIZE_BYTES) };
    ModelStatus {
        ready,
        downloaded_bytes: downloaded,
        expected_bytes: MODEL_SIZE_BYTES,
        downloading: false,
        required_bytes: MODEL_SIZE_BYTES - downloaded,
        free_bytes: crate::fetch::free_space(models_dir),
    }
}

pub fn discard_partial(models_dir: &Path) {
    let _ = fs::remove_file(models_dir.join(format!("{PARTIAL_NAME}.part")));
    let _ = fs::remove_file(models_dir.join(format!("{MODEL_FILE_NAME}.part")));
}

pub async fn download(app: AppHandle, models_dir: PathBuf, transfer: &Transfer) -> AppResult<()> {
    fs::create_dir_all(&models_dir)?;
    let current = status(&models_dir);
    if current.ready {
        return Ok(());
    }
    let _ = fs::remove_file(models_dir.join(format!("{MODEL_FILE_NAME}.part")));
    crate::fetch::ensure_space(&models_dir, current.required_bytes)?;
    let client = crate::fetch::client()?;
    let report = |received: u64| {
        let _ = app.emit(PROGRESS_EVENT, DownloadProgress { downloaded_bytes: received.min(MODEL_SIZE_BYTES), total_bytes: MODEL_SIZE_BYTES });
    };
    crate::fetch::download_controlled(&client, MODEL_URL, MODEL_SIZE_BYTES, MODEL_SHA256, &models_dir, PARTIAL_NAME, &report, Some(transfer))
        .await
        .map_err(|e| match e {
            AppError::Validation(_) => AppError::Model(crate::t!("core.model.download_unverified")),
            other => other,
        })?;
    Ok(())
}
