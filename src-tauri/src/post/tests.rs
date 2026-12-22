use super::*;
use crate::chat::store;
use crate::testing::chat_turn;

fn viewer(speaker: Option<&str>) -> Viewer {
    Viewer { speaker: speaker.map(str::to_string), ..Viewer::default() }
}

fn specter(speaker: Option<&str>) -> Viewer {
    Viewer { specters: Some(vec!["s".into()]), ..viewer(speaker) }
}

fn origin(speaker: Option<&str>, session: Option<&str>) -> Origin {
    Origin { session: session.map(str::to_string), message_seq: None, speaker: speaker.map(str::to_string), speaker_key: speaker.map(crate::agent::speaker_key), source: "chat", actor: "clone".into() }
}

fn day(spec: &str) -> crate::memory::When {
    when(Some(spec), Some("1960-05-01"), "2026-12-20").unwrap()
}

#[test]
fn kinds_and_keys_round_trip() {
    for kind in Kind::ALL {
        assert_eq!(Kind::parse(kind.as_str()), Some(kind));
    }
    assert_eq!(Kind::parse(" MEMORY "), Some(Kind::Memory));
    assert!(Kind::parse("summary").is_none());
    let id = "a".repeat(32);
    assert_eq!(split_key(&format!("memory:{id}")), Some((Kind::Memory, id.clone())));
    assert_eq!(split_key(&format!("person:{}", id.to_uppercase())), Some((Kind::Person, id)));
    assert!(split_key("memory:kisa").is_none() && split_key("nothing").is_none() && split_key(&format!("answer:{}", "b".repeat(32))).is_none());
}

#[test]
fn dates_default_to_today_and_follow_the_engram_formats() {
    let today = when(None, None, "2026-12-20").unwrap();
    assert_eq!((today.from.as_str(), today.to.as_str()), ("2026-12-20", "2026-12-20"));
    let month = day("2026-11");
    assert_eq!((month.from.as_str(), month.to.as_str(), month.precision), ("2026-11-01", "2026-11-30", crate::memory::Precision::Month));
    assert!(when(Some("geçen hafta"), None, "2026-12-20").is_err());
}

#[test]
fn each_kind_is_kept_with_where_it_came_from_and_listed_newest_first() {
    let data = crate::testing::temp_data("post-kinds");
    let conn = data.conn().unwrap();
    let session = store::create_session(&conn, "Ayşe", 1).unwrap().id;
    let ayse = Origin { message_seq: Some(4), ..origin(Some("Ayşe"), Some(&session)) };
    let memory = save_memory(&conn, &ayse, "  Elif Ankara'da tıp okumaya başladı.  ", &day("2026-09"), 10).unwrap();
    assert_eq!((memory.key.clone(), memory.body.as_str(), memory.word_count), (format!("memory:{}", memory.id), "Elif Ankara'da tıp okumaya başladı.", 5));
    assert_eq!((memory.session_id.as_deref(), memory.message_seq, memory.speaker.as_deref(), memory.speaker_key.as_deref(), memory.source.as_str(), memory.actor.as_str()), (Some(session.as_str()), Some(4), Some("Ayşe"), Some("ayse"), "chat", "clone"));
    let note = save_note(&conn, &ayse, Some("Kahve"), "Kahvesini şekersiz içer.", 11).unwrap();
    assert_eq!((note.kind(), note.category.as_deref(), note.title.as_deref()), (Kind::Writing, Some(NOTE), Some("Kahve")));
    let told = save_anecdote(&conn, &ayse, "Seni bisiklette düşerken hatırlıyorum.", &day("1975"), 12).unwrap();
    assert_eq!((told.teller_name.as_deref(), told.teller_person_id.as_deref(), told.date_from.as_deref()), (Some("Ayşe"), None, Some("1975-01-01")));
    assert!(save_anecdote(&conn, &origin(None, None), "x", &day("1975"), 12).is_err(), "an anecdote needs a teller");
    assert!(save_memory(&conn, &ayse, "   ", &day("2026"), 13).is_err());
    assert!(save_memory(&conn, &ayse, &"a".repeat(MAX_TEXT + 1), &day("2026"), 13).is_err());
    let (page, total) = list(&conn, &Filter { limit: 2, ..Filter::default() }).unwrap();
    assert_eq!((total, page.iter().map(|e| e.key.clone()).collect::<Vec<_>>()), (3, vec![memory.key.clone(), told.key.clone()]), "newest first by the record's own day");
    let (old_first, _) = list(&conn, &Filter { limit: 3, order: Order::Oldest, ..Filter::default() }).unwrap();
    assert_eq!(old_first.iter().map(|e| e.key.clone()).collect::<Vec<_>>(), vec![note.key.clone(), told.key.clone(), memory.key.clone()], "a record without a day sorts by when it was made");
    let (recent, _) = list(&conn, &Filter { limit: 3, order: Order::Recent, ..Filter::default() }).unwrap();
    assert_eq!(recent.iter().map(|e| e.key.clone()).collect::<Vec<_>>(), vec![told.key.clone(), note.key.clone(), memory.key.clone()], "recent orders by the last change");
    assert_eq!(speakers(&conn, None).unwrap(), vec!["Ayşe".to_string()]);
    let (found, _) = list(&conn, &Filter { query: "TIP".into(), limit: 10, ..Filter::default() }).unwrap();
    assert_eq!(found.len(), 1, "search ignores case and Turkish letters");
    let (only, _) = list(&conn, &Filter { kind: Some(Kind::Writing), limit: 10, ..Filter::default() }).unwrap();
    assert_eq!(only[0].key, note.key);
    let counted = counts(&conn).unwrap();
    assert_eq!((counted.memories, counted.writings, counted.anecdotes, counted.people, counted.experiences, counted.last_at), (1, 1, 1, 0, 0, Some(12)));
    let tx = conn.unchecked_transaction().unwrap();
    assert_eq!(all(&tx, Kind::Memory).unwrap().len(), 1);
}

#[test]
fn the_clone_changes_only_what_it_lived_with_the_person_and_never_an_owner_edit() {
    let data = crate::testing::temp_data("post-edit");
    let conn = data.conn().unwrap();
    let hers = save_memory(&conn, &origin(Some("Ayşe"), None), "Ayşe Bodrum'a taşındı.", &day("2026-10"), 1).unwrap();
    let open = save_memory(&conn, &origin(None, None), "Komşunun kedisi kayboldu.", &day("2026-10"), 1).unwrap();
    let change = Change { body: Some("Ayşe İzmir'e taşındı.".into()), ..Change::default() };
    assert!(clone_update(&conn, &viewer(Some("Mehmet")), &hers.key, &change, 2).is_err(), "Mehmet can't even see it");
    assert!(clone_update(&conn, &viewer(Some("Ayşe")), &open.key, &change, 2).is_err(), "Ayşe sees what nobody in particular said but can't rewrite it");
    assert!(get(&conn, &open.key).unwrap().unwrap().visible_to(&viewer(Some("Ayşe"))));
    assert!(!open.visible_to(&specter(Some("Ayşe"))) && hers.visible_to(&specter(Some("Ayşe"))), "a Specter caller sees only its own");
    let changed = clone_update(&conn, &viewer(Some("ayşe")), &hers.key, &Change { when: Some(day("2026-11")), ..change.clone() }, 3).unwrap();
    assert_eq!((changed.body.as_str(), changed.date_spec.as_deref(), changed.updated_at, changed.owner_edited_at), ("Ayşe İzmir'e taşındı.", Some("2026-11"), 3, None));
    let fixed = owner_update(&conn, &hers.key, &Change { body: Some("Ayşe Ankara'da.".into()), ..Change::default() }, 4).unwrap();
    assert_eq!((fixed.body.as_str(), fixed.owner_edited_at), ("Ayşe Ankara'da.", Some(4)));
    assert!(clone_update(&conn, &viewer(Some("Ayşe")), &hers.key, &change, 5).is_err(), "an owner edit is never overwritten by the clone");
    assert!(clone_forget(&conn, &viewer(Some("Ayşe")), &hers.key, "clone", 5).is_err());
    let note = save_note(&conn, &origin(None, None), None, "Liste: süt, ekmek.", 6).unwrap();
    let renamed = clone_update(&conn, &viewer(None), &note.key, &Change { title: Some("Alışveriş".into()), ..Change::default() }, 7).unwrap();
    assert_eq!(renamed.title.as_deref(), Some("Alışveriş"));
    let gone = clone_forget(&conn, &viewer(None), &note.key, "subagent:r1", 8).unwrap();
    assert!(get(&conn, &gone.key).unwrap().is_none());
    let (forgot, total) = forgotten(&conn, 0, 10).unwrap();
    assert_eq!((total, forgot[0].record_key.as_str(), forgot[0].actor.as_str()), (1, note.key.as_str(), "subagent:r1"));
    assert!(forgot[0].summary.contains("süt") && forgot[0].summary.contains("Alışveriş"));
    owner_delete(&conn, &open.key, 9).unwrap();
    assert_eq!(forgotten(&conn, 0, 10).unwrap().0[0].actor, "owner");
    assert!(owner_delete(&conn, &open.key, 9).is_err() && owner_update(&conn, &open.key, &Change::default(), 9).is_err());
}

#[test]
fn a_person_record_overrides_the_engram_for_the_one_who_told_it_and_someone_new_stands_alone() {
    let data = crate::testing::temp_data("post-people");
    let conn = data.conn().unwrap();
    let mert = crate::people::create(&conn, &crate::people::PersonInput { name: "Mert".into(), relation: Some("yeğenim".into()), rol: Some("alt".into()), ..Default::default() }, "manual", 1).unwrap();
    let input = PersonInput { person_id: Some(mert.clone()), relation: Some("damadım".into()), rol: Some("esit".into()), yakinlik: Some("Yakın".into()), note: Some("Ayşe ile evlendi.".into()), ..PersonInput::default() };
    let told = save_person(&conn, &origin(Some("Ayşe"), None), &input, 2).unwrap();
    assert_eq!((told.person_id.as_deref(), told.name.as_deref(), told.rol.as_deref(), told.yakinlik.as_deref()), (Some(mert.as_str()), Some("Mert"), Some("esit"), Some("yakin")), "the name comes from the engram, which is never written");
    let again = save_person(&conn, &origin(Some("Ayşe"), None), &PersonInput { person_id: Some(mert.clone()), organization: Some("Acme".into()), ..PersonInput::default() }, 3).unwrap();
    assert_eq!((again.id.as_str(), again.relation.as_deref(), again.organization.as_deref()), (told.id.as_str(), Some("damadım"), Some("Acme")), "one record per person and teller, filled in over time");
    let owners = save_person(&conn, &origin(None, None), &PersonInput { person_id: Some(mert.clone()), yakinlik: Some("uzak".into()), ..PersonInput::default() }, 4).unwrap();
    assert_ne!(owners.id, told.id);
    assert_eq!(overrides(&conn, &viewer(Some("Ayşe"))).unwrap()[&mert].id, told.id, "what Ayşe told comes before what nobody in particular said");
    assert_eq!(overrides(&conn, &viewer(Some("Cem"))).unwrap()[&mert].id, owners.id);
    assert!(overrides(&conn, &specter(Some("Cem"))).unwrap().is_empty());
    assert_eq!(crate::people::get(&conn, &mert).unwrap().unwrap().relation.as_deref(), Some("yeğenim"), "the engram person is untouched");
    let new = save_person(&conn, &origin(Some("Ayşe"), None), &PersonInput { name: Some("Deniz".into()), relation: Some("yeni komşum".into()), ..PersonInput::default() }, 5).unwrap();
    assert_eq!(met_after(&conn, &viewer(Some("Ayşe"))).unwrap().iter().map(|e| e.id.clone()).collect::<Vec<_>>(), vec![new.id.clone()]);
    assert_eq!(met_after(&conn, &viewer(Some("Cem"))).unwrap().len(), 1, "someone Ayşe introduced is known in Cem's chat too");
    assert!(save_person(&conn, &origin(None, None), &PersonInput { rol: Some("esit".into()), ..PersonInput::default() }, 6).is_err());
    assert!(save_person(&conn, &origin(None, None), &PersonInput { name: Some("X".into()), rol: Some("kral".into()), ..PersonInput::default() }, 6).is_err());
    assert!(save_person(&conn, &origin(None, None), &PersonInput { person_id: Some("f".repeat(32)), ..PersonInput::default() }, 6).is_err());
    let edited = owner_update(&conn, &told.key, &Change { person: Some(PersonInput { relation: Some("eniştem".into()), ..PersonInput::default() }), ..Change::default() }, 7).unwrap();
    assert_eq!((edited.relation.as_deref(), edited.rol.as_deref(), edited.owner_edited_at), (Some("eniştem"), None, Some(7)), "the owner's form replaces every field");
    assert!(save_person(&conn, &origin(Some("Ayşe"), None), &PersonInput { person_id: Some(mert.clone()), rol: Some("ust".into()), ..PersonInput::default() }, 8).is_err(), "and the clone can't change it back");
    let anecdote = save_anecdote(&conn, &origin(Some("Mert"), None), "Seni ilk kez düğünde gördüm.", &day("2026-06"), 9).unwrap();
    assert_eq!(anecdote.teller_person_id.as_deref(), Some(mert.as_str()), "a teller with exactly one matching name is linked");
    crate::people::delete(&conn, &mert).unwrap();
    let orphan = get(&conn, &told.key).unwrap().unwrap();
    assert_eq!((orphan.person_id, orphan.name.as_deref()), (None, Some("Mert")), "when the person leaves the engram, the change stays as someone on its own");
}

#[test]
fn a_conversation_becomes_one_experience_that_follows_rewinds_retags_and_deletion() {
    let data = crate::testing::temp_data("post-capture");
    let conn = data.conn().unwrap();
    let session = store::create_session(&conn, "Kahve", 1_700_000_000_000).unwrap().id;
    assert_eq!(capture::capture(&conn, &session, 1).unwrap(), None, "nothing said yet, nothing lived");
    chat_turn(&conn, &session, "Merhaba", "Selam", 1_700_000_000_000);
    let second = chat_turn(&conn, &session, "Kahve içelim mi?", "Olur", 1_700_000_060_000);
    let id = capture::capture(&conn, &session, 2).unwrap().unwrap();
    assert_eq!(capture::capture(&conn, &session, 3).unwrap().as_deref(), Some(id.as_str()), "the same conversation stays one experience");
    let lived = get(&conn, &format!("experience:{id}")).unwrap().unwrap();
    assert_eq!((lived.title.as_deref(), lived.message_count, lived.speaker.as_deref(), lived.source.as_str(), lived.actor.as_str()), (Some("Kahve"), 4, None, "chat", "auto"));
    let transcript = capture::transcript(&conn, &id).unwrap();
    let me = crate::t!("core.experience.self_label");
    assert!(transcript.contains("Merhaba") && transcript.contains(&format!("{me}: Olur")), "{transcript}");
    assert!(capture::set_summary(&conn, &session, "Kahve içmeye karar verdiler.", second, 4).unwrap());
    assert!(!capture::set_summary(&conn, &session, "Kahve içmeye karar verdiler.", second, 5).unwrap(), "the same summary changes nothing");
    crate::agent::set_session_speaker(&conn, &session, Some("Ayşe"), true, 6).unwrap();
    let hers = get(&conn, &format!("experience:{id}")).unwrap().unwrap();
    assert_eq!(hers.speaker.as_deref(), Some("Ayşe"), "naming the person makes the whole conversation theirs");
    assert!(capture::transcript(&conn, &id).unwrap().contains("Ayşe: Merhaba"));
    crate::agent::invalidate_summary(&conn, &session, second - 1).unwrap();
    let rewound = get(&conn, &format!("experience:{id}")).unwrap().unwrap();
    assert_eq!(rewound.message_count, 2, "a rewind drops what was taken back");
    assert!(!capture::transcript(&conn, &id).unwrap().contains("Kahve içelim"));
    chat_turn(&conn, &session, "Çay mı?", "Çay olsun", 1_700_000_120_000);
    capture::capture(&conn, &session, 7).unwrap();
    assert!(capture::transcript(&conn, &id).unwrap().contains("Çay olsun"), "the conversation goes on from the rewind");
    let kept = save_memory(&conn, &origin(Some("Ayşe"), Some(&session)), "Ayşe çayı sever.", &day("2026-12"), 8).unwrap();
    crate::agent::delete_for_session(&conn, &session).unwrap();
    store::delete_session(&conn, &session).unwrap();
    assert!(get(&conn, &format!("experience:{id}")).unwrap().is_none(), "deleting a chat makes the clone forget that experience");
    let survivor = get(&conn, &kept.key).unwrap().unwrap();
    assert_eq!(survivor.session_id.as_deref(), Some(session.as_str()), "what was kept from it stays and still names its conversation");
    assert!(session_gone(&conn, &survivor).unwrap());
    assert!(!session_gone(&conn, &save_memory(&conn, &Origin::owner(), "x", &day("2026"), 9).unwrap()).unwrap());
}

#[test]
fn old_summaries_and_pieces_move_into_the_life_after_the_snapshot_once() {
    let data = crate::testing::temp_data("post-carry");
    let conn = data.conn().unwrap();
    let session = store::create_session(&conn, "Eski", 1).unwrap().id;
    chat_turn(&conn, &session, "Nasılsın?", "İyiyim", 2);
    conn.execute(
        "INSERT INTO agent_memory (id, kind, session_id, source, content, covered_seq, created_at, updated_at) VALUES (?1, 'summary', ?2, 'auto', 'Hal hatır sordular.', 2, 3, 3)",
        rusqlite::params![store::new_id(), session],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO agent_memory (id, kind, session_id, speaker, speaker_key, source, content, started_at, created_at, updated_at) VALUES (?1, 'summary', NULL, 'Cem', 'cem', 'auto', 'Silinmiş bir sohbet.', 1_600_000_000_000, 4, 4)",
        rusqlite::params![store::new_id()],
    )
    .unwrap();
    let piece = crate::agent::artifacts::create(&conn, &crate::agent::Author { source: crate::agent::Source::Chat, session: Some(session.clone()), speaker: None }, &crate::agent::artifacts::NewArtifact { kind: "document", language: None, title: "Şiir", content: "Bir dize" }, None, 5).unwrap();
    conn.execute("DELETE FROM post_writings", []).unwrap();
    let skipped = capture::carry_over(&conn, false, 6).unwrap();
    assert_eq!(skipped, 3, "summaries and pieces move even while experiences aren't being captured");
    assert!(crate::agent::all(&conn, &[crate::agent::Kind::Summary]).unwrap().is_empty());
    let lived = all(&conn, Kind::Experience).unwrap();
    assert_eq!(lived.len(), 2);
    let gone = lived.iter().find(|e| e.session_id.is_none()).unwrap();
    assert_eq!((gone.summary.as_deref(), gone.speaker.as_deref(), gone.source.as_str()), (Some("Silinmiş bir sohbet."), Some("Cem"), "migration"));
    assert_eq!(lived.iter().find(|e| e.session_id.is_some()).unwrap().summary.as_deref(), Some("Hal hatır sordular."));
    let writing = all(&conn, Kind::Writing).unwrap();
    assert_eq!((writing.len(), writing[0].artifact_id.as_deref(), writing[0].category.as_deref(), writing[0].created_at), (1, Some(piece.id.as_str()), None, 5));
    assert_eq!(capture::carry_over(&conn, true, 7).unwrap(), 0, "running again moves nothing twice");
    let other = store::create_session(&conn, "Yeni", 8).unwrap().id;
    chat_turn(&conn, &other, "Selam", "Merhaba", 9);
    assert_eq!(capture::carry_over(&conn, true, 10).unwrap(), 1);
    assert!(link_artifact(&conn, &piece.id, Some("kral"), &origin(None, None), 11).is_err());
    assert_eq!(set_category(&conn, &writing[0].id, "eser", 12).unwrap().category.as_deref(), Some("eser"));
    assert!(set_category(&conn, &writing[0].id, "not", 12).is_err(), "a piece is never a note");
    owner_delete(&conn, &writing[0].key, 13).unwrap();
    assert!(crate::agent::artifacts::get_any(&conn, &piece.id).unwrap().is_none(), "deleting a piece's writing deletes the piece, so it doesn't come back");
    assert_eq!(capture::carry_over(&conn, true, 14).unwrap(), 0);
}

#[test]
fn the_owner_adds_records_of_every_kind_as_their_own() {
    let data = crate::testing::temp_data("post-owner");
    let conn = data.conn().unwrap();
    let mert = crate::people::create(&conn, &crate::people::PersonInput { name: "Mert".into(), ..Default::default() }, "manual", 1).unwrap();
    let at = day("2026-12-01");
    let add = |input: OwnerInput| owner_add(&conn, &input, &at, 2);
    let memory = add(OwnerInput { kind: "memory".into(), body: Some("Torunum doğdu.".into()), ..OwnerInput::default() }).unwrap();
    assert_eq!((memory.source.as_str(), memory.actor.as_str(), memory.speaker.as_deref(), memory.owner_edited_at), ("owner", "owner", None, Some(2)));
    assert!(clone_update(&conn, &viewer(None), &memory.key, &Change { body: Some("x".into()), ..Change::default() }, 3).is_err(), "the clone can't rewrite what the owner added");
    let letter = add(OwnerInput { kind: "writing".into(), category: Some("mektup".into()), title: Some("Kızıma".into()), body: Some("Sevgili kızım".into()), ..OwnerInput::default() }).unwrap();
    assert_eq!(letter.category.as_deref(), Some("mektup"));
    let note = add(OwnerInput { kind: "note".into(), body: Some("İlaç saat dokuzda.".into()), ..OwnerInput::default() }).unwrap();
    assert_eq!(note.category.as_deref(), Some("not"));
    let told = add(OwnerInput { kind: "anecdote".into(), teller_person_id: Some(mert.clone()), body: Some("Mert beni balıkta anlattı.".into()), ..OwnerInput::default() }).unwrap();
    assert_eq!((told.teller_name.as_deref(), told.teller_person_id.as_deref()), (Some("Mert"), Some(mert.as_str())));
    assert!(add(OwnerInput { kind: "anecdote".into(), body: Some("x".into()), ..OwnerInput::default() }).is_err(), "someone has to have told it");
    let by_name = add(OwnerInput { kind: "anecdote".into(), teller_name: Some("Komşu".into()), body: Some("Bahçede gördüm.".into()), ..OwnerInput::default() }).unwrap();
    assert_eq!(by_name.teller_name.as_deref(), Some("Komşu"));
    let person = add(OwnerInput { kind: "person".into(), person_id: Some(mert.clone()), rol: Some("ust".into()), yakinlik: Some("yakin".into()), ..OwnerInput::default() }).unwrap();
    assert_eq!((person.rol.as_deref(), person.speaker.as_deref()), (Some("ust"), None));
    let lived = add(OwnerInput { kind: "experience".into(), title: Some("Bayram".into()), summary: Some("Herkes toplandı.".into()), ..OwnerInput::default() }).unwrap();
    assert_eq!((lived.occurred_on.as_deref(), lived.summary.as_deref()), (Some("2026-12-01"), Some("Herkes toplandı.")));
    let renamed = owner_update(&conn, &lived.key, &Change { title: Some("Kurban Bayramı".into()), summary: Some("Herkes geldi.".into()), ..Change::default() }, 4).unwrap();
    assert_eq!((renamed.title.as_deref(), renamed.summary.as_deref()), (Some("Kurban Bayramı"), Some("Herkes geldi.")));
    let moved = owner_update(&conn, &letter.key, &Change { category: Some("gorus".into()), ..Change::default() }, 5).unwrap();
    assert_eq!(moved.category.as_deref(), Some("gorus"));
    assert!(add(OwnerInput { kind: "dream".into(), ..OwnerInput::default() }).is_err());
    assert!(add(OwnerInput { kind: "writing".into(), category: Some("roman".into()), body: Some("x".into()), ..OwnerInput::default() }).is_err());
}

#[test]
fn where_a_record_came_from_is_read_from_the_caller() {
    let data = crate::testing::temp_data("post-origin");
    let conn = data.conn().unwrap();
    let session = store::create_session(&conn, "x", 1).unwrap().id;
    chat_turn(&conn, &session, "a", "b", 2);
    let chat = Caller::Chat(session.clone());
    let made = Origin::of(&conn, &chat, &viewer(Some("Ayşe"))).unwrap();
    assert_eq!((made.session.as_deref(), made.message_seq, made.source, made.actor.as_str()), (Some(session.as_str()), Some(1), "chat", "clone"));
    let helper = Origin::of(&conn, &Caller::Agent(session.clone(), "r1".into()), &viewer(None)).unwrap();
    assert_eq!(helper.actor, "subagent:r1");
    let reach = Origin::of(&conn, &Caller::Agent(session.clone(), crate::agent::conversation::REACH_LANE.into()), &viewer(None)).unwrap();
    assert_eq!(reach.actor, "proactive");
    let api = Origin::of(&conn, &Caller::Api(crate::agent::SpeakerCell::new(None, false)), &viewer(None)).unwrap();
    assert_eq!((api.source, api.session), ("api", None));
    let mcp = Origin::of(&conn, &Caller::Mcp(crate::agent::SpeakerCell::new(None, false)), &viewer(None)).unwrap();
    assert_eq!(mcp.source, "mcp");
}

#[test]
fn recent_experiences_reach_the_prompt_only_for_whom_they_belong() {
    let data = crate::testing::temp_data("post-digest");
    let conn = data.conn().unwrap();
    let mine = store::create_session(&conn, "Benim", 1).unwrap().id;
    let hers = store::create_session(&conn, "Onun", 2).unwrap().id;
    chat_turn(&conn, &mine, "a", "b", 3);
    chat_turn(&conn, &hers, "c", "d", 4);
    crate::agent::set_session_speaker(&conn, &hers, Some("Ayşe"), true, 5).unwrap();
    capture::set_summary(&conn, &mine, "Sahiple konuştum.", 2, 6).unwrap();
    capture::set_summary(&conn, &hers, "Ayşe ile konuştum.", 2, 7).unwrap();
    let owner = crate::agent::digest(&conn, &viewer(None)).unwrap();
    assert!(owner.contains("Sahiple") && owner.contains("Ayşe ile"), "the owner's chat remembers the talk with Ayşe too: {owner}");
    let ayse = crate::agent::digest(&conn, &Viewer { session: Some(mine.clone()), ..viewer(Some("Ayşe")) }).unwrap();
    assert!(ayse.contains("Ayşe ile") && !ayse.contains("Sahiple"), "the current conversation isn't repeated back: {ayse}");
    assert!(crate::agent::digest(&conn, &specter(None)).unwrap().is_empty());
    let artifacts = crate::agent::artifacts::create(&conn, &crate::agent::Author { source: crate::agent::Source::Chat, session: Some(hers.clone()), speaker: Some("Ayşe".into()) }, &crate::agent::artifacts::NewArtifact { kind: "document", language: None, title: "Mektup", content: "Sevgili Ayşe" }, None, 8).unwrap();
    crate::agent::set_session_speaker(&conn, &hers, Some("Ayşe Kaya"), true, 9).unwrap();
    let writing = all(&conn, Kind::Writing).unwrap().into_iter().find(|w| w.artifact_id.as_deref() == Some(artifacts.id.as_str())).unwrap();
    assert_eq!(writing.speaker.as_deref(), Some("Ayşe Kaya"), "a piece follows its conversation's person");
}

#[test]
fn what_the_clone_kept_in_a_turn_that_is_taken_back_goes_with_it() {
    let data = crate::testing::temp_data("post-taken-back");
    let conn = data.conn().unwrap();
    let session = store::create_session(&conn, "Seramik", 1).unwrap().id;
    let first = chat_turn(&conn, &session, "Seramiğe başladım", "Ne güzel", 1) - 1;
    let second = chat_turn(&conn, &session, "Salı akşamları gidiyorum", "Harika", 2) - 1;
    let at = |seq: i64, speaker: Option<&str>| Origin { message_seq: Some(seq), ..origin(speaker, Some(&session)) };
    let early = save_memory(&conn, &at(first, None), "Seramiğe başladım.", &day("2026-12"), 3).unwrap();
    let late = save_note(&conn, &at(second, None), Some("Kurs"), "Salı akşamları seramik.", 4).unwrap();
    let edited = save_memory(&conn, &at(second, None), "Kursta Ayşe ile tanıştım.", &day("2026-12"), 5).unwrap();
    owner_update(&conn, &edited.key, &Change { body: Some("Kursta Ayşe ile tanıştım, o da başlamış.".into()), ..Change::default() }, 6).unwrap();
    let elsewhere = save_memory(&conn, &origin(None, None), "Bir başka gün.", &day("2026-11"), 7).unwrap();
    store::delete_from(&conn, &session, second).unwrap();
    crate::agent::invalidate_summary(&conn, &session, second).unwrap();
    assert!(get(&conn, &late.key).unwrap().is_none(), "a rewind takes back what the clone kept in that turn");
    assert!(get(&conn, &early.key).unwrap().is_some(), "an earlier turn that still stands keeps its records");
    assert!(get(&conn, &edited.key).unwrap().is_some(), "an owner's edit is never taken back");
    assert!(get(&conn, &elsewhere.key).unwrap().is_some());
    assert!(forgotten(&conn, 0, 10).unwrap().0.iter().any(|f| f.record_key == late.key && f.actor == "rewind"), "the forgotten list says it was taken back");
    store::delete_from(&conn, &session, first + 1).unwrap();
    crate::agent::invalidate_summary(&conn, &session, first + 1).unwrap();
    assert!(get(&conn, &early.key).unwrap().is_none(), "retrying a reply takes back what that reply kept");
}

#[test]
fn a_collective_caller_is_kept_under_their_name_and_seen_by_their_engram_id() {
    let data = crate::testing::temp_data("post-caller-name");
    let conn = data.conn().unwrap();
    let caller = "4d48d8627cc947af98846163ca2eb276";
    let session = store::create_session(&conn, "Ege Dogan Dursun", 1_700_000_000_000).unwrap().id;
    let user = store::insert_message(&conn, store::NewMessage { session_id: &session, role: "user", content: &serde_json::json!({ "text": "Merhaba Deniz Hanım", "origin": { "kind": "collective", "from": caller, "name": "Ege Dogan Dursun" } }), status: "done", parent_session: None, model: None, provider: None, now: 1_700_000_000_000 }).unwrap();
    assert_eq!(user.seq, 1);
    let reply = store::insert_message(&conn, store::NewMessage { session_id: &session, role: "assistant", content: &serde_json::json!({ "blocks": [] }), status: "streaming", parent_session: None, model: None, provider: None, now: 1_700_000_000_001 }).unwrap();
    store::finish_message(&conn, &reply.id, store::Finish { content: &serde_json::json!({ "blocks": [{ "type": "text", "text": "Selam Ege" }] }), status: "done", error: None, engine_session: None, usage: None, now: 1_700_000_000_002 }).unwrap();
    crate::agent::set_session_speaker(&conn, &session, Some(caller), true, 2).unwrap();
    assert_eq!(crate::agent::speaker_name(&conn, caller), "Ege Dogan Dursun");
    assert_eq!(crate::agent::speaker_name(&conn, "Ayşe"), "Ayşe", "a name stays a name");
    assert_eq!(crate::agent::speaker_name(&conn, &"b".repeat(32)), "b".repeat(32), "an id nobody named stays as it is for the interface to label");
    let id = capture::capture(&conn, &session, 3).unwrap().unwrap();
    let lived = get(&conn, &format!("experience:{id}")).unwrap().unwrap();
    assert_eq!((lived.speaker.as_deref(), lived.speaker_key.as_deref()), (Some("Ege Dogan Dursun"), Some(caller)));
    assert!(capture::transcript(&conn, &id).unwrap().contains("Ege Dogan Dursun: Merhaba"), "the caller's lines carry their name");
    assert!(!capture::transcript(&conn, &id).unwrap().contains(caller));
    assert!(lived.visible_to(&specter(Some(caller))), "the caller still reaches it by their engram id");
    assert!(lived.visible_to(&viewer(Some("Ege Dogan Dursun"))), "a chat in the app knows it, whoever it is with");
    assert!(!lived.visible_to(&specter(Some("Ege Dogan Dursun"))), "but inside the Collective typing their name is not being them");
    assert!(lived.visible_to(&viewer(None)), "the owner's own chat knows what the clone lived with a Collective caller");
    assert!(!lived.visible_to(&specter(Some(&"c".repeat(32)))), "another caller's Specter conversation never sees it");
    let viewer = Viewer { speaker: Some(caller.into()), specters: Some(vec!["legacy".into()]), ..Viewer::default() };
    let kept = save_memory(&conn, &Origin::raw(&conn, Some(session.clone()), None, viewer.speaker.clone(), "collective", "clone"), "Ege bir teklif hazırlıyor.", &day("2026-12-17"), 4).unwrap();
    assert_eq!((kept.speaker.as_deref(), kept.speaker_key.as_deref()), (Some("Ege Dogan Dursun"), Some(caller)));
    assert!(kept.visible_to(&viewer));
}

#[test]
fn an_older_profile_gets_its_callers_names_back() {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    conn.pragma_update(None, "foreign_keys", "ON").unwrap();
    let before: Vec<(i64, &str)> = crate::db::migrations().iter().copied().filter(|m| m.0 < 52).collect();
    crate::db::migrate(&conn, &before).unwrap();
    let caller = "4d48d8627cc947af98846163ca2eb276";
    let session = store::create_session(&conn, "Ege Dogan Dursun", 1).unwrap().id;
    store::insert_message(&conn, store::NewMessage { session_id: &session, role: "user", content: &serde_json::json!({ "text": "Merhaba", "origin": { "kind": "collective", "from": caller, "name": "Ege Dogan Dursun" } }), status: "done", parent_session: None, model: None, provider: None, now: 2 }).unwrap();
    conn.execute(
        "INSERT INTO post_experiences (id, occurred_on, start_time, title, summary, session_id, speaker, speaker_key, source, actor, created_at, updated_at) VALUES (?1, '2026-12-17', '00:40', 'Ege Dogan Dursun', ?2, ?3, ?4, ?4, 'collective', 'auto', 3, 3)",
        rusqlite::params!["e".repeat(32), format!("Konuştuğum kişi:\n- Ege (ID: {caller}). Bana Deniz Hanım diyor."), session, caller],
    )
    .unwrap();
    conn.execute("INSERT INTO post_experience_segments (experience_id, seq, at_ms, is_self, label, text) VALUES (?1, 1, 2, 0, ?2, 'Merhaba')", rusqlite::params!["e".repeat(32), caller]).unwrap();
    conn.execute(
        "INSERT INTO post_memories (id, date_spec, date_from, date_to, body, word_count, speaker, speaker_key, source, actor, created_at, updated_at) VALUES (?1, '2026', '2026-01-01', '2026-12-31', 'Bilinmeyen biri', 2, ?2, ?2, 'collective', 'clone', 1, 1)",
        rusqlite::params!["f".repeat(32), "c".repeat(32)],
    )
    .unwrap();
    crate::db::migrate(&conn, crate::db::migrations()).unwrap();
    let (speaker, key, summary): (String, String, String) = conn.query_row("SELECT speaker, speaker_key, summary FROM post_experiences", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap();
    assert_eq!((speaker.as_str(), key.as_str()), ("Ege Dogan Dursun", caller));
    assert!(summary.contains("Ege Dogan Dursun") && !summary.contains(caller), "{summary}");
    let label: String = conn.query_row("SELECT label FROM post_experience_segments", [], |r| r.get(0)).unwrap();
    assert_eq!(label, "Ege Dogan Dursun");
    let unknown: String = conn.query_row("SELECT speaker FROM post_memories", [], |r| r.get(0)).unwrap();
    assert_eq!(unknown, "c".repeat(32), "an id nobody named is left for the interface to label");
}
