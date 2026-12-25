use std::time::Duration;

use futures_util::StreamExt;
use libp2p::multiaddr::Protocol;
use libp2p::swarm::SwarmEvent;
use libp2p::{identity, Multiaddr, PeerId};

use super::{build, listen_direct};

const BOUND: Duration = Duration::from_secs(15);

fn ipv6_here() -> bool {
    std::net::UdpSocket::bind("[::1]:0").is_ok() && webrtc::util::ifaces::ifaces().is_ok_and(|all| all.iter().filter_map(|i| i.addr).any(|a| a.is_ipv6() && !a.ip().is_loopback()))
}

fn free_on_both() -> u16 {
    loop {
        let port = std::net::UdpSocket::bind("0.0.0.0:0").unwrap().local_addr().unwrap().port();
        let v6 = std::net::UdpSocket::bind(("::", port)).map_or_else(|e| e.kind() != std::io::ErrorKind::AddrInUse, |_| true);
        if v6 {
            return port;
        }
    }
}

fn certhash(cert: &libp2p_webrtc::tokio::Certificate) -> String {
    Multiaddr::empty().with(Protocol::Certhash(cert.fingerprint().to_multihash())).to_string().trim_start_matches("/certhash/").to_string()
}

async fn reach(ip: std::net::IpAddr, port: u16, hash: &str, desktop: PeerId) -> Result<PeerId, String> {
    let family = if ip.is_ipv4() { "ip4" } else { "ip6" };
    let (arrivals, _incoming) = tokio::sync::mpsc::unbounded_channel();
    let mut phone = build(identity::Keypair::generate_ed25519(), libp2p_webrtc::tokio::Certificate::generate(&mut rand::rng()).unwrap(), arrivals).unwrap();
    phone.listen_on(format!("/{family}/{ip}/udp/0/webrtc-direct").parse().unwrap()).map_err(|e| format!("{e:?}"))?;
    let target: Multiaddr = format!("/{family}/{ip}/udp/{port}/webrtc-direct/certhash/{hash}/p2p/{desktop}").parse().unwrap();
    tokio::time::timeout(BOUND, async {
        loop {
            match phone.select_next_some().await {
                SwarmEvent::NewListenAddr { .. } if phone.connected_peers().count() == 0 => {
                    let _ = phone.dial(target.clone());
                }
                SwarmEvent::ConnectionEstablished { peer_id, .. } => return Ok(peer_id),
                SwarmEvent::OutgoingConnectionError { error, .. } => return Err(error.to_string()),
                _ => {}
            }
        }
    })
    .await
    .unwrap_or_else(|_| Err("no answer".into()))
}

mod integration {
    use super::*;

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_desktop_listens_for_phones_on_ipv4_and_ipv6_on_one_port_and_both_reach_it() {
        let key = identity::Keypair::generate_ed25519();
        let desktop = key.public().to_peer_id();
        let cert = libp2p_webrtc::tokio::Certificate::generate(&mut rand::rng()).unwrap();
        let hash = certhash(&cert);
        let (arrivals, _incoming) = tokio::sync::mpsc::unbounded_channel();
        let mut swarm = build(key, cert, arrivals).unwrap();
        let port = free_on_both();
        let failed = listen_direct(&mut swarm, port);
        let v6 = ipv6_here();
        if v6 {
            assert!(failed.is_empty(), "{failed:?}");
        } else {
            assert!(failed.iter().all(|f| f.starts_with("/ip6/")), "IPv4 always listens: {failed:?}");
            eprintln!("this host has no usable IPv6; only IPv4 is checked");
        }
        let driving = tokio::spawn(async move {
            loop {
                swarm.select_next_some().await;
            }
        });
        eprintln!("DBGDS ifaces {:?}", webrtc::util::ifaces::ifaces().map(|all| all.iter().map(|i| format!("{}={:?}", i.name, i.addr)).collect::<Vec<_>>()));
        let mut results = Vec::new();
        for round in 0..60 {
            for ip in ["127.0.0.1", "::1"] {
                if ip == "::1" && !v6 {
                    continue;
                }
                let t = std::time::Instant::now();
                let r = reach(ip.parse().unwrap(), port, &hash, desktop).await;
                eprintln!("DBGDS round {round} {ip} {:?} {:?}", t.elapsed(), r.as_ref().map(|_| ()));
                results.push(r);
            }
        }
        panic!("DBGDS always print: {:?}", results.iter().map(|r| r.is_ok()).collect::<Vec<_>>());
        driving.abort();
    }
}
