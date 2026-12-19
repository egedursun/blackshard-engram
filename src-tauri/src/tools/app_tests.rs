use serde_json::{json, Value};

use super::*;
use crate::testing::{MockModel, TestApp};

struct Desk {
    t: TestApp,
    hub: Hub,
    data: Arc<UserData>,
    caller: Caller,
    session: String,
}

fn desk(tag: &str) -> Desk {
    let t = TestApp::new(tag);
    let data = t.data();
    let hub = t.state().active_tools().unwrap();
    let session = crate::chat::store::create_session(&data.conn().unwrap(), "Masa", 1).unwrap().id;
    Desk { caller: Caller::Chat(session.clone()), t, hub, data, session }
}

impl Desk {
    async fn call(&self, name: &str, args: Value) -> (bool, String) {
        let result = self.hub.call(&self.data, &self.caller, name, args).await;
        let text: String = result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n");
        (result.is_error != Some(true), text)
    }
}

fn json_in(text: &str) -> Value {
    let start = text.find('{').unwrap_or(0);
    serde_json::from_str(&text[start..]).unwrap_or(Value::Null)
}

mod integration {
    use super::*;

    #[tokio::test(flavor = "multi_thread")]
    async fn helpers_started_from_a_tool_report_back_and_can_be_listed_waited_for_and_stopped() {
        let d = desk("app-helpers");
        let _model = MockModel::start(Vec::new(), "Bitti: deniz mavi.").await;
        let (ok, text) = d.call("agent_run", json!({ "tasks": [{ "title": "Deniz", "prompt": "Denizi anlat" }], "background": false })).await;
        assert!(ok, "{text}");
        assert!(text.contains("deniz mavi"), "a waited run returns the reports: {text}");
        let (ok, started) = d.call("agent_run", json!({ "tasks": [{ "title": "Dağ", "prompt": "Dağı anlat" }, { "title": "Göl", "prompt": "Gölü anlat" }] })).await;
        assert!(ok, "{started}");
        let run_id = json_in(&started)["run_id"].as_str().map(str::to_string).expect("a background run has an id");
        let (ok, waited) = d.call("agent_wait", json!({ "run_id": run_id, "timeout": 60 })).await;
        assert!(ok && waited.contains("deniz mavi"), "{waited}");
        let (ok, listed) = d.call("agent_list", json!({})).await;
        assert!(ok && listed.contains(&run_id), "{listed}");
        let (ok, status) = d.call("agent_status", json!({ "run_id": run_id })).await;
        assert!(ok, "{status}");
        assert!(d.call("agent_stop", json!({ "run_id": run_id })).await.0);
        assert!(!d.call("agent_run", json!({ "tasks": [] })).await.0);
        let views = crate::agent::subagents::of_session(&d.data.conn().unwrap(), &d.session).unwrap();
        assert_eq!(views.len(), 3);
        assert!(views.iter().all(|v| v.status == "done"));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn questions_reach_the_window_and_the_answer_comes_back_to_the_model() {
        use tauri::Listener;
        let d = desk("app-ask");
        let questions = d.hub.clone();
        d.hub.questions().set_owner("");
        d.t.app.listen_any(crate::tools::question::EVENT, move |event| {
            let q: Value = serde_json::from_str(event.payload()).unwrap();
            if q["status"] == "pending" {
                let answer = crate::tools::question::Answer { answers: vec![crate::tools::question::Reply { choices: vec!["Çay".into()], other: None }] };
                questions.questions().answer(q["id"].as_str().unwrap(), answer);
            }
        });
        let (ok, text) = d.call("ask_user", json!({ "question": "Ne içersin?", "options": ["Çay", "Kahve"] })).await;
        assert!(ok && text.contains("Çay"), "{text}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn reaching_out_from_a_conversation_delivers_a_message_with_the_app() {
        let d = desk("app-reach");
        crate::agent::set_session_speaker(&d.data.conn().unwrap(), &d.session, Some("Ayşe"), true, 2).unwrap();
        let (ok, text) = d.call("reach_out", json!({ "message": "Seni düşündüm" })).await;
        assert!(ok, "{text}");
        assert!(json_in(&text)["sent"] == true);
        let (ok, sent) = d.call("reach_out_list", json!({})).await;
        assert!(ok && sent.contains("Seni düşündüm"), "{sent}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn songs_and_drawings_are_found_listed_and_opened_and_making_new_ones_waits_for_the_engine() {
        let d = desk("app-media");
        let (song, drawing) = ("c".repeat(32), "d".repeat(32));
        {
            let conn = d.data.conn().unwrap();
            std::fs::create_dir_all(crate::agent::songs::dir(&d.data)).unwrap();
            std::fs::write(crate::agent::songs::dir(&d.data).join(format!("{song}.mp3")), b"mp3").unwrap();
            crate::agent::songs::insert(&conn, &crate::agent::songs::NewSong { id: &song, session: Some(&d.session), speaker: None, source: "chat", reason: "request", title: "Yaz", style: "pop", lyrics: Some("[Verse]\nDeniz"), language: Some("tr"), voice: "own", about: Some("yaz"), bpm: Some(100), keyscale: None, timesignature: None, duration_ms: 1000, seed: 1, model: "m", revision: "r", file_name: &format!("{song}.mp3"), byte_size: 3, message_id: None }, 5).unwrap();
            std::fs::create_dir_all(crate::agent::drawings::dir(&d.data)).unwrap();
            image::RgbImage::new(4, 4).save(crate::agent::drawings::dir(&d.data).join(format!("{drawing}.png"))).unwrap();
            crate::agent::drawings::insert(&conn, &crate::agent::drawings::NewDrawing { id: &drawing, session: Some(&d.session), speaker: None, source: "chat", reason: "request", title: "Fener", prompt: "a lighthouse", depicts: None, seed: 1, model: "m", revision: "r", width: 4, height: 4, steps: 1, file_name: &format!("{drawing}.png"), byte_size: 3, message_id: None }, 5).unwrap();
        }
        for (name, args) in [("song_list", json!({})), ("song_open", json!({ "song_ids": [song] })), ("drawing_list", json!({})), ("drawing_view", json!({ "drawing_ids": [drawing] }))] {
            let (ok, text) = d.call(name, args.clone()).await;
            assert!(ok, "{name}: {text}");
        }
        assert!(!d.call("song_open", json!({ "song_ids": ["bozuk"] })).await.0);
        assert!(!d.call("drawing_view", json!({ "drawing_ids": ["bozuk"] })).await.0);
        let (made, said) = d.call("compose", json!({ "title": "Yeni", "style": "folk", "lyrics": "[Verse]\nSöz" })).await;
        assert!(!made, "without the music engine nothing is composed: {said}");
        let (made, said) = d.call("draw", json!({ "title": "Yeni", "prompt": "a cat" })).await;
        assert!(!made, "without the image engine nothing is drawn: {said}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_artifact_is_exported_into_the_workspace_and_remembered_as_made() {
        let d = desk("app-export");
        let ws = crate::testing::TempDir::new("app-export-ws");
        computer::save(&d.data, &computer::Settings { workspace: ws.to_string_lossy().into_owned(), mode: computer::Mode::Workspace, network: false, room: None }).unwrap();
        registry::set_enabled(&d.data, registry::SYSTEM, true).unwrap();
        let (ok, made) = d.call("artifact_create", json!({ "title": "Bütçe", "kind": "sheet", "content": "A,B\n1,=A2*2" })).await;
        assert!(ok, "{made}");
        let id = json_in(&made)["artifact"]["id"].as_str().unwrap().to_string();
        let (ok, exported) = d.call("artifact_export", json!({ "id": id, "format": "csv" })).await;
        assert!(ok, "{exported}");
        let file = std::fs::read_dir(ws.path()).unwrap().flatten().find(|e| e.file_name().to_string_lossy().ends_with(".csv")).expect("the export lands in the workspace");
        assert_eq!(std::fs::read_to_string(file.path()).unwrap(), "A,B\n1,2");
    }
}

mod collective_integration {
    mod integration {
        use super::super::*;
        use crate::collective::testkit::{self, Fake};

        #[tokio::test(flavor = "multi_thread")]
        async fn engram_tools_search_inspect_and_keep_contacts_through_the_server() {
            let fake = Fake::current().await;
            let p = testkit::profile("app-collective");
            let app = p.app();
            p.state.tools.attach_test(app.handle().clone());
            let hub = p.state.active_tools().unwrap();
            hub.attach_test(app.handle().clone());
            let session = crate::chat::store::create_session(&p.data.conn().unwrap(), "Masa", 1).unwrap().id;
            let caller = Caller::Chat(session);
            let call = |name: &'static str, args: Value| {
                let (hub, data, caller) = (hub.clone(), Arc::clone(&p.data), caller.clone());
                async move {
                    let r = hub.call(&data, &caller, name, args).await;
                    (r.is_error != Some(true), r.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n"))
                }
            };
            let (ok, said) = call("engram_search", json!({ "criteria": ["deniz"] })).await;
            assert!(!ok, "before Cloud Sync there is no Collective search: {said}");
            testkit::started(&p);
            let mut local = crate::collective::load(&p.state, &p.id);
            local.started = true;
            crate::collective::save(&p.state, &p.id, &local).unwrap();
            fake.json("POST", collective_protocol::discovery::paths::SEARCH, json!({ "total": 0, "criteria": 1, "partial": false, "page": 1, "pages": 0, "cards": [] }));
            let (_, said) = call("engram_search", json!({ "criteria": ["deniz"], "online": true })).await;
            assert_eq!(fake.seen("POST", collective_protocol::discovery::paths::SEARCH).len(), 1, "the search goes to the server: {said}");
            let id = "ab".repeat(16);
            fake.json("POST", collective_protocol::discovery::paths::INSPECT, json!({ "people": [{ "id": id, "found": false, "name": null, "photo": null, "specters": [] }] }));
            let (_, said) = call("engram_inspect", json!({ "ids": [id] })).await;
            assert!(!fake.seen("POST", collective_protocol::discovery::paths::INSPECT).is_empty(), "{said}");
            assert!(!call("engram_inspect", json!({ "ids": ["kisa"] })).await.0, "an id that isn't an engram id is refused before the server");
            assert!(!call("engram_card", json!({ "id": id, "specter": "uzman" })).await.0, "an unknown Specter has no card");
            assert!(!call("engram_card", json!({ "id": "x" })).await.0);
            for name in ["engram_save", "engram_delete", "engram_block"] {
                assert!(!call(name, json!({ "id": "x" })).await.0, "{name} checks the id");
                let _ = call(name, json!({ "id": id })).await;
            }
            let (ok, said) = call("engram_list", json!({})).await;
            assert!(ok, "{said}");
            let (ok, said) = call("engram_contact", json!({ "to": "x", "message": "Merhaba" })).await;
            assert!(!ok, "{said}");
            assert!(fake.all().iter().all(|s| !s.path.contains("7900")));
        }
    }
}
