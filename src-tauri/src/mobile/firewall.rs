use serde::Serialize;

use crate::error::{AppError, AppResult};

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
#[allow(dead_code)]
pub enum State {
    Open,
    Blocked,
    Ask,
    Unknown,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
#[allow(dead_code)]
pub enum Guard {
    Macos,
    Windows,
    Ufw,
    Firewalld,
    None,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Firewall {
    pub state: State,
    pub guard: Guard,
    pub can_allow: bool,
    pub can_open_settings: bool,
    pub managed: bool,
    pub locked: bool,
    pub app_path: Option<String>,
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn mac_state(global: &str, block_all: &str, listing: &str, allow_signed: &str, paths: &[String], developer_id: bool) -> State {
    if global.contains("State = 0") || global.contains("disabled") {
        return State::Open;
    }
    if global.contains("State = 2") || block_all.contains("set to enabled") {
        return State::Blocked;
    }
    let lines: Vec<&str> = listing.lines().collect();
    for (i, line) in lines.iter().enumerate() {
        let listed = paths.iter().any(|p| line.trim_end().ends_with(p.as_str()));
        if !listed {
            continue;
        }
        let verdict = lines.get(i + 1).copied().unwrap_or_default();
        if verdict.contains("Block incoming") {
            return State::Blocked;
        }
        if verdict.contains("Allow incoming") {
            return State::Open;
        }
    }
    if developer_id && allow_signed.contains("downloaded signed software ENABLED") {
        return State::Open;
    }
    State::Ask
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn windows_state(enabled_profiles: &str, actions: &str) -> State {
    if enabled_profiles.trim().parse::<u32>().is_ok_and(|n| n == 0) {
        return State::Open;
    }
    let actions: Vec<&str> = actions.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    if actions.iter().any(|a| a.eq_ignore_ascii_case("block")) {
        return State::Blocked;
    }
    if actions.iter().any(|a| a.eq_ignore_ascii_case("allow")) {
        return State::Open;
    }
    State::Ask
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn ufw_enabled(conf: &str) -> bool {
    conf.lines().map(str::trim).any(|l| l.eq_ignore_ascii_case("ENABLED=yes"))
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn ufw_allows(rules: &str, port: u16) -> bool {
    let wanted = format!("allow udp {port} ");
    let any = format!("allow any {port} ");
    rules.lines().filter(|l| l.starts_with("### tuple ###")).any(|l| l.contains(&wanted) || l.contains(&any))
}

#[cfg(target_os = "macos")]
mod platform {
    use super::*;
    use std::path::PathBuf;
    use std::process::Command;

    const TOOL: &str = "/usr/libexec/ApplicationFirewall/socketfilterfw";
    const MANAGED: &str = "/Library/Managed Preferences/com.apple.security.firewall.plist";

    fn run(args: &[&str]) -> String {
        Command::new(TOOL).args(args).output().map(|o| format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr))).unwrap_or_default()
    }

    fn target() -> Option<PathBuf> {
        let exe = std::env::current_exe().ok()?;
        let bundle = exe.ancestors().find(|p| p.extension().is_some_and(|e| e == "app")).map(PathBuf::from);
        Some(bundle.unwrap_or(exe))
    }

    fn paths() -> Vec<String> {
        let mut out = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            out.push(exe.display().to_string());
        }
        if let Some(t) = target() {
            out.push(t.display().to_string());
        }
        out
    }

    fn developer_id(path: &std::path::Path) -> bool {
        let verified = Command::new("/usr/bin/codesign").args(["--verify", "--strict"]).arg(path).status().is_ok_and(|s| s.success());
        let info = Command::new("/usr/bin/codesign").args(["-dv", "--verbose=2"]).arg(path).output().map(|o| String::from_utf8_lossy(&o.stderr).to_string()).unwrap_or_default();
        verified && info.contains("Authority=Developer ID Application")
    }

    pub fn check(_port: u16) -> Firewall {
        let developer = target().is_some_and(|t| developer_id(&t));
        let state = mac_state(&run(&["--getglobalstate"]), &run(&["--getblockall"]), &run(&["--listapps"]), &run(&["--getallowsigned"]), &paths(), developer);
        let managed = std::path::Path::new(MANAGED).exists();
        let locked = managed && Command::new("/usr/bin/defaults").args(["read", MANAGED.trim_end_matches(".plist"), "BlockAllIncoming"]).output().is_ok_and(|o| String::from_utf8_lossy(&o.stdout).trim() == "1");
        let state = if locked { State::Blocked } else { state };
        Firewall { state, guard: Guard::Macos, can_allow: !managed, can_open_settings: !locked, managed, locked, app_path: target().map(|t| t.display().to_string()) }
    }

    fn applescript_text(text: &str) -> String {
        format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""))
    }

    pub fn allow(_port: u16, prompt: &str) -> AppResult<()> {
        let path = target().ok_or_else(|| AppError::Internal("no executable path".into()))?.display().to_string();
        let script = format!(
            "set p to {}\ndo shell script \"{TOOL} --add \" & quoted form of p & \" && {TOOL} --unblockapp \" & quoted form of p with administrator privileges with prompt {}",
            applescript_text(&path),
            applescript_text(prompt)
        );
        let output = Command::new("/usr/bin/osascript").arg("-e").arg(script).output()?;
        if String::from_utf8_lossy(&output.stdout).contains("cannot be modified") || String::from_utf8_lossy(&output.stderr).contains("cannot be modified") {
            return Err(AppError::Validation(crate::t!("core.mobile.firewall.managed")));
        }
        if output.status.success() {
            return Ok(());
        }
        let error = String::from_utf8_lossy(&output.stderr);
        if error.contains("-128") {
            return Err(AppError::Cancelled(crate::t!("core.mobile.firewall.cancelled")));
        }
        Err(AppError::Internal(error.trim().to_string()))
    }

    pub fn open_settings() -> AppResult<()> {
        Command::new("/usr/bin/open").arg("x-apple.systempreferences:com.apple.Network-Settings.extension?Firewall").status()?;
        Ok(())
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use super::*;
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const NO_WINDOW: u32 = 0x0800_0000;

    fn powershell(script: &str) -> std::io::Result<std::process::Output> {
        Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", script]).creation_flags(NO_WINDOW).output()
    }

    fn exe() -> String {
        std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default()
    }

    fn quoted(text: &str) -> String {
        format!("'{}'", text.replace('\'', "''"))
    }

    pub fn check(_port: u16) -> Firewall {
        let profiles = powershell("(Get-NetFirewallProfile -PolicyStore ActiveStore | Where-Object { $_.Enabled -eq 'True' } | Measure-Object).Count").map(|o| String::from_utf8_lossy(&o.stdout).to_string()).unwrap_or_default();
        let actions = powershell(&format!(
            "Get-NetFirewallApplicationFilter -PolicyStore ActiveStore -Program {} -ErrorAction SilentlyContinue | Get-NetFirewallRule -PolicyStore ActiveStore -ErrorAction SilentlyContinue | Where-Object {{ $_.Direction -eq 'Inbound' -and $_.Enabled -eq 'True' }} | ForEach-Object {{ $_.Action.ToString() }}",
            quoted(&exe())
        ))
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
        let ignored = powershell("(Get-NetFirewallProfile -PolicyStore ActiveStore | Where-Object { $_.Enabled -eq 'True' -and $_.AllowLocalFirewallRules -eq 'False' } | Measure-Object).Count").map(|o| String::from_utf8_lossy(&o.stdout).trim().parse::<u32>().unwrap_or(0) > 0).unwrap_or(false);
        let state = if profiles.trim().is_empty() { State::Unknown } else { windows_state(&profiles, &actions) };
        let locked = ignored && state != State::Open;
        Firewall { state, guard: Guard::Windows, can_allow: !ignored, can_open_settings: !ignored, managed: ignored, locked, app_path: Some(exe()) }
    }

    pub fn allow(_port: u16, _prompt: &str) -> AppResult<()> {
        let program = exe().replace('"', "");
        let inner = format!("/c netsh advfirewall firewall delete rule name=all dir=in program=\"{program}\" & netsh advfirewall firewall add rule name=\"BlackShard\" dir=in action=allow program=\"{program}\" enable=yes profile=any");
        let script = format!("Start-Process -FilePath cmd -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList {}", quoted(&inner));
        let output = powershell(&script)?;
        if output.status.success() {
            return Ok(());
        }
        let error = String::from_utf8_lossy(&output.stderr).to_string();
        if error.contains("canceled") || error.contains("cancelled") || error.contains("1223") {
            return Err(AppError::Cancelled(crate::t!("core.mobile.firewall.cancelled")));
        }
        Err(AppError::Internal(error.trim().to_string()))
    }

    pub fn open_settings() -> AppResult<()> {
        Command::new("control").arg("firewall.cpl").creation_flags(NO_WINDOW).status()?;
        Ok(())
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::*;
    use std::process::Command;

    fn firewalld_running() -> bool {
        Command::new("firewall-cmd").arg("--state").output().is_ok_and(|o| String::from_utf8_lossy(&o.stdout).trim() == "running")
    }

    pub fn check(port: u16) -> Firewall {
        let has_pkexec = Command::new("pkexec").arg("--version").output().is_ok();
        if ufw_enabled(&std::fs::read_to_string("/etc/ufw/ufw.conf").unwrap_or_default()) {
            let state = match std::fs::read_to_string("/etc/ufw/user.rules") {
                Ok(rules) if ufw_allows(&rules, port) => State::Open,
                Ok(_) => State::Blocked,
                Err(_) => State::Ask,
            };
            return Firewall { state, guard: Guard::Ufw, can_allow: has_pkexec, can_open_settings: false, managed: false, locked: false, app_path: None };
        }
        if firewalld_running() {
            let open = Command::new("firewall-cmd").arg(format!("--query-port={port}/udp")).output().is_ok_and(|o| String::from_utf8_lossy(&o.stdout).trim() == "yes");
            return Firewall { state: if open { State::Open } else { State::Blocked }, guard: Guard::Firewalld, can_allow: has_pkexec, can_open_settings: false, managed: false, locked: false, app_path: None };
        }
        Firewall { state: State::Open, guard: Guard::None, can_allow: false, can_open_settings: false, managed: false, locked: false, app_path: None }
    }

    pub fn allow(port: u16, _prompt: &str) -> AppResult<()> {
        let status = if ufw_enabled(&std::fs::read_to_string("/etc/ufw/ufw.conf").unwrap_or_default()) {
            Command::new("pkexec").args(["ufw", "allow", &format!("{port}/udp"), "comment", "BlackShard"]).status()?
        } else {
            Command::new("pkexec").args(["sh", "-c", &format!("firewall-cmd --permanent --add-port={port}/udp && firewall-cmd --reload")]).status()?
        };
        match status.code() {
            Some(0) => Ok(()),
            Some(126) => Err(AppError::Cancelled(crate::t!("core.mobile.firewall.cancelled"))),
            _ => Err(AppError::Internal(format!("firewall rule was not added ({status})"))),
        }
    }

    pub fn open_settings() -> AppResult<()> {
        Err(AppError::Validation(crate::t!("core.mobile.firewall.no_settings")))
    }
}

pub fn check(port: u16) -> Firewall {
    platform::check(port)
}

pub fn allow(port: u16) -> AppResult<Firewall> {
    platform::allow(port, &crate::t!("core.mobile.firewall.prompt"))?;
    Ok(check(port))
}

pub fn open_settings() -> AppResult<()> {
    platform::open_settings()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_firewall_reading_follows_what_each_system_reports() {
        let path = vec!["/Applications/BlackShard.app".to_string()];
        let on = "Firewall is enabled. (State = 1)";
        let open_block = "Firewall has block all state set to disabled.";
        let signed = "Automatically allow downloaded signed software ENABLED.";
        assert_eq!(mac_state("Firewall is disabled. (State = 0)", open_block, "", "", &path, false), State::Open);
        assert_eq!(mac_state(on, "Firewall has block all state set to enabled.", "", signed, &path, true), State::Blocked);
        assert_eq!(mac_state(on, open_block, "1 : /Applications/BlackShard.app \n             (Block incoming connections)\n", signed, &path, true), State::Blocked, "a listed block wins over signing");
        assert_eq!(mac_state(on, open_block, "1 : /Applications/BlackShard.app \n             (Allow incoming connections)\n", "", &path, false), State::Open);
        assert_eq!(mac_state(on, open_block, "", signed, &path, true), State::Open, "a Developer ID app is let in by default");
        assert_eq!(mac_state(on, open_block, "", signed, &path, false), State::Ask, "an unsigned build is asked about");
        assert_eq!(windows_state("0", ""), State::Open);
        assert_eq!(windows_state("3", "Allow\nBlock\n"), State::Blocked, "a block rule wins on Windows");
        assert_eq!(windows_state("3", "Allow\n"), State::Open);
        assert_eq!(windows_state("3", ""), State::Ask);
        assert!(ufw_enabled("# comment\nENABLED=yes\n") && !ufw_enabled("ENABLED=no"));
        assert!(ufw_allows("### tuple ### allow udp 58007 0.0.0.0/0 any 0.0.0.0/0 in comment=426c61636b5368617264\n", 58007));
        assert!(!ufw_allows("### tuple ### allow udp 5800 0.0.0.0/0 any 0.0.0.0/0 in\n", 58007));
    }
}
