use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWriteExt};
use tokio::process::{Child, ChildStdin, Command};
use tokio_util::sync::CancellationToken;

use crate::error::{AppError, AppResult};

pub fn idle_limit() -> Duration {
    Duration::from_secs(crate::rules::LOCAL.engine_idle_seconds as u64)
}
const LOGIN_LIMIT: Duration = Duration::from_secs(crate::rules::LOCAL.engine_login_seconds as u64);
const STDERR_TAIL: usize = crate::rules::LOCAL.engine_stderr_kb as usize * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    #[default]
    Claude,
    Codex,
    Grok,
    Api,
}

impl Provider {
    pub fn as_str(self) -> &'static str {
        match self {
            Provider::Claude => "claude",
            Provider::Codex => "codex",
            Provider::Grok => "grok",
            Provider::Api => "api",
        }
    }
}

#[derive(Clone)]
pub struct TurnInput {
    pub text: String,
    pub images: Vec<PathBuf>,
    pub history: Option<String>,
}

impl TurnInput {
    pub fn prompt_text(&self, reminder: &str) -> String {
        let mut out = String::new();
        if let Some(history) = &self.history {
            out.push_str(history);
            out.push_str("\n\n");
        }
        out.push_str(&if self.text.trim().is_empty() { crate::t!("ai.chat.see_attachments") } else { self.text.clone() });
        if self.history.is_some() {
            out.push_str(&crate::t!("ai.chat.history.new_close"));
        }
        out.push_str("\n\n");
        out.push_str(reminder);
        out
    }
}

#[derive(Debug, Clone)]
pub enum TurnEvent {
    TextDelta(String),
    TextBlock(String),
    ToolStart { id: String, name: String },
    ToolInput { id: String, delta: String },
    ToolUse { id: String, name: String, input: Value },
    ToolResult { id: String, text: String, is_error: bool },
    Retry { attempt: u32, of: u32, seconds: u64 },
}

pub fn partial_json(raw: &str) -> Option<Value> {
    let mut closers: Vec<char> = Vec::new();
    let mut in_string = false;
    let mut escaped = false;
    let mut string_start = 0usize;
    for (i, c) in raw.char_indices() {
        if in_string {
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == '"' {
                in_string = false;
            }
            continue;
        }
        match c {
            '"' => {
                in_string = true;
                string_start = i;
            }
            '{' => closers.push('}'),
            '[' => closers.push(']'),
            '}' | ']' => {
                closers.pop();
            }
            _ => {}
        }
    }
    let mut text = raw.to_string();
    if in_string {
        if escaped {
            text.pop();
        }
        if let Some(at) = text.rfind("\\u").filter(|at| *at > string_start && text.len() - at < 6) {
            text.truncate(at);
        }
        text.push('"');
    }
    let trimmed = text.trim_end();
    let mut text = trimmed.to_string();
    if text.ends_with(',') {
        text.pop();
    } else if text.ends_with(':') {
        text.push_str("null");
    } else if closers.last() == Some(&'}') && text.ends_with('"') {
        let before = text[..text.len() - 1].rfind('"').map(|q| text[..q].trim_end().to_string()).unwrap_or_default();
        if before.ends_with('{') || before.ends_with(',') {
            text.push_str(":null");
        }
    }
    for closer in closers.iter().rev() {
        text.push(*closer);
    }
    serde_json::from_str(&text).ok()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Issue {
    Connection,
    Model,
    Limit,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum End {
    Completed,
    Stopped,
    #[default]
    Error,
    StepLimit,
}

#[derive(Debug, Clone, Default)]
pub struct TurnOutcome {
    pub session: Option<String>,
    pub ok: bool,
    pub stopped: bool,
    pub error: Option<String>,
    pub issue: Option<Issue>,
    pub usage: Option<Value>,
    pub model: Option<String>,
    pub end: End,
}

impl TurnOutcome {
    pub fn complete(&mut self) {
        self.ok = true;
        self.end = End::Completed;
    }

    pub fn stop(&mut self) {
        self.stopped = true;
        self.end = End::Stopped;
    }

    pub fn fail(&mut self) {
        self.ok = false;
        if self.end == End::Completed {
            self.end = End::Error;
        }
    }

    pub fn step_limit(&mut self, max_turns: u32) {
        self.error = Some(crate::t!("core.chat.turn_limit", limit = max_turns));
        self.end = End::StepLimit;
    }

    pub fn needs_login(&self) -> bool {
        self.issue == Some(Issue::Connection)
    }
}

pub fn kill_tree(pid: Option<u32>) {
    #[cfg(windows)]
    if let Some(pid) = pid {
        let mut tree = std::process::Command::new("taskkill");
        tree.args(["/T", "/F", "/PID", &pid.to_string()]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        crate::procs::hide_window(&mut tree);
        let _ = tree.status();
    }
    #[cfg(not(windows))]
    let _ = pid;
}

pub fn stop(child: &mut Child) {
    kill_tree(child.id());
    let _ = child.start_kill();
}

pub fn hide(command: &mut Command) {
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    #[cfg(not(windows))]
    let _ = command;
}

pub fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

pub fn exe_name(base: &str) -> String {
    if cfg!(windows) {
        format!("{base}.exe")
    } else {
        base.to_string()
    }
}

pub fn path_candidates(base: &str) -> Vec<PathBuf> {
    let name = exe_name(base);
    let mut out = Vec::new();
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            out.push(dir.join(&name));
            if cfg!(windows) {
                out.push(dir.join(format!("{base}.cmd")));
            }
        }
    }
    if cfg!(windows) {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            out.push(PathBuf::from(&appdata).join("npm").join(format!("{base}.cmd")));
        }
    }
    if let Some(h) = home() {
        out.push(h.join(".local").join("bin").join(&name));
        out.push(h.join(".npm-global").join("bin").join(&name));
        out.push(h.join(".bun").join("bin").join(&name));
    }
    if cfg!(target_os = "macos") {
        out.push(PathBuf::from("/opt/homebrew/bin").join(&name));
        out.push(PathBuf::from("/usr/local/bin").join(&name));
    }
    if cfg!(target_os = "linux") {
        out.push(PathBuf::from("/usr/local/bin").join(&name));
        out.push(PathBuf::from("/usr/bin").join(&name));
    }
    out
}

#[cfg(not(test))]
pub async fn installed(base: &str, candidates: Vec<PathBuf>) -> Option<PathBuf> {
    if let Some(found) = candidates.into_iter().find(|p| p.is_file()) {
        return Some(found);
    }
    shell_lookup(base).await
}

#[cfg(test)]
pub async fn installed(base: &str, _candidates: Vec<PathBuf>) -> Option<PathBuf> {
    test_cli::chosen(base)
}

#[cfg(test)]
pub mod test_cli {
    use std::collections::HashMap;
    use std::path::PathBuf;
    use std::sync::Mutex;

    static CHOSEN: Mutex<Option<HashMap<String, Option<PathBuf>>>> = Mutex::new(None);

    pub fn set(base: &str, exe: Option<PathBuf>) {
        CHOSEN.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get_or_insert_with(HashMap::new).insert(base.to_string(), exe);
    }

    pub async fn system(base: &str) -> Option<PathBuf> {
        let candidates = super::path_candidates(base);
        let found = match candidates.into_iter().find(|p| p.is_file()) {
            Some(found) => Some(found),
            None => super::shell_lookup(base).await,
        };
        set(base, found.clone());
        found
    }

    pub(super) fn chosen(base: &str) -> Option<PathBuf> {
        if let Some(exe) = CHOSEN.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().and_then(|m| m.get(base)) {
            return exe.clone();
        }
        eprintln!("a test looked for the installed `{base}` CLI, which tests never use: answer through crate::testing::MockModel (the chat test model seam), give a fake one with crate::chat::engine::test_cli::set(\"{base}\", Some(FakeCli.exe)), or say it is missing with test_cli::set(\"{base}\", None)");
        std::process::exit(101);
    }
}

pub async fn shell_lookup(base: &str) -> Option<PathBuf> {
    if cfg!(windows) || !base.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return None;
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut command = Command::new(shell);
    command.args(["-lc", &format!("command -v {base}")]).stdin(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
    let output = tokio::time::timeout(Duration::from_secs(crate::rules::LOCAL.login_shell_seconds as u64), command.output()).await.ok()?.ok()?;
    let path = PathBuf::from(String::from_utf8_lossy(&output.stdout).trim());
    path.is_file().then_some(path)
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Home {
    claude: PathBuf,
    codex: PathBuf,
    grok: PathBuf,
    managed: bool,
}

impl Home {
    pub fn of(data: &crate::user_data::UserData) -> Self {
        Self::at(data.engines_dir())
    }

    pub fn at(dir: PathBuf) -> Self {
        Self { claude: dir.join("claude"), codex: dir.join("codex"), grok: dir.join("grok"), managed: true }
    }

    #[cfg(test)]
    pub fn system() -> Self {
        let home = self::home().unwrap_or_default();
        Self { claude: home.join(".claude"), codex: home.join(".codex"), grok: home.join(".grok"), managed: false }
    }

    pub fn claude(&self) -> PathBuf {
        self.claude.clone()
    }

    pub fn codex(&self) -> PathBuf {
        self.codex.clone()
    }

    pub fn grok(&self) -> PathBuf {
        self.grok.clone()
    }

    fn prepare(&self) {
        if !self.managed {
            return;
        }
        let _ = std::fs::create_dir_all(self.claude());
        let grok = self.grok();
        if std::fs::create_dir_all(&grok).is_ok() {
            let config = grok.join("config.toml");
            let current = std::fs::read_to_string(&config).unwrap_or_default();
            let wanted = super::grok::configured(&current);
            if wanted != current {
                let _ = std::fs::write(&config, wanted);
            }
        }
        let codex = self.codex();
        if std::fs::create_dir_all(&codex).is_err() {
            return;
        }
        let config = codex.join("config.toml");
        let current = std::fs::read_to_string(&config).unwrap_or_default();
        if !current.lines().any(|l| l.trim_start().starts_with("cli_auth_credentials_store")) {
            let _ = std::fs::write(&config, format!("cli_auth_credentials_store = \"file\"\n{current}"));
        }
    }

    pub fn apply(&self, command: &mut Command) {
        self.prepare();
        command.env("CLAUDE_CONFIG_DIR", self.claude()).env("CODEX_HOME", self.codex()).env("GROK_HOME", self.grok());
    }
}

pub async fn capture(label: &str, exe: &Path, args: &[&str], home: Option<&Home>, timeout: Duration) -> AppResult<(bool, String, String)> {
    let mut command = Command::new(exe);
    command.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    if let Some(home) = home {
        home.apply(&mut command);
    }
    hide(&mut command);
    let child = command.spawn().map_err(|e| AppError::Model(crate::t!("core.chat.run_failed", name = label, detail = e)))?;
    let pid = child.id();
    let output = match tokio::time::timeout(timeout, child.wait_with_output()).await {
        Ok(done) => done.map_err(|e| AppError::Model(crate::t!("core.chat.run_failed", name = label, detail = e)))?,
        Err(_) => {
            kill_tree(pid);
            return Err(AppError::Model(crate::t!("core.chat.no_response", name = label)));
        }
    };
    Ok((output.status.success(), String::from_utf8_lossy(&output.stdout).into_owned(), String::from_utf8_lossy(&output.stderr).into_owned()))
}

pub async fn run_installer(label: &str, unix_url: &str, windows_url: &str, log: &Path) -> AppResult<()> {
    let log_file = std::fs::File::create(log)?;
    let mut command = if cfg!(windows) {
        let mut c = Command::new("powershell");
        c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &format!("irm {windows_url} | iex")]);
        c
    } else {
        let mut c = Command::new("/bin/bash");
        c.args(["-c", &format!("curl -fsSL {unix_url} | bash")]);
        c
    };
    command.stdin(Stdio::null()).stdout(Stdio::from(log_file.try_clone()?)).stderr(Stdio::from(log_file)).kill_on_drop(true);
    hide(&mut command);
    let status = tokio::time::timeout(Duration::from_secs(crate::rules::LOCAL.engine_install_seconds as u64), command.status())
        .await
        .map_err(|_| AppError::Model(crate::t!("core.chat.install_timeout", name = label)))?
        .map_err(|e| AppError::Model(crate::t!("core.chat.install_failed", name = label, detail = e)))?;
    if !status.success() {
        let text = std::fs::read_to_string(log).unwrap_or_default();
        return Err(AppError::Model(crate::t!("core.chat.install_error", name = label, detail = last_lines(&text, 4, |_| true))));
    }
    Ok(())
}

pub fn feed(stdin: Option<ChildStdin>, bytes: Vec<u8>) {
    if let Some(mut stdin) = stdin {
        tokio::spawn(async move {
            let _ = stdin.write_all(&bytes).await;
            let _ = stdin.shutdown().await;
        });
    }
}

pub fn drain_tail<R: AsyncRead + Unpin + Send + 'static>(stream: Option<R>) -> tokio::task::JoinHandle<String> {
    tokio::spawn(async move {
        let mut tail: Vec<u8> = Vec::new();
        if let Some(mut stream) = stream {
            let mut buf = [0u8; 8192];
            while let Ok(n) = stream.read(&mut buf).await {
                if n == 0 {
                    break;
                }
                tail.extend_from_slice(&buf[..n]);
                if tail.len() > STDERR_TAIL * 2 {
                    tail.drain(..tail.len() - STDERR_TAIL);
                }
            }
        }
        String::from_utf8_lossy(&tail).into_owned()
    })
}

pub fn last_lines(text: &str, count: usize, keep: impl Fn(&str) -> bool) -> String {
    let tail: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty() && keep(l)).rev().take(count).collect();
    tail.into_iter().rev().collect::<Vec<_>>().join("\n")
}

pub async fn reap(child: &mut Child, pid: Option<u32>) {
    if tokio::time::timeout(Duration::from_secs(crate::rules::LOCAL.engine_reap_seconds as u64), child.wait()).await.is_err() {
        stop(child);
        let _ = tokio::time::timeout(Duration::from_secs(crate::rules::LOCAL.engine_stderr_seconds as u64), child.wait()).await;
    }
    if let Some(pid) = pid {
        crate::procs::unregister(pid);
    }
}

fn find_url(text: &str) -> Option<String> {
    text.split_whitespace().find(|w| w.starts_with("https://")).map(|w| w.trim_end_matches(['.', ',', ')']).to_string())
}

#[derive(Default)]
pub struct Login {
    stop: Mutex<Option<CancellationToken>>,
    url: Arc<Mutex<Option<String>>>,
}

impl Login {
    pub async fn start(&self, label: &str, exe: &Path, args: &[&str], home: &Home) -> AppResult<Option<String>> {
        self.cancel();
        let mut command = Command::new(exe);
        command.args(args).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
        home.apply(&mut command);
        hide(&mut command);
        let mut child = command.spawn().map_err(|e| AppError::Model(crate::t!("core.chat.login_failed", name = label, detail = e)))?;
        if let Ok(mut u) = self.url.lock() {
            *u = None;
        }
        for stream in [child.stdout.take().map(|s| Box::new(s) as Box<dyn tokio::io::AsyncRead + Unpin + Send>), child.stderr.take().map(|s| Box::new(s) as Box<dyn tokio::io::AsyncRead + Unpin + Send>)].into_iter().flatten() {
            let url = Arc::clone(&self.url);
            tokio::spawn(async move {
                let mut lines = tokio::io::BufReader::new(stream).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if let Some(found) = find_url(&line) {
                        if let Ok(mut u) = url.lock() {
                            u.get_or_insert(found);
                        }
                    }
                }
            });
        }
        let token = CancellationToken::new();
        if let Ok(mut slot) = self.stop.lock() {
            *slot = Some(token.clone());
        }
        tokio::spawn(async move {
            tokio::select! {
                _ = child.wait() => {}
                _ = token.cancelled() => {
                    stop(&mut child);
                    let _ = child.wait().await;
                }
                _ = tokio::time::sleep(LOGIN_LIMIT) => {
                    stop(&mut child);
                    let _ = child.wait().await;
                }
            }
        });
        for _ in 0..crate::rules::LOCAL.engine_login_polls {
            tokio::time::sleep(Duration::from_millis(crate::rules::LOCAL.engine_login_poll_ms as u64)).await;
            if let Some(u) = self.url.lock().ok().and_then(|u| u.clone()) {
                return Ok(Some(u));
            }
        }
        Ok(None)
    }

    pub fn cancel(&self) {
        if let Some(token) = self.stop.lock().ok().and_then(|mut s| s.take()) {
            token.cancel();
        }
    }
}

fn sanitized(path: &Path) -> String {
    path.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect()
}

fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    match text.strip_prefix(r"\\?\") {
        Some(rest) => PathBuf::from(rest),
        None => path.to_path_buf(),
    }
}

fn project_names(workdir: &Path) -> Vec<String> {
    let mut names = vec![sanitized(workdir)];
    if let Ok(real) = std::fs::canonicalize(workdir) {
        let name = sanitized(&plain(&real));
        if !names.contains(&name) {
            names.push(name);
        }
    }
    names
}

pub fn claude_transcripts(home: &Home, workdir: &Path) -> Vec<PathBuf> {
    project_names(workdir).into_iter().map(|name| home.claude().join("projects").join(name)).collect()
}

pub fn legacy_claude_transcripts(workdir: &Path) -> Vec<PathBuf> {
    let Some(home) = self::home() else { return Vec::new() };
    project_names(workdir).into_iter().map(|name| home.join(".claude").join("projects").join(name)).collect()
}

fn safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

pub async fn forget(sessions: Vec<(String, String)>, workdirs: Vec<PathBuf>, home: Home) {
    let mut codex_ids = Vec::new();
    let mut grok_ids = Vec::new();
    for (provider, id) in sessions {
        if !safe_id(&id) {
            continue;
        }
        match provider.as_str() {
            "claude" => {
                for dir in workdirs.iter().flat_map(|w| claude_transcripts(&home, w)).chain(workdirs.iter().flat_map(|w| legacy_claude_transcripts(w))) {
                    let _ = std::fs::remove_file(dir.join(format!("{id}.jsonl")));
                    let _ = std::fs::remove_dir_all(dir.join(&id));
                }
            }
            "codex" => codex_ids.push(id),
            "grok" => grok_ids.push(id),
            _ => {}
        }
    }
    if !grok_ids.is_empty() {
        if let Some(exe) = super::grok::locate().await {
            for id in &grok_ids {
                super::grok::forget(&exe, &home, id).await;
            }
        }
    }
    if codex_ids.is_empty() {
        return;
    }
    let Some(exe) = super::codex::locate().await else { return };
    for id in codex_ids {
        for own in [true, false] {
            let mut command = Command::new(&exe);
            command.args(["delete", "--force", &id]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
            if own {
                home.apply(&mut command);
            }
            hide(&mut command);
            let _ = tokio::time::timeout(Duration::from_secs(crate::rules::LOCAL.engine_command_seconds as u64), command.status()).await;
        }
    }
}

pub fn render_history(turns: &[(String, String)]) -> Option<String> {
    if turns.is_empty() {
        return None;
    }
    let mut out = crate::t!("ai.chat.history.open");
    for (role, text) in turns {
        if role == crate::chat::SUMMARY_ROLE {
            out.push_str(&format!("\n{}\n", text.trim()));
            continue;
        }
        let who = if role == "user" { crate::t!("ai.chat.history.user") } else { crate::t!("ai.chat.history.assistant") };
        out.push_str(&format!("\n[{who}]\n{}\n", text.trim()));
    }
    out.push_str(&crate::t!("ai.chat.history.close"));
    Some(out)
}

#[cfg(test)]
mod home_tests {
    use super::Home;

    mod integration {
        use super::*;

        #[test]
        fn each_profile_signs_in_to_claude_and_codex_in_its_own_folder_and_codex_keeps_the_sign_in_in_a_file() {
            let root = std::env::temp_dir().join(format!("bs-engine-home-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let home = Home::at(root.join("engines"));
            assert_eq!((home.claude(), home.codex()), (root.join("engines/claude"), root.join("engines/codex")));
            std::fs::create_dir_all(home.codex()).unwrap();
            std::fs::write(home.codex().join("config.toml"), "model = \"gpt\"\n").unwrap();
            home.prepare();
            home.prepare();
            let config = std::fs::read_to_string(home.codex().join("config.toml")).unwrap();
            assert_eq!(config, "cli_auth_credentials_store = \"file\"\nmodel = \"gpt\"\n", "the key goes first, once, and the person's settings stay");
            assert!(home.claude().is_dir());
            let _ = std::fs::remove_dir_all(&root);
        }
    }
}

#[cfg(test)]
mod helper_tests {
    use super::*;

    #[test]
    fn executables_are_looked_for_on_the_path_and_in_the_usual_install_folders() {
        let found = path_candidates("claude");
        let name = exe_name("claude");
        assert!(found.iter().all(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("claude"))));
        if let Some(h) = home() {
            assert!(found.contains(&h.join(".local").join("bin").join(&name)) && found.contains(&h.join(".bun").join("bin").join(&name)));
        }
        if let Some(first) = std::env::var_os("PATH").and_then(|p| std::env::split_paths(&p).next()) {
            assert_eq!(found[0], first.join(&name), "the PATH comes first");
        }
        assert_eq!(find_url("Open https://claude.ai/oauth?code=1, then come back."), Some("https://claude.ai/oauth?code=1".to_string()));
        assert_eq!(find_url("http://plain.example is not offered"), None);
        assert!(safe_id("0b1c-22") && !safe_id("../x") && !safe_id("") && !safe_id(&"a".repeat(81)));
        assert_eq!(sanitized(Path::new("/tmp/a b.c")), "-tmp-a-b-c");
        assert_eq!(plain(Path::new(r"\\?\C:\Users\elif\chat")), PathBuf::from(r"C:\Users\elif\chat"));
        assert_eq!(plain(Path::new(r"\\?\UNC\sunucu\pay\chat")), PathBuf::from(r"\\sunucu\pay\chat"));
        assert_eq!(plain(Path::new("/var/x")), PathBuf::from("/var/x"));
    }

    #[test]
    fn earlier_turns_are_given_to_a_fresh_engine_with_summaries_unlabelled() {
        assert_eq!(render_history(&[]), None);
        let turns = vec![(crate::chat::SUMMARY_ROLE.to_string(), " Özet: tatil planı ".to_string()), ("user".to_string(), "Nereye gidelim?".to_string()), ("assistant".to_string(), "Kaş olabilir.".to_string())];
        let text = render_history(&turns).unwrap();
        assert!(text.starts_with(&crate::t!("ai.chat.history.open")) && text.ends_with(&crate::t!("ai.chat.history.close")));
        assert!(text.contains("\nÖzet: tatil planı\n"), "{text}");
        assert!(text.contains(&format!("[{}]\nNereye gidelim?", crate::t!("ai.chat.history.user"))) && text.contains(&format!("[{}]\nKaş olabilir.", crate::t!("ai.chat.history.assistant"))));
    }

    mod integration {
        use super::*;

        #[cfg(unix)]
        #[tokio::test]
        async fn an_installer_runs_from_its_address_and_a_failing_one_reports_its_last_lines() {
            let dir = crate::testing::TempDir::new("engine-installer");
            std::fs::write(dir.join("ok.sh"), "echo kuruluyor\nexit 0\n").unwrap();
            std::fs::write(dir.join("bad.sh"), "echo bir\necho iki\necho 'ağ yok' >&2\nexit 7\n").unwrap();
            let url = |name: &str| format!("file://{}", dir.join(name).display());
            run_installer("Claude Code", &url("ok.sh"), "unused", &dir.join("ok.log")).await.unwrap();
            assert!(std::fs::read_to_string(dir.join("ok.log")).unwrap().contains("kuruluyor"));
            let Err(AppError::Model(message)) = run_installer("Claude Code", &url("bad.sh"), "unused", &dir.join("bad.log")).await else { panic!("a failing installer is an error") };
            assert!(message.contains("ağ yok") && message.contains("iki"), "{message}");
            assert!(shell_lookup("rm;ls").await.is_none(), "only plain names are looked up through the shell");
        }

        #[tokio::test]
        async fn a_sign_in_hands_back_the_address_the_cli_prints_and_can_be_cancelled() {
            let dir = crate::testing::TempDir::new("engine-login");
            let cli = crate::testing::FakeCli::new(&dir.join("bin"), "claude", "1.0.0", "Visit https://claude.ai/oauth/authorize?code=abc. to sign in\n", "", 0, true);
            let login = Login::default();
            let home = Home::at(dir.join("engines"));
            let url = login.start("Claude Code", &cli.exe, &["auth", "login"], &home).await.unwrap();
            assert_eq!(url.as_deref(), Some("https://claude.ai/oauth/authorize?code=abc"));
            assert_eq!(cli.args(), ["auth", "login"]);
            login.cancel();
            login.cancel();
        }

        #[tokio::test]
        async fn forgetting_removes_only_the_named_claude_transcripts() {
            let dir = crate::testing::TempDir::new("engine-forget");
            let home = Home::at(dir.join("engines"));
            let workdir = dir.join("turns");
            let transcripts = claude_transcripts(&home, &workdir)[0].clone();
            std::fs::create_dir_all(transcripts.join("abc-1")).unwrap();
            for name in ["abc-1.jsonl", "keep-2.jsonl"] {
                std::fs::write(transcripts.join(name), "{}").unwrap();
            }
            std::fs::write(dir.join("outside.jsonl"), "{}").unwrap();
            forget(vec![("claude".into(), "abc-1".into()), ("claude".into(), "../../../outside".into()), ("other".into(), "keep-2".into())], vec![workdir], home).await;
            assert!(!transcripts.join("abc-1.jsonl").exists() && !transcripts.join("abc-1").exists());
            assert!(transcripts.join("keep-2.jsonl").exists() && dir.join("outside.jsonl").exists(), "nothing else is touched, and ids that leave the folder are ignored");
        }

        #[tokio::test]
        async fn forgetting_finds_the_transcripts_claude_names_after_the_real_path() {
            let dir = crate::testing::TempDir::new("engine-forget-real");
            let home = Home::at(dir.join("engines"));
            let real = dir.join("gercek").join("turns");
            std::fs::create_dir_all(&real).unwrap();
            let canonical = plain(&std::fs::canonicalize(&real).unwrap());
            let named = home.claude().join("projects").join(sanitized(&canonical));
            #[cfg(unix)]
            let workdir = {
                let link = dir.join("baglanti");
                std::os::unix::fs::symlink(dir.join("gercek"), &link).unwrap();
                let workdir = link.join("turns");
                assert_ne!(sanitized(&workdir), sanitized(&canonical), "the folder is reached through a link");
                workdir
            };
            #[cfg(not(unix))]
            let workdir = real.clone();
            assert!(claude_transcripts(&home, &workdir).contains(&named), "the real path's folder is among those cleaned");
            std::fs::create_dir_all(&named).unwrap();
            std::fs::write(named.join("abc-1.jsonl"), "{}").unwrap();
            forget(vec![("claude".into(), "abc-1".into())], vec![workdir], home).await;
            assert!(!named.join("abc-1.jsonl").exists(), "a transcript under the real path is removed too");
        }
    }
}
