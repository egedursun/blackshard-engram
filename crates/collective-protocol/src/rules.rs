use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rules {
    pub owner_share_percent: i64,
    pub earning_block_days: i64,
    pub payout_micro_usd_per_credit: i64,
    pub reply_traffic_hold_credits: i64,
    pub price_step_hundredths: i64,
    pub balance_grace_days: i64,
    pub days_per_billing_month: i64,
    pub storage_credits_per_gb_month: i64,
    pub server_share_credits_per_month: i64,
    pub traffic_credits_per_gb: i64,
    pub storage_reservation_credits_per_gb: i64,
    pub index_credits_per_gb_month: i64,
    pub index_reservation_credits_per_gb: i64,
    pub rating_window_months: i64,
    pub rating_window_days: i64,
    pub rating_min: i64,
    pub rating_max: i64,
    pub rating_history_months: i64,
    pub search_per_minute: i64,
    pub stale_after_days: i64,
    pub results_per_page: i64,
    pub top_docs: i64,
    pub max_inspect: i64,
    pub max_criteria: i64,
    pub max_rank_terms: i64,
    pub max_message_mb: i64,
    pub queue_per_engram: i64,
    pub queue_total: i64,
    pub queue_ttl_hours: i64,
    pub max_queue_ttl_days: i64,
    pub max_queue: i64,
    pub max_specters: i64,
    pub max_custom: i64,
    pub description_min_chars: i64,
    pub description_max_chars: i64,
    pub lock_free_attempts: i64,
    pub lock_base_seconds: i64,
    pub lock_max_minutes: i64,
    pub code_minutes: i64,
    pub quote_minutes: i64,
    pub name_max_chars: i64,
    pub specter_name_max_chars: i64,
    pub max_quotes: i64,
    pub offer_valid_days: i64,
    pub offer_deadline_factor: i64,
    pub offer_max_delivery_days: i64,
    pub room_max_people: i64,
}

pub const RULES: Rules = Rules {
    owner_share_percent: 80,
    earning_block_days: 30,
    payout_micro_usd_per_credit: 70_000,
    reply_traffic_hold_credits: 1,
    price_step_hundredths: 1,
    balance_grace_days: 90,
    days_per_billing_month: 30,
    storage_credits_per_gb_month: 1,
    server_share_credits_per_month: 30,
    traffic_credits_per_gb: 4,
    storage_reservation_credits_per_gb: 3,
    index_credits_per_gb_month: 4,
    index_reservation_credits_per_gb: 12,
    rating_window_months: 6,
    rating_window_days: 183,
    rating_min: 1,
    rating_max: 5,
    rating_history_months: 12,
    search_per_minute: 100,
    stale_after_days: 30,
    results_per_page: 10,
    top_docs: 10_000,
    max_inspect: 10,
    max_criteria: 8,
    max_rank_terms: 16,
    max_message_mb: 250,
    queue_per_engram: 10,
    queue_total: 100,
    queue_ttl_hours: 24,
    max_queue_ttl_days: 30,
    max_queue: 1000,
    max_specters: 20,
    max_custom: 16,
    description_min_chars: 100,
    description_max_chars: 300,
    lock_free_attempts: 5,
    lock_base_seconds: 30,
    lock_max_minutes: 15,
    code_minutes: 15,
    quote_minutes: 10,
    name_max_chars: 40,
    specter_name_max_chars: 64,
    max_quotes: 3,
    offer_valid_days: 7,
    offer_deadline_factor: 2,
    offer_max_delivery_days: 365,
    room_max_people: 10,
};

pub const SECOND_MS: i64 = 1000;
pub const MINUTE_MS: i64 = 60 * SECOND_MS;
pub const HOUR_MS: i64 = 60 * MINUTE_MS;
pub const DAY_MS: i64 = 24 * HOUR_MS;
pub const MIB: u64 = 1024 * 1024;

impl Rules {
    pub const fn commission_percent(&self) -> i64 {
        100 - self.owner_share_percent
    }

    pub const fn earning_block_ms(&self) -> i64 {
        self.earning_block_days * DAY_MS
    }

    pub const fn rating_window_ms(&self) -> i64 {
        self.rating_window_days * DAY_MS
    }

    pub const fn stale_after_ms(&self) -> i64 {
        self.stale_after_days * DAY_MS
    }

    pub const fn balance_grace_ms(&self) -> i64 {
        self.balance_grace_days * DAY_MS
    }

    pub const fn max_message_bytes(&self) -> u64 {
        self.max_message_mb as u64 * MIB
    }

    pub const fn lock_base_ms(&self) -> i64 {
        self.lock_base_seconds * SECOND_MS
    }

    pub const fn lock_max_ms(&self) -> i64 {
        self.lock_max_minutes * MINUTE_MS
    }

    pub const fn code_ms(&self) -> i64 {
        self.code_minutes * MINUTE_MS
    }

    pub const fn quote_ms(&self) -> i64 {
        self.quote_minutes * MINUTE_MS
    }

    pub fn fingerprint(&self) -> String {
        hex::encode(Sha256::digest(serde_json::to_vec(self).unwrap_or_default()))
    }
}

pub fn fingerprint() -> &'static str {
    static FINGERPRINT: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    FINGERPRINT.get_or_init(|| RULES.fingerprint())
}

const CHEAPEST_NET_MICRO_USD_PER_CREDIT: i64 = 70_952;

const _: () = {
    assert!(RULES.owner_share_percent > 0 && RULES.owner_share_percent < 100);
    assert!(RULES.rating_window_days >= RULES.rating_window_months * 30 && RULES.rating_window_days <= RULES.rating_window_months * 31);
    assert!(RULES.rating_min >= 1 && RULES.rating_min < RULES.rating_max);
    assert!(RULES.max_custom < RULES.max_specters);
    assert!(RULES.description_min_chars < RULES.description_max_chars);
    assert!(RULES.queue_per_engram <= RULES.queue_total && RULES.queue_total <= RULES.max_queue);
    assert!(RULES.queue_ttl_hours <= RULES.max_queue_ttl_days * 24);
    assert!(RULES.room_max_people >= 3 && RULES.room_max_people - 1 <= RULES.max_inspect);
    assert!(RULES.offer_valid_days > 0 && RULES.offer_deadline_factor >= 1 && RULES.offer_max_delivery_days > 0);
    assert!(RULES.payout_micro_usd_per_credit * RULES.owner_share_percent <= CHEAPEST_NET_MICRO_USD_PER_CREDIT * 100);
    assert!(RULES.price_step_hundredths > 0 && RULES.reply_traffic_hold_credits > 0);
    assert!(RULES.max_message_mb * RULES.traffic_credits_per_gb <= RULES.reply_traffic_hold_credits * 1024);
    assert!(RULES.storage_reservation_credits_per_gb * RULES.days_per_billing_month == RULES.storage_credits_per_gb_month * RULES.balance_grace_days);
    assert!(RULES.index_reservation_credits_per_gb * RULES.days_per_billing_month == RULES.index_credits_per_gb_month * RULES.balance_grace_days);
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_rules_have_one_stable_fingerprint() {
        assert_eq!(RULES.commission_percent() + RULES.owner_share_percent, 100);
        assert_eq!(RULES.fingerprint().len(), 64);
        assert_eq!(RULES.fingerprint(), RULES.fingerprint());
        let changed = Rules { earning_block_days: RULES.earning_block_days + 1, ..RULES };
        assert_ne!(changed.fingerprint(), RULES.fingerprint(), "any change to a rule changes the fingerprint");
    }

    const TECHNICAL: [&str; 30] = ["GF32_POLYNOMIAL", "GIFT_CODE_CHARS", "GIFT_CODE_GROUP", "GIFT_CODE_BYTES", "GIFT_CODE_HINT", "OFFERS_SINCE", "ROOMS_SINCE", "GRANT_PROOF_WINDOW_MINUTES", "ED25519_PEER_PREFIX", "SEED", "SCALE", "MICRO_PER_CREDIT", "CREDIT_KEY_GROUPS", "CREDIT_KEY_GROUP", "PROTOCOL", "MAX_EXPRESSION_CHARS", "MAX_PLAN_DOCS", "MAX_DOC_BATCH_BYTES", "MAX_CONTENT_CHARS", "MAX_CARD_CHARS", "MAX_MODEL_CHARS", "PAYOUT_PAGE", "MAX_SKEW_SECS", "MAX_CALLERS", "MAX_CHUNK_BYTES", "MAX_PROFILE_PHOTO_BYTES", "PART_BYTES", "RELAY_TCP_PORT", "RELAY_UDP_PORT", "TURN_PORT"];

    #[test]
    fn the_contract_keeps_its_business_numbers_in_the_rules() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut found = Vec::new();
        for entry in std::fs::read_dir(dir).unwrap().flatten() {
            let path = entry.path();
            if path.file_name().is_some_and(|n| n == "rules.rs") {
                continue;
            }
            let text = std::fs::read_to_string(&path).unwrap();
            for (n, line) in text.lines().enumerate() {
                let Some(rest) = line.trim().strip_prefix("pub const ").or_else(|| line.trim().strip_prefix("const ")) else { continue };
                let name: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
                let value = rest.split_once('=').map(|(_, v)| v).unwrap_or("");
                let literal = value.char_indices().any(|(i, c)| c.is_ascii_digit() && !value[..i].chars().last().is_some_and(|p| p.is_ascii_alphanumeric() || p == '_'));
                if literal && !value.contains("RULES") && !value.contains('"') && !TECHNICAL.contains(&name.as_str()) && name.chars().all(|c| !c.is_ascii_lowercase()) {
                    found.push(format!("{}:{}: {}", path.display(), n + 1, line.trim()));
                }
            }
        }
        assert!(found.is_empty(), "a business number belongs in RULES; a technical one goes in TECHNICAL:\n{}", found.join("\n"));
    }
}

