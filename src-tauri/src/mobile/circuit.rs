use std::sync::Arc;
use std::time::Duration;

use libp2p::core::transport::ListenerId;
use libp2p::multiaddr::Protocol;
use libp2p::swarm::SwarmEvent;
use libp2p::{relay, Multiaddr, PeerId, Swarm};
use parking_lot::Mutex;
use tokio::sync::Notify;
use tokio::time::Instant;

use super::combined::{Behaviour, BehaviourEvent};

const FIRST_RETRY_MS: u64 = 1000;
const LAST_RETRY_SECS: u64 = 30;
pub const UNREACHABLE_AFTER: u32 = 3;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Link {
    #[default]
    Idle,
    Trying(u32),
    Up,
}

pub struct Circuit {
    addrs: Vec<Multiaddr>,
    next: usize,
    relay: Option<PeerId>,
    listener: Option<ListenerId>,
    stale: Vec<(ListenerId, PeerId)>,
    up: bool,
    failures: u32,
    due: Option<Instant>,
    link: Arc<Mutex<Link>>,
    lost: Arc<Notify>,
}

fn peer_of(addr: &Multiaddr) -> Option<PeerId> {
    addr.iter().filter_map(|p| match p { Protocol::P2p(peer) => Some(peer), _ => None }).last()
}

fn backoff(failures: u32) -> Duration {
    let ms = FIRST_RETRY_MS.saturating_mul(1u64 << failures.saturating_sub(1).min(16));
    Duration::from_millis(ms.min(LAST_RETRY_SECS * 1000))
}

impl Circuit {
    pub fn new(link: Arc<Mutex<Link>>, lost: Arc<Notify>) -> Self {
        Self { addrs: Vec::new(), next: 0, relay: None, listener: None, stale: Vec::new(), up: false, failures: 0, due: None, link, lost }
    }

    pub fn due(&self) -> Option<Instant> {
        self.due
    }

    pub fn listen(&mut self, swarm: &mut Swarm<Behaviour>, addrs: Vec<Multiaddr>) {
        if addrs.is_empty() {
            self.stop(swarm);
            return;
        }
        if addrs == self.addrs {
            if self.due.is_some() {
                self.attempt(swarm);
            }
            return;
        }
        let peer = addrs.first().and_then(peer_of);
        self.addrs = addrs;
        self.next = 0;
        self.failures = 0;
        if self.listener.is_some() && self.relay == peer {
            self.publish();
            return;
        }
        self.release(swarm);
        self.attempt(swarm);
    }

    pub fn stop(&mut self, swarm: &mut Swarm<Behaviour>) {
        self.release(swarm);
        self.addrs.clear();
        self.failures = 0;
        self.due = None;
        self.publish();
    }

    fn release(&mut self, swarm: &mut Swarm<Behaviour>) {
        if let (Some(id), Some(peer)) = (self.listener.take(), self.relay) {
            if self.up {
                let _ = swarm.disconnect_peer_id(peer);
            } else {
                self.stale.push((id, peer));
            }
        }
        self.up = false;
    }

    pub fn attempt(&mut self, swarm: &mut Swarm<Behaviour>) {
        self.due = None;
        if self.addrs.is_empty() || self.listener.is_some() {
            return;
        }
        let addr = self.addrs[self.next % self.addrs.len()].clone();
        self.next = self.next.wrapping_add(1);
        self.relay = peer_of(&addr);
        match swarm.listen_on(addr.with(Protocol::P2pCircuit)) {
            Ok(id) if self.relay.is_some() => {
                self.listener = Some(id);
                self.publish();
            }
            _ => self.failed(),
        }
    }

    fn failed(&mut self) {
        self.failures = self.failures.saturating_add(1);
        self.due = Some(Instant::now() + backoff(self.failures));
        self.publish();
        if self.failures.is_multiple_of(UNREACHABLE_AFTER) {
            self.lost.notify_one();
        }
    }

    fn publish(&self) {
        let next = if self.addrs.is_empty() {
            Link::Idle
        } else if self.up {
            Link::Up
        } else {
            Link::Trying(self.failures)
        };
        let changed = {
            let mut link = self.link.lock();
            let changed = *link != next;
            *link = next;
            changed
        };
        if changed {
            super::changed();
        }
    }

    pub fn on_event(&mut self, swarm: &mut Swarm<Behaviour>, event: &SwarmEvent<BehaviourEvent>) {
        match event {
            SwarmEvent::Behaviour(BehaviourEvent::Relay(relay::client::Event::ReservationReqAccepted { relay_peer_id, .. })) => {
                if self.listener.is_some() && self.relay == Some(*relay_peer_id) {
                    self.up = true;
                    self.failures = 0;
                    self.publish();
                } else if let Some(at) = self.stale.iter().position(|(_, peer)| peer == relay_peer_id) {
                    let (_, peer) = self.stale.remove(at);
                    if self.relay != Some(peer) || self.listener.is_none() {
                        let _ = swarm.disconnect_peer_id(peer);
                    }
                }
            }
            SwarmEvent::ListenerClosed { listener_id, .. } => {
                self.stale.retain(|(id, _)| id != listener_id);
                if self.listener != Some(*listener_id) {
                    return;
                }
                self.listener = None;
                if std::mem::take(&mut self.up) {
                    self.failures = 0;
                    self.lost.notify_one();
                }
                if !self.addrs.is_empty() {
                    self.failed();
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use futures_util::StreamExt;
    use libp2p::swarm::SwarmEvent;
    use libp2p::{identity, noise, relay, tcp, yamux, Multiaddr, PeerId};
    use tokio::sync::mpsc;

    use super::super::managed::Relay;
    use super::super::{build, drive};
    use super::*;

    const BOUND: Duration = Duration::from_secs(10);

    fn free_port() -> u16 {
        std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port()
    }

    fn relay_server(key: identity::Keypair, port: u16, reserved: mpsc::UnboundedSender<PeerId>) -> tokio::task::JoinHandle<()> {
        let mut swarm = libp2p::SwarmBuilder::with_existing_identity(key)
            .with_tokio()
            .with_tcp(tcp::Config::default(), noise::Config::new, yamux::Config::default)
            .unwrap()
            .with_behaviour(|k| relay::Behaviour::new(k.public().to_peer_id(), relay::Config::default()))
            .unwrap_or_else(|never| match never {})
            .build();
        let addr: Multiaddr = format!("/ip4/127.0.0.1/tcp/{port}").parse().unwrap();
        swarm.listen_on(addr.clone()).unwrap();
        swarm.add_external_address(addr);
        tokio::spawn(async move {
            loop {
                if let SwarmEvent::Behaviour(relay::Event::ReservationReqAccepted { src_peer_id, .. }) = swarm.select_next_some().await {
                    let _ = reserved.send(src_peer_id);
                }
            }
        })
    }

    async fn reserved(rx: &mut mpsc::UnboundedReceiver<PeerId>, peer: PeerId, link: &Arc<Mutex<Link>>) {
        let seen = tokio::time::timeout(BOUND, async {
            while let Some(p) = rx.recv().await {
                if p == peer {
                    return true;
                }
            }
            false
        })
        .await
        .unwrap_or(false);
        assert!(seen, "no reservation within {BOUND:?}");
        let up = tokio::time::timeout(BOUND, async {
            while *link.lock() != Link::Up {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await;
        assert!(up.is_ok(), "the link never showed up: {:?}", *link.lock());
    }

    async fn woken(lost: &Notify) {
        assert!(tokio::time::timeout(BOUND, lost.notified()).await.is_ok(), "the managed loop was not woken");
    }

    #[test]
    fn retries_back_off_from_a_second_to_half_a_minute() {
        assert_eq!(backoff(1), Duration::from_secs(1));
        assert_eq!(backoff(3), Duration::from_secs(4));
        assert_eq!(backoff(40), Duration::from_secs(LAST_RETRY_SECS));
    }

    mod integration {
        use super::*;

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn the_desktop_reserves_again_after_the_relay_restarts_moves_or_is_unreachable() {
            let relay_key = identity::Keypair::generate_ed25519();
            let relay_peer = relay_key.public().to_peer_id();
            let at = |port: u16| -> Vec<Multiaddr> { vec![format!("/ip4/127.0.0.1/tcp/{port}/p2p/{relay_peer}").parse().unwrap()] };
            let key = identity::Keypair::generate_ed25519();
            let me = key.public().to_peer_id();
            let cert = libp2p_webrtc::tokio::Certificate::generate(&mut rand::rng()).unwrap();
            let (arrivals, _incoming) = mpsc::unbounded_channel();
            let swarm = build(key, cert, arrivals).unwrap();
            let link = Arc::new(Mutex::new(Link::Idle));
            let lost = Arc::new(Notify::new());
            let (_orders, orders_rx) = mpsc::unbounded_channel();
            let (relay, relay_rx) = mpsc::unbounded_channel();
            tokio::spawn(drive(swarm, orders_rx, relay_rx, Circuit::new(Arc::clone(&link), Arc::clone(&lost)), |_| {}));
            let (tx, mut rx) = mpsc::unbounded_channel();

            let first = free_port();
            relay.send(Relay::Listen(at(first))).unwrap();
            woken(&lost).await;
            assert!(matches!(*link.lock(), Link::Trying(n) if n >= UNREACHABLE_AFTER), "{:?}", *link.lock());

            let server = relay_server(relay_key.clone(), first, tx.clone());
            reserved(&mut rx, me, &link).await;

            server.abort();
            let _ = server.await;
            woken(&lost).await;
            let server = relay_server(relay_key.clone(), first, tx.clone());
            reserved(&mut rx, me, &link).await;

            server.abort();
            let _ = server.await;
            let second = free_port();
            let _server = relay_server(relay_key, second, tx);
            relay.send(Relay::Listen(at(second))).unwrap();
            reserved(&mut rx, me, &link).await;
        }
    }
}
