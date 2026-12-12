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
}

struct Shell {
    shape: Shape,
    child: Box<dyn ChildWrapper>,
    stdin: ChildStdin,
    output: mpsc::UnboundedReceiver<Vec<u8>>,
    marker: String,
    script: PathBuf,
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

fn quote(path: &Path) -> String {
    format!("\"{}\"", path.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\""))
}

#[cfg(not(windows))]
fn seatbelt(shape: &Shape) -> String {
    let temp = std::env::temp_dir();
    let mut profile = format!(
        "(version 1)\n(allow default)\n(deny file-write*)\n(allow file-write* (subpath {}) (subpath {}) (subpath \"/private/tmp\") (subpath \"/private/var/folders\") (literal \"/dev/null\") (literal \"/dev/zero\") (literal \"/dev/tty\") (literal \"/dev/dtracehelper\") (regex #\"^/dev/fd/\") (regex #\"^/dev/ttys\"))\n",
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
        let _ = shape;
        let mut cmd = tokio::process::Command::new("powershell.exe");
        cmd.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "-"]);
        cmd
    }
    #[cfg(not(windows))]
    {
        let shell = ["/bin/bash", "--noprofile", "--norc"];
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
            cmd.arg("--bind").arg(&shape.workspace).arg(&shape.workspace);
            if !shape.network {
                cmd.arg("--unshare-net");
            }
            cmd.args(shell);
            cmd
        }
    }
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
    Ok(Shell { shape: shape.clone(), child, stdin, output, marker, script })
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

async fn run(shell: &mut Shell, command: &str, timeout: Duration, cancel: &tokio_util::sync::CancellationToken) -> Result<Ran, String> {
    std::fs::write(&shell.script, command).map_err(|e| e.to_string())?;
    let line = if cfg!(windows) {
        format!(". {}; $__bs = if ($?) {{ if ($LASTEXITCODE) {{ $LASTEXITCODE }} else {{ 0 }} }} else {{ 1 }}; Write-Output (\"`n{} \" + $__bs + \" \" + (Get-Location).Path)\n", quote(&shell.script).replace('"', "'"), shell.marker)
    } else {
        format!("source {} < /dev/null 2>&1; __bs=$?; printf '\\n%s %d %s\\n' '{}' \"$__bs\" \"$PWD\"\n", quote(&shell.script), shell.marker)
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
        let Some(chunk) = chunk else { return Err("The shell exited.".into()) };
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

pub struct Background {
    pub command: tokio::process::Command,
    pub workspace: PathBuf,
    pub sandboxed: bool,
}

pub fn background(settings: &Settings) -> Background {
    let sandboxed = settings.mode == Mode::Workspace && super::sandbox_available();
    let shape = Shape { workspace: super::real_path(&settings.workspace()), sandbox: sandboxed, network: settings.network };
    Background { command: command_for(&shape), workspace: shape.workspace, sandboxed }
}

pub async fn call(ctx: &Ctx<'_>, settings: &Settings, args: &Value) -> CallToolResult {
    let command = args.get("command").and_then(Value::as_str).unwrap_or("").to_string();
    let restart = args.get("restart").and_then(Value::as_bool).unwrap_or(false);
    if command.trim().is_empty() && !restart {
        return fail("command is required.");
    }
    let timeout = Duration::from_secs(args.get("timeout").and_then(Value::as_u64).unwrap_or(DEFAULT_TIMEOUT).clamp(1, MAX_TIMEOUT));
    let sandbox = settings.mode == Mode::Workspace && super::sandbox_available();
    let shape = Shape { workspace: super::real_path(&settings.workspace()), sandbox, network: settings.network };
    let Some(session) = ctx.session() else { return fail("This tool only works in a conversation in the app.") };
    if args.get("background").and_then(Value::as_bool).unwrap_or(false) {
        if command.trim().is_empty() {
            return fail("command is required.");
        }
        if settings.mode != Mode::Full && !sandbox {
            if let Err(e) = ctx.permit(Scope::Shell, NAME, &command, Some(&shape.workspace)).await {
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
            Ok(job) => ok(json!({ "job_id": job.id, "status": job.status, "cwd": job.cwd, "sandboxed": sandbox, "note": "Running in the background. Read its output with shell_output (use wait to wait for it) and stop it with shell_stop." })),
            Err(e) => fail(e),
        };
    }
    let key = ctx.caller.lane().map(|lane| format!("{session}:{lane}")).unwrap_or_else(|| session.to_string());
    let slot = ctx.machine.shells.slot(&key);
    let mut guard = slot.lock().await;
    let cwd = guard.as_ref().filter(|s| s.shape == shape).map(|_| None).unwrap_or(Some(shape.workspace.clone()));
    if !command.trim().is_empty() && settings.mode != Mode::Full && !sandbox {
        if let Err(e) = ctx.permit(Scope::Shell, NAME, &command, cwd.as_deref().or(Some(&shape.workspace))).await {
            return fail(e);
        }
    }
    if restart || guard.as_ref().map(|s| s.shape != shape).unwrap_or(true) {
        *guard = None;
        let dir = crate::chat::chat_dir(ctx.data).join("shell");
        match spawn(&shape, &dir, &key) {
            Ok(s) => *guard = Some(s),
            Err(e) => return fail(e),
        }
        if command.trim().is_empty() {
            return ok(json!({ "restarted": true, "cwd": shape.workspace }));
        }
    }
    let Some(shell) = guard.as_mut() else { return fail("The shell could not start.") };
    let cancel = ctx.cancel();
    let root = shape.workspace.clone();
    let before = tokio::task::spawn_blocking({
        let root = root.clone();
        move || super::made::snapshot(&root)
    })
    .await
    .unwrap_or_default();
    let ran = match run(shell, &command, timeout, &cancel).await {
        Ok(r) => r,
        Err(e) => {
            *guard = None;
            return fail(format!("{e} A fresh shell starts with the next command, back in the workspace folder."));
        }
    };
    if ran.timed_out || ran.stopped {
        *guard = None;
    }
    drop(guard);
    if let Ok(found) = tokio::task::spawn_blocking(move || super::made::created(&root, &before)).await {
        ctx.made(&found, "shell");
    }
    let mut result = json!({ "exit_code": ran.exit, "output": ran.output, "cwd": ran.cwd, "sandboxed": sandbox });
    if ran.timed_out {
        result["note"] = json!(format!("Stopped after {} seconds. The shell was restarted in the workspace folder, so earlier directory changes and variables are gone. Give a longer timeout or run it with background: true.", timeout.as_secs()));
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

    #[tokio::test(flavor = "multi_thread")]
    async fn the_shell_keeps_its_state_returns_exit_codes_and_respects_the_sandbox() {
        let root = std::env::temp_dir().join(format!("bs-shell-{}", std::process::id()));
        let workspace = root.join("ws");
        std::fs::create_dir_all(&workspace).unwrap();
        let shape = Shape { workspace: super::super::real_path(&workspace), sandbox: super::super::sandbox_available(), network: false };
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
        }
        let _ = std::fs::remove_dir_all(&root);
    }
}
