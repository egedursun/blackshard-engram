use std::collections::HashMap;
use std::sync::Mutex;

use collective_protocol::api::{self, paths, Balance, CopyState, CreditKeyStart, CreditKeyVerify, LedgerPage, Prices, Register, TopUp, CREDIT_KEY_HEADER};
use reqwest::Method;

use collective_protocol::gifts::{GiftRedeem, GiftRedeemed};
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

async fn server_info(client: &Client) -> Option<collective_protocol::ServerInfo> {
    client.json::<(), collective_protocol::ServerInfo>(Method::GET, collective_protocol::VERSION_PATH, &[], None).await.ok()
}

pub async fn packages_with(client: &Client) -> super::client::Result<api::Packages> {
    let mut list: api::Packages = client.json::<(), _>(Method::GET, paths::PACKAGES, &[], None).await?;
    if let Some(packages) = server_info(client).await.and_then(|info| info.packages).filter(|p| !p.is_empty()) {
        list.packages = packages;
    }
    Ok(list)
}

pub async fn packages() -> AppResult<api::Packages> {
    Ok(packages_with(&Client::new()?).await?)
}

pub async fn prices_with(client: &Client) -> super::client::Result<Prices> {
    if let Some(prices) = server_info(client).await.and_then(|info| info.prices) {
        return Ok(prices);
    }
    client.json::<(), _>(Method::GET, paths::PRICES, &[], None).await
}

pub async fn purchase(state: &AppState, vault: &Vault, package: &str, waive_withdrawal: bool, explicit: Option<&str>) -> AppResult<api::Purchase> {
    let key = key_for(state, vault, explicit)?;
    let body = api::PurchaseStart { package: package.into(), waive_withdrawal };
    Ok(Client::new()?.json(Method::POST, paths::PURCHASES, &[(CREDIT_KEY_HEADER, &key)], Some(&body)).await?)
}

pub async fn purchase_status(id: &str) -> AppResult<api::Purchase> {
    super::client::record_id(id)?;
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
    Ok(prices_with(&Client::new()?).await?)
}

pub async fn top_up(state: &AppState, vault: &Vault, credits: i64, explicit: Option<&str>) -> AppResult<Balance> {
    let key = key_for(state, vault, explicit)?;
    Ok(Client::new()?.json(Method::POST, paths::DEV_TOP_UP, &[], Some(&TopUp { credit_key: key, credits })).await?)
}

pub fn gift_code(code: &str) -> AppResult<String> {
    collective_protocol::gifts::normalize_gift_code(code).ok_or_else(|| AppError::Validation(crate::t!("core.collective.errors.gift_code_invalid")))
}

pub async fn redeem_gift(state: &AppState, vault: &Vault, code: &str, explicit: Option<&str>) -> AppResult<GiftRedeemed> {
    let code = gift_code(code)?;
    let key = key_for(state, vault, explicit)?;
    Ok(Client::new()?.json(Method::POST, collective_protocol::gifts::paths::REDEEM, &[(CREDIT_KEY_HEADER, &key)], Some(&GiftRedeem { code })).await?)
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

#[cfg(test)]
mod tests {
    use super::*;
    use axum::routing::get;

    fn json(body: String) -> ([(axum::http::HeaderName, &'static str); 1], String) {
        ([(axum::http::header::CONTENT_TYPE, "application/json")], body)
    }

    fn prices(storage: i64) -> Prices {
        Prices { storage_month_micro_per_gb: storage, server_share_month_micro: 30_000_000, traffic_micro_per_gb: 4_000_000, reservation_micro_per_gb: 3_000_000, index_month_micro_per_gb: 4_000_000, index_reservation_micro_per_gb: 12_000_000, index_disk_ppm: 0 }
    }

    async fn serve(info: collective_protocol::ServerInfo) -> String {
        let info = serde_json::to_string(&info).unwrap();
        let old = serde_json::to_string(&prices(1_000_000)).unwrap();
        let packages = serde_json::to_string(&api::Packages { packages: vec![api::Package { id: "credits-500".into(), credits: 500, price_cents: 4490, currency: "USD".into() }], checkout: api::Checkout::Hosted, custom_amounts: false }).unwrap();
        let app = axum::Router::new()
            .route(collective_protocol::VERSION_PATH, get(move || { let b = info.clone(); async move { json(b) } }))
            .route(paths::PRICES, get(move || { let b = old.clone(); async move { json(b) } }))
            .route(paths::PACKAGES, get(move || { let b = packages.clone(); async move { json(b) } }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        format!("http://{address}")
    }

    fn info(prices: Option<Prices>, packages: Option<Vec<api::Package>>) -> collective_protocol::ServerInfo {
        collective_protocol::ServerInfo { protocol: collective_protocol::Supported { min: 1, max: 2 }, rules: None, prices, packages, support_address: None, maintenance: None }
    }

    mod integration {
        use super::*;

        #[tokio::test]
        async fn prices_and_packages_come_from_the_version_answer_and_older_servers_still_work() {
            let current = vec![api::Package { id: "credits-500".into(), credits: 500, price_cents: 4990, currency: "USD".into() }];
            let client = Client::at(&serve(info(Some(prices(1_500_000)), Some(current.clone()))).await);
            assert_eq!(prices_with(&client).await.unwrap().storage_month_micro_per_gb, 1_500_000, "the version answer wins");
            let list = packages_with(&client).await.unwrap();
            assert_eq!((list.packages, list.checkout), (current, api::Checkout::Hosted), "packages from the version answer, checkout from the packages answer");
            let older = Client::at(&serve(info(None, None)).await);
            assert_eq!(prices_with(&older).await.unwrap().storage_month_micro_per_gb, 1_000_000, "a server without prices in its version answer is read the old way");
            assert_eq!(packages_with(&older).await.unwrap().packages[0].price_cents, 4490);
        }
    
        use crate::collective::testkit::{self, Fake, Sim};
        use serde_json::json;

        fn ledger() -> serde_json::Value {
            json!({ "items": [{ "at": 5, "kind": "top_up", "amount_micro": 20_000_000, "copy": null }], "next_offset": 50, "total": 51, "page_size": 50 })
        }

        #[tokio::test]
        async fn a_new_key_is_asked_for_by_email_and_kept_once_the_code_is_right() {
            let fake = Fake::current().await;
            let p = testkit::profile("setup-new-key");
            assert_eq!(verify_credit_key(&p.state, &p.data.vault, "123456").await.unwrap_err().to_string(), crate::t!("core.collective.start_again"), "no key was asked for yet");
            fake.json("POST", paths::CREDIT_KEYS, json!({}));
            new_credit_key(&p.id, "  deniz@example.test ").await.unwrap();
            let asked = fake.seen("POST", paths::CREDIT_KEYS)[0].json();
            assert_eq!(asked["email"], "deniz@example.test");
            let key = asked["credit_key"].as_str().unwrap().to_string();
            assert!(api::normalize_credit_key(&key).is_some());
            fake.fail("POST", paths::CREDIT_KEYS_VERIFY, 400, ErrorCode::WrongCode);
            assert_eq!(verify_credit_key(&p.state, &p.data.vault, "000000").await.unwrap_err().to_string(), crate::t!("core.collective.errors.wrong_code"));
            assert!(keys::load(&p.state, &p.data.vault).unwrap().is_none(), "a wrong code keeps nothing");
            fake.json("POST", paths::CREDIT_KEYS_VERIFY, json!({}));
            let outcome = verify_credit_key(&p.state, &p.data.vault, " 123456 ").await.unwrap();
            assert_eq!((outcome.key.as_str(), outcome.waiting), (key.as_str(), false));
            assert_eq!(fake.seen("POST", paths::CREDIT_KEYS_VERIFY).last().unwrap().json()["code"], "123456");
            assert_eq!(keys::load(&p.state, &p.data.vault).unwrap(), Some(key));
            assert!(verify_credit_key(&p.state, &p.data.vault, "123456").await.is_err(), "a used request is gone");
        }

        #[tokio::test]
        async fn a_gift_code_is_checked_before_sending_goes_out_whole_with_the_key_and_refusals_read_plainly() {
            use collective_protocol::gifts::{gift_code_from_bytes, paths as gift_paths};
            let fake = Fake::current().await;
            let p = testkit::profile("setup-gift");
            let code = gift_code_from_bytes([7u8; collective_protocol::gifts::GIFT_CODE_BYTES]);
            assert_eq!(redeem_gift(&p.state, &p.data.vault, &code, None).await.unwrap_err().to_string(), crate::t!("core.collective.no_credit_key"), "no key, nothing to add to");
            fake.json("GET", paths::BALANCE, serde_json::to_value(testkit::balance(20_000_000)).unwrap());
            use_credit_key(&p.state, &p.data.vault, testkit::CREDIT_KEY).await.unwrap();
            let mut typo = code.clone().into_bytes();
            let at = typo.len() - 3;
            typo[at] = if typo[at] == b'2' { b'3' } else { b'2' };
            for wrong in [String::from_utf8(typo).unwrap(), "BSG-12345".into(), String::new(), testkit::CREDIT_KEY.into()] {
                assert_eq!(redeem_gift(&p.state, &p.data.vault, &wrong, None).await.unwrap_err().to_string(), crate::t!("core.collective.errors.gift_code_invalid"), "{wrong:?}");
            }
            assert!(fake.seen("POST", gift_paths::REDEEM).is_empty(), "a code that fails its check symbol never leaves the computer");
            fake.json("POST", gift_paths::REDEEM, json!({ "credits_micro": 25_000_000, "balance": testkit::balance(45_000_000) }));
            let typed = code.to_lowercase().replace('-', " ");
            let redeemed = redeem_gift(&p.state, &p.data.vault, &typed, None).await.unwrap();
            assert_eq!((redeemed.credits_micro, redeemed.balance.available_micro), (25_000_000, 45_000_000));
            let sent = fake.seen("POST", gift_paths::REDEEM);
            assert_eq!(sent.len(), 1);
            assert_eq!(sent[0].json(), json!({ "code": code }), "the code goes in its one written form");
            assert_eq!(sent[0].header(CREDIT_KEY_HEADER).as_deref(), Some(testkit::CREDIT_KEY));
            assert!(redeem_gift(&p.state, &p.data.vault, &code, Some("BSC-SOMETHING-ELSE")).await.is_err(), "only the waiting key can be named");
            for (status, refused, key) in [
                (404, ErrorCode::GiftCodeInvalid, "core.collective.errors.gift_code_invalid"),
                (409, ErrorCode::GiftCodeRedeemed, "core.collective.errors.gift_code_redeemed"),
                (409, ErrorCode::GiftCodeUsedUp, "core.collective.errors.gift_code_used_up"),
                (410, ErrorCode::GiftCodeExpired, "core.collective.errors.gift_code_expired"),
                (409, ErrorCode::GiftCodeNotYetValid, "core.collective.errors.gift_code_not_yet_valid"),
            ] {
                fake.fail("POST", gift_paths::REDEEM, status, refused);
                assert_eq!(redeem_gift(&p.state, &p.data.vault, &code, None).await.unwrap_err().to_string(), crate::i18n::t(key), "{refused:?}");
            }
            fake.on("POST", gift_paths::REDEEM, |_| (429, serde_json::to_vec(&collective_protocol::ErrorBody { code: ErrorCode::RateLimited, retry_after_secs: Some(42), maintenance: None, gift_only: false }).unwrap()));
            assert_eq!(redeem_gift(&p.state, &p.data.vault, &code, None).await.unwrap_err().to_string(), crate::t!("core.collective.errors.rate_limited", seconds = 42));
            fake.on("POST", gift_paths::REDEEM, |_| (429, serde_json::to_vec(&collective_protocol::ErrorBody { code: ErrorCode::Locked, retry_after_secs: Some(600), maintenance: None, gift_only: false }).unwrap()));
            assert_eq!(redeem_gift(&p.state, &p.data.vault, &code, None).await.unwrap_err().to_string(), crate::t!("core.collective.errors.locked_minutes", minutes = 10));
        }

        #[tokio::test]
        async fn an_existing_key_is_checked_normalised_and_its_balance_read_page_by_page() {
            let fake = Fake::current().await;
            let p = testkit::profile("setup-use-key");
            assert!(balance(&p.state, &p.data.vault, 0).await.unwrap().is_none(), "no key, no balance");
            assert_eq!(use_credit_key(&p.state, &p.data.vault, "not a key").await.unwrap_err().to_string(), crate::t!("core.collective.invalid_credit_key"));
            fake.fail("GET", paths::BALANCE, 404, ErrorCode::CreditKeyUnknown);
            assert!(use_credit_key(&p.state, &p.data.vault, testkit::CREDIT_KEY).await.is_err());
            fake.json("GET", paths::BALANCE, serde_json::to_value(testkit::balance(20_000_000)).unwrap());
            let typed = testkit::CREDIT_KEY.to_lowercase().replace('-', " ");
            let outcome = use_credit_key(&p.state, &p.data.vault, &typed).await.unwrap();
            assert_eq!(outcome.key, testkit::CREDIT_KEY, "a key typed with spaces and small letters is the same key");
            fake.json("GET", paths::LEDGER, ledger());
            let (shown, page) = balance(&p.state, &p.data.vault, 50).await.unwrap().unwrap();
            assert_eq!((shown.available_micro, page.total, page.next_offset), (20_000_000, 51, Some(50)));
            assert_eq!(fake.seen("GET", paths::LEDGER)[0].query, "offset=50");

            let mut local = crate::collective::load(&p.state, &p.id);
            local.note = Some(crate::collective::Note::KeyRotated);
            crate::collective::save(&p.state, &p.id, &local).unwrap();
            use_credit_key(&p.state, &p.data.vault, testkit::CREDIT_KEY).await.unwrap();
            assert_eq!(crate::collective::load(&p.state, &p.id).note, None, "entering a key clears the renewed-key note");
            fake.fail("GET", paths::BALANCE, 402, ErrorCode::CreditKeyRotated);
            assert!(balance(&p.state, &p.data.vault, 0).await.unwrap().is_none());
            assert_eq!(crate::collective::load(&p.state, &p.id).note, Some(crate::collective::Note::KeyRotated), "a renewed key is told, not shown as an error");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_syncing_copy_moves_to_a_new_key_only_when_the_new_key_can_carry_it() {
            let sim = Sim::start().await;
            let p = testkit::profile("setup-move");
            testkit::started(&p);
            register(&p.state, &p.data.vault, testkit::PASSWORD).await.unwrap();
            let local = crate::collective::load(&p.state, &p.id);
            assert!(local.started && local.specters_pending && local.profile_pending);
            let other = api::credit_key_from_bytes([9u8; 15]);
            sim.fake.json("GET", paths::BALANCE, serde_json::to_value(testkit::balance(0)).unwrap());
            sim.fake.fail("PUT", "/v1/copies/{id}/credit-key", 402, ErrorCode::InsufficientBalance);
            let waiting = use_credit_key(&p.state, &p.data.vault, &other).await.unwrap();
            assert!(waiting.waiting);
            assert_eq!(waiting_key(&p.id).as_deref(), Some(other.as_str()));
            assert_eq!(keys::load(&p.state, &p.data.vault).unwrap().as_deref(), Some(testkit::CREDIT_KEY), "the copy stays on the old key until the new one can carry it");
            assert!(top_up(&p.state, &p.data.vault, 20, Some("BSC-SOMETHING-ELSE")).await.is_err(), "only the waiting key can be topped up by name");
            sim.fake.json("POST", paths::DEV_TOP_UP, serde_json::to_value(testkit::balance(20_000_000)).unwrap());
            top_up(&p.state, &p.data.vault, 20, Some(&other)).await.unwrap();
            assert_eq!(sim.fake.seen("POST", paths::DEV_TOP_UP)[0].json()["credit_key"], other.as_str());
            sim.fake.json("PUT", "/v1/copies/{id}/credit-key", serde_json::to_value(Sim::view(&sim.copy(&p.id))).unwrap());
            let moved = finish_waiting_key(&p.state, &p.data.vault).await.unwrap();
            assert!(!moved.waiting);
            assert_eq!(keys::load(&p.state, &p.data.vault).unwrap(), Some(other.clone()));
            assert!(waiting_key(&p.id).is_none());
            assert!(finish_waiting_key(&p.state, &p.data.vault).await.is_err());
            let change: api::CreditKeyChange = serde_json::from_slice(&sim.fake.seen("PUT", "/v1/copies/{id}/credit-key").last().unwrap().body).unwrap();
            assert_eq!(change.credit_key, other);
            drop_waiting_key(&p.id);
            sim.fake.fail("PUT", "/v1/copies/{id}/credit-key", 503, ErrorCode::Unreachable);
            assert!(use_credit_key(&p.state, &p.data.vault, testkit::CREDIT_KEY).await.is_err(), "a failed move keeps nothing");
            assert_eq!(keys::load(&p.state, &p.data.vault).unwrap(), Some(other));
        }

        #[tokio::test]
        async fn purchases_name_a_package_and_only_well_formed_ids_are_followed() {
            let fake = Fake::current().await;
            let p = testkit::profile("setup-purchase");
            assert!(purchase(&p.state, &p.data.vault, "credits-500", true, None).await.is_err(), "no key, no purchase");
            testkit::started(&p);
            let id = "cd".repeat(16);
            let bought = json!({ "id": id, "status": "pending", "package": { "id": "credits-500", "credits": 500, "price_cents": 4490, "currency": "USD" }, "checkout_url": "https://pay.example/c" });
            fake.json("POST", paths::PURCHASES, bought.clone());
            assert_eq!(purchase(&p.state, &p.data.vault, "credits-500", true, None).await.unwrap().id, id);
            assert_eq!(fake.seen("POST", paths::PURCHASES)[0].json(), json!({ "package": "credits-500", "waive_withdrawal": true }));
            fake.json("GET", "/v1/purchases/{id}", bought.clone());
            fake.json("POST", "/v1/dev/purchases/{id}/simulate", bought);
            fake.json("POST", "/v1/purchases/{id}/simulate", json!({ "id": id, "status": "paid", "package": { "id": "credits-500", "credits": 500, "price_cents": 4490, "currency": "USD" } }));
            assert_eq!(purchase_status(&id).await.unwrap().status, api::PurchaseStatus::Pending);
            assert!(purchase_status("../credit-keys/balance").await.is_err());
            assert!(simulate_payment("zz", true, true).await.is_err());
            assert_eq!(fake.seen("GET", "/v1/purchases/{id}").len(), 1);
            let path = paths::simulate_payment(&id);
            fake.json("POST", &path, json!({ "id": id, "status": "paid", "package": { "id": "credits-500", "credits": 500, "price_cents": 4490, "currency": "USD" } }));
            assert_eq!(simulate_payment(&id, true, false).await.unwrap().status, api::PurchaseStatus::Paid);
            assert_eq!(fake.seen("POST", &path)[0].json(), json!({ "approve": true, "authenticated": false }));
        }

        #[tokio::test]
        async fn notices_skip_announcements_during_maintenance_and_keep_only_a_real_support_address() {
            let fake = Fake::current().await;
            let info = |maintenance: Option<collective_protocol::Maintenance>, support: Option<&str>| json!({ "protocol": { "min": 1, "max": 9 }, "support_address": support, "maintenance": maintenance });
            let announcement = json!({ "announcements": [{ "id": 1, "title": { "tr": "Yeni", "en": "New" }, "body": { "tr": "b", "en": "b" }, "starts_at": 1 }] });
            fake.json("GET", collective_protocol::VERSION_PATH, info(None, Some("  destek@kurum.example ")));
            fake.json("GET", paths::ANNOUNCEMENTS, announcement);
            let shown = notices().await.unwrap();
            assert_eq!((shown.announcements.len(), shown.support_address.as_deref(), shown.maintenance), (1, Some("destek@kurum.example"), None));
            fake.fail("GET", paths::ANNOUNCEMENTS, 500, ErrorCode::Unknown);
            fake.json("GET", collective_protocol::VERSION_PATH, info(None, Some("not an address")));
            let shown = notices().await.unwrap();
            assert!(shown.announcements.is_empty() && shown.support_address.is_none(), "an older server without announcements is fine");
            let maintenance = collective_protocol::Maintenance { message: collective_protocol::Localized { tr: "bakım".into(), en: "maintenance".into() }, until: Some(10) };
            fake.json("GET", collective_protocol::VERSION_PATH, info(Some(maintenance.clone()), None));
            let before = fake.seen("GET", paths::ANNOUNCEMENTS).len();
            assert_eq!(notices().await.unwrap().maintenance, Some(maintenance));
            assert_eq!(fake.seen("GET", paths::ANNOUNCEMENTS).len(), before, "announcements are not asked for during maintenance");
            std::env::set_var(crate::collective::client::ENV, "http://127.0.0.1:9");
            assert!(notices().await.is_err());
            assert!(crate::collective::setup::prices().await.is_err() && packages().await.is_err());
        }
    }
}
