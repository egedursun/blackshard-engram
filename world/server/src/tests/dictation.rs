use serde_json::Value;

use super::body::{paced, scene, Scene};
use crate::testkit::Hearing;

async fn post(sc: &Scene, lang: &str, mime: &str, audio: &[u8]) -> (u16, Value) {
    let response =
        sc.w.http
            .post(sc.w.url(&format!("/api/transcribe?lang={lang}")))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .header("content-type", mime)
            .body(audio.to_vec())
            .send()
            .await
            .unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

#[tokio::test(flavor = "multi_thread")]
async fn dictation_goes_to_blackshard_as_a_clip_and_comes_back_as_text_for_the_draft() {
    let sc = scene(paced(20)).await;
    let count = |sql: &str| -> i64 { sc.w.app.db().query_row(sql, [], |r| r.get(0)).unwrap() };
    let before = (count("SELECT count(*) FROM messages"), count("SELECT count(*) FROM attachments"));
    let (status, body) = post(&sc, "tr", "audio/webm;codecs=opus", b"\x1aE\xdf\xa3clip").await;
    assert_eq!((status, body["text"].as_str()), (200, Some("Yarın sabah toplantı var")));
    let form = sc.fake.heard().pop().unwrap();
    assert!(
        form.contains("name=\"language\"\r\n\r\ntr\r\n") && form.contains("filename=\"dictation.webm\"\r\nContent-Type: audio/webm\r\n\r\n"),
        "{form}"
    );
    let after = (count("SELECT count(*) FROM messages"), count("SELECT count(*) FROM attachments"));
    assert_eq!(after, before, "dictation sends nothing and keeps no file");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_missing_speech_model_and_an_older_blackshard_each_get_words_the_person_can_act_on() {
    let sc = scene(paced(20)).await;
    sc.fake.hear(Hearing::NoModel);
    let (status, body) = post(&sc, "en", "audio/ogg", b"OggS").await;
    assert_eq!((status, body["error"]["code"].as_str()), (503, Some("speech_model_missing")));
    assert!(body["error"]["tr"].as_str().unwrap().contains("Genel sayfasından"));
    sc.fake.hear(Hearing::Absent);
    let (status, body) = post(&sc, "en", "audio/ogg", b"OggS").await;
    assert_eq!((status, body["error"]["code"].as_str()), (503, Some("transcribe_unsupported")));
    let (status, _) = post(&sc, "en", "audio/ogg", b"").await;
    assert_eq!(status, 400);
    sc.fake.hear(Hearing::Text("  ".into()));
    let (status, body) = post(&sc, "tr", "audio/ogg", b"OggS").await;
    assert_eq!(
        (status, body["text"].as_str()),
        (200, Some("")),
        "silence comes back as an empty draft addition"
    );
}
