use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use super::common::{blocking, new_id, now_ms, path_string, poking, validate_id};
use super::photos::{ensure_owner, store_photo, validate_owner, PhotoDto};
use crate::db::{self, MediaRow};
use crate::error::{AppError, AppResult};
use crate::media;
use crate::photo;
use crate::state::AppState;
use crate::user_data::UserData;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaDto {
    pub id: String,
    pub kind: String,
    pub owner_kind: String,
    pub owner_key: String,
    pub path: String,
    pub original_name: String,
    pub mime: String,
    pub byte_size: i64,
    pub caption: Option<String>,
    pub position: i64,
    pub taken_on: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

fn dto(row: MediaRow, dir: &Path) -> MediaDto {
    MediaDto {
        path: path_string(&dir.join(&row.file_name)),
        id: row.id,
        kind: row.kind,
        owner_kind: row.owner_kind,
        owner_key: row.owner_key,
        original_name: row.original_name,
        mime: row.mime,
        byte_size: row.byte_size,
        caption: row.caption,
        position: row.position,
        taken_on: row.taken_on,
        created_at: row.created_at,
        updated_at: row.updated_at,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rejected {
    pub name: String,
    pub reason: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Added {
    pub photos: Vec<PhotoDto>,
    pub media: Vec<MediaDto>,
    pub rejected: Vec<Rejected>,
}

fn filters(images: bool, only: Option<&str>) -> Vec<(String, Vec<&'static str>)> {
    match only {
        Some("video") => return vec![(crate::t!("core.media.filter_video"), media::VIDEO_EXTENSIONS.to_vec())],
        Some(_) => return vec![(crate::t!("core.media.filter_audio"), media::AUDIO_EXTENSIONS.to_vec())],
        None => {}
    }
    let mut all: Vec<&'static str> = Vec::new();
    if images {
        all.extend(media::IMAGE_EXTENSIONS);
    }
    all.extend(media::VIDEO_EXTENSIONS);
    all.extend(media::AUDIO_EXTENSIONS);
    let mut out = vec![(crate::t!("core.media.filter_all"), all)];
    if images {
        out.push((crate::t!("core.media.filter_images"), media::IMAGE_EXTENSIONS.to_vec()));
    }
    out.push((crate::t!("core.media.filter_video"), media::VIDEO_EXTENSIONS.to_vec()));
    out.push((crate::t!("core.media.filter_audio"), media::AUDIO_EXTENSIONS.to_vec()));
    out
}

async fn pick<R: tauri::Runtime>(app: AppHandle<R>, images: bool, only: Option<&str>) -> AppResult<Vec<PathBuf>> {
    use tauri_plugin_dialog::DialogExt;
    let filters = filters(images, only);
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = app.dialog().file().set_title(crate::t!("core.media.pick_title"));
        for (name, extensions) in &filters {
            dialog = dialog.add_filter(name, extensions);
        }
        dialog.blocking_pick_files()
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(picked.unwrap_or_default().into_iter().filter_map(|f| f.into_path().ok()).collect())
}

fn add_image(tenant: &UserData, path: &Path, owner_kind: &str, owner_key: &str) -> AppResult<PhotoDto> {
    let size = std::fs::metadata(path).map_err(|_| AppError::Validation(crate::t!("core.media.unreadable_source")))?.len();
    if size as usize > photo::MAX_PHOTO_BYTES {
        return Err(AppError::Validation(crate::t!("core.commands.photo.too_large")));
    }
    let bytes = std::fs::read(path).map_err(|_| AppError::Validation(crate::t!("core.media.unreadable_source")))?;
    if !photo::is_supported(&bytes) {
        return Err(AppError::Validation(crate::t!("core.commands.photo.unsupported")));
    }
    let jpeg = photo::normalize(&bytes)?;
    store_photo(tenant, &jpeg, |conn, file| db::insert_photo(conn, file, owner_kind, owner_key, photo::max_photos(owner_kind), now_ms()))
}

pub fn add_files(tenant: &UserData, paths: &[PathBuf], owner_kind: &str, owner_key: &str) -> Added {
    let mut out = Added::default();
    for path in paths {
        let name = media::display_name(path);
        let result = if media::is_image(path) {
            add_image(tenant, path, owner_kind, owner_key).map(|p| out.photos.push(p))
        } else {
            media::import(tenant, path, owner_kind, owner_key, None, None, now_ms()).map(|m| out.media.push(dto(m, &tenant.media_dir)))
        };
        if let Err(err) = result {
            out.rejected.push(Rejected { name, reason: err.to_string() });
        }
    }
    out
}

#[crate::command]
pub async fn media_list(state: State<'_, AppState>) -> AppResult<Vec<MediaDto>> {
    let tenant = state.active_data()?;
    blocking(move || Ok(db::list_media(&*tenant.conn()?)?.into_iter().map(|row| dto(row, &tenant.media_dir)).collect())).await
}

#[crate::command]
pub async fn attachments_add<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, owner_kind: String, owner_key: String) -> AppResult<Added> {
    validate_owner(&owner_kind, &owner_key)?;
    let tenant = state.active_data()?;
    let (check_tenant, kind, key) = (tenant.clone(), owner_kind.clone(), owner_key.clone());
    blocking(move || ensure_owner(&check_tenant, &kind, &key)).await?;
    let paths = pick(app, true, None).await?;
    if paths.is_empty() {
        return Ok(Added::default());
    }
    poking(&state, async { blocking(move || Ok(add_files(&tenant, &paths, &owner_kind, &owner_key))).await }).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub index: usize,
    pub name: String,
    pub kind: Option<String>,
    pub byte_size: u64,
    pub error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Picked {
    pub token: String,
    pub candidates: Vec<Candidate>,
}

#[crate::command]
pub async fn media_pick<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, kind: String) -> AppResult<Option<Picked>> {
    if kind != "video" && kind != "audio" {
        return Err(AppError::Validation(crate::t!("core.media.unsupported")));
    }
    state.active_data()?;
    let paths = pick(app, false, Some(&kind)).await?;
    Ok(offer(&state, &kind, paths))
}

#[crate::command]
pub async fn media_pick_paths(state: State<'_, AppState>, kind: String, paths: Vec<String>) -> AppResult<Option<Picked>> {
    if kind != "video" && kind != "audio" {
        return Err(AppError::Validation(crate::t!("core.media.unsupported")));
    }
    state.active_data()?;
    Ok(offer(&state, &kind, paths.into_iter().map(PathBuf::from).collect()))
}

fn offer(state: &AppState, kind: &str, paths: Vec<PathBuf>) -> Option<Picked> {
    if paths.is_empty() {
        return None;
    }
    let candidates = paths
        .iter()
        .enumerate()
        .map(|(index, path)| {
            let checked = media::check_file(path).and_then(|(found, size)| {
                if found == kind {
                    Ok((found, size))
                } else {
                    Err(AppError::Validation(if kind == "video" { crate::t!("core.media.not_video") } else { crate::t!("core.media.not_audio") }))
                }
            });
            Candidate {
                index,
                name: media::display_name(path),
                kind: checked.as_ref().ok().map(|(kind, _)| kind.to_string()),
                byte_size: checked.as_ref().map(|(_, size)| *size).unwrap_or(0),
                error: checked.err().map(|e| e.to_string()),
            }
        })
        .collect();
    let token = new_id();
    *crate::state::lock(&state.media_pick) = Some((token.clone(), paths));
    Some(Picked { token, candidates })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StandaloneItem {
    pub index: usize,
    pub caption: Option<String>,
    pub taken_on: Option<String>,
}

#[crate::command]
pub async fn media_add_standalone(state: State<'_, AppState>, token: String, items: Vec<StandaloneItem>) -> AppResult<Added> {
    let mut checked = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for item in items {
        if seen.insert(item.index) {
            checked.push((item.index, photo::normalize_caption(item.caption)?, photo::validate_taken_on(item.taken_on)?));
        }
    }
    let paths = {
        let mut slot = crate::state::lock(&state.media_pick);
        match slot.as_ref() {
            Some((t, paths)) if *t == token && checked.iter().all(|(index, _, _)| *index < paths.len()) => {}
            _ => return Err(AppError::Validation(crate::t!("core.media.pick_expired"))),
        }
        slot.take().map(|(_, paths)| paths).unwrap_or_default()
    };
    let prepared: Vec<_> = checked.into_iter().map(|(index, caption, taken_on)| (paths[index].clone(), caption, taken_on)).collect();
    let tenant = state.active_data()?;
    poking(&state, async {
        blocking(move || {
            let mut out = Added::default();
            for (path, caption, taken_on) in prepared {
                match media::import(&tenant, &path, "standalone", "", caption.as_deref(), taken_on.as_deref(), now_ms()) {
                    Ok(row) => out.media.push(dto(row, &tenant.media_dir)),
                    Err(err) => out.rejected.push(Rejected { name: media::display_name(&path), reason: err.to_string() }),
                }
            }
            Ok(out)
        })
        .await
    })
    .await
}

fn valid_media(id: &str) -> AppResult<()> {
    validate_id(id, || crate::t!("core.media.not_found"))
}

#[crate::command]
pub async fn media_update_caption(state: State<'_, AppState>, media_id: String, caption: Option<String>) -> AppResult<MediaDto> {
    valid_media(&media_id)?;
    let caption = photo::normalize_caption(caption)?;
    let tenant = state.active_data()?;
    blocking(move || {
        let row = db::update_media_caption(&*tenant.conn()?, &media_id, caption.as_deref(), now_ms())?.ok_or_else(|| AppError::Validation(crate::t!("core.media.not_found")))?;
        Ok(dto(row, &tenant.media_dir))
    })
    .await
}

#[crate::command]
pub async fn media_update_date(state: State<'_, AppState>, media_id: String, taken_on: Option<String>) -> AppResult<MediaDto> {
    valid_media(&media_id)?;
    let taken_on = photo::validate_taken_on(taken_on)?;
    let tenant = state.active_data()?;
    blocking(move || {
        let row = db::update_media_date(&*tenant.conn()?, &media_id, taken_on.as_deref(), now_ms())?.ok_or_else(|| AppError::Validation(crate::t!("core.media.not_found")))?;
        Ok(dto(row, &tenant.media_dir))
    })
    .await
}

#[crate::command]
pub async fn media_delete(state: State<'_, AppState>, media_id: String) -> AppResult<()> {
    valid_media(&media_id)?;
    let tenant = state.active_data()?;
    poking(&state, async {
        blocking(move || {
            let file = db::delete_media(&*tenant.conn()?, &media_id)?;
            media::remove_files(&tenant, file);
            Ok(())
        })
        .await
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;

        #[test]
        fn one_pick_sorts_photos_and_recordings_and_reports_what_it_could_not_keep() {
            let root = std::env::temp_dir().join(format!("bs-attach-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let id = "c".repeat(32);
            let when = crate::memory::resolve("2015", Some("1988-11-17")).unwrap();
            crate::memory::set_manual_text(&data.conn().unwrap(), crate::memory::Book::Memories, &id, &when, "Bir gün", 2, 1).unwrap();
            let png = {
                let image = image::RgbImage::from_pixel(64, 48, image::Rgb([200, 120, 90]));
                let mut out = std::io::Cursor::new(Vec::new());
                image.write_to(&mut out, image::ImageFormat::Png).unwrap();
                out.into_inner()
            };
            let files = [("foto.png", png), ("sarki.mp3", b"mp3".to_vec()), ("klip.mp4", b"mp4".to_vec()), ("liste.txt", b"x".to_vec()), ("bozuk.jpg", b"not an image".to_vec())];
            let paths: Vec<PathBuf> = files
                .iter()
                .map(|(name, bytes)| {
                    let path = root.join(name);
                    std::fs::write(&path, bytes).unwrap();
                    path
                })
                .collect();
            let added = add_files(&data, &paths, "memory", &id);
            assert_eq!(added.photos.len(), 1);
            assert_eq!(added.media.iter().map(|m| m.kind.as_str()).collect::<Vec<_>>(), vec!["audio", "video"]);
            assert_eq!(added.rejected.iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), vec!["liste.txt", "bozuk.jpg"]);
            assert!(db::list_photos(&data.conn().unwrap()).unwrap().iter().all(|p| p.owner_kind == "memory"));
            drop(data);
            let _ = std::fs::remove_dir_all(&root);
        }
    }
}

#[cfg(test)]
mod command_tests {
    use crate::media_harness::{seams_for, Desk, TempDir};
    use serde_json::{json, Value};

    mod integration {
        use super::*;

        #[test]
        fn picked_recordings_are_checked_then_kept_with_their_caption_and_date() {
            let desk = Desk::open("media-cmds");
            let dir = TempDir::new("media-src");
            for (name, body) in [("talk.mp3", b"mp3".as_slice()), ("clip.mp4", b"mp4"), ("notes.txt", b"x")] {
                std::fs::write(dir.join(name), body).unwrap();
            }
            assert_eq!(desk.call::<Value>("media_pick_paths", json!({ "kind": "photo", "paths": [] })).unwrap_err(), crate::t!("core.media.unsupported"));
            assert!(desk.call::<Option<Value>>("media_pick_paths", json!({ "kind": "audio", "paths": [] })).unwrap().is_none());
            let picked: Value = desk.call("media_pick_paths", json!({ "kind": "audio", "paths": [dir.join("talk.mp3"), dir.join("clip.mp4"), dir.join("notes.txt"), dir.join("gone.mp3")] })).unwrap();
            let candidates = picked["candidates"].as_array().unwrap();
            assert_eq!(candidates[0]["kind"], "audio");
            assert_eq!(candidates[0]["byteSize"], 3);
            assert_eq!(candidates[1]["error"], crate::t!("core.media.not_audio"));
            assert!(candidates[2]["error"].is_string() && candidates[3]["error"].is_string());
            let token = picked["token"].as_str().unwrap().to_string();
            assert_eq!(desk.call::<Value>("media_add_standalone", json!({ "token": "wrong", "items": [{ "index": 0 }] })).unwrap_err(), crate::t!("core.media.pick_expired"));
            assert_eq!(desk.call::<Value>("media_add_standalone", json!({ "token": token, "items": [{ "index": 9 }] })).unwrap_err(), crate::t!("core.media.pick_expired"));
            let added: Value = desk.call("media_add_standalone", json!({ "token": token, "items": [{ "index": 0, "caption": "  Grandpa talking  ", "takenOn": "1998-07-01" }, { "index": 0 }, { "index": 2 }] })).unwrap();
            assert_eq!(added["media"].as_array().unwrap().len(), 1);
            assert_eq!(added["rejected"][0]["name"], "notes.txt");
            let kept = &added["media"][0];
            assert_eq!((kept["caption"].as_str(), kept["takenOn"].as_str(), kept["ownerKind"].as_str()), (Some("Grandpa talking"), Some("1998-07-01"), Some("standalone")));
            assert_eq!(desk.call::<Value>("media_add_standalone", json!({ "token": token, "items": [{ "index": 0 }] })).unwrap_err(), crate::t!("core.media.pick_expired"), "a pick is used once");
            let id = kept["id"].as_str().unwrap().to_string();
            let captioned: Value = desk.call("media_update_caption", json!({ "mediaId": id, "caption": null })).unwrap();
            assert!(captioned["caption"].is_null());
            let dated: Value = desk.call("media_update_date", json!({ "mediaId": id, "takenOn": "2001-02-03" })).unwrap();
            assert_eq!(dated["takenOn"], "2001-02-03");
            assert_eq!(desk.call::<Value>("media_update_caption", json!({ "mediaId": "../x", "caption": "a" })).unwrap_err(), crate::t!("core.media.not_found"));
            assert_eq!(desk.call::<Value>("media_update_date", json!({ "mediaId": "0123456789abcdef0123456789abcdef", "takenOn": null })).unwrap_err(), crate::t!("core.media.not_found"));
            assert_eq!(desk.call::<Vec<Value>>("media_list", json!({})).unwrap().len(), 1);
            desk.call::<()>("media_delete", json!({ "mediaId": id })).unwrap();
            assert!(desk.call::<Vec<Value>>("media_list", json!({})).unwrap().is_empty());
            assert!(std::fs::read_dir(&desk.data().media_dir).unwrap().next().is_none(), "the copied file is removed with its row");
        }

        #[test]
        fn a_full_disk_refuses_the_import_and_leaves_nothing_behind() {
            let desk = Desk::open("media-full");
            let resources = TempDir::new("media-res");
            let seams = seams_for(resources.path(), None, None);
            seams.update(|s| s.free_space = Some(Some(10)));
            let dir = TempDir::new("media-src");
            std::fs::write(dir.join("talk.mp3"), b"mp3").unwrap();
            let picked: Value = desk.call("media_pick_paths", json!({ "kind": "audio", "paths": [dir.join("talk.mp3")] })).unwrap();
            let added: Value = desk.call("media_add_standalone", json!({ "token": picked["token"], "items": [{ "index": 0 }] })).unwrap();
            assert_eq!(added["rejected"][0]["reason"], crate::t!("core.media.no_space"));
            assert!(std::fs::read_dir(&desk.data().media_dir).unwrap().next().is_none());
        }
    }
}
