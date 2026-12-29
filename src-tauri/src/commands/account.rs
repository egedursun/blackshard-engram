use tauri::{AppHandle, State};
use zeroize::Zeroizing;

use super::common::{blocking, now_ms, validate_id};
use crate::error::{AppError, AppResult};
use crate::i18n;
use crate::memory;
use crate::profiles::{self, Profile};
use crate::state::AppState;

fn validate_profile_id(id: &str) -> AppResult<()> {
    validate_id(id, || crate::t!("core.commands.profile.invalid_id"))
}

#[crate::command]
pub async fn startup_status(startup: State<'_, crate::state::Startup>) -> AppResult<crate::state::Startup> {
    Ok(*startup.inner())
}

#[crate::command]
pub async fn list_profiles(state: State<'_, AppState>) -> AppResult<Vec<Profile>> {
    state.list_profiles()
}

#[crate::command]
pub async fn create_profile(state: State<'_, AppState>, name: String, birth_date: String, gender: String, password: String, language: String) -> AppResult<Profile> {
    let password = Zeroizing::new(password);
    let language = i18n::parse_or_default(&language);
    let gender = profiles::Gender::require(&gender)?;
    let state = state.inner().clone();
    blocking(move || state.create_profile(&name, &birth_date, gender, &password, language, now_ms())).await
}

#[crate::command]
pub async fn update_name(state: State<'_, AppState>, name: String) -> AppResult<Profile> {
    let profile_id = state.active_profile_id()?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))?;
    let state = state.inner().clone();
    blocking(move || {
        let registry = state.registry_conn()?;
        profiles::rename(&registry, &profile_id, &name)?;
        profiles::get(&registry, &profile_id)?.ok_or_else(|| AppError::Internal(crate::t!("core.commands.profile.unreadable")))
    })
    .await
}

#[crate::command]
pub async fn update_gender(state: State<'_, AppState>, gender: String) -> AppResult<Profile> {
    let gender = profiles::Gender::require(&gender)?;
    let profile_id = state.active_profile_id()?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))?;
    let state = state.inner().clone();
    blocking(move || {
        let registry = state.registry_conn()?;
        profiles::set_gender(&registry, &profile_id, gender)?;
        profiles::get(&registry, &profile_id)?.ok_or_else(|| AppError::Internal(crate::t!("core.commands.profile.unreadable")))
    })
    .await
}

#[crate::command]
pub async fn set_ui_language<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, language: String) -> AppResult<()> {
    if state.active_profile_id()?.is_none() {
        i18n::set(i18n::parse_or_default(&language));
        crate::tray::relabel(&app);
    }
    Ok(())
}

#[crate::command]
pub async fn set_profile_language<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, language: String) -> AppResult<Profile> {
    let language = i18n::Lang::parse(&language).ok_or_else(|| AppError::Validation(crate::t!("core.profile.unknown_language")))?;
    let state = state.inner().clone();
    let profile = blocking(move || state.set_profile_language(language)).await?;
    crate::tray::relabel(&app);
    Ok(profile)
}

#[crate::command]
pub async fn sign_in<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, profile_id: String, password: String) -> AppResult<Profile> {
    let password = Zeroizing::new(password);
    validate_profile_id(&profile_id)?;
    let state = state.inner().clone();
    let shared = state.clone();
    let profile = blocking(move || state.sign_in(&profile_id, &password, now_ms())).await?;
    after_sign_in(&app, &shared).await;
    Ok(profile)
}

pub(crate) async fn after_sign_in<R: tauri::Runtime>(app: &AppHandle<R>, shared: &AppState) {
    crate::tray::relabel(app);
    let _ = shared.serve.sync(shared).await;
    if let Ok(data) = shared.active_data() {
        crate::engrave::resume_pending(app, shared, data);
    }
    if let Ok(data) = shared.active_data() {
        if let Ok(conn) = data.conn() {
            let _ = crate::agent::retry_failed_hearing(&conn);
        }
    }
    crate::tools::listen::kick(app);
    if let Ok(data) = shared.active_data() {
        let state = shared.clone();
        tauri::async_runtime::spawn(async move {
            let _ = crate::collective::presence::push(&state, &data, false, false).await;
        });
    }
}

#[cfg(debug_assertions)]
const SIGNED_IN_EVENT: &str = "account://signed-in";

#[cfg(debug_assertions)]
pub fn dev_sign_in(app: AppHandle) {
    use tauri::Manager;
    crate::mobile::devtunnel::warm();
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(".dev-signin.json");
    let Ok(text) = std::fs::read_to_string(&path) else {
        eprintln!("dev sign-in: no {}", path.display());
        return;
    };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else { return };
    let field = |k: &str| value.get(k).and_then(serde_json::Value::as_str).map(str::to_string);
    let (Some(name), Some(password)) = (field("profile"), field("password")) else { return };
    let password = Zeroizing::new(password);
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>().inner().clone();
        if let Ok(list) = std::env::var("BLACKSHARD_DEV_ERASE") {
            let eraser = state.clone();
            let _ = blocking(move || {
                let profiles = eraser.list_profiles()?;
                for prefix in list.split(',').map(str::trim).filter(|p| p.len() >= 8) {
                    let found: Vec<_> = profiles.iter().filter(|p| p.id.starts_with(prefix)).collect();
                    match found.as_slice() {
                        [one] => match eraser.erase_profile(&one.id) {
                            Ok(()) => eprintln!("dev erase: removed {prefix}"),
                            Err(e) => eprintln!("dev erase: {prefix} failed: {e}"),
                        },
                        _ => eprintln!("dev erase: {prefix} matches {} profiles, skipped", found.len()),
                    }
                }
                Ok(())
            })
            .await;
        }
        let worker = state.clone();
        let signed = blocking(move || {
            let profile = worker.list_profiles()?.into_iter().find(|p| p.id == name || p.display_name.eq_ignore_ascii_case(&name)).ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))?;
            worker.sign_in(&profile.id, &password, now_ms())
        })
        .await;
        let profile = match signed {
            Ok(profile) => profile,
            Err(e) => {
                eprintln!("dev sign-in failed: {e}");
                return;
            }
        };
        after_sign_in(&app, &state).await;
        if let Ok(target) = std::env::var("BLACKSHARD_DEV_INVITE") {
            let (state, id, name) = (state.clone(), profile.id.clone(), profile.display_name.clone());
            let mode = if std::env::var("BLACKSHARD_DEV_INVITE_MODE").is_ok_and(|m| m == "managed") { crate::mobile::Mode::Managed } else { crate::mobile::Mode::Local };
            tauri::async_runtime::spawn(async move {
                loop {
                    if !crate::mobile::inviting(&id) {
                        match crate::mobile::invite(&state, &id, &name, mode).await {
                            Ok(invitation) => {
                                let _ = std::fs::write(&target, invitation.url);
                            }
                            Err(e) => eprintln!("dev invite failed: {e}"),
                        }
                    }
                    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
                }
            });
        }
        let shown = match value.get("also") {
            Some(also) => dev_sign_in_also(&app, &state, also).await.unwrap_or_else(|e| {
                eprintln!("dev sign-in of the second profile failed: {e}");
                profile
            }),
            None => profile,
        };
        crate::alerts::emit_desktop(&app, SIGNED_IN_EVENT, shown);
    });
}

#[cfg(debug_assertions)]
async fn dev_sign_in_also(app: &AppHandle, state: &AppState, also: &serde_json::Value) -> AppResult<Profile> {
    let field = |k: &str| also.get(k).and_then(serde_json::Value::as_str).map(str::to_string);
    let flag = |k: &str| also.get(k).and_then(serde_json::Value::as_bool).unwrap_or(false);
    let (Some(name), Some(password)) = (field("profile"), field("password")) else { return Err(AppError::Validation(crate::t!("core.profile.select_user"))) };
    let password = Zeroizing::new(password);
    let worker = state.clone();
    let create = flag("create");
    let profile = blocking(move || {
        let found = worker.list_profiles()?.into_iter().find(|p| p.display_name.eq_ignore_ascii_case(&name));
        let profile = match found {
            Some(profile) => profile,
            None if create => worker.create_profile(&name, "1990-01-01", profiles::Gender::Other, &password, i18n::Lang::Tr, now_ms())?,
            None => return Err(AppError::Validation(crate::t!("core.profile.select_user"))),
        };
        worker.sign_in(&profile.id, &password, now_ms())
    })
    .await?;
    if flag("serve") {
        let data = state.active_data()?;
        let saved = crate::serve::store::config_saved(&*data.conn()?)?;
        if !saved {
            let config = crate::serve::Config { enabled: true, ..state.serve.config_for(state, &data)? };
            crate::serve::store::save_config(&*data.conn()?, config)?;
        }
    }
    after_sign_in(app, state).await;
    eprintln!("dev sign-in: {} on screen, {} open", profile.id, state.open_runtimes().len());
    Ok(profile)
}

#[crate::command]
pub async fn change_password<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, current: String, next: String) -> AppResult<Profile> {
    let (current, next) = (Zeroizing::new(current), Zeroizing::new(next));
    let state = state.inner().clone();
    let shared = state.clone();
    let next_password = next.clone();
    let profile = blocking(move || state.change_password(&current, &next, now_ms())).await?;
    if let Some(runtime) = shared.runtime(&profile.id) {
        let _ = crate::collective::sync::push_password(&shared, &runtime.data.vault, &next_password).await;
    }
    let _ = shared.serve.sync(&shared).await;
    if let Ok(data) = shared.active_data() {
        crate::engrave::resume_pending(&app, &shared, data);
    }
    Ok(profile)
}

#[crate::command]
pub async fn sign_out(state: State<'_, AppState>) -> AppResult<()> {
    let state = state.inner().clone();
    blocking(move || state.sign_out()).await
}

#[crate::command]
pub async fn lock_profile(state: State<'_, AppState>) -> AppResult<()> {
    let state = state.inner().clone();
    let shared = state.clone();
    blocking(move || state.lock_profile()).await?;
    shared.serve.wait_locked(&shared).await;
    Ok(())
}

#[crate::command]
pub async fn quit_app(app: AppHandle) {
    crate::tray::request_quit(&app);
}

#[crate::command]
pub async fn quit_now(app: AppHandle) {
    crate::tray::quit_now(&app);
}

#[crate::command]
pub async fn delete_profile(state: State<'_, AppState>, profile_id: String, password: String) -> AppResult<()> {
    let password = Zeroizing::new(password);
    validate_profile_id(&profile_id)?;
    let state = state.inner().clone();
    blocking(move || state.delete_profile(&profile_id, &password, now_ms())).await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileRuntime {
    pub id: String,
    pub open: bool,
    pub unseen: u32,
    pub world_waiting: bool,
}

#[crate::command]
pub async fn profile_runtimes(state: State<'_, AppState>) -> AppResult<Vec<ProfileRuntime>> {
    Ok(state
        .list_profiles()?
        .into_iter()
        .map(|p| {
            let open = state.runtime(&p.id).is_some();
            ProfileRuntime { open, unseen: state.unseen(&p.id), world_waiting: !open && state.serve.world_waiting(&p.id), id: p.id }
        })
        .collect())
}

#[crate::command]
pub async fn active_profile(state: State<'_, AppState>) -> AppResult<Option<Profile>> {
    match state.active_profile_id()? {
        None => Ok(None),
        Some(id) => {
            let conn = state.registry_conn()?;
            profiles::get(&conn, &id)
        }
    }
}

#[crate::command]
pub async fn update_birth_date(state: State<'_, AppState>, date: String) -> AppResult<Profile> {
    memory::validate_birth_date(&date)?;
    let profile_id = state.active_profile_id()?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))?;
    let tenant = state.active_data()?;
    let state = state.inner().clone();
    let search = state.search.clone();
    let profile = blocking(move || {
        let memories = tenant.conn()?;
        memory::check_birth(&memories, &date)?;
        let registry = state.registry_conn()?;
        profiles::set_birth_date(&registry, &profile_id, &date)?;
        memory::refresh_ranges(&memories, &date)?;
        profiles::get(&registry, &profile_id)?.ok_or_else(|| AppError::Internal(crate::t!("core.commands.profile.unreadable")))
    })
    .await;
    search.poke();
    profile
}

#[cfg(test)]
mod tests {
    mod integration {
        use crate::testdir::{Ipc, Signed, PASSWORD};
        use serde_json::json;

        fn ipc(signed: &Signed) -> Ipc {
            use super::super::*;
            use tauri::Manager;
            let ipc = Ipc::new(
                &signed.state,
                tauri::generate_handler![
                    startup_status,
                    list_profiles,
                    create_profile,
                    update_gender,
                    update_name,
                    delete_profile,
                    sign_out,
                    lock_profile,
                    profile_runtimes,
                    active_profile,
                    set_ui_language,
                    set_profile_language,
                    sign_in,
                    change_password,
                    update_birth_date,
                    crate::commands::memories::memory_save_text,
                    crate::commands::memories::list_memories
                ],
            );
            ipc.app.manage(crate::state::Startup { newer_data: false });
            ipc
        }

        #[test]
        fn profiles_are_created_listed_and_deleted_only_with_their_own_password() {
            let signed = Signed::new("account");
            let ipc = ipc(&signed);
            assert_eq!(ipc.call("startup_status", json!({})).unwrap()["newerData"].as_bool(), Some(false));
            assert!(ipc.call("create_profile", json!({ "name": "Mert", "birthDate": "1990-01-01", "gender": "", "password": "mertin-sifresi-1", "language": "en" })).is_err(), "a gender is required");
            assert!(ipc.call("create_profile", json!({ "name": "Mert", "birthDate": "1990-01-01", "gender": "male", "password": "kisa", "language": "en" })).is_err());
            let mert = ipc.call("create_profile", json!({ "name": "Mert", "birthDate": "1990-01-01", "gender": "male", "password": "mertin-sifresi-1", "language": "xx" })).unwrap();
            assert_eq!((mert["language"].as_str(), mert["gender"].as_str()), (Some("tr"), Some("male")), "an unknown language falls back to the default");
            let mert_id = mert["id"].as_str().unwrap().to_string();
            let runtimes = ipc.call("profile_runtimes", json!({})).unwrap();
            let open: Vec<(String, bool)> = runtimes.as_array().unwrap().iter().map(|r| (r["id"].as_str().unwrap().to_string(), r["open"].as_bool().unwrap())).collect();
            assert!(open.contains(&(signed.id.clone(), true)) && open.contains(&(mert_id.clone(), false)));
            assert_eq!(ipc.call("active_profile", json!({})).unwrap()["id"].as_str(), Some(signed.id.as_str()));
            assert_eq!(ipc.call("update_gender", json!({ "gender": "other" })).unwrap()["gender"].as_str(), Some("other"));
            assert!(ipc.call("update_gender", json!({ "gender": "robot" })).is_err());
            assert!(ipc.call("update_name", json!({ "name": "MERT" })).is_err(), "another profile's name stays taken, whatever the case");
            assert!(ipc.call("update_name", json!({ "name": " " })).is_err());
            assert_eq!(ipc.call("update_name", json!({ "name": " Yeni Ad " })).unwrap()["displayName"].as_str(), Some("Yeni Ad"));
            assert!(ipc.call("list_profiles", json!({})).unwrap().as_array().unwrap().iter().any(|p| p["displayName"].as_str() == Some("Yeni Ad")));
            assert!(ipc.call("delete_profile", json!({ "profileId": mert_id, "password": PASSWORD })).is_err(), "another profile's password deletes nothing");
            assert!(ipc.call("delete_profile", json!({ "profileId": "../../x", "password": "mertin-sifresi-1" })).is_err());
            ipc.call("delete_profile", json!({ "profileId": mert_id, "password": "mertin-sifresi-1" })).unwrap();
            assert_eq!(ipc.call("list_profiles", json!({})).unwrap().as_array().unwrap().len(), 1);
            ipc.call("sign_out", json!({})).unwrap();
            assert!(ipc.call("active_profile", json!({})).unwrap().is_null());
            assert!(ipc.call("update_gender", json!({ "gender": "male" })).is_err(), "nothing changes without a profile on screen");
            assert!(ipc.call("update_name", json!({ "name": "Başka" })).is_err(), "nothing is renamed without a profile on screen");
            assert!(signed.state.runtime(&signed.id).is_some(), "signing out leaves the profile running");
            signed.state.sign_in(&signed.id, PASSWORD, 9).unwrap();
            ipc.call("lock_profile", json!({})).unwrap();
            assert!(signed.state.runtime(&signed.id).is_none(), "locking closes it");
            ipc.call("lock_profile", json!({})).unwrap();
        }

        #[test]
        fn signing_in_switching_and_changing_the_password_go_through_the_real_commands() {
            let _turn = crate::collective::testkit::turn_blocking();
            std::env::set_var(crate::collective::client::ENV, "http://127.0.0.1:9");
            let signed = Signed::new("account-sign-in");
            let ipc = ipc(&signed);
            let mert = signed.another("Mert", "mertin-sifresi-1");
            assert!(ipc.call("sign_in", json!({ "profileId": "../x", "password": "x" })).is_err());
            assert!(ipc.call("sign_in", json!({ "profileId": mert, "password": PASSWORD })).is_err(), "another profile's password never opens it");
            let shown = ipc.call("sign_in", json!({ "profileId": mert, "password": "mertin-sifresi-1" })).unwrap();
            assert_eq!(shown["displayName"].as_str(), Some("Mert"));
            assert_eq!(ipc.call("active_profile", json!({})).unwrap()["id"].as_str(), Some(mert.as_str()));
            assert!(signed.state.runtime(&signed.id).is_some(), "the previous profile keeps running");
            assert!(ipc.call("change_password", json!({ "current": "yanlis-sifre-1", "next": "yepyeni-sifre-2" })).is_err());
            let changed = ipc.call("change_password", json!({ "current": "mertin-sifresi-1", "next": "yepyeni-sifre-2" })).unwrap();
            assert_eq!(changed["passwordChangeRequired"].as_bool(), Some(false));
            ipc.call("sign_out", json!({})).unwrap();
            assert!(ipc.call("sign_in", json!({ "profileId": mert, "password": "mertin-sifresi-1" })).is_err(), "the old password is gone");
            ipc.call("sign_in", json!({ "profileId": mert, "password": "yepyeni-sifre-2" })).unwrap();
            ipc.call("set_ui_language", json!({ "language": "en" })).unwrap();
            assert_eq!(crate::i18n::interface(), crate::i18n::Lang::Tr, "a signed-in profile keeps its own language");
            assert!(ipc.call("set_profile_language", json!({ "language": "xx" })).is_err());
            assert_eq!(ipc.call("set_profile_language", json!({ "language": "en" })).unwrap()["language"].as_str(), Some("en"));
            assert_eq!(crate::i18n::interface(), crate::i18n::Lang::En);
            ipc.call("sign_out", json!({})).unwrap();
            ipc.call("set_ui_language", json!({ "language": "tr" })).unwrap();
            assert_eq!(crate::i18n::interface(), crate::i18n::Lang::Tr, "the lock screen follows the chosen language");
            assert!(ipc.call("set_profile_language", json!({ "language": "en" })).is_err());
        }

        #[test]
        fn a_new_birth_date_moves_age_dated_memories_and_cannot_pass_a_memory() {
            let signed = Signed::new("account-birth");
            let ipc = ipc(&signed);
            ipc.call("memory_save_text", json!({ "memoryId": "a".repeat(32), "when": "age:10", "text": "on yaşımda" })).unwrap();
            ipc.call("memory_save_text", json!({ "memoryId": "b".repeat(32), "when": "1985", "text": "beş yaşımda" })).unwrap();
            assert!(ipc.call("update_birth_date", json!({ "date": "1986-01-01" })).is_err(), "a memory would fall before the birth");
            assert!(ipc.call("update_birth_date", json!({ "date": "1899-12-31" })).is_err());
            assert!(ipc.call("update_birth_date", json!({ "date": "2999-01-01" })).is_err());
            assert!(ipc.call("update_birth_date", json!({ "date": "1980-02-30" })).is_err());
            let profile = ipc.call("update_birth_date", json!({ "date": "1975-06-15" })).unwrap();
            assert_eq!(profile["birthDate"].as_str(), Some("1975-06-15"));
            let memories = ipc.call("list_memories", json!({})).unwrap();
            let aged = memories.as_array().unwrap().iter().find(|m| m["when"] == "age:10").unwrap();
            assert_eq!((aged["dateFrom"].as_str(), aged["dateTo"].as_str()), (Some("1985-06-15"), Some("1986-06-14")), "an age moves with the birth date");
        }
    }
}
