use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::conversations::{is_hex_id, Send, Sent, MAX_MESSAGE_BYTES, MAX_SPECTERS};
use crate::rules::RULES;

pub const ROOMS_SINCE: u32 = 4;
pub const MAX_PEOPLE: usize = RULES.room_max_people as usize;
pub const MAX_OTHERS: usize = (RULES.room_max_people - 1) as usize;

pub mod paths {
    pub const MESSAGES: &str = "/v1/rooms/messages";
    pub const CHECK: &str = "/v1/rooms/check";
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RoomSend {
    pub room: String,
    pub people: Vec<String>,
    pub messages: Vec<Send>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RoomCheck {
    pub people: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum Refused {
    Balance,
    PriceChanged,
    Unreachable,
    QueueFull,
    RoomFull,
    Blocked,
    RoomsUnsupported,
    #[serde(other)]
    Unknown,
}

impl Refused {
    pub fn names_a_person(self) -> bool {
        matches!(self, Self::PriceChanged | Self::Unreachable | Self::QueueFull | Self::RoomsUnsupported)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Refusal {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub reason: Refused,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub price_micro: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub need_micro: Option<i64>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub gift_only: bool,
}

impl Refusal {
    pub fn of(id: &str, reason: Refused) -> Self {
        Self { id: Some(id.to_string()), reason, price_micro: None, need_micro: None, gift_only: false }
    }

    pub fn room(reason: Refused) -> Self {
        Self { id: None, reason, price_micro: None, need_micro: None, gift_only: false }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
pub struct RoomSent {
    #[serde(default)]
    pub sent: Vec<Sent>,
    #[serde(default)]
    pub refused: Vec<Refusal>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
pub struct RoomChecked {
    #[serde(default)]
    pub refused: Vec<Refusal>,
}

pub fn people_sound(people: &[String], caller: &str) -> bool {
    let unique: HashSet<&String> = people.iter().collect();
    unique.len() == people.len() && people.iter().all(|p| is_hex_id(p) && p != caller)
}

pub fn fits(people: &[String]) -> bool {
    people.len() <= MAX_OTHERS
}

pub fn heads(send: &RoomSend) -> impl Iterator<Item = &Send> {
    send.messages.iter().filter(|m| m.follows.is_none())
}

pub fn is_sound(send: &RoomSend, caller: &str) -> bool {
    if !is_hex_id(&send.room) || !people_sound(&send.people, caller) || send.messages.is_empty() {
        return false;
    }
    let mut ids = HashSet::new();
    let mut recipients = HashSet::new();
    for message in heads(send) {
        let unique: HashSet<&String> = message.specters.iter().collect();
        if !recipients.insert(message.to.as_str()) || !send.people.contains(&message.to) || message.specters.is_empty() || message.specters.len() > MAX_SPECTERS || unique.len() != message.specters.len() || message.price_micro < 0 {
            return false;
        }
    }
    for message in &send.messages {
        if !is_hex_id(&message.id) || !is_hex_id(&message.conversation) || !ids.insert(message.id.as_str()) || message.bytes > MAX_MESSAGE_BYTES {
            return false;
        }
        if let Some(head) = message.follows.as_deref() {
            let Some(first) = heads(send).find(|h| h.id == head) else { return false };
            if message.to != first.to || message.conversation != first.conversation || message.price_micro != 0 {
                return false;
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conversations::SentBy;

    fn id(n: u8) -> String {
        format!("{n:02x}").repeat(16)
    }

    fn send(n: u8, to: u8, follows: Option<u8>, price: i64) -> Send {
        Send { id: id(n), conversation: id(100 + to), to: id(to), specters: vec!["expert".into()], price_micro: price, bytes: 10, sent_by: SentBy::Agent, follows: follows.map(id) }
    }

    #[test]
    fn a_room_holds_ten_people_with_the_caller() {
        assert_eq!((MAX_PEOPLE, MAX_OTHERS), (10, 9));
        let nine: Vec<String> = (1..=9).map(id).collect();
        assert!(fits(&nine));
        let ten: Vec<String> = (1..=10).map(id).collect();
        assert!(!fits(&ten), "ten others and the caller are eleven");
    }

    #[test]
    fn a_room_message_is_checked_whole_before_the_server_looks_at_anyone() {
        let caller = id(50);
        let people = vec![id(1), id(2), id(3)];
        let good = RoomSend { room: id(60), people: people.clone(), messages: vec![send(10, 1, None, 5), send(11, 2, None, 0), send(12, 2, Some(11), 0)] };
        assert!(is_sound(&good, &caller));
        assert_eq!(heads(&good).count(), 2, "a piece is not a message of its own");
        let mut twice = good.clone();
        twice.messages.push(send(13, 1, None, 0));
        assert!(!is_sound(&twice, &caller), "one head per person");
        let mut outsider = good.clone();
        outsider.messages.push(send(14, 4, None, 0));
        assert!(!is_sound(&outsider, &caller), "only people in the room are written to");
        let mut paid_piece = good.clone();
        paid_piece.messages[2].price_micro = 1;
        assert!(!is_sound(&paid_piece, &caller), "a piece pays only its traffic");
        let mut stray = good.clone();
        stray.messages[2].to = id(1);
        assert!(!is_sound(&stray, &caller), "a piece goes with its head");
        let mut orphan = good.clone();
        orphan.messages[2].follows = Some(id(99));
        assert!(!is_sound(&orphan, &caller));
        assert!(!is_sound(&RoomSend { people: vec![id(1), id(1)], ..good.clone() }, &caller), "nobody is in a room twice");
        assert!(!is_sound(&RoomSend { people: vec![id(1), caller.clone()], ..good.clone() }, &caller), "the caller isn't one of the others");
        assert!(!is_sound(&RoomSend { messages: Vec::new(), ..good.clone() }, &caller));
        assert!(!is_sound(&RoomSend { room: "x".into(), ..good }, &caller));
    }

    #[test]
    fn refusals_keep_their_wire_names_and_an_older_app_reads_a_new_one_as_unknown() {
        let wire = [
            (Refused::Balance, "balance"),
            (Refused::PriceChanged, "price_changed"),
            (Refused::Unreachable, "unreachable"),
            (Refused::QueueFull, "queue_full"),
            (Refused::RoomFull, "room_full"),
            (Refused::Blocked, "blocked"),
            (Refused::RoomsUnsupported, "rooms_unsupported"),
        ];
        for (reason, name) in wire {
            assert_eq!(serde_json::to_value(reason).unwrap(), serde_json::json!(name));
        }
        assert_eq!(serde_json::from_value::<Refused>(serde_json::json!("later")).unwrap(), Refused::Unknown);
        let blocked = serde_json::to_value(Refusal::room(Refused::Blocked)).unwrap();
        assert_eq!(blocked, serde_json::json!({ "reason": "blocked" }), "a block never names anyone");
        assert!(!Refused::Blocked.names_a_person() && !Refused::RoomFull.names_a_person() && Refused::PriceChanged.names_a_person());
        let empty: RoomSent = serde_json::from_value(serde_json::json!({})).unwrap();
        assert!(empty.sent.is_empty() && empty.refused.is_empty());
    }

    #[test]
    fn a_plain_message_has_no_head_and_an_older_server_ignores_the_field() {
        let plain = send(1, 2, None, 0);
        assert!(serde_json::to_value(&plain).unwrap().get("follows").is_none());
        let piece = serde_json::to_value(send(3, 2, Some(1), 0)).unwrap();
        assert_eq!(piece["follows"], serde_json::json!(id(1)));
        assert_eq!(serde_json::from_value::<Send>(piece).unwrap().follows, Some(id(1)));
    }
}
