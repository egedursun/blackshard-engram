use serde::{Deserialize, Serialize};

use crate::rules::RULES;

use crate::api::MICRO_PER_CREDIT;

pub const MAX_MESSAGE_BYTES: u64 = RULES.max_message_bytes();
pub const PART_BYTES: u64 = 8 * 1024 * 1024;
pub const REPLY_TRAFFIC_HOLD_MICRO: i64 = RULES.reply_traffic_hold_credits * MICRO_PER_CREDIT;
pub const OWNER_SHARE_PERCENT: i64 = RULES.owner_share_percent;
pub use crate::api::MAX_SPECTERS;
pub const DEFAULT_PER_ENGRAM: u32 = RULES.queue_per_engram as u32;
pub const DEFAULT_TOTAL: u32 = RULES.queue_total as u32;
pub const DEFAULT_TTL_HOURS: u32 = RULES.queue_ttl_hours as u32;
pub const MAX_TTL_HOURS: u32 = (RULES.max_queue_ttl_days * 24) as u32;
pub const MAX_QUEUE: u32 = RULES.max_queue as u32;

pub mod paths {
    pub const MESSAGES: &str = "/v1/messages";
    pub const INBOX: &str = "/v1/inbox";
    pub const OUTBOX: &str = "/v1/outbox";
    pub const TURNS: &str = "/v1/turns";

    pub fn message(id: &str) -> String {
        format!("{MESSAGES}/{id}")
    }

    pub fn part(id: &str, n: u32) -> String {
        format!("{MESSAGES}/{id}/parts/{n}")
    }

    pub fn sealed(id: &str) -> String {
        format!("{MESSAGES}/{id}/sealed")
    }

    pub fn claim(id: &str) -> String {
        format!("{MESSAGES}/{id}/claim")
    }

    pub fn requeue(id: &str) -> String {
        format!("{MESSAGES}/{id}/requeue")
    }

    pub fn replies(id: &str) -> String {
        format!("{MESSAGES}/{id}/replies")
    }

    pub fn reply_part(id: &str, reply: &str, n: u32) -> String {
        format!("{MESSAGES}/{id}/replies/{reply}/parts/{n}")
    }

    pub fn reply_sealed(id: &str, reply: &str) -> String {
        format!("{MESSAGES}/{id}/replies/{reply}/sealed")
    }

    pub fn finish(id: &str) -> String {
        format!("{MESSAGES}/{id}/finish")
    }

    pub fn conversation(id: &str) -> String {
        format!("/v1/conversations/{id}")
    }

    pub fn inbox_conversation(sender: &str, conversation: &str) -> String {
        format!("{INBOX}/{sender}/{conversation}")
    }

    pub fn ack(event: i64) -> String {
        format!("{OUTBOX}/{event}/ack")
    }

    pub fn inbox_limits(copy: &str) -> String {
        format!("/v1/copies/{copy}/inbox-limits")
    }

    pub fn blocks(copy: &str) -> String {
        format!("/v1/copies/{copy}/blocks")
    }
}

pub fn is_hex_id(text: &str) -> bool {
    text.len() == 32 && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn parts_of(bytes: u64) -> u32 {
    bytes.div_ceil(PART_BYTES).max(1) as u32
}

pub fn traffic_micro(bytes: u64, micro_per_gb: i64) -> i64 {
    let gb = 1_000_000_000i128;
    ((bytes as i128 * micro_per_gb as i128 + gb - 1) / gb) as i64
}

pub fn owner_share(price_micro: i64) -> i64 {
    price_micro * OWNER_SHARE_PERCENT / 100
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Send {
    pub id: String,
    pub conversation: String,
    pub to: String,
    pub specters: Vec<String>,
    pub price_micro: i64,
    pub bytes: u64,
    #[serde(default)]
    pub sent_by: SentBy,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub follows: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum SentBy {
    #[default]
    Human,
    Agent,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Sent {
    pub id: String,
    pub held_micro: i64,
    pub parts: u32,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Uploading,
    Queued,
    Processing,
    Answered,
    Dropped,
    Cancelled,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DropReason {
    Expired,
    QueueFull,
    Unreachable,
    PriceChanged,
    Cancelled,
    Silent,
    Balance,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Incoming {
    pub id: String,
    pub conversation: String,
    pub from: String,
    pub from_key: String,
    pub name: String,
    pub photo: Option<String>,
    pub specters: Vec<String>,
    pub price_micro: i64,
    pub bytes: u64,
    pub parts: u32,
    pub queued_at: i64,
    pub started: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offer: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub follows: Option<String>,
    #[serde(default)]
    pub sent_by: SentBy,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Inbox {
    pub messages: Vec<Incoming>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ReplyStart {
    pub id: String,
    pub bytes: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delivers: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ReplyStarted {
    pub parts: u32,
    pub held_micro: i64,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(tag = "origin", rename_all = "snake_case")]
pub enum Origin {
    Trigger { price_micro: i64 },
    Work,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Begin {
    pub id: String,
    pub conversation: String,
    pub caller: String,
    pub specters: Vec<String>,
    #[serde(flatten)]
    pub origin: Origin,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Begun {
    pub price_micro: i64,
    pub held_micro: i64,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Finish {
    pub sent: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Happened {
    Reply { reply: String, bytes: u64, parts: u32, from_key: String },
    Finished { charged_micro: i64, refunded_micro: i64 },
    Dropped { reason: DropReason, refunded_micro: i64, price_micro: Option<i64> },
    Started,
    Began { origin: Origin, specters: Vec<String> },
    Closed,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Event {
    pub id: i64,
    pub message: String,
    pub conversation: String,
    pub with: String,
    pub at: i64,
    #[serde(flatten)]
    pub happened: Happened,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Outbox {
    pub events: Vec<Event>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct InboxLimits {
    pub per_engram: u32,
    pub total: u32,
    pub ttl_hours: u32,
}

impl Default for InboxLimits {
    fn default() -> Self {
        Self { per_engram: DEFAULT_PER_ENGRAM, total: DEFAULT_TOTAL, ttl_hours: DEFAULT_TTL_HOURS }
    }
}

impl InboxLimits {
    pub fn is_sound(&self) -> bool {
        (1..=MAX_QUEUE).contains(&self.per_engram) && (1..=MAX_QUEUE).contains(&self.total) && self.per_engram <= self.total && (1..=MAX_TTL_HOURS).contains(&self.ttl_hours)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
pub struct Blocks {
    pub ids: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct Waiting {
    pub inbox: u32,
    pub outbox: u32,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_owner_started_turn_names_its_origin_on_the_wire() {
        let begin = Begin { id: "a".repeat(32), conversation: "b".repeat(32), caller: "c".repeat(32), specters: vec!["expert".into()], origin: Origin::Trigger { price_micro: 50_000 } };
        let wire = serde_json::to_value(&begin).unwrap();
        assert_eq!((wire["origin"].as_str(), wire["price_micro"].as_i64()), (Some("trigger"), Some(50_000)));
        assert_eq!(serde_json::from_value::<Begin>(wire).unwrap(), begin);
        let work = serde_json::to_value(Happened::Began { origin: Origin::Work, specters: vec!["bond".into()] }).unwrap();
        assert_eq!((work["kind"].as_str(), work["origin"]["origin"].as_str()), (Some("began"), Some("work")));
        assert_eq!(serde_json::from_value::<DropReason>(serde_json::json!("balance")).unwrap(), DropReason::Balance);
    }

    #[test]
    fn a_delivery_reply_names_its_offer_and_older_sides_read_it_as_a_plain_reply() {
        let plain = ReplyStart { id: "a".repeat(32), bytes: 5, delivers: None };
        assert_eq!(serde_json::to_value(&plain).unwrap(), serde_json::json!({ "id": "a".repeat(32), "bytes": 5 }), "a plain reply looks as it always did");
        let delivery = ReplyStart { delivers: Some("b".repeat(32)), ..plain.clone() };
        let wire = serde_json::to_value(&delivery).unwrap();
        assert_eq!(wire["delivers"], serde_json::json!("b".repeat(32)));
        assert_eq!(serde_json::from_value::<ReplyStart>(wire.clone()).unwrap(), delivery);
        assert_eq!(serde_json::from_value::<ReplyStart>(serde_json::json!({ "id": "a".repeat(32), "bytes": 5 })).unwrap(), plain, "an older app's reply has no offer");
        #[derive(Deserialize)]
        struct Older {
            id: String,
            bytes: u64,
        }
        let older: Older = serde_json::from_value(wire).unwrap();
        assert_eq!((older.id.len(), older.bytes), (32, 5), "an older server ignores the field");
    }

    #[test]
    fn an_incoming_message_says_who_sent_it_and_an_older_server_reads_as_a_person() {
        let incoming = Incoming { id: "a".repeat(32), conversation: "b".repeat(32), from: "c".repeat(32), from_key: "d".repeat(64), name: "Deniz".into(), photo: None, specters: vec!["expert".into()], price_micro: 0, bytes: 5, parts: 1, queued_at: 1, started: false, offer: None, follows: None, sent_by: SentBy::Agent };
        let wire = serde_json::to_value(&incoming).unwrap();
        assert_eq!(wire["sent_by"], serde_json::json!("agent"));
        assert_eq!(serde_json::from_value::<Incoming>(wire.clone()).unwrap(), incoming);
        let mut older = wire;
        older.as_object_mut().unwrap().remove("sent_by");
        assert_eq!(serde_json::from_value::<Incoming>(older).unwrap().sent_by, SentBy::Human, "a server that does not say reads as a person");
    }

    #[test]
    fn traffic_rounds_up_and_a_full_message_costs_one_credit() {
        assert_eq!(traffic_micro(0, 4_000_000), 0);
        assert_eq!(traffic_micro(1, 4_000_000), 1);
        assert_eq!(traffic_micro(250_000_000, 4_000_000), MICRO_PER_CREDIT);
        assert_eq!(parts_of(0), 1);
        assert_eq!(parts_of(PART_BYTES + 1), 2);
        assert_eq!(owner_share(1_000_000), 800_000);
    }

    #[test]
    fn events_read_flat_with_their_kind() {
        let event = Event { id: 3, message: "m".into(), conversation: "c".into(), with: "w".into(), at: 1, happened: Happened::Dropped { reason: DropReason::Expired, refunded_micro: 5, price_micro: None } };
        let text = serde_json::to_string(&event).unwrap();
        assert!(text.contains("\"kind\":\"dropped\"") && text.contains("\"reason\":\"expired\""));
        assert_eq!(serde_json::from_str::<Event>(&text).unwrap(), event);
        assert!(InboxLimits::default().is_sound());
        assert!(!InboxLimits { per_engram: 20, total: 10, ttl_hours: 24 }.is_sound());
    }
}
