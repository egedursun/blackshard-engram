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
pub async fn set_ui_language(app: AppHandle, state: State<'_, AppState>, language: String) -> AppResult<()> {
    if state.active_profile_id()?.is_none() {
        i18n::set(i18n::parse_or_default(&language));
        crate::tray::relabel(&app);
    }
    Ok(())
}

#[crate::command]
pub async fn set_profile_language(app: AppHandle, state: State<'_, AppState>, language: String) -> AppResult<Profile> {
    let language = i18n::Lang::parse(&language).ok_or_else(|| AppError::Validation(crate::t!("core.profile.unknown_language")))?;
    let state = state.inner().clone();
    let profile = blocking(move || state.set_profile_language(language)).await?;
    crate::tray::relabel(&app);
    Ok(profile)
}

#[crate::command]
pub async fn sign_in(app: AppHandle, state: State<'_, AppState>, profile_id: String, password: String) -> AppResult<Profile> {
    let password = Zeroizing::new(password);
    validate_profile_id(&profile_id)?;
    let state = state.inner().clone();
    let shared = state.clone();
    let profile = blocking(move || state.sign_in(&profile_id, &password, now_ms())).await?;
    after_sign_in(&app, &shared).await;
    Ok(profile)
}

pub(crate) async fn after_sign_in(app: &AppHandle, shared: &AppState) {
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
pub async fn change_password(app: AppHandle, state: State<'_, AppState>, current: String, next: String) -> AppResult<Profile> {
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
    blocking(move || state.lock_profile()).await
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
}

#[crate::command]
pub async fn profile_runtimes(state: State<'_, AppState>) -> AppResult<Vec<ProfileRuntime>> {
    Ok(state.list_profiles()?.into_iter().map(|p| ProfileRuntime { open: state.runtime(&p.id).is_some(), unseen: state.unseen(&p.id), id: p.id }).collect())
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
