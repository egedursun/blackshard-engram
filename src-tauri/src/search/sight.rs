use serde_json::{json, Map, Value};

use super::schema;

pub const PASS: [&str; 2] = ["ListIndexTool", "IndexMappingTool"];
pub const WRAPPED: [&str; 3] = ["SearchIndexTool", "MsearchTool", "CountTool"];

pub fn engram() -> Value {
    schema::before_only()
}

pub fn of(viewer: &crate::agent::Viewer) -> Value {
    let unspoken = json!({ "bool": { "must_not": [{ "exists": { "field": "speaker" } }] } });
    let after = schema::after_snapshot();
    let mut should = vec![engram()];
    let own = |key: String| json!({ "bool": { "filter": [after.clone(), { "term": { "speaker": key } }] } });
    match (viewer.key(), viewer.as_specter()) {
        (Some(key), false) => {
            should.push(json!({ "bool": { "filter": [after.clone(), unspoken] } }));
            should.push(own(key));
        }
        (Some(key), true) => should.push(own(key)),
        (None, false) => should.push(json!({ "bool": { "filter": [after.clone(), unspoken] } })),
        (None, true) => {}
    }
    json!({ "bool": { "should": should, "minimum_should_match": 1 } })
}

fn refused(what: &str) -> String {
    format!("{what} can't be used here; search with query, filters, sort, highlight and aggregations instead.")
}

#[derive(Clone, Copy, PartialEq)]
enum Place {
    Query,
    AggNames,
    AggBody,
}

fn check(value: &Value, place: Place) -> Result<(), String> {
    match value {
        Value::Object(map) => {
            for (key, inner) in map {
                let next = match (place, key.as_str()) {
                    (Place::AggNames, _) => Place::AggBody,
                    (_, "aggs" | "aggregations") => Place::AggNames,
                    (Place::AggBody, "global") => return Err(refused("A global aggregation")),
                    (_, "suggest") => return Err(refused("suggest")),
                    (_, "percolate") => return Err(refused("percolate")),
                    (_, "indexed_shape") => return Err(refused("indexed_shape")),
                    (_, "more_like_this" | "mlt") if contains_reference(inner) => return Err(refused("more_like_this with a document reference")),
                    (_, "terms") if is_lookup(inner) => return Err(refused("A terms lookup")),
                    _ => Place::Query,
                };
                check(inner, next)?;
            }
            Ok(())
        }
        Value::Array(items) => items.iter().try_for_each(|item| check(item, place)),
        _ => Ok(()),
    }
}

fn contains_reference(value: &Value) -> bool {
    match value {
        Value::Object(map) => map.contains_key("_id") || map.contains_key("_index") || map.values().any(contains_reference),
        Value::Array(items) => items.iter().any(contains_reference),
        _ => false,
    }
}

fn is_lookup(value: &Value) -> bool {
    value.as_object().is_some_and(|fields| fields.values().any(|v| v.as_object().is_some_and(|o| o.contains_key("index") || o.contains_key("id") || o.contains_key("path"))))
}

fn wrap(body: &mut Map<String, Value>, filter: &Value) {
    let inner = body.remove("query").filter(|q| q.as_object().is_some_and(|o| !o.is_empty())).unwrap_or_else(|| json!({ "match_all": {} }));
    body.insert("query".into(), json!({ "bool": { "must": [inner], "filter": [filter.clone()] } }));
}

fn object<'a>(slot: &'a mut Value, what: &str) -> Result<&'a mut Map<String, Value>, String> {
    if slot.is_null() {
        *slot = json!({});
    }
    slot.as_object_mut().ok_or_else(|| format!("{what} must be a JSON object."))
}

pub fn enforce(name: &str, arguments: Value, filter: &Value) -> Result<Value, String> {
    if PASS.contains(&name) {
        return Ok(arguments);
    }
    if !WRAPPED.contains(&name) {
        return Err(format!("{name} is not available."));
    }
    let Value::Object(mut args) = arguments else { return Err("The arguments must be a JSON object.".into()) };
    for (key, value) in &args {
        if key == "q" && value.as_str().is_some_and(|q| !q.trim().is_empty()) {
            return Err(refused("A q query string"));
        }
    }
    args.remove("q");
    match name {
        "SearchIndexTool" => {
            let slot = args.entry("query_dsl").or_insert(Value::Null);
            check(slot, Place::Query)?;
            wrap(object(slot, "query_dsl")?, filter);
        }
        "CountTool" => {
            let slot = args.entry("body").or_insert(Value::Null);
            check(slot, Place::Query)?;
            wrap(object(slot, "body")?, filter);
        }
        _ => {
            let Some(Value::Array(items)) = args.get_mut("body") else { return Err("body must be a list of header and search pairs.".into()) };
            for (i, item) in items.iter_mut().enumerate() {
                check(item, Place::Query)?;
                if i % 2 == 1 {
                    wrap(object(item, "Each search")?, filter);
                }
            }
        }
    }
    Ok(Value::Object(args))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::Viewer;

    fn filter() -> Value {
        json!({ "term": { "x": 1 } })
    }

    #[test]
    fn every_search_is_wrapped_so_the_filter_cannot_be_dropped() {
        let made = enforce("SearchIndexTool", json!({ "index": "a", "query_dsl": { "query": { "match": { "content": "deniz" } }, "size": 3 } }), &filter()).unwrap();
        assert_eq!(made["query_dsl"]["query"], json!({ "bool": { "must": [{ "match": { "content": "deniz" } }], "filter": [filter()] } }));
        assert_eq!(made["query_dsl"]["size"], 3);
        let bare = enforce("SearchIndexTool", json!({ "index": "a", "query_dsl": { "aggs": { "k": { "terms": { "field": "kind" } } } } }), &filter()).unwrap();
        assert_eq!(bare["query_dsl"]["query"]["bool"]["must"][0], json!({ "match_all": {} }), "an aggregation-only search still counts only what may be seen");
        let none = enforce("SearchIndexTool", json!({ "index": "a" }), &filter()).unwrap();
        assert_eq!(none["query_dsl"]["query"]["bool"]["filter"][0], filter());
        let count = enforce("CountTool", json!({ "index": "a" }), &filter()).unwrap();
        assert_eq!(count["body"]["query"]["bool"]["filter"][0], filter());
        let msearch = enforce("MsearchTool", json!({ "body": [{ "index": "a" }, { "query": { "term": { "kind": "memory" } } }, {}, {}] }), &filter()).unwrap();
        assert_eq!(msearch["body"][0], json!({ "index": "a" }), "headers stay as they are");
        assert_eq!(msearch["body"][1]["query"]["bool"]["must"][0], json!({ "term": { "kind": "memory" } }));
        assert_eq!(msearch["body"][3]["query"]["bool"]["filter"][0], filter());
        assert_eq!(enforce("IndexMappingTool", json!({ "index": "a" }), &filter()).unwrap(), json!({ "index": "a" }));
    }

    #[test]
    fn constructs_that_could_reach_past_the_filter_are_refused() {
        let refused = |name: &str, args: Value| assert!(enforce(name, args.clone(), &filter()).is_err(), "{name} {args}");
        refused("ExplainTool", json!({ "index": "a", "id": "memory:x#0" }));
        refused("GenericOpenSearchApiTool", json!({}));
        refused("SearchIndexTool", json!({ "index": "a", "query_dsl": { "aggs": { "all": { "global": {}, "aggs": { "top": { "top_hits": {} } } } } } }));
        refused("SearchIndexTool", json!({ "index": "a", "query_dsl": { "suggest": { "s": { "text": "x", "term": { "field": "content" } } } } }));
        refused("SearchIndexTool", json!({ "index": "a", "query_dsl": { "query": { "terms": { "speaker": { "index": "a", "id": "memory:x#0", "path": "speaker" } } } } }));
        refused("SearchIndexTool", json!({ "index": "a", "query_dsl": { "query": { "more_like_this": { "fields": ["content"], "like": [{ "_index": "a", "_id": "memory:x#0" }] } } } }));
        refused("SearchIndexTool", json!({ "index": "a", "query_dsl": { "query": { "percolate": { "field": "q", "document": {} } } } }));
        refused("CountTool", json!({ "index": "a", "q": "speaker:ayse" }));
        refused("MsearchTool", json!({ "body": [{}, { "suggest": {} }] }));
        refused("MsearchTool", json!({ "body": "not a list" }));
        refused("SearchIndexTool", json!({ "index": "a", "query_dsl": "match all" }));
        assert!(enforce("SearchIndexTool", json!({ "index": "a", "query_dsl": { "query": { "terms": { "kind": ["memory", "writing"] } }, "aggs": { "by": { "terms": { "field": "global" } } } } }), &filter()).is_ok(), "plain terms and a field named global are fine");
        assert!(enforce("SearchIndexTool", json!({ "index": "a", "query_dsl": { "query": { "more_like_this": { "fields": ["content"], "like": "deniz kenarı" } } } }), &filter()).is_ok());
    }

    #[test]
    fn each_viewer_sees_the_engram_and_only_what_was_said_with_them() {
        let text = |v: &Viewer| of(v).to_string();
        let owner = text(&Viewer::default());
        assert!(owner.contains("\"must_not\":[{\"exists\"") && !owner.contains("\"speaker\":\""), "the owner's chat sees what nobody in particular said, no one else's");
        let ayse = of(&Viewer { speaker: Some("Ayşe".into()), ..Viewer::default() });
        assert_eq!(ayse["bool"]["should"].as_array().unwrap().len(), 3);
        assert!(ayse.to_string().contains("\"speaker\":\"ayse\""));
        let specter = of(&Viewer { speaker: Some("Ayşe".into()), specters: Some(vec!["s".into()]), ..Viewer::default() });
        assert_eq!(specter["bool"]["should"].as_array().unwrap().len(), 2, "a Specter caller never sees what the owner told");
        let stranger = of(&Viewer { specters: Some(vec!["s".into()]), ..Viewer::default() });
        assert_eq!(stranger["bool"]["should"], json!([engram()]));
        assert_eq!(engram(), json!({ "bool": { "must_not": [{ "term": { "kesit": "sonra" } }] } }));
    }
}
