use std::path::{Path, PathBuf};
use std::sync::Arc;

use rmcp::model::{CallToolResult, ContentBlock as Content, JsonObject, Tool, ToolAnnotations};
use serde_json::{json, Value};

pub const RESULT_PAGE: &str = "result_page";
pub const PAGE_TOKENS: usize = crate::rules::LOCAL.page_tokens as usize;
pub const WINDOW_TOKENS: usize = crate::rules::LOCAL.page_tokens as usize * crate::rules::LOCAL.page_window_percent as usize / 100;
pub const CLIENT_TOOL_TOKENS: u32 = (crate::rules::LOCAL.page_tokens as usize * crate::rules::LOCAL.client_tool_pages as usize) as u32;
const NOTE_TOKENS: usize = crate::rules::LOCAL.page_note_tokens as usize;

pub const OFFSET: &str = "Skip this many to see the next ones: pass next_offset from the previous result. Default 0.";

pub fn offset(args: &Value) -> usize {
    match args.get("offset") {
        Some(Value::Number(n)) => n.as_u64().unwrap_or(0) as usize,
        Some(Value::String(s)) => s.trim().parse().unwrap_or(0),
        _ => 0,
    }
}

pub fn next(skip: usize, shown: usize, total: usize) -> Value {
    if skip + shown < total {
        json!(skip + shown)
    } else {
        Value::Null
    }
}

pub fn slice<T>(items: Vec<T>, skip: usize, limit: usize) -> (Vec<T>, Value) {
    let more = items.len() > skip + limit;
    let page: Vec<T> = items.into_iter().skip(skip).take(limit).collect();
    (page, if more { json!(skip + limit) } else { Value::Null })
}

pub fn dir(data: &crate::user_data::UserData) -> PathBuf {
    crate::chat::chat_dir(data).join("pages")
}

fn file(dir: &Path, id: &str) -> Option<PathBuf> {
    (id.len() == 32 && id.chars().all(|c| c.is_ascii_hexdigit())).then(|| dir.join(format!("{id}.json")))
}

pub fn tokens(text: &str) -> usize {
    crate::search::chunk::token_count(text)
}

pub fn prefix_within(text: &str, budget: usize) -> usize {
    let mut bound = text.len().min(budget.saturating_mul(8).max(64));
    while bound < text.len() && !text.is_char_boundary(bound) {
        bound += 1;
    }
    crate::search::chunk::token_prefix(&text[..bound], budget)
}

pub fn window(chars: &[char], offset: usize, requested: Option<usize>) -> usize {
    let budget = WINDOW_TOKENS;
    let limit = requested.map(|r| r.max(1)).unwrap_or(budget * 16);
    let end = (offset + limit).min(chars.len());
    let candidate: String = chars[offset..end].iter().collect();
    let fits = prefix_within(&candidate, budget);
    offset + candidate[..fits].chars().count().max(1).min(end - offset)
}

pub fn split(text: &str, budget: usize) -> Vec<String> {
    let mut pages = Vec::new();
    let mut current = String::new();
    let mut used = 0usize;
    for line in text.split_inclusive('\n') {
        let cost = tokens(line);
        if cost > budget {
            if !current.is_empty() {
                pages.push(std::mem::take(&mut current));
                used = 0;
            }
            let mut rest = line;
            while !rest.is_empty() {
                let end = prefix_within(rest, budget).max(rest.chars().next().map(char::len_utf8).unwrap_or(1));
                pages.push(rest[..end].to_string());
                rest = &rest[end..];
            }
            continue;
        }
        if used + cost > budget && !current.is_empty() {
            pages.push(std::mem::take(&mut current));
            used = 0;
        }
        current.push_str(line);
        used += cost;
    }
    if !current.is_empty() || pages.is_empty() {
        pages.push(current);
    }
    pages
}

fn note(id: &str, page: usize, total: usize) -> String {
    if page < total {
        format!("[Page {page} of {total} of this result. Nothing was left out: read page {} with result_page (id \"{id}\", page {}) and go on until page {total} before relying on it.]", page + 1, page + 1)
    } else {
        format!("[Page {page} of {total}: the end of this result.]")
    }
}

fn remember(dir: &Path, pages: &[String]) -> Option<String> {
    let id = uuid::Uuid::new_v4().simple().to_string();
    std::fs::create_dir_all(dir).ok()?;
    std::fs::write(file(dir, &id)?, serde_json::to_vec(pages).ok()?).ok()?;
    Some(id)
}

pub fn first_page(text: &str, budget: usize, dir: &Path) -> String {
    let pages = split(text, budget.max(1));
    if pages.len() == 1 {
        return text.to_string();
    }
    let total = pages.len();
    let Some(id) = remember(dir, &pages) else { return text.to_string() };
    format!("{}\n\n{}", pages[0], note(&id, 1, total))
}

pub fn first_text(text: &str) -> String {
    if tokens(text) <= PAGE_TOKENS {
        return text.to_string();
    }
    split(text, PAGE_TOKENS - NOTE_TOKENS).into_iter().next().unwrap_or_default()
}

pub fn page(mut result: CallToolResult, dir: Option<&Path>) -> CallToolResult {
    let Some(dir) = dir else { return result };
    let texts: Vec<&str> = result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.as_str())).collect();
    if texts.is_empty() {
        return result;
    }
    let joined = texts.join("\n\n");
    if tokens(&joined) <= PAGE_TOKENS {
        return result;
    }
    let first = first_page(&joined, PAGE_TOKENS - NOTE_TOKENS, dir);
    let others: Vec<Content> = result.content.drain(..).filter(|c| c.as_text().is_none()).collect();
    result.content = std::iter::once(Content::text(first)).chain(others).collect();
    result
}

pub fn tool() -> Tool {
    let schema = json!({ "type": "object", "properties": {
        "id": { "type": "string", "description": "The id given at the end of a result that came in pages." },
        "page": { "type": "integer", "description": "Which page to read, starting at 1." }
    }, "required": ["id", "page"] });
    let mut annotations = ToolAnnotations::new();
    annotations.read_only_hint = Some(true);
    annotations.destructive_hint = Some(false);
    annotations.open_world_hint = Some(false);
    Tool::new(
        RESULT_PAGE,
        "Reads the next page of a tool result that was too long to come at once. A result like that ends with its page number and an id; read every page in turn before relying on it.",
        Arc::new(schema.as_object().cloned().unwrap_or_else(JsonObject::new)),
    )
    .with_annotations(annotations)
}

pub fn call(args: &Value, dir: Option<&Path>) -> CallToolResult {
    let id = args.get("id").and_then(Value::as_str).unwrap_or("").trim().to_ascii_lowercase();
    let page = args.get("page").and_then(Value::as_u64).unwrap_or(0) as usize;
    let stored = dir.and_then(|d| file(d, &id)).and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice::<Vec<String>>(&b).ok());
    let Some(pages) = stored else {
        return CallToolResult::error(vec![Content::text("There is no paged result with that id in this profile.")]);
    };
    let total = pages.len();
    if page == 0 || page > total {
        return CallToolResult::error(vec![Content::text(format!("That result has pages 1 to {total}."))]);
    }
    CallToolResult::success(vec![Content::text(format!("{}\n\n{}", pages[page - 1], note(&id, page, total)))])
}

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;

        #[test]
        fn a_long_result_comes_in_pages_that_fit_and_lose_nothing() {
            let line = "Bugün sabah erkenden kalktım, kahvemi aldım ve deniz kenarında uzun bir yürüyüşe çıktım.\n";
            let long = line.repeat(4_000);
            let one_line = "x".repeat(20_000);
            for text in [line.repeat(200), one_line] {
                let text = text.as_str();
                let pages = split(text, 500);
                assert!(pages.len() > 1);
                assert!(pages.iter().all(|p| tokens(p) <= 500), "every page fits");
                assert_eq!(pages.concat(), text, "joined back, the pages are the whole result");
            }
            let dir = std::env::temp_dir().join(format!("bs-pages-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            let at = Some(dir.as_path());
            let paged = page(CallToolResult::success(vec![Content::text(long.clone())]), at);
            let first = paged.content[0].as_text().unwrap().text.clone();
            assert!(tokens(&first) <= PAGE_TOKENS + 100 && first.contains("result_page"));
            let id = first.split("id \"").nth(1).unwrap().split('"').next().unwrap().to_string();
            let mut joined = first.rsplit_once("\n\n[Page").unwrap().0.to_string();
            let mut n = 2;
            loop {
                let next = call(&json!({ "id": id, "page": n }), at);
                let text = next.content[0].as_text().unwrap().text.clone();
                joined.push_str(text.rsplit_once("\n\n[Page").unwrap().0);
                if text.contains("the end of this result") {
                    break;
                }
                n += 1;
            }
            assert_eq!(joined, long, "reading every page gives back the whole result");
            let second = call(&json!({ "id": id, "page": 2 }), at);
            assert!(tokens(&second.content[0].as_text().unwrap().text) <= PAGE_TOKENS, "a page with its note stays within one page");
            let again = page(second.clone(), at);
            assert_eq!(again.content[0].as_text().unwrap().text, second.content[0].as_text().unwrap().text, "a page read with result_page is never paged again");
            for _ in 0..100 {
                remember(&dir, &["a".to_string(), "b".to_string()]);
            }
            assert!(call(&json!({ "id": id, "page": 1 }), at).is_error != Some(true), "a paged result is kept however many come after it");
            assert_eq!(call(&json!({ "id": "../../etc/passwd", "page": 1 }), at).is_error, Some(true));
            let small = page(CallToolResult::success(vec![Content::text("kısa")]), at);
            assert_eq!(small.content[0].as_text().unwrap().text, "kısa", "a short result is left as it is");
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

