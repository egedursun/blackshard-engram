use chrono::{Datelike, Local, NaiveDate, Timelike};

use super::ChatSettings;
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

pub struct Persona {
    pub name: String,
    pub birth_date: Option<String>,
}

fn archive_summary(data: &UserData) -> AppResult<String> {
    let conn = data.conn()?;
    let answers: i64 = conn.query_row("SELECT COUNT(*) FROM answers WHERE COALESCE(edited_text, raw_text) IS NOT NULL AND trim(COALESCE(edited_text, raw_text)) <> ''", [], |r| r.get(0))?;
    let (memories, first, last): (i64, Option<String>, Option<String>) = conn.query_row(
        "SELECT COUNT(*), MIN(substr(memory_date, 1, 4)), MAX(substr(memory_date, 1, 4)) FROM memories WHERE COALESCE(edited_text, raw_text) IS NOT NULL AND trim(COALESCE(edited_text, raw_text)) <> ''",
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
    if on(crate::tools::registry::DOCUMENTS).filter(|e| e.tool_enabled("doc_read")).is_some() {
        parts.push(crate::t!("ai.chat.tools.documents"));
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

pub fn render_prompt(data: &UserData, persona: &Persona, settings: &ChatSettings) -> AppResult<String> {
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
    let timezone = iana_time_zone::get_timezone().unwrap_or_else(|_| now.format("UTC%:z").to_string());
    let values: [(&str, String); 13] = [
        ("extra_tools", extra_tools(data)),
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
    let mut text = crate::i18n::system_prompt(lang).to_string();
    for (key, value) in values {
        text = text.replace(&format!("{{{{{key}}}}}"), &value);
    }
    Ok(text)
}
