use std::collections::BTreeSet;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, Once};
use std::time::{Duration, Instant};

use crate::rules::LOCAL;

const WAIT: Duration = Duration::from_secs(40);

const PUBLISH_WAIT: Duration = Duration::from_secs(360);

const REGISTERED: &str = "Registered tunnel connection";

const DELETED: &str = "Tunnel not found";

const STATE_PREFIX: &str = "blackshard-devtunnel-";

#[cfg(windows)]
const BINARIES: [&str; 3] = ["cloudflared", "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe", "C:\\Program Files\\cloudflared\\cloudflared.exe"];

#[cfg(not(windows))]
const BINARIES: [&str; 3] = ["cloudflared", "/opt/homebrew/bin/cloudflared", "/usr/local/bin/cloudflared"];

#[derive(serde::Serialize, serde::Deserialize)]
struct Saved {
    pid: u32,
    host: String,
    #[serde(default)]
    ready: bool,
}

fn state_file(port: u16) -> PathBuf {
    std::env::temp_dir().join(format!("{STATE_PREFIX}{port}.json"))
}

fn log_file(port: u16) -> PathBuf {
    std::env::temp_dir().join(format!("{STATE_PREFIX}{port}.log"))
}

fn ports_file() -> PathBuf {
    std::env::temp_dir().join(format!("{STATE_PREFIX}ports.json"))
}

fn known_ports() -> std::collections::BTreeMap<String, u16> {
    std::fs::read(ports_file()).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
}

pub fn remember(profile: &str, port: u16) {
    let mut ports = known_ports();
    if ports.get(profile) == Some(&port) {
        return;
    }
    ports.insert(profile.to_string(), port);
    if let Ok(bytes) = serde_json::to_vec(&ports) {
        let _ = std::fs::write(ports_file(), bytes);
    }
}

pub fn warm() {
    let known: BTreeSet<u16> = known_ports().into_values().collect();
    sweep(&known);
    for port in known {
        ensure(port);
    }
}

fn sweep(known: &BTreeSet<u16>) {
    let Ok(entries) = std::fs::read_dir(std::env::temp_dir()) else { return };
    let orphans: Vec<u16> = entries.flatten().filter_map(|entry| entry.file_name().to_str().and_then(state_port)).filter(|port| !known.contains(port)).collect();
    for port in orphans {
        if let Some(saved) = saved(port) {
            if alive(saved.pid) {
                kill(saved.pid);
            }
        }
        for pid in tunnel_pids(&listing(), port) {
            kill(pid);
        }
        let _ = std::fs::remove_file(state_file(port));
        let _ = std::fs::remove_file(log_file(port));
    }
}

fn state_port(name: &str) -> Option<u16> {
    name.strip_prefix(STATE_PREFIX)?.strip_suffix(".json")?.parse().ok()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Dns {
    Found,
    Missing,
    Unknown,
}

fn dns_answer(body: &str) -> Dns {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(body) else { return Dns::Unknown };
    let answered = value.get("Answer").and_then(serde_json::Value::as_array).is_some_and(|answers| !answers.is_empty());
    match value.get("Status").and_then(serde_json::Value::as_i64) {
        Some(0) if answered => Dns::Found,
        Some(0 | 3) => Dns::Missing,
        _ => Dns::Unknown,
    }
}

fn lookup(host: &str) -> Dns {
    let url = format!("https://cloudflare-dns.com/dns-query?name={host}&type=A");
    let limit = LOCAL.tunnel_dns_seconds.to_string();
    Command::new("curl")
        .args(["-s", "-m", &limit, "-H", "accept: application/dns-json", &url])
        .stderr(Stdio::null())
        .output()
        .map_or(Dns::Unknown, |out| dns_answer(&String::from_utf8_lossy(&out.stdout)))
}

fn published(host: &str) -> bool {
    lookup(host) == Dns::Found
}

fn deleted(log: &str) -> bool {
    match (log.rfind(DELETED), log.rfind(REGISTERED)) {
        (Some(gone), Some(up)) => gone > up,
        (Some(_), None) => true,
        _ => false,
    }
}

fn log_tail(port: u16) -> String {
    let Ok(mut file) = std::fs::File::open(log_file(port)) else { return String::new() };
    let keep = u64::try_from(LOCAL.tunnel_log_tail_kb).unwrap_or(0).saturating_mul(1024);
    let length = file.metadata().map(|m| m.len()).unwrap_or(0);
    if file.seek(SeekFrom::Start(length.saturating_sub(keep))).is_err() {
        return String::new();
    }
    let mut bytes = Vec::new();
    let _ = file.read_to_end(&mut bytes);
    String::from_utf8_lossy(&bytes).into_owned()
}

static GONE: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

fn condemn(host: &str) {
    if let Ok(mut gone) = GONE.lock() {
        gone.insert(host.to_string());
    }
}

fn condemned(host: &str) -> bool {
    GONE.lock().is_ok_and(|gone| gone.contains(host))
}

fn tunnel_pids(listing: &str, port: u16) -> Vec<u32> {
    let url = format!("http://127.0.0.1:{port}");
    listing
        .lines()
        .filter_map(|line| {
            let (pid, command) = line.trim().split_once(char::is_whitespace)?;
            let words: Vec<&str> = command.split_whitespace().collect();
            let binary = match command.strip_prefix('"') {
                Some(quoted) => quoted.split('"').next().unwrap_or_default(),
                None => words.first().copied().unwrap_or_default(),
            };
            let ours = is_cloudflared(binary.rsplit(['/', '\\']).next().unwrap_or_default()) && words.contains(&"tunnel") && words.windows(2).any(|pair| pair[0] == "--url" && pair[1].trim_matches('"') == url);
            if ours {
                pid.parse().ok()
            } else {
                None
            }
        })
        .collect()
}

#[cfg(unix)]
fn listing() -> String {
    Command::new("ps").args(["-axo", "pid=,command="]).stderr(Stdio::null()).output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default()
}

#[cfg(windows)]
fn listing() -> String {
    use std::os::windows::process::CommandExt;
    let script = "Get-CimInstance Win32_Process -Filter \"Name='cloudflared.exe'\" | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }";
    Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(0x0800_0000)
        .stderr(Stdio::null())
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default()
}

#[cfg(unix)]
fn kill(pid: u32) {
    let _ = Command::new("kill").arg(pid.to_string()).stdout(Stdio::null()).stderr(Stdio::null()).status();
}

#[cfg(windows)]
fn kill(pid: u32) {
    use std::os::windows::process::CommandExt;
    let _ = Command::new("taskkill").args(["/PID", &pid.to_string(), "/T", "/F"]).creation_flags(0x0800_0000).stdout(Stdio::null()).stderr(Stdio::null()).status();
}

fn reap(port: u16, keep: Option<u32>) {
    for pid in tunnel_pids(&listing(), port).into_iter().filter(|pid| Some(*pid) != keep) {
        kill(pid);
    }
}

fn is_cloudflared(listing: &str) -> bool {
    listing.to_ascii_lowercase().contains("cloudflared")
}

#[cfg(unix)]
fn alive(pid: u32) -> bool {
    Command::new("ps").args(["-p", &pid.to_string(), "-o", "comm="]).stderr(Stdio::null()).output().is_ok_and(|o| o.status.success() && is_cloudflared(&String::from_utf8_lossy(&o.stdout)))
}

#[cfg(windows)]
fn alive(pid: u32) -> bool {
    use std::os::windows::process::CommandExt;
    Command::new("tasklist").args(["/FI", &format!("PID eq {pid}"), "/NH", "/FO", "CSV"]).creation_flags(0x0800_0000).stderr(Stdio::null()).output().is_ok_and(|o| is_cloudflared(&String::from_utf8_lossy(&o.stdout)))
}

fn host_in(log: &str) -> Option<String> {
    log.split("https://").skip(1).find_map(|rest| {
        let host: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '.').collect();
        host.ends_with(".trycloudflare.com").then_some(host)
    })
}

fn saved(port: u16) -> Option<Saved> {
    serde_json::from_slice(&std::fs::read(state_file(port)).ok()?).ok()
}

fn save(port: u16, saved: &Saved) {
    if let Ok(bytes) = serde_json::to_vec(saved) {
        let _ = std::fs::write(state_file(port), bytes);
    }
}

pub fn host(port: u16) -> Option<String> {
    let saved = saved(port)?;
    if !saved.ready {
        return None;
    }
    let running = alive(saved.pid);
    if running && !deleted(&log_tail(port)) && !condemned(&saved.host) {
        return Some(saved.host);
    }
    retire(port, &saved, running);
    if !cfg!(test) {
        ensure(port);
    }
    None
}

fn retire(port: u16, saved: &Saved, running: bool) {
    eprintln!("dev tunnel: {} is gone, a new one starts", saved.host);
    if running {
        kill(saved.pid);
    }
    let _ = std::fs::remove_file(state_file(port));
}

static STARTING: Mutex<BTreeSet<u16>> = Mutex::new(BTreeSet::new());

static WATCHED: Mutex<BTreeSet<u16>> = Mutex::new(BTreeSet::new());

static WATCHING: Once = Once::new();

static NOT_INSTALLED: AtomicBool = AtomicBool::new(false);

pub fn pending(port: u16) -> bool {
    STARTING.lock().is_ok_and(|starting| starting.contains(&port))
}

fn watch(port: u16) {
    if let Ok(mut watched) = WATCHED.lock() {
        watched.insert(port);
    }
    WATCHING.call_once(|| {
        std::thread::spawn(|| loop {
            std::thread::sleep(Duration::from_secs(u64::try_from(LOCAL.tunnel_check_seconds).unwrap_or(1).max(1)));
            let ports: Vec<u16> = WATCHED.lock().map(|watched| watched.iter().copied().collect()).unwrap_or_default();
            for port in ports {
                check(port);
            }
        });
    });
}

fn check(port: u16) {
    if pending(port) {
        return;
    }
    let saved = saved(port);
    reap(port, saved.as_ref().filter(|s| alive(s.pid)).map(|s| s.pid));
    match saved {
        Some(saved) if saved.ready => {
            if lookup(&saved.host) == Dns::Missing {
                condemn(&saved.host);
            }
            if host(port).is_none() {
                super::changed();
            }
        }
        Some(saved) if alive(saved.pid) => {}
        _ if NOT_INSTALLED.load(Ordering::Relaxed) => {}
        _ => ensure(port),
    }
}

pub fn ensure(port: u16) {
    watch(port);
    if host(port).is_some() {
        return;
    }
    if !STARTING.lock().is_ok_and(|mut starting| starting.insert(port)) {
        return;
    }
    std::thread::spawn(move || {
        if host(port).is_none() {
            start(port);
        }
        if let Ok(mut starting) = STARTING.lock() {
            starting.remove(&port);
        }
    });
}

fn announce(port: u16, pid: u32, host: String) {
    let waiting = Instant::now();
    while !published(&host) && waiting.elapsed() < PUBLISH_WAIT {
        std::thread::sleep(Duration::from_secs(3));
    }
    if !alive(pid) {
        eprintln!("dev tunnel: cloudflared exited before {host} resolved");
        return;
    }
    save(port, &Saved { pid, host: host.clone(), ready: true });
    eprintln!("dev tunnel ready: {host}");
    super::changed();
}

fn start(port: u16) {
    if let Some(pending) = saved(port).filter(|s| !s.ready && alive(s.pid)) {
        announce(port, pending.pid, pending.host);
        return;
    }
    reap(port, None);
    let log = log_file(port);
    let Ok(out) = std::fs::File::create(&log) else { return };
    let child = BINARIES.iter().find_map(|bin| {
        let mut command = Command::new(bin);
        command.args(["tunnel", "--no-autoupdate", "--url", &format!("http://127.0.0.1:{port}")]).stdin(Stdio::null()).stdout(Stdio::from(out.try_clone().ok()?)).stderr(Stdio::from(out.try_clone().ok()?));
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000 | 0x0000_0200);
        command.spawn().ok()
    });
    let Some(mut child) = child else {
        NOT_INSTALLED.store(true, Ordering::Relaxed);
        eprintln!("dev tunnel: cloudflared is not installed");
        return;
    };
    let started = Instant::now();
    while started.elapsed() < WAIT {
        std::thread::sleep(Duration::from_millis(500));
        if let Some(found) = std::fs::read_to_string(&log).ok().as_deref().and_then(host_in) {
            save(port, &Saved { pid: child.id(), host: found.clone(), ready: false });
            announce(port, child.id(), found);
            return;
        }
        if matches!(child.try_wait(), Ok(Some(_))) {
            break;
        }
    }
    let _ = child.kill();
    let _ = child.wait();
    eprintln!("dev tunnel: no address from cloudflared");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tunnel_address_is_read_from_cloudflared_output() {
        let log = "INF see https://developers.cloudflare.com/x\nINF |  https://item-toolbar-wilderness-rolling.trycloudflare.com                    |\n";
        assert_eq!(host_in(log).as_deref(), Some("item-toolbar-wilderness-rolling.trycloudflare.com"));
        assert_eq!(host_in("INF see https://developers.cloudflare.com/x"), None);
        assert!(is_cloudflared("\"cloudflared.exe\",\"4242\",\"Console\",\"1\",\"30,112 K\"") && !is_cloudflared("INFO: No tasks are running which match the specified criteria."));
    }

    #[test]
    fn a_tunnel_is_deleted_when_cloudflare_last_said_it_is_not_found() {
        let up = "2026-12-22T06:51:37Z INF Registered tunnel connection connIndex=0\n";
        let gone = "2026-12-22T15:19:09Z ERR Register tunnel error from server side error=\"Unauthorized: Tunnel not found\" connIndex=0\n";
        assert!(!deleted(""), "an empty log says nothing");
        assert!(!deleted(up));
        assert!(deleted(&format!("{up}{gone}")), "registered, then deleted on Cloudflare's side");
        assert!(deleted(gone), "the tail may hold only the errors");
        assert!(!deleted(&format!("{gone}{up}")), "registered again after an error");
    }

    #[test]
    fn only_a_resolving_name_counts_and_a_failed_lookup_proves_nothing() {
        assert_eq!(dns_answer(r#"{"Status":0,"Answer":[{"name":"a.trycloudflare.com","data":"104.16.0.1"}]}"#), Dns::Found);
        assert_eq!(dns_answer(r#"{"Status":3,"Authority":[]}"#), Dns::Missing, "NXDOMAIN");
        assert_eq!(dns_answer(r#"{"Status":0}"#), Dns::Missing, "no address");
        assert_eq!(dns_answer(r#"{"Status":2}"#), Dns::Unknown, "SERVFAIL");
        assert_eq!(dns_answer(""), Dns::Unknown, "curl failed");
    }

    #[test]
    fn the_tunnels_for_a_port_are_found_among_the_running_processes() {
        let listing = "  13828 cloudflared tunnel --no-autoupdate --url http://127.0.0.1:58007\n89259 /opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:58007\n  13831 cloudflared tunnel --no-autoupdate --url http://127.0.0.1:60241\n  500 cloudflared tunnel --no-autoupdate --url http://127.0.0.1:580070\n  501 grep cloudflared tunnel --url http://127.0.0.1:58007\n4242 \"C:\\Program Files\\cloudflared\\cloudflared.exe\" tunnel --no-autoupdate --url http://127.0.0.1:58007\n";
        assert_eq!(tunnel_pids(listing, 58007), [13828, 89259, 4242]);
        assert_eq!(tunnel_pids(listing, 60241), [13831]);
        assert!(tunnel_pids(listing, 1).is_empty());
        assert_eq!(state_port("blackshard-devtunnel-60241.json"), Some(60241));
        assert_eq!(state_port("blackshard-devtunnel-ports.json"), None);
        assert_eq!(state_port("blackshard-devtunnel-60241.log"), None);
    }

    mod integration {
        use super::*;

        #[test]
        fn a_saved_tunnel_counts_only_while_its_cloudflared_still_runs() {
            let port = 40_000 + (std::process::id() % 20_000) as u16;
            remember("profile-a", port);
            remember("profile-a", port);
            assert_eq!(known_ports().get("profile-a"), Some(&port));
            assert!(host(port).is_none(), "nothing saved yet");
            save(port, &Saved { pid: std::process::id(), host: "x.trycloudflare.com".into(), ready: true });
            assert_eq!(saved(port).map(|s| s.host), Some("x.trycloudflare.com".into()));
            assert!(host(port).is_none(), "a pid that isn't cloudflared doesn't count");
            assert!(!pending(port));
            let _ = std::fs::remove_file(state_file(port));
            let _ = std::fs::remove_file(ports_file());
        }

        #[cfg(unix)]
        #[test]
        fn a_tunnel_cloudflare_deleted_or_whose_name_is_gone_is_stopped_and_never_handed_out() {
            let port = 40_000 + (std::process::id() % 20_000) as u16 + 1;
            let dir = std::env::temp_dir().join(format!("bs-fake-cloudflared-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let fake = dir.join("cloudflared");
            std::fs::copy("/bin/sleep", &fake).unwrap();
            let spawn = || std::process::Command::new(&fake).arg("60").spawn().unwrap();
            let stopped = |child: &mut std::process::Child| {
                let started = Instant::now();
                while started.elapsed() < WAIT {
                    if matches!(child.try_wait(), Ok(Some(_))) {
                        return true;
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                false
            };

            let mut first = spawn();
            std::fs::write(log_file(port), "INF Registered tunnel connection connIndex=0\n").unwrap();
            save(port, &Saved { pid: first.id(), host: "alive-one.trycloudflare.com".into(), ready: true });
            assert_eq!(host(port).as_deref(), Some("alive-one.trycloudflare.com"), "a running, registered tunnel is handed out");
            std::fs::write(log_file(port), "INF Registered tunnel connection connIndex=0\nERR Register tunnel error from server side error=\"Unauthorized: Tunnel not found\"\n").unwrap();
            assert!(host(port).is_none(), "Cloudflare deleted it");
            assert!(stopped(&mut first), "its cloudflared is stopped");
            assert!(saved(port).is_none(), "and forgotten, so a new one starts");

            let mut second = spawn();
            std::fs::write(log_file(port), "INF Registered tunnel connection connIndex=0\n").unwrap();
            save(port, &Saved { pid: second.id(), host: "renamed-two.trycloudflare.com".into(), ready: true });
            assert!(host(port).is_some());
            condemn("renamed-two.trycloudflare.com");
            assert!(host(port).is_none(), "a name that stopped resolving is never put in a QR");
            assert!(stopped(&mut second));

            let mut third = spawn();
            save(port, &Saved { pid: third.id(), host: "never-ready.trycloudflare.com".into(), ready: false });
            assert!(host(port).is_none(), "a tunnel that hasn't resolved yet isn't handed out");
            assert!(saved(port).is_some(), "it is still starting");
            let _ = third.kill();
            let _ = third.wait();
            assert!(host(port).is_none());

            let _ = std::fs::remove_file(state_file(port));
            let _ = std::fs::remove_file(log_file(port));
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
