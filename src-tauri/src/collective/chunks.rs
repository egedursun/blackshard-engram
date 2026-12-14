use std::io::Read;

use chacha20poly1305::aead::{rand_core::RngCore, Aead, KeyInit, OsRng, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use hmac::{Mac, SimpleHmac};
use sha2::Sha256;
use zeroize::Zeroizing;

use crate::error::{AppError, AppResult};
use crate::vault::Vault;

pub const MIN_CHUNK: usize = 256 << 10;
pub const AVG_CHUNK: usize = 1 << 20;
pub const MAX_CHUNK: usize = 4 << 20;
const NONCE: usize = 24;
const TAG: usize = 16;

pub struct Keys {
    id: Zeroizing<[u8; 32]>,
    seal: XChaCha20Poly1305,
}

impl Keys {
    pub fn of(vault: &Vault) -> Self {
        let seal = vault.subkey("collective/chunk-seal");
        Self { id: vault.subkey("collective/chunk-id"), seal: XChaCha20Poly1305::new(seal.as_ref().into()) }
    }

    pub fn id_of(&self, plain: &[u8]) -> String {
        let mut mac = <SimpleHmac<Sha256> as Mac>::new_from_slice(self.id.as_ref()).expect("HMAC takes a key of any length");
        mac.update(plain);
        hex::encode(mac.finalize().into_bytes())
    }

    pub fn seal(&self, id: &str, plain: &[u8]) -> AppResult<Vec<u8>> {
        let mut nonce = [0u8; NONCE];
        OsRng.fill_bytes(&mut nonce);
        let sealed = self.seal.encrypt(XNonce::from_slice(&nonce), Payload { msg: plain, aad: id.as_bytes() }).map_err(|_| AppError::Internal(crate::t!("core.collective.seal_failed")))?;
        let mut out = Vec::with_capacity(NONCE + sealed.len());
        out.extend_from_slice(&nonce);
        out.extend_from_slice(&sealed);
        Ok(out)
    }

    pub fn open(&self, id: &str, sealed: &[u8]) -> AppResult<Vec<u8>> {
        if sealed.len() < NONCE + TAG {
            return Err(AppError::Validation(crate::t!("core.collective.corrupt")));
        }
        self.seal.decrypt(XNonce::from_slice(&sealed[..NONCE]), Payload { msg: &sealed[NONCE..], aad: id.as_bytes() }).map_err(|_| AppError::Validation(crate::t!("core.collective.corrupt")))
    }
}

pub fn sealed_size(plain: u64) -> u64 {
    plain + (NONCE + TAG) as u64
}

pub fn split<R: Read>(reader: R, mut each: impl FnMut(&[u8]) -> AppResult<()>) -> AppResult<()> {
    for chunk in fastcdc::v2020::StreamCDC::new(reader, MIN_CHUNK, AVG_CHUNK, MAX_CHUNK) {
        let chunk = chunk.map_err(|e| AppError::Io(std::io::Error::other(e.to_string())))?;
        each(&chunk.data)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunks_are_named_by_a_keyed_hash_and_sealed_to_their_name() {
        let vault = Vault::for_tests("0123456789abcdef0123456789abcdef");
        let keys = Keys::of(&vault);
        let id = keys.id_of("bir anı".as_bytes());
        assert_eq!(id, keys.id_of("bir anı".as_bytes()), "the same content gets the same name, so it is uploaded once");
        assert_ne!(id, Keys::of(&Vault::for_tests("0123456789abcdef0123456789abcdef")).id_of("bir anı".as_bytes()), "another profile's key names it differently");
        assert!(collective_protocol::api::is_chunk_id(&id));
        let sealed = keys.seal(&id, "bir anı".as_bytes()).unwrap();
        assert_eq!(sealed.len() as u64, sealed_size("bir anı".len() as u64));
        assert_eq!(keys.open(&id, &sealed).unwrap(), "bir anı".as_bytes());
        assert!(keys.open(&keys.id_of(b"other"), &sealed).is_err(), "a chunk cannot be passed off under another name");
        let mut tampered = sealed.clone();
        *tampered.last_mut().unwrap() ^= 1;
        assert!(keys.open(&id, &tampered).is_err());
    }

    #[test]
    fn splitting_follows_content_so_an_insertion_moves_only_nearby_cuts() {
        let mut seed = 0x9e37_79b9_7f4a_7c15u64;
        let mut data: Vec<u8> = (0..6_000_000)
            .map(|_| {
                seed ^= seed << 13;
                seed ^= seed >> 7;
                seed ^= seed << 17;
                (seed >> 24) as u8
            })
            .collect();
        let cut = |bytes: &[u8]| {
            let mut sizes = Vec::new();
            split(bytes, |c| {
                sizes.push(c.len());
                Ok(())
            })
            .unwrap();
            sizes
        };
        let before = cut(&data);
        assert_eq!(before.iter().sum::<usize>(), data.len());
        assert!(before.iter().all(|s| *s <= MAX_CHUNK));
        data.splice(10..10, b"yeni".iter().copied());
        let after = cut(&data);
        assert_eq!(before[1..], after[1..], "inserting a few bytes at the start changes only the first chunk");
    }
}
