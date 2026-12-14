use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::Path;
use std::sync::Mutex;

use collective_protocol::api::{paths, CopyState, CopyStatus, Count, Open, Opened, ProofSalt};
use collective_protocol::is_id;
use reqwest::Method;
use serde::Serialize;
use zeroize::Zeroizing;

use super::chunks::Keys;
use super::client::Client;
use super::Manifest;
use crate::engram::{Birth, Placement};
use crate::error::{AppError, AppResult};
use crate::profiles::Profile;
use crate::state::AppState;
use crate::vault::Vault;

const HEADROOM: u64 = 256 << 20;

struct Session {
    token: String,
    password: Zeroizing<String>,
    vault: Option<Vault>,
    manifest: Option<Manifest>,
}

static SESSIONS: Mutex<Option<HashMap<String, Session>>> = Mutex::new(None);

fn with_session<T>(id: &str, f: impl FnOnce(&mut Session) -> AppResult<T>) -> AppResult<T> {
    let mut slot = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
    let session = slot.get_or_insert_with(HashMap::new).get_mut(id).ok_or_else(|| AppError::Validation(crate::t!("core.collective.open_again")))?;
    f(session)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    pub id: String,
    pub deleted: bool,
    pub name: Option<String>,
    pub last_sync_at: Option<i64>,
    pub bytes: u64,
    pub balance: Option<super::BalanceView>,
}

pub async fn open(id: &str, password: &str, recovered: bool) -> AppResult<Card> {
    let id = id.trim().to_lowercase();
    if !is_id(&id) {
        return Err(AppError::Validation(crate::t!("core.collective.invalid_id")));
    }
    let client = Client::new()?;
    let salt: ProofSalt = client.json::<(), _>(Method::GET, &paths::salt(&id), &[], None).await?;
    let salt = hex::decode(&salt.salt).map_err(|_| AppError::Validation(crate::t!("core.collective.errors.unexpected")))?;
    let proof = crate::vault::collective_proof(password, &salt)?;
    let recovery = if recovered { super::recovery::recovery_token() } else { None };
    let headers: Vec<(&str, &str)> = recovery.as_deref().map(|t| vec![(collective_protocol::api::RECOVERY_HEADER, t)]).unwrap_or_default();
    let opened: Opened = client.json(Method::POST, &paths::open(&id), &headers, Some(&Open { proof: hex::encode(*proof) })).await?;
    let mut card = Card { id: id.clone(), deleted: opened.status != CopyStatus::Active, name: None, last_sync_at: opened.last_sync_at, bytes: opened.bytes, balance: opened.balance.map(Into::into) };
    let mut vault = None;
    let mut manifest = None;
    if opened.status == CopyStatus::Active {
        let sealed = crate::vault::Sealed::from_wire(&opened.wrapped_key).ok_or_else(|| AppError::Validation(crate::t!("core.collective.corrupt")))?;
        let source = crate::vault::open(&id, password, &opened.wrapped_key.kdf, &sealed)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.errors.wrong_password")))?;
        if let Some(reference) = &opened.manifest {
            let bytes = client.with_token(Method::GET, &paths::chunk(&id, &reference.id), &opened.token).await?;
            let plain = Keys::of(&source).open(&reference.id, &bytes)?;
            let parsed: Manifest = serde_json::from_slice(&plain).map_err(|_| AppError::Validation(crate::t!("core.collective.corrupt")))?;
            if parsed.format > super::MANIFEST_FORMAT || parsed.db_version > crate::db::latest_version() {
                return Err(AppError::Validation(crate::t!("core.engram.too_new")));
            }
            card.name = Some(parsed.name.clone());
            manifest = Some(parsed);
        }
        vault = Some(source);
    }
    SESSIONS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).insert(id, Session { token: opened.token, password: Zeroizing::new(password.to_string()), vault, manifest });
    Ok(card)
}

pub fn close(id: &str) {
    if let Some(map) = SESSIONS.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        map.remove(id);
    }
}

pub async fn descendants(id: &str) -> AppResult<u64> {
    let token = with_session(id, |s| Ok(s.token.clone()))?;
    let bytes = Client::new()?.with_token(Method::GET, &paths::descendants(id), &token).await?;
    let count: Count = serde_json::from_slice(&bytes).map_err(|_| AppError::Validation(crate::t!("core.collective.errors.unexpected")))?;
    Ok(count.copies)
}

pub async fn top_up(id: &str, credits: i64) -> AppResult<super::BalanceView> {
    let token = with_session(id, |s| Ok(s.token.clone()))?;
    let balance: collective_protocol::api::Balance = Client::new()?.with_token_json(Method::POST, &paths::top_up(id), &token, &collective_protocol::api::CopyTopUp { credits }).await?;
    Ok(balance.into())
}

pub async fn purchase(id: &str, package: &str, waive_withdrawal: bool) -> AppResult<collective_protocol::api::Purchase> {
    let token = with_session(id, |s| Ok(s.token.clone()))?;
    let body = collective_protocol::api::PurchaseStart { package: package.into(), waive_withdrawal };
    Ok(Client::new()?.with_token_json(Method::POST, &paths::copy_purchases(id), &token, &body).await?)
}

pub async fn delete(state: &AppState, id: &str) -> AppResult<u64> {
    let token = with_session(id, |s| Ok(s.token.clone()))?;
    let bytes = Client::new()?.with_token(Method::DELETE, &paths::copy(id), &token).await?;
    let count: Count = serde_json::from_slice(&bytes).map_err(|_| AppError::Validation(crate::t!("core.collective.errors.unexpected")))?;
    close(id);
    if state.users_root.join(id).is_dir() {
        super::save(state, id, &super::Local::default())?;
        let _ = fs::remove_file(super::local_dir(state, id).join("cache.json"));
    }
    Ok(count.copies)
}

struct Fetcher<'a> {
    client: &'a Client,
    runtime: &'a tokio::runtime::Handle,
    id: &'a str,
    token: &'a str,
    keys: &'a Keys,
}

fn write_entry(from: &Fetcher<'_>, pieces: &[super::Piece], target: &Path, report: &mut dyn FnMut(u64)) -> AppResult<()> {
    let Fetcher { client, runtime, id, token, keys } = from;
    let total: u64 = pieces.iter().map(|p| p.size).sum();
    if fs::metadata(target).is_ok_and(|m| m.len() == total) {
        report(total);
        return Ok(());
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }
    let partial = target.with_extension("collective-partial");
    let mut out = BufWriter::with_capacity(1 << 20, File::create(&partial)?);
    for piece in pieces {
        let sealed = runtime.block_on(client.with_token(Method::GET, &paths::chunk(id, &piece.id), token))?;
        let plain = keys.open(&piece.id, &sealed)?;
        if plain.len() as u64 != piece.size || keys.id_of(&plain) != piece.id {
            return Err(AppError::Validation(crate::t!("core.collective.corrupt")));
        }
        out.write_all(&plain)?;
        report(piece.size);
    }
    out.flush()?;
    drop(out);
    fs::rename(&partial, target)?;
    Ok(())
}

pub async fn download(state: &AppState, id: &str, report: impl Fn(u64, u64) + Send + Sync + 'static) -> AppResult<Profile> {
    let (token, password, vault, manifest) = with_session(id, |s| Ok((s.token.clone(), s.password.clone(), s.vault.clone(), s.manifest.clone())))?;
    let (Some(vault), Some(manifest)) = (vault, manifest) else { return Err(AppError::Validation(crate::t!("core.collective.errors.copy_deleted"))) };
    if let Some(free) = crate::fetch::free_space(&state.users_root) {
        if free < manifest.bytes.saturating_add(HEADROOM) {
            return Err(AppError::Validation(crate::t!("core.engram.import_no_space")));
        }
    }
    let client = Client::new()?;
    let _: CopyState = serde_json::from_slice(&client.with_token(Method::POST, &paths::download(id), &token).await?).map_err(|_| AppError::Validation(crate::t!("core.collective.errors.unexpected")))?;
    let state = state.clone();
    let source = id.to_string();
    let id = id.to_string();
    let runtime = tokio::runtime::Handle::current();
    let profile = tokio::task::spawn_blocking(move || -> AppResult<Profile> {
        let work = state.users_root.join(format!(".collective-download-{id}"));
        let root = work.join("root");
        let made_root = work.join("made");
        fs::create_dir_all(&root)?;
        let keys = Keys::of(&vault);
        let fetcher = Fetcher { client: &client, runtime: &runtime, id: &id, token: &token, keys: &keys };
        let total: u64 = manifest.entries.iter().flat_map(|e| e.pieces.iter()).map(|p| p.size).sum();
        if total > manifest.bytes.saturating_add(HEADROOM) {
            return Err(AppError::Validation(crate::t!("core.collective.corrupt")));
        }
        let mut done = 0u64;
        let mut tick = |n: u64| {
            done += n;
            report(done, total);
        };
        for entry in &manifest.entries {
            match crate::engram::place(Path::new(&entry.name), entry.dir, &root, &made_root)? {
                Placement::Dir | Placement::Skip => continue,
                Placement::File { path, .. } => write_entry(&fetcher, &entry.pieces, &path, &mut tick)?,
            }
        }
        let birth = Birth { source_id: &id, ancestors: &manifest.ancestors, name: &manifest.name, birth_date: manifest.birth_date.as_deref(), created_at: manifest.created_at, language: Some(&manifest.language), gender: Some(&manifest.gender) };
        let profile = crate::engram::adopt(&state, &birth, &root, &made_root, &vault, &password)?;
        let _ = fs::remove_dir_all(&work);
        Ok(profile)
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))??;
    close(&source);
    Ok(profile)
}
