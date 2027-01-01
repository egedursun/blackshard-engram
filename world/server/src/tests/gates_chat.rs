use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use rmcp::model::CallToolResult;
use serde_json::{json, Value};
use tokio::sync::Notify;

use super::answered;
use super::body::{owner, paced, scene, Scene};
use crate::db::now_ms;
use crate::protocol::JobKind;
use crate::rules::{Rules, AGENT, RULES};
use crate::store;
use crate::testkit::{eventually, of_type, quick, start, start_with, Fail, Fake, FakeTool, Screen, TestWorld, Turn, WAIT};
use crate::text::{fill, memory_words, say, wake_words, Code, Lang, MemoryWords, WakeWords, MONTHS};

const DAY_MS: i64 = 24 * 60 * 60 * 1000;

async fn later(s: &mut Screen, from: usize, what: &str, check: impl Fn(&Value) -> bool) -> Value {
    if let Some(found) = s.seen.iter().skip(from).find(|v| check(v)).cloned() {
        return found;
    }
    let deadline = tokio::time::Instant::now() + crate::testkit::LONG;
    loop {
        match s.next_before(deadline).await {
            Some(v) if check(&v) => return v,
            Some(_) => {}
            None => panic!("the screen went quiet before {what}"),
        }
    }
}

fn settled(v: &Value) -> bool {
    v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["status"] != "streaming" && v["event"]["status"] != "queued"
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
    later(&mut sc.s, from, "the answer", |v| settled(v) && v["event"]["conversation_id"] == c).await
}

async fn patch(w: &TestWorld, cookie: &str, body: Value) -> (u16, Value) {
    let answer = w
        .http
        .patch(w.url("/api/settings"))
        .header("cookie", format!("engram_world={cookie}"))
        .json(&body)
        .send()
        .await
        .unwrap();
    (answer.status().as_u16(), answer.json().await.unwrap_or(Value::Null))
}

fn shown(result: &CallToolResult) -> String {
    result
        .content
        .iter()
        .filter_map(|c| c.as_text().map(|t| t.text.clone()))
        .collect::<Vec<_>>()
        .join("\n")
}

fn note_of_last_start(fake: &Fake) -> String {
    fake.calls()
        .into_iter()
        .filter(|(tool, _, _)| tool == crate::hooks::JOB_START)
        .map(|(_, _, a)| a["note"].as_str().unwrap_or("").to_string())
        .next_back()
        .unwrap_or_default()
}

fn chat_job(sc: &Scene) -> Option<store::JobRow> {
    sc.w.jobs(sc.world).into_iter().find(|j| j.kind == JobKind::Chat && j.status == "running")
}

const TR_MEMORY: [&str; 8] = [
    "{name} adlı kişinin dijital klonusun; {name} olarak, birinci tekil şahısla konuşursun. Bu konuşmanın hafızasını yazıyorsun. Konuşma uzadığında bu hafıza eski mesajların yerine geçer ve konuşmaya onunla devam edersin; diğer konuşmalarında da bu konuşmayı onunla hatırlarsın. Bu yüzden konuşmaya kaldığın yerden devam etmek için gereken her şeyi yaz.\n\nBu bölümleri kullan, boş kalanı yazma:\n\nKonuştuğum kişi:\nBekleyen: (kişinin benden isteyip henüz karşılamadığım şeyler)\nİstekleri ve kuralları:\nOlanlar:\nÖnemli ayrıntılar:\nKararlar ve sözlerim:\nCevaplanan sorular:\nDoğrulanmamış: (emin olunmadan söylenenler)\nTon ve duygular:\n\nKısa maddeler kullan. Adları, tarihleri ve sayıları söylendiği gibi yaz. Her bilgiyi bir kez yaz. Yalnızca konuşmada olanları yaz. Konuşmanın dilinde yaz; belli değilse {language} yaz. Yalnızca hafızayı yaz, başka bir şey ekleme.",
    "Konuşma {started} tarihinde başladı. {name}, {with} ile konuşuyordu.\n\nDöküm ({name} satırları senin sözlerin):\n\n{transcript}\n\nBu konuşmanın hafızasını yaz.",
    "Konuşma {started} tarihinde başladı. {name}, {with} ile konuşuyordu.\n\nŞimdiye kadarki hafızan:\n\n{previous}\n\nArdından gelen kısmın dökümü ({name} satırları senin sözlerin):\n\n{transcript}\n\nYalnızca bu yeni kısmın hafızasını aynı bölümlerle yaz.",
    "Konuşma {started} tarihinde başladı. {name}, {with} ile konuşuyordu.\n\nBu konuşmanın önceki kısmına dair hafızan:\n\n{previous}\n\nArdından gelen kısmın dökümü ({name} satırları senin sözlerin):\n\n{transcript}\n\nHafızanı bu kısımla güncelleyip aynı bölümlerle yeniden yaz. Yeni bilgi eskisinin yerine geçer; değişmeyenleri koru.",
    "(gösterdi: {names})",
    "Karşıdaki",
    "kim olduğunu belirtmeyen biri",
    "(sessiz kaldı, cevap vermedi)",
];
const TR_WAKE: [&str; 9] = [
    " Bu konuşmadaki kişi: {name}.",
    " Bu konuşmadaki kişi sana adını vermeden yazıyor.",
    "En son {when} konuştunuz; son yazan oydu.",
    "En son {when} konuştunuz; son yazan sendin.",
    "Henüz hiç konuşmadınız.",
    "Onunla en son konuşman (son mesaj {when}):",
    "\nBu konuşmadan aklında kalanlar:\n{memory}",
    "\nKonuşmanın henüz anı olmamış kısmı, olduğu gibi:\n{tail}",
    "(henüz yok)",
];
const TR_MONTHS: [&str; 12] = [
    "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];
const TR_PROMPT_HEAD: &str = "Şu an {now}. Sana kimse yazmadı; kendi başınasın.{person}\n\n{last}{talks}";
const TR_PROMPT_TAIL: &str = "\n\nDaha önce ona kendiliğinden gönderdiklerin:\n{earlier}";
const EN_MEMORY: [&str; 8] = [
    "You are the digital clone of {name}; you speak as {name}, in the first person. You are writing your memory of this conversation. When the conversation grows long, this memory takes the place of the earlier messages and you carry on from it; in your other conversations it is how you remember this one. So write everything you need to carry on from where you left off.\n\nUse these sections and leave out any that would be empty:\n\nThe person I talked with:\nPending: (what the person asked of me that I haven't done yet)\nTheir requests and rules:\nWhat happened:\nImportant details:\nDecisions and my promises:\nAnswered questions:\nUnverified: (what was said without being sure)\nTone and feelings:\n\nUse short items. Write names, dates and numbers exactly as they were said. Write each piece of information once. Write only what happened in the conversation. Write in the language of the conversation; if that isn't clear, in {language}. Write only the memory, nothing else.",
    "The conversation started on {started}. {name} was talking with {with}.\n\nTranscript (the lines of {name} are your own words):\n\n{transcript}\n\nWrite your memory of this conversation.",
    "The conversation started on {started}. {name} was talking with {with}.\n\nYour memory so far:\n\n{previous}\n\nTranscript of the part that came next (the lines of {name} are your own words):\n\n{transcript}\n\nWrite the memory of only this new part, with the same sections.",
    "The conversation started on {started}. {name} was talking with {with}.\n\nYour memory of the earlier part of this conversation:\n\n{previous}\n\nTranscript of the part that came after it (the lines of {name} are your own words):\n\n{transcript}\n\nUpdate your memory with this part and rewrite it with the same sections. Newer information replaces older; keep what hasn't changed.",
    "(showed: {names})",
    "The person",
    "someone who didn't say who they are",
    "(stayed silent and didn't answer)",
];
const EN_WAKE: [&str; 9] = [
    " The person this conversation is with: {name}.",
    " The person this conversation is with is the one who writes to you without giving a name.",
    "You last talked {when}; they wrote last.",
    "You last talked {when}; you wrote last.",
    "You haven't talked yet.",
    "Your latest conversation with them (last message {when}):",
    "\nWhat you kept from it:\n{memory}",
    "\nThe part that is not a memory yet, as it was said:\n{tail}",
    "(nothing yet)",
];
const EN_MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];
const EN_PROMPT_HEAD: &str = "It is {now}. Nobody has written to you; you are on your own.{person}\n\n{last}{talks}";
const EN_PROMPT_TAIL: &str = "\n\nWhat you already sent them on your own:\n{earlier}";

fn tables(w: &TestWorld) -> Vec<String> {
    let db = w.app.db();
    let mut stmt = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%' AND name NOT LIKE '%fts%' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .unwrap();
    stmt.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect()
}

fn time_columns(w: &TestWorld, table: &str) -> Vec<String> {
    let db = w.app.db();
    let mut stmt = db.prepare(&format!("PRAGMA table_info({table})")).unwrap();
    stmt.query_map([], |r| r.get::<_, String>(1))
        .unwrap()
        .map(Result::unwrap)
        .filter(|c| c.ends_with("_at"))
        .collect()
}

fn rowids(w: &TestWorld, table: &str) -> BTreeSet<i64> {
    let db = w.app.db();
    let mut stmt = db.prepare(&format!("SELECT rowid FROM {table}")).unwrap();
    stmt.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stopped_job_waits_five_seconds_by_default_for_its_end_before_it_is_closed_here() {
    assert_eq!(RULES.stop_wait_ms, 5_000);
    let mut sc = scene(paced(20)).await;
    assert_eq!(sc.w.app.rules.stop_wait_ms, RULES.stop_wait_ms);
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "hiç bitmeyecek".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ignore_stop: true,
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "uzun iş" })).await;
    started.notified().await;
    let job = chat_job(&sc).unwrap();
    let stopped = Instant::now();
    sc.s.say(json!({ "type": "stop" })).await;
    later(&mut sc.s, from, "the partial", settled).await;
    let status = |sc: &Scene| store::job(&sc.w.app.db(), &job.id).unwrap().unwrap().status;
    tokio::time::sleep(Duration::from_millis(3_000)).await;
    assert_eq!(status(&sc), "running", "the job is still waited for three seconds after the stop");
    let deadline = Instant::now() + Duration::from_millis(RULES.stop_wait_ms) + WAIT;
    while status(&sc) == "running" {
        assert!(Instant::now() < deadline, "the job is never closed here");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let waited = stopped.elapsed();
    assert_eq!(status(&sc), "stopped");
    assert!(waited >= Duration::from_millis(RULES.stop_wait_ms), "closed after {waited:?}");
    eventually("the close here is logged", || sc.w.logs.all().contains("chat_closed_here")).await;
    hold.notify_one();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_over_the_body_limit_is_never_sent_and_ends_as_request_too_large() {
    assert_eq!(RULES.request_body_bytes, 64 * 1024 * 1024);
    let rules = Rules {
        request_body_bytes: 4_000,
        ..paced(20)
    };
    let mut sc = scene(rules).await;
    let before = sc.fake.chats().len();
    let failed = ask(&mut sc, &"ç".repeat(3_000), None).await;
    assert_eq!(failed["event"]["status"], "error");
    assert_eq!(failed["event"]["error"]["error"]["code"], "request_too_large");
    assert_eq!(failed["event"]["error"]["error"]["tr"], say(Code::RequestTooLarge, Lang::Tr));
    assert_eq!(failed["event"]["error"]["error"]["en"], say(Code::RequestTooLarge, Lang::En));
    assert_eq!(failed["event"]["error"]["retry"], false);
    assert_eq!(sc.fake.chats().len(), before, "nothing over the limit reaches BlackShard");
    let small = ask(&mut sc, "kısa", None).await;
    assert_eq!(small["event"]["status"], "done");
    assert_eq!(sc.fake.chats().len(), before + 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_503_is_tried_again_after_two_then_five_seconds_by_default() {
    assert_eq!(RULES.unavailable_retry_ms, [2_000, 5_000, 15_000]);
    let mut sc = scene(paced(20)).await;
    assert_eq!(sc.w.app.rules.unavailable_retry_ms, RULES.unavailable_retry_ms);
    for _ in 0..2 {
        sc.fake.turn(Turn {
            fail: Some(Fail::Status {
                status: 503,
                code: "unavailable",
                message: "Hafıza hazır değil.".into(),
                retry_after: None,
            }),
            ..Turn::default()
        });
    }
    let before = sc.fake.chats().len();
    let from = sc.s.seen.len();
    let sent = Instant::now();
    let done = ask(&mut sc, "hazır mı", None).await;
    let took = sent.elapsed();
    assert_eq!(done["event"]["status"], "done");
    assert_eq!(sc.fake.chats().len(), before + 3);
    assert!(took >= Duration::from_millis(7_000), "two waits of 2 and 5 seconds, took {took:?}");
    let waits: Vec<i64> = sc.s.seen[from..]
        .iter()
        .filter(|v| v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["error"]["next_try_at"].is_i64())
        .map(|v| v["event"]["error"]["next_try_at"].as_i64().unwrap() - v["server_time"].as_i64().unwrap())
        .collect();
    assert_eq!(waits.len(), 2, "{waits:?}");
    for (wait, rule) in waits.iter().zip([2_000_i64, 5_000]) {
        assert!(*wait <= rule && *wait > rule - 1_000, "the ladder waits {waits:?}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_note_brings_only_the_newest_five_other_summaries_and_puts_them_after_the_life_lines() {
    assert_eq!(RULES.note_summaries, 5);
    let mut sc = scene(paced(20)).await;
    {
        let db = sc.w.app.db();
        for n in 1..=7_i64 {
            let other = store::add_conversation(&db, sc.world, &format!("eski {n}")).unwrap();
            db.execute(
                "INSERT INTO summary_parts (conversation_id, kind, from_seq, to_seq, text, created_at) VALUES (?1, 'part', 1, 2, ?2, ?3)",
                rusqlite::params![other, crate::db::pack(&format!("Eski anı {n}.")), n],
            )
            .unwrap();
        }
    }
    ask(&mut sc, "yeni konu", None).await;
    let note = note_of_last_start(&sc.fake);
    let parts: Vec<&str> = note.split("\n\n").collect();
    assert_eq!(parts[0], say(Code::NoteHeader, Lang::Tr), "{note}");
    let summaries = parts.last().unwrap();
    assert!(summaries.starts_with(&say(Code::NoteSummaries, Lang::Tr)), "{note}");
    assert!(parts.len() >= 3, "the life lines come first: {note}");
    assert!(parts[1..parts.len() - 1].iter().all(|p| !p.contains("Eski anı")), "{note}");
    let lines: Vec<&str> = summaries.lines().skip(1).collect();
    assert_eq!(
        lines,
        vec![
            "- eski 7: Eski anı 7.",
            "- eski 6: Eski anı 6.",
            "- eski 5: Eski anı 5.",
            "- eski 4: Eski anı 4.",
            "- eski 3: Eski anı 3.",
        ]
    );
    assert!(!note.contains("Eski anı 2.") && !note.contains("Eski anı 1."));
}

#[test]
fn the_wake_and_memory_texts_keep_blackshards_proactive_and_agent_summary_wording_and_the_notice_names_them() {
    let notice = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("NOTICE")).unwrap();
    for named in [
        "src/wake.rs",
        "src-tauri/src/agent/proactive.rs",
        "src/memory.rs",
        "src-tauri/src/agent/summary.rs",
        "src/text.rs (MemoryWords, WakeWords",
        "src-tauri/locales/{tr,en}/ai.json",
    ] {
        assert!(notice.contains(named), "the NOTICE names {named}");
    }
    let memory = [
        MemoryWords::System,
        MemoryWords::Input,
        MemoryWords::PartInput,
        MemoryWords::CompactInput,
        MemoryWords::Shown,
        MemoryWords::UnknownSpeaker,
        MemoryWords::UnknownWith,
        MemoryWords::Silent,
    ];
    let wake = [
        WakeWords::Person,
        WakeWords::PersonAnonymous,
        WakeWords::LastTheirs,
        WakeWords::LastYours,
        WakeWords::LastNever,
        WakeWords::TalksLatest,
        WakeWords::TalksMemory,
        WakeWords::TalksTail,
        WakeWords::NothingYet,
    ];
    for (lang, pick, mem, wak, months, head, tail) in [
        ("tr", Lang::Tr, TR_MEMORY, TR_WAKE, TR_MONTHS, TR_PROMPT_HEAD, TR_PROMPT_TAIL),
        ("en", Lang::En, EN_MEMORY, EN_WAKE, EN_MONTHS, EN_PROMPT_HEAD, EN_PROMPT_TAIL),
    ] {
        for (words, expected) in memory.iter().zip(mem) {
            assert_eq!(pick.pick(memory_words(*words)), expected, "{lang} memory text");
        }
        for (words, expected) in wake.iter().zip(wak) {
            assert_eq!(pick.pick(wake_words(*words)), expected, "{lang} wake text");
        }
        for (month, expected) in MONTHS.iter().zip(months) {
            assert_eq!(pick.pick(*month), expected, "{lang} month");
        }
        let ours = pick.pick(wake_words(WakeWords::Prompt));
        assert!(ours.starts_with(head), "{lang} prompt keeps the opening of proactive.prompt");
        assert!(ours.ends_with(tail), "{lang} prompt keeps the close of proactive.prompt");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_wake_message_tells_the_time_the_latest_summary_and_how_many_other_conversations_there_are() {
    let mut sc = scene(paced(20)).await;
    let latest = ask(&mut sc, "deniz kenarı", None).await["event"]["conversation_id"].as_i64().unwrap();
    crate::memory::add_part(&sc.w.app.db(), latest, crate::memory::PART, 1, 2, "Kişi deniz kenarında yaşamak istiyor.").unwrap();
    ask(&mut sc, "devam edelim", Some(latest)).await;
    let now = now_ms() + 3 * 60 * 60 * 1000;
    let today = crate::calendar::calendar_at(now, sc.w.app.zone_of(sc.world));
    for (lang, opening) in [(Lang::Tr, "Şu an "), (Lang::En, "It is ")] {
        let clock = crate::calendar::now_words(&today, lang);
        let prompt = sc.w.app.wake_prompt(sc.world, false, lang, now);
        let w = |k| lang.pick(wake_words(k));
        assert!(prompt.starts_with(&format!("{opening}{clock}.")), "{prompt}");
        assert!(
            prompt.contains(&fill(w(WakeWords::TalksMemory), &[("memory", "Kişi deniz kenarında yaşamak istiyor.")])),
            "{prompt}"
        );
        assert!(prompt.contains(&fill(w(WakeWords::TalksMore), &[("count", "1")])), "{prompt}");
        let tail = prompt.split(w(WakeWords::TalksTail).split('{').next().unwrap()).nth(1).unwrap_or("");
        assert!(
            tail.contains("devam edelim") && !tail.contains("deniz kenarı"),
            "only the part after the summary: {prompt}"
        );
        assert!(prompt.contains(w(WakeWords::Question)) && prompt.contains(w(WakeWords::Rule)));
    }
    let more = ask(&mut sc, "üçüncü", None).await["event"]["conversation_id"].as_i64().unwrap();
    assert_ne!(more, latest);
    let prompt = sc.w.app.wake_prompt(sc.world, false, Lang::Tr, now);
    assert!(prompt.contains(&fill(lang_tr(WakeWords::TalksMore), &[("count", "2")])), "{prompt}");
}

fn lang_tr(k: WakeWords) -> &'static str {
    Lang::Tr.pick(wake_words(k))
}

#[test]
fn blackshards_own_wakes_and_triggers_have_no_road_from_the_world() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut files = Vec::new();
    let mut stack = vec![src.clone()];
    while let Some(dir) = stack.pop() {
        for entry in std::fs::read_dir(&dir).unwrap() {
            let path = entry.unwrap().path();
            let name = path.file_name().unwrap().to_string_lossy().to_string();
            if path.is_dir() {
                if name != "tests" && name != "testkit" {
                    stack.push(path);
                }
            } else if name.ends_with(".rs") {
                files.push(path);
            }
        }
    }
    let mut routes = BTreeSet::new();
    let mut resources = 0;
    for file in &files {
        let text = std::fs::read_to_string(file).unwrap();
        let live = text.split("#[cfg(test)]").next().unwrap();
        for (i, _) in live.match_indices("\"/v1/") {
            let rest = &live[i + 1..];
            routes.insert(rest[..rest.find('"').unwrap()].to_string());
        }
        assert!(!live.contains(".call_tool("), "{} calls a BlackShard tool", file.display());
        for (i, _) in live.match_indices("read_resource(") {
            assert!(
                live[i..].starts_with("read_resource(ReadResourceRequestParams::new(PROFILE_URI))")
                    || live[i..].starts_with("read_resource(ReadResourceRequestParams::new(PROFILE_PHOTO_URI))")
                    || live[i..].starts_with("read_resource(ReadResourceRequestParams::new(PROFILE_PHOTO_FULL_URI))"),
                "{}",
                file.display()
            );
            resources += 1;
        }
        for word in ["/triggers", "/proactive", "proactive_settings", "trigger_settings"] {
            assert!(!live.contains(word), "{} reaches {word}", file.display());
        }
    }
    assert_eq!(
        routes,
        BTreeSet::from([
            "/v1/models".to_string(),
            "/v1/chat/completions".to_string(),
            "/v1/files/".to_string(),
            "/v1/conversations/".to_string(),
            "/v1/collective/".to_string(),
            "/v1/events".to_string(),
            "/v1/audio/transcriptions".to_string(),
            "/v1/audio/speech".to_string(),
            "/v1/audio/voice".to_string(),
            "/v1/state/".to_string(),
            "/v1/made".to_string(),
            "/v1/shells/".to_string(),
            "/v1/helpers/".to_string(),
            "/v1/tasks/".to_string(),
            "/v1/rewind".to_string(),
            "/v1/specters".to_string(),
            "/v1/permissions".to_string(),
            "/v1/artifacts/".to_string(),
            "/v1/questions".to_string(),
            "/v1/approvals/".to_string()
        ]),
        "/v1/questions only lists and answers the world's own ask_user questions; /v1/approvals/ only passes the person's answer to an approval in the world's own key's work (BlackShard checks owns_work and answers 404 approval_gone for anything else)"
    );
    assert_eq!(
        resources, 3,
        "the profile and its photo, full size or small, are the only resources the world reads"
    );
    assert_eq!(crate::rules::PROFILE_URI, "blackshard://profile");
    assert_eq!(crate::rules::PROFILE_PHOTO_URI, "blackshard://profile/photo");
    assert_eq!(crate::rules::PROFILE_PHOTO_FULL_URI, "blackshard://profile/photo/full");
    let blackshard = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../src-tauri/src/serve/mcp.rs")).unwrap();
    for (name, uri) in [
        ("PROFILE_URI", crate::rules::PROFILE_URI),
        ("PROFILE_PHOTO_URI", crate::rules::PROFILE_PHOTO_URI),
        ("PROFILE_PHOTO_FULL_URI", crate::rules::PROFILE_PHOTO_FULL_URI),
    ] {
        assert!(
            blackshard.contains(&format!("pub const {name}: &str = \"{uri}\";")),
            "BlackShard serves {uri} as {name}"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn fifteen_quiet_minutes_are_the_default_and_the_sweep_comes_every_two_minutes() {
    assert_eq!(RULES.summary_idle_ms, 15 * 60 * 1000);
    assert_eq!(RULES.summary_sweep_ms, 2 * 60 * 1000);
    let mut sc = scene(paced(20)).await;
    assert_eq!(
        (sc.w.app.rules.summary_idle_ms, sc.w.app.rules.summary_sweep_ms),
        (RULES.summary_idle_ms, RULES.summary_sweep_ms)
    );
    let c = ask(&mut sc, "sessizlik", None).await["event"]["conversation_id"].as_i64().unwrap();
    let back = |ms: i64| {
        sc.w.app
            .db()
            .execute(
                "UPDATE messages SET created_at = ?2 - ?3 WHERE conversation_id = ?1",
                rusqlite::params![c, now_ms(), ms],
            )
            .unwrap();
    };
    let asked = || sc.fake.asked("summary").len();
    back(14 * 60 * 1000);
    sc.w.app.memory_sweep().await;
    assert_eq!(asked(), 0, "fourteen quiet minutes are not enough");
    back(16 * 60 * 1000);
    tokio::time::sleep(Duration::from_millis(1_500)).await;
    assert_eq!(asked(), 0, "nothing sweeps on its own within seconds");
    sc.w.app.memory_sweep().await;
    assert!(asked() >= 1, "sixteen quiet minutes bring a summary");
    let parts = crate::memory::parts(&sc.w.app.db(), c).unwrap();
    assert_eq!(parts.len(), 1);
    assert_eq!(parts[0].kind, crate::memory::PART);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_compaction_folds_the_previous_compact_summary_and_the_next_part_into_one_summary() {
    let rules = Rules {
        summary_sweep_ms: 60 * 60 * 1000,
        ..paced(20)
    };
    let mut sc = scene(rules).await;
    let c = ask(&mut sc, "lacivert", None).await["event"]["conversation_id"].as_i64().unwrap();
    ask(&mut sc, "turuncu", Some(c)).await;
    ask(&mut sc, "zümrüt", Some(c)).await;
    crate::memory::add_part(&sc.w.app.db(), c, crate::memory::COMPACT, 2, 4, "Önceki sıkıştırma: kişi turuncu dedi.").unwrap();
    sc.fake.summary_turn(Turn {
        answer: "Tek yeni özet: turuncu ve zümrüt.".into(),
        ..Turn::default()
    });
    let before = sc.fake.asked("summary").len();
    assert!(sc.w.app.compact(c, 6).await);
    let asked = sc.fake.asked("summary");
    assert_eq!(asked.len(), before + 1);
    let content = asked.last().unwrap().0["messages"][0]["content"].as_str().unwrap().to_string();
    let frame = Lang::Tr.pick(memory_words(MemoryWords::CompactInput));
    let lead = &frame[frame.find("\n\n").unwrap() + 2..frame.find("{previous}").unwrap()];
    assert!(content.contains(&format!("{lead}Önceki sıkıştırma: kişi turuncu dedi.")), "{content}");
    assert!(content.contains("zümrüt"), "{content}");
    assert!(
        !content.contains("lacivert") && !content.contains(": turuncu"),
        "the folded part is not sent twice: {content}"
    );
    let compacts: Vec<_> = crate::memory::parts(&sc.w.app.db(), c)
        .unwrap()
        .into_iter()
        .filter(|p| p.kind == crate::memory::COMPACT)
        .collect();
    let newest = crate::memory::latest_compact(&compacts).unwrap();
    assert_eq!((newest.to_seq, newest.text.as_str()), (6, "Tek yeni özet: turuncu ve zümrüt."));
    ask(&mut sc, "sonra", Some(c)).await;
    let body = sc.fake.chats().last().unwrap().0.clone();
    let sent = body["messages"].to_string();
    assert!(sent.contains("Tek yeni özet: turuncu ve zümrüt."));
    assert!(!sent.contains("Önceki sıkıştırma"), "one summary goes, not two: {sent}");
}

#[tokio::test(flavor = "multi_thread")]
async fn every_stored_time_is_utc_epoch_milliseconds() {
    let started = now_ms();
    let mut sc = scene(paced(20)).await;
    ask(&mut sc, "zaman", None).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    sc.fake.tool_start(&job, "t1", "web_search", json!({ "query": "saat" })).await.unwrap();
    sc.fake.tool_end(&job, "t1", "web_search", "done", "öğlen").await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "drink" }] }), &job).await;
    assert!(!failed, "{answer}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
    eventually("the drink is written", || {
        sc.w.app
            .db()
            .query_row("SELECT count(*) FROM life_activities WHERE ended_at IS NOT NULL", [], |r| r.get::<_, i64>(0))
            .unwrap()
            > 0
    })
    .await;
    let ended = now_ms();
    assert!(ended - started < DAY_MS);
    let mut seen = BTreeMap::new();
    for table in tables(&sc.w) {
        for column in time_columns(&sc.w, &table) {
            let db = sc.w.app.db();
            let mut stmt = db
                .prepare(&format!("SELECT typeof({column}), {column} FROM {table} WHERE {column} IS NOT NULL"))
                .unwrap();
            let rows: Vec<(String, i64)> = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get::<_, i64>(1).unwrap_or(-1))))
                .unwrap()
                .map(Result::unwrap)
                .collect();
            for (kind, value) in &rows {
                assert_eq!(kind, "integer", "{table}.{column}");
                assert!(
                    *value >= started - 1_000 && *value <= ended + DAY_MS,
                    "{table}.{column} = {value} is not epoch milliseconds between {started} and {ended}"
                );
            }
            if !rows.is_empty() {
                seen.insert(format!("{table}.{column}"), rows.len());
            }
        }
    }
    for column in [
        "connections.created_at",
        "worlds.created_at",
        "world_keys.added_at",
        "needs.updated_at",
        "jobs.started_at",
        "jobs.ended_at",
        "activity_log.started_at",
        "activity_log.ended_at",
        "conversations.created_at",
        "messages.created_at",
        "hook_events.received_at",
        "life_activities.started_at",
    ] {
        assert!(seen.contains_key(column), "{column} was checked: {seen:?}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn old_records_stay_while_only_old_hook_events_are_pruned() {
    let rules = Rules {
        hook_events_keep_ms: 300,
        hook_events_prune_every_ms: 50,
        body_sweep_every_ms: 50,
        summary_sweep_ms: 50,
        ..paced(20)
    };
    let mut sc = scene(rules).await;
    ask(&mut sc, "eski kayıt", None).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    sc.fake.tool_start(&job, "o1", "web_search", json!({ "query": "eski" })).await.unwrap();
    sc.fake.tool_end(&job, "o1", "web_search", "done", "eski sonuç").await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "drink" }] }), &job).await;
    assert!(!failed, "{answer}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
    eventually("the drink is done", || {
        sc.w.app
            .db()
            .query_row("SELECT count(*) FROM life_activities WHERE status = 'done'", [], |r| r.get::<_, i64>(0))
            .unwrap()
            > 0
    })
    .await;
    eventually("the jobs are closed", || sc.w.jobs(sc.world).iter().all(|j| j.status != "running")).await;
    let kept = ["conversations", "messages", "jobs", "activity_log", "life_activities", "world_keys", "worlds"];
    for table in kept.iter().chain(["hook_events"].iter()) {
        for column in time_columns(&sc.w, table) {
            sc.w.app
                .db()
                .execute(
                    &format!("UPDATE {table} SET {column} = {column} - ?1 WHERE {column} IS NOT NULL"),
                    [400 * DAY_MS],
                )
                .unwrap();
        }
    }
    let before: Vec<(&str, BTreeSet<i64>)> = kept.iter().map(|t| (*t, rowids(&sc.w, t))).collect();
    assert!(before.iter().all(|(t, ids)| !ids.is_empty() || *t == "life_activities"), "{before:?}");
    eventually("old hook events are pruned", || rowids(&sc.w, "hook_events").is_empty()).await;
    tokio::time::sleep(Duration::from_millis(500)).await;
    sc.w.app.memory_sweep().await;
    sc.w.app.prune_events();
    for (table, ids) in before {
        let now = rowids(&sc.w, table);
        assert!(ids.is_subset(&now), "{table} lost {:?}", ids.difference(&now).collect::<Vec<_>>());
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_key_without_a_person_keeps_its_own_world_and_its_jobs_land_there() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k0 = fake.key("k0", None);
    let (cookie, world) = w.signed_in(c, &k0).await;
    let mut s = w.screen(&cookie).await;
    assert_eq!(answered(&mut s, "kişisiz anahtar").await["event"]["status"], "done");
    eventually("the chat job is matched", || {
        w.jobs(world).iter().any(|j| j.kind == JobKind::Chat && j.blackshard_job_id.is_some())
    })
    .await;
    assert!(w.world(world).unwrap().person_id.is_none(), "no person is made up");
    let trigger = Fake::job("trigger", Fake::owner("k0", None));
    fake.job_start(&trigger).await.unwrap();
    fake.job_end(&trigger, "done", "").await.unwrap();
    let id = trigger["id"].as_str().unwrap();
    assert!(
        w.jobs(world).iter().any(|j| j.blackshard_job_id.as_deref() == Some(id)),
        "the key's job lands in the key's world"
    );
    assert_eq!(w.signed_in(c, &k0).await.1, world, "the key opens its world again");
    let k9 = fake.key("k9", None);
    let (_, other) = w.signed_in(c, &k9).await;
    assert_ne!(other, world, "another person-less key has its own world");
    assert!(w.jobs(other).iter().all(|j| j.blackshard_job_id.as_deref() != Some(id)));
    assert_eq!(answered(&mut s, "yine").await["event"]["status"], "done");
    assert_eq!(w.session_world(&cookie), Some(world));
    assert_eq!(w.jobs(world).iter().filter(|j| j.kind == JobKind::Chat).count(), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_key_given_to_another_person_opens_that_persons_world_and_the_old_world_keeps_its_records() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, old) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    let first = answered(&mut s, "eski kişi").await;
    eventually("the first person is learned", || w.world(old).unwrap().person_id.as_deref() == Some("p1")).await;
    let kept = first["event"]["conversation_id"].as_i64().unwrap();
    let kept_messages = store::messages(&w.app.db(), kept).unwrap().len();
    fake.reassign("k1", Some("p2"));
    let from = s.mark();
    let done = answered(&mut s, "yeni kişi").await;
    assert_eq!(done["event"]["status"], "done");
    let new = w.session_world(&cookie).unwrap();
    assert_ne!(new, old, "the key now opens the new person's world");
    assert_eq!(w.world(new).unwrap().person_id.as_deref(), Some("p2"));
    let moved = done["event"]["conversation_id"].as_i64().unwrap();
    assert_eq!(store::conversation(&w.app.db(), moved).unwrap().unwrap().0, new);
    s.until_from(from, "the screen switches to the new world", |v| {
        v["event"]["type"] == "snapshot" && v["event"]["world"]["world_id"] == new
    })
    .await;
    let still = w.world(old).expect("the old world stays");
    assert_eq!(still.person_id.as_deref(), Some("p1"));
    assert_eq!(store::conversation(&w.app.db(), kept).unwrap().unwrap().0, old);
    assert_eq!(store::messages(&w.app.db(), kept).unwrap().len(), kept_messages);
    assert!(w.jobs(old).iter().any(|j| j.kind == JobKind::Chat), "the old world's jobs stay");
    assert_eq!(w.signed_in(c, &key).await.1, new);
}

#[tokio::test(flavor = "multi_thread")]
async fn walk_speed_is_two_by_default_and_held_between_half_and_the_root_limit_max() {
    assert_eq!((RULES.walk_speed_mms, RULES.walk_speed_min_mms, RULES.walk_speed_max_mms), (2_000, 500, 4_800));
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let (_, settings) = patch(&w, &cookie, json!({})).await;
    assert_eq!(settings["walk_speed"], json!(2.0));
    for (speed, status) in [(0.49, 400), (0.5, 200), (5.0, 400), (4.8, 200), (4.81, 400), (-1.0, 400)] {
        let (got, body) = patch(&w, &cookie, json!({ "walk_speed": speed })).await;
        assert_eq!(got, status, "{speed}: {body}");
        if status == 200 {
            assert_eq!(body["walk_speed"], json!(speed));
            assert_eq!(w.app.settings_of(world).speed_mms, (speed * 1000.0) as u64);
        }
    }
    assert_eq!(w.app.settings_of(world).speed_mms, 4_800, "a refused speed changes nothing");
}

#[tokio::test(flavor = "multi_thread")]
async fn item_copies_are_four_by_default_and_held_between_one_and_four() {
    assert_eq!((RULES.copies, RULES.copies_min, RULES.copies_max), (4, 1, 4));
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let (_, settings) = patch(&w, &cookie, json!({})).await;
    assert_eq!(settings["copies"], 4);
    for (copies, status) in [(0, 400), (1, 200), (2, 200), (4, 200), (5, 400), (9, 400)] {
        let (got, body) = patch(&w, &cookie, json!({ "copies": copies })).await;
        assert_eq!(got, status, "{copies}: {body}");
        if status == 200 {
            assert_eq!(body["copies"], copies);
        }
    }
    assert_eq!(w.app.settings_of(world).copies, 4, "a refused count changes nothing");
}

fn unhooked_rules() -> Rules {
    Rules {
        life_pace_permille: 20,
        life_tick_ms: 20,
        ..paced(10)
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn without_hooks_needs_forced_activities_and_engine_pastimes_keep_going() {
    let w = start_with(unhooked_rules()).await;
    let (fake, c, _) = w.unhooked("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    let snapshot = s.until("snapshot", of_type("snapshot")).await;
    assert_eq!(snapshot["event"]["connection"]["hooks"], "unknown");
    let (status, _) = patch(
        &w,
        &cookie,
        json!({ "leisure": true, "leisure_gap_min": 1, "leisure_gap_max": 1, "forced_below": 0 }),
    )
    .await;
    assert_eq!(status, 200);
    let first = w.app.need_values(world).0;
    s.until("a needs event", of_type("needs")).await;
    s.until("an engine pastime", |v| {
        v["event"]["type"] == "activity_state" && v["event"]["engine"] == true && v["event"]["status"] == "running"
    })
    .await;
    eventually("the needs fall", || w.app.need_values(world).0.iter().zip(first).any(|(now, was)| *now < was)).await;
    let (status, _) = patch(&w, &cookie, json!({ "leisure": false, "forced_below": 10 })).await;
    assert_eq!(status, 200);
    let from = s.seen.len();
    w.app.set_need(world, "thirst", 5.0);
    let drink = later(&mut s, from, "the forced drink", |v| {
        v["event"]["type"] == "activity_state" && v["event"]["activity"] == "drink" && v["event"]["status"] == "walking"
    })
    .await;
    assert_eq!(drink["event"]["forced"], true);
    later(&mut s, from, "the drink ends", |v| {
        v["event"]["type"] == "activity_state" && v["event"]["activity"] == "drink" && v["event"]["status"] == "done"
    })
    .await;
    assert!(fake.calls().is_empty(), "no hook ever came");
}

#[tokio::test(flavor = "multi_thread")]
async fn without_hooks_a_tool_plays_no_animation_and_no_note_is_given() {
    let w = start_with(unhooked_rules()).await;
    let (fake, c, _) = w.unhooked("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    // The engine's pastimes are off before the world opens: a pastime started in the moment before would walk the agent
    // in the window this test watches.
    let (status, _) = patch(&w, &cookie, json!({ "leisure": false, "forced_below": 0 })).await;
    assert_eq!(status, 200);
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", of_type("snapshot")).await;
    fake.turn(Turn {
        answer: "Buldum".into(),
        tools: vec![FakeTool {
            name: "web_search".into(),
            input: json!({ "query": "hava" }),
            result: "güneşli".into(),
        }],
        ..Turn::default()
    });
    let from = s.seen.len();
    let done = answered(&mut s, "hava nasıl").await;
    assert_eq!(
        (done["event"]["status"].clone(), done["event"]["text"].clone()),
        (json!("done"), json!("Buldum"))
    );
    assert_eq!(fake.ran(), 1, "the tool still runs in BlackShard");
    tokio::time::sleep(Duration::from_millis(300)).await;
    s.caught_up().await;
    let seen = &s.seen[from..];
    assert!(!seen
        .iter()
        .any(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "web_search"));
    assert!(
        !seen.iter().any(|v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT),
        "the agent never walks to a tool"
    );
    assert!(w.activity(world).is_empty(), "no tool is recorded");
    assert!(fake.calls().is_empty(), "no hook_job_start, so no note");
    assert!(w.jobs(world).iter().all(|j| j.blackshard_job_id.is_none()));
}

#[tokio::test(flavor = "multi_thread")]
async fn without_a_known_caller_every_world_tool_returns_an_error() {
    let sc = scene(paced(20)).await;
    let wake = sc.w.app.wake_settings_of(sc.world);
    let stranger = Fake::job("api", Fake::owner("nobody", Some("p9")));
    let calls = [
        ("live", json!({ "activities": [{ "type": "coffee" }] })),
        ("activity", json!({})),
        ("chat_history", json!({})),
        ("wake_settings", json!({ "enabled": false, "every": 7 })),
    ];
    for (tool, args) in &calls {
        for job in [None, Some(&stranger)] {
            let result = sc.fake.ordinary(tool, args.clone(), job).await.unwrap();
            assert_eq!(result.is_error, Some(true), "{tool} {job:?}");
            assert_eq!(shown(&result), say(Code::WorldNotOpen, Lang::Tr), "{tool} {job:?}");
        }
    }
    assert_eq!(sc.w.app.wake_settings_of(sc.world), wake, "nothing was changed");
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let known = sc.fake.ordinary("chat_history", json!({}), Some(&job)).await.unwrap();
    assert_ne!(known.is_error, Some(true), "{}", shown(&known));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_that_ends_in_an_error_raises_no_reconnect_warning() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, _) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    assert_eq!(s.until("snapshot", of_type("snapshot")).await["event"]["connection"]["hooks"], "linked");
    for (status, code) in [(502, "model_error"), (400, "invalid_request")] {
        fake.turn(Turn {
            silent_hooks: true,
            fail: Some(Fail::Status {
                status,
                code,
                message: "Olmadı.".into(),
                retry_after: None,
            }),
            ..Turn::default()
        });
        let failed = answered(&mut s, &format!("hata {status}")).await;
        assert_eq!(failed["event"]["status"], "error", "{status}");
    }
    tokio::time::sleep(Duration::from_millis(300)).await;
    s.caught_up().await;
    assert!(
        !s.seen.iter().any(|v| v["event"]["type"] == "connection" && !v["event"]["warning"].is_null()),
        "no warning after a refused request"
    );
    assert!(w.app.connection_view(c).warning.is_none());
    assert!(!w.logs.all().contains("hooks_missed"));
    fake.turn(Turn {
        answer: "Selam".into(),
        silent_hooks: true,
        ..Turn::default()
    });
    let from = s.mark();
    assert_eq!(answered(&mut s, "kancasız ama başarılı").await["event"]["status"], "done");
    s.until_from(from, "the reconnect warning", |v| {
        v["event"]["type"] == "connection" && v["event"]["warning"]["code"] == "hooks_reconnect"
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_unwritable_database_refuses_new_messages_holds_nothing_and_tells_the_panel() {
    let mut sc = scene(paced(20)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let chats = sc.fake.chats().len();
    sc.w.app.db().execute_batch("PRAGMA query_only = ON").unwrap();
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "yazılamaz" })).await;
    let refused = later(&mut sc.s, from, "the refusal", |v| v["event"]["type"] == "refused").await;
    assert_eq!(refused["event"]["error"]["code"], "storage");
    assert_eq!(refused["event"]["error"]["tr"], say(Code::Storage, Lang::Tr));
    assert_eq!(refused["event"]["error"]["en"], say(Code::Storage, Lang::En));
    let asked = Instant::now();
    let held = sc.fake.tool_start(&job, "d1", "web_search", json!({ "query": "disk" })).await;
    assert!(asked.elapsed() < Duration::from_secs(2), "the call is answered at once");
    let held = held.expect_err("a hook that cannot be written is refused");
    assert!(held.contains(&say(Code::Storage, Lang::Tr)), "{held}");
    assert!(sc.w.holds(sc.c, &job).is_empty(), "nothing is held");
    tokio::time::sleep(Duration::from_millis(300)).await;
    sc.s.caught_up().await;
    assert_eq!(sc.fake.chats().len(), chats, "the refused message is never sent");
    assert!(!sc.s.seen[from..]
        .iter()
        .any(|v| v["event"]["type"] == "message" && v["event"]["text"] == "yazılamaz"));
    sc.w.app.db().execute_batch("PRAGMA query_only = OFF").unwrap();
    assert_eq!(ask(&mut sc, "yazılabilir", None).await["event"]["status"], "done");
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn health_tells_each_connections_hook_link() {
    let w = start().await;
    let (fake, a) = w.profile("ev").await;
    let (plain, b, _) = w.unhooked("iş").await;
    let health = || async {
        let answer = w.http.get(w.url("/health")).header(crate::rules::ADMIN_HEADER, w.admin()).send().await.unwrap();
        assert_eq!(answer.status(), 200);
        let body: Value = answer.json().await.unwrap();
        let hooks: BTreeMap<i64, String> = body["connections"]
            .as_array()
            .unwrap()
            .iter()
            .map(|c| (c["connection_id"].as_i64().unwrap(), c["hooks"].as_str().unwrap().to_string()))
            .collect();
        (body, hooks)
    };
    let (body, hooks) = health().await;
    assert_eq!(
        (body["database"].clone(), body["hook_protocol"].clone()),
        (json!(true), json!(RULES.hook_protocol))
    );
    assert_eq!(hooks, BTreeMap::from([(a, "linked".to_string()), (b, "unknown".to_string())]));
    let (cookie, _) = w.signed_in(b, &plain.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "kancasız").await;
    eventually("the setup warning", || w.app.connection_view(b).warning.is_some()).await;
    let (cookie, _) = w.signed_in(a, &fake.key("k1", Some("p1"))).await;
    let mut t = w.screen(&cookie).await;
    fake.turn(Turn {
        silent_hooks: true,
        ..Turn::default()
    });
    answered(&mut t, "sessiz kanca").await;
    eventually("the reconnect warning", || w.app.connection_view(a).warning.is_some()).await;
    let (_, hooks) = health().await;
    assert_eq!(hooks, BTreeMap::from([(a, "reconnect".to_string()), (b, "setup".to_string())]));
}

#[tokio::test(flavor = "multi_thread")]
async fn two_people_typing_at_once_move_only_their_own_character_and_never_read_each_other() {
    let w = start_with(paced(50)).await;
    let (fake, c) = w.profile("ev").await;
    let (cookie1, w1) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let (cookie2, w2) = w.signed_in(c, &fake.key("k2", Some("p2"))).await;
    let mut s1 = w.screen(&cookie1).await;
    let mut s2 = w.screen(&cookie2).await;
    answered(&mut s1, "tanış bir").await;
    answered(&mut s2, "tanış iki").await;
    eventually("both persons are known", || {
        w.world(w1).unwrap().person_id.as_deref() == Some("p1") && w.world(w2).unwrap().person_id.as_deref() == Some("p2")
    })
    .await;
    for query in ["sorgu-a", "sorgu-b"] {
        fake.turn(Turn {
            answer: "Buldum".into(),
            tools: vec![FakeTool {
                name: "web_search".into(),
                input: json!({ "query": query }),
                result: format!("{query} sonucu"),
            }],
            ..Turn::default()
        });
    }
    let (from1, from2) = (s1.seen.len(), s2.seen.len());
    let (d1, d2) = tokio::join!(answered(&mut s1, "birinci kişi yazıyor"), answered(&mut s2, "ikinci kişi yazıyor"));
    assert_eq!((d1["event"]["status"].clone(), d2["event"]["status"].clone()), (json!("done"), json!("done")));
    let query_of = |world: i64| -> String {
        let rows: Vec<_> = w.activity(world).into_iter().filter(|a| a.name == "web_search").collect();
        assert_eq!(rows.len(), 1, "one search in world {world}");
        let jobs: Vec<String> = w.jobs(world).into_iter().map(|j| j.id).collect();
        assert!(
            rows[0].job_id.as_ref().is_some_and(|j| jobs.contains(j)),
            "the search belongs to the world's own job"
        );
        serde_json::from_str::<Value>(&rows[0].input).unwrap()["query"].as_str().unwrap().to_string()
    };
    let (q1, q2) = (query_of(w1), query_of(w2));
    assert_ne!(q1, q2);
    for (s, from) in [(&s1, from1), (&s2, from2)] {
        let plays = s.seen[from..]
            .iter()
            .filter(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "web_search")
            .count();
        assert_eq!(plays, 1, "each screen plays only its own character's search");
    }
    for (person, own_query, other_query, own_text, other_text) in [
        ("p1", &q1, &q2, "birinci kişi yazıyor", "ikinci kişi yazıyor"),
        ("p2", &q2, &q1, "ikinci kişi yazıyor", "birinci kişi yazıyor"),
    ] {
        let key = if person == "p1" { "k1" } else { "k2" };
        let job = Fake::job("chat", Fake::owner(key, Some(person)));
        fake.job_start(&job).await.unwrap();
        let (failed, activity) = fake.world_tool("activity", json!({}), &job).await;
        assert!(!failed, "{activity}");
        let activity = activity.to_string();
        assert!(
            activity.contains(own_query.as_str()) && !activity.contains(other_query.as_str()),
            "{person}: {activity}"
        );
        let (failed, history) = fake.world_tool("chat_history", json!({}), &job).await;
        assert!(!failed, "{history}");
        let history = history.to_string();
        assert!(history.contains(own_text) && !history.contains(other_text), "{person}: {history}");
        fake.job_end(&job, "done", "").await.unwrap();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_life_state_is_written_every_five_seconds_by_default() {
    assert_eq!(RULES.life_write_ms, 5_000);
    let mut sc = scene(quick()).await;
    assert_eq!(sc.w.app.rules.life_write_ms, RULES.life_write_ms);
    let (status, _) = patch(&sc.w, &sc.cookie, json!({ "leisure": false, "forced_below": 0 })).await;
    assert_eq!(status, 200);
    let from = sc.s.seen.len();
    let first = later(&mut sc.s, from, "a needs write", of_type("needs")).await;
    let after = sc.s.seen.len();
    let second = later(&mut sc.s, after, "the next needs write", of_type("needs")).await;
    let gap = second["server_time"].as_i64().unwrap() - first["server_time"].as_i64().unwrap();
    assert!(gap >= RULES.life_write_ms - 100, "written again after {gap} ms");
    assert!(gap < 4 * RULES.life_write_ms, "written again after {gap} ms");
}

#[tokio::test(flavor = "multi_thread")]
async fn failed_keys_are_counted_over_a_whole_minute_by_default() {
    assert_eq!((RULES.login_failures, RULES.login_window_ms), (5, 60_000));
    let w = start().await;
    assert_eq!(w.app.rules.login_window_ms, RULES.login_window_ms);
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    for _ in 0..RULES.login_failures {
        assert_eq!(w.login(c, "bsk_wrong").await.status, 401);
    }
    assert_eq!(w.login(c, &key).await.status, 429);
    tokio::time::sleep(Duration::from_millis(3_500)).await;
    assert_eq!(w.login(c, &key).await.status, 429, "the window is longer than a few seconds");
}

#[test]
fn blackshard_is_asked_every_ten_seconds_and_counted_down_after_thirty() {
    assert_eq!((RULES.liveness_every_ms, RULES.liveness_dead_ms), (10_000, 30_000));
    let quick = quick();
    assert!(quick.liveness_every_ms < RULES.liveness_every_ms && quick.liveness_dead_ms < RULES.liveness_dead_ms);
}
