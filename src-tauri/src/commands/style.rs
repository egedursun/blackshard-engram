use tauri::State;

use super::common::{blocking, now_ms, validate_id};
use crate::error::AppResult;
use crate::people::PersonRow;
use crate::state::AppState;
use crate::style::Overview;
use crate::writing::{self, WritingDto};

fn valid_writing(id: &str) -> AppResult<()> {
    validate_id(id, || crate::t!("core.commands.writing.invalid_id"))
}

#[crate::command]
pub async fn style_overview(state: State<'_, AppState>) -> AppResult<Overview> {
    let tenant = state.active_data()?;
    blocking(move || crate::style::overview(&*tenant.conn()?, now_ms())).await
}

#[crate::command]
pub async fn writing_recipients_get(state: State<'_, AppState>, id: String) -> AppResult<Vec<PersonRow>> {
    let tenant = state.active_data()?;
    valid_writing(&id)?;
    blocking(move || writing::recipients(&*tenant.conn()?, &id)).await
}

#[crate::command]
pub async fn writing_recipients_set(state: State<'_, AppState>, id: String, person_ids: Vec<String>) -> AppResult<Vec<PersonRow>> {
    let tenant = state.active_data()?;
    valid_writing(&id)?;
    blocking(move || writing::set_recipients(&*tenant.conn()?, &id, &person_ids)).await
}

#[crate::command]
pub async fn writing_style_set(state: State<'_, AppState>, id: String, channel: Option<String>, target: Option<String>) -> AppResult<WritingDto> {
    let tenant = state.active_data()?;
    valid_writing(&id)?;
    blocking(move || {
        let row = writing::set_style(&*tenant.conn()?, &id, channel.as_deref(), target.as_deref(), "owner")?;
        row.map(WritingDto::from).ok_or_else(|| crate::error::AppError::Validation(crate::t!("core.writing.not_found")))
    })
    .await
}
