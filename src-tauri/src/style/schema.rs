use std::collections::{BTreeSet, HashMap};
use std::sync::LazyLock;

use serde::Deserialize;

use crate::i18n::Lang;

#[derive(Debug, Clone, Deserialize)]
pub struct Text {
    tr: String,
    en: String,
}

impl Text {
    pub fn get(&self, lang: Lang) -> &str {
        match lang {
            Lang::Tr => &self.tr,
            Lang::En => &self.en,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Binary,
    Single,
    #[serde(rename = "multiple")]
    Multi,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Choice {
    pub id: String,
    pub name: Text,
    pub closes: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct RawQuestion {
    id: String,
    #[serde(rename = "type")]
    kind: Kind,
    name: Text,
    examples: Text,
    options: Vec<Choice>,
}

#[derive(Debug, Clone, Deserialize)]
struct RawRules {
    title: String,
    items: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct RawSchema {
    version: i64,
    rules: HashMap<String, RawRules>,
    types: HashMap<Kind, Text>,
    questions: Vec<RawQuestion>,
}

#[derive(Debug, Clone)]
pub struct Question {
    pub id: String,
    pub kind: Kind,
    pub name: Text,
    pub examples: Text,
    pub options: Vec<Choice>,
    pub listed: Vec<Choice>,
}

#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone, Deserialize)]
pub struct Retired {
    pub questions: Vec<String>,
    pub options: Vec<String>,
}

#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone)]
pub struct Schema {
    pub version: i64,
    pub title: Text,
    pub rules: Vec<Text>,
    pub types: HashMap<Kind, Text>,
    pub retired: Retired,
    pub questions: Vec<Question>,
}

pub struct Index {
    pub schema: Schema,
    order: HashMap<String, usize>,
    question: HashMap<String, usize>,
    closes: HashMap<String, BTreeSet<String>>,
}

pub const SOURCE: &str = include_str!("../../style/schema.json");
pub const RETIRED: &str = include_str!("../../style/retired.json");

pub fn none(id: &str) -> bool {
    id.ends_with(".0")
}

pub fn parse(raw: &str) -> Index {
    let raw: RawSchema = serde_json::from_str(raw).expect("style schema");
    let retired: Retired = serde_json::from_str(RETIRED).expect("retired style ids");
    let rules = |lang: &str| raw.rules.get(lang).cloned().expect("style rules in every language");
    let (tr, en) = (rules("tr"), rules("en"));
    let questions: Vec<Question> = raw
        .questions
        .into_iter()
        .map(|q| Question { id: q.id, kind: q.kind, name: q.name, examples: q.examples, options: q.options.iter().filter(|o| !none(&o.id)).cloned().collect(), listed: q.options })
        .collect();
    let schema = Schema {
        version: raw.version,
        title: Text { tr: tr.title, en: en.title },
        rules: tr.items.into_iter().zip(en.items).map(|(tr, en)| Text { tr, en }).collect(),
        types: raw.types,
        retired,
        questions,
    };
    let mut order = HashMap::new();
    let mut question = HashMap::new();
    let mut closes = HashMap::new();
    for (q, item) in schema.questions.iter().enumerate() {
        for option in &item.options {
            order.insert(option.id.clone(), order.len());
            question.insert(option.id.clone(), q);
            closes.insert(option.id.clone(), option.closes.iter().cloned().collect());
        }
    }
    Index { schema, order, question, closes }
}

static INDEX: LazyLock<Index> = LazyLock::new(|| parse(SOURCE));

pub fn index() -> &'static Index {
    &INDEX
}

pub fn version() -> i64 {
    INDEX.schema.version
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Problem {
    Unknown(String),
    Closes(String, String),
    Single(String),
}

impl Index {
    pub fn known(&self, id: &str) -> bool {
        self.order.contains_key(id)
    }

    pub fn shuts(&self, a: &str, b: &str) -> bool {
        self.closes.get(a).is_some_and(|set| set.contains(b)) || self.closes.get(b).is_some_and(|set| set.contains(a))
    }

    pub fn check(&self, ids: &[String]) -> Result<Vec<String>, Problem> {
        let mut chosen: Vec<String> = Vec::new();
        for raw in ids {
            let id = raw.trim();
            if none(id) && self.schema.questions.iter().any(|q| q.listed.iter().any(|o| o.id == id)) {
                continue;
            }
            if !self.known(id) {
                return Err(Problem::Unknown(id.to_string()));
            }
            if !chosen.iter().any(|c| c == id) {
                chosen.push(id.to_string());
            }
        }
        for a in &chosen {
            for b in &chosen {
                if self.closes.get(a).is_some_and(|set| set.contains(b)) {
                    return Err(Problem::Closes(a.clone(), b.clone()));
                }
            }
        }
        let mut singles: HashMap<usize, usize> = HashMap::new();
        for id in &chosen {
            let q = self.question[id];
            if self.schema.questions[q].kind != Kind::Multi {
                let seen = singles.entry(q).or_insert(0);
                *seen += 1;
                if *seen > 1 {
                    return Err(Problem::Single(self.schema.questions[q].id.clone()));
                }
            }
        }
        chosen.sort_by_key(|id| self.order[id]);
        Ok(chosen)
    }

    pub fn render(&self, lang: Lang) -> String {
        let questions = self
            .schema
            .questions
            .iter()
            .map(|q| {
                let options = q
                    .listed
                    .iter()
                    .map(|o| {
                        let closes = if o.closes.is_empty() { String::new() } else { crate::tf_in!(lang, "ai.style.label.closes", ids = o.closes.join(", ")) };
                        format!("- `{}` {}{closes}", o.id, o.name.get(lang))
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                crate::tf_in!(
                    lang,
                    "ai.style.label.question",
                    id = q.id,
                    name = q.name.get(lang),
                    kind = self.schema.types.get(&q.kind).map(|t| t.get(lang)).unwrap_or_default(),
                    options = options,
                    examples = q.examples.get(lang)
                )
            })
            .collect::<Vec<_>>()
            .join("\n\n");
        let rules = self.schema.rules.iter().map(|r| r.get(lang)).collect::<Vec<_>>().join("\n");
        crate::tf_in!(lang, "ai.style.label.system", title = self.schema.title.get(lang), rules = rules, questions = questions)
    }
}
