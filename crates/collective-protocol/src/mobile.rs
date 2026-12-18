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
