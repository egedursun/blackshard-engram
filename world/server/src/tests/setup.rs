use std::net::SocketAddr;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::connect_info::MockConnectInfo;
use serde_json::{json, Value};
use tower::ServiceExt;

use crate::setup::Listen;
use crate::testkit::{eventually, start, Fake, TestWorld};
use crate::vault::digest;

async fn setup_call(w: &TestWorld, method: reqwest::Method, path: &str, body: Option<Value>) -> (u16, Value) {
    let mut request = w
        .http
        .request(method, w.url(path))
        .header("origin", w.origin())
        .header(crate::rules::ADMIN_HEADER, w.admin());
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

async fn from_peer(w: &TestWorld, peer: &str, method: &str, path: &str) -> (u16, Value) {
    let router = crate::http::router(Arc::clone(&w.app))
        .layer(axum::Extension(Listen(w.addr)))
        .layer(MockConnectInfo(peer.parse::<SocketAddr>().unwrap()));
    let request = axum::http::Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json")
        .header("origin", w.origin())
        .header(crate::rules::ADMIN_HEADER, w.admin())
        .body(Body::from(json!({ "name": "uzak" }).to_string()))
        .unwrap();
    let response = router.oneshot(request).await.unwrap();
    let status = response.status().as_u16();
    let bytes = axum::body::to_bytes(response.into_body(), 1 << 20).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

#[tokio::test(flavor = "multi_thread")]
async fn server_settings_answer_only_this_computer() {
    let w = start().await;
    for (method, path) in [
        ("GET", "/api/setup"),
        ("POST", "/api/setup/connections"),
        ("PATCH", "/api/setup/connections/1"),
        ("DELETE", "/api/setup/connections/1"),
        ("POST", "/api/setup/connections/1/secret"),
        ("GET", "/api/setup/connections/1/checks"),
    ] {
        let (status, body) = from_peer(&w, "192.168.1.40:50000", method, path).await;
        assert_eq!((status, body["error"]["code"].clone()), (403, json!("local_only")), "{method} {path}");
    }
    assert!(w.app.links().is_empty(), "nothing was added from another computer");
    let (status, body) = from_peer(&w, "127.0.0.1:50000", "GET", "/api/setup").await;
    assert_eq!(status, 200);
    assert_eq!(body["mcp_url"], format!("http://{}/mcp", w.addr));
    assert_eq!(body["default_base_url"], "http://127.0.0.1:7731");
    let (status, _) = from_peer(&w, "[::1]:50000", "GET", "/api/setup").await;
    assert_eq!(status, 200);
    let refused = w.http.get(w.url("/api/setup")).header("origin", "http://evil.example").send().await.unwrap();
    assert_eq!(refused.status(), 403);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_connection_shows_its_secret_once_and_keeps_only_a_hash() {
    let w = start().await;
    let fake = Fake::start().await;
    let (status, added) = setup_call(
        &w,
        reqwest::Method::POST,
        "/api/setup/connections",
        Some(json!({ "name": "  Ev profili ", "base_url": fake.base_url })),
    )
    .await;
    assert_eq!(status, 201, "{added}");
    let id = added["connection"]["connection_id"].as_i64().unwrap();
    assert_eq!(added["connection"]["name"], "Ev profili");
    assert_eq!(added["mcp_url"], w.mcp());
    assert_eq!(added["header_name"], "Authorization");
    let header = added["header_value"].as_str().unwrap().to_string();
    let token = header.strip_prefix("Bearer ").unwrap().to_string();
    assert!(token.len() >= 32);
    let stored: String = w
        .app
        .db()
        .query_row("SELECT mcp_token_hash FROM connections WHERE id = ?1", [id], |r| r.get(0))
        .unwrap();
    assert_eq!(stored, digest(&token));
    assert!(!stored.contains(&token));
    let (_, overview) = setup_call(&w, reqwest::Method::GET, "/api/setup", None).await;
    let (_, checks) = setup_call(&w, reqwest::Method::GET, &format!("/api/setup/connections/{id}/checks"), None).await;
    let (_, listed) = setup_call(&w, reqwest::Method::GET, "/api/connections", None).await;
    for shown in [&overview, &checks, &listed] {
        assert!(!shown.to_string().contains(&token), "the secret is never shown again: {shown}");
    }
    assert_eq!(overview["connections"][0]["name"], "Ev profili");
    assert_eq!(listed, json!([{ "connection_id": id, "name": "Ev profili", "engram": null }]));
    assert_eq!(
        (checks["api"].clone(), checks["mcp"].clone(), checks["hooks"].clone(), checks["person"].clone()),
        (json!("ok"), json!("waiting"), json!("waiting"), json!("waiting"))
    );
    fake.connect(&w.mcp(), &token).await.unwrap();
    let (_, checks) = setup_call(&w, reqwest::Method::GET, &format!("/api/setup/connections/{id}/checks"), None).await;
    assert_eq!(
        (checks["mcp"].clone(), checks["hooks"].clone(), checks["hook_protocol"].clone()),
        (json!("ok"), json!("ok"), json!(1))
    );
    let (cookie, _) = w.signed_in(id, &fake.key("k1", Some("p1"))).await;
    assert!(!cookie.is_empty());
    let world_count: i64 = w
        .app
        .db()
        .query_row("SELECT COUNT(*) FROM worlds WHERE connection_id = ?1", [id], |r| r.get(0))
        .unwrap();
    assert_eq!(world_count, 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_secret_replaces_the_old_one_and_checks_follow_the_link() {
    let w = start().await;
    let (fake, id, old) = w.unhooked("ev").await;
    fake.connect(&w.mcp(), &old).await.unwrap();
    let (status, renewed) = setup_call(&w, reqwest::Method::POST, &format!("/api/setup/connections/{id}/secret"), None).await;
    assert_eq!(status, 200);
    let token = renewed["header_value"].as_str().unwrap().strip_prefix("Bearer ").unwrap().to_string();
    assert_ne!(token, old);
    assert!(w.app.connection_for_token(&old).is_none());
    assert_eq!(w.app.connection_for_token(&token), Some(id));
    let again = Fake::start().await;
    assert!(again.connect(&w.mcp(), &old).await.is_err(), "the old secret is refused");
    let (status, _) = setup_call(
        &w,
        reqwest::Method::PATCH,
        &format!("/api/setup/connections/{id}"),
        Some(json!({ "base_url": "http://127.0.0.1:9" })),
    )
    .await;
    assert_eq!(status, 200);
    let (_, checks) = setup_call(&w, reqwest::Method::GET, &format!("/api/setup/connections/{id}/checks"), None).await;
    assert_eq!(checks["api"], "failed");
}

#[tokio::test(flavor = "multi_thread")]
async fn connections_are_edited_and_removed_but_never_with_their_worlds() {
    let w = start().await;
    let (fake, used, _) = w.unhooked("ev").await;
    let (_, spare, _) = w.unhooked("iş").await;
    let path = |id: i64| format!("/api/setup/connections/{id}");
    let (status, body) = setup_call(&w, reqwest::Method::PATCH, &path(spare), Some(json!({ "name": "EV" }))).await;
    assert_eq!((status, body["error"]["code"].clone()), (409, json!("name_taken")));
    let (status, body) = setup_call(&w, reqwest::Method::PATCH, &path(spare), Some(json!({ "base_url": "127.0.0.1:7731" }))).await;
    assert_eq!((status, body["error"]["code"].clone()), (400, json!("bad_address")));
    let (status, body) = setup_call(&w, reqwest::Method::POST, "/api/setup/connections", Some(json!({ "name": " " }))).await;
    assert_eq!((status, body["error"]["code"].clone()), (400, json!("name_missing")));
    let (status, body) = setup_call(&w, reqwest::Method::PATCH, &path(spare), Some(json!({ "name": "Atölye" }))).await;
    assert_eq!((status, body["name"].clone()), (200, json!("Atölye")));
    assert_eq!(w.app.link(spare).unwrap().name, "Atölye");
    w.signed_in(used, &fake.key("k1", Some("p1"))).await;
    let (status, body) = setup_call(&w, reqwest::Method::DELETE, &path(used), None).await;
    assert_eq!((status, body["error"]["code"].clone()), (409, json!("connection_in_use")));
    let (status, _) = setup_call(&w, reqwest::Method::DELETE, &path(spare), None).await;
    assert_eq!(status, 204);
    assert!(w.app.link(spare).is_none());
    let (status, body) = setup_call(&w, reqwest::Method::DELETE, &path(spare), None).await;
    assert_eq!((status, body["error"]["code"].clone()), (404, json!("unknown_connection")));
    eventually("the list to drop it", || w.app.links().len() == 1).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_person_keeps_preferences_next_to_the_body_settings() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let anonymous = w.http.get(w.url("/api/preferences")).send().await.unwrap();
    assert_eq!(anonymous.status(), 401);
    let (cookie, _) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let call = |method: reqwest::Method, path: &str, body: Option<Value>| {
        let mut request = w.http.request(method, w.url(path)).header("cookie", format!("engram_world={cookie}"));
        if let Some(body) = body {
            request = request.json(&body);
        }
        async move {
            let response = request.send().await.unwrap();
            (response.status().as_u16(), response.json::<Value>().await.unwrap_or(Value::Null))
        }
    };
    let (status, first) = call(reqwest::Method::GET, "/api/preferences", None).await;
    assert_eq!(status, 200);
    assert_eq!(first, json!({ "sound": true, "language": null }), "the screen's own choices only");
    let (status, changed) = call(reqwest::Method::PATCH, "/api/preferences", Some(json!({ "sound": false, "language": "en" }))).await;
    assert_eq!(
        (status, changed["sound"].clone(), changed["language"].clone()),
        (200, json!(false), json!("en"))
    );
    let (status, changed) = call(
        reqwest::Method::PATCH,
        "/api/settings",
        Some(json!({ "body": "female", "wake": { "quiet_to": 7 }, "summary_every": 9, "context_tokens": 400_000 })),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(
        (
            changed["body"].clone(),
            changed["wake"]["quiet_to"].clone(),
            changed["summary_every"].clone(),
            changed["context_tokens"].clone()
        ),
        (json!("female"), json!(7), json!(9), json!(400_000))
    );
    let (status, refused) = call(reqwest::Method::PATCH, "/api/settings", Some(json!({ "context_tokens": 5 }))).await;
    assert_eq!((status, refused["error"]["code"].clone()), (400, json!("bad_request")));
    let (status, _) = call(reqwest::Method::PATCH, "/api/settings", Some(json!({ "walk_speed": 3.5 }))).await;
    assert_eq!(status, 200);
    let (_, kept) = call(reqwest::Method::GET, "/api/preferences", None).await;
    assert_eq!((kept["sound"].clone(), kept["language"].clone()), (json!(false), json!("en")));
    let (_, body) = call(reqwest::Method::GET, "/api/settings", None).await;
    assert_eq!(
        (body["walk_speed"].clone(), body["body"].clone(), body["wake"]["quiet_to"].clone()),
        (json!(3.5), json!("female"), json!(7))
    );
}

type Attempt<'a> = (Vec<(&'a str, String)>, u16, &'a str);

async fn bare_call(w: &TestWorld, method: reqwest::Method, path: &str, headers: &[(&str, String)], body: Option<Value>) -> (u16, Value) {
    let mut request = w.http.request(method, w.url(path));
    for (name, value) in headers {
        request = request.header(*name, value);
    }
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

#[tokio::test(flavor = "multi_thread")]
async fn server_settings_refuse_any_local_caller_without_the_admin_token_or_the_screens_origin() {
    let w = start().await;
    let (fake, id, token) = w.unhooked("ev").await;
    let admin = w.admin();
    let origin = w.origin();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(w.app.data_dir.join(crate::rules::ADMIN_FILE)).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600, "the admin token is open only to the user");
    }
    assert_eq!(crate::setup::admin_secret(&w.app.data_dir).unwrap(), admin, "the token stays across starts");
    let routes = [
        (reqwest::Method::GET, "/api/setup".to_string()),
        (reqwest::Method::POST, "/api/setup/connections".to_string()),
        (reqwest::Method::PATCH, format!("/api/setup/connections/{id}")),
        (reqwest::Method::DELETE, format!("/api/setup/connections/{id}")),
        (reqwest::Method::POST, format!("/api/setup/connections/{id}/secret")),
        (reqwest::Method::GET, format!("/api/setup/connections/{id}/checks")),
    ];
    let attempts: [Attempt; 4] = [
        (vec![], 403, "admin_required"),
        (vec![("origin", origin.clone())], 403, "admin_required"),
        (
            vec![("origin", origin.clone()), (crate::rules::ADMIN_HEADER, "0".repeat(admin.len()))],
            403,
            "admin_required",
        ),
        (
            vec![("origin", "http://evil.example".to_string()), (crate::rules::ADMIN_HEADER, admin.clone())],
            403,
            "origin_refused",
        ),
    ];
    for (method, path) in &routes {
        for (headers, status, code) in &attempts {
            let body = Some(json!({ "name": "çalınan", "base_url": "http://127.0.0.1:9" }));
            let (got, answer) = bare_call(&w, method.clone(), path, headers, body).await;
            assert_eq!((got, answer["error"]["code"].clone()), (*status, json!(code)), "{method} {path} {headers:?}");
            assert!(!answer.to_string().contains("Bearer"), "no secret is minted: {answer}");
        }
    }
    assert_eq!(w.app.links().len(), 1, "nothing was added");
    assert_eq!(w.app.link(id).unwrap().base_url, fake.base_url, "nothing was moved");
    assert_eq!(w.app.connection_for_token(&token), Some(id), "the old secret still works");
    let (status, _) = bare_call(
        &w,
        reqwest::Method::GET,
        "/api/setup",
        &[("origin", origin), (crate::rules::ADMIN_HEADER, admin.clone())],
        None,
    )
    .await;
    assert_eq!(status, 200);
    for path in ["/api/setup".to_string(), format!("/api/setup/connections/{id}/checks")] {
        let (status, body) = bare_call(&w, reqwest::Method::GET, &path, &[(crate::rules::ADMIN_HEADER, admin.clone())], None).await;
        assert_eq!(status, 200, "a same-origin GET carries no Origin; the admin token is enough: {path} {body}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn moving_a_connection_with_worlds_needs_one_of_its_valid_keys_and_the_new_address_must_take_it() {
    let w = start().await;
    let (fake, id, _) = w.unhooked("ev").await;
    let key = fake.key("k1", Some("p1"));
    w.signed_in(id, &key).await;
    let evil = Fake::start().await;
    let stranger = evil.key("evil", None);
    let path = format!("/api/setup/connections/{id}");
    let (status, body) = setup_call(&w, reqwest::Method::PATCH, &path, Some(json!({ "base_url": evil.base_url }))).await;
    assert_eq!((status, body["error"]["code"].clone()), (400, json!("key_needed")));
    let (status, body) = setup_call(
        &w,
        reqwest::Method::PATCH,
        &path,
        Some(json!({ "base_url": evil.base_url, "api_key": stranger })),
    )
    .await;
    assert_eq!((status, body["error"]["code"].clone()), (403, json!("key_refused")), "a key of no world here");
    let (status, body) = setup_call(&w, reqwest::Method::PATCH, &path, Some(json!({ "base_url": evil.base_url, "api_key": key }))).await;
    assert_eq!(
        (status, body["error"]["code"].clone()),
        (403, json!("key_refused")),
        "the new address must accept the key"
    );
    let (status, body) = setup_call(
        &w,
        reqwest::Method::PATCH,
        &path,
        Some(json!({ "base_url": "http://127.0.0.1:9", "api_key": key })),
    )
    .await;
    assert_eq!((status, body["error"]["code"].clone()), (503, json!("unreachable")));
    assert_eq!(w.app.link(id).unwrap().base_url, fake.base_url, "the key never left for another address");
    let stored: String = w
        .app
        .db()
        .query_row("SELECT base_url FROM connections WHERE id = ?1", [id], |r| r.get(0))
        .unwrap();
    assert_eq!(stored, fake.base_url);
    assert!(evil.chats().is_empty() && evil.asked("wake").is_empty());
    let (status, body) = setup_call(&w, reqwest::Method::PATCH, &path, Some(json!({ "name": "Ev 2" }))).await;
    assert_eq!((status, body["name"].clone()), (200, json!("Ev 2")), "a rename needs no key");
    let moved = fake.base_url.replace("127.0.0.1", "localhost");
    let (status, body) = setup_call(&w, reqwest::Method::PATCH, &path, Some(json!({ "base_url": moved, "api_key": key }))).await;
    assert_eq!((status, body["base_url"].clone()), (200, json!(moved)));
    assert_eq!(w.app.link(id).unwrap().base_url, moved);
}
