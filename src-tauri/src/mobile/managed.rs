use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use collective_protocol::api::CREDIT_KEY_HEADER;
use collective_protocol::mobile::{self as proto, Grant, GrantRequest};
use collective_protocol::ErrorCode;
use futures_util::{AsyncReadExt, AsyncWriteExt};
use libp2p::{Multiaddr, PeerId, Stream, StreamProtocol};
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

use crate::collective::client::{server_url, Client, Fail};
use crate::state::AppState;

pub const SIGNALING: StreamProtocol = StreamProtocol::new("/webrtc-signaling/0.0.1");
const RENEW_SECS: u64 = 1800;
const RETRY_SECS: u64 = 60;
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
    Offline,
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

async fn collective_ips(base: &str) -> Vec<IpAddr> {
    let Ok(url) = reqwest::Url::parse(base) else { return Vec::new() };
    let Some(host) = url.host_str() else { return Vec::new() };
    let host = host.trim_start_matches('[').trim_end_matches(']').to_string();
    if let Ok(ip) = host.parse::<IpAddr>() {
        return vec![ip];
    }
    let mut ips: Vec<IpAddr> = tokio::net::lookup_host((host.as_str(), 0)).await.map(|found| found.map(|a| a.ip()).collect()).unwrap_or_default();
    ips.sort_by_key(|ip| !ip.is_ipv4());
    ips.dedup();
    ips
}

async fn grant(state: &AppState, profile: &str, peer: PeerId) -> Result<(Grant, Vec<IpAddr>, String), Managed> {
    let key = credit_key(state, profile).ok_or(Managed::Sync)?;
    let base = server_url().map_err(|_| Managed::Offline)?;
    let client = Client::new().map_err(|_| Managed::Offline)?;
    let body = GrantRequest { peer: peer.to_string() };
    let granted = client.json::<_, Grant>(reqwest::Method::PUT, &proto::paths::grant(profile), &[(CREDIT_KEY_HEADER, &key)], Some(&body)).await;
    match granted {
        Ok(grant) => {
            let announced: Vec<IpAddr> = grant.relay_ips.iter().filter_map(|ip| ip.parse().ok()).collect();
            let ips = if announced.is_empty() { collective_ips(&base).await } else { announced };
            if ips.is_empty() {
                return Err(Managed::Offline);
            }
            Ok((grant, ips, base))
        }
        Err(Fail::Api(body)) => Err(match body.code {
            ErrorCode::InsufficientBalance => Managed::Balance,
            ErrorCode::Unreachable | ErrorCode::RateLimited | ErrorCode::Unknown => Managed::Offline,
            _ => Managed::Sync,
        }),
        Err(Fail::App(_)) => Err(Managed::Offline),
    }
}

pub enum Relay {
    Listen(Multiaddr),
    Stop,
}

pub async fn run(state: AppState, profile: String, peer: PeerId, shared: Shared, relay: mpsc::UnboundedSender<Relay>) {
    let mut listening: Option<Multiaddr> = None;
    loop {
        if relay.is_closed() {
            break;
        }
        if super::mode_of(&profile) != super::Mode::Managed {
            if listening.take().is_some() {
                let _ = relay.send(Relay::Stop);
            }
            *shared.route.lock() = None;
            set(&shared, Managed::Off);
            shared.wake.notified().await;
            continue;
        }
        if *shared.status.lock() != Managed::Ready {
            set(&shared, Managed::Connecting);
        }
        let wait = match grant(&state, &profile, peer).await {
            Ok((grant, ips, collective)) => {
                let tcp: Option<Multiaddr> = ips.first().and_then(|ip| proto::relay_tcp(*ip, &grant.relay_peer).parse().ok());
                let route = Route {
                    relay: ips.iter().map(|ip| proto::relay_webrtc(*ip, &grant.relay_certhash, &grant.relay_peer)).collect(),
                    stun: ips.iter().map(|ip| proto::stun(*ip)).collect(),
                    turn: ips.iter().map(|ip| proto::turn(*ip)).collect(),
                    username: grant.turn_username.clone(),
                    credential: grant.turn_credential.clone(),
                    collective,
                };
                *shared.route.lock() = Some(route);
                if let Some(tcp) = tcp.filter(|t| listening.as_ref() != Some(t)) {
                    let _ = relay.send(Relay::Listen(tcp.clone()));
                    listening = Some(tcp);
                }
                set(&shared, Managed::Ready);
                let left = u64::try_from((grant.expires_at - crate::commands::now_ms()) / 2_000).unwrap_or(0);
                Duration::from_secs(left.clamp(RETRY_SECS, RENEW_SECS))
            }
            Err(kind) => {
                if listening.take().is_some() {
                    let _ = relay.send(Relay::Stop);
                }
                *shared.route.lock() = None;
                set(&shared, kind);
                Duration::from_secs(RETRY_SECS)
            }
        };
        tokio::select! {
            _ = tokio::time::sleep(wait) => {}
            _ = shared.wake.notified() => {}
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

pub async fn answer(state: AppState, profile: String, remote: PeerId, stream: Stream, shared: Shared) {
    let Some(route) = shared.route.lock().clone() else { return };
    let _ = tokio::time::timeout(Duration::from_secs(SIGNAL_SECS), negotiate(&state, &profile, remote, stream, &route, &shared)).await;
}

async fn negotiate(state: &AppState, profile: &str, remote: PeerId, stream: Stream, route: &Route, shared: &Shared) -> std::io::Result<()> {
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
