use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use collective_protocol::api::{paths, ChunkRef, Chunks, Commit, Committed, CopyState, CopyStatus, DeletionReason, PasswordChange};
use collective_protocol::{ErrorCode, SigningKey};
use futures_util::stream::{self, TryStreamExt};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::chunks::{self, Keys};
use super::client::{Client, Fail, Result, Signer};
use super::{Local, Manifest, ManifestEntry, Note, Piece};
use crate::error::AppError;
use crate::state::AppState;
use crate::user_data::UserData;
use crate::vault::Vault;

const MISSING_BATCH: usize = 1000;
const PARALLEL: usize = 4;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub profile_id: String,
    pub phase: &'static str,
    pub done: u64,
    pub total: u64,
}

#[derive(Serialize, Deserialize, Clone)]
struct Cached {
    size: u64,
    modified_ms: i64,
    pieces: Vec<Piece>,
}

struct Planned {
    name: String,
    dir: bool,
    source: Option<PathBuf>,
    pieces: Vec<Piece>,
}

struct Plan {
    entries: Vec<Planned>,
    bytes: u64,
}

fn modified_ms(meta: &fs::Metadata) -> i64 {
    meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn pieces_of(path: &Path, keys: &Keys, profile: &str) -> crate::error::AppResult<Vec<Piece>> {
    let mut pieces = Vec::new();
    chunks::split(BufReader::with_capacity(1 << 20, File::open(path)?), |data| {
        if super::cancelled(profile) {
            return Err(AppError::Cancelled(crate::t!("core.collective.cancelled")));
        }
        pieces.push(Piece { id: keys.id_of(data), size: data.len() as u64 });
        Ok(())
    })?;
    Ok(pieces)
}

fn walk(root: &Path) -> crate::error::AppResult<Vec<(String, PathBuf)>> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            let path = entry.path();
            let Ok(rel) = path.strip_prefix(root) else { continue };
            if crate::engram::skip(rel, &path) {
                continue;
            }
            let kind = entry.file_type()?;
            if kind.is_dir() {
                stack.push(path);
            } else if kind.is_file() {
                out.push((format!("files/{}", rel.to_string_lossy().replace('\\', "/")), path));
            }
        }
    }
    out.sort();
    Ok(out)
}

fn plan(state: &AppState, data: &UserData, keys: &Keys, cache: &mut HashMap<String, Cached>, report: &dyn Fn(&'static str, u64, u64)) -> crate::error::AppResult<Plan> {
    let profile = data.profile_id.as_str();
    let root = state.users_root.join(profile);
    let work = super::local_dir(state, profile).join("work");
    fs::create_dir_all(&work)?;
    let snapshot = work.join("profile.db");
    let _ = fs::remove_file(&snapshot);
    let made = {
        let conn = data.conn()?;
        conn.execute("VACUUM INTO ?1", rusqlite::params![snapshot.to_string_lossy()])?;
        crate::engram::made_entries(&conn)?
    };
    let mut sources: Vec<(String, Option<PathBuf>)> = vec![("profile.db".into(), Some(snapshot))];
    sources.extend(walk(&root)?.into_iter().map(|(name, path)| (name, Some(path))));
    sources.extend(made.into_iter().map(|m| (m.name, m.path)));
    let total = sources.len() as u64;
    let mut entries = Vec::with_capacity(sources.len());
    let mut bytes = 0u64;
    let mut fresh = HashMap::new();
    for (done, (name, source)) in sources.into_iter().enumerate() {
        report("scan", done as u64, total);
        let Some(path) = source else {
            entries.push(Planned { name: name.trim_end_matches('/').to_string(), dir: true, source: None, pieces: Vec::new() });
            continue;
        };
        let Ok(meta) = fs::metadata(&path) else { continue };
        let modified = modified_ms(&meta);
        let pieces = match cache.get(&name) {
            Some(hit) if hit.size == meta.len() && hit.modified_ms == modified && name != "profile.db" => hit.pieces.clone(),
            _ => pieces_of(&path, keys, profile)?,
        };
        bytes += meta.len();
        fresh.insert(name.clone(), Cached { size: meta.len(), modified_ms: modified, pieces: pieces.clone() });
        entries.push(Planned { name, dir: false, source: Some(path), pieces });
    }
    *cache = fresh;
    Ok(Plan { entries, bytes })
}

fn read_piece(path: &Path, offset: u64, size: u64) -> crate::error::AppResult<Vec<u8>> {
    let mut file = File::open(path)?;
    file.seek(SeekFrom::Start(offset))?;
    let mut out = vec![0u8; size as usize];
    file.read_exact(&mut out)?;
    Ok(out)
}

pub type Report = Arc<dyn Fn(&'static str, u64, u64) + Send + Sync>;

fn reporter<R: tauri::Runtime>(app: &AppHandle<R>, profile: &str) -> Report {
    let app = app.clone();
    let profile = profile.to_string();
    Arc::new(move |phase, done, total| crate::alerts::emit_shown(&app, &profile, super::SYNC_EVENT, Progress { profile_id: profile.clone(), phase, done, total }))
}

pub fn signing_key(state: &AppState, vault: &Vault) -> crate::error::AppResult<SigningKey> {
    let sealed = crate::profiles::identity(&*state.registry_conn()?, vault.profile_id())?.ok_or_else(|| AppError::Internal(crate::t!("core.collective.no_identity")))?;
    crate::identity::signing_key(vault, &sealed)
}

fn reset(state: &AppState, data: &UserData, note: Note) -> crate::error::AppResult<()> {
    let profile = &data.profile_id;
    let local = Local { note: Some(note), specters_off: true, ..Local::default() };
    super::save(state, profile, &local)?;
    let _ = fs::remove_file(super::local_dir(state, profile).join("cache.json"));
    super::online::stop(profile);
    super::presence::apply_off(state, data)?;
    Ok(())
}

const PENDING_PASSWORD: &str = "password.sealed";
const PENDING_SECRET: &str = "collective-pending-password";

pub fn password_change(vault: &Vault, password: &str) -> crate::error::AppResult<PasswordChange> {
    let salt = super::random::<16>();
    let proof = crate::vault::collective_proof(password, &salt)?;
    Ok(PasswordChange { proof_salt: hex::encode(salt), proof: hex::encode(*proof), wrapped_key: vault.reseal(password)?.to_wire() })
}

pub fn password_waiting(state: &AppState, profile: &str) -> bool {
    super::local_dir(state, profile).join(PENDING_PASSWORD).is_file()
}

fn hold_password(state: &AppState, vault: &Vault, change: &PasswordChange) -> crate::error::AppResult<()> {
    let plain = serde_json::to_vec(change).map_err(|e| AppError::Internal(e.to_string()))?;
    let (nonce, secret) = vault.encrypt(PENDING_SECRET, &plain)?;
    let dir = super::local_dir(state, vault.profile_id());
    fs::create_dir_all(&dir)?;
    fs::write(dir.join(PENDING_PASSWORD), [nonce, secret].concat())?;
    Ok(())
}

async fn send_held_password(client: &Client, signer: &Signer<'_>, state: &AppState, vault: &Vault) -> Result<()> {
    let path = super::local_dir(state, vault.profile_id()).join(PENDING_PASSWORD);
    let Ok(bytes) = fs::read(&path) else { return Ok(()) };
    if bytes.len() < 24 {
        let _ = fs::remove_file(&path);
        return Ok(());
    }
    let plain = vault.decrypt(PENDING_SECRET, &bytes[..24], &bytes[24..])?;
    let change: PasswordChange = serde_json::from_slice(&plain).map_err(|e| AppError::Internal(e.to_string()))?;
    client.signed::<_, serde_json::Value>(signer, Method::PUT, &paths::password(vault.profile_id()), Some(&change)).await?;
    let _ = fs::remove_file(&path);
    Ok(())
}

pub async fn push_password(state: &AppState, vault: &Vault, password: &str) -> crate::error::AppResult<()> {
    let profile = vault.profile_id();
    if !super::load(state, profile).started {
        return Ok(());
    }
    hold_password(state, vault, &password_change(vault, password)?)?;
    let key = signing_key(state, vault)?;
    let signer = Signer { id: profile, key: &key };
    let client = Client::new()?;
    let _ = send_held_password(&client, &signer, state, vault).await;
    Ok(())
}

fn index_disk(bytes: u64, ppm: i64) -> u64 {
    let ppm = if ppm > 0 { ppm } else { 1_000_000 };
    ((u128::from(bytes) * ppm as u128).div_ceil(1_000_000)) as u64
}

async fn upload_index(client: &Client, signer: &Signer<'_>, profile: &str, base: u64, docs: &[collective_protocol::discovery::Doc], report: &Report) -> Result<()> {
    use collective_protocol::discovery::{paths as dpaths, IndexDocs, IndexMissing, IndexPlan, MAX_DOC_BATCH_BYTES, MAX_PLAN_DOCS};
    let mut missing: std::collections::HashSet<String> = std::collections::HashSet::new();
    let ids: Vec<String> = docs.iter().map(|d| d.id.clone()).collect();
    let mut batches: Vec<&[String]> = ids.chunks(MAX_PLAN_DOCS).collect();
    if batches.is_empty() {
        batches.push(&[]);
    }
    for (n, batch) in batches.into_iter().enumerate() {
        let plan = IndexPlan { base_generation: base, reset: n == 0, docs: batch.to_vec() };
        let answer: IndexMissing = client.signed(signer, Method::POST, &dpaths::index_plan(profile), Some(&plan)).await?;
        missing.extend(answer.docs);
    }
    let wanted: Vec<&collective_protocol::discovery::Doc> = docs.iter().filter(|d| missing.contains(&d.id)).collect();
    let total = wanted.len() as u64;
    let limit = MAX_DOC_BATCH_BYTES * 3 / 4;
    let mut done = 0u64;
    let mut batch: Vec<collective_protocol::discovery::Doc> = Vec::new();
    let mut size = 0usize;
    report("index", 0, total);
    for doc in wanted {
        let bytes = serde_json::to_vec(doc).map(|b| b.len()).unwrap_or(0);
        if !batch.is_empty() && size + bytes > limit {
            done += batch.len() as u64;
            client.signed::<_, serde_json::Value>(signer, Method::POST, &dpaths::index_docs(profile), Some(&IndexDocs { docs: std::mem::take(&mut batch) })).await?;
            size = 0;
            report("index", done, total);
        }
        size += bytes;
        batch.push(doc.clone());
    }
    if !batch.is_empty() {
        done += batch.len() as u64;
        client.signed::<_, serde_json::Value>(signer, Method::POST, &dpaths::index_docs(profile), Some(&IndexDocs { docs: batch })).await?;
        report("index", done, total);
    }
    Ok(())
}

fn reservation_micro(bytes: u64, micro_per_gb: i64) -> i64 {
    const GB: i128 = 1 << 30;
    ((i128::from(bytes) * i128::from(micro_per_gb) + GB - 1) / GB) as i64
}

fn holdable(balance: &collective_protocol::api::Balance) -> i64 {
    balance.available_micro - balance.gift_micro.max(0)
}

fn reservation_fits(needed_micro: i64, holdable_micro: i64, held_micro: i64) -> bool {
    let can_hold = holdable_micro + held_micro;
    can_hold > 0 && can_hold >= needed_micro
}

pub struct Outcome {
    pub uploaded: u64,
}

pub async fn run(state: &AppState, data: Arc<UserData>, report: Report) -> Result<Outcome> {
    let profile = data.profile_id.clone();
    let mut local = super::load(state, &profile);
    let idle = Outcome { uploaded: 0 };
    if !local.started {
        return Ok(idle);
    }
    let key = signing_key(state, &data.vault)?;
    let signer = Signer { id: &profile, key: &key };
    let client = Client::new()?;
    send_held_password(&client, &signer, state, &data.vault).await?;
    super::presence::send_pending(&client, &signer, state, &data).await?;
    local = super::load(state, &profile);
    let remote: CopyState = match client.signed::<(), _>(&signer, Method::GET, &paths::state(&profile), None).await {
        Err(Fail::Api(body)) if body.code == ErrorCode::UnknownId => {
            reset(state, &data, Note::RemoteDeleted)?;
            return Ok(idle);
        }
        Err(Fail::Api(body)) if body.code == ErrorCode::CreditKeyRotated => {
            local.note = Some(Note::KeyRotated);
            super::save(state, &profile, &local)?;
            return Ok(idle);
        }
        other => other?,
    };
    match remote.status {
        CopyStatus::Active => {}
        CopyStatus::Removed => {
            reset(state, &data, Note::Removed)?;
            return Ok(idle);
        }
        CopyStatus::Expired => {
            reset(state, &data, if remote.deletion == Some(DeletionReason::KeyNotEntered) { Note::KeyNotEntered } else { Note::Expired })?;
            return Ok(idle);
        }
        _ if remote.deleted_by_ancestor => {
            reset(state, &data, Note::AncestorDeleted)?;
            return Ok(idle);
        }
        _ => {
            reset(state, &data, Note::RemoteDeleted)?;
            return Ok(idle);
        }
    }
    if local.admin_locks != remote.locks || local.suspension != remote.suspension {
        local.admin_locks = remote.locks.clone();
        local.suspension = remote.suspension.clone();
        super::save(state, &profile, &local)?;
    }
    if remote.balance.is_some_and(|b| b.available_micro <= 0) {
        local.note = Some(Note::BalanceOut);
        super::save(state, &profile, &local)?;
        return Ok(idle);
    }
    let cache_path = super::local_dir(state, &profile).join("cache.json");
    let planned = {
        let state = state.clone();
        let data = Arc::clone(&data);
        let report = Arc::clone(&report);
        let cache_path = cache_path.clone();
        tokio::task::spawn_blocking(move || -> crate::error::AppResult<(Plan, HashMap<String, Cached>)> {
            let keys = Keys::of(&data.vault);
            let mut cache: HashMap<String, Cached> = fs::read(&cache_path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
            let plan = plan(&state, &data, &keys, &mut cache, &|phase, done, total| report(phase, done, total))?;
            Ok((plan, cache))
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??
    };
    let (plan, cache) = planned;
    let index = match super::discovery::build(state, &data).await {
        Ok(built) => built,
        Err(error) => {
            crate::logs::line("discovery_index_failed", &[("kind", crate::noted::Kind::kind(&error).into())]);
            None
        }
    };
    let index_bytes: u64 = index.as_ref().map(|b| b.docs.iter().map(|d| serde_json::to_vec(d).map(|v| v.len() as u64).unwrap_or(0)).sum()).unwrap_or(0);
    let mut sources: HashMap<String, (PathBuf, u64, u64)> = HashMap::new();
    for entry in &plan.entries {
        let mut offset = 0u64;
        for piece in &entry.pieces {
            if let Some(path) = &entry.source {
                sources.entry(piece.id.clone()).or_insert_with(|| (path.clone(), offset, piece.size));
            }
            offset += piece.size;
        }
    }
    let profile_row = crate::profiles::get(&*state.registry_conn()?, &profile)?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.not_found")))?;
    let ancestors = crate::profiles::ancestors(&*state.registry_conn()?, &profile)?;
    let db_version: i64 = data.conn()?.pragma_query_value(None, "user_version", |r| r.get(0))?;
    let manifest = Manifest {
        format: super::MANIFEST_FORMAT,
        app_version: crate::VERSION.into(),
        db_version,
        synced_at: crate::commands::now_ms(),
        profile_id: profile.clone(),
        name: profile_row.display_name,
        birth_date: profile_row.birth_date,
        created_at: profile_row.created_at,
        language: profile_row.language,
        gender: profile_row.gender.code().into(),
        ancestors,
        bytes: plan.bytes,
        entries: plan.entries.iter().map(|e| ManifestEntry { name: e.name.clone(), dir: e.dir, pieces: e.pieces.clone() }).collect(),
    };
    let keys = Arc::new(Keys::of(&data.vault));
    let manifest_id = hex::encode(super::random::<32>());
    let sealed_manifest = keys.seal(&manifest_id, &serde_json::to_vec(&manifest).map_err(|e| AppError::Internal(e.to_string()))?)?;
    let manifest_size = sealed_manifest.len() as u64;
    let mut unique: HashMap<String, u64> = HashMap::new();
    for entry in &plan.entries {
        for piece in &entry.pieces {
            unique.insert(piece.id.clone(), chunks::sealed_size(piece.size));
        }
    }
    let after = manifest_size + unique.values().sum::<u64>();
    if let Some(balance) = remote.balance {
        let prices: collective_protocol::api::Prices = super::setup::prices_with(&client).await?;
        let needed = reservation_micro(after, prices.reservation_micro_per_gb) + reservation_micro(index_disk(index_bytes, prices.index_disk_ppm), prices.index_reservation_micro_per_gb);
        if !reservation_fits(needed, holdable(&balance), remote.reservation_micro) {
            local.note = Some(if balance.available_micro > 0 { Note::ReservationShort } else { Note::BalanceOut });
            super::save(state, &profile, &local)?;
            return Ok(idle);
        }
    }
    local.interrupted = true;
    super::save(state, &profile, &local)?;
    let ids: Vec<String> = sources.keys().cloned().collect();
    let mut missing = Vec::new();
    for batch in ids.chunks(MISSING_BATCH) {
        let answer: Chunks = client.signed(&signer, Method::POST, &paths::missing(&profile), Some(&Chunks { chunks: batch.to_vec() })).await?;
        missing.extend(answer.chunks);
    }
    missing.retain(|id| sources.contains_key(id));
    let total = missing.len() as u64;
    let done = std::sync::atomic::AtomicU64::new(0);
    report("upload", 0, total);
    stream::iter(missing.into_iter().map(Ok::<_, Fail>))
        .try_for_each_concurrent(PARALLEL, |id| {
            let (path, offset, size) = sources[&id].clone();
            let keys = Arc::clone(&keys);
            let client = client.clone();
            let profile = profile.clone();
            let key = &key;
            let done = &done;
            let report = Arc::clone(&report);
            async move {
                let signer = Signer { id: &profile, key };
                if super::cancelled(&profile) {
                    return Err(Fail::App(AppError::Cancelled(crate::t!("core.collective.cancelled"))));
                }
                let piece_id = id.clone();
                let sealed = tokio::task::spawn_blocking(move || -> crate::error::AppResult<Vec<u8>> {
                    let plain = read_piece(&path, offset, size)?;
                    if keys.id_of(&plain) != piece_id {
                        return Err(AppError::Validation(crate::t!("core.collective.changed_while_reading")));
                    }
                    keys.seal(&piece_id, &plain)
                })
                .await
                .map_err(|e| AppError::Internal(e.to_string()))??;
                client.signed_raw(&signer, Method::PUT, &paths::chunk(&profile, &id), sealed, false).await?;
                let now = done.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
                report("upload", now, total);
                Ok(())
            }
        })
        .await?;
    if let Some(built) = &index {
        upload_index(&client, &signer, &profile, remote.generation, &built.docs, &report).await?;
    }
    client.signed_raw(&signer, Method::PUT, &paths::chunk(&profile, &manifest_id), sealed_manifest, false).await?;
    let commit = Commit { base_generation: remote.generation, manifest: ChunkRef { id: manifest_id, size: manifest_size }, chunks: unique.into_iter().map(|(id, size)| ChunkRef { id, size }).collect(), index: index.is_some(), cards: index.map(|b| b.cards) };
    report("commit", total, total);
    let committed: Committed = match client.signed(&signer, Method::POST, &paths::commit(&profile), Some(&commit)).await {
        Err(Fail::Api(body)) if body.code == ErrorCode::InsufficientBalance => {
            local.interrupted = false;
            local.note = Some(if remote.balance.is_some_and(|b| b.available_micro > 0) { Note::ReservationShort } else { Note::BalanceOut });
            super::save(state, &profile, &local)?;
            return Ok(Outcome { uploaded: total });
        }
        other => other?,
    };
    super::write_json(&cache_path, &cache)?;
    local = super::load(state, &profile);
    local.last_sync_at = Some(crate::commands::now_ms());
    local.generation = committed.generation;
    local.bytes = committed.bytes;
    local.note = None;
    local.last_error = None;
    local.interrupted = false;
    super::save(state, &profile, &local)?;
    let _ = fs::remove_file(super::local_dir(state, &profile).join("work").join("profile.db"));
    Ok(Outcome { uploaded: total })
}

pub async fn run_logged<R: tauri::Runtime>(app: &AppHandle<R>, profile: &str) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let state = state.inner().clone();
    let Some(runtime) = state.runtime(profile) else { return };
    let data = Arc::clone(&runtime.data);
    drop(runtime);
    let report = reporter(app, profile);
    match run(&state, Arc::clone(&data), Arc::clone(&report)).await {
        Ok(outcome) => report("done", outcome.uploaded, outcome.uploaded),
        Err(fail) => {
            if !matches!(fail, Fail::App(AppError::Cancelled(_))) {
                let mut local = super::load(&state, profile);
                local.last_error = Some(AppError::from(fail).to_string());
                let _ = super::save(&state, profile, &local);
            }
            report("done", 0, 0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_is_uploaded_unless_the_reservation_for_the_new_size_can_be_held() {
        let per_gb = 3_000_000;
        assert_eq!(reservation_micro(1 << 30, per_gb), per_gb);
        assert_eq!(reservation_micro(1, per_gb), 1, "any byte reserves at least one micro-credit, as on the server");
        assert!(reservation_fits(reservation_micro(2 << 30, per_gb), 4_000_000, 2_000_000), "what the copy already holds counts toward the new size");
        assert!(!reservation_fits(reservation_micro(2 << 30, per_gb), 3_000_000, 2_000_000));
        assert!(!reservation_fits(0, 0, 0), "an empty balance never syncs");
        let gifted: collective_protocol::api::Balance = serde_json::from_value(serde_json::json!({ "balance_micro": 9_000_000, "reserved_micro": 0, "available_micro": 9_000_000, "copies": 1, "bytes": 0, "index_bytes": 0, "purchased_micro": 4_000_000, "gift_micro": 5_000_000 })).unwrap();
        assert_eq!(holdable(&gifted), 4_000_000, "a reservation never holds gift credit");
        assert!(reservation_fits(reservation_micro(2 << 30, per_gb), gifted.available_micro, 0) && !reservation_fits(reservation_micro(2 << 30, per_gb), holdable(&gifted), 0), "the gift would have covered it, but a hold can't use it");
        assert_eq!(index_disk(1_000_000, 1_500_000), 1_500_000, "the index reserves for its share of the disk, not just its record bytes");
        assert_eq!(index_disk(10, 0), 10);
    }

    mod integration {
        use super::*;
        use crate::collective::testkit::{self, Sim};
        use std::sync::Mutex;

        fn quiet() -> Report {
            Arc::new(|_, _, _| {})
        }

        async fn registered(sim: &Sim, p: &testkit::Profile) {
            testkit::started(p);
            crate::collective::setup::register(&p.state, &p.data.vault, testkit::PASSWORD).await.unwrap();
            assert!(sim.copy(&p.id).register.public_key.len() == 64);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_profile_goes_up_once_comes_back_whole_and_a_stranger_cannot_open_it() {
            let sim = Sim::start().await;
            let p = testkit::profile("sync-roundtrip");
            fs::write(p.data.voice_dir.join("reference.wav"), vec![7u8; 300_000]).unwrap();
            p.data.vault.put(&p.data.conn().unwrap(), "openrouter", "sk-gizli").unwrap();
            crate::specters::set_pricing_guide(&p.data.conn().unwrap(), "expert", Some("Sayfa başına 3 kredi; kod işi yok.")).unwrap();
            assert_eq!(run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap().uploaded, 0, "a profile without Cloud Sync uploads nothing");
            registered(&sim, &p).await;

            let phases = Arc::new(Mutex::new(Vec::<&'static str>::new()));
            let seen = Arc::clone(&phases);
            let first = run(&p.state, Arc::clone(&p.data), Arc::new(move |phase, _, _| seen.lock().unwrap().push(phase))).await.unwrap();
            assert!(first.uploaded >= 2, "the database and the voice sample go up ({})", first.uploaded);
            for phase in ["scan", "upload", "commit"] {
                assert!(phases.lock().unwrap().contains(&phase), "{phase} is reported");
            }
            let local = crate::collective::load(&p.state, &p.id);
            assert_eq!((local.started, local.generation, local.note, local.interrupted), (true, 1, None, false));
            assert!(local.bytes > 300_000 && local.last_sync_at.is_some());
            assert!(!local.specters_pending && !local.profile_pending && local.profile_sent, "the Specters and the card went with the first sync");
            assert!(!sim.fake.seen("PUT", "/v1/copies/{id}/profile").is_empty());

            let again = run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap();
            assert!(again.uploaded <= 1, "only the database snapshot can change ({})", again.uploaded);
            assert_eq!(crate::collective::load(&p.state, &p.id).generation, 2);

            let card = crate::collective::open::open(&p.id.to_uppercase(), testkit::PASSWORD, false).await.unwrap();
            assert_eq!((card.name.as_deref(), card.deleted), (Some("Deniz Aksu"), false));
            assert!(crate::collective::open::open(&p.id, "yanlış-şifre-9", false).await.is_err());
            assert!(crate::collective::open::open("not-an-id", testkit::PASSWORD, false).await.is_err());
            sim.with(|s| s.expire_next_chunk_read = true);
            let done = Arc::new(Mutex::new((0u64, 0u64)));
            let shown = Arc::clone(&done);
            let copy = crate::collective::open::download(&p.state, &p.id, move |d, t| *shown.lock().unwrap() = (d, t)).await.unwrap();
            let (d, t) = *done.lock().unwrap();
            assert!(d == t && t > 300_000, "the progress ends at the whole size ({d}/{t})");
            assert_ne!(copy.id, p.id, "a download is a new birth");
            assert_eq!(crate::profiles::ancestors(&p.state.registry_conn().unwrap(), &copy.id).unwrap(), vec![p.id.clone()]);
            assert!(!crate::collective::load(&p.state, &copy.id).started);
            p.state.sign_in(&copy.id, testkit::PASSWORD, 9).unwrap();
            let born = p.state.active_data().unwrap();
            assert_eq!(fs::read(born.voice_dir.join("reference.wav")).unwrap(), vec![7u8; 300_000]);
            assert_eq!(born.vault.get(&born.conn().unwrap(), "openrouter").unwrap().unwrap().as_str(), "sk-gizli");
            assert_eq!(crate::specters::load(&born.conn().unwrap()).unwrap().get("expert").unwrap().pricing_guide.as_deref(), Some("Sayfa başına 3 kredi; kod işi yok."), "the pricing guide comes back with Cloud Sync");
            assert!(!p.state.users_root.join(format!(".collective-download-{}", p.id)).exists(), "the download leaves no work folder behind");

            crate::collective::open::open(&p.id, testkit::PASSWORD, false).await.unwrap();
            assert_eq!(crate::collective::open::descendants(&p.id).await.unwrap(), 0);
            assert_eq!(crate::collective::open::delete(&p.state, &p.id).await.unwrap(), 1);
            assert!(crate::collective::open::descendants(&p.id).await.is_err(), "deleting closes the open session");
            let after = crate::collective::load(&p.state, &p.id);
            assert!(after.specters_off && !after.started, "the local profile stops syncing after its copy is deleted");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_server_that_asks_for_pieces_it_was_never_offered_does_not_crash_the_sync() {
            let sim = Sim::start().await;
            let p = testkit::profile("sync-unknown");
            registered(&sim, &p).await;
            sim.with(|s| s.unknown_missing = vec!["f".repeat(64)]);
            let done = run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap();
            assert!(done.uploaded >= 1);
            assert_eq!(crate::collective::load(&p.state, &p.id).generation, 1);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_remote_state_decides_whether_a_sync_runs_and_what_the_profile_is_told() {
            let sim = Sim::start().await;
            let p = testkit::profile("sync-states");
            registered(&sim, &p).await;
            let note = |p: &testkit::Profile| crate::collective::load(&p.state, &p.id).note;

            sim.edit(&p.id, |c| c.balance = Some(testkit::balance(0)));
            assert_eq!(run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap().uploaded, 0);
            assert_eq!(note(&p), Some(Note::BalanceOut));

            sim.edit(&p.id, |c| c.balance = Some(testkit::balance(1)));
            assert_eq!(run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap().uploaded, 0);
            assert_eq!(note(&p), Some(Note::ReservationShort), "a balance too small to reserve for the new size stops before uploading");
            assert!(sim.fake.seen("PUT", "/v1/copies/{id}/chunks/{chunk}").is_empty());

            sim.edit(&p.id, |c| c.balance = Some(testkit::balance(50_000_000)));
            sim.with(|s| s.refuse_commit = Some(collective_protocol::ErrorCode::InsufficientBalance));
            assert!(run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap().uploaded >= 1);
            let local = crate::collective::load(&p.state, &p.id);
            assert_eq!((local.note, local.interrupted, local.generation), (Some(Note::ReservationShort), false, 0), "a commit refused for balance keeps the old generation");
            sim.with(|s| s.refuse_commit = None);
            run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap();
            assert_eq!(note(&p), None, "a good sync clears the note");

            sim.fake.fail("GET", "/v1/copies/{id}/state", 402, collective_protocol::ErrorCode::CreditKeyRotated);
            run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap();
            assert_eq!(note(&p), Some(Note::KeyRotated));

            for (status, deletion, expected) in [(CopyStatus::Removed, None, Note::Removed), (CopyStatus::Expired, Some(DeletionReason::KeyNotEntered), Note::KeyNotEntered), (CopyStatus::Expired, None, Note::Expired), (CopyStatus::Deleted, None, Note::RemoteDeleted)] {
                let mut local = crate::collective::load(&p.state, &p.id);
                local.started = true;
                crate::collective::save(&p.state, &p.id, &local).unwrap();
                let view = CopyState { status, generation: 1, bytes: 0, last_sync_at: None, balance: None, reservation_micro: 0, deleted_by_ancestor: false, deletion, locks: Vec::new(), suspension: None };
                sim.fake.json("GET", "/v1/copies/{id}/state", serde_json::to_value(view).unwrap());
                run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap();
                let local = crate::collective::load(&p.state, &p.id);
                assert_eq!((local.note, local.started), (Some(expected), false), "{status:?}");
            }
            let mut local = crate::collective::load(&p.state, &p.id);
            local.started = true;
            crate::collective::save(&p.state, &p.id, &local).unwrap();
            sim.fake.fail("GET", "/v1/copies/{id}/state", 404, collective_protocol::ErrorCode::UnknownId);
            run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap();
            assert_eq!(note(&p), Some(Note::RemoteDeleted));
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_new_password_waits_on_disk_until_collective_takes_it() {
            let sim = Sim::start().await;
            let p = testkit::profile("sync-password");
            push_password(&p.state, &p.data.vault, "yeni-şifre-456").await.unwrap();
            assert!(!password_waiting(&p.state, &p.id), "a profile without Cloud Sync has nothing to send");
            registered(&sim, &p).await;
            sim.fake.fail("PUT", "/v1/copies/{id}/password", 503, collective_protocol::ErrorCode::Unreachable);
            push_password(&p.state, &p.data.vault, "yeni-şifre-456").await.unwrap();
            assert!(password_waiting(&p.state, &p.id), "a refused change is held for the next sync");
            assert!(run(&p.state, Arc::clone(&p.data), quiet()).await.is_err(), "the sync does not go on with the old password on Collective");
            sim.fake.json("PUT", "/v1/copies/{id}/password", serde_json::Value::Null);
            run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap();
            assert!(!password_waiting(&p.state, &p.id));
            let sent = sim.fake.seen("PUT", "/v1/copies/{id}/password");
            let change: PasswordChange = serde_json::from_slice(&sent.last().unwrap().body).unwrap();
            assert_eq!(change.proof.len(), 64);
            fs::write(crate::collective::local_dir(&p.state, &p.id).join(PENDING_PASSWORD), b"short").unwrap();
            run(&p.state, Arc::clone(&p.data), quiet()).await.unwrap();
            assert!(!password_waiting(&p.state, &p.id), "a damaged held change is dropped");
        }
    }
}
