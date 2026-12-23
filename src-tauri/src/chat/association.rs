use std::sync::Arc;

use serde_json::{json, Value};

use crate::agent::{index, Kind, Viewer};
use crate::search::indexer::Client;
use crate::user_data::UserData;

const ENGRAM_KINDS: [&str; 4] = ["answer", "memory", "writing", "experience"];
const FRAGMENT: usize = crate::rules::LOCAL.association_fragment_chars as usize;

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
        Some(selection) => search.specter_client_as(&data.profile_id, selection, viewer.key().filter(|_| crate::tools::registry::agent_memory_enabled(data)).as_deref()).await.ok().flatten(),
        None => Some(admin.clone()),
    };
    let sight = if crate::tools::registry::agent_memory_enabled(data) { crate::search::sight::of(viewer) } else { crate::search::sight::engram() };
    let (mut found, agent) = tokio::join!(engram(engram_client, &data.profile_id, &sight, text, size), agent(&admin, data, viewer, text, size));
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

fn field(src: &Value, key: &str) -> Option<String> {
    src.get(key).and_then(Value::as_str).map(str::to_string)
}

fn fragment(hit: &Value, fields: &[&str]) -> Option<String> {
    fields.iter().find_map(|f| hit.pointer(&format!("/highlight/{f}/0")).and_then(Value::as_str)).map(str::to_string)
}

fn period(src: &Value) -> Option<String> {
    match (field(src, "event_date"), field(src, "event_end"), field(src, "event_precision")) {
        (Some(start), Some(end), _) if start != end => Some(format!("{start}…{end}")),
        (Some(start), _, Some(precision)) if precision != "day" => Some(format!("~{start}")),
        (start, _, _) => start,
    }
}

fn score(hit: &Value) -> f64 {
    hit.get("_score").and_then(Value::as_f64).unwrap_or(0.0)
}

fn body(text: &str, size: usize, fields: &[&str], filters: Vec<Value>, collapse: &str, highlight: &[&str], source: &[&str]) -> Value {
    let mut query = json!({ "must": [{ "multi_match": { "query": text, "fields": fields, "type": "most_fields" } }] });
    if !filters.is_empty() {
        query["filter"] = json!(filters);
    }
    let lights: serde_json::Map<String, Value> = highlight.iter().map(|f| (f.to_string(), json!({}))).collect();
    json!({
        "size": size,
        "query": { "bool": query },
        "collapse": { "field": collapse },
        "highlight": { "fields": lights, "require_field_match": false, "fragment_size": FRAGMENT, "number_of_fragments": 1, "pre_tags": [""], "post_tags": [""] },
        "_source": source
    })
}

async fn hits(client: &Client, index: &str, body: Value) -> Vec<Value> {
    let Ok(value) = client.search_lenient(index, body).await else { return Vec::new() };
    value.pointer("/hits/hits").and_then(Value::as_array).cloned().unwrap_or_default()
}

fn record(hit: &Value) -> Option<Found> {
    let src = hit.get("_source")?;
    let passage = fragment(hit, &["content.exact", "content.prefix", "content"])?;
    let with = src.get("participants").and_then(Value::as_array).map(|p| p.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(", "));
    let reference = format!("record_key: {}", field(src, "record_key")?);
    Some(Found { score: score(hit), line: line(&reference, &[field(src, "kind"), period(src), field(src, "title"), with], &passage) })
}

fn person(hit: &Value) -> Option<Found> {
    let src = hit.get("_source")?;
    let passage = fragment(hit, &["content.exact", "content.prefix", "content"]).or_else(|| field(src, "name"))?;
    let reference = format!("record_key: {}", field(src, "record_key")?);
    let who = field(src, "teller_name").or_else(|| field(src, "name"));
    Some(Found { score: score(hit), line: line(&reference, &[field(src, "kind"), period(src), who], &passage) })
}

fn photo(hit: &Value) -> Option<Found> {
    let src = hit.get("_source")?;
    let passage = fragment(hit, &["user_caption.exact", "user_caption.prefix", "user_caption", "ai_caption.exact", "ai_caption"]).or_else(|| field(src, "user_caption")).or_else(|| field(src, "ai_caption"))?;
    let reference = format!("photo_id: {}", field(src, "photo_id")?);
    let owner = field(src, "record_key").map(|k| format!("record_key: {k}"));
    Some(Found { score: score(hit), line: line(&reference, &[Some("photo".into()), field(src, "taken_on"), owner], &passage) })
}

fn window(hit: &Value) -> Option<Found> {
    let src = hit.get("_source")?;
    let passage = fragment(hit, &["content.exact", "content"])?;
    let reference = format!("record_key: {}", field(src, "record_key")?);
    let ms = |k: &str| src.get(k).and_then(Value::as_i64);
    let span = ms("window_start_ms").zip(ms("window_end_ms")).map(|(a, b)| format!("window_ms: {a}–{b}"));
    Some(Found { score: score(hit), line: line(&reference, &[field(src, "modality"), period(src), field(src, "name"), span], &passage) })
}

async fn engram(client: Option<Client>, profile_id: &str, sight: &Value, text: &str, size: usize) -> Vec<Found> {
    let Some(client) = client else { return Vec::new() };
    let records = body(
        text,
        size,
        &["title^2", "title.exact^1.5", "content^3", "content.exact^2", "content.prefix"],
        vec![json!({ "terms": { "kind": ENGRAM_KINDS } }), sight.clone()],
        "record_key",
        &["content.exact", "content.prefix", "content"],
        &["kind", "record_key", "title", "event_date", "event_end", "event_precision", "participants"],
    );
    let people = body(
        text,
        size,
        &["content^3", "content.exact^2", "content.prefix", "name^2", "nickname^2", "relation", "title", "organization", "teller_name"],
        vec![sight.clone()],
        "record_key",
        &["content.exact", "content.prefix", "content"],
        &["kind", "record_key", "name", "teller_name", "event_date", "event_end", "event_precision"],
    );
    let photos = body(
        text,
        size,
        &["user_caption^3", "user_caption.exact^2", "user_caption.prefix", "ai_caption", "ai_caption.exact"],
        vec![sight.clone()],
        "photo_id",
        &["user_caption.exact", "user_caption.prefix", "user_caption", "ai_caption.exact", "ai_caption"],
        &["photo_id", "record_key", "taken_on", "user_caption", "ai_caption"],
    );
    let media = body(text, size, &["content^2", "content.exact", "name"], vec![sight.clone()], "media_id", &["content.exact", "content"], &["record_key", "modality", "window_start_ms", "window_end_ms", "event_date", "event_end", "name"]);
    let indices = [
        crate::search::schema::text_alias(profile_id),
        crate::search::people_index::alias(profile_id),
        crate::search::photos::alias(profile_id),
        crate::perception::index::alias(crate::perception::store::Scope::Engram, profile_id),
    ];
    let (records, people, photos, media) = tokio::join!(hits(&client, &indices[0], records), hits(&client, &indices[1], people), hits(&client, &indices[2], photos), hits(&client, &indices[3], media));
    records.iter().filter_map(record).chain(people.iter().filter_map(person)).chain(photos.iter().filter_map(photo)).chain(media.iter().filter_map(window)).collect()
}

async fn agent(client: &Client, data: &UserData, viewer: &Viewer, text: &str, size: usize) -> Vec<Found> {
    if !crate::tools::registry::agent_memory_enabled(data) {
        return Vec::new();
    }
    let kinds: Vec<Kind> = crate::agent::tools::SEARCHABLE.into_iter().chain([Kind::Document]).collect();
    let q = index::Query { text, kinds: &kinds, from: None, to: None, record: None, person: None, limit: size, skip: 0, per_record: true };
    let image_query = crate::agent::images::ImageQuery { vector: None, text, limit: size, skip: 0, from: None, to: None };
    let (records, images) = tokio::join!(index::search(client, &data.profile_id, viewer, &q), crate::agent::images::search(client, &data.profile_id, viewer, &image_query));
    let records = records.map(|(hits, _)| hits).unwrap_or_default().into_iter().filter_map(|h| {
        let passage = h.passages.first()?.clone();
        let reference = format!("id: {}", h.id);
        Some(Found { score: h.score, line: line(&reference, &[Some(h.kind), h.when.map(crate::chat::iso_day), h.title, h.speaker], &passage) })
    });
    let images = images.map(|(hits, _)| hits).unwrap_or_default().into_iter().filter_map(|h| {
        let passage = h.ai_caption.clone().or_else(|| h.name.clone())?;
        let reference = format!("id: {}", h.image_id);
        Some(Found { score: h.score, line: line(&reference, &[Some(Kind::Image.as_str().into()), h.shown_on, h.name, h.shown_by], &passage) })
    });
    records.chain(images).collect()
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

    mod integration {
        use super::*;

        #[tokio::test(flavor = "multi_thread")]
        async fn what_the_clone_remembers_comes_to_mind_only_for_who_may_see_it() {
            let data = crate::testing::TempData::unique("association");
            let _indices = crate::testing::Indices::of_profile(&data.profile_id);
            let Some(client) = crate::testing::search_client() else { return };
            {
                let conn = data.conn().unwrap();
                let author = |speaker: Option<&str>| crate::agent::Author { source: crate::agent::Source::Chat, session: None, speaker: speaker.map(str::to_string) };
                crate::agent::store_note(&conn, &author(None), "Bodrum'da denize girmeyi severim.", 1).unwrap();
                crate::agent::store_note(&conn, &author(Some("Ayşe")), "Ayşe Bodrum'da bir ev istiyor.", 2).unwrap();
            }
            crate::agent::index::sync(&client, &data).await.unwrap();
            let owner = agent(&client, &data, &Viewer::default(), "Bodrum", 5).await;
            assert_eq!(owner.len(), 2, "outside the Collective the owner's chat remembers what was said with others too");
            assert!(owner.iter().any(|f| f.line.contains("denize")) && owner.iter().any(|f| f.line.contains("ev istiyor")));
            let ayse = Viewer { speaker: Some("Ayşe".into()), specters: Some(vec!["s".into()]), ..Viewer::default() };
            let theirs = agent(&client, &data, &ayse, "Bodrum", 5).await;
            assert!(theirs.iter().all(|f| f.line.contains("ev istiyor")) && theirs.len() == 1);
            assert!(engram(Some(client.clone()), &data.profile_id, &crate::search::sight::engram(), "Bodrum", 5).await.is_empty(), "no written memory index yet means nothing comes from it");
            assert!(engram(None, &data.profile_id, &crate::search::sight::engram(), "Bodrum", 5).await.is_empty());
            let shown = block(owner, 5);
            assert!(shown.contains("denize"));
        }
    }
}
