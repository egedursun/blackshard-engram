use serde_json::{json, Value};

use crate::app::Session;
use crate::continuity::age_of;
use crate::http::{may_see_photo, origin_of};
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
fn the_photo_is_shown_to_the_screen_or_desktop_on_this_computer_and_to_people_signed_in_on_its_connection() {
    let session = Session {
        world_id: 1,
        key_row: 1,
        connection_id: 7,
    };
    assert!(may_see_photo(true, true, None, 7));
    assert!(!may_see_photo(true, false, None, 7), "any other process on this computer does not see it");
    assert!(may_see_photo(false, false, Some(&session), 7));
    assert!(!may_see_photo(false, false, Some(&session), 8), "another connection's engram stays hidden");
    assert!(!may_see_photo(false, true, None, 7), "nobody signed in from another computer sees it");
    assert_eq!(origin_of("http://127.0.0.1:7740/x?y=1"), Some("http://127.0.0.1:7740"));
    assert_eq!(origin_of("https://ev.local"), Some("https://ev.local"));
    assert_eq!(origin_of("ev.local/x"), None);
    assert_eq!(origin_of("http:///x"), None);
}

#[test]
fn the_age_is_counted_from_the_birth_date_and_odd_dates_give_none() {
    let day = |y, m, d| chrono::NaiveDate::from_ymd_opt(y, m, d).unwrap();
    assert_eq!(age_of("1990-04-02", day(2026, 4, 2)), Some(36));
    assert_eq!(age_of("1990-04-02", day(2026, 4, 1)), Some(35));
    assert_eq!(age_of("1990-04-02T00:00:00Z", day(2026, 12, 24)), Some(36));
    assert_eq!(age_of("not a date", day(2026, 1, 1)), None);
    assert_eq!(age_of("2030-01-01", day(2026, 1, 1)), None);
    assert_eq!(age_of("1800-01-01", day(2026, 1, 1)), None);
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
    let anyone: Value = w.http.get(w.url("/api/connections")).send().await.unwrap().json().await.unwrap();
    let engram = &anyone[0]["engram"];
    let age = crate::continuity::age_of("1990-04-02", chrono::Local::now().date_naive()).unwrap();
    assert_eq!(
        (&engram["name"], &engram["age"], &engram["body"]),
        (&json!("Deniz"), &json!(age), &json!("female")),
        "the signed-out screen shows the same body as the world"
    );
    assert!(engram.get("birth_date").is_none(), "the birth date never leaves: {engram}");
    assert!(engram["photo"].is_null(), "no photo for a caller that is not the screen: {engram}");
    let photo = format!("/api/engram/{c}/photo?v=5");
    assert_eq!(w.http.get(w.url(&photo)).send().await.unwrap().status(), 401, "nor the photo itself");
    let screen_list: Value = w
        .http
        .get(w.url("/api/connections"))
        .header(crate::rules::SEC_FETCH_SITE, crate::rules::SAME_ORIGIN)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(screen_list[0]["engram"]["photo"], json!(photo));
    let desktop_list: Value = w
        .http
        .get(w.url("/api/connections"))
        .header(crate::rules::ADMIN_HEADER, w.admin())
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(desktop_list[0]["engram"]["photo"], json!(photo));
    let signed_list: Value = w
        .http
        .get(w.url("/api/connections"))
        .header("cookie", format!("{}={cookie}", crate::rules::COOKIE))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(signed_list[0]["engram"]["photo"], json!(photo));
    let wrong = w.http.get(w.url(&photo)).header(crate::rules::ADMIN_HEADER, "yanlis").send().await.unwrap();
    assert_eq!(wrong.status(), 401);
    let foreign = w.http.get(w.url(&photo)).header("referer", "http://evil.example/page").send().await.unwrap();
    assert_eq!(foreign.status(), 401, "a page from elsewhere does not see it");
    let from_page = w.http.get(w.url(&photo)).header("referer", w.url("/?panel")).send().await.unwrap();
    assert_eq!(from_page.status(), 200, "the screen's own image request carries its page");
    let by_admin = w.http.get(w.url(&photo)).header(crate::rules::ADMIN_HEADER, w.admin()).send().await.unwrap();
    assert_eq!(by_admin.status(), 200);
    let served = w
        .http
        .get(w.url(&photo))
        .header(crate::rules::SEC_FETCH_SITE, crate::rules::SAME_ORIGIN)
        .send()
        .await
        .unwrap();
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
            .header("cookie", format!("{}={cookie}", crate::rules::COOKIE))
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
    let gone = w
        .http
        .get(w.url(&photo))
        .header("cookie", format!("{}={cookie}", crate::rules::COOKIE))
        .send()
        .await
        .unwrap();
    assert_eq!(gone.status(), 404);
}

fn jpeg_edges(bytes: &[u8]) -> Option<(u16, u16)> {
    let mut i = 2;
    while i + 9 < bytes.len() {
        let marker = bytes[i + 1];
        let len = u16::from_be_bytes([bytes[i + 2], bytes[i + 3]]) as usize;
        if (0xc0..=0xc2).contains(&marker) {
            return Some((
                u16::from_be_bytes([bytes[i + 7], bytes[i + 8]]),
                u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]),
            ));
        }
        i += 2 + len;
    }
    None
}

async fn served_photo(w: &crate::testkit::TestWorld, c: i64, cookie: &str) -> (String, Vec<u8>) {
    let url = w.app.engram_view(c).unwrap().photo.unwrap();
    let bytes = w
        .http
        .get(w.url(&url))
        .header("cookie", format!("{}={cookie}", crate::rules::COOKIE))
        .send()
        .await
        .unwrap()
        .bytes()
        .await
        .unwrap()
        .to_vec();
    (url, bytes)
}

#[tokio::test(flavor = "multi_thread")]
async fn the_photo_route_serves_blackshards_full_size_photo_so_a_large_display_is_never_an_enlarged_256_px_avatar() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    fake.set_photo(Some(Fake::jpeg_sized(256, 256)), 5);
    fake.set_full_photo(Some(Fake::jpeg_sized(1024, 1024)));
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &key).await;
    eventually("the photo is kept", || w.app.photo(c).is_some()).await;
    let (url, bytes) = served_photo(&w, c, &cookie).await;
    assert_eq!(url, format!("/api/engram/{c}/photo?v=5"));
    assert_eq!(jpeg_edges(&bytes), Some((1024, 1024)), "the full-size photo is served, not the 256 px avatar");
    assert_eq!(bytes, Fake::jpeg_sized(1024, 1024));
    assert_eq!(fake.photo_reads(), 1, "the small photo is not read when the full one came");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_real_sized_full_photo_comes_through_the_mcp_transport_whole() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let full = Fake::jpeg_weighing(970, 970, 640 * 1024);
    fake.set_photo(Some(Fake::jpeg_sized(256, 256)), 5);
    fake.set_full_photo(Some(full.clone()));
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &key).await;
    eventually("the photo is kept", || w.app.photo(c).is_some()).await;
    let (url, bytes) = served_photo(&w, c, &cookie).await;
    assert_eq!(url, format!("/api/engram/{c}/photo?v=5"));
    assert_eq!(jpeg_edges(&bytes), Some((970, 970)));
    assert_eq!(bytes.len(), full.len());
    assert!(bytes == full, "the 640 KB photo arrives byte for byte");
    assert!(!w.logs.all().contains("photo_full_failed"), "{}", w.logs.all());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_full_photo_that_cannot_be_read_is_logged_with_its_reason_once_and_not_silently() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    fake.small_photo_only(true);
    fake.set_photo(Some(Fake::jpeg_sized(256, 256)), 5);
    let key = fake.key("k1", Some("p1"));
    w.signed_in(c, &key).await;
    eventually("the photo is kept", || w.app.photo(c).is_some()).await;
    w.app.refresh_profile(c, &key).await.unwrap();
    w.app.refresh_profile(c, &key).await.unwrap();
    let logs = w.logs.all();
    let told: Vec<&str> = logs.lines().filter(|l| l.contains("photo_full_failed")).collect();
    assert_eq!(told.len(), 1, "told once while the reason stays the same: {logs}");
    assert!(told[0].contains(r#""reason":"unsupported""#), "{}", told[0]);
    fake.small_photo_only(false);
    fake.set_full_photo(Some(b"not a photo".to_vec()));
    w.app.refresh_profile(c, &key).await.unwrap();
    assert!(w.logs.all().contains(r#""reason":"not_image""#), "{}", w.logs.all());
    fake.set_full_photo(Some(Fake::jpeg_sized(1024, 1024)));
    w.app.refresh_profile(c, &key).await.unwrap();
    assert_eq!(jpeg_edges(&w.app.photo(c).unwrap().bytes), Some((1024, 1024)));
    fake.small_photo_only(true);
    fake.set_photo(Some(Fake::jpeg_sized(256, 256)), 6);
    w.app.refresh_profile(c, &key).await.unwrap();
    assert_eq!(
        w.logs.all().matches(r#""reason":"unsupported""#).count(),
        2,
        "after a success the same reason is told again"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn with_an_older_blackshard_the_small_photo_is_kept_and_the_full_one_replaces_it_once_blackshard_serves_it() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    fake.small_photo_only(true);
    fake.set_photo(Some(Fake::jpeg_sized(256, 256)), 5);
    fake.set_full_photo(Some(Fake::jpeg_sized(1024, 1024)));
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &key).await;
    eventually("the photo is kept", || w.app.photo(c).is_some()).await;
    let (small_url, small) = served_photo(&w, c, &cookie).await;
    assert_eq!(jpeg_edges(&small), Some((256, 256)), "an older BlackShard still gives its photo");
    assert_eq!(small_url, format!("/api/engram/{c}/photo?v=5{}", crate::rules::SMALL_PHOTO_STAMP));
    let reads = fake.photo_reads();
    w.app.refresh_profile(c, &key).await.unwrap();
    assert_eq!(fake.photo_reads(), reads, "the small photo is not read again while BlackShard has no full one");
    fake.small_photo_only(false);
    w.app.refresh_profile(c, &key).await.unwrap();
    assert_eq!(fake.photo_reads(), reads + 1);
    let (full_url, full) = served_photo(&w, c, &cookie).await;
    assert_eq!(jpeg_edges(&full), Some((1024, 1024)));
    assert_eq!(
        full_url,
        format!("/api/engram/{c}/photo?v=5"),
        "a new address makes the screen load the sharper photo"
    );
    w.app.refresh_profile(c, &key).await.unwrap();
    assert_eq!(fake.photo_reads(), reads + 1, "an unchanged full photo is not read again");
}

#[tokio::test(flavor = "multi_thread")]
async fn without_a_photo_resource_the_engram_still_has_its_name_and_no_photo() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &key).await;
    eventually("the profile is read", || w.app.engram_view(c).is_some()).await;
    let engram = w.app.engram_view(c).unwrap();
    assert_eq!((engram.name.as_str(), engram.photo), ("Deniz", None));
    assert_eq!(fake.photo_reads(), 0, "an older BlackShard without a photo is never asked for one");
    let none = w
        .http
        .get(w.url(&format!("/api/engram/{c}/photo")))
        .header("cookie", format!("{}={cookie}", crate::rules::COOKIE))
        .send()
        .await
        .unwrap();
    assert_eq!(none.status(), 404);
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

#[tokio::test(flavor = "multi_thread")]
async fn the_profile_is_read_with_the_key_that_last_worked_and_a_newer_key_that_expires_never_stalls_it() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let old = fake.key("k1", Some("p1"));
    let fresh = fake.key("k2", Some("p2"));
    // Each sign-in reads the profile in the background: the next one signs in once the last read worked, so the fresh
    // key is the one that last worked, whichever read a slow machine would finish first.
    // `leads(a, b)`: the server tries key `a` before key `b` (listed second, so a tie never counts).
    let leads = |a: &str, b: &str| {
        let mut keys = [(crate::vault::digest(b), false), (crate::vault::digest(a), true)];
        w.app.profiles.order(c, &mut keys);
        keys[0].1
    };
    w.signed_in(c, &old).await;
    eventually("the first sign-in reads the profile", || leads(&old, "a key never used")).await;
    w.signed_in(c, &fresh).await;
    eventually("the fresh key last read the profile", || leads(&fresh, &old)).await;
    assert!(fake.profile_reads() >= 2, "both sign-ins read the profile");
    fake.expire("k2");
    fake.set_profile(json!({ "name": "Deniz Yıldız", "birthDate": "1990-04-02", "gender": "female", "language": "tr" }));
    let missed = || w.logs.all().matches("\"profile_missed\"").count();
    let before = missed();
    let found = w.app.refresh_any(c).await.expect("the older key still reads the profile");
    assert_eq!(found.name, "Deniz Yıldız");
    assert_eq!(missed(), before + 1, "the expired key is tried once, then the next key");
    fake.set_profile(json!({ "name": "Deniz Kaya", "birthDate": "1990-04-02", "gender": "female", "language": "tr" }));
    assert_eq!(w.app.refresh_any(c).await.unwrap().name, "Deniz Kaya");
    assert_eq!(missed(), before + 1, "the key that last worked goes first, the dead one last");
    assert_eq!(w.app.engram_view(c).unwrap().name, "Deniz Kaya");
}
