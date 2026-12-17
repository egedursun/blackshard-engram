use serde::Serialize;
use tauri::{AppHandle, State};

use super::common::{blocking, now_ms};
use crate::agent::artifacts::{self, Artifact, Change, VersionInfo};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactView {
    pub artifact: Artifact,
    pub version: i64,
    pub content: String,
    pub versions: Vec<VersionInfo>,
}

fn valid(id: &str) -> AppResult<()> {
    if crate::chat::store::is_id(id) {
        Ok(())
    } else {
        Err(AppError::Validation(crate::t!("core.artifacts.not_found")))
    }
}

fn view(conn: &rusqlite::Connection, id: &str, version: Option<i64>) -> AppResult<ArtifactView> {
    let artifact = artifacts::get_any(conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.artifacts.not_found")))?;
    let shown = version.unwrap_or(artifact.version);
    let content = artifacts::content(conn, &artifact.id, Some(shown)).map_err(|_| AppError::Validation(crate::t!("core.artifacts.version_missing")))?;
    Ok(ArtifactView { versions: artifacts::versions(conn, &artifact.id)?, version: shown, content, artifact })
}

fn changed(app: &AppHandle, state: &AppState, change: Change) {
    if let Ok(data) = state.active_data() {
        let _ = artifacts::mirror_id(&data, &change.id);
    }
    state.search.agent_changed();
    crate::alerts::emit_all(app, artifacts::CHANGED_EVENT, change);
    crate::alerts::emit_all(app, crate::agent::CHANGED_EVENT, ());
}

#[crate::command]
pub async fn artifacts_list(state: State<'_, AppState>, query: Option<String>) -> AppResult<Vec<Artifact>> {
    let tenant = state.active_data()?;
    blocking(move || artifacts::list(&*tenant.conn()?, None, &artifacts::Filter { query, ..Default::default() }).map(|(list, _)| list)).await
}

#[crate::command]
pub async fn artifact_get(state: State<'_, AppState>, id: String, version: Option<i64>) -> AppResult<ArtifactView> {
    valid(&id)?;
    let tenant = state.active_data()?;
    blocking(move || view(&*tenant.conn()?, &id, version)).await
}

#[crate::command]
pub async fn artifact_save(app: AppHandle, state: State<'_, AppState>, id: String, content: String) -> AppResult<ArtifactView> {
    valid(&id)?;
    let tenant = state.active_data()?;
    let (saved, change) = blocking(move || {
        let conn = tenant.conn()?;
        let artifact = artifacts::edit(&conn, &id, &content, now_ms())?;
        Ok((view(&conn, &artifact.id, None)?, artifact.change()))
    })
    .await?;
    changed(&app, &state, change);
    Ok(saved)
}

#[crate::command]
pub async fn artifact_restore(app: AppHandle, state: State<'_, AppState>, id: String, version: i64) -> AppResult<ArtifactView> {
    valid(&id)?;
    let tenant = state.active_data()?;
    let (restored, change) = blocking(move || {
        let conn = tenant.conn()?;
        let artifact = artifacts::restore(&conn, &id, version, now_ms())?;
        Ok((view(&conn, &artifact.id, None)?, artifact.change()))
    })
    .await?;
    changed(&app, &state, change);
    Ok(restored)
}

#[crate::command]
pub async fn artifact_delete(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    valid(&id)?;
    let tenant = state.active_data()?;
    let removed = blocking(move || artifacts::delete(&*tenant.conn()?, &id)).await?;
    if let Some(a) = removed {
        changed(&app, &state, Change { id: a.id, version: 0, session_id: a.session_id });
    }
    Ok(())
}

#[crate::command]
pub async fn artifact_formats(state: State<'_, AppState>, id: String) -> AppResult<Vec<String>> {
    valid(&id)?;
    let tenant = state.active_data()?;
    let artifact = crate::agent::artifacts::get_any(&*tenant.conn()?, &id)?.ok_or_else(|| AppError::Validation(crate::t!("core.artifacts.not_found")))?;
    Ok(crate::agent::artifacts::formats(&artifact).into_iter().map(str::to_string).collect())
}

#[crate::command]
pub async fn sheet_evaluate(text: String) -> Vec<Vec<crate::agent::sheet::V>> {
    crate::agent::sheet::evaluate_text(&text).1
}

#[crate::command]
pub async fn sheet_set_cell(text: String, row: usize, col: usize, value: String) -> String {
    crate::agent::sheet::set_cell(&text, row, col, &value)
}

#[crate::command]
pub async fn deck_parse(text: String) -> Vec<crate::agent::deck::Slide> {
    crate::agent::deck::parse(&text)
}

#[crate::command]
pub async fn artifact_export(app: AppHandle, state: State<'_, AppState>, id: String, version: Option<i64>, format: Option<String>) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    valid(&id)?;
    let tenant = state.active_data()?;
    let shown = blocking(move || view(&*tenant.conn()?, &id, version)).await?;
    let ext = format.unwrap_or_else(|| crate::agent::artifacts::formats(&shown.artifact)[0].to_string());
    let bytes = crate::agent::artifacts::export_bytes(&shown.artifact, &shown.content, &ext)?;
    let name = format!("{}.{ext}", crate::agent::artifacts::base_name(&shown.artifact));
    let picked = tauri::async_runtime::spawn_blocking(move || app.dialog().file().set_file_name(&name).add_filter(ext.to_uppercase(), &[ext.as_str()]).blocking_save_file())
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return Ok(None) };
    std::fs::write(&path, bytes)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn artifact(kind: &str, language: Option<&str>, title: &str) -> Artifact {
        Artifact { id: "a".repeat(32), session_id: None, speaker: None, source: "chat".into(), kind: kind.into(), language: language.map(str::to_string), title: title.into(), version: 1, chars: 0, lines: 0, created_at: 0, updated_at: 0 }
    }

    #[test]
    fn exported_files_get_a_safe_name_and_the_right_extension() {
        let name = |a: Artifact| format!("{}.{}", artifacts::base_name(&a), artifacts::formats(&a)[0]);
        assert_eq!(name(artifact("document", None, "Torunuma mektup: ilk gün!")), "Torunuma mektup ilk gün.md");
        assert_eq!(name(artifact("code", Some("python"), "hesap/makinesi")), "hesap makinesi.py");
        assert_eq!(name(artifact("svg", None, "///")), "artifact.svg");
        assert_eq!(name(artifact("code", Some("brainfuck"), "x")), "x.txt");
        assert_eq!((artifacts::formats(&artifact("slides", None, "x")), artifacts::formats(&artifact("sheet", None, "x"))), (vec!["pptx", "md"], vec!["xlsx", "csv"]));
        let sheet = artifact("sheet", None, "Bütçe");
        assert_eq!(artifacts::export_bytes(&sheet, "A,B\n1,=A2*2", "csv").unwrap(), b"A,B\n1,2");
        assert!(artifacts::export_bytes(&sheet, "x", "pptx").is_err(), "a sheet can't become a presentation");
    }
}
