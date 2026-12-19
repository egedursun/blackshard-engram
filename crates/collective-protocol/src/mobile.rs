use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};

use crate::ErrorCode;

pub const RELAY_TCP_PORT: u16 = 4001;
pub const RELAY_UDP_PORT: u16 = 4002;
pub const TURN_PORT: u16 = 3478;
pub const TURN_REALM: &str = "blackshard";

pub mod paths {
    pub const GRANT: &str = "/v1/copies/{id}/mobile";
    pub const STATUS: &str = "/v1/mobile/{peer}";

    pub fn grant(copy: &str) -> String {
        format!("/v1/copies/{copy}/mobile")
    }

    pub fn status(peer: &str) -> String {
        format!("/v1/mobile/{peer}")
    }
}

pub const GRANT_PROOF_WINDOW_MINUTES: i64 = 5;
const GRANT_DOMAIN: &str = "blackshard-mobile-grant/1";
const ED25519_PEER_PREFIX: [u8; 6] = [0x00, 0x24, 0x08, 0x01, 0x12, 0x20];
const BASE58: &[u8; 58] = b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct GrantProof {
    pub minute: i64,
    pub signature: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct GrantRequest {
    pub peer: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub proof: Option<GrantProof>,
}

pub fn grant_message(copy: &str, peer: &str, minute: i64) -> String {
    format!("{GRANT_DOMAIN}:{copy}:{peer}:{minute}")
}

fn base58(text: &str) -> Option<Vec<u8>> {
    let mut out: Vec<u8> = Vec::with_capacity(text.len());
    for c in text.bytes() {
        let mut carry = BASE58.iter().position(|b| *b == c)? as u32;
        for byte in out.iter_mut().rev() {
            carry += u32::from(*byte) * 58;
            *byte = (carry & 0xff) as u8;
            carry >>= 8;
        }
        while carry > 0 {
            out.insert(0, (carry & 0xff) as u8);
            carry >>= 8;
        }
    }
    let zeros = text.bytes().take_while(|b| *b == b'1').count();
    let mut full = vec![0u8; zeros];
    full.extend(out);
    Some(full)
}

pub fn peer_key(peer: &str) -> Option<VerifyingKey> {
    let bytes = base58(peer)?;
    let key: [u8; 32] = bytes.strip_prefix(&ED25519_PEER_PREFIX[..])?.try_into().ok()?;
    VerifyingKey::from_bytes(&key).ok()
}

pub fn prove_grant(copy: &str, peer: &str, key: &SigningKey, unix_seconds: i64) -> GrantProof {
    let minute = unix_seconds.div_euclid(60);
    GrantProof { minute, signature: hex::encode(key.sign(grant_message(copy, peer, minute).as_bytes()).to_bytes()) }
}

pub fn verify_grant(copy: &str, request: &GrantRequest, unix_seconds: i64) -> Result<(), ErrorCode> {
    let proof = request.proof.as_ref().ok_or(ErrorCode::BadSignature)?;
    if (proof.minute - unix_seconds.div_euclid(60)).abs() > GRANT_PROOF_WINDOW_MINUTES {
        return Err(ErrorCode::StaleRequest);
    }
    let key = peer_key(&request.peer).ok_or(ErrorCode::Malformed)?;
    let bytes: [u8; 64] = hex::decode(&proof.signature).ok().and_then(|b| b.try_into().ok()).ok_or(ErrorCode::BadSignature)?;
    key.verify(grant_message(copy, &request.peer, proof.minute).as_bytes(), &Signature::from_bytes(&bytes)).map_err(|_| ErrorCode::BadSignature)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Grant {
    pub relay_peer: String,
    pub relay_certhash: String,
    pub turn_username: String,
    pub turn_credential: String,
    pub expires_at: i64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub relay_hosts: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Availability {
    Ready,
    Balance,
    Sync,
    Rotated,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Status {
    pub availability: Availability,
}

pub fn relay_tcp(ip: std::net::IpAddr, peer: &str) -> String {
    format!("/{}/{ip}/tcp/{RELAY_TCP_PORT}/p2p/{peer}", family(ip))
}

pub fn relay_webrtc(ip: std::net::IpAddr, certhash: &str, peer: &str) -> String {
    format!("/{}/{ip}/udp/{RELAY_UDP_PORT}/webrtc-direct/certhash/{certhash}/p2p/{peer}", family(ip))
}

pub fn stun(host: &str) -> String {
    format!("stun:{}:{TURN_PORT}", url_host(host))
}

pub fn turn(host: &str) -> String {
    format!("turn:{}:{TURN_PORT}?transport=udp", url_host(host))
}

pub fn relay_host(raw: &str) -> Option<String> {
    let host = raw.trim();
    let bare = host.strip_prefix('[').and_then(|h| h.strip_suffix(']')).unwrap_or(host);
    if let Ok(ip) = bare.parse::<std::net::IpAddr>() {
        return Some(ip.to_string());
    }
    if bare != host {
        return None;
    }
    let name = host.strip_suffix('.').unwrap_or(host).to_ascii_lowercase();
    let label = |l: &str| !l.is_empty() && l.len() <= 63 && !l.starts_with('-') && !l.ends_with('-') && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    let numeric = name.rsplit('.').next().is_some_and(|tld| tld.bytes().all(|b| b.is_ascii_digit()));
    (!name.is_empty() && name.len() <= 253 && name.split('.').all(label) && !numeric).then_some(name)
}

fn family(ip: std::net::IpAddr) -> &'static str {
    if ip.is_ipv4() { "ip4" } else { "ip6" }
}

fn url_host(host: &str) -> String {
    match host.parse::<std::net::Ipv6Addr>() {
        Ok(v6) => format!("[{v6}]"),
        Err(_) => host.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_name_the_family_and_the_fixed_ports() {
        let v4: std::net::IpAddr = "203.0.113.7".parse().unwrap();
        let v6: std::net::IpAddr = "2001:db8::1".parse().unwrap();
        assert_eq!(relay_tcp(v4, "P"), "/ip4/203.0.113.7/tcp/4001/p2p/P");
        assert_eq!(relay_webrtc(v6, "H", "P"), "/ip6/2001:db8::1/udp/4002/webrtc-direct/certhash/H/p2p/P");
        assert_eq!(turn("2001:db8::1"), "turn:[2001:db8::1]:3478?transport=udp");
        assert_eq!(stun("collective.example.com"), "stun:collective.example.com:3478");
        assert_eq!(turn("203.0.113.7"), "turn:203.0.113.7:3478?transport=udp");
        assert_eq!(serde_json::to_string(&Availability::Balance).unwrap(), "\"balance\"");
        assert_eq!(serde_json::from_str::<Availability>("\"later\"").unwrap(), Availability::Unknown);
        assert_eq!(serde_json::to_string(&Availability::Rotated).unwrap(), "\"rotated\"");
    }

    #[test]
    fn relay_hosts_are_ip_literals_or_dns_names() {
        assert_eq!(relay_host(" Collective.Example.COM. ").as_deref(), Some("collective.example.com"));
        assert_eq!(relay_host("[2001:DB8::1]").as_deref(), Some("2001:db8::1"));
        assert_eq!(relay_host("203.0.113.7").as_deref(), Some("203.0.113.7"));
        assert_eq!(relay_host("localhost").as_deref(), Some("localhost"));
        for bad in ["", "203.0.113.999", "a..b", "-a.example", "host:4001", "https://x.example", "[x.example]", "a b.example", &"a".repeat(64)] {
            assert_eq!(relay_host(bad), None, "{bad}");
        }
    }

    const SEED: [u8; 32] = [7u8; 32];
    const COPY: &str = "0123456789abcdef0123456789abcdef";

    fn peer_of(key: &SigningKey) -> String {
        let mut bytes = ED25519_PEER_PREFIX.to_vec();
        bytes.extend(key.verifying_key().to_bytes());
        let mut digits: Vec<u8> = Vec::new();
        for byte in &bytes {
            let mut carry = u32::from(*byte);
            for d in digits.iter_mut().rev() {
                carry += u32::from(*d) << 8;
                *d = (carry % 58) as u8;
                carry /= 58;
            }
            while carry > 0 {
                digits.insert(0, (carry % 58) as u8);
                carry /= 58;
            }
        }
        let zeros = bytes.iter().take_while(|b| **b == 0).count();
        "1".repeat(zeros) + &digits.iter().map(|d| BASE58[*d as usize] as char).collect::<String>()
    }

    #[test]
    fn a_grant_proof_is_bound_to_the_copy_the_peer_and_the_minute() {
        let key = SigningKey::from_bytes(&SEED);
        let peer = peer_of(&key);
        assert!(peer.starts_with("12D3KooW"), "{peer}");
        assert_eq!(peer_key(&peer).unwrap(), key.verifying_key());
        let now = 1_766_000_000;
        let request = GrantRequest { peer: peer.clone(), proof: Some(prove_grant(COPY, &peer, &key, now)) };
        assert_eq!(request.proof.as_ref().unwrap().minute, now / 60);
        assert_eq!(verify_grant(COPY, &request, now), Ok(()));
        assert_eq!(verify_grant(COPY, &request, now + GRANT_PROOF_WINDOW_MINUTES * 60), Ok(()));
        assert_eq!(verify_grant(COPY, &request, now + (GRANT_PROOF_WINDOW_MINUTES + 1) * 60), Err(ErrorCode::StaleRequest));
        assert_eq!(verify_grant("ffffffffffffffffffffffffffffffff", &request, now), Err(ErrorCode::BadSignature), "a proof for another copy");
        let other = SigningKey::from_bytes(&[9u8; 32]);
        let stolen = GrantRequest { peer: peer_of(&other), proof: request.proof.clone() };
        assert_eq!(verify_grant(COPY, &stolen, now), Err(ErrorCode::BadSignature), "a proof does not move to another peer");
        let forged = GrantRequest { peer: peer.clone(), proof: Some(prove_grant(COPY, &peer, &other, now)) };
        assert_eq!(verify_grant(COPY, &forged, now), Err(ErrorCode::BadSignature), "only the peer's own key proves it");
        assert_eq!(verify_grant(COPY, &GrantRequest { peer: peer.clone(), proof: None }, now), Err(ErrorCode::BadSignature));
        assert_eq!(verify_grant(COPY, &GrantRequest { peer: "QmNotAnEd25519Peer".into(), proof: request.proof.clone() }, now), Err(ErrorCode::Malformed));
        assert_eq!(verify_grant(COPY, &GrantRequest { peer: peer.clone(), proof: Some(GrantProof { minute: now / 60, signature: "zz".into() }) }, now), Err(ErrorCode::BadSignature));
        assert!(peer_key("0OIl").is_none());
    }

    #[test]
    fn the_grant_proof_matches_its_published_vector() {
        let key = SigningKey::from_bytes(&SEED);
        let peer = peer_of(&key);
        let proof = prove_grant(COPY, &peer, &key, 1_766_000_000);
        assert_eq!(grant_message(COPY, &peer, proof.minute), format!("blackshard-mobile-grant/1:{COPY}:{peer}:29433333"));
        assert_eq!(peer, "12D3KooWRawPbxPtP1eZaJpumGnyWX2DcUyd3RQnydr3eAto4Az7");
        assert_eq!(proof.signature, "99fa6481e100985e06e880a0a56370e5742b79169aa0715be356ed99669ac2ec8e8ff79c10819f21696eb085b7422db3b25602e44fb646a592cba9dcb564220d");
    }

    #[test]
    fn an_old_grant_request_still_reads_and_a_new_one_names_its_proof() {
        let old: GrantRequest = serde_json::from_str(r#"{"peer":"P"}"#).unwrap();
        assert_eq!(old, GrantRequest { peer: "P".into(), proof: None });
        assert_eq!(serde_json::to_string(&old).unwrap(), r#"{"peer":"P"}"#);
        let new = GrantRequest { peer: "P".into(), proof: Some(GrantProof { minute: 3, signature: "ab".into() }) };
        assert_eq!(serde_json::to_string(&new).unwrap(), r#"{"peer":"P","proof":{"minute":3,"signature":"ab"}}"#);
    }

    #[test]
    fn a_grant_round_trips_with_its_hosts_and_reads_without_them() {
        let grant = Grant { relay_peer: "P".into(), relay_certhash: "H".into(), turn_username: "1:c".into(), turn_credential: "x".into(), expires_at: 7, relay_hosts: vec!["collective.example.com".into(), "2001:db8::1".into()] };
        let text = serde_json::to_string(&grant).unwrap();
        assert!(text.contains("\"relay_hosts\":[\"collective.example.com\",\"2001:db8::1\"]"));
        assert_eq!(serde_json::from_str::<Grant>(&text).unwrap(), grant);
        let bare: Grant = serde_json::from_str(r#"{"relay_peer":"P","relay_certhash":"H","turn_username":"1:c","turn_credential":"x","expires_at":7}"#).unwrap();
        assert!(bare.relay_hosts.is_empty());
    }
}
