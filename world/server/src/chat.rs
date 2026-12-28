use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tokio::sync::{oneshot, watch, Notify};

use crate::app::{lock, App, Link, Pending, Session};
use crate::blackshard::{self, Piece, Streamed};
use crate::body::Reply;
use crate::db::now_ms;
use crate::log::Field;
use crate::messages::{self, StoredFile};
use crate::protocol::{
    Answering, Body, ChatDelta, ChatState, ConversationGone, FileView, JobKind, MessageError, MessageStatus, MessageView, Role, ServerEvent,
};
use crate::request::{self, Sent as Outgoing};
use crate::rules::{FILES_DIR, TITLE_MORE};
use crate::store::{self, JobRow, NewJob};
use crate::text::{text, Code};

pub struct Sent {
    pub conversation_id: i64,
    pub message_id: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Queued {
    pub person: i64,
    pub conversation_id: i64,
    pub reuse: Option<i64>,
    pub kind: JobKind,
    pub hidden: bool,
}

struct Running {
    world_job: Option<String>,
    conversation_id: i64,
    message_id: i64,
    stop: Option<watch::Sender<bool>>,
    stopping: bool,
}

#[derive(Default)]
struct Talk {
    running: Option<Running>,
    queue: VecDeque<Queued>,
}

#[derive(Default)]
pub struct Chats {
    talks: Mutex<HashMap<i64, Talk>>,
    halted: Mutex<HashMap<String, Instant>>,
    shown: Mutex<HashMap<i64, (String, usize)>>,
    ended: Mutex<HashMap<String, Arc<Notify>>>,
    pumping: Mutex<()>,
}

impl Chats {
    pub fn is_halted(&self, job: &str) -> bool {
        lock(&self.halted).contains_key(job)
    }

    pub fn halt_job(&self, job: &str) {
        lock(&self.halted).insert(job.to_string(), Instant::now());
    }

    pub fn prune_halted(&self, keep: Duration) -> usize {
        let mut halted = lock(&self.halted);
        let before = halted.len();
        halted.retain(|_, at| at.elapsed() < keep);
        before - halted.len()
    }

    pub fn halted_count(&self) -> usize {
        lock(&self.halted).len()
    }

    pub fn shown(&self, message_id: i64) -> Option<String> {
        lock(&self.shown).get(&message_id).map(|(text, _)| text.clone())
    }

    fn waiter(&self, job: &str) -> Arc<Notify> {
        Arc::clone(lock(&self.ended).entry(job.to_string()).or_default())
    }

    pub fn closed(&self, job: &str) {
        if let Some(n) = lock(&self.ended).remove(job) {
            n.notify_waiters();
        }
    }
}

enum Gated {
    Event(Box<ServerEvent>),
    Flushed(oneshot::Sender<()>),
}

struct Finish {
    text: String,
    status: MessageStatus,
    error: Option<(Code, Option<String>, bool)>,
    job_status: &'static str,
    usage: Option<Value>,
    drop_key: bool,
}

pub fn title_of(text: &str, chars: usize) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() <= chars {
        return flat;
    }
    let room = chars.saturating_sub(TITLE_MORE.chars().count());
    let cut: String = flat.chars().take(room + 1).collect();
    let kept = match cut.rfind(' ') {
        Some(at) if at > 0 => cut[..at].trim_end().to_string(),
        _ => cut.chars().take(room).collect(),
    };
    format!("{kept}{TITLE_MORE}")
}

fn retry_wait(rules: &crate::rules::Rules, seconds: Option<u64>) -> u64 {
    seconds
        .map(|s| s.saturating_mul(1000))
        .unwrap_or(rules.retry_after_default_ms)
        .min(rules.retry_after_max_ms)
}

impl App {
    pub fn send(self: &Arc<Self>, session: &Session, text: &str, conversation_id: Option<i64>, attachments: &[i64], now: bool) -> Result<Sent, Code> {
        let text = text.trim();
        if text.is_empty() && attachments.is_empty() {
            return Err(Code::BadRequest);
        }
        if text.chars().count() > crate::rules::MESSAGE_CHARS_MAX {
            return Err(Code::MessageTooLong);
        }
        if attachments.len() > self.rules.attachments_max {
            return Err(Code::TooManyFiles);
        }
        let world = session.world_id;
        let (conversation, views) = {
            let db = self.db();
            let db = db.unchecked_transaction().map_err(|_| Code::Storage)?;
            let files = messages::free_attachments(&db, world, attachments).map_err(|_| Code::Storage)?;
            if files.len() != attachments.len() {
                return Err(Code::UnknownFile);
            }
            if files.iter().map(|f| f.size.max(0) as usize).sum::<usize>() > self.rules.attachments_total_bytes {
                return Err(Code::FilesTooLarge);
            }
            let named = if text.is_empty() {
                files.first().map(|f| f.name.as_str()).unwrap_or("")
            } else {
                text
            };
            let title = title_of(named, self.rules.title_chars);
            let existing = match conversation_id {
                Some(id) => store::conversation(&db, id)
                    .map_err(|_| Code::Storage)?
                    .filter(|(w, _)| *w == world)
                    .map(|(_, v)| v),
                None => None,
            };
            let conversation = match existing {
                Some(view) => {
                    if view.title.is_empty() && messages::is_empty(&db, view.conversation_id).map_err(|_| Code::Storage)? {
                        messages::rename(&db, view.conversation_id, &title).map_err(|_| Code::Storage)?;
                    }
                    view.conversation_id
                }
                None if conversation_id.is_some() => return Err(Code::UnknownConversation),
                None => store::add_conversation(&db, world, &title).map_err(|_| Code::Storage)?,
            };
            let person = store::add_message(&db, conversation, Role::Person, text, MessageStatus::Queued, None).map_err(|_| Code::Storage)?;
            messages::link_attachments(&db, person, attachments).map_err(|_| Code::Storage)?;
            store::mark_read(&db, conversation).map_err(|_| Code::Storage)?;
            let views = (
                store::conversation(&db, conversation).ok().flatten().map(|(_, v)| v),
                store::message(&db, person).ok().flatten(),
            );
            db.commit().map_err(|_| Code::Storage)?;
            (conversation, (person, views))
        };
        let (person, (conversation_view, person_view)) = views;
        if let Some(view) = conversation_view {
            self.emit(world, ServerEvent::Conversation(view));
        }
        if let Some(view) = person_view {
            self.emit(world, ServerEvent::Message(view));
        }
        let waiting = {
            let mut talks = lock(&self.chats.talks);
            let talk = talks.entry(world).or_default();
            let queued = Queued {
                person,
                conversation_id: conversation,
                reuse: None,
                kind: JobKind::Chat,
                hidden: false,
            };
            if now {
                talk.queue.push_front(queued);
            } else {
                talk.queue.push_back(queued);
            }
            talk.queue.len() + usize::from(talk.running.is_some())
        };
        self.metrics.queue(world, waiting as i64);
        self.note(
            "chat_queued",
            &[
                ("world", Field::Num(world)),
                ("now", Field::Num(now as i64)),
                ("queue", Field::Num(waiting as i64)),
            ],
        );
        if now {
            self.stop(world, None);
        }
        self.pump(world);
        self.emit_chat(world);
        Ok(Sent {
            conversation_id: conversation,
            message_id: person,
        })
    }

    pub fn retry(self: &Arc<Self>, session: &Session, message_id: i64) -> Result<(), Code> {
        let world = session.world_id;
        let again = {
            let db = self.db();
            let (owner, conversation) = messages::world_of_message(&db, message_id)
                .map_err(|_| Code::Storage)?
                .ok_or(Code::UnknownMessage)?;
            if owner != world {
                return Err(Code::UnknownMessage);
            }
            let view = store::message(&db, message_id).map_err(|_| Code::Storage)?.ok_or(Code::UnknownMessage)?;
            let finished = matches!(view.status, MessageStatus::Done | MessageStatus::Partial | MessageStatus::Silent);
            let newest = messages::newest_in(&db, conversation).map_err(|_| Code::Storage)? == Some(message_id);
            (view.status != MessageStatus::Error && finished && view.role == Role::Agent && newest).then_some(conversation)
        };
        if let Some(conversation) = again {
            let busy = lock(&self.chats.talks).get(&world).is_some_and(|t| {
                t.running.as_ref().is_some_and(|r| r.conversation_id == conversation) || t.queue.iter().any(|q| q.conversation_id == conversation)
            });
            if busy {
                return Err(Code::UnknownMessage);
            }
        }
        let (conversation, person, agent, views, kind) = {
            let db = self.db();
            let (owner, conversation) = messages::world_of_message(&db, message_id)
                .map_err(|_| Code::Storage)?
                .ok_or(Code::UnknownMessage)?;
            if owner != world {
                return Err(Code::UnknownMessage);
            }
            let view = store::message(&db, message_id).map_err(|_| Code::Storage)?.ok_or(Code::UnknownMessage)?;
            if view.status != MessageStatus::Error && again.is_none() {
                return Err(Code::UnknownMessage);
            }
            let (person, agent) = match view.role {
                Role::Engram | Role::Notice => return Err(Code::UnknownMessage),
                Role::Person | Role::Robots => (message_id, messages::partner(&db, message_id, "agent").map_err(|_| Code::Storage)?),
                Role::Agent => (
                    match messages::partner(&db, message_id, "person").map_err(|_| Code::Storage)? {
                        Some(person) => person,
                        None => messages::partner(&db, message_id, "robots")
                            .map_err(|_| Code::Storage)?
                            .ok_or(Code::UnknownMessage)?,
                    },
                    Some(message_id),
                ),
            };
            let kind = match store::message(&db, person).map_err(|_| Code::Storage)? {
                Some(m) if m.role == Role::Robots => JobKind::RobotReport,
                _ => JobKind::Chat,
            };
            messages::set_status(&db, person, MessageStatus::Queued).map_err(|_| Code::Storage)?;
            messages::set_error(&db, person, None).map_err(|_| Code::Storage)?;
            if let Some(agent) = agent {
                messages::reset(&db, agent, MessageStatus::Queued).map_err(|_| Code::Storage)?;
            }
            let views: Vec<MessageView> = [Some(person), agent]
                .into_iter()
                .flatten()
                .filter_map(|id| store::message(&db, id).ok().flatten())
                .collect();
            (conversation, person, agent, views, kind)
        };
        for view in views {
            self.emit(world, ServerEvent::Message(view));
        }
        lock(&self.chats.talks).entry(world).or_default().queue.push_back(Queued {
            person,
            conversation_id: conversation,
            reuse: agent,
            kind,
            hidden: false,
        });
        self.pump(world);
        self.emit_chat(world);
        Ok(())
    }

    pub fn stop(self: &Arc<Self>, world: i64, conversation: Option<i64>) -> bool {
        let job = {
            let mut talks = lock(&self.chats.talks);
            let Some(running) = talks.get_mut(&world).and_then(|t| t.running.as_mut()) else {
                return false;
            };
            if conversation.is_some_and(|c| c != running.conversation_id) {
                return false;
            }
            if running.stopping {
                return true;
            }
            running.stopping = true;
            if let Some(tx) = &running.stop {
                tx.send_replace(true);
            }
            running.world_job.clone()
        };
        if let Some(job) = job {
            self.chats.halt_job(&job);
        }
        self.emit_chat(world);
        true
    }

    fn halt(self: &Arc<Self>, world: i64, job: &str) {
        self.chats.halt_job(job);
        let waiter = self.chats.waiter(job);
        self.kept("job_body", store::set_embodied(&self.db(), job, Body::None));
        let cancelled = store::cancel_open_activity(&self.db(), job);
        for call in self.kept("job_steps", cancelled).unwrap_or_default() {
            self.emit_step(job, &call);
        }
        self.life_stopped(world);
        self.body_lost(world, job, Reply::Deny(Code::PersonStopped), Some(crate::anims::STOPPED));
        self.note("chat_stopped", &[("job", Field::Id(job))]);
        let app = Arc::clone(self);
        let job = job.to_string();
        crate::app::spawn_off(async move {
            let ended = waiter.notified();
            tokio::pin!(ended);
            ended.as_mut().enable();
            let running = |app: &App| store::job(&app.db(), &job).ok().flatten().is_some_and(|j| j.status == "running");
            if running(&app) && tokio::time::timeout(Duration::from_millis(app.rules.stop_wait_ms), ended).await.is_err() && running(&app) {
                let world = app.world_of_job(&job).unwrap_or(world);
                app.note("chat_closed_here", &[("job", Field::Id(&job))]);
                app.kept("job_end", app.finish_job(world, &job, "stopped", None, true));
            }
            app.take_pending(&job);
        });
    }

    pub fn chat_state(&self, world: i64) -> ChatState {
        let (answering, queued) = {
            let talks = lock(&self.chats.talks);
            match talks.get(&world) {
                Some(t) => (
                    t.running.as_ref().filter(|r| r.message_id != 0).map(|r| Answering {
                        conversation_id: r.conversation_id,
                        message_id: r.message_id,
                        stopping: r.stopping,
                    }),
                    t.queue.iter().map(|q| q.person).collect::<Vec<_>>(),
                ),
                None => (None, Vec::new()),
            }
        };
        let db = self.db();
        ChatState {
            answering,
            queued: queued.into_iter().filter_map(|id| store::message(&db, id).ok().flatten()).collect(),
        }
    }

    pub fn answer_panicked(self: &Arc<Self>, world: i64, world_job: &str, message_id: i64) {
        self.note("chat_answer_lost", &[("job", Field::Id(world_job)), ("world", Field::Num(world))]);
        let view = {
            let db = self.db();
            let stored = store::finish_message(&db, message_id, "", MessageStatus::Error, None, None)
                .and_then(|_| messages::set_error(&db, message_id, Some((Code::Internal, None, true))));
            if stored.is_err() {
                self.note("chat_error_not_stored", &[("job", Field::Id(world_job))]);
            }
            store::message(&db, message_id).ok().flatten()
        };
        if self.finish_job(world, world_job, "error", None, true).is_err() {
            self.note("job_end_not_stored", &[("job", Field::Id(world_job))]);
        }
        self.take_pending(world_job);
        lock(&self.chats.shown).remove(&message_id);
        if let Some(view) = view {
            self.emit(world, ServerEvent::Message(view));
        }
        let worlds: Vec<i64> = {
            let mut talks = lock(&self.chats.talks);
            let mut freed = Vec::new();
            for (w, talk) in talks.iter_mut() {
                if talk.running.as_ref().is_some_and(|r| r.message_id == message_id) {
                    talk.running = None;
                    freed.push(*w);
                }
            }
            freed
        };
        for w in worlds {
            self.pump(w);
            self.emit_chat(w);
        }
    }

    pub fn emit_chat(&self, world: i64) {
        let state = self.chat_state(world);
        self.emit(world, ServerEvent::ChatState(state));
    }

    pub fn pump(self: &Arc<Self>, world: i64) {
        let _pumping = lock(&self.chats.pumping);
        let idle = {
            let talks = lock(&self.chats.talks);
            talks.get(&world).is_none_or(|t| t.running.is_none() && t.queue.is_empty())
        };
        if idle {
            if let Some(due) = self.robots_due(world) {
                lock(&self.chats.talks).entry(world).or_default().queue.push_back(due);
            }
        }
        let next = {
            let mut talks = lock(&self.chats.talks);
            let talk = talks.entry(world).or_default();
            if talk.running.is_some() {
                return;
            }
            let Some(next) = talk.queue.pop_front() else { return };
            talk.running = Some(Running {
                world_job: None,
                conversation_id: next.conversation_id,
                message_id: 0,
                stop: None,
                stopping: false,
            });
            next
        };
        match self.begin(world, next) {
            Ok(()) => {}
            Err(keep) => {
                let mut talks = lock(&self.chats.talks);
                let talk = talks.entry(world).or_default();
                talk.running = None;
                if keep {
                    talk.queue.push_front(next);
                }
            }
        }
        self.emit_chat(world);
    }

    fn begin(self: &Arc<Self>, world: i64, next: Queued) -> Result<(), bool> {
        let (key_row, connection_id) = {
            let db = self.db();
            let key_row = messages::world_key(&db, world).ok().flatten().ok_or(true)?;
            let row = store::world(&db, world).ok().flatten().ok_or(false)?;
            (key_row, row.connection_id)
        };
        let key = self.key_of(key_row).ok_or(true)?;
        let link = self.link(connection_id).ok_or(true)?;
        let world_job = uuid::Uuid::new_v4().to_string();
        let built = {
            let db = self.db();
            let db = db.unchecked_transaction().map_err(|_| false)?;
            let person = store::message(&db, next.person)
                .ok()
                .flatten()
                .filter(|m| m.status == MessageStatus::Queued)
                .ok_or(false)?;
            store::insert_job(
                &db,
                &NewJob {
                    id: &world_job,
                    world_id: world,
                    connection_id,
                    blackshard_job_id: None,
                    kind: next.kind,
                    parent_job: None,
                    run_id: None,
                    helper_index: None,
                    title: None,
                    conversation_id: Some(next.conversation_id),
                },
            )
            .map_err(|_| false)?;
            messages::set_status(&db, person.message_id, MessageStatus::Done).map_err(|_| false)?;
            messages::set_job(&db, person.message_id, &world_job).map_err(|_| false)?;
            let agent = match next.reuse {
                Some(id) => {
                    messages::reset(&db, id, MessageStatus::Streaming).map_err(|_| false)?;
                    messages::set_job(&db, id, &world_job).map_err(|_| false)?;
                    id
                }
                None => store::add_message(&db, next.conversation_id, Role::Agent, "", MessageStatus::Streaming, Some(&world_job)).map_err(|_| false)?,
            };
            let person = store::message(&db, person.message_id).ok().flatten().ok_or(false)?;
            let agent_view = store::message(&db, agent).ok().flatten();
            db.commit().map_err(|_| false)?;
            (person, agent, agent_view)
        };
        let (person, agent, agent_view) = built;
        let person_id = person.message_id;
        let (tx, rx) = watch::channel(false);
        let stopping = {
            let mut talks = lock(&self.chats.talks);
            match talks.get_mut(&world).and_then(|t| t.running.as_mut()) {
                Some(running) => {
                    running.world_job = Some(world_job.clone());
                    running.message_id = agent;
                    if running.stopping {
                        tx.send_replace(true);
                    }
                    running.stop = Some(tx);
                    running.stopping
                }
                None => false,
            }
        };
        self.add_pending(
            &world_job,
            Pending {
                world_id: world,
                key_row,
                connection_id,
                kind: next.kind,
                conversation_id: Some(next.conversation_id),
                fresh_conversation: person.seq == 1,
                matched: false,
            },
        );
        self.emit(world, ServerEvent::Message(person));
        if let Some(view) = agent_view {
            self.emit(world, ServerEvent::Message(view));
        }
        if stopping {
            self.chats.halt_job(&world_job);
        }
        self.note("chat_sent", &[("job", Field::Id(&world_job)), ("world", Field::Num(world))]);
        let app = Arc::clone(self);
        let kept = world_job.clone();
        crate::app::spawn_kept(
            self,
            crate::rules::TASK_CHAT,
            async move {
                if app.memory.wait(next.conversation_id).await {
                    app.note("chat_waited_compaction", &[("job", Field::Id(&world_job))]);
                }
                let body = app.chat_body(world, &world_job, next.conversation_id, person_id);
                app.answer(world, world_job, link, key, body, (next.conversation_id, agent), next.hidden, rx)
                    .await
            },
            move |app| app.answer_panicked(world, &kept, agent),
        );
        Ok(())
    }

    fn chat_body(&self, world: i64, world_job: &str, conversation: i64, person_id: i64) -> Value {
        let lang = self.lang_of_world(world);
        let found = {
            let db = self.db();
            let person = store::message(&db, person_id).ok().flatten();
            let earlier = store::messages(&db, conversation).unwrap_or_default();
            let compact = messages::compact(&db, conversation).ok().flatten();
            let files = messages::attachments(&db, person_id).unwrap_or_default();
            person.map(|p| (p, earlier, compact, files))
        };
        let kind = match found.as_ref().map(|f| f.0.role) {
            Some(Role::Robots) => JobKind::RobotReport,
            _ => JobKind::Chat,
        };
        let list = match &found {
            Some((person, earlier, compact, files)) => {
                let attachments: Vec<_> = files.iter().map(|a| (a, std::fs::read(&a.path).unwrap_or_default())).collect();
                request::messages(earlier, compact.as_ref(), &Outgoing { message: person, attachments }, lang)
            }
            None => Vec::new(),
        };
        let mut body = json!({
            "model": self.rules.model,
            "stream": true,
            "stream_options": { "include_usage": true },
            "metadata": { "world_job": world_job, "world_kind": kind.as_str() },
            "questions": true,
            "messages": list,
        });
        self.think_as(world, &mut body);
        let prefs = crate::prefs::load(&self.db(), world).ok().flatten();
        let context = crate::continuity::load(&self.db(), world, &self.rules).ok().map(|c| c.context_tokens);
        body["blackshard"] = crate::request::blackshard(prefs.as_ref(), context);
        self.speak_as(world, Some(conversation), &mut body);
        body
    }

    pub fn think_as(&self, world: i64, body: &mut Value) {
        if let Some(effort) = crate::prefs::load(&self.db(), world).ok().flatten().and_then(|p| p.effort) {
            body["reasoning_effort"] = json!(effort.as_str());
        }
    }

    pub fn speak_as(&self, world: i64, conversation: Option<i64>, body: &mut Value) {
        let db = self.db();
        if store::world(&db, world).ok().flatten().is_some_and(|w| w.person_id.is_some()) {
            return;
        }
        let named = conversation.and_then(|c| store::conversation_speaker(&db, c).ok().flatten());
        if !body.get("blackshard").is_some_and(Value::is_object) {
            body["blackshard"] = json!({});
        }
        match named {
            Some((name, crate::protocol::SpeakerSource::Person)) => {
                body["user"] = json!(name);
                body["blackshard"]["speaker"] = Value::Null;
            }
            Some((name, crate::protocol::SpeakerSource::Agent)) => body["blackshard"]["speaker"] = json!(name),
            None => body["blackshard"]["speaker"] = Value::Null,
        }
    }

    pub fn learn_speaker(&self, job: &JobRow, tool: &str, status: &str, result: &str) {
        if status != "done" || tool.rsplit("__").next() != Some(crate::rules::SPEAKER_TOOL) {
            return;
        }
        let heard = serde_json::from_str::<Value>(result)
            .ok()
            .and_then(|v| v.get(crate::rules::SPEAKER_HEARD).and_then(Value::as_str).map(str::to_string));
        let Some(name) = heard else { return };
        let shown = {
            let db = self.db();
            if store::world(&db, job.world_id).ok().flatten().is_none_or(|w| w.person_id.is_some()) {
                return;
            }
            let Some(conversation) = store::job_conversation(&db, job).ok().flatten() else {
                return;
            };
            match store::set_conversation_speaker(&db, conversation, Some(&name), crate::protocol::SpeakerSource::Agent) {
                Ok(store::SpeakerChange::Changed) => store::conversation(&db, conversation).ok().flatten(),
                _ => None,
            }
        };
        if let Some((world, view)) = shown {
            self.emit(world, ServerEvent::Conversation(view));
        }
    }

    pub fn note_tokens(&self, world: i64, job: &str, usage: Option<&Value>) {
        let Some(usage) = usage else { return };
        let count = |k: &str| usage.get(k).and_then(Value::as_i64).unwrap_or(0);
        let person = store::world(&self.db(), world).ok().flatten().and_then(|w| w.person_id).unwrap_or_default();
        self.metrics
            .tokens(&person, count("prompt_tokens"), count("completion_tokens"), count("total_tokens"));
        self.note(
            "tokens",
            &[
                ("world", Field::Num(world)),
                ("person", Field::Id(&person)),
                ("job", Field::Id(job)),
                ("prompt", Field::Num(count("prompt_tokens"))),
                ("completion", Field::Num(count("completion_tokens"))),
                ("total", Field::Num(count("total_tokens"))),
            ],
        );
    }

    pub fn busy_in(&self, world: i64, conversation: i64) -> bool {
        self.answering_in(world, conversation)
            || lock(&self.chats.talks)
                .get(&world)
                .is_some_and(|t| t.queue.iter().any(|q| q.conversation_id == conversation))
    }

    pub fn answering_in(&self, world: i64, conversation: i64) -> bool {
        lock(&self.chats.talks)
            .get(&world)
            .and_then(|t| t.running.as_ref())
            .is_some_and(|r| r.conversation_id == conversation)
    }

    pub(crate) fn check_hooks(&self, world_job: &str) {
        if let Some(pending) = self.pending(world_job).filter(|p| !p.matched) {
            self.missed_hooks(pending.connection_id);
        }
    }

    pub fn world_of_job(&self, world_job: &str) -> Option<i64> {
        self.pending(world_job)
            .map(|p| p.world_id)
            .or_else(|| store::job(&self.db(), world_job).ok().flatten().map(|j| j.world_id))
    }

    fn reveal(&self, world: i64, mut delta: ChatDelta) {
        let mut shown = lock(&self.chats.shown);
        let (text, units) = shown.entry(delta.message_id).or_default();
        delta.at = *units;
        text.push_str(&delta.text);
        *units += delta.text.encode_utf16().count();
        self.emit(world, ServerEvent::ChatDelta(delta));
    }

    pub fn conversation_open(&self, screen: u64, world: i64, conversation: i64) {
        let answering = {
            let talks = lock(&self.chats.talks);
            talks
                .get(&world)
                .and_then(|t| t.running.as_ref())
                .filter(|r| r.conversation_id == conversation && r.message_id != 0)
                .map(|r| r.message_id)
        };
        let Some(message_id) = answering else { return };
        let Some(mut view) = store::message(&self.db(), message_id).ok().flatten() else {
            return;
        };
        let shown = lock(&self.chats.shown);
        if view.status == MessageStatus::Streaming {
            view.text = shown.get(&message_id).map(|(text, _)| text.clone()).unwrap_or_default();
        }
        self.tell(screen, ServerEvent::Message(view));
    }

    fn gate(self: &Arc<Self>, world_job: &str, hidden: bool) -> (tokio::sync::mpsc::UnboundedSender<Gated>, tokio::task::JoinHandle<()>) {
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<Gated>();
        let app = Arc::clone(self);
        let job = world_job.to_string();
        let task = crate::app::spawn_off(async move {
            let mut talked = false;
            while let Some(item) = rx.recv().await {
                let event = match item {
                    Gated::Event(event) => *event,
                    Gated::Flushed(done) => {
                        let _ = done.send(());
                        continue;
                    }
                };
                if !app.chats.is_halted(&job) {
                    let world = app.world_of_job(&job);
                    app.settle(world, &job).await;
                }
                let Some(world) = app.world_of_job(&job) else { continue };
                match event {
                    ServerEvent::ChatDelta(_) if hidden => {}
                    ServerEvent::ChatDelta(delta) => {
                        if !talked {
                            talked = true;
                            app.body_talk(world, &job);
                        }
                        app.reveal(world, delta);
                    }
                    other => app.emit(world, other),
                }
            }
        });
        (tx, task)
    }

    async fn pause(&self, ms: u64, stop: &mut watch::Receiver<bool>) -> bool {
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_millis(ms)) => false,
            _ = stop.wait_for(|s| *s) => true,
        }
    }

    pub(crate) fn notice(&self, world: i64, message_id: i64, code: Code, detail: Option<String>, at: i64) {
        let found = store::message(&self.db(), message_id).ok().flatten();
        if let Some(mut view) = found {
            view.error = Some(MessageError {
                error: text(code),
                detail,
                retry: false,
                next_try_at: Some(at),
            });
            self.emit(world, ServerEvent::Message(view));
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn answer(
        self: Arc<Self>,
        world: i64,
        world_job: String,
        link: Link,
        key: String,
        body: Value,
        (conversation, message_id): (i64, i64),
        hidden: bool,
        mut stop: watch::Receiver<bool>,
    ) {
        let (gate, gated) = self.gate(&world_job, hidden);
        let began = now_ms();
        let mut paused = 0_i64;
        let streamed = if body.to_string().len() > self.rules.request_body_bytes {
            Streamed::Refused {
                status: reqwest::StatusCode::PAYLOAD_TOO_LARGE,
                code: None,
                message: None,
                retry_after: None,
            }
        } else {
            let mut full = String::new();
            let mut sent = 0;
            let mut talked = false;
            let app = Arc::clone(&self);
            let job = world_job.clone();
            let base = link.base_url.clone();
            let deltas = gate.clone();
            let mut on = move |piece: Piece<'_>| match piece {
                Piece::First => app.check_hooks(&job),
                Piece::Text(text) => {
                    if !talked && !hidden {
                        talked = true;
                        if let Some(world) = app.world_of_job(&job) {
                            if app.settled_at(&job) <= now_ms() {
                                app.body_talk(world, &job);
                            }
                        }
                    }
                    full.push_str(text);
                    let safe = crate::links::safe_len(&full, &base);
                    if safe > sent {
                        let piece = full[sent..safe].to_string();
                        sent = safe;
                        let _ = deltas.send(Gated::Event(Box::new(ServerEvent::ChatDelta(ChatDelta {
                            message_id,
                            conversation_id: conversation,
                            text: piece,
                            at: 0,
                        }))));
                    }
                }
            };
            let mut waited = false;
            let mut ladder = 0;
            loop {
                let streamed = blackshard::stream_chat(
                    &self.http,
                    &link.base_url,
                    &key,
                    &body,
                    stop.clone(),
                    blackshard::Pace::of(&self.rules),
                    &mut on,
                )
                .await;
                let wait = match &streamed {
                    Streamed::Refused {
                        status, retry_after, message, ..
                    } if *status == reqwest::StatusCode::TOO_MANY_REQUESTS && !waited => {
                        waited = true;
                        Some((retry_wait(&self.rules, *retry_after), Code::ChatRetrying, message.clone()))
                    }
                    Streamed::Refused { status, message, .. }
                        if *status == reqwest::StatusCode::SERVICE_UNAVAILABLE && ladder < self.rules.unavailable_retry_ms.len() =>
                    {
                        ladder += 1;
                        Some((self.rules.unavailable_retry_ms[ladder - 1], Code::ChatRetrying, message.clone()))
                    }
                    Streamed::Unreachable if ladder < self.rules.unavailable_retry_ms.len() => {
                        ladder += 1;
                        Some((self.rules.unavailable_retry_ms[ladder - 1], Code::ChatRetrying, None))
                    }
                    _ => None,
                };
                let Some((ms, code, detail)) = wait else { break streamed };
                self.note("chat_retry", &[("job", Field::Id(&world_job)), ("ms", Field::Num(ms as i64))]);
                self.notice(world, message_id, code, detail, now_ms() + ms as i64);
                let resting = now_ms();
                let stopped = self.pause(ms, &mut stop).await;
                paused += now_ms() - resting;
                if stopped {
                    break Streamed::Stopped { text: String::new() };
                }
            }
        };
        let took_ms = (now_ms() - began - paused).max(0);
        let halted = matches!(streamed, Streamed::Stopped { .. });
        if halted {
            self.halt(self.world_of_job(&world_job).unwrap_or(world), &world_job);
        }
        let mut finish = self.classify(&world_job, streamed, &link, &key, message_id).await;
        if let Some((code, _, _)) = finish.error.as_ref().filter(|(c, _, _)| *c != Code::PersonStopped) {
            self.metrics.api_error(
                serde_json::to_value(code)
                    .ok()
                    .and_then(|v| v.as_str().map(str::to_string))
                    .as_deref()
                    .unwrap_or("other"),
            );
        }
        if hidden && !finish.text.trim().is_empty() {
            self.note(
                "quiet_answer",
                &[
                    ("job", Field::Id(&world_job)),
                    ("world", Field::Num(world)),
                    ("chars", Field::Num(finish.text.chars().count() as i64)),
                ],
            );
            self.kept(
                "quiet_answer",
                crate::store::keep_quiet(&self.db(), world, Some(&world_job), crate::store::QUIET_ANSWER, &finish.text),
            );
            finish.text = String::new();
            if finish.status == MessageStatus::Done {
                finish.status = MessageStatus::Silent;
            }
        }
        if !halted {
            let world = self.world_of_job(&world_job);
            self.settle(world, &world_job).await;
        }
        let (flushed, wait) = oneshot::channel();
        if gate.send(Gated::Flushed(flushed)).is_ok() {
            let _ = wait.await;
        }
        let view = {
            let db = self.db();
            let finished = store::finish_message(
                &db,
                message_id,
                &finish.text,
                finish.status,
                finish.usage.as_ref().map(|u| u.to_string()).as_deref(),
                Some(took_ms),
            );
            self.kept("message_finish", finished);
            self.kept(
                "message_finish",
                messages::set_error(&db, message_id, finish.error.as_ref().map(|(c, d, r)| (*c, d.as_deref(), *r))),
            );
            store::message(&db, message_id).ok().flatten()
        };
        let world_now = self.world_of_job(&world_job).unwrap_or(world);
        let key_row = self.pending(&world_job).map(|p| p.key_row);
        if matches!(finish.status, MessageStatus::Done | MessageStatus::Silent) {
            self.measure_share(world_now, &world_job, &body["messages"], finish.usage.as_ref());
        }
        self.note_tokens(world_now, &world_job, finish.usage.as_ref());
        if !halted {
            self.kept("job_end", self.finish_job(world_now, &world_job, finish.job_status, None, true));
            self.take_pending(&world_job);
        }
        self.note("chat_done", &[("job", Field::Id(&world_job)), ("status", Field::Word(finish.status.as_str()))]);
        if let Some(view) = view {
            let _ = gate.send(Gated::Event(Box::new(ServerEvent::Message(view))));
        }
        drop(gate);
        let _ = gated.await;
        if let (true, Some(row), Some((code, _, _))) = (finish.drop_key, key_row, finish.error.as_ref()) {
            self.invalidate_key_for(row, *code);
        }
        lock(&self.chats.shown).remove(&message_id);
        if let Some(world) = self.world_of_job(&world_job) {
            self.body_hush(world, &world_job);
        }
        let worlds: Vec<i64> = {
            let mut talks = lock(&self.chats.talks);
            let mut freed = Vec::new();
            for (w, talk) in talks.iter_mut() {
                if talk.running.as_ref().is_some_and(|r| r.message_id == message_id) {
                    talk.running = None;
                    freed.push(*w);
                }
            }
            freed
        };
        for w in worlds {
            self.pump(w);
            self.emit_chat(w);
        }
        self.mirror_conversation(conversation);
        if matches!(finish.status, MessageStatus::Done | MessageStatus::Silent | MessageStatus::Partial) {
            self.after_turn(conversation);
        }
    }

    async fn job_end(&self, world_job: &str) -> Option<String> {
        let waiter = self.chats.waiter(world_job);
        let ended = waiter.notified();
        tokio::pin!(ended);
        ended.as_mut().enable();
        let status = |app: &App| store::job(&app.db(), world_job).ok().flatten().map(|j| j.status);
        if status(self).as_deref() == Some("running") {
            let _ = tokio::time::timeout(Duration::from_millis(self.rules.job_end_wait_ms), ended).await;
        }
        status(self)
    }

    async fn classify(&self, world_job: &str, streamed: Streamed, link: &Link, key: &str, message_id: i64) -> Finish {
        let fail = |text: String, code: Code, detail: Option<String>, retry: bool| Finish {
            text,
            status: MessageStatus::Error,
            error: Some((code, detail, retry)),
            job_status: "error",
            usage: None,
            drop_key: false,
        };
        match streamed {
            Streamed::Done { text, usage } => {
                self.check_hooks(world_job);
                let text = self.keep_files(world_job, message_id, text, link, key).await;
                let silent = text.trim().is_empty();
                Finish {
                    text,
                    status: if silent { MessageStatus::Silent } else { MessageStatus::Done },
                    error: None,
                    job_status: "done",
                    usage,
                    drop_key: false,
                }
            }
            Streamed::Broken { text } => {
                self.check_hooks(world_job);
                let status = if text.is_empty() { MessageStatus::Error } else { MessageStatus::Partial };
                Finish {
                    text,
                    status,
                    error: Some((Code::StreamBroken, None, true)),
                    job_status: "error",
                    usage: None,
                    drop_key: false,
                }
            }
            Streamed::Stopped { text } => Finish {
                text,
                status: MessageStatus::Partial,
                error: Some((Code::PersonStopped, None, false)),
                job_status: "stopped",
                usage: None,
                drop_key: false,
            },
            Streamed::ModelError { text, message } => {
                if self.job_end(world_job).await.as_deref() == Some("step_limit") {
                    fail(text, Code::StepLimit, message, false)
                } else {
                    fail(text, Code::ChatModelError, message, true)
                }
            }
            Streamed::Refused { status, code, message, .. } => {
                let code = match status {
                    reqwest::StatusCode::UNAUTHORIZED => self.key_refused(link.id, key, code.as_deref()).await,
                    reqwest::StatusCode::TOO_MANY_REQUESTS => Code::ChatRateLimited,
                    reqwest::StatusCode::SERVICE_UNAVAILABLE if code.as_deref() == Some(crate::rules::SIGNED_OUT_CODE) => Code::BlackshardLocked,
                    reqwest::StatusCode::SERVICE_UNAVAILABLE => Code::ChatUnavailable,
                    reqwest::StatusCode::BAD_GATEWAY => Code::ChatModelError,
                    reqwest::StatusCode::PAYLOAD_TOO_LARGE => Code::RequestTooLarge,
                    _ => Code::ChatRefused,
                };
                Finish {
                    drop_key: status == reqwest::StatusCode::UNAUTHORIZED,
                    ..fail(String::new(), code, message, code != Code::RequestTooLarge)
                }
            }
            Streamed::Unreachable => fail(String::new(), Code::Unreachable, None, true),
        }
    }

    async fn keep_files(&self, world_job: &str, message_id: i64, mut text: String, link: &Link, key: &str) -> String {
        let found = crate::links::find(&text, &link.base_url);
        if found.is_empty() {
            return text;
        }
        let note = self.lang(link.id).pick(crate::text::file_missing());
        let Some(world) = self.world_of_job(world_job) else {
            return found.iter().fold(text, |t, f| crate::links::unlink(&t, f, note));
        };
        let dir = self.data_dir.join(FILES_DIR);
        if crate::db::private_dir(&dir).is_err() {
            return found.iter().fold(text, |t, f| crate::links::unlink(&t, f, note));
        }
        for f in found {
            let Some(fetched) = blackshard::fetch_file(
                &self.http,
                &f.url,
                key,
                Duration::from_millis(self.rules.file_fetch_ms),
                self.rules.file_fetch_bytes,
            )
            .await
            else {
                self.note("file_missed", &[("job", Field::Id(world_job))]);
                text = crate::links::unlink(&text, &f, note);
                continue;
            };
            let id = uuid::Uuid::new_v4().simple().to_string();
            let path = dir.join(&id);
            if crate::db::private_file(&path).is_err() || std::fs::write(&path, &fetched.bytes).is_err() {
                text = crate::links::unlink(&text, &f, note);
                continue;
            }
            let label = if f.label.trim().is_empty() { id.clone() } else { f.label.trim().to_string() };
            let stored = StoredFile {
                id: id.clone(),
                world_id: world,
                message_id: Some(message_id),
                kind: crate::links::kind_of(&f.ext),
                name: fetched.name.unwrap_or_else(|| format!("{label}.{}", f.ext)),
                mime: fetched.mime,
                size: fetched.bytes.len() as i64,
                path: path.to_string_lossy().to_string(),
            };
            if messages::add_file(&self.db(), &stored).is_ok() {
                let view: FileView = messages::file_view(&stored);
                text = text.replace(&f.url, &view.url);
            } else {
                let _ = std::fs::remove_file(&path);
                text = crate::links::unlink(&text, &f, note);
            }
        }
        text
    }

    pub fn delete_conversation(self: &Arc<Self>, session: &Session, id: i64) -> Result<(), Code> {
        let world = session.world_id;
        match store::conversation(&self.db(), id).map_err(|_| Code::Storage)? {
            Some((owner, _)) if owner == world => {}
            _ => return Err(Code::UnknownConversation),
        }
        self.stop(world, Some(id));
        lock(&self.chats.talks).entry(world).or_default().queue.retain(|q| q.conversation_id != id);
        let paths = {
            let db = self.db();
            db.execute_batch("BEGIN").map_err(|_| Code::Storage)?;
            match messages::delete_conversation(&db, id) {
                Ok(paths) => {
                    db.execute_batch("COMMIT").map_err(|_| Code::Storage)?;
                    paths
                }
                Err(_) => {
                    let _ = db.execute_batch("ROLLBACK");
                    return Err(Code::Storage);
                }
            }
        };
        for path in paths {
            let _ = std::fs::remove_file(path);
        }
        crate::speech::forget_conversation(self, id);
        self.note("conversation_deleted", &[("world", Field::Num(world))]);
        self.emit(world, ServerEvent::ConversationGone(ConversationGone { conversation_id: id }));
        self.emit_chat(world);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_title_is_the_start_of_the_first_message() {
        assert_eq!(title_of("  Merhaba  ", 60), "Merhaba");
        assert_eq!(title_of(&"ş".repeat(80), 60), format!("{}…", "ş".repeat(59)));
        assert_eq!(
            title_of("Büyükannemin seksen beşinci doğum günü için Kadıköy'deki eski meyhanede", 60),
            "Büyükannemin seksen beşinci doğum günü için Kadıköy'deki…"
        );
        assert_eq!(title_of("bir  iki\nüç", 60), "bir iki üç");
        assert_eq!(title_of(&"a".repeat(60), 60), "a".repeat(60));
    }

    #[test]
    fn retry_after_is_followed_within_bounds() {
        let rules = crate::rules::RULES;
        assert_eq!(retry_wait(&rules, Some(3)), 3000);
        assert_eq!(retry_wait(&rules, None), rules.retry_after_default_ms);
        assert_eq!(retry_wait(&rules, Some(u64::MAX)), rules.retry_after_max_ms);
    }
}
