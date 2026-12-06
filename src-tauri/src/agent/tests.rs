use std::sync::Arc;

use serde_json::json;

use super::*;
use crate::chat::store;

fn temp_data(tag: &str) -> Arc<UserData> {
    let root = std::env::temp_dir().join(format!("bs-agent-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let profile = "0123456789abcdef0123456789abcdef";
    Arc::new(UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap())
}

fn author(session: Option<&str>, speaker: Option<&str>) -> Author {
    Author { source: Source::Chat, session: session.map(str::to_string), speaker: speaker.map(str::to_string) }
}

fn viewer(speaker: Option<&str>) -> Viewer {
    Viewer { session: None, speaker: speaker.map(str::to_string) }
}

fn turn(conn: &Connection, session: &str, text: &str, reply: &str, at: i64) -> i64 {
    store::insert_message(conn, store::NewMessage { session_id: session, role: "user", content: &json!({ "text": text }), status: "done", parent_session: None, model: None, provider: None, now: at }).unwrap();
    let assistant = store::insert_message(conn, store::NewMessage { session_id: session, role: "assistant", content: &json!({ "blocks": [] }), status: "streaming", parent_session: None, model: None, provider: None, now: at }).unwrap();
    let content = json!({ "blocks": [{ "type": "text", "text": reply }] });
    store::finish_message(conn, &assistant.id, store::Finish { content: &content, status: "done", error: None, engine_session: None, usage: None, now: at }).unwrap();
    assistant.seq
}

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
    assert!(get(&conn, &viewer(None), &open.id).unwrap().is_none(), "a stranger can't see Ayşe's memories");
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
    let input = |text: &'static str, seq: i64| SummaryInput { session: id, content: text, message_count: 2, covered_seq: seq, started_at: 1, last_message_at: 5 };
    let first = save_summary(&conn, &input("İlk özet.", 2), 10).unwrap();
    let second = save_summary(&conn, &input("Yeni özet.", 4), 20).unwrap();
    assert_eq!(first.id, second.id, "a newer summary replaces the old one");
    assert_eq!(all(&conn, &[Kind::Summary]).unwrap().len(), 1);
    assert_eq!(second.content, "Yeni özet.");
    assert!(update_note(&conn, &viewer(None), &second.id, "değiştir", 30).is_err(), "summaries are read-only");
    assert!(delete_note(&conn, &viewer(None), &second.id).is_err(), "summaries can't be deleted by tools");
    let note = store_note(&conn, &author(None, None), "Not.", 31).unwrap();
    assert_eq!(update_note(&conn, &viewer(None), &note.id, "Güncel not.", 32).unwrap().content, "Güncel not.");
    assert!(update_note(&conn, &viewer(Some("Başkası")), &note.id, "x", 33).is_ok(), "anonymous notes stay editable by anyone");
    delete_note(&conn, &viewer(None), &note.id).unwrap();
    assert!(get_any(&conn, &note.id).unwrap().is_none());
    assert!(store_note(&conn, &author(None, None), &"a".repeat(MAX_NOTE + 1), 40).is_err());
    assert!(store_note(&conn, &author(None, None), "   ", 40).is_err());
}

#[test]
fn deleting_a_conversation_takes_its_summary_and_files_but_keeps_saved_memories() {
    let data = temp_data("delete");
    let conn = data.conn().unwrap();
    let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
    let staging = std::env::temp_dir().join(format!("bs-agent-staged-{}.txt", std::process::id()));
    std::fs::write(&staging, "Kira sözleşmesi metni").unwrap();
    let id = store::new_id();
    let doc = promote(&data, &conn, &session, &Staged { id: &id, kind: Kind::Document, name: "kira.txt", mime: "text/plain", bytes: 21, chars: 21, path: &staging }, 2).unwrap();
    let file = file_path(&data, &doc).unwrap();
    assert!(file.is_file() && !staging.exists(), "the file moves into agent memory when the message is sent");
    assert_eq!(document_text(&data, &doc).unwrap(), "Kira sözleşmesi metni");
    let note = store_note(&conn, &author(Some(&session), None), "Kirayı ayın beşinde ödüyor.", 3).unwrap();
    assert_eq!(note.session_id.as_deref(), Some(session.as_str()));
    save_summary(&conn, &SummaryInput { session: &session, content: "Özet.", message_count: 2, covered_seq: 2, started_at: 1, last_message_at: 3 }, 4).unwrap();

    delete_for_session(&data, &conn, &session).unwrap();
    store::delete_session(&conn, &session).unwrap();
    assert!(!file.exists());
    assert!(get_any(&conn, &doc.id).unwrap().is_none() && summary_of(&conn, &session).unwrap().is_none());
    let kept = get_any(&conn, &note.id).unwrap().expect("saved memories outlive the conversation");
    assert_eq!(kept.session_id, None);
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
    save_summary(&conn, &SummaryInput { session: &session, content: "Özet.", message_count: 10, covered_seq: last, started_at: 1, last_message_at: 20 }, 21).unwrap();
    assert!(!summary::due_after_turn(&conn, &session, 5).unwrap(), "a summary resets the count");
    assert!(summary::idle_sessions(&conn, 1_000, 10).unwrap().is_empty(), "nothing new since the summary");
    turn(&conn, &session, "yeni", "yeni cevap", 30);
    assert_eq!(summary::idle_sessions(&conn, 29, 10).unwrap(), Vec::<String>::new(), "still active within the idle window");
    assert_eq!(summary::idle_sessions(&conn, 30, 10).unwrap(), vec![session.clone()], "quiet with unsummarized replies");
    invalidate_summary(&conn, &session).unwrap();
    assert_eq!(summary::finished_cycles(&conn, &session, summary_of(&conn, &session).unwrap().unwrap().covered_seq).unwrap(), 6, "a regenerated reply makes the whole conversation count again");

    let transcript = summary::transcript(&conn, &session, "Deniz").unwrap().unwrap();
    assert!(transcript.text.contains("Deniz: yeni cevap") && transcript.text.contains("soru 0"));
    assert_eq!(transcript.message_count, 12);
    assert_eq!(summary::clean("```\n# Başlık\nBugün Ayşe ile konuştum.\n```").as_deref(), Some("Bugün Ayşe ile konuştum."));
    assert_eq!(summary::clean("   "), None);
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
}
