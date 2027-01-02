mod acceptance;
mod audit;
mod chaos;
mod chat;
mod cinema;
mod cli;
mod connection;
mod continuity;
mod controls;
mod diagnostics;
mod engram;
mod facts;
mod game_end;
mod gates_chat;
mod gates_life;
mod go;
mod greenhouse;
mod hobby;
mod jobs;
mod karaoke;
mod keepalive;
mod kinds;
mod limits;
mod liveness;
mod load;
mod login;
mod low_net;
mod low_store;
mod made;
mod media;
mod minigames;
mod mirror;
mod music;
mod never;
mod parity;
mod perf;
mod places;
mod pong;
mod protocol;
mod rebinding;
mod recovery;
mod restart;
mod rooms;
mod screen;
mod setup;
mod slowloris;
mod spa;
mod stored;
mod stream;

use serde_json::{json, Value};

use crate::testkit::Screen;

/// Hangs one of the engram's drawings, `d1`, in the gallery, as BlackShard's drawing list would (galeri.rs). The fake
/// BlackShard lists it too, so a later read of the list (every two minutes, or one already on the way when the test
/// starts) keeps it hung instead of emptying the wall. The stage is set once no read is on the way.
pub async fn hang_drawing(sc: &body::Scene) {
    sc.fake
        .add_made("drawings", json!({ "id": "d1", "title": "Deniz", "prompt": "deniz", "ownerKey": "k1" }));
    let (app, world) = (std::sync::Arc::clone(&sc.w.app), sc.world);
    crate::testkit::eventually("no read of the drawings on the way", || {
        app.with_stage(world, |st, _| {
            let free = !st.life.hung.asking;
            if free {
                st.set_hung(Some(vec!["d1".into()]), crate::db::now_ms());
            }
            free
        })
    })
    .await;
}

pub async fn answered(screen: &mut Screen, text: &str) -> Value {
    screen.say(json!({ "type": "send", "text": text })).await;
    let person = screen
        .until("the person's message", |v| {
            v["event"]["type"] == "message" && v["event"]["role"] == "person" && v["event"]["text"] == text
        })
        .await;
    let conversation = person["event"]["conversation_id"].clone();
    screen
        .until("the finished answer", |v| {
            v["event"]["type"] == "message"
                && v["event"]["role"] == "agent"
                && v["event"]["conversation_id"] == conversation
                && v["event"]["status"] != "streaming"
        })
        .await
}
mod body;
mod chores;
mod dictation;
mod gates_body;
mod layout;
mod life;
mod outdoor;
mod questions;
mod robots;
mod speech;
mod trace;
