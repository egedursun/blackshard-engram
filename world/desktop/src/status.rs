use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

use engram_world_server::app::App;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Status {
    pub open_worlds: usize,
    pub running_jobs: usize,
}

impl Status {
    pub fn of(app: &App) -> Status {
        let open_worlds = app.screened_worlds().into_iter().filter(|w| app.is_open(*w)).count();
        let running_jobs = app
            .db()
            .query_row("SELECT COUNT(*) FROM jobs WHERE status = 'running'", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0)
            .max(0) as usize;
        Status { open_worlds, running_jobs }
    }

    pub fn busy(&self) -> bool {
        self.running_jobs > 0
    }
}

pub fn is_engram_world(health: &str) -> bool {
    let Some(start) = health.find('{') else { return false };
    serde_json::from_str::<serde_json::Value>(&health[start..])
        .map(|v| v.get("hook_protocol").is_some() && v.get("database").is_some() && v.get("connections").is_some())
        .unwrap_or(false)
}

pub fn probe(addr: SocketAddr) -> bool {
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(800)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    if write!(stream, "GET /health HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n").is_err() {
        return false;
    }
    let mut raw = String::new();
    let _ = stream.take(64 * 1024).read_to_string(&mut raw);
    is_engram_world(&raw)
}
