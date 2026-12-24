#[allow(dead_code)]
#[path = "../build/icons.rs"]
mod icons;

use std::path::{Path, PathBuf};

use engram_world_desktop::shell::tray_image;
use engram_world_desktop::updater::{enabled, endpoint_from, pubkey_from, world_only, DEFAULT_URL};
use serde_json::Value;
use tauri::Url;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn text(name: &str) -> String {
    std::fs::read_to_string(root().join(name)).unwrap_or_else(|e| panic!("{name}: {e}"))
}

fn json(name: &str) -> Value {
    serde_json::from_str(&text(name)).unwrap()
}

#[test]
fn a_fresh_clone_builds_its_icons_from_the_sources() {
    assert!(text(".gitignore").lines().any(|l| l.trim() == "icons/gen/"));
    assert!(!root().join("icons.mjs").exists() && !root().join("icons/gem.svg").exists());
    assert!(text("build.rs").contains("icons::write("));
    let config = json("tauri.conf.json");
    for icon in config["bundle"]["icon"].as_array().unwrap() {
        let path = icon.as_str().unwrap();
        assert!(path.starts_with("icons/gen/"), "{path}");
        assert!(std::fs::read(root().join(path)).unwrap().len() > 100, "{path}");
    }
    let small = std::fs::read(root().join(icons::SMALL)).unwrap();
    let tray = std::fs::read(root().join(icons::TRAY)).unwrap();
    assert_eq!(std::fs::read(root().join("icons/gen/32x32.png")).unwrap(), icons::render(&small, 32));
    assert_eq!(std::fs::read(root().join("icons/gen/tray/tray.png")).unwrap(), icons::render(&tray, 22));
    assert_eq!(std::fs::read(root().join("icons/gen/tray/tray@2x.png")).unwrap(), icons::render(&tray, 44));
    assert_eq!(
        text("../public/favicon.svg"),
        text("icons/icon-small.svg"),
        "the favicon is the small-size mark"
    );
}

#[test]
fn small_sizes_use_the_simplified_mark() {
    for size in [16, 24, 32] {
        assert_eq!(icons::source_for(size), icons::SMALL);
    }
    for size in [48, 64, 128, 256, 512, 1024] {
        assert_eq!(icons::source_for(size), icons::BIG);
    }
    let small = std::fs::read(root().join(icons::SMALL)).unwrap();
    let big = std::fs::read(root().join(icons::BIG)).unwrap();
    assert_eq!(icons::render(&small, 16), icons::render(&small, 16));
    assert_ne!(icons::render(&small, 16), icons::render(&big, 16));
    let png = icons::render(&small, 16);
    assert_eq!(&png[1..4], b"PNG");
    assert!(text(icons::SMALL).len() * 4 < text(icons::BIG).len(), "the small mark has far less detail");
}

#[test]
fn the_ico_and_icns_containers_hold_every_size() {
    let a = vec![1u8, 2, 3];
    let b = vec![4u8, 5];
    let ico = icons::ico(&[(16, a.clone()), (256, b.clone())]);
    assert_eq!(&ico[..6], &[0, 0, 1, 0, 2, 0]);
    assert_eq!((ico[6], ico[22]), (16, 0));
    assert_eq!(u32::from_le_bytes(ico[18..22].try_into().unwrap()), 38);
    assert_eq!(&ico[38..41], a.as_slice());
    assert_eq!(&ico[41..], b.as_slice());
    let icns = icons::icns(&[("icp4", a.clone()), ("ic10", b.clone())]);
    assert_eq!(&icns[..4], b"icns");
    assert_eq!(u32::from_be_bytes(icns[4..8].try_into().unwrap()) as usize, icns.len());
    assert_eq!(&icns[8..12], b"icp4");
    assert_eq!(u32::from_be_bytes(icns[12..16].try_into().unwrap()), 11);
    let kinds: Vec<&str> = icons::ICNS.iter().map(|(k, _)| *k).collect();
    for kind in ["icp4", "icp5", "ic07", "ic08", "ic09", "ic10", "ic11", "ic12", "ic13", "ic14"] {
        assert!(kinds.contains(&kind), "{kind}");
    }
    assert_eq!(icons::ICO, [16, 24, 32, 48, 64, 256]);
}

#[test]
fn the_tray_template_has_a_one_and_a_two_times_image_of_the_menu_bar_size() {
    let one = tray_image(1.0);
    let two = tray_image(2.0);
    assert_eq!((one.width(), one.height()), (22, 22));
    assert_eq!((two.width(), two.height()), (44, 44));
    assert_eq!(tray_image(1.25).width(), 22);
    assert_eq!(tray_image(3.0).width(), 44);
    assert!(text(icons::TRAY).contains("viewBox=\"0 0 22 22\""));
}

#[test]
fn the_binary_and_the_bundles_match_blackshard_s() {
    let config = json("tauri.conf.json");
    assert_eq!(config["mainBinaryName"], "engram-world");
    assert!(text("Cargo.toml").contains("[[bin]]\nname = \"engram-world\""));
    let bundle = &config["bundle"];
    assert_eq!(bundle["windows"]["nsis"]["languages"], serde_json::json!(["English", "Turkish"]));
    assert_eq!(bundle["windows"]["nsis"]["installMode"], "currentUser");
    assert_eq!(bundle["windows"]["webviewInstallMode"]["type"], "downloadBootstrapper");
    for kind in ["deb", "rpm"] {
        let depends: Vec<&str> = bundle["linux"][kind]["depends"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert!(depends.iter().any(|d| d.contains("webkit2gtk")), "{kind}");
        assert!(depends.iter().any(|d| d.contains("appindicator")), "{kind}");
    }
    for (source, target) in bundle["resources"].as_object().unwrap() {
        assert!(root().join(source).is_file(), "{source}");
        assert!(target.as_str().unwrap().starts_with("licenses/"));
    }
    let shipped: Vec<&str> = bundle["resources"].as_object().unwrap().values().map(|v| v.as_str().unwrap()).collect();
    assert!(shipped.contains(&"licenses/LICENSE") && shipped.contains(&"licenses/NOTICE"));
    assert!(text("NOTICE").contains("Apache License, Version 2.0"));
}

#[test]
fn macos_builds_are_signed_with_entitlements_and_localized() {
    let mac = json("tauri.macos.conf.json");
    let bundle = &mac["bundle"]["macOS"];
    assert_eq!(bundle["hardenedRuntime"], true);
    let entitlements = bundle["entitlements"].as_str().unwrap();
    let plist = text(entitlements);
    assert!(
        plist.contains("<key>com.apple.security.device.audio-input</key>"),
        "the hardened runtime needs the microphone entitlement"
    );
    assert!(
        !plist.contains("com.apple.security.network"),
        "sandbox-only keys do nothing without the App Sandbox"
    );
    for (_, source) in bundle["files"].as_object().unwrap() {
        assert!(root().join(source.as_str().unwrap()).is_file(), "{source}");
    }
    let info = text("Info.plist");
    assert!(info.contains("<key>CFBundleLocalizations</key>"));
    assert!(
        info.contains("<key>NSMicrophoneUsageDescription</key>"),
        "macOS refuses the microphone without a usage description"
    );
    for lang in ["en", "tr"] {
        let strings = text(&format!("macos/{lang}.lproj/InfoPlist.strings"));
        assert!(strings.contains("\"NSMicrophoneUsageDescription\" = \""), "{lang}");
    }
    assert!(text("macos/tr.lproj/InfoPlist.strings").contains("mikrofon"));
    assert!(info.contains("<string>tr</string>") && info.contains("<string>en</string>"));
    let run = text("run.mjs");
    let build = run
        .lines()
        .find(|l| l.contains("mode === \"build\""))
        .map(|_| run.split("mode === \"build\"").nth(1).unwrap().lines().nth(1).unwrap())
        .unwrap();
    assert!(build.contains("--no-sign"), "local builds stay unsigned");
    let release = run.split("mode === \"release\"").nth(1).unwrap().lines().nth(1).unwrap();
    assert!(!release.contains("--no-sign"), "release builds are signed");
    assert!(release.contains("tauri.updater.conf.json"));
    assert_eq!(json("tauri.updater.conf.json")["bundle"]["createUpdaterArtifacts"], true);
}

#[test]
fn updates_come_only_from_the_world_feed_and_are_signed() {
    let config = json("tauri.conf.json");
    let updater = &config["plugins"]["updater"];
    assert_eq!(updater["requireSignedVersion"], true);
    assert_eq!(updater["pubkey"], "", "the public key is supplied at build time");
    assert!(updater.get("endpoints").is_none());
    let default: Url = DEFAULT_URL.parse().unwrap();
    assert!(world_only(&default));
    assert!(DEFAULT_URL.ends_with("/releases/download/world-latest/latest.json"));
    for refused in [
        "https://github.com/egedursun/blackshard-engram/releases/latest/download/latest.json",
        "http://github.com/x/y/releases/download/world-latest/latest.json",
        "https://github.com/x/y/releases/download/v1.0.0/latest.json",
        "https://example.com/world-latest/feed.txt",
    ] {
        assert!(!world_only(&refused.parse().unwrap()), "{refused}");
        assert_eq!(endpoint_from(Some(refused)), None, "{refused}");
    }
    assert_eq!(endpoint_from(None), Some(default.clone()));
    assert_eq!(endpoint_from(Some("  ")), Some(default.clone()));
    assert_eq!(endpoint_from(Some("not a url")), None);
    assert_eq!(pubkey_from(Some(" key ")).as_deref(), Some("key"));
    assert_eq!(pubkey_from(Some("")), None);
    assert!(enabled(false, Some("k"), Some(&default)));
    assert!(!enabled(true, Some("k"), Some(&default)));
    assert!(!enabled(false, None, Some(&default)));
    assert!(!enabled(false, Some("k"), None));
}

#[test]
fn the_release_workflow_publishes_world_only_and_signs_and_notarizes() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.github/workflows/world-release.yml");
    let flow = std::fs::read_to_string(path).unwrap();
    assert!(flow.contains("tags: [\"world-v*\"]"));
    assert!(flow.contains("workflow_dispatch:"));
    assert!(!flow.contains("pull_request"));
    assert!(!flow.contains("releases/latest/download"));
    assert!(flow.contains("--latest=false"));
    assert!(!flow.contains("--latest=true") && !flow.contains("make_latest: true"));
    assert!(flow.contains("releases/download/world-latest/latest.json"));
    for name in [
        "secrets.ENGRAM_WORLD_UPDATER_PRIVATE_KEY",
        "secrets.ENGRAM_WORLD_UPDATER_PRIVATE_KEY_PASSWORD",
        "vars.ENGRAM_WORLD_UPDATER_PUBKEY",
        "secrets.APPLE_CERTIFICATE",
        "secrets.APPLE_CERTIFICATE_PASSWORD",
        "secrets.APPLE_SIGNING_IDENTITY",
        "secrets.APPLE_ID",
        "secrets.APPLE_PASSWORD",
        "secrets.APPLE_TEAM_ID",
    ] {
        assert!(flow.contains(name), "{name}");
    }
    assert!(flow.contains("xcrun notarytool submit") && flow.contains("xcrun stapler staple"));
    assert!(flow.contains("npm run desktop:release"));
    assert!(flow.contains("world/desktop/release/manifest.mjs"));
    let ci = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.github/workflows/world-ci.yml")).unwrap();
    assert!(ci.contains("on:\n  workflow_dispatch:\n\n"), "World CI stays manual");
    assert!(ci.contains("working-directory: world/desktop"));
    assert!(ci.contains("node --test release/manifest.test.mjs"));
}
