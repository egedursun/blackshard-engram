use ed25519_dalek::SigningKey;
use serde::Deserialize;

use crate::{ErrorCode, Request};

pub const SIGNING: &str = include_str!("../vectors/signing.json");

#[derive(Deserialize, Clone, Debug)]
pub struct SigningVector {
    pub seed: String,
    pub public_key: String,
    pub method: String,
    pub path: String,
    pub id: String,
    pub protocol: u32,
    pub app_version: String,
    pub unix_seconds: i64,
    pub nonce: String,
    pub body: String,
    pub content_sha256: String,
    pub message_sha256: String,
    pub signature: String,
}

impl SigningVector {
    pub fn request(&self) -> Result<Request, ErrorCode> {
        let content_sha256 = hex::decode(&self.content_sha256).ok().and_then(|b| b.try_into().ok()).ok_or(ErrorCode::Malformed)?;
        Ok(Request { method: self.method.clone(), path: self.path.clone(), id: self.id.clone(), protocol: self.protocol, app_version: self.app_version.clone(), unix_seconds: self.unix_seconds, nonce: self.nonce.clone(), content_sha256 })
    }

    pub fn signing_key(&self) -> Option<SigningKey> {
        let seed: [u8; 32] = hex::decode(&self.seed).ok()?.try_into().ok()?;
        Some(SigningKey::from_bytes(&seed))
    }
}

pub fn signing() -> Result<Vec<SigningVector>, serde_json::Error> {
    serde_json::from_str(SIGNING)
}
