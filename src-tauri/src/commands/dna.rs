use std::sync::atomic::Ordering;
use std::sync::Arc;

use serde::Serialize;
use serde_json::Value;
use tauri::{ipc::Request, AppHandle, State};

use super::common::{blocking, header, raw_body, Busy};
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

#[crate::command]
pub async fn dna_status<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<dna::DnaStatus> {
    Ok(dna::status(&app, &state.models_dir, state.dna_installing.load(Ordering::SeqCst)))
}

#[crate::command]
pub async fn dna_install<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<dna::DnaStatus> {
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

#[crate::command]
pub async fn dna_remove<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<dna::DnaStatus> {
    let inner = state.clone_inner();
    let _busy = Busy::acquire(&inner.dna_installing, super::common::already_downloading)?;
    if store::any_running() {
        return Err(AppError::Validation(crate::t!("core.dna.remove_busy")));
    }
    let inner_c = state.clone_inner();
    blocking(move || dna::remove(&inner_c.dna_engine, &inner_c.models_dir)).await?;
    Ok(dna::status(&app, &inner.models_dir, false))
}

#[crate::command]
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

#[crate::command]
pub async fn dna_pick<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<DnaAdded> {
    use tauri_plugin_dialog::DialogExt;
    let app_c = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || app_c.dialog().file().set_title(crate::t!("core.dna.pick_title")).blocking_pick_files())
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let paths: Vec<String> = picked.unwrap_or_default().into_iter().filter_map(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect();
    dna_add(crate::caller::Caller::current(), app, state, paths).await
}

#[crate::command]
pub async fn dna_add<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, paths: Vec<String>) -> AppResult<DnaAdded> {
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
            let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            match store::add(&data_c, &path, &name) {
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

fn upload_token(token: &str) -> AppResult<&str> {
    if token.len() == 32 && token.chars().all(|c| c.is_ascii_hexdigit()) {
        Ok(token)
    } else {
        Err(AppError::Validation(crate::t!("core.dna.upload_lost")))
    }
}

#[crate::command]
pub async fn dna_upload_begin(state: State<'_, AppState>) -> AppResult<String> {
    let data = state.active_data()?;
    blocking(move || {
        let dir = store::incoming_dir(&data);
        std::fs::create_dir_all(&dir)?;
        let token = super::common::new_id();
        std::fs::File::create(dir.join(&token))?;
        Ok(token)
    })
    .await
}

#[crate::command]
pub async fn dna_upload_chunk(state: State<'_, AppState>, request: Request<'_>) -> AppResult<()> {
    let data = state.active_data()?;
    let token = header(&request, "x-token").ok_or_else(|| AppError::Validation(crate::t!("core.dna.upload_lost")))?;
    let bytes = raw_body(&request, || crate::t!("core.commands.photo.raw_body"))?;
    blocking(move || {
        let path = store::incoming_dir(&data).join(upload_token(&token)?);
        let mut file = std::fs::OpenOptions::new().append(true).open(&path).map_err(|_| AppError::Validation(crate::t!("core.dna.upload_lost")))?;
        std::io::Write::write_all(&mut file, &bytes)?;
        Ok(())
    })
    .await
}

#[crate::command]
pub async fn dna_upload_finish<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, token: String, name: String) -> AppResult<store::FileRow> {
    let data = state.active_data()?;
    let data_c = Arc::clone(&data);
    let row = blocking(move || {
        let path = store::incoming_dir(&data_c).join(upload_token(&token)?);
        let result = store::add(&data_c, &path, &name);
        let _ = std::fs::remove_file(&path);
        result
    })
    .await?;
    store::kick(app, data);
    Ok(row)
}

#[crate::command]
pub async fn dna_upload_abort(state: State<'_, AppState>, token: String) -> AppResult<()> {
    let data = state.active_data()?;
    blocking(move || {
        let _ = std::fs::remove_file(store::incoming_dir(&data).join(upload_token(&token)?));
        Ok(())
    })
    .await
}

#[crate::command]
pub async fn dna_delete(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let data = state.active_data()?;
    blocking(move || store::delete(&data, &id)).await.inspect(|_| state.search.brain_changed())
}

#[crate::command]
pub async fn dna_reanalyze<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<()> {
    let data = state.active_data()?;
    let data_c = Arc::clone(&data);
    blocking(move || store::reanalyze(&*data_c.conn()?, &id)).await?;
    store::kick(app, data);
    Ok(())
}

#[crate::command]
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

