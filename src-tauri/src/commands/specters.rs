use std::sync::Arc;

use base64::Engine;
use collective_protocol::api::{paths, PublicProfile, MAX_PROFILE_NAME_CHARS};
use reqwest::Method;
use serde::Serialize;
use tauri::{AppHandle, State};

use super::common::{blocking, now_ms};
use crate::collective::{self, client::{Client, Signer}};
use crate::error::{AppError, AppResult};
use crate::specters::{self, Book, Draft, Kind, Mode, Patch, Person};
use crate::state::AppState;
use crate::user_data::UserData;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpecterView {
    pub id: String,
    pub kind: Kind,
    pub name: Option<String>,
    pub fields: Vec<u16>,
    pub mode: Option<Mode>,
    pub on: bool,
    pub price_micro: i64,
    pub everyone: bool,
    pub people: Vec<Person>,
    pub workspace: bool,
    pub card: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpectersView {
    pub paused: bool,
    pub specters: Vec<SpecterView>,
    pub max_custom: usize,
    pub max_name_chars: usize,
    pub price_step_micro: i64,
    pub workspace_supported: bool,
}

fn view(conn: &rusqlite::Connection, book: Book) -> AppResult<SpectersView> {
    let specters = book
        .specters
        .into_iter()
        .map(|s| {
            Ok(SpecterView {
                card: crate::engrave::store::has_card(conn, &s)?,
                fields: s.fields(),
                id: s.id,
                kind: s.kind,
                name: s.name,
                mode: s.mode,
                on: s.on,
                price_micro: s.price_micro,
                everyone: s.everyone,
                people: s.people,
                workspace: s.workspace,
            })
        })
        .collect::<AppResult<Vec<_>>>()?;
    Ok(SpectersView {
        paused: book.paused,
        specters,
        max_custom: specters::MAX_CUSTOM,
        max_name_chars: MAX_PROFILE_NAME_CHARS,
        price_step_micro: specters::PRICE_STEP_MICRO,
        workspace_supported: specters::workspace_supported(),
    })
}

async fn change(app: &AppHandle, state: &AppState, tenant: Arc<UserData>, reindex: bool, edit: impl FnOnce(&rusqlite::Connection, &str) -> AppResult<Book> + Send + 'static) -> AppResult<SpectersView> {
    let inner = state.clone();
    let data = Arc::clone(&tenant);
    let result = blocking(move || {
        collective::presence::apply_off(&inner, &data)?;
        let conn = data.conn()?;
        let book = edit(&conn, &data.profile_id)?;
        view(&conn, book)
    })
    .await?;
    state.search.specters_changed(&tenant.profile_id);
    let _ = collective::presence::push(state, &tenant, true, false).await;
    if reindex {
        collective::request(app, &tenant.profile_id);
    }
    Ok(result)
}

#[tauri::command]
pub async fn specters_get(state: State<'_, AppState>) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    let inner = state.inner().clone();
    blocking(move || {
        collective::presence::apply_off(&inner, &tenant)?;
        let conn = tenant.conn()?;
        let book = specters::load(&conn)?;
        view(&conn, book)
    })
    .await
}

#[tauri::command]
pub async fn specters_create(app: AppHandle, state: State<'_, AppState>, name: String, fields: Vec<u16>, mode: Mode) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    change(&app, &state, tenant, false, move |conn, _| {
        specters::create(conn, Draft { name, fields, mode }, now_ms())?;
        specters::load(conn)
    })
    .await
}

#[tauri::command]
pub async fn specters_delete(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    change(&app, &state, tenant, true, move |conn, _| specters::delete(conn, &id)).await
}

#[tauri::command]
pub async fn specters_update(app: AppHandle, state: State<'_, AppState>, id: String, patch: Patch) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    change(&app, &state, tenant, false, move |conn, own| specters::update(conn, own, &id, patch)).await
}

#[tauri::command]
pub async fn specters_set_paused(app: AppHandle, state: State<'_, AppState>, paused: bool) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    change(&app, &state, tenant, false, move |conn, _| specters::set_paused(conn, paused)).await
}

#[tauri::command]
pub async fn specters_set_on(app: AppHandle, state: State<'_, AppState>, id: String, on: bool) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    if on {
        if !collective::load(&state, &tenant.profile_id).started {
            return Err(AppError::Validation(crate::t!("core.specters.needs_sync")));
        }
        if !crate::tagging::ready(&state.models_dir) {
            return Err(AppError::Validation(crate::t!("core.engrave.tagging_missing")));
        }
    }
    change(&app, &state, tenant, true, move |conn, _| {
        if on {
            let book = specters::load(conn)?;
            let specter = book.get(&id).ok_or_else(|| AppError::Validation(crate::t!("core.specters.unknown")))?;
            if !crate::engrave::store::has_card(conn, specter)? {
                return Err(AppError::Validation(crate::t!("core.specters.needs_card")));
            }
        }
        specters::set_on(conn, &id, on)
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileLookup {
    pub id: String,
    pub name: String,
    pub photo: Option<String>,
}

#[tauri::command]
pub async fn specters_lookup(state: State<'_, AppState>, id: String) -> AppResult<ProfileLookup> {
    let tenant = state.active_data()?;
    let id = id.trim().to_lowercase();
    if !crate::profiles::is_valid_id(&id) {
        return Err(AppError::Validation(crate::t!("core.specters.bad_person")));
    }
    if id == tenant.profile_id {
        return Err(AppError::Validation(crate::t!("core.specters.self_person")));
    }
    if !collective::load(&state, &tenant.profile_id).started {
        return Err(AppError::Validation(crate::t!("core.specters.needs_sync")));
    }
    let key = collective::sync::signing_key(&state, &tenant.vault)?;
    let signer = Signer { id: &tenant.profile_id, key: &key };
    let found: PublicProfile = match Client::new()?.signed::<(), _>(&signer, Method::GET, &paths::public_profile(&id), None).await {
        Err(collective::client::Fail::Api(body)) if body.code == collective_protocol::ErrorCode::UnknownId => return Err(AppError::Validation(crate::t!("core.specters.not_found"))),
        other => other?,
    };
    let photo = found.photo.and_then(|b| base64::engine::general_purpose::STANDARD.decode(b).ok()).map(|b| format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(b)));
    Ok(ProfileLookup { id: found.id, name: found.name, photo })
}

#[tauri::command]
pub async fn specters_hidden(state: State<'_, AppState>) -> AppResult<Vec<String>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let mut list: Vec<String> = specters::hidden(&*tenant.conn()?)?.into_iter().collect();
        list.sort();
        Ok(list)
    })
    .await
}

#[tauri::command]
pub async fn specters_set_hidden(state: State<'_, AppState>, record_key: String, hidden: bool) -> AppResult<Vec<String>> {
    let tenant = state.active_data()?;
    let data = Arc::clone(&tenant);
    let list = blocking(move || {
        let conn = data.conn()?;
        specters::set_hidden(&conn, &record_key, hidden)?;
        let mut list: Vec<String> = specters::hidden(&conn)?.into_iter().collect();
        list.sort();
        Ok(list)
    })
    .await?;
    state.search.poke();
    Ok(list)
}
