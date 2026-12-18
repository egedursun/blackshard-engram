use serde::{Deserialize, Serialize};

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

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct GrantRequest {
    pub peer: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Grant {
    pub relay_peer: String,
    pub relay_certhash: String,
    pub turn_username: String,
    pub turn_credential: String,
    pub expires_at: i64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub relay_ips: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Availability {
    Ready,
    Balance,
    Sync,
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

pub fn stun(ip: std::net::IpAddr) -> String {
    format!("stun:{}:{TURN_PORT}", host(ip))
}

pub fn turn(ip: std::net::IpAddr) -> String {
    format!("turn:{}:{TURN_PORT}?transport=udp", host(ip))
}

fn family(ip: std::net::IpAddr) -> &'static str {
    if ip.is_ipv4() { "ip4" } else { "ip6" }
}

fn host(ip: std::net::IpAddr) -> String {
    match ip {
        std::net::IpAddr::V4(v4) => v4.to_string(),
        std::net::IpAddr::V6(v6) => format!("[{v6}]"),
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
        assert_eq!(turn(v6), "turn:[2001:db8::1]:3478?transport=udp");
        assert_eq!(serde_json::to_string(&Availability::Balance).unwrap(), "\"balance\"");
        assert_eq!(serde_json::from_str::<Availability>("\"later\"").unwrap(), Availability::Unknown);
    }
}
