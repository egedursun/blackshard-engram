
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::AppHandle;

use crate::error::{AppError, AppResult};
use crate::fetch::Transfer;

pub const MODEL_FILE_NAME: &str = "ggml-large-v3-turbo-q5_0.bin";
pub const MODEL_URL: &str =
    "https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/whisper/ggml-large-v3-turbo-q5_0.bin";
pub const MODEL_SHA256: &str = "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2";
pub const MODEL_SIZE_BYTES: u64 = 574_041_195;

pub const PROGRESS_EVENT: &str = "model://download-progress";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    pub ready: bool,
    pub complete: bool,
    pub downloaded_bytes: u64,
    pub expected_bytes: u64,
    pub downloading: bool,
    pub required_bytes: u64,
    pub free_bytes: Option<u64>,
    pub tagging_ready: bool,
    pub tagging_bytes: u64,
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

pub struct SpeechAsset {
    pub file: &'static str,
    url: &'static str,
    pub bytes: u64,
    sha256: &'static str,
}

pub const SPEECH_ASSETS: [SpeechAsset; 2] = [
    SpeechAsset {
        file: "silero-vad.onnx",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/silero-vad/model.onnx",
        bytes: 2_243_022,
        sha256: "a4a068cd6cf1ea8355b84327595838ca748ec29a25bc91fc82e6c299ccdc5808",
    },
    SpeechAsset {
        file: "campplus.onnx",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/campplus/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
        bytes: 28_281_165,
        sha256: "53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b",
    },
];

pub const TAGGING_ASSETS: [SpeechAsset; 2] = [
    SpeechAsset {
        file: crate::tagging::MODEL_FILE,
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/9b2e199ecc6092bd3df054a3b813c3527a929663/tagging/multilingual-e5-small/model_quantized.onnx",
        bytes: 118_308_185,
        sha256: "f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193",
    },
    SpeechAsset {
        file: crate::tagging::TOKENIZER_FILE,
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/9b2e199ecc6092bd3df054a3b813c3527a929663/tagging/multilingual-e5-small/tokenizer.json",
        bytes: 17_082_730,
        sha256: "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
    },
];

static SPEECH_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

pub fn speech_dir(models_dir: &Path) -> PathBuf {
    models_dir.join("speech")
}

fn speech_downloads(models_dir: &Path) -> PathBuf {
    speech_dir(models_dir).join("downloads")
}

fn speech_asset_ready(models_dir: &Path, asset: &SpeechAsset) -> bool {
    fs::metadata(speech_dir(models_dir).join(asset.file)).map(|m| m.len() == asset.bytes).unwrap_or(false)
}

pub fn speech_ready(models_dir: &Path) -> bool {
    SPEECH_ASSETS.iter().all(|a| speech_asset_ready(models_dir, a))
}

fn group_ready(dir: &Path, assets: &[SpeechAsset]) -> bool {
    assets.iter().all(|a| fs::metadata(dir.join(a.file)).map(|m| m.len() == a.bytes).unwrap_or(false))
}

fn group_downloaded(dir: &Path, assets: &[SpeechAsset]) -> u64 {
    assets
        .iter()
        .map(|a| if fs::metadata(dir.join(a.file)).map(|m| m.len() == a.bytes).unwrap_or(false) { a.bytes } else { crate::fetch::partial_len(&dir.join("downloads"), a.file).min(a.bytes) })
        .sum()
}

pub fn tagging_ready(models_dir: &Path) -> bool {
    group_ready(&crate::tagging::dir(models_dir), &TAGGING_ASSETS)
}

fn tagging_bytes() -> u64 {
    TAGGING_ASSETS.iter().map(|a| a.bytes).sum()
}

fn expected_bytes() -> u64 {
    MODEL_SIZE_BYTES + SPEECH_ASSETS.iter().map(|a| a.bytes).sum::<u64>() + tagging_bytes()
}

pub fn status(models_dir: &Path) -> ModelStatus {
    let size = fs::metadata(model_path(models_dir)).map(|m| m.len()).unwrap_or(0);
    let ready = size == MODEL_SIZE_BYTES;
    let whisper = if ready { size } else { crate::fetch::partial_len(models_dir, PARTIAL_NAME).min(MODEL_SIZE_BYTES) };
    let speech: u64 = SPEECH_ASSETS
        .iter()
        .map(|a| if speech_asset_ready(models_dir, a) { a.bytes } else { crate::fetch::partial_len(&speech_downloads(models_dir), a.file).min(a.bytes) })
        .sum();
    let tagging = group_downloaded(&crate::tagging::dir(models_dir), &TAGGING_ASSETS);
    let downloaded = whisper + speech + tagging;
    let expected = expected_bytes();
    ModelStatus {
        ready,
        complete: ready && speech_ready(models_dir),
        downloaded_bytes: downloaded,
        expected_bytes: expected,
        downloading: false,
        required_bytes: expected - downloaded,
        free_bytes: crate::fetch::free_space(models_dir),
        tagging_ready: tagging_ready(models_dir),
        tagging_bytes: tagging_bytes(),
    }
}

static TAGGING_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

pub async fn download_tagging(client: &reqwest::Client, models_dir: &Path, progress: &(dyn Fn(u64) + Sync), transfer: Option<&Transfer>) -> AppResult<()> {
    let _guard = TAGGING_LOCK.lock().await;
    let dir = crate::tagging::dir(models_dir);
    fs::create_dir_all(&dir)?;
    let downloads = dir.join("downloads");
    let mut base = 0u64;
    for asset in &TAGGING_ASSETS {
        if group_ready(&dir, std::slice::from_ref(asset)) {
            base += asset.bytes;
            progress(base);
            continue;
        }
        let report = |received: u64| progress(base + received.min(asset.bytes));
        let downloaded = crate::fetch::download_controlled(client, asset.url, asset.bytes, asset.sha256, &downloads, asset.file, &report, transfer).await?;
        fs::rename(&downloaded, dir.join(asset.file))?;
        crate::verify::record(&dir, asset.file, &dir.join(asset.file), asset.sha256)?;
        base += asset.bytes;
    }
    let _ = fs::remove_dir_all(downloads);
    Ok(())
}

pub async fn download_speech(client: &reqwest::Client, models_dir: &Path, progress: &(dyn Fn(u64) + Sync), transfer: Option<&Transfer>) -> AppResult<()> {
    let _guard = SPEECH_LOCK.lock().await;
    let dir = speech_dir(models_dir);
    fs::create_dir_all(&dir)?;
    let mut base = 0u64;
    for asset in &SPEECH_ASSETS {
        if speech_asset_ready(models_dir, asset) {
            base += asset.bytes;
            progress(base);
            continue;
        }
        let report = |received: u64| progress(base + received.min(asset.bytes));
        let downloaded = crate::fetch::download_controlled(client, asset.url, asset.bytes, asset.sha256, &speech_downloads(models_dir), asset.file, &report, transfer).await?;
        fs::rename(&downloaded, dir.join(asset.file))?;
        crate::verify::record(&dir, asset.file, &dir.join(asset.file), asset.sha256)?;
        base += asset.bytes;
    }
    let _ = fs::remove_dir_all(speech_downloads(models_dir));
    Ok(())
}

pub fn discard_partial(models_dir: &Path) {
    let _ = fs::remove_file(models_dir.join(format!("{PARTIAL_NAME}.part")));
    let _ = fs::remove_file(models_dir.join(format!("{MODEL_FILE_NAME}.part")));
    let _ = fs::remove_dir_all(speech_downloads(models_dir));
    let _ = fs::remove_dir_all(crate::tagging::dir(models_dir).join("downloads"));
}

pub async fn download<R: tauri::Runtime>(app: AppHandle<R>, models_dir: PathBuf, transfer: &Transfer) -> AppResult<()> {
    fs::create_dir_all(&models_dir)?;
    let current = status(&models_dir);
    if current.complete && current.tagging_ready {
        return Ok(());
    }
    let _ = fs::remove_file(models_dir.join(format!("{MODEL_FILE_NAME}.part")));
    crate::fetch::ensure_space(&models_dir, current.required_bytes)?;
    let client = crate::fetch::client()?;
    let total = expected_bytes();
    let report = |done: u64| {
        crate::alerts::emit_global(&app, PROGRESS_EVENT, DownloadProgress { downloaded_bytes: done.min(total), total_bytes: total });
    };
    let unverified = |e: AppError| match e {
        AppError::Validation(_) => AppError::Model(crate::t!("core.model.download_unverified")),
        other => other,
    };
    if !current.ready {
        let whisper = |received: u64| report(received.min(MODEL_SIZE_BYTES));
        let placed = crate::fetch::download_controlled(&client, MODEL_URL, MODEL_SIZE_BYTES, MODEL_SHA256, &models_dir, PARTIAL_NAME, &whisper, Some(transfer))
            .await
            .map_err(unverified)?;
        crate::verify::record(&models_dir, MODEL_FILE_NAME, &placed, MODEL_SHA256)?;
    }
    crate::verify::ensure(&models_dir, MODEL_FILE_NAME, &model_path(&models_dir), MODEL_SHA256).map_err(unverified)?;
    let speech = |received: u64| report(MODEL_SIZE_BYTES + received);
    download_speech(&client, &models_dir, &speech, Some(transfer)).await.map_err(unverified)?;
    let speech_total = MODEL_SIZE_BYTES + SPEECH_ASSETS.iter().map(|a| a.bytes).sum::<u64>();
    let tagging = |received: u64| report(speech_total + received);
    download_tagging(&client, &models_dir, &tagging, Some(transfer)).await.map_err(unverified)?;
    for (dir, assets) in [(speech_dir(&models_dir), &SPEECH_ASSETS), (crate::tagging::dir(&models_dir), &TAGGING_ASSETS)] {
        for asset in assets {
            crate::verify::ensure(&dir, asset.file, &dir.join(asset.file), asset.sha256).map_err(unverified)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media_harness::{block_on, place, sha256, FileServer, Hit, Served, TempDir};

    fn mirror_path(url: &str) -> String {
        crate::media_harness::mirror_path(url)
    }

    fn body(len: usize) -> Vec<u8> {
        (0..len).map(|i| (i * 31 % 251) as u8).collect()
    }

    fn client() -> reqwest::Client {
        reqwest::Client::builder().no_proxy().build().unwrap()
    }

    fn place_all(models: &Path) {
        place(&model_path(models), MODEL_SIZE_BYTES);
        for asset in &SPEECH_ASSETS {
            place(&speech_dir(models).join(asset.file), asset.bytes);
        }
        for asset in &TAGGING_ASSETS {
            place(&crate::tagging::dir(models).join(asset.file), asset.bytes);
        }
    }

    #[test]
    fn every_model_comes_from_the_pinned_mirror() {
        for url in std::iter::once(MODEL_URL).chain(SPEECH_ASSETS.iter().map(|a| a.url)).chain(TAGGING_ASSETS.iter().map(|a| a.url)) {
            assert!(url.starts_with("https://huggingface.co/egedursun/blackshard-models/resolve/"), "{url}");
            let commit = url.split("/resolve/").nth(1).unwrap().split('/').next().unwrap();
            assert_eq!(commit.len(), 40, "{url} is pinned to a commit");
        }
        for sha in std::iter::once(MODEL_SHA256).chain(SPEECH_ASSETS.iter().map(|a| a.sha256)).chain(TAGGING_ASSETS.iter().map(|a| a.sha256)) {
            assert!(sha.len() == 64 && sha.chars().all(|c| c.is_ascii_hexdigit()));
        }
    }

    mod integration {
        use super::*;

        #[test]
        fn status_counts_finished_files_and_partial_downloads() {
            let dir = TempDir::new("model-status");
            let models = dir.path();
            let empty = status(models);
            assert!(!empty.ready && !empty.complete && !empty.tagging_ready);
            assert_eq!(empty.downloaded_bytes, 0);
            assert_eq!(empty.required_bytes, empty.expected_bytes);
            fs::write(models.join(format!("{PARTIAL_NAME}.part")), [0u8; 100]).unwrap();
            fs::create_dir_all(speech_downloads(models)).unwrap();
            fs::write(speech_downloads(models).join("silero-vad.onnx.part"), [0u8; 50]).unwrap();
            let partial = status(models);
            assert_eq!(partial.downloaded_bytes, 150);
            assert_eq!(partial.required_bytes, partial.expected_bytes - 150);
            place_all(models);
            let full = status(models);
            assert!(full.ready && full.complete && full.tagging_ready && speech_ready(models) && tagging_ready(models));
            assert_eq!(full.required_bytes, 0);
            place(&model_path(models), MODEL_SIZE_BYTES - 1);
            assert!(!status(models).ready, "a truncated model is not ready");
            discard_partial(models);
            assert!(!models.join(format!("{PARTIAL_NAME}.part")).exists() && !speech_downloads(models).exists());
        }

        #[test]
        fn a_verified_file_arrives_whole_and_a_tampered_one_is_rejected_and_removed() {
            let server = FileServer::start();
            let dir = TempDir::new("fetch-verify");
            let good = body(700_000);
            server.put("good.bin", Served::file(good.clone()));
            let mut tampered = good.clone();
            tampered[12345] ^= 1;
            server.put("tampered.bin", Served::file(tampered));
            let seen = std::sync::Mutex::new(Vec::new());
            let report = |n: u64| seen.lock().unwrap().push(n);
            let path = block_on(crate::fetch::download(&client(), &format!("{}/good.bin", server.base()), good.len() as u64, &sha256(&good), dir.path(), "good", &report)).unwrap();
            assert_eq!(fs::read(&path).unwrap(), good);
            let seen = seen.into_inner().unwrap();
            assert_eq!(seen.last(), Some(&(good.len() as u64)));
            assert!(seen.windows(2).all(|w| w[0] <= w[1]), "progress only moves forward");
            let again = block_on(crate::fetch::download(&client(), &format!("{}/missing.bin", server.base()), good.len() as u64, &sha256(&good), dir.path(), "good", &|_| {})).unwrap();
            assert_eq!(again, path, "a finished file is not fetched again");
            let rejected = block_on(crate::fetch::download(&client(), &format!("{}/tampered.bin", server.base()), good.len() as u64, &sha256(&good), dir.path(), "tampered", &|_| {}));
            assert!(matches!(rejected, Err(AppError::Validation(m)) if m == crate::t!("core.fetch.verify_failed")));
            assert!(!dir.join("tampered.bin").exists() && crate::fetch::partial_len(dir.path(), "tampered") == 0, "nothing unverified stays on disk");
            let short = block_on(crate::fetch::download(&client(), &format!("{}/good.bin", server.base()), good.len() as u64 + 1, &sha256(&good), dir.path(), "short", &|_| {}));
            assert!(matches!(short, Err(AppError::Validation(_))), "a file shorter than promised is rejected");
            let long = block_on(crate::fetch::download(&client(), &format!("{}/good.bin", server.base()), 1000, &sha256(&good[..1000]), dir.path(), "long", &|_| {}));
            assert!(matches!(long, Err(AppError::Validation(m)) if m == crate::t!("core.fetch.too_large")));
            assert_eq!(crate::fetch::partial_len(dir.path(), "long"), 0);
            let missing = block_on(crate::fetch::download(&client(), &format!("{}/nope.bin", server.base()), 10, &sha256(b"0123456789"), dir.path(), "nope", &|_| {}));
            assert!(matches!(missing, Err(AppError::Network(_))), "a missing file is a network error, not a corrupt one");
        }

        #[test]
        fn a_broken_download_resumes_from_where_it_stopped() {
            let server = FileServer::start();
            let dir = TempDir::new("fetch-resume");
            let good = body(300_000);
            let url = format!("{}/m.bin", server.base());
            server.put("m.bin", Served { cut_after: Some(120_000), ..Served::file(good.clone()) });
            let broken = block_on(crate::fetch::download(&client(), &url, good.len() as u64, &sha256(&good), dir.path(), "m", &|_| {}));
            assert!(matches!(&broken, Err(AppError::Network(_))), "{broken:?}");
            assert_eq!(crate::fetch::partial_len(dir.path(), "m"), 120_000, "what arrived is kept");
            server.put("m.bin", Served::file(good.clone()));
            let path = block_on(crate::fetch::download(&client(), &url, good.len() as u64, &sha256(&good), dir.path(), "m", &|_| {})).unwrap();
            assert_eq!(fs::read(path).unwrap(), good);
            assert_eq!(server.hits().last(), Some(&Hit { path: "m.bin".into(), from: Some(120_000) }), "only the rest was requested");
        }

        #[test]
        fn a_server_that_ignores_ranges_restarts_the_file_from_the_beginning() {
            let server = FileServer::start();
            let dir = TempDir::new("fetch-norange");
            let good = body(50_000);
            fs::write(dir.join("m.part"), vec![9u8; 1000]).unwrap();
            server.put("m.bin", Served { ranges: false, ..Served::file(good.clone()) });
            let path = block_on(crate::fetch::download(&client(), &format!("{}/m.bin", server.base()), good.len() as u64, &sha256(&good), dir.path(), "m", &|_| {})).unwrap();
            assert_eq!(fs::read(path).unwrap(), good, "stale bytes are not glued in front of a full answer");
            assert_eq!(server.hits()[0].from, Some(1000));
        }

        #[test]
        fn a_stopped_transfer_never_starts_and_a_paused_one_keeps_what_arrived() {
            let server = FileServer::start();
            let dir = TempDir::new("fetch-stop");
            let good = body(1_000_000);
            server.put("m.bin", Served { stall_after: Some(600_000), ..Served::file(good.clone()) });
            let transfer = std::sync::Arc::new(crate::fetch::Transfer::default());
            transfer.request(false);
            let never = block_on(crate::fetch::download_controlled(&client(), &format!("{}/m.bin", server.base()), good.len() as u64, &sha256(&good), dir.path(), "m", &|_| {}, Some(&transfer)));
            assert!(matches!(never, Err(AppError::Cancelled(_))));
            assert!(server.hits().is_empty(), "a stopped transfer does not even connect");
            transfer.begin();
            let seen = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
            let url = format!("{}/m.bin", server.base());
            let run = std::thread::spawn({
                let dir = dir.path().to_path_buf();
                let good = good.clone();
                let transfer = std::sync::Arc::clone(&transfer);
                let seen = std::sync::Arc::clone(&seen);
                move || block_on(crate::fetch::download_controlled(&client(), &url, good.len() as u64, &sha256(&good), &dir, "m", &|n| seen.store(n, std::sync::atomic::Ordering::SeqCst), Some(&transfer)))
            });
            while seen.load(std::sync::atomic::Ordering::SeqCst) < 512 * 1024 {
                std::thread::yield_now();
            }
            transfer.request(false);
            assert!(matches!(run.join().unwrap(), Err(AppError::Cancelled(_))));
            assert!(!transfer.discarding(), "a pause is not a discard");
            let kept = crate::fetch::partial_len(dir.path(), "m");
            assert!((512 * 1024..=600_000).contains(&kept), "the bytes that arrived are flushed for a later resume: {kept}");
            server.put("m.bin", Served::file(good.clone()));
            transfer.begin();
            let path = block_on(crate::fetch::download_controlled(&client(), &format!("{}/m.bin", server.base()), good.len() as u64, &sha256(&good), dir.path(), "m", &|_| {}, Some(&transfer))).unwrap();
            assert_eq!(fs::read(path).unwrap(), good, "the paused download resumes to the whole file");
            assert_eq!(server.hits().last().unwrap().from, Some(kept));
        }

        #[test]
        fn the_speech_download_rejects_a_tampered_mirror_and_resumes_a_partial_file() {
            let server = FileServer::start();
            let dir = TempDir::new("model-download");
            let models = dir.path().to_path_buf();
            let seams = crate::seams::test::install(crate::seams::test::Seams { mirror: Some(server.base()), free_space: Some(Some(u64::MAX / 4)), ..Default::default() });
            fs::write(models.join(format!("{PARTIAL_NAME}.part")), vec![1u8; 4096]).unwrap();
            server.put(&mirror_path(MODEL_URL), Served::file(vec![0u8; 8192]));
            let app = tauri::test::mock_app();
            let transfer = crate::fetch::Transfer::default();
            let result = block_on(download(app.handle().clone(), models.clone(), &transfer));
            assert!(matches!(&result, Err(AppError::Model(m)) if *m == crate::t!("core.model.download_unverified")), "{result:?}");
            assert_eq!(server.hits()[0].from, Some(4096), "the partial model was resumed, not restarted");
            assert_eq!(crate::fetch::partial_len(&models, PARTIAL_NAME), 0, "a file that fails verification is thrown away");
            place(&model_path(&models), MODEL_SIZE_BYTES);
            let unsealed = block_on(download(app.handle().clone(), models.clone(), &transfer));
            assert!(matches!(&unsealed, Err(AppError::Model(m)) if *m == crate::t!("core.model.download_unverified")), "{unsealed:?}");
            assert!(!model_path(&models).exists(), "a model of the right size that was never verified is hashed, refused and removed");
            place(&model_path(&models), MODEL_SIZE_BYTES);
            crate::verify::record(&models, MODEL_FILE_NAME, &model_path(&models), MODEL_SHA256).unwrap();
            let vad = &SPEECH_ASSETS[0];
            server.put(&mirror_path(vad.url), Served::file(vec![7u8; vad.bytes as usize]));
            let result = block_on(download(app.handle().clone(), models.clone(), &transfer));
            assert!(matches!(result, Err(AppError::Model(m)) if m == crate::t!("core.model.download_unverified")));
            assert!(!speech_dir(&models).join(vad.file).exists(), "a tampered speech model never lands");
            assert!(model_path(&models).exists(), "a verified model is kept");
            seams.update(|s| s.free_space = Some(Some(1024)));
            fs::remove_file(model_path(&models)).unwrap();
            let full = block_on(download(app.handle().clone(), models.clone(), &transfer));
            assert!(matches!(&full, Err(AppError::Validation(m)) if m.contains(&crate::fetch::human_bytes(1024))), "{full:?}");
            place_all(&models);
            let hits = server.hits().len();
            block_on(download(app.handle().clone(), models.clone(), &transfer)).unwrap();
            assert_eq!(server.hits().len(), hits, "a complete install downloads nothing");
        }
    }
}
