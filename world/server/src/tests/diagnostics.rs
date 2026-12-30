use serde_json::{json, Value};

use crate::diagnostics::{AUDIO_STATE_ROUTE, FRAME_STATS_ROUTE, HITCH_ROUTE, RENDER_ERROR_ROUTE, SNAP_ROUTE};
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

fn frames(panels: Value, quality: &str) -> Value {
    json!({
        "window_ms": 30012.4,
        "frames": 1790,
        "paced": 1780,
        "p50_ms": 16.75,
        "p95_ms": 21.25,
        "p99_ms": 34.5,
        "max_ms": 61.37,
        "long": 4,
        "work_p50_ms": 3.5,
        "work_p95_ms": 5.25,
        "work_p99_ms": 7.75,
        "work_max_ms": 19.12,
        "draws": 251,
        "draws_max": 812,
        "triangles": 655291,
        "triangles_max": 2829557,
        "geometries": 4651,
        "textures": 315,
        "programs": 92,
        "heap_mb": -1,
        "width": 2112,
        "height": 2000,
        "pixel_ratio": 2,
        "quality": quality,
        "focused": true,
        "follow": false,
        "warming": false,
        "restores": 1,
        "errors": 2,
        "panels": panels,
    })
}

#[tokio::test]
async fn the_screen_reports_its_frame_stats_into_the_log_as_numbers_and_known_panels() {
    let w = start().await;
    let sent = w
        .http
        .post(w.url(FRAME_STATS_ROUTE))
        .header("origin", w.origin())
        .json(&frames(json!(["go", "chat", "<script>", "games"]), "high"))
        .send()
        .await
        .unwrap();
    assert_eq!(sent.status().as_u16(), 204);
    let line = w.logs.all().lines().find(|l| l.contains("\"frame_stats\"")).map(str::to_string).unwrap();
    assert!(!line.contains("script"));
    let v: Value = serde_json::from_str(&line).unwrap();
    assert_eq!(v["window_ms"], 30012);
    assert_eq!(v["frames"], 1790);
    assert_eq!(v["paced"], 1780);
    assert_eq!(v["fps"], 60);
    assert_eq!(v["p50_us"], 16750);
    assert_eq!(v["p95_us"], 21250);
    assert_eq!(v["p99_us"], 34500);
    assert_eq!(v["max_us"], 61370);
    assert_eq!(v["long"], 4);
    assert_eq!(v["work_p50_us"], 3500);
    assert_eq!(v["work_max_us"], 19120);
    assert_eq!(v["draws"], 251);
    assert_eq!(v["draws_max"], 812);
    assert_eq!(v["triangles_max"], 2829557);
    assert_eq!(v["geometries"], 4651);
    assert_eq!(v["programs"], 92);
    assert_eq!(v["heap_mb"], -1);
    assert_eq!(v["canvas_w"], 2112);
    assert_eq!(v["dpr_pct"], 200);
    assert_eq!(v["quality"], "high");
    assert_eq!(v["focused"], 1);
    assert_eq!(v["follow"], 0);
    assert_eq!(v["warming"], 0);
    assert_eq!(v["restores"], 1);
    assert_eq!(v["errors"], 2);
    assert_eq!(v["panels"], "chat-games-go");

    let odd = w
        .http
        .post(w.url(FRAME_STATS_ROUTE))
        .header("origin", w.origin())
        .json(&frames(json!([]), "ultra"))
        .send()
        .await
        .unwrap();
    assert_eq!(odd.status().as_u16(), 204);
    let last = w.logs.all().lines().rfind(|l| l.contains("\"frame_stats\"")).map(str::to_string).unwrap();
    let v: Value = serde_json::from_str(&last).unwrap();
    assert_eq!(v["quality"], "other");
    assert_eq!(v["panels"], "none");
}

#[tokio::test]
async fn frame_stats_from_another_origin_or_a_broken_body_write_nothing() {
    let w = start().await;
    let foreign = w
        .http
        .post(w.url(FRAME_STATS_ROUTE))
        .header("origin", "https://example.com")
        .json(&frames(json!(["chat"]), "high"))
        .send()
        .await
        .unwrap();
    assert_eq!(foreign.status().as_u16(), 403);
    let broken = w
        .http
        .post(w.url(FRAME_STATS_ROUTE))
        .header("origin", w.origin())
        .header("content-type", "application/json")
        .body("{\"frames\":")
        .send()
        .await
        .unwrap();
    assert_eq!(broken.status().as_u16(), 400);
    assert!(!w.logs.all().contains("frame_stats"));
}

fn snapped(phase: &str) -> Value {
    json!({
        "actor": "agent",
        "kind": "jump",
        "from_x": 21.5,
        "from_y": 16.25,
        "to_x": 22.75,
        "to_y": 16.25,
        "distance_m": 1.25,
        "dt_ms": 16.7,
        "move": "kafe_eat.omelette",
        "phase": phase,
        "segment_ms": 1_766_400_000_000_i64,
        "prev_move": "kafe_drink.latte",
        "prev_phase": "exit",
        "prev_segment_ms": 1_766_399_990_000_i64,
        "activity": "eat <b>",
        "reconnect_ms": -1,
        "return_ms": 4200,
        "frames": 12,
        "span_ms": 410,
        "segment_speed_mms": 2150,
    })
}

#[tokio::test]
async fn the_screen_reports_a_snap_into_the_log_with_its_actor_positions_segments_and_activity() {
    let w = start().await;
    let sent = w
        .http
        .post(w.url(SNAP_ROUTE))
        .header("origin", w.origin())
        .json(&snapped("enter"))
        .send()
        .await
        .unwrap();
    assert_eq!(sent.status().as_u16(), 204);
    let line = w.logs.all().lines().find(|l| l.contains("\"snap\"")).map(str::to_string).unwrap();
    let v: Value = serde_json::from_str(&line).unwrap();
    assert_eq!(v["actor"], "agent");
    assert_eq!(v["kind"], "jump");
    assert_eq!(v["from_x_mm"], 21500);
    assert_eq!(v["to_x_mm"], 22750);
    assert_eq!(v["distance_mm"], 1250);
    assert_eq!(v["dt_ms"], 17);
    assert_eq!(v["move"], "kafe_eat-omelette");
    assert_eq!(v["phase"], "enter");
    assert_eq!(v["prev_move"], "kafe_drink-latte");
    assert_eq!(v["prev_phase"], "exit");
    assert_eq!(v["prev_segment_ms"], 1_766_399_990_000_i64);
    assert_eq!(v["activity"], "eat-b");
    assert_eq!(v["reconnect_ms"], -1);
    assert_eq!(v["return_ms"], 4200);
    assert_eq!(v["frames"], 12);
    assert_eq!(v["span_ms"], 410);
    assert_eq!(v["segment_speed_mms"], 2150);

    let odd = w
        .http
        .post(w.url(SNAP_ROUTE))
        .header("origin", w.origin())
        .json(&snapped("<script>"))
        .send()
        .await
        .unwrap();
    assert_eq!(odd.status().as_u16(), 204);
    let last = w.logs.all().lines().rfind(|l| l.contains("\"snap\"")).map(str::to_string).unwrap();
    assert!(!last.contains("script"));
    let v: Value = serde_json::from_str(&last).unwrap();
    assert_eq!(v["phase"], "other");
}

#[tokio::test]
async fn a_snap_from_another_origin_or_a_broken_body_writes_nothing() {
    let w = start().await;
    let foreign = w
        .http
        .post(w.url(SNAP_ROUTE))
        .header("origin", "https://example.com")
        .json(&snapped("loop"))
        .send()
        .await
        .unwrap();
    assert_eq!(foreign.status().as_u16(), 403);
    let broken = w
        .http
        .post(w.url(SNAP_ROUTE))
        .header("origin", w.origin())
        .header("content-type", "application/json")
        .body("{\"actor\":")
        .send()
        .await
        .unwrap();
    assert_eq!(broken.status().as_u16(), 400);
    assert!(!w.logs.all().contains("\"snap\""));
}

#[tokio::test]
async fn a_render_error_is_logged_as_code_text_only() {
    let w = start().await;
    let sent = w
        .http
        .post(w.url(RENDER_ERROR_ROUTE))
        .header("origin", w.origin())
        .json(&json!({
            "message": "TypeError: null is not an object (evaluating 't.boundingSphere')\n<img src=x onerror=alert(1)> \"quoted\" {json}",
            "stack": "intersectsObject@three.core.js:26085:18 | render@main.ts:900",
            "mesh": "plaj.stock.rest",
            "repeats": 3,
            "quarantined": 1,
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(sent.status().as_u16(), 204);
    let line = w.logs.all().lines().find(|l| l.contains("\"render_error\"")).map(str::to_string).unwrap();
    let v: Value = serde_json::from_str(&line).unwrap();
    let message = v["message"].as_str().unwrap();
    assert!(message.starts_with("TypeError: null is not an object (evaluating 't.boundingSphere')"));
    assert!(!message.contains('"') && !message.contains('{') && !message.contains('\n'));
    assert_eq!(v["stack"], "intersectsObject@three.core.js:26085:18 | render@main.ts:900");
    assert_eq!(v["mesh"], "plaj.stock.rest");
    assert_eq!(v["repeats"], 3);
    assert_eq!(v["quarantined"], 1);
    let long = "x".repeat(1000);
    w.http
        .post(w.url(RENDER_ERROR_ROUTE))
        .header("origin", w.origin())
        .json(&json!({ "message": long, "stack": "", "mesh": "", "repeats": 1, "quarantined": 0 }))
        .send()
        .await
        .unwrap();
    let last = w.logs.all().lines().rfind(|l| l.contains("\"render_error\"")).map(str::to_string).unwrap();
    let v: Value = serde_json::from_str(&last).unwrap();
    assert_eq!(v["message"].as_str().unwrap().len(), crate::log::TEXT_CHARS);
}

fn hitched(kind: &str, part: &str) -> Value {
    json!({
        "actor": "venue:restoran_robot_hall",
        "kind": kind,
        "part": part,
        "value": 94.2,
        "limit": 9.0,
        "kinds": "corner-speed-<b>",
        "x": 41.25,
        "y": 12.5,
        "move": "walk",
        "phase": "walk",
        "segment_ms": 1_766_400_000_000_i64,
        "prev_move": "kafe_eat.omelette",
        "prev_phase": "exit",
        "prev_segment_ms": 1_766_399_990_000_i64,
        "activity": "eat <b>",
        "reconnect_ms": -1,
        "return_ms": 4200,
        "frames": 3,
        "span_ms": 50,
    })
}

#[tokio::test]
async fn the_screen_reports_a_hitch_into_the_log_with_its_kind_part_measure_and_segments() {
    let w = start().await;
    let sent = w
        .http
        .post(w.url(HITCH_ROUTE))
        .header("origin", w.origin())
        .json(&hitched("corner", "root"))
        .send()
        .await
        .unwrap();
    assert_eq!(sent.status().as_u16(), 204);
    let line = w.logs.all().lines().find(|l| l.contains("\"hitch\"")).map(str::to_string).unwrap();
    let v: Value = serde_json::from_str(&line).unwrap();
    assert_eq!(v["actor"], "venue-restoran_robot_hall");
    assert_eq!(v["kind"], "corner");
    assert_eq!(v["part"], "root");
    assert_eq!(v["value_milli"], 94200);
    assert_eq!(v["limit_milli"], 9000);
    assert_eq!(v["kinds"], "speed-corner");
    assert_eq!(v["x_mm"], 41250);
    assert_eq!(v["y_mm"], 12500);
    assert_eq!(v["move"], "walk");
    assert_eq!(v["phase"], "walk");
    assert_eq!(v["prev_move"], "kafe_eat-omelette");
    assert_eq!(v["prev_phase"], "exit");
    assert_eq!(v["activity"], "eat-b");
    assert_eq!(v["frames"], 3);
    assert_eq!(v["span_ms"], 50);

    let pop = w
        .http
        .post(w.url(HITCH_ROUTE))
        .header("origin", w.origin())
        .json(&hitched("pop", "hand.R"))
        .send()
        .await
        .unwrap();
    assert_eq!(pop.status().as_u16(), 204);
    let odd = w
        .http
        .post(w.url(HITCH_ROUTE))
        .header("origin", w.origin())
        .json(&hitched("<script>", "<script>"))
        .send()
        .await
        .unwrap();
    assert_eq!(odd.status().as_u16(), 204);
    let lines: Vec<Value> = w
        .logs
        .all()
        .lines()
        .filter(|l| l.contains("\"hitch\""))
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(lines[1]["part"], "hand-R");
    assert!(!w.logs.all().contains("script"));
    assert_eq!(lines[2]["kind"], "other");
    assert_eq!(lines[2]["part"], "other");
}

#[tokio::test]
async fn a_hitch_from_another_origin_or_a_broken_body_writes_nothing() {
    let w = start().await;
    let foreign = w
        .http
        .post(w.url(HITCH_ROUTE))
        .header("origin", "https://example.com")
        .json(&hitched("stop", "root"))
        .send()
        .await
        .unwrap();
    assert_eq!(foreign.status().as_u16(), 403);
    let broken = w
        .http
        .post(w.url(HITCH_ROUTE))
        .header("origin", w.origin())
        .header("content-type", "application/json")
        .body("{\"actor\":")
        .send()
        .await
        .unwrap();
    assert_eq!(broken.status().as_u16(), 400);
    assert!(!w.logs.all().contains("\"hitch\""));
}
