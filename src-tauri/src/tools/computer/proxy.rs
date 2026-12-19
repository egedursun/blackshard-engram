use std::net::{IpAddr, SocketAddr};
use std::time::Duration;

use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::OnceCell;

const MAX_HEAD: usize = 64 * 1024;
const HEAD_WAIT: Duration = Duration::from_secs(30);
const RESOLVE_WAIT: Duration = Duration::from_secs(8);
const CONNECT_WAIT: Duration = Duration::from_secs(15);

static PORT: OnceCell<u16> = OnceCell::const_new();
#[cfg(target_os = "linux")]
static SOCKET: OnceCell<std::path::PathBuf> = OnceCell::const_new();

fn runtime() -> Result<&'static tokio::runtime::Handle, String> {
    static HANDLE: std::sync::OnceLock<Result<tokio::runtime::Handle, String>> = std::sync::OnceLock::new();
    HANDLE
        .get_or_init(|| {
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::Builder::new()
                .name("blackshard-proxy".into())
                .spawn(move || match tokio::runtime::Builder::new_multi_thread().worker_threads(2).thread_name("blackshard-proxy").enable_all().build() {
                    Ok(rt) => {
                        let _ = tx.send(Ok(rt.handle().clone()));
                        rt.block_on(std::future::pending::<()>());
                    }
                    Err(e) => {
                        let _ = tx.send(Err(e.to_string()));
                    }
                })
                .map_err(|e| e.to_string())?;
            rx.recv().map_err(|e| e.to_string())?
        })
        .as_ref()
        .map_err(Clone::clone)
}

pub async fn port() -> Result<u16, String> {
    PORT.get_or_try_init(|| async {
        let handle = runtime()?;
        let wanted = if cfg!(windows) { super::room::windows::port().ok_or_else(|| crate::i18n::t("ai.workspace.unavailable"))? } else { 0 };
        let std_listener = std::net::TcpListener::bind(("127.0.0.1", wanted)).map_err(|e| if cfg!(windows) { crate::t!("ai.workspace.proxy_port", port = wanted, error = e.to_string()) } else { e.to_string() })?;
        std_listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let port = std_listener.local_addr().map_err(|e| e.to_string())?.port();
        handle.spawn(async move {
            match TcpListener::from_std(std_listener) {
                Ok(listener) => keep_tcp(listener, port).await,
                Err(_) => keep_tcp_from(port).await,
            }
        });
        Ok(port)
    })
    .await
    .copied()
}

async fn keep_tcp_from(port: u16) {
    loop {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)).await {
            return keep_tcp(listener, port).await;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

async fn keep_tcp(first: TcpListener, port: u16) {
    let mut listener = Some(first);
    loop {
        let current = match listener.take() {
            Some(l) => l,
            None => match TcpListener::bind(("127.0.0.1", port)).await {
                Ok(l) => l,
                Err(_) => {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    continue;
                }
            },
        };
        let _ = tokio::spawn(async move {
            loop {
                match current.accept().await {
                    Ok((stream, _)) => {
                        tokio::spawn(handle(stream));
                    }
                    Err(e) if fatal(&e) => return,
                    Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
                }
            }
        })
        .await;
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

#[cfg(target_os = "linux")]
pub async fn socket() -> Result<std::path::PathBuf, String> {
    SOCKET
        .get_or_try_init(|| async {
            let bases = [std::env::var_os("XDG_RUNTIME_DIR").map(std::path::PathBuf::from), Some(std::path::PathBuf::from("/tmp")), Some(std::env::temp_dir())];
            let dir = socket_dir(&bases.into_iter().flatten().collect::<Vec<_>>())?;
            let path = dir.join(SOCKET_NAME);
            let _ = std::fs::remove_file(&path);
            let std_listener = std::os::unix::net::UnixListener::bind(&path).map_err(|e| e.to_string())?;
            std_listener.set_nonblocking(true).map_err(|e| e.to_string())?;
            let handle = runtime()?;
            let kept = path.clone();
            handle.spawn(async move {
                if let Ok(listener) = tokio::net::UnixListener::from_std(std_listener) {
                    keep_unix(listener, kept).await;
                }
            });
            Ok(path)
        })
        .await
        .cloned()
}

#[cfg(target_os = "linux")]
const SOCKET_NAME: &str = "proxy.sock";

#[cfg(target_os = "linux")]
const SOCKET_PATH_MAX: usize = 107;

#[cfg(target_os = "linux")]
const SOCKET_DIR_PREFIX: &str = "blackshard-proxy-";

#[cfg(target_os = "linux")]
fn socket_dir(bases: &[std::path::PathBuf]) -> Result<std::path::PathBuf, String> {
    use std::os::unix::fs::{DirBuilderExt, MetadataExt};
    let name = format!("{SOCKET_DIR_PREFIX}{}-{}", std::process::id(), uuid::Uuid::new_v4().simple());
    let base = bases
        .iter()
        .find(|base| base.is_absolute() && base.is_dir() && base.join(&name).join(SOCKET_NAME).as_os_str().len() <= SOCKET_PATH_MAX)
        .ok_or_else(|| format!("no folder with a path short enough for the proxy socket among {bases:?}"))?;
    let dir = base.join(&name);
    std::fs::DirBuilder::new().mode(0o700).create(&dir).map_err(|e| e.to_string())?;
    let uid = std::fs::symlink_metadata(&dir).map_err(|e| e.to_string())?.uid();
    sweep_socket_dirs(base, uid);
    Ok(dir)
}

#[cfg(target_os = "linux")]
fn sweep_socket_dirs(base: &std::path::Path, uid: u32) {
    use std::os::unix::fs::MetadataExt;
    let Ok(entries) = std::fs::read_dir(base) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(pid) = name.to_str().and_then(|n| n.strip_prefix(SOCKET_DIR_PREFIX)).and_then(|rest| rest.split('-').next()).and_then(|p| p.parse::<u32>().ok()) else { continue };
        if pid == std::process::id() || std::path::Path::new("/proc").join(pid.to_string()).exists() {
            continue;
        }
        if entry.metadata().is_ok_and(|m| m.is_dir() && m.uid() == uid) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

#[cfg(target_os = "linux")]
async fn keep_unix(first: tokio::net::UnixListener, path: std::path::PathBuf) {
    let mut listener = Some(first);
    loop {
        let current = match listener.take() {
            Some(l) => l,
            None => {
                let _ = std::fs::remove_file(&path);
                match tokio::net::UnixListener::bind(&path) {
                    Ok(l) => l,
                    Err(_) => {
                        tokio::time::sleep(Duration::from_secs(1)).await;
                        continue;
                    }
                }
            }
        };
        let _ = tokio::spawn(async move {
            loop {
                match current.accept().await {
                    Ok((stream, _)) => {
                        tokio::spawn(handle(stream));
                    }
                    Err(e) if fatal(&e) => return,
                    Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
                }
            }
        })
        .await;
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

fn fatal(e: &std::io::Error) -> bool {
    !matches!(e.kind(), std::io::ErrorKind::ConnectionAborted | std::io::ErrorKind::ConnectionReset | std::io::ErrorKind::Interrupted | std::io::ErrorKind::WouldBlock)
}

pub enum Refusal {
    LocalNetwork,
    Unresolved,
    Protocol,
    Unreachable,
}

impl Refusal {
    fn status(&self) -> &'static str {
        match self {
            Refusal::LocalNetwork => "403 This address is blocked: local network",
            Refusal::Unresolved => "502 This address could not be resolved",
            Refusal::Protocol => "400 This protocol is not supported",
            Refusal::Unreachable => "502 This address could not be reached",
        }
    }

    pub fn text(&self) -> String {
        crate::i18n::t(match self {
            Refusal::LocalNetwork => "ai.workspace.blocked_local",
            Refusal::Unresolved => "ai.workspace.unresolved",
            Refusal::Protocol => "ai.workspace.unsupported",
            Refusal::Unreachable => "ai.workspace.unreachable",
        })
    }
}

async fn refuse<S: AsyncWrite + Unpin>(client: &mut S, why: Refusal) {
    let body = why.text();
    let reply = format!("HTTP/1.1 {}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", why.status(), body.len());
    let _ = client.write_all(reply.as_bytes()).await;
    let _ = client.shutdown().await;
}

pub struct Request {
    pub tunnel: bool,
    pub host: String,
    pub port: u16,
    pub head: Vec<u8>,
}

pub fn parse(head: &[u8]) -> Result<Request, Refusal> {
    let text = std::str::from_utf8(head).map_err(|_| Refusal::Protocol)?;
    let mut lines = text.split("\r\n");
    let first = lines.next().ok_or(Refusal::Protocol)?;
    let mut parts = first.split(' ');
    let (Some(method), Some(target), Some(version)) = (parts.next(), parts.next(), parts.next()) else { return Err(Refusal::Protocol) };
    if !version.starts_with("HTTP/1.") {
        return Err(Refusal::Protocol);
    }
    if method.eq_ignore_ascii_case("CONNECT") {
        let (host, port) = split_host(target, 443)?;
        return Ok(Request { tunnel: true, host, port, head: Vec::new() });
    }
    let url = url::Url::parse(target).map_err(|_| Refusal::Protocol)?;
    if url.scheme() != "http" {
        return Err(Refusal::Protocol);
    }
    let host = url.host_str().ok_or(Refusal::Protocol)?.trim_start_matches('[').trim_end_matches(']').to_string();
    let port = url.port_or_known_default().ok_or(Refusal::Protocol)?;
    let path = match url.query() {
        Some(q) => format!("{}?{q}", url.path()),
        None => url.path().to_string(),
    };
    let mut out = format!("{method} {path} {version}\r\n");
    for line in lines.filter(|l| !l.is_empty()) {
        let name = line.split(':').next().unwrap_or("").trim().to_ascii_lowercase();
        if ["proxy-connection", "proxy-authorization", "connection", "keep-alive"].contains(&name.as_str()) {
            continue;
        }
        out.push_str(line);
        out.push_str("\r\n");
    }
    out.push_str("Connection: close\r\n\r\n");
    Ok(Request { tunnel: false, host, port, head: out.into_bytes() })
}

fn split_host(target: &str, default: u16) -> Result<(String, u16), Refusal> {
    if let Some(rest) = target.strip_prefix('[') {
        let (host, tail) = rest.split_once(']').ok_or(Refusal::Protocol)?;
        let port = tail.strip_prefix(':').map(|p| p.parse().map_err(|_| Refusal::Protocol)).transpose()?.unwrap_or(default);
        return Ok((host.to_string(), port));
    }
    match target.rsplit_once(':') {
        Some((host, port)) if !host.contains(':') => Ok((host.to_string(), port.parse().map_err(|_| Refusal::Protocol)?)),
        _ => Ok((target.to_string(), default)),
    }
}

pub async fn resolve(host: &str, port: u16) -> Result<SocketAddr, Refusal> {
    let addrs: Vec<SocketAddr> = match host.parse::<IpAddr>() {
        Ok(ip) => vec![SocketAddr::new(ip, port)],
        Err(_) => {
            if host.is_empty() || host.eq_ignore_ascii_case("localhost") || host.to_ascii_lowercase().ends_with(".localhost") {
                return Err(Refusal::LocalNetwork);
            }
            tokio::time::timeout(RESOLVE_WAIT, tokio::net::lookup_host((host, port))).await.map_err(|_| Refusal::Unresolved)?.map_err(|_| Refusal::Unresolved)?.collect()
        }
    };
    if addrs.is_empty() {
        return Err(Refusal::Unresolved);
    }
    if addrs.iter().any(|a| !crate::tools::web::public_ip(a.ip())) {
        return Err(Refusal::LocalNetwork);
    }
    Ok(addrs[0])
}

async fn read_head<S: AsyncRead + Unpin>(client: &mut S) -> Option<(Vec<u8>, Vec<u8>)> {
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let read = async {
        loop {
            let n = client.read(&mut chunk).await.ok()?;
            if n == 0 {
                return None;
            }
            buf.extend_from_slice(&chunk[..n]);
            if let Some(end) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                let rest = buf.split_off(end + 4);
                return Some((buf, rest));
            }
            if buf.len() > MAX_HEAD {
                return None;
            }
        }
    };
    tokio::time::timeout(HEAD_WAIT, read).await.ok().flatten()
}

async fn handle<S: AsyncRead + AsyncWrite + Unpin>(mut client: S) {
    let Some((head, rest)) = read_head(&mut client).await else {
        refuse(&mut client, Refusal::Protocol).await;
        return;
    };
    let request = match parse(&head) {
        Ok(r) => r,
        Err(why) => return refuse(&mut client, why).await,
    };
    let addr = match resolve(&request.host, request.port).await {
        Ok(a) => a,
        Err(why) => return refuse(&mut client, why).await,
    };
    let Ok(Ok(mut server)) = tokio::time::timeout(CONNECT_WAIT, TcpStream::connect(addr)).await else {
        return refuse(&mut client, Refusal::Unreachable).await;
    };
    if request.tunnel {
        if client.write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n").await.is_err() {
            return;
        }
    } else if server.write_all(&request.head).await.is_err() {
        return;
    }
    if !rest.is_empty() && server.write_all(&rest).await.is_err() {
        return;
    }
    let _ = tokio::io::copy_bidirectional(&mut client, &mut server).await;
}

pub fn env(port: u16) -> Vec<(&'static str, String)> {
    let url = format!("http://127.0.0.1:{port}");
    let mut out: Vec<(&'static str, String)> = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy", "npm_config_proxy", "npm_config_https_proxy"].into_iter().map(|k| (k, url.clone())).collect();
    for key in ["NO_PROXY", "no_proxy"] {
        out.push((key, "localhost,127.0.0.1,::1".into()));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requests_are_read_as_tunnels_or_plain_http_and_anything_else_is_refused() {
        let tunnel = parse(b"CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n").ok().unwrap();
        assert!(tunnel.tunnel && tunnel.host == "example.com" && tunnel.port == 443);
        let v6 = parse(b"CONNECT [2606:4700::1111]:443 HTTP/1.1\r\n\r\n").ok().unwrap();
        assert_eq!((v6.host.as_str(), v6.port), ("2606:4700::1111", 443));
        let plain = parse(b"GET http://example.com/a?b=1 HTTP/1.1\r\nHost: example.com\r\nProxy-Connection: keep-alive\r\n\r\n").ok().unwrap();
        let head = String::from_utf8(plain.head).unwrap();
        assert!(!plain.tunnel && plain.port == 80 && head.starts_with("GET /a?b=1 HTTP/1.1\r\n") && head.contains("Host: example.com") && !head.contains("Proxy-Connection") && head.ends_with("Connection: close\r\n\r\n"), "{head}");
        for bad in [&b"\x05\x01\x00"[..], b"GET /relative HTTP/1.1\r\n\r\n", b"GET ftp://x/ HTTP/1.1\r\n\r\n", b"SSH-2.0-OpenSSH\r\n\r\n"] {
            assert!(matches!(parse(bad), Err(Refusal::Protocol)));
        }
    }

    #[cfg(target_os = "linux")]
    mod integration {
        use super::super::*;
        use std::os::unix::fs::PermissionsExt;

        #[test]
        fn the_socket_lives_in_a_short_private_folder_and_folders_of_ended_runs_are_swept() {
            let long = crate::testing::TempDir::new("proxy-long");
            let deep = long.join("x".repeat(120));
            std::fs::create_dir_all(&deep).unwrap();
            let dir = socket_dir(&[deep.clone(), std::path::PathBuf::from("/tmp")]).unwrap();
            let kept = std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
            let socket_len = dir.join(SOCKET_NAME).as_os_str().len();
            std::fs::remove_dir_all(&dir).unwrap();
            assert!(dir.starts_with("/tmp") && socket_len <= SOCKET_PATH_MAX, "a folder whose socket path would be too long is passed over: {dir:?}");
            assert_eq!(kept, 0o700, "only this user can reach the socket");
            assert!(socket_dir(&[deep]).is_err(), "no short folder is an error, not a bind failure later");

            let base = crate::testing::TempDir::new("proxy-sweep");
            let uid = std::os::unix::fs::MetadataExt::uid(&std::fs::metadata(base.path()).unwrap());
            let mine = format!("blackshard-proxy-{}-mine", std::process::id());
            for name in ["blackshard-proxy-4294000000", "blackshard-proxy-4294000001-abc", mine.as_str(), "blackshard-proxy-1-init", "other-4294000000"] {
                std::fs::create_dir(base.join(name)).unwrap();
            }
            sweep_socket_dirs(base.path(), uid);
            let mut left: Vec<String> = std::fs::read_dir(base.path()).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
            left.sort();
            assert_eq!(left, vec!["blackshard-proxy-1-init".to_string(), mine, "other-4294000000".to_string()]);
        }
    }

    #[tokio::test]
    async fn the_home_network_and_this_computer_are_never_reachable() {
        for host in ["127.0.0.1", "localhost", "10.0.0.1", "192.168.1.1", "172.16.0.1", "169.254.169.254", "100.100.100.100", "::1", "fe80::1", "fd00::1", "0.0.0.0", "printer.localhost"] {
            assert!(matches!(resolve(host, 80).await, Err(Refusal::LocalNetwork)), "{host}");
        }
        assert!(resolve("1.1.1.1", 443).await.is_ok());
    }
}
