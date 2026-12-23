#![allow(deprecated)]

mod integration {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use rmcp::model::CallToolRequestParams;
    use rmcp::ServiceExt;
    use serde_json::{json, Value};

    use crate::testing::{MockModel, TestApp};

    const GOLDEN: &str = "src/serve/fixtures/hooks_off_golden.json";
    const HOOK_TOOLS: [&str; 6] = ["hook_info", "hook_job_start", "hook_tool_start", "hook_approval", "hook_tool_end", "hook_job_end"];

    #[derive(Clone)]
    struct World {
        calls: Arc<Mutex<Vec<Value>>>,
        holding: Arc<Mutex<bool>>,
        gate: Arc<tokio::sync::Semaphore>,
        walking: Arc<AtomicUsize>,
    }

    impl Default for World {
        fn default() -> Self {
            Self { calls: Arc::default(), holding: Arc::default(), gate: Arc::new(tokio::sync::Semaphore::new(0)), walking: Arc::default() }
        }
    }

    impl World {
        fn tool(name: &str) -> rmcp::model::Tool {
            let Value::Object(schema) = json!({ "type": "object", "properties": { "to": { "type": "string" } } }) else { unreachable!() };
            rmcp::model::Tool::new(name.to_string(), format!("{name} in the world"), Arc::new(schema))
        }
    }

    impl rmcp::ServerHandler for World {
        fn get_info(&self) -> rmcp::model::ServerConfig {
            rmcp::model::ServerConfig::new(rmcp::model::ServerCapabilities::builder().enable_tools().build())
        }

        async fn list_tools(&self, _request: Option<rmcp::model::PaginatedRequestParams>, _context: rmcp::service::RequestContext<rmcp::RoleServer>) -> Result<rmcp::model::ListToolsResult, rmcp::ErrorData> {
            let mut tools: Vec<rmcp::model::Tool> = HOOK_TOOLS.iter().map(|n| Self::tool(n)).collect();
            tools.push(Self::tool("walk"));
            Ok(rmcp::model::ListToolsResult::with_all_items(tools))
        }

        async fn call_tool(&self, request: CallToolRequestParams, context: rmcp::service::RequestContext<rmcp::RoleServer>) -> Result<rmcp::model::CallToolResponse, rmcp::ErrorData> {
            let name = request.name.to_string();
            let held = *self.holding.lock().unwrap();
            if !held {
                let meta: Vec<String> = request.meta.as_ref().and_then(|m| serde_json::to_value(m).ok()).and_then(|m| m.as_object().map(|o| o.keys().cloned().collect())).unwrap_or_default();
                let mut context_meta: Vec<String> = serde_json::to_value(&context.meta).ok().and_then(|m| m.as_object().map(|o| o.keys().filter(|k| k.as_str() != "progressToken").cloned().collect())).unwrap_or_default();
                context_meta.retain(|k| !meta.contains(k));
                self.calls.lock().unwrap().push(json!({ "name": name, "arguments": Value::Object(request.arguments.clone().unwrap_or_default()), "meta": meta, "context_meta": context_meta }));
            }
            if held && name == "walk" {
                self.walking.fetch_add(1, Ordering::SeqCst);
                let _ = self.gate.acquire().await.map(|p| p.forget());
                self.walking.fetch_sub(1, Ordering::SeqCst);
            }
            Ok(rmcp::model::CallToolResult::success(vec![rmcp::model::ContentBlock::text(format!("{name} yapıldı"))]).into())
        }
    }

    async fn until<T>(what: &str, mut ready: impl FnMut() -> Option<T>) -> T {
        let started = std::time::Instant::now();
        loop {
            if let Some(v) = ready() {
                return v;
            }
            assert!(started.elapsed() < Duration::from_secs(45), "timed out waiting for {what}");
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    fn api_engine(data: &crate::user_data::UserData) {
        let mut settings = crate::chat::load_settings(data).unwrap();
        settings.provider = crate::chat::Provider::Api;
        settings.api_model = "test/model".into();
        crate::chat::save_settings(data, settings).unwrap();
    }

    fn what_the_model_saw(model: &MockModel) -> Vec<Value> {
        model
            .requests
            .lock()
            .unwrap()
            .iter()
            .filter(|r| r["tools"].as_array().is_some_and(|t| !t.is_empty()))
            .map(|r| {
                let mut world: Vec<String> = r["tools"].as_array().map(|t| t.iter().filter_map(|x| x["function"]["name"].as_str()).filter(|n| n.starts_with("dunya__")).map(str::to_string).collect()).unwrap_or_default();
                world.sort();
                let results: Vec<Value> = r["messages"].as_array().map(|m| m.iter().filter(|x| x["role"] == "tool").map(|x| x["content"].clone()).collect()).unwrap_or_default();
                json!({ "world_tools": world, "tool_results": results })
            })
            .collect()
    }

    async fn trace() -> Value {
        let t = TestApp::new("hooks-off-golden");
        let data = t.data();
        let (base, secret) = crate::serve::serve_for_test(t.handle().clone(), &data).await;
        let world = World::default();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        {
            use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
            use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
            let served = world.clone();
            let service = StreamableHttpService::new(move || Ok(served.clone()), Arc::new(LocalSessionManager::default()), StreamableHttpServerConfig::default());
            let router = axum::Router::new().route_service("/mcp", service);
            tokio::spawn(async move {
                let _ = axum::serve(listener, router).await;
            });
        }
        crate::tools::remote::crypto();
        let hub = t.state().tools_for(&t.profile).unwrap();
        let input: crate::tools::registry::ServerInput = serde_json::from_value(json!({ "name": "Dunya", "transport": { "type": "http", "url": format!("http://{addr}/mcp") } })).unwrap();
        hub.save(&data, &input, 1).unwrap();
        hub.prepare(&data).await;
        until("the world connects", || hub.catalog(&data).iter().any(|e| e.tool.name == "dunya__walk").then_some(())).await;
        api_engine(&data);
        let walk = |id: &str, to: &str| MockModel::tool(id, "dunya__walk", json!({ "to": to }));
        let model = MockModel::start(
            &t.profile,
            vec![walk("g1", "liman"), MockModel::text(&["Limana ", "yürüdüm"]), walk("g2", "çarşı"), MockModel::text(&["Çarşı"]), walk("g3", "ev"), MockModel::text(&["Evdeyim"])],
            "Yedek cevap",
        )
        .await;
        let http = reqwest::Client::new();
        let mut out = serde_json::Map::new();
        let plain: Value = http.post(format!("{base}/v1/chat/completions")).bearer_auth(&secret).json(&json!({ "model": "blackshard", "metadata": { "a": 1 }, "messages": [{ "role": "user", "content": "Limana git" }] })).send().await.unwrap().json().await.unwrap();
        out.insert("api".into(), json!({ "text": plain["choices"][0]["message"]["content"], "finish": plain["choices"][0]["finish_reason"], "object": plain["object"] }));
        let streamed = http.post(format!("{base}/v1/chat/completions")).bearer_auth(&secret).json(&json!({ "model": "blackshard", "stream": true, "messages": [{ "role": "user", "content": "Çarşıya git" }] })).send().await.unwrap().text().await.unwrap();
        let chunks: Vec<Value> = streamed.lines().filter_map(|l| l.strip_prefix("data: ")).filter_map(|l| serde_json::from_str::<Value>(l).ok()).collect();
        let pieces: String = chunks.iter().filter_map(|v| v["choices"][0]["delta"]["content"].as_str()).collect();
        let finishes: Vec<Value> = chunks.iter().filter_map(|v| v["choices"][0].get("finish_reason").cloned()).filter(|f| !f.is_null()).collect();
        out.insert("api_stream".into(), json!({ "text": pieces, "finishes": finishes, "done": streamed.contains("data: [DONE]") }));
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Dünya", 1).unwrap().id;
        let sent = crate::commands::chat::send_as(t.handle(), &t.state(), Arc::clone(&data), session.clone(), "Eve git".into(), Vec::new(), None, None).await.unwrap();
        let reply = crate::testing::reply_done(&t.app, &session, &sent.assistant.id).await;
        let blocks: Vec<Value> = reply.content["blocks"].as_array().cloned().unwrap_or_default();
        out.insert(
            "chat".into(),
            json!({ "status": reply.status, "text": blocks.iter().rev().find(|b| b["type"] == "text").map(|b| b["text"].clone()), "tools": blocks.iter().filter(|b| b["type"] == "tool").map(|b| json!({ "name": b["name"], "status": b["status"], "result": b["result"] })).collect::<Vec<_>>() }),
        );
        out.insert("model".into(), json!(what_the_model_saw(&model)));
        crate::tools::remote::crypto();
        let config = rmcp::transport::streamable_http_client::StreamableHttpClientTransportConfig::with_uri(format!("{base}/mcp")).auth_header(secret.clone());
        let transport = rmcp::transport::StreamableHttpClientTransport::with_client(reqwest13::Client::new(), config);
        let client = ().serve(transport).await.expect("the MCP client connects");
        let listed: Vec<String> = client.list_all_tools().await.unwrap().into_iter().map(|t| t.name.to_string()).filter(|n| n.starts_with("dunya__")).collect();
        let mut walked = Vec::new();
        for name in ["dunya__walk", "dunya__hook_info"] {
            let Value::Object(arguments) = json!({ "to": "meydan" }) else { unreachable!() };
            let result = client.call_tool(CallToolRequestParams::new(name.to_string()).with_arguments(arguments)).await;
            walked.push(match result {
                Ok(r) => json!({ "error": r.is_error, "text": r.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>() }),
                Err(e) => json!({ "failed": e.to_string().split(':').next().unwrap_or("").to_string() }),
            });
        }
        let mut listed = listed;
        listed.sort();
        out.insert("mcp".into(), json!({ "listed": listed, "calls": walked }));
        let _ = client.cancel().await;
        out.insert("world".into(), json!(world.calls.lock().unwrap().clone()));
        *world.holding.lock().unwrap() = true;
        let busy = MockModel::start(&t.profile, (0..12).map(|i| walk(&format!("b{i}"), "kuyruk")).collect(), "Bitti").await;
        let mut asked = Vec::new();
        for i in 0..12 {
            let (http, base, secret) = (http.clone(), base.clone(), secret.clone());
            asked.push(tokio::spawn(async move { http.post(format!("{base}/v1/chat/completions")).bearer_auth(&secret).json(&json!({ "model": "blackshard", "messages": [{ "role": "user", "content": format!("Kuyruk {i}") }] })).send().await.unwrap().status().as_u16() }));
        }
        let mut last = usize::MAX;
        let mut steady = 0;
        let started = std::time::Instant::now();
        while steady < 20 && started.elapsed() < Duration::from_secs(40) {
            tokio::time::sleep(Duration::from_millis(100)).await;
            let now = world.walking.load(Ordering::SeqCst);
            if now == last && now > 0 {
                steady += 1;
            } else {
                steady = 0;
                last = now;
            }
        }
        let held = world.walking.load(Ordering::SeqCst);
        *world.holding.lock().unwrap() = false;
        world.gate.add_permits(1000);
        let mut statuses = Vec::new();
        for a in asked {
            statuses.push(a.await.unwrap());
        }
        drop(busy);
        out.insert("slots".into(), json!({ "tools_held_at_once": held, "all_answered": statuses.iter().all(|s| *s == 200) }));
        Value::Object(out)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn with_the_hook_permission_off_every_trace_matches_main() {
        let got = trace().await;
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(GOLDEN);
        if std::env::var_os("BLACKSHARD_WRITE_GOLDEN").is_some() {
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, serde_json::to_string_pretty(&got).unwrap() + "\n").unwrap();
            return;
        }
        let golden: Value = serde_json::from_str(&std::fs::read_to_string(&path).expect("the golden traces recorded from main")).unwrap();
        for part in ["api", "api_stream", "chat", "model", "mcp", "world"] {
            assert_eq!(got[part], golden[part], "{part} differs from main with the hook permission off");
        }
        assert_eq!(golden["slots"]["tools_held_at_once"], json!(crate::rules::LOCAL.concurrent_turns), "on main a request kept its slot while its tool ran, so at most its limit of tools ran at once");
        assert_eq!(got["slots"]["tools_held_at_once"], json!(crate::rules::LOCAL.api_concurrent_requests), "with the permission off a request still keeps its slot while its tool runs; only the limit itself moved to api_concurrent_requests");
        assert_eq!((got["slots"]["all_answered"].clone(), golden["slots"]["all_answered"].clone()), (json!(true), json!(true)));
    }
}
