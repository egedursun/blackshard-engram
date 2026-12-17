use std::sync::Arc;

use serde_json::{json, Value};

use crate::agent::{index, Kind, Viewer};
use crate::search::indexer::Client;
use crate::user_data::UserData;

const ENGRAM_KINDS: [&str; 4] = ["answer", "memory", "writing", "experience"];
const FRAGMENT: usize = 220;

struct Found {
    score: f64,
    line: String,
}

pub async fn recall(search: &crate::search::Service, data: &Arc<UserData>, settings: &super::ChatSettings, viewer: &Viewer, text: &str) -> String {
    let text = text.trim();
    if !settings.association || text.is_empty() {
        return String::new();
    }
    let size = settings.association_size.clamp(1, 10) as usize;
    let Some(admin) = search.client() else { return String::new() };
    let engram_client = match viewer.specters.as_deref() {
        Some(selection) => search.specter_client(&data.profile_id, selection).await.ok().flatten(),
        None => Some(admin.clone()),
    };
    let (mut found, agent) = tokio::join!(engram(engram_client, &data.profile_id, text, size), agent(&admin, data, viewer, text, size));
    found.extend(agent);
    block(found, size)
}

fn block(mut found: Vec<Found>, size: usize) -> String {
    found.sort_by(|a, b| b.score.total_cmp(&a.score));
    found.truncate(size);
    if found.is_empty() {
        return String::new();
    }
    let items = found.into_iter().map(|f| f.line).collect::<Vec<_>>().join("\n");
    format!("{}\n\n", crate::t!("ai.chat.association", items = items))
}

fn flat(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn line(reference: &str, parts: &[Option<String>], passage: &str) -> String {
    let meta = std::iter::once(reference.to_string()).chain(parts.iter().flatten().filter(|p| !p.trim().is_empty()).map(|p| flat(p))).collect::<Vec<_>>().join(" · ");
    format!("- {meta}: «{}»", flat(passage))
}

async fn engram(client: Option<Client>, profile_id: &str, text: &str, size: usize) -> Vec<Found> {
    let Some(client) = client else { return Vec::new() };
    let body = json!({
        "size": size,
        "query": {
            "bool": {
                "must": [{ "multi_match": { "query": text, "fields": ["title^2", "title.exact^1.5", "content^3", "content.exact^2", "content.prefix"], "type": "most_fields" } }],
                "filter": [{ "terms": { "kind": ENGRAM_KINDS } }]
            }
        },
        "collapse": { "field": "record_key" },
        "highlight": { "fields": { "content.exact": {}, "content.prefix": {}, "content": {} }, "require_field_match": false, "fragment_size": FRAGMENT, "number_of_fragments": 1, "pre_tags": [""], "post_tags": [""] },
        "_source": ["kind", "record_key", "title", "event_date", "event_end", "event_precision", "participants"]
    });
    let Ok(value) = client.search_lenient(&crate::search::schema::text_alias(profile_id), body).await else { return Vec::new() };
    value
        .pointer("/hits/hits")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|h| {
            let src = h.get("_source")?;
            let field = |k: &str| src.get(k).and_then(Value::as_str).map(str::to_string);
            let passage = ["content.exact", "content.prefix", "content"].iter().find_map(|f| h.pointer(&format!("/highlight/{f}/0")).and_then(Value::as_str))?;
            let when = match (field("event_date"), field("event_end"), field("event_precision")) {
                (Some(start), Some(end), _) if start != end => Some(format!("{start}…{end}")),
                (Some(start), _, Some(precision)) if precision != "day" => Some(format!("~{start}")),
                (start, _, _) => start,
            };
            let with = src.get("participants").and_then(Value::as_array).map(|p| p.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(", "));
            let reference = format!("record_key: {}", field("record_key")?);
            Some(Found { score: h.get("_score").and_then(Value::as_f64).unwrap_or(0.0), line: line(&reference, &[field("kind"), when, field("title"), with], passage) })
        })
        .collect()
}

async fn agent(client: &Client, data: &UserData, viewer: &Viewer, text: &str, size: usize) -> Vec<Found> {
    if !crate::tools::registry::agent_memory_enabled(data) {
        return Vec::new();
    }
    let kinds: Vec<Kind> = crate::agent::tools::SEARCHABLE.into_iter().chain(crate::tools::registry::artifacts_enabled(data).then_some(Kind::Artifact)).collect();
    let q = index::Query { text, kinds: &kinds, from: None, to: None, record: None, limit: size, skip: 0, per_record: true };
    let Ok((hits, _)) = index::search(client, &data.profile_id, viewer, &q).await else { return Vec::new() };
    hits.into_iter()
        .filter_map(|h| {
            let passage = h.passages.first()?.clone();
            let reference = format!("id: {}", h.id);
            Some(Found { score: h.score, line: line(&reference, &[Some(h.kind), h.when.map(crate::chat::iso_day), h.title, h.speaker], &passage) })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_best_fragments_reach_the_turn_and_nothing_is_added_when_nothing_came_to_mind() {
        assert_eq!(block(Vec::new(), 5), "");
        let found = (0..8).map(|i| Found { score: i as f64, line: format!("- id: {i}: «x»") }).collect();
        let text = block(found, 5);
        assert_eq!(text.matches("- id:").count(), 5);
        assert!(text.contains("id: 7") && text.contains("id: 3") && !text.contains("id: 2:"));
        for lang in crate::i18n::Lang::ALL {
            let wrapped = crate::i18n::tf_in(lang, "ai.chat.association", &[("items", &"ITEMS")]);
            assert!(wrapped.contains("ITEMS") && !wrapped.contains("{items}"), "{lang:?}");
        }
    }
}
