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
    let _: () = Client::new()?.json(Method::POST, &paths::simulate_payout(id), &[], Some(&SimulatePayout { paid })).await.map_err(failure)?;
    Ok(())
}
