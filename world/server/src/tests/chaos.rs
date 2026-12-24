use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::json;
use tokio::sync::Notify;

use super::answered;
use super::body::paced;
use crate::protocol::{Body, JobKind, MessageStatus, Role};
use crate::store;
use crate::testkit::{eventually, start_on_with, Fake, Screen, Turn, WAIT};
use crate::vault;

struct Cable {
    url: String,
    links: Arc<Mutex<Vec<tokio::task::JoinHandle<()>>>>,
}

impl Cable {
    async fn to(target: &str) -> Cable {
        let target = target.trim_start_matches("http://").to_string();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let links: Arc<Mutex<Vec<tokio::task::JoinHandle<()>>>> = Arc::default();
        let kept = Arc::clone(&links);
        tokio::spawn(async move {
            while let Ok((mut near, _)) = listener.accept().await {
                let target = target.clone();
                kept.lock().unwrap().push(tokio::spawn(async move {
                    if let Ok(mut far) = tokio::net::TcpStream::connect(&target).await {
                        let _ = tokio::io::copy_bidirectional(&mut near, &mut far).await;
                    }
                }));
            }
        });
        Cable { url, links }
    }

    fn cut(&self) {
        for link in self.links.lock().unwrap().drain(..) {
            link.abort();
        }
    }
}

fn runtime() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap()
}

fn last_agent(w: &crate::testkit::TestWorld, conversation: i64) -> crate::protocol::MessageView {
    store::messages(&w.app.db(), conversation)
        .unwrap()
        .into_iter()
        .rfind(|m| m.role == Role::Agent)
        .unwrap()
}

async fn fresh(s: &mut Screen, what: &str, check: impl Fn(&serde_json::Value) -> bool) -> serde_json::Value {
    loop {
        let v = s.next().await.unwrap_or_else(|| panic!("the screen went quiet before {what}"));
        if check(&v) {
            return v;
        }
    }
}

async fn half_said(s: &mut Screen, text: &str) -> i64 {
    s.say(json!({ "type": "send", "text": text })).await;
    let person = fresh(s, "the person's message", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "person" && v["event"]["text"] == text
    })
    .await;
    let conversation = person["event"]["conversation_id"].clone();
    fresh(s, "the first half", |v| {
        v["event"]["type"] == "chat_delta" && v["event"]["conversation_id"] == conversation
    })
    .await;
    conversation.as_i64().unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn blackshard_dropping_mid_stream_and_the_server_dying_mid_job_leave_nothing_stuck() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("world.db");
    let master = vault::random_bytes(crate::rules::RULES.master_key_bytes);
    let rules = paced(100);
    let first = runtime();
    let w = start_on_with(rules, path.clone(), &first, Box::new(vault::Memory(master.clone()))).await;
    let fake = Fake::start().await;
    let (c, token) = w.app.add_connection("ev", &fake.base_url).unwrap();
    fake.connect(&w.mcp(), &token).await.unwrap();
    let cable = Cable::to(&fake.base_url).await;
    w.app.relink(c, &cable.url);
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;

    let pause = Arc::new(Notify::new());
    fake.turn(Turn {
        answer: "yarıda kopacak bir cevap".into(),
        pause: Some(pause.clone()),
        silent_hooks: true,
        ..Turn::default()
    });
    let dropped = half_said(&mut s, "kopacak").await;
    cable.cut();
    let broken = fresh(&mut s, "the broken answer", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["conversation_id"] == dropped && v["event"]["status"] != "streaming"
    })
    .await;
    assert_eq!(broken["event"]["status"], "partial", "{broken}");
    assert_eq!(broken["event"]["error"]["error"]["code"], "stream_broken");
    assert_eq!(broken["event"]["error"]["retry"], true);
    eventually("the dropped chat's job closes", || {
        w.jobs(world).iter().all(|j| j.kind != JobKind::Chat || j.status != "running")
    })
    .await;
    pause.notify_one();

    let hold = Arc::new(Notify::new());
    fake.turn(Turn {
        answer: "sunucu ölürken yarım kalacak".into(),
        pause: Some(hold.clone()),
        ..Turn::default()
    });
    let killed = half_said(&mut s, "ölecek").await;
    let zombie = w
        .jobs(world)
        .into_iter()
        .find(|j| j.kind == JobKind::Chat && j.status == "running")
        .expect("the second chat runs");
    tokio::task::spawn_blocking(move || first.shutdown_timeout(Duration::from_millis(100)))
        .await
        .unwrap();
    drop(s);
    drop(w);
    hold.notify_one();

    let second = runtime();
    let w = start_on_with(rules, path.clone(), &second, Box::new(vault::Memory(master))).await;
    let old = store::job(&w.app.db(), &zombie.id).unwrap().unwrap();
    assert_eq!(
        (old.status.as_str(), old.embodied),
        ("error", Body::None),
        "the job the dead server ran is closed"
    );
    let cut = last_agent(&w, killed);
    assert!(matches!(cut.status, MessageStatus::Partial | MessageStatus::Error), "{:?}", cut.status);
    assert!(cut.error.as_ref().is_some_and(|e| e.retry), "the cut answer can be retried");
    assert_eq!(
        last_agent(&w, dropped).status,
        MessageStatus::Partial,
        "the earlier broken answer stays as it was"
    );
    assert!(store::running_jobs(&w.app.db(), world).unwrap().is_empty());
    fake.connect(&w.mcp(), &token).await.unwrap();
    let (cookie, again) = w.signed_in(c, &key).await;
    assert_eq!(again, world);
    let mut s = w.screen(&cookie).await;
    let next = answered(&mut s, "yeniden").await;
    assert_eq!(next["event"]["status"], "done");
    assert!(w.jobs(world).iter().all(|j| j.status != "running"), "nothing is left running");
    assert_eq!(w.app.session_count(), 1);
    tokio::time::timeout(WAIT, async {
        while w.app.lock_count() > 0 {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("every hook event lock is let go");
    second.shutdown_background();
}
