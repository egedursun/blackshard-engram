use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};

pub const PROGRESS_EVENT: &str = "voice-model://download-progress";
pub const SYNTHESIS_PROGRESS_EVENT: &str = "voice://synthesis-progress";
pub const MIN_REFERENCE_MS: i64 = 3_000;
pub const MAX_REFERENCE_MS: i64 = 30_000;
pub const MAX_REFERENCE_TEXT_CHARS: usize = 2_000;
pub const MAX_TEXT_CHARS: usize = 5_000;
pub const MAX_CLIP_MS: i64 = 25_000;
pub const ANALYSIS_MS: i64 = 45_000;
const BASE_URL: &str = "https://huggingface.co/Edge0/Audio8-TTS-Realistic-Air/resolve/6bf7a980759d8022a66922ee975dab99229a2dd9/llama-cpp";

struct Asset {
    path: &'static str,
    bytes: u64,
    sha256: &'static str,
}

const ASSETS: &[Asset] = &[
    Asset { path: "audio8-runtime.json", bytes: 1_238, sha256: "75b9c2cd50a87f5ef9e21c6f61811abb5c24c8cd18a7d28a57bec21362b0c58f" },
    Asset { path: "LICENSE", bytes: 11_357, sha256: "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4" },
    Asset { path: "NOTICE", bytes: 95, sha256: "819129644b28fb066221d782dd27a6fe1d35f33f46718d4e61570614fb38854e" },
    Asset { path: "models/fast-f32.gguf", bytes: 267_949_824, sha256: "e1361c78976cde261655cadc576debf07a13461903f2f629d4f9b01ab340ae97" },
    Asset { path: "models/codebook_embeddings.f32", bytes: 146_800_640, sha256: "004322f2d5593c5ce800bb6a7128a4def9053be556922abec9f001d80bd083d0" },
    Asset { path: "models/audio8-realistic-codec-f32.gguf", bytes: 1_351_723_040, sha256: "166a3beebc4f911dbee331fffcde4e8ff61948be5774ba14ff35ab594787fef3" },
    Asset { path: "models/slow-f32.gguf", bytes: 1_996_471_552, sha256: "5aaa784993a35e126ce18934fe4d61f981e9c644c86b8b817660d6ac0ce711eb" },
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceModelStatus {
    pub ready: bool,
    pub downloaded_bytes: u64,
    pub expected_bytes: u64,
    pub downloading: bool,
    pub runtime_available: bool,
    pub required_bytes: u64,
    pub free_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadProgress {
    downloaded_bytes: u64,
    total_bytes: u64,
}

pub fn model_dir(models_dir: &Path) -> PathBuf {
    models_dir.join("audio8")
}

fn expected_bytes() -> u64 {
    ASSETS.iter().map(|a| a.bytes).sum()
}

fn complete(dir: &Path, asset: &Asset) -> bool {
    fs::metadata(dir.join(asset.path)).map(|m| m.len() == asset.bytes).unwrap_or(false)
}

fn partial_name(asset: &Asset) -> String {
    asset.path.replace('/', "-")
}

fn downloaded_bytes(dir: &Path) -> u64 {
    let downloads = dir.join("downloads");
    ASSETS
        .iter()
        .map(|a| if complete(dir, a) { a.bytes } else { crate::fetch::partial_len(&downloads, &partial_name(a)).min(a.bytes) })
        .sum()
}

pub fn status(models_dir: &Path) -> VoiceModelStatus {
    let dir = model_dir(models_dir);
    let downloaded = downloaded_bytes(&dir);
    VoiceModelStatus {
        ready: ASSETS.iter().all(|a| complete(&dir, a)),
        downloaded_bytes: downloaded,
        expected_bytes: expected_bytes(),
        downloading: false,
        runtime_available: crate::tts_engine::runtime_path().is_ok(),
        required_bytes: expected_bytes().saturating_sub(downloaded),
        free_bytes: crate::fetch::free_space(models_dir),
    }
}

pub fn discard_partial(models_dir: &Path) {
    let _ = fs::remove_dir_all(model_dir(models_dir).join("downloads"));
}

pub async fn download(app: AppHandle, models_dir: PathBuf, transfer: &crate::fetch::Transfer) -> AppResult<()> {
    let dir = model_dir(&models_dir);
    fs::create_dir_all(dir.join("models"))?;
    crate::fetch::ensure_space(&models_dir, expected_bytes().saturating_sub(downloaded_bytes(&dir)))?;
    let client = crate::fetch::client()?;
    let total = expected_bytes();
    let mut done: u64 = ASSETS.iter().filter(|a| complete(&dir, a)).map(|a| a.bytes).sum();
    let _ = app.emit(PROGRESS_EVENT, DownloadProgress { downloaded_bytes: done, total_bytes: total });
    let downloads = dir.join("downloads");
    for asset in ASSETS {
        if complete(&dir, asset) {
            continue;
        }
        let report = |received: u64| {
            let _ = app.emit(PROGRESS_EVENT, DownloadProgress { downloaded_bytes: done + received.min(asset.bytes), total_bytes: total });
        };
        let name = partial_name(asset);
        let downloaded = crate::fetch::download_controlled(&client, &format!("{BASE_URL}/{}", asset.path), asset.bytes, asset.sha256, &downloads, &name, &report, Some(transfer)).await.map_err(|e| match e {
            AppError::Validation(_) => AppError::Model(crate::t!("core.voice.download_unverified")),
            other => other,
        })?;
        fs::rename(&downloaded, dir.join(asset.path))?;
        done += asset.bytes;
    }
    let _ = fs::remove_dir_all(&downloads);
    Ok(())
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
