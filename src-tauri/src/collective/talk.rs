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

pub fn failure(fail: Fail) -> AppError {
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

    fn signer(&self) -> Signer<'_> {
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

pub async fn send(me: &Me, out: Outgoing<'_>) -> Result<Sent, Fail> {
    let to_key = letters::verifying_key(out.to_key).map_err(|e| Fail::App(AppError::Validation(e)))?;
    let plain = out.letter.signed(&me.key, out.id).encode().map_err(|e| Fail::App(AppError::Validation(e)))?;
    let sealed = letters::seal(&me.key, &to_key, out.id, &plain).map_err(|e| Fail::App(AppError::Internal(e)))?;
    let client = Client::new()?;
    let ask = Send { id: out.id.to_string(), conversation: out.conversation.to_string(), to: out.to.to_string(), specters: out.specters.to_vec(), price_micro: out.price_micro, bytes: sealed.len() as u64, sent_by: out.sent_by };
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

pub async fn reply(me: &Me, message: &str, caller_key: &str, letter: &Letter) -> Result<(), Fail> {
    let to = letters::verifying_key(caller_key).map_err(|e| Fail::App(AppError::Validation(e)))?;
    let reply = new_id();
    let plain = letter.signed(&me.key, &reply).encode().map_err(|e| Fail::App(AppError::Validation(e)))?;
    let sealed = letters::seal(&me.key, &to, &reply, &plain).map_err(|e| Fail::App(AppError::Internal(e)))?;
    let client = Client::new()?;
    let _: ReplyStarted = client.signed(&me.signer(), Method::POST, &paths::replies(message), Some(&ReplyStart { id: reply.clone(), bytes: sealed.len() as u64 })).await?;
    upload(&client, me, &sealed, |n| paths::reply_part(message, &reply, n)).await?;
    client.signed_raw(&me.signer(), Method::POST, &paths::reply_sealed(message, &reply), Vec::new(), false).await?;
    Ok(())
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

pub async fn cancel_conversation(me: &Me, conversation: &str) -> Result<(), Fail> {
    Client::new()?.signed_raw(&me.signer(), Method::DELETE, &paths::conversation(conversation), Vec::new(), false).await.map(|_| ())
}

pub async fn drop_incoming(me: &Me, sender: &str, conversation: &str) -> Result<(), Fail> {
    Client::new()?.signed_raw(&me.signer(), Method::DELETE, &paths::inbox_conversation(sender, conversation), Vec::new(), false).await.map(|_| ())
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
