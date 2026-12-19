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

pub const IDLE_LIMIT: Duration = Duration::from_secs(600);
const LOGIN_LIMIT: Duration = Duration::from_secs(900);
const STDERR_TAIL: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    #[default]
    Claude,
    Codex,
    Api,
}

impl Provider {
    pub fn as_str(self) -> &'static str {
        match self {
            Provider::Claude => "claude",
            Provider::Codex => "codex",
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
}

#[derive(Debug, Clone, Default)]
pub struct TurnOutcome {
    pub session: Option<String>,
    pub ok: bool,
    pub stopped: bool,
    pub error: Option<String>,
    pub issue: Option<Issue>,
    pub usage: Option<Value>,
}

impl TurnOutcome {
    pub fn needs_login(&self) -> bool {
        self.issue == Some(Issue::Connection)
    }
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

pub async fn shell_lookup(base: &str) -> Option<PathBuf> {
    if cfg!(windows) || !base.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return None;
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut command = Command::new(shell);
    command.args(["-lc", &format!("command -v {base}")]).stdin(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
    let output = tokio::time::timeout(Duration::from_secs(6), command.output()).await.ok()?.ok()?;
    let path = PathBuf::from(String::from_utf8_lossy(&output.stdout).trim());
    path.is_file().then_some(path)
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Home {
    claude: PathBuf,
    codex: PathBuf,
    managed: bool,
}

impl Home {
    pub fn of(data: &crate::user_data::UserData) -> Self {
        Self::at(data.engines_dir())
    }

    pub fn at(dir: PathBuf) -> Self {
        Self { claude: dir.join("claude"), codex: dir.join("codex"), managed: true }
    }

    #[cfg(test)]
    pub fn system() -> Self {
        let home = self::home().unwrap_or_default();
        Self { claude: home.join(".claude"), codex: home.join(".codex"), managed: false }
    }

    pub fn claude(&self) -> PathBuf {
        self.claude.clone()
    }

    pub fn codex(&self) -> PathBuf {
        self.codex.clone()
    }

    fn prepare(&self) {
        if !self.managed {
            return;
        }
        let _ = std::fs::create_dir_all(self.claude());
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
        command.env("CLAUDE_CONFIG_DIR", self.claude()).env("CODEX_HOME", self.codex());
    }
}

pub async fn capture(label: &str, exe: &Path, args: &[&str], home: Option<&Home>, timeout: Duration) -> AppResult<(bool, String, String)> {
    let mut command = Command::new(exe);
    command.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    if let Some(home) = home {
        home.apply(&mut command);
    }
    hide(&mut command);
    let output = tokio::time::timeout(timeout, command.output())
        .await
        .map_err(|_| AppError::Model(crate::t!("core.chat.no_response", name = label)))?
        .map_err(|e| AppError::Model(crate::t!("core.chat.run_failed", name = label, detail = e)))?;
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
    let status = tokio::time::timeout(Duration::from_secs(900), command.status())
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
    if tokio::time::timeout(Duration::from_secs(5), child.wait()).await.is_err() {
        let _ = child.start_kill();
        let _ = tokio::time::timeout(Duration::from_secs(2), child.wait()).await;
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
                    let _ = child.kill().await;
                }
                _ = tokio::time::sleep(LOGIN_LIMIT) => {
                    let _ = child.kill().await;
                }
            }
        });
        for _ in 0..40 {
            tokio::time::sleep(Duration::from_millis(200)).await;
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

pub fn claude_transcripts(home: &Home, workdir: &Path) -> PathBuf {
    home.claude().join("projects").join(sanitized(workdir))
}

pub fn legacy_claude_transcripts(workdir: &Path) -> Option<PathBuf> {
    Some(self::home()?.join(".claude").join("projects").join(sanitized(workdir)))
}

fn safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

pub async fn forget(sessions: Vec<(String, String)>, workdirs: Vec<PathBuf>, home: Home) {
    let mut codex_ids = Vec::new();
    for (provider, id) in sessions {
        if !safe_id(&id) {
            continue;
        }
        match provider.as_str() {
            "claude" => {
                for dir in workdirs.iter().map(|w| claude_transcripts(&home, w)).chain(workdirs.iter().filter_map(|w| legacy_claude_transcripts(w))) {
                    let _ = std::fs::remove_file(dir.join(format!("{id}.jsonl")));
                    let _ = std::fs::remove_dir_all(dir.join(&id));
                }
            }
            "codex" => codex_ids.push(id),
            _ => {}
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
            let _ = tokio::time::timeout(Duration::from_secs(20), command.status()).await;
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
