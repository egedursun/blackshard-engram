use std::sync::OnceLock;

use crate::layout::{house, point, Door, Item, Rect};
use crate::life::{offered, NoteLines, EXERCISE, EXERCISES, LEISURE, LIFE, NAP};
use crate::path::distance;
use crate::protocol::{CalendarView, Point};
use crate::rules::chores::CHORE_ITEMS;
use crate::rules::{Rules, DOOR_PROBE_MM, HERE_ROBOTS_LISTED, NAP_SEATS, PLASMA_CORE};
use crate::text::here::{doing, drunk_words, here_words, item_name, room, section_name, HereWords, AIRLOCK, CORRIDOR, OUTDOOR, ROAD, ROOMS};
use crate::text::{fill, Lang};
use crate::wardrobe::{describe, has_facial_hair, Look};

#[derive(Clone, Debug, PartialEq)]
pub enum Doing {
    Standing,
    Walking {
        to: Option<Point>,
    },
    Life(&'static str),
    Dancing(&'static str, Option<&'static str>, usize),
    Eating(&'static str),
    Cooking(&'static str, bool),
    Drinking(&'static str, &'static str),
    Kafe(&'static str, &'static str, &'static str),
    Park(&'static str, &'static str),
    /// Music on, with its track and where it plays (the player, the record player or the jukebox).
    Music(&'static str, &'static str),
    /// A gallery pastime and what it looks at (galeri.rs `object_line`): a work's or sculpture's copy, or a drawing.
    Galeri(&'static str, Option<&'static str>),
    Plaj(&'static str, &'static str),
    // A camp act the camp serves (kamp.rs served): the kind and its variant ("" for none).
    Kamp(&'static str, &'static str),
    /// The engram on its tablet outside the house (TABLET.md): a board game with the person (its kind, while the board
    /// is up), or a job's tools; what it was doing is held where it sits or lies, or parked until the tablet is away.
    Tablet(Option<crate::minigames::GameKind>),
    Sitting,
    Using,
    Cryo,
}

#[derive(Clone, Debug, PartialEq)]
pub enum RobotDoing {
    Walking,
    Working(&'static str),
    Waiting,
    Approval,
    Standing,
    Playing(&'static str),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Robot {
    pub title: Option<String>,
    pub at: Point,
    pub doing: RobotDoing,
    pub bay: Option<usize>,
    pub job: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Opponent {
    pub bay: usize,
    pub item: &'static str,
    pub seated: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MopDoing {
    Docked,
    Going,
    Scanning,
    Mopping,
    Yielding,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MopSeen {
    pub robot: usize,
    pub at: Point,
    pub doing: MopDoing,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Fleet {
    pub bays: usize,
    pub idle: usize,
    pub opponent: Option<Opponent>,
    pub mops: Vec<MopSeen>,
    pub drones: Vec<crate::body::drones::DroneSeen>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Waiting {
    pub since: Option<i64>,
    pub queue: Vec<(&'static str, Option<&'static str>)>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Showing {
    pub show: crate::cinema::Screening,
    pub row: Option<usize>,
    pub beside: Option<usize>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Singing {
    pub sung: crate::karaoke::Sung,
    pub listeners: usize,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Seen {
    pub at: Point,
    pub doing: Doing,
    pub item: Option<&'static str>,
    pub robots: Vec<Robot>,
    pub drunk: u64,
    pub books: Vec<crate::books::Shelved>,
    pub works: crate::hobby::Works,
    pub garden: crate::greenhouse::Garden,
    pub garden_at: i64,
    pub screenings: Vec<crate::cinema::Watched>,
    pub showing: Option<Showing>,
    pub singing: Option<Singing>,
    pub chores: Vec<crate::chores::Due>,
    /// The chores robots took over on their own lately (`chores::taken`).
    pub taken: Vec<crate::chores::Taken>,
    pub fleet: Fleet,
    pub waiting: Waiting,
}

pub fn region(p: Point) -> &'static str {
    let rooms = &house().raw.rooms;
    let mut names: Vec<&'static String> = rooms.keys().collect();
    names.sort();
    names
        .into_iter()
        .find(|n| {
            let r = &rooms[*n];
            p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h
        })
        .map(|n| n.as_str())
        .or_else(|| outdoor_region(p))
        .unwrap_or(CORRIDOR)
}

fn outdoor_region(p: Point) -> Option<&'static str> {
    let h = house();
    if let Some(v) = h.venue_at(p) {
        return Some(v.id.as_str());
    }
    if h.in_airlock(p) {
        return Some(AIRLOCK);
    }
    h.on_station(p).then_some(ROAD)
}

/// Whether a place id is part of the station outside the house: a venue, a road or the airlock.
pub fn outdoors(place: &str) -> bool {
    OUTDOOR.contains(&place)
}

/// Whether a point is outside the house for its tools: past the airlock's outer door, on a station road or in a venue.
/// The airlock itself (its bridge and both doors) counts as home (TABLET.md).
pub fn outside(p: Point) -> bool {
    let h = house();
    (h.venue_at(p).is_some() || h.on_station(p)) && !h.in_airlock(p)
}

/// The walk from a point in the station back to the house, through the airlock, in metres.
pub fn way_home(p: Point) -> Option<f64> {
    let h = house();
    h.grid.route(p, h.home_door()).map(|path| crate::path::length(&path))
}

fn outdoor_lines(seen: &Seen, lang: Lang) -> Vec<String> {
    let here = region(seen.at);
    if !outdoors(here) {
        return Vec::new();
    }
    let mut out = Vec::new();
    if let Some(v) = house().venue_at(seen.at) {
        // The venue and its parts by their whole location (places.rs), so no house room shares their names.
        let venue = crate::places::all().iter().find(|p| p.region == v.id.as_str() && p.section.is_none());
        let name_q = venue.map(|p| p.qualified(lang)).unwrap_or_else(|| lang.pick(room(&v.id).name).to_string());
        let name = name_q.as_str();
        let part_name = |id: &str| -> String {
            crate::places::all()
                .iter()
                .find(|p| p.region == v.id.as_str() && p.section == Some(id))
                .map(|p| lang.pick(p.name).to_string())
                .or_else(|| section_name(id).map(|n| lang.pick(n).to_string()))
                .unwrap_or_else(|| id.to_string())
        };
        if v.pending {
            out.push(fill(w(lang, HereWords::VenueSoon), &[("venue", name)]));
        } else if v.sections.is_empty() {
            out.push(fill(w(lang, HereWords::VenueOpen), &[("venue", name)]));
        } else {
            let parts: Vec<String> = v
                .sections
                .iter()
                .map(|s| {
                    let part = part_name(&s.id);
                    if s.pending {
                        fill(w(lang, HereWords::PartSoon), &[("part", &part)])
                    } else {
                        part
                    }
                })
                .collect();
            out.push(fill(w(lang, HereWords::VenueParts), &[("venue", name), ("parts", &parts.join(", "))]));
            let inside = v
                .sections
                .iter()
                .find(|s| !s.pending && seen.at.x >= s.rect[0] && seen.at.x <= s.rect[2] && seen.at.y >= s.rect[1] && seen.at.y <= s.rect[3]);
            let inside_q = inside.and_then(|s| {
                crate::places::all()
                    .iter()
                    .find(|p| p.region == v.id.as_str() && p.section == Some(s.id.as_str()))
            });
            if let Some(part) = inside_q.map(|p| p.qualified(lang)) {
                out.push(fill(w(lang, HereWords::InPart), &[("part", &part)]));
            }
        }
    }
    // Outside (past the airlock's outer door) the tools are used on the tablet: named with the place's whole location.
    if outside(seen.at) {
        let place = crate::places::of_point(seen.at).map(|p| p.qualified(lang)).unwrap_or_default();
        out.push(fill(w(lang, HereWords::Tablet), &[("place", &place)]));
    }
    if let Some(metres) = way_home(seen.at) {
        out.push(fill(w(lang, HereWords::WayHome), &[("metres", &format!("{}", metres.round() as i64))]));
    }
    out
}

pub fn to_rect(p: Point, r: Rect) -> f64 {
    let dx = (r[0] - p.x).max(0.0).max(p.x - r[2]);
    let dy = (r[1] - p.y).max(0.0).max(p.y - r[3]);
    dx.hypot(dy)
}

pub fn item_at(p: Point) -> Option<&'static Item> {
    let close = |s: [f64; 2]| distance(p, point(s)) < 0.05;
    house().all_items().find(|i| close(i.stand) || i.alt.as_ref().is_some_and(|a| close(a.stand)))
}

pub fn around(at: Point, rules: &Rules) -> Vec<(&'static Item, f64)> {
    let here = region(at);
    let reach = rules.here_near_mm as f64 / 1000.0;
    let mut found: Vec<(&'static Item, f64)> = house()
        .all_items()
        .filter(|i| i.room == here)
        .map(|i| (i, to_rect(at, i.rect)))
        .filter(|(_, d)| here != CORRIDOR || *d <= reach)
        .collect();
    found.sort_by(|a, b| a.1.total_cmp(&b.1).then_with(|| a.0.id.cmp(&b.0.id)));
    found
}

pub fn live_names(kind: &str, bearded: bool) -> Vec<String> {
    let mut out: Vec<String> = LIFE.iter().filter(|(_, _, item, _)| *item == kind).map(|(n, _, _, _)| n.to_string()).collect();
    out.extend(EXERCISES.iter().filter(|(_, item)| *item == kind).map(|(v, _)| format!("{EXERCISE} {v}")));
    out.extend(
        LEISURE
            .iter()
            .filter(|(n, item)| *item == kind && offered(n, bearded))
            .map(|(n, _)| n.to_string()),
    );
    out.extend(CHORE_ITEMS.iter().filter(|(_, item)| *item == kind).map(|(n, _)| n.to_string()));
    for c in crate::choices::CHOICES.iter().filter(|c| c.kind != EXERCISE) {
        if !out.iter().any(|n| n == c.kind)
            && (c.ids)()
                .into_iter()
                .any(|id| crate::greenhouse::produce_plant(id).is_none() && (c.item)(id) == Some(kind))
        {
            out.push(c.kind.to_string());
        }
    }
    if NAP_SEATS.contains(&kind) {
        out.push(NAP.to_string());
    }
    if crate::rules::books::SPOTS.contains(&kind) && !out.iter().any(|n| n == crate::life::READ) {
        out.push(crate::life::READ.to_string());
    }
    // A station venue's piece is used by every kind it serves there: its seat, its stops (the camp's cooler, grill and
    // stove), as each kind's copies and stops say.
    let copies = crate::life::copies(kind);
    if !copies.is_empty() && copies.iter().all(|c| outdoors(&c.room)) {
        for k in crate::places::askable() {
            if out.iter().any(|n| n == k.name) {
                continue;
            }
            let variants = crate::life::variants(k.name);
            let uses = variants.iter().any(|v| {
                crate::life::spots_of(k.name, *v)
                    .iter()
                    .any(|c| c.item == kind || crate::kamp::stop_items(k.name, *v, c).is_some_and(|l| l.iter().any(|s| s.item == kind)))
            });
            if uses {
                out.push(k.name.to_string());
            }
        }
    }
    out
}

fn w(lang: Lang, words: HereWords) -> &'static str {
    lang.pick(here_words(words))
}

fn name_of(kind: &str, lang: Lang) -> String {
    item_name(kind).map(|n| lang.pick(n).to_string()).unwrap_or_else(|| kind.to_string())
}

fn item_kind(id: &str) -> Option<&'static str> {
    house().item(id).map(|i| i.item.as_str())
}

fn listed(found: &[(&'static Item, f64)], lang: Lang, most: usize, bearded: bool) -> String {
    let mut kinds: Vec<(&'static str, usize)> = Vec::new();
    for (item, _) in found {
        match kinds.iter_mut().find(|(k, _)| *k == item.item.as_str()) {
            Some((_, n)) => *n += 1,
            None => kinds.push((item.item.as_str(), 1)),
        }
    }
    kinds
        .into_iter()
        .take(most)
        .map(|(kind, count)| {
            let name = name_of(kind, lang);
            let name = if count > 1 {
                fill(w(lang, HereWords::Many), &[("item", &name), ("count", &count.to_string())])
            } else {
                name
            };
            with_live(name, kind, lang, bearded)
        })
        .collect::<Vec<_>>()
        .join(", ")
}

fn on_map(kind: &str, lang: Lang, bearded: bool) -> String {
    let name = name_of(kind, lang);
    let live = live_names(kind, bearded);
    if live.is_empty() {
        name
    } else {
        fill(w(lang, HereWords::MapLive), &[("item", &name), ("names", &live.join(", "))])
    }
}

fn with_live(name: String, kind: &str, lang: Lang, bearded: bool) -> String {
    let live = live_names(kind, bearded);
    if live.is_empty() {
        name
    } else {
        fill(w(lang, HereWords::Live), &[("item", &name), ("names", &live.join(", "))])
    }
}

pub fn usable(kind: &str) -> bool {
    !live_names(kind, true).is_empty()
        || crate::tools::ITEM_TOOLS.iter().any(|(k, _)| *k == kind)
        || [crate::tools::TYPEWRITER, crate::tools::WHITEBOARD, PLASMA_CORE].contains(&kind)
}

pub fn house_map() -> Vec<(&'static str, Vec<&'static str>)> {
    let items = &house().raw.items;
    ROOMS
        .iter()
        .filter(|r| r.id == CORRIDOR || house().raw.rooms.contains_key(r.id))
        .map(|r| {
            let mut kinds: Vec<&'static str> = Vec::new();
            for item in items.iter().filter(|i| i.room == r.id && usable(&i.item)) {
                if !kinds.contains(&item.item.as_str()) {
                    kinds.push(item.item.as_str());
                }
            }
            (r.id, kinds)
        })
        .collect()
}

fn map_line(lang: Lang, bearded: bool) -> String {
    let rooms: Vec<String> = house_map()
        .into_iter()
        .map(|(id, kinds)| {
            let name = lang.pick(room(id).name);
            if kinds.is_empty() {
                return name.to_string();
            }
            let items: Vec<String> = kinds.iter().map(|k| on_map(k, lang, bearded)).collect();
            fill(w(lang, HereWords::MapRoom), &[("room", name), ("items", &items.join(", "))])
        })
        .collect();
    fill(w(lang, HereWords::HouseMap), &[("rooms", &rooms.join("; "))])
}

pub fn map_text(lang: Lang, bearded: bool) -> &'static str {
    static MAP: OnceLock<[(String, String); 2]> = OnceLock::new();
    let maps = MAP.get_or_init(|| [false, true].map(|b| (map_line(Lang::Tr, b), map_line(Lang::En, b))));
    let (tr, en) = &maps[usize::from(bearded)];
    lang.pick((tr.as_str(), en.as_str()))
}

fn beyond(door: &Door) -> Option<&'static str> {
    let r = house().raw.rooms.get(&door.room)?;
    let reach = DOOR_PROBE_MM as f64 / 1000.0;
    let along = (door.a + door.b) / 2.0;
    let p = match door.side.as_str() {
        "üst" => Point { x: along, y: r.y - reach },
        "alt" => Point {
            x: along,
            y: r.y + r.h + reach,
        },
        "sol" => Point { x: r.x - reach, y: along },
        "sağ" => Point {
            x: r.x + r.w + reach,
            y: along,
        },
        _ => return None,
    };
    Some(region(p))
}

pub fn neighbours(place: &str) -> Vec<&'static str> {
    static PAIRS: OnceLock<Vec<(&'static str, &'static str)>> = OnceLock::new();
    let pairs = PAIRS.get_or_init(|| {
        house()
            .raw
            .doors
            .iter()
            .filter_map(|d| beyond(d).map(|other| (d.room.as_str(), other)))
            .filter(|(a, b)| a != b)
            .collect()
    });
    ROOMS
        .iter()
        .map(|r| r.id)
        .filter(|id| *id != place && pairs.iter().any(|(a, b)| (*a == place && b == id) || (a == id && *b == place)))
        .collect()
}

fn queue_line(seen: &Seen, lang: Lang) -> Option<String> {
    let noun = |(kind, variant): (&'static str, Option<&'static str>)| match crate::text::here::queued_name(kind) {
        Some(named) => Some(lang.pick(named).to_string()),
        None => crate::life::noun_of(kind, variant).map(|(tr, en)| lang.pick((&tr, &en)).to_string()),
    };
    let queue: Vec<String> = seen.waiting.queue.iter().copied().filter_map(noun).collect();
    if queue.is_empty() {
        return None;
    }
    let joined = queue.join(lang.pick((", sonra ", ", ")));
    Some(fill(w(lang, HereWords::Queue), &[("queue", &joined)]))
}

fn clock(ms: i64, when: &CalendarView) -> String {
    let minutes = (ms.div_euclid(60_000) + when.offset_minutes as i64).rem_euclid(24 * 60);
    format!("{:02}:{:02}", minutes / 60, minutes % 60)
}

fn summary_line(seen: &Seen, when: &CalendarView, lang: Lang) -> String {
    let doing = doing_line(seen, lang);
    let since = seen.waiting.since.map(|t| fill(w(lang, HereWords::Since), &[("time", &clock(t, when))]));
    let queue = queue_line(seen, lang);
    if since.is_none() && queue.is_none() {
        return doing;
    }
    let mut out = doing.trim_end_matches('.').to_string();
    if let Some(since) = since {
        out.push(' ');
        out.push_str(&since);
    }
    if let Some(queue) = queue {
        out.push_str(" · ");
        out.push_str(&queue);
    }
    out.push('.');
    out
}

fn neighbours_line(seen: &Seen, lang: Lang) -> Option<String> {
    let near: Vec<&str> = neighbours(region(seen.at)).into_iter().map(|id| lang.pick(room(id).name)).collect();
    (!near.is_empty()).then(|| fill(w(lang, HereWords::Neighbours), &[("rooms", &near.join(", "))]))
}

fn place_line(seen: &Seen, found: &[(&'static Item, f64)], lang: Lang, rules: &Rules) -> String {
    let here = region(seen.at);
    let mut out = lang.pick(room(here).here).to_string();
    let held = match seen.doing {
        Doing::Walking { .. } | Doing::Standing => None,
        _ => seen.item.and_then(item_kind),
    };
    let next = match held {
        Some(kind) => Some((kind, true)),
        None => found.first().map(|(i, d)| (i.item.as_str(), *d <= rules.here_beside_mm as f64 / 1000.0)),
    };
    if let Some((kind, beside)) = next {
        let words = if beside { HereWords::NextTo } else { HereWords::Nearest };
        out.push(' ');
        out.push_str(&fill(w(lang, words), &[("item", &name_of(kind, lang))]));
    }
    out
}

fn doing_line(seen: &Seen, lang: Lang) -> String {
    let item = || seen.item.and_then(item_kind).map(|k| name_of(k, lang)).unwrap_or_default();
    match &seen.doing {
        Doing::Standing => w(lang, HereWords::Standing).to_string(),
        Doing::Cryo => w(lang, HereWords::Cryo).to_string(),
        Doing::Sitting => fill(w(lang, HereWords::Sitting), &[("item", &item())]),
        Doing::Using => fill(w(lang, HereWords::Using), &[("item", &item())]),
        Doing::Eating(id) => match crate::rules::snacks::snack_of(id) {
            Some(s) => {
                let (tr, en) = crate::text::snacks::said(crate::text::snacks::SnackWords::Eating, s);
                fill(w(lang, HereWords::Doing), &[("doing", lang.pick((&tr, &en)))])
            }
            None => match crate::rules::meals::meal_of(id) {
                Some(m) => {
                    let (tr, en) = crate::text::meals::said(crate::text::meals::MealWords::Eating, m);
                    fill(w(lang, HereWords::Doing), &[("doing", lang.pick((&tr, &en)))])
                }
                None => w(lang, HereWords::Standing).to_string(),
            },
        },
        Doing::Cooking(id, eating) => match (crate::rules::cooking::dish_of(id), crate::rules::meals::meal_of(id)) {
            (Some(d), Some(m)) => {
                let words = if *eating {
                    crate::text::cooking::CookWords::Eating
                } else {
                    crate::text::cooking::CookWords::Cooking
                };
                let (tr, en) = crate::text::cooking::said(words, d.method, m);
                fill(w(lang, HereWords::Doing), &[("doing", lang.pick((&tr, &en)))])
            }
            _ => w(lang, HereWords::Standing).to_string(),
        },
        Doing::Kafe(kind, id, section) => {
            let words = match crate::rules::meals::meal_of(id).filter(|_| *kind == crate::choices::EAT) {
                Some(m) => Some(crate::text::kafe::said(crate::text::kafe::KafeWords::Eating, section, m)),
                None => crate::text::kafe::drinking(section, id),
            };
            match words {
                Some((tr, en)) => fill(w(lang, HereWords::Doing), &[("doing", lang.pick((tr.as_str(), en.as_str())))]),
                None => w(lang, HereWords::Standing).to_string(),
            }
        }
        Doing::Park(kind, id) => {
            let words = match crate::rules::meals::meal_of(id).filter(|_| *kind == crate::choices::EAT) {
                Some(m) => Some(crate::text::park::said(crate::text::park::ParkWords::Eating, m)),
                None => crate::text::park::drinking(id),
            };
            match words {
                Some((tr, en)) => fill(w(lang, HereWords::Doing), &[("doing", lang.pick((tr.as_str(), en.as_str())))]),
                None => w(lang, HereWords::Standing).to_string(),
            }
        }
        Doing::Music(track, spot) => match crate::music::track(track) {
            Some(t) => fill(w(lang, HereWords::Doing), &[("doing", &crate::text::music_doing_in(&t.title, spot, lang))]),
            None => w(lang, HereWords::Standing).to_string(),
        },
        Doing::Galeri(kind, object) => match crate::galeri::object_line(kind, *object, true, lang) {
            Some(line) => fill(w(lang, HereWords::Doing), &[("doing", &line)]),
            None => match doing(kind) {
                Some(d) => fill(w(lang, HereWords::Doing), &[("doing", lang.pick(d))]),
                None => w(lang, HereWords::Standing).to_string(),
            },
        },
        Doing::Plaj(kind, id) => match crate::text::plaj::doing(kind, id) {
            Some((tr, en)) => fill(w(lang, HereWords::Doing), &[("doing", lang.pick((tr.as_str(), en.as_str())))]),
            None => w(lang, HereWords::Standing).to_string(),
        },
        Doing::Kamp(kind, id) => match crate::text::kamp::doing(kind, Some(*id).filter(|v| !v.is_empty())) {
            Some((tr, en)) => fill(w(lang, HereWords::Doing), &[("doing", lang.pick((tr.as_str(), en.as_str())))]),
            None => w(lang, HereWords::Standing).to_string(),
        },
        Doing::Drinking(kind, id) => match crate::text::here::doing_named(kind, id) {
            Some(d) => fill(w(lang, HereWords::Doing), &[("doing", lang.pick((d.0.as_str(), d.1.as_str())))]),
            None => w(lang, HereWords::Standing).to_string(),
        },
        Doing::Dancing(kind, song, stop) => match song
            .and_then(crate::music::track)
            .and_then(|t| crate::text::here::dancing(kind, *stop, &t.title, &t.artist))
        {
            Some((tr, en)) => fill(w(lang, HereWords::Doing), &[("doing", lang.pick((tr.as_str(), en.as_str())))]),
            None => match doing(kind) {
                Some(d) => fill(w(lang, HereWords::Doing), &[("doing", lang.pick(d))]),
                None => w(lang, HereWords::Standing).to_string(),
            },
        },
        Doing::Life(kind) => match seen.item.and_then(|id| crate::text::greenhouse::room_doing(kind, id)).or_else(|| doing(kind)) {
            Some(d) => fill(w(lang, HereWords::Doing), &[("doing", lang.pick(d))]),
            None => w(lang, HereWords::Standing).to_string(),
        },
        Doing::Tablet(Some(game)) => fill(
            w(lang, HereWords::TabletGame),
            &[("game", lang.pick(crate::text::minigames::game_words(game.words())))],
        ),
        Doing::Tablet(None) => w(lang, HereWords::TabletUse).to_string(),
        Doing::Walking { to } => {
            let mut out = w(lang, HereWords::Walking).to_string();
            let goal = seen.item.and_then(|id| house().item(id)).map(|i| (i.room.as_str(), Some(i.item.as_str())));
            let goal = goal.or_else(|| to.map(|p| (region(p), item_at(p).map(|i| i.item.as_str()))));
            if let Some((place, kind)) = goal {
                let mut words = vec![lang.pick(room(place).name).to_string()];
                words.extend(kind.map(|k| name_of(k, lang)));
                out.push(' ');
                out.push_str(&fill(w(lang, HereWords::Going), &[("place", &words.join(", "))]));
            }
            out
        }
    }
}

fn look_line(look: &Look, lang: Lang) -> String {
    let d = describe(look, lang);
    let mut parts = Vec::new();
    if let (Some(body), Some(skin), Some(eyes)) = (d.body.as_ref().filter(|_| look.body.is_some()), &d.skin, &d.eyes) {
        parts.push(fill(w(lang, HereWords::Body), &[("body", body), ("skin", skin), ("eyes", eyes)]));
    }
    if let Some(hair) = d.hair {
        parts.push(fill(w(lang, HereWords::Hair), &[("hair", &hair)]));
    }
    if let Some(beard) = d.beard {
        parts.push(fill(w(lang, HereWords::Beard), &[("beard", &beard)]));
    }
    if !d.worn.is_empty() {
        parts.push(fill(w(lang, HereWords::Wearing), &[("worn", &d.worn.join(", "))]));
    }
    parts.join(" ")
}

fn robot_words(r: &Robot, lang: Lang) -> String {
    let doing = match &r.doing {
        RobotDoing::Walking => w(lang, HereWords::RobotWalking).to_string(),
        RobotDoing::Working(id) => fill(
            w(lang, HereWords::RobotWorking),
            &[("item", &item_kind(id).map(|k| name_of(k, lang)).unwrap_or_default())],
        ),
        RobotDoing::Waiting => w(lang, HereWords::RobotWaiting).to_string(),
        RobotDoing::Approval => w(lang, HereWords::RobotApproval).to_string(),
        RobotDoing::Standing => w(lang, HereWords::RobotStanding).to_string(),
        RobotDoing::Playing(id) if item_kind(id) == Some(crate::rules::cinema::SEAT) => w(lang, HereWords::RobotWatching).to_string(),
        RobotDoing::Playing(id) if item_kind(id) == Some(crate::rules::spa::TABLE) => lang.pick(crate::text::spa::ROBOT_MASSAGING).to_string(),
        RobotDoing::Playing(id) if item_kind(id) == Some(crate::rules::karaoke::BOOTH) => lang
            .pick(crate::text::karaoke::karaoke_words(crate::text::karaoke::KaraokeWords::RobotListening))
            .to_string(),
        RobotDoing::Playing(id) => fill(
            w(lang, HereWords::RobotPlaying),
            &[("item", &item_kind(id).map(|k| name_of(k, lang)).unwrap_or_default())],
        ),
    };
    fill(w(lang, HereWords::Robot), &[("title", &robot_name(r, lang)), ("doing", &doing)])
}

pub fn bay_name(bay: usize, lang: Lang) -> String {
    fill(w(lang, HereWords::RobotBay), &[("n", &(bay + 1).to_string())])
}

fn robot_name(r: &Robot, lang: Lang) -> String {
    match (r.title.as_deref().map(str::trim).filter(|t| !t.is_empty()), r.bay) {
        (Some(t), _) => t.to_string(),
        (None, Some(b)) => bay_name(b, lang),
        (None, None) => w(lang, HereWords::RobotUnnamed).to_string(),
    }
}

fn fleet_lines(seen: &Seen, lang: Lang) -> Vec<String> {
    let f = &seen.fleet;
    if f.bays == 0 {
        return Vec::new();
    }
    let busy: Vec<&Robot> = seen.robots.iter().filter(|r| r.job).collect();
    let playing = if f.opponent.is_some() { w(lang, HereWords::FleetPlaying) } else { "" };
    let mut out = vec![fill(
        w(lang, HereWords::Fleet),
        &[
            ("bays", &f.bays.to_string()),
            ("idle", &f.idle.to_string()),
            ("busy", &busy.len().to_string()),
            ("playing", playing),
        ],
    )];
    if !busy.is_empty() {
        let mut named: Vec<String> = busy
            .iter()
            .take(HERE_ROBOTS_LISTED)
            .map(|r| {
                fill(
                    w(lang, HereWords::OnJob),
                    &[("title", &robot_name(r, lang)), ("room", lang.pick(room(region(r.at)).name))],
                )
            })
            .collect();
        if busy.len() > HERE_ROBOTS_LISTED {
            named.push(fill(
                w(lang, HereWords::OnJobMore),
                &[("count", &(busy.len() - HERE_ROBOTS_LISTED).to_string())],
            ));
        }
        out.push(fill(w(lang, HereWords::OnJobList), &[("robots", &named.join(", "))]));
    }
    out.push(w(lang, HereWords::Helpers).to_string());
    if let Some(o) = &f.opponent {
        let words = if o.seated { HereWords::OpponentPlaying } else { HereWords::OpponentComing };
        let item = item_kind(o.item).map(|k| name_of(k, lang)).unwrap_or_default();
        out.push(fill(w(lang, words), &[("robot", &bay_name(o.bay, lang)), ("item", &item)]));
    }
    out
}

fn mop_title(robot: usize, lang: Lang) -> String {
    fill(lang.pick(crate::text::mops::TITLE), &[("n", &robot.to_string())])
}

fn mop_words(m: &MopSeen, lang: Lang) -> String {
    use crate::text::mops::*;
    let doing = lang.pick(match m.doing {
        MopDoing::Docked => DOCKED,
        MopDoing::Going => GOING,
        MopDoing::Scanning => SCANNING,
        MopDoing::Mopping => MOPPING,
        MopDoing::Yielding => YIELDING,
    });
    fill(w(lang, HereWords::Robot), &[("title", &mop_title(m.robot, lang)), ("doing", doing)])
}

fn mops_line(seen: &Seen, lang: Lang) -> Option<String> {
    use crate::text::mops::*;
    let mops = &seen.fleet.mops;
    if mops.is_empty() {
        return None;
    }
    let skipped: Vec<&str> = crate::mops::chore_rooms().into_iter().map(|r| lang.pick(room(r).name)).collect();
    let skip = match skipped.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{}{}{last}", rest.join(", "), lang.pick(AND)),
        Some((last, _)) => last.to_string(),
        None => String::new(),
    };
    let busy: Vec<&MopSeen> = mops.iter().filter(|m| m.doing != MopDoing::Docked).collect();
    let now = if busy.is_empty() {
        lang.pick(ALL_DOCKED).to_string()
    } else {
        let mut rooms: Vec<&str> = Vec::new();
        for m in &busy {
            let name = lang.pick(room(region(m.at)).name);
            if !rooms.contains(&name) {
                rooms.push(name);
            }
        }
        fill(
            lang.pick(BUSY),
            &[
                ("busy", &busy.len().to_string()),
                ("rooms", &rooms.join(", ")),
                ("idle", &(mops.len() - busy.len()).to_string()),
            ],
        )
    };
    Some(fill(lang.pick(FLEET), &[("count", &mops.len().to_string()), ("skip", &skip), ("now", &now)]))
}

fn drone_lines(seen: &Seen, lang: Lang) -> Vec<String> {
    use crate::body::drones::DroneDoing;
    use crate::text::drones as words;
    let all = &seen.fleet.drones;
    if all.is_empty() {
        return Vec::new();
    }
    let out: Vec<&crate::body::drones::DroneSeen> = all.iter().filter(|d| d.doing != DroneDoing::Docked).collect();
    let mut lines = vec![fill(
        lang.pick(words::FLEET),
        &[
            ("count", &all.len().to_string()),
            ("docked", &(all.len() - out.len()).to_string()),
            ("out", &out.len().to_string()),
        ],
    )];
    if out.is_empty() {
        return lines;
    }
    let entries: Vec<String> = out
        .iter()
        .map(|d| {
            let item = house()
                .item(&d.target)
                .and_then(|i| item_name(&i.item))
                .map(|n| lang.pick(n).to_string())
                .unwrap_or_default();
            let doing = match (d.doing, d.mission) {
                (DroneDoing::Working(k), _) => lang.pick(words::work_words(k)),
                (DroneDoing::Out, Some(m)) => lang.pick(words::out_words(m)),
                _ => lang.pick(words::BACK),
            };
            fill(
                lang.pick(words::ENTRY),
                &[
                    ("n", &(d.dock + 1).to_string()),
                    ("room", lang.pick(room(d.room).name)),
                    ("doing", &fill(doing, &[("item", &item)])),
                ],
            )
        })
        .collect();
    lines.push(fill(lang.pick(words::OUT_LIST), &[("drones", &entries.join("; "))]));
    lines
}

fn robots_line(seen: &Seen, lang: Lang) -> String {
    let here = region(seen.at);
    let corridor = here == CORRIDOR;
    let near: Vec<String> = seen
        .robots
        .iter()
        .filter(|r| region(r.at) == here)
        .map(|r| robot_words(r, lang))
        .chain(
            seen.fleet
                .mops
                .iter()
                .filter(|m| m.doing != MopDoing::Docked && region(m.at) == here)
                .map(|m| mop_words(m, lang)),
        )
        .collect();
    match (near.is_empty(), corridor) {
        (true, false) if outdoors(here) => w(lang, HereWords::NoRobotsStation).to_string(),
        (true, false) => w(lang, HereWords::NoRobotsRoom).to_string(),
        (true, true) => w(lang, HereWords::NoRobotsCorridor).to_string(),
        (false, false) => fill(w(lang, HereWords::RobotsRoom), &[("robots", &near.join("; "))]),
        (false, true) => fill(w(lang, HereWords::RobotsCorridor), &[("robots", &near.join("; "))]),
    }
}

/// Where a place's own "I am in …" sentence (the room list) puts one, without the "I am": "salonda", "istasyonda,
/// kafe sokakta" / "in the living room", "in the station, on the café street". The same names as every other line.
pub fn place_words(place: &str, lang: Lang) -> String {
    let here = lang.pick(room(place).here).trim_end_matches('.');
    match lang {
        Lang::Tr => {
            let parts: Vec<&str> = here
                .split(", ")
                .map(|p| {
                    ["yım", "yim", "yum", "yüm", "ım", "im", "um", "üm"]
                        .iter()
                        .find_map(|s| p.strip_suffix(s))
                        .unwrap_or(p)
                })
                .collect();
            let joined = parts.join(", ");
            let mut chars = joined.chars();
            match chars.next() {
                Some('İ') => format!("i{}", chars.as_str()),
                Some('I') => format!("ı{}", chars.as_str()),
                Some(c) => format!("{}{}", c.to_lowercase(), chars.as_str()),
                None => joined,
            }
        }
        Lang::En => here.strip_prefix("I am ").unwrap_or(here).to_string(),
    }
}

/// How near the person's body must be to an item for the line to name it.
pub const OWNER_BESIDE_M: f64 = 0.8;

/// The one fact line about the person's own body in the world (DUNYAYA-GIRIS.md "Engram ne bilir"): where they are,
/// how far from the engram, since when, and the item beside them when one is close. Facts only.
pub fn owner_line(owner: &crate::presence::Owner, name: &str, engram: Option<Point>, engram_tv: Option<&str>, now: i64, lang: Lang, rules: &Rules) -> String {
    let mine = region(owner.at);
    let same = engram.is_some_and(|e| region(e) == mine) && mine != CORRIDOR;
    let out = outdoors(mine);
    let place = place_words(mine, lang);
    let (tr, en) = (lang == Lang::Tr, lang == Lang::En);
    let mut line = String::from(name);
    line.push_str(if en { " is " } else { " " });
    match (out, same) {
        (false, true) => line.push_str(if tr {
            "evde, seninle aynı odada"
        } else {
            "in the house, in the same room as you"
        }),
        (false, false) => {
            line.push_str(if tr { "evde, " } else { "in the house, " });
            line.push_str(&place);
        }
        (true, same) => {
            line.push_str(&place);
            if same {
                line.push_str(if tr { ", seninle aynı yerde" } else { ", in the same place as you" });
            }
        }
    }
    if let Some(e) = engram {
        let d = distance(owner.at, e);
        line.push_str(", ");
        if d < 1.0 {
            line.push_str(if tr { "hemen yanında" } else { "right beside you" });
        } else {
            let m = d.round() as i64;
            line.push_str(&if tr { format!("senden {m} m uzakta") } else { format!("{m} m from you") });
        }
    }
    let minutes = (now - owner.since).max(0) / 60_000;
    line.push_str("; ");
    line.push_str(&match (tr, minutes) {
        (true, 0) => "az önce geldi".to_string(),
        (true, m) if m < 60 => format!("{m} dakika önce geldi"),
        (true, m) => format!("{} saat önce geldi", m / 60),
        (false, 0) => "arrived just now".to_string(),
        (false, 1) => "arrived 1 minute ago".to_string(),
        (false, m) if m < 60 => format!("arrived {m} minutes ago"),
        (false, m) if m < 120 => "arrived 1 hour ago".to_string(),
        (false, m) => format!("arrived {} hours ago", m / 60),
    });
    line.push('.');
    let held = owner.item.as_deref().and_then(item_kind);
    let beside = held.or_else(|| {
        around(owner.at, rules)
            .first()
            .filter(|(_, d)| *d <= OWNER_BESIDE_M)
            .map(|(i, _)| i.item.as_str())
    });
    if let Some(kind) = beside {
        let item = name_of(kind, lang);
        line.push_str(&match (held.is_some(), tr) {
            (true, true) => format!(" Kullandığı eşya: {item}."),
            (true, false) => format!(" The item they are using: {item}."),
            (false, true) => format!(" Yanındaki eşya: {item}."),
            (false, false) => format!(" The item beside them: {item}."),
        });
    }
    // What the body does there (the engram's own move for that item, played on the person's body).
    if let Some(doing) = owner.activity.as_deref().and_then(|a| crate::text::owner::doing(a, lang, engram_tv)) {
        line.push(' ');
        line.push_str(&crate::text::owner::capital(&doing, lang));
        line.push('.');
    }
    line
}

pub fn lines_in(seen: &Seen, look: &Look, when: &CalendarView, lang: Lang, rules: &Rules) -> Vec<String> {
    let found = around(seen.at, rules);
    let bearded = has_facial_hair(look);
    let mut out = vec![summary_line(seen, when, lang), place_line(seen, &found, lang, rules)];
    // In a part of a venue, only that part's items are here; the other parts are named with what they hold.
    let part = crate::places::of_point(seen.at).filter(|p| p.section.is_some());
    let in_place = |q: &'static crate::places::Place| -> Vec<(&'static Item, f64)> {
        found.iter().filter(|(i, _)| crate::places::of_item(i) == Some(q)).cloned().collect()
    };
    let shown = match part {
        Some(p) => in_place(p),
        None => found.clone(),
    };
    if !shown.is_empty() {
        let words = if region(seen.at) == CORRIDOR {
            HereWords::NearItems
        } else if outdoors(region(seen.at)) {
            HereWords::HereItems
        } else {
            HereWords::RoomItems
        };
        out.push(fill(w(lang, words), &[("items", &listed(&shown, lang, rules.here_items_max, bearded))]));
    }
    if let Some(p) = part {
        let others: Vec<String> = crate::places::all()
            .iter()
            .filter(|q| q.region == p.region && q.section.is_some() && *q != p)
            .map(|q| {
                let held = in_place(q);
                let name = lang.pick(q.name).to_string();
                if held.is_empty() {
                    name
                } else {
                    format!("{name}: {}", listed(&held, lang, rules.here_items_max, bearded))
                }
            })
            .collect();
        if !others.is_empty() {
            out.push(fill(w(lang, HereWords::OtherParts), &[("parts", &others.join("; "))]));
        }
    }
    out.extend(outdoor_lines(seen, lang));
    let look = look_line(look, lang);
    if !look.is_empty() {
        out.push(look);
    }
    if let Some(drunk) = drunk_words(seen.drunk) {
        out.push(lang.pick(drunk).to_string());
    }
    if let Some((tr, en)) = crate::books::reading_line(&seen.books) {
        out.push(match lang {
            Lang::Tr => tr,
            Lang::En => en,
        });
    }
    if let Some(s) = &seen.showing {
        let mut said = vec![crate::cinema::on_screen(&s.show)];
        said.extend(s.row.map(crate::cinema::row_line));
        said.extend(s.beside.map(|b| crate::cinema::beside_line(&bay_name(b, Lang::Tr), &bay_name(b, Lang::En))));
        out.extend(said.into_iter().map(|(tr, en)| match lang {
            Lang::Tr => tr,
            Lang::En => en,
        }));
    }
    if let Some(s) = &seen.singing {
        let said = std::iter::once(crate::karaoke::singing_line(&s.sung)).chain(crate::karaoke::listeners_line(s.listeners));
        out.extend(said.map(|(tr, en)| match lang {
            Lang::Tr => tr,
            Lang::En => en,
        }));
    }
    if let Some((tr, en)) = crate::cinema::series_line(&seen.screenings) {
        out.push(match lang {
            Lang::Tr => tr,
            Lang::En => en,
        });
    }
    out.extend(crate::chores::lines(&seen.chores, region(seen.at), lang));
    out.extend(crate::chores::taken_line(&seen.taken, lang));
    out.push(crate::station::line(
        &when.station,
        region(seen.at) == crate::rules::station::STATION.room,
        lang,
    ));
    let works = if region(seen.at) == crate::rules::hobby::ROOM {
        crate::hobby::shelf_lines(&seen.works)
    } else {
        crate::hobby::summary(&seen.works).into_iter().collect()
    };
    out.extend(works.into_iter().map(|(tr, en)| match lang {
        Lang::Tr => tr,
        Lang::En => en,
    }));
    let inside = region(seen.at) == crate::rules::greenhouse::ROOM;
    out.extend(
        crate::greenhouse::seen_lines(&seen.garden, seen.garden_at, inside)
            .into_iter()
            .map(|(tr, en)| match lang {
                Lang::Tr => tr,
                Lang::En => en,
            }),
    );
    out.push(robots_line(seen, lang));
    out.extend(fleet_lines(seen, lang));
    out.extend(mops_line(seen, lang));
    out.extend(drone_lines(seen, lang));
    out.push(crate::calendar::fact_line(when, lang));
    out.extend(neighbours_line(seen, lang));
    out
}

pub fn lines(seen: &Seen, look: &Look, when: &CalendarView, rules: &Rules) -> NoteLines {
    NoteLines {
        tr: lines_in(seen, look, when, Lang::Tr, rules),
        en: lines_in(seen, look, when, Lang::En, rules),
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::protocol::Physique;
    use crate::rules::RULES;

    pub(crate) fn today() -> CalendarView {
        crate::calendar::calendar_at(1_798_189_560_000, Some("Europe/Istanbul".parse().unwrap()))
    }

    fn stand(id: &str) -> Point {
        point(house().item(id).unwrap().stand)
    }

    fn bedroom() -> Seen {
        Seen {
            at: stand("wardrobe_1"),
            doing: Doing::Standing,
            item: None,
            robots: Vec::new(),
            drunk: 0,
            books: Vec::new(),
            works: crate::hobby::Works::default(),
            garden: crate::greenhouse::Garden::default(),
            garden_at: 0,
            screenings: Vec::new(),
            showing: None,
            singing: None,
            chores: Vec::new(),
            taken: Vec::new(),
            fleet: Fleet::default(),
            waiting: Waiting::default(),
        }
    }

    #[test]
    fn in_the_hobby_room_the_engram_hears_each_piece_on_each_display_and_elsewhere_one_compact_line() {
        let mut works = crate::hobby::Works::default();
        let mut made = |h: &str, w: &str, c: &str, at: i64| {
            let mut m = crate::hobby::Made {
                hobby: h.into(),
                work: w.into(),
                colour: c.into(),
                display: None,
                slot: None,
                replaced: None,
            };
            works.place(&mut m, at);
        };
        made("pottery", "vase", "blue", 1);
        made("painting", "seascape", "teal", 2);
        let inside = lines(
            &Seen {
                at: stand("pottery_wheel_1"),
                works: works.clone(),
                ..bedroom()
            },
            &male(),
            &today(),
            &RULES,
        );
        assert!(
            inside.tr.contains(&"Hobi odasında rafta yaptığım işler: mavi bir vazo.".to_string()),
            "{:?}",
            inside.tr
        );
        assert!(
            inside.en.contains(&"My own work on the wall in the hobby room: a seascape.".to_string()),
            "{:?}",
            inside.en
        );
        let away = lines(&Seen { works, ..bedroom() }, &male(), &today(), &RULES);
        assert!(
            away.tr.contains(&"Hobi odasında yaptığım işler: duvarda 1 tablo; rafta 1 çömlek.".to_string()),
            "{:?}",
            away.tr
        );
        assert!(!away.tr.iter().any(|l| l.contains("mavi bir vazo")));
        let none = lines(&bedroom(), &male(), &today(), &RULES);
        assert!(!none.tr.iter().any(|l| l.contains("Hobi odasında")));
    }

    fn shower() -> Seen {
        Seen {
            at: stand("shower_1"),
            doing: Doing::Life("shower"),
            item: Some("shower_1"),
            robots: vec![Robot {
                title: Some("Raporları derle".into()),
                at: stand("washbasin_1"),
                doing: RobotDoing::Walking,
                bay: None,
                job: true,
            }],
            drunk: 0,
            books: Vec::new(),
            works: crate::hobby::Works::default(),
            garden: crate::greenhouse::Garden::default(),
            garden_at: 0,
            screenings: Vec::new(),
            showing: None,
            singing: None,
            chores: Vec::new(),
            taken: Vec::new(),
            fleet: Fleet::default(),
            waiting: Waiting::default(),
        }
    }

    fn corridor() -> Seen {
        Seen {
            at: Point { x: 6.0, y: 22.7 },
            doing: Doing::Walking { to: Some(stand("wardrobe_1")) },
            item: Some("wardrobe_1"),
            robots: Vec::new(),
            drunk: 0,
            books: Vec::new(),
            works: crate::hobby::Works::default(),
            garden: crate::greenhouse::Garden::default(),
            garden_at: 0,
            screenings: Vec::new(),
            showing: None,
            singing: None,
            chores: Vec::new(),
            taken: Vec::new(),
            fleet: Fleet::default(),
            waiting: Waiting::default(),
        }
    }

    fn shelf() -> Vec<crate::books::Shelved> {
        let book = |title: &str, author: Option<&str>, point: u8, read_at: i64| crate::books::Shelved {
            book: crate::books::Book {
                title: title.into(),
                title_en: None,
                author: author.map(str::to_string),
                genre: None,
            },
            point,
            started_at: 0,
            read_at,
        };
        vec![
            book("Suç ve Ceza", Some("Fyodor Dostoyevski"), 40, 30),
            book("Tell me you can go", None, 0, 20),
            book("Tutunamayanlar", Some("Oğuz Atay"), 100, 40),
            book("Kürk Mantolu Madonna", Some("Sabahattin Ali"), 80, 10),
        ]
    }

    #[test]
    fn the_block_lists_the_books_in_progress_newest_first_with_their_points_and_leaves_out_the_finished() {
        let l = lines(&Seen { books: shelf(), ..bedroom() }, &male(), &today(), &RULES);
        let tr = l.tr.iter().find(|x| x.starts_with("Okumakta")).expect("tr");
        assert_eq!(
            tr,
            "Okumakta olduğum kitaplar: “Suç ve Ceza” (Fyodor Dostoyevski, %40), “Tell me you can go” (%0), “Kürk Mantolu Madonna” (Sabahattin Ali, %80)."
        );
        let en = l.en.iter().find(|x| x.starts_with("Books")).expect("en");
        assert_eq!(
            en,
            "Books I am in the middle of: “Suç ve Ceza” (Fyodor Dostoyevski, 40%), “Tell me you can go” (0%), “Kürk Mantolu Madonna” (Sabahattin Ali, 80%)."
        );
        let none = lines(&bedroom(), &male(), &today(), &RULES);
        assert!(!none.tr.iter().any(|x| x.starts_with("Okumakta")));
        assert_eq!(none.tr.len() + 1, l.tr.len());
    }

    fn male() -> Look {
        crate::wardrobe::legacy(Physique::Male)
    }

    #[test]
    fn the_station_readings_are_facts_in_full_in_the_life_support_room_and_short_elsewhere() {
        let plant = lines(
            &Seen {
                at: stand("control_console_1"),
                ..bedroom()
            },
            &male(),
            &today(),
            &RULES,
        );
        let home = lines(&bedroom(), &male(), &today(), &RULES);
        let s = today().station;
        for lang in [Lang::Tr, Lang::En] {
            let (inside, outside) = match lang {
                Lang::Tr => (&plant.tr, &home.tr),
                Lang::En => (&plant.en, &home.en),
            };
            assert!(inside.contains(&crate::station::line(&s, true, lang)), "{inside:?}");
            assert!(!inside.contains(&crate::station::line(&s, false, lang)), "{inside:?}");
            assert!(outside.contains(&crate::station::line(&s, false, lang)), "{outside:?}");
            assert!(!outside.contains(&crate::station::line(&s, true, lang)), "{outside:?}");
        }
        assert!(plant.en[0..2].join(" ").contains("I am in the life support room."), "{:?}", plant.en);
    }

    #[test]
    fn in_the_bedroom_next_to_the_wardrobe() {
        let l = lines(&bedroom(), &male(), &today(), &RULES);
        assert_eq!(
            l.tr,
            [
                "Şu an ayakta duruyorum.",
                "Yatak odasındayım. Yanımda: gardırop.",
                "Odadaki eşyalar: gardırop (live: wardrobe), boy aynası (live: mirror), makyaj masası (live: makeup, nail_clip, nail_polish, perfume), akvaryum (live: aquarium), kriyo kapsülü, yatak (live: sleep, make_bed, read), şarap köşesi (live: wine), ütü masası (live: fold, iron), teleskop (live: telescope), asılı koltuk (live: swing, nap).",
                "Saçım: kısa, kahverengi. Üstümde: mavi ceket, lacivert kumaş pantolon, lacivert spor ayakkabı.",
                "Yaşam destek: hepsi normalde.",
                "Odada robot yok.",
                "Bugün 25 Aralık 2026, Cuma. Saat 12:06. Mevsim: kış. Günün vakti: öğle.",
                "Bulunduğum yerin komşuları: koridor.",
            ]
        );
        assert_eq!(
            l.en,
            [
                "Right now I am standing.",
                "I am in the bedroom. Next to me: wardrobe.",
                "Items in the room: wardrobe (live: wardrobe), full-length mirror (live: mirror), vanity table (live: makeup, nail_clip, nail_polish, perfume), aquarium (live: aquarium), cryo pod, bed (live: sleep, make_bed, read), wine corner (live: wine), ironing board (live: fold, iron), telescope (live: telescope), hanging chair (live: swing, nap).",
                "My hair: short, brown. I am wearing: blue jacket, navy trousers, navy trainers.",
                "Life support: all normal.",
                "There are no robots in the room.",
                "Today is Friday, 25 December 2026. The time is 12:06. The season: winter. The time of day: midday.",
                "The places next to where I am: corridor.",
            ]
        );
    }

    #[test]
    fn in_the_shower_with_a_robot_in_the_room() {
        let l = lines(&shower(), &male(), &today(), &RULES);
        assert_eq!(
            l.tr,
            [
                "Şu an duş alıyorum.",
                "Banyodayım. Yanımda: ışık ve buhar kabini.",
                "Odadaki eşyalar: ışık ve buhar kabini (live: shower), aynalı lavabo (live: brush, face_wash, hair_comb, hair_dry, face_mask, cream), çamaşır sepeti (live: clean_bathroom), tuvalet kabini (live: toilet), çamaşır makinesi (live: laundry).",
                "Saçım: kısa, kahverengi. Üstümde: mavi ceket, lacivert kumaş pantolon, lacivert spor ayakkabı.",
                "Yaşam destek: hepsi normalde.",
                "Odadaki robotlar: “Raporları derle”: yürüyor.",
                "Bugün 25 Aralık 2026, Cuma. Saat 12:06. Mevsim: kış. Günün vakti: öğle.",
                "Bulunduğum yerin komşuları: koridor.",
            ]
        );
        assert_eq!(
            l.en,
            [
                "Right now I am taking a shower.",
                "I am in the bathroom. Next to me: light and steam cabin.",
                "Items in the room: light and steam cabin (live: shower), mirrored washbasin (live: brush, face_wash, hair_comb, hair_dry, face_mask, cream), laundry basket (live: clean_bathroom), toilet cabin (live: toilet), washing machine (live: laundry).",
                "My hair: short, brown. I am wearing: blue jacket, navy trousers, navy trainers.",
                "Life support: all normal.",
                "Robots in the room: “Raporları derle”: walking.",
                "Today is Friday, 25 December 2026. The time is 12:06. The season: winter. The time of day: midday.",
                "The places next to where I am: corridor.",
            ]
        );
    }

    #[test]
    fn the_washbasin_offers_shave_and_beard_trim_only_to_a_look_with_facial_hair() {
        let line = |look: &Look| lines(&shower(), look, &today(), &RULES).en[2].clone();
        let bare = line(&male());
        assert!(
            bare.contains("mirrored washbasin (live: brush, face_wash, hair_comb, hair_dry, face_mask, cream)"),
            "{bare}"
        );
        for style in ["stubble", "moustache", "short_beard"] {
            let mut look = male();
            look.beard.style = style.into();
            let with = line(&look);
            assert!(
                with.contains("mirrored washbasin (live: brush, face_wash, shave, beard_trim, hair_comb, hair_dry, face_mask, cream)"),
                "{style}: {with}"
            );
        }
        assert_eq!(
            live_names("washbasin", false),
            ["brush", "face_wash", "hair_comb", "hair_dry", "face_mask", "cream"]
        );
    }

    #[test]
    fn walking_in_the_corridor() {
        let l = lines(&corridor(), &male(), &today(), &RULES);
        assert_eq!(
            l.tr,
            [
                "Şu an yürüyorum. Gittiğim yer: yatak odası, gardırop.",
                "Koridordayım. Yanımda: konsol.",
                "Yakındaki eşyalar: konsol ×2 (live: console), bank ×2 (live: bench).",
                "Saçım: kısa, kahverengi. Üstümde: mavi ceket, lacivert kumaş pantolon, lacivert spor ayakkabı.",
                "Yaşam destek: hepsi normalde.",
                "Koridorda robot yok.",
                "Bugün 25 Aralık 2026, Cuma. Saat 12:06. Mevsim: kış. Günün vakti: öğle.",
                "Bulunduğum yerin komşuları: salon, yatak odası, banyo, spor odası, kütüphane, komuta odası, atölye, robot odası, inceleme odası, görüşme odası, laboratuvar, müzik odası, teras, bar, oyun odası, sinema odası, hobi odası, karaoke odası, bowling salonu, okçuluk alanı, sera, spa merkezi, yaşam destek odası, dans stüdyosu, mutfak atölyesi.",
            ]
        );
        assert_eq!(
            l.en,
            [
                "Right now I am walking. Where I am going: bedroom, wardrobe.",
                "I am in the corridor. Next to me: console table.",
                "Items nearby: console table ×2 (live: console), bench ×2 (live: bench).",
                "My hair: short, brown. I am wearing: blue jacket, navy trousers, navy trainers.",
                "Life support: all normal.",
                "There are no robots in the corridor.",
                "Today is Friday, 25 December 2026. The time is 12:06. The season: winter. The time of day: midday.",
                "The places next to where I am: living room, bedroom, bathroom, gym, library, command room, workshop, robot room, review room, meeting room, lab, music room, terrace, bar, game room, cinema room, hobby room, karaoke room, bowling alley, archery range, greenhouse, spa center, life support room, dance studio, cooking studio.",
            ]
        );
    }

    #[test]
    fn a_robot_elsewhere_is_not_in_the_room_and_a_working_robot_names_its_item() {
        let mut s = bedroom();
        s.robots.push(Robot {
            title: None,
            at: stand("hacker_station_1"),
            doing: RobotDoing::Working("hacker_station_1"),
            bay: None,
            job: true,
        });
        assert_eq!(lines(&s, &male(), &today(), &RULES).tr.iter().rev().nth(2).unwrap(), "Odada robot yok.");
        s.at = stand("hacker_station_2");
        s.robots.push(Robot {
            title: Some("Kodu yaz".into()),
            at: stand("kanban_1"),
            doing: RobotDoing::Approval,
            bay: None,
            job: true,
        });
        let l = lines(&s, &male(), &today(), &RULES);
        assert_eq!(
            l.tr.iter().rev().nth(2).unwrap(),
            "Odadaki robotlar: “adsız robot”: hacker konsolu başında çalışıyor; “Kodu yaz”: onay bekliyor."
        );
        assert_eq!(
            l.en.iter().rev().nth(2).unwrap(),
            "Robots in the room: “unnamed robot”: working at the hacker console; “Kodu yaz”: waiting for approval."
        );
    }

    #[test]
    fn the_drunk_level_follows_the_look_and_a_sober_block_says_nothing_of_it() {
        let sober = lines(&bedroom(), &male(), &today(), &RULES);
        assert!(sober
            .tr
            .iter()
            .chain(&sober.en)
            .all(|l| !l.contains("arhoş") && !l.contains("keyf") && !l.contains("drunk") && !l.contains("tipsy")));
        let want = [
            ("Çakırkeyfim.", "I am tipsy."),
            ("Sarhoşum.", "I am drunk."),
            ("Zil zurna sarhoşum.", "I am blind drunk."),
            ("Zil zurna sarhoşum.", "I am blind drunk."),
        ];
        for (level, (tr, en)) in (1..).zip(want) {
            let l = lines(&Seen { drunk: level, ..bedroom() }, &male(), &today(), &RULES);
            assert_eq!(l.tr.len(), sober.tr.len() + 1);
            assert_eq!(
                (l.tr[3].as_str(), l.tr[4].as_str(), l.tr[5].as_str()),
                (sober.tr[3].as_str(), tr, sober.tr[4].as_str())
            );
            assert_eq!(
                (l.en[3].as_str(), l.en[4].as_str(), l.en[5].as_str()),
                (sober.en[3].as_str(), en, sober.en[4].as_str())
            );
        }
    }

    #[test]
    fn the_female_look_names_the_tshirt_under_the_jacket() {
        let l = lines(&bedroom(), &crate::wardrobe::legacy(Physique::Female), &today(), &RULES);
        assert_eq!(
            l.tr[3],
            "Saçım: uzun, kahverengi. Üstümde: beyaz tişört, yeşil ceket, lacivert kumaş pantolon, kahverengi spor ayakkabı."
        );
        assert_eq!(
            l.en[3],
            "My hair: long, brown. I am wearing: white T-shirt, green jacket, navy trousers, brown trainers."
        );
    }

    #[test]
    fn the_note_states_the_chosen_body_build_skin_and_eyes_as_facts() {
        let mut look = crate::wardrobe::legacy(Physique::Female);
        look.body = Some(Physique::Female);
        look.build = "large".into();
        look.skin = crate::wardrobe::Shade {
            name: "tan".into(),
            tone: None,
        };
        look.eyes = crate::wardrobe::Shade {
            name: "green".into(),
            tone: None,
        };
        let l = lines(&bedroom(), &look, &today(), &RULES);
        assert_eq!(
            l.tr[3],
            "Bedenim: kadın, iri; tenim esmer, gözlerim yeşil. Saçım: uzun, kahverengi. Üstümde: beyaz tişört, yeşil ceket, lacivert kumaş pantolon, kahverengi spor ayakkabı."
        );
        assert!(
            l.en[3].starts_with("My body: female, large; my skin is tan, my eyes are green. My hair: long, brown."),
            "{}",
            l.en[3]
        );
    }

    pub(crate) const TR_BANNED_STEMS: [&str; 13] = [
        "istersen",
        "isteyebilir",
        "unutma",
        "lütfen",
        "söyle",
        "dene",
        "gerek",
        "öner",
        "düşün",
        "sakın",
        "zorunda",
        "bence",
        "hatırla",
    ];
    pub(crate) const TR_MUST_ENDINGS: [&str; 6] = ["meli", "malı", "malısın", "melisin", "malıyım", "meliyim"];
    pub(crate) const TR_NOUNS: [&str; 2] = ["sarmalı", "elmalı"];
    pub(crate) const TR_MAY_PARTS: [&str; 2] = ["abilir", "ebilir"];
    pub(crate) const TR_BANNED_WORDS: [&str; 8] = ["sen", "seni", "sana", "senin", "siz", "kullan", "yap", "git"];
    pub(crate) const EN_BANNED: [&str; 24] = [
        "should", "must", "consider", "remember", "try", "please", "tell", "need", "needs", "you", "your", "might", "could", "ought", "better", "suggest",
        "advice", "don't", "can", "let's", "may", "want", "go", "use",
    ];
    const TR_OPENERS: [&str; 43] = [
        "Buradaki eşyalar:",
        "Öteki bölümler:",
        "Bulunduğum bölüm:",
        "Paspas robotları:",
        "Göstergeler:",
        "Yaşam destek:",
        "Bekleyen ev işleri:",
        "İhmal ettiğim ev işleri:",
        "Evi derli toplu tutmak bana düşüyor:",
        "Evin kuralı:",
        "Robotların kendiliğinden devraldığı ev işleri",
        "Burada gördüklerim:",
        "Evdeki robotlar:",
        "Görevdeki robotlar:",
        "Başlattığım yardımcılar",
        "Rakibim:",
        "Yanımda:",
        "En yakın eşya:",
        "Şu an",
        "Gittiğim yer:",
        "Odadaki eşyalar:",
        "Yakındaki eşyalar:",
        "Saçım:",
        "Sakalım:",
        "Üstümde:",
        "Odada robot yok",
        "Koridorda robot yok",
        "Odadaki robotlar:",
        "Koridordaki robotlar:",
        "Çakırkeyfim",
        "Sarhoşum",
        "Zil zurna sarhoşum",
        "Bugün",
        "Saat",
        "Mevsim:",
        "Günün vakti:",
        "Okumakta olduğum kitaplar:",
        "Bulunduğum yerin komşuları:",
        "Evdeki odalar:",
        "İstasyonda robot yok",
        "Mekân:",
        "Eve uzaklık:",
        "Araçlarım:",
    ];
    const EN_OPENERS: [&str; 42] = [
        "Items here:",
        "The other parts:",
        "The part I am in:",
        "The mop robots:",
        "The gauges:",
        "Life support:",
        "Chores waiting:",
        "Chores I am neglecting:",
        "Keeping the house tidy is up to me:",
        "The house rule:",
        "Chores the robots took over on their own",
        "What I see here:",
        "The robots of the house:",
        "Robots on a job:",
        "The helpers I start",
        "My opponent:",
        "I am in the",
        "Next to me:",
        "The nearest item:",
        "Right now I am",
        "Where I am going:",
        "Items in the room:",
        "Items nearby:",
        "My hair:",
        "My beard:",
        "I am wearing:",
        "There are no robots in the",
        "Robots in the room:",
        "Robots in the corridor:",
        "I am tipsy",
        "I am drunk",
        "I am blind drunk",
        "Today is",
        "The time is",
        "The season:",
        "The time of day:",
        "Books I am in the middle of:",
        "The places next to where I am:",
        "The rooms of the house:",
        "The venue:",
        "The way home:",
        "My tools:",
    ];

    fn unquoted(text: &str) -> String {
        let mut out = String::new();
        let mut inside = false;
        for c in text.chars() {
            match c {
                '“' => inside = true,
                '”' => inside = false,
                _ if !inside => out.push(c),
                _ => {}
            }
        }
        out
    }

    pub(crate) fn words(text: &str) -> Vec<String> {
        text.split(|c: char| !c.is_alphabetic() && c != '\'')
            .filter(|w| !w.is_empty())
            .map(|w| w.to_lowercase())
            .collect()
    }

    fn listed(text: &str) -> String {
        let mut out = String::new();
        let mut rest = text;
        while let Some(at) = rest.find("(live: ") {
            out.push_str(&rest[..at]);
            rest = rest[at..].split_once(')').map_or("", |(_, r)| r);
        }
        out.push_str(rest);
        out
    }

    fn named(text: &str) -> String {
        text.split(' ').filter(|w| !w.starts_with("Go")).collect::<Vec<_>>().join(" ")
    }

    fn sentences(line: &str) -> Vec<String> {
        unquoted(line)
            .split(". ")
            .map(|s| s.trim_end_matches('.').trim().to_string())
            .filter(|s| !s.is_empty())
            .collect()
    }

    fn duel(seated: bool) -> Fleet {
        Fleet {
            bays: 10,
            idle: 7,
            opponent: Some(Opponent {
                bay: 2,
                item: "foosball_table_1",
                seated,
            }),
            mops: vec![
                MopSeen {
                    robot: 1,
                    at: Point { x: 0.5, y: 0.5 },
                    doing: MopDoing::Mopping,
                },
                MopSeen {
                    robot: 2,
                    at: Point { x: 13.5, y: 10.5 },
                    doing: MopDoing::Scanning,
                },
                MopSeen {
                    robot: 3,
                    at: Point { x: 13.5, y: 10.5 },
                    doing: MopDoing::Yielding,
                },
                MopSeen {
                    robot: 4,
                    at: Point { x: 13.5, y: 10.5 },
                    doing: MopDoing::Going,
                },
                MopSeen {
                    robot: 5,
                    at: Point { x: 13.5, y: 10.5 },
                    doing: MopDoing::Docked,
                },
            ],
            drones: Vec::new(),
        }
    }

    fn crowd(n: usize) -> Vec<Robot> {
        (0..n)
            .map(|k| Robot {
                title: Some(format!("İş {k}")),
                at: stand("hacker_station_1"),
                doing: RobotDoing::Walking,
                bay: Some(k % 10),
                job: true,
            })
            .collect()
    }

    #[test]
    fn the_block_counts_the_robots_names_the_idle_and_busy_ones_says_the_helpers_are_robots_and_names_the_opponent() {
        let mut seen = Seen {
            robots: crowd(2),
            fleet: duel(true),
            ..bedroom()
        };
        seen.robots.push(Robot {
            title: None,
            at: stand("foosball_table_1"),
            doing: RobotDoing::Playing("foosball_table_1"),
            bay: Some(2),
            job: false,
        });
        let l = lines(&seen, &male(), &today(), &RULES);
        let has = |all: &[String], want: &str| assert!(all.iter().any(|x| x == want), "{want} / {all:?}");
        has(
            &l.tr,
            "Evdeki robotlar: 10 robot yuvası; şu an 7 robot yuvasında boşta, 2 robot görevde, 1 robot da benimle oynuyor.",
        );
        has(
            &l.en,
            "The robots of the house: 10 robot bays; right now 7 idle in their bays and 2 on a job, and 1 is playing with me.",
        );
        has(&l.tr, "Görevdeki robotlar: “İş 0” (komuta odası), “İş 1” (komuta odası).");
        has(&l.tr, w(Lang::Tr, HereWords::Helpers));
        assert!(w(Lang::Tr, HereWords::Helpers).contains("alt ajanlar") && w(Lang::En, HereWords::Helpers).contains("subagents"));
        assert!(
            w(Lang::Tr, HereWords::Helpers).contains("hiçbiri ev işi yapmaz; bir ev işini boştaki bir robota live'da o işe robot: true vererek ben veririm, emri de agent_run'daki gibi robot emir konsolunun başına yürüyüp orada veririm; istasyondayken emri tabletten uzaktan veririm")
        );
        assert!(w(Lang::En, HereWords::Helpers).contains("no helper does a chore; I hand a chore to an idle robot myself, with robot: true on it in live, and I give that order as with agent_run, after walking to the robot order console; in the station I give it remotely on my tablet"));
        has(&l.tr, "Rakibim: “Robot 3”, langırt başında benimle oynuyor.");
        has(&l.en, "My opponent: “Robot 3”, playing with me at the foosball table.");
        seen.fleet = duel(false);
        let l = lines(&seen, &male(), &today(), &RULES);
        has(&l.tr, "Rakibim: “Robot 3”, langırt başına geliyor.");
        has(&l.en, "My opponent: “Robot 3”, on the way to the foosball table.");
        let quiet = lines(
            &Seen {
                fleet: Fleet {
                    bays: 10,
                    idle: 10,
                    opponent: None,
                    mops: Vec::new(),
                    drones: Vec::new(),
                },
                ..bedroom()
            },
            &male(),
            &today(),
            &RULES,
        );
        has(
            &quiet.en,
            "The robots of the house: 10 robot bays; right now 10 idle in their bays and 0 on a job.",
        );
        assert!(!quiet.tr.iter().any(|x| x.starts_with("Görevdeki") || x.starts_with("Rakibim")));
        let many = lines(
            &Seen {
                robots: crowd(12),
                ..bedroom()
            },
            &male(),
            &today(),
            &RULES,
        );
        assert!(many.tr.iter().all(|x| !x.starts_with("Evdeki robotlar")), "no bays, no fleet line");
        let full = lines(
            &Seen {
                robots: crowd(12),
                fleet: Fleet {
                    bays: 10,
                    idle: 0,
                    opponent: None,
                    mops: Vec::new(),
                    drones: Vec::new(),
                },
                ..bedroom()
            },
            &male(),
            &today(),
            &RULES,
        );
        let listed = full.en.iter().find(|x| x.starts_with("Robots on a job:")).unwrap();
        assert!(listed.ends_with(", 4 more."), "{listed}");
    }

    /// One free point just inside every venue gate, one on every road and one in the airlock.
    pub(crate) fn outdoor_spots() -> Vec<Point> {
        let h = house();
        let centre = |r: Rect| Point {
            x: (r[0] + r[2]) / 2.0,
            y: (r[1] + r[3]) / 2.0,
        };
        let mut out: Vec<Point> = h
            .outdoor
            .venues
            .iter()
            .flat_map(|v| v.gates.iter())
            .map(|g| {
                let c = centre(g.rect);
                let (dx, dy) = match g.side.as_str() {
                    "south" => (0.0, -1.2),
                    "north" => (0.0, 1.2),
                    "east" => (-1.2, 0.0),
                    _ => (1.2, 0.0),
                };
                Point { x: c.x + dx, y: c.y + dy }
            })
            .collect();
        out.extend(h.outdoor.bands.iter().map(|b| {
            let c = centre(b.rect);
            h.grid.spot(c, |p| h.grid.is_free(p) && h.venue_at(p).is_none()).unwrap_or(c)
        }));
        out.push(centre(h.outdoor.airlock.bridge));
        out
    }

    fn situations() -> Vec<Seen> {
        let mut all = Vec::new();
        let robots = [
            Robot {
                title: Some("Tell them to rest".into()),
                at: Point { x: 0.0, y: 0.0 },
                doing: RobotDoing::Walking,
                bay: None,
                job: true,
            },
            Robot {
                title: None,
                at: Point { x: 0.0, y: 0.0 },
                doing: RobotDoing::Waiting,
                bay: None,
                job: true,
            },
            Robot {
                title: Some("x".into()),
                at: Point { x: 0.0, y: 0.0 },
                doing: RobotDoing::Standing,
                bay: None,
                job: true,
            },
        ];
        for item in &house().raw.items {
            let at = point(item.stand);
            let near: Vec<Robot> = robots
                .iter()
                .cloned()
                .map(|r| Robot { at, ..r })
                .chain([
                    Robot {
                        title: None,
                        at,
                        doing: RobotDoing::Working(item.id.as_str()),
                        bay: None,
                        job: true,
                    },
                    Robot {
                        title: None,
                        at,
                        doing: RobotDoing::Approval,
                        bay: None,
                        job: true,
                    },
                ])
                .collect();
            for doing in [
                Doing::Standing,
                Doing::Sitting,
                Doing::Using,
                Doing::Cryo,
                Doing::Walking { to: Some(stand("bed_1")) },
                Doing::Walking { to: None },
            ] {
                all.push(Seen {
                    at,
                    doing,
                    item: Some(item.id.as_str()),
                    robots: near.clone(),
                    drunk: 0,
                    books: Vec::new(),
                    works: crate::hobby::Works::default(),
                    garden: crate::greenhouse::Garden::default(),
                    garden_at: 0,
                    screenings: Vec::new(),
                    showing: None,
                    singing: None,
                    chores: Vec::new(),
                    taken: Vec::new(),
                    fleet: Fleet::default(),
                    waiting: Waiting::default(),
                });
            }
        }
        for at in outdoor_spots() {
            for doing in [Doing::Standing, Doing::Walking { to: Some(house().home_door()) }] {
                all.push(Seen {
                    at,
                    doing,
                    item: None,
                    robots: Vec::new(),
                    drunk: 0,
                    books: Vec::new(),
                    works: crate::hobby::Works::default(),
                    garden: crate::greenhouse::Garden::default(),
                    garden_at: 0,
                    screenings: Vec::new(),
                    showing: None,
                    singing: None,
                    chores: Vec::new(),
                    taken: Vec::new(),
                    fleet: Fleet::default(),
                    waiting: Waiting::default(),
                });
            }
        }
        for (kind, _, _) in crate::text::here::DOING {
            all.push(Seen {
                at: Point { x: 6.0, y: 22.7 },
                doing: Doing::Life(kind),
                item: None,
                robots: Vec::new(),
                drunk: 0,
                books: Vec::new(),
                works: crate::hobby::Works::default(),
                garden: crate::greenhouse::Garden::default(),
                garden_at: 0,
                screenings: Vec::new(),
                showing: None,
                singing: None,
                chores: Vec::new(),
                taken: Vec::new(),
                fleet: Fleet::default(),
                waiting: Waiting::default(),
            });
        }
        for c in crate::choices::CHOICES
            .iter()
            .filter(|c| crate::text::here::DOING_NAMED.iter().any(|(k, _, _)| *k == c.kind))
        {
            for v in crate::choices::ids(c.kind) {
                all.push(Seen {
                    at: Point { x: 6.0, y: 22.7 },
                    doing: Doing::Drinking(c.kind, v),
                    item: None,
                    robots: Vec::new(),
                    drunk: 0,
                    books: Vec::new(),
                    works: crate::hobby::Works::default(),
                    garden: crate::greenhouse::Garden::default(),
                    garden_at: 0,
                    screenings: Vec::new(),
                    showing: None,
                    singing: None,
                    fleet: Fleet::default(),
                    chores: Vec::new(),
                    taken: Vec::new(),
                    waiting: Waiting::default(),
                });
            }
        }
        for m in crate::rules::meals::served() {
            all.push(Seen {
                at: stand("dining_table_1"),
                doing: Doing::Eating(m.id),
                item: Some("dining_table_1"),
                robots: Vec::new(),
                drunk: 0,
                books: Vec::new(),
                works: crate::hobby::Works::default(),
                garden: crate::greenhouse::Garden::default(),
                garden_at: 0,
                screenings: Vec::new(),
                showing: None,
                singing: None,
                fleet: Fleet::default(),
                chores: Vec::new(),
                taken: Vec::new(),
                waiting: Waiting::default(),
            });
        }
        for s in crate::rules::snacks::SNACKS {
            all.push(Seen {
                at: stand("pantry_1"),
                doing: Doing::Eating(s.id),
                item: Some("pantry_1"),
                robots: Vec::new(),
                drunk: 0,
                books: Vec::new(),
                works: crate::hobby::Works::default(),
                garden: crate::greenhouse::Garden::default(),
                garden_at: 0,
                screenings: Vec::new(),
                showing: None,
                singing: None,
                chores: Vec::new(),
                taken: Vec::new(),
                fleet: Fleet::default(),
                waiting: Waiting::default(),
            });
        }
        for seated in [true, false] {
            all.push(Seen {
                robots: robots.iter().cloned().map(|r| Robot { bay: Some(2), ..r }).collect(),
                fleet: duel(seated),
                ..bedroom()
            });
        }
        all.push(Seen {
            robots: crowd(12),
            fleet: Fleet {
                bays: 10,
                idle: 0,
                opponent: None,
                mops: Vec::new(),
                drones: Vec::new(),
            },
            ..bedroom()
        });
        all.push(Seen { books: shelf(), ..bedroom() });
        for at in [stand("kitchen_island_1"), stand("bed_1"), stand("shower_1"), Point { x: 6.0, y: 22.7 }] {
            for stage in 1..=crate::rules::chores::STAGES {
                for waited in [0, 90_000, 3_600_000, 5 * 3_600_000, 4 * 86_400_000] {
                    let chores = crate::rules::chores::CHORES
                        .iter()
                        .map(|chore| crate::chores::Due {
                            chore,
                            waited_ms: waited,
                            stage,
                            worked_ms: u64::from(stage - 1) * 15_000,
                        })
                        .collect();
                    all.push(Seen { at, chores, ..bedroom() });
                }
            }
        }
        for state in [
            crate::chores::TakenState::Running,
            crate::chores::TakenState::Done,
            crate::chores::TakenState::Cut,
        ] {
            let taken = crate::rules::chores::CHORES
                .iter()
                .map(|c| crate::chores::Taken { chore: c.id, state })
                .collect();
            all.push(Seen { taken, ..bedroom() });
        }
        let kinds: Vec<(&'static str, Option<&'static str>)> = crate::life::kinds().map(|k| (k.name, None)).collect();
        for (n, ahead) in kinds.iter().enumerate() {
            all.push(Seen {
                doing: if n % 2 == 0 { Doing::Life(ahead.0) } else { Doing::Standing },
                waiting: Waiting {
                    since: (n % 2 == 0).then_some(1_798_189_560_000),
                    queue: kinds[n..(n + 3).min(kinds.len())].to_vec(),
                },
                ..bedroom()
            });
        }
        let sober = all.len();
        for level in 1..=crate::rules::DRUNK_TOP + 1 {
            for seen in all[..sober].iter().step_by(5).cloned().collect::<Vec<_>>() {
                all.push(Seen { drunk: level, ..seen });
            }
        }
        all
    }

    #[test]
    fn the_first_line_sums_up_what_i_am_doing_since_when_and_what_is_next() {
        let at = today();
        let since = 1_798_189_560_000 - 7 * 60_000;
        let playing = Seen {
            doing: Doing::Life("piano"),
            waiting: Waiting {
                since: Some(since),
                queue: vec![("harp", None), ("flute", None)],
            },
            ..bedroom()
        };
        let l = lines(&playing, &male(), &at, &RULES);
        let hhmm = clock(since, &at);
        assert_eq!(hhmm, "11:59");
        assert_eq!(l.tr[0], "Şu an piyano çalıyorum (başladı 11:59) · Sırada: arp çalma, sonra flüt çalma.");
        assert_eq!(
            l.en[0],
            "Right now I am playing the piano (since 11:59) · Next: my harp playing, my flute playing."
        );
        let alone = Seen {
            waiting: Waiting {
                since: Some(since),
                queue: Vec::new(),
            },
            ..playing.clone()
        };
        let l = lines(&alone, &male(), &at, &RULES);
        assert_eq!(l.tr[0], "Şu an piyano çalıyorum (başladı 11:59).");
        assert_eq!(l.en[0], "Right now I am playing the piano (since 11:59).");
        let free = Seen {
            waiting: Waiting {
                since: None,
                queue: vec![("drink", Some("lemonade")), ("bar", Some("negroni"))],
            },
            ..bedroom()
        };
        let l = lines(&free, &male(), &at, &RULES);
        assert_eq!(l.tr[0], "Şu an ayakta duruyorum · Sırada: limonata, sonra barda negroni hazırlama.");
        assert_eq!(l.en[0], "Right now I am standing · Next: my lemonade, my negroni at the bar.");
        let walking = Seen {
            waiting: Waiting {
                since: None,
                queue: vec![("harp", None)],
            },
            ..corridor()
        };
        let l = lines(&walking, &male(), &at, &RULES);
        assert_eq!(l.tr[0], "Şu an yürüyorum. Gittiğim yer: yatak odası, gardırop · Sırada: arp çalma.");
        let none = lines(&bedroom(), &male(), &at, &RULES);
        assert!(!none
            .tr
            .iter()
            .chain(none.en.iter())
            .any(|x| x.contains("Sırada") || x.contains("Next:") || x.contains("(başladı") || x.contains("(since")));
    }

    #[test]
    fn eating_a_named_snack_says_which_and_the_pantry_and_bowl_list_what_is_taken_there() {
        let seen = Seen {
            at: stand("pantry_1"),
            doing: Doing::Eating("turkish_delight"),
            item: Some("pantry_1"),
            ..bedroom()
        };
        assert_eq!(doing_line(&seen, Lang::Tr), "Şu an mutfakta lokum yiyorum.");
        assert_eq!(doing_line(&seen, Lang::En), "Right now I am eating Turkish delight in the kitchen.");
        assert_eq!(live_names("pantry", true), ["snack"]);
        assert_eq!(live_names("fridge", true), ["snack"]);
        assert_eq!(live_names("kitchen_island", true), ["fruit"]);
    }

    #[test]
    fn the_block_carries_facts_in_the_first_person_and_no_advice_or_imperative() {
        let mut looks = vec![male(), crate::wardrobe::legacy(Physique::Female)];
        let mut bearded = male();
        bearded.beard.style = "goatee".into();
        bearded.extras.push(crate::wardrobe::Worn {
            piece: "tie".into(),
            colour: Some("red".into()),
            pattern: "striped".into(),
            tone: None,
        });
        looks.push(bearded);
        for shortcut in ["pyjamas", "suit"] {
            looks.push(crate::wardrobe::dressed(&male(), shortcut, "navy").unwrap());
        }
        for one in ["dress", "jumpsuit", "bathrobe", "swimsuit"] {
            let mut dressed = male();
            dressed.one_piece = Some(crate::wardrobe::Worn {
                piece: one.into(),
                colour: Some("white".into()),
                pattern: "plain".into(),
                tone: None,
            });
            dressed.top = None;
            dressed.outer = None;
            dressed.bottom = None;
            looks.push(dressed);
        }
        let mut swim = male();
        swim.outer = None;
        swim.top = Some(crate::wardrobe::Worn {
            piece: "swim_shirt".into(),
            colour: Some("blue".into()),
            pattern: "striped".into(),
            tone: None,
        });
        swim.bottom = Some(crate::wardrobe::Worn {
            piece: "swim_shorts".into(),
            colour: Some("orange".into()),
            pattern: "dotted".into(),
            tone: None,
        });
        looks.push(swim);
        let mut decked = male();
        let item = |piece: &str, colour: Option<&str>| crate::wardrobe::Worn {
            piece: piece.into(),
            colour: colour.map(str::to_string),
            pattern: "plain".into(),
            tone: None,
        };
        decked.head = Some(item("cap", Some("grey")));
        decked.eyewear = Some(item("sunglasses", Some("black")));
        decked.extras = ["scarf", "necklace", "earrings", "watch", "backpack", "headphones"]
            .into_iter()
            .map(|p| item(p, Some("black")))
            .collect();
        looks.push(decked);
        let mut checked = 0;
        for seen in situations() {
            for look in &looks {
                let l = lines(&seen, look, &today(), &RULES);
                for line in &l.tr {
                    let ws = words(&unquoted(line));
                    for w in &ws {
                        assert!(!TR_BANNED_WORDS.contains(&w.as_str()), "{w}: {line}");
                        assert!(!TR_BANNED_STEMS.iter().any(|b| w.starts_with(b)), "{w}: {line}");
                        assert!(
                            !TR_MUST_ENDINGS.iter().any(|b| w.ends_with(b) && !TR_NOUNS.contains(&w.as_str())),
                            "{w}: {line}"
                        );
                        assert!(!TR_MAY_PARTS.iter().any(|b| w.contains(b)), "{w}: {line}");
                    }
                    for (n, s) in sentences(line).iter().enumerate() {
                        let room = n == 0 && crate::text::here::ROOMS.iter().any(|r| r.here.0.trim_end_matches('.') == s);
                        assert!(room || TR_OPENERS.iter().any(|o| s.starts_with(o)), "{s}");
                    }
                    checked += 1;
                }
                for line in &l.en {
                    for w in words(&named(&listed(&unquoted(line)))) {
                        assert!(!EN_BANNED.contains(&w.as_str()), "{w}: {line}");
                    }
                    for s in sentences(line) {
                        assert!(EN_OPENERS.iter().any(|o| s.starts_with(o)), "{s}");
                    }
                    assert!(!line.contains('!') && !line.contains('?'), "{line}");
                }
            }
        }
        assert!(checked > 1000, "{checked}");
    }

    #[test]
    fn every_item_and_room_of_the_house_has_a_name_in_both_languages_and_matches_the_screen() {
        for item in &house().raw.items {
            assert!(item_name(&item.item).is_some(), "{}", item.item);
        }
        // The screen names items from the place registry's export (src/protocol/places.json), never from copies of its own.
        let names = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../src/names.ts")).unwrap();
        let exported: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../src/protocol/item-names.json")).unwrap()).unwrap();
        assert!(names.contains("protocol/item-names.json"), "names.ts takes its item names from item-names.json");
        let items_block = names
            .split("export const ITEMS")
            .nth(1)
            .and_then(|r| r.split("\n};").next())
            .unwrap_or_default();
        let rows: Vec<&str> = exported.as_str().unwrap_or_default().lines().collect();
        for (kind, tr, en) in crate::text::here::ITEMS {
            assert!(
                rows.contains(&format!("{kind}|{tr}|{en}").as_str()),
                "{kind}: item-names.json is stale; run ENGRAM_WORLD_WRITE_PROTOCOL=1 cargo test protocol"
            );
            assert!(
                !items_block.lines().any(|l| l.trim_start().starts_with(&format!("{kind}: {{"))),
                "{kind}: names.ts keeps its own copy of the name"
            );
        }
        for name in house().raw.rooms.keys() {
            assert_ne!(room(name).id, CORRIDOR, "{name}");
        }
    }

    #[test]
    fn the_house_map_names_every_room_once_and_every_usable_kind_once_in_its_own_room() {
        let map = house_map();
        let ids: Vec<&str> = map.iter().map(|(id, _)| *id).collect();
        let mut rooms: Vec<&str> = house().raw.rooms.keys().map(String::as_str).chain([CORRIDOR]).collect();
        rooms.sort();
        let mut sorted = ids.clone();
        sorted.sort();
        assert_eq!(sorted, rooms);
        let mut usable_kinds: Vec<&str> = house().raw.items.iter().map(|i| i.item.as_str()).filter(|k| usable(k)).collect();
        usable_kinds.sort();
        usable_kinds.dedup();
        for (id, kinds) in &map {
            let mut own = kinds.clone();
            own.sort();
            own.dedup();
            assert_eq!(own.len(), kinds.len(), "a kind is listed twice in {id}");
        }
        let mut listed: Vec<&str> = map.iter().flat_map(|(_, kinds)| kinds.iter().copied()).collect();
        listed.sort();
        listed.dedup();
        assert_eq!(listed, usable_kinds);
        for (id, kinds) in &map {
            for kind in kinds {
                assert!(house().copies_of(kind).any(|i| i.room == *id), "{kind} in {id}");
            }
        }
        for kind in [crate::rules::AGENT_HOME, crate::rules::ROBOT_HOME, "dining_table"] {
            assert!(!listed.contains(&kind), "{kind}");
        }
        for lang in [Lang::Tr, Lang::En] {
            let text = map_text(lang, false);
            for (id, kinds) in &map {
                let name = lang.pick(room(id).name);
                let shown = if kinds.is_empty() {
                    name.to_string()
                } else {
                    let items: Vec<String> = kinds.iter().map(|k| on_map(k, lang, false)).collect();
                    format!("{name} — {}", items.join(", "))
                };
                assert_eq!(
                    text.matches(&format!("{shown};")).count() + text.matches(&format!("{shown}.")).count(),
                    1,
                    "{shown}"
                );
            }
        }
        assert_eq!(map_text(Lang::Tr, false).matches("; ").count() + 1, map.len());
    }

    #[test]
    fn the_neighbour_line_names_the_places_behind_the_doors_of_the_room() {
        assert_eq!(neighbours("yatak"), [CORRIDOR]);
        assert_eq!(neighbours("banyo"), [CORRIDOR]);
        assert_eq!(neighbours("salon"), [CORRIDOR]);
        assert_eq!(neighbours("teras"), [CORRIDOR]);
        let hall = neighbours(CORRIDOR);
        let walled: Vec<&str> = house().raw.rooms.keys().map(String::as_str).collect();
        assert!(walled.iter().all(|id| hall.contains(id)), "{hall:?}");
        for id in house().raw.rooms.keys() {
            assert!(!neighbours(id).is_empty(), "{id}");
            for other in neighbours(id) {
                assert!(neighbours(other).contains(&id.as_str()), "{id} {other}");
            }
        }
        let l = lines(&shower(), &male(), &today(), &RULES);
        assert_eq!(l.tr.last().unwrap(), "Bulunduğum yerin komşuları: koridor.");
        assert_eq!(l.en.last().unwrap(), "The places next to where I am: corridor.");
    }

    #[test]
    fn the_house_map_is_the_same_in_every_block_and_stays_within_its_token_budget() {
        let (least, most) = crate::rules::HOUSE_MAP_TOKENS;
        for lang in [Lang::Tr, Lang::En] {
            let tokens = crate::memory::tokens(map_text(lang, false));
            assert!(tokens >= least && tokens <= most, "{lang:?}: {tokens}");
            assert_eq!(map_text(lang, false), map_line(lang, false));
            for seen in [bedroom(), shower(), corridor()] {
                let l = lines(&seen, &male(), &today(), &RULES);
                let all = match lang {
                    Lang::Tr => l.tr,
                    Lang::En => l.en,
                };
                assert!(
                    !all.iter().any(|l| l.contains(map_text(lang, false))),
                    "the map is its own part of the note, after the needs"
                );
            }
        }
    }
}
