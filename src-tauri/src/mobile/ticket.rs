use std::net::IpAddr;

use libp2p::multiaddr::Protocol;
use libp2p::{Multiaddr, PeerId};

use crate::error::{AppError, AppResult};

pub const VERSION: char = '2';
const CHUNK: usize = 7;
const WIDTHS: [usize; CHUNK + 1] = [0, 3, 5, 8, 10, 13, 15, 17];
const MANAGED: u8 = 1;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Ticket {
    pub peer: Vec<u8>,
    pub certhash: Vec<u8>,
    pub port: u16,
    pub token: Vec<u8>,
    pub ips: Vec<IpAddr>,
    pub managed: bool,
    pub relays: Vec<Vec<u8>>,
    pub stun: Vec<String>,
    pub collective: Option<String>,
    pub tunnel: Option<String>,
}

fn too_long() -> AppError {
    AppError::Internal("pairing code field too long".into())
}

pub fn certhash_bytes(text: &str) -> Option<Vec<u8>> {
    let address: Multiaddr = format!("/certhash/{text}").parse().ok()?;
    address.iter().find_map(|p| match p {
        Protocol::Certhash(hash) => Some(hash.to_bytes()),
        _ => None,
    })
}

pub fn relay_bytes(relay: &str) -> Option<Vec<u8>> {
    relay.parse::<Multiaddr>().ok().map(|address| address.to_vec())
}

pub fn peer_bytes(peer: &PeerId) -> Vec<u8> {
    peer.to_bytes()
}

fn field(out: &mut Vec<u8>, bytes: &[u8]) -> AppResult<()> {
    out.push(u8::try_from(bytes.len()).map_err(|_| too_long())?);
    out.extend_from_slice(bytes);
    Ok(())
}

fn fields<'a>(out: &mut Vec<u8>, items: impl ExactSizeIterator<Item = &'a [u8]>) -> AppResult<()> {
    out.push(u8::try_from(items.len()).map_err(|_| too_long())?);
    for item in items {
        field(out, item)?;
    }
    Ok(())
}

pub fn bytes(ticket: &Ticket) -> AppResult<Vec<u8>> {
    let mut out = vec![if ticket.managed { MANAGED } else { 0 }];
    field(&mut out, &ticket.peer)?;
    field(&mut out, &ticket.certhash)?;
    out.extend_from_slice(&ticket.port.to_be_bytes());
    field(&mut out, &ticket.token)?;
    let ips: Vec<Vec<u8>> = ticket
        .ips
        .iter()
        .map(|ip| match ip {
            IpAddr::V4(v4) => v4.octets().to_vec(),
            IpAddr::V6(v6) => v6.octets().to_vec(),
        })
        .collect();
    fields(&mut out, ips.iter().map(Vec::as_slice))?;
    fields(&mut out, ticket.relays.iter().map(Vec::as_slice))?;
    fields(&mut out, ticket.stun.iter().map(|s| s.as_bytes()))?;
    field(&mut out, ticket.collective.as_deref().unwrap_or_default().as_bytes())?;
    field(&mut out, ticket.tunnel.as_deref().unwrap_or_default().as_bytes())?;
    Ok(out)
}

pub fn digits(bytes: &[u8]) -> String {
    bytes
        .chunks(CHUNK)
        .map(|chunk| {
            let value = chunk.iter().fold(0u64, |acc, b| (acc << 8) | u64::from(*b));
            format!("{value:0width$}", width = WIDTHS[chunk.len()])
        })
        .collect()
}

pub fn encode(ticket: &Ticket) -> AppResult<String> {
    Ok(format!("{VERSION}{}", digits(&bytes(ticket)?)))
}

#[derive(serde::Serialize)]
struct Legacy<'a> {
    v: u8,
    p: &'a str,
    n: &'a str,
    k: String,
    c: String,
    o: u16,
    i: Vec<String>,
    t: String,
    m: &'static str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    r: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    s: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    x: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    w: Option<&'a str>,
}

pub fn legacy(ticket: &Ticket, profile: &str, name: &str) -> AppResult<String> {
    let url_safe = |bytes: &[u8]| base64::Engine::encode(&base64::engine::general_purpose::URL_SAFE_NO_PAD, bytes);
    let peer = PeerId::from_bytes(&ticket.peer).map_err(|e| AppError::Internal(e.to_string()))?;
    let code = Legacy {
        v: 1,
        p: profile,
        n: name,
        k: peer.to_string(),
        c: format!("u{}", url_safe(&ticket.certhash)),
        o: ticket.port,
        i: ticket.ips.iter().map(ToString::to_string).collect(),
        t: url_safe(&ticket.token),
        m: if ticket.managed { "managed" } else { "local" },
        r: ticket.relays.iter().filter_map(|raw| Multiaddr::try_from(raw.clone()).ok()).map(|address| address.to_string()).collect(),
        s: ticket.stun.clone(),
        x: ticket.collective.as_deref(),
        w: ticket.tunnel.as_deref(),
    };
    let json = serde_json::to_vec(&code).map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(format!("p={}", url_safe(&json)))
}

#[cfg(test)]
pub fn undigits(text: &str) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut rest = text;
    while !rest.is_empty() {
        let width = rest.len().min(WIDTHS[CHUNK]);
        let count = WIDTHS.iter().position(|w| *w == width).filter(|c| *c > 0)?;
        let (chunk, tail) = rest.split_at(width);
        let value: u64 = chunk.parse().ok()?;
        if count < CHUNK && value >> (8 * count) != 0 {
            return None;
        }
        out.extend_from_slice(&value.to_be_bytes()[8 - count..]);
        rest = tail;
    }
    Some(out)
}

#[cfg(test)]
pub fn decode(code: &str) -> Option<Ticket> {
    struct Reader<'a>(&'a [u8]);
    impl Reader<'_> {
        fn take(&mut self, n: usize) -> Option<Vec<u8>> {
            if self.0.len() < n {
                return None;
            }
            let (head, tail) = self.0.split_at(n);
            self.0 = tail;
            Some(head.to_vec())
        }
        fn field(&mut self) -> Option<Vec<u8>> {
            let n = usize::from(*self.take(1)?.first()?);
            self.take(n)
        }
        fn fields(&mut self) -> Option<Vec<Vec<u8>>> {
            let n = *self.take(1)?.first()?;
            (0..n).map(|_| self.field()).collect()
        }
        fn text(&mut self) -> Option<Option<String>> {
            let raw = String::from_utf8(self.field()?).ok()?;
            Some(Some(raw).filter(|s| !s.is_empty()))
        }
    }
    let bytes = undigits(code.strip_prefix(VERSION)?)?;
    let mut r = Reader(&bytes);
    let flags = *r.take(1)?.first()?;
    let peer = r.field()?;
    let certhash = r.field()?;
    let port = u16::from_be_bytes(r.take(2)?.try_into().ok()?);
    let token = r.field()?;
    let ips = r
        .fields()?
        .into_iter()
        .map(|raw| match raw.len() {
            4 => <[u8; 4]>::try_from(raw).ok().map(IpAddr::from),
            16 => <[u8; 16]>::try_from(raw).ok().map(IpAddr::from),
            _ => None,
        })
        .collect::<Option<Vec<_>>>()?;
    let relays = r.fields()?;
    let stun = r.fields()?.into_iter().map(String::from_utf8).collect::<Result<Vec<_>, _>>().ok()?;
    let collective = r.text()?;
    let tunnel = r.text()?;
    r.0.is_empty().then_some(Ticket { peer, certhash, port, token, ips, managed: flags & MANAGED != 0, relays, stun, collective, tunnel })
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) fn sample(managed: bool) -> Ticket {
        let peer: PeerId = "12D3KooWBjWsBC6wBqeEMh8AWt23QrVF4v79hugxX7LV5cS44SRM".parse().unwrap();
        let relay = "/ip4/192.168.1.110/udp/4002/webrtc-direct/certhash/uEiClPMp1kK7vozeNc8tUWS3ZDoiQMoHLYuW-gdnaQ8pafQ/p2p/12D3KooWCJM2CgDuY2Uo28UqrAQAKNiSpVH4ej2kGbjGSupvQs5E";
        Ticket {
            peer: peer_bytes(&peer),
            certhash: certhash_bytes("uEiBSNtN0x2gfVR4GhMNaimz0zZVnTNL5kQx_7rcu1-zcyg").unwrap(),
            port: 60241,
            token: (0u8..16).collect(),
            ips: vec!["192.168.1.110".parse().unwrap(), "fd00::1:2".parse().unwrap(), "127.0.0.1".parse().unwrap()],
            managed,
            relays: if managed { vec![relay_bytes(relay).unwrap()] } else { Vec::new() },
            stun: if managed { vec!["stun:192.168.1.110:3478".into()] } else { Vec::new() },
            collective: managed.then(|| "https://collective.example.org".into()),
            tunnel: Some("self-cooked-drew-spears.trycloudflare.com".into()),
        }
    }

    #[test]
    fn every_byte_count_has_its_own_digit_count_so_the_digits_read_back() {
        for n in 0..40usize {
            let bytes: Vec<u8> = (0..n).map(|i| if i % 3 == 0 { 255 } else { (i * 37) as u8 }).collect();
            let text = digits(&bytes);
            assert!(text.bytes().all(|b| b.is_ascii_digit()));
            assert_eq!(undigits(&text).as_deref(), Some(bytes.as_slice()), "{n} bytes");
        }
        assert_eq!(digits(&[0xff; 7]), "72057594037927935");
        assert_eq!(digits(&[0, 1]), "00001");
        assert!(undigits("1234").is_none(), "no byte count takes four digits");
        assert!(undigits("256").is_none(), "three digits hold one byte");
    }

    #[test]
    fn a_ticket_reads_back_field_by_field() {
        for managed in [false, true] {
            let ticket = sample(managed);
            let code = encode(&ticket).unwrap();
            assert!(code.starts_with(VERSION) && code[1..].bytes().all(|b| b.is_ascii_digit()));
            assert_eq!(decode(&code), Some(ticket));
        }
        assert!(decode("1123").is_none(), "another version");
        let mut long = sample(true);
        long.tunnel = Some("x".repeat(300));
        assert!(encode(&long).is_err(), "a field longer than its length byte is refused");
    }

    #[test]
    fn the_json_code_names_the_same_computer_for_phones_that_read_only_it() {
        let ticket = sample(true);
        let code = legacy(&ticket, "profile-id", "Deniz Aksu").unwrap();
        let json: serde_json::Value = serde_json::from_slice(&base64::Engine::decode(&base64::engine::general_purpose::URL_SAFE_NO_PAD, code.strip_prefix("p=").unwrap()).unwrap()).unwrap();
        assert_eq!(json["v"], 1);
        assert_eq!(json["k"], "12D3KooWBjWsBC6wBqeEMh8AWt23QrVF4v79hugxX7LV5cS44SRM");
        assert_eq!(json["c"], "uEiBSNtN0x2gfVR4GhMNaimz0zZVnTNL5kQx_7rcu1-zcyg");
        assert_eq!(json["o"], 60241);
        assert_eq!(json["i"], serde_json::json!(["192.168.1.110", "fd00::1:2", "127.0.0.1"]));
        assert_eq!(json["t"], "AAECAwQFBgcICQoLDA0ODw");
        assert_eq!(json["m"], "managed");
        assert_eq!(json["r"], serde_json::json!(["/ip4/192.168.1.110/udp/4002/webrtc-direct/certhash/uEiClPMp1kK7vozeNc8tUWS3ZDoiQMoHLYuW-gdnaQ8pafQ/p2p/12D3KooWCJM2CgDuY2Uo28UqrAQAKNiSpVH4ej2kGbjGSupvQs5E"]));
        assert_eq!((json["s"][0].as_str(), json["x"].as_str(), json["w"].as_str(), json["n"].as_str(), json["p"].as_str()), (Some("stun:192.168.1.110:3478"), Some("https://collective.example.org"), Some("self-cooked-drew-spears.trycloudflare.com"), Some("Deniz Aksu"), Some("profile-id")));
        let local: serde_json::Value = serde_json::from_slice(&base64::Engine::decode(&base64::engine::general_purpose::URL_SAFE_NO_PAD, legacy(&sample(false), "p", "n").unwrap().strip_prefix("p=").unwrap()).unwrap()).unwrap();
        assert!(local.get("r").is_none() && local.get("s").is_none() && local.get("x").is_none());
    }

    #[test]
    fn the_phone_reads_the_same_code() {
        let fixture = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/mobile/ticket.fixture.txt")).unwrap();
        let lines: Vec<&str> = fixture.lines().collect();
        assert_eq!(lines, [encode(&sample(true)).unwrap(), encode(&sample(false)).unwrap()], "src/mobile/ticket.fixture.txt holds the managed and the local code the phone tests decode");
    }

    #[test]
    fn a_compact_code_makes_a_small_symbol_with_its_quiet_zone() {
        let url = |code: &str| format!("{}#{code}", super::super::PWA_URL);
        let managed = url(&encode(&sample(true)).unwrap());
        let local = url(&encode(&sample(false)).unwrap());
        let width = |url: &str| qrcode::QrCode::with_error_correction_level(url.as_bytes(), super::super::QR_LEVEL).unwrap().width();
        assert!(width(&managed) <= 69, "managed is version 13 or below, not 23: {}", width(&managed));
        assert!(width(&local) <= 53, "local is version 9 or below: {}", width(&local));
        let svg = super::super::qr_svg(&managed).unwrap();
        let modules = width(&managed) + 8;
        assert!(svg.contains(&format!("viewBox=\"0 0 {modules} {modules}\"")), "four light modules on every side");
    }
}
