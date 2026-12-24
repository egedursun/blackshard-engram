use std::path::Path;

use tauri::{AppHandle, Runtime};

pub const ARG: &str = "--autostart";
pub const MARKER: &str = ".autostart-registered";
pub const NAME: &str = "Engram World";
pub const AGENT: &str = "com.blackshard.world.autostart.plist";
#[cfg(windows)]
const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

pub fn started_at_login(args: impl IntoIterator<Item = String>) -> bool {
    args.into_iter().any(|a| a == ARG)
}

pub fn starts_hidden(at_login: bool, tray: bool) -> bool {
    at_login && tray
}

pub fn desktop_entry(path: &str) -> String {
    let plain = !path.is_empty() && !path.chars().any(|c| " \t\n\"'\\><~|&;$*?#()`%".contains(c));
    let exec = if plain {
        path.to_string()
    } else {
        let mut quoted = String::from("\"");
        for c in path.chars() {
            match c {
                '\\' => quoted.push_str("\\\\\\\\"),
                '"' | '`' | '$' => {
                    quoted.push_str("\\\\");
                    quoted.push(c);
                }
                '%' => quoted.push_str("%%"),
                _ => quoted.push(c),
            }
        }
        quoted.push('"');
        quoted
    };
    format!(
        "[Desktop Entry]\nType=Application\nVersion=1.0\nName={NAME}\nExec={exec} {ARG}\nTryExec={}\nStartupNotify=false\nTerminal=false\n",
        path.replace('\\', "\\\\")
    )
}

pub fn run_value(exe: &str) -> String {
    format!("\"{exe}\" {ARG}")
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case", tag = "state", content = "reason")]
pub enum State {
    On,
    NeedsApproval,
    OffInSystem,
    Failed(String),
    SignedOnly,
    NotInDev,
    Unsupported,
}

pub const FAILED: &str = ".autostart-failed";

pub fn sm_reason(domain: &str, code: i64) -> String {
    let name = match code {
        1 => "not_permitted",
        2 => "internal_failure",
        3 => "invalid_signature",
        4 => "authorization_failure",
        5 => "tool_not_valid",
        6 => "job_not_found",
        7 => "service_unavailable",
        8 => "plist_not_found",
        9 => "job_must_be_enabled",
        10 => "invalid_plist",
        11 => "denied_by_user",
        12 => "already_registered",
        _ => "error",
    };
    let domain: String = domain
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '_')
        .take(64)
        .collect();
    format!("{name} ({domain} {code})")
}

pub fn macos_outcome(registered: Result<(), (String, i64)>, status: i64) -> State {
    match (registered, status) {
        (_, 1) => State::On,
        (_, 2) => State::NeedsApproval,
        (Ok(()), _) => State::On,
        (Err((_, 12)), _) => State::On,
        (Err((domain, code)), _) => State::Failed(sm_reason(&domain, code)),
    }
}

pub fn macos_state(status: i64, registered_once: bool) -> State {
    match status {
        1 => State::On,
        2 => State::NeedsApproval,
        _ if registered_once => State::OffInSystem,
        _ => State::Failed("not_registered".into()),
    }
}

#[cfg(target_os = "macos")]
fn service() -> objc2::rc::Retained<objc2_service_management::SMAppService> {
    use objc2_foundation::NSString;
    unsafe { objc2_service_management::SMAppService::agentServiceWithPlistName(&NSString::from_str(AGENT)) }
}

#[cfg(target_os = "macos")]
fn enable<R: Runtime>(_app: &AppHandle<R>) -> State {
    let service = service();
    let registered = unsafe { service.registerAndReturnError() }.map_err(|e| (e.domain().to_string(), e.code() as i64));
    macos_outcome(registered, unsafe { service.status() }.0 as i64)
}

#[cfg(target_os = "macos")]
fn current(registered_once: bool) -> Option<State> {
    Some(macos_state(unsafe { service().status() }.0 as i64, registered_once))
}

#[cfg(windows)]
fn enable<R: Runtime>(_app: &AppHandle<R>) -> State {
    let Some(exe) = std::env::current_exe().ok().map(|p| p.display().to_string()) else {
        return State::Failed("no_program_path".into());
    };
    match windows_registry::CURRENT_USER.create(RUN).and_then(|key| key.set_string(NAME, run_value(&exe))) {
        Ok(()) => State::On,
        Err(e) => State::Failed(format!("registry ({})", e.code().0)),
    }
}

#[cfg(windows)]
fn current(registered_once: bool) -> Option<State> {
    let present = windows_registry::CURRENT_USER.open(RUN).and_then(|k| k.get_string(NAME)).is_ok();
    Some(if present {
        State::On
    } else if registered_once {
        State::OffInSystem
    } else {
        State::Failed("not_registered".into())
    })
}

#[cfg(target_os = "linux")]
fn entry<R: Runtime>(app: &AppHandle<R>) -> Option<std::path::PathBuf> {
    use tauri::Manager;
    app.path().config_dir().ok().map(|c| c.join("autostart").join(format!("{NAME}.desktop")))
}

#[cfg(target_os = "linux")]
fn enable<R: Runtime>(app: &AppHandle<R>) -> State {
    let target = std::env::var_os("APPIMAGE")
        .filter(|p| !p.is_empty())
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::current_exe().ok());
    let (Some(path), Some(file)) = (target, entry(app)) else {
        return State::Failed("no_config_folder".into());
    };
    let written = file
        .parent()
        .map(std::fs::create_dir_all)
        .unwrap_or(Ok(()))
        .and_then(|_| std::fs::write(&file, desktop_entry(&path.display().to_string())));
    match written {
        Ok(()) => State::On,
        Err(e) => State::Failed(format!("write ({:?})", e.kind())),
    }
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
fn enable<R: Runtime>(_app: &AppHandle<R>) -> State {
    State::Unsupported
}

pub fn shown(reason: String) -> State {
    if reason.starts_with("invalid_signature") {
        State::SignedOnly
    } else {
        State::Failed(reason)
    }
}

pub fn decide(dev: bool, registered: bool, failed: Option<String>) -> Option<State> {
    if dev {
        return Some(State::NotInDev);
    }
    if registered {
        return None;
    }
    failed.map(shown)
}

pub fn attempt_needed(dev: bool, registered: bool, failed: bool) -> bool {
    !dev && !registered && !failed
}

fn dev() -> bool {
    cfg!(debug_assertions) || tauri::is_dev()
}

fn remember(data: &Path, state: &State) {
    match state {
        State::On | State::NeedsApproval => {
            let _ = std::fs::remove_file(data.join(FAILED));
            let _ = std::fs::write(data.join(MARKER), b"");
        }
        State::Failed(reason) => {
            let _ = std::fs::write(data.join(FAILED), reason.as_bytes());
        }
        _ => {}
    }
}

fn log<R: Runtime>(app: &AppHandle<R>, state: &State) {
    let signed = engram_world_server::vault::uses_keychain();
    let line = match state {
        State::On => crate::logs::line_with("autostart_registered", &[("signed", signed.into())]),
        State::NeedsApproval => crate::logs::line_with("autostart_needs_approval", &[("signed", signed.into())]),
        State::Failed(reason) => crate::logs::line_with("autostart_failed", &[("reason", reason.as_str().into()), ("signed", signed.into())]),
        _ => return,
    };
    crate::shell::log_line(app, line);
}

pub fn register_once<R: Runtime>(app: &AppHandle<R>, data: &Path) {
    let failed = data.join(FAILED).exists();
    if !attempt_needed(dev(), data.join(MARKER).exists(), failed) {
        return;
    }
    let state = enable(app);
    remember(data, &state);
    log(app, &state);
}

pub fn state<R: Runtime>(app: &AppHandle<R>, data: &Path, retry: bool) -> State {
    if retry && !dev() {
        let _ = std::fs::remove_file(data.join(FAILED));
        register_once(app, data);
    }
    let registered = data.join(MARKER).exists();
    let failed = std::fs::read_to_string(data.join(FAILED)).ok();
    if let Some(known) = decide(dev(), registered, failed) {
        return known;
    }
    #[cfg(any(target_os = "macos", windows))]
    return current(registered).unwrap_or(State::On);
    #[cfg(target_os = "linux")]
    return match entry(app) {
        Some(file) if file.exists() => State::On,
        _ => State::OffInSystem,
    };
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    State::Unsupported
}
