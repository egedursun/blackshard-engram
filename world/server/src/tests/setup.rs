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
    assert_eq!(
        first,
        json!({ "sound": true, "language": null, "alerts": { "waiting": true, "triggers": true, "proactive": true, "robots": true }, "effort": null, "auto_speak": false }),
        "the screen's own choices only"
    );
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
    assert_eq!(
        (status, body["error"]["code"].clone()),
        (403, json!("key_refused")),
        "the saved key is tried by itself and the other profile refuses it"
    );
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
    let locked = Fake::start().await;
    locked.lock_profile(true);
    let (status, body) = setup_call(&w, reqwest::Method::PATCH, &path, Some(json!({ "base_url": locked.base_url, "api_key": key }))).await;
    assert_eq!(
        (status, body["error"]["code"].clone()),
        (503, json!("signed_out")),
        "a BlackShard that answers with a locked profile is not unreachable"
    );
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

async fn checks_of(w: &TestWorld, id: i64) -> Value {
    setup_call(w, reqwest::Method::GET, &format!("/api/setup/connections/{id}/checks"), None)
        .await
        .1
}

#[tokio::test(flavor = "multi_thread")]
async fn the_api_address_from_blackshard_drops_its_v1_and_step_one_passes_only_for_a_blackshard_that_answers_200_or_401() {
    let w = start().await;
    let fake = Fake::start().await;
    let (status, added) = setup_call(
        &w,
        reqwest::Method::POST,
        "/api/setup/connections",
        Some(json!({ "name": "Ev", "base_url": format!("{}/v1/", fake.base_url) })),
    )
    .await;
    assert_eq!(status, 201, "{added}");
    assert_eq!(added["connection"]["base_url"], fake.base_url, "the /v1 BlackShard shows is dropped");
    let id = added["connection"]["connection_id"].as_i64().unwrap();
    let checks = checks_of(&w, id).await;
    assert_eq!(
        (checks["api"].clone(), checks["api_detail"].clone()),
        (json!("ok"), json!("on")),
        "a 401 before any key means the API is on"
    );
    let (_, mcp) = setup_call(
        &w,
        reqwest::Method::POST,
        "/api/setup/connections",
        Some(json!({ "name": "Mcp", "base_url": format!("{}/mcp", fake.base_url) })),
    )
    .await;
    assert_eq!(mcp["connection"]["base_url"], fake.base_url, "the MCP address is cut back to the API too");
    let (_, other) = setup_call(
        &w,
        reqwest::Method::POST,
        "/api/setup/connections",
        Some(json!({ "name": "Evren", "base_url": w.origin() })),
    )
    .await;
    let checks = checks_of(&w, other["connection"]["connection_id"].as_i64().unwrap()).await;
    assert_eq!(
        (checks["api"].clone(), checks["api_detail"].clone()),
        (json!("failed"), json!("wrong_address")),
        "a 404 is a wrong address, not a pass: {checks}"
    );
    let (_, gone) = setup_call(
        &w,
        reqwest::Method::POST,
        "/api/setup/connections",
        Some(json!({ "name": "Yok", "base_url": "http://127.0.0.1:9" })),
    )
    .await;
    let checks = checks_of(&w, gone["connection"]["connection_id"].as_i64().unwrap()).await;
    assert_eq!((checks["api"].clone(), checks["api_detail"].clone()), (json!("failed"), json!("unreachable")));
}

#[tokio::test(flavor = "multi_thread")]
async fn with_a_key_step_one_checks_the_model_and_that_the_address_is_this_profiles() {
    let w = start().await;
    let (fake, id) = w.profile("ev").await;
    w.signed_in(id, &fake.key("k1", Some("p1"))).await;
    assert_eq!(checks_now(&w, id).await["api_detail"], "ready");
    fake.block_model(Some(crate::rules::BLOCKER_NO_MODEL));
    let checks = checks_now(&w, id).await;
    assert_eq!((checks["api"].clone(), checks["api_detail"].clone()), (json!("failed"), json!("no_model")));
    fake.block_model(None);
    let other = Fake::start().await;
    w.app.relink(id, &other.base_url);
    let checks = checks_now(&w, id).await;
    assert_eq!(
        (checks["api"].clone(), checks["api_detail"].clone()),
        (json!("failed"), json!("other_profile")),
        "another profile doesn't know this connection's key"
    );
    w.app.relink(id, &fake.base_url);
    assert_eq!(checks_now(&w, id).await["api_detail"], "ready");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_connection_whose_key_was_dropped_by_another_profile_can_still_be_moved_with_it_and_the_key_comes_back() {
    let w = start().await;
    let (fake, id, _) = w.unhooked("ev").await;
    let key = fake.key("k1", Some("p1"));
    w.signed_in(id, &key).await;
    let row = crate::store::key_by_hash(&w.app.db(), id, &digest(&key)).unwrap().unwrap();
    w.app.invalidate_key(row.id);
    let moved = format!("{}/v1", fake.base_url.replace("127.0.0.1", "localhost"));
    let (status, body) = setup_call(
        &w,
        reqwest::Method::PATCH,
        &format!("/api/setup/connections/{id}"),
        Some(json!({ "base_url": moved, "api_key": key })),
    )
    .await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["base_url"], moved.trim_end_matches("/v1"));
    assert!(
        crate::store::key_by_hash(&w.app.db(), id, &digest(&key)).unwrap().unwrap().invalid_at.is_none(),
        "the proven key is valid again"
    );
    assert_eq!(w.login(id, &key).await.status, 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_expired_key_is_told_apart_from_a_wrong_one_when_moving_and_signing_in() {
    let w = start().await;
    let (fake, id, _) = w.unhooked("ev").await;
    let key = fake.key("k1", Some("p1"));
    w.signed_in(id, &key).await;
    fake.expire("k1");
    let moved = fake.base_url.replace("127.0.0.1", "localhost");
    let (status, body) = setup_call(
        &w,
        reqwest::Method::PATCH,
        &format!("/api/setup/connections/{id}"),
        Some(json!({ "base_url": moved, "api_key": key })),
    )
    .await;
    assert_eq!((status, body["error"]["code"].clone()), (400, json!("key_expired")));
    let login = w.login(id, &key).await;
    assert_eq!((login.status, login.body["error"]["code"].clone()), (401, json!("key_expired")));
    assert!(login.body["error"]["tr"].as_str().unwrap().contains("BlackShard'da süresini uzat"));
    assert!(login.body["error"]["en"].as_str().unwrap().contains("“Active for”"));
    assert!(body["error"]["en"].as_str().unwrap().contains("“Active for”") && body["error"]["tr"].as_str().unwrap().contains("“Geçerlilik süresi”"));
    let wrong = w.login(id, "bsk_yanlis").await;
    assert_eq!(wrong.body["error"]["code"], "invalid_key");
    let fresh = fake.key("k2", Some("p1"));
    fake.limit(Some(30));
    let limited = w.login(id, &fresh).await;
    assert_eq!((limited.status, limited.body["error"]["code"].clone()), (429, json!("key_rate_limited")));
    assert!(limited.body["error"]["tr"].as_str().unwrap().contains("istek sınırını artır"));
}

#[tokio::test(flavor = "multi_thread")]
async fn step_three_compares_blackshards_own_protocol_with_the_worlds() {
    let w = start().await;
    let (fake, id, token) = w.unhooked("ev").await;
    fake.connect(&w.mcp(), &token).await.unwrap();
    let checks = checks_of(&w, id).await;
    assert_eq!(
        (
            checks["hooks"].clone(),
            checks["blackshard_hook_protocol"].clone(),
            checks["hook_protocol"].clone()
        ),
        (json!("ok"), json!(1), json!(1))
    );
    let silent = Fake::start().await;
    silent.speak_protocol(None);
    let (quiet, quiet_token) = w.app.add_connection("eski", &silent.base_url).unwrap();
    silent.connect(&w.mcp(), &quiet_token).await.unwrap();
    let checks = checks_of(&w, quiet).await;
    assert_eq!(checks["hooks"], "waiting", "no reported protocol is no match yet: {checks}");
    assert!(
        checks.get("blackshard_hook_protocol").is_none_or(Value::is_null),
        "an old BlackShard says nothing and the world claims no match: {checks}"
    );
    fake.send(crate::hooks::INFO, json!({})).await.unwrap();
    let checks = checks_of(&w, id).await;
    assert_eq!(
        (checks["hooks"].clone(), checks["blackshard_hook_protocol"].clone()),
        (json!("waiting"), Value::Null),
        "a BlackShard that stops reporting its protocol drops the saved one"
    );
    assert_eq!(
        crate::store::connections(&w.app.db())
            .unwrap()
            .into_iter()
            .find(|c| c.id == id)
            .unwrap()
            .their_protocol,
        None
    );
    let newer = Fake::start().await;
    newer.speak_protocol(Some(2));
    let (later, later_token) = w.app.add_connection("yeni", &newer.base_url).unwrap();
    assert!(
        newer.connect(&w.mcp(), &later_token).await.is_err(),
        "the fake compares the world's protocol with its own as BlackShard does"
    );
    let checks = checks_of(&w, later).await;
    assert_eq!(
        (checks["hooks"].clone(), checks["blackshard_hook_protocol"].clone()),
        (json!("failed"), json!(2))
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wrong_secret_gets_a_plain_401_and_step_two_says_the_header_was_refused() {
    let w = start().await;
    let (_, id, _) = w.unhooked("ev").await;
    let refused = w
        .http
        .post(w.mcp())
        .header("authorization", "Bearer yanlis")
        .header("accept", "application/json, text/event-stream")
        .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": { "name": "probe", "version": "1" } } }))
        .send()
        .await
        .unwrap();
    assert_eq!(refused.status(), 401);
    assert!(
        refused.headers().get("www-authenticate").is_none(),
        "no OAuth challenge, so BlackShard says the header is wrong"
    );
    let checks = checks_of(&w, id).await;
    assert_eq!((checks["mcp"].clone(), checks["mcp_refused"].clone()), (json!("failed"), json!(true)));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_mcp_and_hook_link_survive_a_restart_and_a_new_secret_resets_them() {
    let w = start().await;
    let (fake, id, token) = w.unhooked("ev").await;
    fake.connect(&w.mcp(), &token).await.unwrap();
    eventually("the link is saved", || {
        crate::store::connections(&w.app.db())
            .unwrap()
            .iter()
            .any(|c| c.id == id && c.linked && c.seen && c.their_protocol == Some(1))
    })
    .await;
    let reopened = crate::app::App::new(
        crate::db::open(&w.app.data_dir.join(crate::rules::DB_FILE)).unwrap(),
        &crate::vault::Memory::fresh(),
        crate::testkit::quick(),
        Arc::new(crate::log::Memory::default()),
    )
    .unwrap();
    let link = reopened.link(id).unwrap();
    assert_eq!((link.linked, link.seen, link.their_protocol), (true, true, Some(1)));
    assert_eq!(crate::app::App::hook_state(&link), crate::protocol::HookState::Linked);
    setup_call(&w, reqwest::Method::POST, &format!("/api/setup/connections/{id}/secret"), None).await;
    let saved = crate::store::connections(&w.app.db()).unwrap().into_iter().find(|c| c.id == id).unwrap();
    assert_eq!((saved.linked, saved.seen, saved.their_protocol), (false, false, None));
}

async fn patch_address(w: &TestWorld, id: i64, body: Value) -> (u16, Value) {
    setup_call(w, reqwest::Method::PATCH, &format!("/api/setup/connections/{id}"), Some(body)).await
}

async fn checks_now(w: &TestWorld, id: i64) -> Value {
    setup_call(w, reqwest::Method::GET, &format!("/api/setup/connections/{id}/checks?now=true"), None)
        .await
        .1
}

#[tokio::test(flavor = "multi_thread")]
async fn a_port_swap_between_profiles_never_locks_a_connection_since_the_move_proves_itself_with_the_saved_key() {
    let w = start().await;
    let (home, id) = w.profile("ev").await;
    let key = home.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(id, &key).await;
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", crate::testkit::of_type("snapshot")).await;
    let other = Fake::start().await;
    w.app.relink(id, &other.base_url);
    s.say(json!({ "type": "send", "text": "merhaba" })).await;
    let closed = s
        .until("the world closes", |v| v["event"]["type"] == "world_state" && v["event"]["open"] == false)
        .await;
    assert_eq!(closed["event"]["reason"]["code"], "key_other_profile", "{closed}");
    assert!(closed["event"]["reason"]["tr"].as_str().unwrap().contains("bu bağlantının profili olmayabilir"));
    let row = crate::store::key_by_hash(&w.app.db(), id, &digest(&key)).unwrap().unwrap();
    assert!(row.invalid_at.is_some(), "the key no longer opens the world at the wrong address");
    let login = w.login(id, &key).await;
    assert_eq!(
        (login.status, login.body["error"]["code"].clone()),
        (401, json!("key_other_profile")),
        "a key that worked here before points at the address, not at the key"
    );
    assert!(other.chats().is_empty());
    let (status, body) = patch_address(&w, id, json!({ "base_url": format!("{}/v1", home.base_url) })).await;
    assert_eq!(
        (status, body["base_url"].clone()),
        (200, json!(home.base_url)),
        "no key pasted and none on the screen: {body}"
    );
    assert!(crate::store::key_by_hash(&w.app.db(), id, &digest(&key)).unwrap().unwrap().invalid_at.is_none());
    let (cookie, _) = w.signed_in(id, &key).await;
    let mut s = w.screen(&cookie).await;
    assert_eq!(crate::tests::answered(&mut s, "geri döndüm").await["event"]["status"], "done");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_key_refused_where_another_key_of_the_connection_still_works_is_revoked() {
    let w = start().await;
    let (fake, id) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let k2 = fake.key("k2", Some("p2"));
    w.signed_in(id, &k2).await;
    let (cookie, _) = w.signed_in(id, &k1).await;
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", crate::testkit::of_type("snapshot")).await;
    fake.revoke("k1");
    s.say(json!({ "type": "send", "text": "merhaba" })).await;
    let closed = s
        .until("the world closes", |v| v["event"]["type"] == "world_state" && v["event"]["open"] == false)
        .await;
    assert_eq!(closed["event"]["reason"]["code"], "key_invalidated", "the address is verified by k2");
    assert_eq!(w.login(id, &k1).await.body["error"]["code"], "key_invalidated");
    assert_eq!(w.login(id, "bsk_hic_kullanilmadi").await.body["error"]["code"], "invalid_key");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_key_that_expires_mid_session_ends_it_as_expired_and_works_again_once_extended() {
    let w = start().await;
    let (fake, id) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(id, &key).await;
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", crate::testkit::of_type("snapshot")).await;
    fake.expire("k1");
    let from = s.mark();
    s.say(json!({ "type": "send", "text": "merhaba" })).await;
    let closed = s
        .until("the world closes", |v| v["event"]["type"] == "world_state" && v["event"]["open"] == false)
        .await;
    assert_eq!(closed["event"]["reason"]["code"], "key_expired");
    assert!(closed["event"]["reason"]["tr"].as_str().unwrap().contains("BlackShard'da süresini uzat"));
    assert!(closed["event"]["reason"]["en"].as_str().unwrap().contains("“Active for”"));
    let failed = s
        .until_from(from, "the refused answer", |v| {
            v["event"]["type"] == "message" && v["event"]["status"] == "error"
        })
        .await;
    assert_eq!(failed["event"]["error"]["error"]["code"], "key_expired");
    fake.extend("k1");
    let (cookie, _) = w.signed_in(id, &key).await;
    let mut s = w.screen(&cookie).await;
    assert_eq!(crate::tests::answered(&mut s, "uzattım").await["event"]["status"], "done");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_move_with_no_saved_key_asks_for_one_and_a_rate_limit_has_its_own_text() {
    let w = start().await;
    let (fake, id, _) = w.unhooked("ev").await;
    crate::store::add_world(&w.app.db(), id, Some("p1")).unwrap();
    let moved = fake.base_url.replace("127.0.0.1", "localhost");
    let (status, body) = patch_address(&w, id, json!({ "base_url": moved })).await;
    assert_eq!((status, body["error"]["code"].clone()), (400, json!("key_needed")));
    let key = fake.key("k1", Some("p1"));
    w.signed_in(id, &key).await;
    fake.limit(Some(20));
    let (status, body) = patch_address(&w, id, json!({ "base_url": moved })).await;
    assert_eq!((status, body["error"]["code"].clone()), (429, json!("key_limited")));
    assert!(body["error"]["tr"].as_str().unwrap().contains("istek sınırı dolu"));
    fake.limit(None);
    let (status, _) = patch_address(&w, id, json!({ "base_url": format!("HTTP://{}", moved.trim_start_matches("http://")) })).await;
    assert_eq!(status, 200);
    assert_eq!(w.app.link(id).unwrap().base_url, moved, "an uppercase scheme is read as http");
}

#[tokio::test(flavor = "multi_thread")]
async fn step_one_asks_with_the_key_at_most_once_a_minute_unless_asked_now_and_never_with_a_dropped_key() {
    let w = start().await;
    let (fake, id) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    w.signed_in(id, &key).await;
    let keyed = || fake.models_asked().iter().filter(|k| **k).count();
    let before = keyed();
    for _ in 0..3 {
        assert_eq!(checks_of(&w, id).await["api_detail"], "ready");
    }
    assert_eq!(
        keyed(),
        before + 1,
        "the key is used once a minute at most, so BlackShard's “last used” isn't pinned at now"
    );
    fake.block_model(Some(crate::rules::BLOCKER_NO_MODEL));
    assert_eq!(checks_of(&w, id).await["api_detail"], "ready", "the remembered answer stands inside the minute");
    assert_eq!(checks_now(&w, id).await["api_detail"], "no_model", "“Check now” asks again");
    assert_eq!(keyed(), before + 2);
    fake.block_model(None);
    fake.expire("k1");
    let checks = checks_now(&w, id).await;
    assert_eq!((checks["api"].clone(), checks["api_detail"].clone()), (json!("failed"), json!("key_expired")));
    let row = crate::store::key_by_hash(&w.app.db(), id, &digest(&key)).unwrap().unwrap();
    w.app.invalidate_key(row.id);
    let asked = keyed();
    let checks = checks_now(&w, id).await;
    assert_eq!(
        (
            checks["api"].clone(),
            checks["api_detail"].clone(),
            checks["person"].clone(),
            checks["keys_refused"].clone()
        ),
        (json!("ok"), json!("on"), json!("failed"), json!(true)),
        "a dropped key is a sign-in problem, not an address problem: {checks}"
    );
    assert_eq!(keyed(), asked, "a dropped key is never sent");
}

#[tokio::test(flavor = "multi_thread")]
async fn step_one_tells_the_openai_api_and_the_mcp_server_being_off_apart_from_a_wrong_address() {
    let w = start().await;
    let (fake, id) = w.profile("ev").await;
    assert_eq!(checks_of(&w, id).await["blackshard_mcp"], "on");
    fake.switch_services(false, true);
    let checks = checks_now(&w, id).await;
    assert_eq!(
        (checks["api"].clone(), checks["api_detail"].clone()),
        (json!("failed"), json!("openai_off")),
        "BlackShard's own 404 is the OpenAI-compatible API turned off: {checks}"
    );
    fake.switch_services(true, false);
    let checks = checks_now(&w, id).await;
    assert_eq!(
        (checks["api"].clone(), checks["api_detail"].clone(), checks["blackshard_mcp"].clone()),
        (json!("failed"), json!("on"), json!("off")),
        "with the MCP server off the engram's name, photo and gender never arrive"
    );
    fake.switch_services(true, true);
    let checks = checks_now(&w, id).await;
    assert_eq!((checks["api"].clone(), checks["blackshard_mcp"].clone()), (json!("ok"), json!("on")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_secret_fails_step_two_only_for_the_connection_it_belongs_to() {
    let w = start().await;
    let (_, first, stale) = w.unhooked("ev").await;
    let (_, second, _) = w.unhooked("iş").await;
    let old = w.app.link(first).unwrap();
    setup_call(&w, reqwest::Method::POST, &format!("/api/setup/connections/{first}/secret"), None).await;
    assert_ne!(w.app.link(first).unwrap().token_hash, old.token_hash);
    let knock = |token: &str| {
        w.http
            .post(w.mcp())
            .header("authorization", format!("Bearer {token}"))
            .header("accept", "application/json, text/event-stream")
            .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }))
            .send()
    };
    assert_eq!(knock(&stale).await.unwrap().status(), 401);
    assert_eq!(
        (checks_of(&w, first).await["mcp"].clone(), checks_of(&w, second).await["mcp"].clone()),
        (json!("failed"), json!("waiting"))
    );
    assert_eq!(knock("yabanci").await.unwrap().status(), 401);
    assert_eq!(
        checks_of(&w, second).await["mcp"],
        "waiting",
        "an unknown secret is pinned on no connection while two wait"
    );
}

async fn with_cookie(w: &TestWorld, cookie: &str, path: &str) -> (u16, Value) {
    let response = w
        .http
        .get(w.url(path))
        .header("cookie", format!("{}={cookie}", crate::rules::COOKIE))
        .send()
        .await
        .unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

#[tokio::test(flavor = "multi_thread")]
async fn a_screen_that_asks_after_its_key_expired_or_moved_mid_session_is_told_why_and_not_just_signed_out() {
    let w = start().await;
    let (fake, id) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(id, &key).await;
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", crate::testkit::of_type("snapshot")).await;
    fake.expire("k1");
    s.say(json!({ "type": "send", "text": "merhaba" })).await;
    s.until("the world closes", |v| v["event"]["type"] == "world_state" && v["event"]["open"] == false)
        .await;
    let (status, session) = with_cookie(&w, &cookie, "/api/session").await;
    assert_eq!(
        (status, session["signed_in"].clone(), session["reason"]["code"].clone()),
        (200, json!(false), json!("key_expired"))
    );
    assert!(session["reason"]["tr"].as_str().unwrap().contains("BlackShard'da süresini uzat"));
    let (status, list) = with_cookie(&w, &cookie, "/api/conversations").await;
    assert_eq!((status, list["error"]["code"].clone()), (401, json!("key_expired")));
    let (status, unknown) = with_cookie(&w, "hic-olmamis-bir-oturum", "/api/session").await;
    assert_eq!((status, unknown.get("reason").cloned()), (200, None));
    let (_, refused) = with_cookie(&w, "hic-olmamis-bir-oturum", "/api/conversations").await;
    assert_eq!(refused["error"]["code"], "not_signed_in");

    let (home, other_id) = w.profile("is").await;
    let moved_key = home.key("k2", Some("p2"));
    let (moved, _) = w.signed_in(other_id, &moved_key).await;
    let mut s = w.screen(&moved).await;
    s.until("snapshot", crate::testkit::of_type("snapshot")).await;
    let elsewhere = Fake::start().await;
    w.app.relink(other_id, &elsewhere.base_url);
    s.say(json!({ "type": "send", "text": "merhaba" })).await;
    s.until("the world closes", |v| v["event"]["type"] == "world_state" && v["event"]["open"] == false)
        .await;
    let (_, session) = with_cookie(&w, &moved, "/api/session").await;
    assert_eq!(session["reason"]["code"], "key_other_profile");
    let (status, settings) = with_cookie(&w, &moved, "/api/settings").await;
    assert_eq!((status, settings["error"]["code"].clone()), (401, json!("key_other_profile")));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_reasons_kept_for_ended_sessions_are_few_and_short_lived() {
    let w = crate::testkit::start_with(crate::rules::Rules {
        ended_reasons_max: 2,
        ended_reason_ms: 300,
        ..crate::testkit::quick()
    })
    .await;
    let tokens: Vec<String> = ["bir", "iki", "uc"].iter().map(|t| t.to_string()).collect();
    w.app.remember_ended(&tokens[..1], crate::text::Code::KeyExpired);
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    w.app.remember_ended(&tokens[1..], crate::text::Code::KeyOtherProfile);
    assert_eq!(w.app.ended_reason("bir"), None, "the oldest goes once the map is full");
    assert_eq!(w.app.ended_reason("uc"), Some(crate::text::Code::KeyOtherProfile));
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    assert_eq!(w.app.ended_reason("uc"), None, "a reason is kept only for a while");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_screen_learns_the_key_belongs_to_someone_from_the_snapshot_and_the_moment_the_world_learns_it() {
    let w = start().await;
    let (fake, id) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(id, &key).await;
    let mut s = w.screen(&cookie).await;
    let first = s.until("snapshot", crate::testkit::of_type("snapshot")).await;
    assert_eq!(first["event"]["world"]["key_person"], false, "a new world does not know its person yet");
    s.say(json!({ "type": "send", "text": "merhaba" })).await;
    s.until("the world learns its person", |v| {
        v["event"]["type"] == "world_state" && v["event"]["key_person"] == true
    })
    .await;
    let mut again = w.screen(&cookie).await;
    let next = again.until("snapshot", crate::testkit::of_type("snapshot")).await;
    assert_eq!(next["event"]["world"]["key_person"], true, "the next screen knows it from the start");
}
