use chrono::{Datelike, Local, NaiveDate, Timelike};

use super::ChatSettings;
use crate::agent::Viewer;
use crate::error::AppResult;
use crate::user_data::UserData;

fn month_name(date: NaiveDate) -> String {
    crate::i18n::t(&format!("ai.date.months.m{}", date.month()))
}

fn weekday_name(date: NaiveDate) -> String {
    crate::i18n::t(&format!("ai.date.weekdays.d{}", date.weekday().number_from_monday()))
}

fn long_date(date: NaiveDate) -> String {
    crate::t!("ai.date.long", day = date.day(), month = month_name(date), year = date.year())
}

fn full_date(date: NaiveDate) -> String {
    crate::t!("ai.date.full", date = long_date(date), weekday = weekday_name(date))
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

pub struct Persona {
    pub name: String,
    pub birth_date: Option<String>,
}

fn archive_summary(data: &UserData) -> AppResult<String> {
    let conn = data.conn()?;
    let answers: i64 = conn.query_row("SELECT COUNT(*) FROM answers WHERE COALESCE(edited_text, raw_text) IS NOT NULL AND trim(COALESCE(edited_text, raw_text)) <> ''", [], |r| r.get(0))?;
    let (memories, first, last): (i64, Option<String>, Option<String>) = conn.query_row(
        "SELECT COUNT(*), MIN(substr(date_from, 1, 4)), MAX(substr(date_to, 1, 4)) FROM memories WHERE COALESCE(edited_text, raw_text) IS NOT NULL AND trim(COALESCE(edited_text, raw_text)) <> ''",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let writings: i64 = conn.query_row("SELECT COUNT(*) FROM writings", [], |r| r.get(0))?;
    let photos: i64 = conn.query_row("SELECT COUNT(*) FROM photos", [], |r| r.get(0))?;
    let experiences = crate::experience::store::count(&conn)?;
    let span = match (first, last) {
        (Some(a), Some(b)) if a != b => crate::t!("ai.chat.archive_range", from = a, to = b),
        (Some(a), _) => crate::t!("ai.chat.archive_year", year = a),
        _ => String::new(),
    };
    Ok(crate::t!("ai.chat.archive", answers = answers, memories = memories, span = span, writings = writings, experiences = experiences, photos = photos))
}

pub(crate) fn extra_tools(data: &UserData) -> String {
    let entries = crate::tools::registry::load(data).unwrap_or_default();
    let on = |id: &str| entries.iter().find(|e| e.id == id).filter(|e| e.enabled);
    let mut parts: Vec<String> = Vec::new();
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
    let beside = viewer.is_some_and(|v| v.session.is_some());
    let on = |id: &str| tools_on && beside && crate::tools::registry::enabled(data, id);
    let (system, screen, tasks, triggers, agents) = (on(crate::tools::registry::SYSTEM), on(crate::tools::registry::SCREEN), on(crate::tools::registry::TASKS), on(crate::tools::registry::TRIGGERS), on(crate::tools::registry::AGENTS));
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
        match pick("ai.agent.prompt.artifacts", "ai.agent.prompt.artifacts_ref", writings) {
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
            let speaker = match (viewer.session.as_deref(), viewer.speaker.as_deref()) {
                (_, Some(name)) => crate::t!("ai.agent.prompt.talking_with", name = name),
                (Some(_), None) if memory => crate::t!("ai.agent.prompt.talking_unknown_tool"),
                (Some(_), None) => crate::t!("ai.agent.prompt.talking_unknown"),
                (None, None) => String::new(),
            };
            let recent = if digest.is_empty() { String::new() } else { crate::t!("ai.agent.prompt.recent", entries = digest) };
            let remember = if memory && tools_on && viewer.session.is_some() { crate::t!("ai.agent.prompt.remember") } else { String::new() };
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

pub fn render_prompt(data: &UserData, persona: &Persona, settings: &ChatSettings, viewer: &Viewer) -> AppResult<String> {
    render_prompt_with(data, persona, settings, true, viewer)
}

type Values = Vec<(&'static str, String)>;

fn prompt_values(data: &UserData, persona: &Persona, settings: &ChatSettings, extra: bool, viewer: Option<&Viewer>, tools_on: bool) -> AppResult<Values> {
    let lang = crate::i18n::current();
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
        .unwrap_or_else(|| crate::t!("ai.chat.unknown"));
    let timezone = timezone_name(&now);
    let mut values: Values = vec![
        ("extra_tools", if extra { extra_tools(data) } else { String::new() }),
        ("name", persona.name.clone()),
        ("birth_date", birth.map(long_date).unwrap_or_else(|| crate::t!("ai.chat.unknown"))),
        ("age", age),
        ("today", full_date(today)),
        ("time", format!("{:02}:{:02}", now.hour(), now.minute())),
        ("timezone", timezone),
        ("language", lang.native_name().into()),
        ("archive", archive_summary(data)?),
        ("text_alias", crate::search::schema::text_alias(&data.profile_id)),
        ("photo_alias", crate::search::photos::alias(&data.profile_id)),
        ("query_count", settings.query_count.to_string()),
        ("retrieval_size", settings.retrieval_size.to_string()),
    ];
    values.extend(card_values(data, persona, lang)?);
    values.extend(memory_values(data, viewer, tools_on)?);
    Ok(values)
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

pub fn render_engrave_prompt(data: &UserData, persona: &Persona, settings: &ChatSettings, lang: crate::i18n::Lang) -> AppResult<String> {
    let values: Values = prompt_values(data, persona, settings, false, None, false)?
        .into_iter()
        .filter(|(key, _)| !matches!(*key, "identity" | "identity_ref" | "recall" | "recall_ref" | "memory_tools" | "memory_tools_ref" | "conversations" | "conversations_ref"))
        .collect();
    Ok(fill(crate::i18n::engrave_prompt(lang), values))
}

fn splice_identity(prompt: &str, heading: &str, replacement: &str) -> Option<String> {
    let start = prompt.find(heading)?;
    let end = start + prompt[start..].find("\n---")? + 1;
    Some(format!("{}{}{}", &prompt[..start], replacement, &prompt[end..]))
}

fn mcp_persona_prompt(data: &UserData, persona: &Persona, settings: &ChatSettings) -> AppResult<String> {
    let lang = crate::i18n::current();
    let values = prompt_values(data, persona, settings, false, Some(&Viewer::anonymous()), true)?;
    let identity = fill(&crate::i18n::t_in(lang, "ai.mcp.who"), values.clone());
    let template = splice_identity(crate::i18n::system_prompt(lang), &crate::i18n::t_in(lang, "ai.mcp.who_heading"), &identity).unwrap_or_else(|| format!("{identity}{}", crate::i18n::system_prompt(lang)));
    Ok(fill(&template, values))
}

pub fn render_mcp_instructions(data: &UserData, persona: &Persona, settings: &ChatSettings, narrator: bool) -> AppResult<String> {
    if narrator {
        return Ok(fill(crate::i18n::mcp_prompt(crate::i18n::current()), prompt_values(data, persona, settings, false, Some(&Viewer::anonymous()), true)?));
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
        let volatile = ["today", "time", "timezone", "archive", "conversations", "conversations_ref"];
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
        let now = super::now_line();
        assert!(now.contains(&super::full_date(chrono::Local::now().date_naive())));
        assert!(crate::chat::turn_reminder().contains(&now[..now.find(',').unwrap_or(now.len())]));
    }

    #[test]
    fn mcp_replaces_only_the_identity_section_in_every_language() {
        for lang in [Lang::Tr, Lang::En] {
            let original = system_prompt(lang);
            let who = t_in(lang, "ai.mcp.who");
            let spliced = super::splice_identity(original, &t_in(lang, "ai.mcp.who_heading"), &who).expect("the identity heading must exist in the chat prompt");
            assert!(spliced.starts_with(&original[..original.find(&t_in(lang, "ai.mcp.who_heading")).unwrap()]));
            assert!(spliced.contains(&who), "{lang:?}");
            assert_eq!(spliced.matches("\n---").count(), original.matches("\n---").count(), "{lang:?}: every other section stays");
            let tail = &original[original.find("\n---").unwrap()..];
            assert!(spliced.ends_with(tail), "{lang:?}: everything after the identity section is unchanged");
            assert!(who.contains("{{name}}") && !who.replace("{{name}}", "").contains('{'), "{lang:?}");
        }
    }
}
