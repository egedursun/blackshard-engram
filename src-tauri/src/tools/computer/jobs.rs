use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use process_wrap::tokio::{ChildWrapper, CommandWrap};
use rmcp::model::{CallToolResult, Tool};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::AppHandle;
use tokio::io::AsyncWriteExt;

use super::{annotations, fail, ok, schema, Ctx};

pub type Done = Box<dyn FnOnce(i64) + Send + 'static>;

pub const OUTPUT: &str = "shell_output";
pub const STOP: &str = "shell_stop";
pub const EVENT: &str = "shell://job";
pub const OUTPUT_EVENT: &str = "shell://output";
const OUTPUT_EVERY: Duration = Duration::from_millis(crate::rules::LOCAL.shell_output_ms as u64);
const OUTPUT_CHUNK: u64 = crate::rules::LOCAL.shell_output_kb as u64 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Output {
    pub job_id: String,
    pub session_id: String,
    pub offset: u64,
    pub text: String,
}

fn tail(path: &PathBuf, from: u64) -> (String, u64) {
    let total = size(path);
    if total <= from {
        return (String::new(), from);
    }
    let mut bytes = Vec::new();
    if let Ok(mut file) = std::fs::File::open(path) {
        if file.seek(SeekFrom::Start(from)).is_ok() {
            let _ = file.take((total - from).min(OUTPUT_CHUNK)).read_to_end(&mut bytes);
        }
    }
    let valid = match std::str::from_utf8(&bytes) {
        Ok(_) => bytes.len(),
        Err(e) if e.error_len().is_none() => e.valid_up_to(),
        Err(_) => bytes.len(),
    };
    (String::from_utf8_lossy(&bytes[..valid]).into_owned(), from + valid as u64)
}
const MAX_PER_SESSION: usize = crate::rules::LOCAL.jobs_per_conversation as usize;
const READ_BYTES: u64 = crate::rules::LOCAL.job_read_kb as u64 * 1024;
const MAX_WAIT: u64 = crate::rules::LOCAL.tool_wait_max_seconds as u64;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobView {
    pub id: String,
    pub session_id: String,
    pub command: String,
    pub cwd: String,
    pub status: &'static str,
    pub exit_code: Option<i64>,
    pub started_at: i64,
    pub finished_at: Option<i64>,
    pub bytes: u64,
}

struct Job {
    view: Mutex<JobView>,
    log: PathBuf,
    pid: Option<u32>,
    kill: tokio_util::sync::CancellationToken,
    changed: tokio::sync::Notify,
}

pub struct JobHandle(Arc<Job>);

impl JobHandle {
    pub fn running(&self) -> bool {
        lock(&self.0.view).status == "running"
    }

    pub fn kill(&self) {
        self.0.kill.cancel();
    }
}

#[derive(Default)]
pub struct Jobs {
    all: Mutex<HashMap<String, Arc<Job>>>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn size(path: &PathBuf) -> u64 {
    std::fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

impl Jobs {
    async fn changed(&self, id: &str, seen: u64, until: tokio::time::Instant) {
        let Some(job) = self.get(id) else { return };
        let finished = job.changed.notified();
        tokio::pin!(finished);
        finished.as_mut().enable();
        if lock(&job.view).status != "running" {
            return;
        }
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<()>();
        let watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
            if event.is_ok_and(|e| matches!(e.kind, notify::EventKind::Modify(_) | notify::EventKind::Create(_))) {
                let _ = tx.send(());
            }
        });
        let _watching = watcher.ok().and_then(|mut w| {
            use notify::Watcher;
            w.watch(&job.log, notify::RecursiveMode::NonRecursive).ok().map(|_| w)
        });
        if size(&job.log) > seen {
            return;
        }
        tokio::select! {
            _ = finished => {}
            _ = rx.recv() => {}
            _ = tokio::time::sleep_until(until) => {}
        }
    }

    fn get(&self, id: &str) -> Option<Arc<Job>> {
        lock(&self.all).get(id.trim()).cloned()
    }

    fn snapshot(job: &Job) -> JobView {
        let mut view = lock(&job.view).clone();
        view.bytes = size(&job.log);
        view
    }

    pub fn list(&self, session: &str) -> Vec<JobView> {
        let mut out: Vec<JobView> = lock(&self.all).values().filter(|j| lock(&j.view).session_id == session).map(|j| Self::snapshot(j)).collect();
        out.sort_by_key(|j| j.started_at);
        out
    }

    pub fn view(&self, id: &str) -> Option<JobView> {
        self.get(id).map(|j| Self::snapshot(&j))
    }

    pub fn read(&self, id: &str, since: u64) -> Option<(String, u64, bool, JobView)> {
        let job = self.get(id)?;
        let total = size(&job.log);
        let from = since.min(total);
        let mut bytes = Vec::new();
        if let Ok(mut file) = std::fs::File::open(&job.log) {
            if file.seek(SeekFrom::Start(from)).is_ok() {
                let _ = file.take((total - from).min(READ_BYTES)).read_to_end(&mut bytes);
            }
        }
        let valid = match std::str::from_utf8(&bytes) {
            Ok(_) => bytes.len(),
            Err(e) if e.error_len().is_none() => e.valid_up_to(),
            Err(_) => bytes.len(),
        };
        let text = String::from_utf8_lossy(&bytes[..valid]).into_owned();
        let end = crate::tools::pages::prefix_within(&text, crate::tools::pages::WINDOW_TOKENS);
        let shown = text[..end].to_string();
        let consumed = if end == text.len() { valid } else { shown.len() };
        let next = from + consumed as u64;
        Some((shown, next, next < total, Self::snapshot(&job)))
    }

    pub fn pid(&self, id: &str) -> Option<u32> {
        self.get(id).and_then(|j| j.pid)
    }

    pub fn handle(&self, id: &str) -> Option<JobHandle> {
        self.get(id).map(JobHandle)
    }

    pub fn stop(&self, id: &str) -> bool {
        let Some(job) = self.get(id) else { return false };
        let running = lock(&job.view).status == "running";
        if running {
            job.kill.cancel();
        }
        running
    }

    pub fn close(&self, session: &str) {
        let mut all = lock(&self.all);
        for job in all.values() {
            let view = lock(&job.view);
            if view.session_id == session || view.session_id.starts_with(&format!("{session}:")) {
                job.kill.cancel();
            }
        }
        all.retain(|_, j| lock(&j.view).session_id != session);
    }

    pub fn close_all(&self) {
        let mut all = lock(&self.all);
        for job in all.values() {
            job.kill.cancel();
        }
        all.clear();
    }

    #[allow(clippy::too_many_arguments)]
    pub fn start<R: tauri::Runtime>(&self, app: Option<&AppHandle<R>>, profile: &str, session: &str, command: &str, mut cmd: tokio::process::Command, cwd: PathBuf, log_dir: PathBuf, done: Option<Done>) -> Result<JobView, String> {
        let running = lock(&self.all).values().filter(|j| {
            let v = lock(&j.view);
            v.session_id == session && v.status == "running"
        }).count();
        if running >= MAX_PER_SESSION {
            return Err(format!("{MAX_PER_SESSION} background commands are already running in this conversation; stop one with shell_stop first."));
        }
        std::fs::create_dir_all(&log_dir).map_err(|e| e.to_string())?;
        let id = crate::chat::store::new_id()[..12].to_string();
        let log = log_dir.join(format!("{id}.log"));
        let file = std::fs::File::create(&log).map_err(|e| e.to_string())?;
        let err = file.try_clone().map_err(|e| e.to_string())?;
        cmd.current_dir(&cwd).env("TERM", "dumb").env("PAGER", "cat").env("NO_COLOR", "1").stdin(Stdio::piped()).stdout(Stdio::from(file)).stderr(Stdio::from(err));
        let mut wrap = CommandWrap::from(cmd);
        #[cfg(unix)]
        wrap.wrap(process_wrap::tokio::ProcessGroup::leader());
        #[cfg(windows)]
        {
            wrap.wrap(process_wrap::tokio::CreationFlags(0x0800_0000));
            wrap.wrap(process_wrap::tokio::JobObject);
        }
        wrap.wrap(process_wrap::tokio::KillOnDrop);
        let mut child: Box<dyn ChildWrapper> = wrap.spawn().map_err(|e| format!("The command could not start: {e}"))?;
        let pid = child.id();
        if let Some(pid) = pid {
            crate::procs::register(pid);
        }
        let mut stdin = child.stdin().take().ok_or("The command has no input.")?;
        let script = command.to_string();
        let view = JobView { id: id.clone(), session_id: session.to_string(), command: command.to_string(), cwd: cwd.to_string_lossy().into_owned(), status: "running", exit_code: None, started_at: crate::commands::now_ms(), finished_at: None, bytes: 0 };
        let job = Arc::new(Job { view: Mutex::new(view.clone()), log, pid, kill: tokio_util::sync::CancellationToken::new(), changed: tokio::sync::Notify::new() });
        lock(&self.all).insert(id.clone(), Arc::clone(&job));
        let app = app.cloned();
        let profile = profile.to_string();
        if let Some(app) = &app {
            crate::alerts::emit_shown(app, &profile, EVENT, &view);
        }
        tokio::spawn(async move {
            let _ = stdin.write_all(script.as_bytes()).await;
            let _ = stdin.write_all(b"\n").await;
            drop(stdin);
            let mut shown = 0u64;
            let mut ticker = tokio::time::interval(OUTPUT_EVERY);
            let send_output = |shown: &mut u64| {
                let Some(app) = &app else { return };
                loop {
                    let (text, next) = tail(&job.log, *shown);
                    if text.is_empty() {
                        return;
                    }
                    let output = Output { job_id: id.clone(), session_id: lock(&job.view).session_id.clone(), offset: *shown, text };
                    *shown = next;
                    crate::alerts::emit_shown(app, &profile, OUTPUT_EVENT, output);
                }
            };
            let (status, code) = {
                let wait = child.wait();
                tokio::pin!(wait);
                loop {
                    tokio::select! {
                        done = &mut wait => break ("exited", done.ok().and_then(|s| s.code()).map(i64::from)),
                        _ = job.kill.cancelled() => break ("stopped", None),
                        _ = ticker.tick() => send_output(&mut shown),
                    }
                }
            };
            send_output(&mut shown);
            let (status, code) = if status == "stopped" {
                let _ = Box::into_pin(child.kill()).await;
                (status, code)
            } else {
                (status, code)
            };
            if let Some(pid) = job.pid {
                crate::procs::unregister(pid);
            }
            let finished = {
                let mut view = lock(&job.view);
                view.status = status;
                view.exit_code = code;
                view.finished_at = Some(crate::commands::now_ms());
                view.bytes = size(&job.log);
                view.clone()
            };
            job.changed.notify_waiters();
            if let Some(app) = &app {
                crate::alerts::emit_shown(app, &profile, EVENT, &finished);
            }
            if let Some(done) = done {
                let started = finished.started_at;
                let _ = tokio::task::spawn_blocking(move || done(started)).await;
            }
        });
        Ok(view)
    }
}

pub fn tools() -> Vec<Tool> {
    vec![
        Tool::new(
            OUTPUT,
            "Reads what a background command (started with shell_run and background: true) has printed, and whether it is still running. Pass since from the previous call to get only new output, and wait to block up to that many seconds until new output appears or the command ends.",
            schema(json!({ "type": "object", "properties": {
                "job_id": { "type": "string" },
                "since": { "type": "integer", "description": "The offset returned by the previous call; 0 or leave out for everything." },
                "wait": { "type": "integer", "description": "Seconds to wait for new output or for the command to end, 0 to 600. Default 0." }
            }, "required": ["job_id"] })),
        )
        .with_title(crate::t!("core.computer.tools.shell_output"))
        .with_annotations(annotations(true, false)),
        Tool::new(STOP, "Stops a background command and everything it started.", schema(json!({ "type": "object", "properties": { "job_id": { "type": "string" } }, "required": ["job_id"] })))
            .with_title(crate::t!("core.computer.tools.shell_stop"))
            .with_annotations(annotations(false, true)),
    ]
}

fn owned<R: tauri::Runtime>(ctx: &Ctx<'_, R>, id: &str) -> Option<JobView> {
    let view = ctx.machine.jobs.view(id)?;
    let session = ctx.session()?;
    (view.session_id == session).then_some(view)
}

pub async fn call<R: tauri::Runtime>(ctx: &Ctx<'_, R>, name: &str, args: &Value) -> CallToolResult {
    let id = args.get("job_id").and_then(Value::as_str).unwrap_or("").trim().to_string();
    if owned(ctx, &id).is_none() {
        return fail(format!("No background command with id {id} in this conversation."));
    }
    match name {
        STOP => {
            let stopped = ctx.machine.jobs.stop(&id);
            ok(json!({ "job_id": id, "stopped": stopped, "note": if stopped { "Stopped." } else { "It had already finished." } }))
        }
        _ => {
            let since = args.get("since").and_then(Value::as_u64).unwrap_or(0);
            let wait = Duration::from_secs(args.get("wait").and_then(Value::as_u64).unwrap_or(0).min(MAX_WAIT));
            let cancel = ctx.cancel();
            let deadline = tokio::time::Instant::now() + wait;
            loop {
                let Some((text, offset, more, view)) = ctx.machine.jobs.read(&id, since) else { return fail("The command is gone.") };
                let done = view.status != "running";
                if !text.is_empty() || done || tokio::time::Instant::now() >= deadline || cancel.is_cancelled() {
                    let mut result = json!({ "job_id": id, "status": view.status, "exit_code": view.exit_code, "output": text, "since": offset });
                    if more {
                        result["more"] = json!(true);
                        result["note"] = json!(format!("More output follows; read it with shell_output and since {offset}."));
                    }
                    return ok(result);
                }
                tokio::select! {
                    _ = ctx.machine.jobs.changed(&id, offset, deadline) => {}
                    _ = cancel.cancelled() => {}
                }
            }
        }
    }
}
