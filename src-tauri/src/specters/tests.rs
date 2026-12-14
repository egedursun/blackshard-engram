use super::*;

fn conn() -> (std::path::PathBuf, Connection) {
    let dir = std::env::temp_dir().join(format!("bs-specters-{}", uuid::Uuid::new_v4().simple()));
    std::fs::create_dir_all(&dir).unwrap();
    let conn = crate::db::open(&dir.join("t.db")).unwrap();
    (dir, conn)
}

const ME: &str = "0123456789abcdef0123456789abcdef";
const FRIEND: &str = "fedcba9876543210fedcba9876543210";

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
    let draft = |name: &str, fields: Vec<u16>| Draft { name: name.into(), fields, mode: Mode::Hard };
    let made = create(&conn, draft("  Kod mentoru ", vec![105, 104, 104]), 7).unwrap();
    assert_eq!((made.name.as_deref(), made.fields.as_slice(), made.mode, made.on), (Some("Kod mentoru"), &[104, 105][..], Some(Mode::Hard), false), "created closed, with its fields sorted once");
    assert!(create(&conn, draft("kod MENTORU", vec![1]), 8).is_err(), "names tell customs apart");
    assert!(create(&conn, draft("", vec![1]), 8).is_err());
    assert!(create(&conn, draft(&"x".repeat(41), vec![1]), 8).is_err());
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
    let custom = create(&conn, Draft { name: "İş".into(), fields: vec![57], mode: Mode::Soft }, 3).unwrap();
    set_on(&conn, "bond", true).unwrap();
    set_on(&conn, &custom.id, true).unwrap();
    set_paused(&conn, true).unwrap();
    assert!(turn_all_off(&conn).unwrap());
    let book = load(&conn).unwrap();
    assert!(book.specters.iter().all(|s| !s.on) && book.specters.len() == 5 && book.paused, "definitions and pause stay, every Specter is off");
    let wire = book.to_wire();
    assert_eq!((wire.paused, wire.specters.len(), wire.specters[4].id.as_str()), (true, 5, custom.id.as_str()));
    drop(conn);
    let _ = std::fs::remove_dir_all(dir);
}
