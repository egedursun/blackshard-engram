use std::collections::BTreeSet;

use collective_protocol::api::{SpecterPerson, SpecterSetting, SpecterSettings, MAX_SPECTER_NAME_CHARS};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::engrave::schema;
use crate::error::{AppError, AppResult};

pub const SETTING: &str = "specters";
pub const HIDDEN: &str = "specters.hidden";
pub use collective_protocol::api::{MAX_CUSTOM, PRICE_STEP_MICRO};
pub const PRESETS: [Kind; 4] = [Kind::Legacy, Kind::Bond, Kind::Expert, Kind::Probe];

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Legacy,
    Bond,
    Expert,
    Probe,
    Custom,
}

impl Kind {
    pub fn preset_id(self) -> Option<&'static str> {
        match self {
            Kind::Legacy => Some("legacy"),
            Kind::Bond => Some("bond"),
            Kind::Expert => Some("expert"),
            Kind::Probe => Some("probe"),
            Kind::Custom => None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Soft,
    Hard,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Person {
    pub id: String,
    pub price_micro: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Specter {
    pub id: String,
    pub kind: Kind,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub fields: Vec<u16>,
    #[serde(default)]
    pub mode: Option<Mode>,
    #[serde(default)]
    pub on: bool,
    #[serde(default)]
    pub price_micro: i64,
    #[serde(default)]
    pub everyone: bool,
    #[serde(default)]
    pub people: Vec<Person>,
    #[serde(default)]
    pub workspace: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pricing_guide: Option<String>,
    #[serde(default)]
    pub created_at: i64,
}

impl Specter {
    pub(crate) fn preset(kind: Kind) -> Self {
        Self {
            id: kind.preset_id().unwrap_or_default().to_string(),
            kind,
            name: None,
            description: None,
            fields: Vec::new(),
            mode: (kind != Kind::Legacy).then_some(Mode::Soft),
            on: false,
            price_micro: 0,
            everyone: false,
            people: Vec::new(),
            workspace: false,
            pricing_guide: None,
            created_at: 0,
        }
    }

    pub fn fields(&self) -> Vec<u16> {
        match self.kind {
            Kind::Legacy => schema::sections().iter().flat_map(|s| &s.fields).map(|f| f.id).collect(),
            Kind::Bond => schema::preset(schema::Preset::Bond).to_vec(),
            Kind::Expert => schema::preset(schema::Preset::Expert).to_vec(),
            Kind::Probe => schema::preset(schema::Preset::Probe).to_vec(),
            Kind::Custom => self.fields.clone(),
        }
    }

    pub fn is_legacy(&self) -> bool {
        self.kind == Kind::Legacy
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    #[serde(default)]
    pub paused: bool,
    #[serde(default)]
    pub specters: Vec<Specter>,
}

impl Book {
    pub fn get(&self, id: &str) -> Option<&Specter> {
        self.specters.iter().find(|s| s.id == id)
    }

    fn get_mut(&mut self, id: &str) -> AppResult<&mut Specter> {
        self.specters.iter_mut().find(|s| s.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.specters.unknown")))
    }

    fn customs(&self) -> impl Iterator<Item = &Specter> {
        self.specters.iter().filter(|s| s.kind == Kind::Custom)
    }

    pub fn to_wire(&self, model: Option<String>) -> SpecterSettings {
        SpecterSettings {
            paused: self.paused,
            model,
            specters: self
                .specters
                .iter()
                .map(|s| SpecterSetting {
                    id: s.id.clone(),
                    kind: s.kind.preset_id().unwrap_or("custom").to_string(),
                    name: s.name.clone(),
                    description: (s.kind == Kind::Custom).then(|| s.description.clone()).flatten(),
                    on: s.on,
                    price_micro: s.price_micro,
                    everyone: s.everyone,
                    people: s.people.iter().map(|p| SpecterPerson { id: p.id.clone(), price_micro: p.price_micro }).collect(),
                    workspace: s.workspace,
                    mode: s.mode.map(|m| match m {
                        Mode::Soft => collective_protocol::api::SpecterMode::Soft,
                        Mode::Hard => collective_protocol::api::SpecterMode::Hard,
                    }),
                })
                .collect(),
        }
    }
}

fn normalized(mut book: Book) -> Book {
    let mut specters: Vec<Specter> = PRESETS.iter().map(|&kind| book.specters.iter().find(|s| s.kind == kind).cloned().unwrap_or_else(|| Specter::preset(kind))).collect();
    for preset in specters.iter_mut() {
        preset.id = preset.kind.preset_id().unwrap_or_default().to_string();
        preset.name = None;
        preset.fields.clear();
        if preset.kind == Kind::Legacy {
            preset.mode = None;
        } else if preset.mode.is_none() {
            preset.mode = Some(Mode::Soft);
        }
    }
    let mut customs: Vec<Specter> = book.specters.drain(..).filter(|s| s.kind == Kind::Custom && crate::profiles::is_valid_id(&s.id) && !s.fields.is_empty()).collect();
    customs.sort_by_key(|s| s.created_at);
    customs.truncate(MAX_CUSTOM);
    for custom in customs.iter_mut() {
        if custom.mode.is_none() {
            custom.mode = Some(Mode::Soft);
        }
    }
    specters.extend(customs);
    Book { paused: book.paused, specters }
}

pub fn load(conn: &Connection) -> AppResult<Book> {
    let raw = crate::db::get_setting(conn, SETTING)?;
    Ok(normalized(crate::lenient::over(Book::default(), raw.as_deref(), |_| true)))
}

fn save(conn: &Connection, book: &Book) -> AppResult<()> {
    crate::db::set_setting(conn, SETTING, &serde_json::to_string(book).map_err(|e| AppError::Internal(e.to_string()))?)
}

fn check_price(micro: i64) -> AppResult<()> {
    if micro < 0 || micro % PRICE_STEP_MICRO != 0 {
        return Err(AppError::Validation(crate::t!("core.specters.bad_price")));
    }
    Ok(())
}

#[cfg(test)]
pub const TEST_DESCRIPTION: &str = "Kod yazanlar ve yazılım ekipleri için; derleyiciler, sistem programlama ve takım içi kod inceleme deneyimimi bilir.";

pub struct Draft {
    pub name: String,
    pub description: String,
    pub fields: Vec<u16>,
    pub mode: Mode,
}

pub fn create(conn: &Connection, draft: Draft, now: i64) -> AppResult<Specter> {
    let mut book = load(conn)?;
    if book.customs().count() >= MAX_CUSTOM {
        return Err(AppError::Validation(crate::t!("core.specters.too_many", max = MAX_CUSTOM)));
    }
    let name = draft.name.trim().to_string();
    if name.is_empty() || name.chars().count() > MAX_SPECTER_NAME_CHARS {
        return Err(AppError::Validation(crate::t!("core.specters.bad_name", max = MAX_SPECTER_NAME_CHARS)));
    }
    if book.customs().any(|s| s.name.as_deref().is_some_and(|n| n.to_lowercase() == name.to_lowercase())) {
        return Err(AppError::Validation(crate::t!("core.specters.name_taken")));
    }
    let description = draft.description.trim().to_string();
    if !collective_protocol::api::description_fits(&description) {
        return Err(AppError::Validation(crate::t!("core.specters.bad_description", min = collective_protocol::api::DESCRIPTION_MIN_CHARS, max = collective_protocol::api::DESCRIPTION_MAX_CHARS)));
    }
    let known: BTreeSet<u16> = schema::sections().iter().flat_map(|s| &s.fields).map(|f| f.id).collect();
    let fields: BTreeSet<u16> = draft.fields.into_iter().collect();
    if fields.is_empty() || !fields.is_subset(&known) {
        return Err(AppError::Validation(crate::t!("core.specters.no_fields")));
    }
    let specter = Specter {
        id: crate::commands::common::new_id(),
        kind: Kind::Custom,
        name: Some(name),
        description: Some(description),
        fields: fields.into_iter().collect(),
        mode: Some(draft.mode),
        on: false,
        price_micro: 0,
        everyone: false,
        people: Vec::new(),
        workspace: false,
        pricing_guide: None,
        created_at: now,
    };
    book.specters.push(specter.clone());
    save(conn, &book)?;
    Ok(specter)
}

pub fn delete(conn: &Connection, id: &str) -> AppResult<Book> {
    let mut book = load(conn)?;
    if book.get(id).map(|s| s.kind) != Some(Kind::Custom) {
        return Err(AppError::Validation(crate::t!("core.specters.preset_kept")));
    }
    book.specters.retain(|s| s.id != id);
    save(conn, &book)?;
    crate::db::delete_setting(conn, &crate::engrave::store::specter_card_key(id))?;
    crate::agent::triggers::forget_specter(conn, id)?;
    crate::collective::work::forget_unreachable(conn)?;
    let chat = crate::chat::load_settings_from(conn)?;
    if chat.specter == id {
        crate::chat::store_settings(conn, crate::chat::ChatSettings { specter: String::new(), ..chat })?;
    }
    Ok(book)
}

#[derive(Deserialize, Default, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Patch {
    pub mode: Option<Mode>,
    pub price_micro: Option<i64>,
    pub everyone: Option<bool>,
    pub people: Option<Vec<Person>>,
    pub workspace: Option<bool>,
}

pub fn workspace_supported() -> bool {
    true
}

pub fn update(conn: &Connection, own_id: &str, id: &str, patch: Patch) -> AppResult<Book> {
    let mut book = load(conn)?;
    let specter = book.get_mut(id)?;
    if let Some(mode) = patch.mode {
        if specter.is_legacy() {
            return Err(AppError::Validation(crate::t!("core.specters.legacy_mode")));
        }
        specter.mode = Some(mode);
    }
    if let Some(price) = patch.price_micro {
        check_price(price)?;
        specter.price_micro = price;
    }
    if let Some(everyone) = patch.everyone {
        specter.everyone = everyone;
    }
    if let Some(people) = patch.people {
        let mut seen = BTreeSet::new();
        for person in &people {
            if !crate::profiles::is_valid_id(&person.id) {
                return Err(AppError::Validation(crate::t!("core.specters.bad_person")));
            }
            if person.id == own_id {
                return Err(AppError::Validation(crate::t!("core.specters.self_person")));
            }
            if !seen.insert(person.id.as_str()) {
                return Err(AppError::Validation(crate::t!("core.specters.person_twice")));
            }
            if let Some(price) = person.price_micro {
                check_price(price)?;
            }
        }
        specter.people = people;
    }
    if let Some(workspace) = patch.workspace {
        if workspace && !workspace_supported() {
            return Err(AppError::Validation(crate::t!("core.specters.workspace_unsupported")));
        }
        specter.workspace = workspace;
    }
    save(conn, &book)?;
    crate::collective::work::forget_unreachable(conn)?;
    Ok(book)
}

pub fn set_pricing_guide(conn: &Connection, id: &str, text: Option<&str>) -> AppResult<Book> {
    let mut book = load(conn)?;
    let specter = book.get_mut(id)?;
    specter.pricing_guide = text.filter(|t| !crate::collective::offers::untouched(t)).map(|t| t.replace("\r\n", "\n"));
    save(conn, &book)?;
    Ok(book)
}

pub fn set_on(conn: &Connection, id: &str, on: bool) -> AppResult<Book> {
    let mut book = load(conn)?;
    book.get_mut(id)?.on = on;
    save(conn, &book)?;
    Ok(book)
}

pub fn set_paused(conn: &Connection, paused: bool) -> AppResult<Book> {
    let mut book = load(conn)?;
    book.paused = paused;
    save(conn, &book)?;
    Ok(book)
}

pub fn turn_all_off(conn: &Connection) -> AppResult<bool> {
    let mut book = load(conn)?;
    let any = book.specters.iter().any(|s| s.on);
    for specter in book.specters.iter_mut() {
        specter.on = false;
    }
    save(conn, &book)?;
    Ok(any)
}

const SESSION: &str = "specters.session.";

pub async fn render_prompt(state: &crate::state::AppState, data: &std::sync::Arc<crate::user_data::UserData>, persona: &crate::chat::Persona, settings: &crate::chat::ChatSettings, extra: bool, viewer: &crate::agent::Viewer) -> AppResult<String> {
    match viewer.specters.as_deref() {
        Some(selection) => {
            let projection = projection(state, data, selection, crate::i18n::current()).await?;
            crate::chat::render_specter_prompt(data, persona, settings, extra, viewer, &projection)
        }
        None => crate::chat::render_prompt_with(data, persona, settings, extra, viewer),
    }
}

pub async fn projection(state: &crate::state::AppState, data: &std::sync::Arc<crate::user_data::UserData>, selection: &[String], lang: crate::i18n::Lang) -> AppResult<crate::chat::Projection> {
    let book = load(&*data.conn()?)?;
    let chosen: Vec<&Specter> = book.specters.iter().filter(|s| selection.contains(&s.id)).collect();
    let legacy = chosen.iter().any(|s| s.is_legacy());
    let fields: BTreeSet<u16> = chosen.iter().flat_map(|s| s.fields()).collect();
    let cards = {
        let conn = data.conn()?;
        let mut cards = Vec::new();
        if legacy {
            if let Some((_, body)) = crate::engrave::store::body(&conn)? {
                cards.push(body);
            }
        }
        for specter in chosen.iter().filter(|s| !s.is_legacy()) {
            if let Some(body) = crate::db::get_setting(&conn, &crate::engrave::store::specter_card_key(&specter.id))? {
                cards.push(body);
            }
        }
        cards
    };
    let archive = state.search.specter_archive(&data.profile_id, selection, lang, crate::tools::registry::people_entry(data).is_none_or(|e| e.enabled)).await?;
    Ok(crate::chat::Projection { legacy, fields, cards, archive })
}

pub fn label(specter: &Specter) -> String {
    match specter.kind {
        Kind::Custom => specter.name.clone().unwrap_or_default(),
        kind => crate::i18n::t(&format!("ai.specter.kinds.{}", serde_json::to_value(kind).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default())),
    }
}

pub fn chat_choice(conn: &Connection, settings: &crate::chat::ChatSettings) -> AppResult<Option<Specter>> {
    if settings.specter.is_empty() {
        return Ok(None);
    }
    let Some(specter) = load(conn)?.get(&settings.specter).cloned() else { return Ok(None) };
    if !crate::engrave::store::has_card(conn, &specter)? {
        return Err(AppError::Validation(crate::t!("core.specters.chat_no_card", name = label(&specter))));
    }
    Ok(Some(specter))
}

pub fn set_session_selection(conn: &Connection, session: &str, selection: Option<&[String]>) -> AppResult<()> {
    let key = format!("{SESSION}{session}");
    match selection.filter(|s| !s.is_empty()) {
        Some(list) => crate::db::set_setting(conn, &key, &serde_json::to_string(list).map_err(|e| AppError::Internal(e.to_string()))?),
        None => crate::db::delete_setting(conn, &key),
    }
}

pub fn forget_session(conn: &Connection, session: &str) -> AppResult<()> {
    crate::db::delete_setting(conn, &format!("{SESSION}{session}"))
}

pub fn session_selection(conn: &Connection, session: &str) -> AppResult<Option<Vec<String>>> {
    let raw = crate::db::get_setting(conn, &format!("{SESSION}{session}"))?;
    let list: Vec<String> = crate::lenient::over(Vec::new(), raw.as_deref(), |_| true);
    Ok((!list.is_empty()).then_some(list))
}

pub fn hidden(conn: &Connection) -> AppResult<std::collections::HashSet<String>> {
    let raw = crate::db::get_setting(conn, HIDDEN)?;
    Ok(crate::lenient::over(Vec::<String>::new(), raw.as_deref(), |_| true).into_iter().collect())
}

pub fn set_hidden(conn: &Connection, record_key: &str, hide: bool) -> AppResult<()> {
    let valid = record_key.split_once(':').is_some_and(|(kind, id)| ["answer", "memory", "writing", "experience", "anecdote", "person", "photo", "media"].contains(&kind) && !id.is_empty());
    if !valid {
        return Err(AppError::Validation(crate::t!("core.specters.unknown_record")));
    }
    let mut set = hidden(conn)?;
    let changed = if hide { set.insert(record_key.to_string()) } else { set.remove(record_key) };
    if changed {
        let mut list: Vec<String> = set.into_iter().collect();
        list.sort();
        crate::db::set_setting(conn, HIDDEN, &serde_json::to_string(&list).map_err(|e| AppError::Internal(e.to_string()))?)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
