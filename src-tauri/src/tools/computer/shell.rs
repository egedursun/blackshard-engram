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
const DEFAULT_TIMEOUT: u64 = 120;
const MAX_TIMEOUT: u64 = 600;
const KEEP_BYTES: usize = 32 * 1024 * 1024;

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

fn command_for(shape: &Shape) -> tokio::process::Command {
    #[cfg(windows)]
    {
        let shell = ["powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "-"];
        if let Some(room) = &shape.room {
            return super::room::windows::command(room, &shell);
        }
        let mut cmd = tokio::process::Command::new(shell[0]);
        cmd.args(&shell[1..]);
        cmd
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
            return cmd;
        }
        if cfg!(target_os = "macos") {
            let mut cmd = tokio::process::Command::new("/usr/bin/sandbox-exec");
            cmd.arg("-p").arg(seatbelt(shape)).args(shell);
            cmd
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
            cmd
        }
    }
}

#[cfg(not(windows))]
fn confined(room: &super::room::Room, shell: &[&str]) -> tokio::process::Command {
    let mut cmd = if cfg!(target_os = "macos") {
        let mut cmd = tokio::process::Command::new("/usr/bin/sandbox-exec");
        cmd.arg("-p").arg(super::room::seatbelt(room)).args(shell);
        cmd
    } else {
        let bwrap = super::room::linux::bwrap().unwrap_or_else(|| PathBuf::from("bwrap"));
        let relay = super::room::linux::relay().unwrap_or_default();
        let socket = room.socket.clone().unwrap_or_default();
        let mut cmd = tokio::process::Command::new(bwrap);
        cmd.args(super::room::linux::args(room, &socket, &relay)).args(shell);
        cmd
    };
    cmd.env_clear();
    for key in ["PATH", "LANG", "LC_ALL", "USER", "LOGNAME", "SHELL"] {
        if let Some(value) = std::env::var_os(key) {
            cmd.env(key, value);
        }
    }
    cmd.envs(super::room::env(room));
    cmd
}

fn spawn(shape: &Shape, script_dir: &Path, key: &str) -> Result<Shell, String> {
    let mut cmd = command_for(shape);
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
    for _ in 0..20 {
        if let Ok(Some(status)) = shell.child.try_wait() {
            if cfg!(windows) && status.code() == Some(super::room::windows::BUSY) {
                return crate::i18n::t("ai.workspace.busy");
            }
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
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
            let said: String = pending.trim().chars().rev().take(2000).collect::<Vec<_>>().into_iter().rev().collect();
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
    pub command: tokio::process::Command,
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
        return match ctx.machine.jobs.start(ctx.app, &ctx.data.profile_id, &session, &command, command_for(&shape), shape.workspace.clone(), dir, Some(done)) {
            Ok(job) => {
                if let (Some(room), Some(handle)) = (settings.room.clone(), ctx.machine.jobs.handle(&job.id)) {
                    let data = Arc::clone(ctx.data);
                    tokio::spawn(async move {
                        while handle.running() {
                            tokio::time::sleep(Duration::from_secs(15)).await;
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
                    tokio::time::sleep(Duration::from_secs(15)).await;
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
    ok(result)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[tokio::test(flavor = "multi_thread")]
    #[ignore = "reaches the internet"]
    async fn a_specter_room_reaches_the_internet_and_package_registries_through_the_proxy() {
        let root = crate::testing::TempDir::new("room-net");
        let (work, tmp) = (root.join("files"), root.join("tmp"));
        for dir in [&work, &tmp] {
            std::fs::create_dir_all(dir).unwrap();
        }
        let port = super::super::proxy::port().await.unwrap();
        let room = super::super::room::Room { work: super::super::real_path(&work), tmp: super::super::real_path(&tmp), proxy: port, socket: None, full: false, limit_gb: 20 };
        let shape = Shape { workspace: room.work.clone(), sandbox: true, network: true, room: Some(room.clone()) };
        let mut shell = spawn(&shape, &room.tmp.join(".shell"), "net").unwrap();
        let cancel = tokio_util::sync::CancellationToken::new();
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
            let port = super::super::super::proxy::port().await.unwrap();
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
            let through = run(&mut shell, "curl -s -o /dev/null -w '%{http_code}' --max-time 10 --noproxy '' --proxy $HTTP_PROXY http://127.0.0.1:9/", wait, &cancel).await.unwrap();
            assert_eq!(through.output.trim(), "403", "the proxy refuses the owner's localhost");
            let around = run(&mut shell, "curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:9/", wait, &cancel).await.unwrap();
            assert_eq!(around.output.trim(), "000", "and localhost can't be reached around it");
            let direct = run(&mut shell, "curl -s --noproxy '*' --max-time 5 https://1.1.1.1/ >/dev/null; echo $?", wait, &cancel).await.unwrap();
            assert_ne!(direct.output.trim(), "0", "nothing goes out except through the proxy");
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
        drop(shell);
        let gone = std::process::Command::new(&winbox).arg("remove").arg(&store).output().unwrap();
        assert!(gone.status.success(), "{}", String::from_utf8_lossy(&gone.stderr));
        let _ = std::fs::remove_dir_all(&root);
    }
}
