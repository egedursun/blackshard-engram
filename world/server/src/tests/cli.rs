use std::sync::Arc;

use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::cli::{self, Through};
use crate::log::{Memory, Sink};
use crate::protocol::JobKind;
use crate::rules::{DB_FILE, RULES};
use crate::store::{self, NewActivity, NewJob};
use crate::testkit::{quick, start, Fake};
use crate::text::Code;

const CERT: &str = include_str!("fixtures/test-only-cert.pem");
const KEY: &str = include_str!("fixtures/test-only-key.pem");

fn running_work(conn: &rusqlite::Connection) -> (i64, String) {
    let c = store::add_connection(conn, "eski", "http://127.0.0.1:9", "h-eski").unwrap();
    let world = store::add_world(conn, c, Some("p1")).unwrap();
    store::insert_job(
        conn,
        &NewJob {
            id: "running-chat",
            world_id: world,
            connection_id: c,
            blackshard_job_id: None,
            kind: JobKind::Chat,
            parent_job: None,
            run_id: None,
            helper_index: None,
            title: None,
            conversation_id: None,
        },
    )
    .unwrap();
    store::start_activity(
        conn,
        &NewActivity {
            world_id: world,
            job_id: "running-chat",
            call_id: "c1",
            name: "web_search",
            item: None,
            actor: "agent",
            source: "chat",
            input: "{}",
            status: "running",
        },
    )
    .unwrap();
    conn.execute(
        "INSERT INTO life_activities (world_id, type, status, started_at) VALUES (?1, 'sleep', 'running', 1)",
        [world],
    )
    .unwrap();
    (world, "running-chat".to_string())
}

fn untouched(conn: &rusqlite::Connection, world: i64, job: &str) {
    assert_eq!(store::job(conn, job).unwrap().unwrap().status, "running");
    assert!(store::activity(conn, world).unwrap().iter().all(|a| a.status == "running"));
    let life: String = conn
        .query_row("SELECT status FROM life_activities WHERE world_id = ?1", [world], |r| r.get(0))
        .unwrap();
    assert_eq!(life, "running");
}

async fn free_port() -> u16 {
    let probe = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    probe.local_addr().unwrap().port()
}

#[tokio::test(flavor = "multi_thread")]
async fn connection_add_goes_through_the_running_server_and_its_secret_works_at_once() {
    let w = start().await;
    let fake = Fake::start().await;
    let added = cli::add(&w.app.data_dir, w.addr.port(), "komut", &fake.base_url).await.unwrap();
    assert_eq!(added.through, Through::Server);
    assert_eq!(w.app.link(added.id).unwrap().name, "komut");
    fake.connect(&w.mcp(), &added.token)
        .await
        .expect("the printed secret is accepted without a restart");
    let listed = cli::list(&w.app.data_dir, w.addr.port()).await.unwrap();
    assert_eq!(listed.iter().map(|l| l.name.as_str()).collect::<Vec<_>>(), vec!["komut"]);
    assert_eq!(cli::add(&w.app.data_dir, w.addr.port(), "komut", &fake.base_url).await, Err(Code::BadRequest));
}

#[tokio::test(flavor = "multi_thread")]
async fn without_a_server_the_cli_writes_the_database_but_never_recovers_or_cuts_what_runs() {
    let dir = tempfile::tempdir().unwrap();
    let (world, job) = {
        let conn = crate::db::open(&dir.path().join(DB_FILE)).unwrap();
        running_work(&conn)
    };
    let port = free_port().await;
    let added = cli::add(dir.path(), port, "çevrimdışı", "http://127.0.0.1:7999").await.unwrap();
    assert_eq!(added.through, Through::Database);
    let listed = cli::list(dir.path(), port).await.unwrap();
    assert!(listed.iter().any(|l| l.id == added.id && l.name == "çevrimdışı"));
    let conn = crate::db::open(&dir.path().join(DB_FILE)).unwrap();
    untouched(&conn, world, &job);
    let stored: String = conn
        .query_row("SELECT mcp_token_hash FROM connections WHERE id = ?1", [added.id], |r| r.get(0))
        .unwrap();
    assert_eq!(stored, crate::vault::digest(&added.token));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_busy_port_stops_serve_before_the_database_is_touched() {
    let dir = tempfile::tempdir().unwrap();
    let (world, job) = {
        let conn = crate::db::open(&dir.path().join(DB_FILE)).unwrap();
        running_work(&conn)
    };
    let taken = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = taken.local_addr().unwrap().port();
    let logs: Arc<dyn Sink> = Arc::new(Memory::default());
    let failed = cli::open_server("127.0.0.1", port, dir.path(), &crate::vault::Memory::fresh(), RULES, logs).await;
    assert_eq!(failed.err().map(|(code, _)| code), Some(Code::Internal));
    let conn = crate::db::open(&dir.path().join(DB_FILE)).unwrap();
    untouched(&conn, world, &job);
    let empty = tempfile::tempdir().unwrap();
    let logs: Arc<dyn Sink> = Arc::new(Memory::default());
    assert!(cli::open_server("127.0.0.1", port, empty.path(), &crate::vault::Memory::fresh(), RULES, logs)
        .await
        .is_err());
    assert!(!empty.path().join(DB_FILE).exists(), "no database is made when the port is busy");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_connection_written_by_another_process_is_picked_up_live() {
    let w = start().await;
    let fake = Fake::start().await;
    let token = crate::vault::secret();
    let id = store::add_connection(&w.app.db(), "dışarıdan", &fake.base_url, &crate::vault::digest(&token)).unwrap();
    assert!(w.app.link(id).is_none());
    fake.connect(&w.mcp(), &token)
        .await
        .expect("the new connection is read from the database on the first miss");
    assert_eq!(w.app.link(id).unwrap().name, "dışarıdan");
    let renamed = crate::vault::secret();
    w.app
        .db()
        .execute(
            "UPDATE connections SET name = 'yeni ad', mcp_token_hash = ?2 WHERE id = ?1",
            rusqlite::params![id, crate::vault::digest(&renamed)],
        )
        .unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(w.app.rules.links_reload_ms + 50)).await;
    let again = Fake::start().await;
    again.connect(&w.mcp(), &renamed).await.expect("a changed secret is read live too");
    assert_eq!(w.app.link(id).unwrap().name, "yeni ad");
    assert!(w.app.connection_for_token(&token).is_none());
}

fn files(dir: &std::path::Path) -> (std::path::PathBuf, std::path::PathBuf) {
    let (cert, key) = (dir.join("cert.pem"), dir.join("key.pem"));
    std::fs::write(&cert, CERT).unwrap();
    std::fs::write(&key, KEY).unwrap();
    (cert, key)
}

async fn over_tls(port: u16, request: String) -> String {
    use tokio_rustls::rustls;
    use tokio_rustls::rustls::pki_types::pem::PemObject;
    let mut roots = rustls::RootCertStore::empty();
    for cert in rustls::pki_types::CertificateDer::pem_slice_iter(CERT.as_bytes()) {
        roots.add(cert.unwrap()).unwrap();
    }
    #[allow(deprecated)]
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_root_certificates(roots)
        .with_no_client_auth();
    let connector = tokio_rustls::TlsConnector::from(Arc::new(config));
    let tcp = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let name = rustls::pki_types::ServerName::try_from("localhost").unwrap();
    let mut tls = connector.connect(name, tcp).await.unwrap();
    tls.write_all(request.as_bytes()).await.unwrap();
    let mut answer = String::new();
    tls.read_to_string(&mut answer).await.unwrap_or_default();
    answer
}

#[test]
fn only_this_computer_is_listened_on_without_a_certificate_and_any_other_address_needs_tls() {
    assert_eq!(crate::rules::RULES.listen_host, "127.0.0.1");
    for host in ["127.0.0.1", "::1", "127.0.0.2"] {
        assert_eq!(cli::may_listen(host, false), Ok(()), "{host}");
    }
    for host in ["localhost", "0.0.0.0", "192.168.1.20", "::", "ev.local", "10.0.0.2"] {
        assert_eq!(cli::may_listen(host, false), Err(Code::ListenNeedsTls), "{host}");
        assert_eq!(cli::may_listen(host, true), Ok(()), "{host} with a certificate");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_server_listens_over_tls_with_the_configured_certificate_and_takes_its_own_https_origin() {
    let dir = tempfile::tempdir().unwrap();
    let (cert, key) = files(dir.path());
    let acceptor = crate::http::tls_acceptor(&cert, &key).unwrap();
    let logs: Arc<dyn Sink> = Arc::new(Memory::default());
    let (listener, app) = cli::open_server("127.0.0.1", 0, dir.path(), &crate::vault::Memory::fresh(), quick(), logs)
        .await
        .unwrap();
    let tls_app = Arc::clone(&app);
    let addr = crate::http::serve_tls(app, listener, acceptor).await.unwrap();
    let port = addr.port();
    let health = over_tls(port, format!("GET /health HTTP/1.1\r\nHost: localhost:{port}\r\nConnection: close\r\n\r\n")).await;
    assert!(health.starts_with("HTTP/1.1 200"), "{health}");
    assert!(health.contains("\"ok\":true"), "{health}");
    assert!(!health.contains("connections") && !health.contains("metrics"), "{health}");
    let logout = over_tls(
        port,
        format!("POST /api/logout HTTP/1.1\r\nHost: localhost:{port}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"),
    )
    .await;
    let cookie = logout
        .lines()
        .find(|l| l.to_ascii_lowercase().starts_with("set-cookie:"))
        .unwrap_or_default()
        .to_string();
    assert!(cookie.contains("Max-Age=0") && cookie.ends_with("; Secure"), "{logout}");
    assert!(crate::http::session_cookie(&tls_app, Some("t")).ends_with("Path=/; Secure"));
    let stale = over_tls(
        port,
        format!("GET /api/session HTTP/1.1\r\nHost: localhost:{port}\r\nCookie: engram_world=gone\r\nConnection: close\r\n\r\n"),
    )
    .await;
    let cleared = stale
        .lines()
        .find(|l| l.to_ascii_lowercase().starts_with("set-cookie:"))
        .unwrap_or_default()
        .to_string();
    assert!(cleared.contains("Max-Age=0") && cleared.ends_with("; Secure"), "{stale}");
    let own = over_tls(
        port,
        format!("GET /api/connections HTTP/1.1\r\nHost: localhost:{port}\r\nOrigin: https://localhost:{port}\r\nConnection: close\r\n\r\n"),
    )
    .await;
    assert!(own.starts_with("HTTP/1.1 200"), "{own}");
    let foreign = over_tls(
        port,
        format!("GET /api/connections HTTP/1.1\r\nHost: localhost:{port}\r\nOrigin: https://evil.example\r\nConnection: close\r\n\r\n"),
    )
    .await;
    assert!(foreign.starts_with("HTTP/1.1 403"), "{foreign}");
    let plain = reqwest::Client::new().get(format!("http://127.0.0.1:{port}/health")).send().await;
    assert!(
        plain.is_err() || !plain.unwrap().status().is_success(),
        "plain HTTP is not served on the TLS port"
    );
}

#[test]
fn unreadable_tls_files_are_refused_with_their_own_text() {
    let dir = tempfile::tempdir().unwrap();
    let (cert, key) = files(dir.path());
    let missing = dir.path().join("yok.pem");
    assert!(crate::http::tls_acceptor(&missing, &key).is_err());
    assert!(crate::http::tls_acceptor(&cert, &missing).is_err());
    assert!(crate::http::tls_acceptor(&key, &key).is_err(), "a key is not a certificate");
    let t = crate::text::text(Code::TlsFiles);
    assert!(t.en.contains("--tls-cert") && t.tr.contains("--tls-key"));
    assert_eq!(json!(t.code), json!("tls_files"));
}

#[tokio::test(flavor = "multi_thread")]
async fn connection_move_re_points_a_connection_with_worlds_with_its_key_through_the_server_or_the_database() {
    let w = start().await;
    let (fake, c, _) = w.unhooked("ev").await;
    let key = fake.key("k1", Some("p1"));
    w.signed_in(c, &key).await;
    let moved = format!("{}/v1", fake.base_url.replace("127.0.0.1", "localhost"));
    let elsewhere = Fake::start().await;
    let refused = cli::move_to(&w.app.data_dir, w.addr.port(), c, &elsewhere.base_url, None).await.unwrap_err();
    assert!(
        refused.contains("knows none of the keys used to sign in on this connection") && refused.contains("anahtarların hiçbirini tanımıyor"),
        "{refused}"
    );
    let done = cli::move_to(&w.app.data_dir, w.addr.port(), c, &moved, None).await.unwrap();
    assert_eq!(
        done.base_url,
        moved.trim_end_matches("/v1"),
        "the running server proves the move with the key it holds"
    );
    assert_eq!(w.app.link(c).unwrap().base_url, done.base_url);

    let dir = tempfile::tempdir().unwrap();
    let port = free_port().await;
    let offline = cli::add(dir.path(), port, "kapalı", "http://127.0.0.1:9").await.unwrap();
    {
        let conn = crate::db::open(&dir.path().join(DB_FILE)).unwrap();
        let world = store::add_world(&conn, offline.id, Some("p1")).unwrap();
        let row = store::add_key(&conn, world, &crate::vault::digest(&key), b"sealed").unwrap();
        store::invalidate_key(&conn, row).unwrap();
    }
    assert!(cli::move_to(dir.path(), port, offline.id, &fake.base_url, Some("bsk_baska"))
        .await
        .unwrap_err()
        .contains("a key never used on this connection doesn't count"));
    let back = cli::move_to(dir.path(), port, offline.id, &format!("{}/", fake.base_url), Some(&key))
        .await
        .unwrap();
    assert_eq!(back.base_url, fake.base_url);
    let conn = crate::db::open(&dir.path().join(DB_FILE)).unwrap();
    assert!(
        store::key_by_hash(&conn, offline.id, &crate::vault::digest(&key))
            .unwrap()
            .unwrap()
            .invalid_at
            .is_none(),
        "the proven key counts again"
    );
}

#[test]
fn connection_move_takes_its_key_from_the_environment_or_standard_input_and_never_from_the_command_line() {
    let args = |all: &[&str]| all.iter().map(|a| a.to_string()).collect::<Vec<_>>();
    let mut none = std::io::Cursor::new(Vec::new());
    assert_eq!(
        cli::move_key(&args(&["connection-move", "1", "http://x", "--key", "bsk_gorunur"]), None, &mut none),
        Err(Code::Usage)
    );
    assert_eq!(
        cli::move_key(&args(&["connection-move", "1", "http://x", "--key=bsk_gorunur"]), None, &mut none),
        Err(Code::Usage)
    );
    assert_eq!(cli::move_key(&args(&["connection-move", "1", "http://x"]), None, &mut none), Ok(None));
    assert_eq!(
        cli::move_key(&args(&["connection-move", "1", "http://x"]), Some(" bsk_ortam ".into()), &mut none),
        Ok(Some("bsk_ortam".into()))
    );
    let mut piped = std::io::Cursor::new(b"bsk_girdi\n".to_vec());
    assert_eq!(
        cli::move_key(&args(&["connection-move", "1", "http://x", "--key-stdin"]), None, &mut piped),
        Ok(Some("bsk_girdi".into()))
    );
    let usage = crate::text::text(Code::Usage);
    assert!(usage.en.contains(crate::rules::MOVE_KEY_ENV) && usage.tr.contains(crate::rules::MOVE_KEY_ENV) && !usage.en.contains("--key <"));
}
