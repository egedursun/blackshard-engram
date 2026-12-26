use std::path::{Path, PathBuf};

use tauri::{AppHandle, State};
use zeroize::Zeroizing;

use super::common::{blocking, now_ms, path_string};
use crate::engram::{self, Estimate, Preview, Progress, SwitchedOff, EXTENSION};
use crate::error::{AppError, AppResult};
use crate::profiles::Profile;
use crate::state::AppState;

const MAX_SUGGESTED_CHARS: usize = 120;

fn invalid_path() -> AppError {
    AppError::Validation(crate::t!("core.engram.invalid_path"))
}

fn export_target(path: &str) -> AppResult<PathBuf> {
    let path = PathBuf::from(path);
    let named = path.extension().and_then(|e| e.to_str()) == Some(EXTENSION) && path.file_stem().is_some_and(|s| !s.is_empty());
    let parent_ok = path.parent().is_some_and(Path::is_dir);
    if !path.is_absolute() || !named || !parent_ok || path.is_dir() {
        return Err(invalid_path());
    }
    Ok(path)
}

fn engram_file(path: &str) -> AppResult<PathBuf> {
    let path = PathBuf::from(path);
    if !path.is_absolute() || !path.is_file() {
        return Err(invalid_path());
    }
    Ok(path)
}

fn emitter<R: tauri::Runtime>(app: AppHandle<R>) -> impl Fn(Progress) {
    move |p: Progress| {
        crate::alerts::emit_global(&app, engram::PROGRESS_EVENT, p);
    }
}

#[crate::command]
pub async fn engram_estimate(state: State<'_, AppState>) -> AppResult<Estimate> {
    let data = state.active_data()?;
    let root = state.users_root.join(&data.profile_id);
    blocking(move || engram::estimate(&data, &root)).await
}

#[crate::command]
pub async fn engram_pick_save(app: AppHandle, suggested: String) -> AppResult<Option<String>> {
    let stem: String = suggested.chars().filter(|c| !c.is_control() && !matches!(c, '/' | '\\' | ':')).take(MAX_SUGGESTED_CHARS).collect();
    let name = format!("{}.{EXTENSION}", stem.trim());
    let picked = crate::commands::save_target(&app, name, Some(("BlackShard engram".into(), vec![EXTENSION]))).await?;
    Ok(picked.map(|mut p| {
        if p.extension().and_then(|e| e.to_str()) != Some(EXTENSION) {
            p.set_extension(EXTENSION);
        }
        path_string(&p)
    }))
}

#[crate::command]
pub async fn engram_pick_open(app: AppHandle) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    blocking(move || {
        let picked = app.dialog().file().add_filter("BlackShard engram", &[EXTENSION]).blocking_pick_file();
        Ok(picked.and_then(|p| p.into_path().ok()).map(|p| path_string(&p)))
    })
    .await
}

#[crate::command]
pub async fn engram_export<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, path: String, password: String, file_password: String, include_after: Option<bool>) -> AppResult<()> {
    let (password, file_password) = (Zeroizing::new(password), Zeroizing::new(file_password));
    let target = export_target(&path)?;
    let state = state.inner().clone();
    blocking(move || engram::export_with(&state, &target, &password, &file_password, include_after.unwrap_or(false), &emitter(app))).await
}

#[crate::command]
pub async fn engram_inspect(path: String, password: String) -> AppResult<Preview> {
    let password = Zeroizing::new(password);
    let source = engram_file(&path)?;
    blocking(move || engram::inspect(&source, &password)).await
}

#[crate::command]
pub async fn engram_import<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, path: String, password: String) -> AppResult<Profile> {
    let password = Zeroizing::new(password);
    let source = engram_file(&path)?;
    let state = state.inner().clone();
    blocking(move || engram::import(&state, &source, &password, &emitter(app))).await
}

#[crate::command]
pub async fn engram_verify(state: State<'_, AppState>, password: String, file_password: String) -> AppResult<()> {
    let (password, file_password) = (Zeroizing::new(password), Zeroizing::new(file_password));
    engram::validate_file_password(&file_password)?;
    let state = state.inner().clone();
    blocking(move || {
        let id = state.active_profile_id()?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))?;
        state.unlock(&id, &password, now_ms()).map(|_| ())
    })
    .await
}

#[crate::command]
pub async fn engram_cancel() {
    engram::cancel();
}

#[crate::command]
pub async fn engram_reveal(app: AppHandle, path: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let path = PathBuf::from(path);
    if !path.is_absolute() || !path.exists() {
        return Err(invalid_path());
    }
    app.opener().reveal_item_in_dir(&path).map_err(|e| AppError::Internal(e.to_string()))
}

#[crate::command]
pub async fn engram_switched_off(state: State<'_, AppState>) -> AppResult<Option<SwitchedOff>> {
    let data = state.active_data()?;
    let conn = data.conn()?;
    let raw = crate::db::get_setting(&conn, engram::SWITCHED_OFF)?;
    Ok(raw.and_then(|r| serde_json::from_str(&r).ok()))
}

#[crate::command]
pub async fn engram_switched_off_seen(state: State<'_, AppState>) -> AppResult<()> {
    let data = state.active_data()?;
    let conn = data.conn()?;
    crate::db::delete_setting(&conn, engram::SWITCHED_OFF)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn export_targets_must_be_absolute_named_engrams_in_an_existing_folder() {
        let dir = crate::testdir::TempDir::new("engram-target");
        let good = dir.join("Elif.blackshard");
        assert_eq!(export_target(good.to_str().unwrap()).unwrap(), good);
        for bad in [dir.join("Elif.zip"), dir.join(".blackshard"), dir.join("missing").join("Elif.blackshard"), PathBuf::from("Elif.blackshard")] {
            assert!(export_target(bad.to_str().unwrap()).is_err(), "{}", bad.display());
        }
        std::fs::create_dir_all(dir.join("folder.blackshard")).unwrap();
        assert!(export_target(dir.join("folder.blackshard").to_str().unwrap()).is_err(), "a folder is never overwritten");
        assert!(engram_file(good.to_str().unwrap()).is_err(), "only an existing file can be opened");
        assert!(engram_file("relative.blackshard").is_err());
    }

    mod integration {
        use crate::testdir::{Ipc, Signed, PASSWORD};
        use serde_json::json;

        #[test]
        fn an_engram_leaves_through_the_ipc_and_comes_back_as_a_new_profile() {
            let _serial = crate::state::lock(&crate::engram::tests::SERIAL);
            let signed = Signed::new("engram-ipc");
            let ipc = Ipc::new(
                &signed.state,
                tauri::generate_handler![
                    super::super::engram_estimate,
                    super::super::engram_export,
                    super::super::engram_inspect,
                    super::super::engram_import,
                    super::super::engram_verify,
                    super::super::engram_cancel,
                    super::super::engram_switched_off,
                    super::super::engram_switched_off_seen,
                    crate::commands::answers::save_answer_text,
                    crate::commands::answers::list_answers,
                    crate::commands::account::list_profiles
                ],
            );
            ipc.call("save_answer_text", json!({ "questionId": "C01-001", "text": "Adım Elif." })).unwrap();
            let estimate = ipc.call("engram_estimate", json!({})).unwrap();
            assert!(estimate["bytes"].as_u64().unwrap() > 0 && estimate["lastExport"].is_null());
            let file_password = "dosya-sifresi-9";
            assert!(ipc.call("engram_verify", json!({ "password": "yanlis-sifre-1", "filePassword": file_password })).is_err());
            assert!(ipc.call("engram_verify", json!({ "password": PASSWORD, "filePassword": crate::vault::LEGACY_PASSWORD })).is_err(), "the public temporary password never seals a file");
            ipc.call("engram_verify", json!({ "password": PASSWORD, "filePassword": file_password })).unwrap();
            let target = signed.dir.join("Elif.blackshard");
            assert!(ipc.call("engram_export", json!({ "path": target, "password": "yanlis-sifre-1", "filePassword": file_password })).is_err());
            assert!(!target.exists(), "a refused export writes nothing");
            ipc.call("engram_export", json!({ "path": target, "password": PASSWORD, "filePassword": file_password })).unwrap();
            assert!(target.is_file() && !target.with_extension("blackshard.partial").exists());
            assert!(ipc.call("engram_estimate", json!({})).unwrap()["lastExport"].is_i64());
            assert!(ipc.call("engram_inspect", json!({ "path": target, "password": PASSWORD })).is_err(), "the file has its own password");
            let preview = ipc.call("engram_inspect", json!({ "path": target, "password": file_password })).unwrap();
            assert_eq!((preview["name"].as_str(), preview["stats"]["answers"].as_i64()), (Some("Elif"), Some(1)));
            ipc.call("engram_cancel", json!({})).unwrap();
            let copy = ipc.call("engram_import", json!({ "path": target, "password": file_password })).unwrap();
            let copy_id = copy["id"].as_str().unwrap().to_string();
            assert_ne!(copy_id, signed.id);
            assert_eq!(copy["displayName"].as_str(), Some("Elif (2)"), "the copy gets a free name");
            assert_eq!(ipc.call("list_profiles", json!({})).unwrap().as_array().unwrap().len(), 2);
            signed.state.open_in_background(&copy_id, file_password, 50).unwrap();
            let answers = ipc.call_as(&copy_id, "list_answers", json!({})).unwrap();
            assert_eq!(answers[0]["rawText"].as_str(), Some("Adım Elif."), "the copy carries the data");
            {
                let data = signed.state.runtime(&copy_id).unwrap().data.clone();
                crate::db::set_setting(&data.conn().unwrap(), crate::engram::SWITCHED_OFF, r#"{"triggers":2}"#).unwrap();
            }
            assert_eq!(ipc.call_as(&copy_id, "engram_switched_off", json!({})).unwrap()["triggers"].as_u64(), Some(2));
            assert!(ipc.call("engram_switched_off", json!({})).unwrap().is_null(), "the original profile has nothing switched off");
            ipc.call_as(&copy_id, "engram_switched_off_seen", json!({})).unwrap();
            assert!(ipc.call_as(&copy_id, "engram_switched_off", json!({})).unwrap().is_null());
            assert!(ipc.call("engram_import", json!({ "path": signed.dir.join("none.blackshard"), "password": file_password })).is_err());
            std::fs::write(signed.dir.join("junk.blackshard"), b"BSENGRAM but not really").unwrap();
            assert!(ipc.call("engram_inspect", json!({ "path": signed.dir.join("junk.blackshard"), "password": file_password })).is_err());
        }
    }
}
