use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use sha2::{Digest, Sha256};

pub use crate::testing::TempDir;

pub fn sha256(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

#[derive(Default)]
pub struct ManualClock {
    now: Mutex<Duration>,
    moved: Condvar,
    sleepers: Mutex<usize>,
    parked: Condvar,
}

impl ManualClock {
    pub fn advance(&self, by: Duration) {
        *self.now.lock().unwrap() += by;
        self.moved.notify_all();
    }

    pub fn wait_for_sleepers(&self, count: usize) {
        let guard = self.sleepers.lock().unwrap();
        let _unused = self.parked.wait_timeout_while(guard, Duration::from_secs(30), |n| *n < count).unwrap();
    }
}

impl crate::pyengine::Clock for ManualClock {
    fn sleep(&self, duration: Duration) {
        let mut now = self.now.lock().unwrap();
        let until = *now + duration;
        *self.sleepers.lock().unwrap() += 1;
        self.parked.notify_all();
        while *now < until {
            now = self.moved.wait(now).unwrap();
        }
        *self.sleepers.lock().unwrap() -= 1;
    }
}

#[derive(Clone)]
pub struct Served {
    pub body: Vec<u8>,
    pub ranges: bool,
    pub cut_after: Option<usize>,
    pub stall_after: Option<usize>,
}

impl Served {
    pub fn file(body: impl Into<Vec<u8>>) -> Self {
        Self { body: body.into(), ranges: true, cut_after: None, stall_after: None }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Hit {
    pub path: String,
    pub from: Option<u64>,
}

#[derive(Default)]
struct ServerState {
    files: HashMap<String, Served>,
    hits: Vec<Hit>,
    held: Vec<TcpStream>,
}

pub struct FileServer {
    port: u16,
    state: Arc<Mutex<ServerState>>,
    stop: Arc<AtomicBool>,
    stalled: Arc<(Mutex<usize>, Condvar)>,
}

impl FileServer {
    pub fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let state: Arc<Mutex<ServerState>> = Arc::default();
        let stop = Arc::new(AtomicBool::new(false));
        let stalled: Arc<(Mutex<usize>, Condvar)> = Arc::default();
        let (s, halt, st) = (Arc::clone(&state), Arc::clone(&stop), Arc::clone(&stalled));
        std::thread::spawn(move || {
            for socket in listener.incoming() {
                if halt.load(Ordering::SeqCst) {
                    return;
                }
                let Ok(socket) = socket else { continue };
                let (s, st) = (Arc::clone(&s), Arc::clone(&st));
                std::thread::spawn(move || serve(socket, &s, &st));
            }
        });
        Self { port, state, stop, stalled }
    }

    pub fn base(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    pub fn put(&self, path: &str, served: Served) {
        self.state.lock().unwrap().files.insert(path.trim_start_matches('/').to_string(), served);
    }

    pub fn hits(&self) -> Vec<Hit> {
        self.state.lock().unwrap().hits.clone()
    }

    pub fn wait_for_stalls(&self, count: usize) {
        let (lock, cv) = &*self.stalled;
        let guard = lock.lock().unwrap();
        let _unused = cv.wait_timeout_while(guard, Duration::from_secs(30), |n| *n < count).unwrap();
    }
}

impl Drop for FileServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        let _ = TcpStream::connect(("127.0.0.1", self.port));
        self.state.lock().unwrap().held.clear();
    }
}

fn serve(mut socket: TcpStream, state: &Mutex<ServerState>, stalled: &(Mutex<usize>, Condvar)) {
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        match socket.read(&mut byte) {
            Ok(1) => head.push(byte[0]),
            _ => return,
        }
    }
    let text = String::from_utf8_lossy(&head).to_string();
    let path = text.split_whitespace().nth(1).unwrap_or("/").trim_start_matches('/').to_string();
    let from = text
        .lines()
        .find_map(|l| l.to_ascii_lowercase().strip_prefix("range: bytes=").map(|r| r.trim_end_matches('-').trim().to_string()))
        .and_then(|r| r.parse::<u64>().ok());
    let served = {
        let mut st = state.lock().unwrap();
        st.hits.push(Hit { path: path.clone(), from });
        st.files.get(&path).cloned()
    };
    let Some(served) = served else {
        let _ = socket.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return;
    };
    let total = served.body.len();
    let start = from.filter(|_| served.ranges).map(|f| (f as usize).min(total)).unwrap_or(0);
    let body = &served.body[start..];
    let header = if start > 0 {
        format!("HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {start}-{}/{total}\r\nConnection: close\r\n\r\n", body.len(), total.saturating_sub(1))
    } else {
        format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len())
    };
    if socket.write_all(header.as_bytes()).is_err() {
        return;
    }
    if let Some(n) = served.stall_after {
        let _ = socket.write_all(&body[..n.min(body.len())]);
        let _ = socket.flush();
        state.lock().unwrap().held.push(socket);
        let (lock, cv) = stalled;
        *lock.lock().unwrap() += 1;
        cv.notify_all();
        return;
    }
    let end = served.cut_after.map(|n| n.min(body.len())).unwrap_or(body.len());
    let _ = socket.write_all(&body[..end]);
    let _ = socket.flush();
}

pub fn test_python() -> PathBuf {
    static FOUND: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();
    FOUND
        .get_or_init(|| {
            let launcher = std::env::var("BLACKSHARD_TEST_PYTHON").unwrap_or_else(|_| if cfg!(windows) { "python".into() } else { "python3".into() });
            let real = std::process::Command::new(&launcher).args(["-c", "import os, sys; print(os.path.realpath(sys.executable))"]).output().unwrap_or_else(|e| panic!("{launcher}: {e}"));
            PathBuf::from(String::from_utf8_lossy(&real.stdout).trim())
        })
        .clone()
}

pub fn link_python(target: &Path) {
    let env = target.parent().and_then(Path::parent).unwrap();
    let _ = std::fs::remove_file(target);
    if cfg!(windows) {
        let made = std::process::Command::new(test_python()).args(["-m", "venv", "--without-pip"]).arg(env).status().unwrap();
        assert!(made.success() && target.is_file(), "a test virtual environment is created at {}", env.display());
        return;
    }
    std::fs::create_dir_all(target.parent().unwrap()).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(test_python(), target).unwrap();
}

pub fn fake_program(path: &Path, script: &str) -> PathBuf {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, b"").unwrap();
    let source = path.with_extension("py");
    std::fs::write(&source, script).unwrap();
    crate::seams::test::run_instead(path, &test_python(), &[source.to_string_lossy().into_owned()]);
    path.to_path_buf()
}

pub const ECHO_WORKER: &str = r#"import json, os, sys, time
print(json.dumps({'event': 'ready'}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    op = r.get('op')
    if op == 'shutdown':
        break
    rid = r.get('id', '')
    if op == 'hang':
        time.sleep(120)
    if op == 'crash':
        os._exit(3)
    if op == 'fail':
        print(json.dumps({'event': 'error', 'id': rid, 'kind': r.get('kind', 'runtime'), 'message': r.get('message', '')}), flush=True)
        continue
    print('not json', flush=True)
    print(json.dumps({'event': 'progress', 'id': 'someone-else', 'stage': 'other', 'progress': 0.9}), flush=True)
    print(json.dumps({'event': 'progress', 'id': rid, 'stage': 'work', 'progress': 0.5, 'part': 1, 'parts': 2}), flush=True)
    out = r.get('output')
    if out and r.get('write', True):
        open(out, 'wb').write(r.get('payload', 'x').encode())
    reply = {'event': 'done', 'id': rid, 'pid': os.getpid()}
    reply.update(r.get('reply', {}))
    print(json.dumps(reply), flush=True)
"#;

pub fn write_worker(engine_dir: &Path, script: &str) {
    std::fs::create_dir_all(engine_dir.join("engine")).unwrap();
    std::fs::write(engine_dir.join("engine").join("worker.py"), script).unwrap();
}

pub fn fake_uv(dir: &Path, fail_pip: bool) -> PathBuf {
    let log = dir.join("uv.log");
    let script = format!(
        r#"import os, subprocess, sys
args = sys.argv[1:]
with open({log:?}, "a") as out:
    out.write(" ".join(args) + "\n")
if args and args[0] == "venv":
    env = args[-1]
    if os.name == "nt":
        subprocess.check_call([sys.executable, "-m", "venv", "--without-pip", env])
    else:
        os.makedirs(os.path.join(env, "bin"), exist_ok=True)
        target = os.path.join(env, "bin", "python")
        if os.path.lexists(target):
            os.remove(target)
        os.symlink(os.path.realpath(sys.executable), target)
    sys.exit(0)
if args and args[0] == "pip" and {fail}:
    sys.stderr.write("resolver: no matching distribution\n")
    sys.exit(1)
sys.exit(0)
"#,
        log = log.to_string_lossy(),
        fail = if fail_pip { "True" } else { "False" },
    );
    fake_program(&dir.join(if cfg!(windows) { "uv.exe" } else { "uv" }), &script)
}

pub fn uv_calls(dir: &Path) -> Vec<String> {
    std::fs::read_to_string(dir.join("uv.log")).unwrap_or_default().lines().map(str::to_string).collect()
}

pub struct Desk {
    pub app: tauri::App<tauri::test::MockRuntime>,
    pub webview: tauri::WebviewWindow<tauri::test::MockRuntime>,
    _dir: TempDir,
    pub profile: String,
}

impl Desk {
    pub fn open(tag: &str) -> Self {
        std::env::set_var(crate::collective::client::ENV, "http://127.0.0.1:9");
        let dir = TempDir::new(tag);
        let state = crate::state::AppState::open(dir.join("data")).unwrap();
        let profile = state.create_profile("Deniz", "1990-01-01", crate::profiles::Gender::Female, "gizli-sifre-1", crate::i18n::Lang::En, 1).unwrap();
        state.sign_in(&profile.id, "gizli-sifre-1", 2).unwrap();
        use crate::commands::{body, dna, face, media, perception, profile_photo, speech, voice};
        let app = tauri::test::mock_builder()
            .invoke_handler(tauri::generate_handler![
                speech::model_status,
                speech::download_model,
                speech::download_stop,
                speech::transcribe_clip,
                body::body_status,
                body::body_install,
                body::body_photos,
                body::save_body_photo,
                body::delete_body_photo,
                body::get_body_clone,
                body::create_body_clone,
                body::delete_body_clone,
                body::cancel_body,
                dna::dna_status,
                dna::dna_install,
                dna::dna_remove,
                dna::dna_files,
                dna::dna_add,
                dna::dna_upload_begin,
                dna::dna_upload_chunk,
                dna::dna_upload_finish,
                dna::dna_upload_abort,
                dna::dna_delete,
                dna::dna_reanalyze,
                dna::dna_section,
                perception::perception_status,
                perception::perception_install,
                perception::perception_set,
                perception::perception_remove,
                perception::perception_retry,
                media::media_pick_paths,
                media::media_list,
                media::media_add_standalone,
                media::media_update_caption,
                media::media_update_date,
                media::media_delete,
                voice::voice_model_status,
                voice::install_voice_model,
                voice::get_voice_clone,
                voice::save_voice_clone_recording,
                voice::create_voice_clone_from_entry,
                voice::delete_voice_clone,
                voice::list_voice_samples,
                voice::synthesize_voice,
                voice::cancel_voice,
                voice::delete_voice_sample,
                voice::voice_audio_peaks,
                face::face_status,
                face::face_install,
                face::get_face_clone,
                face::create_face_clone,
                face::delete_face_clone,
                face::cancel_face,
                face::talk_status,
                face::talk_sample,
                face::talk_sample_cached,
                profile_photo::get_profile_photo,
                profile_photo::profile_photo_card,
                profile_photo::save_profile_photo,
                profile_photo::set_profile_photo_crop,
                profile_photo::delete_profile_photo,
            ])
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        tauri::Manager::manage(&app, state);
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", tauri::WebviewUrl::default()).build().unwrap();
        Self { app, webview, _dir: dir, profile: profile.id }
    }

    pub fn handle(&self) -> tauri::AppHandle<tauri::test::MockRuntime> {
        self.app.handle().clone()
    }

    pub fn state(&self) -> tauri::State<'_, crate::state::AppState> {
        tauri::Manager::state::<crate::state::AppState>(&self.app)
    }

    pub fn data(&self) -> Arc<crate::user_data::UserData> {
        self.state().active_data().unwrap()
    }

    pub fn models(&self) -> PathBuf {
        self.state().models_dir.clone()
    }

    pub fn call<T: serde::de::DeserializeOwned>(&self, cmd: &str, args: serde_json::Value) -> Result<T, String> {
        self.send(cmd, tauri::ipc::InvokeBody::Json(args), &[])
    }

    pub fn upload<T: serde::de::DeserializeOwned>(&self, cmd: &str, body: Vec<u8>, headers: &[(&str, &str)]) -> Result<T, String> {
        self.send(cmd, tauri::ipc::InvokeBody::Raw(body), headers)
    }

    fn send<T: serde::de::DeserializeOwned>(&self, cmd: &str, body: tauri::ipc::InvokeBody, headers: &[(&str, &str)]) -> Result<T, String> {
        let mut map = tauri::http::HeaderMap::new();
        for (name, value) in headers {
            map.insert(tauri::http::HeaderName::from_bytes(name.as_bytes()).unwrap(), tauri::http::HeaderValue::from_str(value).unwrap());
        }
        let request = tauri::webview::InvokeRequest {
            cmd: cmd.into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body,
            headers: map,
            invoke_key: tauri::test::INVOKE_KEY.into(),
        };
        match tauri::test::get_ipc_response(&self.webview, request) {
            Ok(body) => Ok(body.deserialize::<T>().unwrap()),
            Err(error) => Err(error.get("message").and_then(serde_json::Value::as_str).map(str::to_string).unwrap_or_else(|| error.to_string())),
        }
    }
}

pub fn block_on<F: std::future::Future>(work: F) -> F::Output {
    tauri::async_runtime::block_on(work)
}

pub fn place(path: &Path, bytes: u64) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::File::create(path).unwrap().set_len(bytes).unwrap();
}

pub fn wav_bytes(samples: &[f32]) -> Vec<u8> {
    samples.iter().flat_map(|s| s.to_le_bytes()).collect()
}

pub fn tone(ms: usize, amplitude: f32) -> Vec<f32> {
    let rate = crate::audio::SAMPLE_RATE as usize;
    (0..rate * ms / 1000).map(|i| amplitude * ((i as f32) * 2.0 * std::f32::consts::PI * 220.0 / rate as f32).sin()).collect()
}

pub const VOICE_WORKER: &str = r#"import json, math, struct, sys, wave
print(json.dumps({'event': 'ready'}), flush=True)
attempts = {}
for line in sys.stdin:
    r = json.loads(line)
    if r.get('op') == 'shutdown':
        break
    rid = r.get('id', '')
    if r.get('op') != 'synthesize':
        print(json.dumps({'event': 'done', 'id': rid}), flush=True)
        continue
    text = r['text']
    attempts[text] = attempts.get(text, 0) + 1
    with open(r['output'] + '.log', 'a') as log:
        log.write(text + '\n')
    if 'unreadable' in text:
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'reference'}), flush=True)
        continue
    if 'broken' in text:
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'runtime', 'message': 'device lost\ntrace'}), flush=True)
        continue
    if 'silent' in text:
        print(json.dumps({'event': 'done', 'id': rid, 'stop_reason': 'eos'}), flush=True)
        continue
    factor = 4.0 if ('stretch' in text or ('once' in text and attempts[text] == 1)) else 1.0
    stop = 'max_length' if 'mumble' in text else 'eos'
    seconds = max(len(text) / 14.0, 0.8) * factor
    frames = int(16000 * seconds)
    pad = int(16000 * 0.3)
    with wave.open(r['output'], 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b'\x00\x00' * pad + b''.join(struct.pack('<h', int(9000 * math.sin(i * 0.07))) for i in range(frames)) + b'\x00\x00' * pad)
    print(json.dumps({'event': 'done', 'id': rid, 'stop_reason': stop}), flush=True)
"#;

pub fn engine_files(resources: &Path, name: &str, worker: &str, extra: &[&str]) -> PathBuf {
    let dir = resources.join(name);
    write_worker(&dir, worker);
    std::fs::write(dir.join("requirements.txt"), "numpy==2.0.0\n").unwrap();
    for file in extra {
        let path = dir.join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"").unwrap();
    }
    dir
}

pub fn ready_runtime(layout: &crate::pyengine::Layout, marker: &str, requirements: &Path) {
    link_python(&layout.python());
    std::fs::create_dir_all(&layout.base).unwrap();
    std::fs::write(layout.base.join(marker), sha256(&std::fs::read(requirements).unwrap_or_default())).unwrap();
}

pub struct TestAsset {
    pub path: PathBuf,
    pub bytes: u64,
    pub url: String,
    pub seal: Option<(PathBuf, String, String)>,
}

impl TestAsset {
    pub fn place_verified(&self) {
        place(&self.path, self.bytes);
        if let Some((dir, name, sha256)) = &self.seal {
            crate::verify::record(dir, name, &self.path, sha256).unwrap();
        }
    }
}

pub fn mirror_path(url: &str) -> String {
    url.trim_start_matches("https://").to_string()
}

pub fn seams_for(resources: &Path, tools: Option<&Path>, server: Option<&FileServer>) -> crate::seams::test::Installed {
    crate::seams::test::install(crate::seams::test::Seams {
        resources: Some(resources.to_path_buf()),
        exe_dir: tools.map(Path::to_path_buf),
        mirror: server.map(FileServer::base),
        free_space: Some(Some(u64::MAX / 4)),
        java: None,
        programs: Default::default(),
    })
}

pub fn place_assets(assets: &[TestAsset]) {
    for asset in assets {
        asset.place_verified();
    }
}

pub fn install_rejects_tampering_then_succeeds(desk: &Desk, server: &FileServer, command: &str, assets: &[TestAsset], unverified: &str) -> serde_json::Value {
    let smallest = assets.iter().enumerate().min_by_key(|(_, a)| a.bytes).map(|(i, _)| i).unwrap();
    for (i, asset) in assets.iter().enumerate() {
        if i != smallest {
            asset.place_verified();
        }
    }
    let target = &assets[smallest];
    server.put(&target.url, Served::file(vec![b'x'; target.bytes as usize]));
    let failed = desk.call::<serde_json::Value>(command, serde_json::json!({}));
    assert_eq!(failed.unwrap_err(), unverified, "{command}: a tampered file is refused");
    assert!(!target.path.exists(), "{command}: a tampered file never lands");
    place(&target.path, target.bytes);
    assert_eq!(desk.call::<serde_json::Value>(command, serde_json::json!({})).unwrap_err(), unverified, "{command}: a placed file that was never verified is hashed and refused");
    assert!(!target.path.exists(), "{command}: the unverified file is removed so it downloads again");
    target.place_verified();
    desk.call::<serde_json::Value>(command, serde_json::json!({})).unwrap()
}

pub fn png(width: u32, height: u32) -> Vec<u8> {
    let image = image::RgbImage::from_fn(width, height, |x, y| image::Rgb([(x % 255) as u8, (y % 255) as u8, 90]));
    let mut out = std::io::Cursor::new(Vec::new());
    image.write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}

pub fn jpeg(width: u32, height: u32) -> Vec<u8> {
    let image = image::RgbImage::from_fn(width, height, |x, y| image::Rgb([(y % 255) as u8, (x % 255) as u8, 40]));
    let mut out = std::io::Cursor::new(Vec::new());
    image.write_to(&mut out, image::ImageFormat::Jpeg).unwrap();
    out.into_inner()
}

pub fn direct_install_rejects_tampering<F, Fut>(server: &FileServer, assets: &[TestAsset], unverified: &str, install: F)
where
    F: Fn() -> Fut,
    Fut: std::future::Future<Output = crate::error::AppResult<()>>,
{
    let smallest = assets.iter().enumerate().min_by_key(|(_, a)| a.bytes).map(|(i, _)| i).unwrap();
    for (i, asset) in assets.iter().enumerate() {
        if i != smallest {
            asset.place_verified();
        }
    }
    let target = &assets[smallest];
    server.put(&target.url, Served::file(vec![b'x'; target.bytes as usize]));
    let failed = block_on(install());
    assert!(matches!(&failed, Err(crate::error::AppError::Model(m)) if m == unverified), "{failed:?}");
    assert!(!target.path.exists());
    place(&target.path, target.bytes);
    let unsealed = block_on(install());
    assert!(matches!(&unsealed, Err(crate::error::AppError::Model(m)) if m == unverified), "a placed file that was never verified is refused: {unsealed:?}");
    target.place_verified();
    block_on(install()).unwrap();
}
