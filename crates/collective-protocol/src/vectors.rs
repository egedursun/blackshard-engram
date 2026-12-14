use ed25519_dalek::SigningKey;
use serde::Deserialize;

use crate::Request;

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
    pub timestamp: i64,
    pub body: String,
    pub signature: String,
}

impl SigningVector {
    pub fn request(&self) -> Request<'_> {
        Request { method: &self.method, path: &self.path, id: &self.id, protocol: self.protocol, app_version: &self.app_version, timestamp: self.timestamp, body: self.body.as_bytes() }
    }

    pub fn signing_key(&self) -> Option<SigningKey> {
        let seed: [u8; 32] = hex::decode(&self.seed).ok()?.try_into().ok()?;
        Some(SigningKey::from_bytes(&seed))
    }
}

pub fn signing() -> Result<Vec<SigningVector>, serde_json::Error> {
    serde_json::from_str(SIGNING)
}
