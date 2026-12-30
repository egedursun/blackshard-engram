use std::net::{Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use axum::Router;
use engram_world_server::app::App;
use engram_world_server::log::Sink;
use engram_world_server::rules::{Rules, DATA_ENV, DB_FILE, LOOP_SETTLE_MS, RULES};
use engram_world_server::vault::Vault;
use engram_world_server::{db, http, startup};
use tokio::runtime::Runtime;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

use crate::awake::{Awake, REASON};
use crate::rules::{FLUSH_WAIT, SERVE_WAIT, TASK_WAIT};
use crate::status::Status;

pub const PORT_ENV: &str = "ENGRAM_WORLD_PORT";
pub const MIN_PORT: u16 = 1024;
const DEV_SUFFIX: &str = "-dev";

#[derive(Clone, Debug)]
pub struct Place {
    pub port: u16,
    pub data: PathBuf,
    pub screen_port: Option<u16>,
}

pub fn port_from(value: Option<&str>) -> Result<u16, Failure> {
    let Some(raw) = value.map(str::trim).filter(|v| !v.is_empty()) else {
        return Ok(RULES.listen_port);
    };
    match raw.parse::<u16>() {
        Ok(port) if port >= MIN_PORT => Ok(port),
        Ok(port) if port > 0 => Err(Failure::Privileged(port)),
        _ => Err(Failure::Port(raw.to_string())),
    }
}

impl Place {
    pub fn from_env(dev: bool, screen_port: Option<u16>) -> Result<Place, Failure> {
        let value = std::env::var_os(PORT_ENV).map(|v| v.to_string_lossy().into_owned());
        let port = port_from(value.as_deref())?;
        let mut data = db::data_dir();
        if dev && std::env::var_os(DATA_ENV).is_none() {
            let mut name = data.file_name().map(|n| n.to_os_string()).unwrap_or_default();
            name.push(DEV_SUFFIX);
            data.set_file_name(name);
        }
        Ok(Place { port, data, screen_port })
    }

    pub fn rules(&self, port: u16) -> Rules {
        Rules {
            dev_screen_port: self.screen_port.unwrap_or(port),
            ..RULES
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Failure {
    Port(String),
    Privileged(u16),
    Busy(u16),
    Listen(String),
    Storage(String),
    Newer { found: i64, known: i64 },
    Keychain(String),
    DiskFull,
    Denied(PathBuf),
    Damaged(PathBuf),
}

fn io_storage(error: &std::io::Error, data: &std::path::Path) -> Option<Failure> {
    use std::io::ErrorKind;
    if crate::updater::disk_full(error) {
        return Some(Failure::DiskFull);
    }
    matches!(error.kind(), ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem).then(|| Failure::Denied(data.to_path_buf()))
}

pub fn storage(error: &db::DbError, data: &std::path::Path) -> Failure {
    use rusqlite::ErrorCode;
    let known = match error {
        db::DbError::Newer { found, known } => Some(Failure::Newer { found: *found, known: *known }),
        db::DbError::Io(e) => io_storage(e, data),
        db::DbError::Sql(rusqlite::Error::SqliteFailure(failure, _)) => match failure.code {
            ErrorCode::DiskFull => Some(Failure::DiskFull),
            ErrorCode::ReadOnly | ErrorCode::PermissionDenied | ErrorCode::CannotOpen => Some(Failure::Denied(data.to_path_buf())),
            ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase => Some(Failure::Damaged(data.to_path_buf())),
            _ => None,
        },
        _ => None,
    };
    known.unwrap_or_else(|| Failure::Storage(error.to_string()))
}

impl Failure {
    pub fn detail(&self) -> Option<&str> {
        match self {
            Failure::Listen(d) | Failure::Storage(d) | Failure::Keychain(d) => Some(d),
            _ => None,
        }
    }
}

pub struct Server {
    addr: SocketAddr,
    stop: Option<oneshot::Sender<()>>,
    served: Option<JoinHandle<()>>,
    runtime: Option<Runtime>,
    awake: Option<Awake>,
    app: Option<Arc<App>>,
    db: PathBuf,
    log: Arc<dyn Sink>,
}

#[allow(deprecated)]
pub fn tls() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

impl Server {
    pub fn start(place: &Place, vault: &dyn Vault, log: Arc<dyn Sink>, screen: impl FnOnce(SocketAddr) -> Router) -> Result<Server, Failure> {
        tls();
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .thread_name("engram-world-server")
            .enable_all()
            .build()
            .map_err(|e| Failure::Listen(e.to_string()))?;
        let host: Ipv4Addr = RULES.listen_host.parse().unwrap_or(Ipv4Addr::LOCALHOST);
        let listener = runtime
            .block_on(tokio::net::TcpListener::bind((host, place.port)))
            .map_err(|e| match e.kind() {
                std::io::ErrorKind::AddrInUse => Failure::Busy(place.port),
                _ => Failure::Listen(e.to_string()),
            })?;
        let addr = listener.local_addr().map_err(|e| Failure::Listen(e.to_string()))?;
        startup::mark(startup::Mark::Bind);
        let path = place.data.join(DB_FILE);
        let conn = startup::span(startup::Span::DbOpen, || db::open(&path)).map_err(|e| storage(&e, &place.data))?;
        let app = App::new(conn, vault, place.rules(addr.port()), Arc::clone(&log)).map_err(Failure::Keychain)?;
        startup::mark(startup::Mark::App);
        let kept = Arc::clone(&app);
        let (stop, stopped) = oneshot::channel::<()>();
        let screen = screen(addr);
        let (addr, served) = runtime
            .block_on(http::serve_until(app, listener, screen, async move {
                let _ = stopped.await;
            }))
            .map_err(|e| Failure::Listen(e.to_string()))?;
        Ok(Server {
            addr,
            stop: Some(stop),
            served: Some(served),
            runtime: Some(runtime),
            awake: Awake::begin(REASON),
            app: Some(kept),
            db: path,
            log,
        })
    }

    pub fn addr(&self) -> SocketAddr {
        self.addr
    }

    pub fn url(&self) -> String {
        format!("http://{}/", self.addr)
    }

    pub fn running(&self) -> bool {
        self.runtime.is_some()
    }

    pub fn status(&self) -> Option<Status> {
        self.app.as_deref().map(Status::of)
    }

    pub fn app(&self) -> Option<Arc<App>> {
        self.app.clone()
    }

    pub fn awake(&self) -> bool {
        self.awake.is_some()
    }

    pub fn stop(&mut self) {
        self.awake = None;
        if let Some(app) = self.app.take() {
            app.stop_background();
            app.life_shutdown();
            if let Some(runtime) = &self.runtime {
                runtime.block_on(app.settle_background(std::time::Duration::from_millis(LOOP_SETTLE_MS)));
            }
        }
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
        let Some(runtime) = self.runtime.take() else { return };
        if let Some(served) = self.served.take() {
            let _ = runtime.block_on(async { tokio::time::timeout(SERVE_WAIT, served).await });
        }
        runtime.shutdown_timeout(TASK_WAIT);
        let flushed = flush(&self.db);
        self.log.line(crate::logs::line_with("server_stopped", &[("flushed", flushed.into())]));
    }
}

pub fn flush(path: &std::path::Path) -> bool {
    let Ok(conn) = rusqlite::Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX) else {
        return false;
    };
    if conn.busy_timeout(FLUSH_WAIT).is_err() {
        return false;
    }
    conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |r| r.get::<_, i64>(0))
        .map(|busy| busy == 0)
        .unwrap_or(false)
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop();
    }
}

#[derive(Default)]
pub struct Running(Mutex<Option<Server>>);

impl Running {
    pub fn new(server: Server) -> Running {
        Running(Mutex::new(Some(server)))
    }

    pub fn addr(&self) -> Option<SocketAddr> {
        self.lock().as_ref().map(Server::addr)
    }

    pub fn status(&self) -> Option<Status> {
        self.lock().as_ref().and_then(Server::status)
    }

    pub fn app(&self) -> Option<Arc<App>> {
        self.lock().as_ref().and_then(Server::app)
    }

    pub fn stop(&self) {
        let taken = self.lock().take();
        if let Some(mut server) = taken {
            server.stop();
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Option<Server>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}
