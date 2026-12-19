use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::state::AppState;
use crate::user_data::UserData;

pub struct TempDir(PathBuf);

impl TempDir {
    pub fn new(tag: &str) -> Self {
        let path = std::env::temp_dir().join(format!("bs-{tag}-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&path).expect("a test folder can be created");
        Self(path)
    }

    pub fn path(&self) -> &Path {
        &self.0
    }

    pub fn join(&self, part: impl AsRef<Path>) -> PathBuf {
        self.0.join(part)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

pub const PASSWORD: &str = "gizli-sifre-1";

pub struct Signed {
    pub state: AppState,
    pub id: String,
    pub dir: TempDir,
}

impl Signed {
    pub fn new(tag: &str) -> Self {
        let dir = TempDir::new(tag);
        let state = AppState::open(dir.path().to_path_buf()).expect("the app state opens");
        let profile = state.create_profile("Elif", "1980-01-01", crate::profiles::Gender::Female, PASSWORD, crate::i18n::Lang::Tr, 1).expect("a profile is created");
        state.sign_in(&profile.id, PASSWORD, 2).expect("the profile signs in");
        Self { state, id: profile.id, dir }
    }

    pub fn data(&self) -> Arc<UserData> {
        self.state.active_data().expect("a profile is on screen")
    }

    pub fn another(&self, name: &str, password: &str) -> String {
        self.state.create_profile(name, "1985-05-05", crate::profiles::Gender::Male, password, crate::i18n::Lang::Tr, 3).expect("a second profile is created").id
    }

    pub fn block_on<F: std::future::Future>(&self, work: F) -> F::Output {
        tauri::async_runtime::block_on(work)
    }
}

impl Drop for Signed {
    fn drop(&mut self) {
        self.state.lock_all();
    }
}

pub type Mock = tauri::test::MockRuntime;

pub struct Ipc {
    pub webview: tauri::WebviewWindow<Mock>,
    pub app: tauri::App<Mock>,
}

impl Ipc {
    pub fn new(state: &AppState, handler: impl Fn(tauri::ipc::Invoke<Mock>) -> bool + Send + Sync + 'static) -> Self {
        use tauri::Manager;
        let app = tauri::test::mock_builder().invoke_handler(handler).build(tauri::test::mock_context(tauri::test::noop_assets())).expect("the mock app builds");
        app.manage(state.clone());
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build().expect("the mock window opens");
        Self { webview, app }
    }

    fn send(&self, cmd: &str, body: tauri::ipc::InvokeBody, headers: &[(&str, &str)]) -> Result<serde_json::Value, String> {
        let mut map = http::HeaderMap::new();
        for (name, value) in headers {
            map.insert(http::HeaderName::from_bytes(name.as_bytes()).unwrap(), http::HeaderValue::from_str(value).unwrap());
        }
        let request = tauri::webview::InvokeRequest {
            cmd: cmd.into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" }.parse().unwrap(),
            body,
            headers: map,
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        };
        match tauri::test::get_ipc_response(&self.webview, request) {
            Ok(body) => Ok(body.deserialize::<serde_json::Value>().unwrap_or(serde_json::Value::Null)),
            Err(error) => Err(error.get("message").and_then(serde_json::Value::as_str).map(str::to_string).unwrap_or_else(|| error.to_string())),
        }
    }

    pub fn call(&self, cmd: &str, args: serde_json::Value) -> Result<serde_json::Value, String> {
        self.send(cmd, tauri::ipc::InvokeBody::Json(args), &[])
    }

    pub fn call_as(&self, caller: &str, cmd: &str, args: serde_json::Value) -> Result<serde_json::Value, String> {
        self.send(cmd, tauri::ipc::InvokeBody::Json(args), &[(crate::caller::HEADER, caller)])
    }

    pub fn raw(&self, cmd: &str, bytes: Vec<u8>, headers: &[(&str, &str)]) -> Result<serde_json::Value, String> {
        self.send(cmd, tauri::ipc::InvokeBody::Raw(bytes), headers)
    }
}

pub fn pcm(seconds: f32, amplitude: f32) -> Vec<u8> {
    let samples = (seconds * crate::audio::SAMPLE_RATE as f32) as usize;
    (0..samples).flat_map(|i| (amplitude * (i as f32 * 0.05).sin()).to_le_bytes()).collect()
}

pub fn png(width: u32, height: u32) -> Vec<u8> {
    let image = image::RgbaImage::from_fn(width, height, |x, y| image::Rgba([(x % 256) as u8, (y % 256) as u8, 128, if x < 2 { 0 } else { 255 }]));
    let mut out = std::io::Cursor::new(Vec::new());
    image.write_to(&mut out, image::ImageFormat::Png).expect("a test image encodes");
    out.into_inner()
}
