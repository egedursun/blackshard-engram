use serde_json::{json, Value};

use super::answered;
use super::body::{paced, scene, Scene};
use crate::rules::AGENT;
use crate::testkit::{lag, Turn, Voicing, SPOKEN_MS_PER_CHAR};

async fn call(sc: &Scene, method: reqwest::Method, path: &str, body: Option<Value>) -> (u16, Value) {
    let mut request =
        sc.w.http
            .request(method, sc.w.url(path))
            .header("cookie", format!("engram_world={}", sc.cookie));
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

async fn prepare(sc: &Scene, id: i64) -> (u16, Value) {
    call(sc, reqwest::Method::POST, &format!("/api/messages/{id}/speech"), None).await
}

fn talk_ended(seen: &[Value]) -> bool {
    talks(seen).last().is_some_and(|t| t.0 == "animation_stop")
}

fn talks(seen: &[Value]) -> Vec<(String, i64)> {
    seen.iter()
        .filter(|v| v["event"]["actor"] == AGENT && (v["event"]["type"] == "animation_start" || v["event"]["type"] == "animation_stop"))
        .filter(|v| v["event"]["animation"] == "talk")
        .map(|v| {
            let kind = v["event"]["type"].as_str().unwrap().to_string();
            let at = if kind == "animation_start" {
                v["event"]["start"].as_i64().unwrap()
            } else {
                v["event"]["at"].as_i64().unwrap()
            };
            (kind, at)
        })
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_is_read_aloud_through_blackshard_once_and_then_served_from_the_cache() {
    let mut sc = scene(paced(20)).await;
    let text = "## Plan\n\nYarın **denize** gidiyoruz:\n\n```sh\nls\n```";
    sc.fake.turn(Turn {
        answer: text.into(),
        ..Turn::default()
    });
    let answer = answered(&mut sc.s, "yarın ne yapıyoruz").await;
    let id = answer["event"]["message_id"].as_i64().unwrap();
    let (status, voice) = call(&sc, reqwest::Method::GET, "/api/voice", None).await;
    assert_eq!((status, voice), (200, json!({ "ready": true, "code": null })));

    let (status, spoken) = prepare(&sc, id).await;
    assert_eq!(status, 200, "{spoken}");
    let ms = text.chars().count() as i64 * SPOKEN_MS_PER_CHAR;
    assert_eq!(spoken, json!({ "message_id": id, "duration_ms": ms }));
    let said = sc.fake.said();
    assert_eq!(
        said,
        vec![json!({ "input": text, "response_format": "wav" })],
        "BlackShard gets the answer as written and cleans it the way its own chat does"
    );

    let (status, again) = prepare(&sc, id).await;
    assert_eq!((status, again), (200, spoken.clone()));
    assert_eq!(sc.fake.said().len(), 1, "a second listen plays the kept file");

    let response =
        sc.w.http
            .get(sc.w.url(&format!("/api/messages/{id}/speech")))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .header("range", "bytes=0-3")
            .send()
            .await
            .unwrap();
    assert_eq!(response.status().as_u16(), 206);
    assert_eq!(response.headers().get("content-type").unwrap(), "audio/wav");
    assert_eq!(&response.bytes().await.unwrap()[..], b"RIFF");

    let person = id - 1;
    let (status, body) = prepare(&sc, person).await;
    assert_eq!((status, body["error"]["code"].as_str()), (400, Some("no_spoken_text")));
    let (status, _) = prepare(&sc, id + 10_000).await;
    assert_eq!(status, 404);

    let conversation = answer["event"]["conversation_id"].as_i64().unwrap();
    let kept = crate::speech::conversation_dir(&sc.w.app, conversation);
    assert_eq!(std::fs::read_dir(&kept).unwrap().count(), 1);
    let (status, _) = call(&sc, reqwest::Method::DELETE, &format!("/api/conversations/{conversation}"), None).await;
    assert!(status < 300, "{status}");
    assert!(!kept.exists(), "deleting the conversation deletes its voice too");
    sc.s.caught_up().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_missing_voice_model_clone_or_route_each_get_words_the_person_can_act_on() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Buradayım.".into(),
        ..Turn::default()
    });
    let id = answered(&mut sc.s, "orada mısın").await["event"]["message_id"].as_i64().unwrap();
    for (voicing, status, code, tr) in [
        (Voicing::NoModel, 503, "voice_model_missing", "Ses sayfasından kur"),
        (Voicing::NoClone, 409, "no_voice_clone", "ses klonu oluştur"),
        (Voicing::Absent, 503, "speech_unsupported", "BlackShard'ı güncelle"),
    ] {
        sc.fake.voice(voicing);
        let (got, body) = prepare(&sc, id).await;
        assert_eq!((got, body["error"]["code"].as_str()), (status, Some(code)), "{voicing:?}");
        assert!(body["error"]["tr"].as_str().unwrap().contains(tr), "{body}");
        let (_, voice) = call(&sc, reqwest::Method::GET, "/api/voice", None).await;
        assert_eq!(voice["ready"], false, "{voicing:?}");
        assert_eq!(voice["code"], code, "{voicing:?}");
    }
    assert!(sc.fake.said().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn the_body_talks_from_the_moment_the_voice_starts_for_as_long_as_it_plays() {
    let mut sc = scene(paced(1000)).await;
    let text = "Bugün hava çok güzel, denize gidelim mi?";
    sc.fake.turn(Turn {
        answer: text.into(),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    let id = answered(&mut sc.s, "hava nasıl").await["event"]["message_id"].as_i64().unwrap();
    lag(&sc.w.app, 300);
    sc.s.until_seen(from, "the answer's own talk to end", talk_ended).await;
    let (status, spoken) = prepare(&sc, id).await;
    assert_eq!(status, 200, "{spoken}");
    let ms = spoken["duration_ms"].as_i64().unwrap();
    assert!(ms > 1_000);
    let quiet = talks(&sc.s.seen).last().cloned();
    assert_eq!(
        quiet.as_ref().map(|t| t.0.as_str()),
        Some("animation_stop"),
        "the answer's own talk has ended before the voice starts: {quiet:?}"
    );

    let before = sc.s.seen.len();
    let asked = crate::db::now_ms();
    let (status, talk) = call(&sc, reqwest::Method::POST, &format!("/api/messages/{id}/speech/play"), Some(json!({}))).await;
    assert_eq!(status, 200, "{talk}");
    assert_eq!(talk["talking"], true);
    let start = talk["start"].as_i64().unwrap();
    assert!(
        start >= asked && start - asked < 500,
        "the talk starts when the audio does: {} ms after",
        start - asked
    );
    assert_eq!(talk["until"].as_i64().unwrap(), start + ms);
    lag(&sc.w.app, 300);
    sc.s.until_seen(before, "the voiced talk to end", talk_ended).await;
    let seen = talks(&sc.s.seen[before..]);
    let began = seen.iter().find(|t| t.0 == "animation_start").expect("the body talks with the voice").1;
    assert!((began - start).abs() <= 50, "lips start with the audio: {began} vs {start}");
    let ended = seen.iter().find(|t| t.0 == "animation_stop").expect("the talk ends").1;
    assert!(
        ended >= start + ms,
        "the talk lasts as long as the voice: stopped {} ms early",
        start + ms - ended
    );
    assert!(ended - (start + ms) < 1_500, "and ends with it: {} ms late", ended - (start + ms));

    let before = sc.s.seen.len();
    let (_, talk) = call(
        &sc,
        reqwest::Method::POST,
        &format!("/api/messages/{id}/speech/play"),
        Some(json!({ "from_ms": ms - 1_000 })),
    )
    .await;
    assert_eq!(
        talk["until"].as_i64().unwrap() - talk["start"].as_i64().unwrap(),
        1_000,
        "a replay from the middle talks only for what is left"
    );
    let asked = crate::db::now_ms();
    let (status, _) = call(&sc, reqwest::Method::POST, "/api/voice/stop", Some(json!({}))).await;
    assert_eq!(status, 200);
    let stopped = crate::db::now_ms();
    lag(&sc.w.app, 300);
    sc.s.until_seen(before, "the stopped talk to end", talk_ended).await;
    let seen = talks(&sc.s.seen[before..]);
    let ended = seen.iter().find(|t| t.0 == "animation_stop").expect("stopping the voice stops the talk").1;
    assert!(
        asked <= ended && ended <= stopped,
        "the talk stops inside the stop call: asked {asked}, stopped {ended}, answered {stopped}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn reading_answers_aloud_is_off_until_the_person_turns_it_on() {
    let sc = scene(paced(20)).await;
    let (status, prefs) = call(&sc, reqwest::Method::GET, "/api/preferences", None).await;
    assert_eq!((status, prefs["auto_speak"].as_bool()), (200, Some(false)));
    let (status, prefs) = call(&sc, reqwest::Method::PATCH, "/api/preferences", Some(json!({ "auto_speak": true }))).await;
    assert_eq!((status, prefs["auto_speak"].as_bool()), (200, Some(true)), "{prefs}");
    let (_, prefs) = call(&sc, reqwest::Method::GET, "/api/preferences", None).await;
    assert_eq!(prefs["auto_speak"], true);
}
