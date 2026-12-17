use tauri::{AppHandle, Manager, Runtime};

pub const MARKER: &str = ".autostart-registered";
#[cfg(not(target_os = "macos"))]
pub const NAME: &str = "BlackShard";
#[cfg(target_os = "macos")]
pub const AGENT: &str = "com.blackshard.desktop.autostart.plist";

#[cfg(target_os = "macos")]
fn enable<R: Runtime>(_app: &AppHandle<R>) -> bool {
    use objc2_foundation::NSString;
    use objc2_service_management::SMAppService;
    let service = unsafe { SMAppService::agentServiceWithPlistName(&NSString::from_str(AGENT)) };
    unsafe { service.registerAndReturnError() }.is_ok()
}

#[cfg(windows)]
fn enable<R: Runtime>(_app: &AppHandle<R>) -> bool {
    use auto_launch::{AutoLaunchBuilder, WindowsEnableMode};
    let Some(path) = std::env::current_exe().ok().map(|p| p.display().to_string()) else { return false };
    AutoLaunchBuilder::new().set_app_name(NAME).set_app_path(&path).set_args(&[super::AUTOSTART_ARG]).set_windows_enable_mode(WindowsEnableMode::CurrentUser).build().is_ok_and(|launch| launch.enable().is_ok())
}

#[cfg(target_os = "linux")]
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
    format!("[Desktop Entry]\nType=Application\nVersion=1.0\nName={NAME}\nExec={exec} {}\nTryExec={}\nStartupNotify=false\nTerminal=false\n", super::AUTOSTART_ARG, path.replace('\\', "\\\\"))
}

#[cfg(target_os = "linux")]
fn enable<R: Runtime>(_app: &AppHandle<R>) -> bool {
    let target = std::env::var_os("APPIMAGE").filter(|p| !p.is_empty()).map(std::path::PathBuf::from).or_else(|| std::env::current_exe().ok());
    let (Some(path), Some(config)) = (target, dirs::config_dir()) else { return false };
    let dir = config.join("autostart");
    std::fs::create_dir_all(&dir).is_ok() && std::fs::write(dir.join(format!("{NAME}.desktop")), desktop_entry(&path.display().to_string())).is_ok()
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
fn enable<R: Runtime>(_app: &AppHandle<R>) -> bool {
    false
}

pub fn register_once<R: Runtime>(app: &AppHandle<R>) {
    if cfg!(debug_assertions) {
        return;
    }
    let Ok(dir) = app.path().app_data_dir() else { return };
    let marker = dir.join(MARKER);
    if marker.exists() {
        return;
    }
    if enable(app) {
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(marker, b"");
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    #[test]
    fn the_login_entry_starts_hidden_and_is_skipped_once_the_program_is_gone() {
        let plain = super::desktop_entry("/usr/bin/blackshard");
        assert!(plain.contains("\nExec=/usr/bin/blackshard --autostart\n") && plain.contains("\nTryExec=/usr/bin/blackshard\n"), "{plain}");
        let spaced = super::desktop_entry("/home/deniz/My Apps/BlackShard.AppImage");
        assert!(spaced.contains("\nExec=\"/home/deniz/My Apps/BlackShard.AppImage\" --autostart\n") && spaced.contains("\nTryExec=/home/deniz/My Apps/BlackShard.AppImage\n"), "{spaced}");
    }
}
