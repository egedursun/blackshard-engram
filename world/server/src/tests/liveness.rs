use std::time::Duration;

use serde_json::Value;

use crate::testkit::{eventually, of_type, start};
use crate::text::Code;

#[tokio::test(flavor = "multi_thread")]
async fn a_silent_blackshard_closes_its_worlds_even_with_a_screen_open_and_they_reopen_when_it_answers() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (other, d) = w.profile("iş").await;
    let (cookie, w1) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let (other_cookie, w2) = w.signed_in(d, &other.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    let mut t = w.screen(&other_cookie).await;
    assert!(s.until("snapshot", of_type("snapshot")).await["event"]["world"]["open"].as_bool().unwrap());
    t.until("snapshot", of_type("snapshot")).await;
    fake.silence_models(true);
    let closed = s
        .until("the world to close", |v| v["event"]["type"] == "world_state" && v["event"]["open"] == false)
        .await;
    assert_eq!(closed["event"]["reason"]["code"], "world_closed_unreachable");
    let down = s
        .until("the connection to go down", |v| {
            v["event"]["type"] == "connection" && v["event"]["alive"] == false
        })
        .await;
    assert_eq!(down["event"]["connection_id"], c);
    assert!(!w.app.is_open(w1));
    assert_eq!(w.app.world_state(w1).reason.unwrap().code, Code::WorldClosedUnreachable);
    assert!(w.app.is_open(w2), "the other profile's world stays open");
    assert!(!t.seen.iter().any(|v| v["event"]["type"] == "world_state" && v["event"]["open"] == false));
    let health: Value = w.http.get(w.url("/health")).send().await.unwrap().json().await.unwrap();
    assert_eq!(health["database"], true);
    assert_eq!(health["hook_protocol"], 1);
    assert_eq!(health["connections"][0]["api"], false);
    assert_eq!(health["connections"][1]["api"], true);
    fake.silence_models(false);
    s.until("the world to reopen", |v| v["event"]["type"] == "world_state" && v["event"]["open"] == true)
        .await;
    assert!(w.app.is_open(w1));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_world_closes_only_after_the_last_screen_has_been_gone_for_the_grace() {
    let w = crate::testkit::start_with(crate::rules::Rules {
        screen_grace_ms: 1_500,
        ..crate::testkit::quick()
    })
    .await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, w1) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    assert_eq!(w.app.world_state(w1).reason.unwrap().code, Code::WorldClosedNoScreen);
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", of_type("snapshot")).await;
    assert!(w.app.is_open(w1));
    assert_eq!(w.app.screens(w1), (1, 1));
    s.say(serde_json::json!({ "type": "visibility", "visible": false })).await;
    eventually("the screen is hidden", || w.app.screens(w1) == (1, 0)).await;
    let gone = std::time::Instant::now();
    drop(s);
    eventually("the screen leaves", || w.app.screens(w1).0 == 0).await;
    let grace = Duration::from_millis(w.app.rules.screen_grace_ms);
    let open = w.app.is_open(w1);
    if gone.elapsed() < grace {
        assert!(open, "the world waits for the grace");
    }
    eventually("the world closes after the grace", || !w.app.is_open(w1)).await;
    assert!(gone.elapsed() >= grace, "closed after {:?}, before the grace", gone.elapsed());
}
