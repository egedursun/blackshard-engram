use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use base64::Engine as _;
use serde::Serialize;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio_util::sync::CancellationToken;

use super::engine::{hide, home, TurnInput};
pub use super::engine::{TurnEvent, TurnOutcome};
use crate::error::{AppError, AppResult};

const LABEL: &str = "Claude Code";

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeStatus {
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub logged_in: bool,
    pub auth_method: Option<String>,
    pub account: Option<String>,
    pub error: Option<String>,
}

fn candidates() -> Vec<PathBuf> {
    let mut out = super::engine::path_candidates("claude");
    if let Some(h) = home() {
        out.push(h.join(".claude").join("local").join(super::engine::exe_name("claude")));
    }
    if cfg!(windows) {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            out.push(PathBuf::from(local).join("Programs").join("claude").join("claude.exe"));
        }
    }
    out
}

pub async fn locate() -> Option<PathBuf> {
    if let Some(found) = candidates().into_iter().find(|p| p.is_file()) {
        return Some(found);
    }
    super::engine::shell_lookup("claude").await
}

async fn capture(exe: &Path, args: &[&str], timeout: Duration) -> AppResult<(bool, String, String)> {
    super::engine::capture(LABEL, exe, args, timeout).await
}

pub async fn status() -> ClaudeStatus {
    let Some(exe) = locate().await else { return ClaudeStatus::default() };
    let mut status = ClaudeStatus { installed: true, path: Some(exe.to_string_lossy().into_owned()), ..Default::default() };
    if let Ok((_, out, _)) = capture(&exe, &["--version"], Duration::from_secs(15)).await {
        status.version = out.split_whitespace().next().map(str::to_string);
    }
    match capture(&exe, &["auth", "status"], Duration::from_secs(15)).await {
        Ok((_, out, _)) => {
            let parsed: Value = serde_json::from_str(out.trim()).unwrap_or(Value::Null);
            status.logged_in = parsed.get("loggedIn").and_then(Value::as_bool).unwrap_or(false);
            status.auth_method = parsed.get("authMethod").and_then(Value::as_str).map(str::to_string);
            status.account = parsed.get("email").and_then(Value::as_str).map(str::to_string);
        }
        Err(e) => status.error = Some(e.to_string()),
    }
    status
}

pub async fn install(log: &Path) -> AppResult<()> {
    super::engine::run_installer(LABEL, "https://claude.ai/install.sh", "https://claude.ai/install.ps1", log).await?;
    if locate().await.is_none() {
        return Err(AppError::Model(crate::t!("core.chat.installed_missing", name = LABEL)));
    }
    Ok(())
}

pub const LOGIN_ARGS: &[&str] = &["auth", "login", "--claudeai"];

pub async fn logout(exe: &Path) -> AppResult<()> {
    let (ok, _, err) = capture(exe, &["auth", "logout"], Duration::from_secs(20)).await?;
    if !ok {
        return Err(AppError::Model(crate::t!("core.chat.claude.logout_failed", detail = err.trim())));
    }
    Ok(())
}

pub fn title_prompt() -> String {
    crate::t!("ai.chat.title_prompt")
}

pub async fn quick_complete(exe: &Path, cwd: &Path, model: &str, system: &str, input: &str, timeout: Duration) -> Option<String> {
    let mut command = Command::new(exe);
    command
        .args(["-p", "--output-format", "json", "--model", model, "--effort", "low", "--max-turns", "1"])
        .args(["--tools", "", "--strict-mcp-config", "--setting-sources", "local", "--no-session-persistence"])
        .args(["--system-prompt", system])
        .current_dir(cwd)
        .env_remove("ANTHROPIC_API_KEY")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    hide(&mut command);
    let mut child = command.spawn().ok()?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(input.as_bytes()).await;
        let _ = stdin.shutdown().await;
    }
    let output = tokio::time::timeout(timeout, child.wait_with_output()).await.ok()?.ok()?;
    let parsed: Value = serde_json::from_slice(&output.stdout).ok()?;
    if parsed.get("is_error").and_then(Value::as_bool).unwrap_or(false) {
        return None;
    }
    parsed.get("result").and_then(Value::as_str).map(str::to_string)
}

pub async fn quick_title(exe: &Path, cwd: &Path, model: &str, first_message: &str) -> Option<String> {
    let excerpt: String = first_message.chars().take(2000).collect();
    let raw = quick_complete(exe, cwd, model, &title_prompt(), &crate::t!("ai.chat.title_input", text = excerpt), Duration::from_secs(60)).await?;
    clean_title(&raw)
}

pub fn clean_title(raw: &str) -> Option<String> {
    let line = raw.lines().map(str::trim).find(|l| !l.is_empty())?;
    let trimmed = line
        .trim_start_matches(|c: char| c == '#' || c == '*' || c.is_whitespace())
        .trim_start_matches("Başlık:")
        .trim_start_matches("Title:")
        .trim()
        .trim_matches(|c: char| matches!(c, '"' | '\'' | '“' | '”' | '‘' | '’' | '«' | '»' | '*' | '`'))
        .trim_end_matches(['.', '!', '?', ':', ';', ','])
        .trim();
    let flat: String = trimmed.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.is_empty() || flat.chars().count() > 80 {
        return None;
    }
    Some(flat)
}

pub struct TurnSpec {
    pub exe: PathBuf,
    pub cwd: PathBuf,
    pub system_prompt: PathBuf,
    pub mcp_url: String,
    pub tools_url: Option<String>,
    pub model: String,
    pub effort: String,
    pub context_tokens: u32,
    pub max_turns: u32,
    pub parent: Option<String>,
    pub input: TurnInput,
    pub reminder: String,
}

fn content_blocks(input: &TurnInput, reminder: &str) -> Value {
    let mut blocks = Vec::new();
    for path in &input.images {
        if let Ok(bytes) = std::fs::read(path) {
            blocks.push(json!({ "type": "image", "source": { "type": "base64", "media_type": "image/jpeg", "data": base64::engine::general_purpose::STANDARD.encode(bytes) } }));
        }
    }
    blocks.push(json!({ "type": "text", "text": input.prompt_text(reminder) }));
    Value::Array(blocks)
}

fn tool_result_text(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(items) => items
            .iter()
            .filter_map(|i| match i.get("type").and_then(Value::as_str) {
                Some("text") => i.get("text").and_then(Value::as_str).map(str::to_string),
                Some("image") => Some("[image]".into()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

fn friendly(error: &str) -> (String, bool) {
    let lower = error.to_lowercase();
    if lower.contains("not logged in") || lower.contains("/login") || lower.contains("invalid api key") || lower.contains("oauth") && lower.contains("expired") {
        return (crate::t!("core.chat.claude.not_logged_in"), true);
    }
    if lower.contains("rate limit") || lower.contains("usage limit") || lower.contains("limit reached") {
        return (crate::t!("core.chat.claude.rate_limit", detail = error.trim()), false);
    }
    if lower.contains("model") && (lower.contains("not found") || lower.contains("invalid") || lower.contains("not available")) {
        return (crate::t!("core.chat.claude.model_unavailable", detail = error.trim()), false);
    }
    (error.trim().to_string(), false)
}

pub async fn run_turn(spec: TurnSpec, cancel: CancellationToken, mut on_event: impl FnMut(TurnEvent)) -> TurnOutcome {
    let mut servers = json!({ "memory": { "type": "http", "url": spec.mcp_url } });
    let mut allowed = vec!["mcp__memory__*"];
    if let Some(url) = &spec.tools_url {
        servers["tools"] = json!({ "type": "http", "url": url });
        allowed.push("mcp__tools__*");
    }
    let mcp = json!({ "mcpServers": servers }).to_string();
    let allowed = allowed.join(",");
    let mut command = Command::new(&spec.exe);
    command
        .args(["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"])
        .args(["--model", &spec.model, "--effort", &spec.effort])
        .args(["--autocompact", &spec.context_tokens.to_string(), "--max-turns", &spec.max_turns.to_string()])
        .arg("--system-prompt-file")
        .arg(&spec.system_prompt)
        .args(["--mcp-config", &mcp, "--strict-mcp-config", "--tools", "", "--allowedTools", &allowed])
        .args(["--setting-sources", "local", "--system-prompt-snapshot", "off"]);
    if let Some(parent) = &spec.parent {
        command.args(["--resume", parent, "--fork-session"]);
    }
    command
        .current_dir(&spec.cwd)
        .env("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1")
        .env("MAX_MCP_OUTPUT_TOKENS", super::tool_output_tokens(spec.context_tokens).to_string())
        .env_remove("ANTHROPIC_API_KEY")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    hide(&mut command);
    let mut outcome = TurnOutcome::default();
    let mut child = match command.spawn() {
        Ok(c) => c,
        Err(e) => {
            outcome.error = Some(crate::t!("core.chat.start_failed", name = LABEL, detail = e));
            return outcome;
        }
    };
    let pid = child.id();
    if let Some(pid) = pid {
        crate::procs::register(pid);
    }
    let mut line = json!({ "type": "user", "message": { "role": "user", "content": content_blocks(&spec.input, &spec.reminder) } }).to_string();
    line.push('\n');
    super::engine::feed(child.stdin.take(), line.into_bytes());
    let stderr_task = super::engine::drain_tail(child.stderr.take());
    let Some(stdout) = child.stdout.take() else {
        super::engine::reap(&mut child, pid).await;
        outcome.error = Some(crate::t!("core.chat.output_unreadable", name = LABEL));
        return outcome;
    };
    let mut lines = BufReader::new(stdout).lines();
    let mut streaming_text = false;
    loop {
        let next = tokio::select! {
            _ = cancel.cancelled() => {
                let _ = child.start_kill();
                outcome.stopped = true;
                break;
            }
            line = tokio::time::timeout(super::engine::IDLE_LIMIT, lines.next_line()) => line,
        };
        let line = match next {
            Err(_) => {
                let _ = child.start_kill();
                outcome.error = Some(crate::t!("core.chat.idle_timeout", name = LABEL));
                break;
            }
            Ok(Ok(Some(l))) => l,
            Ok(Ok(None)) => break,
            Ok(Err(e)) => {
                outcome.error = Some(crate::t!("core.chat.output_unreadable_detail", name = LABEL, detail = e));
                break;
            }
        };
        let Ok(event) = serde_json::from_str::<Value>(&line) else { continue };
        match event.get("type").and_then(Value::as_str) {
            Some("system") if event.get("subtype").and_then(Value::as_str) == Some("init") => {
                if let Some(id) = event.get("session_id").and_then(Value::as_str) {
                    outcome.session = Some(id.to_string());
                }
            }
            Some("stream_event") => {
                let inner = event.get("event").cloned().unwrap_or(Value::Null);
                match inner.get("type").and_then(Value::as_str) {
                    Some("content_block_start") => {
                        streaming_text = inner.pointer("/content_block/type").and_then(Value::as_str) == Some("text");
                    }
                    Some("content_block_delta") if streaming_text => {
                        if let Some(text) = inner.pointer("/delta/text").and_then(Value::as_str) {
                            on_event(TurnEvent::TextDelta(text.to_string()));
                        }
                    }
                    Some("content_block_stop") => streaming_text = false,
                    _ => {}
                }
            }
            Some("assistant") => {
                for block in event.pointer("/message/content").and_then(Value::as_array).cloned().unwrap_or_default() {
                    match block.get("type").and_then(Value::as_str) {
                        Some("text") => {
                            if let Some(text) = block.get("text").and_then(Value::as_str) {
                                on_event(TurnEvent::TextBlock(text.to_string()));
                            }
                        }
                        Some("tool_use") => on_event(TurnEvent::ToolUse {
                            id: block.get("id").and_then(Value::as_str).unwrap_or_default().to_string(),
                            name: block.get("name").and_then(Value::as_str).unwrap_or_default().to_string(),
                            input: block.get("input").cloned().unwrap_or(Value::Null),
                        }),
                        _ => {}
                    }
                }
            }
            Some("user") => {
                for block in event.pointer("/message/content").and_then(Value::as_array).cloned().unwrap_or_default() {
                    if block.get("type").and_then(Value::as_str) == Some("tool_result") {
                        on_event(TurnEvent::ToolResult {
                            id: block.get("tool_use_id").and_then(Value::as_str).unwrap_or_default().to_string(),
                            text: tool_result_text(block.get("content").unwrap_or(&Value::Null)),
                            is_error: block.get("is_error").and_then(Value::as_bool).unwrap_or(false),
                        });
                    }
                }
            }
            Some("result") => {
                if let Some(id) = event.get("session_id").and_then(Value::as_str) {
                    outcome.session = Some(id.to_string());
                }
                let subtype = event.get("subtype").and_then(Value::as_str).unwrap_or("");
                let is_error = event.get("is_error").and_then(Value::as_bool).unwrap_or(false);
                let usage = event.get("usage").cloned().unwrap_or(Value::Null);
                outcome.usage = Some(json!({
                    "inputTokens": usage.get("input_tokens").and_then(Value::as_u64).unwrap_or(0)
                        + usage.get("cache_read_input_tokens").and_then(Value::as_u64).unwrap_or(0)
                        + usage.get("cache_creation_input_tokens").and_then(Value::as_u64).unwrap_or(0),
                    "outputTokens": usage.get("output_tokens").and_then(Value::as_u64).unwrap_or(0),
                    "turns": event.get("num_turns").and_then(Value::as_u64).unwrap_or(0),
                    "durationMs": event.get("duration_ms").and_then(Value::as_u64).unwrap_or(0),
                }));
                if subtype == "error_max_turns" {
                    outcome.error = Some(crate::t!("core.chat.turn_limit", limit = spec.max_turns));
                } else if is_error || subtype != "success" {
                    let message = event.get("result").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| subtype.replace('_', " "));
                    let (text, login) = friendly(&message);
                    outcome.error = Some(text);
                    outcome.needs_login = login;
                } else {
                    outcome.ok = true;
                }
            }
            _ => {}
        }
    }
    super::engine::reap(&mut child, pid).await;
    let stderr_text = tokio::time::timeout(Duration::from_secs(2), stderr_task).await.ok().and_then(|r| r.ok()).unwrap_or_default();
    if !outcome.ok && !outcome.stopped && outcome.error.is_none() {
        let joined = super::engine::last_lines(&stderr_text, 3, |_| true);
        let (text, login) = friendly(&if joined.is_empty() { crate::t!("core.chat.stopped_unexpectedly", name = LABEL) } else { joined });
        outcome.error = Some(text);
        outcome.needs_login = login;
    }
    outcome
}
