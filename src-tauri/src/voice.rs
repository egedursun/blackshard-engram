use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Runtime};

use crate::error::{AppError, AppResult};
pub use crate::pyengine::Layout;
use crate::pyengine::{run_uv, Spec, Texts};

pub const INSTALL_EVENT: &str = "voice://install-progress";
pub const SYNTHESIS_PROGRESS_EVENT: &str = "voice://synthesis-progress";
pub const MIN_REFERENCE_MS: i64 = 3_000;
pub const MAX_REFERENCE_MS: i64 = crate::rules::LOCAL.voice_sample_ms();
pub const MAX_REFERENCE_TEXT_CHARS: usize = 2_000;
pub const MAX_TEXT_CHARS: usize = 5_000;
pub const MAX_CLIP_MS: i64 = 25_000;
pub const ANALYSIS_MS: i64 = 45_000;
const CPU_RUNTIME_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const CUDA_RUNTIME_BYTES: u64 = 7 * 1024 * 1024 * 1024;

pub static SPEC: Spec = Spec {
    root_env: "BS_VOICE_ROOT",
    threads_env: "BS_VOICE_THREADS",
    ready_timeout: Duration::from_secs(180),
    job_timeout: Duration::from_secs(420),
    idle_shutdown: crate::pyengine::ACTIVE_IDLE,
    private_torch_home: true,
    threads: crate::pyengine::worker_threads,
    low_priority: false,
    texts: Texts {
        app_dir_missing: "core.tts.app_dir_missing",
        installer_missing: "core.tts.installer_missing",
        installer_start_failed: "core.tts.installer_start_failed",
        components_failed: "core.tts.components_failed",
        cancelled: "core.tts.cancelled",
        stopped: "core.tts.stopped",
        start_failed: "core.tts.start_failed",
        start_failed_detail: "core.tts.start_failed_detail",
        stdin_failed: "core.tts.stdin_failed",
        stdout_failed: "core.tts.stdout_failed",
        busy: "core.tts.busy",
        request_failed: "core.tts.request_failed",
    },
    error: engine_error,
};

struct Asset {
    url: &'static str,
    name: &'static str,
    path: &'static str,
    bytes: u64,
    sha256: &'static str,
}

macro_rules! mirror {
    ($path:literal) => {
        concat!("https://huggingface.co/egedursun/blackshard-models/resolve/33a8522ad0d420e19bc40cdd36cbfcdeb14876c0/", $path)
    };
}

const ASSETS: &[Asset] = &[
    Asset {
        url: mirror!("voxcpm2/LICENSE"),
        name: "voxcpm2-LICENSE",
        path: "voxcpm2/LICENSE",
        bytes: 11_298,
        sha256: "4f10acc209addacfad28293315c74c4cd648f771ee1263a748f1781d1e0265e4",
    },
    Asset {
        url: mirror!("voxcpm2/config.json"),
        name: "voxcpm2-config-json",
        path: "voxcpm2/config.json",
        bytes: 4_336,
        sha256: "405f0dcd92f7feba6011ed4eac5c8d4f74cba9712f07fd5cfa3063bbdd95402c",
    },
    Asset {
        url: mirror!("voxcpm2/tokenizer.json"),
        name: "voxcpm2-tokenizer-json",
        path: "voxcpm2/tokenizer.json",
        bytes: 3_676_772,
        sha256: "f8984687e4a92a3503d521396d454b7d68e9fdaab2a0288eb3536c7c1aa4bc20",
    },
    Asset {
        url: mirror!("voxcpm2/tokenizer_config.json"),
        name: "voxcpm2-tokenizer_config-json",
        path: "voxcpm2/tokenizer_config.json",
        bytes: 5_059,
        sha256: "e78a3ebb48a0b9437efd1823b6b726c823da89e49dd8bcc90c02419d9baa772b",
    },
    Asset {
        url: mirror!("voxcpm2/special_tokens_map.json"),
        name: "voxcpm2-special_tokens_map-json",
        path: "voxcpm2/special_tokens_map.json",
        bytes: 1_632,
        sha256: "068594063e37662c02b21acf42ebb334ef6a74fb810e68a2368f88f08351de76",
    },
    Asset {
        url: mirror!("voxcpm2/audiovae.pth"),
        name: "voxcpm2-audiovae-pth",
        path: "voxcpm2/audiovae.pth",
        bytes: 376_951_122,
        sha256: "94b5d51e107e0507d4acc976cfdadb64edd6fd06d1f751dadbf2fd1594274bf1",
    },
    Asset {
        url: mirror!("voxcpm2/model.safetensors"),
        name: "voxcpm2-model-safetensors",
        path: "voxcpm2/model.safetensors",
        bytes: 4_580_080_592,
        sha256: "f7f964cfa9da23653baec6e6f7750719977ad944ed9f95fe52fe3a620506891d",
    },
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceModelStatus {
    pub ready: bool,
    pub models_ready: bool,
    pub runtime_ready: bool,
    pub installing: bool,
    pub engine_available: bool,
    pub downloaded_bytes: u64,
    pub expected_bytes: u64,
    pub required_bytes: u64,
    pub free_bytes: Option<u64>,
    pub accelerator: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgress {
    pub stage: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
}

pub type Engine = crate::pyengine::Engine;

pub fn engine() -> Engine {
    Engine::new(&SPEC)
}

pub fn layout(models_dir: &Path) -> Layout {
    Layout::new(models_dir, "voice")
}

fn model_path(l: &Layout, asset: &Asset) -> PathBuf {
    l.root.join("models").join(asset.path)
}

fn asset_done(l: &Layout, asset: &Asset) -> bool {
    fs::metadata(model_path(l, asset)).map(|m| m.is_file() && m.len() == asset.bytes).unwrap_or(false)
}

fn expected_bytes() -> u64 {
    ASSETS.iter().map(|a| a.bytes).sum()
}

pub fn engine_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let dir = crate::seams::resource_dir(app)?.join("voice-engine");
    (dir.join("engine").join("worker.py").is_file() && dir.join("voxcpm").join("model").join("voxcpm2.py").is_file()).then_some(dir)
}

fn requirements(engine: &Path, cuda: bool) -> PathBuf {
    engine.join(if cuda { "requirements-cuda.txt" } else { "requirements.txt" })
}

fn requirements_hash(engine: &Path, cuda: bool) -> String {
    let text = fs::read(requirements(engine, cuda)).unwrap_or_default();
    hex::encode(Sha256::digest(&text))
}

fn runtime_marker(l: &Layout) -> PathBuf {
    l.base.join(".runtime.done")
}

fn cuda_marked(l: &Layout) -> bool {
    fs::read_to_string(l.base.join(".runtime.kind")).map(|k| k.trim() == "cuda").unwrap_or(false)
}

fn runtime_ready(l: &Layout, engine: Option<&Path>, cuda: bool) -> bool {
    let Some(engine) = engine else { return false };
    l.python().is_file() && fs::read_to_string(runtime_marker(l)).map(|v| v.trim() == requirements_hash(engine, cuda)).unwrap_or(false)
}

fn downloaded_bytes(l: &Layout) -> u64 {
    ASSETS
        .iter()
        .map(|a| if asset_done(l, a) { a.bytes } else { crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes) })
        .sum()
}

fn required_bytes(l: &Layout, runtime_ready: bool, cuda: bool) -> u64 {
    let pending: u64 = ASSETS.iter().filter(|a| !asset_done(l, a)).map(|a| a.bytes - crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes)).sum();
    pending + if runtime_ready { 0 } else if cuda { CUDA_RUNTIME_BYTES } else { CPU_RUNTIME_BYTES }
}

pub fn remove_retired(models_dir: &Path) {
    let _ = fs::remove_dir_all(models_dir.join("audio8"));
    let _ = fs::remove_file(models_dir.join("audio8-worker.log"));
}

pub fn discard_partial(models_dir: &Path) {
    let _ = fs::remove_dir_all(layout(models_dir).downloads);
}

pub fn ready<R: Runtime>(app: &AppHandle<R>, models_dir: &Path) -> bool {
    let l = layout(models_dir);
    let engine = engine_dir(app);
    ASSETS.iter().all(|a| asset_done(&l, a)) && runtime_ready(&l, engine.as_deref(), cuda_marked(&l))
}

pub fn status<R: Runtime>(app: &AppHandle<R>, models_dir: &Path, installing: bool) -> VoiceModelStatus {
    let l = layout(models_dir);
    let engine = engine_dir(app);
    let models_ready = ASSETS.iter().all(|a| asset_done(&l, a));
    let installed_kind = cuda_marked(&l);
    let runtime_ready = runtime_ready(&l, engine.as_deref(), installed_kind);
    let accelerator = if runtime_ready { if cfg!(target_os = "macos") { "mps" } else if installed_kind { "cuda" } else { "cpu" } } else { crate::imagegen::accelerator() };
    VoiceModelStatus {
        ready: models_ready && runtime_ready && engine.is_some(),
        models_ready,
        runtime_ready,
        installing,
        engine_available: engine.is_some() && crate::pyengine::uv_path(&SPEC.texts).is_ok(),
        downloaded_bytes: downloaded_bytes(&l),
        expected_bytes: expected_bytes(),
        required_bytes: required_bytes(&l, runtime_ready, accelerator == "cuda"),
        free_bytes: crate::fetch::free_space(models_dir),
        accelerator: accelerator.into(),
    }
}

fn emit_install<R: Runtime>(app: &AppHandle<R>, stage: &str, done: u64, total: u64) {
    crate::alerts::emit_global(app, INSTALL_EVENT, InstallProgress { stage: stage.into(), downloaded_bytes: done, total_bytes: total });
}

pub async fn install<R: Runtime>(app: AppHandle<R>, models_dir: PathBuf, transfer: std::sync::Arc<crate::fetch::Transfer>) -> AppResult<()> {
    let engine = engine_dir(&app).ok_or_else(|| AppError::Model(crate::t!("core.tts.engine_missing")))?;
    let uv = crate::pyengine::uv_path(&SPEC.texts)?;
    let l = layout(&models_dir);
    let cuda = crate::imagegen::accelerator() == "cuda";
    fs::create_dir_all(&l.base)?;
    fs::create_dir_all(l.root.join("models"))?;
    let runtime_done = runtime_ready(&l, Some(&engine), cuda) && cuda_marked(&l) == cuda;
    crate::fetch::ensure_space(&models_dir, required_bytes(&l, runtime_done, cuda))?;
    let total = expected_bytes();
    let client = crate::fetch::client()?;
    let mut done: u64 = ASSETS.iter().filter(|a| asset_done(&l, a)).map(|a| a.bytes).sum();
    emit_install(&app, "download", done, total);
    for asset in ASSETS {
        if asset_done(&l, asset) {
            continue;
        }
        let report = |received: u64| emit_install(&app, "download", done + received.min(asset.bytes), total);
        let downloaded = crate::fetch::download_controlled(&client, asset.url, asset.bytes, asset.sha256, &l.downloads, asset.name, &report, Some(&transfer))
            .await
            .map_err(|e| match e {
                AppError::Validation(_) => AppError::Model(crate::t!("core.voice.download_unverified")),
                other => other,
            })?;
        let target = model_path(&l, asset);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        let _ = fs::remove_file(&target);
        fs::rename(&downloaded, &target).or_else(|_| fs::copy(&downloaded, &target).map(|_| ()).and_then(|_| fs::remove_file(&downloaded)))?;
        crate::verify::record(&l.base, asset.name, &target, asset.sha256)?;
        done += asset.bytes;
    }
    for asset in ASSETS.iter() {
        crate::verify::ensure(&l.base, asset.name, &model_path(&l, asset), asset.sha256).map_err(|e| match e {
            AppError::Validation(_) => AppError::Model(crate::t!("core.voice.download_unverified")),
            other => other,
        })?;
    }
    if !runtime_done {
        emit_install(&app, "runtime", total, total);
        let env = l.env.to_string_lossy().into_owned();
        let list = requirements(&engine, cuda).to_string_lossy().into_owned();
        let layout_c = layout(&models_dir);
        let transfer_c = std::sync::Arc::clone(&transfer);
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            let _ = fs::remove_dir_all(&layout_c.env);
            run_uv(&uv, &layout_c, &["venv", "--python", "3.12", "--seed", "--quiet", &env], &transfer_c, &SPEC.texts)?;
            crate::pyengine::pip_install(&uv, &layout_c, Path::new(&list), &transfer_c, &SPEC.texts)
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
        fs::write(runtime_marker(&l), requirements_hash(&engine, cuda))?;
        fs::write(l.base.join(".runtime.kind"), if cuda { "cuda" } else { "cpu" })?;
        let _ = fs::remove_dir_all(&l.cache);
    }
    let _ = fs::remove_dir_all(&l.downloads);
    emit_install(&app, "done", total, total);
    Ok(())
}

fn engine_error(kind: &str, reply: &Value) -> AppError {
    match kind {
        "reference" => AppError::Validation(crate::t!("core.tts.reference_unreadable")),
        "memory" => AppError::Model(crate::t!("core.tts.memory")),
        "bad_request" => AppError::Validation(crate::t!("core.tts.empty_text")),
        _ => {
            let unknown = crate::t!("core.tts.unknown_error");
            let message = reply.get("message").and_then(Value::as_str).unwrap_or("");
            AppError::Model(crate::t!("core.tts.engine_error", detail = message.lines().next().filter(|l| !l.is_empty()).unwrap_or(&unknown)))
        }
    }
}

#[derive(Debug, Clone)]
pub struct CloneRow {
    pub reference_text: String,
    pub duration_ms: i64,
    pub source_kind: String,
    pub source_key: Option<String>,
    pub clip_start_ms: i64,
    pub source_duration_ms: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Window {
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
}

pub fn pick_window(segments: &[crate::transcribe::Segment], analyzed_ms: i64, total_ms: i64) -> Option<Window> {
    let usable: Vec<&crate::transcribe::Segment> = segments
        .iter()
        .filter(|s| s.end_ms > s.start_ms && s.start_ms < total_ms)
        .filter(|s| total_ms <= analyzed_ms || s.end_ms <= analyzed_ms - 300)
        .collect();
    let mut best: Option<(usize, usize, i64)> = None;
    for i in 0..usable.len() {
        let mut j = i;
        while j + 1 < usable.len() && usable[j + 1].end_ms - usable[i].start_ms <= MAX_CLIP_MS {
            j += 1;
        }
        let span = usable[j].end_ms.min(total_ms) - usable[i].start_ms;
        if span > MAX_CLIP_MS {
            continue;
        }
        if best.is_none_or(|(_, _, d)| span > d) {
            best = Some((i, j, span));
        }
    }
    let (i, j, span) = best?;
    if span < MIN_REFERENCE_MS {
        return None;
    }
    let start_ms = (usable[i].start_ms - 80).max(0);
    let mut end_ms = (usable[j].end_ms + 150).min(total_ms);
    if let Some(next) = usable.get(j + 1) {
        end_ms = end_ms.min(next.start_ms.max(usable[j].end_ms));
    }
    let text = usable[i..=j].iter().map(|s| s.text.trim()).collect::<Vec<_>>().join(" ");
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        return None;
    }
    Some(Window { start_ms, end_ms, text })
}

pub fn get_clone(conn: &Connection) -> AppResult<Option<CloneRow>> {
    Ok(conn
        .query_row(
            "SELECT reference_text, duration_ms, source_kind, source_key, clip_start_ms, source_duration_ms, created_at FROM voice_clone WHERE id = 1",
            [],
            |row| {
                Ok(CloneRow {
                    reference_text: row.get(0)?,
                    duration_ms: row.get(1)?,
                    source_kind: row.get(2)?,
                    source_key: row.get(3)?,
                    clip_start_ms: row.get(4)?,
                    source_duration_ms: row.get(5)?,
                    created_at: row.get(6)?,
                })
            },
        )
        .optional()?)
}

pub fn set_clone(conn: &Connection, row: &CloneRow) -> AppResult<()> {
    conn.execute(
        "INSERT INTO voice_clone (id, reference_text, duration_ms, source_kind, source_key, clip_start_ms, source_duration_ms, created_at)
         VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET reference_text = excluded.reference_text, duration_ms = excluded.duration_ms,
           source_kind = excluded.source_kind, source_key = excluded.source_key, clip_start_ms = excluded.clip_start_ms,
           source_duration_ms = excluded.source_duration_ms, created_at = excluded.created_at",
        params![row.reference_text, row.duration_ms, row.source_kind, row.source_key, row.clip_start_ms, row.source_duration_ms, row.created_at],
    )?;
    Ok(())
}

pub fn clear_clone(conn: &Connection) -> AppResult<Vec<String>> {
    let files = list_samples(conn)?.into_iter().map(|s| s.file_name).collect();
    conn.execute("DELETE FROM voice_samples", [])?;
    conn.execute("DELETE FROM voice_clone", [])?;
    Ok(files)
}

#[derive(Debug, Clone)]
pub struct SampleRow {
    pub id: String,
    pub text: String,
    pub file_name: String,
    pub duration_ms: i64,
    pub created_at: i64,
}

pub fn list_samples(conn: &Connection) -> AppResult<Vec<SampleRow>> {
    let mut stmt = conn.prepare(
        "SELECT id, text, file_name, duration_ms, created_at FROM voice_samples ORDER BY created_at DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(SampleRow {
            id: row.get(0)?,
            text: row.get(1)?,
            file_name: row.get(2)?,
            duration_ms: row.get(3)?,
            created_at: row.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn get_sample(conn: &Connection, id: &str) -> AppResult<Option<SampleRow>> {
    Ok(list_samples(conn)?.into_iter().find(|s| s.id == id))
}

pub fn insert_sample(conn: &Connection, row: &SampleRow) -> AppResult<()> {
    conn.execute(
        "INSERT INTO voice_samples (id, text, file_name, duration_ms, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![row.id, row.text, row.file_name, row.duration_ms, row.created_at],
    )?;
    Ok(())
}

pub fn delete_sample(conn: &Connection, id: &str) -> AppResult<Option<String>> {
    let previous = get_sample(conn, id)?.map(|s| s.file_name);
    conn.execute("DELETE FROM voice_samples WHERE id = ?1", params![id])?;
    Ok(previous)
}

pub fn normalize_text(text: &str, max: usize, label: &str) -> AppResult<String> {
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        return Err(AppError::Validation(crate::t!("core.voice.field_empty", label = label)));
    }
    if collapsed.chars().count() > max {
        return Err(AppError::Validation(crate::t!("core.voice.field_too_long", label = label, max = max)));
    }
    Ok(collapsed)
}

pub fn validate_reference_duration(duration_ms: i64) -> AppResult<()> {
    if duration_ms < MIN_REFERENCE_MS {
        return Err(AppError::Validation(crate::t!("core.voice.sample_too_short")));
    }
    if duration_ms > MAX_REFERENCE_MS {
        return Err(AppError::Validation(crate::t!("core.voice.sample_too_long")));
    }
    Ok(())
}

pub fn new_seed() -> u32 {
    (uuid::Uuid::new_v4().as_u128() & 0x7fff_ffff) as u32
}

fn hard_split(piece: &str, max: usize, out: &mut Vec<String>) {
    let mut current = String::new();
    for word in piece.split_whitespace() {
        if !current.is_empty() && current.chars().count() + 1 + word.chars().count() > max {
            out.push(std::mem::take(&mut current));
        }
        if !current.is_empty() {
            current.push(' ');
        }
        current.push_str(word);
    }
    if !current.is_empty() {
        out.push(current);
    }
}

fn sentences(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    let chars: Vec<char> = text.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        if c == '\n' {
            if !current.trim().is_empty() {
                out.push(current.trim().to_string());
            }
            current.clear();
            continue;
        }
        current.push(c);
        let terminal = matches!(c, '.' | '!' | '?' | '…' | ';' | ':');
        let next_is_space = chars.get(i + 1).is_none_or(|n| n.is_whitespace());
        if terminal && next_is_space {
            out.push(current.trim().to_string());
            current.clear();
        }
    }
    if !current.trim().is_empty() {
        out.push(current.trim().to_string());
    }
    out.into_iter().filter(|s| !s.is_empty()).collect()
}

pub fn split_text(text: &str, max: usize) -> Vec<String> {
    let mut units = Vec::new();
    for sentence in sentences(text) {
        let sentence = sentence.split_whitespace().collect::<Vec<_>>().join(" ");
        if sentence.chars().count() <= max {
            units.push(sentence);
            continue;
        }
        let mut clause = String::new();
        for part in sentence.split_inclusive(',') {
            if !clause.is_empty() && clause.chars().count() + part.chars().count() > max {
                hard_split(&clause, max, &mut units);
                clause.clear();
            }
            clause.push_str(part);
        }
        if !clause.trim().is_empty() {
            hard_split(&clause, max, &mut units);
        }
    }
    let mut chunks: Vec<String> = Vec::new();
    for unit in units {
        match chunks.last_mut() {
            Some(last) if last.chars().count() + 1 + unit.chars().count() <= max => {
                last.push(' ');
                last.push_str(&unit);
            }
            _ => chunks.push(unit),
        }
    }
    chunks
}

#[cfg(test)]
pub fn test_assets() -> Vec<(&'static str, u64)> {
    ASSETS.iter().map(|a| (a.path, a.bytes)).collect()
}

#[cfg(test)]
pub fn sealed_test_assets(models_dir: &Path) -> Vec<crate::media_harness::TestAsset> {
    let l = layout(models_dir);
    ASSETS.iter().map(|a| crate::media_harness::TestAsset { path: model_path(&l, a), bytes: a.bytes, url: crate::media_harness::mirror_path(a.url), seal: Some((l.base.clone(), a.name.to_string(), a.sha256.to_string())) }).collect()
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_voice_file_comes_from_the_pinned_mirror_with_a_unique_name() {
        for asset in ASSETS {
            assert!(asset.url.contains("/egedursun/blackshard-models/resolve/33a8522ad0d420e19bc40cdd36cbfcdeb14876c0/voxcpm2/"), "{}", asset.name);
            assert!(asset.url.ends_with(asset.path) && asset.sha256.len() == 64 && asset.bytes > 0, "{}", asset.name);
        }
        let names: std::collections::HashSet<_> = ASSETS.iter().map(|a| a.name).collect();
        assert_eq!(names.len(), ASSETS.len(), "partial downloads would collide");
    }

    #[test]
    fn voice_engine_messages_exist_in_every_language() {
        for key in SPEC.texts.keys() {
            assert_ne!(crate::i18n::t(key), key, "{key}");
        }
    }

    fn seg(start_ms: i64, end_ms: i64, text: &str) -> crate::transcribe::Segment {
        crate::transcribe::Segment { start_ms, end_ms, text: text.into() }
    }

    #[test]
    fn the_longest_clear_stretch_under_the_limit_becomes_the_reference_clip() {
        let segments = [seg(0, 4_000, " Hello there "), seg(4_100, 9_000, "my  name is Deniz."), seg(9_200, 20_000, "I grew up by the sea."), seg(30_000, 60_000, "far too long")];
        let window = pick_window(&segments, 45_000, 60_000).unwrap();
        assert_eq!(window, Window { start_ms: 0, end_ms: 20_150, text: "Hello there my name is Deniz. I grew up by the sea.".into() });
        assert!(pick_window(&[seg(0, 2_000, "short")], 45_000, 2_000).is_none(), "under three seconds is not enough");
        assert!(pick_window(&[seg(0, 5_000, "   ")], 45_000, 5_000).is_none(), "a window with no words is not a reference");
        let analysed = pick_window(&[seg(0, 10_000, "kept"), seg(44_900, 49_000, "cut at the edge")], 45_000, 90_000).unwrap();
        assert_eq!(analysed.text, "kept", "a segment running past the analysed part is dropped");
        let next = pick_window(&[seg(1_000, 10_000, "a"), seg(10_050, 40_000, "b")], 45_000, 40_000).unwrap();
        assert_eq!(next.end_ms, 10_050, "the clip ends before the next segment starts");
    }

    #[test]
    fn long_text_splits_at_sentences_then_commas_then_words() {
        assert_eq!(split_text("One. Two!\nThree? Four", 100), vec!["One. Two! Three? Four"]);
        assert_eq!(split_text("First sentence here. Second one.", 22), vec!["First sentence here.", "Second one."]);
        let commas = split_text("alpha beta, gamma delta, epsilon zeta, eta theta.", 20);
        assert!(commas.iter().all(|c| c.chars().count() <= 20), "{commas:?}");
        assert_eq!(commas.join(" "), "alpha beta, gamma delta, epsilon zeta, eta theta.");
        let words = split_text(&"word ".repeat(30), 12);
        assert!(words.iter().all(|c| c.chars().count() <= 12));
        assert_eq!(split_text("3.5 litres", 100), vec!["3.5 litres"], "a dot inside a number is not a sentence end");
        assert!(split_text("   ", 10).is_empty());
    }

    #[test]
    fn reference_text_and_length_are_checked() {
        assert_eq!(normalize_text("  a \n b ", 10, "x").unwrap(), "a b");
        assert!(normalize_text("   ", 10, "x").is_err());
        assert!(normalize_text("abcdef", 5, "x").is_err());
        assert!(validate_reference_duration(MIN_REFERENCE_MS).is_ok());
        assert!(validate_reference_duration(MIN_REFERENCE_MS - 1).is_err());
        assert!(validate_reference_duration(MAX_REFERENCE_MS + 1).is_err());
        assert!(new_seed() <= 0x7fff_ffff);
    }

    mod integration {
        use super::*;

        #[test]
        fn the_clone_and_its_samples_live_in_the_profile_database() {
            let dir = crate::media_harness::TempDir::new("voice-db");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(dir.path(), profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            assert!(get_clone(&conn).unwrap().is_none());
            let row = CloneRow { reference_text: "hi".into(), duration_ms: 4_000, source_kind: "recording".into(), source_key: None, clip_start_ms: 0, source_duration_ms: 4_000, created_at: 1 };
            set_clone(&conn, &row).unwrap();
            set_clone(&conn, &CloneRow { reference_text: "again".into(), ..row.clone() }).unwrap();
            assert_eq!(get_clone(&conn).unwrap().unwrap().reference_text, "again", "there is one voice per profile");
            let (a, b) = ("a".repeat(32), "b".repeat(32));
            for (id, at) in [(&a, 1), (&b, 2)] {
                insert_sample(&conn, &SampleRow { id: id.clone(), text: id.clone(), file_name: format!("{id}.wav"), duration_ms: 1, created_at: at }).unwrap();
            }
            assert_eq!(list_samples(&conn).unwrap().iter().map(|s| s.id.clone()).collect::<Vec<_>>(), vec![b.clone(), a.clone()], "newest first");
            assert_eq!(delete_sample(&conn, &a).unwrap(), Some(format!("{a}.wav")));
            assert!(delete_sample(&conn, &a).unwrap().is_none());
            assert!(insert_sample(&conn, &SampleRow { id: "../x".into(), text: String::new(), file_name: "x.wav".into(), duration_ms: 1, created_at: 3 }).is_err(), "the database refuses ids that are not ours");
            assert_eq!(clear_clone(&conn).unwrap(), vec![format!("{b}.wav")]);
            assert!(get_clone(&conn).unwrap().is_none() && list_samples(&conn).unwrap().is_empty());
            let models = dir.join("models");
            std::fs::create_dir_all(models.join("audio8")).unwrap();
            std::fs::write(models.join("audio8-worker.log"), b"x").unwrap();
            remove_retired(&models);
            assert!(!models.join("audio8").exists() && !models.join("audio8-worker.log").exists(), "the retired voice engine is cleaned up");
            std::fs::create_dir_all(layout(&models).downloads).unwrap();
            discard_partial(&models);
            assert!(!layout(&models).downloads.exists());
        }
    }
}
