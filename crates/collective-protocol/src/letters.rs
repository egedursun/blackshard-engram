use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

const DOMAIN: &[u8] = b"blackshard-collective/letter";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct FileDigest {
    pub name: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct LetterProof {
    pub message: String,
    pub sender: String,
    pub text: String,
    #[serde(default)]
    pub files: Vec<FileDigest>,
    pub signature: String,
}

pub fn file_digest(name: &str, bytes: &[u8]) -> FileDigest {
    FileDigest { name: name.to_string(), size: bytes.len() as u64, sha256: hex::encode(Sha256::digest(bytes)) }
}

pub fn letter_digest(message: &str, text: &str, files: &[FileDigest]) -> [u8; 32] {
    let mut digest = Sha256::new();
    digest.update(DOMAIN);
    for part in [message.as_bytes(), text.as_bytes()] {
        digest.update((part.len() as u64).to_be_bytes());
        digest.update(part);
    }
    digest.update((files.len() as u64).to_be_bytes());
    for file in files {
        digest.update((file.name.len() as u64).to_be_bytes());
        digest.update(file.name.as_bytes());
        digest.update(file.size.to_be_bytes());
        digest.update(file.sha256.as_bytes());
    }
    digest.finalize().into()
}

pub fn sign_letter(key: &SigningKey, message: &str, text: &str, files: &[FileDigest]) -> String {
    hex::encode(key.sign(&letter_digest(message, text, files)).to_bytes())
}

impl LetterProof {
    pub fn verify(&self, sender_key: &VerifyingKey) -> bool {
        let Ok(bytes) = hex::decode(&self.signature) else { return false };
        let Ok(array) = <[u8; 64]>::try_from(bytes.as_slice()) else { return false };
        sender_key.verify(&letter_digest(&self.message, &self.text, &self.files), &Signature::from_bytes(&array)).is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_letter_signature_proves_the_sender_and_breaks_on_any_change() {
        let alice = SigningKey::from_bytes(&[1; 32]);
        let bob = SigningKey::from_bytes(&[2; 32]);
        let files = vec![file_digest("a.txt", b"hello")];
        let proof = LetterProof { message: "m1".into(), sender: "alice".into(), text: "hi".into(), files: files.clone(), signature: sign_letter(&alice, "m1", "hi", &files) };
        assert!(proof.verify(&alice.verifying_key()));
        assert!(!proof.verify(&bob.verifying_key()), "another key does not verify");
        assert!(!LetterProof { text: "hi!".into(), ..proof.clone() }.verify(&alice.verifying_key()), "changed text fails");
        assert!(!LetterProof { message: "m2".into(), ..proof.clone() }.verify(&alice.verifying_key()), "another message id fails");
        assert!(!LetterProof { files: vec![file_digest("a.txt", b"hellO")], ..proof }.verify(&alice.verifying_key()), "a changed file fails");
    }
}
