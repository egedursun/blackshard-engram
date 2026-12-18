use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const WAIT: Duration = Duration::from_secs(40);

const PUBLISH_WAIT: Duration = Duration::from_secs(360);

const BINARIES: [&str; 3] = ["cloudflared", "/opt/homebrew/bin/cloudflared", "/usr/local/bin/cloudflared"];

#[derive(serde::Serialize, serde::Deserialize)]
struct Saved {
    pid: u32,
    host: String,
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

fn alive(pid: u32) -> bool {
    Command::new("kill").args(["-0", &pid.to_string()]).stderr(Stdio::null()).status().is_ok_and(|s| s.success())
}

fn host_in(log: &str) -> Option<String> {
    log.split("https://").skip(1).find_map(|rest| {
        let host: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '.').collect();
        host.ends_with(".trycloudflare.com").then_some(host)
    })
}

pub fn host(port: u16) -> Option<String> {
    let saved: Saved = serde_json::from_slice(&std::fs::read(state_file(port)).ok()?).ok()?;
    alive(saved.pid).then_some(saved.host)
}

static STARTING: std::sync::Mutex<std::collections::BTreeSet<u16>> = std::sync::Mutex::new(std::collections::BTreeSet::new());

pub fn ensure(port: u16) {
    if host(port).is_some() {
        return;
    }
    if !STARTING.lock().is_ok_and(|mut starting| starting.insert(port)) {
        return;
    }
    std::thread::spawn(move || {
        start(port);
        if let Ok(mut starting) = STARTING.lock() {
            starting.remove(&port);
        }
    });
}

fn start(port: u16) {
    {
        let log = log_file(port);
        let Ok(out) = std::fs::File::create(&log) else { return };
        let Ok(err) = out.try_clone() else { return };
        let child = BINARIES.iter().find_map(|bin| {
            let mut command = Command::new(bin);
            command.args(["tunnel", "--no-autoupdate", "--url", &format!("http://127.0.0.1:{port}")]).stdin(Stdio::null()).stdout(Stdio::from(out.try_clone().ok()?)).stderr(Stdio::from(err.try_clone().ok()?));
            #[cfg(unix)]
            std::os::unix::process::CommandExt::process_group(&mut command, 0);
            command.spawn().ok()
        });
        let Some(child) = child else {
            eprintln!("dev tunnel: cloudflared is not installed");
            return;
        };
        let started = Instant::now();
        while started.elapsed() < WAIT {
            std::thread::sleep(Duration::from_millis(500));
            if let Some(found) = std::fs::read_to_string(&log).ok().as_deref().and_then(host_in) {
                let waiting = Instant::now();
                while !published(&found) && waiting.elapsed() < PUBLISH_WAIT {
                    std::thread::sleep(Duration::from_secs(3));
                }
                let saved = Saved { pid: child.id(), host: found.clone() };
                if let Ok(bytes) = serde_json::to_vec(&saved) {
                    let _ = std::fs::write(state_file(port), bytes);
                }
                eprintln!("dev tunnel ready: {found}");
                super::changed();
                return;
            }
        }
        eprintln!("dev tunnel: no address from cloudflared");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tunnel_address_is_read_from_cloudflared_output() {
        let log = "INF see https://developers.cloudflare.com/x\nINF |  https://item-toolbar-wilderness-rolling.trycloudflare.com                    |\n";
        assert_eq!(host_in(log).as_deref(), Some("item-toolbar-wilderness-rolling.trycloudflare.com"));
        assert_eq!(host_in("INF see https://developers.cloudflare.com/x"), None);
    }
}
