use serde_json::{json, Value};

use crate::diagnostics::AUDIO_STATE_ROUTE;
use crate::testkit::start;

fn report(state: &str, resume: &str) -> Value {
    json!({
        "cause": "gesture",
        "state": state,
        "sample_rate": 48000.0,
        "base_latency_ms": 5.3,
        "output_latency_ms": 21.7,
        "current_ms": 12345.6,
        "shown": true,
        "focused": false,
        "visibility": "hidden",
        "has_focus": false,
        "fade": 0.25,
        "keep": 1.0,
        "master": 0.8,
        "sources": 4,
        "media": 1,
        "playing": 1,
        "resume": resume,
        "rebuilds": 0,
        "fade_rms_db": -23.4,
        "fade_peak": 0.31,
        "keep_rms_db": -200.0,
        "keep_peak": 0.0,
        "loudest": 0.42,
        "loudest_media": 0.0,
        "sink": "default",
        "direct": false,
        "reason": "none",
    })
}

#[tokio::test]
async fn the_screen_reports_its_audio_state_into_the_log_with_only_known_words_and_numbers() {
    let w = start().await;
    let sent = w
        .http
        .post(w.url(AUDIO_STATE_ROUTE))
        .header("origin", w.origin())
        .json(&report("interrupted", "NotAllowedError"))
        .send()
        .await
        .unwrap();
    assert_eq!(sent.status().as_u16(), 204);
    let line = w.logs.all().lines().find(|l| l.contains("\"audio_state\"")).map(str::to_string).unwrap();
    let v: Value = serde_json::from_str(&line).unwrap();
    assert_eq!(v["state"], "interrupted");
    assert_eq!(v["resume"], "NotAllowedError");
    assert_eq!(v["visibility"], "hidden");
    assert_eq!(v["cause"], "gesture");
    assert_eq!(v["sample_rate"], 48000);
    assert_eq!(v["output_latency_ms"], 22);
    assert_eq!(v["fade_milli"], 250);
    assert_eq!(v["master_milli"], 800);
    assert_eq!(v["shown"], 1);
    assert_eq!(v["focused"], 0);
    assert_eq!(v["playing"], 1);
    assert_eq!(v["fade_rms_db"], -23);
    assert_eq!(v["fade_peak_milli"], 310);
    assert_eq!(v["keep_rms_db"], -200);
    assert_eq!(v["loudest_milli"], 420);
    assert_eq!(v["loudest_media_milli"], 0);
    assert_eq!(v["sink"], "default");
    assert_eq!(v["direct"], 0);
    assert_eq!(v["reason"], "none");

    let odd = w
        .http
        .post(w.url(AUDIO_STATE_ROUTE))
        .header("origin", w.origin())
        .json(&report("<script>", "a \"quoted\" error"))
        .send()
        .await
        .unwrap();
    assert_eq!(odd.status().as_u16(), 204);
    let last = w.logs.all().lines().rfind(|l| l.contains("\"audio_state\"")).map(str::to_string).unwrap();
    assert!(!last.contains("script") && !last.contains("quoted"));
    let v: Value = serde_json::from_str(&last).unwrap();
    assert_eq!(v["state"], "other");
    assert_eq!(v["resume"], "other");
}

#[tokio::test]
async fn a_report_from_another_origin_or_a_broken_body_writes_nothing() {
    let w = start().await;
    let foreign = w
        .http
        .post(w.url(AUDIO_STATE_ROUTE))
        .header("origin", "https://example.com")
        .json(&report("running", "ok"))
        .send()
        .await
        .unwrap();
    assert_eq!(foreign.status().as_u16(), 403);
    let broken = w
        .http
        .post(w.url(AUDIO_STATE_ROUTE))
        .header("origin", w.origin())
        .header("content-type", "application/json")
        .body("{\"state\":")
        .send()
        .await
        .unwrap();
    assert_eq!(broken.status().as_u16(), 400);
    assert!(!w.logs.all().contains("audio_state"));
}

#[tokio::test]
async fn a_rebuild_is_logged_as_audio_rebuilt_with_its_reason() {
    let w = start().await;
    let mut body = report("running", "ok");
    body["cause"] = json!("rebuild");
    body["reason"] = json!("wake");
    let sent = w
        .http
        .post(w.url(AUDIO_STATE_ROUTE))
        .header("origin", w.origin())
        .json(&body)
        .send()
        .await
        .unwrap();
    assert_eq!(sent.status().as_u16(), 204);
    let logs = w.logs.all();
    let line = logs.lines().find(|l| l.contains("\"audio_rebuilt\"")).unwrap();
    let v: Value = serde_json::from_str(line).unwrap();
    assert_eq!(v["reason"], "wake");
    assert_eq!(v["cause"], "rebuild");
    assert!(!logs.contains("\"audio_state\""));
    body["reason"] = json!("<odd>");
    w.http
        .post(w.url(AUDIO_STATE_ROUTE))
        .header("origin", w.origin())
        .json(&body)
        .send()
        .await
        .unwrap();
    let last = w.logs.all().lines().rfind(|l| l.contains("\"audio_rebuilt\"")).map(str::to_string).unwrap();
    let v: Value = serde_json::from_str(&last).unwrap();
    assert_eq!(v["reason"], "other");
}
