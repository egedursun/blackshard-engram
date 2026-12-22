use super::*;
use serde_json::{json, Value};

fn ids(value: &Value) -> Vec<String> {
    let mut out: Vec<String> = value.pointer("/hits/hits").and_then(Value::as_array).into_iter().flatten().filter_map(|h| h.get("_id").and_then(Value::as_str).map(str::to_string)).collect();
    out.sort();
    out
}

async fn post(client: &reqwest::Client, base: &str, creds: &secure::Credentials, path: &str, body: String, ndjson: bool) -> Value {
    let res = client
        .post(format!("{base}{path}"))
        .basic_auth(&creds.user, Some(&creds.password))
        .header("content-type", if ndjson { "application/x-ndjson" } else { "application/json" })
        .body(body)
        .send()
        .await
        .unwrap();
    let status = res.status();
    let text = res.text().await.unwrap();
    serde_json::from_str(&text).unwrap_or_else(|_| panic!("{path} {status}: {text}"))
}

#[test]
#[ignore]
fn specter_roles_show_each_specter_only_what_it_may_see() {
    let vars = ["BS_ENGINE_DIR", "BS_RESOURCES"];
    let Some(env): Option<Vec<String>> = vars.iter().map(|v| std::env::var(v).ok()).collect() else { return };
    let root = std::env::temp_dir().join(format!("bs-specter-roles-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let state = root.join("search");
    let paths = Paths { models: root.join("models"), engine: env[0].clone().into(), resources: env[1].clone().into(), data: state.join("data"), logs: state.join("logs"), tmp: state.join("tmp"), state };
    let profile = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap();
    rt.block_on(async {
        let svc = Service::default();
        svc.configure(paths.clone(), crate::vision::Layout { root: root.join("vision") }, Arc::new(|| Some(Vec::new())));
        let deadline = Instant::now() + Duration::from_secs(180);
        while svc.status().phase != Phase::Ready {
            assert!(Instant::now() < deadline, "the engine did not start");
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        let admin = svc.client().unwrap();
        let base = svc.base_url().unwrap();
        let text = format!("bs-text-{profile}-v4-tr");
        let people = format!("bs-people-{profile}-v3-tr");
        admin.create_raw(&text, schema::text_index_body(crate::i18n::Lang::Tr)).await.unwrap();
        admin.create_raw(&people, json!({ "mappings": { "dynamic": "strict", "properties": { "kind": { "type": "keyword" }, "name": { "type": "keyword" }, "phones": { "type": "keyword" }, "emails": { "type": "keyword" }, "addresses": { "type": "text" }, "tags": { "type": "short" }, "hidden": { "type": "boolean" } } } })).await.unwrap();
        let docs = [
            ("name", json!({ "kind": "memory", "record_id": "name", "content": "adım", "tags": [1] })),
            ("health", json!({ "kind": "memory", "record_id": "health", "content": "sağlık", "tags": [38] })),
            ("both", json!({ "kind": "memory", "record_id": "both", "content": "ikisi", "tags": [1, 38] })),
            ("untagged", json!({ "kind": "memory", "record_id": "untagged", "content": "etiketsiz" })),
            ("hidden", json!({ "kind": "memory", "record_id": "hidden", "content": "gizli", "tags": [1], "hidden": true })),
            ("after_a", json!({ "kind": "memory", "record_id": "after_a", "content": "sonra a", "tags": [1], "kesit": "sonra", "speaker": "a1".repeat(16) })),
            ("after_b", json!({ "kind": "memory", "record_id": "after_b", "content": "sonra b", "tags": [1], "kesit": "sonra", "speaker": "b2".repeat(16) })),
            ("after_owner", json!({ "kind": "memory", "record_id": "after_owner", "content": "sonra sahip", "tags": [1], "kesit": "sonra" })),
        ];
        let mut lines = String::new();
        for (id, doc) in &docs {
            lines.push_str(&format!("{}\n{}\n", json!({ "index": { "_index": text, "_id": id } }), doc));
        }
        lines.push_str(&format!("{}\n{}\n", json!({ "index": { "_index": people, "_id": "cem" } }), json!({ "kind": "person", "name": "Cem", "phones": ["0555"], "emails": ["cem@example.com"], "addresses": ["İzmir"], "tags": [1] })));
        assert!(admin.bulk_checked(&lines).await.unwrap().is_empty());
        admin.refresh(&text).await.unwrap();
        admin.refresh(&people).await.unwrap();

        let mut book = crate::specters::Book::default();
        let preset = |id: &str, kind: crate::specters::Kind| crate::specters::Specter {
            id: id.into(),
            kind,
            name: None,
            description: None,
            fields: Vec::new(),
            mode: (kind != crate::specters::Kind::Legacy).then_some(crate::specters::Mode::Soft),
            on: false,
            price_micro: 0,
            everyone: false,
            people: Vec::new(),
            workspace: false,
            pricing_guide: None,
            created_at: 0,
        };
        book.specters.push(preset("legacy", crate::specters::Kind::Legacy));
        book.specters.push(preset("expert", crate::specters::Kind::Expert));
        book.specters.push(crate::specters::Specter { id: "b".repeat(32), kind: crate::specters::Kind::Custom, name: Some("Ad".into()), fields: vec![1], mode: Some(crate::specters::Mode::Hard), ..preset("x", crate::specters::Kind::Custom) });
        book.specters.push(crate::specters::Specter { id: "c".repeat(32), kind: crate::specters::Kind::Custom, name: Some("Sağlık".into()), fields: vec![38], mode: Some(crate::specters::Mode::Soft), ..preset("x", crate::specters::Kind::Custom) });
        scopes::grant_specters(&admin, profile, &book).await.unwrap();

        let http = reqwest::Client::new();
        let search = |creds: secure::Credentials| {
            let http = http.clone();
            let base = base.clone();
            let text = text.clone();
            async move { ids(&post(&http, &base, &creds, &format!("/{text}/_search"), json!({ "size": 50, "query": { "match_all": {} } }).to_string(), false).await) }
        };
        let user = |list: Vec<String>| {
            let svc = svc.clone();
            async move { svc.specter_credentials(profile, &list).await.unwrap().unwrap() }
        };
        let legacy = user(vec!["legacy".into()]).await;
        let expert = user(vec!["expert".into()]).await;
        let hard = user(vec!["b".repeat(32)]).await;
        let soft_health = user(vec!["c".repeat(32)]).await;
        let both = user(vec!["b".repeat(32), "c".repeat(32)]).await;

        assert_eq!(search(legacy.clone()).await, ["both", "health", "hidden", "name", "untagged"], "Legacy sees everything, untagged and hidden included");
        assert_eq!(search(expert.clone()).await, ["both", "name"], "Soft: any open field is enough; untagged and hidden never show");
        assert_eq!(search(hard.clone()).await, ["name"], "Hard: a chunk with a closed field stays out");
        assert_eq!(search(soft_health.clone()).await, ["both", "health"]);
        assert_eq!(search(both.clone()).await, ["both", "health", "name"], "several Specters together see the union");

        let as_caller = |list: Vec<String>, caller: String| {
            let svc = svc.clone();
            async move { svc.specter_credentials_as(profile, &list, Some(&caller)).await.unwrap().unwrap() }
        };
        let caller_a = as_caller(vec!["expert".into()], "a1".repeat(16)).await;
        let caller_b = as_caller(vec!["expert".into()], "b2".repeat(16)).await;
        assert_eq!(search(caller_a.clone()).await, ["after_a", "both", "name"], "a caller sees the Specter's engram and what they lived with the clone");
        assert_eq!(search(caller_b.clone()).await, ["after_b", "both", "name"], "and never another caller's or the owner's");
        let legacy_a = as_caller(vec!["legacy".into()], "a1".repeat(16)).await;
        assert_eq!(search(legacy_a).await, ["after_a", "both", "health", "hidden", "name", "untagged"]);
        let lookup = post(&http, &base, &caller_a, &format!("/{text}/_search"), json!({ "query": { "terms": { "content": { "index": text, "id": "after_b", "path": "content" } } } }).to_string(), false).await;
        assert!(!ids(&lookup).contains(&"after_b".to_string()), "a terms lookup can't reach a document the role hides: {lookup}");
        let global = post(&http, &base, &caller_a, &format!("/{text}/_search"), json!({ "size": 0, "aggs": { "all": { "global": {}, "aggs": { "ids": { "terms": { "field": "record_id", "size": 20 } } } } } }).to_string(), false).await;
        let seen_ids: Vec<String> = global.pointer("/aggregations/all/ids/buckets").and_then(Value::as_array).into_iter().flatten().filter_map(|b| b["key"].as_str().map(str::to_string)).collect();
        assert!(!seen_ids.contains(&"after_b".to_string()) && !seen_ids.contains(&"after_owner".to_string()), "a global aggregation stays inside the role (the security plugin refuses it under DLS): {global}");
        let ms = post(&http, &base, &expert, "/_msearch", format!("{}\n{}\n", json!({ "index": text }), json!({ "query": { "match_all": {} } })), true).await;
        assert_eq!(ids(&ms["responses"][0]), ["both", "name"], "msearch is filtered too");
        let first = post(&http, &base, &expert, &format!("/{text}/_search?scroll=1m"), json!({ "size": 1, "query": { "match_all": {} } }).to_string(), false).await;
        let mut seen = ids(&first);
        let mut cursor = first["_scroll_id"].as_str().unwrap().to_string();
        loop {
            let next = post(&http, &base, &expert, "/_search/scroll", json!({ "scroll": "1m", "scroll_id": cursor }).to_string(), false).await;
            let page = ids(&next);
            if page.is_empty() {
                break;
            }
            seen.extend(page);
            cursor = next["_scroll_id"].as_str().unwrap().to_string();
        }
        seen.sort();
        assert_eq!(seen, ["both", "name"], "scrolling never reaches hidden chunks");
        let agg = post(&http, &base, &expert, &format!("/{text}/_search"), json!({ "size": 0, "aggs": { "t": { "terms": { "field": "tags" } } }, "track_total_hits": true }).to_string(), false).await;
        assert_eq!(agg["hits"]["total"]["value"], 2, "aggregations count only what the Specter sees");
        let buckets: Vec<(u64, u64)> = agg["aggregations"]["t"]["buckets"].as_array().unwrap().iter().map(|b| (b["key"].as_u64().unwrap(), b["doc_count"].as_u64().unwrap())).collect();
        assert_eq!(buckets, [(1, 2), (38, 1)]);

        admin.swap_alias(&schema::text_alias(profile), &text, &[]).await.unwrap();
        let lang = crate::i18n::Lang::Tr;
        let counted = |list: Vec<&str>| {
            let svc = svc.clone();
            let list: Vec<String> = list.into_iter().map(str::to_string).collect();
            async move { svc.specter_archive(profile, &list, lang, false).await.unwrap() }
        };
        let archive = |memories: i64| crate::chat::archive_text(lang, &crate::chat::Archive { answers: 0, memories, first: None, last: None, writings: 0, experiences: 0, photos: 0, people: None });
        assert_eq!(counted(vec!["legacy"]).await, archive(5), "Legacy counts every record");
        assert_eq!(counted(vec!["expert"]).await, archive(2), "the archive summary is counted through the Specter role");

        for creds in [legacy, expert.clone()] {
            let person = post(&http, &base, &creds, &format!("/{people}/_search"), json!({ "query": { "match_all": {} } }).to_string(), false).await;
            let source = &person["hits"]["hits"][0]["_source"];
            assert_eq!(source["name"], "Cem");
            assert!(source.get("phones").is_none() && source.get("emails").is_none() && source.get("addresses").is_none(), "contact details are hidden from every Specter, Legacy included: {source}");
        }
        let port = base.rsplit(':').next().unwrap().trim_end_matches('/').parse::<u16>().unwrap();
        let bridge = node::start_bridge(&paths, port, &format!("bs-{profile}-as-test"), &expert).await.expect("a bridge starts with a Specter's credentials");
        let args = json!({ "index": text, "query_dsl": { "query": { "match_all": {} }, "size": 50 } });
        let params: rmcp::model::CallToolRequestParams = serde_json::from_value(json!({ "name": "SearchIndexTool", "arguments": args })).unwrap();
        let found = bridge.call(params).await.expect("the bridge searches as the Specter");
        let text_out = serde_json::to_string(&found.content).unwrap();
        assert!(text_out.contains("adım") && text_out.contains("ikisi"), "the Specter's bridge sees what the role opens: {text_out}");
        assert!(!text_out.contains("sağlık") && !text_out.contains("etiketsiz") && !text_out.contains("gizli"), "and nothing else: {text_out}");
        drop(bridge);

        scopes::revoke(&admin, profile).await.unwrap();
        for kind in ["internalusers", "rolesmapping", "roles"] {
            let left: Vec<String> = admin.security_names(kind).await.unwrap().into_iter().filter(|n| n.starts_with(&format!("bs-{profile}"))).collect();
            assert!(left.is_empty(), "closing a profile removes its Specter {kind}: {left:?}");
        }
        svc.shutdown();
    });
    let _ = std::fs::remove_dir_all(&root);
}
