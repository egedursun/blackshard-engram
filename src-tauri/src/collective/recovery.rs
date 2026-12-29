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


#[cfg(test)]
static SESSION_TESTS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[cfg(test)]
pub(crate) async fn own_session() -> tokio::sync::MutexGuard<'static, ()> {
    let held = SESSION_TESTS.lock().await;
    finish();
    held
}

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;
        use crate::collective::testkit::{self, Fake, Sim};
        use serde_json::json;

        fn key_entry(key: &str, available: i64) -> serde_json::Value {
            let normalized = api::normalize_credit_key(key).unwrap();
            json!({ "key_id": hex::encode(api::credit_key_digest(&normalized)), "credit_key": key, "balance": testkit::balance(available) })
        }

        #[tokio::test]
        async fn the_recovery_email_lists_the_keys_and_marks_the_one_in_this_profile() {
            let _session = own_session().await;
            let fake = Fake::current().await;
            let p = testkit::profile("recovery-keys");
            testkit::started(&p);
            assert_eq!(keys(&p.state, &p.data.vault).await.unwrap_err().to_string(), crate::t!("core.collective.recovery_expired"), "no session yet");
            fake.json("POST", paths::RECOVERY, json!({}));
            start(" deniz@example.test ").await.unwrap();
            assert_eq!(fake.seen("POST", paths::RECOVERY)[0].json()["email"], "deniz@example.test");
            fake.json("POST", paths::RECOVERY_VERIFY, json!({ "token": "rec-token", "expires_at": 9 }));
            verify("deniz@example.test", " 111222 ").await.unwrap();
            assert_eq!(recovery_token().as_deref(), Some("rec-token"));
            let other = api::credit_key_from_bytes([3u8; 15]);
            fake.json("GET", paths::RECOVERY_KEYS, json!({ "keys": [key_entry(testkit::CREDIT_KEY, 5), key_entry(&other, 7), { "key_id": "ff", "credit_key": null, "balance": testkit::balance(0) }] }));
            let found = keys(&p.state, &p.data.vault).await.unwrap();
            assert_eq!(found.iter().map(|k| k.in_this_profile).collect::<Vec<_>>(), [true, false, false]);
            assert_eq!(fake.seen("GET", paths::RECOVERY_KEYS)[0].header("authorization").as_deref(), Some("Bearer rec-token"));
            assert_eq!(use_key(&p.state, &p.data.vault, "ff").await.unwrap_err().to_string(), crate::t!("core.collective.recovery_key_unavailable"));
            assert!(use_key(&p.state, &p.data.vault, "unknown").await.is_err());
            fake.json("GET", paths::BALANCE, serde_json::to_value(testkit::balance(7)).unwrap());
            let id = found[1].key_id.clone();
            assert_eq!(use_key(&p.state, &p.data.vault, &id).await.unwrap().key, other);
            fake.json("GET", paths::RECOVERY_COPIES, json!({ "copies": [{ "id": p.id, "bytes": 10, "last_sync_at": 4 }] }));
            assert_eq!(copies().await.unwrap()[0].bytes, 10);

            fake.fail("GET", paths::RECOVERY_COPIES, 401, ErrorCode::TokenExpired);
            assert_eq!(copies().await.unwrap_err().to_string(), crate::t!("core.collective.recovery_expired"));
            assert!(recovery_token().is_none(), "an expired token ends the session");
            fake.json("GET", paths::RECOVERY_KEYS, json!("not keys"));
            verify("deniz@example.test", "1").await.unwrap();
            assert!(keys(&p.state, &p.data.vault).await.is_err());
            finish();
            assert!(recovery_token().is_none());
        }

        #[tokio::test]
        async fn a_renewed_key_is_never_lost_even_when_entering_it_here_fails() {
            let _session = own_session().await;
            let fake = Fake::current().await;
            let p = testkit::profile("recovery-rotate");
            fake.json("POST", paths::RECOVERY_VERIFY, json!({ "token": "t", "expires_at": 9 }));
            verify("a@example.test", "1").await.unwrap();
            fake.json("GET", paths::RECOVERY_KEYS, json!({ "keys": [key_entry(testkit::CREDIT_KEY, 5)] }));
            let id = keys(&p.state, &p.data.vault).await.unwrap()[0].key_id.clone();
            assert!(rotate(&p.state, &p.data.vault, "not-listed").await.is_err());
            fake.json("POST", paths::RECOVERY_ROTATE, serde_json::to_value(testkit::balance(5)).unwrap());
            fake.fail("GET", paths::BALANCE, 503, ErrorCode::Unreachable);
            let renewed = rotate(&p.state, &p.data.vault, &id).await.unwrap();
            assert!(api::normalize_credit_key(&renewed.key).is_some(), "the new key comes back to be saved");
            assert!(!renewed.adopted && renewed.adopt_error.is_some(), "and the profile is told it wasn't entered");
            let asked: api::Rotate = serde_json::from_slice(&fake.seen("POST", paths::RECOVERY_ROTATE)[0].body).unwrap();
            assert_eq!((asked.key_id, asked.new_credit_key), (id.clone(), renewed.key.clone()));

            fake.json("GET", paths::BALANCE, serde_json::to_value(testkit::balance(5)).unwrap());
            let renewed = rotate(&p.state, &p.data.vault, &id).await.unwrap();
            assert!(renewed.adopted && renewed.adopt_error.is_none());
            assert_eq!(keys::load(&p.state, &p.data.vault).unwrap(), Some(renewed.key.clone()));

            let other = api::credit_key_from_bytes([4u8; 15]);
            fake.json("GET", paths::RECOVERY_KEYS, json!({ "keys": [key_entry(&other, 5)] }));
            let id = keys(&p.state, &p.data.vault).await.unwrap()[0].key_id.clone();
            let elsewhere = rotate(&p.state, &p.data.vault, &id).await.unwrap();
            assert!(!elsewhere.adopted && elsewhere.adopt_error.is_none(), "a key this profile doesn't use is renewed but not entered");
            assert_eq!(keys::load(&p.state, &p.data.vault).unwrap(), Some(renewed.key));
            fake.fail("POST", paths::RECOVERY_ROTATE, 403, ErrorCode::NotPermitted);
            assert_eq!(rotate(&p.state, &p.data.vault, &id).await.unwrap_err().to_string(), crate::t!("core.collective.recovery_expired"));
        }

        #[tokio::test]
        async fn the_recovery_email_changes_with_a_code_to_the_old_and_the_new_address() {
            let _session = own_session().await;
            let fake = Fake::current().await;
            let p = testkit::profile("recovery-email");
            assert!(recovery_email(&p.state, &p.data.vault).await.unwrap().is_none());
            assert!(email_change_start(&p.state, &p.data.vault).await.is_err());
            assert!(email_change(&p.state, &p.data.vault, "1", "b@example.test").await.is_err());
            assert!(email_change_confirm(&p.state, &p.data.vault, "1").await.is_err());
            testkit::started(&p);
            fake.json("GET", paths::EMAIL_CHANGE, json!({ "masked": "d•••@example.test" }));
            assert_eq!(recovery_email(&p.state, &p.data.vault).await.unwrap().as_deref(), Some("d•••@example.test"));
            fake.json("POST", paths::EMAIL_CHANGE_START, json!({}));
            fake.json("POST", paths::EMAIL_CHANGE, json!({}));
            fake.json("POST", paths::EMAIL_CHANGE_CONFIRM, json!({ "masked": "b•••@example.test" }));
            email_change_start(&p.state, &p.data.vault).await.unwrap();
            email_change(&p.state, &p.data.vault, " 12 ", " b@example.test ").await.unwrap();
            assert_eq!(email_change_confirm(&p.state, &p.data.vault, " 34 ").await.unwrap(), "b•••@example.test");
            let changed = fake.seen("POST", paths::EMAIL_CHANGE)[0].json();
            assert_eq!((changed["code"].as_str(), changed["email"].as_str()), (Some("12"), Some("b@example.test")));
            assert_eq!(fake.seen("POST", paths::EMAIL_CHANGE_CONFIRM)[0].json()["code"], "34");
            for seen in [&fake.seen("POST", paths::EMAIL_CHANGE_START)[0], &fake.seen("POST", paths::EMAIL_CHANGE)[0]] {
                assert_eq!(seen.header(CREDIT_KEY_HEADER).as_deref(), Some(testkit::CREDIT_KEY));
            }
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_password_names_the_copies_it_opens_and_a_wrong_one_just_opens_nothing() {
            let _session = own_session().await;
            let sim = Sim::start().await;
            let p = testkit::profile("recovery-reveal");
            testkit::started(&p);
            crate::collective::setup::register(&p.state, &p.data.vault, testkit::PASSWORD).await.unwrap();
            crate::collective::sync::run(&p.state, std::sync::Arc::clone(&p.data), std::sync::Arc::new(|_, _, _| {})).await.unwrap();
            sim.fake.json("POST", paths::RECOVERY_VERIFY, json!({ "token": "t", "expires_at": 9 }));
            verify("a@example.test", "1").await.unwrap();
            let gone = "e".repeat(32);
            sim.fake.json("GET", paths::RECOVERY_COPIES, json!({ "copies": [{ "id": p.id, "bytes": 10, "last_sync_at": 4 }, { "id": gone, "bytes": 0, "last_sync_at": null }] }));
            let found = reveal(testkit::PASSWORD).await.unwrap();
            assert_eq!(found[0].card.as_ref().and_then(|c| c.name.as_deref()), Some("Deniz Aksu"));
            assert!(found[1].card.is_none() && found[1].error.is_some(), "a copy that can't be reached says why");
            let wrong = reveal("başka-şifre-0").await.unwrap();
            assert!(wrong[0].card.is_none() && wrong[0].error.is_none());
        }
    }
}
