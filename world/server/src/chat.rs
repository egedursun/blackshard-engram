use std::sync::Arc;

use serde_json::{json, Value};

use crate::app::{App, Pending, Session};
use crate::blackshard::{self, Piece, Streamed};
use crate::log::Field;
use crate::protocol::{ChatDelta, JobKind, MessageStatus, Role, ServerEvent};
use crate::store::{self, NewJob};
use crate::text::Code;

pub struct Sent {
    pub world_job: String,
    pub conversation_id: i64,
    pub message_id: i64,
}

enum Gated {
    Event(Box<ServerEvent>),
    Flushed(tokio::sync::oneshot::Sender<()>),
}

fn title_of(text: &str, chars: usize) -> String {
    text.chars().take(chars).collect::<String>().trim().to_string()
}

fn history(messages: &[crate::protocol::MessageView]) -> Vec<Value> {
    messages
        .iter()
        .filter(|m| matches!(m.status, MessageStatus::Done | MessageStatus::Partial | MessageStatus::Silent))
        .map(|m| match m.role {
            Role::Person => json!({ "role": "user", "content": m.text }),
            Role::Agent => json!({ "role": "assistant", "content": if m.status == MessageStatus::Silent { "" } else { m.text.as_str() } }),
        })
        .collect()
}

impl App {
    pub fn send(self: &Arc<Self>, session: &Session, text: &str, conversation_id: Option<i64>) -> Result<Sent, Code> {
        let text = text.trim();
        if text.is_empty() {
            return Err(Code::BadRequest);
        }
        let link = self.link(session.connection_id).ok_or(Code::UnknownConnection)?;
        let key = self.key_of(session.key_row).ok_or(Code::KeyInvalidated)?;
        let world_job = uuid::Uuid::new_v4().to_string();
        let (conversation, fresh, person, agent, messages, conversation_view) = {
            let db = self.db();
            let existing = match conversation_id {
                Some(id) => store::conversation(&db, id)
                    .map_err(|_| Code::Storage)?
                    .filter(|(world, _)| *world == session.world_id)
                    .map(|_| id),
                None => None,
            };
            let fresh = existing.is_none();
            let conversation = match existing {
                Some(id) => id,
                None => store::add_conversation(&db, session.world_id, &title_of(text, self.rules.title_chars)).map_err(|_| Code::Storage)?,
            };
            let messages = history(&store::messages(&db, conversation).map_err(|_| Code::Storage)?);
            store::insert_job(
                &db,
                &NewJob {
                    id: &world_job,
                    world_id: session.world_id,
                    connection_id: session.connection_id,
                    blackshard_job_id: None,
                    kind: JobKind::Chat,
                    parent_job: None,
                    run_id: None,
                    helper_index: None,
                    title: None,
                    conversation_id: Some(conversation),
                },
            )
            .map_err(|_| Code::Storage)?;
            let person = store::add_message(&db, conversation, Role::Person, text, MessageStatus::Done, Some(&world_job)).map_err(|_| Code::Storage)?;
            let agent = store::add_message(&db, conversation, Role::Agent, "", MessageStatus::Streaming, Some(&world_job)).map_err(|_| Code::Storage)?;
            let views = (store::message(&db, person).ok().flatten(), store::message(&db, agent).ok().flatten());
            let conversation_view = store::conversation(&db, conversation).ok().flatten().map(|(_, v)| v);
            (conversation, fresh, views.0, (agent, views.1), messages, conversation_view)
        };
        self.add_pending(
            &world_job,
            Pending {
                world_id: session.world_id,
                key_row: session.key_row,
                connection_id: session.connection_id,
                kind: JobKind::Chat,
                conversation_id: Some(conversation),
                fresh_conversation: fresh,
                matched: false,
            },
        );
        if let Some(view) = conversation_view {
            self.emit(session.world_id, ServerEvent::Conversation(view));
        }
        for view in [person, agent.1].into_iter().flatten() {
            self.emit(session.world_id, ServerEvent::Message(view));
        }
        let mut all = messages;
        all.push(json!({ "role": "user", "content": text }));
        let body = json!({
            "model": self.rules.model,
            "stream": true,
            "stream_options": { "include_usage": true },
            "metadata": { "world_job": world_job, "world_kind": JobKind::Chat.as_str() },
            "messages": all,
        });
        self.note("chat_sent", &[("job", Field::Id(&world_job)), ("world", Field::Num(session.world_id))]);
        let app = Arc::clone(self);
        let job = world_job.clone();
        let message_id = agent.0;
        tokio::spawn(async move { app.answer(job, link.base_url, key, body, conversation, message_id).await });
        Ok(Sent {
            world_job,
            conversation_id: conversation,
            message_id,
        })
    }

    fn check_hooks(&self, world_job: &str) {
        if let Some(pending) = self.pending(world_job).filter(|p| !p.matched) {
            self.missed_hooks(pending.connection_id);
        }
    }

    fn world_of_job(&self, world_job: &str) -> Option<i64> {
        self.pending(world_job)
            .map(|p| p.world_id)
            .or_else(|| store::job(&self.db(), world_job).ok().flatten().map(|j| j.world_id))
    }

    fn gate(self: &Arc<Self>, world_job: &str) -> (tokio::sync::mpsc::UnboundedSender<Gated>, tokio::task::JoinHandle<()>) {
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<Gated>();
        let app = Arc::clone(self);
        let job = world_job.to_string();
        let task = tokio::spawn(async move {
            let mut talked = false;
            while let Some(item) = rx.recv().await {
                let event = match item {
                    Gated::Event(event) => *event,
                    Gated::Flushed(done) => {
                        let _ = done.send(());
                        continue;
                    }
                };
                let world = app.world_of_job(&job);
                app.settle(world, &job).await;
                let Some(world) = app.world_of_job(&job) else { continue };
                if !talked && matches!(event, ServerEvent::ChatDelta(_)) {
                    talked = true;
                    app.body_talk(world, &job, false);
                }
                app.emit(world, event);
            }
        });
        (tx, task)
    }

    async fn answer(self: Arc<Self>, world_job: String, base_url: String, key: String, body: Value, conversation: i64, message_id: i64) {
        let (gate, gated) = self.gate(&world_job);
        let streamed = {
            let app = Arc::clone(&self);
            let job = world_job.clone();
            let gate = gate.clone();
            let mut talked = false;
            blackshard::stream_chat(&self.http, &base_url, &key, &body, move |piece| match piece {
                Piece::First => app.check_hooks(&job),
                Piece::Text(text) => {
                    if !talked {
                        talked = true;
                        if let Some(world) = app.world_of_job(&job) {
                            if app.settled_at(&job) <= crate::db::now_ms() {
                                app.body_talk(world, &job, true);
                            }
                        }
                    }
                    let _ = gate.send(Gated::Event(Box::new(ServerEvent::ChatDelta(ChatDelta {
                        message_id,
                        conversation_id: conversation,
                        text: text.to_string(),
                    }))));
                }
            })
            .await
        };
        let (text, status, job_status, usage) = match streamed {
            Streamed::Done { text, usage } => {
                self.check_hooks(&world_job);
                let status = if text.is_empty() { MessageStatus::Silent } else { MessageStatus::Done };
                (text, status, "done", usage)
            }
            Streamed::Broken { text } => {
                self.check_hooks(&world_job);
                (text, MessageStatus::Partial, "error", None)
            }
            Streamed::ModelError { text } => (text, MessageStatus::Error, "error", None),
            Streamed::Refused { status } => {
                if status == reqwest::StatusCode::UNAUTHORIZED {
                    if let Some(pending) = self.pending(&world_job) {
                        self.invalidate_key(pending.key_row);
                    }
                }
                (String::new(), MessageStatus::Error, "error", None)
            }
            Streamed::Unreachable => (String::new(), MessageStatus::Error, "error", None),
        };
        let world = self.world_of_job(&world_job);
        self.settle(world, &world_job).await;
        let (flushed, wait) = tokio::sync::oneshot::channel();
        if gate.send(Gated::Flushed(flushed)).is_ok() {
            let _ = wait.await;
        }
        let pending = self.take_pending(&world_job);
        let (world, view) = {
            let db = self.db();
            let _ = store::finish_message(&db, message_id, &text, status, usage.as_ref().map(|u| u.to_string()).as_deref());
            let world = pending
                .as_ref()
                .map(|p| p.world_id)
                .or_else(|| store::job(&db, &world_job).ok().flatten().map(|j| j.world_id));
            (world, store::message(&db, message_id).ok().flatten())
        };
        if let Some(world) = world {
            let _ = self.finish_job(world, &world_job, job_status, None, true);
        }
        self.note("chat_done", &[("job", Field::Id(&world_job)), ("status", Field::Word(status.as_str()))]);
        if let Some(view) = view {
            let _ = gate.send(Gated::Event(Box::new(ServerEvent::Message(view))));
        }
        drop(gate);
        let _ = gated.await;
        if let Some(world) = self.world_of_job(&world_job) {
            self.body_hush(world, &world_job);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_title_is_the_start_of_the_first_message() {
        assert_eq!(title_of("  Merhaba  ", 60), "Merhaba");
        assert_eq!(title_of(&"ş".repeat(80), 60).chars().count(), 60);
    }

    #[test]
    fn silences_go_back_as_empty_answers_and_failed_turns_stay_out() {
        let m = |role, text: &str, status| crate::protocol::MessageView {
            message_id: 1,
            conversation_id: 1,
            role,
            text: text.into(),
            status,
            created_at: 0,
        };
        let sent = history(&[
            m(Role::Person, "selam", MessageStatus::Done),
            m(Role::Agent, "x", MessageStatus::Silent),
            m(Role::Agent, "y", MessageStatus::Error),
        ]);
        assert_eq!(
            sent,
            vec![json!({ "role": "user", "content": "selam" }), json!({ "role": "assistant", "content": "" })]
        );
    }
}
