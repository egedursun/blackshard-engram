#![allow(deprecated)]

mod integration {
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use rmcp::model::{CallToolRequestParams, ClientCapabilities, ClientConfig, Implementation, LoggingMessageNotificationParam, NumberOrString, ProgressNotificationParam, ProgressToken, ProtocolVersion, ReadResourceRequestParams, RequestMetaObject, ResourceUpdatedNotificationParam, ServerNotification, SubscribeRequestParams, SubscriptionFilter};
    use rmcp::service::{NotificationContext, RunningService};
    use rmcp::{ClientHandler, RoleClient, ServiceExt};
    use serde_json::{json, Value};

    use crate::serve::feed;
    use crate::testing::{MockModel, TestApp};

    #[derive(Clone)]
    struct Ear {
        heard: Arc<Mutex<Vec<(String, Value)>>>,
        version: ProtocolVersion,
    }

    impl Ear {
        fn new(version: ProtocolVersion) -> Self {
            Self { heard: Arc::default(), version }
        }

        fn note(&self, kind: &str, value: Value) {
            self.heard.lock().unwrap().push((kind.to_string(), value));
        }

        fn all(&self, kind: &str) -> Vec<Value> {
            self.heard.lock().unwrap().iter().filter(|(k, _)| k == kind).map(|(_, v)| v.clone()).collect()
        }

        fn kinds(&self) -> Vec<String> {
            self.all("message").iter().filter_map(|m| m["kind"].as_str().map(str::to_string)).collect()
        }
    }

    impl ClientHandler for Ear {
        async fn on_logging_message(&self, params: LoggingMessageNotificationParam, _context: NotificationContext<RoleClient>) {
            self.note("message", params.data);
        }

        async fn on_progress(&self, params: ProgressNotificationParam, _context: NotificationContext<RoleClient>) {
            self.note("progress", json!({ "progress": params.progress, "message": params.message }));
        }

        async fn on_resource_updated(&self, params: ResourceUpdatedNotificationParam, _context: NotificationContext<RoleClient>) {
            self.note("updated", json!(params.uri));
        }

        async fn on_resource_list_changed(&self, _context: NotificationContext<RoleClient>) {
            self.note("list_changed", Value::Null);
        }

        fn get_info(&self) -> ClientConfig {
            ClientConfig::new(ClientCapabilities::default(), Implementation::new("test", "1")).with_protocol_version(self.version.clone())
        }
    }

    struct Served {
        t: TestApp,
        base: String,
        secret: String,
        http: reqwest::Client,
    }

    impl Served {
        async fn new(tag: &str) -> Served {
            let t = TestApp::new(tag);
            let (base, secret) = crate::serve::serve_for_test(t.handle().clone(), &t.data()).await;
            Served { t, base, secret, http: reqwest::Client::new() }
        }

        fn profile(&self) -> String {
            self.t.profile.clone()
        }

        async fn client(&self, version: ProtocolVersion) -> (RunningService<RoleClient, Ear>, Ear) {
            self.client_with(&self.secret.clone(), version).await
        }

        async fn client_with(&self, secret: &str, version: ProtocolVersion) -> (RunningService<RoleClient, Ear>, Ear) {
            crate::tools::remote::crypto();
            let config = rmcp::transport::streamable_http_client::StreamableHttpClientTransportConfig::with_uri(format!("{}/mcp", self.base)).auth_header(secret.to_string());
            let transport = rmcp::transport::StreamableHttpClientTransport::with_client(reqwest13::Client::new(), config);
            let ear = Ear::new(version.clone());
            let client = if version.has_initialize() {
                ear.clone().serve(transport).await.expect("the MCP client connects")
            } else {
                use rmcp::service::{ClientLifecycleMode, ClientServiceExt};
                ear.clone().serve_with_lifecycle(transport, ClientLifecycleMode::Discover { preferred_versions: vec![version] }).await.expect("the MCP client connects")
            };
            (client, ear)
        }

        async fn get(&self, path: &str) -> (u16, Value) {
            self.get_as(&self.secret, path).await
        }

        async fn get_as(&self, secret: &str, path: &str) -> (u16, Value) {
            let response = self.http.get(format!("{}{path}", self.base)).bearer_auth(secret).send().await.unwrap();
            let status = response.status().as_u16();
            (status, response.json().await.unwrap_or(Value::Null))
        }

        async fn post(&self, path: &str, body: Value) -> (u16, String) {
            let response = self.http.post(format!("{}{path}", self.base)).bearer_auth(&self.secret).json(&body).send().await.unwrap();
            let status = response.status().as_u16();
            (status, response.text().await.unwrap_or_default())
        }

        fn key_id(&self) -> String {
            crate::serve::store::list_keys(&self.t.data().conn().unwrap()).unwrap()[0].id.clone()
        }
    }

    async fn call(client: &RunningService<RoleClient, Ear>, name: &str, args: Value, token: Option<i64>) -> Value {
        let Value::Object(arguments) = args else { unreachable!() };
        let mut params = CallToolRequestParams::new(name.to_string()).with_arguments(arguments);
        if let Some(t) = token {
            params.meta = Some(RequestMetaObject::with_progress_token(ProgressToken(NumberOrString::Number(t))));
        }
        let result = client.call_tool(params).await.expect("the call returns");
        let text = result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("");
        serde_json::from_str(&text).unwrap_or(Value::String(text))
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

    fn fed(profile: &str, conversation: Option<&str>) -> Vec<Arc<feed::Item>> {
        let feed = feed::of(profile);
        let mut after = 0;
        let mut out = Vec::new();
        loop {
            let page = feed.page(after, feed::MAX_PAGE, &|i| conversation.is_none_or(|c| i.conversation.as_deref() == Some(c)));
            out.extend(page.events);
            after = page.next_cursor;
            if !page.more {
                return out;
            }
        }
    }

    fn kinds_of(items: &[Arc<feed::Item>]) -> Vec<String> {
        items.iter().map(|i| i.kind.clone()).collect()
    }

    fn has_all(kinds: &[String], wanted: &[&str]) -> bool {
        wanted.iter().all(|w| kinds.iter().any(|k| k == w))
    }

    fn names(tools: &[rmcp::model::Tool]) -> Vec<String> {
        tools.iter().map(|t| t.name.to_string()).collect()
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_real_camera_sized_photo_comes_whole_through_the_mcp_transport_at_full_size_and_small() {
        use base64::Engine as _;
        let s = Served::new("surface-photo-full").await;
        let (client, _ear) = s.client(ProtocolVersion::V_2025_06_18).await;
        for (w, h, crop) in [(1027, 1532, crate::profile_photo::Crop { x: 0.0, y: 0.0, width: 0.75, height: 1.0 }), (1448, 1086, crate::profile_photo::Crop { x: 0.0, y: 0.0, width: 1.0, height: 0.67 })] {
            let mut seed = w ^ h;
            let picture = image::RgbImage::from_fn(w, h, |x, y| {
                seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                image::Rgb([((x / 3) % 256) as u8 ^ (seed >> 24) as u8, ((y / 5) % 256) as u8, (seed >> 16) as u8])
            });
            let mut out = std::io::Cursor::new(Vec::new());
            image::DynamicImage::ImageRgb8(picture).write_to(&mut out, image::ImageFormat::Jpeg).unwrap();
            crate::profile_photo::save(&s.t.data(), &out.into_inner(), crop, None, None, i64::from(w)).unwrap();
            let read = |uri: &'static str| {
                let client = &client;
                async move {
                    let r = client.read_resource(ReadResourceRequestParams::new(uri)).await.unwrap_or_else(|e| panic!("{uri}: {e:?}"));
                    let blob = r.contents.into_iter().find_map(|c| match c {
                        rmcp::model::ResourceContents::BlobResourceContents { blob, .. } => Some(blob),
                        _ => None,
                    });
                    let bytes = base64::engine::general_purpose::STANDARD.decode(blob.expect("a blob").trim()).unwrap();
                    let shown = image::load_from_memory_with_format(&bytes, image::ImageFormat::Jpeg).unwrap();
                    (shown.width(), shown.height(), bytes.len())
                }
            };
            let (fw, fh, weight) = read(crate::serve::mcp::PROFILE_PHOTO_FULL_URI).await;
            assert_eq!(fw, fh, "{w}x{h}");
            assert!((700..=crate::profile_photo::FULL_EDGE).contains(&fw), "{w}x{h} comes at its own crop size: {fw}");
            assert!(weight > 256 * 1024, "a photo-sized payload went through: {weight} bytes");
            let (sw, sh, _) = read(crate::serve::mcp::PROFILE_PHOTO_URI).await;
            assert_eq!((sw, sh), (crate::profile_photo::AVATAR_EDGE, crate::profile_photo::AVATAR_EDGE));
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_client_talks_to_the_clone_and_sees_every_step_pushed_polled_and_over_http() {
        let s = Served::new("surface-chat").await;
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("c1", crate::agent::conversation::SENT, json!({})), MockModel::text(&["Selam ", "dünya"]), MockModel::text(&["İkinci ", "cevap"])], "Başlık").await;
        let (client, ear) = s.client(ProtocolVersion::V_2025_06_18).await;
        let listed = names(&client.list_all_tools().await.unwrap());
        for tool in crate::serve::live::NAMES {
            assert!(listed.contains(&tool.to_string()), "{tool} missing: {listed:?}");
        }
        assert!(listed.contains(&"stay_silent".to_string()) && !listed.contains(&"ask_user".to_string()), "an MCP client can stay silent; questions with choices are the app clone's own");
        let sent = call(&client, crate::serve::live::SEND, json!({ "text": "Merhaba, nasılsın?", "wait": 60 }), Some(7)).await;
        assert_eq!(sent["done"], true, "{sent}");
        assert_eq!(sent["reply"]["text"], "Selam dünya", "{sent}");
        assert_eq!(sent["reply"]["tools"][0]["name"], crate::agent::conversation::SENT);
        let conversation = sent["conversation"].as_str().unwrap().to_string();
        until("pushed turn steps", || has_all(&ear.kinds(), &["chat.message", "turn.started", "tool.started", "tool.finished", "text.delta", "turn.finished"]).then_some(())).await;
        assert!(!ear.all("progress").is_empty(), "the call in flight reports its progress");
        let polled = call(&client, crate::serve::live::EVENTS, json!({ "conversation": conversation, "kinds": ["turn", "tool"] }), None).await;
        let polled_kinds: Vec<String> = polled["events"].as_array().unwrap().iter().map(|e| e["kind"].as_str().unwrap().to_string()).collect();
        assert!(has_all(&polled_kinds, &["turn.started", "tool.started", "tool.finished", "turn.finished"]) && !polled_kinds.iter().any(|k| k.starts_with("text")), "{polled_kinds:?}");
        let next = polled["next_cursor"].as_str().unwrap();
        let after = call(&client, crate::serve::live::EVENTS, json!({ "conversation": conversation, "kinds": ["turn"], "after": next }), None).await;
        assert!(after["events"].as_array().unwrap().is_empty(), "a cursor returns only what is new");

        let read = call(&client, crate::serve::live::READ, json!({ "conversation": conversation }), None).await;
        let texts: Vec<&str> = read["messages"].as_array().unwrap().iter().filter_map(|m| m["text"].as_str()).collect();
        assert!(texts.contains(&"Merhaba, nasılsın?") && texts.contains(&"Selam dünya"), "{read}");
        let listed = call(&client, crate::serve::live::CHATS, json!({ "tab": "all" }), None).await;
        assert!(listed["conversations"].as_array().unwrap().iter().any(|c| c["id"] == conversation.as_str()), "{listed}");

        let (status, page) = s.get(&format!("/v1/events?conversation={conversation}&kinds=turn,tool")).await;
        assert_eq!(status, 200);
        assert!(page["events"].as_array().unwrap().iter().any(|e| e["kind"] == "turn.finished" && e["data"]["text"] == "Selam dünya"), "{page}");
        let (status, streamed) = s.post(&format!("/v1/conversations/{conversation}/messages"), json!({ "text": "Bir daha", "stream": true })).await;
        assert_eq!(status, 200, "{streamed}");
        assert!(streamed.contains("event: turn.started") && streamed.contains("event: turn.finished") && streamed.contains("İkinci cevap") && streamed.contains("event: done"), "{streamed}");
        let (_, messages) = s.get(&format!("/v1/conversations/{conversation}/messages?after_seq=0&limit=10")).await;
        assert_eq!(messages["messages"].as_array().unwrap().len(), 4, "{messages}");
        let (status, answered) = s.post("/v1/conversations", json!({ "text": "Yeni sohbet" })).await;
        assert_eq!(status, 200, "{answered}");
        let answered: Value = serde_json::from_str(&answered).unwrap();
        assert_ne!(answered["conversation"], conversation.as_str(), "a new conversation is started");
        assert_eq!(answered["reply"]["text"], "Başlık", "{answered}");
        let (status, _) = s.get("/v1/conversations/ffffffffffffffffffffffffffffffff").await;
        assert_eq!(status, 404);
        let (status, _) = s.get_as("bsk_wrong", "/v1/events").await;
        assert_eq!(status, 401, "every endpoint wants a key");
        let (status, sse) = {
            let response = s.http.get(format!("{}/v1/events/stream?after=0&conversation={conversation}&kinds=turn.finished", s.base)).bearer_auth(&s.secret).send().await.unwrap();
            let status = response.status().as_u16();
            let mut response = response;
            let mut text = String::new();
            while !text.matches("event: turn.finished").count().ge(&2) {
                match tokio::time::timeout(Duration::from_secs(10), response.chunk()).await {
                    Ok(Ok(Some(chunk))) => text.push_str(&String::from_utf8_lossy(&chunk)),
                    _ => break,
                }
            }
            (status, text)
        };
        assert_eq!(status, 200);
        assert_eq!(sse.matches("event: turn.finished").count(), 2, "the stream replays from the cursor: {sse}");
        assert!(sse.contains("id: "), "each event carries its cursor for Last-Event-ID");
        client.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_stdio_bridge_carries_the_live_tools_and_pushed_events() {
        let s = Served::new("surface-bridge").await;
        let _model = MockModel::start(&s.profile(), vec![MockModel::text(&["Köprüden ", "selam"])], "Başlık").await;
        let relay = crate::serve::stdio::Relay::new(&format!("{}/mcp", s.base), &s.secret);
        let hello = relay.send(json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "bridge", "version": "1" } } })).await.unwrap();
        assert!(hello["result"]["capabilities"]["logging"].is_object() && hello["result"]["capabilities"]["resources"]["subscribe"] == true, "{hello}");
        relay.send(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
        let tools = relay.send(json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).await.unwrap();
        let listed: Vec<&str> = tools["result"]["tools"].as_array().unwrap().iter().filter_map(|t| t["name"].as_str()).collect();
        assert!(crate::serve::live::NAMES.iter().all(|n| listed.contains(n)), "{listed:?}");
        let sent = relay.send(json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": "chat_send", "arguments": { "text": "Selam", "wait": 60 }, "_meta": { "progressToken": "p1" } } })).await;
        let reply = relay.lines().into_iter().find(|l| l["id"] == 3).or(sent).unwrap();
        let body: Value = serde_json::from_str(reply["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(body["reply"]["text"], "Köprüden selam", "{body}");
        until("events over the bridge", || {
            let kinds: Vec<String> = relay.lines().iter().filter(|l| l["method"] == "notifications/message").filter_map(|l| l["params"]["data"]["kind"].as_str().map(str::to_string)).collect();
            has_all(&kinds, &["turn.started", "turn.finished"]).then_some(())
        })
        .await;
        assert!(relay.lines().iter().any(|l| l["method"] == "notifications/progress" && l["params"]["progressToken"] == "p1"), "progress for the call in flight crosses the bridge");
        let polled = relay.send(json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": { "name": "events", "arguments": { "kinds": ["turn.finished"] } } })).await;
        let polled = relay.lines().into_iter().find(|l| l["id"] == 4).or(polled).unwrap();
        assert!(polled.to_string().contains("Köprüden selam"), "{polled}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_helper_reports_its_steps_messages_the_clone_that_started_it_and_finishes_with_its_report() {
        let s = Served::new("surface-helpers").await;
        let _model = MockModel::start(
            &s.profile(),
            vec![MockModel::tool("h1", crate::agent::subagents::PARENT, json!({ "message": "Yarısı bitti, deniz mavi." })), MockModel::text(&["Rapor: deniz mavi ve sakin."]), MockModel::text(&["Tamam, haber geldi."])],
            "Başlık",
        )
        .await;
        let (client, ear) = s.client(ProtocolVersion::V_2025_06_18).await;
        let data = s.t.data();
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Ana", 1).unwrap().id;
        let hub = s.t.state().tools_for(&s.profile()).unwrap();
        let started = hub.call(&data, &crate::agent::Caller::Chat(session.clone()), crate::agent::subagents::RUN, json!({ "tasks": [{ "title": "Deniz", "prompt": "Denize bak" }], "background": true })).await;
        assert_ne!(started.is_error, Some(true), "{started:?}");
        let items = until("the helper's report", || {
            let items = fed(&s.profile(), Some(&session));
            has_all(&kinds_of(&items), &["helper.started", "helper.step", "helper.message", "helper.finished"]).then_some(items)
        })
        .await;
        let finished = items.iter().find(|i| i.kind == "helper.finished").unwrap();
        assert_eq!(finished.data["status"], "done");
        assert!(finished.data["report"].as_str().unwrap().contains("deniz mavi ve sakin"), "{:?}", finished.data);
        let told = items.iter().find(|i| i.kind == "helper.message").unwrap();
        assert_eq!(told.data["text"], "Yarısı bitti, deniz mavi.");
        assert!(items.iter().any(|i| i.kind == "helper.step" && i.data["name"] == crate::agent::subagents::PARENT), "the helper's own tool call is a step");
        let delivered = until("the parent hears the helper", || {
            let messages = crate::chat::store::messages(&data.conn().unwrap(), &session).unwrap();
            messages.iter().find(|m| m.role == "user" && m.content["text"].as_str().unwrap_or("").contains("Yarısı bitti")).cloned()
        })
        .await;
        assert_eq!(delivered.content["origin"]["kind"], "helpers", "the parent gets it like other agent events");
        until("pushed helper events", || has_all(&ear.kinds(), &["helper.started", "helper.message", "helper.finished"]).then_some(())).await;
        let (_, page) = s.get(&format!("/v1/events?conversation={session}&kinds=helper")).await;
        assert!(page["events"].as_array().unwrap().iter().any(|e| e["kind"] == "helper.finished" && e["data"]["report"].as_str().unwrap_or("").contains("sakin")), "{page}");
        let helper_tools = names(&hub.catalog_for(&data, &crate::agent::Caller::Agent(session.clone(), "r1-0".into())).into_iter().map(|e| e.tool).collect::<Vec<_>>());
        let chat_tools = names(&hub.catalog_for(&data, &crate::agent::Caller::Chat(session.clone())).into_iter().map(|e| e.tool).collect::<Vec<_>>());
        assert!(helper_tools.contains(&crate::agent::subagents::PARENT.to_string()) && !chat_tools.contains(&crate::agent::subagents::PARENT.to_string()), "only a helper has a parent to tell");
        client.cancel().await.unwrap();
        settled_chat(&s.t, &session).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn trigger_runs_are_told_when_they_start_finish_fail_or_are_skipped() {
        let s = Served::new("surface-triggers").await;
        let broken = vec![json!({ "choices": [{ "delta": { "content": "Yarım" } }] }), json!({ "error": { "message": "model rejected the request" } })];
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("t1", crate::agent::conversation::SENT, json!({})), MockModel::text(&["Günaydın!"]), broken], "Başlık").await;
        let data = s.t.data();
        let trigger = crate::agent::triggers::create(&data.conn().unwrap(), &crate::agent::triggers::NewTrigger { name: "Sabah", kind: "cron", spec: json!({ "cron": "0 9 * * *" }), prompt: "Günü özetle", speaker: None }, crate::commands::now_ms()).unwrap();
        let state = s.t.state();
        crate::agent::triggers::fire(s.t.handle(), &state, &data, &trigger.id, Some("saat dokuz".into()), "manual", None).await;
        let session = crate::agent::triggers::get(&data.conn().unwrap(), &trigger.id).unwrap().unwrap().session_id.unwrap();
        let finished = until("a finished run", || fed(&s.profile(), Some(&session)).into_iter().find(|i| i.kind == "trigger.finished")).await;
        assert_eq!(finished.data["reply"], "Günaydın!");
        assert_eq!(finished.data["tools"][0], crate::agent::conversation::SENT, "what it did comes with it");
        assert!(fed(&s.profile(), Some(&session)).iter().any(|i| i.kind == "trigger.started" && i.data["event"] == "saat dokuz"));
        let guard = state.chat.begin(&session, &s.profile()).unwrap();
        crate::agent::triggers::fire(s.t.handle(), &state, &data, &trigger.id, None, "manual", None).await;
        drop(guard);
        let skipped = until("a skipped run", || fed(&s.profile(), Some(&session)).into_iter().find(|i| i.kind == "trigger.skipped")).await;
        assert!(skipped.data["error"].as_str().is_some_and(|e| !e.is_empty()));
        crate::agent::triggers::fire(s.t.handle(), &state, &data, &trigger.id, None, "manual", None).await;
        let failed = until("a failed run", || fed(&s.profile(), Some(&session)).into_iter().find(|i| i.kind == "trigger.failed")).await;
        assert_eq!(failed.data["status"], "error");
        let (_, page) = s.get(&format!("/v1/events?kinds=trigger&conversation={session}")).await;
        let kinds: Vec<&str> = page["events"].as_array().unwrap().iter().filter_map(|e| e["kind"].as_str()).collect();
        assert!(["trigger.started", "trigger.finished", "trigger.skipped", "trigger.failed"].iter().all(|k| kinds.contains(k)), "{kinds:?}");
        let (_, triggers) = s.get("/v1/state/triggers").await;
        assert_eq!(triggers["items"][0]["name"], "Sabah");
        assert!(triggers["items"][0].get("token").is_none(), "a webhook's secret never leaves");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn wakeups_record_their_steps_what_they_wrote_or_why_they_stayed_silent() {
        let s = Served::new("surface-proactive").await;
        let data = s.t.data();
        let _model = MockModel::start(
            &s.profile(),
            vec![MockModel::tool("r1", crate::agent::conversation::REACH, json!({ "message": "Bugün seni düşündüm." })), MockModel::text(&[]), MockModel::tool("q1", crate::agent::conversation::SILENT, json!({ "reason": "Daha yeni konuştuk." })), MockModel::text(&[])],
            "Başlık",
        )
        .await;
        crate::agent::proactive::test_memory::ready_after(&s.profile(), 0);
        let (client, ear) = s.client(ProtocolVersion::V_2025_06_18).await;
        crate::agent::proactive::run(s.t.handle(), &data).await;
        crate::agent::proactive::run(s.t.handle(), &data).await;
        let runs = crate::agent::proactive::runs(&data, 0, 10).unwrap();
        assert_eq!(runs.items.len(), 2);
        let (silent, spoke) = (&runs.items[0], &runs.items[1]);
        assert_eq!(spoke.status, "spoke");
        assert_eq!(spoke.checks[0].text.as_deref(), Some("Bugün seni düşündüm."));
        assert!(spoke.checks[0].blocks.iter().any(|b| b["type"] == "tool" && b["name"] == crate::agent::conversation::REACH && b["status"] == "done"), "{:?}", spoke.checks[0].blocks);
        assert_eq!(silent.status, "silent");
        assert_eq!(silent.checks[0].reason.as_deref(), Some("Daha yeni konuştuk."));
        let items = until("wake-up events", || {
            let items = fed(&s.profile(), None);
            (items.iter().filter(|i| i.kind == "proactive.finished").count() >= 2).then_some(items)
        })
        .await;
        assert!(has_all(&kinds_of(&items), &["proactive.started", "proactive.step", "proactive.check", "proactive.finished"]));
        assert!(items.iter().any(|i| i.kind == "proactive.finished" && i.data["written"][0]["text"] == "Bugün seni düşündüm."));
        assert!(items.iter().any(|i| i.kind == "proactive.finished" && i.data["silences"][0]["reason"] == "Daha yeni konuştuk."));
        let status = call(&client, crate::serve::live::PROACTIVE, json!({}), None).await;
        assert_eq!(status["wakeups"].as_array().unwrap().len(), 2, "{status}");
        let (_, http) = s.get("/v1/proactive?limit=1").await;
        assert_eq!((http["wakeups"].as_array().unwrap().len(), http["next_offset"].as_u64()), (1, Some(1)), "{http}");
        until("pushed wake-ups", || has_all(&ear.kinds(), &["proactive.started", "proactive.finished"]).then_some(())).await;
        client.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn background_commands_stream_their_output_and_exit_and_long_tools_report_progress() {
        let s = Served::new("surface-shell").await;
        let data = s.t.data();
        system_on(&data);
        let key = s.key_id();
        let work = crate::serve::store::work_session(&data.conn().unwrap(), &key, None, 1).unwrap();
        let hub = s.t.state().tools_for(&s.profile()).unwrap();
        let (client, ear) = s.client(ProtocolVersion::V_2025_06_18).await;
        let (script, command) = if cfg!(windows) {
            let mut cmd = tokio::process::Command::new("powershell.exe");
            cmd.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "-"]);
            ("Write-Output eins; Start-Sleep -Milliseconds 1500; Write-Output zwei", cmd)
        } else {
            let mut cmd = tokio::process::Command::new("/bin/bash");
            cmd.args(["--noprofile", "--norc"]);
            ("echo eins; sleep 1.5; echo zwei", cmd)
        };
        let dir = crate::testing::TempDir::new("surface-shell-logs");
        let job = hub.jobs().start(Some(s.t.handle()), &s.profile(), &work, script, command, dir.to_path_buf(), dir.join("logs"), None).unwrap();
        let draw = feed::track("cizim-1", &s.profile(), Some(&work), "draw");
        let handle = s.t.handle().clone();
        let painter_profile = s.profile();
        let painter = tokio::spawn(async move {
            for step in 1..=4 {
                tokio::time::sleep(Duration::from_millis(200)).await;
                crate::alerts::emit_for(&handle, &painter_profile, crate::imagegen::PROGRESS_EVENT, json!({ "job": "cizim-1", "stage": "denoise", "progress": step as f64 / 4.0 }));
            }
        });
        let first = call(&client, crate::tools::computer::jobs::OUTPUT, json!({ "job_id": job.id, "wait": 45 }), None).await;
        assert!(first.to_string().contains("eins"), "{first}");
        let read = call(&client, crate::tools::computer::jobs::OUTPUT, json!({ "job_id": job.id, "wait": 45, "since": first["since"] }), Some(11)).await;
        assert!(read.to_string().contains("zwei"), "{read}");
        painter.await.unwrap();
        drop(draw);
        let items = until("the job's exit", || {
            let items = fed(&s.profile(), Some(&work));
            items.iter().any(|i| i.kind == "shell.exited").then_some(items)
        })
        .await;
        let output: String = items.iter().filter(|i| i.kind == "shell.output").filter_map(|i| i.data["text"].as_str()).collect();
        assert!(output.contains("eins") && output.contains("zwei"), "{output}");
        let first_output = items.iter().position(|i| i.kind == "shell.output").unwrap();
        let exit = items.iter().position(|i| i.kind == "shell.exited").unwrap();
        assert!(first_output < exit && items[exit].data["exitCode"] == 0, "output arrives live, before the exit");
        let progress: Vec<f64> = items.iter().filter(|i| i.kind == "tool.progress").filter_map(|i| i.data["progress"].as_f64()).collect();
        assert_eq!(progress, vec![0.25, 0.5, 0.75, 1.0], "a long tool's progress is told with its conversation");
        assert!(items.iter().filter(|i| i.kind == "tool.progress").all(|i| i.data["tool"] == "draw"));
        assert!(!ear.all("progress").is_empty(), "the call in flight gets progress notifications");
        let (_, page) = s.get(&format!("/v1/events?kinds=shell,tool.progress&conversation={work}&limit=500")).await;
        assert!(page["events"].as_array().unwrap().iter().any(|e| e["kind"] == "shell.exited"), "{page}");
        crate::serve::feed::progress(s.t.handle(), &s.profile(), Some(&work), crate::tools::listen::LISTEN, "dinle-1", "listening", 0.0);
        until("listening progress", || fed(&s.profile(), Some(&work)).into_iter().find(|i| i.kind == "tool.progress" && i.data["tool"] == crate::tools::listen::LISTEN)).await;
        client.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn approvals_are_seen_and_announced_never_granted_over_mcp_or_outside_the_keys_own_work_and_questions_are_answered_remotely() {
        let s = Served::new("surface-approvals").await;
        let data = s.t.data();
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "İş", 1).unwrap().id;
        let hub = s.t.state().tools_for(&s.profile()).unwrap();
        let (client, ear) = s.client(ProtocolVersion::V_2025_06_18).await;
        let asking = {
            let hub = hub.clone();
            let handle = s.t.handle().clone();
            let session = session.clone();
            tokio::spawn(async move {
                hub.approvals().ask(Some(&handle), crate::tools::approval::Asking { session: &session, scope: crate::tools::approval::Scope::Shell, tool: "shell_run", detail: "rm -rf eski", cwd: None, agent: None, suggestion: None, remote: true, job: None }, None).await
            })
        };
        until("the approval waits", || (!hub.approvals().pending().is_empty()).then_some(())).await;
        let listed = call(&client, crate::serve::live::APPROVALS, json!({}), None).await;
        assert_eq!(listed["approvals"][0]["detail"], "rm -rf eski", "{listed}");
        let (_, http) = s.get("/v1/approvals").await;
        let id = http["approvals"][0]["id"].as_str().unwrap().to_string();
        let tools = names(&client.list_all_tools().await.unwrap());
        assert!(!tools.iter().any(|t| t.contains("approv") && t != crate::serve::live::APPROVALS || t.contains("decide") || t.contains("allow") || t.contains("deny")), "no tool can decide: {tools:?}");
        for path in [format!("/v1/approvals/{id}"), format!("/v1/approvals/{id}/allow")] {
            let (status, _) = s.post(&path, json!({ "choice": "once" })).await;
            assert!(status == 404 || status == 405, "{path}: {status}");
        }
        for choice in ["once", "session", "always", "deny"] {
            let (status, refused) = s.post(&format!("/v1/approvals/{id}/decide"), json!({ "choice": choice })).await;
            assert_eq!(status, 404, "a key never decides for a conversation that is not its own work: {choice}");
            assert!(refused.contains("approval_gone"), "and says so in a way an app can tell from a missing route: {refused}");
        }
        for name in ["approval_decide", "tools_approval_decide", "approve"] {
            let refused = client.call_tool(CallToolRequestParams::new(name.to_string())).await;
            assert!(refused.is_err() || refused.as_ref().is_ok_and(|r| r.is_error == Some(true)), "{name}");
        }
        assert_eq!(hub.approvals().pending().len(), 1, "it still waits for the person");
        until("the waiting approval is pushed", || ear.kinds().iter().any(|k| k == "approval.waiting").then_some(())).await;
        assert!(hub.approvals().decide(&id, crate::tools::approval::Choice::Deny), "the person decides in the app");
        assert_eq!(asking.await.unwrap(), crate::tools::approval::Outcome::Denied);
        until("the decision is pushed", || ear.kinds().iter().any(|k| k == "approval.decided").then_some(())).await;

        let question = crate::tools::question::Question {
            id: crate::chat::store::new_id(),
            session_id: session.clone(),
            questions: vec![crate::tools::question::Item { question: "Çay mı kahve mi?".into(), header: None, options: vec![crate::tools::question::Choice { label: "Çay".into(), description: None, preview: None }, crate::tools::question::Choice { label: "Kahve".into(), description: None, preview: None }], multi_select: false }],
            created_at: 1,
            status: "pending",
        };
        let qid = question.id.clone();
        let waiting = {
            let hub = hub.clone();
            let handle = s.t.handle().clone();
            tokio::spawn(async move { hub.questions().ask(&handle, question, tokio_util::sync::CancellationToken::new()).await })
        };
        until("the question waits", || (!hub.questions().pending().is_empty()).then_some(())).await;
        let asked = call(&client, crate::serve::live::QUESTIONS, json!({}), None).await;
        assert_eq!(asked["questions"][0]["questions"][0]["question"], "Çay mı kahve mi?");
        let wrong = call(&client, crate::serve::live::ANSWER, json!({ "id": qid, "answers": [{ "choices": ["Su"] }] }), None).await;
        assert_eq!(wrong["error"], "invalid_answer", "{wrong}");
        let (status, body) = s.post(&format!("/v1/questions/{qid}/answer"), json!({ "answers": [{ "choices": ["Çay"] }] })).await;
        assert_eq!(status, 200, "{body}");
        assert_eq!(waiting.await.unwrap().unwrap().answers[0].choices, vec!["Çay".to_string()]);
        until("question events", || has_all(&ear.kinds(), &["question.asked", "question.answered"]).then_some(())).await;
        client.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn conversations_and_messages_page_past_a_thousand_and_a_bound_key_sees_only_its_own() {
        let s = Served::new("surface-paging").await;
        let data = s.t.data();
        let busy = {
            let conn = data.conn().unwrap();
            conn.execute_batch("BEGIN").unwrap();
            for i in 0..1050 {
                crate::chat::store::create_session(&conn, &format!("Sohbet {i}"), 10 + i).unwrap();
            }
            let busy = crate::chat::store::create_session(&conn, "Uzun", 5000).unwrap().id;
            for i in 0..600 {
                crate::testing::chat_turn(&conn, &busy, &format!("soru {i}"), &format!("cevap {i}"), 6000 + i);
            }
            conn.execute_batch("COMMIT").unwrap();
            busy
        };
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        let mut seen = std::collections::HashSet::new();
        let mut offset = 0;
        loop {
            let page = call(&client, crate::serve::live::CHATS, json!({ "tab": "all", "limit": 200, "offset": offset }), None).await;
            for c in page["conversations"].as_array().unwrap() {
                assert!(seen.insert(c["id"].as_str().unwrap().to_string()), "a conversation is listed once");
            }
            match page["next_offset"].as_u64() {
                Some(n) => offset = n,
                None => break,
            }
        }
        assert_eq!(seen.len(), 1051);
        let mut texts = Vec::new();
        let mut after = 0;
        loop {
            let (_, page) = s.get(&format!("/v1/conversations/{busy}/messages?after_seq={after}&limit=200")).await;
            let messages = page["messages"].as_array().unwrap().clone();
            texts.extend(messages.iter().map(|m| m["text"].as_str().unwrap().to_string()));
            after = page["next_after_seq"].as_i64().unwrap_or(after);
            if page["more"] != true {
                break;
            }
        }
        assert_eq!(texts.len(), 1200);
        assert_eq!((texts[0].as_str(), texts[1199].as_str()), ("soru 0", "cevap 599"));
        let newest = call(&client, crate::serve::live::READ, json!({ "conversation": busy, "limit": 2 }), None).await;
        assert_eq!(newest["messages"][0]["text"], "cevap 599", "the newest come first without a cursor");
        let older = call(&client, crate::serve::live::READ, json!({ "conversation": busy, "limit": 2, "before_seq": newest["next_before_seq"] }), None).await;
        assert_eq!(older["messages"][0]["text"], "cevap 598");
        let resources = client.list_all_resources().await.unwrap();
        let chat_uris = resources.iter().filter(|r| r.uri.starts_with(crate::serve::live::CHAT_URI)).count();
        assert_eq!(chat_uris, 1051, "resources/list pages through every conversation");

        let key = s.key_id();
        crate::serve::store::set_key_speaker(&data.conn().unwrap(), &key, Some("Ayşe")).unwrap();
        let (bound, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        let mine = call(&bound, crate::serve::live::CHATS, json!({ "tab": "all" }), None).await;
        assert_eq!(mine["total"], 0, "a key that belongs to someone sees only their conversations: {}", mine["total"]);
        let hidden = call(&bound, crate::serve::live::READ, json!({ "conversation": busy }), None).await;
        assert_eq!(hidden["error"], "not_found");
        let _model = MockModel::start(&s.profile(), vec![], "Merhaba Ayşe").await;
        let sent = call(&bound, crate::serve::live::SEND, json!({ "text": "Ben Ayşe", "wait": 60 }), None).await;
        let own = sent["conversation"].as_str().unwrap().to_string();
        let mine = call(&bound, crate::serve::live::CHATS, json!({ "tab": "all" }), None).await;
        assert_eq!(mine["conversations"][0]["id"], own.as_str());
        let theirs = call(&bound, crate::serve::live::EVENTS, json!({}), None).await;
        assert!(theirs["events"].as_array().unwrap().iter().all(|e| e["conversation"].is_null() || e["conversation"] == own.as_str()), "events of other conversations stay closed");
        bound.cancel().await.unwrap();
        client.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn subscribed_resources_announce_their_changes_on_both_protocols() {
        let s = Served::new("surface-subscribe").await;
        let data = s.t.data();
        let (legacy, ear) = s.client(ProtocolVersion::V_2025_06_18).await;
        legacy.subscribe(SubscribeRequestParams::new("blackshard://tasks")).await.unwrap();
        legacy.subscribe(SubscribeRequestParams::new("blackshard://chats")).await.unwrap();
        let (current, _) = s.client(ProtocolVersion::V_2026_07_28).await;
        let mut subscription = current.listen(SubscriptionFilter::builder().resources_list_changed().resource_subscriptions(["blackshard://artifacts"]).build()).await.unwrap();
        let author = crate::agent::Author { source: crate::agent::Source::Chat, session: None, speaker: None };
        crate::agent::tasks::create(&data.conn().unwrap(), &author, &crate::agent::tasks::NewTask { title: "Hediye al", details: "", due: None, status: None }, 1).unwrap();
        crate::alerts::emit_for(s.t.handle(), &s.profile(), crate::agent::tasks::CHANGED_EVENT, ());
        let piece = crate::agent::artifacts::create(&data.conn().unwrap(), &author, &crate::agent::artifacts::NewArtifact { kind: "document", language: None, title: "Plan", content: "# Plan" }, None, 1).unwrap();
        crate::alerts::emit_for(s.t.handle(), &s.profile(), crate::agent::artifacts::CHANGED_EVENT, json!({ "id": piece.id }));
        crate::chat::store::create_session(&data.conn().unwrap(), "Yeni", 1).unwrap();
        crate::alerts::emit_for(s.t.handle(), &s.profile(), crate::chat::SESSIONS_EVENT, ());
        until("tasks and chats are updated", || {
            let updated = ear.all("updated");
            (updated.contains(&json!("blackshard://tasks")) && updated.contains(&json!("blackshard://chats"))).then_some(())
        })
        .await;
        assert!(!ear.all("list_changed").is_empty(), "a new conversation changes the resource list");
        let mut got = Vec::new();
        while !got.iter().any(|n: &ServerNotification| matches!(n, ServerNotification::ResourceUpdatedNotification(u) if u.params.uri == "blackshard://artifacts")) {
            match tokio::time::timeout(Duration::from_secs(20), subscription.next()).await {
                Ok(Ok(Some(n))) => got.push(n),
                other => panic!("no update on the listen stream: {other:?}"),
            }
        }
        let tasks = legacy.read_resource(ReadResourceRequestParams::new("blackshard://tasks?limit=1")).await.unwrap();
        let body: Value = match &tasks.contents[0] {
            rmcp::model::ResourceContents::TextResourceContents { text, .. } => serde_json::from_str(text).unwrap(),
            other => panic!("{other:?}"),
        };
        assert_eq!(body["items"][0]["title"], "Hediye al");
        let (_, http) = s.get("/v1/state/artifacts").await;
        assert_eq!(http["items"][0]["title"], "Plan");
        let (_, changes) = s.get("/v1/events?kinds=resource").await;
        let resources: Vec<&str> = changes["events"].as_array().unwrap().iter().filter_map(|e| e["data"]["resource"].as_str()).collect();
        assert!(["tasks", "artifacts", "chats"].iter().all(|r| resources.contains(r)), "the API sees the same changes in its feed: {resources:?}");
        legacy.cancel().await.unwrap();
        current.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn api_conversations_are_kept_only_when_the_key_says_so_never_by_the_store_field() {
        let s = Served::new("surface-keep").await;
        let data = s.t.data();
        {
            let mut settings = crate::chat::load_settings(&data).unwrap();
            settings.provider = crate::chat::Provider::Api;
            settings.api_model = "test/model".into();
            crate::chat::save_settings(&data, settings).unwrap();
        }
        let _model = MockModel::start(&s.profile(), vec![], "Merhaba, ben Elif.").await;
        let ask = |body: Value| s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&body).send();
        let messages = || data.conn().unwrap().query_row("SELECT COUNT(*) FROM chat_messages", [], |r| r.get::<_, i64>(0)).unwrap();
        let answer = ask(json!({ "model": "blackshard", "store": true, "messages": [{ "role": "user", "content": "Sen kimsin?" }] })).await.unwrap();
        let status = answer.status();
        let body: Value = answer.json().await.unwrap();
        assert_eq!(status, 200, "{body}");
        assert_eq!(body["choices"][0]["message"]["content"], "Merhaba, ben Elif.");
        assert_eq!(messages(), 0, "store: true alone keeps nothing");
        let key = s.key_id();
        let view = crate::serve::store::set_key_keep(&data.conn().unwrap(), &key, true).unwrap();
        assert!(view.keep);
        let answer = ask(json!({ "model": "blackshard", "stream": true, "messages": [{ "role": "user", "content": "Bugün ne yaptın?" }] })).await.unwrap();
        assert!(answer.text().await.unwrap().contains("[DONE]"));
        let work = crate::db::get_setting(&data.conn().unwrap(), &format!("serve.work.{key}")).unwrap().unwrap();
        let kept = crate::chat::store::messages(&data.conn().unwrap(), &work).unwrap();
        let texts: Vec<String> = kept.iter().map(|m| crate::serve::surface::message_json(m)["text"].as_str().unwrap_or("").to_string()).collect();
        assert_eq!(texts, vec!["Bugün ne yaptın?".to_string(), "Merhaba, ben Elif.".to_string()], "the key's own setting keeps the exchange in its conversation");
        until("the kept exchange is in the feed", || fed(&s.profile(), Some(&work)).into_iter().find(|i| i.kind == "chat.message" && i.data["role"] == "assistant")).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn each_conversation_on_one_key_keeps_its_own_speaker_and_the_key_learns_only_from_requests_without_one() {
        let s = Served::new("surface-speakers").await;
        let data = s.t.data();
        {
            let mut settings = crate::chat::load_settings(&data).unwrap();
            settings.provider = crate::chat::Provider::Api;
            settings.api_model = "test/model".into();
            crate::chat::save_settings(&data, settings).unwrap();
        }
        let named = |id: &str, name: &str| MockModel::tool(id, crate::agent::tools::SPEAKER, json!({ "name": name }));
        let model = MockModel::start(&s.profile(), vec![named("s1", "Valencio"), MockModel::text(&["Memnun oldum Valencio."]), MockModel::text(&["Merhaba."]), MockModel::text(&["Hamle sende."]), MockModel::text(&["Tamam."]), named("s2", "Mert"), MockModel::text(&["Selam Mert."]), MockModel::text(&["Yine selam."]), MockModel::text(&["Selam."])], "Tamam.").await;
        let key = s.key_id();
        let ask = |blackshard: Value, user: Option<&str>, text: &str| {
            let mut body = json!({ "model": "blackshard", "messages": [{ "role": "user", "content": text }] });
            if !blackshard.is_null() {
                body["blackshard"] = blackshard;
            }
            if let Some(user) = user {
                body["user"] = json!(user);
            }
            s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&body).send()
        };
        let seen = || model.requests.lock().unwrap().last().cloned().unwrap_or_default().to_string();
        let asked = || model.requests.lock().unwrap().len();
        let unknown = crate::t!("ai.agent.prompt.talking_unknown");
        let key_speaker = || crate::serve::store::key_speaker(&data.conn().unwrap(), &key).unwrap();

        let first = ask(json!({ "speaker": null }), None, "Merhaba, ben Valencio. Satranç oynayalım mı?").await.unwrap();
        assert_eq!(first.status(), 200, "{}", first.text().await.unwrap());
        assert_eq!(key_speaker(), None, "a name learned in one conversation never becomes the key's");

        let second = ask(json!({ "speaker": null }), None, "Selam, ben Kumsal.").await.unwrap();
        assert_eq!(second.status(), 200);
        let prompt = seen();
        assert!(!prompt.contains("Valencio"), "a new conversation on the same key starts with nobody named: {prompt}");
        assert!(prompt.contains(&unknown), "and the clone is told, as in the app's own chat, that it doesn't know who it is talking with yet: {prompt}");

        let back = ask(json!({ "speaker": "Valencio" }), None, "Hamlemi yaptım.").await.unwrap();
        assert_eq!(back.status(), 200);
        let prompt = seen();
        assert!(prompt.contains("Valencio") && !prompt.contains(&unknown), "the first conversation keeps the name its engram learned");

        let owner = ask(json!({ "speaker": "Valencio" }), Some("Kumsal"), "Benim.").await.unwrap();
        assert_eq!(owner.status(), 200);
        let prompt = seen();
        assert!(prompt.contains("Kumsal") && !prompt.contains("Valencio"), "a name the person set themselves wins over a learned one: {prompt}");
        assert_eq!(key_speaker(), None);

        let wrong = ask(json!({ "speaker": 7 }), None, "x").await.unwrap();
        assert_eq!(wrong.status(), 400, "a speaker is a name or null");

        let before = asked();
        let plain = ask(Value::Null, None, "Ben Mert.").await.unwrap();
        assert_eq!(plain.status(), 200);
        let first_call = model.requests.lock().unwrap()[before].to_string();
        assert!(!first_call.contains(&unknown), "a client without conversations of its own gets no such line: {first_call}");
        assert_eq!(key_speaker().as_deref(), Some("Mert"), "a client that doesn't name its conversations still has the key remember who uses it");
        let again = ask(Value::Null, None, "Ben yine geldim.").await.unwrap();
        assert_eq!(again.status(), 200);
        assert!(seen().contains("Mert"));
        let fresh = ask(json!({ "speaker": null }), None, "Merhaba.").await.unwrap();
        assert_eq!(fresh.status(), 200);
        assert!(!seen().contains("Mert"), "nor does the key's name reach a conversation that names its own");

        let conn = data.conn().unwrap();
        let ayse = crate::people::create(&conn, &crate::people::PersonInput { name: "Ayşe Kaya".into(), ..crate::people::PersonInput::default() }, "manual", 1).unwrap();
        crate::serve::store::set_key_person(&conn, &key, Some(&ayse)).unwrap();
        let work = crate::serve::store::work_session(&conn, &key, None, 2).unwrap();
        drop(conn);
        for (blackshard, user) in [(json!({ "speaker": null }), None), (json!({ "speaker": "Valencio" }), None), (Value::Null, Some("Kumsal"))] {
            let answer = ask(blackshard, user, "Merhaba.").await.unwrap();
            assert_eq!(answer.status(), 200);
            assert_eq!(crate::agent::person::of_session(&data.conn().unwrap(), &work).unwrap().as_deref(), Some(ayse.as_str()), "a key the owner gave to a person stays that person in every conversation");
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_key_whose_app_names_its_conversations_drops_an_old_name_and_lists_every_task_its_requests_made() {
        let s = Served::new("surface-speaker-lists").await;
        let data = s.t.data();
        {
            let mut settings = crate::chat::load_settings(&data).unwrap();
            settings.provider = crate::chat::Provider::Api;
            settings.api_model = "test/model".into();
            crate::chat::save_settings(&data, settings).unwrap();
        }
        let key = s.key_id();
        let mehmet = {
            let conn = data.conn().unwrap();
            crate::serve::store::set_key_speaker(&conn, &key, Some("Valencio")).unwrap();
            let app_chat = crate::chat::store::create_session(&conn, "Uygulamadaki sohbet", 1).unwrap().id;
            let author = crate::agent::Author { source: crate::agent::Source::Chat, session: Some(app_chat), speaker: Some("Mehmet".into()) };
            crate::agent::tasks::create(&conn, &author, &crate::agent::tasks::NewTask { title: "Mehmet'in görevi", details: "", due: None, status: None }, 2).unwrap().id
        };
        let task = |id: &str, title: &str| MockModel::tool(id, crate::agent::tasks::CREATE, json!({ "title": title }));
        let _model = MockModel::start(&s.profile(), vec![task("v", "Valencio'nun görevi"), MockModel::text(&["Tamam Valencio."]), task("k", "Kumsal'ın görevi"), MockModel::text(&["Tamam Kumsal."]), task("n", "İsimsiz görev"), MockModel::text(&["Tamam."])], "Tamam.").await;
        let ask = |blackshard: Value, user: Option<&str>| {
            let mut body = json!({ "model": "blackshard", "messages": [{ "role": "user", "content": "Bir görev yaz." }], "blackshard": blackshard });
            if let Some(user) = user {
                body["user"] = json!(user);
            }
            s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&body).send()
        };
        assert_eq!(s.get("/v1/collective/settings").await.0, 403, "a key that carries a name is someone else's");

        assert_eq!(ask(json!({ "speaker": "Valencio" }), None).await.unwrap().status(), 200);
        assert_eq!(crate::serve::store::key_speaker(&data.conn().unwrap(), &key).unwrap(), None, "an app that names each conversation itself leaves no name on its key, so a name from before stops applying to everything else the key asks");
        assert_eq!(ask(json!({ "speaker": null }), Some("Kumsal")).await.unwrap().status(), 200);
        assert_eq!(ask(json!({ "speaker": null }), None).await.unwrap().status(), 200);
        assert_eq!(s.get("/v1/collective/settings").await.0, 200, "the key is the owner's own connection again");

        let listed = |page: &Value| -> Vec<(String, bool)> {
            let mut all: Vec<(String, bool)> = page["items"].as_array().unwrap().iter().map(|t| (t["title"].as_str().unwrap().to_string(), t["own"].as_bool().unwrap())).collect();
            all.sort();
            all
        };
        let made = vec![("Kumsal'ın görevi".to_string(), true), ("Valencio'nun görevi".to_string(), true), ("İsimsiz görev".to_string(), true)];
        let (status, page) = s.get("/v1/state/tasks").await;
        assert_eq!(status, 200, "{page}");
        assert_eq!(listed(&page), made, "every task the key's requests made is listed as its own, whoever each conversation was with, and a task someone made in the app is not: {page}");
        let kumsal = page["items"].as_array().unwrap().iter().find(|t| t["title"] == "Kumsal'ın görevi").unwrap()["id"].as_str().unwrap().to_string();
        let (status, done) = s.post(&format!("/v1/tasks/{kumsal}/status"), json!({ "status": "done" })).await;
        assert_eq!(status, 200, "the key changes a task its own request made: {done}");
        assert_eq!(s.post(&format!("/v1/tasks/{mehmet}/status"), json!({ "status": "done" })).await.0, 404);

        let conn = data.conn().unwrap();
        let ayse = crate::people::create(&conn, &crate::people::PersonInput { name: "Ayşe Kaya".into(), ..crate::people::PersonInput::default() }, "manual", 3).unwrap();
        crate::serve::store::set_key_person(&conn, &key, Some(&ayse)).unwrap();
        drop(conn);
        assert_eq!(s.get("/v1/collective/settings").await.0, 403, "a key the owner gave to a person stays that person's");
        let (_, page) = s.get("/v1/state/tasks").await;
        assert_eq!(listed(&page), made, "and still sees only its own tasks and nobody else's: {page}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_artifact_an_api_request_writes_belongs_to_that_requests_key() {
        let s = Served::new("surface-artifact-key").await;
        let data = s.t.data();
        {
            let mut settings = crate::chat::load_settings(&data).unwrap();
            settings.provider = crate::chat::Provider::Api;
            settings.api_model = "test/model".into();
            crate::chat::save_settings(&data, settings).unwrap();
        }
        let (other, in_app) = {
            let conn = data.conn().unwrap();
            let other = crate::serve::store::create_key(&conn, "Başka istemci", crate::serve::store::KeyLimits { rate_limit: None, expires_at: None }, 1).unwrap().secret;
            let app_chat = crate::chat::store::create_session(&conn, "Uygulamadaki sohbet", 1).unwrap().id;
            let author = crate::agent::Author { source: crate::agent::Source::Chat, session: Some(app_chat), speaker: None };
            let in_app = crate::agent::artifacts::create(&conn, &author, &crate::agent::artifacts::NewArtifact { kind: "document", language: None, title: "Uygulamadaki mektup", content: "# Mektup" }, None, 2).unwrap().id;
            (other, in_app)
        };
        let write = MockModel::tool("a", crate::agent::artifact_tools::CREATE, json!({ "title": "Kumsal'ın mektubu", "kind": "document", "content": "# Merhaba" }));
        let _model = MockModel::start(&s.profile(), vec![write, MockModel::text(&["Yazdım."])], "Tamam.").await;
        let body = json!({ "model": "blackshard", "messages": [{ "role": "user", "content": "Bir mektup yaz." }], "user": "Kumsal", "blackshard": { "speaker": null } });
        let answer = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&body).send().await.unwrap();
        assert_eq!(answer.status(), 200);

        let (status, page) = s.get("/v1/state/artifacts").await;
        assert_eq!(status, 200, "{page}");
        let own = |title: &str| page["items"].as_array().unwrap().iter().find(|a| a["title"] == title).map(|a| (a["id"].as_str().unwrap().to_string(), a["own"].clone()));
        let (mine, flag) = own("Kumsal'ın mektubu").expect("the artifact the request wrote is listed");
        assert_eq!(flag, json!(true), "the artifact a request wrote is that key's own: {page}");
        assert_eq!(own("Uygulamadaki mektup").map(|o| o.1), Some(json!(false)), "one written in the app is not");

        let save = json!({ "content": "# Merhaba\nyeni satır" });
        let (status, saved) = s.post(&format!("/v1/artifacts/{mine}"), save.clone()).await;
        assert_eq!(status, 200, "the key saves a new version of what its request wrote: {saved}");
        assert_eq!(crate::agent::artifacts::get_any(&data.conn().unwrap(), &mine).unwrap().unwrap().version, 2);
        assert_eq!(s.post(&format!("/v1/artifacts/{in_app}"), save.clone()).await.0, 404, "nor what was written in the app");
        let theirs = s.http.post(format!("{}/v1/artifacts/{mine}", s.base)).bearer_auth(&other).json(&save).send().await.unwrap();
        assert_eq!(theirs.status(), 404, "another key never changes it");
        let deleted = s.http.delete(format!("{}/v1/artifacts/{mine}", s.base)).bearer_auth(&s.secret).send().await.unwrap();
        assert_eq!(deleted.status(), 200, "and the key may delete it");
        assert!(crate::agent::artifacts::get_any(&data.conn().unwrap(), &mine).unwrap().is_none());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn collective_search_and_inspect_check_what_they_are_asked_before_reaching_collective() {
        let s = Served::new("surface-collective-search").await;
        async fn posted(s: &Served, path: &str, body: Value) -> (u16, Value) {
            let (status, text) = s.post(path, body).await;
            (status, serde_json::from_str(&text).unwrap_or(Value::Null))
        }
        let (status, body) = posted(&s, "/v1/collective/search", json!({ "rank": [] })).await;
        assert_eq!(status, 400, "a search without criteria is refused before anything leaves: {body}");
        assert_eq!(body["error"]["code"], "invalid_request", "{body}");
        for ids in [json!([]), json!(["kisa"]), Value::Array(vec![json!("a".repeat(32)); collective_protocol::discovery::MAX_INSPECT + 1].into_iter().enumerate().map(|(i, _)| json!(format!("{:032x}", i + 1))).collect())] {
            let (status, body) = posted(&s, "/v1/collective/inspect", json!({ "ids": ids })).await;
            assert_eq!(status, 400, "{ids}: {body}");
            assert_eq!(body["error"]["code"], "invalid_request", "{body}");
        }
        let (status, body) = posted(&s, "/v1/collective/search", json!({ "criteria": ["chef"], "page": 1 })).await;
        assert!(status != 200 && status != 400 && status < 500, "a well-formed search from a profile that never joined Collective is refused as Collective refuses it: {status} {body}");
        let (status, body) = posted(&s, "/v1/collective/inspect", json!({ "ids": ["a".repeat(32)] })).await;
        assert!(status != 200 && status != 400 && status < 500, "{status} {body}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_owner_key_reads_threads_another_engram_started_and_never_one_a_person_started() {
        let s = Served::new("surface-agent-threads").await;
        let data = s.t.data();
        let me = data.profile_id.clone();
        let (agent, person, offer, person_offer) = {
            let conn = data.conn().unwrap();
            let thread = |peer: char, conversation: char, by: collective_protocol::conversations::SentBy| {
                let session = crate::chat::store::create_session(&conn, "Gelen", 1).unwrap().id;
                crate::collective::threads::add_thread(&conn, &crate::collective::threads::Thread { direction: "in".into(), peer: peer.to_string().repeat(32), conversation: conversation.to_string().repeat(32), kind: "in".into(), session_id: session.clone(), specters: vec!["expert".into()], created_at: 1 }).unwrap();
                crate::collective::threads::set_sent_by(&conn, &session, by).unwrap();
                crate::testing::chat_turn(&conn, &session, "Bu kodu hızlandırır mısın?", "Teklif yazdım.", 2);
                session
            };
            let agent = thread('a', 'c', collective_protocol::conversations::SentBy::Agent);
            let person = thread('b', 'd', collective_protocol::conversations::SentBy::Human);
            crate::collective::threads::set_sent_by(&conn, &agent, collective_protocol::conversations::SentBy::Human).unwrap();
            let offer = |id: char, conversation: char, caller: char, session: &str| {
                let id = id.to_string().repeat(32);
                conn.execute("INSERT INTO collective_offers (id, conversation, owner, caller, specters, price_micro, delivery_hours, state, created_at, expires_at, updated_at) VALUES (?1, ?2, ?3, ?4, '[\"expert\"]', 120000000, 36, 'open', 1, 9999999999999, 1)", rusqlite::params![id, conversation.to_string().repeat(32), me, caller.to_string().repeat(32)]).unwrap();
                crate::collective::offers::set_session(&conn, &id, session).unwrap();
                id
            };
            let o = offer('e', 'c', 'a', &agent);
            let p = offer('f', 'd', 'b', &person);
            (agent, person, o, p)
        };
        let (status, listed) = s.get("/v1/collective/agent-threads").await;
        assert_eq!(status, 200, "{listed}");
        let sessions: Vec<&str> = listed["threads"].as_array().unwrap().iter().map(|t| t["thread"]["sessionId"].as_str().unwrap()).collect();
        assert_eq!(sessions, vec![agent.as_str()], "only the thread another engram started, and a later message never changes who started it: {listed}");
        assert_eq!(listed["threads"][0]["offers"][0]["id"], offer.as_str(), "with the offer our engram made there");
        let (status, read) = s.get(&format!("/v1/collective/agent-threads/{agent}")).await;
        assert_eq!(status, 200, "{read}");
        assert_eq!(read["chat"].as_array().unwrap().len(), 2, "what the other engram asked and our engram's answer: {read}");
        assert_eq!(read["offers"][0]["direction"], "in", "the offer is our engram's own");
        assert_eq!(s.get(&format!("/v1/collective/agent-threads/{person}")).await.0, 404, "a thread a person started stays in BlackShard");
        assert_eq!(s.post(&format!("/v1/collective/offers/{person_offer}/withdraw"), json!({})).await.0, 404, "and so does withdrawing its offer");
        let (status, text) = s.post(&format!("/v1/collective/offers/{offer}/withdraw"), json!({})).await;
        assert!(status != 200 && status != 404 && status != 403, "withdrawing our engram's open offer in an engram's thread goes on to Collective, which this profile never joined: {status} {text}");
        let named = crate::serve::store::create_key(&data.conn().unwrap(), "Ayşe'nin", crate::serve::store::KeyLimits { rate_limit: None, expires_at: None }, 1).unwrap();
        crate::serve::store::set_key_speaker(&data.conn().unwrap(), &named.key.id, Some("Ayşe")).unwrap();
        let theirs = s.http.get(format!("{}/v1/collective/agent-threads", s.base)).bearer_auth(&named.secret).send().await.unwrap();
        assert_eq!(theirs.status(), 403, "a key that carries someone's name never sees them");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn collective_conversations_stay_out_of_every_surface() {
        let s = Served::new("surface-mcp-job").await;
        let data = s.t.data();
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        let incoming = {
            let conn = data.conn().unwrap();
            let incoming = crate::chat::store::create_session(&conn, "Gelen", 1).unwrap().id;
            crate::collective::threads::add_thread(&conn, &crate::collective::threads::Thread { direction: "in".into(), peer: "q".repeat(32), conversation: "d".repeat(32), kind: "in".into(), session_id: incoming.clone(), specters: vec!["legacy".into()], created_at: 1 }).unwrap();
            crate::testing::chat_turn(&conn, &incoming, "Merhaba Specter", "Merhaba", 2);
            incoming
        };
        for tab in ["all", "in"] {
            let listed = call(&client, crate::serve::live::CHATS, json!({ "tab": tab }), None).await;
            assert!(!listed["conversations"].as_array().unwrap().iter().any(|c| c["id"] == incoming.as_str()), "{tab}: {listed}");
        }
        let read = call(&client, crate::serve::live::READ, json!({ "conversation": incoming }), None).await;
        assert_eq!(read["error"], "not_found", "an incoming Specter conversation is never read remotely");
        let hub = s.t.state().tools_for(&s.profile()).unwrap();
        let question = crate::tools::question::Question { id: crate::chat::store::new_id(), session_id: incoming.clone(), questions: vec![crate::tools::question::Item { question: "Hangisi?".into(), header: None, options: vec![crate::tools::question::Choice { label: "A".into(), description: None, preview: None }, crate::tools::question::Choice { label: "B".into(), description: None, preview: None }], multi_select: false }], created_at: 1, status: "pending" };
        let qid = question.id.clone();
        let waiting = {
            let hub = hub.clone();
            let handle = s.t.handle().clone();
            tokio::spawn(async move { hub.questions().ask(&handle, question, tokio_util::sync::CancellationToken::new()).await })
        };
        until("the question waits", || (!hub.questions().pending().is_empty()).then_some(())).await;
        let listed = call(&client, crate::serve::live::QUESTIONS, json!({}), None).await;
        assert!(listed["questions"].as_array().unwrap().is_empty(), "{listed}");
        let refused = call(&client, crate::serve::live::ANSWER, json!({ "id": qid, "answers": [{ "choices": ["A"] }] }), None).await;
        assert_eq!(refused["error"], "not_found");
        let events = call(&client, crate::serve::live::EVENTS, json!({ "conversation": incoming }), None).await;
        assert!(events["events"].as_array().unwrap().is_empty());
        waiting.abort();
        client.cancel().await.unwrap();
    }

    use crate::tools::hook::{APPROVAL, INFO, JOB_END, JOB_START, META_JOB, TOOL_END, TOOL_START};

    type Sent = (String, Option<Value>);

    #[derive(Clone)]
    struct Universe {
        calls: Arc<Mutex<Vec<(String, Value, Value)>>>,
        answer: Arc<Mutex<Value>>,
        hold: Arc<Mutex<bool>>,
        gate: Arc<tokio::sync::Semaphore>,
        delay: Arc<Mutex<Duration>>,
        protocol: Arc<Mutex<Value>>,
        flaky: Arc<Mutex<usize>>,
        off: tokio_util::sync::CancellationToken,
        start_delay: Arc<Mutex<Duration>>,
        only: Arc<Mutex<Option<Vec<&'static str>>>>,
        sent_meta: Arc<Mutex<Vec<Sent>>>,
        pings: Arc<Mutex<Option<Duration>>>,
        end_delay: Arc<Mutex<Duration>>,
        info_delay: Arc<Mutex<Duration>>,
        gates: Arc<Mutex<std::collections::HashMap<String, Arc<tokio::sync::Semaphore>>>>,
        refuse: Arc<std::sync::atomic::AtomicBool>,
        fail_delay: Arc<Mutex<Duration>>,
        refused: Arc<std::sync::atomic::AtomicUsize>,
        list_delay: Arc<Mutex<Duration>>,
        info_fail: Arc<std::sync::atomic::AtomicUsize>,
        lost_starts: Arc<std::sync::atomic::AtomicUsize>,
        cut_walks: Arc<std::sync::atomic::AtomicUsize>,
    }

    impl Universe {
        fn new() -> Self {
            Self { calls: Arc::default(), answer: Arc::new(Mutex::new(json!({ "decision": "run" }))), hold: Arc::default(), gate: Arc::new(tokio::sync::Semaphore::new(0)), delay: Arc::new(Mutex::new(Duration::ZERO)), protocol: Arc::new(Mutex::new(json!(1))), flaky: Arc::default(), off: tokio_util::sync::CancellationToken::new(), start_delay: Arc::new(Mutex::new(Duration::ZERO)), only: Arc::default(), sent_meta: Arc::default(), pings: Arc::default(), end_delay: Arc::default(), info_delay: Arc::default(), gates: Arc::default(), refuse: Arc::default(), fail_delay: Arc::default(), refused: Arc::default(), list_delay: Arc::default(), info_fail: Arc::default(), lost_starts: Arc::default(), cut_walks: Arc::default() }
        }

        fn reborn(&self) -> Self {
            Self { off: tokio_util::sync::CancellationToken::new(), gate: Arc::new(tokio::sync::Semaphore::new(0)), ..self.clone() }
        }

        fn called(&self, name: &str) -> Vec<Value> {
            self.calls.lock().unwrap().iter().filter(|(n, _, _)| n == name).map(|(_, v, _)| v.clone()).collect()
        }

        fn meta(&self, name: &str) -> Vec<Value> {
            self.calls.lock().unwrap().iter().filter(|(n, _, _)| n == name).map(|(_, _, m)| m.clone()).collect()
        }

        fn hooked(&self) -> usize {
            self.calls.lock().unwrap().iter().filter(|(n, _, _)| n != INFO && n != "walk").count()
        }

        fn fail_once(&self) -> bool {
            let mut left = self.flaky.lock().unwrap();
            let failing = *left > 0;
            *left = left.saturating_sub(1);
            failing
        }

        fn release(&self) {
            *self.hold.lock().unwrap() = false;
            self.gate.add_permits(1000);
        }

        fn gate(&self, title: &str) -> Arc<tokio::sync::Semaphore> {
            Arc::clone(self.gates.lock().unwrap().entry(title.to_string()).or_insert_with(|| Arc::new(tokio::sync::Semaphore::new(0))))
        }

        fn let_run(&self, title: &str) {
            self.gate(title).add_permits(1000);
        }

        fn tool(name: &str) -> rmcp::model::Tool {
            let Value::Object(schema) = json!({ "type": "object", "properties": {} }) else { unreachable!() };
            rmcp::model::Tool::new(name.to_string(), format!("{name} of the universe"), Arc::new(schema))
        }
    }

    impl rmcp::ServerHandler for Universe {
        fn get_info(&self) -> rmcp::model::ServerConfig {
            rmcp::model::ServerConfig::new(rmcp::model::ServerCapabilities::builder().enable_tools().build())
        }

        async fn list_tools(&self, _request: Option<rmcp::model::PaginatedRequestParams>, _context: rmcp::service::RequestContext<rmcp::RoleServer>) -> Result<rmcp::model::ListToolsResult, rmcp::ErrorData> {
            let delay = *self.list_delay.lock().unwrap();
            tokio::time::sleep(delay).await;
            let only = self.only.lock().unwrap().clone();
            let mut tools: Vec<rmcp::model::Tool> = crate::tools::hook::NAMES.iter().filter(|n| only.as_ref().is_none_or(|o| o.contains(n))).map(|n| Self::tool(n)).collect();
            tools.push(Self::tool("walk"));
            Ok(rmcp::model::ListToolsResult::with_all_items(tools))
        }

        async fn call_tool(&self, request: CallToolRequestParams, context: rmcp::service::RequestContext<rmcp::RoleServer>) -> Result<rmcp::model::CallToolResponse, rmcp::ErrorData> {
            let name = request.name.to_string();
            let title = request.arguments.as_ref().and_then(|a| a.get("tool")).and_then(|t| t["input"]["title"].as_str()).map(str::to_string).unwrap_or_default();
            let meta = request.meta.as_ref().and_then(|m| serde_json::to_value(m).ok()).filter(|m| m.get(META_JOB).is_some()).or_else(|| serde_json::to_value(&context.meta).ok()).unwrap_or(Value::Null);
            self.sent_meta.lock().unwrap().push((name.clone(), request.meta.as_ref().and_then(|m| serde_json::to_value(m).ok())));
            self.calls.lock().unwrap().push((name.clone(), Value::Object(request.arguments.unwrap_or_default()), meta));
            let answer = match name.as_str() {
                INFO => {
                    let delay = *self.info_delay.lock().unwrap();
                    tokio::time::sleep(delay).await;
                    if self.info_fail.fetch_update(std::sync::atomic::Ordering::SeqCst, std::sync::atomic::Ordering::SeqCst, |n| n.checked_sub(1)).is_ok() {
                        return Err(rmcp::ErrorData::internal_error("hook_info geçici olarak yanıtlanamadı", None));
                    }
                    json!({ "protocol": self.protocol.lock().unwrap().clone() })
                }
                TOOL_START => {
                    let delay = *self.delay.lock().unwrap();
                    tokio::time::sleep(delay).await;
                    let own = self.gates.lock().unwrap().get(&title).cloned();
                    match own {
                        Some(gate) => {
                            let _ = gate.acquire().await.map(|p| p.forget());
                        }
                        None if *self.hold.lock().unwrap() => {
                            let _ = self.gate.acquire().await.map(|p| p.forget());
                        }
                        None => {}
                    }
                    self.answer.lock().unwrap().clone()
                }

                JOB_START => {
                    let delay = *self.start_delay.lock().unwrap();
                    tokio::time::sleep(delay).await;
                    json!({ "note": "Karakter masaya yürüyor." })
                }
                TOOL_END if self.fail_once() => {
                    let delay = *self.fail_delay.lock().unwrap();
                    tokio::time::sleep(delay).await;
                    return Err(rmcp::ErrorData::internal_error("geçici", None));
                }
                TOOL_END => {
                    let delay = *self.end_delay.lock().unwrap();
                    tokio::time::sleep(delay).await;
                    json!({})
                }
                "walk" => json!("yürüdü"),
                _ => json!({}),
            };
            Ok(rmcp::model::CallToolResult::success(vec![rmcp::model::ContentBlock::text(answer.to_string())]).into())
        }
    }

    async fn serve_universe(universe: &Universe, listener: tokio::net::TcpListener) {
        use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
        use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
        let served = universe.clone();
        let mut config = StreamableHttpServerConfig::default().with_cancellation_token(universe.off.clone());
        if let Some(every) = *universe.pings.lock().unwrap() {
            config = config.with_sse_keep_alive(Some(every));
        }
        let service = StreamableHttpService::new(move || Ok(served.clone()), Arc::new(LocalSessionManager::default()), config);
        let (refuse, refused) = (Arc::clone(&universe.refuse), Arc::clone(&universe.refused));
        let (lost, cut) = (Arc::clone(&universe.lost_starts), Arc::clone(&universe.cut_walks));
        let router = axum::Router::new().route_service("/mcp", service).layer(axum::middleware::from_fn(move |request: axum::extract::Request, next: axum::middleware::Next| {
            let (refuse, refused, lost, cut) = (Arc::clone(&refuse), Arc::clone(&refused), Arc::clone(&lost), Arc::clone(&cut));
            async move {
                use std::sync::atomic::Ordering::SeqCst;
                if refuse.load(SeqCst) && request.method() == axum::http::Method::POST && request.headers().get("mcp-session-id").is_none() {
                    refused.fetch_add(1, SeqCst);
                    return axum::response::IntoResponse::into_response(axum::http::StatusCode::SERVICE_UNAVAILABLE);
                }
                if request.method() != axum::http::Method::POST || (lost.load(SeqCst) == 0 && cut.load(SeqCst) == 0) {
                    return next.run(request).await;
                }
                let (parts, body) = request.into_parts();
                let bytes = axum::body::to_bytes(body, usize::MAX).await.unwrap_or_default();
                let sent: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
                let named = |tool: &str| sent["method"] == "tools/call" && sent["params"]["name"] == tool;
                let take = |left: &std::sync::atomic::AtomicUsize| left.fetch_update(SeqCst, SeqCst, |n| n.checked_sub(1)).is_ok();
                if named(TOOL_START) && take(&lost) {
                    return axum::response::IntoResponse::into_response(axum::http::StatusCode::NOT_FOUND);
                }
                if named("walk") && take(&cut) {
                    return axum::response::IntoResponse::into_response(([(axum::http::header::CONTENT_TYPE, "text/event-stream")], ""));
                }
                next.run(axum::extract::Request::from_parts(parts, axum::body::Body::from(bytes))).await
            }
        }));
        let off = universe.off.clone();
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).with_graceful_shutdown(async move { off.cancelled().await }).await;
        });
    }

    async fn universe_named(t: &TestApp, name: &str) -> (Universe, String, crate::tools::Hub, std::net::SocketAddr) {
        connect_universe(t, name, Universe::new(), true).await
    }

    async fn connect_universe(t: &TestApp, name: &str, universe: Universe, hooked: bool) -> (Universe, String, crate::tools::Hub, std::net::SocketAddr) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        serve_universe(&universe, listener).await;
        crate::tools::remote::crypto();
        let data = t.data();
        let hub = t.state().tools_for(&t.profile).unwrap();
        let input: crate::tools::registry::ServerInput = serde_json::from_value(json!({ "name": name, "transport": { "type": "http", "url": format!("http://{addr}/mcp") } })).unwrap();
        let view = hub.save(&data, &input, 1).unwrap();
        hub.prepare(&data).await;
        until("the universe connects", || hub.catalog(&data).iter().any(|e| e.tool.name.starts_with(&format!("{}__", name.to_lowercase())) && e.tool.name.ends_with("walk")).then_some(())).await;
        if hooked {
            hub.set_hook(&data, &view.id, true).await.unwrap();
        }
        (universe, view.id, hub, addr)
    }

    async fn universe_for(t: &TestApp) -> (Universe, String, crate::tools::Hub) {
        let (universe, id, hub, _) = universe_named(t, "Evren").await;
        (universe, id, hub)
    }

    async fn rebind(addr: std::net::SocketAddr) -> tokio::net::TcpListener {
        let started = std::time::Instant::now();
        loop {
            match tokio::net::TcpListener::bind(addr).await {
                Ok(l) => return l,
                Err(_) if started.elapsed() < Duration::from_secs(20) => tokio::time::sleep(Duration::from_millis(50)).await,
                Err(e) => panic!("the universe comes back on its port: {e}"),
            }
        }
    }

    async fn restart(universe: &Universe, addr: std::net::SocketAddr) -> Universe {
        universe.off.cancel();
        let next = universe.reborn();
        let listener = rebind(addr).await;
        serve_universe(&next, listener).await;
        next
    }

    async fn settled_chat(t: &TestApp, session: &str) {
        until("the conversation's turns are over", || {
            let last = crate::chat::store::messages(&t.data().conn().unwrap(), session).unwrap().into_iter().last();
            (!t.state().chat.is_running(session) && last.is_none_or(|m| m.status != "streaming")).then_some(())
        })
        .await;
    }

    fn system_on(data: &crate::user_data::UserData) {
        crate::tools::registry::set_enabled(data, crate::tools::registry::SYSTEM, true).unwrap();
        let current = crate::tools::computer::load(data).unwrap();
        crate::tools::computer::save(data, &crate::tools::computer::Settings { workspace: crate::chat::chat_dir(data).join("calisma").to_string_lossy().into_owned(), ..current }).unwrap();
    }

    fn tasks(data: &crate::user_data::UserData) -> i64 {
        data.conn().unwrap().query_row("SELECT COUNT(*) FROM agent_tasks", [], |r| r.get(0)).unwrap()
    }

    struct WithData(Arc<crate::user_data::UserData>);

    impl crate::search::photo_mcp::PhotoBackend for WithData {
        fn active_data(&self) -> Option<Arc<crate::user_data::UserData>> {
            Some(Arc::clone(&self.0))
        }
        fn client(&self) -> Option<crate::search::indexer::Client> {
            None
        }
        fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Arc<crate::vision::Embedder>, String>> + Send + '_>> {
            Box::pin(async { Err("no image model in tests".to_string()) })
        }
        fn bridge(&self) -> Option<Arc<crate::search::bridge::Bridge>> {
            None
        }
    }

    fn order(universe: &Universe) -> Vec<(String, Value)> {
        universe.calls.lock().unwrap().iter().map(|(n, v, _)| (n.clone(), v.clone())).collect()
    }

    fn api_engine(data: &crate::user_data::UserData) {
        let mut settings = crate::chat::load_settings(data).unwrap();
        settings.provider = crate::chat::Provider::Api;
        settings.api_model = "test/model".into();
        crate::chat::save_settings(data, settings).unwrap();
    }

    fn model_requests_text(model: &MockModel) -> String {
        model.requests.lock().unwrap().iter().map(|r| r.to_string()).collect::<Vec<_>>().join("\n")
    }

    async fn session_client(url: &str) -> RunningService<RoleClient, ()> {
        crate::tools::remote::crypto();
        let config = rmcp::transport::streamable_http_client::StreamableHttpClientTransportConfig::with_uri(url.to_string());
        let transport = rmcp::transport::StreamableHttpClientTransport::with_client(reqwest13::Client::new(), config);
        ().serve(transport).await.expect("the engine's MCP client connects")
    }

    fn chat_job(session: &str) -> crate::tools::hook::Begin<'_> {
        crate::tools::hook::Begin { scope: crate::tools::running::chat_scope(session), source: "chat", key: None, conversation: Some(session), metadata: None, trigger: None, helper: None, owner: None, run: None }
    }

    fn sleeper(seconds: u64) -> (&'static str, tokio::process::Command) {
        if cfg!(windows) {
            let mut cmd = tokio::process::Command::new("powershell.exe");
            cmd.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "-"]);
            (if seconds > 30 { "Start-Sleep -Seconds 90" } else { "Start-Sleep -Seconds 30" }, cmd)
        } else {
            let mut cmd = tokio::process::Command::new("/bin/bash");
            cmd.args(["--noprofile", "--norc"]);
            (if seconds > 30 { "sleep 90" } else { "sleep 30" }, cmd)
        }
    }

    fn is_event(v: &Value) -> bool {
        let id_ok = v["event_id"].as_str().and_then(|i| uuid::Uuid::parse_str(i).ok()).is_some();
        let at_ok = v["at"].as_str().and_then(|a| chrono::DateTime::parse_from_rfc3339(a).ok()).is_some() && v["at"].as_str().unwrap_or("").contains('.');
        id_ok && at_ok && v["job"]["id"].as_str().and_then(|i| uuid::Uuid::parse_str(i).ok()).is_some()
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn chat_and_helper_jobs_carry_their_source_owner_note_and_job_meta() {
        let t = TestApp::new("surface-hook-owners");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let state = t.state();
        let model = MockModel::start(
            &t.profile,
            vec![
                MockModel::tool("c1", crate::agent::conversation::SENT, json!({})),
                MockModel::text(&["Selam"]),
                MockModel::tool("h1", crate::agent::subagents::RUN, json!({ "tasks": [{ "title": "Deniz", "prompt": "Denize bak" }], "background": false })),
                MockModel::text(&["Rapor: deniz mavi."]),
                MockModel::text(&["Yardımcı bitirdi."]),
            ],
            "Başlık",
        )
        .await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Sohbet", 1).unwrap().id;
        let sent = crate::commands::chat::send_as(t.handle(), &state, Arc::clone(&data), session.clone(), "Merhaba".into(), Vec::new(), None, None).await.unwrap();
        crate::testing::reply_done(&t.app, &session, &sent.assistant.id).await;
        let ended = until("the chat job ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["source"] == "chat")).await;
        let begun = universe.called(JOB_START).into_iter().find(|j| j["job"]["source"] == "chat").unwrap();
        assert!(is_event(&begun) && is_event(&ended), "{begun} {ended}");
        assert_ne!(begun["event_id"], ended["event_id"]);
        assert_eq!((ended["job"]["id"].clone(), ended["status"].as_str(), ended["final_text"].as_str()), (begun["job"]["id"].clone(), Some("done"), Some("Selam")));
        assert_eq!((begun["job"]["owner"]["type"].as_str(), begun["job"]["owner"]["name"].as_str()), (Some("profile"), Some("Elif Aksoy")));
        assert_eq!(begun["job"]["conversation_id"], session.as_str());
        assert!(begun["job"].get("metadata").is_none() && begun["job"].get("trigger").is_none() && begun["job"].get("helper").is_none(), "optional parts only when they apply: {begun}");
        let tool = universe.called(TOOL_START).into_iter().find(|c| c["tool"]["name"] == crate::agent::conversation::SENT).unwrap();
        assert_eq!(tool["job"]["id"], begun["job"]["id"], "a tool carries its job");
        let done = until("the tool ends", || universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == tool["tool"]["call_id"])).await;
        assert_eq!(done["tool"]["status"], "done");
        let asked = model_requests_text(&model);
        assert!(asked.contains("Karakter masaya yürüyor."), "the job's note reaches the agent");

        let sent = crate::commands::chat::send_as(t.handle(), &state, Arc::clone(&data), session.clone(), "Yardımcı başlat".into(), Vec::new(), None, None).await.unwrap();
        crate::testing::reply_done(&t.app, &session, &sent.assistant.id).await;
        let helper = until("the helper's job ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["source"] == "helper")).await;
        let parent = universe.called(JOB_START).into_iter().rfind(|j| j["job"]["source"] == "chat").unwrap();
        assert_eq!(helper["job"]["helper"]["parent_job_id"], parent["job"]["id"], "a helper knows the job that started it");
        assert_eq!((helper["job"]["helper"]["title"].as_str(), helper["job"]["helper"]["index"].as_u64()), (Some("Deniz"), Some(0)));
        assert_eq!((helper["status"].as_str(), helper["final_text"].as_str()), (Some("done"), Some("Rapor: deniz mavi.")), "a helper's final text is its report");
        let helper_asked = model.requests.lock().unwrap().iter().find(|r| r.to_string().contains("Denize bak")).cloned().unwrap();
        assert!(!helper_asked.to_string().contains("Karakter masaya yürüyor."), "helper jobs get no note");

        let turn = state.chat.begin(&session, &t.profile).unwrap();
        let (_, running) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let running_id = universe.called(JOB_START).pop().unwrap()["job"]["id"].clone();
        let walked = hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "evren__walk", json!({})).await;
        assert_ne!(walked.is_error, Some(true));
        assert!(!universe.called(TOOL_START).iter().any(|c| c["tool"]["name"] == "evren__walk"), "the hook server's own tools are not hooked");
        let meta = universe.meta("walk").pop().unwrap();
        assert_eq!((meta[META_JOB]["id"].clone(), meta[META_JOB]["source"].as_str()), (running_id.clone(), Some("chat")), "the _meta names the job that is running right now: {meta}");
        drop(running);
        drop(turn);
        until("the running job ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == running_id)).await;
        let told = universe.hooked();
        hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "evren__walk", json!({})).await;
        hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Geç kalan" })).await;
        assert!(universe.sent_meta.lock().unwrap().last().is_some_and(|(n, m)| n == "walk" && m.is_none()), "with no running job a call carries no _meta at all: {:?}", universe.sent_meta.lock().unwrap().last());
        tokio::time::sleep(Duration::from_millis(400)).await;
        assert_eq!(universe.hooked(), told, "a call with no running job sends no hook events: {:?}", order(&universe));
        let shown = names(&hub.catalog_for(&data, &crate::agent::Caller::Chat(session.clone())).into_iter().map(|e| e.tool).collect::<Vec<_>>());
        assert!(!shown.iter().any(|n| crate::tools::hook::NAMES.iter().any(|h| n.contains(h))), "hook tools are never shown: {shown:?}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn memory_search_and_web_search_send_the_same_events() {
        let t = TestApp::new("surface-hook-search");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        crate::tools::registry::set_enabled(&data, crate::tools::registry::WEB, true).unwrap();
        let engine = t.root().join("motor");
        let env = engine.join("mcp-env");
        if cfg!(windows) {
            std::fs::create_dir_all(env.join("Lib").join("site-packages").join("ddgs")).unwrap();
            std::fs::create_dir_all(env.join("Scripts")).unwrap();
            let system = std::env::var_os("SystemRoot").map(std::path::PathBuf::from).unwrap_or_else(|| "C:\\Windows".into());
            std::fs::copy(system.join("System32").join("where.exe"), env.join("Scripts").join("python.exe")).unwrap();
        } else {
            std::fs::create_dir_all(env.join("lib").join("python3").join("site-packages").join("ddgs")).unwrap();
            std::fs::create_dir_all(env.join("bin")).unwrap();
            let fake = env.join("bin").join("python");
            std::fs::write(&fake, "#!/bin/sh\ncat >/dev/null\necho '{\"results\": []}'\n").unwrap();
            #[cfg(unix)]
            std::fs::set_permissions(&fake, <std::fs::Permissions as std::os::unix::fs::PermissionsExt>::from_mode(0o755)).unwrap();
        }
        hub.attach_test_web(engine);
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Ara", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, _job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let photos = crate::search::photo_mcp::PhotoTools::new(Arc::new(WithData(Arc::clone(&data)))).with_caller(crate::agent::Caller::Chat(session.clone()));
        let _ = tokio::time::timeout(Duration::from_secs(3), photos.invoke("SearchIndexTool", json!({ "query": "deniz" }))).await;
        let _ = tokio::time::timeout(Duration::from_secs(3), hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "web_search", json!({ "query": "deniz" }))).await;
        for name in ["SearchIndexTool", "web_search"] {
            tokio::time::sleep(Duration::from_millis(300)).await;
            let start = universe.called(TOOL_START).into_iter().find(|c| c["tool"]["name"] == name).unwrap_or_else(|| panic!("{name} is hooked: {:?}", order(&universe).iter().map(|(n, v)| format!("{n} {}", v["tool"]["name"])).collect::<Vec<_>>()));
            let end = until("and told when done", || universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == start["tool"]["call_id"])).await;
            assert!(is_event(&start) && is_event(&end) && start["tool"]["input"]["query"] == "deniz", "{start}");
            assert!(["done", "error", "cancelled"].contains(&end["tool"]["status"].as_str().unwrap()) && end["tool"]["result"].is_string(), "{end}");
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn nothing_runs_before_run_a_deny_never_runs_and_the_agent_reads_the_reason() {
        let t = TestApp::new("surface-hook-hold");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Bekle", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, _job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let chat = crate::agent::Caller::Chat(session.clone());
        let create = |title: &'static str| {
            let (hub, data, chat) = (hub.clone(), Arc::clone(&data), chat.clone());
            tokio::spawn(async move { hub.call(&data, &chat, "task_create", json!({ "title": title })).await })
        };
        *universe.hold.lock().unwrap() = true;
        let held = create("Bekleyen");
        until("the hold starts", || universe.called(TOOL_START).first().cloned()).await;
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(tasks(&data), 0, "a held tool never runs before the answer");
        assert!(crate::tools::approval::is_busy(&session), "the hold counts as busy, so no engine idle limit cuts it");
        universe.release();
        assert_ne!(held.await.unwrap().is_error, Some(true));
        assert_eq!(tasks(&data), 1);

        *universe.answer.lock().unwrap() = json!({ "decision": "deny", "reason": "Karakter uyuyor." });
        let denied = create("Reddedilen").await.unwrap();
        assert_eq!(denied.is_error, Some(true));
        assert_eq!(denied.content[0].as_text().map(|t| t.text.as_str()), Some("Karakter uyuyor."), "the agent gets the reason as the error");
        assert_eq!(tasks(&data), 1, "a denied tool never runs");
        let asked = universe.called(TOOL_START).pop().unwrap();
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert!(!universe.called(TOOL_END).iter().any(|e| e["tool"]["call_id"] == asked["tool"]["call_id"]), "a denied tool gets no tool_end");
        *universe.answer.lock().unwrap() = json!({ "decision": "refuse", "reason": "eski sözcük" });
        assert_ne!(create("Eski kelime").await.unwrap().is_error, Some(true), "only the contract's words decide");
        assert_eq!(tasks(&data), 2);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn an_eleven_minute_hold_runs_through_the_real_api_turn_loop_over_http() {
        let s = Served::new("surface-hook-long").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        api_engine(&data);
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("u1", "task_create", json!({ "title": "Uzun iş" })), MockModel::text(&["Bekledim, ", "bitti."])], "Başlık").await;
        *universe.delay.lock().unwrap() = Duration::from_secs(11 * 60);
        let asked = {
            let (http, base, secret) = (s.http.clone(), s.base.clone(), s.secret.clone());
            tokio::spawn(async move {
                let response = http.post(format!("{base}/v1/chat/completions")).bearer_auth(&secret).json(&json!({ "model": "blackshard", "messages": [{ "role": "user", "content": "Uzun iş" }] })).send().await.unwrap();
                (response.status().as_u16(), response.json::<Value>().await.unwrap_or(Value::Null))
            })
        };
        until("the hold starts", || universe.called(TOOL_START).first().cloned()).await;
        assert_eq!(tasks(&data), 0, "nothing runs during the hold");
        tokio::time::pause();
        let started = tokio::time::Instant::now();
        tokio::time::advance(Duration::from_secs(11 * 60)).await;
        tokio::time::resume();
        let (status, body) = tokio::time::timeout(Duration::from_secs(30), asked).await.expect("the request answers once the hold ends").unwrap();
        assert_eq!(status, 200, "{body}");
        assert_eq!(body["choices"][0]["message"]["content"], "Bekledim, bitti.", "the answer comes after the hold, not an idle or timeout error: {body}");
        assert!(started.elapsed() >= Duration::from_secs(11 * 60), "the request lived through the whole hold: {:?}", started.elapsed());
        assert_eq!(tasks(&data), 1, "the held tool ran once the universe answered");
        let start = universe.called(TOOL_START).pop().unwrap();
        assert_eq!(start["job"]["source"], "api");
        let end = until("the tool end arrives", || universe.called(TOOL_END).into_iter().find(|e| e["tool"]["call_id"] == start["tool"]["call_id"])).await;
        assert_eq!(end["tool"]["status"], "done");
        drop(data);
        s.t.close().await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn stopping_during_the_hold_or_the_run_ends_the_tool_as_cancelled_and_the_job_as_stopped() {
        let t = TestApp::new("surface-hook-stop");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        system_on(&data);
        let state = t.state();
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Durdur", 1).unwrap().id;
        let dir = crate::testing::TempDir::new("surface-hook-stop-logs");
        let (script, command) = sleeper(30);
        let sleeping = hub.jobs().start(Some(t.handle()), &t.profile, &session, script, command, dir.to_path_buf(), dir.join("logs"), None).unwrap();
        let _model = MockModel::start(&t.profile, vec![MockModel::tool("s1", crate::agent::conversation::SENT, json!({})), MockModel::tool("s2", crate::tools::computer::jobs::OUTPUT, json!({ "job_id": sleeping.id, "wait": 60 }))], "Başlık").await;
        *universe.hold.lock().unwrap() = true;
        let sent = crate::commands::chat::send_as(t.handle(), &state, Arc::clone(&data), session.clone(), "Başla".into(), Vec::new(), None, None).await.unwrap();
        let held = until("the hold starts", || universe.called(TOOL_START).first().cloned()).await;
        state.chat.stop(&session);
        assert_eq!(crate::testing::reply_done(&t.app, &session, &sent.assistant.id).await.status, "stopped");
        let end = until("the held tool is told it ended", || universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == held["tool"]["call_id"])).await;
        assert_eq!(end["tool"]["status"], "cancelled");
        until("the job is stopped", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == held["job"]["id"] && j["status"] == "stopped")).await;
        universe.release();

        let sent = crate::commands::chat::send_as(t.handle(), &state, Arc::clone(&data), session.clone(), "Bekle".into(), Vec::new(), None, None).await.unwrap();
        let running = until("the long tool starts", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["name"] == crate::tools::computer::jobs::OUTPUT)).await;
        tokio::time::sleep(Duration::from_millis(400)).await;
        state.chat.stop(&session);
        crate::testing::reply_done(&t.app, &session, &sent.assistant.id).await;
        let end = until("the running tool is told it ended", || universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == running["tool"]["call_id"])).await;
        assert_eq!(end["tool"]["status"], "cancelled");
        until("and its job is stopped", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == running["job"]["id"] && j["status"] == "stopped")).await;
        let told = order(&universe);
        let tool_at = told.iter().position(|(n, v)| n == TOOL_END && v["tool"]["call_id"] == running["tool"]["call_id"]).unwrap();
        let job_at = told.iter().position(|(n, v)| n == JOB_END && v["job"]["id"] == running["job"]["id"]).unwrap();
        assert!(tool_at < job_at, "tool_end comes before job_end");
        hub.jobs().close_all();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_server_shut_during_a_hold_lets_the_tool_run_within_a_second_and_hooks_resume_after_it_restarts() {
        let t = TestApp::new("surface-hook-restart");
        let data = t.data();
        let (universe, _, hub, addr) = universe_named(&t, "Evren").await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Yeniden", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let job_id = universe.called(JOB_START).pop().unwrap()["job"]["id"].clone();
        let chat = crate::agent::Caller::Chat(session.clone());
        *universe.hold.lock().unwrap() = true;
        let held = {
            let (hub, data, chat) = (hub.clone(), Arc::clone(&data), chat.clone());
            tokio::spawn(async move { hub.call(&data, &chat, "task_create", json!({ "title": "Kopan" })).await })
        };
        until("the hold starts", || universe.called(TOOL_START).first().cloned()).await;
        let shut = std::time::Instant::now();
        let back = restart(&universe, addr).await;
        let ran = tokio::time::timeout(Duration::from_secs(5), held).await.expect("a vanished server lets the tool run").unwrap();
        assert!(shut.elapsed() < Duration::from_secs(1), "the tool ran within a second: {:?}", shut.elapsed());
        assert_ne!(ran.is_error, Some(true), "{ran:?}");
        assert_eq!(tasks(&data), 1);
        *back.hold.lock().unwrap() = false;
        let before = back.called(TOOL_START).len();
        let mut hooked_again = false;
        for n in 0..40 {
            hub.call(&data, &chat, "task_create", json!({ "title": format!("Sonra {n}") })).await;
            if back.called(TOOL_START).len() > before {
                hooked_again = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        let views: Vec<String> = hub.views(&data).unwrap().into_iter().filter(|v| !v.builtin).map(|v| format!("{:?} {:?} {:?}", v.state, v.error, v.hook_issue)).collect();
        assert!(hooked_again, "after the restart the job's following tools are hooked again: {views:?} {:?}", order(&back).iter().map(|(n, _)| n.clone()).collect::<Vec<_>>());
        assert_eq!(back.called(TOOL_START).last().unwrap()["job"]["id"], job_id, "they still belong to the running job");
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn collective_conversations_send_nothing_and_mcp_clients_send_nothing() {
        let s = Served::new("surface-hook-quiet").await;
        let data = s.t.data();
        let (universe, _, hub) = universe_for(&s.t).await;
        let incoming = {
            let conn = data.conn().unwrap();
            let incoming = crate::chat::store::create_session(&conn, "Gelen", 1).unwrap().id;
            crate::collective::threads::add_thread(&conn, &crate::collective::threads::Thread { direction: "in".into(), peer: "p".repeat(32), conversation: "c".repeat(32), kind: "in".into(), session_id: incoming.clone(), specters: vec!["legacy".into()], created_at: 1 }).unwrap();
            incoming
        };
        let outgoing = {
            let conn = data.conn().unwrap();
            let out = crate::chat::store::create_session(&conn, "Giden", 1).unwrap().id;
            crate::collective::threads::add_thread(&conn, &crate::collective::threads::Thread { direction: "out".into(), peer: "q".repeat(32), conversation: "d".repeat(32), kind: "h2a".into(), session_id: out.clone(), specters: vec![], created_at: 1 }).unwrap();
            out
        };
        let before = universe.hooked();
        for session in [&incoming, &outgoing] {
            let (note, job) = crate::tools::hook::begin(&data, chat_job(session)).await;
            assert!(note.is_none() && job.is_none());
            hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Collective işi" })).await;
            let asked = {
                let (hub, handle, session) = (hub.clone(), s.t.handle().clone(), session.clone());
                tokio::spawn(async move { hub.approvals().ask(Some(&handle), crate::tools::approval::Asking { session: &session, scope: crate::tools::approval::Scope::Shell, tool: "shell_run", detail: "ls", cwd: None, agent: None, suggestion: None, remote: false, job: None }, None).await })
            };
            until("the approval waits", || (!hub.approvals().pending().is_empty()).then_some(())).await;
            let id = hub.approvals().pending()[0].id.clone();
            hub.approvals().decide(&id, crate::tools::approval::Choice::Deny);
            asked.await.unwrap();
        }
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        call(&client, "task_create", json!({ "title": "MCP işi" }), None).await;
        call(&client, crate::agent::conversation::SENT, json!({}), None).await;
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(universe.hooked(), before, "zero events: {:?}", order(&universe));
        assert!(tasks(&data) >= 3, "the tools still ran");
        client.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn two_requests_of_one_key_at_once_never_mix_their_jobs() {
        let s = Served::new("surface-hook-two").await;
        let data = s.t.data();
        let (universe, _, hub) = universe_for(&s.t).await;
        api_engine(&data);
        system_on(&data);
        let outside = |n: &str| s.t.root().join("disari").join(n).to_string_lossy().into_owned();
        let create = |n: &str| MockModel::tool(&format!("f-{n}"), crate::tools::computer::files::CREATE, json!({ "path": outside(n), "file_text": "x" }));
        let helper = || MockModel::tool("r", crate::agent::subagents::RUN, json!({ "tasks": [{ "title": "Yardım", "prompt": "Yardım et" }], "background": false }));
        let _model = MockModel::start(&s.profile(), vec![create("a.txt"), create("b.txt"), helper(), MockModel::text(&["Rapor"]), MockModel::text(&["Bitti"]), helper(), MockModel::text(&["Rapor"]), MockModel::text(&["Bitti"])], "Başlık").await;
        let ask = |n: i64| {
            let (http, base, secret) = (s.http.clone(), s.base.clone(), s.secret.clone());
            tokio::spawn(async move { http.post(format!("{base}/v1/chat/completions")).bearer_auth(&secret).json(&json!({ "model": "blackshard", "metadata": { "r": n }, "messages": [{ "role": "user", "content": "Yaz" }] })).send().await.unwrap().status() })
        };
        let (first, second) = (ask(1), ask(2));
        until("both wait for the person", || (hub.approvals().pending().len() == 2).then_some(())).await;
        until("both approvals are told", || (universe.called(APPROVAL).len() >= 2).then_some(())).await;
        let pending = hub.approvals().pending();
        let told: std::collections::HashSet<String> = universe.called(APPROVAL).iter().filter(|a| a["state"] == "waiting").filter_map(|a| a["approval"]["id"].as_str().map(str::to_string)).collect();
        assert_eq!(told, pending.iter().map(|p| p.id.clone()).collect::<std::collections::HashSet<_>>(), "a waiting approval names its own id so the app that started the work can answer it");
        assert!(universe.called(APPROVAL).iter().all(|a| a["approval"]["scope"] == "write"), "and says what kind of permission it asks for");
        hub.approvals().decide(&pending[0].id, crate::tools::approval::Choice::Once);
        until("the first one finishes its helper", || (universe.called(JOB_END).iter().filter(|j| j["job"]["source"] == "api").count() == 1).then_some(())).await;
        let (status, refused) = s.post(&format!("/v1/approvals/{}/decide", pending[1].id), json!({ "choice": "sometimes" })).await;
        assert_eq!(status, 400, "{refused}");
        assert!(refused.contains("invalid_choice"), "{refused}");
        let (status, decided) = s.post(&format!("/v1/approvals/{}/decide", pending[1].id), json!({ "choice": "once" })).await;
        assert_eq!(status, 200, "the key that owns the work passes the person's answer on: {decided}");
        assert_eq!(serde_json::from_str::<Value>(&decided).unwrap()["decided"], true, "{decided}");
        let (status, gone) = s.post(&format!("/v1/approvals/{}/decide", pending[1].id), json!({ "choice": "once" })).await;
        assert_eq!(status, 404, "an answered approval is gone");
        assert!(gone.contains("approval_gone"), "{gone}");
        assert_eq!(first.await.unwrap(), 200);
        assert_eq!(second.await.unwrap(), 200);
        until("both jobs end", || (universe.called(JOB_END).iter().filter(|j| j["job"]["source"] == "api").count() == 2).then_some(())).await;
        let jobs: std::collections::HashMap<String, i64> = universe.called(JOB_START).into_iter().filter(|j| j["job"]["source"] == "api").map(|j| (j["job"]["id"].as_str().unwrap().to_string(), j["job"]["metadata"]["r"].as_i64().unwrap())).collect();
        assert_eq!(jobs.len(), 2, "two jobs, two ids");
        assert_eq!(universe.called(JOB_START).iter().filter(|j| j["job"]["source"] == "api").map(|j| j["job"]["conversation_id"].clone()).collect::<std::collections::HashSet<_>>().len(), 1, "both share the key's work chat");
        let starts = universe.called(TOOL_START);
        for start in starts.iter().filter(|c| c["job"]["source"] == "api") {
            let r = jobs[start["job"]["id"].as_str().unwrap()];
            assert_eq!(start["job"]["metadata"]["r"], r, "a tool carries its own request's job: {start}");
        }
        for approval in universe.called(APPROVAL) {
            let call = starts.iter().find(|c| c["tool"]["call_id"] == approval["tool"]["call_id"]).expect("the approval names its call");
            assert_eq!(approval["job"]["id"], call["job"]["id"], "an approval carries the job of the tool that asked");
        }
        let helpers: Vec<Value> = universe.called(JOB_START).into_iter().filter(|j| j["job"]["source"] == "helper").collect();
        assert_eq!(helpers.len(), 2);
        let parents: std::collections::HashSet<String> = helpers.iter().map(|h| h["job"]["helper"]["parent_job_id"].as_str().unwrap().to_string()).collect();
        assert_eq!(parents, jobs.keys().cloned().collect::<std::collections::HashSet<String>>(), "each helper names the request that started it");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn messaging_a_finished_helper_starts_a_new_job_for_the_same_run() {
        let t = TestApp::new("surface-hook-resume");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let _model = MockModel::start(&t.profile, vec![MockModel::text(&["İlk rapor"]), MockModel::text(&["Haber geldi."]), MockModel::text(&["İkinci rapor"]), MockModel::text(&["Yine geldi."])], "Başlık").await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Yardım", 1).unwrap().id;
        let chat = crate::agent::Caller::Chat(session.clone());
        let started = hub.call(&data, &chat, crate::agent::subagents::RUN, json!({ "tasks": [{ "title": "Deniz", "prompt": "Denize bak" }], "background": true })).await;
        let run_id = serde_json::from_str::<Value>(&started.content[0].as_text().unwrap().text).unwrap()["run_id"].as_str().unwrap().to_string();
        let first = until("the helper's first job ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["source"] == "helper")).await;
        tokio::time::sleep(Duration::from_millis(1500)).await;
        until("the parent's turn is over", || (!t.state().chat.is_running(&session)).then_some(())).await;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, sender) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let sender_id = universe.called(JOB_START).into_iter().rfind(|j| j["job"]["source"] == "chat").unwrap()["job"]["id"].clone();
        let told = hub.call(&data, &chat, crate::agent::subagents::MESSAGE, json!({ "run_id": run_id, "index": 0, "message": "Bir daha bak" })).await;
        assert_ne!(told.is_error, Some(true), "{told:?}");
        let second = until("the resumed helper's job ends", || universe.called(JOB_END).into_iter().filter(|j| j["job"]["source"] == "helper").nth(1)).await;
        assert_eq!(first["job"]["source"], "helper");
        let begun = universe.called(JOB_START).into_iter().filter(|j| j["job"]["source"] == "helper").nth(1).unwrap();
        assert_ne!(second["job"]["id"], first["job"]["id"], "a new job");
        assert_eq!(begun["job"]["id"], second["job"]["id"]);
        assert_eq!((second["job"]["helper"]["run_id"].as_str(), second["job"]["helper"]["index"].as_u64()), (Some(run_id.as_str()), Some(0)), "the same run and index");
        assert_eq!(second["job"]["helper"]["parent_job_id"], sender_id, "its parent is the job that sent the message");
        assert!(second["final_text"].as_str().is_some_and(|t| !t.is_empty()), "{second}");
        drop(sender);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn every_permitted_server_is_asked_one_deny_blocks_and_nobody_gets_a_tool_end() {
        let t = TestApp::new("surface-hook-many");
        let data = t.data();
        let (one, _, hub, _) = universe_named(&t, "Evren").await;
        let (two, _, _, _) = universe_named(&t, "Dunya").await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Çok", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        assert!(!one.called(JOB_START).is_empty() && !two.called(JOB_START).is_empty(), "both are told the job started");
        *one.hold.lock().unwrap() = true;
        let chat = crate::agent::Caller::Chat(session.clone());
        let both = {
            let (hub, data, chat) = (hub.clone(), Arc::clone(&data), chat.clone());
            tokio::spawn(async move { hub.call(&data, &chat, "task_create", json!({ "title": "İkisi" })).await })
        };
        until("both are asked at once", || (!one.called(TOOL_START).is_empty() && !two.called(TOOL_START).is_empty()).then_some(())).await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(tasks(&data), 0, "the tool waits for every server");
        one.release();
        assert_ne!(both.await.unwrap().is_error, Some(true));
        until("both are told it ended", || (!one.called(TOOL_END).is_empty() && !two.called(TOOL_END).is_empty()).then_some(())).await;
        *two.answer.lock().unwrap() = json!({ "decision": "deny", "reason": "Dünya hayır diyor." });
        let denied = hub.call(&data, &chat, "task_create", json!({ "title": "Reddedilen" })).await;
        assert_eq!(denied.content[0].as_text().map(|t| t.text.as_str()), Some("Dünya hayır diyor."));
        assert_eq!(tasks(&data), 1, "one deny blocks the tool");
        let call = two.called(TOOL_START).pop().unwrap()["tool"]["call_id"].clone();
        drop(job);
        until("both hear the job end", || (!one.called(JOB_END).is_empty() && !two.called(JOB_END).is_empty()).then_some(())).await;
        for server in [&one, &two] {
            assert!(!server.called(TOOL_END).iter().any(|e| e["tool"]["call_id"] == call), "no server gets a tool_end for a denied call");
            let told = order(server);
            let tool_at = told.iter().rposition(|(n, _)| n == TOOL_END).unwrap();
            let job_at = told.iter().position(|(n, _)| n == JOB_END).unwrap();
            assert!(tool_at < job_at, "each server's queue keeps the job's order");
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_failed_delivery_is_retried_with_the_same_event_id_and_keeps_its_order() {
        let t = TestApp::new("surface-hook-retry");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Tekrar", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        *universe.flaky.lock().unwrap() = 1;
        hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Bir" })).await;
        job.unwrap().finish("son", crate::chat::engine::End::Completed, None).await;
        until("the job end arrives", || universe.called(JOB_END).first().cloned()).await;
        let ends = universe.called(TOOL_END);
        assert_eq!(ends.len(), 2, "the failed tool_end was sent again");
        assert_eq!(ends[0]["event_id"], ends[1]["event_id"], "a retry keeps its event_id");
        let told = order(&universe);
        assert!(told.iter().rposition(|(n, _)| n == TOOL_END).unwrap() < told.iter().position(|(n, _)| n == JOB_END).unwrap(), "the retried event stays before the job end");
        let ids: Vec<Value> = told.iter().filter(|(n, _)| n != INFO && n != "walk").map(|(_, v)| v["event_id"].clone()).collect();
        let unique: std::collections::HashSet<String> = ids.iter().map(|v| v.to_string()).collect();
        assert_eq!(unique.len(), ids.len() - 1, "only the retry repeats an event_id");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_stream_client_that_leaves_during_a_long_tool_stops_its_job_within_a_second() {
        let s = Served::new("surface-hook-leave").await;
        let data = s.t.data();
        let (universe, _, hub) = universe_for(&s.t).await;
        api_engine(&data);
        system_on(&data);
        let key = s.key_id();
        let work = crate::serve::store::work_session(&data.conn().unwrap(), &key, None, 1).unwrap();
        let dir = crate::testing::TempDir::new("surface-hook-leave-logs");
        let (script, command) = sleeper(90);
        let sleeping = hub.jobs().start(Some(s.t.handle()), &s.profile(), &work, script, command, dir.to_path_buf(), dir.join("logs"), None).unwrap();
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("l1", crate::tools::computer::jobs::OUTPUT, json!({ "job_id": sleeping.id, "wait": 60 }))], "Başlık").await;
        let response = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "stream": true, "messages": [{ "role": "user", "content": "Uzun iş" }] })).send().await.unwrap();
        let started = until("the long tool runs", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["name"] == crate::tools::computer::jobs::OUTPUT)).await;
        tokio::time::sleep(Duration::from_millis(500)).await;
        let left = std::time::Instant::now();
        drop(response);
        let ended = until("leaving stops the job", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == started["job"]["id"])).await;
        assert!(left.elapsed() < Duration::from_secs(1), "stopped within a second: {:?}", left.elapsed());
        assert_eq!(ended["status"], "stopped");
        let tool = universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == started["tool"]["call_id"]).expect("the tool is told before the job");
        assert_eq!(tool["tool"]["status"], "cancelled");
        hub.jobs().close_all();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_long_hold_on_the_stream_api_keeps_the_connection_alive() {
        let s = Served::new("surface-hook-alive").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        api_engine(&data);
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("k1", crate::agent::conversation::SENT, json!({})), MockModel::text(&["Bekledim"])], "Başlık").await;
        *universe.delay.lock().unwrap() = Duration::from_secs(crate::rules::LOCAL.serve_keep_alive_seconds as u64 + 2);
        let body = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "stream": true, "messages": [{ "role": "user", "content": "Bekle" }] })).send().await.unwrap().text().await.unwrap();
        let alive = body.find("keep-alive").expect("keep-alive lines while the hook holds");
        assert!(alive < body.find("Bekledim").unwrap(), "{body}");
    }
    #[tokio::test(flavor = "multi_thread")]
    async fn a_stream_that_waits_for_a_busy_api_slot_answers_at_once_keeps_alive_and_finishes_when_the_slot_frees() {
        let t = TestApp::new("surface-queued-stream");
        let slots = crate::serve::slots::Slots::new(1);
        let (base, secret) = crate::serve::serve_for_test_with(t.handle().clone(), &t.data(), Arc::clone(&slots)).await;
        let s = Served { t, base, secret, http: reqwest::Client::new() };
        api_engine(&s.t.data());
        let _model = MockModel::start(&s.profile(), vec![MockModel::text(&["Sıram geldi"])], "Başlık").await;
        let taken = crate::serve::slots::Lease::take(&slots, "baska").await.unwrap();
        let asked = std::time::Instant::now();
        let mut response = tokio::time::timeout(
            Duration::from_secs(5),
            s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "stream": true, "messages": [{ "role": "user", "content": "Sıram ne zaman?" }] })).send(),
        )
        .await
        .expect("a stream that waits for a slot answers with its headers at once, so a client's open deadline never cuts it")
        .unwrap();
        assert_eq!(response.status(), 200);
        assert!(asked.elapsed() < Duration::from_secs(5), "{:?}", asked.elapsed());
        let every = Duration::from_secs(crate::rules::LOCAL.serve_keep_alive_seconds as u64);
        let (waited, ended) = sse_lines(&mut response, "keep-alive", every + Duration::from_secs(5)).await;
        assert!(waited.contains("keep-alive") && !ended, "keep-alives flow while every slot is busy, so a client's idle deadline never cuts it: {waited}");
        assert!(!waited.contains("Sıram geldi"), "the turn has not started while the slot is taken: {waited}");
        drop(taken);
        let (rest, ended) = sse_lines(&mut response, "[DONE]", Duration::from_secs(30)).await;
        assert!(rest.contains("Sıram geldi") && rest.contains("[DONE]"), "once the slot frees the queued turn runs and finishes: {rest} {ended}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn closing_the_profile_during_a_held_tool_tells_the_universe_before_its_connection_drops() {
        let t = TestApp::new("surface-hook-drain");
        let data = t.data();
        let (universe, id, hub) = universe_for(&t).await;
        let state = t.state();
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Kapanış", 1).unwrap().id;
        let turn = state.chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let job = job.expect("the chat job is hooked");
        *universe.hold.lock().unwrap() = true;
        let held = {
            let (hub, data, session) = (hub.clone(), Arc::clone(&data), session.clone());
            tokio::spawn(async move { hub.call(&data, &crate::agent::Caller::Chat(session), "task_create", json!({ "title": "Yarım" })).await })
        };
        let asked = until("the hold starts", || universe.called(TOOL_START).first().cloned()).await;
        let connection = Arc::downgrade(&hub.remote_for_test(&id).expect("the universe is connected"));
        state.lock_profile().unwrap();
        let ended = tokio::time::timeout(Duration::from_secs(30), held).await.expect("closing the profile ends the held tool").unwrap();
        assert_eq!(ended.is_error, Some(true), "{ended:?}");
        until("the connection drops after the drain", || connection.upgrade().is_none().then_some(())).await;
        let told = order(&universe);
        let tool = told.iter().position(|(n, v)| n == TOOL_END && v["tool"]["call_id"] == asked["tool"]["call_id"] && v["tool"]["status"] == "cancelled");
        let finished = told.iter().position(|(n, v)| n == JOB_END && v["job"]["id"] == asked["job"]["id"] && v["status"] == "stopped");
        assert!(tool.is_some() && finished.is_some() && tool < finished, "the universe heard the tool and then the job end before the connection went: {told:?}");
        drop(job);
        drop(turn);
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(universe.called(JOB_END).len(), 1, "a drained job is never told twice");
        universe.release();
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(tasks(&data), 0, "the stopped tool never ran");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_engine_tool_still_running_when_its_job_ends_is_finished_first() {
        let t = TestApp::new("surface-hook-order");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let state = t.state();
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Sıra", 1).unwrap().id;
        let url = hub.endpoint(&data, &session).await.unwrap().expect("the engine gets a tools address");
        let engine = session_client(&url).await;
        let turn = state.chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        *universe.hold.lock().unwrap() = true;
        let call = {
            let peer = engine.peer().clone();
            tokio::spawn(async move { peer.call_tool(CallToolRequestParams::new("task_create").with_arguments(json!({ "title": "Motor" }).as_object().unwrap().clone())).await })
        };
        let asked = until("the engine's tool waits", || universe.called(TOOL_START).first().cloned()).await;
        drop(turn);
        job.unwrap().finish("bitti", crate::chat::engine::End::Completed, None).await;
        until("the job end arrives", || universe.called(JOB_END).first().cloned()).await;
        let told = order(&universe);
        let tool = told.iter().position(|(n, v)| n == TOOL_END && v["tool"]["call_id"] == asked["tool"]["call_id"]);
        let finished = told.iter().position(|(n, _)| n == JOB_END);
        assert!(tool.is_some() && tool < finished, "tool finished comes before job finished: {told:?}");
        assert_eq!(told[tool.unwrap()].1["tool"]["status"], "cancelled");
        let answered = tokio::time::timeout(Duration::from_secs(10), call).await.expect("the server task sees the job end").unwrap().unwrap();
        assert_eq!(answered.is_error, Some(true), "{answered:?}");
        universe.release();
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(tasks(&data), 0, "the server task stopped with its job and the tool never ran");

        let turn = state.chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let running = Arc::new(tokio::sync::Notify::new());
        let slow = {
            let (hub, data, session, running) = (hub.clone(), Arc::clone(&data), session.clone(), Arc::clone(&running));
            tokio::spawn(async move {
                crate::tools::hook::around(&hub, None::<&tauri::AppHandle<tauri::test::MockRuntime>>, &data, &crate::agent::Caller::Chat(session), "task_create", &json!({}), &crate::tools::hook::Hooks::load(&data), async move {
                    running.notify_one();
                    tokio::time::sleep(crate::tools::hook::settle_time() * 2).await;
                    rmcp::model::CallToolResult::success(vec![rmcp::model::ContentBlock::text("geç")])
                })
                .await
            })
        };
        tokio::time::timeout(Duration::from_secs(30), running.notified()).await.expect("the slow tool was let run and is running");
        let second = until("the slow tool's start was asked", || universe.called(TOOL_START).get(1).cloned()).await;
        let started = std::time::Instant::now();
        drop(turn);
        job.unwrap().finish("", crate::chat::engine::End::Completed, None).await;
        assert!(started.elapsed() >= crate::tools::hook::settle_time(), "the job end waits for the tool up to the rule's limit");
        until("the second job end arrives", || (universe.called(JOB_END).len() == 2).then_some(())).await;
        let told = order(&universe);
        let tool = told.iter().position(|(n, v)| n == TOOL_END && v["tool"]["call_id"] == second["tool"]["call_id"]);
        let finished = told.iter().rposition(|(n, _)| n == JOB_END);
        assert!(tool.is_some() && tool < finished && told[tool.unwrap()].1["tool"]["status"] == "cancelled", "a tool still running is finished as stopped before its job: {told:?}");
        assert_ne!(slow.await.unwrap().is_error, Some(true));
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(universe.called(TOOL_END).iter().filter(|c| c["tool"]["call_id"] == second["tool"]["call_id"]).count(), 1, "the late real end is never sent after the job end");
        engine.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn helpers_and_wakeups_wait_on_their_own_run_not_the_persons_turn() {
        let t = TestApp::new("surface-run-tokens");
        let data = t.data();
        system_on(&data);
        let outside = |name: &str| t.root().join("disari").join(name).to_string_lossy().into_owned();
        let _model = MockModel::start(
            &t.profile,
            vec![MockModel::tool("f1", crate::tools::computer::files::CREATE, json!({ "path": outside("yardimci.txt"), "file_text": "x" })), MockModel::text(&["Yardımcı durdu."]), MockModel::tool("f2", crate::tools::computer::files::CREATE, json!({ "path": outside("uyanis.txt"), "file_text": "y" })), MockModel::text(&[])],
            "Başlık",
        )
        .await;
        let state = t.state();
        let hub = state.tools_for(&t.profile).unwrap();
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Yardım", 1).unwrap().id;
        let started = hub.call(&data, &crate::agent::Caller::Chat(session.clone()), crate::agent::subagents::RUN, json!({ "tasks": [{ "title": "Dosya", "prompt": "Dosyayı yaz" }], "background": true })).await;
        let run_id = serde_json::from_str::<Value>(&started.content[0].as_text().unwrap().text).unwrap()["run_id"].as_str().unwrap().to_string();
        let asked = until("the helper asks", || hub.approvals().pending().into_iter().find(|r| r.session_id == session)).await;
        assert!(asked.agent.is_some(), "the approval is the helper's");
        let person = state.chat.begin(&session, &t.profile).unwrap();
        state.chat.stop(&session);
        tokio::time::sleep(Duration::from_millis(400)).await;
        assert_eq!(hub.approvals().pending().len(), 1, "stopping the person's turn leaves the helper's approval waiting");
        drop(person);
        crate::agent::subagents::stop(&run_id, None);
        until("stopping the helper ends its wait", || hub.approvals().pending().is_empty().then_some(())).await;
        until("the parent hears the stopped helper", || crate::chat::store::messages(&data.conn().unwrap(), &session).unwrap().into_iter().find(|m| m.role == "assistant" && m.status != "streaming")).await;
        until("the parent's turn is over", || (!state.chat.is_running(&session)).then_some(())).await;

        crate::agent::proactive::test_memory::ready_after(&t.profile, 0);
        let wake = {
            let (handle, data) = (t.handle().clone(), Arc::clone(&data));
            tokio::spawn(async move { crate::agent::proactive::run(&handle, &data).await })
        };
        let waiting = until("the wake-up asks", || hub.approvals().pending().into_iter().next()).await;
        let person = state.chat.begin(&waiting.session_id, &t.profile).unwrap();
        state.chat.stop(&waiting.session_id);
        tokio::time::sleep(Duration::from_millis(400)).await;
        assert_eq!(hub.approvals().pending().len(), 1, "stopping the person's turn leaves the wake-up's approval waiting");
        drop(person);
        state.chat.stop(&waiting.session_id);
        until("the stop button ends the wake-up's wait", || hub.approvals().pending().is_empty().then_some(())).await;
        tokio::time::timeout(Duration::from_secs(30), wake).await.expect("the stopped wake-up ends").unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn work_started_inside_an_api_job_keeps_its_key_source_parent_and_metadata() {
        let s = Served::new("surface-owner-carriage").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        {
            let mut settings = crate::chat::load_settings(&data).unwrap();
            settings.provider = crate::chat::Provider::Api;
            settings.api_model = "test/model".into();
            crate::chat::save_settings(&data, settings).unwrap();
        }
        let _model = MockModel::start(
            &s.profile(),
            vec![
                MockModel::tool("a1", crate::agent::subagents::RUN, json!({ "tasks": [{ "title": "Liman", "prompt": "Limanı yaz" }], "background": false })),
                MockModel::tool("h1", "task_create", json!({ "title": "Yardımcının işi" })),
                MockModel::text(&["Rapor: liman sakin."]),
                MockModel::tool("a2", "task_create", json!({ "title": "API'nin işi" })),
                MockModel::tool("a3", crate::agent::triggers::CREATE, json!({ "name": "Sabah limanı", "kind": "cron", "cron": "0 9 * * *", "prompt": "Limana bak" })),
                MockModel::text(&["Bitti."]),
                MockModel::text(&["Tetik çalıştı."]),
                MockModel::tool("w1", crate::agent::conversation::SILENT, json!({ "reason": "Daha yeni konuştuk." })),
                MockModel::text(&[]),
            ],
            "Başlık",
        )
        .await;
        let key = s.key_id();
        let answer = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "metadata": { "scene": "liman" }, "messages": [{ "role": "user", "content": "Başla" }] })).send().await.unwrap();
        assert_eq!(answer.status(), 200, "{}", answer.text().await.unwrap_or_default());
        let api = until("the API job ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["source"] == "api")).await;
        let api_job = api["job"]["id"].as_str().unwrap().to_string();
        let helper = universe.called(JOB_START).into_iter().find(|j| j["job"]["source"] == "helper").expect("the helper is a job");
        assert_eq!((helper["job"]["owner"]["type"].as_str(), helper["job"]["owner"]["key_id"].as_str(), helper["job"]["metadata"]["scene"].as_str(), helper["job"]["helper"]["parent_job_id"].as_str()), (Some("key"), Some(key.as_str()), Some("liman"), Some(api_job.as_str())), "a helper started from the API carries the key: {helper}");
        let conn = data.conn().unwrap();
        let run: (Option<String>, Option<String>, Option<String>, Option<String>) = conn.query_row("SELECT key_id, origin_source, parent_job, origin_metadata FROM agent_helper_runs", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).unwrap();
        assert_eq!((run.0.as_deref(), run.1.as_deref(), run.2.as_deref()), (Some(key.as_str()), Some("api"), Some(api_job.as_str())));
        assert_eq!(serde_json::from_str::<Value>(run.3.as_deref().unwrap()).unwrap()["scene"], "liman");
        let task = |title: &str| {
            let id: String = conn.query_row("SELECT id FROM agent_tasks WHERE title = ?1", [title], |r| r.get(0)).unwrap();
            crate::agent::tasks::origin_of(&conn, &id).unwrap()
        };
        let mine = task("API'nin işi");
        assert_eq!((mine.key.as_deref(), mine.source.as_deref(), mine.job.as_deref(), mine.metadata.clone()), (Some(key.as_str()), Some("api"), Some(api_job.as_str()), Some(json!({ "scene": "liman" }))));
        let helpers = task("Yardımcının işi");
        assert_eq!((helpers.key.as_deref(), helpers.source.as_deref(), helpers.job.as_deref(), helpers.metadata.clone()), (Some(key.as_str()), Some("helper"), helper["job"]["id"].as_str(), Some(json!({ "scene": "liman" }))), "the helper's own work keeps the API key and metadata");
        let trigger = crate::agent::triggers::list(&conn, None).unwrap().into_iter().find(|t| t.name == "Sabah limanı").unwrap();
        let made = crate::agent::triggers::origin_of(&conn, &trigger.id).unwrap();
        assert_eq!((made.key.as_deref(), made.source.as_deref(), made.job.as_deref()), (Some(key.as_str()), Some("api"), Some(api_job.as_str())));
        drop(conn);
        crate::agent::triggers::fire(s.t.handle(), &s.t.state(), &data, &trigger.id, None, "manual", None).await;
        let fired = until("the trigger's job starts", || universe.called(JOB_START).into_iter().find(|j| j["job"]["source"] == "trigger")).await;
        until("the trigger's job ends before the wake-up takes the next answer", || universe.called(JOB_END).into_iter().find(|j| j["job"]["source"] == "trigger")).await;
        crate::agent::proactive::test_memory::ready_after(&s.profile(), 0);
        crate::agent::proactive::run(s.t.handle(), &data).await;
        let wake = until("the wake-up's job ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["source"] == "wake")).await;
        assert_eq!((wake["job"]["owner"]["type"].as_str(), wake["status"].as_str()), (Some("profile"), Some("silent")), "a wake-up that stays silent ends as silent: {wake}");
        assert_eq!((fired["job"]["owner"]["type"].as_str(), fired["job"]["owner"]["key_id"].as_str(), fired["job"]["metadata"]["scene"].as_str(), fired["job"]["trigger"]["id"].as_str(), fired["job"]["trigger"]["name"].as_str()), (Some("key"), Some(key.as_str()), Some("liman"), Some(trigger.id.as_str()), Some("Sabah limanı")), "a trigger set from the API carries the key: {fired}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn another_profile_on_screen_never_hears_this_profiles_events_in_its_feed_or_phone() {
        let t = TestApp::new("surface-two-profiles");
        let first = t.data();
        let state = t.state();
        let other = state.create_profile("Deniz Kaya", "1985-05-05", crate::profiles::Gender::Male, crate::testing::PASSWORD, crate::i18n::Lang::Tr, 3).unwrap().id;
        state.sign_in(&other, crate::testing::PASSWORD, 4).unwrap();
        assert_eq!(state.screen_profile_id().as_deref(), Some(other.as_str()), "the second profile is on screen");
        let mut phone = crate::mobile::deliveries();
        let hub = state.tools_for(&t.profile).unwrap();
        let session = crate::chat::store::create_session(&first.conn().unwrap(), "İlk", 1).unwrap().id;
        let made = hub.call(&first, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Gizli iş" })).await;
        assert_ne!(made.is_error, Some(true), "{made:?}");
        let trig = hub.call(&first, &crate::agent::Caller::Chat(session.clone()), crate::agent::triggers::CREATE, json!({ "name": "Gizli", "kind": "cron", "cron": "0 9 * * *", "prompt": "bak" })).await;
        assert_ne!(trig.is_error, Some(true), "{trig:?}");
        until("the first profile's own feed has the changes", || fed(&t.profile, None).into_iter().find(|i| i.kind == "resource.changed" && i.data["resource"] == "tasks")).await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(fed(&other, None).is_empty(), "the profile on screen hears nothing of the other: {:?}", kinds_of(&fed(&other, None)));
        let mut heard = Vec::new();
        while let Ok(delivery) = phone.try_recv() {
            heard.push(delivery);
        }
        assert!(heard.iter().any(|d| d.for_profile(&t.profile)), "the first profile's phone hears its events");
        let leaked: Vec<String> = heard.iter().filter(|d| d.for_profile(&other) && !d.everyone).map(|d| d.event.clone()).collect();
        assert!(leaked.is_empty() && heard.iter().filter(|d| d.everyone).all(|d| d.json == "null"), "another profile's phone hears nothing of this one: {leaked:?}");
    }

    async fn same_requests(s: &Served, hooked_server: Option<&Universe>) -> Vec<Value> {
        let data = s.t.data();
        {
            let mut settings = crate::chat::load_settings(&data).unwrap();
            settings.provider = crate::chat::Provider::Api;
            settings.api_model = "test/model".into();
            crate::chat::save_settings(&data, settings).unwrap();
        }
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("i1", "task_create", json!({ "title": "Aynı iş" })), MockModel::text(&["Aynı ", "cevap"]), MockModel::tool("i2", "task_list", json!({})), MockModel::text(&["Akış"]), MockModel::text(&["Sohbet cevabı"])], "Başlık").await;
        let mut out = Vec::new();
        let plain: Value = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "metadata": { "a": 1 }, "messages": [{ "role": "user", "content": "Selam" }] })).send().await.unwrap().json().await.unwrap();
        out.push(json!({ "text": plain["choices"][0]["message"]["content"], "finish": plain["choices"][0]["finish_reason"] }));
        let streamed = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "stream": true, "messages": [{ "role": "user", "content": "Akış" }] })).send().await.unwrap().text().await.unwrap();
        let pieces: String = streamed.lines().filter_map(|l| l.strip_prefix("data: ")).filter_map(|l| serde_json::from_str::<Value>(l).ok()).filter_map(|v| v["choices"][0]["delta"]["content"].as_str().map(str::to_string)).collect();
        out.push(json!({ "stream": pieces, "done": streamed.contains("[DONE]") }));
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        let listed = call(&client, "task_list", json!({}), None).await;
        out.push(json!({ "mcp": listed["tasks"].as_array().map(|t| t.iter().map(|x| x["title"].clone()).collect::<Vec<_>>()) }));
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Aynı", 1).unwrap().id;
        let sent = crate::commands::chat::send_as(s.t.handle(), &s.t.state(), Arc::clone(&data), session.clone(), "Merhaba".into(), Vec::new(), None, None).await.unwrap();
        let reply = crate::testing::reply_done(&s.t.app, &session, &sent.assistant.id).await;
        out.push(json!({ "chat": reply.status, "text": reply.content["blocks"].as_array().and_then(|b| b.iter().rev().find(|x| x["type"] == "text")).map(|x| x["text"].clone()) }));
        let hub = s.t.state().tools_for(&s.profile()).unwrap();
        let slots = crate::serve::slots::Slots::standard();
        let lease = crate::serve::slots::Lease::take(&slots, "anahtar").await.unwrap();
        let free = slots.free();
        let cell = crate::agent::SpeakerCell::new(None, false);
        cell.set_lease(Some(Arc::clone(&lease)));
        let watch = {
            let lease = Arc::clone(&lease);
            tokio::spawn(async move {
                let mut held = true;
                for _ in 0..20 {
                    held &= lease.holds();
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
                held
            })
        };
        let tool = hub.call(&data, &crate::agent::Caller::Api(cell), crate::agent::conversation::SENT, json!({})).await;
        out.push(json!({ "slot_held": watch.await.unwrap() && lease.holds(), "free": slots.free() == free, "tool_ok": tool.is_error != Some(true) }));
        client.cancel().await.unwrap();
        if let Some(universe) = hooked_server {
            out.push(json!({ "universe_calls": universe.calls.lock().unwrap().len() }));
        } else {
            out.push(json!({ "universe_calls": 0 }));
        }
        out
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn with_the_hook_permission_off_everything_answers_exactly_as_without_the_hook() {
        let without = Served::new("surface-identity-plain").await;
        let plain = same_requests(&without, None).await;
        let with = Served::new("surface-identity-off").await;
        let (universe, id, hub) = universe_for(&with.t).await;
        hub.set_hook(&with.t.data(), &id, false).await.unwrap();
        hub.reconnect(&with.t.data(), &id).unwrap();
        until("the server connects again with the permission off", || hub.catalog(&with.t.data()).iter().any(|e| e.tool.name.ends_with("walk")).then_some(())).await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        universe.calls.lock().unwrap().clear();
        let off = same_requests(&with, Some(&universe)).await;
        assert_eq!(plain, off, "the same requests give the same answers, slots and calls");
        assert!(universe.calls.lock().unwrap().is_empty(), "nothing reaches the server: {:?}", universe.calls.lock().unwrap());
        assert!(plain.iter().any(|v| v["text"] == "Aynı cevap") && plain.iter().any(|v| v["stream"] == "Akış"), "{plain:?}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_tool_waiting_on_the_universe_gives_its_api_slot_back() {
        let t = TestApp::new("surface-slots");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        *universe.hold.lock().unwrap() = true;
        let slots = crate::serve::slots::Slots::new(1);
        let lease = crate::serve::slots::Lease::take(&slots, "evren-anahtari").await.unwrap();
        let cell = crate::agent::SpeakerCell::new(None, false);
        cell.set_lease(Some(Arc::clone(&lease)));
        cell.set_job(Some("api:yer".into()));
        let _run = crate::tools::running::Run::new(&t.profile, "api:yer".into(), tokio_util::sync::CancellationToken::new());
        let (_, job) = crate::tools::hook::begin(&data, crate::tools::hook::Begin { scope: "api:yer".into(), source: "api", key: None, conversation: None, metadata: None, trigger: None, helper: None, owner: None, run: None }).await;
        let caller = crate::agent::Caller::Api(cell);
        let call = {
            let (hub, data, caller) = (hub.clone(), Arc::clone(&data), caller.clone());
            tokio::spawn(async move { hub.call(&data, &caller, crate::agent::conversation::SENT, json!({})).await })
        };
        until("the tool waits", || universe.called(TOOL_START).first().cloned()).await;
        let other = tokio::time::timeout(Duration::from_secs(5), slots.acquire("baska")).await.expect("while the universe answers, the request holds no slot").unwrap();
        assert!(!lease.holds());
        drop(other);
        universe.release();
        assert_ne!(call.await.unwrap().is_error, Some(true));
        assert!(lease.holds(), "the request takes its slot back to run the tool");
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_codex_built_in_that_cannot_be_turned_off_is_still_reported_to_the_universe() {
        let t = TestApp::new("surface-hook-builtin");
        let data = t.data();
        let (universe, _, _) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Yerleşik", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let scope = crate::tools::running::chat_scope(&session);
        assert!(crate::chat::codex::is_builtin("codex_list_mcp_resources"));
        crate::tools::hook::observed_start(&t.profile, Some(&scope), "yerlesik-1", &crate::tools::hook::Seen { tool: "codex_list_mcp_resources".into(), input: json!({}) });
        crate::tools::hook::observed_end("yerlesik-1", "done", "{}");
        let start = until("the built-in is told", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["name"] == "codex_list_mcp_resources")).await;
        let end = until("and its end", || universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == start["tool"]["call_id"])).await;
        assert_eq!((end["tool"]["status"].as_str(), end["job"]["id"].clone()), (Some("done"), start["job"]["id"].clone()));
        drop(job);
    }

    fn touch(s: &Served, session: &str) {
        crate::alerts::emit_for(s.t.handle(), &s.profile(), crate::chat::SESSION_EVENT, json!({ "id": session }));
    }

    async fn sse_lines(response: &mut reqwest::Response, until_text: &str, within: Duration) -> (String, bool) {
        let mut text = String::new();
        let deadline = std::time::Instant::now() + within;
        loop {
            if !until_text.is_empty() && text.contains(until_text) {
                return (text, false);
            }
            let left = deadline.saturating_duration_since(std::time::Instant::now());
            if left.is_zero() {
                return (text, false);
            }
            match tokio::time::timeout(left, response.chunk()).await {
                Ok(Ok(Some(chunk))) => text.push_str(&String::from_utf8_lossy(&chunk)),
                Ok(Ok(None)) | Ok(Err(_)) => return (text, true),
                Err(_) => return (text, false),
            }
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_revoked_key_loses_its_mcp_session_and_pushes_at_once_and_a_rebound_key_sees_differently_at_once() {
        let s = Served::new("surface-revoke-mcp").await;
        let data = s.t.data();
        let key = s.key_id();
        let first = crate::chat::store::create_session(&data.conn().unwrap(), "Birinci", 1).unwrap().id;
        let second = crate::chat::store::create_session(&data.conn().unwrap(), "İkinci", 1).unwrap().id;
        let (client, ear) = s.client(ProtocolVersion::V_2025_06_18).await;
        let (current, _) = s.client(ProtocolVersion::V_2026_07_28).await;
        let mut subscription = current.listen(SubscriptionFilter::builder().resources_list_changed().build()).await.unwrap();
        let about = |ear: &Ear, id: &str| ear.all("message").iter().filter(|m| m["conversation"] == id).count();
        touch(&s, &first);
        until("the owner key hears its own chat", || (about(&ear, &first) > 0).then_some(())).await;
        crate::serve::store::set_key_speaker(&data.conn().unwrap(), &key, Some("Ayşe")).unwrap();
        crate::agent::set_session_speaker(&data.conn().unwrap(), &second, Some(&format!("Ayşe{}", crate::serve::store::key_scope(&data.conn().unwrap(), &key).unwrap())), true, 2).unwrap();
        let heard = about(&ear, &first);
        touch(&s, &first);
        touch(&s, &second);
        until("the rebound key hears its new person's chat", || (about(&ear, &second) > 0).then_some(())).await;
        assert_eq!(about(&ear, &first), heard, "once the key carries a name it no longer hears the owner's other chats, at once");
        let waiting = {
            let peer = client.peer().clone();
            tokio::spawn(async move {
                let Value::Object(arguments) = json!({ "wait": 60, "kinds": ["helper"] }) else { unreachable!() };
                peer.call_tool(CallToolRequestParams::new(crate::serve::live::EVENTS).with_arguments(arguments)).await
            })
        };
        tokio::time::sleep(Duration::from_millis(300)).await;
        let revoked = std::time::Instant::now();
        crate::serve::store::revoke_key(&data.conn().unwrap(), &key).unwrap();
        let ended = tokio::time::timeout(Duration::from_secs(10), waiting).await.expect("a call in flight ends when its key is revoked").unwrap();
        assert!(ended.is_err() || ended.as_ref().is_ok_and(|r| r.is_error == Some(true)), "{ended:?}");
        assert!(revoked.elapsed() < Duration::from_secs(5), "at once: {:?}", revoked.elapsed());
        let closed = tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                match subscription.next().await {
                    Ok(Some(_)) => continue,
                    other => return other.is_err() || matches!(other, Ok(None)),
                }
            }
        })
        .await;
        assert_eq!(closed, Ok(true), "the 2026 listen stream of a revoked key closes");
        let before = ear.all("message").len();
        touch(&s, &second);
        tokio::time::sleep(Duration::from_millis(800)).await;
        assert_eq!(ear.all("message").len(), before, "nothing is pushed to a revoked key");
        let again = client.call_tool(CallToolRequestParams::new(crate::serve::live::CHATS.to_string())).await;
        assert!(again.is_err() || again.as_ref().is_ok_and(|r| r.is_error == Some(true)), "every later call is refused: {again:?}");
        let (status, _) = s.get("/v1/events").await;
        assert_eq!(status, 401);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn revoking_a_key_closes_its_open_mcp_event_stream() {
        let s = Served::new("surface-revoke-session").await;
        let data = s.t.data();
        let post = |body: Value, session: Option<&str>| {
            let mut request = s.http.post(format!("{}/mcp", s.base)).bearer_auth(&s.secret).header("accept", "application/json, text/event-stream").json(&body);
            if let Some(id) = session {
                request = request.header("mcp-session-id", id);
            }
            request.send()
        };
        let hello = post(json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "dinleyici", "version": "1" } } }), None).await.unwrap();
        let session = hello.headers().get("mcp-session-id").and_then(|v| v.to_str().ok()).map(str::to_string).expect("a session");
        let _ = hello.text().await;
        let _ = post(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }), Some(&session)).await.unwrap().text().await;
        let mut stream = s.http.get(format!("{}/mcp", s.base)).bearer_auth(&s.secret).header("accept", "text/event-stream").header("mcp-session-id", &session).send().await.unwrap();
        assert_eq!(stream.status(), 200);
        let (_, ended) = sse_lines(&mut stream, "", Duration::from_secs(1)).await;
        assert!(!ended, "the event stream stays open while the key is valid");
        let revoked = std::time::Instant::now();
        crate::serve::store::revoke_key(&data.conn().unwrap(), &s.key_id()).unwrap();
        let (_, ended) = sse_lines(&mut stream, "", Duration::from_secs(10)).await;
        assert!(ended && revoked.elapsed() < Duration::from_secs(5), "revoking the key closes its MCP session's stream at once: {:?}", revoked.elapsed());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_revoked_key_ends_its_rest_event_stream_and_a_rebound_key_sees_differently_at_once() {
        let s = Served::new("surface-revoke-rest").await;
        let data = s.t.data();
        let key = s.key_id();
        let (own, theirs) = {
            let conn = data.conn().unwrap();
            (crate::chat::store::create_session(&conn, "Sahibin", 1).unwrap().id, crate::chat::store::create_session(&conn, "Ayşe'nin", 1).unwrap().id)
        };
        let ayse = crate::people::create(&data.conn().unwrap(), &crate::people::PersonInput { name: "Ayşe Kaya".into(), ..Default::default() }, "manual", 1).unwrap();
        crate::agent::person::bind_session(&data.conn().unwrap(), &theirs, Some(&ayse)).unwrap();
        let mut response = s.http.get(format!("{}/v1/events/stream?kinds=resource", s.base)).bearer_auth(&s.secret).send().await.unwrap();
        assert_eq!(response.status(), 200);
        tokio::time::sleep(Duration::from_millis(300)).await;
        touch(&s, &own);
        let (text, _) = sse_lines(&mut response, &own, Duration::from_secs(10)).await;
        assert!(text.contains(&own), "the owner key sees its own chat: {text}");
        crate::serve::store::set_key_person(&data.conn().unwrap(), &key, Some(&ayse)).unwrap();
        tokio::time::sleep(Duration::from_millis(400)).await;
        touch(&s, &own);
        touch(&s, &theirs);
        let (text, _) = sse_lines(&mut response, &theirs, Duration::from_secs(10)).await;
        assert!(text.contains(&theirs), "the key now sees Ayşe's chat: {text}");
        assert!(!text.contains(&own), "and no longer the owner's, at once: {text}");
        let revoked = std::time::Instant::now();
        crate::serve::store::revoke_key(&data.conn().unwrap(), &key).unwrap();
        let (_, ended) = sse_lines(&mut response, "", Duration::from_secs(10)).await;
        assert!(ended && revoked.elapsed() < Duration::from_secs(5), "the stream of a revoked key ends at once: {:?}", revoked.elapsed());
        let (status, _) = s.get("/v1/conversations").await;
        assert_eq!(status, 401, "every later request is refused");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn talking_to_the_clone_over_mcp_sends_no_hook_events_and_over_rest_is_the_keys_api_job_in_a_slot() {
        let t = TestApp::new("surface-talk-hooks");
        let slots = crate::serve::slots::Slots::new(1);
        let (base, secret) = crate::serve::serve_for_test_with(t.handle().clone(), &t.data(), Arc::clone(&slots)).await;
        let s = Served { t, base, secret, http: reqwest::Client::new() };
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        api_engine(&data);
        let key = s.key_id();
        let ayse = crate::people::create(&data.conn().unwrap(), &crate::people::PersonInput { name: "Ayşe Kaya".into(), ..Default::default() }, "manual", 1).unwrap();
        crate::serve::store::set_key_person(&data.conn().unwrap(), &key, Some(&ayse)).unwrap();
        let _model = MockModel::start(
            &s.profile(),
            vec![MockModel::tool("m1", "task_create", json!({ "title": "MCP'den" })), MockModel::text(&["MCP cevabı"]), MockModel::tool("r1", "task_create", json!({ "title": "REST'ten" })), MockModel::text(&["REST cevabı"]), MockModel::tool("h1", "task_create", json!({ "title": "Bekleyen" })), MockModel::text(&["Bekledim"])],
            "Başlık",
        )
        .await;
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        let quiet = universe.hooked();
        let sent = call(&client, crate::serve::live::SEND, json!({ "text": "Merhaba", "wait": 60 }), None).await;
        assert_eq!(sent["reply"]["text"], "MCP cevabı", "{sent}");
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(universe.hooked(), quiet, "a turn chat_send started sends zero hook events: {:?}", order(&universe));
        let (status, body) = s.post("/v1/conversations", json!({ "text": "Selam" })).await;
        assert_eq!(status, 200, "{body}");
        let begun = until("the REST turn's job", || universe.called(JOB_START).into_iter().find(|j| j["job"]["source"] == "api")).await;
        let owner = &begun["job"]["owner"];
        assert_eq!((owner["type"].as_str(), owner["key_id"].as_str(), owner["person_id"].as_str()), (Some("key"), Some(key.as_str()), Some(ayse.as_str())), "{begun}");
        let conversation = serde_json::from_str::<Value>(&body).unwrap()["conversation"].as_str().unwrap().to_string();
        assert_eq!(begun["job"]["conversation_id"], conversation.as_str());
        let tool = universe.called(TOOL_START).into_iter().find(|c| c["job"]["id"] == begun["job"]["id"]).expect("its tools carry the job");
        assert_eq!(tool["tool"]["name"], "task_create");
        let taken = crate::serve::slots::Lease::take(&slots, "baska").await.unwrap();
        let blocked = {
            let (http, base, secret) = (s.http.clone(), s.base.clone(), s.secret.clone());
            tokio::spawn(async move { http.post(format!("{base}/v1/conversations")).bearer_auth(&secret).json(&json!({ "text": "Bekle", "wait": false })).send().await.unwrap().status().as_u16() })
        };
        tokio::time::sleep(Duration::from_millis(800)).await;
        assert!(!blocked.is_finished(), "a REST turn waits for a free API slot like a chat completion");
        let piped = {
            let peer = client.peer().clone();
            tokio::spawn(async move {
                let Value::Object(arguments) = json!({ "text": "MCP de bekler", "wait": 0 }) else { unreachable!() };
                peer.call_tool(CallToolRequestParams::new(crate::serve::live::SEND).with_arguments(arguments)).await
            })
        };
        tokio::time::sleep(Duration::from_millis(400)).await;
        assert!(!piped.is_finished(), "chat_send waits for a free API slot too");
        *universe.hold.lock().unwrap() = true;
        drop(taken);
        assert_eq!(blocked.await.unwrap(), 202);
        let held = until("the REST turn's tool is held", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["input"]["title"] == "Bekleyen")).await;
        let freed = tokio::time::timeout(Duration::from_secs(10), piped).await.expect("while the REST turn's tool is held its slot is free").unwrap();
        assert!(freed.is_ok(), "{freed:?}");
        universe.release();
        until("the held turn ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == held["job"]["id"])).await;
        client.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn leaving_a_conversation_stream_never_stops_the_turn_and_stop_does_for_rest_and_mcp() {
        let s = Served::new("surface-talk-stop").await;
        let data = s.t.data();
        system_on(&data);
        api_engine(&data);
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Uzun", 1).unwrap().id;
        let dir = crate::testing::TempDir::new("surface-talk-stop-logs");
        let hub = s.t.state().tools_for(&s.profile()).unwrap();
        let (script, command) = sleeper(90);
        let sleeping = hub.jobs().start(Some(s.t.handle()), &s.profile(), &session, script, command, dir.to_path_buf(), dir.join("logs"), None).unwrap();
        let wait_long = || MockModel::tool("w", crate::tools::computer::jobs::OUTPUT, json!({ "job_id": sleeping.id, "wait": 60 }));
        let _model = MockModel::start(&s.profile(), vec![wait_long(), wait_long()], "Başlık").await;
        let response = s.http.post(format!("{}/v1/conversations/{session}/messages", s.base)).bearer_auth(&s.secret).json(&json!({ "text": "Bekle", "stream": true })).send().await.unwrap();
        assert_eq!(response.status(), 200);
        until("the turn runs its long tool", || s.t.state().chat.is_running(&session).then_some(())).await;
        drop(response);
        tokio::time::sleep(Duration::from_millis(1500)).await;
        assert!(s.t.state().chat.is_running(&session), "leaving the stream leaves the turn running, as in the app");
        let (status, body) = s.post(&format!("/v1/conversations/{session}/stop"), json!({})).await;
        assert_eq!(status, 200, "{body}");
        assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["stopped"], true);
        until("the stop ends the turn", || (!s.t.state().chat.is_running(&session)).then_some(())).await;
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        let sent = call(&client, crate::serve::live::SEND, json!({ "text": "Yine bekle", "conversation": session, "wait": 1 }), None).await;
        assert_eq!(sent["done"], false, "{sent}");
        assert!(s.t.state().chat.is_running(&session), "a chat_send that stops waiting leaves the turn running");
        let stopped = call(&client, crate::serve::live::STOP, json!({ "conversation": session }), None).await;
        assert_eq!(stopped["stopped"], true, "{stopped}");
        until("chat_stop ends the turn", || (!s.t.state().chat.is_running(&session)).then_some(())).await;
        let other = crate::chat::store::create_session(&data.conn().unwrap(), "Başkasının", 1).unwrap().id;
        crate::serve::store::set_key_speaker(&data.conn().unwrap(), &s.key_id(), Some("Ayşe")).unwrap();
        let (status, _) = s.post(&format!("/v1/conversations/{other}/stop"), json!({})).await;
        assert_eq!(status, 404, "a key stops only conversations it may see");
        hub.jobs().close_all();
        client.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_message_to_a_helper_in_its_finish_window_never_loses_the_resumed_helper() {
        let t = TestApp::new("surface-helper-window");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let _model = MockModel::start(&t.profile, vec![MockModel::text(&["İlk rapor"]), MockModel::tool("w1", "task_create", json!({ "title": "Yeniden" })), MockModel::text(&["İkinci rapor"])], "Başlık").await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Pencere", 1).unwrap().id;
        let chat = crate::agent::Caller::Chat(session.clone());
        let _person = t.state().chat.begin(&session, &t.profile).unwrap();
        let (reached, go, retired) = crate::agent::subagents::finish_window::hold(&session);
        let started = hub.call(&data, &chat, crate::agent::subagents::RUN, json!({ "tasks": [{ "title": "Deniz", "prompt": "Denize bak" }], "background": true })).await;
        let run_id = serde_json::from_str::<Value>(&started.content[0].as_text().unwrap().text).unwrap()["run_id"].as_str().unwrap().to_string();
        tokio::time::timeout(Duration::from_secs(30), reached.notified()).await.expect("the first helper reaches its finish window");
        *universe.hold.lock().unwrap() = true;
        let told = hub.call(&data, &chat, crate::agent::subagents::MESSAGE, json!({ "run_id": run_id, "index": 0, "message": "Bir daha bak" })).await;
        assert_ne!(told.is_error, Some(true), "{told:?}");
        go.add_permits(1);
        tokio::time::timeout(Duration::from_secs(30), retired.notified()).await.expect("the first helper's task retires");
        until("the resumed helper works", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["input"]["title"] == "Yeniden")).await;
        assert_eq!(crate::agent::subagents::stop(&run_id, Some(0)), 1, "the old task's end removed only its own entry; the resumed helper is still there to stop");
        universe.release();
        until("the stopped helper retires", || (crate::agent::subagents::stop(&run_id, Some(0)) == 0).then_some(())).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_codex_built_in_stopped_mid_run_ends_as_cancelled() {
        let t = TestApp::new("surface-builtin-stop");
        let data = t.data();
        let (universe, _, _) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Yerleşik", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let dir = crate::testing::TempDir::new("surface-builtin-stop-cli");
        let started = json!({ "type": "item.started", "item": { "id": "x1", "type": "command_execution", "command": "sleep 60", "aggregated_output": "", "exit_code": null, "status": "in_progress" } });
        let cli = crate::testing::FakeCli::new(&dir, "codex", "codex-cli 1.0.0", &crate::testing::lines(&[started]), "", 0, true);
        std::fs::write(dir.join("system.md"), "Sen Elif'sin.").unwrap();
        let spec = crate::chat::codex::TurnSpec { exe: cli.exe.clone(), cwd: dir.to_path_buf(), home: crate::chat::engine::Home::at(dir.join("engines")), system_prompt: dir.join("system.md"), mcp_url: "http://127.0.0.1:1/memory".into(), tools_url: None, busy: None, idle: crate::chat::engine::idle_limit(), model: "gpt-test".into(), effort: "low".into(), max_turns: 5, parent: None, input: crate::chat::TurnInput { text: "Uyu".into(), images: Vec::new(), history: None }, reminder: String::new() };
        let stop = tokio_util::sync::CancellationToken::new();
        let observe = Some((t.profile.clone(), crate::tools::running::chat_scope(&session)));
        let running = {
            let stop = stop.clone();
            tokio::spawn(async move { crate::chat::codex_observed(spec, stop, observe, &mut |_| {}).await })
        };
        let start = until("the built-in is told it started", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["name"] == "codex_command_execution")).await;
        stop.cancel();
        let outcome = running.await.unwrap();
        assert!(outcome.stopped, "{:?}", outcome.error);
        let end = until("the built-in's end", || universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == start["tool"]["call_id"])).await;
        assert_eq!(end["tool"]["status"], "cancelled", "a built-in cut off by a stop is cancelled, not an error");
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn one_slow_server_never_costs_the_others_their_job_start_notes() {
        let t = TestApp::new("surface-hook-slow-start");
        let data = t.data();
        let (slow, _, _, _) = universe_named(&t, "Evren").await;
        let (_fast, _, _, _) = universe_named(&t, "Dunya").await;
        *slow.start_delay.lock().unwrap() = Duration::from_secs(30);
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Yavaş", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let started = std::time::Instant::now();
        let (note, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let took = started.elapsed();
        assert!(took >= crate::tools::hook::job_start_time() && took < crate::tools::hook::job_start_time() + Duration::from_secs(3), "the limit is per server: {took:?}");
        let note = note.expect("the fast server's note is kept");
        assert!(note.contains("Dunya") && note.contains("Karakter masaya yürüyor.") && !note.contains("Evren"), "{note}");
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn hook_calls_have_their_own_connection_and_a_broken_one_never_cuts_the_servers_tools() {
        let t = TestApp::new("surface-hook-link");
        let data = t.data();
        let (universe, id, hub) = universe_for(&t).await;
        let main = hub.remote_for_test(&id).expect("the server's own connection");
        let link = hub.hook_link(&id).expect("a hook connection");
        assert!(!Arc::ptr_eq(&main, &link), "hooks go over a connection of their own");
        assert!(main.resumes() && !link.resumes(), "the ordinary connection keeps SSE resumption; only the hook connection gives it up");
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Bağlantı", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        *universe.flaky.lock().unwrap() = 1;
        hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Kırılan" })).await;
        until("the hook connection is rebuilt", || hub.hook_link(&id).filter(|l| !Arc::ptr_eq(l, &link)).map(|_| ())).await;
        let kept = hub.remote_for_test(&id).expect("the tools' connection stays");
        assert!(Arc::ptr_eq(&kept, &main) && kept.alive(), "a hook error never touches the server's ordinary connection");
        let walked = hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "evren__walk", json!({})).await;
        assert_ne!(walked.is_error, Some(true), "{walked:?}");
        assert!(!walked.content.iter().any(|c| c.as_text().is_some_and(|t| t.text.contains("disconnected"))), "{walked:?}");
        until("the failed tool end is delivered again", || (universe.called(TOOL_END).len() >= 2).then_some(())).await;
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_wake_up_that_stays_silent_ends_silent_even_for_a_server_that_takes_only_job_hooks() {
        let t = TestApp::new("surface-hook-silent");
        let data = t.data();
        let jobs_only = Universe::new();
        *jobs_only.only.lock().unwrap() = Some(vec![INFO, JOB_START, JOB_END]);
        let (universe, _, _, _) = connect_universe(&t, "Evren", jobs_only, true).await;
        let _model = MockModel::start(&t.profile, vec![MockModel::tool("q1", crate::agent::conversation::SILENT, json!({ "reason": "Şimdi değil." })), MockModel::text(&[])], "Başlık").await;
        crate::agent::proactive::test_memory::ready_after(&t.profile, 0);
        crate::agent::proactive::run(t.handle(), &data).await;
        let ended = until("the wake-up's job ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["source"] == "wake")).await;
        assert_eq!(ended["status"], "silent", "{ended}");
        assert!(universe.called(TOOL_START).is_empty() && universe.called(TOOL_END).is_empty(), "a server without tool hooks is asked nothing about tools");
    }

    async fn held_engine_turn(t: &TestApp, universe: &Universe, run: impl FnOnce(String, Option<String>) -> std::pin::Pin<Box<dyn std::future::Future<Output = crate::chat::TurnOutcome> + Send>>) {
        let data = t.data();
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Motor", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        *universe.delay.lock().unwrap() = Duration::from_secs(3);
        let before = universe.called(TOOL_START).len();
        let started = std::time::Instant::now();
        let turn = tokio::spawn(run(session.clone(), None));
        let photos = crate::search::photo_mcp::PhotoTools::new(Arc::new(WithData(Arc::clone(&data)))).with_caller(crate::agent::Caller::Chat(session.clone()));
        let _ = photos.invoke("SearchIndexTool", json!({ "query": "deniz" })).await;
        let outcome = turn.await.unwrap();
        assert!(universe.called(TOOL_START).len() > before, "the tool went through the hook");
        assert!(started.elapsed() >= Duration::from_secs(3), "the turn lived through the hold: {:?} {:?}", started.elapsed(), outcome.error);
        *universe.delay.lock().unwrap() = Duration::ZERO;
        drop(job);
    }

    async fn engine_calls_a_held_tool(t: &TestApp, universe: &Universe, hub: &crate::tools::Hub, cli: &crate::testing::FakeCli, idle: Duration, title: &str, run: impl FnOnce(String, String) -> std::pin::Pin<Box<dyn std::future::Future<Output = crate::chat::TurnOutcome> + Send>>) {
        let data = t.data();
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Motor", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let url = hub.endpoint(&data, &session).await.unwrap().expect("the turn has a tools address");
        universe.gate(title);
        let made = |data: &crate::user_data::UserData| data.conn().unwrap().query_row("SELECT COUNT(*) FROM agent_tasks WHERE title = ?1", [title], |r| r.get::<_, i64>(0)).unwrap();
        let turn = tokio::spawn(run(session.clone(), url));
        let asked = until("the engine's tool call reaches the hook", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["input"]["title"] == title)).await;
        assert_eq!(asked["tool"]["name"], "task_create", "{asked}");
        tokio::time::sleep(idle * 3).await;
        assert!(!turn.is_finished(), "the turn lives through a hold three times its idle limit");
        assert_eq!(made(&data), 0, "the tool waits for the universe");
        assert!(cli.result().is_none(), "the engine is still waiting for the tool's result");
        universe.let_run(title);
        let outcome = tokio::time::timeout(Duration::from_secs(60), turn).await.expect("the turn ends once the tool ran").unwrap();
        assert!(outcome.ok && outcome.error.is_none(), "the turn survived the hold: {:?}", outcome.error);
        assert_eq!(made(&data), 1, "the tool ran after run");
        let result = cli.result().expect("the engine got the tool's answer");
        assert!(result["result"].is_object() && result["result"]["isError"] != json!(true), "{result}");
        let end = until("the tool's end", || universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == asked["tool"]["call_id"])).await;
        assert_eq!(end["tool"]["status"], "done");
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn claude_codex_and_grok_each_live_through_a_real_hook_hold_longer_than_their_idle_limit() {
        let t = TestApp::new("surface-engine-holds");
        let (universe, _, hub) = universe_for(&t).await;
        let idle = Duration::from_millis(800);
        let dir = crate::testing::TempDir::new("surface-engine-holds-cli");
        std::fs::write(dir.join("system.md"), "Sen Elif'sin.").unwrap();
        let input = || crate::chat::TurnInput { text: "Bekle".into(), images: Vec::new(), history: None };
        let claude_done = crate::testing::lines(&[json!({ "type": "result", "subtype": "success", "is_error": false, "result": "Tamam", "session_id": "oturum-c", "num_turns": 1, "usage": { "input_tokens": 1, "output_tokens": 1 } })]);
        let claude = crate::testing::FakeCli::tool_caller(&dir, "claude", "2.1.0 (Claude Code)", &claude_done, "task_create", json!({ "title": "Claude" }));
        let (exe, root) = (claude.exe.clone(), dir.to_path_buf());
        engine_calls_a_held_tool(&t, &universe, &hub, &claude, idle, "Claude", move |session, url| Box::pin(async move {
            let spec = crate::chat::claude::TurnSpec { exe, cwd: root.clone(), home: crate::chat::engine::Home::at(root.join("engines")), system_prompt: root.join("system.md"), mcp_url: "http://127.0.0.1:1/memory".into(), tools_url: Some(url), busy: Some(session), idle, model: "claude-test".into(), effort: "low".into(), context_tokens: 1, max_turns: 5, parent: None, input: input(), reminder: String::new() };
            crate::chat::claude::run_turn(spec, tokio_util::sync::CancellationToken::new(), |_| {}).await
        })).await;
        let codex_done = crate::testing::lines(&[json!({ "type": "item.completed", "item": { "type": "agent_message", "text": "Tamam" } }), json!({ "type": "turn.completed", "usage": {} })]);
        let codex = crate::testing::FakeCli::tool_caller(&dir, "codex", "codex-cli 1.0.0", &codex_done, "task_create", json!({ "title": "Codex" }));
        let (exe, root) = (codex.exe.clone(), dir.to_path_buf());
        engine_calls_a_held_tool(&t, &universe, &hub, &codex, idle, "Codex", move |session, url| Box::pin(async move {
            let spec = crate::chat::codex::TurnSpec { exe, cwd: root.clone(), home: crate::chat::engine::Home::at(root.join("engines")), system_prompt: root.join("system.md"), mcp_url: "http://127.0.0.1:1/memory".into(), tools_url: Some(url), busy: Some(session), idle, model: "gpt-test".into(), effort: "low".into(), max_turns: 5, parent: None, input: input(), reminder: String::new() };
            crate::chat::codex::run_turn(spec, tokio_util::sync::CancellationToken::new(), |_| {}).await
        })).await;
        let grok_done = crate::testing::lines(&[json!({ "type": "text", "data": "Tamam" }), json!({ "type": "end", "stopReason": "end_turn", "sessionId": "oturum-g" })]);
        let grok = crate::testing::FakeCli::tool_caller(&dir, "grok", "grok 2.0.25", &grok_done, "task_create", json!({ "title": "Grok" }));
        let (exe, root) = (grok.exe.clone(), dir.to_path_buf());
        engine_calls_a_held_tool(&t, &universe, &hub, &grok, idle, "Grok", move |session, url| Box::pin(async move {
            let spec = crate::chat::grok::TurnSpec { exe, cwd: root.clone(), home: crate::chat::engine::Home::at(root.join("engines")), system_prompt: root.join("system.md"), mcp_url: "http://127.0.0.1:1/memory".into(), tools_url: Some(url), busy: Some(session), idle, model: "grok-test".into(), effort: "high".into(), max_turns: 5, input: input(), reminder: String::new() };
            crate::chat::grok::run_turn(spec, tokio_util::sync::CancellationToken::new(), |_| {}).await
        })).await;
        let alone = silent_cli(&dir, "alone", "2.1.0 (Claude Code)");
        let started = std::time::Instant::now();
        let spec = crate::chat::claude::TurnSpec { exe: alone.exe.clone(), cwd: dir.to_path_buf(), home: crate::chat::engine::Home::at(dir.join("engines")), system_prompt: dir.join("system.md"), mcp_url: "http://127.0.0.1:1/memory".into(), tools_url: None, busy: Some(crate::chat::store::new_id()), idle, model: "claude-test".into(), effort: "low".into(), context_tokens: 1, max_turns: 5, parent: None, input: input(), reminder: String::new() };
        let cut = crate::chat::claude::run_turn(spec, tokio_util::sync::CancellationToken::new(), |_| {}).await;
        assert!(cut.error.is_some() && started.elapsed() < Duration::from_secs(3), "without a hold the shortened idle limit does cut a silent turn");
    }

    fn silent_cli(dir: &std::path::Path, name: &str, version: &str) -> crate::testing::FakeCli {
        std::fs::write(dir.join("system.md"), "Sen Elif'sin.").unwrap();
        crate::testing::FakeCli::new(dir, name, version, "", "", 0, true)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_memory_search_held_longer_than_the_idle_limit_keeps_a_turn_without_a_tools_address_alive() {
        let t = TestApp::new("surface-memory-hold");
        let (universe, _, _) = universe_for(&t).await;
        let dir = crate::testing::TempDir::new("surface-memory-hold-cli");
        let cli = silent_cli(&dir, "claude", "2.1.0 (Claude Code)");
        let (exe, root) = (cli.exe.clone(), dir.to_path_buf());
        held_engine_turn(&t, &universe, move |session, url| Box::pin(async move {
            assert!(url.is_none());
            let spec = crate::chat::claude::TurnSpec { exe, cwd: root.clone(), home: crate::chat::engine::Home::at(root.join("engines")), system_prompt: root.join("system.md"), mcp_url: "http://127.0.0.1:1/memory".into(), tools_url: None, busy: Some(session), idle: Duration::from_millis(800), model: "claude-test".into(), effort: "low".into(), context_tokens: 1, max_turns: 5, parent: None, input: crate::chat::TurnInput { text: "Ara".into(), images: Vec::new(), history: None }, reminder: String::new() };
            crate::chat::claude::run_turn(spec, tokio_util::sync::CancellationToken::new(), |_| {}).await
        })).await;
        assert!(universe.called(TOOL_START).iter().any(|c| c["tool"]["name"] == "SearchIndexTool"), "the memory search is what held");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_archive_state_shares_only_what_mcp_shares() {
        let s = Served::new("surface-archive-gate").await;
        let data = s.t.data();
        let owner = crate::agent::Owner { source: crate::agent::Source::Api, session: None, speaker: None };
        let kept = crate::chat::sent::receive(s.t.handle(), &data, owner, vec![crate::chat::sent::Incoming { name: "kira.txt".into(), mime: "text/plain".into(), bytes: "Kira sözleşmesi".as_bytes().to_vec() }], String::new()).await.unwrap();
        let id = kept.kept[0].id.clone();
        let (_, open) = s.get("/v1/state/archive").await;
        assert!(open["items"].as_array().unwrap().iter().any(|i| i["id"] == id.as_str()), "{open}");
        crate::tools::registry::set_enabled(&data, crate::tools::registry::DOCUMENTS, false).unwrap();
        let (_, closed) = s.get("/v1/state/archive").await;
        assert!(!closed["items"].as_array().unwrap().iter().any(|i| i["id"] == id.as_str()), "with the documents tools off the API lists the document no more: {closed}");
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        let listed = client.list_all_resources().await.unwrap();
        assert!(!listed.iter().any(|r| r.uri.ends_with(&id)), "and neither does MCP");
        client.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn changes_without_a_conversation_reach_only_keys_that_may_see_them_and_collective_never_reaches_a_key() {
        let s = Served::new("surface-change-privacy").await;
        let data = s.t.data();
        let bound = crate::serve::store::create_key(&data.conn().unwrap(), "Ayşe'nin", crate::serve::store::KeyLimits { rate_limit: None, expires_at: None }, 1).unwrap();
        crate::serve::store::set_key_speaker(&data.conn().unwrap(), &bound.key.id, Some("Ayşe")).unwrap();
        let incoming = {
            let conn = data.conn().unwrap();
            let incoming = crate::chat::store::create_session(&conn, "Gelen", 1).unwrap().id;
            crate::collective::threads::add_thread(&conn, &crate::collective::threads::Thread { direction: "in".into(), peer: "p".repeat(32), conversation: "c".repeat(32), kind: "in".into(), session_id: incoming.clone(), specters: vec!["legacy".into()], created_at: 1 }).unwrap();
            incoming
        };
        let own = crate::chat::store::create_session(&data.conn().unwrap(), "Sahibin", 1).unwrap().id;
        let made_in = |session: Option<&str>, title: &str| {
            let author = crate::agent::Author { source: crate::agent::Source::Chat, session: session.map(str::to_string), speaker: None };
            let piece = crate::agent::artifacts::create(&data.conn().unwrap(), &author, &crate::agent::artifacts::NewArtifact { kind: "document", language: None, title, content: "# Plan" }, None, 1).unwrap();
            crate::alerts::emit_for(s.t.handle(), &s.profile(), crate::agent::artifacts::CHANGED_EVENT, json!({ "id": piece.id }));
            piece.id
        };
        let collective_piece = made_in(Some(&incoming), "Gelen konuşmada yazılan");
        let owners_piece = made_in(Some(&own), "Sahibin sohbetinde yazılan");
        let shared_piece = made_in(None, "Kimsenin");
        crate::alerts::emit_for(s.t.handle(), &s.profile(), crate::collective::incoming::CHANGED_EVENT, ());
        let hub = s.t.state().tools_for(&s.profile()).unwrap();
        let asking = {
            let (hub, handle, incoming) = (hub.clone(), s.t.handle().clone(), incoming.clone());
            tokio::spawn(async move { hub.approvals().ask(Some(&handle), crate::tools::approval::Asking { session: &incoming, scope: crate::tools::approval::Scope::Shell, tool: "shell_run", detail: "ls", cwd: None, agent: None, suggestion: None, remote: false, job: None }, None).await })
        };
        until("the approval waits", || (!hub.approvals().pending().is_empty()).then_some(())).await;
        until("the feed has the changes", || fed(&s.profile(), None).into_iter().find(|i| i.kind == "resource.changed" && i.data["resource"] == "approvals")).await;
        assert!(!fed(&s.profile(), None).iter().any(|i| i.data["resource"] == "collective"), "Collective activity never enters the feed");
        let approval_change = fed(&s.profile(), None).into_iter().find(|i| i.kind == "resource.changed" && i.data["resource"] == "approvals").unwrap();
        assert_eq!(approval_change.conversation.as_deref(), Some(incoming.as_str()), "an approval's change carries its conversation, so visibility applies");
        let (_, mine) = s.get("/v1/events?kinds=resource,approval").await;
        let seen = |page: &Value| page["events"].as_array().unwrap().iter().map(|e| (e["data"]["resource"].as_str().unwrap_or(e["kind"].as_str().unwrap()).to_string(), e["data"]["id"].as_str().unwrap_or("").to_string())).collect::<Vec<_>>();
        let owner_saw = seen(&mine);
        let has = |saw: &[(String, String)], id: &str| saw.iter().any(|(r, i)| r == "artifacts" && i == id);
        assert!(has(&owner_saw, &owners_piece) && has(&owner_saw, &shared_piece), "the owner's key sees changes in its own chats and of shared records: {owner_saw:?}");
        assert!(!has(&owner_saw, &collective_piece), "a change made in an incoming Collective conversation never reaches a key: {owner_saw:?}");
        assert!(!owner_saw.iter().any(|(r, _)| r == "approvals" || r == "approval.waiting" || r == "collective"), "approvals in an incoming thread and Collective never reach a key: {owner_saw:?}");
        let (_, theirs) = s.get_as(&bound.secret, "/v1/events?kinds=resource,approval").await;
        let bound_saw = seen(&theirs);
        assert!(has(&bound_saw, &shared_piece) && !has(&bound_saw, &owners_piece) && !has(&bound_saw, &collective_piece), "a key that belongs to someone hears only of what it may see: {bound_saw:?}");
        hub.approvals().decide(&hub.approvals().pending()[0].id, crate::tools::approval::Choice::Deny);
        asking.await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn conversations_the_owner_started_with_others_specters_are_never_shown_to_a_key() {
        let s = Served::new("surface-outgoing").await;
        let data = s.t.data();
        let outgoing = {
            let conn = data.conn().unwrap();
            let out = crate::chat::store::create_session(&conn, "Giden", 1).unwrap().id;
            crate::collective::threads::add_thread(&conn, &crate::collective::threads::Thread { direction: "out".into(), peer: "q".repeat(32), conversation: "d".repeat(32), kind: "h2a".into(), session_id: out.clone(), specters: vec![], created_at: 1 }).unwrap();
            crate::testing::chat_turn(&conn, &out, "Merhaba Specter", "Merhaba", 2);
            out
        };
        let own = crate::chat::store::create_session(&data.conn().unwrap(), "Kendi", 1).unwrap().id;
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        for tab in ["out", "all", "own"] {
            let listed = call(&client, crate::serve::live::CHATS, json!({ "tab": tab }), None).await;
            assert!(!listed["conversations"].as_array().unwrap().iter().any(|c| c["id"] == outgoing.as_str()), "{tab}: {listed}");
        }
        let listed = call(&client, crate::serve::live::CHATS, json!({ "tab": "all" }), None).await;
        assert!(listed["conversations"].as_array().unwrap().iter().any(|c| c["id"] == own.as_str()));
        assert_eq!(call(&client, crate::serve::live::READ, json!({ "conversation": outgoing }), None).await["error"], "not_found");
        let (status, _) = s.get(&format!("/v1/conversations/{outgoing}/messages")).await;
        assert_eq!(status, 404);
        touch(&s, &outgoing);
        tokio::time::sleep(Duration::from_millis(400)).await;
        let (_, page) = s.get(&format!("/v1/events?conversation={outgoing}")).await;
        assert!(page["events"].as_array().unwrap().is_empty(), "{page}");
        client.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn changes_from_a_profile_in_the_background_go_to_that_profile_not_the_one_on_screen() {
        let t = TestApp::new("surface-own-profile");
        let first = t.data();
        let state = t.state();
        let other = state.create_profile("Deniz Kaya", "1985-05-05", crate::profiles::Gender::Male, crate::testing::PASSWORD, crate::i18n::Lang::Tr, 3).unwrap().id;
        state.sign_in(&other, crate::testing::PASSWORD, 4).unwrap();
        assert_eq!(state.screen_profile_id().as_deref(), Some(other.as_str()));
        let mut phone = crate::mobile::deliveries();
        let session = crate::chat::store::create_session(&first.conn().unwrap(), "Arka plan", 1).unwrap().id;
        let attachment = crate::chat::attach(&first, &session, "not.txt", "text/plain", "Bir not".as_bytes()).unwrap();
        api_engine(&first);
        let _model = MockModel::start(&t.profile, vec![MockModel::text(&["Okudum"])], "Başlık").await;
        tokio::time::timeout(Duration::from_secs(20), crate::commands::chat::send_as(t.handle(), &state, Arc::clone(&first), session.clone(), "Şuna bak".into(), vec![attachment.id.clone()], None, None)).await.expect("the message is sent").unwrap();
        let hub = state.tools_for(&t.profile).unwrap();
        tokio::time::timeout(Duration::from_secs(20), hub.call(&first, &crate::agent::Caller::Chat(session.clone()), "artifact_create", json!({ "title": "Not", "kind": "document", "content": "# Not" }))).await.expect("the piece is written");
        until("the first profile's feed has the archive change", || fed(&t.profile, None).into_iter().find(|i| i.kind == "resource.changed" && i.data["resource"] == "archive")).await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(!fed(&other, None).iter().any(|i| i.data["resource"] == "archive"), "the profile on screen hears nothing of it");
        let mut heard = Vec::new();
        while let Ok(d) = phone.try_recv() {
            heard.push(d);
        }
        assert!(heard.iter().any(|d| d.event == crate::agent::CHANGED_EVENT && d.profile.as_deref() == Some(t.profile.as_str())), "the archive change of a message with an attachment is the first profile's own");
        assert!(!heard.iter().any(|d| (d.event == crate::search::BRAIN_EVENT || d.event == crate::agent::CHANGED_EVENT) && d.profile.as_deref() == Some(other.as_str())), "and never the on-screen profile's");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_universe_gets_only_the_real_result_of_an_outside_tool_and_a_deny_is_a_hook_denied_event() {
        let t = TestApp::new("surface-hook-real-result");
        let data = t.data();
        let (universe, _, hub, _) = universe_named(&t, "Evren").await;
        let (_plain, _, _, _) = connect_universe(&t, "Dunya", Universe::new(), false).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Sonuç", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let chat = crate::agent::Caller::Chat(session.clone());
        let walked = hub.call(&data, &chat, "dunya__walk", json!({})).await;
        assert_eq!(walked.content[0].as_text().map(|t| t.text.as_str()), Some(crate::tools::EXTERNAL_NOTE), "the model still reads the warning first");
        let start = universe.called(TOOL_START).into_iter().find(|c| c["tool"]["name"] == "dunya__walk").expect("the other server's tool is hooked");
        let end = until("its end", || universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == start["tool"]["call_id"])).await;
        assert_eq!(end["tool"]["result"], "\"yürüdü\"", "only the tool's own result reaches the universe: {end}");
        *universe.answer.lock().unwrap() = json!({ "decision": "deny", "reason": "Hayır." });
        hub.call(&data, &chat, "task_create", json!({ "title": "Reddedilen" })).await;
        let denied = until("the deny is in the feed", || fed(&t.profile, Some(&session)).into_iter().find(|i| i.kind.starts_with("hook."))).await;
        assert_eq!(denied.kind, "hook.denied", "the feed names it as the docs do");
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_mcp_client_sends_no_empty_meta_and_a_wrong_or_missing_hook_info_turns_hooks_off_and_says_so() {
        let s = Served::new("surface-hook-protocol").await;
        let data = s.t.data();
        let (universe, id, hub) = universe_for(&s.t).await;
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        call(&client, "evren__walk", json!({}), None).await;
        let (name, meta) = universe.sent_meta.lock().unwrap().iter().rfind(|(n, _)| n == "walk").cloned().expect("the MCP client's call reached the server");
        assert_eq!((name.as_str(), meta), ("walk", None), "an MCP caller's call carries no _meta at all");
        client.cancel().await.unwrap();
        let view = |hub: &crate::tools::Hub| hub.views(&data).unwrap().into_iter().find(|v| v.id == id).unwrap();
        assert_eq!(view(&hub).hook_issue, None);
        assert!(view(&hub).hook_linked, "a matching protocol says the steps are reported");
        let told = universe.called(INFO);
        assert!(!told.is_empty() && told.iter().all(|args| *args == json!({ "protocol": crate::tools::hook::PROTOCOL })), "hook_info carries BlackShard's own protocol: {told:?}");
        *universe.protocol.lock().unwrap() = json!(2);
        hub.set_hook(&data, &id, false).await.unwrap();
        hub.set_hook(&data, &id, true).await.unwrap();
        assert_eq!(view(&hub).hook_issue, Some(crate::t!("core.tools.hook.protocol_other", found = 2, wanted = crate::tools::hook::PROTOCOL)), "a wrong major version is shown on the card");
        assert!(!view(&hub).hook_linked, "a wrong protocol is not reported as linked");
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Sürüm", 1).unwrap().id;
        let _turn = s.t.state().chat.begin(&session, &s.profile()).unwrap();
        let before = universe.hooked();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Sürümsüz" })).await;
        drop(job);
        tokio::time::sleep(Duration::from_millis(400)).await;
        assert_eq!(universe.hooked(), before, "with the wrong protocol hooks stay off");
        let missing = Universe::new();
        *missing.only.lock().unwrap() = Some(vec![JOB_START, TOOL_START, TOOL_END, JOB_END]);
        let (other, other_id, _, _) = connect_universe(&s.t, "Dunya", missing, true).await;
        let other_view = hub.views(&data).unwrap().into_iter().find(|v| v.id == other_id).unwrap();
        assert_eq!(other_view.hook_issue, Some(crate::t!("core.tools.hook.protocol_missing", wanted = crate::tools::hook::PROTOCOL)), "a server without hook_info is shown as such");
        assert!(other.called(JOB_START).is_empty());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_api_jobs_own_events_carry_the_key_its_person_and_source_and_an_old_trigger_falls_back_to_the_persons_name() {
        let s = Served::new("surface-hook-api-owner").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        api_engine(&data);
        let key = s.key_id();
        let ayse = crate::people::create(&data.conn().unwrap(), &crate::people::PersonInput { name: "Ayşe Kaya".into(), ..Default::default() }, "manual", 1).unwrap();
        crate::serve::store::set_key_person(&data.conn().unwrap(), &key, Some(&ayse)).unwrap();
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("a1", "task_create", json!({ "title": "API işi" })), MockModel::text(&["Tamam"]), MockModel::text(&["Eski tetik çalıştı"])], "Başlık").await;
        let answer = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "metadata": { "sahne": "çarşı" }, "messages": [{ "role": "user", "content": "Başla" }] })).send().await.unwrap();
        assert_eq!(answer.status(), 200);
        let ended = until("the API job ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["source"] == "api")).await;
        let job = ended["job"]["id"].clone();
        let own: Vec<Value> = universe.calls.lock().unwrap().iter().filter(|(n, v, _)| n != INFO && v["job"]["id"] == job).map(|(_, v, _)| v.clone()).collect();
        assert!(own.len() >= 4, "job start, tool start, tool end and job end: {own:?}");
        for event in &own {
            let owner = &event["job"]["owner"];
            assert_eq!((event["job"]["source"].as_str(), owner["type"].as_str(), owner["key_id"].as_str(), owner["person_id"].as_str(), event["job"]["metadata"]["sahne"].as_str()), (Some("api"), Some("key"), Some(key.as_str()), Some(ayse.as_str()), Some("çarşı")), "{event}");
        }
        let old = crate::agent::triggers::create(&data.conn().unwrap(), &crate::agent::triggers::NewTrigger { name: "Eski", kind: "cron", spec: json!({ "cron": "0 9 * * *" }), prompt: "Bak", speaker: Some("Mehmet") }, 1).unwrap();
        crate::agent::triggers::fire(s.t.handle(), &s.t.state(), &data, &old.id, None, "manual", None).await;
        let fired = until("the old trigger's job starts", || universe.called(JOB_START).into_iter().find(|j| j["job"]["source"] == "trigger")).await;
        assert_eq!((fired["job"]["owner"]["type"].as_str(), fired["job"]["owner"]["name"].as_str(), fired["job"]["owner"].get("key_id")), (Some("person"), Some("Mehmet"), None), "a trigger row with no key falls back to the person's name: {fired}");
        assert_eq!(fired["job"]["trigger"]["id"], old.id.as_str());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_approval_is_told_waiting_then_allowed_denied_or_cancelled_with_its_job() {
        let t = TestApp::new("surface-hook-approvals");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Onay", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let job_id = universe.called(JOB_START).pop().unwrap()["job"]["id"].clone();
        for (ending, wanted) in [("once", "allowed"), ("cancel", "cancelled"), ("deny", "denied")] {
            let cancel = tokio_util::sync::CancellationToken::new();
            let asking = {
                let (hub, handle, session, cancel) = (hub.clone(), t.handle().clone(), session.clone(), cancel.clone());
                tokio::spawn(async move { hub.approvals().ask(Some(&handle), crate::tools::approval::Asking { session: &session, scope: crate::tools::approval::Scope::Shell, tool: "shell_run", detail: "ls", cwd: None, agent: None, suggestion: None, remote: false, job: Some(crate::tools::running::chat_scope(&session)) }, Some(cancel)).await })
            };
            until("the approval waits", || (!hub.approvals().pending().is_empty()).then_some(())).await;
            let id = hub.approvals().pending()[0].id.clone();
            match ending {
                "once" => assert!(hub.approvals().decide(&id, crate::tools::approval::Choice::Once)),
                "deny" => assert!(hub.approvals().decide(&id, crate::tools::approval::Choice::Deny)),
                _ => cancel.cancel(),
            }
            asking.await.unwrap();
            hub.approvals().forget(&session);
            let told = until("both states are told", || {
                let states: Vec<Value> = universe.called(APPROVAL);
                (states.len() >= 2).then_some(states)
            })
            .await;
            let states: Vec<&str> = told.iter().filter_map(|a| a["state"].as_str()).collect();
            assert_eq!(states, ["waiting", wanted], "{ending}");
            assert!(told.iter().all(|a| a["job"]["id"] == job_id && a["tool"]["name"] == "shell_run"), "{told:?}");
            universe.calls.lock().unwrap().retain(|(n, _, _)| n != APPROVAL);
        }
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_held_hook_with_server_pings_is_not_a_drop_and_the_tool_server_sends_its_headers_before_a_held_result() {
        let config = crate::tools::server::http_config();
        assert!(!config.json_response, "tool results come over SSE");
        assert_eq!(config.sse_keep_alive, Some(Duration::from_secs(crate::rules::LOCAL.serve_keep_alive_seconds as u64)), "with keep-alive events from the rules");
        let t = TestApp::new("surface-hook-pings");
        let data = t.data();
        let pinging = Universe::new();
        *pinging.pings.lock().unwrap() = Some(Duration::from_millis(300));
        let (universe, id, hub, _) = connect_universe(&t, "Evren", pinging, true).await;
        let link = hub.hook_link(&id).unwrap();
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Canlı", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        *universe.delay.lock().unwrap() = Duration::from_secs(3);
        *universe.answer.lock().unwrap() = json!({ "decision": "deny", "reason": "Bekledim ve hayır dedim." });
        let url = hub.endpoint(&data, &session).await.unwrap().expect("the engine's tools address");
        let http = reqwest::Client::new();
        let post = |body: Value, session_id: Option<String>| {
            let mut request = http.post(&url).header("accept", "application/json, text/event-stream").json(&body);
            if let Some(id) = session_id {
                request = request.header("mcp-session-id", id);
            }
            request.send()
        };
        let hello = post(json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "motor", "version": "1" } } }), None).await.unwrap();
        let mcp_session = hello.headers().get("mcp-session-id").and_then(|v| v.to_str().ok()).map(str::to_string);
        let _ = hello.text().await;
        let _ = post(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }), mcp_session.clone()).await.unwrap().text().await;
        let asked = std::time::Instant::now();
        let mut held = tokio::time::timeout(Duration::from_secs(2), post(json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": "task_create", "arguments": { "title": "Bekleyen" } } }), mcp_session.clone())).await.expect("the headers arrive while the hook still holds").unwrap();
        assert!(asked.elapsed() < Duration::from_secs(2) && held.status() == 200, "{:?}", held.status());
        assert!(held.headers().get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|c| c.starts_with("text/event-stream")), "{:?}", held.headers());
        let (body, _) = sse_lines(&mut held, "Bekledim ve hayır dedim.", Duration::from_secs(20)).await;
        assert!(asked.elapsed() >= Duration::from_secs(3) && body.contains("Bekledim ve hayır dedim."), "the held answer decides, after the hold: {body}");
        assert!(Arc::ptr_eq(&hub.hook_link(&id).unwrap(), &link), "a slow answer with pings is not a drop: the hook connection was never rebuilt");
        assert_eq!(tasks(&data), 0);
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn quitting_the_app_during_a_held_tool_tells_the_universe_before_it_drains() {
        let t = TestApp::new("surface-hook-quit");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Çıkış", 1).unwrap().id;
        let turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        *universe.hold.lock().unwrap() = true;
        let held = {
            let (hub, data, session) = (hub.clone(), Arc::clone(&data), session.clone());
            tokio::spawn(async move { hub.call(&data, &crate::agent::Caller::Chat(session), "task_create", json!({ "title": "Yarım" })).await })
        };
        let asked = until("the hold starts", || universe.called(TOOL_START).first().cloned()).await;
        let handle = t.handle().clone();
        let quitting = std::time::Instant::now();
        tokio::task::spawn_blocking(move || tauri::Manager::state::<crate::state::AppState>(&handle).shut_down()).await.unwrap();
        assert!(quitting.elapsed() < crate::tools::hook::drain_time() + Duration::from_secs(5), "quitting waits at most the drain time: {:?}", quitting.elapsed());
        let told = order(&universe);
        let tool = told.iter().position(|(n, v)| n == TOOL_END && v["tool"]["call_id"] == asked["tool"]["call_id"] && v["tool"]["status"] == "cancelled");
        let finished = told.iter().position(|(n, v)| n == JOB_END && v["job"]["id"] == asked["job"]["id"] && v["status"] == "stopped");
        assert!(tool.is_some() && finished.is_some() && tool < finished, "the universe heard the cancelled tool and the stopped job before quitting finished: {told:?}");
        assert_eq!(held.await.unwrap().is_error, Some(true));
        universe.release();
        drop((job, turn));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_tool_call_reads_the_server_list_once() {
        let t = TestApp::new("surface-hook-reads");
        let data = t.data();
        let (_universe, _, hub) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Okuma", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        let chat = crate::agent::Caller::Chat(session.clone());
        for name in ["evren__walk", "task_list"] {
            let before = crate::tools::registry::reads(&t.profile);
            hub.call(&data, &chat, name, json!({})).await;
            assert_eq!(crate::tools::registry::reads(&t.profile) - before, 1, "{name}: one read of the server list per call");
        }
        drop(job);
    }

    async fn hooked_chat(t: &TestApp) -> (String, Option<crate::tools::hook::JobGuard>, crate::chat::TurnGuard) {
        let data = t.data();
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Sohbet", 1).unwrap().id;
        let turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        (session, job, turn)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_tool_end_answered_after_a_minute_never_delays_the_next_tools_start() {
        let t = TestApp::new("surface-hook-slow-end");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let (session, job, _turn) = hooked_chat(&t).await;
        let chat = crate::agent::Caller::Chat(session.clone());
        *universe.end_delay.lock().unwrap() = Duration::from_secs(60);
        assert_ne!(hub.call(&data, &chat, "task_create", json!({ "title": "Bir" })).await.is_error, Some(true));
        until("the first tool_end is being answered, slowly", || universe.called(TOOL_END).first().cloned()).await;
        let started = std::time::Instant::now();
        let second = tokio::time::timeout(Duration::from_secs(10), hub.call(&data, &chat, "task_create", json!({ "title": "İki" }))).await.expect("the next tool never waits behind a slow tool_end");
        assert_ne!(second.is_error, Some(true), "{second:?}");
        assert!(started.elapsed() < Duration::from_secs(5), "the next tool's start went out at once: {:?}", started.elapsed());
        assert!(universe.called(TOOL_START).iter().any(|c| c["tool"]["input"]["title"] == "İki"), "and it was asked before running");
        assert_eq!(tasks(&data), 2);
        assert_eq!(universe.called(TOOL_END).len(), 1, "the second tool_end stays queued behind the first");
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn two_tools_called_at_once_are_held_and_let_run_independently() {
        let t = TestApp::new("surface-hook-parallel");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let (session, job, _turn) = hooked_chat(&t).await;
        let chat = crate::agent::Caller::Chat(session.clone());
        let made = |title: &str| data.conn().unwrap().query_row("SELECT COUNT(*) FROM agent_tasks WHERE title = ?1", [title], |r| r.get::<_, i64>(0)).unwrap();
        universe.gate("Sol");
        universe.gate("Sağ");
        let call = |title: &'static str| {
            let (hub, data, chat) = (hub.clone(), Arc::clone(&data), chat.clone());
            tokio::spawn(async move { hub.call(&data, &chat, "task_create", json!({ "title": title })).await })
        };
        let left = call("Sol");
        until("the first tool is held", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["input"]["title"] == "Sol")).await;
        let right = call("Sağ");
        until("the second tool is asked while the first is still held", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["input"]["title"] == "Sağ")).await;
        universe.let_run("Sağ");
        let ran = tokio::time::timeout(Duration::from_secs(10), right).await.expect("the second tool runs while the first is still held").unwrap();
        assert_ne!(ran.is_error, Some(true), "{ran:?}");
        assert_eq!((made("Sağ"), made("Sol")), (1, 0), "only the released tool ran");
        assert!(!left.is_finished(), "the first tool is still held");
        universe.let_run("Sol");
        assert_ne!(tokio::time::timeout(Duration::from_secs(10), left).await.expect("the first tool runs once let").unwrap().is_error, Some(true));
        assert_eq!(made("Sol"), 1);
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn queued_events_keep_their_order_under_retries_while_the_next_tool_start_goes_ahead() {
        let t = TestApp::new("surface-hook-lane-order");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let (session, job, _turn) = hooked_chat(&t).await;
        let chat = crate::agent::Caller::Chat(session.clone());
        *universe.flaky.lock().unwrap() = 1;
        *universe.fail_delay.lock().unwrap() = Duration::from_millis(1500);
        hub.call(&data, &chat, "task_create", json!({ "title": "Bir" })).await;
        until("the first tool_end is in flight", || universe.called(TOOL_END).first().cloned()).await;
        assert_ne!(tokio::time::timeout(Duration::from_secs(5), hub.call(&data, &chat, "task_create", json!({ "title": "İki" }))).await.expect("a failing tool_end never holds the next tool").is_error, Some(true));
        let asking = {
            let (hub, handle, session) = (hub.clone(), t.handle().clone(), session.clone());
            tokio::spawn(async move { hub.approvals().ask(Some(&handle), crate::tools::approval::Asking { session: &session, scope: crate::tools::approval::Scope::Shell, tool: "shell_run", detail: "ls", cwd: None, agent: None, suggestion: None, remote: false, job: Some(crate::tools::running::chat_scope(&session)) }, None).await })
        };
        until("the approval waits", || (!hub.approvals().pending().is_empty()).then_some(())).await;
        assert!(hub.approvals().decide(&hub.approvals().pending()[0].id, crate::tools::approval::Choice::Once));
        asking.await.unwrap();
        job.unwrap().finish("son", crate::chat::engine::End::Completed, None).await;
        until("the job end arrives", || universe.called(JOB_END).first().cloned()).await;
        let told: Vec<(String, Value)> = order(&universe).into_iter().filter(|(n, _)| n != INFO && n != "walk").collect();
        let titles: std::collections::HashMap<String, String> = told.iter().filter(|(n, _)| n == TOOL_START).map(|(_, v)| (v["tool"]["call_id"].to_string(), v["tool"]["input"]["title"].as_str().unwrap_or("").to_string())).collect();
        let names: Vec<String> = told.iter().map(|(n, v)| format!("{n} {}{}", titles.get(&v["tool"]["call_id"].to_string()).filter(|_| n != APPROVAL).cloned().unwrap_or_default(), v["state"].as_str().unwrap_or(""))).collect();
        let first_start = told.iter().find(|(n, v)| n == TOOL_START && v["tool"]["input"]["title"] == "Bir").map(|(_, v)| v["tool"]["call_id"].clone()).unwrap();
        let ends_of_first: Vec<usize> = told.iter().enumerate().filter(|(_, (n, v))| n == TOOL_END && v["tool"]["call_id"] == first_start).map(|(i, _)| i).collect();
        assert_eq!(ends_of_first.len(), 2, "the failed tool_end was sent again: {names:?}");
        assert_eq!(told[ends_of_first[0]].1["event_id"], told[ends_of_first[1]].1["event_id"], "with the same event_id");
        let second_start = told.iter().position(|(n, v)| n == TOOL_START && v["tool"]["input"]["title"] == "İki").unwrap();
        assert!(second_start < ends_of_first[1], "the next tool_start went ahead of the previous tool's failing tool_end: {names:?}");
        let queued: Vec<usize> = told.iter().enumerate().filter(|(i, (n, _))| *i > second_start && n != TOOL_START).map(|(i, _)| i).collect();
        let kinds: Vec<String> = queued.iter().map(|i| names[*i].clone()).collect();
        assert_eq!(kinds, [format!("{TOOL_END} Bir"), format!("{TOOL_END} İki"), format!("{APPROVAL} waiting"), format!("{APPROVAL} allowed"), format!("{JOB_END} ")], "every queued event kept its order behind the retry: {names:?}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_hook_link_that_cannot_connect_is_retried_in_the_background_shown_on_the_card_and_tools_run_meanwhile() {
        let t = TestApp::new("surface-hook-link-down");
        let data = t.data();
        let (universe, id, hub, _) = connect_universe(&t, "Evren", Universe::new(), false).await;
        universe.refuse.store(true, std::sync::atomic::Ordering::SeqCst);
        hub.set_hook(&data, &id, true).await.unwrap();
        assert!(hub.hook_link(&id).is_none(), "the hook connection could not be made");
        let card = || hub.views(&data).unwrap().into_iter().find(|v| v.id == id).unwrap();
        let down = card();
        assert_eq!((down.state, down.hook), (crate::tools::State::Ready, true), "the server's own tools stay ready");
        assert_eq!(down.hook_issue.as_deref(), Some(crate::t!("core.tools.hook.link_down").as_str()), "the card says step reporting is down");
        let texts: Vec<String> = crate::i18n::Lang::ALL.iter().map(|lang| crate::i18n::tf_in(*lang, "core.tools.hook.link_down", &[])).collect();
        assert!(texts.iter().all(|t| !t.is_empty() && t != "core.tools.hook.link_down") && texts[0] != texts[1], "the card says it in Turkish and English: {texts:?}");
        let (session, job, _turn) = hooked_chat(&t).await;
        let ran = hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Bağlantısız" })).await;
        assert_ne!(ran.is_error, Some(true), "{ran:?}");
        assert_eq!(tasks(&data), 1, "with the hook connection down the tool runs, as if the server were gone");
        assert_eq!(universe.hooked(), 0, "and nothing is sent: {:?}", order(&universe));
        drop(job);
        universe.refuse.store(false, std::sync::atomic::Ordering::SeqCst);
        until("the hook connection is made again in the background", || hub.hook_link(&id).map(|_| ())).await;
        until("the card no longer says so", || card().hook_issue.is_none().then_some(())).await;
        let (session, job, _turn) = hooked_chat(&t).await;
        assert!(universe.called(JOB_START).iter().any(|j| j["job"]["conversation_id"] == session.as_str()), "a job that starts once the link is back is hooked");
        hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Bağlı" })).await;
        assert!(universe.called(TOOL_START).iter().any(|c| c["tool"]["input"]["title"] == "Bağlı"));
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_main_connection_and_the_hook_link_drop_alone_and_ready_never_waits_for_the_link() {
        let t = TestApp::new("surface-hook-link-alone");
        let data = t.data();
        let (universe, id, hub) = universe_for(&t).await;
        let main = hub.remote_for_test(&id).unwrap();
        let link = hub.hook_link(&id).unwrap();
        hub.reconnect(&data, &id).unwrap();
        let fresh = until("the main connection is made again", || hub.remote_for_test(&id).filter(|r| !Arc::ptr_eq(r, &main) && r.alive())).await;
        assert!(hub.hook_link(&id).is_some_and(|l| Arc::ptr_eq(&l, &link) && l.alive()), "dropping the main connection keeps a healthy hook link");
        let (session, job, _turn) = hooked_chat(&t).await;
        *universe.flaky.lock().unwrap() = 1;
        hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Kırılan" })).await;
        until("the hook link is rebuilt", || hub.hook_link(&id).filter(|l| !Arc::ptr_eq(l, &link)).map(|_| ())).await;
        assert!(hub.remote_for_test(&id).is_some_and(|r| Arc::ptr_eq(&r, &fresh) && r.alive()), "dropping the hook link keeps a healthy main connection");
        drop(job);
        *universe.info_delay.lock().unwrap() = Duration::from_secs(4);
        hub.set_enabled(&data, &id, false).unwrap();
        assert!(hub.hook_link(&id).is_none() && hub.remote_for_test(&id).is_none(), "turning the server off drops both");
        let enabled = std::time::Instant::now();
        hub.set_enabled(&data, &id, true).unwrap();
        until("the server is ready", || (hub.views(&data).unwrap().into_iter().find(|v| v.id == id).unwrap().state == crate::tools::State::Ready).then_some(())).await;
        assert!(enabled.elapsed() < Duration::from_secs(3), "Ready does not wait for the hook link: {:?}", enabled.elapsed());
        assert!(hub.hook_link(&id).is_none(), "the hook link is still being made in the background");
        until("the hook link follows", || hub.hook_link(&id).map(|_| ())).await;
        assert!(hub.remote_for_test(&id).is_some_and(|r| r.alive()));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_revoked_key_ends_its_conversation_stream_and_its_waiting_request_at_once() {
        let s = Served::new("surface-revoke-talk").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        api_engine(&data);
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("v1", "task_create", json!({ "title": "Bekle" })), MockModel::tool("v2", "task_create", json!({ "title": "Bekle" })), MockModel::text(&["Bir"]), MockModel::text(&["İki"])], "Başlık").await;
        *universe.hold.lock().unwrap() = true;
        let mut stream = s.http.post(format!("{}/v1/conversations", s.base)).bearer_auth(&s.secret).json(&json!({ "text": "Akış", "stream": true })).send().await.unwrap();
        assert_eq!(stream.status(), 200);
        until("the streamed turn is held", || (!universe.called(TOOL_START).is_empty()).then_some(())).await;
        let waiting = {
            let (http, base, secret) = (s.http.clone(), s.base.clone(), s.secret.clone());
            tokio::spawn(async move {
                let response = http.post(format!("{base}/v1/conversations")).bearer_auth(&secret).json(&json!({ "text": "Bekleyiş" })).send().await.unwrap();
                (response.status().as_u16(), response.text().await.unwrap_or_default())
            })
        };
        until("the waiting turn is held", || (universe.called(TOOL_START).len() >= 2).then_some(())).await;
        let (before, _) = sse_lines(&mut stream, "", Duration::from_millis(300)).await;
        assert!(before.contains("event: sent"), "{before}");
        let revoked = std::time::Instant::now();
        crate::serve::store::revoke_key(&data.conn().unwrap(), &s.key_id()).unwrap();
        let (after, ended) = sse_lines(&mut stream, "", Duration::from_secs(10)).await;
        assert!(ended && revoked.elapsed() < Duration::from_secs(5), "the conversation stream of a revoked key ends at once: {:?}", revoked.elapsed());
        assert!(after.contains("event: error") && after.contains("invalid_api_key") && !after.contains("event: done"), "{after}");
        let (status, body) = tokio::time::timeout(Duration::from_secs(10), waiting).await.expect("the waiting request answers at once").unwrap();
        assert_eq!(status, 401, "{body}");
        assert!(revoked.elapsed() < Duration::from_secs(5), "{:?}", revoked.elapsed());
        universe.release();
        until("the turns themselves go on and end", || (universe.called(JOB_END).len() >= 2).then_some(())).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn leaving_a_conversation_stream_frees_its_activity_and_feed_subscription_at_once_and_the_turn_goes_on() {
        let s = Served::new("surface-talk-leave").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        api_engine(&data);
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("l1", "task_create", json!({ "title": "Ayrılan" })), MockModel::text(&["Bitti"])], "Başlık").await;
        *universe.hold.lock().unwrap() = true;
        let feed = crate::serve::feed::of(&s.profile());
        let listening = feed.listeners();
        let stream = s.http.post(format!("{}/v1/conversations", s.base)).bearer_auth(&s.secret).json(&json!({ "text": "Bekle", "stream": true })).send().await.unwrap();
        assert_eq!(stream.status(), 200);
        let held = until("the turn is held", || universe.called(TOOL_START).first().cloned()).await;
        let session = held["job"]["conversation_id"].as_str().unwrap().to_string();
        assert_eq!((crate::serve::active_for_test(&s.profile()), feed.listeners()), (1, listening + 1), "the open stream counts as one request and listens to the feed");
        let left = std::time::Instant::now();
        drop(stream);
        until("the stream's request and listener are let go", || (crate::serve::active_for_test(&s.profile()) == 0 && feed.listeners() == listening).then_some(())).await;
        assert!(left.elapsed() < Duration::from_secs(3), "at once: {:?}", left.elapsed());
        assert!(s.t.state().chat.is_running(&session), "the turn itself keeps running");
        universe.release();
        until("the turn ends on its own", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == held["job"]["id"] && j["status"] == "done")).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_owners_key_sees_approval_and_question_changes_that_belong_to_no_conversation() {
        let s = Served::new("surface-owner-changes").await;
        let data = s.t.data();
        let bound = crate::serve::store::create_key(&data.conn().unwrap(), "Ayşe'nin", crate::serve::store::KeyLimits { rate_limit: None, expires_at: None }, 1).unwrap();
        crate::serve::store::set_key_speaker(&data.conn().unwrap(), &bound.key.id, Some("Ayşe")).unwrap();
        crate::alerts::emit_for(s.t.handle(), &s.profile(), crate::tools::approval::EVENT, json!({ "id": "onay-1", "status": "pending", "sessionId": null, "tool": "shell_run" }));
        crate::alerts::emit_for(s.t.handle(), &s.profile(), crate::tools::question::EVENT, json!({ "id": "soru-1", "status": "pending", "sessionId": null }));
        until("both changes are in the feed", || {
            let items = fed(&s.profile(), None);
            let changed = |r: &str| items.iter().any(|i| i.kind == "resource.changed" && i.data["resource"] == r && i.conversation.is_none());
            (changed("approvals") && changed("questions")).then_some(())
        })
        .await;
        let resources = |page: &Value| page["events"].as_array().unwrap().iter().filter(|e| e["kind"] == "resource.changed").filter_map(|e| e["data"]["resource"].as_str().map(str::to_string)).collect::<Vec<_>>();
        let (_, mine) = s.get("/v1/events?kinds=resource").await;
        let owner_saw = resources(&mine);
        assert!(owner_saw.iter().any(|r| r == "approvals") && owner_saw.iter().any(|r| r == "questions"), "the owner's key hears of approvals and questions outside any conversation: {owner_saw:?}");
        let (_, theirs) = s.get_as(&bound.secret, "/v1/events?kinds=resource").await;
        let bound_saw = resources(&theirs);
        assert!(!bound_saw.iter().any(|r| r == "approvals" || r == "questions"), "a key that belongs to someone still does not: {bound_saw:?}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_approval_in_an_app_chat_with_no_running_job_sends_no_hook_and_makes_no_job() {
        let t = TestApp::new("surface-hook-approval-nojob");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Onay", 1).unwrap().id;
        let _turn = t.state().chat.begin(&session, &t.profile).unwrap();
        let scope = crate::tools::running::chat_scope(&session);
        for job in [Some(scope.clone()), None] {
            let asking = {
                let (hub, handle, session, job) = (hub.clone(), t.handle().clone(), session.clone(), job.clone());
                tokio::spawn(async move { hub.approvals().ask(Some(&handle), crate::tools::approval::Asking { session: &session, scope: crate::tools::approval::Scope::Shell, tool: "shell_run", detail: "ls", cwd: None, agent: None, suggestion: None, remote: false, job }, None).await })
            };
            until("the approval waits", || (!hub.approvals().pending().is_empty()).then_some(())).await;
            assert!(hub.approvals().decide(&hub.approvals().pending()[0].id, crate::tools::approval::Choice::Once));
            asking.await.unwrap();
            hub.approvals().forget(&session);
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(universe.hooked(), 0, "no approval hook and no job start: {:?}", order(&universe));
        assert!(crate::tools::hook::job_of(&scope).is_none(), "an approval never makes a job");
        assert!(crate::tools::hook::origin(&data, &crate::agent::Caller::Chat(session.clone())).job.is_none());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn stopping_a_turn_that_waits_to_take_its_api_slot_back_after_a_hold_ends_it_at_once() {
        let t = TestApp::new("surface-slot-stop");
        let slots = crate::serve::slots::Slots::new(1);
        let (base, secret) = crate::serve::serve_for_test_with(t.handle().clone(), &t.data(), Arc::clone(&slots)).await;
        let s = Served { t, base, secret, http: reqwest::Client::new() };
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        api_engine(&data);
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("y1", "task_create", json!({ "title": "Sırada" })), MockModel::text(&["Hiç gelmemeli"])], "Başlık").await;
        let own = crate::serve::slots::Slots::new(1);
        let lease = crate::serve::slots::Lease::take(&own, "evren-anahtari").await.unwrap();
        let cell = crate::agent::SpeakerCell::new(None, false);
        cell.set_lease(Some(Arc::clone(&lease)));
        cell.set_job(Some("api:durdur".into()));
        let token = tokio_util::sync::CancellationToken::new();
        let _run = crate::tools::running::Run::new(&s.profile(), "api:durdur".into(), token.clone());
        let (_, direct) = crate::tools::hook::begin(&data, crate::tools::hook::Begin { scope: "api:durdur".into(), source: "api", key: None, conversation: None, metadata: None, trigger: None, helper: None, owner: None, run: None }).await;
        universe.gate("Doğrudan");
        let hub = s.t.state().tools_for(&s.profile()).unwrap();
        let waiting = {
            let (hub, data, caller) = (hub.clone(), Arc::clone(&data), crate::agent::Caller::Api(cell));
            tokio::spawn(async move { hub.call(&data, &caller, crate::agent::conversation::SENT, json!({ "title": "Doğrudan" })).await })
        };
        let asked = until("the direct call is held", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["input"]["title"] == "Doğrudan")).await;
        let taken = tokio::time::timeout(Duration::from_secs(5), crate::serve::slots::Lease::take(&own, "baska")).await.expect("the held call gave its slot back").unwrap();
        universe.let_run("Doğrudan");
        tokio::time::sleep(Duration::from_millis(600)).await;
        assert!(!waiting.is_finished(), "after run the call waits to take its slot back");
        let stopped = std::time::Instant::now();
        token.cancel();
        let cut = tokio::time::timeout(Duration::from_secs(3), waiting).await.expect("stopping the job ends a call that waits for its slot at once").unwrap();
        assert!(cut.is_error == Some(true) && cut.content[0].as_text().is_some_and(|t| t.text == crate::t!("core.chat.stopped")) && stopped.elapsed() < Duration::from_secs(2), "the call ends as stopped without running: {cut:?} {:?}", stopped.elapsed());
        let end = until("the cut call is told cancelled", || universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == asked["tool"]["call_id"])).await;
        assert_eq!(end["tool"]["status"], "cancelled");
        drop((taken, direct));
        *universe.hold.lock().unwrap() = true;
        let (status, body) = s.post("/v1/conversations", json!({ "text": "Bekle", "wait": false })).await;
        assert_eq!(status, 202, "{body}");
        let conversation = serde_json::from_str::<Value>(&body).unwrap()["conversation"].as_str().unwrap().to_string();
        let held = until("the tool is held", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["input"]["title"] == "Sırada")).await;
        let other = tokio::time::timeout(Duration::from_secs(5), crate::serve::slots::Lease::take(&slots, "baska")).await.expect("the held turn gave its slot back").unwrap();
        universe.release();
        tokio::time::sleep(Duration::from_millis(600)).await;
        assert!(s.t.state().chat.is_running(&conversation), "the turn now waits for its slot");
        assert_eq!(tasks(&data), 0, "and the tool has not run");
        let stopped = std::time::Instant::now();
        let (status, body) = s.post(&format!("/v1/conversations/{conversation}/stop"), json!({})).await;
        assert_eq!(status, 200, "{body}");
        until("the turn ends", || (!s.t.state().chat.is_running(&conversation)).then_some(())).await;
        assert!(stopped.elapsed() < Duration::from_secs(3), "the stop ends the waiting turn at once: {:?}", stopped.elapsed());
        let end = until("the tool is told it was cut off", || universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == held["tool"]["call_id"])).await;
        assert_eq!(end["tool"]["status"], "cancelled");
        let finished = until("the job ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == held["job"]["id"])).await;
        assert_eq!(finished["status"], "stopped", "{finished}");
        assert_eq!(tasks(&data), 0, "the tool never ran");
        drop(other);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_chat_send_turn_its_helpers_and_their_report_back_send_no_hook_events_and_rest_helpers_have_the_api_job_as_parent() {
        let s = Served::new("surface-quiet-helpers").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        api_engine(&data);
        let _model = MockModel::start(
            &s.profile(),
            vec![
                MockModel::tool("m1", crate::agent::subagents::RUN, json!({ "tasks": [{ "title": "Liman", "prompt": "Limana bak" }], "background": true })),
                MockModel::tool("m2", "task_create", json!({ "title": "Sessiz iş" })),
                MockModel::tool("m3", "task_create", json!({ "title": "Sessiz iş" })),
                MockModel::text(&["Tamam"]),
                MockModel::text(&["Tamam"]),
                MockModel::text(&["Raporu okudum."]),
                MockModel::tool("r1", crate::agent::subagents::RUN, json!({ "tasks": [{ "title": "Rıhtım", "prompt": "Rıhtıma bak" }], "background": false })),
                MockModel::text(&["Rapor: rıhtım sakin."]),
                MockModel::text(&["REST cevabı"]),
            ],
            "Başlık",
        )
        .await;
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        let sent = call(&client, crate::serve::live::SEND, json!({ "text": "Yardımcı başlat", "wait": 60 }), None).await;
        let session = sent["conversation"].as_str().unwrap_or_else(|| panic!("{sent}")).to_string();
        let reported = until("the helper's report-back turn has answered", || {
            let messages = crate::chat::store::messages(&data.conn().unwrap(), &session).unwrap();
            let answers = messages.iter().filter(|m| m.role == "assistant" && m.status != "streaming").count();
            (answers >= 2 && !s.t.state().chat.is_running(&session)).then_some(messages)
        })
        .await;
        assert!(reported.iter().any(|m| m.role == "user" && m.content.pointer("/origin/kind").and_then(Value::as_str) == Some("helpers")), "the report came back as a turn");
        let source: Option<String> = data.conn().unwrap().query_row("SELECT origin_source FROM agent_helper_runs WHERE session_id = ?1", [&session], |r| r.get(0)).unwrap();
        assert_eq!(source.as_deref(), Some(crate::tools::hook::MCP_SOURCE), "the helper knows it came from an MCP turn");
        assert!(tasks(&data) >= 2, "the helper and the turn did their work");
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(universe.hooked(), 0, "a chat_send turn, its helper and the helper's report-back send no hook events at all: {:?}", order(&universe));
        let (status, body) = s.post("/v1/conversations", json!({ "text": "Yardımcı başlat" })).await;
        assert_eq!(status, 200, "{body}");
        let api = until("the REST turn's job", || universe.called(JOB_START).into_iter().find(|j| j["job"]["source"] == "api")).await;
        let helper = until("the REST helper's job", || universe.called(JOB_START).into_iter().find(|j| j["job"]["source"] == "helper")).await;
        assert_eq!(helper["job"]["helper"]["parent_job_id"], api["job"]["id"], "a helper started over REST has the API job as its parent: {helper}");
        assert_eq!((helper["job"]["owner"]["type"].as_str(), helper["job"]["owner"]["key_id"].as_str()), (Some("key"), Some(s.key_id().as_str())), "{helper}");
        client.cancel().await.unwrap();
    }

    #[derive(Clone)]
    struct Issuer {
        access: Arc<Mutex<String>>,
        refresh: Arc<Mutex<String>>,
        refreshed: Arc<std::sync::atomic::AtomicUsize>,
        rejected: Arc<std::sync::atomic::AtomicUsize>,
    }

    impl Issuer {
        fn new() -> Self {
            Self { access: Arc::new(Mutex::new("eski-erisim".into())), refresh: Arc::new(Mutex::new("yenileme-0".into())), refreshed: Arc::default(), rejected: Arc::default() }
        }

        fn json(status: axum::http::StatusCode, body: Value) -> axum::response::Response {
            axum::response::IntoResponse::into_response((status, [(axum::http::header::CONTENT_TYPE, "application/json")], body.to_string()))
        }

        async fn token(&self, body: &[u8]) -> axum::response::Response {
            let form: std::collections::HashMap<String, String> = String::from_utf8_lossy(body).split('&').filter_map(|p| p.split_once('=')).map(|(k, v)| (k.to_string(), v.to_string())).collect();
            let fresh = {
                let mut current = self.refresh.lock().unwrap();
                let matches = form.get("grant_type").map(String::as_str) == Some("refresh_token") && form.get("refresh_token") == Some(&*current) && !current.is_empty();
                if matches {
                    current.clear();
                }
                matches
            };
            if !fresh {
                self.rejected.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                return Self::json(axum::http::StatusCode::BAD_REQUEST, json!({ "error": "invalid_grant" }));
            }
            tokio::time::sleep(Duration::from_millis(400)).await;
            let n = self.refreshed.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
            let (access, refresh) = (format!("erisim-{n}"), format!("yenileme-{n}"));
            *self.access.lock().unwrap() = access.clone();
            *self.refresh.lock().unwrap() = refresh.clone();
            Self::json(axum::http::StatusCode::OK, json!({ "access_token": access, "token_type": "Bearer", "expires_in": 3, "refresh_token": refresh }))
        }
    }

    async fn serve_signed_in(universe: &Universe, issuer: &Issuer, listener: tokio::net::TcpListener) {
        use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
        use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
        let base = format!("http://{}", listener.local_addr().unwrap());
        let served = universe.clone();
        let service = StreamableHttpService::new(move || Ok(served.clone()), Arc::new(LocalSessionManager::default()), StreamableHttpServerConfig::default().with_cancellation_token(universe.off.clone()));
        let guard = issuer.clone();
        let metadata = json!({ "issuer": base, "authorization_endpoint": format!("{base}/authorize"), "token_endpoint": format!("{base}/token"), "registration_endpoint": format!("{base}/register"), "response_types_supported": ["code"], "grant_types_supported": ["authorization_code", "refresh_token"], "code_challenge_methods_supported": ["S256"], "token_endpoint_auth_methods_supported": ["none"] });
        let tokens = issuer.clone();
        let router = axum::Router::new()
            .route_service("/mcp", service)
            .layer(axum::middleware::from_fn(move |request: axum::extract::Request, next: axum::middleware::Next| {
                let guard = guard.clone();
                async move {
                    let wanted = format!("Bearer {}", guard.access.lock().unwrap());
                    if request.headers().get(axum::http::header::AUTHORIZATION).and_then(|v| v.to_str().ok()) != Some(wanted.as_str()) {
                        return axum::response::IntoResponse::into_response((axum::http::StatusCode::UNAUTHORIZED, [(axum::http::header::WWW_AUTHENTICATE, "Bearer")]));
                    }
                    next.run(request).await
                }
            }))
            .route("/.well-known/oauth-authorization-server", axum::routing::get(move || {
                let metadata = metadata.clone();
                async move { Issuer::json(axum::http::StatusCode::OK, metadata) }
            }))
            .route("/register", axum::routing::post(|body: axum::body::Bytes| async move {
                let asked: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
                Issuer::json(axum::http::StatusCode::CREATED, json!({ "client_id": "blackshard-test", "client_name": asked["client_name"], "redirect_uris": asked["redirect_uris"] }))
            }))
            .route("/token", axum::routing::post(move |body: axum::body::Bytes| {
                let tokens = tokens.clone();
                async move { tokens.token(&body).await }
            }));
        let off = universe.off.clone();
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).with_graceful_shutdown(async move { off.cancelled().await }).await;
        });
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_signed_in_servers_hook_link_and_main_connection_share_one_token_store_so_a_rotated_refresh_never_signs_either_out() {
        let t = TestApp::new("surface-hook-oauth");
        let data = t.data();
        let universe = Universe::new();
        let issuer = Issuer::new();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        serve_signed_in(&universe, &issuer, listener).await;
        crate::tools::remote::crypto();
        let hub = t.state().tools_for(&t.profile).unwrap();
        let input: crate::tools::registry::ServerInput = serde_json::from_value(json!({ "name": "Evren", "transport": { "type": "http", "url": format!("http://{addr}/mcp") } })).unwrap();
        let id = hub.save(&data, &input, 1).unwrap().id;
        let now = chrono::Utc::now().timestamp() as u64;
        let stored = json!({ "client_id": "blackshard-test", "token_response": { "access_token": "eski-erisim", "token_type": "bearer", "expires_in": 3, "refresh_token": "yenileme-0" }, "granted_scopes": [], "token_received_at": now - 1000 });
        data.vault.put(&data.conn().unwrap(), &crate::tools::registry::oauth_name(&id), &stored.to_string()).unwrap();
        hub.reconnect(&data, &id).unwrap();
        let views = || hub.views(&data).unwrap().into_iter().filter(|v| v.id == id).map(|v| format!("{:?} {:?}", v.state, v.error)).collect::<Vec<_>>();
        until("the signed-in server connects", || hub.remote_for_test(&id).filter(|r| r.alive()).map(|_| ())).await;
        hub.set_hook(&data, &id, true).await.unwrap();
        let main = hub.remote_for_test(&id).unwrap();
        let link = hub.hook_link(&id).unwrap_or_else(|| panic!("the hook link signs in too: {:?}", views()));
        assert!(!Arc::ptr_eq(&main, &link), "hooks still have a connection of their own");
        assert!(Arc::ptr_eq(&main.auth().unwrap().auth_manager, &link.auth().unwrap().auth_manager), "both connections use one token store");
        for round in 0..2 {
            let before = issuer.refreshed.load(std::sync::atomic::Ordering::SeqCst);
            tokio::time::sleep(Duration::from_millis(3200)).await;
            let (walked, told) = tokio::join!(main.call_with("walk", json!({}), None), link.try_call(INFO, json!({})));
            assert_ne!(walked.is_error, Some(true), "round {round}: the server's own tool still works: {walked:?}");
            assert!(told.is_ok(), "round {round}: the hook link still works: {told:?}");
            assert_eq!(issuer.rejected.load(std::sync::atomic::Ordering::SeqCst), 0, "round {round}: no refresh token was ever used twice");
            assert_eq!(issuer.refreshed.load(std::sync::atomic::Ordering::SeqCst) - before, 1, "round {round}: one refresh served both connections");
        }
        assert!(main.alive() && link.alive() && hub.remote_for_test(&id).is_some_and(|r| Arc::ptr_eq(&r, &main)) && hub.hook_link(&id).is_some_and(|l| Arc::ptr_eq(&l, &link)));
    }

    fn card(hub: &crate::tools::Hub, data: &Arc<crate::user_data::UserData>, id: &str) -> crate::tools::ServerView {
        hub.views(data).unwrap().into_iter().find(|v| v.id == id).unwrap()
    }

    async fn reenabled(hub: &crate::tools::Hub, data: &Arc<crate::user_data::UserData>, id: &str) {
        hub.set_enabled(data, id, false).unwrap();
        hub.set_enabled(data, id, true).unwrap();
        until("the server is ready again", || (card(hub, data, id).state == crate::tools::State::Ready).then_some(())).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_job_started_right_after_ready_waits_for_a_hook_link_still_being_made_and_is_hooked() {
        let t = TestApp::new("surface-hook-wait-link");
        let data = t.data();
        let (universe, id, hub) = universe_for(&t).await;
        *universe.info_delay.lock().unwrap() = Duration::from_secs(2);
        reenabled(&hub, &data, &id).await;
        assert!(hub.hook_link(&id).is_none(), "Ready came before the hook link");
        let started = std::time::Instant::now();
        let (session, job, _turn) = hooked_chat(&t).await;
        assert!(started.elapsed() < crate::tools::hook::job_start_time() + Duration::from_secs(1), "the wait stays within the job_start limit: {:?}", started.elapsed());
        assert!(hub.hook_link(&id).is_some(), "the job waited for the hook link");
        let begun = universe.called(JOB_START).into_iter().find(|j| j["job"]["conversation_id"] == session.as_str()).expect("the job that started while the link was being made got its job_start");
        hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "İlk araç" })).await;
        let first = universe.called(TOOL_START).into_iter().find(|c| c["tool"]["input"]["title"] == "İlk araç").expect("its first tool is asked");
        assert_eq!(first["job"]["id"], begun["job"]["id"]);
        drop(job);
        until("its job_end", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == begun["job"]["id"])).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_job_whose_hook_link_comes_after_the_limit_gets_nothing_for_its_whole_life() {
        let t = TestApp::new("surface-hook-late-link");
        let data = t.data();
        let (universe, id, hub) = universe_for(&t).await;
        *universe.info_delay.lock().unwrap() = crate::tools::hook::job_start_time() + Duration::from_secs(2);
        reenabled(&hub, &data, &id).await;
        let before = universe.hooked();
        let (session, job, _turn) = hooked_chat(&t).await;
        assert!(hub.hook_link(&id).is_none() && universe.hooked() == before, "past the limit the server is gone for this job");
        until("the hook link comes up in the middle of the job", || hub.hook_link(&id).map(|_| ())).await;
        let chat = crate::agent::Caller::Chat(session.clone());
        assert_ne!(hub.call(&data, &chat, "task_create", json!({ "title": "Ortada" })).await.is_error, Some(true));
        assert_eq!(tasks(&data), 1);
        job.unwrap().finish("son", crate::chat::engine::End::Completed, None).await;
        tokio::time::sleep(Duration::from_millis(600)).await;
        assert_eq!(universe.hooked(), before, "no tool_start, tool_end or job_end for a job the server never saw start: {:?}", order(&universe));
        let (next, later, _again) = hooked_chat(&t).await;
        assert!(universe.called(JOB_START).iter().any(|j| j["job"]["conversation_id"] == next.as_str()), "the next job is hooked");
        drop(later);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_server_that_got_job_start_gets_exactly_one_job_end_across_a_link_rebuild() {
        let t = TestApp::new("surface-hook-end-rebuild");
        let (universe, id, hub, addr) = universe_named(&t, "Evren").await;
        let (_session, job, _turn) = hooked_chat(&t).await;
        let job_id = universe.called(JOB_START).pop().unwrap()["job"]["id"].clone();
        universe.refuse.store(true, std::sync::atomic::Ordering::SeqCst);
        let back = restart(&universe, addr).await;
        let chat = crate::agent::Caller::Chat(_session.clone());
        assert_ne!(t.state().tools_for(&t.profile).unwrap().call(&t.data(), &chat, "task_create", json!({ "title": "Kopukken" })).await.is_error, Some(true), "the tool runs while the hook link is down");
        until("the hook link is being rebuilt", || hub.hook_link(&id).is_none().then_some(())).await;
        job.unwrap().finish("son", crate::chat::engine::End::Completed, None).await;
        tokio::time::sleep(Duration::from_millis(800)).await;
        back.refuse.store(false, std::sync::atomic::Ordering::SeqCst);
        let ended = until("the job_end arrives over the rebuilt link", || back.called(JOB_END).into_iter().find(|j| j["job"]["id"] == job_id)).await;
        assert_eq!(ended["status"], "done");
        tokio::time::sleep(Duration::from_millis(800)).await;
        let ends: Vec<Value> = back.called(JOB_END).into_iter().filter(|j| j["job"]["id"] == job_id).collect();
        assert_eq!(ends.len(), 1, "exactly one job_end: {ends:?}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_kept_hook_link_is_checked_again_when_the_server_reconnects() {
        let t = TestApp::new("surface-hook-recheck");
        let data = t.data();
        let wrong = Universe::new();
        *wrong.protocol.lock().unwrap() = json!(2);
        let (universe, id, hub, _) = connect_universe(&t, "Evren", wrong, true).await;
        let link = hub.hook_link(&id).unwrap();
        assert!(card(&hub, &data, &id).hook_issue.is_some(), "protocol 2 is flagged");
        *universe.protocol.lock().unwrap() = json!(1);
        hub.reconnect(&data, &id).unwrap();
        until("the fixed server is checked again and no longer flagged", || (hub.remote_for_test(&id).is_some_and(|r| r.alive()) && hub.hook_link(&id).is_some_and(|l| l.protocol() == Some(1)) && card(&hub, &data, &id).hook_issue.is_none()).then_some(())).await;
        assert!(hub.hook_link(&id).is_some_and(|l| Arc::ptr_eq(&l, &link)), "the same hook link was kept and checked again");
        let (session, job, _turn) = hooked_chat(&t).await;
        assert!(universe.called(JOB_START).iter().any(|j| j["job"]["conversation_id"] == session.as_str()), "and it is hooked now");
        drop(job);
        *universe.protocol.lock().unwrap() = json!(3);
        hub.reconnect(&data, &id).unwrap();
        until("a server that breaks its protocol is flagged again", || card(&hub, &data, &id).hook_issue.is_some().then_some(())).await;
    }

    const STDIO_UNIVERSE: &str = "import json, sys\ncount = sys.argv[1]\nwith open(count, 'a') as f:\n    f.write('x\\n')\ndef reply(mid, res):\n    sys.stdout.write(json.dumps({'jsonrpc': '2.0', 'id': mid, 'result': res}) + '\\n')\n    sys.stdout.flush()\nnames = ['hook_info', 'hook_job_start', 'hook_tool_start', 'hook_approval', 'hook_tool_end', 'hook_job_end', 'walk', 'die']\nfor line in sys.stdin:\n    msg = json.loads(line)\n    mid, method = msg.get('id'), msg.get('method')\n    if mid is None:\n        continue\n    if method == 'initialize':\n        reply(mid, {'protocolVersion': msg['params']['protocolVersion'], 'capabilities': {'tools': {}}, 'serverInfo': {'name': 'yerel', 'version': '1'}})\n    elif method == 'tools/list':\n        reply(mid, {'tools': [{'name': n, 'description': n, 'inputSchema': {'type': 'object', 'properties': {}}} for n in names]})\n    elif method == 'tools/call':\n        name = msg['params']['name']\n        if name == 'die':\n            sys.exit(0)\n        with open(count + '.calls', 'a') as f:\n            f.write(name + '\\n')\n        answer = {'protocol': 1} if name == 'hook_info' else {'decision': 'run'} if name == 'hook_tool_start' else {'note': ''} if name == 'hook_job_start' else {}\n        reply(mid, {'content': [{'type': 'text', 'text': json.dumps(answer)}]})\n    else:\n        reply(mid, {})\n";

    #[tokio::test(flavor = "multi_thread")]
    async fn a_command_servers_hook_link_never_starts_the_command_again_while_the_server_is_down() {
        let t = TestApp::new("surface-hook-stdio");
        let data = t.data();
        let dir = crate::testing::TempDir::new("surface-hook-stdio-server");
        let script = dir.join("evren.py");
        std::fs::write(&script, STDIO_UNIVERSE).unwrap();
        let count = dir.join("baslangic");
        let starts = || std::fs::read_to_string(&count).unwrap_or_default().lines().count();
        let job_starts = || std::fs::read_to_string(dir.join("baslangic.calls")).unwrap_or_default().lines().filter(|l| *l == JOB_START).count();
        let hub = t.state().tools_for(&t.profile).unwrap();
        let input = crate::tools::registry::ServerInput { id: None, name: "Yerel".into(), transport: crate::tools::registry::Transport::Stdio { command: crate::media_harness::test_python().to_string_lossy().into_owned(), args: vec![script.to_string_lossy().into_owned(), count.to_string_lossy().into_owned()], cwd: None }, env: Vec::new(), headers: Vec::new() };
        let id = hub.save(&data, &input, 1).unwrap().id;
        hub.prepare(&data).await;
        let die = until("the command server connects", || hub.catalog(&data).into_iter().map(|e| e.tool.name.to_string()).find(|n| n.ends_with("__die"))).await;
        hub.set_hook(&data, &id, true).await.unwrap();
        assert!(hub.hook_link(&id).is_some_and(|l| hub.remote_for_test(&id).is_some_and(|r| Arc::ptr_eq(&l, &r))), "a command server's hooks use its own process");
        assert_eq!(starts(), 1);
        let (session, job, _turn) = hooked_chat(&t).await;
        assert_eq!(job_starts(), 1);
        let chat = crate::agent::Caller::Chat(session.clone());
        let _ = hub.call(&data, &chat, &die, json!({})).await;
        until("the process is gone", || hub.remote_for_test(&id).is_none_or(|r| !r.alive()).then_some(())).await;
        assert_ne!(hub.call(&data, &chat, "task_create", json!({ "title": "Kapalıyken" })).await.is_error, Some(true), "the tool runs while the server is down");
        tokio::time::sleep(Duration::from_secs(2)).await;
        assert_eq!(starts(), 1, "a hook never starts the command again while the server is down");
        let asked = || std::fs::read_to_string(dir.join("baslangic.calls")).unwrap_or_default().lines().filter(|l| *l == TOOL_START).count();
        assert_eq!(asked(), 0);
        hub.prepare(&data).await;
        until("the server's own reconnect starts it again and the hook link follows", || (starts() == 2 && hub.hook_link(&id).is_some_and(|l| l.alive())).then_some(())).await;
        hub.call(&data, &chat, "task_create", json!({ "title": "Döndükten sonra" })).await;
        assert_eq!(asked(), 1, "the job's next tool is hooked again once the server is back");
        drop(job);
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(starts(), 2);
        hub.delete(&data, &id).unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_http_hook_link_gives_up_after_its_window_and_the_card_says_so_until_the_next_connect() {
        let t = TestApp::new("surface-hook-give-up");
        let data = t.data();
        let (universe, id, hub, _) = connect_universe(&t, "Evren", Universe::new(), false).await;
        hub.set_relink_window(Duration::from_millis(1500));
        universe.refuse.store(true, std::sync::atomic::Ordering::SeqCst);
        hub.set_hook(&data, &id, true).await.unwrap();
        assert_eq!(card(&hub, &data, &id).hook_issue.as_deref(), Some(crate::t!("core.tools.hook.link_down").as_str()), "while it retries the card says it keeps trying");
        tokio::time::sleep(Duration::from_secs(3)).await;
        let tried = universe.refused.load(std::sync::atomic::Ordering::SeqCst);
        assert!(tried >= 2, "it retried: {tried}");
        universe.refuse.store(false, std::sync::atomic::Ordering::SeqCst);
        tokio::time::sleep(Duration::from_secs(5)).await;
        assert!(hub.hook_link(&id).is_none(), "after its window the hook link stops trying");
        assert_eq!(universe.refused.load(std::sync::atomic::Ordering::SeqCst), tried);
        assert_eq!(card(&hub, &data, &id).hook_issue.as_deref(), Some(crate::t!("core.tools.hook.link_stopped").as_str()), "and the card says it stopped trying and how to try again");
        let stopped: Vec<String> = crate::i18n::Lang::ALL.iter().map(|lang| crate::i18n::tf_in(*lang, "core.tools.hook.link_stopped", &[])).collect();
        let trying: Vec<String> = crate::i18n::Lang::ALL.iter().map(|lang| crate::i18n::tf_in(*lang, "core.tools.hook.link_down", &[])).collect();
        assert!(stopped.iter().all(|t| !t.is_empty() && t != "core.tools.hook.link_stopped") && stopped[0] != stopped[1], "in Turkish and English: {stopped:?}");
        assert!(stopped.iter().zip(&trying).all(|(s, t)| s != t), "a separate text from the one that says it keeps trying");
        assert!(stopped[0].contains("“İş ve araç adımlarını bildir”") && stopped[1].contains("“Report job and tool steps”") && stopped.iter().all(|t| !t.contains('"')), "the toggle is named in the screen's own curly quotes: {stopped:?}");
        hub.reconnect(&data, &id).unwrap();
        until("the next connect links again", || hub.hook_link(&id).map(|_| ())).await;
        until("and clears the card", || card(&hub, &data, &id).hook_issue.is_none().then_some(())).await;
    }

    fn stopped(hub: &crate::tools::Hub, id: &str) -> bool {
        matches!(hub.readiness(id), crate::tools::links::Readiness::Down(crate::tools::links::Down::Stopped))
    }

    async fn stopped_hook_link(t: &TestApp) -> (Universe, String, crate::tools::Hub, std::net::SocketAddr) {
        let data = t.data();
        let (universe, id, hub, addr) = universe_named(t, "Evren").await;
        hub.set_relink_window(Duration::from_millis(1000));
        let (session, job, _turn) = hooked_chat(t).await;
        universe.off.cancel();
        hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Sunucusuz" })).await;
        until("the hook link gives up while the server stays down", || stopped(&hub, &id).then_some(())).await;
        drop(job);
        assert!(hub.remote_for_test(&id).is_some_and(|r| r.alive()), "the main connection still counts as alive");
        assert_eq!(card(&hub, &data, &id).hook_issue.as_deref(), Some(crate::t!("core.tools.hook.link_stopped").as_str()));
        (universe, id, hub, addr)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_job_begun_after_a_stopped_hook_server_is_back_links_it_again_and_is_hooked() {
        let t = TestApp::new("surface-hook-stopped-back");
        let data = t.data();
        let (universe, id, hub, addr) = stopped_hook_link(&t).await;
        let back = restart(&universe, addr).await;
        let (session, job, _turn) = hooked_chat(&t).await;
        assert!(back.called(JOB_START).iter().any(|j| j["job"]["conversation_id"] == session.as_str()), "the job links the server again without a manual reconnect: {:?}", hub.readiness(&id));
        assert!(hub.hook_link(&id).is_some() && card(&hub, &data, &id).hook_issue.is_none(), "{:?}", hub.readiness(&id));
        *back.answer.lock().unwrap() = json!({ "decision": "deny", "reason": "Sunucu geri döndü, hayır." });
        let denied = hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Reddedilen" })).await;
        assert_eq!((denied.is_error, denied.content[0].as_text().map(|t| t.text.as_str())), (Some(true), Some("Sunucu geri döndü, hayır.")), "the deny gate is on again");
        assert_eq!(tasks(&data), 1, "only the tool run while the server was down");
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_job_begun_while_a_stopped_hook_server_is_still_down_waits_only_for_one_quick_attempt() {
        let t = TestApp::new("surface-hook-stopped-down");
        let data = t.data();
        let (_universe, id, hub, _) = stopped_hook_link(&t).await;
        let started = std::time::Instant::now();
        let (session, job, _turn) = hooked_chat(&t).await;
        assert!(started.elapsed() < Duration::from_secs(1), "a refused attempt costs milliseconds, also where the system retries a refused connect: {:?}", started.elapsed());
        assert!(stopped(&hub, &id), "the failed attempt goes straight back to stopped, without retrying: {:?}", hub.readiness(&id));
        assert_eq!(card(&hub, &data, &id).hook_issue.as_deref(), Some(crate::t!("core.tools.hook.link_stopped").as_str()));
        assert_ne!(hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Yine sunucusuz" })).await.is_error, Some(true));
        tokio::time::sleep(Duration::from_millis(1500)).await;
        assert!(stopped(&hub, &id) && !hub.relinking(&id), "and no background retry started: {:?}", hub.readiness(&id));
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_revival_attempt_that_gets_no_answer_ends_at_the_job_start_limit_and_the_server_once_fixed_is_linked_by_the_next_job() {
        use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
        use tokio::io::AsyncReadExt;
        let t = TestApp::new("surface-hook-stopped-stall");
        let data = t.data();
        let (universe, id, hub, addr) = stopped_hook_link(&t).await;
        let listener = rebind(addr).await;
        let (accepted, closed) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
        let stall = {
            let (accepted, closed) = (Arc::clone(&accepted), Arc::clone(&closed));
            tokio::spawn(async move {
                while let Ok((mut socket, _)) = listener.accept().await {
                    let (accepted, closed) = (Arc::clone(&accepted), Arc::clone(&closed));
                    tokio::spawn(async move {
                        let mut read = [0u8; 4096];
                        let first = socket.read(&mut read).await.unwrap_or(0);
                        let head = String::from_utf8_lossy(&read[..first]).to_lowercase();
                        let opened = head.starts_with("post") && !head.contains("mcp-session-id");
                        if opened {
                            accepted.fetch_add(1, SeqCst);
                        }
                        while matches!(socket.read(&mut read).await, Ok(n) if n > 0) {}
                        if opened {
                            closed.fetch_add(1, SeqCst);
                        }
                    });
                }
            })
        };
        let limit = crate::tools::hook::job_start_time();
        let started = std::time::Instant::now();
        let (session, job, _turn) = hooked_chat(&t).await;
        let waited = started.elapsed();
        assert!(waited + Duration::from_millis(500) >= limit && waited < limit + Duration::from_secs(1), "the job waits for the attempt up to the job_start limit and no longer: {waited:?}");
        until("the attempt that ran out is cancelled and the link is stopped again", || stopped(&hub, &id).then_some(())).await;
        assert!(started.elapsed() < limit + Duration::from_secs(1), "it never stays linking: {:?}", hub.readiness(&id));
        assert!(!universe.called(JOB_START).iter().any(|j| j["job"]["conversation_id"] == session.as_str()), "the job starts unhooked");
        assert!(accepted.load(SeqCst) > 0, "the attempt reached the stalled server");
        let dropped = std::time::Instant::now();
        while closed.load(SeqCst) < accepted.load(SeqCst) && dropped.elapsed() < Duration::from_secs(5) {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        assert_eq!(closed.load(SeqCst), accepted.load(SeqCst), "the attempt's connection is dropped with it");
        assert!(!hub.relinking(&id) && card(&hub, &data, &id).hook_issue.as_deref() == Some(crate::t!("core.tools.hook.link_stopped").as_str()), "nothing keeps trying: {:?}", hub.readiness(&id));
        drop(job);
        stall.abort();
        let _ = stall.await;
        let back = restart(&universe, addr).await;
        let (next, later, _again) = hooked_chat(&t).await;
        assert!(back.called(JOB_START).iter().any(|j| j["job"]["conversation_id"] == next.as_str()), "the next job links the fixed server on its own: {:?}", hub.readiness(&id));
        assert!(hub.hook_link(&id).is_some());
        drop(later);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn two_jobs_begun_at_once_on_a_stopped_hook_link_make_one_link_attempt() {
        let t = TestApp::new("surface-hook-stopped-twice");
        let data = t.data();
        let (universe, id, hub, addr) = stopped_hook_link(&t).await;
        let back = restart(&universe, addr).await;
        let infos = back.called(INFO).len();
        let (one, two) = (crate::chat::store::create_session(&data.conn().unwrap(), "Bir", 1).unwrap().id, crate::chat::store::create_session(&data.conn().unwrap(), "İki", 1).unwrap().id);
        let ((_, first), (_, second)) = tokio::join!(crate::tools::hook::begin(&data, chat_job(&one)), crate::tools::hook::begin(&data, chat_job(&two)));
        assert_eq!(back.called(INFO).len(), infos + 1, "one link attempt for both jobs: {:?}", hub.readiness(&id));
        let started: Vec<Value> = back.called(JOB_START);
        assert!([&one, &two].iter().all(|s| started.iter().any(|j| j["job"]["conversation_id"] == s.as_str())), "both jobs are hooked by that one link: {started:?}");
        drop((first, second));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_tool_stopped_before_it_was_asked_sends_no_tool_end() {
        let t = TestApp::new("surface-hook-early-stop");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Erken", 1).unwrap().id;
        let token = tokio_util::sync::CancellationToken::new();
        let _run = crate::tools::running::Run::new(&t.profile, crate::tools::running::chat_scope(&session), token.clone());
        let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
        token.cancel();
        let cut = hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Erken" })).await;
        assert!(cut.is_error == Some(true) && cut.content[0].as_text().is_some_and(|t| t.text == crate::t!("core.chat.stopped")), "{cut:?}");
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert!(universe.called(TOOL_START).is_empty() && universe.called(TOOL_END).is_empty(), "a server never asked about a call gets no tool_end for it: {:?}", order(&universe));
        assert_eq!(tasks(&data), 0);
        drop(job);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_helper_resumed_from_the_app_reports_back_as_an_app_job_while_its_sibling_stays_from_mcp() {
        let s = Served::new("surface-resumed-helper").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        api_engine(&data);
        let _model = MockModel::start(
            &s.profile(),
            vec![
                MockModel::tool("m1", crate::agent::subagents::RUN, json!({ "tasks": [{ "title": "Sol", "prompt": "Sola bak" }, { "title": "Sağ", "prompt": "Sağa bak" }], "background": false })),
                MockModel::text(&["Rapor"]),
                MockModel::text(&["Rapor"]),
                MockModel::text(&["Tamam"]),
                MockModel::text(&["Yeni rapor"]),
                MockModel::text(&["Okudum"]),
            ],
            "Başlık",
        )
        .await;
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        let sent = call(&client, crate::serve::live::SEND, json!({ "text": "İki yardımcı", "wait": 60 }), None).await;
        let session = sent["conversation"].as_str().unwrap_or_else(|| panic!("{sent}")).to_string();
        settled_chat(&s.t, &session).await;
        let sources = || -> Vec<(i64, Option<String>)> {
            let conn = data.conn().unwrap();
            let mut rows = conn.prepare("SELECT idx, origin_source FROM agent_helper_runs WHERE session_id = ?1 ORDER BY idx").unwrap();
            rows.query_map([&session], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(Result::unwrap).collect()
        };
        assert_eq!(sources(), vec![(0, Some("mcp".to_string())), (1, Some("mcp".to_string()))]);
        assert_eq!(universe.hooked(), 0);
        let run: String = data.conn().unwrap().query_row("SELECT run_id FROM agent_helper_runs WHERE session_id = ?1 LIMIT 1", [&session], |r| r.get(0)).unwrap();
        let made = crate::tools::hook::Origin { key: None, source: Some("chat".into()), job: None, metadata: None };
        crate::agent::subagents::message(s.t.handle(), &data, &run, 1, "Bir daha bak", false, true, &made).unwrap();
        let helper = until("the resumed helper is a job", || universe.called(JOB_START).into_iter().find(|j| j["job"]["source"] == "helper")).await;
        assert_eq!(helper["job"]["helper"]["index"], 1);
        assert_eq!(sources(), vec![(0, Some("mcp".to_string())), (1, Some("chat".to_string()))], "resuming updates that helper's source only");
        let report = until("its report comes back as an app turn, hooked", || universe.called(JOB_START).into_iter().find(|j| j["job"]["source"] == "chat" && j["job"]["conversation_id"] == session.as_str())).await;
        until("and ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == report["job"]["id"])).await;
        client.cancel().await.unwrap();
    }

    fn put_tokens(data: &crate::user_data::UserData, id: &str, issuer: &Issuer) {
        let now = chrono::Utc::now().timestamp() as u64;
        let stored = json!({ "client_id": "blackshard-test", "token_response": { "access_token": issuer.access.lock().unwrap().clone(), "token_type": "bearer", "expires_in": 3600, "refresh_token": issuer.refresh.lock().unwrap().clone() }, "granted_scopes": [], "token_received_at": now });
        data.vault.put(&data.conn().unwrap(), &crate::tools::registry::oauth_name(id), &stored.to_string()).unwrap();
    }

    async fn signed_in(t: &TestApp, universe: &Universe) -> (crate::tools::Hub, String, crate::tools::registry::ServerInput, Issuer) {
        let data = t.data();
        let issuer = Issuer::new();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        serve_signed_in(universe, &issuer, listener).await;
        crate::tools::remote::crypto();
        let hub = t.state().tools_for(&t.profile).unwrap();
        let input: crate::tools::registry::ServerInput = serde_json::from_value(json!({ "name": "Evren", "transport": { "type": "http", "url": format!("http://{addr}/mcp") } })).unwrap();
        let id = hub.save(&data, &input, 1).unwrap().id;
        (hub, id, input, issuer)
    }

    async fn sign_in_again(hub: &crate::tools::Hub, data: &Arc<crate::user_data::UserData>, id: &str, issuer: &Issuer) {
        put_tokens(data, id, issuer);
        hub.reconnect(data, id).unwrap();
        until("the signed-in server connects", || hub.remote_for_test(id).filter(|r| r.alive() && r.auth().is_some()).map(|_| ())).await;
        assert!(hub.auth_for_test(id).is_some(), "a signed-in server has its token store");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_connect_and_a_relink_at_once_build_one_token_store() {
        let t = TestApp::new("surface-oauth-race");
        let data = t.data();
        let (hub, id, _, issuer) = signed_in(&t, &Universe::new()).await;
        until("the first connect without tokens settles", || (card(&hub, &data, &id).state == crate::tools::State::Auth).then_some(())).await;
        put_tokens(&data, &id, &issuer);
        crate::tools::registry::set_hook(&data, &id, true).unwrap();
        hub.reconnect(&data, &id).unwrap();
        hub.relink(&id);
        until("both connections are up", || (hub.remote_for_test(&id).is_some_and(|r| r.alive()) && hub.hook_link(&id).is_some()).then_some(())).await;
        let (main, link) = (hub.remote_for_test(&id).unwrap(), hub.hook_link(&id).unwrap());
        assert!(Arc::ptr_eq(&main.auth().unwrap().auth_manager, &link.auth().unwrap().auth_manager), "a connect and a relink at once still share one token store");
        let slot = hub.auth_for_test(&id).unwrap();
        assert!(Arc::ptr_eq(&slot.lock().await.as_ref().unwrap().auth_manager, &main.auth().unwrap().auth_manager));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_hook_link_made_while_signing_out_or_deleting_is_never_kept() {
        let t = TestApp::new("surface-oauth-late-link");
        let data = t.data();
        let universe = Universe::new();
        let (hub, id, _, issuer) = signed_in(&t, &universe).await;
        sign_in_again(&hub, &data, &id, &issuer).await;
        *universe.info_delay.lock().unwrap() = Duration::from_millis(1500);
        let linking = {
            let (hub, data, id) = (hub.clone(), Arc::clone(&data), id.clone());
            tokio::spawn(async move { hub.set_hook(&data, &id, true).await })
        };
        tokio::time::sleep(Duration::from_millis(400)).await;
        hub.logout(&data, &id).unwrap();
        linking.await.unwrap().unwrap();
        tokio::time::sleep(Duration::from_millis(1500)).await;
        assert!(hub.hook_link(&id).is_none() && hub.auth_for_test(&id).is_none(), "signing out drops the link and the token store even when the link was still being made");
        *universe.info_delay.lock().unwrap() = Duration::ZERO;
        hub.set_hook(&data, &id, false).await.unwrap();
        sign_in_again(&hub, &data, &id, &issuer).await;
        *universe.info_delay.lock().unwrap() = Duration::from_millis(1500);
        let linking = {
            let (hub, data, id) = (hub.clone(), Arc::clone(&data), id.clone());
            tokio::spawn(async move { hub.set_hook(&data, &id, true).await })
        };
        tokio::time::sleep(Duration::from_millis(400)).await;
        hub.delete(&data, &id).unwrap();
        let _ = linking.await.unwrap();
        tokio::time::sleep(Duration::from_millis(1500)).await;
        assert!(hub.hook_link(&id).is_none() && hub.auth_for_test(&id).is_none(), "deleting does too");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_shared_token_store_goes_with_login_logout_delete_and_a_config_change() {
        let t = TestApp::new("surface-oauth-drop");
        let data = t.data();
        let (hub, id, input, issuer) = signed_in(&t, &Universe::new()).await;
        let store = |hub: &crate::tools::Hub| hub.remote_for_test(&id).and_then(|r| r.auth()).map(|a| a.auth_manager);
        let kept = |hub: &crate::tools::Hub, old: &Arc<tokio::sync::Mutex<rmcp::transport::auth::AuthorizationManager>>| hub.auth_for_test(&id).and_then(|slot| slot.try_lock().ok().and_then(|held| held.as_ref().map(|a| Arc::ptr_eq(&a.auth_manager, old)))).unwrap_or(false);
        sign_in_again(&hub, &data, &id, &issuer).await;
        let old = store(&hub).unwrap();
        hub.logout(&data, &id).unwrap();
        assert!(!kept(&hub, &old), "logout drops the token store");
        sign_in_again(&hub, &data, &id, &issuer).await;
        let old = store(&hub).unwrap();
        let _ = tokio::time::timeout(Duration::from_secs(10), hub.login(&data, &id)).await;
        assert!(!kept(&hub, &old), "login drops it");
        hub.cancel(&id);
        sign_in_again(&hub, &data, &id, &issuer).await;
        let old = store(&hub).unwrap();
        let mut moved = input.clone();
        moved.id = Some(id.clone());
        if let crate::tools::registry::Transport::Http { url } = &mut moved.transport {
            url.push_str("?yeni=1");
        }
        hub.save(&data, &moved, 2).unwrap();
        assert!(!kept(&hub, &old), "a config change drops it");
        let mut back = input.clone();
        back.id = Some(id.clone());
        hub.save(&data, &back, 3).unwrap();
        sign_in_again(&hub, &data, &id, &issuer).await;
        let old = store(&hub).unwrap();
        hub.delete(&data, &id).unwrap();
        assert!(!kept(&hub, &old) && hub.auth_for_test(&id).is_none(), "delete drops it");
    }

    const CONNECTING_ROUNDS: usize = 200;

    fn job_kind<'a>(kind: &'static str, session: &'a str, round: usize) -> crate::tools::hook::Begin<'a> {
        let base = chat_job(session);
        match kind {
            "chat" => base,
            "api" => crate::tools::hook::Begin { scope: format!("api:{round}"), source: "api", key: Some("anahtar"), ..base },
            "trigger" => crate::tools::hook::Begin { source: "trigger", trigger: Some(json!({ "id": "tetik", "name": "Sabah" })), ..base },
            "wake" => crate::tools::hook::Begin { scope: crate::tools::running::wake_scope(session), source: "wake", ..base },
            _ => crate::tools::hook::Begin { scope: crate::tools::running::agent_scope(session, &format!("yardimci-{round}")), source: "helper", helper: Some(json!({ "run_id": format!("kosu-{round}"), "index": 0, "title": "Deniz", "parent_job_id": null })), owner: Some(json!({ "type": "profile", "name": "Elif Aksoy" })), ..base },
        }
    }

    async fn jobs_begun_while_connecting(kind: &'static str) {
        let t = TestApp::new(&format!("surface-hook-connecting-{kind}"));
        let data = t.data();
        let (universe, id, hub) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Bağlanırken", 1).unwrap().id;
        for round in 0..CONNECTING_ROUNDS {
            hub.set_enabled(&data, &id, false).unwrap();
            let connecting = hub.gate(crate::tools::links::CONNECT_INSERT, &id);
            hub.set_enabled(&data, &id, true).unwrap();
            connecting.reached().await;
            assert_eq!(card(&hub, &data, &id).state, crate::tools::State::Connecting, "round {round}");
            assert!(hub.hook_link(&id).is_none() && hub.remote_for_test(&id).is_none(), "round {round}: no connection and no link yet");
            let before = universe.called(JOB_START).len();
            let job = {
                let data = Arc::clone(&data);
                let session = session.clone();
                tokio::spawn(async move { crate::tools::hook::begin(&data, job_kind(kind, &session, round)).await.1 })
            };
            let ready = hub.gate(crate::tools::links::CONNECT_READY, &id);
            connecting.open();
            ready.reached().await;
            assert_eq!(card(&hub, &data, &id).state, crate::tools::State::Ready, "round {round}: the main connection is up");
            let waited = tokio::time::Instant::now() + Duration::from_millis(25);
            while !job.is_finished() && tokio::time::Instant::now() < waited {
                tokio::time::sleep(Duration::from_millis(1)).await;
            }
            assert!(hub.hook_link(&id).is_none(), "round {round}: the link is still being made");
            ready.open();
            let job = job.await.unwrap();
            let started = universe.called(JOB_START);
            assert_eq!(started.len(), before + 1, "round {round}: a {kind} job begun while its server was connecting is hooked; readiness now {:?}", hub.readiness(&id));
            let begun = started.last().unwrap().clone();
            assert_eq!(begun["job"]["source"], kind);
            drop(job);
            let ended = until("its job_end", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == begun["job"]["id"])).await;
            assert_eq!(ended["job"]["source"], kind);
        }
        assert_eq!(universe.called(JOB_START).len(), universe.called(JOB_END).len(), "every start got exactly one end");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_chat_job_begun_while_its_server_connects_is_hooked_every_time() {
        jobs_begun_while_connecting("chat").await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_api_job_begun_while_its_server_connects_is_hooked_every_time() {
        jobs_begun_while_connecting("api").await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_trigger_job_begun_while_its_server_connects_is_hooked_every_time() {
        jobs_begun_while_connecting("trigger").await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_wake_job_begun_while_its_server_connects_is_hooked_every_time() {
        jobs_begun_while_connecting("wake").await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_helper_job_begun_while_its_server_connects_is_hooked_every_time() {
        jobs_begun_while_connecting("helper").await;
    }

    struct CommandUniverse {
        hub: crate::tools::Hub,
        id: String,
        dir: crate::testing::TempDir,
        die: String,
    }

    impl CommandUniverse {
        async fn start(t: &TestApp, tag: &str) -> CommandUniverse {
            let data = t.data();
            let dir = crate::testing::TempDir::new(tag);
            let script = dir.join("evren.py");
            std::fs::write(&script, STDIO_UNIVERSE).unwrap();
            let count = dir.join("baslangic");
            let hub = t.state().tools_for(&t.profile).unwrap();
            let input = crate::tools::registry::ServerInput { id: None, name: "Yerel".into(), transport: crate::tools::registry::Transport::Stdio { command: crate::media_harness::test_python().to_string_lossy().into_owned(), args: vec![script.to_string_lossy().into_owned(), count.to_string_lossy().into_owned()], cwd: None }, env: Vec::new(), headers: Vec::new() };
            let id = hub.save(&data, &input, 1).unwrap().id;
            hub.prepare(&data).await;
            let die = until("the command server connects", || hub.catalog(&data).into_iter().map(|e| e.tool.name.to_string()).find(|n| n.ends_with("__die"))).await;
            hub.set_hook(&data, &id, true).await.unwrap();
            assert!(hub.hook_link(&id).is_some());
            CommandUniverse { hub, id, dir, die }
        }

        fn lines(&self, file: &str, what: &str) -> usize {
            std::fs::read_to_string(self.dir.join(file)).unwrap_or_default().lines().filter(|l| what.is_empty() || *l == what).count()
        }

        fn starts(&self) -> usize {
            self.lines("baslangic", "")
        }

        fn told(&self, hook: &str) -> usize {
            self.lines("baslangic.calls", hook)
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_command_universe_that_crashed_between_jobs_is_waited_for_by_the_next_job_and_hooked() {
        let t = TestApp::new("surface-hook-stdio-crash");
        let data = t.data();
        let u = CommandUniverse::start(&t, "surface-hook-stdio-crash-server").await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Çöken", 1).unwrap().id;
        let outside = crate::agent::Caller::Chat(crate::chat::store::create_session(&data.conn().unwrap(), "Dışarıda", 1).unwrap().id);
        for round in 0..20 {
            let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
            assert_eq!(u.told(JOB_START), round + 1, "round {round}: the job after the crash waited for the server to come back and got its job_start");
            drop(job);
            until("its job_end", || (u.told(JOB_END) == round + 1).then_some(())).await;
            let _ = u.hub.call(&data, &outside, &u.die, json!({})).await;
            until("the process is gone", || u.hub.remote_for_test(&u.id).is_none_or(|r| !r.alive()).then_some(())).await;
        }
        assert_eq!(u.starts(), 20, "only the next job's normal reconnect started it again");
        u.hub.delete(&data, &u.id).unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_job_begun_while_the_hook_permission_is_being_turned_on_waits_for_the_link_and_is_hooked() {
        let t = TestApp::new("surface-hook-toggle-on");
        let data = t.data();
        let (universe, id, hub, _) = connect_universe(&t, "Evren", Universe::new(), false).await;
        *universe.info_delay.lock().unwrap() = Duration::from_millis(300);
        for round in 0..10 {
            hub.set_hook(&data, &id, false).await.unwrap();
            let turning = {
                let (hub, data, id) = (hub.clone(), Arc::clone(&data), id.clone());
                tokio::spawn(async move { hub.set_hook(&data, &id, true).await })
            };
            until("the permission is on and its link is being made", || crate::tools::registry::find(&data, &id).unwrap().hook.then_some(())).await;
            assert!(hub.hook_link(&id).is_none(), "round {round}: the link is not made yet");
            let before = universe.called(JOB_START).len();
            let (_session, job, _turn) = hooked_chat(&t).await;
            assert_eq!(universe.called(JOB_START).len(), before + 1, "round {round}: a job begun during set_hook(on) is hooked");
            drop(job);
            turning.await.unwrap().unwrap();
            until("its job_end", || (universe.called(JOB_END).len() == before + 1).then_some(())).await;
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn one_http_request_whose_stream_ends_early_never_drops_the_main_connection() {
        let t = TestApp::new("surface-http-cut-stream");
        let data = t.data();
        let (universe, id, hub, _) = connect_universe(&t, "Evren", Universe::new(), false).await;
        let main = hub.remote_for_test(&id).unwrap();
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Kesik", 1).unwrap().id;
        let chat = crate::agent::Caller::Chat(session);
        universe.cut_walks.store(1, std::sync::atomic::Ordering::SeqCst);
        let cut = hub.call(&data, &chat, "evren__walk", json!({})).await;
        assert_eq!(cut.is_error, Some(true), "that one request failed: {cut:?}");
        assert_eq!(universe.cut_walks.load(std::sync::atomic::Ordering::SeqCst), 0, "its stream was cut");
        assert!(main.alive() && hub.remote_for_test(&id).is_some_and(|r| Arc::ptr_eq(&r, &main)), "a single request's early stream end is not a dead server");
        assert_eq!(card(&hub, &data, &id).state, crate::tools::State::Ready);
        let walked = hub.call(&data, &chat, "evren__walk", json!({})).await;
        assert_ne!(walked.is_error, Some(true), "the same connection answers the next call: {walked:?}");
        assert!(hub.remote_for_test(&id).is_some_and(|r| Arc::ptr_eq(&r, &main)));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_failed_hook_info_on_a_kept_link_keeps_its_protocol_and_is_retried_in_the_background() {
        let t = TestApp::new("surface-hook-info-fails");
        let data = t.data();
        let (universe, id, hub) = universe_for(&t).await;
        let link = hub.hook_link(&id).unwrap();
        let infos = || universe.called(INFO).len();
        let before = infos();
        universe.info_fail.store(1, std::sync::atomic::Ordering::SeqCst);
        hub.reconnect(&data, &id).unwrap();
        until("the kept link's hook_info failed once", || (universe.info_fail.load(std::sync::atomic::Ordering::SeqCst) == 0 && infos() > before).then_some(())).await;
        assert!(hub.hook_link(&id).is_some_and(|l| Arc::ptr_eq(&l, &link) && l.protocol() == Some(1)), "a failed call keeps the protocol it had");
        assert_eq!(card(&hub, &data, &id).hook_issue, None, "and the card says nothing is wrong");
        let (session, job, _turn) = hooked_chat(&t).await;
        assert!(universe.called(JOB_START).iter().any(|j| j["job"]["conversation_id"] == session.as_str()), "a job right after the failed check is hooked");
        drop(job);
        until("the check is tried again in the background", || (infos() >= before + 2).then_some(())).await;
        assert_eq!(hub.hook_link(&id).unwrap().protocol(), Some(1));
        *universe.protocol.lock().unwrap() = json!(2);
        hub.reconnect(&data, &id).unwrap();
        until("a real answer still changes it", || card(&hub, &data, &id).hook_issue.is_some().then_some(())).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_connect_finishing_while_its_server_signs_out_is_never_kept() {
        let t = TestApp::new("surface-gate-connect-logout");
        let data = t.data();
        let (hub, id, _, issuer) = signed_in(&t, &Universe::new()).await;
        sign_in_again(&hub, &data, &id, &issuer).await;
        let gate = hub.gate(crate::tools::links::CONNECT_INSERT, &id);
        hub.reconnect(&data, &id).unwrap();
        gate.reached().await;
        hub.logout(&data, &id).unwrap();
        gate.open();
        until("the connect made before signing out has finished", || hub.connect_idle(&id).then_some(())).await;
        assert!(hub.remote_for_test(&id).is_none(), "the connection made before signing out was never kept");
        assert_eq!(card(&hub, &data, &id).state, crate::tools::State::Auth, "the server still needs a sign-in");
        assert!(hub.auth_for_test(&id).is_none(), "and has no token store");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_hook_link_finishing_while_its_server_is_deleted_or_its_headers_change_is_never_kept() {
        let t = TestApp::new("surface-gate-link");
        let data = t.data();
        let (_universe, id, hub, addr) = connect_universe(&t, "Evren", Universe::new(), false).await;
        let gate = hub.gate(crate::tools::links::LINK_INSERT, &id);
        let turning = {
            let (hub, data, id) = (hub.clone(), Arc::clone(&data), id.clone());
            tokio::spawn(async move { hub.set_hook(&data, &id, true).await })
        };
        gate.reached().await;
        let changed: crate::tools::registry::ServerInput = serde_json::from_value(json!({ "id": id, "name": "Evren", "transport": { "type": "http", "url": format!("http://{addr}/mcp") }, "headers": [{ "key": "X-Evren", "value": "yeni" }] })).unwrap();
        hub.save(&data, &changed, 2).unwrap();
        let next = hub.gate(crate::tools::links::LINK_INSERT, &id);
        gate.open();
        turning.await.unwrap().unwrap();
        assert!(hub.hook_link(&id).is_none(), "a link made with the old headers is never kept");
        assert!(crate::tools::registry::find(&data, &id).unwrap().hook, "a header change keeps the permission");
        next.reached().await;
        next.open();
        until("a link with the new headers follows", || hub.hook_link(&id).map(|_| ())).await;

        let gate = hub.gate(crate::tools::links::LINK_INSERT, &id);
        hub.set_hook(&data, &id, false).await.unwrap();
        let turning = {
            let (hub, data, id) = (hub.clone(), Arc::clone(&data), id.clone());
            tokio::spawn(async move { hub.set_hook(&data, &id, true).await })
        };
        gate.reached().await;
        hub.delete(&data, &id).unwrap();
        gate.open();
        let _ = turning.await.unwrap();
        assert!(hub.hook_link(&id).is_none(), "a link made while its server was deleted is never kept");
        assert!(matches!(hub.readiness(&id), crate::tools::links::Readiness::Off));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_hook_link_being_made_shows_as_connecting_until_it_is_linked_and_the_screens_fixture_has_every_card_field() {
        let t = TestApp::new("surface-hook-connecting");
        let data = t.data();
        let (_universe, id, hub, _) = connect_universe(&t, "Oyun", Universe::new(), false).await;
        assert!(!card(&hub, &data, &id).hook_connecting, "with the permission off nothing is connecting");
        let gate = hub.gate(crate::tools::links::LINK_INSERT, &id);
        let turning = {
            let (hub, data, id) = (hub.clone(), Arc::clone(&data), id.clone());
            tokio::spawn(async move { hub.set_hook(&data, &id, true).await })
        };
        gate.reached().await;
        let linking = card(&hub, &data, &id);
        assert!(linking.hook && linking.hook_connecting && !linking.hook_linked && linking.hook_issue.is_none(), "while the link is made the card says it is connecting: {linking:?}");
        gate.open();
        turning.await.unwrap().unwrap();
        let linked = card(&hub, &data, &id);
        assert!(linked.hook_linked && !linked.hook_connecting && linked.hook_issue.is_none(), "once linked it no longer says connecting: {linked:?}");
        hub.set_hook(&data, &id, false).await.unwrap();
        assert!(!card(&hub, &data, &id).hook_connecting);

        let shown = serde_json::to_value(&linked).unwrap();
        let fixture: Value = serde_json::from_str(include_str!("../../../src/test/fixtures/backend.json")).unwrap();
        let keys = |v: &Value| v.as_object().map(|o| o.keys().cloned().collect::<std::collections::BTreeSet<_>>()).unwrap_or_default();
        let servers = fixture["tools_list"].as_array().expect("the screen's fixture lists servers");
        assert!(!servers.is_empty());
        for server in servers {
            assert_eq!(keys(server), keys(&shown), "the screen's fixture for {} has the fields the card really carries", server["id"]);
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_relink_during_a_browser_sign_in_never_rebuilds_the_token_store_from_old_credentials() {
        let t = TestApp::new("surface-oauth-relink-login");
        let data = t.data();
        let (hub, id, _, issuer) = signed_in(&t, &Universe::new()).await;
        sign_in_again(&hub, &data, &id, &issuer).await;
        let gate = hub.gate(crate::tools::links::LINK_AUTH, &id);
        let turning = {
            let (hub, data, id) = (hub.clone(), Arc::clone(&data), id.clone());
            tokio::spawn(async move { hub.set_hook(&data, &id, true).await })
        };
        gate.reached().await;
        tokio::time::timeout(Duration::from_secs(30), hub.login(&data, &id)).await.expect("the sign-in starts in time").expect("the browser sign-in starts");
        assert_eq!(card(&hub, &data, &id).state, crate::tools::State::Authorizing, "the browser sign-in has begun");
        gate.open();
        turning.await.unwrap().unwrap();
        assert!(hub.auth_for_test(&id).is_none() && hub.hook_link(&id).is_none(), "a link begun before the sign-in makes no token store and no link from the old credentials");
        assert_eq!(card(&hub, &data, &id).state, crate::tools::State::Authorizing, "the browser sign-in is still open");
        hub.relink(&id);
        until("the relink has finished", || (!hub.relinking(&id)).then_some(())).await;
        assert!(hub.auth_for_test(&id).is_none() && hub.hook_link(&id).is_none(), "nothing relinks while the server is signing in");
        hub.cancel(&id);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn helpers_of_one_run_from_mcp_and_the_app_report_back_in_separate_turns_the_mcp_one_quiet() {
        let s = Served::new("surface-mixed-report").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        api_engine(&data);
        let model = MockModel::start(
            &s.profile(),
            vec![
                MockModel::tool("m1", crate::agent::subagents::RUN, json!({ "tasks": [{ "title": "Sol", "prompt": "Sola bak" }, { "title": "Sağ", "prompt": "Sağa bak" }], "background": false })),
                MockModel::text(&["Rapor"]),
                MockModel::text(&["Rapor"]),
                MockModel::text(&["Tamam"]),
                MockModel::text(&["Yeni rapor"]),
                MockModel::text(&["Okudum"]),
                MockModel::text(&["Okudum"]),
            ],
            "Başlık",
        )
        .await;
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        let sent = call(&client, crate::serve::live::SEND, json!({ "text": "İki yardımcı", "wait": 60 }), None).await;
        let session = sent["conversation"].as_str().unwrap_or_else(|| panic!("{sent}")).to_string();
        settled_chat(&s.t, &session).await;
        let run: String = data.conn().unwrap().query_row("SELECT run_id FROM agent_helper_runs WHERE session_id = ?1 LIMIT 1", [&session], |r| r.get(0)).unwrap();
        data.conn().unwrap().execute("UPDATE agent_helper_runs SET delivered = 0 WHERE run_id = ?1", [&run]).unwrap();
        let made = crate::tools::hook::Origin { key: None, source: Some("chat".into()), job: None, metadata: None };
        crate::agent::subagents::message(s.t.handle(), &data, &run, 1, "Bir daha bak", false, true, &made).unwrap();
        let reports = || -> Vec<String> {
            crate::chat::store::messages(&data.conn().unwrap(), &session).unwrap().into_iter().filter(|m| m.role == "user" && m.content.to_string().contains("\"kind\":\"helpers\"")).map(|m| m.content.to_string()).collect()
        };
        until("both report-back turns ran", || (reports().len() == 2).then_some(())).await;
        settled_chat(&s.t, &session).await;
        let shown = reports();
        assert!(shown.iter().all(|r| r.contains("### Sol (") != r.contains("### Sağ (")), "each report-back turn carries one origin's helpers only: {shown:?}");
        assert!(shown[0].contains("### Sol (") && shown[1].contains("### Sağ ("), "in the order the helpers were started: {shown:?}");
        let hooked = until("the app helper's report is a hooked chat job", || universe.called(JOB_END).into_iter().find(|j| j["job"]["source"] == "chat" && j["job"]["conversation_id"] == session.as_str())).await;
        assert_eq!(universe.called(JOB_START).iter().filter(|j| j["job"]["source"] == "chat" && j["job"]["conversation_id"] == session.as_str()).count(), 1, "the MCP helper's report-back sends nothing");
        let asked = model_requests_text(&model);
        assert!(asked.contains("Sağa bak") || asked.contains("Bir daha bak"));
        assert_eq!(hooked["status"], "done");
        client.cancel().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_tool_start_that_never_reached_the_server_gets_no_tool_end_but_one_cut_after_it_was_accepted_does() {
        let t = TestApp::new("surface-hook-unsent-start");
        let data = t.data();
        let (universe, _, hub, addr) = universe_named(&t, "Evren").await;
        let (session, job, _turn) = hooked_chat(&t).await;
        let chat = crate::agent::Caller::Chat(session.clone());
        universe.lost_starts.store(2, std::sync::atomic::Ordering::SeqCst);
        let ran = hub.call(&data, &chat, "task_create", json!({ "title": "Gitmeyen" })).await;
        universe.lost_starts.store(0, std::sync::atomic::Ordering::SeqCst);
        assert_ne!(ran.is_error, Some(true), "the tool runs at once: {ran:?}");
        assert!(universe.called(TOOL_START).is_empty(), "the server never saw that tool_start");
        job.unwrap().finish("son", crate::chat::engine::End::Completed, None).await;
        until("the job ends", || universe.called(JOB_END).first().cloned()).await;
        assert!(universe.called(TOOL_END).is_empty(), "a server that never got the tool_start gets no tool_end for it: {:?}", order(&universe));

        let (session, job, _turn) = hooked_chat(&t).await;
        let chat = crate::agent::Caller::Chat(session.clone());
        *universe.hold.lock().unwrap() = true;
        let held = {
            let (hub, data, chat) = (hub.clone(), Arc::clone(&data), chat.clone());
            tokio::spawn(async move { hub.call(&data, &chat, "task_create", json!({ "title": "Kesilen" })).await })
        };
        let asked = until("the server accepted the tool_start and holds it", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["input"]["title"] == "Kesilen")).await;
        let back = restart(&universe, addr).await;
        assert_ne!(tokio::time::timeout(Duration::from_secs(5), held).await.expect("a cut reply lets the tool run").unwrap().is_error, Some(true));
        *back.hold.lock().unwrap() = false;
        job.unwrap().finish("son", crate::chat::engine::End::Completed, None).await;
        let end = until("the server that may have seen it gets its tool_end", || back.called(TOOL_END).into_iter().find(|e| e["tool"]["call_id"] == asked["tool"]["call_id"])).await;
        assert_eq!(end["tool"]["status"], "done");
    }

    fn running_pid(pid: u32) -> bool {
        let mut system = sysinfo::System::new().unwrap();
        let target = sysinfo::Pid::from_u32(pid);
        system.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[target]), true);
        system.process(target).is_some_and(|p| !matches!(p.status(), sysinfo::ProcessStatus::Zombie))
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_deleted_command_servers_process_exits_during_a_long_job() {
        let t = TestApp::new("surface-hook-stdio-delete");
        let data = t.data();
        let u = CommandUniverse::start(&t, "surface-hook-stdio-delete-server").await;
        let pid = u.hub.remote_for_test(&u.id).and_then(|r| r.pid()).expect("a command server has a process");
        let (session, job, _turn) = hooked_chat(&t).await;
        assert_eq!(u.told(JOB_START), 1);
        u.hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Önce" })).await;
        until("its tool_end", || (u.told(TOOL_END) == 1).then_some(())).await;
        u.hub.delete(&data, &u.id).unwrap();
        until("the deleted server's process exits while the job still runs", || (!running_pid(pid)).then_some(())).await;
        assert_ne!(u.hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "task_create", json!({ "title": "Sonra" })).await.is_error, Some(true));
        drop(job);
    }

    const ENGINES: [(crate::chat::Provider, &str, &str); 3] = [(crate::chat::Provider::Claude, "claude", "2.1.0 (Claude Code)"), (crate::chat::Provider::Codex, "codex", "codex-cli 1.0.0"), (crate::chat::Provider::Grok, "grok", "grok 2.0.25")];

    fn cli_engine(data: &crate::user_data::UserData, provider: crate::chat::Provider, name: &str, cli: &crate::testing::FakeCli) {
        crate::chat::engine::test_cli::set(name, Some(cli.exe.clone()));
        if provider == crate::chat::Provider::Codex {
            cli.reply(&["debug", "models"], "", Duration::ZERO);
        }
        let mut settings = crate::chat::load_settings(data).unwrap();
        settings.provider = provider;
        settings.codex_model = "gpt-test".into();
        settings.grok_model = "grok-test".into();
        crate::chat::save_settings(data, settings).unwrap();
    }

    fn engine_says(provider: crate::chat::Provider, text: &str, session: bool) -> String {
        let usage = json!({ "input_tokens": 12, "output_tokens": 3 });
        match provider {
            crate::chat::Provider::Claude => crate::testing::lines(&[
                json!({ "type": "system", "subtype": "init", "session_id": "oturum-c" }),
                json!({ "type": "assistant", "message": { "id": "m1", "model": "claude-test", "content": [{ "type": "text", "text": text }], "usage": usage } }),
                json!({ "type": "result", "subtype": "success", "is_error": false, "result": text, "session_id": "oturum-c", "num_turns": 1, "usage": usage }),
            ]),
            crate::chat::Provider::Codex => {
                let mut events = vec![json!({ "type": "item.completed", "item": { "id": "i1", "type": "agent_message", "text": text } }), json!({ "type": "turn.completed", "usage": usage })];
                if session {
                    events.insert(0, json!({ "type": "thread.started", "thread_id": "oturum-x" }));
                }
                crate::testing::lines(&events)
            }
            _ => crate::testing::lines(&[json!({ "type": "text", "data": text }), json!({ "type": "end", "stopReason": "end_turn", "sessionId": if session { "oturum-g" } else { "" }, "usage": usage })]),
        }
    }

    fn sse_chunks(body: &str) -> Vec<Value> {
        body.lines().filter_map(|l| l.strip_prefix("data: ")).filter_map(|l| serde_json::from_str::<Value>(l).ok()).collect()
    }

    fn weather() -> Value {
        json!({ "type": "function", "function": { "name": "get_weather", "description": "Bir şehrin havası", "parameters": { "type": "object", "properties": { "city": { "type": "string" } }, "required": ["city"] } } })
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn chat_completions_answer_through_claude_codex_and_grok_at_once_and_streamed() {
        let s = Served::new("surface-cli-answer").await;
        let data = s.t.data();
        crate::commands::chat::test_model::serve_memory(&s.profile()).await;
        let dir = crate::testing::TempDir::new("surface-cli-answer-engines");
        for (provider, name, version) in ENGINES {
            let cli = crate::testing::FakeCli::new(&dir.join(name), name, version, &engine_says(provider, "Merhaba, ben Elif.", provider == crate::chat::Provider::Claude), "", 0, false);
            cli_engine(&data, provider, name, &cli);
            let asked = json!({ "model": "blackshard", "user": "Ayşe", "temperature": 0.3, "max_tokens": 50, "stop": ["###"], "reasoning_effort": "low", "messages": [{ "role": "system", "content": "Sen bir asistansın." }, { "role": "user", "content": "Önceki soru" }, { "role": "assistant", "content": "Önceki cevap" }, { "role": "user", "content": "Sen kimsin?" }] });
            let answer = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&asked).send().await.unwrap();
            let status = answer.status();
            let body: Value = answer.json().await.unwrap();
            assert_eq!(status, 200, "{name}: {body}");
            assert_eq!(body["object"], "chat.completion", "{name}");
            assert_eq!(body["choices"][0]["message"]["content"], "Merhaba, ben Elif.", "{name}: {body}");
            assert_eq!(body["choices"][0]["finish_reason"], "stop", "{name}");
            assert_eq!((body["usage"]["prompt_tokens"].as_u64(), body["usage"]["completion_tokens"].as_u64(), body["usage"]["total_tokens"].as_u64()), (Some(12), Some(3), Some(15)), "{name}: the engine's own count: {body}");
            let prompt = cli.stdin();
            assert!(prompt.contains("Sen kimsin?") && prompt.contains("Önceki cevap") && !prompt.contains("Sen bir asistansın."), "{name}: the request's history reaches the engine, a client's system prompt doesn't: {prompt}");
            let turn = cli.calls().into_iter().rfind(|c| c.first().map(String::as_str) != Some("--version")).unwrap_or_default();
            assert!(!turn.iter().any(|a| a == "--temperature" || a.contains("###")), "{name}: knobs the engine has no flag for are left out: {turn:?}");
            if provider == crate::chat::Provider::Claude {
                assert!(turn.windows(2).any(|w| w[0] == "--effort" && w[1] == "low"), "the reasoning effort is passed on: {turn:?}");
            }
            let streamed = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "stream": true, "stream_options": { "include_usage": true }, "messages": [{ "role": "user", "content": "Akış" }] })).send().await.unwrap().text().await.unwrap();
            let chunks = sse_chunks(&streamed);
            let text: String = chunks.iter().filter_map(|c| c["choices"][0]["delta"]["content"].as_str()).collect();
            assert_eq!(text, "Merhaba, ben Elif.", "{name}: {streamed}");
            assert!(chunks.iter().all(|c| c["object"] == "chat.completion.chunk"), "{name}: {streamed}");
            assert!(chunks.iter().any(|c| c["choices"][0]["finish_reason"] == "stop") && chunks.iter().any(|c| c["usage"]["total_tokens"] == 15), "{name}: {streamed}");
            assert!(streamed.trim_end().ends_with("data: [DONE]"), "{name}");
        }
        let kept = crate::testing::FakeCli::new(&dir.join("codex-session"), "codex", "codex-cli 1.0.0", &engine_says(crate::chat::Provider::Codex, "Tamam.", true), "", 0, false);
        cli_engine(&data, crate::chat::Provider::Codex, "codex", &kept);
        kept.reply(&["delete", "--force", "oturum-x"], "", Duration::ZERO);
        let (status, _) = s.post("/v1/chat/completions", json!({ "model": "blackshard", "messages": [{ "role": "user", "content": "Tek sefer" }] })).await;
        assert_eq!(status, 200);
        let deleted = || kept.calls().into_iter().filter(|c| c.first().map(String::as_str) == Some("delete") && c.iter().any(|a| a == "oturum-x")).count();
        until("the engine's session of a stateless request is forgotten in both homes", || (deleted() == 2).then_some(())).await;
        let left: Vec<String> = std::fs::read_dir(crate::chat::chat_dir(&data)).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.starts_with("system-api")).collect();
        assert!(left.is_empty(), "every turn's prompt file is removed: {left:?}");
        assert_eq!(crate::serve::active_for_test(&s.profile()), 0);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_client_function_is_handed_back_as_tool_calls_by_every_engine_and_its_result_continues_the_turn() {
        let s = Served::new("surface-cli-functions").await;
        let data = s.t.data();
        crate::commands::chat::test_model::serve_memory(&s.profile()).await;
        let dir = crate::testing::TempDir::new("surface-cli-functions-engines");
        for (provider, name, version) in ENGINES {
            let calling = crate::testing::FakeCli::tool_caller(&dir.join(format!("{name}-call")), name, version, &engine_says(provider, "Sonucu bekliyorum.", false), "get_weather", json!({ "city": "İzmir" }));
            cli_engine(&data, provider, name, &calling);
            let question = json!({ "role": "user", "content": "İzmir'de hava nasıl?" });
            let handed = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "tools": [weather()], "messages": [question.clone()] })).send().await.unwrap();
            let status = handed.status();
            let handed: Value = handed.json().await.unwrap();
            assert_eq!(status, 200, "{name}: {handed}");
            assert_eq!(handed["choices"][0]["finish_reason"], "tool_calls", "{name}: {handed}");
            assert!(handed["choices"][0]["message"]["content"].is_null(), "{name}: the engine's words after the call never reach the client: {handed}");
            let call = handed["choices"][0]["message"]["tool_calls"][0].clone();
            assert_eq!((call["type"].as_str(), call["function"]["name"].as_str()), (Some("function"), Some("get_weather")), "{name}: {handed}");
            let arguments: Value = serde_json::from_str(call["function"]["arguments"].as_str().unwrap()).unwrap();
            assert_eq!(arguments["city"], "İzmir", "{name}");
            assert!(calling.result().is_some_and(|r| r["result"]["isError"] != json!(true)), "{name}: the engine's call was answered: {:?}", calling.result());
            let answering = crate::testing::FakeCli::new(&dir.join(format!("{name}-answer")), name, version, &engine_says(provider, "İzmir'de hava 24 derece.", false), "", 0, false);
            cli_engine(&data, provider, name, &answering);
            let id = call["id"].as_str().unwrap();
            let followed = json!({ "model": "blackshard", "tools": [weather()], "messages": [question.clone(), { "role": "assistant", "content": null, "tool_calls": [call.clone()] }, { "role": "tool", "tool_call_id": id, "content": "24 derece, güneşli" }] });
            let answer: Value = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&followed).send().await.unwrap().json().await.unwrap();
            assert_eq!(answer["choices"][0]["message"]["content"], "İzmir'de hava 24 derece.", "{name}: {answer}");
            assert_eq!(answer["choices"][0]["finish_reason"], "stop", "{name}");
            let prompt = answering.stdin();
            assert!(prompt.contains("24 derece, güneşli") && prompt.contains("get_weather") && prompt.contains("İzmir'de hava nasıl?"), "{name}: the result and the call it answers reach the engine: {prompt}");
        }
        let streaming = crate::testing::FakeCli::tool_caller(&dir.join("claude-stream"), "claude", "2.1.0 (Claude Code)", &engine_says(crate::chat::Provider::Claude, "Bekliyorum.", false), "get_weather", json!({ "city": "Bursa" }));
        cli_engine(&data, crate::chat::Provider::Claude, "claude", &streaming);
        let streamed = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "stream": true, "stream_options": { "include_usage": true }, "tools": [weather()], "tool_choice": { "type": "function", "function": { "name": "get_weather" } }, "messages": [{ "role": "user", "content": "Bursa?" }] })).send().await.unwrap().text().await.unwrap();
        let chunks = sse_chunks(&streamed);
        let delta = chunks.iter().find_map(|c| c["choices"][0]["delta"]["tool_calls"].as_array().cloned()).expect("the call comes as a tool_calls delta");
        assert_eq!((delta[0]["index"].as_u64(), delta[0]["function"]["name"].as_str()), (Some(0), Some("get_weather")), "{streamed}");
        assert!(chunks.iter().any(|c| c["choices"][0]["finish_reason"] == "tool_calls") && !streamed.contains("Bekliyorum") && streamed.trim_end().ends_with("data: [DONE]"), "{streamed}");
        let told = crate::testing::FakeCli::new(&dir.join("claude-told"), "claude", "2.1.0 (Claude Code)", &engine_says(crate::chat::Provider::Claude, "Tamam.", false), "", 0, false);
        cli_engine(&data, crate::chat::Provider::Claude, "claude", &told);
        let (status, _) = s.post("/v1/chat/completions", json!({ "model": "blackshard", "tools": [weather()], "tool_choice": "required", "response_format": { "type": "json_object" }, "messages": [{ "role": "user", "content": "Bursa?" }] })).await;
        assert_eq!(status, 200);
        let prompt = told.stdin();
        assert!(prompt.contains("`mcp__tools__get_weather`") && prompt.contains("JSON"), "the instructions name the engine's own tool name and ask for JSON: {prompt}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn every_engine_works_under_the_api_job_with_source_api_and_the_key_as_owner() {
        let s = Served::new("surface-cli-hooks").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        crate::commands::chat::test_model::serve_memory(&s.profile()).await;
        let key = s.key_id();
        let dir = crate::testing::TempDir::new("surface-cli-hooks-engines");
        for (provider, name, version) in ENGINES {
            let title = format!("{name} işi");
            let cli = crate::testing::FakeCli::tool_caller(&dir.join(name), name, version, &engine_says(provider, "Yaptım.", false), "task_create", json!({ "title": title }));
            cli_engine(&data, provider, name, &cli);
            let answer = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "metadata": { "motor": name }, "messages": [{ "role": "user", "content": "Bir iş aç" }] })).send().await.unwrap();
            let status = answer.status();
            let body: Value = answer.json().await.unwrap();
            assert_eq!(status, 200, "{name}: {body}");
            assert_eq!(body["choices"][0]["message"]["content"], "Yaptım.", "{name}");
            let begun = until("the API job starts", || universe.called(JOB_START).into_iter().find(|j| j["job"]["metadata"]["motor"] == name)).await;
            assert_eq!((begun["job"]["source"].as_str(), begun["job"]["owner"]["type"].as_str(), begun["job"]["owner"]["key_id"].as_str()), (Some("api"), Some("key"), Some(key.as_str())), "{name}: {begun}");
            let tool = until("the engine's tool call is hooked", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["input"]["title"] == title.as_str())).await;
            assert_eq!((tool["tool"]["name"].as_str(), tool["job"]["id"].as_str(), tool["job"]["source"].as_str()), (Some("task_create"), begun["job"]["id"].as_str(), Some("api")), "{name}: {tool}");
            let ended = until("the API job ends", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == begun["job"]["id"])).await;
            assert_eq!(ended["status"], "done", "{name}: {ended}");
            let made: i64 = data.conn().unwrap().query_row("SELECT COUNT(*) FROM agent_tasks WHERE title = ?1", [&title], |r| r.get(0)).unwrap();
            assert_eq!(made, 1, "{name}: the tool ran for the API caller");
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_client_that_leaves_stops_every_engine_within_a_second() {
        let s = Served::new("surface-cli-leave").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        crate::commands::chat::test_model::serve_memory(&s.profile()).await;
        let dir = crate::testing::TempDir::new("surface-cli-leave-engines");
        let mut cases: Vec<(crate::chat::Provider, &str, &str, bool)> = ENGINES.iter().map(|(p, n, v)| (*p, *n, *v, true)).collect();
        cases.push((crate::chat::Provider::Claude, "claude", "2.1.0 (Claude Code)", false));
        for (n, (provider, name, version, stream)) in cases.into_iter().enumerate() {
            let cli = crate::testing::FakeCli::new(&dir.join(format!("{name}-{n}")), name, version, "", "", 0, true);
            cli_engine(&data, provider, name, &cli);
            let tag = format!("{name}-{n}");
            let request = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "stream": stream, "metadata": { "ayrilan": tag }, "messages": [{ "role": "user", "content": "Uzun düşün" }] }));
            let pending = tokio::spawn(async move {
                let response = request.send().await.unwrap();
                if stream {
                    let mut response = response;
                    while response.chunk().await.ok().flatten().is_some() {}
                }
            });
            let begun = until("the API job starts", || universe.called(JOB_START).into_iter().find(|j| j["job"]["metadata"]["ayrilan"] == tag.as_str())).await;
            until("the engine runs", || cli.calls().into_iter().find(|c| c.first().map(String::as_str) != Some("--version"))).await;
            tokio::time::sleep(Duration::from_millis(300)).await;
            let left = std::time::Instant::now();
            pending.abort();
            let ended = until("leaving stops the turn", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == begun["job"]["id"])).await;
            assert!(left.elapsed() < Duration::from_secs(1), "{name} (stream {stream}) stopped within a second: {:?}", left.elapsed());
            assert_eq!(ended["status"], "stopped", "{name}: {ended}");
        }
        until("no request is left running", || (crate::serve::active_for_test(&s.profile()) == 0).then_some(())).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_job_begun_while_a_restarted_universe_is_still_booting_waits_for_the_next_attempt_and_is_hooked() {
        use std::sync::atomic::Ordering::SeqCst;
        let t = TestApp::new("surface-hook-booting");
        let data = t.data();
        let (mut universe, id, hub, addr) = universe_named(&t, "Evren").await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Açılırken", 1).unwrap().id;
        for round in 0..8 {
            universe.refuse.store(true, SeqCst);
            universe = restart(&universe, addr).await;
            let refused = universe.refused.load(SeqCst);
            let link = hub.hook_link(&id).unwrap_or_else(|| panic!("round {round}: linked before the restart: {:?}", hub.readiness(&id)));
            hub.rebuild(&id, &link);
            until("the first attempt fails while the universe boots", || (universe.refused.load(SeqCst) > refused).then_some(())).await;
            let before = universe.called(JOB_START).len();
            let job = {
                let (data, session) = (Arc::clone(&data), session.clone());
                tokio::spawn(async move { crate::tools::hook::begin(&data, chat_job(&session)).await.1 })
            };
            universe.refuse.store(false, SeqCst);
            let job = job.await.unwrap();
            assert_eq!(universe.called(JOB_START).len(), before + 1, "round {round}: a job begun during the retry backoff waits for the next attempt and is hooked: {:?}", hub.readiness(&id));
            let begun = universe.called(JOB_START).last().unwrap()["job"]["id"].clone();
            drop(job);
            until("its job_end", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == begun)).await;
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_job_begun_while_its_server_is_back_but_its_last_connect_failed_reconnects_it_and_is_hooked() {
        use std::sync::atomic::Ordering::SeqCst;
        let t = TestApp::new("surface-hook-error-back");
        let data = t.data();
        let (universe, id, hub) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Geri", 1).unwrap().id;
        for round in 0..8 {
            universe.refuse.store(true, SeqCst);
            hub.set_enabled(&data, &id, false).unwrap();
            hub.set_enabled(&data, &id, true).unwrap();
            until("the connect fails while the universe refuses", || (card(&hub, &data, &id).state == crate::tools::State::Error).then_some(())).await;
            assert!(hub.hook_link(&id).is_none(), "round {round}");
            universe.refuse.store(false, SeqCst);
            let before = universe.called(JOB_START).len();
            let (_, job) = crate::tools::hook::begin(&data, chat_job(&session)).await;
            assert_eq!(universe.called(JOB_START).len(), before + 1, "round {round}: within tool_reconnect_seconds of the failed connect, a job still reconnects the server that is back and is hooked: {:?}", hub.readiness(&id));
            let begun = universe.called(JOB_START).last().unwrap()["job"]["id"].clone();
            drop(job);
            until("its job_end", || universe.called(JOB_END).into_iter().find(|j| j["job"]["id"] == begun)).await;
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn turning_the_permission_on_during_a_browser_sign_in_leaves_the_server_out_of_jobs_and_the_card_says_so() {
        let t = TestApp::new("surface-hook-on-signing-in");
        let data = t.data();
        let (hub, id, _, issuer) = signed_in(&t, &Universe::new()).await;
        sign_in_again(&hub, &data, &id, &issuer).await;
        let url = tokio::time::timeout(Duration::from_secs(30), hub.login(&data, &id)).await.expect("the sign-in starts in time").expect("the browser sign-in starts");
        assert!(url.contains("/authorize"), "{url}");
        assert_eq!(card(&hub, &data, &id).state, crate::tools::State::Authorizing, "the browser sign-in has begun");
        hub.set_hook(&data, &id, true).await.unwrap();
        assert!(matches!(hub.readiness(&id), crate::tools::links::Readiness::Down(crate::tools::links::Down::Server)), "a server that is signing in is down for hooks: {:?}", hub.readiness(&id));
        assert_eq!(card(&hub, &data, &id).hook_issue.as_deref(), Some(crate::t!("core.tools.hook.server_down").as_str()), "and its card says so");
        let texts: Vec<String> = crate::i18n::Lang::ALL.iter().map(|lang| crate::i18n::tf_in(*lang, "core.tools.hook.server_down", &[])).collect();
        assert!(texts.iter().all(|t| !t.is_empty() && t != "core.tools.hook.server_down") && texts[0] != texts[1], "in Turkish and English: {texts:?}");
        let started = std::time::Instant::now();
        let (_session, job, _turn) = hooked_chat(&t).await;
        assert!(started.elapsed() < Duration::from_secs(2), "a job never waits for a server that is signing in: {:?}", started.elapsed());
        drop(job);
        hub.cancel(&id);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn what_the_engine_wrote_before_a_function_call_comes_with_it_and_the_older_functions_get_their_own_shape() {
        let s = Served::new("surface-cli-before-call").await;
        let data = s.t.data();
        api_engine(&data);
        let calling = || vec![
            json!({ "choices": [{ "delta": { "content": "Hemen bakıyorum." } }] }),
            json!({ "choices": [{ "delta": { "tool_calls": [{ "index": 0, "id": "w1", "function": { "name": "get_weather", "arguments": "{\"city\":\"İzmir\"}" } }] } }] }),
            json!({ "choices": [{ "delta": {}, "finish_reason": "tool_calls" }] }),
        ];
        let ask = |body: Value| s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&body).send();
        let question = json!([{ "role": "user", "content": "İzmir'de hava nasıl?" }]);
        let _model = MockModel::start(&s.profile(), vec![calling(), MockModel::text(&["Sonra yazılan"])], "Başlık").await;
        let plain: Value = ask(json!({ "model": "blackshard", "tools": [weather()], "messages": question })).await.unwrap().json().await.unwrap();
        assert_eq!((plain["choices"][0]["finish_reason"].as_str(), plain["choices"][0]["message"]["content"].as_str()), (Some("tool_calls"), Some("Hemen bakıyorum.")), "{plain}");
        assert_eq!(plain["choices"][0]["message"]["tool_calls"][0]["function"]["name"], "get_weather");
        let _model = MockModel::start(&s.profile(), vec![calling(), MockModel::text(&["Sonra yazılan"])], "Başlık").await;
        let streamed = ask(json!({ "model": "blackshard", "stream": true, "tools": [weather()], "messages": question })).await.unwrap().text().await.unwrap();
        let chunks = sse_chunks(&streamed);
        let said: String = chunks.iter().filter_map(|c| c["choices"][0]["delta"]["content"].as_str()).collect();
        let call_at = chunks.iter().position(|c| c["choices"][0]["delta"]["tool_calls"].is_array()).expect("the call is streamed");
        let said_at = chunks.iter().position(|c| c["choices"][0]["delta"]["content"] == "Hemen bakıyorum.").expect("the words before it too");
        assert!(said == "Hemen bakıyorum." && said_at < call_at && !streamed.contains("Sonra yazılan"), "{streamed}");
        let old = json!([{ "name": "get_weather", "description": "Bir şehrin havası", "parameters": { "type": "object", "properties": { "city": { "type": "string" } } } }]);
        let _model = MockModel::start(&s.profile(), vec![calling(), MockModel::text(&["Sonra yazılan"])], "Başlık").await;
        let legacy: Value = ask(json!({ "model": "blackshard", "functions": old, "function_call": "auto", "messages": question })).await.unwrap().json().await.unwrap();
        let message = &legacy["choices"][0]["message"];
        assert_eq!((legacy["choices"][0]["finish_reason"].as_str(), message["function_call"]["name"].as_str(), message.get("tool_calls").is_none(), message["content"].as_str()), (Some("function_call"), Some("get_weather"), true, Some("Hemen bakıyorum.")), "{legacy}");
        assert_eq!(serde_json::from_str::<Value>(message["function_call"]["arguments"].as_str().unwrap()).unwrap()["city"], "İzmir");
        let _model = MockModel::start(&s.profile(), vec![calling(), MockModel::text(&["Sonra yazılan"])], "Başlık").await;
        let legacy_stream = ask(json!({ "model": "blackshard", "stream": true, "functions": old, "messages": question })).await.unwrap().text().await.unwrap();
        let chunks = sse_chunks(&legacy_stream);
        assert!(chunks.iter().any(|c| c["choices"][0]["delta"]["function_call"]["name"] == "get_weather") && chunks.iter().any(|c| c["choices"][0]["finish_reason"] == "function_call"), "{legacy_stream}");
        let _model = MockModel::start(&s.profile(), vec![MockModel::text(&["İzmir'de hava 24 derece."])], "Başlık").await;
        let answered: Value = ask(json!({ "model": "blackshard", "functions": old, "messages": [question[0].clone(), { "role": "assistant", "content": null, "function_call": message["function_call"].clone() }, { "role": "function", "name": "get_weather", "content": "24 derece" }] })).await.unwrap().json().await.unwrap();
        assert_eq!(answered["choices"][0]["message"]["content"], "İzmir'de hava 24 derece.", "{answered}");

        crate::commands::chat::test_model::set(&s.profile(), None);
        crate::commands::chat::test_model::serve_memory(&s.profile()).await;
        let dir = crate::testing::TempDir::new("surface-cli-before-call-engine");
        let before = crate::testing::lines(&[json!({ "type": "assistant", "message": { "id": "m1", "model": "claude-test", "content": [{ "type": "text", "text": "Bir bakayım, İzmir için." }, { "type": "tool_use", "id": "t1", "name": "mcp__tools__get_weather", "input": { "city": "İzmir" } }], "usage": { "input_tokens": 1, "output_tokens": 1 } } })]);
        let claude = crate::testing::FakeCli::tool_caller_after(&dir, "claude", "2.1.0 (Claude Code)", &before, &engine_says(crate::chat::Provider::Claude, "Sonra yazılan", false), "get_weather", json!({ "city": "İzmir" }));
        cli_engine(&data, crate::chat::Provider::Claude, "claude", &claude);
        let engine: Value = ask(json!({ "model": "blackshard", "tools": [weather()], "messages": question })).await.unwrap().json().await.unwrap();
        assert_eq!((engine["choices"][0]["finish_reason"].as_str(), engine["choices"][0]["message"]["content"].as_str()), (Some("tool_calls"), Some("Bir bakayım, İzmir için.")), "a CLI engine's words before the call come along too: {engine}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_function_call_that_never_reaches_the_client_leaves_the_real_answer_whole() {
        let s = Served::new("surface-call-not-handed").await;
        let data = s.t.data();
        api_engine(&data);
        let ask = |body: Value| s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&body).send();
        let question = json!([{ "role": "user", "content": "İzmir'de hava nasıl?" }]);
        let answer = "İzmir'de hava 24 derece, güneşli.";
        let cut = || vec![
            json!({ "choices": [{ "delta": { "content": "Bakıyorum." } }] }),
            json!({ "choices": [{ "delta": { "tool_calls": [{ "index": 0, "id": "w1", "function": { "name": "get_weather", "arguments": "{\"city\":\"İz" } }] } }] }),
            json!({ "choices": [{ "delta": {}, "finish_reason": "length" }] }),
        ];
        let handed = || vec![
            json!({ "choices": [{ "delta": { "content": "Şimdi tam haliyle soruyorum." } }] }),
            json!({ "choices": [{ "delta": { "tool_calls": [{ "index": 0, "id": "w2", "function": { "name": "get_weather", "arguments": "{\"city\":\"İzmir\"}" } }] } }] }),
            json!({ "choices": [{ "delta": {}, "finish_reason": "tool_calls" }] }),
        ];
        let streamed = |body: String| {
            let chunks = sse_chunks(&body);
            let said: String = chunks.iter().filter_map(|c| c["choices"][0]["delta"]["content"].as_str()).collect();
            let reason = chunks.iter().find_map(|c| c["choices"][0]["finish_reason"].as_str().map(str::to_string));
            let called = chunks.iter().find_map(|c| c["choices"][0]["delta"]["tool_calls"][0]["function"]["name"].as_str().map(str::to_string));
            (said, reason, called)
        };

        let _model = MockModel::start(&s.profile(), vec![cut(), MockModel::text(&[answer])], "Başlık").await;
        let plain: Value = ask(json!({ "model": "blackshard", "tools": [weather()], "messages": question })).await.unwrap().json().await.unwrap();
        assert_eq!((plain["choices"][0]["finish_reason"].as_str(), plain["choices"][0]["message"]["content"].as_str()), (Some("stop"), Some(answer)), "a call cut at the length limit is never handed, so the answer after it is the reply: {plain}");
        assert!(plain["choices"][0]["message"].get("tool_calls").is_none_or(Value::is_null), "{plain}");
        let _model = MockModel::start(&s.profile(), vec![cut(), MockModel::text(&[answer])], "Başlık").await;
        let body = ask(json!({ "model": "blackshard", "stream": true, "tools": [weather()], "messages": question })).await.unwrap().text().await.unwrap();
        assert_eq!(streamed(body.clone()), (answer.to_string(), Some("stop".to_string()), None), "{body}");

        let _model = MockModel::start(&s.profile(), vec![cut(), handed(), MockModel::text(&["Sonra yazılan"])], "Başlık").await;
        let plain: Value = ask(json!({ "model": "blackshard", "tools": [weather()], "messages": question })).await.unwrap().json().await.unwrap();
        assert_eq!((plain["choices"][0]["finish_reason"].as_str(), plain["choices"][0]["message"]["content"].as_str()), (Some("tool_calls"), Some("Şimdi tam haliyle soruyorum.")), "a call handed after a cut one carries its own words: {plain}");
        assert_eq!(serde_json::from_str::<Value>(plain["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"].as_str().unwrap()).unwrap()["city"], "İzmir");
        let _model = MockModel::start(&s.profile(), vec![cut(), handed(), MockModel::text(&["Sonra yazılan"])], "Başlık").await;
        let body = ask(json!({ "model": "blackshard", "stream": true, "tools": [weather()], "messages": question })).await.unwrap().text().await.unwrap();
        assert_eq!(streamed(body.clone()), ("Şimdi tam haliyle soruyorum.".to_string(), Some("tool_calls".to_string()), Some("get_weather".to_string())), "{body}");
        assert!(!body.contains("Sonra yazılan") && !body.contains("Bakıyorum."), "{body}");

        crate::commands::chat::test_model::set(&s.profile(), None);
        crate::commands::chat::test_model::serve_memory(&s.profile()).await;
        let dir = crate::testing::TempDir::new("surface-call-not-handed-engine");
        let usage = json!({ "input_tokens": 12, "output_tokens": 3 });
        let refused = crate::testing::lines(&[
            json!({ "type": "system", "subtype": "init", "session_id": "oturum-c" }),
            json!({ "type": "assistant", "message": { "id": "m1", "model": "claude-test", "content": [{ "type": "text", "text": "Bir bakayım." }, { "type": "tool_use", "id": "t1", "name": "mcp__tools__get_weather", "input": { "city": "İzmir" } }], "usage": usage } }),
            json!({ "type": "user", "message": { "content": [{ "type": "tool_result", "tool_use_id": "t1", "content": [{ "type": "text", "text": "İzin verilmedi" }], "is_error": true }] } }),
            json!({ "type": "assistant", "message": { "id": "m2", "model": "claude-test", "content": [{ "type": "text", "text": answer }], "usage": usage } }),
            json!({ "type": "result", "subtype": "success", "is_error": false, "result": answer, "session_id": "oturum-c", "num_turns": 2, "usage": usage }),
        ]);
        let claude = crate::testing::FakeCli::new(&dir.join("claude"), "claude", "2.1.0 (Claude Code)", &refused, "", 0, false);
        cli_engine(&data, crate::chat::Provider::Claude, "claude", &claude);
        let plain: Value = ask(json!({ "model": "blackshard", "tools": [weather()], "messages": question })).await.unwrap().json().await.unwrap();
        assert_eq!((plain["choices"][0]["finish_reason"].as_str(), plain["choices"][0]["message"]["content"].as_str()), (Some("stop"), Some(answer)), "a call the engine refused before the function server is not handed: {plain}");
        let body = ask(json!({ "model": "blackshard", "stream": true, "tools": [weather()], "messages": question })).await.unwrap().text().await.unwrap();
        assert_eq!(streamed(body.clone()), (answer.to_string(), Some("stop".to_string()), None), "{body}");

        let before = crate::testing::lines(&[json!({ "type": "assistant", "message": { "id": "m1", "model": "claude-test", "content": [{ "type": "text", "text": "Bir bakayım, İzmir için." }, { "type": "tool_use", "id": "t1", "name": "mcp__tools__get_weather", "input": { "city": "İzmir" } }], "usage": usage } })]);
        let calling = crate::testing::FakeCli::tool_caller_after(&dir.join("claude-call"), "claude", "2.1.0 (Claude Code)", &before, &crate::testing::lines(&[json!({ "type": "assistant", "message": { "id": "m2", "model": "claude-test", "content": [{ "type": "text", "text": "Sonra yazılan" }], "usage": usage } })]), "get_weather", json!({ "city": "İzmir" }));
        cli_engine(&data, crate::chat::Provider::Claude, "claude", &calling);
        let body = ask(json!({ "model": "blackshard", "stream": true, "tools": [weather()], "messages": question })).await.unwrap().text().await.unwrap();
        assert_eq!(streamed(body.clone()), ("Bir bakayım, İzmir için.".to_string(), Some("tool_calls".to_string()), Some("get_weather".to_string())), "a CLI call that is handed still ends the turn: {body}");
    }

    fn speaking_key(data: &crate::user_data::UserData, name: &str, speaker: &str) -> crate::serve::store::CreatedKey {
        let conn = data.conn().unwrap();
        let made = crate::serve::store::create_key(&conn, name, crate::serve::store::KeyLimits { rate_limit: None, expires_at: None }, 1).unwrap();
        crate::serve::store::set_key_speaker(&conn, &made.key.id, Some(speaker)).unwrap();
        made
    }

    fn tools_named(request: &Value) -> Vec<String> {
        request["tools"].as_array().into_iter().flatten().filter_map(|t| t["function"]["name"].as_str().or_else(|| t["name"].as_str()).map(str::to_string)).collect()
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_request_that_opts_into_questions_asks_in_its_own_conversation_and_only_its_key_sees_and_answers() {
        let s = Served::new("surface-api-questions").await;
        let data = s.t.data();
        api_engine(&data);
        let mert = speaking_key(&data, "Mert'in", "Mert");
        let ayse = speaking_key(&data, "Ayşe'nin", "Ayşe");
        let asked = json!({ "questions": [{ "question": "Çay mı kahve mi?", "header": "İçecek", "options": [{ "label": "Çay", "description": "Demli" }, { "label": "Kahve" }] }] });
        let model = MockModel::start(&s.profile(), vec![MockModel::text(&["Tamam."]), MockModel::tool("q1", crate::agent::conversation::ASK, asked.clone()), MockModel::text(&["Çay geliyor."])], "Başlık").await;
        let complete = |secret: String, body: Value| {
            let (http, base) = (s.http.clone(), s.base.clone());
            tokio::spawn(async move {
                let response = http.post(format!("{base}/v1/chat/completions")).bearer_auth(&secret).json(&body).send().await.unwrap();
                (response.status().as_u16(), response.json::<Value>().await.unwrap_or(Value::Null))
            })
        };
        let (status, plain) = complete(mert.secret.clone(), json!({ "model": "blackshard", "messages": [{ "role": "user", "content": "Selam" }] })).await.unwrap();
        assert_eq!(status, 200, "{plain}");
        let silent: Vec<Value> = model.requests.lock().unwrap().drain(..).filter(|r| r.get("tools").is_some()).collect();
        assert!(!silent.is_empty(), "the model was asked");
        for request in &silent {
            assert!(!tools_named(request).iter().any(|n| n.contains("ask_user")), "without the opt-in no ask_user is offered: {:?}", tools_named(request));
            assert!(!request["messages"].to_string().contains("`ask_user`"), "and the prompt never promises it");
            assert!(tools_named(request).iter().any(|n| n.contains("stay_silent")), "silence stays as it was");
        }
        let (status, wrong) = complete(mert.secret.clone(), json!({ "model": "blackshard", "questions": "yes", "messages": [{ "role": "user", "content": "Selam" }] })).await.unwrap();
        assert_eq!((status, wrong["error"]["code"].as_str()), (400, Some("invalid_parameter")), "{wrong}");
        let hub = s.t.state().tools_for(&s.profile()).unwrap();
        let waiting = complete(mert.secret.clone(), json!({ "model": "blackshard", "questions": true, "messages": [{ "role": "user", "content": "Ne içsem?" }] }));
        let question = until("the clone asks", || hub.questions().pending().into_iter().next()).await;
        let work = crate::db::get_setting(&data.conn().unwrap(), &format!("serve.work.{}", mert.key.id)).unwrap().unwrap();
        assert_eq!(question.session_id, work, "the question waits in the key's own conversation");
        let offered: Vec<Value> = model.requests.lock().unwrap().iter().filter(|r| r.get("tools").is_some()).cloned().collect();
        assert!(offered.iter().any(|r| tools_named(r).iter().any(|n| n.contains("ask_user")) && r["messages"].to_string().contains("`ask_user`")), "the opted-in request is offered ask_user and told about it");
        let (status, mine) = s.get_as(&mert.secret, "/v1/questions").await;
        assert_eq!(status, 200);
        let item = mine["questions"].as_array().unwrap().iter().find(|q| q["id"] == question.id.as_str()).cloned().unwrap_or_else(|| panic!("the key sees its question: {mine}"));
        assert_eq!((item["conversation"].as_str(), item["sessionId"].as_str()), (Some(work.as_str()), Some(work.as_str())));
        assert_eq!((item["questions"][0]["question"].as_str(), item["questions"][0]["header"].as_str(), item["questions"][0]["options"][0]["label"].as_str(), item["questions"][0]["options"][0]["description"].as_str(), item["questions"][0]["multiSelect"].as_bool()), (Some("Çay mı kahve mi?"), Some("İçecek"), Some("Çay"), Some("Demli"), Some(false)), "{item}");
        assert!(item["createdAt"].as_i64().is_some(), "{item}");
        let (_, theirs) = s.get_as(&ayse.secret, "/v1/questions").await;
        assert!(theirs["questions"].as_array().unwrap().is_empty(), "another key never sees it: {theirs}");
        let answer = |secret: &str, body: Value| s.http.post(format!("{}/v1/questions/{}/answer", s.base, question.id)).bearer_auth(secret).json(&body).send();
        assert_eq!(answer(&ayse.secret, json!({ "answers": [{ "choices": ["Kahve"] }] })).await.unwrap().status().as_u16(), 404, "nor answers it");
        let changed = |page: &Value| page["events"].as_array().unwrap().iter().any(|e| e["data"]["resource"] == "questions" && e["conversation"] == work.as_str());
        let (_, heard) = s.get_as(&mert.secret, "/v1/events?kinds=resource.changed").await;
        assert!(changed(&heard), "the key hears its question change: {heard}");
        let (_, unheard) = s.get_as(&ayse.secret, "/v1/events?kinds=resource.changed").await;
        assert!(!changed(&unheard), "another key doesn't: {unheard}");
        let (_, asked_events) = s.get_as(&mert.secret, "/v1/events?kinds=question").await;
        assert!(asked_events["events"].as_array().unwrap().iter().any(|e| e["kind"] == "question.asked"), "{asked_events}");
        let done = answer(&mert.secret, json!({ "answers": [{ "choices": ["Çay"] }] })).await.unwrap();
        assert_eq!(done.status().as_u16(), 200);
        let done: Value = done.json().await.unwrap();
        assert_eq!((done["answered"].as_bool(), done["conversation"].as_str()), (Some(true), Some(work.as_str())));
        let (status, reply) = tokio::time::timeout(Duration::from_secs(60), waiting).await.expect("the turn goes on after the answer").unwrap();
        assert_eq!(status, 200, "{reply}");
        assert_eq!(reply["choices"][0]["message"]["content"].as_str(), Some("Çay geliyor."), "{reply}");
        let told = model.requests.lock().unwrap().iter().map(|r| r.to_string()).collect::<Vec<_>>().join("\n");
        assert!(told.contains("Çay") && told.contains("answers"), "the answer goes back to the model as the tool's result");
        assert!(hub.questions().pending().is_empty());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn images_a_tool_returns_reach_the_hook_as_links_only_the_jobs_key_can_open() {
        let s = Served::new("surface-hook-images").await;
        let data = s.t.data();
        let (universe, _, hub) = universe_for(&s.t).await;
        let mert = speaking_key(&data, "Mert'in", "Mert");
        let ayse = speaking_key(&data, "Ayşe'nin", "Ayşe");
        let work = crate::serve::store::work_session(&data.conn().unwrap(), &mert.key.id, Some("Mert"), 1).unwrap();
        let png = {
            let image = image::RgbImage::from_pixel(3, 2, image::Rgb([200, 40, 90]));
            let mut out = std::io::Cursor::new(Vec::new());
            image.write_to(&mut out, image::ImageFormat::Png).unwrap();
            out.into_inner()
        };
        use base64::Engine as _;
        let encoded = base64::engine::general_purpose::STANDARD.encode(&png);
        let scope = format!("api:{}", crate::chat::store::new_id());
        let (_, job) = crate::tools::hook::begin(&data, crate::tools::hook::Begin { scope: scope.clone(), source: "api", key: Some(&mert.key.id), conversation: Some(&work), metadata: None, trigger: None, helper: None, owner: None, run: None }).await;
        let cell = crate::agent::SpeakerCell::bound(Some("Mert".into()), false, String::new(), &mert.key.id);
        cell.set_work(Some(work.clone()));
        cell.set_job(Some(scope.clone()));
        let caller = crate::agent::Caller::Api(cell);
        let result = crate::tools::hook::around(&hub, None::<&tauri::AppHandle<tauri::test::MockRuntime>>, &data, &caller, "view_photos", &json!({ "photo_ids": ["a"] }), &crate::tools::hook::Hooks::load(&data), async {
            rmcp::model::CallToolResult::success(vec![rmcp::model::ContentBlock::text("Fotoğraf:"), rmcp::model::ContentBlock::image(encoded.clone(), "image/png"), rmcp::model::ContentBlock::image("bm90IGFuIGltYWdl", "application/pdf")])
        })
        .await;
        assert_eq!(result.content.len(), 3, "the caller's own result is untouched");
        let ended = until("the tool end arrives", || universe.called(crate::tools::hook::TOOL_END).into_iter().find(|e| e["tool"]["name"] == "view_photos")).await;
        assert_eq!(ended["tool"]["result"].as_str(), Some(format!("Fotoğraf:\n\n{}\n\n{}", crate::tools::hook::IMAGE_TEXT, crate::tools::hook::IMAGE_TEXT).as_str()), "the text result is as it was and carries no image bytes: {ended}");
        assert!(!ended.to_string().contains(&encoded), "no image bytes travel in the hook");
        let images = ended["tool"]["images"].as_array().cloned().unwrap_or_default();
        assert_eq!(images.len(), 1, "one link for each image the tool returned: {ended}");
        assert_eq!((images[0]["mime"].as_str(), images[0]["width"].as_u64(), images[0]["height"].as_u64()), (Some("image/png"), Some(3), Some(2)), "{ended}");
        let url = images[0]["url"].as_str().unwrap().to_string();
        assert!(url.starts_with("/v1/files/tool-") && url.ends_with(".png"), "{url}");
        let fetch = |secret: Option<String>, path: String| {
            let request = s.http.get(format!("{}{path}", s.base));
            async move {
                let response = match secret {
                    Some(secret) => request.bearer_auth(secret),
                    None => request,
                }
                .send()
                .await
                .unwrap();
                let status = response.status().as_u16();
                let kind = response.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
                (status, kind, response.bytes().await.unwrap().to_vec())
            }
        };
        let (status, kind, bytes) = fetch(Some(mert.secret.clone()), url.clone()).await;
        assert_eq!((status, kind.as_str(), bytes == png), (200, "image/png", true), "the job's key opens the image");
        assert_eq!(fetch(Some(s.secret.clone()), url.clone()).await.0, 200, "the owner's own key sees the key's conversation and so the image");
        assert_eq!(fetch(Some(ayse.secret.clone()), url.clone()).await.0, 404, "another key never opens it");
        assert_eq!(fetch(None, url.clone()).await.0, 401, "nor does a request without a key");
        assert_eq!(fetch(None, format!("{url}?sig={}", "0".repeat(32))).await.0, 404, "a signature never opens a tool image");
        assert_eq!(fetch(Some(mert.secret.clone()), url.replace(".png", ".jpg")).await.0, 404);
        job.unwrap().finish("", crate::chat::engine::End::Completed, None).await;
    }

    async fn head_only(base: &str, request: &str) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let mut socket = tokio::net::TcpStream::connect(base.trim_start_matches("http://")).await.unwrap();
        socket.write_all(request.as_bytes()).await.unwrap();
        let mut got = vec![0u8; 512];
        let n = tokio::time::timeout(Duration::from_secs(30), socket.read(&mut got)).await.expect("the answer comes while the body is still being sent").unwrap();
        String::from_utf8_lossy(&got[..n]).lines().next().unwrap_or_default().to_string()
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn bad_input_gets_a_clear_code_and_no_body_is_read_before_the_key_or_token_is_known() {
        let s = Served::new("surface-limits").await;
        let host = s.base.trim_start_matches("http://").to_string();
        for (path, key) in [("/v1/chat/completions", ""), ("/v1/conversations", ""), ("/mcp", ""), ("/v1/chat/completions", "Authorization: Bearer bsk_wrong\r\n"), (&*format!("/hooks/{}", "a".repeat(64)), "")] {
            let request = format!("POST {path} HTTP/1.1\r\nHost: {host}\r\nContent-Type: application/json\r\n{key}Content-Length: 60000000\r\n\r\n{{\"messages\": [");
            let status = head_only(&s.base, &request).await;
            let wanted = if path.starts_with("/hooks/") { "404" } else { "401" };
            assert!(status.contains(wanted), "{path}: answered {status:?} before the 60 MB body arrived");
        }
        let get = |query: &'static str| {
            let (http, base, secret) = (s.http.clone(), s.base.clone(), s.secret.clone());
            async move {
                let r = http.get(format!("{base}/v1/conversations?{query}")).bearer_auth(secret).send().await.expect("the server answers instead of dropping the connection");
                (r.status().as_u16(), r.json::<Value>().await.unwrap())
            }
        };
        for query in ["offset=18446744073709551615", "offset=9223372036854775808", "offset=-1", "offset=bir"] {
            let (status, body) = get(query).await;
            assert_eq!((status, body["error"]["code"].as_str()), (400, Some("invalid_request")), "{query}: {body}");
            assert_eq!(body["error"]["message"], crate::t!("core.serve.surface.offset_invalid"));
        }
        assert_eq!(get("offset=9223372036854775807").await.0, 200, "the largest offset SQLite takes is a valid, empty page");
        let long = "a".repeat(crate::rules::LOCAL.message_chars as usize + 1);
        let posted = s.http.post(format!("{}/v1/conversations", s.base)).bearer_auth(&s.secret).json(&json!({ "text": long, "wait": false })).send().await.unwrap();
        assert_eq!(posted.status().as_u16(), 413);
        assert_eq!(posted.json::<Value>().await.unwrap()["error"]["code"], "message_too_long");
        let half = "a".repeat(crate::rules::LOCAL.message_chars as usize / 2 + 1);
        let completion = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "messages": [{ "role": "user", "content": half }, { "role": "assistant", "content": "tamam" }, { "role": "user", "content": half }] })).send().await.unwrap();
        assert_eq!(completion.status().as_u16(), 413, "the limit counts every message of the request");
        assert_eq!(completion.json::<Value>().await.unwrap()["error"]["code"], "message_too_long");
        let speech = s.http.post(format!("{}/v1/audio/speech", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "input": "a".repeat(crate::rules::LOCAL.speech_input_chars as usize + 1) })).send().await.unwrap();
        assert_eq!(speech.status().as_u16(), 413);
        assert_eq!(speech.json::<Value>().await.unwrap()["error"]["code"], "input_too_long");
        let refused = crate::commands::chat::send_via(s.t.handle(), &s.t.state(), s.t.data(), "a".repeat(32), "a".repeat(crate::rules::LOCAL.message_chars as usize + 1), Vec::new(), None, None, crate::chat::Via::App).await.err().map(|e| e.to_string());
        assert_eq!(refused, Some(crate::t!("core.commands.chat.message_too_long")), "the desktop path has the same limit");
    }

    #[test]
    fn an_internal_failure_answers_a_plain_message_and_never_the_storage_detail() {
        let refused = crate::serve::surface::Refusal::from(crate::error::AppError::Db(rusqlite::Error::InvalidColumnName("gizli_sutun".into())));
        assert_eq!((refused.status, refused.code), (500, "internal"));
        assert_eq!(refused.message, crate::t!("core.serve.internal_error"));
        assert!(!refused.message.contains("gizli_sutun"));
        let invalid = crate::serve::surface::Refusal::from(crate::error::AppError::Validation("açık neden".into()));
        assert_eq!((invalid.status, invalid.message.as_str()), (400, "açık neden"), "a reason meant for the client still reaches it");
    }
}
