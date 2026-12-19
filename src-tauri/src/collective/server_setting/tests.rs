use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::Arc;

use collective_protocol::api::{Checkout, Packages};
use collective_protocol::{ServerInfo, Supported, PROTOCOL};
use rcgen::{BasicConstraints, CertificateParams, IsCa, Issuer, KeyPair, KeyUsagePurpose, SanType};

use super::{probe, TestError, Tested};

#[derive(Clone, Copy)]
enum Answer {
    Collective(Supported),
    Other,
}

fn respond<S: Read + Write>(stream: &mut S, answer: Answer) {
    let mut seen = Vec::new();
    let mut buf = [0u8; 1024];
    while !seen.windows(4).any(|w| w == b"\r\n\r\n") {
        match stream.read(&mut buf) {
            Ok(0) | Err(_) => return,
            Ok(n) => seen.extend_from_slice(&buf[..n]),
        }
    }
    let head = String::from_utf8_lossy(&seen);
    let path = head.split_whitespace().nth(1).unwrap_or("/").to_string();
    let (code, body) = match answer {
        Answer::Collective(protocol) if path == collective_protocol::VERSION_PATH => ("200 OK", serde_json::to_string(&ServerInfo { protocol, rules: None, prices: None, packages: None, support_address: None, maintenance: None }).unwrap()),
        Answer::Collective(_) if path == collective_protocol::api::paths::PACKAGES => ("200 OK", serde_json::to_string(&Packages { packages: vec![], checkout: Checkout::Internal, custom_amounts: false }).unwrap()),
        _ => ("404 Not Found", "<html>not here</html>".to_string()),
    };
    let reply = format!("HTTP/1.1 {code}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
    let _ = stream.write_all(reply.as_bytes());
    let _ = stream.flush();
}

fn plain(answer: Answer) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            respond(&mut stream, answer);
        }
    });
    format!("http://127.0.0.1:{port}")
}

struct Signed {
    url: String,
    root: Vec<u8>,
}

fn signed_by_own_root(answer: Answer) -> Signed {
    let root_key = KeyPair::generate().unwrap();
    let mut root_params = CertificateParams::new(Vec::<String>::new()).unwrap();
    root_params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    root_params.key_usages = vec![KeyUsagePurpose::KeyCertSign, KeyUsagePurpose::DigitalSignature];
    let root = root_params.self_signed(&root_key).unwrap();
    let issuer = Issuer::new(root_params, root_key);
    let leaf_key = KeyPair::generate().unwrap();
    let mut leaf_params = CertificateParams::new(vec!["localhost".to_string()]).unwrap();
    leaf_params.subject_alt_names.push(SanType::IpAddress(std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST)));
    let leaf = leaf_params.signed_by(&leaf_key, &issuer).unwrap();
    let key = rustls::pki_types::PrivateKeyDer::Pkcs8(rustls::pki_types::PrivatePkcs8KeyDer::from(leaf_key.serialize_der()));
    let config = rustls::ServerConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(vec![leaf.der().clone()], key)
        .unwrap();
    let config = Arc::new(config);
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for tcp in listener.incoming().flatten() {
            let Ok(connection) = rustls::ServerConnection::new(config.clone()) else { continue };
            let mut stream = rustls::StreamOwned::new(connection, tcp);
            respond(&mut stream, answer);
            stream.conn.send_close_notify();
            let _ = stream.flush();
        }
    });
    Signed { url: format!("https://127.0.0.1:{port}"), root: root.der().to_vec() }
}

fn app_client() -> reqwest::Client {
    super::client::http_builder().timeout(std::time::Duration::from_secs(10)).build().unwrap()
}

fn ours() -> Answer {
    Answer::Collective(Supported { min: PROTOCOL, max: PROTOCOL })
}

#[test]
fn the_operating_system_store_is_read_on_every_platform() {
    let found = rustls_native_certs::load_native_certs();
    assert!(!found.certs.is_empty(), "the system root store has certificates: {:?}", found.errors);
    assert!(super::client::http_builder().build().is_ok());
}

mod integration {
    use super::*;

    #[tokio::test(flavor = "multi_thread")]
    async fn the_connection_test_names_each_way_a_server_can_be_wrong() {
        let http = app_client();
        let gone = {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port())
        };
        assert_eq!(probe(&http, &gone, false, false).await.error, Some(TestError::Unreachable));
        assert_eq!(probe(&http, "http://kurum.example", true, false).await.error, Some(TestError::Insecure));
        assert_eq!(probe(&http, &plain(Answer::Other), false, false).await.error, Some(TestError::NotCollective));
        let newer_server = plain(Answer::Collective(Supported { min: PROTOCOL + 1, max: PROTOCOL + 1 }));
        assert_eq!(probe(&http, &newer_server, false, false).await.error, Some(TestError::AppOld));
        let older_server = plain(Answer::Collective(Supported { min: PROTOCOL - 1, max: PROTOCOL - 1 }));
        assert_eq!(probe(&http, &older_server, false, false).await.error, Some(TestError::ServerOld));
        let good = plain(ours());
        assert_eq!(probe(&http, &format!("{good}/"), false, false).await, Tested { ok: true, checkout: Some(Checkout::Internal), error: None });
        assert_eq!(probe(&http, &good, false, true).await, Tested { ok: true, checkout: None, error: None });
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_server_signed_by_an_untrusted_root_is_a_certificate_error_and_trusting_the_root_fixes_it() {
        let server = signed_by_own_root(ours());
        assert_eq!(probe(&app_client(), &server.url, true, false).await.error, Some(TestError::Certificate));

        let error = app_client().get(&server.url).send().await.unwrap_err();
        assert!(super::super::client::is_certificate(&error));
        let crate::collective::client::Fail::App(crate::error::AppError::Validation(text)) = crate::collective::client::Fail::from(error) else { panic!("a certificate failure is shown as a message") };
        assert_eq!(text, crate::t!("core.collective.certificate"));

        let trusting = super::super::client::http_builder().add_root_certificate(reqwest::Certificate::from_der(&server.root).unwrap()).build().unwrap();
        assert_eq!(probe(&trusting, &server.url, true, false).await, Tested { ok: true, checkout: Some(Checkout::Internal), error: None });

    }

    #[test]
    fn collective_json_survives_a_write_that_stopped_halfway() {
        let dir = std::env::temp_dir().join(format!("bs-collective-json-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = super::super::path_in(&dir);
        super::super::write(&file, Some("https://kurum.example/collective"), 1).unwrap();
        std::fs::write(file.with_extension("partial"), b"{\"url\": \"https://yar").unwrap();
        assert_eq!(super::super::read(&file).as_deref(), Some("https://kurum.example/collective"));
        let stored: serde_json::Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        assert_eq!(stored, serde_json::json!({ "url": "https://kurum.example/collective", "changed_at": 1 }));
        super::super::write(&file, Some("https://diger.example"), 2).unwrap();
        assert_eq!(super::super::read(&file).as_deref(), Some("https://diger.example"));
        assert!(!file.with_extension("partial").exists());
        super::super::write(&file, None, 3).unwrap();
        assert_eq!(super::super::read(&file), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_server_cannot_change_while_a_profile_has_cloud_sync_started() {
        let dir = std::env::temp_dir().join(format!("bs-collective-lock-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let state = crate::state::AppState::open(dir.join("app")).unwrap();
        let synced = state.create_profile("Deniz Aksu", "1988-11-17", crate::profiles::Gender::Other, "kilit-şifre-1", crate::i18n::Lang::Tr, 1).unwrap();
        state.create_profile("Ayla Kaya", "1990-02-03", crate::profiles::Gender::Other, "kilit-şifre-2", crate::i18n::Lang::Tr, 2).unwrap();
        assert!(super::super::locked_by_sync(&state).is_empty());
        crate::collective::save(&state, &synced.id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
        assert_eq!(super::super::locked_by_sync(&state), vec!["Deniz Aksu".to_string()]);
        let before = super::super::chosen();
        let refused = crate::i18n::within(crate::i18n::Lang::Tr, || super::super::set(&state, Some("https://kurum.example"), 5));
        match refused {
            Err(crate::error::AppError::Validation(text)) => assert!(text.contains("Deniz Aksu") && !text.contains("Ayla"), "{text}"),
            other => panic!("refused while a profile syncs: {other:?}"),
        }
        assert_eq!(super::super::chosen(), before);
        assert!(!super::super::path(&state).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_version_read_after_an_unsupported_protocol_follows_a_server_updated_during_the_run() {
        use std::sync::atomic::{AtomicU32, Ordering};
        let max = Arc::new(AtomicU32::new(PROTOCOL - 1));
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
        let served = max.clone();
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let mut seen = Vec::new();
                let mut buf = [0u8; 1024];
                while !seen.windows(4).any(|w| w == b"\r\n\r\n") {
                    match stream.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => seen.extend_from_slice(&buf[..n]),
                    }
                }
                let top = served.load(Ordering::SeqCst);
                let range = Supported { min: top.min(PROTOCOL), max: top };
                let head = String::from_utf8_lossy(&seen).to_string();
                let (code, body) = if head.contains(collective_protocol::VERSION_PATH) {
                    ("200 OK", serde_json::to_string(&ServerInfo { protocol: range, rules: None, prices: None, packages: None, support_address: None, maintenance: None }).unwrap())
                } else if range.accepts(PROTOCOL) {
                    ("200 OK", serde_json::to_string(&Packages { packages: vec![], checkout: Checkout::Internal, custom_amounts: false }).unwrap())
                } else {
                    ("400 Bad Request", serde_json::to_string(&collective_protocol::ErrorBody::new(collective_protocol::ErrorCode::UnsupportedProtocol)).unwrap())
                };
                let reply = format!("HTTP/1.1 {code}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                let _ = stream.write_all(reply.as_bytes());
            }
        });
        let client = crate::collective::client::Client::at(&base);
        let ask = || client.json::<(), Packages>(reqwest::Method::GET, collective_protocol::api::paths::PACKAGES, &[], None);
        assert!(ask().await.is_err());
        assert_eq!(super::super::client::known_range(&base).map(|r| r.max), Some(PROTOCOL - 1), "the old server is remembered");
        max.store(PROTOCOL, Ordering::SeqCst);
        assert!(ask().await.is_ok());
        assert_eq!(super::super::client::known_range(&base), None, "a request that works again forgets the old range");
        max.store(PROTOCOL - 1, Ordering::SeqCst);
        assert!(ask().await.is_err());
        assert_eq!(super::super::client::known_range(&base).map(|r| r.max), Some(PROTOCOL - 1));
    }
}
