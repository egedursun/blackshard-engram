use serde_json::{json, Value};

use crate::memory::kept;
use crate::messages::Attachment;
use crate::protocol::{MessageStatus, MessageView, Role};
use crate::text::{say, Code, Lang};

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

pub fn sniffed_image(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        Some("image/png")
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

pub fn uploaded_mime(declared: &str, bytes: &[u8]) -> String {
    match sniffed_image(bytes) {
        Some(found) => found.to_string(),
        None if is_image(declared) => "application/octet-stream".to_string(),
        None => declared.to_string(),
    }
}

pub fn audio_format(mime: &str) -> Option<&'static str> {
    let base = mime.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    Some(match base.as_str() {
        "audio/wav" | "audio/x-wav" | "audio/wave" | "audio/vnd.wave" => "wav",
        "audio/mpeg" | "audio/mp3" => "mp3",
        "audio/mp4" | "audio/x-m4a" | "audio/m4a" => "m4a",
        "audio/aac" | "audio/x-aac" => "aac",
        "audio/flac" | "audio/x-flac" => "flac",
        "audio/ogg" => "ogg",
        "audio/opus" => "opus",
        "audio/webm" => "webm",
        _ => return None,
    })
}

pub struct Sent<'a> {
    pub message: &'a MessageView,
    pub attachments: Vec<(&'a Attachment, Vec<u8>)>,
}

fn old_turn(m: &MessageView, lang: Lang) -> Value {
    match m.role {
        Role::Robots => json!({ "role": "user", "content": m.text }),
        Role::Engram | Role::Notice => json!({ "role": "user", "content": crate::mirror::model_text(m, lang) }),
        Role::Person => {
            let mut text = m.text.clone();
            let showed = say(Code::Showed, lang);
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
        } else if let Some(format) = audio_format(&a.mime) {
            parts.push(json!({ "type": "input_audio", "input_audio": { "data": base64(bytes), "format": format } }));
        } else {
            parts.push(json!({ "type": "file", "file": { "filename": a.name, "file_data": data } }));
        }
    }
    json!({ "role": "user", "content": parts })
}

pub fn blackshard(prefs: Option<&crate::prefs::Stored>, context_tokens: Option<u32>) -> Value {
    let mut out = serde_json::Map::new();
    if let Some(tokens) = context_tokens {
        out.insert("context_tokens".into(), json!(tokens));
    }
    if let Some(chat) = prefs.and_then(|p| p.chat) {
        out.insert("max_turns".into(), json!(chat.max_turns));
        out.insert("query_count".into(), json!(chat.query_count));
        out.insert("retrieval_size".into(), json!(chat.retrieval_size));
        out.insert("association".into(), json!(chat.association));
        out.insert("association_size".into(), json!(chat.association_size));
    }
    if let Some(specter) = prefs.and_then(|p| p.specter.as_deref()) {
        out.insert("specter".into(), json!(specter));
    }
    Value::Object(out)
}

pub fn messages(earlier: &[MessageView], compact: Option<&(i64, String)>, sent: &Sent, lang: Lang) -> Vec<Value> {
    let earlier: Vec<&MessageView> = earlier.iter().filter(|m| m.seq < sent.message.seq).collect();
    let mut out = Vec::new();
    let first = earlier.first().copied();
    if let Some(first) = first.filter(|m| kept(m)) {
        out.push(old_turn(first, lang));
    }
    let after = match compact {
        Some((to_seq, summary)) => {
            out.push(json!({ "role": "user", "content": format!("{}\n\n{summary}", say(Code::SummaryHeader, lang)) }));
            *to_seq
        }
        None => first.map(|m| m.seq).unwrap_or(0),
    };
    for m in earlier.iter().skip(1).filter(|m| m.seq > after && kept(m)) {
        out.push(old_turn(m, lang));
    }
    out.push(new_turn(sent));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blackshard_settings_go_only_when_the_world_chose_them_and_the_context_is_the_worlds_own() {
        assert_eq!(blackshard(None, None), json!({}));
        assert_eq!(
            blackshard(Some(&crate::prefs::DEFAULTS), Some(1_000_000)),
            json!({ "context_tokens": 1_000_000 }),
            "without choices BlackShard keeps its own settings"
        );
        let chosen = crate::prefs::Stored {
            chat: Some(crate::prefs::ChatTuning {
                max_turns: 12,
                query_count: 3,
                retrieval_size: 20,
                association: false,
                association_size: 2,
            }),
            specter: Some("expert".into()),
            ..crate::prefs::DEFAULTS
        };
        assert_eq!(
            blackshard(Some(&chosen), Some(400_000)),
            json!({ "context_tokens": 400_000, "max_turns": 12, "query_count": 3, "retrieval_size": 20, "association": false, "association_size": 2, "specter": "expert" })
        );
    }

    #[test]
    fn an_uploaded_image_is_typed_by_its_bytes_not_by_what_the_browser_said() {
        let png = [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0];
        assert_eq!(uploaded_mime("", &png), "image/png");
        assert_eq!(uploaded_mime("application/octet-stream", &png), "image/png");
        assert_eq!(uploaded_mime("image/heic", &[0xff, 0xd8, 0xff, 0xe0]), "image/jpeg");
        assert_eq!(uploaded_mime("image/png", b"GIF89a.."), "image/gif");
        assert_eq!(uploaded_mime("", b"RIFF\0\0\0\0WEBPVP8 "), "image/webp");
        assert_eq!(uploaded_mime("image/png", b"not a picture"), "application/octet-stream");
        assert_eq!(uploaded_mime("image/heic", b"\0\0\0\x18ftypheic"), "image/heic");
        assert_eq!(uploaded_mime("application/pdf", b"%PDF-1.7"), "application/pdf");
    }

    #[test]
    fn recordings_go_as_input_audio_in_a_format_blackshard_listens_to() {
        assert_eq!(audio_format("audio/webm;codecs=opus"), Some("webm"));
        assert_eq!(audio_format("audio/mpeg"), Some("mp3"));
        assert_eq!(audio_format("audio/x-m4a"), Some("m4a"));
        assert_eq!(audio_format("audio/midi"), None);
        assert_eq!(audio_format("video/webm"), None);
    }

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
