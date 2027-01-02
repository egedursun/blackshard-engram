use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::extract::ws::{Message, WebSocket};
use futures_util::{SinkExt, StreamExt};
use tokio::sync::mpsc;

use crate::app::{lock, App};
use crate::log::Field;
use crate::protocol::{Refusal, ScreenMessage, SentView, ServerEvent};
use crate::rules::TASK_SCREEN;
use crate::store;
use crate::text::{text, Code};

pub async fn run(app: Arc<App>, token: String, socket: WebSocket, screen: u64, mut rx: mpsc::Receiver<String>) {
    let (mut sink, mut stream) = socket.split();
    if let Some(session) = app.session(&token) {
        app.steady(TASK_SCREEN, || app.life_tick_world(session.world_id));
    }
    let catcher = Arc::clone(&app);
    let every = Duration::from_millis(app.rules.screen_ping_ms);
    let writer = crate::app::spawn_off(async move {
        let mut ping = tokio::time::interval_at(tokio::time::Instant::now() + every, every);
        loop {
            let sent = tokio::select! {
                line = rx.recv() => match line {
                    Some(line) => {
                        #[cfg(test)]
                        loop {
                            let until = *lock(&catcher.screen_gap);
                            match until {
                                Some(until) if Instant::now() < until => tokio::time::sleep(Duration::from_millis(5)).await,
                                _ => break,
                            }
                        }
                        sink.send(Message::Text(line.into())).await
                    }
                    None => break,
                },
                _ = ping.tick() => sink.send(Message::Ping(Vec::new().into())).await,
            };
            if sent.is_err() {
                break;
            }
            if rx.is_empty() {
                catcher.catch_up(screen);
            }
        }
        let _ = sink.close().await;
    });
    let (work, mut asked) = mpsc::channel::<ScreenMessage>(app.rules.screen_queue);
    let (doer, said) = (Arc::clone(&app), token.clone());
    let doing = crate::app::spawn_off(async move {
        while let Some(one) = asked.recv().await {
            doer.steady(TASK_SCREEN, || doer.on_screen(&said, screen, one));
        }
    });
    let idle = Duration::from_millis(app.rules.screen_idle_ms);
    loop {
        let message = match tokio::time::timeout(idle, stream.next()).await {
            Ok(Some(Ok(message))) => message,
            Ok(_) => break,
            Err(_) => {
                app.note("screen_silent", &[]);
                break;
            }
        };
        match message {
            Message::Text(line) => match serde_json::from_str::<ScreenMessage>(line.as_str()) {
                Ok(one) => {
                    if work.send(one).await.is_err() {
                        break;
                    }
                }
                Err(_) => {
                    app.note("screen_bad_frame", &[("bytes", crate::log::Field::Num(line.len() as i64))]);
                    app.tell(
                        screen,
                        ServerEvent::Refused(Refusal {
                            error: text(Code::BadRequest),
                            nonce: None,
                        }),
                    );
                }
            },
            Message::Close(_) => break,
            _ => {}
        }
    }
    drop(work);
    let _ = doing.await;
    app.steady(TASK_SCREEN, || app.screen_left(screen));
    writer.abort();
}

struct Outgoing {
    text: String,
    conversation_id: Option<i64>,
    attachments: Option<Vec<i64>>,
    nonce: Option<String>,
    now: bool,
}

enum Claim {
    Fresh,
    Going,
    Done(i64, i64),
}

impl App {
    pub fn screen_left(self: &Arc<Self>, screen: u64) {
        if let Some(world) = self.detach(screen) {
            self.presence_gone(world, Some(screen));
            self.body_visibility(world);
            self.life_tick_world(world);
        }
    }

    pub fn on_screen(self: &Arc<Self>, token: &str, screen: u64, asked: ScreenMessage) {
        match asked {
            ScreenMessage::Visibility { visible } => {
                if let Some(world) = self.set_visible(screen, visible) {
                    self.body_visibility(world);
                }
            }
            ScreenMessage::Snapshot => self.resend_snapshot(screen),
            ScreenMessage::Presence { x, y, yaw, item, activity } => {
                if let Some(session) = self.session(token) {
                    self.presence_in(session.world_id, screen, crate::protocol::Point { x, y }, yaw, item, activity);
                }
            }
            ScreenMessage::PresenceGone => {
                if let Some(session) = self.session(token) {
                    self.presence_gone(session.world_id, Some(screen));
                }
            }
            ScreenMessage::Send {
                text,
                conversation_id,
                attachments,
                nonce,
            } => self.send_from(
                token,
                screen,
                Outgoing {
                    text,
                    conversation_id,
                    attachments,
                    nonce,
                    now: false,
                },
            ),
            ScreenMessage::SendNow {
                text,
                conversation_id,
                attachments,
                nonce,
            } => self.send_from(
                token,
                screen,
                Outgoing {
                    text,
                    conversation_id,
                    attachments,
                    nonce,
                    now: true,
                },
            ),
            ScreenMessage::Stop { conversation_id } => {
                if let Some(session) = self.session(token) {
                    self.stop(session.world_id, conversation_id);
                }
            }
            ScreenMessage::ConversationOpen { conversation_id } => {
                if let Some(session) = self.session(token) {
                    let owner = store::conversation(&self.db(), conversation_id).ok().flatten().map(|(world, _)| world);
                    if owner != Some(session.world_id) {
                        self.tell(
                            screen,
                            ServerEvent::Refused(Refusal {
                                error: text(Code::UnknownConversation),
                                nonce: None,
                            }),
                        );
                        return;
                    }
                    self.conversation_open(screen, session.world_id, conversation_id);
                    self.mirror_conversation(conversation_id);
                }
            }
            ScreenMessage::Read { conversation_id } => {
                if let Some(session) = self.session(token) {
                    self.read(session.world_id, conversation_id);
                }
            }
            ScreenMessage::ImageFailed {
                attachment_id,
                status,
                stalled,
            } => {
                if let Some(session) = self.session(token) {
                    self.image_failed(session.world_id, attachment_id, status, stalled);
                }
            }
        }
    }
}

impl App {
    pub fn image_failed(&self, world: i64, attachment: i64, status: Option<u16>, stalled: bool) {
        let known = crate::messages::attachment_file(&self.db(), world, attachment).ok().flatten().is_some();
        self.note(
            "chat_image_failed",
            &[
                ("world", Field::Num(world)),
                ("attachment", Field::Num(attachment)),
                ("status", Field::Num(status.map(i64::from).unwrap_or(0))),
                ("stalled", Field::Num(stalled as i64)),
                ("known", Field::Num(known as i64)),
            ],
        );
    }

    pub fn read(&self, world: i64, conversation: i64) {
        let view = {
            let db = self.db();
            match store::conversation(&db, conversation) {
                Ok(Some((owner, _))) if owner == world => match store::mark_read(&db, conversation) {
                    Ok(true) => store::conversation(&db, conversation).ok().flatten().map(|(_, v)| v),
                    _ => None,
                },
                _ => None,
            }
        };
        if let Some(view) = view {
            self.emit(world, ServerEvent::Conversation(view));
        }
    }

    fn send_from(self: &Arc<Self>, token: &str, screen: u64, asked: Outgoing) {
        let nonce = asked.nonce.filter(|n| !n.is_empty() && n.len() <= self.rules.send_nonce_chars);
        let Some(session) = self.session(token) else {
            self.tell(
                screen,
                ServerEvent::Refused(Refusal {
                    error: text(Code::NotSignedIn),
                    nonce,
                }),
            );
            return;
        };
        let world = session.world_id;
        if let Some(n) = &nonce {
            match self.claim_send(world, n) {
                Claim::Fresh => {}
                Claim::Going => return,
                Claim::Done(conversation_id, message_id) => {
                    self.tell(
                        screen,
                        ServerEvent::Sent(SentView {
                            nonce: n.clone(),
                            conversation_id,
                            message_id,
                        }),
                    );
                    return;
                }
            }
        }
        match self.send(&session, &asked.text, asked.conversation_id, &asked.attachments.unwrap_or_default(), asked.now) {
            Ok(sent) => {
                if let Some(nonce) = nonce {
                    lock(&self.sends).insert((world, nonce.clone()), (Instant::now(), Some((sent.conversation_id, sent.message_id))));
                    self.emit(
                        world,
                        ServerEvent::Sent(SentView {
                            nonce,
                            conversation_id: sent.conversation_id,
                            message_id: sent.message_id,
                        }),
                    );
                }
            }
            Err(code) => {
                if let Some(n) = &nonce {
                    lock(&self.sends).remove(&(world, n.clone()));
                }
                self.tell(screen, ServerEvent::Refused(Refusal { error: text(code), nonce }));
            }
        }
    }

    fn claim_send(&self, world: i64, nonce: &str) -> Claim {
        let keep = Duration::from_millis(self.rules.send_nonce_ms);
        let mut sends = lock(&self.sends);
        sends.retain(|_, (at, _)| at.elapsed() < keep);
        if let Some((_, done)) = sends.get(&(world, nonce.to_string())) {
            return done.map_or(Claim::Going, |(c, m)| Claim::Done(c, m));
        }
        while sends.len() >= self.rules.send_nonces_max {
            let Some(oldest) = sends.iter().min_by_key(|(_, (at, _))| *at).map(|(k, _)| k.clone()) else {
                break;
            };
            sends.remove(&oldest);
        }
        sends.insert((world, nonce.to_string()), (Instant::now(), None));
        Claim::Fresh
    }
}
