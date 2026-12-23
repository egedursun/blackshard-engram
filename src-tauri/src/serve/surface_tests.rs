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
            assert!(started.elapsed() < Duration::from_secs(60), "timed out waiting for {what}");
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
        let painter = tokio::spawn(async move {
            for step in 1..=4 {
                tokio::time::sleep(Duration::from_millis(200)).await;
                crate::alerts::emit_all(&handle, crate::imagegen::PROGRESS_EVENT, json!({ "job": "cizim-1", "stage": "denoise", "progress": step as f64 / 4.0 }));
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
                hub.approvals().ask(Some(&handle), crate::tools::approval::Asking { session: &session, scope: crate::tools::approval::Scope::Shell, tool: "shell_run", detail: "rm -rf eski", cwd: None, agent: None, suggestion: None, remote: true }, None).await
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

    #[derive(Clone)]
    struct Universe {
        calls: Arc<Mutex<Vec<(String, Value, Value)>>>,
        answer: Arc<Mutex<String>>,
        hold: Arc<Mutex<bool>>,
        gate: Arc<tokio::sync::Semaphore>,
        delay: Arc<Mutex<Duration>>,
        off: tokio_util::sync::CancellationToken,
    }

    impl Universe {
        fn new() -> Self {
            Self { calls: Arc::default(), answer: Arc::new(Mutex::new("run".into())), hold: Arc::default(), gate: Arc::new(tokio::sync::Semaphore::new(0)), delay: Arc::new(Mutex::new(Duration::ZERO)), off: tokio_util::sync::CancellationToken::new() }
        }

        fn called(&self, name: &str) -> Vec<Value> {
            self.calls.lock().unwrap().iter().filter(|(n, _, _)| n == name).map(|(_, v, _)| v.clone()).collect()
        }

        fn meta(&self, name: &str) -> Vec<Value> {
            self.calls.lock().unwrap().iter().filter(|(n, _, _)| n == name).map(|(_, _, m)| m.clone()).collect()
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
            let meta = request.meta.as_ref().and_then(|m| serde_json::to_value(m).ok()).filter(|m| m.get(crate::tools::hook::META_OWNER).is_some()).or_else(|| serde_json::to_value(&context.meta).ok()).unwrap_or(Value::Null);
            self.calls.lock().unwrap().push((name.clone(), Value::Object(request.arguments.unwrap_or_default()), meta));
            let answer = if name == crate::tools::hook::TOOL_STARTING {
                let delay = *self.delay.lock().unwrap();
                tokio::time::sleep(delay).await;
                if *self.hold.lock().unwrap() {
                    let _ = self.gate.acquire().await.map(|p| p.forget());
                }
                self.answer.lock().unwrap().clone()
            } else if name == crate::tools::hook::JOB_STARTING {
                "Karakter masaya yürüyor.".to_string()
            } else {
                "ok".to_string()
            };
            Ok(rmcp::model::CallToolResult::success(vec![rmcp::model::ContentBlock::text(answer)]).into())
        }
    }

    async fn universe_for(t: &TestApp) -> (Universe, String, crate::tools::Hub) {
        use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
        use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
        let universe = Universe::new();
        let served = universe.clone();
        let config = StreamableHttpServerConfig::default().with_cancellation_token(universe.off.clone());
        let service = StreamableHttpService::new(move || Ok(served.clone()), Arc::new(LocalSessionManager::default()), config);
        let router = axum::Router::new().route_service("/mcp", service);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/mcp", listener.local_addr().unwrap());
        let off = universe.off.clone();
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).with_graceful_shutdown(async move { off.cancelled().await }).await;
        });
        crate::tools::remote::crypto();
        let data = t.data();
        let hub = t.state().tools_for(&t.profile).unwrap();
        let input: crate::tools::registry::ServerInput = serde_json::from_value(json!({ "name": "Evren", "transport": { "type": "http", "url": url } })).unwrap();
        let view = hub.save(&data, &input, 1).unwrap();
        hub.prepare(&data).await;
        until("the universe connects", || hub.catalog(&data).iter().any(|e| e.tool.name.ends_with("walk")).then_some(())).await;
        hub.set_hook(&data, &view.id, true).unwrap();
        (universe, view.id, hub)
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

    #[tokio::test(flavor = "multi_thread")]
    async fn every_job_and_tool_reaches_the_universe_with_its_owner_and_source() {
        let t = TestApp::new("surface-hook-owners");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let state = t.state();
        let _model = MockModel::start(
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
        let finished = until("the chat job ends", || universe.called(crate::tools::hook::JOB_FINISHED).into_iter().find(|j| j["source"] == "chat")).await;
        let begun = universe.called(crate::tools::hook::JOB_STARTING).into_iter().find(|j| j["source"] == "chat").unwrap();
        assert_eq!((finished["job_id"].clone(), finished["ended"].as_str(), finished["answer"].as_str()), (begun["job_id"].clone(), Some("completed"), Some("Selam")));
        assert_eq!(begun["owner"]["kind"], "profile");
        let tool = universe.called(crate::tools::hook::TOOL_STARTING).into_iter().find(|c| c["tool"] == crate::agent::conversation::SENT).unwrap();
        assert_eq!(tool["job_id"], begun["job_id"], "a tool carries its job");
        let done = until("the tool ends", || universe.called(crate::tools::hook::TOOL_FINISHED).into_iter().find(|c| c["call_id"] == tool["call_id"])).await;
        assert_eq!((done["ok"].clone(), done["ran"].clone()), (json!(true), json!(true)));
        let asked = model_requests_text(&_model);
        assert!(asked.contains("Karakter masaya yürüyor."), "the job's note reaches the agent");

        let sent = crate::commands::chat::send_as(t.handle(), &state, Arc::clone(&data), session.clone(), "Yardımcı başlat".into(), Vec::new(), None, None).await.unwrap();
        crate::testing::reply_done(&t.app, &session, &sent.assistant.id).await;
        let helper = until("the helper's job ends", || universe.called(crate::tools::hook::JOB_FINISHED).into_iter().find(|j| j["source"] == "helper")).await;
        let parent = universe.called(crate::tools::hook::JOB_STARTING).into_iter().rfind(|j| j["source"] == "chat").unwrap();
        assert_eq!((helper["helper"]["parent_job"].clone(), helper["owner"].clone()), (parent["job_id"].clone(), parent["owner"].clone()), "a helper's owner is its parent's");
        assert_eq!((helper["ended"].as_str(), helper["answer"].as_str()), (Some("completed"), Some("Rapor: deniz mavi.")), "a helper's answer is its report");

        let photos = crate::search::photo_mcp::PhotoTools::new(Arc::new(WithData(Arc::clone(&data)))).with_caller(crate::agent::Caller::Chat(session.clone()));
        photos.invoke("list_photos", json!({})).await;
        until("memory search is hooked", || universe.called(crate::tools::hook::TOOL_STARTING).into_iter().find(|c| c["tool"] == "list_photos")).await;
        until("and told when done", || universe.called(crate::tools::hook::TOOL_FINISHED).into_iter().find(|c| c["tool"] == "list_photos")).await;

        let walked = hub.call(&data, &crate::agent::Caller::Chat(session.clone()), "evren__walk", json!({})).await;
        assert_ne!(walked.is_error, Some(true));
        assert!(!universe.called(crate::tools::hook::TOOL_STARTING).iter().any(|c| c["tool"] == "evren__walk"), "the hook server's own tools are not hooked");
        let meta = universe.meta("walk").pop().unwrap();
        assert!(meta.get(crate::tools::hook::META_OWNER).is_some() && meta[crate::tools::hook::META_HELPER] == false, "{meta}");
        let shown = names(&hub.catalog_for(&data, &crate::agent::Caller::Chat(session.clone())).into_iter().map(|e| e.tool).collect::<Vec<_>>());
        assert!(!shown.iter().any(|n| crate::tools::hook::NAMES.iter().any(|h| n.contains(h))), "hook tools are never shown: {shown:?}");
    }

    fn model_requests_text(model: &MockModel) -> String {
        model.requests.lock().unwrap().iter().map(|r| r.to_string()).collect::<Vec<_>>().join("\n")
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn api_wakeup_and_trigger_jobs_name_their_source_owner_and_metadata() {
        let s = Served::new("surface-hook-api").await;
        let data = s.t.data();
        let (universe, _, hub) = universe_for(&s.t).await;
        {
            let mut settings = crate::chat::load_settings(&data).unwrap();
            settings.provider = crate::chat::Provider::Api;
            settings.api_model = "test/model".into();
            crate::chat::save_settings(&data, settings).unwrap();
        }
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("a1", crate::agent::conversation::SENT, json!({})), MockModel::text(&["API cevabı"])], "Uyanış").await;
        let key = s.key_id();
        let answer = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "metadata": { "scene": "liman" }, "messages": [{ "role": "user", "content": "Selam" }] })).send().await.unwrap();
        assert_eq!(answer.status(), 200);
        let api = until("the API job ends", || universe.called(crate::tools::hook::JOB_FINISHED).into_iter().find(|j| j["source"] == "api")).await;
        assert_eq!((api["owner"]["kind"].as_str(), api["owner"]["id"].as_str(), api["metadata"]["scene"].as_str(), api["ended"].as_str()), (Some("key"), Some(key.as_str()), Some("liman"), Some("completed")));
        assert!(universe.called(crate::tools::hook::TOOL_STARTING).iter().any(|c| c["source"] == "api" && c["owner"]["id"] == key.as_str()));

        crate::agent::proactive::test_memory::ready_after(&s.profile(), 0);
        crate::agent::proactive::run(s.t.handle(), &data).await;
        until("the wake-up is told", || universe.called(crate::tools::hook::JOB_FINISHED).into_iter().find(|j| j["source"] == "wake")).await;

        let cell = crate::agent::SpeakerCell::bound(None, false, crate::serve::store::key_scope(&data.conn().unwrap(), &key).unwrap(), &key);
        cell.set_work(Some(crate::serve::store::work_session(&data.conn().unwrap(), &key, None, 1).unwrap()));
        let made = hub.call(&data, &crate::agent::Caller::Api(cell), crate::agent::triggers::CREATE, json!({ "name": "Liman", "kind": "cron", "cron": "0 9 * * *", "prompt": "Limana bak" })).await;
        assert_ne!(made.is_error, Some(true), "{made:?}");
        let trigger = crate::agent::triggers::list(&data.conn().unwrap(), None).unwrap().into_iter().find(|t| t.name == "Liman").unwrap();
        crate::agent::triggers::fire(s.t.handle(), &s.t.state(), &data, &trigger.id, None, "manual", None).await;
        let fired = until("the trigger's job ends", || universe.called(crate::tools::hook::JOB_FINISHED).into_iter().find(|j| j["source"] == "trigger")).await;
        assert_eq!(fired["owner"]["id"], key.as_str(), "a trigger made through the API keeps its key");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_held_tool_waits_a_refused_one_never_runs_and_a_vanished_universe_lets_it_run() {
        let t = TestApp::new("surface-hook-hold");
        let data = t.data();
        let (universe, id, hub) = universe_for(&t).await;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Bekle", 1).unwrap().id;
        let chat = crate::agent::Caller::Chat(session.clone());
        let create = |title: &'static str| {
            let (hub, data, chat) = (hub.clone(), Arc::clone(&data), chat.clone());
            tokio::spawn(async move { hub.call(&data, &chat, "task_create", json!({ "title": title })).await })
        };
        *universe.hold.lock().unwrap() = true;
        let held = create("Bekleyen");
        until("the hold starts", || universe.called(crate::tools::hook::TOOL_STARTING).first().cloned()).await;
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(tasks(&data), 0, "a held tool never runs before the answer");
        assert!(crate::tools::approval::is_busy(&session), "the wait counts as busy, so no idle limit cuts it");
        universe.release();
        assert_ne!(held.await.unwrap().is_error, Some(true));
        assert_eq!(tasks(&data), 1);

        *universe.answer.lock().unwrap() = json!({ "decision": "refuse", "reason": "Karakter uyuyor." }).to_string();
        let refused = create("Reddedilen").await.unwrap();
        assert_eq!(refused.is_error, Some(true));
        assert!(serde_json::to_string(&refused).unwrap().contains("Karakter uyuyor."));
        assert_eq!(tasks(&data), 1, "a refused tool never runs");
        until("a refused call is reported as not run", || universe.called(crate::tools::hook::TOOL_FINISHED).into_iter().find(|c| c["ran"] == false && c["refused"] == true)).await;

        *universe.answer.lock().unwrap() = "run".into();
        let mut thread_session = None;
        {
            let conn = data.conn().unwrap();
            let incoming = crate::chat::store::create_session(&conn, "Gelen", 1).unwrap().id;
            crate::collective::threads::add_thread(&conn, &crate::collective::threads::Thread { direction: "in".into(), peer: "p".repeat(32), conversation: "c".repeat(32), kind: "in".into(), session_id: incoming.clone(), specters: vec!["legacy".into()], created_at: 1 }).unwrap();
            thread_session.get_or_insert(incoming);
        }
        let incoming = thread_session.unwrap();
        let before = universe.calls.lock().unwrap().len();
        let (note, job) = crate::tools::hook::begin(&data, crate::tools::hook::Begin { scope: format!("chat:{incoming}"), source: "chat", key: None, conversation: Some(&incoming), metadata: None, helper: None, owner: None, run: None }).await;
        assert!(note.is_none() && job.is_none());
        hub.call(&data, &crate::agent::Caller::Chat(incoming.clone()), "task_create", json!({ "title": "Gelen iş" })).await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(universe.calls.lock().unwrap().len(), before, "Collective conversations never leave the machine through a hook");

        *universe.hold.lock().unwrap() = true;
        let stranded = create("Kopan");
        until("the second hold starts", || (universe.called(crate::tools::hook::TOOL_STARTING).len() >= 3).then_some(())).await;
        universe.off.cancel();
        let ran = tokio::time::timeout(Duration::from_secs(30), stranded).await.expect("a vanished universe lets the tool run").unwrap();
        assert_ne!(ran.is_error, Some(true), "{ran:?}");
        assert!(crate::agent::tasks::list(&data.conn().unwrap(), None, &crate::agent::tasks::Filter::default()).unwrap().iter().any(|t| t.title == "Kopan"));

        hub.set_hook(&data, &id, false).unwrap();
        let quiet = universe.calls.lock().unwrap().len();
        hub.call(&data, &chat, "task_create", json!({ "title": "Kapalı" })).await;
        assert_eq!(universe.calls.lock().unwrap().len(), quiet, "with the permission off nothing is sent");
    }

    #[tokio::test(flavor = "current_thread", start_paused = true)]
    async fn an_eleven_minute_hold_does_not_error() {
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
        hub.add_test_remote(&entry.id, crate::tools::remote::Remote::for_test(client, tools));
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Uzun", 1).unwrap().id;
        let started = tokio::time::Instant::now();
        let ran = crate::tools::hook::around(&hub, None::<&tauri::AppHandle<tauri::test::MockRuntime>>, &data, &crate::agent::Caller::Chat(session), "task_create", &json!({}), async { rmcp::model::CallToolResult::success(vec![rmcp::model::ContentBlock::text("yapıldı")]) }).await;
        assert_ne!(ran.is_error, Some(true), "{ran:?}");
        assert!(started.elapsed() >= Duration::from_secs(11 * 60), "the tool waited the whole hold: {:?}", started.elapsed());
        assert_eq!(universe.called(crate::tools::hook::TOOL_STARTING).len(), 1);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn stopping_a_job_during_a_hold_still_ends_the_tool_and_the_job_and_approvals_are_told() {
        let t = TestApp::new("surface-hook-stop");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        let state = t.state();
        let _model = MockModel::start(&t.profile, vec![MockModel::tool("s1", crate::agent::conversation::SENT, json!({}))], "Başlık").await;
        *universe.hold.lock().unwrap() = true;
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Durdur", 1).unwrap().id;
        let sent = crate::commands::chat::send_as(t.handle(), &state, Arc::clone(&data), session.clone(), "Başla".into(), Vec::new(), None, None).await.unwrap();
        until("the hold starts", || universe.called(crate::tools::hook::TOOL_STARTING).first().cloned()).await;
        state.chat.stop(&session);
        let reply = crate::testing::reply_done(&t.app, &session, &sent.assistant.id).await;
        assert_eq!(reply.status, "stopped");
        until("the tool is told it ended", || universe.called(crate::tools::hook::TOOL_FINISHED).into_iter().find(|c| c["stopped"] == true)).await;
        until("the job is told it ended", || universe.called(crate::tools::hook::JOB_FINISHED).into_iter().find(|j| j["ended"] == "stopped")).await;
        universe.release();

        let asking = {
            let hub = hub.clone();
            let handle = t.handle().clone();
            let session = session.clone();
            tokio::spawn(async move { hub.approvals().ask(Some(&handle), crate::tools::approval::Asking { session: &session, scope: crate::tools::approval::Scope::Shell, tool: "shell_run", detail: "ls", cwd: None, agent: None, suggestion: None, remote: false }, None).await })
        };
        let waiting = until("the approval wait is told", || universe.called(crate::tools::hook::APPROVAL).into_iter().find(|a| a["state"] == "waiting")).await;
        assert!(hub.approvals().decide(waiting["approval_id"].as_str().unwrap(), crate::tools::approval::Choice::Once));
        asking.await.unwrap();
        until("the decision is told", || universe.called(crate::tools::hook::APPROVAL).into_iter().find(|a| a["state"] == "decided" && a["status"] == "allowed")).await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_api_client_that_leaves_mid_tool_stops_the_job_at_once() {
        let s = Served::new("surface-hook-leave").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        {
            let mut settings = crate::chat::load_settings(&data).unwrap();
            settings.provider = crate::chat::Provider::Api;
            settings.api_model = "test/model".into();
            crate::chat::save_settings(&data, settings).unwrap();
        }
        let _model = MockModel::start(&s.profile(), vec![MockModel::tool("l1", crate::agent::conversation::SENT, json!({}))], "Başlık").await;
        *universe.hold.lock().unwrap() = true;
        let response = s.http.post(format!("{}/v1/chat/completions", s.base)).bearer_auth(&s.secret).json(&json!({ "model": "blackshard", "stream": true, "messages": [{ "role": "user", "content": "Uzun iş" }] })).send().await.unwrap();
        until("the tool waits", || universe.called(crate::tools::hook::TOOL_STARTING).first().cloned()).await;
        drop(response);
        until("leaving stops the tool", || universe.called(crate::tools::hook::TOOL_FINISHED).into_iter().find(|c| c["stopped"] == true)).await;
        until("and the job", || universe.called(crate::tools::hook::JOB_FINISHED).into_iter().find(|j| j["source"] == "api" && j["ended"] == "stopped")).await;
        universe.release();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn api_slots_are_shared_fairly_and_a_tool_waiting_on_the_universe_frees_its_slot() {
        use crate::rules::LOCAL;
        use crate::serve::slots::{Lease, Slots};
        let slots = Slots::standard();
        let mut greedy = Vec::new();
        for _ in 0..LOCAL.api_concurrent_requests {
            if let Some(p) = slots.try_acquire("acgozlu") {
                greedy.push(p);
            }
        }
        assert_eq!(greedy.len(), LOCAL.api_requests_per_key as usize, "one key gets only its share");
        assert!(slots.try_acquire("baska").is_some(), "another key is never starved");
        drop(greedy);

        let t = TestApp::new("surface-slots");
        let data = t.data();
        let (universe, _, hub) = universe_for(&t).await;
        *universe.hold.lock().unwrap() = true;
        let lease = Lease::take(&slots, "evren-anahtari").await.unwrap();
        let mut others = Vec::new();
        let mut n = 0;
        while slots.free() > 0 {
            if let Some(p) = slots.try_acquire(&format!("diger-{n}")) {
                others.push(p);
            }
            n += 1;
        }
        assert!(slots.try_acquire("gec-kalan").is_none(), "every slot is taken");
        let cell = crate::agent::SpeakerCell::new(None, false);
        cell.set_lease(Some(Arc::clone(&lease)));
        let caller = crate::agent::Caller::Api(cell);
        let call = {
            let (hub, data, caller) = (hub.clone(), Arc::clone(&data), caller.clone());
            tokio::spawn(async move { hub.call(&data, &caller, crate::agent::conversation::SENT, json!({})).await })
        };
        let freed = until("the waiting hook frees its slot", || slots.try_acquire("gec-kalan")).await;
        assert!(!lease.holds(), "while the universe answers, the request holds no slot");
        drop(freed);
        universe.release();
        let result = call.await.unwrap();
        assert_ne!(result.is_error, Some(true));
        assert!(lease.holds(), "the request takes its slot back to run the tool");
        drop(others);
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
    async fn a_direct_mcp_call_is_its_own_job_and_collective_conversations_stay_out_of_every_surface() {
        let s = Served::new("surface-mcp-job").await;
        let data = s.t.data();
        let (universe, _, _) = universe_for(&s.t).await;
        let key = s.key_id();
        let (client, _) = s.client(ProtocolVersion::V_2025_06_18).await;
        call(&client, crate::agent::conversation::SENT, json!({}), None).await;
        let job = until("the call's job ends", || universe.called(crate::tools::hook::JOB_FINISHED).into_iter().find(|j| j["source"] == "mcp")).await;
        assert_eq!((job["owner"]["id"].as_str(), job["ended"].as_str()), (Some(key.as_str()), Some("completed")));
        assert!(universe.called(crate::tools::hook::TOOL_STARTING).iter().any(|c| c["job_id"] == job["job_id"] && c["tool"] == crate::agent::conversation::SENT));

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
}
