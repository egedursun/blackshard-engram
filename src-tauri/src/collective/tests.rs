use std::fs;
use std::sync::Arc;

use crate::state::AppState;

fn quiet() -> super::sync::Report {
    Arc::new(|_, _, _| {})
}

fn fresh(tag: &str) -> (std::path::PathBuf, AppState) {
    let dir = std::env::temp_dir().join(format!("bs-collective-{tag}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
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

fn e2e(tag: &str) -> (std::path::PathBuf, AppState) {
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
    let (dir, state) = e2e("e2e");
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
    let _ = fs::remove_dir_all(&dir);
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
    let (dir, state) = e2e("lineage");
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
    let _ = fs::remove_dir_all(&dir);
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
    let (dir, state) = e2e("talk");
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
    let _ = fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs the Collective server and Mailpit from blackshard-obsidian-collective; run with --ignored"]
async fn files_travel_both_ways_and_land_in_the_callers_memory() {
    use collective_protocol::api::{SpecterSetting, SpecterSettings};
    use collective_protocol::conversations::Happened;
    let (dir, state) = e2e("files");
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
    let _ = fs::remove_dir_all(dir);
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
    let (dir, state) = e2e("earnings");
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
    let _ = fs::remove_dir_all(dir);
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
        let (dir, state) = fresh("archive-people");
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
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn every_model_call_in_a_callers_conversation_counts_toward_that_caller() {
        use super::super::threads::{self, Thread};
        let (dir, state) = fresh("token-count");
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
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_callers_jobs_go_with_their_conversation_their_access_a_block_or_a_new_profile() {
        use super::super::threads::{self, Thread};
        use rusqlite::params;
        let (dir, state) = fresh("caller-jobs");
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
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn every_turn_in_an_incoming_chat_runs_as_its_specters_and_spends_from_one_chain() {
        use super::super::threads::{self, NewTracked, Thread};
        use serde_json::json;
        let (dir, state) = fresh("chain");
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
        let _ = fs::remove_dir_all(dir);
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

        let (dir, state) = fresh("budget");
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
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_caller_never_sees_the_owners_own_tasks_or_triggers() {
        use rusqlite::params;
        let (dir, state) = fresh("owner-jobs");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "sahip-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "sahip-sifresi-1", 2);
        let conn = data.conn().unwrap();
        let caller = "a1".repeat(16);
        for (peer, name) in [(None, "benim işim"), (Some(caller.as_str()), "arayanın işi")] {
            let key = peer.map(crate::agent::speaker_key);
            conn.execute("INSERT INTO agent_triggers (id, name, kind, spec, prompt, token, speaker, speaker_key, created_at, updated_at) VALUES (?1, ?2, 'cron', '{}', 'yap', ?3, ?4, ?5, 1, 1)", params![crate::chat::store::new_id(), name, crate::chat::store::new_id(), peer, key]).unwrap();
        }
        let as_caller = crate::agent::Viewer { session: None, speaker: Some(caller.clone()), present: true, replies: true, works: true, specters: Some(vec!["expert".into()]) };
        let owner = crate::agent::Viewer { session: None, speaker: None, present: true, replies: true, works: true, specters: None };
        let names = |viewer: &crate::agent::Viewer| crate::agent::triggers::list(&conn, Some(viewer)).unwrap().into_iter().map(|t| t.name).collect::<Vec<_>>();
        assert_eq!(names(&as_caller), vec!["arayanın işi".to_string()], "the owner's own triggers never reach a caller's turn");
        assert!(names(&owner).contains(&"benim işim".to_string()));
        drop(conn);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_caller_never_reaches_the_owners_own_pieces_or_a_specter_that_stopped_serving() {
        use crate::agent::{artifacts, Author, Source};
        let (dir, state) = fresh("owner-pieces");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "parca-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "parca-sifresi-1", 2);
        let conn = data.conn().unwrap();
        let (caller, stranger) = ("a1".repeat(16), "b2".repeat(16));
        let piece = |speaker: Option<&str>| artifacts::create(&conn, &Author { source: Source::Chat, session: None, speaker: speaker.map(str::to_string) }, &artifacts::NewArtifact { kind: "document", language: None, title: "Not", content: "gizli" }, None, 3).unwrap().id;
        let (owners, callers) = (piece(None), piece(Some(&caller)));
        let as_caller = crate::agent::Viewer { session: None, speaker: Some(caller.clone()), present: true, replies: true, works: true, specters: Some(vec!["expert".into()]) };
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
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_received_letter_is_checked_against_its_sender_and_kept_as_proof() {
        use super::super::letters::{FileHead, Letter, Seal};
        use collective_protocol::letters::{FileDigest, LetterProof};
        let (dir, state) = fresh("letters");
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
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn every_collective_contact_becomes_an_owner_only_memory_with_its_id_and_what_you_talked_about() {
        use super::super::threads::{self, Thread};
        let (dir, state) = fresh("contacts");
        let profile = state.create_profile("Ege", "1990-01-01", crate::profiles::Gender::Other, "kisi-sifresi-1", crate::i18n::Lang::Tr, 1).unwrap();
        let data = enter(&state, &profile.id, "kisi-sifresi-1", 2);
        let conn = data.conn().unwrap();
        let (deniz, ayse, stranger) = ("a1".repeat(16), "b2".repeat(16), "c3".repeat(16));
        threads::remember(&conn, &deniz, "Deniz Kaya", None, 3).unwrap();
        threads::remember(&conn, &ayse, "Ayşe Demir", None, 3).unwrap();
        threads::remember(&conn, &stranger, "Yabancı", None, 3).unwrap();
        let asked = crate::chat::store::create_session(&conn, "Derleyici sorusu", 3).unwrap().id;
        threads::add_thread(&conn, &Thread { direction: "out".into(), peer: deniz.clone(), conversation: "d4".repeat(16), kind: "a2a".into(), session_id: asked.clone(), specters: vec!["expert".into()], created_at: 4 }).unwrap();
        conn.execute("INSERT INTO agent_memory (id, kind, session_id, source, content, created_at, updated_at) VALUES (?1, 'summary', ?2, 'auto', 'Döngü vektörleştirme için LLVM kaynakları konuşuldu.', 5, 5)", rusqlite::params![crate::chat::store::new_id(), asked]).unwrap();
        let theirs = crate::chat::store::create_session(&conn, "Ayşe Demir", 3).unwrap().id;
        threads::add_thread(&conn, &Thread { direction: "in".into(), peer: ayse.clone(), conversation: "e5".repeat(16), kind: "in".into(), session_id: theirs.clone(), specters: vec!["bond".into()], created_at: 6 }).unwrap();
        conn.execute("INSERT INTO agent_memory (id, kind, session_id, speaker, speaker_key, source, content, created_at, updated_at) VALUES (?1, 'summary', ?2, ?3, ?4, 'auto', 'Ayşe seramik sırrını anlattı.', 7, 7)", rusqlite::params![crate::chat::store::new_id(), theirs, ayse, crate::agent::speaker_key(&ayse)]).unwrap();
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
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_contact_sent_over_the_api_reads_as_what_was_asked_when_the_reply_comes() {
        let (dir, state) = fresh("remote-contact");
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
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn someone_the_agent_talked_with_stays_in_outgoing_after_being_unsaved() {
        use super::super::threads::{self, Thread};
        let (dir, state) = fresh("outgoing-history");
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
        let _ = std::fs::remove_dir_all(dir);
    }
}
