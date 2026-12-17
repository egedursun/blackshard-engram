use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use sha2::{Digest, Sha256};

use crate::ErrorCode;

pub const MAX_SKEW_SECS: u64 = 300;

const DOMAIN: &[u8] = b"blackshard-collective/request";

pub mod headers {
    pub const PROTOCOL: &str = "x-blackshard-protocol";
    pub const ID: &str = "x-blackshard-id";
    pub const APP_VERSION: &str = "x-blackshard-app-version";
    pub const RULES: &str = "x-blackshard-rules";
    pub const TIMESTAMP: &str = "x-blackshard-timestamp";
    pub const NONCE: &str = "x-blackshard-nonce";
    pub const CONTENT_SHA256: &str = "x-blackshard-content-sha256";
    pub const SIGNATURE: &str = "x-blackshard-signature";
}

#[derive(Clone, Default)]
pub struct ContentDigest(Sha256);

impl ContentDigest {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn update(&mut self, bytes: &[u8]) {
        self.0.update(bytes);
    }

    pub fn finish(self) -> [u8; 32] {
        self.0.finalize().into()
    }
}

pub fn content_digest(bytes: &[u8]) -> [u8; 32] {
    let mut digest = ContentDigest::new();
    digest.update(bytes);
    digest.finish()
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Request {
    pub method: String,
    pub path: String,
    pub id: String,
    pub protocol: u32,
    pub app_version: String,
    pub unix_seconds: i64,
    pub nonce: String,
    pub content_sha256: [u8; 32],
}

impl Request {
    pub fn message(&self) -> Vec<u8> {
        let parts: [&[u8]; 9] = [DOMAIN, self.method.as_bytes(), self.path.as_bytes(), self.id.as_bytes(), &self.protocol.to_be_bytes(), self.app_version.as_bytes(), &self.unix_seconds.to_be_bytes(), self.nonce.as_bytes(), &self.content_sha256];
        let mut message = Vec::with_capacity(parts.iter().map(|p| p.len() + 4).sum());
        for part in parts {
            message.extend_from_slice(&(part.len() as u32).to_be_bytes());
            message.extend_from_slice(part);
        }
        message
    }

    pub fn sign(self, key: &SigningKey) -> Result<Signed, ErrorCode> {
        self.check()?;
        let signature = key.sign(&self.message()).to_bytes();
        Ok(Signed { request: self, signature })
    }

    fn check(&self) -> Result<(), ErrorCode> {
        let method = !self.method.is_empty() && self.method.bytes().all(|b| b.is_ascii_uppercase());
        let path = self.path.starts_with('/') && self.path.bytes().all(|b| b.is_ascii_graphic());
        let version = !self.app_version.is_empty() && self.app_version.bytes().all(|b| b.is_ascii_graphic());
        if method && path && version && is_id(&self.id) && is_nonce(&self.nonce) {
            Ok(())
        } else {
            Err(ErrorCode::Malformed)
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Signed {
    request: Request,
    signature: [u8; 64],
}

impl Signed {
    pub fn request(&self) -> &Request {
        &self.request
    }

    pub fn signature_hex(&self) -> String {
        hex::encode(self.signature)
    }

    pub fn headers(&self) -> [(&'static str, String); 7] {
        let r = &self.request;
        [
            (headers::PROTOCOL, r.protocol.to_string()),
            (headers::ID, r.id.clone()),
            (headers::APP_VERSION, r.app_version.clone()),
            (headers::TIMESTAMP, r.unix_seconds.to_string()),
            (headers::NONCE, r.nonce.clone()),
            (headers::CONTENT_SHA256, hex::encode(r.content_sha256)),
            (headers::SIGNATURE, self.signature_hex()),
        ]
    }

    pub fn sent_headers(&self) -> Vec<(&'static str, String)> {
        let mut out = self.headers().to_vec();
        out.push((headers::RULES, crate::rules::fingerprint().to_string()));
        out
    }

    pub fn from_headers<'a>(method: &str, path: &str, header: impl Fn(&str) -> Option<&'a str>) -> Result<Self, ErrorCode> {
        let text = |name: &str| header(name).ok_or(ErrorCode::Malformed);
        let request = Request {
            method: method.to_string(),
            path: path.to_string(),
            id: text(headers::ID)?.to_string(),
            protocol: protocol_of(&header)?,
            app_version: text(headers::APP_VERSION)?.to_string(),
            unix_seconds: canonical(text(headers::TIMESTAMP)?)?,
            nonce: text(headers::NONCE)?.to_string(),
            content_sha256: lower_hex_bytes(text(headers::CONTENT_SHA256)?)?,
        };
        request.check()?;
        let signature = lower_hex_bytes(text(headers::SIGNATURE)?)?;
        Ok(Self { request, signature })
    }

    pub fn verify(&self, key: &VerifyingKey, now_unix_seconds: i64) -> Result<(), ErrorCode> {
        if now_unix_seconds.abs_diff(self.request.unix_seconds) > MAX_SKEW_SECS {
            return Err(ErrorCode::StaleRequest);
        }
        key.verify_strict(&self.request.message(), &Signature::from_bytes(&self.signature)).map_err(|_| ErrorCode::BadSignature)
    }

    pub fn content_matches(&self, digest: &[u8; 32]) -> Result<(), ErrorCode> {
        if &self.request.content_sha256 == digest {
            Ok(())
        } else {
            Err(ErrorCode::ContentMismatch)
        }
    }
}

pub fn protocol_of<'a>(header: impl Fn(&str) -> Option<&'a str>) -> Result<u32, ErrorCode> {
    canonical(header(headers::PROTOCOL).ok_or(ErrorCode::Malformed)?)
}

fn canonical<T: std::str::FromStr + ToString>(text: &str) -> Result<T, ErrorCode> {
    let value: T = text.parse().map_err(|_| ErrorCode::Malformed)?;
    if value.to_string() == text {
        Ok(value)
    } else {
        Err(ErrorCode::Malformed)
    }
}

pub fn is_id(text: &str) -> bool {
    is_lower_hex(text, 32)
}

pub fn is_nonce(text: &str) -> bool {
    is_lower_hex(text, 32)
}

fn is_lower_hex(text: &str, len: usize) -> bool {
    text.len() == len && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn lower_hex_bytes<const N: usize>(text: &str) -> Result<[u8; N], ErrorCode> {
    if !is_lower_hex(text, N * 2) {
        return Err(ErrorCode::Malformed);
    }
    hex::decode(text).ok().and_then(|b| b.try_into().ok()).ok_or(ErrorCode::Malformed)
}

pub fn public_key_hex(key: &VerifyingKey) -> String {
    hex::encode(key.as_bytes())
}

pub fn parse_public_key(text: &str) -> Result<VerifyingKey, ErrorCode> {
    VerifyingKey::from_bytes(&lower_hex_bytes(text)?).map_err(|_| ErrorCode::Malformed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vectors;

    fn first_with_body() -> vectors::SigningVector {
        vectors::signing().unwrap().into_iter().find(|v| !v.body.is_empty()).unwrap()
    }

    fn lookup<'p>(pairs: &'p [(&'static str, String)]) -> impl Fn(&str) -> Option<&'p str> + 'p {
        move |name| pairs.iter().find(|(n, _)| *n == name).map(|(_, v)| v.as_str())
    }

    #[test]
    fn every_vector_matches_its_recorded_digest_message_and_signature() {
        let all = vectors::signing().unwrap();
        assert!(all.len() >= 3);
        for v in &all {
            let key = v.signing_key().unwrap();
            assert_eq!(public_key_hex(&key.verifying_key()), v.public_key);
            assert_eq!(hex::encode(content_digest(v.body.as_bytes())), v.content_sha256);
            let request = v.request().unwrap();
            assert_eq!(hex::encode(Sha256::digest(request.message())), v.message_sha256);
            let signed = request.sign(&key).unwrap();
            assert_eq!(signed.signature_hex(), v.signature);
            assert_eq!(signed.verify(&parse_public_key(&v.public_key).unwrap(), v.unix_seconds), Ok(()));
        }
    }

    #[test]
    fn headers_written_by_the_client_parse_back_to_the_same_signed_request() {
        for v in vectors::signing().unwrap() {
            let signed = v.request().unwrap().sign(&v.signing_key().unwrap()).unwrap();
            let pairs = signed.headers();
            assert_eq!(Signed::from_headers(&v.method, &v.path, lookup(&pairs)), Ok(signed));
        }
    }

    #[test]
    fn every_signed_request_carries_the_rules_it_was_built_with() {
        let v = &vectors::signing().unwrap()[0];
        let sent = v.request().unwrap().sign(&v.signing_key().unwrap()).unwrap().sent_headers();
        assert!(sent.contains(&(headers::RULES, crate::rules::fingerprint().to_string())));
    }

    #[test]
    fn changing_any_signed_part_breaks_the_signature() {
        let v = first_with_body();
        let signed = v.request().unwrap().sign(&v.signing_key().unwrap()).unwrap();
        let key = parse_public_key(&v.public_key).unwrap();
        let base = signed.request().clone();
        let changed = [
            Request { method: "PUT".into(), ..base.clone() },
            Request { path: "/v1/other".into(), ..base.clone() },
            Request { id: "ffffffffffffffffffffffffffffffff".into(), ..base.clone() },
            Request { protocol: base.protocol + 1, ..base.clone() },
            Request { app_version: "0.0.0".into(), ..base.clone() },
            Request { unix_seconds: base.unix_seconds + 1, ..base.clone() },
            Request { nonce: "00000000000000000000000000000000".into(), ..base.clone() },
            Request { content_sha256: content_digest(b"{}"), ..base.clone() },
        ];
        for request in changed {
            let forged = Signed { request, ..signed.clone() };
            assert_eq!(forged.verify(&key, v.unix_seconds), Err(ErrorCode::BadSignature), "{:?}", forged.request());
        }
    }

    #[test]
    fn the_body_must_match_the_signed_digest() {
        let v = first_with_body();
        let signed = v.request().unwrap().sign(&v.signing_key().unwrap()).unwrap();
        let mut streamed = ContentDigest::new();
        for piece in v.body.as_bytes().chunks(3) {
            streamed.update(piece);
        }
        assert_eq!(signed.content_matches(&streamed.finish()), Ok(()));
        assert_eq!(signed.content_matches(&content_digest(b"{}")), Err(ErrorCode::ContentMismatch));
    }

    #[test]
    fn a_request_outside_the_time_window_is_refused() {
        let v = first_with_body();
        let signed = v.request().unwrap().sign(&v.signing_key().unwrap()).unwrap();
        let key = parse_public_key(&v.public_key).unwrap();
        let skew = MAX_SKEW_SECS as i64;
        assert_eq!(signed.verify(&key, v.unix_seconds + skew), Ok(()));
        assert_eq!(signed.verify(&key, v.unix_seconds - skew), Ok(()));
        assert_eq!(signed.verify(&key, v.unix_seconds + skew + 1), Err(ErrorCode::StaleRequest));
        assert_eq!(signed.verify(&key, v.unix_seconds - skew - 1), Err(ErrorCode::StaleRequest));
    }

    #[test]
    fn malformed_requests_are_refused_on_both_sides() {
        let v = first_with_body();
        let key = v.signing_key().unwrap();
        let base = v.request().unwrap();
        for bad in [
            Request { id: base.id.to_uppercase(), ..base.clone() },
            Request { id: base.id[1..].into(), ..base.clone() },
            Request { nonce: "nonce".into(), ..base.clone() },
            Request { method: "post".into(), ..base.clone() },
            Request { path: "v1/x".into(), ..base.clone() },
            Request { path: "/v1/a b".into(), ..base.clone() },
            Request { app_version: "1.0 beta".into(), ..base.clone() },
            Request { app_version: String::new(), ..base.clone() },
        ] {
            assert_eq!(bad.sign(&key), Err(ErrorCode::Malformed));
        }
        let pairs = base.sign(&key).unwrap().headers();
        for (name, value) in [(headers::SIGNATURE, "AB".repeat(64)), (headers::CONTENT_SHA256, "00".into()), (headers::TIMESTAMP, "soon".into()), (headers::TIMESTAMP, format!("+{}", v.unix_seconds)), (headers::PROTOCOL, "+1".into()), (headers::PROTOCOL, "01".into()), (headers::PROTOCOL, String::new()), (headers::NONCE, "x".repeat(32))] {
            let broken: Vec<_> = pairs.iter().map(|(n, v)| (*n, if *n == name { value.clone() } else { v.clone() })).collect();
            assert_eq!(Signed::from_headers(&v.method, &v.path, lookup(&broken)), Err(ErrorCode::Malformed), "{name}");
        }
        for missing in pairs.iter().map(|(n, _)| *n) {
            let without: Vec<_> = pairs.iter().filter(|(n, _)| *n != missing).cloned().collect();
            assert_eq!(Signed::from_headers(&v.method, &v.path, lookup(&without)), Err(ErrorCode::Malformed), "{missing}");
        }
        assert_eq!(parse_public_key("00"), Err(ErrorCode::Malformed));
    }

    #[test]
    fn the_wire_names_and_the_time_window_stay_fixed() {
        let names = [headers::PROTOCOL, headers::ID, headers::APP_VERSION, headers::TIMESTAMP, headers::NONCE, headers::CONTENT_SHA256, headers::SIGNATURE];
        assert_eq!(names, ["x-blackshard-protocol", "x-blackshard-id", "x-blackshard-app-version", "x-blackshard-timestamp", "x-blackshard-nonce", "x-blackshard-content-sha256", "x-blackshard-signature"]);
        assert_eq!(MAX_SKEW_SECS, 300);
        assert_eq!(crate::VERSION_PATH, "/v1/version");
    }

    #[test]
    fn the_protocol_header_is_read_on_its_own() {
        let only = [(headers::PROTOCOL, "7".to_string())];
        assert_eq!(protocol_of(lookup(&only)), Ok(7));
        assert_eq!(protocol_of(lookup(&[])), Err(ErrorCode::Malformed));
    }
}
