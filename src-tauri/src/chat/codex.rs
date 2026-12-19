use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio_util::sync::CancellationToken;

use super::engine::{hide, Issue, TurnEvent, TurnInput, TurnOutcome};
use crate::error::{AppError, AppResult};

const LABEL: &str = "Codex";
pub const LOGIN_ARGS: &[&str] = &["login"];

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CodexStatus {
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub logged_in: bool,
    pub auth_method: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexModel {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub default_effort: Option<String>,
    pub efforts: Vec<String>,
    pub context_window: Option<u64>,
}

fn candidates() -> Vec<PathBuf> {
    let mut out = super::engine::path_candidates("codex");
    if cfg!(windows) {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            out.push(PathBuf::from(local).join("Programs").join("OpenAI").join("Codex").join("bin").join("codex.exe"));
        }
    }
    out
}

pub async fn locate() -> Option<PathBuf> {
    super::engine::installed("codex", candidates()).await
}

async fn capture(exe: &Path, args: &[&str], timeout: Duration) -> AppResult<(bool, String, String)> {
    super::engine::capture(LABEL, exe, args, None, timeout).await
}

async fn capture_in(exe: &Path, args: &[&str], home: &super::engine::Home, timeout: Duration) -> AppResult<(bool, String, String)> {
    super::engine::capture(LABEL, exe, args, Some(home), timeout).await
}

pub async fn status(home: &super::engine::Home) -> CodexStatus {
    let Some(exe) = locate().await else { return CodexStatus::default() };
    let mut status = CodexStatus { installed: true, path: Some(exe.to_string_lossy().into_owned()), ..Default::default() };
    if let Ok((_, out, _)) = capture(&exe, &["--version"], Duration::from_secs(15)).await {
        status.version = out.split_whitespace().next_back().map(str::to_string);
    }
    match capture_in(&exe, &["login", "status"], home, Duration::from_secs(15)).await {
        Ok((ok, out, err)) => {
            let text = format!("{out}\n{err}");
            let lower = text.to_lowercase();
            status.logged_in = ok && lower.contains("logged in") && !lower.contains("not logged in");
            if status.logged_in {
                status.auth_method = Some(if lower.contains("chatgpt") { "chatgpt".into() } else if lower.contains("api key") { "api_key".into() } else { "other".into() });
            }
        }
        Err(e) => status.error = Some(e.to_string()),
    }
    status
}

pub async fn install(log: &Path) -> AppResult<()> {
    super::engine::run_installer(LABEL, "https://chatgpt.com/codex/install.sh", "https://chatgpt.com/codex/install.ps1", log).await?;
    if locate().await.is_none() {
        return Err(AppError::Model(crate::t!("core.chat.installed_missing", name = LABEL)));
    }
    Ok(())
}

pub async fn logout(exe: &Path, home: &super::engine::Home) -> AppResult<()> {
    let (ok, _, err) = capture_in(exe, &["logout"], home, Duration::from_secs(20)).await?;
    if !ok {
        return Err(AppError::Model(crate::t!("core.chat.codex.logout_failed", detail = err.trim())));
    }
    Ok(())
}

pub async fn models(exe: &Path, home: &super::engine::Home) -> AppResult<Vec<CodexModel>> {
    let (ok, out, err) = capture_in(exe, &["debug", "models"], home, Duration::from_secs(30)).await?;
    if !ok {
        return Err(AppError::Model(crate::t!("core.chat.codex.models_failed", detail = err.trim())));
    }
    let parsed: Value = serde_json::from_str(out.trim()).map_err(|_| AppError::Model(crate::t!("core.chat.codex.models_unreadable")))?;
    let list = parsed.get("models").and_then(Value::as_array).or_else(|| parsed.as_array()).cloned().unwrap_or_default();
    Ok(list
        .iter()
        .filter(|m| m.get("visibility").and_then(Value::as_str).map(|v| v == "list").unwrap_or(true))
        .filter_map(|m| {
            let id = m.get("slug").and_then(Value::as_str)?.to_string();
            Some(CodexModel {
                name: m.get("display_name").and_then(Value::as_str).unwrap_or(&id).to_string(),
                description: m.get("description").and_then(Value::as_str).map(str::to_string),
                default_effort: m.get("default_reasoning_level").and_then(Value::as_str).map(str::to_string),
                efforts: m
                    .get("supported_reasoning_levels")
                    .and_then(Value::as_array)
                    .map(|l| l.iter().filter_map(|e| e.get("effort").and_then(Value::as_str).map(str::to_string)).filter(|e| super::EFFORTS.contains(&e.as_str())).collect())
                    .unwrap_or_default(),
                context_window: m.get("context_window").and_then(Value::as_u64),
                id,
            })
        })
        .collect())
}

const DISABLED_FEATURES: &[&str] = &[
    "shell_tool",
    "apps",
    "plugins",
    "browser_use",
    "computer_use",
    "image_generation",
    "goals",
    "multi_agent",
    "skill_search",
    "tool_suggest",
    "sleep_tool",
    "hooks",
    "in_app_browser",
    "shell_snapshot",
    "skill_mcp_dependency_install",
];

fn toml_string(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"\"".into())
}

fn base_args(command: &mut Command, model: &str, effort: &str, instructions: Option<&Path>, servers: &[(&str, &str)]) {
    command.args(["exec", "--json", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules"]);
    for feature in DISABLED_FEATURES {
        command.args(["--disable", feature]);
    }
    let mut config = vec![
        format!("model={}", toml_string(model)),
        format!("model_reasoning_effort={}", toml_string(effort)),
        "sandbox_mode=\"read-only\"".into(),
        "approval_policy=\"never\"".into(),
        "web_search=\"disabled\"".into(),
        "include_permissions_instructions=false".into(),
        "include_environment_context=false".into(),
        "include_apps_instructions=false".into(),
        "include_collaboration_mode_instructions=false".into(),
        "project_doc_max_bytes=0".into(),
    ];
    if let Some(path) = instructions {
        config.push(format!("model_instructions_file={}", toml_string(&path.to_string_lossy())));
    }
    for (name, url) in servers {
        config.push(format!("mcp_servers.{name}.url={}", toml_string(url)));
        config.push(format!("mcp_servers.{name}.default_tools_approval_mode=\"approve\""));
        config.push(format!("mcp_servers.{name}.tool_timeout_sec=86400"));
        config.push(format!("mcp_servers.{name}.startup_timeout_sec=15"));
    }
    for c in config {
        command.args(["-c", &c]);
    }
}

pub struct TurnSpec {
    pub exe: PathBuf,
    pub cwd: PathBuf,
    pub home: super::engine::Home,
    pub system_prompt: PathBuf,
    pub mcp_url: String,
    pub tools_url: Option<String>,
    pub model: String,
    pub effort: String,
    pub max_turns: u32,
    pub parent: Option<String>,
    pub input: TurnInput,
    pub reminder: String,
}

fn friendly(error: &str) -> (String, Option<Issue>) {
    let lower = error.to_lowercase();
    if lower.contains("not logged in") || lower.contains("401") || lower.contains("unauthorized") || lower.contains("codex login") || lower.contains("refresh token") {
        return (crate::t!("core.chat.codex.not_logged_in"), Some(Issue::Connection));
    }
    if lower.contains("usage limit") || lower.contains("rate limit") || lower.contains("429") || lower.contains("quota") {
        return (crate::t!("core.chat.codex.rate_limit", detail = error.trim()), None);
    }
    if lower.contains("model") && (lower.contains("not supported") || lower.contains("not found") || lower.contains("does not exist") || lower.contains("unknown")) {
        return (crate::t!("core.chat.codex.model_unavailable", detail = error.trim()), Some(Issue::Model));
    }
    (error.trim().to_string(), None)
}

fn result_text(result: &Value) -> String {
    let content = result.get("content").cloned().unwrap_or(Value::Null);
    match content {
        Value::Array(items) => items
            .iter()
            .filter_map(|i| match i.get("type").and_then(Value::as_str) {
                Some("text") => i.get("text").and_then(Value::as_str).map(str::to_string),
                Some("image") => Some("[image]".into()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("\n"),
        Value::String(s) => s,
        Value::Null => result.as_str().map(str::to_string).unwrap_or_default(),
        other => other.to_string(),
    }
}

fn parse_arguments(raw: &Value) -> Value {
    match raw {
        Value::String(s) => serde_json::from_str(s).unwrap_or_else(|_| json!({ "raw": s })),
        other => other.clone(),
    }
}

pub async fn run_turn(spec: TurnSpec, cancel: CancellationToken, mut on_event: impl FnMut(TurnEvent)) -> TurnOutcome {
    let mut command = Command::new(&spec.exe);
    spec.home.apply(&mut command);
    if let Some(path) = crate::tools::computer::bundled_path() {
        command.env("PATH", path);
    }
    let mut servers = vec![("memory", spec.mcp_url.as_str())];
    if let Some(url) = &spec.tools_url {
        servers.push(("tools", url.as_str()));
    }
    base_args(&mut command, &spec.model, &spec.effort, Some(&spec.system_prompt), &servers);
    command.args(["-c", &format!("tool_output_token_limit={}", crate::tools::pages::CLIENT_TOOL_TOKENS)]);
    for image in &spec.input.images {
        let mut flag = std::ffi::OsString::from("--image=");
        flag.push(image.as_os_str());
        command.arg(flag);
    }
    match &spec.parent {
        Some(parent) => {
            command.args(["fork", parent, "-"]);
        }
        None => {
            command.arg("-");
        }
    }
    command.current_dir(&spec.cwd).env_remove("OPENAI_API_KEY").env_remove("CODEX_API_KEY").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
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
    super::engine::feed(child.stdin.take(), spec.input.prompt_text(&spec.reminder).into_bytes());
    let stderr_task = super::engine::drain_tail(child.stderr.take());
    let Some(stdout) = child.stdout.take() else {
        super::engine::reap(&mut child, pid).await;
        outcome.error = Some(crate::t!("core.chat.output_unreadable", name = LABEL));
        return outcome;
    };
    let started = std::time::Instant::now();
    let mut lines = BufReader::new(stdout).lines();
    let mut tool_calls = 0u32;
    let mut last_error: Option<String> = None;
    loop {
        let next = tokio::select! {
            _ = cancel.cancelled() => {
                super::engine::stop(&mut child);
                outcome.stopped = true;
                break;
            }
            line = tokio::time::timeout(super::engine::IDLE_LIMIT, lines.next_line()) => line,
        };
        let line = match next {
            Err(_) if spec.tools_url.as_deref().is_some_and(crate::tools::approval::busy_url) => continue,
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
        let item = event.get("item").cloned().unwrap_or(Value::Null);
        let item_type = item.get("type").and_then(Value::as_str).unwrap_or("");
        let item_id = item.get("id").and_then(Value::as_str).unwrap_or_default().to_string();
        match event.get("type").and_then(Value::as_str) {
            Some("thread.started") => {
                if let Some(id) = event.get("thread_id").and_then(Value::as_str) {
                    outcome.session = Some(id.to_string());
                }
            }
            Some("item.started") if item_type == "mcp_tool_call" => {
                tool_calls += 1;
                if tool_calls > spec.max_turns {
                    super::engine::stop(&mut child);
                    outcome.error = Some(crate::t!("core.chat.step_limit", limit = spec.max_turns));
                    break;
                }
                on_event(TurnEvent::ToolUse {
                    id: item_id,
                    name: match (item.get("server").and_then(Value::as_str), item.get("tool").and_then(Value::as_str).unwrap_or_default()) {
                        (Some(server), tool) if !server.is_empty() => format!("mcp__{server}__{tool}"),
                        (_, tool) => tool.to_string(),
                    },
                    input: parse_arguments(item.get("arguments").unwrap_or(&Value::Null)),
                });
            }
            Some("item.completed") if item_type == "mcp_tool_call" => {
                let error = item.get("error").filter(|e| !e.is_null());
                let text = match error {
                    Some(e) => e.get("message").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| e.to_string()),
                    None => result_text(item.get("result").unwrap_or(&Value::Null)),
                };
                let is_error = error.is_some() || item.get("status").and_then(Value::as_str) == Some("failed") || item.pointer("/result/isError").and_then(Value::as_bool).unwrap_or(false);
                on_event(TurnEvent::ToolResult { id: item_id, text, is_error });
            }
            Some("item.completed") if item_type == "agent_message" => {
                if let Some(text) = item.get("text").and_then(Value::as_str) {
                    on_event(TurnEvent::TextBlock(text.to_string()));
                }
            }
            Some("item.completed") if item_type == "error" => {
                let message = item.get("message").and_then(Value::as_str).unwrap_or_default();
                if !message.contains("unrecognized configuration") && !message.contains("Code Mode is unavailable") {
                    last_error = Some(message.to_string());
                }
            }
            Some("error") => {
                if let Some(message) = event.get("message").and_then(Value::as_str) {
                    last_error = Some(message.to_string());
                }
            }
            Some("turn.failed") => {
                let message = event.pointer("/error/message").and_then(Value::as_str).map(str::to_string).or(last_error.clone()).unwrap_or_else(|| crate::t!("core.chat.codex.incomplete"));
                let (text, login) = friendly(&message);
                outcome.error = Some(text);
                outcome.issue = login;
            }
            Some("turn.completed") => {
                let usage = event.get("usage").cloned().unwrap_or(Value::Null);
                outcome.usage = Some(json!({
                    "inputTokens": usage.get("input_tokens").and_then(Value::as_u64).unwrap_or(0),
                    "cachedTokens": usage.get("cached_input_tokens").and_then(Value::as_u64).unwrap_or(0),
                    "outputTokens": usage.get("output_tokens").and_then(Value::as_u64).unwrap_or(0),
                    "turns": tool_calls,
                    "durationMs": started.elapsed().as_millis() as u64,
                }));
                outcome.ok = outcome.error.is_none();
            }
            _ => {}
        }
    }
    super::engine::reap(&mut child, pid).await;
    let stderr_text = tokio::time::timeout(Duration::from_secs(2), stderr_task).await.ok().and_then(|r| r.ok()).unwrap_or_default();
    if !outcome.ok && !outcome.stopped && outcome.error.is_none() {
        let joined = super::engine::last_lines(&stderr_text, 3, |l| !l.contains("Reading additional input"));
        let source = last_error.unwrap_or(joined);
        let (text, login) = friendly(&if source.is_empty() { crate::t!("core.chat.stopped_unexpectedly", name = LABEL) } else { source });
        outcome.error = Some(text);
        outcome.issue = login;
    }
    outcome
}

pub async fn quick_complete(exe: &Path, cwd: &Path, home: &super::engine::Home, model: &str, prompt_file: &Path, input: &str, timeout: Duration) -> Option<super::Completed> {
    let mut command = Command::new(exe);
    home.apply(&mut command);
    base_args(&mut command, model, "low", Some(prompt_file), &[]);
    command.args(["--ephemeral", "-"]).current_dir(cwd).env_remove("OPENAI_API_KEY").env_remove("CODEX_API_KEY").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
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
    let output = output.ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    let events: Vec<Value> = text.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()).collect();
    let tokens = events
        .iter()
        .filter(|e| e.get("type").and_then(Value::as_str) == Some("turn.completed"))
        .map(|e| {
            let n = |k: &str| e.pointer(&format!("/usage/{k}")).and_then(Value::as_i64).unwrap_or(0);
            super::counted(n("input_tokens"), n("cached_input_tokens"), n("output_tokens"))
        })
        .sum();
    events
        .iter()
        .filter(|e| e.get("type").and_then(Value::as_str) == Some("item.completed") && e.pointer("/item/type").and_then(Value::as_str) == Some("agent_message"))
        .filter_map(|e| e.pointer("/item/text").and_then(Value::as_str).map(str::to_string))
        .next_back()
        .map(|text| super::Completed { text, tokens })
}

pub async fn quick_title(exe: &Path, cwd: &Path, home: &super::engine::Home, model: &str, prompt_file: &Path, first_message: &str) -> Option<String> {
    let excerpt: String = first_message.chars().take(2000).collect();
    let message = quick_complete(exe, cwd, home, model, prompt_file, &crate::t!("ai.chat.title_input", text = excerpt), Duration::from_secs(60)).await?;
    super::claude::clean_title(&message.text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tool_results_and_arguments_are_read_in_every_shape() {
        assert_eq!(result_text(&json!({ "content": [{ "type": "text", "text": "a" }, { "type": "image" }, { "type": "audio" }] })), "a\n[image]");
        assert_eq!(result_text(&json!({ "content": "düz" })), "düz");
        assert_eq!(result_text(&json!("yalın")), "yalın");
        assert_eq!(result_text(&json!({ "content": 5 })), "5");
        assert_eq!(parse_arguments(&json!("{\"q\":1}")), json!({ "q": 1 }));
        assert_eq!(parse_arguments(&json!("bozuk")), json!({ "raw": "bozuk" }));
        assert_eq!(parse_arguments(&json!({ "q": 2 })), json!({ "q": 2 }));
        assert_eq!(toml_string("a\"b"), "\"a\\\"b\"", "a model name can't break out of its config value");
        assert_eq!(friendly("401 Unauthorized").1, Some(Issue::Connection));
        assert!(friendly("You've hit your usage limit").0.contains("usage limit"));
        assert_eq!(friendly("model does not exist").1, Some(Issue::Model));
        assert_eq!(friendly(" başka ").0, "başka");
    }

    mod integration {
        use super::*;
        use crate::testing::{lines, FakeCli, TempDir};

        fn spec(cli: &FakeCli, dir: &Path, parent: Option<&str>, max_turns: u32) -> TurnSpec {
            TurnSpec {
                exe: cli.exe.clone(),
                cwd: dir.to_path_buf(),
                home: crate::chat::engine::Home::at(dir.join("engines")),
                system_prompt: dir.join("system.md"),
                mcp_url: "http://127.0.0.1:1/memory".into(),
                tools_url: Some("http://127.0.0.1:1/s/x/mcp".into()),
                model: "gpt-test".into(),
                effort: "low".into(),
                max_turns,
                parent: parent.map(str::to_string),
                input: TurnInput { text: "Merhaba".into(), images: vec![dir.join("foto.jpg")], history: None },
                reminder: "hatırlatma".into(),
            }
        }

        async fn turn(cli: &FakeCli, dir: &Path, parent: Option<&str>, max_turns: u32) -> (TurnOutcome, Vec<TurnEvent>) {
            let mut events = Vec::new();
            let outcome = run_turn(spec(cli, dir, parent, max_turns), CancellationToken::new(), |e| events.push(e)).await;
            (outcome, events)
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_codex_turn_reports_tools_text_and_usage_and_never_sees_an_api_key() {
            std::env::set_var("OPENAI_API_KEY", "sk-openai-gizli");
            std::env::set_var("CODEX_API_KEY", "sk-codex-gizli");
            let dir = TempDir::new("codex-turn");
            let events = [
                json!({ "type": "thread.started", "thread_id": "iplik-1" }),
                json!({ "type": "item.completed", "item": { "type": "error", "message": "unrecognized configuration key x" } }),
                json!({ "type": "item.started", "item": { "type": "mcp_tool_call", "id": "c1", "server": "memory", "tool": "memory_search", "arguments": "{\"q\":\"deniz\"}" } }),
                json!({ "type": "item.completed", "item": { "type": "mcp_tool_call", "id": "c1", "result": { "content": [{ "type": "text", "text": "bulundu" }] } } }),
                json!({ "type": "item.started", "item": { "type": "mcp_tool_call", "id": "c2", "server": "", "tool": "yerel", "arguments": {} } }),
                json!({ "type": "item.completed", "item": { "type": "mcp_tool_call", "id": "c2", "error": { "message": "olmadı" } } }),
                json!({ "type": "item.completed", "item": { "type": "agent_message", "text": "Merhaba!" } }),
                json!({ "type": "turn.completed", "usage": { "input_tokens": 20, "cached_input_tokens": 4, "output_tokens": 6 } }),
            ];
            let cli = FakeCli::new(&dir, "codex", "codex-cli 1.0.0", &lines(&events), "", 0, false);
            let (outcome, seen) = turn(&cli, &dir, Some("ana"), 10).await;
            assert!(outcome.ok, "{:?}", outcome.error);
            assert_eq!(outcome.session.as_deref(), Some("iplik-1"));
            assert_eq!((outcome.usage.as_ref().unwrap()["inputTokens"].as_u64(), outcome.usage.as_ref().unwrap()["turns"].as_u64()), (Some(20), Some(2)));
            assert!(seen.iter().any(|e| matches!(e, TurnEvent::ToolUse { name, input, .. } if name == "mcp__memory__memory_search" && input["q"] == "deniz")));
            assert!(seen.iter().any(|e| matches!(e, TurnEvent::ToolUse { name, .. } if name == "yerel")));
            assert!(seen.iter().any(|e| matches!(e, TurnEvent::ToolResult { text, is_error: true, .. } if text == "olmadı")));
            assert!(seen.iter().any(|e| matches!(e, TurnEvent::TextBlock(t) if t == "Merhaba!")));
            let args = cli.args();
            assert!(args.windows(3).any(|w| w == ["fork", "ana", "-"]), "a branch forks its parent thread");
            assert!(args.iter().any(|a| a == "sandbox_mode=\"read-only\"") && args.iter().any(|a| a == "approval_policy=\"never\""));
            assert!(args.iter().any(|a| a == "mcp_servers.tools.url=\"http://127.0.0.1:1/s/x/mcp\""));
            assert!(args.iter().any(|a| a.starts_with("--image=") && a.ends_with("foto.jpg")));
            for feature in DISABLED_FEATURES {
                assert!(args.windows(2).any(|w| w[0] == "--disable" && w[1] == *feature), "{feature} stays off");
            }
            let env = cli.env();
            assert!(!env.contains("sk-openai-gizli") && !env.contains("sk-codex-gizli"), "keys in the environment never reach the CLI");
            assert!(cli.stdin().starts_with("Merhaba") && cli.stdin().ends_with("hatırlatma"));
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_codex_turn_stops_at_the_step_limit_and_explains_failures() {
            let dir = TempDir::new("codex-fail");
            let call = |id: &str| json!({ "type": "item.started", "item": { "type": "mcp_tool_call", "id": id, "tool": "t", "arguments": {} } });
            let busy = FakeCli::new(&dir, "busy", "1", &lines(&[call("a"), call("b"), call("c")]), "", 0, true);
            let (outcome, _) = turn(&busy, &dir, None, 2).await;
            assert!(!outcome.ok && outcome.error.unwrap().contains('2'), "the step limit ends the turn");
            let failed = FakeCli::new(&dir, "failed", "1", &lines(&[json!({ "type": "error", "message": "stream disconnected" }), json!({ "type": "turn.failed", "error": { "message": "401 Unauthorized" } })]), "", 1, false);
            assert!(turn(&failed, &dir, None, 5).await.0.needs_login());
            let earlier = FakeCli::new(&dir, "earlier", "1", &lines(&[json!({ "type": "error", "message": "quota exceeded" }), json!({ "type": "turn.failed" })]), "", 1, false);
            assert!(turn(&earlier, &dir, None, 5).await.0.error.unwrap().contains("quota exceeded"), "the last error explains a failed turn");
            let crashed = FakeCli::new(&dir, "crashed", "1", "", "Reading additional input from stdin...\nmodel is not supported\n", 1, false);
            assert_eq!(turn(&crashed, &dir, None, 5).await.0.issue, Some(Issue::Model));
            let mut missing = spec(&crashed, &dir, None, 5);
            missing.exe = dir.join("yok");
            assert!(run_turn(missing, CancellationToken::new(), |_| {}).await.error.unwrap().contains("Codex"));
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn models_titles_and_sign_out_go_through_the_cli() {
            std::env::set_var("CODEX_API_KEY", "sk-codex-gizli");
            let dir = TempDir::new("codex-quick");
            let home = crate::chat::engine::Home::at(dir.join("engines"));
            let listing = json!({ "models": [
                { "slug": "gpt-a", "display_name": "GPT A", "visibility": "list", "default_reasoning_level": "medium", "supported_reasoning_levels": [{ "effort": "low" }, { "effort": "medium" }, { "effort": "ultra" }], "context_window": 400000 },
                { "slug": "gizli", "visibility": "hide" },
                { "display_name": "adsız" }
            ] });
            let models_cli = FakeCli::new(&dir, "models", "1", &listing.to_string(), "", 0, false);
            let listed = models(&models_cli.exe, &home).await.unwrap();
            assert_eq!(listed.len(), 1);
            assert_eq!((listed[0].id.as_str(), listed[0].name.as_str(), listed[0].efforts.clone(), listed[0].context_window), ("gpt-a", "GPT A", vec!["low".to_string(), "medium".to_string()], Some(400000)));
            assert!(home.codex().join("config.toml").is_file(), "the profile's own Codex home is prepared");
            let broken = FakeCli::new(&dir, "broken", "1", "not json", "", 0, false);
            assert!(models(&broken.exe, &home).await.is_err());
            let refused = FakeCli::new(&dir, "refused", "1", "", "no", 1, false);
            assert!(models(&refused.exe, &home).await.is_err());
            assert!(logout(&refused.exe, &home).await.is_err());
            assert!(logout(&models_cli.exe, &home).await.is_ok());
            let title = FakeCli::new(&dir, "title", "1", &lines(&[json!({ "type": "item.completed", "item": { "type": "agent_message", "text": "Taslak" } }), json!({ "type": "item.completed", "item": { "type": "agent_message", "text": "“Kapadokya gezisi”" } }), json!({ "type": "turn.completed", "usage": { "input_tokens": 3, "output_tokens": 2 } })]), "", 0, false);
            assert_eq!(quick_title(&title.exe, &dir, &home, "gpt-a", &dir.join("p.md"), "Kapadokya'ya gittik").await.as_deref(), Some("Kapadokya gezisi"));
            assert!(title.args().contains(&"--ephemeral".to_string()));
            assert!(!title.env().contains("sk-codex-gizli"), "a title request never uses a key from the environment");
        }
    }
}
