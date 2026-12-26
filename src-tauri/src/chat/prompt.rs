use chrono::{Datelike, Local, NaiveDate, Timelike};

use super::ChatSettings;
use crate::agent::Viewer;
use crate::error::AppResult;
use crate::user_data::UserData;

use crate::i18n::Lang;

fn long_date_in(lang: Lang, date: NaiveDate) -> String {
    let month = crate::i18n::t_in(lang, &format!("ai.date.months.m{}", date.month()));
    crate::tf_in!(lang, "ai.date.long", day = date.day(), month = month, year = date.year())
}

fn full_date_in(lang: Lang, date: NaiveDate) -> String {
    let weekday = crate::i18n::t_in(lang, &format!("ai.date.weekdays.d{}", date.weekday().number_from_monday()));
    crate::tf_in!(lang, "ai.date.full", date = long_date_in(lang, date), weekday = weekday)
}

fn long_date(date: NaiveDate) -> String {
    long_date_in(crate::i18n::current(), date)
}

fn full_date(date: NaiveDate) -> String {
    full_date_in(crate::i18n::current(), date)
}

fn timezone_name(now: &chrono::DateTime<Local>) -> String {
    iana_time_zone::get_timezone().unwrap_or_else(|_| now.format("UTC%:z").to_string())
}

fn local_day(ms: i64) -> NaiveDate {
    chrono::DateTime::from_timestamp_millis(ms).map(|d| d.with_timezone(&Local).date_naive()).unwrap_or_else(|| Local::now().date_naive())
}

pub fn day_label(ms: i64) -> String {
    long_date(local_day(ms))
}

pub fn iso_day(ms: i64) -> String {
    local_day(ms).format("%Y-%m-%d").to_string()
}

pub fn iso_time(ms: i64) -> String {
    chrono::TimeZone::timestamp_millis_opt(&Local, ms).single().map(|t| t.format("%Y-%m-%d %H:%M").to_string()).unwrap_or_default()
}

pub fn day_bounds(day: &str) -> Option<(i64, i64)> {
    let date = NaiveDate::parse_from_str(day.trim(), "%Y-%m-%d").ok()?;
    let start = date.and_hms_opt(0, 0, 0)?.and_local_timezone(Local).earliest()?.timestamp_millis();
    let end = date.and_hms_milli_opt(23, 59, 59, 999)?.and_local_timezone(Local).latest()?.timestamp_millis();
    Some((start, end))
}

pub fn now_line() -> String {
    let now = Local::now();
    crate::t!("ai.chat.now", today = full_date(now.date_naive()), time = format!("{:02}:{:02}", now.hour(), now.minute()), timezone = timezone_name(&now))
}

#[derive(Clone)]
pub struct Persona {
    pub name: String,
    pub birth_date: Option<String>,
    pub gender: crate::profiles::Gender,
}

fn archive_summary(data: &UserData, lang: Lang) -> AppResult<String> {
    let people_on = crate::tools::registry::people_entry(data).is_none_or(|e| e.enabled);
    let conn = data.conn()?;
    let answers: i64 = conn.query_row("SELECT COUNT(*) FROM answers WHERE COALESCE(edited_text, raw_text) IS NOT NULL AND trim(COALESCE(edited_text, raw_text)) <> ''", [], |r| r.get(0))?;
    let (memories, first, last): (i64, Option<String>, Option<String>) = conn.query_row(
        "SELECT COUNT(*), MIN(substr(date_from, 1, 4)), MAX(substr(date_to, 1, 4)) FROM memories WHERE COALESCE(edited_text, raw_text) IS NOT NULL AND trim(COALESCE(edited_text, raw_text)) <> ''",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let writings: i64 = conn.query_row("SELECT COUNT(*) FROM writings", [], |r| r.get(0))?;
    let photos: i64 = conn.query_row("SELECT COUNT(*) FROM photos WHERE owner_kind NOT IN ('person', 'anecdote')", [], |r| r.get(0))?;
    let experiences = crate::experience::store::count(&conn)?;
    let people = if people_on {
        let people: i64 = conn.query_row("SELECT COUNT(*) FROM people", [], |r| r.get(0))?;
        let anecdotes: i64 = conn.query_row("SELECT COUNT(*) FROM anecdotes WHERE trim(COALESCE(edited_text, raw_text, '')) <> ''", [], |r| r.get(0))?;
        Some((people, anecdotes))
    } else {
        None
    };
    Ok(archive_text(lang, &Archive { answers, memories, first, last, writings, experiences, photos, people }))
}

pub struct Archive {
    pub answers: i64,
    pub memories: i64,
    pub first: Option<String>,
    pub last: Option<String>,
    pub writings: i64,
    pub experiences: i64,
    pub photos: i64,
    pub people: Option<(i64, i64)>,
}

pub fn archive_text(lang: Lang, a: &Archive) -> String {
    let span = match (a.first.as_deref(), a.last.as_deref()) {
        (Some(from), Some(to)) if from != to => crate::tf_in!(lang, "ai.chat.archive_range", from = from, to = to),
        (Some(year), _) => crate::tf_in!(lang, "ai.chat.archive_year", year = year),
        _ => String::new(),
    };
    let mut summary = crate::tf_in!(lang, "ai.chat.archive", answers = a.answers, memories = a.memories, span = span, writings = a.writings, experiences = a.experiences, photos = a.photos);
    if let Some((people, anecdotes)) = a.people.filter(|(p, n)| p + n > 0) {
        summary.push_str(&crate::tf_in!(lang, "ai.chat.archive_people", people = people, anecdotes = anecdotes));
    }
    summary
}

pub(crate) fn extra_tools(data: &UserData, specter: bool) -> String {
    let entries = crate::tools::registry::load(data).unwrap_or_default();
    let on = |id: &str| entries.iter().find(|e| e.id == id).filter(|e| e.enabled);
    let mut parts: Vec<String> = Vec::new();
    if let Some(collective) = on(crate::tools::registry::COLLECTIVE).filter(|_| !specter && crate::collective::discovery::unavailable_for(data).is_none()) {
        if collective.tool_enabled(crate::tools::collective::SEARCH) || collective.tool_enabled(crate::tools::collective::INSPECT) {
            parts.push(crate::t!("ai.chat.tools.collective"));
        }
    }
    if let Some(web) = on(crate::tools::registry::WEB) {
        let search = web.tool_enabled("web_search");
        let fetch = web.tool_enabled("web_fetch");
        if search && fetch {
            parts.push(crate::t!("ai.chat.tools.web_both"));
        } else if fetch {
            parts.push(crate::t!("ai.chat.tools.web_fetch"));
        } else if search {
            parts.push(crate::t!("ai.chat.tools.web_search"));
        }
    }
    let services: Vec<String> = entries.iter().filter(|e| e.enabled && !e.builtin()).map(|e| e.name.clone()).collect();
    if !services.is_empty() {
        parts.push(crate::t!("ai.chat.tools.services", services = services.join(", ")));
    }
    if parts.is_empty() {
        return String::new();
    }
    crate::t!("ai.chat.tools.section", tools = parts.join("\n"))
}

fn proactive_line(data: &UserData) -> String {
    let settings = crate::agent::proactive::load(data).map(|s| s.settings).unwrap_or_default();
    let now = if settings.enabled {
        let every = if settings.every == 1 { crate::i18n::t(&format!("ai.agent.prompt.every_one.{}", settings.unit.key())) } else { crate::i18n::tf(&format!("ai.agent.prompt.every.{}", settings.unit.key()), &[("n", &settings.every)]) };
        crate::t!("ai.agent.prompt.proactive_on", every = every, from = format!("{:02}:00", settings.quiet_from), to = format!("{:02}:00", settings.quiet_to))
    } else {
        crate::t!("ai.agent.prompt.proactive_off")
    };
    crate::t!("ai.agent.prompt.proactive", now = now)
}

fn memory_values(data: &UserData, viewer: Option<&Viewer>, tools_on: bool) -> AppResult<Values> {
    let memory = crate::tools::registry::agent_memory_enabled(data);
    let documents = tools_on && crate::tools::registry::documents_enabled(data);
    let images = tools_on && crate::tools::registry::images_enabled(data);
    let writings = tools_on && crate::tools::registry::artifacts_enabled(data);
    let beside = viewer.is_some_and(|v| v.works);
    let on = |id: &str| tools_on && beside && crate::tools::registry::enabled(data, id);
    let (system, screen, tasks, triggers, agents) = (on(crate::tools::registry::SYSTEM), on(crate::tools::registry::SCREEN), on(crate::tools::registry::TASKS), on(crate::tools::registry::TRIGGERS), on(crate::tools::registry::AGENTS));
    let mcp = viewer.is_some_and(|v| v.session.is_none() && !v.replies);
    let drawing = tools_on && viewer.is_some() && crate::commands::generation::drawing_available(data);
    let composing = tools_on && viewer.is_some() && crate::commands::generation::composing_available(data);
    let recalling = tools_on && crate::tools::registry::find(data, crate::tools::registry::SONGS).is_ok_and(|e| e.enabled && [crate::tools::compose::SEARCH, crate::tools::compose::LIST, crate::tools::compose::OPEN].iter().any(|t| e.tool_enabled(t)));
    let telling = tools_on && beside && crate::tools::registry::conversation_tool_on(data, crate::agent::conversation::REACH);
    let remembering = tools_on && crate::tools::registry::find(data, crate::tools::registry::DRAWINGS).is_ok_and(|e| e.enabled && [crate::tools::draw::SEARCH, crate::tools::draw::LIST, crate::tools::draw::VIEW].iter().any(|t| e.tool_enabled(t)));
    let giving = tools_on && mcp && crate::tools::registry::find(data, crate::tools::registry::DOCUMENTS).is_ok_and(|e| e.enabled && e.tool_enabled(crate::tools::documents::FILE_SEND));
    let listening = on(crate::tools::registry::AUDIO) && crate::tools::registry::find(data, crate::tools::registry::AUDIO).is_ok_and(|e| e.tool_enabled(crate::tools::listen::LISTEN));
    let present = viewer.is_some_and(|v| v.present);
    let asks = tools_on && present && crate::tools::registry::conversation_tool_on(data, crate::agent::conversation::ASK);
    let reaching = tools_on && present && crate::tools::registry::conversation_tool_on(data, crate::agent::conversation::PROACTIVE);
    let silence = tools_on && viewer.is_some_and(|v| v.replies) && crate::tools::registry::conversation_tool_on(data, crate::agent::conversation::SILENT);
    let workspace = if system { crate::tools::computer::load(data).map(|s| s.workspace).unwrap_or_default() } else { String::new() };
    let pick = |persona_key: &str, narrator_key: &str, on: bool| if on { (crate::i18n::t(persona_key), crate::i18n::t(narrator_key)) } else { (String::new(), String::new()) };
    let parts = [
        pick("ai.agent.prompt.memory", "ai.agent.prompt.memory_ref", memory && tools_on),
        pick("ai.agent.prompt.documents", "ai.agent.prompt.documents_ref", documents),
        pick("ai.agent.prompt.images", "ai.agent.prompt.images_ref", images),
        pick("ai.agent.prompt.file_send", "ai.agent.prompt.file_send_ref", giving),
        pick("ai.agent.prompt.draw", "ai.agent.prompt.draw_ref", drawing),
        pick("ai.agent.prompt.reach", "ai.agent.prompt.reach_ref", telling),
        pick("ai.agent.prompt.drawings", "ai.agent.prompt.drawings_ref", remembering),
        pick("ai.agent.prompt.compose", "ai.agent.prompt.compose_ref", composing),
        pick("ai.agent.prompt.songs", "ai.agent.prompt.songs_ref", recalling),
        if listening { (crate::i18n::t("ai.agent.prompt.audio"), String::new()) } else { (String::new(), String::new()) },
        match pick(if viewer.is_some_and(|v| v.session.is_none() && v.replies) { "ai.agent.prompt.artifacts_api" } else { "ai.agent.prompt.artifacts" }, "ai.agent.prompt.artifacts_ref", writings) {
            (_, narrator) if !beside => (String::new(), narrator),
            both => both,
        },
        if system { (crate::t!("ai.agent.prompt.system", workspace = workspace), String::new()) } else { (String::new(), String::new()) },
        if screen { (crate::i18n::t("ai.agent.prompt.screen"), String::new()) } else { (String::new(), String::new()) },
        if tasks { (crate::i18n::t("ai.agent.prompt.tasks"), String::new()) } else { (String::new(), String::new()) },
        if triggers { (crate::i18n::t("ai.agent.prompt.triggers"), String::new()) } else { (String::new(), String::new()) },
        if agents { (crate::i18n::t("ai.agent.prompt.agents"), String::new()) } else { (String::new(), String::new()) },
        if asks { (crate::i18n::t("ai.agent.prompt.ask"), String::new()) } else { (String::new(), String::new()) },
        if silence { (crate::i18n::t("ai.agent.prompt.silent"), String::new()) } else { (String::new(), String::new()) },
        if reaching { (proactive_line(data), String::new()) } else { (String::new(), String::new()) },
    ];
    let join = |narrator: bool| parts.iter().map(|(p, n)| if narrator { n.clone() } else { p.clone() }).filter(|t| !t.is_empty()).collect::<Vec<_>>().join("\n");
    let (tools, tools_ref) = (join(false), join(true));
    let memory_tools = if tools.is_empty() { String::new() } else { crate::t!("ai.agent.prompt.section", tools = tools) };
    let memory_tools_ref = if tools_ref.is_empty() { String::new() } else { crate::t!("ai.agent.prompt.section_ref", tools = tools_ref) };
    let (conversations, conversations_ref) = match viewer {
        None => (String::new(), String::new()),
        Some(viewer) => {
            let digest = if memory { crate::agent::digest(&*data.conn()?, viewer)? } else { String::new() };
            let unsure = memory && tools_on && viewer.present && crate::tools::registry::find(data, crate::tools::registry::MEMORY).is_ok_and(|e| e.tool_enabled(crate::agent::tools::SPEAKER)) && crate::tools::registry::people_entry(data).is_none_or(|e| e.enabled && e.tool_enabled("find_people")) && crate::agent::person::unsure(&*data.conn()?, viewer)?;
            let speaker = match (viewer.session.as_deref(), viewer.speaker.as_deref()) {
                (_, Some(name)) => {
                    let with = crate::t!("ai.agent.prompt.talking_with", name = data.conn().ok().and_then(|c| crate::collective::threads::name_of(&c, name)).unwrap_or_else(|| name.to_string()));
                    if unsure {
                        format!("{with} {}", crate::t!("ai.agent.prompt.talking_same_name"))
                    } else {
                        with
                    }
                }
                (Some(_), None) if memory => crate::t!("ai.agent.prompt.talking_unknown_tool"),
                (Some(_), None) => crate::t!("ai.agent.prompt.talking_unknown"),
                (None, None) if viewer.own_conversation && memory => crate::t!("ai.agent.prompt.talking_unknown_tool"),
                (None, None) if viewer.own_conversation => crate::t!("ai.agent.prompt.talking_unknown"),
                (None, None) => String::new(),
            };
            let recent = if digest.is_empty() { String::new() } else { crate::t!("ai.agent.prompt.recent", entries = digest) };
            let remember = if memory && tools_on && (viewer.session.is_some() || viewer.works) { crate::t!("ai.agent.prompt.remember") } else { String::new() };
            let open = if tasks { crate::agent::tasks::digest(&*data.conn()?, viewer)? } else { String::new() };
            let open = if open.is_empty() { String::new() } else { crate::t!("ai.agent.prompt.tasks_open", entries = open) };
            let scheduled = if triggers { crate::agent::triggers::digest(&*data.conn()?, viewer)? } else { String::new() };
            let scheduled = if scheduled.is_empty() { String::new() } else { crate::t!("ai.agent.prompt.triggers_set", entries = scheduled) };
            let body = [speaker, remember, open, scheduled, recent].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join("\n\n");
            let persona = if body.is_empty() { String::new() } else { crate::t!("ai.agent.prompt.conversations", body = body) };
            let narrator = if digest.is_empty() { String::new() } else { crate::t!("ai.agent.prompt.conversations_ref", entries = digest) };
            (persona, narrator)
        }
    };
    Ok(vec![("memory_tools", memory_tools), ("memory_tools_ref", memory_tools_ref), ("conversations", conversations), ("conversations_ref", conversations_ref)])
}

#[cfg(test)]
pub fn render_prompt(data: &UserData, persona: &Persona, settings: &ChatSettings, viewer: &Viewer) -> AppResult<String> {
    render_prompt_with(data, persona, settings, true, viewer)
}

type Values = Vec<(&'static str, String)>;

fn prompt_values(data: &UserData, persona: &Persona, settings: &ChatSettings, extra: bool, viewer: Option<&Viewer>, tools_on: bool) -> AppResult<Values> {
    prompt_values_in(crate::i18n::current(), data, persona, settings, extra, viewer, tools_on)
}

fn prompt_values_in(lang: Lang, data: &UserData, persona: &Persona, settings: &ChatSettings, extra: bool, viewer: Option<&Viewer>, tools_on: bool) -> AppResult<Values> {
    let now = Local::now();
    let today = now.date_naive();
    let birth = persona.birth_date.as_deref().and_then(|b| NaiveDate::parse_from_str(b, "%Y-%m-%d").ok());
    let age = birth
        .map(|b| {
            let mut years = today.year() - b.year();
            if (today.month(), today.day()) < (b.month(), b.day()) {
                years -= 1;
            }
            years.to_string()
        })
        .unwrap_or_else(|| crate::i18n::t_in(lang, "ai.chat.unknown"));
    let timezone = timezone_name(&now);
    let mut values: Values = vec![
        ("extra_tools", if extra { format!("{}{}", extra_tools(data, viewer.is_some_and(|v| v.specters.is_some())), crate::collective::offers::prompt_section(data, viewer, lang)) } else { String::new() }),
        ("offer_status", if extra { crate::collective::offers::status_section(data, viewer, lang) } else { String::new() }),
        ("name", persona.name.clone()),
        ("birth_date", birth.map(|b| long_date_in(lang, b)).unwrap_or_else(|| crate::i18n::t_in(lang, "ai.chat.unknown"))),
        ("age", age),
        ("gender", crate::i18n::t_in(lang, &format!("ai.chat.gender.{}", persona.gender.code()))),
        ("today", full_date_in(lang, today)),
        ("time", format!("{:02}:{:02}", now.hour(), now.minute())),
        ("timezone", timezone),
        ("language", lang.native_name().into()),
        ("archive", archive_summary(data, lang)?),
        ("text_alias", crate::search::schema::text_alias(&data.profile_id)),
        ("photo_alias", crate::search::photos::alias(&data.profile_id)),
        ("query_count", settings.query_count.to_string()),
        ("retrieval_size", settings.retrieval_size.to_string()),
    ];
    values.extend(card_values(data, persona, lang)?);
    values.extend(photo_values(data, persona));
    values.extend(people_values(data, persona));
    values.extend(media_values(data));
    values.extend(dna_values(data));
    values.extend(memory_values(data, viewer, tools_on)?);
    Ok(values)
}

fn photo_values(data: &UserData, persona: &Persona) -> Values {
    let on = |tool: &str| crate::tools::registry::photos_tool_on(data, tool);
    let (search, view) = (on("search_photos"), on("view_photos"));
    let lines = [("search", search), ("list", on("list_photos")), ("view", view), ("face", on("see_own_face")), ("body", on("see_own_body"))];
    let own = lines.iter().filter(|(_, on)| *on).map(|(key, _)| format!("\n  - {}", crate::i18n::t(&format!("ai.agent.prompt.photo_{key}")))).collect::<String>();
    let reference = lines
        .iter()
        .filter(|(_, on)| *on)
        .map(|(key, _)| format!("\n  - {}", crate::i18n::tf(&format!("ai.agent.prompt.photo_{key}_ref"), &[("name", &persona.name)])))
        .collect::<String>();
    vec![("photo_tools", own), ("photo_tools_ref", reference), ("photo_research", photo_research(data, crate::i18n::current()))]
}

fn photo_research(data: &UserData, lang: crate::i18n::Lang) -> String {
    let on = |tool: &str| crate::tools::registry::photos_tool_on(data, tool);
    match (on("search_photos"), on("view_photos")) {
        (true, true) => format!(" {}", crate::i18n::t_in(lang, "ai.engrave.prompt.photos_both")),
        (true, false) => format!(" {}", crate::i18n::t_in(lang, "ai.engrave.prompt.photos_search")),
        (false, true) => format!(" {}", crate::i18n::t_in(lang, "ai.engrave.prompt.photos_view")),
        (false, false) => String::new(),
    }
}

fn media_values(data: &UserData) -> Values {
    let entry = crate::tools::registry::find(data, crate::tools::registry::PERCEPTION).ok().filter(|e| e.enabled);
    let tools: Vec<&str> = match entry {
        Some(e) if crate::tools::perceive::available(data) => crate::tools::perceive::NAMES.into_iter().filter(|t| e.tool_enabled(t)).collect(),
        _ => Vec::new(),
    };
    if tools.is_empty() {
        return vec![("media_section", String::new()), ("media_section_ref", String::new())];
    }
    let alias = crate::perception::index::alias(crate::perception::store::Scope::Engram, &data.profile_id);
    let lines: String = tools.iter().map(|t| format!("\n  - {}", crate::i18n::t(&format!("ai.agent.prompt.media_{t}")))).collect();
    vec![
        ("media_section", format!("{}{lines}", crate::t!("ai.agent.prompt.media", alias = alias))),
        ("media_section_ref", format!("{}{lines}", crate::t!("ai.agent.prompt.media_ref", alias = alias))),
    ]
}

fn dna_values(data: &UserData) -> Values {
    let entry = crate::tools::registry::find(data, crate::tools::registry::DNA).ok().filter(|e| e.enabled);
    let tools: Vec<&str> = match entry {
        Some(e) if crate::tools::dna::available(data) => crate::tools::dna::NAMES.into_iter().filter(|t| e.tool_enabled(t)).collect(),
        _ => Vec::new(),
    };
    if tools.is_empty() {
        return vec![("dna_section", String::new()), ("dna_section_ref", String::new())];
    }
    let lines: String = tools.iter().map(|t| format!("\n  - {}", crate::i18n::t(&format!("ai.agent.prompt.dna_{t}")))).collect();
    vec![("dna_section", format!("{}{lines}", crate::t!("ai.agent.prompt.dna"))), ("dna_section_ref", format!("{}{lines}", crate::t!("ai.agent.prompt.dna_ref")))]
}

fn people_research(data: &UserData, lang: crate::i18n::Lang) -> String {
    if !crate::tools::registry::people_entry(data).is_none_or(|e| e.enabled) {
        return String::new();
    }
    let alias = crate::search::people_index::alias(&data.profile_id);
    format!("\n{}", crate::tf_in!(lang, "ai.engrave.prompt.people", alias = alias))
}

fn people_values(data: &UserData, persona: &Persona) -> Values {
    let entry = crate::tools::registry::people_entry(data);
    if !entry.as_ref().is_none_or(|e| e.enabled) {
        return vec![("people_section", String::new()), ("people_section_ref", String::new()), ("people_research", String::new())];
    }
    let on = |tool: &str| entry.as_ref().is_none_or(|e| e.tool_enabled(tool));
    let alias = crate::search::people_index::alias(&data.profile_id);
    let tools = match (on("find_people"), on("read_person")) {
        (true, true) => format!("\n  - {}", crate::t!("ai.agent.prompt.people_both")),
        (true, false) => format!("\n  - {}", crate::t!("ai.agent.prompt.people_find")),
        (false, true) => format!("\n  - {}", crate::t!("ai.agent.prompt.people_read")),
        (false, false) => String::new(),
    };
    vec![
        ("people_section", format!("\n\n{}{tools}", crate::t!("ai.agent.prompt.people", alias = alias))),
        ("people_section_ref", format!("\n\n{}{tools}", crate::t!("ai.agent.prompt.people_ref", alias = alias, name = persona.name))),
        ("people_research", people_research(data, crate::i18n::current())),
    ]
}

fn card_values(data: &UserData, persona: &Persona, lang: crate::i18n::Lang) -> AppResult<Values> {
    let card = crate::engrave::store::body(&*data.conn()?)?;
    Ok(match card {
        Some((_, body)) => vec![
            ("recall", crate::i18n::t_in(lang, "ai.engrave.prompt.recall_card")),
            ("recall_ref", crate::tf_in!(lang, "ai.engrave.prompt.recall_card_ref", name = persona.name)),
            ("identity_ref", crate::tf_in!(lang, "ai.engrave.prompt.section_ref", name = persona.name, body = body)),
            ("identity", crate::tf_in!(lang, "ai.engrave.prompt.section", body = body)),
        ],
        None => vec![
            ("recall", crate::i18n::t_in(lang, "ai.engrave.prompt.recall_plain")),
            ("recall_ref", crate::tf_in!(lang, "ai.engrave.prompt.recall_plain_ref", name = persona.name)),
            ("identity_ref", String::new()),
            ("identity", String::new()),
        ],
    })
}

fn fill(template: &str, values: Values) -> String {
    let mut text = template.to_string();
    for (key, value) in values {
        text = text.replace(&format!("{{{{{key}}}}}"), &value);
    }
    text
}

pub fn render_prompt_with(data: &UserData, persona: &Persona, settings: &ChatSettings, extra: bool, viewer: &Viewer) -> AppResult<String> {
    Ok(fill(crate::i18n::system_prompt(crate::i18n::current()), prompt_values(data, persona, settings, extra, Some(viewer), extra)?))
}

const NAMES_FIELD: u16 = 1;
const GENDER_FIELD: u16 = 3;

pub struct Projection {
    pub legacy: bool,
    pub fields: std::collections::BTreeSet<u16>,
    pub cards: Vec<String>,
    pub archive: String,
}

impl Projection {
    pub fn named(&self) -> bool {
        self.legacy || self.fields.contains(&NAMES_FIELD)
    }

    pub fn gendered(&self) -> bool {
        self.legacy || self.fields.contains(&GENDER_FIELD)
    }
}

fn set(values: &mut Values, key: &str, value: String) {
    if let Some(slot) = values.iter_mut().find(|(k, _)| *k == key) {
        slot.1 = value;
    }
}

fn basics(lang: Lang, projection: &Projection) -> String {
    let mut text = crate::i18n::t_in(lang, "ai.specter.basics_title");
    if projection.named() {
        text.push_str(&crate::i18n::t_in(lang, "ai.specter.basics_name"));
    }
    if projection.gendered() {
        text.push_str(&crate::i18n::t_in(lang, "ai.specter.basics_gender"));
    }
    text.push_str(&crate::i18n::t_in(lang, "ai.specter.basics_language"));
    text.push_str(&crate::i18n::t_in(lang, if projection.named() && projection.gendered() { "ai.specter.basics_age_note" } else { "ai.specter.basics_hidden" }));
    text.push_str(&crate::i18n::t_in(lang, "ai.specter.basics_private"));
    text.push('\n');
    text.replace("{name}", "{{name}}").replace("{birth_date}", "{{birth_date}}").replace("{age}", "{{age}}").replace("{gender}", "{{gender}}").replace("{language}", "{{language}}")
}

pub fn render_specter_prompt(data: &UserData, persona: &Persona, settings: &ChatSettings, extra: bool, viewer: &Viewer, projection: &Projection) -> AppResult<String> {
    let lang = crate::i18n::current();
    let shown = if projection.named() { persona.clone() } else { Persona { name: crate::i18n::t_in(lang, "ai.specter.unnamed"), birth_date: None, ..persona.clone() } };
    let mut values = prompt_values_in(lang, data, &shown, settings, extra, Some(viewer), extra)?;
    set(&mut values, "archive", projection.archive.clone());
    if !projection.gendered() {
        set(&mut values, "gender", crate::i18n::t_in(lang, "ai.chat.unknown"));
    }
    if !projection.legacy {
        set(&mut values, "dna_section", String::new());
        set(&mut values, "dna_section_ref", String::new());
    }
    {
        let body = projection.cards.join("\n\n");
        let card = if body.trim().is_empty() {
            [
                ("recall", crate::i18n::t_in(lang, "ai.engrave.prompt.recall_plain")),
                ("recall_ref", crate::tf_in!(lang, "ai.engrave.prompt.recall_plain_ref", name = shown.name)),
                ("identity_ref", String::new()),
                ("identity", String::new()),
            ]
        } else {
            [
                ("recall", crate::i18n::t_in(lang, "ai.engrave.prompt.recall_card")),
                ("recall_ref", crate::tf_in!(lang, "ai.engrave.prompt.recall_card_ref", name = shown.name)),
                ("identity_ref", crate::tf_in!(lang, "ai.engrave.prompt.section_ref", name = shown.name, body = body)),
                ("identity", crate::tf_in!(lang, "ai.engrave.prompt.section", body = body)),
            ]
        };
        for (key, value) in card {
            set(&mut values, key, value);
        }
    }
    let mut template = crate::i18n::system_prompt(lang).to_string();
    if !projection.named() {
        template = splice_identity(&template, &crate::i18n::t_in(lang, "ai.specter.who_heading"), &crate::i18n::t_in(lang, "ai.specter.who_unnamed")).unwrap_or(template);
    }
    template = splice_identity(&template, &crate::i18n::t_in(lang, "ai.specter.basics_heading"), &basics(lang, projection)).unwrap_or(template);
    Ok(fill(&template, values))
}

pub fn render_engrave_prompt(data: &UserData, persona: &Persona, settings: &ChatSettings, lang: crate::i18n::Lang) -> AppResult<String> {
    let values: Values = prompt_values_in(lang, data, persona, settings, false, None, false)?
        .into_iter()
        .filter(|(key, _)| !matches!(*key, "identity" | "identity_ref" | "recall" | "recall_ref" | "memory_tools" | "memory_tools_ref" | "conversations" | "conversations_ref"))
        .map(|(key, value)| match key {
            "photo_research" => (key, photo_research(data, lang)),
            "people_research" => (key, people_research(data, lang)),
            _ => (key, value),
        })
        .collect();
    Ok(fill(crate::i18n::engrave_prompt(lang), values))
}

fn agent_basics(lang: Lang, projection: &Projection) -> String {
    let mut text = crate::i18n::t_in(lang, "ai.specter.agent_title");
    if projection.named() {
        text.push_str(&crate::i18n::t_in(lang, "ai.specter.agent_name"));
    }
    if projection.gendered() {
        text.push_str(&crate::i18n::t_in(lang, "ai.specter.agent_gender"));
    }
    text.push_str(&crate::i18n::t_in(lang, "ai.specter.agent_language"));
    if !(projection.named() && projection.gendered()) {
        text.push_str(&crate::i18n::t_in(lang, "ai.specter.agent_hidden"));
    }
    text.replace("{name}", "{{name}}").replace("{birth_date}", "{{birth_date}}").replace("{age}", "{{age}}").replace("{gender}", "{{gender}}").replace("{language}", "{{language}}")
}

pub fn render_spectral_prompt(data: &UserData, persona: &Persona, settings: &ChatSettings, lang: Lang, specter: &str, projection: &Projection) -> AppResult<String> {
    let values: Values = prompt_values_in(lang, data, persona, settings, false, None, false)?
        .into_iter()
        .map(|(key, value)| match key {
            "photo_research" => (key, photo_research(data, lang)),
            "people_research" => (key, people_research(data, lang)),
            "archive" => (key, projection.archive.clone()),
            _ => (key, value),
        })
        .collect();
    let template = crate::i18n::spectral_prompt(lang).replace("{{basics}}", &agent_basics(lang, projection)).replace("{{specter}}", specter);
    Ok(fill(&template, values))
}

fn splice_identity(prompt: &str, heading: &str, replacement: &str) -> Option<String> {
    let start = prompt.find(heading)?;
    let end = start + prompt[start..].find("\n---")? + 1;
    Some(format!("{}{}{}", &prompt[..start], replacement, &prompt[end..]))
}

fn mcp_persona_prompt(data: &UserData, persona: &Persona, settings: &ChatSettings) -> AppResult<String> {
    let values = prompt_values(data, persona, settings, false, Some(&Viewer { works: true, ..Viewer::anonymous() }), true)?;
    Ok(fill(crate::i18n::system_prompt(crate::i18n::current()), values))
}

pub fn render_mcp_instructions(data: &UserData, persona: &Persona, settings: &ChatSettings, narrator: bool) -> AppResult<String> {
    if narrator {
        return Ok(fill(crate::i18n::mcp_prompt(crate::i18n::current()), prompt_values(data, persona, settings, false, Some(&Viewer { works: true, ..Viewer::anonymous() }), true)?));
    }
    Ok(format!("{}\n\n---\n\n{}\n\n{}", crate::t!("ai.mcp.persona_intro", name = persona.name), mcp_persona_prompt(data, persona, settings)?, crate::t!("ai.mcp.now_section", now = now_line())))
}

pub fn render_mcp_persona(data: &UserData, persona: &Persona, settings: &ChatSettings) -> AppResult<String> {
    Ok(format!("{}\n\n{}\n\n{}", crate::t!("ai.mcp.become_header", name = persona.name), mcp_persona_prompt(data, persona, settings)?, crate::t!("ai.mcp.now_section", now = now_line())))
}

#[cfg(test)]
mod tests {
    use crate::i18n::{engrave_prompt, mcp_prompt, system_prompt, t_in, Lang};

    fn placeholders(template: &str) -> Vec<(usize, String)> {
        let mut out = Vec::new();
        let mut from = 0;
        while let Some(start) = template[from..].find("{{") {
            let at = from + start;
            let Some(len) = template[at..].find("}}") else { break };
            out.push((at, template[at + 2..at + len].to_string()));
            from = at + len + 2;
        }
        out
    }

    #[test]
    fn every_prompt_searches_for_matching_passages_first_and_reads_whole_records_second() {
        let recipes = crate::search::schema::text_meta(Lang::Tr)["guide"]["recipes"].clone();
        assert_eq!(recipes["search"]["_source"]["excludes"], serde_json::json!(["content"]), "a search returns passages, not full text");
        assert_eq!(recipes["search"]["highlight"]["fields"].as_object().map(|f| f.keys().cloned().collect::<Vec<_>>()), Some(vec!["content".to_string()]), "each passage is highlighted once, not once per subfield");
        assert_eq!(recipes["search"]["highlight"]["require_field_match"], serde_json::json!(false), "matches on content.exact and content.prefix still mark the passage");
        assert!(recipes["read_whole_record"].get("_source").is_none(), "reading a record returns its full text");
        let page = &recipes["read_whole_record"];
        assert_eq!((page["size"].clone(), page["query"]["bool"]["filter"][1]["range"]["chunk_index"].clone()), (serde_json::json!(20), serde_json::json!({ "gte": 0, "lte": 19 })), "a record is read in pages that a size never cuts short");
        let lean = r#""highlight": {...}, "_source": {"excludes": ["content"]}"#;
        for lang in Lang::ALL {
            for (name, template) in [("system", system_prompt(lang)), ("mcp", mcp_prompt(lang)), ("engrave", engrave_prompt(lang))] {
                assert_eq!(template.matches(lean).count(), 3, "{lang:?} {name}: both call formats search for passages");
                assert!(!template.contains(r#"{"query": {...}, "size""#), "{lang:?} {name}: no call format returns full text");
                assert!(template.contains("`read_whole_record`") && template.contains("`neighbor_chunks`"), "{lang:?} {name}");
                assert!(template.contains("`chunk_count`") && template.contains("20–39, 40–59"), "{lang:?} {name}: long records are read to the end, page by page");
            }
        }
    }

    #[test]
    fn clients_that_cut_server_instructions_at_two_kilobytes_still_see_where_to_get_them_in_full() {
        let name = "Ayşe Gül Nur Deniz Leyla Karaosmanoğlu Yıldırımtürk";
        let visible = |text: &str, tool: &str| {
            let at = text.find(tool).unwrap_or_else(|| panic!("{tool} is named"));
            let end = at + text[at..].find(['.', '\n']).unwrap_or(text.len() - at);
            text[..end].encode_utf16().count()
        };
        for lang in Lang::ALL {
            let narrator = mcp_prompt(lang).replace("{{name}}", name);
            assert!(visible(&narrator, "`read_instructions`") < 2000, "{lang:?}: narrator mode");
            let persona = crate::i18n::tf_in(lang, "ai.mcp.persona_intro", &[("name", &name)]);
            assert!(visible(&persona, "`become_persona`") < 2000, "{lang:?}: persona mode");
        }
    }

    #[test]
    fn everything_that_changes_between_turns_comes_after_everything_that_does_not_so_providers_can_cache_the_prefix() {
        let volatile = ["today", "time", "timezone", "archive", "conversations", "conversations_ref", "offer_status"];
        for lang in Lang::ALL {
            for (name, template) in [("system", system_prompt(lang)), ("mcp", mcp_prompt(lang)), ("engrave", engrave_prompt(lang))] {
                let all = placeholders(template);
                let first_volatile = all.iter().filter(|(_, k)| volatile.contains(&k.as_str())).map(|(i, _)| *i).min().unwrap_or(usize::MAX);
                let last_stable = all.iter().filter(|(_, k)| !volatile.contains(&k.as_str())).map(|(i, _)| *i).max().unwrap_or(0);
                assert!(last_stable < first_volatile, "{lang:?} {name}: a stable placeholder follows a changing one");
                assert!(all.iter().any(|(_, k)| k == "archive"), "{lang:?} {name}");
            }
            assert!(!system_prompt(lang).contains("{{time}}") && !system_prompt(lang).contains("{{today}}"), "{lang:?}: the clock travels with each turn, not in the chat prompt");
            assert!(engrave_prompt(lang).contains("{{today}}") && !engrave_prompt(lang).contains("{{time}}"), "{lang:?}: research agents share one prompt for the whole day");
            let reminder = crate::i18n::tf_in(lang, "ai.chat.turn_reminder", &[("now", &"NOW")]);
            assert!(reminder.contains("NOW") && !reminder.contains("{now}"), "{lang:?}");
        }
        let (today, now, reminder) = crate::testing::within_one_day(|| (chrono::Local::now().date_naive(), super::now_line(), crate::chat::turn_reminder()));
        assert!(now.contains(&super::full_date(today)));
        assert!(reminder.contains(&now[..now.find(',').unwrap_or(now.len())]));
    }

    mod integration {
        use super::*;

        #[test]
        fn photo_instructions_name_only_the_photo_tools_that_are_on() {
            use crate::tools::registry::{set_enabled, set_tool, PHOTOS};
            for lang in Lang::ALL {
                for key in ["search", "view", "face", "body"] {
                    for variant in ["", "_ref"] {
                        let full = format!("ai.agent.prompt.photo_{key}{variant}");
                        assert_ne!(t_in(lang, &full), full, "{lang:?} {full}");
                    }
                }
                for key in ["photos_both", "photos_search", "photos_view"] {
                    let full = format!("ai.engrave.prompt.{key}");
                    assert_ne!(t_in(lang, &full), full, "{lang:?} {full}");
                }
                for (name, template) in [("system", system_prompt(lang)), ("mcp", mcp_prompt(lang)), ("engrave", engrave_prompt(lang))] {
                    for tool in crate::search::photo_mcp::PHOTO_TOOLS {
                        assert!(!template.contains(tool), "{lang:?} {name}: {tool} is written only while it is on");
                    }
                }
            }
            let root = crate::testing::TempDir::new("photo-prompt");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let persona = super::super::Persona { name: "Elif".into(), birth_date: None, gender: Default::default() };
            let values = |data: &crate::user_data::UserData| super::super::photo_values(data, &persona).into_iter().collect::<std::collections::HashMap<_, _>>();
            let all = values(&data);
            for tool in crate::search::photo_mcp::PHOTO_TOOLS {
                assert!(all["photo_tools"].contains(tool) && all["photo_tools_ref"].contains(tool), "{tool}");
            }
            assert!(!all["photo_tools_ref"].contains('{'), "the name is filled in");
            assert!(all["photo_research"].contains("search_photos") && all["photo_research"].contains("view_photos"));

            set_tool(&data, PHOTOS, "view_photos", false).unwrap();
            set_tool(&data, PHOTOS, "see_own_face", false).unwrap();
            let some = values(&data);
            assert!(!some["photo_tools"].contains("view_photos") && !some["photo_tools"].contains("see_own_face"));
            assert!(some["photo_tools"].contains("see_own_body") && some["photo_tools"].contains("search_photos"));
            assert!(!some["photo_research"].contains("view_photos") && some["photo_research"].contains("search_photos"));

            set_enabled(&data, PHOTOS, false).unwrap();
            let none = values(&data);
            assert!(none.values().all(String::is_empty), "nothing about photos is said while the group is off");
        }

        #[test]
        fn mcp_persona_mode_carries_the_chat_prompt_identity_and_never_calls_it_a_digital_clone() {
            let root = crate::testing::TempDir::new("mcp-persona");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let persona = super::super::Persona { name: "Elif".into(), birth_date: None, gender: Default::default() };
            let settings = crate::chat::ChatSettings::default();
            let template = system_prompt(crate::i18n::current());
            let identity = template[..template.find("\n---").expect("the chat prompt opens with its identity block")].replace("{{name}}", "Elif");
            let become_text = super::super::render_mcp_persona(&data, &persona, &settings).unwrap();
            let instructions = super::super::render_mcp_instructions(&data, &persona, &settings, false).unwrap();
            for (mode, text) in [("become_persona", &become_text), ("instructions", &instructions)] {
                assert!(text.contains(&identity), "{mode}: the identity block is the chat prompt's own");
                assert!(!text.contains("{{"), "{mode}: every placeholder is filled");
            }
            for lang in Lang::ALL {
                for key in ["ai.mcp.persona_intro", "ai.mcp.become_header", "ai.mcp.tool_become"] {
                    let text = t_in(lang, key).to_lowercase();
                    assert!(!text.contains("digital clone") && !text.contains("dijital klon"), "{lang:?} {key}");
                }
            }
        }

        #[test]
        fn the_people_section_follows_the_people_switch() {
            use crate::tools::registry::{set_enabled, set_tool, PEOPLE};
            let root = crate::testing::TempDir::new("people-prompt");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let persona = super::super::Persona { name: "Elif".into(), birth_date: None, gender: Default::default() };
            let values = |data: &crate::user_data::UserData| super::super::people_values(data, &persona).into_iter().collect::<std::collections::HashMap<_, _>>();
            let on = values(&data);
            let alias = crate::search::people_index::alias(profile);
            assert!(on["people_section"].contains(&alias) && on["people_section_ref"].contains("Elif") && on["people_research"].contains(&alias));
            assert!(on["people_section"].contains("find_people") && on["people_section"].contains("read_person"));
            assert!(!on.values().any(|v| v.contains('{')), "every placeholder is filled");
            set_tool(&data, PEOPLE, "read_person", false).unwrap();
            let some = values(&data);
            assert!(some["people_section"].contains("find_people") && !some["people_section"].contains("read_person"));
            set_enabled(&data, PEOPLE, false).unwrap();
            assert!(values(&data).values().all(String::is_empty), "nothing about people is said while the group is off");
            for lang in Lang::ALL {
                for (name, template) in [("system", system_prompt(lang)), ("mcp", mcp_prompt(lang)), ("engrave", engrave_prompt(lang))] {
                    assert!(!template.contains("find_people") && !template.contains("read_person"), "{lang:?} {name}");
                }
            }
        }

        #[test]
        fn the_engrave_prompt_speaks_the_job_language_and_counts_people_only_while_they_are_visible() {
            use crate::i18n::Lang;
            let root = crate::testing::TempDir::new("engrave-lang");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let persona = super::super::Persona { name: "Elif".into(), birth_date: Some("1990-05-04".into()), gender: Default::default() };
            let settings = crate::chat::ChatSettings::default();
            crate::people::create(&data.conn().unwrap(), &crate::people::PersonInput { name: "Ayşe".into(), ..Default::default() }, "manual", 1).unwrap();
            let tr = super::super::render_engrave_prompt(&data, &persona, &settings, Lang::Tr).unwrap();
            let en = super::super::render_engrave_prompt(&data, &persona, &settings, Lang::En).unwrap();
            assert!(tr.contains("röportaj cevabı") && tr.contains("Mayıs") && tr.contains("1 kişi"), "Turkish job, Turkish values");
            assert!(en.contains("interview answers") && en.contains("May") && en.contains("1 people"), "English job, English values");
            assert!(!en.contains("röportaj") && !tr.contains("interview answers"));
            crate::tools::registry::set_enabled(&data, crate::tools::registry::PEOPLE, false).unwrap();
            let hidden = super::super::render_engrave_prompt(&data, &persona, &settings, Lang::Tr).unwrap();
            assert!(!hidden.contains("1 kişi") && !hidden.contains(&crate::search::people_index::alias(profile)), "nothing about people while the group is off");
            drop(data);
        }
    }
}
