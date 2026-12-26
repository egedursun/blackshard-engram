use std::sync::Arc;

use collective_protocol::api::MICRO_PER_CREDIT as C;
use collective_protocol::offers::OfferState;
use serde_json::{json, Value};
use tauri::Manager;

use super::letters::Letter;
use super::offer_tests::integration::{call, json_in, until, world, World};
use super::offer_tests::{hex, wire, CONVERSATION, OTHER};
use super::offers;
use super::testkit;
use super::threads::{self, NewTracked, Thread};
use super::turns::testing as turns;
use crate::agent::Caller;
use crate::serve::surface::Access;

fn key(w: &World, name: &str) -> (String, String) {
    let made = crate::serve::store::create_key(
        &w.caller.conn().unwrap(),
        name,
        crate::serve::store::KeyLimits {
            rate_limit: None,
            expires_at: None,
        },
        1,
    )
    .unwrap();
    (made.key.id, made.secret)
}

fn api(key: &str) -> Caller {
    Caller::Api(crate::agent::SpeakerCell::bound(
        None,
        false,
        String::new(),
        key,
    ))
}

fn access(w: &World, key: &str) -> Access {
    Access::of(Arc::clone(&w.caller), Some(key), true).unwrap()
}

async fn contact(w: &World, caller: Caller, to: &str, extra: Value) -> (bool, Value, String) {
    let mut args = json!({ "to": to, "specters": ["expert"], "message": "Merhaba", "price": 1 });
    if let (Some(args), Some(extra)) = (args.as_object_mut(), extra.as_object()) {
        args.extend(extra.clone());
    }
    let (ok, said) = call(w, &w.caller, caller, "engram_contact", args).await;
    (ok, json_in(&said), said)
}

fn owner_key(w: &World) -> String {
    hex::encode(
        crate::collective::talk::Me::of(&w.owner.state, &w.owner.data)
            .unwrap()
            .key
            .verifying_key()
            .to_bytes(),
    )
}

fn caller_key(w: &World) -> String {
    hex::encode(
        crate::collective::talk::Me::of(&w.owner.state, &w.caller)
            .unwrap()
            .key
            .verifying_key()
            .to_bytes(),
    )
}

fn conversation_of(w: &World, message: &str) -> String {
    threads::tracked(&w.caller.conn().unwrap(), message)
        .unwrap()
        .unwrap()
        .conversation
}

async fn outbox(w: &World, events: Vec<collective_protocol::conversations::Event>) {
    let before = w.fake.seen("POST", "/v1/outbox/*").len();
    let count = events.len();
    w.fake.json(
        "GET",
        collective_protocol::conversations::paths::OUTBOX,
        json!({ "events": events }),
    );
    crate::collective::outgoing::kick(w.app.handle(), Arc::clone(&w.caller));
    until("the outbox to be read", || {
        w.fake.seen("POST", "/v1/outbox/*").len() >= before + count
    })
    .await;
    w.fake.json(
        "GET",
        collective_protocol::conversations::paths::OUTBOX,
        json!({ "events": [] }),
    );
}

async fn reply_event(
    w: &World,
    n: i64,
    message: &str,
    letter: &Letter,
) -> (collective_protocol::conversations::Event, String) {
    let owner_me = crate::collective::talk::Me::of(&w.owner.state, &w.owner.data).unwrap();
    let reply = crate::collective::talk::reply(&owner_me, message, &caller_key(w), letter)
        .await
        .unwrap();
    let event = collective_protocol::conversations::Event {
        id: n,
        message: message.into(),
        conversation: conversation_of(w, message),
        with: w.owner.id.clone(),
        at: n,
        happened: collective_protocol::conversations::Happened::Reply {
            reply: reply.clone(),
            bytes: 0,
            parts: 1,
            from_key: owner_key(w),
        },
    };
    (event, reply)
}

fn sent_in(session: &str) -> Vec<turns::Sent> {
    turns::sent()
        .into_iter()
        .filter(|s| s.session == session)
        .collect()
}

fn refused(r: crate::serve::surface::Done<Value>) -> u16 {
    r.err().map(|e| e.status).unwrap_or(200)
}

fn key_chat(w: &World, key: Option<&str>, conversation: &str, n: usize) -> (String, String) {
    let conn = w.caller.conn().unwrap();
    let chat = crate::chat::store::create_session(&conn, "Selin · API", 1)
        .unwrap()
        .id;
    if let Some(key) = key {
        crate::serve::store::own_chat(&conn, &chat, key, None, 1).unwrap();
    }
    threads::add_thread(
        &conn,
        &Thread {
            direction: "out".into(),
            peer: w.owner.id.clone(),
            conversation: conversation.into(),
            kind: "a2a".into(),
            session_id: chat.clone(),
            specters: vec!["expert".into()],
            created_at: 1,
        },
    )
    .unwrap();
    threads::remember(&conn, &w.owner.id, "Selin Uzman", None, 1).unwrap();
    let message = hex(n);
    threads::track(
        &conn,
        NewTracked {
            id: &message,
            direction: "out",
            peer: &w.owner.id,
            conversation,
            session_id: &chat,
            chat_message: None,
            specters: &["expert".to_string()],
            price_micro: C,
            state: "answered",
        },
        2,
    )
    .unwrap();
    (chat, message)
}

#[tokio::test(flavor = "multi_thread")]
async fn two_keys_writing_to_one_person_get_two_chats_and_each_reads_only_its_own_reply() {
    let w = world("keys-two").await;
    offers::set_pay_limit(&w.caller, 5 * C).unwrap();
    let ((a, _), (b, _)) = (key(&w, "Dünya A"), key(&w, "Dünya B"));
    let (ok, first, said) = contact(
        &w,
        api(&a),
        &w.owner.id,
        json!({ "message": "A'dan merhaba" }),
    )
    .await;
    assert!(ok, "{said}");
    let (ok, second, said) = contact(
        &w,
        api(&b),
        &w.owner.id,
        json!({ "message": "B'den merhaba" }),
    )
    .await;
    assert!(ok, "{said}");
    let (chat_a, chat_b) = (
        first["chat_id"].as_str().unwrap().to_string(),
        second["chat_id"].as_str().unwrap().to_string(),
    );
    assert_ne!(
        chat_a, chat_b,
        "each key gets its own chat with the same person"
    );
    assert!(
        first["conversation"].is_string() && first["message_id"].is_string(),
        "the result keeps its fields: {first}"
    );
    {
        let conn = w.caller.conn().unwrap();
        assert_eq!(
            crate::serve::store::chat_owner(&conn, &chat_a).as_deref(),
            Some(a.as_str())
        );
        assert_eq!(
            crate::serve::store::chat_owner(&conn, &chat_b).as_deref(),
            Some(b.as_str())
        );
    }
    let (event, _) = reply_event(
        &w,
        1,
        first["message_id"].as_str().unwrap(),
        &Letter::text("A'ya cevap"),
    )
    .await;
    outbox(&w, vec![event]).await;
    until("the agent's reaction in A's chat", || {
        !sent_in(&chat_a).is_empty()
    })
    .await;
    assert!(
        sent_in(&chat_b).is_empty(),
        "B's chat hears nothing of A's reply"
    );
    let (seen_a, seen_b) = (access(&w, &a), access(&w, &b));
    let read = crate::serve::surface::messages(
        w.app.handle(),
        &seen_a,
        &chat_a,
        &json!({ "after_seq": 0 }),
    )
    .unwrap();
    let texts: Vec<String> = read["messages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| {
            m["text"]
                .as_str()
                .filter(|t| !t.is_empty())
                .or_else(|| m["content"]["blocks"][0]["text"].as_str())
                .unwrap_or("")
                .to_string()
        })
        .collect();
    assert!(
        read["messages"]
            .as_array()
            .unwrap()
            .iter()
            .any(|m| m["content"]["origin"]["kind"] == "collective_reply"),
        "the reply comes with its origin"
    );
    assert!(
        texts.iter().any(|t| t == "A'ya cevap") && texts.iter().any(|t| t.starts_with("Cevap: ")),
        "the key reads the reply and the agent's reaction by chat_id: {texts:?}"
    );
    assert_eq!(
        crate::serve::surface::messages(w.app.handle(), &seen_b, &chat_a, &json!({}))
            .unwrap_err()
            .status,
        404,
        "another key never reads it"
    );
    let listed = crate::serve::surface::chats(&seen_b, &json!({ "tab": "all" })).unwrap();
    let ids: Vec<&str> = listed["conversations"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|c| c["id"].as_str())
        .collect();
    assert!(
        ids.contains(&chat_b.as_str()) && !ids.contains(&chat_a.as_str()),
        "{ids:?}"
    );
    let owners = crate::serve::surface::chats(&seen_a, &json!({})).unwrap();
    assert!(
        !owners["conversations"]
            .as_array()
            .unwrap()
            .iter()
            .any(|c| c["id"].as_str() == Some(chat_b.as_str())),
        "an unbound key's chat list skips another key's engram chat too"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_same_key_continues_its_chat_and_another_keys_conversation_is_refused_without_a_charge()
{
    let w = world("keys-continue").await;
    offers::set_pay_limit(&w.caller, 5 * C).unwrap();
    let ((a, _), (b, _)) = (key(&w, "Dünya A"), key(&w, "Dünya B"));
    let (_, first, _) = contact(&w, api(&a), &w.owner.id, json!({})).await;
    let (ok, again, said) = contact(
        &w,
        api(&a),
        &w.owner.id,
        json!({ "message": "Bir şey daha" }),
    )
    .await;
    assert!(ok, "{said}");
    assert_eq!(
        (again["chat_id"].as_str(), again["conversation"].as_str()),
        (first["chat_id"].as_str(), first["conversation"].as_str()),
        "the same key goes on in the same chat"
    );
    let posted = w
        .fake
        .seen("POST", collective_protocol::conversations::paths::MESSAGES)
        .len();
    let tracked: i64 = w
        .caller
        .conn()
        .unwrap()
        .query_row("SELECT COUNT(*) FROM collective_messages", [], |r| r.get(0))
        .unwrap();
    let (ok, _, said) = contact(
        &w,
        api(&b),
        &w.owner.id,
        json!({ "conversation": first["conversation"] }),
    )
    .await;
    assert!(
        !ok && said.contains(&crate::t!(
            "core.collective.tools.contact_conversation_missing"
        )),
        "{said}"
    );
    assert_eq!(
        w.fake
            .seen("POST", collective_protocol::conversations::paths::MESSAGES)
            .len(),
        posted,
        "nothing is sent"
    );
    let after: i64 = w
        .caller
        .conn()
        .unwrap()
        .query_row("SELECT COUNT(*) FROM collective_messages", [], |r| r.get(0))
        .unwrap();
    assert_eq!(after, tracked, "nothing is held or charged");
    let legacy = crate::chat::store::create_session(&w.caller.conn().unwrap(), "Eski", 1)
        .unwrap()
        .id;
    {
        let conn = w.caller.conn().unwrap();
        threads::add_thread(
            &conn,
            &Thread {
                direction: "out".into(),
                peer: w.owner.id.clone(),
                conversation: OTHER.into(),
                kind: "a2a".into(),
                session_id: legacy.clone(),
                specters: vec!["expert".into()],
                created_at: 9_999_999_999_999,
            },
        )
        .unwrap();
        let content = json!({ "blocks": [], "origin": { "kind": "remote_contact", "via": "api" } });
        crate::chat::store::insert_message(
            &conn,
            crate::chat::store::NewMessage {
                session_id: &legacy,
                role: "assistant",
                content: &content,
                status: "done",
                parent_session: None,
                model: None,
                provider: None,
                now: 3,
            },
        )
        .unwrap();
    }
    let (ok, fresh, said) = contact(&w, api(&b), &w.owner.id, json!({})).await;
    assert!(ok, "{said}");
    assert_ne!(
        fresh["chat_id"].as_str(),
        Some(legacy.as_str()),
        "a chat without a key is never continued"
    );
    assert_eq!(
        refused(crate::serve::surface::conversation(
            w.app.handle(),
            &access(&w, &b),
            &legacy
        )),
        404,
        "and stays in the app only"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_received_file_downloads_with_its_own_key_and_never_with_another() {
    let w = world("keys-files").await;
    let ((a, secret_a), (_, secret_b)) = (key(&w, "Dünya A"), key(&w, "Dünya B"));
    let (chat, message) = key_chat(&w, Some(&a), CONVERSATION, 300);
    let (app_chat, _) = key_chat(&w, None, OTHER, 301);
    let file = |session: &str, name: &str| {
        let owner = crate::agent::Owner {
            source: crate::agent::Source::Chat,
            session: Some(session.to_string()),
            speaker: None,
        };
        crate::chat::ingest(&w.caller, &owner, name, "text/plain", b"rapor icerigi").unwrap()
    };
    let (sent, unlisted, elsewhere) = (
        file(&chat, "rapor.txt"),
        file(&chat, "baska.txt"),
        file(&app_chat, "uygulama.txt"),
    );
    {
        let conn = w.caller.conn().unwrap();
        for (session, kept) in [(&chat, &sent), (&app_chat, &elsewhere)] {
            let content = json!({ "text": "Ekte", "attachments": [{ "id": kept.id, "name": kept.name }], "origin": { "kind": "collective_reply", "peer": w.owner.id, "message": message, "reply": hex(302) } });
            crate::chat::store::insert_message(
                &conn,
                crate::chat::store::NewMessage {
                    session_id: session,
                    role: "user",
                    content: &content,
                    status: "done",
                    parent_session: None,
                    model: None,
                    provider: None,
                    now: 3,
                },
            )
            .unwrap();
        }
    }
    let (base, _) = crate::serve::serve_for_test(w.app.handle().clone(), &w.caller).await;
    let http = reqwest::Client::new();
    let get = |id: String, secret: String| {
        let (http, base) = (http.clone(), base.clone());
        async move {
            http.get(format!("{base}/v1/files/{id}.txt"))
                .bearer_auth(secret)
                .send()
                .await
                .unwrap()
        }
    };
    let own = get(sent.id.clone(), secret_a.clone()).await;
    assert_eq!(own.status(), 200);
    assert_eq!(
        own.bytes().await.unwrap().as_ref(),
        b"rapor icerigi",
        "the engram's file comes with the chat's own key"
    );
    assert_eq!(
        get(sent.id.clone(), secret_b.clone()).await.status(),
        404,
        "another key gets nothing"
    );
    assert_eq!(
        get(unlisted.id.clone(), secret_a.clone()).await.status(),
        404,
        "only files an engram sent in that chat"
    );
    assert_eq!(
        get(elsewhere.id.clone(), secret_a.clone()).await.status(),
        404,
        "a file in an app chat stays in the app"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn two_robots_of_one_key_write_to_two_people_in_two_chats_and_the_work_chat_stays_empty() {
    let w = world("keys-robots").await;
    offers::set_pay_limit(&w.caller, 5 * C).unwrap();
    let third_id = hex(900);
    let third_key = owner_key(&w);
    let id = third_id.clone();
    w.fake.on("GET", &format!("/v1/profiles/{id}"), move |_| {
        testkit::ok(
            json!({ "id": id, "name": "Ayla Kaya", "photo": null, "public_key": third_key }),
        )
    });
    let (a, _) = key(&w, "Dünya A");
    let work = crate::serve::store::work_session(&w.caller.conn().unwrap(), &a, None, 1).unwrap();
    let (ok, one, said) = contact(
        &w,
        Caller::Agent(work.clone(), "r1-0".into()),
        &w.owner.id,
        json!({}),
    )
    .await;
    assert!(ok, "{said}");
    let (ok, two, said) = contact(
        &w,
        Caller::Agent(work.clone(), "r1-1".into()),
        &third_id,
        json!({}),
    )
    .await;
    assert!(ok, "{said}");
    let (one, two) = (
        one["chat_id"].as_str().unwrap().to_string(),
        two["chat_id"].as_str().unwrap().to_string(),
    );
    assert_ne!(one, two);
    let conn = w.caller.conn().unwrap();
    for chat in [&one, &two] {
        assert_ne!(chat, &work);
        assert_eq!(
            crate::serve::store::chat_owner(&conn, chat).as_deref(),
            Some(a.as_str()),
            "each robot's chat belongs to the key that started the job"
        );
    }
    assert!(
        threads::agent_threads(&conn, &work).unwrap().is_empty(),
        "no thread lands in the work chat"
    );
    assert!(
        crate::chat::store::messages(&conn, &work)
            .unwrap()
            .is_empty(),
        "and nothing is written there"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn another_key_can_never_answer_an_offer_and_the_owning_key_can() {
    let w = world("keys-offer").await;
    offers::set_pay_limit(&w.caller, 50 * C).unwrap();
    let ((a, _), (b, _)) = (key(&w, "Dünya A"), key(&w, "Dünya B"));
    let (chat, _) = key_chat(&w, Some(&a), CONVERSATION, 400);
    let offer_for = |n: usize| {
        let offer = wire(
            &hex(n),
            CONVERSATION,
            &w.owner.id,
            &w.caller_id,
            OfferState::Open,
            2 * C,
            1_000 + n as i64,
        );
        w.server.offers.lock().unwrap().push(offer.clone());
        let conn = w.caller.conn().unwrap();
        offers::upsert(&conn, &offer).unwrap();
        offers::keep_spec(&conn, &hex(n), "Raporu yaz.", None, Some(&chat)).unwrap();
        hex(n)
    };
    let first = offer_for(401);
    let (ok, said) = call(
        &w,
        &w.caller,
        api(&b),
        "engram_offer_accept",
        json!({ "offer": first }),
    )
    .await;
    assert!(
        !ok && said == crate::t!("core.collective.offers.errors.not_here"),
        "{said}"
    );
    let (ok, said) = call(
        &w,
        &w.caller,
        api(&b),
        "engram_offer_decline",
        json!({ "offer": first }),
    )
    .await;
    assert!(
        !ok && said == crate::t!("core.collective.offers.errors.not_here"),
        "{said}"
    );
    assert_eq!(
        refused(crate::serve::collective::accept(w.app.handle(), &access(&w, &b), &first).await),
        404
    );
    assert!(
        w.fake
            .seen("POST", &collective_protocol::offers::paths::accept(&first))
            .is_empty(),
        "nothing reaches Collective"
    );
    let (ok, said) = call(
        &w,
        &w.caller,
        api(&a),
        "engram_offer_accept",
        json!({ "offer": first }),
    )
    .await;
    assert!(ok, "the key whose chat it is may accept: {said}");
}

#[tokio::test(flavor = "multi_thread")]
async fn notices_and_replies_that_come_while_the_agent_works_wait_and_run_in_order_once_each() {
    let w = world("keys-busy").await;
    let (a, _) = key(&w, "Dünya A");
    let (chat, dropped) = key_chat(&w, Some(&a), CONVERSATION, 500);
    let replied: Vec<String> = (501..504).map(hex).collect();
    {
        let conn = w.caller.conn().unwrap();
        threads::set_state(&conn, &dropped, "queued", None, 2).unwrap();
        for id in &replied {
            threads::track(
                &conn,
                NewTracked {
                    id,
                    direction: "out",
                    peer: &w.owner.id,
                    conversation: CONVERSATION,
                    session_id: &chat,
                    chat_message: None,
                    specters: &["expert".to_string()],
                    price_micro: C,
                    state: "processing",
                },
                2,
            )
            .unwrap();
        }
    }
    let state = w.app.handle().state::<crate::state::AppState>();
    let turn = state.chat.begin(&chat, &w.caller_id).unwrap();
    let mut events = vec![collective_protocol::conversations::Event {
        id: 1,
        message: dropped.clone(),
        conversation: CONVERSATION.into(),
        with: w.owner.id.clone(),
        at: 1,
        happened: collective_protocol::conversations::Happened::Dropped {
            reason: collective_protocol::conversations::DropReason::Unreachable,
            refunded_micro: C,
            price_micro: None,
        },
    }];
    for (n, id) in replied.iter().enumerate() {
        events.push(
            reply_event(&w, n as i64 + 2, id, &Letter::text(format!("Cevap {n}")))
                .await
                .0,
        );
    }
    outbox(&w, events.clone()).await;
    assert!(
        sent_in(&chat).is_empty(),
        "nothing starts while the agent works"
    );
    assert_eq!(
        crate::collective::turns::queued(&w.caller, &chat),
        4,
        "all four wait, none is lost"
    );
    drop(turn);
    until("all four turns", || sent_in(&chat).len() >= 4).await;
    let kinds: Vec<(String, String)> = sent_in(&chat)
        .iter()
        .map(|s| {
            (
                s.origin.as_ref().unwrap()["kind"]
                    .as_str()
                    .unwrap()
                    .to_string(),
                s.text.clone(),
            )
        })
        .collect();
    assert_eq!(
        kinds,
        vec![
            (
                "collective_dropped".to_string(),
                crate::t!("ai.chat.collective_dropped", name = "Selin Uzman")
            ),
            ("collective_reply".into(), "Cevap 0".into()),
            ("collective_reply".into(), "Cevap 1".into()),
            ("collective_reply".into(), "Cevap 2".into())
        ],
        "each runs its own turn, in the order they came"
    );
    outbox(&w, events[1..].to_vec()).await;
    tokio::time::sleep(std::time::Duration::from_millis(1_500)).await;
    assert_eq!(
        sent_in(&chat).len(),
        4,
        "a retried reply is never delivered twice"
    );
    let conn = w.caller.conn().unwrap();
    for (n, id) in replied.iter().enumerate() {
        assert_eq!(
            threads::exchange(&conn, id).unwrap().1,
            format!("Cevap {n}"),
            "and is recorded once"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn every_collective_route_answers_only_for_the_keys_own_chat() {
    let w = world("keys-routes").await;
    w.fake.json("POST", collective_protocol::discovery::paths::INSPECT, json!({ "people": [{ "id": w.owner.id, "found": true, "name": "Selin Uzman", "photo": null, "specters": [{ "id": "expert", "kind": "custom", "name": "Hukuk danışmanı", "card": "", "price_micro": C, "model": null, "workspace": false, "prestige": null, "online": true }] }] }));
    offers::set_pay_limit(&w.caller, 50 * C).unwrap();
    w.fake.json("DELETE", "/v1/messages/*", Value::Null);
    w.fake.json(
        "POST",
        collective_protocol::api::paths::COMPLAINTS,
        json!({ "reference": "R-1", "verified": 0 }),
    );
    w.fake.json(
        "PUT",
        &collective_protocol::conversations::paths::blocks(&w.caller_id),
        Value::Null,
    );
    let ((a, _), (b, _)) = (key(&w, "Dünya A"), key(&w, "Dünya B"));
    let (chat, answered) = key_chat(&w, Some(&a), CONVERSATION, 600);
    let (app_chat, app_answered) = key_chat(&w, None, OTHER, 601);
    let incoming = {
        let conn = w.caller.conn().unwrap();
        let session = crate::chat::store::create_session(&conn, "Gelen", 1)
            .unwrap()
            .id;
        crate::serve::store::own_chat(&conn, &session, &a, None, 1).unwrap();
        threads::add_thread(
            &conn,
            &Thread {
                direction: "in".into(),
                peer: w.owner.id.clone(),
                conversation: hex(602),
                kind: "in".into(),
                session_id: session.clone(),
                specters: vec!["expert".into()],
                created_at: 1,
            },
        )
        .unwrap();
        threads::track(
            &conn,
            NewTracked {
                id: &hex(603),
                direction: "in",
                peer: &w.owner.id,
                conversation: &hex(602),
                session_id: &session,
                chat_message: None,
                specters: &["expert".to_string()],
                price_micro: C,
                state: "answered",
            },
            2,
        )
        .unwrap();
        session
    };
    let waiting = |n: usize, session: &str, conversation: &str| {
        let conn = w.caller.conn().unwrap();
        threads::track(
            &conn,
            NewTracked {
                id: &hex(n),
                direction: "out",
                peer: &w.owner.id,
                conversation,
                session_id: session,
                chat_message: None,
                specters: &["expert".to_string()],
                price_micro: C,
                state: "queued",
            },
            3,
        )
        .unwrap();
        hex(n)
    };
    let (queued, app_queued) = (
        waiting(604, &chat, CONVERSATION),
        waiting(605, &app_chat, OTHER),
    );
    let offer = |n: usize, session: &str, conversation: &str| {
        let made = wire(
            &hex(n),
            conversation,
            &w.owner.id,
            &w.caller_id,
            OfferState::Open,
            2 * C,
            1_000 + n as i64,
        );
        w.server.offers.lock().unwrap().push(made.clone());
        let conn = w.caller.conn().unwrap();
        offers::upsert(&conn, &made).unwrap();
        offers::keep_spec(&conn, &hex(n), "İş", None, Some(session)).unwrap();
        hex(n)
    };
    let (to_accept, to_decline, app_offer) = (
        offer(606, &chat, CONVERSATION),
        offer(607, &chat, CONVERSATION),
        offer(608, &app_chat, OTHER),
    );
    let (mine, theirs) = (access(&w, &a), access(&w, &b));
    let app = w.app.handle();
    use crate::serve::collective as routes;

    for (label, session) in [
        ("another key", &chat),
        ("an incoming thread", &incoming),
        ("an app chat", &app_chat),
    ] {
        let who = if label == "another key" {
            &theirs
        } else {
            &mine
        };
        assert_eq!(
            refused(routes::conversations(app, who, session).await),
            404,
            "conversations, {label}"
        );
        assert_eq!(
            refused(routes::offer_list(app, who, session)),
            404,
            "offers, {label}"
        );
        assert_eq!(
            refused(routes::letters(who, session)),
            404,
            "letters, {label}"
        );
        assert_eq!(refused(routes::report(app, who, &json!({ "conversation": session, "peer": w.owner.id, "category": "other", "email": "a@b.co", "text": "Kötü", "letters": [] })).await), 404, "report, {label}");
    }
    assert_eq!(refused(routes::accept(app, &theirs, &to_accept).await), 404);
    assert_eq!(
        refused(routes::decline(app, &theirs, &to_decline).await),
        404
    );
    assert_eq!(
        refused(routes::accept(app, &mine, &app_offer).await),
        404,
        "an offer in an app chat stays in the app"
    );
    assert_eq!(
        refused(routes::rate(app, &theirs, &answered, &json!({ "score": 4 })).await),
        404
    );
    assert_eq!(
        refused(routes::rate(app, &mine, &app_answered, &json!({ "score": 4 })).await),
        404
    );
    assert_eq!(
        refused(routes::rate(app, &mine, &hex(603), &json!({ "score": 4 })).await),
        404,
        "an incoming message is never rated by a key"
    );
    assert_eq!(refused(routes::cancel(app, &theirs, &queued).await), 404);
    assert_eq!(refused(routes::cancel(app, &mine, &app_queued).await), 404);

    let listed = routes::conversations(app, &mine, &chat).await.unwrap();
    assert_eq!(listed["specters"]["expert"]["name"].as_str(), Some("Hukuk danışmanı"), "the key gets the Specters' own names: {listed}");
    assert_eq!(
        listed["conversations"][0]["thread"]["conversation"].as_str(),
        Some(CONVERSATION)
    );
    assert_eq!(
        listed["conversations"][0]["messages"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(listed["owner"], json!(true));
    let shown = routes::offer_list(app, &mine, &chat).unwrap();
    assert_eq!(shown["offers"].as_array().unwrap().len(), 2);
    let accepted = routes::accept(app, &mine, &to_accept).await.unwrap();
    assert_eq!(
        (
            accepted["offer"]["state"].as_str(),
            accepted["offer"]["acceptedBy"].as_str()
        ),
        (Some("accepted"), Some("human"))
    );
    assert_eq!(
        refused(routes::accept(app, &mine, &to_accept).await),
        409,
        "an offer is accepted once"
    );
    let declined = routes::decline(app, &mine, &to_decline).await.unwrap();
    assert_eq!(declined["offer"]["state"].as_str(), Some("declined"));
    let rated = routes::rate(app, &mine, &answered, &json!({ "score": 4 }))
        .await
        .unwrap();
    assert_eq!(rated["message"]["rating"], json!(4));
    let cancelled = routes::cancel(app, &mine, &queued).await.unwrap();
    assert_eq!(cancelled["message"]["state"].as_str(), Some("cancelled"));
    assert_eq!(routes::letters(&mine, &chat).unwrap()["letters"], json!([]));
    let report = routes::report(app, &mine, &json!({ "conversation": chat, "peer": w.owner.id, "category": "other", "email": "a@b.co", "text": "Kötü", "letters": [] })).await.unwrap();
    assert_eq!(report["reference"].as_str(), Some("R-1"));
    assert_eq!(refused(routes::report(app, &mine, &json!({ "conversation": chat, "peer": w.caller_id, "category": "other", "email": "a@b.co", "text": "Kötü", "letters": [] })).await), 404, "only the chat's own person");

    let bound = key(&w, "Ayşe'nin").0;
    crate::serve::store::set_key_speaker(&w.caller.conn().unwrap(), &bound, Some("Ayşe")).unwrap();
    let person = access(&w, &bound);
    assert_eq!(
        refused(routes::settings(&person)),
        403,
        "a key bound to a person never reads the owner's settings"
    );
    assert_eq!(
        refused(routes::block(app, &person, &w.owner.id, &json!({ "blocked": true })).await),
        403,
        "nor blocks for the owner"
    );
    assert_eq!(
        routes::settings(&mine).unwrap()["payLimitMicro"],
        json!(50 * C)
    );
    let blocked = routes::block(app, &mine, &w.owner.id, &json!({ "blocked": true }))
        .await
        .unwrap();
    assert_eq!(blocked["blocked"], json!(true));
    assert!(
        threads::person(&w.caller.conn().unwrap(), &w.owner.id)
            .unwrap()
            .unwrap()
            .blocked
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_collective_change_reaches_only_the_key_that_owns_the_chat() {
    let w = world("keys-events").await;
    w.fake.json("DELETE", "/v1/messages/*", Value::Null);
    let ((a, _), (b, _)) = (key(&w, "Dünya A"), key(&w, "Dünya B"));
    let (chat, _) = key_chat(&w, Some(&a), CONVERSATION, 700);
    let (app_chat, _) = key_chat(&w, None, OTHER, 701);
    let queued = hex(702);
    let app_queued = hex(703);
    {
        let conn = w.caller.conn().unwrap();
        threads::track(
            &conn,
            NewTracked {
                id: &queued,
                direction: "out",
                peer: &w.owner.id,
                conversation: CONVERSATION,
                session_id: &chat,
                chat_message: None,
                specters: &["expert".to_string()],
                price_micro: C,
                state: "queued",
            },
            3,
        )
        .unwrap();
        threads::track(
            &conn,
            NewTracked {
                id: &app_queued,
                direction: "out",
                peer: &w.owner.id,
                conversation: OTHER,
                session_id: &app_chat,
                chat_message: None,
                specters: &["expert".to_string()],
                price_micro: C,
                state: "queued",
            },
            3,
        )
        .unwrap();
    }
    let state = w.app.handle().state::<crate::state::AppState>();
    crate::collective::outgoing::cancel(&state, &w.caller, &queued)
        .await
        .unwrap();
    crate::collective::outgoing::cancel(&state, &w.caller, &app_queued)
        .await
        .unwrap();
    let feed = crate::serve::feed::of(&w.caller_id);
    let collective = |access: &Access| {
        let visible = access.filter();
        feed.page(0, 500, &|i: &crate::serve::feed::Item| {
            i.data["resource"] == "collective" && visible(i)
        })
        .events
        .iter()
        .map(|i| i.conversation.clone().unwrap_or_default())
        .collect::<Vec<_>>()
    };
    assert_eq!(
        collective(&access(&w, &a)),
        vec![chat.clone()],
        "the owning key hears of its own chat only"
    );
    assert!(
        collective(&access(&w, &b)).is_empty(),
        "another key hears nothing"
    );
    assert!(
        feed.page(0, 500, &|i: &crate::serve::feed::Item| i.data["resource"]
            == "collective"
            && i.conversation.as_deref() == Some(app_chat.as_str()))
            .events
            .is_empty(),
        "an app chat's Collective activity never enters the feed"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn waiting_deliveries_survive_a_restart_and_run_once_each_in_order() {
    let w = world("keys-restart").await;
    let (a, _) = key(&w, "Dünya A");
    let (chat, _) = key_chat(&w, Some(&a), CONVERSATION, 800);
    let state = w.app.handle().state::<crate::state::AppState>();
    let turn = state.chat.begin(&chat, &w.caller_id).unwrap();
    let origin = |n: usize| json!({ "kind": "collective_reply", "conversation": CONVERSATION, "reply": hex(n) });
    crate::collective::turns::deliver(w.app.handle(), &state, Arc::clone(&w.caller), chat.clone(), "Birinci".into(), Vec::new(), Some(origin(801))).await.unwrap();
    assert_eq!(crate::collective::turns::queued(&w.caller, &chat), 1, "a delivery waiting behind a turn is written to the profile");
    drop(turn);
    until("the live line to finish", || crate::collective::turns::queued(&w.caller, &chat) == 0).await;
    assert_eq!(sent_in(&chat).len(), 1);
    crate::collective::turns::hold(&w.caller, &chat, "İkinci", origin(802));
    crate::collective::turns::hold(&w.caller, &chat, "Üçüncü", origin(803));
    assert_eq!(crate::collective::turns::queued(&w.caller, &chat), 2, "what a stopped app left behind is still there");
    crate::collective::turns::resume(w.app.handle(), &w.caller);
    crate::collective::turns::resume(w.app.handle(), &w.caller);
    until("the left-behind deliveries", || sent_in(&chat).len() >= 3).await;
    until("the queue to empty", || crate::collective::turns::queued(&w.caller, &chat) == 0).await;
    crate::collective::turns::resume(w.app.handle(), &w.caller);
    tokio::time::sleep(std::time::Duration::from_millis(1_500)).await;
    let texts: Vec<String> = sent_in(&chat).iter().map(|s| s.text.clone()).collect();
    assert_eq!(texts, vec!["Birinci".to_string(), "İkinci".into(), "Üçüncü".into()], "replayed in order, each once, however often the app resumes");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_key_reads_a_persons_public_name_and_photo_and_never_its_own_or_an_unknown_one() {
    let w = world("keys-person").await;
    let (a, _) = key(&w, "Dünya A");
    let mine = access(&w, &a);
    let app = w.app.handle();
    let found = crate::serve::collective::person(app, &mine, &w.owner.id.to_uppercase()).await.unwrap();
    assert_eq!(found, json!({ "id": w.owner.id, "name": "Selin Uzman", "photo": null }));
    for wrong in ["not-an-id".to_string(), w.caller_id.clone(), hex(990)] {
        assert_eq!(refused(crate::serve::collective::person(app, &mine, &wrong).await), 404, "{wrong}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_reply_to_the_clones_own_contact_lands_in_its_contact_pane_and_the_clone_still_reads_it_while_giden_stays_as_it_was() {
    let w = world("pane-route").await;
    offers::set_pay_limit(&w.caller, 5 * C).unwrap();
    let own = crate::chat::store::create_session(&w.caller.conn().unwrap(), "Kendi", 1).unwrap().id;
    let (ok, mine, said) = contact(&w, Caller::Chat(own.clone()), &w.owner.id, json!({ "message": "Kendi sohbetimden merhaba" })).await;
    assert!(ok, "{said}");
    let (message, conversation) = (mine["message_id"].as_str().unwrap().to_string(), mine["conversation"].as_str().unwrap().to_string());
    let (a, _) = key(&w, "Dünya");
    let (ok, remote, said) = contact(&w, api(&a), &w.owner.id, json!({ "message": "Dünyadan merhaba" })).await;
    assert!(ok, "{said}");
    let landing = remote["chat_id"].as_str().unwrap().to_string();
    let h2a = crate::commands::talk::ensure_thread(&w.caller.conn().unwrap(), &w.owner.id, "Selin Uzman", None, 2).unwrap().id;
    let giden = threads::thread_of_session(&w.caller.conn().unwrap(), &h2a).unwrap().unwrap().conversation;
    let asked = hex(90);
    threads::track(&w.caller.conn().unwrap(), NewTracked { id: &asked, direction: "out", peer: &w.owner.id, conversation: &giden, session_id: &h2a, chat_message: None, specters: &["expert".to_string()], price_micro: C, state: "queued" }, 3).unwrap();
    let (first, _) = reply_event(&w, 1, &message, &Letter::text("Kendi sohbetine cevabım")).await;
    let (second, _) = reply_event(&w, 2, remote["message_id"].as_str().unwrap(), &Letter::text("Dünyaya cevabım")).await;
    let (third, giden_reply) = reply_event(&w, 3, &asked, &Letter::text("Giden'e cevabım")).await;
    outbox(&w, vec![first, second, third]).await;
    until("the clone's turns", || !sent_in(&own).is_empty() && !sent_in(&landing).is_empty()).await;

    let turn = sent_in(&own).remove(0);
    assert!(turn.text.contains("Kendi sohbetine cevabım"), "the clone still gets the reply's content as a fact: {}", turn.text);
    let origin = turn.origin.clone().unwrap();
    assert_eq!((origin["kind"].as_str(), origin["pane"].as_str(), origin["conversation"].as_str(), origin["peer"].as_str()), (Some("collective_reply"), Some(crate::collective::pane::CONTACT), Some(conversation.as_str()), Some(w.owner.id.as_str())), "the reply belongs to its contact pane");
    let mut bare = origin.clone();
    bare.as_object_mut().unwrap().remove("pane");
    assert_eq!(crate::chat::origin_note(&origin), crate::chat::origin_note(&bare), "what the clone is told is unchanged");
    let conn = w.caller.conn().unwrap();
    let thread = threads::thread(&conn, "out", &w.owner.id, &conversation).unwrap().unwrap();
    assert_eq!((thread.kind.as_str(), thread.session_id.as_str()), ("a2a", own.as_str()), "the Collective thread is linked to the asking chat");
    let notice = crate::chat::store::messages(&conn, &own).unwrap().into_iter().find(|m| m.role == "user" && m.content["origin"]["kind"] == "collective_reply").expect("the chat keeps a notice row for the reply");
    assert_eq!(notice.content["origin"]["pane"], crate::collective::pane::CONTACT);
    assert_eq!(crate::chat::store::preview_of(&notice.content).as_deref(), Some(crate::t!("core.chat.reply_notice_preview", name = "Selin Uzman").as_str()), "the chat list shows a notice, not the reply");

    let landed = sent_in(&landing).remove(0);
    assert_eq!(landed.origin.unwrap()["pane"], crate::collective::pane::CONTACT, "a reply to a contact made over the API is tagged the same way");
    let kendi: Vec<String> = crate::chat::store::sessions_page_in(&conn, Some("own"), None, 0, 50).unwrap().items.into_iter().map(|s| s.id).collect();
    assert!(kendi.contains(&own), "the clone's own chat stays in Kendi");
    assert!(!kendi.contains(&landing), "the chat opened for an API contact never shows under Kendi");
    let reachable = crate::commands::talk::clone_threads(&conn, &w.owner.id).unwrap();
    let sessions: Vec<&str> = reachable.contacts.iter().map(|c| c.thread.session_id.as_str()).collect();
    assert!(sessions.contains(&own.as_str()) && sessions.contains(&landing.as_str()), "both contacts are reachable from the Collective side: {sessions:?}");
    for session in [&own, &h2a] {
        crate::chat::store::mark_read(&conn, session, i64::MAX).unwrap();
    }
    assert_eq!(crate::chat::store::unread_count(&conn).unwrap(), 0, "the API contact's chat never counts as unread in Kendi");

    let replied = crate::chat::store::messages(&conn, &h2a).unwrap().into_iter().find(|m| m.content["origin"]["reply"].as_str() == Some(giden_reply.as_str())).expect("the owner's own Giden thread gets the reply");
    assert_eq!(replied.role, "assistant", "an owner-initiated reply is still the Specter's message row");
    assert_eq!(replied.content["blocks"][0]["text"], "Giden'e cevabım");
    assert!(replied.content["origin"].get("pane").is_none(), "Giden replies never become notices");
    assert!(sent_in(&h2a).is_empty(), "no clone turn runs for an owner-initiated contact");
    let out: Vec<String> = crate::chat::store::sessions_page_in(&conn, Some("out"), None, 0, 50).unwrap().items.into_iter().map(|s| s.id).collect();
    assert!(out.contains(&h2a), "the Giden thread stays listed");
}
