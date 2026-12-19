use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use collective_protocol::api::CREDIT_KEY_HEADER;
use collective_protocol::mobile::{self as proto, Grant, GrantRequest};
use collective_protocol::ErrorCode;
use futures_util::{AsyncReadExt, AsyncWriteExt};
use libp2p::{Multiaddr, PeerId, StreamProtocol};
use parking_lot::Mutex;
use serde::Serialize;
use tokio::sync::{mpsc, Notify};
use tokio_util::compat::TokioAsyncReadCompatExt;
use webrtc::api::setting_engine::SettingEngine;
use webrtc::api::{APIBuilder, API};
use webrtc::ice_transport::ice_candidate::RTCIceCandidateInit;
use webrtc::ice_transport::ice_server::RTCIceServer;
use webrtc::peer_connection::configuration::RTCConfiguration;
use webrtc::peer_connection::policy::ice_transport_policy::RTCIceTransportPolicy;
use webrtc::peer_connection::peer_connection_state::RTCPeerConnectionState;
use webrtc::peer_connection::sdp::session_description::RTCSessionDescription;
use webrtc::peer_connection::RTCPeerConnection;

use super::circuit::{Link, UNREACHABLE_AFTER};
use crate::collective::client::{server_url, Client, Fail};
use crate::state::AppState;

pub const SIGNALING: StreamProtocol = StreamProtocol::new("/webrtc-signaling/0.0.1");
const RENEW_SECS: u64 = 1800;
const RETRY_SECS: u64 = 60;
const REGRANT_SECS: u64 = 15;
const SIGNAL_SECS: u64 = 30;
const MAX_SIGNAL: usize = 64 * 1024;
const OFFER: u8 = 0;
const ANSWER: u8 = 1;
const CANDIDATE: u8 = 2;

#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Managed {
    #[default]
    Off,
    Connecting,
    Ready,
    Balance,
    Sync,
    Rotated,
    Offline,
    Unreachable,
}

#[derive(Clone, Debug, Default)]
pub struct Route {
    pub relay: Vec<String>,
    pub stun: Vec<String>,
    pub turn: Vec<String>,
    pub username: String,
    pub credential: String,
    pub collective: String,
}

pub type Connections = Arc<Mutex<HashMap<PeerId, Vec<Arc<RTCPeerConnection>>>>>;

#[derive(Clone, Default)]
pub struct Shared {
    pub status: Arc<Mutex<Managed>>,
    pub route: Arc<Mutex<Option<Route>>>,
    pub wake: Arc<Notify>,
    pub connections: Connections,
    pub link: Arc<Mutex<Link>>,
    pub lost: Arc<Notify>,
}

impl Shared {
    pub fn state(&self) -> Managed {
        let status = *self.status.lock();
        if status != Managed::Ready {
            return status;
        }
        match *self.link.lock() {
            Link::Up => Managed::Ready,
            Link::Trying(failures) if failures >= UNREACHABLE_AFTER => Managed::Unreachable,
            _ => Managed::Connecting,
        }
    }
}

fn api() -> &'static API {
    static API: OnceLock<API> = OnceLock::new();
    API.get_or_init(|| {
        let mut settings = SettingEngine::default();
        settings.detach_data_channels();
        APIBuilder::new().with_setting_engine(settings).build()
    })
}

fn credit_key(state: &AppState, profile: &str) -> Option<String> {
    match state.runtime(profile) {
        Some(runtime) => crate::collective::keys::load(state, &runtime.data.vault).ok().flatten(),
        None => crate::collective::keys::before_unlock(profile),
    }
}

async fn resolve(hosts: &[String]) -> Vec<IpAddr> {
    let mut ips: Vec<IpAddr> = Vec::new();
    for host in hosts {
        let found: Vec<IpAddr> = match host.parse::<IpAddr>() {
            Ok(ip) => vec![ip],
            Err(_) => tokio::net::lookup_host((host.as_str(), 0)).await.map(|found| found.map(|a| a.ip()).collect()).unwrap_or_default(),
        };
        for ip in found {
            if !ips.contains(&ip) {
                ips.push(ip);
            }
        }
    }
    ips.sort_by_key(|ip| !ip.is_ipv4());
    ips
}

fn hosts_of(grant: &Grant, base: &str) -> Vec<String> {
    let mut hosts: Vec<String> = Vec::new();
    for host in grant.relay_hosts.iter().filter_map(|h| proto::relay_host(h)) {
        if !hosts.contains(&host) {
            hosts.push(host);
        }
    }
    if !hosts.is_empty() {
        return hosts;
    }
    reqwest::Url::parse(base).ok().and_then(|url| url.host_str().and_then(proto::relay_host)).into_iter().collect()
}

fn routes(grant: &Grant, hosts: &[String], ips: &[IpAddr], collective: String) -> (Route, Vec<Multiaddr>) {
    let route = Route {
        relay: ips.iter().map(|ip| proto::relay_webrtc(*ip, &grant.relay_certhash, &grant.relay_peer)).collect(),
        stun: hosts.iter().map(|h| proto::stun(h)).collect(),
        turn: hosts.iter().map(|h| proto::turn(h)).collect(),
        username: grant.turn_username.clone(),
        credential: grant.turn_credential.clone(),
        collective,
    };
    let tcp = ips.iter().filter_map(|ip| proto::relay_tcp(*ip, &grant.relay_peer).parse().ok()).collect();
    (route, tcp)
}

pub fn grant_request(profile: &str, identity: &libp2p::identity::Keypair, unix_seconds: i64) -> GrantRequest {
    let peer = identity.public().to_peer_id().to_string();
    let minute = unix_seconds.div_euclid(60);
    let proof = identity.sign(proto::grant_message(profile, &peer, minute).as_bytes()).ok().map(|signature| proto::GrantProof { minute, signature: hex::encode(signature) });
    GrantRequest { peer, proof }
}

async fn grant(state: &AppState, profile: &str, identity: &libp2p::identity::Keypair) -> Result<(Grant, Vec<String>, Vec<IpAddr>, String), Managed> {
    let key = credit_key(state, profile).ok_or(Managed::Sync)?;
    let base = server_url().map_err(|_| Managed::Offline)?;
    let client = Client::new().map_err(|_| Managed::Offline)?;
    let body = grant_request(profile, identity, chrono::Utc::now().timestamp());
    let granted = client.json::<_, Grant>(reqwest::Method::PUT, &proto::paths::grant(profile), &[(CREDIT_KEY_HEADER, &key)], Some(&body)).await;
    match granted {
        Ok(grant) => {
            let hosts = hosts_of(&grant, &base);
            let ips = resolve(&hosts).await;
            if ips.is_empty() {
                return Err(Managed::Offline);
            }
            Ok((grant, hosts, ips, base))
        }
        Err(Fail::Api(body)) => Err(match body.code {
            ErrorCode::InsufficientBalance => Managed::Balance,
            ErrorCode::CreditKeyRotated => Managed::Rotated,
            ErrorCode::Unreachable | ErrorCode::RateLimited | ErrorCode::Unknown => Managed::Offline,
            _ => Managed::Sync,
        }),
        Err(Fail::App(_)) => Err(Managed::Offline),
    }
}

pub enum Relay {
    Listen(Vec<Multiaddr>),
    Stop,
}

pub async fn run(state: AppState, profile: String, identity: libp2p::identity::Keypair, shared: Shared, relay: mpsc::UnboundedSender<Relay>) {
    let mut listening = false;
    let mut pause = Duration::from_secs(REGRANT_SECS);
    loop {
        if relay.is_closed() {
            break;
        }
        if super::mode_of(&profile) != super::Mode::Managed {
            *shared.route.lock() = None;
            set(&shared, Managed::Off);
            if std::mem::take(&mut listening) {
                let _ = relay.send(Relay::Stop);
            }
            shared.wake.notified().await;
            continue;
        }
        if *shared.status.lock() != Managed::Ready {
            set(&shared, Managed::Connecting);
        }
        let asked = tokio::time::Instant::now();
        let wait = match grant(&state, &profile, &identity).await {
            Ok((grant, hosts, ips, collective)) => {
                let (route, tcp) = routes(&grant, &hosts, &ips, collective);
                *shared.route.lock() = Some(route);
                set(&shared, Managed::Ready);
                if !tcp.is_empty() {
                    let _ = relay.send(Relay::Listen(tcp));
                    listening = true;
                }
                let left = u64::try_from((grant.expires_at - crate::commands::now_ms()) / 2_000).unwrap_or(0);
                Duration::from_secs(left.clamp(RETRY_SECS, RENEW_SECS))
            }
            Err(kind) => {
                *shared.route.lock() = None;
                set(&shared, kind);
                if std::mem::take(&mut listening) {
                    let _ = relay.send(Relay::Stop);
                }
                Duration::from_secs(RETRY_SECS)
            }
        };
        if *shared.link.lock() == Link::Up {
            pause = Duration::from_secs(REGRANT_SECS);
        }
        tokio::select! {
            _ = tokio::time::sleep(wait) => {}
            _ = shared.wake.notified() => {}
            _ = async {
                shared.lost.notified().await;
                tokio::time::sleep_until(asked + pause).await;
            } => {
                pause = (pause * 2).min(Duration::from_secs(RENEW_SECS));
            }
        }
    }
}

fn set(shared: &Shared, next: Managed) {
    let changed = {
        let mut status = shared.status.lock();
        let changed = *status != next;
        *status = next;
        changed
    };
    if changed {
        super::changed();
    }
}

fn varint(mut n: usize, out: &mut Vec<u8>) {
    loop {
        let byte = (n & 0x7f) as u8;
        n >>= 7;
        if n == 0 {
            out.push(byte);
            return;
        }
        out.push(byte | 0x80);
    }
}

fn encode(kind: u8, data: &str) -> Vec<u8> {
    let mut body = vec![0x08, kind, 0x12];
    varint(data.len(), &mut body);
    body.extend_from_slice(data.as_bytes());
    let mut out = Vec::with_capacity(body.len() + 4);
    varint(body.len(), &mut out);
    out.extend(body);
    out
}

async fn read_varint<R: futures_util::AsyncRead + Unpin>(reader: &mut R) -> std::io::Result<usize> {
    let mut value = 0usize;
    for shift in (0..64).step_by(7) {
        let mut byte = [0u8];
        reader.read_exact(&mut byte).await?;
        value |= usize::from(byte[0] & 0x7f) << shift;
        if byte[0] & 0x80 == 0 {
            return Ok(value);
        }
    }
    Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "varint too long"))
}

fn invalid(what: &str) -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::InvalidData, what.to_string())
}

async fn read_message<R: futures_util::AsyncRead + Unpin>(reader: &mut R) -> std::io::Result<(u8, String)> {
    let len = read_varint(reader).await?;
    if len > MAX_SIGNAL {
        return Err(invalid("signal too large"));
    }
    let mut buf = vec![0u8; len];
    reader.read_exact(&mut buf).await?;
    let (mut kind, mut data, mut at) = (OFFER, String::new(), 0usize);
    while at < buf.len() {
        let tag = buf[at];
        at += 1;
        match tag {
            0x08 => {
                kind = *buf.get(at).ok_or_else(|| invalid("short type"))?;
                at += 1;
            }
            0x12 => {
                let mut n = 0usize;
                let mut shift = 0;
                loop {
                    let byte = *buf.get(at).ok_or_else(|| invalid("short length"))?;
                    at += 1;
                    n |= usize::from(byte & 0x7f) << shift;
                    if byte & 0x80 == 0 {
                        break;
                    }
                    shift += 7;
                }
                let end = at.checked_add(n).filter(|e| *e <= buf.len()).ok_or_else(|| invalid("short data"))?;
                data = String::from_utf8(buf[at..end].to_vec()).map_err(|_| invalid("data is not text"))?;
                at = end;
            }
            _ => return Err(invalid("unknown field")),
        }
    }
    Ok((kind, data))
}

pub fn accepts(profile: &str, remote: &PeerId) -> bool {
    super::device_of(profile, remote).is_some() || super::inviting(profile)
}

pub async fn answer<S: futures_util::AsyncRead + futures_util::AsyncWrite + Send + Unpin + 'static>(state: AppState, profile: String, remote: PeerId, stream: S, shared: Shared) {
    let Some(route) = shared.route.lock().clone() else { return };
    let _ = tokio::time::timeout(Duration::from_secs(SIGNAL_SECS), negotiate(&state, &profile, remote, stream, &route, &shared)).await;
}

async fn negotiate<S: futures_util::AsyncRead + futures_util::AsyncWrite + Send + Unpin + 'static>(state: &AppState, profile: &str, remote: PeerId, stream: S, route: &Route, shared: &Shared) -> std::io::Result<()> {
    let (mut reader, mut writer) = stream.split();
    let (outbox, mut queue) = mpsc::unbounded_channel::<Vec<u8>>();
    tokio::spawn(async move {
        while let Some(message) = queue.recv().await {
            if writer.write_all(&message).await.is_err() || writer.flush().await.is_err() {
                break;
            }
        }
        let _ = writer.close().await;
    });
    let servers = vec![
        RTCIceServer { urls: route.stun.clone(), ..Default::default() },
        RTCIceServer { urls: route.turn.clone(), username: route.username.clone(), credential: route.credential.clone() },
    ];
    let policy = if cfg!(debug_assertions) && std::env::var_os("BLACKSHARD_DEV_TURN_ONLY").is_some() { RTCIceTransportPolicy::Relay } else { RTCIceTransportPolicy::All };
    let pc = Arc::new(api().new_peer_connection(RTCConfiguration { ice_servers: servers, ice_transport_policy: policy, ..Default::default() }).await.map_err(|e| invalid(&e.to_string()))?);
    let candidates = outbox.clone();
    pc.on_ice_candidate(Box::new(move |candidate| {
        let candidates = candidates.clone();
        Box::pin(async move {
            if let Some(json) = candidate.and_then(|c| c.to_json().ok()).and_then(|init| serde_json::to_string(&init).ok()) {
                let _ = candidates.send(encode(CANDIDATE, &json));
            }
        })
    }));
    let (up, mut connected) = mpsc::unbounded_channel::<bool>();
    let tracked = Arc::clone(&shared.connections);
    let weak = Arc::downgrade(&pc);
    pc.on_peer_connection_state_change(Box::new(move |next| {
        match next {
            RTCPeerConnectionState::Connected => {
                let _ = up.send(true);
            }
            RTCPeerConnectionState::Failed | RTCPeerConnectionState::Closed => {
                let _ = up.send(false);
                if let Some(pc) = weak.upgrade() {
                    let mut all = tracked.lock();
                    if let Some(list) = all.get_mut(&remote) {
                        list.retain(|other| !Arc::ptr_eq(other, &pc));
                        if list.is_empty() {
                            all.remove(&remote);
                        }
                    }
                    drop(all);
                    super::changed();
                }
            }
            _ => {}
        }
        Box::pin(async {})
    }));
    let owner = profile.to_string();
    let channels_state = state.clone();
    pc.on_data_channel(Box::new(move |channel| {
        let state = channels_state.clone();
        let owner = owner.clone();
        Box::pin(async move {
            if channel.label() == "init" {
                return;
            }
            let opened = Arc::clone(&channel);
            channel.on_open(Box::new(move || {
                Box::pin(async move {
                    let Ok(raw) = opened.detach().await else { return };
                    tauri::async_runtime::spawn(serve(state, owner, remote, raw));
                })
            }));
        })
    }));
    let (kind, offer) = read_message(&mut reader).await?;
    if kind != OFFER {
        return Err(invalid("expected an offer"));
    }
    pc.set_remote_description(RTCSessionDescription::offer(offer).map_err(|e| invalid(&e.to_string()))?).await.map_err(|e| invalid(&e.to_string()))?;
    let local = pc.create_answer(None).await.map_err(|e| invalid(&e.to_string()))?;
    let _ = outbox.send(encode(ANSWER, &local.sdp));
    pc.set_local_description(local).await.map_err(|e| invalid(&e.to_string()))?;
    let up = loop {
        tokio::select! {
            state = connected.recv() => break state.unwrap_or(false),
            message = read_message(&mut reader) => match message {
                Ok((CANDIDATE, data)) => {
                    if let Ok(init) = serde_json::from_str::<RTCIceCandidateInit>(&data) {
                        let _ = pc.add_ice_candidate(init).await;
                    }
                }
                Ok(_) => return Err(invalid("unexpected signal")),
                Err(_) => break connected.recv().await.unwrap_or(false),
            },
        }
    };
    if !up {
        let _ = pc.close().await;
        return Err(invalid("connection failed"));
    }
    shared.connections.lock().entry(remote).or_default().push(Arc::clone(&pc));
    super::changed();
    super::seen_now(state, profile, &remote);
    Ok(())
}

async fn serve(state: AppState, profile: String, remote: PeerId, raw: Arc<webrtc::data::data_channel::DataChannel>) {
    let mut channel = webrtc::data::data_channel::PollDataChannel::new(raw).compat();
    channel.get_mut().set_read_buf_capacity(libp2p_webrtc_utils::MAX_MSG_LEN);
    let (stream, dropped) = libp2p_webrtc_utils::Stream::new(channel);
    tauri::async_runtime::spawn(async move {
        let _ = dropped.await;
    });
    let Ok((_, negotiated)) = multistream_select::listener_select_proto(stream, [super::wire::PROTOCOL.as_ref()]).await else { return };
    super::session::serve(state, profile, remote, Box::new(negotiated)).await;
}

pub fn close(connections: &Connections, remote: &PeerId) {
    let gone = connections.lock().remove(remote).unwrap_or_default();
    for pc in gone {
        tauri::async_runtime::spawn(async move {
            let _ = pc.close().await;
        });
    }
}

pub fn close_all(connections: &Connections) {
    let gone: Vec<Arc<RTCPeerConnection>> = connections.lock().drain().flat_map(|(_, list)| list).collect();
    for pc in gone {
        tauri::async_runtime::spawn(async move {
            let _ = pc.close().await;
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grant(hosts: &[&str]) -> Grant {
        Grant { relay_peer: "12D3KooWDpJ7As7BWAwRMfu1VU2WCqNjvq387JEYKDBj4kx6nXTN".into(), relay_certhash: "uEiAkH5a4DPGKUuOBjYw0CgwjvcJCJMD2K_1aluKR_tpevQ".into(), turn_username: "1:c".into(), turn_credential: "x".into(), expires_at: 0, relay_hosts: hosts.iter().map(|h| h.to_string()).collect() }
    }

    #[test]
    fn a_mixed_host_list_gives_relay_addresses_for_every_ip_and_keeps_names_for_stun_and_turn() {
        let g = grant(&["Collective.Example.com", "[2001:db8::7]", "bad host", "203.0.113.7", "collective.example.com"]);
        let hosts = hosts_of(&g, "https://api.example.org");
        assert_eq!(hosts, ["collective.example.com", "2001:db8::7", "203.0.113.7"]);
        let ips: Vec<IpAddr> = ["198.51.100.4", "203.0.113.7", "2001:db8::7", "2001:db8::8"].iter().map(|i| i.parse().unwrap()).collect();
        let (route, tcp) = routes(&g, &hosts, &ips, "https://api.example.org".into());
        assert_eq!(route.relay.len(), 4);
        assert!(route.relay[0].starts_with("/ip4/198.51.100.4/udp/4002/webrtc-direct/certhash/") && route.relay[3].starts_with("/ip6/2001:db8::8/udp/4002/webrtc-direct/certhash/"));
        assert!(route.relay.iter().all(|r| r.parse::<Multiaddr>().is_ok()));
        assert_eq!(route.stun, ["stun:collective.example.com:3478", "stun:[2001:db8::7]:3478", "stun:203.0.113.7:3478"]);
        assert_eq!(route.turn[1], "turn:[2001:db8::7]:3478?transport=udp");
        assert_eq!(tcp.len(), 4);
        assert_eq!(tcp[2].to_string(), format!("/ip6/2001:db8::7/tcp/4001/p2p/{}", g.relay_peer));
        assert_eq!(hosts_of(&grant(&[]), "https://collective.example.com:8443"), ["collective.example.com"]);
        assert_eq!(hosts_of(&grant(&[]), "http://127.0.0.1:7900"), ["127.0.0.1"]);
    }

    #[test]
    fn the_grant_request_proves_the_desktop_holds_its_peer_key() {
        let identity = libp2p::identity::Keypair::ed25519_from_bytes([7u8; 32]).unwrap();
        let copy = "0123456789abcdef0123456789abcdef";
        let request = grant_request(copy, &identity, 1_766_000_000);
        assert_eq!(request.peer, identity.public().to_peer_id().to_string());
        assert_eq!(request.peer, "12D3KooWRawPbxPtP1eZaJpumGnyWX2DcUyd3RQnydr3eAto4Az7", "the protocol crate reads libp2p peer ids the same way");
        assert_eq!(request.proof.as_ref().unwrap().signature, "99fa6481e100985e06e880a0a56370e5742b79169aa0715be356ed99669ac2ec8e8ff79c10819f21696eb085b7422db3b25602e44fb646a592cba9dcb564220d", "the published vector");
        assert_eq!(proto::verify_grant(copy, &request, 1_766_000_030), Ok(()));
        assert_eq!(proto::peer_key(&request.peer).map(|k| k.to_bytes().to_vec()), identity.public().try_into_ed25519().ok().map(|k| k.to_bytes().to_vec()));
        let fresh = libp2p::identity::Keypair::generate_ed25519();
        let now = chrono::Utc::now().timestamp();
        assert_eq!(proto::verify_grant(copy, &grant_request(copy, &fresh, now), now), Ok(()));
        let json = serde_json::to_value(grant_request(copy, &fresh, now)).unwrap();
        assert!(json["proof"]["signature"].as_str().unwrap().len() == 128 && json["proof"]["minute"].as_i64() == Some(now.div_euclid(60)));
    }

    #[test]
    fn a_granted_route_reads_ready_only_while_the_relay_holds_a_reservation() {
        let shared = Shared::default();
        *shared.status.lock() = Managed::Ready;
        for (link, shown) in [(Link::Idle, Managed::Connecting), (Link::Trying(UNREACHABLE_AFTER - 1), Managed::Connecting), (Link::Trying(UNREACHABLE_AFTER), Managed::Unreachable), (Link::Up, Managed::Ready)] {
            *shared.link.lock() = link;
            assert_eq!(shared.state(), shown);
        }
        *shared.status.lock() = Managed::Balance;
        assert_eq!(shared.state(), Managed::Balance);
        assert_eq!(serde_json::to_string(&Managed::Unreachable).unwrap(), "\"unreachable\"");
    }

    #[tokio::test]
    async fn resolving_puts_ipv4_first_and_drops_repeats() {
        let ips = resolve(&["2001:db8::1".into(), "203.0.113.7".into(), "203.0.113.7".into(), "localhost".into()]).await;
        assert_eq!(ips.iter().filter(|ip| **ip == "203.0.113.7".parse::<IpAddr>().unwrap()).count(), 1);
        assert!(ips.windows(2).all(|w| w[0].is_ipv4() || !w[1].is_ipv4()));
        assert!(ips.iter().any(IpAddr::is_loopback));
    }

    #[tokio::test]
    async fn signalling_messages_round_trip_and_bad_frames_are_refused() {
        let (mut a, mut b) = tokio::io::duplex(1 << 20);
        let mut a = tokio_util::compat::TokioAsyncReadCompatExt::compat(&mut a);
        let mut b = tokio_util::compat::TokioAsyncReadCompatExt::compat(&mut b);
        let sdp = "v=0\r\n".repeat(200);
        futures_util::AsyncWriteExt::write_all(&mut a, &encode(OFFER, &sdp)).await.unwrap();
        futures_util::AsyncWriteExt::write_all(&mut a, &encode(CANDIDATE, "{}")).await.unwrap();
        assert_eq!(read_message(&mut b).await.unwrap(), (OFFER, sdp));
        assert_eq!(read_message(&mut b).await.unwrap(), (CANDIDATE, "{}".to_string()));
        let mut big = Vec::new();
        varint(MAX_SIGNAL + 1, &mut big);
        for bad in [vec![3u8, 0x1a, 0, 0], vec![2u8, 0x08], vec![4u8, 0x12, 9, b'a', b'b'], vec![3u8, 0x12, 1, 0xff], big, vec![0xff; 10]] {
            let (mut w, mut r) = tokio::io::duplex(1 << 16);
            tokio::io::AsyncWriteExt::write_all(&mut w, &bad).await.unwrap();
            drop(w);
            let mut r = tokio_util::compat::TokioAsyncReadCompatExt::compat(&mut r);
            assert!(read_message(&mut r).await.is_err(), "{bad:?}");
        }
    }

    mod integration {
        use super::*;
        use crate::collective::testkit::{self, Fake};
        use crate::mobile::testing;

        #[tokio::test(flavor = "multi_thread")]
        async fn managed_mode_asks_for_a_grant_listens_on_the_relay_and_tells_why_it_cant() {
            let fake = Fake::current().await;
            let p = testkit::profile("managed-run");
            let identity = libp2p::identity::Keypair::generate_ed25519();
            let (_, _orders) = testing::node(&p.id, Vec::new());
            crate::mobile::set_mode(&p.state, &p.id, crate::mobile::Mode::Managed).unwrap();
            let shared = Shared::default();
            let (relay, mut listened) = mpsc::unbounded_channel();
            assert_eq!(super::super::grant(&p.state, &p.id, &identity).await.unwrap_err(), Managed::Sync, "no credit key, no grant");
            testkit::started(&p);
            let peer = identity.public().to_peer_id().to_string();
            fake.json("PUT", "/v1/copies/{id}/mobile", serde_json::to_value(Grant { relay_peer: peer.clone(), relay_certhash: "uEiAkH5a4DPGKUuOBjYw0CgwjvcJCJMD2K_1aluKR_tpevQ".into(), turn_username: "1:c".into(), turn_credential: "x".into(), expires_at: crate::commands::now_ms() + 3_600_000, relay_hosts: vec!["127.0.0.1".into()] }).unwrap());
            let task = tokio::spawn(run(p.state.clone(), p.id.clone(), identity.clone(), shared.clone(), relay));
            match tokio::time::timeout(Duration::from_secs(10), listened.recv()).await.unwrap() {
                Some(Relay::Listen(addrs)) => assert_eq!(addrs[0].to_string(), format!("/ip4/127.0.0.1/tcp/{}/p2p/{peer}", proto::RELAY_TCP_PORT)),
                _ => panic!("the desktop listens on the relay"),
            }
            assert_eq!(*shared.status.lock(), Managed::Ready);
            let route = shared.route.lock().clone().unwrap();
            assert_eq!((route.username.as_str(), route.stun[0].as_str()), ("1:c", "stun:127.0.0.1:3478"));
            let asked: GrantRequest = serde_json::from_slice(&fake.seen("PUT", "/v1/copies/{id}/mobile")[0].body).unwrap();
            assert_eq!(proto::verify_grant(&p.id, &asked, chrono::Utc::now().timestamp()), Ok(()), "the grant asks with a proof of the peer key");
            assert_eq!(fake.seen("PUT", "/v1/copies/{id}/mobile")[0].header(CREDIT_KEY_HEADER).as_deref(), Some(testkit::CREDIT_KEY));

            fake.fail("PUT", "/v1/copies/{id}/mobile", 402, ErrorCode::InsufficientBalance);
            shared.wake.notify_one();
            assert!(matches!(tokio::time::timeout(Duration::from_secs(10), listened.recv()).await.unwrap(), Some(Relay::Stop)), "a refused grant stops listening");
            assert_eq!(*shared.status.lock(), Managed::Balance);
            assert!(shared.route.lock().is_none());
            drop(listened);
            shared.wake.notify_one();
            let _ = tokio::time::timeout(Duration::from_secs(10), task).await;
            for (code, shown) in [(ErrorCode::CreditKeyRotated, Managed::Rotated), (ErrorCode::RateLimited, Managed::Offline), (ErrorCode::NotPermitted, Managed::Sync)] {
                fake.fail("PUT", "/v1/copies/{id}/mobile", 409, code);
                assert_eq!(super::super::grant(&p.state, &p.id, &identity).await.unwrap_err(), shown, "{code:?}");
            }
            std::env::set_var(crate::collective::client::ENV, "http://127.0.0.1:9");
            assert_eq!(super::super::grant(&p.state, &p.id, &identity).await.unwrap_err(), Managed::Offline);
        }

        #[tokio::test]
        async fn local_mode_keeps_the_managed_loop_off_until_woken() {
            let p = testkit::profile("managed-off");
            let (_, _orders) = testing::node(&p.id, Vec::new());
            let shared = Shared::default();
            *shared.status.lock() = Managed::Ready;
            let (relay, listened) = mpsc::unbounded_channel();
            let task = tokio::spawn(run(p.state.clone(), p.id.clone(), libp2p::identity::Keypair::generate_ed25519(), shared.clone(), relay));
            tokio::time::timeout(Duration::from_secs(10), async {
                while *shared.status.lock() != Managed::Off {
                    tokio::task::yield_now().await;
                }
            })
            .await
            .unwrap();
            assert!(!accepts(&p.id, &libp2p::identity::Keypair::generate_ed25519().public().to_peer_id()));
            drop(listened);
            shared.wake.notify_one();
            tokio::time::timeout(Duration::from_secs(10), task).await.unwrap().unwrap();
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_phone_connects_over_webrtc_through_the_signalling_stream_and_reaches_its_session() {
            let p = testkit::profile("managed-webrtc");
            let phone = libp2p::identity::Keypair::generate_ed25519().public().to_peer_id();
            let (_, _orders) = testing::node(&p.id, vec![testing::device(&phone, true)]);
            let shared = Shared::default();
            *shared.route.lock() = Some(Route::default());
            let (desk, ours) = tokio::io::duplex(1 << 20);
            let answering = tokio::spawn(answer(p.state.clone(), p.id.clone(), phone, desk.compat(), shared.clone()));
            let (mut reader, mut writer) = AsyncReadExt::split(ours.compat());
            let mut settings = SettingEngine::default();
            settings.detach_data_channels();
            settings.set_include_loopback_candidate(true);
            let client = Arc::new(APIBuilder::new().with_setting_engine(settings).build().new_peer_connection(RTCConfiguration::default()).await.unwrap());
            client.create_data_channel("init", None).await.unwrap();
            let channel = client.create_data_channel("mobile", None).await.unwrap();
            let (opened, mut open) = mpsc::unbounded_channel();
            let detached = Arc::clone(&channel);
            channel.on_open(Box::new(move || {
                Box::pin(async move {
                    let _ = opened.send(detached.detach().await.ok());
                })
            }));
            let offer = client.create_offer(None).await.unwrap();
            let mut gathered = client.gathering_complete_promise().await;
            client.set_local_description(offer).await.unwrap();
            let _ = gathered.recv().await;
            let sdp = client.local_description().await.unwrap().sdp;
            writer.write_all(&encode(OFFER, &sdp)).await.unwrap();
            writer.flush().await.unwrap();
            let (kind, answer_sdp) = read_message(&mut reader).await.unwrap();
            assert_eq!(kind, ANSWER);
            client.set_remote_description(RTCSessionDescription::answer(answer_sdp).unwrap()).await.unwrap();
            let remote_side = Arc::clone(&client);
            tokio::spawn(async move {
                while let Ok((kind, data)) = read_message(&mut reader).await {
                    if kind == CANDIDATE {
                        if let Ok(init) = serde_json::from_str::<RTCIceCandidateInit>(&data) {
                            let _ = remote_side.add_ice_candidate(init).await;
                        }
                    }
                }
            });
            let raw = tokio::time::timeout(Duration::from_secs(20), open.recv()).await.expect("the data channel opens").flatten().unwrap();
            let mut link = webrtc::data::data_channel::PollDataChannel::new(raw).compat();
            link.get_mut().set_read_buf_capacity(libp2p_webrtc_utils::MAX_MSG_LEN);
            let (stream, _dropped) = libp2p_webrtc_utils::Stream::new(link);
            let (_, mut session) = multistream_select::dialer_select_proto(stream, [crate::mobile::wire::PROTOCOL.as_ref()], multistream_select::Version::V1).await.unwrap();
            crate::mobile::wire::write_json(&mut session, &serde_json::json!({ "t": "hello" })).await.unwrap();
            let hello: serde_json::Value = crate::mobile::wire::read_json(&mut session, crate::mobile::wire::MAX_HEADER).await.unwrap();
            assert_eq!(hello["ok"]["profile"], p.id.as_str(), "{hello}");
            tokio::time::timeout(Duration::from_secs(20), answering).await.unwrap().unwrap();
            assert_eq!(shared.connections.lock().get(&phone).map(Vec::len), Some(1), "the connection is kept for the phone");
            close(&shared.connections, &phone);
            assert!(shared.connections.lock().is_empty());
            close_all(&shared.connections);
            let _ = client.close().await;
        }
    }
}
