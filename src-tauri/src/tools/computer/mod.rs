pub mod checkpoints;
pub mod files;
pub mod jobs;
pub mod made;
pub mod ports;
pub mod proxy;
pub mod room;
pub mod rules;
pub mod screen;
pub mod shell;

use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use rmcp::model::{CallToolResult, ContentBlock as Content, JsonObject, Tool, ToolAnnotations};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::AppHandle;
use tokio_util::sync::CancellationToken;

use super::approval::{Approvals, Asking, Outcome, Scope};
use crate::agent::Caller;
use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

pub const SETTING: &str = "computer";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    Ask,
    #[default]
    Workspace,
    Full,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub workspace: String,
    #[serde(default)]
    pub mode: Mode,
    #[serde(default)]
    pub network: bool,
    #[serde(skip)]
    pub room: Option<room::Room>,
}

impl Settings {
    pub fn workspace(&self) -> PathBuf {
        PathBuf::from(&self.workspace)
    }
}

impl Default for Settings {
    fn default() -> Self {
        Settings { workspace: default_workspace().to_string_lossy().into_owned(), mode: Mode::default(), network: false, room: None }
    }
}

#[cfg(test)]
fn default_workspace() -> PathBuf {
    std::env::temp_dir().join(format!("bs-default-workspace-{}-BlackShard", std::process::id()))
}

#[cfg(not(test))]
fn default_workspace() -> PathBuf {
    dirs::document_dir().or_else(dirs::home_dir).unwrap_or_else(std::env::temp_dir).join("BlackShard")
}

pub fn load(data: &UserData) -> AppResult<Settings> {
    let raw = crate::db::get_setting(&*data.conn()?, SETTING)?;
    Ok(parse(raw.as_deref()))
}

pub fn parse(raw: Option<&str>) -> Settings {
    crate::lenient::settings(raw, |s: &Settings| !s.workspace.trim().is_empty())
}

pub fn save(data: &UserData, settings: &Settings) -> AppResult<Settings> {
    let path = PathBuf::from(settings.workspace.trim());
    if !path.is_absolute() {
        return Err(AppError::Validation(crate::t!("core.computer.workspace_absolute")));
    }
    std::fs::create_dir_all(&path).map_err(|e| AppError::Validation(crate::t!("core.computer.workspace_unusable", detail = e)))?;
    let clean = Settings { workspace: path.to_string_lossy().into_owned(), ..settings.clone() };
    let text = serde_json::to_string(&clean).map_err(|e| AppError::Internal(e.to_string()))?;
    crate::db::set_setting(&*data.conn()?, SETTING, &text)?;
    Ok(clean)
}

pub const BWRAP_BASE: [&str; 11] = ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--bind", "/tmp", "/tmp", "--die-with-parent"];

#[cfg(unix)]
pub fn user_runtime_dirs() -> Vec<PathBuf> {
    use std::os::unix::fs::MetadataExt;
    let mut dirs: Vec<PathBuf> = std::env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from).filter(|d| d.is_absolute() && d.is_dir()).into_iter().collect();
    if let Ok(meta) = std::fs::metadata("/proc/self") {
        let own = PathBuf::from(format!("/run/user/{}", meta.uid()));
        if own.is_dir() && !dirs.contains(&own) {
            dirs.push(own);
        }
    }
    dirs
}

pub fn sandbox_available() -> bool {
    static WORKS: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *WORKS.get_or_init(|| {
        if cfg!(target_os = "macos") {
            Path::new("/usr/bin/sandbox-exec").exists()
        } else if cfg!(target_os = "linux") {
            which("bwrap").is_some_and(|bwrap| {
                std::process::Command::new(bwrap)
                    .args(BWRAP_BASE)
                    .args(["--unshare-net", "/bin/sh", "-c", "exit 0"])
                    .stdin(std::process::Stdio::null())
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .status()
                    .is_ok_and(|s| s.success())
            })
        } else {
            false
        }
    })
}

pub fn bundled_program(name: &str) -> Option<PathBuf> {
    let dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let path = dir.join(if cfg!(windows) { format!("{name}.exe") } else { name.to_string() });
    path.is_file().then_some(path)
}

pub fn bundled_path() -> Option<std::ffi::OsString> {
    let dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    if !dir.join(if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" }).is_file() {
        return None;
    }
    let mut dirs = vec![dir];
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    std::env::join_paths(dirs).ok()
}

fn which(program: &str) -> Option<PathBuf> {
    std::env::var_os("PATH").and_then(|paths| std::env::split_paths(&paths).map(|p| p.join(program)).find(|p| p.is_file()))
}

pub fn expand(raw: &str, base: &Path) -> PathBuf {
    let trimmed = raw.trim();
    let path = if trimmed == "~" {
        dirs::home_dir().unwrap_or_default()
    } else if let Some(rest) = trimmed.strip_prefix("~/") {
        dirs::home_dir().unwrap_or_default().join(rest)
    } else {
        PathBuf::from(trimmed)
    };
    let joined = if path.is_absolute() { path } else { base.join(path) };
    let mut out = PathBuf::new();
    for part in joined.components() {
        match part {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other),
        }
    }
    out
}

pub fn real_path(path: &Path) -> PathBuf {
    let mut probe = path.to_path_buf();
    let mut rest: Vec<std::ffi::OsString> = Vec::new();
    loop {
        if let Ok(found) = probe.canonicalize() {
            return rest.into_iter().rev().fold(plain(found), |acc, part| acc.join(part));
        }
        match (probe.file_name().map(|n| n.to_os_string()), probe.parent().map(Path::to_path_buf)) {
            (Some(name), Some(parent)) => {
                rest.push(name);
                probe = parent;
            }
            _ => return path.to_path_buf(),
        }
    }
}

pub fn plain(path: PathBuf) -> PathBuf {
    if !cfg!(windows) {
        return path;
    }
    let text = path.to_string_lossy().into_owned();
    if let Some(rest) = text.strip_prefix("\\\\?\\UNC\\") {
        return PathBuf::from(format!("\\\\{rest}"));
    }
    match text.strip_prefix("\\\\?\\") {
        Some(rest) if rest.as_bytes().get(1) == Some(&b':') => PathBuf::from(rest),
        _ => path,
    }
}

pub fn inside(workspace: &Path, path: &Path) -> bool {
    real_path(path).starts_with(real_path(workspace))
}

pub struct Ctx<'a, R: tauri::Runtime = tauri::Wry> {
    pub data: &'a Arc<UserData>,
    pub caller: &'a Caller,
    pub app: Option<&'a AppHandle<R>>,
    pub approvals: &'a Approvals,
    pub machine: &'a Machine,
}

impl<R: tauri::Runtime> Ctx<'_, R> {
    pub fn session(&self) -> Option<String> {
        self.caller.work_session()
    }

    pub fn origin(&self) -> made::Origin {
        match self.data.conn() {
            Ok(conn) => made::Origin::of(self.caller, &conn),
            Err(_) => made::Origin { session: self.session(), speaker: None, source: self.caller.source().as_str().to_string() },
        }
    }

    pub fn made(&self, paths: &[PathBuf], how: &str) {
        made::note(self.data, self.app, &self.origin(), paths, how);
    }

    pub fn edited(&self, path: &Path) {
        made::edited(self.data, self.app, path);
    }

    pub fn cancel(&self) -> CancellationToken {
        crate::tools::running::token_for(self.caller)
    }

    pub async fn permit(&self, scope: Scope, tool: &str, detail: &str, cwd: Option<&Path>) -> Result<(), String> {
        let Some(session) = self.session() else { return Err("This tool only works in a conversation in the app.".into()) };
        if self.data.conn().ok().and_then(|c| self.caller.viewer(&c).ok()).is_some_and(|v| v.as_specter()) {
            return Err("Nothing can be approved in a Specter conversation; work only inside this conversation's work folder.".into());
        }
        let kind = match scope {
            Scope::Shell => Some(rules::Kind::Shell),
            Scope::Read => Some(rules::Kind::Read),
            Scope::Write => Some(rules::Kind::Write),
            Scope::App => Some(rules::Kind::App),
            Scope::Screen | Scope::Pay | Scope::Open => None,
        };
        if let Some(kind) = kind {
            if rules::load(self.data).map(|r| rules::allows(&r, kind, detail)).unwrap_or(false) {
                return Ok(());
            }
        }
        let agent = self.caller.lane().and_then(crate::agent::subagents::title_of);
        let suggestion = kind.and_then(|k| rules::suggest(k, detail));
        let remote = matches!(self.caller, crate::agent::Caller::Api(_) | crate::agent::Caller::Mcp(_));
        let asking = Asking { session: &session, scope, tool, detail, cwd: cwd.map(|p| p.to_string_lossy().into_owned()), agent, suggestion, remote, job: crate::tools::running::scope_of(self.caller) };
        match self.approvals.ask(self.app, asking, Some(self.cancel())).await {
            Outcome::Allowed => Ok(()),
            Outcome::Denied => Err("The person did not allow this; the call ended without running.".into()),
            Outcome::Held => Err("The person did not allow an earlier call in this turn; this call ended without running, and they were not asked about it.".into()),
            Outcome::Cancelled => Err("The person stopped the conversation.".into()),
        }
    }
}

#[derive(Default)]
pub struct Machine {
    pub jobs: jobs::Jobs,
    pub shells: shell::Shells,
    pub screen: screen::Screen,
}

pub fn fail(message: impl Into<String>) -> CallToolResult {
    CallToolResult::error(vec![Content::text(message.into())])
}

pub fn ok(value: Value) -> CallToolResult {
    CallToolResult::success(vec![Content::text(serde_json::to_string(&value).unwrap_or_default())])
}

pub fn schema(value: Value) -> Arc<JsonObject> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

pub fn annotations(read_only: bool, destructive: bool) -> ToolAnnotations {
    let mut a = ToolAnnotations::new();
    a.read_only_hint = Some(read_only);
    a.destructive_hint = Some(destructive);
    a.open_world_hint = Some(false);
    a
}

pub fn system_tools() -> Vec<Tool> {
    let mut tools = vec![shell::tool()];
    tools.extend(jobs::tools());
    tools.extend(files::tools());
    tools
}

pub fn system_tools_for(data: &UserData) -> Vec<Tool> {
    let workspace = load(data).map(|s| s.workspace).unwrap_or_default();
    system_tools()
        .into_iter()
        .map(|mut tool| {
            let note = format!(" Your workspace folder is {workspace}; relative paths and the shell start there, not in any other working directory you may have been told about.");
            tool.description = Some(format!("{}{note}", tool.description.as_deref().unwrap_or_default()).into());
            tool
        })
        .collect()
}

pub fn screen_tools() -> Vec<Tool> {
    vec![screen::tool()]
}

pub fn confined(data: &UserData, caller: &Caller) -> bool {
    let Ok(conn) = data.conn() else { return false };
    let Some(selection) = caller.viewer(&conn).ok().and_then(|v| v.specters) else { return false };
    crate::tools::SpecterGate::of(&conn, &selection).is_ok_and(|g| g.workspace)
}

pub async fn settings_for(data: &UserData, caller: &Caller) -> Result<Settings, String> {
    let is_specter = data.conn().ok().and_then(|c| caller.viewer(&c).ok()).is_some_and(|v| v.as_specter());
    if !is_specter {
        return load(data).map_err(|e| e.to_string());
    }
    if !confined(data, caller) {
        return Err(crate::i18n::t("ai.workspace.unavailable"));
    }
    let session = caller.work_session().ok_or("This tool only works in a conversation in the app.")?;
    let room = room::open(data, &session).await?;
    Ok(Settings { workspace: room.work.to_string_lossy().into_owned(), mode: Mode::Workspace, network: true, room: Some(room) })
}

pub async fn call<R: tauri::Runtime>(ctx: &Ctx<'_, R>, name: &str, args: &Value) -> CallToolResult {
    if ctx.session().is_none() {
        return fail("This tool only works in a conversation in the app.");
    }
    let settings = match settings_for(ctx.data, ctx.caller).await {
        Ok(s) => s,
        Err(e) => return fail(e),
    };
    if settings.room.is_some() && name == screen::NAME {
        return fail("The screen is never available here.");
    }
    if let Err(e) = std::fs::create_dir_all(settings.workspace()) {
        return fail(format!("The workspace folder {} can't be used: {e}", settings.workspace));
    }
    match name {
        shell::NAME => shell::call(ctx, &settings, args).await,
        jobs::OUTPUT | jobs::STOP => jobs::call(ctx, name, args).await,
        screen::NAME => screen::call(ctx, &settings, args).await,
        _ => files::call(ctx, &settings, name, args).await,
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn windows_paths_lose_the_verbatim_prefix_that_shells_cant_read() {
        if cfg!(windows) {
            assert_eq!(super::plain(PathBuf::from(r"\\?\C:\Users\a b\x")), PathBuf::from(r"C:\Users\a b\x"));
            assert_eq!(super::plain(PathBuf::from(r"\\?\UNC\nas\share\x")), PathBuf::from(r"\\nas\share\x"));
            assert_eq!(super::plain(PathBuf::from(r"\\?\Volume{1}\x")), PathBuf::from(r"\\?\Volume{1}\x"));
        }
        assert_eq!(super::plain(PathBuf::from("/tmp/x")), PathBuf::from("/tmp/x"));
    }

    use super::*;

    mod integration {
        use super::*;

        #[test]
        fn paths_resolve_against_the_workspace_and_cannot_climb_out_of_it_unnoticed() {
            let dir = crate::testing::TempDir::new("ws");
            let ws = dir.path().to_path_buf();
            assert_eq!(expand("notlar/a.txt", &ws), ws.join("notlar/a.txt"));
            assert!(inside(&ws, &expand("notlar/yeni/a.txt", &ws)));
            assert!(!inside(&ws, &expand("../başka.txt", &ws)));
            assert!(!inside(&ws, &expand("~/x", &ws)));
            assert!(expand("~/x", &ws).starts_with(dirs::home_dir().unwrap()));
        }
    }
}
