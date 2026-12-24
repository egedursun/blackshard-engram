use crate::protocol::FileKind;
use crate::rules::BLACKSHARD_FILES;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Found {
    pub url: String,
    pub ext: String,
    pub label: String,
}

fn ends_url(c: char) -> bool {
    c.is_whitespace() || matches!(c, ')' | '<' | '>' | '"' | '\'' | ']')
}

pub fn marker(base_url: &str) -> String {
    format!("{}{BLACKSHARD_FILES}", base_url.trim_end_matches('/'))
}

pub fn find(text: &str, base_url: &str) -> Vec<Found> {
    let mark = marker(base_url);
    let mut found: Vec<Found> = Vec::new();
    let mut from = 0;
    while let Some(at) = text[from..].find(&mark).map(|i| i + from) {
        let end = text[at..].find(ends_url).map(|i| i + at).unwrap_or(text.len());
        let url = text[at..end].to_string();
        from = end.max(at + mark.len());
        let file = url[mark.len()..].split(['?', '#']).next().unwrap_or("");
        let Some((id, ext)) = file.rsplit_once('.').map(|(i, e)| (i.to_string(), e.to_string())) else {
            continue;
        };
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') || !ext.chars().all(|c| c.is_ascii_alphanumeric()) {
            continue;
        }
        let label = text[..at]
            .strip_suffix("](")
            .and_then(|before| before.rfind('[').map(|open| before[open + 1..].to_string()))
            .unwrap_or_default();
        if !found.iter().any(|f| f.url == url) {
            found.push(Found {
                url,
                ext: ext.to_ascii_lowercase(),
                label,
            });
        }
    }
    found
}

pub fn unlink(text: &str, found: &Found, note: &str) -> String {
    let close = format!("]({})", found.url);
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(&close) {
        let Some(open) = rest[..at].rfind('[') else {
            out.push_str(&rest[..at + close.len()]);
            rest = &rest[at + close.len()..];
            continue;
        };
        let start = if rest[..open].ends_with('!') { open - 1 } else { open };
        let label = rest[open + 1..at].trim();
        out.push_str(&rest[..start]);
        if label.is_empty() {
            out.push_str(note);
        } else {
            out.push_str(&format!("{label} {note}"));
        }
        rest = &rest[at + close.len()..];
    }
    out.push_str(rest);
    out.replace(&found.url, note)
}

pub fn kind_of(ext: &str) -> FileKind {
    match ext {
        "png" | "jpg" | "jpeg" | "webp" | "gif" => FileKind::Image,
        "mp3" | "wav" | "ogg" | "m4a" => FileKind::Audio,
        _ => FileKind::Document,
    }
}

pub fn safe_len(text: &str, base_url: &str) -> usize {
    let mark = marker(base_url);
    let line_start = |at: usize| text[..at].rfind('\n').map(|i| i + 1).unwrap_or(0);
    if let Some(at) = text.find(&mark) {
        return line_start(at);
    }
    match text.rfind("](") {
        Some(at) if mark.starts_with(&text[at + 2..]) => line_start(at),
        _ => text.len(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASE: &str = "http://127.0.0.1:7731";

    #[test]
    fn drawings_songs_and_pieces_are_found_with_their_labels() {
        let text = format!(
            "İşte.\n\n![Deniz feneri]({BASE}/v1/files/d1.png?sig=ab)\n\n**Şarkı**: [MP3]({BASE}/v1/files/s1.mp3?sig=cd)\n\n**Fiyatlar**: [XLSX]({BASE}/v1/files/p1.xlsx?sig=ef) · [CSV]({BASE}/v1/files/p1.csv?sig=ef)\n[başka](https://example.com/v1/files/x.png)"
        );
        let found = find(&text, BASE);
        let labels: Vec<(&str, &str)> = found.iter().map(|f| (f.ext.as_str(), f.label.as_str())).collect();
        assert_eq!(labels, vec![("png", "Deniz feneri"), ("mp3", "MP3"), ("xlsx", "XLSX"), ("csv", "CSV")]);
        assert_eq!(found[0].url, format!("{BASE}/v1/files/d1.png?sig=ab"));
        assert_eq!(kind_of("png"), FileKind::Image);
        assert_eq!(kind_of("mp3"), FileKind::Audio);
        assert_eq!(kind_of("csv"), FileKind::Document);
    }

    #[test]
    fn a_file_that_could_not_be_fetched_leaves_its_label_and_a_note_but_never_the_blackshard_address() {
        let note = "(dosya alınamadı)";
        let text = format!("Çizdim.\n\n![Deniz feneri]({BASE}/v1/files/d1.png?sig=ab)\n\n[MP3]({BASE}/v1/files/s1.mp3?sig=cd) · []({BASE}/v1/files/s1.mp3?sig=cd)\nAdres: {BASE}/v1/files/s1.mp3?sig=cd");
        let found = find(&text, BASE);
        let mut out = text.clone();
        for f in &found {
            out = unlink(&out, f, note);
        }
        assert_eq!(
            out,
            "Çizdim.\n\nDeniz feneri (dosya alınamadı)\n\nMP3 (dosya alınamadı) · (dosya alınamadı)\nAdres: (dosya alınamadı)"
        );
        assert!(!out.contains(BASE));
    }

    #[test]
    fn a_link_is_never_shown_before_it_is_rewritten() {
        let text = format!("Cevap burada.\n\n![Çizim]({BASE}/v1/files/d1.png?sig=ab)");
        assert_eq!(&text[..safe_len(&text, BASE)], "Cevap burada.\n\n");
        let cut = "Cevap\n\n![x](http://127.0.0.1:77";
        assert_eq!(&cut[..safe_len(cut, BASE)], "Cevap\n\n");
        assert_eq!(safe_len("düz metin, hah", BASE), "düz metin, hah".len());
        assert_eq!(safe_len("[a](https://example.com) son", BASE), "[a](https://example.com) son".len());
    }
}
