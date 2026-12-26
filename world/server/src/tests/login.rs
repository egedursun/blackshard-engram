use std::time::Duration;

use serde_json::{json, Value};

use crate::testkit::{of_type, quick, start, start_with};

#[tokio::test(flavor = "multi_thread")]
async fn a_good_key_gets_an_http_only_strict_cookie_and_the_connections_are_listed() {
    let w = start().await;
    let (fake, c) = w.profile("Ev profili").await;
    let (_other, d) = w.profile("İş profili").await;
    let listed: Value = w.http.get(w.url("/api/connections")).send().await.unwrap().json().await.unwrap();
    assert_eq!(
        listed,
        json!([{ "connection_id": c, "name": "Ev profili", "engram": null }, { "connection_id": d, "name": "İş profili", "engram": null }])
    );
    let key = fake.key("k1", Some("p1"));
    let login = w.login(c, &key).await;
    assert_eq!(login.status, 200);
    let parts: Vec<&str> = login.set_cookie.split(';').map(str::trim).collect();
    assert!(
        parts.contains(&"HttpOnly") && parts.contains(&"SameSite=Strict") && parts.contains(&"Path=/"),
        "{}",
        login.set_cookie
    );
    assert!(
        !parts.iter().any(|p| p.starts_with("Max-Age") || p.starts_with("Expires")),
        "the cookie ends with the screen session"
    );
    let cookie = login.cookie.unwrap();
    assert!(!cookie.contains(&key));
    assert_eq!(login.body["connection_id"], c);
    let settings = w
        .http
        .get(w.url("/api/settings"))
        .header("cookie", format!("engram_world={cookie}"))
        .send()
        .await
        .unwrap();
    assert_eq!(settings.status(), 200);
    let settings = settings.json::<Value>().await.unwrap();
    assert_eq!(
        (
            &settings["show_app_chats"],
            &settings["walk_mode"],
            &settings["walk_speed"],
            &settings["copies"]
        ),
        (&json!(false), &json!("walk"), &json!(2.0), &json!(4))
    );
    assert_eq!(
        (
            &settings["forced_below"],
            &settings["leisure"],
            &settings["leisure_gap_min"],
            &settings["leisure_gap_max"]
        ),
        (&json!(10), &json!(true), &json!(1), &json!(3))
    );
    assert_eq!(settings["needs"].as_array().unwrap().len(), 7);
    let anonymous = w.http.get(w.url("/api/settings")).send().await.unwrap();
    assert_eq!(anonymous.status(), 401);
    assert_eq!(anonymous.json::<Value>().await.unwrap()["error"]["code"], "not_signed_in");
    let mut screen = w.screen(&cookie).await;
    let snapshot = screen.until("snapshot", of_type("snapshot")).await;
    assert_eq!(snapshot["event"]["world"]["world_id"], login.body["world_id"]);
    assert!(snapshot["event"]["world"]["open"].as_bool().unwrap());
    let unknown = w.login(9999, &key).await;
    assert_eq!((unknown.status, unknown.body["error"]["code"].clone()), (404, json!("unknown_connection")));
}

#[tokio::test(flavor = "multi_thread")]
async fn failed_keys_are_limited_to_five_a_minute_per_address() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    assert_eq!(w.login(c, &key).await.status, 200, "good keys are never counted");
    for attempt in 0..5 {
        let wrong = w.login(c, &format!("bsk_wrong{attempt}")).await;
        assert_eq!(
            (wrong.status, wrong.body["error"]["code"].clone()),
            (401, json!("invalid_key")),
            "attempt {attempt}"
        );
    }
    let sixth = w.login(c, "bsk_wrong5").await;
    assert_eq!((sixth.status, sixth.body["error"]["code"].clone()), (429, json!("rate_limited")));
    assert_eq!(w.login(c, &key).await.status, 429, "the address waits even with a good key");
    let short = start_with(crate::rules::Rules {
        login_window_ms: 3_000,
        ..quick()
    })
    .await;
    let (fake, c) = short.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    for _ in 0..5 {
        assert_eq!(short.login(c, "bsk_wrong").await.status, 401);
    }
    assert_eq!(short.login(c, &key).await.status, 429);
    tokio::time::sleep(Duration::from_millis(short.app.rules.login_window_ms + 100)).await;
    assert_eq!(short.login(c, &key).await.status, 200, "the window slides");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_unreachable_blackshard_is_not_a_failed_key() {
    let w = start().await;
    let closed = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", closed.local_addr().unwrap());
    drop(closed);
    let (c, _) = w.app.add_connection("kapalı", &base).unwrap();
    for _ in 0..=crate::rules::RULES.login_failures {
        let login = w.login(c, "bsk_any").await;
        assert_eq!((login.status, login.body["error"]["code"].clone()), (503, json!("unreachable")));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_sign_in_while_the_connections_profile_is_locked_says_so_is_not_a_failed_key_and_works_once_it_opens() {
    let w = start().await;
    let (fake, c) = w.profile("Test").await;
    let first = fake.key("k1", None);
    let second = fake.key("k2", None);
    assert_eq!(w.login(c, &first).await.status, 200);
    assert_eq!(w.login(c, &second).await.status, 200, "two keys of one profile, two worlds on one connection");
    fake.lock_profile(true);
    for key in [first.as_str(), second.as_str(), "bsk_never_seen"] {
        for _ in 0..=crate::rules::RULES.login_failures {
            let login = w.login(c, key).await;
            assert_eq!(
                (login.status, login.body["error"]["code"].clone()),
                (503, json!("blackshard_locked")),
                "BlackShard answered, so it is not unreachable"
            );
            assert!(login.cookie.is_none());
        }
    }
    fake.lock_profile(false);
    assert_eq!(w.login(c, &second).await.status, 200, "the profile is open again and no attempt was counted");
    let unknown = w.login(c, "bsk_never_seen").await;
    assert_eq!(
        (unknown.status, unknown.body["error"]["code"].clone()),
        (401, json!("invalid_key")),
        "an open profile tells an unknown key apart"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn only_a_blackshard_that_doesnt_answer_at_all_is_unreachable_at_sign_in() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", None);
    fake.switch_services(false, true);
    let off = w.login(c, &key).await;
    assert_eq!((off.status, off.body["error"]["code"].clone()), (503, json!("api_off")));
    fake.switch_services(true, true);
    let stranger = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", stranger.local_addr().unwrap());
    tokio::spawn(async move {
        let app = axum::Router::new().fallback(|| async { (axum::http::StatusCode::INTERNAL_SERVER_ERROR, "no") });
        let _ = axum::serve(stranger, app).await;
    });
    let (other, _) = w.app.add_connection("başka", &base).unwrap();
    let foreign = w.login(other, &key).await;
    assert_eq!((foreign.status, foreign.body["error"]["code"].clone()), (502, json!("not_blackshard")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_foreign_origin_is_refused_for_http_and_the_screen_socket() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let foreign = w.login_from(c, &key, Some("http://evil.example")).await;
    assert_eq!((foreign.status, foreign.body["error"]["code"].clone()), (403, json!("origin_refused")));
    assert!(foreign.cookie.is_none());
    let own = format!("http://127.0.0.1:{}", w.addr.port());
    let login = w.login_from(c, &key, Some(&own)).await;
    assert_eq!(login.status, 200);
    let dev = w
        .login_from(c, &key, Some(&format!("http://localhost:{}", crate::rules::RULES.dev_screen_port)))
        .await;
    assert_eq!(dev.status, 200);
    let cookie = login.cookie.unwrap();
    assert!(w.screen_from(&cookie, Some("http://evil.example")).await.is_err());
    assert!(w.screen_from(&cookie, Some(&own)).await.is_ok());
    let mcp_from_browser = w
        .http
        .post(w.mcp())
        .header("origin", own.as_str())
        .header("authorization", "Bearer nope")
        .send()
        .await
        .unwrap();
    assert_eq!(mcp_from_browser.status(), 401);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_session_check_answers_200_whether_or_not_someone_is_signed_in() {
    let w = start().await;
    let (fake, c) = w.profile("Ev profili").await;
    let anonymous = w.http.get(w.url("/api/session")).send().await.unwrap();
    assert_eq!(anonymous.status(), 200);
    assert_eq!(anonymous.json::<Value>().await.unwrap(), json!({ "signed_in": false }));
    let stale = w.http.get(w.url("/api/session")).header("cookie", "engram_world=gone").send().await.unwrap();
    assert_eq!(stale.status(), 200);
    assert!(stale.headers().get("set-cookie").unwrap().to_str().unwrap().contains("Max-Age=0"));
    assert_eq!(stale.json::<Value>().await.unwrap(), json!({ "signed_in": false }));
    let login = w.login(c, &fake.key("k1", Some("p1"))).await;
    let cookie = login.cookie.unwrap();
    let signed = w
        .http
        .get(w.url("/api/session"))
        .header("cookie", format!("engram_world={cookie}"))
        .send()
        .await
        .unwrap();
    assert_eq!(signed.status(), 200);
    assert_eq!(signed.json::<Value>().await.unwrap(), json!({ "signed_in": true }));
}
