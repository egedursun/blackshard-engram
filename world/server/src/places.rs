//! The engram's place registry: every place it can be (each house room, each station venue and each part of a
//! venue, the station's roads and the airlock) with one location-qualified name in both languages ("Ev · Bar",
//! "İstasyon · Kafe sokak · Bar"), where each item stands, and where each activity happens. The engram-facing text
//! takes its places from here, so two places never share a name: the live tool's list of what happens where, the
//! place hint, the game tool's list of games, the venue facts and the screen's names (src/protocol/places.json). A
//! place named by a word that fits more than one place resolves by `resolve`: the place the engram is in wins, and
//! otherwise the call is refused with the candidates named.

pub mod lines;

use std::sync::OnceLock;

use crate::layout::{house, Item};
use crate::life;
use crate::protocol::Point;
use crate::text::here::{self, room, SECTIONS};
use crate::text::Lang;

pub use lines::{line, line_at, KIND_LINES, PLACE_LINES};

pub const HOUSE: (&str, &str) = ("Ev", "House");
pub const STATION: (&str, &str) = ("İstasyon", "Station");

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Place {
    /// Unique across the house and the station: `ev.salon`, `istasyon.kafe`, `istasyon.kafe.bar`.
    pub key: String,
    /// The room or venue id the rest of the server uses (here.rs regions, item rooms).
    pub region: &'static str,
    /// The part of a venue (its section id), for a place that is one.
    pub section: Option<&'static str>,
    pub house: bool,
    /// The place's own name, without its location.
    pub name: (&'static str, &'static str),
}

impl Place {
    /// The name with its whole location: "Ev · Spa merkezi", "İstasyon · Galeri · Yansıma havuzu".
    pub fn qualified(&self, lang: Lang) -> String {
        let mut parts = vec![lang.pick(if self.house { HOUSE } else { STATION }).to_string()];
        if self.section.is_some() {
            parts.push(capital(lang.pick(room(self.region).name), lang));
        }
        parts.push(capital(lang.pick(self.name), lang));
        parts.join(" · ")
    }
}

/// A name's first letter in capitals, the Turkish way for Turkish (i → İ).
pub fn capital(s: &str, lang: Lang) -> String {
    let mut c = s.chars();
    match c.next() {
        Some('i') if lang == Lang::Tr => format!("İ{}", c.as_str()),
        Some(f) => format!("{}{}", f.to_uppercase(), c.as_str()),
        None => String::new(),
    }
}

fn build() -> Vec<Place> {
    let mut out = Vec::new();
    // The house's rooms first, in the rooms table's order (the corridor last).
    for r in here::ROOMS.iter().filter(|r| !crate::here::outdoors(r.id)) {
        out.push(Place {
            key: format!("ev.{}", r.id),
            region: r.id,
            section: None,
            house: true,
            name: r.name,
        });
    }
    // Then the station: every venue and its parts, in the layout's order, then its roads and the airlock.
    for v in &house().outdoor.venues {
        let r = room(&v.id);
        out.push(Place {
            key: format!("istasyon.{}", r.id),
            region: r.id,
            section: None,
            house: false,
            name: r.name,
        });
        for s in &v.sections {
            let Some((id, tr, en)) = SECTIONS.iter().find(|(k, _, _)| *k == s.id) else {
                continue;
            };
            out.push(Place {
                key: format!("istasyon.{}.{id}", r.id),
                region: r.id,
                section: Some(id),
                house: false,
                name: (tr, en),
            });
        }
    }
    for id in [here::ROAD, here::AIRLOCK] {
        out.push(Place {
            key: format!("istasyon.{id}"),
            region: id,
            section: None,
            house: false,
            name: room(id).name,
        });
    }
    out
}

/// Every place, house rooms first, then the station's venues with their parts, its roads and the airlock.
pub fn all() -> &'static [Place] {
    static ALL: OnceLock<Vec<Place>> = OnceLock::new();
    ALL.get_or_init(build)
}

pub fn by_key(key: &str) -> Option<&'static Place> {
    all().iter().find(|p| p.key == key)
}

fn place_at(region: &str, p: [f64; 2]) -> Option<&'static Place> {
    let venue = house().outdoor.venues.iter().find(|v| v.id == region);
    if let Some(v) = venue {
        let part = v
            .sections
            .iter()
            .find(|s| p[0] >= s.rect[0] && p[0] <= s.rect[2] && p[1] >= s.rect[1] && p[1] <= s.rect[3]);
        if let Some(s) = part {
            if let Some(found) = all().iter().find(|q| q.region == v.id.as_str() && q.section == Some(s.id.as_str())) {
                return Some(found);
            }
        }
        return all().iter().find(|q| q.region == v.id.as_str() && q.section.is_none());
    }
    all().iter().find(|q| q.region == region && q.section.is_none())
}

/// Where an item stands: its room in the house, or the part of the venue (or the venue) it stands in.
pub fn of_item(item: &Item) -> Option<&'static Place> {
    place_at(&item.room, item.stand)
}

/// Where a point is: the room, the venue's part or venue, the road or the airlock.
pub fn of_point(p: Point) -> Option<&'static Place> {
    place_at(crate::here::region(p), [p.x, p.y])
}

/// An item's name with its whole location: "İstasyon · Kafe sokak · Bar · bar taburesi".
pub fn item_qualified(item: &Item, lang: Lang) -> String {
    let name = here::item_name(&item.item).map(|n| lang.pick(n)).unwrap_or(item.item.as_str());
    match of_item(item) {
        Some(p) => format!("{} · {name}", p.qualified(lang)),
        None => name.to_string(),
    }
}

/// What a `place` value names, with its whole location: an item at each place it stands ("İstasyon · Kafe sokak · Bar
/// · bar taburesi"), or a room or venue ("Ev · Bar").
pub fn value_name(value: &str, lang: Lang) -> String {
    let copies = life::copies(value);
    if let (false, Some(name)) = (copies.is_empty(), here::item_name(value)) {
        let mut at: Vec<String> = Vec::new();
        for c in copies {
            if let Some(p) = of_item(c) {
                let q = format!("{} · {}", p.qualified(lang), lang.pick(name));
                if !at.contains(&q) {
                    at.push(q);
                }
            }
        }
        return at.join(" / ");
    }
    match all().iter().find(|p| p.region == value && p.section.is_none()) {
        Some(p) => p.qualified(lang),
        None => value.to_string(),
    }
}

/// How a word that names things in more than one place is taken (the collision audit in places/tests.rs makes every
/// such word have one): `HereFirst`, the place the engram is in wins and otherwise every place it fits is named back;
/// `Generic`, a word for a kind of thing found in many places (a table, a shelf), which narrows only with other words
/// and is taken the same way when it is given alone.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rule {
    HereFirst,
    Generic,
}

/// Every word, in either language, that names places or items in more than one place, with how it is taken.
pub const RESOLVE: &[(&str, Rule)] = &[
    ("köşesi", Rule::Generic),
    ("istasyon", Rule::Generic),
    ("station", Rule::Generic),
    ("house", Rule::Generic),
    ("book", Rule::HereFirst),
    ("gitar", Rule::HereFirst),
    ("guitar", Rule::HereFirst),
    ("iskelesi", Rule::HereFirst),
    ("kitap", Rule::HereFirst),
    ("lounger", Rule::HereFirst),
    ("place", Rule::Generic),
    ("soyunma", Rule::HereFirst),
    ("spot", Rule::Generic),
    ("swimming", Rule::HereFirst),
    ("yeri", Rule::Generic),
    ("yüzme", Rule::HereFirst),
    ("şezlong", Rule::HereFirst),
    ("büfesi", Rule::HereFirst),
    ("changing", Rule::HereFirst),
    ("buffet", Rule::HereFirst),
    ("alanı", Rule::Generic),
    ("armchair", Rule::Generic),
    ("atölye", Rule::HereFirst),
    ("bahçe", Rule::HereFirst),
    ("bank", Rule::HereFirst),
    ("bankı", Rule::HereFirst),
    ("bar", Rule::HereFirst),
    ("barı", Rule::HereFirst),
    ("bed", Rule::Generic),
    ("bench", Rule::HereFirst),
    ("board", Rule::Generic),
    ("buhar", Rule::HereFirst),
    ("buzdolabı", Rule::Generic),
    ("cabin", Rule::Generic),
    ("cabinet", Rule::Generic),
    ("chair", Rule::Generic),
    ("console", Rule::HereFirst),
    ("corner", Rule::Generic),
    ("counter", Rule::Generic),
    ("dining", Rule::Generic),
    ("dolabı", Rule::Generic),
    ("duvarı", Rule::HereFirst),
    ("fridge", Rule::Generic),
    ("gallery", Rule::HereFirst),
    ("garden", Rule::HereFirst),
    ("havuzu", Rule::HereFirst),
    ("heykel", Rule::HereFirst),
    ("kabini", Rule::Generic),
    ("kiler", Rule::Generic),
    ("koltuk", Rule::Generic),
    ("koltuğu", Rule::Generic),
    ("konsolu", Rule::HereFirst),
    ("koşu", Rule::HereFirst),
    ("kum", Rule::HereFirst),
    ("kutusu", Rule::Generic),
    ("lane", Rule::HereFirst),
    ("light", Rule::Generic),
    ("machine", Rule::Generic),
    ("makinesi", Rule::Generic),
    ("masa", Rule::Generic),
    ("masası", Rule::Generic),
    ("mat", Rule::HereFirst),
    ("model", Rule::Generic),
    ("music", Rule::HereFirst),
    ("mutfak", Rule::HereFirst),
    ("müzik", Rule::HereFirst),
    ("ocağı", Rule::HereFirst),
    ("odası", Rule::Generic),
    ("panel", Rule::Generic),
    ("panosu", Rule::Generic),
    ("pantry", Rule::Generic),
    ("pool", Rule::HereFirst),
    ("pull", Rule::Generic),
    ("rack", Rule::HereFirst),
    ("rafı", Rule::HereFirst),
    ("robot", Rule::HereFirst),
    ("room", Rule::Generic),
    ("salonu", Rule::HereFirst),
    ("sculpture", Rule::HereFirst),
    ("seat", Rule::HereFirst),
    ("sehpası", Rule::Generic),
    ("shelf", Rule::HereFirst),
    ("sink", Rule::Generic),
    ("station", Rule::HereFirst),
    ("steam", Rule::HereFirst),
    ("stove", Rule::HereFirst),
    ("studio", Rule::HereFirst),
    ("synthesizer", Rule::Generic),
    ("table", Rule::Generic),
    ("tezgahı", Rule::Generic),
    ("tezgâhı", Rule::Generic),
    ("toilet", Rule::HereFirst),
    ("tuvalet", Rule::HereFirst),
    ("wall", Rule::HereFirst),
    ("water", Rule::HereFirst),
    ("yemek", Rule::Generic),
    ("yolu", Rule::HereFirst),
    ("yuvası", Rule::Generic),
    ("çizim", Rule::HereFirst),
    ("çöp", Rule::Generic),
];

/// The words a place or an item's place is known by, for the collision audit: its own name's words in both languages.
pub fn name_words(name: (&str, &str)) -> Vec<String> {
    let mut out = words_of(name.0);
    out.extend(words_of(name.1));
    out.retain(|w| w.chars().count() >= 3 && !STOP.contains(&w.as_str()));
    out.sort();
    out.dedup();
    out
}

/// Words that name nothing by themselves.
const STOP: [&str; 12] = ["the", "and", "with", "for", "its", "bir", "ile", "olan", "who", "from", "into", "one"];

/// Every word naming more than one place: the word and the keys of the places its places and items stand in.
pub fn collisions() -> Vec<(String, Vec<String>)> {
    let mut by: std::collections::BTreeMap<String, std::collections::BTreeSet<String>> = Default::default();
    for p in all() {
        // A place goes by its own name and by its whole location's first word: "İstasyon" names every station place,
        // which the life support's gauges no longer share ("Yaşam destek").
        let root = if p.house { HOUSE } else { STATION };
        for w in name_words(p.name).into_iter().chain(name_words(root)) {
            by.entry(w).or_default().insert(p.key.clone());
        }
    }
    let h = house();
    for item in h.raw.items.iter().chain(h.outdoor.items.iter()) {
        let (Some(name), Some(p)) = (here::item_name(&item.item), of_item(item)) else {
            continue;
        };
        for w in name_words(name) {
            by.entry(w).or_default().insert(p.key.clone());
        }
    }
    // A venue's part is in its venue: a word naming only a venue and its own parts names one place.
    let top = |k: &str| k.splitn(3, '.').take(2).collect::<Vec<_>>().join(".");
    by.into_iter()
        .filter(|(_, keys)| keys.iter().map(|k| top(k)).collect::<std::collections::BTreeSet<_>>().len() > 1)
        .map(|(w, keys)| (w, keys.into_iter().collect()))
        .collect()
}

/// Kind ids the id audit (places/tests.rs) would question, each with why it reads right: an id that holds another
/// kind's id does the same thing elsewhere or names a different thing, and an id that holds a making word while the
/// body only looks, listens or sits names the object it is done to, and its line in the tool text says what is done.
pub const ID_JUSTIFIED: &[(&str, &str)] = &[
    ("park_bench", "the same act as bench, sitting on a bench, on the park's benches"),
    ("park_yoga", "the same act as yoga, on a mat from the park's rack"),
    ("park_meditation", "the same act as meditation, on a mat in the park"),
    ("park_listen_music", "the same act as listen_music, on headphones in the park"),
    (
        "galeri_view_sculpture",
        "the same act as view_sculpture, walking round a sculpture to look at it, in the sculpture garden",
    ),
    ("galeri_sit_bench", "sitting on a bench, as bench is, in the gallery hall facing the works"),
    (
        "galeri_sit_pool",
        "pool here is the reflection pool sat beside, as its verb says, not the pool table",
    ),
    ("dance_practice", "dance drilled at the barre and the mirror: the same studio, a set practice"),
    ("turkish_coffee", "a coffee made on hot sand: the coffee of coffee, another way"),
    ("water_plants", "watering the greenhouse plants; plants waters the living room's plant wall"),
    ("ice_cream", "an ice cream eaten; cream is a face cream put on"),
    ("pool_game", "the staged game of pool against a robot or the owner"),
    ("darts_game", "the staged game of darts against a robot or the owner"),
    ("go_game", "the staged game of Go against a robot or the owner"),
    ("kamp_guitar", "the same act as guitar, playing the guitar, by the camp's fire"),
];

/// A place value or word, resolved for an activity.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Resolved {
    One(&'static str),
    Many(Vec<&'static str>),
    None,
}

/// A word in lower case, the Turkish way (İ → i, I → ı).
pub fn lower(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'İ' => "i".to_string(),
            'I' => "ı".to_string(),
            c => c.to_lowercase().to_string(),
        })
        .collect()
}

fn words_of(s: &str) -> Vec<String> {
    lower(s)
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_string)
        .collect()
}

/// Every word a place value goes by: its id, its item or room name and its whole location, in both languages.
pub fn aliases(value: &str) -> Vec<String> {
    let mut out = words_of(value);
    for lang in [Lang::Tr, Lang::En] {
        out.extend(words_of(&value_name(value, lang)));
    }
    out.sort();
    out.dedup();
    out
}

/// How the live tool offers a place value: a room or venue by its registry key ("ev.bar", "istasyon.kafe"), which no
/// two places share, an item by its id.
pub fn offer(value: &str) -> String {
    if !life::copies(value).is_empty() {
        return value.to_string();
    }
    all()
        .iter()
        .find(|p| p.region == value && p.section.is_none())
        .map(|p| p.key.clone())
        .unwrap_or_else(|| value.to_string())
}

/// The places a value stands at (a room or venue value, or every place an item value has a copy).
pub fn value_places(value: &str) -> Vec<&'static Place> {
    let copies = life::copies(value);
    if !copies.is_empty() {
        return all().iter().filter(|p| copies.iter().any(|c| of_item(c) == Some(*p))).collect();
    }
    all().iter().filter(|p| p.region == value).collect()
}

/// Resolves what a live call gives as an activity's place: one of its place values, or words naming one (every word
/// must be one the place goes by). Words that fit more than one place go to the one the engram is in (its room, or
/// its venue or venue part); otherwise they stay ambiguous, and the call says which places they fit. Nothing falls to
/// the house, or to any place, by default.
pub fn resolve(kind: &str, given: &str, at: Option<&'static Place>) -> Resolved {
    let values = life::places(kind);
    // A value as offered is itself (a room or venue by its key), and so is a value that is no word naming more than
    // one place; a value that is such a word (the house's room "bar", also the café street's bar) is taken as it.
    if let Some(v) = values
        .iter()
        .find(|v| offer(v) == given || (**v == given && !RESOLVE.iter().any(|(w, _)| w == *v)))
    {
        return Resolved::One(v);
    }
    let asked = words_of(given);
    if asked.is_empty() {
        return Resolved::None;
    }
    // A word fits an alias it is, or (four letters or more) the start of one: "bank" fits "bankı".
    // A Turkish word's last consonant softens before an ending ("ocak" → "ocağı", "kitap" → "kitabı").
    let soft = |w: &str| -> String {
        let mut c: Vec<char> = w.chars().collect();
        if let Some(last) = c.last_mut() {
            *last = match *last {
                'k' => 'ğ',
                'p' => 'b',
                't' => 'd',
                'ç' => 'c',
                x => x,
            };
        }
        c.into_iter().collect()
    };
    let fit = |w: &String, a: &String| a == w || (w.chars().count() >= 4 && (a.starts_with(w.as_str()) || a.starts_with(&soft(w))));
    let fits: Vec<&'static str> = values
        .into_iter()
        .filter(|v| {
            let a = aliases(v);
            asked.iter().all(|w| a.iter().any(|x| fit(w, x)))
        })
        .collect();
    match fits.len() {
        0 => Resolved::None,
        1 => Resolved::One(fits[0]),
        _ if fits.windows(2).all(|w| value_places(w[0]) == value_places(w[1])) => {
            // All in one place: the room or venue itself, else the first of what stands there.
            let region = value_places(fits[0]).first().map(|p| p.region);
            Resolved::One(fits.iter().copied().find(|v| Some(*v) == region).unwrap_or(fits[0]))
        }
        _ => {
            let here: Vec<&'static str> = match at {
                Some(at) => fits
                    .iter()
                    .copied()
                    .filter(|v| {
                        value_places(v)
                            .iter()
                            .any(|p| p.region == at.region && (at.section.is_none() || p.section.is_none() || p.section == at.section))
                    })
                    .collect(),
                None => Vec::new(),
            };
            // In one place, the room or venue itself is the place meant; else the first of what stands there.
            let same = here.windows(2).all(|w| value_places(w[0]) == value_places(w[1]));
            match (here.len(), at) {
                (1, _) => Resolved::One(here[0]),
                (n, Some(at)) if n > 1 && here.contains(&at.region) => Resolved::One(at.region),
                (n, _) if n > 1 && same => Resolved::One(here[0]),
                _ => Resolved::Many(fits),
            }
        }
    }
}

const AMBIGUOUS: (&str, &str) = (
    "\"{word}\" {kind} için birden çok yere uyuyor: {places}.",
    "\"{word}\" fits more than one place for {kind}: {places}.",
);

/// The refusal for a live call whose place words fit more than one place: each such word, and every place it fits,
/// by its value and its whole location.
pub fn ambiguity(args: &serde_json::Value, at: Option<&'static Place>, lang: Lang) -> String {
    let list = args.get("activities").and_then(serde_json::Value::as_array).cloned().unwrap_or_default();
    let mut out = Vec::new();
    for item in &list {
        let (Some(kind), Some(word)) = (
            item.get("type").and_then(serde_json::Value::as_str),
            item.get(crate::rules::PLACE_KEY).and_then(serde_json::Value::as_str),
        ) else {
            continue;
        };
        let kind = life::renamed(kind).unwrap_or(kind);
        if let Resolved::Many(fits) = resolve(kind, word, at) {
            let places: Vec<String> = fits.iter().map(|v| format!("{} ({})", offer(v), value_name(v, lang))).collect();
            out.push(
                lang.pick(AMBIGUOUS)
                    .replace("{word}", word)
                    .replace("{kind}", kind)
                    .replace("{places}", &places.join(", ")),
            );
        }
    }
    out.join(" ")
}

/// The activities the live tool takes, in the kinds table's order (the staged games are the game tool's).
pub fn askable() -> impl Iterator<Item = life::Kind> {
    life::kinds().filter(|k| !life::is_staged(k.name))
}

/// The places an activity happens at, in the registry's order.
pub fn kind_places(kind: &str) -> Vec<&'static Place> {
    let mut spots = life::spots_of(kind, None);
    // Working out happens wherever one of its exercises has its equipment.
    if kind == life::EXERCISE {
        spots = life::EXERCISES.iter().flat_map(|(v, _)| life::spots_of(kind, Some(v))).collect();
    }
    all().iter().filter(|p| spots.iter().any(|s| of_item(s) == Some(*p))).collect()
}

const HEADING: (&str, &str) = (
    "Ne nerede yapılır, yere göre; birden çok yerin altında duran bir etkinlik her birinde olur ve place ile biri seçilir:",
    "What happens where, by place; an activity under more than one place happens at each, and place picks one:",
);
const ANYWHERE: (&str, &str) = ("Belli bir yeri olmayanlar", "With no one place");

/// The live tool's list of what happens where: every place with its activities, each with what the body does there.
pub fn activities(lang: Lang) -> String {
    let kinds: Vec<life::Kind> = askable().collect();
    let placed: Vec<(&'static str, Vec<&'static Place>)> = kinds.iter().map(|k| (k.name, kind_places(k.name))).collect();
    let said_at = |k: &str, at: &str| match line_at(k, at) {
        Some(l) => format!("{k} — {}", lang.pick(l)),
        None => k.to_string(),
    };
    let said = |k: &str| said_at(k, "");
    let mut parts = vec![lang.pick(HEADING).to_string()];
    for p in all() {
        let here: Vec<String> = placed.iter().filter(|(_, ps)| ps.contains(&p)).map(|(k, _)| said_at(k, &p.key)).collect();
        if !here.is_empty() {
            parts.push(format!("{}: {}.", p.qualified(lang), here.join("; ")));
        }
    }
    let nowhere: Vec<String> = placed.iter().filter(|(_, ps)| ps.is_empty()).map(|(k, _)| said(k)).collect();
    if !nowhere.is_empty() {
        parts.push(format!("{}: {}.", lang.pick(ANYWHERE), nowhere.join("; ")));
    }
    parts.join("\n")
}

/// The ids of the activities that meet a need, and of those just for pleasure, as the live tool lists them.
pub fn groups() -> (Vec<&'static str>, Vec<&'static str>) {
    let needs = askable().filter(|k| matches!(k.class, life::Class::Need(_))).map(|k| k.name).collect();
    let pleasure = askable().filter(|k| matches!(k.class, life::Class::Leisure)).map(|k| k.name).collect();
    (needs, pleasure)
}

#[derive(serde::Serialize)]
struct Named {
    tr: String,
    en: String,
}

#[derive(serde::Serialize)]
struct PlaceRow {
    key: String,
    region: &'static str,
    section: Option<&'static str>,
    house: bool,
    name: Named,
    qualified: Named,
}

#[derive(serde::Serialize)]
struct PlaceTable {
    places: Vec<PlaceRow>,
}

/// Writes src/protocol/places.json (every place with its own and its whole-location names) and
/// src/protocol/item-names.json (every item's name, a line "id|tr|en" each), which the screen's names (src/names.ts) take instead
/// of keeping copies of their own; the item names alone load with the screen, the places when a panel asks.
pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let named = |p: (&str, &str)| Named {
        tr: p.0.to_string(),
        en: p.1.to_string(),
    };
    let places = all()
        .iter()
        .map(|p| PlaceRow {
            key: p.key.clone(),
            region: p.region,
            section: p.section,
            house: p.house,
            name: named(p.name),
            qualified: Named {
                tr: p.qualified(Lang::Tr),
                en: p.qualified(Lang::En),
            },
        })
        .collect();
    let text = serde_json::to_string_pretty(&PlaceTable { places }).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("places.json"), format!("{text}\n")).map_err(|e| e.to_string())?;
    // One line per item, "id|tr|en", in one string: the smallest form the screen can load at startup.
    let mut rows: Vec<String> = here::ITEMS.iter().map(|(k, tr, en)| format!("{k}|{tr}|{en}")).collect();
    rows.sort();
    let text = serde_json::to_string(&rows.join("\n")).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("item-names.json"), format!("{text}\n")).map_err(|e| e.to_string())
}

/// The live tool's description: its rules, with the two groups of activities filled in from the kinds table, then the
/// list of what happens where.
pub fn live_description(lang: Lang) -> String {
    let (needs, pleasure) = groups();
    let rules = lang
        .pick(crate::text::words(crate::text::Code::LiveDescription))
        .replace("{needs}", &needs.join(", "))
        .replace("{pleasures}", &pleasure.join(", "));
    format!("{rules}\n\n{}", activities(lang))
}

#[cfg(test)]
mod tests;
