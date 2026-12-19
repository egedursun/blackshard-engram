use collective_protocol::api::{Checkout, SimulatePayment, CREDIT_KEY_HEADER};
use collective_protocol::earnings::{paths, AccountStatus, Payout, PayoutAccount, PayoutStatus, Payouts, Quote, QuoteRequest, SimulatePayout, Withdraw};
use collective_protocol::ErrorCode;
use reqwest::Method;
use serde::Serialize;

use super::client::{Client, Fail};
use super::keys;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::vault::Vault;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PayoutView {
    pub id: String,
    pub credits_micro: i64,
    pub gross_cents: i64,
    pub fee_cents: i64,
    pub net_cents: i64,
    pub status: &'static str,
    pub created_at: i64,
    pub completed_at: Option<i64>,
    pub reason: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PayoutsView {
    pub provider: &'static str,
    pub account: &'static str,
    pub onboarding_url: Option<String>,
    pub rate_micro_usd: i64,
    pub items: Vec<PayoutView>,
    pub total: u64,
    pub next_offset: Option<u64>,
    pub page_size: u64,
}

#[derive(Serialize, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub struct QuoteView {
    pub credits_micro: i64,
    pub rate_micro_usd: i64,
    pub gross_cents: i64,
    pub fee_cents: i64,
    pub net_cents: i64,
    pub expires_at: i64,
}

fn account_name(status: AccountStatus) -> &'static str {
    match status {
        AccountStatus::Pending => "pending",
        AccountStatus::Ready => "ready",
        AccountStatus::Declined => "declined",
        AccountStatus::Missing | AccountStatus::Unknown => "missing",
    }
}

fn provider_name(provider: Checkout) -> &'static str {
    match provider {
        Checkout::Simulated => "simulated",
        Checkout::Hosted => "hosted",
        Checkout::Unavailable => "unavailable",
        Checkout::Internal => "internal",
        Checkout::Unknown => "unknown",
    }
}

fn status_name(status: PayoutStatus) -> &'static str {
    match status {
        PayoutStatus::Requested => "requested",
        PayoutStatus::Rejected => "rejected",
        PayoutStatus::Pending => "pending",
        PayoutStatus::Paid => "paid",
        PayoutStatus::Failed => "failed",
        PayoutStatus::Unknown => "unknown",
    }
}

impl From<Payout> for PayoutView {
    fn from(p: Payout) -> Self {
        Self { id: p.id, credits_micro: p.credits_micro, gross_cents: p.gross_cents, fee_cents: p.fee_cents, net_cents: p.net_cents, status: status_name(p.status), created_at: p.created_at, completed_at: p.completed_at, reason: p.reason }
    }
}

impl From<Quote> for QuoteView {
    fn from(q: Quote) -> Self {
        Self { credits_micro: q.credits_micro, rate_micro_usd: q.rate_micro_usd, gross_cents: q.gross_cents, fee_cents: q.fee_cents, net_cents: q.net_cents, expires_at: q.expires_at }
    }
}

fn failure(fail: Fail) -> AppError {
    let key = match &fail {
        Fail::Api(body) => match body.code {
            ErrorCode::PaymentsUnavailable => "core.collective.payouts.unavailable",
            ErrorCode::InsufficientEarnings => "core.collective.payouts.insufficient",
            ErrorCode::PayoutAccountMissing => "core.collective.payouts.account_missing",
            ErrorCode::PayoutBelowFee => "core.collective.payouts.below_fee",
            ErrorCode::PriceChanged => "core.collective.payouts.quote_changed",
            ErrorCode::NotPermitted => "core.collective.payouts.not_permitted",
            _ => "",
        },
        Fail::App(_) => "",
    };
    if key.is_empty() {
        AppError::from(fail)
    } else {
        AppError::Validation(crate::i18n::t(key))
    }
}

fn key(state: &AppState, vault: &Vault) -> AppResult<String> {
    keys::load(state, vault)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.no_credit_key")))
}

pub async fn list(state: &AppState, vault: &Vault, offset: u64) -> AppResult<PayoutsView> {
    let key = key(state, vault)?;
    let got: Payouts = Client::new()?.json::<(), _>(Method::GET, &format!("{}?offset={offset}", paths::PAYOUTS), &[(CREDIT_KEY_HEADER, &key)], None).await.map_err(failure)?;
    Ok(PayoutsView { provider: provider_name(got.provider), account: account_name(got.account.status), onboarding_url: got.account.onboarding_url, rate_micro_usd: got.rate_micro_usd, items: got.items.into_iter().map(Into::into).collect(), total: got.total, next_offset: got.next_offset, page_size: collective_protocol::earnings::PAYOUT_PAGE })
}

pub async fn open_account(state: &AppState, vault: &Vault) -> AppResult<(&'static str, Option<String>)> {
    let key = key(state, vault)?;
    let got: PayoutAccount = Client::new()?.json::<(), _>(Method::POST, paths::ACCOUNT, &[(CREDIT_KEY_HEADER, &key)], None).await.map_err(failure)?;
    Ok((account_name(got.status), got.onboarding_url))
}

pub async fn simulate_account(state: &AppState, vault: &Vault, approve: bool) -> AppResult<&'static str> {
    let key = key(state, vault)?;
    let got: PayoutAccount = Client::new()?.json(Method::POST, paths::SIMULATE_ACCOUNT, &[(CREDIT_KEY_HEADER, &key)], Some(&SimulatePayment { approve })).await.map_err(failure)?;
    Ok(account_name(got.status))
}

pub async fn quote(state: &AppState, vault: &Vault, credits_micro: i64) -> AppResult<QuoteView> {
    let key = key(state, vault)?;
    let got: Quote = Client::new()?.json(Method::POST, paths::QUOTE, &[(CREDIT_KEY_HEADER, &key)], Some(&QuoteRequest { credits_micro })).await.map_err(failure)?;
    Ok(got.into())
}

pub async fn withdraw(state: &AppState, vault: &Vault, credits_micro: i64, net_cents: i64) -> AppResult<PayoutView> {
    let key = key(state, vault)?;
    let got: Payout = Client::new()?.json(Method::POST, paths::PAYOUTS, &[(CREDIT_KEY_HEADER, &key)], Some(&Withdraw { credits_micro, net_cents })).await.map_err(failure)?;
    Ok(got.into())
}

pub async fn status(state: &AppState, vault: &Vault, id: &str) -> AppResult<PayoutView> {
    super::client::record_id(id)?;
    let key = key(state, vault)?;
    let got: Payout = Client::new()?.json::<(), _>(Method::GET, &paths::payout(id), &[(CREDIT_KEY_HEADER, &key)], None).await.map_err(failure)?;
    Ok(got.into())
}

pub async fn simulate_mature(state: &AppState, vault: &Vault) -> AppResult<()> {
    let key = key(state, vault)?;
    let _: () = Client::new()?.json::<(), _>(Method::POST, paths::SIMULATE_MATURE, &[(CREDIT_KEY_HEADER, &key)], None).await.map_err(failure)?;
    Ok(())
}

pub async fn simulate(id: &str, paid: bool) -> AppResult<()> {
    super::client::record_id(id)?;
    let _: () = Client::new()?.json(Method::POST, &paths::simulate_payout(id), &[], Some(&SimulatePayout { paid })).await.map_err(failure)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_payout_state_has_a_name_the_interface_knows() {
        assert_eq!([AccountStatus::Missing, AccountStatus::Pending, AccountStatus::Ready, AccountStatus::Declined, AccountStatus::Unknown].map(account_name), ["missing", "pending", "ready", "declined", "missing"]);
        assert_eq!([Checkout::Simulated, Checkout::Hosted, Checkout::Unavailable, Checkout::Internal, Checkout::Unknown].map(provider_name), ["simulated", "hosted", "unavailable", "internal", "unknown"]);
        assert_eq!([PayoutStatus::Requested, PayoutStatus::Rejected, PayoutStatus::Pending, PayoutStatus::Paid, PayoutStatus::Failed, PayoutStatus::Unknown].map(status_name), ["requested", "rejected", "pending", "paid", "failed", "unknown"]);
    }

    #[test]
    fn payout_refusals_read_as_their_own_message() {
        crate::i18n::within(crate::i18n::Lang::En, || {
            for (code, key) in [(ErrorCode::PaymentsUnavailable, "core.collective.payouts.unavailable"), (ErrorCode::InsufficientEarnings, "core.collective.payouts.insufficient"), (ErrorCode::PayoutAccountMissing, "core.collective.payouts.account_missing"), (ErrorCode::PayoutBelowFee, "core.collective.payouts.below_fee"), (ErrorCode::PriceChanged, "core.collective.payouts.quote_changed"), (ErrorCode::NotPermitted, "core.collective.payouts.not_permitted")] {
                assert_eq!(failure(Fail::Api(collective_protocol::ErrorBody::new(code))).to_string(), crate::i18n::t(key));
                assert!(!crate::i18n::t(key).starts_with("core."), "{key} is translated");
            }
            assert_eq!(failure(Fail::Api(collective_protocol::ErrorBody::new(ErrorCode::WrongCode))).to_string(), crate::t!("core.collective.errors.wrong_code"));
        });
    }

    mod integration {
        use super::*;
        use crate::collective::testkit::{self, Fake};
        use serde_json::json;

        fn payout(id: &str, status: &str) -> serde_json::Value {
            json!({ "id": id, "credits_micro": 5_000_000, "gross_cents": 450, "fee_cents": 30, "net_cents": 420, "status": status, "created_at": 10, "completed_at": null })
        }

        #[tokio::test]
        async fn earnings_go_out_through_the_credit_key_and_ids_never_leave_the_path() {
            let fake = Fake::current().await;
            let p = testkit::profile("payouts");
            assert!(list(&p.state, &p.data.vault, 0).await.is_err(), "no credit key, nothing to list");
            testkit::started(&p);
            let id = "ab".repeat(16);
            fake.json("GET", paths::PAYOUTS, json!({ "provider": "hosted", "account": { "status": "ready", "onboarding_url": null }, "rate_micro_usd": 900_000, "items": [payout(&id, "paid")], "total": 1, "next_offset": null }));
            let listed = list(&p.state, &p.data.vault, 50).await.unwrap();
            assert_eq!((listed.provider, listed.account, listed.items[0].status, listed.total), ("hosted", "ready", "paid", 1));
            let asked = fake.seen("GET", paths::PAYOUTS);
            assert_eq!(asked[0].query, "offset=50");
            assert_eq!(asked[0].header(CREDIT_KEY_HEADER).as_deref(), Some(testkit::CREDIT_KEY));

            fake.json("POST", paths::ACCOUNT, json!({ "status": "pending", "onboarding_url": "https://pay.example/onboard" }));
            assert_eq!(open_account(&p.state, &p.data.vault).await.unwrap(), ("pending", Some("https://pay.example/onboard".into())));
            fake.json("POST", paths::SIMULATE_ACCOUNT, json!({ "status": "declined" }));
            assert_eq!(simulate_account(&p.state, &p.data.vault, false).await.unwrap(), "declined");
            assert_eq!(fake.seen("POST", paths::SIMULATE_ACCOUNT)[0].json(), json!({ "approve": false }));

            fake.json("POST", paths::QUOTE, json!({ "credits_micro": 5_000_000, "rate_micro_usd": 900_000, "gross_cents": 450, "fee_cents": 30, "net_cents": 420, "expires_at": 99 }));
            assert_eq!(quote(&p.state, &p.data.vault, 5_000_000).await.unwrap().net_cents, 420);
            fake.fail("POST", paths::PAYOUTS, 409, ErrorCode::PriceChanged);
            assert_eq!(withdraw(&p.state, &p.data.vault, 5_000_000, 421).await.unwrap_err().to_string(), crate::t!("core.collective.payouts.quote_changed"));
            fake.json("POST", paths::PAYOUTS, payout(&id, "requested"));
            assert_eq!(withdraw(&p.state, &p.data.vault, 5_000_000, 420).await.unwrap().status, "requested");
            assert_eq!(fake.seen("POST", paths::PAYOUTS).last().unwrap().json(), json!({ "credits_micro": 5_000_000, "net_cents": 420 }));

            fake.json("GET", "/v1/payouts/{id}", payout(&id, "pending"));
            assert_eq!(status(&p.state, &p.data.vault, &id).await.unwrap().status, "pending");
            for bad in ["../credit-keys/balance", "", &"g".repeat(32)] {
                assert!(status(&p.state, &p.data.vault, bad).await.is_err(), "{bad}");
                assert!(simulate(bad, true).await.is_err(), "{bad}");
            }
            assert_eq!(fake.seen("GET", "/v1/payouts/{id}").len(), 1, "a malformed id never reaches the server");
            fake.json("POST", "/v1/dev/payouts/{id}/simulate", serde_json::Value::Null);
            simulate(&id, true).await.unwrap();
            fake.on("POST", collective_protocol::earnings::paths::SIMULATE_MATURE, |_| (200, Vec::new()));
            simulate_mature(&p.state, &p.data.vault).await.unwrap();
        }
    }
}
