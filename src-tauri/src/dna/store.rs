use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, LazyLock, Mutex};

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, Runtime};

use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

pub const SECTIONS: [&str; 12] = ["source", "markers", "clinvar", "notable_variants", "mtdna", "y", "homozygosity", "continental_ancestry", "regional_ancestry", "neanderthal", "polygenic_scores", "drug_response"];
const MAX_NAME: usize = 255;

static RUNNING: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(|| Mutex::new(HashSet::new()));

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileRow {
    pub id: String,
    pub name: String,
    pub bytes: i64,
    pub sha256: String,
    pub status: String,
    pub kind: Option<String>,
    pub vendor: Option<String>,
    pub build: Option<i64>,
    pub sex: Option<String>,
    pub genotypes: Option<i64>,
    pub error: Option<String>,
    pub pack: Option<String>,
    pub seconds: Option<f64>,
    pub created_at: i64,
    pub analyzed_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisEvent {
    pub file_id: String,
    pub status: String,
    pub stage: Option<String>,
    pub progress: Option<f64>,
    pub part: Option<u32>,
    pub parts: Option<u32>,
    pub error: Option<String>,
}

const COLUMNS: &str = "id, name, bytes, sha256, status, kind, vendor, build, sex, genotypes, error, pack, seconds, created_at, analyzed_at";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<FileRow> {
    Ok(FileRow {
        id: r.get(0)?,
        name: r.get(1)?,
        bytes: r.get(2)?,
        sha256: r.get(3)?,
        status: r.get(4)?,
        kind: r.get(5)?,
        vendor: r.get(6)?,
        build: r.get(7)?,
        sex: r.get(8)?,
        genotypes: r.get(9)?,
        error: r.get(10)?,
        pack: r.get(11)?,
        seconds: r.get(12)?,
        created_at: r.get(13)?,
        analyzed_at: r.get(14)?,
    })
}

pub fn files_dir(data: &UserData) -> PathBuf {
    data.dna_dir.join("files")
}

pub fn incoming_dir(data: &UserData) -> PathBuf {
    data.dna_dir.join("incoming")
}

fn work_dir(data: &UserData, id: &str) -> PathBuf {
    data.dna_dir.join("work").join(id)
}

fn safe_name(name: &str) -> String {
    let cleaned: String = name.chars().map(|c| if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { c }).collect();
    let trimmed = cleaned.trim().trim_matches('.');
    let name = if trimmed.is_empty() { "dna.txt" } else { trimmed };
    name.chars().take(MAX_NAME).collect()
}

pub fn genotypes_path(data: &UserData, id: &str) -> PathBuf {
    files_dir(data).join(id).join("genotypes.sqlite")
}

pub fn file_path(data: &UserData, file: &FileRow) -> PathBuf {
    files_dir(data).join(&file.id).join(safe_name(&file.name))
}

pub fn list(conn: &Connection) -> AppResult<Vec<FileRow>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM dna_files ORDER BY created_at"))?;
    let rows = stmt.query_map([], row)?.collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get(conn: &Connection, id: &str) -> AppResult<Option<FileRow>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM dna_files WHERE id = ?1"), [id], row).optional()?)
}

pub fn add(data: &UserData, source: &std::path::Path, name: &str) -> AppResult<FileRow> {
    let name = safe_name(name);
    let mut input = fs::File::open(source).map_err(|_| AppError::Validation(crate::t!("core.dna.unreadable_source", name = name)))?;
    let id = crate::commands::common::new_id();
    let dir = files_dir(data).join(&id);
    fs::create_dir_all(&dir)?;
    let target = dir.join(&name);
    let staging = dir.join(format!("{name}.part"));
    let copied = (|| -> AppResult<(u64, String)> {
        let mut out = std::io::BufWriter::new(fs::File::create(&staging)?);
        let mut hasher = Sha256::new();
        let mut buffer = vec![0u8; 1 << 20];
        let mut total = 0u64;
        loop {
            let n = std::io::Read::read(&mut input, &mut buffer)?;
            if n == 0 {
                break;
            }
            hasher.update(&buffer[..n]);
            std::io::Write::write_all(&mut out, &buffer[..n])?;
            total += n as u64;
        }
        std::io::Write::flush(&mut out)?;
        Ok((total, hex::encode(hasher.finalize())))
    })();
    let (bytes, sha) = match copied {
        Ok(v) => v,
        Err(e) => {
            let _ = fs::remove_dir_all(&dir);
            return Err(e);
        }
    };
    let reject = |e: AppError| {
        let _ = fs::remove_dir_all(&dir);
        Err(e)
    };
    if bytes == 0 {
        return reject(AppError::Validation(crate::t!("core.dna.empty_file")));
    }
    let conn = data.conn()?;
    let existing: Option<String> = conn.query_row("SELECT name FROM dna_files WHERE sha256 = ?1", [&sha], |r| r.get(0)).optional()?;
    if let Some(existing) = existing {
        return reject(AppError::Validation(crate::t!("core.dna.already_added", name = existing)));
    }
    if let Err(e) = fs::rename(&staging, &target) {
        return reject(e.into());
    }
    if let Err(e) = conn.execute("INSERT INTO dna_files (id, name, bytes, sha256, status, created_at) VALUES (?1, ?2, ?3, ?4, 'pending', ?5)", params![id, name, bytes as i64, sha, crate::commands::common::now_ms()]) {
        return reject(e.into());
    }
    get(&conn, &id)?.ok_or_else(|| AppError::Internal(crate::t!("core.dna.missing_after_add")))
}

pub fn delete(data: &UserData, id: &str) -> AppResult<()> {
    if RUNNING.lock().map(|r| r.contains(&running_key(data, id))).unwrap_or(false) {
        return Err(AppError::Validation(crate::t!("core.dna.delete_while_running")));
    }
    let conn = data.conn()?;
    let found = get(&conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.dna.not_found")))?;
    conn.execute("DELETE FROM dna_files WHERE id = ?1", [&found.id])?;
    drop(conn);
    let _ = fs::remove_dir_all(files_dir(data).join(&found.id));
    let _ = fs::remove_dir_all(work_dir(data, &found.id));
    Ok(())
}

pub fn reanalyze(conn: &Connection, id: &str) -> AppResult<()> {
    let changed = conn.execute("UPDATE dna_files SET status = 'pending', error = NULL WHERE id = ?1 AND status IN ('done', 'failed')", [id])?;
    if changed == 0 {
        return Err(AppError::Validation(crate::t!("core.dna.cannot_reanalyze")));
    }
    Ok(())
}

pub fn sweep(data: &UserData) {
    let _ = fs::remove_dir_all(incoming_dir(data));
    let _ = fs::remove_dir_all(data.dna_dir.join("work"));
}

pub fn requeue_stale(conn: &Connection) -> AppResult<()> {
    conn.execute("UPDATE dna_files SET status = 'pending' WHERE status = 'running' OR (status = 'done' AND (pack IS NULL OR pack != ?1))", [super::pack_version()])?;
    Ok(())
}

fn next_pending(conn: &Connection) -> AppResult<Option<FileRow>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM dna_files WHERE status = 'pending' ORDER BY created_at LIMIT 1"), [], row).optional()?)
}

fn save(conn: &Connection, id: &str, result: &Value, seconds: f64) -> AppResult<()> {
    let source = result.get("source").cloned().unwrap_or(Value::Null);
    let tx = conn.unchecked_transaction()?;
    tx.execute("DELETE FROM dna_results WHERE file_id = ?1", [id])?;
    for section in SECTIONS {
        let body = result.get(section).cloned().unwrap_or(Value::Null);
        tx.execute("INSERT INTO dna_results (file_id, section, body) VALUES (?1, ?2, ?3)", params![id, section, serde_json::to_string(&body).map_err(|e| AppError::Internal(e.to_string()))?])?;
    }
    tx.execute(
        "UPDATE dna_files SET status = 'done', error = NULL, kind = ?2, vendor = ?3, build = ?4, sex = ?5, genotypes = ?6, pack = ?7, seconds = ?8, analyzed_at = ?9 WHERE id = ?1",
        params![
            id,
            source.get("kind").and_then(Value::as_str),
            source.get("vendor").and_then(Value::as_str),
            source.get("build").and_then(Value::as_i64),
            source.get("sex").and_then(Value::as_str),
            source.get("genotypes").and_then(Value::as_i64),
            super::pack_version(),
            seconds,
            crate::commands::common::now_ms()
        ],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn section(conn: &Connection, id: &str, name: &str) -> AppResult<Value> {
    let body: Option<String> = conn.query_row("SELECT body FROM dna_results WHERE file_id = ?1 AND section = ?2", params![id, name], |r| r.get(0)).optional()?;
    Ok(body.and_then(|b| serde_json::from_str(&b).ok()).unwrap_or(Value::Null))
}

pub fn ranked(conn: &Connection) -> AppResult<Vec<FileRow>> {
    let mut done: Vec<FileRow> = list(conn)?.into_iter().filter(|f| f.analyzed_at.is_some()).collect();
    done.sort_by_key(|f| (f.kind.as_deref() != Some("wgs"), -f.genotypes.unwrap_or(0), -f.analyzed_at.unwrap_or(0)));
    Ok(done)
}

pub fn best(conn: &Connection, name: &str) -> AppResult<Option<(FileRow, Value)>> {
    for file in ranked(conn)? {
        let value = section(conn, &file.id, name)?;
        let empty = value.is_null() || value.as_array().is_some_and(|a| a.is_empty() && !matches!(name, "clinvar" | "notable_variants"));
        if !empty {
            return Ok(Some((file, value)));
        }
    }
    Ok(None)
}

fn running_key(data: &UserData, id: &str) -> String {
    format!("{}:{id}", data.profile_id)
}

fn emit<R: Runtime>(app: &AppHandle<R>, profile: &str, event: AnalysisEvent) {
    let done = event.status == "done";
    crate::alerts::emit_shown(app, profile, super::ANALYSIS_EVENT, event);
    if done {
        crate::alerts::emit_shown(app, profile, "brain://changed", ());
    }
}

pub fn kick<R: Runtime>(app: AppHandle<R>, data: Arc<UserData>) {
    let owner = format!("{}:", data.profile_id);
    {
        let Ok(mut running) = RUNNING.lock() else { return };
        if running.iter().any(|k| k.starts_with(&owner)) {
            return;
        }
        running.insert(owner.clone());
    }
    std::thread::spawn(move || {
        let state = app.state::<crate::state::AppState>();
        let models_dir = state.models_dir.clone();
        loop {
            if !super::ready(&app, &models_dir) || state.runtime(&data.profile_id).is_none() {
                break;
            }
            let next = data.conn().ok().and_then(|conn| next_pending(&conn).ok().flatten());
            let Some(file) = next else { break };
            let key = running_key(&data, &file.id);
            if let Ok(mut running) = RUNNING.lock() {
                running.insert(key.clone());
            }
            if let Ok(conn) = data.conn() {
                crate::noted::kept("dna_status", conn.execute("UPDATE dna_files SET status = 'running' WHERE id = ?1", [&file.id]));
            }
            emit(&app, &data.profile_id, AnalysisEvent { file_id: file.id.clone(), status: "running".into(), stage: Some("start".into()), progress: Some(0.0), part: None, parts: None, error: None });
            let work = work_dir(&data, &file.id);
            let output = work.with_extension("json");
            let path = file_path(&data, &file);
            let id = file.id.clone();
            let app_c = app.clone();
            let genotypes = genotypes_path(&data, &file.id);
            let job = super::Job { file: &path, work: &work, output: &output, genotypes: &genotypes };
            let profile = data.profile_id.clone();
            let outcome = crate::kept::step_blocking("dna_analysis", &data.profile_id, || super::analyze(&app, &state.dna_engine, &models_dir, &job, |p| {
                *crate::state::lock(working()) = Some(profile.clone());
                if state.runtime(&profile).is_none() {
                    state.dna_engine.cancel();
                }
                emit(&app_c, &profile, AnalysisEvent { file_id: id.clone(), status: "running".into(), stage: Some(p.stage.into()), progress: Some(p.value), part: p.part, parts: p.parts, error: None });
            })
            .and_then(|reply| {
                let text = fs::read_to_string(&output)?;
                let result: Value = serde_json::from_str(&text).map_err(|e| AppError::Internal(e.to_string()))?;
                let seconds = reply.get("seconds").and_then(Value::as_f64).unwrap_or(0.0);
                save(&*data.conn()?, &file.id, &result, seconds)
            }))
            .unwrap_or_else(|| Err(crate::kept::failure()));
            *crate::state::lock(working()) = None;
            let _ = fs::remove_file(&output);
            let _ = fs::remove_dir_all(&work);
            if outcome.is_err() && state.runtime(&data.profile_id).is_none() {
                if let Ok(conn) = data.conn() {
                    crate::noted::kept("dna_status", conn.execute("UPDATE dna_files SET status = 'pending' WHERE id = ?1", [&file.id]));
                }
                if let Ok(mut running) = RUNNING.lock() {
                    running.remove(&key);
                }
                break;
            }
            match outcome {
                Ok(()) => emit(&app, &data.profile_id, AnalysisEvent { file_id: file.id.clone(), status: "done".into(), stage: None, progress: Some(1.0), part: None, parts: None, error: None }),
                Err(e) => {
                    let message = e.to_string();
                    if let Ok(conn) = data.conn() {
                        crate::noted::kept("dna_status", conn.execute("UPDATE dna_files SET status = 'failed', error = ?2, analyzed_at = ?3 WHERE id = ?1", params![file.id, message, crate::commands::common::now_ms()]));
                    }
                    emit(&app, &data.profile_id, AnalysisEvent { file_id: file.id.clone(), status: "failed".into(), stage: None, progress: None, part: None, parts: None, error: Some(message) });
                }
            }
            if let Ok(mut running) = RUNNING.lock() {
                running.remove(&key);
            }
        }
        if let Ok(mut running) = RUNNING.lock() {
            running.remove(&owner);
        }
    });
}

fn working() -> &'static Mutex<Option<String>> {
    static WORKING: std::sync::OnceLock<Mutex<Option<String>>> = std::sync::OnceLock::new();
    WORKING.get_or_init(Default::default)
}

pub fn stop(engine: &super::Engine, profile_id: &str) {
    if crate::state::lock(working()).as_deref() == Some(profile_id) {
        engine.cancel();
    }
}

pub fn any_running() -> bool {
    RUNNING.lock().map(|r| !r.is_empty()).unwrap_or(false)
}

pub fn analyzing(data: &UserData) -> Option<String> {
    let prefix = format!("{}:", data.profile_id);
    RUNNING.lock().ok()?.iter().find(|k| k.starts_with(&prefix) && k.len() > prefix.len()).map(|k| k[prefix.len()..].to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(tag: &str) -> (crate::testing::TempDir, Arc<UserData>) {
        let root = crate::testing::TempDir::new(&format!("dna-{tag}"));
        let profile = "0123456789abcdef0123456789abcdef";
        let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
        (root, Arc::new(data))
    }

    fn analysed(data: &UserData, name: &str, body: &str, kind: &str, genotypes: i64) -> FileRow {
        let source = data.dna_dir.join(name);
        fs::write(&source, body).unwrap();
        let row = add(data, &source, name).unwrap();
        let result = serde_json::json!({ "source": { "kind": kind, "genotypes": genotypes }, "mtdna": { "haplogroup": name } });
        save(&data.conn().unwrap(), &row.id, &result, 1.0).unwrap();
        row
    }

    mod integration {
        use super::*;

        #[test]
        fn files_are_unique_ranked_by_quality_and_deleted_with_their_results() {
            let (_root, data) = user("store");
            let chip = analysed(&data, "chip.txt", "rs1\t1\t100\tAA\n", "chip", 600_000);
            let _small = analysed(&data, "small.txt", "rs2\t1\t200\tCC\n", "chip", 100_000);
            let source = data.dna_dir.join("again.txt");
            fs::write(&source, "rs1\t1\t100\tAA\n").unwrap();
            assert!(add(&data, &source, "again.txt").is_err());
            assert_eq!(best(&data.conn().unwrap(), "mtdna").unwrap().unwrap().0.id, chip.id);
            let wgs = analysed(&data, "genome.vcf", "##fileformat=VCFv4.2\n", "wgs", 50_000);
            assert_eq!(best(&data.conn().unwrap(), "mtdna").unwrap().unwrap().0.id, wgs.id);
            reanalyze(&data.conn().unwrap(), &wgs.id).unwrap();
            assert!(reanalyze(&data.conn().unwrap(), &wgs.id).is_err());
            assert_eq!(best(&data.conn().unwrap(), "mtdna").unwrap().unwrap().0.id, wgs.id);
            delete(&data, &wgs.id).unwrap();
            assert!(!files_dir(&data).join(&wgs.id).exists());
            let left: i64 = data.conn().unwrap().query_row("SELECT COUNT(*) FROM dna_results WHERE file_id = ?1", [&wgs.id], |r| r.get(0)).unwrap();
            assert_eq!(left, 0);
            assert_eq!(best(&data.conn().unwrap(), "mtdna").unwrap().unwrap().0.id, chip.id);
        }
    }
}
