use engram_world_desktop::server::{Failure, PORT_ENV};
use engram_world_desktop::words::Lang;
use serde_json::Value;

fn read(name: &str) -> Value {
    serde_json::from_str(&std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(name)).unwrap()).unwrap()
}

#[test]
fn the_window_is_a_desktop_window_named_engram_world() {
    let config = read("tauri.conf.json");
    let window = &config["app"]["windows"][0];
    assert_eq!(window["label"], "main");
    assert_eq!(window["title"], "Engram World");
    assert_eq!((window["minWidth"].as_u64(), window["minHeight"].as_u64()), (Some(1040), Some(700)));
    assert_eq!((window["width"].as_u64(), window["height"].as_u64()), (Some(1320), Some(860)));
    assert_eq!(window["create"], false);
    assert_eq!(window["visible"], false);
    assert_eq!(config["productName"], "Engram World");
}

#[test]
fn development_uses_its_own_ports_and_identity() {
    let config = read("tauri.conf.json");
    let dev = read("tauri.dev.conf.json");
    let url = config["build"]["devUrl"].as_str().unwrap();
    let port: u16 = url.rsplit(':').next().unwrap().trim_end_matches('/').parse().unwrap();
    assert!(port >= 5400);
    assert!(![1420, 5390, 7731, 7740, 7900, 5080].contains(&port));
    assert_ne!(dev["identifier"], config["identifier"]);
    let package = read("../package.json");
    assert!(package["scripts"]["desktop:vite"].as_str().unwrap().contains(&format!("--port {port}")));
}

#[test]
fn release_builds_carry_no_devtools() {
    let manifest = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml")).unwrap();
    assert!(!manifest.contains("devtools"));
}

#[test]
fn the_tray_and_errors_follow_the_system_language() {
    assert_eq!(Lang::of(Some("tr-TR")), Lang::Tr);
    assert_eq!(Lang::of(Some("tr")), Lang::Tr);
    assert_eq!(Lang::of(Some("en-US")), Lang::En);
    assert_eq!(Lang::of(Some("trk")), Lang::En);
    assert_eq!(Lang::of(None), Lang::En);
    assert_eq!((Lang::Tr.open(), Lang::Tr.quit()), ("Engram World'ü aç", "Çık"));
    assert_eq!((Lang::En.open(), Lang::En.quit()), ("Open Engram World", "Quit"));
    for lang in [Lang::Tr, Lang::En] {
        let busy = lang.failure(&Failure::Busy(7740));
        assert!(busy.contains("7740") && busy.contains(PORT_ENV));
        assert!(
            !lang.failure(&Failure::Storage("disk full".into())).contains("disk full"),
            "raw errors stay in the log"
        );
    }
}

#[test]
fn every_bridge_command_has_a_permission_and_nothing_else_is_granted() {
    let build = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("build.rs")).unwrap();
    for command in engram_world_desktop::bridge::COMMANDS {
        assert!(build.contains(&format!("\"{command}\"")), "{command}");
    }
    assert_eq!(build.matches("\"screen_").count(), engram_world_desktop::bridge::COMMANDS.len());
    assert!(!std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities").exists());
    assert!(read("tauri.conf.json")["app"]["security"].get("capabilities").is_none());
}

#[test]
fn download_words_exist_in_both_languages() {
    for lang in [Lang::Tr, Lang::En] {
        assert!(lang.saved("a.md").contains("a.md"));
        assert!(lang.not_saved("a.md").contains("a.md"));
        assert!(!lang.ok().is_empty());
        assert!(lang.saved_hint("a.md", true).contains(lang.reveal(true)));
    }
    assert_ne!(Lang::Tr.saved("a"), Lang::En.saved("a"));
}

#[test]
fn the_shell_speaks_both_languages_everywhere() {
    use engram_world_desktop::server::Failure;
    for lang in [Lang::Tr, Lang::En] {
        let words = lang.menu().all();
        assert!(words.iter().all(|w| !w.trim().is_empty()));
        for failure in [
            Failure::Port("x".into()),
            Failure::Privileged(80),
            Failure::Busy(7740),
            Failure::Listen("e".into()),
            Failure::Storage("e".into()),
            Failure::Keychain("e".into()),
            Failure::Newer { found: 9, known: 8 },
            Failure::DiskFull,
            Failure::Denied("/d".into()),
            Failure::Damaged("/d".into()),
        ] {
            assert!(!lang.headline(&failure).is_empty());
            assert_ne!(lang.headline(&failure), "Engram World");
        }
        assert!(lang.failure(&Failure::Privileged(80)).contains("1024"));
        assert!(lang.already_running(7740).contains("7740"));
        assert!(lang.quit_body(2).contains('2'));
        assert!(lang.about_body("1.2.3").contains("1.2.3") && lang.about_body("1.2.3").contains("Apache"));
        assert!(!lang.close_body(true).is_empty() && lang.close_body(true) != lang.close_body(false));
        assert!(lang.status(1, 2).contains('2'));
        for text in [
            lang.open_running(),
            lang.retry(),
            lang.cancel(),
            lang.quit_action(),
            lang.about(),
            lang.licences(),
            lang.open_logs(),
            lang.saved_title(),
            lang.close_title(),
            lang.quit_title(),
        ] {
            assert!(!text.is_empty());
        }
    }
    assert_ne!(Lang::Tr.menu(), Lang::En.menu());
    assert_eq!(Lang::Tr.menu().copy, "Kopyala");
    assert_eq!(Lang::Tr.reveal(true), "Finder'da göster");
    assert_eq!(Lang::Tr.reveal(false), "Klasörde göster");
    assert_eq!(Lang::En.reveal(true), "Show in Finder");
    assert_eq!(Lang::En.status(0, 0), "Server running, no world open");
    assert_eq!(Lang::En.status(1, 0), "1 world open");
    assert_eq!(Lang::En.status(2, 1), "2 worlds open, 1 job running");
}

#[test]
fn the_language_follows_the_first_known_preferred_language() {
    assert_eq!(Lang::from_locales(["de-DE", "tr-TR", "en-US"]), Lang::Tr);
    assert_eq!(Lang::from_locales(["en-GB", "tr-TR"]), Lang::En);
    assert_eq!(Lang::from_locales(["fr-FR"]), Lang::En);
    assert_eq!(Lang::from_locales(["tr_TR.UTF-8"]), Lang::Tr);
    assert_eq!(Lang::from_locales(std::iter::empty::<&str>()), Lang::En);
}

#[test]
fn the_app_version_is_one_number_everywhere() {
    let package = read("../package.json");
    let manifest = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml")).unwrap();
    let cargo = manifest
        .lines()
        .find_map(|l| l.strip_prefix("version = \""))
        .map(|v| v.trim_end_matches('"'))
        .unwrap();
    assert_eq!(package["version"].as_str(), Some(cargo));
    assert_eq!(read("tauri.conf.json")["version"], "../package.json");
}

#[test]
fn tauri_pages_carry_a_strict_policy() {
    let config = read("tauri.conf.json");
    let csp = config["app"]["security"]["csp"].as_str().expect("a CSP");
    for part in [
        "default-src 'self'",
        "script-src 'self';",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "connect-src 'self' ipc: http://ipc.localhost",
    ] {
        assert!(csp.contains(part), "{part}");
    }
    assert!(!csp.contains("unsafe-eval"));
}

#[test]
fn a_lost_master_key_is_explained_in_one_language() {
    use engram_world_desktop::server::Failure;
    let lost = Failure::Keychain(engram_world_server::vault::lost());
    let t = engram_world_server::text::text(engram_world_server::text::Code::KeychainLost);
    let tr = Lang::Tr.failure(&lost);
    let en = Lang::En.failure(&lost);
    assert!(tr.contains(&t.tr) && !tr.contains(&t.en), "{tr}");
    assert!(en.contains(&t.en) && !en.contains(&t.tr), "{en}");
}
