#[allow(dead_code)]
#[path = "../build/icons.rs"]
mod icons;

use std::path::{Path, PathBuf};

use engram_world_desktop::shell::tray_image;
use engram_world_desktop::updater::{enabled, endpoint_from, exact_target, pubkey_from, world_only, DEFAULT_URL};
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
    assert_eq!(std::fs::read(root().join("icons/gen/tray/color.png")).unwrap(), icons::render(&small, 32));
    assert_eq!(std::fs::read(root().join("icons/gen/tray/color@2x.png")).unwrap(), icons::render(&small, 64));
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
        if target == "sfx/" {
            assert_eq!(source, "../assets/sfx/");
            assert!(root().join(source).is_dir(), "{source}");
            continue;
        }
        assert!(
            !source.contains("assets") && !target.as_str().unwrap().contains("music"),
            "{source}: the music is fetched once, never bundled"
        );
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
    // World CI runs on every push to main and every pull request that touches World, and the release reuses it.
    assert!(
        ci.contains(
            "on:\n  push:\n    branches: [main]\n    paths:\n      - \"world/**\"\n      - \".github/workflows/world-ci.yml\"\n  pull_request:\n    paths:\n      - \"world/**\"\n      - \".github/workflows/world-ci.yml\"\n  workflow_dispatch:\n  workflow_call:\n\n"
        ),
        "World CI runs on World's pushes and pull requests, by hand, and is reused by the release"
    );
    assert!(ci.contains("working-directory: world/desktop"));
    assert!(ci.contains("node --test release/manifest.test.mjs release/signature.test.mjs release/updater-e2e.test.mjs"));
    assert!(
        ci.contains("os: [macos-latest, ubuntu-24.04, windows-latest]"),
        "the desktop is checked on Windows too"
    );
}

fn job<'a>(flow: &'a str, name: &str) -> &'a str {
    let start = flow.find(&format!("\n  {name}:\n")).unwrap_or_else(|| panic!("no {name} job")) + 1;
    let rest = &flow[start..];
    let end = rest
        .match_indices("\n  ")
        .map(|(i, _)| i)
        .find(|&i| rest[i + 3..].chars().next().is_some_and(|c| c.is_ascii_alphabetic()))
        .unwrap_or(rest.len());
    &rest[..end]
}

#[test]
fn release_secrets_reach_only_the_steps_that_sign() {
    let flow = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.github/workflows/world-release.yml")).unwrap();
    for name in ["prepare", "build", "publish"] {
        assert!(!job(&flow, name).contains("GITHUB_ENV"), "no secret is exported to later steps in {name}");
    }
    let top = flow.split("\njobs:").next().unwrap();
    assert!(top.contains("permissions:\n  contents: read"));
    assert!(!top.contains("secrets."), "no secret at the workflow level");
    let build = job(&flow, "build");
    assert!(build.contains("permissions:\n      contents: read"));
    let install = build.find("run: npm ci").unwrap();
    let first_secret = build.find("secrets.").unwrap();
    assert!(install < first_secret, "packages are installed before any secret is in reach");
    for name in ["prepare", "publish"] {
        assert!(job(&flow, name).contains("permissions:\n      contents: write"), "{name}");
    }
    assert!(job(&flow, "build").contains("needs: [prepare, checks]"));
    assert!(
        flow.contains("uses: ./.github/workflows/world-ci.yml"),
        "the release runs the World checks first"
    );
    assert!(
        flow.contains("world/desktop/release/signature.mjs"),
        "the key pair and every package are checked against the public key"
    );
    assert!(flow.contains("npx tauri signer sign"));
    assert!(flow.contains("--changelog world/CHANGELOG.md"));
    assert!(flow.contains("refs/tags/$LATEST_TAG"), "the feed tag moves with each release");
    let publish = job(&flow, "publish");
    let upload = publish.find("Upload the installers").unwrap();
    let feed = publish.find("Point the World update feed").unwrap();
    assert!(!publish[upload..feed].contains("latest.json"), "latest.json lives only on the feed release");
    for name in [
        "APPLE_ID",
        "APPLE_PASSWORD",
        "APPLE_TEAM_ID",
        "ENGRAM_WORLD_UPDATER_PRIVATE_KEY",
        "APPLE_CERTIFICATE",
    ] {
        assert!(job(&flow, "prepare").contains(name), "{name} is checked before publishing");
    }
    let changelog = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../CHANGELOG.md")).unwrap();
    let package: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../package.json")).unwrap()).unwrap();
    assert!(
        changelog.contains(&format!("## [{}]", package["version"].as_str().unwrap())),
        "the current version has release notes"
    );
}

#[test]
fn deb_rpm_and_msi_installs_ask_only_for_their_own_update_package() {
    use tauri::utils::config::BundleType;
    assert_eq!(exact_target(Some(BundleType::Deb), "x86_64").as_deref(), Some("linux-x86_64-deb"));
    assert_eq!(exact_target(Some(BundleType::Rpm), "x86_64").as_deref(), Some("linux-x86_64-rpm"));
    assert_eq!(exact_target(Some(BundleType::Msi), "x86_64").as_deref(), Some("windows-x86_64-msi"));
    for own in [BundleType::AppImage, BundleType::Nsis, BundleType::App] {
        assert_eq!(exact_target(Some(own), "x86_64"), None, "self-updating bundles use the plugin's own lookup");
    }
    assert_eq!(exact_target(None, "aarch64"), None);
}

#[test]
fn an_update_waits_for_idle_work_and_a_shown_window() {
    use engram_world_desktop::updater::{automatic, first_check, next_step, Step};
    assert_eq!(next_step(true, true, false), Step::WaitIdle, "never while jobs run");
    assert_eq!(next_step(true, false, true), Step::WaitIdle, "not even in the automatic test build");
    assert_eq!(next_step(false, false, false), Step::WaitWindow, "no modal over a closed window");
    assert_eq!(next_step(false, true, false), Step::Ask);
    assert_eq!(next_step(false, false, true), Step::Install);
    assert!(!automatic(), "only the end-to-end build installs without asking");
    assert_eq!(first_check(), std::time::Duration::from_secs(90));
    let local: Url = "http://127.0.0.1:9/latest.json".parse().unwrap();
    assert!(!world_only(&local), "a normal build never reads a plain http feed");
    for lang in [engram_world_desktop::words::Lang::Tr, engram_world_desktop::words::Lang::En] {
        assert!(!lang.update_downloading().is_empty());
    }
}

#[test]
fn a_windows_update_stops_the_server_before_the_installer_takes_over() {
    let source = text("src/updater.rs");
    assert!(source.contains(".on_before_exit(move || crate::shell::stop(&stopping))"));
    assert!(text("Cargo.toml").contains("updater-e2e = []"));
}

#[test]
fn world_starts_at_login_hidden_and_the_uninstallers_remove_the_entry() {
    use engram_world_desktop::launch::{desktop_entry, run_value, started_at_login, starts_hidden, AGENT, ARG, MARKER, NAME};
    let config = json("tauri.conf.json");
    let mac = json("tauri.macos.conf.json");
    let plist = text("macos/autostart.plist");
    assert_eq!(
        mac["bundle"]["macOS"]["files"][format!("Library/LaunchAgents/{AGENT}")],
        "./macos/autostart.plist"
    );
    assert!(plist.contains("<string>com.blackshard.world.autostart</string>"));
    assert!(plist.contains("<string>Contents/MacOS/engram-world</string>") && plist.contains(&format!("<string>{ARG}</string>")));
    assert!(
        plist.contains("<string>com.blackshard.world</string>"),
        "the login item is shown under Engram World"
    );
    assert_eq!(config["bundle"]["windows"]["nsis"]["installerHooks"], "./windows/hooks.nsh");
    let hooks = text("windows/hooks.nsh");
    assert!(
        hooks.contains("NSIS_HOOK_PREUNINSTALL") && hooks.contains("\"/UPDATE\""),
        "an update keeps the entry"
    );
    assert!(hooks.contains(&format!("CurrentVersion\\Run\" \"{NAME}\"")) && hooks.contains(MARKER));
    for kind in ["deb", "rpm"] {
        assert_eq!(config["bundle"]["linux"][kind]["postRemoveScript"], "./linux/postrm.sh");
    }
    let postrm = text("linux/postrm.sh");
    assert!(postrm.contains(&format!(".config/autostart/{NAME}.desktop")) && postrm.contains("^Exec=/usr/bin/engram-world ") && postrm.contains(MARKER));
    let plain = desktop_entry("/usr/bin/engram-world");
    assert!(
        plain.contains("\nExec=/usr/bin/engram-world --autostart\n") && plain.contains("\nTryExec=/usr/bin/engram-world\n"),
        "{plain}"
    );
    let spaced = desktop_entry("/home/deniz/My Apps/Engram World.AppImage");
    assert!(
        spaced.contains("\nExec=\"/home/deniz/My Apps/Engram World.AppImage\" --autostart\n"),
        "{spaced}"
    );
    assert_eq!(
        run_value(r"C:\Users\d\AppData\Local\Engram World\engram-world.exe"),
        r#""C:\Users\d\AppData\Local\Engram World\engram-world.exe" --autostart"#
    );
    assert!(started_at_login(["engram-world".to_string(), ARG.to_string()]));
    assert!(!started_at_login(["engram-world".to_string()]));
    assert!(starts_hidden(true, true));
    assert!(!starts_hidden(true, false), "without a tray it opens its window, or nothing would show it");
    assert!(!starts_hidden(false, true));
}

#[test]
fn the_tray_icon_is_crisp_and_small_on_every_system() {
    use engram_world_desktop::shell::{late_show, remembers, tray_icon_for};
    let (mac, templated) = tray_icon_for(true, 1.0);
    assert!(templated && mac.width() == 22);
    let (other, templated) = tray_icon_for(false, 2.0);
    assert!(
        !templated && other.width() == 64,
        "Linux and Windows get the small colour mark, not the 512 px icon"
    );
    assert_eq!(tray_icon_for(false, 1.0).0.width(), 32);
    let tray = text(icons::TRAY);
    for soft in ["1.6", "1.1", "10.5"] {
        assert!(
            !tray.contains(&format!("\"{soft}\"")) && !tray.contains(&format!(",{soft} ")),
            "{soft} lands between pixels"
        );
    }
    assert!(
        text(icons::SMALL).contains("translate(6.4 6.4) scale(0.8)"),
        "the small mark sits on the big mark's 80% grid"
    );
    let big = text(icons::BIG);
    for dead in ["id=\"orb\"", "id=\"pl\"", "id=\"beam\"", "id=\"halo\""] {
        assert!(!big.contains(dead), "{dead}");
    }
    assert!(remembers("main") && !remembers("viewer-1"), "only the main window's place is saved");
    assert!(late_show(false, false));
    assert!(!late_show(false, true), "a window closed in its first seconds stays closed");
    assert!(!late_show(true, false));
}

#[test]
fn autostart_registers_once_says_why_it_failed_and_never_retries_by_itself() {
    use engram_world_desktop::launch::{attempt_needed, decide, macos_outcome, macos_state, sm_reason, State};
    assert_eq!(sm_reason("SMAppServiceErrorDomain", 3), "invalid_signature (SMAppServiceErrorDomain 3)");
    assert_eq!(sm_reason("NSPOSIXErrorDomain", 1), "not_permitted (NSPOSIXErrorDomain 1)");
    assert_eq!(sm_reason("x/../y z", 99), "error (x..yz 99)", "only a plain domain name reaches the log");
    assert_eq!(macos_outcome(Ok(()), 1), State::On);
    assert_eq!(
        macos_outcome(Ok(()), 2),
        State::NeedsApproval,
        "registered, waiting for the person in Login Items"
    );
    assert_eq!(
        macos_outcome(Err(("SMAppServiceErrorDomain".into(), 12)), 0),
        State::On,
        "already registered is success"
    );
    assert_eq!(
        macos_outcome(Err(("SMAppServiceErrorDomain".into(), 1)), 1),
        State::On,
        "the system's own status wins"
    );
    assert_eq!(
        macos_outcome(Err(("SMAppServiceErrorDomain".into(), 3)), 0),
        State::Failed("invalid_signature (SMAppServiceErrorDomain 3)".into())
    );
    assert_eq!(macos_state(1, true), State::On);
    assert_eq!(macos_state(2, true), State::NeedsApproval);
    assert_eq!(macos_state(0, true), State::OffInSystem, "turned off in System Settings stays off");
    assert!(attempt_needed(false, false, false));
    assert!(!attempt_needed(false, true, false), "registered once");
    assert!(!attempt_needed(false, false, true), "a failure is not retried at every start");
    assert!(!attempt_needed(true, false, false), "development builds never register");
    assert_eq!(decide(true, false, None), Some(State::NotInDev));
    assert_eq!(decide(false, false, Some("x".into())), Some(State::Failed("x".into())));
    assert_eq!(decide(false, true, None), None);
    assert_eq!(
        decide(false, false, Some("invalid_signature (SMAppServiceErrorDomain 3)".into())),
        Some(State::SignedOnly),
        "an ad-hoc-signed local build says plainly that only signed releases start at login"
    );
    assert_eq!(serde_json::to_value(State::SignedOnly).unwrap(), serde_json::json!({ "state": "signed_only" }));
    assert_eq!(
        serde_json::to_value(State::Failed("r".into())).unwrap(),
        serde_json::json!({ "state": "failed", "reason": "r" })
    );
    assert_eq!(
        serde_json::to_value(State::NeedsApproval).unwrap(),
        serde_json::json!({ "state": "needs_approval" })
    );
    let line: Value = serde_json::from_str(&engram_world_desktop::logs::line_with(
        "autostart_failed",
        &[("reason", "r".into()), ("event", "x".into())],
    ))
    .unwrap();
    assert_eq!(
        (line["event"].as_str(), line["reason"].as_str(), line["source"].as_str()),
        (Some("autostart_failed"), Some("r"), Some("desktop"))
    );
    let hooks = text("windows/hooks.nsh");
    assert!(hooks.contains("IfErrors 0 +5") && hooks.contains(".autostart-failed"));
    assert!(text("linux/postrm.sh").contains(".autostart-failed"));
}

#[test]
fn the_release_uploads_the_music_where_the_app_looks_before_publishing_the_installers() {
    let tag = engram_world_desktop::rules::MUSIC_TAG;
    let flow = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.github/workflows/world-release.yml")).unwrap();
    let publish = job(&flow, "publish");
    let music = publish
        .find(&format!(
            "release/music.mjs --manifest world/assets/music.json --dir world/assets/music --tag {tag}"
        ))
        .unwrap();
    assert!(music < publish.find("Upload the installers and publish the release").unwrap());
    assert!(text("release/music.mjs").contains(&format!("MUSIC_TAG = \"{tag}\"")));
}
