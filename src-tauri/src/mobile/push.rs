use aes_gcm::aead::{Aead, KeyInit};
use base64::Engine;
use p256::ecdsa::signature::Signer;
use p256::elliptic_curve::sec1::ToEncodedPoint;

use crate::error::{AppError, AppResult};

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::URL_SAFE_NO_PAD;
const RECORD_SIZE: u32 = 4096;
const TOKEN_HOURS: i64 = 12;
const TTL_SECONDS: u32 = 86_400;
const CONTACT: &str = "https://egedursun.github.io/blackshard-engram";

fn secret_key() -> p256::SecretKey {
    loop {
        let mut bytes = [0u8; 32];
        rand::Rng::fill_bytes(&mut rand::rng(), &mut bytes);
        if let Ok(key) = p256::SecretKey::from_slice(&bytes) {
            return key;
        }
    }
}

pub fn new_key() -> Vec<u8> {
    secret_key().to_bytes().to_vec()
}

pub fn public_key(private: &[u8]) -> AppResult<String> {
    let key = p256::SecretKey::from_slice(private).map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(B64.encode(key.public_key().to_encoded_point(false).as_bytes()))
}

fn hkdf(salt: &[u8], ikm: &[u8], info: &[u8], out: &mut [u8]) -> AppResult<()> {
    hkdf::Hkdf::<sha2::Sha256>::new(Some(salt), ikm).expand(info, out).map_err(|e| AppError::Internal(e.to_string()))
}

pub fn encrypt(p256dh: &str, auth: &str, payload: &[u8]) -> AppResult<Vec<u8>> {
    let receiver_bytes = B64.decode(p256dh.trim_end_matches('=')).map_err(|e| AppError::Internal(e.to_string()))?;
    let auth = B64.decode(auth.trim_end_matches('=')).map_err(|e| AppError::Internal(e.to_string()))?;
    let receiver = p256::PublicKey::from_sec1_bytes(&receiver_bytes).map_err(|e| AppError::Internal(e.to_string()))?;
    let sender = secret_key();
    let sender_public = sender.public_key().to_encoded_point(false);
    let shared = p256::ecdh::diffie_hellman(sender.to_nonzero_scalar(), receiver.as_affine());
    let mut info = b"WebPush: info\0".to_vec();
    info.extend_from_slice(&receiver_bytes);
    info.extend_from_slice(sender_public.as_bytes());
    let mut ikm = [0u8; 32];
    hkdf(&auth, shared.raw_secret_bytes(), &info, &mut ikm)?;
    let mut salt = [0u8; 16];
    rand::Rng::fill_bytes(&mut rand::rng(), &mut salt);
    let mut cek = [0u8; 16];
    hkdf(&salt, &ikm, b"Content-Encoding: aes128gcm\0", &mut cek)?;
    let mut nonce = [0u8; 12];
    hkdf(&salt, &ikm, b"Content-Encoding: nonce\0", &mut nonce)?;
    let mut plain = payload.to_vec();
    plain.push(2);
    let cipher = aes_gcm::Aes128Gcm::new_from_slice(&cek).map_err(|e| AppError::Internal(e.to_string()))?;
    let sealed = cipher.encrypt(aes_gcm::Nonce::from_slice(&nonce), plain.as_ref()).map_err(|e| AppError::Internal(e.to_string()))?;
    let mut body = salt.to_vec();
    body.extend_from_slice(&RECORD_SIZE.to_be_bytes());
    body.push(sender_public.as_bytes().len() as u8);
    body.extend_from_slice(sender_public.as_bytes());
    body.extend_from_slice(&sealed);
    Ok(body)
}

pub fn authorization(private: &[u8], endpoint: &str, now_ms: i64) -> AppResult<String> {
    let url = url::Url::parse(endpoint).map_err(|e| AppError::Internal(e.to_string()))?;
    let audience = url.origin().ascii_serialization();
    let header = B64.encode(br#"{"typ":"JWT","alg":"ES256"}"#);
    let claims = B64.encode(serde_json::json!({ "aud": audience, "exp": now_ms / 1000 + TOKEN_HOURS * 3600, "sub": CONTACT }).to_string());
    let signing = format!("{header}.{claims}");
    let key = p256::ecdsa::SigningKey::from_slice(private).map_err(|e| AppError::Internal(e.to_string()))?;
    let signature: p256::ecdsa::Signature = key.sign(signing.as_bytes());
    Ok(format!("vapid t={signing}.{}, k={}", B64.encode(signature.to_bytes()), public_key(private)?))
}

#[derive(Debug, PartialEq, Eq)]
pub enum Sent {
    Delivered,
    Gone,
    Failed,
}

pub async fn send(private: &[u8], push: &super::secrets::Push, payload: &serde_json::Value, now_ms: i64) -> AppResult<Sent> {
    let body = encrypt(&push.p256dh, &push.auth, payload.to_string().as_bytes())?;
    let response = reqwest::Client::new()
        .post(&push.endpoint)
        .header("Content-Encoding", "aes128gcm")
        .header("Content-Type", "application/octet-stream")
        .header("TTL", TTL_SECONDS.to_string())
        .header("Urgency", "high")
        .header("Authorization", authorization(private, &push.endpoint, now_ms)?)
        .body(body)
        .send()
        .await
        .map_err(AppError::Network)?;
    Ok(match response.status().as_u16() {
        200..=299 => Sent::Delivered,
        404 | 410 => Sent::Gone,
        _ => Sent::Failed,
    })
}

#[cfg(test)]
mod tests {
    use aes_gcm::aead::{Aead, KeyInit};
    use base64::Engine;
    use p256::elliptic_curve::sec1::ToEncodedPoint;

    #[test]
    fn a_phone_holding_its_keys_can_open_the_message_and_check_the_desktop_signature() {
        let phone = super::secret_key();
        let phone_public = phone.public_key().to_encoded_point(false);
        let auth = [7u8; 16];
        let body = super::encrypt(&super::B64.encode(phone_public.as_bytes()), &super::B64.encode(auth), b"{\"title\":\"Deniz\"}").unwrap();
        let (salt, rest) = body.split_at(16);
        let id_len = rest[4] as usize;
        let sender = p256::PublicKey::from_sec1_bytes(&rest[5..5 + id_len]).unwrap();
        let sealed = &rest[5 + id_len..];
        let shared = p256::ecdh::diffie_hellman(phone.to_nonzero_scalar(), sender.as_affine());
        let mut info = b"WebPush: info\0".to_vec();
        info.extend_from_slice(phone_public.as_bytes());
        info.extend_from_slice(sender.to_encoded_point(false).as_bytes());
        let mut ikm = [0u8; 32];
        super::hkdf(&auth, shared.raw_secret_bytes(), &info, &mut ikm).unwrap();
        let (mut cek, mut nonce) = ([0u8; 16], [0u8; 12]);
        super::hkdf(salt, &ikm, b"Content-Encoding: aes128gcm\0", &mut cek).unwrap();
        super::hkdf(salt, &ikm, b"Content-Encoding: nonce\0", &mut nonce).unwrap();
        let plain = aes_gcm::Aes128Gcm::new_from_slice(&cek).unwrap().decrypt(aes_gcm::Nonce::from_slice(&nonce), sealed).unwrap();
        assert_eq!(&plain[..plain.len() - 1], b"{\"title\":\"Deniz\"}");
        assert_eq!(plain.last(), Some(&2));

        let vapid = super::new_key();
        let header = super::authorization(&vapid, "https://web.push.apple.com/abc", 1_000_000).unwrap();
        let token = header.strip_prefix("vapid t=").unwrap().split(", k=").next().unwrap();
        let mut parts = token.split('.');
        let (h, c, s) = (parts.next().unwrap(), parts.next().unwrap(), parts.next().unwrap());
        let claims: serde_json::Value = serde_json::from_slice(&super::B64.decode(c).unwrap()).unwrap();
        assert_eq!(claims["aud"], "https://web.push.apple.com");
        use p256::ecdsa::signature::Verifier;
        let key = p256::ecdsa::VerifyingKey::from(p256::SecretKey::from_slice(&vapid).unwrap().public_key());
        let signature = p256::ecdsa::Signature::from_slice(&super::B64.decode(s).unwrap()).unwrap();
        assert!(key.verify(format!("{h}.{c}").as_bytes(), &signature).is_ok());
    }
}
