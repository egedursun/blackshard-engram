use super::*;

mod integration {
    use super::*;
    use crate::agent::Viewer;
    use crate::post::{self, Origin, PersonInput};

    fn origin(speaker: Option<&str>) -> Origin {
        Origin { session: None, message_seq: None, speaker: speaker.map(str::to_string), speaker_key: speaker.map(crate::agent::speaker_key), source: "chat", actor: "clone".into() }
    }

    fn keys(found: &Value) -> Vec<String> {
        let mut out: Vec<String> = found.pointer("/hits/hits").and_then(Value::as_array).into_iter().flatten().filter_map(|h| h.pointer("/_source/record_key").and_then(Value::as_str).map(str::to_string)).collect();
        out.sort();
        out.dedup();
        out
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_life_after_the_snapshot_joins_the_same_indices_and_each_viewer_finds_only_their_part() {
        let data = crate::testing::TempData::unique("post-index");
        let _indices = crate::testing::Indices::of_profile(&data.profile_id);
        let Some(client) = crate::testing::search_client() else { return };
        let mert = {
            let conn = data.conn().unwrap();
            conn.execute(
                "INSERT INTO memories (id, date_spec, date_from, date_to, raw_text, word_count, created_at, updated_at) VALUES (?1, '1990', '1990-01-01', '1990-12-31', 'Denizde ilk kez yüzdüm.', 4, 1, 1)",
                rusqlite::params!["e".repeat(32)],
            )
            .unwrap();
            crate::people::create(&conn, &crate::people::PersonInput { name: "Mert".into(), relation: Some("yeğenim".into()), rol: Some("alt".into()), ..Default::default() }, "manual", 1).unwrap()
        };
        crate::search::indexer::sync(&client, &data, None, &|_, _| {}).await.unwrap();
        crate::search::people_index::sync(&client, &data, None).await.unwrap();
        let text = schema::text_alias(&data.profile_id);
        let folk = crate::search::people_index::alias(&data.profile_id);
        let engram = client.search(&text, json!({ "query": { "term": { "kesit": "önce" } } })).await.unwrap();
        assert_eq!(keys(&engram), vec![format!("memory:{}", "e".repeat(32))], "the engram is marked as before the snapshot");
        let person = client.search(&folk, json!({ "query": { "bool": { "filter": [{ "term": { "kesit": "önce" } }, { "term": { "rol": "alt" } }] } } })).await.unwrap();
        assert_eq!(keys(&person), vec![format!("person:{mert}")], "an engram person carries rol and yakinlik");

        let (mine, hers, note, changed, met, told) = {
            let conn = data.conn().unwrap();
            let at = post::when(Some("2026-11"), None, "2026-12-20").unwrap();
            (
                post::save_memory(&conn, &origin(None), "Denizde yüzmeye yeniden başladım.", &at, 2).unwrap(),
                post::save_memory(&conn, &origin(Some("Ayşe")), "Ayşe ile denize girdik.", &at, 3).unwrap(),
                post::save_note(&conn, &origin(Some("Ayşe")), Some("Deniz"), "Deniz suyu soğuksa girmem.", 4).unwrap(),
                post::save_person(&conn, &origin(Some("Ayşe")), &PersonInput { person_id: Some(mert.clone()), relation: Some("damadım".into()), yakinlik: Some("yakin".into()), ..PersonInput::default() }, 5).unwrap(),
                post::save_person(&conn, &origin(None), &PersonInput { name: Some("Deniz Hanım".into()), relation: Some("yeni komşum".into()), ..PersonInput::default() }, 6).unwrap(),
                post::save_anecdote(&conn, &origin(Some("Mert")), "Seni denizde yüzerken hatırlıyorum.", &at, 7).unwrap(),
            )
        };
        assert!(sync(&client, &data).await.unwrap() >= 6);
        assert_eq!(sync(&client, &data).await.unwrap(), 0, "unchanged records are not sent again");
        let after = client.search(&text, json!({ "size": 20, "query": { "term": { "kesit": "sonra" } } })).await.unwrap();
        assert_eq!(keys(&after), { let mut v = vec![mine.key.clone(), hers.key.clone(), note.key.clone()]; v.sort(); v });
        let hit = after.pointer("/hits/hits").and_then(Value::as_array).unwrap().iter().find(|h| h["_source"]["record_key"] == hers.key).unwrap();
        assert_eq!((&hit["_source"]["speaker"], &hit["_source"]["speaker_name"], &hit["_source"]["kind"], &hit["_source"]["event_date"]), (&json!("ayse"), &json!("Ayşe"), &json!("memory"), &json!("2026-11-01")));
        let people_after = client.search(&folk, json!({ "size": 20, "query": { "term": { "kesit": "sonra" } } })).await.unwrap();
        assert_eq!(keys(&people_after), { let mut v = vec![changed.key.clone(), met.key.clone(), told.key.clone()]; v.sort(); v });
        let over = people_after.pointer("/hits/hits").and_then(Value::as_array).unwrap().iter().find(|h| h["_source"]["record_key"] == changed.key).unwrap();
        assert_eq!((&over["_source"]["person_ref"], &over["_source"]["yakinlik"]), (&json!(mert), &json!("yakin")));

        let search_as = |viewer: Viewer| {
            let client = client.clone();
            let text = text.clone();
            async move { keys(&client.search(&text, json!({ "size": 20, "query": { "bool": { "must": [{ "match": { "content": "deniz" } }], "filter": [crate::search::sight::of(&viewer)] } } })).await.unwrap()) }
        };
        let engram_key = format!("memory:{}", "e".repeat(32));
        let owner = search_as(Viewer::default()).await;
        let everything = { let mut v = vec![engram_key.clone(), mine.key.clone(), hers.key.clone(), note.key.clone()]; v.sort(); v };
        assert_eq!(owner, everything, "outside the Collective the owner's chat sees the engram and the clone's whole life after it");
        let ayse = search_as(Viewer { speaker: Some("ayşe".into()), ..Viewer::default() }).await;
        assert_eq!(ayse, everything, "so does a chat with someone else in the app");
        let as_specter = search_as(Viewer { speaker: Some("Ayşe".into()), specters: Some(vec!["s".into()]), ..Viewer::default() }).await;
        assert_eq!(as_specter, { let mut v = vec![engram_key.clone(), hers.key.clone(), note.key.clone()]; v.sort(); v }, "a Specter caller never sees what the owner told");
        let only = keys(&client.search(&text, json!({ "size": 20, "query": { "bool": { "must": [{ "match": { "content": "deniz" } }], "filter": [crate::search::sight::engram()] } } })).await.unwrap());
        assert_eq!(only, vec![engram_key.clone()], "Engrave and Discovery read only the engram");

        {
            let conn = data.conn().unwrap();
            post::owner_update(&conn, &hers.key, &post::Change { body: Some("Ayşe ile Bodrum'da denize girdik.".into()), ..post::Change::default() }, 8).unwrap();
            post::owner_delete(&conn, &mine.key, 9).unwrap();
        }
        sync(&client, &data).await.unwrap();
        let bodrum = client.search(&text, json!({ "query": { "match": { "content": "bodrum" } } })).await.unwrap();
        assert_eq!(keys(&bodrum), vec![hers.key.clone()], "an edit replaces the old text");
        assert!(keys(&client.search(&text, json!({ "size": 20, "query": { "term": { "kesit": "sonra" } } })).await.unwrap()).iter().all(|k| k != &mine.key), "a deleted record leaves the index");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn documents_indexed_before_the_field_existed_are_marked_as_the_engram_without_losing_their_tag_vectors() {
        let data = crate::testing::TempData::unique("post-backfill");
        let _indices = crate::testing::Indices::of_profile(&data.profile_id);
        let Some(client) = crate::testing::search_client() else { return };
        let index = format!("bs-text-{}-v4-tr", data.profile_id);
        client.create_raw(&index, schema::text_index_body(crate::i18n::Lang::Tr)).await.unwrap();
        let mut doc = serde_json::Map::new();
        doc.insert("kind".into(), json!("memory"));
        doc.insert("record_key".into(), json!("memory:x"));
        doc.insert("chunk_index".into(), json!(0));
        doc.insert("content".into(), json!("eski kayıt"));
        tags::put(&mut doc, &[3], Some(&vec![0.25; crate::tagging::DIM]));
        client.bulk_checked(&format!("{}\n{}\n", json!({ "index": { "_index": index, "_id": "memory:x#0" } }), Value::Object(doc))).await.unwrap();
        client.refresh(&index).await.unwrap();
        assert_eq!(backfill(&client, &data, &index).await.unwrap(), 1);
        assert_eq!(backfill(&client, &data, &index).await.unwrap(), 0, "it runs once per index");
        let found = client.search(&index, json!({ "query": { "term": { "kesit": "önce" } }, "stored_fields": [tags::VECTOR], "_source": true })).await.unwrap();
        let hit = &found["hits"]["hits"][0];
        assert_eq!((&hit["_source"]["tags"], &hit["_source"]["content"]), (&json!([3]), &json!("eski kayıt")));
        assert!(hit.pointer(&format!("/fields/{}/0", tags::VECTOR)).is_some(), "the stored tag vector survives: {hit}");
    }
}
