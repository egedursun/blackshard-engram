use super::*;

#[test]
fn a_given_name_matches_a_full_name_its_beginning_or_a_nickname_ignoring_case_and_turkish_letters() {
    assert!(named("Ayşe", "Ayşe Kaya", None));
    assert!(named("AYSE", "ayşe kaya", None));
    assert!(named("  ayse   KAYA ", "Ayşe Kaya", None));
    assert!(named("İsmail", "ismail Er", None));
    assert!(named("Ayşe Nur", "Ayşe Nur Kaya", None));
    assert!(!named("Ayşe Kaya", "Ayşe", None), "a longer name is someone else until they say so");
    assert!(!named("Ayşe Demir", "Ayşe Kaya", None));
    assert!(!named("Ali", "Alican Er", None), "whole words only");
    assert!(named("annem", "Fatma Kaya", Some("Ayşo, Annem")));
    assert!(named("AYSO", "Fatma Kaya", Some("Ayşo,Annem")));
    assert!(!named("Ayş", "Fatma Kaya", Some("Ayşo")));
    assert!(!named("  ", "Ayşe Kaya", None));
}

#[test]
fn person_references_are_engram_ids_or_post_records() {
    let id = "a".repeat(32);
    assert_eq!(normalize(&id.to_uppercase()), Some(id.clone()));
    assert_eq!(normalize(&format!(" person:{} ", id.to_uppercase())), Some(format!("person:{id}")));
    assert_eq!(normalize("person:kisa"), None);
    assert_eq!(normalize("memory:aaaa"), None);
    assert_eq!(normalize(""), None);
}

mod integration {
    use std::sync::Arc;

    use serde_json::json;

    use super::*;
    use crate::agent::{set_session_speaker, Caller, SpeakerCell};
    use crate::chat::store;
    use crate::people::PersonInput;

    fn person(conn: &Connection, name: &str, nickname: Option<&str>, rol: Option<&str>, yakinlik: Option<&str>) -> String {
        let input = PersonInput { name: name.into(), nickname: nickname.map(str::to_string), rol: rol.map(str::to_string), yakinlik: yakinlik.map(str::to_string), ..PersonInput::default() };
        crate::people::create(conn, &input, "manual", 1).unwrap()
    }

    fn origin(speaker: Option<&str>) -> crate::post::Origin {
        crate::post::Origin { session: None, message_seq: None, speaker: speaker.map(str::to_string), speaker_key: speaker.map(speaker_key), source: "chat", actor: "clone".into() }
    }

    fn after(conn: &Connection, speaker: Option<&str>, input: crate::post::PersonInput) -> String {
        crate::post::save_person(conn, &origin(speaker), &input, 2).unwrap().id
    }

    fn talk(conn: &Connection, name: &str) -> String {
        let session = store::create_session(conn, "Sohbet", 1).unwrap().id;
        set_session_speaker(conn, &session, Some(name), false, 2).unwrap();
        session
    }

    fn viewer(speaker: Option<&str>) -> Viewer {
        Viewer { speaker: speaker.map(str::to_string), ..Viewer::default() }
    }

    #[test]
    fn a_speaker_is_bound_only_when_exactly_one_person_has_that_name() {
        let data = crate::testing::temp_data("person-match");
        let conn = data.conn().unwrap();
        let ayse = person(&conn, "Ayşe Kaya", Some("Ayşo"), None, None);
        let demir = person(&conn, "Mehmet Demir", None, None, None);
        let yilmaz = person(&conn, "Mehmet Yılmaz", None, None, None);
        let cem = person(&conn, "Cem Uçar", None, None, None);

        let session = talk(&conn, "ayse");
        assert_eq!(of_session(&conn, &session).unwrap(), Some(ayse.clone()), "one match binds, whatever the case or letters");
        set_session_speaker(&conn, &session, Some("AYŞE"), false, 3).unwrap();
        assert_eq!(of_session(&conn, &session).unwrap(), Some(ayse.clone()), "the same name keeps its person");
        set_session_speaker(&conn, &session, Some("Mehmet"), false, 4).unwrap();
        assert_eq!(of_session(&conn, &session).unwrap(), None, "two Mehmets leave the speaker unbound");
        assert_eq!(candidates(&conn, "Mehmet", Some("mehmet")).unwrap().iter().map(|c| c.person_id.clone()).collect::<Vec<_>>().len(), 2);
        assert!(candidates(&conn, "Mehmet", None).unwrap().iter().all(|c| c.person_id == demir || c.person_id == yilmaz));
        set_session_speaker(&conn, &session, Some("Mehmet Yılmaz"), false, 5).unwrap();
        assert_eq!(of_session(&conn, &session).unwrap(), Some(yilmaz));
        set_session_speaker(&conn, &session, Some("Zeynep"), false, 6).unwrap();
        assert_eq!(of_session(&conn, &session).unwrap(), None, "no match leaves it unbound");
        set_session_speaker(&conn, &session, Some("ayso"), false, 7).unwrap();
        assert_eq!(of_session(&conn, &session).unwrap(), Some(ayse), "a nickname counts as a name");
        set_session_speaker(&conn, &session, None, true, 8).unwrap();
        assert_eq!(of_session(&conn, &session).unwrap(), None, "an anonymous conversation has no person");

        assert_eq!(of_session(&conn, &talk(&conn, "cem ucar")).unwrap(), Some(cem));
        person(&conn, "Cem Uçar", None, None, None);
        assert_eq!(of_session(&conn, &talk(&conn, "Cem Uçar")).unwrap(), None, "even identical full names are two people");
        assert_eq!(of_session(&conn, &talk(&conn, &"b".repeat(32))).unwrap(), None, "a Collective caller's engram ID is never a name");
    }

    #[test]
    fn people_met_after_the_clone_match_only_where_the_speaker_may_see_them() {
        let data = crate::testing::temp_data("person-after");
        let conn = data.conn().unwrap();
        let named = |name: &str| crate::post::PersonInput { name: Some(name.into()), ..crate::post::PersonInput::default() };
        let told_by_ali = after(&conn, Some("Ali"), named("Deniz Er"));
        assert_eq!(of_session(&conn, &talk(&conn, "Deniz")).unwrap(), None, "what Ali told stays Ali's");
        let found = candidates(&conn, "Deniz", Some("ali")).unwrap();
        assert_eq!(found.iter().map(|c| c.person_id.as_str()).collect::<Vec<_>>(), vec![format!("person:{told_by_ali}").as_str()]);
        let owners = after(&conn, None, named("Deniz Er"));
        assert_eq!(of_session(&conn, &talk(&conn, "Deniz")).unwrap(), Some(format!("person:{owners}")));
        let engram = person(&conn, "Selin Ak", None, None, None);
        let changed = after(&conn, None, crate::post::PersonInput { person_id: Some(engram.clone()), relation: Some("komşum".into()), ..crate::post::PersonInput::default() });
        assert!(!changed.is_empty());
        assert_eq!(of_session(&conn, &talk(&conn, "Selin")).unwrap(), Some(engram), "a change kept about someone from before is still that one person");
    }

    #[test]
    fn rol_and_yakinlik_come_from_the_speakers_own_record_then_the_owners_then_the_engram() {
        let data = crate::testing::temp_data("person-precedence");
        let conn = data.conn().unwrap();
        let ayse = person(&conn, "Ayşe Kaya", None, Some("esit"), Some("uzak"));
        let change = |rol: Option<&str>, yakinlik: Option<&str>| crate::post::PersonInput { person_id: Some(ayse.clone()), rol: rol.map(str::to_string), yakinlik: yakinlik.map(str::to_string), ..crate::post::PersonInput::default() };
        assert_eq!(effective_for(&conn, &viewer(Some("Ayşe")), Some(&ayse)).unwrap(), Some(Effective { person_id: ayse.clone(), rol: Some("esit".into()), yakinlik: Some("uzak".into()) }), "the engram alone");
        after(&conn, None, change(Some("ust"), None));
        after(&conn, Some("Ayşe"), change(None, Some("yakin")));
        let theirs = effective_for(&conn, &viewer(Some("ayse")), Some(&ayse)).unwrap().unwrap();
        assert_eq!((theirs.rol.as_deref(), theirs.yakinlik.as_deref()), (Some("ust"), Some("yakin")), "each field falls back on its own");
        after(&conn, Some("Ayşe"), change(Some("partner"), None));
        assert_eq!(effective_for(&conn, &viewer(Some("Ayşe")), Some(&ayse)).unwrap().unwrap().rol.as_deref(), Some("partner"), "the speaker's own record wins over the owner's");
        let other = effective_for(&conn, &viewer(Some("Cem")), Some(&ayse)).unwrap().unwrap();
        assert_eq!((other.rol.as_deref(), other.yakinlik.as_deref()), (Some("ust"), Some("uzak")), "what Ayşe told never reaches Cem");
        let specter = Viewer { specters: Some(vec!["legacy".into()]), ..viewer(Some("Ayşe")) };
        let through = effective_for(&conn, &specter, Some(&ayse)).unwrap().unwrap();
        assert_eq!((through.rol.as_deref(), through.yakinlik.as_deref()), (Some("partner"), Some("yakin")), "a Specter skips what it may not see");
        assert_eq!(effective_for(&conn, &viewer(Some("Ayşe")), None).unwrap(), None, "unbound is no person");
        assert_eq!(effective_for(&conn, &viewer(Some("Ayşe")), Some(&"c".repeat(32))).unwrap(), None, "a deleted person is no person");

        let met = after(&conn, Some("Ayşe"), crate::post::PersonInput { name: Some("Bora".into()), rol: Some("alt".into()), yakinlik: Some("yakin".into()), ..crate::post::PersonInput::default() });
        let key = format!("person:{met}");
        assert_eq!(effective_for(&conn, &viewer(Some("Ayşe")), Some(&key)).unwrap(), Some(Effective { person_id: key.clone(), rol: Some("alt".into()), yakinlik: Some("yakin".into()) }));
        assert_eq!(effective_for(&conn, &viewer(Some("Cem")), Some(&key)).unwrap().map(|e| e.person_id), Some(key.clone()), "someone Ayşe introduced is known in Cem's chat too");

        let session = talk(&conn, "Ayşe");
        let found = effective(&conn, &Caller::Chat(session.clone())).unwrap().unwrap();
        assert_eq!((found.person_id.as_str(), found.rol.as_deref()), (ayse.as_str(), Some("partner")));
        assert_eq!(effective(&conn, &Caller::Agent(session, "lane".into())).unwrap().unwrap().person_id, ayse);
        assert_eq!(effective(&conn, &Caller::Api(SpeakerCell::new(Some("Ayşe".into()), true))).unwrap(), None, "a client without a key has no person");
    }

    #[test]
    fn an_api_or_mcp_key_belongs_to_the_person_the_owner_picks() {
        let data = crate::testing::temp_data("person-key");
        let conn = data.conn().unwrap();
        let ayse = person(&conn, "Ayşe Kaya", None, Some("alt"), Some("yakin"));
        person(&conn, "Mehmet Demir", None, None, None);
        let key = crate::serve::store::create_key(&conn, "Laptop", Default::default(), 1).unwrap().key;
        assert_eq!(key.person_id, None, "nobody until the owner picks");
        assert!(crate::serve::store::set_key_person(&conn, &key.id, Some(&"d".repeat(32))).is_err());
        assert!(crate::serve::store::set_key_person(&conn, &key.id, Some("bozuk")).is_err());
        assert!(crate::serve::store::set_key_person(&conn, &"e".repeat(32), Some(&ayse)).is_err());

        let scope = crate::serve::store::key_scope(&conn, &key.id).unwrap();
        let work = crate::serve::store::work_session(&conn, &key.id, Some(&format!("Mehmet{scope}")), 2).unwrap();
        assert_eq!(of_session(&conn, &work).unwrap(), None, "a key's speaker is never matched by name");
        let viewed = crate::serve::store::set_key_person(&conn, &key.id, Some(&ayse.to_uppercase())).unwrap();
        assert_eq!(viewed.person_id.as_deref(), Some(ayse.as_str()));
        assert_eq!(of_session(&conn, &work).unwrap(), Some(ayse.clone()), "the key's own conversation follows the owner's choice");
        assert_eq!(resolve(&conn, &format!("Mehmet{scope}")).unwrap(), Some(ayse.clone()));
        assert_eq!(crate::serve::store::set_key_person(&conn, &key.id, Some(&ayse)).unwrap().person_id.as_deref(), Some(ayse.as_str()), "picking the same person again changes nothing");

        let cell = SpeakerCell::bound(Some("Mehmet".into()), false, scope.clone(), &key.id);
        let found = effective(&conn, &Caller::Mcp(Arc::clone(&cell))).unwrap().unwrap();
        assert_eq!((found.person_id.as_str(), found.rol.as_deref(), found.yakinlik.as_deref()), (ayse.as_str(), Some("alt"), Some("yakin")), "whatever name the client gives, the key decides");
        assert_eq!(of_caller(&conn, &Caller::Api(cell)).unwrap(), Some(ayse.clone()));

        let fresh = store::create_session(&conn, "Sohbet", 3).unwrap().id;
        set_session_speaker(&conn, &fresh, Some(&format!("Ayşe{scope}")), true, 3).unwrap();
        assert_eq!(of_session(&conn, &fresh).unwrap(), Some(ayse.clone()));
        crate::serve::store::set_key_person(&conn, &key.id, None).unwrap();
        assert_eq!((of_session(&conn, &work).unwrap(), of_session(&conn, &fresh).unwrap()), (None, None), "clearing the key clears its conversations");
        assert_eq!(crate::serve::store::list_keys(&conn).unwrap()[0].person_id, None);
    }

    #[test]
    fn the_proactive_recipient_is_the_person_the_conversations_with_that_name_were_bound_to() {
        let data = crate::testing::temp_data("person-recipient");
        let conn = data.conn().unwrap();
        let demir = person(&conn, "Mehmet Demir", None, None, None);
        let yilmaz = person(&conn, "Mehmet Yılmaz", None, None, None);
        let cem = person(&conn, "Cem Uçar", None, None, None);
        assert_eq!(recipient(&conn, "Mehmet").unwrap(), None);
        assert_eq!(recipient(&conn, "Cem").unwrap(), Some(cem), "a single match needs no earlier conversation");
        let older = talk(&conn, "Mehmet");
        bind_session(&conn, &older, Some(&demir)).unwrap();
        conn.execute("UPDATE chat_sessions SET updated_at = 10 WHERE id = ?1", params![older]).unwrap();
        assert_eq!(recipient(&conn, "MEHMET").unwrap(), Some(demir));
        let newer = talk(&conn, "mehmet");
        bind_session(&conn, &newer, Some(&yilmaz)).unwrap();
        conn.execute("UPDATE chat_sessions SET updated_at = 20 WHERE id = ?1", params![newer]).unwrap();
        assert_eq!(recipient(&conn, "Mehmet").unwrap(), Some(yilmaz), "the latest bound conversation wins");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn speaker_set_binds_the_person_the_clone_worked_out_and_only_one_with_that_name() {
        let data = crate::testing::temp_data("person-tool");
        let (demir, yilmaz, cem) = {
            let conn = data.conn().unwrap();
            (person(&conn, "Mehmet Demir", None, None, None), person(&conn, "Mehmet Yılmaz", None, None, None), person(&conn, "Cem Uçar", None, None, None))
        };
        let session = store::create_session(&data.conn().unwrap(), "Sohbet", 1).unwrap().id;
        let caller = Caller::Chat(session.clone());
        let hub = crate::tools::Hub::default();
        let call = |args: serde_json::Value| {
            let (hub, data, caller) = (&hub, &data, &caller);
            async move {
                let result = hub.call(data, caller, crate::agent::tools::SPEAKER, args).await;
                let text = result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).next_back().unwrap_or_default();
                (result.is_error != Some(true), serde_json::from_str::<serde_json::Value>(&text).unwrap_or(json!(text)))
            }
        };
        let (ok, body) = call(json!({ "name": "Mehmet" })).await;
        assert!(ok, "{body}");
        assert_eq!(body["people_in_your_life_with_this_name"].as_array().map(Vec::len), Some(2));
        assert!(body.get("person_id").is_none(), "nobody is bound yet");
        let present = Viewer { session: Some(session.clone()), speaker: Some("Mehmet".into()), present: true, ..Viewer::default() };
        assert!(unsure(&data.conn().unwrap(), &present).unwrap());
        let persona = crate::chat::Persona { name: "Elif Aksoy".into(), birth_date: None, gender: Default::default() };
        let prompt = || crate::chat::render_prompt(&data, &persona, &crate::chat::ChatSettings::default(), &caller.viewer(&data.conn().unwrap()).unwrap()).unwrap();
        let ask = crate::t!("ai.agent.prompt.talking_same_name");
        assert!(prompt().contains(&ask), "the prompt asks the clone to find out");
        let api = Caller::Api(SpeakerCell::new(Some("Mehmet".into()), true));
        assert!(!crate::chat::render_prompt(&data, &persona, &crate::chat::ChatSettings::default(), &api.viewer(&data.conn().unwrap()).unwrap()).unwrap().contains(&ask), "a key is never asked about");
        let (ok, _) = call(json!({ "name": "Mehmet", "person_id": cem })).await;
        assert!(!ok, "a person with another name is refused");
        let (ok, body) = call(json!({ "name": "Mehmet", "person_id": yilmaz.to_uppercase() })).await;
        assert!(ok, "{body}");
        assert_eq!(body["person_id"], json!(yilmaz));
        assert_eq!(of_session(&data.conn().unwrap(), &session).unwrap(), Some(yilmaz.clone()));
        assert!(!unsure(&data.conn().unwrap(), &present).unwrap());
        assert!(!prompt().contains(&ask), "once known, the question is gone");

        set_session_speaker(&data.conn().unwrap(), &session, Some("Mehmet"), true, 5).unwrap();
        let (ok, _) = call(json!({ "name": "Ali" })).await;
        assert!(!ok, "a name the person typed stays");
        let (ok, body) = call(json!({ "name": "Ali", "person_id": demir })).await;
        assert!(ok, "{body}");
        assert_eq!((body["talking_with"].as_str(), body["person_id"].as_str()), (Some("Mehmet"), Some(demir.as_str())), "the typed name stays and the person it means is bound");
        let (ok, body) = call(json!({ "name": "Cem Uçar" })).await;
        assert!(!ok, "{body}");

        let other = store::create_session(&data.conn().unwrap(), "Sohbet", 6).unwrap().id;
        let (_, body) = {
            let result = hub.call(&data, &Caller::Chat(other.clone()), crate::agent::tools::SPEAKER, json!({ "name": "Cem" })).await;
            let text = result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).next_back().unwrap_or_default();
            (result.is_error != Some(true), serde_json::from_str::<serde_json::Value>(&text).unwrap())
        };
        assert_eq!(body["person_id"], json!(cem), "a single match is bound by itself");
        let mcp = Caller::Mcp(SpeakerCell::new(None, false));
        let result = hub.call(&data, &mcp, crate::agent::tools::SPEAKER, json!({ "name": "Mehmet", "person_id": demir })).await;
        assert!(result.is_error != Some(true));
        let text = result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).next_back().unwrap_or_default();
        let body: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert!(body.get("person_id").is_none() && body["people_in_your_life_with_this_name"].as_array().is_some_and(|p| p.len() == 2), "{text}");
        assert_eq!(of_caller(&data.conn().unwrap(), &mcp).unwrap(), None, "outside the app only the owner binds a key");
        hub.reset();
    }

    #[test]
    fn an_older_profile_binds_its_speakers_and_keys_once_where_a_single_name_matches() {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        let before: Vec<(i64, &str)> = crate::db::migrations().iter().copied().filter(|m| m.0 < BACKFILL_VERSION).collect();
        crate::db::migrate(&conn, &before).unwrap();
        let ayse = person(&conn, "Ayşe Kaya", None, None, None);
        person(&conn, "Mehmet Demir", None, None, None);
        person(&conn, "Mehmet Yılmaz", None, None, None);
        let speak = |name: &str| {
            let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
            conn.execute("UPDATE chat_sessions SET speaker = ?2, speaker_source = 'agent' WHERE id = ?1", params![session, name]).unwrap();
            session
        };
        let (one, two, none) = (speak("ayşe"), speak("Mehmet"), speak("Zeynep"));
        let laptop = crate::serve::store::create_key(&conn, "Laptop", Default::default(), 1).unwrap().key;
        let phone = crate::serve::store::create_key(&conn, "Phone", Default::default(), 1).unwrap().key;
        crate::serve::store::set_key_speaker(&conn, &laptop.id, Some("Ayşe")).unwrap();
        crate::serve::store::set_key_speaker(&conn, &phone.id, Some("Mehmet")).unwrap();
        let through = speak(&format!("Mehmet{}", crate::serve::store::key_scope(&conn, &laptop.id).unwrap()));

        crate::db::upgrade(&conn).unwrap();
        let bound = |s: &str| of_session(&conn, s).unwrap();
        assert_eq!((bound(&one), bound(&two), bound(&none)), (Some(ayse.clone()), None, None));
        assert_eq!(bound(&through), Some(ayse.clone()), "a conversation through a key follows the key");
        let keys = crate::serve::store::list_keys(&conn).unwrap();
        let of = |id: &str| keys.iter().find(|k| k.id == id).unwrap().person_id.clone();
        assert_eq!((of(&laptop.id), of(&phone.id)), (Some(ayse.clone()), None));

        bind_session(&conn, &one, None).unwrap();
        crate::db::upgrade(&conn).unwrap();
        assert_eq!(bound(&one), None, "it runs once, so a later choice stays");
    }
}
