use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use process_wrap::tokio::{ChildWrapper, CommandWrap};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio_util::sync::CancellationToken;

use crate::state::AppState;
use crate::user_data::UserData;

pub const MIN_GAP: Duration = Duration::from_secs(crate::rules::LOCAL.watch_min_seconds as u64);

pub fn spec(args: &Value) -> Result<Value, String> {
    let command = args.get("command").and_then(Value::as_str).map(str::trim).filter(|c| !c.is_empty());
    let url = args.get("url").and_then(Value::as_str).map(str::trim).filter(|u| !u.is_empty());
    match (command, url) {
        (Some(command), None) => Ok(json!({ "command": command })),
        (None, Some(url)) if url.starts_with("ws://") || url.starts_with("wss://") => Ok(json!({ "url": url })),
        (None, Some(_)) => Err("url is a WebSocket address starting with ws:// or wss://.".into()),
        _ => Err("A watch needs exactly one of command (a shell command or script whose every output line is an event) or url (a WebSocket address whose every message is an event).".into()),
    }
}

#[derive(Default)]
struct Pending {
    lines: Vec<String>,
}

impl Pending {
    fn push(&mut self, line: String) {
        if !line.trim().is_empty() {
            self.lines.push(line);
        }
    }

    fn take(&mut self) -> Option<Vec<String>> {
        (!self.lines.is_empty()).then(|| std::mem::take(&mut self.lines))
    }
}

fn event_text(lines: &[String], pages: &std::path::Path) -> String {
    let body = crate::tools::pages::first_page(&lines.join("\n"), crate::tools::pages::PAGE_TOKENS, pages);
    crate::t!("ai.triggers.watch_event", lines = body)
}

type ProfileWatches = HashMap<String, (Value, CancellationToken)>;

#[derive(Default)]
pub struct Watches {
    running: Mutex<HashMap<String, ProfileWatches>>,
}

impl Watches {
    pub fn reset(&self, profile: &str) {
        if let Some(watches) = crate::state::lock(&self.running).remove(profile) {
            for (_, (_, token)) in watches {
                token.cancel();
            }
        }
    }

    pub fn sync<R: tauri::Runtime>(&self, app: &AppHandle<R>, data: &Arc<UserData>, wanted: HashMap<String, Value>) {
        let mut all = crate::state::lock(&self.running);
        let running = all.entry(data.profile_id.clone()).or_default();
        running.retain(|id, (spec, token)| {
            let keep = wanted.get(id) == Some(spec);
            if !keep {
                token.cancel();
            }
            keep
        });
        for (id, spec) in wanted {
            if running.contains_key(&id) {
                continue;
            }
            let token = CancellationToken::new();
            running.insert(id.clone(), (spec.clone(), token.clone()));
            let (app, data, lang) = (app.clone(), Arc::clone(data), crate::i18n::current());
            tauri::async_runtime::spawn(crate::i18n::scope(lang, async move {
                let profile = data.profile_id.clone();
                if crate::kept::step("watch", &profile, run(app.clone(), data, id.clone(), spec, token)).await.is_none() {
                    if let Some(state) = app.try_state::<AppState>() {
                        state.triggers.watches.finished(&profile, &id);
                    }
                }
            }));
        }
    }

    fn finished(&self, profile: &str, id: &str) {
        if let Some(watches) = crate::state::lock(&self.running).get_mut(profile) {
            watches.remove(id);
        }
    }
}

async fn run<R: tauri::Runtime>(app: AppHandle<R>, data: Arc<UserData>, id: String, spec: Value, token: CancellationToken) {
    let pending = Arc::new(Mutex::new(Pending::default()));
    let arrived = Arc::new(tokio::sync::Notify::new());
    let done = CancellationToken::new();
    let flusher = {
        let (app, data, id, pending, arrived, token, done) = (app.clone(), Arc::clone(&data), id.clone(), Arc::clone(&pending), Arc::clone(&arrived), token.clone(), done.clone());
        tauri::async_runtime::spawn(async move {
            let mut last: Option<Instant> = None;
            loop {
                tokio::select! {
                    _ = arrived.notified() => {}
                    _ = token.cancelled() => return,
                    _ = done.cancelled() => return,
                }
                if let Some(at) = last {
                    let wait = MIN_GAP.saturating_sub(at.elapsed());
                    tokio::select! {
                        _ = tokio::time::sleep(wait) => {}
                        _ = token.cancelled() => return,
                        _ = done.cancelled() => return,
                    }
                }
                let Some(lines) = crate::state::lock(&pending).take() else { continue };
                last = Some(Instant::now());
                super::triggers::fire_when_free(&app, &data, &id, event_text(&lines, &crate::tools::pages::dir(&data)), "watch").await;
            }
        })
    };
    let push = {
        let (pending, arrived) = (Arc::clone(&pending), Arc::clone(&arrived));
        move |line: String| {
            crate::state::lock(&pending).push(line);
            arrived.notify_one();
        }
    };
    let ended = match (spec.get("command").and_then(Value::as_str), spec.get("url").and_then(Value::as_str)) {
        (Some(command), _) => watch_command(&data, &id, command, &token, push).await,
        (None, Some(url)) => match room_session(&data, &id) {
            Some(_) => match reachable(url).await {
                Ok(addr) => watch_socket_at(url, addr, &token, push).await,
                Err(why) => Some(crate::t!("ai.triggers.watch_failed", detail = why)),
            },
            None => watch_socket(url, &token, push).await,
        },
        _ => Some(crate::t!("ai.triggers.watch_failed", detail = "no source")),
    };
    done.cancel();
    let _ = flusher.await;
    if let Some(state) = app.try_state::<AppState>() {
        state.triggers.watches.finished(&data.profile_id, &id);
    }
    let Some(note) = ended else { return };
    let rest = crate::state::lock(&pending).take();
    let text = match rest {
        Some(lines) => format!("{}\n\n{note}", event_text(&lines, &crate::tools::pages::dir(&data))),
        None => note,
    };
    if let Ok(conn) = data.conn() {
        crate::noted::kept("watch_end", super::triggers::end_watch(&conn, &id));
    }
    crate::alerts::emit_for(&app, &data.profile_id, super::triggers::CHANGED_EVENT, ());
    super::triggers::fire_when_free(&app, &data, &id, text, "watch").await;
}

pub async fn reachable(url: &str) -> Result<std::net::SocketAddr, String> {
    let parsed = url::Url::parse(url.trim()).map_err(|_| crate::i18n::t("ai.workspace.unsupported"))?;
    if !matches!(parsed.scheme(), "ws" | "wss") {
        return Err(crate::i18n::t("ai.workspace.unsupported"));
    }
    let host = parsed.host_str().unwrap_or("").trim_start_matches('[').trim_end_matches(']').to_string();
    let port = parsed.port_or_known_default().unwrap_or(if parsed.scheme() == "wss" { 443 } else { 80 });
    crate::tools::computer::proxy::resolve(&host, port).await.map_err(|why| why.text())
}

fn room_session(data: &UserData, id: &str) -> Option<String> {
    let conn = data.conn().ok()?;
    let trigger = super::triggers::get(&conn, id).ok()??;
    trigger.specters.and(trigger.session_id)
}

async fn watch_command(data: &UserData, id: &str, command: &str, token: &CancellationToken, push: impl Fn(String)) -> Option<String> {
    let settings = match room_session(data, id) {
        Some(session) => match crate::tools::computer::room::open(data, &session).await {
            Ok(room) => crate::tools::computer::Settings { workspace: room.work.to_string_lossy().into_owned(), mode: crate::tools::computer::Mode::Workspace, network: true, room: Some(room) },
            Err(e) => return Some(crate::t!("ai.triggers.watch_failed", detail = e)),
        },
        None => crate::tools::computer::load(data).unwrap_or_default(),
    };
    let shell = crate::tools::computer::shell::background(&settings);
    let log_dir = crate::chat::chat_dir(data).join("watches");
    let _ = std::fs::create_dir_all(&log_dir);
    let log = log_dir.join(format!("{id}.log"));
    let Ok(errors) = std::fs::File::create(&log) else { return Some(crate::t!("ai.triggers.watch_failed", detail = log.display())) };
    let mut cmd = match shell.command {
        Ok(cmd) => cmd,
        Err(e) => return Some(crate::t!("ai.triggers.watch_failed", detail = e)),
    };
    cmd.current_dir(&shell.workspace).env("TERM", "dumb").env("PAGER", "cat").env("NO_COLOR", "1").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::from(errors));
    let mut wrap = CommandWrap::from(cmd);
    #[cfg(unix)]
    wrap.wrap(process_wrap::tokio::ProcessGroup::leader());
    #[cfg(windows)]
    {
        wrap.wrap(process_wrap::tokio::CreationFlags(0x0800_0000));
        wrap.wrap(process_wrap::tokio::JobObject);
    }
    wrap.wrap(process_wrap::tokio::KillOnDrop);
    let mut child: Box<dyn ChildWrapper> = match wrap.spawn() {
        Ok(c) => c,
        Err(e) => return Some(crate::t!("ai.triggers.watch_failed", detail = e)),
    };
    let pid = child.id();
    if let Some(pid) = pid {
        crate::procs::register(pid);
        if let Some(room) = &settings.room {
            crate::tools::computer::room::adopt(room, pid);
        }
    }
    if let Some(mut stdin) = child.stdin().take() {
        let _ = stdin.write_all(command.as_bytes()).await;
        let _ = stdin.write_all(b"\n").await;
        drop(stdin);
    }
    let Some(stdout) = child.stdout().take() else { return Some(crate::t!("ai.triggers.watch_failed", detail = "no output")) };
    let mut lines = BufReader::new(stdout).lines();
    let ended = loop {
        tokio::select! {
            line = lines.next_line() => match line {
                Ok(Some(line)) => push(line),
                Ok(None) | Err(_) => break true,
            },
            _ = token.cancelled() => break false,
        }
    };
    let code = if ended { child.wait().await.ok().and_then(|s| s.code()) } else { None };
    let _ = Box::into_pin(child.kill()).await;
    if let Some(pid) = pid {
        crate::procs::unregister(pid);
    }
    if !ended {
        return None;
    }
    let errors = last_lines(&log, 20);
    Some(crate::t!("ai.triggers.watch_ended", code = code.map(|c| c.to_string()).unwrap_or_else(|| "-".into()), errors = errors))
}

fn last_lines(path: &Path, count: usize) -> String {
    let text = std::fs::read_to_string(path).unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(count)..].join("\n")
}

async fn watch_socket_at(url: &str, addr: std::net::SocketAddr, token: &CancellationToken, push: impl Fn(String)) -> Option<String> {
    crate::tools::remote::crypto();
    let connected = tokio::select! {
        c = async {
            let tcp = tokio::net::TcpStream::connect(addr).await.map_err(tokio_tungstenite::tungstenite::Error::Io)?;
            tokio_tungstenite::client_async_tls(url, tcp).await
        } => c,
        _ = token.cancelled() => return None,
    };
    let (stream, _) = match connected {
        Ok(v) => v,
        Err(e) => return Some(crate::t!("ai.triggers.watch_failed", detail = e)),
    };
    listen_socket(stream, token, push).await
}

async fn watch_socket(url: &str, token: &CancellationToken, push: impl Fn(String)) -> Option<String> {
    crate::tools::remote::crypto();
    let connected = tokio::select! {
        c = tokio_tungstenite::connect_async(url) => c,
        _ = token.cancelled() => return None,
    };
    let (stream, _) = match connected {
        Ok(v) => v,
        Err(e) => return Some(crate::t!("ai.triggers.watch_failed", detail = e)),
    };
    listen_socket(stream, token, push).await
}

async fn listen_socket<S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin>(mut stream: tokio_tungstenite::WebSocketStream<S>, token: &CancellationToken, push: impl Fn(String)) -> Option<String> {
    loop {
        tokio::select! {
            message = stream.next() => match message {
                Some(Ok(tokio_tungstenite::tungstenite::Message::Text(text))) => push(text.to_string()),
                Some(Ok(tokio_tungstenite::tungstenite::Message::Binary(bytes))) => push(format!("[binary message, {} bytes]", bytes.len())),
                Some(Ok(tokio_tungstenite::tungstenite::Message::Close(frame))) => {
                    let detail = frame.map(|f| format!("{} {}", u16::from(f.code), f.reason)).unwrap_or_default();
                    return Some(crate::t!("ai.triggers.watch_closed", detail = detail));
                }
                Some(Ok(_)) => {}
                Some(Err(e)) => return Some(crate::t!("ai.triggers.watch_closed", detail = e)),
                None => return Some(crate::t!("ai.triggers.watch_closed", detail = "")),
            },
            _ = token.cancelled() => {
                let _ = stream.close(None).await;
                return None;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;

        #[tokio::test]
        async fn a_command_watch_turns_each_line_into_an_event_and_reports_how_it_ended() {
            let root = crate::testing::TempDir::new("watch");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let workspace = root.join("workspace");
            let settings = crate::tools::computer::Settings { workspace: workspace.to_string_lossy().into_owned(), ..Default::default() };
            crate::tools::computer::save(&data, &settings).unwrap();
            let seen = Arc::new(Mutex::new(Vec::new()));
            let push = {
                let seen = Arc::clone(&seen);
                move |line: String| crate::state::lock(&seen).push(line)
            };
            let script = if cfg!(windows) { "1..3 | ForEach-Object { \"olay $_\" }; [Console]::Error.WriteLine('bitti'); exit 3" } else { "for i in 1 2 3; do echo \"olay $i\"; done; echo bitti >&2; exit 3" };
            let ended = watch_command(&data, "w", script, &CancellationToken::new(), push).await.unwrap();
            assert_eq!(*crate::state::lock(&seen), vec!["olay 1", "olay 2", "olay 3"]);
            assert!(ended.contains('3') && ended.contains("bitti"), "the exit code and the error output reach the clone: {ended}");
        }

        #[cfg(target_os = "macos")]
        #[tokio::test(flavor = "multi_thread")]
        async fn a_watch_set_up_as_a_specter_runs_in_that_conversations_room_and_goes_when_its_custom_does() {
            let root = crate::testing::TempDir::new("watch-room");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            let custom = crate::specters::create(&conn, crate::specters::Draft { description: crate::specters::TEST_DESCRIPTION.into(), name: "İzleyici".into(), fields: vec![104], mode: crate::specters::Mode::Soft }, 1).unwrap();
            let new = super::super::super::triggers::NewTrigger { name: "Bekçi", kind: "watch", spec: spec(&json!({ "command": "pwd" })).unwrap(), prompt: "Bak.", speaker: None };
            let trigger = super::super::super::triggers::create(&conn, &new, 2).unwrap();
            let chat = crate::chat::store::create_session(&conn, "Deneme", 2).unwrap();
            super::super::super::triggers::bind_to_specters(&conn, &trigger.id, std::slice::from_ref(&custom.id), &chat.id).unwrap();
            let bound = super::super::super::triggers::get(&conn, &trigger.id).unwrap().unwrap();
            assert_eq!((bound.specters.as_deref(), bound.session_id.as_deref()), (Some(std::slice::from_ref(&custom.id)), Some(chat.id.as_str())), "it keeps the Specter it was set up with and fires into that conversation");
            assert!(!super::super::super::triggers::workspace_open(&conn, &bound), "it doesn't fire while the workspace is off");
            crate::specters::update(&conn, profile, &custom.id, crate::specters::Patch { workspace: Some(true), ..Default::default() }).unwrap();
            assert!(super::super::super::triggers::workspace_open(&conn, &bound));
            drop(conn);
            let seen = Arc::new(Mutex::new(Vec::new()));
            let push = {
                let seen = Arc::clone(&seen);
                move |line: String| crate::state::lock(&seen).push(line)
            };
            let home = dirs::home_dir().unwrap();
            let script = format!("pwd; cat /etc/hosts >/dev/null && echo system; ls '{}' >/dev/null 2>&1 || echo no-home", home.display());
            watch_command(&data, &trigger.id, &script, &CancellationToken::new(), push).await.unwrap();
            let lines = crate::state::lock(&seen).clone();
            let room = crate::tools::computer::real_path(&crate::tools::computer::room::root(&data).join(&chat.id).join("files"));
            assert_eq!(lines, vec![room.to_string_lossy().into_owned(), "system".into(), "no-home".into()], "it runs in the room, sees the system but not the owner's home");
            let conn = data.conn().unwrap();
            crate::specters::delete(&conn, &custom.id).unwrap();
            assert!(super::super::super::triggers::get(&conn, &trigger.id).unwrap().is_none(), "deleting the Custom deletes its triggers");
            drop(conn);
        }

        #[cfg(target_os = "linux")]
        #[tokio::test(flavor = "multi_thread")]
        async fn on_linux_a_specter_watch_reaches_the_servers_its_room_started_and_nothing_else_local() {
            let root = crate::testing::TempDir::new("watch-room-net");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            let custom = crate::specters::create(&conn, crate::specters::Draft { description: crate::specters::TEST_DESCRIPTION.into(), name: "Bekçi".into(), fields: vec![104], mode: crate::specters::Mode::Soft }, 1).unwrap();
            crate::specters::update(&conn, profile, &custom.id, crate::specters::Patch { workspace: Some(true), ..Default::default() }).unwrap();
            let new = super::super::super::triggers::NewTrigger { name: "Sunucu", kind: "watch", spec: spec(&json!({ "command": "true" })).unwrap(), prompt: "Bak.", speaker: None };
            let trigger = super::super::super::triggers::create(&conn, &new, 2).unwrap();
            let chat = crate::chat::store::create_session(&conn, "Deneme", 2).unwrap();
            super::super::super::triggers::bind_to_specters(&conn, &trigger.id, std::slice::from_ref(&custom.id), &chat.id).unwrap();
            drop(conn);
            let room = crate::tools::computer::room::open(&data, &chat.id).await.unwrap();
            let settings = crate::tools::computer::Settings { workspace: room.work.to_string_lossy().into_owned(), mode: crate::tools::computer::Mode::Workspace, network: true, room: Some(room.clone()) };
            let mut cmd = crate::tools::computer::shell::background(&settings).command.unwrap();
            cmd.current_dir(&room.work).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
            let mut server = cmd.spawn().unwrap();
            let mut stdin = server.stdin.take().unwrap();
            stdin.write_all(b"exec python3 -u -m http.server 0 --bind 127.0.0.1\n").await.unwrap();
            let mut said = BufReader::new(server.stdout.take().unwrap()).lines();
            let line = tokio::time::timeout(std::time::Duration::from_secs(30), said.next_line()).await.unwrap().unwrap().unwrap();
            let port = line.split("port ").nth(1).and_then(|rest| rest.split(|c: char| !c.is_ascii_digit()).next()).unwrap().to_string();
            let owner = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
            let owner_port = owner.local_addr().unwrap().port();
            let seen = Arc::new(Mutex::new(Vec::new()));
            let push = {
                let seen = Arc::clone(&seen);
                move |line: String| crate::state::lock(&seen).push(line)
            };
            let script = format!("curl -s -o /dev/null -w '%{{http_code}}\\n' --max-time 10 http://127.0.0.1:{port}/; curl -s -o /dev/null -w '%{{http_code}}\\n' --max-time 5 http://127.0.0.1:{owner_port}/");
            watch_command(&data, &trigger.id, &script, &CancellationToken::new(), push).await.unwrap();
            assert_eq!(*crate::state::lock(&seen), vec!["200".to_string(), "000".to_string()], "a watch reaches the server its room started and not the owner's port");
            owner.set_nonblocking(true).unwrap();
            assert!(owner.accept().is_err(), "the owner's service never saw a connection");
            drop(stdin);
            let _ = server.kill().await;
            crate::tools::computer::room::remove(&data, &chat.id);
        }

        #[tokio::test]
        async fn a_socket_watch_turns_each_message_into_an_event_and_reports_the_close() {
            use std::io::{BufRead, Read, Write};
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let port = listener.local_addr().unwrap().port();
            std::thread::spawn(move || {
                let (mut socket, _) = listener.accept().unwrap();
                let mut reader = std::io::BufReader::new(socket.try_clone().unwrap());
                let mut key = String::new();
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if let Some(v) = line.strip_prefix("Sec-WebSocket-Key:").or_else(|| line.strip_prefix("sec-websocket-key:")) {
                        key = v.trim().to_string();
                    }
                    if line == "\r\n" {
                        break;
                    }
                }
                let accept = tokio_tungstenite::tungstenite::handshake::derive_accept_key(key.as_bytes());
                write!(socket, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n").unwrap();
                for text in ["fiyat 100", "fiyat 90"] {
                    socket.write_all(&[0x81, text.len() as u8]).unwrap();
                    socket.write_all(text.as_bytes()).unwrap();
                }
                socket.write_all(&[0x88, 0x02, 0x03, 0xE8]).unwrap();
                let mut rest = [0u8; 64];
                let _ = socket.read(&mut rest);
            });
            let seen = Arc::new(Mutex::new(Vec::new()));
            let push = {
                let seen = Arc::clone(&seen);
                move |line: String| crate::state::lock(&seen).push(line)
            };
            let ended = watch_socket(&format!("ws://127.0.0.1:{port}/akis"), &CancellationToken::new(), push).await.unwrap();
            assert_eq!(*crate::state::lock(&seen), vec!["fiyat 100", "fiyat 90"]);
            assert!(ended.contains("1000"), "the close reaches the clone: {ended}");
        }

        #[test]
        fn a_watch_is_stored_as_a_trigger_ends_cleanly_and_its_events_are_kept() {
            let root = crate::testing::TempDir::new("watch-db");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            let new = super::super::super::triggers::NewTrigger { name: "Log", kind: "watch", spec: spec(&json!({ "command": "tail -f x.log" })).unwrap(), prompt: "Bak.", speaker: None };
            let made = super::super::super::triggers::create(&conn, &new, 1).unwrap();
            assert!(made.enabled && made.next_run_at.is_none());
            super::super::super::triggers::end_watch(&conn, &made.id).unwrap();
            let ended = super::super::super::triggers::get(&conn, &made.id).unwrap().unwrap();
            assert!(!ended.enabled && ended.last_status.as_deref() == Some("ended"));
            conn.execute("INSERT INTO agent_trigger_runs (id, trigger_id, reason, status, started_at, event) VALUES (?1, ?2, 'watch', 'running', 2, 'olay 1')", rusqlite::params!["e".repeat(32), made.id]).unwrap();
            conn.execute("INSERT INTO agent_trigger_runs (id, trigger_id, reason, status, started_at, event) VALUES (?1, ?2, 'watch', 'running', 3, 'son')", rusqlite::params!["f".repeat(32), made.id]).unwrap();
            super::super::super::triggers::finish_run(&conn, &made.id, "done", None, 4).unwrap();
            let runs = super::super::super::triggers::runs(&conn, &made.id, 5).unwrap();
            assert_eq!((runs[1].event.as_deref(), runs[1].status.as_str(), runs[0].status.as_str()), (Some("olay 1"), "done", "running"), "the oldest run closes first; a later event never closes an earlier turn");
            drop(conn);
        }

        #[test]
        fn a_watch_takes_exactly_one_source_and_keeps_every_line() {
            assert!(spec(&json!({ "command": "tail -f x.log | grep --line-buffered ERROR" })).is_ok());
            assert!(spec(&json!({ "url": "wss://events.example.com/stream" })).is_ok());
            assert!(spec(&json!({ "url": "https://example.com" })).is_err() && spec(&json!({})).is_err());
            assert!(spec(&json!({ "command": "x", "url": "wss://y" })).is_err());
            let mut pending = Pending::default();
            let long = "ş".repeat(50_000);
            for i in 0..20_000 {
                pending.push(format!("satır {i}"));
            }
            pending.push(long.clone());
            let lines = pending.take().unwrap();
            assert_eq!(lines.len(), 20_001, "every line of a busy minute is kept");
            assert_eq!(lines.last().unwrap(), &long, "a long line is kept whole");
            let dir = crate::testing::TempDir::new("watch-pages");
            let text = event_text(&lines, &dir);
            assert!(text.contains("result_page"), "a large event comes in pages the clone can read to the end");
            assert!(pending.take().is_none());
        }
    }
}
