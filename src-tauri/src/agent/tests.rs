use std::sync::Arc;

use serde_json::json;

use super::*;
use crate::chat::store;

fn temp_data(tag: &str) -> crate::testing::TempData {
    crate::testing::temp_data(tag)
}

fn author(session: Option<&str>, speaker: Option<&str>) -> Author {
    Author { source: Source::Chat, session: session.map(str::to_string), speaker: speaker.map(str::to_string) }
}

fn viewer(speaker: Option<&str>) -> Viewer {
    Viewer { session: None, speaker: speaker.map(str::to_string), present: false, replies: false , works: false, own_conversation: false, specters: None }
}

fn turn(conn: &Connection, session: &str, text: &str, reply: &str, at: i64) -> i64 {
    store::insert_message(conn, store::NewMessage { session_id: session, role: "user", content: &json!({ "text": text }), status: "done", parent_session: None, model: None, provider: None, now: at }).unwrap();
    let assistant = store::insert_message(conn, store::NewMessage { session_id: session, role: "assistant", content: &json!({ "blocks": [] }), status: "streaming", parent_session: None, model: None, provider: None, now: at }).unwrap();
    let content = json!({ "blocks": [{ "type": "text", "text": reply }] });
    store::finish_message(conn, &assistant.id, store::Finish { content: &content, status: "done", error: None, engine_session: None, usage: None, now: at }).unwrap();
    assistant.seq
}

#[test]
fn a_specter_never_sees_what_the_owner_told_the_agent_and_sees_only_its_own_caller() {
    let owner = viewer(None);
    let ayse = viewer(Some("Ayşe"));
    let as_specter = |speaker: Option<&str>| Viewer { specters: Some(vec!["bond".into()]), ..viewer(speaker) };
    assert!(owner.sees_speaker(None) && ayse.sees_speaker(None), "the owner's own words are visible in the owner's chats");
    assert!(!as_specter(None).sees_speaker(None) && !as_specter(Some("Ayşe")).sees_speaker(None), "never inside a Specter");
    assert!(as_specter(Some("Ayşe")).sees_speaker(Some("ayşe")) && !as_specter(Some("Ayşe")).sees_speaker(Some("Cem")));
    let mut args = Vec::new();
    assert_eq!(as_specter(Some("Ayşe")).sql_clause(&mut args), "speaker_key = ?1");
    assert_eq!(as_specter(None).sql_clause(&mut Vec::new()), "0 = 1");
    assert_eq!(as_specter(None).index_filter(), serde_json::json!({ "match_none": {} }));
    assert_eq!(owner.owner_sql_clause(&mut Vec::new()), "speaker_key IS NULL", "what belongs to a person (tasks, triggers) stays with them");
    assert!(owner.sees_speaker(Some("Ayşe")) && ayse.sees_speaker(Some("Cem")), "every chat in the app knows what was said in the others");
    let collective = "ab".repeat(16);
    assert!(owner.sees_speaker(Some(&collective)) && ayse.sees_speaker(Some(&collective)), "outside the Collective the clone also knows what a Collective caller told it");
    assert!(!as_specter(Some("Ayşe")).sees_speaker(Some(&collective)), "but never inside another caller's Specter conversation");
    assert!(viewer(Some(&collective)).sees_speaker(Some(&collective)));
    assert!(!owner.owns_speaker(Some("Ayşe")) && ayse.owns_speaker(Some("ayşe")));
    assert_eq!(owner.sql_clause(&mut Vec::new()), "1 = 1");
    assert_eq!(owner.index_filter(), serde_json::json!({ "match_all": {} }));
}

mod integration {
    use super::*;

    #[test]
    fn memories_tied_to_a_person_stay_with_that_person_and_the_persons_own_choice_wins() {
        let data = temp_data("speaker");
        let conn = data.conn().unwrap();
        let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
        let open = store_note(&conn, &author(Some(&session), None), "Komşunun kedisi Pamuk kayboldu.", 2).unwrap();
        assert!(viewer(None).sees(&open) && viewer(Some("Ayşe")).sees(&open), "anonymous memories are visible to everyone");

        assert_eq!(set_session_speaker(&conn, &session, Some("  Ayşe   Yılmaz "), false, 3).unwrap(), SpeakerChange::Changed);
        let tagged = get_any(&conn, &open.id).unwrap().unwrap();
        assert_eq!(tagged.speaker.as_deref(), Some("Ayşe Yılmaz"), "the session's records move to the person it turned out to be");
        assert!(get(&conn, &viewer(None), &open.id).unwrap().is_some() && get(&conn, &viewer(Some("Cem")), &open.id).unwrap().is_some(), "what Ayşe said is known in every chat in the app");
        assert!(get(&conn, &viewer(Some("AYSE yilmaz")), &open.id).unwrap().is_some(), "names match regardless of case and Turkish letters");

        assert_eq!(set_session_speaker(&conn, &session, Some("Mehmet"), true, 4).unwrap(), SpeakerChange::Changed);
        assert!(set_session_speaker(&conn, &session, Some("Ali"), false, 5).is_err(), "the agent can't overwrite a name the person set");
        assert_eq!(session_speaker(&conn, &session).unwrap(), Some(("Mehmet".to_string(), "user".to_string())));
        assert_eq!(set_session_speaker(&conn, &session, None, true, 6).unwrap(), SpeakerChange::Changed);
        assert_eq!(session_speaker(&conn, &session).unwrap(), None);
        assert!(viewer(None).sees(&get_any(&conn, &open.id).unwrap().unwrap()), "clearing the name makes the session anonymous again");

        let cell = SpeakerCell::new(Some("Zeynep".into()), true);
        assert!(set_caller_speaker(&conn, &Caller::Api(Arc::clone(&cell)), Some("Başkası"), 7).is_err(), "a name given by the API client is fixed for the request");
        let free = SpeakerCell::new(None, false);
        set_caller_speaker(&conn, &Caller::Mcp(Arc::clone(&free)), Some("Deniz"), 7).unwrap();
        assert_eq!(free.get().as_deref(), Some("Deniz"));
    }

    #[test]
    fn summaries_are_one_per_conversation_and_only_saved_memories_can_change() {
        let data = temp_data("summary");
        let conn = data.conn().unwrap();
        let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
        let id = session.as_str();
        turn(&conn, id, "merhaba", "selam", 2);
        assert!(crate::post::capture::set_summary(&conn, id, "İlk özet.", 2, 10).unwrap());
        assert!(crate::post::capture::set_summary(&conn, id, "Yeni özet.", 4, 20).unwrap());
        assert_eq!(crate::post::all(&conn, crate::post::Kind::Experience).unwrap().len(), 1, "a newer summary replaces the old one inside the same experience");
        assert_eq!(crate::post::capture::summary_of(&conn, id).unwrap().as_deref(), Some("Yeni özet."));
        let note = store_note(&conn, &author(None, None), "Not.", 31).unwrap();
        assert_eq!(update_note(&conn, &viewer(None), &note.id, "Güncel not.", 32).unwrap().content, "Güncel not.");
        assert!(update_note(&conn, &viewer(Some("Başkası")), &note.id, "x", 33).is_ok(), "anonymous notes stay editable by anyone");
        delete_note(&conn, &viewer(None), &note.id).unwrap();
        assert!(get_any(&conn, &note.id).unwrap().is_none());
        assert!(store_note(&conn, &author(None, None), &"a".repeat(MAX_NOTE + 1), 40).is_err());
        assert!(store_note(&conn, &author(None, None), "   ", 40).is_err());
    }

    #[test]
    fn deleting_a_conversation_takes_its_summary_but_keeps_what_was_sent_and_saved() {
        let data = temp_data("delete");
        let conn = data.conn().unwrap();
        let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
        let staging = std::env::temp_dir().join(format!("bs-agent-staged-{}.txt", std::process::id()));
        std::fs::write(&staging, "Kira sözleşmesi metni").unwrap();
        let id = store::new_id();
        let doc = promote(&data, &conn, &Owner::session(&conn, &session).unwrap(), &Staged { id: &id, kind: Kind::Document, name: "kira.txt", mime: "text/plain", bytes: 21, chars: 21, path: &staging, original: None }, 2).unwrap();
        let file = file_path(&data, &doc).unwrap();
        assert!(file.is_file() && !staging.exists(), "the file moves into agent memory when the message is sent");
        assert_eq!(document_text(&data, &doc).unwrap(), "Kira sözleşmesi metni");
        let note = store_note(&conn, &author(Some(&session), None), "Kirayı ayın beşinde ödüyor.", 3).unwrap();
        assert_eq!(note.session_id.as_deref(), Some(session.as_str()));
        turn(&conn, &session, "kira", "tamam", 3);
        crate::post::capture::set_summary(&conn, &session, "Özet.", 2, 4).unwrap();

        delete_for_session(&conn, &session).unwrap();
        store::delete_session(&conn, &session).unwrap();
        assert!(crate::post::capture::summary_of(&conn, &session).unwrap().is_none(), "the conversation's experience leaves with it");
        let document = get_any(&conn, &doc.id).unwrap().expect("what people sent stays in the archive when the conversation goes");
        assert!(file.is_file() && document.session_id.is_none());
        let kept = get_any(&conn, &note.id).unwrap().expect("saved memories outlive the conversation");
        assert_eq!(kept.session_id, None);
        claim(&conn, std::slice::from_ref(&doc.id), "Ayşe").unwrap();
        assert_eq!(get_any(&conn, &doc.id).unwrap().unwrap().speaker.as_deref(), Some("Ayşe"), "a file sent before its person was known joins that person");
        claim(&conn, std::slice::from_ref(&doc.id), "Mehmet").unwrap();
        assert_eq!(get_any(&conn, &doc.id).unwrap().unwrap().speaker.as_deref(), Some("Ayşe"), "and nobody else can take it later");
        remove_kinds(&data, &conn, &[Kind::Summary, Kind::Note]).unwrap();
        assert!(get_any(&conn, &note.id).unwrap().is_none() && get_any(&conn, &doc.id).unwrap().is_some() && file.is_file(), "clearing the memory keeps the archive");
        remove_kinds(&data, &conn, &Kind::FILES).unwrap();
        assert!(get_any(&conn, &doc.id).unwrap().is_none() && !file.exists(), "clearing what was sent takes the files too");
    }

    #[test]
    fn summaries_are_due_every_n_finished_replies_and_after_the_conversation_goes_quiet() {
        let data = temp_data("due");
        let conn = data.conn().unwrap();
        let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
        let mut last = 0;
        for i in 0..4 {
            last = turn(&conn, &session, &format!("soru {i}"), &format!("cevap {i}"), 10 + i);
        }
        assert!(!summary::due_after_turn(&conn, &session, 5).unwrap());
        last = turn(&conn, &session, "beşinci", "beşinci cevap", 20).max(last);
        assert!(summary::due_after_turn(&conn, &session, 5).unwrap(), "the fifth finished reply triggers a summary");
        summary::add_part(&conn, &session, 0, last, "İlk beş tur.", 21).unwrap();
        assert!(summary::sync_memory(&conn, &session, true, 21).unwrap());
        assert!(!summary::due_after_turn(&conn, &session, 5).unwrap(), "a piece resets the count");
        assert!(summary::idle_sessions(&conn, 1_000, 10).unwrap().is_empty(), "nothing new since the piece");
        let sixth = turn(&conn, &session, "yeni", "yeni cevap", 30);
        assert_eq!(summary::idle_sessions(&conn, 29, 10).unwrap(), Vec::<String>::new(), "still active within the idle window");
        assert_eq!(summary::idle_sessions(&conn, 30, 10).unwrap(), vec![session.clone()], "quiet with unsummarized replies");
        summary::add_part(&conn, &session, last, sixth, "Altıncı tur.", 31).unwrap();
        summary::sync_memory(&conn, &session, true, 31).unwrap();
        assert_eq!(crate::post::capture::summary_of(&conn, &session).unwrap().unwrap(), "İlk beş tur.\n\nAltıncı tur.", "pieces are appended, never rewritten");
        invalidate_summary(&conn, &session, sixth - 1).unwrap();
        assert_eq!(summary::covered(&conn, &session).unwrap(), last, "a regenerated reply drops only the pieces that covered it");
        assert_eq!(crate::post::capture::summary_of(&conn, &session).unwrap().unwrap(), "İlk beş tur.");

        let transcript = summary::transcript(&conn, &session, "Deniz", 0, i64::MAX).unwrap();
        assert!(transcript.contains("Deniz: yeni cevap") && transcript.contains("soru 0"));
        assert_eq!(summary::clean("```\n# Başlık\nBugün Ayşe ile konuştum.\n```").as_deref(), Some("Bugün Ayşe ile konuştum."));
        assert_eq!(summary::clean("   "), None);
    }

    #[test]
    fn compaction_replaces_the_oldest_part_with_a_summary_and_keeps_the_first_message_and_the_tail() {
        let data = temp_data("compact");
        let conn = data.conn().unwrap();
        let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
        let mut ends = Vec::new();
        for i in 0..20usize {
            ends.push(turn(&conn, &session, &format!("soru {i} {}", "uzun bir kelime ".repeat(100)), &format!("cevap {i} {}", "başka bir cümle ".repeat(100)), 10 + i as i64));
            if (i + 1) % 5 == 0 {
                let from = if i < 5 { 0 } else { ends[i - 5] };
                summary::add_part(&conn, &session, from, ends[i], &format!("parça {}", i / 5), 50).unwrap();
            }
        }
        assert_eq!(summary::plan(&conn, &session, 0, 1_000_000, &Default::default()).unwrap(), None, "far below the window nothing happens");
        let cut = summary::plan(&conn, &session, 0, 5_000, &Default::default()).unwrap().expect("over 80% of the window");
        assert!(ends.contains(&cut) && [ends[4], ends[9]].contains(&cut), "the cut lands on a piece boundary near a third of the middle");
        summary::replace_compact(&conn, &session, cut, "Önceki kısmın anısı.", 60).unwrap();
        let left: Vec<i64> = summary::parts(&conn, &session).unwrap().iter().filter(|p| p.kind == "part").map(|p| p.from_seq).collect();
        assert!(left.iter().all(|from| *from >= cut), "pieces under the summary are gone, later ones stay");
        summary::sync_memory(&conn, &session, true, 60).unwrap();
        assert!(crate::post::capture::summary_of(&conn, &session).unwrap().unwrap().starts_with("Önceki kısmın anısı.\n\nparça"));

        let history = crate::chat::history(&conn, &session, i64::MAX).unwrap();
        assert!(history[0].1.starts_with("soru 0"), "the first message stays verbatim");
        assert_eq!(history[1].0, crate::chat::SUMMARY_ROLE);
        assert!(history[1].1.contains("Önceki kısmın anısı."));
        assert!(history[2].1.starts_with(&format!("soru {}", ends.iter().position(|e| *e == cut).unwrap() + 1)), "the tail resumes right after the cut");
        assert!(history.iter().all(|(_, t)| !t.starts_with("soru 1 ")), "compacted messages are not sent again");
    }

    #[test]
    fn listing_filters_by_kind_and_day_newest_first() {
        let data = temp_data("list");
        let conn = data.conn().unwrap();
        let day = |d: &str| crate::chat::day_bounds(d).unwrap();
        let older = store_note(&conn, &author(None, None), "Eski not.", day("2026-01-10").0 + 1000).unwrap();
        let newer = store_note(&conn, &author(None, None), "Yeni not.", day("2026-03-02").0 + 1000).unwrap();
        let (all_notes, total) = list(&conn, &viewer(None), &Filter { kinds: vec![Kind::Note], limit: 10, ..Default::default() }).unwrap();
        assert_eq!(total, 2);
        assert_eq!(all_notes.iter().map(|r| r.id.clone()).collect::<Vec<_>>(), vec![newer.id.clone(), older.id.clone()]);
        let (march, _) = list(&conn, &viewer(None), &Filter { kinds: vec![Kind::Note], from: Some(day("2026-03-01").0), to: Some(day("2026-03-31").1), limit: 10, ..Default::default() }).unwrap();
        assert_eq!(march.len(), 1);
        assert_eq!(march[0].id, newer.id);
        let (none, total) = list(&conn, &viewer(None), &Filter { kinds: vec![Kind::Summary], limit: 10, ..Default::default() }).unwrap();
        assert!(none.is_empty() && total == 0);
        let alis = store_note(&conn, &author(None, Some("Ali")), "Ali'nin notu.", day("2026-03-03").0).unwrap();
        let (only, total) = list(&conn, &viewer(Some("Ali")), &Filter { kinds: vec![Kind::Note], person: Some("ALİ".into()), limit: 10, ..Default::default() }).unwrap();
        assert_eq!((only.iter().map(|r| r.id.clone()).collect::<Vec<_>>(), total), (vec![alis.id], 1), "only what belongs to that person, whatever the case");
    }

    #[test]
    fn artifacts_are_edited_in_place_versioned_rolled_back_and_private_to_their_person() {
        use super::super::artifacts::{self, NewArtifact};
        let data = temp_data("artifacts");
        let conn = data.conn().unwrap();
        let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
        set_session_speaker(&conn, &session, Some("Ayşe"), true, 1).unwrap();
        let letter = "Sevgili Elif,\n\nBugün bahçede erik ağacı çiçek açtı.\nSeni çok özledim.\n\nAnneannen";
        let author = Author { source: Source::Chat, session: Some(session.clone()), speaker: Some("Ayşe".into()) };
        let made = artifacts::create(&conn, &author, &NewArtifact { kind: "document", language: None, title: "Elif'e mektup", content: letter }, Some(&"m".repeat(32)), 2).unwrap();
        assert_eq!((made.version, made.lines, made.kind.as_str()), (1, 6, "document"));
        assert_eq!(artifacts::content(&conn, &made.id, None).unwrap(), letter, "content survives compression unchanged");
        assert!(artifacts::get(&conn, &viewer(None), &made.id).unwrap().is_some(), "every chat in the app can open Ayşe's piece");
        assert!(artifacts::get(&conn, &crate::agent::Viewer { specters: Some(vec!["bond".into()]), ..viewer(Some(&"cd".repeat(16))) }, &made.id).unwrap().is_none(), "a Collective caller can't");
        let ayse = viewer(Some("ayse"));

        assert!(artifacts::str_replace(&conn, &ayse, &made.id, "kiraz ağacı", "x", None, 3).unwrap_err().to_string().contains("not found"));
        let twice = artifacts::create(&conn, &author, &NewArtifact { kind: "document", language: None, title: "Tekrar", content: "a\nb\na" }, None, 3).unwrap();
        assert!(artifacts::str_replace(&conn, &ayse, &twice.id, "a", "c", None, 3).unwrap_err().to_string().contains("lines 1, 3"), "an ambiguous match names its lines");
        let replaced = artifacts::str_replace(&conn, &ayse, &made.id, "erik ağacı çiçek açtı.", "erik ağacı çiçek açtı,\narılar geldi.", Some(&"n".repeat(32)), 4).unwrap();
        assert_eq!((replaced.artifact.version, replaced.first_line, replaced.last_line), (2, 3, 4));
        let inserted = artifacts::insert(&conn, &ayse, &made.id, 7, "Not: Kediyi besle.", None, 5).unwrap();
        assert_eq!((inserted.first_line, inserted.artifact.lines), (8, 8));
        assert!(artifacts::content(&conn, &made.id, None).unwrap().ends_with("Anneannen\nNot: Kediyi besle."));
        assert!(artifacts::insert(&conn, &ayse, &made.id, 99, "x", None, 5).is_err());
        let at_start = artifacts::insert(&conn, &ayse, &twice.id, 0, "başlık", None, 5).unwrap();
        assert_eq!(artifacts::content(&conn, &at_start.artifact.id, None).unwrap(), "başlık\na\nb\na");

        assert_eq!(artifacts::edit(&conn, &made.id, &artifacts::content(&conn, &made.id, None).unwrap(), 6).unwrap().version, 3, "saving unchanged text makes no version");
        let restored = artifacts::restore(&conn, &made.id, 1, 7).unwrap();
        assert_eq!((restored.version, artifacts::content(&conn, &made.id, None).unwrap()), (4, letter.to_string()), "restoring adds a version with the old text");
        assert_eq!(artifacts::versions(&conn, &made.id).unwrap().iter().map(|v| v.op.as_str()).collect::<Vec<_>>(), vec!["create", "replace", "insert", "restore"]);

        let reverted = artifacts::rollback_messages(&conn, &["n".repeat(32)], 8).unwrap();
        assert_eq!(reverted[0].version, 4, "a regenerated reply takes back only its own versions; later ones stay current");
        assert_eq!(artifacts::versions(&conn, &made.id).unwrap().iter().map(|v| v.version).collect::<Vec<_>>(), vec![1, 3, 4]);
        let gone = artifacts::rollback_messages(&conn, &["m".repeat(32)], 9).unwrap();
        assert_eq!(gone[0].version, 4, "the piece stays while other versions exist");
        let fresh = artifacts::create(&conn, &author, &NewArtifact { kind: "code", language: Some("Python"), title: "Hesap", content: "print(1)" }, Some(&"p".repeat(32)), 10).unwrap();
        assert_eq!(fresh.language.as_deref(), Some("python"));
        artifacts::mirror_all(&data, &conn).unwrap();
        let file = artifacts::file_of(&data, &fresh);
        assert_eq!((file.extension().and_then(|e| e.to_str()), std::fs::read_to_string(&file).unwrap().as_str()), (Some("py"), "print(1)"), "every piece is also a real file in its own format");
        let stray = artifacts::files_dir(&data).join(format!("{}.txt", "f".repeat(32)));
        std::fs::write(&stray, "x").unwrap();
        let removed = artifacts::rollback_messages(&conn, &["p".repeat(32)], 11).unwrap();
        assert_eq!(removed[0].version, 0);
        artifacts::mirror(&data, &conn, &fresh.id).unwrap();
        assert!(!file.exists(), "and goes when the piece goes");
        artifacts::mirror_all(&data, &conn).unwrap();
        assert!(!stray.exists() && artifacts::file_of(&data, &made).is_file(), "files without a piece are swept, the others stay");
        assert!(artifacts::get_any(&conn, &fresh.id).unwrap().is_none(), "a piece created only by the regenerated reply disappears");

        let search = |q: &str| artifacts::list(&conn, None, &artifacts::Filter { query: Some(q.into()), limit: Some(10), ..Default::default() }).unwrap().1;
        assert_eq!((search("ELİF MEKTUP"), search("SEVGİLİ elif"), search("kiraz")), (1, 1, 0), "the library search folds Turkish letters and looks inside the text");
        set_session_speaker(&conn, &session, None, true, 12).unwrap();
        assert!(artifacts::get(&conn, &viewer(None), &made.id).unwrap().is_some(), "clearing the name makes the session's pieces anonymous too");
        assert!(artifacts::create(&conn, &author, &NewArtifact { kind: "poster", language: None, title: "x", content: "" }, None, 13).is_err());
        assert!(artifacts::create(&conn, &author, &NewArtifact { kind: "document", language: None, title: "  ", content: "" }, None, 13).is_err());
    }

    #[test]
    fn the_model_hears_once_that_the_person_edited_what_it_wrote() {
        use super::super::artifacts::{self, NewArtifact};
        let data = temp_data("artifact-edits");
        let conn = data.conn().unwrap();
        let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
        let reply = |now: i64| store::insert_message(&conn, store::NewMessage { session_id: &session, role: "assistant", content: &serde_json::json!({ "blocks": [] }), status: "done", parent_session: None, model: None, provider: None, now }).unwrap();
        let author = Author { source: Source::Chat, session: Some(session.clone()), speaker: None };
        let made = artifacts::create(&conn, &author, &NewArtifact { kind: "document", language: None, title: "Liste", content: "a\nb" }, None, 10).unwrap();
        reply(20);
        assert!(artifacts::edited_by_person(&conn, &session).unwrap().is_empty(), "its own writing needs no notice");
        artifacts::edit(&conn, &made.id, "a\nb\nc", 30).unwrap();
        assert_eq!(artifacts::edited_by_person(&conn, &session).unwrap(), vec![(made.id.clone(), "Liste".to_string())]);
        reply(40);
        assert!(artifacts::edited_by_person(&conn, &session).unwrap().is_empty(), "the notice is given once");
    }

    #[test]
    fn tasks_stay_open_across_conversations_privately_and_keep_their_history() {
        use super::super::tasks::{self, Change, Filter, NewTask};
        let data = temp_data("tasks");
        let conn = data.conn().unwrap();
        let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
        set_session_speaker(&conn, &session, Some("Ayşe"), true, 1).unwrap();
        let author = Author { source: Source::Chat, session: Some(session.clone()), speaker: Some("Ayşe".into()) };
        let task = tasks::create(&conn, &author, &NewTask { title: "Torunun doğum günü hediyesini bul", details: "", due: Some("2026-12-20"), status: None }, 2).unwrap();
        assert!(tasks::create(&conn, &author, &NewTask { title: "x", details: "", due: Some("yarın"), status: None }, 2).is_err());
        let ayse = viewer(Some("ayse"));
        assert!(tasks::digest(&conn, &ayse).unwrap().contains("hediyesini bul"));
        assert!(tasks::digest(&conn, &viewer(None)).unwrap().is_empty(), "a stranger doesn't see Ayşe's tasks");
        tasks::update(&conn, Some(&ayse), &task.id, &Change { status: Some("in_progress"), note: Some("Kitapçıya baktım"), ..Default::default() }, 3).unwrap();
        tasks::update(&conn, Some(&ayse), &task.id, &Change { status: Some("done"), note: Some("Aldım"), ..Default::default() }, 4).unwrap();
        assert_eq!(tasks::notes(&conn, &task.id).unwrap().iter().map(|n| n.text.as_str()).collect::<Vec<_>>(), vec!["Kitapçıya baktım", "Aldım"]);
        assert!(tasks::digest(&conn, &ayse).unwrap().is_empty(), "a finished task leaves the prompt");
        assert_eq!(tasks::list(&conn, None, &Filter { statuses: vec!["done".into()], query: Some("HEDİYE".into()), limit: None }).unwrap().len(), 1);
    }

    #[test]
    fn triggers_compute_their_next_run_and_are_found_by_their_secret() {
        use super::super::triggers::{self, NewTrigger};
        let data = temp_data("triggers");
        let conn = data.conn().unwrap();
        let now = crate::commands::now_ms();
        let cron = triggers::create(&conn, &NewTrigger { name: "Sabah özeti", kind: "cron", spec: serde_json::json!({ "cron": "0 9 * * *" }), prompt: "Günün planını hazırla", speaker: None }, now).unwrap();
        assert!(cron.next_run_at.unwrap() > now);
        assert!(triggers::create(&conn, &NewTrigger { name: "Geçmiş", kind: "at", spec: serde_json::json!({ "at": "2020-01-01 10:00" }), prompt: "x", speaker: None }, now).is_err());
        let hook = triggers::create(&conn, &NewTrigger { name: "Kapı zili", kind: "webhook", spec: serde_json::json!({}), prompt: "Kim geldi bak", speaker: None }, now).unwrap();
        assert_eq!(hook.token.len(), 64);
        assert_eq!(triggers::by_token(&conn, &hook.token).unwrap().unwrap().id, hook.id);
        assert!(triggers::by_token(&conn, &cron.token).unwrap().is_none(), "only webhook triggers answer to an address");
        let off = triggers::set_enabled(&conn, &cron.id, false, now).unwrap();
        assert!(!off.enabled && off.next_run_at.is_none());
        assert_eq!(triggers::count(&conn).unwrap().0, 1);
    }

    #[test]
    fn after_a_silence_the_next_turn_starts_from_the_saved_history() {
        let data = temp_data("silence");
        let conn = data.conn().unwrap();
        let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
        let reply = |text: &str, content: serde_json::Value, engine: &str, at: i64| {
            store::insert_message(&conn, store::NewMessage { session_id: &session, role: "user", content: &json!({ "text": text }), status: "done", parent_session: None, model: None, provider: None, now: at }).unwrap();
            let m = store::insert_message(&conn, store::NewMessage { session_id: &session, role: "assistant", content: &json!({ "blocks": [] }), status: "streaming", parent_session: None, model: None, provider: Some("claude"), now: at }).unwrap();
            store::finish_message(&conn, &m.id, store::Finish { content: &content, status: "done", error: None, engine_session: Some(engine), usage: None, now: at }).unwrap();
        };
        reply("Merhaba", json!({ "blocks": [{ "type": "text", "text": "Selam." }] }), "engine-1", 2);
        assert_eq!(store::resumable_session(&conn, &session, "claude", None).unwrap().as_deref(), Some("engine-1"));
        reply("Buna cevap verme.", json!({ "blocks": [], "silent": true }), "engine-2", 3);
        assert_eq!(store::resumable_session(&conn, &session, "claude", None).unwrap(), None, "words written before going silent stay out of the next turn");
        let history = crate::chat::history(&conn, &session, i64::MAX).unwrap();
        assert_eq!(history.last().map(|(_, t)| t.as_str()), Some(crate::t!("ai.chat.silent").as_str()));
    }
}

#[test]
fn stored_files_never_leave_their_folder_whatever_name_a_record_carries() {
    let root = std::path::Path::new("/veri/memory");
    assert_eq!(stored_file(root, "abc.file.pdf"), root.join("abc.file.pdf"));
    for evil in ["../../.ssh/id_rsa", "/etc/passwd", "..", ".", "a/b.txt", "", "a\\..\\..\\b"] {
        let path = stored_file(root, evil);
        assert!(path.starts_with(root) && path.components().count() == root.components().count() + 1, "{evil} -> {}", path.display());
    }
}

mod records {
    use super::*;

    mod integration {
    use super::*;

    fn stage(data: &UserData, id: &str, name: &str, kind: Kind, body: &[u8]) -> std::path::PathBuf {
        let staging = crate::chat::chat_dir(data).join("staging-test");
        std::fs::create_dir_all(&staging).unwrap();
        let path = staging.join(format!("{id}.file.{}", crate::chat::files::extension(name)));
        std::fs::write(&path, body).unwrap();
        let _ = kind;
        path
    }

    #[test]
    fn kept_files_are_listed_browsed_heard_and_removed_with_their_files() {
        let data = temp_data("records");
        let conn = data.conn().unwrap();
        let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
        set_session_speaker(&conn, &session, Some("Deniz"), true, 2).unwrap();
        let owner = Owner::session(&conn, &session).unwrap();
        let (audio_id, doc_id) = (store::new_id(), store::new_id());
        let audio_path = stage(&data, &audio_id, "ses.m4a", Kind::Audio, b"m4a");
        let audio = promote(&data, &conn, &owner, &Staged { id: &audio_id, kind: Kind::Audio, name: "ses.m4a", mime: "audio/mp4", bytes: 3, chars: 0, path: &audio_path, original: None }, 10).unwrap();
        assert_eq!((audio.speaker.as_deref(), audio.heard.as_deref()), (Some("Deniz"), Some("pending")));
        assert!(file_path(&data, &audio).unwrap().is_file() && !audio_path.exists(), "the staged file moves into memory");
        assert_eq!(promote(&data, &conn, &owner, &Staged { id: &audio_id, kind: Kind::Audio, name: "x", mime: "x", bytes: 0, chars: 0, path: &audio_path, original: None }, 11).unwrap().id, audio_id, "promoting twice keeps the first");
        let doc_path = stage(&data, &doc_id, "rapor.txt", Kind::Document, b"Rapor metni");
        let doc = promote(&data, &conn, &Owner { source: Source::Api, session: None, speaker: None }, &Staged { id: &doc_id, kind: Kind::Document, name: "rapor.txt", mime: "text/plain", bytes: 11, chars: 11, path: &doc_path, original: None }, 12).unwrap();
        assert_eq!(document_text(&data, &doc).unwrap(), "Rapor metni");
        assert_eq!(pending_hearing(&conn).unwrap().map(|r| r.id), Some(audio_id.clone()));
        save_hearing(&conn, &audio_id, None, 13).unwrap();
        assert_eq!(get_any(&conn, &audio_id).unwrap().unwrap().heard.as_deref(), Some("failed"));
        assert_eq!(retry_failed_hearing(&conn).unwrap(), 0, "a recording that couldn't be heard is not retried by itself");
        hearing_waits_for_models(&conn, &audio_id, 14).unwrap();
        assert_eq!(retry_failed_hearing(&conn).unwrap(), 1, "one waiting for the models is retried once they are there");
        save_hearing(&conn, &audio_id, Some(("Merhaba dedi", 4_000)), 15).unwrap();
        let heard = get_any(&conn, &audio_id).unwrap().unwrap();
        assert_eq!((heard.content.as_str(), heard.heard.as_deref()), ("Merhaba dedi", Some("ready")));
        assert!(pending_hearing(&conn).unwrap().is_none());
        let deniz = Viewer { speaker: Some("Deniz".into()), ..Viewer::default() };
        let (listed, total) = list(&conn, &deniz, &Filter { kinds: vec![Kind::Audio, Kind::Document], limit: 10, ..Default::default() }).unwrap();
        assert_eq!((listed.len(), total), (2, 2));
        let (dated, _) = list(&conn, &deniz, &Filter { from: Some(11), to: Some(20), session: None, limit: 10, ..Default::default() }).unwrap();
        assert!(dated.iter().all(|r| r.id != audio_id));
        let (in_session, _) = list(&conn, &deniz, &Filter { session: Some(session.clone()), limit: 10, ..Default::default() }).unwrap();
        assert_eq!(in_session.iter().map(|r| r.id.clone()).collect::<Vec<_>>(), vec![audio_id.clone()]);
        let (found, count) = browse(&conn, None, "merhaba", 10, 0).unwrap();
        assert_eq!((found.len(), count), (1, 1));
        assert_eq!(browse(&conn, Some(Kind::Document), "", 10, 0).unwrap().1, 1);
        assert_eq!(by_file(&conn, &doc.file_name.clone().unwrap()).unwrap().map(|r| r.id), Some(doc_id.clone()));
        assert!(edit_any(&conn, &doc_id, "değişti", 16).is_err(), "a document is read-only");
        let note = store_note(&conn, &Author { source: Source::Chat, session: None, speaker: None }, "Not", 17).unwrap();
        assert!(edit_any(&conn, &note.id, "", 18).is_err());
        assert_eq!(edit_any(&conn, &note.id, " Yeni not ", 18).unwrap().content, "Yeni not");
        let stats = stats(&conn).unwrap();
        assert_eq!((stats.notes, stats.documents), (1, 1));
        std::fs::write(dir(&data).join("yetim.file"), b"x").unwrap();
        sweep_orphan_files(&data, &conn).unwrap();
        assert!(!dir(&data).join("yetim.file").exists() && file_path(&data, &doc).unwrap().is_file(), "only files no record owns are swept");
        remove_any(&data, &conn, &doc_id).unwrap();
        assert!(!file_path(&data, &doc).unwrap().exists() && remove_any(&data, &conn, &doc_id).is_err());
        assert_eq!(remove_kinds(&data, &conn, &[Kind::Audio]).unwrap(), 1);
        assert!(!file_path(&data, &heard).unwrap().exists());
        assert_eq!(reset(&data, &conn).unwrap(), 1);
        assert_eq!(stats_of_empty(&conn), 0);
    }

    fn stats_of_empty(conn: &Connection) -> i64 {
        conn.query_row("SELECT COUNT(*) FROM agent_memory", [], |r| r.get(0)).unwrap()
    }
}
}
