use std::net::{Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use engram_world_server::app::App;
use engram_world_server::log::Sink;
use engram_world_server::rules::{Rules, DATA_ENV, DB_FILE, RULES};
use engram_world_server::vault::Vault;
use engram_world_server::{db, http};
use tokio::runtime::Runtime;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

pub const PORT_ENV: &str = "ENGRAM_WORLD_PORT";
const DEV_SUFFIX: &str = "-dev";
const SERVE_WAIT: Duration = Duration::from_secs(2);
const TASK_WAIT: Duration = Duration::from_secs(1);

#[derive(Clone, Debug)]
pub struct Place {
    pub port: u16,
    pub data: PathBuf,
    pub screen_port: Option<u16>,
}

impl Place {
    pub fn from_env(dev: bool, screen_port: Option<u16>) -> Place {
        let port = std::env::var(PORT_ENV).ok().and_then(|p| p.trim().parse().ok()).unwrap_or(RULES.listen_port);
        let mut data = db::data_dir();
        if dev && std::env::var_os(DATA_ENV).is_none() {
            let mut name = data.file_name().map(|n| n.to_os_string()).unwrap_or_default();
            name.push(DEV_SUFFIX);
            data.set_file_name(name);
        }
        Place { port, data, screen_port }
    }

    pub fn rules(&self, port: u16) -> Rules {
        Rules {
            dev_screen_port: self.screen_port.unwrap_or(port),
            ..RULES
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Failure {
    Busy(u16),
    Listen(String),
    Storage(String),
    Keychain(String),
}

pub struct Server {
    addr: SocketAddr,
    stop: Option<oneshot::Sender<()>>,
    served: Option<JoinHandle<()>>,
    runtime: Option<Runtime>,
}

impl Server {
    pub fn start(place: &Place, vault: &dyn Vault, log: Arc<dyn Sink>, screen: impl FnOnce(SocketAddr) -> Router) -> Result<Server, Failure> {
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
        let conn = db::open(&place.data.join(DB_FILE)).map_err(|e| Failure::Storage(e.to_string()))?;
        let app = App::new(conn, vault, place.rules(addr.port()), log).map_err(Failure::Keychain)?;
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

    pub fn stop(&mut self) {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
        let Some(runtime) = self.runtime.take() else { return };
        if let Some(served) = self.served.take() {
            let _ = runtime.block_on(async { tokio::time::timeout(SERVE_WAIT, served).await });
        }
        runtime.shutdown_timeout(TASK_WAIT);
    }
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
