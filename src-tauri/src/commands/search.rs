use tauri::ipc::Request;
use tauri::{AppHandle, State};

use super::common::{blocking, decoded_header, raw_body};
use crate::brain::{self, BrainStats};
use crate::error::{AppError, AppResult};
use crate::search::SearchStatus;
use crate::state::AppState;

#[tauri::command]
pub async fn search_status(state: State<'_, AppState>) -> AppResult<SearchStatus> {
    Ok({
    state.search.status()
})
}

#[tauri::command]
pub async fn search_retry(state: State<'_, AppState>) -> AppResult<SearchStatus> {
    Ok({
    state.search.retry();
    state.search.status()
})
}

#[tauri::command]
pub async fn brain_stats(state: State<'_, AppState>) -> AppResult<BrainStats> {
    let tenant = state.active_data()?;
    blocking(move || {
        let mut stats = brain::stats(&*tenant.conn()?)?;
        stats.body = stats.body && tenant.body_dir.join("model").join("body.glb").is_file();
        Ok(stats)
    })
    .await
}

#[tauri::command]
pub async fn brain_card_save(app: AppHandle, request: Request<'_>) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let bytes = raw_body(&request, || crate::t!("core.commands.brain.card_raw_body"))?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(AppError::Validation(crate::t!("core.commands.brain.card_not_png")));
    }
    let name = decoded_header(&request, "x-name").filter(|n| !n.trim().is_empty() && !n.contains(['/', '\\'])).unwrap_or_else(|| "brain.png".into());
    let picked = tauri::async_runtime::spawn_blocking(move || app.dialog().file().set_file_name(&name).add_filter("PNG", &["png"]).blocking_save_file())
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return Ok(None) };
    blocking(move || {
        std::fs::write(&path, bytes)?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
}

fn vision_status_or_err(state: &AppState) -> AppResult<crate::vision::Status> {
    state.search.vision_status().ok_or_else(|| AppError::Internal(crate::t!("core.search.vision_paths_missing")))
}

#[tauri::command]
pub async fn vision_status(state: State<'_, AppState>) -> AppResult<crate::vision::Status> {
    vision_status_or_err(&state)
}

#[tauri::command]
pub async fn vision_install(state: State<'_, AppState>) -> AppResult<crate::vision::Status> {
    let search = state.search.clone();
    search.resume_vision();
    search.install_vision().await?;
    vision_status_or_err(&state)
}
