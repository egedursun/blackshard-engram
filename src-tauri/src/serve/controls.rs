use std::collections::HashMap;
use std::path::Path as FilePath;

use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::response::Response;
use axum::routing::{get, post};
use axum::Router;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Runtime};

use super::rest::{access, answer_with, args, body_of};
use super::surface::{Access, Done, Refusal};
use super::Ctx;
use crate::commands::chat::RewindMode;
use crate::state::AppState;

pub(super) fn routes<R: Runtime>(router: Router<Ctx<R>>) -> Router<Ctx<R>> {
    router
        .route("/v1/shells", get(shells_route::<R>))
        .route("/v1/shells/{id}/output", get(output_route::<R>))
        .route("/v1/shells/{id}/stop", post(shell_stop_route::<R>))
        .route("/v1/helpers", get(helpers_route::<R>))
        .route("/v1/helpers/{run}/stop", post(run_stop_route::<R>))
        .route("/v1/helpers/{run}/{index}", get(transcript_route::<R>))
        .route("/v1/helpers/{run}/{index}/message", post(helper_message_route::<R>))
        .route("/v1/helpers/{run}/{index}/stop", post(helper_stop_route::<R>))
        .route("/v1/tasks/{id}/status", post(task_status_route::<R>))
        .route("/v1/approvals/{id}/decide", post(approval_decide_route::<R>))
        .route("/v1/rewind", get(rewind_preview_route::<R>).post(rewind_route::<R>))
        .route("/v1/specters", get(specters_route::<R>))
        .route("/v1/artifacts/{id}", get(artifact_view_route::<R>).post(artifact_save_route::<R>).delete(artifact_delete_route::<R>))
        .route("/v1/artifacts/{id}/restore", post(artifact_restore_route::<R>))
        .route("/v1/artifacts/{id}/cell", post(artifact_cell_route::<R>))
        .route("/v1/made", get(made_route::<R>))
        .route("/v1/made/{id}/forget", post(forget_route::<R>))
        .route("/v1/permissions", get(permissions_route::<R>))
}

fn missing() -> Refusal {
    Refusal::new(404, "not_found", crate::t!("core.serve.controls.missing"))
}

fn invalid(code: &'static str, key: &str) -> Refusal {
    Refusal::new(400, code, crate::i18n::t(key))
}

fn refused(e: crate::error::AppError) -> Refusal {
    match e {
        crate::error::AppError::Validation(m) => Refusal::new(409, "refused", m),
        other => Refusal::from(other),
    }
}

fn state_of<R: Runtime>(app: &AppHandle<R>) -> Done<tauri::State<'_, AppState>> {
    app.try_state::<AppState>().ok_or_else(|| Refusal::new(503, "unavailable", crate::t!("core.serve.not_ready")))
}

fn text<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

fn number(args: &Value, key: &str) -> Option<u64> {
    args.get(key).and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok())))
}

fn scope(access: &Access, args: &Value) -> Done<Vec<String>> {
    let conn = access.data.conn()?;
    match text(args, "conversation") {
        Some(id) if access.owns_work(&conn, id) => Ok(vec![id.to_string()]),
        Some(_) => Err(missing()),
        None => Ok(access.own_sessions(&conn)),
    }
}

pub fn shells<R: Runtime>(app: &AppHandle<R>, access: &Access, args: &Value) -> Done<Value> {
    let sessions = scope(access, args)?;
    let hub = state_of(app)?.tools_for(access.profile())?;
    let mut jobs: Vec<_> = sessions.iter().flat_map(|s| hub.jobs().list(s)).collect();
    jobs.sort_by_key(|j| j.started_at);
    Ok(json!({ "jobs": jobs }))
}

fn own_job(app: &AppHandle<impl Runtime>, access: &Access, id: &str) -> Done<crate::tools::Hub> {
    let hub = state_of(app)?.tools_for(access.profile())?;
    let view = hub.jobs().view(id).ok_or_else(missing)?;
    if !access.owns_work(&*access.data.conn()?, &view.session_id) {
        return Err(missing());
    }
    Ok(hub)
}

pub fn shell_output<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str, args: &Value) -> Done<Value> {
    let hub = own_job(app, access, id)?;
    let (output, offset, more, job) = hub.jobs().read(id, number(args, "since").unwrap_or(0)).ok_or_else(missing)?;
    Ok(json!(crate::commands::tools::JobOutput { job, output, offset, more }))
}

pub fn shell_stop<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str) -> Done<Value> {
    let hub = own_job(app, access, id)?;
    Ok(json!({ "stopped": hub.jobs().stop(id) }))
}

pub fn helpers(access: &Access, args: &Value) -> Done<Value> {
    let sessions = scope(access, args)?;
    let conn = access.data.conn()?;
    let mut list = Vec::new();
    for session in &sessions {
        list.extend(crate::agent::subagents::of_session(&conn, session)?);
    }
    list.sort_by(|a, b| b.started_at.cmp(&a.started_at).then(a.index.cmp(&b.index)));
    Ok(json!({ "helpers": list }))
}

fn own_run(access: &Access, run: &str, index: Option<usize>) -> Done<()> {
    let conn = access.data.conn()?;
    let runs = crate::agent::subagents::of_run(&conn, run)?;
    let found = runs.iter().any(|h| index.is_none_or(|i| h.index == i) && access.owns_work(&conn, &h.session_id));
    if found {
        Ok(())
    } else {
        Err(missing())
    }
}

fn index_of(raw: &str) -> Done<usize> {
    raw.parse().map_err(|_| missing())
}

pub fn transcript(access: &Access, run: &str, index: &str) -> Done<Value> {
    let index = index_of(index)?;
    own_run(access, run, Some(index))?;
    let found = crate::agent::subagents::transcript(&*access.data.conn()?, run, index)?.ok_or_else(missing)?;
    Ok(json!(found))
}

pub fn helper_message<R: Runtime>(app: &AppHandle<R>, access: &Access, run: &str, index: &str, body: &Value) -> Done<Value> {
    let index = index_of(index)?;
    own_run(access, run, Some(index))?;
    let note = text(body, "text").ok_or_else(|| invalid("invalid_text", "core.serve.controls.empty_note"))?;
    if note.chars().count() > crate::rules::LOCAL.helper_message_chars as usize {
        return Err(invalid("invalid_text", "core.serve.controls.long_note"));
    }
    let sent = crate::agent::subagents::message(app, &access.data, run, index, note, false, true, &Default::default()).map_err(refused)?;
    Ok(json!({ "sent": true, "state": sent }))
}

pub fn helper_stop(access: &Access, run: &str, index: Option<&str>) -> Done<Value> {
    let index = index.map(index_of).transpose()?;
    own_run(access, run, index)?;
    Ok(json!({ "stopped": crate::agent::subagents::stop(run, index) }))
}

pub async fn task_status<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str, body: &Value) -> Done<Value> {
    {
        let conn = access.data.conn()?;
        let task = crate::agent::tasks::get_any(&conn, id)?.ok_or_else(missing)?;
        if !access.owns_task(&conn, &task) {
            return Err(missing());
        }
    }
    let status = text(body, "status").filter(|s| crate::agent::tasks::STATUSES.contains(s)).ok_or_else(|| invalid("invalid_status", "core.serve.controls.bad_status"))?;
    let task = crate::commands::automation::set_task_status(app, std::sync::Arc::clone(&access.data), id.to_string(), status.to_string()).await.map_err(refused)?;
    Ok(json!({ "task": task }))
}

pub async fn approval_decide<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str, body: &Value) -> Done<Value> {
    let hub = state_of(app)?.tools_for(access.profile())?;
    let gone = || Refusal::new(404, "approval_gone", crate::t!("core.serve.controls.missing"));
    let request = hub.approvals().pending().into_iter().find(|r| r.id == id).ok_or_else(gone)?;
    if !access.owns_work(&*access.data.conn()?, &request.session_id) {
        return Err(gone());
    }
    let choice: crate::tools::approval::Choice = body.get("choice").cloned().and_then(|c| serde_json::from_value(c).ok()).ok_or_else(|| invalid("invalid_choice", "core.serve.controls.bad_choice"))?;
    let decided = crate::commands::tools::decide_approval(&hub, std::sync::Arc::clone(&access.data), id, choice, None).await.map_err(refused)?;
    if !decided {
        return Err(gone());
    }
    Ok(json!({ "decided": true, "approval": id }))
}

fn since_of(args: &Value) -> Done<Option<i64>> {
    match args.get("since") {
        None | Some(Value::Null) => Ok(None),
        Some(_) => number(args, "since").and_then(|n| i64::try_from(n).ok()).map(Some).ok_or_else(|| invalid("invalid_since", "core.serve.controls.bad_since")),
    }
}

fn work_of(access: &Access, args: &Value) -> Done<Option<String>> {
    let conn = access.data.conn()?;
    match text(args, "conversation") {
        Some(id) if access.owns_work(&conn, id) => Ok(Some(id.to_string())),
        Some(_) => Err(missing()),
        None => Ok(access.work.clone().filter(|w| access.owns_work(&conn, w))),
    }
}

fn own_message(access: &Access, id: &str) -> Done<String> {
    let conn = access.data.conn()?;
    if !crate::chat::store::is_id(id) {
        return Err(missing());
    }
    let message = crate::chat::store::get_message(&conn, id)?.ok_or_else(missing)?;
    if access.owns_work(&conn, &message.session_id) {
        Ok(message.session_id)
    } else {
        Err(missing())
    }
}

pub fn rewind_preview(access: &Access, args: &Value) -> Done<Value> {
    if let Some(id) = text(args, "message_id") {
        own_message(access, id)?;
        let (_, preview) = crate::commands::chat::rewind_preview_in(&*access.data.conn()?, id).map_err(refused)?;
        return Ok(json!(preview));
    }
    let since = since_of(args)?.ok_or_else(|| invalid("invalid_since", "core.serve.controls.bad_since"))?;
    let Some(session) = work_of(access, args)? else { return Ok(json!({ "files": [], "messages": 0 })) };
    let conn = access.data.conn()?;
    let files = crate::tools::computer::checkpoints::changed_since(&conn, &session, since)?;
    let messages = crate::chat::store::messages(&conn, &session)?.into_iter().filter(|m| m.created_at >= since).count();
    Ok(json!({ "files": files, "messages": messages }))
}

fn mode_of(body: &Value, fallback: RewindMode) -> Done<RewindMode> {
    match body.get("mode") {
        None | Some(Value::Null) => Ok(fallback),
        Some(v) => serde_json::from_value(v.clone()).map_err(|_| invalid("invalid_mode", "core.serve.controls.bad_mode")),
    }
}

pub async fn rewind<R: Runtime>(app: &AppHandle<R>, access: &Access, body: &Value) -> Done<Value> {
    let state = state_of(app)?;
    if let Some(id) = text(body, "message_id") {
        own_message(access, id)?;
        let mode = mode_of(body, RewindMode::Both)?;
        let done = crate::commands::chat::rewind_in(app, &state, std::sync::Arc::clone(&access.data), id.to_string(), mode).await.map_err(refused)?;
        return Ok(json!(done));
    }
    let since = since_of(body)?.ok_or_else(|| invalid("invalid_since", "core.serve.controls.bad_since"))?;
    if mode_of(body, RewindMode::Files)? != RewindMode::Files {
        return Err(invalid("invalid_mode", "core.serve.controls.since_files"));
    }
    let Some(session) = work_of(access, body)? else { return Ok(json!({ "text": "", "restored": [] })) };
    let restored = crate::commands::chat::restore_files_since(app, &state, std::sync::Arc::clone(&access.data), session, since).await.map_err(refused)?;
    Ok(json!({ "text": "", "restored": restored }))
}

pub async fn specters<R: Runtime>(app: &AppHandle<R>, access: &Access) -> Done<Value> {
    let state = state_of(app)?;
    let book = crate::commands::specters::book_of(&state, std::sync::Arc::clone(&access.data)).await?;
    let engraved = crate::engrave::store::body(&*access.data.conn()?)?.is_some();
    let list: Vec<Value> = book.specters.iter().map(|s| json!({ "id": s.id, "kind": s.kind, "name": s.name, "description": s.description, "on": s.on, "ready": engraved && s.card, "workspace": s.workspace && book.workspace_supported })).collect();
    Ok(json!({ "engraved": engraved, "workspace_supported": book.workspace_supported, "specters": list }))
}

fn own_artifact(access: &Access, id: &str) -> Done<()> {
    let conn = access.data.conn()?;
    if !crate::chat::store::is_id(&id.trim().to_ascii_lowercase()) {
        return Err(missing());
    }
    let artifact = crate::agent::artifacts::get_any(&conn, id)?.ok_or_else(missing)?;
    if access.owns_artifact(&conn, &artifact) {
        Ok(())
    } else {
        Err(missing())
    }
}

fn seen_artifact(access: &Access, id: &str) -> Done<String> {
    let conn = access.data.conn()?;
    if !crate::chat::store::is_id(&id.trim().to_ascii_lowercase()) {
        return Err(missing());
    }
    let artifact = crate::agent::artifacts::get_any(&conn, id)?.ok_or_else(missing)?;
    if access.owns_artifact(&conn, &artifact) || artifact.session_id.as_deref().is_some_and(|s| access.sees_session(&conn, s)) {
        Ok(artifact.id)
    } else {
        Err(missing())
    }
}

pub fn artifact_view(access: &Access, id: &str, args: &Value) -> Done<Value> {
    let id = seen_artifact(access, id)?;
    let version = match args.get("version") {
        None | Some(Value::Null) => None,
        Some(_) => Some(number(args, "version").filter(|v| *v > 0).ok_or_else(|| invalid("invalid_version", "core.serve.controls.bad_version"))? as i64),
    };
    let conn = access.data.conn()?;
    let view = crate::commands::artifacts::read_artifact(&conn, &id, version).map_err(|e| match e {
        crate::error::AppError::Validation(_) => missing(),
        other => Refusal::from(other),
    })?;
    Ok(json!(view))
}

pub async fn artifact_restore<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str, body: &Value) -> Done<Value> {
    own_artifact(access, id)?;
    let version = body.get("version").and_then(Value::as_i64).filter(|v| *v > 0).ok_or_else(|| invalid("invalid_version", "core.serve.controls.bad_version"))?;
    let state = state_of(app)?;
    let restored = crate::commands::artifacts::restore_artifact(app, &state, std::sync::Arc::clone(&access.data), id.to_string(), version).await.map_err(refused)?;
    Ok(json!(restored))
}

pub async fn artifact_save<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str, body: &Value) -> Done<Value> {
    own_artifact(access, id)?;
    let content = body.get("content").and_then(Value::as_str).ok_or_else(|| invalid("invalid_content", "core.serve.controls.bad_content"))?;
    let state = state_of(app)?;
    let saved = crate::commands::artifacts::save_artifact(app, &state, std::sync::Arc::clone(&access.data), id.to_string(), content.to_string()).await.map_err(refused)?;
    Ok(json!(saved))
}

pub async fn artifact_cell<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str, body: &Value) -> Done<Value> {
    own_artifact(access, id)?;
    let bad = || invalid("invalid_cell", "core.serve.controls.bad_cell");
    let row = body.get("row").and_then(Value::as_u64).and_then(|n| usize::try_from(n).ok()).ok_or_else(bad)?;
    let col = body.get("col").and_then(Value::as_u64).and_then(|n| usize::try_from(n).ok()).ok_or_else(bad)?;
    let value = body.get("value").and_then(Value::as_str).ok_or_else(bad)?;
    let state = state_of(app)?;
    let saved = crate::commands::artifacts::set_sheet_cell(app, &state, std::sync::Arc::clone(&access.data), id.to_string(), row, col, value.to_string()).await.map_err(|e| match e {
        crate::error::AppError::Validation(m) => Refusal::new(400, "invalid_cell", m),
        other => Refusal::from(other),
    })?;
    Ok(json!(saved))
}

pub async fn artifact_delete<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str) -> Done<Value> {
    own_artifact(access, id)?;
    let state = state_of(app)?;
    let deleted = crate::commands::artifacts::delete_artifact(app, &state, std::sync::Arc::clone(&access.data), id.to_string()).await.map_err(refused)?;
    Ok(json!({ "deleted": deleted }))
}

pub fn made(access: &Access, args: &Value) -> Done<Value> {
    let offset = super::surface::offset(args)?;
    let limit = number(args, "limit").unwrap_or(super::surface::PAGE).clamp(1, super::surface::MAX_LIST as u64) as usize;
    let conn = access.data.conn()?;
    let mine: Vec<Value> = crate::tools::computer::made::all(&conn)?
        .into_iter()
        .filter(|f| f.session_id.as_deref().is_some_and(|s| access.owns_work(&conn, s)))
        .map(|f| {
            let path = FilePath::new(&f.path);
            let meta = std::fs::metadata(path).ok();
            let title = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| f.path.clone());
            let folder = meta.as_ref().is_some_and(|m| m.is_dir());
            json!({
                "id": f.id,
                "title": title,
                "path": f.path,
                "how": f.how,
                "folder": folder,
                "missing": meta.is_none(),
                "bytes": meta.as_ref().filter(|m| m.is_file()).map(|m| m.len()).unwrap_or(0),
                "mime": (!folder).then(|| crate::chat::files::mime_of(&title).to_string()),
                "createdAt": f.created_at,
                "updatedAt": f.updated_at,
            })
        })
        .collect();
    let total = mine.len();
    let items: Vec<Value> = mine.into_iter().skip(offset).take(limit).collect();
    let shown = offset.saturating_add(items.len());
    Ok(json!({ "items": items, "total": total, "next_offset": (shown < total).then_some(shown) }))
}

pub async fn forget<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str) -> Done<Value> {
    {
        let conn = access.data.conn()?;
        if !crate::chat::store::is_id(id) {
            return Err(missing());
        }
        let file = crate::tools::computer::made::get(&conn, id)?.ok_or_else(missing)?;
        if !file.session_id.as_deref().is_some_and(|s| access.owns_work(&conn, s)) {
            return Err(missing());
        }
    }
    let forgot = crate::commands::archive::forget_file(app, std::sync::Arc::clone(&access.data), id.to_string()).await.map_err(refused)?;
    Ok(json!({ "forgotten": forgot }))
}

pub fn permissions(access: &Access) -> Done<Value> {
    let found = crate::commands::tools::permissions_of(&access.data)?;
    Ok(json!({ "rules": found.rules, "blocked_apps": found.apps.blocked }))
}

type Q = Query<HashMap<String, String>>;

async fn shells_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Query(q): Q) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(shells(&ctx.app, &a, &args(q))),
        Err(r) => r,
    }
}

async fn output_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>, Query(q): Q) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(shell_output(&ctx.app, &a, &id, &args(q))),
        Err(r) => r,
    }
}

async fn shell_stop_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(shell_stop(&ctx.app, &a, &id)),
        Err(r) => r,
    }
}

async fn helpers_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Query(q): Q) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(helpers(&a, &args(q))),
        Err(r) => r,
    }
}

async fn transcript_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path((run, index)): Path<(String, String)>) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(transcript(&a, &run, &index)),
        Err(r) => r,
    }
}

async fn helper_message_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path((run, index)): Path<(String, String)>, body: Bytes) -> Response {
    let access = match access(&ctx, &headers, 1).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    answer_with(helper_message(&ctx.app, &access, &run, &index, &body))
}

async fn helper_stop_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path((run, index)): Path<(String, String)>) -> Response {
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(helper_stop(&a, &run, Some(&index))),
        Err(r) => r,
    }
}

async fn run_stop_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(run): Path<String>) -> Response {
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(helper_stop(&a, &run, None)),
        Err(r) => r,
    }
}

async fn task_status_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Response {
    let access = match access(&ctx, &headers, 1).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    answer_with(task_status(&ctx.app, &access, &id, &body).await)
}

async fn approval_decide_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Response {
    let access = match access(&ctx, &headers, 1).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    answer_with(approval_decide(&ctx.app, &access, &id, &body).await)
}

async fn rewind_preview_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Query(q): Q) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(rewind_preview(&a, &args(q))),
        Err(r) => r,
    }
}

async fn rewind_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, body: Bytes) -> Response {
    let access = match access(&ctx, &headers, 1).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    answer_with(rewind(&ctx.app, &access, &body).await)
}

async fn specters_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(specters(&ctx.app, &a).await),
        Err(r) => r,
    }
}

async fn artifact_view_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>, Query(q): Q) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(artifact_view(&a, &id, &args(q))),
        Err(r) => r,
    }
}

async fn artifact_restore_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Response {
    let access = match access(&ctx, &headers, 1).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    answer_with(artifact_restore(&ctx.app, &access, &id, &body).await)
}

async fn artifact_save_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Response {
    let access = match access(&ctx, &headers, 1).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    answer_with(artifact_save(&ctx.app, &access, &id, &body).await)
}

async fn artifact_cell_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Response {
    let access = match access(&ctx, &headers, 1).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let body = match body_of(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    answer_with(artifact_cell(&ctx.app, &access, &id, &body).await)
}

async fn artifact_delete_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(artifact_delete(&ctx.app, &a, &id).await),
        Err(r) => r,
    }
}

async fn made_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Query(q): Q) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(made(&a, &args(q))),
        Err(r) => r,
    }
}

async fn forget_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    match access(&ctx, &headers, 1).await {
        Ok(a) => answer_with(forget(&ctx.app, &a, &id).await),
        Err(r) => r,
    }
}

async fn permissions_route<R: Runtime>(State(ctx): State<Ctx<R>>, headers: HeaderMap) -> Response {
    match access(&ctx, &headers, 0).await {
        Ok(a) => answer_with(permissions(&a)),
        Err(r) => r,
    }
}
