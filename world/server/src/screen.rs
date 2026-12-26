use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket};
use futures_util::{SinkExt, StreamExt};
use tokio::sync::mpsc;

use crate::app::App;
use crate::protocol::{Refusal, ScreenMessage, ServerEvent};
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
                    Some(line) => sink.send(Message::Text(line.into())).await,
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
                    app.tell(screen, ServerEvent::Refused(Refusal { error: text(Code::BadRequest) }));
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

impl App {
    pub fn screen_left(self: &Arc<Self>, screen: u64) {
        if let Some(world) = self.detach(screen) {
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
            ScreenMessage::Send {
                text,
                conversation_id,
                attachments,
            } => self.send_from(token, screen, &text, conversation_id, attachments, false),
            ScreenMessage::SendNow {
                text,
                conversation_id,
                attachments,
            } => self.send_from(token, screen, &text, conversation_id, attachments, true),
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
        }
    }
}

impl App {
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

    fn send_from(self: &Arc<Self>, token: &str, screen: u64, said: &str, conversation_id: Option<i64>, attachments: Option<Vec<i64>>, now: bool) {
        let result = match self.session(token) {
            Some(session) => self.send(&session, said, conversation_id, &attachments.unwrap_or_default(), now).map(|_| ()),
            None => Err(Code::NotSignedIn),
        };
        if let Err(code) = result {
            self.tell(screen, ServerEvent::Refused(Refusal { error: text(code) }));
        }
    }
}
