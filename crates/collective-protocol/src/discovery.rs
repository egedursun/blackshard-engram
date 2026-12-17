use serde::{Deserialize, Serialize};

use crate::rules::RULES;
use sha2::{Digest, Sha256};

pub const PAGE_SIZE: usize = RULES.results_per_page as usize;
pub const TOP_DOCS: usize = RULES.top_docs as usize;
pub const MAX_INSPECT: usize = RULES.max_inspect as usize;
pub const MAX_CRITERIA: usize = RULES.max_criteria as usize;
pub const MAX_RANK_TERMS: usize = RULES.max_rank_terms as usize;
pub const MAX_EXPRESSION_CHARS: usize = 2_000;
pub const MAX_PLAN_DOCS: usize = 2_000;
pub const MAX_DOC_BATCH_BYTES: usize = 8 << 20;
pub const MAX_CONTENT_CHARS: usize = 40_000;
pub const MAX_CARD_CHARS: usize = 400_000;
pub const MAX_MODEL_CHARS: usize = 120;
pub const MAX_QUOTES: usize = crate::rules::RULES.max_quotes as usize;

pub mod paths {
    pub const SEARCH: &str = "/v1/discovery/search";
    pub const INSPECT: &str = "/v1/discovery/inspect";
    pub const CATALOG: &str = "/v1/discovery/catalog";
    pub const PRESENCE: &str = "/v1/presence";

    pub fn index_plan(id: &str) -> String {
        format!("/v1/copies/{id}/index/plan")
    }

    pub fn index_docs(id: &str) -> String {
        format!("/v1/copies/{id}/index/docs")
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    Card,
    Text,
    Photo,
    Anecdote,
    Description,
}

impl Source {
    pub fn as_str(self) -> &'static str {
        match self {
            Source::Card => "card",
            Source::Text => "text",
            Source::Photo => "photo",
            Source::Anecdote => "anecdote",
            Source::Description => "description",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
pub struct Meta {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub record_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub record_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chunk_index: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chunk_count: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token_count: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub word_count: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub section_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub section_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub question_group: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub writing_category: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub writing_platform: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub writing_source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event_end: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event_precision: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub event_year: Vec<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event_time: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub participants: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub teller_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub teller_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub photo_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub photo_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub photo_captions: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner_kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub taken_on: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Doc {
    pub id: String,
    pub source: Source,
    pub specters: Vec<String>,
    pub lang: String,
    pub fields: Vec<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub content: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub caption: Option<String>,
    #[serde(default)]
    pub meta: Meta,
}

#[derive(Serialize)]
struct Hashed<'a> {
    source: Source,
    specters: &'a [String],
    lang: &'a str,
    fields: &'a [u16],
    title: &'a Option<String>,
    content: &'a str,
    caption: &'a Option<String>,
    meta: &'a Meta,
}

impl Doc {
    pub fn sealed(mut self) -> Self {
        self.specters.sort();
        self.specters.dedup();
        self.fields.sort_unstable();
        self.fields.dedup();
        self.id = self.digest();
        self
    }

    pub fn digest(&self) -> String {
        let hashed = Hashed { source: self.source, specters: &self.specters, lang: &self.lang, fields: &self.fields, title: &self.title, content: &self.content, caption: &self.caption, meta: &self.meta };
        let bytes = serde_json::to_vec(&hashed).expect("a document always serializes");
        hex::encode(Sha256::new_with_prefix(b"blackshard-collective/doc/").chain_update(&bytes).finalize())
    }

    pub fn is_sound(&self) -> bool {
        let sorted = |v: &[String]| v.windows(2).all(|w| w[0] < w[1]);
        crate::api::is_chunk_id(&self.id)
            && self.id == self.digest()
            && !self.specters.is_empty()
            && self.specters.len() <= crate::api::MAX_SPECTERS
            && sorted(&self.specters)
            && self.fields.windows(2).all(|w| w[0] < w[1])
            && is_lang(&self.lang)
            && self.content.chars().count() <= MAX_CONTENT_CHARS
            && (self.source != Source::Card || (self.specters.len() == 1 && self.fields.len() == 1))
            && (self.source != Source::Description || (self.specters.len() == 1 && self.fields.is_empty() && crate::api::description_fits(&self.content)))
    }
}

pub fn is_lang(code: &str) -> bool {
    (2..=3).contains(&code.len()) && code.bytes().all(|b| b.is_ascii_lowercase())
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct IndexPlan {
    pub base_generation: u64,
    pub reset: bool,
    pub docs: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct IndexMissing {
    pub docs: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct IndexDocs {
    pub docs: Vec<Doc>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SpecterCard {
    pub id: String,
    pub text: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Prestige {
    pub score: f64,
    pub raters: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct RankTerm {
    pub text: String,
    pub weight: f64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SearchRequest {
    pub criteria: Vec<String>,
    #[serde(default)]
    pub rank: Vec<RankTerm>,
    #[serde(default)]
    pub online: bool,
    #[serde(default)]
    pub page: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Quote {
    pub specter: String,
    pub field: u16,
    pub text: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SpecterLabel {
    pub id: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct PersonCard {
    pub id: String,
    pub name: String,
    pub photo: Option<String>,
    pub prestige: Option<Prestige>,
    pub specters: Vec<String>,
    #[serde(default)]
    pub labels: Vec<SpecterLabel>,
    pub fields: Vec<u16>,
    pub quotes: Vec<Quote>,
    pub matched: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SearchResult {
    pub total: u64,
    pub criteria: u32,
    pub partial: bool,
    pub page: u32,
    pub pages: u32,
    pub cards: Vec<PersonCard>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct InspectRequest {
    pub ids: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct InspectedSpecter {
    pub id: String,
    pub kind: String,
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub card: String,
    pub price_micro: i64,
    pub model: Option<String>,
    pub workspace: bool,
    pub prestige: Option<Prestige>,
    pub online: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct InspectedPerson {
    pub id: String,
    pub found: bool,
    pub name: Option<String>,
    pub photo: Option<String>,
    pub specters: Vec<InspectedSpecter>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Inspected {
    pub people: Vec<InspectedPerson>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct MetaField {
    pub name: String,
    pub kind: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Catalog {
    pub languages: Vec<String>,
    pub meta: Vec<MetaField>,
    pub rate_per_minute: u32,
    pub top_docs: u32,
    pub page_size: u32,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct PresenceReport {
    pub model_ok: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc(content: &str, specters: &[&str]) -> Doc {
        Doc { id: String::new(), source: Source::Text, specters: specters.iter().map(|s| s.to_string()).collect(), lang: "tr".into(), fields: vec![12, 3, 3], title: None, content: content.into(), caption: None, meta: Meta { kind: Some("memory".into()), ..Meta::default() } }.sealed()
    }

    #[test]
    fn a_document_is_named_by_what_it_says_and_who_may_see_it() {
        let a = doc("bahçe", &["bond", "legacy"]);
        assert!(a.is_sound());
        assert_eq!(a.fields, vec![3, 12]);
        assert_eq!(a.id, doc("bahçe", &["legacy", "bond", "bond"]).id, "order and repeats don't change the name");
        assert_ne!(a.id, doc("bahçe", &["legacy"]).id, "a change in who sees it is a new document");
        assert_ne!(a.id, doc("bahçeler", &["bond", "legacy"]).id);
        let mut forged = a.clone();
        forged.content = "başka".into();
        assert!(!forged.is_sound(), "the name must match the content");
    }

    #[test]
    fn a_description_is_one_custom_specters_100_to_300_characters() {
        let text = "Mimari projeler ve ruhsat süreçleri için; on beş yıllık konut tasarımı deneyimimi ve teklif hazırlama yöntemimi bilir.";
        let describe = |content: &str, specters: Vec<String>, fields: Vec<u16>| Doc { id: String::new(), source: Source::Description, specters, lang: "tr".into(), fields, title: None, content: content.into(), caption: None, meta: Meta::default() }.sealed();
        assert!(describe(text, vec!["c1".into()], vec![]).is_sound());
        assert!(!describe("Kısa.", vec!["c1".into()], vec![]).is_sound(), "under 100 characters");
        assert!(!describe(&"a".repeat(301), vec!["c1".into()], vec![]).is_sound(), "over 300 characters");
        assert!(!describe(text, vec!["c1".into(), "c2".into()], vec![]).is_sound(), "one Specter");
        assert!(!describe(text, vec!["c1".into()], vec![3]).is_sound(), "no fields");
        assert!(crate::api::description_fits(&"ş".repeat(100)) && !crate::api::description_fits(&"ş".repeat(99)), "counted in characters, not bytes");
    }

    #[test]
    fn a_card_row_belongs_to_one_specter_and_one_field() {
        let card = |specters: Vec<String>| Doc { id: String::new(), source: Source::Card, specters, lang: "en".into(), fields: vec![7], title: None, content: "Builds compilers".into(), caption: None, meta: Meta::default() }.sealed();
        let row = card(vec!["expert".into()]);
        assert!(row.is_sound());
        let wide = card(vec!["expert".into(), "bond".into()]);
        assert!(!wide.is_sound());
    }
}
