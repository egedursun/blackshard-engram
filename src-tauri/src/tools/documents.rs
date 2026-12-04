use std::sync::Arc;

use rmcp::model::{CallToolResult, ContentBlock as Content, JsonObject, Tool, ToolAnnotations};
use serde_json::{json, Value};

use crate::chat::Attachment;
use crate::user_data::UserData;

pub const EMBED_LIMIT: usize = 30_000;
pub const CUT_LIMIT: usize = 300_000;
const READ_DEFAULT: usize = 12_000;
const READ_MAX: usize = 30_000;
const SECTION: usize = 6_000;
const MAX_SECTIONS: usize = 200;

fn schema(value: Value) -> Arc<JsonObject> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

fn read_only() -> ToolAnnotations {
    let mut a = ToolAnnotations::new();
    a.read_only_hint = Some(true);
    a.destructive_hint = Some(false);
    a.open_world_hint = Some(false);
    a
}

pub fn tools() -> Vec<Tool> {
    vec![
        Tool::new(
            "doc_outline",
            "Map of a long document the person attached to this conversation: total length and its headings or sections with the character offset where each starts. Use it first to decide which parts to read.",
            schema(json!({ "type": "object", "properties": { "document_id": { "type": "string", "description": "document_id of the attached document." } }, "required": ["document_id"] })),
        )
        .with_title(crate::t!("core.documents.outline_title"))
        .with_annotations(read_only()),
        Tool::new(
            "doc_search",
            "Keyword search inside the documents attached to this conversation. Matching ignores case and Turkish diacritics and also matches word stems, so prefer short root words. Returns passages with their character offsets; read around an offset with doc_read.",
            schema(json!({ "type": "object", "properties": {
                "query": { "type": "string", "description": "One to five keywords." },
                "document_id": { "type": "string", "description": "Limit the search to one document. Omit to search every attached document." },
                "limit": { "type": "integer", "description": "How many passages to return, 1 to 30. Default 10." }
            }, "required": ["query"] })),
        )
        .with_title(crate::t!("core.documents.search_title"))
        .with_annotations(read_only()),
        Tool::new(
            "doc_read",
            "Reads part of an attached document starting at a character offset. Returns the text and next_offset; call again with next_offset to continue.",
            schema(json!({ "type": "object", "properties": {
                "document_id": { "type": "string", "description": "document_id of the attached document." },
                "offset": { "type": "integer", "description": "Character offset to start from. Default 0." },
                "length": { "type": "integer", "description": "How many characters to read, up to 30000. Default 12000." }
            }, "required": ["document_id"] })),
        )
        .with_title(crate::t!("core.documents.read_title"))
        .with_annotations(read_only()),
    ]
}

fn fail(message: impl Into<String>) -> CallToolResult {
    CallToolResult::error(vec![Content::text(message.into())])
}

fn ok(value: Value) -> CallToolResult {
    CallToolResult::success(vec![Content::text(serde_json::to_string_pretty(&value).unwrap_or_default())])
}

fn fold(c: char) -> char {
    match c {
        'İ' | 'I' | 'ı' | 'î' | 'Î' => 'i',
        'Ç' | 'ç' => 'c',
        'Ğ' | 'ğ' => 'g',
        'Ö' | 'ö' => 'o',
        'Ş' | 'ş' => 's',
        'Ü' | 'ü' | 'û' | 'Û' => 'u',
        'â' | 'Â' => 'a',
        c => c.to_lowercase().next().unwrap_or(c),
    }
}

fn find<'a>(docs: &'a [Attachment], id: &str) -> Option<&'a Attachment> {
    let id = id.trim().to_ascii_lowercase();
    docs.iter().find(|d| d.id == id)
}

fn load(doc: &Attachment) -> Option<Vec<char>> {
    std::fs::read_to_string(&doc.path).ok().map(|t| t.chars().collect())
}

fn number(args: &Value, key: &str) -> Option<usize> {
    match args.get(key) {
        Some(Value::Number(n)) => n.as_u64().map(|v| v as usize).or_else(|| n.as_f64().filter(|f| *f >= 0.0).map(|f| f as usize)),
        Some(Value::String(s)) => s.trim().parse().ok(),
        _ => None,
    }
}

fn text_arg<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

fn missing(docs: &[Attachment]) -> CallToolResult {
    if docs.is_empty() {
        return fail("No documents are attached to this conversation.");
    }
    let list: Vec<Value> = docs.iter().map(|d| json!({ "document_id": d.id, "name": d.name, "chars": d.chars })).collect();
    fail(format!("Unknown document_id. Attached documents: {}", serde_json::to_string(&list).unwrap_or_default()))
}

pub fn outline(text: &[char]) -> Vec<Value> {
    let mut sections = Vec::new();
    let mut offset = 0usize;
    let mut fence = false;
    for line in text.split(|c| *c == '\n') {
        let s: String = line.iter().collect();
        let trimmed = s.trim();
        if trimmed.starts_with("```") {
            fence = !fence;
        } else if !fence && trimmed.starts_with('#') {
            let level = trimmed.chars().take_while(|c| *c == '#').count();
            let title = trimmed[level..].trim();
            if (1..=6).contains(&level) && !title.is_empty() {
                sections.push(json!({ "offset": offset, "level": level, "title": title.chars().take(160).collect::<String>() }));
            }
        }
        offset += line.len() + 1;
    }
    if sections.len() < 2 {
        sections.clear();
        let mut start = 0usize;
        while start < text.len() {
            let preview: String = text[start..text.len().min(start + 400)].iter().collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ");
            sections.push(json!({ "offset": start, "level": 1, "title": preview.chars().take(100).collect::<String>() }));
            start += SECTION;
        }
    }
    if sections.len() <= MAX_SECTIONS {
        return sections;
    }
    let level = |v: &Value| v.get("level").and_then(Value::as_u64).unwrap_or(1);
    let mut chosen: Vec<Value> = Vec::new();
    for depth in 1..=6u64 {
        let within: Vec<Value> = sections.iter().filter(|v| level(v) <= depth).cloned().collect();
        if within.len() > MAX_SECTIONS {
            break;
        }
        chosen = within;
    }
    if chosen.len() < 12 {
        let last = sections.len() - 1;
        let step = (sections.len() as f64 / MAX_SECTIONS as f64).max(1.0);
        let mut picked: Vec<usize> = (0..MAX_SECTIONS).map(|i| ((i as f64) * step) as usize).filter(|i| *i < last).collect();
        picked.dedup();
        picked.push(last);
        chosen = picked.into_iter().map(|i| sections[i].clone()).collect();
    }
    chosen
}

fn terms(query: &str) -> Vec<Vec<char>> {
    let mut out: Vec<Vec<char>> = Vec::new();
    for word in query.split(|c: char| !c.is_alphanumeric()) {
        let folded: Vec<char> = word.chars().map(fold).collect();
        if folded.len() >= 2 && !out.contains(&folded) {
            out.push(folded);
        }
    }
    out.truncate(8);
    out
}

fn occurrences(hay: &[char], needle: &[char]) -> Vec<usize> {
    if needle.is_empty() || hay.len() < needle.len() {
        return Vec::new();
    }
    (0..=hay.len() - needle.len()).filter(|&i| hay[i..i + needle.len()] == *needle).collect()
}

fn passages(text: &[char]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut start = 0usize;
    let mut i = 0usize;
    while i < text.len() {
        let boundary = text[i] == '\n' && i + 1 < text.len() && text[i + 1] == '\n';
        if boundary || i - start >= 1_200 {
            if i > start {
                out.push((start, i));
            }
            start = i + 1;
        }
        i += 1;
    }
    if start < text.len() {
        out.push((start, text.len()));
    }
    out
}

pub fn search(text: &[char], query: &str) -> Vec<(usize, usize, String)> {
    let terms = terms(query);
    if terms.is_empty() {
        return Vec::new();
    }
    let folded: Vec<char> = text.iter().copied().map(fold).collect();
    let phrase: Vec<char> = query.trim().chars().map(fold).collect();
    let mut scored = Vec::new();
    for (start, end) in passages(text) {
        let hay = &folded[start..end];
        let mut distinct = 0usize;
        let mut total = 0usize;
        let mut first: Option<usize> = None;
        for term in &terms {
            let hits = occurrences(hay, term);
            if !hits.is_empty() {
                distinct += 1;
                total += hits.len().min(5);
                first = Some(first.map_or(hits[0], |f: usize| f.min(hits[0])));
            }
        }
        if distinct == 0 {
            continue;
        }
        let bonus = if terms.len() > 1 && phrase.len() > 3 && !occurrences(hay, &phrase).is_empty() { 15 } else { 0 };
        let score = distinct * 10 + total + bonus;
        let hit = start + first.unwrap_or(0);
        let from = hit.saturating_sub(160).max(start);
        let to = (hit + 280).min(end);
        let mut snippet: String = text[from..to].iter().collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ");
        if from > start {
            snippet.insert(0, '…');
        }
        if to < end {
            snippet.push('…');
        }
        scored.push((score, start, snippet));
    }
    scored.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    scored
}

pub fn call(data: &UserData, session: &str, name: &str, args: &Value) -> CallToolResult {
    let docs = crate::chat::session_documents(data, session);
    match name {
        "doc_outline" => {
            let Some(doc) = text_arg(args, "document_id").and_then(|id| find(&docs, id)) else { return missing(&docs) };
            let Some(text) = load(doc) else { return fail("The document could not be read.") };
            let sections = outline(&text);
            let mut body = json!({ "document_id": doc.id, "name": doc.name, "total_chars": text.len(), "sections": sections });
            if body["sections"].as_array().map(|a| a.len() >= MAX_SECTIONS).unwrap_or(false) {
                body["note"] = json!("Only part of the headings are listed; use doc_search to find a specific part.");
            }
            ok(body)
        }
        "doc_search" => {
            let Some(query) = text_arg(args, "query") else { return fail("query is required.") };
            let limit = number(args, "limit").unwrap_or(10).clamp(1, 30);
            let scope: Vec<&Attachment> = match text_arg(args, "document_id") {
                Some(id) => match find(&docs, id) {
                    Some(d) => vec![d],
                    None => return missing(&docs),
                },
                None => docs.iter().collect(),
            };
            if scope.is_empty() {
                return missing(&docs);
            }
            let mut hits = Vec::new();
            for doc in scope {
                let Some(text) = load(doc) else { continue };
                for (score, offset, snippet) in search(&text, query) {
                    hits.push((score, json!({ "document_id": doc.id, "name": doc.name, "offset": offset, "snippet": snippet })));
                }
            }
            hits.sort_by_key(|h| std::cmp::Reverse(h.0));
            let total = hits.len();
            let passages: Vec<Value> = hits.into_iter().take(limit).map(|(_, v)| v).collect();
            ok(json!({ "query": query, "matches": total, "passages": passages, "hint": if total == 0 { "No match. Try shorter root words or synonyms." } else { "Use doc_read with an offset a little before the passage to read it in context." } }))
        }
        "doc_read" => {
            let Some(doc) = text_arg(args, "document_id").and_then(|id| find(&docs, id)) else { return missing(&docs) };
            let Some(text) = load(doc) else { return fail("The document could not be read.") };
            let offset = number(args, "offset").unwrap_or(0);
            if offset >= text.len() {
                return fail(format!("offset is past the end; the document has {} characters.", text.len()));
            }
            let length = number(args, "length").unwrap_or(READ_DEFAULT).clamp(200, READ_MAX);
            let end = (offset + length).min(text.len());
            let chunk: String = text[offset..end].iter().collect();
            ok(json!({ "document_id": doc.id, "name": doc.name, "offset": offset, "end": end, "total_chars": text.len(), "next_offset": if end < text.len() { json!(end) } else { Value::Null }, "text": chunk }))
        }
        _ => fail(format!("Unknown tool: {name}")),
    }
}
