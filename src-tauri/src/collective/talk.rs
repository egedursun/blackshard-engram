use collective_protocol::api::{paths as api_paths, PublicProfile};
use collective_protocol::conversations::{paths, Begin, Begun, Blocks, Finish, Inbox, InboxLimits, Incoming, Outbox, ReplyStart, ReplyStarted, Send, Sent, SentBy, PART_BYTES};
use collective_protocol::ratings::{paths as rating_paths, CallerStandings, Callers, Rate, Rating, Standing};
use collective_protocol::{ErrorCode, SigningKey};
use reqwest::Method;

use super::client::{Client, Fail, Signer};
use super::letters::{self, Letter};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub fn gift_only(fail: &Fail) -> Option<AppError> {
    match fail {
        Fail::Api(body) if body.gift_only => Some(AppError::GiftOnly(crate::i18n::t("core.collective.errors.gift_only"))),
        _ => None,
    }
}

pub fn failure(fail: Fail) -> AppError {
    if let Some(gift) = gift_only(&fail) {
        return gift;
    }
    let key = match &fail {
        Fail::Api(body) => match body.code {
            ErrorCode::Unreachable | ErrorCode::UnknownId | ErrorCode::CopyDeleted | ErrorCode::CopyRemoved => "core.collective.talk.unreachable",
            ErrorCode::PriceChanged => "core.collective.talk.price_changed",
            ErrorCode::QueueFull => "core.collective.talk.queue_full",
            ErrorCode::InsufficientBalance | ErrorCode::CreditKeyRotated => "core.collective.search.balance_out",
            ErrorCode::TooLarge => "core.collective.talk.too_large",
            ErrorCode::AlreadyStarted => "core.collective.talk.already_started",
            ErrorCode::RateLimited => "core.collective.talk.rate_limited",
            ErrorCode::SameCreditKey => "core.collective.rating.same_key",
            ErrorCode::RatingClosed => "core.collective.rating.closed",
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

pub fn code_of(fail: &Fail) -> Option<ErrorCode> {
    match fail {
        Fail::Api(body) => Some(body.code),
        Fail::App(_) => None,
    }
}

pub struct Me {
    pub id: String,
    pub key: SigningKey,
}

impl Me {
    pub fn of(state: &AppState, data: &UserData) -> AppResult<Self> {
        if super::discovery::unavailable_for(data).is_some() {
            return Err(AppError::Validation(crate::i18n::t("core.collective.search.needs_sync")));
        }
        Ok(Self { id: data.profile_id.clone(), key: super::sync::signing_key(state, &data.vault)? })
    }

    pub fn for_settings(state: &AppState, data: &UserData) -> AppResult<Self> {
        if super::client::server_url().is_err() || !super::load_for(data).started {
            return Err(AppError::Validation(crate::i18n::t("core.collective.search.needs_sync")));
        }
        Ok(Self { id: data.profile_id.clone(), key: super::sync::signing_key(state, &data.vault)? })
    }

    pub fn signer(&self) -> Signer<'_> {
        Signer { id: &self.id, key: &self.key }
    }
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

pub async fn profile(me: &Me, peer: &str) -> Result<PublicProfile, Fail> {
    Client::new()?.signed::<(), _>(&me.signer(), Method::GET, &api_paths::public_profile(peer), None).await
}

async fn upload(client: &Client, me: &Me, sealed: &[u8], path: impl Fn(u32) -> String) -> Result<(), Fail> {
    let chunks: Vec<&[u8]> = if sealed.is_empty() { vec![&[][..]] } else { sealed.chunks(PART_BYTES as usize).collect() };
    for (n, chunk) in chunks.into_iter().enumerate() {
        client.signed_raw(&me.signer(), Method::PUT, &path(n as u32), chunk.to_vec(), false).await?;
    }
    Ok(())
}

async fn download(client: &Client, me: &Me, parts: u32, path: impl Fn(u32) -> String) -> Result<Vec<u8>, Fail> {
    let mut out = Vec::new();
    for n in 0..parts.max(1) {
        out.extend(client.signed_raw(&me.signer(), Method::GET, &path(n), Vec::new(), false).await?);
    }
    Ok(out)
}

pub struct Outgoing<'a> {
    pub id: &'a str,
    pub to: &'a str,
    pub to_key: &'a str,
    pub conversation: &'a str,
    pub specters: &'a [String],
    pub price_micro: i64,
    pub letter: &'a Letter,
    pub sent_by: SentBy,
}

pub fn sealed_for(me: &Me, to_key: &str, id: &str, letter: &Letter) -> Result<Vec<u8>, Fail> {
    let to_key = letters::verifying_key(to_key).map_err(|e| Fail::App(AppError::Validation(e)))?;
    let plain = letter.signed(&me.key, id).encode().map_err(|e| Fail::App(AppError::Validation(e)))?;
    letters::seal(&me.key, &to_key, id, &plain).map_err(|e| Fail::App(AppError::Internal(e)))
}

pub async fn room_send(me: &Me, ask: &collective_protocol::rooms::RoomSend) -> Result<collective_protocol::rooms::RoomSent, Fail> {
    Client::new()?.signed(&me.signer(), Method::POST, collective_protocol::rooms::paths::MESSAGES, Some(ask)).await
}

pub async fn room_check(me: &Me, people: &[String]) -> Result<collective_protocol::rooms::RoomChecked, Fail> {
    Client::new()?.signed(&me.signer(), Method::POST, collective_protocol::rooms::paths::CHECK, Some(&collective_protocol::rooms::RoomCheck { people: people.to_vec() })).await
}

pub async fn deliver_sealed(me: &Me, id: &str, sealed: &[u8]) -> Result<(), Fail> {
    let client = Client::new()?;
    upload(&client, me, sealed, |n| paths::part(id, n)).await?;
    client.signed_raw(&me.signer(), Method::POST, &paths::sealed(id), Vec::new(), false).await?;
    Ok(())
}

pub async fn send(me: &Me, out: Outgoing<'_>) -> Result<Sent, Fail> {
    let to_key = letters::verifying_key(out.to_key).map_err(|e| Fail::App(AppError::Validation(e)))?;
    let plain = out.letter.signed(&me.key, out.id).encode().map_err(|e| Fail::App(AppError::Validation(e)))?;
    let sealed = letters::seal(&me.key, &to_key, out.id, &plain).map_err(|e| Fail::App(AppError::Internal(e)))?;
    let client = Client::new()?;
    let ask = Send { id: out.id.to_string(), conversation: out.conversation.to_string(), to: out.to.to_string(), specters: out.specters.to_vec(), price_micro: out.price_micro, bytes: sealed.len() as u64, sent_by: out.sent_by, follows: None };
    let sent: Sent = client.signed(&me.signer(), Method::POST, paths::MESSAGES, Some(&ask)).await?;
    upload(&client, me, &sealed, |n| paths::part(out.id, n)).await?;
    client.signed_raw(&me.signer(), Method::POST, &paths::sealed(out.id), Vec::new(), false).await?;
    Ok(sent)
}

pub async fn inbox(me: &Me) -> Result<Vec<Incoming>, Fail> {
    let inbox: Inbox = Client::new()?.signed::<(), _>(&me.signer(), Method::GET, paths::INBOX, None).await?;
    Ok(inbox.messages)
}

pub async fn read(me: &Me, incoming: &Incoming) -> Result<Letter, Fail> {
    let client = Client::new()?;
    let sealed = download(&client, me, incoming.parts, |n| paths::part(&incoming.id, n)).await?;
    let from = letters::verifying_key(&incoming.from_key).map_err(|e| Fail::App(AppError::Validation(e)))?;
    let plain = letters::open(&me.key, &from, &incoming.id, &sealed).map_err(|e| Fail::App(AppError::Validation(e)))?;
    Letter::decode(&plain).map_err(|e| Fail::App(AppError::Validation(e)))
}

pub async fn begin(me: &Me, ask: &Begin) -> Result<Begun, Fail> {
    Client::new()?.signed(&me.signer(), Method::POST, paths::TURNS, Some(ask)).await
}

pub async fn claim(me: &Me, message: &str) -> Result<(), Fail> {
    Client::new()?.signed_raw(&me.signer(), Method::POST, &paths::claim(message), Vec::new(), false).await.map(|_| ())
}

pub async fn requeue(me: &Me, message: &str) -> Result<(), Fail> {
    Client::new()?.signed_raw(&me.signer(), Method::POST, &paths::requeue(message), Vec::new(), false).await.map(|_| ())
}

pub async fn reply(me: &Me, message: &str, caller_key: &str, letter: &Letter) -> Result<String, Fail> {
    reply_as(me, message, caller_key, letter, new_id(), None).await
}

pub async fn reply_as(me: &Me, message: &str, caller_key: &str, letter: &Letter, reply: String, delivers: Option<&str>) -> Result<String, Fail> {
    let to = letters::verifying_key(caller_key).map_err(|e| Fail::App(AppError::Validation(e)))?;
    let plain = letter.signed(&me.key, &reply).encode().map_err(|e| Fail::App(AppError::Validation(e)))?;
    let sealed = letters::seal(&me.key, &to, &reply, &plain).map_err(|e| Fail::App(AppError::Internal(e)))?;
    let client = Client::new()?;
    let _: ReplyStarted = client.signed(&me.signer(), Method::POST, &paths::replies(message), Some(&ReplyStart { id: reply.clone(), bytes: sealed.len() as u64, delivers: delivers.map(str::to_string) })).await?;
    upload(&client, me, &sealed, |n| paths::reply_part(message, &reply, n)).await?;
    client.signed_raw(&me.signer(), Method::POST, &paths::reply_sealed(message, &reply), Vec::new(), false).await?;
    Ok(reply)
}

pub async fn finish(me: &Me, message: &str, sent: bool) -> Result<(), Fail> {
    let _: () = Client::new()?.signed(&me.signer(), Method::POST, &paths::finish(message), Some(&Finish { sent })).await?;
    Ok(())
}

pub async fn outbox(me: &Me) -> Result<Outbox, Fail> {
    Client::new()?.signed::<(), _>(&me.signer(), Method::GET, paths::OUTBOX, None).await
}

pub async fn read_reply(me: &Me, message: &str, reply: &str, parts: u32, from_key: &str) -> Result<Letter, Fail> {
    let client = Client::new()?;
    let sealed = download(&client, me, parts, |n| paths::reply_part(message, reply, n)).await?;
    let from = letters::verifying_key(from_key).map_err(|e| Fail::App(AppError::Validation(e)))?;
    let plain = letters::open(&me.key, &from, reply, &sealed).map_err(|e| Fail::App(AppError::Validation(e)))?;
    Letter::decode(&plain).map_err(|e| Fail::App(AppError::Validation(e)))
}

pub async fn ack(me: &Me, event: i64) -> Result<(), Fail> {
    Client::new()?.signed_raw(&me.signer(), Method::POST, &paths::ack(event), Vec::new(), false).await.map(|_| ())
}

pub async fn cancel(me: &Me, message: &str) -> Result<(), Fail> {
    Client::new()?.signed_raw(&me.signer(), Method::DELETE, &paths::message(message), Vec::new(), false).await.map(|_| ())
}

pub async fn drop_incoming(me: &Me, sender: &str, conversation: &str) -> Result<(), Fail> {
    Client::new()?.signed_raw(&me.signer(), Method::DELETE, &paths::inbox_conversation(sender, conversation), Vec::new(), false).await.map(|_| ())
}

pub async fn cancel_conversation(me: &Me, conversation: &str) -> Result<(), Fail> {
    Client::new()?.signed_raw(&me.signer(), Method::DELETE, &paths::conversation(conversation), Vec::new(), false).await.map(|_| ())
}


pub async fn set_limits(me: &Me, limits: &InboxLimits) -> Result<(), Fail> {
    let _: () = Client::new()?.signed(&me.signer(), Method::PUT, &paths::inbox_limits(&me.id), Some(limits)).await?;
    Ok(())
}

pub async fn set_blocks(me: &Me, ids: Vec<String>) -> Result<(), Fail> {
    let _: () = Client::new()?.signed(&me.signer(), Method::PUT, &paths::blocks(&me.id), Some(&Blocks { ids })).await?;
    Ok(())
}

pub async fn rate(me: &Me, message: &str, score: u8) -> Result<Rating, Fail> {
    Client::new()?.signed(&me.signer(), Method::PUT, &rating_paths::rating(message), Some(&Rate { score })).await
}

pub async fn report(me: &Me, start: &collective_protocol::api::ComplaintStart) -> Result<collective_protocol::api::ComplaintOpened, Fail> {
    Client::new()?.signed(&me.signer(), Method::POST, collective_protocol::api::paths::COMPLAINTS, Some(start)).await
}

pub async fn standing(me: &Me) -> Result<Standing, Fail> {
    Client::new()?.signed::<(), _>(&me.signer(), Method::GET, &rating_paths::standing(&me.id), None).await
}

pub async fn callers(me: &Me, ids: Vec<String>) -> Result<CallerStandings, Fail> {
    Client::new()?.signed(&me.signer(), Method::POST, &rating_paths::callers(&me.id), Some(&Callers { ids })).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collective_refusals_read_as_their_own_message() {
        crate::i18n::within(crate::i18n::Lang::En, || {
            for (code, key) in [(ErrorCode::Unreachable, "core.collective.talk.unreachable"), (ErrorCode::CopyRemoved, "core.collective.talk.unreachable"), (ErrorCode::PriceChanged, "core.collective.talk.price_changed"), (ErrorCode::QueueFull, "core.collective.talk.queue_full"), (ErrorCode::CreditKeyRotated, "core.collective.search.balance_out"), (ErrorCode::TooLarge, "core.collective.talk.too_large"), (ErrorCode::AlreadyStarted, "core.collective.talk.already_started"), (ErrorCode::RateLimited, "core.collective.talk.rate_limited"), (ErrorCode::SameCreditKey, "core.collective.rating.same_key"), (ErrorCode::RatingClosed, "core.collective.rating.closed")] {
                let fail = Fail::Api(collective_protocol::ErrorBody::new(code));
                assert_eq!(code_of(&fail), Some(code));
                assert_eq!(failure(fail).to_string(), crate::i18n::t(key));
            }
            let other = Fail::App(AppError::Validation("x".into()));
            assert_eq!(code_of(&other), None);
            assert_eq!(failure(other).to_string(), "x");
        });
    }

    mod integration {
        use super::*;
        use crate::collective::testkit::{self, Fake};
        use std::collections::HashMap;
        use std::sync::{Arc, Mutex};

        fn started(state: &AppState, profile: &str) {
            crate::collective::save(state, profile, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
        }

        #[tokio::test]
        async fn a_letter_goes_sealed_to_one_engram_and_its_reply_comes_back_only_to_the_sender() {
            let fake = Fake::current().await;
            let p = testkit::profile("talk-roundtrip");
            let (other, other_data) = p.another("Ayşe Kaya");
            for id in [&p.id, &other] {
                started(&p.state, id);
            }
            assert!(Me::of(&p.state, &p.data).is_ok() && Me::for_settings(&p.state, &p.data).is_ok());
            let me = Me::of(&p.state, &p.data).unwrap();
            let them = Me::of(&p.state, &other_data).unwrap();
            let parts: Arc<Mutex<HashMap<String, Vec<u8>>>> = Arc::default();
            let store = Arc::clone(&parts);
            fake.on("PUT", "/v1/messages/*", move |seen| {
                store.lock().unwrap().insert(seen.path.clone(), seen.body.clone());
                testkit::ok(serde_json::Value::Null)
            });
            let kept = Arc::clone(&parts);
            fake.on("GET", "/v1/messages/*", move |seen| match kept.lock().unwrap().get(&seen.path) {
                Some(bytes) => (200, bytes.clone()),
                None => testkit::error(404, ErrorCode::UnknownId),
            });
            fake.json("POST", "/v1/messages/*", serde_json::Value::Null);
            fake.on("POST", paths::MESSAGES, |seen| testkit::ok(serde_json::json!({ "id": seen.json()["id"], "held_micro": 1_500_000, "parts": 1 })));
            let letter = Letter::text("Merhaba Ayşe, kitabı bitirdin mi?");
            let id = new_id();
            let to_key = hex::encode(them.key.verifying_key().to_bytes());
            let sent = send(&me, Outgoing { id: &id, to: &other, to_key: &to_key, conversation: "ab12".repeat(8).as_str(), specters: &["bond".to_string()], price_micro: 2_000_000, letter: &letter, sent_by: SentBy::Agent }).await.unwrap();
            assert_eq!(sent.held_micro, 1_500_000);
            let asked = fake.seen("POST", paths::MESSAGES)[0].json();
            assert_eq!((asked["to"].as_str(), asked["price_micro"].as_i64()), (Some(other.as_str()), Some(2_000_000)));
            let stored = parts.lock().unwrap().values().next().unwrap().clone();
            assert!(!String::from_utf8_lossy(&stored).contains("Merhaba"), "Collective only ever sees the sealed letter");

            let incoming = Incoming { id: id.clone(), conversation: "ab12".repeat(8).as_str().into(), from: p.id.clone(), from_key: hex::encode(me.key.verifying_key().to_bytes()), name: "Deniz".into(), photo: None, specters: vec!["bond".into()], price_micro: 2_000_000, bytes: stored.len() as u64, parts: 1, queued_at: 1, started: false, offer: None, follows: None, sent_by: Default::default() };
            fake.json("GET", paths::INBOX, serde_json::json!({ "messages": [incoming] }));
            let waiting = inbox(&them).await.unwrap();
            assert_eq!(waiting.len(), 1);
            let opened = read(&them, &waiting[0]).await.unwrap();
            assert_eq!(opened.head.text, "Merhaba Ayşe, kitabı bitirdin mi?");
            assert!(opened.signed_by(&id, &me.key.verifying_key()), "the letter carries the sender's signature");
            let stranger = Incoming { from_key: hex::encode(them.key.verifying_key().to_bytes()), ..waiting[0].clone() };
            assert!(read(&them, &stranger).await.is_err(), "a letter that claims another sender doesn't open");

            fake.on("POST", "/v1/messages/{id}/replies", |seen| testkit::ok(serde_json::json!({ "parts": 1, "held_micro": 0, "echo": seen.json()["id"] })));
            reply(&them, &id, &hex::encode(me.key.verifying_key().to_bytes()), &Letter::text("Bitirdim, çok sevdim.")).await.unwrap();
            let reply_id = fake.seen("POST", "/v1/messages/{id}/replies")[0].json()["id"].as_str().unwrap().to_string();
            let back = read_reply(&me, &id, &reply_id, 1, &hex::encode(them.key.verifying_key().to_bytes())).await.unwrap();
            assert_eq!(back.head.text, "Bitirdim, çok sevdim.");
            assert!(read_reply(&them, &id, &reply_id, 1, &hex::encode(them.key.verifying_key().to_bytes())).await.is_err(), "only the sender can open the reply");

            fake.json("POST", paths::TURNS, serde_json::json!({ "price_micro": 2_000_000, "held_micro": 300_000 }));
            fake.json("GET", paths::OUTBOX, serde_json::json!({ "events": [] }));
            fake.json("POST", "/v1/outbox/*", serde_json::Value::Null);
            fake.json("PUT", "/v1/inbox/*", serde_json::Value::Null);
            fake.json("PUT", "/v1/ratings/*", serde_json::json!({ "score": 8, "state": "pending" }));
            fake.json("DELETE", "/v1/messages/{id}", serde_json::Value::Null);
            fake.json("DELETE", "/v1/conversations/{id}", serde_json::Value::Null);
            claim(&them, &id).await.unwrap();
            requeue(&them, &id).await.unwrap();
            finish(&them, &id, true).await.unwrap();
            ack(&me, 7).await.unwrap();
            assert!(outbox(&me).await.unwrap().events.is_empty());
            cancel(&me, &id).await.unwrap();
            cancel_conversation(&me, "ab12".repeat(8).as_str()).await.unwrap();
            assert!(fake.seen("POST", &paths::claim(&id)).len() == 1 && fake.seen("POST", &paths::finish(&id)).len() == 1);
            assert_eq!(fake.seen("POST", &paths::finish(&id))[0].json(), serde_json::json!({ "sent": true }));
            assert!(fake.all().iter().all(|s| s.header(collective_protocol::headers::SIGNATURE).is_some() || s.method == "GET" && s.path == "/v1/version"), "every call is signed by the engram");
        }

        #[tokio::test]
        async fn talking_needs_cloud_sync_and_a_server() {
            let _turn = testkit::turn().await;
            let p = testkit::profile("talk-needs-sync");
            std::env::set_var(crate::collective::client::ENV, "http://127.0.0.1:9");
            assert_eq!(Me::of(&p.state, &p.data).err().unwrap().to_string(), crate::i18n::t("core.collective.search.needs_sync"));
            assert!(Me::for_settings(&p.state, &p.data).is_err());
            started(&p.state, &p.id);
            let me = Me::of(&p.state, &p.data).unwrap();
            assert!(matches!(inbox(&me).await, Err(Fail::App(_))), "an unreachable server is an app error, not a refusal");
            let mut local = crate::collective::load(&p.state, &p.id);
            local.note = Some(crate::collective::Note::BalanceOut);
            crate::collective::save(&p.state, &p.id, &local).unwrap();
            assert!(Me::of(&p.state, &p.data).is_err(), "an engram out of balance can't talk");
            assert!(Me::for_settings(&p.state, &p.data).is_ok(), "but can still change its settings");
        }
    }
}
