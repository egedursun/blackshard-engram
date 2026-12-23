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
        crate::tools::registry::set_enabled(&data, crate::tools::registry::SYSTEM, true).unwrap();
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
        let first = call(&client, crate::tools::computer::jobs::OUTPUT, json!({ "job_id": job.id, "wait": 5 }), None).await;
        assert!(first.to_string().contains("eins"), "{first}");
        let read = call(&client, crate::tools::computer::jobs::OUTPUT, json!({ "job_id": job.id, "wait": 10, "since": first["since"] }), Some(11)).await;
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
    async fn approvals_are_seen_and_announced_but_never_granted_and_questions_are_answered_remotely() {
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
        for path in [format!("/v1/approvals/{id}"), format!("/v1/approvals/{id}/allow"), format!("/v1/approvals/{id}/decide")] {
            let (status, _) = s.post(&path, json!({ "choice": "once" })).await;
            assert!(status == 404 || status == 405, "{path}: {status}");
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
        let closed = crate::search::photo_mcp::PhotoTools::new(Arc::new(crate::commands::chat::test_model::NoMemory)).with_caller(crate::agent::Caller::Mcp(crate::agent::SpeakerCell::new(None, false))).invoke(crate::search::photo_mcp::CLOSED_OUTSIDE, json!({})).await;
        assert_eq!(closed.is_error, Some(true), "ListIndexTool stays closed to MCP and API callers");
        client.cancel().await.unwrap();
    }

    use crate::tools::hook::{APPROVAL, INFO, JOB_END, JOB_START, META_JOB, TOOL_END, TOOL_START};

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
    }

    impl Universe {
        fn new() -> Self {
            Self { calls: Arc::default(), answer: Arc::new(Mutex::new(json!({ "decision": "run" }))), hold: Arc::default(), gate: Arc::new(tokio::sync::Semaphore::new(0)), delay: Arc::new(Mutex::new(Duration::ZERO)), protocol: Arc::new(Mutex::new(json!(1))), flaky: Arc::default(), off: tokio_util::sync::CancellationToken::new() }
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
            let mut tools: Vec<rmcp::model::Tool> = crate::tools::hook::NAMES.iter().map(|n| Self::tool(n)).collect();
            tools.push(Self::tool("walk"));
            Ok(rmcp::model::ListToolsResult::with_all_items(tools))
        }

        async fn call_tool(&self, request: CallToolRequestParams, context: rmcp::service::RequestContext<rmcp::RoleServer>) -> Result<rmcp::model::CallToolResponse, rmcp::ErrorData> {
            let name = request.name.to_string();
            let meta = request.meta.as_ref().and_then(|m| serde_json::to_value(m).ok()).filter(|m| m.get(META_JOB).is_some()).or_else(|| serde_json::to_value(&context.meta).ok()).unwrap_or(Value::Null);
            self.calls.lock().unwrap().push((name.clone(), Value::Object(request.arguments.unwrap_or_default()), meta));
            let answer = match name.as_str() {
                INFO => json!({ "protocol": self.protocol.lock().unwrap().clone() }),
                TOOL_START => {
                    let delay = *self.delay.lock().unwrap();
                    tokio::time::sleep(delay).await;
                    if *self.hold.lock().unwrap() {
                        let _ = self.gate.acquire().await.map(|p| p.forget());
                    }
                    self.answer.lock().unwrap().clone()
                }
                JOB_START => json!({ "note": "Karakter masaya yürüyor." }),
                TOOL_END if self.fail_once() => return Err(rmcp::ErrorData::internal_error("geçici", None)),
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
        let config = StreamableHttpServerConfig::default().with_cancellation_token(universe.off.clone());
        let service = StreamableHttpService::new(move || Ok(served.clone()), Arc::new(LocalSessionManager::default()), config);
        let router = axum::Router::new().route_service("/mcp", service);
        let off = universe.off.clone();
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).with_graceful_shutdown(async move { off.cancelled().await }).await;
        });
    }

    async fn universe_named(t: &TestApp, name: &str) -> (Universe, String, crate::tools::Hub, std::net::SocketAddr) {
        let universe = Universe::new();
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
        hub.set_hook(&data, &view.id, true).await.unwrap();
        (universe, view.id, hub, addr)
    }

    async fn universe_for(t: &TestApp) -> (Universe, String, crate::tools::Hub) {
        let (universe, id, hub, _) = universe_named(t, "Evren").await;
        (universe, id, hub)
    }

    async fn restart(universe: &Universe, addr: std::net::SocketAddr) -> Universe {
        universe.off.cancel();
        let next = universe.reborn();
        let started = std::time::Instant::now();
        let listener = loop {
            match tokio::net::TcpListener::bind(addr).await {
                Ok(l) => break l,
                Err(_) if started.elapsed() < Duration::from_secs(20) => tokio::time::sleep(Duration::from_millis(50)).await,
                Err(e) => panic!("the universe comes back on its port: {e}"),
            }
        };
        serve_universe(&next, listener).await;
        next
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

        let walked = hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "evren__walk", json!({})).await;
        assert_ne!(walked.is_error, Some(true));
        assert!(!universe.called(TOOL_START).iter().any(|c| c["tool"]["name"] == "evren__walk"), "the hook server's own tools are not hooked");
        let meta = universe.meta("walk").pop().unwrap();
        assert!(meta[META_JOB]["id"].is_string() && meta[META_JOB]["source"] == "chat", "{meta}");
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

    #[tokio::test(flavor = "current_thread", start_paused = true)]
    async fn an_eleven_minute_hold_does_not_error_on_the_api_path() {
        let t = TestApp::new("surface-hook-long");
        let data = t.data();
        let hub = t.state().tools_for(&t.profile).unwrap();
        let input: crate::tools::registry::ServerInput = serde_json::from_value(json!({ "name": "Evren", "transport": { "type": "http", "url": "http://127.0.0.1:9/mcp" } })).unwrap();
        let (entry, _) = crate::tools::registry::upsert(&data, &input, 1).unwrap();
        crate::tools::registry::set_hook(&data, &entry.id, true).unwrap();
        let universe = Universe::new();
        *universe.delay.lock().unwrap() = Duration::from_secs(11 * 60);
        let (near, far) = tokio::io::duplex(1 << 16);
        let served = universe.clone();
        tokio::spawn(async move {
            if let Ok(running) = served.serve(far).await {
                let _ = running.waiting().await;
            }
        });
        let client = ().serve(near).await.unwrap();
        let tools = client.list_all_tools().await.unwrap();
        let remote = crate::tools::remote::Remote::for_test(client, tools).await;
        remote.check_protocol().await;
        hub.add_test_remote(&entry.id, remote);
        let cell = crate::agent::SpeakerCell::new(None, false);
        cell.set_job(Some("api:uzun".into()));
        let _run = crate::tools::running::Run::new(&t.profile, "api:uzun".into(), tokio_util::sync::CancellationToken::new());
        let (_, job) = crate::tools::hook::begin(&data, crate::tools::hook::Begin { scope: "api:uzun".into(), source: "api", key: None, conversation: None, metadata: None, trigger: None, helper: None, owner: None, run: None }).await;
        assert!(job.is_some());
        let started = tokio::time::Instant::now();
        let ran = crate::tools::hook::around(&hub, None::<&tauri::AppHandle<tauri::test::MockRuntime>>, &data, &crate::agent::Caller::Api(cell), "task_create", &json!({}), async { rmcp::model::CallToolResult::success(vec![rmcp::model::ContentBlock::text("yapıldı")]) }).await;
        assert_ne!(ran.is_error, Some(true), "{ran:?}");
        assert!(started.elapsed() >= Duration::from_secs(11 * 60), "the tool waited the whole hold: {:?}", started.elapsed());
        assert_eq!(universe.called(TOOL_START).len(), 1);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn stopping_during_the_hold_or_the_run_ends_the_tool_as_cancelled_and_the_job_as_stopped() {
        let t = TestApp::new("surface-hook-stop");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        crate::tools::registry::set_enabled(&data, crate::tools::registry::SYSTEM, true).unwrap();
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
        crate::tools::registry::set_enabled(&data, crate::tools::registry::SYSTEM, true).unwrap();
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
        hub.approvals().decide(&pending[0].id, crate::tools::approval::Choice::Once);
        until("the first one finishes its helper", || (universe.called(JOB_END).iter().filter(|j| j["job"]["source"] == "api").count() == 1).then_some(())).await;
        hub.approvals().decide(&pending[1].id, crate::tools::approval::Choice::Once);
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
        crate::tools::registry::set_enabled(&data, crate::tools::registry::SYSTEM, true).unwrap();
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
        let slow = {
            let (hub, data, session) = (hub.clone(), Arc::clone(&data), session.clone());
            tokio::spawn(async move {
                crate::tools::hook::around(&hub, None::<&tauri::AppHandle<tauri::test::MockRuntime>>, &data, &crate::agent::Caller::Chat(session), "task_create", &json!({}), async {
                    tokio::time::sleep(crate::tools::hook::settle_time() * 2).await;
                    rmcp::model::CallToolResult::success(vec![rmcp::model::ContentBlock::text("geç")])
                })
                .await
            })
        };
        let second = until("the slow tool starts", || universe.called(TOOL_START).get(1).cloned()).await;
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
        crate::tools::registry::set_enabled(&data, crate::tools::registry::SYSTEM, true).unwrap();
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
        crate::tools::hook::observed_end("yerlesik-1", true, "{}");
        let start = until("the built-in is told", || universe.called(TOOL_START).into_iter().find(|c| c["tool"]["name"] == "codex_list_mcp_resources")).await;
        let end = until("and its end", || universe.called(TOOL_END).into_iter().find(|c| c["tool"]["call_id"] == start["tool"]["call_id"])).await;
        assert_eq!((end["tool"]["status"].as_str(), end["job"]["id"].clone()), (Some("done"), start["job"]["id"].clone()));
        drop(job);
    }
}
