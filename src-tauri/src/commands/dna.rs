use std::sync::atomic::Ordering;
use std::sync::Arc;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, State};

use super::common::{blocking, Busy};
use crate::dna::{self, store};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnaFiles {
    pub files: Vec<store::FileRow>,
    pub analyzing: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnaSection {
    pub section: String,
    pub source: Option<store::FileRow>,
    pub value: Value,
}

#[tauri::command]
pub async fn dna_status(app: AppHandle, state: State<'_, AppState>) -> AppResult<dna::DnaStatus> {
    Ok(dna::status(&app, &state.models_dir, state.dna_installing.load(Ordering::SeqCst)))
}

#[tauri::command]
pub async fn dna_install(app: AppHandle, state: State<'_, AppState>) -> AppResult<dna::DnaStatus> {
    let inner = state.clone_inner();
    let _busy = Busy::acquire(&inner.dna_installing, super::common::already_downloading)?;
    inner.dna_transfer.begin();
    let result = dna::install(app.clone(), inner.models_dir.clone(), Arc::clone(&inner.dna_transfer)).await;
    super::speech::finish_transfer(result, &inner.dna_transfer, || dna::discard_partial(&inner.models_dir))?;
    if let Ok(data) = state.active_data() {
        store::kick(app.clone(), data);
    }
    Ok(dna::status(&app, &inner.models_dir, false))
}

#[tauri::command]
pub async fn dna_files(state: State<'_, AppState>) -> AppResult<DnaFiles> {
    let data = state.active_data()?;
    blocking(move || {
        let files = store::list(&*data.conn()?)?;
        Ok(DnaFiles { files, analyzing: store::analyzing(&data) })
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnaAdded {
    pub added: Vec<store::FileRow>,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn dna_pick(app: AppHandle, state: State<'_, AppState>) -> AppResult<DnaAdded> {
    use tauri_plugin_dialog::DialogExt;
    let app_c = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || app_c.dialog().file().set_title(crate::t!("core.dna.pick_title")).blocking_pick_files())
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let paths: Vec<String> = picked.unwrap_or_default().into_iter().filter_map(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect();
    dna_add(app, state, paths).await
}

#[tauri::command]
pub async fn dna_add(app: AppHandle, state: State<'_, AppState>, paths: Vec<String>) -> AppResult<DnaAdded> {
    let data = state.active_data()?;
    let data_c = Arc::clone(&data);
    let result = blocking(move || {
        let mut added = Vec::new();
        let mut errors = Vec::new();
        for path in paths {
            let path = std::path::PathBuf::from(path);
            if !path.is_file() {
                errors.push(crate::t!("core.dna.unreadable_source", name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
                continue;
            }
            match store::add(&data_c, &path) {
                Ok(row) => added.push(row),
                Err(e) => errors.push(e.to_string()),
            }
        }
        Ok(DnaAdded { added, errors })
    })
    .await?;
    if !result.added.is_empty() {
        store::kick(app, data);
    }
    Ok(result)
}

#[tauri::command]
pub async fn dna_delete(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let data = state.active_data()?;
    blocking(move || store::delete(&data, &id)).await
}

#[tauri::command]
pub async fn dna_reanalyze(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    let data = state.active_data()?;
    let data_c = Arc::clone(&data);
    blocking(move || store::reanalyze(&*data_c.conn()?, &id)).await?;
    store::kick(app, data);
    Ok(())
}

#[tauri::command]
pub async fn dna_section(state: State<'_, AppState>, section: String, file_id: Option<String>) -> AppResult<DnaSection> {
    if !store::SECTIONS.contains(&section.as_str()) {
        return Err(AppError::Validation(crate::t!("core.dna.unknown_section")));
    }
    let data = state.active_data()?;
    blocking(move || {
        let conn = data.conn()?;
        let (source, value) = match file_id {
            Some(id) => {
                let file = store::get(&conn, &id)?.ok_or_else(|| AppError::Validation(crate::t!("core.dna.not_found")))?;
                let value = store::section(&conn, &id, &section)?;
                (Some(file), value)
            }
            None => match store::best(&conn, &section)? {
                Some((file, value)) => (Some(file), value),
                None => (None, Value::Null),
            },
        };
        Ok(DnaSection { section, source, value })
    })
    .await
}

