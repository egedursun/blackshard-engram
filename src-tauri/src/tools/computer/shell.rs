use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use process_wrap::tokio::{ChildWrapper, CommandWrap};
use rmcp::model::{CallToolResult, Tool};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::ChildStdin;
use tokio::sync::mpsc;

use super::{annotations, fail, ok, schema, Ctx, Mode, Settings};
use crate::tools::approval::Scope;

pub const NAME: &str = "shell_run";
const DEFAULT_TIMEOUT: u64 = crate::rules::LOCAL.shell_default_seconds as u64;
const MAX_TIMEOUT: u64 = crate::rules::LOCAL.shell_max_seconds as u64;
const KEEP_BYTES: usize = crate::rules::LOCAL.shell_keep_mb as usize * 1024 * 1024;

pub fn tool() -> Tool {
    Tool::new(
        NAME,
        "Runs a command in a shell on the person's computer and returns its output and exit code. The shell stays open across calls, so the working directory and variables carry over; it starts in your workspace folder. Use it to run programs and scripts, compute, convert or inspect files, search with find or grep, and move, copy or delete files. Commands can't read from the keyboard; pass everything as arguments. Long output is cut in the middle. Set restart to start a fresh shell if it gets stuck.",
        schema(json!({ "type": "object", "properties": {
            "command": { "type": "string", "description": "The command to run. Several lines are run as a script." },
            "timeout": { "type": "integer", "description": "Seconds to wait before stopping it, 1 to 600. Default 120." },
            "restart": { "type": "boolean", "description": "Start a fresh shell first." },
            "background": { "type": "boolean", "description": "Run it in the background, for servers, watchers and anything that takes longer than a few minutes. Returns a job_id at once; read its output with shell_output and stop it with shell_stop. It runs in a separate shell that starts in the workspace folder." }
        } })),
    )
    .with_title(crate::t!("core.computer.tools.shell_run"))
    .with_annotations(annotations(false, true))
}

#[derive(Clone, PartialEq, Eq)]
struct Shape {
    workspace: PathBuf,
    sandbox: bool,
    network: bool,
    room: Option<super::room::Room>,
}

impl Shape {
    fn of(settings: &Settings) -> Shape {
        match &settings.room {
            Some(room) => Shape { workspace: room.work.clone(), sandbox: true, network: true, room: Some(room.clone()) },
            None => Shape { workspace: super::real_path(&settings.workspace()), sandbox: settings.mode == Mode::Workspace && super::sandbox_available(), network: settings.network, room: None },
        }
    }
}

struct Shell {
    shape: Shape,
    child: Box<dyn ChildWrapper>,
    stdin: ChildStdin,
    output: mpsc::UnboundedReceiver<Vec<u8>>,
    marker: String,
    script: PathBuf,
    seen: PathBuf,
    cwd: PathBuf,
}

impl Drop for Shell {
    fn drop(&mut self) {
        if let Some(pid) = self.child.id() {
            crate::procs::unregister(pid);
        }
        let _ = self.child.start_kill();
        let _ = std::fs::remove_file(&self.script);
    }
}

#[derive(Default)]
pub struct Shells {
    open: Mutex<HashMap<String, Arc<tokio::sync::Mutex<Option<Shell>>>>>,
}

impl Shells {
    fn slot(&self, key: &str) -> Arc<tokio::sync::Mutex<Option<Shell>>> {
        let mut open = self.open.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        Arc::clone(open.entry(key.to_string()).or_default())
    }

    pub fn close(&self, key: &str) {
        let mut open = self.open.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        open.retain(|k, _| k != key && !k.starts_with(&format!("{key}:")));
    }

    pub fn close_all(&self) {
        self.open.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
    }
}

#[cfg(not(windows))]
fn quote(path: &Path) -> String {
    format!("\"{}\"", path.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\""))
}

fn sh_word(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', "'\\''"))
}

fn ps_word(path: &Path) -> String {
    let mut out = String::from("'");
    for c in path.to_string_lossy().chars() {
        if matches!(c, '\'' | '\u{2018}' | '\u{2019}' | '\u{201a}' | '\u{201b}') {
            out.push(c);
        }
        out.push(c);
    }
    out.push('\'');
    out
}

#[cfg(not(windows))]
fn seatbelt(shape: &Shape) -> String {
    let temp = std::env::temp_dir();
    let mut profile = format!(
        "(version 1)\n(allow default)\n(deny file-write*)\n(allow file-write* (subpath {}) (subpath {}) (subpath \"/private/tmp\") (subpath \"/private/var/folders\") (literal \"/dev/null\") (literal \"/dev/zero\") (literal \"/dev/tty\") (literal \"/dev/dtracehelper\") (regex #\"^/dev/fd/\") (regex #\"^/dev/ttys\"))\n(deny appleevent-send)\n(deny lsopen)\n",
        quote(&shape.workspace),
        quote(&super::real_path(&temp))
    );
    if !shape.network {
        profile.push_str("(deny network-outbound (remote ip))\n");
    }
    profile
}

fn command_for(shape: &Shape) -> Result<tokio::process::Command, String> {
    #[cfg(windows)]
    {
        let shell = ["powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "-"];
        if let Some(room) = &shape.room {
            return Ok(super::room::windows::command(room, &shell));
        }
        let mut cmd = tokio::process::Command::new(shell[0]);
        cmd.args(&shell[1..]);
        Ok(cmd)
    }
    #[cfg(not(windows))]
    {
        let shell = ["/bin/bash", "--noprofile", "--norc"];
        if let Some(room) = &shape.room {
            return confined(room, &shell);
        }
        if !shape.sandbox {
            let mut cmd = tokio::process::Command::new(shell[0]);
            cmd.args(&shell[1..]);
            return Ok(cmd);
        }
        if cfg!(target_os = "macos") {
            let mut cmd = tokio::process::Command::new("/usr/bin/sandbox-exec");
            cmd.arg("-p").arg(seatbelt(shape)).args(shell);
            Ok(cmd)
        } else {
            let mut cmd = tokio::process::Command::new("bwrap");
            cmd.args(super::BWRAP_BASE);
            cmd.arg("--unshare-ipc");
            for dir in super::user_runtime_dirs() {
                cmd.arg("--tmpfs").arg(dir);
            }
            cmd.args(["--setenv", "DBUS_SESSION_BUS_ADDRESS", "disabled:"]);
            cmd.arg("--bind").arg(&shape.workspace).arg(&shape.workspace);
            if !shape.network {
                cmd.arg("--unshare-net");
            }
            cmd.args(shell);
            Ok(cmd)
        }
    }
}

#[cfg(not(windows))]
fn confined(room: &super::room::Room, shell: &[&str]) -> Result<tokio::process::Command, String> {
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut cmd = tokio::process::Command::new("/usr/bin/sandbox-exec");
        cmd.arg("-p").arg(super::room::seatbelt(room)).args(shell);
        cmd
    };
    #[cfg(target_os = "linux")]
    let mut cmd = super::room::linux::command(room, shell)?;
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    let mut cmd: tokio::process::Command = {
        let _ = (room, shell);
        return Err(crate::i18n::t("ai.workspace.unavailable"));
    };
    cmd.env_clear();
    for key in ["PATH", "LANG", "LC_ALL", "USER", "LOGNAME", "SHELL"] {
        if let Some(value) = std::env::var_os(key) {
            cmd.env(key, value);
        }
    }
    cmd.envs(super::room::env(room));
    Ok(cmd)
}

fn spawn(shape: &Shape, script_dir: &Path, key: &str) -> Result<Shell, String> {
    let mut cmd = command_for(shape).map_err(|e| format!("The shell could not start: {e}"))?;
    if let Some(path) = super::bundled_path() {
        cmd.env("PATH", path);
    }
    cmd.current_dir(&shape.workspace)
        .env("TERM", "dumb")
        .env("PAGER", "cat")
        .env("GIT_PAGER", "cat")
        .env("NO_COLOR", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut wrap = CommandWrap::from(cmd);
    #[cfg(unix)]
    wrap.wrap(process_wrap::tokio::ProcessGroup::leader());
    #[cfg(windows)]
    {
        wrap.wrap(process_wrap::tokio::CreationFlags(0x0800_0000));
        wrap.wrap(process_wrap::tokio::JobObject);
    }
    wrap.wrap(process_wrap::tokio::KillOnDrop);
    let mut child = wrap.spawn().map_err(|e| format!("The shell could not start: {e}"))?;
    if let Some(pid) = child.id() {
        crate::procs::register(pid);
        if let Some(room) = &shape.room {
            super::room::adopt(room, pid);
        }
    }
    let stdin = child.stdin().take().ok_or("The shell has no input.")?;
    let (tx, output) = mpsc::unbounded_channel();
    for stream in [child.stdout().take().map(|s| Box::new(s) as Box<dyn tokio::io::AsyncRead + Unpin + Send>), child.stderr().take().map(|s| Box::new(s) as Box<dyn tokio::io::AsyncRead + Unpin + Send>)].into_iter().flatten() {
        let tx = tx.clone();
        tokio::spawn(async move {
            let mut stream = stream;
            let mut buf = vec![0u8; 16 * 1024];
            while let Ok(n) = stream.read(&mut buf).await {
                if n == 0 || tx.send(buf[..n].to_vec()).is_err() {
                    break;
                }
            }
        });
    }
    std::fs::create_dir_all(script_dir).map_err(|e| e.to_string())?;
    let marker = format!("__BLACKSHARD_{}__", crate::chat::store::new_id());
    let ext = if cfg!(windows) { "ps1" } else { "sh" };
    let script = script_dir.join(format!("{}.{ext}", key.replace(':', "-")));
    let seen = match &shape.room {
        Some(room) if cfg!(target_os = "linux") => script.strip_prefix(&room.tmp).map(|inside| Path::new("/tmp").join(inside)).unwrap_or_else(|_| script.clone()),
        _ => script.clone(),
    };
    Ok(Shell { shape: shape.clone(), child, stdin, output, marker, script, seen, cwd: shape.workspace.clone() })
}

struct Ran {
    exit: Option<i64>,
    cwd: Option<String>,
    output: String,
    timed_out: bool,
    stopped: bool,
}

struct Capture {
    text: String,
    dropped: usize,
}

impl Capture {
    fn push(&mut self, piece: &str) {
        let room = KEEP_BYTES.saturating_sub(self.text.len());
        if piece.len() <= room {
            self.text.push_str(piece);
            return;
        }
        let mut end = room;
        while !piece.is_char_boundary(end) {
            end -= 1;
        }
        self.text.push_str(&piece[..end]);
        self.dropped += piece.len() - end;
    }

    fn text(self) -> String {
        if self.dropped == 0 {
            self.text
        } else {
            format!("{}\n\n[The command printed {} more bytes after the first {} MB, which weren't kept. For output this large, run it with background: true and read all of it with shell_output.]", self.text, self.dropped, KEEP_BYTES / (1024 * 1024))
        }
    }
}

async fn ended(shell: &mut Shell) -> String {
    for _ in 0..crate::rules::LOCAL.shell_exit_polls {
        if let Ok(Some(status)) = shell.child.try_wait() {
            if cfg!(windows) && status.code() == Some(super::room::windows::BUSY) {
                return crate::i18n::t("ai.workspace.busy");
            }
            break;
        }
        tokio::time::sleep(Duration::from_millis(crate::rules::LOCAL.shell_poll_ms as u64)).await;
    }
    "The shell exited.".into()
}

async fn run(shell: &mut Shell, command: &str, timeout: Duration, cancel: &tokio_util::sync::CancellationToken) -> Result<Ran, String> {
    std::fs::write(&shell.script, command).map_err(|e| e.to_string())?;
    let line = if cfg!(windows) {
        format!(". {}; $__bs = if ($?) {{ if ($LASTEXITCODE) {{ $LASTEXITCODE }} else {{ 0 }} }} else {{ 1 }}; Write-Output (\"`n{} \" + $__bs + \" \" + (Get-Location).Path)\n", ps_word(&shell.seen), shell.marker)
    } else {
        format!("source {} < /dev/null 2>&1; __bs=$?; printf '\\n%s %d %s\\n' '{}' \"$__bs\" \"$PWD\"\n", sh_word(&shell.seen), shell.marker)
    };
    shell.stdin.write_all(line.as_bytes()).await.map_err(|e| format!("The shell closed: {e}"))?;
    shell.stdin.flush().await.map_err(|e| e.to_string())?;
    let mut pending = String::new();
    let mut capture = Capture { text: String::new(), dropped: 0 };
    let deadline = tokio::time::sleep(timeout);
    tokio::pin!(deadline);
    loop {
        let chunk = tokio::select! {
            c = shell.output.recv() => c,
            _ = &mut deadline => return Ok(Ran { exit: None, cwd: None, output: capture.text(), timed_out: true, stopped: false }),
            _ = cancel.cancelled() => return Ok(Ran { exit: None, cwd: None, output: capture.text(), timed_out: false, stopped: true }),
        };
        let Some(chunk) = chunk else {
            let said: String = pending.trim().chars().rev().take(crate::rules::LOCAL.shell_tail_chars as usize).collect::<Vec<_>>().into_iter().rev().collect();
            let reason = ended(shell).await;
            return Err(if said.is_empty() { reason } else { format!("{reason} It said: {said}") });
        };
        pending.push_str(&String::from_utf8_lossy(&chunk));
        if let Some(at) = pending.find(&shell.marker) {
            let rest = &pending[at + shell.marker.len()..];
            let Some(end) = rest.find('\n') else { continue };
            capture.push(pending[..at].trim_end_matches(['\n', '\r']));
            let mut parts = rest[..end].trim().splitn(2, ' ');
            let exit = parts.next().and_then(|c| c.trim().parse().ok());
            let cwd = parts.next().map(|p| p.trim().to_string()).filter(|p| !p.is_empty());
            return Ok(Ran { exit, cwd, output: capture.text(), timed_out: false, stopped: false });
        }
        let keep = shell.marker.len() + 1;
        if pending.len() > keep * 4 {
            let mut cut = pending.len() - keep;
            while !pending.is_char_boundary(cut) {
                cut -= 1;
            }
            capture.push(&pending[..cut]);
            pending = pending[cut..].to_string();
        }
    }
}

pub async fn permit_command<R: tauri::Runtime>(ctx: &Ctx<'_, R>, settings: &Settings, tool: &str, command: &str, here: &Path) -> Result<(), String> {
    for target in super::rules::redirects(command) {
        let unknown = target.contains(['$', '`', '*', '?', '[', '%']) || (target.starts_with('~') && target != "~" && !target.starts_with("~/"));
        let path = super::expand(&target, here);
        let free = !unknown && settings.mode == Mode::Workspace && super::inside(&settings.workspace(), &path);
        if !free {
            let subject = if unknown { target.clone() } else { super::real_path(&path).to_string_lossy().into_owned() };
            ctx.permit(Scope::Write, tool, &subject, Some(here)).await?;
        }
    }
    ctx.permit(Scope::Shell, tool, command, Some(here)).await
}

pub struct Background {
    pub command: Result<tokio::process::Command, String>,
    pub workspace: PathBuf,
    pub sandboxed: bool,
}

pub fn background(settings: &Settings) -> Background {
    let shape = Shape::of(settings);
    Background { command: command_for(&shape), workspace: shape.workspace.clone(), sandboxed: shape.sandbox }
}

pub async fn call<R: tauri::Runtime>(ctx: &Ctx<'_, R>, settings: &Settings, args: &Value) -> CallToolResult {
    let command = args.get("command").and_then(Value::as_str).unwrap_or("").to_string();
    let restart = args.get("restart").and_then(Value::as_bool).unwrap_or(false);
    if command.trim().is_empty() && !restart {
        return fail("command is required.");
    }
    let timeout = Duration::from_secs(args.get("timeout").and_then(Value::as_u64).unwrap_or(DEFAULT_TIMEOUT).clamp(1, MAX_TIMEOUT));
    let shape = Shape::of(settings);
    let sandbox = shape.sandbox;
    if let Some(room) = settings.room.as_ref().filter(|r| r.full) {
        return fail(crate::tf_in!(crate::i18n::current(), "ai.workspace.full", limit = room.limit_gb));
    }
    let Some(session) = ctx.session() else { return fail("This tool only works in a conversation in the app.") };
    if args.get("background").and_then(Value::as_bool).unwrap_or(false) {
        if command.trim().is_empty() {
            return fail("command is required.");
        }
        if settings.mode != Mode::Full && !sandbox {
            if let Err(e) = permit_command(ctx, settings, NAME, &command, &shape.workspace).await {
                return fail(e);
            }
        }
        let dir = crate::chat::chat_dir(ctx.data).join("jobs");
        let root = shape.workspace.clone();
        let before = tokio::task::spawn_blocking({
            let root = root.clone();
            move || super::made::snapshot(&root)
        })
        .await
        .unwrap_or_default();
        let (data, app, origin) = (std::sync::Arc::clone(ctx.data), ctx.app.cloned(), ctx.origin());
        let done: super::jobs::Done = Box::new(move |_| {
            let found = super::made::created(&root, &before);
            super::made::note(&data, app.as_ref(), &origin, &found, "shell");
        });
        let cmd = match command_for(&shape) {
            Ok(cmd) => cmd,
            Err(e) => return fail(format!("The command could not start: {e}")),
        };
        return match ctx.machine.jobs.start(ctx.app, &ctx.data.profile_id, &session, &command, cmd, shape.workspace.clone(), dir, Some(done)) {
            Ok(job) => {
                if let (Some(room), Some(pid)) = (settings.room.as_ref(), ctx.machine.jobs.pid(&job.id)) {
                    super::room::adopt(room, pid);
                }
                if let (Some(room), Some(handle)) = (settings.room.clone(), ctx.machine.jobs.handle(&job.id)) {
                    let data = Arc::clone(ctx.data);
                    tokio::spawn(async move {
                        while handle.running() {
                            tokio::time::sleep(Duration::from_secs(crate::rules::LOCAL.shell_note_seconds as u64)).await;
                            let data = Arc::clone(&data);
                            if tokio::task::spawn_blocking(move || super::room::over(&data, room.limit_gb)).await.unwrap_or(false) {
                                handle.kill();
                                return;
                            }
                        }
                    });
                }
                ok(json!({ "job_id": job.id, "status": job.status, "cwd": job.cwd, "sandboxed": sandbox, "note": "Running in the background. Read its output with shell_output (use wait to wait for it) and stop it with shell_stop." }))
            }
            Err(e) => fail(e),
        };
    }
    let key = ctx.caller.lane().map(|lane| format!("{session}:{lane}")).unwrap_or_else(|| session.to_string());
    let slot = ctx.machine.shells.slot(&key);
    let mut guard = slot.lock().await;
    let here = guard.as_ref().filter(|s| s.shape == shape && !restart).map(|s| s.cwd.clone()).unwrap_or_else(|| shape.workspace.clone());
    if !command.trim().is_empty() && settings.mode != Mode::Full && !sandbox {
        if let Err(e) = permit_command(ctx, settings, NAME, &command, &here).await {
            return fail(e);
        }
    }
    if restart || guard.as_ref().map(|s| s.shape != shape).unwrap_or(true) {
        *guard = None;
        let dir = match &shape.room {
            Some(room) => room.tmp.join(".shell"),
            None => crate::chat::chat_dir(ctx.data).join("shell"),
        };
        match spawn(&shape, &dir, &key) {
            Ok(s) => *guard = Some(s),
            Err(e) => return fail(e),
        }
        if command.trim().is_empty() {
            return ok(json!({ "restarted": true, "cwd": shape.workspace }));
        }
    }
    let Some(shell) = guard.as_mut() else { return fail("The shell could not start.") };
    let outer = ctx.cancel();
    let cancel = tokio_util::sync::CancellationToken::new();
    let filled = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let watcher = {
        let (cancel, filled, room, data) = (cancel.clone(), Arc::clone(&filled), settings.room.clone(), Arc::clone(ctx.data));
        tokio::spawn(async move {
            let full = async {
                let Some(room) = room else { return std::future::pending::<()>().await };
                loop {
                    tokio::time::sleep(Duration::from_secs(crate::rules::LOCAL.shell_note_seconds as u64)).await;
                    let data = Arc::clone(&data);
                    if tokio::task::spawn_blocking(move || super::room::over(&data, room.limit_gb)).await.unwrap_or(false) {
                        return;
                    }
                }
            };
            tokio::select! {
                _ = outer.cancelled() => {}
                _ = full => filled.store(true, std::sync::atomic::Ordering::SeqCst),
            }
            cancel.cancel();
        })
    };
    let root = shape.workspace.clone();
    let before = tokio::task::spawn_blocking({
        let root = root.clone();
        move || super::made::snapshot(&root)
    })
    .await
    .unwrap_or_default();
    let ran = run(shell, &command, timeout, &cancel).await;
    watcher.abort();
    let ran = match ran {
        Ok(r) => r,
        Err(e) => {
            *guard = None;
            return fail(format!("{e} A fresh shell starts with the next command, back in the workspace folder."));
        }
    };
    if ran.timed_out || ran.stopped {
        *guard = None;
    } else if let (Some(shell), Some(cwd)) = (guard.as_mut(), ran.cwd.as_deref()) {
        shell.cwd = PathBuf::from(cwd);
    }
    drop(guard);
    if let Ok(found) = tokio::task::spawn_blocking(move || super::made::created(&root, &before)).await {
        ctx.made(&found, "shell");
    }
    let mut result = json!({ "exit_code": ran.exit, "output": ran.output, "cwd": ran.cwd, "sandboxed": sandbox });
    if ran.timed_out {
        result["note"] = json!(format!("Stopped after {} seconds. The shell was restarted in the workspace folder, so earlier directory changes and variables are gone. Give a longer timeout or run it with background: true.", timeout.as_secs()));
    }
    if ran.stopped && filled.load(std::sync::atomic::Ordering::SeqCst) {
        let limit = settings.room.as_ref().map(|r| r.limit_gb).unwrap_or_default();
        return fail(crate::tf_in!(crate::i18n::current(), "ai.workspace.stopped_full", limit = limit));
    }
    if ran.stopped {
        return fail("The person stopped the conversation; the command was stopped.");
    }
    if sandbox && ran.exit.unwrap_or(0) != 0 && (ran.output.contains("Operation not permitted") || ran.output.contains("Read-only file system")) {
        result["note"] = json!("The shell may only change files inside the workspace folder and the temporary folder. Work there, or ask the person to give you full access in the settings.");
    }
    if settings.room.is_some() && !cfg!(target_os = "linux") && ran.exit.unwrap_or(0) != 0 && local_refused(&ran.output) {
        result["note"] = json!(LOCAL_NOTE);
    }
    ok(result)
}

const LOCAL_NOTE: &str = "Inside the workspace, connections to localhost go through its proxy and reach only servers this workspace started; every other local port is closed. Use a client that follows the proxy settings already set here (curl, Python, Node's http and fetch, pip, npm, git); a direct socket connection to localhost is refused.";

fn local_refused(output: &str) -> bool {
    let denied = output.contains("EPERM") || output.contains("Operation not permitted") || output.contains("forbidden by its access permissions") || output.contains("10013");
    denied && ["127.0.0.1", "localhost", "::1", "[::1]"].iter().any(|host| output.contains(host))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn a_refused_local_connection_is_told_apart_from_a_refused_file_write() {
        assert!(local_refused("Error: connect EPERM 127.0.0.1:54321"));
        assert!(local_refused("curl: (7) Failed to connect to localhost port 3000: Operation not permitted"));
        assert!(!local_refused("touch: /etc/x: Operation not permitted"));
        assert!(!local_refused("curl: (7) Failed to connect to 127.0.0.1 port 9: Connection refused"));
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[tokio::test(flavor = "multi_thread")]
    #[ignore = "reaches the internet"]
    async fn a_specter_room_reaches_the_internet_and_package_registries_through_the_proxy() {
        let root = crate::testing::TempDir::new("room-net");
        let (work, tmp) = (root.join("files"), root.join("tmp"));
        for dir in [&work, &tmp] {
            std::fs::create_dir_all(dir).unwrap();
        }
        #[cfg(target_os = "macos")]
        let (port, socket) = (super::super::proxy::room_port(root.path()).unwrap(), None);
        #[cfg(target_os = "linux")]
        let (port, socket) = (super::super::room::RELAY_PORT, Some(super::super::proxy::socket().await.unwrap()));
        let room = super::super::room::Room { work: super::super::real_path(&work), tmp: super::super::real_path(&tmp), proxy: port, socket, full: false, limit_gb: 20 };
        let shape = Shape { workspace: room.work.clone(), sandbox: true, network: true, room: Some(room.clone()) };
        let mut shell = spawn(&shape, &room.tmp.join(".shell"), "net").unwrap();
        let cancel = tokio_util::sync::CancellationToken::new();
        let jobs = super::super::jobs::Jobs::default();
        let job = jobs.start(None::<&tauri::AppHandle<tauri::test::MockRuntime>>, "p", "s", "curl -s -o /dev/null -w '%{http_code}' --max-time 20 https://example.com/", command_for(&shape).unwrap(), room.work.clone(), room.tmp.join("jobs"), None).unwrap();
        for _ in 0..300 {
            if jobs.view(&job.id).is_some_and(|v| v.status != "running") {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        assert_eq!(std::fs::read_to_string(room.tmp.join("jobs").join(format!("{}.log", job.id))).unwrap().trim(), "200", "a background command reaches the internet through the proxy");
        for (cmd, expect) in [
            ("curl -s -o /dev/null -w '%{http_code}' --max-time 20 https://example.com/", "200"),
            ("curl -s -o /dev/null -w '%{http_code}' --max-time 20 http://example.com/", "200"),
            ("git ls-remote https://github.com/octocat/Hello-World.git HEAD >/dev/null && echo ok", "ok"),
            ("python3 -m pip download --no-deps --quiet -d dl six==1.16.0 >/dev/null 2>&1 && echo ok", "ok"),
            ("npm view left-pad version --silent >/dev/null 2>&1 && echo ok", "ok"),
        ] {
            let ran = run(&mut shell, cmd, Duration::from_secs(120), &cancel).await.unwrap();
            assert_eq!(ran.output.trim(), expect, "{cmd}: {}", ran.output);
        }
    }

    #[test]
    fn script_paths_are_quoted_so_neither_shell_expands_them() {
        assert_eq!(sh_word(Path::new("/a b/O'Brien/$(x)`y`")), "'/a b/O'\\''Brien/$(x)`y`'");
        assert_eq!(ps_word(Path::new("C:\\Users\\O'Brien\\a\u{2019}b $x")), "'C:\\Users\\O''Brien\\a\u{2019}\u{2019}b $x'");
    }

    mod integration {
        use super::*;

        #[tokio::test(flavor = "multi_thread")]
        async fn a_script_folder_with_quotes_and_dollar_signs_is_never_run_as_a_command() {
            let root = crate::testing::TempDir::new("shell-quote");
            let workspace = root.join("ws");
            std::fs::create_dir_all(&workspace).unwrap();
            let scripts = root.join("O'Brien $(touch pwned) `touch pwned2` \"q\"");
            let shape = Shape { workspace: super::super::super::real_path(&workspace), sandbox: false, network: false, room: None };
            let mut shell = spawn(&shape, &scripts, "k").unwrap();
            let cancel = tokio_util::sync::CancellationToken::new();
            let ran = run(&mut shell, "echo ok", Duration::from_secs(20), &cancel).await.unwrap();
            assert_eq!((ran.output.as_str(), ran.exit), ("ok", Some(0)));
            assert!(!workspace.join("pwned").exists() && !workspace.join("pwned2").exists(), "the folder name is not executed");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_shell_keeps_its_state_returns_exit_codes_and_respects_the_sandbox() {
            let root = crate::testing::TempDir::new("shell");
            let workspace = root.join("ws");
            std::fs::create_dir_all(&workspace).unwrap();
            let shape = Shape { workspace: super::super::super::real_path(&workspace), sandbox: super::super::super::sandbox_available(), network: false, room: None };
            let mut shell = spawn(&shape, &root.join("scripts"), "k").unwrap();
            let cancel = tokio_util::sync::CancellationToken::new();
            let wait = Duration::from_secs(20);
            let first = run(&mut shell, "mkdir -p alt && cd alt && echo merhaba > a.txt && export BS_X=42", wait, &cancel).await.unwrap();
            assert_eq!(first.exit, Some(0), "{}", first.output);
            let second = run(&mut shell, "cat a.txt; echo $BS_X; false", wait, &cancel).await.unwrap();
            assert_eq!((second.output.as_str(), second.exit), ("merhaba\n42", Some(1)));
            assert!(second.cwd.unwrap().ends_with("ws/alt"));
            let multi = run(&mut shell, "for i in 1 2 3; do\n  echo $i\ndone", wait, &cancel).await.unwrap();
            assert_eq!(multi.output, "1\n2\n3");
            let slow = run(&mut shell, "sleep 5", Duration::from_millis(300), &cancel).await.unwrap();
            assert!(slow.timed_out);
            if shape.sandbox {
                let mut fresh = spawn(&shape, &root.join("scripts"), "k2").unwrap();
                let outside = dirs::home_dir().unwrap().join(format!("bs-sandbox-{}.txt", std::process::id()));
                let denied = run(&mut fresh, &format!("echo x > '{}'", outside.display()), wait, &cancel).await.unwrap();
                assert_ne!(denied.exit, Some(0));
                assert!(!outside.exists(), "the sandbox keeps writes inside the workspace");
                let escape = if cfg!(target_os = "macos") { "open -g -j /tmp" } else { "test -S \"${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/bus\"" };
                let blocked = run(&mut fresh, escape, wait, &cancel).await.unwrap();
                assert_ne!(blocked.exit, Some(0), "the sandboxed shell can't hand work to apps or services outside it: {}", blocked.output);
            }
        }

        #[cfg(target_os = "macos")]
        #[tokio::test(flavor = "multi_thread")]
        async fn a_specter_room_reads_and_writes_only_its_own_folders_and_reaches_out_only_through_the_proxy() {
            let root = crate::testing::TempDir::new("room");
            let (work, tmp, other) = (root.join("a/files"), root.join("a/tmp"), root.join("b/files"));
            for dir in [&work, &tmp, &other] {
                std::fs::create_dir_all(dir).unwrap();
            }
            std::fs::write(other.join("secret.txt"), "gizli").unwrap();
            let port = super::super::super::proxy::room_port(&root.join("a")).unwrap();
            let room = super::super::super::room::Room { work: super::super::super::real_path(&work), tmp: super::super::super::real_path(&tmp), proxy: port, socket: None, full: false, limit_gb: 20 };
            let shape = Shape { workspace: room.work.clone(), sandbox: true, network: true, room: Some(room.clone()) };
            let mut shell = spawn(&shape, &room.tmp.join(".shell"), "room").unwrap();
            let cancel = tokio_util::sync::CancellationToken::new();
            let wait = Duration::from_secs(30);
            let own = run(&mut shell, "echo merhaba > mine.txt && cat mine.txt && echo x > $TMPDIR/t && cat $TMPDIR/t", wait, &cancel).await.unwrap();
            assert_eq!((own.exit, own.output.as_str()), (Some(0), "merhaba\nx"), "its own folders work");
            let sibling = run(&mut shell, &format!("cat '{}'", super::super::super::real_path(&other.join("secret.txt")).display()), wait, &cancel).await.unwrap();
            assert_ne!(sibling.exit, Some(0), "another conversation's folder is invisible: {}", sibling.output);
            let home = dirs::home_dir().unwrap();
            let listing = run(&mut shell, &format!("ls '{}'", home.display()), wait, &cancel).await.unwrap();
            assert_ne!(listing.exit, Some(0), "the owner's home is invisible: {}", listing.output);
            let elsewhere = run(&mut shell, "ls '/Library/Application Support' >/dev/null 2>&1 && echo seen || echo hidden; ls /usr/bin >/dev/null && echo system", wait, &cancel).await.unwrap();
            assert_eq!(elsewhere.output, "hidden\nsystem", "only the system folders and the room can be read");
            let outside = run(&mut shell, &format!("echo x > '{}'", super::super::super::real_path(&other).join("new.txt").display()), wait, &cancel).await.unwrap();
            assert!(outside.exit != Some(0) && !other.join("new.txt").exists(), "nothing is written outside");
            let local = run(&mut shell, "curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://192.168.1.1/", wait, &cancel).await.unwrap();
            assert_eq!(local.output.trim(), "403", "the proxy refuses the local network");
            let through = run(&mut shell, "curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://127.0.0.1:9/", wait, &cancel).await.unwrap();
            assert_eq!(through.output.trim(), "403", "the proxy refuses the owner's localhost");
            let around = run(&mut shell, "curl -s -o /dev/null -w '%{http_code}' --max-time 5 --noproxy '*' http://127.0.0.1:9/", wait, &cancel).await.unwrap();
            assert_eq!(around.output.trim(), "000", "and localhost can't be reached around it");
            let direct = run(&mut shell, "curl -s --noproxy '*' --max-time 5 https://1.1.1.1/ >/dev/null; echo $?", wait, &cancel).await.unwrap();
            assert_ne!(direct.output.trim(), "0", "nothing goes out except through the proxy");
        }

        fn serve(name: &str, bind: &str) -> String {
            format!("python3 -u -m http.server 0 --bind {bind} > {name}.log 2>&1 & for i in $(seq 100); do p=$(sed -n 's/.*port \\([0-9]*\\).*/\\1/p' {name}.log); [ -n \"$p\" ] && break; sleep 0.1; done; echo $p")
        }

        fn status(port: &str, extra: &str) -> String {
            format!("curl -s -o /dev/null -w '%{{http_code}}' --max-time 10 {extra} http://127.0.0.1:{port}/")
        }

        fn lan_ip() -> Option<std::net::IpAddr> {
            let probe = std::net::UdpSocket::bind(("0.0.0.0", 0)).ok()?;
            probe.connect(("192.0.2.1", 9)).ok()?;
            let ip = probe.local_addr().ok()?.ip();
            (!ip.is_loopback() && !ip.is_unspecified()).then_some(ip)
        }

        #[cfg(target_os = "macos")]
        fn mac_room(root: &std::path::Path, name: &str) -> super::super::super::room::Room {
            let (work, tmp) = (root.join(name).join("files"), root.join(name).join("tmp"));
            for dir in [&work, &tmp] {
                std::fs::create_dir_all(dir).unwrap();
            }
            let proxy = super::super::super::proxy::room_port(&root.join(name)).unwrap();
            super::super::super::room::Room { work: super::super::super::real_path(&work), tmp: super::super::super::real_path(&tmp), proxy, socket: None, full: false, limit_gb: 20 }
        }

        #[cfg(target_os = "macos")]
        #[tokio::test(flavor = "multi_thread")]
        async fn a_specter_room_reaches_the_servers_its_own_processes_listen_on_and_no_other_local_port() {
            let root = crate::testing::TempDir::new("room-ports");
            let (a, b) = (mac_room(root.path(), "a"), mac_room(root.path(), "b"));
            let shape = |room: &super::super::super::room::Room| Shape { workspace: room.work.clone(), sandbox: true, network: true, room: Some(room.clone()) };
            let mut first = spawn(&shape(&a), &a.tmp.join(".shell"), "one").unwrap();
            let mut second = spawn(&shape(&a), &a.tmp.join(".shell"), "two").unwrap();
            let mut other = spawn(&shape(&b), &b.tmp.join(".shell"), "other").unwrap();
            let cancel = tokio_util::sync::CancellationToken::new();
            let wait = Duration::from_secs(60);
            let owner = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
            let owner_port = owner.local_addr().unwrap().port().to_string();

            let own = run(&mut first, &serve("own", "127.0.0.1"), wait, &cancel).await.unwrap();
            let port = own.output.trim().to_string();
            assert!(port.parse::<u16>().is_ok(), "the room starts a server on 127.0.0.1: {}", own.output);
            let reached = run(&mut first, &status(&port, ""), wait, &cancel).await.unwrap();
            assert_eq!(reached.output.trim(), "200", "the room reaches its own server");
            let named = run(&mut first, &format!("curl -s -o /dev/null -w '%{{http_code}}' --max-time 10 http://localhost:{port}/"), wait, &cancel).await.unwrap();
            assert_eq!(named.output.trim(), "200", "by name too");
            let sibling = run(&mut second, &status(&port, ""), wait, &cancel).await.unwrap();
            assert_eq!(sibling.output.trim(), "200", "and from another shell of the same room");
            let direct = run(&mut first, &status(&port, "--noproxy '*'"), wait, &cancel).await.unwrap();
            assert_eq!(direct.output.trim(), "000", "the kernel still closes every direct local connection; the proxy is the only way");

            let held = run(&mut first, &status(&owner_port, ""), wait, &cancel).await.unwrap();
            assert_eq!(held.output.trim(), "403", "a port held outside the room is refused");
            let said = run(&mut first, &format!("curl -s --max-time 10 http://127.0.0.1:{owner_port}/"), wait, &cancel).await.unwrap();
            assert_eq!(said.output.trim(), super::super::super::proxy::Refusal::Port.text(), "with a plain reason");
            let around = run(&mut first, &status(&owner_port, "--noproxy '*'"), wait, &cancel).await.unwrap();
            assert_eq!(around.output.trim(), "000", "and can't be reached around the proxy");
            owner.set_nonblocking(true).unwrap();
            assert!(owner.accept().is_err(), "the owner's service never saw a connection");

            let stranger = run(&mut other, &status(&port, ""), wait, &cancel).await.unwrap();
            assert_eq!(stranger.output.trim(), "403", "another room can't reach the first room's server");
            let stranger_direct = run(&mut other, &status(&port, "--noproxy '*'"), wait, &cancel).await.unwrap();
            assert_eq!(stranger_direct.output.trim(), "000", "not even directly");

            let wide = run(&mut first, &serve("wide", "0.0.0.0"), wait, &cancel).await.unwrap();
            let wide_port = wide.output.trim().to_string();
            assert!(wide_port.parse::<u16>().is_ok(), "{}", wide.output);
            let inside = run(&mut first, &status(&wide_port, ""), wait, &cancel).await.unwrap();
            assert_eq!(inside.output.trim(), "200", "a server on every address is the room's own on loopback");
            let across = run(&mut other, &status(&wide_port, ""), wait, &cancel).await.unwrap();
            assert_eq!(across.output.trim(), "403", "and stays closed to another room");
            if let Some(ip) = lan_ip() {
                let lan = run(&mut first, &format!("curl -s -o /dev/null -w '%{{http_code}}' --max-time 10 http://{ip}:{wide_port}/"), wait, &cancel).await.unwrap();
                assert_eq!(lan.output.trim(), "403", "the own-port rule covers loopback only; the computer's network address stays the local network");
            }

            let taken = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
            let taken_port = taken.local_addr().unwrap().port();
            let shadow = run(&mut first, &format!("python3 -u -m http.server {taken_port} --bind 0.0.0.0 > shadow.log 2>&1 & for i in $(seq 100); do grep -q Serving shadow.log && break; sleep 0.1; done; cat shadow.log"), wait, &cancel).await.unwrap();
            assert!(shadow.output.contains("Serving"), "the room listens on every address of a port the owner holds on 127.0.0.1: {}", shadow.output);
            let landed = run(&mut first, &status(&taken_port.to_string(), ""), wait, &cancel).await.unwrap();
            assert_eq!(landed.output.trim(), "403", "a connection the kernel hands to the owner's more specific listener is dropped");
            taken.set_nonblocking(true).unwrap();
            let (mut stream, _) = taken.accept().expect("the proxy's connection waits in the owner's queue");
            stream.set_nonblocking(false).unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            let mut buf = [0u8; 64];
            assert_eq!(std::io::Read::read(&mut stream, &mut buf).unwrap_or(0), 0, "and closed before a single byte reached it");

            if std::process::Command::new("node").arg("--version").output().is_ok_and(|o| o.status.success()) {
                let script = "const h=require('http');const s=h.createServer((q,r)=>r.end('own')).listen(0,()=>{h.get('http://127.0.0.1:'+s.address().port+'/',res=>{let d='';res.on('data',c=>d+=c);res.on('end',()=>{console.log(d);s.close()})}).on('error',e=>{console.log(e.code);s.close()})})";
                let node = run(&mut first, &format!("node -e \"{script}\""), wait, &cancel).await.unwrap();
                assert_eq!(node.output.trim(), "own", "a Node test that starts its app on a free port and calls it works");
            }
        }

        #[cfg(target_os = "linux")]
        #[tokio::test(flavor = "multi_thread")]
        async fn on_linux_a_specter_room_reaches_the_servers_it_starts_and_no_other_local_port() {
            let root = crate::testing::TempDir::new("room-ports");
            assert!(super::super::super::room::available(), "bubblewrap and the relay must be available on Linux");
            let socket = super::super::super::proxy::socket().await.unwrap();
            let room_at = |name: &str| {
                let (work, tmp) = (root.join(name).join("files"), root.join(name).join("tmp"));
                for dir in [&work, &tmp] {
                    std::fs::create_dir_all(dir).unwrap();
                }
                super::super::super::room::Room { work: super::super::super::real_path(&work), tmp: super::super::super::real_path(&tmp), proxy: super::super::super::room::RELAY_PORT, socket: Some(socket.clone()), full: false, limit_gb: 20 }
            };
            let (a, b) = (room_at("a"), room_at("b"));
            let shape = |room: &super::super::super::room::Room| Shape { workspace: room.work.clone(), sandbox: true, network: true, room: Some(room.clone()) };
            let mut first = spawn(&shape(&a), &a.tmp.join(".shell"), "one").unwrap();
            let mut other = spawn(&shape(&b), &b.tmp.join(".shell"), "other").unwrap();
            let cancel = tokio_util::sync::CancellationToken::new();
            let wait = Duration::from_secs(60);
            let owner = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
            let owner_port = owner.local_addr().unwrap().port().to_string();

            let own = run(&mut first, &serve("own", "127.0.0.1"), wait, &cancel).await.unwrap();
            let port = own.output.trim().to_string();
            assert!(port.parse::<u16>().is_ok(), "the room starts a server on 127.0.0.1: {}", own.output);
            let reached = run(&mut first, &status(&port, ""), wait, &cancel).await.unwrap();
            assert_eq!(reached.output.trim(), "200", "the room reaches its own server");
            let held = run(&mut first, &status(&owner_port, ""), wait, &cancel).await.unwrap();
            assert_eq!(held.output.trim(), "000", "a port held outside the room doesn't exist in the room's network");
            let through = run(&mut first, &status(&owner_port, "--noproxy '' --proxy $HTTP_PROXY"), wait, &cancel).await.unwrap();
            assert_eq!(through.output.trim(), "403", "and the proxy refuses it");
            owner.set_nonblocking(true).unwrap();
            assert!(owner.accept().is_err(), "the owner's service never saw a connection");
            let stranger = run(&mut other, &status(&port, ""), wait, &cancel).await.unwrap();
            assert_eq!(stranger.output.trim(), "000", "another room can't reach the first room's server");

            let wide = run(&mut first, &serve("wide", "0.0.0.0"), wait, &cancel).await.unwrap();
            let wide_port: u16 = wide.output.trim().parse().unwrap_or_else(|_| panic!("{}", wide.output));
            let inside = run(&mut first, &status(&wide_port.to_string(), ""), wait, &cancel).await.unwrap();
            assert_eq!(inside.output.trim(), "200", "a server on every address is the room's own");
            let across = run(&mut other, &status(&wide_port.to_string(), ""), wait, &cancel).await.unwrap();
            assert_eq!(across.output.trim(), "000", "and stays closed to another room");
            assert!(std::net::TcpStream::connect_timeout(&std::net::SocketAddr::from(([127, 0, 0, 1], wide_port)), Duration::from_secs(2)).is_err(), "and to the computer outside the room");
            if let Some(ip) = lan_ip() {
                assert!(std::net::TcpStream::connect_timeout(&std::net::SocketAddr::new(ip, wide_port), Duration::from_secs(2)).is_err(), "and to the network");
            }

            let mut second = spawn(&shape(&a), &a.tmp.join(".shell"), "two").unwrap();
            let sibling = run(&mut second, &status(&port, ""), wait, &cancel).await.unwrap();
            assert_eq!(sibling.output.trim(), "200", "another shell of the same room reaches it, as a helper's shell does");
            let six = run(&mut first, &serve("six", "::1"), wait, &cancel).await.unwrap();
            let six_port = six.output.trim().to_string();
            assert!(six_port.parse::<u16>().is_ok(), "{}", six.output);
            let over_six = run(&mut second, &format!("curl -s -o /dev/null -w '%{{http_code}}' --max-time 10 --noproxy '*' 'http://[::1]:{six_port}/'"), wait, &cancel).await.unwrap();
            assert_eq!(over_six.output.trim(), "200", "and over ::1 too");

            let jobs = super::super::super::jobs::Jobs::default();
            let logs = a.tmp.join("jobs");
            let start = |jobs: &super::super::super::jobs::Jobs, command: &str| jobs.start(None::<&tauri::AppHandle<tauri::test::MockRuntime>>, "p", "s", command, command_for(&shape(&a)).unwrap(), a.work.clone(), logs.clone(), None).unwrap();
            let server = start(&jobs, "python3 -u -m http.server 0 --bind 127.0.0.1");
            let mut job_port = String::new();
            for _ in 0..100 {
                let said = std::fs::read_to_string(logs.join(format!("{}.log", server.id))).unwrap_or_default();
                if let Some(found) = said.split("port ").nth(1).and_then(|rest| rest.split(|c: char| !c.is_ascii_digit()).next()).filter(|p| !p.is_empty()) {
                    job_port = found.to_string();
                    break;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            assert!(job_port.parse::<u16>().is_ok(), "the background command starts a server");
            let from_shell = run(&mut first, &status(&job_port, ""), wait, &cancel).await.unwrap();
            assert_eq!(from_shell.output.trim(), "200", "a server started as a background command is reachable from the room's shell");
            let from_stranger = run(&mut other, &status(&job_port, ""), wait, &cancel).await.unwrap();
            assert_eq!(from_stranger.output.trim(), "000", "but not from another room");
            let client = start(&jobs, &status(&port, ""));
            for _ in 0..200 {
                if jobs.view(&client.id).is_some_and(|v| v.status != "running") {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            assert_eq!(std::fs::read_to_string(logs.join(format!("{}.log", client.id))).unwrap().trim(), "200", "and a background command reaches the shell's server");

            let holder = super::super::super::room::linux::holder_pid(&a.work).expect("the room has one network holder");
            assert!(unsafe { libc::kill(holder as i32, libc::SIGKILL) } == 0);
            let mut revived = None;
            for _ in 0..100 {
                tokio::time::sleep(Duration::from_millis(100)).await;
                revived = super::super::super::room::linux::holder_pid(&a.work).filter(|p| *p != holder);
                if revived.is_some() {
                    break;
                }
            }
            assert!(revived.is_some(), "a holder that dies is started again");
            let kept = run(&mut first, &status(&job_port, ""), wait, &cancel).await.unwrap();
            assert_eq!(kept.output.trim(), "200", "in the same network, so the room's servers are still there");
            let carried = run(&mut first, &status(&owner_port, "--noproxy '' --proxy $HTTP_PROXY"), wait, &cancel).await.unwrap();
            assert_eq!(carried.output.trim(), "403", "and the relay to the proxy works again");

            super::super::super::room::linux::release(&a.work);
            assert!(super::super::super::room::linux::holder_pid(&a.work).is_none(), "a deleted room's network is let go");
            assert!(!std::path::Path::new(&format!("/proc/{}", revived.unwrap())).exists(), "and its holder is gone");
            let mut fresh = spawn(&shape(&a), &a.tmp.join(".shell"), "fresh").unwrap();
            let after = run(&mut fresh, &status(&job_port, ""), wait, &cancel).await.unwrap();
            assert_eq!(after.output.trim(), "000", "a room opened again starts with a network of its own");
            jobs.close_all();
        }

        #[cfg(target_os = "linux")]
        #[tokio::test(flavor = "multi_thread")]
        async fn on_linux_a_room_opened_through_the_app_shares_one_network_and_lets_it_go_when_the_room_is_deleted() {
            let root = crate::testing::TempDir::new("room-life");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let room = super::super::super::room::open(&data, "oda-1").await.unwrap();
            let shape = Shape { workspace: room.work.clone(), sandbox: true, network: true, room: Some(room.clone()) };
            let mut one = spawn(&shape, &room.tmp.join(".shell"), "one").unwrap();
            let again = super::super::super::room::open(&data, "oda-1").await.unwrap();
            let mut two = spawn(&Shape { workspace: again.work.clone(), sandbox: true, network: true, room: Some(again.clone()) }, &again.tmp.join(".shell"), "two").unwrap();
            let cancel = tokio_util::sync::CancellationToken::new();
            let wait = Duration::from_secs(60);
            let net = "readlink /proc/self/ns/net";
            let (first, second) = (run(&mut one, net, wait, &cancel).await.unwrap().output, run(&mut two, net, wait, &cancel).await.unwrap().output);
            assert!(first.starts_with("net:[") && first == second, "every command of a room shares its network: {first} {second}");
            let own = std::fs::read_link("/proc/self/ns/net").unwrap().to_string_lossy().into_owned();
            assert_ne!(first, own, "and it isn't the computer's");
            let started = run(&mut one, &serve("own", "127.0.0.1"), wait, &cancel).await.unwrap();
            let port = started.output.trim().to_string();
            assert_eq!(run(&mut two, &status(&port, ""), wait, &cancel).await.unwrap().output.trim(), "200");
            let holder = super::super::super::room::linux::holder_pid(&room.work).unwrap();
            drop((one, two));
            super::super::super::room::remove(&data, "oda-1");
            assert!(super::super::super::room::linux::holder_pid(&room.work).is_none() && !std::path::Path::new(&format!("/proc/{holder}")).exists(), "deleting the conversation stops its network holder");
            let back = super::super::super::room::open(&data, "oda-1").await.unwrap();
            let mut three = spawn(&Shape { workspace: back.work.clone(), sandbox: true, network: true, room: Some(back.clone()) }, &back.tmp.join(".shell"), "three").unwrap();
            assert_ne!(run(&mut three, net, wait, &cancel).await.unwrap().output, first, "a room made again gets a new network");
            drop(three);
            super::super::super::room::close_all(&data);
            assert!(super::super::super::room::linux::holder_pid(&back.work).is_none(), "and closing the profile lets every room's network go");
        }

        #[cfg(target_os = "linux")]
        #[tokio::test(flavor = "multi_thread")]
        async fn on_linux_a_specter_room_reads_and_writes_only_its_own_folders_and_reaches_out_only_through_the_proxy() {
            let root = crate::testing::TempDir::new("room");
            let (work, tmp, other) = (root.join("a/files"), root.join("a/tmp"), root.join("b/files"));
            for dir in [&work, &tmp, &other] {
                std::fs::create_dir_all(dir).unwrap();
            }
            std::fs::write(other.join("secret.txt"), "gizli").unwrap();
            assert!(super::super::super::room::available(), "bubblewrap and the relay must be available on Linux");
            let socket = super::super::super::proxy::socket().await.unwrap();
            let room = super::super::super::room::Room { work: super::super::super::real_path(&work), tmp: super::super::super::real_path(&tmp), proxy: super::super::super::room::RELAY_PORT, socket: Some(socket), full: false, limit_gb: 20 };
            let shape = Shape { workspace: room.work.clone(), sandbox: true, network: true, room: Some(room.clone()) };
            let mut shell = spawn(&shape, &room.tmp.join(".shell"), "room").unwrap();
            let cancel = tokio_util::sync::CancellationToken::new();
            let wait = Duration::from_secs(30);
            let own = run(&mut shell, "echo merhaba > mine.txt && cat mine.txt && echo x > /tmp/t && cat /tmp/t", wait, &cancel).await.unwrap();
            assert_eq!((own.exit, own.output.as_str()), (Some(0), "merhaba\nx"), "its own folders work");
            let sibling = run(&mut shell, &format!("cat '{}'", super::super::super::real_path(&other.join("secret.txt")).display()), wait, &cancel).await.unwrap();
            assert_ne!(sibling.exit, Some(0), "another conversation's folder is invisible: {}", sibling.output);
            let home = super::super::super::real_path(&dirs::home_dir().unwrap());
            let listing = run(&mut shell, &format!("ls -A '{}'", home.display()), wait, &cancel).await.unwrap();
            match room.work.strip_prefix(&home).ok().and_then(|rest| rest.components().next()) {
                Some(way) => assert_eq!((listing.exit, listing.output.trim()), (Some(0), way.as_os_str().to_string_lossy().as_ref()), "the owner's home shows only the folder on the way to the room"),
                None => assert_ne!(listing.exit, Some(0), "the owner's home is invisible: {}", listing.output),
            }
            let outside = run(&mut shell, &format!("echo x > '{}'", super::super::super::real_path(&other).join("new.txt").display()), wait, &cancel).await.unwrap();
            assert!(outside.exit != Some(0) && !other.join("new.txt").exists(), "nothing is written outside");
            let local = run(&mut shell, "curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://192.168.1.1/", wait, &cancel).await.unwrap();
            assert_eq!(local.output.trim(), "403", "the proxy refuses the local network");
            let through = run(&mut shell, "curl -s -o /dev/null -w '%{http_code}' --max-time 10 --noproxy '' --proxy $HTTP_PROXY http://127.0.0.1:9/", wait, &cancel).await.unwrap();
            assert_eq!(through.output.trim(), "403", "the proxy refuses the owner's localhost");
            let around = run(&mut shell, "curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:9/", wait, &cancel).await.unwrap();
            assert_eq!(around.output.trim(), "000", "localhost inside the room is the room's own, not the owner's");
            let direct = run(&mut shell, "curl -s --noproxy '*' --max-time 5 https://1.1.1.1/ >/dev/null; echo $?", wait, &cancel).await.unwrap();
            assert_ne!(direct.output.trim(), "0", "nothing goes out except through the proxy");
        }
    }
}

#[cfg(all(test, windows))]
mod windows_tests {
    use super::*;

    fn winbox() -> std::path::PathBuf {
        let built = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../crates/winbox/target/debug/blackshard-winbox.exe");
        assert!(built.is_file(), "build crates/winbox first: {}", built.display());
        let beside = std::env::current_exe().unwrap().parent().unwrap().join("blackshard-winbox.exe");
        std::fs::copy(&built, &beside).unwrap();
        beside
    }

    #[tokio::test(flavor = "multi_thread")]
    #[ignore = "creates Windows users and filters; run as administrator on a test machine"]
    async fn on_windows_a_specter_room_reads_and_writes_only_its_own_folders_and_reaches_out_only_through_the_proxy() {
        let winbox = winbox();
        let root = std::path::PathBuf::from(std::env::var("LOCALAPPDATA").unwrap()).join(format!("bs-room-{}", std::process::id()));
        let (work, tmp, other) = (root.join("a/files"), root.join("a/tmp"), root.join("b/files"));
        for dir in [&work, &tmp, &other, &tmp.join("AppData/Roaming"), &tmp.join("AppData/Local")] {
            std::fs::create_dir_all(dir).unwrap();
        }
        std::fs::write(other.join("secret.txt"), "gizli").unwrap();
        super::super::room::windows::configure(&root);
        let store = super::super::room::windows::store().unwrap();
        let set = std::process::Command::new(&winbox).arg("setup").arg(&store).args(["2", "0"]).output().unwrap();
        assert!(set.status.success(), "{}", String::from_utf8_lossy(&set.stderr));
        super::super::room::windows::recheck();
        assert!(super::super::room::available(), "the sandbox is ready after setup");
        let port = super::super::proxy::port().await.unwrap();
        assert_eq!(Some(port), super::super::room::windows::port(), "the proxy listens where the filters let the room reach");
        let room = super::super::room::Room { work: work.clone(), tmp: tmp.clone(), proxy: port, socket: None, full: false, limit_gb: 20 };
        let shape = Shape { workspace: room.work.clone(), sandbox: true, network: true, room: Some(room.clone()) };
        let mut shell = spawn(&shape, &room.tmp.join(".shell"), "room").unwrap();
        let cancel = tokio_util::sync::CancellationToken::new();
        let wait = Duration::from_secs(60);
        let own = run(&mut shell, "'merhaba' | Set-Content mine.txt; Get-Content mine.txt; whoami", wait, &cancel).await.unwrap();
        assert_eq!(own.exit, Some(0), "{}", own.output);
        assert!(own.output.contains("merhaba") && own.output.contains("bs-sandbox-"), "it writes its own room as a sandbox user: {}", own.output);
        let kept = run(&mut shell, "$bs = 42; cd ..; Get-Location | Out-Null; $bs", wait, &cancel).await.unwrap();
        assert_eq!(kept.output.trim(), "42", "the shell keeps its state between calls: {}", kept.output);
        let sibling = run(&mut shell, &format!("Get-Content -ErrorAction Stop '{}'", other.join("secret.txt").display()), wait, &cancel).await.unwrap();
        assert_ne!(sibling.exit, Some(0), "another conversation's folder is closed: {}", sibling.output);
        let listing = run(&mut shell, &format!("Get-ChildItem -ErrorAction Stop '{}' | Out-Null", std::env::var("USERPROFILE").unwrap()), wait, &cancel).await.unwrap();
        assert_ne!(listing.exit, Some(0), "the owner's home is closed: {}", listing.output);
        let outside = run(&mut shell, &format!("'x' | Set-Content -ErrorAction Stop '{}'", other.join("new.txt").display()), wait, &cancel).await.unwrap();
        assert!(outside.exit != Some(0) && !other.join("new.txt").exists(), "nothing is written outside");
        let local = run(&mut shell, "curl.exe -s -o NUL -w '%{http_code}' --max-time 10 http://192.168.1.1/", wait, &cancel).await.unwrap();
        assert_eq!(local.output.trim(), "403", "the proxy refuses the local network: {}", local.output);
        let through = run(&mut shell, "$keep = $env:NO_PROXY; $env:NO_PROXY = $null; curl.exe -s -o NUL -w '%{http_code}' --max-time 10 http://127.0.0.1:9/; $env:NO_PROXY = $keep", wait, &cancel).await.unwrap();
        assert_eq!(through.output.trim(), "403", "the proxy refuses the owner's localhost: {}", through.output);
        let around = run(&mut shell, "curl.exe -s -o NUL -w '%{http_code}' --max-time 5 --noproxy '*' http://127.0.0.1:9/", wait, &cancel).await.unwrap();
        assert_eq!(around.output.trim(), "000", "and localhost can't be reached around it: {}", around.output);
        let direct = run(&mut shell, "curl.exe -s -o NUL --noproxy '*' --max-time 5 https://1.1.1.1/; $LASTEXITCODE", wait, &cancel).await.unwrap();
        assert_ne!(direct.output.trim(), "0", "nothing goes out except through the proxy: {}", direct.output);
        let out = run(&mut shell, "curl.exe -s -o NUL -w '%{http_code}' --max-time 20 https://example.com/", wait, &cancel).await.unwrap();
        assert_eq!(out.output.trim(), "200", "the internet is reachable through the proxy: {}", out.output);
        let owner = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let owner_port = owner.local_addr().unwrap().port();
        let serve = r#"$l = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0); $l.Start(); $global:own = $l.LocalEndpoint.Port; $global:ps = [powershell]::Create(); $null = $global:ps.AddScript({ param($l) while ($true) { $c = $l.AcceptTcpClient(); $s = $c.GetStream(); $r = [System.IO.StreamReader]::new($s); while ($true) { $line = $r.ReadLine(); if ([string]::IsNullOrEmpty($line)) { break } }; $b = [System.Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Length: 3`r`nConnection: close`r`n`r`nown"); $s.Write($b, 0, $b.Length); $c.Close() } }).AddArgument($l); $global:job = $global:ps.BeginInvoke(); $global:own"#;
        let started = run(&mut shell, serve, wait, &cancel).await.unwrap();
        let own_port = started.output.trim().to_string();
        assert!(own_port.parse::<u16>().is_ok(), "the room starts a server on 127.0.0.1: {}", started.output);
        let reached = run(&mut shell, &format!("curl.exe -s --max-time 10 http://127.0.0.1:{own_port}/"), wait, &cancel).await.unwrap();
        assert_eq!(reached.output.trim(), "own", "the room reaches its own server through the proxy: {}", reached.output);
        let direct = run(&mut shell, &format!("curl.exe -s -o NUL -w '%{{http_code}}' --max-time 5 --noproxy '*' http://127.0.0.1:{own_port}/"), wait, &cancel).await.unwrap();
        assert_eq!(direct.output.trim(), "000", "the filters still close every direct local connection: {}", direct.output);
        let held = run(&mut shell, &format!("curl.exe -s -o NUL -w '%{{http_code}}' --max-time 10 http://127.0.0.1:{owner_port}/"), wait, &cancel).await.unwrap();
        assert_eq!(held.output.trim(), "403", "a port held outside the room is refused: {}", held.output);
        owner.set_nonblocking(true).unwrap();
        assert!(owner.accept().is_err(), "the owner's service never saw a connection");
        let (other_work, other_tmp) = (root.join("b/files"), root.join("b/tmp"));
        for dir in [&other_tmp, &other_tmp.join("AppData/Roaming"), &other_tmp.join("AppData/Local")] {
            std::fs::create_dir_all(dir).unwrap();
        }
        let second = super::super::room::Room { work: other_work.clone(), tmp: other_tmp.clone(), proxy: port, socket: None, full: false, limit_gb: 20 };
        let mut stranger = spawn(&Shape { workspace: second.work.clone(), sandbox: true, network: true, room: Some(second.clone()) }, &second.tmp.join(".shell"), "stranger").unwrap();
        let across = run(&mut stranger, &format!("curl.exe -s -o NUL -w '%{{http_code}}' --max-time 10 http://127.0.0.1:{own_port}/"), wait, &cancel).await.unwrap();
        assert_eq!(across.output.trim(), "403", "another room can't reach the first room's server: {}", across.output);
        drop(stranger);
        drop(shell);
        let gone = std::process::Command::new(&winbox).arg("remove").arg(&store).output().unwrap();
        assert!(gone.status.success(), "{}", String::from_utf8_lossy(&gone.stderr));
        let _ = std::fs::remove_dir_all(&root);
    }
}
