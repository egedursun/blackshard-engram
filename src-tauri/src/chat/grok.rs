use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio_util::sync::CancellationToken;

use super::engine::{hide, Issue, TurnEvent, TurnInput, TurnOutcome};
use crate::error::{AppError, AppResult};

const LABEL: &str = "Grok Build";
pub const LOGIN_ARGS: &[&str] = &["login", "--oauth"];
const MIN_MAJOR: u32 = 2;
const MEMORY_URL: &str = "BLACKSHARD_MEMORY_URL";
const TOOLS_URL: &str = "BLACKSHARD_TOOLS_URL";
const MCP_TOOLS: &str = "search_tool,use_tool";
const HIDDEN_TOOLS: [&str; 4] = ["search_tool", "McpAuth", "FetchMcpResource", "ListMcpResources"];
const REMOVED_TOOLS: &str = "FetchMcpResource,ListMcpResources";
const RULES_DIR: &str = "rules";
const RULES_FILE: &str = "blackshard.md";
const IMAGE_MARK: &str = "[image content will be provided separately]";
const OWN_TABLES: [&str; 4] = ["mcp_servers.memory", "mcp_servers.tools", "compat.claude", "compat.cursor"];
fn config() -> String {
    let (start, cap) = (crate::rules::LOCAL.engine_start_seconds, crate::rules::LOCAL.grok_tool_timeout_seconds);
    format!("[mcp_servers.memory]\nurl = \"${{BLACKSHARD_MEMORY_URL}}\"\nstartup_timeout_sec = {start}\ntool_timeout_sec = {cap}\n\n[mcp_servers.tools]\nurl = \"${{BLACKSHARD_TOOLS_URL}}\"\nstartup_timeout_sec = {start}\ntool_timeout_sec = {cap}\n\n{COMPAT}")
}

const COMPAT: &str = "[compat.claude]\nskills = false\nrules = false\nagents = false\nmcps = false\nhooks = false\n\n[compat.cursor]\nskills = false\nrules = false\nagents = false\nmcps = false\nhooks = false\n";
const QUIET: [(&str, &str); 19] = [
    ("GROK_DISABLE_AUTOUPDATER", "1"),
    ("GROK_MEMORY", "0"),
    ("GROK_SUBAGENTS", "0"),
    ("GROK_WORKFLOWS", "0"),
    ("GROK_GOAL", "0"),
    ("GROK_WEB_FETCH", "0"),
    ("GROK_LSP_TOOLS", "0"),
    ("GROK_WRITE_FILE", "0"),
    ("GROK_KEYBINDINGS", "0"),
    ("GROK_CLAUDE_SKILLS_ENABLED", "0"),
    ("GROK_CLAUDE_RULES_ENABLED", "0"),
    ("GROK_CLAUDE_AGENTS_ENABLED", "0"),
    ("GROK_CLAUDE_MCPS_ENABLED", "0"),
    ("GROK_CLAUDE_HOOKS_ENABLED", "0"),
    ("GROK_CURSOR_SKILLS_ENABLED", "0"),
    ("GROK_CURSOR_RULES_ENABLED", "0"),
    ("GROK_CURSOR_AGENTS_ENABLED", "0"),
    ("GROK_CURSOR_MCPS_ENABLED", "0"),
    ("GROK_CURSOR_HOOKS_ENABLED", "0"),
];
const SECRETS: [&str; 7] = ["XAI_API_KEY", "CURSOR_API_KEY", "CURSOR_AUTH_TOKEN", "GROK_AUTH", "GROK_AGENT", "GROK_SANDBOX", "GROK_DEFAULT_MODEL"];

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GrokStatus {
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub logged_in: bool,
    pub auth_method: Option<String>,
    pub account: Option<String>,
    pub usage: Option<GrokUsage>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GrokUsage {
    pub plan: String,
    pub period: Option<String>,
    pub used_percent: Option<f64>,
    pub resets_at: Option<String>,
    pub extra: Option<String>,
    pub extra_used_cents: Option<u64>,
    pub extra_limit_cents: Option<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GrokModel {
    pub id: String,
    pub name: String,
    pub default: bool,
    pub included: bool,
}

fn candidates() -> Vec<PathBuf> {
    let name = super::engine::exe_name("grok");
    let mut out = Vec::new();
    if let Some(dir) = std::env::var_os("GROK_HOME").filter(|d| !d.is_empty()) {
        out.push(PathBuf::from(dir).join("bin").join(&name));
    }
    if let Some(h) = super::engine::home() {
        out.push(h.join(".grok").join("bin").join(&name));
    }
    out.extend(super::engine::path_candidates("grok"));
    out
}

pub async fn locate() -> Option<PathBuf> {
    super::engine::installed("grok", candidates()).await
}

async fn capture(exe: &Path, args: &[&str], timeout: Duration) -> AppResult<(bool, String, String)> {
    super::engine::capture(LABEL, exe, args, None, timeout).await
}

async fn capture_in(exe: &Path, args: &[&str], home: &super::engine::Home, timeout: Duration) -> AppResult<(bool, String, String)> {
    super::engine::capture(LABEL, exe, args, Some(home), timeout).await
}

pub fn configured(current: &str) -> String {
    let mut kept: Vec<&str> = Vec::new();
    let mut skipping = false;
    for line in current.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            let name = trimmed.trim_start_matches('[').trim_end_matches(']').trim();
            skipping = OWN_TABLES.iter().any(|own| name == *own || name.strip_prefix(own).is_some_and(|rest| rest.starts_with('.')));
        }
        if !skipping {
            kept.push(line);
        }
    }
    let head = kept.join("\n");
    let head = head.trim_end();
    if head.is_empty() {
        config()
    } else {
        format!("{head}\n\n{}", config())
    }
}

fn version_of(text: &str) -> Option<String> {
    text.split_whitespace().find(|w| w.chars().next().is_some_and(|c| c.is_ascii_digit()) && w.contains('.')).map(|w| w.trim_end_matches([',', ';']).to_string())
}

fn current(version: &str) -> bool {
    version.split('.').next().and_then(|m| m.parse::<u32>().ok()).is_some_and(|major| major >= MIN_MAJOR)
}

fn usage_of(text: &str) -> Option<GrokUsage> {
    let parsed: Value = serde_json::from_str(text.trim()).ok()?;
    let plan = parsed.get("plan").and_then(Value::as_str).filter(|p| !p.trim().is_empty())?;
    let extra = parsed.get("payAsYouGo").filter(|v| v.is_object());
    Some(GrokUsage {
        plan: plan.to_string(),
        period: parsed.get("period").and_then(Value::as_str).map(str::to_string),
        used_percent: parsed.get("usedPercent").and_then(Value::as_f64),
        resets_at: parsed.get("resetsAt").and_then(Value::as_str).map(str::to_string),
        extra: extra.and_then(|e| e.get("mode")).and_then(Value::as_str).map(str::to_string),
        extra_used_cents: extra.and_then(|e| e.get("usedCents")).and_then(Value::as_u64),
        extra_limit_cents: extra.and_then(|e| e.get("limitCents")).and_then(Value::as_u64),
    })
}

pub async fn status(home: &super::engine::Home) -> GrokStatus {
    let Some(exe) = locate().await else { return GrokStatus::default() };
    let mut status = GrokStatus { path: Some(exe.to_string_lossy().into_owned()), ..Default::default() };
    status.version = capture(&exe, &["--version"], Duration::from_secs(crate::rules::LOCAL.engine_check_seconds as u64)).await.ok().and_then(|(_, out, _)| version_of(&out));
    if !status.version.as_deref().is_some_and(current) {
        status.error = Some(crate::t!("core.chat.grok.outdated", version = status.version.clone().unwrap_or_else(|| "?".into())));
        return status;
    }
    status.installed = true;
    match capture_in(&exe, &["whoami", "--format", "json"], home, Duration::from_secs(crate::rules::LOCAL.engine_command_seconds as u64)).await {
        Ok((_, out, _)) => {
            let parsed: Value = serde_json::from_str(out.trim()).unwrap_or(Value::Null);
            status.logged_in = parsed.get("isAuthenticated").and_then(Value::as_bool).unwrap_or(false);
            status.account = parsed.pointer("/userInfo/email").and_then(Value::as_str).map(str::to_string);
        }
        Err(e) => status.error = Some(e.to_string()),
    }
    if status.logged_in {
        if let Ok((true, out, _)) = capture_in(&exe, &["usage", "--json"], home, Duration::from_secs(crate::rules::LOCAL.engine_command_seconds as u64)).await {
            status.usage = usage_of(&out);
        }
    }
    status
}

pub async fn install(log: &Path) -> AppResult<()> {
    super::engine::run_installer(LABEL, "https://x.ai/cli/unified/install.sh", "https://x.ai/cli/unified/install.ps1", log).await?;
    if locate().await.is_none() {
        return Err(AppError::Model(crate::t!("core.chat.installed_missing", name = LABEL)));
    }
    Ok(())
}

pub async fn logout(exe: &Path, home: &super::engine::Home) -> AppResult<()> {
    let (ok, _, err) = capture_in(exe, &["logout"], home, Duration::from_secs(crate::rules::LOCAL.engine_command_seconds as u64)).await?;
    if !ok {
        return Err(AppError::Model(crate::t!("core.chat.grok.logout_failed", detail = err.trim())));
    }
    Ok(())
}

fn included(id: &str) -> bool {
    id.starts_with("grok-") || id.starts_with("composer")
}

fn parse_models(text: &str) -> Vec<GrokModel> {
    let mut listing = false;
    let mut out: Vec<GrokModel> = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.to_lowercase().starts_with("available models") {
            listing = true;
            continue;
        }
        if !listing || trimmed.is_empty() {
            continue;
        }
        let (rest, starred) = match (trimmed.strip_prefix("* "), trimmed.strip_prefix("- ")) {
            (Some(rest), _) => (rest, true),
            (_, Some(rest)) => (rest, false),
            _ => break,
        };
        let Some(id) = rest.split_whitespace().next() else { continue };
        if id == "default" || out.iter().any(|m| m.id == id) {
            continue;
        }
        out.push(GrokModel { id: id.to_string(), name: id.to_string(), default: starred || rest.contains("(default)"), included: included(id) });
    }
    out.sort_by_key(|m| (!m.default, !m.included));
    out
}

pub async fn models(exe: &Path, home: &super::engine::Home) -> AppResult<Vec<GrokModel>> {
    let (ok, out, err) = capture_in(exe, &["models"], home, Duration::from_secs(crate::rules::LOCAL.engine_models_seconds as u64)).await?;
    if !ok {
        return Err(AppError::Model(crate::t!("core.chat.grok.models_failed", detail = super::engine::last_lines(&format!("{err}\n{out}"), 3, |_| true))));
    }
    let list = parse_models(&out);
    if list.is_empty() {
        return Err(AppError::Model(crate::t!("core.chat.grok.models_unreadable")));
    }
    Ok(list)
}

fn isolate(command: &mut Command, memory: &str, tools: &str) {
    command.env(MEMORY_URL, memory).env(TOOLS_URL, tools).env("GROK_MAX_MCP_OUTPUT_BYTES", (crate::tools::pages::CLIENT_TOOL_TOKENS * 8).to_string());
    for (key, value) in QUIET {
        command.env(key, value);
    }
    for key in SECRETS {
        command.env_remove(key);
    }
}

fn closed_args(command: &mut Command, model: &str, effort: &str, max_turns: u32) {
    command.args(["--no-subagents", "--no-plan", "--no-memory", "--disable-web-search", "--max-turns", &max_turns.max(1).to_string()]);
    command.args(["-m", model, "--effort", effort]);
}

static STARTING: LazyLock<Mutex<HashMap<PathBuf, Arc<tokio::sync::Mutex<()>>>>> = LazyLock::new(Default::default);

fn starting_gate(home: &Path) -> Arc<tokio::sync::Mutex<()>> {
    crate::state::lock(&STARTING).entry(home.to_path_buf()).or_default().clone()
}

fn rules_path(home: &Path) -> PathBuf {
    home.join(RULES_DIR).join(RULES_FILE)
}

fn place_rules(home: &Path, prompt: &str) -> std::io::Result<()> {
    let path = rules_path(home);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(path, prompt)
}

fn clear_rules(home: &Path) {
    let _ = std::fs::remove_file(rules_path(home));
}

pub struct TurnSpec {
    pub exe: PathBuf,
    pub cwd: PathBuf,
    pub home: super::engine::Home,
    pub system_prompt: PathBuf,
    pub mcp_url: String,
    pub tools_url: Option<String>,
    pub busy: Option<String>,
    pub idle: Duration,
    pub model: String,
    pub effort: String,
    pub max_turns: u32,
    pub input: TurnInput,
    pub reminder: String,
}

fn friendly(error: &str) -> (String, Option<Issue>) {
    let lower = error.to_lowercase();
    if lower.contains("not signed in") || lower.contains("not logged in") || lower.contains("grok login") || lower.contains("401") || lower.contains("unauthorized") || lower.contains("sign in again") || lower.contains("authentication failed") {
        return (crate::t!("core.chat.grok.not_logged_in"), Some(Issue::Connection));
    }
    if lower.contains("usage limit") || lower.contains("rate limit") || lower.contains("429") || lower.contains("quota") || lower.contains("limit reached") || lower.contains("spending") || lower.contains("insufficient") {
        return (crate::t!("core.chat.grok.rate_limit", detail = error.trim()), None);
    }
    if lower.contains("cannot use this model") || lower.contains("model") && (lower.contains("not found") || lower.contains("unknown") || lower.contains("not available") || lower.contains("not allowed")) {
        return (crate::t!("core.chat.grok.model_unavailable", detail = error.trim()), Some(Issue::Model));
    }
    if lower.contains("context window") || lower.contains("prompt is too long") || lower.contains("context length") {
        return (crate::t!("core.chat.grok.context_full"), None);
    }
    (error.trim().to_string(), None)
}

fn block_text(item: &Value) -> Option<String> {
    match item.get("type").and_then(Value::as_str) {
        Some("text") => item.get("text").and_then(Value::as_str).map(str::to_string),
        Some("image") => Some("[image]".into()),
        Some("content") => item.get("content").and_then(block_text),
        _ => None,
    }
}

fn output_text(output: &Value) -> String {
    match output {
        Value::String(s) => s.clone(),
        Value::Array(items) => items.iter().filter_map(|i| block_text(i).or_else(|| i.as_str().map(str::to_string))).collect::<Vec<_>>().join("\n"),
        Value::Object(map) => match ["OkayOutput", "Error", "ErrorOutput", "content", "text"].iter().find_map(|k| map.get(*k)) {
            Some(inner) => output_text(inner),
            None if map.len() == 1 => map.values().next().map(output_text).unwrap_or_default(),
            None => output.to_string(),
        },
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

fn result_text(update: &Value) -> String {
    let blocks: Vec<String> = update.get("content").and_then(Value::as_array).map(|items| items.iter().filter_map(block_text).collect()).unwrap_or_default();
    let Some(output) = update.pointer("/rawOutput/output") else {
        let content = blocks.join("\n");
        return if content.is_empty() { output_text(update.get("rawOutput").unwrap_or(&Value::Null)) } else { content };
    };
    let text = output_text(output);
    let mut lines: Vec<&str> = text.lines().filter(|l| l.trim() != IMAGE_MARK).collect();
    let images = blocks.iter().filter(|b| *b == "[image]").count();
    lines.extend(std::iter::repeat_n("[image]", images));
    lines.join("\n")
}

fn hidden_tool(name: &str, raw: &Value) -> bool {
    HIDDEN_TOOLS.contains(&name) || name == "use_tool" && raw.get("tool_name").and_then(Value::as_str).is_some_and(|t| t.ends_with("__mcp_auth"))
}

fn tool_of(name: &str, raw: &Value) -> (String, Value) {
    if name == "use_tool" {
        if let Some(full) = raw.get("tool_name").and_then(Value::as_str) {
            let input = raw.get("tool_input").cloned().unwrap_or_else(|| raw.clone());
            let name = match full.split_once("__") {
                Some((server, tool)) => format!("mcp__{server}__{tool}"),
                None => full.to_string(),
            };
            return (name, input);
        }
    }
    (name.to_string(), raw.clone())
}

fn spent(event: &Value, started: std::time::Instant) -> Option<Value> {
    let usage = event.get("usage").filter(|u| u.is_object())?;
    let n = |k: &str| usage.get(k).and_then(Value::as_u64).unwrap_or(0);
    Some(json!({
        "inputTokens": n("input_tokens") + n("cache_read_input_tokens") + n("cache_creation_input_tokens"),
        "cachedTokens": n("cache_read_input_tokens"),
        "outputTokens": n("output_tokens"),
        "turns": event.get("num_turns").and_then(Value::as_u64).unwrap_or(0),
        "durationMs": started.elapsed().as_millis() as u64,
    }))
}

fn flush(segment: &mut String, on_event: &mut impl FnMut(TurnEvent)) {
    if !segment.trim().is_empty() {
        on_event(TurnEvent::TextBlock(std::mem::take(segment)));
    }
    segment.clear();
}

fn noise(line: &str) -> bool {
    let lower = line.trim_start().to_lowercase();
    lower.starts_with("warning:") || lower.starts_with("hooks loaded")
}

pub async fn run_turn(spec: TurnSpec, cancel: CancellationToken, mut on_event: impl FnMut(TurnEvent)) -> TurnOutcome {
    let mut command = Command::new(&spec.exe);
    spec.home.apply(&mut command);
    isolate(&mut command, &spec.mcp_url, spec.tools_url.as_deref().unwrap_or(""));
    command.args(["-p", "--output-format", "streaming-json", "--tools", MCP_TOOLS, "--disallowed-tools", REMOVED_TOOLS, "--permission-mode", "dontAsk", "--allow", "MCPTool(memory__*)"]);
    if spec.tools_url.is_some() {
        command.args(["--allow", "MCPTool(tools__*)"]);
    }
    closed_args(&mut command, &spec.model, &spec.effort, spec.max_turns);
    for image in &spec.input.images {
        command.arg("--image").arg(image);
    }
    command.current_dir(&spec.cwd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    hide(&mut command);
    let mut outcome = TurnOutcome::default();
    let prompt = match std::fs::read_to_string(&spec.system_prompt) {
        Ok(p) => p,
        Err(e) => {
            outcome.error = Some(crate::t!("core.chat.start_failed", name = LABEL, detail = e));
            return outcome;
        }
    };
    let grok_home = spec.home.grok();
    let gate = starting_gate(&grok_home);
    let mut starting = Some(gate.lock().await);
    if let Err(e) = place_rules(&grok_home, &prompt) {
        outcome.error = Some(crate::t!("core.chat.start_failed", name = LABEL, detail = e));
        return outcome;
    }
    let mut child = match command.spawn() {
        Ok(c) => c,
        Err(e) => {
            clear_rules(&grok_home);
            outcome.error = Some(crate::t!("core.chat.start_failed", name = LABEL, detail = e));
            return outcome;
        }
    };
    let pid = child.id();
    if let Some(pid) = pid {
        crate::procs::register(pid);
    }
    super::engine::feed(child.stdin.take(), spec.input.prompt_text(&spec.reminder).into_bytes());
    let stderr_task = super::engine::drain_tail(child.stderr.take());
    let Some(stdout) = child.stdout.take() else {
        super::engine::reap(&mut child, pid).await;
        outcome.error = Some(crate::t!("core.chat.output_unreadable", name = LABEL));
        return outcome;
    };
    let started = std::time::Instant::now();
    let mut lines = BufReader::new(stdout).lines();
    let mut segment = String::new();
    let mut hidden: HashSet<String> = HashSet::new();
    let mut shown: HashSet<String> = HashSet::new();
    let mut finished: HashSet<String> = HashSet::new();
    let mut ended = false;
    loop {
        let next = tokio::select! {
            _ = cancel.cancelled() => {
                super::engine::stop(&mut child);
                outcome.stop();
                break;
            }
            line = tokio::time::timeout(spec.idle, lines.next_line()) => line,
        };
        if starting.is_some() && next.is_ok() {
            clear_rules(&grok_home);
            starting = None;
        }
        let line = match next {
            Err(_) if spec.busy.as_deref().is_some_and(crate::tools::approval::is_busy) || spec.tools_url.as_deref().is_some_and(crate::tools::approval::busy_url) => continue,
            Err(_) => {
                super::engine::stop(&mut child);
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
            Some("text") => {
                if let Some(delta) = event.get("data").and_then(Value::as_str).filter(|d| !d.is_empty()) {
                    segment.push_str(delta);
                    on_event(TurnEvent::TextDelta(delta.to_string()));
                }
            }
            Some("tool_call") => {
                let id = event.get("toolCallId").and_then(Value::as_str).unwrap_or_default().to_string();
                if id.is_empty() || hidden.contains(&id) || shown.contains(&id) {
                    continue;
                }
                flush(&mut segment, &mut on_event);
                let name = event.get("toolName").or_else(|| event.get("title")).and_then(Value::as_str).unwrap_or_default();
                let raw = event.get("rawInput").unwrap_or(&Value::Null);
                if hidden_tool(name, raw) {
                    hidden.insert(id);
                    continue;
                }
                let (name, input) = tool_of(name, raw);
                shown.insert(id.clone());
                on_event(TurnEvent::ToolUse { id, name, input });
            }
            Some("tool_call_update") => {
                let id = event.get("toolCallId").and_then(Value::as_str).unwrap_or_default().to_string();
                let status = event.get("status").and_then(Value::as_str).unwrap_or_default();
                if !shown.contains(&id) || finished.contains(&id) || !matches!(status, "completed" | "failed") {
                    continue;
                }
                finished.insert(id.clone());
                let is_error = status == "failed" || event.pointer("/rawOutput/is_error").and_then(Value::as_bool).unwrap_or(false);
                on_event(TurnEvent::ToolResult { id, text: result_text(&event), is_error });
            }
            Some("end") => {
                ended = true;
                flush(&mut segment, &mut on_event);
                if let Some(id) = event.get("sessionId").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                    outcome.session = Some(id.to_string());
                }
                outcome.usage = spent(&event, started).or(outcome.usage.take());
                match event.get("stopReason").and_then(Value::as_str).unwrap_or("end_turn") {
                    "end_turn" | "max_tokens" | "refusal" | "stop_sequence" if outcome.error.is_none() => outcome.complete(),
                    "end_turn" | "max_tokens" | "refusal" | "stop_sequence" => {}
                    "max_turn_requests" => outcome.step_limit(spec.max_turns),
                    "cancelled" if cancel.is_cancelled() => outcome.stop(),
                    reason => {
                        let detail = event.get("error").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| crate::t!("core.chat.grok.incomplete", reason = reason.replace('_', " ")));
                        let (text, issue) = friendly(&detail);
                        outcome.error = Some(text);
                        outcome.issue = issue;
                    }
                }
            }
            Some("error") => {
                ended = true;
                flush(&mut segment, &mut on_event);
                if let Some(id) = event.get("sessionId").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                    outcome.session = Some(id.to_string());
                }
                outcome.usage = spent(&event, started).or(outcome.usage.take());
                let message = event.get("message").and_then(Value::as_str).unwrap_or_default();
                let (text, issue) = friendly(if message.trim().is_empty() { "" } else { message });
                outcome.error = Some(if text.is_empty() { crate::t!("core.chat.stopped_unexpectedly", name = LABEL) } else { text });
                outcome.issue = issue;
                outcome.fail();
            }
            _ => {}
        }
    }
    if starting.take().is_some() {
        clear_rules(&grok_home);
    }
    if !ended && !outcome.stopped {
        flush(&mut segment, &mut on_event);
    }
    super::engine::reap(&mut child, pid).await;
    let stderr_text = tokio::time::timeout(Duration::from_secs(crate::rules::LOCAL.engine_stderr_seconds as u64), stderr_task).await.ok().and_then(|r| r.ok()).unwrap_or_default();
    if outcome.stopped {
        outcome.fail();
        outcome.end = super::engine::End::Stopped;
        outcome.error = None;
        outcome.issue = None;
    } else if !outcome.ok && outcome.error.is_none() {
        let joined = super::engine::last_lines(&stderr_text, 3, |l| !noise(l));
        let (text, issue) = friendly(&if joined.is_empty() { crate::t!("core.chat.stopped_unexpectedly", name = LABEL) } else { joined });
        outcome.error = Some(text);
        outcome.issue = issue;
    }
    outcome
}

fn completed(stdout: &[u8]) -> Option<super::Completed> {
    let parsed: Value = serde_json::from_slice(stdout).ok()?;
    if parsed.get("type").and_then(Value::as_str) == Some("error") || parsed.get("is_error").and_then(Value::as_bool).unwrap_or(false) {
        return None;
    }
    let text = parsed.get("result").or_else(|| parsed.get("text")).and_then(Value::as_str)?.to_string();
    let n = |k: &str| parsed.pointer(&format!("/usage/{k}")).and_then(Value::as_i64).unwrap_or(0);
    let cached = n("cache_read_input_tokens");
    let tokens = super::counted(n("input_tokens") + cached + n("cache_creation_input_tokens"), cached, n("output_tokens"));
    Some(super::Completed { text, tokens })
}

pub async fn quick_complete(exe: &Path, cwd: &Path, home: &super::engine::Home, model: &str, prompt_file: &Path, input: &str, timeout: Duration) -> Option<super::Completed> {
    let mut command = Command::new(exe);
    home.apply(&mut command);
    isolate(&mut command, "", "");
    command.args(["-p", "--output-format", "json", "--tools", HIDDEN_TOOLS[0], "--disallowed-tools", MCP_TOOLS, "--permission-mode", "dontAsk"]);
    closed_args(&mut command, model, "low", 1);
    let instructions = std::fs::read_to_string(prompt_file).unwrap_or_default();
    let input = if instructions.trim().is_empty() { input.to_string() } else { format!("{}\n\n{input}", instructions.trim()) };
    command.current_dir(cwd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
    hide(&mut command);
    let mut child = command.spawn().ok()?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(input.as_bytes()).await;
        let _ = stdin.shutdown().await;
    }
    let pid = child.id();
    let Ok(output) = tokio::time::timeout(timeout, child.wait_with_output()).await else {
        super::engine::kill_tree(pid);
        return None;
    };
    completed(&output.ok()?.stdout)
}

pub async fn quick_title(exe: &Path, cwd: &Path, home: &super::engine::Home, model: &str, prompt_file: &Path, first_message: &str) -> Option<String> {
    let excerpt: String = first_message.chars().take(crate::rules::LOCAL.title_excerpt_chars as usize).collect();
    let message = quick_complete(exe, cwd, home, model, prompt_file, &crate::t!("ai.chat.title_input", text = excerpt), Duration::from_secs(crate::rules::LOCAL.title_seconds as u64)).await?;
    super::claude::clean_title(&message.text)
}

pub async fn forget(exe: &Path, home: &super::engine::Home, id: &str) {
    let mut command = Command::new(exe);
    home.apply(&mut command);
    command.args(["sessions", "delete", id]).env("GROK_DISABLE_AUTOUPDATER", "1").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
    hide(&mut command);
    let _ = tokio::time::timeout(Duration::from_secs(crate::rules::LOCAL.engine_command_seconds as u64), command.status()).await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_profile_config_keeps_the_persons_settings_and_owns_only_its_servers_and_compat_tables() {
        assert_eq!(configured(""), config());
        let theirs = "[cli]\nchannel = \"unified\"\n\n[mcp_servers.memory]\nurl = \"http://eski\"\n\n[mcp_servers.memory.headers]\nx = \"y\"\n\n[mcp_servers.linear]\nurl = \"https://mcp.linear.app/mcp\"\n";
        let once = configured(theirs);
        assert!(once.starts_with("[cli]\nchannel = \"unified\"\n\n[mcp_servers.linear]") && once.ends_with(&config()), "{once}");
        assert!(!once.contains("eski") && !once.contains("x = \"y\""), "an old copy of an owned table is replaced whole");
        assert_eq!(configured(&once), once, "writing it again changes nothing");
        assert!(config().contains("${BLACKSHARD_MEMORY_URL}") && config().contains("${BLACKSHARD_TOOLS_URL}") && config().contains("mcps = false") && config().contains("tool_timeout_sec = 2147483\n"));
        assert_eq!(version_of("grok 2.0.25 (d45bc0d81417, public 1.0.116) [unified]").as_deref(), Some("2.0.25"));
        assert!(current("2.0.25") && current("10.1.0") && !current("1.0.45") && !current("x"));
        assert_eq!(version_of("grok"), None);
    }

    #[test]
    fn the_plan_and_the_model_list_are_read_from_the_cli_text() {
        let usage = usage_of(r#"{"status":"ok","plan":"Premium","period":"weekly","usedPercent":12.5,"resetsAt":"2026-12-22T18:40:20Z","payAsYouGo":{"mode":"limited","usedCents":40,"limitCents":500}}"#).unwrap();
        assert_eq!((usage.plan.as_str(), usage.used_percent, usage.extra.as_deref(), usage.extra_used_cents, usage.extra_limit_cents), ("Premium", Some(12.5), Some("limited"), Some(40), Some(500)));
        assert!(usage_of(r#"{"status":"ok","plan":"Free","payAsYouGo":{"mode":"disabled"}}"#).unwrap().extra_limit_cents.is_none());
        assert!(usage_of("{}").is_none() && usage_of("bozuk").is_none());
        let listing = "You are logged in with cursor.com.\n\nDefault model: grok-4.7\n\nAvailable models:\n  - default\n  - claude-opus-5-5\n  * grok-4.7 (default)\n  - composer-2.5\n  - claude-opus-5-5\n\nTip: use /model\n";
        let models = parse_models(listing);
        let ids: Vec<&str> = models.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids, ["grok-4.7", "composer-2.5", "claude-opus-5-5"], "the default comes first, then what the plan includes, and the router alias and repeats are left out");
        assert!(models[0].default && models[0].included && models[1].included && !models[2].included);
        assert!(parse_models("Not logged in\n").is_empty());
    }

    #[test]
    fn tool_calls_results_and_failures_are_read_in_every_shape() {
        assert_eq!(tool_of("use_tool", &json!({ "tool_name": "memory__memory_search", "tool_input": { "q": "deniz" } })), ("mcp__memory__memory_search".to_string(), json!({ "q": "deniz" })));
        assert_eq!(tool_of("use_tool", &json!({ "tool_name": "tek", "tool_input_file": "/tmp/a.json" })).0, "tek");
        assert_eq!(tool_of("read_file", &json!({ "path": "a" })), ("read_file".to_string(), json!({ "path": "a" })));
        assert_eq!(result_text(&json!({ "rawOutput": { "type": "MCP", "output": { "OkayOutput": "bulundu" } } })), "bulundu");
        assert_eq!(result_text(&json!({ "rawOutput": { "type": "MCP", "output": { "Error": "bozuldu" }, "is_error": true } })), "bozuldu");
        assert_eq!(result_text(&json!({ "rawOutput": { "output": { "OkayOutput": [{ "type": "text", "text": "a" }, { "type": "image" }] } } })), "a\n[image]");
        let photo = json!({ "content": [{ "type": "content", "content": { "type": "image", "data": "AAAA", "mimeType": "image/jpeg" } }], "rawOutput": { "type": "MCP", "output": { "OkayOutput": "Fotoğraf 1\nikinci\n[image content will be provided separately]" } } });
        assert_eq!(result_text(&photo), "Fotoğraf 1\nikinci\n[image]", "an image the tool showed reads as it does for the other engines");
        assert!(hidden_tool("search_tool", &Value::Null) && hidden_tool("McpAuth", &Value::Null) && hidden_tool("use_tool", &json!({ "tool_name": "memory__mcp_auth" })));
        assert!(!hidden_tool("use_tool", &json!({ "tool_name": "memory__memory_search" })));
        assert_eq!(result_text(&json!({ "content": [{ "type": "content", "content": { "type": "text", "text": "içerik" } }], "rawOutput": null })), "içerik");
        assert_eq!(result_text(&json!({ "rawOutput": { "lines": 4 } })), "4");
        assert_eq!(result_text(&json!({})), "");
        assert_eq!(friendly("Not signed in. To authenticate without a browser, run:\n  grok login --device-code").1, Some(Issue::Connection));
        assert_eq!(friendly("Couldn't create session: Invalid params: \"Cannot use this model: x\"").1, Some(Issue::Model));
        assert!(friendly("weekly usage limit reached").0.contains("usage limit reached"));
        assert_eq!(friendly(" başka ").0, "başka");
        assert!(noise("warning: This session's replaced system prompt does not apply") && !noise("Error: boom"));
    }

    mod integration {
        use super::*;
        use crate::testing::{lines, FakeCli, TempDir};

        fn spec(cli: &FakeCli, dir: &Path, tools: bool) -> TurnSpec {
            std::fs::write(dir.join("system.md"), "Sen Elif'sin.").unwrap();
            TurnSpec {
                exe: cli.exe.clone(),
                cwd: dir.to_path_buf(),
                home: crate::chat::engine::Home::at(dir.join("engines")),
                system_prompt: dir.join("system.md"),
                mcp_url: "http://127.0.0.1:1/memory".into(),
                tools_url: tools.then(|| "http://127.0.0.1:1/s/x/mcp".to_string()),
                busy: None,
                idle: crate::chat::engine::idle_limit(),
                model: "grok-test".into(),
                effort: "high".into(),
                max_turns: 7,
                input: TurnInput { text: "Merhaba".into(), images: vec![dir.join("foto.jpg")], history: Some("önceki konuşma".into()) },
                reminder: "hatırlatma".into(),
            }
        }

        async fn turn(cli: &FakeCli, dir: &Path, tools: bool) -> (TurnOutcome, Vec<TurnEvent>) {
            let mut events = Vec::new();
            let outcome = run_turn(spec(cli, dir, tools), CancellationToken::new(), |e| events.push(e)).await;
            (outcome, events)
        }

        fn call(id: &str, name: &str, input: Value) -> Value {
            json!({ "type": "tool_call", "toolCallId": id, "title": name, "kind": name, "status": "pending", "toolName": name, "rawInput": input, "content": [], "locations": [] })
        }

        fn update(id: &str, status: Option<&str>, output: Value) -> Value {
            json!({ "type": "tool_call_update", "toolCallId": id, "status": status, "content": [], "rawOutput": output, "locations": [] })
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_grok_turn_streams_text_and_memory_tools_and_never_sees_a_key_or_the_persons_other_agents() {
            std::env::set_var("XAI_API_KEY", "xai-gizli");
            std::env::set_var("CURSOR_API_KEY", "cursor-gizli");
            let dir = TempDir::new("grok-turn");
            let events = [
                json!({ "type": "available_commands", "tools": ["search_tool", "use_tool"], "commands": [] }),
                json!({ "type": "thought", "data": "düşünüyorum" }),
                json!({ "type": "text", "data": "Bakı" }),
                json!({ "type": "text", "data": "yorum." }),
                json!({ "type": "usage", "usage": { "input_tokens": 0, "output_tokens": 0 } }),
                call("s1\nfc_1", "search_tool", json!({ "query": "memory__memory_search" })),
                update("s1\nfc_1", None, Value::Null),
                update("s1\nfc_1", Some("completed"), json!({ "type": "SearchTool", "result_count": 1, "content": "{}" })),
                call("u1", "use_tool", json!({ "tool_name": "memory__memory_search", "tool_input": { "q": "deniz" } })),
                update("u1", None, Value::Null),
                update("u1", Some("completed"), json!({ "type": "MCP", "tool_name": "memory_search", "server_name": "memory", "output": { "OkayOutput": "Kaş'ta dalış" } })),
                call("u2", "use_tool", json!({ "tool_name": "tools__clock", "tool_input": {} })),
                update("u2", Some("failed"), json!({ "type": "MCP", "output": { "Error": "olmadı" }, "is_error": true })),
                json!({ "type": "text", "data": "Kaş'ta dalış yaptın." }),
                json!({ "type": "usage", "usage": { "input_tokens": 20, "output_tokens": 6 } }),
                json!({ "type": "end", "stopReason": "end_turn", "sessionId": "oturum-1", "requestId": "r", "usage": { "input_tokens": 20, "cache_read_input_tokens": 30, "cache_creation_input_tokens": 1, "output_tokens": 6 }, "num_turns": 3 }),
            ];
            let cli = FakeCli::new(&dir, "grok", "grok 2.0.25 (abc) [unified]", &lines(&events), "warning: This session's replaced system prompt does not apply\n", 0, false);
            let (outcome, seen) = turn(&cli, &dir, true).await;
            assert!(outcome.ok, "{:?}", outcome.error);
            assert_eq!(outcome.session.as_deref(), Some("oturum-1"));
            let usage = outcome.usage.unwrap();
            assert_eq!((usage["inputTokens"].as_u64(), usage["cachedTokens"].as_u64(), usage["outputTokens"].as_u64(), usage["turns"].as_u64()), (Some(51), Some(30), Some(6), Some(3)));
            let kinds: Vec<String> = seen.iter().map(|e| format!("{e:?}").split(['(', ' ']).next().unwrap().to_string()).collect();
            assert_eq!(kinds, ["TextDelta", "TextDelta", "TextBlock", "ToolUse", "ToolResult", "ToolUse", "ToolResult", "TextDelta", "TextBlock"], "the tool search stays out of sight and each stretch of text closes before a tool");
            assert!(matches!(&seen[2], TurnEvent::TextBlock(t) if t == "Bakıyorum."));
            assert!(seen.iter().any(|e| matches!(e, TurnEvent::ToolUse { name, input, .. } if name == "mcp__memory__memory_search" && input["q"] == "deniz")));
            assert!(seen.iter().any(|e| matches!(e, TurnEvent::ToolResult { text, is_error: false, .. } if text == "Kaş'ta dalış")));
            assert!(seen.iter().any(|e| matches!(e, TurnEvent::ToolResult { text, is_error: true, .. } if text == "olmadı")));
            let args = cli.args();
            let after = |flag: &str| args.iter().position(|a| a == flag).map(|i| args[i + 1].clone());
            assert_eq!(args.first().map(String::as_str), Some("-p"), "the prompt is read from stdin");
            assert_eq!((after("--output-format").as_deref(), after("--tools").as_deref(), after("--permission-mode").as_deref()), (Some("streaming-json"), Some("search_tool,use_tool"), Some("dontAsk")));
            assert_eq!(after("--disallowed-tools").as_deref(), Some("FetchMcpResource,ListMcpResources"));
            assert!(args.windows(2).any(|w| w == ["--allow", "MCPTool(memory__*)"]) && args.windows(2).any(|w| w == ["--allow", "MCPTool(tools__*)"]));
            assert_eq!((after("-m").as_deref(), after("--effort").as_deref(), after("--max-turns").as_deref()), (Some("grok-test"), Some("high"), Some("7")));
            assert!(!args.iter().any(|a| a == "--resume" || a == "--fork-session"), "every turn is a new Grok session: a resumed one keeps the rules it started with");
            assert!(args.windows(2).any(|w| w[0] == "--image" && w[1].ends_with("foto.jpg")));
            assert!(!args.iter().any(|a| a.starts_with("--system-prompt")), "grok-4.7 on Cursor-managed inference ignores a replaced system prompt; the prompt goes in as rules");
            assert!(!rules_path(&dir.join("engines").join("grok")).exists(), "the rules file is gone once Grok has started");
            for flag in ["--no-subagents", "--no-plan", "--no-memory", "--disable-web-search"] {
                assert!(args.iter().any(|a| a == flag), "{flag}");
            }
            let env = cli.env();
            assert!(!env.contains("xai-gizli") && !env.contains("cursor-gizli"), "keys in the environment never reach the CLI");
            assert!(env.contains(&format!("GROK_HOME={}", dir.join("engines").join("grok").display())), "each profile signs in in its own folder");
            assert!(env.contains("BLACKSHARD_MEMORY_URL=http://127.0.0.1:1/memory") && env.contains("BLACKSHARD_TOOLS_URL=http://127.0.0.1:1/s/x/mcp"));
            for (key, value) in QUIET {
                assert!(env.contains(&format!("{key}={value}")), "{key}");
            }
            let written = std::fs::read_to_string(dir.join("engines").join("grok").join("config.toml")).unwrap();
            assert!(written.ends_with(&config()), "the profile's Grok home names the memory and tool servers");
            assert!(cli.stdin().starts_with("önceki konuşma") && cli.stdin().contains("Merhaba") && cli.stdin().ends_with("hatırlatma"));
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn failures_from_grok_become_plain_reasons() {
            let dir = TempDir::new("grok-fail");
            let ended = |reason: &str| lines(&[json!({ "type": "text", "data": "yarım" }), json!({ "type": "max_turns_reached" }), json!({ "type": "end", "stopReason": reason, "sessionId": "s" })]);
            let limit = FakeCli::new(&dir, "limit", "grok 2.0.25", &ended("max_turn_requests"), "Error: max turns reached\n", 1, false);
            let (outcome, seen) = turn(&limit, &dir, false).await;
            assert_eq!(outcome.end, crate::chat::engine::End::StepLimit);
            assert!(!outcome.ok && outcome.error.unwrap().contains('7'), "the turn limit is named");
            assert!(matches!(seen.last(), Some(TurnEvent::TextBlock(t)) if t == "yarım"), "the text written before the limit is kept");
            assert!(!limit.args().iter().any(|a| a == "MCPTool(tools__*)"), "without a tool server only memory is allowed");
            let odd = FakeCli::new(&dir, "odd", "grok 2.0.25", &ended("hook_blocked"), "", 0, false);
            assert!(turn(&odd, &dir, false).await.0.error.unwrap().contains("hook blocked"));
            let login = FakeCli::new(&dir, "login", "grok 2.0.25", &lines(&[json!({ "type": "error", "message": "Not signed in. To authenticate without a browser, run:\n  grok login --device-code" })]), "", 1, false);
            assert!(turn(&login, &dir, false).await.0.needs_login());
            let model = FakeCli::new(&dir, "model", "grok 2.0.25", &lines(&[json!({ "type": "error", "message": "Couldn't create session: Invalid params: \"Cannot use this model: grok-yok\"" })]), "", 1, false);
            assert_eq!(turn(&model, &dir, false).await.0.issue, Some(Issue::Model));
            let crashed = FakeCli::new(&dir, "crashed", "grok 2.0.25", "", "warning: replaced system prompt\nweekly usage limit reached\n", 1, false);
            let (outcome, _) = turn(&crashed, &dir, false).await;
            assert!(outcome.error.unwrap().contains("weekly usage limit reached"), "the end of stderr explains a crash, without its warnings");
            let silent = FakeCli::new(&dir, "silent", "grok 2.0.25", "", "", 1, false);
            assert!(turn(&silent, &dir, false).await.0.error.unwrap().contains("Grok Build"));
            let mut gone = spec(&silent, &dir, false);
            gone.exe = dir.join("yok");
            assert!(run_turn(gone, CancellationToken::new(), |_| {}).await.error.unwrap().contains("Grok Build"));
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_starting_turn_has_the_rules_file_to_itself() {
            let dir = TempDir::new("grok-rules");
            let home = dir.join("grok");
            let gate = starting_gate(&home);
            let held = gate.lock().await;
            place_rules(&home, "Sen Elif'sin.").unwrap();
            assert!(Arc::ptr_eq(&gate, &starting_gate(&home)), "one gate per Grok home");
            assert!(starting_gate(&home).try_lock().is_err(), "a second turn waits until the first one has started");
            assert_eq!(std::fs::read_to_string(rules_path(&home)).unwrap(), "Sen Elif'sin.");
            clear_rules(&home);
            drop(held);
            assert!(!rules_path(&home).exists());
            assert!(starting_gate(&home).try_lock().is_ok());
            assert!(!Arc::ptr_eq(&gate, &starting_gate(&dir.join("başka"))), "another profile starts on its own");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn stopping_the_turn_stops_grok() {
            let dir = TempDir::new("grok-stop");
            let cli = FakeCli::new(&dir, "hang", "grok 2.0.25", &lines(&[json!({ "type": "text", "data": "ilk" })]), "", 0, true);
            let cancel = CancellationToken::new();
            let stop = cancel.clone();
            let outcome = run_turn(spec(&cli, &dir, false), cancel, move |e| {
                if matches!(e, TurnEvent::TextDelta(_)) {
                    stop.cancel();
                }
            })
            .await;
            assert!(outcome.stopped && !outcome.ok && outcome.error.is_none());
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn status_models_titles_sign_out_and_forgetting_go_through_the_profiles_own_grok_home() {
            std::env::set_var("XAI_API_KEY", "xai-gizli");
            let dir = TempDir::new("grok-quick");
            let home = crate::chat::engine::Home::at(dir.join("engines"));
            let old = FakeCli::new(&dir.join("old"), "grok", "grok-cli 1.0.45", "", "", 0, false);
            crate::chat::engine::test_cli::set("grok", Some(old.exe.clone()));
            let found = status(&home).await;
            assert!(!found.installed && found.error.unwrap().contains("1.0.45"), "an older or unrelated grok asks for Grok Build 2");
            let who = json!({ "status": "authenticated", "isAuthenticated": true, "userInfo": { "email": "kisi@ornek.com" } });
            let signed = FakeCli::new(&dir.join("signed"), "grok", "grok 2.0.25 (abc) [unified]", &who.to_string(), "", 0, false);
            crate::chat::engine::test_cli::set("grok", Some(signed.exe.clone()));
            let found = status(&home).await;
            assert!(found.installed && found.logged_in && found.error.is_none(), "{:?}", found.error);
            assert_eq!((found.version.as_deref(), found.account.as_deref()), (Some("2.0.25"), Some("kisi@ornek.com")));
            assert_eq!(signed.args(), ["usage", "--json"], "a signed-in profile also reads its plan");
            let out = FakeCli::new(&dir.join("out"), "grok", "grok 2.0.25", "Error: Not signed in.\n", "", 1, false);
            crate::chat::engine::test_cli::set("grok", Some(out.exe.clone()));
            let found = status(&home).await;
            assert!(found.installed && !found.logged_in && found.usage.is_none());
            crate::chat::engine::forget(vec![("grok".into(), "0b1c-22".into()), ("grok".into(), "../x".into())], Vec::new(), home.clone()).await;
            assert_eq!(out.args(), ["sessions", "delete", "0b1c-22"], "a forgotten reply's session is deleted from the profile's Grok home");
            assert!(out.env().contains(&format!("GROK_HOME={}", home.grok().display())));
            crate::chat::engine::test_cli::set("grok", None);
            let listing = FakeCli::new(&dir, "models", "grok 2.0.25", "Available models:\n  * grok-4.7 (default)\n  - gpt-6.2-sol\n", "", 0, false);
            assert_eq!(models(&listing.exe, &home).await.unwrap().len(), 2);
            let empty = FakeCli::new(&dir, "empty", "grok 2.0.25", "You are logged in.\n", "", 0, false);
            assert!(models(&empty.exe, &home).await.is_err());
            let refused = FakeCli::new(&dir, "refused", "grok 2.0.25", "", "Error: Not signed in.", 1, false);
            assert!(models(&refused.exe, &home).await.is_err());
            assert!(logout(&refused.exe, &home).await.is_err());
            assert!(logout(&listing.exe, &home).await.is_ok());
            let answer = json!({ "type": "result", "subtype": "success", "is_error": false, "result": "“Kapadokya gezisi”", "usage": { "input_tokens": 3, "cache_read_input_tokens": 1, "output_tokens": 2 } });
            let title = FakeCli::new(&dir, "title", "grok 2.0.25", &answer.to_string(), "", 0, false);
            std::fs::write(dir.join("p.md"), "Kısa bir başlık yaz.").unwrap();
            assert_eq!(quick_title(&title.exe, &dir, &home, "grok-4.7", &dir.join("p.md"), "Kapadokya'ya gittik").await.as_deref(), Some("Kapadokya gezisi"));
            let args = title.args();
            assert!(args.windows(2).any(|w| w == ["--output-format", "json"]) && args.windows(2).any(|w| w == ["--disallowed-tools", "search_tool,use_tool"]) && args.windows(2).any(|w| w == ["--max-turns", "1"]));
            assert!(!title.env().contains("xai-gizli") && title.env().contains("BLACKSHARD_MEMORY_URL=\n"), "a helper call sees no key and no memory server");
            assert!(title.stdin().starts_with("Kısa bir başlık yaz.") && title.stdin().contains("Kapadokya'ya gittik"), "the instructions travel with the input, since a replaced system prompt can be ignored");
            assert!(!args.iter().any(|a| a.starts_with("--system-prompt")));
            let failed = FakeCli::new(&dir, "title-err", "grok 2.0.25", &json!({ "type": "error", "message": "x" }).to_string(), "", 1, false);
            assert!(quick_complete(&failed.exe, &dir, &home, "m", &dir.join("p.md"), "i", Duration::from_secs(20)).await.is_none());
        }
    }
}
