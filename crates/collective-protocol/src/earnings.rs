use serde::{Deserialize, Serialize};

use crate::api::{Checkout, MICRO_PER_CREDIT};
use crate::rules::RULES;

pub const BLOCK_MS: i64 = RULES.earning_block_ms();
pub const PAYOUT_MICRO_USD_PER_CREDIT: i64 = RULES.payout_micro_usd_per_credit;
pub const QUOTE_MS: i64 = RULES.quote_ms();
pub const PAYOUT_PAGE: u64 = 20;

pub mod paths {
    pub const ACCOUNT: &str = "/v1/payouts/account";
    pub const QUOTE: &str = "/v1/payouts/quote";
    pub const PAYOUTS: &str = "/v1/payouts";
    pub const WEBHOOK: &str = "/v1/payouts/webhook";
    pub const SIMULATE_ACCOUNT: &str = "/v1/dev/payouts/account/simulate";
    pub const SIMULATE_MATURE: &str = "/v1/dev/earnings/mature";

    pub fn payout(id: &str) -> String {
        format!("{PAYOUTS}/{id}")
    }

    pub fn simulate_payout(id: &str) -> String {
        format!("/v1/dev/payouts/{id}/simulate")
    }

    pub fn simulate_chargeback(purchase: &str) -> String {
        format!("/v1/dev/purchases/{purchase}/chargeback")
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AccountStatus {
    Missing,
    Pending,
    Ready,
    Declined,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct PayoutAccount {
    pub status: AccountStatus,
    #[serde(default)]
    pub onboarding_url: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct QuoteRequest {
    pub credits_micro: i64,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Quote {
    pub credits_micro: i64,
    pub rate_micro_usd: i64,
    pub gross_cents: i64,
    pub fee_cents: i64,
    pub net_cents: i64,
    pub expires_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Withdraw {
    pub credits_micro: i64,
    pub net_cents: i64,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PayoutStatus {
    Requested,
    Rejected,
    Pending,
    Paid,
    Failed,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Payout {
    pub id: String,
    pub credits_micro: i64,
    pub gross_cents: i64,
    pub fee_cents: i64,
    pub net_cents: i64,
    pub status: PayoutStatus,
    pub created_at: i64,
    #[serde(default)]
    pub completed_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Payouts {
    #[serde(default = "unknown_provider")]
    pub provider: Checkout,
    pub account: PayoutAccount,
    pub rate_micro_usd: i64,
    pub items: Vec<Payout>,
    pub total: u64,
    pub next_offset: Option<u64>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct SimulatePayout {
    pub paid: bool,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct Split {
    pub purchased_micro: i64,
    pub withdrawable_micro: i64,
    pub blocked_micro: i64,
}

fn unknown_provider() -> Checkout {
    Checkout::Unknown
}

pub fn split(credits_micro: i64, mature_micro: i64, blocked_micro: i64) -> Split {
    let (mut purchased, mut withdrawable, mut blocked) = (credits_micro, mature_micro, blocked_micro);
    if withdrawable < 0 {
        purchased += withdrawable;
        withdrawable = 0;
    }
    if blocked < 0 {
        purchased += blocked;
        blocked = 0;
    }
    if purchased < 0 {
        let taken = withdrawable.min(-purchased);
        withdrawable -= taken;
        purchased += taken;
    }
    if purchased < 0 {
        let taken = blocked.min(-purchased);
        blocked -= taken;
        purchased += taken;
    }
    Split { purchased_micro: purchased, withdrawable_micro: withdrawable, blocked_micro: blocked }
}

pub fn gross_cents(credits_micro: i64, rate_micro_usd: i64) -> i64 {
    ((credits_micro as i128 * rate_micro_usd as i128) / (MICRO_PER_CREDIT as i128 * 10_000)) as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    const C: i64 = MICRO_PER_CREDIT;

    #[test]
    fn spending_takes_purchased_credits_first_then_withdrawable_then_blocked_earnings() {
        assert_eq!(split(100 * C, 50 * C, 30 * C), Split { purchased_micro: 100 * C, withdrawable_micro: 50 * C, blocked_micro: 30 * C });
        assert_eq!(split(-20 * C, 50 * C, 30 * C), Split { purchased_micro: 0, withdrawable_micro: 30 * C, blocked_micro: 30 * C }, "purchased credits ran out, so withdrawable earnings pay next");
        assert_eq!(split(-70 * C, 50 * C, 30 * C), Split { purchased_micro: 0, withdrawable_micro: 0, blocked_micro: 10 * C }, "blocked earnings go last");
        assert_eq!(split(-90 * C, 50 * C, 30 * C), Split { purchased_micro: -10 * C, withdrawable_micro: 0, blocked_micro: 0 }, "what nothing covers is a debt");
        assert_eq!(split(10 * C, -15 * C, 30 * C), Split { purchased_micro: 0, withdrawable_micro: 0, blocked_micro: 25 * C }, "a clawback beyond what was withdrawable is paid like any spending");
    }

    #[test]
    fn a_credit_withdraws_at_seven_cents_rounded_down() {
        assert_eq!(gross_cents(1000 * C, PAYOUT_MICRO_USD_PER_CREDIT), 7000);
        assert_eq!(gross_cents(C / 2, PAYOUT_MICRO_USD_PER_CREDIT), 3);
        assert_eq!(gross_cents(0, PAYOUT_MICRO_USD_PER_CREDIT), 0);
    }

    #[test]
    fn payouts_travel_in_a_stable_shape() {
        assert_eq!(serde_json::to_value(AccountStatus::Ready).unwrap(), serde_json::json!("ready"));
        assert_eq!(serde_json::from_value::<PayoutStatus>(serde_json::json!("returned_later")).unwrap(), PayoutStatus::Unknown);
        assert_eq!(paths::simulate_chargeback("p1"), "/v1/dev/purchases/p1/chargeback");
    }
}
