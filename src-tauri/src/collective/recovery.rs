use std::sync::Mutex;

use collective_protocol::api::{self, paths, RecoveredCopies, RecoveredKeys, RecoveryStart, RecoveryToken, RecoveryVerify, Rotate, CREDIT_KEY_HEADER};
use collective_protocol::ErrorCode;
use reqwest::Method;
use serde::Serialize;

use super::client::{Client, Fail};
use super::setup::{self, KeyOutcome};
use super::{keys, BalanceView};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::vault::Vault;

struct Session {
    token: String,
    keys: Vec<api::RecoveredKey>,
}

static SESSION: Mutex<Option<Session>> = Mutex::new(None);

fn session() -> std::sync::MutexGuard<'static, Option<Session>> {
    SESSION.lock().unwrap_or_else(|e| e.into_inner())
}

fn token() -> AppResult<String> {
    session().as_ref().map(|s| s.token.clone()).ok_or_else(|| AppError::Validation(crate::t!("core.collective.recovery_expired")))
}

pub fn recovery_token() -> Option<String> {
    session().as_ref().map(|s| s.token.clone())
}

fn expired(fail: Fail) -> AppError {
    match fail {
        Fail::Api(body) if matches!(body.code, ErrorCode::TokenExpired | ErrorCode::NotPermitted) => {
            *session() = None;
            AppError::Validation(crate::t!("core.collective.recovery_expired"))
        }
        other => other.into(),
    }
}

fn language() -> Option<String> {
    Some(crate::i18n::interface().code().into())
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct KeyView {
    pub key_id: String,
    pub credit_key: Option<String>,
    pub balance: BalanceView,
    pub in_this_profile: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CopyView {
    pub id: String,
    pub bytes: u64,
    pub last_sync_at: Option<i64>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Renewed {
    pub key: String,
    pub adopted: bool,
    pub adopt_error: Option<String>,
    pub balance: BalanceView,
}

pub async fn start(email: &str) -> AppResult<()> {
    *session() = None;
    let body = RecoveryStart { email: email.trim().to_string(), language: language() };
    Client::new()?.json::<_, serde_json::Value>(Method::POST, paths::RECOVERY, &[], Some(&body)).await?;
    Ok(())
}

pub async fn verify(email: &str, code: &str) -> AppResult<()> {
    let body = RecoveryVerify { email: email.trim().to_string(), code: code.trim().to_string() };
    let answer: RecoveryToken = Client::new()?.json(Method::POST, paths::RECOVERY_VERIFY, &[], Some(&body)).await?;
    *session() = Some(Session { token: answer.token, keys: Vec::new() });
    Ok(())
}

pub fn finish() {
    *session() = None;
}

pub async fn keys(state: &AppState, vault: &Vault) -> AppResult<Vec<KeyView>> {
    let bytes = Client::new()?.with_token(Method::GET, paths::RECOVERY_KEYS, &token()?).await.map_err(expired)?;
    let found: RecoveredKeys = serde_json::from_slice(&bytes).map_err(|_| AppError::Validation(crate::t!("core.collective.errors.unexpected")))?;
    let mine = keys::load(state, vault)?.and_then(|k| api::normalize_credit_key(&k)).map(|k| hex::encode(api::credit_key_digest(&k)));
    let views = found.keys.iter().map(|k| KeyView { key_id: k.key_id.clone(), credit_key: k.credit_key.clone(), balance: k.balance.into(), in_this_profile: mine.as_deref() == Some(k.key_id.as_str()) }).collect();
    if let Some(s) = session().as_mut() {
        s.keys = found.keys;
    }
    Ok(views)
}

fn recovered(key_id: &str) -> AppResult<api::RecoveredKey> {
    session().as_ref().and_then(|s| s.keys.iter().find(|k| k.key_id == key_id).cloned()).ok_or_else(|| AppError::Validation(crate::t!("core.collective.recovery_expired")))
}

pub async fn use_key(state: &AppState, vault: &Vault, key_id: &str) -> AppResult<KeyOutcome> {
    let key = recovered(key_id)?.credit_key.ok_or_else(|| AppError::Validation(crate::t!("core.collective.recovery_key_unavailable")))?;
    setup::use_credit_key(state, vault, &key).await
}

pub async fn rotate(state: &AppState, vault: &Vault, key_id: &str) -> AppResult<Renewed> {
    recovered(key_id)?;
    let new = api::credit_key_from_bytes(super::random::<15>());
    let client = Client::new()?;
    let balance: api::Balance = client.with_token_json(Method::POST, paths::RECOVERY_ROTATE, &token()?, &Rotate { key_id: key_id.to_string(), new_credit_key: new.clone() }).await.map_err(expired)?;
    let mine = keys::load(state, vault)?.and_then(|k| api::normalize_credit_key(&k)).map(|k| hex::encode(api::credit_key_digest(&k)));
    let adopt = mine.is_none() || mine.as_deref() == Some(key_id);
    let adopt_error = if adopt { setup::use_credit_key(state, vault, &new).await.err().map(|e| e.to_string()) } else { None };
    Ok(Renewed { key: new, adopted: adopt && adopt_error.is_none(), adopt_error, balance: balance.into() })
}

pub async fn copies() -> AppResult<Vec<CopyView>> {
    let bytes = Client::new()?.with_token(Method::GET, paths::RECOVERY_COPIES, &token()?).await.map_err(expired)?;
    let found: RecoveredCopies = serde_json::from_slice(&bytes).map_err(|_| AppError::Validation(crate::t!("core.collective.errors.unexpected")))?;
    Ok(found.copies.into_iter().map(|c| CopyView { id: c.id, bytes: c.bytes, last_sync_at: c.last_sync_at }).collect())
}

pub async fn email_change_start(state: &AppState, vault: &Vault) -> AppResult<()> {
    let key = keys::load(state, vault)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.no_credit_key")))?;
    Client::new()?.json::<_, serde_json::Value>(Method::POST, paths::EMAIL_CHANGE_START, &[(CREDIT_KEY_HEADER, &key)], Some(&api::EmailChangeStart { language: language() })).await?;
    Ok(())
}

pub async fn email_change(state: &AppState, vault: &Vault, code: &str, email: &str) -> AppResult<()> {
    let key = keys::load(state, vault)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.no_credit_key")))?;
    let body = api::EmailChange { code: code.trim().to_string(), email: email.trim().to_string(), language: language() };
    Client::new()?.json::<_, serde_json::Value>(Method::POST, paths::EMAIL_CHANGE, &[(CREDIT_KEY_HEADER, &key)], Some(&body)).await?;
    Ok(())
}

pub async fn email_change_confirm(state: &AppState, vault: &Vault, code: &str) -> AppResult<String> {
    let key = keys::load(state, vault)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.no_credit_key")))?;
    let changed: api::RecoveryEmail = Client::new()?.json(Method::POST, paths::EMAIL_CHANGE_CONFIRM, &[(CREDIT_KEY_HEADER, &key)], Some(&api::EmailChangeConfirm { code: code.trim().to_string() })).await?;
    Ok(changed.masked)
}

pub async fn recovery_email(state: &AppState, vault: &Vault) -> AppResult<Option<String>> {
    let Some(key) = keys::load(state, vault)? else { return Ok(None) };
    let current: api::RecoveryEmail = Client::new()?.json::<(), _>(Method::GET, paths::EMAIL_CHANGE, &[(CREDIT_KEY_HEADER, &key)], None).await?;
    Ok(Some(current.masked))
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Revealed {
    pub id: String,
    pub card: Option<super::open::Card>,
    pub error: Option<String>,
}

pub async fn reveal(password: &str) -> AppResult<Vec<Revealed>> {
    let wrong = crate::t!("core.collective.errors.wrong_password");
    let mut out = Vec::new();
    for copy in copies().await? {
        let (card, error) = match super::open::open(&copy.id, password, true).await {
            Ok(card) => (Some(card), None),
            Err(e) if e.to_string() == wrong => (None, None),
            Err(e) => (None, Some(e.to_string())),
        };
        out.push(Revealed { id: copy.id, card, error });
    }
    Ok(out)
}

