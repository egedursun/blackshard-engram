use std::collections::{BTreeSet, HashMap};

use rusqlite::Connection;

use super::schema::Section;
use crate::error::AppResult;
use crate::i18n::Lang;

pub fn answers(conn: &Connection) -> AppResult<HashMap<String, String>> {
    Ok(crate::db::list_answers(conn)?
        .into_iter()
        .filter_map(|row| {
            let text = row.edited_text.or(row.raw_text).unwrap_or_default().trim().to_string();
            (!text.is_empty()).then_some((row.question_id, text))
        })
        .collect())
}

pub fn open_answers(conn: &Connection) -> AppResult<HashMap<String, String>> {
    let hidden = crate::specters::hidden(conn)?;
    Ok(answers(conn)?.into_iter().filter(|(id, _)| !hidden.contains(&format!("answer:{id}"))).collect())
}

fn field_line(field: &super::schema::Field, lang: Lang) -> String {
    let kind = crate::i18n::t_in(lang, &format!("ai.engrave.kinds.{}", field.kind.key()));
    let questions = field.questions.join(", ");
    let note = field.note.as_ref().map(|n| format!(" — {}", n.get(lang))).unwrap_or_default();
    let fed = if questions.is_empty() { String::new() } else { crate::tf_in!(lang, "ai.engrave.task.fed_by", questions = questions) };
    format!("`{}` **{}** · `{kind}`{note}{fed}", super::card::key(field), field.label.get(lang))
}

fn open(field: &super::schema::Field, mask: Option<&BTreeSet<u16>>) -> bool {
    mask.is_none_or(|m| m.contains(&field.id))
}

fn fields(section: &Section, lang: Lang, mask: Option<&BTreeSet<u16>>) -> String {
    section.fields.iter().filter(|f| open(f, mask)).map(|f| field_line(f, lang)).collect::<Vec<_>>().join("\n")
}

#[cfg(test)]
pub fn task(section: &Section, answers: &HashMap<String, String>, lang: Lang) -> String {
    task_for(section, answers, lang, None)
}

pub fn task_for(section: &Section, answers: &HashMap<String, String>, lang: Lang, mask: Option<&BTreeSet<u16>>) -> String {
    let missing = crate::i18n::t_in(lang, "ai.engrave.task.unanswered");
    let asked_for: Option<BTreeSet<&str>> = mask.map(|_| section.fields.iter().filter(|f| open(f, mask)).flat_map(|f| f.questions.iter().map(String::as_str)).collect());
    let questions = section
        .subgroups
        .iter()
        .filter(|subgroup| asked_for.as_ref().is_none_or(|set| subgroup.questions.iter().any(|q| set.contains(q.id.as_str()))))
        .map(|subgroup| {
            let asked = subgroup
                .questions
                .iter()
                .filter(|q| asked_for.as_ref().is_none_or(|set| set.contains(q.id.as_str())))
                .map(|q| {
                    let answer = answers.get(&q.id).map(String::as_str).unwrap_or(&missing);
                    crate::tf_in!(lang, "ai.engrave.task.question", id = q.id, question = q.text[lang.index()], answer = answer)
                })
                .collect::<Vec<_>>()
                .join("\n\n");
            format!("#### {}\n\n{asked}", subgroup.title[lang.index()])
        })
        .collect::<Vec<_>>()
        .join("\n\n");
    let skeleton = format!("{{{}}}", section.fields.iter().filter(|f| open(f, mask)).map(|f| format!("\"{}\": …", super::card::key(f))).collect::<Vec<_>>().join(", "));
    crate::tf_in!(lang, "ai.engrave.task.body", part = section.part_title(lang), section = section.title(lang), fields = fields(section, lang, mask), questions = questions, skeleton = skeleton)
}

#[cfg(test)]
pub fn shorten_task(section: &Section, values: &[serde_json::Value], long: &[String], lang: Lang) -> String {
    shorten_task_for(section, values, long, lang, None)
}

pub fn shorten_task_for(section: &Section, values: &[serde_json::Value], long: &[String], lang: Lang, mask: Option<&BTreeSet<u16>>) -> String {
    let keyed: serde_json::Map<String, serde_json::Value> = section.fields.iter().zip(values).filter(|(f, _)| open(f, mask)).map(|(f, v)| (super::card::key(f), v.clone())).collect();
    let answer = serde_json::to_string_pretty(&keyed).unwrap_or_default();
    let keys = long.join(", ");
    crate::tf_in!(
        lang,
        "ai.engrave.task.shorten",
        part = section.part_title(lang),
        section = section.title(lang),
        fields = fields(section, lang, mask),
        keys = keys,
        text_words = super::card::TEXT_WORDS,
        items = super::card::MAX_ITEMS,
        wide = super::card::WIDE_ITEMS,
        item_words = super::card::ITEM_WORDS,
        answer = answer
    )
}

pub fn retry_note(lang: Lang, problem: &super::card::ParseError) -> String {
    match problem {
        super::card::ParseError::NotJson => crate::i18n::t_in(lang, "ai.engrave.task.retry_json"),
        super::card::ParseError::Missing(keys) => crate::tf_in!(lang, "ai.engrave.task.retry_missing", keys = keys.join(", ")),
    }
}

#[derive(Default)]
pub struct Answer {
    blocks: Vec<String>,
    deltas: String,
}

impl Answer {
    pub fn apply(&mut self, event: crate::chat::TurnEvent) {
        match event {
            crate::chat::TurnEvent::TextDelta(delta) => self.deltas.push_str(&delta),
            crate::chat::TurnEvent::TextBlock(text) => {
                self.deltas.clear();
                if !text.trim().is_empty() {
                    self.blocks.push(text);
                }
            }
            crate::chat::TurnEvent::ToolUse { .. } => {
                self.blocks.clear();
                self.deltas.clear();
            }
            crate::chat::TurnEvent::ToolResult { .. } | crate::chat::TurnEvent::ToolStart { .. } | crate::chat::TurnEvent::ToolInput { .. } | crate::chat::TurnEvent::Retry { .. } => {}
        }
    }

    pub fn text(&self) -> String {
        if self.blocks.is_empty() {
            self.deltas.clone()
        } else {
            self.blocks.join("\n")
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::schema;
    use super::*;
    use crate::chat::TurnEvent;

    #[test]
    fn the_task_lists_every_field_with_its_questions_and_every_answer_of_every_subgroup_in_the_requested_language() {
        let section = schema::find("C01.01").unwrap();
        let mut answers = HashMap::new();
        answers.insert("C01-001".to_string(), "Benim tam adım Deniz Leyla Aksu.".to_string());
        let tr = task(section, &answers, Lang::Tr);
        assert!(tr.contains("## Kimlik ve aidiyet") && tr.contains("Kimlik, Aile Kökeni ve Yaşam Öyküsü"));
        assert!(tr.contains("#### Kimlik ve isim") && tr.contains("#### Diller"), "questions are grouped by their subgroup: {tr}");
        assert!(tr.contains("`f1` **Adlar ve doğum** · `metin`") && tr.contains("C01-001, C01-002, C01-003"), "{tr}");
        assert!(tr.contains("**Soru C01-005:**") && !tr.contains("**Soru 5:**"), "questions carry their full id so they can't be mistaken for field keys");
        assert!(tr.contains("Benim tam adım Deniz Leyla Aksu."));
        assert!(tr.contains(&crate::i18n::t_in(Lang::Tr, "ai.engrave.task.unanswered")));
        assert!(tr.contains("\"f6\": …") && !tr.contains("\"f7\""), "the first section's permanent ids happen to start at 1");
        let later = task(schema::find("C05.01").unwrap(), &answers, Lang::En);
        assert!(later.contains("`f100` **") && later.contains("\"f105\": …") && !later.contains("\"f1\""), "keys are permanent field ids, not positions");
        for question in section.subgroups.iter().flat_map(|s| &s.questions) {
            assert!(tr.contains(&question.text[0]), "{}", question.id);
        }
        let en = task(section, &answers, Lang::En);
        assert!(en.contains("`f1` **Names and birth** · `text`") && en.contains("## Identity and belonging"), "{en}");
        assert!(["{part}", "{section}", "{fields}", "{questions}", "{skeleton}", "{id}", "{answer}"].iter().all(|p| !en.contains(p)), "every placeholder is filled: {en}");
    }

    #[test]
    fn the_shortening_task_names_the_long_fields_and_carries_the_whole_previous_answer() {
        let section = schema::find("C05.01").unwrap();
        let mut values = vec![serde_json::Value::Null; section.fields.len()];
        values[3] = json!(["Kısa bir yürüyüşe çıkarsın."]);
        for lang in Lang::ALL {
            let text = shorten_task(section, &values, &["f100".to_string(), "f103".to_string()], lang);
            assert!(text.contains("f100, f103") && text.contains("Kısa bir yürüyüşe çıkarsın.") && text.contains("\"f105\": null"), "{text}");
            assert!(["{part}", "{section}", "{fields}", "{keys}", "{text_words}", "{items}", "{wide}", "{item_words}", "{answer}"].iter().all(|p| !text.contains(p)), "{text}");
        }
    }

    #[test]
    fn a_specter_task_lists_only_its_fields_and_the_questions_that_feed_them() {
        let section = schema::find("C01.01").unwrap();
        let mut answers = HashMap::new();
        answers.insert("C01-001".to_string(), "Benim tam adım Deniz Leyla Aksu.".to_string());
        let names = section.fields.iter().find(|f| f.id == 1).unwrap();
        let mask: BTreeSet<u16> = [6].into_iter().collect();
        let text = task_for(section, &answers, Lang::Tr, Some(&mask));
        assert!(text.contains("\"f6\": …") && !text.contains("\"f1\": …") && !text.contains("`f1`"), "{text}");
        assert!(!text.contains("Benim tam adım Deniz Leyla Aksu.") && names.questions.iter().all(|q| !text.contains(&format!("**Soru {q}:**"))), "answers to closed fields never reach the task: {text}");
    }

    #[test]
    fn only_the_text_after_the_last_tool_call_is_the_answer() {
        let mut answer = Answer::default();
        answer.apply(TurnEvent::TextBlock("Önce bakayım.".into()));
        answer.apply(TurnEvent::ToolUse { id: "1".into(), name: "MsearchTool".into(), input: json!({}) });
        answer.apply(TurnEvent::ToolResult { id: "1".into(), text: "…".into(), is_error: false });
        answer.apply(TurnEvent::TextDelta("{\"1\":".into()));
        assert_eq!(answer.text(), "{\"1\":");
        answer.apply(TurnEvent::TextBlock("{\"1\": \"a\"}".into()));
        assert_eq!(answer.text(), "{\"1\": \"a\"}");
    }
}
