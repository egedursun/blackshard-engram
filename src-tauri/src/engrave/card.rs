use std::collections::BTreeMap;

use serde_json::{Map, Value};

use super::schema::{Field, Section};
use crate::i18n::Lang;

pub type Values = Vec<Value>;

pub fn key(field: &Field) -> String {
    format!("f{}", field.id)
}

fn strip_fence(text: &str) -> &str {
    let trimmed = text.trim();
    let Some(rest) = trimmed.strip_prefix("```") else { return trimmed };
    let body = rest.split_once('\n').map(|(_, b)| b).unwrap_or("");
    body.strip_suffix("```").unwrap_or(body).trim()
}

fn json_object(text: &str) -> Option<Map<String, Value>> {
    let body = strip_fence(text);
    if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(body) {
        return Some(map);
    }
    let start = body.find('{')?;
    let end = body.rfind('}')?;
    if end <= start {
        return None;
    }
    match serde_json::from_str::<Value>(&body[start..=end]) {
        Ok(Value::Object(map)) => Some(map),
        _ => None,
    }
}

fn bullet(line: &str) -> String {
    line.trim().trim_start_matches(['-', '*', '•', '–']).trim().to_string()
}

fn join(parts: impl Iterator<Item = String>) -> String {
    let mut out = String::new();
    for part in parts {
        if !out.is_empty() {
            out.push_str(if out.ends_with(['.', '!', '?', '…']) { " " } else { "; " });
        }
        out.push_str(&part);
    }
    out
}

fn scalar(value: &Value) -> Option<String> {
    let text = match value {
        Value::Null => return None,
        Value::String(s) => s.trim().to_string(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.to_string(),
        Value::Array(items) => join(items.iter().filter_map(scalar)),
        Value::Object(map) => {
            let parts: Vec<String> = map.values().filter_map(scalar).collect();
            match parts.split_first() {
                None => String::new(),
                Some((head, [])) => head.clone(),
                Some((head, rest)) => format!("{head}: {}", rest.join("; ")),
            }
        }
    };
    (!text.is_empty()).then_some(text)
}

fn items(value: &Value) -> Vec<String> {
    match value {
        Value::Array(list) => list.iter().filter_map(scalar).map(|s| bullet(&s)).filter(|s| !s.is_empty()).collect(),
        Value::String(s) => s.lines().map(bullet).filter(|s| !s.is_empty()).collect(),
        other => scalar(other).into_iter().collect(),
    }
}

pub fn normalize(field: &Field, value: &Value) -> Value {
    if field.kind.is_text() {
        return scalar(value).map(Value::String).unwrap_or(Value::Null);
    }
    let list = items(value);
    if list.is_empty() {
        Value::Null
    } else {
        Value::Array(list.into_iter().map(Value::String).collect())
    }
}

#[derive(Debug, PartialEq)]
pub enum ParseError {
    NotJson,
    Missing(Vec<String>),
}

pub fn parse(text: &str, section: &Section, strict: bool) -> Result<Values, ParseError> {
    let mut map = json_object(text).ok_or(ParseError::NotJson)?;
    let first = section.fields.first().map(key).unwrap_or_default();
    if !map.keys().any(|k| k.trim().to_lowercase() == first) {
        if let Some(Value::Object(inner)) = map.get("fields").cloned() {
            map = inner;
        }
    }
    let keyed: BTreeMap<String, Value> = map.into_iter().map(|(k, v)| (k.trim().to_lowercase(), v)).collect();
    let mut missing = Vec::new();
    let values = section
        .fields
        .iter()
        .map(|field| match keyed.get(&key(field)) {
            Some(value) => normalize(field, value),
            None => {
                missing.push(key(field));
                Value::Null
            }
        })
        .collect();
    if strict && !missing.is_empty() {
        return Err(ParseError::Missing(missing));
    }
    Ok(values)
}

pub fn parse_for(text: &str, section: &Section, strict: bool, mask: &std::collections::BTreeSet<u16>) -> Result<Values, ParseError> {
    let values = parse(text, section, false)?;
    let mut map = json_object(text).map(|m| m.into_iter().map(|(k, v)| (k.trim().to_lowercase(), v)).collect::<BTreeMap<String, Value>>()).unwrap_or_default();
    if let Some(Value::Object(inner)) = map.get("fields").cloned() {
        if !section.fields.iter().any(|f| map.contains_key(&key(f))) {
            map = inner.into_iter().map(|(k, v)| (k.trim().to_lowercase(), v)).collect();
        }
    }
    let missing: Vec<String> = section.fields.iter().filter(|f| mask.contains(&f.id) && !map.contains_key(&key(f))).map(key).collect();
    if strict && !missing.is_empty() {
        return Err(ParseError::Missing(missing));
    }
    Ok(section.fields.iter().zip(values).map(|(f, v)| if mask.contains(&f.id) { v } else { Value::Null }).collect())
}

pub const TEXT_WORDS: usize = 35;
pub const ITEM_WORDS: usize = 25;
pub const MAX_ITEMS: usize = 3;
pub const WIDE_ITEMS: usize = 6;

fn words(text: &str) -> usize {
    text.split_whitespace().count()
}

pub fn overflow(section: &Section, values: &[Value]) -> Vec<String> {
    section
        .fields
        .iter()
        .zip(values)
        .filter(|(field, value)| match value {
            Value::String(text) => words(text) > if field.kind.is_text() { TEXT_WORDS } else { ITEM_WORDS },
            Value::Array(items) => field.kind.cap().is_some_and(|cap| items.len() > cap) || items.iter().filter_map(Value::as_str).any(|item| words(item) > ITEM_WORDS),
            _ => false,
        })
        .map(|(field, _)| key(field))
        .collect()
}

pub fn keeps_every_field(before: &[Value], after: &[Value]) -> bool {
    before.len() == after.len() && before.iter().zip(after).all(|(b, a)| b.is_null() || !a.is_null())
}

pub fn keyed(section: &Section, values: &[Value]) -> serde_json::Map<String, Value> {
    section.fields.iter().zip(values).map(|(f, v)| (key(f), v.clone())).collect()
}

pub fn stored(section: &Section, raw: &Value) -> Option<Values> {
    match raw {
        Value::Array(list) if list.len() == section.fields.len() => Some(list.clone()),
        Value::Object(map) => section.fields.iter().map(|f| map.get(&key(f)).cloned()).collect(),
        _ => None,
    }
}

pub fn filled(values: &[Value]) -> usize {
    values.iter().filter(|v| !v.is_null()).count()
}

fn render_section(out: &mut String, section: &Section, values: &[Value], lang: Lang) -> bool {
    let mut lines = String::new();
    for (field, value) in section.fields.iter().zip(values) {
        let label = field.label.get(lang);
        match value {
            Value::String(text) => lines.push_str(&format!("- **{label}:** {}\n", text.replace('\n', " "))),
            Value::Array(list) if !list.is_empty() => {
                lines.push_str(&format!("- **{label}:**\n"));
                for item in list.iter().filter_map(Value::as_str) {
                    lines.push_str(&format!("  - {}\n", item.replace('\n', " ")));
                }
            }
            _ => {}
        }
    }
    if lines.is_empty() {
        return false;
    }
    out.push_str(&format!("\n### {}\n\n{lines}", section.title(lang)));
    true
}

pub fn render(sections: &[Section], parts: &BTreeMap<String, Values>, lang: Lang) -> String {
    let mut out = String::new();
    let mut index = 0;
    while index < sections.len() {
        let first = &sections[index];
        let mut body = String::new();
        let mut any = false;
        while index < sections.len() && sections[index].part == first.part {
            let section = &sections[index];
            if let Some(values) = parts.get(&section.key) {
                any |= render_section(&mut body, section, values, lang);
            }
            index += 1;
        }
        if any {
            if !out.is_empty() {
                out.push('\n');
            }
            out.push_str(&format!("## {}\n{body}", first.part_title(lang)));
        }
    }
    out.trim_end().to_string()
}

pub type Rows = Vec<(u16, String)>;

pub fn rows(sections: &[Section], parts: &BTreeMap<String, Values>) -> Rows {
    let mut out = Vec::new();
    for section in sections {
        let Some(values) = parts.get(&section.key) else { continue };
        for (field, value) in section.fields.iter().zip(values) {
            match value {
                Value::String(text) if !text.trim().is_empty() => out.push((field.id, text.replace('\n', " ").trim().to_string())),
                Value::Array(list) => out.extend(list.iter().filter_map(Value::as_str).map(|t| t.replace('\n', " ").trim().to_string()).filter(|t| !t.is_empty()).map(|t| (field.id, t))),
                _ => {}
            }
        }
    }
    out
}

pub fn read_rendered(text: &str, sections: &[Section], lang: Lang) -> BTreeMap<String, Values> {
    let mut parts: BTreeMap<String, Values> = BTreeMap::new();
    let mut section: Option<&Section> = None;
    let mut list: Option<(String, usize)> = None;
    for line in text.lines() {
        if let Some(title) = line.strip_prefix("### ") {
            section = sections.iter().find(|s| s.title(lang) == title.trim());
            list = None;
            continue;
        }
        if line.starts_with("## ") {
            section = None;
            list = None;
            continue;
        }
        let Some(current) = section else { continue };
        if let Some(item) = line.strip_prefix("  - ") {
            if let Some((key, index)) = &list {
                if let Some(Value::Array(items)) = parts.get_mut(key).and_then(|v| v.get_mut(*index)) {
                    items.push(Value::String(item.to_string()));
                }
            }
            continue;
        }
        let Some(rest) = line.strip_prefix("- **") else { continue };
        let Some(index) = current.fields.iter().position(|f| rest.starts_with(&format!("{}:**", f.label.get(lang)))) else {
            list = None;
            continue;
        };
        let label = current.fields[index].label.get(lang);
        let value = rest[label.len() + 3..].trim();
        let values = parts.entry(current.key.clone()).or_insert_with(|| vec![Value::Null; current.fields.len()]);
        if value.is_empty() {
            values[index] = Value::Array(Vec::new());
            list = Some((current.key.clone(), index));
        } else {
            values[index] = Value::String(value.to_string());
            list = None;
        }
    }
    parts
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::schema;
    use super::*;

    fn section(key: &str) -> &'static Section {
        schema::find(key).expect("section")
    }

    #[test]
    fn a_specter_answer_keeps_only_its_open_fields_and_asks_only_for_them() {
        let s = section("C05.01");
        let mask: std::collections::BTreeSet<u16> = [100, 101].into_iter().collect();
        let values = parse_for("{\"f100\": \"sakin\", \"f101\": [\"a\"], \"f102\": \"sızan bilgi\"}", s, true, &mask).unwrap();
        assert_eq!((values[0].clone(), values[2].clone()), (json!("sakin"), Value::Null), "a field outside the Specter is dropped even if the model fills it");
        assert_eq!(parse_for("{\"f100\": \"sakin\"}", s, true, &mask), Err(ParseError::Missing(vec!["f101".into()])), "only open fields are required");
    }

    #[test]
    fn model_output_is_read_from_plain_fenced_or_wrapped_json_and_normalised_by_field_type() {
        let s = section("C05.01");
        assert_eq!(s.fields.len(), 6);
        let raw = "Araştırdım.\n```json\n{\"f100\": [\"sakin\", \"sorumlu\"], \"f101\": [\"- Eleştiri → susarsın\", {\"durum\": \"haksızlık\", \"tepki\": \"yazılı itiraz\"}], \"f102\": null, \"F103\": \"  \", \" f104 \": 7, \"f105\": \"Kaygıda konuşmak\\nÖfkede yalnızlık\"}\n```";
        let values = parse(raw, s, true).unwrap();
        assert_eq!(values[0], json!("sakin; sorumlu"), "a text field is one text");
        assert_eq!(values[1], json!(["Eleştiri → susarsın", "haksızlık: yazılı itiraz"]), "objects become plain text without their keys");
        assert_eq!(values[2], Value::Null);
        assert_eq!(values[3], Value::Null);
        assert_eq!(values[4], json!("7"));
        assert_eq!(values[5], json!("Kaygıda konuşmak\nÖfkede yalnızlık"));
        assert_eq!(filled(&values), 4);

        let list = section("C05.02");
        let wrapped = json!({ "fields": { "f106": "Merak\n- Ustalık", "f107": [], "f108": "x" } }).to_string();
        let values = parse(&wrapped, list, true).unwrap();
        assert_eq!(values[0], json!(["Merak", "Ustalık"]));
        assert_eq!(values[1], Value::Null);
    }

    #[test]
    fn a_list_returned_for_a_text_field_joins_sentences_with_a_space_and_fragments_with_a_semicolon() {
        let s = section("C05.01");
        let values = parse("{\"f100\": [\"Kalemle çizersin.\", \"Kapıları fotoğraflarsın!\", \"yürürsün\", \"not alırsın\"]}", s, false).unwrap();
        assert_eq!(values[0], json!("Kalemle çizersin. Kapıları fotoğraflarsın! yürürsün; not alırsın"));
    }

    #[test]
    fn long_text_long_items_and_too_many_items_are_flagged_by_field_type() {
        let s = section("C05.01");
        let long = |n: usize| vec!["söz"; n].join(" ");
        let mut values = vec![Value::Null; s.fields.len()];
        values[0] = json!(long(TEXT_WORDS));
        values[1] = json!([long(ITEM_WORDS), "a", "b"]);
        assert!(overflow(s, &values).is_empty(), "limits are inclusive");
        values[0] = json!(long(TEXT_WORDS + 1));
        values[1] = json!(["a", "b", "c", "d"]);
        values[3] = json!(["kısa", long(ITEM_WORDS + 1)]);
        assert_eq!(overflow(s, &values), vec!["f100", "f101", "f103"]);
        let mut shorter = values.clone();
        shorter[1] = json!(["a"]);
        assert!(keeps_every_field(&values, &shorter));
        shorter[3] = Value::Null;
        assert!(!keeps_every_field(&values, &shorter), "a shortened answer may not drop a field");
        assert_eq!(keyed(s, &values).keys().cloned().collect::<Vec<_>>(), (100..=105).map(|i| format!("f{i}")).collect::<Vec<_>>(), "keys are permanent field ids");
        assert_eq!(stored(s, &Value::Object(keyed(s, &values))), Some(values.clone()));

        let weights = schema::sections().iter().find(|s| s.fields.iter().any(|f| f.kind == schema::Kind::Distribution)).unwrap();
        let at = weights.fields.iter().position(|f| f.kind == schema::Kind::Distribution).unwrap();
        let mut values = vec![Value::Null; weights.fields.len()];
        values[at] = json!(["aile %30", "iş %20", "sağlık %20", "özgürlük %15", "para %15"]);
        assert!(overflow(weights, &values).is_empty(), "a distribution keeps all of its shares");

        let family = section("C01.02");
        assert_eq!(family.fields[0].kind, schema::Kind::People);
        let mut values = vec![Value::Null; family.fields.len()];
        values[0] = json!(vec!["kişi"; WIDE_ITEMS]);
        assert!(overflow(family, &values).is_empty(), "people and timelines may hold more items");
        values[0] = json!(vec!["kişi"; WIDE_ITEMS + 1]);
        assert_eq!(overflow(family, &values), vec![key(&family.fields[0])]);
    }

    #[test]
    fn missing_fields_are_rejected_only_when_strict_and_non_json_is_always_rejected() {
        let s = section("C05.01");
        assert_eq!(parse("no json here", s, false), Err(ParseError::NotJson));
        let keys = |ids: &[u16]| ids.iter().map(|i| format!("f{i}")).collect::<Vec<_>>();
        assert_eq!(parse("{\"f100\": \"a\", \"f102\": \"b\"}", s, true), Err(ParseError::Missing(keys(&[101, 103, 104, 105]))));
        let lenient = parse("{\"f100\": \"a\", \"f102\": \"b\"}", s, false).unwrap();
        assert_eq!(filled(&lenient), 2);
        assert_eq!(parse("{\"1\": \"a\", \"5\": \"b\"}", s, true), Err(ParseError::Missing(keys(&[100, 101, 102, 103, 104, 105]))), "bare numbers are question numbers, never field keys");
        assert!(parse("{\"f1\": \"a\", \"f2\": \"b\"}", s, false).map(|v| filled(&v) == 0).unwrap(), "section positions are not field ids");
    }

    #[test]
    fn rendering_keeps_schema_order_skips_empty_fields_sections_and_parts_and_follows_the_card_language() {
        let sections = schema::sections();
        let mut parts = BTreeMap::new();
        let s = section("C05.01");
        let mut values = vec![Value::Null; s.fields.len()];
        values[0] = json!("Sakin ve dikkatlisin.");
        values[3] = json!(["Yürüyüş", "Sessiz oda"]);
        parts.insert(s.key.clone(), values);
        let empty = section("C05.02");
        parts.insert(empty.key.clone(), vec![Value::Null; empty.fields.len()]);
        let first = section("C01.01");
        let mut name = vec![Value::Null; first.fields.len()];
        name[0] = json!("Deniz Leyla Aksu");
        parts.insert(first.key.clone(), name);

        let tr = render(sections, &parts, Lang::Tr);
        assert!(tr.starts_with("## Kimlik, Aile Kökeni ve Yaşam Öyküsü\n\n### Kimlik ve aidiyet\n\n- **Adlar ve doğum:** Deniz Leyla Aksu\n"), "{tr}");
        assert!(tr.contains("### Duygusal profil\n\n- **Taban ton ve duygular:** Sakin ve dikkatlisin.\n- **Sakinleşme ve destek:**\n  - Yürüyüş\n  - Sessiz oda"), "{tr}");
        assert!(!tr.contains("### Motivasyon"), "a section with no content is left out");
        assert!(!tr.contains("Tetikleyiciler"), "empty fields are left out");
        assert!(tr.find("Kimlik ve aidiyet").unwrap() < tr.find("Duygusal profil").unwrap());

        let en = render(sections, &parts, Lang::En);
        assert!(en.contains("### Emotional profile\n\n- **Baseline tone and emotions:** Sakin ve dikkatlisin."), "{en}");
        assert_eq!(render(sections, &BTreeMap::new(), Lang::Tr), "");
    }

    #[test]
    fn a_rendered_card_reads_back_into_the_same_rows() {
        for lang in Lang::ALL {
            for section in schema::sections() {
                let labels: std::collections::HashSet<&str> = section.fields.iter().map(|f| f.label.get(lang)).collect();
                assert_eq!(labels.len(), section.fields.len(), "labels are unique inside {}", section.key);
            }
            let mut parts: BTreeMap<String, Values> = BTreeMap::new();
            for (n, section) in schema::sections().iter().enumerate() {
                let values: Values = section.fields.iter().enumerate().map(|(i, _)| match (n + i) % 3 {
                    0 => json!(format!("değer {n}-{i}; ikinci: kısım")),
                    1 => json!([format!("öğe {n}-{i}"), "**kalın** - tire"]),
                    _ => Value::Null,
                }).collect();
                parts.insert(section.key.clone(), values);
            }
            let text = render(schema::sections(), &parts, lang);
            let back = read_rendered(&text, schema::sections(), lang);
            assert_eq!(rows(schema::sections(), &back), rows(schema::sections(), &parts));
            assert!(rows(schema::sections(), &parts).len() > 150);
        }
    }
}
