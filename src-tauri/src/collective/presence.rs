use base64::Engine;
use collective_protocol::api::{paths, ProfileCard};
use reqwest::Method;

use super::client::{Client, Result, Signer};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub fn apply_off(state: &AppState, data: &UserData) -> AppResult<bool> {
    let mut local = super::load(state, &data.profile_id);
    if !local.specters_off {
        return Ok(false);
    }
    let any = crate::specters::turn_all_off(&*data.conn()?)?;
    local.specters_off = false;
    super::save(state, &data.profile_id, &local)?;
    Ok(any)
}

fn card(state: &AppState, data: &UserData) -> AppResult<ProfileCard> {
    let profile = crate::profiles::get(&*state.registry_conn()?, &data.profile_id)?.ok_or_else(|| AppError::Internal("profile missing".into()))?;
    let photo = crate::profile_photo::avatar_jpeg(data).ok().flatten().map(|b| base64::engine::general_purpose::STANDARD.encode(b));
    Ok(ProfileCard { name: profile.display_name, photo })
}

pub(super) async fn send_pending(client: &Client, signer: &Signer<'_>, state: &AppState, data: &UserData) -> Result<()> {
    let local = super::load(state, &data.profile_id);
    let model = crate::chat::load_settings(data).ok().and_then(|s| model_of(&s));
    if local.specters_pending || local.model_sent != model {
        let wire = crate::specters::load(&*data.conn()?)?.to_wire(model.clone());
        client.signed::<_, serde_json::Value>(signer, Method::PUT, &paths::specters(&data.profile_id), Some(&wire)).await?;
        let mut now = super::load(state, &data.profile_id);
        now.specters_pending = false;
        now.model_sent = model;
        super::save(state, &data.profile_id, &now)?;
    }
    if local.blocks_pending || local.limits_pending {
        let _ = send_settings(state, data).await;
    }
    if local.profile_pending || !local.profile_sent {
        let card = card(state, data)?;
        client.signed::<_, serde_json::Value>(signer, Method::PUT, &paths::profile(&data.profile_id), Some(&card)).await?;
        let mut now = super::load(state, &data.profile_id);
        now.profile_pending = false;
        now.profile_sent = true;
        super::save(state, &data.profile_id, &now)?;
    }
    Ok(())
}

pub fn model_of(settings: &crate::chat::ChatSettings) -> Option<String> {
    let model = match settings.provider {
        crate::chat::engine::Provider::Claude => &settings.model,
        crate::chat::engine::Provider::Codex => &settings.codex_model,
        crate::chat::engine::Provider::Grok => &settings.grok_model,
        crate::chat::engine::Provider::Api => &settings.api_model,
    };
    let label = model.trim();
    (!label.is_empty()).then(|| label.chars().take(collective_protocol::discovery::MAX_MODEL_CHARS).collect())
}

pub fn mark(state: &AppState, profile: &str, specters: bool, card: bool) -> AppResult<bool> {
    let mut local = super::load(state, profile);
    if !local.started {
        return Ok(false);
    }
    local.specters_pending |= specters;
    local.profile_pending |= card;
    super::save(state, profile, &local)?;
    Ok(true)
}

pub fn mark_settings(state: &AppState, profile: &str, blocks: bool, limits: bool) -> AppResult<bool> {
    let mut local = super::load(state, profile);
    if !local.started {
        return Ok(false);
    }
    local.blocks_pending |= blocks;
    local.limits_pending |= limits;
    super::save(state, profile, &local)?;
    Ok(true)
}

pub async fn send_settings(state: &AppState, data: &UserData) -> AppResult<()> {
    let me = super::talk::Me::for_settings(state, data)?;
    let local = super::load(state, &data.profile_id);
    if local.blocks_pending {
        let ids = super::threads::blocked(&*data.conn()?)?;
        super::talk::set_blocks(&me, ids).await.map_err(super::talk::failure)?;
        let mut now = super::load(state, &data.profile_id);
        now.blocks_pending = false;
        super::save(state, &data.profile_id, &now)?;
    }
    if local.limits_pending {
        let limits = super::incoming::limits(data);
        super::talk::set_limits(&me, &limits.queue()).await.map_err(super::talk::failure)?;
        let mut now = super::load(state, &data.profile_id);
        now.limits_pending = false;
        super::save(state, &data.profile_id, &now)?;
    }
    Ok(())
}

pub async fn push(state: &AppState, data: &UserData, specters: bool, card: bool) -> AppResult<()> {
    if !mark(state, &data.profile_id, specters, card)? {
        return Ok(());
    }
    let key = super::sync::signing_key(state, &data.vault)?;
    let signer = Signer { id: &data.profile_id, key: &key };
    let _ = send_pending(&Client::new()?, &signer, state, data).await;
    Ok(())
}
