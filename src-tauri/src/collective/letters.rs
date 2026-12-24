use collective_protocol::letters::{file_digest, sign_letter, FileDigest, LetterProof};
use collective_protocol::{SigningKey, VerifyingKey};
use crypto_box::aead::{Aead, AeadCore, OsRng};
use crypto_box::{ChaChaBox, PublicKey, SecretKey};
use serde::{Deserialize, Serialize};

const NONCE: usize = 24;
const VERSION: u8 = 1;

fn secret_of(key: &SigningKey) -> SecretKey {
    SecretKey::from(key.to_scalar_bytes())
}

fn public_of(key: &VerifyingKey) -> PublicKey {
    PublicKey::from(key.to_montgomery().to_bytes())
}

pub fn verifying_key(hex_key: &str) -> Result<VerifyingKey, String> {
    collective_protocol::parse_public_key(hex_key).map_err(|_| "bad public key".to_string())
}

pub fn seal(from: &SigningKey, to: &VerifyingKey, message: &str, plain: &[u8]) -> Result<Vec<u8>, String> {
    let boxed = ChaChaBox::new(&public_of(to), &secret_of(from));
    let nonce = ChaChaBox::generate_nonce(&mut OsRng);
    let mut framed = Vec::with_capacity(plain.len() + message.len() + 2);
    framed.push(message.len() as u8);
    framed.extend_from_slice(message.as_bytes());
    framed.extend_from_slice(plain);
    let sealed = boxed.encrypt(&nonce, framed.as_slice()).map_err(|_| "could not seal".to_string())?;
    let mut out = Vec::with_capacity(1 + NONCE + sealed.len());
    out.push(VERSION);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&sealed);
    Ok(out)
}

pub fn open(to: &SigningKey, from: &VerifyingKey, message: &str, sealed: &[u8]) -> Result<Vec<u8>, String> {
    if sealed.len() < 1 + NONCE || sealed[0] != VERSION {
        return Err("unreadable message".into());
    }
    let boxed = ChaChaBox::new(&public_of(from), &secret_of(to));
    let nonce = crypto_box::Nonce::from_slice(&sealed[1..1 + NONCE]);
    let framed = boxed.decrypt(nonce, &sealed[1 + NONCE..]).map_err(|_| "unreadable message".to_string())?;
    let len = *framed.first().ok_or("unreadable message")? as usize;
    if framed.len() < 1 + len || &framed[1..1 + len] != message.as_bytes() {
        return Err("message doesn't belong here".into());
    }
    Ok(framed[1 + len..].to_vec())
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct FileHead {
    pub name: String,
    pub mime: String,
    pub size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
pub struct Head {
    pub text: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<FileHead>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub voice: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub face: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub usage: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signature: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub room: Option<RoomHead>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub piece_of: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
pub struct RoomPerson {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub specters: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
pub struct RoomLine {
    pub from: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub to: Vec<String>,
    pub text: String,
    #[serde(default)]
    pub files: Vec<u32>,
    #[serde(default)]
    pub delivered: bool,
    pub at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
pub struct RoomHead {
    pub id: String,
    pub people: Vec<RoomPerson>,
    pub to: Vec<String>,
    #[serde(default)]
    pub said: Vec<RoomLine>,
    #[serde(default)]
    pub own: u32,
    #[serde(default)]
    pub pieces: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Seal {
    Signed,
    Unsigned,
    Invalid,
}

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Letter {
    pub head: Head,
    pub files: Vec<Vec<u8>>,
}

impl Letter {
    pub fn text(text: impl Into<String>) -> Self {
        Self { head: Head { text: text.into(), ..Head::default() }, files: Vec::new() }
    }

    pub fn digests(&self) -> Vec<FileDigest> {
        self.head.files.iter().zip(&self.files).map(|(head, bytes)| file_digest(&head.name, bytes)).collect()
    }

    pub fn signed(&self, key: &SigningKey, message: &str) -> Self {
        let mut out = self.clone();
        out.head.signature = Some(sign_letter(key, message, &self.head.text, &self.digests()));
        out
    }

    pub fn proof(&self, message: &str, sender: &str) -> Option<LetterProof> {
        let signature = self.head.signature.clone()?;
        Some(LetterProof { message: message.to_string(), sender: sender.to_string(), text: self.head.text.clone(), files: self.digests(), signature })
    }

    pub fn signed_by(&self, message: &str, key: &VerifyingKey) -> bool {
        self.proof(message, "").is_some_and(|proof| proof.verify(key))
    }

    pub fn seal(&self, message: &str, sender_key: &str) -> Seal {
        if self.head.signature.is_none() {
            return Seal::Unsigned;
        }
        match verifying_key(sender_key) {
            Ok(key) if self.signed_by(message, &key) => Seal::Signed,
            _ => Seal::Invalid,
        }
    }

    pub fn encode(&self) -> Result<Vec<u8>, String> {
        if self.head.files.len() != self.files.len() || self.head.files.iter().zip(&self.files).any(|(h, b)| h.size != b.len() as u64) {
            return Err("files don't match their description".into());
        }
        let head = serde_json::to_vec(&self.head).map_err(|e| e.to_string())?;
        let mut out = Vec::with_capacity(4 + head.len() + self.files.iter().map(Vec::len).sum::<usize>());
        out.extend_from_slice(&(head.len() as u32).to_be_bytes());
        out.extend_from_slice(&head);
        for file in &self.files {
            out.extend_from_slice(file);
        }
        Ok(out)
    }

    pub fn decode(bytes: &[u8]) -> Result<Self, String> {
        let len = u32::from_be_bytes(bytes.get(..4).ok_or("short letter")?.try_into().map_err(|_| "short letter")?) as usize;
        let head: Head = serde_json::from_slice(bytes.get(4..4 + len).ok_or("short letter")?).map_err(|e| e.to_string())?;
        let mut at = 4 + len;
        let mut files = Vec::with_capacity(head.files.len());
        for file in &head.files {
            let end = at.checked_add(file.size as usize).ok_or("bad letter")?;
            files.push(bytes.get(at..end).ok_or("short letter")?.to_vec());
            at = end;
        }
        if at != bytes.len() {
            return Err("trailing bytes".into());
        }
        Ok(Self { head, files })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_recipient_opens_a_letter_and_only_for_the_message_it_was_sealed_for() {
        let (alice, bob, eve) = (SigningKey::from_bytes(&[1; 32]), SigningKey::from_bytes(&[2; 32]), SigningKey::from_bytes(&[3; 32]));
        let mut letter = Letter::text("Merhaba, Rust derleyicileri hakkında bir sorum var.");
        letter.head.files.push(FileHead { name: "notlar.txt".into(), mime: "text/plain".into(), size: 3, kind: None });
        letter.files.push(b"abc".to_vec());
        let sealed = seal(&alice, &bob.verifying_key(), "m1", &letter.encode().unwrap()).unwrap();
        let opened = open(&bob, &alice.verifying_key(), "m1", &sealed).unwrap();
        assert_eq!(Letter::decode(&opened).unwrap(), letter);
        assert!(open(&eve, &alice.verifying_key(), "m1", &sealed).is_err(), "nobody else can read it");
        assert!(open(&bob, &eve.verifying_key(), "m1", &sealed).is_err(), "it proves who sealed it");
        assert!(open(&bob, &alice.verifying_key(), "m2", &sealed).is_err(), "it can't be replayed as another message");
        let mut broken = sealed.clone();
        *broken.last_mut().unwrap() ^= 1;
        assert!(open(&bob, &alice.verifying_key(), "m1", &broken).is_err());
    }
}
