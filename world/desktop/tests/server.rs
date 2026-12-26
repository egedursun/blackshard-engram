mod common;

use std::borrow::Cow;
use std::net::TcpListener;

use common::{bound, free, free_port, place, request, start};
use engram_world_desktop::pack::Pack;
use engram_world_desktop::screen::{byte_range, is_asset, music_file, router, sfx_file, Bundle, Media, Ranged};
use engram_world_desktop::server::{Failure, Running, Server, PORT_ENV};
use engram_world_desktop::words::Lang;
use engram_world_server::rules::DB_FILE;
use tauri::test::{mock_builder, mock_context, MockRuntime};
use tauri::utils::assets::{AssetKey, CspHash};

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

#[test]
fn a_bad_port_setting_is_refused_with_its_value() {
    use engram_world_desktop::server::port_from;
    use engram_world_server::rules::RULES;
    assert_eq!(port_from(None), Ok(RULES.listen_port));
    assert_eq!(port_from(Some("")), Ok(RULES.listen_port));
    assert_eq!(port_from(Some("  ")), Ok(RULES.listen_port));
    assert_eq!(port_from(Some(" 7811 ")), Ok(7811));
    assert_eq!(port_from(Some("1024")), Ok(1024));
    for low in [1u16, 80, 443, 1023] {
        assert_eq!(port_from(Some(&low.to_string())), Err(Failure::Privileged(low)));
    }
    for bad in ["abc", "0", "70000", "-1", "77 40", "7740x"] {
        assert_eq!(port_from(Some(bad)), Err(Failure::Port(bad.trim().to_string())), "{bad}");
    }
    for lang in [Lang::Tr, Lang::En] {
        let text = lang.failure(&Failure::Port("abc".into()));
        assert!(text.contains("abc") && text.contains(PORT_ENV), "{text}");
    }
}

#[test]
fn the_server_keeps_app_nap_away_while_it_runs() {
    let dir = tempfile::tempdir().unwrap();
    let mut server = start(&place(dir.path(), 0, None)).unwrap();
    assert_eq!(server.awake(), cfg!(target_os = "macos"));
    server.stop();
    assert!(!server.awake());
}

struct Bundled(std::collections::HashMap<String, Vec<u8>>);

impl tauri::Assets<MockRuntime> for Bundled {
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        self.0.get(key.as_ref()).map(|b| Cow::Borrowed(b.as_slice()))
    }

    fn iter(&self) -> Box<tauri::utils::assets::AssetsIter<'_>> {
        Box::new(self.0.iter().map(|(k, v)| (Cow::Borrowed(k.as_str()), Cow::Borrowed(v.as_slice()))))
    }

    fn csp_hashes(&self, _: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        Box::new(std::iter::empty())
    }
}

#[test]
fn missing_assets_are_not_answered_with_the_page() {
    let mut files = std::collections::HashMap::new();
    files.insert("/index.html".to_string(), b"<!doctype html><title>Engram World</title>".to_vec());
    files.insert("/assets/main.js".to_string(), b"export {};".to_vec());
    let app = mock_builder().build(mock_context(Bundled(files))).unwrap();
    assert!(
        app.asset_resolver().get("/assets/missing.js".into()).is_some(),
        "the resolver itself falls back to the page"
    );
    let bundle = Bundle::new(app.asset_resolver());
    let dir = tempfile::tempdir().unwrap();
    let server = Server::start(&place(dir.path(), 0, None), &common::Fixed, std::sync::Arc::new(common::Quiet), |addr| {
        router(bundle, addr, Media::default())
    })
    .unwrap();
    let addr = server.addr();
    let script = request(addr, "GET", "/assets/main.js", None);
    assert_eq!((script.status, script.body.as_str()), (200, "export {};"));
    for missing in ["/assets/missing.js", "/assets/missing.css", "/favicon.ico", "/robots.txt", "/x/y.png"] {
        let answer = request(addr, "GET", missing, None);
        assert_eq!(answer.status, 404, "{missing}");
        assert!(!answer.body.contains("<title>"), "{missing}");
    }
    for route in ["/", "/settings", "/conversations/12", "/index.html"] {
        let answer = request(addr, "GET", route, None);
        assert_eq!(answer.status, 200, "{route}");
        assert!(answer.body.contains("<title>Engram World</title>"), "{route}");
        assert!(answer.headers["content-type"].starts_with("text/html"), "{route}");
    }
    assert!(is_asset("/assets/a.js") && is_asset("/a.b/c.css") && !is_asset("/a.b/c") && !is_asset("/"));
}

fn ranged(addr: std::net::SocketAddr, path: &str, range: Option<&str>) -> (u16, Vec<(String, String)>, Vec<u8>) {
    use std::io::{Read, Write};
    let mut stream = std::net::TcpStream::connect(addr).unwrap();
    stream.set_read_timeout(Some(std::time::Duration::from_secs(10))).unwrap();
    let range = range.map(|r| format!("Range: {r}\r\n")).unwrap_or_default();
    write!(stream, "GET {path} HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n{range}\r\n").unwrap();
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).unwrap();
    let split = raw.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
    let head = String::from_utf8_lossy(&raw[..split]).to_string();
    let mut lines = head.lines();
    let status = lines.next().and_then(|l| l.split_whitespace().nth(1)).and_then(|s| s.parse().ok()).unwrap_or(0);
    let headers = lines
        .filter_map(|l| l.split_once(':'))
        .map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_string()))
        .collect();
    (status, headers, raw[split + 4..].to_vec())
}

fn header<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_str())
}

#[test]
fn music_files_stream_from_the_data_folder_in_ranges_and_nothing_else_is_reachable() {
    let mut files = std::collections::HashMap::new();
    files.insert("/index.html".to_string(), b"<!doctype html><title>Engram World</title>".to_vec());
    let app = mock_builder().build(mock_context(Bundled(files))).unwrap();
    let bundle = Bundle::new(app.asset_resolver());
    let dir = tempfile::tempdir().unwrap();
    let music = dir.path().join("music");
    std::fs::create_dir_all(&music).unwrap();
    let bytes: Vec<u8> = (0..=255u8).cycle().take(4096).collect();
    let sha = common::sha(&bytes);
    let manifest = format!(
        r#"{{"tracks":[{{"id":"jazz-a-track","bytes":4096,"sha256":"{sha}"}},{{"id":"pop-later","bytes":9,"sha256":"{}"}}]}}"#,
        common::sha(b"not yet!!")
    );
    std::fs::write(music.join(format!("{sha}.opus")), &bytes).unwrap();
    std::fs::write(music.join("secret.opus"), b"secret").unwrap();
    std::fs::write(dir.path().join("secret.opus"), b"secret").unwrap();
    let sfx = dir.path().join("sfx");
    std::fs::create_dir_all(&sfx).unwrap();
    let click: Vec<u8> = (0..=255u8).rev().cycle().take(1024).collect();
    std::fs::write(sfx.join("door-open.opus"), &click).unwrap();
    let pack = std::sync::Arc::new(Pack::new(music.clone(), &manifest));
    let data = tempfile::tempdir().unwrap();
    let shipped = Media {
        music: Some(std::sync::Arc::clone(&pack)),
        sfx: Some(sfx.clone()),
    };
    let server = Server::start(&place(data.path(), 0, None), &common::Fixed, std::sync::Arc::new(common::Quiet), move |addr| {
        router(bundle, addr, shipped)
    })
    .unwrap();
    let addr = server.addr();
    let (status, headers, body) = ranged(addr, "/music/state", None);
    assert_eq!((status, header(&headers, "content-type")), (200, Some("application/json")));
    assert_eq!(String::from_utf8(body).unwrap(), r#"{"bytes":4096,"percent":99,"ready":false,"total":4105}"#);
    std::fs::write(music.join(format!("{}.opus", common::sha(b"not yet!!"))), b"not yet!!").unwrap();
    assert_eq!(
        ranged(addr, "/music/state", None).2,
        br#"{"bytes":4105,"percent":100,"ready":true,"total":4105}"#.to_vec()
    );
    let (status, headers, body) = ranged(addr, "/music/jazz-a-track.opus", None);
    assert_eq!(status, 200);
    assert_eq!(body, bytes);
    assert_eq!(header(&headers, "content-type"), Some("audio/ogg"));
    assert_eq!(header(&headers, "accept-ranges"), Some("bytes"));
    let (status, headers, body) = ranged(addr, "/music/jazz-a-track.opus", Some("bytes=100-199"));
    assert_eq!(status, 206);
    assert_eq!(body, bytes[100..200].to_vec());
    assert_eq!(header(&headers, "content-range"), Some("bytes 100-199/4096"));
    let (status, _, body) = ranged(addr, "/music/jazz-a-track.opus", Some("bytes=-16"));
    assert_eq!((status, body), (206, bytes[4080..].to_vec()));
    let (status, headers, _) = ranged(addr, "/music/jazz-a-track.opus", Some("bytes=5000-"));
    assert_eq!(status, 416);
    assert_eq!(header(&headers, "content-range"), Some("bytes */4096"));
    for path in [
        "/music/secret.opus",
        "/music/../secret.opus",
        "/music/%2e%2e/secret.opus",
        "/music/missing.opus",
        "/music/Jazz.opus",
        "/music/jazz-a-track.mp3",
        "/music/",
        "/music/sub/jazz-a-track.opus",
    ] {
        let (status, _, body) = ranged(addr, path, None);
        assert_eq!(status, 404, "{path}");
        assert!(!body.windows(6).any(|w| w == b"secret"), "{path}");
    }
    let (status, headers, body) = ranged(addr, "/sfx/door-open.opus", None);
    assert_eq!((status, body), (200, click.clone()));
    assert_eq!(header(&headers, "content-type"), Some("audio/ogg"));
    let (status, _, body) = ranged(addr, "/sfx/door-open.opus", Some("bytes=0-9"));
    assert_eq!((status, body), (206, click[..10].to_vec()));
    for path in [
        "/sfx/jazz-a-track.opus",
        "/music/door-open.opus",
        "/sfx/../secret.opus",
        "/sfx/%2e%2e/music/jazz-a-track.opus",
        "/sfx/Door.opus",
        "/sfx/",
    ] {
        let (status, _, body) = ranged(addr, path, None);
        assert_eq!(status, 404, "{path}");
        assert!(!body.windows(6).any(|w| w == b"secret"), "{path}");
    }
    assert_eq!(sfx_file(&sfx, "/sfx/door-open.opus"), Some(sfx.join("door-open.opus")));
    assert_eq!(sfx_file(&sfx, "/music/door-open.opus"), None);
    assert_eq!(music_file(&pack, "/music/jazz-a-track.opus"), Some(music.join(format!("{sha}.opus"))));
    assert_eq!(music_file(&pack, "/music/-x.opus"), None);
    assert_eq!(byte_range(None, 10), Ranged::Whole);
    assert_eq!(byte_range(Some("bytes=2-"), 10), Ranged::Part(2, 9));
    assert_eq!(byte_range(Some("bytes=8-100"), 10), Ranged::Part(8, 9));
    assert_eq!(byte_range(Some("bytes=0-1,4-5"), 10), Ranged::Bad);
    assert_eq!(byte_range(Some("bytes=-0"), 10), Ranged::Bad);
    let page = request(addr, "GET", "/settings", None);
    assert!(page.body.contains("<title>Engram World</title>"));
    let none = tempfile::tempdir().unwrap();
    let app = mock_builder().build(mock_context(Bundled(std::collections::HashMap::new()))).unwrap();
    let bare = Server::start(&place(none.path(), 0, None), &common::Fixed, std::sync::Arc::new(common::Quiet), |addr| {
        router(Bundle::new(app.asset_resolver()), addr, Media::default())
    })
    .unwrap();
    assert_eq!(ranged(bare.addr(), "/music/jazz-a-track.opus", None).0, 404);
    assert_eq!(ranged(bare.addr(), "/sfx/door-open.opus", None).0, 404);
}

#[test]
fn the_policy_lets_the_window_reach_its_app_bridge() {
    let policy = engram_world_desktop::screen::policy("127.0.0.1:7740".parse().unwrap());
    let connect = policy.split("; ").find(|d| d.starts_with("connect-src")).unwrap();
    assert!(connect.contains("ipc:") && connect.contains("http://ipc.localhost"), "{connect}");
    assert!(!connect.contains('*'));
}

#[test]
fn the_server_reports_open_worlds_and_running_jobs() {
    let dir = tempfile::tempdir().unwrap();
    let running = Running::new(start(&place(dir.path(), 0, None)).unwrap());
    let now = running.status().unwrap();
    assert_eq!(now, engram_world_desktop::status::Status::default());
    assert!(!now.busy());
    assert!(engram_world_desktop::status::Status {
        open_worlds: 0,
        running_jobs: 1
    }
    .busy());
    running.stop();
    assert_eq!(running.status(), None);
}

#[test]
fn a_running_engram_world_is_told_apart_from_another_program_on_the_port() {
    use engram_world_desktop::status::{is_engram_world, probe};
    let dir = tempfile::tempdir().unwrap();
    let server = start(&place(dir.path(), 0, None)).unwrap();
    assert!(probe(server.addr()));
    let other = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = other.local_addr().unwrap();
    std::thread::spawn(move || {
        if let Ok((mut stream, _)) = other.accept() {
            use std::io::{Read, Write};
            let mut buf = [0u8; 512];
            let _ = stream.read(&mut buf);
            let _ = stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n\r\n{\"ok\":true}");
        }
    });
    assert!(!probe(addr));
    assert!(!probe("127.0.0.1:9".parse().unwrap()));
    assert!(is_engram_world(
        "HTTP/1.1 200 OK\r\n\r\n{\"app\":\"engram-world\",\"ok\":true,\"database\":true}"
    ));
    assert!(!is_engram_world("HTTP/1.1 200 OK\r\n\r\n{\"ok\":true,\"database\":true}"));
    assert!(!is_engram_world("HTTP/1.1 200 OK\r\n\r\n{\"app\":\"something-else\"}"));
    assert!(!is_engram_world("not json"));
}
