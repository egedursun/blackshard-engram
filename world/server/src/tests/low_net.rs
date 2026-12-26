use std::net::{IpAddr, Ipv4Addr};
use std::time::{Duration, Instant};

use axum::body::{Body, Bytes};
use axum::routing::{get, post};
use futures_util::StreamExt;
use serde_json::json;

use crate::rules::Rules;
use crate::testkit::{quick, start_with, Fake, TestWorld};

fn rules() -> Rules {
    Rules {
        login_window_ms: 100,
        upstream_json_bytes: 64 * 1024,
        file_idle_ms: 300,
        liveness_dead_ms: 600_000,
        ..quick()
    }
}

async fn serve(router: axum::Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    url
}

fn endless() -> axum::response::Response {
    let chunk = Bytes::from(vec![b' '; 16 * 1024]);
    let body = futures_util::stream::iter([Ok::<_, std::convert::Infallible>(Bytes::from_static(b"{\"specters\": ["))])
        .chain(futures_util::stream::repeat_with(move || Ok(chunk.clone())));
    axum::response::Response::builder()
        .header("content-type", "application/json")
        .body(Body::from_stream(body))
        .unwrap()
}

fn stalled() -> axum::response::Response {
    let body = futures_util::stream::iter([Ok::<_, std::convert::Infallible>(Bytes::from(vec![7u8; 1024]))]).chain(futures_util::stream::pending());
    axum::response::Response::builder()
        .header("content-type", "image/png")
        .body(Body::from_stream(body))
        .unwrap()
}

async fn signed() -> (TestWorld, Fake, i64, String) {
    let w = start_with(rules()).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &key).await;
    (w, fake, c, cookie)
}

#[tokio::test(flavor = "multi_thread")]
async fn sign_in_failures_are_kept_only_for_peers_that_failed_lately() {
    let w = start_with(rules()).await;
    for n in 0..200u32 {
        assert!(!w.app.limited(IpAddr::V4(Ipv4Addr::from(0x0a00_0000 + n))));
    }
    assert_eq!(w.app.failing_peers(), 0, "asking never adds a peer");
    for n in 0..3u32 {
        w.app.failed(IpAddr::V4(Ipv4Addr::from(0x0a00_0000 + n)));
    }
    assert_eq!(w.app.failing_peers(), 3);
    tokio::time::sleep(Duration::from_millis(150)).await;
    assert!(!w.app.limited(IpAddr::V4(Ipv4Addr::LOCALHOST)));
    assert_eq!(w.app.failing_peers(), 0, "old failures are let go");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_endless_blackshard_answer_is_cut_at_the_limit() {
    let (w, _fake, c, cookie) = signed().await;
    let flood = serve(
        axum::Router::new()
            .route("/v1/models", get(|| async { axum::Json(json!({ "data": [] })) }))
            .fallback(|| async { endless() }),
    )
    .await;
    w.app.relink(c, &flood);
    let began = Instant::now();
    let answer = w
        .http
        .get(w.url("/api/specters"))
        .header("cookie", format!("engram_world={cookie}"))
        .send()
        .await
        .unwrap();
    assert_eq!(answer.status(), 502, "an answer cut at the limit came from something, so it is not unreachable");
    assert_eq!(answer.json::<serde_json::Value>().await.unwrap()["error"]["code"], "not_blackshard");
    assert!(began.elapsed() < Duration::from_secs(10));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_made_file_whose_upstream_goes_quiet_ends_instead_of_hanging() {
    let (w, _fake, c, cookie) = signed().await;
    let quiet = serve(
        axum::Router::new()
            .route("/v1/models", get(|| async { axum::Json(json!({ "data": [] })) }))
            .fallback(|| async { stalled() }),
    )
    .await;
    w.app.relink(c, &quiet);
    let answer = w
        .http
        .get(w.url("/api/made/file/abc?ext=png"))
        .header("cookie", format!("engram_world={cookie}"))
        .send()
        .await
        .unwrap();
    assert_eq!(answer.status(), 200);
    let began = Instant::now();
    let read = tokio::time::timeout(Duration::from_secs(5), answer.bytes()).await.expect("the body ends");
    assert!(read.is_err(), "the body ends with an error, not a silent cut");
    assert!(began.elapsed() < Duration::from_secs(3));
}

#[tokio::test]
async fn a_quiet_upstream_stream_ends_with_a_timeout_and_a_steady_one_passes() {
    let quiet = futures_util::stream::iter([Ok::<_, std::io::Error>(Bytes::from_static(b"a"))]).chain(futures_util::stream::pending());
    let got: Vec<_> = crate::blackshard::idle_bounded(Box::pin(quiet), Duration::from_millis(50)).collect().await;
    assert_eq!(got.len(), 2);
    assert!(got[0].as_ref().is_ok_and(|b| b == "a"));
    assert_eq!(got[1].as_ref().unwrap_err().kind(), std::io::ErrorKind::TimedOut);
    let steady = futures_util::stream::iter((0..5).map(|_| Ok::<_, std::io::Error>(Bytes::from_static(b"b"))));
    let got: Vec<_> = crate::blackshard::idle_bounded(Box::pin(steady), Duration::from_millis(50)).collect().await;
    assert_eq!(got.len(), 5);
    assert!(got.iter().all(Result::is_ok));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_cli_gives_up_on_a_server_that_takes_the_call_and_never_answers() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join(crate::rules::ADMIN_FILE), "a".repeat(64)).unwrap();
    let router = axum::Router::new()
        .route("/health", get(|| async { axum::Json(json!({ "ok": true })) }))
        .route("/api/setup/connections", post(std::future::pending::<String>));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    let began = Instant::now();
    let added = crate::cli::add_within(dir.path(), port, "ev", "http://127.0.0.1:1", Duration::from_millis(300)).await;
    assert_eq!(added.err(), Some(crate::text::Code::Unreachable));
    assert!(began.elapsed() < Duration::from_secs(3));
}
