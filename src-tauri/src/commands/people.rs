use serde::{Deserialize, Serialize};
use tauri::{ipc::Request, State};

use super::common::{blocking, header, new_id, now_ms, poking, raw_body, remove_files_in, validate_id};
use super::photos::{store_photo, PhotoDto};
use crate::db;
use crate::error::{AppError, AppResult};
use crate::people::{self, PersonInput, PersonRow};
use crate::state::AppState;
use crate::user_data::UserData;

const MAX_VCARD_BYTES: usize = 64 * 1024 * 1024;

fn valid_person(id: &str) -> AppResult<()> {
    validate_id(id, || crate::t!("core.people.not_found"))
}

fn reload(conn: &rusqlite::Connection, id: &str) -> AppResult<PersonRow> {
    people::get(conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.people.not_found")))
}

#[crate::command]
pub async fn people_all(state: State<'_, AppState>) -> AppResult<Vec<PersonRow>> {
    let tenant = state.active_data()?;
    blocking(move || people::list(&*tenant.conn()?)).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeoplePage {
    pub items: Vec<PersonRow>,
    pub total: usize,
}

pub fn search(rows: Vec<PersonRow>, query: &str, offset: usize, limit: usize) -> PeoplePage {
    let fold = |s: &str| s.chars().map(crate::agent::fold).collect::<String>().to_lowercase();
    let words: Vec<String> = query.split_whitespace().map(fold).collect();
    let mut found: Vec<(String, PersonRow)> = rows
        .into_iter()
        .filter_map(|p| {
            let contacts = p.contacts.iter().flat_map(|c| [c.value.clone(), c.value.chars().filter(char::is_ascii_digit).collect()]).collect::<Vec<String>>().join(" ");
            let hay = fold(&[Some(p.name.as_str()), p.nickname.as_deref(), p.relation.as_deref(), p.organization.as_deref(), p.title.as_deref(), Some(contacts.as_str())].into_iter().flatten().collect::<Vec<_>>().join(" "));
            words.iter().all(|w| hay.contains(w.as_str())).then(|| (fold(&p.name), p))
        })
        .collect();
    found.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.id.cmp(&b.1.id)));
    let total = found.len();
    PeoplePage { items: found.into_iter().skip(offset).take(limit.clamp(1, 200)).map(|(_, p)| p).collect(), total }
}

#[crate::command]
pub async fn people_search(state: State<'_, AppState>, query: Option<String>, offset: Option<usize>, limit: Option<usize>) -> AppResult<PeoplePage> {
    let tenant = state.active_data()?;
    blocking(move || Ok(search(people::list(&*tenant.conn()?)?, query.as_deref().unwrap_or(""), offset.unwrap_or(0), limit.unwrap_or(50)))).await
}

#[crate::command]
pub async fn person_get(state: State<'_, AppState>, id: String) -> AppResult<Option<PersonRow>> {
    let tenant = state.active_data()?;
    blocking(move || people::get(&*tenant.conn()?, &id)).await
}

#[crate::command]
pub async fn person_create(state: State<'_, AppState>, person: PersonInput) -> AppResult<PersonRow> {
    poking(&state, async {
        let tenant = state.active_data()?;
        let person = people::clean(person)?;
        blocking(move || {
            let conn = tenant.conn()?;
            let id = people::create(&conn, &person, "manual", now_ms())?;
            reload(&conn, &id)
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn person_update(state: State<'_, AppState>, id: String, person: PersonInput) -> AppResult<PersonRow> {
    poking(&state, async {
        let tenant = state.active_data()?;
        valid_person(&id)?;
        let person = people::clean(person)?;
        blocking(move || {
            let conn = tenant.conn()?;
            people::update(&conn, &id, &person, now_ms())?;
            reload(&conn, &id)
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn person_delete(state: State<'_, AppState>, id: String) -> AppResult<()> {
    poking(&state, async {
        let tenant = state.active_data()?;
        valid_person(&id)?;
        blocking(move || delete_person(&tenant, &id)).await
    })
    .await
}

pub fn delete_person(tenant: &UserData, id: &str) -> AppResult<()> {
    let photos = {
        let conn = tenant.conn()?;
        let tx = conn.unchecked_transaction()?;
        let photos = db::delete_photos_for_owner(&tx, "person", id)?;
        people::delete(&tx, id)?;
        tx.commit()?;
        photos
    };
    remove_files_in(&tenant.photos_dir, photos);
    Ok(())
}

fn replace_photo(tenant: &UserData, id: &str, bytes: &[u8]) -> AppResult<PhotoDto> {
    let jpeg = crate::photo::normalize(bytes)?;
    let old = {
        let conn = tenant.conn()?;
        if !people::exists(&conn, id)? {
            return Err(AppError::Validation(crate::t!("core.people.not_found")));
        }
        db::list_photos(&conn)?.into_iter().filter(|p| p.owner_kind == "person" && p.owner_key == id).map(|p| p.id).collect::<Vec<_>>()
    };
    let stored = store_photo(tenant, &jpeg, |conn, file| {
        let tx = conn.unchecked_transaction()?;
        let mut removed = Vec::new();
        for photo in &old {
            removed.extend(db::delete_photo(&tx, photo)?);
        }
        let row = db::insert_photo(&tx, file, "person", id, crate::photo::MAX_PHOTOS_PER_PERSON, now_ms())?;
        tx.commit()?;
        remove_files_in(&tenant.photos_dir, removed);
        Ok(row)
    })?;
    Ok(stored)
}

#[crate::command]
pub async fn person_set_photo(state: State<'_, AppState>, request: Request<'_>) -> AppResult<PhotoDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        let id = header(&request, "x-person-id").ok_or_else(|| AppError::Validation(crate::t!("core.people.not_found")))?;
        valid_person(&id)?;
        let bytes = raw_body(&request, || crate::t!("core.commands.photo.raw_body"))?;
        if bytes.len() > crate::photo::MAX_PHOTO_BYTES {
            return Err(AppError::Validation(crate::t!("core.commands.photo.too_large")));
        }
        if !crate::photo::is_supported(&bytes) {
            return Err(AppError::Validation(crate::t!("core.commands.photo.unsupported")));
        }
        blocking(move || replace_photo(&tenant, &id, &bytes)).await
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Existing {
    pub id: String,
    pub name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub index: usize,
    pub person: PersonInput,
    pub thumbnail: Option<String>,
    pub existing: Option<Existing>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VcardPreview {
    pub token: String,
    pub candidates: Vec<Candidate>,
}

#[crate::command]
pub async fn vcard_read(state: State<'_, AppState>, request: Request<'_>) -> AppResult<VcardPreview> {
    let tenant = state.active_data()?;
    let bytes = raw_body(&request, || crate::t!("core.people.vcard_unreadable"))?;
    if bytes.len() > MAX_VCARD_BYTES {
        return Err(AppError::Validation(crate::t!("core.people.vcard_too_large")));
    }
    let inner = state.clone_inner();
    blocking(move || {
        let cards = crate::vcard::parse(&bytes);
        if cards.is_empty() {
            return Err(AppError::Validation(crate::t!("core.people.vcard_empty")));
        }
        let conn = tenant.conn()?;
        let index = people::contact_index(&conn)?;
        let names: std::collections::HashMap<String, String> = people::list(&conn)?.into_iter().map(|p| (p.id, p.name)).collect();
        let candidates = cards
            .iter()
            .enumerate()
            .map(|(i, card)| Candidate {
                index: i,
                person: card.person.clone(),
                thumbnail: card.photo.as_deref().and_then(|b| crate::photo::thumbnail_data_url(b, 96)),
                existing: people::find_existing(&index, &card.person).and_then(|id| names.get(&id).map(|name| Existing { id: id.clone(), name: name.clone() })),
            })
            .collect();
        let token = new_id();
        *crate::state::lock(&inner.vcard_import) = Some((token.clone(), tenant.profile_id.clone(), cards));
        Ok(VcardPreview { token, candidates })
    })
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pick {
    pub index: usize,
    pub merge_into: Option<String>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub created: usize,
    pub merged: usize,
    pub photos: usize,
    pub failed: usize,
}

pub fn import_cards(tenant: &UserData, cards: &[crate::vcard::Card], picks: &[Pick]) -> AppResult<ImportResult> {
    let mut result = ImportResult::default();
    let now = now_ms();
    let mut with_photo: std::collections::HashSet<String> = db::list_photos(&*tenant.conn()?)?.into_iter().filter(|p| p.owner_kind == "person").map(|p| p.owner_key).collect();
    let mut fresh: Vec<(String, String, String)> = Vec::new();
    let mut fresh_names: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    for pick in picks {
        let Some(card) = cards.get(pick.index) else { continue };
        let twin = pick.merge_into.is_none().then(|| people::find_existing(&fresh, &card.person)).flatten().filter(|id| fresh_names.get(id).is_some_and(|n| n.to_lowercase() == card.person.name.trim().to_lowercase()));
        let outcome = (|| -> AppResult<(String, bool)> {
            let conn = tenant.conn()?;
            match pick.merge_into.as_deref().or(twin.as_deref()) {
                Some(target) => {
                    valid_person(target)?;
                    people::fill_missing(&conn, target, &card.person, now)?;
                    Ok((target.to_string(), true))
                }
                None => Ok((people::create(&conn, &card.person, "vcard", now)?, false)),
            }
        })();
        let (id, merged) = match outcome {
            Ok(done) => done,
            Err(_) => {
                result.failed += 1;
                continue;
            }
        };
        if merged {
            result.merged += 1;
        } else {
            result.created += 1;
            fresh.extend(card.person.contacts.iter().filter(|c| c.kind != "address").map(|c| (id.clone(), c.kind.clone(), c.value.clone())));
            fresh_names.insert(id.clone(), card.person.name.trim().to_string());
        }
        let Some(photo) = card.photo.as_deref() else { continue };
        if !with_photo.contains(&id) && replace_photo(tenant, &id, photo).is_ok() {
            with_photo.insert(id);
            result.photos += 1;
        }
    }
    Ok(result)
}

#[crate::command]
pub async fn vcard_import(state: State<'_, AppState>, token: String, picks: Vec<Pick>) -> AppResult<ImportResult> {
    poking(&state, async {
        let tenant = state.active_data()?;
        let cards = {
            let mut slot = crate::state::lock(&state.vcard_import);
            match slot.take() {
                Some((t, profile, cards)) if t == token && profile == tenant.profile_id => cards,
                other => {
                    *slot = other;
                    return Err(AppError::Validation(crate::t!("core.people.vcard_expired")));
                }
            }
        };
        blocking(move || import_cards(&tenant, &cards, &picks))
        .await
    })
    .await
}

#[crate::command]
pub async fn vcard_discard(state: State<'_, AppState>, token: String) -> AppResult<()> {
    let profile = state.active_profile_id()?;
    let mut slot = crate::state::lock(&state.vcard_import);
    if slot.as_ref().is_some_and(|(t, owner, _)| *t == token && Some(owner) == profile.as_ref()) {
        *slot = None;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn person(i: usize, name: &str, relation: Option<&str>) -> PersonRow {
        PersonRow { id: format!("{i:032x}"), name: name.into(), nickname: None, relation: relation.map(str::to_string), title: None, organization: None, description: None, rol: None, yakinlik: None, source: "manual".into(), has_voice: false, dates: Vec::new(), contacts: Vec::new(), experiences: 0, last_talked: None, anecdotes: 0, created_at: 0, updated_at: 0 }
    }

    #[test]
    fn people_are_found_by_name_or_relationship_regardless_of_turkish_letters_in_pages() {
        let mut rows: Vec<PersonRow> = (0..10_000).map(|i| person(i, &format!("Kişi {i:05}"), None)).collect();
        rows.push(person(10_001, "Şükrü Çağlayan", Some("kuzenim")));
        rows.push(person(10_002, "Ayşe Öztürk", Some("komşum")));
        rows[3].contacts.push(crate::people::Contact { kind: "phone".into(), label: None, value: "+90 532 111 22 33".into() });
        let page = search(rows.clone(), "", 9_990, 50);
        assert_eq!((page.total, page.items.len()), (10_002, 12));
        assert_eq!(search(rows.clone(), "sukru caglayan", 0, 50).items[0].name, "Şükrü Çağlayan");
        assert_eq!(search(rows.clone(), "KUZEN", 0, 50).items[0].name, "Şükrü Çağlayan");
        assert_eq!(search(rows.clone(), "ayse komsum", 0, 50).total, 1);
        assert_eq!(search(rows.clone(), "kisi 0001", 0, 5).total, 11);
        assert_eq!(search(rows.clone(), "5321112233", 0, 5).items[0].name, "Kişi 00003");
        assert_eq!(search(rows, "yok böyle biri", 0, 5).total, 0);
    }

    mod integration {
        use super::*;

        #[test]
        fn imported_contact_photos_are_stored_once_and_readable() {
            let root = std::env::temp_dir().join(format!("bs-vcard-import-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let text = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ayşe\r\nTEL:+90 532 111 22 33\r\nPHOTO;ENCODING=b;TYPE=PNG:iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==\r\nEND:VCARD\r\n";
            let cards = crate::vcard::parse(text.as_bytes());
            let first = import_cards(&data, &cards, &[Pick { index: 0, merge_into: None }]).unwrap();
            assert_eq!((first.created, first.photos), (1, 1));
            let photos = || db::list_photos(&data.conn().unwrap()).unwrap().into_iter().filter(|p| p.owner_kind == "person").collect::<Vec<_>>();
            let stored = photos();
            assert_eq!(stored.len(), 1);
            assert!(image::load_from_memory(&std::fs::read(data.photos_dir.join(&stored[0].file_name)).unwrap()).is_ok());
            let again = import_cards(&data, &cards, &[Pick { index: 0, merge_into: Some(stored[0].owner_key.clone()) }]).unwrap();
            assert_eq!((again.merged, again.photos), (1, 0));
            assert_eq!(photos().len(), 1, "merging the same contact again must not add a second photo");
            let photo_file = data.photos_dir.join(&stored[0].file_name);
            delete_person(&data, &stored[0].owner_key).unwrap();
            assert!(photos().is_empty() && !photo_file.exists(), "deleting a person through the command removes them, their photo row and its file");
            assert!(delete_person(&data, &stored[0].owner_key).is_err(), "deleting twice reports the missing person");
            delete_person(&data, &stored[0].owner_key).ok();
            assert!(data.conn().unwrap().execute_batch("BEGIN; COMMIT;").is_ok(), "a failed delete leaves no transaction open");
            let twice = crate::vcard::parse("BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Cem\r\nTEL:0555 444 33 22\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Cem\r\nTEL:+90 555 444 33 22\r\nEMAIL:cem@example.com\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Elif\r\nTEL:0555 444 33 22\r\nEND:VCARD\r\n".as_bytes());
            let picks: Vec<Pick> = (0..3).map(|index| Pick { index, merge_into: None }).collect();
            let done = import_cards(&data, &twice, &picks).unwrap();
            assert_eq!((done.created, done.merged), (2, 1), "the same contact twice in one file is one person; someone else sharing the landline is not");
            let cem = people::list(&data.conn().unwrap()).unwrap().into_iter().find(|p| p.name == "Cem").unwrap();
            assert!(cem.contacts.iter().any(|c| c.value == "cem@example.com"));
            drop(data);
            let _ = std::fs::remove_dir_all(&root);
        }

        #[test]
        fn the_startup_sweep_keeps_every_recording_that_is_still_in_use() {
            let root = std::env::temp_dir().join(format!("bs-sweep-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            data.conn()
                .unwrap()
                .execute_batch(&format!(
                    "INSERT INTO memories (id, date_spec, date_from, date_to, audio_file, created_at, updated_at) VALUES ('{m}', '2001', '2001-01-01', '2001-12-31', 'memory.wav', 1, 1);
                 INSERT INTO anecdotes (id, date_spec, date_from, date_to, audio_file, created_at, updated_at) VALUES ('{a}', '1990', '1990-01-01', '1990-12-31', 'anecdote.wav', 1, 1);",
                    m = "a".repeat(32),
                    a = "b".repeat(32)
                ))
                .unwrap();
            for name in ["memory.wav", "anecdote.wav", "orphan.wav"] {
                std::fs::write(data.recordings_dir.join(name), b"RIFF").unwrap();
            }
            data.sweep_orphan_recordings().unwrap();
            assert!(data.recordings_dir.join("memory.wav").exists() && data.recordings_dir.join("anecdote.wav").exists(), "an anecdote's recording survives a restart");
            assert!(!data.recordings_dir.join("orphan.wav").exists());
            drop(data);
            let _ = std::fs::remove_dir_all(&root);
        }

        #[test]
        fn people_are_kept_and_imported_only_inside_their_own_profile() {
            use crate::testdir::{png, Ipc, Signed};
            use serde_json::json;
            let signed = Signed::new("people-ipc");
            let other = signed.another("Mert", "mertin-sifresi-1");
            let ipc = Ipc::new(&signed.state, tauri::generate_handler![people_all, person_create, person_update, person_delete, person_set_photo, vcard_read, vcard_import, vcard_discard]);
            assert!(ipc.call("person_create", json!({ "person": { "name": "   " } })).is_err());
            let made = ipc.call("person_create", json!({ "person": { "name": "  Ayşe   Yılmaz ", "relation": "kardeş", "contacts": [{ "kind": "phone", "value": "+90 532 111 22 33" }] } })).unwrap();
            let ayse = made["id"].as_str().unwrap().to_string();
            assert_eq!((made["name"].as_str(), made["source"].as_str()), (Some("Ayşe Yılmaz"), Some("manual")));
            let updated = ipc.call("person_update", json!({ "id": ayse, "person": { "name": "Ayşe", "description": "ablam", "contacts": [{ "kind": "phone", "value": "+90 532 111 22 33" }] } })).unwrap();
            assert_eq!((updated["name"].as_str(), updated["description"].as_str()), (Some("Ayşe"), Some("ablam")));
            assert!(ipc.call("person_update", json!({ "id": "f".repeat(32), "person": { "name": "Yok" } })).is_err());
            let first = ipc.raw("person_set_photo", png(64, 64), &[("x-person-id", &ayse)]).unwrap();
            let second = ipc.raw("person_set_photo", png(32, 32), &[("x-person-id", &ayse)]).unwrap();
            assert!(!std::path::Path::new(first["path"].as_str().unwrap()).exists() && std::path::Path::new(second["path"].as_str().unwrap()).exists(), "a new photo replaces the old one");
            assert!(ipc.raw("person_set_photo", png(8, 8), &[("x-person-id", &"f".repeat(32))]).is_err());
            assert!(ipc.raw("person_set_photo", b"nope".to_vec(), &[("x-person-id", &ayse)]).is_err());
            assert!(ipc.raw("vcard_read", b"BEGIN:VCARD\r\nEND:VCARD\r\n".to_vec(), &[]).is_err(), "a file without contacts");
            let card = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ayşe K\r\nTEL:0532 111 22 33\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Cem\r\nEND:VCARD\r\n";
            let preview = ipc.raw("vcard_read", card.as_bytes().to_vec(), &[]).unwrap();
            assert_eq!(preview["candidates"][0]["existing"]["id"].as_str(), Some(ayse.as_str()), "a known phone number points at the person already there");
            let token = preview["token"].as_str().unwrap().to_string();
            signed.state.open_in_background(&other, "mertin-sifresi-1", 10).unwrap();
            assert!(ipc.call_as(&other, "vcard_import", json!({ "token": token, "picks": [{ "index": 1 }] })).is_err(), "another profile cannot use this profile's pending import");
            ipc.call_as(&other, "vcard_discard", json!({ "token": token })).unwrap();
            let done = ipc.call("vcard_import", json!({ "token": token, "picks": [{ "index": 0, "mergeInto": ayse }, { "index": 1 }, { "index": 7 }] })).unwrap();
            assert_eq!((done["merged"].as_u64(), done["created"].as_u64()), (Some(1), Some(1)));
            assert!(ipc.call("vcard_import", json!({ "token": token, "picks": [] })).is_err(), "a token is used once");
            assert_eq!(ipc.call("people_all", json!({})).unwrap().as_array().unwrap().len(), 2);
            assert!(ipc.call_as(&other, "people_all", json!({})).unwrap().as_array().unwrap().is_empty(), "Mert sees none of Elif's people");
            let again = ipc.raw("vcard_read", card.as_bytes().to_vec(), &[]).unwrap();
            ipc.call("vcard_discard", json!({ "token": again["token"] })).unwrap();
            assert!(ipc.call("vcard_import", json!({ "token": again["token"], "picks": [] })).is_err(), "a discarded import is gone");
            ipc.call("person_delete", json!({ "id": ayse })).unwrap();
            assert!(!std::path::Path::new(second["path"].as_str().unwrap()).exists());
            assert!(ipc.call("person_delete", json!({ "id": "x" })).is_err());
        }
    }
}
