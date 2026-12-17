use std::net::IpAddr;

pub fn reachable(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => !v4.is_loopback() && !v4.is_unspecified() && !v4.is_link_local() && !v4.is_multicast() && !v4.is_broadcast(),
        IpAddr::V6(v6) => !v6.is_loopback() && !v6.is_unspecified() && !v6.is_multicast() && !v6.is_unicast_link_local(),
    }
}

pub fn all() -> Vec<IpAddr> {
    let mut found: Vec<IpAddr> = if_addrs::get_if_addrs().unwrap_or_default().into_iter().map(|interface| interface.ip()).filter(reachable).collect();
    found.sort_by_key(|ip| (ip.is_ipv6(), *ip));
    found.dedup();
    found
}

#[cfg(test)]
mod tests {
    use std::net::IpAddr;

    #[test]
    fn only_addresses_a_phone_can_dial_are_offered() {
        let keep = |s: &str| super::reachable(&s.parse::<IpAddr>().unwrap());
        assert!(keep("192.168.1.20") && keep("10.0.0.4") && keep("100.101.102.103") && keep("fd7a:115c:a1e0::1"));
        assert!(!keep("127.0.0.1") && !keep("0.0.0.0") && !keep("169.254.10.1") && !keep("::1") && !keep("fe80::1") && !keep("224.0.0.1"));
    }
}
