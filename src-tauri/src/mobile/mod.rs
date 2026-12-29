pub mod addrs;
mod circuit;
#[cfg(test)]
mod dual_stack_tests;
#[cfg(debug_assertions)]
pub mod devtunnel;
pub mod dispatch;
pub mod firewall;
mod inbound;
pub mod managed;
pub mod push;
pub mod secrets;
mod session;
pub mod ticket;
pub mod wire;

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock};

use futures_util::StreamExt;
use libp2p::core::muxing::StreamMuxerBox;
use libp2p::multiaddr::Protocol;
use libp2p::swarm::SwarmEvent;
use libp2p::{identity, noise, tcp, yamux, Multiaddr, PeerId, Transport};
use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::state::AppState;
pub use secrets::{Device, Mode, Secrets, Store};

pub const CHANGED_EVENT: &str = "mobile://changed";
const FAREWELL_SECS: u64 = 3;

pub trait Duplex: futures_util::AsyncRead + futures_util::AsyncWrite + Unpin + Send {}

impl<T: futures_util::AsyncRead + futures_util::AsyncWrite + Unpin + Send> Duplex for T {}

pub type Pipe = Box<dyn Duplex>;

#[allow(unreachable_code)]
mod combined {
    use libp2p::relay;
    use libp2p::swarm::NetworkBehaviour;

    #[derive(NetworkBehaviour)]
    pub struct Behaviour {
        pub inbound: super::inbound::Behaviour,
        pub relay: relay::client::Behaviour,
    }
}

use combined::Behaviour;
const STAGING: &str = "mobile-staging";

pub(crate) enum Order {
    Disconnect(PeerId),
    Stop,
}

struct Node {
    peer: PeerId,
    certhash: Arc<Mutex<Option<String>>>,
    port: u16,
    secrets: Arc<Mutex<Secrets>>,
    store: Store,
    connected: Arc<Mutex<HashSet<PeerId>>>,
    orders: tokio::sync::mpsc::UnboundedSender<Order>,
    managed: managed::Shared,
}

struct Pairing {
    token: String,
}

#[derive(Default)]
struct Inner {
    nodes: HashMap<String, Node>,
    pairing: HashMap<String, Pairing>,
}

static INNER: OnceLock<Mutex<Inner>> = OnceLock::new();
static APP: OnceLock<AppHandle> = OnceLock::new();

fn inner() -> &'static Mutex<Inner> {
    INNER.get_or_init(|| Mutex::new(Inner::default()))
}

fn app() -> Option<&'static AppHandle> {
    APP.get()
}

pub(crate) fn changed() {
    if let Some(app) = app() {
        crate::alerts::emit_desktop(app, CHANGED_EVENT, ());
    }
}

pub struct Delivery {
    pub profile: Option<String>,
    pub everyone: bool,
    pub event: String,
    pub json: String,
}

impl Delivery {
    pub fn for_profile(&self, profile: &str) -> bool {
        self.everyone || self.profile.as_deref() == Some(profile)
    }
}

static HUB: OnceLock<tokio::sync::broadcast::Sender<Arc<Delivery>>> = OnceLock::new();

fn send<S: Serialize>(profile: Option<&str>, everyone: bool, event: &str, payload: &S) {
    let Some(hub) = HUB.get() else { return };
    if hub.receiver_count() == 0 {
        return;
    }
    let Ok(json) = serde_json::to_string(payload) else { return };
    let _ = hub.send(Arc::new(Delivery { profile: profile.map(str::to_string), everyone, event: event.to_string(), json }));
}

pub fn forward<S: Serialize>(profile: Option<&str>, event: &str, payload: &S) {
    send(profile, false, event, payload);
}

pub fn forward_everyone<S: Serialize>(event: &str, payload: &S) {
    send(None, true, event, payload);
}

pub(crate) fn deliveries() -> tokio::sync::broadcast::Receiver<Arc<Delivery>> {
    HUB.get_or_init(|| tokio::sync::broadcast::channel(4096).0).subscribe()
}

pub fn paired_any() -> bool {
    inner().lock().nodes.values().any(|node| !node.secrets.lock().devices.is_empty())
}

#[cfg(test)]
fn paired(profile: &str) -> bool {
    inner().lock().nodes.get(profile).is_some_and(|node| !node.secrets.lock().devices.is_empty())
}

pub fn staging_dir(state: &AppState, profile: &str) -> std::path::PathBuf {
    state.users_root.join(profile).join(STAGING)
}

pub fn outgoing(state: &AppState, profile: &str, name: &str) -> AppResult<std::path::PathBuf> {
    let safe: String = name.chars().map(|c| if c.is_control() || matches!(c, '/' | '\\' | ':') { ' ' } else { c }).collect();
    let safe = safe.trim();
    let dir = staging_dir(state, profile).join("out").join(uuid::Uuid::new_v4().simple().to_string());
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join(if safe.is_empty() { "file" } else { safe }))
}

fn new_secrets() -> AppResult<Secrets> {
    let key = identity::Keypair::generate_ed25519().to_protobuf_encoding().map_err(|e| AppError::Internal(e.to_string()))?;
    let cert = libp2p_webrtc::tokio::Certificate::generate(&mut rand::rng()).map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(Secrets { key, cert: cert.serialize_pem(), port: free_port(None), mode: Mode::Local, vapid: push::new_key(), devices: Vec::new() })
}

fn free_port(wanted: Option<u16>) -> u16 {
    if let Some(port) = wanted.filter(|p| *p != 0) {
        let v4 = std::net::UdpSocket::bind(("0.0.0.0", port)).is_ok();
        let v6 = std::net::UdpSocket::bind(("::", port)).is_ok();
        if v4 && v6 {
            return port;
        }
    }
    std::net::UdpSocket::bind(("0.0.0.0", 0)).and_then(|s| s.local_addr()).map(|a| a.port()).unwrap_or(0)
}

pub fn start(app: AppHandle) {
    let _ = APP.set(app.clone());
    let Some(state) = app.try_state::<AppState>() else { return };
    let Ok(list) = state.list_profiles() else { return };
    for profile in list {
        if let Ok(Some(secrets)) = secrets::before_unlock(&state, &profile.id) {
            if !secrets.devices.is_empty() {
                let _ = launch(&state, &profile.id, secrets, Store::Keychain);
            }
        }
    }
}

pub fn profile_opened(profile: &str) {
    if let Some(wake) = inner().lock().nodes.get(profile).map(|node| Arc::clone(&node.managed.wake)) {
        wake.notify_one();
        changed();
        return;
    }
    let Some(state) = app().and_then(|app| app.try_state::<AppState>()) else { return };
    if let Ok(Some((secrets, store))) = secrets::load(&state, profile) {
        if !secrets.devices.is_empty() {
            let _ = launch(&state, profile, secrets, store);
        }
    }
    changed();
}

pub fn profile_closed(_profile: &str) {
    changed();
}

fn halt(node: Node) {
    let _ = node.orders.send(Order::Stop);
    managed::close_all(&node.managed.connections);
    node.managed.wake.notify_one();
}

fn stop(profile: &str) {
    let node = inner().lock().nodes.remove(profile);
    if let Some(node) = node {
        halt(node);
    }
}

pub(crate) fn ensure(state: &AppState, profile: &str) -> AppResult<()> {
    if inner().lock().nodes.contains_key(profile) {
        return Ok(());
    }
    let (secrets, store) = match secrets::load(state, profile)? {
        Some(found) => found,
        None => {
            let fresh = new_secrets()?;
            let store = secrets::save(state, profile, &fresh)?;
            (fresh, store)
        }
    };
    launch(state, profile, secrets, store)
}

pub(crate) fn build(key: identity::Keypair, cert: libp2p_webrtc::tokio::Certificate, arrivals: tokio::sync::mpsc::UnboundedSender<inbound::Arrival>) -> AppResult<libp2p::Swarm<Behaviour>> {
    let swarm = libp2p::SwarmBuilder::with_existing_identity(key)
        .with_tokio()
        .with_tcp(tcp::Config::default(), noise::Config::new, yamux::Config::default)
        .map_err(|e| AppError::Internal(e.to_string()))?
        .with_other_transport(|k| -> Result<_, Box<dyn std::error::Error + Send + Sync>> {
            let webrtc = libp2p_webrtc::tokio::Transport::new(k.clone(), cert).map(|(p, c), _| (p, StreamMuxerBox::new(c)));
            #[cfg(debug_assertions)]
            let webrtc = {
                let websocket = libp2p::websocket::Config::new(tcp::tokio::Transport::new(tcp::Config::default()))
                    .upgrade(libp2p::core::upgrade::Version::V1)
                    .authenticate(noise::Config::new(k)?)
                    .multiplex(yamux::Config::default())
                    .map(|(p, c), _| (p, StreamMuxerBox::new(c)));
                webrtc.or_transport(websocket).map(|either, _| match either {
                    futures_util::future::Either::Left(out) | futures_util::future::Either::Right(out) => out,
                })
            };
            Ok(webrtc)
        })
        .map_err(|e| AppError::Internal(e.to_string()))?
        .with_relay_client(noise::Config::new, yamux::Config::default)
        .map_err(|e| AppError::Internal(e.to_string()))?
        .with_behaviour(|_, relay| Behaviour { inbound: inbound::Behaviour::new(arrivals), relay })
        .unwrap_or_else(|never| match never {})
        .with_swarm_config(|c| c.with_idle_connection_timeout(std::time::Duration::from_secs(120)).with_max_negotiating_inbound_streams(1024))
        .build();
    Ok(swarm)
}

pub(crate) fn listen_direct(swarm: &mut libp2p::Swarm<Behaviour>, port: u16) -> Vec<String> {
    let mut failed = Vec::new();
    for listen in [format!("/ip4/0.0.0.0/udp/{port}/webrtc-direct"), format!("/ip6/::/udp/{port}/webrtc-direct")] {
        match listen.parse::<Multiaddr>() {
            Ok(addr) => {
                if let Err(error) = swarm.listen_on(addr) {
                    failed.push(format!("{listen}: {error:?}"));
                }
            }
            Err(error) => failed.push(format!("{listen}: {error}")),
        }
    }
    failed
}

fn launch(state: &AppState, profile: &str, mut secrets: Secrets, store: Store) -> AppResult<()> {
    secrets::untrust_revoked(&*state.registry_conn()?, profile, &mut secrets)?;
    let key = identity::Keypair::from_protobuf_encoding(&secrets.key).map_err(|e| AppError::Internal(e.to_string()))?;
    let cert = libp2p_webrtc::tokio::Certificate::from_pem(&secrets.cert).map_err(|e| AppError::Internal(e.to_string()))?;
    let port = free_port(Some(secrets.port));
    if port != secrets.port || secrets.vapid.is_empty() {
        secrets.port = port;
        if secrets.vapid.is_empty() {
            secrets.vapid = push::new_key();
        }
        secrets::save(state, profile, &secrets)?;
    }
    let peer = key.public().to_peer_id();
    let identity = key.clone();
    let (arrivals, mut incoming) = tokio::sync::mpsc::unbounded_channel();
    let mut swarm = build(key, cert, arrivals)?;
    for failure in listen_direct(&mut swarm, port) {
        eprintln!("phones cannot reach this desktop on {failure}");
    }
    #[cfg(debug_assertions)]
    if let Ok(addr) = format!("/ip4/127.0.0.1/tcp/{port}/ws").parse::<Multiaddr>() {
        if swarm.listen_on(addr).is_ok() && !cfg!(test) {
            devtunnel::remember(profile, port);
            devtunnel::ensure(port);
        }
    }
    let (orders, orders_rx) = tokio::sync::mpsc::unbounded_channel();
    let node = Node {
        peer,
        certhash: Arc::new(Mutex::new(None)),
        port,
        secrets: Arc::new(Mutex::new(secrets)),
        store,
        connected: Arc::new(Mutex::new(HashSet::new())),
        orders,
        managed: managed::Shared::default(),
    };
    let shared_managed = node.managed.clone();
    let (relay_orders, relay_rx) = tokio::sync::mpsc::unbounded_channel();
    let certhash = Arc::clone(&node.certhash);
    let connected = Arc::clone(&node.connected);
    let shared = Arc::clone(&node.secrets);
    inner().lock().nodes.insert(profile.to_string(), node);
    let _ = std::fs::remove_dir_all(staging_dir(state, profile));
    let owner = profile.to_string();
    let state_for_streams = state.clone();
    let streams_owner = owner.clone();
    let signaling = shared_managed.clone();
    tauri::async_runtime::spawn(async move {
        while let Some((remote, stream, relayed)) = incoming.recv().await {
            if relayed {
                if managed::accepts(&streams_owner, &remote) {
                    tauri::async_runtime::spawn(managed::answer(state_for_streams.clone(), streams_owner.clone(), remote, stream, signaling.clone()));
                }
                continue;
            }
            tauri::async_runtime::spawn(session::serve(state_for_streams.clone(), streams_owner.clone(), remote, Box::new(stream)));
        }
    });
    let circuit = circuit::Circuit::new(Arc::clone(&shared_managed.link), Arc::clone(&shared_managed.lost));
    tauri::async_runtime::spawn(managed::run(state.clone(), owner.clone(), identity, shared_managed, relay_orders));
    let state = state.clone();
    tauri::async_runtime::spawn(drive(swarm, orders_rx, relay_rx, circuit, move |event| match event {
        SwarmEvent::NewListenAddr { address, .. } => {
            if let Some(hash) = address.iter().find_map(|p| match p { Protocol::Certhash(h) => Some(h), _ => None }) {
                let text = Protocol::Certhash(hash).to_string();
                *certhash.lock() = text.strip_prefix("/certhash/").map(str::to_string);
            }
        }
        SwarmEvent::ConnectionEstablished { peer_id, .. } => {
            connected.lock().insert(*peer_id);
            seen(&state, &owner, &shared, peer_id);
            changed();
        }
        SwarmEvent::ConnectionClosed { peer_id, num_established: 0, .. } => {
            connected.lock().remove(peer_id);
            seen(&state, &owner, &shared, peer_id);
            let _ = std::fs::remove_dir_all(staging_dir(&state, &owner).join(peer_id.to_string()));
            changed();
        }
        _ => {}
    }));
    crate::desktop::awake::nudge();
    Ok(())
}

type Event = SwarmEvent<combined::BehaviourEvent>;

async fn drive(mut swarm: libp2p::Swarm<Behaviour>, mut orders_rx: tokio::sync::mpsc::UnboundedReceiver<Order>, mut relay_rx: tokio::sync::mpsc::UnboundedReceiver<managed::Relay>, mut circuit: circuit::Circuit, mut observe: impl FnMut(&Event) + Send) {
    loop {
        let due = circuit.due();
        tokio::select! {
            order = orders_rx.recv() => match order {
                Some(Order::Disconnect(remote)) => { let _ = swarm.disconnect_peer_id(remote); }
                Some(Order::Stop) | None => break,
            },
            order = relay_rx.recv() => match order {
                Some(managed::Relay::Listen(addrs)) => circuit.listen(&mut swarm, addrs),
                Some(managed::Relay::Stop) => circuit.stop(&mut swarm),
                None => {}
            },
            _ = async { match due { Some(at) => tokio::time::sleep_until(at).await, None => std::future::pending().await } } => circuit.attempt(&mut swarm),
            event = swarm.select_next_some() => {
                circuit.on_event(&mut swarm, &event);
                observe(&event);
            }
        }
    }
}

fn seen(state: &AppState, profile: &str, shared: &Arc<Mutex<Secrets>>, peer: &PeerId) {
    if !inner().lock().nodes.get(profile).is_some_and(|node| Arc::ptr_eq(&node.secrets, shared)) {
        return;
    }
    let id = peer.to_string();
    let snapshot = {
        let mut secrets = shared.lock();
        let Some(device) = secrets.devices.iter_mut().find(|d| d.id == id) else { return };
        device.last_seen = Some(crate::commands::now_ms());
        secrets.clone()
    };
    let _ = secrets::save(state, profile, &snapshot);
}

pub(crate) fn seen_now(state: &AppState, profile: &str, peer: &PeerId) {
    let shared = inner().lock().nodes.get(profile).map(|node| Arc::clone(&node.secrets));
    if let Some(shared) = shared {
        seen(state, profile, &shared, peer);
    }
}

pub(crate) fn route_of(profile: &str) -> Option<managed::Route> {
    inner().lock().nodes.get(profile).and_then(|node| node.managed.route.lock().clone())
}

pub(crate) fn device_of(profile: &str, peer: &PeerId) -> Option<Device> {
    let id = peer.to_string();
    inner().lock().nodes.get(profile).and_then(|node| node.secrets.lock().devices.iter().find(|d| d.id == id).cloned())
}

pub(crate) fn store_of(profile: &str) -> Option<Store> {
    inner().lock().nodes.get(profile).map(|node| node.store)
}

pub(crate) fn vapid_of(profile: &str) -> Option<String> {
    inner().lock().nodes.get(profile).and_then(|node| push::public_key(&node.secrets.lock().vapid).ok())
}

pub fn notify(profile: &str, title: &str, body: &str, page: &str) {
    let targets: Vec<(String, secrets::Push)> = {
        let guard = inner().lock();
        let Some(node) = guard.nodes.get(profile) else { return };
        let secrets = node.secrets.lock();
        secrets.devices.iter().filter(|d| d.trusted).filter_map(|d| d.push.clone().map(|p| (d.id.clone(), p))).collect()
    };
    if targets.is_empty() {
        return;
    }
    let Some(private) = inner().lock().nodes.get(profile).map(|node| node.secrets.lock().vapid.clone()) else { return };
    let payload = serde_json::json!({ "title": title, "body": body, "page": page });
    let owner = profile.to_string();
    tauri::async_runtime::spawn(async move {
        for (device, target) in targets {
            if let Ok(push::Sent::Gone) = push::send(&private, &target, &payload, crate::commands::now_ms()).await {
                if let Some(state) = app().and_then(|app| app.try_state::<AppState>()) {
                    crate::noted::kept("mobile_push_gone", update_device(&state, &owner, &device, |d| d.push = None));
                }
            }
        }
    });
}

#[cfg(debug_assertions)]
pub(crate) fn dev_tunnel(port: u16) -> Option<String> {
    devtunnel::host(port)
}

#[cfg(not(debug_assertions))]
pub(crate) fn dev_tunnel(_port: u16) -> Option<String> {
    None
}

fn revoke(state: &AppState, profile: &str, id: &str) {
    crate::noted::kept("mobile_revoke", state.registry_conn().and_then(|conn| crate::profiles::revoke_mobile(&conn, profile, id)));
    let trusted = inner().lock().nodes.get(profile).is_some_and(|node| node.secrets.lock().devices.iter().any(|d| d.id == id && d.trusted));
    if trusted {
        crate::noted::kept("mobile_untrust", update_device(state, profile, id, |device| device.trusted = false));
    }
}

pub(crate) fn claim(state: &AppState, profile: &str, peer: &PeerId) {
    let id = peer.to_string();
    for other in state.list_profiles().unwrap_or_default().into_iter().filter(|p| p.id != profile) {
        revoke(state, &other.id, &id);
    }
}

pub(crate) fn trust(state: &AppState, profile: &str, peer: &PeerId, trusted: bool) {
    let id = peer.to_string();
    if !trusted {
        revoke(state, profile, &id);
        return;
    }
    claim(state, profile, peer);
    crate::noted::kept("mobile_restore", state.registry_conn().and_then(|conn| crate::profiles::restore_mobile(&conn, profile, &id)));
    if device_of(profile, peer).is_some_and(|d| !d.trusted) {
        crate::noted::kept("mobile_trust", update_device(state, profile, &id, |device| device.trusted = true));
    }
}

pub(crate) fn is_trusted(profile: &str, peer: &PeerId) -> bool {
    device_of(profile, peer).is_some_and(|d| d.trusted)
}

pub(crate) fn identity_of(profile: &str) -> Option<(String, String)> {
    let guard = inner().lock();
    let node = guard.nodes.get(profile)?;
    let certhash = node.certhash.lock().clone()?;
    Some((node.peer.to_string(), certhash))
}

pub(crate) fn port_of(profile: &str) -> Option<u16> {
    inner().lock().nodes.get(profile).map(|node| node.port)
}

pub(crate) fn mode_of(profile: &str) -> Mode {
    inner().lock().nodes.get(profile).map(|node| node.secrets.lock().mode).unwrap_or_default()
}

pub(crate) fn take_pairing(profile: &str, token: &str) -> bool {
    let mut guard = inner().lock();
    let matches = guard.pairing.get(profile).is_some_and(|p| !p.token.is_empty() && constant_eq(p.token.as_bytes(), token.as_bytes()));
    if matches {
        guard.pairing.remove(profile);
    }
    matches
}

fn constant_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub(crate) fn add_device(state: &AppState, profile: &str, device: Device) -> AppResult<()> {
    let snapshot = {
        let guard = inner().lock();
        let node = guard.nodes.get(profile).ok_or_else(|| AppError::Validation(crate::t!("core.mobile.not_running")))?;
        let mut secrets = node.secrets.lock();
        match secrets.devices.iter_mut().find(|d| d.id == device.id) {
            Some(slot) => *slot = device,
            None => secrets.devices.push(device),
        }
        secrets.clone()
    };
    secrets::save(state, profile, &snapshot)?;
    changed();
    crate::desktop::awake::nudge();
    Ok(())
}

pub(crate) fn update_device(state: &AppState, profile: &str, id: &str, change: impl FnOnce(&mut Device)) -> AppResult<()> {
    let snapshot = {
        let guard = inner().lock();
        let Some(node) = guard.nodes.get(profile) else { return Ok(()) };
        let mut secrets = node.secrets.lock();
        let Some(device) = secrets.devices.iter_mut().find(|d| d.id == id) else { return Ok(()) };
        change(device);
        secrets.clone()
    };
    secrets::save(state, profile, &snapshot)?;
    Ok(())
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DeviceView {
    pub id: String,
    pub name: String,
    pub paired_at: i64,
    pub last_seen: Option<i64>,
    pub connected: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub devices: Vec<DeviceView>,
    pub mode: Mode,
    pub keychain: bool,
    pub managed: managed::Managed,
    pub tunnel: Option<String>,
}

pub fn overview(state: &AppState, profile: &str) -> AppResult<Overview> {
    let guard = inner().lock();
    if let Some(node) = guard.nodes.get(profile) {
        let secrets = node.secrets.lock();
        let connected = node.connected.lock();
        let over_managed = node.managed.connections.lock();
        let devices = secrets
            .devices
            .iter()
            .map(|d| DeviceView { id: d.id.clone(), name: d.name.clone(), paired_at: d.paired_at, last_seen: d.last_seen, connected: d.id.parse::<PeerId>().is_ok_and(|p| connected.contains(&p) || over_managed.contains_key(&p)) })
            .collect();
        return Ok(Overview { devices, mode: secrets.mode, keychain: node.store == Store::Keychain, managed: node.managed.state(), tunnel: dev_tunnel(node.port) });
    }
    drop(guard);
    let stored = secrets::load(state, profile)?;
    let (devices, mode, keychain) = match stored {
        Some((secrets, store)) => (
            secrets.devices.into_iter().map(|d| DeviceView { id: d.id, name: d.name, paired_at: d.paired_at, last_seen: d.last_seen, connected: false }).collect(),
            secrets.mode,
            store == Store::Keychain,
        ),
        None => (Vec::new(), Mode::default(), true),
    };
    Ok(Overview { devices, mode, keychain, managed: managed::Managed::Off, tunnel: None })
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Invitation {
    pub url: String,
    pub svg: String,
}

pub const PWA_URL: &str = match option_env!("BLACKSHARD_MOBILE_URL") {
    Some(url) => url,
    None => "https://egedursun.github.io/blackshard-engram/m/",
};

pub async fn invite(state: &AppState, profile: &str, name: &str, mode: Mode) -> AppResult<Invitation> {
    ensure(state, profile)?;
    set_mode(state, profile, mode)?;
    let secret = {
        let mut bytes = vec![0u8; usize::try_from(crate::rules::LOCAL.mobile_token_bytes).unwrap_or_default()];
        rand::Rng::fill_bytes(&mut rand::rng(), &mut bytes);
        bytes
    };
    let token = base64::Engine::encode(&base64::engine::general_purpose::URL_SAFE_NO_PAD, &secret);
    inner().lock().pairing.insert(profile.to_string(), Pairing { token });
    let mut waited = 0;
    let (peer, port, certhash) = loop {
        let found = {
            let guard = inner().lock();
            guard.nodes.get(profile).map(|node| (node.peer, node.port, node.certhash.lock().clone()))
        };
        match found {
            Some((peer, port, Some(hash))) => break (peer, port, hash),
            _ if waited < 50 => {
                waited += 1;
                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            }
            _ => return Err(AppError::Internal(crate::t!("core.mobile.not_running"))),
        }
    };
    let route = if mode == Mode::Managed { managed_route(profile).await } else { None };
    let ticket = ticket::Ticket {
        peer: ticket::peer_bytes(&peer),
        certhash: ticket::certhash_bytes(&certhash).ok_or_else(|| AppError::Internal(crate::t!("core.mobile.not_running")))?,
        port,
        token: secret,
        ips: addrs::all().into_iter().chain([std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST)]).collect(),
        managed: mode == Mode::Managed,
        relays: route.as_ref().and_then(|r| r.relay.first()).and_then(|r| ticket::relay_bytes(r)).into_iter().collect(),
        stun: route.as_ref().map(|r| r.stun.clone()).unwrap_or_default(),
        collective: route.map(|r| r.collective),
        tunnel: dev_tunnel(port),
    };
    let code = if crate::rules::LOCAL.mobile_compact_code != 0 { ticket::encode(&ticket)? } else { ticket::legacy(&ticket, profile, name)? };
    let url = format!("{PWA_URL}#{code}");
    let svg = qr_svg(&url)?;
    Ok(Invitation { url, svg })
}

async fn managed_route(profile: &str) -> Option<managed::Route> {
    for _ in 0..50 {
        let shared = inner().lock().nodes.get(profile).map(|node| node.managed.clone())?;
        let status = *shared.status.lock();
        let route = shared.route.lock().clone();
        if status != managed::Managed::Connecting && status != managed::Managed::Off {
            return route;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    None
}

pub const QR_LEVEL: qrcode::EcLevel = qrcode::EcLevel::L;

pub fn qr_svg(url: &str) -> AppResult<String> {
    Ok(qrcode::QrCode::with_error_correction_level(url.as_bytes(), QR_LEVEL)
        .map_err(|e| AppError::Internal(e.to_string()))?
        .render::<qrcode::render::svg::Color>()
        .quiet_zone(true)
        .module_dimensions(1, 1)
        .dark_color(qrcode::render::svg::Color("#000000"))
        .light_color(qrcode::render::svg::Color("#ffffff"))
        .build())
}

pub fn inviting(profile: &str) -> bool {
    inner().lock().pairing.contains_key(profile)
}

pub fn cancel_invite(profile: &str) {
    inner().lock().pairing.remove(profile);
    let idle = inner().lock().nodes.get(profile).is_some_and(|node| node.secrets.lock().devices.is_empty());
    if idle {
        stop(profile);
    }
}

pub fn set_mode(state: &AppState, profile: &str, mode: Mode) -> AppResult<()> {
    let snapshot = {
        let guard = inner().lock();
        let Some(node) = guard.nodes.get(profile) else { return Ok(()) };
        let mut secrets = node.secrets.lock();
        if secrets.mode == mode {
            return Ok(());
        }
        secrets.mode = mode;
        node.managed.wake.notify_one();
        secrets.clone()
    };
    secrets::save(state, profile, &snapshot)?;
    changed();
    Ok(())
}

pub fn unpair(state: &AppState, profile: &str, id: &str) -> AppResult<()> {
    crate::profiles::revoke_mobile(&*state.registry_conn()?, profile, id)?;
    let (snapshot, peer, empty) = {
        let guard = inner().lock();
        let node = guard.nodes.get(profile).ok_or_else(|| AppError::Validation(crate::t!("core.mobile.not_running")))?;
        let mut secrets = node.secrets.lock();
        secrets.devices.retain(|d| d.id != id);
        let peer = id.parse::<PeerId>().ok();
        if let Some(peer) = peer {
            let _ = node.orders.send(Order::Disconnect(peer));
            managed::close(&node.managed.connections, &peer);
        }
        (secrets.clone(), peer, secrets.devices.is_empty())
    };
    secrets::save(state, profile, &snapshot)?;
    if let Some(peer) = peer {
        let _ = std::fs::remove_dir_all(staging_dir(state, profile).join(peer.to_string()));
    }
    if empty && !inner().lock().pairing.contains_key(profile) {
        stop(profile);
    }
    changed();
    crate::desktop::awake::nudge();
    Ok(())
}

pub fn forget_profile(registry: &rusqlite::Connection, profile: &str) {
    let node = {
        let mut guard = inner().lock();
        guard.pairing.remove(profile);
        guard.nodes.remove(profile)
    };
    let _ = secrets::forget(registry, profile);
    if let Some(node) = node {
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(FAREWELL_SECS)).await;
            halt(node);
        });
    }
    changed();
}

#[cfg(test)]
pub(crate) mod testing {
    use super::*;

    pub fn node(profile: &str, devices: Vec<Device>) -> (PeerId, tokio::sync::mpsc::UnboundedReceiver<Order>) {
        let key = identity::Keypair::generate_ed25519();
        let peer = key.public().to_peer_id();
        let (orders, rx) = tokio::sync::mpsc::unbounded_channel();
        let secrets = Secrets { key: key.to_protobuf_encoding().unwrap(), cert: String::new(), port: 41_000, mode: Mode::Local, vapid: push::new_key(), devices };
        let node = Node { peer, certhash: Arc::new(Mutex::new(Some("uEiCert".into()))), port: 41_000, secrets: Arc::new(Mutex::new(secrets)), store: Store::Sealed, connected: Arc::new(Mutex::new(HashSet::new())), orders, managed: managed::Shared::default() };
        inner().lock().nodes.insert(profile.to_string(), node);
        (peer, rx)
    }

    pub fn device(peer: &PeerId, trusted: bool) -> Device {
        Device { id: peer.to_string(), name: "Mutfak iPhone".into(), paired_at: 5, last_seen: None, push: None, trusted }
    }

    pub fn invite(profile: &str, token: &str) {
        inner().lock().pairing.insert(profile.to_string(), Pairing { token: token.to_string() });
    }

    pub fn is_stopped(order: Option<Order>) -> bool {
        matches!(order, Some(Order::Stop))
    }

    pub fn is_disconnect(order: Option<Order>, peer: &PeerId) -> bool {
        matches!(order, Some(Order::Disconnect(p)) if p == *peer)
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn phone_management_stays_on_the_desktop() {
        for cmd in ["mobile_invite", "mobile_cancel_invite", "mobile_set_mode", "mobile_unpair", "mobile_firewall", "mobile_firewall_allow", "mobile_firewall_settings", "sign_in", "list_profiles", "plugin:dialog|open", "archive_reveal", "archive_entry_reveal", "engram_reveal", "logs_reveal"] {
            assert!(super::dispatch::refused(cmd), "{cmd}");
        }
        assert!(!super::dispatch::refused("mobile_overview"));
    }

    mod integration {
        use super::super::testing;
        use super::super::*;
        use crate::collective::testkit;

        #[tokio::test]
        async fn unpairing_disconnects_the_phone_and_the_last_one_stops_the_node() {
            let p = testkit::profile("mobile-unpair");
            let (a, b) = (testing_peer(), testing_peer());
            let (_, mut orders) = testing::node(&p.id, vec![testing::device(&a, true), testing::device(&b, false)]);
            assert!(paired_any() && paired(&p.id));
            let shown = overview(&p.state, &p.id).unwrap();
            assert_eq!(shown.devices.len(), 2);
            assert!(shown.devices.iter().all(|d| !d.connected));
            assert_eq!((shown.mode, shown.keychain, shown.managed), (Mode::Local, false, managed::Managed::Off));
            set_mode(&p.state, &p.id, Mode::Managed).unwrap();
            assert_eq!(mode_of(&p.id), Mode::Managed);
            set_mode(&p.state, &p.id, Mode::Managed).unwrap();
            assert_eq!(secrets::load(&p.state, &p.id).unwrap().unwrap().0.mode, Mode::Managed, "the mode is saved");
            std::fs::create_dir_all(staging_dir(&p.state, &p.id).join(a.to_string())).unwrap();
            unpair(&p.state, &p.id, &a.to_string()).unwrap();
            assert!(testing::is_disconnect(orders.recv().await, &a));
            assert!(!staging_dir(&p.state, &p.id).join(a.to_string()).exists(), "its staged files go with it");
            assert!(crate::profiles::revoked_mobile(&p.state.registry_conn().unwrap(), &p.id).unwrap().contains(&a.to_string()));
            assert_eq!(overview(&p.state, &p.id).unwrap().devices.len(), 1);
            unpair(&p.state, &p.id, &b.to_string()).unwrap();
            assert!(testing::is_disconnect(orders.recv().await, &b));
            assert!(testing::is_stopped(orders.recv().await), "with no phone left the node stops");
            assert!(port_of(&p.id).is_none());
            let after = overview(&p.state, &p.id).unwrap();
            assert!(after.devices.is_empty() && after.mode == Mode::Managed, "a stopped node still reads from what was saved");
            assert!(unpair(&p.state, &p.id, &b.to_string()).is_err(), "no node, nothing to unpair");
        }

        #[tokio::test]
        async fn an_invite_is_kept_until_used_or_cancelled_and_cancelling_an_idle_node_stops_it() {
            let p = testkit::profile("mobile-invite");
            let (_, mut orders) = testing::node(&p.id, Vec::new());
            testing::invite(&p.id, "t0ken");
            assert!(inviting(&p.id));
            assert!(!take_pairing(&p.id, "t0kem") && !take_pairing(&p.id, "") && inviting(&p.id));
            assert!(take_pairing(&p.id, "t0ken") && !inviting(&p.id));
            testing::invite(&p.id, "again");
            cancel_invite(&p.id);
            assert!(!inviting(&p.id));
            assert!(testing::is_stopped(orders.recv().await));
            assert!(!constant_eq(b"ab", b"abc") && constant_eq(b"abc", b"abc"));
        }

        #[tokio::test]
        async fn device_changes_are_saved_and_a_missing_node_is_reported() {
            let p = testkit::profile("mobile-devices");
            let phone = testing_peer();
            assert!(add_device(&p.state, &p.id, testing::device(&phone, true)).is_err());
            update_device(&p.state, &p.id, &phone.to_string(), |d| d.name = "x".into()).unwrap();
            let (_, _orders) = testing::node(&p.id, Vec::new());
            add_device(&p.state, &p.id, testing::device(&phone, true)).unwrap();
            add_device(&p.state, &p.id, Device { name: "Salon iPad".into(), ..testing::device(&phone, true) }).unwrap();
            assert_eq!(device_of(&p.id, &phone).unwrap().name, "Salon iPad", "pairing again replaces the device");
            update_device(&p.state, &p.id, "unknown", |d| d.name = "never".into()).unwrap();
            seen_now(&p.state, &p.id, &phone);
            assert!(device_of(&p.id, &phone).unwrap().last_seen.is_some());
            let stored = secrets::load(&p.state, &p.id).unwrap().unwrap().0;
            assert_eq!(stored.devices.len(), 1);
            assert!(identity_of(&p.id).is_some_and(|(_, hash)| hash == "uEiCert"));
            assert!(vapid_of(&p.id).is_some_and(|v| !v.is_empty()));
            assert_eq!(store_of(&p.id), Some(Store::Sealed));
            assert!(route_of(&p.id).is_none());
            notify(&p.id, "Deniz", "yeni mesaj", "chat");
            forget_profile(&p.state.registry_conn().unwrap(), &p.id);
            assert!(port_of(&p.id).is_none() && secrets::load(&p.state, &p.id).unwrap().is_none(), "forgetting a profile drops its phones");
        }

        #[test]
        fn a_file_for_the_phone_gets_a_safe_name_in_its_own_folder() {
            let p = testkit::profile("mobile-outgoing");
            let path = outgoing(&p.state, &p.id, "../a/b\\c:d\u{7}.txt").unwrap();
            assert!(path.starts_with(staging_dir(&p.state, &p.id).join("out")));
            assert_eq!(path.file_name().unwrap(), ".. a b c d .txt");
            assert_eq!(outgoing(&p.state, &p.id, " / ").unwrap().file_name().unwrap(), "file");
            assert!(free_port(Some(0)) > 0);
        }

        fn testing_peer() -> PeerId {
            identity::Keypair::generate_ed25519().public().to_peer_id()
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_real_node_starts_on_loopback_hands_out_a_ticket_and_stops_when_the_invite_is_cancelled() {
            let p = testkit::profile("mobile-launch");
            ensure(&p.state, &p.id).unwrap();
            ensure(&p.state, &p.id).unwrap();
            let invitation = tokio::time::timeout(std::time::Duration::from_secs(20), invite(&p.state, &p.id, "Deniz Aksu", Mode::Local)).await.unwrap().unwrap();
            assert!(invitation.svg.starts_with("<?xml") || invitation.svg.contains("<svg"));
            let (peer, certhash) = identity_of(&p.id).unwrap();
            let fragment = invitation.url.split('#').nth(1).unwrap();
            if crate::rules::LOCAL.mobile_compact_code != 0 {
                assert!(invitation.url.starts_with(&format!("{PWA_URL}#{}", ticket::VERSION)));
                let code = ticket::decode(fragment).unwrap();
                assert_eq!((code.peer, code.certhash, code.managed), (ticket::peer_bytes(&peer.parse().unwrap()), ticket::certhash_bytes(&certhash).unwrap(), false));
                assert!(code.ips.contains(&std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST)));
                assert_eq!(code.token.len(), 16);
            } else {
                assert!(invitation.url.starts_with(&format!("{PWA_URL}#p=")), "phones that read only the JSON code keep pairing");
                let json: serde_json::Value = serde_json::from_slice(&base64::Engine::decode(&base64::engine::general_purpose::URL_SAFE_NO_PAD, fragment.trim_start_matches("p=")).unwrap()).unwrap();
                assert_eq!((json["v"].as_i64(), json["k"].as_str(), json["c"].as_str(), json["m"].as_str(), json["n"].as_str()), (Some(1), Some(peer.as_str()), Some(certhash.as_str()), Some("local"), Some("Deniz Aksu")));
                assert!(json["i"].as_array().unwrap().iter().any(|ip| ip == "127.0.0.1"));
                assert!(json["t"].as_str().is_some_and(|t| !t.is_empty()));
            }
            assert!(inviting(&p.id));
            let saved = secrets::load(&p.state, &p.id).unwrap().unwrap().0;
            assert_eq!(saved.port, port_of(&p.id).unwrap(), "the node's port is saved for next time");
            assert!(!paired(&p.id));
            profile_opened(&p.id);
            profile_closed(&p.id);
            cancel_invite(&p.id);
            assert!(port_of(&p.id).is_none(), "an idle node with no phone stops");
            stop(&p.id);
        }
    }
}
