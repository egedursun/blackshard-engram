use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const WAIT: Duration = Duration::from_secs(40);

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

pub fn ensure(port: u16) {
    if host(port).is_some() {
        return;
    }
    std::thread::spawn(move || {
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
    });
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
