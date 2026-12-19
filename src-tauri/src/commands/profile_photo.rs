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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilePhotoCardDto {
    pub path: String,
    #[serde(flatten)]
    pub card: profile_photo::Card,
}

#[crate::command]
pub async fn profile_photo_card(state: State<'_, AppState>, profile_id: String) -> AppResult<Option<ProfilePhotoCardDto>> {
    if profile_id.is_empty() || !profile_id.chars().all(|c| c.is_ascii_hexdigit()) {
        return Ok(None);
    }
    let root = state.users_root.join(&profile_id);
    blocking(move || Ok(profile_photo::card(&root).map(|(path, card)| ProfilePhotoCardDto { path: path_string(&path), card }))).await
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

#[cfg(test)]
mod tests {
    use crate::media_harness::{png, Desk};
    use serde_json::{json, Value};

    mod integration {
        use super::*;

        #[test]
        fn a_profile_photo_is_saved_with_its_crop_and_quality_recropped_and_removed() {
            let desk = Desk::open("profile-photo");
            assert!(desk.call::<Option<Value>>("get_profile_photo", json!({})).unwrap().is_none());
            let crop = r#"{"x":0.1,"y":0.1,"width":0.5,"height":0.5}"#;
            assert_eq!(desk.upload::<Value>("save_profile_photo", png(800, 600), &[]).unwrap_err(), crate::t!("core.profile_photo.invalid_crop"));
            assert_eq!(desk.upload::<Value>("save_profile_photo", png(300, 300), &[("x-crop", crop)]).unwrap_err(), crate::t!("core.profile_photo.too_small", width = 300, height = 300, min = crate::profile_photo::MIN_EDGE));
            let saved: Value = desk.upload("save_profile_photo", png(800, 600), &[("x-crop", crop), ("x-quality", r#"{"brightness":0.5,"contrast":0.2,"sharpness":12}"#), ("x-source", "camera")]).unwrap();
            assert_eq!((saved["width"].as_u64(), saved["source"].as_str(), saved["quality"]["sharpness"].as_f64()), (Some(800), Some("camera"), Some(12.0)));
            let card: Option<Value> = desk.call("profile_photo_card", json!({ "profileId": desk.profile })).unwrap();
            assert_eq!(card.unwrap()["crop"], saved["crop"]);
            assert!(desk.call::<Option<Value>>("profile_photo_card", json!({ "profileId": "../other" })).unwrap().is_none(), "a crafted id cannot leave the users folder");
            assert!(desk.call::<Option<Value>>("profile_photo_card", json!({ "profileId": "" })).unwrap().is_none());
            let recropped: Value = desk.call("set_profile_photo_crop", json!({ "crop": { "x": 0.0, "y": 0.0, "width": 2.0, "height": 2.0 } })).unwrap();
            assert_eq!(recropped["crop"]["height"].as_f64(), Some(1.0), "a crop is kept square and inside the photo");
            assert!(desk.call::<Value>("set_profile_photo_crop", json!({ "crop": { "x": 0.0, "y": 0.0, "width": 0.0, "height": 1.0 } })).is_err());
            desk.call::<()>("delete_profile_photo", json!({})).unwrap();
            assert!(desk.call::<Option<Value>>("get_profile_photo", json!({})).unwrap().is_none());
            assert_eq!(desk.call::<Value>("set_profile_photo_crop", json!({ "crop": { "x": 0.0, "y": 0.0, "width": 1.0, "height": 1.0 } })).unwrap_err(), crate::t!("core.profile_photo.missing"));
        }
    }
}
