use std::ops::Deref;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use crate::user_data::UserData;

pub const PROFILE: &str = "0123456789abcdef0123456789abcdef";

static NEXT: AtomicU64 = AtomicU64::new(0);

#[derive(Debug)]
pub struct TempDir {
    path: PathBuf,
}

impl TempDir {
    pub fn new(tag: &str) -> TempDir {
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let unique = &uuid::Uuid::new_v4().simple().to_string()[..8];
        let path = std::env::temp_dir().join(format!("bs-{tag}-{}-{n}-{unique}", std::process::id()));
        std::fs::create_dir_all(&path).expect("a test temp dir can be created");
        TempDir { path }
    }

    pub fn claim(path: PathBuf) -> TempDir {
        TempDir { path }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Deref for TempDir {
    type Target = Path;

    fn deref(&self) -> &Path {
        &self.path
    }
}

impl AsRef<Path> for TempDir {
    fn as_ref(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

pub struct TempData {
    data: Arc<UserData>,
    dir: TempDir,
}

impl TempData {
    pub fn new(tag: &str) -> TempData {
        TempData::with_profile(tag, PROFILE)
    }

    pub fn unique(tag: &str) -> TempData {
        TempData::with_profile(tag, &uuid::Uuid::new_v4().simple().to_string())
    }

    fn with_profile(tag: &str, profile: &str) -> TempData {
        let dir = TempDir::new(tag);
        let data = Arc::new(UserData::open(dir.path(), profile, crate::vault::Vault::for_tests(profile)).expect("test user data opens"));
        TempData { data, dir }
    }

    pub fn arc(&self) -> Arc<UserData> {
        self.data.clone()
    }

    pub fn root(&self) -> &Path {
        self.dir.path()
    }
}

impl Deref for TempData {
    type Target = Arc<UserData>;

    fn deref(&self) -> &Arc<UserData> {
        &self.data
    }
}

pub fn temp_data(tag: &str) -> TempData {
    TempData::new(tag)
}

pub type MockApp = tauri::App<tauri::test::MockRuntime>;

pub const PASSWORD: &str = "deneme-şifre-1";

pub struct TestApp {
    pub app: MockApp,
    pub profile: String,
    dir: TempDir,
}

impl TestApp {
    pub fn new(tag: &str) -> TestApp {
        let dir = TempDir::new(tag);
        let state = crate::state::AppState::open(dir.join("app")).expect("app state opens");
        let profile = state.create_profile("Elif Aksoy", "1990-05-14", crate::profiles::Gender::Female, PASSWORD, crate::i18n::Lang::Tr, 1).expect("a profile is created");
        state.sign_in(&profile.id, PASSWORD, 2).expect("the profile signs in");
        let app = tauri::test::mock_builder().plugin(tauri_plugin_notification::init()).manage(state).build(tauri::test::mock_context(tauri::test::noop_assets())).expect("mock app builds");
        TestApp { app, profile: profile.id, dir }
    }

    pub fn state(&self) -> tauri::State<'_, crate::state::AppState> {
        tauri::Manager::state::<crate::state::AppState>(&self.app)
    }

    pub fn handle(&self) -> &tauri::AppHandle<tauri::test::MockRuntime> {
        self.app.handle()
    }

    pub fn data(&self) -> Arc<UserData> {
        self.state().active_data().expect("a signed-in profile has data")
    }

    pub fn root(&self) -> &Path {
        self.dir.path()
    }
}

impl Drop for TestApp {
    fn drop(&mut self) {
        let state = self.state();
        state.active_tools().map(|hub| hub.shutdown()).ok();
        let _ = state.sign_out();
    }
}

pub fn caller() -> crate::caller::Caller {
    crate::caller::Caller::current()
}

#[cfg(unix)]
pub struct FakeCli {
    pub exe: PathBuf,
    dir: PathBuf,
    name: String,
}

#[cfg(unix)]
impl FakeCli {
    pub fn new(dir: &Path, name: &str, version: &str, stdout: &str, stderr: &str, exit: i32, hang: bool) -> FakeCli {
        use std::os::unix::fs::PermissionsExt;
        std::fs::create_dir_all(dir).unwrap();
        std::fs::write(dir.join(format!("{name}.out")), stdout).unwrap();
        std::fs::write(dir.join(format!("{name}.err")), stderr).unwrap();
        let here = dir.to_string_lossy().replace('\'', "'\\''");
        let tail = if hang { "exec sleep 30".to_string() } else { format!("exit {exit}") };
        let script = format!(
            "#!/bin/sh\nhere='{here}'\nif [ \"$1\" = \"--version\" ]; then echo '{version}'; exit 0; fi\nfor a in \"$@\"; do printf '%s\\n' \"$a\"; done > \"$here/{name}.args\"\nenv > \"$here/{name}.env\"\ncat > \"$here/{name}.stdin\"\ncat \"$here/{name}.out\"\ncat \"$here/{name}.err\" >&2\n{tail}\n"
        );
        let exe = dir.join(name);
        std::fs::write(&exe, script).unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        FakeCli { exe, dir: dir.to_path_buf(), name: name.to_string() }
    }

    pub fn args(&self) -> Vec<String> {
        std::fs::read_to_string(self.dir.join(format!("{}.args", self.name))).unwrap_or_default().lines().map(str::to_string).collect()
    }

    pub fn env(&self) -> String {
        std::fs::read_to_string(self.dir.join(format!("{}.env", self.name))).unwrap_or_default()
    }

    pub fn stdin(&self) -> String {
        std::fs::read_to_string(self.dir.join(format!("{}.stdin", self.name))).unwrap_or_default()
    }
}

pub fn lines(events: &[serde_json::Value]) -> String {
    events.iter().map(|e| format!("{e}\n")).collect()
}

pub fn search_base() -> String {
    std::env::var("BLACKSHARD_TEST_OPENSEARCH").unwrap_or_else(|_| "http://127.0.0.1:59220".into())
}

pub fn search_client() -> crate::search::indexer::Client {
    crate::search::indexer::Client::new(search_base(), None).expect("a search client")
}

pub struct Indices(Vec<String>);

impl Indices {
    pub fn of_profile(profile: &str) -> Indices {
        Indices(vec![format!("bs-*{profile}*")])
    }
}

impl Drop for Indices {
    fn drop(&mut self) {
        let patterns = std::mem::take(&mut self.0);
        let _ = std::thread::spawn(move || {
            let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() else { return };
            rt.block_on(async {
                let client = search_client();
                for pattern in patterns {
                    for (name, _) in client.indices(&pattern).await.unwrap_or_default() {
                        let _ = client.delete_index(&name).await;
                    }
                }
            });
        })
        .join();
    }
}

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;

        #[test]
        fn a_temp_dir_is_unique_and_gone_after_drop_even_with_contents() {
            let (a, b) = (TempDir::new("t"), TempDir::new("t"));
            assert_ne!(a.path(), b.path());
            std::fs::create_dir_all(a.join("x/y")).unwrap();
            std::fs::write(a.join("x/y/z.txt"), "z").unwrap();
            let kept = a.path().to_path_buf();
            drop(a);
            assert!(!kept.exists());
            assert!(b.is_dir());
        }

        #[test]
        fn a_temp_dir_is_removed_when_the_test_panics() {
            let kept = std::sync::Mutex::new(PathBuf::new());
            let result = std::panic::catch_unwind(|| {
                let dir = TempDir::new("panic");
                *kept.lock().unwrap() = dir.path().to_path_buf();
                panic!("boom");
            });
            assert!(result.is_err());
            assert!(!kept.lock().unwrap().exists());
        }

        #[test]
        fn a_claimed_path_is_removed_on_drop_but_not_created() {
            let base = TempDir::new("claim");
            let claimed = base.join("later");
            let guard = TempDir::claim(claimed.clone());
            assert!(!claimed.exists());
            std::fs::create_dir_all(claimed.join("inner")).unwrap();
            drop(guard);
            assert!(!claimed.exists() && base.is_dir());
        }

        #[test]
        fn a_test_app_signs_in_one_profile_and_cleans_up() {
            let root;
            {
                let app = TestApp::new("app");
                root = app.root().to_path_buf();
                assert_eq!(app.data().profile_id, app.profile);
                assert!(app.state().active_tools().is_ok());
            }
            assert!(!root.exists());
        }

        #[test]
        fn temp_data_removes_the_profile_tree_with_it() {
            let data = temp_data("data");
            let root = data.root().to_path_buf();
            assert!(data.profile_dir.starts_with(&root) && data.profile_dir.is_dir());
            let held = data.arc();
            drop(data);
            assert!(!root.exists());
            drop(held);
        }
    }
}
