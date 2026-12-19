use std::io::Read;
use std::process::{Command, Output, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::error::{AppError, AppResult};

const LIMIT: Duration = Duration::from_secs(15);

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
    pub block_all: bool,
    pub unverified: bool,
    pub app_path: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Reading {
    state: State,
    block_all: bool,
    unverified: bool,
}

impl Reading {
    fn of(state: State) -> Self {
        Reading { state, block_all: false, unverified: false }
    }
}

fn run_within(mut command: Command, limit: Duration) -> Option<Output> {
    let mut child = command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().ok()?;
    let mut stdout = child.stdout.take()?;
    let mut stderr = child.stderr.take()?;
    let out = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = stdout.read_to_end(&mut bytes);
        bytes
    });
    let err = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = stderr.read_to_end(&mut bytes);
        bytes
    });
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() < limit => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    };
    Some(Output { status, stdout: out.join().unwrap_or_default(), stderr: err.join().unwrap_or_default() })
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn mac_listed(listing: &str, paths: &[String]) -> Option<bool> {
    let lines: Vec<&str> = listing.lines().collect();
    for (i, line) in lines.iter().enumerate() {
        let Some((_, entry)) = line.split_once(" : ") else { continue };
        if !paths.iter().any(|p| entry.trim() == p.as_str()) {
            continue;
        }
        let verdict = lines.get(i + 1).copied().unwrap_or_default();
        if verdict.contains("Block incoming") {
            return Some(false);
        }
        if verdict.contains("Allow incoming") {
            return Some(true);
        }
    }
    None
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn mac_state(global: &str, block_all: &str, listing: &str, allow_signed: &str, paths: &[String], developer_id: bool, managed: bool) -> Reading {
    if !global.contains("State = ") {
        return Reading::of(State::Unknown);
    }
    if global.contains("State = 0") {
        return Reading::of(State::Open);
    }
    if global.contains("State = 2") || block_all.contains("set to enabled") {
        return Reading { state: State::Blocked, block_all: true, unverified: false };
    }
    match mac_listed(listing, paths) {
        Some(false) => return Reading::of(State::Blocked),
        Some(true) if managed && !developer_id => return Reading { state: State::Ask, block_all: false, unverified: true },
        Some(true) => return Reading::of(State::Open),
        None => {}
    }
    if developer_id && allow_signed.contains("downloaded signed software ENABLED") {
        return Reading::of(State::Open);
    }
    Reading::of(State::Ask)
}

#[derive(Debug, Default, PartialEq, Eq)]
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
struct WindowsReading {
    reading: Option<Reading>,
    ignored: bool,
    enforced: bool,
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
struct Profile<'a> {
    name: &'a str,
    enabled: bool,
    closed: bool,
    ignores_local: bool,
    default_allows: bool,
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn windows_state(report: &str) -> WindowsReading {
    let is = |value: &str, wanted: &str| value.eq_ignore_ascii_case(wanted);
    let mut active: Vec<String> = Vec::new();
    let mut profiles: Vec<Profile> = Vec::new();
    let mut rules: Vec<(&str, &str, &str)> = Vec::new();
    let mut enforced: Vec<&str> = Vec::new();
    let mut other_product = false;
    for line in report.lines().map(str::trim) {
        let f: Vec<&str> = line.split('|').map(str::trim).collect();
        match (f[0], f.len()) {
            ("active", _) => active.extend(f[1..].iter().flat_map(|v| v.split(',')).map(str::trim).filter(|v| !v.is_empty()).map(|v| if is(v, "DomainAuthenticated") { "Domain".to_string() } else { v.to_string() })),
            ("profile", n) if n >= 6 => profiles.push(Profile { name: f[1], enabled: is(f[2], "True"), closed: is(f[3], "False"), ignores_local: is(f[4], "False"), default_allows: is(f[5], "Allow") }),
            ("rule", n) if n >= 4 => rules.push((f[1], f[2], f[3])),
            ("gpo", n) if n >= 3 && is(f[2], "False") => enforced.push(f[1]),
            ("product", n) if n >= 2 && !f[1].is_empty() => other_product = true,
            _ => {}
        }
    }
    if profiles.is_empty() || other_product {
        return WindowsReading::default();
    }
    let on: Vec<&Profile> = profiles.iter().filter(|p| p.enabled && (active.is_empty() || active.iter().any(|a| is(a, p.name)))).collect();
    if on.is_empty() {
        return WindowsReading { reading: Some(Reading::of(State::Open)), ignored: false, enforced: false };
    }
    let ignored = on.iter().any(|p| p.ignores_local);
    let closed: Vec<&&Profile> = on.iter().filter(|p| p.closed).collect();
    if !closed.is_empty() {
        let enforced = closed.iter().any(|p| enforced.iter().any(|n| is(n, p.name)));
        return WindowsReading { reading: Some(Reading { state: State::Blocked, block_all: true, unverified: false }), ignored, enforced };
    }
    let fitting: Vec<&str> = rules
        .iter()
        .filter(|(_, scope, _)| is(scope, "Any") || scope.split(',').any(|s| on.iter().any(|p| is(p.name, s.trim()))))
        .filter(|(_, _, protocol)| is(protocol, "Any") || is(protocol, "UDP") || *protocol == "17")
        .map(|(action, _, _)| *action)
        .collect();
    let state = if fitting.iter().any(|a| is(a, "Block")) {
        State::Blocked
    } else if fitting.iter().any(|a| is(a, "Allow")) || on.iter().all(|p| p.default_allows) {
        State::Open
    } else {
        State::Ask
    };
    WindowsReading { reading: Some(Reading::of(state)), ignored, enforced: false }
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn ufw_enabled(conf: &str) -> bool {
    conf.lines().map(str::trim).any(|l| l.eq_ignore_ascii_case("ENABLED=yes"))
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn ufw_default_accepts(defaults: &str) -> bool {
    defaults.lines().map(str::trim).filter_map(|l| l.strip_prefix("DEFAULT_INPUT_POLICY=")).any(|v| v.trim_matches('"').eq_ignore_ascii_case("ACCEPT"))
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn port_listed(list: &str, port: u16, separator: char) -> bool {
    list.split(',').any(|item| match item.split_once(separator) {
        Some((low, high)) => low.parse::<u16>().ok().zip(high.parse::<u16>().ok()).is_some_and(|(low, high)| (low..=high).contains(&port)),
        None => item == "any" || item.parse::<u16>().is_ok_and(|p| p == port),
    })
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn ufw_verdict(rules: &str, port: u16) -> Option<bool> {
    for line in rules.lines() {
        let Some(tuple) = line.strip_prefix("### tuple ###") else { continue };
        let fields: Vec<&str> = tuple.split_whitespace().collect();
        if fields.len() < 7 || fields[0].starts_with("route") {
            continue;
        }
        let inbound = fields[6..].iter().any(|f| *f == "in" || f.starts_with("in_"));
        let protocol = fields[1] == "udp" || fields[1] == "any";
        if !inbound || !protocol || !port_listed(fields[2], port, ':') {
            continue;
        }
        let action = fields[0];
        if action.starts_with("allow") {
            return Some(true);
        }
        if action.starts_with("deny") || action.starts_with("reject") {
            return Some(false);
        }
    }
    None
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn ufw_state(rules: Option<&str>, defaults: &str, port: u16) -> State {
    let accepts = ufw_default_accepts(defaults);
    match rules.map(|r| ufw_verdict(r, port)) {
        Some(Some(true)) => State::Open,
        Some(Some(false)) => State::Blocked,
        Some(None) if accepts => State::Open,
        Some(None) => State::Blocked,
        None if accepts => State::Open,
        None => State::Ask,
    }
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn firewalld_zones(active: &str) -> Vec<String> {
    active.lines().filter(|l| !l.is_empty() && !l.starts_with(char::is_whitespace)).filter_map(|l| l.split_whitespace().next()).map(str::to_string).collect()
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn firewalld_opens(ports: &str, port: u16) -> bool {
    ports.split_whitespace().filter_map(|p| p.strip_suffix("/udp")).any(|p| port_listed(p, port, '-'))
}

#[cfg(target_os = "macos")]
mod platform {
    use super::*;
    use std::path::PathBuf;

    const TOOL: &str = "/usr/libexec/ApplicationFirewall/socketfilterfw";
    const MANAGED: &str = "/Library/Managed Preferences/com.apple.security.firewall.plist";

    fn text(command: Command) -> String {
        run_within(command, LIMIT).map(|o| format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr))).unwrap_or_default()
    }

    fn run(args: &[&str]) -> String {
        let mut command = Command::new(TOOL);
        command.args(args);
        text(command)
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
        let mut info = Command::new("/usr/bin/codesign");
        info.args(["-dv", "--verbose=2"]).arg(path);
        if !text(info).contains("Authority=Developer ID Application") {
            return false;
        }
        let mut verify = Command::new("/usr/bin/codesign");
        verify.args(["--verify", "--strict"]).arg(path);
        run_within(verify, LIMIT).is_some_and(|o| o.status.success())
    }

    pub fn check(_port: u16) -> Firewall {
        let developer = target().is_some_and(|t| developer_id(&t));
        let managed = std::path::Path::new(MANAGED).exists();
        let reading = mac_state(&run(&["--getglobalstate"]), &run(&["--getblockall"]), &run(&["--listapps"]), &run(&["--getallowsigned"]), &paths(), developer, managed);
        let mut defaults = Command::new("/usr/bin/defaults");
        defaults.args(["read", MANAGED.trim_end_matches(".plist"), "BlockAllIncoming"]);
        let locked = managed && text(defaults).trim() == "1";
        let state = if locked { State::Blocked } else { reading.state };
        Firewall {
            state,
            guard: Guard::Macos,
            can_allow: !managed && !reading.block_all && state != State::Unknown,
            can_open_settings: !locked,
            managed,
            locked,
            block_all: reading.block_all || locked,
            unverified: reading.unverified && !locked,
            app_path: target().map(|t| t.display().to_string()),
        }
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
        eprintln!("firewall: osascript failed: {}", error.trim());
        Err(AppError::Validation(crate::t!("core.mobile.firewall.failed")))
    }

    pub fn open_settings() -> AppResult<()> {
        let status = Command::new("/usr/bin/open").arg("x-apple.systempreferences:com.apple.Network-Settings.extension?Firewall").status()?;
        if status.success() {
            return Ok(());
        }
        Command::new("/usr/bin/open").arg("x-apple.systempreferences:com.apple.preference.security?Firewall").status()?;
        Ok(())
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use super::*;
    use std::os::windows::process::CommandExt;

    const NO_WINDOW: u32 = 0x0800_0000;
    const CANCELLED: i32 = 1223;

    fn powershell_exe() -> String {
        let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
        let full = format!("{root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
        if std::path::Path::new(&full).exists() {
            full
        } else {
            "powershell".to_string()
        }
    }

    fn powershell(script: &str) -> Command {
        let mut command = Command::new(powershell_exe());
        command.args(["-NoProfile", "-NonInteractive", "-Command", script]).creation_flags(NO_WINDOW);
        command
    }

    fn exe() -> String {
        std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default()
    }

    fn quoted(text: &str) -> String {
        format!("'{}'", text.replace('\'', "''"))
    }

    fn report_script(program: &str) -> String {
        [
            "$ErrorActionPreference = 'SilentlyContinue'",
            "$networks = @(Get-NetConnectionProfile)",
            "$online = @($networks | Where-Object { $_.IPv4Connectivity -eq 'Internet' -or $_.IPv6Connectivity -eq 'Internet' })",
            "if ($online.Count -gt 0) { $networks = $online }",
            "'active|' + (($networks | ForEach-Object { $_.NetworkCategory.ToString() }) -join ',')",
            "Get-NetFirewallProfile -PolicyStore ActiveStore | ForEach-Object { 'profile|' + $_.Name + '|' + $_.Enabled + '|' + $_.AllowInboundRules + '|' + $_.AllowLocalFirewallRules + '|' + $_.DefaultInboundAction }",
            "Get-NetFirewallProfile -PolicyStore RSOP | ForEach-Object { 'gpo|' + $_.Name + '|' + $_.AllowInboundRules }",
            &format!("Get-NetFirewallApplicationFilter -PolicyStore ActiveStore -Program {} | Get-NetFirewallRule -PolicyStore ActiveStore | Where-Object {{ $_.Direction -eq 'Inbound' -and $_.Enabled -eq 'True' }} | ForEach-Object {{ $ports = $_ | Get-NetFirewallPortFilter; 'rule|' + $_.Action + '|' + (($_.Profile.ToString() -split ',\\s*') -join ',') + '|' + $ports.Protocol }}", quoted(program)),
            "Get-CimInstance -Namespace root/SecurityCenter2 -ClassName FirewallProduct | Where-Object { (($_.productState -shr 12) -band 0xF) -eq 1 -and $_.displayName -notmatch 'Windows' } | ForEach-Object { 'product|' + $_.displayName }",
        ]
        .join("\n")
    }

    pub fn check(_port: u16) -> Firewall {
        let program = exe();
        let report = run_within(powershell(&report_script(&program)), LIMIT * 2).map(|o| String::from_utf8_lossy(&o.stdout).to_string()).unwrap_or_default();
        let read = windows_state(&report);
        let Some(reading) = read.reading else {
            return Firewall { state: State::Unknown, guard: Guard::Windows, can_allow: false, can_open_settings: true, managed: false, locked: false, block_all: false, unverified: false, app_path: Some(program) };
        };
        let locked = (read.ignored && reading.state != State::Open) || read.enforced;
        Firewall {
            state: reading.state,
            guard: Guard::Windows,
            can_allow: !read.ignored && !reading.block_all,
            can_open_settings: !locked,
            managed: read.ignored || read.enforced,
            locked,
            block_all: reading.block_all,
            unverified: false,
            app_path: Some(program),
        }
    }

    pub fn allow(_port: u16, _prompt: &str) -> AppResult<()> {
        let program = exe().replace('"', "");
        let inner = format!("/c netsh advfirewall firewall delete rule name=all dir=in program=\"{program}\" & netsh advfirewall firewall add rule name=\"BlackShard\" dir=in action=allow program=\"{program}\" enable=yes profile=any");
        let script = format!(
            "try {{ $p = Start-Process -FilePath cmd -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList {}; exit $p.ExitCode }} catch {{ $e = $_.Exception; while ($e) {{ if ($e.NativeErrorCode -eq {CANCELLED}) {{ exit {CANCELLED} }}; $e = $e.InnerException }}; exit 1 }}",
            quoted(&inner)
        );
        let output = powershell(&script).output()?;
        match output.status.code() {
            Some(0) => Ok(()),
            Some(CANCELLED) => Err(AppError::Cancelled(crate::t!("core.mobile.firewall.cancelled"))),
            code => {
                eprintln!("firewall: netsh failed ({code:?}): {}", String::from_utf8_lossy(&output.stderr).trim());
                Err(AppError::Validation(crate::t!("core.mobile.firewall.failed")))
            }
        }
    }

    pub fn open_settings() -> AppResult<()> {
        Command::new("control").arg("firewall.cpl").creation_flags(NO_WINDOW).status()?;
        Ok(())
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::*;

    fn find(candidates: &[&str]) -> String {
        candidates.iter().find(|p| std::path::Path::new(p).exists()).unwrap_or(&candidates[candidates.len() - 1]).to_string()
    }

    fn ufw() -> String {
        find(&["/usr/sbin/ufw", "/sbin/ufw", "/usr/bin/ufw", "ufw"])
    }

    fn firewall_cmd() -> String {
        find(&["/usr/bin/firewall-cmd", "/usr/sbin/firewall-cmd", "/bin/firewall-cmd", "firewall-cmd"])
    }

    fn firewalld(args: &[&str]) -> Option<Output> {
        let mut command = Command::new(firewall_cmd());
        command.args(args);
        run_within(command, LIMIT)
    }

    fn firewalld_running() -> bool {
        firewalld(&["--state"]).is_some_and(|o| o.status.success())
    }

    fn zones() -> Option<Vec<String>> {
        let active = firewalld(&["--get-active-zones"]).filter(|o| o.status.success()).map(|o| firewalld_zones(&String::from_utf8_lossy(&o.stdout))).unwrap_or_default();
        if !active.is_empty() {
            return Some(active);
        }
        let default = firewalld(&["--get-default-zone"]).filter(|o| o.status.success())?;
        let zone = String::from_utf8_lossy(&default.stdout).trim().to_string();
        (!zone.is_empty()).then(|| vec![zone])
    }

    fn other_firewall() -> bool {
        ["nftables", "iptables", "netfilter-persistent"].iter().any(|unit| {
            let mut command = Command::new("systemctl");
            command.args(["is-active", "--quiet", unit]);
            run_within(command, LIMIT).is_some_and(|o| o.status.success())
        })
    }

    fn quiet(state: State, guard: Guard, can_allow: bool) -> Firewall {
        Firewall { state, guard, can_allow, can_open_settings: false, managed: false, locked: false, block_all: false, unverified: false, app_path: None }
    }

    pub fn check(port: u16) -> Firewall {
        let mut probe = Command::new("pkexec");
        probe.arg("--version");
        let has_pkexec = run_within(probe, LIMIT).is_some();
        if ufw_enabled(&std::fs::read_to_string("/etc/ufw/ufw.conf").unwrap_or_default()) {
            let rules = std::fs::read_to_string("/etc/ufw/user.rules").ok();
            let defaults = std::fs::read_to_string("/etc/default/ufw").unwrap_or_default();
            return quiet(ufw_state(rules.as_deref(), &defaults, port), Guard::Ufw, has_pkexec);
        }
        if firewalld_running() {
            let Some(zones) = zones() else { return quiet(State::Unknown, Guard::Firewalld, has_pkexec) };
            let mut open = false;
            for zone in &zones {
                if zone == "trusted" {
                    open = true;
                    continue;
                }
                let Some(listed) = firewalld(&[&format!("--zone={zone}"), "--list-ports"]).filter(|o| o.status.success()) else {
                    return quiet(State::Unknown, Guard::Firewalld, has_pkexec);
                };
                open |= firewalld_opens(&String::from_utf8_lossy(&listed.stdout), port);
            }
            return quiet(if open { State::Open } else { State::Blocked }, Guard::Firewalld, has_pkexec);
        }
        if other_firewall() {
            return quiet(State::Unknown, Guard::None, false);
        }
        quiet(State::Open, Guard::None, false)
    }

    pub fn allow(port: u16, _prompt: &str) -> AppResult<()> {
        let mut command = Command::new("pkexec");
        if ufw_enabled(&std::fs::read_to_string("/etc/ufw/ufw.conf").unwrap_or_default()) {
            command.args([ufw(), "allow".into(), format!("{port}/udp"), "comment".into(), "BlackShard".into()]);
        } else {
            let zones = zones().unwrap_or_default();
            let script = format!("if [ $# -eq 0 ]; then \"$0\" --permanent --add-port={port}/udp || exit 1; fi; for z in \"$@\"; do \"$0\" --permanent --zone=\"$z\" --add-port={port}/udp || exit 1; done; \"$0\" --reload");
            command.args(["/bin/sh".to_string(), "-c".into(), script, firewall_cmd()]).args(zones);
        }
        let status = command.status()?;
        match status.code() {
            Some(0) => Ok(()),
            Some(126) => Err(AppError::Cancelled(crate::t!("core.mobile.firewall.cancelled"))),
            Some(127) => Err(AppError::Validation(crate::t!("core.mobile.firewall.not_authorized"))),
            code => {
                eprintln!("firewall: rule was not added ({code:?})");
                Err(AppError::Validation(crate::t!("core.mobile.firewall.failed")))
            }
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

    const ON: &str = "Firewall is enabled. (State = 1)";
    const OPEN_BLOCK: &str = "Firewall has block all state set to disabled.";
    const SIGNED: &str = "Automatically allow built-in signed software ENABLED.\nAutomatically allow downloaded signed software ENABLED.\n";

    fn listing(path: &str, verdict: &str) -> String {
        format!("Total number of apps = 2 \n1 : /Applications/Docker.app \n             (Allow incoming connections)\n2 : {path} \n             ({verdict} incoming connections)\n")
    }

    #[test]
    fn the_mac_reading_never_calls_a_closed_firewall_open() {
        let app = vec!["/Applications/BlackShard.app".to_string()];
        let state = |global: &str, block: &str, list: &str, developer: bool, managed: bool| mac_state(global, block, list, SIGNED, &app, developer, managed);
        assert_eq!(state("Firewall is disabled. (State = 0)", OPEN_BLOCK, "", false, false).state, State::Open);
        assert_eq!(state("", "", "", true, false).state, State::Unknown, "no answer from socketfilterfw is not an open firewall");
        let all = state(ON, "Firewall has block all state set to enabled.", &listing("/Applications/BlackShard.app", "Allow"), true, false);
        assert!(all.state == State::Blocked && all.block_all, "block all wins over a listed allow");
        assert_eq!(state(ON, OPEN_BLOCK, &listing("/Applications/BlackShard.app", "Block"), true, false).state, State::Blocked, "a listed block wins over signing");
        assert_eq!(state(ON, OPEN_BLOCK, &listing("/Applications/BlackShard.app", "Allow"), false, false).state, State::Open);
        assert_eq!(state(ON, OPEN_BLOCK, &listing("/Users/x/Applications/BlackShard.app", "Allow"), false, false).state, State::Ask, "another copy's entry is not ours");
        let managed = state(ON, OPEN_BLOCK, &listing("/Applications/BlackShard.app", "Allow"), false, true);
        assert!(managed.state == State::Ask && managed.unverified, "a managed Mac may still drop an ad-hoc app it lists");
        assert_eq!(state(ON, OPEN_BLOCK, &listing("/Applications/BlackShard.app", "Allow"), true, true).state, State::Open);
        assert_eq!(state(ON, OPEN_BLOCK, "", true, false).state, State::Open, "a Developer ID app is let in by default");
        assert_eq!(state(ON, OPEN_BLOCK, "", false, false).state, State::Ask, "an unsigned build is asked about");
    }

    #[test]
    fn the_windows_reading_follows_the_network_the_computer_is_on() {
        let profiles = "profile|Domain|True|NotConfigured|NotConfigured|NotConfigured\nprofile|Private|True|NotConfigured|NotConfigured|NotConfigured\nprofile|Public|True|NotConfigured|NotConfigured|NotConfigured\n";
        let state = |extra: &str| windows_state(&format!("active|Private\n{profiles}{extra}"));
        let prompt_allowed_private = "rule|Allow|Private|UDP\nrule|Allow|Private|TCP\nrule|Block|Public|UDP\nrule|Block|Public|TCP\n";
        assert_eq!(state(prompt_allowed_private).reading.unwrap().state, State::Open, "the block Windows adds for public networks doesn't close a private one");
        assert_eq!(windows_state(&format!("active|Public\n{profiles}{prompt_allowed_private}")).reading.unwrap().state, State::Blocked);
        assert_eq!(state("rule|Allow|Any|TCP\n").reading.unwrap().state, State::Ask, "a TCP-only allow doesn't open WebRTC's UDP");
        assert_eq!(state("rule|Allow|Any|Any\nrule|Block|Domain,Private|17\n").reading.unwrap().state, State::Blocked);
        assert_eq!(state("").reading.unwrap().state, State::Ask);
        let off = windows_state("active|Private\nprofile|Private|False|True|True|Block\nprofile|Public|True|True|True|Block\n");
        assert_eq!(off.reading.unwrap().state, State::Open);
        let shields = windows_state("active|Private\nprofile|Private|True|False|NotConfigured|Block\nrule|Allow|Any|Any\ngpo|Private|False\n");
        assert!(shields.reading.unwrap().block_all && shields.reading.unwrap().state == State::Blocked && shields.enforced, "block all incoming wins over an allow rule");
        let ignored = windows_state("active|DomainAuthenticated\nprofile|Domain|True|NotConfigured|False|Block\n");
        assert!(ignored.ignored && ignored.reading.unwrap().state == State::Ask);
        assert_eq!(windows_state("").reading, None, "no answer from PowerShell is unknown");
        assert_eq!(windows_state(&format!("active|Private\n{profiles}product|Norton Smart Firewall\n")).reading, None, "another vendor's firewall can't be read");
    }

    #[test]
    fn the_linux_reading_follows_ufw_and_firewalld_rules() {
        let rule = |text: &str| format!("*filter\n### tuple ### {text}\n-A ufw-user-input -p udp --dport 58007 -j ACCEPT\n");
        assert!(ufw_enabled("# comment\nENABLED=yes\n") && !ufw_enabled("ENABLED=no"));
        assert_eq!(ufw_verdict(&rule("allow udp 58007 0.0.0.0/0 any 0.0.0.0/0 in comment=426c61636b5368617264"), 58007), Some(true));
        assert_eq!(ufw_verdict(&rule("allow udp 5800 0.0.0.0/0 any 0.0.0.0/0 in"), 58007), None);
        assert_eq!(ufw_verdict(&rule("allow udp 50000:60000 0.0.0.0/0 any 0.0.0.0/0 in"), 58007), Some(true));
        assert_eq!(ufw_verdict(&rule("allow any any 0.0.0.0/0 any 192.168.1.0/24 in"), 58007), Some(true));
        assert_eq!(ufw_verdict(&rule("allow tcp 58007 0.0.0.0/0 any 0.0.0.0/0 in"), 58007), None);
        assert_eq!(ufw_verdict(&format!("{}{}", rule("deny udp 58007 0.0.0.0/0 any 0.0.0.0/0 in"), rule("allow any any 0.0.0.0/0 any 0.0.0.0/0 in")), 58007), Some(false), "ufw takes the first matching rule");
        assert_eq!(ufw_state(None, "DEFAULT_INPUT_POLICY=\"DROP\"\n", 58007), State::Ask, "unreadable rules are asked about");
        assert_eq!(ufw_state(Some(""), "DEFAULT_INPUT_POLICY=\"ACCEPT\"\n", 58007), State::Open);
        assert_eq!(ufw_state(Some(""), "DEFAULT_INPUT_POLICY=\"DROP\"\n", 58007), State::Blocked);
        assert_eq!(firewalld_zones("FedoraWorkstation (default)\n  interfaces: wlp2s0\ndocker\n  interfaces: docker0\n"), vec!["FedoraWorkstation", "docker"]);
        assert!(firewalld_opens("1025-65535/udp 1025-65535/tcp", 58007));
        assert!(!firewalld_opens("58007/tcp 8080/udp", 58007));
    }

    mod integration {
        use super::super::*;

        #[test]
        fn reading_this_computers_firewall_only_looks_and_names_its_own_guard() {
            let found = check(58_007);
            let expected = if cfg!(target_os = "macos") {
                vec![Guard::Macos]
            } else if cfg!(windows) {
                vec![Guard::Windows]
            } else {
                vec![Guard::Ufw, Guard::Firewalld, Guard::None]
            };
            assert!(expected.contains(&found.guard), "{found:?}");
            assert!(!(found.locked && found.can_open_settings), "a locked firewall can't be opened here");
            let json = serde_json::to_value(&found).unwrap();
            assert!(json.get("canAllow").is_some() && json.get("blockAll").is_some(), "{json}");
        }

        #[cfg(unix)]
        #[test]
        fn a_tool_that_hangs_is_given_up_on_and_its_output_is_kept_when_it_answers() {
            let mut slow = Command::new("/bin/sh");
            slow.args(["-c", "while :; do :; done"]);
            assert!(run_within(slow, Duration::from_millis(50)).is_none(), "a tool that never ends is stopped");
            let mut quick = Command::new("/bin/sh");
            quick.args(["-c", "echo out; echo err 1>&2"]);
            let done = run_within(quick, LIMIT).unwrap();
            assert!(done.status.success());
            assert_eq!((done.stdout.as_slice(), done.stderr.as_slice()), (b"out\n".as_slice(), b"err\n".as_slice()));
        }
    }
}
