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

#[cfg(target_os = "macos")]
fn enable<R: Runtime>(_app: &AppHandle<R>) -> bool {
    use objc2_foundation::NSString;
    use objc2_service_management::SMAppService;
    let service = unsafe { SMAppService::agentServiceWithPlistName(&NSString::from_str(AGENT)) };
    unsafe { service.registerAndReturnError() }.is_ok()
}

#[cfg(windows)]
fn enable<R: Runtime>(_app: &AppHandle<R>) -> bool {
    let Some(exe) = std::env::current_exe().ok().map(|p| p.display().to_string()) else {
        return false;
    };
    windows_registry::CURRENT_USER
        .create(RUN)
        .and_then(|key| key.set_string(NAME, run_value(&exe)))
        .is_ok()
}

#[cfg(target_os = "linux")]
fn enable<R: Runtime>(app: &AppHandle<R>) -> bool {
    use tauri::Manager;
    let target = std::env::var_os("APPIMAGE")
        .filter(|p| !p.is_empty())
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::current_exe().ok());
    let (Some(path), Ok(config)) = (target, app.path().config_dir()) else {
        return false;
    };
    let dir = config.join("autostart");
    std::fs::create_dir_all(&dir).is_ok() && std::fs::write(dir.join(format!("{NAME}.desktop")), desktop_entry(&path.display().to_string())).is_ok()
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
fn enable<R: Runtime>(_app: &AppHandle<R>) -> bool {
    false
}

pub fn register_once<R: Runtime>(app: &AppHandle<R>, data: &Path) {
    if cfg!(debug_assertions) || tauri::is_dev() {
        return;
    }
    let marker = data.join(MARKER);
    if marker.exists() {
        return;
    }
    if enable(app) {
        let _ = std::fs::write(marker, b"");
        crate::shell::note(app, "autostart_registered");
    } else {
        crate::shell::note(app, "autostart_failed");
    }
}
