use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, State};

use super::common::{blocking, now_ms};
use crate::agent::artifacts::{self, Artifact, Change, VersionInfo};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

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

fn changed<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, change: Change) {
    if let Ok(data) = state.active_data() {
        let _ = artifacts::mirror_id(&data, &change.id);
    }
    state.search.agent_changed();
    crate::alerts::emit_active(app, artifacts::CHANGED_EVENT, change);
    crate::alerts::emit_active(app, crate::agent::CHANGED_EVENT, ());
}

fn changed_in<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, tenant: &UserData, change: Change) {
    let _ = artifacts::mirror_id(tenant, &change.id);
    state.search.agent_changed_for(&tenant.profile_id);
    crate::alerts::emit_for(app, &tenant.profile_id, artifacts::CHANGED_EVENT, change);
    crate::alerts::emit_for(app, &tenant.profile_id, crate::agent::CHANGED_EVENT, ());
}

pub(crate) async fn save_artifact<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, id: String, content: String) -> AppResult<ArtifactView> {
    valid(&id)?;
    let data = Arc::clone(&tenant);
    let (saved, change) = blocking(move || {
        let conn = data.conn()?;
        let artifact = artifacts::edit(&conn, &id, &content, now_ms())?;
        Ok((view(&conn, &artifact.id, None)?, artifact.change()))
    })
    .await?;
    changed_in(app, state, &tenant, change);
    Ok(saved)
}

pub(crate) fn read_artifact(conn: &rusqlite::Connection, id: &str, version: Option<i64>) -> AppResult<ArtifactView> {
    valid(id)?;
    view(conn, id, version)
}

pub(crate) async fn restore_artifact<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, id: String, version: i64) -> AppResult<ArtifactView> {
    valid(&id)?;
    let data = Arc::clone(&tenant);
    let (restored, change) = blocking(move || {
        let conn = data.conn()?;
        let artifact = artifacts::restore(&conn, &id, version, now_ms())?;
        Ok((view(&conn, &artifact.id, None)?, artifact.change()))
    })
    .await?;
    changed_in(app, state, &tenant, change);
    Ok(restored)
}

pub(crate) async fn set_sheet_cell<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, id: String, row: usize, col: usize, value: String) -> AppResult<ArtifactView> {
    valid(&id)?;
    let data = Arc::clone(&tenant);
    let current = blocking(move || view(&*data.conn()?, &id, None)).await?;
    if current.artifact.kind != "sheet" {
        return Err(AppError::Validation(crate::t!("core.artifacts.not_sheet")));
    }
    let grid = crate::agent::sheet::evaluate_text(&current.content).1;
    if row > grid.len() || col > grid.iter().map(Vec::len).max().unwrap_or(0) {
        return Err(AppError::Validation(crate::t!("core.artifacts.outside_sheet")));
    }
    let next = crate::agent::sheet::set_cell(&current.content, row, col, &value);
    save_artifact(app, state, tenant, current.artifact.id, next).await
}

pub(crate) async fn delete_artifact<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, id: String) -> AppResult<bool> {
    valid(&id)?;
    let data = Arc::clone(&tenant);
    let removed = blocking(move || artifacts::delete(&*data.conn()?, &id)).await?;
    let found = removed.is_some();
    if let Some(a) = removed {
        changed_in(app, state, &tenant, Change { id: a.id, version: 0, session_id: a.session_id });
    }
    Ok(found)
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
pub async fn artifact_save<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, content: String) -> AppResult<ArtifactView> {
    let tenant = state.active_data()?;
    save_artifact(&app, &state, tenant, id, content).await
}

#[crate::command]
pub async fn artifact_restore<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, version: i64) -> AppResult<ArtifactView> {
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
pub async fn artifact_delete<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<()> {
    let tenant = state.active_data()?;
    delete_artifact(&app, &state, tenant, id).await.map(|_| ())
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
    valid(&id)?;
    let tenant = state.active_data()?;
    let shown = blocking(move || view(&*tenant.conn()?, &id, version)).await?;
    let ext = format.unwrap_or_else(|| crate::agent::artifacts::formats(&shown.artifact)[0].to_string());
    let bytes = crate::agent::artifacts::export_bytes(&shown.artifact, &shown.content, &ext)?;
    let name = format!("{}.{ext}", crate::agent::artifacts::base_name(&shown.artifact));
    let exts: Vec<&'static str> = crate::agent::artifacts::formats(&shown.artifact).into_iter().filter(|f| *f == ext).collect();
    let filter = (!exts.is_empty()).then(|| (ext.to_uppercase(), exts));
    let Some(path) = crate::commands::save_target(&app, name, filter).await? else { return Ok(None) };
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

    mod integration {
        use super::*;
        use crate::testing::{caller, TestApp};

        #[tokio::test(flavor = "multi_thread")]
        async fn an_artifact_is_listed_edited_restored_and_deleted_through_the_commands() {
            let t = TestApp::new("cmd-artifacts");
            let app = t.handle().clone();
            let made = {
                let data = t.data();
                let author = crate::agent::Author { source: crate::agent::Source::Chat, session: None, speaker: None };
                let made = artifacts::create(&data.conn().unwrap(), &author, &artifacts::NewArtifact { kind: "sheet", language: None, title: "Bütçe", content: "Gider,Tutar\nKira,100\nToplam,=B2*2" }, None, 1).unwrap();
                made
            };
            assert_eq!(artifacts_list(caller(), t.state(), None).await.unwrap().len(), 1);
            assert!(artifacts_list(caller(), t.state(), Some("olmayan".into())).await.unwrap().is_empty());
            let first = artifact_get(caller(), t.state(), made.id.clone(), None).await.unwrap();
            assert_eq!((first.version, first.versions.len()), (1, 1));
            let saved = artifact_save(caller(), app.clone(), t.state(), made.id.clone(), "Gider,Tutar\nKira,250".into()).await.unwrap();
            assert_eq!((saved.version, saved.content.as_str()), (2, "Gider,Tutar\nKira,250"));
            assert_eq!(artifact_get(caller(), t.state(), made.id.clone(), Some(1)).await.unwrap().content, first.content, "older versions stay readable");
            assert!(artifact_get(caller(), t.state(), made.id.clone(), Some(9)).await.is_err());
            let restored = artifact_restore(caller(), app.clone(), t.state(), made.id.clone(), 1).await.unwrap();
            assert_eq!((restored.version, restored.content), (3, first.content));
            assert_eq!(artifact_formats(caller(), t.state(), made.id.clone()).await.unwrap(), vec!["xlsx", "csv"]);
            assert!(artifact_get(caller(), t.state(), "../../x".into(), None).await.is_err(), "an id that isn't an id is refused before the database");
            artifact_delete(caller(), app.clone(), t.state(), made.id.clone()).await.unwrap();
            assert!(artifact_get(caller(), t.state(), made.id.clone(), None).await.is_err());
            artifact_delete(caller(), app, t.state(), made.id).await.unwrap();
        }

        #[tokio::test]
        async fn sheets_and_decks_are_computed_for_the_viewer() {
            let values = sheet_evaluate(caller(), "A,B\n2,=A2*3".into()).await;
            assert_eq!(values.len(), 2);
            assert_eq!(format!("{:?}", values[1][1]), format!("{:?}", crate::agent::sheet::evaluate_text("A,B\n2,=A2*3").1[1][1]));
            assert_eq!(sheet_set_cell(caller(), "A,B\n1,2".into(), 1, 1, "5".into()).await, crate::agent::sheet::set_cell("A,B\n1,2", 1, 1, "5"));
            let slides = deck_parse(caller(), "# Bir\n\n---\n\n# İki".into()).await;
            assert_eq!(slides.len(), 2);
        }
    }
}
