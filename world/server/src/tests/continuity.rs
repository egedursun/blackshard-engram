use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::answered;
use super::body::{owner, paced, Scene};
use crate::db::now_ms;
use crate::protocol::{MessageStatus, Role};
use crate::rules::Rules;
use crate::store;
use crate::testkit::{eventually, start_with, Fail, Fake, FakeTool, Screen, TestWorld, Turn};
use crate::text::{say, Code, Lang};

fn steady() -> Rules {
    Rules {
        summary_sweep_ms: 60 * 60 * 1000,
        ..paced(10)
    }
}

fn waking() -> Rules {
    Rules {
        wake_pace_permille: 1,
        wake_tick_ms: 20,
        wake_every: 999,
        ..steady()
    }
}

async fn open(rules: Rules, profile: Option<Value>) -> Scene {
    let w = start_with(rules).await;
    let (fake, c) = w.profile("ev").await;
    if let Some(profile) = profile {
        fake.set_profile(profile);
    }
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    eventually("the profile is read", || fake.profile_reads() > 0 && w.app.profiles.get(c).is_some()).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
    super::body::no_job_running(&w, world, &mut s).await;
    Scene { w, fake, c, world, cookie, s }
}

async fn later(s: &mut Screen, from: usize, what: &str, check: impl Fn(&Value) -> bool) -> Value {
    if let Some(found) = s.seen.iter().skip(from).find(|v| check(v)).cloned() {
        return found;
    }
    loop {
        match s.next().await {
            Some(v) if check(&v) => return v,
            Some(_) => {}
            None => panic!("the screen went quiet before {what}"),
        }
    }
}

async fn ask(sc: &mut Scene, text: &str, conversation: Option<i64>) -> Value {
    let from = sc.s.seen.len();
    let mut asked = json!({ "type": "send", "text": text });
    if let Some(c) = conversation {
        asked["conversation_id"] = json!(c);
    }
    sc.s.say(asked).await;
    let person = later(&mut sc.s, from, "the person's message", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "person" && v["event"]["text"] == text
    })
    .await;
    let c = person["event"]["conversation_id"].clone();
    later(&mut sc.s, from, "the answer", |v| {
        v["event"]["type"] == "message"
            && v["event"]["role"] == "agent"
            && v["event"]["conversation_id"] == c
            && v["event"]["status"] != "streaming"
            && v["event"]["status"] != "queued"
    })
    .await
}

async fn settings_call(sc: &Scene, method: reqwest::Method, body: Option<Value>) -> (u16, Value) {
    let mut request =
        sc.w.http
            .request(method, sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie));
    if let Some(body) = body {
        request = request.json(&body);
    }
    let answer = request.send().await.unwrap();
    (answer.status().as_u16(), answer.json().await.unwrap_or(Value::Null))
}

async fn patch(sc: &Scene, body: Value) -> Value {
    let (status, answer) = settings_call(sc, reqwest::Method::PATCH, Some(body.clone())).await;
    assert_eq!(status, 200, "{body} {answer}");
    answer
}

fn parts_of(w: &TestWorld, conversation: i64) -> Vec<(String, i64, i64, String)> {
    crate::memory::parts(&w.app.db(), conversation)
        .unwrap()
        .into_iter()
        .map(|p| (p.kind, p.from_seq, p.to_seq, p.text))
        .collect()
}

fn summary_text(body: &Value) -> String {
    body["messages"][0]["content"].as_str().unwrap_or("").to_string()
}

fn conversation_of(answer: &Value) -> i64 {
    answer["event"]["conversation_id"].as_i64().unwrap()
}

async fn history(fake: &Fake, job: &Value, args: Value) -> Value {
    let (failed, answer) = fake.world_tool("chat_history", args.clone(), job).await;
    assert!(!failed, "{args} {answer}");
    answer
}

fn texts(page: &Value) -> Vec<String> {
    page["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["text"].as_str().or(m["title"].as_str()).unwrap_or("").to_string())
        .collect()
}

async fn a_trigger(fake: &Fake) -> Value {
    let job = Fake::job("trigger", owner());
    fake.job_start(&job).await.unwrap();
    job
}

#[tokio::test(flavor = "multi_thread")]
async fn the_profile_is_read_over_mcp_with_the_persons_key_and_its_gender_picks_the_body_until_the_person_does() {
    let sc = open(
        steady(),
        Some(json!({ "name": "Kerem", "birthDate": "1988-01-01", "gender": "male", "language": "tr" })),
    )
    .await;
    let profile = sc.w.app.profiles.get(sc.c).unwrap();
    assert_eq!(
        (profile.name.as_str(), profile.gender, profile.language),
        ("Kerem", crate::protocol::Gender::Male, Lang::Tr)
    );
    let (status, got) = settings_call(&sc, reqwest::Method::GET, None).await;
    assert_eq!(status, 200);
    assert_eq!(
        (got["gender"].clone(), got["body"].clone(), got["shown_body"].clone()),
        (json!("male"), Value::Null, json!("male"))
    );
    let picked = patch(&sc, json!({ "body": "female" })).await;
    assert_eq!((picked["body"].clone(), picked["shown_body"].clone()), (json!("female"), json!("female")));
    let back = patch(&sc, json!({ "body": null })).await;
    assert_eq!((back["body"].clone(), back["shown_body"].clone()), (Value::Null, json!("male")));
    let kept = patch(&sc, json!({ "copies": 3 })).await;
    assert_eq!(kept["body"], Value::Null, "a patch without body leaves it alone");
    let saved: String =
        sc.w.app
            .db()
            .query_row("SELECT gender FROM profiles WHERE connection_id = ?1", [sc.c], |r| r.get(0))
            .unwrap();
    assert_eq!(saved, "male");
    let other = open(steady(), Some(json!({ "name": "Ada", "gender": "other", "language": "en" }))).await;
    let (_, got) = settings_call(&other, reqwest::Method::GET, None).await;
    assert_eq!(
        (got["gender"].clone(), got["shown_body"].clone()),
        (json!("other"), json!("male")),
        "other shows the male body until picked"
    );
    let none = open(steady(), Some(json!({ "gender": "female" }))).await;
    let (_, got) = settings_call(&none, reqwest::Method::GET, None).await;
    assert_eq!(got["shown_body"], "female");
    let stranger = reqwest::Client::new()
        .post(format!("{}/mcp", sc.fake.base_url))
        .header("authorization", "Bearer bsk_wrong")
        .header("content-type", "application/json")
        .body(r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}"#)
        .send()
        .await
        .unwrap();
    assert_eq!(stranger.status(), 401, "the profile is read only with a valid person key");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_profile_language_is_the_one_language_of_everything_said_to_the_agent_and_it_is_refreshed() {
    let rules = Rules {
        profile_every_ms: 150,
        summary_every: 1,
        ..steady()
    };
    let mut sc = open(rules, Some(json!({ "name": "Deniz", "gender": "female", "language": "en" }))).await;
    assert_eq!(sc.w.app.lang(sc.c), Lang::En);
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "tamam".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "yaz" })).await;
    started.notified().await;
    let (_, chat) = sc.fake.chats().last().cloned().unwrap();
    let denied = sc.fake.tool_start(&chat, "d1", "reach_out", json!({})).await.unwrap();
    assert_eq!(denied["reason"], say(Code::DenyReachOut, Lang::En));
    let (failed, refused) = sc.fake.world_tool("wake_settings", json!({ "every": 0 }), &chat).await;
    assert!(failed);
    assert_eq!(refused, json!(say(Code::WakeSettingsBadInput, Lang::En)));
    hold.notify_one();
    eventually("the summary of the first answers", || !sc.fake.asked("summary").is_empty()).await;
    let summary = summary_text(&sc.fake.asked("summary")[0].0);
    assert!(summary.starts_with("You are the digital clone of Deniz"), "{summary}");
    assert!(summary.contains(&say(Code::SummaryNoTools, Lang::En)), "{summary}");
    assert!(summary.contains("in English"), "{summary}");
    let notes: Vec<String> = sc
        .fake
        .calls()
        .into_iter()
        .filter(|(tool, _, _)| tool == crate::hooks::JOB_START)
        .map(|(_, _, a)| a["note"].as_str().unwrap_or("").to_string())
        .filter(|n| !n.is_empty())
        .collect();
    let note = notes.last().unwrap();
    assert!(note.starts_with(&say(Code::NoteHeader, Lang::En)), "{note}");
    assert!(!note.contains(&say(Code::NoteHeader, Lang::Tr)) && !note.contains(" / "), "{note}");
    let trigger = a_trigger(&sc.fake).await;
    let (_, lived) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "coffee" }] }), &trigger).await;
    assert_eq!(lived["needs"][0]["text"], "I'm full.");
    sc.fake.job_end(&trigger, "done", "").await.unwrap();
    sc.fake.set_profile(json!({ "name": "Deniz", "gender": "female", "language": "tr" }));
    eventually("the language is refreshed", || sc.w.app.lang(sc.c) == Lang::Tr).await;
    ask(&mut sc, "bir daha", None).await;
    let last = sc
        .fake
        .calls()
        .into_iter()
        .rfind(|(t, _, a)| t == crate::hooks::JOB_START && a["note"] != "")
        .unwrap();
    assert!(last.2["note"].as_str().unwrap().starts_with(&say(Code::NoteHeader, Lang::Tr)));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_summary_comes_after_five_answers_writes_only_the_new_part_and_never_rewrites_one() {
    let mut sc = open(steady(), None).await;
    let first = ask(&mut sc, "kırmızı bisikletimi anlat", None).await;
    let c = conversation_of(&first);
    for text in ["iki", "üç", "dört"] {
        ask(&mut sc, text, Some(c)).await;
    }
    assert!(sc.fake.asked("summary").is_empty(), "four answers are not enough");
    ask(&mut sc, "beş", Some(c)).await;
    eventually("the first summary", || parts_of(&sc.w, c).len() == 1).await;
    let (body, _) = sc.fake.asked("summary")[0].clone();
    assert_eq!(body["metadata"]["world_kind"], "summary");
    assert_eq!(body["tool_choice"], "none");
    assert!(body.get("questions").is_none(), "a summary asks nobody");
    assert_eq!(body["messages"].as_array().unwrap().len(), 1);
    let asked = summary_text(&body);
    assert!(asked.contains(&say(Code::SummaryNoTools, Lang::Tr)), "{asked}");
    assert!(asked.contains("kırmızı bisikletimi anlat") && asked.contains("Deniz: Merhaba"), "{asked}");
    assert!(asked.contains("Bu konuşmanın hafızasını yaz."), "{asked}");
    assert_eq!(parts_of(&sc.w, c), vec![("part".to_string(), 0, 10, "Özet 1".to_string())]);
    for text in ["altı", "yedi", "sekiz", "dokuz", "on"] {
        ask(&mut sc, text, Some(c)).await;
    }
    eventually("the second summary", || parts_of(&sc.w, c).len() == 2).await;
    let second = summary_text(&sc.fake.asked("summary")[1].0);
    assert!(second.contains("Şimdiye kadarki hafızan:\n\nÖzet 1"), "{second}");
    assert!(
        second.contains("altı") && !second.contains("kırmızı bisikletimi"),
        "only the new part: {second}"
    );
    let all = parts_of(&sc.w, c);
    assert_eq!(all[0], ("part".to_string(), 0, 10, "Özet 1".to_string()), "a written part is never rewritten");
    assert_eq!((all[1].1, all[1].2), (10, 20));
    let set = patch(&sc, json!({ "summary_every": 2 })).await;
    assert_eq!(set["summary_every"], 2);
    ask(&mut sc, "on bir", Some(c)).await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(parts_of(&sc.w, c).len(), 2);
    ask(&mut sc, "on iki", Some(c)).await;
    eventually("a summary after two answers", || parts_of(&sc.w, c).len() == 3).await;
    let (status, _) = settings_call(&sc, reqwest::Method::PATCH, Some(json!({ "summary_every": 51 }))).await;
    assert_eq!(status, 400);
}

#[tokio::test(flavor = "multi_thread")]
async fn fifteen_quiet_minutes_bring_a_summary_even_with_the_world_closed_and_a_failure_changes_nothing_until_the_next_scan() {
    let rules = Rules {
        summary_idle_ms: 400,
        summary_sweep_ms: 100,
        ..steady()
    };
    let sc = open(rules, None).await;
    sc.fake.summary_turn(Turn {
        fail: Some(Fail::Status {
            status: 503,
            code: "unavailable",
            message: "meşgul".into(),
            retry_after: None,
        }),
        ..Turn::default()
    });
    let c = 1;
    assert!(parts_of(&sc.w, c).is_empty());
    drop(sc.s);
    eventually("the world closes", || !sc.w.app.is_open(sc.world)).await;
    eventually("the failed try", || !sc.fake.asked("summary").is_empty()).await;
    assert!(parts_of(&sc.w, c).is_empty(), "a failure writes nothing");
    eventually("the next scan tries again", || parts_of(&sc.w, c).len() == 1).await;
    assert_eq!(sc.fake.asked("summary").len(), 2, "one try per scan, no retries inside");
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert_eq!(sc.fake.asked("summary").len(), 2, "nothing new, nothing more");
    assert!(!sc.w.app.is_open(sc.world));
}

#[tokio::test(flavor = "multi_thread")]
async fn only_one_summary_job_runs_per_conversation_at_a_time() {
    let sc = open(steady(), None).await;
    let hold = Arc::new(Notify::new());
    let started = Arc::new(Notify::new());
    sc.fake.summary_turn(Turn {
        answer: "uzun özet".into(),
        hold: Some(hold.clone()),
        started: Some(started.clone()),
        ..Turn::default()
    });
    let app = Arc::clone(&sc.w.app);
    let first = tokio::spawn(async move { app.summarize(1).await });
    started.notified().await;
    assert!(sc.w.app.memory.busy(1));
    assert!(!sc.w.app.summarize(1).await, "a second job on the same conversation is refused");
    assert_eq!(sc.fake.asked("summary").len(), 1);
    hold.notify_one();
    assert!(first.await.unwrap());
    assert_eq!(parts_of(&sc.w, 1), vec![("part".to_string(), 0, 2, "uzun özet".to_string())]);
    assert!(!sc.w.app.memory.busy(1));
    assert!(!sc.w.app.summarize(1).await, "nothing new to summarise");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_persona_share_is_the_first_tool_less_answers_prompt_tokens_minus_the_chat_and_sixty_thousand_until_then() {
    let mut sc = open(steady(), None).await;
    assert_eq!(
        sc.w.app.share_of(sc.world),
        60_000,
        "the fake's one prompt token is below the chat itself and teaches nothing"
    );
    sc.fake.turn(Turn {
        answer: "baktım".into(),
        tools: vec![FakeTool {
            name: "web_search".into(),
            input: json!({ "query": "hava" }),
            result: "güneşli".into(),
        }],
        prompt_tokens: Some(90_000),
        ..Turn::default()
    });
    ask(&mut sc, "hava nasıl", None).await;
    assert_eq!(sc.w.app.share_of(sc.world), 60_000, "an answer with tools is not measured");
    let chat = crate::memory::tokens("merhaba dünya");
    sc.fake.turn(Turn {
        answer: "selam".into(),
        prompt_tokens: Some(4_000 + chat as u64),
        ..Turn::default()
    });
    ask(&mut sc, "merhaba dünya", None).await;
    eventually("the share is measured", || sc.w.app.share_of(sc.world) == 4_000).await;
    sc.fake.turn(Turn {
        answer: "yine".into(),
        prompt_tokens: Some(50_000),
        ..Turn::default()
    });
    ask(&mut sc, "bir daha", None).await;
    assert_eq!(sc.w.app.share_of(sc.world), 4_000, "only the first tool-less answer counts");
    let (_, got) = settings_call(&sc, reqwest::Method::GET, None).await;
    assert_eq!(got["context_tokens"], 1_000_000);
    let (status, _) = settings_call(&sc, reqwest::Method::PATCH, Some(json!({ "context_tokens": 150_000 }))).await;
    assert_eq!(status, 400);
    assert_eq!(patch(&sc, json!({ "context_tokens": 200_000 })).await["context_tokens"], 200_000);
}

fn seed_conversation(sc: &Scene, messages: usize) -> i64 {
    let db = sc.w.app.db();
    let c = store::add_conversation(&db, sc.world, "uzun sohbet").unwrap();
    let filler = "kelime ".repeat(400);
    for n in 1..=messages {
        let role = if n % 2 == 1 { Role::Person } else { Role::Agent };
        let text = match n {
            1 => format!("ilk mesaj: kırmızı bisiklet {filler}"),
            7 => format!("zümrüt anahtar dolabın altında {filler}"),
            _ => format!("mesaj {n} {filler}"),
        };
        store::add_message(&db, c, role, &text, MessageStatus::Done, None).unwrap();
    }
    c
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_21_a_three_hundred_message_chat_compacts_keeps_the_first_message_and_finds_old_messages_through_chat_history() {
    let mut sc = open(
        Rules {
            summary_every: 50,
            context_tokens: steady().context_tokens_min,
            ..steady()
        },
        None,
    )
    .await;
    let c = seed_conversation(&sc, 298);
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.summary_turn(Turn {
        answer: "Sıkıştırılmış hafıza: kırmızı bisiklet ve zümrüt anahtar konuşuldu.".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    let before = sc.fake.chats().len();
    ask(&mut sc, "mesaj 299", Some(c)).await;
    let full = sc.fake.chats()[before].0.clone();
    assert_eq!(full["messages"].as_array().unwrap().len(), 299, "before compaction everything goes");
    started.notified().await;
    let (compacting, _) = sc.fake.asked("summary")[0].clone();
    let asked = summary_text(&compacting);
    assert!(
        asked.contains("ilk mesaj: kırmızı bisiklet") && asked.contains("zümrüt anahtar"),
        "the oldest part is folded"
    );
    assert!(sc.w.app.memory.compacting(c));
    let sent = sc.fake.chats().len();
    sc.s.say(json!({ "type": "send", "text": "mesaj 301", "conversation_id": c })).await;
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert_eq!(sc.fake.chats().len(), sent, "a message sent during compaction waits for it");
    hold.notify_one();
    eventually("the message goes after the compaction", || sc.fake.chats().len() > sent).await;
    let all = parts_of(&sc.w, c);
    let compact = all.iter().find(|p| p.0 == "compact").cloned().expect("a compact summary");
    let cut = compact.2;
    assert_eq!(cut % 2, 0, "the cut is at the end of an answer: {cut}");
    assert!((80..=130).contains(&cut), "about thirty-five percent: {cut}");
    assert_eq!(compact.1, 1, "the first message stays outside the summary");
    let request = sc.fake.chats()[sent].0.clone();
    let turns = request["messages"].as_array().unwrap();
    assert!(
        turns[0]["content"].as_str().unwrap().starts_with("ilk mesaj: kırmızı bisiklet"),
        "the first message stays"
    );
    assert_eq!(
        turns[1]["content"].as_str().unwrap(),
        format!(
            "{}\n\nSıkıştırılmış hafıza: kırmızı bisiklet ve zümrüt anahtar konuşuldu.",
            say(Code::SummaryHeader, Lang::Tr)
        )
    );
    assert!(turns[2]["content"].as_str().unwrap().starts_with(&format!("mesaj {} ", cut + 1)));
    assert_eq!(turns.len(), 1 + 1 + (300 - cut as usize) + 1);
    assert!(
        !request.to_string().contains("zümrüt anahtar dolabın"),
        "the folded messages are not sent again"
    );
    eventually("the answer to the waiting message", || {
        store::messages(&sc.w.app.db(), c)
            .unwrap()
            .iter()
            .filter(|m| m.status == MessageStatus::Done)
            .count()
            == 302
    })
    .await;
    let kept = store::messages(&sc.w.app.db(), c).unwrap();
    assert_eq!(kept.len(), 302, "no original message is deleted");
    assert!(kept[0].text.starts_with("ilk mesaj"));
    let job = a_trigger(&sc.fake).await;
    let found = history(&sc.fake, &job, json!({ "query": "zümrüt anahtar" })).await;
    assert_eq!(found["total"], 1);
    assert!(texts(&found)[0].starts_with("zümrüt anahtar dolabın altında"));
    assert_eq!(found["items"][0]["seq"], 7);
    let near = history(&sc.fake, &job, json!({ "around": found["items"][0]["id"], "limit": 2 })).await;
    let seqs: Vec<i64> = near["items"].as_array().unwrap().iter().map(|m| m["seq"].as_i64().unwrap()).collect();
    assert_eq!(seqs, vec![5, 6, 7, 8, 9]);
    let kinds = history(&sc.fake, &job, json!({ "view": "summaries", "conversation_id": c })).await;
    assert!(kinds["items"].as_array().unwrap().iter().any(|p| p["kind"] == "compact" && p["first_seq"] == 2));
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn chat_history_filters_by_view_conversation_query_time_role_and_self_start_sorts_and_pages_and_never_crosses_worlds() {
    let mut sc = open(steady(), None).await;
    let a = ask(&mut sc, "Mavi deniz kıyısında yürüdük", None).await;
    let ca = conversation_of(&a);
    ask(&mut sc, "deniz suyu soğuktu", Some(ca)).await;
    let b = ask(&mut sc, "Kitap önerir misin", None).await;
    let cb = conversation_of(&b);
    sc.w.app
        .deliver(sc.world, "Günaydın, deniz havası nasıl?", crate::wake::ORIGIN_WAKE, None)
        .unwrap();
    let own = crate::wake::self_started(&sc.w.app.db(), sc.world).unwrap().unwrap();
    {
        let db = sc.w.app.db();
        db.execute("UPDATE messages SET created_at = 1000 WHERE conversation_id = ?1", [ca]).unwrap();
        db.execute("UPDATE conversations SET updated_at = 1000 WHERE id = ?1", [ca]).unwrap();
        crate::memory::add_part(&db, ca, "part", 0, 4, "Deniz kıyısı ve soğuk su konuşuldu.").unwrap();
        crate::memory::add_part(&db, cb, "part", 0, 2, "Kitap önerisi istendi.").unwrap();
    }
    let job = a_trigger(&sc.fake).await;
    let all = history(&sc.fake, &job, json!({})).await;
    assert_eq!(all["view"], "messages");
    assert_eq!(
        all["total"], 9,
        "two in the first talk, four by the sea, two about books and the wake text: {all}"
    );
    assert!(all["items"][0]["created_at"].as_str().unwrap().ends_with('Z'), "ISO times");
    let sea = history(&sc.fake, &job, json!({ "conversation_id": ca })).await;
    assert_eq!(sea["total"], 4);
    let query = history(&sc.fake, &job, json!({ "query": "DENİZ" })).await;
    assert_eq!(query["total"], 3, "{query}");
    let people = history(&sc.fake, &job, json!({ "role": "person" })).await;
    assert!(people["items"].as_array().unwrap().iter().all(|m| m["role"] == "person"));
    assert_eq!(people["total"], 4);
    let agents = history(&sc.fake, &job, json!({ "role": "agent", "self_started": true })).await;
    assert_eq!(texts(&agents), vec!["Günaydın, deniz havası nasıl?"]);
    assert_eq!(agents["items"][0]["origin"], "wake");
    let old = history(&sc.fake, &job, json!({ "to": "1970-01-01T00:00:02Z" })).await;
    assert_eq!(old["total"], 4);
    let new = history(&sc.fake, &job, json!({ "from": crate::life::iso(now_ms() - 60_000) })).await;
    assert_eq!(new["total"], 5);
    let oldest = history(&sc.fake, &job, json!({ "sort": "oldest", "limit": 1 })).await;
    assert_eq!(texts(&oldest)[0], "Mavi deniz kıyısında yürüdük");
    assert_eq!((oldest["next_offset"].clone(), oldest["total"].clone()), (json!(1), json!(9)));
    let paged = history(&sc.fake, &job, json!({ "sort": "oldest", "limit": 3, "offset": 8 })).await;
    assert_eq!((paged["items"].as_array().unwrap().len(), paged["next_offset"].clone()), (1, Value::Null));
    let relevant = history(&sc.fake, &job, json!({ "query": "deniz", "sort": "relevance" })).await;
    assert_eq!(relevant["total"], 3);
    let chats = history(&sc.fake, &job, json!({ "view": "conversations" })).await;
    assert_eq!(chats["total"], 4);
    assert_eq!(chats["items"][0]["id"], own, "the newest first");
    let only_own = history(&sc.fake, &job, json!({ "view": "conversations", "self_started": true })).await;
    assert_eq!(
        (only_own["total"].clone(), only_own["items"][0]["self_started"].clone()),
        (json!(1), json!(true))
    );
    let titled = history(&sc.fake, &job, json!({ "view": "conversations", "query": "kitap" })).await;
    assert_eq!(titled["items"][0]["id"], cb);
    let by_text = history(&sc.fake, &job, json!({ "view": "conversations", "query": "soğuktu" })).await;
    assert_eq!((by_text["total"].clone(), by_text["items"][0]["id"].clone()), (json!(1), json!(ca)));
    let early = history(&sc.fake, &job, json!({ "view": "conversations", "to": "1970-01-01T00:00:02Z" })).await;
    assert_eq!(early["items"][0]["id"], ca);
    let notes = history(&sc.fake, &job, json!({ "view": "summaries" })).await;
    assert_eq!(notes["total"], 2);
    let sea_note = history(&sc.fake, &job, json!({ "view": "summaries", "query": "soguk su" })).await;
    assert_eq!(texts(&sea_note), vec!["Deniz kıyısı ve soğuk su konuşuldu."]);
    assert_eq!(
        (sea_note["items"][0]["first_seq"].clone(), sea_note["items"][0]["last_seq"].clone()),
        (json!(1), json!(4))
    );
    let book_note = history(&sc.fake, &job, json!({ "view": "summaries", "conversation_id": cb, "sort": "oldest" })).await;
    assert_eq!(texts(&book_note), vec!["Kitap önerisi istendi."]);
    for bad in [
        json!({ "view": "days" }),
        json!({ "role": "robot" }),
        json!({ "sort": "relevance" }),
        json!({ "from": "dün" }),
        json!({ "limit": 101 }),
        json!({ "around": 999_999 }),
    ] {
        let (failed, said) = sc.fake.world_tool("chat_history", bad.clone(), &job).await;
        assert!(failed, "{bad}");
        assert_eq!(said, json!(say(Code::ChatHistoryBadInput, Lang::Tr)), "{bad}");
    }
    let other = sc.fake.key("k2", Some("p2"));
    let (cookie2, second) = sc.w.signed_in(sc.c, &other).await;
    let mut s2 = sc.w.screen(&cookie2).await;
    answered(&mut s2, "başka biri").await;
    eventually("the second person is learned", || {
        sc.w.world(second).unwrap().person_id.as_deref() == Some("p2")
    })
    .await;
    let theirs = Fake::job("trigger", Fake::owner("k2", Some("p2")));
    sc.fake.job_start(&theirs).await.unwrap();
    let seen = history(&sc.fake, &theirs, json!({ "query": "deniz" })).await;
    assert_eq!(seen["total"], 0, "one person's chat_history never returns the other's");
    let near = history(&sc.fake, &theirs, json!({ "view": "conversations" })).await;
    assert_eq!(near["total"], 1);
    let (failed, _) = sc.fake.world_tool("chat_history", json!({ "around": all["items"][0]["id"] }), &theirs).await;
    assert!(failed, "around cannot reach into another world");
    sc.fake.job_end(&theirs, "done", "").await.unwrap();
    sc.fake.job_end(&job, "done", "").await.unwrap();
    drop(s2);
    drop(sc.s);
    eventually("the world closes", || !sc.w.app.is_open(sc.world)).await;
    let late = a_trigger(&sc.fake).await;
    let (failed, said) = sc.fake.world_tool("chat_history", json!({}), &late).await;
    assert!(failed);
    assert_eq!(said, json!(say(Code::WorldNotOpen, Lang::Tr)));
}

async fn phoned(sc: &mut Scene, job: &Value, tool: &str, anim: &str) {
    let from = sc.s.seen.len();
    let played = |s: &Screen| {
        s.seen[from..]
            .iter()
            .any(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == anim && v["event"]["actor"] == crate::rules::AGENT)
    };
    let deadline = Instant::now() + crate::testkit::WAIT;
    while !played(&sc.s) {
        assert!(Instant::now() < deadline, "{tool} never played {anim}");
        let (failed, answer) = sc.fake.world_tool(tool, json!({}), job).await;
        assert!(!failed, "{answer}");
        let _ = tokio::time::timeout(Duration::from_millis(100), sc.s.next()).await;
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn wake_settings_changes_only_what_it_names_returns_the_settings_and_works_only_in_chats_and_robot_reports() {
    let mut sc = open(steady(), None).await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "ayarladım".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "iki saatte bir yaz" })).await;
    started.notified().await;
    let (_, chat) = sc.fake.chats().last().cloned().unwrap();
    phoned(&mut sc, &chat, "wake_settings", "proactive_update").await;
    let (failed, now) = sc.fake.world_tool("wake_settings", json!({}), &chat).await;
    assert!(!failed, "{now}");
    assert_eq!(
        (
            now["enabled"].clone(),
            now["every"].clone(),
            now["unit"].clone(),
            now["quiet_from"].clone(),
            now["quiet_to"].clone()
        ),
        (json!(true), json!(5), json!("minute"), json!(22), json!(9))
    );
    let (failed, set) = sc.fake.world_tool("wake_settings", json!({ "every": 2, "unit": "hour" }), &chat).await;
    assert!(!failed);
    assert_eq!(
        (set["every"].clone(), set["unit"].clone(), set["quiet_from"].clone()),
        (json!(2), json!("hour"), json!(22))
    );
    let (_, quiet) = sc
        .fake
        .world_tool("wake_settings", json!({ "quiet_from": 23, "quiet_to": 7, "enabled": false }), &chat)
        .await;
    assert_eq!(
        (quiet["every"].clone(), quiet["quiet_from"].clone(), quiet["enabled"].clone()),
        (json!(2), json!(23), json!(false))
    );
    let (failed, _) = sc.fake.world_tool("wake_settings", json!({ "quiet_to": 24 }), &chat).await;
    assert!(failed);
    let (_, page) = settings_call(&sc, reqwest::Method::GET, None).await;
    assert_eq!(
        page["wake"],
        json!({ "enabled": false, "every": 2, "unit": "hour", "quiet_from": 23, "quiet_to": 7 })
    );
    phoned(&mut sc, &chat, "chat_history", "reach_out_list").await;
    assert!(
        sc.fake.calls().iter().all(|(hook, _, _)| hook != crate::hooks::TOOL_START),
        "BlackShard sends no tool_start for this server's own tools; the tools play their phone themselves"
    );
    hold.notify_one();
    let trigger = a_trigger(&sc.fake).await;
    let (failed, said) = sc.fake.world_tool("wake_settings", json!({ "every": 1 }), &trigger).await;
    assert!(failed);
    assert_eq!(said, json!(say(Code::WakeSettingsNotHere, Lang::Tr)));
    let robot = Fake::helper(owner(), trigger["id"].as_str().unwrap(), 0);
    sc.fake.job_start(&robot).await.unwrap();
    let (failed, _) = sc.fake.world_tool("wake_settings", json!({}), &robot).await;
    assert!(failed, "robots can't change the wake");
    let (failed, _) = sc.fake.world_tool("chat_history", json!({}), &robot).await;
    assert!(!failed, "robots may read the history");
    sc.fake.job_end(&robot, "done", "").await.unwrap();
    sc.fake.job_end(&trigger, "done", "").await.unwrap();
}

fn wakes(fake: &Fake) -> Vec<Value> {
    fake.asked("wake").into_iter().map(|(body, _)| body).collect()
}

fn wake_prompt(body: &Value) -> String {
    body["messages"].as_array().unwrap().last().unwrap()["content"].as_str().unwrap().to_string()
}

async fn no_quiet(sc: &Scene) {
    patch(sc, json!({ "wake": { "every": 5, "quiet_from": 0, "quiet_to": 0 } })).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wake_comes_one_interval_after_opening_with_the_proactive_message_and_its_text_lands_in_the_self_started_conversation() {
    let mut sc = open(waking(), None).await;
    sc.fake.wake_turn(Turn {
        answer: "Selam, aklıma geldin.".into(),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    let opened = Instant::now();
    no_quiet(&sc).await;
    eventually("the first wake", || !wakes(&sc.fake).is_empty()).await;
    let waited = opened.elapsed();
    assert!(waited >= Duration::from_millis(250), "one interval after opening: {waited:?}");
    let first = wakes(&sc.fake)[0].clone();
    assert_eq!(first["metadata"]["world_kind"], "wake");
    assert!(first.get("tool_choice").is_none(), "a wake keeps its tools");
    assert_eq!(first["messages"].as_array().unwrap().len(), 1, "no self-started history yet");
    let prompt = wake_prompt(&first);
    for part in [
        "Sana kimse yazmadı; kendi başınasın.",
        "En son ",
        "son yazan sendin.",
        "Onunla en son konuşman",
        "Konuşmanın henüz anı olmamış kısmı",
        ": tanış",
        "Evdesin.",
        "`stay_silent`",
        "Daha önce ona kendiliğinden gönderdiklerin:\n(henüz yok)",
    ] {
        assert!(prompt.contains(part), "{part}: {prompt}");
    }
    let conversation = later(&mut sc.s, from, "the self-started conversation", |v| {
        v["event"]["type"] == "conversation" && v["event"]["self_started"] == true
    })
    .await;
    let message = later(&mut sc.s, from, "the wake text", |v| {
        v["event"]["type"] == "message" && v["event"]["text"] == "Selam, aklıma geldin."
    })
    .await;
    assert_eq!(
        (message["event"]["role"].clone(), message["event"]["status"].clone()),
        (json!("agent"), json!("done"))
    );
    let own = conversation["event"]["conversation_id"].as_i64().unwrap();
    assert_eq!(message["event"]["conversation_id"], own);
    assert_eq!(conversation["event"]["title"], say(Code::SelfStartedTitle, Lang::Tr));
    later(&mut sc.s, from, "the phone's reach_out", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["animation"] == "reach_out"
    })
    .await;
    let kept = store::messages(&sc.w.app.db(), own).unwrap();
    assert_eq!(kept.len(), 1, "the wake message itself is never kept");
    eventually("a second, silent wake", || wakes(&sc.fake).len() >= 2).await;
    let second = wakes(&sc.fake)[1].clone();
    let turns = second["messages"].as_array().unwrap();
    assert_eq!(turns[0]["content"], "Selam, aklıma geldin.", "the self-started history goes first");
    assert!(wake_prompt(&second).contains("] Selam, aklıma geldin."), "earlier self-started texts are told");
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(store::messages(&sc.w.app.db(), own).unwrap().len(), 1, "a silent wake writes nothing");
    let jobs = sc.w.jobs(sc.world);
    assert!(jobs
        .iter()
        .filter(|j| j.kind == crate::protocol::JobKind::Wake)
        .all(|j| j.conversation_id.is_none() || j.conversation_id == Some(own)));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wake_carries_the_chosen_reasoning_effort_like_a_chat() {
    let sc = open(waking(), None).await;
    sc.fake.wake_turn(Turn {
        answer: "Selam.".into(),
        ..Turn::default()
    });
    let r =
        sc.w.http
            .patch(sc.w.url("/api/preferences"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&json!({ "effort": "high" }))
            .send()
            .await
            .unwrap();
    assert_eq!(r.status().as_u16(), 200);
    no_quiet(&sc).await;
    eventually("a wake", || !wakes(&sc.fake).is_empty()).await;
    assert_eq!(wakes(&sc.fake)[0]["reasoning_effort"], "high");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wake_is_skipped_without_piling_up_unless_open_recent_bodiless_idle_and_free() {
    let sc = open(waking(), None).await;
    no_quiet(&sc).await;
    eventually("a first wake", || !wakes(&sc.fake).is_empty()).await;
    let hold = Arc::new(Notify::new());
    let started = Arc::new(Notify::new());
    sc.fake.wake_turn(Turn {
        answer: String::new(),
        hold: Some(hold.clone()),
        started: Some(started.clone()),
        ..Turn::default()
    });
    started.notified().await;
    let held = wakes(&sc.fake).len();
    tokio::time::sleep(Duration::from_millis(900)).await;
    assert_eq!(wakes(&sc.fake).len(), held, "a person's next wake waits for the last to finish");
    assert!(sc.w.logs.all().contains("\"reason\":\"running\""));
    hold.notify_one();
    eventually("wakes resume", || wakes(&sc.fake).len() > held).await;
    let resumed = wakes(&sc.fake).len();
    tokio::time::sleep(Duration::from_millis(150)).await;
    assert!(wakes(&sc.fake).len() <= resumed + 1, "skipped turns never pile up");
    let trigger = a_trigger(&sc.fake).await;
    eventually("the trigger holds the body", || {
        store::running_jobs(&sc.w.app.db(), sc.world)
            .unwrap()
            .iter()
            .any(|j| j.embodied == crate::protocol::Body::Agent)
    })
    .await;
    let bodied = wakes(&sc.fake).len();
    tokio::time::sleep(Duration::from_millis(800)).await;
    assert!(wakes(&sc.fake).len() <= bodied + 1, "no wake while a job has the body");
    assert!(sc.w.logs.all().contains("\"reason\":\"embodied\""));
    sc.w.app.set_need(sc.world, "sleep", 30.0);
    let (_, lived) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "sleep", "minutes": 60 }] }), &trigger)
        .await;
    assert_eq!(lived["activities"][0]["type"], "sleep");
    sc.fake.job_end(&trigger, "done", "").await.unwrap();
    eventually("the sleep starts", || !sc.w.app.life_wake_allowed(sc.world)).await;
    let sleeping = wakes(&sc.fake).len();
    tokio::time::sleep(Duration::from_millis(800)).await;
    assert_eq!(wakes(&sc.fake).len(), sleeping, "no wake during an activity");
    assert!(sc.w.logs.all().contains("\"reason\":\"activity\""));
    let stopper = a_trigger(&sc.fake).await;
    sc.fake.world_tool("live", json!({ "stop": true }), &stopper).await;
    sc.fake.job_end(&stopper, "done", "").await.unwrap();
    eventually("the sleep is over", || sc.w.app.life_wake_allowed(sc.world)).await;
    {
        let db = sc.w.app.db();
        db.execute(
            "UPDATE messages SET created_at = ?1 WHERE role = 'person'",
            [now_ms() - 8 * 24 * 60 * 60 * 1000],
        )
        .unwrap();
    }
    let stale = wakes(&sc.fake).len();
    tokio::time::sleep(Duration::from_millis(800)).await;
    assert!(wakes(&sc.fake).len() <= stale + 1, "no wake for a person who hasn't written in a week");
    assert!(sc.w.logs.all().contains("\"reason\":\"quiet_person\""));
    patch(&sc, json!({ "wake": { "enabled": false } })).await;
    let off = wakes(&sc.fake).len();
    tokio::time::sleep(Duration::from_millis(600)).await;
    assert_eq!(wakes(&sc.fake).len(), off, "a wake that is off never comes");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_closed_world_never_wakes_and_opening_starts_the_count_again() {
    let mut sc = open(waking(), None).await;
    no_quiet(&sc).await;
    drop(sc.s);
    eventually("the world closes", || !sc.w.app.is_open(sc.world)).await;
    let closed = wakes(&sc.fake).len();
    tokio::time::sleep(Duration::from_millis(800)).await;
    assert_eq!(wakes(&sc.fake).len(), closed, "a closed world never wakes");
    assert_eq!(sc.w.app.wakes.of(sc.world).next_at, None);
    sc.s = sc.w.screen(&sc.cookie).await;
    let opened = Instant::now();
    eventually("a wake after opening", || wakes(&sc.fake).len() > closed).await;
    assert!(opened.elapsed() >= Duration::from_millis(250), "{:?}", opened.elapsed());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_blackshard_wake_takes_the_body_like_a_world_wake_and_two_wakes_never_double_up() {
    let sc = open(steady(), None).await;
    let job_of = |wire: &Value| {
        sc.w.jobs(sc.world)
            .into_iter()
            .find(|j| j.blackshard_job_id.as_deref() == wire["id"].as_str())
            .unwrap()
    };
    let theirs = Fake::job("wake", owner());
    sc.fake.job_start(&theirs).await.unwrap();
    let held = job_of(&theirs);
    assert_eq!(
        (held.kind, held.embodied),
        (crate::protocol::JobKind::BlackshardWake, crate::protocol::Body::None),
        "BlackShard's wake starts without the body, as a World wake does"
    );
    assert_eq!(
        sc.w.app.wake_blocker(sc.world, now_ms()),
        Some("embodied"),
        "World's own wake waits while BlackShard's wake runs"
    );
    assert_eq!(
        sc.w.app.claim_body(&held).unwrap().embodied,
        crate::protocol::Body::Agent,
        "BlackShard's wake takes the body with its first body tool"
    );
    sc.fake.job_end(&theirs, "done", "").await.unwrap();
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.wake_turn(Turn {
        answer: "Uyandım.".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    let (app, world) = (sc.w.app.clone(), sc.world);
    let ours = tokio::spawn(async move { app.run_wake(world).await });
    started.notified().await;
    let own = || {
        sc.w.jobs(sc.world)
            .into_iter()
            .find(|j| j.kind == crate::protocol::JobKind::Wake && j.status == "running")
    };
    eventually("World's wake runs without the body", || {
        own().is_some_and(|j| j.embodied == crate::protocol::Body::None)
    })
    .await;
    assert_eq!(sc.w.app.claim_body(&own().unwrap()).unwrap().embodied, crate::protocol::Body::Agent);
    let second = Fake::job("wake", owner());
    sc.fake.job_start(&second).await.unwrap();
    assert_eq!(
        sc.w.app.claim_body(&job_of(&second)).unwrap().embodied,
        crate::protocol::Body::None,
        "a second wake at the same time does not take the body from the first"
    );
    assert!(sc
        .w
        .jobs(sc.world)
        .iter()
        .any(|j| j.kind == crate::protocol::JobKind::Wake && j.status == "running" && j.embodied == crate::protocol::Body::Agent));
    sc.fake.job_end(&second, "done", "").await.unwrap();
    hold.notify_one();
    ours.await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wake_whose_world_closes_while_its_prompt_is_built_is_never_sent() {
    let sc = open(waking(), None).await;
    no_quiet(&sc).await;
    let sent = wakes(&sc.fake).len();
    drop(sc.s);
    eventually("the world closes", || !sc.w.app.is_open(sc.world)).await;
    let before = wakes(&sc.fake).len();
    sc.w.app.run_wake(sc.world).await;
    assert_eq!(wakes(&sc.fake).len(), before, "a closed world is not woken, {sent} wakes before the close");
    assert!(!sc.w.app.wakes.of(sc.world).running, "the wake is released");
    assert!(sc.w.logs.all().contains("wake_skipped"));
}

#[tokio::test(flavor = "multi_thread")]
async fn three_wake_errors_in_a_row_stretch_the_interval_to_thirty_minutes_until_a_success_and_nothing_is_retried() {
    let sc = open(waking(), None).await;
    for _ in 0..3 {
        sc.fake.wake_turn(Turn {
            fail: Some(Fail::Status {
                status: 503,
                code: "unavailable",
                message: "meşgul".into(),
                retry_after: None,
            }),
            ..Turn::default()
        });
    }
    sc.fake.wake_turn(Turn {
        answer: "Döndüm.".into(),
        ..Turn::default()
    });
    no_quiet(&sc).await;
    eventually("three failed wakes", || wakes(&sc.fake).len() == 3).await;
    eventually("three errors are counted", || sc.w.app.wakes.of(sc.world).errors == 3).await;
    let third = Instant::now();
    tokio::time::sleep(Duration::from_millis(1_000)).await;
    assert_eq!(wakes(&sc.fake).len(), 3, "after three errors the next wake waits thirty minutes");
    eventually("the wake after the long gap", || wakes(&sc.fake).len() == 4).await;
    assert!(third.elapsed() >= Duration::from_millis(1_500), "{:?}", third.elapsed());
    eventually("the success resets the count", || sc.w.app.wakes.of(sc.world).errors == 0).await;
    let fourth = Instant::now();
    eventually("the usual rhythm is back", || wakes(&sc.fake).len() == 5).await;
    let backoff = Duration::from_millis(sc.w.app.rules.wake_backoff_ms * sc.w.app.rules.wake_pace_permille / 1000);
    assert!(
        fourth.elapsed() < backoff,
        "the usual rhythm, not the thirty-minute gap: {:?}",
        fourth.elapsed()
    );
    let failures = sc.w.logs.all().matches("\"event\":\"wake_error\"").count();
    assert_eq!(failures, 3);
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_17_a_wake_in_quiet_hours_runs_its_tools_and_live_but_its_text_never_reaches_the_person() {
    let mut sc = open(
        Rules {
            life_pace_permille: 10,
            life_tick_ms: 20,
            ..waking()
        },
        None,
    )
    .await;
    let hour = chrono::Timelike::hour(&chrono::Local::now());
    sc.fake.wake_turn(Turn {
        answer: "Bu gece seni düşündüm.".into(),
        tools: vec![
            FakeTool {
                name: "live".into(),
                input: json!({ "activities": [{ "type": "coffee" }] }),
                result: String::new(),
            },
            FakeTool {
                name: "web_search".into(),
                input: json!({ "query": "gece gökyüzü" }),
                result: "yıldızlar".into(),
            },
        ],
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    patch(&sc, json!({ "wake": { "every": 5, "quiet_from": hour, "quiet_to": (hour + 2) % 24 } })).await;
    eventually("the quiet wake", || !wakes(&sc.fake).is_empty()).await;
    let prompt = wake_prompt(&wakes(&sc.fake)[0]);
    assert!(prompt.contains("Şu an sessiz saatler: yazdığın hiçbir şey ona gitmez."), "{prompt}");
    assert!(prompt.contains("`stay_silent` çağrısı hiçbir şey göndermez."), "{prompt}");
    eventually("the quiet wake is logged", || sc.w.logs.all().contains("wake_quiet_text")).await;
    assert!(!sc.w.logs.all().contains("Bu gece seni düşündüm."), "the log holds events, never the text");
    let kept = crate::store::quiet_texts(&sc.w.app.db(), sc.world).unwrap();
    assert!(
        kept.iter().any(|q| q.kind == crate::store::QUIET_WAKE && q.text == "Bu gece seni düşündüm."),
        "the quiet text is kept in the database"
    );
    let results = sc.fake.world_results();
    let live = results.iter().find(|(tool, _, _, _)| tool == "live").expect("live ran");
    assert!(live.2["activities"][0]["type"] == "coffee", "{:?}", live.2);
    let rows = sc.w.activity(sc.world);
    assert!(
        rows.iter().any(|r| r.name == "web_search" && r.source == "wake" && r.status == "done"),
        "the tool ran"
    );
    tokio::time::sleep(Duration::from_millis(200)).await;
    sc.s.caught_up().await;
    assert!(
        !sc.s.seen[from..]
            .iter()
            .any(|v| v["event"]["type"] == "message" && v["event"]["text"] == "Bu gece seni düşündüm."),
        "the person never sees it"
    );
    let own = crate::wake::self_started(&sc.w.app.db(), sc.world)
        .unwrap()
        .expect("the wake's conversation is opened before it asks");
    assert!(store::messages(&sc.w.app.db(), own).unwrap().is_empty(), "nothing is written to the history");
    assert!(!sc.s.seen[from..]
        .iter()
        .any(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "reach_out"));
    sc.s.until_from(from, "the coffee", |v| {
        v["event"]["type"] == "activity_state" && v["event"]["activity"] == "coffee"
    })
    .await;
    eventually("the coffee is logged as the wake's", || {
        sc.w.activity(sc.world).iter().any(|r| r.name == "coffee" && r.source == "wake")
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn blackshard_wakes_triggers_and_robots_that_reach_out_and_a_triggers_final_answer_land_in_the_self_started_conversation() {
    let mut sc = open(steady(), None).await;
    let from = sc.s.seen.len();
    let own_wake = Fake::job("wake", owner());
    sc.fake.job_start(&own_wake).await.unwrap();
    let ran = sc
        .fake
        .tool_start(&own_wake, "r1", "reach_out", json!({ "message": "Günaydın!" }))
        .await
        .unwrap();
    assert_eq!(ran["decision"], "run");
    sc.fake.tool_end(&own_wake, "r1", "reach_out", "done", "sent").await.unwrap();
    sc.fake.job_end(&own_wake, "done", "").await.unwrap();
    let landed = later(&mut sc.s, from, "the reach_out text", |v| {
        v["event"]["type"] == "message" && v["event"]["text"] == "Günaydın!"
    })
    .await;
    let own = landed["event"]["conversation_id"].as_i64().unwrap();
    assert!(sc.s.seen[from..]
        .iter()
        .any(|v| v["event"]["type"] == "conversation" && v["event"]["conversation_id"] == own && v["event"]["self_started"] == true));
    let trigger = a_trigger(&sc.fake).await;
    sc.fake
        .tool_start(&trigger, "r2", "reach_out", json!({ "message": "Hatırlatma: ilaç saati" }))
        .await
        .unwrap();
    sc.fake.tool_end(&trigger, "r2", "reach_out", "error", "").await.unwrap();
    sc.fake.job_end(&trigger, "done", "Tetikleyicinin son cevabı").await.unwrap();
    later(&mut sc.s, from, "the trigger's final answer", |v| {
        v["event"]["type"] == "message" && v["event"]["text"] == "Tetikleyicinin son cevabı"
    })
    .await;
    let parent = a_trigger(&sc.fake).await;
    let robot = Fake::helper(owner(), parent["id"].as_str().unwrap(), 0);
    sc.fake.job_start(&robot).await.unwrap();
    sc.fake
        .tool_start(&robot, "r3", "reach_out", json!({ "message": "Robottan haber" }))
        .await
        .unwrap();
    sc.fake.tool_end(&robot, "r3", "reach_out", "done", "sent").await.unwrap();
    sc.fake.job_end(&robot, "done", "").await.unwrap();
    sc.fake.job_end(&parent, "stopped", "yarıda").await.unwrap();
    later(&mut sc.s, from, "the robot's reach_out", |v| {
        v["event"]["type"] == "message" && v["event"]["text"] == "Robottan haber"
    })
    .await;
    let app_chat = Fake::job("chat", owner());
    sc.fake.job_start(&app_chat).await.unwrap();
    sc.fake
        .tool_start(&app_chat, "r4", "reach_out", json!({ "message": "uygulamadan" }))
        .await
        .unwrap();
    sc.fake.tool_end(&app_chat, "r4", "reach_out", "done", "sent").await.unwrap();
    sc.fake.job_end(&app_chat, "done", "uygulama cevabı").await.unwrap();
    tokio::time::sleep(Duration::from_millis(150)).await;
    let kept: Vec<(String, Option<String>)> = {
        let db = sc.w.app.db();
        let mut stmt = db.prepare("SELECT text, origin FROM messages WHERE conversation_id = ?1 ORDER BY seq").unwrap();
        stmt.query_map([own], |r| Ok((crate::db::read_text(r, 0)?, r.get(1)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    };
    assert_eq!(
        kept,
        vec![
            ("Günaydın!".to_string(), Some("reach_out".to_string())),
            ("Tetikleyicinin son cevabı".to_string(), Some("trigger".to_string())),
            ("Robottan haber".to_string(), Some("reach_out".to_string())),
        ],
        "a failed reach_out, a stopped trigger and app chats are not copied"
    );
    let chat_job = {
        let started = Arc::new(Notify::new());
        let hold = Arc::new(Notify::new());
        sc.fake.turn(Turn {
            answer: "tamam".into(),
            started: Some(started.clone()),
            hold: Some(hold.clone()),
            ..Turn::default()
        });
        sc.s.say(json!({ "type": "send", "text": "cevap ver", "conversation_id": own })).await;
        started.notified().await;
        let job = sc.fake.chats().last().cloned().unwrap().1;
        let denied = sc.fake.tool_start(&job, "r5", "reach_out", json!({ "message": "olmaz" })).await.unwrap();
        assert_eq!(denied["decision"], "deny");
        hold.notify_one();
        job
    };
    let _ = chat_job;
    let answer = later(&mut sc.s, from, "the reply in the self-started conversation", |v| {
        v["event"]["type"] == "message" && v["event"]["text"] == "tamam"
    })
    .await;
    assert_eq!(answer["event"]["conversation_id"], own, "the person can answer there");
}

fn silent_rows(sc: &Scene) -> Vec<(String, String, String)> {
    sc.w.activity(sc.world)
        .into_iter()
        .filter(|a| a.name == crate::wake::SILENCE_TOOL)
        .map(|a| (a.source, a.status, a.actor))
        .collect()
}

async fn woke(sc: &Scene, turn: Turn) {
    let before = wakes(&sc.fake).len();
    sc.fake.wake_turn(turn);
    sc.w.app.run_wake(sc.world).await;
    assert_eq!(wakes(&sc.fake).len(), before + 1, "the wake was asked");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wake_that_stays_silent_logs_one_silent_row_whether_or_not_it_called_stay_silent() {
    let sc = open(steady(), None).await;
    let silent = |sc: &Scene| silent_rows(sc).len();
    woke(
        &sc,
        Turn {
            answer: String::new(),
            ..Turn::default()
        },
    )
    .await;
    assert_eq!(
        silent_rows(&sc),
        vec![("wake".to_string(), "done".to_string(), crate::rules::AGENT.to_string())],
        "an empty answer is a silent wake"
    );
    woke(
        &sc,
        Turn {
            answer: String::new(),
            tools: vec![FakeTool {
                name: crate::wake::SILENCE_TOOL.into(),
                input: json!({ "reason": "uyuyor" }),
                result: "{}".into(),
            }],
            ..Turn::default()
        },
    )
    .await;
    assert_eq!(silent(&sc), 2, "calling stay_silent and answering nothing is still one row for that wake");
    woke(
        &sc,
        Turn {
            answer: String::new(),
            tools: vec![FakeTool {
                name: "web_search".into(),
                input: json!({ "query": "hava" }),
                result: "güneşli".into(),
            }],
            ..Turn::default()
        },
    )
    .await;
    assert_eq!(silent(&sc), 3, "a wake that used tools and then wrote nothing is silent too");
    assert!(sc.w.activity(sc.world).iter().any(|a| a.name == "web_search"), "its tool rows stay");
    woke(
        &sc,
        Turn {
            answer: "Aklıma geldin.".into(),
            ..Turn::default()
        },
    )
    .await;
    assert_eq!(silent(&sc), 3, "a wake that wrote something is not silent");
}

#[tokio::test(flavor = "multi_thread")]
async fn blackshards_own_wake_that_reaches_nobody_logs_the_same_silent_row_and_one_that_writes_none() {
    let sc = open(steady(), None).await;
    let quiet = Fake::job("wake", owner());
    sc.fake.job_start(&quiet).await.unwrap();
    sc.fake.job_end(&quiet, "done", "").await.unwrap();
    assert_eq!(
        silent_rows(&sc),
        vec![("blackshard_wake".to_string(), "done".to_string(), crate::rules::AGENT.to_string())]
    );
    let chose = Fake::job("wake", owner());
    sc.fake.job_start(&chose).await.unwrap();
    sc.fake.tool_start(&chose, "s1", crate::wake::SILENCE_TOOL, json!({})).await.unwrap();
    sc.fake.tool_end(&chose, "s1", crate::wake::SILENCE_TOOL, "done", "{}").await.unwrap();
    sc.fake.job_end(&chose, "silent", "").await.unwrap();
    assert_eq!(silent_rows(&sc).len(), 2, "its own stay_silent call is the one row");
    let spoke = Fake::job("wake", owner());
    sc.fake.job_start(&spoke).await.unwrap();
    sc.fake
        .tool_start(&spoke, "r1", crate::wake::REACH_TOOL, json!({ "message": "selam" }))
        .await
        .unwrap();
    sc.fake.tool_end(&spoke, "r1", crate::wake::REACH_TOOL, "done", "{}").await.unwrap();
    sc.fake.job_end(&spoke, "done", "selam").await.unwrap();
    assert_eq!(silent_rows(&sc).len(), 2, "a wake that reached out is not silent");
}
