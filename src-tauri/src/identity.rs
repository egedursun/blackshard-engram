use chacha20poly1305::aead::{rand_core::RngCore, OsRng};
use collective_protocol::SigningKey;
use zeroize::Zeroizing;

use crate::error::AppResult;
use crate::vault::Vault;

pub const SECRET: &str = "engram-identity";

pub struct Sealed {
    pub public: Vec<u8>,
    pub nonce: Vec<u8>,
    pub secret: Vec<u8>,
}

pub fn create(vault: &Vault) -> AppResult<Sealed> {
    let mut seed = Zeroizing::new([0u8; 32]);
    OsRng.fill_bytes(seed.as_mut());
    let public = SigningKey::from_bytes(&seed).verifying_key().to_bytes().to_vec();
    let (nonce, secret) = vault.encrypt(SECRET, seed.as_ref())?;
    Ok(Sealed { public, nonce, secret })
}

pub fn signing_key(vault: &Vault, sealed: &Sealed) -> AppResult<SigningKey> {
    let seed = vault.decrypt(SECRET, &sealed.nonce, &sealed.secret)?;
    let seed: [u8; 32] = seed.as_slice().try_into().map_err(|_| crate::error::AppError::Internal(crate::t!("core.vault.secret_corrupt")))?;
    let key = SigningKey::from_bytes(&seed);
    if key.verifying_key().as_bytes().as_slice() != sealed.public.as_slice() {
        return Err(crate::error::AppError::Internal(crate::t!("core.vault.secret_corrupt")));
    }
    Ok(key)
}
