use serde_json::{json, Value};

use super::body::{scene, Scene};
use super::mirror::{api, opened, rules, watchful, ROOM, ROOM_CHAT};
use crate::collective::{ROOM_KEYS, ROOM_LINE_KEYS, ROOM_PERSON_KEYS, TALK_KEYS};
use crate::protocol::Role;
use crate::store;
use crate::testkit::eventually;

const GET: reqwest::Method = reqwest::Method::GET;

fn peer(n: usize) -> String {
    format!("{n:02x}").repeat(16)
}

fn people() -> Vec<Value> {
    (0..3)
        .map(|n| {
            json!({ "peer": peer(n), "name": format!("Kişi {n}"), "photo": "aGVsbG8=", "conversation": format!("conv{n}"), "specters": ["expert"], "names": ["Expert"], "priceMicro": 1_000_000, "removed": n == 2, "joinedAt": 1, "token": "bsk_not_for_world" })
        })
        .collect()
}

async fn room(sc: &mut Scene) -> i64 {
    let c = opened(sc, 3).await;
    sc.fake.engram_room(ROOM_CHAT, ROOM, people());
    c
}

fn replies(sc: &Scene, c: i64) -> usize {
    store::messages(&sc.w.app.db(), c).unwrap().iter().filter(|m| m.role == Role::Engram).count()
}

fn keys(v: &Value) -> Vec<String> {
    v.as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default()
}

fn within(v: &Value, allowed: &[&str], extra: &[&str]) -> bool {
    keys(v).iter().all(|k| allowed.contains(&k.as_str()) || extra.contains(&k.as_str()))
}

async fn rooms(sc: &Scene, query: &str) -> (u16, Value) {
    api(sc, &sc.cookie, GET, &format!("/api/collective/{ROOM_CHAT}/rooms{query}"), None).await
}

#[tokio::test(flavor = "multi_thread")]
async fn the_room_window_reads_the_room_through_blackshard_with_only_what_the_owner_may_see() {
    let mut sc = scene(rules()).await;
    let c = room(&mut sc).await;
    let asked = sc.fake.room_ask(ROOM_CHAT, &[&peer(0), &peer(1)], "Önceliğiniz ne?");
    sc.fake.room_reply(ROOM_CHAT, &peer(0), "Ölçüm.", Vec::new(), None);
    sc.fake.room_dropped(ROOM_CHAT, &peer(1));
    sc.w.app.mirror_chat(sc.world, ROOM_CHAT).await;
    eventually("the room reply is mirrored", || replies(&sc, c) == 1).await;

    let (status, page) = rooms(&sc, "").await;
    assert_eq!(status, 200, "{page}");
    assert_eq!((page["chat_id"].as_str(), page["conversation_id"].as_i64()), (Some(ROOM_CHAT), Some(c)));
    let shown = &page["rooms"][0];
    assert_eq!(shown["room"]["id"], ROOM);
    assert!(within(&shown["room"], &ROOM_KEYS, &[]), "{}", shown["room"]);
    let listed = shown["people"].as_array().unwrap();
    assert_eq!(listed.len(), 3);
    assert!(
        listed.iter().all(|p| within(p, &ROOM_PERSON_KEYS, &[])),
        "no photo and nothing BlackShard didn't mean for the room window: {listed:?}"
    );
    assert!(!page.to_string().contains("bsk_not_for_world") && !page.to_string().contains("aGVsbG8="));
    assert_eq!(listed[2]["removed"], true);
    let lines = shown["said"].as_array().unwrap();
    assert_eq!(lines.len(), 2);
    assert!(lines.iter().all(|l| within(l, &ROOM_LINE_KEYS, &["world"])));
    assert!(lines[0]["speaker"].is_null() && lines[0]["world"].is_null());
    assert_eq!(lines[0]["asked"], json!(asked), "the engram's line names the messages that carried it");
    assert_eq!(lines[1]["speaker"], json!(peer(0)));
    let world = &lines[1]["world"];
    assert_eq!(
        (world["role"].as_str(), world["text"].as_str(), world["collective"]["room"].as_str()),
        (Some("engram"), Some("Ölçüm."), Some(ROOM)),
        "a reply comes with its World message, files and offer included"
    );
    let notes = shown["notes"].as_array().unwrap();
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0]["collective"]["kind"], "dropped");
    let tracked = shown["messages"].as_array().unwrap();
    assert_eq!(tracked.len(), 2);
    assert!(tracked.iter().all(|m| within(m, &TALK_KEYS, &[])));
    assert_eq!(shown["spentMicro"], 1_000_000);
    assert_eq!((shown["moreBefore"].as_bool(), shown["moreAfter"].as_bool()), (Some(false), Some(false)));

    let (status, _) = rooms(&sc, "?limit=1&before_seq=2&changed_after=5").await;
    assert_eq!(status, 200);
    let (_, path, query) = sc.fake.collective_calls().into_iter().rev().find(|(_, p, _)| p.starts_with("rooms/")).unwrap();
    assert_eq!(path, format!("rooms/{ROOM_CHAT}"));
    assert_eq!(
        query,
        json!({ "limit": "1", "before_seq": "2", "changed_after": "5" }),
        "the cursors go to BlackShard as asked"
    );
    for bad in ["?limit=x", "?before_seq=-1", "?after_seq=1.5", "?changed_after=99999999999999999999"] {
        assert_eq!(rooms(&sc, bad).await.0, 400, "{bad}");
    }
    let before = sc.fake.collective_calls().len();
    assert_eq!(
        api(&sc, &sc.cookie, GET, "/api/collective/otherchat01/rooms", None).await.0,
        404,
        "a chat this World never kept"
    );
    assert_eq!(api(&sc, "nobody", GET, &format!("/api/collective/{ROOM_CHAT}/rooms"), None).await.0, 401);
    assert_eq!(sc.fake.collective_calls().len(), before, "neither reaches BlackShard");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_room_change_in_blackshard_tells_the_screen_and_a_second_read_brings_only_what_is_new() {
    let mut sc = scene(watchful()).await;
    let c = room(&mut sc).await;
    let asked = sc.fake.room_ask(ROOM_CHAT, &[&peer(0), &peer(1)], "Önceliğiniz ne?");
    sc.w.app.mirror_chat(sc.world, ROOM_CHAT).await;
    eventually("the watch runs", || sc.w.app.mirror.watching(sc.world)).await;
    let (_, first) = rooms(&sc, "").await;
    let last = first["rooms"][0]["said"][0]["seq"].as_i64().unwrap();
    let since = first["changedAt"].as_i64().unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(1_500)).await;

    sc.fake.room_reply(ROOM_CHAT, &peer(1), "Hız.", Vec::new(), None);
    sc.fake
        .feed("resource.changed", Some(ROOM_CHAT), json!({ "resource": "collective", "id": null }));
    sc.s.until("the screen is told about the room", |v| {
        v["event"]["type"] == "collective" && v["event"]["chat_id"] == ROOM_CHAT
    })
    .await;
    eventually("the reply is mirrored by the change alone", || replies(&sc, c) == 1).await;

    let (status, next) = rooms(&sc, &format!("?after_seq={last}&changed_after={since}")).await;
    assert_eq!(status, 200);
    let shown = &next["rooms"][0];
    let lines = shown["said"].as_array().unwrap();
    assert_eq!(lines.len(), 1, "only the new line, so nothing is shown twice: {lines:?}");
    assert_eq!((lines[0]["text"].as_str(), lines[0]["world"]["text"].as_str()), (Some("Hız."), Some("Hız.")));
    let moved: Vec<&str> = shown["messages"].as_array().unwrap().iter().map(|m| m["id"].as_str().unwrap()).collect();
    assert!(moved.contains(&asked[1].as_str()), "the answered message comes back changed");
    assert!(next["changedAt"].as_i64().unwrap() >= since);
}

#[tokio::test(flavor = "multi_thread")]
async fn while_blackshard_is_away_the_room_says_why_and_reads_again_once_it_is_back() {
    let mut sc = scene(rules()).await;
    room(&mut sc).await;
    sc.fake.room_ask(ROOM_CHAT, &[&peer(0)], "Orada mısın?");
    sc.fake.lock_profile(true);
    let (status, away) = rooms(&sc, "").await;
    assert_eq!(status, 503);
    assert_eq!(away["error"]["code"], "blackshard_locked", "{away}");
    assert!(
        away["error"]["tr"].is_string() && away["error"]["en"].is_string(),
        "the window says what happened in both languages"
    );
    sc.fake.lock_profile(false);
    sc.fake.fail_rooms(true);
    let (status, refused) = rooms(&sc, "").await;
    assert_eq!(
        (status, refused["error"]["code"].as_str()),
        (409, Some("collective_refused")),
        "a room BlackShard refuses to read is a refusal, not an outage: {refused}"
    );
    sc.fake.fail_rooms(false);
    let (status, back) = rooms(&sc, "").await;
    assert_eq!(status, 200, "{back}");
    assert_eq!(back["rooms"][0]["said"][0]["text"], "Orada mısın?");
}
