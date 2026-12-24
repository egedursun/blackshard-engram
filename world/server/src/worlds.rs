use std::sync::Arc;
use std::time::Duration;

use crate::app::{App, Session};
use crate::blackshard::{self, Check};
use crate::log::Field;
use crate::protocol::ServerEvent;
use crate::rules::VERIFY_KEYS_MAX;
use crate::store;
use crate::text::Code;
use crate::vault::digest;

impl App {
    pub fn sign_in(&self, connection_id: i64, api_key: &str) -> Result<Session, Code> {
        let hash = digest(api_key);
        let sealed = self.sealer.seal(api_key);
        let db = self.db();
        let session = match store::key_by_hash(&db, connection_id, &hash).map_err(|_| Code::Storage)? {
            Some(key) => {
                store::renew_key(&db, key.id, &sealed).map_err(|_| Code::Storage)?;
                Session {
                    world_id: key.world_id,
                    key_row: key.id,
                    connection_id,
                }
            }
            None => {
                let world_id = store::add_world(&db, connection_id, None).map_err(|_| Code::Storage)?;
                let key_row = store::add_key(&db, world_id, &hash, &sealed).map_err(|_| Code::Storage)?;
                Session {
                    world_id,
                    key_row,
                    connection_id,
                }
            }
        };
        drop(db);
        self.note(
            "signed_in",
            &[("world", Field::Num(session.world_id)), ("connection", Field::Num(connection_id))],
        );
        Ok(session)
    }

    pub async fn refused_code(&self, connection_id: i64, hash: &str) -> Code {
        if store::key_by_hash(&self.db(), connection_id, hash).ok().flatten().is_none() {
            return Code::InvalidKey;
        }
        if self.address_verified(connection_id, hash).await {
            Code::KeyInvalidated
        } else {
            Code::KeyOtherProfile
        }
    }

    pub async fn key_refused(&self, connection_id: i64, key: &str, code: Option<&str>) -> Code {
        if code == Some(crate::rules::EXPIRED_KEY_CODE) {
            return Code::KeyExpired;
        }
        match self.refused_code(connection_id, &digest(key)).await {
            Code::InvalidKey => Code::KeyInvalidated,
            other => other,
        }
    }

    async fn address_verified(&self, connection_id: i64, except: &str) -> bool {
        let Some(link) = self.link(connection_id) else { return false };
        let others = store::sealed_keys(&self.db(), connection_id, VERIFY_KEYS_MAX + 1).unwrap_or_default();
        let wait = Duration::from_millis(self.rules.login_check_ms);
        for (_, _, sealed) in others.into_iter().filter(|(_, h, _)| h != except).take(VERIFY_KEYS_MAX) {
            let Some(key) = self.sealer.open(&sealed) else { continue };
            if matches!(
                blackshard::check_key(&self.http, &link.base_url, &key, wait).await,
                Check::Valid | Check::Expired
            ) {
                return true;
            }
        }
        false
    }

    pub fn key_of(&self, key_row: i64) -> Option<String> {
        let sealed = store::key_secret(&self.db(), key_row).ok().flatten()?;
        self.sealer.open(&sealed)
    }

    pub fn learn(self: &Arc<Self>, connection_id: i64, key_row: i64, key_id: &str, person_id: Option<&str>) -> rusqlite::Result<()> {
        let mut bound = None;
        let moved = {
            let db = self.db();
            store::set_key_blackshard(&db, key_row, key_id)?;
            let Some(person) = person_id.filter(|p| !p.is_empty()) else { return Ok(()) };
            let Some(key) = store::key(&db, key_row)? else { return Ok(()) };
            let Some(current) = store::world(&db, key.world_id)? else { return Ok(()) };
            if current.person_id.as_deref() == Some(person) {
                return Ok(());
            }
            match store::world_by_person(&db, connection_id, person)? {
                Some(target) => {
                    store::move_key(&db, key_row, target)?;
                    Some((current.id, target))
                }
                None if current.person_id.is_none() => {
                    store::set_person(&db, current.id, person)?;
                    bound = Some(current.id);
                    None
                }
                None => {
                    let target = store::add_world(&db, connection_id, Some(person))?;
                    store::move_key(&db, key_row, target)?;
                    Some((current.id, target))
                }
            }
        };
        if let Some(world) = bound {
            self.emit_state(world);
        }
        if let Some((from, to)) = moved {
            self.moved(key_row, from, to)?;
        }
        Ok(())
    }

    fn moved(self: &Arc<Self>, key_row: i64, from: i64, to: i64) -> rusqlite::Result<()> {
        let carried = self.repoint_pending(key_row, to);
        let conversations = {
            let db = self.db();
            let mut conversations = Vec::new();
            for (world_job, pending) in &carried {
                store::move_job(&db, world_job, to)?;
                if let (true, Some(conversation)) = (pending.fresh_conversation, pending.conversation_id) {
                    store::move_conversation(&db, conversation, to)?;
                    conversations.push(conversation);
                }
            }
            if store::world_is_empty(&db, from)? {
                store::delete_world(&db, from)?;
            }
            let mut views = Vec::new();
            for id in conversations {
                if let Some((_, view)) = store::conversation(&db, id)? {
                    views.push((view.clone(), store::messages(&db, id)?));
                }
            }
            views
        };
        self.note(
            "world_moved",
            &[("from", Field::Num(from)), ("to", Field::Num(to)), ("key_row", Field::Num(key_row))],
        );
        self.rebind_key(key_row, to);
        self.pump(to);
        for (conversation, messages) in conversations {
            self.emit(to, ServerEvent::Conversation(conversation));
            for message in messages {
                self.emit(to, ServerEvent::Message(message));
            }
        }
        Ok(())
    }

    pub fn show_app_chats(&self, world_id: i64, on: bool) -> Result<(), Code> {
        let db = self.db();
        match store::set_show_app_chats(&db, world_id, on) {
            Ok(()) => Ok(()),
            Err(rusqlite::Error::SqliteFailure(e, _)) if e.code == rusqlite::ErrorCode::ConstraintViolation => Err(Code::AppChatsTaken),
            Err(_) => Err(Code::Storage),
        }
    }
}
