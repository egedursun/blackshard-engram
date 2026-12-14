use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use sha2::{Digest, Sha256};

use crate::ErrorCode;

pub const MAX_SKEW_SECS: u64 = 300;

const DOMAIN: &[u8] = b"blackshard-collective/request";

pub mod headers {
    pub const ID: &str = "x-blackshard-id";
    pub const PROTOCOL: &str = "x-blackshard-protocol";
    pub const APP_VERSION: &str = "x-blackshard-app-version";
    pub const TIMESTAMP: &str = "x-blackshard-timestamp";
    pub const SIGNATURE: &str = "x-blackshard-signature";
}

#[derive(Clone, Copy, Debug)]
pub struct Request<'a> {
    pub method: &'a str,
    pub path: &'a str,
    pub id: &'a str,
    pub protocol: u32,
    pub app_version: &'a str,
    pub timestamp: i64,
    pub body: &'a [u8],
}

impl Request<'_> {
    pub fn message(&self) -> Vec<u8> {
        let digest = Sha256::digest(self.body);
        let parts: [&[u8]; 8] = [DOMAIN, self.method.as_bytes(), self.path.as_bytes(), self.id.as_bytes(), &self.protocol.to_be_bytes(), self.app_version.as_bytes(), &self.timestamp.to_be_bytes(), digest.as_slice()];
        let mut message = Vec::with_capacity(parts.iter().map(|p| p.len() + 4).sum());
        for part in parts {
            message.extend_from_slice(&(part.len() as u32).to_be_bytes());
            message.extend_from_slice(part);
        }
        message
    }

    pub fn sign(&self, key: &SigningKey) -> String {
        hex::encode(key.sign(&self.message()).to_bytes())
    }

    pub fn verify(&self, key: &VerifyingKey, signature: &str, now: i64) -> Result<(), ErrorCode> {
        if now.abs_diff(self.timestamp) > MAX_SKEW_SECS {
            return Err(ErrorCode::StaleRequest);
        }
        let bytes: [u8; 64] = hex::decode(signature).ok().and_then(|b| b.try_into().ok()).ok_or(ErrorCode::Malformed)?;
        key.verify_strict(&self.message(), &Signature::from_bytes(&bytes)).map_err(|_| ErrorCode::BadSignature)
    }
}

pub fn public_key_hex(key: &VerifyingKey) -> String {
    hex::encode(key.as_bytes())
}

pub fn parse_public_key(text: &str) -> Result<VerifyingKey, ErrorCode> {
    let bytes: [u8; 32] = hex::decode(text).ok().and_then(|b| b.try_into().ok()).ok_or(ErrorCode::Malformed)?;
    VerifyingKey::from_bytes(&bytes).map_err(|_| ErrorCode::Malformed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vectors;

    #[test]
    fn every_vector_signs_to_the_recorded_signature_and_verifies() {
        let all = vectors::signing().unwrap();
        assert!(!all.is_empty());
        for v in &all {
            let key = v.signing_key().unwrap();
            assert_eq!(public_key_hex(&key.verifying_key()), v.public_key);
            assert_eq!(v.request().sign(&key), v.signature);
            assert_eq!(v.request().verify(&parse_public_key(&v.public_key).unwrap(), &v.signature, v.timestamp), Ok(()));
        }
    }

    #[test]
    fn changing_any_signed_part_breaks_the_signature() {
        let v = &vectors::signing().unwrap()[1];
        let key = parse_public_key(&v.public_key).unwrap();
        let base = v.request();
        let changed = [
            Request { method: "PUT", ..base },
            Request { path: "/v1/other", ..base },
            Request { id: "ffffffffffffffffffffffffffffffff", ..base },
            Request { protocol: base.protocol + 1, ..base },
            Request { app_version: "0.0.0", ..base },
            Request { timestamp: base.timestamp + 1, ..base },
            Request { body: b"{}", ..base },
        ];
        for request in changed {
            assert_eq!(request.verify(&key, &v.signature, v.timestamp), Err(ErrorCode::BadSignature), "{request:?}");
        }
    }

    #[test]
    fn a_request_outside_the_time_window_or_with_a_garbled_signature_is_refused() {
        let v = &vectors::signing().unwrap()[0];
        let key = parse_public_key(&v.public_key).unwrap();
        let skew = MAX_SKEW_SECS as i64;
        assert_eq!(v.request().verify(&key, &v.signature, v.timestamp + skew), Ok(()));
        assert_eq!(v.request().verify(&key, &v.signature, v.timestamp + skew + 1), Err(ErrorCode::StaleRequest));
        assert_eq!(v.request().verify(&key, &v.signature, v.timestamp - skew - 1), Err(ErrorCode::StaleRequest));
        assert_eq!(v.request().verify(&key, "zz", v.timestamp), Err(ErrorCode::Malformed));
        assert_eq!(parse_public_key("00"), Err(ErrorCode::Malformed));
    }
}
