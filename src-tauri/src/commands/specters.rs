use std::sync::{Arc, Mutex};

use base64::Engine;
use collective_protocol::api::{paths, PublicProfile, MAX_SPECTER_NAME_CHARS};
use reqwest::Method;
use serde::Serialize;
use tauri::{AppHandle, State};

use super::common::{blocking, now_ms};
use crate::collective::{self, client::{Client, Signer}};
use crate::error::{AppError, AppResult};
use crate::specters::{self, Book, Draft, Kind, Mode, Patch, Person};
use crate::state::AppState;
use crate::user_data::UserData;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpecterView {
    pub id: String,
    pub kind: Kind,
    pub name: Option<String>,
    pub description: Option<String>,
    pub fields: Vec<u16>,
    pub mode: Option<Mode>,
    pub on: bool,
    pub price_micro: i64,
    pub everyone: bool,
    pub people: Vec<Person>,
    pub workspace: bool,
    pub card: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpectersView {
    pub paused: bool,
    pub specters: Vec<SpecterView>,
    pub max_custom: usize,
    pub max_name_chars: usize,
    pub price_step_micro: i64,
    pub workspace_supported: bool,
}

pub(crate) fn view(conn: &rusqlite::Connection, book: Book) -> AppResult<SpectersView> {
    let specters = book
        .specters
        .into_iter()
        .map(|s| {
            Ok(SpecterView {
                card: crate::engrave::store::has_card(conn, &s)?,
                fields: s.fields(),
                id: s.id,
                kind: s.kind,
                name: s.name,
                description: s.description,
                mode: s.mode,
                on: s.on,
                price_micro: s.price_micro,
                everyone: s.everyone,
                people: s.people,
                workspace: s.workspace,
            })
        })
        .collect::<AppResult<Vec<_>>>()?;
    Ok(SpectersView {
        paused: book.paused,
        specters,
        max_custom: specters::MAX_CUSTOM,
        max_name_chars: MAX_SPECTER_NAME_CHARS,
        price_step_micro: specters::PRICE_STEP_MICRO,
        workspace_supported: specters::workspace_supported(),
    })
}

async fn change<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, reindex: bool, edit: impl FnOnce(&rusqlite::Connection, &str) -> AppResult<Book> + Send + 'static) -> AppResult<SpectersView> {
    let inner = state.clone();
    let data = Arc::clone(&tenant);
    let result = blocking(move || {
        collective::presence::apply_off(&inner, &data)?;
        let conn = data.conn()?;
        let book = edit(&conn, &data.profile_id)?;
        view(&conn, book)
    })
    .await?;
    state.search.specters_changed(&tenant.profile_id);
    crate::desktop::awake::nudge();
    let _ = collective::presence::push(state, &tenant, true, false).await;
    if reindex {
        collective::request(app, &tenant.profile_id);
    }
    Ok(result)
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SanctionsView {
    pub locks: Vec<collective_protocol::api::SpecterLock>,
    pub suspension: Option<collective_protocol::api::Suspension>,
}

#[crate::command]
pub async fn specters_sanctions(state: State<'_, AppState>) -> AppResult<SanctionsView> {
    let tenant = state.active_data()?;
    let profile = tenant.profile_id.clone();
    let mut local = collective::load(&state, &profile);
    if !local.started {
        return Ok(SanctionsView::default());
    }
    let fresh = async {
        let key = collective::sync::signing_key(&state, &tenant.vault).ok()?;
        let client = Client::new().ok()?;
        client.signed::<(), collective_protocol::api::CopyState>(&Signer { id: &profile, key: &key }, Method::GET, &paths::state(&profile), None).await.ok()
    }
    .await;
    if let Some(remote) = fresh {
        if local.admin_locks != remote.locks || local.suspension != remote.suspension {
            local.admin_locks = remote.locks;
            local.suspension = remote.suspension;
            collective::save(&state, &profile, &local)?;
        }
    }
    let now = now_ms();
    Ok(SanctionsView { locks: local.admin_locks, suspension: local.suspension.filter(|s| s.until > now) })
}

pub(crate) async fn book_of(state: &AppState, tenant: Arc<crate::user_data::UserData>) -> AppResult<SpectersView> {
    let inner = state.clone();
    blocking(move || {
        collective::presence::apply_off(&inner, &tenant)?;
        let conn = tenant.conn()?;
        let book = specters::load(&conn)?;
        view(&conn, book)
    })
    .await
}

#[crate::command]
pub async fn specters_get(state: State<'_, AppState>) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    book_of(&state, tenant).await
}

#[crate::command]
pub async fn specters_create<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, name: String, description: String, fields: Vec<u16>, mode: Mode) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    super::engrave::ensure_tagging(&state)?;
    super::engrave::ensure_model(&state, &tenant).await?;
    let made = Arc::new(Mutex::new(None));
    let slot = Arc::clone(&made);
    let view = change(&app, &state, Arc::clone(&tenant), false, move |conn, _| {
        let specter = specters::create(conn, Draft { name, description, fields, mode }, now_ms())?;
        *crate::state::lock(&slot) = Some(specter.id);
        specters::load(conn)
    })
    .await?;
    let id = crate::state::lock(&made).take();
    if let Some(id) = id {
        let data = Arc::clone(&tenant);
        let inner = state.inner().clone();
        blocking(move || inner.engrave.add_custom(&data, &id, now_ms())).await?;
        crate::engrave::resume_pending(&app, &state, Arc::clone(&tenant));
        crate::engrave::emit(&app, &tenant);
    }
    Ok(view)
}

#[crate::command]
pub async fn specters_card(state: State<'_, AppState>, id: String) -> AppResult<Option<String>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        let book = specters::load(&conn)?;
        let specter = book.get(&id).ok_or_else(|| AppError::Validation(crate::t!("core.specters.unknown")))?;
        crate::engrave::store::specter_card(&conn, specter)
    })
    .await
}

#[crate::command]
pub async fn specters_delete<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    let profile = tenant.profile_id.clone();
    let gone = id.clone();
    let view = change(&app, &state, tenant, true, move |conn, _| specters::delete(conn, &id)).await?;
    state.search.release_specter_scopes_with(&profile, &gone).await;
    crate::alerts::emit_active(&app, crate::chat::SETTINGS_EVENT, ());
    Ok(view)
}

#[crate::command]
pub async fn specters_update<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, patch: Patch) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    let reindex = patch.mode.is_some();
    if patch.workspace == Some(true) && specters::workspace_supported() && !crate::tools::computer::room::available() {
        blocking(prepare_workspace).await?;
    }
    change(&app, &state, tenant, reindex, move |conn, own| specters::update(conn, own, &id, patch)).await
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GuideView {
    pub text: String,
    pub custom: bool,
    pub template: String,
}

pub(crate) fn guide_view(book: &Book, id: &str) -> AppResult<GuideView> {
    let specter = book.get(id).ok_or_else(|| AppError::Validation(crate::t!("core.specters.unknown")))?;
    let template = collective::offers::template(crate::i18n::current()).to_string();
    match specter.pricing_guide.clone().filter(|g| !collective::offers::untouched(g)) {
        Some(text) => Ok(GuideView { text, custom: true, template }),
        None => Ok(GuideView { text: template.clone(), custom: false, template }),
    }
}

#[crate::command]
pub async fn specters_pricing_guide(state: State<'_, AppState>, id: String) -> AppResult<GuideView> {
    let tenant = state.active_data()?;
    blocking(move || guide_view(&specters::load(&*tenant.conn()?)?, &id)).await
}

#[crate::command]
pub async fn specters_set_pricing_guide(state: State<'_, AppState>, id: String, text: Option<String>) -> AppResult<GuideView> {
    let tenant = state.active_data()?;
    blocking(move || guide_view(&specters::set_pricing_guide(&*tenant.conn()?, &id, text.as_deref())?, &id)).await
}

#[crate::command]
pub async fn specters_set_paused<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, paused: bool) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    change(&app, &state, tenant, false, move |conn, _| specters::set_paused(conn, paused)).await
}

#[crate::command]
pub async fn specters_set_on<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, on: bool) -> AppResult<SpectersView> {
    let tenant = state.active_data()?;
    if on {
        if !collective::load(&state, &tenant.profile_id).started {
            return Err(AppError::Validation(crate::t!("core.specters.needs_sync")));
        }
        if !crate::tagging::ready(&state.models_dir) {
            return Err(AppError::Validation(crate::t!("core.engrave.tagging_missing")));
        }
        if let Some(reason) = connection_problem(&tenant).await {
            return Err(AppError::Validation(reason));
        }
    }
    change(&app, &state, tenant, true, move |conn, _| {
        if on {
            let book = specters::load(conn)?;
            let specter = book.get(&id).ok_or_else(|| AppError::Validation(crate::t!("core.specters.unknown")))?;
            if !crate::engrave::store::has_card(conn, specter)? {
                return Err(AppError::Validation(crate::t!("core.specters.needs_card")));
            }
        }
        specters::set_on(conn, &id, on)
    })
    .await
}

async fn connection_problem(tenant: &Arc<UserData>) -> Option<String> {
    use crate::chat::{api, claude, codex, grok, Provider};
    let data = Arc::clone(tenant);
    let (settings, connections) = match blocking(move || Ok((crate::chat::load_settings(&data)?, api::list_connections(&data)?))).await {
        Ok(v) => v,
        Err(e) => return Some(e.to_string()),
    };
    let home = crate::chat::engine::Home::of(tenant);
    let (name, ready) = match settings.provider {
        Provider::Claude => {
            let status = claude::status(&home).await;
            ("Claude", status.installed && status.logged_in)
        }
        Provider::Codex => {
            let status = codex::status(&home).await;
            ("Codex", status.installed && status.logged_in)
        }
        Provider::Grok => {
            let status = grok::status(&home).await;
            ("Grok Build", status.installed && status.logged_in)
        }
        Provider::Api if settings.api_model.is_empty() => return Some(crate::t!("core.commands.chat.api_model_first")),
        Provider::Api => ("API", !connections.is_empty()),
    };
    (!ready).then(|| crate::t!("core.specters.not_connected", provider = name))
}

#[derive(Serialize)]
pub struct Text {
    pub tr: String,
    pub en: String,
}

impl Text {
    fn of(l: &crate::engrave::schema::Localized) -> Self {
        Text { tr: l.get(crate::i18n::Lang::Tr).to_string(), en: l.get(crate::i18n::Lang::En).to_string() }
    }
}

#[derive(Serialize)]
pub struct FieldView {
    pub id: u16,
    pub label: Text,
    pub note: Option<Text>,
}

#[derive(Serialize)]
pub struct SectionView {
    pub key: String,
    pub title: Text,
    pub fields: Vec<FieldView>,
}

#[derive(Serialize)]
pub struct SchemaView {
    pub sections: Vec<SectionView>,
    pub presets: std::collections::BTreeMap<&'static str, Vec<u16>>,
}

#[crate::command]
pub fn specters_schema() -> SchemaView {
    use crate::engrave::schema::{self, Preset};
    let sections = schema::sections()
        .iter()
        .map(|s| SectionView { key: s.key.clone(), title: Text::of(&s.title), fields: s.fields.iter().map(|f| FieldView { id: f.id, label: Text::of(&f.label), note: f.note.as_ref().map(Text::of) }).collect() })
        .collect::<Vec<_>>();
    let all = sections.iter().flat_map(|s| s.fields.iter().map(|f| f.id)).collect();
    let presets = [("legacy", all), ("bond", schema::preset(Preset::Bond).to_vec()), ("expert", schema::preset(Preset::Expert).to_vec()), ("probe", schema::preset(Preset::Probe).to_vec())].into_iter().collect();
    SchemaView { sections, presets }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Readiness {
    pub started: bool,
    pub tagging: bool,
    pub connection: Option<String>,
    pub engraved: bool,
    pub card: bool,
}

#[crate::command]
pub async fn specters_readiness(state: State<'_, AppState>, id: String) -> AppResult<Readiness> {
    let tenant = state.active_data()?;
    let started = collective::load(&state, &tenant.profile_id).started;
    let tagging = crate::tagging::ready(&state.models_dir);
    let connection = connection_problem(&tenant).await;
    let data = Arc::clone(&tenant);
    let (engraved, card) = blocking(move || {
        let conn = data.conn()?;
        let book = specters::load(&conn)?;
        let specter = book.get(&id).ok_or_else(|| AppError::Validation(crate::t!("core.specters.unknown")))?;
        let engraved = crate::engrave::store::meta(&conn)?.is_some();
        let mut all = engraved && crate::engrave::store::has_card(&conn, specter)?;
        for other in book.specters.iter() {
            all = all && crate::engrave::store::has_card(&conn, other)?;
        }
        Ok((engraved, all))
    })
    .await?;
    Ok(Readiness { started, tagging, connection, engraved, card })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileLookup {
    pub id: String,
    pub name: String,
    pub photo: Option<String>,
}

#[crate::command]
pub async fn specters_lookup(state: State<'_, AppState>, id: String) -> AppResult<ProfileLookup> {
    let tenant = state.active_data()?;
    let id = id.trim().to_lowercase();
    if !crate::profiles::is_valid_id(&id) {
        return Err(AppError::Validation(crate::t!("core.specters.bad_person")));
    }
    if id == tenant.profile_id {
        return Err(AppError::Validation(crate::t!("core.specters.self_person")));
    }
    if !collective::load(&state, &tenant.profile_id).started {
        return Err(AppError::Validation(crate::t!("core.specters.needs_sync")));
    }
    let key = collective::sync::signing_key(&state, &tenant.vault)?;
    let signer = Signer { id: &tenant.profile_id, key: &key };
    let found: PublicProfile = match Client::new()?.signed::<(), _>(&signer, Method::GET, &paths::public_profile(&id), None).await {
        Err(collective::client::Fail::Api(body)) if body.code == collective_protocol::ErrorCode::UnknownId => return Err(AppError::Validation(crate::t!("core.specters.not_found"))),
        other => other?,
    };
    let photo = found.photo.and_then(|b| base64::engine::general_purpose::STANDARD.decode(b).ok()).map(|b| format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(b)));
    Ok(ProfileLookup { id: found.id, name: found.name, photo })
}

#[crate::command]
pub async fn specters_hidden(state: State<'_, AppState>) -> AppResult<Vec<String>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let mut list: Vec<String> = specters::hidden(&*tenant.conn()?)?.into_iter().collect();
        list.sort();
        Ok(list)
    })
    .await
}

#[crate::command]
pub async fn specters_set_hidden(state: State<'_, AppState>, record_key: String, hidden: bool) -> AppResult<Vec<String>> {
    let tenant = state.active_data()?;
    let data = Arc::clone(&tenant);
    let list = blocking(move || {
        let conn = data.conn()?;
        specters::set_hidden(&conn, &record_key, hidden)?;
        let mut list: Vec<String> = specters::hidden(&conn)?.into_iter().collect();
        list.sort();
        Ok(list)
    })
    .await?;
    state.search.poke();
    Ok(list)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkLimits {
    pub limits: crate::tools::computer::room::Limits,
    pub used_bytes: u64,
}

fn work_limits(tenant: &crate::user_data::UserData) -> AppResult<WorkLimits> {
    let limits = crate::tools::computer::room::limits(&*tenant.conn()?)?;
    Ok(WorkLimits { limits, used_bytes: crate::tools::computer::room::size(&crate::tools::computer::room::root(tenant)) })
}

#[crate::command]
pub async fn specters_limits(state: State<'_, AppState>) -> AppResult<WorkLimits> {
    let tenant = state.active_data()?;
    blocking(move || work_limits(&tenant)).await
}

#[crate::command]
pub async fn specters_set_limits(state: State<'_, AppState>, limits: crate::tools::computer::room::Limits) -> AppResult<WorkLimits> {
    let tenant = state.active_data()?;
    blocking(move || {
        crate::tools::computer::room::save_limits(&*tenant.conn()?, limits)?;
        work_limits(&tenant)
    })
    .await
}

fn prepare_workspace() -> AppResult<()> {
    if cfg!(windows) {
        return crate::tools::computer::room::windows::setup().map_err(AppError::Validation);
    }
    if cfg!(target_os = "linux") && crate::tools::computer::room::linux::userns_restricted() {
        return crate::tools::computer::room::linux::allow_userns().map_err(AppError::Validation);
    }
    Err(AppError::Validation(crate::t!("core.specters.workspace_unavailable")))
}

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;
        use crate::caller::Caller;
        use crate::collective::testkit::{self, Fake};
        use tauri::Manager;

        #[tokio::test(flavor = "multi_thread")]
        async fn specters_are_listed_changed_created_and_deleted_through_their_commands() {
            let fake = Fake::current().await;
            crate::chat::engine::test_cli::set("claude", None);
            let p = testkit::profile("commands-specters");
            let app = p.app();
            let handle = app.handle().clone();
            let state = || app.state::<AppState>();
            let book = specters_get(Caller::current(), state()).await.unwrap();
            assert_eq!(book.specters.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["legacy", "bond", "expert", "probe"]);
            assert!(book.specters.iter().all(|s| !s.on && !s.card));
            let schema = specters_schema(Caller::current());
            assert!(!schema.sections.is_empty() && schema.presets.contains_key("bond"));
            let paused = specters_set_paused(Caller::current(), handle.clone(), state(), true).await.unwrap();
            assert!(paused.paused);
            specters_set_paused(Caller::current(), handle.clone(), state(), false).await.unwrap();
            let changed = specters_update(Caller::current(), handle.clone(), state(), "bond".into(), Patch { everyone: Some(true), price_micro: Some(1_500_000), ..Default::default() }).await.unwrap();
            let bond = changed.specters.iter().find(|s| s.id == "bond").unwrap();
            assert!(bond.everyone && bond.price_micro == 1_500_000);
            assert!(specters_update(Caller::current(), handle.clone(), state(), "bond".into(), Patch { price_micro: Some(-1), ..Default::default() }).await.is_err());
            let on = specters_set_on(Caller::current(), handle.clone(), state(), "bond".into(), true).await;
            assert!(on.is_err() || on.unwrap().specters.iter().any(|s| s.id == "bond"), "turning on needs a written card or says why");
            let description = "Okuduğum kitaplar, sevdiğim yazarlar ve kitaplar üzerine düşüncelerim. Kitap kulübündeki arkadaşlar için; iş ve sağlık kapalı.";
            assert!(specters_create(Caller::current(), handle.clone(), state(), " ".into(), description.into(), vec![1, 2], Mode::Soft).await.is_err(), "a Custom needs a name");
            assert!(specters_create(Caller::current(), handle.clone(), state(), "Kitaplar".into(), "kısa".into(), vec![1, 2], Mode::Soft).await.is_err(), "and a real description");
            let refused = specters_create(Caller::current(), handle.clone(), state(), "Kitaplar".into(), description.into(), vec![1, 2, 3], Mode::Hard).await;
            assert!(refused.is_err(), "a Custom needs the tagging model to write its card");
            let made_id = crate::specters::create(&p.data.conn().unwrap(), crate::specters::Draft { name: "Kitaplar".into(), description: description.into(), fields: vec![1, 2, 3], mode: Mode::Hard }, now_ms()).unwrap().id;
            let made = specters_get(Caller::current(), state()).await.unwrap();
            let custom = made.specters.iter().find(|s| s.id == made_id).unwrap();
            assert_eq!((custom.name.as_deref(), custom.fields.len(), custom.on), (Some("Kitaplar"), 3, false));
            assert!(specters_card(Caller::current(), state(), custom.id.clone()).await.unwrap().is_none());
            let readiness = specters_readiness(Caller::current(), state(), custom.id.clone()).await.unwrap();
            assert!(serde_json::to_value(&readiness).unwrap().is_object());
            assert!(specters_hidden(Caller::current(), state()).await.unwrap().is_empty());
            let hidden = specters_set_hidden(Caller::current(), state(), "answer:1".into(), true).await;
            assert!(hidden.is_err() || hidden.unwrap().contains(&"answer:1".to_string()));
            let limits = specters_limits(Caller::current(), state()).await.unwrap();
            assert!(specters_set_limits(Caller::current(), state(), limits.limits).await.is_ok());
            fake.json("GET", "/v1/profiles/{id}", serde_json::json!({ "id": "ab".repeat(16), "name": "Ayşe", "photo": null, "public_key": "" }));
            assert!(specters_lookup(Caller::current(), state(), "bad".into()).await.is_err());
            let sanctions = specters_sanctions(Caller::current(), state()).await.unwrap();
            assert!(serde_json::to_value(&sanctions).unwrap().is_object());
            let gone = specters_delete(Caller::current(), handle.clone(), state(), custom.id.clone()).await.unwrap();
            assert!(gone.specters.iter().all(|s| s.kind != Kind::Custom));
            assert!(specters_delete(Caller::current(), handle.clone(), state(), "bond".into()).await.is_err(), "a ready-made Specter can't be deleted");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_synced_profile_reads_its_sanctions_looks_people_up_and_is_told_what_turning_on_needs() {
            use serde_json::json;
            let fake = Fake::current().await;
            let p = testkit::profile("commands-specters-synced");
            p.state.sign_in(&p.id, testkit::PASSWORD, 9).unwrap();
            crate::collective::save(&p.state, &p.id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
            let app = p.app();
            let handle = app.handle().clone();
            let state = || app.state::<AppState>();
            let later = now_ms() + 3_600_000;
            fake.json("GET", &paths::state(&p.id), json!({ "status": "active", "generation": 1, "bytes": 1, "last_sync_at": null, "balance": null, "locks": [{ "specter": "bond", "reason": "spam" }], "suspension": { "until": later, "reason": "abuse" } }));
            let sanctions = specters_sanctions(Caller::current(), state()).await.unwrap();
            assert_eq!(sanctions.locks.len(), 1);
            assert_eq!(sanctions.suspension.as_ref().map(|s| s.until), Some(later));
            assert_eq!(crate::collective::load(&p.state, &p.id).admin_locks.len(), 1, "the sanction is kept for when Collective is out of reach");
            fake.json("GET", &paths::state(&p.id), json!({ "status": "active", "generation": 1, "bytes": 1, "last_sync_at": null, "balance": null, "suspension": { "until": 1, "reason": "old" } }));
            let lifted = specters_sanctions(Caller::current(), state()).await.unwrap();
            assert!(lifted.locks.is_empty() && lifted.suspension.is_none(), "an ended suspension isn't shown");
            assert!(specters_lookup(Caller::current(), state(), p.id.clone()).await.is_err(), "you can't add yourself");
            let other = "cd".repeat(16);
            fake.json("GET", &paths::public_profile(&other), json!({ "id": other, "name": "Ayşe", "photo": "/9j/", "public_key": "" }));
            let found = specters_lookup(Caller::current(), state(), format!(" {} ", other.to_uppercase())).await.unwrap();
            assert_eq!(found.name, "Ayşe");
            assert!(found.photo.unwrap().starts_with("data:image/jpeg;base64,"));
            let unknown = "ef".repeat(16);
            fake.on("GET", &paths::public_profile(&unknown), |_| testkit::error(404, collective_protocol::ErrorCode::UnknownId));
            let missing = specters_lookup(Caller::current(), state(), unknown).await.err().map(|e| e.to_string());
            assert_eq!(missing, Some(crate::t!("core.specters.not_found")));
            let on = specters_set_on(Caller::current(), handle.clone(), state(), "bond".into(), true).await;
            assert!(on.is_err(), "the tagging model isn't installed in tests");
            let off = specters_set_on(Caller::current(), handle.clone(), state(), "bond".into(), false).await.unwrap();
            assert!(off.specters.iter().all(|s| !s.on));
            let mut settings = crate::chat::load_settings(&p.data).unwrap();
            settings.provider = crate::chat::engine::Provider::Api;
            settings.api_model = String::new();
            crate::chat::save_settings(&p.data, settings.clone()).unwrap();
            assert!(specters_readiness(Caller::current(), state(), "bond".into()).await.unwrap().connection.is_some(), "an API provider without a model says so");
            settings.api_model = "test/model".into();
            crate::chat::save_settings(&p.data, settings).unwrap();
            assert!(specters_readiness(Caller::current(), state(), "bond".into()).await.unwrap().connection.is_some(), "and without a connection");
            crate::chat::api::save_connection(&p.data, "openrouter", Some("sk-or-v1-gizli-anahtar-0123456789"), None, 1).unwrap();
            let ready = specters_readiness(Caller::current(), state(), "bond".into()).await.unwrap();
            assert!(ready.started && ready.connection.is_none() && !ready.engraved);
            assert!(specters_readiness(Caller::current(), state(), "nope".into()).await.is_err());
            assert!(specters_card(Caller::current(), state(), "nope".into()).await.is_err());
        }
    }
}
