#![allow(dead_code)]

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use engram_world_desktop::screen::{Asset, Assets};
use engram_world_desktop::server::{Failure, Place, Server};
use engram_world_server::log::Sink;
use engram_world_server::vault::Vault;

pub struct Fixed;

impl Vault for Fixed {
    fn master(&self) -> Result<Vec<u8>, String> {
        Ok(vec![42; 32])
    }
}

pub struct Quiet;

impl Sink for Quiet {
    fn line(&self, _: String) {}
}

pub struct Files(pub HashMap<String, (Vec<u8>, String)>);

impl Assets for Files {
    fn asset(&self, path: &str) -> Option<Asset> {
        let key = match path.trim_start_matches('/') {
            "" => "index.html",
            other => other,
        };
        self.0.get(key).map(|(bytes, mime)| Asset {
            bytes: bytes.clone(),
            mime: mime.clone(),
        })
    }
}

pub fn files() -> Files {
    let mut all = HashMap::new();
    all.insert(
        "index.html".to_string(),
        (b"<!doctype html><title>Engram World</title>".to_vec(), "text/html".to_string()),
    );
    all.insert("assets/main.js".to_string(), (b"export {};".to_vec(), "text/javascript".to_string()));
    Files(all)
}

pub fn free_port() -> u16 {
    TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port()
}

pub fn place(dir: &Path, port: u16, screen_port: Option<u16>) -> Place {
    Place {
        port,
        data: dir.to_path_buf(),
        screen_port,
    }
}

pub fn start(place: &Place) -> Result<Server, Failure> {
    Server::start(place, &Fixed, Arc::new(Quiet), |addr| {
        engram_world_desktop::screen::router(files(), addr, engram_world_desktop::screen::Media::default())
    })
}

pub fn bound(addr: SocketAddr) -> bool {
    TcpStream::connect_timeout(&addr, Duration::from_millis(500)).is_ok()
}

pub fn free(addr: SocketAddr) -> bool {
    TcpListener::bind(addr).is_ok()
}

pub struct Answer {
    pub status: u16,
    pub headers: HashMap<String, String>,
    pub body: String,
}

pub fn request(addr: SocketAddr, method: &str, path: &str, origin: Option<&str>) -> Answer {
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(2)).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
    let origin = origin.map(|o| format!("Origin: {o}\r\n")).unwrap_or_default();
    write!(
        stream,
        "{method} {path} HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n{origin}Content-Length: 0\r\n\r\n"
    )
    .unwrap();
    let mut raw = String::new();
    stream.read_to_string(&mut raw).unwrap();
    let (head, body) = raw.split_once("\r\n\r\n").unwrap_or((raw.as_str(), ""));
    let mut lines = head.lines();
    let status = lines.next().and_then(|l| l.split_whitespace().nth(1)).and_then(|s| s.parse().ok()).unwrap_or(0);
    let headers = lines
        .filter_map(|l| l.split_once(':'))
        .map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_string()))
        .collect();
    Answer {
        status,
        headers,
        body: body.to_string(),
    }
}
