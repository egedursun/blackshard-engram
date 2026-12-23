use serde::Serialize;
use tauri::{AppHandle, State};

use super::common::{blocking, now_ms};
use crate::error::{AppError, AppResult};
use crate::post::{self, Counts, Entry, Filter, Forgotten, Kind, Order, OwnerInput, Source};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PostItem {
    #[serde(flatten)]
    pub entry: Entry,
    pub session_gone: bool,
    pub transcript: Option<String>,
    pub segments: Option<Vec<post::capture::Segment>>,
    pub piece: Option<Piece>,
    pub caller: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Piece {
    pub kind: String,
    pub language: Option<String>,
    pub title: String,
    pub lines: i64,
    pub chars: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PostPage {
    pub items: Vec<PostItem>,
    pub total: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgottenPage {
    pub items: Vec<Forgotten>,
    pub total: usize,
}

fn kind_of(raw: Option<&str>) -> AppResult<Option<Kind>> {
    match raw.map(str::trim).filter(|k| !k.is_empty()) {
        None => Ok(None),
        Some(k) => Kind::parse(k).map(Some).ok_or_else(|| AppError::Validation(crate::t!("core.post.choice", what = "kind", allowed = "memory, writing, anecdote, person, experience"))),
    }
}

fn item(conn: &rusqlite::Connection, mut entry: Entry, full: bool) -> AppResult<PostItem> {
    if let (true, Some(artifact)) = (full, entry.artifact_id.clone()) {
        entry.body = crate::agent::artifacts::content(conn, &artifact, None).unwrap_or_default();
    }
    let (transcript, segments) = match (full, entry.kind()) {
        (true, Kind::Experience) => (Some(post::capture::transcript(conn, &entry.id)?).filter(|t| !t.is_empty()), Some(post::capture::segments(conn, &entry.id)?)),
        _ => (None, None),
    };
    let piece = match entry.artifact_id.as_deref() {
        Some(id) => crate::agent::artifacts::get_any(conn, id)?.map(|a| Piece { kind: a.kind, language: a.language, title: a.title, lines: a.lines, chars: a.chars }),
        None => None,
    };
    let caller = entry.speaker_key.clone().filter(|k| crate::agent::is_engram_id(k));
    Ok(PostItem { session_gone: post::session_gone(conn, &entry)?, transcript, segments, piece, caller, entry })
}

fn changed<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState) {
    state.search.agent_changed();
    crate::alerts::emit_active(app, post::CHANGED_EVENT, ());
}

fn resolve(state: &AppState, when: Option<&str>) -> AppResult<crate::memory::When> {
    let birth = state.active_birth_date()?;
    post::when(when, birth.as_deref(), &post::today())
}

fn order_of(raw: Option<&str>) -> AppResult<Order> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(Order::default()),
        Some(s) => Order::parse(s).ok_or_else(|| AppError::Validation(crate::t!("core.post.choice", what = "sort", allowed = "newest, oldest, recent"))),
    }
}

fn source_of(raw: Option<&str>) -> AppResult<Option<Source>> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(s) => Source::parse(s).map(Some).ok_or_else(|| AppError::Validation(crate::t!("core.post.choice", what = "source", allowed = "chat, owner, gone"))),
    }
}

#[crate::command]
#[allow(clippy::too_many_arguments)]
pub async fn post_page(state: State<'_, AppState>, kind: Option<String>, query: Option<String>, offset: Option<usize>, limit: Option<usize>, sort: Option<String>, speaker: Option<String>, source: Option<String>) -> AppResult<PostPage> {
    let tenant = state.active_data()?;
    let kind = kind_of(kind.as_deref())?;
    let order = order_of(sort.as_deref())?;
    let source = source_of(source.as_deref())?;
    blocking(move || {
        let conn = tenant.conn()?;
        let (entries, total) = post::list(&conn, &Filter { kind, query: query.unwrap_or_default(), offset: offset.unwrap_or(0), limit: limit.unwrap_or(20).clamp(1, 200), order, speaker, source })?;
        let items = entries.into_iter().map(|e| item(&conn, e, false)).collect::<AppResult<Vec<_>>>()?;
        Ok(PostPage { items, total })
    })
    .await
}

#[crate::command]
pub async fn post_get(state: State<'_, AppState>, key: String) -> AppResult<PostItem> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        let found = match key.trim().strip_prefix("artifact:") {
            Some(artifact) => post::of_artifact(&conn, artifact)?,
            None => post::get(&conn, &key)?,
        };
        let entry = found.ok_or_else(|| AppError::Validation(crate::t!("core.post.not_found", key = key)))?;
        item(&conn, entry, true)
    })
    .await
}

#[crate::command]
pub async fn post_speakers(state: State<'_, AppState>, kind: Option<String>) -> AppResult<Vec<String>> {
    let tenant = state.active_data()?;
    let kind = kind_of(kind.as_deref())?;
    blocking(move || post::speakers(&*tenant.conn()?, kind)).await
}

#[crate::command]
pub async fn post_counts(state: State<'_, AppState>) -> AppResult<Counts> {
    let tenant = state.active_data()?;
    blocking(move || post::counts(&*tenant.conn()?)).await
}

#[crate::command]
pub async fn post_add<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, input: OwnerInput) -> AppResult<PostItem> {
    let tenant = state.active_data()?;
    let at = resolve(&state, input.when.as_deref())?;
    let made = blocking(move || {
        let conn = tenant.conn()?;
        let entry = post::owner_add(&conn, &input, &at, now_ms())?;
        item(&conn, entry, true)
    })
    .await?;
    changed(&app, &state);
    Ok(made)
}

#[crate::command]
pub async fn post_update<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, key: String, input: OwnerInput) -> AppResult<PostItem> {
    let tenant = state.active_data()?;
    let at = match input.when.as_deref().map(str::trim).filter(|w| !w.is_empty()) {
        Some(w) => Some(resolve(&state, Some(w))?),
        None => None,
    };
    let made = blocking(move || {
        let conn = tenant.conn()?;
        let entry = post::owner_update(&conn, &key, &input.change(at), now_ms())?;
        item(&conn, entry, true)
    })
    .await?;
    changed(&app, &state);
    Ok(made)
}

#[crate::command]
pub async fn post_remove<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, key: String) -> AppResult<()> {
    let tenant = state.active_data()?;
    let piece = blocking(move || {
        let conn = tenant.conn()?;
        let gone = post::owner_delete(&conn, &key, now_ms())?;
        if gone.artifact_id.is_some() {
            crate::agent::artifacts::mirror_all(&tenant, &conn)?;
        }
        Ok(gone.artifact_id)
    })
    .await?;
    if piece.is_some() {
        crate::alerts::emit_active(&app, crate::agent::artifacts::CHANGED_EVENT, ());
    }
    changed(&app, &state);
    Ok(())
}

#[crate::command]
pub async fn post_forgotten(state: State<'_, AppState>, offset: Option<usize>, limit: Option<usize>) -> AppResult<ForgottenPage> {
    let tenant = state.active_data()?;
    blocking(move || {
        let (items, total) = post::forgotten(&*tenant.conn()?, offset.unwrap_or(0), limit.unwrap_or(20).clamp(1, 200))?;
        Ok(ForgottenPage { items, total })
    })
    .await
}

#[cfg(test)]
mod tests;
