use serde::Serialize;
use tauri::{ipc::Request, State};

use super::common::{blocking, header, now_ms, path_string, raw_body};
use crate::error::{AppError, AppResult};
use crate::profile_photo::{self, Crop, Meta, Quality};
use crate::state::AppState;
use crate::user_data::UserData;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilePhotoDto {
    pub path: String,
    #[serde(flatten)]
    pub meta: Meta,
}

fn dto(tenant: &UserData, meta: Meta) -> ProfilePhotoDto {
    ProfilePhotoDto { path: path_string(&profile_photo::path(tenant)), meta }
}

async fn announce(state: &AppState, tenant: &std::sync::Arc<UserData>) {
    let _ = crate::collective::presence::push(state, tenant, false, true).await;
}

fn json_header<T: serde::de::DeserializeOwned>(request: &Request<'_>, name: &str) -> Option<T> {
    header(request, name).and_then(|raw| serde_json::from_str(&raw).ok())
}

#[crate::command]
pub async fn get_profile_photo(state: State<'_, AppState>) -> AppResult<Option<ProfilePhotoDto>> {
    let tenant = state.active_data()?;
    blocking(move || Ok(profile_photo::get(&tenant)?.map(|meta| dto(&tenant, meta)))).await
}

#[crate::command]
pub async fn save_profile_photo(state: State<'_, AppState>, request: Request<'_>) -> AppResult<ProfilePhotoDto> {
    let tenant = state.active_data()?;
    let crop: Crop = json_header(&request, "x-crop").ok_or_else(|| AppError::Validation(crate::t!("core.profile_photo.invalid_crop")))?;
    let quality: Option<Quality> = json_header(&request, "x-quality");
    let source = header(&request, "x-source");
    let bytes = raw_body(&request, || crate::t!("core.commands.photo.raw_body"))?;
    let data = std::sync::Arc::clone(&tenant);
    let saved = blocking(move || {
        let meta = profile_photo::save(&data, &bytes, crop, quality, source.as_deref(), now_ms())?;
        Ok(dto(&data, meta))
    })
    .await?;
    announce(&state, &tenant).await;
    Ok(saved)
}

#[crate::command]
pub async fn set_profile_photo_crop(state: State<'_, AppState>, crop: Crop) -> AppResult<ProfilePhotoDto> {
    let tenant = state.active_data()?;
    let data = std::sync::Arc::clone(&tenant);
    let saved = blocking(move || {
        let meta = profile_photo::set_crop(&data, crop, now_ms())?;
        Ok(dto(&data, meta))
    })
    .await?;
    announce(&state, &tenant).await;
    Ok(saved)
}

#[crate::command]
pub async fn delete_profile_photo(state: State<'_, AppState>) -> AppResult<()> {
    let tenant = state.active_data()?;
    let data = std::sync::Arc::clone(&tenant);
    blocking(move || profile_photo::remove(&data)).await?;
    announce(&state, &tenant).await;
    Ok(())
}
