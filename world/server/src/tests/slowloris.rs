use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::rules::Rules;
use crate::testkit::{quick, start_with};

fn rules() -> Rules {
    Rules {
        header_read_ms: 300,
        connections_max: 6,
        ..quick()
    }
}

async fn closed_within(sock: &mut tokio::net::TcpStream, wait: Duration) -> bool {
    let mut buf = [0u8; 256];
    loop {
        match tokio::time::timeout(wait, sock.read(&mut buf)).await {
            Ok(Ok(0)) | Ok(Err(_)) => return true,
            Ok(Ok(_)) => continue,
            Err(_) => return false,
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn headers_that_never_finish_are_cut_and_the_server_keeps_answering() {
    let w = start_with(rules()).await;
    let mut slow = tokio::net::TcpStream::connect(w.addr).await.unwrap();
    slow.write_all(b"GET /health HTTP/1.1\r\nHost: x\r\n").await.unwrap();
    let began = Instant::now();
    assert!(
        closed_within(&mut slow, Duration::from_secs(3)).await,
        "a request whose headers never end is cut"
    );
    assert!(began.elapsed() < Duration::from_secs(3));
    let health = w.http.get(w.url("/health")).send().await.unwrap();
    assert_eq!(health.status(), 200);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn past_the_connection_limit_new_sockets_are_refused_until_the_slow_ones_are_cut() {
    let w = start_with(rules()).await;
    let mut slow = Vec::new();
    for _ in 0..6 {
        let mut sock = tokio::net::TcpStream::connect(w.addr).await.unwrap();
        sock.write_all(b"GET /health HTTP/1.1\r\n").await.unwrap();
        slow.push(sock);
    }
    tokio::time::sleep(Duration::from_millis(50)).await;
    let mut extra = tokio::net::TcpStream::connect(w.addr).await.unwrap();
    assert!(
        closed_within(&mut extra, Duration::from_millis(250)).await,
        "the seventh socket is closed at once"
    );
    for sock in &mut slow {
        assert!(closed_within(sock, Duration::from_secs(3)).await);
    }
    let health = tokio::time::timeout(Duration::from_secs(3), w.http.get(w.url("/health")).send()).await;
    assert_eq!(
        health.ok().and_then(Result::ok).map(|r| r.status().as_u16()),
        Some(200),
        "room again once they are cut"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_stopped_server_lets_its_listener_go_and_its_task_ends() {
    let dir = tempfile::tempdir().unwrap();
    let conn = crate::db::open(&dir.path().join("world.db")).unwrap();
    let logs = Arc::new(crate::log::Memory::default());
    let app = crate::app::App::new(conn, &crate::vault::Memory::fresh(), rules(), logs).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    let (addr, served) = crate::http::serve_until(app, listener, axum::Router::new(), async move {
        let _ = rx.await;
    })
    .await
    .unwrap();
    let http = reqwest::Client::new();
    assert_eq!(http.get(format!("http://{addr}/health")).send().await.unwrap().status(), 200);
    let _ = tx.send(());
    tokio::time::timeout(Duration::from_secs(5), served)
        .await
        .expect("the server task ends")
        .unwrap();
    assert!(tokio::net::TcpStream::connect(addr).await.is_err(), "the port is let go");
}
