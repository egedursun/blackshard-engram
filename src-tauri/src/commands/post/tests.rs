mod integration {
    use crate::testdir::{Ipc, Signed};
    use serde_json::json;

    #[test]
    fn the_owner_sees_adds_edits_and_deletes_every_record_after_the_snapshot() {
        let signed = Signed::new("post-commands");
        let data = signed.data();
        let session = {
            let conn = data.conn().unwrap();
            let session = crate::chat::store::create_session(&conn, "Ayşe", 1).unwrap().id;
            crate::testing::chat_turn(&conn, &session, "Merhaba", "Selam", 2);
            crate::agent::set_session_speaker(&conn, &session, Some("Ayşe"), true, 3).unwrap();
            crate::post::capture::capture(&conn, &session, 4).unwrap();
            let origin = crate::post::Origin { session: Some(session.clone()), message_seq: Some(1), speaker: Some("Ayşe".into()), source: "chat", actor: "clone".into() };
            crate::post::save_memory(&conn, &origin, "Ayşe Bodrum'a taşındı.", &crate::post::when(Some("2026-10"), None, "2026-12-20").unwrap(), 5).unwrap();
            session
        };
        let ipc = Ipc::new(
            &signed.state,
            tauri::generate_handler![super::super::post_page, super::super::post_get, super::super::post_counts, super::super::post_speakers, super::super::post_add, super::super::post_update, super::super::post_remove, super::super::post_forgotten],
        );
        let page = ipc.call("post_page", json!({})).unwrap();
        assert_eq!(page["total"], 2, "the owner sees what the clone lived with everyone: {page}");
        let memory = page["items"].as_array().unwrap().iter().find(|i| i["kind"] == "memory").unwrap().clone();
        assert_eq!((&memory["speaker"], &memory["sessionId"], &memory["sessionGone"], &memory["source"]), (&json!("Ayşe"), &json!(session), &json!(false), &json!("chat")));
        let lived = ipc.call("post_page", json!({ "kind": "experience" })).unwrap();
        let key = lived["items"][0]["key"].as_str().unwrap().to_string();
        let full = ipc.call("post_get", json!({ "key": key })).unwrap();
        assert!(full["transcript"].as_str().unwrap().contains("Ayşe: Merhaba"), "{full}");
        assert_eq!((&full["segments"][0]["label"], &full["segments"][0]["isSelf"], &full["segments"][0]["text"], &full["segments"][1]["isSelf"]), (&json!("Ayşe"), &json!(false), &json!("Merhaba"), &json!(true)), "an experience comes with its lines, the clone's own marked: {full}");
        assert!(full["segments"][0]["atMs"].is_number() && full["segments"][0]["seq"].is_number());
        assert!(page["items"][0]["segments"].is_null(), "list items carry no lines");
        assert!(ipc.call("post_page", json!({ "kind": "summary" })).is_err());
        assert!(ipc.call("post_get", json!({ "key": "memory:yok" })).is_err());
        let added = ipc.call("post_add", json!({ "input": { "kind": "memory", "body": "Torunum doğdu.", "when": "2026-12-01" } })).unwrap();
        assert_eq!((&added["source"], &added["actor"], &added["speaker"], &added["dateFrom"]), (&json!("owner"), &json!("owner"), &serde_json::Value::Null, &json!("2026-12-01")));
        assert!(ipc.call("post_add", json!({ "input": { "kind": "memory", "body": "x", "when": "dün" } })).is_err());
        let edited = ipc.call("post_update", json!({ "key": memory["key"], "input": { "kind": "memory", "body": "Ayşe İzmir'e taşındı.", "when": "2026-11" } })).unwrap();
        assert_eq!((&edited["body"], &edited["dateSpec"]), (&json!("Ayşe İzmir'e taşındı."), &json!("2026-11")));
        assert!(edited["ownerEditedAt"].is_number());
        let newest = ipc.call("post_page", json!({ "kind": "memory" })).unwrap();
        assert_eq!(newest["items"][0]["body"], "Torunum doğdu.", "newest by the record's own day: {newest}");
        let oldest = ipc.call("post_page", json!({ "kind": "memory", "sort": "oldest" })).unwrap();
        assert_eq!(oldest["items"][0]["body"], "Ayşe İzmir'e taşındı.");
        let recent = ipc.call("post_page", json!({ "kind": "memory", "sort": "recent" })).unwrap();
        let changed: Vec<i64> = recent["items"].as_array().unwrap().iter().map(|i| i["updatedAt"].as_i64().unwrap()).collect();
        assert!(changed.len() == 2 && changed[0] >= changed[1], "recent puts the last changed first: {recent}");
        assert!(ipc.call("post_page", json!({ "sort": "random" })).is_err());
        assert!(ipc.call("post_page", json!({ "source": "phone" })).is_err());
        assert_eq!(ipc.call("post_page", json!({ "speaker": "Ayşe" })).unwrap()["total"], 2);
        assert_eq!(ipc.call("post_page", json!({ "source": "owner" })).unwrap()["total"], 1);
        assert_eq!(ipc.call("post_page", json!({ "source": "chat" })).unwrap()["total"], 2);
        assert_eq!(ipc.call("post_page", json!({ "source": "gone" })).unwrap()["total"], 0);
        assert_eq!(ipc.call("post_speakers", json!({})).unwrap(), json!(["Ayşe"]));
        assert_eq!(ipc.call("post_speakers", json!({ "kind": "writing" })).unwrap(), json!([]));
        let piece = {
            let conn = data.conn().unwrap();
            let author = crate::agent::Author { source: crate::agent::Source::Chat, session: Some(session.clone()), speaker: Some("Ayşe".into()) };
            crate::agent::artifacts::create(&conn, &author, &crate::agent::artifacts::NewArtifact { kind: "document", language: None, title: "Ayşe'ye", content: "Sevgili Ayşe, tebrikler." }, None, 7).unwrap()
        };
        let from_archive = ipc.call("post_get", json!({ "key": format!("artifact:{}", piece.id) })).unwrap();
        assert_eq!((&from_archive["kind"], &from_archive["artifactId"], &from_archive["body"]), (&json!("writing"), &json!(piece.id), &json!("Sevgili Ayşe, tebrikler.")), "the Archive opens a piece's writing by the artifact: {from_archive}");
        assert!(ipc.call("post_get", json!({ "key": "artifact:yok" })).is_err());
        let counted = ipc.call("post_counts", json!({})).unwrap();
        assert_eq!((&counted["memories"], &counted["experiences"]), (&json!(2), &json!(1)));
        ipc.call("post_remove", json!({ "key": memory["key"] })).unwrap();
        assert!(ipc.call("post_remove", json!({ "key": memory["key"] })).is_err());
        let forgot = ipc.call("post_forgotten", json!({})).unwrap();
        assert_eq!((&forgot["total"], &forgot["items"][0]["actor"]), (&json!(1), &json!("owner")));
        let kept = {
            let conn = data.conn().unwrap();
            let kept = crate::post::save_memory(&conn, &crate::post::Origin { session: Some(session.clone()), message_seq: None, speaker: Some("Ayşe".into()), source: "chat", actor: "clone".into() }, "Kahveyi sade içer.", &crate::post::when(None, None, "2026-12-20").unwrap(), 6).unwrap();
            crate::agent::delete_for_session(&conn, &session).unwrap();
            crate::chat::store::delete_session(&conn, &session).unwrap();
            kept
        };
        let shown = ipc.call("post_get", json!({ "key": kept.key })).unwrap();
        assert_eq!(shown["sessionGone"], true, "a record whose chat was deleted says so");
        assert_eq!(ipc.call("post_page", json!({ "source": "gone" })).unwrap()["items"][0]["key"], json!(kept.key), "a deleted chat's records are found by their source");
        assert_eq!(ipc.call("post_page", json!({ "kind": "experience" })).unwrap()["total"], 0, "the deleted chat's experience is gone");
    }
}
