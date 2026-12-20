use super::*;
use serde_json::json;
use crate::agent::{store_note, Author, Source};

fn author(speaker: Option<&str>, session: Option<&str>) -> Author {
    Author { source: Source::Chat, session: session.map(str::to_string), speaker: speaker.map(str::to_string) }
}

#[test]
fn engrave_sorts_old_notes_pieces_and_people_with_what_the_model_answers() {
    let data = crate::testing::temp_data("engrave-sort");
    let conn = data.conn().unwrap();
    let session = crate::chat::store::create_session(&conn, "Ayşe", 1).unwrap().id;
    let mert = crate::people::create(&conn, &crate::people::PersonInput { name: "Mert".into(), relation: Some("yeğenim".into()), ..Default::default() }, "manual", 1).unwrap();
    let event = store_note(&conn, &author(Some("Ayşe"), Some(&session)), "Ayşe'nin kızı Ankara'da tıp kazandı.", 1_760_000_000_000).unwrap();
    let about = store_note(&conn, &author(Some("Ayşe"), None), "Mert artık Ayşe'nin damadı.", 11).unwrap();
    let stranger = store_note(&conn, &author(None, None), "Yeni komşu Deniz Hanım öğretmen.", 12).unwrap();
    let rule = store_note(&conn, &author(None, None), "Kahve her zaman şekersiz.", 13).unwrap();
    let skipped = store_note(&conn, &author(None, None), "Ne olduğu belirsiz.", 14).unwrap();
    let piece = crate::agent::artifacts::create(&conn, &author(None, Some(&session)), &crate::agent::artifacts::NewArtifact { kind: "document", language: None, title: "Torunuma", content: "Sevgili torunum, seni çok özledim." }, None, 15).unwrap();
    let batch = pending(&conn, true).unwrap();
    assert_eq!((batch.notes.len(), batch.pieces.len(), batch.people.len()), (5, 1, 1));
    assert!(!batch.is_empty() && Batch::default().is_empty());
    assert!(pending(&conn, false).unwrap().people.is_empty(), "with People off nobody is sorted");
    let prompt = task(&batch, crate::i18n::Lang::En);
    assert!(prompt.contains("- n1: (") && prompt.contains("Ayşe") && prompt.contains("- w1: «Torunuma» Sevgili torunum") && prompt.contains("- p1: Mert — yeğenim"), "{prompt}");
    let refs: Vec<String> = batch.notes.iter().map(|n| n.id.clone()).collect();
    let r = |id: &str| format!("n{}", refs.iter().position(|x| x == id).unwrap() + 1);
    let answer = format!(
        "Elbette:\n{}\nbitti",
        json!({
            "notes": [
                { "ref": r(&event.id), "kind": "memory", "when": "2025-10" },
                { "ref": r(&about.id), "kind": "person", "name": "mert", "relation": "Ayşe'nin damadı", "rol": "esit", "yakinlik": "yakin" },
                { "ref": r(&stranger.id), "kind": "person", "name": "Deniz Hanım", "rol": "kral" },
                { "ref": r(&rule.id), "kind": "note", "title": "Kahve" },
                { "ref": r(&skipped.id), "kind": "rüya" },
                { "ref": "n99", "kind": "memory" }
            ],
            "pieces": [{ "ref": "w1", "category": "mektup" }, { "ref": "w2", "category": "eser" }],
            "people": [{ "ref": "p1", "rol": "alt", "yakinlik": "yakin" }]
        })
    );
    let sorted = apply(&conn, &batch, &answer, Some("1950-01-01"), 20).unwrap();
    assert_eq!(sorted, Sorted { notes: 4, pieces: 1, people: 1 });
    let left: Vec<String> = crate::agent::all(&conn, &[AgentKind::Note]).unwrap().into_iter().map(|n| n.id).collect();
    assert_eq!(left, vec![skipped.id.clone()], "a note the model couldn't place stays where it was");
    let memory = crate::post::all(&conn, crate::post::Kind::Memory).unwrap();
    assert_eq!((memory[0].date_spec.as_deref(), memory[0].speaker.as_deref(), memory[0].session_id.as_deref(), memory[0].actor.as_str(), memory[0].created_at), (Some("2025-10"), Some("Ayşe"), Some(session.as_str()), "engrave", 1_760_000_000_000), "where a note came from moves with it");
    let people = crate::post::all(&conn, crate::post::Kind::Person).unwrap();
    let over = people.iter().find(|p| p.person_id.as_deref() == Some(mert.as_str())).unwrap();
    assert_eq!((over.relation.as_deref(), over.rol.as_deref(), over.speaker.as_deref()), (Some("Ayşe'nin damadı"), Some("esit"), Some("Ayşe")));
    let new = people.iter().find(|p| p.person_id.is_none()).unwrap();
    assert_eq!((new.name.as_deref(), new.rol.as_deref()), (Some("Deniz Hanım"), None), "an invalid rol is dropped, not guessed");
    let note = crate::post::all(&conn, crate::post::Kind::Writing).unwrap().into_iter().find(|w| w.artifact_id.is_none()).unwrap();
    assert_eq!((note.title.as_deref(), note.category.as_deref()), (Some("Kahve"), Some("not")));
    let letter = crate::post::all(&conn, crate::post::Kind::Writing).unwrap().into_iter().find(|w| w.artifact_id.as_deref() == Some(piece.id.as_str())).unwrap();
    assert_eq!(letter.category.as_deref(), Some("mektup"));
    let axes = crate::people::get(&conn, &mert).unwrap().unwrap();
    assert_eq!((axes.rol.as_deref(), axes.yakinlik.as_deref(), axes.relation.as_deref()), (Some("alt"), Some("yakin"), Some("yeğenim")), "Engrave fills the engram person's axes and nothing else");
    assert!(!crate::people::fill_axes(&conn, &mert, Some("ust"), None, 21).unwrap(), "what is set is never overwritten by Engrave");
    assert_eq!(apply(&conn, &pending(&conn, true).unwrap(), "no json here", None, 22).unwrap(), Sorted::default());
    let again = pending(&conn, true).unwrap();
    assert_eq!((again.notes.len(), again.pieces.len(), again.people.len()), (1, 0, 0));
}
