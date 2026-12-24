use std::time::{Duration, Instant};

use serde_json::json;

use crate::rules::Rules;
use crate::testkit::{eventually, of_type, quick, start_with};

fn rules() -> Rules {
    Rules {
        screen_ping_ms: 100,
        screen_idle_ms: 600,
        screen_message_bytes: 64 * 1024,
        ..quick()
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_screen_that_goes_silent_is_let_go_and_its_world_closes() {
    let w = start_with(rules()).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut silent = w.screen(&cookie).await;
    silent.until("the first snapshot", of_type("snapshot")).await;
    assert!(w.app.is_open(world));
    let began = Instant::now();
    eventually("the silent screen is let go", || w.app.screens(world).0 == 0).await;
    assert!(began.elapsed() < Duration::from_secs(5));
    eventually("the world closes after the grace", || !w.app.is_open(world)).await;
    assert!(w.logs.all().contains("screen_silent"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_screen_that_answers_pings_stays_past_the_idle_limit() {
    let w = start_with(rules()).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    let until = tokio::time::Instant::now() + Duration::from_millis(2_000);
    while tokio::time::Instant::now() < until {
        let _ = s.next_before(until).await;
    }
    assert_eq!(w.app.screens(world).0, 1, "a live screen is kept");
    assert!(w.app.is_open(world));
    s.say(json!({ "type": "send", "text": "merhaba" })).await;
    s.until("the answer", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["status"] == "done"
    })
    .await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_screen_message_past_the_limit_closes_the_socket() {
    let w = start_with(rules()).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    s.until("the first snapshot", of_type("snapshot")).await;
    s.say(json!({ "type": "send", "text": "x".repeat(200 * 1024) })).await;
    assert!(s.closes().await, "the server drops an oversized message");
    eventually("the screen is detached", || w.app.screens(world).0 == 0).await;
    assert!(fake.chats().is_empty(), "nothing was sent on");
}
