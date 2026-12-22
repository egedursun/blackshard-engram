use serde::{Deserialize, Serialize};

use crate::rules::{DAY_MS, HOUR_MS, RULES};

pub const OFFERS_SINCE: u32 = 3;
pub const VALID_MS: i64 = RULES.offer_valid_days * DAY_MS;
pub const MAX_DELIVERY_HOURS: u32 = (RULES.offer_max_delivery_days * 24) as u32;
pub const DEADLINE_FACTOR: i64 = RULES.offer_deadline_factor;
pub const FILE_KIND: &str = "offer";
pub const FILE_NAME: &str = "offer.json";
pub const FILE_MIME: &str = "application/json";

pub mod paths {
    pub const OFFERS: &str = "/v1/offers";

    pub fn accept(id: &str) -> String {
        format!("{OFFERS}/{id}/accept")
    }

    pub fn decline(id: &str) -> String {
        format!("{OFFERS}/{id}/decline")
    }

    pub fn withdraw(id: &str) -> String {
        format!("{OFFERS}/{id}/withdraw")
    }

    pub fn deliver(id: &str) -> String {
        format!("{OFFERS}/{id}/deliver")
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum OfferState {
    Open,
    Accepted,
    Delivered,
    Declined,
    Withdrawn,
    Expired,
    Refunded,
    Abandoned,
    #[serde(other)]
    Unknown,
}

impl OfferState {
    pub fn is_live(self) -> bool {
        matches!(self, Self::Open | Self::Accepted)
    }

    pub fn is_final(self) -> bool {
        !self.is_live() && self != Self::Unknown
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum OfferCause {
    Expired,
    Superseded,
    Declined,
    Withdrawn,
    Delivered,
    Cancelled,
    OwnerDropped,
    Blocked,
    Paused,
    BlockedOrPaused,
    SpecterUnavailable,
    CopyDeleted,
    WorkspaceOff,
    #[serde(other)]
    Unknown,
}

pub fn deadline_of(accepted_at: i64, delivery_hours: u32) -> i64 {
    accepted_at + i64::from(delivery_hours) * HOUR_MS * DEADLINE_FACTOR
}

pub fn expiry_of(created_at: i64) -> i64 {
    created_at + VALID_MS
}

pub fn sound_delivery(hours: u32) -> bool {
    (1..=MAX_DELIVERY_HOURS).contains(&hours)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct OfferMake {
    pub id: String,
    pub conversation: String,
    pub caller: String,
    pub specters: Vec<String>,
    pub price_micro: i64,
    pub delivery_hours: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Offer {
    pub id: String,
    pub conversation: String,
    pub owner: String,
    pub caller: String,
    pub specters: Vec<String>,
    pub price_micro: i64,
    pub delivery_hours: u32,
    pub state: OfferState,
    pub created_at: i64,
    pub expires_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accepted_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deadline_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accept_message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delivered_message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delivered_reply: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accepted_by: Option<crate::conversations::SentBy>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cause: Option<OfferCause>,
    pub updated_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct OfferAccept {
    pub price_micro: i64,
    pub delivery_hours: u32,
    #[serde(default)]
    pub by: crate::conversations::SentBy,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct OfferAccepted {
    pub held_micro: i64,
    pub deadline_at: i64,
    pub message: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct OfferDeliver {
    pub message: String,
    pub reply: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
pub struct Offers {
    pub offers: Vec<Offer>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct OfferLetter {
    pub id: String,
    pub spec: String,
    pub price_micro: i64,
    pub delivery_hours: u32,
    pub expires_at: i64,
}

impl OfferLetter {
    pub fn is_sound(&self) -> bool {
        crate::conversations::is_hex_id(&self.id) && !self.spec.trim().is_empty() && self.price_micro > 0 && sound_delivery(self.delivery_hours)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_offer_reads_flat_and_old_states_fall_back_to_unknown() {
        let offer = Offer {
            id: "a".repeat(32),
            conversation: "b".repeat(32),
            owner: "c".repeat(32),
            caller: "d".repeat(32),
            specters: vec!["expert".into()],
            price_micro: 2_500_000,
            delivery_hours: 48,
            state: OfferState::Accepted,
            created_at: 1,
            expires_at: expiry_of(1),
            accepted_at: Some(2),
            deadline_at: Some(deadline_of(2, 48)),
            closed_at: None,
            accept_message: Some("e".repeat(32)),
            delivered_message: None,
            delivered_reply: None,
            accepted_by: Some(crate::conversations::SentBy::Human),
            cause: None,
            updated_at: 2,
        };
        let wire = serde_json::to_value(&offer).unwrap();
        assert_eq!(wire["state"], "accepted");
        assert!(wire.get("closed_at").is_none() && wire.get("cause").is_none());
        assert_eq!(serde_json::from_value::<Offer>(wire).unwrap(), offer);
        let refunded = Offer { state: OfferState::Refunded, cause: Some(OfferCause::WorkspaceOff), closed_at: Some(3), ..offer.clone() };
        let wire = serde_json::to_value(&refunded).unwrap();
        assert_eq!(wire["cause"], "workspace_off");
        assert_eq!(serde_json::from_value::<Offer>(wire.clone()).unwrap(), refunded);
        let mut later = wire.clone();
        later["cause"] = serde_json::json!("moon_phase");
        assert_eq!(serde_json::from_value::<Offer>(later).unwrap().cause, Some(OfferCause::Unknown), "a cause this app doesn't know still reads");
        #[derive(Deserialize)]
        struct OlderOffer {
            id: String,
            state: OfferState,
        }
        let older: OlderOffer = serde_json::from_value(wire).unwrap();
        assert_eq!((older.id.as_str(), older.state), (offer.id.as_str(), OfferState::Refunded), "an older app ignores the cause");
        assert_eq!(serde_json::from_value::<OfferState>(serde_json::json!("haggling")).unwrap(), OfferState::Unknown);
    }

    #[test]
    fn the_deadline_is_twice_the_delivery_time_and_an_offer_stays_open_a_week() {
        assert_eq!(deadline_of(0, 10), 20 * HOUR_MS);
        assert_eq!(expiry_of(0), 7 * DAY_MS);
        assert!(sound_delivery(1) && sound_delivery(365 * 24));
        assert!(!sound_delivery(0) && !sound_delivery(365 * 24 + 1));
        assert!(OfferState::Open.is_live() && OfferState::Accepted.is_live());
        assert!(OfferState::Delivered.is_final() && !OfferState::Unknown.is_final());
    }

    #[test]
    fn an_offer_letter_needs_a_spec_a_price_and_a_sound_delivery_time() {
        let letter = OfferLetter { id: "a".repeat(32), spec: "Fix the checkout bug.".into(), price_micro: 1, delivery_hours: 24, expires_at: 9 };
        assert!(letter.is_sound());
        assert!(!OfferLetter { spec: " ".into(), ..letter.clone() }.is_sound());
        assert!(!OfferLetter { price_micro: 0, ..letter.clone() }.is_sound());
        assert!(!OfferLetter { delivery_hours: 0, ..letter }.is_sound());
    }
}
