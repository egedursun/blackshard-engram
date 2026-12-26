use std::sync::Arc;

use serde_json::{json, Value};

use crate::app::lock;
use crate::rules::{Rules, COOKIE};
use crate::testkit::{quick, start, start_with, TestWorld, Turn};

async fn with_cookie(w: &TestWorld, cookie: &str, path: &str) -> (u16, Value) {
    let response = w.http.get(w.url(path)).header("cookie", format!("{COOKIE}={cookie}")).send().await.unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

fn rename_on_the_way(w: &TestWorld, world: i64, name: &'static str) {
    let app = Arc::clone(&w.app);
    *lock(&w.app.snapshot_gap) = Some(Box::new(move || {
        app.db()
            .execute("UPDATE worlds SET name = ?1 WHERE id = ?2", rusqlite::params![name, world])
            .unwrap();
        app.emit_state(world);
    }));
}

fn persons(w: &TestWorld, conversation: i64, text: &str) -> usize {
    crate::store::messages(&w.app.db(), conversation)
        .unwrap()
        .into_iter()
        .filter(|m| m.role == crate::protocol::Role::Person && m.text == text)
        .count()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_screen_that_attaches_while_the_world_changes_gets_a_snapshot_that_holds_the_change() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    rename_on_the_way(&w, world, "Yeni ad");
    let mut s = w.screen(&cookie).await;
    let first = s.next().await.unwrap();
    assert_eq!(first["event"]["type"], "snapshot", "{first}");
    assert_eq!(first["event"]["world"]["name"], "Yeni ad", "{first}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_snapshot_asked_again_while_the_world_changes_never_rolls_the_change_back() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    s.until("the first snapshot", |v| v["event"]["type"] == "snapshot").await;
    rename_on_the_way(&w, world, "Sonraki ad");
    s.say(json!({ "type": "snapshot" })).await;
    let again = loop {
        let v = s.next().await.unwrap();
        if v["event"]["type"] == "snapshot" {
            break v;
        }
    };
    assert_eq!(
        again["event"]["world"]["name"], "Sonraki ad",
        "the snapshot comes after the change and must hold it"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn every_piece_of_an_answer_says_where_it_starts_in_the_text_as_the_screen_counts_it() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, _) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    s.until("the snapshot", |v| v["event"]["type"] == "snapshot").await;
    let answer = "Günaydın 🌞, çay hazır: şöyle ölçülü 🍵 içelim.";
    fake.turn(Turn {
        answer: answer.into(),
        stream: Some((3, 0)),
        ..Turn::default()
    });
    s.say(json!({ "type": "send", "text": "selam" })).await;
    let mut units = 0_u64;
    let mut text = String::new();
    let mut pieces = 0;
    loop {
        let v = s.next().await.unwrap();
        let e = &v["event"];
        if e["type"] == "chat_delta" {
            assert_eq!(e["at"].as_u64(), Some(units), "{e}");
            let piece = e["text"].as_str().unwrap();
            units += piece.encode_utf16().count() as u64;
            text.push_str(piece);
            pieces += 1;
        }
        if e["type"] == "message" && e["role"] == "agent" && e["status"] != "streaming" {
            break;
        }
    }
    assert!(pieces > 3, "the answer came in pieces");
    assert_eq!(text, answer);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_send_said_again_after_a_reconnect_is_kept_once_and_confirmed_to_the_new_screen() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, _) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    s.until("the snapshot", |v| v["event"]["type"] == "snapshot").await;
    let said = json!({ "type": "send", "text": "bir kez", "nonce": "b0b0b0b0" });
    s.say(said.clone()).await;
    let sent = s.until("the confirmation", |v| v["event"]["type"] == "sent").await;
    assert_eq!(sent["event"]["nonce"], "b0b0b0b0");
    let conversation = sent["event"]["conversation_id"].as_i64().unwrap();
    let mut again = w.screen(&cookie).await;
    again.until("the snapshot", |v| v["event"]["type"] == "snapshot").await;
    again.say(said).await;
    let told = again.until("the confirmation", |v| v["event"]["type"] == "sent").await;
    assert_eq!(told["event"], sent["event"]);
    assert_eq!(persons(&w, conversation, "bir kez"), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_send_names_its_nonce_so_the_screen_can_give_the_text_back() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, _) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    s.until("the snapshot", |v| v["event"]["type"] == "snapshot").await;
    s.say(json!({ "type": "send", "text": "yok", "conversation_id": 987654, "nonce": "c1c1" }))
        .await;
    let refused = s.until("the refusal", |v| v["event"]["type"] == "refused").await;
    assert_eq!(
        (refused["event"]["error"]["code"].clone(), refused["event"]["nonce"].clone()),
        (json!("unknown_conversation"), json!("c1c1"))
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_left_unused_too_long_is_told_as_such_not_just_as_signed_out() {
    let w = start_with(Rules { session_idle_ms: 0, ..quick() }).await;
    let (fake, c) = w.profile("ev").await;
    let login = w.login(c, &fake.key("k1", Some("p1"))).await;
    let cookie = login.cookie.unwrap();
    let (status, session) = with_cookie(&w, &cookie, "/api/session").await;
    assert_eq!(
        (status, session["signed_in"].clone(), session["reason"]["code"].clone()),
        (200, json!(false), json!("session_expired"))
    );
    assert!(session["reason"]["tr"].as_str().unwrap().contains("uzun süre kullanılmadığı"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_from_before_a_restart_is_told_as_a_restart_on_every_door() {
    let before = start().await;
    let (fake, c) = before.profile("ev").await;
    let (cookie, _) = before.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let after = start().await;
    let (status, session) = with_cookie(&after, &cookie, "/api/session").await;
    assert_eq!(
        (status, session["signed_in"].clone(), session["reason"]["code"].clone()),
        (200, json!(false), json!("session_restarted"))
    );
    assert!(session["reason"]["en"].as_str().unwrap().contains("Engram World restarted"));
    let (status, list) = with_cookie(&after, &cookie, "/api/conversations").await;
    assert_eq!((status, list["error"]["code"].clone()), (401, json!("session_restarted")));
    let refused = after.screen_from(&cookie, None).await.err().unwrap();
    assert!(refused.contains("401"), "{refused}");
    let (status, session) = with_cookie(&after, "hic-olmamis-bir-oturum", "/api/session").await;
    assert_eq!((status, session.get("reason").cloned()), (200, None));
}
