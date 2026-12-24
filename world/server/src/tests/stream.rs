use std::time::{Duration, Instant};

use axum::body::Body;
use axum::routing::{get, post};
use serde_json::{json, Value};

use crate::blackshard::{Pace, Piece, Reader, Streamed};
use crate::protocol::JobKind;
use crate::rules::{Rules, RULES};
use crate::testkit::{eventually, quick, start_with, Screen, TestWorld};

fn rules() -> Rules {
    Rules {
        stream_open_ms: 400,
        stream_idle_ms: 400,
        stream_line_bytes: 64 * 1024,
        liveness_dead_ms: 600_000,
        unavailable_retry_ms: [20, 40, 60],
        ..quick()
    }
}

async fn black_hole() -> String {
    let hole = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", hole.local_addr().unwrap());
    tokio::spawn(async move {
        let mut kept = Vec::new();
        while let Ok((sock, _)) = hole.accept().await {
            kept.push(sock);
        }
    });
    url
}

async fn flood() -> String {
    let endless = || async {
        let chunk = axum::body::Bytes::from(vec![b'x'; 16 * 1024]);
        let stream = futures_util::stream::repeat_with(move || Ok::<_, std::convert::Infallible>(chunk.clone()));
        axum::response::Response::builder()
            .header("content-type", "text/event-stream")
            .body(Body::from_stream(stream))
            .unwrap()
    };
    let router = axum::Router::new()
        .route("/v1/models", get(|| async { axum::Json(json!({ "data": [] })) }))
        .route("/v1/chat/completions", post(endless));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    url
}

async fn signed(rules: Rules) -> (TestWorld, crate::testkit::Fake, i64, i64, Screen) {
    let w = start_with(rules).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let s = w.screen(&cookie).await;
    (w, fake, c, world, s)
}

async fn settled(s: &mut Screen) -> Value {
    s.say(json!({ "type": "send", "text": "merhaba" })).await;
    s.until("the answer settles", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["status"] != "streaming" && v["event"]["status"] != "queued"
    })
    .await
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_blackshard_that_never_answers_ends_the_chat_instead_of_streaming_forever() {
    let (w, _fake, c, world, mut s) = signed(rules()).await;
    w.app.relink(c, &black_hole().await);
    let began = Instant::now();
    let answer = settled(&mut s).await;
    assert!(began.elapsed() < Duration::from_secs(10));
    assert_eq!(answer["event"]["status"], "error", "{answer}");
    assert_eq!(answer["event"]["error"]["error"]["code"], "stream_broken");
    eventually("the chat job closes", || w.jobs(world).iter().all(|j| j.status != "running")).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_summary_against_a_silent_blackshard_closes_its_job() {
    let (w, _fake, c, world, _s) = signed(rules()).await;
    w.app.relink(c, &black_hole().await);
    let asked = tokio::time::timeout(
        Duration::from_secs(10),
        w.app
            .ask_blackshard(world, JobKind::Summary, None, vec![json!({ "role": "user", "content": "özet" })], true),
    )
    .await
    .expect("the summary gives up");
    assert!(matches!(asked.map(|a| a.streamed), Some(Streamed::Broken { .. })));
    eventually("the summary job closes", || w.jobs(world).iter().all(|j| j.status != "running")).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_endless_line_without_a_newline_breaks_the_stream_instead_of_filling_memory() {
    let (w, _fake, c, _world, mut s) = signed(rules()).await;
    w.app.relink(c, &flood().await);
    let answer = settled(&mut s).await;
    assert_eq!(answer["event"]["status"], "error", "{answer}");
    assert_eq!(answer["event"]["error"]["error"]["code"], "stream_broken");
}

fn pace(line_bytes: usize, text_bytes: usize) -> Pace {
    Pace {
        line_bytes,
        text_bytes,
        ..Pace::of(&RULES)
    }
}

fn read_all(pieces: &[&[u8]], pace: &Pace) -> (Option<Streamed>, String, usize) {
    let mut reader = Reader::new(pace, String::new());
    let mut said = String::new();
    let mut firsts = 0;
    let mut on = |p: Piece<'_>| match p {
        Piece::First => firsts += 1,
        Piece::Text(t) => said.push_str(t),
    };
    for piece in pieces {
        if let Some(end) = reader.feed(piece, &mut on) {
            return (Some(end), said, firsts);
        }
    }
    (None, said, firsts)
}

struct Dice(u64);

impl Dice {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
}

fn sse(dice: &mut Dice) -> (Vec<u8>, String) {
    let words = ["merhaba", "dünya", " ", "çay", "\\n", "\"tırnak\"", "🙂", "a"];
    let mut body = Vec::new();
    let mut said = String::new();
    for _ in 0..dice.below(30) {
        match dice.below(4) {
            0 => body.extend_from_slice(b": keep-alive\n\n"),
            1 => body.extend_from_slice(b"\r\n"),
            _ => {
                let piece: String = (0..1 + dice.below(4)).map(|_| words[dice.below(words.len())]).collect();
                let line = json!({ "choices": [{ "delta": { "content": piece } }] });
                body.extend_from_slice(format!("data: {line}\n\n").as_bytes());
                said.push_str(&piece);
            }
        }
    }
    body.extend_from_slice(b"data: [DONE]\n\n");
    (body, said)
}

#[test]
fn the_sse_reader_gives_the_same_answer_whatever_the_chunk_boundaries() {
    let mut dice = Dice(0x5eed_1234_abcd_0001);
    let pace = pace(RULES.stream_line_bytes, RULES.stream_text_bytes);
    for _ in 0..400 {
        let (body, said) = sse(&mut dice);
        let (whole, whole_said, _) = read_all(&[&body], &pace);
        let mut cuts: Vec<usize> = (0..dice.below(12)).map(|_| dice.below(body.len() + 1)).collect();
        cuts.push(0);
        cuts.push(body.len());
        cuts.sort();
        let pieces: Vec<&[u8]> = cuts.windows(2).map(|w| &body[w[0]..w[1]]).collect();
        let (split, split_said, firsts) = read_all(&pieces, &pace);
        assert_eq!(
            whole,
            Some(Streamed::Done {
                text: said.clone(),
                usage: None
            })
        );
        assert_eq!(split, whole);
        assert_eq!((split_said, whole_said), (said.clone(), said));
        assert!(firsts <= 1);
    }
}

#[test]
fn the_sse_reader_never_panics_and_stays_within_its_limits_on_arbitrary_bytes() {
    let mut dice = Dice(0xdead_beef_0bad_f00d);
    let pace = pace(256, 1024);
    for _ in 0..2000 {
        let len = dice.below(2048);
        let alphabet: &[u8] = b"data: {}[]\"\\\n\r\x00\xff\xc3choices delta content DONE error usage";
        let bytes: Vec<u8> = (0..len).map(|_| alphabet[dice.below(alphabet.len())]).collect();
        let mut reader = Reader::new(&pace, String::new());
        let mut on = |_: Piece<'_>| {};
        for chunk in bytes.chunks(1 + dice.below(64)) {
            if reader.feed(chunk, &mut on).is_some() {
                break;
            }
            assert!(reader.text.len() <= pace.text_bytes);
        }
    }
    let mut reader = Reader::new(&pace, String::new());
    let mut on = |_: Piece<'_>| {};
    assert!(
        matches!(reader.feed(&[b'x'; 300], &mut on), Some(Streamed::Broken { .. })),
        "a line past the limit breaks"
    );
    let big = json!({ "choices": [{ "delta": { "content": "y".repeat(200) } }] });
    let mut reader = Reader::new(&pace, String::new());
    let mut ended = None;
    for _ in 0..10 {
        ended = reader.feed(format!("data: {big}\n").as_bytes(), &mut on);
        if ended.is_some() {
            break;
        }
    }
    assert!(
        matches!(ended, Some(Streamed::Broken { text }) if text.len() > pace.text_bytes),
        "an answer past the limit breaks"
    );
}
