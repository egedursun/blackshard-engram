use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use serde::Serialize;
use tauri::{ipc::Request, AppHandle, State};

use super::common::{blocking, decoded_header, file_in, now_ms, path_string, persona, raw_body, remove_files_in};
use super::voice::{synthesize, wav_duration_ms};
use crate::chat::{self, store, Backend, ChatSettings, Provider};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

const MAX_TITLE_CHARS: usize = 200;
const MAX_ATTACHMENTS: usize = crate::rules::LOCAL.max_message_files as usize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSendResult {
    pub session: store::Session,
    pub user: store::Message,
    pub assistant: store::Message,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSpeech {
    pub path: String,
    pub duration_ms: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatOverview {
    pub sessions: i64,
    pub messages: i64,
    pub latest: Option<store::Session>,
}

fn valid_session(id: &str) -> AppResult<()> {
    if store::is_id(id) {
        Ok(())
    } else {
        Err(AppError::Validation(crate::t!("core.commands.chat.session_not_found")))
    }
}

fn valid_message(id: &str) -> AppResult<()> {
    if store::is_id(id) {
        Ok(())
    } else {
        Err(AppError::Validation(crate::t!("core.commands.chat.message_not_found")))
    }
}

fn audio_dir(tenant: &UserData, session_id: &str) -> AppResult<PathBuf> {
    valid_session(session_id)?;
    Ok(chat::chat_dir(tenant).join("audio").join(session_id))
}

fn finished_reply(tenant: &UserData, message_id: &str) -> AppResult<store::Message> {
    let message = store::get_message(&*tenant.conn()?, message_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.message_not_found")))?;
    if message.role != "assistant" || message.status == "streaming" {
        return Err(AppError::Validation(crate::t!("core.commands.chat.speak_only_done")));
    }
    Ok(message)
}

fn load_settings(tenant: &Arc<UserData>) -> impl std::future::Future<Output = AppResult<ChatSettings>> {
    let data = Arc::clone(tenant);
    blocking(move || chat::load_settings(&data))
}

pub(crate) async fn backend_for(state: &AppState, tenant: &Arc<UserData>, settings: &ChatSettings, caller: crate::agent::Caller) -> AppResult<Backend> {
    if state.runtime(&tenant.profile_id).is_none() {
        return Err(AppError::Validation(crate::t!("core.serve.signed_out")));
    }
    build_backend(state, tenant, settings, Some(caller), None).await
}

pub(crate) async fn memory_backend(state: &AppState, tenant: &Arc<UserData>, settings: &ChatSettings) -> AppResult<Backend> {
    build_backend(state, tenant, settings, None, None).await
}

pub(crate) async fn specter_memory_backend(state: &AppState, tenant: &Arc<UserData>, settings: &ChatSettings, scope: &crate::search::specter_scope::SpecterScope) -> AppResult<Backend> {
    build_backend(state, tenant, settings, None, Some(scope)).await
}

async fn extra_tools_url(state: &AppState, tenant: &Arc<UserData>, caller: Option<&crate::agent::Caller>) -> AppResult<Option<String>> {
    match caller {
        Some(caller) => state.tools_for(&tenant.profile_id)?.endpoint_for(tenant, caller).await,
        None => Ok(None),
    }
}

async fn codex_choice(state: &AppState, exe: &std::path::Path, home: &chat::engine::Home, settings: &ChatSettings) -> AppResult<(String, String)> {
    let catalog = state.chat.codex_catalog(exe, home).await;
    let chosen = if settings.codex_model.is_empty() { catalog.first() } else { catalog.iter().find(|m| m.id == settings.codex_model) };
    let model = match (&chosen, settings.codex_model.is_empty()) {
        (Some(m), _) => m.id.clone(),
        (None, false) => settings.codex_model.clone(),
        (None, true) => return Err(AppError::Validation(crate::t!("core.commands.chat.codex_no_model"))),
    };
    let effort = chosen.and_then(|m| chat::api::map_effort(&settings.effort, &m.efforts)).unwrap_or_else(|| settings.effort.clone());
    Ok((model, effort))
}

async fn grok_choice(state: &AppState, exe: &std::path::Path, home: &chat::engine::Home, settings: &ChatSettings) -> AppResult<String> {
    if !settings.grok_model.is_empty() {
        return Ok(settings.grok_model.clone());
    }
    let catalog = state.chat.grok_catalog(exe, home).await;
    catalog.iter().find(|m| m.default).or(catalog.first()).map(|m| m.id.clone()).ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.grok_no_model")))
}

async fn api_choice(state: &AppState, tenant: &Arc<UserData>, settings: &ChatSettings) -> AppResult<(chat::api::Endpoint, Option<chat::api::ApiModel>)> {
    if settings.api_model.is_empty() {
        return Err(AppError::Validation(crate::t!("core.commands.chat.api_model_first")));
    }
    let endpoint = state.chat.gateway.ensure(tenant, &state.models_dir).await?;
    let info = state.chat.gateway.models(tenant, &state.models_dir, false).await.ok().and_then(|list| list.into_iter().find(|m| m.id == settings.api_model));
    Ok((endpoint, info))
}

pub(crate) async fn helper_backend(state: &AppState, tenant: &Arc<UserData>, settings: &ChatSettings) -> AppResult<chat::TitleBackend> {
    #[cfg(test)]
    if let Some(endpoint) = test_model::endpoint(&tenant.profile_id) {
        return Ok(chat::TitleBackend::Api { endpoint, model: "test/model".into(), info: None });
    }
    match settings.provider {
        Provider::Claude => {
            let exe = chat::claude::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.claude_missing_hint")))?;
            Ok(chat::TitleBackend::Claude { exe, model: settings.model.clone() })
        }
        Provider::Codex => {
            let exe = chat::codex::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.codex_missing_hint")))?;
            let (model, _) = codex_choice(state, &exe, &chat::engine::Home::of(tenant), settings).await?;
            Ok(chat::TitleBackend::Codex { exe, model })
        }
        Provider::Grok => {
            let exe = chat::grok::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.grok_missing_hint")))?;
            let model = grok_choice(state, &exe, &chat::engine::Home::of(tenant), settings).await?;
            Ok(chat::TitleBackend::Grok { exe, model })
        }
        Provider::Api => {
            let (endpoint, info) = api_choice(state, tenant, settings).await?;
            Ok(chat::TitleBackend::Api { endpoint, model: settings.api_model.clone(), info })
        }
    }
}

async fn build_backend(state: &AppState, tenant: &Arc<UserData>, settings: &ChatSettings, caller: Option<crate::agent::Caller>, specter: Option<&crate::search::specter_scope::SpecterScope>) -> AppResult<Backend> {
    #[cfg(test)]
    if let Some(endpoint) = test_model::endpoint(&tenant.profile_id) {
        let memory = crate::search::photo_mcp::PhotoTools::new(std::sync::Arc::new(test_model::NoMemory));
        let tools = Arc::new(match caller {
            Some(caller) => state.tools_for(&tenant.profile_id)?.toolbox(memory, tenant, caller),
            None => crate::tools::Toolbox::memory_only(memory),
        });
        return Ok(Backend::Api { endpoint, model: "test/model".into(), info: None, tools, _keep: None });
    }
    let keep: chat::Keep = match (&caller, specter) {
        (Some(caller), None) => {
            let viewer = caller.viewer(&*tenant.conn()?)?;
            let own = viewer.key().filter(|_| crate::tools::registry::agent_memory_enabled(tenant));
            match viewer.specters {
                Some(selection) => Some(state.search.specter_scope_as(&tenant.profile_id, &selection, own.as_deref()).await?),
                None => None,
            }
        }
        _ => None,
    };
    let specter = specter.or(keep.as_deref());
    #[cfg(test)]
    let test_memory = test_model::memory_url(&tenant.profile_id);
    let memory = || match (specter, caller.as_ref()) {
        #[cfg(test)]
        _ if test_memory.is_some() => Ok(test_memory.clone().unwrap_or_default()),
        (Some(scope), caller) => Ok(scope.url_for(caller)),
        (None, Some(caller)) => state.search.mcp_url_as(&tenant.profile_id, caller).ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.memory_not_ready"))),
        (None, None) => state.search.mcp_url_for(&tenant.profile_id).ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.memory_not_ready"))),
    };
    if caller.is_some() {
        state.tools_for(&tenant.profile_id)?.prepare(tenant).await;
    }
    let names = || {
        let tools: Vec<String> = match caller.as_ref() {
            Some(c) => state.tools_for(&tenant.profile_id).map(|hub| hub.catalog_for(tenant, c).into_iter().map(|e| e.tool.name.to_string()).collect()).unwrap_or_default(),
            None => Vec::new(),
        };
        chat::names::ToolNames::new(crate::search::photo_mcp::PhotoTools::names(), tools)
    };
    match settings.provider {
        Provider::Claude => {
            let exe = chat::claude::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.claude_missing_hint")))?;
            let mcp_url = memory()?;
            Ok(Backend::Claude { exe, mcp_url, tools_url: extra_tools_url(state, tenant, caller.as_ref()).await?, home: chat::engine::Home::of(tenant), names: names(), _keep: keep })
        }
        Provider::Codex => {
            let exe = chat::codex::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.codex_missing_hint")))?;
            let home = chat::engine::Home::of(tenant);
            let (model, effort) = codex_choice(state, &exe, &home, settings).await?;
            let mcp_url = memory()?;
            Ok(Backend::Codex { exe, mcp_url, tools_url: extra_tools_url(state, tenant, caller.as_ref()).await?, model, effort, home, names: names(), _keep: keep })
        }
        Provider::Grok => {
            let exe = chat::grok::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.grok_missing_hint")))?;
            let home = chat::engine::Home::of(tenant);
            let model = grok_choice(state, &exe, &home, settings).await?;
            let mcp_url = memory()?;
            Ok(Backend::Grok { exe, mcp_url, tools_url: extra_tools_url(state, tenant, caller.as_ref()).await?, model, effort: settings.effort.clone(), home, names: names(), _keep: keep })
        }
        Provider::Api => {
            let tools = match specter {
                Some(scope) => scope.tools(),
                None => state.search.memory_tools_for(&tenant.profile_id).ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.memory_not_ready")))?,
            };
            let (endpoint, info) = api_choice(state, tenant, settings).await?;
            if let Some(m) = info.as_ref().filter(|m| !m.tools) {
                return Err(AppError::Validation(crate::t!("core.commands.chat.model_no_tools", model = m.name)));
            }
            let tools = Arc::new(match caller {
                Some(caller) => state.tools_for(&tenant.profile_id)?.toolbox(tools.with_caller(caller.clone()), tenant, caller),
                None => crate::tools::Toolbox::memory_only(tools),
            });
            Ok(Backend::Api { endpoint, model: settings.api_model.clone(), info, tools, _keep: keep })
        }
    }
}

fn into_room(data: &UserData, session: &str, specter: Option<&str>, stored: &serde_json::Value) -> Option<String> {
    let conn = data.conn().ok()?;
    let selection = crate::specters::session_selection(&conn, session).ok().flatten().or_else(|| specter.map(|s| vec![s.to_string()]))?;
    if !crate::tools::SpecterGate::of(&conn, &selection).ok()?.workspace {
        return None;
    }
    let folder = crate::tools::computer::room::folder(data, session)?.join("files");
    let mut names = Vec::new();
    for item in stored.get("attachments")?.as_array()? {
        let Some(id) = item.get("id").and_then(serde_json::Value::as_str) else { continue };
        let Some(from) = crate::agent::get_any(&conn, id).ok().flatten().and_then(|r| crate::agent::file_path(data, &r)) else { continue };
        let name = item.get("name").and_then(serde_json::Value::as_str).map(|n| n.rsplit(['/', '\\']).next().unwrap_or(n).to_string()).filter(|n| !n.is_empty() && n != "." && n != "..").or_else(|| from.file_name().map(|n| n.to_string_lossy().into_owned()))?;
        if fs::create_dir_all(&folder).is_err() {
            return None;
        }
        let mut target = folder.join(&name);
        let mut n = 2;
        while target.exists() {
            let stem = std::path::Path::new(&name).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            let ext = std::path::Path::new(&name).extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
            target = folder.join(format!("{stem} ({n}){ext}"));
            n += 1;
        }
        if fs::copy(&from, &target).is_ok() {
            names.push(target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
        }
    }
    (!names.is_empty()).then(|| crate::t!("ai.workspace.attached", names = names.join(", "), folder = folder.display()))
}

pub(crate) fn incoming_selection(tenant: &UserData, session_id: &str, origin: Option<&serde_json::Value>) -> AppResult<Option<Vec<String>>> {
    let thread = crate::collective::threads::thread_of_session(&*tenant.conn()?, session_id)?.filter(|t| t.direction == "in");
    let kind = origin.and_then(|o| o.get("kind")).and_then(serde_json::Value::as_str);
    let listed = origin.and_then(|o| o.get("specters")).and_then(serde_json::Value::as_array).map(|l| l.iter().filter_map(serde_json::Value::as_str).map(str::to_string).collect::<Vec<_>>()).filter(|l| !l.is_empty());
    Ok(match (thread, kind) {
        (_, Some("collective")) => Some(listed.ok_or_else(|| AppError::Validation(crate::t!("core.collective.talk.unreachable")))?),
        (Some(_), Some("trigger")) if listed.is_some() => listed,
        (Some(thread), _) => Some(thread.specters),
        (None, _) => None,
    })
}

fn choose_specter(tenant: &UserData, settings: &ChatSettings, session_id: &str) -> AppResult<Option<String>> {
    let conn = tenant.conn()?;
    let choice = crate::specters::chat_choice(&conn, settings)?.map(|s| s.id);
    crate::specters::set_session_selection(&conn, session_id, choice.as_ref().map(std::slice::from_ref))?;
    Ok(choice)
}

fn attachment_title(stored: &serde_json::Value) -> Option<String> {
    let names: Vec<&str> = stored.get("attachments")?.as_array()?.iter().filter_map(|a| a.get("name").and_then(serde_json::Value::as_str)).collect();
    (!names.is_empty()).then(|| crate::t!("core.commands.chat.attachments_title", names = names.join(", ")))
}

fn streaming_reply<'a>(session_id: &'a str, parent: Option<&'a str>, model: &'a str, provider: &'a str, content: &'a serde_json::Value) -> store::NewMessage<'a> {
    store::NewMessage { session_id, role: "assistant", content, status: "streaming", parent_session: parent, model: Some(model), provider: Some(provider), now: now_ms() }
}

#[crate::command]
pub async fn chat_settings_get(state: State<'_, AppState>) -> AppResult<ChatSettings> {
    let tenant = state.active_data()?;
    load_settings(&tenant).await
}

#[crate::command]
pub async fn chat_settings_set<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, settings: ChatSettings) -> AppResult<ChatSettings> {
    let tenant = state.active_data()?;
    let before = chat::load_settings(&tenant).ok().and_then(|s| crate::collective::presence::model_of(&s));
    let data = Arc::clone(&tenant);
    let saved = blocking(move || chat::save_settings(&data, settings)).await?;
    if crate::collective::presence::model_of(&saved) != before {
        let _ = crate::collective::presence::push(&state, &tenant, true, false).await;
    }
    crate::alerts::emit_active(&app, crate::serve::STATUS_EVENT, ());
    crate::alerts::emit_active(&app, chat::SETTINGS_EVENT, ());
    Ok(saved)
}

#[crate::command]
pub async fn chat_list_sessions(state: State<'_, AppState>) -> AppResult<Vec<store::Session>> {
    let tenant = state.active_data()?;
    blocking(move || store::list_sessions(&*tenant.conn()?)).await
}

#[crate::command]
pub async fn chat_sessions_page(state: State<'_, AppState>, query: Option<String>, offset: usize, limit: usize, tab: Option<String>) -> AppResult<store::SessionPage> {
    let tenant = state.active_data()?;
    blocking(move || store::sessions_page_in(&*tenant.conn()?, Some(tab.as_deref().unwrap_or("own")), query.as_deref(), offset, limit)).await
}

#[crate::command]
pub async fn chat_mark_read(state: State<'_, AppState>, session_id: String) -> AppResult<i64> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        store::mark_read(&conn, &session_id, now_ms())?;
        store::unread_count(&conn)
    })
    .await
}

#[crate::command]
pub async fn chat_unread_outgoing(state: State<'_, AppState>) -> AppResult<i64> {
    let tenant = state.active_data()?;
    blocking(move || store::unread_outgoing(&*tenant.conn()?)).await
}

#[crate::command]
pub async fn chat_unread_count(state: State<'_, AppState>) -> AppResult<i64> {
    let tenant = state.active_data()?;
    blocking(move || store::unread_count(&*tenant.conn()?)).await
}

#[crate::command]
pub async fn chat_get_session(state: State<'_, AppState>, session_id: String) -> AppResult<Option<store::Session>> {
    let tenant = state.active_data()?;
    blocking(move || store::get_session(&*tenant.conn()?, &session_id)).await
}

#[crate::command]
pub async fn chat_empty_session(state: State<'_, AppState>) -> AppResult<Option<store::Session>> {
    let tenant = state.active_data()?;
    blocking(move || store::empty_session(&*tenant.conn()?)).await
}

#[crate::command]
pub async fn chat_running(state: State<'_, AppState>) -> AppResult<Vec<String>> {
    state.active_data()?;
    Ok(state.active_profile_id()?.map(|profile| state.chat.running_sessions(&profile)).unwrap_or_default())
}

#[crate::command]
pub async fn chat_create_session(state: State<'_, AppState>) -> AppResult<store::Session> {
    let tenant = state.active_data()?;
    blocking(move || store::create_session(&*tenant.conn()?, &chat::default_title(), now_ms())).await
}

#[crate::command]
pub async fn chat_rename_session(state: State<'_, AppState>, session_id: String, title: String) -> AppResult<()> {
    valid_session(&session_id)?;
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
        return Err(AppError::Validation(crate::t!("core.commands.chat.title_length")));
    }
    let tenant = state.active_data()?;
    blocking(move || store::rename_session(&*tenant.conn()?, &session_id, &title, now_ms())).await
}

#[crate::command]
pub async fn chat_set_speaker<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, session_id: String, speaker: Option<String>) -> AppResult<store::Session> {
    valid_session(&session_id)?;
    if speaker.as_deref().map(|s| s.trim().chars().count() > crate::agent::MAX_SPEAKER).unwrap_or(false) {
        return Err(AppError::Validation(crate::t!("core.commands.chat.speaker_length", max = crate::agent::MAX_SPEAKER)));
    }
    let tenant = state.active_data()?;
    let owner = tenant.profile_id.clone();
    let (session, changed) = blocking(move || {
        let conn = tenant.conn()?;
        if crate::collective::threads::thread_of_session(&conn, &session_id)?.is_some() {
            return Err(AppError::Validation(crate::t!("core.collective.talk.locked")));
        }
        let change = crate::agent::set_session_speaker(&conn, &session_id, speaker.as_deref(), true, now_ms())?;
        let session = store::get_session(&conn, &session_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.session_not_found")))?;
        Ok((session, change == crate::agent::SpeakerChange::Changed))
    })
    .await?;
    if changed {
        state.search.agent_changed();
        crate::alerts::emit_for(&app, &owner, chat::SESSION_EVENT, session.clone());
        crate::alerts::emit_active(&app, crate::agent::CHANGED_EVENT, ());
    }
    Ok(session)
}

#[crate::command]
pub async fn chat_discard_attachment(state: State<'_, AppState>, session_id: String, attachment_id: String) -> AppResult<()> {
    valid_session(&session_id)?;
    let tenant = state.active_data()?;
    blocking(move || chat::discard(&tenant, &session_id, &attachment_id)).await
}

pub(crate) fn remove_session(tenant: &UserData, session_id: &str) -> AppResult<()> {
    let engines = {
        let conn = tenant.conn()?;
        let engines = store::engine_sessions(&conn, session_id, 0)?;
        crate::agent::delete_for_session(&conn, session_id)?;
        store::delete_session(&conn, session_id)?;
        engines
    };
    let dir = chat::chat_dir(tenant);
    tauri::async_runtime::spawn(chat::engine::forget(engines, chat::transcript_dirs(tenant), chat::engine::Home::of(tenant)));
    chat::clear_staging(tenant, Some(session_id));
    let _ = fs::remove_dir_all(dir.join("audio").join(session_id));
    crate::tools::computer::room::remove(tenant, session_id);
    Ok(())
}

#[crate::command]
pub async fn chat_delete_session(app: AppHandle, state: State<'_, AppState>, session_id: String) -> AppResult<()> {
    valid_session(&session_id)?;
    state.chat.stop(&session_id);
    state.active_tools()?.end_session(&session_id);
    let tenant = state.active_data()?;
    let _ = crate::collective::outgoing::forget_session(&state, &tenant, &session_id).await;
    if crate::collective::load(&state, &tenant.profile_id).started {
        crate::collective::offers::kick(&app, Arc::clone(&tenant));
    }
    if let Ok(conn) = tenant.conn() {
        crate::collective::work::forget_conversation(&conn, &session_id)?;
        if let Ok(Some(thread)) = crate::collective::threads::thread_of_session(&conn, &session_id) {
            if thread.kind == "h2a" {
                let _ = crate::collective::threads::set_saved(&conn, &thread.peer, false, now_ms());
            }
        }
    }
    blocking(move || remove_session(&tenant, &session_id)).await?;
    state.search.agent_changed();
    crate::alerts::emit_active(&app, crate::agent::CHANGED_EVENT, ());
    Ok(())
}

#[crate::command]
pub async fn chat_messages(state: State<'_, AppState>, session_id: String) -> AppResult<Vec<store::Message>> {
    valid_session(&session_id)?;
    let tenant = state.active_data()?;
    let chat = std::sync::Arc::clone(&state.chat);
    blocking(move || {
        let dir = audio_dir(&tenant, &session_id)?;
        let mut list = store::messages(&*tenant.conn()?, &session_id)?;
        for m in &mut list {
            if m.status == "streaming" {
                if let Some(content) = chat.live(&m.id) {
                    m.content = content;
                }
            }
            m.audio_file = m.audio_file.take().and_then(|f| file_in(&dir, &f).ok()).map(|p| path_string(&p));
            chat::resolve_paths(&tenant, &mut m.content);
        }
        Ok(list)
    })
    .await
}

#[crate::command]
pub async fn chat_attach(state: State<'_, AppState>, request: Request<'_>) -> AppResult<chat::Attachment> {
    let session = decoded_header(&request, "x-session").ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.session_missing")))?;
    valid_session(&session)?;
    let name = decoded_header(&request, "x-file-name").unwrap_or_else(|| crate::t!("core.commands.chat.default_file_name"));
    let mime = decoded_header(&request, "x-mime").unwrap_or_default();
    let bytes = raw_body(&request, || crate::t!("core.commands.file.raw_body"))?;
    let tenant = state.active_data()?;
    blocking(move || {
        if store::get_session(&*tenant.conn()?, &session)?.is_none() {
            return Err(AppError::Validation(crate::t!("core.commands.chat.session_not_found")));
        }
        chat::attach(&tenant, &session, &name, &mime, &bytes)
    })
    .await
}

#[crate::command]
pub async fn chat_send<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, session_id: String, text: String, attachments: Vec<String>, artifact: Option<chat::Focus>) -> AppResult<ChatSendResult> {
    let tenant = state.active_data()?;
    if crate::collective::threads::thread_of_session(&*tenant.conn()?, &session_id)?.is_some_and(|t| t.direction == "in") {
        return Err(AppError::Validation(crate::t!("core.collective.talk.read_only")));
    }
    send(&app, &state, session_id, text, attachments, artifact, None).await
}

pub(crate) async fn send<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, session_id: String, text: String, attachments: Vec<String>, artifact: Option<chat::Focus>, origin: Option<serde_json::Value>) -> AppResult<ChatSendResult> {
    let tenant = state.active_data()?;
    send_as(app, state, tenant, session_id, text, attachments, artifact, origin).await
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn send_as<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, session_id: String, text: String, attachments: Vec<String>, artifact: Option<chat::Focus>, origin: Option<serde_json::Value>) -> AppResult<ChatSendResult> {
    send_via(app, state, tenant, session_id, text, attachments, artifact, origin, chat::Via::App).await
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn send_via<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, session_id: String, text: String, attachments: Vec<String>, artifact: Option<chat::Focus>, origin: Option<serde_json::Value>, via: chat::Via) -> AppResult<ChatSendResult> {
    let app = app.clone();
    valid_session(&session_id)?;
    if state.runtime(&tenant.profile_id).is_none() {
        return Err(AppError::Validation(crate::t!("core.serve.signed_out")));
    }
    let text = text.trim().to_string();
    if text.is_empty() && attachments.is_empty() {
        return Err(AppError::Validation(crate::t!("core.commands.chat.empty_message")));
    }
    if text.chars().count() > crate::rules::LOCAL.message_chars as usize {
        return Err(AppError::Validation(crate::t!("core.commands.chat.message_too_long")));
    }
    if attachments.len() > MAX_ATTACHMENTS {
        return Err(AppError::Validation(crate::t!("core.commands.chat.too_many_attachments")));
    }
    let guard = state.chat.begin(&session_id, &tenant.profile_id)?;
    let persona = crate::commands::common::persona_of(state, &tenant.profile_id)?;
    let settings = load_settings(&tenant).await?;
    let bound = origin.as_ref().filter(|o| o.get("kind").and_then(serde_json::Value::as_str) == Some("trigger")).map(|o| o.get("specters").and_then(serde_json::Value::as_array).and_then(|l| l.first()).and_then(serde_json::Value::as_str).unwrap_or("").to_string());
    let choice = match incoming_selection(&tenant, &session_id, origin.as_ref())? {
        Some(list) => {
            crate::specters::set_session_selection(&*tenant.conn()?, &session_id, Some(&list))?;
            list.first().cloned()
        }
        None => match bound {
            Some(specter) => choose_specter(&tenant, &ChatSettings { specter, ..settings.clone() }, &session_id)?,
            None => choose_specter(&tenant, &settings, &session_id)?,
        },
    };
    let backend = backend_for(state, &tenant, &settings, crate::agent::Caller::Chat(session_id.clone())).await?;
    let provider = backend.provider();
    let model_label = backend.model_label(&settings);
    let data = Arc::clone(&tenant);
    let sid = session_id.clone();
    let title_text = text.clone();
    let query = text.clone();
    let attached = !attachments.is_empty();
    let (session, user, assistant, input, history, provisional) = blocking(move || {
        let (mut stored, mut input) = chat::prepare_turn(&data, &sid, &text, &attachments, artifact.as_ref())?;
        if let Some(note) = into_room(&data, &sid, choice.as_deref(), &stored) {
            input.text = format!("{}\n\n{note}", input.text);
        }
        if let Some(origin) = origin {
            input.text = format!("{}\n\n{}", chat::origin_note(&origin), input.text);
            stored["origin"] = origin;
        }
        let conn = data.conn()?;
        let session = store::get_session(&conn, &sid)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.session_not_found")))?;
        let mut provisional = None;
        if chat::is_default_title(&session.title) && session.message_count == 0 {
            let first = if text.is_empty() { attachment_title(&stored).unwrap_or_else(chat::default_title) } else { chat::title_from(&text) };
            store::rename_session(&conn, &sid, &first, now_ms())?;
            provisional = Some(first);
        }
        let parent = store::resumable_session(&conn, &sid, provider.as_str(), None)?;
        let user = store::insert_message(&conn, store::NewMessage { session_id: &sid, role: "user", content: &stored, status: "done", parent_session: None, model: None, provider: None, now: now_ms() })?;
        let history = chat::history(&conn, &sid, user.seq)?;
        let empty = serde_json::json!({ "blocks": [] });
        let mut assistant = store::insert_message(&conn, streaming_reply(&sid, parent.as_deref(), &model_label, provider.as_str(), &empty))?;
        store::set_message_specter(&conn, &assistant.id, choice.as_deref())?;
        assistant.specter = choice;
        let session = store::get_session(&conn, &sid)?.ok_or_else(|| AppError::Internal(crate::t!("core.commands.chat.session_unreadable")))?;
        Ok((session, user, assistant, input, history, provisional))
    })
    .await?;
    if attached {
        state.search.agent_changed_for(&tenant.profile_id);
        crate::alerts::emit_for(&app, &tenant.profile_id, crate::agent::CHANGED_EVENT, ());
        crate::tools::listen::kick(&app);
    }
    if let Some(provisional) = provisional {
        let source = if title_text.is_empty() { provisional.clone() } else { title_text };
        chat::spawn_title(app.clone(), Arc::clone(&tenant), chat::title_backend(&backend, &settings), session_id.clone(), source, provisional);
    }
    chat::spawn_turn(chat::TurnContext { app, data: tenant, backend, settings, persona, guard, query, via }, session_id, assistant.clone(), input, history);
    Ok(ChatSendResult { session, user, assistant })
}

#[crate::command]
pub async fn chat_retry<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, message_id: String, restore_files: Option<bool>) -> AppResult<store::Message> {
    valid_message(&message_id)?;
    let tenant = state.active_data()?;
    let data = Arc::clone(&tenant);
    let (target, user) = blocking(move || {
        let conn = data.conn()?;
        let target = store::get_message(&conn, &message_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.message_not_found")))?;
        if target.role != "assistant" {
            return Err(AppError::Validation(crate::t!("core.commands.chat.retry_only_replies")));
        }
        let all = store::messages(&conn, &target.session_id)?;
        if all.last().map(|m| m.id.as_str()) != Some(target.id.as_str()) {
            return Err(AppError::Validation(crate::t!("core.commands.chat.retry_only_last")));
        }
        let user = all.iter().rev().find(|m| m.role == "user" && m.seq < target.seq).cloned().ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.retry_no_question")))?;
        Ok((target, user))
    })
    .await?;
    let guard = state.chat.begin(&target.session_id, &tenant.profile_id)?;
    let persona = persona(&state)?;
    let settings = load_settings(&tenant).await?;
    let bound = user.content.get("origin").filter(|o| o.get("kind").and_then(serde_json::Value::as_str) == Some("trigger")).map(|o| o.get("specters").and_then(serde_json::Value::as_array).and_then(|l| l.first()).and_then(serde_json::Value::as_str).unwrap_or("").to_string());
    let choice = match incoming_selection(&tenant, &target.session_id, user.content.get("origin"))? {
        Some(list) => {
            crate::specters::set_session_selection(&*tenant.conn()?, &target.session_id, Some(&list))?;
            list.first().cloned()
        }
        None => match bound {
            Some(specter) => choose_specter(&tenant, &ChatSettings { specter, ..settings.clone() }, &target.session_id)?,
            None => choose_specter(&tenant, &settings, &target.session_id)?,
        },
    };
    let backend = backend_for(&state, &tenant, &settings, crate::agent::Caller::Chat(target.session_id.clone())).await?;
    let provider = backend.provider();
    let model_label = backend.model_label(&settings);
    let data = Arc::clone(&tenant);
    let session_id = target.session_id.clone();
    let emitter = app.clone();
    let query = user.content.get("text").and_then(serde_json::Value::as_str).unwrap_or("").to_string();
    let (assistant, input, history) = blocking(move || {
        let input = chat::input_for(&data, &target.session_id, &user.content)?;
        let transcripts = chat::transcript_dirs(&data);
        let conn = data.conn()?;
        let parent = store::resumable_session(&conn, &target.session_id, provider.as_str(), Some(target.seq))?;
        let history = chat::history(&conn, &target.session_id, user.seq)?;
        let discarded = store::engine_sessions(&conn, &target.session_id, target.seq)?;
        tauri::async_runtime::spawn(chat::engine::forget(discarded, transcripts, chat::engine::Home::of(&data)));
        if restore_files.unwrap_or(true) {
            crate::tools::computer::checkpoints::restore(&conn, &target.session_id, target.created_at)?;
        } else {
            crate::tools::computer::checkpoints::discard(&conn, &target.session_id, target.created_at)?;
        }
        let dropped: Vec<String> = store::messages(&conn, &target.session_id)?.into_iter().filter(|m| m.seq >= target.seq).map(|m| m.id).collect();
        let audio = store::delete_from(&conn, &target.session_id, target.seq)?;
        crate::agent::invalidate_summary(&conn, &target.session_id, target.seq)?;
        let reverted = crate::agent::artifacts::rollback_messages(&conn, &dropped, now_ms())?;
        for gone in crate::agent::drawings::rollback_messages(&data, &conn, &dropped)? {
            crate::alerts::emit_active(&emitter, crate::agent::drawings::CHANGED_EVENT, serde_json::json!({ "id": gone.id, "sessionId": gone.session_id, "messageId": gone.message_id }));
            crate::alerts::emit_active(&emitter, crate::agent::CHANGED_EVENT, ());
        }
        for gone in crate::agent::songs::rollback_messages(&data, &conn, &dropped)? {
            crate::alerts::emit_active(&emitter, crate::agent::songs::CHANGED_EVENT, serde_json::json!({ "id": gone.id, "sessionId": gone.session_id, "messageId": gone.message_id }));
            crate::alerts::emit_active(&emitter, crate::agent::CHANGED_EVENT, ());
        }
        if !reverted.is_empty() {
            crate::alerts::emit_active(&emitter, crate::agent::CHANGED_EVENT, ());
        }
        for change in reverted {
            let _ = crate::agent::artifacts::mirror(&data, &conn, &change.id);
            crate::alerts::emit_active(&emitter, crate::agent::artifacts::CHANGED_EVENT, change);
        }
        remove_files_in(&audio_dir(&data, &target.session_id)?, audio);
        let empty = serde_json::json!({ "blocks": [] });
        let mut assistant = store::insert_message(&conn, streaming_reply(&target.session_id, parent.as_deref(), &model_label, provider.as_str(), &empty))?;
        store::set_message_specter(&conn, &assistant.id, choice.as_deref())?;
        assistant.specter = choice;
        Ok((assistant, input, history))
    })
    .await?;
    state.search.agent_changed();
    chat::spawn_turn(chat::TurnContext { app, data: tenant, backend, settings, persona, guard, query, via: chat::Via::App }, session_id, assistant.clone(), input, history);
    Ok(assistant)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RewindPreview {
    pub files: Vec<String>,
    pub messages: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rewound {
    pub text: String,
    pub restored: Vec<String>,
}

#[derive(Debug, Clone, Copy, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum RewindMode {
    Both,
    Chat,
    Files,
}

pub(crate) fn rewind_preview_in(conn: &rusqlite::Connection, message_id: &str) -> AppResult<(String, RewindPreview)> {
    valid_message(message_id)?;
    let target = store::get_message(conn, message_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.message_not_found")))?;
    let files = crate::tools::computer::checkpoints::changed_since(conn, &target.session_id, target.created_at)?;
    let messages = store::messages(conn, &target.session_id)?.into_iter().filter(|m| m.seq >= target.seq).count();
    Ok((target.session_id, RewindPreview { files, messages }))
}

#[crate::command]
pub async fn chat_rewind_preview(state: State<'_, AppState>, message_id: String) -> AppResult<RewindPreview> {
    let tenant = state.active_data()?;
    blocking(move || rewind_preview_in(&*tenant.conn()?, &message_id).map(|(_, preview)| preview)).await
}

pub(crate) async fn rewind_in<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, message_id: String, mode: RewindMode) -> AppResult<Rewound> {
    valid_message(&message_id)?;
    let session = blocking({
        let tenant = Arc::clone(&tenant);
        let id = message_id.clone();
        move || store::get_message(&*tenant.conn()?, &id)?.map(|m| m.session_id).ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.message_not_found")))
    })
    .await?;
    if state.chat.is_running(&session) {
        return Err(AppError::Validation(crate::t!("core.commands.chat.rewind_running")));
    }
    let emitter = app.clone();
    let profile = tenant.profile_id.clone();
    let rewound = blocking(move || {
        let transcripts = chat::transcript_dirs(&tenant);
        let conn = tenant.conn()?;
        let target = store::get_message(&conn, &message_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.message_not_found")))?;
        if target.role != "user" {
            return Err(AppError::Validation(crate::t!("core.commands.chat.rewind_only_questions")));
        }
        if crate::collective::threads::thread_of_session(&conn, &target.session_id)?.is_some() {
            return Err(AppError::Validation(crate::t!("core.collective.talk.locked")));
        }
        let restored = if mode != RewindMode::Chat { crate::tools::computer::checkpoints::restore(&conn, &target.session_id, target.created_at)? } else { Vec::new() };
        if mode != RewindMode::Files {
            crate::tools::computer::checkpoints::discard(&conn, &target.session_id, target.created_at)?;
            let discarded = store::engine_sessions(&conn, &target.session_id, target.seq)?;
            tauri::async_runtime::spawn(chat::engine::forget(discarded, transcripts, chat::engine::Home::of(&tenant)));
            let dropped: Vec<String> = store::messages(&conn, &target.session_id)?.into_iter().filter(|m| m.seq >= target.seq).map(|m| m.id).collect();
            let audio = store::delete_from(&conn, &target.session_id, target.seq)?;
            crate::agent::invalidate_summary(&conn, &target.session_id, target.seq)?;
            for change in crate::agent::artifacts::rollback_messages(&conn, &dropped, now_ms())? {
                let _ = crate::agent::artifacts::mirror(&tenant, &conn, &change.id);
                crate::alerts::emit_for(&emitter, &tenant.profile_id, crate::agent::artifacts::CHANGED_EVENT, change);
            }
            for gone in crate::agent::drawings::rollback_messages(&tenant, &conn, &dropped)? {
                crate::alerts::emit_for(&emitter, &tenant.profile_id, crate::agent::drawings::CHANGED_EVENT, serde_json::json!({ "id": gone.id, "sessionId": gone.session_id, "messageId": gone.message_id }));
            }
            for gone in crate::agent::songs::rollback_messages(&tenant, &conn, &dropped)? {
                crate::alerts::emit_for(&emitter, &tenant.profile_id, crate::agent::songs::CHANGED_EVENT, serde_json::json!({ "id": gone.id, "sessionId": gone.session_id, "messageId": gone.message_id }));
            }
            remove_files_in(&audio_dir(&tenant, &target.session_id)?, audio);
            if let Ok(Some(session)) = store::get_session(&conn, &target.session_id) {
                crate::alerts::emit_for(&emitter, &tenant.profile_id, chat::SESSION_EVENT, session);
            }
        }
        let text = target.content.get("text").and_then(serde_json::Value::as_str).unwrap_or("").to_string();
        Ok(Rewound { text, restored })
    })
    .await?;
    state.search.agent_changed_for(&profile);
    crate::alerts::emit_for(app, &profile, crate::agent::CHANGED_EVENT, ());
    Ok(rewound)
}

pub(crate) async fn restore_files_since<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, session: String, since: i64) -> AppResult<Vec<String>> {
    if state.chat.is_running(&session) {
        return Err(AppError::Validation(crate::t!("core.commands.chat.rewind_running")));
    }
    let profile = tenant.profile_id.clone();
    let restored = blocking(move || crate::tools::computer::checkpoints::restore(&*tenant.conn()?, &session, since)).await?;
    state.search.agent_changed_for(&profile);
    crate::alerts::emit_for(app, &profile, crate::agent::CHANGED_EVENT, ());
    Ok(restored)
}

#[crate::command]
pub async fn chat_rewind<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, message_id: String, mode: RewindMode) -> AppResult<Rewound> {
    let tenant = state.active_data()?;
    rewind_in(&app, &state, tenant, message_id, mode).await
}

#[crate::command]
pub async fn chat_stop(state: State<'_, AppState>, session_id: String) -> AppResult<()> {
    state.chat.stop(&session_id);
    Ok(())
}

#[crate::command]
pub async fn chat_speak<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, message_id: String) -> AppResult<ChatSpeech> {
    valid_message(&message_id)?;
    let tenant = state.active_data()?;
    let inner = state.clone_inner();
    blocking(move || speak_reply(&app, &inner, &tenant, &message_id)).await
}

pub(crate) fn speak_reply<R: tauri::Runtime>(app: &AppHandle<R>, inner: &Arc<crate::state::Inner>, tenant: &Arc<UserData>, message_id: &str) -> AppResult<ChatSpeech> {
    let _job = inner.talk_job.lock().unwrap_or_else(|e| e.into_inner());
    let message = finished_reply(tenant, message_id)?;
    let dir = audio_dir(tenant, &message.session_id)?;
    fs::create_dir_all(&dir)?;
    let file_name = format!("{}.wav", message.id);
    let output = dir.join(&file_name);
    if message.audio_file.is_some() && output.is_file() {
        return Ok(ChatSpeech { path: path_string(&output), duration_ms: wav_duration_ms(&output)? });
    }
    let text = chat::speech_text(&message.content);
    if text.is_empty() {
        return Err(AppError::Validation(crate::t!("core.commands.chat.speak_no_text")));
    }
    let staging = dir.join(format!("{}.{}.part.wav", message.id, store::new_id()));
    let parts_dir = talk_dir(&dir, &message.id).join("parts");
    let _ = fs::remove_dir_all(&parts_dir);
    fs::create_dir_all(&parts_dir)?;
    let keep_part = |segment: &crate::tts_engine::Segment| {
        let _ = fs::copy(&segment.path, parts_dir.join(format!("{:04}.wav", segment.index)));
    };
    let duration_ms = match synthesize(app, inner, tenant, &text, &staging, || crate::t!("core.commands.chat.speak_no_clone"), keep_part) {
        Ok(duration) => duration,
        Err(err) => {
            let _ = fs::remove_file(&staging);
            return Err(err);
        }
    };
    fs::rename(&staging, &output)?;
    let _ = fs::remove_file(output.with_extension("json"));
    store::set_audio(&*tenant.conn()?, &message.id, &file_name)?;
    Ok(ChatSpeech { path: path_string(&output), duration_ms })
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TalkPart {
    pub message_id: String,
    pub index: usize,
    pub total: usize,
    pub path: String,
    pub duration_ms: i64,
    pub emotion: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TalkStage {
    pub message_id: String,
    pub index: usize,
    pub total: usize,
    pub stage: &'static str,
    pub chars: usize,
    pub audio_ms: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatTalk {
    pub parts: Vec<TalkPart>,
    pub audio_path: Option<String>,
}

#[derive(Serialize, serde::Deserialize)]
struct TalkManifest {
    parts: Vec<(String, i64, String)>,
}

fn talk_dir(audio_dir: &std::path::Path, message_id: &str) -> PathBuf {
    audio_dir.join(format!("{message_id}.talk"))
}

fn cached_talk(videos: &std::path::Path, message_id: &str) -> Option<Vec<TalkPart>> {
    let manifest: TalkManifest = serde_json::from_slice(&fs::read(videos.join("manifest.json")).ok()?).ok()?;
    let total = manifest.parts.len();
    manifest
        .parts
        .into_iter()
        .enumerate()
        .map(|(i, (file, duration_ms, emotion))| {
            let path = file_in(videos, &file).ok().filter(|p| p.is_file())?;
            Some(TalkPart { message_id: message_id.to_string(), index: i + 1, total, path: path_string(&path), duration_ms, emotion })
        })
        .collect()
}

type TalkJob = (usize, usize, PathBuf, String);

fn talk_pipeline<R, F>(videos: PathBuf, mut render: R, feed: F) -> AppResult<Vec<TalkPart>>
where
    R: FnMut(&TalkJob, &std::path::Path) -> AppResult<TalkPart> + Send + 'static,
    F: FnOnce(&dyn Fn(TalkJob)) -> AppResult<()>,
{
    let (tx, rx) = std::sync::mpsc::channel::<TalkJob>();
    let (done_tx, done_rx) = std::sync::mpsc::channel::<()>();
    let worker = std::thread::spawn(move || -> AppResult<Vec<TalkPart>> {
        let mut parts = Vec::new();
        for job in rx {
            let file = format!("{:04}.mp4", job.0);
            let part = render(&job, &videos.join(&file))?;
            parts.push((file, part));
            let _ = done_tx.send(());
        }
        let manifest = TalkManifest { parts: parts.iter().map(|(file, p)| (file.clone(), p.duration_ms, p.emotion.clone())).collect() };
        fs::write(videos.join("manifest.json"), serde_json::to_vec(&manifest).map_err(|e| AppError::Internal(e.to_string()))?)?;
        Ok(parts.into_iter().map(|(_, p)| p).collect())
    });
    let send = |job: TalkJob| {
        if tx.send(job).is_ok() {
            let _ = done_rx.recv();
        }
    };
    let fed = feed(&send);
    drop(tx);
    let rendered = worker.join().map_err(|_| AppError::Internal(crate::t!("core.talk.stopped")))?;
    fed?;
    rendered
}

#[crate::command]
pub async fn chat_talk<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, message_id: String) -> AppResult<ChatTalk> {
    valid_message(&message_id)?;
    let tenant = state.active_data()?;
    let inner = state.clone_inner();
    let run = inner.talk_run.load(std::sync::atomic::Ordering::SeqCst);
    blocking(move || talk_reply(&app, &inner, &tenant, &message_id, run)).await
}

pub(crate) fn talk_reply<R: tauri::Runtime>(app: &AppHandle<R>, inner: &Arc<crate::state::Inner>, tenant: &Arc<UserData>, message_id: &str, run: u64) -> AppResult<ChatTalk> {
    let _job = inner.talk_job.lock().unwrap_or_else(|e| e.into_inner());
    if inner.talk_run.load(std::sync::atomic::Ordering::SeqCst) != run {
        return Err(AppError::Cancelled(crate::t!("core.talk.cancelled")));
    }
    let message = finished_reply(tenant, message_id)?;
    let (photo, stamp) = crate::profile_photo::talk_face(tenant)?.ok_or_else(|| AppError::Validation(crate::t!("core.profile_photo.missing")))?;
    let dir = audio_dir(tenant, &message.session_id)?;
    let talk = talk_dir(&dir, &message.id);
    let videos = talk.join(&stamp);
    let full = dir.join(format!("{}.wav", message.id));
    let audio_path = |m: &store::Message| (m.audio_file.is_some() && full.is_file()).then(|| path_string(&full));
    if let Some(parts) = cached_talk(&videos, &message.id) {
        for part in &parts {
            crate::alerts::emit_for(app, &tenant.profile_id, chat::TALK_PART_EVENT, part);
        }
        return Ok(ChatTalk { parts, audio_path: audio_path(&message) });
    }
    let text = chat::speech_text(&message.content);
    if text.is_empty() {
        return Err(AppError::Validation(crate::t!("core.commands.chat.speak_no_text")));
    }
    if let Ok(entries) = fs::read_dir(&talk) {
        for entry in entries.flatten() {
            if entry.path().is_dir() && entry.file_name() != "parts" {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
    fs::create_dir_all(&videos)?;
    let parts_dir = talk.join("parts");
    let chunks = crate::voice::split_text(&text, crate::tts_engine::CHUNK_CHARS);
    let part_wav = |i: usize| parts_dir.join(format!("{i:04}.wav"));
    let saved = !chunks.is_empty() && (1..=chunks.len()).all(|i| part_wav(i).is_file());
    let render = {
        let app = app.clone();
        let inner = Arc::clone(inner);
        let message_id = message.id.clone();
        let owner = tenant.profile_id.clone();
        move |job: &TalkJob, output: &std::path::Path| -> AppResult<TalkPart> {
            if inner.talk_run.load(std::sync::atomic::Ordering::SeqCst) != run {
                return Err(AppError::Cancelled(crate::t!("core.talk.cancelled")));
            }
            let (index, total, wav, words) = job;
            let stage = TalkStage { message_id: message_id.clone(), index: *index, total: *total, stage: "face", chars: words.chars().count(), audio_ms: wav_duration_ms(wav).ok() };
            crate::alerts::emit_for(&app, &owner, chat::TALK_STAGE_EVENT, &stage);
            let chain = crate::talk::Chain { key: &message_id, index: *index };
            let spoken = crate::talk::speak(&app, &inner.talk_engine, &inner.models_dir, &photo, wav, words, output, Some(chain))?;
            let part = TalkPart { message_id: message_id.clone(), index: *index, total: *total, path: path_string(output), duration_ms: spoken.duration_ms, emotion: spoken.emotion };
            crate::alerts::emit_for(&app, &owner, chat::TALK_PART_EVENT, &part);
            Ok(part)
        }
    };
    let rendered = talk_pipeline(videos.clone(), render, |send| {
        if saved {
            for (i, words) in chunks.iter().enumerate() {
                send((i + 1, chunks.len(), part_wav(i + 1), words.clone()));
            }
            return Ok(());
        }
        let _ = fs::remove_dir_all(&parts_dir);
        fs::create_dir_all(&parts_dir)?;
        let staging = dir.join(format!("{}.{}.part.wav", message.id, store::new_id()));
        let voicing = |index: usize| {
            if let Some(words) = chunks.get(index - 1) {
                let stage = TalkStage { message_id: message.id.clone(), index, total: chunks.len(), stage: "voice", chars: words.chars().count(), audio_ms: None };
                crate::alerts::emit_for(app, &tenant.profile_id, chat::TALK_STAGE_EVENT, &stage);
            }
        };
        voicing(1);
        let result = synthesize(app, inner, tenant, &text, &staging, || crate::t!("core.commands.chat.speak_no_clone"), |segment| {
            let target = part_wav(segment.index);
            if fs::copy(&segment.path, &target).is_ok() {
                let words = chunks.get(segment.index - 1).cloned().unwrap_or_default();
                send((segment.index, segment.total, target, words));
            }
            if segment.index < segment.total {
                voicing(segment.index + 1);
            }
        });
        if let Err(err) = result {
            let _ = fs::remove_file(&staging);
            return Err(err);
        }
        fs::rename(&staging, &full)?;
        store::set_audio(&*tenant.conn()?, &message.id, &format!("{}.wav", message.id))?;
        Ok(())
    });
    let parts = rendered?;
    let audio_path = full.is_file().then(|| path_string(&full));
    Ok(ChatTalk { parts, audio_path })
}

#[crate::command]
pub async fn chat_talk_warm(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    let tenant = state.active_data()?;
    let inner = state.clone_inner();
    blocking(move || {
        let face = {
            let app = app.clone();
            let inner = Arc::clone(&inner);
            let tenant = Arc::clone(&tenant);
            std::thread::spawn(move || -> AppResult<()> {
                let Some((photo, _)) = crate::profile_photo::talk_face(&tenant)? else { return Ok(()) };
                crate::talk::prepare(&app, &inner.talk_engine, &inner.models_dir, &photo)
            })
        };
        let voice = super::voice::warm(&app, &inner, &tenant);
        let face = face.join().map_err(|_| AppError::Internal(crate::t!("core.talk.stopped")))?;
        voice.and(face)
    })
    .await
}

#[crate::command]
pub async fn cancel_chat_talk(state: State<'_, AppState>) -> AppResult<()> {
    state.talk_run.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    state.voice_engine.finish_current_part();
    Ok(())
}

#[crate::command]
pub async fn agent_memory_stats(state: State<'_, AppState>) -> AppResult<crate::agent::Stats> {
    let tenant = state.active_data()?;
    blocking(move || crate::agent::stats(&*tenant.conn()?)).await
}

#[crate::command]
pub async fn chat_overview(state: State<'_, AppState>) -> AppResult<ChatOverview> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        let (sessions, messages) = store::counts(&conn)?;
        let latest = store::list_sessions(&conn)?.into_iter().next();
        Ok(ChatOverview { sessions, messages, latest })
    })
    .await
}

#[cfg(test)]
pub(crate) mod test_model {
    use std::collections::HashMap;
    use std::sync::{Mutex, PoisonError};

    static BASE: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

    pub fn set(profile: &str, base: Option<String>) {
        let mut all = BASE.lock().unwrap_or_else(PoisonError::into_inner);
        let all = all.get_or_insert_with(HashMap::new);
        match base {
            Some(base) => all.insert(profile.to_string(), base),
            None => all.remove(profile),
        };
    }

    pub fn endpoint(profile: &str) -> Option<crate::chat::api::Endpoint> {
        let base = BASE.lock().unwrap_or_else(PoisonError::into_inner).as_ref()?.get(profile)?.clone();
        Some(crate::chat::api::Endpoint { base, vk: zeroize::Zeroizing::new("vk".to_string()) })
    }

    static MEMORY: Mutex<Option<HashMap<String, std::sync::Arc<crate::search::photo_mcp::Running>>>> = Mutex::new(None);

    pub async fn serve_memory(profile: &str) {
        let running = crate::search::photo_mcp::serve(std::sync::Arc::new(NoMemory)).await.expect("the test memory server starts");
        MEMORY.lock().unwrap_or_else(PoisonError::into_inner).get_or_insert_with(HashMap::new).insert(profile.to_string(), std::sync::Arc::new(running));
    }

    pub fn memory_url(profile: &str) -> Option<String> {
        MEMORY.lock().unwrap_or_else(PoisonError::into_inner).as_ref()?.get(profile).map(|r| r.url())
    }

    pub struct NoMemory;

    impl crate::search::photo_mcp::PhotoBackend for NoMemory {
        fn active_data(&self) -> Option<std::sync::Arc<crate::user_data::UserData>> {
            None
        }
        fn client(&self) -> Option<crate::search::indexer::Client> {
            None
        }
        fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<std::sync::Arc<crate::vision::Embedder>, String>> + Send + '_>> {
            Box::pin(async { Err("no image model in tests".to_string()) })
        }
        fn bridge(&self) -> Option<std::sync::Arc<crate::search::bridge::Bridge>> {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_part(job: &TalkJob, output: &std::path::Path) -> AppResult<TalkPart> {
        fs::write(output, b"mp4")?;
        Ok(TalkPart { message_id: "m".into(), index: job.0, total: job.1, path: path_string(output), duration_ms: 1000 * job.0 as i64, emotion: job.3.clone() })
    }

    mod integration {
        use super::*;
        use crate::testing::{caller, TestApp};
        use serde_json::json;

        fn say(conn: &rusqlite::Connection, session: &str, role: &str, content: serde_json::Value, at: i64) -> store::Message {
            store::insert_message(conn, store::NewMessage { session_id: session, role, content: &content, status: "done", parent_session: None, model: None, provider: None, now: at }).unwrap()
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_sent_message_gets_a_streamed_reply_a_title_and_can_be_retried() {
            let t = TestApp::new("cmd-chat-send");
            let model = crate::testing::MockModel::start(&t.profile, vec![crate::testing::MockModel::text(&["Mer", "haba!"]), crate::testing::MockModel::text(&["Yeniden merhaba!"])], "Kahve sohbeti").await;
            let app = t.handle().clone();
            let session = chat_create_session(caller(), t.state()).await.unwrap();
            assert!(chat_send(caller(), app.clone(), t.state(), session.id.clone(), "   ".into(), Vec::new(), None).await.is_err(), "an empty message is refused");
            assert!(chat_send(caller(), app.clone(), t.state(), session.id.clone(), "x".into(), vec!["a".into(); MAX_ATTACHMENTS + 1], None).await.is_err());
            assert!(chat_send(caller(), app.clone(), t.state(), "kisa".into(), "x".into(), Vec::new(), None).await.is_err());
            let sent = chat_send(caller(), app.clone(), t.state(), session.id.clone(), "Merhaba, kahve içelim mi?".into(), Vec::new(), None).await.unwrap();
            assert_eq!((sent.user.role.as_str(), sent.assistant.status.as_str()), ("user", "streaming"));
            assert_eq!(sent.session.title, chat::title_from("Merhaba, kahve içelim mi?"), "the first words name the conversation until the model names it");
            let reply = crate::testing::reply_done(&t.app, &session.id, &sent.assistant.id).await;
            assert_eq!(reply.status, "done", "{:?}", reply.error);
            assert_eq!(reply.content["blocks"][0]["text"], "Merhaba!");
            assert_eq!(reply.provider.as_deref(), Some("api"));
            let asked = model.requests.lock().unwrap().iter().find(|r| r["stream"] == true).cloned().unwrap();
            let said = asked["messages"].to_string();
            assert!(said.contains("Merhaba, kahve içelim mi?") && asked["messages"][0]["role"] == "system", "the turn carries the persona prompt and the question");
            assert!(asked["tools"].as_array().is_some_and(|t| !t.is_empty()), "the tools go with the turn");
            chat_send(caller(), app.clone(), t.state(), session.id.clone(), "İkinci".into(), Vec::new(), None).await.unwrap();
            let latest = store::messages(&t.data().conn().unwrap(), &session.id).unwrap().into_iter().rev().find(|m| m.role == "assistant").unwrap();
            crate::testing::reply_done(&t.app, &session.id, &latest.id).await;
            let retried = chat_retry(caller(), app.clone(), t.state(), latest.id.clone(), None).await.unwrap();
            let again = crate::testing::reply_done(&t.app, &session.id, &retried.id).await;
            assert_eq!(again.status, "done");
            assert!(chat_retry(caller(), app.clone(), t.state(), sent.user.id.clone(), None).await.is_err(), "only a reply can be retried");
            assert!(chat_speak(caller(), app.clone(), t.state(), again.id.clone()).await.is_err(), "without a voice clone nothing is spoken");
            assert!(chat_talk(caller(), app.clone(), t.state(), again.id.clone()).await.is_err(), "without a face photo nothing talks");
            assert!(chat_speak(caller(), app, t.state(), "yok".into()).await.is_err());
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_turn_that_panics_ends_as_an_error_and_the_next_message_is_answered() {
            let t = TestApp::new("cmd-chat-panic");
            let _model = crate::testing::MockModel::start(&t.profile, vec![crate::testing::MockModel::text(&["Buradayım."])], "Başlık").await;
            let app = t.handle().clone();
            let session = chat_create_session(caller(), t.state()).await.unwrap();
            crate::kept::arm("chat_turn", &t.profile, 1);
            let sent = chat_send(caller(), app.clone(), t.state(), session.id.clone(), "Merhaba".into(), Vec::new(), None).await.unwrap();
            let failed = crate::testing::reply_done(&t.app, &session.id, &sent.assistant.id).await;
            assert_eq!((failed.status.as_str(), failed.error.as_deref()), ("error", Some(crate::i18n::t_in(crate::i18n::Lang::Tr, "core.task.panicked").as_str())), "the panicked turn ends as an error the person can read, not a reply left streaming");
            assert!(!t.state().chat.is_running(&session.id), "the turn's running mark is gone");
            let next = chat_send(caller(), app, t.state(), session.id.clone(), "Orada mısın?".into(), Vec::new(), None).await.unwrap();
            let answered = crate::testing::reply_done(&t.app, &session.id, &next.assistant.id).await;
            assert_eq!(answered.status, "done", "{:?}", answered.error);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_reply_that_uses_a_tool_shows_the_call_and_a_failing_model_shows_the_error() {
            let t = TestApp::new("cmd-chat-tool");
            let note = json!({ "kind": "note", "content": "Ege şekersiz kahve içer." });
            let _model = crate::testing::MockModel::start(&t.profile, vec![crate::testing::MockModel::tool("c1", "life_save", note), crate::testing::MockModel::text(&["Not aldım."])], "Başlık").await;
            let app = t.handle().clone();
            let session = chat_create_session(caller(), t.state()).await.unwrap();
            let sent = chat_send(caller(), app.clone(), t.state(), session.id.clone(), "Bunu hatırla".into(), Vec::new(), None).await.unwrap();
            let reply = crate::testing::reply_done(&t.app, &session.id, &sent.assistant.id).await;
            assert_eq!(reply.status, "done", "{:?}", reply.error);
            let blocks = reply.content["blocks"].as_array().unwrap();
            assert!(blocks.iter().any(|b| b["type"] == "tool" && b["name"] == "life_save" && b["status"] == "done"), "{blocks:?}");
            assert!(crate::post::all(&t.data().conn().unwrap(), crate::post::Kind::Writing).unwrap().iter().any(|n| n.body.contains("şekersiz")), "the tool ran on this profile");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn sessions_are_created_named_read_and_listed_through_the_commands() {
            let t = TestApp::new("cmd-chat-sessions");
            assert!(chat_empty_session(caller(), t.state()).await.unwrap().is_none());
            let session = chat_create_session(caller(), t.state()).await.unwrap();
            assert!(chat::is_default_title(&session.title));
            assert_eq!(chat_empty_session(caller(), t.state()).await.unwrap().map(|s| s.id), Some(session.id.clone()), "an empty conversation is reused instead of making another");
            assert!(chat_rename_session(caller(), t.state(), session.id.clone(), "   ".into()).await.is_err());
            assert!(chat_rename_session(caller(), t.state(), session.id.clone(), "x".repeat(201)).await.is_err());
            assert!(chat_rename_session(caller(), t.state(), "../x".into(), "Ad".into()).await.is_err());
            chat_rename_session(caller(), t.state(), session.id.clone(), "  Kahve   sohbeti ".into()).await.unwrap();
            assert_eq!(chat_get_session(caller(), t.state(), session.id.clone()).await.unwrap().unwrap().title, "Kahve sohbeti");
            {
                let data = t.data();
                let conn = data.conn().unwrap();
                say(&conn, &session.id, "user", json!({ "text": "Merhaba" }), 10);
                say(&conn, &session.id, "assistant", json!({ "blocks": [{ "type": "text", "text": "Selam" }] }), 11);
            }
            let messages = chat_messages(caller(), t.state(), session.id.clone()).await.unwrap();
            assert_eq!(messages.len(), 2);
            assert!(chat_messages(caller(), t.state(), "bozuk".into()).await.is_err());
            assert_eq!(chat_list_sessions(caller(), t.state()).await.unwrap().len(), 1);
            let page = chat_sessions_page(caller(), t.state(), Some("kahve".into()), 0, 10, None).await.unwrap();
            assert_eq!(serde_json::to_value(&page).unwrap()["items"].as_array().map(Vec::len), Some(1), "{}", serde_json::to_value(&page).unwrap());
            let unread = chat_unread_count(caller(), t.state()).await.unwrap();
            assert!(chat_mark_read(caller(), t.state(), session.id.clone()).await.unwrap() <= unread);
            assert_eq!(chat_unread_outgoing(caller(), t.state()).await.unwrap(), 0);
            let overview = chat_overview(caller(), t.state()).await.unwrap();
            assert_eq!((overview.sessions, overview.messages), (1, 2));
            assert_eq!(overview.latest.map(|s| s.id), Some(session.id.clone()));
            assert!(chat_running(caller(), t.state()).await.unwrap().is_empty());
            chat_stop(caller(), t.state(), session.id.clone()).await.unwrap();
            let stats = agent_memory_stats(caller(), t.state()).await.unwrap();
            assert_eq!(serde_json::to_value(&stats).unwrap()["notes"], 0);
            assert_eq!(chat_settings_get(caller(), t.state()).await.unwrap(), chat::load_settings(&t.data()).unwrap());
            chat_discard_attachment(caller(), t.state(), session.id.clone(), "yok".into()).await.unwrap();
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_speaker_is_set_per_conversation_and_kept_short() {
            let t = TestApp::new("cmd-chat-speaker");
            let app = t.handle().clone();
            let session = chat_create_session(caller(), t.state()).await.unwrap();
            assert!(chat_set_speaker(caller(), app.clone(), t.state(), session.id.clone(), Some("a".repeat(200))).await.is_err());
            assert!(chat_set_speaker(caller(), app.clone(), t.state(), "kisa".into(), Some("Ayşe".into())).await.is_err());
            let set = chat_set_speaker(caller(), app.clone(), t.state(), session.id.clone(), Some("  Ayşe  ".into())).await.unwrap();
            assert_eq!(serde_json::to_value(&set).unwrap()["speaker"], "Ayşe");
            let cleared = chat_set_speaker(caller(), app, t.state(), session.id.clone(), None).await.unwrap();
            assert!(serde_json::to_value(&cleared).unwrap()["speaker"].is_null());
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn rewinding_drops_the_later_messages_and_can_bring_files_back() {
            let t = TestApp::new("cmd-chat-rewind");
            let app = t.handle().clone();
            let session = chat_create_session(caller(), t.state()).await.unwrap();
            let file = t.root().join("not.txt");
            std::fs::write(&file, "ilk").unwrap();
            let (first, reply, second) = {
                let data = t.data();
                let conn = data.conn().unwrap();
                let first = say(&conn, &session.id, "user", json!({ "text": "Bir not yaz" }), 10);
                crate::tools::computer::checkpoints::save(&conn, &session.id, &file, 11).unwrap();
                std::fs::write(&file, "değişti").unwrap();
                let reply = say(&conn, &session.id, "assistant", json!({ "blocks": [{ "type": "text", "text": "Yazdım" }] }), 12);
                let second = say(&conn, &session.id, "user", json!({ "text": "Teşekkürler" }), 20);
                say(&conn, &session.id, "assistant", json!({ "blocks": [] }), 21);
                (first, reply, second)
            };
            let preview = chat_rewind_preview(caller(), t.state(), first.id.clone()).await.unwrap();
            assert_eq!(preview.messages, 4);
            assert_eq!(preview.files.len(), 1, "the changed file is listed before rewinding");
            assert!(chat_rewind(caller(), app.clone(), t.state(), reply.id.clone(), RewindMode::Both).await.is_err(), "only a question can be rewound to");
            assert!(chat_rewind(caller(), app.clone(), t.state(), store::new_id(), RewindMode::Both).await.is_err());
            let kept = chat_rewind(caller(), app.clone(), t.state(), second.id.clone(), RewindMode::Chat).await.unwrap();
            assert_eq!(kept.text, "Teşekkürler");
            assert!(kept.restored.is_empty());
            assert_eq!(chat_messages(caller(), t.state(), session.id.clone()).await.unwrap().len(), 2);
            assert_eq!(std::fs::read_to_string(&file).unwrap(), "değişti", "rewinding only the chat leaves files as they are");
            let back = chat_rewind(caller(), app, t.state(), first.id.clone(), RewindMode::Both).await.unwrap();
            assert_eq!(back.restored.len(), 1);
            assert_eq!(std::fs::read_to_string(&file).unwrap(), "ilk", "the file comes back as it was before the question");
            assert!(chat_messages(caller(), t.state(), session.id.clone()).await.unwrap().is_empty());
        }

        #[test]
        fn talk_parts_play_in_order_and_replay_from_the_manifest() {
            let dir = crate::testing::TempDir::new("talk");
            let videos = dir.path().to_path_buf();
            let parts = talk_pipeline(videos.clone(), fake_part, |send| {
                for (i, emotion) in ["joy", "sadness", "surprise"].iter().enumerate() {
                    send((i + 1, 3, PathBuf::new(), emotion.to_string()));
                }
                Ok(())
            })
            .unwrap();
            assert_eq!(parts.iter().map(|p| p.index).collect::<Vec<_>>(), [1, 2, 3]);
            let cached = cached_talk(&videos, "m").unwrap();
            assert_eq!(cached.iter().map(|p| (p.index, p.total, p.emotion.as_str())).collect::<Vec<_>>(), [(1, 3, "joy"), (2, 3, "sadness"), (3, 3, "surprise")]);
            fs::remove_file(videos.join("0002.mp4")).unwrap();
            assert!(cached_talk(&videos, "m").is_none(), "a missing video means the reply is rendered again");
        }

        #[test]
        fn a_failed_render_still_lets_the_voice_finish_and_reports_the_error() {
            let dir = crate::testing::TempDir::new("talk-fail");
            let videos = dir.path().to_path_buf();
            let fed = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
            let counter = std::sync::Arc::clone(&fed);
            let result = talk_pipeline(videos.clone(), |_: &TalkJob, _: &std::path::Path| Err(AppError::Validation("no face".into())), move |send| {
                for i in 1..=3 {
                    send((i, 3, PathBuf::new(), String::new()));
                    counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                }
                Ok(())
            });
            assert!(matches!(result, Err(AppError::Validation(_))));
            assert_eq!(fed.load(std::sync::atomic::Ordering::SeqCst), 3, "speech synthesis is not cut short by the face");
            assert!(!videos.join("manifest.json").exists());
        }

        #[test]
        fn the_next_part_is_voiced_only_after_the_previous_face_is_rendered() {
            let dir = crate::testing::TempDir::new("talk-order");
            let videos = dir.path().to_path_buf();
            let log = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
            let rendered = std::sync::Arc::clone(&log);
            talk_pipeline(
                videos.clone(),
                move |job: &TalkJob, output: &std::path::Path| {
                    let mut log = rendered.lock().unwrap();
                    assert_eq!(log.last().map(String::as_str), Some(format!("voice {}", job.0).as_str()), "a face renders right after its own voice part");
                    log.push(format!("face {}", job.0));
                    fake_part(job, output)
                },
                |send| {
                    for i in 1..=3 {
                        let mut entries = log.lock().unwrap();
                        assert!(i == 1 || entries.last() == Some(&format!("face {}", i - 1)), "voice {i} waits for face {}", i - 1);
                        entries.push(format!("voice {i}"));
                        drop(entries);
                        send((i, 3, PathBuf::new(), String::new()));
                    }
                    Ok(())
                },
            )
            .unwrap();
            assert_eq!(*log.lock().unwrap(), ["voice 1", "face 1", "voice 2", "face 2", "voice 3", "face 3"]);
        }
    }
}
