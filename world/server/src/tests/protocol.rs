use std::path::PathBuf;

use serde_json::json;

use crate::testkit::{of_type, start};

fn protocol_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("src").join("protocol")
}

fn files(dir: &std::path::Path) -> Vec<(String, String)> {
    let mut all: Vec<(String, String)> = std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(|e| e.ok())
                .map(|e| {
                    (
                        e.file_name().to_string_lossy().to_string(),
                        std::fs::read_to_string(e.path()).unwrap_or_default().replace("\r\n", "\n"),
                    )
                })
                .collect()
        })
        .unwrap_or_default();
    all.sort();
    all
}

#[test]
fn the_typescript_protocol_in_world_src_is_generated_from_these_types() {
    let fresh = tempfile::tempdir().unwrap();
    crate::protocol::export(fresh.path()).unwrap();
    if std::env::var_os("ENGRAM_WORLD_WRITE_PROTOCOL").is_some() {
        let target = protocol_dir();
        let _ = std::fs::remove_dir_all(&target);
        std::fs::create_dir_all(&target).unwrap();
        for (name, text) in files(fresh.path()) {
            std::fs::write(target.join(name), text).unwrap();
        }
    }
    let made = files(fresh.path());
    assert!(
        made.iter().any(|(n, _)| n == "ServerEnvelope.ts") && made.iter().any(|(n, _)| n == "ScreenMessage.ts") && made.iter().any(|(n, _)| n == "index.ts")
    );
    assert!(made.iter().all(|(_, text)| !text.contains("bigint")), "times and ids travel as JSON numbers");
    assert_eq!(
        files(&protocol_dir()),
        made,
        "run `ENGRAM_WORLD_WRITE_PROTOCOL=1 cargo test protocol` in world/server"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_screen_gets_the_snapshot_first_then_events_with_rising_seq_and_the_server_time() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    let before = crate::db::now_ms();
    let first = s.next().await.unwrap();
    assert_eq!(first["event"]["type"], "snapshot");
    let start_seq = first["seq"].as_u64().unwrap();
    super::answered(&mut s, "sıra").await;
    // The world keeps living after the answer (mops, needs, drones), so no quiet window can say
    // "every event is in". The fresh snapshot is judged against the stream itself instead: it must
    // carry the seq of the event delivered right before it, whatever arrived in the meantime.
    // An event the screen has not read yet always lands before the request, so the case a busy
    // machine hit by chance (a mop or needs update after the answer) runs on every pass.
    w.app.emit_state(world);
    s.say(json!({ "type": "snapshot" })).await;
    let again = s
        .until("a fresh snapshot", |v| {
            v["event"]["type"] == "snapshot" && v["seq"].as_u64().unwrap() > start_seq
        })
        .await;
    let at = s.seen.iter().rposition(of_type("snapshot")).unwrap();
    let mut last = start_seq;
    for event in &s.seen[1..at] {
        let seq = event["seq"].as_u64().unwrap();
        assert!(seq > last, "{:#?}", s.seen);
        last = seq;
        assert!(event["server_time"].as_i64().unwrap() >= before - 1000);
    }
    assert_eq!(
        again["seq"].as_u64().unwrap(),
        last,
        "a fresh snapshot carries the seq of the last event the screen already has: no gap, no bump"
    );
    assert!(s.seen[1..at].iter().any(|v| v["event"]["type"] == "chat_delta"));
    assert!(s.seen[1..at].iter().any(|v| v["event"]["type"] == "conversation"));
    assert!(again["event"]["jobs"].as_array().unwrap().is_empty());
    s.say(json!({ "type": "nonsense" })).await;
    s.say(json!({ "type": "snapshot" })).await;
    while s.seen.iter().filter(|v| of_type("snapshot")(v)).count() < 3 {
        assert!(s.next().await.is_some(), "a bad message does not end the screen");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn until_never_returns_an_event_a_wait_already_passed_and_seen_or_until_looks_back_on_purpose() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    s.until("the snapshot", of_type("snapshot")).await;
    let state = of_type("world_state");
    let seq = |v: &serde_json::Value| v["seq"].as_u64().unwrap();

    w.app.emit_state(world);
    let first = s.until("a world state", &state).await;
    w.app.emit_state(world);
    let second = s.until("the next world state", &state).await;
    assert!(seq(&second) > seq(&first), "a second wait is never met by the first one's event");

    let back = s.seen_or_until("a world state already read", &state).await;
    assert!(seq(&back) <= seq(&first), "seen_or_until finds what was already read");

    w.app.emit_state(world);
    let marker = s.caught_up().await;
    assert!(s.seen.iter().any(|v| state(v) && seq(v) > seq(&second)), "the marker read the third state");
    w.app.emit_state(world);
    let fourth = s.until("the state after the marker", &state).await;
    assert!(seq(&fourth) > seq(&marker), "what a finished wait read is history");

    w.app.emit_state(world);
    let read = loop {
        let v = s.next().await.unwrap();
        if state(&v) {
            break v;
        }
    };
    s.mark();
    w.app.emit_state(world);
    let after_mark = s.until("the state after the mark", &state).await;
    assert!(seq(&after_mark) > seq(&read), "mark makes what next() read history");

    s.forget();
    assert!(s.seen.is_empty());
    w.app.emit_state(world);
    let fresh = s.until("a state after forgetting", &state).await;
    assert!(seq(&fresh) > seq(&after_mark), "forget starts the stream over");
}
