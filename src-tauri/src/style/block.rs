use std::collections::{BTreeSet, HashMap};

use rand::seq::SliceRandom;
use rusqlite::Connection;
use serde_json::{json, Value};

use super::schema;
use super::store;
use super::units::{self, Form};
use crate::error::AppResult;
use crate::i18n::Lang;

pub const HABIT: i64 = 3;

pub fn capital(lang: Lang, sentence: &str) -> String {
    let mut chars = sentence.chars();
    match (lang, chars.next()) {
        (_, None) => String::new(),
        (Lang::Tr, Some('i')) => format!("İ{}", chars.as_str()),
        (Lang::Tr, Some('ı')) => format!("I{}", chars.as_str()),
        (_, Some(first)) => format!("{}{}", first.to_uppercase(), chars.as_str()),
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Draw {
    pub kept: Vec<String>,
    pub missed: Vec<String>,
}

pub fn draw(rates: &HashMap<String, f64>, rng: &mut (impl rand::Rng + ?Sized)) -> Draw {
    let index = schema::index();
    loop {
        let mut drawn: Vec<String> = Vec::new();
        let mut missed: Vec<String> = Vec::new();
        for question in &index.schema.questions {
            let eligible = question.options.iter().filter_map(|o| rates.get(&o.id).map(|rate| (o.id.as_str(), rate.clamp(0.0, 1.0))));
            if question.kind == schema::Kind::Single {
                let roll: f64 = rand::RngExt::random(rng);
                let mut reach = 0.0;
                for (id, rate) in eligible {
                    reach += rate;
                    if roll < reach {
                        drawn.push(id.to_string());
                        break;
                    }
                }
            } else {
                for (id, rate) in eligible {
                    if rand::RngExt::random_bool(rng, rate) {
                        drawn.push(id.to_string());
                    } else if question.kind == schema::Kind::Binary {
                        missed.push(id.to_string());
                    }
                }
            }
        }
        drawn.shuffle(rng);
        let mut kept: Vec<String> = Vec::new();
        for id in drawn {
            if !kept.iter().any(|k| index.shuts(k, &id)) {
                kept.push(id);
            }
        }
        if let Ok(kept) = index.check(&kept) {
            return Draw { kept, missed };
        }
    }
}

pub fn negative(lang: Lang, id: &str) -> Option<String> {
    let key = format!("ai.style.negative.{id}");
    let text = crate::i18n::t_in(lang, &key);
    (text != key).then_some(text)
}

pub fn compose(lang: Lang, drawn: &Draw, negatives: impl Fn(&str) -> Option<String>) -> Vec<String> {
    let positive = drawn.kept.iter().map(|id| capital(lang, &crate::i18n::t_in(lang, &format!("ai.style.option.{id}"))));
    let negative = drawn.missed.iter().filter_map(|id| negatives(id)).map(|text| capital(lang, &text));
    positive.chain(negative).collect()
}

pub fn lines(conn: &Connection, form: Form, lang: Lang, rng: &mut (impl rand::Rng + ?Sized)) -> AppResult<Option<Vec<String>>> {
    let key = form.key();
    let n = store::counts(conn)?.get(&key).copied().unwrap_or(0) as i64;
    if n < HABIT {
        return Ok(None);
    }
    let index = schema::index();
    let rates: HashMap<String, f64> = store::profile(conn, &key)?.into_iter().filter(|(id, k, _)| *k >= HABIT && index.known(id)).map(|(id, k, _)| (id, k as f64 / n as f64)).collect();
    Ok(Some(compose(lang, &draw(&rates, rng), |id| negative(lang, id))))
}

pub fn render(lang: Lang, lines: &[String], example: Option<&str>) -> String {
    if lines.is_empty() && example.is_none() {
        return String::new();
    }
    let mut out = crate::i18n::t_in(lang, "ai.style.block.header");
    for line in lines {
        out.push_str("\n- ");
        out.push_str(line);
    }
    if let Some(text) = example {
        out.push_str("\n\n");
        out.push_str(&crate::i18n::t_in(lang, "ai.style.block.example"));
        out.push('\n');
        out.push_str(text);
    }
    format!("\n\n{out}")
}

pub fn flat(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn shows(chunks: &[String], text: &str) -> bool {
    let flats: Vec<String> = chunks.iter().map(|c| flat(c)).collect();
    text.lines().map(flat).filter(|l| !l.is_empty()).all(|l| flats.iter().any(|c| c.contains(&l)))
}

pub fn candidates(conn: &Connection, form: Form, rng: &mut impl rand::Rng) -> AppResult<Vec<(String, String)>> {
    let mut all = store::examples(conn, &form.key())?;
    all.shuffle(rng);
    Ok(all)
}

pub fn text_of(conn: &Connection, record_key: &str, hash: &str) -> AppResult<Option<String>> {
    let mut people = units::People::new(conn);
    Ok(units::of_record(conn, record_key, &mut people)?.into_iter().find(|u| u.hash == hash).map(|u| u.text))
}

pub enum Sight {
    All,
    Nothing,
    Search { client: crate::search::indexer::Client, alias: String },
    #[cfg(test)]
    Fixed(std::collections::BTreeMap<String, Vec<String>>),
}

impl Sight {
    pub async fn of(search: &crate::search::Service, profile_id: &str, viewer: &crate::agent::Viewer) -> Self {
        let Some(selection) = viewer.specters.as_deref() else { return Sight::All };
        match search.specter_client(profile_id, selection).await {
            Ok(Some(client)) => Sight::Search { client, alias: crate::search::schema::text_alias(profile_id) },
            _ => Sight::Nothing,
        }
    }

    async fn records(&self, keys: &[String]) -> Option<BTreeSet<String>> {
        match self {
            Sight::All => None,
            Sight::Nothing => Some(BTreeSet::new()),
            Sight::Search { client, alias } => {
                let body = json!({ "size": 0, "query": { "bool": { "filter": [{ "terms": { "record_key": keys } }] } }, "aggs": { "keys": { "terms": { "field": "record_key", "size": keys.len().max(1) } } } });
                let found = client.search_lenient(alias, body).await.unwrap_or(Value::Null);
                Some(found.pointer("/aggregations/keys/buckets").and_then(Value::as_array).into_iter().flatten().filter_map(|b| b["key"].as_str().map(str::to_string)).collect())
            }
            #[cfg(test)]
            Sight::Fixed(map) => Some(map.keys().filter(|k| keys.contains(k)).cloned().collect()),
        }
    }

    async fn chunks(&self, record_key: &str) -> Vec<String> {
        match self {
            Sight::All | Sight::Nothing => Vec::new(),
            Sight::Search { client, alias } => {
                let body = json!({ "size": 10000, "query": { "bool": { "filter": [{ "term": { "record_key": record_key } }] } }, "_source": ["content"] });
                let found = client.search_lenient(alias, body).await.unwrap_or(Value::Null);
                found.pointer("/hits/hits").and_then(Value::as_array).into_iter().flatten().filter_map(|h| h.pointer("/_source/content").and_then(Value::as_str).map(str::to_string)).collect()
            }
            #[cfg(test)]
            Sight::Fixed(map) => map.get(record_key).cloned().unwrap_or_default(),
        }
    }

    pub async fn pick(&self, data: &crate::user_data::UserData, candidates: Vec<(String, String)>) -> Option<String> {
        if candidates.is_empty() {
            return None;
        }
        let keys: Vec<String> = candidates.iter().map(|(k, _)| k.clone()).collect::<BTreeSet<_>>().into_iter().collect();
        let visible = self.records(&keys).await;
        let mut chunks: HashMap<String, Vec<String>> = HashMap::new();
        for (record_key, hash) in candidates {
            if visible.as_ref().is_some_and(|v| !v.contains(&record_key)) {
                continue;
            }
            let Ok(Some(text)) = data.conn().and_then(|c| text_of(&c, &record_key, &hash)) else { continue };
            if visible.is_none() {
                return Some(text);
            }
            if !chunks.contains_key(&record_key) {
                let found = self.chunks(&record_key).await;
                chunks.insert(record_key.clone(), found);
            }
            if shows(&chunks[&record_key], &text) {
                return Some(text);
            }
        }
        None
    }
}
