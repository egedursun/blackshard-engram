use std::path::PathBuf;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const WAIT: Duration = Duration::from_secs(40);
pub const PROXY_PORT: u16 = 47_321;
const MAX_HEADER: usize = 16 * 1024;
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

fn peer_in(request: &str) -> Option<&str> {
    let path = request.lines().next()?.split_whitespace().nth(1)?;
    let peer = path.trim_start_matches('/').strip_prefix("p/")?;
    let peer = peer.split(['/', '?']).next()?;
    (!peer.is_empty() && peer.chars().all(|c| c.is_ascii_alphanumeric())).then_some(peer)
}

async fn forward(mut client: tokio::net::TcpStream, port_of: fn(&str) -> Option<u16>) -> std::io::Result<()> {
    let mut head = Vec::new();
    let mut chunk = [0u8; 2048];
    while !head.windows(4).any(|w| w == b"\r\n\r\n") {
        let n = client.read(&mut chunk).await?;
        if n == 0 || head.len() + n > MAX_HEADER {
            return Ok(());
        }
        head.extend_from_slice(&chunk[..n]);
    }
    let text = String::from_utf8_lossy(&head).to_string();
    let Some(port) = peer_in(&text).and_then(port_of) else {
        client.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await?;
        return Ok(());
    };
    let first = text.find("\r\n").unwrap_or(0);
    let mut upstream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await?;
    upstream.write_all(b"GET / HTTP/1.1").await?;
    upstream.write_all(&head[first..]).await?;
    tokio::io::copy_bidirectional(&mut client, &mut upstream).await?;
    Ok(())
}

pub fn start_proxy(port_of: fn(&str) -> Option<u16>) {
    tauri::async_runtime::spawn(async move {
        let listener = match tokio::net::TcpListener::bind(("127.0.0.1", PROXY_PORT)).await {
            Ok(listener) => listener,
            Err(e) => {
                eprintln!("dev tunnel proxy: {e}");
                return;
            }
        };
        ensure(PROXY_PORT);
        loop {
            let Ok((client, _)) = listener.accept().await else { continue };
            tauri::async_runtime::spawn(async move {
                let _ = forward(client, port_of).await;
            });
        }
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
        assert_eq!(peer_in("GET //p/12D3KooWabc HTTP/1.1\r\nHost: x\r\n"), Some("12D3KooWabc"));
        assert_eq!(peer_in("GET /p/12D3KooWabc?x=1 HTTP/1.1\r\n"), Some("12D3KooWabc"));
        assert_eq!(peer_in("GET / HTTP/1.1\r\n"), None);
        assert_eq!(peer_in("GET /p/../etc HTTP/1.1\r\n"), None);
    }
}
