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
    pub id: u16,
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
    pub owners: HashMap<String, u16>,
}

#[derive(Deserialize)]
struct RawPresets {
    expert: Vec<u16>,
    bond: Vec<u16>,
    probe: Vec<u16>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Preset {
    Expert,
    Bond,
    Probe,
}

static PRESETS: LazyLock<RawPresets> = LazyLock::new(|| serde_json::from_str(include_str!("../../engrave/specters.json")).expect("specter presets"));

pub fn preset(preset: Preset) -> &'static [u16] {
    match preset {
        Preset::Expert => &PRESETS.expert,
        Preset::Bond => &PRESETS.bond,
        Preset::Probe => &PRESETS.probe,
    }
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
        .collect::<Vec<Section>>();
    let owners = sections.iter().flat_map(|s| &s.fields).flat_map(|f| f.questions.iter().map(move |q| (q.clone(), f.id))).collect();
    Schema { version: raw.version, sections, owners }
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
pub fn fields() -> impl Iterator<Item = (&'static Section, &'static Field)> {
    SCHEMA.sections.iter().flat_map(|s| s.fields.iter().map(move |f| (s, f)))
}

#[cfg(test)]
pub fn field(id: u16) -> Option<(&'static Section, &'static Field)> {
    fields().find(|(_, f)| f.id == id)
}

pub fn field_of(question: &str) -> Option<u16> {
    SCHEMA.owners.get(question).copied()
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn every_question_feeds_exactly_one_field_of_its_own_section_and_everything_is_labelled_in_every_language() {
        let sections = sections();
        assert_eq!(sections.len(), 45);
        assert_eq!(sections.iter().map(|s| s.fields.len()).sum::<usize>(), 202);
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
        assert_eq!(subgroups.len(), 231, "every subgroup of the question set is covered, so the tagging question order never shifts");
        let style: Vec<String> = [43, 44, 47].into_iter().chain(48..=65).chain([67, 68, 69, 70, 71]).map(|n| format!("C09-{n:03}")).collect();
        assert!(style.iter().all(|q| !fed.contains(q)), "what the style schema measures is no longer a card field");
        assert_eq!(fed.len() + style.len(), 1968, "every other question feeds a field");
        assert_eq!(find("C05.01").map(|s| s.title(Lang::En)), Some("Emotional profile"));
    }

    #[test]
    fn every_field_has_a_permanent_id_and_every_question_knows_its_field() {
        let ids: Vec<u16> = fields().map(|(_, f)| f.id).collect();
        assert_eq!(ids.len(), 202);
        assert_eq!(ids.iter().collect::<HashSet<_>>().len(), 202, "an id names one field only");
        assert!([160, 161, 163].iter().all(|id| field(*id).is_none()), "the removed style fields keep their ids out of use");
        let style = find("C09.02").unwrap();
        assert_eq!((style.title(Lang::Tr), style.title(Lang::En)), ("Üslup", "Style"));
        assert_eq!(style.fields.iter().map(|f| f.id).collect::<Vec<_>>(), [158, 159, 162], "only which language with whom, frequent words and forms of address stay");
        assert_eq!(field(1).map(|(s, f)| (s.key.as_str(), f.label.get(Lang::Tr))), Some(("C01.01", "Adlar ve doğum")));
        assert_eq!(field_of("C01-002"), Some(1));
        for (_, f) in fields() {
            for q in &f.questions {
                assert_eq!(field_of(q), Some(f.id));
            }
        }
        assert_eq!(field_of("C99-001"), None);
    }

    #[test]
    fn the_preset_specters_open_exactly_the_fields_of_the_spec_table() {
        let label = |id: u16| field(id).map(|(_, f)| f.label.get(Lang::Tr)).unwrap();
        let named = |name: &str| fields().find(|(_, f)| f.label.get(Lang::Tr) == name).map(|(_, f)| f.id).unwrap();
        assert_eq!((preset(Preset::Expert).len(), preset(Preset::Bond).len(), preset(Preset::Probe).len()), (96, 188, 52));
        for p in [Preset::Expert, Preset::Bond, Preset::Probe] {
            assert!(preset(p).iter().all(|&id| field(id).is_some()), "{p:?} names only real fields");
            assert_eq!(preset(p).iter().collect::<HashSet<_>>().len(), preset(p).len());
        }
        let gender = named("Cinsiyet, yönelim ve sınıf");
        assert!(preset(Preset::Bond).contains(&gender) && !preset(Preset::Probe).contains(&gender) && !preset(Preset::Expert).contains(&gender));
        assert!(preset(Preset::Probe).contains(&named("Harcama ve tasarruf")), "the one sensitive field open in Probe");
        assert!(!preset(Preset::Expert).contains(&named("Genel sağlık")) && !preset(Preset::Probe).contains(&named("Genel sağlık")));
        assert!(preset(Preset::Expert).contains(&named("Şu anki iş")) && preset(Preset::Expert).contains(&named("Yurt dışı dönemleri")));
        assert!(!preset(Preset::Bond).contains(&named("Kariyer geçmişi")), "Bond keeps only today's work");
        assert_eq!(label(preset(Preset::Probe)[0]), "Adlar ve doğum");
    }
}
