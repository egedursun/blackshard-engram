use std::collections::HashMap;
use std::sync::LazyLock;

use serde::Deserialize;

use crate::i18n::Lang;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Text,
    List,
    People,
    Timeline,
    Rules,
    Range,
    Distribution,
}

impl Kind {
    pub fn key(self) -> &'static str {
        match self {
            Kind::Text => "text",
            Kind::List => "list",
            Kind::People => "people",
            Kind::Timeline => "timeline",
            Kind::Rules => "rules",
            Kind::Range => "range",
            Kind::Distribution => "distribution",
        }
    }

    pub fn is_text(self) -> bool {
        self == Kind::Text
    }

    pub fn cap(self) -> Option<usize> {
        match self {
            Kind::Text | Kind::Distribution => None,
            Kind::People | Kind::Timeline => Some(super::card::WIDE_ITEMS),
            Kind::List | Kind::Rules | Kind::Range => Some(super::card::MAX_ITEMS),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct Localized {
    tr: String,
    en: String,
}

impl Localized {
    pub fn get(&self, lang: Lang) -> &str {
        match lang {
            Lang::Tr => &self.tr,
            Lang::En => &self.en,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct Field {
    #[serde(rename = "type")]
    pub kind: Kind,
    pub questions: Vec<String>,
    pub label: Localized,
    pub note: Option<Localized>,
}

#[derive(Deserialize)]
struct RawSection {
    part: String,
    title: Localized,
    subgroups: Vec<usize>,
    fields: Vec<Field>,
}

#[derive(Deserialize)]
struct RawSchema {
    version: u32,
    sections: Vec<RawSection>,
}

#[derive(Deserialize)]
struct RawQuestion {
    id: String,
    part: String,
    part_title: String,
    group: String,
    text: String,
}

#[derive(Deserialize)]
struct RawSet {
    questions: Vec<RawQuestion>,
}

#[derive(Debug, Clone)]
pub struct Question {
    pub id: String,
    pub text: [String; 2],
}

#[derive(Debug, Clone)]
pub struct Subgroup {
    pub title: [String; 2],
    pub questions: Vec<Question>,
}

#[derive(Debug, Clone)]
pub struct Section {
    pub key: String,
    pub part: String,
    pub part_title: [String; 2],
    pub title: Localized,
    pub subgroups: Vec<Subgroup>,
    pub fields: Vec<Field>,
}

impl Section {
    pub fn title(&self, lang: Lang) -> &str {
        self.title.get(lang)
    }

    pub fn part_title(&self, lang: Lang) -> &str {
        &self.part_title[lang.index()]
    }
}

pub struct Schema {
    pub version: u32,
    pub sections: Vec<Section>,
}

fn question_sets() -> [Vec<RawQuestion>; 2] {
    let parse = |lang: Lang| serde_json::from_str::<RawSet>(crate::i18n::question_set(lang)).expect("question set").questions;
    [parse(Lang::Tr), parse(Lang::En)]
}

fn build() -> Schema {
    let raw: RawSchema = serde_json::from_str(include_str!("../../engrave/schema.json")).expect("engrave schema");
    let [tr, en] = question_sets();
    let mut order: Vec<(String, String)> = Vec::new();
    let mut rows: HashMap<(String, String), Vec<usize>> = HashMap::new();
    for (i, q) in tr.iter().enumerate() {
        let key = (q.part.clone(), q.group.clone());
        if !rows.contains_key(&key) {
            order.push(key.clone());
        }
        rows.entry(key).or_default().push(i);
    }
    let subgroup = |index: usize| {
        let rows = &rows[&order[index]];
        Subgroup {
            title: [tr[rows[0]].group.clone(), en[rows[0]].group.clone()],
            questions: rows.iter().map(|&i| Question { id: tr[i].id.clone(), text: [tr[i].text.clone(), en[i].text.clone()] }).collect(),
        }
    };
    let mut counters: HashMap<String, usize> = HashMap::new();
    let sections = raw
        .sections
        .into_iter()
        .map(|section| {
            let index = counters.entry(section.part.clone()).or_insert(0);
            *index += 1;
            let subgroups: Vec<Subgroup> = section.subgroups.iter().map(|&i| subgroup(i)).collect();
            let first = rows[&order[section.subgroups[0]]][0];
            assert_eq!(tr[first].part, section.part, "an engrave section draws only on its own category");
            Section {
                key: format!("{}.{:02}", section.part, index),
                part_title: [tr[first].part_title.clone(), en[first].part_title.clone()],
                part: section.part,
                title: section.title,
                subgroups,
                fields: section.fields,
            }
        })
        .collect();
    Schema { version: raw.version, sections }
}

static SCHEMA: LazyLock<Schema> = LazyLock::new(build);

pub fn version() -> u32 {
    SCHEMA.version
}

pub fn sections() -> &'static [Section] {
    &SCHEMA.sections
}

pub fn total() -> usize {
    SCHEMA.sections.len()
}

pub fn find(key: &str) -> Option<&'static Section> {
    SCHEMA.sections.iter().find(|s| s.key == key)
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn every_question_feeds_exactly_one_field_of_its_own_section_and_everything_is_labelled_in_every_language() {
        let sections = sections();
        assert_eq!(sections.len(), 45);
        assert_eq!(sections.iter().map(|s| s.fields.len()).sum::<usize>(), 205);
        let mut keys = HashSet::new();
        let mut subgroups = HashSet::new();
        let mut fed = HashSet::new();
        for section in sections {
            assert!(keys.insert(section.key.clone()), "{}", section.key);
            assert!(!section.fields.is_empty(), "{}", section.key);
            for subgroup in &section.subgroups {
                assert!(subgroups.insert((section.part.clone(), subgroup.title[0].clone())), "{}: a subgroup belongs to one section", section.key);
            }
            let asked: HashSet<&str> = section.subgroups.iter().flat_map(|s| &s.questions).map(|q| q.id.as_str()).collect();
            for field in &section.fields {
                for id in &field.questions {
                    assert!(asked.contains(id.as_str()), "{}: {id} is asked in this section", section.key);
                    assert!(fed.insert(id.clone()), "{id} feeds one field only");
                }
            }
            for lang in Lang::ALL {
                assert!(!section.title(lang).is_empty() && !section.part_title(lang).is_empty());
                for field in &section.fields {
                    assert!(!field.label.get(lang).trim().is_empty(), "{} {:?}", section.key, lang);
                    if let Some(note) = &field.note {
                        assert!(!note.get(lang).trim().is_empty(), "{} {:?}", section.key, lang);
                    }
                }
            }
        }
        assert_eq!(subgroups.len(), 231, "every subgroup of the question set is covered");
        assert_eq!(fed.len(), 1968, "every question feeds a field");
        assert_eq!(find("C05.01").map(|s| s.title(Lang::En)), Some("Emotional profile"));
    }
}
