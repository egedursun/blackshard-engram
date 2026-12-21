use std::collections::BTreeMap;

use serde_json::Value;

use super::schema::{self, Problem};
use super::units::{Channel, Unit};
use crate::i18n::Lang;

pub const RETRIES: usize = 3;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Flaw {
    NotJson,
    Missing,
    NotList,
    Schema(Problem),
}

pub fn system(lang: Lang) -> String {
    schema::index().render(lang)
}

fn item(lang: Lang, n: usize, unit: &Unit) -> String {
    let none = crate::i18n::t_in(lang, "ai.style.label.no_context");
    let or_none = |t: &str| if t.trim().is_empty() { none.clone() } else { t.to_string() };
    crate::tf_in!(lang, "ai.style.label.item", n = n, before = or_none(&unit.before), text = unit.text, after = or_none(&unit.after))
}

pub fn task(lang: Lang, units: &[&Unit]) -> String {
    let items = units.iter().enumerate().map(|(i, u)| item(lang, i + 1, u)).collect::<Vec<_>>().join("\n\n");
    let keys = (1..=units.len()).map(|i| format!("\"{i}\": [\"…\"]")).collect::<Vec<_>>().join(", ");
    crate::tf_in!(lang, "ai.style.label.task", count = units.len(), items = items, skeleton = format!("{{{keys}}}"))
}

fn object(text: &str) -> Option<serde_json::Map<String, Value>> {
    let start = text.find('{')?;
    let end = text.rfind('}')?;
    if end < start {
        return None;
    }
    match serde_json::from_str::<Value>(&text[start..=end]) {
        Ok(Value::Object(map)) => Some(map),
        _ => None,
    }
}

pub fn read(text: &str, count: usize) -> Vec<Result<Vec<String>, Flaw>> {
    let Some(map) = object(text) else { return vec![Err(Flaw::NotJson); count] };
    let index = schema::index();
    (1..=count)
        .map(|n| match map.get(&n.to_string()) {
            None => Err(Flaw::Missing),
            Some(Value::Array(items)) => {
                let ids: Option<Vec<String>> = items.iter().map(|v| v.as_str().map(str::to_string)).collect();
                match ids {
                    None => Err(Flaw::NotList),
                    Some(ids) => index.check(&ids).map_err(Flaw::Schema),
                }
            }
            Some(_) => Err(Flaw::NotList),
        })
        .collect()
}

pub fn flaw_text(lang: Lang, flaw: &Flaw) -> String {
    match flaw {
        Flaw::NotJson => crate::i18n::t_in(lang, "ai.style.label.flaws.not_json"),
        Flaw::Missing => crate::i18n::t_in(lang, "ai.style.label.flaws.missing"),
        Flaw::NotList => crate::i18n::t_in(lang, "ai.style.label.flaws.not_list"),
        Flaw::Schema(Problem::Unknown(id)) => crate::tf_in!(lang, "ai.style.label.flaws.unknown", id = id),
        Flaw::Schema(Problem::Closes(a, b)) => crate::tf_in!(lang, "ai.style.label.flaws.closes", a = a, b = b),
        Flaw::Schema(Problem::Single(q)) => crate::tf_in!(lang, "ai.style.label.flaws.single", question = q),
    }
}

pub fn retry_note(lang: Lang, flaws: &BTreeMap<usize, Flaw>) -> String {
    let list = flaws.iter().map(|(n, f)| format!("- {n}: {}", flaw_text(lang, f))).collect::<Vec<_>>().join("\n");
    crate::tf_in!(lang, "ai.style.label.retry", flaws = list)
}

pub fn kind_task(lang: Lang, items: &[(String, String, String)]) -> String {
    let listed = items
        .iter()
        .enumerate()
        .map(|(i, (title, platform, body))| crate::tf_in!(lang, "ai.style.kind.item", n = i + 1, title = title, platform = platform, body = body))
        .collect::<Vec<_>>()
        .join("\n\n");
    crate::tf_in!(lang, "ai.style.kind.task", items = listed)
}

pub fn read_kinds(text: &str, count: usize) -> Vec<Option<(Channel, &'static str)>> {
    let map = object(text).unwrap_or_default();
    (1..=count)
        .map(|n| {
            let entry = map.get(&n.to_string())?;
            let channel = entry.get("channel").and_then(Value::as_str).and_then(Channel::parse)?;
            let target = match entry.get("target").and_then(Value::as_str)? {
                "self" => super::units::SELF,
                "public" => super::units::PUBLIC,
                "recipient" => "recipient",
                _ => return None,
            };
            let channel = if target == "recipient" { channel } else { Channel::Long };
            Some((channel, target))
        })
        .collect()
}
