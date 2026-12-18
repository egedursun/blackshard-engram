use std::collections::HashMap;
use std::sync::Mutex;

use collective_protocol::api::{self, paths, Balance, CopyState, CreditKeyStart, CreditKeyVerify, LedgerPage, Prices, Register, TopUp, CREDIT_KEY_HEADER};
use reqwest::Method;

use collective_protocol::ErrorCode;

use super::client::{Client, Fail, Signer};
use super::{keys, sync, Local};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::vault::Vault;

static PENDING: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);
static WAITING: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

#[derive(serde::Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct KeyOutcome {
    pub key: String,
    pub waiting: bool,
}

fn waiting() -> std::sync::MutexGuard<'static, Option<HashMap<String, String>>> {
    WAITING.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn waiting_key(profile: &str) -> Option<String> {
    waiting().as_ref().and_then(|m| m.get(profile).cloned())
}

fn pending() -> std::sync::MutexGuard<'static, Option<HashMap<String, String>>> {
    PENDING.lock().unwrap_or_else(|e| e.into_inner())
}

pub async fn new_credit_key(profile: &str, email: &str) -> AppResult<()> {
    let key = api::credit_key_from_bytes(super::random::<15>());
    let body = CreditKeyStart { credit_key: key.clone(), email: email.trim().to_string(), language: Some(crate::i18n::interface().code().into()) };
    Client::new()?.json::<_, serde_json::Value>(Method::POST, paths::CREDIT_KEYS, &[], Some(&body)).await?;
    pending().get_or_insert_with(HashMap::new).insert(profile.to_string(), key);
    Ok(())
}

pub async fn verify_credit_key(state: &AppState, vault: &Vault, code: &str) -> AppResult<KeyOutcome> {
    let key = pending().get_or_insert_with(HashMap::new).get(vault.profile_id()).cloned().ok_or_else(|| AppError::Validation(crate::t!("core.collective.start_again")))?;
    let body = CreditKeyVerify { credit_key: key.clone(), code: code.trim().to_string() };
    Client::new()?.json::<_, serde_json::Value>(Method::POST, paths::CREDIT_KEYS_VERIFY, &[], Some(&body)).await?;
    pending().get_or_insert_with(HashMap::new).remove(vault.profile_id());
    adopt_key(state, vault, key).await
}

pub async fn use_credit_key(state: &AppState, vault: &Vault, raw: &str) -> AppResult<KeyOutcome> {
    let key = api::normalize_credit_key(raw).ok_or_else(|| AppError::Validation(crate::t!("core.collective.invalid_credit_key")))?;
    let _: Balance = Client::new()?.json::<(), _>(Method::GET, paths::BALANCE, &[(CREDIT_KEY_HEADER, &key)], None).await?;
    adopt_key(state, vault, key).await
}

pub async fn finish_waiting_key(state: &AppState, vault: &Vault) -> AppResult<KeyOutcome> {
    let key = waiting_key(vault.profile_id()).ok_or_else(|| AppError::Validation(crate::t!("core.collective.no_credit_key")))?;
    adopt_key(state, vault, key).await
}

pub fn drop_waiting_key(profile: &str) {
    if let Some(map) = waiting().as_mut() {
        map.remove(profile);
    }
}

async fn adopt_key(state: &AppState, vault: &Vault, key: String) -> AppResult<KeyOutcome> {
    let profile = vault.profile_id().to_string();
    let moves = super::load(state, &profile).started && keys::load(state, vault)?.as_deref() != Some(key.as_str());
    if moves {
        let signing = sync::signing_key(state, vault)?;
        let body = api::CreditKeyChange { credit_key: key.clone() };
        let moved: super::client::Result<CopyState> = match Client::new() {
            Ok(client) => client.signed(&Signer { id: &profile, key: &signing }, Method::PUT, &paths::credit_key(&profile), Some(&body)).await,
            Err(fail) => Err(fail),
        };
        match moved {
            Ok(_) => {}
            Err(Fail::Api(body)) if body.code == ErrorCode::InsufficientBalance => {
                waiting().get_or_insert_with(HashMap::new).insert(profile, key.clone());
                return Ok(KeyOutcome { key, waiting: true });
            }
            Err(fail) => return Err(fail.into()),
        }
    }
    keys::store(state, vault, &key)?;
    drop_waiting_key(&profile);
    let mut local = super::load(state, &profile);
    if local.note == Some(super::Note::KeyRotated) {
        local.note = None;
        super::save(state, &profile, &local)?;
    }
    Ok(KeyOutcome { key, waiting: false })
}

fn key_for(state: &AppState, vault: &Vault, explicit: Option<&str>) -> AppResult<String> {
    match explicit {
        Some(key) if waiting_key(vault.profile_id()).as_deref() == Some(key) => Ok(key.to_string()),
        Some(_) => Err(AppError::Validation(crate::t!("core.collective.no_credit_key"))),
        None => keys::load(state, vault)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.no_credit_key"))),
    }
}

pub async fn balance(state: &AppState, vault: &Vault, offset: u64) -> AppResult<Option<(Balance, LedgerPage)>> {
    let Some(key) = keys::load(state, vault)? else { return Ok(None) };
    let client = Client::new()?;
    let balance: Balance = match client.json::<(), _>(Method::GET, paths::BALANCE, &[(CREDIT_KEY_HEADER, &key)], None).await {
        Err(Fail::Api(body)) if body.code == ErrorCode::CreditKeyRotated => {
            let mut local = super::load(state, vault.profile_id());
            local.note = Some(super::Note::KeyRotated);
            super::save(state, vault.profile_id(), &local)?;
            return Ok(None);
        }
        other => other?,
    };
    let ledger: LedgerPage = client.json::<(), _>(Method::GET, &format!("{}?offset={offset}", paths::LEDGER), &[(CREDIT_KEY_HEADER, &key)], None).await?;
    Ok(Some((balance, ledger)))
}

pub async fn packages() -> AppResult<api::Packages> {
    Ok(Client::new()?.json::<(), _>(Method::GET, paths::PACKAGES, &[], None).await?)
}

pub async fn purchase(state: &AppState, vault: &Vault, package: &str, waive_withdrawal: bool, explicit: Option<&str>) -> AppResult<api::Purchase> {
    let key = key_for(state, vault, explicit)?;
    let body = api::PurchaseStart { package: package.into(), waive_withdrawal };
    Ok(Client::new()?.json(Method::POST, paths::PURCHASES, &[(CREDIT_KEY_HEADER, &key)], Some(&body)).await?)
}

pub async fn purchase_status(id: &str) -> AppResult<api::Purchase> {
    if !id.chars().all(|c| c.is_ascii_hexdigit()) || id.len() != 32 {
        return Err(AppError::Validation(crate::t!("core.collective.errors.unexpected")));
    }
    Ok(Client::new()?.json::<(), _>(Method::GET, &paths::purchase(id), &[], None).await?)
}

pub async fn simulate_payment(id: &str, approve: bool, authenticated: bool) -> AppResult<api::Purchase> {
    purchase_status(id).await?;
    Ok(Client::new()?.json(Method::POST, &paths::simulate_payment(id), &[], Some(&api::SimulateCheckout { approve, authenticated })).await?)
}

#[derive(serde::Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Notices {
    pub maintenance: Option<collective_protocol::Maintenance>,
    pub announcements: Vec<api::Announcement>,
    pub support_address: Option<String>,
}

pub async fn notices() -> AppResult<Notices> {
    let client = Client::new()?;
    let info: collective_protocol::ServerInfo = client.json::<(), _>(Method::GET, collective_protocol::VERSION_PATH, &[], None).await?;
    let announcements = match info.maintenance {
        Some(_) => Vec::new(),
        None => match client.json::<(), api::Announcements>(Method::GET, paths::ANNOUNCEMENTS, &[], None).await {
            Ok(list) => list.announcements,
            Err(Fail::Api(_)) => Vec::new(),
            Err(other) => return Err(other.into()),
        },
    };
    let support_address = info.support_address.map(|a| a.trim().to_string()).filter(|a| !a.is_empty() && a.contains('@'));
    Ok(Notices { maintenance: info.maintenance, announcements, support_address })
}

pub async fn prices() -> AppResult<Prices> {
    Ok(Client::new()?.json::<(), _>(Method::GET, paths::PRICES, &[], None).await?)
}

pub async fn top_up(state: &AppState, vault: &Vault, credits: i64, explicit: Option<&str>) -> AppResult<Balance> {
    let key = key_for(state, vault, explicit)?;
    Ok(Client::new()?.json(Method::POST, paths::DEV_TOP_UP, &[], Some(&TopUp { credit_key: key, credits })).await?)
}

pub async fn register(state: &AppState, vault: &Vault, password: &str) -> AppResult<CopyState> {
    let profile = vault.profile_id();
    let credit_key = keys::load(state, vault)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.no_credit_key")))?;
    let salt = super::random::<16>();
    let proof = crate::vault::collective_proof(password, &salt)?;
    let key = sync::signing_key(state, vault)?;
    let body = Register {
        public_key: hex::encode(key.verifying_key().to_bytes()),
        ancestors: crate::profiles::ancestors(&*state.registry_conn()?, profile)?,
        proof_salt: hex::encode(salt),
        proof: hex::encode(*proof),
        wrapped_key: vault.reseal(password)?.to_wire(),
        credit_key,
    };
    let copy: CopyState = Client::new()?.signed(&Signer { id: profile, key: &key }, Method::POST, paths::COPIES, Some(&body)).await?;
    super::save(state, profile, &Local { started: true, generation: copy.generation, specters_pending: true, profile_pending: true, ..Local::default() })?;
    let _ = std::fs::remove_file(super::local_dir(state, profile).join("cache.json"));
    Ok(copy)
}
