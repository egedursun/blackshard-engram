use std::sync::Arc;

use serde_json::{json, Value};
use tauri::test::MockRuntime;
use tauri::Manager;

use super::*;
use crate::collective::testkit::Fake;
use crate::testing::TempDir;

const PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEZEQzdGODIzNUM3OThGQ0IKUldUTGozbGNJL2pIL2JMcC84NnAyOFRYeG5kYWNJSWZuWC9Xdkp4aDZFdUFuNzdRU0NFOHZmTHYK";
const SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUTGozbGNJL2pIL1U2MklxQmM2QVp4cHdXUUo5QU1JSjkwd2E5ODJzRHNmQ3VUbzc0N2pUTHdOeWxORzFJemd3UjhYdDFtRkdVcjZjaHhmcUliayt1NC93ekRRZ2pVbVFZPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3ODY3OTQ2CWZpbGU6cGF5bG9hZC5iaW4JdmVyc2lvbjo5OS4wLjAKMkswRE5LZ1BDZ2tHaHBraERNYXNwcnptTEl3dlVkb2h6YjdSdnZOYVZSdFZHRlVVWGR1Qm9DT2V4QUZsQnI1M0tCS3ZrZmU5QTR6R2lnelVnVW1LQXc9PQo=";
const PAYLOAD: &[u8] = b"BlackShard test package 99.0.0\n";
const TARGETS: &[&str] = &["darwin-aarch64", "darwin-aarch64-app", "darwin-x86_64", "darwin-x86_64-app", "linux-x86_64", "linux-aarch64", "windows-x86_64", "windows-aarch64"];

fn app() -> tauri::App<MockRuntime> {
    let mut context = tauri::test::mock_context(tauri::test::noop_assets());
    context.config_mut().plugins.0.insert("updater".into(), json!({ "pubkey": PUBKEY, "requireSignedVersion": true, "dangerousInsecureTransportProtocol": true }));
    tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(context).expect("mock app builds")
}

fn manifest(base: &str, version: &str) -> Value {
    let platforms: serde_json::Map<String, Value> = TARGETS.iter().map(|t| (t.to_string(), json!({ "url": format!("{base}/payload.bin"), "signature": SIGNATURE }))).collect();
    json!({ "version": version, "notes": "Daha sakin bir hafıza", "pub_date": "2026-12-21T10:00:00Z", "platforms": platforms })
}

struct Rig {
    app: tauri::App<MockRuntime>,
    fake: Fake,
    dir: TempDir,
    updates: Arc<Updates>,
}

impl Rig {
    async fn new(tag: &str, self_update: bool, payload: &'static [u8]) -> Rig {
        let fake = Fake::start().await;
        fake.on("GET", "/payload.bin", move |_| (200, payload.to_vec()));
        let dir = TempDir::new(tag);
        let updates = Updates::new(dir.join("updates"), Source::Organization(format!("{}/latest.json", fake.url)), self_update);
        let app = app();
        app.manage(updates.clone());
        Rig { app, fake, dir, updates }
    }

    fn serve(&self, version: &str) {
        self.fake.json("GET", "/latest.json", manifest(&self.fake.url, version));
    }

    fn handle(&self) -> &AppHandle<MockRuntime> {
        self.app.handle()
    }

    async fn check(&self, asked: bool) -> Status {
        check(self.handle(), &self.updates, asked).await;
        self.updates.status()
    }

    fn downloads(&self) -> usize {
        self.fake.seen("GET", "/payload.bin").len()
    }

    fn files(&self) -> (bool, bool) {
        let dir = self.dir.join("updates");
        (dir.join(PENDING_JSON).is_file(), dir.join(PENDING_BIN).is_file())
    }
}

mod integration {
    use super::*;

    #[tokio::test]
    async fn a_signed_update_is_downloaded_verified_and_kept_for_install() {
        let rig = Rig::new("updater-ready", true, PAYLOAD).await;
        rig.serve("99.0.0");
        let status = rig.check(false).await;
        assert_eq!(status.phase, Phase::Ready, "{status:?}");
        assert_eq!(status.version.as_deref(), Some("99.0.0"));
        assert_eq!(status.notes.as_deref(), Some("Daha sakin bir hafıza"));
        assert_eq!(status.downloaded, PAYLOAD.len() as u64);
        assert!(status.last_check.is_some());
        assert_eq!(rig.files(), (true, true));
        assert_eq!(std::fs::read(rig.dir.join("updates").join(PENDING_BIN)).unwrap(), PAYLOAD);
        assert!(rig.updates.pending().is_some());
        assert_eq!(rig.downloads(), 1);
        let saved = read_saved(&rig.dir.join("updates"));
        assert_eq!((saved.last_check, saved.last_failure), (status.last_check, None));
    }

    #[tokio::test]
    async fn a_tampered_package_is_rejected_and_never_kept() {
        let rig = Rig::new("updater-tampered", true, b"BlackShard test package 99.0.0 with a planted change\n").await;
        rig.serve("99.0.0");
        let status = rig.check(false).await;
        assert_eq!((status.phase, status.failure, status.asked), (Phase::Failed, Some(Failure::Signature), false));
        assert_eq!(rig.files(), (false, false));
        assert!(rig.updates.pending().is_none());
        assert_eq!(read_saved(&rig.dir.join("updates")).last_failure, Some(Failure::Signature));
    }

    #[tokio::test]
    async fn a_manifest_announcing_another_version_than_the_signed_one_is_rejected() {
        let rig = Rig::new("updater-version", true, PAYLOAD).await;
        rig.serve("99.1.0");
        let status = rig.check(true).await;
        assert_eq!((status.phase, status.failure, status.asked), (Phase::Failed, Some(Failure::Signature), true));
        assert_eq!(rig.files(), (false, false));
    }

    #[tokio::test]
    async fn an_older_or_equal_release_means_nothing_new() {
        let rig = Rig::new("updater-current", true, PAYLOAD).await;
        rig.serve("0.0.1");
        let status = rig.check(false).await;
        assert_eq!(status.phase, Phase::Current);
        assert!(status.last_check.is_some());
        assert_eq!(rig.downloads(), 0);
    }

    #[tokio::test]
    async fn a_package_that_cannot_update_itself_only_learns_the_version() {
        let rig = Rig::new("updater-manual", false, PAYLOAD).await;
        rig.serve("99.0.0");
        let status = rig.check(false).await;
        assert_eq!((status.phase, status.version.as_deref(), status.self_update), (Phase::Available, Some("99.0.0"), false));
        assert_eq!(rig.downloads(), 0);
        assert_eq!(rig.files(), (false, false));
    }

    #[tokio::test]
    async fn a_missing_feed_is_a_server_failure_and_an_unreachable_one_is_offline() {
        let rig = Rig::new("updater-missing", true, PAYLOAD).await;
        let status = rig.check(false).await;
        assert_eq!((status.phase, status.failure), (Phase::Failed, Some(Failure::Server)));
        let dir = TempDir::new("updater-offline");
        let offline = Updates::new(dir.join("updates"), Source::Organization("http://127.0.0.1:9/latest.json".into()), true);
        check(rig.handle(), &offline, true).await;
        let status = offline.status();
        assert_eq!((status.phase, status.failure, status.asked), (Phase::Failed, Some(Failure::Offline), true));
    }

    #[tokio::test]
    async fn a_verified_download_is_reused_instead_of_fetched_again() {
        let rig = Rig::new("updater-cache", true, PAYLOAD).await;
        rig.serve("99.0.0");
        rig.check(false).await;
        let again = Updates::new(rig.dir.join("updates"), Source::Organization(format!("{}/latest.json", rig.fake.url)), true);
        check(rig.handle(), &again, false).await;
        assert_eq!(again.status().phase, Phase::Ready);
        assert_eq!(rig.downloads(), 1);
    }

    #[tokio::test]
    async fn a_saved_update_is_restored_at_launch_only_while_its_signature_holds() {
        let rig = Rig::new("updater-restore", true, PAYLOAD).await;
        rig.serve("99.0.0");
        rig.check(false).await;
        let restored = restore(rig.handle(), &rig.updates).expect("a verified package is restored");
        assert_eq!(restored.update.version, "99.0.0");
        std::fs::write(rig.dir.join("updates").join(PENDING_BIN), b"planted").unwrap();
        assert!(restore(rig.handle(), &rig.updates).is_none());
        assert_eq!(rig.files(), (false, false), "a package that fails verification is removed");
    }

    #[tokio::test]
    async fn an_update_that_is_no_longer_newer_is_dropped_at_launch() {
        let rig = Rig::new("updater-stale", true, PAYLOAD).await;
        let mut raw = manifest(&rig.fake.url, "99.0.0");
        raw["version"] = json!("0.0.1");
        save_pending(&rig.dir.join("updates"), &raw, PAYLOAD).unwrap();
        assert!(restore(rig.handle(), &rig.updates).is_none());
        assert_eq!(rig.files(), (false, false));
    }

    #[tokio::test]
    async fn a_switched_off_install_drops_any_saved_update() {
        let rig = Rig::new("updater-off", true, PAYLOAD).await;
        save_pending(&rig.dir.join("updates"), &manifest(&rig.fake.url, "99.0.0"), PAYLOAD).unwrap();
        let off = Updates::new(rig.dir.join("updates"), Source::Off, true);
        assert!(restore(rig.handle(), &off).is_none());
        assert_eq!(rig.files(), (false, false));
        check(rig.handle(), &off, true).await;
        assert_eq!(off.status().phase, Phase::Off);
        assert!(rig.fake.all().is_empty(), "nothing is requested when updates are off");
    }

    #[tokio::test]
    async fn deferring_and_asking_go_through_the_same_state() {
        let rig = Rig::new("updater-defer", true, PAYLOAD).await;
        rig.serve("99.0.0");
        rig.check(false).await;
        let status = install_later(rig.handle(), &rig.updates);
        assert!(status.deferred);
        assert_eq!(refresh(rig.handle(), &rig.updates).waiting, None);
    }

    #[tokio::test]
    async fn an_install_waits_while_a_long_job_runs() {
        let rig = Rig::new("updater-busy", true, PAYLOAD).await;
        rig.serve("99.0.0");
        let state = crate::state::AppState::open(rig.dir.join("app")).expect("app state opens");
        state.clone_inner().downloading.store(true, std::sync::atomic::Ordering::SeqCst);
        rig.app.manage(state);
        rig.check(false).await;
        install(rig.handle(), &rig.updates).await;
        let status = rig.updates.status();
        assert_eq!((status.phase, status.waiting), (Phase::Ready, Some(Job::Download)));
        assert!(rig.updates.pending().is_some(), "nothing was installed");
        assert_eq!(rig.files(), (true, true));
        rig.app.state::<crate::state::AppState>().release_files();
    }
}

#[test]
fn failures_are_sorted_by_what_the_user_can_do_about_them() {
    assert_eq!(classify(&PluginError::ReleaseNotFound), Failure::Server);
    assert_eq!(classify(&PluginError::TargetsNotFound(vec!["linux-x86_64".into()])), Failure::Server);
    assert_eq!(classify(&PluginError::Network("503".into())), Failure::Server);
    assert_eq!(classify(&PluginError::MissingSignedVersion), Failure::Signature);
    assert_eq!(classify(&PluginError::InsecureTransportProtocol), Failure::Address);
    assert_eq!(classify(&PluginError::Io(std::io::Error::from(std::io::ErrorKind::StorageFull))), Failure::Disk);
    assert_eq!(classify(&PluginError::Io(std::io::Error::from(std::io::ErrorKind::PermissionDenied))), Failure::Install);
    assert_eq!(classify(&PluginError::Io(std::io::Error::from_raw_os_error(DISK_FULL[0]))), Failure::Disk);
    assert_eq!(classify(&PluginError::AuthenticationFailed), Failure::Install);
}

#[test]
fn only_the_app_bundle_the_nsis_installer_and_a_real_appimage_update_themselves() {
    use tauri::utils::config::BundleType;
    let app = Path::new("/Applications/BlackShard.app/Contents/MacOS/blackshard");
    let bare = Path::new("/opt/blackshard/bin/blackshard");
    assert!(self_updating(Some(BundleType::App), false, app, false));
    assert!(self_updating(Some(BundleType::Nsis), false, bare, false));
    assert!(self_updating(Some(BundleType::AppImage), true, bare, false));
    assert!(!self_updating(Some(BundleType::AppImage), false, bare, false));
    assert!(!self_updating(Some(BundleType::Msi), false, bare, false));
    assert!(!self_updating(Some(BundleType::Deb), false, bare, false));
    assert!(!self_updating(Some(BundleType::Rpm), false, bare, false));
    assert!(!self_updating(None, false, bare, false));
}

#[test]
fn a_development_build_or_a_mac_binary_outside_its_bundle_never_replaces_itself() {
    use tauri::utils::config::BundleType;
    let app = Path::new("/Applications/BlackShard.app/Contents/MacOS/blackshard");
    assert!(!self_updating(Some(BundleType::App), false, app, true));
    assert!(!self_updating(Some(BundleType::Nsis), false, app, true));
    assert!(!self_updating(Some(BundleType::App), false, Path::new("/work/src-tauri/target/debug/blackshard"), false));
    assert!(!self_updating(Some(BundleType::App), false, Path::new("/x/Contents/MacOS/blackshard"), false));
    assert!(!self_updating(Some(BundleType::App), false, Path::new("blackshard"), false));
}

#[test]
fn the_trigger_reaches_the_scheduler_once_it_is_installed() {
    trigger();
    let notify = TRIGGER.get_or_init(|| Arc::new(Notify::new())).clone();
    trigger();
    let runtime = tokio::runtime::Builder::new_current_thread().enable_time().build().unwrap();
    runtime.block_on(async { tokio::time::timeout(Duration::from_secs(1), notify.notified()).await.expect("the trigger is delivered") });
}

#[test]
fn the_windows_installer_runs_in_the_app_language_without_asking() {
    assert_eq!(installer_language(crate::i18n::Lang::Tr), "1055");
    assert_eq!(installer_language(crate::i18n::Lang::En), "1033");
    let app = tauri::test::mock_builder().build(tauri::test::mock_context(tauri::test::noop_assets())).expect("mock app builds");
    let key = installer_key(app.handle());
    assert!(key.starts_with("HKCU\\Software\\") && key.split('\\').count() == 4, "{key}");
    let publisher = bundled_publisher().expect("the bundle names a publisher");
    assert_eq!(key, format!("HKCU\\Software\\{publisher}\\{}", app.config().product_name.clone().unwrap_or_else(|| app.package_info().name.clone())), "the same key the NSIS installer reads, even though the runtime config carries no publisher");
    remember_installer_language(app.handle());
}
