use serde_json::{json, Value};

use crate::messages::Attachment;
use crate::protocol::{MessageStatus, MessageView, Role};
use crate::text::{for_agent, Code};

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn base64(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        for (i, shift) in [18, 12, 6, 0].into_iter().enumerate() {
            if i <= chunk.len() {
                out.push(ALPHABET[((n >> shift) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

pub fn encoded_len(bytes: usize) -> usize {
    bytes.div_ceil(3) * 4
}

pub fn is_image(mime: &str) -> bool {
    matches!(mime, "image/jpeg" | "image/png" | "image/webp" | "image/gif")
}

pub struct Sent<'a> {
    pub message: &'a MessageView,
    pub attachments: Vec<(&'a Attachment, Vec<u8>)>,
}

fn kept(m: &MessageView) -> bool {
    match (m.role, m.status) {
        (Role::Person, MessageStatus::Done) => true,
        (Role::Agent, MessageStatus::Done | MessageStatus::Silent) => true,
        (Role::Agent, MessageStatus::Partial) => !m.text.trim().is_empty(),
        _ => false,
    }
}

fn old_turn(m: &MessageView) -> Value {
    match m.role {
        Role::Person => {
            let mut text = m.text.clone();
            let showed = for_agent(Code::Showed);
            for a in &m.attachments {
                if !text.is_empty() {
                    text.push('\n');
                }
                text.push_str(&format!("({showed}: {})", a.name));
            }
            json!({ "role": "user", "content": text })
        }
        Role::Agent => {
            let content = if m.status == MessageStatus::Silent { "" } else { m.text.as_str() };
            json!({ "role": "assistant", "content": content })
        }
    }
}

fn new_turn(sent: &Sent) -> Value {
    if sent.attachments.is_empty() {
        return json!({ "role": "user", "content": sent.message.text });
    }
    let mut parts = Vec::new();
    if !sent.message.text.trim().is_empty() {
        parts.push(json!({ "type": "text", "text": sent.message.text }));
    }
    for (a, bytes) in &sent.attachments {
        let data = format!("data:{};base64,{}", a.mime, base64(bytes));
        if is_image(&a.mime) {
            parts.push(json!({ "type": "image_url", "image_url": { "url": data } }));
        } else {
            parts.push(json!({ "type": "file", "file": { "filename": a.name, "file_data": data } }));
        }
    }
    json!({ "role": "user", "content": parts })
}

pub fn messages(earlier: &[MessageView], compact: Option<&(i64, String)>, sent: &Sent) -> Vec<Value> {
    let earlier: Vec<&MessageView> = earlier.iter().filter(|m| m.seq < sent.message.seq).collect();
    let mut out = Vec::new();
    let first = earlier.first().copied();
    if let Some(first) = first.filter(|m| kept(m)) {
        out.push(old_turn(first));
    }
    let after = match compact {
        Some((to_seq, summary)) => {
            out.push(json!({ "role": "user", "content": format!("{}\n\n{summary}", for_agent(Code::SummaryHeader)) }));
            *to_seq
        }
        None => first.map(|m| m.seq).unwrap_or(0),
    };
    for m in earlier.iter().skip(1).filter(|m| m.seq > after && kept(m)) {
        out.push(old_turn(m));
    }
    out.push(new_turn(sent));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_matches_the_standard_alphabet_and_padding() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
        assert_eq!(base64(&[0xff, 0xfe, 0x00, 0x10]), "//4AEA==");
        assert_eq!(encoded_len(4), 8);
    }
}
