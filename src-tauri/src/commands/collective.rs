use serde::Serialize;
use tauri::{AppHandle, State};
use zeroize::Zeroizing;

use super::common::now_ms;
use crate::collective::{self, open, recovery, setup, BalanceView, GiftView, LedgerView, Note, PackagesView, PricesView, PurchaseView};
use crate::error::{AppError, AppResult};
use crate::profiles::Profile;
use crate::state::AppState;

pub const DOWNLOAD_EVENT: &str = "collective://download";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub configured: bool,
    pub started: bool,
    pub running: bool,
    pub last_sync_at: Option<i64>,
    pub bytes: u64,
    pub note: Option<Note>,
    pub last_error: Option<String>,
    pub credit_key: Option<String>,
    pub password_waiting: bool,
    pub waiting_key: Option<String>,
    pub engine_limit: Option<collective::incoming::EngineLimit>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Credits {
    pub balance: BalanceView,
    pub ledger: LedgerView,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Download {
    pub id: String,
    pub done: u64,
    pub total: u64,
}

fn status_of(state: &AppState) -> AppResult<Status> {
    let data = state.active_data()?;
    let local = collective::load(state, &data.profile_id);
    Ok(Status {
        configured: collective::client::server_url().is_ok(),
        started: local.started,
        running: collective::running(&data.profile_id),
        last_sync_at: local.last_sync_at,
        bytes: local.bytes,
        note: local.note,
        last_error: local.last_error,
        credit_key: collective::keys::load(state, &data.vault)?,
        password_waiting: collective::sync::password_waiting(state, &data.profile_id),
        waiting_key: setup::waiting_key(&data.profile_id),
        engine_limit: collective::incoming::engine_limit(&data).filter(|l| l.until > now_ms()),
    })
}

#[crate::command]
pub async fn collective_status(state: State<'_, AppState>) -> AppResult<Status> {
    status_of(&state)
}

#[crate::command]
pub async fn collective_credit_key_new(state: State<'_, AppState>, email: String) -> AppResult<()> {
    let data = state.active_data()?;
    setup::new_credit_key(&data.profile_id, &email).await
}

fn resume<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState) {
    for runtime in state.open_runtimes() {
        collective::resume_after_credits(state, app, &runtime.data.profile_id);
    }
}

#[crate::command]
pub async fn collective_credit_key_verify<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, code: String) -> AppResult<setup::KeyOutcome> {
    let data = state.active_data()?;
    let outcome = setup::verify_credit_key(&state, &data.vault, &code).await?;
    resume(&app, &state);
    Ok(outcome)
}

#[crate::command]
pub async fn collective_credit_key_use<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, key: String) -> AppResult<setup::KeyOutcome> {
    let data = state.active_data()?;
    let outcome = setup::use_credit_key(&state, &data.vault, &key).await?;
    resume(&app, &state);
    Ok(outcome)
}

#[crate::command]
pub async fn collective_credits(state: State<'_, AppState>, offset: Option<u64>) -> AppResult<Option<Credits>> {
    let data = state.active_data()?;
    Ok(setup::balance(&state, &data.vault, offset.unwrap_or(0)).await?.map(|(balance, ledger)| Credits { balance: balance.into(), ledger: LedgerView::from(ledger).named(&data) }))
}

#[crate::command]
pub async fn collective_top_up<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, credits: i64, key: Option<String>) -> AppResult<BalanceView> {
    let data = state.active_data()?;
    let balance = setup::top_up(&state, &data.vault, credits, key.as_deref()).await?;
    resume(&app, &state);
    Ok(balance.into())
}

#[crate::command]
pub async fn collective_gift_redeem<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, code: String, key: Option<String>) -> AppResult<GiftView> {
    let data = state.active_data()?;
    let redeemed = setup::redeem_gift(&state, &data.vault, &code, key.as_deref()).await?;
    resume(&app, &state);
    Ok(redeemed.into())
}

#[crate::command]
pub async fn collective_open_gift_redeem(id: String, code: String) -> AppResult<GiftView> {
    Ok(open::redeem_gift(&id, &code).await?.into())
}

#[crate::command]
pub async fn collective_start<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, password: String) -> AppResult<Status> {
    let password = Zeroizing::new(password);
    let data = state.active_data()?;
    {
        let state = state.inner().clone();
        let id = data.profile_id.clone();
        let password = password.clone();
        super::common::blocking(move || state.unlock(&id, &password, now_ms()).map(|_| ())).await?;
    }
    setup::register(&state, &data.vault, &password).await?;
    let _ = collective::presence::push(&state, &data, true, true).await;
    collective::request(&app, &data.profile_id);
    status_of(&state)
}

#[crate::command]
pub async fn collective_sync_now<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<Status> {
    let data = state.active_data()?;
    collective::request(&app, &data.profile_id);
    status_of(&state)
}

#[crate::command]
pub async fn collective_cancel_sync(state: State<'_, AppState>) -> AppResult<()> {
    let data = state.active_data()?;
    collective::cancel(&data.profile_id);
    Ok(())
}

#[crate::command]
pub async fn collective_open(id: String, password: String, recovered: Option<bool>) -> AppResult<open::Card> {
    let password = Zeroizing::new(password);
    open::open(&id, &password, recovered.unwrap_or(false)).await
}

#[crate::command]
pub async fn collective_recovery_start(email: String) -> AppResult<()> {
    recovery::start(&email).await
}

#[crate::command]
pub async fn collective_recovery_verify(email: String, code: String) -> AppResult<()> {
    recovery::verify(&email, &code).await
}

#[crate::command]
pub async fn collective_recovery_finish() {
    recovery::finish();
}

#[crate::command]
pub async fn collective_recovery_reveal(password: String) -> AppResult<Vec<recovery::Revealed>> {
    let password = Zeroizing::new(password);
    recovery::reveal(&password).await
}

#[crate::command]
pub async fn collective_recovery_copies() -> AppResult<Vec<recovery::CopyView>> {
    recovery::copies().await
}

#[crate::command]
pub async fn collective_recovery_keys(state: State<'_, AppState>) -> AppResult<Vec<recovery::KeyView>> {
    let data = state.active_data()?;
    recovery::keys(&state, &data.vault).await
}

#[crate::command]
pub async fn collective_recovery_use<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, key_id: String) -> AppResult<setup::KeyOutcome> {
    let data = state.active_data()?;
    let outcome = recovery::use_key(&state, &data.vault, &key_id).await?;
    resume(&app, &state);
    Ok(outcome)
}

#[crate::command]
pub async fn collective_recovery_rotate<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, key_id: String) -> AppResult<recovery::Renewed> {
    let data = state.active_data()?;
    let renewed = recovery::rotate(&state, &data.vault, &key_id).await?;
    resume(&app, &state);
    Ok(renewed)
}

#[crate::command]
pub async fn collective_email_change_start(state: State<'_, AppState>) -> AppResult<()> {
    let data = state.active_data()?;
    recovery::email_change_start(&state, &data.vault).await
}

#[crate::command]
pub async fn collective_email_change(state: State<'_, AppState>, code: String, email: String) -> AppResult<()> {
    let data = state.active_data()?;
    recovery::email_change(&state, &data.vault, &code, &email).await
}

#[crate::command]
pub async fn collective_email_change_confirm(state: State<'_, AppState>, code: String) -> AppResult<String> {
    let data = state.active_data()?;
    recovery::email_change_confirm(&state, &data.vault, &code).await
}

#[crate::command]
pub async fn collective_recovery_email(state: State<'_, AppState>) -> AppResult<Option<String>> {
    let data = state.active_data()?;
    recovery::recovery_email(&state, &data.vault).await
}

#[crate::command]
pub async fn collective_open_close(id: String) {
    open::close(&id);
}

#[crate::command]
pub async fn collective_open_descendants(id: String) -> AppResult<u64> {
    open::descendants(&id).await
}

#[crate::command]
pub async fn collective_open_delete(state: State<'_, AppState>, id: String) -> AppResult<u64> {
    open::delete(&state, &id).await
}

#[crate::command]
pub async fn collective_leave_sync<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, all: bool) -> AppResult<Vec<String>> {
    let profiles: Vec<String> = if all { state.open_runtimes().iter().map(|r| r.data.profile_id.clone()).collect() } else { vec![state.active_data()?.profile_id.clone()] };
    let syncing = collective::syncing_on_leave(&state, profiles);
    for profile in &syncing {
        collective::request(&app, profile);
    }
    Ok(syncing)
}

#[crate::command]
pub async fn collective_running(profiles: Vec<String>) -> Vec<String> {
    profiles.into_iter().filter(|p| collective::running(p)).collect()
}

#[crate::command]
pub async fn collective_server_get(state: State<'_, AppState>) -> AppResult<collective::server_setting::View> {
    Ok(collective::server_setting::view(&state))
}

#[crate::command]
pub async fn collective_server_test(url: String, version_only: Option<bool>) -> AppResult<collective::server_setting::Tested> {
    Ok(collective::server_setting::test(&url, version_only.unwrap_or(false)).await)
}

#[crate::command]
pub async fn collective_server_set(state: State<'_, AppState>, url: Option<String>) -> AppResult<collective::server_setting::View> {
    collective::server_setting::set(&state, url.as_deref(), now_ms())
}

#[crate::command]
pub async fn collective_packages() -> AppResult<PackagesView> {
    Ok(setup::packages().await?.into())
}

#[crate::command]
pub async fn collective_purchase(state: State<'_, AppState>, package: String, waive_withdrawal: bool, key: Option<String>) -> AppResult<PurchaseView> {
    let data = state.active_data()?;
    Ok(setup::purchase(&state, &data.vault, &package, waive_withdrawal, key.as_deref()).await?.into())
}

#[crate::command]
pub async fn collective_credit_key_finish<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<setup::KeyOutcome> {
    let data = state.active_data()?;
    let outcome = setup::finish_waiting_key(&state, &data.vault).await?;
    resume(&app, &state);
    Ok(outcome)
}

#[crate::command]
pub async fn collective_credit_key_drop(state: State<'_, AppState>) -> AppResult<()> {
    let data = state.active_data()?;
    setup::drop_waiting_key(&data.profile_id);
    Ok(())
}

#[crate::command]
pub async fn collective_open_purchase(id: String, package: String, waive_withdrawal: bool) -> AppResult<PurchaseView> {
    Ok(open::purchase(&id, &package, waive_withdrawal).await?.into())
}

#[crate::command]
pub async fn collective_purchase_status<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<PurchaseView> {
    let purchase = setup::purchase_status(&id).await?;
    if purchase.status == collective_protocol::api::PurchaseStatus::Paid {
        resume(&app, &state);
    }
    Ok(purchase.into())
}

#[crate::command]
pub async fn collective_simulate_payment<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, approve: bool, authenticated: bool) -> AppResult<PurchaseView> {
    let purchase = setup::simulate_payment(&id, approve, authenticated).await?;
    if purchase.status == collective_protocol::api::PurchaseStatus::Paid {
        resume(&app, &state);
    }
    Ok(purchase.into())
}

#[crate::command]
pub async fn collective_notices() -> AppResult<setup::Notices> {
    setup::notices().await
}

#[crate::command]
pub async fn collective_prices() -> AppResult<PricesView> {
    Ok(setup::prices().await?.into())
}

#[crate::command]
pub async fn collective_open_top_up(id: String, credits: i64) -> AppResult<BalanceView> {
    open::top_up(&id, credits).await
}

#[crate::command]
pub async fn collective_open_download<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<Profile> {
    let source = id.clone();
    let emitter = app.clone();
    open::download(&state, &id, move |done, total| {
        crate::alerts::emit_global(&emitter, DOWNLOAD_EVENT, Download { id: source.clone(), done, total });
    })
    .await
    .map_err(|e| match e {
        AppError::Cancelled(m) => AppError::Validation(m),
        other => other,
    })
}

#[crate::command]
pub async fn collective_search(state: State<'_, AppState>, request: collective_protocol::discovery::SearchRequest) -> AppResult<serde_json::Value> {
    let tenant = state.active_data()?;
    let result = crate::collective::discovery::search(&state, &tenant, &request).await?;
    Ok(crate::tools::collective::for_agent(&result, crate::i18n::current()))
}

#[crate::command]
pub async fn collective_inspect(state: State<'_, AppState>, ids: Vec<String>) -> AppResult<collective_protocol::discovery::Inspected> {
    let tenant = state.active_data()?;
    let mut ids: Vec<String> = ids.into_iter().map(|i| i.trim().to_lowercase()).filter(|i| crate::profiles::is_valid_id(i)).collect();
    ids.dedup();
    if ids.is_empty() || ids.len() > collective_protocol::discovery::MAX_INSPECT {
        return Err(crate::error::AppError::Validation(crate::t!("core.collective.search.bad_ids", max = collective_protocol::discovery::MAX_INSPECT)));
    }
    crate::collective::discovery::inspect(&state, &tenant, ids).await
}

#[crate::command]
pub async fn collective_payouts(state: State<'_, AppState>, offset: Option<u64>) -> AppResult<collective::payouts::PayoutsView> {
    let data = state.active_data()?;
    collective::payouts::list(&state, &data.vault, offset.unwrap_or(0)).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PayoutAccountView {
    pub status: &'static str,
    pub onboarding_url: Option<String>,
}

#[crate::command]
pub async fn collective_payout_account(state: State<'_, AppState>) -> AppResult<PayoutAccountView> {
    let data = state.active_data()?;
    let (status, onboarding_url) = collective::payouts::open_account(&state, &data.vault).await?;
    Ok(PayoutAccountView { status, onboarding_url })
}

#[crate::command]
pub async fn collective_simulate_payout_account(state: State<'_, AppState>, approve: bool) -> AppResult<PayoutAccountView> {
    let data = state.active_data()?;
    let status = collective::payouts::simulate_account(&state, &data.vault, approve).await?;
    Ok(PayoutAccountView { status, onboarding_url: None })
}

#[crate::command]
pub async fn collective_payout_quote(state: State<'_, AppState>, credits_micro: i64) -> AppResult<collective::payouts::QuoteView> {
    let data = state.active_data()?;
    collective::payouts::quote(&state, &data.vault, credits_micro).await
}

#[crate::command]
pub async fn collective_withdraw(state: State<'_, AppState>, credits_micro: i64, net_cents: i64) -> AppResult<collective::payouts::PayoutView> {
    let data = state.active_data()?;
    collective::payouts::withdraw(&state, &data.vault, credits_micro, net_cents).await
}

#[crate::command]
pub async fn collective_payout_status(state: State<'_, AppState>, id: String) -> AppResult<collective::payouts::PayoutView> {
    let data = state.active_data()?;
    collective::payouts::status(&state, &data.vault, &id).await
}

#[crate::command]
pub async fn collective_simulate_mature(state: State<'_, AppState>) -> AppResult<()> {
    let data = state.active_data()?;
    collective::payouts::simulate_mature(&state, &data.vault).await
}

#[crate::command]
pub async fn collective_simulate_payout(id: String, paid: bool) -> AppResult<()> {
    collective::payouts::simulate(&id, paid).await
}

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;
        use crate::caller::Caller;
        use crate::collective::testkit::{self, Sim};
        use tauri::Manager;

        #[tokio::test(flavor = "multi_thread")]
        async fn the_collective_commands_take_a_profile_from_no_key_to_a_synced_copy() {
            let _session = crate::collective::recovery::own_session().await;
            let sim = Sim::start().await;
            let p = testkit::profile("commands-collective");
            let app = p.app();
            let handle = app.handle().clone();
            let state = || app.state::<AppState>();
            let status = collective_status(Caller::current(), state()).await.unwrap();
            assert!(status.configured && !status.started && status.credit_key.is_none());
            assert!(collective_credits(Caller::current(), state(), None).await.unwrap().is_none());
            sim.fake.json("GET", collective_protocol::api::paths::BALANCE, serde_json::to_value(testkit::balance(20_000_000)).unwrap());
            sim.fake.json("GET", collective_protocol::api::paths::LEDGER, serde_json::json!({ "items": [], "next_offset": null, "total": 0, "page_size": 50 }));
            let used = collective_credit_key_use(Caller::current(), handle.clone(), state(), testkit::CREDIT_KEY.to_lowercase()).await.unwrap();
            assert_eq!(used.key, testkit::CREDIT_KEY);
            let credits = collective_credits(Caller::current(), state(), Some(0)).await.unwrap().unwrap();
            assert_eq!(credits.balance.available_micro, 20_000_000);
            assert!(collective_start(Caller::current(), handle.clone(), state(), "yanlış-şifre-1".into()).await.is_err(), "Cloud Sync starts only with the profile's password");
            let started = collective_start(Caller::current(), handle.clone(), state(), testkit::PASSWORD.into()).await.unwrap();
            assert!(started.started);
            let running = collective_sync_now(Caller::current(), handle.clone(), state()).await.unwrap();
            assert!(running.started);
            let started_at = std::time::Instant::now();
            while sim.copy(&p.id).generation == 0 || collective::running(&p.id) {
                assert!(started_at.elapsed() < std::time::Duration::from_secs(30), "the background sync never committed");
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
            collective_cancel_sync(Caller::current(), state()).await.unwrap();
            assert_eq!(collective_running(Caller::current(), vec![p.id.clone(), "x".into()]).await, Vec::<String>::new());
            let view = collective_server_get(Caller::current(), state()).await.unwrap();
            assert_eq!(view.locked_by_sync, ["Deniz Aksu"], "a syncing profile pins the server");
            assert!(collective_server_set(Caller::current(), state(), Some("https://other.example".into())).await.is_err());
            assert_eq!(collective_prices(Caller::current()).await.unwrap().reservation_micro_per_gb, testkit::prices().reservation_micro_per_gb);
            assert!(collective_server_test(Caller::current(), sim.fake.url.clone(), Some(true)).await.unwrap().ok);
            let card = collective_open(Caller::current(), p.id.clone(), testkit::PASSWORD.into(), None).await.unwrap();
            assert_eq!(card.name.as_deref(), Some("Deniz Aksu"));
            assert_eq!(collective_open_descendants(Caller::current(), p.id.clone()).await.unwrap(), 0);
            let purchase_id = "cd".repeat(16);
            let bought = serde_json::json!({ "id": purchase_id, "status": "pending", "package": { "id": "credits-500", "credits": 500, "price_cents": 4490, "currency": "USD" }, "checkout_url": null });
            let paid = serde_json::json!({ "id": purchase_id, "status": "paid", "package": { "id": "credits-500", "credits": 500, "price_cents": 4490, "currency": "USD" } });
            sim.fake.json("POST", "/v1/copies/{id}/purchases", bought.clone());
            sim.fake.json("POST", collective_protocol::api::paths::PURCHASES, bought.clone());
            sim.fake.json("GET", "/v1/purchases/{id}", paid.clone());
            sim.fake.json("POST", "/v1/dev/purchases/{id}/simulate", paid);
            sim.fake.json("POST", "/v1/copies/{id}/top-up", serde_json::to_value(testkit::balance(30_000_000)).unwrap());
            assert_eq!(collective_open_purchase(Caller::current(), p.id.clone(), "credits-500".into(), true).await.unwrap().id, purchase_id);
            assert_eq!(collective_open_top_up(Caller::current(), p.id.clone(), 10).await.unwrap().available_micro, 30_000_000);
            let gift = collective_protocol::gifts::gift_code_from_bytes([3u8; collective_protocol::gifts::GIFT_CODE_BYTES]);
            let gifted = serde_json::json!({ "credits_micro": 5_000_000, "balance": testkit::balance(35_000_000) });
            sim.fake.json("POST", "/v1/copies/{id}/gift-codes/redeem", gifted.clone());
            sim.fake.json("POST", collective_protocol::gifts::paths::REDEEM, gifted);
            let opened_gift = collective_open_gift_redeem(Caller::current(), p.id.clone(), gift.to_lowercase()).await.unwrap();
            assert_eq!((opened_gift.credits_micro, opened_gift.balance.available_micro), (5_000_000, 35_000_000), "an opened copy redeems on its own key with its token");
            let own_gift = collective_gift_redeem(Caller::current(), handle.clone(), state(), gift.clone(), None).await.unwrap();
            assert_eq!(serde_json::to_value(own_gift).unwrap(), serde_json::json!({ "creditsMicro": 5_000_000, "balance": serde_json::to_value(BalanceView::from(testkit::balance(35_000_000))).unwrap() }));
            assert!(collective_gift_redeem(Caller::current(), handle.clone(), state(), "BSG-NOPE".into(), None).await.is_err());
            assert_eq!(collective_purchase(Caller::current(), state(), "credits-500".into(), true, None).await.unwrap().id, purchase_id);
            let checked = collective_purchase_status(Caller::current(), handle.clone(), state(), purchase_id.clone()).await.unwrap();
            assert_eq!(serde_json::to_value(&checked).unwrap()["status"], "paid", "a paid purchase resumes a sync waiting for credits");
            collective_simulate_payment(Caller::current(), handle.clone(), state(), purchase_id.clone(), true, true).await.unwrap();
            let copy = collective_open_download(Caller::current(), handle.clone(), state(), p.id.clone()).await.unwrap();
            assert_ne!(copy.id, p.id, "the download arrives as a new profile");
            collective_open_close(Caller::current(), p.id.clone()).await;
            assert!(collective_open_descendants(Caller::current(), p.id.clone()).await.is_err());
            let left = collective_leave_sync(Caller::current(), handle.clone(), state(), false).await.unwrap();
            assert!(left.is_empty() || left.contains(&p.id));
            collective_recovery_finish(Caller::current()).await;
            collective_credit_key_drop(Caller::current(), state()).await.unwrap();
            assert!(collective_credit_key_finish(Caller::current(), handle.clone(), state()).await.is_err(), "no waiting key to finish");
            assert!(collective_purchase_status(Caller::current(), handle.clone(), state(), "bad".into()).await.is_err());
            assert!(collective_payout_status(Caller::current(), state(), "../x".into()).await.is_err());
            assert!(collective_simulate_payout(Caller::current(), "../x".into(), true).await.is_err());
            assert!(collective_inspect(Caller::current(), state(), vec!["bad".into()]).await.is_err());
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_key_recovery_email_and_payout_commands_pass_through_to_collective() {
            let _session = crate::collective::recovery::own_session().await;
            let fake = testkit::Fake::current().await;
            let p = testkit::profile("commands-wrappers");
            let app = p.app();
            let handle = app.handle().clone();
            let state = || app.state::<AppState>();
            use collective_protocol::api::paths;
            use serde_json::json;
            for (method, path, value) in [
                ("POST", paths::CREDIT_KEYS, json!({})),
                ("POST", paths::CREDIT_KEYS_VERIFY, json!({})),
                ("POST", paths::RECOVERY, json!({})),
                ("POST", paths::RECOVERY_VERIFY, json!({ "token": "t", "expires_at": 9 })),
                ("GET", paths::RECOVERY_KEYS, json!({ "keys": [] })),
                ("GET", paths::RECOVERY_COPIES, json!({ "copies": [] })),
                ("POST", paths::EMAIL_CHANGE_START, json!({})),
                ("POST", paths::EMAIL_CHANGE, json!({})),
                ("POST", paths::EMAIL_CHANGE_CONFIRM, json!({ "masked": "d•••@example.test" })),
                ("GET", paths::EMAIL_CHANGE, json!({ "masked": "d•••@example.test" })),
                ("GET", paths::PACKAGES, json!({ "packages": [], "checkout": "hosted" })),
                ("GET", collective_protocol::VERSION_PATH, json!({ "protocol": { "min": 1, "max": 99 } })),
                ("GET", paths::ANNOUNCEMENTS, json!({ "announcements": [] })),
                ("GET", collective_protocol::earnings::paths::PAYOUTS, json!({ "provider": "hosted", "account": { "status": "missing" }, "rate_micro_usd": 1, "items": [], "total": 0, "next_offset": null })),
                ("POST", collective_protocol::earnings::paths::ACCOUNT, json!({ "status": "pending" })),
                ("POST", collective_protocol::earnings::paths::SIMULATE_ACCOUNT, json!({ "status": "ready" })),
                ("POST", collective_protocol::earnings::paths::QUOTE, json!({ "credits_micro": 1, "rate_micro_usd": 1, "gross_cents": 1, "fee_cents": 0, "net_cents": 1, "expires_at": 9 })),
                ("GET", paths::BALANCE, serde_json::to_value(testkit::balance(1)).unwrap()),
            ] {
                fake.json(method, path, value);
            }
            collective_credit_key_new(Caller::current(), state(), "a@example.test".into()).await.unwrap();
            let made = collective_credit_key_verify(Caller::current(), handle.clone(), state(), "123456".into()).await.unwrap();
            assert!(!made.waiting);
            collective_recovery_start(Caller::current(), "a@example.test".into()).await.unwrap();
            collective_recovery_verify(Caller::current(), "a@example.test".into(), "1".into()).await.unwrap();
            assert!(collective_recovery_keys(Caller::current(), state()).await.unwrap().is_empty());
            assert!(collective_recovery_copies(Caller::current()).await.unwrap().is_empty());
            assert!(collective_recovery_reveal(Caller::current(), "x".into()).await.unwrap().is_empty());
            assert!(collective_recovery_use(Caller::current(), handle.clone(), state(), "none".into()).await.is_err());
            assert!(collective_recovery_rotate(Caller::current(), handle.clone(), state(), "none".into()).await.is_err());
            collective_email_change_start(Caller::current(), state()).await.unwrap();
            collective_email_change(Caller::current(), state(), "1".into(), "b@example.test".into()).await.unwrap();
            assert_eq!(collective_email_change_confirm(Caller::current(), state(), "2".into()).await.unwrap(), "d•••@example.test");
            assert_eq!(collective_recovery_email(Caller::current(), state()).await.unwrap().as_deref(), Some("d•••@example.test"));
            assert!(collective_packages(Caller::current()).await.unwrap().packages.is_empty());
            assert!(collective_notices(Caller::current()).await.unwrap().announcements.is_empty());
            assert_eq!(collective_payouts(Caller::current(), state(), None).await.unwrap().account, "missing");
            assert_eq!(collective_payout_account(Caller::current(), state()).await.unwrap().status, "pending");
            assert_eq!(collective_simulate_payout_account(Caller::current(), state(), true).await.unwrap().status, "ready");
            assert_eq!(collective_payout_quote(Caller::current(), state(), 1).await.unwrap().net_cents, 1);
            assert!(collective_withdraw(Caller::current(), state(), 1, 1).await.is_err());
            assert!(collective_simulate_mature(Caller::current(), state()).await.is_err());
            assert!(collective_open_delete(Caller::current(), state(), "f".repeat(32)).await.is_err(), "no open session, nothing to delete");
            assert!(collective_search(Caller::current(), state(), serde_json::from_value(json!({ "criteria": ["Rust"], "rank": [], "online": false, "page": 0 })).unwrap()).await.is_err(), "search needs Cloud Sync");
            let before = fake.all().len();
            assert!(collective_inspect(Caller::current(), state(), vec!["bad".into(), "  ".into()]).await.is_err());
            assert_eq!(fake.all().len(), before, "nothing malformed is asked of Collective");
        }
    }
}
