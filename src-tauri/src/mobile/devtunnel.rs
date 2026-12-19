use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const WAIT: Duration = Duration::from_secs(40);

const PUBLISH_WAIT: Duration = Duration::from_secs(360);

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
    std::env::temp_dir().join(format!("blackshard-devtunnel-{port}.json"))
}

fn log_file(port: u16) -> PathBuf {
    std::env::temp_dir().join(format!("blackshard-devtunnel-{port}.log"))
}

fn ports_file() -> PathBuf {
    std::env::temp_dir().join("blackshard-devtunnel-ports.json")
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
    for port in known_ports().into_values() {
        ensure(port);
    }
}

fn published(host: &str) -> bool {
    let url = format!("https://cloudflare-dns.com/dns-query?name={host}&type=A");
    Command::new("curl")
        .args(["-s", "-m", "5", "-H", "accept: application/dns-json", &url])
        .stderr(Stdio::null())
        .output()
        .is_ok_and(|out| String::from_utf8_lossy(&out.stdout).contains("\"Answer\""))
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
    (saved.ready && alive(saved.pid)).then_some(saved.host)
}

static STARTING: std::sync::Mutex<std::collections::BTreeSet<u16>> = std::sync::Mutex::new(std::collections::BTreeSet::new());

pub fn pending(port: u16) -> bool {
    STARTING.lock().is_ok_and(|starting| starting.contains(&port))
}

pub fn ensure(port: u16) {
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
    }
}
