use crate::layout::{house, point, Item};
use crate::needs::{self, COUNT};
use crate::protocol::Point;
use crate::rules::music::TRACK_KEY;
use crate::rules::{Rules, LEISURE_MS, LIFE_MS, NAP_SEATS, NONE_AFFECTED, RULES};
use crate::text::{life_words, music_words, nap_place, phrase_of, LifeWords};

pub const CRYO_IN: &str = "cryo_in";
pub const CRYO_OUT: &str = "cryo_out";
pub const EXERCISE: &str = "exercise";
pub const MUSIC: &str = "music";
pub const NAP: &str = "nap";
pub const SLEEP: &str = "sleep";
pub const TV: &str = "tv";

pub const LIFE: [(&str, &str, &str, bool); 7] = [
    ("eat", "hunger", "synthesizer_food", false),
    ("drink", "thirst", "synthesizer_food", true),
    ("sleep", "sleep", "bed", false),
    ("shower", "hygiene", "shower", true),
    ("brush", "oral", "washbasin", true),
    ("toilet", "toilet", "toilet", true),
    ("exercise", "movement", "", false),
];

pub const EXERCISES: [(&str, &str); 5] = [
    ("pull_up", "pull_up_bar"),
    ("weights", "weight_bench"),
    ("jump_rope", "jump_rope"),
    ("punch_bag", "punch_bag"),
    ("treadmill", "treadmill"),
];

pub const LEISURE: [(&str, &str); 30] = [
    ("coffee", "coffee_machine"),
    ("snack", "fridge"),
    ("fruit", "kitchen_island"),
    ("lounge", "sofa"),
    ("spin", "swivel_chair"),
    ("puzzle", "coffee_table"),
    ("music", "music_player"),
    ("stargaze", "glass_wall"),
    ("plants", "plant_wall"),
    ("handheld", "armchair"),
    ("read", "bookshelf"),
    ("wine", "wine_corner"),
    ("wardrobe", "wardrobe"),
    ("mirror", "mirror"),
    ("aquarium", "aquarium"),
    ("swing", "hanging_chair"),
    ("telescope", "telescope"),
    ("laundry", "washing_machine"),
    ("chess", "chess_table"),
    ("planet", "planet_model"),
    ("gallery", "gallery"),
    ("garden", "garden_bench"),
    ("water_wall", "water_wall"),
    ("showcase", "showcase"),
    ("sculpture", "sculpture"),
    ("window_seat", "window_seat"),
    ("bench", "bench"),
    ("console", "console"),
    ("planter", "planter"),
    ("tv", "tv"),
];

pub const ASKED: [(&str, &str); 1] = [(NAP, NAP_SEATS[0])];

pub const STOPS: [(&str, &[(&str, bool)]); 4] = [
    ("eat", &[("synthesizer_food", false), ("dining_table", false)]),
    ("read", &[("bookshelf", false), ("armchair", false), ("bookshelf", false)]),
    ("wine", &[("wine_corner", false), ("wine_corner", true)]),
    ("chess", &[("chess_table", false), ("chess_table", true)]),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Class {
    Need(usize),
    Leisure,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Kind {
    pub name: &'static str,
    pub class: Class,
    pub item: &'static str,
    pub short: bool,
}

pub fn kinds() -> impl Iterator<Item = Kind> {
    let life = LIFE.iter().map(|(name, need, item, short)| Kind {
        name,
        class: Class::Need(needs::index(need).unwrap_or(0)),
        item,
        short: *short,
    });
    let leisure = LEISURE.iter().map(|(name, item)| Kind {
        name,
        class: Class::Leisure,
        item,
        short: false,
    });
    let asked = ASKED.iter().map(|(name, item)| Kind {
        name,
        class: Class::Leisure,
        item,
        short: false,
    });
    life.chain(leisure).chain(asked)
}

pub fn kind(name: &str) -> Option<Kind> {
    kinds().find(|k| k.name == name)
}

pub fn affects(name: &str) -> &'static str {
    match kind(name).map(|k| k.class) {
        Some(Class::Need(n)) => needs::KEYS[n],
        _ => NONE_AFFECTED,
    }
}

pub fn is_leisure(name: &str) -> bool {
    kind(name).is_some_and(|k| k.class == Class::Leisure)
}

pub fn variant(name: &str) -> Option<&'static str> {
    EXERCISES.iter().map(|(v, _)| *v).find(|v| *v == name)
}

pub fn variant_key(name: &str) -> &'static str {
    if name == MUSIC {
        TRACK_KEY
    } else {
        EXERCISE
    }
}

pub fn music_pick(asked: Option<&str>, seed: i64) -> Option<&'static str> {
    if let Some(t) = asked.and_then(crate::music::track) {
        return Some(t.id.as_str());
    }
    let pool: Vec<&'static crate::music::Track> = match asked.and_then(crate::music::genre) {
        Some(g) => crate::music::of_genre(g),
        None => crate::music::player().collect(),
    };
    let n = pool.len();
    (n > 0).then(|| pool[(seed.unsigned_abs() as usize).wrapping_mul(2_654_435_761) % n].id.as_str())
}

pub fn item_of(name: &str, variant: Option<&str>) -> Option<&'static str> {
    if name == EXERCISE {
        let v = variant?;
        return EXERCISES.iter().find(|(e, _)| *e == v).map(|(_, item)| *item);
    }
    if name == NAP {
        return variant.and_then(|v| NAP_SEATS.iter().copied().find(|s| *s == v)).or(Some(NAP_SEATS[0]));
    }
    kind(name).map(|k| k.item)
}

pub fn anim_of(name: &str, variant: Option<&str>) -> String {
    match variant {
        Some(v) if name == EXERCISE || name == NAP => format!("{name}.{v}"),
        _ => name.to_string(),
    }
}

pub fn base_ms(name: &str) -> u64 {
    if name == NAP {
        return RULES.nap_minutes * 60 * 1000;
    }
    LIFE_MS
        .iter()
        .chain(LEISURE_MS.iter())
        .find(|(k, _)| *k == name)
        .map(|(_, ms)| *ms)
        .unwrap_or(0)
}

pub fn gain_ms(name: &str, rules: &Rules) -> Option<u64> {
    match name {
        SLEEP => Some(rules.sleep_full_ms),
        EXERCISE => Some(rules.exercise_full_ms),
        _ => None,
    }
}

pub fn minutes_range(name: &str, rules: &Rules) -> Option<(u64, u64)> {
    match name {
        SLEEP => Some((rules.minutes_min, rules.sleep_minutes_max)),
        EXERCISE => Some((rules.minutes_min, rules.exercise_minutes_max)),
        NAP => Some((rules.nap_minutes_min, rules.nap_minutes_max)),
        _ => None,
    }
}

pub fn planned_ms(name: &str, minutes: Option<u64>, rules: &Rules) -> u64 {
    match (minutes_range(name, rules), minutes) {
        (Some(_), Some(m)) => m * 60 * 1000,
        _ => base_ms(name),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LifeSettings {
    pub decay_ms: [u64; COUNT],
    pub forced_below: u64,
    pub leisure: bool,
    pub gap_min_ms: u64,
    pub gap_max_ms: u64,
}

impl LifeSettings {
    pub fn defaults(rules: &Rules) -> LifeSettings {
        LifeSettings {
            decay_ms: needs::default_decay(),
            forced_below: rules.forced_below,
            leisure: true,
            gap_min_ms: rules.leisure_gap_min_ms,
            gap_max_ms: rules.leisure_gap_max_ms,
        }
    }
}

impl Default for LifeSettings {
    fn default() -> Self {
        LifeSettings::defaults(&crate::rules::RULES)
    }
}

pub fn random_below(n: usize) -> usize {
    if n == 0 {
        return 0;
    }
    (uuid::Uuid::new_v4().as_u128() % n as u128) as usize
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Seeded(pub u64);

impl Seeded {
    pub fn new(seed: u64, world: i64) -> Seeded {
        Seeded(seed ^ (world as u64).wrapping_mul(0x2545_f491_4f6c_dd1d))
    }

    pub fn slot(seed: u64, world: i64, slot: i64) -> Seeded {
        Seeded::new(seed ^ (slot as u64).wrapping_mul(0xd6e8_feb8_6659_fd93), world)
    }

    pub fn roll(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }

    pub fn below(&mut self, n: usize) -> usize {
        if n == 0 {
            return 0;
        }
        (self.roll() % n as u64) as usize
    }

    pub fn weighted<T: Copy>(&mut self, choices: &[(T, u64)]) -> Option<T> {
        let total: u64 = choices.iter().map(|(_, w)| *w).sum();
        if total == 0 {
            return None;
        }
        let mut roll = self.roll() % total;
        for (choice, weight) in choices {
            if roll < *weight {
                return Some(*choice);
            }
            roll -= weight;
        }
        None
    }
}

pub fn day_part(hour: u32) -> usize {
    crate::rules::DAY_PARTS.iter().position(|(from, to)| hour >= *from && hour < *to).unwrap_or(0)
}

pub fn leisure_weight(name: &str, hour: u32) -> u64 {
    crate::rules::LEISURE_WEIGHTS
        .iter()
        .find(|(k, _)| *k == name)
        .map(|(_, w)| u64::from(w[day_part(hour)]))
        .unwrap_or(1)
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Recent {
    pub kinds: std::collections::VecDeque<&'static str>,
    pub spots: std::collections::VecDeque<String>,
    pub rooms: std::collections::VecDeque<String>,
}

impl Recent {
    pub fn push(&mut self, kind: &'static str, spot: &Item, rules: &Rules) {
        fn keep<T>(list: &mut std::collections::VecDeque<T>, item: T, most: usize) {
            list.push_back(item);
            while list.len() > most {
                list.pop_front();
            }
        }
        keep(&mut self.kinds, kind, rules.leisure_repeat_window);
        keep(&mut self.spots, spot.id.clone(), rules.leisure_spot_window);
        if self.rooms.back() != Some(&spot.room) {
            keep(&mut self.rooms, spot.room.clone(), rules.leisure_rooms_window);
        }
    }
}

pub fn pick_pastime(rng: &mut Seeded, recent: &Recent, hour: u32, rules: &Rules) -> Option<(&'static str, &'static Item)> {
    let mut choices: Vec<((&'static str, &'static Item), u64)> = Vec::new();
    for (name, item) in LEISURE.iter() {
        if recent.kinds.contains(name) {
            continue;
        }
        let base = leisure_weight(name, hour);
        let spots: Vec<&'static Item> = copies(item).into_iter().filter(|c| !recent.spots.contains(&c.id)).collect();
        if spots.is_empty() || base == 0 {
            continue;
        }
        let spot = spots[rng.below(spots.len())];
        let room = if recent.rooms.back() == Some(&spot.room) {
            rules.leisure_same_room_permille
        } else if recent.rooms.contains(&spot.room) {
            rules.leisure_recent_room_permille
        } else {
            1000
        };
        choices.push(((*name, spot), base * room));
    }
    let elsewhere = choices.iter().any(|((_, spot), _)| recent.rooms.back() != Some(&spot.room));
    if elsewhere {
        choices.retain(|((_, spot), _)| recent.rooms.back() != Some(&spot.room));
    }
    rng.weighted(&choices)
}

pub fn pick_leisure(last: Option<&str>, roll: usize) -> &'static str {
    let choices: Vec<&'static str> = LEISURE.iter().map(|(k, _)| *k).filter(|k| Some(*k) != last).collect();
    choices[roll % choices.len()]
}

pub fn spots_of(name: &str, variant: Option<&str>) -> Vec<&'static Item> {
    if name == NAP && variant.is_none() {
        return NAP_SEATS.iter().flat_map(|kind| copies(kind)).collect();
    }
    item_of(name, variant).map(copies).unwrap_or_default()
}

pub fn copies(item: &str) -> Vec<&'static Item> {
    house().raw.items.iter().filter(|i| i.item == item).collect()
}

pub fn stops(name: &str, copy: &Item) -> Vec<Point> {
    let Some((_, list)) = STOPS.iter().find(|(k, _)| *k == name) else {
        return vec![point(copy.stand)];
    };
    list.iter()
        .filter_map(|(item, alt)| {
            let found = if *item == copy.item { Some(copy) } else { copies(item).first().copied() }?;
            Some(match (alt, &found.alt) {
                (true, Some(a)) => point(a.stand),
                _ => point(found.stand),
            })
        })
        .collect()
}

fn civil(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

pub fn iso(ms: i64) -> String {
    let days = ms.div_euclid(86_400_000);
    let rest = ms.rem_euclid(86_400_000);
    let (y, m, d) = civil(days);
    let (h, min, s, milli) = (rest / 3_600_000, rest / 60_000 % 60, rest / 1000 % 60, rest % 1000);
    format!("{y:04}-{m:02}-{d:02}T{h:02}:{min:02}:{s:02}.{milli:03}Z")
}

pub fn parse_iso(text: &str) -> Option<i64> {
    let text = text.trim();
    let (date, time) = match text.split_once(['T', 't', ' ']) {
        Some((d, t)) => (d, t),
        None => (text, "00:00:00Z"),
    };
    let mut parts = date.split('-');
    let y: i64 = parts.next()?.parse().ok()?;
    let m: i64 = parts.next()?.parse().ok()?;
    let d: i64 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    let (clock, offset) = match time.find(['Z', 'z', '+', '-']) {
        Some(i) => time.split_at(i),
        None => (time, ""),
    };
    let mut hms = clock.split(':');
    let h: i64 = hms.next()?.parse().ok()?;
    let min: i64 = hms.next().unwrap_or("0").parse().ok()?;
    let sec: f64 = hms.next().unwrap_or("0").parse().ok()?;
    if h > 23 || min > 59 || !(0.0..61.0).contains(&sec) {
        return None;
    }
    let shift = match offset.chars().next() {
        None | Some('Z') | Some('z') => 0,
        Some(sign) => {
            let rest = &offset[1..];
            let (oh, om) = rest.split_once(':').unwrap_or((rest.get(..2)?, rest.get(2..).unwrap_or("0")));
            let total = oh.parse::<i64>().ok()? * 60 + om.parse::<i64>().ok().unwrap_or(0);
            if sign == '-' {
                -total
            } else {
                total
            }
        }
    };
    let ms = days_from_civil(y, m, d) * 86_400_000 + h * 3_600_000 + min * 60_000 + (sec * 1000.0).round() as i64;
    Some(ms - shift * 60_000)
}

#[derive(Clone, Debug, PartialEq)]
pub struct Told {
    pub kind: String,
    pub status: String,
    pub forced: bool,
    pub engine: bool,
    pub ran_ms: i64,
    pub reason: Option<String>,
    pub variant: Option<String>,
    pub shown: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct NoteFacts {
    pub needs: Option<[f64; COUNT]>,
    pub since: Vec<Told>,
    pub interrupted: Option<Told>,
    pub leftovers: Vec<Told>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct NoteLines {
    pub tr: Vec<String>,
    pub en: Vec<String>,
}

pub fn capital_tr(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some('i') => format!("İ{}", chars.as_str()),
        Some('ı') => format!("I{}", chars.as_str()),
        Some(c) => format!("{}{}", c.to_uppercase(), chars.as_str()),
        None => String::new(),
    }
}

fn capital(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(c) => format!("{}{}", c.to_uppercase(), chars.as_str()),
        None => String::new(),
    }
}

fn fill(template: &str, past: &str, noun: &str, minutes: i64, reason: &str, place: &str) -> String {
    template
        .replace("{place}", place)
        .replace("{past}", past)
        .replace("{noun}", noun)
        .replace("{minutes}", &minutes.to_string())
        .replace("{reason}", reason)
}

fn reason_words(reason: Option<&str>) -> (&'static str, &'static str) {
    match reason {
        Some("closed") => life_words(LifeWords::ReasonClosed),
        Some("cancelled") => life_words(LifeWords::ReasonCancelled),
        _ => life_words(LifeWords::ReasonCut),
    }
}

fn watched_lines(t: &Told, words: Option<LifeWords>) -> Option<Vec<(String, String)>> {
    if t.kind != TV || t.status != "done" || words.is_some() {
        return None;
    }
    let lines = crate::tv::watched(t.variant.as_deref()?, t.shown.as_deref())?;
    let (tt, te) = life_words(if t.forced { LifeWords::Forced } else { LifeWords::Done });
    Some(
        lines
            .into_iter()
            .enumerate()
            .map(|(k, (tr, en))| {
                if k == 0 {
                    (capital_tr(&fill(tt, &tr, "", 0, "", "")), capital(&fill(te, &en, "", 0, "", "")))
                } else {
                    (tr, en)
                }
            })
            .collect(),
    )
}

fn told_lines(t: &Told, words: Option<LifeWords>) -> Vec<(String, String)> {
    watched_lines(t, words).unwrap_or_else(|| told_line(t, words).into_iter().collect())
}

fn told_line(t: &Told, words: Option<LifeWords>) -> Option<(String, String)> {
    let p = phrase_of(&t.kind)?;
    let timed = gain_ms(&t.kind, &crate::rules::RULES).is_some() || t.kind == NAP;
    let minutes = ((t.ran_ms as f64) / 60_000.0).round().max(1.0) as i64;
    let words = words.unwrap_or(match (t.status.as_str(), t.forced, timed) {
        ("done", true, true) => LifeWords::ForcedMinutes,
        ("done", true, false) => LifeWords::Forced,
        ("done", false, true) => LifeWords::Minutes,
        ("done", false, false) => LifeWords::Done,
        ("cancelled", _, _) => LifeWords::Cancelled,
        _ => LifeWords::Cut,
    });
    let words = match (t.kind == NAP, words) {
        (true, LifeWords::Minutes) => LifeWords::Napped,
        (true, LifeWords::Cut | LifeWords::Interrupted) => LifeWords::Woke,
        (_, w) => w,
    };
    let (rt, re) = reason_words(t.reason.as_deref());
    let (tt, te) = life_words(words);
    let (pt, pe) = nap_place(t.variant.as_deref());
    let track = (t.kind == MUSIC && t.status != "cancelled")
        .then(|| t.variant.as_deref().and_then(crate::music::track))
        .flatten();
    let heard = track.map(|m| music_words(m.genre.as_deref().unwrap_or(""), &m.title, &m.artist));
    let (past, noun) = match &heard {
        Some(((ptr, pen), (ntr, nen))) => ((ptr.as_str(), pen.as_str()), (ntr.as_str(), nen.as_str())),
        None => (p.past, p.noun),
    };
    let tr = fill(tt, past.0, noun.0, minutes, rt, pt);
    let en = fill(te, past.1, noun.1, minutes, re, pe);
    Some((capital_tr(&tr), capital(&en)))
}

pub fn told_since(all: &[Told]) -> Vec<Told> {
    let last_idle = all.iter().rposition(|t| t.engine);
    all.iter()
        .enumerate()
        .filter(|(n, t)| !t.engine || Some(*n) == last_idle)
        .map(|(_, t)| t.clone())
        .collect()
}

pub fn note_lines(facts: &NoteFacts, rules: &Rules) -> NoteLines {
    let mut lines = NoteLines::default();
    let mut push = |pair: Option<(String, String)>| {
        if let Some((tr, en)) = pair {
            lines.tr.push(tr);
            lines.en.push(en);
        }
    };
    if let Some(values) = &facts.needs {
        let (tr, en) = needs::sentences(values, rules);
        for pair in tr.into_iter().zip(en) {
            push(Some(pair));
        }
    }
    for t in told_since(&facts.since) {
        for pair in told_lines(&t, None) {
            push(Some(pair));
        }
    }
    if let Some(t) = &facts.interrupted {
        let words = if t.status == "cut" || t.status == "cancelled" {
            LifeWords::Interrupted
        } else {
            LifeWords::Awaited
        };
        push(told_line(t, Some(words)));
    }
    for t in &facts.leftovers {
        push(told_line(t, Some(LifeWords::Leftover)));
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::RULES;

    #[test]
    fn music_tells_the_genre_track_and_artist_it_played_in_turkish_and_english() {
        let t = crate::music::of_genre("jazz")[0];
        let mut done = told(MUSIC, "done", false, false, 45_000);
        done.variant = Some(t.id.clone());
        let lines = note_lines(
            &NoteFacts {
                since: vec![done.clone()],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(lines.tr, vec![format!("Salonda caz dinledim: {}, {}.", t.title, t.artist)]);
        assert_eq!(lines.en, vec![format!("I listened to jazz in the salon: {}, {}.", t.title, t.artist)]);
        let c = crate::music::of_genre("classical")[0];
        let mut classical = done.clone();
        classical.variant = Some(c.id.clone());
        let lines = note_lines(
            &NoteFacts {
                since: vec![classical],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(lines.tr, vec![format!("Salonda klasik müzik dinledim: {}, {}.", c.title, c.artist)]);
        let mut cut = done.clone();
        cut.status = "cut".into();
        let lines = note_lines(
            &NoteFacts {
                interrupted: Some(cut),
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(lines.tr, vec![format!("Bu iş gelince salonda çalan {} yarıda kaldı.", t.title)]);
        assert_eq!(lines.en, vec![format!("This job cut the {} playing in the salon short.", t.title)]);
        let mut queued = done.clone();
        queued.status = "cancelled".into();
        let lines = note_lines(
            &NoteFacts {
                since: vec![queued],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(lines.tr, vec!["Sıradaki müzik ve dans iptal oldu.".to_string()]);
        let plain = told(MUSIC, "done", false, false, 45_000);
        let lines = note_lines(
            &NoteFacts {
                since: vec![plain],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(lines.tr, vec!["Müzik açıp dans ettim.".to_string()]);
    }

    #[test]
    fn music_keeps_a_named_track_draws_from_an_asked_genre_and_otherwise_picks_any_track() {
        let t = crate::music::of_genre("folk")[1];
        assert_eq!(music_pick(Some(&t.id), 7), Some(t.id.as_str()));
        for seed in 0..40 {
            let jazz = crate::music::track(music_pick(Some("jazz"), seed).unwrap()).unwrap();
            assert_eq!(jazz.genre.as_deref(), Some("jazz"));
            assert!(crate::music::track(music_pick(None, seed).unwrap()).is_some());
        }
        let spread: std::collections::HashSet<&str> = (0..200).filter_map(|s| music_pick(None, s)).collect();
        assert!(spread.len() > 20, "{}", spread.len());
        assert_eq!(variant_key(MUSIC), "track");
        assert_eq!(variant_key(EXERCISE), "exercise");
        assert_eq!(item_of(MUSIC, Some(&t.id)), Some("music_player"));
        assert_eq!(anim_of(MUSIC, Some(&t.id)), "music");
    }

    fn tv(status: &str, program: &str, shown: Option<String>) -> Told {
        Told {
            kind: TV.to_string(),
            status: status.to_string(),
            forced: false,
            engine: false,
            ran_ms: 120_000,
            reason: None,
            variant: Some(program.to_string()),
            shown,
        }
    }

    #[test]
    fn watching_tv_is_told_with_the_channel_and_the_program_and_the_news_that_was_on() {
        let since = |t: Told| NoteFacts {
            needs: None,
            since: vec![t],
            interrupted: None,
            leftovers: vec![],
        };
        let doc = note_lines(&since(tv("done", "okyanus_derinlikleri", None)), &RULES);
        assert_eq!(doc.tr, vec!["Belgesel kanalında Okyanus Derinlikleri'ni izledim.".to_string()]);
        assert_eq!(doc.en, vec!["I watched Ocean Depths on the documentary channel.".to_string()]);
        let news = crate::tv::Lines {
            tr: vec!["Robot «Atlas» işini bitirdi".into(), "Kolektif'te Ayşe ile bir odada yeni mesajlar var".into()],
            en: vec!["A robot finished “Atlas”".into(), "New messages in a Collective room with Ayşe".into()],
        };
        let shown = crate::tv::show_of("ana_haber", &news, 0).map(|s| s.stored());
        let told = note_lines(&since(tv("done", "ana_haber", shown)), &RULES);
        assert_eq!(
            told.tr,
            vec![
                "Haber kanalında Ana Haber'i izledim.".to_string(),
                "Haberlerde: Robot «Atlas» işini bitirdi; Kolektif'te Ayşe ile bir odada yeni mesajlar var.".to_string(),
            ]
        );
        assert_eq!(
            told.en[1],
            "On the news: A robot finished “Atlas”; New messages in a Collective room with Ayşe."
        );
        let cartoon = note_lines(&since(tv("done", "kup_kedi", None)), &RULES);
        assert_eq!(cartoon.tr, vec!["Çizgi film kanalında Küp Kedi'yi izledim.".to_string()]);
    }

    #[test]
    fn a_cut_tv_follows_the_same_interruption_words_as_every_pastime_and_changes_no_need() {
        let cut = note_lines(
            &NoteFacts {
                needs: None,
                since: vec![],
                interrupted: Some(tv("cut", "mac_gunu", None)),
                leftovers: vec![],
            },
            &RULES,
        );
        assert_eq!(cut.tr, vec!["Bu iş gelince televizyon izlemek yarıda kaldı.".to_string()]);
        assert_eq!(cut.en, vec!["This job cut watching TV short.".to_string()]);
        let early = note_lines(
            &NoteFacts {
                needs: None,
                since: vec![tv("cut", "mac_gunu", None)],
                interrupted: None,
                leftovers: vec![],
            },
            &RULES,
        );
        assert_eq!(early.tr, vec!["Televizyon izlemek yarıda kaldı.".to_string()]);
        assert_eq!(affects(TV), NONE_AFFECTED);
        assert!(is_leisure(TV));
        assert_eq!(item_of(TV, Some("okyanus_derinlikleri")), Some("tv"));
        assert_eq!(anim_of(TV, Some("okyanus_derinlikleri")), "tv");
    }

    fn told(kind: &str, status: &str, forced: bool, engine: bool, ran_ms: i64) -> Told {
        Told {
            kind: kind.into(),
            status: status.into(),
            forced,
            engine,
            ran_ms,
            reason: None,
            variant: None,
            shown: None,
        }
    }

    #[test]
    fn every_kind_has_one_item_in_the_layout_a_duration_and_a_phrase() {
        let all: Vec<Kind> = kinds().collect();
        assert_eq!(all.len(), 38);
        for k in &all {
            assert!(base_ms(k.name) > 0, "{}", k.name);
            assert!(phrase_of(k.name).is_some(), "{}", k.name);
            if k.name != EXERCISE {
                assert!(house().copies_of(k.item).next().is_some(), "{}: {}", k.name, k.item);
            }
        }
        for (v, item) in EXERCISES {
            assert!(house().copies_of(item).next().is_some(), "{v}");
            assert_eq!(item_of(EXERCISE, Some(v)), Some(item));
            assert_eq!(anim_of(EXERCISE, Some(v)), format!("exercise.{v}"));
        }
        assert_eq!(item_of(EXERCISE, None), None);
        assert_eq!(anim_of("coffee", None), "coffee");
    }

    #[test]
    fn needs_activities_affect_their_need_and_every_pastime_affects_none() {
        let pairs: Vec<(&str, &str)> = LIFE.iter().map(|(n, _, _, _)| (*n, affects(n))).collect();
        assert_eq!(
            pairs,
            [
                ("eat", "hunger"),
                ("drink", "thirst"),
                ("sleep", "sleep"),
                ("shower", "hygiene"),
                ("brush", "oral"),
                ("toilet", "toilet"),
                ("exercise", "movement")
            ]
        );
        for (name, _) in LEISURE {
            assert_eq!(affects(name), "none", "{name}");
            assert!(is_leisure(name));
        }
        let short: Vec<&str> = kinds().filter(|k| k.short).map(|k| k.name).collect();
        assert_eq!(short, ["drink", "shower", "brush", "toilet"]);
    }

    #[test]
    fn durations_follow_the_tables_and_minutes_only_count_for_sleep_and_exercise() {
        assert_eq!(planned_ms("eat", None, &RULES), 120_000);
        assert_eq!(planned_ms("drink", Some(9), &RULES), 15_000);
        assert_eq!(planned_ms("sleep", None, &RULES), 3_600_000);
        assert_eq!(planned_ms("sleep", Some(20), &RULES), 1_200_000);
        assert_eq!(planned_ms("exercise", Some(3), &RULES), 180_000);
        assert_eq!(planned_ms("read", None, &RULES), 120_000);
        assert_eq!(planned_ms("chess", None, &RULES), 90_000);
        assert_eq!(minutes_range("sleep", &RULES), Some((1, 60)));
        assert_eq!(minutes_range("exercise", &RULES), Some((1, 5)));
        assert_eq!(minutes_range("eat", &RULES), None);
    }

    #[test]
    fn multi_stop_moves_go_through_their_stops() {
        let food = house().copies_of("synthesizer_food").next().unwrap();
        let table = house().copies_of("dining_table").next().unwrap();
        assert_eq!(stops("eat", food), vec![point(food.stand), point(table.stand)]);
        let shelf = house().copies_of("bookshelf").next().unwrap();
        let chair = house().copies_of("armchair").next().unwrap();
        assert_eq!(stops("read", shelf), vec![point(shelf.stand), point(chair.stand), point(shelf.stand)]);
        let wine = house().copies_of("wine_corner").next().unwrap();
        assert_eq!(stops("wine", wine), vec![point(wine.stand), point(wine.alt.as_ref().unwrap().stand)]);
        let bench = house().copies_of("bench").nth(3).unwrap();
        assert_eq!(stops("bench", bench), vec![point(bench.stand)]);
    }

    #[test]
    fn times_go_out_and_come_in_as_iso_8601() {
        assert_eq!(iso(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(iso(1_797_993_000_123), "2026-12-23T02:30:00.123Z");
        assert_eq!(parse_iso("2026-12-23T02:30:00.123Z"), Some(1_797_993_000_123));
        assert_eq!(parse_iso("2026-12-23T05:30:00+03:00"), Some(1_797_993_000_000));
        assert_eq!(parse_iso("2026-12-23"), Some(1_797_984_000_000));
        assert_eq!(parse_iso("2024-02-29T23:59:59Z").map(iso).as_deref(), Some("2024-02-29T23:59:59.000Z"));
        assert_eq!(parse_iso("yarın"), None);
        assert_eq!(parse_iso("2026-13-01"), None);
    }

    #[test]
    fn a_forced_activity_is_told_as_the_agents_own_act() {
        let facts = NoteFacts {
            needs: None,
            since: vec![told("shower", "done", true, false, 60_000)],
            ..NoteFacts::default()
        };
        let lines = note_lines(&facts, &RULES);
        assert_eq!(lines.tr, ["Dayanamadım, gidip duş aldım."]);
        assert_eq!(lines.en, ["I couldn't hold out, so I took a shower."]);
        let slept = note_lines(
            &NoteFacts {
                since: vec![told("sleep", "done", true, false, 54 * 60_000)],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(slept.tr, ["Dayanamadım, gidip 54 dakika uyudum."]);
    }

    #[test]
    fn the_note_lists_needs_then_activities_with_only_the_last_engine_pastime_then_the_interruption_then_leftovers() {
        let facts = NoteFacts {
            needs: Some([100.0, 60.0, 40.0, 10.0, 80.0, 50.0, 25.0]),
            since: vec![
                told("coffee", "done", false, true, 45_000),
                told("eat", "done", false, false, 120_000),
                told("plants", "done", false, true, 30_000),
                told("read", "cut", false, false, 30_000),
                told("bench", "done", false, true, 30_000),
                told("drink", "cancelled", false, false, 0),
            ],
            interrupted: Some(told("sleep", "cut", false, false, 20 * 60_000)),
            leftovers: vec![Told {
                reason: Some("closed".into()),
                ..told("exercise", "cut", false, false, 60_000)
            }],
        };
        let lines = note_lines(&facts, &RULES);
        assert_eq!(
            lines.tr,
            [
                "Tokum.",
                "Biraz su içebilirim.",
                "Uykum var.",
                "Çok kirlendim.",
                "Ağzım tertemiz.",
                "Az tuvaletim var.",
                "Uzun süredir hareketsizim.",
                "Yemek yedim.",
                "Kitap okumak yarıda kaldı.",
                "Koridor bankında oturdum.",
                "Sıradaki su içmek iptal oldu.",
                "Bu iş gelince uyku yarıda kaldı.",
                "Yarım kalan: spor (evren kapandı)."
            ]
        );
        assert_eq!(lines.en[7], "I ate a meal.");
        assert_eq!(lines.en[9], "I sat on a corridor bench.");
        assert_eq!(lines.tr.len(), lines.en.len());
        let closed = note_lines(&NoteFacts::default(), &RULES);
        assert!(closed.tr.is_empty(), "a closed world gives no need sentences");
    }

    #[test]
    fn the_engine_never_picks_the_same_pastime_twice_in_a_row() {
        let mut last = None;
        let mut seen = std::collections::HashSet::new();
        for roll in 0..2000 {
            let next = pick_leisure(last, random_below(1000) + roll);
            assert_ne!(Some(next), last);
            seen.insert(next);
            last = Some(next);
        }
        assert_eq!(seen.len(), LEISURE.len(), "every pastime comes up");
        for (name, _) in LEISURE {
            for roll in 0..LEISURE.len() {
                assert_ne!(pick_leisure(Some(name), roll), name);
            }
        }
    }

    #[test]
    fn turkish_capitals_keep_the_dotted_i() {
        assert_eq!(capital_tr("iç bahçede oturdum."), "İç bahçede oturdum.");
        assert_eq!(capital_tr("ılık"), "Ilık");
        assert_eq!(capital_tr("şarap"), "Şarap");
    }

    #[test]
    fn a_nap_is_told_in_the_first_person_with_its_seat_and_minutes_and_a_cut_one_as_waking() {
        let nap = |status: &str, ran: i64, seat: &str| Told {
            variant: Some(seat.into()),
            ..told(NAP, status, false, false, ran)
        };
        let lines = note_lines(
            &NoteFacts {
                since: vec![
                    nap("done", 15 * 60_000, "sofa"),
                    nap("done", 10 * 60_000, "armchair"),
                    nap("cut", 3 * 60_000, "window_seat"),
                ],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(
            lines.tr,
            ["Kanepede 15 dakika kestirdim.", "Tekli koltukta 10 dakika kestirdim.", "Kestirirken uyandım."]
        );
        assert_eq!(
            lines.en,
            [
                "I napped on the sofa for 15 minutes.",
                "I napped in the armchair for 10 minutes.",
                "I woke up from my nap."
            ]
        );
        let woke = note_lines(
            &NoteFacts {
                interrupted: Some(nap("cut", 60_000, "hanging_chair")),
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(
            (woke.tr.as_slice(), woke.en.as_slice()),
            (
                ["Kestirirken uyandım.".to_string()].as_slice(),
                ["I woke up from my nap.".to_string()].as_slice()
            )
        );
        assert_eq!(affects(NAP), "none");
        assert!(is_leisure(NAP));
        assert_eq!(planned_ms(NAP, None, &RULES), RULES.nap_minutes * 60_000);
        assert_eq!(minutes_range(NAP, &RULES), Some((5, 30)));
        assert!(!LEISURE.iter().any(|(k, _)| *k == NAP), "the engine never naps on its own");
    }
}
