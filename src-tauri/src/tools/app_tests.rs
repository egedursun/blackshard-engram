use serde_json::{json, Value};

use super::*;
use crate::testing::{MockModel, TestApp};

struct Desk {
    hub: Hub,
    data: Arc<UserData>,
    caller: Caller,
    session: String,
    t: TestApp,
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

    async fn replies(&self, count: usize) -> String {
        let state = self.t.state();
        let messages = || crate::chat::store::messages(&self.data.conn().unwrap(), &self.session).unwrap();
        crate::testing::wait_until(&self.t.app, crate::chat::MESSAGE_EVENT, || !state.chat.is_running(&self.session) && messages().iter().filter(|m| m.role == "assistant" && m.status != "streaming").count() >= count).await;
        serde_json::to_string(&messages()).unwrap()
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
        let _model = MockModel::start(&d.t.profile, Vec::new(), "Bitti: deniz mavi.").await;
        let (ok, text) = d.call("agent_run", json!({ "tasks": [{ "title": "Deniz", "prompt": "Denizi anlat" }], "background": false })).await;
        assert!(ok, "{text}");
        assert!(text.contains("deniz mavi"), "a waited run returns the reports: {text}");
        let (ok, started) = d.call("agent_run", json!({ "tasks": [{ "title": "Dağ", "prompt": "Dağı anlat" }, { "title": "Göl", "prompt": "Gölü anlat" }] })).await;
        assert!(ok, "{started}");
        let run_id = json_in(&started)["run_id"].as_str().map(str::to_string).expect("a background run has an id");
        let reports = d.replies(1).await;
        assert!(reports.contains("Dağ") && reports.contains("Göl"), "the finished helpers report back into the conversation: {reports}");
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
    async fn a_finished_helper_picks_up_again_when_messaged_and_reports_anew() {
        let d = desk("app-helper-message");
        let _model = MockModel::start(&d.t.profile, Vec::new(), "Rapor: dağlar yüksek.").await;
        let (ok, text) = d.call("agent_run", json!({ "tasks": [{ "title": "Dağ", "prompt": "Dağları anlat" }], "background": false })).await;
        assert!(ok, "{text}");
        let run_id = crate::agent::subagents::of_session(&d.data.conn().unwrap(), &d.session).unwrap()[0].run_id.clone();
        assert!(d.call("agent_message", json!({ "run_id": "yok", "index": 0, "message": "x" })).await.1.contains("No helpers"));
        assert!(d.call("agent_message", json!({ "run_id": run_id, "index": 3, "message": "x" })).await.1.contains("index is one of the helpers"));
        let (ok, said) = d.call("agent_message", json!({ "run_id": run_id, "index": 0, "message": "   " })).await;
        assert!(!ok && said == crate::t!("core.subagents.empty_message"), "{said}");
        let (ok, said) = d.call("agent_message", json!({ "run_id": run_id, "index": 0, "message": "En yükseğini de söyle" })).await;
        assert!(ok && said.contains("resumed"), "{said}");
        assert!(d.replies(1).await.contains("dağlar yüksek"), "the resumed helper reports back into the conversation");
        let (ok, waited) = d.call("agent_wait", json!({ "run_id": run_id, "timeout": 60 })).await;
        assert!(ok && waited.contains("dağlar yüksek"), "{waited}");
        let transcript = crate::agent::subagents::transcript(&d.data.conn().unwrap(), &run_id, 0).unwrap().unwrap();
        assert!(serde_json::to_string(&transcript).unwrap().contains("En yükseğini de söyle"), "the follow-up is part of the helper's transcript");
        assert!(crate::commands::tools::helper_message(crate::testing::caller(), d.t.handle().clone(), d.t.state(), run_id.clone(), 0, "Bir de nehirler".into()).await.unwrap());
        d.replies(2).await;
        let (ok, waited) = d.call("agent_wait", json!({ "run_id": run_id, "timeout": 60 })).await;
        assert!(ok && waited.contains("dağlar yüksek"), "{waited}");
        assert!(crate::commands::tools::helper_message(crate::testing::caller(), d.t.handle().clone(), d.t.state(), "yok".into(), 0, "x".into()).await.is_err());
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
            crate::agent::songs::insert(&conn, &crate::agent::songs::NewSong { id: &song, session: Some(&d.session), speaker: None, source: "chat", reason: "request", title: "Yaz", style: "pop", lyrics: Some("[Verse]\nDeniz"), language: Some("tr"), voice: "own", about: Some("yaz"), bpm: Some(100), keyscale: None, timesignature: None, duration_ms: 1000, seed: 1, model: "m", revision: "r", file_name: &format!("{song}.mp3"), byte_size: 3, message_id: None, recorded: None, lines: &[] }, 5).unwrap();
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
    async fn dna_tools_appear_once_a_file_is_analysed_and_answer_through_the_hub() {
        let d = desk("app-dna");
        registry::set_enabled(&d.data, registry::DNA, true).unwrap();
        assert!(!d.call("dna_overview", json!({})).await.0, "without an analysed file the DNA tools are not offered");
        let source = d.data.dna_dir.join("chip.txt");
        std::fs::create_dir_all(&d.data.dna_dir).unwrap();
        std::fs::write(&source, "rs1\t1\t100\tAA\n").unwrap();
        let file = crate::dna::store::add(&d.data, &source, "chip.txt").unwrap();
        {
            let conn = d.data.conn().unwrap();
            conn.execute("UPDATE dna_files SET status = 'done', kind = 'chip', genotypes = 1, analyzed_at = 1 WHERE id = ?1", [&file.id]).unwrap();
            for (section, body) in dna::tests::fixture() {
                conn.execute("INSERT INTO dna_results (file_id, section, body) VALUES (?1, ?2, ?3)", rusqlite::params![file.id, section, body.to_string()]).unwrap();
            }
        }
        dna::tests::index(&crate::dna::store::genotypes_path(&d.data, &file.id), false, &[("rs429358", "19", 45411941)], &[("19", 45411941, "CT")], &[], &[]);
        for (name, args, needle) in [
            ("dna_overview", json!({}), "H1"),
            ("dna_traits", json!({ "query": "height" }), "PGS000297"),
            ("dna_health_risks", json!({ "category": "Cancer" }), "Breast cancer"),
            ("dna_clinvar", json!({ "carrier_only": true }), "Hemochromatosis"),
            ("dna_drug_response", json!({ "drug": "clopidogrel" }), "Intermediate Metabolizer"),
            ("dna_lookup", json!({ "variant": "rs429358" }), "\"genotype\":\"CT\""),
        ] {
            let (ok, text) = d.call(name, args).await;
            assert!(ok && text.contains(needle) && text.contains("not a diagnosis"), "{name}: {text}");
        }
        let (ok, text) = d.call("dna_lookup", json!({ "variant": "kromozom" })).await;
        assert!(!ok && text == crate::t!("core.dna.tools.variant_invalid"), "{text}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn images_shown_in_a_chat_are_listed_by_period_and_viewed_by_id() {
        let d = desk("app-images");
        let (ok, said) = d.call("image_list", json!({})).await;
        assert!(!ok && said.contains("No one has sent you an image"), "{said}");
        let id = crate::chat::store::new_id();
        {
            let conn = d.data.conn().unwrap();
            let staging = d.t.root().join("gelen.jpg");
            let mut jpeg = std::io::Cursor::new(Vec::new());
            image::RgbImage::from_pixel(8, 6, image::Rgb([200, 120, 40])).write_to(&mut jpeg, image::ImageFormat::Jpeg).unwrap();
            std::fs::write(&staging, jpeg.get_ref()).unwrap();
            let owner = crate::agent::Owner::session(&conn, &d.session).unwrap();
            crate::agent::promote(&d.data, &conn, &owner, &crate::agent::Staged { id: &id, kind: crate::agent::Kind::Image, name: "gün batımı.jpg", mime: "image/jpeg", bytes: jpeg.get_ref().len() as i64, chars: 0, path: &staging, original: None }, crate::commands::now_ms()).unwrap();
        }
        let (ok, listed) = d.call("image_list", json!({ "limit": 5 })).await;
        assert!(ok && listed.contains(&id) && listed.contains("gün batımı.jpg"), "{listed}");
        let (ok, said) = d.call("image_list", json!({ "from": "2001-01-01", "to": "2001-01-02" })).await;
        assert!(!ok && said.contains("in this period"), "{said}");
        assert!(!d.call("image_list", json!({ "from": "dün" })).await.0, "a day that isn't a date is refused");
        let missing = crate::chat::store::new_id();
        let shown = d.hub.call(&d.data, &d.caller, "image_view", json!({ "image_ids": [id.to_uppercase(), "bozuk", missing] })).await;
        assert_ne!(shown.is_error, Some(true));
        assert!(shown.content.iter().any(|c| c.as_image().is_some()), "the clone sees the image itself");
        let text: String = shown.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect();
        assert!(text.contains("gün batımı.jpg") && text.contains(&format!("Not found: {missing}")), "{text}");
        assert!(d.call("image_view", json!({ "image_ids": [] })).await.1.contains("32-character"));
        let (ok, said) = d.call("image_view", json!({ "image_id": crate::chat::store::new_id() })).await;
        assert!(!ok && said.contains("None of these images"), "asking only for images that don't exist is an error, not an empty success: {said}");
        let (ok, said) = d.call("image_search", json!({ "query": "sunset" })).await;
        assert!(!ok, "without the search engine image search says so: {said}");
        assert!(!d.call("image_search", json!({})).await.0);
        assert!(!d.call("doc_search", json!({})).await.0);
        assert!(!d.call("doc_search", json!({ "query": "kira", "document_id": crate::chat::store::new_id() })).await.0);
        let (ok, said) = d.call("doc_search", json!({ "query": "kira" })).await;
        assert!(!ok, "without the search engine document search says so: {said}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn notes_documents_drawings_and_songs_are_found_through_the_search_engine() {
        let d = desk("app-search");
        let _indices = crate::testing::Indices::of_profile(&d.t.profile);
        let Some(port) = crate::testing::search_port() else { return };
        let search = d.t.state().search.clone();
        search.attach_test_node(port);
        d.hub.attach_test_search(search.clone());
        let client = search.client().expect("the test node answers");
        crate::search::indexer::sync(&client, &d.data, None, &|_, _| {}).await.unwrap();
        let first = d.call("life_save", json!({ "kind": "note", "content": "Ege kahveyi şekersiz ve sade içer." })).await;
        assert!(first.0, "{}", first.1);
        let (ok, second) = d.call("life_save", json!({ "kind": "note", "content": "Ege sabahları kahve içmeden çalışamaz." })).await;
        assert!(ok && second.contains("şekersiz"), "a new note is shown the similar ones already kept: {second}");
        let found = client.search(&crate::search::schema::text_alias(&d.data.profile_id), json!({ "query": { "bool": { "filter": [{ "term": { "kesit": "sonra" } }, { "term": { "writing_category": "not" } }] } } })).await.unwrap();
        assert_eq!(found.pointer("/hits/total/value").and_then(serde_json::Value::as_u64), Some(2), "both notes sit in the written memory index after the snapshot: {found}");
        let (ok, none) = d.call("received_search", json!({ "query": "zürafa" })).await;
        assert!(ok && none.contains("written memory index"), "an empty result says where else to look: {none}");
        assert!(!d.call("received_search", json!({})).await.0);
        assert!(!d.call("received_search", json!({ "query": "kahve", "kinds": ["uçak"] })).await.0);
        assert!(!d.call("received_search", json!({ "query": "kahve", "from": "geçen yıl" })).await.0);
        let doc = crate::chat::store::new_id();
        {
            let conn = d.data.conn().unwrap();
            let staging = d.t.root().join("kira.txt");
            let text = "Kira sözleşmesi: aylık kira 20.000 lira, depozito iki aylık.";
            std::fs::write(&staging, text).unwrap();
            let owner = crate::agent::Owner::session(&conn, &d.session).unwrap();
            crate::agent::promote(&d.data, &conn, &owner, &crate::agent::Staged { id: &doc, kind: crate::agent::Kind::Document, name: "kira.txt", mime: "text/plain", bytes: text.len() as i64, chars: text.chars().count() as i64, path: &staging, original: None }, crate::commands::now_ms()).unwrap();
        }
        let (ok, passages) = d.call("doc_search", json!({ "query": "depozito" })).await;
        assert!(ok && passages.contains(&doc), "{passages}");
        let (ok, inside) = d.call("doc_search", json!({ "query": "kira", "document_id": doc })).await;
        assert!(ok && inside.contains("kira.txt"), "{inside}");
        let (ok, nothing) = d.call("doc_search", json!({ "query": "uzay" })).await;
        assert!(ok && nothing.contains("No match"), "{nothing}");
        let (ok, said) = d.call("drawing_search", json!({ "query": "lighthouse" })).await;
        assert!(!ok && said.contains("haven't drawn"), "{said}");
        let (ok, said) = d.call("song_search", json!({ "query": "yaz" })).await;
        assert!(!ok && said.contains("haven't composed"), "{said}");
        let (song, drawing) = ("c".repeat(32), "d".repeat(32));
        {
            let conn = d.data.conn().unwrap();
            std::fs::create_dir_all(crate::agent::songs::dir(&d.data)).unwrap();
            std::fs::write(crate::agent::songs::dir(&d.data).join(format!("{song}.mp3")), b"mp3").unwrap();
            crate::agent::songs::insert(&conn, &crate::agent::songs::NewSong { id: &song, session: Some(&d.session), speaker: None, source: "chat", reason: "request", title: "Yaz akşamı", style: "turkish folk", lyrics: Some("[Verse]\nDeniz kenarında yaz akşamı"), language: Some("tr"), voice: "own", about: Some("Bodrum"), bpm: Some(100), keyscale: None, timesignature: None, duration_ms: 1000, seed: 1, model: "m", revision: "r", file_name: &format!("{song}.mp3"), byte_size: 3, message_id: None, recorded: None, lines: &[] }, 5).unwrap();
            std::fs::create_dir_all(crate::agent::drawings::dir(&d.data)).unwrap();
            image::RgbImage::new(4, 4).save(crate::agent::drawings::dir(&d.data).join(format!("{drawing}.png"))).unwrap();
            crate::agent::drawings::insert(&conn, &crate::agent::drawings::NewDrawing { id: &drawing, session: Some(&d.session), speaker: None, source: "chat", reason: "request", title: "Fener", prompt: "a lighthouse on a cliff in charcoal", depicts: Some("Bozcaada"), seed: 1, model: "m", revision: "r", width: 4, height: 4, steps: 1, file_name: &format!("{drawing}.png"), byte_size: 3, message_id: None }, 5).unwrap();
        }
        let (ok, said) = d.call("drawing_search", json!({ "query": "lighthouse" })).await;
        assert!(ok && said.contains(&drawing), "drawings are found by their words while the image model is away: {said}");
        let (ok, said) = d.call("song_search", json!({ "query": "deniz" })).await;
        assert!(ok && said.contains(&song), "{said}");
        let (ok, said) = d.call("image_search", json!({ "query": "sunset" })).await;
        assert!(!ok && said.contains("starting"), "image search needs the image model: {said}");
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
            let forwarded: Vec<String> = fake.all().into_iter().map(|s| s.path).filter(|p| p.contains(":7900")).collect();
            assert!(forwarded.is_empty(), "nothing is forwarded to the development server: {forwarded:?}");
        }
    }
}

mod contact_integration {
    mod integration {
        use super::super::*;
        use crate::collective::testkit::{self, Fake};
        use base64::Engine as _;

        fn text_of(r: &CallToolResult) -> String {
            r.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n")
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn engram_contact_sends_letters_keeps_conversations_asks_before_paying_and_cleans_up_after_a_refusal() {
            use tauri::Listener;
            let fake = Fake::current().await;
            let p = testkit::profile("app-contact");
            let (peer, peer_data) = p.another("Ayşe Kaya");
            p.state.sign_in(&p.id, testkit::PASSWORD, 9).unwrap();
            for id in [&p.id, &peer] {
                crate::collective::save(&p.state, id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
            }
            testkit::started(&p);
            let them = crate::collective::talk::Me::of(&p.state, &peer_data).unwrap();
            let their_key = hex::encode(them.key.verifying_key().to_bytes());
            fake.json("PUT", "/v1/messages/*", Value::Null);
            fake.json("POST", "/v1/messages/*", Value::Null);
            fake.on("POST", collective_protocol::conversations::paths::MESSAGES, |seen| testkit::ok(json!({ "id": seen.json()["id"], "held_micro": 1_500_000, "parts": 1 })));
            fake.json("GET", "/v1/profiles/{id}", json!({ "id": peer, "name": "Ayşe Kaya", "photo": null, "public_key": their_key }));
            fake.json("DELETE", "/v1/messages/{id}", Value::Null);
            let card = "## Kimlik\n- **Ad:** Ayşe\n\n## Değerler\n- Dürüstlük";
            fake.json("POST", collective_protocol::discovery::paths::INSPECT, json!({ "people": [{ "id": peer, "found": true, "name": "Ayşe Kaya", "photo": null, "specters": [{ "id": "bond", "kind": "bond", "name": null, "card": card, "price_micro": 1_500_000, "model": null, "workspace": false, "prestige": null, "online": true }] }] }));
            let app = p.app();
            p.state.tools.attach_test(app.handle().clone());
            let hub = p.state.active_tools().unwrap();
            hub.attach_test(app.handle().clone());
            hub.approvals().set_owner("");
            let session = crate::chat::store::create_session(&p.data.conn().unwrap(), "Masa", 1).unwrap().id;
            let chat = Caller::Chat(session.clone());
            let call = |caller: Caller, name: &'static str, args: Value| {
                let (hub, data) = (hub.clone(), Arc::clone(&p.data));
                async move {
                    let r = hub.call(&data, &caller, name, args).await;
                    (r.is_error != Some(true), text_of(&r))
                }
            };
            let sent = || fake.seen("POST", collective_protocol::conversations::paths::MESSAGES).len();
            let letter = |extra: Value| {
                let mut args = json!({ "to": peer.to_uppercase(), "specters": ["bond", "bond"], "price": 0, "message": "Kitabı bitirdin mi?" });
                for (k, v) in extra.as_object().unwrap() {
                    args[k] = v.clone();
                }
                args
            };
            let (ok, said) = call(chat.clone(), "engram_contact", json!({ "to": peer, "message": "Merhaba" })).await;
            assert!(!ok && said == crate::t!("core.collective.tools.contact_incomplete"), "{said}");
            let (ok, said) = call(chat.clone(), "engram_contact", letter(json!({}))).await;
            assert!(ok, "{said}");
            let first = json_in(&said);
            assert_eq!((first["status"].as_str(), first["held_credits"].as_f64()), (Some("sent"), Some(1.5)));
            let conversation = first["conversation"].as_str().unwrap().to_string();
            assert!(fake.seen("POST", collective_protocol::conversations::paths::MESSAGES)[0].json().to_string().contains(&peer), "the letter goes to the person asked for, whatever case the id came in");
            let (_, again) = call(chat.clone(), "engram_contact", letter(json!({ "message": "Bir de şu" }))).await;
            assert_eq!(json_in(&again)["conversation"].as_str(), Some(conversation.as_str()), "the same chat keeps writing in the same conversation");
            let (_, fresh) = call(chat.clone(), "engram_contact", letter(json!({ "new": true }))).await;
            assert_ne!(json_in(&fresh)["conversation"].as_str(), Some(conversation.as_str()), "new starts another conversation");
            let (_, named) = call(chat.clone(), "engram_contact", letter(json!({ "conversation": conversation }))).await;
            assert_eq!(json_in(&named)["conversation"].as_str(), Some(conversation.as_str()));
            let attached = base64::engine::general_purpose::STANDARD.encode("liste: elma, armut");
            let (ok, said) = call(chat.clone(), "engram_contact", letter(json!({ "files": [{ "name": "liste.txt", "data": format!("data:text/plain;base64,{attached}") }] }))).await;
            assert!(ok, "a file the clone hands over travels with the letter: {said}");
            assert_eq!(sent(), 5);
            for (files, expected) in [
                (json!([{ "data": attached }]), crate::t!("core.collective.tools.contact_file_name")),
                (json!([{ "name": "bos.txt", "data": "" }]), crate::t!("core.collective.tools.contact_file_data", name = "bos.txt")),
                (json!([{ "name": "bozuk.txt", "data": "%%%" }]), crate::t!("core.collective.tools.contact_file_data", name = "bozuk.txt")),
                (json!([5]), crate::t!("core.collective.tools.contact_missing_files")),
                (json!(["0123456789abcdef0123456789abcdef"]), crate::t!("core.collective.tools.contact_missing_files")),
                (json!(vec!["x"; crate::collective::cards::MAX_FILES + 1]), crate::t!("core.clone.commands.chat.too_many_attachments")),
            ] {
                let (ok, said) = call(chat.clone(), "engram_contact", letter(json!({ "files": files }))).await;
                assert!(!ok && said == expected, "{files}: {said}");
            }
            assert_eq!(sent(), 5, "nothing leaves while the files are wrong");

            let approvals = hub.clone();
            app.listen_any(crate::tools::approval::EVENT, move |event| {
                let asked: Value = serde_json::from_str(event.payload()).unwrap_or_default();
                if let Some(id) = asked["id"].as_str() {
                    approvals.approvals().decide(id, crate::tools::approval::Choice::Deny);
                }
            });
            let (ok, said) = call(chat.clone(), "engram_contact", letter(json!({ "price": 1.5 }))).await;
            assert!(!ok && said == crate::t!("core.collective.tools.contact_denied"), "a paid letter waits for the person, who said no: {said}");
            crate::collective::offers::set_pay_limit(&p.data, 1_500_000).unwrap();
            let (ok, said) = call(chat.clone(), "engram_contact", letter(json!({ "price": 1.5 }))).await;
            assert!(ok, "with paying allowed the letter goes at once: {said}");
            assert_eq!(fake.seen("POST", collective_protocol::conversations::paths::MESSAGES).last().unwrap().json()["price_micro"], 1_500_000);

            let api = Caller::Api(std::sync::Arc::new(crate::agent::SpeakerCell::default()));
            let sessions = || crate::chat::store::list_sessions(&p.data.conn().unwrap()).unwrap().len();
            let before = sessions();
            let (ok, said) = call(api.clone(), "engram_contact", letter(json!({}))).await;
            assert!(ok, "{said}");
            assert!(json_in(&said)["note"].as_str().is_some_and(|n| !n.contains("Don't wait")), "an API caller is told where the reply arrives: {said}");
            assert_eq!(sessions(), before + 1, "a contact from outside gets its own chat");
            let remote = crate::chat::store::list_sessions(&p.data.conn().unwrap()).unwrap().into_iter().find(|s| s.title.contains("Ayşe Kaya") && s.title.contains("API")).expect("the chat is named after the person and the way in");
            let recorded = crate::chat::store::messages(&p.data.conn().unwrap(), &remote.id).unwrap();
            assert_eq!((recorded.len(), recorded[0].content["origin"]["kind"].as_str()), (1, Some("remote_contact")));
            call(api.clone(), "engram_contact", letter(json!({ "message": "Ek not" }))).await;
            assert_eq!(sessions(), before + 1, "the next contact from outside continues that chat");
            fake.fail("POST", collective_protocol::conversations::paths::MESSAGES, 409, collective_protocol::ErrorCode::InsufficientBalance);
            let (ok, _) = call(api.clone(), "engram_contact", letter(json!({ "new": true }))).await;
            assert!(!ok);
            assert_eq!(sessions(), before + 1, "a contact the server refused leaves no empty chat behind");
            let orphans: i64 = p.data.conn().unwrap().query_row("SELECT (SELECT COUNT(*) FROM collective_threads t WHERE NOT EXISTS (SELECT 1 FROM chat_sessions s WHERE s.id = t.session_id)) + (SELECT COUNT(*) FROM collective_messages m WHERE NOT EXISTS (SELECT 1 FROM chat_sessions s WHERE s.id = m.session_id))", [], |r| r.get(0)).unwrap();
            assert_eq!(orphans, 0, "nothing of the removed chat is left pointing at it");

            let (ok, said) = call(chat.clone(), "engram_card", json!({ "id": peer, "specter": "bond" })).await;
            assert!(ok && said.contains("Kimlik") && said.contains("Değerler"), "{said}");
            let (ok, said) = call(chat.clone(), "engram_card", json!({ "id": peer, "specter": "bond", "section": "Sağlık" })).await;
            assert!(!ok && said.contains("Kimlik"), "{said}");
            let (ok, said) = call(chat.clone(), "engram_save", json!({ "id": peer })).await;
            assert!(ok && said.contains("Ayşe Kaya"), "{said}");
            let (ok, said) = call(chat.clone(), "engram_list", json!({ "page": 1 })).await;
            assert!(ok, "{said}");
            let listed = json_in(&said[said.find("{\"page").unwrap()..]);
            let person = listed["people"].as_array().unwrap().iter().find(|x| x["id"] == peer.as_str()).cloned().expect("the saved person is listed");
            assert_eq!((person["saved"].as_bool(), person["reachable"].as_bool(), person["online"].as_bool(), person["specters"][0]["price_per_reply_credits"].as_f64()), (Some(true), Some(true), Some(true), Some(1.5)));
            assert!(call(chat.clone(), "engram_delete", json!({ "id": peer })).await.0);
            assert!(!crate::collective::threads::person(&p.data.conn().unwrap(), &peer).unwrap().unwrap().saved);
            call(chat.clone(), "engram_block", json!({ "id": peer, "blocked": true })).await;
            assert!(crate::collective::threads::person(&p.data.conn().unwrap(), &peer).unwrap().unwrap().blocked);
            let forwarded: Vec<String> = fake.all().into_iter().map(|s| s.path).filter(|p| p.contains(":7900")).collect();
            assert!(forwarded.is_empty(), "nothing is forwarded to the development server: {forwarded:?}");
        }
    }
}

#[cfg(unix)]
mod media_integration {
    mod integration {
        use super::super::*;
        use crate::commands::generation;
        use crate::media_harness::{engine_files, place_assets, ready_runtime, seams_for};
        use crate::testing::caller;

        const DRAWER: &str = r#"import json, struct, sys, zlib
def png(w, h):
    raw = b''.join(b'\x00' + b'\x80\x40\x20' * w for _ in range(h))
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')
print(json.dumps({'event': 'ready'}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    if r.get('op') == 'shutdown':
        break
    rid = r['id']
    if 'huge' in r['prompt']:
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'memory'}), flush=True)
        continue
    if 'torn' in r['prompt']:
        open(r['output'], 'wb').write(b'half')
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'runtime', 'message': 'decoder failed'}), flush=True)
        continue
    print(json.dumps({'event': 'progress', 'id': rid, 'stage': 'denoise', 'progress': 0.5}), flush=True)
    open(r['output'], 'wb').write(png(r['width'] // 40, r['height'] // 40))
    print(json.dumps({'event': 'done', 'id': rid, 'width': r['width'], 'height': r['height'], 'steps': 8}), flush=True)
"#;

        const COMPOSER: &str = r#"import json, sys
print(json.dumps({'event': 'ready'}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    if r.get('op') == 'shutdown':
        break
    rid = r['id']
    if r['caption'] == 'bad':
        open(r['output'], 'wb').write(b'half')
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'bad_request', 'message': 'no style'}), flush=True)
        continue
    open(r['output'], 'wb').write(b'ID3' + b'0' * 40)
    lines = [] if r['instrumental'] else [{'start_ms': 3000, 'end_ms': 9000, 'text': 'Deniz kenarı'}]
    print(json.dumps({'event': 'done', 'id': rid, 'seconds': r['duration'] or 42.4, 'bpm': r['bpm'] or 96, 'keyscale': ' A minor ', 'timesignature': r['timesignature'] or '4', 'lines': lines}), flush=True)
"#;

        fn names(d: &Desk) -> Vec<String> {
            d.hub.catalog_for(&d.data, &d.caller).into_iter().map(|e| e.tool.name.to_string()).collect()
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_drawing_is_made_through_the_tool_kept_listed_and_gone_with_the_engine() {
            let d = desk("app-draw");
            let resources = crate::testing::TempDir::new("app-draw-res");
            let _seams = seams_for(resources.path(), None, None);
            let models = d.t.state().models_dir.clone();
            let app = d.t.handle().clone();
            assert!(generation::generation_image_install(caller(), app.clone(), d.t.state()).await.is_err(), "without the engine files nothing is installed");
            assert!(!generation::image_switch(&d.data));
            assert!(generation::generation_image_set(caller(), app.clone(), d.t.state(), true).await.is_err(), "drawing can't be switched on before it is installed");
            let engine = engine_files(resources.path(), "image-engine", DRAWER, &[]);
            place_assets(&crate::imagegen::test_assets(&models));
            ready_runtime(&crate::imagegen::layout(&models), ".runtime.done", &engine.join("requirements.txt"));
            assert!(!names(&d).contains(&"draw".to_string()), "the draw tool is offered only once drawing is on");
            let on = generation::generation_image_set(caller(), app.clone(), d.t.state(), true).await.unwrap();
            assert!(on.image_enabled && on.image.ready);
            assert!(names(&d).contains(&"draw".to_string()));
            assert!(d.call("draw", json!({ "title": "Fener" })).await.1.contains("prompt is required"));
            assert!(d.call("draw", json!({ "prompt": "a lighthouse" })).await.1.contains("title is required"));
            assert!(d.call("draw", json!({ "prompt": "a lighthouse", "title": "Fener", "orientation": "round" })).await.1.contains("orientation"));
            let result = d.hub.call(&d.data, &d.caller, "draw", json!({ "prompt": "charcoal lighthouse at dusk", "title": "Fener", "orientation": "portrait", "depicts": "Bozcaada" })).await;
            assert_ne!(result.is_error, Some(true), "{result:?}");
            let made = json_in(result.content[0].as_text().map(|t| t.text.as_str()).unwrap_or_default());
            assert_eq!((made["width"].as_i64(), made["height"].as_i64(), made["title"].as_str()), (Some(720), Some(1280), Some("Fener")));
            assert!(result.content.iter().any(|c| c.as_image().is_some_and(|i| i.mime_type == "image/jpeg")), "the clone sees what it drew");
            let id = made["drawing_id"].as_str().unwrap().to_string();
            let drawing = crate::agent::drawings::get(&d.data.conn().unwrap(), &crate::agent::Viewer::default(), &id).unwrap().unwrap();
            assert_eq!((drawing.depicts.as_deref(), drawing.reason.as_str(), drawing.session_id.as_deref(), drawing.steps), (Some("Bozcaada"), "request", Some(d.session.as_str()), 8));
            assert!(crate::agent::drawings::file_path(&d.data, &drawing).is_file());
            let (failed, said) = d.call("draw", json!({ "prompt": "a huge mural", "title": "Duvar" })).await;
            assert!(!failed && said == crate::t!("core.clone.image.memory"), "{said}");
            assert_eq!(crate::agent::drawings::count(&d.data.conn().unwrap()).unwrap(), 1, "a failed drawing leaves no record");
            let files = || std::fs::read_dir(crate::agent::drawings::dir(&d.data)).unwrap().count();
            let before = files();
            let (failed, said) = d.call("draw", json!({ "prompt": "a torn canvas", "title": "Yırtık" })).await;
            assert!(!failed && said.contains("decoder failed"), "{said}");
            assert_eq!(files(), before, "a half-written file of a failed drawing is removed");
            let (ok, listed) = d.call("drawing_list", json!({ "limit": 1 })).await;
            assert!(ok && listed.contains(&id), "{listed}");
            let off = generation::generation_image_set(caller(), app.clone(), d.t.state(), false).await.unwrap();
            assert!(!off.image_enabled && off.image.ready);
            assert!(!names(&d).contains(&"draw".to_string()));
            let gone = generation::generation_image_remove(caller(), app.clone(), d.t.state()).await.unwrap();
            assert!(!gone.image.models_ready && !generation::generation_status(caller(), app, d.t.state()).await.unwrap().image.ready);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_song_is_composed_through_the_tool_with_its_checks_and_a_failure_leaves_nothing_behind() {
            let d = desk("app-compose");
            let resources = crate::testing::TempDir::new("app-compose-res");
            let _seams = seams_for(resources.path(), None, None);
            let models = d.t.state().models_dir.clone();
            let app = d.t.handle().clone();
            assert!(generation::generation_music_install(caller(), app.clone(), d.t.state()).await.is_err());
            assert!(generation::generation_music_set(caller(), app.clone(), d.t.state(), true).await.is_err());
            let engine = engine_files(resources.path(), "music-engine", COMPOSER, &["ace-step/acestep/__init__.py"]);
            place_assets(&crate::musicgen::test_assets(&models));
            ready_runtime(&crate::musicgen::layout(&models), ".runtime.done", &engine.join("requirements.txt"));
            let (refused, said) = d.call("compose", json!({ "title": "Yaz", "style": "folk", "lyrics": "[Verse]\nDeniz" })).await;
            assert!(!refused, "{said}");
            assert!(generation::generation_music_set(caller(), app.clone(), d.t.state(), true).await.unwrap().music_enabled);
            assert!(names(&d).contains(&"compose".to_string()));
            for (args, needle) in [
                (json!({ "style": "folk", "lyrics": "x" }), "title is required"),
                (json!({ "title": "Yaz", "lyrics": "x" }), "style is required"),
                (json!({ "title": "Yaz", "style": "folk" }), "lyrics are required"),
                (json!({ "title": "Yaz", "style": "folk", "instrumental": true, "duration": 5 }), "duration"),
                (json!({ "title": "Yaz", "style": "folk", "instrumental": "true", "bpm": "500" }), "bpm"),
                (json!({ "title": "Yaz", "style": "folk", "instrumental": true, "time_signature": "5" }), "time_signature"),
            ] {
                let (ok, said) = d.call("compose", args.clone()).await;
                assert!(!ok && said.contains(needle), "{args}: {said}");
            }
            let (ok, made) = d.call("compose", json!({ "title": "Yaz şarkısı", "style": "turkish folk, saz", "lyrics": "[Verse]\nDeniz kenarı", "language": "TR", "own_voice": true, "bpm": 110.4, "key": "A minor", "about": "Bodrum yazı" })).await;
            assert!(ok, "{made}");
            let song = json_in(&made);
            assert_eq!((song["length"].as_str(), song["bpm"].as_i64(), song["key"].as_str(), song["time_signature"].as_str()), (Some("0:42"), Some(110), Some("A minor"), Some("4")));
            assert_eq!(song["sung_with"], "your voice as described in the style", "without a recorded voice the style carries it");
            let id = song["song_id"].as_str().unwrap().to_string();
            let kept = crate::agent::songs::get(&d.data.conn().unwrap(), &crate::agent::Viewer::default(), &id).unwrap().unwrap();
            assert_eq!((kept.language.as_deref(), kept.voice.as_str(), kept.about.as_deref(), kept.duration_ms), (Some("tr"), "own", Some("Bodrum yazı"), 42_400));
            assert_eq!(kept.recorded, Some(false), "sung in its own voice without a recording, and kept as such");
            assert_eq!(kept.lines, Some(vec![crate::agent::songs::LyricLine { start_ms: 3000, end_ms: 9000, text: "Deniz kenarı".into() }]));
            let shown = serde_json::to_value(&kept).unwrap();
            assert_eq!((shown["recorded"].as_bool(), shown["lines"][0]["startMs"].as_i64()), (Some(false), Some(3000)), "the state list carries both");
            assert!(crate::agent::songs::file_path(&d.data, &kept).is_file());
            let (ok, made) = d.call("compose", json!({ "title": "Ezgi", "style": "ambient", "instrumental": true, "duration": 30, "lyrics": "yok sayılır" })).await;
            assert!(ok, "{made}");
            assert_eq!((json_in(&made)["sung_with"].as_str(), json_in(&made)["length"].as_str()), (Some("no singing"), Some("0:30")));
            let plain = crate::agent::songs::get(&d.data.conn().unwrap(), &crate::agent::Viewer::default(), json_in(&made)["song_id"].as_str().unwrap()).unwrap().unwrap();
            assert_eq!((plain.recorded, plain.lines), (None, None), "an instrumental has no voice and no lines");
            let before = std::fs::read_dir(crate::agent::songs::dir(&d.data)).unwrap().count();
            let (ok, said) = d.call("compose", json!({ "title": "Bozuk", "style": "bad", "instrumental": true })).await;
            assert!(!ok && said == crate::t!("core.music.bad_request", detail = "no style"), "{said}");
            assert_eq!(std::fs::read_dir(crate::agent::songs::dir(&d.data)).unwrap().count(), before, "a half-written file of a failed song is removed");
            let (ok, listed) = d.call("song_list", json!({})).await;
            assert!(ok && listed.contains(&id) && listed.contains("nobody: instrumental"), "{listed}");
            let (ok, opened) = d.call("song_open", json!({ "song_ids": [id] })).await;
            assert!(ok && opened.contains("Deniz kenarı"), "{opened}");
            assert!(!generation::generation_music_set(caller(), app.clone(), d.t.state(), false).await.unwrap().music_enabled);
            assert!(!generation::generation_music_remove(caller(), app, d.t.state()).await.unwrap().music.models_ready);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_drawing_made_during_a_check_in_is_attached_to_the_message_it_sends() {
            let d = desk("app-proactive-draw");
            let resources = crate::testing::TempDir::new("app-proactive-draw-res");
            let _seams = seams_for(resources.path(), None, None);
            let models = d.t.state().models_dir.clone();
            let engine = engine_files(resources.path(), "image-engine", DRAWER, &[]);
            place_assets(&crate::imagegen::test_assets(&models));
            ready_runtime(&crate::imagegen::layout(&models), ".runtime.done", &engine.join("requirements.txt"));
            generation::generation_image_set(caller(), d.t.handle().clone(), d.t.state(), true).await.unwrap();
            let streams = vec![MockModel::tool("d1", "draw", json!({ "prompt": "watercolor tea glasses", "title": "Çay", "orientation": "square" })), MockModel::tool("r1", crate::agent::conversation::REACH, json!({ "message": "Sana bir çay çizdim." })), MockModel::text(&[])];
            let _model = MockModel::start(&d.t.profile, streams, "Başlık").await;
            crate::agent::proactive::test_memory::ready_after(&d.t.profile, 0);
            crate::agent::proactive::run(d.t.handle(), &d.data).await;
            let stored = crate::agent::proactive::load(&d.data).unwrap();
            assert_eq!(stored.last_outcome.as_deref(), Some("spoke"), "{:?}", stored.last_error);
            let messages = crate::chat::store::messages(&d.data.conn().unwrap(), stored.session_id.as_deref().unwrap()).unwrap();
            let blocks = messages[0].content["blocks"].as_array().unwrap().clone();
            assert_eq!(blocks[0]["text"], "Sana bir çay çizdim.");
            assert_eq!((blocks[1]["name"].as_str(), blocks[1]["input"]["orientation"].as_str()), (Some("draw"), Some("square")));
            let drawing_id = json_in(blocks[1]["result"].as_str().unwrap())["drawing_id"].as_str().unwrap().to_string();
            let drawing = crate::agent::drawings::get(&d.data.conn().unwrap(), &crate::agent::Viewer::default(), &drawing_id).unwrap().unwrap();
            assert_eq!((drawing.reason.as_str(), drawing.message_id.as_deref()), ("proactive", Some(messages[0].id.as_str())), "the drawing belongs to the check-in message");
            generation::generation_image_set(caller(), d.t.handle().clone(), d.t.state(), false).await.unwrap();
        }
    }
}
