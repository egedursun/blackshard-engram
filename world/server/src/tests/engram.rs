use serde_json::{json, Value};

use crate::app::Session;
use crate::http::may_see_photo;
use crate::profile::{parse, photo_kind, photo_of};
use crate::testkit::{eventually, of_type, start, Fake};
use rmcp::model::ResourceContents;

fn blob(bytes: &[u8]) -> Vec<ResourceContents> {
    vec![ResourceContents::blob(
        base64::Engine::encode(&base64::engine::general_purpose::STANDARD, bytes),
        crate::rules::PROFILE_PHOTO_URI,
    )]
}

fn portrait() -> Vec<u8> {
    Fake::portrait()
}

#[test]
fn the_profile_says_whether_there_is_a_photo_and_when_it_changed() {
    let with = parse(
        r#"{ "name": "Deniz", "photo": { "uri": "blackshard://profile/photo", "updatedAt": 1735000000000 } }"#,
        1,
    )
    .unwrap();
    assert_eq!(with.photo_at, Some(1_735_000_000_000));
    let bare = parse(r#"{ "name": "Deniz", "photo": {} }"#, 1).unwrap();
    assert_eq!(bare.photo_at, Some(0), "a photo without a time is still a photo");
    for none in [
        r#"{ "name": "Deniz", "photo": null }"#,
        r#"{ "name": "Deniz" }"#,
        r#"{ "name": "Deniz", "photo": "yes" }"#,
    ] {
        assert_eq!(parse(none, 1).unwrap().photo_at, None, "{none}");
    }
}

#[test]
fn only_a_real_image_of_a_bounded_size_is_taken_as_the_photo() {
    assert_eq!(photo_kind(&portrait()), Some("image/jpeg"));
    assert_eq!(photo_kind(b"\x89PNG\r\n\x1a\n0000"), Some("image/png"));
    assert_eq!(photo_kind(b"RIFF0000WEBPVP8 "), Some("image/webp"));
    assert_eq!(photo_kind(b"<svg onload=alert(1)>"), None);
    assert_eq!(
        photo_of(blob(&portrait())).map(|p| (p.mime, p.bytes.len())),
        Some(("image/jpeg", portrait().len()))
    );
    assert!(photo_of(blob(b"<html>")).is_none());
    let mut huge = portrait();
    huge.resize(crate::rules::PHOTO_MAX_BYTES + 1, 0);
    assert!(photo_of(blob(&huge)).is_none());
    assert!(photo_of(vec![ResourceContents::text("not a blob", crate::rules::PROFILE_PHOTO_URI)]).is_none());
}

#[test]
fn the_photo_is_shown_to_this_computer_and_to_people_signed_in_on_its_connection() {
    let session = Session {
        world_id: 1,
        key_row: 1,
        connection_id: 7,
    };
    assert!(may_see_photo(true, None, 7));
    assert!(may_see_photo(false, Some(&session), 7));
    assert!(!may_see_photo(false, Some(&session), 8), "another connection's engram stays hidden");
    assert!(!may_see_photo(false, None, 7), "nobody signed in from another computer sees it");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engram_name_and_photo_reach_the_sign_in_list_the_screen_and_setup_and_follow_blackshard() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    fake.set_photo(Some(portrait()), 5);
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &key).await;
    eventually("the photo is kept", || w.app.photo(c).is_some()).await;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(w.app.photo_path(c)).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "the photo is private to this user");
        std::fs::set_permissions(w.app.photo_path(c), std::fs::Permissions::from_mode(0o644)).unwrap();
        w.app.secure_photo(c);
        assert_eq!(
            std::fs::metadata(w.app.photo_path(c)).unwrap().permissions().mode() & 0o777,
            0o600,
            "an older, readable photo is made private"
        );
    }
    let listed: Value = w.http.get(w.url("/api/connections")).send().await.unwrap().json().await.unwrap();
    let engram = &listed[0]["engram"];
    assert_eq!((&engram["name"], &engram["birth_date"]), (&json!("Deniz"), &json!("1990-04-02")));
    let photo = engram["photo"].as_str().unwrap().to_string();
    assert_eq!(photo, format!("/api/engram/{c}/photo?v=5"));
    let served = w.http.get(w.url(&photo)).send().await.unwrap();
    assert_eq!(served.status(), 200);
    assert_eq!(served.headers()["content-type"], "image/jpeg");
    assert!(served.headers()["cache-control"].to_str().unwrap().starts_with("private"));
    assert_eq!(served.bytes().await.unwrap().as_ref(), portrait().as_slice());
    let mut screen = w.screen(&cookie).await;
    let snapshot = screen.until("the snapshot", of_type("snapshot")).await;
    assert_eq!(snapshot["event"]["connection"]["engram"]["name"], "Deniz");
    assert_eq!(snapshot["event"]["connection"]["engram"]["photo"], json!(photo));
    let setup: Value = w
        .http
        .get(w.url("/api/setup"))
        .header(crate::rules::ADMIN_HEADER, w.admin())
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(setup["connections"][0]["engram"]["name"], "Deniz");
    assert_eq!(fake.photo_reads(), 1);
    w.app.refresh_profile(c, &key).await.unwrap();
    assert_eq!(fake.photo_reads(), 1, "an unchanged photo is not read again");
    let mut newer = portrait();
    newer.extend_from_slice(b"new");
    fake.set_photo(Some(newer.clone()), 9);
    w.app.refresh_profile(c, &key).await.unwrap();
    assert_eq!(fake.photo_reads(), 2);
    let moved = screen
        .until("the new photo", |v| {
            v["event"]["type"] == "connection" && v["event"]["engram"]["photo"] == json!(format!("/api/engram/{c}/photo?v=9"))
        })
        .await;
    assert_eq!(moved["event"]["engram"]["name"], "Deniz");
    assert_eq!(
        w.http
            .get(w.url(&format!("/api/engram/{c}/photo?v=9")))
            .send()
            .await
            .unwrap()
            .bytes()
            .await
            .unwrap()
            .as_ref(),
        newer.as_slice()
    );
    fake.set_photo(None, 0);
    w.app.refresh_profile(c, &key).await.unwrap();
    assert!(w.app.photo(c).is_none(), "a photo removed in BlackShard is removed here too");
    assert_eq!(w.app.engram_view(c).unwrap().photo, None);
    assert_eq!(w.http.get(w.url(&photo)).send().await.unwrap().status(), 404);
}

#[tokio::test(flavor = "multi_thread")]
async fn without_a_photo_resource_the_engram_still_has_its_name_and_no_photo() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    w.signed_in(c, &key).await;
    eventually("the profile is read", || w.app.engram_view(c).is_some()).await;
    let engram = w.app.engram_view(c).unwrap();
    assert_eq!((engram.name.as_str(), engram.photo), ("Deniz", None));
    assert_eq!(fake.photo_reads(), 0, "an older BlackShard without a photo is never asked for one");
    assert_eq!(w.http.get(w.url(&format!("/api/engram/{c}/photo"))).send().await.unwrap().status(), 404);
}

#[test]
fn the_profile_and_photo_load_at_start_from_a_stored_key_with_no_keychain() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(crate::rules::DB_FILE);
    let runtime = || tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let outer = runtime();
    let before = crate::vault::keychain_calls();
    let (fake, c) = outer.block_on(async {
        let first = runtime();
        let w = crate::testkit::start_on_with(crate::rules::RULES, path.clone(), &first, Box::new(crate::vault::KeyFile)).await;
        let fake = Fake::start().await;
        let (c, token) = w.app.add_connection("ev", &fake.base_url).unwrap();
        fake.connect(&w.mcp(), &token).await.unwrap();
        fake.set_photo(Some(portrait()), 5);
        let key = fake.key("k1", Some("p1"));
        w.signed_in(c, &key).await;
        eventually("the photo is kept after sign-in", || w.app.photo(c).is_some()).await;
        std::fs::remove_file(w.app.photo_path(c)).unwrap();
        tokio::task::spawn_blocking(move || first.shutdown_timeout(std::time::Duration::from_millis(100)))
            .await
            .unwrap();
        drop(w);
        (fake, c)
    });
    assert!(dir.path().join(crate::rules::MASTER_FILE).exists(), "the master key is in the data folder");
    outer.block_on(async {
        let second = runtime();
        let w = crate::testkit::start_on_with(crate::rules::RULES, path.clone(), &second, Box::new(crate::vault::KeyFile)).await;
        eventually("the photo loads at start without a sign-in", || w.app.photo(c).is_some()).await;
        assert_eq!(w.app.engram_view(c).unwrap().name, "Deniz");
        assert!(!w.logs.all().contains("profile_missed"));
        drop(fake);
        tokio::task::spawn_blocking(move || second.shutdown_timeout(std::time::Duration::from_millis(100)))
            .await
            .unwrap();
    });
    assert_eq!(crate::vault::keychain_calls(), before, "no keychain call on either start");
}
