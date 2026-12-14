use std::collections::HashMap;
use std::sync::Mutex;

use collective_protocol::api::{self, paths, Balance, CopyState, CreditKeyStart, CreditKeyVerify, LedgerPage, Prices, Register, TopUp, CREDIT_KEY_HEADER};
use reqwest::Method;

use super::client::{Client, Signer};
use super::{keys, sync, Local};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::vault::Vault;

static PENDING: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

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

pub async fn verify_credit_key(state: &AppState, vault: &Vault, code: &str) -> AppResult<String> {
    let key = pending().get_or_insert_with(HashMap::new).get(vault.profile_id()).cloned().ok_or_else(|| AppError::Validation(crate::t!("core.collective.start_again")))?;
    let body = CreditKeyVerify { credit_key: key.clone(), code: code.trim().to_string() };
    Client::new()?.json::<_, serde_json::Value>(Method::POST, paths::CREDIT_KEYS_VERIFY, &[], Some(&body)).await?;
    keys::store(state, vault, &key)?;
    pending().get_or_insert_with(HashMap::new).remove(vault.profile_id());
    Ok(key)
}

pub async fn use_credit_key(state: &AppState, vault: &Vault, raw: &str) -> AppResult<String> {
    let key = api::normalize_credit_key(raw).ok_or_else(|| AppError::Validation(crate::t!("core.collective.invalid_credit_key")))?;
    let _: Balance = Client::new()?.json::<(), _>(Method::GET, paths::BALANCE, &[(CREDIT_KEY_HEADER, &key)], None).await?;
    keys::store(state, vault, &key)?;
    Ok(key)
}

pub async fn balance(state: &AppState, vault: &Vault, offset: u64) -> AppResult<Option<(Balance, LedgerPage)>> {
    let Some(key) = keys::load(state, vault)? else { return Ok(None) };
    let client = Client::new()?;
    let balance: Balance = client.json::<(), _>(Method::GET, paths::BALANCE, &[(CREDIT_KEY_HEADER, &key)], None).await?;
    let ledger: LedgerPage = client.json::<(), _>(Method::GET, &format!("{}?offset={offset}", paths::LEDGER), &[(CREDIT_KEY_HEADER, &key)], None).await?;
    Ok(Some((balance, ledger)))
}

pub async fn packages() -> AppResult<api::Packages> {
    Ok(Client::new()?.json::<(), _>(Method::GET, paths::PACKAGES, &[], None).await?)
}

pub async fn purchase(state: &AppState, vault: &Vault, package: &str, waive_withdrawal: bool) -> AppResult<api::Purchase> {
    let key = keys::load(state, vault)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.no_credit_key")))?;
    let body = api::PurchaseStart { package: package.into(), waive_withdrawal };
    Ok(Client::new()?.json(Method::POST, paths::PURCHASES, &[(CREDIT_KEY_HEADER, &key)], Some(&body)).await?)
}

pub async fn purchase_status(id: &str) -> AppResult<api::Purchase> {
    if !id.chars().all(|c| c.is_ascii_hexdigit()) || id.len() != 32 {
        return Err(AppError::Validation(crate::t!("core.collective.errors.unexpected")));
    }
    Ok(Client::new()?.json::<(), _>(Method::GET, &paths::purchase(id), &[], None).await?)
}

pub async fn simulate_payment(id: &str, approve: bool) -> AppResult<api::Purchase> {
    purchase_status(id).await?;
    Ok(Client::new()?.json(Method::POST, &paths::simulate_payment(id), &[], Some(&api::SimulatePayment { approve })).await?)
}

pub async fn prices() -> AppResult<Prices> {
    Ok(Client::new()?.json::<(), _>(Method::GET, paths::PRICES, &[], None).await?)
}

pub async fn top_up(state: &AppState, vault: &Vault, credits: i64) -> AppResult<Balance> {
    let key = keys::load(state, vault)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.no_credit_key")))?;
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
    super::save(state, profile, &Local { started: true, generation: copy.generation, ..Local::default() })?;
    let _ = std::fs::remove_file(super::local_dir(state, profile).join("cache.json"));
    Ok(copy)
}
