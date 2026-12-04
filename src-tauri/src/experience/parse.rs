use chrono::{DateTime, Local, NaiveDateTime, TimeZone};
use serde_json::Value;

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, PartialEq)]
pub struct Line {
    pub start_ms: Option<i64>,
    pub end_ms: Option<i64>,
    pub speaker: Option<String>,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Voice {
    pub key: String,
    pub label: Option<String>,
    pub is_self: bool,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Transcript {
    pub lines: Vec<Line>,
    pub voices: Vec<Voice>,
    pub date: Option<String>,
    pub time: Option<String>,
    pub duration_ms: i64,
}

pub const TEXT_LIMIT_BYTES: usize = 100 * 1024 * 1024;
const SELF_NAMES: &[&str] = &["ben", "me", "i", "user", "kullanıcı", "kullanici"];

fn when(value: &Value) -> Option<(String, String)> {
    let text = value.as_str()?;
    let local: DateTime<Local> = DateTime::parse_from_rfc3339(text)
        .map(|d| d.with_timezone(&Local))
        .ok()
        .or_else(|| NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S%.f").ok().and_then(|n| Local.from_local_datetime(&n).single()))?;
    Some((local.format("%Y-%m-%d").to_string(), local.format("%H:%M").to_string()))
}

fn seconds(v: Option<&Value>) -> Option<i64> {
    v.and_then(Value::as_f64).filter(|s| s.is_finite() && *s >= 0.0).map(|s| (s * 1000.0).round() as i64)
}

fn omi_conversation(conv: &Value, owner: &str) -> Option<Transcript> {
    let segments = conv.get("transcript_segments").or_else(|| conv.get("transcriptSegments")).or_else(|| conv.get("segments"))?.as_array()?;
    let mut t = Transcript::default();
    for seg in segments {
        let text = seg.get("text").and_then(Value::as_str).map(str::trim).unwrap_or_default();
        if text.is_empty() {
            continue;
        }
        let is_user = seg.get("is_user").or_else(|| seg.get("isUser")).and_then(Value::as_bool).unwrap_or(false);
        let raw = seg
            .get("speaker_id")
            .or_else(|| seg.get("speakerId"))
            .and_then(Value::as_i64)
            .map(|n| format!("S{}", n + 1))
            .or_else(|| seg.get("speaker").and_then(Value::as_str).map(|s| s.trim().replace("SPEAKER_", "S").to_string()))
            .unwrap_or_else(|| "S1".into());
        let key = if is_user { "self".to_string() } else { raw };
        let label = seg.get("speaker_name").or_else(|| seg.get("person_name")).and_then(Value::as_str).map(str::to_string);
        if !t.voices.iter().any(|v| v.key == key) {
            let is_self = is_user || label.as_deref().map(|l| is_self_name(l, owner)).unwrap_or(false);
            t.voices.push(Voice { key: key.clone(), label: if is_self { None } else { label }, is_self });
        }
        t.lines.push(Line { start_ms: seconds(seg.get("start")), end_ms: seconds(seg.get("end")), speaker: Some(key), text: text.to_string() });
    }
    if t.lines.is_empty() {
        return None;
    }
    if let Some((date, time)) = ["started_at", "startedAt", "created_at", "createdAt"].iter().find_map(|k| conv.get(*k).and_then(when)) {
        t.date = Some(date);
        t.time = Some(time);
    }
    t.duration_ms = t.lines.iter().filter_map(|l| l.end_ms).max().unwrap_or(0);
    Some(t)
}

fn omi(value: &Value, owner: &str) -> Vec<Transcript> {
    let list: Vec<&Value> = match value {
        Value::Array(items) => items.iter().collect(),
        Value::Object(map) => ["conversations", "memories", "items", "data"]
            .iter()
            .find_map(|k| map.get(*k).and_then(Value::as_array))
            .map(|a| a.iter().collect())
            .unwrap_or_else(|| vec![value]),
        _ => Vec::new(),
    };
    list.into_iter().filter_map(|c| omi_conversation(c, owner)).collect()
}

fn timestamp(text: &str) -> Option<i64> {
    let text = text.trim().replace(',', ".");
    let parts: Vec<&str> = text.split(':').collect();
    let (h, m, s) = match parts.as_slice() {
        [h, m, s] => (h.parse::<f64>().ok()?, m.parse::<f64>().ok()?, s.parse::<f64>().ok()?),
        [m, s] => (0.0, m.parse::<f64>().ok()?, s.parse::<f64>().ok()?),
        _ => return None,
    };
    Some(((h * 3600.0 + m * 60.0 + s) * 1000.0).round() as i64)
}

fn speaker_prefix(text: &str) -> Option<(String, String)> {
    if let Some(rest) = text.strip_prefix("<v ").or_else(|| text.strip_prefix("<v.")) {
        let close = rest.find('>')?;
        let name = rest[..close].split('.').next_back().unwrap_or(&rest[..close]).trim().to_string();
        let body = rest[close + 1..].replace("</v>", "").trim().to_string();
        return (!name.is_empty()).then_some((name, body));
    }
    let colon = text.find(':')?;
    let name = text[..colon].trim();
    let body = text[colon + 1..].trim();
    let words = name.split_whitespace().count();
    let valid = !name.is_empty()
        && words <= 3
        && name.chars().count() <= 32
        && name.chars().next().map(|c| c.is_alphabetic() || c == '[').unwrap_or(false)
        && !name.chars().any(|c| c.is_ascii_digit() || matches!(c, '/' | '.' | '"'))
        && !body.is_empty();
    valid.then(|| (name.trim_matches(['[', ']']).to_string(), body.to_string()))
}

fn subtitles(text: &str) -> Option<Vec<Line>> {
    let mut lines = Vec::new();
    let normalized = text.replace("\r\n", "\n");
    for block in normalized.split("\n\n") {
        let rows = block.lines().map(str::trim).filter(|l| !l.is_empty());
        let mut cue: Option<(i64, i64)> = None;
        let mut body: Vec<String> = Vec::new();
        for row in rows {
            if cue.is_none() {
                if let Some((a, b)) = row.split_once("-->") {
                    let end = b.split_whitespace().next().unwrap_or(b);
                    cue = timestamp(a).zip(timestamp(end));
                }
                continue;
            }
            body.push(row.to_string());
        }
        let Some((start, end)) = cue else { continue };
        let joined = body.join(" ").trim().to_string();
        if joined.is_empty() {
            continue;
        }
        let (speaker, text) = match speaker_prefix(&joined) {
            Some((name, rest)) => (Some(name), rest),
            None => (None, joined),
        };
        lines.push(Line { start_ms: Some(start), end_ms: Some(end), speaker, text });
    }
    (!lines.is_empty()).then_some(lines)
}

fn is_self_name(name: &str, owner: &str) -> bool {
    let lower = name.trim().to_lowercase();
    SELF_NAMES.contains(&lower.as_str()) || super::store::is_self_label(&lower) || (!owner.is_empty() && (lower == owner.to_lowercase() || owner.to_lowercase().split_whitespace().next() == Some(lower.as_str())))
}

fn dialogue(text: &str) -> Vec<Line> {
    let rows: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let tagged: Vec<Option<(String, String)>> = rows.iter().map(|r| speaker_prefix(r)).collect();
    let hits = tagged.iter().filter(|t| t.is_some()).count();
    let distinct: std::collections::HashSet<&str> = tagged.iter().flatten().map(|(n, _)| n.as_str()).collect();
    if rows.len() >= 2 && hits * 10 >= rows.len() * 6 && distinct.len() <= 12 {
        let mut lines: Vec<Line> = Vec::new();
        for (row, tag) in rows.iter().zip(tagged) {
            match tag {
                Some((name, body)) => lines.push(Line { start_ms: None, end_ms: None, speaker: Some(name), text: body }),
                None => match lines.last_mut() {
                    Some(last) => {
                        last.text.push(' ');
                        last.text.push_str(row);
                    }
                    None => lines.push(Line { start_ms: None, end_ms: None, speaker: None, text: row.to_string() }),
                },
            }
        }
        return lines;
    }
    text.replace("\r\n", "\n")
        .split("\n\n")
        .map(|p| p.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|p| !p.is_empty())
        .map(|p| Line { start_ms: None, end_ms: None, speaker: None, text: p })
        .collect()
}

fn with_voices(lines: Vec<Line>, owner: &str) -> Transcript {
    let mut voices: Vec<Voice> = Vec::new();
    let mut out = Vec::with_capacity(lines.len());
    for mut line in lines {
        if let Some(name) = line.speaker.take() {
            let key = match voices.iter().find(|v| v.label.as_deref() == Some(name.as_str()) || (v.is_self && is_self_name(&name, owner))) {
                Some(v) => v.key.clone(),
                None => {
                    let is_self = is_self_name(&name, owner);
                    let key = if is_self { "self".to_string() } else { format!("S{}", voices.iter().filter(|v| !v.is_self).count() + 1) };
                    voices.push(Voice { key: key.clone(), label: (!is_self).then(|| name.clone()), is_self });
                    key
                }
            };
            line.speaker = Some(key);
        }
        out.push(line);
    }
    let duration_ms = out.iter().filter_map(|l| l.end_ms).max().unwrap_or(0);
    Transcript { lines: out, voices, date: None, time: None, duration_ms }
}

pub fn text(text: &str, owner: &str) -> AppResult<Transcript> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation(crate::t!("core.experience.text_empty")));
    }
    if let Some(lines) = subtitles(trimmed) {
        return Ok(with_voices(lines, owner));
    }
    Ok(with_voices(dialogue(trimmed), owner))
}

pub fn file(name: &str, bytes: &[u8], owner: &str) -> AppResult<Vec<Transcript>> {
    if bytes.len() > TEXT_LIMIT_BYTES {
        return Err(AppError::Validation(crate::t!("core.experience.text_too_large")));
    }
    let ext = std::path::Path::new(name).extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
    if ext == "json" {
        let decoded = crate::extract::decode_text(bytes)?;
        if let Ok(value) = serde_json::from_str::<Value>(&decoded) {
            let found = omi(&value, owner);
            if !found.is_empty() {
                return Ok(found);
            }
        }
        return Ok(vec![text(&decoded, owner)?]);
    }
    if matches!(ext.as_str(), "srt" | "vtt" | "txt" | "md" | "markdown" | "text" | "log") {
        let decoded = crate::extract::decode_text(bytes)?;
        return Ok(vec![text(&decoded, owner)?]);
    }
    let extracted = if bytes.len() > crate::extract::MAX_IMPORT_BYTES {
        crate::extract::web_text(name, bytes)?
    } else {
        crate::extract::extract(name, bytes)?.text
    };
    Ok(vec![text(&extracted, owner)?])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transcripts_keep_speakers_times_and_self() {
        let omi_json = r#"{"conversations":[{"started_at":"2026-03-14T15:40:00Z","transcript_segments":[{"text":"Merhaba anne","speaker":"SPEAKER_00","speaker_id":0,"is_user":true,"start":0.5,"end":2.0},{"text":"Hoş geldin kızım","speaker":"SPEAKER_01","speaker_id":1,"is_user":false,"start":2.1,"end":4.0}]},{"transcript_segments":[{"text":"İkinci","speaker_id":0,"start":0,"end":1}]}]}"#;
        let parsed = file("export.json", omi_json.as_bytes(), "Elif Aksoy").unwrap();
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].lines.len(), 2);
        assert!(parsed[0].voices.iter().any(|v| v.is_self && v.key == "self"));
        assert_eq!(parsed[0].lines[1].start_ms, Some(2100));
        assert_eq!(parsed[0].date.as_deref().map(str::len), Some(10));
        let srt = "1\n00:00:01,000 --> 00:00:03,500\nElif: Nasılsın?\n\n2\n00:00:04,000 --> 00:00:06,000\nAhmet: İyiyim, sen?\n";
        let t = text(srt, "Elif Aksoy").unwrap();
        assert_eq!(t.lines.len(), 2);
        assert!(t.voices[0].is_self && t.voices[1].label.as_deref() == Some("Ahmet"));
        assert_eq!(t.lines[1].start_ms, Some(4000));
        let plain = text("Ben: Bugün çok yoruldum.\nAnnem: Otur biraz dinlen.\nBen: Haklısın.\ndevam eden cümle", "").unwrap();
        assert_eq!(plain.lines.len(), 3);
        assert_eq!(plain.lines[0].speaker, plain.lines[2].speaker);
        assert!(plain.lines[2].text.ends_with("devam eden cümle"));
        let prose = text("Bir paragraf.\n\nSaat 10:30'da buluştuk ve konuştuk.", "").unwrap();
        assert!(prose.voices.is_empty() && prose.lines.len() == 2);
    }
}
