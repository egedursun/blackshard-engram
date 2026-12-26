use serde_json::{json, Value};

use super::body::{scene, Scene};
use crate::rules::{FILTER_NAMES_MAX, MESSAGE_CHARS_MAX, SEARCH_CHARS_MAX, SEARCH_WORDS_MAX};
use crate::testkit::quick;

async fn get(sc: &Scene, path: &str) -> (u16, Value) {
    let answer =
        sc.w.http
            .get(sc.w.url(path))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap();
    (answer.status().as_u16(), answer.json().await.unwrap_or(Value::Null))
}

async fn post(sc: &Scene, path: &str, body: &str) -> (u16, Value) {
    let answer =
        sc.w.http
            .post(sc.w.url(path))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .header("content-type", "application/json")
            .body(body.to_string())
            .send()
            .await
            .unwrap();
    (answer.status().as_u16(), answer.json().await.unwrap_or(Value::Null))
}

fn refused(v: &Value) -> bool {
    v["event"]["type"] == "refused"
}

#[tokio::test(flavor = "multi_thread")]
async fn a_report_that_is_not_an_object_is_refused_with_a_code_and_the_server_keeps_answering() {
    let sc = scene(quick()).await;
    for body in ["[]", "1", "\"x\"", "true", "null"] {
        let (status, answer) = post(&sc, "/api/collective/any-chat/report", body).await;
        assert_eq!((status, answer["error"]["code"].as_str()), (400, Some("bad_request")), "{body}: {answer}");
    }
    assert_eq!(get(&sc, "/api/session").await.0, 200, "the server still answers");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_page_offset_past_what_a_number_can_hold_is_refused_with_a_code() {
    let sc = scene(quick()).await;
    for path in [
        "/api/conversations?offset=18446744073709551615",
        "/api/conversations?offset=9223372036854775808",
    ] {
        let (status, answer) = get(&sc, path).await;
        assert_eq!((status, answer["error"]["code"].as_str()), (400, Some("bad_request")), "{path}: {answer}");
    }
    let (status, answer) = get(&sc, "/api/conversations?offset=9223372036854775807").await;
    assert_eq!(status, 200, "{answer}");
    assert!(answer["next_offset"].is_null(), "{answer}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_search_query_over_its_length_or_word_limit_is_refused_before_it_reaches_the_index() {
    let sc = scene(quick()).await;
    let long = "a".repeat(SEARCH_CHARS_MAX + 1);
    let many = vec!["kelime"; SEARCH_WORDS_MAX + 1].join("%20");
    for (path, code) in [
        (format!("/api/conversations?query={long}"), "bad_request"),
        (format!("/api/conversations?query={many}"), "bad_request"),
        (format!("/api/activity?query={long}"), "activity_bad_input"),
        (format!("/api/activity?query={many}"), "activity_bad_input"),
    ] {
        let (status, answer) = get(&sc, &path).await;
        assert_eq!((status, answer["error"]["code"].as_str()), (400, Some(code)), "{answer}");
    }
    let fits = vec!["kelime"; SEARCH_WORDS_MAX].join("%20");
    assert_eq!(get(&sc, &format!("/api/conversations?query={fits}")).await.0, 200);
    assert_eq!(get(&sc, &format!("/api/activity?query={fits}")).await.0, 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_activity_filter_with_too_many_names_or_a_time_out_of_range_is_refused_with_a_code() {
    let sc = scene(quick()).await;
    let names = vec!["web_search"; FILTER_NAMES_MAX + 1].join(",");
    for path in [
        format!("/api/activity?names={names}"),
        format!("/api/activity?items={names}"),
        "/api/activity?from=99999999999999999-01-01".to_string(),
        "/api/activity?from=10000-01-01".to_string(),
        "/api/activity?from=2026-01-01T00:00:00%2B99999999:00".to_string(),
        "/api/activity?to=2026-01-01T00:00:00-19:00".to_string(),
        "/api/activity?to=2026-01-01T00:00:00%2B01:60".to_string(),
    ] {
        let (status, answer) = get(&sc, &path).await;
        assert_eq!(
            (status, answer["error"]["code"].as_str()),
            (400, Some("activity_bad_input")),
            "{path}: {answer}"
        );
    }
    let names = vec!["web_search"; FILTER_NAMES_MAX].join(",");
    assert_eq!(get(&sc, &format!("/api/activity?names={names}")).await.0, 200);
    assert_eq!(get(&sc, "/api/activity?from=2026-01-01T00:00:00%2B14:00").await.0, 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_screen_frame_that_is_not_a_known_message_is_refused_and_the_screen_keeps_working() {
    let mut sc = scene(quick()).await;
    for frame in [
        "not json".to_string(),
        json!({ "type": "no_such_message" }).to_string(),
        json!({ "type": "send" }).to_string(),
    ] {
        let from = sc.s.seen.len();
        sc.s.say_text(&frame).await;
        loop {
            let next = sc.s.next().await.expect("the screen stays open");
            if refused(&next) {
                assert_eq!(next["event"]["error"]["code"], "bad_request", "{frame}");
                break;
            }
        }
        assert!(sc.s.seen.len() > from);
    }
    assert_eq!(get(&sc, "/api/session").await.0, 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_message_over_its_length_limit_is_refused_before_it_is_stored() {
    let mut sc = scene(quick()).await;
    let before = sc.w.app.db().query_row("SELECT count(*) FROM messages", [], |r| r.get::<_, i64>(0)).unwrap();
    sc.s.say(json!({ "type": "send", "text": "a".repeat(MESSAGE_CHARS_MAX + 1) })).await;
    let said = sc.s.until("the refusal", refused).await;
    assert_eq!(said["event"]["error"]["code"], "message_too_long");
    let after = sc.w.app.db().query_row("SELECT count(*) FROM messages", [], |r| r.get::<_, i64>(0)).unwrap();
    assert_eq!(after, before, "nothing is stored");
}

#[tokio::test(flavor = "multi_thread")]
async fn opening_a_conversation_that_is_not_this_worlds_is_refused() {
    let mut sc = scene(quick()).await;
    sc.s.say(json!({ "type": "conversation_open", "conversation_id": 987_654 })).await;
    let said = sc.s.until("the refusal", refused).await;
    assert_eq!(said["event"]["error"]["code"], "unknown_conversation");
}
