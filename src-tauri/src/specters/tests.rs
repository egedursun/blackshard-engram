use super::*;

fn conn() -> (std::path::PathBuf, Connection) {
    let dir = std::env::temp_dir().join(format!("bs-specters-{}", uuid::Uuid::new_v4().simple()));
    std::fs::create_dir_all(&dir).unwrap();
    let conn = crate::db::open(&dir.join("t.db")).unwrap();
    (dir, conn)
}

const ME: &str = "0123456789abcdef0123456789abcdef";
const FRIEND: &str = "fedcba9876543210fedcba9876543210";

mod integration {
    use super::*;

    #[test]
    fn the_four_presets_are_always_there_closed_with_their_spec_fields_and_cannot_be_deleted() {
        let (dir, conn) = conn();
        let book = load(&conn).unwrap();
        assert!(!book.paused);
        assert_eq!(book.specters.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["legacy", "bond", "expert", "probe"]);
        assert!(book.specters.iter().all(|s| !s.on && s.price_micro == 0 && !s.everyone && s.people.is_empty() && !s.workspace), "everything starts off, free and open to nobody");
        assert_eq!(book.specters.iter().map(|s| s.fields().len()).collect::<Vec<_>>(), [205, 191, 99, 55]);
        assert_eq!((book.get("legacy").unwrap().mode, book.get("bond").unwrap().mode), (None, Some(Mode::Soft)), "Legacy has no mode, the others start Soft");
        for id in ["legacy", "bond", "expert", "probe"] {
            assert!(delete(&conn, id).is_err());
        }
        crate::db::set_setting(&conn, SETTING, r#"{"paused":true,"specters":[{"id":"bond","kind":"bond","fields":[1],"on":true}]}"#).unwrap();
        let book = load(&conn).unwrap();
        assert!(book.paused && book.get("bond").unwrap().on && book.specters.len() == 4);
        assert_eq!(book.get("bond").unwrap().fields().len(), 191, "a preset's field list can't be edited");
        drop(conn);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_custom_needs_a_free_name_and_real_fields_and_there_are_at_most_sixteen() {
        let (dir, conn) = conn();
        let draft = |name: &str, fields: Vec<u16>| Draft { description: crate::specters::TEST_DESCRIPTION.into(), name: name.into(), fields, mode: Mode::Hard };
        let made = create(&conn, draft("  Kod mentoru ", vec![105, 104, 104]), 7).unwrap();
        assert_eq!((made.name.as_deref(), made.fields.as_slice(), made.mode, made.on), (Some("Kod mentoru"), &[104, 105][..], Some(Mode::Hard), false), "created closed, with its fields sorted once");
        assert!(create(&conn, draft("kod MENTORU", vec![1]), 8).is_err(), "names tell customs apart");
        assert!(create(&conn, draft("", vec![1]), 8).is_err());
        assert!(create(&conn, draft(&"x".repeat(collective_protocol::api::MAX_SPECTER_NAME_CHARS + 1), vec![1]), 8).is_err());
        assert!(create(&conn, draft("Boş", vec![]), 8).is_err());
        assert!(create(&conn, draft("Uydurma", vec![999]), 8).is_err());
        for i in 1..MAX_CUSTOM {
            create(&conn, draft(&format!("Custom {i}"), vec![1]), 10 + i as i64).unwrap();
        }
        assert!(create(&conn, draft("Fazla", vec![1]), 99).is_err(), "four presets and sixteen customs make twenty");
        crate::db::set_setting(&conn, &crate::engrave::store::specter_card_key(&made.id), "kart").unwrap();
        let book = delete(&conn, &made.id).unwrap();
        assert_eq!(book.specters.len(), 4 + MAX_CUSTOM - 1);
        assert_eq!(crate::db::get_setting(&conn, &crate::engrave::store::specter_card_key(&made.id)).unwrap(), None, "a deleted Custom takes its card with it");
        drop(conn);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn prices_move_in_hundredths_and_the_access_list_takes_valid_distinct_other_people() {
        let (dir, conn) = conn();
        let price = |micro: i64| Patch { price_micro: Some(micro), ..Default::default() };
        assert!(update(&conn, ME, "expert", price(250_000)).is_ok());
        assert!(update(&conn, ME, "expert", price(123)).is_err());
        assert!(update(&conn, ME, "expert", price(-10_000)).is_err());
        let people = |list: Vec<(&str, Option<i64>)>| Patch { people: Some(list.into_iter().map(|(id, p)| Person { id: id.into(), price_micro: p }).collect()), ..Default::default() };
        assert!(update(&conn, ME, "expert", people(vec![(FRIEND, Some(0))])).is_ok());
        assert!(update(&conn, ME, "expert", people(vec![(FRIEND, None), (FRIEND, None)])).is_err());
        assert!(update(&conn, ME, "expert", people(vec![(ME, None)])).is_err(), "nobody adds themselves");
        assert!(update(&conn, ME, "expert", people(vec![("not-an-id", None)])).is_err());
        let book = update(&conn, ME, "expert", Patch { everyone: Some(true), ..Default::default() }).unwrap();
        let expert = book.get("expert").unwrap();
        assert_eq!((expert.price_micro, expert.everyone, expert.people.len()), (250_000, true, 1), "each setting changes on its own");
        let mode = |m: Mode| Patch { mode: Some(m), ..Default::default() };
        assert_eq!(update(&conn, ME, "expert", mode(Mode::Hard)).unwrap().get("expert").unwrap().mode, Some(Mode::Hard), "a ready-made Specter's mode changes");
        assert_eq!(load(&conn).unwrap().get("expert").unwrap().mode, Some(Mode::Hard), "and stays changed");
        assert!(update(&conn, ME, "legacy", mode(Mode::Hard)).is_err(), "Legacy has no mode");
        let workspace = update(&conn, ME, "bond", Patch { workspace: Some(true), ..Default::default() });
        assert_eq!(workspace.is_ok(), workspace_supported());
        drop(conn);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn turning_everything_off_keeps_the_definitions_and_the_wire_form_carries_every_setting() {
        let (dir, conn) = conn();
        let custom = create(&conn, Draft { description: crate::specters::TEST_DESCRIPTION.into(), name: "İş".into(), fields: vec![57], mode: Mode::Soft }, 3).unwrap();
        set_on(&conn, "bond", true).unwrap();
        set_on(&conn, &custom.id, true).unwrap();
        set_paused(&conn, true).unwrap();
        assert!(turn_all_off(&conn).unwrap());
        let book = load(&conn).unwrap();
        assert!(book.specters.iter().all(|s| !s.on) && book.specters.len() == 5 && book.paused, "definitions and pause stay, every Specter is off");
        let wire = book.to_wire(None);
        assert_eq!((wire.paused, wire.specters.len(), wire.specters[4].id.as_str()), (true, 5, custom.id.as_str()));
        drop(conn);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn the_chat_answers_as_a_specter_only_with_its_card_and_its_tools_follow_the_workspace_switch() {
        let (dir, conn) = conn();
        let mut settings = crate::chat::ChatSettings { specter: "expert".into(), ..Default::default() };
        assert!(chat_choice(&conn, &settings).is_err(), "a Specter without a card can't answer");
        crate::db::set_setting(&conn, &crate::engrave::store::specter_card_key("expert"), "kart").unwrap();
        assert_eq!(chat_choice(&conn, &settings).unwrap().map(|s| s.id).as_deref(), Some("expert"));
        settings.specter.clear();
        assert!(chat_choice(&conn, &settings).unwrap().is_none(), "Default is today's chat");
        set_session_selection(&conn, "s1", Some(&["expert".to_string()])).unwrap();
        assert_eq!(session_selection(&conn, "s1").unwrap(), Some(vec!["expert".to_string()]));
        let proactive = crate::agent::Caller::Agent("s1".into(), crate::agent::conversation::REACH_LANE.into());
        let helper = crate::agent::Caller::Agent("s1".into(), "r1-0".into());
        assert!(proactive.viewer(&conn).unwrap().specters.is_none(), "the clone's own spontaneous turns never run as a Specter");
        assert!(helper.viewer(&conn).unwrap().specters.is_some(), "helpers work with the same Specter");
        set_session_selection(&conn, "s1", None).unwrap();
        assert!(session_selection(&conn, "s1").unwrap().is_none());

        use crate::tools::registry::{AGENTS, AUDIO, CONVERSATION, DNA, MEMORY, SCREEN, SYSTEM, TASKS, TRIGGERS, WEB};
        let gate = crate::tools::SpecterGate::of(&conn, &["expert".to_string()]).unwrap();
        for closed in [SYSTEM, SCREEN, TASKS, TRIGGERS, AGENTS, AUDIO, DNA] {
            assert!(!gate.server_open(closed, true, false), "{closed} is closed without a workspace");
        }
        assert!(gate.server_open(WEB, true, false) && !gate.server_open("gmail", false, true), "outside servers stay closed without a workspace");
        assert!(!gate.tool_open(MEMORY, crate::agent::tools::SPEAKER) && gate.tool_open(MEMORY, "received_search") && gate.tool_open(MEMORY, "life_save"));
        assert!(!gate.tool_open(CONVERSATION, crate::agent::conversation::REACH) && gate.tool_open(CONVERSATION, crate::agent::conversation::ASK));
        let legacy = crate::tools::SpecterGate::of(&conn, &["legacy".to_string()]).unwrap();
        assert!(legacy.server_open(DNA, true, false), "DNA opens only in Legacy");
        if workspace_supported() && crate::tools::computer::room::available() {
            update(&conn, ME, "expert", Patch { workspace: Some(true), ..Default::default() }).unwrap();
            let open = crate::tools::SpecterGate::of(&conn, &["expert".to_string()]).unwrap();
            assert!(open.server_open(SYSTEM, true, false) && open.server_open(AGENTS, true, false) && !open.server_open(SCREEN, true, false), "the workspace opens everything but the screen");
            assert!(open.server_open("gmail", false, true) && !open.server_open("drive", false, false), "an outside server opens only with its own switch");
            assert!(!open.tool_open(MEMORY, crate::agent::tools::SPEAKER) && open.tool_open(CONVERSATION, crate::agent::conversation::REACH));
        }

        let custom = create(&conn, Draft { description: crate::specters::TEST_DESCRIPTION.into(), name: "Deneme".into(), fields: vec![104], mode: Mode::Soft }, 3).unwrap();
        crate::chat::store_settings(&conn, crate::chat::ChatSettings { specter: custom.id.clone(), ..Default::default() }).unwrap();
        delete(&conn, &custom.id).unwrap();
        assert!(crate::chat::load_settings_from(&conn).unwrap().specter.is_empty(), "deleting the chosen Custom brings the chat back to Default");
        drop(conn);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn the_owner_sees_a_customs_description() {
        let (dir, conn) = conn();
        let custom = create(&conn, Draft { description: crate::specters::TEST_DESCRIPTION.into(), name: "Kod".into(), fields: vec![57], mode: Mode::Soft }, 3).unwrap();
        let shown = serde_json::to_value(crate::commands::specters::view(&conn, load(&conn).unwrap()).unwrap()).unwrap();
        let row = shown["specters"].as_array().unwrap().iter().find(|s| s["id"] == custom.id.as_str()).unwrap().clone();
        assert_eq!(row["description"], crate::specters::TEST_DESCRIPTION);
        drop(conn);
        let _ = std::fs::remove_dir_all(dir);
    }
}
