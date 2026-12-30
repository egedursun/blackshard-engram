use std::time::Duration;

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
    let from = s.mark();
    fake.silence_models(true);
    let closed = s
        .until("the world to close", |v| v["event"]["type"] == "world_state" && v["event"]["open"] == false)
        .await;
    assert_eq!(closed["event"]["reason"]["code"], "world_closed_restarting");
    let down = s
        .until_from(from, "the connection to go down", |v| {
            v["event"]["type"] == "connection" && v["event"]["alive"] == false
        })
        .await;
    assert_eq!(down["event"]["connection_id"], c);
    assert!(!w.app.is_open(w1));
    assert_eq!(w.app.world_state(w1).reason.unwrap().code, Code::WorldClosedRestarting);
    assert!(w.app.is_open(w2), "the other profile's world stays open");
    assert!(!t.seen.iter().any(|v| v["event"]["type"] == "world_state" && v["event"]["open"] == false));
    let health = w.health().await;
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

#[tokio::test(flavor = "multi_thread")]
async fn the_liveness_probe_carries_no_key_so_it_never_counts_against_a_key_or_drops_one_another_profile_refuses() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &key).await;
    let keyed_after_login = fake.models_asked().iter().filter(|k| **k).count();
    let other = crate::testkit::Fake::start().await;
    w.app.relink(c, &other.base_url);
    eventually("a few probes reach the other profile", || other.models_asked().len() >= 3).await;
    assert!(other.models_asked().iter().all(|keyed| !keyed), "every probe goes without a key");
    assert_eq!(
        fake.models_asked().iter().filter(|k| **k).count(),
        keyed_after_login,
        "only the sign-in asked with the key"
    );
    assert!(w.app.session(&cookie).is_some(), "a refusing profile at the address drops no key");
    let row = crate::store::key_by_hash(&w.app.db(), c, &crate::vault::digest(&key)).unwrap().unwrap();
    assert!(row.invalid_at.is_none());
}

fn moved_to(state: &'static str) -> impl Fn(&serde_json::Value) -> bool {
    move |v| v["event"]["type"] == "connection" && v["event"]["blackshard"] == state
}

fn closed_for(code: &'static str) -> impl Fn(&serde_json::Value) -> bool {
    move |v| v["event"]["type"] == "world_state" && v["event"]["open"] == false && v["event"]["reason"]["code"] == code
}

#[tokio::test(flavor = "multi_thread")]
async fn a_blackshard_that_restarts_into_a_locked_profile_says_so_and_a_sign_in_reconnects_by_itself() {
    let w = crate::testkit::start_with(crate::rules::Rules {
        restart_grace_ms: 60_000,
        ..crate::testkit::quick()
    })
    .await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    let snapshot = s.until("snapshot", of_type("snapshot")).await;
    assert_eq!(snapshot["event"]["connection"]["blackshard"], "ready");
    assert!(
        fake.last_agent().is_some_and(|a| a.starts_with("engram-world/")),
        "World names itself to BlackShard"
    );
    fake.silence_models(true);
    s.until("BlackShard to be restarting", moved_to("restarting")).await;
    s.until("the world to close while it restarts", closed_for("world_closed_restarting")).await;
    fake.lock_profile(true);
    fake.silence_models(false);
    s.forget();
    s.until("BlackShard to come back locked", moved_to("locked")).await;
    assert_eq!(w.app.world_state(world).reason.unwrap().code, Code::WorldClosedLocked);
    assert_eq!(w.health().await["connections"][0]["blackshard"], "locked");
    let reads = fake.profile_reads();
    let missed = w.logs.all().matches("\"profile_missed\"").count();
    w.app.refresh_any(c).await;
    assert_eq!(w.logs.all().matches("\"profile_missed\"").count(), missed + 1, "a locked profile can't be read");
    s.forget();
    let signed_in = std::time::Instant::now();
    fake.lock_profile(false);
    s.until("BlackShard to be ready again", moved_to("ready")).await;
    s.until("the world to reopen", |v| v["event"]["type"] == "world_state" && v["event"]["open"] == true)
        .await;
    eventually("the profile to be read again", || fake.profile_reads() > reads).await;
    assert!(
        signed_in.elapsed() < Duration::from_millis(w.app.rules.liveness_dead_ms),
        "reconnected {:?} after the sign-in",
        signed_in.elapsed()
    );
    assert!(w.app.is_open(world));
    let logs = w.logs.all();
    assert!(logs.contains("\"to\":\"locked\"") && logs.contains("\"blackshard_back\""), "{logs}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_restart_that_lasts_past_the_grace_turns_into_unreachable_and_a_blackshard_never_heard_is_unreachable_at_once() {
    let w = crate::testkit::start_with(crate::rules::Rules {
        restart_grace_ms: 1_000,
        ..crate::testkit::quick()
    })
    .await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", of_type("snapshot")).await;
    fake.silence_models(true);
    s.until("BlackShard to be restarting", moved_to("restarting")).await;
    s.until("BlackShard to be unreachable after the grace", moved_to("unreachable")).await;
    s.until("the world to close as unreachable", closed_for("world_closed_unreachable")).await;
    assert_eq!(w.app.world_state(world).reason.unwrap().code, Code::WorldClosedUnreachable);
    let reads = fake.profile_reads();
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(fake.profile_reads(), reads, "a gone BlackShard is not read");

    let (d, _) = w.app.add_connection("kapalı", "http://127.0.0.1:9").unwrap();
    eventually("a BlackShard that never answered to be unreachable", || {
        w.app.connection_view(d).blackshard == crate::protocol::BlackShardState::Unreachable
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_reachable_blackshard_without_world_hooks_needs_the_connection_setup() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, _) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", of_type("snapshot")).await;
    w.app.missed_hooks(c);
    let setup = s.until("the connection to need setup", moved_to("setup")).await;
    assert_eq!(setup["event"]["warning"]["code"], "hooks_reconnect");
    assert_eq!(setup["event"]["alive"], true);
    w.app.hook_contact(c, true);
    s.until("the connection to be ready", moved_to("ready")).await;
}
