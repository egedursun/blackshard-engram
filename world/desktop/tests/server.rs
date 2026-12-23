mod common;

use std::net::TcpListener;

use common::{bound, free, free_port, place, request, start};
use engram_world_desktop::server::{Failure, Running};
use engram_world_server::rules::DB_FILE;

#[test]
fn the_server_binds_its_configured_port_and_releases_it_on_stop() {
    let dir = tempfile::tempdir().unwrap();
    let port = free_port();
    let mut server = start(&place(dir.path(), port, None)).unwrap();
    let addr = server.addr();
    assert_eq!(addr.port(), port);
    assert!(addr.ip().is_loopback());
    assert!(bound(addr));
    assert!(dir.path().join(DB_FILE).exists());
    let health = request(addr, "GET", "/health", None);
    assert_eq!(health.status, 200);
    assert!(health.body.contains("\"database\":true"));
    server.stop();
    assert!(!server.running());
    assert!(!bound(addr));
    assert!(free(addr));
    server.stop();
}

#[test]
fn dropping_the_server_stops_it() {
    let dir = tempfile::tempdir().unwrap();
    let server = start(&place(dir.path(), 0, None)).unwrap();
    let addr = server.addr();
    assert!(bound(addr));
    drop(server);
    assert!(free(addr));
}

#[test]
fn the_port_can_be_taken_again_after_a_restart() {
    let dir = tempfile::tempdir().unwrap();
    let port = free_port();
    let first = start(&place(dir.path(), port, None)).unwrap();
    let held = request(first.addr(), "GET", "/health", None);
    assert_eq!(held.status, 200);
    drop(first);
    let mut second = start(&place(dir.path(), port, None)).unwrap();
    assert_eq!(request(second.addr(), "GET", "/health", None).status, 200);
    second.stop();
}

#[test]
fn a_busy_port_is_refused_before_the_database_is_touched() {
    let dir = tempfile::tempdir().unwrap();
    let holder = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = holder.local_addr().unwrap().port();
    let refused = start(&place(dir.path(), port, None)).err();
    assert_eq!(refused, Some(Failure::Busy(port)));
    assert!(!dir.path().join(DB_FILE).exists());
}

#[test]
fn the_screen_is_served_next_to_the_api_with_its_policy() {
    let dir = tempfile::tempdir().unwrap();
    let server = start(&place(dir.path(), 0, None)).unwrap();
    let addr = server.addr();
    let page = request(addr, "GET", "/", None);
    assert_eq!(page.status, 200);
    assert_eq!(page.headers["content-type"], "text/html");
    assert!(page.body.contains("Engram World"));
    let policy = &page.headers["content-security-policy"];
    assert!(policy.contains(&format!("connect-src 'self' ws://127.0.0.1:{0} ws://localhost:{0}", addr.port())));
    assert!(policy.contains("script-src 'self';"));
    assert!(policy.contains("frame-ancestors 'none'"));
    assert_eq!(page.headers["x-content-type-options"], "nosniff");
    let script = request(addr, "GET", "/assets/main.js?v=1", None);
    assert_eq!((script.status, script.headers["content-type"].as_str()), (200, "text/javascript"));
    assert_eq!(request(addr, "GET", "/assets/missing.js", None).status, 404);
    assert_eq!(request(addr, "GET", "/api/unknown", None).status, 404);
    assert_eq!(request(addr, "POST", "/", None).status, 405);
}

#[test]
fn the_app_origin_is_allowed_and_others_are_refused() {
    let dir = tempfile::tempdir().unwrap();
    let server = start(&place(dir.path(), 0, None)).unwrap();
    let addr = server.addr();
    let own = format!("http://127.0.0.1:{}", addr.port());
    let named = format!("http://localhost:{}", addr.port());
    assert_eq!(request(addr, "GET", "/api/connections", Some(&own)).status, 200);
    assert_eq!(request(addr, "GET", "/api/connections", Some(&named)).status, 200);
    assert_eq!(request(addr, "GET", "/api/connections", None).status, 200);
    for foreign in [
        "tauri://localhost",
        "http://tauri.localhost",
        "http://127.0.0.1:5390",
        "http://127.0.0.1:5400",
        "https://example.com",
    ] {
        assert_eq!(request(addr, "GET", "/api/connections", Some(foreign)).status, 403, "{foreign}");
        assert_eq!(request(addr, "GET", "/ws", Some(foreign)).status, 403, "{foreign}");
    }
}

#[test]
fn in_development_the_vite_screen_origin_is_allowed() {
    let dir = tempfile::tempdir().unwrap();
    let server = start(&place(dir.path(), 0, Some(5400))).unwrap();
    let addr = server.addr();
    assert_eq!(request(addr, "GET", "/api/connections", Some("http://127.0.0.1:5400")).status, 200);
    assert_eq!(request(addr, "GET", "/api/connections", Some("http://localhost:5400")).status, 200);
    assert_eq!(request(addr, "GET", "/api/connections", Some("http://127.0.0.1:5390")).status, 403);
}

#[test]
fn running_stops_once() {
    let dir = tempfile::tempdir().unwrap();
    let running = Running::new(start(&place(dir.path(), 0, None)).unwrap());
    let addr = running.addr().unwrap();
    running.stop();
    assert_eq!(running.addr(), None);
    assert!(free(addr));
    running.stop();
}
