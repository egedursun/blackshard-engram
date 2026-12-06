use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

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
    state.search.agent_changed();
    let _ = app.emit(artifacts::CHANGED_EVENT, change);
    let _ = app.emit(crate::agent::CHANGED_EVENT, ());
}

#[tauri::command]
pub async fn artifacts_list(state: State<'_, AppState>, query: Option<String>) -> AppResult<Vec<Artifact>> {
    let tenant = state.active_data()?;
    blocking(move || artifacts::list(&*tenant.conn()?, None, &artifacts::Filter { query, ..Default::default() }).map(|(list, _)| list)).await
}

#[tauri::command]
pub async fn artifact_get(state: State<'_, AppState>, id: String, version: Option<i64>) -> AppResult<ArtifactView> {
    valid(&id)?;
    let tenant = state.active_data()?;
    blocking(move || view(&*tenant.conn()?, &id, version)).await
}

#[tauri::command]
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

#[tauri::command]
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

#[tauri::command]
pub async fn artifact_delete(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    valid(&id)?;
    let tenant = state.active_data()?;
    let removed = blocking(move || artifacts::delete(&*tenant.conn()?, &id)).await?;
    if let Some(a) = removed {
        changed(&app, &state, Change { id: a.id, version: 0, session_id: a.session_id });
    }
    Ok(())
}

fn extension(artifact: &Artifact) -> &'static str {
    match artifact.kind.as_str() {
        "document" => "md",
        "html" => "html",
        "svg" => "svg",
        _ => match artifact.language.as_deref().unwrap_or("") {
            "python" | "py" => "py",
            "javascript" | "js" => "js",
            "typescript" | "ts" => "ts",
            "tsx" => "tsx",
            "jsx" => "jsx",
            "rust" | "rs" => "rs",
            "go" | "golang" => "go",
            "java" => "java",
            "kotlin" | "kt" => "kt",
            "swift" => "swift",
            "c" => "c",
            "cpp" | "c++" => "cpp",
            "csharp" | "c#" | "cs" => "cs",
            "ruby" | "rb" => "rb",
            "php" => "php",
            "sql" => "sql",
            "bash" | "sh" | "shell" | "zsh" => "sh",
            "json" => "json",
            "yaml" | "yml" => "yaml",
            "css" => "css",
            "html" => "html",
            "xml" => "xml",
            "toml" => "toml",
            "ini" => "ini",
            "markdown" | "md" => "md",
            "lua" => "lua",
            "dart" => "dart",
            "scala" => "scala",
            "r" => "r",
            "perl" | "pl" => "pl",
            "haskell" | "hs" => "hs",
            "elixir" | "ex" => "ex",
            "erlang" | "erl" => "erl",
            "clojure" | "clj" => "clj",
            "julia" | "jl" => "jl",
            "zig" => "zig",
            "ocaml" | "ml" => "ml",
            "fsharp" | "f#" | "fs" => "fs",
            "groovy" => "groovy",
            "powershell" | "ps1" => "ps1",
            "vue" => "vue",
            "svelte" => "svelte",
            "latex" | "tex" => "tex",
            "objective-c" | "objc" => "m",
            "graphql" | "gql" => "graphql",
            _ => "txt",
        },
    }
}

fn file_name(artifact: &Artifact) -> String {
    let base: String = artifact.title.chars().map(|c| if c.is_alphanumeric() || c == ' ' || c == '-' || c == '_' { c } else { ' ' }).collect();
    let base = base.split_whitespace().collect::<Vec<_>>().join(" ");
    let base = if base.is_empty() { "artifact".to_string() } else { base.chars().take(80).collect() };
    format!("{base}.{}", extension(artifact))
}

#[tauri::command]
pub async fn artifact_export(app: AppHandle, state: State<'_, AppState>, id: String, version: Option<i64>) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    valid(&id)?;
    let tenant = state.active_data()?;
    let shown = blocking(move || view(&*tenant.conn()?, &id, version)).await?;
    let name = file_name(&shown.artifact);
    let ext = extension(&shown.artifact).to_string();
    let picked = tauri::async_runtime::spawn_blocking(move || app.dialog().file().set_file_name(&name).add_filter(ext.to_uppercase(), &[ext.as_str()]).blocking_save_file())
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return Ok(None) };
    std::fs::write(&path, shown.content.as_bytes())?;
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
        assert_eq!(file_name(&artifact("document", None, "Torunuma mektup: ilk gün!")), "Torunuma mektup ilk gün.md");
        assert_eq!(file_name(&artifact("code", Some("python"), "hesap/makinesi")), "hesap makinesi.py");
        assert_eq!(file_name(&artifact("svg", None, "///")), "artifact.svg");
        assert_eq!(file_name(&artifact("code", Some("brainfuck"), "x")), "x.txt");
    }
}
