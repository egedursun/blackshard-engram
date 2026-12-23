use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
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
    if let Ok((_, out, _)) = capture(&exe, &["--version"], Duration::from_secs(crate::rules::LOCAL.engine_check_seconds as u64)).await {
        status.version = out.split_whitespace().next_back().map(str::to_string);
    }
    match capture_in(&exe, &["login", "status"], home, Duration::from_secs(crate::rules::LOCAL.engine_check_seconds as u64)).await {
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
    let (ok, _, err) = capture_in(exe, &["logout"], home, Duration::from_secs(crate::rules::LOCAL.engine_command_seconds as u64)).await?;
    if !ok {
        return Err(AppError::Model(crate::t!("core.chat.codex.logout_failed", detail = err.trim())));
    }
    Ok(())
}

pub async fn models(exe: &Path, home: &super::engine::Home) -> AppResult<Vec<CodexModel>> {
    let (ok, out, err) = capture_in(exe, &["debug", "models"], home, Duration::from_secs(crate::rules::LOCAL.engine_models_seconds as u64)).await?;
    if !ok {
        return Err(AppError::Model(crate::t!("core.chat.codex.models_failed", detail = err.trim())));
    }
    let parsed: Value = serde_json::from_str(out.trim()).map_err(|_| AppError::Model(crate::t!("core.chat.codex.models_unreadable")))?;
    if let Some(key) = catalog_key(exe, home).await {
        let catalog = catalog_path(home, &key);
        if !recent(&catalog) && !recent(&bad_mark(&catalog)) {
            place_catalog(home, &catalog, &parsed);
        }
    }
    Ok(listed(&parsed))
}

fn listed(parsed: &Value) -> Vec<CodexModel> {
    let list = parsed.get("models").and_then(Value::as_array).or_else(|| parsed.as_array()).cloned().unwrap_or_default();
    list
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
        .collect()
}

const DISABLED_FEATURES: &[&str] = &[
    "shell_tool",
    "unified_exec",
    "unified_exec_tty",
    "view_image",
    "apps",
    "plugins",
    "remote_plugin",
    "browser_use",
    "browser_use_external",
    "computer_use",
    "image_generation",
    "goals",
    "multi_agent",
    "multi_agent_v2",
    "code_mode",
    "code_mode_only",
    "memories",
    "request_permissions_tool",
    "standalone_web_search",
    "deferred_executor",
    "artifact",
    "skill_search",
    "tool_suggest",
    "sleep_tool",
    "hooks",
    "in_app_browser",
    "in_app_local_automation",
    "shell_snapshot",
    "skill_mcp_dependency_install",
    "workspace_dependencies",
];

const QUIET_TOOLS: &[&str] = &["tools.update_plan.enabled=false", "tools.experimental_request_user_input.enabled=false", "skills.include_instructions=false", "cloud.skills.enabled=false"];

pub const BUILTIN_PREFIX: &str = "codex_";
const BUILTIN_ITEMS: &[&str] = &["command_execution", "file_change", "web_search", "todo_list", "collab_tool_call", "image_generation", "view_image"];

pub fn is_builtin(name: &str) -> bool {
    name.strip_prefix(BUILTIN_PREFIX).is_some_and(|kind| BUILTIN_ITEMS.contains(&kind) || RESOURCE_TOOLS.contains(&kind))
}

fn builtin_input(item: &Value) -> Value {
    let mut input = item.as_object().cloned().unwrap_or_default();
    for field in ["id", "type", "status", "aggregated_output", "exit_code", "result", "error"] {
        input.remove(field);
    }
    Value::Object(input)
}

fn builtin_result(item: &Value) -> (String, bool) {
    let status = item.get("status").and_then(Value::as_str).unwrap_or("completed");
    let failed = matches!(status, "failed" | "declined") || item.get("exit_code").and_then(Value::as_i64).is_some_and(|c| c != 0) || item.get("error").is_some_and(|e| !e.is_null());
    let text = item.get("aggregated_output").and_then(Value::as_str).map(str::to_string)
        .or_else(|| item.pointer("/error/message").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_else(|| status.to_string());
    (text, failed)
}

fn toml_string(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"\"".into())
}

const CATALOG_PREFIX: &str = "blackshard-models-";
const CATALOG_LEGACY: &str = "blackshard-models.json";
const RESOURCE_TOOLS: &[&str] = &["list_mcp_resources", "list_mcp_resource_templates", "read_mcp_resource"];

fn safe_fields() -> Vec<(&'static str, Value)> {
    vec![
        ("tool_mode", json!("direct")),
        ("multi_agent_version", json!("disabled")),
        ("apply_patch_tool_type", Value::Null),
        ("shell_type", json!("disabled")),
        ("node_repl_disabled", json!(true)),
        ("supports_search_tool", json!(false)),
        ("experimental_supported_tools", json!([])),
        ("include_skills_usage_instructions", json!(false)),
        ("include_plugin_usage_instructions", json!(false)),
        ("include_apps_usage_instructions", json!(false)),
    ]
}

fn tool_free_model(model: &mut Value) {
    if let Value::Object(fields) = model {
        for (field, value) in safe_fields() {
            fields.insert(field.into(), value);
        }
    }
}

pub fn tool_free(listing: &Value) -> Option<Value> {
    let mut listing = match listing {
        Value::Array(models) => json!({ "models": models }),
        Value::Object(_) => listing.clone(),
        _ => return None,
    };
    let models = listing.get_mut("models")?.as_array_mut()?;
    if models.is_empty() || !models.iter().all(|m| m.get("slug").and_then(Value::as_str).is_some_and(|s| !s.is_empty())) {
        return None;
    }
    models.iter_mut().for_each(tool_free_model);
    Some(listing)
}

fn account(home: &super::engine::Home) -> String {
    let Ok(raw) = std::fs::read(home.codex().join("auth.json")) else { return "signed-out".into() };
    let parsed = serde_json::from_slice::<Value>(&raw).unwrap_or(Value::Null);
    parsed
        .pointer("/tokens/account_id")
        .and_then(Value::as_str)
        .map(|id| format!("account {id}"))
        .or_else(|| parsed.get("OPENAI_API_KEY").and_then(Value::as_str).map(|key| format!("key {key}")))
        .unwrap_or_else(|| format!("file {}", hex::encode(Sha256::digest(&raw))))
}

type Stamp = Option<(Option<std::time::SystemTime>, u64)>;
type ProgramStamp = (Stamp, Option<String>);

const CODEX_PACKAGE: &str = "@openai/codex";

fn package_version(program: &Path, launcher: &Path) -> Option<String> {
    let beside = launcher.parent().map(|dir| dir.join("node_modules").join("@openai").join("codex").join("package.json"));
    beside.into_iter().chain(program.ancestors().skip(1).map(|dir| dir.join("package.json"))).find_map(|path| {
        let parsed: Value = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
        (parsed.get("name").and_then(Value::as_str) == Some(CODEX_PACKAGE)).then(|| parsed.get("version").and_then(Value::as_str).map(str::to_string)).flatten()
    })
}

fn stamp(path: &Path) -> Stamp {
    std::fs::metadata(path).ok().map(|m| (m.modified().ok(), m.len()))
}

fn versions() -> &'static std::sync::Mutex<std::collections::HashMap<PathBuf, (ProgramStamp, String)>> {
    static VERSIONS: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<PathBuf, (ProgramStamp, String)>>> = std::sync::OnceLock::new();
    VERSIONS.get_or_init(Default::default)
}

fn accounts() -> &'static std::sync::Mutex<std::collections::HashMap<PathBuf, (Stamp, String)>> {
    static ACCOUNTS: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<PathBuf, (Stamp, String)>>> = std::sync::OnceLock::new();
    ACCOUNTS.get_or_init(Default::default)
}

async fn version_of(exe: &Path, home: &super::engine::Home) -> Option<String> {
    let real = std::fs::canonicalize(exe).unwrap_or_else(|_| exe.to_path_buf());
    let seen = (stamp(&real), package_version(&real, exe));
    if let Some((at, version)) = crate::state::lock(versions()).get(&real) {
        if *at == seen && seen.0.is_some() {
            return Some(version.clone());
        }
    }
    let (ok, out, _) = capture_in(exe, &["--version"], home, Duration::from_secs(crate::rules::LOCAL.engine_check_seconds as u64)).await.ok()?;
    let version = out.trim().to_string();
    if !ok || version.is_empty() {
        return None;
    }
    crate::state::lock(versions()).insert(real, (seen, version.clone()));
    Some(version)
}

fn account_of(home: &super::engine::Home) -> String {
    let path = home.codex().join("auth.json");
    let seen = stamp(&path);
    if let Some((at, account)) = crate::state::lock(accounts()).get(&path) {
        if *at == seen {
            return account.clone();
        }
    }
    let found = account(home);
    crate::state::lock(accounts()).insert(path, (seen, found.clone()));
    found
}

async fn catalog_key(exe: &Path, home: &super::engine::Home) -> Option<String> {
    let version = version_of(exe, home).await?;
    Some(hex::encode(Sha256::digest(format!("{version}\n{}", account_of(home)))))
}

fn catalog_path(home: &super::engine::Home, key: &str) -> PathBuf {
    home.codex().join(format!("{CATALOG_PREFIX}{key}.json"))
}

fn bad_mark(catalog: &Path) -> PathBuf {
    catalog.with_extension("bad")
}

fn recent(path: &Path) -> bool {
    std::fs::metadata(path).and_then(|m| m.modified()).ok().and_then(|at| at.elapsed().ok()).is_some_and(|age| age.as_secs() < crate::rules::LOCAL.engine_catalog_seconds as u64)
}

fn lists(catalog: &Path, model: &str) -> bool {
    std::fs::read(catalog)
        .ok()
        .and_then(|raw| serde_json::from_slice::<Value>(&raw).ok())
        .and_then(|listing| listing.get("models").and_then(Value::as_array).map(|models| models.iter().any(|m| m.get("slug").and_then(Value::as_str) == Some(model))))
        .unwrap_or(false)
}

fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write as _;
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let dir = path.parent().ok_or_else(|| std::io::Error::from(std::io::ErrorKind::InvalidInput))?;
    std::fs::create_dir_all(dir)?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let temp = dir.join(format!("{name}.{}-{}.tmp", std::process::id(), NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)));
    let placed = std::fs::File::create(&temp)
        .and_then(|mut file| file.write_all(bytes).and_then(|_| file.sync_all()))
        .and_then(|_| std::fs::rename(&temp, path).or_else(|_| std::fs::remove_file(path).and_then(|_| std::fs::rename(&temp, path))));
    if placed.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    placed
}

fn forget_other_catalogs(home: &super::engine::Home, keep: &Path) {
    let Ok(entries) = std::fs::read_dir(home.codex()) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        let ours = name == CATALOG_LEGACY || name.starts_with(CATALOG_PREFIX);
        let current = path == keep || path == bad_mark(keep) || (name.ends_with(".tmp") && recent(&path));
        if ours && !current {
            let _ = std::fs::remove_file(&path);
        }
    }
}

async fn refresh_catalog(exe: &Path, home: &super::engine::Home, catalog: &Path) -> bool {
    if recent(&bad_mark(catalog)) {
        return false;
    }
    let Ok((true, out, _)) = capture_in(exe, &["debug", "models"], home, Duration::from_secs(crate::rules::LOCAL.engine_models_seconds as u64)).await else { return false };
    let Ok(listing) = serde_json::from_str::<Value>(out.trim()) else { return false };
    place_catalog(home, catalog, &listing)
}

fn place_catalog(home: &super::engine::Home, catalog: &Path, listing: &Value) -> bool {
    let Some(bytes) = tool_free(listing).and_then(|patched| serde_json::to_vec(&patched).ok()) else { return false };
    if let Err(e) = write_atomic(catalog, &bytes) {
        eprintln!("codex model catalog {} could not be written: {e}", catalog.display());
        return false;
    }
    let _ = std::fs::remove_file(bad_mark(catalog));
    forget_other_catalogs(home, catalog);
    true
}

fn refreshing() -> &'static std::sync::Mutex<std::collections::HashSet<PathBuf>> {
    static REFRESHING: std::sync::OnceLock<std::sync::Mutex<std::collections::HashSet<PathBuf>>> = std::sync::OnceLock::new();
    REFRESHING.get_or_init(Default::default)
}

struct Refreshing(PathBuf);

impl Drop for Refreshing {
    fn drop(&mut self) {
        crate::state::lock(refreshing()).remove(&self.0);
    }
}

fn refresh_in_background(exe: &Path, home: &super::engine::Home, catalog: &Path) -> Option<tokio::task::JoinHandle<bool>> {
    if !crate::state::lock(refreshing()).insert(catalog.to_path_buf()) {
        return None;
    }
    let (guard, exe, home, catalog) = (Refreshing(catalog.to_path_buf()), exe.to_path_buf(), home.clone(), catalog.to_path_buf());
    Some(tokio::spawn(async move {
        let _guard = guard;
        refresh_catalog(&exe, &home, &catalog).await
    }))
}

async fn catalog_for(exe: &Path, home: &super::engine::Home, model: &str) -> Option<PathBuf> {
    let catalog = catalog_path(home, &catalog_key(exe, home).await?);
    if recent(&bad_mark(&catalog)) {
        return None;
    }
    if !recent(&catalog) {
        refresh_in_background(exe, home, &catalog);
    }
    lists(&catalog, model).then_some(catalog)
}

fn base_args(command: &mut Command, model: &str, effort: &str, instructions: Option<&Path>, servers: &[(&str, &str)], catalog: Option<&Path>) {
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
    config.extend(QUIET_TOOLS.iter().map(|c| c.to_string()));
    if let Some(catalog) = catalog {
        config.push(format!("model_catalog_json={}", toml_string(&catalog.to_string_lossy())));
    }
    if let Some(path) = instructions {
        config.push(format!("model_instructions_file={}", toml_string(&path.to_string_lossy())));
    }
    for (name, url) in servers {
        config.push(format!("mcp_servers.{name}.url={}", toml_string(url)));
        config.push(format!("mcp_servers.{name}.default_tools_approval_mode=\"approve\""));
        config.push(format!("mcp_servers.{name}.tool_timeout_sec={}", crate::rules::LOCAL.codex_tool_timeout_seconds));
        config.push(format!("mcp_servers.{name}.startup_timeout_sec={}", crate::rules::LOCAL.engine_start_seconds));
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
    pub busy: Option<String>,
    pub idle: Duration,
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

struct Attempt {
    outcome: TurnOutcome,
    said: String,
    shown: bool,
}

fn refused_catalog(attempt: &Attempt, catalog: &Path) -> bool {
    let early = !attempt.outcome.ok && !attempt.outcome.stopped && !attempt.shown && attempt.outcome.session.is_none();
    early && (attempt.said.to_lowercase().contains("catalog") || attempt.said.contains(catalog.to_string_lossy().as_ref()))
}

pub async fn run_turn(spec: TurnSpec, cancel: CancellationToken, mut on_event: impl FnMut(TurnEvent)) -> TurnOutcome {
    let catalog = catalog_for(&spec.exe, &spec.home, &spec.model).await;
    let first = attempt(&spec, catalog.as_deref(), &cancel, &mut on_event).await;
    match catalog {
        Some(catalog) if refused_catalog(&first, &catalog) => {
            eprintln!("codex did not start with the model catalog {}, so the turn runs again without it: {}", catalog.display(), first.said.trim());
            let _ = std::fs::write(bad_mark(&catalog), b"");
            attempt(&spec, None, &cancel, &mut on_event).await.outcome
        }
        _ => first.outcome,
    }
}

async fn attempt(spec: &TurnSpec, catalog: Option<&Path>, cancel: &CancellationToken, on_event: &mut impl FnMut(TurnEvent)) -> Attempt {
    let mut shown = false;
    let mut said = String::new();
    let mut on_event = |event: TurnEvent| {
        shown = true;
        on_event(event);
    };
    let mut command = Command::new(&spec.exe);
    spec.home.apply(&mut command);
    if let Some(path) = crate::tools::computer::bundled_path() {
        command.env("PATH", path);
    }
    let mut servers = vec![("memory", spec.mcp_url.as_str())];
    if let Some(url) = &spec.tools_url {
        servers.push(("tools", url.as_str()));
    }
    base_args(&mut command, &spec.model, &spec.effort, Some(&spec.system_prompt), &servers, catalog);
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
            return Attempt { outcome, said, shown };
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
        return Attempt { outcome, said, shown };
    };
    let started = std::time::Instant::now();
    let mut lines = BufReader::new(stdout).lines();
    let mut tool_calls = 0u32;
    let mut started_builtins: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut last_error: Option<String> = None;
    loop {
        let next = tokio::select! {
            _ = cancel.cancelled() => {
                super::engine::stop(&mut child);
                outcome.stop();
                break;
            }
            line = tokio::time::timeout(spec.idle, lines.next_line()) => line,
        };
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
                    outcome.step_limit(spec.max_turns);
                    break;
                }
                on_event(TurnEvent::ToolUse {
                    id: item_id,
                    name: match (item.get("server").and_then(Value::as_str), item.get("tool").and_then(Value::as_str).unwrap_or_default()) {
                        (_, tool) if RESOURCE_TOOLS.contains(&tool) => format!("{BUILTIN_PREFIX}{tool}"),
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
            Some("item.started") if BUILTIN_ITEMS.contains(&item_type) => {
                tool_calls += 1;
                if tool_calls > spec.max_turns {
                    super::engine::stop(&mut child);
                    outcome.step_limit(spec.max_turns);
                    break;
                }
                started_builtins.insert(item_id.clone());
                on_event(TurnEvent::ToolUse { id: item_id, name: format!("{BUILTIN_PREFIX}{item_type}"), input: builtin_input(&item) });
            }
            Some("item.completed") if BUILTIN_ITEMS.contains(&item_type) => {
                if !started_builtins.remove(&item_id) {
                    tool_calls += 1;
                    on_event(TurnEvent::ToolUse { id: item_id.clone(), name: format!("{BUILTIN_PREFIX}{item_type}"), input: builtin_input(&item) });
                }
                let (text, is_error) = builtin_result(&item);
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
                    said.push_str(message);
                    said.push('\n');
                    last_error = Some(message.to_string());
                }
            }
            Some("error") => {
                if let Some(message) = event.get("message").and_then(Value::as_str) {
                    said.push_str(message);
                    said.push('\n');
                    last_error = Some(message.to_string());
                }
            }
            Some("turn.failed") => {
                let message = event.pointer("/error/message").and_then(Value::as_str).map(str::to_string).or(last_error.clone()).unwrap_or_else(|| crate::t!("core.chat.codex.incomplete"));
                said.push_str(&message);
                said.push('\n');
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
                if outcome.error.is_none() {
                    outcome.complete();
                }
            }
            _ => {}
        }
    }
    super::engine::reap(&mut child, pid).await;
    let stderr_text = tokio::time::timeout(Duration::from_secs(crate::rules::LOCAL.engine_stderr_seconds as u64), stderr_task).await.ok().and_then(|r| r.ok()).unwrap_or_default();
    said.push_str(&stderr_text);
    if !outcome.ok && !outcome.stopped && outcome.error.is_none() {
        let joined = super::engine::last_lines(&stderr_text, 3, |l| !l.contains("Reading additional input"));
        let source = last_error.unwrap_or(joined);
        let (text, login) = friendly(&if source.is_empty() { crate::t!("core.chat.stopped_unexpectedly", name = LABEL) } else { source });
        outcome.error = Some(text);
        outcome.issue = login;
    }
    Attempt { outcome, said, shown }
}

pub async fn quick_complete(exe: &Path, cwd: &Path, home: &super::engine::Home, model: &str, prompt_file: &Path, input: &str, timeout: Duration) -> Option<super::Completed> {
    let mut command = Command::new(exe);
    home.apply(&mut command);
    base_args(&mut command, model, "low", Some(prompt_file), &[], None);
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
    let excerpt: String = first_message.chars().take(crate::rules::LOCAL.title_excerpt_chars as usize).collect();
    let message = quick_complete(exe, cwd, home, model, prompt_file, &crate::t!("ai.chat.title_input", text = excerpt), Duration::from_secs(crate::rules::LOCAL.title_seconds as u64)).await?;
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

    #[test]
    fn a_catalog_is_written_whole_or_not_at_all() {
        let dir = crate::testing::TempDir::new("codex-atomic");
        let place = dir.join("codex");
        let target = place.join("catalog.json");
        let names = || std::fs::read_dir(&place).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect::<Vec<_>>();
        write_atomic(&target, b"bir").unwrap();
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "bir");
        write_atomic(&target, b"iki").unwrap();
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "iki", "an existing catalog is replaced");
        assert_eq!(names(), ["catalog.json"], "no temporary file is left behind");
        let blocked = place.join("blocked.json");
        std::fs::create_dir_all(blocked.join("inside")).unwrap();
        assert!(write_atomic(&blocked, b"uc").is_err());
        assert!(blocked.join("inside").is_dir(), "a failed write leaves what was there");
        let mut left = names();
        left.sort();
        assert_eq!(left, ["blocked.json", "catalog.json"], "a failed write leaves no partial file");
    }

    #[test]
    fn the_real_codex_listing_keeps_every_model_and_turns_its_tools_off() {
        let real: Value = serde_json::from_str(include_str!("fixtures/codex-debug-models.json")).unwrap();
        let models = real["models"].as_array().unwrap();
        assert!(models.iter().any(|m| m["tool_mode"] == "code_mode_only" && m["multi_agent_version"] == "v2" && m["apply_patch_tool_type"] == "freeform" && m["shell_type"] == "unified_exec"), "the fixture is the real listing with tools on");
        let patched = tool_free(&real).expect("the real listing is usable");
        let slugs = |listing: &Value| listing["models"].as_array().unwrap().iter().map(|m| m["slug"].as_str().unwrap().to_string()).collect::<Vec<_>>();
        assert_eq!(slugs(&patched), slugs(&real));
        let safe: Vec<&str> = safe_fields().iter().map(|(field, _)| *field).collect();
        for (before, after) in models.iter().zip(patched["models"].as_array().unwrap()) {
            for (field, value) in safe_fields() {
                assert_eq!(after.get(field), Some(&value), "{} {field}", before["slug"]);
            }
            for (field, value) in before.as_object().unwrap() {
                if !safe.contains(&field.as_str()) {
                    assert_eq!(after.get(field), Some(value), "{} keeps {field}", before["slug"]);
                }
            }
        }
        let shown = |listing: &Value| listed(listing).into_iter().map(|m| (m.id, m.name, m.efforts, m.context_window)).collect::<Vec<_>>();
        assert!(!shown(&real).is_empty());
        assert_eq!(shown(&patched), shown(&real), "the picker shows the same models");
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
                busy: None,
                idle: crate::chat::engine::idle_limit(),
                model: "gpt-test".into(),
                effort: "low".into(),
                max_turns,
                parent: parent.map(str::to_string),
                input: TurnInput { text: "Merhaba".into(), images: vec![dir.join("foto.jpg")], history: None },
                reminder: "hatırlatma".into(),
            }
        }

        fn codex(dir: &Path, name: &str, stdout: &str, stderr: &str, exit: i32, hang: bool) -> FakeCli {
            let cli = FakeCli::new(dir, name, "codex-cli 1.0.0", stdout, stderr, exit, hang);
            cli.reply(&["debug", "models"], "", Duration::ZERO);
            cli
        }

        fn runs(cli: &FakeCli) -> Vec<Vec<String>> {
            cli.calls().into_iter().filter(|call| call.first().is_some_and(|a| a == "exec")).collect()
        }

        fn listings(cli: &FakeCli) -> usize {
            cli.calls().iter().filter(|call| *call == &["debug", "models"]).count()
        }

        fn passes_catalog(run: &[String]) -> bool {
            run.iter().any(|a| a.starts_with("model_catalog_json="))
        }

        async fn until(what: impl Fn() -> bool) -> bool {
            let deadline = std::time::Instant::now() + Duration::from_secs(20);
            while !what() {
                if std::time::Instant::now() > deadline {
                    return false;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            true
        }

        fn listing(slug: &str) -> String {
            json!({ "models": [{ "slug": slug, "tool_mode": "code_mode_only", "multi_agent_version": "v2", "apply_patch_tool_type": "freeform" }] }).to_string()
        }

        fn done() -> String {
            lines(&[json!({ "type": "item.completed", "item": { "type": "agent_message", "text": "tamam" } }), json!({ "type": "turn.completed", "usage": {} })])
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
            let cli = codex(&dir, "codex", &lines(&events), "", 0, false);
            let (outcome, seen) = turn(&cli, &dir, Some("ana"), 10).await;
            assert!(outcome.ok, "{:?}", outcome.error);
            assert_eq!(outcome.end, crate::chat::engine::End::Completed);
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
        async fn only_the_apps_mcp_tools_can_act_and_anything_else_is_shown_as_a_step() {
            let dir = TempDir::new("codex-builtins");
            let listing = json!({ "models": [{ "slug": "gpt-test", "tool_mode": "code_mode_only", "multi_agent_version": "v2", "apply_patch_tool_type": "freeform", "shell_type": "unified_exec", "supports_search_tool": true, "experimental_supported_tools": ["clock"] }] });
            let patched = tool_free(&listing).unwrap();
            let model = &patched["models"][0];
            for (field, value) in safe_fields() {
                assert_eq!(model.get(field), Some(&value), "{field} is set to its off value, not left out");
            }
            assert_eq!(model["slug"], "gpt-test");
            let events = [
                json!({ "type": "item.started", "item": { "id": "x1", "type": "command_execution", "command": "ls", "aggregated_output": "", "exit_code": null, "status": "in_progress" } }),
                json!({ "type": "item.completed", "item": { "id": "x1", "type": "command_execution", "command": "ls", "aggregated_output": "a\n", "exit_code": 3, "status": "failed" } }),
                json!({ "type": "item.completed", "item": { "id": "p1", "type": "file_change", "changes": [{ "path": "/x", "kind": "add" }], "status": "completed" } }),
                json!({ "type": "item.started", "item": { "id": "w1", "type": "web_search", "query": "hava" } }),
                json!({ "type": "item.completed", "item": { "id": "w1", "type": "web_search", "query": "hava" } }),
                json!({ "type": "item.started", "item": { "id": "r1", "type": "mcp_tool_call", "server": "codex", "tool": "list_mcp_resources", "arguments": {} } }),
                json!({ "type": "item.completed", "item": { "id": "r1", "type": "mcp_tool_call", "server": "codex", "tool": "list_mcp_resources", "result": { "content": [{ "type": "text", "text": "{}" }] } } }),
                json!({ "type": "turn.completed", "usage": {} }),
            ];
            let cli = codex(&dir, "codex", &lines(&events), "", 0, false);
            let (outcome, seen) = turn(&cli, &dir, None, 10).await;
            assert!(outcome.ok, "{:?}", outcome.error);
            let used: Vec<String> = seen.iter().filter_map(|e| if let TurnEvent::ToolUse { name, .. } = e { Some(name.clone()) } else { None }).collect();
            assert_eq!(used, ["codex_command_execution", "codex_file_change", "codex_web_search", "codex_list_mcp_resources"]);
            assert!(used.iter().all(|n| is_builtin(n)) && !is_builtin("mcp__tools__task_create"));
            assert!(seen.iter().any(|e| matches!(e, TurnEvent::ToolResult { id, is_error: true, text } if id == "x1" && text == "a\n")), "a failed command is shown as a failed step");
            let args = cli.args();
            for feature in ["shell_tool", "unified_exec", "view_image", "image_generation", "multi_agent", "multi_agent_v2", "code_mode", "code_mode_only", "apps", "plugins", "browser_use", "computer_use", "memories", "standalone_web_search"] {
                assert!(args.windows(2).any(|w| w[0] == "--disable" && w[1] == feature), "{feature} stays off");
            }
            for setting in ["web_search=\"disabled\"", "tools.update_plan.enabled=false", "tools.experimental_request_user_input.enabled=false", "skills.include_instructions=false", "sandbox_mode=\"read-only\"", "approval_policy=\"never\""] {
                assert!(args.iter().any(|a| a == setting), "{setting}");
            }
            let cap = format!("mcp_servers.tools.tool_timeout_sec={}", crate::rules::LOCAL.codex_tool_timeout_seconds);
            assert!(args.contains(&cap), "the tool-call cap is the most Codex takes");
            assert!(!args.iter().any(|a| a.starts_with("model_catalog_json=")), "a listing Codex didn't give is never passed");
            let fresh = crate::chat::engine::Home::at(dir.join("engines-2"));
            cli.reply(&["debug", "models"], &listing.to_string(), Duration::ZERO);
            let catalog = catalog_path(&fresh, &catalog_key(&cli.exe, &fresh).await.unwrap());
            assert!(refresh_catalog(&cli.exe, &fresh, &catalog).await);
            assert_eq!(serde_json::from_slice::<Value>(&std::fs::read(&catalog).unwrap()).unwrap(), patched);
            let mut with_catalog = spec(&cli, &dir, None, 10);
            with_catalog.home = fresh.clone();
            run_turn(with_catalog, CancellationToken::new(), |_| {}).await;
            let expected = format!("model_catalog_json={}", toml_string(&catalog.to_string_lossy()));
            assert!(cli.args().contains(&expected), "the tool-free catalog replaces the built-in one");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_turn_never_waits_for_the_model_listing_and_one_refresh_serves_the_next_turns() {
            let dir = TempDir::new("codex-catalog-background");
            let cli = FakeCli::new(&dir, "codex", "codex-cli 1.0.0", &done(), "", 0, false);
            cli.reply(&["debug", "models"], &listing("gpt-test"), Duration::from_secs(3));
            let home = crate::chat::engine::Home::at(dir.join("engines"));
            let catalog = catalog_path(&home, &catalog_key(&cli.exe, &home).await.unwrap());
            let started = std::time::Instant::now();
            let (first, _) = turn(&cli, &dir, None, 5).await;
            let (second, _) = turn(&cli, &dir, None, 5).await;
            assert!(first.ok && second.ok, "{:?} {:?}", first.error, second.error);
            assert!(started.elapsed() < Duration::from_secs(3), "the turns ran while the listing was still loading: {:?}", started.elapsed());
            assert!(!catalog.exists());
            assert!(runs(&cli).iter().all(|run| !passes_catalog(run)), "no catalog is passed before one is ready");
            assert!(cli.calls().iter().all(|call| call.first().is_some_and(|a| a == "exec") || call == &["debug", "models"]));
            assert!(until(|| catalog.is_file()).await, "the listing is refreshed in the background");
            assert_eq!(listings(&cli), 1, "two turns while a refresh runs start it once");
            let (third, _) = turn(&cli, &dir, None, 5).await;
            assert!(third.ok);
            assert!(passes_catalog(runs(&cli).last().unwrap()), "the ready catalog is used by the next turn");
            assert_eq!(listings(&cli), 1, "a fresh catalog is not listed again");
            assert_eq!(runs(&cli).len(), 3);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn listing_models_with_a_stale_catalog_runs_the_listing_once_and_keeps_it_as_the_catalog() {
            let dir = TempDir::new("codex-list-once");
            let cli = FakeCli::new(&dir, "codex", "codex-cli 1.0.0", &done(), "", 0, false);
            cli.reply(&["debug", "models"], &listing("gpt-test"), Duration::ZERO);
            let home = crate::chat::engine::Home::at(dir.join("engines"));
            let catalog = catalog_path(&home, &catalog_key(&cli.exe, &home).await.unwrap());
            assert!(!recent(&catalog));
            let chat = crate::chat::Chat::default();
            let shown = chat.codex_catalog(&cli.exe, &home).await;
            assert_eq!(shown.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["gpt-test"]);
            tokio::time::sleep(Duration::from_millis(500)).await;
            assert_eq!(listings(&cli), 1, "one listing serves the picker and the catalog: {:?}", cli.calls());
            assert!(catalog.is_file() && lists(&catalog, "gpt-test"), "the stale catalog is written from that same listing");
            let (turned, _) = turn(&cli, &dir, None, 5).await;
            assert!(turned.ok && passes_catalog(runs(&cli).last().unwrap()));
            assert_eq!(listings(&cli), 1, "the turn uses it without listing again");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn codex_version_is_asked_once_until_the_program_or_the_account_changes() {
            let dir = TempDir::new("codex-version-once");
            let cli = FakeCli::new(&dir, "codex", "codex-cli 1.0.0", &done(), "", 0, false);
            cli.reply(&["debug", "models"], &listing("gpt-test"), Duration::ZERO);
            let home = crate::chat::engine::Home::at(dir.join("engines"));
            std::fs::create_dir_all(home.codex()).unwrap();
            std::fs::write(home.codex().join("auth.json"), json!({ "tokens": { "account_id": "hesap-bir" } }).to_string()).unwrap();
            assert!(turn(&cli, &dir, None, 5).await.0.ok);
            assert_eq!(cli.versions(), 1, "the first turn asks the version");
            assert!(turn(&cli, &dir, None, 5).await.0.ok);
            assert!(turn(&cli, &dir, None, 5).await.0.ok);
            assert_eq!(cli.versions(), 1, "later turns never start codex --version again");
            let key = catalog_key(&cli.exe, &home).await.unwrap();
            std::fs::write(home.codex().join("auth.json"), json!({ "tokens": { "account_id": "hesap-iki", "access_token": "yeni" } }).to_string()).unwrap();
            assert_ne!(catalog_key(&cli.exe, &home).await.unwrap(), key, "another account is noticed from auth.json");
            assert_eq!(cli.versions(), 1, "without asking the version again");
            let upgraded = FakeCli::new(&dir, "codex", "codex-cli 2.0.0 (yeni sürüm)", &done(), "", 0, false);
            let after = catalog_key(&upgraded.exe, &home).await.unwrap();
            assert_eq!(cli.versions(), 2, "a changed program is asked again");
            assert_ne!(after, key);
            assert_eq!(catalog_key(&upgraded.exe, &home).await.unwrap(), after);
            assert_eq!(cli.versions(), 2);
        }

        #[test]
        fn the_codex_version_comes_from_its_own_package_beside_the_launcher_not_a_home_package() {
            let dir = TempDir::new("codex-package-home");
            let home = dir.join("Users").join("deniz");
            let npm = home.join("AppData").join("Roaming").join("npm");
            let package = npm.join("node_modules").join("@openai").join("codex");
            std::fs::create_dir_all(&package).unwrap();
            std::fs::write(home.join("package.json"), json!({ "name": "deniz", "private": true }).to_string()).unwrap();
            std::fs::write(npm.join("package.json"), json!({ "name": "other-tool", "version": "9.9.9" }).to_string()).unwrap();
            let launcher = npm.join("codex.cmd");
            std::fs::write(&launcher, "@echo off").unwrap();
            assert_eq!(package_version(&launcher, &launcher), None, "a launcher with no codex package of its own has no package version");
            std::fs::write(package.join("package.json"), json!({ "name": "@openai/codex", "version": "0.171.0" }).to_string()).unwrap();
            assert_eq!(package_version(&launcher, &launcher).as_deref(), Some("0.171.0"), "the package beside the launcher wins over a home package.json and another tool's package");
            let unix = dir.join("lib").join("node_modules").join("@openai").join("codex");
            std::fs::create_dir_all(unix.join("bin")).unwrap();
            std::fs::write(unix.join("package.json"), json!({ "name": "@openai/codex", "version": "0.172.0" }).to_string()).unwrap();
            let script = unix.join("bin").join("codex.js");
            std::fs::write(&script, "").unwrap();
            assert_eq!(package_version(&script, &dir.join("bin").join("codex")).as_deref(), Some("0.172.0"), "a linked launcher finds the package above the program");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn an_npm_codex_upgraded_under_the_same_launcher_is_noticed() {
            let dir = TempDir::new("codex-npm-upgrade");
            let package = dir.join("node_modules").join("@openai").join("codex");
            let bin = package.join("bin");
            let home = crate::chat::engine::Home::at(dir.join("engines"));
            let place = |version: &str, cli: &str| {
                std::fs::create_dir_all(&bin).unwrap();
                std::fs::write(package.join("package.json"), json!({ "name": "@openai/codex", "version": version }).to_string()).unwrap();
                FakeCli::new(&bin, "codex", cli, &done(), "", 0, false)
            };
            let fixed = std::time::SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
            let pin = |cli: &FakeCli| std::fs::File::options().write(true).open(&cli.exe).unwrap().set_modified(fixed).unwrap();
            let first = place("1.0.0", "codex-cli 1.0.0");
            pin(&first);
            let key = catalog_key(&first.exe, &home).await.unwrap();
            assert_eq!(catalog_key(&first.exe, &home).await.unwrap(), key);
            assert_eq!(first.versions(), 1);
            let upgraded = place("2.0.0", "codex-cli 2.0.0");
            pin(&upgraded);
            assert_eq!(std::fs::metadata(&upgraded.exe).unwrap().modified().unwrap(), fixed, "npm keeps the launcher's time");
            let after = catalog_key(&upgraded.exe, &home).await.unwrap();
            assert_eq!(upgraded.versions(), 2, "the upgrade is noticed from the package version");
            assert_ne!(after, key);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_catalog_belongs_to_one_codex_version_and_one_account() {
            let dir = TempDir::new("codex-catalog-key");
            let home = crate::chat::engine::Home::at(dir.join("engines"));
            std::fs::create_dir_all(home.codex()).unwrap();
            let auth = |account: &str, token: &str| std::fs::write(home.codex().join("auth.json"), json!({ "OPENAI_API_KEY": null, "tokens": { "account_id": account, "access_token": token } }).to_string()).unwrap();
            auth("hesap-bir", "erisim-1");
            let first = FakeCli::new(&dir, "first", "codex-cli 1.0.0", "", "", 0, false);
            first.reply(&["debug", "models"], &listing("gpt-test"), Duration::ZERO);
            let upgraded = FakeCli::new(&dir, "upgraded", "codex-cli 2.0.0", "", "", 0, false);
            upgraded.reply(&["debug", "models"], "", Duration::ZERO);
            let key = catalog_key(&first.exe, &home).await.unwrap();
            let catalog = catalog_path(&home, &key);
            assert!(refresh_catalog(&first.exe, &home, &catalog).await);
            assert_eq!(catalog_for(&first.exe, &home, "gpt-test").await, Some(catalog.clone()));
            assert_eq!(catalog_for(&first.exe, &home, "baska-model").await, None, "a catalog without the chosen model is not passed");
            assert_ne!(catalog_key(&upgraded.exe, &home).await.unwrap(), key);
            assert_eq!(catalog_for(&upgraded.exe, &home, "gpt-test").await, None, "another Codex version does not use this catalog");
            auth("hesap-bir", "erisim-2");
            assert_eq!(catalog_key(&first.exe, &home).await.unwrap(), key, "a refreshed token of the same account keeps the catalog");
            first.reply(&["debug", "models"], &listing("gpt-test"), Duration::from_secs(2));
            auth("hesap-iki", "erisim-3");
            let other = catalog_path(&home, &catalog_key(&first.exe, &home).await.unwrap());
            assert_ne!(other, catalog);
            assert_eq!(catalog_for(&first.exe, &home, "gpt-test").await, None, "another account does not use this catalog");
            assert!(until(|| other.is_file()).await, "the new account's catalog is listed in the background");
            assert_eq!(catalog_for(&first.exe, &home, "gpt-test").await, Some(other.clone()));
            assert!(!catalog.exists(), "the previous account's catalog is removed");
            for entry in std::fs::read_dir(home.codex()).unwrap().flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                let text = std::fs::read_to_string(entry.path()).unwrap_or_default();
                assert!(!name.contains("hesap") && (name == "auth.json" || !text.contains("hesap")), "the account is never written in clear: {name}");
            }
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn an_empty_or_unreadable_listing_is_never_written_or_passed() {
            let dir = TempDir::new("codex-catalog-empty");
            for (name, out, exit) in [("empty", "{\"models\":[]}", 0), ("bare", "[]", 0), ("broken", "not json", 0), ("nameless", "{\"models\":[{\"display_name\":\"x\"}]}", 0), ("failed", listing("gpt-test").as_str(), 1)] {
                let cli = FakeCli::new(&dir, name, "codex-cli 1.0.0", out, "", exit, false);
                let home = crate::chat::engine::Home::at(dir.join(format!("engines-{name}")));
                let catalog = catalog_path(&home, &catalog_key(&cli.exe, &home).await.unwrap());
                assert!(!refresh_catalog(&cli.exe, &home, &catalog).await, "{name}");
                let written: Vec<String> = std::fs::read_dir(home.codex()).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.starts_with(CATALOG_PREFIX)).collect();
                assert!(written.is_empty(), "{name}: {written:?}");
            }
            let cli = FakeCli::new(&dir, "codex", "codex-cli 1.0.0", &done(), "", 0, false);
            cli.reply(&["debug", "models"], "{\"models\":[]}", Duration::ZERO);
            let home = crate::chat::engine::Home::at(dir.join("engines"));
            let catalog = catalog_path(&home, &catalog_key(&cli.exe, &home).await.unwrap());
            assert!(turn(&cli, &dir, None, 5).await.0.ok);
            assert!(until(|| listings(&cli) == 1 && !crate::state::lock(refreshing()).contains(&catalog)).await);
            assert!(turn(&cli, &dir, None, 5).await.0.ok);
            assert!(!catalog.exists());
            assert!(runs(&cli).iter().all(|run| !passes_catalog(run)), "an empty listing is never passed to Codex");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn codex_refusing_the_catalog_runs_the_turn_again_without_it() {
            let dir = TempDir::new("codex-catalog-refused");
            let refusing = FakeCli::new(&dir, "codex", "codex-cli 1.0.0", "", "Error: failed to parse model_catalog_json path `x` as JSON: unknown variant `zzz`\n", 1, false);
            refusing.reply(&["debug", "models"], &listing("gpt-test"), Duration::ZERO);
            let home = crate::chat::engine::Home::at(dir.join("engines"));
            let catalog = catalog_path(&home, &catalog_key(&refusing.exe, &home).await.unwrap());
            assert!(refresh_catalog(&refusing.exe, &home, &catalog).await);
            let (outcome, _) = turn(&refusing, &dir, None, 5).await;
            assert!(!outcome.ok);
            let tried = runs(&refusing);
            assert_eq!(tried.len(), 2, "the turn is tried once more");
            assert!(passes_catalog(&tried[0]) && !passes_catalog(&tried[1]), "the second try leaves the catalog out");
            assert!(bad_mark(&catalog).is_file(), "the refused catalog is marked");
            assert!(!refresh_catalog(&refusing.exe, &home, &catalog).await, "a marked catalog is not listed again right away");
            turn(&refusing, &dir, None, 5).await;
            let tried = runs(&refusing);
            assert_eq!(tried.len(), 3);
            assert!(!passes_catalog(&tried[2]), "a marked catalog is not passed again");
            assert_eq!(listings(&refusing), 1);
            let other = TempDir::new("codex-catalog-other-failure");
            let failing = FakeCli::new(&other, "codex", "codex-cli 1.0.0", "", "stream disconnected\n", 1, false);
            failing.reply(&["debug", "models"], &listing("gpt-test"), Duration::ZERO);
            let home = crate::chat::engine::Home::at(other.join("engines"));
            let catalog = catalog_path(&home, &catalog_key(&failing.exe, &home).await.unwrap());
            assert!(refresh_catalog(&failing.exe, &home, &catalog).await);
            turn(&failing, &other, None, 5).await;
            assert_eq!(runs(&failing).len(), 1, "a failure that is not about the catalog is not retried");
            assert!(!bad_mark(&catalog).exists());
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_hold_longer_than_the_idle_limit_keeps_a_codex_turn_alive() {
            let dir = TempDir::new("codex-hold");
            let silent = FakeCli::new(&dir, "silent", "1", "", "", 0, true);
            silent.reply(&["debug", "models"], "", Duration::ZERO);
            let session = crate::chat::store::new_id();
            let quick = |busy: Option<String>| TurnSpec { idle: Duration::from_millis(600), busy, tools_url: None, ..spec(&silent, &dir, None, 5) };
            let started = std::time::Instant::now();
            let alone = run_turn(quick(Some(session.clone())), CancellationToken::new(), |_| {}).await;
            assert!(alone.error.is_some() && started.elapsed() < Duration::from_secs(2), "without a hold the idle limit ends a silent turn");
            let held_session = session.clone();
            let hold = tokio::spawn(async move {
                let _busy = crate::tools::approval::busy(&held_session);
                tokio::time::sleep(Duration::from_secs(3)).await;
            });
            let started = std::time::Instant::now();
            let held = run_turn(quick(Some(session)), CancellationToken::new(), |_| {}).await;
            assert!(started.elapsed() >= Duration::from_secs(3), "a hold keeps the turn alive past the idle limit: {:?} {:?}", started.elapsed(), held.error);
            hold.await.unwrap();
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_codex_turn_stops_at_the_step_limit_and_explains_failures() {
            let dir = TempDir::new("codex-fail");
            let call = |id: &str| json!({ "type": "item.started", "item": { "type": "mcp_tool_call", "id": id, "tool": "t", "arguments": {} } });
            let busy = codex(&dir, "busy", &lines(&[call("a"), call("b"), call("c")]), "", 0, true);
            let (outcome, _) = turn(&busy, &dir, None, 2).await;
            assert_eq!(outcome.end, crate::chat::engine::End::StepLimit);
            assert!(!outcome.ok && outcome.error.unwrap().contains('2'), "the step limit ends the turn");
            let failed = codex(&dir, "failed", &lines(&[json!({ "type": "error", "message": "stream disconnected" }), json!({ "type": "turn.failed", "error": { "message": "401 Unauthorized" } })]), "", 1, false);
            assert!(turn(&failed, &dir, None, 5).await.0.needs_login());
            let earlier = codex(&dir, "earlier", &lines(&[json!({ "type": "error", "message": "quota exceeded" }), json!({ "type": "turn.failed" })]), "", 1, false);
            assert!(turn(&earlier, &dir, None, 5).await.0.error.unwrap().contains("quota exceeded"), "the last error explains a failed turn");
            let crashed = codex(&dir, "crashed", "", "Reading additional input from stdin...\nmodel is not supported\n", 1, false);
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
