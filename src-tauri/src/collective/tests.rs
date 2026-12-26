use std::fs;
use std::sync::Arc;

use crate::state::AppState;

fn quiet() -> super::sync::Report {
    Arc::new(|_, _, _| {})
}

fn fresh(tag: &str) -> (crate::testing::TempDir, AppState) {
    let dir = crate::testing::TempDir::new(&format!("collective-{tag}"));
    let state = AppState::open(dir.join("app")).unwrap();
    (dir, state)
}

#[test]
fn the_local_sync_folder_never_travels_with_an_engram() {
    let any = std::path::Path::new("/");
    assert!(crate::engram::skip(std::path::Path::new("sync/cache.json"), any));
    assert!(crate::engram::skip(std::path::Path::new("sync"), any));
}

fn add_photo(data: &crate::user_data::UserData, id: &str, bytes: &[u8]) {
    let file_name = format!("{id}.png");
    fs::write(data.photos_dir.join(&file_name), bytes).unwrap();
    let file = crate::db::PhotoFile { id, file_name: &file_name, mime: "image/png", byte_size: bytes.len() as i64 };
    crate::db::insert_standalone_photo(&data.conn().unwrap(), &file, Some("Bodrum"), Some("2019-08-14"), 3).unwrap();
}

fn e2e(tag: &str) -> (crate::testing::TempDir, AppState) {
    let server = std::env::var(super::client::ENV).expect("BLACKSHARD_COLLECTIVE_URL names a throwaway Collective server");
    assert!(!server.contains(":7900"), "the e2e tests never run against the dev server on 7900");
    assert!(std::env::var("BLACKSHARD_E2E_MAILPIT_URL").is_ok(), "BLACKSHARD_E2E_MAILPIT_URL names the throwaway server's Mailpit API");
    fresh(tag)
}

async fn code_from_mailpit(to: &str) -> String {
    let mailpit = std::env::var("BLACKSHARD_E2E_MAILPIT_URL").unwrap();
    let messages: serde_json::Value = reqwest::get(format!("{}/api/v1/messages", mailpit.trim_end_matches('/'))).await.unwrap().json().await.unwrap();
    let found = messages["messages"].as_array().unwrap().iter().find(|m| m["To"][0]["Address"].as_str() == Some(to)).expect("the code reached Mailpit");
    found["Subject"].as_str().unwrap().rsplit(' ').next().unwrap().to_string()
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs the Collective server and Mailpit from blackshard-obsidian-collective; run with --ignored"]
async fn a_profile_syncs_only_what_changed_and_comes_back_as_a_new_profile() {
    let (_dir, state) = e2e("e2e");
    let password = "collective-şifre-1";
    let profile = state.create_profile("Deniz Aksu", "1988-11-17", crate::profiles::Gender::Other, password, crate::i18n::Lang::Tr, 1).unwrap();
    state.sign_in(&profile.id, password, 2).unwrap();
    let data = state.active_data().unwrap();
    data.vault.put(&data.conn().unwrap(), "openrouter", "sk-gizli").unwrap();
    fs::write(data.voice_dir.join("reference.wav"), vec![5u8; 3_000_000]).unwrap();
    add_photo(&data, &"ab".repeat(16), b"png-bytes");

    let email = format!("e2e-{}@example.test", &profile.id[..8]);
    super::setup::new_credit_key(&profile.id, &email).await.unwrap();
    let code = code_from_mailpit(&email).await;
    let key = super::setup::verify_credit_key(&state, &data.vault, &code).await.unwrap();
    assert!(key.key.starts_with("BSC-") && !key.waiting, "before Cloud Sync a new key is simply the profile's key");
    assert_eq!(super::keys::load(&state, &data.vault).unwrap().as_deref(), Some(key.key.as_str()), "the key is kept for this profile");
    super::setup::top_up(&state, &data.vault, 20, None).await.unwrap();
    super::setup::register(&state, &data.vault, password).await.unwrap();

    let first = super::sync::run(&state, Arc::clone(&data), quiet()).await.unwrap();
    assert!(first.uploaded >= 3, "the first sync uploads everything");
    let local = super::load(&state, &profile.id);
    assert_eq!((local.started, local.generation, local.note), (true, 1, None));
    let again = super::sync::run(&state, Arc::clone(&data), quiet()).await.unwrap();
    assert!(again.uploaded <= 1, "nothing changed, so at most the database snapshot goes again ({})", again.uploaded);
    add_photo(&data, &"cd".repeat(16), b"another-photo");
    let changed = super::sync::run(&state, Arc::clone(&data), quiet()).await.unwrap();
    assert!((1..=2).contains(&changed.uploaded), "one new photo, and maybe the database ({})", changed.uploaded);

    let second = format!("e2e-second-{}@example.test", &profile.id[..8]);
    super::setup::new_credit_key(&profile.id, &second).await.unwrap();
    let moved = super::setup::verify_credit_key(&state, &data.vault, &code_from_mailpit(&second).await).await.unwrap();
    assert!(moved.waiting, "an empty key can't take a copy that has a reservation");
    assert_eq!(super::keys::load(&state, &data.vault).unwrap().as_deref(), Some(key.key.as_str()), "until it can, the copy stays on the old key");
    super::setup::top_up(&state, &data.vault, 20, Some(&moved.key)).await.unwrap();
    let finished = super::setup::finish_waiting_key(&state, &data.vault).await.unwrap();
    assert_eq!((finished.waiting, super::keys::load(&state, &data.vault).unwrap()), (false, Some(moved.key.clone())));
    let (now_paying, _) = super::setup::balance(&state, &data.vault, 0).await.unwrap().unwrap();
    assert_eq!(now_paying.copies, 1, "the copy and its billing moved to the new key");
    assert!(super::setup::waiting_key(&profile.id).is_none());

    super::recovery::start(&second).await.unwrap();
    super::recovery::verify(&second, &code_from_mailpit(&second).await).await.unwrap();
    let found = super::recovery::keys(&state, &data.vault).await.unwrap();
    let mine = found.iter().find(|k| k.in_this_profile).expect("the key in this profile is listed under its recovery email");
    assert_eq!(mine.credit_key.as_deref(), Some(moved.key.as_str()));
    let copies = super::recovery::copies().await.unwrap();
    assert!(copies.iter().any(|c| c.id == profile.id && c.bytes > 0 && c.last_sync_at.is_some()), "the copy it pays for is found without knowing the ID");
    assert!(!super::open::open(&profile.id, password, true).await.unwrap().deleted);
    let named = super::recovery::reveal(password).await.unwrap();
    let tried = named.iter().find(|r| r.id == profile.id).expect("the copy is tried");
    assert_eq!(tried.card.as_ref().and_then(|c| c.name.as_deref()), Some("Deniz Aksu"), "the password reveals the copy's name");
    let wrong = super::recovery::reveal("başka-şifre-0").await.unwrap();
    assert!(wrong.iter().all(|r| r.card.is_none() && r.error.is_none()), "a wrong password just doesn't open anything");
    let renewed = super::recovery::rotate(&state, &data.vault, &mine.key_id).await.unwrap();
    assert!(renewed.adopted && renewed.balance.copies == 1);
    assert_eq!(super::keys::load(&state, &data.vault).unwrap().as_deref(), Some(renewed.key.as_str()));
    super::sync::run(&state, Arc::clone(&data), quiet()).await.unwrap();
    assert_eq!(super::load(&state, &profile.id).note, None, "the profile that renewed the key keeps syncing");
    super::keys::store(&state, &data.vault, &moved.key).unwrap();
    assert!(super::setup::balance(&state, &data.vault, 0).await.unwrap().is_none(), "the old key is refused");
    assert_eq!(super::load(&state, &profile.id).note, Some(super::Note::KeyRotated), "and the profile says its key was renewed");
    super::recovery::finish();

    let third = format!("e2e-third-{}@example.test", &profile.id[..8]);
    super::keys::store(&state, &data.vault, &renewed.key).unwrap();
    super::recovery::email_change_start(&state, &data.vault).await.unwrap();
    super::recovery::email_change(&state, &data.vault, &code_from_mailpit(&second).await, &third).await.unwrap();
    assert_eq!(super::recovery::recovery_email(&state, &data.vault).await.unwrap().map(|m| m.ends_with("@example.test")), Some(true));
    let masked = super::recovery::email_change_confirm(&state, &data.vault, &code_from_mailpit(&third).await).await.unwrap();
    assert!(masked.starts_with('e') && masked.contains('•'), "the new address is confirmed with its own code");
    super::recovery::start(&third).await.unwrap();
    super::recovery::verify(&third, &code_from_mailpit(&third).await).await.unwrap();
    assert!(super::recovery::keys(&state, &data.vault).await.unwrap().iter().any(|k| k.in_this_profile), "the key now answers to the new address");
    super::recovery::finish();

    let card = super::open::open(&profile.id, password, false).await.unwrap();
    assert_eq!((card.name.as_deref(), card.deleted), (Some("Deniz Aksu"), false));
    assert!(super::open::open(&profile.id, "yanlış-şifre-9", false).await.is_err());
    let copy = super::open::download(&state, &profile.id, |_, _| {}).await.unwrap();
    assert_ne!(copy.id, profile.id);
    assert_eq!(crate::profiles::ancestors(&state.registry_conn().unwrap(), &copy.id).unwrap(), vec![profile.id.clone()]);
    assert!(!super::load(&state, &copy.id).started, "a new birth starts without Cloud Sync");
    drop(data);
    state.sign_in(&copy.id, password, 3).unwrap();
    let data = state.active_data().unwrap();
    assert_eq!(data.vault.get(&data.conn().unwrap(), "openrouter").unwrap().unwrap().as_str(), "sk-gizli");
    assert_eq!(fs::read(data.voice_dir.join("reference.wav")).unwrap().len(), 3_000_000);
    assert_eq!(fs::read(data.photos_dir.join(format!("{}.png", "cd".repeat(16)))).unwrap(), b"another-photo");
    drop(data);

    super::open::open(&profile.id, password, false).await.unwrap();
    assert_eq!(super::open::descendants(&profile.id).await.unwrap(), 0, "the download has not synced, so it is not on Collective");
    assert_eq!(super::open::delete(&state, &profile.id).await.unwrap(), 1);
    assert!(!super::load(&state, &profile.id).started, "deleting the copy ends Cloud Sync for the profile");
    state.sign_out().unwrap();
}

fn enter(state: &AppState, id: &str, password: &str, at: i64) -> Arc<crate::user_data::UserData> {
    state.sign_in(id, password, at).unwrap();
    state.active_data().unwrap()
}

async fn download(state: &AppState, id: &str, password: &str) -> crate::profiles::Profile {
    super::open::open(id, password, false).await.unwrap();
    let born = super::open::download(state, id, |_, _| {}).await.unwrap();
    super::open::close(id);
    born
}

async fn start(state: &AppState, data: &Arc<crate::user_data::UserData>, key: &str, password: &str) {
    super::setup::use_credit_key(state, &data.vault, key).await.unwrap();
    super::setup::register(state, &data.vault, password).await.unwrap();
    super::sync::run(state, Arc::clone(data), quiet()).await.unwrap();
    assert_eq!(super::load(state, &data.profile_id).note, None);
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs the Collective server and Mailpit from blackshard-obsidian-collective; run with --ignored"]
async fn a_deleted_lineage_stays_off_collective_until_its_ancestor_returns() {
    let (_dir, state) = e2e("lineage");
    let password = "soy-şifresi-1";
    let parent = state.create_profile("Ata Profil", "1960-01-01", crate::profiles::Gender::Other, password, crate::i18n::Lang::Tr, 1).unwrap();
    let data = enter(&state, &parent.id, password, 2);
    add_photo(&data, &"ef".repeat(16), b"ata-fotografi");
    let email = format!("lineage-{}@example.test", &parent.id[..8]);
    super::setup::new_credit_key(&parent.id, &email).await.unwrap();
    let key = super::setup::verify_credit_key(&state, &data.vault, &code_from_mailpit(&email).await).await.unwrap().key;
    super::setup::top_up(&state, &data.vault, 100, None).await.unwrap();
    super::setup::register(&state, &data.vault, password).await.unwrap();
    super::sync::run(&state, Arc::clone(&data), quiet()).await.unwrap();
    drop(data);

    let child = download(&state, &parent.id, password).await;
    let child_data = enter(&state, &child.id, password, 3);
    start(&state, &child_data, &key, password).await;
    let sent = super::load(&state, &parent.id);
    assert!(sent.profile_sent && !sent.profile_pending && !sent.specters_pending, "a sync delivers the Specter settings and the profile card, whose answers are empty");
    let signing = super::sync::signing_key(&state, &child_data.vault).unwrap();
    let signer = super::client::Signer { id: &child.id, key: &signing };
    let found: collective_protocol::api::PublicProfile = super::client::Client::new().unwrap().signed::<(), _>(&signer, reqwest::Method::GET, &collective_protocol::api::paths::public_profile(&parent.id), None).await.unwrap();
    assert_eq!(found.name, "Ata Profil", "another copy finds the profile by its ID");
    drop(child_data);
    let grandchild = download(&state, &child.id, password).await;
    let grandchild_data = enter(&state, &grandchild.id, password, 4);
    start(&state, &grandchild_data, &key, password).await;
    drop(grandchild_data);
    let offline = download(&state, &parent.id, password).await;
    assert_eq!(crate::profiles::ancestors(&state.registry_conn().unwrap(), &grandchild.id).unwrap(), vec![child.id.clone(), parent.id.clone()]);

    super::open::open(&parent.id, password, false).await.unwrap();
    assert_eq!(super::open::delete(&state, &parent.id).await.unwrap(), 3, "the parent, its child and its grandchild were on Collective");
    assert!(!super::load(&state, &parent.id).started);

    let child_data = enter(&state, &child.id, password, 5);
    super::sync::run(&state, Arc::clone(&child_data), quiet()).await.unwrap();
    let local = super::load(&state, &child.id);
    assert_eq!((local.started, local.note), (false, Some(super::Note::AncestorDeleted)), "the child learns its ancestor deleted it");
    let refused = super::setup::register(&state, &child_data.vault, password).await.unwrap_err().to_string();
    assert_eq!(refused, crate::t!("core.collective.errors.lineage_deleted"), "and can't start Cloud Sync again");
    drop(child_data);
    let grandchild_data = enter(&state, &grandchild.id, password, 6);
    assert!(super::setup::register(&state, &grandchild_data.vault, password).await.is_err(), "nor can the grandchild");
    drop(grandchild_data);

    let offline_data = enter(&state, &offline.id, password, 7);
    start(&state, &offline_data, &key, password).await;
    drop(offline_data);

    let parent_data = enter(&state, &parent.id, password, 8);
    super::setup::register(&state, &parent_data.vault, password).await.unwrap();
    super::sync::run(&state, Arc::clone(&parent_data), quiet()).await.unwrap();
    drop(parent_data);
    let child_data = enter(&state, &child.id, password, 9);
    start(&state, &child_data, &key, password).await;
    drop(child_data);
    let grandchild_data = enter(&state, &grandchild.id, password, 10);
    start(&state, &grandchild_data, &key, password).await;
    drop(grandchild_data);

    super::open::open(&child.id, password, false).await.unwrap();
    assert_eq!(super::open::delete(&state, &child.id).await.unwrap(), 2, "the child takes only its own lineage");
    let parent_data = enter(&state, &parent.id, password, 11);
    super::sync::run(&state, Arc::clone(&parent_data), quiet()).await.unwrap();
    assert_eq!(super::load(&state, &parent.id).note, None, "the ancestor is untouched");
    drop(parent_data);
    let child_data = enter(&state, &child.id, password, 12);
    start(&state, &child_data, &key, password).await;
    drop(child_data);
    let grandchild_data = enter(&state, &grandchild.id, password, 13);
    super::sync::run(&state, Arc::clone(&grandchild_data), quiet()).await.unwrap();
    assert_eq!(super::load(&state, &grandchild.id).note, Some(super::Note::AncestorDeleted));
    start(&state, &grandchild_data, &key, password).await;
    drop(grandchild_data);

    let parent_data = enter(&state, &parent.id, password, 14);
    let renewed = "yeni-soy-şifresi-2";
    super::sync::push_password(&state, &parent_data.vault, renewed).await.unwrap();
    assert!(!super::sync::password_waiting(&state, &parent.id), "a password change reaches Collective at once, though its answer is empty");
    assert!(super::open::open(&parent.id, password, false).await.is_err(), "the old password no longer opens the copy");
    super::open::open(&parent.id, renewed, false).await.unwrap();
    super::open::close(&parent.id);
    drop(parent_data);

    state.sign_out().unwrap();
}

async fn joined(state: &AppState, name: &str, password: &str, at: i64) -> Arc<crate::user_data::UserData> {
    let profile = state.create_profile(name, "1990-01-01", crate::profiles::Gender::Other, password, crate::i18n::Lang::Tr, at).unwrap();
    let data = enter(state, &profile.id, password, at + 1);
    let email = format!("talk-{}@example.test", &profile.id[..8]);
    super::setup::new_credit_key(&profile.id, &email).await.unwrap();
    super::setup::verify_credit_key(state, &data.vault, &code_from_mailpit(&email).await).await.unwrap();
    super::setup::top_up(state, &data.vault, 50, None).await.unwrap();
    super::setup::register(state, &data.vault, password).await.unwrap();
    super::sync::run(state, Arc::clone(&data), quiet()).await.unwrap();
    data
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs the Collective server and Mailpit from blackshard-obsidian-collective; run with --ignored"]
async fn a_sealed_letter_reaches_a_specter_and_its_reply_comes_back() {
    use collective_protocol::api::{SpecterSetting, SpecterSettings};
    use collective_protocol::conversations::Happened;
    let (_dir, state) = e2e("talk");
    let password = "konuşma-şifresi-1";
    let owner = joined(&state, "Selin Uzman", password, 1).await;
    let caller = joined(&state, "Mert Arayan", password, 3).await;
    let owner_me = super::talk::Me::of(&state, &owner).unwrap();
    let caller_me = super::talk::Me::of(&state, &caller).unwrap();
    let bond = SpecterSetting { id: "bond".into(), kind: "bond".into(), name: None, description: None, on: true, price_micro: 1_000_000, everyone: true, people: vec![], workspace: false, mode: None };
    let signer = super::client::Signer { id: &owner.profile_id, key: &owner_me.key };
    let _: () = super::client::Client::new().unwrap().signed(&signer, reqwest::Method::PUT, &collective_protocol::api::paths::specters(&owner.profile_id), Some(&SpecterSettings { paused: false, specters: vec![bond], model: None })).await.unwrap();

    let profile = super::talk::profile(&caller_me, &owner.profile_id).await.unwrap();
    assert_eq!(profile.name, "Selin Uzman");
    let letter = super::letters::Letter::text("Merhaba, bir sorum var.");
    let id = super::talk::new_id();
    let conversation = super::talk::new_id();
    let specters = vec!["bond".to_string()];
    let low = super::talk::send(&caller_me, super::talk::Outgoing { id: &super::talk::new_id(), to: &owner.profile_id, to_key: &profile.public_key, conversation: &conversation, specters: &specters, price_micro: 0, letter: &letter, sent_by: collective_protocol::conversations::SentBy::Human }).await;
    assert_eq!(low.err().and_then(|f| super::talk::code_of(&f)), Some(collective_protocol::ErrorCode::PriceChanged), "a price the caller didn't see is refused");
    let sent = super::talk::send(&caller_me, super::talk::Outgoing { id: &id, to: &owner.profile_id, to_key: &profile.public_key, conversation: &conversation, specters: &specters, price_micro: 1_000_000, letter: &letter, sent_by: collective_protocol::conversations::SentBy::Human }).await.unwrap();
    assert!(sent.held_micro > 1_000_000);

    let inbox = super::talk::inbox(&owner_me).await.unwrap();
    let incoming = inbox.iter().find(|m| m.id == id).expect("the message waits in the owner's queue");
    assert_eq!(incoming.name, "Mert Arayan");
    assert_eq!(super::talk::read(&owner_me, incoming).await.unwrap(), letter, "the owner opens exactly what was sealed");
    super::talk::claim(&owner_me, &id).await.unwrap();
    super::talk::reply(&owner_me, &id, &incoming.from_key, &super::letters::Letter::text("Sor bakalım.")).await.unwrap();
    super::talk::finish(&owner_me, &id, true).await.unwrap();

    let events = super::talk::outbox(&caller_me).await.unwrap().events;
    let (reply, parts, from_key) = events.iter().find_map(|e| match &e.happened { Happened::Reply { reply, parts, from_key, .. } => Some((reply.clone(), *parts, from_key.clone())), _ => None }).expect("the reply waits in the caller's outbox");
    assert_eq!(super::talk::read_reply(&caller_me, &id, &reply, parts, &from_key).await.unwrap().head.text, "Sor bakalım.");
    for event in events {
        super::talk::ack(&caller_me, event.id).await.unwrap();
    }
    assert!(super::talk::outbox(&caller_me).await.unwrap().events.is_empty());
    drop((owner, caller));
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs the Collective server and Mailpit from blackshard-obsidian-collective; run with --ignored"]
async fn files_travel_both_ways_and_land_in_the_callers_memory() {
    use collective_protocol::api::{SpecterSetting, SpecterSettings};
    use collective_protocol::conversations::Happened;
    let (_dir, state) = e2e("files");
    let password = "dosya-şifresi-1";
    let owner = joined(&state, "Selin Uzman", password, 1).await;
    let caller = joined(&state, "Mert Arayan", password, 3).await;
    let owner_me = super::talk::Me::of(&state, &owner).unwrap();
    let caller_me = super::talk::Me::of(&state, &caller).unwrap();
    let bond = SpecterSetting { id: "bond".into(), kind: "bond".into(), name: None, description: None, on: true, price_micro: 0, everyone: true, people: vec![], workspace: false, mode: None };
    let signer = super::client::Signer { id: &owner.profile_id, key: &owner_me.key };
    let _: () = super::client::Client::new().unwrap().signed(&signer, reqwest::Method::PUT, &collective_protocol::api::paths::specters(&owner.profile_id), Some(&SpecterSettings { paused: false, specters: vec![bond], model: None })).await.unwrap();
    let now = crate::commands::now_ms();

    let notes = "# Notlar\nDöngü vektörleştirme.".as_bytes().to_vec();
    let big: Vec<u8> = (0..9 * 1024 * 1024).map(|i| (i % 251) as u8).collect();
    let caller_session = crate::chat::store::create_session(&caller.conn().unwrap(), "Selin", now).unwrap().id;
    let staged = vec![crate::chat::attach(&caller, &caller_session, "notlar.md", "text/markdown", &notes).unwrap().id, crate::chat::attach(&caller, &caller_session, "veri.bin", "application/octet-stream", &big).unwrap().id];
    let (content, _) = crate::chat::prepare_turn(&caller, &caller_session, "Dosyalara bakar mısın?", &staged, None).unwrap();
    let kept: Vec<String> = content["attachments"].as_array().unwrap().iter().map(|a| a["id"].as_str().unwrap().to_string()).collect();
    let mut letter = super::letters::Letter::text("Dosyalara bakar mısın?");
    assert!(super::cards::pack(&caller, &caller_session, &kept, &mut letter).unwrap().is_empty(), "both files fit");
    assert_eq!(letter.files, vec![notes.clone(), big.clone()], "the caller sends the original bytes");

    let profile = super::talk::profile(&caller_me, &owner.profile_id).await.unwrap();
    let id = super::talk::new_id();
    let specters = vec!["bond".to_string()];
    let sent = super::talk::send(&caller_me, super::talk::Outgoing { id: &id, to: &owner.profile_id, to_key: &profile.public_key, conversation: &super::talk::new_id(), specters: &specters, price_micro: 0, letter: &letter, sent_by: collective_protocol::conversations::SentBy::Human }).await.unwrap();
    assert!(sent.parts >= 2, "a message over 8 MiB travels in parts");

    let incoming = super::talk::inbox(&owner_me).await.unwrap().into_iter().find(|m| m.id == id).unwrap();
    let opened = super::talk::read(&owner_me, &incoming).await.unwrap();
    let owner_session = crate::chat::store::create_session(&owner.conn().unwrap(), "Mert", now).unwrap().id;
    crate::agent::set_session_speaker(&owner.conn().unwrap(), &owner_session, Some(&incoming.from), true, now).unwrap();
    let ids = super::cards::stage(&owner, &owner_session, &opened).await;
    assert_eq!(ids.len(), 2);
    let (stored, _) = crate::chat::prepare_turn(&owner, &owner_session, &opened.head.text, &ids, None).unwrap();
    for (a, original) in stored["attachments"].as_array().unwrap().iter().zip([&notes, &big]) {
        let record = crate::agent::get_any(&owner.conn().unwrap(), a["id"].as_str().unwrap()).unwrap().expect("the file is kept in the owner's agent memory");
        assert_eq!(record.speaker.as_deref(), Some(caller.profile_id.as_str()), "kept under the caller's speaker key");
        let (_, _, path) = crate::chat::source_of(&owner, &owner_session, &record.id).unwrap();
        assert_eq!(&fs::read(path).unwrap(), original);
    }

    let answer = b"cevap dosyasi".to_vec();
    let made = crate::chat::attach(&owner, &owner_session, "cevap.txt", "text/plain", &answer).unwrap().id;
    let mut reply = super::letters::Letter::text("İşte cevabım.");
    assert!(super::cards::pack(&owner, &owner_session, &[made], &mut reply).unwrap().is_empty());
    super::talk::claim(&owner_me, &id).await.unwrap();
    super::talk::reply(&owner_me, &id, &incoming.from_key, &reply).await.unwrap();
    super::talk::finish(&owner_me, &id, true).await.unwrap();

    let events = super::talk::outbox(&caller_me).await.unwrap().events;
    let (reply_id, parts, from_key) = events.iter().find_map(|e| match &e.happened { Happened::Reply { reply, parts, from_key, .. } => Some((reply.clone(), *parts, from_key.clone())), _ => None }).unwrap();
    let back = super::talk::read_reply(&caller_me, &id, &reply_id, parts, &from_key).await.unwrap();
    assert_eq!(back.head.files[0].name, "cevap.txt");
    assert_eq!(back.files, vec![answer.clone()]);
    let landed = super::cards::stage(&caller, &caller_session, &back).await;
    let (_, _, path) = crate::chat::source_of(&caller, &caller_session, &landed[0]).unwrap();
    assert_eq!(fs::read(path).unwrap(), answer, "the caller opens the reply's file as it was made");
    for event in events {
        super::talk::ack(&caller_me, event.id).await.unwrap();
    }
    drop((owner, caller));
}

#[test]
fn a_reply_names_what_it_made_once() {
    let content = serde_json::json!({ "blocks": [
        { "type": "tool", "name": "draw", "status": "done", "result": "{\"drawing_id\":\"d1\",\"title\":\"x\"}" },
        { "type": "tool", "name": "compose", "status": "done", "result": "{\"song_id\":\"s1\"}" },
        { "type": "tool", "name": "artifact_create", "status": "done", "result": "{\"artifact\":{\"id\":\"a1\"}}" },
        { "type": "tool", "name": "artifact_str_replace", "status": "done", "result": "{\"artifact\":{\"id\":\"a1\"}}" },
        { "type": "tool", "name": "draw", "status": "error", "result": "{\"drawing_id\":\"d2\"}" },
        { "type": "text", "text": "drawing_id d3" }
    ] });
    assert_eq!(super::cards::made_in(&content), vec!["d1", "s1", "a1"]);
}

#[test]
fn clips_are_named_by_what_they_say_and_when() {
    let at = 1_765_843_920_000;
    let one = super::cards::clip_name("Deniz Leyla Aksu", "Selam, iyiyim, teşekkür ederim. Biraz yorgunum aslında, gece yarısını geçmiş.", at);
    let two = super::cards::clip_name("Deniz Leyla Aksu", "Teklifin taslağını ekledim: kapsam/fiyat?", at + 60_000);
    assert!(one.starts_with("Deniz Leyla Aksu · Selam, iyiyim, teşekkür ederim. Biraz yorgunum · "), "{one}");
    assert!(two.contains("Teklifin taslağını ekledim kapsam fiyat · "), "{two}");
    assert_ne!(one, two);
    assert!(!one.chars().chain(two.chars()).any(|c| "/\\:*?\"<>|".contains(c)), "names are safe file names on every system");
}

#[test]
fn a_reply_letter_carries_the_owners_time_and_tokens() {
    let mut letter = super::letters::Letter::text("Cevap");
    letter.head.usage = Some(serde_json::json!({ "inputTokens": 21_400, "outputTokens": 380, "durationMs": 6_400 }));
    let back = super::letters::Letter::decode(&letter.encode().unwrap()).unwrap();
    assert_eq!(back.head.usage, letter.head.usage);
    assert_eq!(super::letters::Letter::decode(&super::letters::Letter::text("x").encode().unwrap()).unwrap().head.usage, None);
}

#[test]
fn input_read_from_the_cache_counts_a_tenth_toward_the_limits() {
    assert_eq!(crate::chat::counted(100_000, 90_000, 500), 10_000 + 9_000 + 500);
    assert_eq!(crate::chat::counted(1_000, 0, 10), 1_010, "nothing cached counts in full");
    assert_eq!(crate::chat::counted(1_000, 5_000, 0), 100, "the cached part is never more than the input");
    let usage = serde_json::json!({ "inputTokens": 340_000, "cachedTokens": 300_000, "outputTokens": 2_000 });
    assert_eq!(super::incoming::tokens_of(Some(&usage)), 40_000 + 30_000 + 2_000);
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs the Collective server with simulated payments and payouts and Mailpit from blackshard-obsidian-collective; run with --ignored"]
async fn earnings_are_blocked_withdrawn_and_charged_back_through_the_app() {
    use collective_protocol::api::{LedgerKind, SpecterSetting, SpecterSettings, MICRO_PER_CREDIT as C};
    use collective_protocol::earnings::paths as epaths;
    let (_dir, state) = e2e("earnings");
    let password = "kazanç-şifresi-1";
    let owner = joined(&state, "Selin Kazanan", password, 1).await;
    let caller = joined(&state, "Mert Ödeyen", password, 3).await;
    let bought = super::setup::purchase(&state, &caller.vault, "credits-500", true, None).await.unwrap();
    super::setup::simulate_payment(&bought.id, true, true).await.unwrap();
    let (funded, _) = super::setup::balance(&state, &caller.vault, 0).await.unwrap().unwrap();
    let unverified = super::setup::purchase(&state, &caller.vault, "credits-500", true, None).await.unwrap();
    let refused = super::setup::simulate_payment(&unverified.id, true, false).await.unwrap();
    assert_eq!((refused.status, refused.declined), (collective_protocol::api::PurchaseStatus::Failed, Some(collective_protocol::api::Decline::ThreeDSecure)), "a payment the bank didn't authenticate never becomes credit");
    let (unchanged, _) = super::setup::balance(&state, &caller.vault, 0).await.unwrap().unwrap();
    assert_eq!(unchanged.balance_micro, funded.balance_micro);
    let owner_me = super::talk::Me::of(&state, &owner).unwrap();
    let caller_me = super::talk::Me::of(&state, &caller).unwrap();
    let bond = SpecterSetting { id: "bond".into(), kind: "bond".into(), name: None, description: None, on: true, price_micro: 10 * C, everyone: true, people: vec![], workspace: false, mode: None };
    let signer = super::client::Signer { id: &owner.profile_id, key: &owner_me.key };
    let _: () = super::client::Client::new().unwrap().signed(&signer, reqwest::Method::PUT, &collective_protocol::api::paths::specters(&owner.profile_id), Some(&SpecterSettings { paused: false, specters: vec![bond], model: None })).await.unwrap();

    let profile = super::talk::profile(&caller_me, &owner.profile_id).await.unwrap();
    let (id, conversation, specters) = (super::talk::new_id(), super::talk::new_id(), vec!["bond".to_string()]);
    super::talk::send(&caller_me, super::talk::Outgoing { id: &id, to: &owner.profile_id, to_key: &profile.public_key, conversation: &conversation, specters: &specters, price_micro: 10 * C, letter: &super::letters::Letter::text("Bir sorum var."), sent_by: collective_protocol::conversations::SentBy::Human }).await.unwrap();
    let incoming = super::talk::inbox(&owner_me).await.unwrap().into_iter().find(|m| m.id == id).unwrap();
    super::talk::claim(&owner_me, &id).await.unwrap();
    super::talk::reply(&owner_me, &id, &incoming.from_key, &super::letters::Letter::text("Cevabım bu.")).await.unwrap();
    super::talk::finish(&owner_me, &id, true).await.unwrap();

    let view = |b: collective_protocol::api::Balance| super::BalanceView::from(b);
    let (earned, _) = super::setup::balance(&state, &owner.vault, 0).await.unwrap().unwrap();
    let earned = view(earned);
    assert_eq!((earned.withdrawable_micro, earned.blocked_micro), (0, 8 * C), "the owner's 80% waits in the block");
    assert!(earned.next_release_at.is_some() && earned.next_release_micro == 8 * C);
    let listed = super::payouts::list(&state, &owner.vault, 0).await.unwrap();
    assert_eq!((listed.provider, listed.account, listed.total), ("simulated", "missing", 0));
    let early = super::payouts::quote(&state, &owner.vault, 8 * C).await.unwrap_err().to_string();
    assert_eq!(early, crate::i18n::t("core.collective.payouts.insufficient"), "blocked earnings can't be withdrawn");

    super::payouts::simulate_mature(&state, &owner.vault).await.unwrap();
    assert_eq!(super::payouts::open_account(&state, &owner.vault).await.unwrap().0, "pending");
    assert_eq!(super::payouts::simulate_account(&state, &owner.vault, true).await.unwrap(), "ready");
    let below = super::payouts::quote(&state, &owner.vault, C).await.unwrap_err().to_string();
    assert_eq!(below, crate::i18n::t("core.collective.payouts.below_fee"), "a credit is worth less than the fee");
    let offer = super::payouts::quote(&state, &owner.vault, 8 * C).await.unwrap();
    assert_eq!((offer.gross_cents, offer.fee_cents, offer.net_cents), (56, 26, 30));
    let changed = super::payouts::withdraw(&state, &owner.vault, 8 * C, offer.net_cents + 1).await.unwrap_err().to_string();
    assert_eq!(changed, crate::i18n::t("core.collective.payouts.quote_changed"));
    let payout = super::payouts::withdraw(&state, &owner.vault, 8 * C, offer.net_cents).await.unwrap();
    assert_eq!(payout.status, "pending");
    let (after, _) = super::setup::balance(&state, &owner.vault, 0).await.unwrap().unwrap();
    assert_eq!(view(after).withdrawable_micro, 0, "a pending payout already left the earnings");
    super::payouts::simulate(&payout.id, true).await.unwrap();
    assert_eq!(super::payouts::status(&state, &owner.vault, &payout.id).await.unwrap().status, "paid");
    let (_, ledger) = super::setup::balance(&state, &owner.vault, 0).await.unwrap().unwrap();
    let kinds: Vec<LedgerKind> = ledger.items.iter().map(|e| e.kind).collect();
    assert!(kinds.contains(&LedgerKind::Earning) && kinds.contains(&LedgerKind::Commission) && kinds.contains(&LedgerKind::Withdrawal));

    let (before, _) = super::setup::balance(&state, &caller.vault, 0).await.unwrap().unwrap();
    let _: () = super::client::Client::new().unwrap().json::<(), _>(reqwest::Method::POST, &epaths::simulate_chargeback(&bought.id), &[], None).await.unwrap();
    let (charged, ledger) = super::setup::balance(&state, &caller.vault, 0).await.unwrap().unwrap();
    assert_eq!(charged.balance_micro, before.balance_micro - 500 * C, "the whole disputed purchase comes off the payer");
    assert!(ledger.items.iter().any(|e| e.kind == LedgerKind::Chargeback));
    drop((owner, caller));
}

mod integration {
    use super::*;

    #[tokio::test(flavor = "multi_thread")]
    async fn a_document_in_a_letter_is_read_as_text_when_it_lands_from_an_async_task() {
        let root = std::env::temp_dir().join(format!("bs-collective-stage-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let profile = "0123456789abcdef0123456789abcdef";
        let data = Arc::new(crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap());
        let session = crate::chat::store::create_session(&data.conn().unwrap(), "Deniz", 1).unwrap().id;
        let mail = b"From: Deniz <deniz@example.com>\r\nTo: Ali <ali@example.com>\r\nSubject: Rapor\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nMerhaba, rapor ektedir.\r\n".to_vec();
        let mut letter = super::super::letters::Letter::text("Rapor ekte.");
        letter.head.files.push(super::super::letters::FileHead { name: "rapor.eml".into(), mime: "message/rfc822".into(), size: mail.len() as u64, kind: None });
        letter.files.push(mail);
        let ids = super::super::cards::stage(&data, &session, &letter).await;
        let (stored, _) = crate::chat::prepare_turn(&data, &session, "", &ids, None).unwrap();
        assert_eq!(stored["attachments"][0]["kind"], "document", "the mail is read as text, not kept as an opaque file");
        drop(data);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn the_archive_names_who_each_collective_file_came_from() {
        use super::super::threads::{self, Thread};
        use crate::chat::store::{self, NewMessage};
        let (_dir, state) = fresh("archive-people");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "arsiv-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "arsiv-sifresi-1", 2);
        let (deniz, ali, ayse) = ("a1".repeat(16), "b2".repeat(16), "c3".repeat(16));
        let conn = data.conn().unwrap();
        for (peer, name) in [(&deniz, "Deniz Leyla Aksu"), (&ali, "Ali Veli"), (&ayse, "Ayşe Demir")] {
            threads::remember(&conn, peer, name, None, 3).unwrap();
        }
        let message = |session: &str, role: &'static str, content: serde_json::Value| {
            store::insert_message(&conn, NewMessage { session_id: session, role, content: &content, status: "done", parent_session: None, model: None, provider: None, now: 4 }).unwrap();
        };
        let staged = |session: &str, name: &str| crate::chat::attach(&data, session, name, "text/plain", name.as_bytes()).unwrap().id;
        let kept = |session: &str, ids: &[String]| crate::chat::prepare_turn(&data, session, "", ids, None).unwrap().0["attachments"].clone();

        let outgoing = store::create_session(&conn, "Deniz", 3).unwrap().id;
        threads::add_thread(&conn, &Thread { direction: "out".into(), peer: deniz.clone(), conversation: "d4".repeat(16), kind: "h2a".into(), session_id: outgoing.clone(), specters: vec!["bond".into()], created_at: 3 }).unwrap();
        let mine = kept(&outgoing, &[staged(&outgoing, "benim-gonderdigim.txt")]);
        message(&outgoing, "user", serde_json::json!({ "text": "al", "attachments": mine }));
        let reply = kept(&outgoing, &[staged(&outgoing, "denizin-cevabi.txt")]);
        message(&outgoing, "assistant", serde_json::json!({ "blocks": [], "attachments": reply }));

        let own = store::create_session(&conn, "Ajan", 3).unwrap().id;
        let a2a = kept(&own, &[staged(&own, "alinin-cevabi.txt")]);
        message(&own, "user", serde_json::json!({ "text": "cevap", "attachments": a2a, "origin": { "kind": "collective_reply", "peer": ali, "name": "Ali Veli", "conversation": "e5".repeat(16), "message": "f6".repeat(16) } }));

        let incoming = store::create_session(&conn, "Ayşe", 3).unwrap().id;
        crate::agent::set_session_speaker(&conn, &incoming, Some(&ayse), true, 3).unwrap();
        let theirs = kept(&incoming, &[staged(&incoming, "aysenin-dosyasi.txt")]);
        message(&incoming, "user", serde_json::json!({ "text": "bak", "attachments": theirs }));
        drop(conn);

        let query = crate::commands::archive::ArchiveQuery { side: "sent".into(), category: None, query: None, sort: None, speaker: None, unnamed: None, source: None, offset: 0, limit: 50 };
        let page = crate::commands::archive::page(&data, &query).unwrap();
        let who = |title: &str| page.items.iter().find(|i| i.title == title).map(|i| (i.speaker.clone(), i.speaker_name.clone(), i.sent_by_you)).expect(title);
        assert_eq!(who("benim-gonderdigim.txt"), (Some(deniz.clone()), Some("Deniz Leyla Aksu".into()), true), "what you sent from Outgoing names who it went to");
        assert_eq!(who("denizin-cevabi.txt"), (Some(deniz.clone()), Some("Deniz Leyla Aksu".into()), false), "a reply's file names who sent it");
        assert_eq!(who("alinin-cevabi.txt"), (Some(ali.clone()), Some("Ali Veli".into()), false), "a reply to the agent names who sent it");
        assert_eq!(who("aysenin-dosyasi.txt"), (Some(ayse.clone()), Some("Ayşe Demir".into()), false), "a caller's file names the caller");
        let filtered = crate::commands::archive::page(&data, &crate::commands::archive::ArchiveQuery { speaker: Some(deniz.clone()), ..query }).unwrap();
        assert_eq!(filtered.items.len(), 2, "the person filter finds everything exchanged with them");
    }

    #[test]
    fn every_model_call_in_a_callers_conversation_counts_toward_that_caller() {
        use super::super::threads::{self, Thread};
        let (_dir, state) = fresh("token-count");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "sayac-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "sayac-sifresi-1", 2);
        let caller = "a1".repeat(16);
        let conn = data.conn().unwrap();
        let incoming = crate::chat::store::create_session(&conn, "Deniz", 3).unwrap().id;
        threads::add_thread(&conn, &Thread { direction: "in".into(), peer: caller.clone(), conversation: "d4".repeat(16), kind: "in".into(), session_id: incoming.clone(), specters: vec!["bond".into()], created_at: 3 }).unwrap();
        let outgoing = crate::chat::store::create_session(&conn, "Deniz", 3).unwrap().id;
        threads::add_thread(&conn, &Thread { direction: "out".into(), peer: caller.clone(), conversation: "e5".repeat(16), kind: "h2a".into(), session_id: outgoing.clone(), specters: vec!["bond".into()], created_at: 3 }).unwrap();
        let own = crate::chat::store::create_session(&conn, "Kendi", 3).unwrap().id;
        drop(conn);
        let now = crate::commands::now_ms();
        let usage = serde_json::json!({ "inputTokens": 1200, "outputTokens": 300 });
        super::super::incoming::count_usage(&data, &incoming, Some(&usage));
        super::super::incoming::count(&data, &incoming, 500);
        super::super::incoming::count_usage(&data, &outgoing, Some(&usage));
        super::super::incoming::count_usage(&data, &own, Some(&usage));
        super::super::incoming::count(&data, &incoming, -7);
        let conn = data.conn().unwrap();
        assert_eq!(threads::tokens_this_hour(&conn, Some(&caller), now).unwrap(), 2000, "a turn, a helper or a summary in the caller's conversation all count toward the caller");
        assert_eq!(threads::tokens_this_hour(&conn, None, now).unwrap(), 2000, "the owner's own chats and outgoing conversations never count toward incoming limits");
        drop(conn);
    }

    #[test]
    fn a_callers_jobs_go_with_their_conversation_their_access_a_block_or_a_new_profile() {
        use super::super::threads::{self, Thread};
        use rusqlite::params;
        let (_dir, state) = fresh("caller-jobs");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "isler-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "isler-sifresi-1", 2);
        let conn = data.conn().unwrap();
        let (ali, ayse) = ("a1".repeat(16), "b2".repeat(16));
        let mut sessions = Vec::new();
        for (peer, specter) in [(&ali, "bond"), (&ali, "expert"), (&ayse, "bond")] {
            let session = crate::chat::store::create_session(&conn, peer, 3).unwrap().id;
            threads::add_thread(&conn, &Thread { direction: "in".into(), peer: peer.clone(), conversation: crate::chat::store::new_id(), kind: "in".into(), session_id: session.clone(), specters: vec![specter.into()], created_at: 3 }).unwrap();
            sessions.push((peer.clone(), specter.to_string(), session));
        }
        let own = crate::chat::store::create_session(&conn, "Kendi", 3).unwrap().id;
        let job = |session: &str, peer: Option<&str>, specter: &str| {
            let key = peer.map(crate::agent::speaker_key);
            conn.execute("INSERT INTO agent_tasks (id, title, status, session_id, speaker, speaker_key, source, created_at, updated_at) VALUES (?1, 'iş', 'open', ?2, ?3, ?4, 'chat', 1, 1)", params![crate::chat::store::new_id(), session, peer, key]).unwrap();
            conn.execute("INSERT INTO agent_triggers (id, name, kind, spec, prompt, token, session_id, speaker, speaker_key, created_at, updated_at, specters) VALUES (?1, 'iş', 'cron', '{}', 'yap', ?2, ?3, ?4, ?5, 1, 1, ?6)", params![crate::chat::store::new_id(), crate::chat::store::new_id(), session, peer, key, serde_json::json!([specter]).to_string()]).unwrap();
        };
        for name in ["bond", "expert"] {
            crate::specters::update(&conn, &profile.id, name, crate::specters::Patch { everyone: Some(true), ..Default::default() }).unwrap();
        }
        for (peer, specter, session) in &sessions {
            job(session, Some(peer), specter);
        }
        job(&own, None, "bond");
        let count = |table: &str, peer: Option<&str>| -> i64 {
            match peer {
                Some(p) => conn.query_row(&format!("SELECT COUNT(*) FROM {table} WHERE speaker_key = ?1"), params![crate::agent::speaker_key(p)], |r| r.get(0)).unwrap(),
                None => conn.query_row(&format!("SELECT COUNT(*) FROM {table} WHERE speaker_key IS NULL"), [], |r| r.get(0)).unwrap(),
            }
        };
        crate::specters::update(&conn, &profile.id, "expert", crate::specters::Patch { price_micro: Some(10_000), ..Default::default() }).unwrap();
        assert_eq!((count("agent_tasks", Some(&ali)), count("agent_triggers", Some(&ali))), (2, 2), "a change that keeps access removes nothing");

        super::super::work::forget_conversation(&conn, &sessions[1].2).unwrap();
        assert_eq!((count("agent_tasks", Some(&ali)), count("agent_triggers", Some(&ali))), (1, 1), "deleting a conversation takes the jobs set up in it");

        crate::specters::update(&conn, &profile.id, "bond", crate::specters::Patch { everyone: Some(false), people: Some(vec![crate::specters::Person { id: ayse.clone(), price_micro: None }]), ..Default::default() }).unwrap();
        assert_eq!((count("agent_tasks", Some(&ali)), count("agent_triggers", Some(&ali))), (0, 0), "a caller taken off a Specter's access loses the jobs tied to it");
        assert_eq!((count("agent_tasks", Some(&ayse)), count("agent_triggers", Some(&ayse))), (1, 1), "someone still on the list keeps theirs");

        threads::set_blocked(&conn, &ayse, true, 5).unwrap();
        assert_eq!((count("agent_tasks", Some(&ayse)), count("agent_triggers", Some(&ayse))), (0, 0), "a block takes every job of the blocked caller");

        job(&sessions[0].2, Some(&ali), "bond");
        super::super::work::forget_all_callers(&conn).unwrap();
        assert_eq!((count("agent_tasks", Some(&ali)), count("agent_triggers", Some(&ali))), (0, 0), "a profile born from this one starts without callers' jobs");
        assert_eq!((count("agent_tasks", None), count("agent_triggers", None)), (1, 1), "the owner's own jobs are never touched");
        drop(conn);
    }

    #[test]
    fn every_turn_in_an_incoming_chat_runs_as_its_specters_and_spends_from_one_chain() {
        use super::super::threads::{self, NewTracked, Thread};
        use serde_json::json;
        let (_dir, state) = fresh("chain");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "zincir-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "zincir-sifresi-1", 2);
        let caller = "a1".repeat(16);
        let conn = data.conn().unwrap();
        let incoming = crate::chat::store::create_session(&conn, "Ali", 3).unwrap().id;
        threads::add_thread(&conn, &Thread { direction: "in".into(), peer: caller.clone(), conversation: "d4".repeat(16), kind: "in".into(), session_id: incoming.clone(), specters: vec!["expert".into()], created_at: 3 }).unwrap();
        let own = crate::chat::store::create_session(&conn, "Kendi", 3).unwrap().id;
        drop(conn);
        let pick = |session: &str, origin: serde_json::Value| crate::commands::chat::incoming_selection(&data, session, Some(&origin)).unwrap();
        assert_eq!(pick(&incoming, json!({ "kind": "helpers" })), Some(vec!["expert".to_string()]), "a helper report runs as the conversation's Specters, never as the full clone");
        assert_eq!(pick(&incoming, json!({ "kind": "collective_reply", "specters": ["bond"] })), Some(vec!["expert".to_string()]), "the other side's Specters never choose ours");
        assert_eq!(pick(&incoming, json!({ "kind": "trigger", "specters": ["expert", "probe"] })), Some(vec!["expert".to_string(), "probe".to_string()]), "a trigger runs as the Specters it was set up with");
        assert_eq!(crate::commands::chat::incoming_selection(&data, &incoming, None).unwrap(), Some(vec!["expert".to_string()]));
        assert_eq!(pick(&own, json!({ "kind": "helpers" })), None, "the owner's own chats keep the chat setting");

        let conn = data.conn().unwrap();
        let track = |conn: &rusqlite::Connection, id: &str, state: &str, at: i64| {
            threads::track(conn, NewTracked { id, direction: "in", peer: &caller, conversation: &"d4".repeat(16), session_id: &incoming, chat_message: None, specters: &["expert".to_string()], price_micro: 50_000, state }, at).unwrap();
        };
        let (paid, later) = ("e5".repeat(16), "f6".repeat(16));
        track(&conn, &paid, "processing", 10);
        threads::set_chain(&conn, &paid, &paid).unwrap();
        drop(conn);
        super::super::incoming::count(&data, &incoming, 700);
        let conn = data.conn().unwrap();
        assert_eq!(threads::chain_of_session(&conn, &incoming).unwrap().as_deref(), Some(paid.as_str()));
        track(&conn, &later, "queued", 20);
        threads::set_chain(&conn, &later, &paid).unwrap();
        drop(conn);
        super::super::incoming::count(&data, &incoming, 300);
        let conn = data.conn().unwrap();
        assert_eq!(threads::chain_tokens(&conn, &paid).unwrap(), 1000, "work born from a paid turn spends from that turn's chain");
        drop(conn);
    }

    #[test]
    fn an_incoming_chat_with_a_workspace_may_hand_work_on_within_its_budget_only() {
        use super::super::threads::{self, NewTracked};
        use crate::tools::SpecterGate;
        let gate = |incoming: bool, workspace: bool| SpecterGate { legacy: false, workspace, incoming };
        assert_eq!(gate(false, true).server_reason("collective", true, false), Some("trial"), "trying a Specter in the owner's chat never reaches Collective");
        assert_eq!(gate(true, false).server_reason("collective", true, false), Some("workspace"), "without a workspace an incoming chat only talks");
        assert_eq!(gate(true, true).server_reason("collective", true, false), None);
        for tool in ["engram_search", "engram_inspect", "engram_card", "engram_contact"] {
            assert!(gate(true, true).tool_open("collective", tool), "{tool} opens with the workspace");
        }
        for tool in ["engram_save", "engram_list", "engram_delete", "engram_block"] {
            assert_eq!(gate(true, true).tool_reason("collective", tool), Some("owner"), "{tool} touches the owner's people and never opens");
        }

        let (_dir, state) = fresh("budget");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "butce-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "butce-sifresi-1", 2);
        let conn = data.conn().unwrap();
        let session = crate::chat::store::create_session(&conn, "Ali", 3).unwrap().id;
        let (caller, expert) = ("a1".repeat(16), "b2".repeat(16));
        let track = |id: &str, direction: &str, peer: &str, price: i64| threads::track(&conn, NewTracked { id, direction, peer, conversation: &"c3".repeat(16), session_id: &session, chat_message: None, specters: &["expert".to_string()], price_micro: price, state: "queued" }, 1).unwrap();
        let opener = "d4".repeat(16);
        track(&opener, "in", &caller, 5_000_000);
        threads::set_chain(&conn, &opener, &opener).unwrap();
        assert_eq!(threads::chain_budget(&conn, &opener).unwrap(), (4_000_000, 0), "the budget is the owner's eighty percent of what the caller paid");
        let (first, second, dropped) = ("e5".repeat(16), "f6".repeat(16), "a7".repeat(16));
        for id in [&first, &second, &dropped] {
            track(id, "out", &expert, 1_000_000);
            threads::set_chain(&conn, id, &opener).unwrap();
            threads::set_money(&conn, id, Some(2_000_000), None, 2).unwrap();
        }
        threads::set_money(&conn, &first, None, Some(1_000_100), 3).unwrap();
        threads::set_state(&conn, &dropped, "dropped", Some("unreachable"), 3).unwrap();
        assert_eq!(threads::chain_budget(&conn, &opener).unwrap(), (4_000_000, 3_000_100), "a delivered reply costs what it was charged, a waiting one what is held, a dropped one nothing");
        drop(conn);
    }

    #[test]
    fn a_caller_never_sees_the_owners_own_tasks_or_triggers() {
        use rusqlite::params;
        let (_dir, state) = fresh("owner-jobs");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "sahip-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "sahip-sifresi-1", 2);
        let conn = data.conn().unwrap();
        let caller = "a1".repeat(16);
        for (peer, name) in [(None, "benim işim"), (Some(caller.as_str()), "arayanın işi")] {
            let key = peer.map(crate::agent::speaker_key);
            conn.execute("INSERT INTO agent_triggers (id, name, kind, spec, prompt, token, speaker, speaker_key, created_at, updated_at) VALUES (?1, ?2, 'cron', '{}', 'yap', ?3, ?4, ?5, 1, 1)", params![crate::chat::store::new_id(), name, crate::chat::store::new_id(), peer, key]).unwrap();
        }
        let as_caller = crate::agent::Viewer { session: None, speaker: Some(caller.clone()), present: true, replies: true, works: true, own_conversation: false, specters: Some(vec!["expert".into()]) };
        let owner = crate::agent::Viewer { session: None, speaker: None, present: true, replies: true, works: true, own_conversation: false, specters: None };
        let names = |viewer: &crate::agent::Viewer| crate::agent::triggers::list(&conn, Some(viewer)).unwrap().into_iter().map(|t| t.name).collect::<Vec<_>>();
        assert_eq!(names(&as_caller), vec!["arayanın işi".to_string()], "the owner's own triggers never reach a caller's turn");
        assert!(names(&owner).contains(&"benim işim".to_string()));
        drop(conn);
    }

    #[test]
    fn a_caller_never_reaches_the_owners_own_pieces_or_a_specter_that_stopped_serving() {
        use crate::agent::{artifacts, Author, Source};
        let (_dir, state) = fresh("owner-pieces");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "parca-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "parca-sifresi-1", 2);
        let conn = data.conn().unwrap();
        let (caller, stranger) = ("a1".repeat(16), "b2".repeat(16));
        let piece = |speaker: Option<&str>| artifacts::create(&conn, &Author { source: Source::Chat, session: None, speaker: speaker.map(str::to_string) }, &artifacts::NewArtifact { kind: "document", language: None, title: "Not", content: "gizli" }, None, 3).unwrap().id;
        let (owners, callers) = (piece(None), piece(Some(&caller)));
        let as_caller = crate::agent::Viewer { session: None, speaker: Some(caller.clone()), present: true, replies: true, works: true, own_conversation: false, specters: Some(vec!["expert".into()]) };
        assert!(artifacts::get(&conn, &as_caller, &owners).unwrap().is_none(), "the owner's own artifact never opens in a caller's turn");
        assert!(artifacts::get(&conn, &as_caller, &callers).unwrap().is_some());
        assert!(!super::super::cards::visible_to(&data, &as_caller, &owners).unwrap(), "the owner's artifact can't be handed on to another engram");
        assert!(super::super::cards::visible_to(&data, &as_caller, &callers).unwrap());

        crate::specters::update(&conn, &profile.id, "expert", crate::specters::Patch { people: Some(vec![crate::specters::Person { id: caller.clone(), price_micro: None }]), ..Default::default() }).unwrap();
        let expert = vec!["expert".to_string()];
        assert!(!super::super::incoming::serves(&data, &caller, &expert), "a Specter that is off serves no one, whatever the server still has");
        crate::specters::set_on(&conn, "expert", true).unwrap();
        assert!(super::super::incoming::serves(&data, &caller, &expert));
        assert!(!super::super::incoming::serves(&data, &stranger, &expert), "someone off the access list is not served");
        assert!(!super::super::incoming::serves(&data, &caller, &[]), "a message that names no Specter is not served");
        super::super::threads::remember(&conn, &caller, "Ali", None, 4).unwrap();
        super::super::threads::set_blocked(&conn, &caller, true, 4).unwrap();
        assert!(!super::super::incoming::serves(&data, &caller, &expert), "a blocked caller is not served");
        super::super::threads::set_blocked(&conn, &caller, false, 5).unwrap();
        crate::specters::set_paused(&conn, true).unwrap();
        assert!(!super::super::incoming::serves(&data, &caller, &expert), "paused Specters serve no one");
        drop(conn);
    }

    #[test]
    fn a_received_letter_is_checked_against_its_sender_and_kept_as_proof() {
        use super::super::letters::{FileHead, Letter, Seal};
        use collective_protocol::letters::{FileDigest, LetterProof};
        let (_dir, state) = fresh("letters");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "mektup-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "mektup-sifresi-1", 2);
        let (ali, eve) = (collective_protocol::SigningKey::from_bytes(&[7; 32]), collective_protocol::SigningKey::from_bytes(&[9; 32]));
        let ali_key = hex::encode(ali.verifying_key().to_bytes());
        let (id, sender) = ("a1".repeat(16), "b2".repeat(16));
        let mut plain = Letter::text("Merhaba");
        plain.head.files.push(FileHead { name: "not.txt".into(), mime: "text/plain".into(), size: 3, kind: None });
        plain.files.push(b"abc".to_vec());
        let signed = plain.signed(&ali, &id);
        assert_eq!(signed.seal(&id, &ali_key), Seal::Signed);
        assert_eq!(plain.seal(&id, &ali_key), Seal::Unsigned, "a letter from an older app has no signature");
        assert_eq!(plain.signed(&eve, &id).seal(&id, &ali_key), Seal::Invalid, "someone else's signature is refused");
        assert_eq!(signed.seal(&"c3".repeat(16), &ali_key), Seal::Invalid, "a signature for another message is refused");
        let mut changed = signed.clone();
        changed.files[0] = b"abd".to_vec();
        assert_eq!(changed.seal(&id, &ali_key), Seal::Invalid, "a changed file breaks the signature");

        let conn = data.conn().unwrap();
        super::super::threads::keep_letter(&conn, &id, &id, &sender, &signed, 3).unwrap();
        super::super::threads::keep_letter(&conn, &"d4".repeat(16), &id, &sender, &plain, 4).unwrap();
        let kept: Vec<(String, String, String, Option<String>)> = conn.prepare("SELECT id, text, files, signature FROM collective_letters ORDER BY received_at").unwrap().query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).unwrap().collect::<Result<_, _>>().unwrap();
        let (letter, text, files, signature) = kept[0].clone();
        let proof = LetterProof { message: letter, sender: sender.clone(), text, files: serde_json::from_str::<Vec<FileDigest>>(&files).unwrap(), signature: signature.unwrap() };
        assert!(proof.verify(&ali.verifying_key()), "what is kept is enough to prove the letter later");
        assert!(kept[1].3.is_none(), "an unsigned letter is kept as unsigned");
        let listed = super::super::threads::letters_from(&conn, &sender).unwrap();
        assert_eq!(listed.iter().map(|l| (l.id.as_str(), l.signed)).collect::<Vec<_>>(), vec![("d4".repeat(16).as_str(), false), (id.as_str(), true)], "the report picker lists the newest first and says which are signed");
        let proofs = super::super::threads::proofs(&conn, &sender, std::slice::from_ref(&id)).unwrap();
        assert!(proofs[0].verify(&ali.verifying_key()), "a report carries a proof the server can check");
        assert!(super::super::threads::proofs(&conn, &sender, &["d4".repeat(16)]).is_err(), "an unsigned letter can't be attached");
        assert!(super::super::threads::proofs(&conn, &"e5".repeat(16), std::slice::from_ref(&id)).is_err(), "a letter is attached only against its own sender");
        drop(conn);
    }

    #[test]
    fn every_collective_contact_becomes_an_owner_only_memory_with_its_id_and_what_you_talked_about() {
        use super::super::threads::{self, Thread};
        let (_dir, state) = fresh("contacts");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "kisi-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "kisi-sifresi-1", 2);
        let conn = data.conn().unwrap();
        let (deniz, ayse, stranger) = ("a1".repeat(16), "b2".repeat(16), "c3".repeat(16));
        threads::remember(&conn, &deniz, "Deniz Kaya", None, 3).unwrap();
        threads::remember(&conn, &ayse, "Ayşe Demir", None, 3).unwrap();
        threads::remember(&conn, &stranger, "Yabancı", None, 3).unwrap();
        let asked = crate::chat::store::create_session(&conn, "Derleyici sorusu", 3).unwrap().id;
        threads::add_thread(&conn, &Thread { direction: "out".into(), peer: deniz.clone(), conversation: "d4".repeat(16), kind: "a2a".into(), session_id: asked.clone(), specters: vec!["expert".into()], created_at: 4 }).unwrap();
        conn.execute("INSERT INTO post_experiences (id, occurred_on, summary, session_id, source, actor, created_at, updated_at) VALUES (?1, '2026-12-01', 'Döngü vektörleştirme için LLVM kaynakları konuşuldu.', ?2, 'chat', 'auto', 5, 5)", rusqlite::params![crate::chat::store::new_id(), asked]).unwrap();
        let theirs = crate::chat::store::create_session(&conn, "Ayşe Demir", 3).unwrap().id;
        threads::add_thread(&conn, &Thread { direction: "in".into(), peer: ayse.clone(), conversation: "e5".repeat(16), kind: "in".into(), session_id: theirs.clone(), specters: vec!["bond".into()], created_at: 6 }).unwrap();
        conn.execute("INSERT INTO post_experiences (id, occurred_on, summary, session_id, speaker, speaker_key, source, actor, created_at, updated_at) VALUES (?1, '2026-12-01', 'Ayşe seramik sırrını anlattı.', ?2, ?3, ?4, 'collective', 'auto', 7, 7)", rusqlite::params![crate::chat::store::new_id(), theirs, ayse, crate::agent::speaker_key(&ayse)]).unwrap();
        threads::set_blocked(&conn, &ayse, true, 8).unwrap();
        let contacts = super::super::work::contacts(&conn).unwrap();
        assert_eq!(contacts.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), vec!["Deniz Kaya", "Ayşe Demir"], "someone you never saved or talked with is no contact");
        let deniz_doc = &contacts[0].text;
        assert!(deniz_doc.contains(&deniz) && deniz_doc.contains("Derleyici sorusu") && deniz_doc.contains("LLVM"), "the contact carries the id, the chat and what it was about: {deniz_doc}");
        let ayse_doc = &contacts[1].text;
        assert!(ayse_doc.contains("Bond") && !ayse_doc.contains("seramik"), "a caller's own conversation stays theirs; only that they wrote shows: {ayse_doc}");
        assert!(ayse_doc.contains(&crate::i18n::t("ai.collective.contact.blocked")));
        assert_eq!(crate::agent::Kind::parse("contact"), Some(crate::agent::Kind::Contact));
        drop(conn);
    }

    #[test]
    fn a_contact_sent_over_the_api_reads_as_what_was_asked_when_the_reply_comes() {
        let (_dir, state) = fresh("remote-contact");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "uzak-sifre-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "uzak-sifre-1", 2);
        let conn = data.conn().unwrap();
        let session = crate::chat::store::create_session(&conn, "Deniz Kaya · API", 3).unwrap().id;
        let peer = "a1".repeat(16);
        let content = serde_json::json!({ "blocks": [{ "type": "tool", "id": "contact-1", "name": "engram_contact", "input": { "to": peer, "specters": ["expert"], "message": "primes.py yazıp çalıştırır mısın?" }, "status": "done", "result": "{}" }], "origin": { "kind": "remote_contact", "via": "mcp" } });
        crate::chat::store::insert_message(&conn, crate::chat::store::NewMessage { session_id: &session, role: "assistant", content: &content, status: "done", parent_session: None, model: None, provider: None, now: 4 }).unwrap();
        let history = crate::chat::history(&conn, &session, i64::MAX).unwrap();
        assert_eq!(history.len(), 1, "the contact is not dropped from what the model sees");
        assert!(history[0].1.contains("primes.py") && history[0].1.contains(&peer) && history[0].1.contains("MCP"), "{}", history[0].1);
        drop(conn);
    }

    #[test]
    fn someone_the_agent_talked_with_stays_in_outgoing_after_being_unsaved() {
        use super::super::threads::{self, Thread};
        let (_dir, state) = fresh("outgoing-history");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "giden-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "giden-sifresi-1", 2);
        let conn = data.conn().unwrap();
        let (talked, saved) = ("a1".repeat(16), "b2".repeat(16));
        let agent = crate::chat::store::create_session(&conn, "Ajan", 3).unwrap().id;
        threads::add_thread(&conn, &Thread { direction: "out".into(), peer: talked.clone(), conversation: "c3".repeat(16), kind: "a2a".into(), session_id: agent, specters: vec!["bond".into()], created_at: 3 }).unwrap();
        crate::commands::talk::ensure_thread(&conn, &talked, "Deniz", None, 4).unwrap();
        crate::commands::talk::ensure_thread(&conn, &saved, "Ali", None, 4).unwrap();
        crate::commands::talk::unsave(&conn, &talked, 5).unwrap();
        crate::commands::talk::unsave(&conn, &saved, 5).unwrap();
        let outgoing: Vec<String> = conn.prepare("SELECT peer FROM collective_threads WHERE kind = 'h2a' ORDER BY peer").unwrap().query_map([], |r| r.get(0)).unwrap().collect::<Result<_, _>>().unwrap();
        assert_eq!(outgoing, vec![talked.clone()], "conversation history keeps a person in Outgoing; a saved person with nothing else goes");
        let listed: Vec<String> = crate::chat::store::sessions_page_in(&conn, Some("out"), None, 0, 50).unwrap().items.into_iter().filter_map(|x| x.peer).collect();
        assert_eq!(listed, vec![talked.clone()], "and the Outgoing tab lists them");
        drop(conn);
        drop(data);
    }
}

mod live_offers {
    use super::*;
    use collective_protocol::api::{LedgerKind, MICRO_PER_CREDIT as C};
    use collective_protocol::conversations::owner_share;
    use collective_protocol::offers::OfferState;
    use serde_json::{json, Value};
    use tauri::Listener;

    use crate::agent::Caller;
    use crate::collective::offers;
    use crate::collective::turns::testing as turns;
    use crate::tools::approval::Choice;

    struct World {
        state: AppState,
        app: tauri::App<tauri::test::MockRuntime>,
        owner: Arc<crate::user_data::UserData>,
        caller: Arc<crate::user_data::UserData>,
        own_chat: String,
        choice: Arc<std::sync::Mutex<Choice>>,
        asked: Arc<std::sync::atomic::AtomicUsize>,
        _models: Vec<crate::testing::MockModel>,
    }

    fn text_of(r: &rmcp::model::CallToolResult) -> String {
        r.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n")
    }

    fn json_in(text: &str) -> Value {
        let start = text.find('{').unwrap_or(0);
        serde_json::from_str(&text[start..]).unwrap_or(Value::Null)
    }

    fn step(what: &str) {
        eprintln!("live_offers_round_trip ok: {what}");
    }

    async fn settle(what: &str, mut kick: impl FnMut(), mut done: impl FnMut() -> bool) {
        let started = std::time::Instant::now();
        loop {
            if done() {
                return;
            }
            assert!(started.elapsed() < std::time::Duration::from_secs(90), "timed out waiting for {what}");
            kick();
            tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        }
    }

    impl World {
        async fn tool(&self, data: &Arc<crate::user_data::UserData>, session: &str, name: &str, args: Value) -> (bool, String) {
            let hub = self.state.tools_for(&data.profile_id).unwrap();
            let r = hub.call(data, &Caller::Chat(session.to_string()), name, args).await;
            (r.is_error != Some(true), text_of(&r))
        }

        fn kick_owner(&self) {
            super::super::incoming::kick(self.app.handle(), Arc::clone(&self.owner));
        }

        fn kick_caller(&self) {
            super::super::outgoing::kick(self.app.handle(), Arc::clone(&self.caller));
            offers::kick(self.app.handle(), Arc::clone(&self.caller));
        }

        async fn owner_turn(&self, marker: &str) -> turns::Sent {
            let mut found = None;
            settle(&format!("the owner's turn for {marker}"), || self.kick_owner(), || {
                found = turns::sent().into_iter().find(|s| s.text.contains(marker));
                found.is_some()
            })
            .await;
            let sent = found.unwrap();
            crate::specters::set_session_selection(&self.owner.conn().unwrap(), &sent.session, Some(&["expert".to_string()])).unwrap();
            sent
        }

        async fn end_turn(&self, sent: &turns::Sent, blocks: Vec<Value>) {
            let content = json!({ "blocks": blocks });
            self.owner.conn().unwrap().execute("UPDATE chat_messages SET content = ?2 WHERE id = ?1", rusqlite::params![sent.reply, content.to_string()]).unwrap();
            let message = crate::chat::store::get_message(&self.owner.conn().unwrap(), &sent.reply).unwrap().unwrap();
            super::super::incoming::after_turn(self.app.handle(), &self.owner, &message);
            let tracked = super::super::threads::tracked_by_chat(&self.owner.conn().unwrap(), &sent.reply).unwrap().unwrap().id;
            settle("the owner's reply", || {}, || super::super::threads::tracked(&self.owner.conn().unwrap(), &tracked).unwrap().is_some_and(|t| t.state == "answered")).await;
        }

        async fn offer(&self, session: &str, spec: &str, price: f64, hours: u32) -> (Value, String) {
            let args = json!({ "spec": spec, "price": price, "delivery_hours": hours });
            let (ok, said) = self.tool(&self.owner, session, "engram_offer_make", args.clone()).await;
            assert!(ok, "the clone makes an offer: {said}");
            let made = json_in(&said);
            assert_eq!(made["status"], "made");
            (json!({ "type": "tool", "id": format!("make-{}", made["offer_id"].as_str().unwrap()), "name": "engram_offer_make", "input": args, "status": "done", "result": made.to_string() }), made["offer_id"].as_str().unwrap().to_string())
        }

        async fn caller_settled(&self, held: i64) -> collective_protocol::api::Balance {
            let started = std::time::Instant::now();
            loop {
                let (balance, ledger) = super::super::setup::balance(&self.state, &self.caller.vault, 0).await.unwrap().unwrap();
                if balance.reserved_micro == held {
                    return balance;
                }
                let tracked = super::super::threads::tracked_conversation(&self.caller.conn().unwrap(), &self.owner.profile_id, "").unwrap_or_default();
                let open: Vec<(String, String, i64, Option<i64>)> = self.caller.conn().unwrap().prepare("SELECT id, state, held_micro, charged_micro FROM collective_messages WHERE direction = 'out' ORDER BY created_at").unwrap().query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).unwrap().filter_map(Result::ok).collect();
                assert!(started.elapsed() < std::time::Duration::from_secs(90), "holds settle: {} held now, {held} expected; open messages {open:?}; {} tracked; ledger {:?}", balance.reserved_micro, tracked.len(), ledger.items.iter().take(8).map(|e| (e.kind, e.amount_micro, e.offer.clone())).collect::<Vec<_>>());
                self.kick_caller();
                tokio::time::sleep(std::time::Duration::from_millis(400)).await;
            }
        }

        async fn finish_accepted_turns(&self) {
            for sent in turns::sent().into_iter().filter(|s| s.origin.as_ref().is_some_and(|o| o["offer"]["id"].is_string())) {
                let running = super::super::threads::tracked_by_chat(&self.owner.conn().unwrap(), &sent.reply).unwrap().is_some_and(|t| t.state == "processing");
                if running {
                    self.end_turn(&sent, vec![json!({ "type": "text", "text": "İşe başladım." })]).await;
                }
            }
        }

        async fn owner_turn_freeing_slots(&self, marker: &str) -> turns::Sent {
            let started = std::time::Instant::now();
            loop {
                if let Some(sent) = turns::sent().into_iter().find(|s| s.text.contains(marker)) {
                    crate::specters::set_session_selection(&self.owner.conn().unwrap(), &sent.session, Some(&["expert".to_string()])).unwrap();
                    return sent;
                }
                assert!(started.elapsed() < std::time::Duration::from_secs(90), "timed out waiting for the owner's turn for {marker}");
                self.finish_accepted_turns().await;
                self.kick_owner();
                tokio::time::sleep(std::time::Duration::from_millis(400)).await;
            }
        }

        async fn offered(&self, marker: &str, spec: &str, price: f64) -> String {
            let turn = self.owner_turn_freeing_slots(marker).await;
            let (block, id) = self.offer(&turn.session, spec, price, 24).await;
            self.end_turn(&turn, vec![block, json!({ "type": "text", "text": "Teklifimi gönderdim." })]).await;
            self.seen_by_caller(&id, OfferState::Open).await;
            id
        }

        async fn seen_by_caller(&self, id: &str, state: OfferState) -> offers::Kept {
            let mut kept = None;
            settle(&format!("the caller to see {id} as {state:?}"), || self.kick_caller(), || {
                kept = offers::get(&self.caller.conn().unwrap(), id).unwrap().filter(|k| k.state == state && (state != OfferState::Open || k.spec.is_some()));
                kept.is_some()
            })
            .await;
            kept.unwrap()
        }

        async fn contact(&self, message: &str, conversation: Option<&str>) -> String {
            let mut args = json!({ "to": self.owner.profile_id, "specters": ["expert"], "message": message, "price": 1 });
            match conversation {
                Some(c) => args["conversation"] = json!(c),
                None => args["new"] = json!(true),
            }
            let (ok, said) = self.tool(&self.caller, &self.own_chat, "engram_contact", args).await;
            assert!(ok, "the caller's agent writes to the Specter: {said}");
            json_in(&said)["conversation"].as_str().unwrap().to_string()
        }

        async fn offered_to_agent(&self, marker: &str, conversation: Option<&str>, spec: &str, price: f64) -> (String, String, turns::Sent) {
            let conversation = self.contact(marker, conversation).await;
            let turn = self.owner_turn(marker).await;
            let (block, id) = self.offer(&turn.session, spec, price, 24).await;
            self.end_turn(&turn, vec![block, json!({ "type": "text", "text": "Teklifimi gönderdim." })]).await;
            let kept = self.seen_by_caller(&id, OfferState::Open).await;
            assert_eq!((kept.spec.as_deref(), kept.session_id.as_deref()), (Some(spec), Some(self.own_chat.as_str())), "the offer reaches the agent's chat with its spec");
            settle("the agent's turn with the offer", || {}, || turns::sent().iter().any(|s| s.session == self.own_chat && s.origin.as_ref().is_some_and(|o| o["offer"]["offer_id"].as_str() == Some(id.as_str())))).await;
            (conversation, id, turn)
        }
    }

    async fn member(state: &AppState, name: &str, password: &str, at: i64, models: &mut Vec<crate::testing::MockModel>) -> Arc<crate::user_data::UserData> {
        let profile = state.create_profile(name, "1990-01-01", crate::profiles::Gender::Other, password, crate::i18n::Lang::Tr, at).unwrap();
        let data = enter(state, &profile.id, password, at + 1);
        models.push(crate::testing::MockModel::start(&profile.id, Vec::new(), "4").await);
        let email = format!("offers-{}@example.test", &profile.id[..8]);
        super::super::setup::new_credit_key(&profile.id, &email).await.unwrap();
        super::super::setup::verify_credit_key(state, &data.vault, &code_from_mailpit(&email).await).await.unwrap();
        super::super::setup::top_up(state, &data.vault, 200, None).await.unwrap();
        super::super::setup::register(state, &data.vault, password).await.unwrap();
        super::super::sync::run(state, Arc::clone(&data), quiet()).await.unwrap();
        data
    }

    async fn world(state: AppState) -> World {
        let password = "teklif-şifresi-1";
        let mut models = Vec::new();
        let owner = member(&state, "Selin Teklifçi", password, 1, &mut models).await;
        let caller = member(&state, "Mert Müşteri", password, 3, &mut models).await;
        {
            let conn = owner.conn().unwrap();
            crate::specters::update(&conn, &owner.profile_id, "expert", crate::specters::Patch { price_micro: Some(C), everyone: Some(true), workspace: Some(true), ..Default::default() }).unwrap();
            crate::specters::set_on(&conn, "expert", true).unwrap();
        }
        let owner_me = super::super::talk::Me::of(&state, &owner).unwrap();
        let wire = crate::specters::load(&owner.conn().unwrap()).unwrap().to_wire(None);
        assert!(wire.specters.iter().all(|s| !serde_json::to_string(s).unwrap().contains("pricing")), "the pricing guide never leaves the computer");
        let _: () = super::super::client::Client::new().unwrap().signed(&super::super::client::Signer { id: &owner.profile_id, key: &owner_me.key }, reqwest::Method::PUT, &collective_protocol::api::paths::specters(&owner.profile_id), Some(&wire)).await.unwrap();
        let app = crate::collective::testkit::mock_app(state.clone());
        state.tools.attach_test(app.handle().clone());
        for id in [&owner.profile_id, &caller.profile_id] {
            let hub = state.tools_for(id).unwrap();
            hub.attach_test(app.handle().clone());
            hub.approvals().set_owner("");
        }
        let choice = Arc::new(std::sync::Mutex::new(Choice::Deny));
        let asked = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let (hub, decide, count) = (state.tools_for(&caller.profile_id).unwrap(), Arc::clone(&choice), Arc::clone(&asked));
        app.listen_any(crate::tools::approval::EVENT, move |event| {
            let asking: Value = serde_json::from_str(event.payload()).unwrap_or_default();
            if let (Some(id), Some("pending")) = (asking["id"].as_str(), asking["status"].as_str()) {
                count.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                hub.approvals().decide(id, *decide.lock().unwrap());
            }
        });
        let own_chat = crate::chat::store::create_session(&caller.conn().unwrap(), "İş arıyorum", crate::commands::now_ms()).unwrap().id;
        World { state, app, owner, caller, own_chat, choice, asked, _models: models }
    }

    #[tokio::test(flavor = "multi_thread")]
    #[ignore = "needs a throwaway Obsidian Collective server with COLLECTIVE_DEV=1 (BLACKSHARD_TEST_COLLECTIVE_URL) and its Mailpit (BLACKSHARD_E2E_MAILPIT_URL); run with cargo test-live"]
    async fn live_offers_round_trip() {
        let (Ok(server), Ok(_)) = (std::env::var("BLACKSHARD_TEST_COLLECTIVE_URL"), std::env::var("BLACKSHARD_E2E_MAILPIT_URL")) else {
            eprintln!("live_offers_round_trip skipped: set BLACKSHARD_TEST_COLLECTIVE_URL and BLACKSHARD_E2E_MAILPIT_URL to a throwaway Collective server and its Mailpit");
            return;
        };
        assert!(!server.contains(":7900"), "the live offer test never runs against the dev server on 7900");
        std::env::set_var(super::super::client::ENV, server.trim_end_matches('/'));
        let (_dir, state) = fresh("offers-live");
        let w = world(state).await;
        step("both engrams joined Collective, funded and the owner's Expert is on with its workspace and a price");
        let owner_me = super::super::talk::Me::of(&w.state, &w.owner).unwrap();
        let (caller_start, _) = super::super::setup::balance(&w.state, &w.caller.vault, 0).await.unwrap().unwrap();
        let (owner_start, _) = super::super::setup::balance(&w.state, &w.owner.vault, 0).await.unwrap().unwrap();
        let t0 = crate::commands::now_ms() - 1;

        let h2a = crate::commands::talk::ensure_thread(&w.caller.conn().unwrap(), &w.owner.profile_id, "Selin Teklifçi", None, crate::commands::now_ms()).unwrap().id;
        super::super::threads::set_specters(&w.caller.conn().unwrap(), &h2a, &["expert".to_string()]).unwrap();
        let thread = super::super::threads::thread_of_session(&w.caller.conn().unwrap(), &h2a).unwrap().unwrap();
        let asked = "Büyük bir iş: deponun testlerini düzeltir misin?";
        super::super::outgoing::send(&w.state, &w.caller, super::super::outgoing::Message { peer: &w.owner.profile_id, conversation: &thread.conversation, session: &h2a, kind: "h2a", specters: &thread.specters, price_micro: C, letter: &super::super::letters::Letter::text(asked), chat_message: None }).await.unwrap();
        let first = w.owner_turn(asked).await;
        step("the caller's H2A message reached the owner's clone");
        let spec = "## Kapsam\nTestleri düzelt.\n\n## Teslim\nDüzeltilmiş dosyalar.";
        let price = 5.0;
        let (block, id) = w.offer(&first.session, spec, price, 2).await;
        let shown = offers::get(&w.owner.conn().unwrap(), &id).unwrap().unwrap();
        assert_eq!((shown.state, shown.price_micro, shown.delivery_hours, shown.spec.as_deref()), (OfferState::Open, 5 * C, 2, Some(spec)), "the owner keeps the offer with its spec");
        w.end_turn(&first, vec![block, json!({ "type": "text", "text": "Teklifim ekte." })]).await;
        step("the clone made an offer with engram_offer_make and its reply went out sealed");

        let seen = w.seen_by_caller(&id, OfferState::Open).await;
        assert_eq!((seen.spec.as_deref(), seen.price_micro, seen.session_id.as_deref()), (Some(spec), 5 * C, Some(h2a.as_str())), "the caller reads the sealed offer");
        let card = offers::views_for(&w.caller.conn().unwrap(), &w.caller.profile_id, &h2a).unwrap();
        assert_eq!(card.iter().map(|o| (o.id.as_str(), o.direction, o.state)).collect::<Vec<_>>(), vec![(id.as_str(), "out", OfferState::Open)], "the Giden thread shows one open offer card");
        assert!(crate::chat::store::messages(&w.caller.conn().unwrap(), &h2a).unwrap().iter().any(|m| m.content["offer"].as_str() == Some(id.as_str())), "the reply that brought it carries the card");
        step("the caller sees the offer card data in Giden");

        let accepted = offers::accept(w.app.handle(), &w.state, &w.caller, offers::Accepting { id: &id, by: collective_protocol::conversations::SentBy::Human, chain: None }).await.unwrap();
        assert_eq!((accepted.state, accepted.accepted_by.as_deref()), (OfferState::Accepted, Some("human")));
        let deadline = accepted.deadline_at.unwrap();
        assert!(deadline >= accepted.accepted_at.unwrap() + 4 * 3_600_000 - 5_000, "the deadline is twice the delivery time");
        let (holding, _) = super::super::setup::balance(&w.state, &w.caller.vault, 0).await.unwrap().unwrap();
        assert!(holding.reserved_micro >= 5 * C + collective_protocol::conversations::REPLY_TRAFFIC_HOLD_MICRO, "the price and a credit for the reply are held");
        step("the person accepted; price and reply hold are reserved");

        let mut work = None;
        settle("the accepted-offer turn", || w.kick_owner(), || {
            work = turns::sent().into_iter().find(|s| s.origin.as_ref().is_some_and(|o| o["offer"]["id"].as_str() == Some(id.as_str())));
            work.is_some()
        })
        .await;
        let work = work.unwrap();
        assert_eq!((work.text.as_str(), work.session.as_str()), (spec, first.session.as_str()), "the clone gets the accepted spec in the same conversation");
        assert_eq!(work.origin.as_ref().unwrap()["message"].as_str(), accepted.accept_message.as_deref(), "the owner's accepted turn is the message the caller follows");
        crate::specters::set_session_selection(&w.owner.conn().unwrap(), &work.session, Some(&["expert".to_string()])).unwrap();
        let (again, refused) = w.tool(&w.owner, &work.session, "engram_offer_make", json!({ "spec": "Bir iş daha", "price": 1, "delivery_hours": 1 })).await;
        assert!(!again && refused == crate::t!("core.collective.offers.errors.accepted_first", offer = id), "accepted work blocks a new offer: {refused}");
        let direct = offers::make(&owner_me, &collective_protocol::offers::OfferMake { id: super::super::talk::new_id(), conversation: thread.conversation.clone(), caller: w.caller.profile_id.clone(), specters: vec!["expert".into()], price_micro: C, delivery_hours: 1 }).await;
        assert_eq!(direct.err().and_then(|f| super::super::talk::code_of(&f)), Some(collective_protocol::ErrorCode::AlreadyStarted), "the server refuses it too");
        step("the accepted turn arrived with the spec; a second offer is refused by the app and the server");

        let file = crate::chat::attach(&w.owner, &work.session, "rapor.md", "text/markdown", "# Rapor\nTestler geçti.".as_bytes()).unwrap().id;
        let (ok, said) = w.tool(&w.owner, &work.session, "engram_offer_deliver", json!({ "message": "İş tamam, rapor ekte.", "files": [file] })).await;
        assert!(ok, "the clone delivers: {said}");
        assert_eq!(json_in(&said)["earned_credits"].as_f64(), Some(4.0));
        w.end_turn(&work, vec![json!({ "type": "text", "text": "Teslim ettim." })]).await;

        let done = w.seen_by_caller(&id, OfferState::Delivered).await;
        let mut delivery = None;
        settle("the delivery message", || w.kick_caller(), || {
            delivery = crate::chat::store::messages(&w.caller.conn().unwrap(), &h2a).unwrap().into_iter().find(|m| m.content["origin"]["reply"].as_str() == done.delivered_reply.as_deref());
            delivery.is_some()
        })
        .await;
        let delivery = delivery.unwrap();
        assert!(delivery.content.to_string().contains("İş tamam, rapor ekte."));
        assert_eq!(delivery.content["attachments"].as_array().map(|a| a.len()), Some(1), "the delivery brings its file");
        let view = offers::views_for(&w.caller.conn().unwrap(), &w.caller.profile_id, &h2a).unwrap().into_iter().find(|o| o.id == id).unwrap();
        assert_eq!(view.delivery_chat.as_deref(), Some(delivery.id.as_str()), "the card links to the delivery message");
        step("delivered with an attachment; the caller has the delivery message and the card links to it");

        let started = std::time::Instant::now();
        loop {
            let now = super::super::setup::balance(&w.state, &w.caller.vault, 0).await.unwrap().unwrap().0;
            if now.reserved_micro == caller_start.reserved_micro {
                break;
            }
            assert!(started.elapsed() < std::time::Duration::from_secs(90), "every hold settles once the turns finish: {} held now, {} at the start", now.reserved_micro, caller_start.reserved_micro);
            w.kick_caller();
            tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        }
        let (caller_now, ledger) = super::super::setup::balance(&w.state, &w.caller.vault, 0).await.unwrap().unwrap();
        let recent: Vec<_> = ledger.items.iter().filter(|e| e.at >= t0).collect();
        let spent = caller_start.balance_micro - caller_now.balance_micro;
        assert_eq!(spent, -recent.iter().map(|e| e.amount_micro).sum::<i64>(), "the caller's balance moved exactly by what the ledger shows");
        let traffic: i64 = -recent.iter().filter(|e| e.kind == LedgerKind::Traffic).map(|e| e.amount_micro).sum::<i64>();
        assert_eq!(spent, C + 5 * C + traffic, "the caller paid the reply, the offer and the traffic, nothing more");
        let row = recent.iter().find(|e| e.kind == LedgerKind::Offer).expect("an Offer row in the caller's ledger");
        assert_eq!((row.amount_micro, row.offer.as_deref()), (-5 * C, Some(id.as_str())));
        let named = super::super::LedgerView::from(ledger.clone()).named(&w.caller);
        assert!(named.items.iter().any(|i| i.kind == LedgerKind::Offer && i.person.as_deref() == Some("Selin Teklifçi")), "the row names the other party");
        let (owner_now, _) = super::super::setup::balance(&w.state, &w.owner.vault, 0).await.unwrap().unwrap();
        assert_eq!(owner_now.blocked_micro - owner_start.blocked_micro, owner_share(C) + owner_share(5 * C), "the owner's 80% of the reply and of the offer waits in the block");
        step("balances exact: caller charged reply + offer + traffic, owner 80% blocked");

        let asked_again = "İkinci bir iş: belgeleri de güncelle.";
        super::super::outgoing::send(&w.state, &w.caller, super::super::outgoing::Message { peer: &w.owner.profile_id, conversation: &thread.conversation, session: &h2a, kind: "h2a", specters: &thread.specters, price_micro: C, letter: &super::super::letters::Letter::text(asked_again), chat_message: None }).await.unwrap();
        let second = w.owner_turn(asked_again).await;
        let (block, gone) = w.offer(&second.session, "Belgeleri güncelle.", 5.0, 2).await;
        w.end_turn(&second, vec![block, json!({ "type": "text", "text": "İkinci teklifim ekte." })]).await;
        w.seen_by_caller(&gone, OfferState::Open).await;
        let rest = w.caller_settled(caller_start.reserved_micro).await;
        let (owner_before, _) = super::super::setup::balance(&w.state, &w.owner.vault, 0).await.unwrap().unwrap();
        offers::accept(w.app.handle(), &w.state, &w.caller, offers::Accepting { id: &gone, by: collective_protocol::conversations::SentBy::Human, chain: None }).await.unwrap();
        let mut taken = None;
        settle("the second accepted turn", || w.kick_owner(), || {
            taken = turns::sent().into_iter().find(|s| s.origin.as_ref().is_some_and(|o| o["offer"]["id"].as_str() == Some(gone.as_str())));
            taken.is_some()
        })
        .await;
        let taken = taken.unwrap();
        super::super::outgoing::forget_session(&w.state, &w.caller, &h2a).await.unwrap();
        w.seen_by_caller(&gone, OfferState::Abandoned).await;
        assert_eq!(offers::refresh(w.app.handle(), &w.owner, &gone).await.unwrap().unwrap().state, OfferState::Abandoned, "the owner sees the caller walk away");
        let cards = (offers::views_for(&w.caller.conn().unwrap(), &w.caller.profile_id, &h2a).unwrap(), offers::views_for(&w.owner.conn().unwrap(), &w.owner.profile_id, &taken.session).unwrap());
        assert!(cards.0.iter().chain(cards.1.iter()).filter(|v| v.id == gone).all(|v| v.state == OfferState::Abandoned) && cards.0.iter().any(|v| v.id == gone) && cards.1.iter().any(|v| v.id == gone), "both cards read Vazgeçildi");
        let woken = super::super::incoming::wake(w.app.handle(), &w.owner, &taken.session, "Arka plan işi bitti".into(), Vec::new(), json!({ "kind": "trigger" }), None).await;
        assert!(matches!(woken, Some(Ok(()))));
        assert!(!turns::sent().iter().any(|s| s.text == "Arka plan işi bitti"), "no further work turn runs for an abandoned offer");
        let work_turns: i64 = w.owner.conn().unwrap().query_row("SELECT COUNT(*) FROM collective_messages WHERE session_id = ?1 AND origin = 'work'", rusqlite::params![taken.session], |r| r.get(0)).unwrap();
        assert_eq!(work_turns, 0, "nothing is begun on the server for it either");
        w.end_turn(&taken, vec![json!({ "type": "text", "text": "Arayan vazgeçti; durdum." })]).await;
        let after_walk = w.caller_settled(caller_start.reserved_micro).await;
        assert_eq!(rest.balance_micro - after_walk.balance_micro, 5 * C, "the caller who walked away pays the price and gets nothing back");
        let (owner_after, owner_ledger) = super::super::setup::balance(&w.state, &w.owner.vault, 0).await.unwrap().unwrap();
        assert_eq!(owner_after.blocked_micro - owner_before.blocked_micro, owner_share(5 * C), "the owner is paid 80% into the block");
        let rows = |offer: &str| {
            let mut rows: Vec<(LedgerKind, i64)> = owner_ledger.items.iter().filter(|e| e.offer.as_deref() == Some(offer)).map(|e| (e.kind, e.amount_micro)).collect();
            rows.sort_by_key(|r| (format!("{:?}", r.0), r.1));
            rows
        };
        assert!(!rows(&id).is_empty(), "the owner's ledger names the delivered offer: {:?}", owner_ledger.items);
        assert_eq!(rows(&gone), rows(&id), "an abandoned offer pays the owner exactly as a delivered one at the same price");
        step("after acceptance the caller deleted the Giden conversation: abandoned, owner paid as on delivery, caller not refunded, the clone's work stopped and both cards read abandoned");

        offers::set_pay_limit(&w.caller, 50 * C).unwrap();
        let (conversation, cheap, _) = w.offered_to_agent("Ajan işi bir", None, "Küçük bir iş.", 3.0).await;
        let before = w.asked.load(std::sync::atomic::Ordering::SeqCst);
        let (ok, said) = w.tool(&w.caller, &w.own_chat, "engram_offer_accept", json!({ "offer": cheap })).await;
        assert!(ok && json_in(&said)["status"] == "accepted", "under the limit the agent accepts without asking: {said}");
        assert_eq!(w.asked.load(std::sync::atomic::Ordering::SeqCst), before, "nobody was asked");
        assert_eq!(offers::refresh(w.app.handle(), &w.caller, &cheap).await.unwrap().unwrap().accepted_by.as_deref(), Some("agent"));
        let busy = w.contact("Ajan işi bir, ek soru", Some(&conversation)).await;
        assert_eq!(busy, conversation);
        let turn = w.owner_turn("Ajan işi bir, ek soru").await;
        let (no, why) = w.tool(&w.owner, &turn.session, "engram_offer_make", json!({ "spec": "Yeni iş", "price": 1, "delivery_hours": 1 })).await;
        assert!(!no && why.contains(&cheap), "an accepted offer refuses another one in its conversation: {why}");
        w.end_turn(&turn, vec![json!({ "type": "text", "text": "Önce işi bitireyim." })]).await;
        step("agent accepted under the limit without asking; accepted work refuses another offer");

        offers::set_pay_limit(&w.caller, C).unwrap();
        let (_, denied, _) = w.offered_to_agent("Ajan işi iki", None, "Pahalı bir iş.", 4.0).await;
        *w.choice.lock().unwrap() = Choice::Deny;
        let before = w.asked.load(std::sync::atomic::Ordering::SeqCst);
        let (ok, said) = w.tool(&w.caller, &w.own_chat, "engram_offer_accept", json!({ "offer": denied })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.denied"), "over the limit the owner is asked and says no: {said}");
        assert_eq!(w.asked.load(std::sync::atomic::Ordering::SeqCst), before + 1);
        assert_eq!(offers::refresh(w.app.handle(), &w.caller, &denied).await.unwrap().unwrap().state, OfferState::Open, "a refused payment leaves the offer open");
        *w.choice.lock().unwrap() = Choice::Once;
        let (ok, said) = w.tool(&w.caller, &w.own_chat, "engram_offer_accept", json!({ "offer": denied })).await;
        assert!(ok, "asked again, the owner allows it: {said}");
        assert_eq!(w.asked.load(std::sync::atomic::Ordering::SeqCst), before + 2);
        assert_eq!(offers::pay_limit(&w.caller), C, "allowing once doesn't change the limit");
        step("above the limit the owner was asked: denied left it open, allowed accepted it");

        let (_, declined, _) = w.offered_to_agent("Ajan işi üç", None, "Reddedilecek iş.", 2.0).await;
        let (ok, said) = w.tool(&w.caller, &w.own_chat, "engram_offer_decline", json!({ "offer": declined })).await;
        assert!(ok, "{said}");
        assert_eq!(offers::refresh(w.app.handle(), &w.owner, &declined).await.unwrap().unwrap().state, OfferState::Declined, "the owner sees the decline");
        assert_eq!(offers::get(&w.caller.conn().unwrap(), &declined).unwrap().unwrap().declined_by.as_deref(), Some("agent"));
        step("the agent declined an offer");

        let (_, pulled, _) = w.offered_to_agent("Ajan işi dört", None, "Geri çekilecek iş.", 2.0).await;
        offers::withdraw(w.app.handle(), &w.state, &w.owner, &pulled).await.unwrap();
        w.seen_by_caller(&pulled, OfferState::Withdrawn).await;
        settle("the agent to hear of the withdrawal", || w.kick_caller(), || turns::sent().iter().any(|s| s.session == w.own_chat && s.origin.as_ref().is_some_and(|o| o["kind"] == "collective_offer" && o["offer"].as_str() == Some(pulled.as_str())))).await;
        step("the owner withdrew an open offer and the agent heard of it");

        let (conversation, older, _) = w.offered_to_agent("Ajan işi beş", None, "İlk teklif.", 2.0).await;
        let (_, newer, _) = w.offered_to_agent("Ajan işi beş, pazarlık", Some(&conversation), "Daraltılmış teklif.", 1.5).await;
        w.seen_by_caller(&older, OfferState::Withdrawn).await;
        assert_eq!(offers::get(&w.caller.conn().unwrap(), &newer).unwrap().unwrap().state, OfferState::Open, "a second offer supersedes the open one");
        assert!(!turns::sent().iter().any(|s| s.origin.as_ref().is_some_and(|o| o["kind"] == "collective_offer" && o["offer"].as_str() == Some(older.as_str()))), "a superseded offer needs no separate note");
        step("a second offer superseded the open one");

        offers::set_pay_limit(&w.caller, 50 * C).unwrap();
        let (_, doomed, doomed_turn) = w.offered_to_agent("Ajan işi altı", None, "Silinecek iş.", 3.0).await;
        let still_held = caller_start.reserved_micro + 3 * C + 4 * C + 2 * collective_protocol::conversations::REPLY_TRAFFIC_HOLD_MICRO;
        let settled = || async {
            let started = std::time::Instant::now();
            loop {
                let (balance, _) = super::super::setup::balance(&w.state, &w.caller.vault, 0).await.unwrap().unwrap();
                if balance.reserved_micro == still_held {
                    return balance;
                }
                assert!(started.elapsed() < std::time::Duration::from_secs(90), "only the two accepted agent offers stay held: {} held now, {still_held} expected", balance.reserved_micro);
                w.kick_caller();
                tokio::time::sleep(std::time::Duration::from_millis(400)).await;
            }
        };
        let before = settled().await;
        let (ok, said) = w.tool(&w.caller, &w.own_chat, "engram_offer_accept", json!({ "offer": doomed })).await;
        assert!(ok, "{said}");
        let (held, _) = super::super::setup::balance(&w.state, &w.caller.vault, 0).await.unwrap().unwrap();
        assert!(held.reserved_micro >= 3 * C, "the price is held");
        super::super::outgoing::forget_session(&w.state, &w.owner, &doomed_turn.session).await.unwrap();
        assert!(super::super::load(&w.state, &w.owner.profile_id).dropped_pending.is_empty(), "the server took the drop at once");
        assert_eq!(offers::refresh(w.app.handle(), &w.owner, &doomed).await.unwrap().unwrap().state, OfferState::Refunded, "deleting the Gelen conversation after acceptance refunds on the server");
        w.seen_by_caller(&doomed, OfferState::Refunded).await;
        let after = settled().await;
        assert_eq!(after.balance_micro, before.balance_micro, "the caller is refunded in full: the price and the reply hold come back");
        step("the owner deleted the Gelen conversation after acceptance and the caller was refunded in full");

        let (base, secret) = crate::serve::serve_for_test(w.app.handle().clone(), &w.caller).await;
        let relay = crate::serve::stdio::Relay::new(&format!("{base}/mcp"), &secret);
        relay.send(json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "dış istemci", "version": "1" } } })).await.expect("the bridge opens an MCP session");
        relay.send(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
        let listed = relay.send(json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).await.unwrap();
        let names: Vec<String> = listed["result"]["tools"].as_array().map(|t| t.iter().filter_map(|x| x["name"].as_str().map(str::to_string)).collect()).unwrap_or_default();
        assert!(names.iter().any(|n| n == "engram_offer_accept") && names.iter().any(|n| n == "engram_offer_decline") && !names.iter().any(|n| n == "engram_offer_make" || n == "engram_offer_deliver"), "an MCP client answers offers but never makes them: {names:?}");
        let mut next = 10;
        let mut mcp = |name: &str, arguments: Value| {
            next += 1;
            json!({ "jsonrpc": "2.0", "id": next, "method": "tools/call", "params": { "name": name, "arguments": arguments } })
        };
        let answered = |v: &Value| (v["result"]["isError"] != json!(true) && v.get("error").is_none(), v["result"]["content"].as_array().map(|c| c.iter().filter_map(|x| x["text"].as_str()).collect::<Vec<_>>().join("\n")).unwrap_or_else(|| v.to_string()));
        let contact = |marker: &str| json!({ "to": w.owner.profile_id, "specters": ["expert"], "message": marker, "price": 1, "new": true });
        offers::set_pay_limit(&w.caller, 50 * C).unwrap();
        let (ok, said) = answered(&relay.send(mcp("engram_contact", contact("MCP işi bir"))).await.unwrap());
        assert!(ok, "{said}");
        let first_mcp = w.offered("MCP işi bir", "MCP ile gelen iş.", 2.0).await;
        let session = offers::get(&w.caller.conn().unwrap(), &first_mcp).unwrap().unwrap().session_id.unwrap();
        assert!(crate::chat::store::get_session(&w.caller.conn().unwrap(), &session).unwrap().unwrap().title.contains("MCP"), "the offer lands in the MCP client's chat");
        let before = w.asked.load(std::sync::atomic::Ordering::SeqCst);
        let (ok, said) = answered(&relay.send(mcp("engram_offer_accept", json!({ "offer": first_mcp }))).await.unwrap());
        assert!(ok && said.contains("accepted"), "under the limit an MCP agent accepts without asking: {said}");
        assert_eq!(w.asked.load(std::sync::atomic::Ordering::SeqCst), before);
        offers::set_pay_limit(&w.caller, C).unwrap();
        let (ok, said) = answered(&relay.send(mcp("engram_contact", contact("MCP işi iki"))).await.unwrap());
        assert!(ok, "{said}");
        let dear_mcp = w.offered("MCP işi iki", "Pahalı MCP işi.", 4.0).await;
        *w.choice.lock().unwrap() = Choice::Deny;
        let (ok, said) = answered(&relay.send(mcp("engram_offer_accept", json!({ "offer": dear_mcp }))).await.unwrap());
        assert!(!ok && said == crate::t!("core.collective.offers.errors.denied"), "over the limit the owner is asked for the remote agent too, and says no: {said}");
        assert_eq!(w.asked.load(std::sync::atomic::Ordering::SeqCst), before + 1);
        *w.choice.lock().unwrap() = Choice::Once;
        let (ok, said) = answered(&relay.send(mcp("engram_offer_accept", json!({ "offer": dear_mcp }))).await.unwrap());
        assert!(ok, "allowed, the MCP agent's acceptance goes through: {said}");
        assert_eq!(offers::refresh(w.app.handle(), &w.owner, &dear_mcp).await.unwrap().unwrap().accepted_by.as_deref(), Some("agent"));
        let (ok, said) = answered(&relay.send(mcp("engram_contact", contact("MCP işi üç"))).await.unwrap());
        assert!(ok, "{said}");
        let no_mcp = w.offered("MCP işi üç", "Reddedilecek MCP işi.", 2.0).await;
        let (ok, said) = answered(&relay.send(mcp("engram_offer_decline", json!({ "offer": no_mcp }))).await.unwrap());
        assert!(ok, "{said}");
        assert_eq!(offers::refresh(w.app.handle(), &w.owner, &no_mcp).await.unwrap().unwrap().state, OfferState::Declined);
        step("an MCP client through the stdio bridge accepted under the limit, was asked above it (denied, then allowed) and declined");

        {
            let mut settings = crate::chat::load_settings(&w.caller).unwrap();
            settings.provider = crate::chat::Provider::Api;
            settings.api_model = "test/model".into();
            crate::chat::save_settings(&w.caller, settings).unwrap();
        }
        let http = reqwest::Client::new();
        let mut models = Vec::new();
        let complete = |tool: (&'static str, Value)| {
            let caller = w.caller.profile_id.clone();
            let (http, base, secret) = (http.clone(), base.clone(), secret.clone());
            async move {
                let model = crate::testing::MockModel::start(&caller, vec![crate::testing::MockModel::tool("t1", tool.0, tool.1), crate::testing::MockModel::text(&["Tamam."])], "4").await;
                let answer = http.post(format!("{base}/v1/chat/completions")).bearer_auth(&secret).json(&json!({ "model": crate::serve::openai::MODEL_ID, "messages": [{ "role": "user", "content": "Collective'deki teklifle ilgilen." }] })).send().await.unwrap();
                let status = answer.status();
                let body: Value = answer.json().await.unwrap_or_default();
                assert_eq!(status, 200, "{body}");
                let results: Vec<String> = model.requests.lock().unwrap().iter().flat_map(|r| r["messages"].as_array().cloned().unwrap_or_default()).filter(|m| m["role"] == "tool").map(|m| m["content"].to_string()).collect();
                (model, results.join("\n"))
            }
        };
        offers::set_pay_limit(&w.caller, 50 * C).unwrap();
        let (model, said) = complete(("engram_contact", contact("API işi bir"))).await;
        models.push(model);
        assert!(said.contains("sent"), "{said}");
        let first_api = w.offered("API işi bir", "API ile gelen iş.", 2.0).await;
        let before = w.asked.load(std::sync::atomic::Ordering::SeqCst);
        let (model, said) = complete(("engram_offer_accept", json!({ "offer": first_api }))).await;
        models.push(model);
        assert!(said.contains("accepted"), "under the limit an API agent accepts without asking: {said}");
        assert_eq!(w.asked.load(std::sync::atomic::Ordering::SeqCst), before);
        offers::set_pay_limit(&w.caller, C).unwrap();
        let (model, _) = complete(("engram_contact", contact("API işi iki"))).await;
        models.push(model);
        let dear_api = w.offered("API işi iki", "Pahalı API işi.", 4.0).await;
        *w.choice.lock().unwrap() = Choice::Deny;
        let (model, said) = complete(("engram_offer_accept", json!({ "offer": dear_api }))).await;
        models.push(model);
        assert!(said.contains(&crate::t!("core.collective.offers.errors.denied")), "over the limit the API agent's payment is asked about and refused: {said}");
        assert_eq!(w.asked.load(std::sync::atomic::Ordering::SeqCst), before + 1);
        assert_eq!(offers::refresh(w.app.handle(), &w.caller, &dear_api).await.unwrap().unwrap().state, OfferState::Open);
        *w.choice.lock().unwrap() = Choice::Once;
        let (model, said) = complete(("engram_offer_accept", json!({ "offer": dear_api }))).await;
        models.push(model);
        assert!(said.contains("accepted"), "{said}");
        let (model, _) = complete(("engram_contact", contact("API işi üç"))).await;
        models.push(model);
        let no_api = w.offered("API işi üç", "Reddedilecek API işi.", 2.0).await;
        let (model, said) = complete(("engram_offer_decline", json!({ "offer": no_api }))).await;
        models.push(model);
        assert!(said.contains("declined"), "{said}");
        assert_eq!(offers::refresh(w.app.handle(), &w.owner, &no_api).await.unwrap().unwrap().state, OfferState::Declined);
        step("an OpenAI-compatible API client's agent accepted under the limit, was asked above it (denied, then allowed) and declined");

        drop(w.app);
        for data in [&w.owner, &w.caller] {
            let id = data.profile_id.clone();
            super::super::open::open(&id, "teklif-şifresi-1", false).await.unwrap();
            assert!(super::super::open::delete(&w.state, &id).await.unwrap() >= 1, "the test removes the engrams it made");
        }
        step("both engrams were removed from the server");
    }
}

mod live_rooms {
    use super::*;
    use collective_protocol::api::MICRO_PER_CREDIT as C;
    use collective_protocol::offers::OfferState;
    use serde_json::{json, Value};

    use crate::agent::Caller;
    use crate::collective::rooms::{self, Adding, Asked, Change, Changed, Outcome};
    use crate::collective::turns::testing as turns;
    use crate::collective::{offers, threads};

    fn step(what: &str) {
        eprintln!("live_rooms_round_trip ok: {what}");
    }

    async fn settle(what: &str, mut kick: impl FnMut(), mut done: impl FnMut() -> bool) {
        let started = std::time::Instant::now();
        loop {
            if done() {
                return;
            }
            assert!(started.elapsed() < std::time::Duration::from_secs(120), "timed out waiting for {what}");
            kick();
            tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        }
    }

    struct Live {
        state: AppState,
        app: tauri::App<tauri::test::MockRuntime>,
        caller: Arc<crate::user_data::UserData>,
        people: Vec<Arc<crate::user_data::UserData>>,
        _models: Vec<crate::testing::MockModel>,
    }

    const PASSWORD: &str = "oda-şifresi-1";

    async fn member(state: &AppState, name: &str, at: i64, models: &mut Vec<crate::testing::MockModel>) -> Arc<crate::user_data::UserData> {
        let password = PASSWORD;
        let profile = state.create_profile(name, "1990-01-01", crate::profiles::Gender::Other, password, crate::i18n::Lang::Tr, at).unwrap();
        let data = enter(state, &profile.id, password, at + 1);
        models.push(crate::testing::MockModel::start(&profile.id, Vec::new(), "4").await);
        let email = format!("rooms-{}@example.test", &profile.id[..8]);
        super::super::setup::new_credit_key(&profile.id, &email).await.unwrap();
        super::super::setup::verify_credit_key(state, &data.vault, &code_from_mailpit(&email).await).await.unwrap();
        super::super::setup::top_up(state, &data.vault, 200, None).await.unwrap();
        super::super::setup::register(state, &data.vault, password).await.unwrap();
        super::super::sync::run(state, Arc::clone(&data), quiet()).await.unwrap();
        data
    }

    impl Live {
        async fn price(&self, i: usize, credits: i64, workspace: bool) {
            let data = &self.people[i];
            {
                let conn = data.conn().unwrap();
                crate::specters::update(&conn, &data.profile_id, "expert", crate::specters::Patch { price_micro: Some(credits * C), everyone: Some(true), workspace: Some(workspace), ..Default::default() }).unwrap();
                crate::specters::set_on(&conn, "expert", true).unwrap();
            }
            let me = super::super::talk::Me::of(&self.state, data).unwrap();
            let wire = crate::specters::load(&data.conn().unwrap()).unwrap().to_wire(None);
            let _: () = super::super::client::Client::new().unwrap().signed(&super::super::client::Signer { id: &data.profile_id, key: &me.key }, reqwest::Method::PUT, &collective_protocol::api::paths::specters(&data.profile_id), Some(&wire)).await.unwrap();
        }

        async fn online(&self, i: usize) {
            let me = super::super::talk::Me::of(&self.state, &self.people[i]).unwrap();
            super::super::talk::inbox(&me).await.unwrap();
        }

        fn kick(&self, i: usize) {
            super::super::incoming::kick(self.app.handle(), Arc::clone(&self.people[i]));
        }

        fn kick_caller(&self) {
            super::super::outgoing::kick(self.app.handle(), Arc::clone(&self.caller));
            offers::kick(self.app.handle(), Arc::clone(&self.caller));
        }

        fn id(&self, i: usize) -> String {
            self.people[i].profile_id.clone()
        }

        fn close(&self, id: &str) {
            self.state.sign_in(id, PASSWORD, crate::commands::now_ms()).unwrap();
            self.state.lock_profile().unwrap();
            assert!(self.state.runtime(id).is_none(), "the profile's app is closed");
        }

        fn open(&self, id: &str) -> Arc<crate::user_data::UserData> {
            let data = enter(&self.state, id, PASSWORD, crate::commands::now_ms());
            let hub = self.state.tools_for(id).unwrap();
            hub.attach_test(self.app.handle().clone());
            hub.approvals().set_owner("");
            data
        }

        async fn reserved(&self) -> i64 {
            super::super::setup::balance(&self.state, &self.caller.vault, 0).await.unwrap().unwrap().0.reserved_micro
        }

        fn adding(&self, i: usize, credits: i64) -> Adding {
            Adding { peer: self.id(i), specters: vec!["expert".into()], names: vec!["Expert".into()], price_micro: credits * C }
        }

        async fn turn(&self, i: usize, marker: &str) -> turns::Sent {
            let mut found = None;
            settle(&format!("{marker} at person {i}"), || self.kick(i), || {
                found = turns::sent().into_iter().find(|s| s.text.contains(marker) && self.people[i].conn().unwrap().query_row("SELECT EXISTS (SELECT 1 FROM chat_sessions WHERE id = ?1)", [&s.session], |r| r.get::<_, bool>(0)).unwrap_or(false));
                found.is_some()
            })
            .await;
            let sent = found.unwrap();
            crate::specters::set_session_selection(&self.people[i].conn().unwrap(), &sent.session, Some(&["expert".to_string()])).unwrap();
            sent
        }

        async fn answer(&self, i: usize, sent: &turns::Sent, blocks: Vec<Value>) {
            let data = &self.people[i];
            data.conn().unwrap().execute("UPDATE chat_messages SET content = ?2 WHERE id = ?1", rusqlite::params![sent.reply, json!({ "blocks": blocks }).to_string()]).unwrap();
            let message = crate::chat::store::get_message(&data.conn().unwrap(), &sent.reply).unwrap().unwrap();
            super::super::incoming::after_turn(self.app.handle(), data, &message);
            let tracked = threads::tracked_by_chat(&data.conn().unwrap(), &sent.reply).unwrap().unwrap().id;
            settle("the reply to leave", || {}, || threads::tracked(&data.conn().unwrap(), &tracked).unwrap().is_some_and(|t| t.state == "answered")).await;
        }

        async fn say(&self, i: usize, marker: &str, reply: &str) -> turns::Sent {
            let sent = self.turn(i, marker).await;
            self.answer(i, &sent, vec![json!({ "type": "text", "text": reply })]).await;
            sent
        }

        async fn heard(&self, room: &rooms::Room, text: &str) {
            settle(&format!("the caller to hear {text}"), || self.kick_caller(), || rooms::said(&self.caller.conn().unwrap(), &room.id).unwrap().iter().any(|s| s.text == text)).await;
        }

        async fn ask(&self, room: &rooms::Room, to: &[String], text: &str, files: &[String]) -> Outcome {
            rooms::ask(&self.state, &self.caller, Asked { room, to, text, files, chat_message: None, voice: false, face: false }).await.unwrap()
        }

        async fn tool(&self, data: &Arc<crate::user_data::UserData>, session: &str, name: &str, args: Value) -> (bool, Value, String) {
            let hub = self.state.tools_for(&data.profile_id).unwrap();
            let r = hub.call(data, &Caller::Chat(session.to_string()), name, args).await;
            let text = r.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n");
            (r.is_error != Some(true), serde_json::from_str(&text[text.find('{').unwrap_or(0)..]).unwrap_or(Value::Null), text)
        }
    }

    fn said_of(sent: &turns::Sent) -> Vec<String> {
        sent.origin.as_ref().and_then(|o| o["room"]["said"].as_array().cloned()).unwrap_or_default().iter().filter_map(|l| l["text"].as_str().map(str::to_string)).collect()
    }

    fn sent_ok(outcome: Outcome) -> Vec<rooms::Went> {
        match outcome {
            Outcome::Sent(all) => all,
            Outcome::Refused(r) => panic!("refused: {r:?}"),
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    #[ignore = "needs a throwaway Obsidian Collective server with COLLECTIVE_DEV=1 (BLACKSHARD_TEST_COLLECTIVE_URL) and its Mailpit (BLACKSHARD_E2E_MAILPIT_URL); run with cargo test-live"]
    async fn live_rooms_round_trip() {
        let (Ok(server), Ok(_)) = (std::env::var("BLACKSHARD_TEST_COLLECTIVE_URL"), std::env::var("BLACKSHARD_E2E_MAILPIT_URL")) else {
            eprintln!("live_rooms_round_trip skipped: set BLACKSHARD_TEST_COLLECTIVE_URL and BLACKSHARD_E2E_MAILPIT_URL to a throwaway Collective server and its Mailpit");
            return;
        };
        assert!(!server.contains(":7900"), "the live room test never runs against the dev server on 7900");
        std::env::set_var(super::super::client::ENV, server.trim_end_matches('/'));
        let (_dir, state) = fresh("rooms-live");
        let mut models = Vec::new();
        let caller = member(&state, "Mert Moderatör", 1, &mut models).await;
        let mut people = Vec::new();
        for (n, name) in ["Ayşe Kaya", "Deniz Aksu", "Can Öztürk", "Tolga Erdem"].iter().enumerate() {
            people.push(member(&state, name, 10 + n as i64 * 3, &mut models).await);
        }
        let app = crate::collective::testkit::mock_app(state.clone());
        state.tools.attach_test(app.handle().clone());
        for data in std::iter::once(&caller).chain(people.iter()) {
            let hub = state.tools_for(&data.profile_id).unwrap();
            hub.attach_test(app.handle().clone());
            hub.approvals().set_owner("");
        }
        let mut w = Live { state, app, caller, people, _models: models };
        for i in 0..4 {
            w.price(i, 1, i == 0).await;
            w.online(i).await;
        }
        step("five engrams joined, four of them serve an Expert at 1 credit and their apps know rooms");

        let session = crate::chat::store::create_session(&w.caller.conn().unwrap(), "Oda", crate::commands::now_ms()).unwrap().id;
        let room = rooms::create(&w.caller.conn().unwrap(), &session, "h2a", crate::commands::now_ms()).unwrap();
        let three = [w.adding(0, 1), w.adding(1, 1), w.adding(2, 1)];
        let done = rooms::change(&w.state, &w.caller, &room, Change { add: &three, remove: &[] }).await.unwrap();
        assert!(matches!(done, Changed::Done(ref m) if m.len() == 3), "three people join after the server checked them");
        let (a, b, c, d) = (w.id(0), w.id(1), w.id(2), w.id(3));
        sent_ok(w.ask(&room, &[a.clone(), b.clone()], "Soru bir: ilk çeyrekte öncelik ne?", &[]).await);
        let to_a = w.say(0, "Soru bir", "Ayşe: ölçüm").await;
        let to_b = w.say(1, "Soru bir", "Deniz: profil").await;
        assert!(said_of(&to_a).is_empty() && said_of(&to_b).is_empty(), "the blind turn: nobody hears the others' answers to the same question");
        let room_a = &to_a.origin.as_ref().unwrap()["room"];
        assert_eq!(room_a["people"].as_array().unwrap().len(), 3);
        assert!(crate::chat::origin_note(to_a.origin.as_ref().unwrap()).contains("Can Öztürk"), "the clone is told who is in the room");
        w.heard(&room, "Ayşe: ölçüm").await;
        w.heard(&room, "Deniz: profil").await;
        step("a three-person room: one request, a blind first turn, both replies in the caller's room");

        sent_ok(w.ask(&room, &[a.clone(), c.clone()], "Soru iki: birbirinize ne dersiniz?", &[]).await);
        let second_a = w.say(0, "Soru iki", "Ayşe: Deniz'e kısmen katılıyorum").await;
        let second_c = w.say(2, "Soru iki", "Can: test").await;
        assert_eq!(said_of(&second_a), ["Deniz: profil"], "a hears b's answer with the next message, never its own");
        assert_eq!(said_of(&second_c), ["Soru bir: ilk çeyrekte öncelik ne?", "Ayşe: ölçüm", "Deniz: profil"], "c, written to for the first time, hears everything so far");
        w.heard(&room, "Can: test").await;
        step("transcripts arrive with the next message");

        w.price(1, 3, false).await;
        let refused = w.ask(&room, std::slice::from_ref(&b), "Fiyat sorusu", &[]).await;
        let Outcome::Refused(why) = refused else { panic!("a raised price refuses the message") };
        let shown = rooms::explained(&w.caller.conn().unwrap(), &why);
        assert_eq!((shown[0].reason.as_str(), shown[0].price_micro), ("price_changed", Some(3 * C)), "{shown:?}");
        assert!(shown[0].text.contains("Deniz Aksu"));
        rooms::change(&w.state, &w.caller, &room, Change { add: &[w.adding(1, 3)], remove: &[] }).await.unwrap();
        sent_ok(w.ask(&room, std::slice::from_ref(&b), "Fiyat sorusu", &[]).await);
        w.say(1, "Fiyat sorusu", "Deniz: yeni fiyatla buradayım").await;
        step("a price-change refusal names the person and the new price; accepting it lets the message go");

        let queued = sent_ok(w.ask(&room, std::slice::from_ref(&c), "Çevrimdışıyken", &[]).await);
        assert_eq!(threads::tracked(&w.caller.conn().unwrap(), &queued[0].id).unwrap().unwrap().state, "queued", "being offline is no refusal; the message waits");
        step("an offline participant's message waits in the queue");
        rooms::change(&w.state, &w.caller, &room, Change { add: &[], remove: std::slice::from_ref(&c) }).await.unwrap();
        settle("the waiting message to be refunded", || w.kick_caller(), || threads::tracked(&w.caller.conn().unwrap(), &queued[0].id).unwrap().is_some_and(|t| t.state == "cancelled")).await;
        sent_ok(w.ask(&room, std::slice::from_ref(&a), "c yokken söylenen", &[]).await);
        w.say(0, "c yokken söylenen", "Ayşe: c yokken").await;
        w.heard(&room, "Ayşe: c yokken").await;
        rooms::change(&w.state, &w.caller, &room, Change { add: &[w.adding(2, 1)], remove: &[] }).await.unwrap();
        let conversation = rooms::member(&w.caller.conn().unwrap(), &room.id, &c).unwrap().unwrap().conversation;
        sent_ok(w.ask(&room, std::slice::from_ref(&c), "Döndün mü?", &[]).await);
        let back = w.say(2, "Döndün mü?", "Can: döndüm").await;
        assert!(said_of(&back).iter().any(|t| t == "Ayşe: c yokken"), "what was said while c was away comes with the next message");
        assert_eq!(rooms::member(&w.caller.conn().unwrap(), &room.id, &c).unwrap().unwrap().conversation, conversation, "the same conversation goes on");
        step("removing someone refunds what waited for them; adding them back resumes the same conversation");

        crate::commands::talk::block(&w.state, &w.people[2], &d, true).await.unwrap();
        let refused = rooms::change(&w.state, &w.caller, &room, Change { add: &[w.adding(3, 1)], remove: &[] }).await.unwrap();
        let Changed::Refused(why) = refused else { panic!("two people with a block can't share a room") };
        let shown = rooms::explained(&w.caller.conn().unwrap(), &why);
        assert_eq!(shown.iter().map(|r| r.text.clone()).collect::<Vec<_>>(), ["Bu kişiler aynı odada olamaz"], "the refusal names nobody");
        assert!(shown[0].peer.is_none() && shown[0].name.is_none());
        step("a block refusal: the caller sees only that these people can't share a room");

        let offer_turn = {
            sent_ok(w.ask(&room, std::slice::from_ref(&a), "Test altyapısı için teklif verir misin?", &[]).await);
            w.turn(0, "Test altyapısı için").await
        };
        let (ok, made, said) = w.tool(&w.people[0], &offer_turn.session, "engram_offer_make", json!({ "spec": "## Kapsam\nTest altyapısı.", "price": 4, "delivery_hours": 2 })).await;
        assert!(ok, "the clone in the room makes an offer in its own conversation: {said}");
        let offer = made["offer_id"].as_str().unwrap().to_string();
        w.answer(0, &offer_turn, vec![json!({ "type": "tool", "id": format!("make-{offer}"), "name": "engram_offer_make", "input": {}, "status": "done", "result": made.to_string() }), json!({ "type": "text", "text": "Teklifim ekte." })]).await;
        settle("the caller to see the offer", || w.kick_caller(), || offers::get(&w.caller.conn().unwrap(), &offer).unwrap().is_some_and(|k| k.state == OfferState::Open && k.spec.is_some())).await;
        assert!(rooms::said(&w.caller.conn().unwrap(), &room.id).unwrap().iter().all(|s| !s.text.contains("Kapsam")), "the offer card never enters the room");
        offers::accept(w.app.handle(), &w.state, &w.caller, offers::Accepting { id: &offer, by: collective_protocol::conversations::SentBy::Human, chain: None }).await.unwrap();
        let work = w.turn(0, "Test altyapısı.").await;
        let file = crate::chat::attach(&w.people[0], &work.session, "altyapi.txt", "text/plain", b"fuzz + ci").unwrap().id;
        let promoted = crate::chat::prepare_turn(&w.people[0], &work.session, "", &[file], None).unwrap().0;
        let file = promoted["attachments"][0]["id"].as_str().unwrap().to_string();
        let (ok, _, said) = w.tool(&w.people[0], &work.session, "engram_offer_deliver", json!({ "message": "Teslim ediyorum.", "files": [file] })).await;
        assert!(ok, "the work is delivered: {said}");
        w.answer(0, &work, vec![json!({ "type": "text", "text": "Bitti." })]).await;
        settle("the delivery to reach the caller", || w.kick_caller(), || offers::get(&w.caller.conn().unwrap(), &offer).unwrap().is_some_and(|k| k.state == OfferState::Delivered)).await;
        let delivered = {
            let mut found = None;
            settle("the delivery message in the room chat", || w.kick_caller(), || {
                found = crate::chat::store::messages(&w.caller.conn().unwrap(), &session).unwrap().into_iter().find(|m| m.content.get("delivers").is_some());
                found.is_some()
            })
            .await;
            found.unwrap()
        };
        let line = rooms::said(&w.caller.conn().unwrap(), &room.id).unwrap().into_iter().find(|s| s.kind == rooms::DELIVERED).expect("the room holds one delivery line");
        assert!(line.files.is_empty() && !line.text.contains("Teslim ediyorum"), "only who delivered enters the room, never the delivery or its files");
        let files: Vec<String> = delivered.content["attachments"].as_array().unwrap().iter().filter_map(|a| a["id"].as_str().map(str::to_string)).collect();
        assert!(!files.is_empty(), "the delivery's files come to the caller");
        sent_ok(w.ask(&room, std::slice::from_ref(&b), "Ayşe'nin teslimine bak", &files).await);
        let shared = w.turn(1, "Ayşe'nin teslimine bak").await;
        assert!(!shared.files.is_empty(), "Odaya ekle: the delivery's files go on like any message's attachments, to whom the caller chooses");
        assert!(said_of(&shared).iter().any(|t| t.contains("Ayşe Kaya")) && said_of(&shared).iter().all(|t| !t.contains("Teslim ediyorum")), "the others only hear that it was delivered");
        w.answer(1, &shared, vec![json!({ "type": "text", "text": "Baktım." })]).await;
        step("an offer, its acceptance, the delivery to the caller alone and Odaya ekle");

        let chat = crate::chat::store::create_session(&w.caller.conn().unwrap(), "Panel", crate::commands::now_ms()).unwrap().id;
        let add: Vec<Value> = [0usize, 1].iter().map(|i| json!({ "id": w.id(*i), "specters": ["expert"], "price": if *i == 1 { 3 } else { 1 } })).collect();
        let (ok, opened, said) = w.tool(&w.caller, &chat, "engram_room_open", json!({ "add": add })).await;
        assert!(ok, "{said}");
        let agent_room = opened["room_id"].as_str().unwrap().to_string();
        w.state.tools_for(&w.caller.profile_id).unwrap().approvals().set_owner("");
        crate::collective::offers::set_pay_limit(&w.caller, 10 * C).unwrap();
        let (ok, asked, said) = w.tool(&w.caller, &chat, "engram_room_ask", json!({ "room_id": agent_room, "to": "all", "message": "Ajan sorusu: tek kelimeyle?" })).await;
        assert!(ok, "{said}");
        assert_eq!((asked["chat_id"].as_str(), asked["to"].as_array().map(Vec::len)), (Some(chat.as_str()), Some(2)));
        w.say(0, "Ajan sorusu", "Ölçüm.").await;
        w.say(1, "Ajan sorusu", "Profil.").await;
        settle("both replies as turns of their own in the agent's chat", || w.kick_caller(), || turns::sent().iter().filter(|s| s.session == chat && s.origin.as_ref().is_some_and(|o| o["kind"] == "collective_reply" && o["room"] == json!(agent_room))).count() == 2).await;
        step("an agent opens a room and asks it; the replies arrive as separate turns");

        let (me, ayse) = (w.caller.profile_id.clone(), a.clone());
        w.close(&ayse);
        sent_ok(w.ask(&room, std::slice::from_ref(&a), "Kapanıp açılınca", &[]).await);
        w.close(&me);
        w.people[0] = w.open(&ayse);
        let reopened = w.say(0, "Kapanıp açılınca", "Ayşe: yeniden açıldım").await;
        assert!(said_of(&reopened).iter().any(|t| t == "Baktım."), "what was said before the restart still comes with the next message");
        w.caller = w.open(&me);
        let conn = w.caller.conn().unwrap();
        assert_eq!(rooms::present(&conn, &room.id).unwrap().len(), 3, "the room and its people are kept across a restart");
        drop(conn);
        w.heard(&room, "Ayşe: yeniden açıldım").await;
        step("both apps closed and reopened mid-question: the waiting message reached Ayşe, her reply reached the reopened room");

        let before = w.reserved().await;
        let doomed = sent_ok(w.ask(&room, std::slice::from_ref(&b), "Silinmeden önce", &[]).await);
        assert!(w.reserved().await > before, "the price is held while the message waits");
        super::super::outgoing::forget_session(&w.state, &w.caller, &session).await.unwrap();
        crate::commands::chat::remove_session(&w.caller, &session).unwrap();
        let conn = w.caller.conn().unwrap();
        assert!(rooms::get(&conn, &room.id).unwrap().is_none() && rooms::members(&conn, &room.id).unwrap().is_empty() && rooms::said(&conn, &room.id).unwrap().is_empty(), "deleting the room's chat deletes the room, its people and what was said");
        drop(conn);
        settle("the waiting message to be cancelled", || w.kick_caller(), || threads::tracked(&w.caller.conn().unwrap(), &doomed[0].id).unwrap().is_some_and(|t| t.state == "cancelled")).await;
        let started = std::time::Instant::now();
        while w.reserved().await > before {
            assert!(started.elapsed() < std::time::Duration::from_secs(90), "the waiting message is refunded when the room is deleted");
            tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        }
        for _ in 0..6 {
            w.kick(1);
            tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        }
        assert!(!turns::sent().iter().any(|s| s.text.contains("Silinmeden önce")), "a deleted room's waiting message never reaches anyone");
        step("deleting the room cancels every conversation in it: the waiting message is refunded and never arrives");
        drop(w);
    }
}

