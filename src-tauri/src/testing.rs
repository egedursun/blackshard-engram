use std::ops::Deref;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use crate::user_data::UserData;

pub const PROFILE: &str = "0123456789abcdef0123456789abcdef";

static NEXT: AtomicU64 = AtomicU64::new(0);

pub fn within_one_day<T>(mut work: impl FnMut() -> T) -> T {
    loop {
        let day = (chrono::Local::now().date_naive(), chrono::Utc::now().date_naive());
        let done = work();
        if (chrono::Local::now().date_naive(), chrono::Utc::now().date_naive()) == day {
            return done;
        }
    }
}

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

pub fn remove_tree(path: &Path) {
    let result = std::fs::remove_dir_all(path);
    #[cfg(windows)]
    let result = {
        let mut result = result;
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while result.is_err() && path.exists() && std::time::Instant::now() < deadline {
            std::thread::sleep(std::time::Duration::from_millis(50));
            result = std::fs::remove_dir_all(path);
        }
        result
    };
    if let Err(error) = result {
        if path.exists() && !std::thread::panicking() {
            panic!("the test folder {} could not be removed ({error}): a file in it is still open or a process still runs from it", path.display());
        }
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        remove_tree(&self.path);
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

pub fn chat_turn(conn: &rusqlite::Connection, session: &str, text: &str, reply: &str, at: i64) -> i64 {
    use crate::chat::store;
    store::insert_message(conn, store::NewMessage { session_id: session, role: "user", content: &serde_json::json!({ "text": text }), status: "done", parent_session: None, model: None, provider: None, now: at }).unwrap();
    let assistant = store::insert_message(conn, store::NewMessage { session_id: session, role: "assistant", content: &serde_json::json!({ "blocks": [] }), status: "streaming", parent_session: None, model: None, provider: None, now: at }).unwrap();
    let content = serde_json::json!({ "blocks": [{ "type": "text", "text": reply }] });
    store::finish_message(conn, &assistant.id, store::Finish { content: &content, status: "done", error: None, engine_session: None, usage: None, now: at }).unwrap();
    assistant.seq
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
        let state = tauri::Manager::state::<crate::state::AppState>(&app);
        state.tools.attach_test(app.handle().clone());
        if let Ok(hub) = state.active_tools() {
            hub.attach_test(app.handle().clone());
        }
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

    fn shut(&self) -> Option<std::sync::Weak<UserData>> {
        let held = self.state().runtime(&self.profile).map(|r| Arc::downgrade(&r.data));
        crate::serve::stop_test_servers(&self.profile);
        let state = self.state();
        if let Ok(hub) = state.active_tools() {
            hub.reset();
            hub.detach_test();
        }
        state.tools.reset();
        state.tools.detach_test();
        let _ = state.sign_out();
        state.release_files();
        held
    }

    pub async fn close(&self) {
        let Some(held) = self.shut() else { return };
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
        while held.strong_count() > 0 && std::time::Instant::now() < deadline {
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        assert_eq!(held.strong_count(), 0, "the profile's data is still held after it closed: a task or a value outlives the test and would keep its files open on Windows");
    }
}

impl Drop for TestApp {
    fn drop(&mut self) {
        if let Some(held) = self.shut() {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
            while held.strong_count() > 0 && std::time::Instant::now() < deadline {
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            if held.strong_count() > 0 && !std::thread::panicking() {
                panic!("the profile's data is still held {} times after it closed: a task or a value outlives the test and would keep its files open on Windows", held.strong_count());
            }
        }
    }
}

pub fn caller() -> crate::caller::Caller {
    crate::caller::Caller::current()
}

pub struct FakeCli {
    pub exe: PathBuf,
    dir: PathBuf,
    name: String,
}

#[cfg(windows)]
impl FakeCli {
    pub fn new(dir: &Path, name: &str, version: &str, stdout: &str, stderr: &str, exit: i32, hang: bool) -> FakeCli {
        std::fs::create_dir_all(dir).unwrap();
        std::fs::write(dir.join(format!("{name}.out")), stdout).unwrap();
        std::fs::write(dir.join(format!("{name}.err")), stderr).unwrap();
        let text = |s: &str| serde_json::to_string(s).unwrap();
        let tail = if hang { "time.sleep(30)\n".to_string() } else { format!("sys.exit({exit})\n") };
        let script = format!(
            "import os, sys, time\nhere = {here}\nname = {name}\nargs = sys.argv[1:]\nif args[:1] == ['--version']:\n    with open(os.path.join(here, name + '.versions'), 'a') as f:\n        f.write('x\\n')\n    print({version})\n    sys.exit(0)\njoined = ''.join(a + '\\x1f' for a in args)\nwith open(os.path.join(here, name + '.calls'), 'ab') as f:\n    f.write((joined + '\\n').encode('utf-8'))\nkey = os.path.join(here, name + '.reply.args')\nif os.path.exists(key) and open(key, 'rb').read().decode('utf-8') == joined:\n    time.sleep(float(open(os.path.join(here, name + '.reply.wait')).read()))\n    with open(os.path.join(here, name + '.reply.out'), 'rb') as f:\n        sys.stdout.buffer.write(f.read())\n    sys.stdout.flush()\n    sys.exit(0)\ndef keep(suffix, data):\n    with open(os.path.join(here, name + suffix), 'wb') as f:\n        f.write(data)\nkeep('.args', ''.join(a + '\\n' for a in args).encode('utf-8'))\nkeep('.env', ''.join(k + '=' + v + '\\n' for k, v in os.environ.items()).encode('utf-8'))\nkeep('.stdin', sys.stdin.buffer.read())\nwith open(os.path.join(here, name + '.out'), 'rb') as f:\n    sys.stdout.buffer.write(f.read())\nsys.stdout.flush()\nwith open(os.path.join(here, name + '.err'), 'rb') as f:\n    sys.stderr.buffer.write(f.read())\nsys.stderr.flush()\n{tail}",
            here = text(&dir.to_string_lossy()),
            name = text(name),
            version = text(version),
        );
        std::fs::write(dir.join(format!("{name}.py")), script).unwrap();
        let exe = dir.join(format!("{name}.cmd"));
        std::fs::write(&exe, format!("@echo off\r\n\"{}\" \"%~dp0{name}.py\" %*\r\nexit /b %ERRORLEVEL%\r\n", crate::media_harness::test_python().display())).unwrap();
        FakeCli { exe, dir: dir.to_path_buf(), name: name.to_string() }
    }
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
            "#!/bin/sh\nhere='{here}'\nif [ \"$1\" = \"--version\" ]; then echo x >> \"$here/{name}.versions\"; echo '{version}'; exit 0; fi\njoined=$(printf '%s\\037' \"$@\")\nprintf '%s\\n' \"$joined\" >> \"$here/{name}.calls\"\nif [ -f \"$here/{name}.reply.args\" ] && [ \"$joined\" = \"$(cat \"$here/{name}.reply.args\")\" ]; then sleep \"$(cat \"$here/{name}.reply.wait\")\"; cat \"$here/{name}.reply.out\"; exit 0; fi\nfor a in \"$@\"; do printf '%s\\n' \"$a\"; done > \"$here/{name}.args\"\nenv > \"$here/{name}.env\"\ncat > \"$here/{name}.stdin\"\ncat \"$here/{name}.out\"\ncat \"$here/{name}.err\" >&2\n{tail}\n"
        );
        let exe = dir.join(name);
        std::fs::write(&exe, script).unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        FakeCli { exe, dir: dir.to_path_buf(), name: name.to_string() }
    }
}

impl FakeCli {
    pub fn args(&self) -> Vec<String> {
        std::fs::read_to_string(self.dir.join(format!("{}.args", self.name))).unwrap_or_default().lines().map(str::to_string).collect()
    }

    pub fn env(&self) -> String {
        std::fs::read_to_string(self.dir.join(format!("{}.env", self.name))).unwrap_or_default()
    }

    pub fn stdin(&self) -> String {
        std::fs::read_to_string(self.dir.join(format!("{}.stdin", self.name))).unwrap_or_default()
    }

    pub fn calls(&self) -> Vec<Vec<String>> {
        std::fs::read_to_string(self.dir.join(format!("{}.calls", self.name))).unwrap_or_default().lines().map(|l| l.split('\u{1f}').filter(|a| !a.is_empty()).map(str::to_string).collect()).collect()
    }

    pub fn versions(&self) -> usize {
        std::fs::read_to_string(self.dir.join(format!("{}.versions", self.name))).unwrap_or_default().lines().count()
    }

    pub fn result(&self) -> Option<serde_json::Value> {
        std::fs::read_to_string(self.dir.join(format!("{}.result", self.name))).ok().and_then(|t| serde_json::from_str(&t).ok())
    }

    pub fn tool_caller(dir: &Path, name: &str, version: &str, stdout: &str, tool: &str, arguments: serde_json::Value) -> FakeCli {
        Self::tool_caller_after(dir, name, version, "", stdout, tool, arguments)
    }

    pub fn tool_caller_after(dir: &Path, name: &str, version: &str, before: &str, stdout: &str, tool: &str, arguments: serde_json::Value) -> FakeCli {
        std::fs::create_dir_all(dir).unwrap();
        let text = |s: &str| serde_json::to_string(s).unwrap();
        let call = serde_json::json!({ "name": tool, "arguments": arguments }).to_string();
        let script = format!(
            "import json, os, re, sys, urllib.request\nhere = {here}\nname = {name}\nargs = sys.argv[1:]\nif args[:1] == ['--version']:\n    print({version})\n    sys.exit(0)\nsys.stdout.buffer.write({before}.encode('utf-8'))\nsys.stdout.flush()\nblob = '\\n'.join(args + list(os.environ.values()))\nfound = re.findall(r'http://127\\.0\\.0\\.1:[0-9]+/[0-9A-Za-z_-]+/s/[0-9A-Za-z_-]+(?:/a/[^/\\s\\'\"]+)?/mcp', blob)\nif found:\n    url = found[0]\n    session = [None]\n    def post(body, want):\n        headers = {{'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18'}}\n        if session[0]:\n            headers['Mcp-Session-Id'] = session[0]\n        reply = urllib.request.urlopen(urllib.request.Request(url, data=json.dumps(body).encode('utf-8'), headers=headers, method='POST'), timeout=3600)\n        session[0] = reply.headers.get('Mcp-Session-Id') or session[0]\n        if want is None:\n            reply.read()\n            return None\n        if 'json' in (reply.headers.get('Content-Type') or ''):\n            return json.loads(reply.read().decode('utf-8'))\n        for line in reply:\n            line = line.decode('utf-8').strip()\n            if line.startswith('data:') and line[5:].strip():\n                message = json.loads(line[5:].strip())\n                if message.get('id') == want:\n                    return message\n        return None\n    post({{'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {{'protocolVersion': '2025-06-18', 'capabilities': {{}}, 'clientInfo': {{'name': name, 'version': '1'}}}}}}, 1)\n    post({{'jsonrpc': '2.0', 'method': 'notifications/initialized'}}, None)\n    answer = post({{'jsonrpc': '2.0', 'id': 2, 'method': 'tools/call', 'params': json.loads({call})}}, 2)\n    with open(os.path.join(here, name + '.result'), 'w', encoding='utf-8') as f:\n        f.write(json.dumps(answer))\nsys.stdout.buffer.write({stdout}.encode('utf-8'))\nsys.stdout.flush()\n",
            here = text(&dir.to_string_lossy()),
            name = text(name),
            version = text(version),
            call = text(&call),
            stdout = text(stdout),
            before = text(before),
        );
        let program = dir.join(format!("{name}.py"));
        std::fs::write(&program, script).unwrap();
        let python = crate::media_harness::test_python();
        #[cfg(windows)]
        let exe = {
            let exe = dir.join(format!("{name}.cmd"));
            std::fs::write(&exe, format!("@echo off\r\n\"{}\" \"%~dp0{name}.py\" %*\r\nexit /b %ERRORLEVEL%\r\n", python.display())).unwrap();
            exe
        };
        #[cfg(unix)]
        let exe = {
            use std::os::unix::fs::PermissionsExt;
            let exe = dir.join(name);
            let quote = |p: &Path| p.to_string_lossy().replace('\'', "'\\''");
            std::fs::write(&exe, format!("#!/bin/sh\nexec '{}' '{}' \"$@\"\n", quote(&python), quote(&program))).unwrap();
            std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
            exe
        };
        FakeCli { exe, dir: dir.to_path_buf(), name: name.to_string() }
    }

    pub fn reply(&self, args: &[&str], stdout: &str, wait: std::time::Duration) {
        std::fs::write(self.dir.join(format!("{}.reply.out", self.name)), stdout).unwrap();
        std::fs::write(self.dir.join(format!("{}.reply.wait", self.name)), wait.as_secs_f64().to_string()).unwrap();
        std::fs::write(self.dir.join(format!("{}.reply.args", self.name)), args.iter().map(|a| format!("{a}\u{1f}")).collect::<String>()).unwrap();
    }
}

pub fn lines(events: &[serde_json::Value]) -> String {
    events.iter().map(|e| format!("{e}\n")).collect()
}

pub fn search_base() -> Option<String> {
    let found = ["BLACKSHARD_TEST_OPENSEARCH", "BLACKSHARD_TEST_OPENSEARCH_URL", "TEST_OPENSEARCH_URL"].iter().find_map(|name| std::env::var(name).ok().map(|v| v.trim().trim_end_matches('/').to_string()).filter(|v| !v.is_empty()));
    if found.is_none() {
        eprintln!("skipped: no OpenSearch (set TEST_OPENSEARCH_URL to run this test)");
    }
    found
}

pub fn search_client() -> Option<crate::search::indexer::Client> {
    search_base().map(|base| crate::search::indexer::Client::new(base, None).expect("a search client"))
}

pub fn search_port() -> Option<u16> {
    search_base().map(|base| base.rsplit(':').next().and_then(|p| p.parse().ok()).expect("TEST_OPENSEARCH_URL ends in a port, e.g. http://127.0.0.1:9200"))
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
                let Some(client) = search_client() else { return };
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

pub struct MockModel {
    pub requests: Arc<std::sync::Mutex<Vec<serde_json::Value>>>,
}

impl MockModel {
    pub async fn start(profile: &str, streams: Vec<Vec<serde_json::Value>>, answer: &str) -> MockModel {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let requests = Arc::new(std::sync::Mutex::new(Vec::new()));
        let queue = Arc::new(std::sync::Mutex::new(std::collections::VecDeque::from(streams)));
        let (seen, answer) = (Arc::clone(&requests), answer.to_string());
        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else { return };
                let (seen, queue, answer) = (Arc::clone(&seen), Arc::clone(&queue), answer.clone());
                tokio::spawn(async move {
                    let mut raw = Vec::new();
                    let mut chunk = [0u8; 16384];
                    let body = loop {
                        let n = socket.read(&mut chunk).await.unwrap_or(0);
                        raw.extend_from_slice(&chunk[..n]);
                        let text = String::from_utf8_lossy(&raw).to_string();
                        if let Some(end) = text.find("\r\n\r\n") {
                            let length = text[..end].lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap_or(0))).unwrap_or(0);
                            if raw.len() >= end + 4 + length || n == 0 {
                                break serde_json::from_slice::<serde_json::Value>(&raw[end + 4..]).unwrap_or(serde_json::Value::Null);
                            }
                        } else if n == 0 {
                            return;
                        }
                    };
                    let streamed = body.get("stream").and_then(serde_json::Value::as_bool).unwrap_or(false);
                    seen.lock().unwrap().push(body);
                    let reply = if streamed {
                        let events = queue.lock().unwrap().pop_front().unwrap_or_else(|| vec![serde_json::json!({ "choices": [{ "delta": { "content": answer } }] }), serde_json::json!({ "choices": [{ "delta": {}, "finish_reason": "stop" }] })]);
                        let mut body: String = events.iter().map(|e| format!("data: {e}\n\n")).collect();
                        body.push_str("data: [DONE]\n\n");
                        format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n{body}")
                    } else {
                        let body = serde_json::json!({ "choices": [{ "message": { "role": "assistant", "content": answer } }], "usage": { "prompt_tokens": 3, "completion_tokens": 2 } }).to_string();
                        format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len())
                    };
                    let _ = socket.write_all(reply.as_bytes()).await;
                    let _ = socket.shutdown().await;
                });
            }
        });
        crate::commands::chat::test_model::set(profile, Some(base));
        MockModel { requests }
    }

    pub fn text(events: &[&str]) -> Vec<serde_json::Value> {
        let mut out: Vec<serde_json::Value> = events.iter().map(|t| serde_json::json!({ "choices": [{ "delta": { "content": t } }] })).collect();
        out.push(serde_json::json!({ "choices": [{ "delta": {}, "finish_reason": "stop" }], "usage": { "prompt_tokens": 10, "completion_tokens": 3 } }));
        out
    }

    pub fn tool(id: &str, name: &str, arguments: serde_json::Value) -> Vec<serde_json::Value> {
        vec![
            serde_json::json!({ "choices": [{ "delta": { "tool_calls": [{ "index": 0, "id": id, "function": { "name": name, "arguments": arguments.to_string() } }] } }] }),
            serde_json::json!({ "choices": [{ "delta": {}, "finish_reason": "tool_calls" }] }),
        ]
    }
}

const EVENT_RECHECK: std::time::Duration = std::time::Duration::from_millis(100);

pub async fn reply_done(app: &MockApp, session: &str, message_id: &str) -> crate::chat::store::Message {
    use tauri::Listener;
    let done = Arc::new(tokio::sync::Notify::new());
    let id = {
        let done = Arc::clone(&done);
        let session = session.to_string();
        app.listen_any(crate::chat::MESSAGE_EVENT, move |event| {
            let message: serde_json::Value = serde_json::from_str(event.payload()).unwrap_or_default();
            if message["sessionId"] == session.as_str() && message["role"] == "assistant" && message["status"] != "streaming" {
                done.notify_one();
            }
        })
    };
    let state = tauri::Manager::state::<crate::state::AppState>(app);
    let finished = || {
        let data = state.active_data().ok()?;
        let conn = data.conn().ok()?;
        crate::chat::store::get_message(&conn, message_id).ok().flatten().filter(|m| m.status != "streaming")
    };
    let wait = async {
        loop {
            let notified = done.notified();
            if let Some(m) = finished() {
                return m;
            }
            let _ = tokio::time::timeout(EVENT_RECHECK, notified).await;
        }
    };
    let message = tokio::time::timeout(std::time::Duration::from_secs(60), wait).await.expect("the reply finishes");
    app.unlisten(id);
    message
}

pub async fn wait_until(app: &MockApp, event: &str, ready: impl Fn() -> bool) {
    use tauri::Listener;
    let changed = Arc::new(tokio::sync::Notify::new());
    let id = {
        let changed = Arc::clone(&changed);
        app.listen_any(event, move |_| changed.notify_one())
    };
    let wait = async {
        loop {
            let notified = changed.notified();
            if ready() {
                return;
            }
            let _ = tokio::time::timeout(EVENT_RECHECK, notified).await;
        }
    };
    tokio::time::timeout(std::time::Duration::from_secs(60), wait).await.expect("the condition is reached");
    app.unlisten(id);
}

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;

        #[tokio::test(flavor = "multi_thread")]
        async fn closing_one_app_never_stops_the_work_of_another_apps_profile() {
            let (kept, closed) = (TestApp::new("running-kept"), TestApp::new("running-closed"));
            let (mine, theirs) = (tokio_util::sync::CancellationToken::new(), tokio_util::sync::CancellationToken::new());
            let _mine = crate::tools::running::Run::new(&kept.profile, format!("chat:{}", uuid::Uuid::new_v4().simple()), mine.clone());
            let _theirs = crate::tools::running::Run::new(&closed.profile, format!("chat:{}", uuid::Uuid::new_v4().simple()), theirs.clone());
            drop(closed);
            assert!(theirs.is_cancelled(), "the closed app stops its own profile's work");
            assert!(!mine.is_cancelled(), "a parallel app's running work is left alone");
        }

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
            #[cfg(unix)]
            {
                let held = data.arc();
                drop(data);
                assert!(!root.exists(), "the tree goes even while someone still holds the data");
                drop(held);
            }
            #[cfg(windows)]
            {
                drop(data);
                assert!(!root.exists(), "the tree goes with the last handle; Windows keeps an open database file until then");
            }
        }
    }
}
