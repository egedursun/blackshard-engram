use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use collective_protocol::api::MICRO_PER_CREDIT as C;
use collective_protocol::conversations::Incoming;
use collective_protocol::rooms::{Refusal, Refused, RoomSend, MAX_OTHERS};
use serde_json::{json, Value};

use super::letters::{FileHead, Letter, RoomHead, RoomLine, RoomPerson};
use super::rooms::{self, Adding, Asked, Change, Changed, Heard, Joining, Member, Outcome, Room, Said};
use super::talk::{self, Me};
use super::testkit::{self, Fake};
use super::threads::{self, NewTracked};
use crate::agent::Caller;

fn said(seq: i64, speaker: &str, to: &[&str], text: &str) -> Said {
    Said { seq, speaker: speaker.into(), to: to.iter().map(|s| s.to_string()).collect(), text: text.into(), files: Vec::new(), kind: rooms::SAID.into(), message: None, hidden: false, at: seq }
}

fn member(peer: &str, seen: i64) -> Member {
    Member { peer: peer.into(), conversation: format!("{peer}c"), specters: vec!["expert".into()], names: vec!["Expert".into()], price_micro: 0, joined_at: 0, removed_at: None, seen }
}

#[test]
fn each_person_hears_what_was_said_since_their_last_message_without_their_own_words_or_the_question_they_got() {
    let all = vec![said(1, "me", &["a", "b"], "Soru"), said(2, "a", &[], "A'nın cevabı"), said(3, "b", &[], "B'nin cevabı"), said(4, "me", &["c"], "C'ye soru"), Said { hidden: true, ..said(5, "d", &[], "çıktıktan sonra") }];
    let texts = |m: &Member| rooms::transcript_for(&all, "me", m).into_iter().map(|s| s.text).collect::<Vec<_>>();
    assert_eq!(texts(&member("a", 1)), ["B'nin cevabı", "C'ye soru"], "a got the question itself and never hears its own reply back");
    assert_eq!(texts(&member("b", 1)), ["A'nın cevabı", "C'ye soru"], "the blind turn: b sees a's answer only with the next message");
    assert_eq!(texts(&member("c", 0)), ["Soru", "A'nın cevabı", "B'nin cevabı"], "someone who joins late hears the whole history");
    assert_eq!(texts(&member("c", 4)), Vec::<String>::new());
    assert!(texts(&member("e", 0)).iter().all(|t| t != "çıktıktan sonra"), "what someone wrote after leaving goes to the caller only");
}

#[test]
fn a_transcript_too_big_for_one_letter_goes_in_pieces_that_keep_every_file_once_and_in_order() {
    let file = |n: u8, size: usize| (FileHead { name: format!("f{n}.bin"), mime: "application/octet-stream".into(), size: size as u64, kind: None }, vec![n; size]);
    let room = RoomHead { id: "r".into(), people: vec![RoomPerson { id: "a".into(), name: "Ayşe".into(), specters: vec!["Expert".into()] }], to: vec!["a".into()], said: Vec::new(), own: 1, pieces: Vec::new() };
    let mut head = Letter::text("Soru");
    head.head.files.push(file(0, 100).0);
    head.files.push(file(0, 100).1);
    let transcript = vec![file(1, 3000), file(2, 3000), file(3, 3000), file(4, 10)];
    let small = rooms::split(head.clone(), room.clone(), transcript.clone(), 5000, 10);
    assert_eq!(small.pieces.len(), 2, "what doesn't fit goes on in pieces");
    let mut names: Vec<String> = small.head.head.files.iter().map(|f| f.name.clone()).collect();
    for piece in &small.pieces {
        assert!(piece.files.iter().map(|f| f.len() as u64 + 512).sum::<u64>() <= 5000, "each piece fits");
        names.extend(piece.head.files.iter().map(|f| f.name.clone()));
    }
    assert_eq!(names, ["f0.bin", "f1.bin", "f2.bin", "f3.bin", "f4.bin"], "every file once, in order, so the line indices stay right");
    assert_eq!(small.head.head.room.as_ref().map(|r| r.own), Some(1));
    let roomy = rooms::split(head.clone(), room.clone(), transcript.clone(), 100_000, 10);
    assert!(roomy.pieces.is_empty() && roomy.head.files.len() == 5, "a transcript that fits stays in one letter");
    let counted = rooms::split(head, room, transcript, 100_000, 3);
    assert!(counted.head.files.len() <= 3 && counted.pieces.iter().all(|p| p.files.len() <= 3), "the file count limit splits too");
    let (own, heard) = rooms::own_and_heard(small.head, small.pieces);
    assert_eq!((own.files.len(), heard.iter().map(|(h, _)| h.name.as_str()).collect::<Vec<_>>()), (1, vec!["f1.bin", "f2.bin", "f3.bin", "f4.bin"]), "the recipient puts the pieces back together");
}

#[test]
fn every_refusal_names_its_person_and_a_block_names_nobody() {
    let p = testkit::profile("room-refusals");
    let conn = p.data.conn().unwrap();
    let can = "c".repeat(32);
    threads::remember(&conn, &can, "Can Öztürk", None, 1).unwrap();
    let cases = [
        (Refusal { need_micro: Some(5 * C), ..Refusal::room(Refused::Balance) }, "core.collective.rooms.refused.balance"),
        (Refusal::of(&can, Refused::PriceChanged), "core.collective.rooms.refused.price_changed"),
        (Refusal::of(&can, Refused::Unreachable), "core.collective.rooms.refused.unreachable"),
        (Refusal::of(&can, Refused::QueueFull), "core.collective.rooms.refused.queue_full"),
        (Refusal::room(Refused::RoomFull), "core.collective.rooms.refused.room_full"),
        (Refusal::of(&can, Refused::Blocked), "core.collective.rooms.refused.blocked"),
        (Refusal::of(&can, Refused::RoomsUnsupported), "core.collective.rooms.refused.unsupported"),
    ];
    for lang in crate::i18n::Lang::ALL {
        crate::i18n::within(lang, || {
        for (refusal, key) in &cases {
            let shown = rooms::explained(&conn, std::slice::from_ref(refusal)).remove(0);
            let template = crate::i18n::t(key);
            assert!(!template.is_empty() && !template.contains("{rules."), "{key} reads its rules");
            if refusal.reason.names_a_person() {
                assert!(shown.text.contains("Can Öztürk") && shown.peer.as_deref() == Some(can.as_str()), "{key}: {}", shown.text);
            } else {
                assert!(!shown.text.contains("Can Öztürk") && shown.peer.is_none() && shown.name.is_none(), "{key} names nobody: {}", shown.text);
            }
        }
        let balance = rooms::explained(&conn, &[cases[0].0.clone()]).remove(0).text;
        assert!(balance.contains(&crate::collective::format_credits(5 * C)), "{balance}");
        assert!(rooms::explained(&conn, &[cases[4].0.clone()]).remove(0).text.contains(&collective_protocol::rules::RULES.room_max_people.to_string()));
        });
    }
    crate::i18n::within(crate::i18n::Lang::Tr, || assert_eq!(rooms::explained(&conn, &[Refusal::room(Refused::Blocked)])[0].text, "Bu kişiler aynı odada olamaz"));
}

fn room_origin() -> Value {
    json!({
        "kind": "collective",
        "from": "f".repeat(32),
        "name": "Selin Arslan",
        "message": "m".repeat(32),
        "specters": ["expert"],
        "room": {
            "id": "r".repeat(32),
            "me": "e".repeat(32),
            "people": [{ "id": "e".repeat(32), "name": "Deniz", "specters": ["Expert"] }, { "id": "a".repeat(32), "name": "Ayşe Kaya", "specters": ["Bond", "Expert"] }, { "id": "b".repeat(32), "name": "Mert Yıldız", "specters": ["Probe"] }],
            "to": ["e".repeat(32), "a".repeat(32)],
            "said": [
                { "from": "a".repeat(32), "name": "Ayşe Kaya", "to": [], "text": "Akışla başlardım.", "files": [{ "id": "d".repeat(32), "name": "plan.md" }], "delivered": false, "at": 1 },
                { "from": "f".repeat(32), "name": "Selin Arslan", "to": ["b".repeat(32)], "text": "Mert, maliyet ne?", "files": [], "delivered": false, "at": 2 },
                { "from": "b".repeat(32), "name": "Mert Yıldız", "to": [], "text": "Mert Yıldız işi teslim etti", "files": [], "delivered": true, "at": 3 }
            ]
        }
    })
}

const DIRECTIVES: [&str; 34] = [
    "katıl", "katılma", "katılmadığın", "kendi görüş", "övme", "övgü", "tekrar etme", "tekrarlama", "söylemelisin", "yapmalısın", "gerekir", "zorunda", "lütfen", "dikkat et", "sakın", "yönlendir",
    "disagree", "agree", "your own view", "own opinion", "praise", "flatter", "repeat", "should", "must", "please", "don't", "do not", "avoid", "make sure", "be honest", "never ", "always ", "instead",
];

#[test]
fn the_clone_in_a_room_is_told_facts_only_and_never_how_to_behave() {
    for lang in crate::i18n::Lang::ALL {
        crate::i18n::within(lang, || {
        let note = crate::chat::origin_note(&room_origin());
        let facts = crate::chat::room_facts(&room_origin()["room"], "Selin Arslan");
        let heard = crate::chat::room_said(&room_origin()["room"], "Selin Arslan");
        for name in ["Selin Arslan", "Ayşe Kaya", "Mert Yıldız", "Bond", "Probe"] {
            assert!(facts.contains(name), "{lang:?}: who is in the room and with which Specters: {facts}");
        }
        assert!(!facts.contains("Deniz"), "{lang:?}: the clone isn't listed among the others");
        assert!(facts.contains(&crate::t!("ai.chat.collective_room_you")), "{lang:?}: who the message was written to");
        assert!(heard.contains("Akışla başlardım.") && heard.contains("Mert, maliyet ne?") && heard.contains("plan.md") && heard.contains(&"d".repeat(32)), "{lang:?}: who said what, with the files: {heard}");
        assert!(heard.contains("Ayşe Kaya") && heard.contains("Selin Arslan → Mert Yıldız"), "{lang:?}: {heard}");
        assert!(note.contains(&facts) && note.contains(&heard));
        let lowered = format!("{facts}\n{heard}").to_lowercase();
        for directive in DIRECTIVES {
            assert!(!lowered.contains(directive), "{lang:?}: the room note steers the clone with {directive:?}: {lowered}");
        }
        let alone = crate::chat::room_facts(&json!({ "id": "r", "me": "e", "people": [{ "id": "e", "name": "Deniz", "specters": [] }], "to": ["e"], "said": [] }), "Selin");
        for directive in DIRECTIVES {
            assert!(!alone.to_lowercase().contains(directive), "{lang:?}: {directive:?} in {alone}");
        }
        });
    }
    let message = crate::chat::store::Message { id: "x".into(), session_id: "s".into(), seq: 1, role: "user".into(), content: json!({ "text": "Bütçe kısıtlıysa?", "origin": room_origin() }), status: "done".into(), error: None, parent_session: None, model: None, provider: None, usage: None, audio_file: None, specter: None, created_at: 1, updated_at: 1 };
    let history = crate::i18n::within(crate::i18n::Lang::Tr, || crate::chat::message_text(&message));
    assert!(history.contains("Akışla başlardım.") && history.ends_with("Bütçe kısıtlıysa?"), "later turns still see who said what: {history}");
}

#[test]
fn the_room_facts_strings_carry_no_directive_in_either_language() {
    for lang in crate::i18n::Lang::ALL {
        for key in ["ai.chat.collective_room", "ai.chat.collective_room_alone", "ai.chat.collective_room_to", "ai.chat.collective_room_said", "ai.chat.collective_room_person", "ai.chat.collective_room_line", "ai.chat.collective_room_line_to", "ai.chat.collective_room_files", "core.collective.rooms.delivered"] {
            let text = crate::i18n::t_in(lang, key).to_lowercase();
            for directive in DIRECTIVES {
                assert!(!text.contains(directive), "{lang:?} {key}: {directive:?} in {text}");
            }
        }
    }
}

mod integration {
    use super::*;

    pub(super) struct RoomWorld {
        pub people: Vec<(String, Arc<crate::user_data::UserData>)>,
        pub fake: &'static Fake,
        pub p: testkit::Profile,
        pub names: Vec<String>,
        pub sends: Arc<Mutex<Vec<RoomSend>>>,
        pub refuse: Arc<Mutex<Vec<Refusal>>>,
        pub check: Arc<Mutex<Vec<Refusal>>>,
        _turn: tokio::sync::OwnedMutexGuard<()>,
    }

    static SHARED: std::sync::OnceLock<Fake> = std::sync::OnceLock::new();

    fn shared() -> &'static Fake {
        let fake = SHARED.get_or_init(|| {
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
                runtime.block_on(async move {
                    tx.send(Fake::start().await).unwrap();
                    std::future::pending::<()>().await;
                });
            });
            let fake = rx.recv().unwrap();
            crate::collective::server_setting::use_for_tests(&fake.url);
            fake
        });
        if std::env::var(crate::collective::client::ENV).is_ok_and(|url| url != fake.url) {
            std::env::set_var(crate::collective::client::ENV, &fake.url);
        }
        fake.reset();
        fake
    }

    impl RoomWorld {
        pub fn me(&self) -> Me {
            Me::of(&self.p.state, &self.p.data).unwrap()
        }

        pub fn them(&self, i: usize) -> Me {
            Me::of(&self.p.state, &self.people[i].1).unwrap()
        }

        pub fn id(&self, i: usize) -> String {
            self.people[i].0.clone()
        }

        pub async fn letter_to(&self, i: usize, message: &str, parts: u32) -> Letter {
            let me = self.me();
            let incoming = Incoming { id: message.into(), conversation: String::new(), from: self.p.id.clone(), from_key: hex::encode(me.key.verifying_key().to_bytes()), name: "Deniz Aksu".into(), photo: None, specters: vec!["expert".into()], price_micro: 0, bytes: 0, parts, queued_at: 1, started: false, offer: None, follows: None, sent_by: Default::default() };
            talk::read(&self.them(i), &incoming).await.unwrap()
        }
    }

    pub(super) async fn room_world(tag: &str, names: &[&str]) -> RoomWorld {
        let turn = testkit::turn().await;
        let fake = shared();
        let p = testkit::profile(tag);
        let people: Vec<(String, Arc<crate::user_data::UserData>)> = names.iter().map(|n| p.another(n)).collect();
        p.state.sign_in(&p.id, testkit::PASSWORD, 9).unwrap();
        for id in std::iter::once(&p.id).chain(people.iter().map(|(id, _)| id)) {
            crate::collective::save(&p.state, id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
        }
        testkit::started(&p);
        let keys: HashMap<String, (String, String)> = people.iter().zip(names).map(|((id, data), name)| (id.clone(), (hex::encode(Me::of(&p.state, data).unwrap().key.verifying_key().to_bytes()), name.to_string()))).collect();
        fake.on("GET", "/v1/profiles/{id}", move |seen| {
            let id = seen.path.rsplit('/').next().unwrap().to_string();
            match keys.get(&id) {
                Some((key, name)) => testkit::ok(json!({ "id": id, "name": name, "photo": null, "public_key": key })),
                None => testkit::error(404, collective_protocol::ErrorCode::UnknownId),
            }
        });
        let parts: Arc<Mutex<HashMap<String, Vec<u8>>>> = Arc::default();
        let store = Arc::clone(&parts);
        fake.on("PUT", "/v1/messages/*", move |seen| {
            store.lock().unwrap().insert(seen.path.clone(), seen.body.clone());
            testkit::ok(Value::Null)
        });
        let kept = Arc::clone(&parts);
        fake.on("GET", "/v1/messages/*", move |seen| match kept.lock().unwrap().get(&seen.path) {
            Some(bytes) => (200, bytes.clone()),
            None => testkit::error(404, collective_protocol::ErrorCode::UnknownId),
        });
        fake.json("POST", "/v1/messages/*", Value::Null);
        fake.json("DELETE", "/v1/messages/{id}", Value::Null);
        fake.json("DELETE", "/v1/conversations/{id}", Value::Null);
        let sends: Arc<Mutex<Vec<RoomSend>>> = Arc::default();
        let refuse: Arc<Mutex<Vec<Refusal>>> = Arc::default();
        let check: Arc<Mutex<Vec<Refusal>>> = Arc::default();
        let (seen_sends, refusing) = (Arc::clone(&sends), Arc::clone(&refuse));
        fake.on("POST", collective_protocol::rooms::paths::MESSAGES, move |seen| {
            let ask: RoomSend = serde_json::from_value(seen.json()).unwrap();
            seen_sends.lock().unwrap().push(ask.clone());
            let refused = refusing.lock().unwrap().clone();
            if !refused.is_empty() {
                return testkit::ok(json!({ "sent": [], "refused": refused }));
            }
            let sent: Vec<Value> = ask.messages.iter().map(|m| json!({ "id": m.id, "held_micro": m.price_micro + C, "parts": collective_protocol::conversations::parts_of(m.bytes) })).collect();
            testkit::ok(json!({ "sent": sent, "refused": [] }))
        });
        let checking = Arc::clone(&check);
        fake.on("POST", collective_protocol::rooms::paths::CHECK, move |_| testkit::ok(json!({ "refused": checking.lock().unwrap().clone() })));
        RoomWorld { fake, p, people, names: names.iter().map(|n| n.to_string()).collect(), sends, refuse, check, _turn: turn }
    }

    pub(super) fn new_room(w: &RoomWorld, kind: &str, price: i64) -> Room {
        let conn = w.p.data.conn().unwrap();
        let session = crate::chat::store::create_session(&conn, "Oda", 1).unwrap().id;
        let room = rooms::create(&conn, &session, kind, 1).unwrap();
        for ((id, _), name) in w.people.iter().zip(&w.names) {
            rooms::join(&conn, &room, &Joining { peer: id, specters: &["expert".to_string()], names: &["Expert".to_string()], price_micro: price }, 1).unwrap();
            threads::remember(&conn, id, name, None, 1).unwrap();
        }
        room
    }

    async fn ask(w: &RoomWorld, room: &Room, to: &[String], text: &str) -> Outcome {
        rooms::ask(&w.p.state, &w.p.data, Asked { room, to, text, files: &[], chat_message: None, voice: false, face: false }).await.unwrap()
    }

    fn sent(outcome: &Outcome) -> Vec<rooms::Went> {
        match outcome {
            Outcome::Sent(all) => all.iter().map(|w| rooms::Went { peer: w.peer.clone(), id: w.id.clone(), held_micro: w.held_micro }).collect(),
            Outcome::Refused(r) => panic!("refused: {r:?}"),
        }
    }

    fn reply(w: &RoomWorld, room: &Room, i: usize, text: &str) {
        let conn = w.p.data.conn().unwrap();
        let conversation = rooms::member(&conn, &room.id, &w.id(i)).unwrap().unwrap().conversation;
        rooms::heard(&conn, &Heard { peer: &w.id(i), conversation: &conversation, text, files: &[], reply: &talk::new_id(), delivered: false }, crate::commands::now_ms()).unwrap();
    }

    fn lines(letter: &Letter) -> Vec<String> {
        letter.head.room.as_ref().map(|r| r.said.iter().map(|l| l.text.clone()).collect()).unwrap_or_default()
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_room_message_goes_out_in_one_request_and_everyone_answers_blind_then_hears_the_rest() {
        let w = room_world("room-blind", &["Ayşe Kaya", "Mert Yıldız", "Can Öztürk"]).await;
        let room = new_room(&w, "h2a", 2 * C);
        let (a, b, c) = (w.id(0), w.id(1), w.id(2));
        let first = sent(&ask(&w, &room, &[a.clone(), b.clone()], "İlk çeyrekte neye öncelik verirdiniz?").await);
        let sends = w.sends.lock().unwrap().clone();
        assert_eq!(sends.len(), 1, "one request for everyone");
        let send = &sends[0];
        assert_eq!((send.room.as_str(), send.people.len(), send.messages.len()), (room.id.as_str(), 3, 2), "everyone in the room is listed, only the chosen are written to");
        let conn = w.p.data.conn().unwrap();
        let members = rooms::members(&conn, &room.id).unwrap();
        for message in &send.messages {
            let m = members.iter().find(|m| m.peer == message.to).unwrap();
            assert_eq!((message.conversation.as_str(), message.price_micro, message.follows.as_deref(), message.sent_by), (m.conversation.as_str(), 2 * C, None, collective_protocol::conversations::SentBy::Human), "each person's own conversation and price");
        }
        drop(conn);
        let to_a = first.iter().find(|x| x.peer == a).unwrap();
        let letter = w.letter_to(0, &to_a.id, 1).await;
        let head = letter.head.room.clone().expect("a room letter says it is from a room");
        assert_eq!(head.to, [a.clone(), b.clone()]);
        let mut people: Vec<(String, Vec<String>)> = head.people.iter().map(|p| (p.name.clone(), p.specters.clone())).collect();
        people.sort();
        assert_eq!(people, [("Ayşe Kaya".to_string(), vec!["Expert".to_string()]), ("Can Öztürk".to_string(), vec!["Expert".to_string()]), ("Mert Yıldız".to_string(), vec!["Expert".to_string()])], "names and Specter names, never prices");
        assert!(!serde_json::to_string(&head).unwrap().contains("price"), "a participant never sees another's price");
        assert!(head.said.is_empty() && letter.head.text == "İlk çeyrekte neye öncelik verirdiniz?");

        reply(&w, &room, 0, "Ölçüm.");
        reply(&w, &room, 1, "Profil yönlendirmeli optimizasyon.");
        let second = sent(&ask(&w, &room, &[a.clone(), c.clone()], "Birbirinizin cevabına ne dersiniz?").await);
        let to_a = w.letter_to(0, &second.iter().find(|x| x.peer == a).unwrap().id, 1).await;
        assert_eq!(lines(&to_a), ["Profil yönlendirmeli optimizasyon."], "a now hears b's answer, never its own, never the question it already got");
        let from = to_a.head.room.as_ref().unwrap().said[0].from.clone();
        assert_eq!(from, b, "each line names who said it");
        let to_c = w.letter_to(2, &second.iter().find(|x| x.peer == c).unwrap().id, 1).await;
        assert_eq!(lines(&to_c), ["İlk çeyrekte neye öncelik verirdiniz?", "Ölçüm.", "Profil yönlendirmeli optimizasyon."], "someone who hasn't been written to yet hears everything");
        assert_eq!(to_c.head.room.as_ref().unwrap().said[0].to, [a.clone(), b.clone()], "the caller's line says whom it was for");
        let tracked = threads::tracked_in(&w.p.data.conn().unwrap(), &room.session_id).unwrap();
        assert_eq!(tracked.len(), 4);
        assert!(tracked.iter().all(|t| t.state == "queued" && t.held_micro == 3 * C), "{tracked:?}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_transcript_over_the_message_limit_goes_in_pieces_that_follow_the_first_message() {
        let w = room_world("room-pieces", &["Ayşe Kaya", "Mert Yıldız"]).await;
        rooms::test_capacity(&w.p.id, 8_000);
        let room = new_room(&w, "a2a", C);
        let (a, b) = (w.id(0), w.id(1));
        let made: Vec<String> = (0..3u8)
            .map(|n| crate::chat::attach(&w.p.data, &room.session_id, &format!("ek{n}.bin"), "application/octet-stream", &vec![n; 3_000]).unwrap().id)
            .collect();
        let promoted = crate::chat::prepare_turn(&w.p.data, &room.session_id, "", &made, None).unwrap().0;
        let ids: Vec<String> = promoted["attachments"].as_array().unwrap().iter().map(|a| a["id"].as_str().unwrap().to_string()).collect();
        let conversation = rooms::member(&w.p.data.conn().unwrap(), &room.id, &b).unwrap().unwrap().conversation;
        rooms::heard(&w.p.data.conn().unwrap(), &Heard { peer: &b, conversation: &conversation, text: "Dosyalar ekte.", files: &ids, reply: &talk::new_id(), delivered: false }, 5).unwrap();
        let went = sent(&ask(&w, &room, std::slice::from_ref(&a), "Ekleri gördün mü?").await);
        let send = w.sends.lock().unwrap().last().unwrap().clone();
        let head = send.messages.iter().find(|m| m.follows.is_none()).unwrap();
        let pieces: Vec<_> = send.messages.iter().filter(|m| m.follows.is_some()).collect();
        assert!(!pieces.is_empty(), "the transcript didn't fit in one message");
        assert!(pieces.iter().all(|p| p.follows.as_deref() == Some(head.id.as_str()) && p.price_micro == 0 && p.to == a && p.conversation == head.conversation), "pieces follow their first message and pay only their traffic");
        assert_eq!(head.price_micro, C, "the price is paid once");
        assert_eq!(went.len(), 1, "one message for the caller to follow");
        assert_eq!(went[0].held_micro, send.messages.iter().map(|m| m.price_micro + C).sum::<i64>(), "what the pieces hold counts with the message");
        let sealed: Vec<String> = w.fake.seen("POST", "/v1/messages/*").iter().map(|s| s.path.clone()).filter(|p| p.ends_with("/sealed")).collect();
        assert_eq!(sealed.last().map(String::as_str), Some(collective_protocol::conversations::paths::sealed(&head.id).as_str()), "the first message is sealed after its pieces");
        let letter = w.letter_to(0, &head.id, 1).await;
        let room_head = letter.head.room.clone().unwrap();
        assert_eq!(room_head.pieces, pieces.iter().map(|p| p.id.clone()).collect::<Vec<_>>());
        let inbox: Vec<Value> = send.messages.iter().filter(|m| m.follows.is_some()).map(|m| json!({ "id": m.id, "conversation": m.conversation, "from": w.p.id, "from_key": "", "name": "Deniz", "photo": null, "specters": ["expert"], "price_micro": 0, "bytes": m.bytes, "parts": collective_protocol::conversations::parts_of(m.bytes), "queued_at": 1, "started": false, "follows": head.id })).collect();
        w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": inbox }));
        let from_key = hex::encode(w.me().key.verifying_key().to_bytes());
        let read = rooms::pieces_of(&w.them(0), &room_head, &from_key).await.unwrap();
        assert!(read.iter().zip(&room_head.pieces).all(|(piece, id)| piece.head.piece_of.as_deref() == Some(head.id.as_str()) && piece.seal(id, &from_key) == super::super::letters::Seal::Signed));
        let (_, heard) = rooms::own_and_heard(letter, read);
        assert_eq!(heard.iter().map(|(h, _)| h.name.clone()).collect::<Vec<_>>(), ["ek0.bin", "ek1.bin", "ek2.bin"], "the recipient gets every file back");
        assert!(heard.iter().enumerate().all(|(n, (_, bytes))| bytes.len() == 3_000 && bytes.iter().all(|b| *b == n as u8)));
        let line = &room_head.said[0];
        assert_eq!(line.files, [0, 1, 2], "the line points at its files across the pieces");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_refused_room_message_reaches_nobody_and_nothing_is_kept() {
        let w = room_world("room-refused", &["Ayşe Kaya", "Can Öztürk"]).await;
        let room = new_room(&w, "h2a", C);
        *w.refuse.lock().unwrap() = vec![Refusal { price_micro: Some(3 * C), ..Refusal::of(&w.id(1), Refused::PriceChanged) }, Refusal::room(Refused::Blocked)];
        let outcome = ask(&w, &room, &[w.id(0), w.id(1)], "Merhaba").await;
        let Outcome::Refused(all) = outcome else { panic!("the server refused it") };
        assert_eq!(all.len(), 2);
        let conn = w.p.data.conn().unwrap();
        assert!(threads::tracked_in(&conn, &room.session_id).unwrap().is_empty(), "nothing is tracked");
        assert!(rooms::said(&conn, &room.id).unwrap().is_empty(), "nothing enters the room");
        assert!(w.fake.seen("PUT", "/v1/messages/*").is_empty(), "nothing was uploaded");
        assert!(rooms::members(&conn, &room.id).unwrap().iter().all(|m| m.seen == 0), "nobody's transcript moved on");
        drop(conn);
        assert!(rooms::recipients(&rooms::present(&w.p.data.conn().unwrap(), &room.id).unwrap(), &["f".repeat(32)]).is_err(), "writing to someone outside the room is an error");
        assert!(rooms::recipients(&[], &[w.id(0)]).is_err(), "an empty room can't be written to");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_refusal_names_the_person_even_one_the_app_never_met_and_never_shows_an_id() {
        let w = room_world("room-names", &["Deniz Leyla Aksu", "Ege Doğan"]).await;
        w.p.data.conn().unwrap().execute("DELETE FROM collective_people", []).unwrap();
        let refused = vec![Refusal::of(&w.id(0), Refused::RoomsUnsupported), Refusal::of(&w.id(1), Refused::QueueFull), Refusal { price_micro: Some(3 * C), ..Refusal::of(&w.id(0), Refused::PriceChanged) }, Refusal::room(Refused::Blocked)];
        let shown = rooms::explain(&w.p.state, &w.p.data, &refused).await.unwrap();
        let names: Vec<Option<&str>> = shown.iter().map(|r| r.name.as_deref()).collect();
        assert_eq!(names, [Some("Deniz Leyla Aksu"), Some("Ege Doğan"), Some("Deniz Leyla Aksu"), None], "the name comes from the server when the app has never met the person");
        for r in &shown {
            for id in [w.id(0), w.id(1)] {
                assert!(!r.text.contains(&id[..12]) && !r.why.contains(&id[..12]), "no id in {r:?}");
            }
        }
        assert_eq!(shown[0].why, crate::t!("core.collective.rooms.why.unsupported"));
        assert!(shown[2].why.contains(&crate::collective::format_credits(3 * C)), "a changed price says the new price: {}", shown[2].why);
        assert_eq!(shown[3].why, crate::t!("core.collective.rooms.why.blocked"));
        assert_eq!(threads::name_of(&w.p.data.conn().unwrap(), &w.id(1)).as_deref(), Some("Ege Doğan"), "and the app remembers it");
        w.fake.fail("GET", "/v1/profiles/{id}", 404, collective_protocol::ErrorCode::UnknownId);
        w.p.data.conn().unwrap().execute("DELETE FROM collective_people", []).unwrap();
        let unknown = rooms::explain(&w.p.state, &w.p.data, &refused[..1]).await.unwrap();
        assert_eq!(unknown[0].name.as_deref(), Some(crate::t!("core.collective.rooms.someone").as_str()), "with no name anywhere it says someone, never the id");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn every_request_the_app_signs_tells_the_server_it_knows_rooms() {
        let w = room_world("room-protocol", &["Ayşe Kaya"]).await;
        let room = new_room(&w, "h2a", C);
        sent(&ask(&w, &room, &[w.id(0)], "Soru").await);
        let me = w.me();
        talk::inbox(&me).await.ok();
        let signed: Vec<_> = w.fake.all().into_iter().filter(|s| s.header(collective_protocol::headers::SIGNATURE).is_some()).collect();
        assert!(!signed.is_empty());
        for s in &signed {
            let said = s.header(collective_protocol::headers::PROTOCOL).and_then(|p| p.parse::<u32>().ok());
            assert!(said.is_some_and(|p| p >= collective_protocol::rooms::ROOMS_SINCE), "{} {} tells the server it knows rooms: {said:?}", s.method, s.path);
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn adding_someone_asks_the_server_first_and_any_refusal_changes_nothing() {
        let w = room_world("room-add", &["Ayşe Kaya"]).await;
        let conn = w.p.data.conn().unwrap();
        let session = crate::chat::store::create_session(&conn, "Oda", 1).unwrap().id;
        let room = rooms::create(&conn, &session, "h2a", 1).unwrap();
        drop(conn);
        let ayse = Adding { peer: w.id(0), specters: vec!["expert".into()], names: vec!["Expert".into()], price_micro: C };
        *w.check.lock().unwrap() = vec![Refusal::room(Refused::Blocked)];
        let refused = rooms::change(&w.p.state, &w.p.data, &room, Change { add: std::slice::from_ref(&ayse), remove: &[] }).await.unwrap();
        assert!(matches!(refused, Changed::Refused(ref r) if r == &vec![Refusal::room(Refused::Blocked)]));
        assert!(rooms::members(&w.p.data.conn().unwrap(), &room.id).unwrap().is_empty(), "a refused change applies nothing");
        let checked = w.fake.seen("POST", collective_protocol::rooms::paths::CHECK);
        assert_eq!(checked.last().unwrap().json()["people"], json!([w.id(0)]), "the server sees the room as it would be");
        w.check.lock().unwrap().clear();
        let done = rooms::change(&w.p.state, &w.p.data, &room, Change { add: std::slice::from_ref(&ayse), remove: &[] }).await.unwrap();
        assert!(matches!(done, Changed::Done(ref m) if m.len() == 1));
        let crowd: Vec<String> = (0..MAX_OTHERS).map(|n| format!("{n:02x}").repeat(16)).collect();
        assert_eq!(rooms::check(&w.p.state, &w.p.data, &[crowd, vec![w.id(0)]].concat()).await.unwrap(), vec![Refusal::room(Refused::RoomFull)], "ten others and the caller are too many, before anyone is asked");
        let price = Adding { price_micro: 2 * C, specters: vec!["expert".into(), "bond".into()], names: vec!["Expert".into(), "Bond".into()], ..ayse.clone() };
        let before = w.fake.seen("POST", collective_protocol::rooms::paths::CHECK).len();
        rooms::change(&w.p.state, &w.p.data, &room, Change { add: std::slice::from_ref(&price), remove: &[] }).await.unwrap();
        let again = rooms::member(&w.p.data.conn().unwrap(), &room.id, &w.id(0)).unwrap().unwrap();
        assert_eq!((again.price_micro, again.specters.len()), (2 * C, 2), "adding someone already in updates their Specters and the price accepted");
        assert_eq!(w.fake.seen("POST", collective_protocol::rooms::paths::CHECK).len(), before, "nobody new, nothing to check");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn taking_someone_out_keeps_the_conversation_refunds_what_waits_and_adding_them_back_resumes_it() {
        let w = room_world("room-remove", &["Ayşe Kaya", "Mert Yıldız"]).await;
        let room = new_room(&w, "h2a", C);
        let (a, b) = (w.id(0), w.id(1));
        let went = sent(&ask(&w, &room, &[a.clone(), b.clone()], "Soru").await);
        let to_b = went.iter().find(|x| x.peer == b).unwrap().id.clone();
        let to_a = went.iter().find(|x| x.peer == a).unwrap().id.clone();
        threads::set_state(&w.p.data.conn().unwrap(), &to_a, "processing", None, 2).unwrap();
        let conversation = rooms::member(&w.p.data.conn().unwrap(), &room.id, &b).unwrap().unwrap().conversation;
        rooms::change(&w.p.state, &w.p.data, &room, Change { add: &[], remove: &[b.clone(), a.clone()] }).await.unwrap();
        let cancelled: Vec<String> = w.fake.seen("DELETE", "/v1/messages/{id}").iter().map(|s| s.path.clone()).collect();
        assert_eq!(cancelled, [collective_protocol::conversations::paths::message(&to_b)], "what waits for b is cancelled and refunded; what a's clone is working on finishes and is charged");
        let conn = w.p.data.conn().unwrap();
        assert!(rooms::present(&conn, &room.id).unwrap().is_empty());
        assert_eq!(rooms::members(&conn, &room.id).unwrap().len(), 2, "taking someone out doesn't delete their conversation");
        assert!(threads::thread(&conn, "out", &b, &conversation).unwrap().is_some(), "the thread stays, so an offer and its delivery still find their way");
        rooms::heard(&conn, &Heard { peer: &b, conversation: &conversation, text: "Bir ek not.", files: &[], reply: &talk::new_id(), delivered: false }, 3).unwrap();
        let late = rooms::said(&conn, &room.id).unwrap().into_iter().find(|s| s.text == "Bir ek not.").unwrap();
        assert!(late.hidden, "what b writes after leaving is only the caller's");
        drop(conn);
        let adding = |peer: &str| Adding { peer: peer.to_string(), specters: vec!["expert".into()], names: vec!["Expert".into()], price_micro: C };
        rooms::change(&w.p.state, &w.p.data, &room, Change { add: &[adding(&a)], remove: &[] }).await.unwrap();
        reply(&w, &room, 0, "b yokken");
        rooms::change(&w.p.state, &w.p.data, &room, Change { add: &[adding(&b)], remove: &[] }).await.unwrap();
        let back = rooms::member(&w.p.data.conn().unwrap(), &room.id, &b).unwrap().unwrap();
        assert_eq!((back.conversation.as_str(), back.removed_at), (conversation.as_str(), None), "the same conversation goes on");
        let again = sent(&ask(&w, &room, std::slice::from_ref(&b), "Döndün").await);
        assert_eq!(lines(&w.letter_to(1, &again[0].id, 1).await), ["b yokken"], "what was said while away comes with the next message, never b's own hidden note");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_delivery_enters_the_room_only_as_one_line_and_never_with_its_files() {
        let w = room_world("room-delivery", &["Elif Aksoy", "Mert Yıldız"]).await;
        let room = new_room(&w, "h2a", C);
        let conn = w.p.data.conn().unwrap();
        let elif = w.id(0);
        let conversation = rooms::member(&conn, &room.id, &elif).unwrap().unwrap().conversation;
        rooms::heard(&conn, &Heard { peer: &elif, conversation: &conversation, text: "İş ekte, teslim ediyorum.", files: &["d".repeat(32)], reply: &talk::new_id(), delivered: true }, 3).unwrap();
        let line = rooms::said(&conn, &room.id).unwrap().pop().unwrap();
        assert_eq!((line.kind.as_str(), line.files.len()), (rooms::DELIVERED, 0));
        assert_eq!(line.text, crate::t!("core.collective.rooms.delivered", name = "Elif Aksoy"), "only who delivered, never what");
        threads::track(&conn, NewTracked { id: &"t".repeat(32), direction: "out", peer: &elif, conversation: &conversation, session_id: &room.session_id, chat_message: None, specters: &["expert".to_string()], price_micro: C, state: "answered" }, 4).unwrap();
        threads::set_rating(&conn, &"t".repeat(32), 5, "owner").unwrap();
        assert_eq!(rooms::said(&conn, &room.id).unwrap().len(), 1, "a rating never enters the room");
        drop(conn);
        let went = sent(&ask(&w, &room, &[w.id(1)], "Elif bitirdi mi?").await);
        let letter = w.letter_to(1, &went[0].id, 1).await;
        let said = &letter.head.room.as_ref().unwrap().said;
        assert_eq!((said.len(), said[0].delivered, said[0].files.len(), letter.files.len()), (1, true, 0, 0), "the others see one line and no files");
    }

    fn api(key: &str) -> Caller {
        Caller::Api(crate::agent::SpeakerCell::bound(None, false, String::new(), key))
    }

    async fn tool(w: &RoomWorld, caller: Caller, name: &str, args: Value) -> (bool, Value, String) {
        let hub = w.p.state.tools_for(&w.p.id).unwrap();
        let r = hub.call(&w.p.data, &caller, name, args).await;
        let text = r.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n");
        (r.is_error != Some(true), serde_json::from_str(&text[text.find('{').unwrap_or(0)..]).unwrap_or(Value::Null), text)
    }

    fn attach_tools(w: &RoomWorld) -> tauri::App<tauri::test::MockRuntime> {
        let app = w.p.app();
        w.p.state.tools.attach_test(app.handle().clone());
        let hub = w.p.state.tools_for(&w.p.id).unwrap();
        hub.attach_test(app.handle().clone());
        hub.approvals().set_owner("");
        app
    }

    fn inspected(w: &RoomWorld) {
        let people: Vec<Value> = w.people.iter().map(|(id, _)| json!({ "id": id, "found": true, "name": "?", "photo": null, "specters": [{ "id": "expert", "kind": "expert", "name": null, "card": "", "price_micro": 0, "model": null, "workspace": true, "prestige": null, "online": true }] })).collect();
        w.fake.json("POST", collective_protocol::discovery::paths::INSPECT, json!({ "people": people }));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_agent_opens_a_room_and_asks_it_and_every_refusal_comes_back_structured() {
        let w = room_world("room-tools", &["Ayşe Kaya", "Mert Yıldız", "Can Öztürk"]).await;
        let _app = attach_tools(&w);
        inspected(&w);
        let chat = crate::chat::store::create_session(&w.p.data.conn().unwrap(), "Panel", 1).unwrap().id;
        let caller = Caller::Chat(chat.clone());
        let add: Vec<Value> = w.people.iter().map(|(id, _)| json!({ "id": id, "specters": ["expert"], "price": 0 })).collect();
        let (ok, opened, said) = tool(&w, caller.clone(), "engram_room_open", json!({ "add": add })).await;
        assert!(ok, "{said}");
        assert_eq!((opened["chat_id"].as_str(), opened["people"].as_array().map(Vec::len)), (Some(chat.as_str()), Some(3)), "the replies come back into the agent's own chat");
        let room = opened["room_id"].as_str().unwrap().to_string();
        let (ok, same, _) = tool(&w, caller.clone(), "engram_room_open", json!({ "room_id": room })).await;
        assert!(ok && same["people"] == opened["people"], "only room_id changes nothing and lists who is there");
        let (ok, asked, said) = tool(&w, caller.clone(), "engram_room_ask", json!({ "room_id": room, "to": "all", "message": "Önceliğiniz ne?" })).await;
        assert!(ok, "{said}");
        assert_eq!((asked["chat_id"].as_str(), asked["room_id"].as_str(), asked["to"].as_array().map(Vec::len), asked["held_credits"].as_f64()), (Some(chat.as_str()), Some(room.as_str()), Some(3), Some(3.0)));
        let (ok, _, said) = tool(&w, caller.clone(), "engram_room_ask", json!({ "room_id": room, "to": ["f".repeat(32)], "message": "Sen?" })).await;
        assert!(!ok && said.contains(&crate::t!("core.collective.rooms.not_in_room")), "{said}");
        *w.refuse.lock().unwrap() = vec![Refusal::of(&w.id(1), Refused::QueueFull), Refusal::room(Refused::Blocked)];
        let (ok, refused, _) = tool(&w, caller.clone(), "engram_room_ask", json!({ "room_id": room, "to": "all", "message": "Bir daha" })).await;
        assert!(!ok);
        let people = refused["refused"].as_array().unwrap();
        assert_eq!(people[0]["id"].as_str(), Some(w.id(1).as_str()));
        assert_eq!(people[0]["reason"], "queue_full");
        assert!(people[0]["name"].is_string());
        assert!(people[1]["id"].is_null() && people[1]["name"].is_null() && people[1]["reason"] == "blocked", "a block never names anyone: {refused}");
        w.refuse.lock().unwrap().clear();
        *w.check.lock().unwrap() = vec![Refusal::of(&"e".repeat(32), Refused::RoomsUnsupported)];
        let (ok, refused, _) = tool(&w, caller.clone(), "engram_room_open", json!({ "room_id": room, "add": [{ "id": "e".repeat(32), "specters": ["expert"], "price": 0 }], "remove": [w.id(0)] })).await;
        assert!(!ok && refused["refused"][0]["reason"] == "rooms_unsupported");
        let present = rooms::present(&w.p.data.conn().unwrap(), &room).unwrap();
        assert_eq!(present.len(), 3, "a refused change applies none of the requested changes, not even the removal");
        w.check.lock().unwrap().clear();
        let (ok, contact, said) = tool(&w, caller, "engram_contact", json!({ "to": w.id(0), "specters": ["expert"], "message": "Özel", "price": 0, "conversation": present[0].conversation })).await;
        assert!(!ok && said.contains(&crate::t!("core.collective.rooms.contact_room")), "engram_contact never continues a room conversation: {contact}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_room_from_the_api_is_one_chat_bound_to_the_key_that_made_it() {
        let w = room_world("room-keys", &["Ayşe Kaya", "Mert Yıldız"]).await;
        let _app = attach_tools(&w);
        inspected(&w);
        let make = |name: &str| crate::serve::store::create_key(&w.p.data.conn().unwrap(), name, crate::serve::store::KeyLimits { rate_limit: None, expires_at: None }, 1).unwrap().key.id;
        let (one, two) = (make("bir"), make("iki"));
        let add: Vec<Value> = w.people.iter().map(|(id, _)| json!({ "id": id, "specters": ["expert"], "price": 0 })).collect();
        let (ok, opened, said) = tool(&w, api(&one), "engram_room_open", json!({ "add": add })).await;
        assert!(ok, "{said}");
        let (room, chat) = (opened["room_id"].as_str().unwrap().to_string(), opened["chat_id"].as_str().unwrap().to_string());
        assert_eq!(crate::serve::store::chat_owner(&w.p.data.conn().unwrap(), &chat).as_deref(), Some(one.as_str()), "the room's chat belongs to the key that opened it");
        let (ok, asked, said) = tool(&w, api(&one), "engram_room_ask", json!({ "room_id": room, "to": "all", "message": "Merhaba" })).await;
        assert!(ok && asked["chat_id"] == json!(chat), "{said}");
        assert_eq!(rooms::in_session(&w.p.data.conn().unwrap(), &chat).unwrap().len(), 1, "one chat for the whole room, not one per person");
        for (name, args) in [("engram_room_ask", json!({ "room_id": room, "to": "all", "message": "Ben de" })), ("engram_room_open", json!({ "room_id": room }))] {
            let (ok, _, said) = tool(&w, api(&two), name, args).await;
            assert!(!ok && said.contains(&crate::t!("core.collective.rooms.unknown_room")), "another key can't find the room: {said}");
        }
        let conn = w.p.data.conn().unwrap();
        assert!(crate::serve::surface::Access::of(Arc::clone(&w.p.data), Some(&one), true).unwrap().owns_engram_chat(&conn, &chat), "the key reads its room chat like any engram chat");
        assert!(!crate::serve::surface::Access::of(Arc::clone(&w.p.data), Some(&two), true).unwrap().owns_engram_chat(&conn, &chat), "another key doesn't");
        let recorded: i64 = conn.query_row("SELECT COUNT(*) FROM chat_messages WHERE session_id = ?1 AND json_extract(content, '$.origin.kind') = 'remote_room'", [&chat], |r| r.get(0)).unwrap();
        assert_eq!(recorded, 2, "what the key did is written into the room chat");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_room_route_gives_the_key_its_room_in_pages_and_nobody_else_anything() {
        let w = room_world("room-route", &["Ayşe Kaya", "Mert Yıldız"]).await;
        let _app = attach_tools(&w);
        inspected(&w);
        let make = |name: &str| crate::serve::store::create_key(&w.p.data.conn().unwrap(), name, crate::serve::store::KeyLimits { rate_limit: None, expires_at: None }, 1).unwrap().key.id;
        let (one, two) = (make("bir"), make("iki"));
        let add: Vec<Value> = w.people.iter().map(|(id, _)| json!({ "id": id, "specters": ["expert"], "price": 0 })).collect();
        let (ok, opened, said) = tool(&w, api(&one), "engram_room_open", json!({ "add": add })).await;
        assert!(ok, "{said}");
        let (room_id, chat) = (opened["room_id"].as_str().unwrap().to_string(), opened["chat_id"].as_str().unwrap().to_string());
        let (ok, _, said) = tool(&w, api(&one), "engram_room_ask", json!({ "room_id": room_id, "to": "all", "message": "Önceliğiniz ne?" })).await;
        assert!(ok, "{said}");
        let room = rooms::get(&w.p.data.conn().unwrap(), &room_id).unwrap().unwrap();
        reply(&w, &room, 0, "Ölçüm.");
        reply(&w, &room, 1, "Hız.");
        let access = |key: &str| crate::serve::surface::Access::of(Arc::clone(&w.p.data), Some(key), true).unwrap();
        let route = |key: &str, args: Value| crate::serve::collective::rooms(&access(key), &chat, &args);

        let page = route(&one, json!({})).unwrap();
        assert_eq!(page["rooms"].as_array().map(Vec::len), Some(1), "{page}");
        let shown = &page["rooms"][0];
        assert_eq!(shown["room"]["id"], json!(room_id));
        let people = shown["people"].as_array().unwrap();
        assert_eq!(people.len(), 2);
        assert!(people.iter().all(|p| p.get("photo").is_none() && p["name"].is_string() && p["removed"] == json!(false)), "photos come from the person route, never inside every room read: {page}");
        let lines = shown["said"].as_array().unwrap();
        assert_eq!(lines.iter().map(|l| l["text"].as_str().unwrap()).collect::<Vec<_>>(), ["Önceliğiniz ne?", "Ölçüm.", "Hız."]);
        assert!(lines[0]["speaker"].is_null(), "the caller's own lines carry no id");
        assert_eq!(lines[1]["speaker"], json!(w.id(0)));
        let tracked: Vec<String> = shown["messages"].as_array().unwrap().iter().map(|m| m["id"].as_str().unwrap().to_string()).collect();
        let asked: Vec<String> = lines[0]["asked"].as_array().unwrap().iter().map(|m| m.as_str().unwrap().to_string()).collect();
        assert_eq!(asked.len(), 2, "each line the caller wrote names the messages that carried it");
        assert!(asked.iter().all(|a| tracked.contains(a)));
        assert!(lines[1]["asked"].as_array().unwrap().is_empty() && lines[1]["message"].is_string(), "a reply names its reply id, never messages of its own");
        assert_eq!((shown["moreBefore"].as_bool(), shown["moreAfter"].as_bool()), (Some(false), Some(false)));

        threads::set_money(&w.p.data.conn().unwrap(), &asked[0], None, Some(C), crate::commands::now_ms() + 5).unwrap();
        let since = page["changedAt"].as_i64().unwrap();
        let changed = route(&one, json!({ "changed_after": since + 1 })).unwrap();
        let moved: Vec<&str> = changed["rooms"][0]["messages"].as_array().unwrap().iter().map(|m| m["id"].as_str().unwrap()).collect();
        assert_eq!(moved, [asked[0].as_str()], "only what changed since the last read comes back");
        assert!(changed["changedAt"].as_i64().unwrap() > since);

        rooms::change(&w.p.state, &w.p.data, &room, Change { add: &[], remove: &[w.id(1)] }).await.unwrap();
        let conversation = rooms::member(&w.p.data.conn().unwrap(), &room.id, &w.id(1)).unwrap().unwrap().conversation;
        rooms::heard(&w.p.data.conn().unwrap(), &Heard { peer: &w.id(1), conversation: &conversation, text: "Çıktıktan sonra.", files: &["f".repeat(32)], reply: &talk::new_id(), delivered: false }, crate::commands::now_ms()).unwrap();

        let newest = route(&one, json!({ "limit": "2" })).unwrap();
        let newest = &newest["rooms"][0];
        let texts = |page: &Value| page["said"].as_array().unwrap().iter().map(|l| l["text"].as_str().unwrap().to_string()).collect::<Vec<_>>();
        assert_eq!(texts(newest), ["Hız.", "Çıktıktan sonra."], "the newest page comes first");
        assert_eq!(newest["moreBefore"], json!(true));
        let late = &newest["said"][1];
        assert_eq!((late["hidden"].as_bool(), late["files"].as_u64()), (Some(true), Some(1)), "what someone wrote after leaving is the caller's to see, with how many files it had");
        assert!(newest["people"].as_array().unwrap().iter().any(|p| p["peer"] == json!(w.id(1)) && p["removed"] == json!(true)), "someone taken out stays listed as taken out");
        assert_eq!(newest["spentMicro"].as_i64(), Some(C));
        let first = newest["said"][0]["seq"].as_i64().unwrap();
        let older = route(&one, json!({ "limit": 2, "before_seq": first })).unwrap();
        assert_eq!(texts(&older["rooms"][0]), ["Önceliğiniz ne?", "Ölçüm."]);
        assert_eq!(older["rooms"][0]["moreBefore"], json!(false), "the oldest page says nothing came before it");
        let start = older["rooms"][0]["said"][0]["seq"].as_i64().unwrap();
        let newer = route(&one, json!({ "limit": 2, "after_seq": start })).unwrap();
        assert_eq!((texts(&newer["rooms"][0]), newer["rooms"][0]["moreAfter"].as_bool()), (vec!["Ölçüm.".to_string(), "Hız.".to_string()], Some(true)), "a live read walks forward without a gap");
        let last = newest["said"][1]["seq"].as_i64().unwrap();
        let caught_up = route(&one, json!({ "after_seq": last })).unwrap();
        assert!(caught_up["rooms"][0]["said"].as_array().unwrap().is_empty() && caught_up["rooms"][0]["moreAfter"] == json!(false));

        assert_eq!(route(&two, json!({})).unwrap_err().status, 404, "another key can't find the room");
        let app_chat = crate::chat::store::create_session(&w.p.data.conn().unwrap(), "Uygulama", 1).unwrap().id;
        assert_eq!(crate::serve::collective::rooms(&access(&one), &app_chat, &json!({})).unwrap_err().status, 404, "an app chat is never an engram chat of a key");
        for bad in [json!({ "before_seq": "x" }), json!({ "after_seq": -1 }), json!({ "changed_after": "1.5" })] {
            let refused = route(&one, bad.clone()).unwrap_err();
            assert_eq!((refused.status, refused.code), (400, "invalid_request"), "{bad}");
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn deleting_a_room_cancels_every_conversation_in_it_including_people_taken_out() {
        let w = room_world("room-delete", &["Ayşe Kaya", "Mert Yıldız"]).await;
        let room = new_room(&w, "h2a", C);
        sent(&ask(&w, &room, &[w.id(0), w.id(1)], "Soru").await);
        rooms::change(&w.p.state, &w.p.data, &room, Change { add: &[], remove: &[w.id(1)] }).await.unwrap();
        crate::collective::outgoing::forget_session(&w.p.state, &w.p.data, &room.session_id).await.unwrap();
        let mut cancelled: Vec<String> = w.fake.seen("DELETE", "/v1/conversations/{id}").iter().map(|s| s.path.clone()).collect();
        cancelled.sort();
        let mut wanted: Vec<String> = rooms::members(&w.p.data.conn().unwrap(), &room.id).unwrap().iter().map(|m| collective_protocol::conversations::paths::conversation(&m.conversation)).collect();
        wanted.sort();
        assert_eq!(cancelled, wanted, "the chat deletion rule runs for every conversation in the room, and the server closes their offers");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_room_message_arrives_as_one_turn_with_the_room_and_what_was_said_in_it() {
        let w = room_world("room-incoming", &["Ayşe Kaya"]).await;
        let them = w.people[0].1.clone();
        let files = vec![(FileHead { name: "plan.md".into(), mime: "text/markdown".into(), size: 4, kind: None }, b"plan".to_vec())];
        let staged = rooms::stage_all(&them, &crate::chat::store::create_session(&them.conn().unwrap(), "Gelen", 1).unwrap().id, files).await;
        assert_eq!(staged.len(), 1);
        let head = RoomHead { id: "r".repeat(32), people: vec![RoomPerson { id: w.id(0), name: "Ayşe Kaya".into(), specters: vec!["Expert".into()] }, RoomPerson { id: "b".repeat(32), name: "Mert".into(), specters: vec!["Probe".into()] }], to: vec![w.id(0)], said: vec![RoomLine { from: "b".repeat(32), name: "Mert".into(), to: Vec::new(), text: "Ekledim.".into(), files: vec![0], delivered: false, at: 1 }], own: 0, pieces: Vec::new() };
        let origin = rooms::origin_of(&head, &w.id(0), &w.p.id, "Deniz Aksu", &staged);
        assert_eq!(origin["me"], json!(w.id(0)));
        assert_eq!(origin["said"][0]["files"][0]["name"], "plan.md", "the files of a line stay with the line");
        let conn = them.conn().unwrap();
        let session = crate::chat::store::create_session(&conn, "Deniz", 2).unwrap().id;
        rooms::seen_in(&conn, &head.id, &w.p.id, &session, &head.people, 3).unwrap();
        let seen = rooms::in_room_of_session(&conn, &session).unwrap().unwrap();
        assert_eq!((seen.caller.as_str(), seen.people.len()), (w.p.id.as_str(), 2), "the owner reads it under Gelen as a room");
    }

    async fn ask_direct(w: &RoomWorld, app: &tauri::App<tauri::test::MockRuntime>, session: &str, args: Value) -> (bool, String) {
        use tauri::Manager;
        let caller = Caller::Chat(session.to_string());
        let handle = app.handle().clone();
        let ctx = crate::agent::tools::Ctx { data: &w.p.data, caller: &caller, search: None, app: Some(&handle) };
        let state = handle.state::<crate::state::AppState>();
        let r = crate::tools::collective_rooms::ask(&ctx, &state, &args).await;
        (r.is_error != Some(true), r.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n"))
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn payments_over_the_limit_are_asked_together_and_a_no_sends_to_nobody() {
        let w = room_world("room-pay", &["Ayşe Kaya", "Mert Yıldız", "Can Öztürk"]).await;
        let app = attach_tools(&w);
        let room = new_room(&w, "a2a", 0);
        let conn = w.p.data.conn().unwrap();
        conn.execute("UPDATE collective_room_people SET price_micro = ?2 WHERE peer = ?1", rusqlite::params![w.id(0), 2 * C]).unwrap();
        conn.execute("UPDATE collective_room_people SET price_micro = ?2 WHERE peer = ?1", rusqlite::params![w.id(1), 5 * C]).unwrap();
        drop(conn);
        let hub = w.p.state.tools_for(&w.p.id).unwrap();
        let decider = {
            let hub = hub.clone();
            tokio::spawn(async move {
                loop {
                    if let Some(first) = hub.approvals().pending().into_iter().next() {
                        hub.approvals().decide(&first.id, crate::tools::approval::Choice::Deny);
                        return first;
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(10)).await;
                }
            })
        };
        let (ok, said) = ask_direct(&w, &app, &room.session_id, json!({ "room_id": room.id, "to": "all", "message": "Fiyatlı soru" })).await;
        assert!(!ok && said.contains(&crate::t!("core.collective.rooms.pay_denied")), "{said}");
        let asked = decider.await.unwrap();
        assert!(asked.detail.contains("Ayşe Kaya") && asked.detail.contains("Mert Yıldız") && !asked.detail.contains("Can Öztürk"), "one approval for every payment over the limit, a free one isn't asked about: {}", asked.detail);
        assert_eq!(asked.suggestion.as_deref(), Some((5 * C).to_string().as_str()), "\"don't ask again up to\" goes to the highest of them");
        assert!(w.sends.lock().unwrap().is_empty(), "a refused payment sends to nobody");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_clone_writing_to_its_own_room_spends_only_from_the_chain_budget() {
        let w = room_world("room-chain", &["Ayşe Kaya", "Mert Yıldız"]).await;
        let app = attach_tools(&w);
        let caller = "f".repeat(32);
        let conn = w.p.data.conn().unwrap();
        let session = crate::chat::store::create_session(&conn, "Gelen", 1).unwrap().id;
        threads::add_thread(&conn, &threads::Thread { direction: "in".into(), peer: caller.clone(), conversation: "9".repeat(32), kind: "in".into(), session_id: session.clone(), specters: vec!["expert".into()], created_at: 1 }).unwrap();
        let chain = "8".repeat(32);
        threads::track(&conn, NewTracked { id: &chain, direction: "in", peer: &caller, conversation: &"9".repeat(32), session_id: &session, chat_message: None, specters: &["expert".to_string()], price_micro: 5 * C, state: "processing" }, 1).unwrap();
        threads::set_chain(&conn, &chain, &chain).unwrap();
        let room = rooms::create(&conn, &session, "a2a", 1).unwrap();
        for ((id, _), name) in w.people.iter().zip(&w.names) {
            rooms::join(&conn, &room, &Joining { peer: id, specters: &["expert".to_string()], names: &["Expert".to_string()], price_micro: 2 * C }, 1).unwrap();
            threads::remember(&conn, id, name, None, 1).unwrap();
        }
        drop(conn);
        let (ok, said) = ask_direct(&w, &app, &session, json!({ "room_id": room.id, "to": "all", "message": "Parçalar hazır mı?" })).await;
        assert!(!ok && said.contains(&crate::collective::format_credits(collective_protocol::conversations::owner_share(5 * C))), "2 + 2 credits and a credit each for the replies don't fit 80% of 5: {said}");
        assert!(w.sends.lock().unwrap().is_empty(), "over the budget, the message goes to nobody");
        let (ok, said) = ask_direct(&w, &app, &session, json!({ "room_id": room.id, "to": [w.id(0)], "message": "Yalnız sen" })).await;
        assert!(ok, "one fits: {said}");
        let went = threads::tracked_in(&w.p.data.conn().unwrap(), &session).unwrap().into_iter().filter(|t| t.direction == "out").collect::<Vec<_>>();
        assert_eq!(went.len(), 1);
        assert_eq!(threads::chain_of(&w.p.data.conn().unwrap(), &went[0].id).as_deref(), Some(chain.as_str()), "the room message is paid from the chain");
        let conn = w.p.data.conn().unwrap();
        conn.execute("UPDATE collective_messages SET price_micro = 0 WHERE id = ?1", [&chain]).unwrap();
        drop(conn);
        let (ok, said) = ask_direct(&w, &app, &session, json!({ "room_id": room.id, "to": [w.id(1)], "message": "Ücretsiz" })).await;
        assert!(!ok && said.contains(&crate::t!("core.collective.rooms.free")), "a free Specter has no budget to spend: {said}");
    }
}
