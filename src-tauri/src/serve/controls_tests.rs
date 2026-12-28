mod integration {
    use std::time::Duration;

    use serde_json::{json, Value};

    use crate::agent::{Author, Source};
    use crate::chat::store as chats;
    use crate::serve::store;
    use crate::testing::TestApp;

    static ONE_AT_A_TIME: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    struct World {
        t: TestApp,
        base: String,
        http: reqwest::Client,
        mine: String,
        other: String,
        work: String,
        chat: String,
        app_chat: String,
        their_work: String,
    }

    impl World {
        async fn new(tag: &str) -> World {
            let t = TestApp::new(tag);
            let (base, mine) = crate::serve::serve_for_test(t.handle().clone(), &t.data()).await;
            let data = t.data();
            let conn = data.conn().unwrap();
            let mine_id = store::list_keys(&conn).unwrap()[0].id.clone();
            let made = store::create_key(&conn, "Başka istemci", store::KeyLimits { rate_limit: None, expires_at: None }, 3).unwrap();
            let work = store::work_session(&conn, &mine_id, None, 4).unwrap();
            let their_work = store::work_session(&conn, &made.key.id, None, 5).unwrap();
            let chat = chats::create_session(&conn, "Anahtarın sohbeti", 6).unwrap().id;
            crate::db::set_setting(&conn, &format!("{}{chat}", store::OWNER_SETTING), &mine_id).unwrap();
            let app_chat = chats::create_session(&conn, "Uygulamadaki sohbet", 7).unwrap().id;
            drop(conn);
            World { t, base, http: reqwest::Client::new(), mine, other: made.secret, work, chat, app_chat, their_work }
        }

        async fn call(&self, method: reqwest::Method, secret: &str, path: &str, body: Option<Value>) -> (u16, Value) {
            let mut request = self.http.request(method, format!("{}{path}", self.base)).bearer_auth(secret);
            if let Some(body) = body {
                request = request.json(&body);
            }
            let response = request.send().await.unwrap();
            let status = response.status().as_u16();
            (status, response.json().await.unwrap_or(Value::Null))
        }

        async fn get(&self, secret: &str, path: &str) -> (u16, Value) {
            self.call(reqwest::Method::GET, secret, path, None).await
        }

        async fn post(&self, secret: &str, path: &str, body: Value) -> (u16, Value) {
            self.call(reqwest::Method::POST, secret, path, Some(body)).await
        }

        async fn delete(&self, secret: &str, path: &str) -> (u16, Value) {
            self.call(reqwest::Method::DELETE, secret, path, None).await
        }
    }

    fn shell() -> tokio::process::Command {
        if cfg!(windows) {
            let mut cmd = tokio::process::Command::new("powershell.exe");
            cmd.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "-"]);
            cmd
        } else {
            let mut cmd = tokio::process::Command::new("/bin/bash");
            cmd.args(["--noprofile", "--norc"]);
            cmd
        }
    }

    fn script() -> &'static str {
        if cfg!(windows) {
            "Write-Output merhaba; Start-Sleep -Seconds 30"
        } else {
            "echo merhaba; sleep 30"
        }
    }

    fn ids(list: &Value, key: &str) -> Vec<String> {
        list[key].as_array().unwrap().iter().map(|j| j["id"].as_str().or(j["runId"].as_str()).unwrap_or_default().to_string()).collect()
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_key_lists_reads_and_stops_only_the_background_commands_of_its_own_work() {
        let _one = ONE_AT_A_TIME.lock().await;
        let w = World::new("controls-shells").await;
        let profile = w.t.profile.clone();
        let hub = w.t.state().tools_for(&profile).unwrap();
        let logs = crate::testing::TempDir::new("controls-shell-logs");
        let start = |session: &str| hub.jobs().start(Some(w.t.handle()), &profile, session, script(), shell(), logs.to_path_buf(), logs.join("logs"), None).unwrap();
        let in_work = start(&w.work);
        let in_chat = start(&w.chat);
        let in_app = start(&w.app_chat);
        let theirs = start(&w.their_work);

        let (status, list) = w.get(&w.mine, "/v1/shells").await;
        assert_eq!(status, 200, "{list}");
        let mut shown = ids(&list, "jobs");
        shown.sort();
        let mut wanted = vec![in_work.id.clone(), in_chat.id.clone()];
        wanted.sort();
        assert_eq!(shown, wanted, "the key sees the commands of its work conversation and its own conversations, nothing else");
        assert_eq!(ids(&w.get(&w.other, "/v1/shells").await.1, "jobs"), vec![theirs.id.clone()]);
        assert_eq!(ids(&w.get(&w.mine, &format!("/v1/shells?conversation={}", w.chat)).await.1, "jobs"), vec![in_chat.id.clone()]);
        assert_eq!(w.get(&w.mine, &format!("/v1/shells?conversation={}", w.app_chat)).await.0, 404);

        let mut said = String::new();
        for _ in 0..50 {
            let (status, read) = w.get(&w.mine, &format!("/v1/shells/{}/output?since=0", in_work.id)).await;
            assert_eq!(status, 200, "{read}");
            said = read["output"].as_str().unwrap_or_default().to_string();
            if said.contains("merhaba") {
                assert_eq!(read["job"]["id"], json!(in_work.id));
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        assert!(said.contains("merhaba"), "{said}");
        assert_eq!(w.get(&w.other, &format!("/v1/shells/{}/output", in_work.id)).await.0, 404, "another key never reads it");
        assert_eq!(w.get(&w.mine, &format!("/v1/shells/{}/output", in_app.id)).await.0, 404, "a command the app started is not the key's");
        assert_eq!(w.get(&w.mine, "/v1/shells/yok/output").await.0, 404);

        assert_eq!(w.post(&w.other, &format!("/v1/shells/{}/stop", in_work.id), json!({})).await.0, 404);
        assert_eq!(w.post(&w.mine, &format!("/v1/shells/{}/stop", in_app.id), json!({})).await.0, 404);
        assert_eq!(w.post(&w.mine, &format!("/v1/shells/{}/stop", theirs.id), json!({})).await.0, 404);
        let before = hub.jobs().view(&in_work.id).unwrap();
        let (status, stopped) = w.post(&w.mine, &format!("/v1/shells/{}/stop", in_work.id), json!({})).await;
        assert_eq!((status, stopped["stopped"].clone()), (200, json!(true)), "{before:?} {said}");
        assert!(hub.jobs().view(&in_app.id).unwrap().status == "running", "the app's own command keeps running");
        assert_eq!(w.get("bsk_yanlis", "/v1/shells").await.0, 401);
        for job in [&in_chat, &in_app, &theirs] {
            hub.jobs().stop(&job.id);
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_key_reads_messages_and_stops_only_the_helpers_its_own_work_started() {
        let _one = ONE_AT_A_TIME.lock().await;
        let w = World::new("controls-helpers").await;
        let data = w.t.data();
        {
            let conn = data.conn().unwrap();
            for (run, session, at) in [("run-mine", &w.work, 10), ("run-app", &w.app_chat, 11), ("run-theirs", &w.their_work, 12)] {
                conn.execute("INSERT INTO agent_helper_runs (run_id, idx, session_id, title, prompt, status, blocks, report, started_at, finished_at) VALUES (?1, 0, ?2, 'Araştırma', 'Kaynakları bul', 'done', '[{\"type\":\"text\",\"text\":\"Buldum\"}]', 'Rapor', ?3, ?3)", rusqlite::params![run, session, at]).unwrap();
            }
        }
        let (status, list) = w.get(&w.mine, "/v1/helpers").await;
        assert_eq!(status, 200, "{list}");
        assert_eq!(ids(&list, "helpers"), vec!["run-mine".to_string()]);
        assert_eq!(ids(&w.get(&w.other, "/v1/helpers").await.1, "helpers"), vec!["run-theirs".to_string()]);

        let (status, transcript) = w.get(&w.mine, "/v1/helpers/run-mine/0").await;
        assert_eq!(status, 200, "{transcript}");
        assert_eq!((transcript["helper"]["title"].clone(), transcript["blocks"][0]["text"].clone()), (json!("Araştırma"), json!("Buldum")));
        assert_eq!(w.get(&w.other, "/v1/helpers/run-mine/0").await.0, 404);
        assert_eq!(w.get(&w.mine, "/v1/helpers/run-app/0").await.0, 404);
        assert_eq!(w.get(&w.mine, "/v1/helpers/run-mine/1").await.0, 404);
        assert_eq!(w.get(&w.mine, "/v1/helpers/run-mine/bir").await.0, 404);

        assert_eq!(w.post(&w.mine, "/v1/helpers/run-mine/0/message", json!({ "text": "  " })).await.0, 400);
        assert_eq!(w.post(&w.other, "/v1/helpers/run-mine/0/message", json!({ "text": "Devam et" })).await.0, 404);
        assert_eq!(w.post(&w.mine, "/v1/helpers/run-app/0/message", json!({ "text": "Devam et" })).await.0, 404);
        let _model = crate::testing::MockModel::start(&w.t.profile, vec![crate::testing::MockModel::text(&["Devam ", "ettim"])], "Başlık").await;
        let (status, sent) = w.post(&w.mine, "/v1/helpers/run-mine/0/message", json!({ "text": "Devam et" })).await;
        assert_eq!((status, sent["state"].clone()), (200, json!("resumed")), "a finished helper starts again with the note, as in the app: {sent}");

        assert_eq!(w.post(&w.other, "/v1/helpers/run-mine/0/stop", json!({})).await.0, 404);
        assert_eq!(w.post(&w.mine, "/v1/helpers/run-app/stop", json!({})).await.0, 404);
        let (status, stopped) = w.post(&w.mine, "/v1/helpers/run-mine/stop", json!({})).await;
        assert_eq!(status, 200, "{stopped}");
        assert!(stopped["stopped"].is_u64());
        assert_eq!(w.post(&w.mine, "/v1/helpers/run-mine/0/stop", json!({})).await.0, 200);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_key_changes_the_status_of_its_own_tasks_only() {
        let _one = ONE_AT_A_TIME.lock().await;
        let w = World::new("controls-tasks").await;
        let data = w.t.data();
        let make = |session: &str, title: &str| {
            let author = Author { source: Source::Api, session: Some(session.to_string()), speaker: None };
            crate::agent::tasks::create(&data.conn().unwrap(), &author, &crate::agent::tasks::NewTask { title, details: "", due: None, status: None }, 20).unwrap().id
        };
        let mine = make(&w.work, "Raporu bitir");
        let app = make(&w.app_chat, "Faturayı öde");
        let theirs = make(&w.their_work, "Kod incele");

        let (status, done) = w.post(&w.mine, &format!("/v1/tasks/{mine}/status"), json!({ "status": "done" })).await;
        assert_eq!(status, 200, "{done}");
        assert_eq!(done["task"]["status"], "done");
        assert_eq!(crate::agent::tasks::get_any(&data.conn().unwrap(), &mine).unwrap().unwrap().status, "done");
        assert_eq!(w.post(&w.mine, &format!("/v1/tasks/{mine}/status"), json!({ "status": "bitti" })).await.0, 400);
        assert_eq!(w.post(&w.other, &format!("/v1/tasks/{mine}/status"), json!({ "status": "open" })).await.0, 404);
        assert_eq!(w.post(&w.mine, &format!("/v1/tasks/{app}/status"), json!({ "status": "done" })).await.0, 404);
        assert_eq!(w.post(&w.mine, &format!("/v1/tasks/{theirs}/status"), json!({ "status": "done" })).await.0, 404);
        assert_eq!(crate::agent::tasks::get_any(&data.conn().unwrap(), &app).unwrap().unwrap().status, "open");

        let (_, listed) = w.get(&w.mine, "/v1/state/tasks").await;
        let own = |id: &str| listed["items"].as_array().unwrap().iter().find(|t| t["id"] == json!(id)).map(|t| t["own"].clone());
        assert_eq!(own(&mine), Some(json!(true)), "{listed}");
        if let Some(flag) = own(&app) {
            assert_eq!(flag, json!(false), "a task the key may see but didn't make is marked as not its own");
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_key_rewinds_its_own_conversation_and_its_work_files_and_nothing_else() {
        let _one = ONE_AT_A_TIME.lock().await;
        let w = World::new("controls-rewind").await;
        let data = w.t.data();
        let dir = crate::testing::TempDir::new("controls-rewind-files");
        let file = dir.join("not.txt");
        let worked = dir.join("plan.txt");
        let (asked, app_asked) = {
            let conn = data.conn().unwrap();
            let say = |session: &str, role: &str, text: &str, at: i64| {
                let content = if role == "user" { json!({ "text": text }) } else { json!({ "blocks": [{ "type": "text", "text": text }] }) };
                chats::insert_message(&conn, chats::NewMessage { session_id: session, role, content: &content, status: "done", parent_session: None, model: None, provider: None, now: at }).unwrap()
            };
            say(&w.chat, "user", "Merhaba", 100);
            say(&w.chat, "assistant", "Selam", 110);
            let asked = say(&w.chat, "user", "Notu değiştir", 200);
            say(&w.chat, "assistant", "Değiştirdim", 210);
            let app_asked = say(&w.app_chat, "user", "Uygulamada sordum", 300);
            std::fs::write(&file, "eski").unwrap();
            crate::tools::computer::checkpoints::save(&conn, &w.chat, &file, 205).unwrap();
            std::fs::write(&file, "yeni").unwrap();
            std::fs::write(&worked, "ilk").unwrap();
            crate::tools::computer::checkpoints::save(&conn, &w.work, &worked, 400).unwrap();
            std::fs::write(&worked, "son").unwrap();
            for (session, path) in [(&w.app_chat, dir.join("uygulama.txt")), (&w.their_work, dir.join("onlar.txt"))] {
                std::fs::write(&path, "ilk").unwrap();
                crate::tools::computer::checkpoints::save(&conn, session, &path, 400).unwrap();
                std::fs::write(&path, "son").unwrap();
            }
            (asked.id, app_asked.id)
        };

        let (status, preview) = w.get(&w.mine, &format!("/v1/rewind?message_id={asked}")).await;
        assert_eq!(status, 200, "{preview}");
        assert_eq!(preview["messages"], 2);
        assert_eq!(preview["files"].as_array().unwrap().len(), 1);
        assert_eq!(w.get(&w.other, &format!("/v1/rewind?message_id={asked}")).await.0, 404);
        assert_eq!(w.get(&w.mine, &format!("/v1/rewind?message_id={app_asked}")).await.0, 404);
        assert_eq!(w.post(&w.other, "/v1/rewind", json!({ "message_id": asked, "mode": "both" })).await.0, 404);
        assert_eq!(w.post(&w.mine, "/v1/rewind", json!({ "message_id": app_asked, "mode": "chat" })).await.0, 404);
        assert_eq!(w.post(&w.mine, "/v1/rewind", json!({ "message_id": asked, "mode": "her şey" })).await.0, 400);

        let (status, done) = w.post(&w.mine, "/v1/rewind", json!({ "message_id": asked, "mode": "both" })).await;
        assert_eq!(status, 200, "{done}");
        assert_eq!(done["text"], "Notu değiştir");
        assert_eq!(done["restored"].as_array().unwrap().len(), 1);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "eski", "the file goes back with the conversation, as in the app");
        let left = chats::messages(&data.conn().unwrap(), &w.chat).unwrap();
        assert_eq!(left.len(), 2, "the message and what came after it are gone");
        assert_eq!(chats::messages(&data.conn().unwrap(), &w.app_chat).unwrap().len(), 1);

        let (status, timed) = w.get(&w.mine, "/v1/rewind?since=399").await;
        assert_eq!(status, 200, "{timed}");
        assert_eq!(timed["files"].as_array().unwrap().len(), 1, "without a conversation the key's work conversation is meant");
        assert_eq!(w.get(&w.other, &format!("/v1/rewind?since=399&conversation={}", w.work)).await.0, 404);
        assert_eq!(w.get(&w.mine, &format!("/v1/rewind?since=1&conversation={}", w.app_chat)).await.0, 404);
        let theirs = w.get(&w.other, "/v1/rewind?since=399").await.1["files"].clone();
        assert_eq!(theirs.as_array().unwrap().len(), 1, "another key sees only its own work's files: {theirs}");
        assert!(theirs[0].as_str().unwrap().ends_with("onlar.txt"));
        assert!(timed["files"][0].as_str().unwrap().ends_with("plan.txt"), "{timed}");
        assert_eq!(w.post(&w.mine, "/v1/rewind", json!({ "since": 399, "mode": "chat" })).await.0, 400);
        assert_eq!(w.post(&w.mine, "/v1/rewind", json!({ "since": "dün" })).await.0, 400);
        assert_eq!(w.post(&w.other, "/v1/rewind", json!({ "since": 399, "conversation": w.work })).await.0, 404);
        let (status, restored) = w.post(&w.mine, "/v1/rewind", json!({ "since": 399 })).await;
        assert_eq!(status, 200, "{restored}");
        assert_eq!(restored["restored"].as_array().unwrap().len(), 1);
        assert_eq!(std::fs::read_to_string(&worked).unwrap(), "ilk");
        assert_eq!(std::fs::read_to_string(dir.join("uygulama.txt")).unwrap(), "son", "files the app's own chat changed at the same time stay as they are");
        assert_eq!(std::fs::read_to_string(dir.join("onlar.txt")).unwrap(), "son", "files another key's work changed stay as they are");
        assert_eq!(crate::tools::computer::checkpoints::changed_since(&data.conn().unwrap(), &w.app_chat, 0).unwrap().len(), 1, "the app chat's own way back is kept");
        assert_eq!(crate::tools::computer::checkpoints::changed_since(&data.conn().unwrap(), &w.their_work, 0).unwrap().len(), 1);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_key_edits_fills_and_deletes_only_the_writing_its_own_work_made() {
        let _one = ONE_AT_A_TIME.lock().await;
        let w = World::new("controls-artifacts").await;
        let data = w.t.data();
        let make = |session: &str, kind: &str, content: &str| {
            let author = Author { source: Source::Api, session: Some(session.to_string()), speaker: None };
            crate::agent::artifacts::create(&data.conn().unwrap(), &author, &crate::agent::artifacts::NewArtifact { kind, language: None, title: "Bütçe", content }, None, 30).unwrap().id
        };
        let sheet = make(&w.work, "sheet", "Kalem,Tutar\nKira,100");
        let note = make(&w.chat, "document", "# Not");
        let app = make(&w.app_chat, "document", "# Uygulama");
        let theirs = make(&w.their_work, "document", "# Onların");

        let (status, saved) = w.post(&w.mine, &format!("/v1/artifacts/{note}"), json!({ "content": "# Yeni not" })).await;
        assert_eq!(status, 200, "{saved}");
        assert_eq!((saved["content"].clone(), saved["version"].clone()), (json!("# Yeni not"), json!(2)));
        assert_eq!(w.post(&w.mine, &format!("/v1/artifacts/{note}"), json!({ "content": 3 })).await.0, 400);
        assert_eq!(w.post(&w.other, &format!("/v1/artifacts/{note}"), json!({ "content": "x" })).await.0, 404);
        assert_eq!(w.post(&w.mine, &format!("/v1/artifacts/{app}"), json!({ "content": "x" })).await.0, 404);
        assert_eq!(w.post(&w.mine, &format!("/v1/artifacts/{theirs}"), json!({ "content": "x" })).await.0, 404);
        assert_eq!(crate::agent::artifacts::content(&data.conn().unwrap(), &app, None).unwrap(), "# Uygulama");

        let (status, filled) = w.post(&w.mine, &format!("/v1/artifacts/{sheet}/cell"), json!({ "row": 1, "col": 1, "value": "250" })).await;
        assert_eq!(status, 200, "{filled}");
        assert_eq!(filled["content"], "Kalem,Tutar\nKira,250");
        let (status, grown) = w.post(&w.mine, &format!("/v1/artifacts/{sheet}/cell"), json!({ "row": 2, "col": 0, "value": "Su" })).await;
        assert_eq!(status, 200, "{grown}");
        assert!(grown["content"].as_str().unwrap().ends_with("Su,"), "{grown}");
        assert_eq!(w.post(&w.mine, &format!("/v1/artifacts/{sheet}/cell"), json!({ "row": 90, "col": 0, "value": "x" })).await.0, 400);
        assert_eq!(w.post(&w.mine, &format!("/v1/artifacts/{note}/cell"), json!({ "row": 0, "col": 0, "value": "x" })).await.0, 400, "only a table has cells");
        assert_eq!(w.post(&w.mine, &format!("/v1/artifacts/{sheet}/cell"), json!({ "row": -1, "col": 0, "value": "x" })).await.0, 400);
        assert_eq!(w.post(&w.other, &format!("/v1/artifacts/{sheet}/cell"), json!({ "row": 0, "col": 0, "value": "x" })).await.0, 404);

        let (_, listed) = w.get(&w.mine, "/v1/state/artifacts").await;
        let own: Vec<(Value, Value)> = listed["items"].as_array().unwrap().iter().map(|a| (a["id"].clone(), a["own"].clone())).collect();
        assert!(own.contains(&(json!(sheet), json!(true))) && own.contains(&(json!(note), json!(true))), "{listed}");
        assert!(own.iter().filter(|(id, _)| *id == json!(app)).all(|(_, o)| *o == json!(false)));

        assert_eq!(w.delete(&w.other, &format!("/v1/artifacts/{note}")).await.0, 404);
        assert_eq!(w.delete(&w.mine, &format!("/v1/artifacts/{app}")).await.0, 404);
        let (status, deleted) = w.delete(&w.mine, &format!("/v1/artifacts/{note}")).await;
        assert_eq!((status, deleted["deleted"].clone()), (200, json!(true)));
        assert!(crate::agent::artifacts::get_any(&data.conn().unwrap(), &note).unwrap().is_none());
        assert!(crate::agent::artifacts::get_any(&data.conn().unwrap(), &app).unwrap().is_some());
        assert_eq!(w.delete(&w.mine, &format!("/v1/artifacts/{note}")).await.0, 404);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_key_reads_the_versions_of_writing_it_may_see_and_restores_only_its_own() {
        let _one = ONE_AT_A_TIME.lock().await;
        let w = World::new("controls-artifact-versions").await;
        let data = w.t.data();
        let make = |session: &str, content: &str| {
            let author = Author { source: Source::Api, session: Some(session.to_string()), speaker: None };
            crate::agent::artifacts::create(&data.conn().unwrap(), &author, &crate::agent::artifacts::NewArtifact { kind: "document", language: None, title: "Mektup", content }, None, 30).unwrap().id
        };
        let note = make(&w.chat, "# Birinci");
        let theirs = make(&w.their_work, "# Onların");
        assert_eq!(w.post(&w.mine, &format!("/v1/artifacts/{note}"), json!({ "content": "# İkinci" })).await.0, 200);

        let (status, latest) = w.get(&w.mine, &format!("/v1/artifacts/{note}")).await;
        assert_eq!(status, 200, "{latest}");
        assert_eq!((latest["version"].clone(), latest["content"].clone(), latest["artifact"]["version"].clone()), (json!(2), json!("# İkinci"), json!(2)));
        assert_eq!(latest["versions"].as_array().unwrap().len(), 2, "{latest}");
        let (status, first) = w.get(&w.mine, &format!("/v1/artifacts/{note}?version=1")).await;
        assert_eq!(status, 200, "{first}");
        assert_eq!((first["version"].clone(), first["content"].clone(), first["artifact"]["version"].clone()), (json!(1), json!("# Birinci"), json!(2)));
        assert_eq!(w.get(&w.mine, &format!("/v1/artifacts/{note}?version=9")).await.0, 404, "a version that never was");
        assert_eq!(w.get(&w.mine, &format!("/v1/artifacts/{note}?version=sıfır")).await.0, 400);
        assert_eq!(w.get(&w.other, &format!("/v1/artifacts/{note}")).await.0, 200, "the owner's other key may read what it may see, as it may read the conversation");
        let given = {
            let conn = data.conn().unwrap();
            let ayse = crate::people::create(&conn, &crate::people::PersonInput { name: "Ayşe Kaya".into(), ..crate::people::PersonInput::default() }, "manual", 40).unwrap();
            let key = store::create_key(&conn, "Ayşe'nin istemcisi", store::KeyLimits { rate_limit: None, expires_at: None }, 41).unwrap();
            store::set_key_person(&conn, &key.key.id, Some(&ayse)).unwrap();
            key.secret
        };
        assert_eq!(w.get(&given, &format!("/v1/artifacts/{note}")).await.0, 404, "a key the owner gave to a person never reads writing outside what that person may see");
        assert_eq!(w.get(&w.mine, "/v1/artifacts/yok").await.0, 404);

        assert_eq!(w.post(&w.mine, &format!("/v1/artifacts/{note}/restore"), json!({ "version": 0 })).await.0, 400);
        assert_eq!(w.post(&w.other, &format!("/v1/artifacts/{note}/restore"), json!({ "version": 1 })).await.0, 404);
        let (status, restored) = w.post(&w.mine, &format!("/v1/artifacts/{note}/restore"), json!({ "version": 1 })).await;
        assert_eq!(status, 200, "{restored}");
        assert_eq!((restored["version"].clone(), restored["content"].clone()), (json!(3), json!("# Birinci")), "restoring writes the old text as a new version");
        assert_eq!(restored["versions"].as_array().unwrap().len(), 3);
        assert_eq!(crate::agent::artifacts::content(&data.conn().unwrap(), &note, None).unwrap(), "# Birinci");
        assert_eq!(crate::agent::artifacts::content(&data.conn().unwrap(), &theirs, None).unwrap(), "# Onların");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_key_lists_and_forgets_only_the_files_its_own_work_wrote() {
        let _one = ONE_AT_A_TIME.lock().await;
        let w = World::new("controls-made").await;
        let data = w.t.data();
        let dir = crate::testing::TempDir::new("controls-made-files");
        let write = |session: &str, name: &str| {
            let path = dir.join(name);
            std::fs::write(&path, "içerik").unwrap();
            let conn = data.conn().unwrap();
            crate::tools::computer::made::record(&conn, &path, "file", &crate::tools::computer::made::Origin { session: Some(session.to_string()), speaker: None, source: "api".into() }, 40).unwrap();
            crate::tools::computer::made::all(&conn).unwrap().into_iter().find(|f| f.path == crate::tools::computer::made::key(&path)).unwrap().id
        };
        let mine = write(&w.work, "rapor.md");
        let app = write(&w.app_chat, "uygulama.md");
        let theirs = write(&w.their_work, "onlar.md");

        let (status, listed) = w.get(&w.mine, "/v1/made").await;
        assert_eq!(status, 200, "{listed}");
        assert_eq!(ids(&listed, "items"), vec![mine.clone()]);
        assert_eq!((listed["items"][0]["title"].clone(), listed["items"][0]["bytes"].clone(), listed["items"][0]["missing"].clone()), (json!("rapor.md"), json!("içerik".len()), json!(false)));
        assert_eq!(ids(&w.get(&w.other, "/v1/made").await.1, "items"), vec![theirs.clone()]);

        assert_eq!(w.post(&w.other, &format!("/v1/made/{mine}/forget"), json!({})).await.0, 404);
        assert_eq!(w.post(&w.mine, &format!("/v1/made/{app}/forget"), json!({})).await.0, 404);
        assert_eq!(w.post(&w.mine, &format!("/v1/made/{theirs}/forget"), json!({})).await.0, 404);
        let (status, forgot) = w.post(&w.mine, &format!("/v1/made/{mine}/forget"), json!({})).await;
        assert_eq!((status, forgot["forgotten"].clone()), (200, json!(true)));
        assert!(dir.join("rapor.md").exists(), "forgetting takes it off the list; the file stays where it is");
        assert_eq!(w.get(&w.mine, "/v1/made").await.1["items"], json!([]));
        assert!(crate::tools::computer::made::get(&data.conn().unwrap(), &app).unwrap().is_some());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_specters_book_and_the_permission_rules_are_read_only_for_any_live_key() {
        let _one = ONE_AT_A_TIME.lock().await;
        let w = World::new("controls-read").await;
        let data = w.t.data();
        crate::tools::computer::rules::add(&data, crate::tools::computer::rules::Kind::Shell, "git status", 50).unwrap();

        let (status, book) = w.get(&w.mine, "/v1/specters").await;
        assert_eq!(status, 200, "{book}");
        assert_eq!(book["engraved"], false);
        assert!(book["specters"].as_array().unwrap().iter().all(|s| s["ready"] == json!(false) && s["kind"].is_string()), "{book}");
        assert!(book["specters"].as_array().unwrap().iter().all(|s| s.get("people").is_none() && s.get("price_micro").is_none() && s.get("priceMicro").is_none()), "who a Specter talks to and its price stay in BlackShard");
        assert_eq!(w.get(&w.other, "/v1/specters").await.0, 200);
        assert_eq!(w.get("bsk_yanlis", "/v1/specters").await.0, 401);

        let (status, rules) = w.get(&w.mine, "/v1/permissions").await;
        assert_eq!(status, 200, "{rules}");
        assert_eq!((rules["rules"][0]["pattern"].clone(), rules["rules"][0]["kind"].clone()), (json!("git status"), json!("shell")));
        assert!(rules["blocked_apps"].as_array().is_some_and(|a| !a.is_empty()));
        assert_eq!(w.get("bsk_yanlis", "/v1/permissions").await.0, 401);
        assert_eq!(w.post(&w.mine, "/v1/permissions", json!({ "kind": "shell", "pattern": "rm" })).await.0, 405, "adding a rule stays in BlackShard");
        assert_eq!(crate::tools::computer::rules::load(&data).unwrap().len(), 1);
    }

    #[test]
    fn a_specter_picked_for_a_request_only_ever_narrows_what_that_key_may_see() {
        let root = crate::testing::TempDir::new("controls-specter-narrow");
        let profile = "0123456789abcdef0123456789abcdef";
        let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
        let conn = data.conn().unwrap();
        let others = [None, Some("Ayşe · İstemci #abc123"), Some("Mehmet"), Some("Ayşe")];
        for bound in [None, Some("Ayşe")] {
            let cell = crate::agent::SpeakerCell::bound(bound.map(str::to_string), bound.is_some(), " · İstemci #abc123".into(), "abc123");
            let caller = crate::agent::Caller::Api(std::sync::Arc::clone(&cell));
            let usual = caller.viewer(&conn).unwrap();
            for picked in ["bond", "legacy", "expert"] {
                cell.set_specters(Some(vec![picked.into()]));
                let narrow = caller.viewer(&conn).unwrap();
                assert_eq!((narrow.speaker.clone(), narrow.session.clone(), narrow.works), (usual.speaker.clone(), usual.session.clone(), usual.works), "a Specter never changes who is speaking or where");
                for owner in others {
                    assert!(!narrow.sees_speaker(owner) || usual.sees_speaker(owner), "{picked} sees {owner:?} although the key alone wouldn't");
                    assert!(!narrow.owns_speaker(owner) || usual.owns_speaker(owner));
                }
                assert!(!narrow.sees_speaker(None) && usual.sees_speaker(None), "records that belong to nobody close under a Specter");
                assert_eq!(usual.index_filter(), json!({ "match_all": {} }));
                assert_ne!(narrow.index_filter(), json!({ "match_all": {} }), "memory search is filtered under a Specter");
                let mut args = Vec::new();
                assert_eq!(usual.sql_clause(&mut args), "1 = 1");
                assert_ne!(narrow.sql_clause(&mut Vec::new()), "1 = 1");
                assert!(crate::tools::computer::confined(&data, &caller) || !crate::tools::SpecterGate::of(&conn, &[picked.to_string()]).is_ok_and(|g| g.workspace), "a Specter with a workspace works only inside it");
            }
            cell.set_specters(None);
            assert_eq!(caller.viewer(&conn).unwrap(), usual);
        }
    }

    #[test]
    fn a_specter_picked_for_one_request_scopes_only_that_requests_viewer() {
        let cell = crate::agent::SpeakerCell::new(None, false);
        let root = crate::testing::TempDir::new("controls-specter-cell");
        let profile = "0123456789abcdef0123456789abcdef";
        let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
        let conn = data.conn().unwrap();
        let caller = crate::agent::Caller::Api(std::sync::Arc::clone(&cell));
        assert_eq!(caller.viewer(&conn).unwrap().specters, None);
        cell.set_specters(Some(vec!["expert".into()]));
        assert_eq!(caller.viewer(&conn).unwrap().specters, Some(vec!["expert".to_string()]));
        let fresh = crate::agent::Caller::Api(crate::agent::SpeakerCell::new(None, false));
        assert_eq!(fresh.viewer(&conn).unwrap().specters, None, "another request starts with the whole clone");
        cell.set_specters(Some(Vec::new()));
        assert_eq!(caller.viewer(&conn).unwrap().specters, None);
    }
}
