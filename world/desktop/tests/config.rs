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
    assert_eq!((window["minWidth"].as_u64(), window["minHeight"].as_u64()), (Some(1280), Some(800)));
    assert!(window["width"].as_u64() >= Some(1280) && window["height"].as_u64() >= Some(800));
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
fn icons_come_from_generated_files_only() {
    let config = read("tauri.conf.json");
    for icon in config["bundle"]["icon"].as_array().unwrap() {
        assert!(icon.as_str().unwrap().starts_with("icons/gen/"), "{icon}");
    }
    let ignored = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(".gitignore")).unwrap();
    assert!(ignored.lines().any(|l| l.trim() == "icons/gen/"));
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
        assert!(lang.failure(&Failure::Storage("disk full".into())).contains("disk full"));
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
        assert!(!lang.show_in_folder().is_empty() && !lang.ok().is_empty());
    }
    assert_ne!(Lang::Tr.saved("a"), Lang::En.saved("a"));
}
