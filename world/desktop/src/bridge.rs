use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use engram_world_server::app::App;
use engram_world_server::rules::KEYCHAIN_SERVICE;
use engram_world_server::vault::digest;
use serde::Serialize;
use tauri::ipc::{CapabilityBuilder, Invoke};
use tauri::{AppHandle, Manager, Runtime, State, Url};
#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

use crate::notices::{self, Permission, Watch};
use crate::plain::{clip, plain};
use crate::rules::{KEY_MAX_CHARS, NOTICE_INPUT_CHARS, NOTICE_TITLE_CHARS};
use crate::words::Lang;

pub const COMMANDS: &[&str] = &[
    "screen_key_read",
    "screen_key_store",
    "screen_key_clear",
    "screen_notify",
    "screen_notify_permission",
    "screen_admin",
    "screen_world",
    "screen_key_status",
    "screen_open_link",
    "screen_language",
    "screen_autostart",
    "screen_blackshard_front",
    "screen_audio",
];
pub const CAPABILITY: &str = "screen";
pub use engram_world_server::rules::{ADMIN_FILE, ADMIN_HEADER};
const ACCOUNT: &str = "screen-key";

pub trait KeyStore: Send + Sync {
    fn read(&self, account: &str) -> Result<Option<String>, String>;
    fn store(&self, account: &str, key: &str) -> Result<(), String>;
    fn clear(&self, account: &str) -> Result<(), String>;
}

pub struct Keychain;

impl KeyStore for Keychain {
    fn read(&self, account: &str) -> Result<Option<String>, String> {
        engram_world_server::vault::count_keychain_call();
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, account).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(key) => Ok(Some(key)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    fn store(&self, account: &str, key: &str) -> Result<(), String> {
        engram_world_server::vault::count_keychain_call();
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, account).map_err(|e| e.to_string())?;
        entry.set_password(key).map_err(|e| e.to_string())
    }

    fn clear(&self, account: &str) -> Result<(), String> {
        engram_world_server::vault::count_keychain_call();
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, account).map_err(|e| e.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[derive(Default)]
pub struct Memory(Mutex<HashMap<String, String>>);

impl Memory {
    pub fn accounts(&self) -> Vec<String> {
        let mut all: Vec<String> = self.lock().keys().cloned().collect();
        all.sort();
        all
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, String>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl KeyStore for Memory {
    fn read(&self, account: &str) -> Result<Option<String>, String> {
        Ok(self.lock().get(account).cloned())
    }

    fn store(&self, account: &str, key: &str) -> Result<(), String> {
        self.lock().insert(account.to_string(), key.to_string());
        Ok(())
    }

    fn clear(&self, account: &str) -> Result<(), String> {
        self.lock().remove(account);
        Ok(())
    }
}

impl<T: KeyStore> KeyStore for std::sync::Arc<T> {
    fn read(&self, account: &str) -> Result<Option<String>, String> {
        T::read(self, account)
    }

    fn store(&self, account: &str, key: &str) -> Result<(), String> {
        T::store(self, account, key)
    }

    fn clear(&self, account: &str) -> Result<(), String> {
        T::clear(self, account)
    }
}

pub type Click = Box<dyn FnOnce() + Send + 'static>;

pub trait Notifier: Send + Sync {
    fn show(&self, title: &str, body: &str, click: Option<Click>) -> Result<(), String>;
    fn permission(&self) -> Permission;
    fn request(&self) -> Permission;
}

pub struct System<R: Runtime>(pub AppHandle<R>);

pub const MAX_WAITING: usize = 8;
#[cfg(any(target_os = "macos", target_os = "linux"))]
static WAITING: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

pub fn waits_for_click(waiting: usize) -> bool {
    waiting < MAX_WAITING
}

#[cfg(windows)]
fn app_id_of<R: Runtime>(app: &AppHandle<R>) -> String {
    let dir = tauri::utils::platform::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|d| d.display().to_string()))
        .unwrap_or_default();
    windows_app_id(&dir, &app.config().identifier, tauri_winrt_notification::Toast::POWERSHELL_APP_ID)
}

pub fn windows_app_id(exe_dir: &str, identifier: &str, powershell: &str) -> String {
    let dir = exe_dir.replace('\\', "/");
    if dir.ends_with("/target/debug") || dir.ends_with("/target/release") {
        powershell.to_string()
    } else {
        identifier.to_string()
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn named<R: Runtime>(app: &AppHandle<R>) {
    static NAMED: std::sync::Once = std::sync::Once::new();
    #[cfg(target_os = "macos")]
    NAMED.call_once(|| {
        if !tauri::is_dev() {
            let _ = notify_rust::set_application(&app.config().identifier);
        }
    });
    #[cfg(target_os = "linux")]
    NAMED.call_once(|| {
        let _ = app;
    });
}

impl<R: Runtime> Notifier for System<R> {
    fn show(&self, title: &str, body: &str, click: Option<Click>) -> Result<(), String> {
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        {
            named(&self.0);
            let mut notice = notify_rust::Notification::new();
            notice.summary(title).body(body);
            #[cfg(target_os = "linux")]
            notice.appname(crate::shell::TITLE).action("default", crate::shell::TITLE);
            let Some(click) = click.filter(|_| waits_for_click(WAITING.fetch_add(1, Ordering::SeqCst))) else {
                WAITING.fetch_sub(1, Ordering::SeqCst);
                return notice.show().map(|_| ()).map_err(|e| e.to_string());
            };
            std::thread::spawn(move || {
                if let Ok(handle) = notice.show() {
                    handle.wait_for_action(|action| {
                        if action == "default" {
                            click();
                        }
                    });
                }
                WAITING.fetch_sub(1, Ordering::SeqCst);
            });
            Ok(())
        }
        #[cfg(windows)]
        {
            use tauri_winrt_notification::Toast;
            let id = app_id_of(&self.0);
            let click = Mutex::new(click);
            Toast::new(&id)
                .title(title)
                .text1(body)
                .on_activated(move |_| {
                    if let Some(click) = click.lock().unwrap_or_else(|e| e.into_inner()).take() {
                        click();
                    }
                    Ok(())
                })
                .show()
                .map_err(|e| e.to_string())
        }
        #[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
        {
            let _ = click;
            self.0.notification().builder().title(title).body(body).show().map_err(|e| e.to_string())
        }
    }

    fn permission(&self) -> Permission {
        #[cfg(windows)]
        return notices::windows_permission(notices::win::toasts(), notices::win::app(&app_id_of(&self.0)));
        #[cfg(not(windows))]
        notices::permission()
    }

    fn request(&self) -> Permission {
        #[cfg(windows)]
        return self.permission();
        #[cfg(not(windows))]
        notices::request()
    }
}

pub struct Cached<S: KeyStore> {
    inner: S,
    seen: Mutex<HashMap<String, Option<String>>>,
}

impl<S: KeyStore> Cached<S> {
    pub fn new(inner: S) -> Cached<S> {
        Cached {
            inner,
            seen: Mutex::new(HashMap::new()),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Option<String>>> {
        self.seen.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl<S: KeyStore> KeyStore for Cached<S> {
    fn read(&self, account: &str) -> Result<Option<String>, String> {
        if let Some(known) = self.lock().get(account) {
            return Ok(known.clone());
        }
        let found = self.inner.read(account)?;
        self.lock().insert(account.to_string(), found.clone());
        Ok(found)
    }

    fn store(&self, account: &str, key: &str) -> Result<(), String> {
        if self.lock().get(account).is_some_and(|k| k.as_deref() == Some(key)) {
            return Ok(());
        }
        self.inner.store(account, key)?;
        self.lock().insert(account.to_string(), Some(key.to_string()));
        Ok(())
    }

    fn clear(&self, account: &str) -> Result<(), String> {
        if self.lock().get(account).is_some_and(Option::is_none) {
            return Ok(());
        }
        self.inner.clear(account)?;
        self.lock().insert(account.to_string(), None);
        Ok(())
    }
}

pub const SCREEN_KEYS_FILE: &str = "screen-keys.json";

pub struct SealedFile {
    app: Arc<App>,
    path: PathBuf,
    lock: Mutex<()>,
}

impl SealedFile {
    pub fn new(app: Arc<App>, data: &Path) -> SealedFile {
        SealedFile {
            app,
            path: data.join(SCREEN_KEYS_FILE),
            lock: Mutex::new(()),
        }
    }

    fn load(&self) -> HashMap<String, String> {
        std::fs::read_to_string(&self.path)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    fn save(&self, all: &HashMap<String, String>) -> Result<(), String> {
        let text = serde_json::to_string(all).map_err(|e| e.to_string())?;
        let next = self.path.with_extension("json.next");
        let _ = std::fs::remove_file(&next);
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        use std::io::Write;
        let mut file = options.open(&next).map_err(|e| e.to_string())?;
        file.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        std::fs::rename(&next, &self.path).map_err(|e| e.to_string())
    }
}

impl KeyStore for SealedFile {
    fn read(&self, account: &str) -> Result<Option<String>, String> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        Ok(self
            .load()
            .get(account)
            .and_then(|hex| hex::decode(hex).ok())
            .and_then(|sealed| self.app.sealer.open(&sealed)))
    }

    fn store(&self, account: &str, key: &str) -> Result<(), String> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut all = self.load();
        all.insert(account.to_string(), hex::encode(self.app.sealer.seal(key)));
        self.save(&all)
    }

    fn clear(&self, account: &str) -> Result<(), String> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut all = self.load();
        if all.remove(account).is_none() {
            return Ok(());
        }
        self.save(&all)
    }
}

pub fn system_keys(app: Option<Arc<App>>, data: &Path) -> (Box<dyn KeyStore>, bool) {
    let keychain = engram_world_server::vault::uses_keychain() && keyring::Entry::new(KEYCHAIN_SERVICE, "screen-key probe").is_ok();
    if keychain {
        return (Box::new(Cached::new(Keychain)), true);
    }
    match app {
        Some(app) => (Box::new(SealedFile::new(app, data)), true),
        None => (Box::new(Memory::default()), false),
    }
}

pub struct Bridge {
    keys: Box<dyn KeyStore>,
    bell: Box<dyn Notifier>,
    data: PathBuf,
    scope: String,
    asked: AtomicBool,
    kept: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Admin {
    pub header: String,
    pub token: String,
}

impl Bridge {
    pub fn new(keys: Box<dyn KeyStore>, bell: Box<dyn Notifier>, data: &Path) -> Bridge {
        Bridge {
            keys,
            bell,
            data: data.to_path_buf(),
            scope: scope_of(data),
            asked: AtomicBool::new(false),
            kept: true,
        }
    }

    pub fn session_only(mut self) -> Bridge {
        self.kept = false;
        self
    }

    pub fn kept(&self) -> bool {
        self.kept
    }

    pub fn account(&self, connection: i64) -> String {
        format!("{ACCOUNT} {} {connection}", self.scope)
    }

    pub fn admin(&self) -> Option<Admin> {
        let token = std::fs::read_to_string(self.data.join(ADMIN_FILE)).ok()?;
        let token = token.trim();
        if token.is_empty() {
            return None;
        }
        Some(Admin {
            header: ADMIN_HEADER.to_string(),
            token: token.to_string(),
        })
    }

    pub fn tell(&self, title: &str, body: &str, click: Option<Click>) {
        if self.bell.permission().may_send() {
            let _ = self.bell.show(&clip(title, NOTICE_TITLE_CHARS), &plain(&clip(body, NOTICE_INPUT_CHARS)), click);
        }
    }

    pub fn data(&self) -> &Path {
        &self.data
    }

    pub fn permit(&self) -> Permission {
        if !self.asked.swap(true, Ordering::SeqCst) {
            return self.bell.request();
        }
        self.bell.permission()
    }
}

pub fn scope_of(data: &Path) -> String {
    let canonical = std::fs::canonicalize(data).unwrap_or_else(|_| data.to_path_buf());
    digest(&canonical.to_string_lossy())[..16].to_string()
}

pub fn connection_of(connection: i64) -> Result<i64, String> {
    if connection > 0 {
        Ok(connection)
    } else {
        Err("unknown connection".into())
    }
}

pub fn key_of(key: &str) -> Result<&str, String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("empty key".into());
    }
    if key.chars().count() > KEY_MAX_CHARS || key.chars().any(char::is_control) {
        return Err("not a key".into());
    }
    Ok(key)
}

pub fn world_of(world: Option<i64>) -> Result<Option<i64>, String> {
    match world {
        Some(id) if id <= 0 => Err("unknown world".into()),
        other => Ok(other),
    }
}

#[tauri::command]
fn screen_key_read(bridge: State<'_, Bridge>, connection: i64) -> Result<Option<String>, String> {
    bridge.keys.read(&bridge.account(connection_of(connection)?))
}

#[tauri::command]
fn screen_key_store(bridge: State<'_, Bridge>, connection: i64, key: String) -> Result<(), String> {
    let account = bridge.account(connection_of(connection)?);
    bridge.keys.store(&account, key_of(&key)?)
}

#[tauri::command]
fn screen_key_clear(bridge: State<'_, Bridge>, connection: i64) -> Result<(), String> {
    bridge.keys.clear(&bridge.account(connection_of(connection)?))
}

#[tauri::command]
async fn screen_notify<R: Runtime>(app: AppHandle<R>, bridge: State<'_, Bridge>, title: String, body: String, conversation: Option<i64>) -> Result<(), String> {
    let conversation = conversation.filter(|id| *id > 0);
    let click: Click = Box::new(move || crate::shell::open_conversation(&app, conversation));
    bridge.tell(&title, &body, Some(click));
    Ok(())
}

#[tauri::command]
async fn screen_notify_permission<R: Runtime>(app: AppHandle<R>) -> Result<&'static str, String> {
    tauri::async_runtime::spawn_blocking(move || app.try_state::<Bridge>().map(|b| b.permit().name()).unwrap_or(Permission::Unknown.name()))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn screen_world<R: Runtime>(app: AppHandle<R>, world: Option<i64>) -> Result<(), String> {
    let world = world_of(world)?;
    if let Some(watch) = app.try_state::<Watch>() {
        watch.set_world(world);
    }
    Ok(())
}

#[tauri::command]
fn screen_key_status(bridge: State<'_, Bridge>) -> &'static str {
    if bridge.kept() {
        "keychain"
    } else {
        "session"
    }
}

#[tauri::command]
fn screen_admin(bridge: State<'_, Bridge>) -> Option<Admin> {
    bridge.admin()
}

pub fn openable(url: &str) -> Option<Url> {
    let parsed = Url::parse(url.trim()).ok()?;
    matches!(crate::links::route(&parsed, &[]), crate::links::Route::Browser).then_some(parsed)
}

#[tauri::command]
fn screen_language<R: Runtime>(app: AppHandle<R>, bridge: State<'_, Bridge>, lang: String) -> Result<(), String> {
    let lang = Lang::parse(&lang).ok_or_else(|| "unknown language".to_string())?;
    if Lang::chosen() != Some(lang) {
        Lang::choose(Some(lang));
        crate::shell::relabel(&app, lang);
    }
    if Lang::remembered(&bridge.data) != Some(lang) {
        lang.save(&bridge.data);
    }
    Ok(())
}

#[tauri::command]
fn screen_autostart<R: Runtime>(app: AppHandle<R>, bridge: State<'_, Bridge>, retry: Option<bool>) -> crate::launch::State {
    crate::launch::state(&app, &bridge.data, retry.unwrap_or(false))
}

#[tauri::command]
fn screen_audio<R: Runtime>(app: AppHandle<R>, audible: bool) {
    if let Some(watch) = app.try_state::<crate::stuck::AudioWatch>() {
        watch.hear(audible, std::time::Instant::now());
    }
}

#[tauri::command]
fn screen_blackshard_front<R: Runtime>(app: AppHandle<R>, connection: i64) -> bool {
    let base = app
        .try_state::<crate::server::Running>()
        .and_then(|r| r.app())
        .and_then(|a| a.link(connection))
        .map(|l| l.base_url);
    base.is_some_and(|base| crate::front::bring(&base))
}

#[tauri::command]
fn screen_open_link<R: Runtime>(app: AppHandle<R>, url: String) -> Result<(), String> {
    let target = openable(&url).ok_or_else(|| "refused".to_string())?;
    app.opener().open_url(target.as_str(), None::<&str>).map_err(|e| e.to_string())
}

pub fn handler<R: Runtime>() -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        screen_key_read,
        screen_key_store,
        screen_key_clear,
        screen_notify,
        screen_notify_permission,
        screen_admin,
        screen_world,
        screen_key_status,
        screen_open_link,
        screen_language,
        screen_autostart,
        screen_blackshard_front,
        screen_audio
    ]
}

pub fn remote_pattern(url: &Url) -> String {
    format!("{}/*", url.origin().ascii_serialization())
}

pub fn allow<R: Runtime, M: Manager<R>>(manager: &M, window: &str, remote: Option<&Url>) -> tauri::Result<()> {
    let mut capability = CapabilityBuilder::new(CAPABILITY).window(window).local(true);
    if let Some(url) = remote {
        capability = capability.remote(remote_pattern(url));
    }
    for command in COMMANDS {
        capability = capability.permission(format!("allow-{}", command.replace('_', "-")));
    }
    manager.add_capability(capability)
}
