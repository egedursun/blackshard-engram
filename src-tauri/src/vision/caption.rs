use std::fs::{self, File};
use std::io::Cursor;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use base64::Engine as _;
use image::imageops::FilterType;
use serde_json::{json, Value};

use super::Layout;
use crate::error::{AppError, AppResult};
use crate::procs::{self, Managed};

const MAX_SIDE: u32 = 1024;
const READY_TIMEOUT: Duration = Duration::from_secs(240);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(300);

pub const PROMPT: &str = "Describe this photo for a personal photo archive that will be searched later. \
Write 2 to 4 plain sentences in English. Cover who or what is visible (how many people, apparent age group, clothing, expressions, actions), \
the setting and kind of place, time of day or season when evident, notable objects, colors and mood, and any readable text quoted exactly. \
Describe only what is visible: do not guess names or identities and do not list things that are absent. No preamble.";

#[derive(Debug)]
pub enum CaptionError {
    Photo(String),
    Engine(String),
}

impl std::fmt::Display for CaptionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CaptionError::Photo(m) | CaptionError::Engine(m) => f.write_str(m),
        }
    }
}

pub struct Captioner {
    process: Managed,
    port: u16,
    http: reqwest::Client,
}

pub(super) fn server_exe(dir: &Path) -> Option<PathBuf> {
    let name = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };
    let direct = dir.join(name);
    if direct.is_file() {
        return Some(direct);
    }
    fs::read_dir(dir).ok()?.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.is_dir()).find_map(|p| {
        let candidate = p.join(name);
        candidate.is_file().then_some(candidate)
    })
}

fn threads() -> usize {
    std::thread::available_parallelism().map(|n| (n.get().saturating_sub(2)).clamp(2, 12)).unwrap_or(4)
}

fn free_port() -> AppResult<u16> {
    Ok(TcpListener::bind("127.0.0.1:0")?.local_addr()?.port())
}

fn tail(path: &Path) -> String {
    let text = fs::read_to_string(path).unwrap_or_default();
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).rev().take(4).collect();
    lines.into_iter().rev().collect::<Vec<_>>().join("\n")
}

impl Captioner {
    pub async fn start(layout: &Layout, logs: &Path) -> AppResult<Self> {
        fs::create_dir_all(logs)?;
        let pid_file = logs.join("captioner.pid");
        let (pf, root) = (pid_file.clone(), layout.root.clone());
        let _ = tokio::task::spawn_blocking(move || procs::reap_pid_file(&pf, &root)).await;
        let mut last_error = crate::t!("core.caption.engine_missing");
        for (variant, dir) in layout.runtime_dirs() {
            let Some(exe) = server_exe(&dir) else { continue };
            match Self::spawn(layout, &exe, &variant, logs, &pid_file).await {
                Ok(c) => return Ok(c),
                Err(e) => last_error = e.to_string(),
            }
        }
        Err(AppError::Model(last_error))
    }

    async fn spawn(layout: &Layout, exe: &Path, variant: &str, logs: &Path, pid_file: &Path) -> AppResult<Self> {
        let port = free_port()?;
        let log_path = logs.join(format!("captioner-{variant}.log"));
        let log = File::create(&log_path)?;
        let dir = exe.parent().map(Path::to_path_buf).unwrap_or_default();
        let gpu_layers = if variant == "cpu" { "0" } else { "99" };
        let mut command = Command::new(procs::short(exe));
        command
            .args(["-m", "caption/model.gguf", "--mmproj", "caption/mmproj.gguf"])
            .args(["--host", "127.0.0.1", "--port", &port.to_string(), "-c", "6144", "-np", "1", "--no-webui", "-ngl", gpu_layers])
            .args(["--threads", &threads().to_string()])
            .current_dir(procs::short(&layout.root))
            .env("LD_LIBRARY_PATH", &dir)
            .stdin(Stdio::null())
            .stdout(Stdio::from(log.try_clone()?))
            .stderr(Stdio::from(log));
        let mut process = Managed::spawn(&mut command, Some(pid_file.to_path_buf()))
            .map_err(|e| AppError::Model(crate::t!("core.caption.start_failed", error = e)))?;
        let http = reqwest::Client::builder().no_proxy().timeout(REQUEST_TIMEOUT).build()?;
        let probe = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(3)).build()?;
        let deadline = Instant::now() + READY_TIMEOUT;
        loop {
            if let Some(status) = process.exited() {
                return Err(AppError::Model(crate::t!("core.caption.stopped_log", status = status, log = tail(&log_path))));
            }
            if let Ok(res) = probe.get(format!("http://127.0.0.1:{port}/health")).send().await {
                if res.status().is_success() {
                    break;
                }
            }
            if Instant::now() > deadline {
                return Err(AppError::Model(crate::t!("core.caption.ready_timeout", log = tail(&log_path))));
            }
            tokio::time::sleep(Duration::from_millis(400)).await;
        }
        Ok(Self { process, port, http })
    }

    pub async fn describe(&mut self, bytes: Vec<u8>) -> Result<String, CaptionError> {
        if let Some(status) = self.process.exited() {
            return Err(CaptionError::Engine(crate::t!("core.caption.stopped", status = status)));
        }
        let jpeg = match tokio::task::spawn_blocking(move || prepare(&bytes)).await {
            Ok(Ok(j)) => j,
            Ok(Err(e)) => return Err(CaptionError::Photo(e.to_string())),
            Err(e) => return Err(CaptionError::Engine(e.to_string())),
        };
        let url = format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(&jpeg));
        let body = json!({
            "messages": [{ "role": "user", "content": [
                { "type": "image_url", "image_url": { "url": url } },
                { "type": "text", "text": PROMPT }
            ]}],
            "temperature": 0.2,
            "max_tokens": 260
        });
        let res = match self.http.post(format!("http://127.0.0.1:{}/v1/chat/completions", self.port)).json(&body).send().await {
            Ok(r) => r,
            Err(e) => return Err(CaptionError::Engine(crate::t!("core.caption.unreachable", error = e))),
        };
        let status = res.status();
        let value: Value = res.json().await.unwrap_or(Value::Null);
        if !status.is_success() {
            let reason = value.pointer("/error/message").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| crate::t!("core.caption.unknown_error"));
            return Err(if self.process.alive() { CaptionError::Photo(crate::t!("core.caption.describe_failed", reason = reason)) } else { CaptionError::Engine(reason) });
        }
        let text = value.pointer("/choices/0/message/content").and_then(Value::as_str).unwrap_or("").trim().to_string();
        if text.is_empty() {
            return Err(CaptionError::Photo(crate::t!("core.caption.empty_reply")));
        }
        Ok(text)
    }

    pub fn stop(self) {
        self.process.stop(Duration::from_secs(3));
    }

    pub fn alive(&mut self) -> bool {
        self.process.alive()
    }
}

pub fn prepare(bytes: &[u8]) -> AppResult<Vec<u8>> {
    let img = image::load_from_memory(bytes).map_err(|e| AppError::Validation(crate::t!("core.caption.photo_unreadable", error = e)))?;
    let img = if img.width().max(img.height()) > MAX_SIDE { img.resize(MAX_SIDE, MAX_SIDE, FilterType::Triangle) } else { img };
    let mut out = Cursor::new(Vec::new());
    img.to_rgb8().write_to(&mut out, image::ImageFormat::Jpeg).map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(out.into_inner())
}
