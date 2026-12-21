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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Binary,
    Single,
    Multi,
}

impl Kind {
    pub fn key(self) -> &'static str {
        match self {
            Kind::Binary => "binary",
            Kind::Single => "single",
            Kind::Multi => "multi",
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct Choice {
    pub id: String,
    pub name: Text,
    pub closes: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Question {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: Kind,
    pub name: Text,
    pub examples: Text,
    pub options: Vec<Choice>,
}

#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone, Deserialize)]
pub struct Retired {
    pub questions: Vec<String>,
    pub options: Vec<String>,
}

#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone, Deserialize)]
pub struct Schema {
    pub version: i64,
    pub title: Text,
    pub rules: Vec<Text>,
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

pub fn parse(raw: &str) -> Index {
    let schema: Schema = serde_json::from_str(raw).expect("style schema");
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

    pub fn position(&self, id: &str) -> Option<usize> {
        self.order.get(id).copied()
    }

    pub fn check(&self, ids: &[String]) -> Result<Vec<String>, Problem> {
        let mut chosen: Vec<String> = Vec::new();
        for raw in ids {
            let id = raw.trim();
            if id.ends_with(".0") && self.schema.questions.iter().any(|q| format!("{}.0", q.id) == id) {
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
                    .options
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
                    kind = crate::i18n::t_in(lang, &format!("ai.style.label.kinds.{}", q.kind.key())),
                    none = format!("{}.0", q.id),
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
