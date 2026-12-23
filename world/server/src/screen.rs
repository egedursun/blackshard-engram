use std::sync::Arc;

use axum::extract::ws::{Message, WebSocket};
use futures_util::{SinkExt, StreamExt};
use tokio::sync::mpsc;

use crate::app::App;
use crate::protocol::ScreenMessage;

pub async fn run(app: Arc<App>, token: String, socket: WebSocket) {
    let (mut sink, mut stream) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let Some(screen) = app.attach(&token, tx) else { return };
    let writer = tokio::spawn(async move {
        while let Some(line) = rx.recv().await {
            if sink.send(Message::Text(line.into())).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });
    while let Some(Ok(message)) = stream.next().await {
        match message {
            Message::Text(line) => {
                if let Ok(asked) = serde_json::from_str::<ScreenMessage>(line.as_str()) {
                    app.on_screen(&token, screen, asked);
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }
    if let Some(world) = app.detach(screen) {
        app.body_visibility(world);
    }
    writer.abort();
}

impl App {
    pub fn on_screen(self: &Arc<Self>, token: &str, screen: u64, asked: ScreenMessage) {
        match asked {
            ScreenMessage::Visibility { visible } => {
                if let Some(world) = self.set_visible(screen, visible) {
                    self.body_visibility(world);
                }
            }
            ScreenMessage::Snapshot => self.resend_snapshot(screen),
            ScreenMessage::Send { text, conversation_id } | ScreenMessage::SendNow { text, conversation_id } => {
                if let Some(session) = self.session(token) {
                    let _ = self.send(&session, &text, conversation_id);
                }
            }
            ScreenMessage::Stop { .. } | ScreenMessage::ConversationOpen { .. } => {}
        }
    }
}
