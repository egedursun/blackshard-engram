use std::time::{Duration, Instant};

use serde_json::json;

use crate::testkit::{of_type, quick, start_with};

const SCREENS: usize = 50;
const LONG_POLLS: usize = 12;

#[test]
fn many_screens_and_long_polls_on_a_small_blocking_pool_keep_the_server_answering() {
    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .max_blocking_threads(8)
        .enable_all()
        .build()
        .unwrap();
    rt.block_on(async {
        let w = start_with(quick()).await;
        let (fake, c) = w.profile("ev").await;
        let key = fake.key("k1", Some("p1"));
        let (cookie, world) = w.signed_in(c, &key).await;
        let mut screens = Vec::new();
        for n in 0..SCREENS {
            let opened = tokio::time::timeout(Duration::from_secs(5), w.screen_from(&cookie, None)).await;
            let mut screen = opened.unwrap_or_else(|_| panic!("screen {n} could not open")).unwrap();
            screen.until("the first snapshot", of_type("snapshot")).await;
            screens.push(screen);
        }
        assert_eq!(w.app.screens(world).0, SCREENS);
        let polls: Vec<_> = (0..LONG_POLLS)
            .map(|_| {
                let (http, url, cookie) = (w.http.clone(), w.url("/api/background/wait?after=0"), cookie.clone());
                tokio::spawn(async move {
                    http.get(url)
                        .header("cookie", format!("engram_world={cookie}"))
                        .send()
                        .await
                        .map(|r| r.status().as_u16())
                })
            })
            .collect();
        tokio::time::sleep(Duration::from_millis(300)).await;
        for _ in 0..5 {
            let asked = Instant::now();
            let health = tokio::time::timeout(Duration::from_secs(2), w.http.get(w.url("/health")).send()).await;
            assert_eq!(
                health.ok().and_then(Result::ok).map(|r| r.status().as_u16()),
                Some(200),
                "/health answers under load"
            );
            assert!(asked.elapsed() < Duration::from_secs(2));
        }
        let (first, rest) = screens.split_first_mut().unwrap();
        first.say(json!({ "type": "send", "text": "merhaba" })).await;
        first
            .until("the answer", |v| {
                v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["status"] == "done"
            })
            .await;
        for screen in rest.iter_mut().step_by(7) {
            screen
                .until("the answer on another screen", |v| {
                    v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["status"] == "done"
                })
                .await;
        }
        drop(screens);
        crate::testkit::eventually("every screen detaches", || w.app.screens(world).0 == 0).await;
        for poll in polls {
            poll.abort();
        }
    });
    rt.shutdown_timeout(Duration::from_secs(1));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_screen_whose_handshake_has_finished_sees_every_later_event() {
    let w = start_with(quick()).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    for n in 0..40 {
        let mut s = w.screen(&cookie).await;
        let title = format!("el sıkışma {n}");
        let made = w
            .http
            .post(w.url("/api/conversations"))
            .header("cookie", format!("engram_world={cookie}"))
            .json(&json!({ "title": title }))
            .send()
            .await
            .unwrap();
        assert_eq!(made.status(), 201);
        let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
        loop {
            let seen = s
                .next_before(deadline)
                .await
                .unwrap_or_else(|| panic!("round {n}: the event made right after the handshake never came"));
            if seen["event"]["type"] == "conversation" && seen["event"]["title"] == title.as_str() {
                break;
            }
        }
    }
    drop(w.screen(&cookie).await);
    crate::testkit::eventually("every screen is let go", || w.app.screens(world).0 == 0).await;
}
