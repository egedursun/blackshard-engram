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
