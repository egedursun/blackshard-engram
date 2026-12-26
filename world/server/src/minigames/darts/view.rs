use serde::Serialize;
use ts_rs::TS;

use super::{Darts, Hit, Ring, Visit};
use crate::minigames::facts::Named;
use crate::minigames::{Game, Player};
use crate::rules::darts::{BULL_HEIGHT_M, GRAVITY, OCHE_M, RELEASE_HEIGHT_M, RELEASE_M, SCATTER_MM};
use crate::text::darts::{dart_words, DartWords};
use crate::text::minigames::{game_words, GameWords};
use crate::text::{fill, Lang};

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct DartView {
    pub x: f64,
    pub y: f64,
    pub points: u32,
    pub ring: String,
    pub number: u32,
    pub at: i64,
    pub aim_x: f64,
    pub aim_y: f64,
    pub speed: f64,
    pub pitch: f64,
    pub yaw: f64,
    pub flight: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct DartVisit {
    pub by: Player,
    pub hits: Vec<DartView>,
    pub bust: bool,
    pub scored: u32,
    pub left: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct DartsView {
    pub start: u32,
    pub left: Vec<u32>,
    pub darts: Vec<u32>,
    pub averages: Vec<f64>,
    pub visit: Vec<DartView>,
    pub visits: Vec<DartVisit>,
    pub last: Option<DartVisit>,
    pub release: Vec<f64>,
}

pub fn label(h: &Hit, lang: Lang) -> String {
    match h.ring {
        Ring::Bull => "bull".to_string(),
        Ring::OuterBull => "25".to_string(),
        Ring::Miss => lang.pick(dart_words(DartWords::Miss)).to_string(),
        Ring::Triple => format!("T{}", h.number),
        Ring::Double => format!("D{}", h.number),
        Ring::Single => format!("S{}", h.number),
    }
}

pub fn dart_text(h: &Hit, lang: Lang) -> String {
    format!("{} = {} ({:.0}, {:.0})", label(h, lang), h.points, h.x, h.y)
}

fn list(hits: &[Hit], lang: Lang) -> String {
    if hits.is_empty() {
        "-".into()
    } else {
        hits.iter().map(|h| dart_text(h, lang)).collect::<Vec<_>>().join(", ")
    }
}

fn dart_view(h: &Hit) -> DartView {
    DartView {
        x: h.x,
        y: h.y,
        points: h.points,
        ring: crate::minigames::serde_plain(&h.ring),
        number: h.number,
        at: h.at,
        aim_x: h.thrown.aim_x,
        aim_y: h.thrown.aim_y,
        speed: h.thrown.speed,
        pitch: h.thrown.pitch,
        yaw: h.thrown.yaw,
        flight: h.thrown.flight,
    }
}

pub fn effective(game: &Game, d: &Darts) -> Darts {
    if d.visits.is_empty() && d.visit.is_empty() {
        let start = game.options.start.unwrap_or(crate::rules::minigames::DART_START);
        if start != d.start {
            return Darts::starting(d.turn, start);
        }
    }
    d.clone()
}

fn pending(d: &Darts, seat: usize) -> u32 {
    if d.turn == seat {
        d.left[seat].saturating_sub(d.visit.iter().map(|h| h.points).sum())
    } else {
        d.left[seat]
    }
}

fn visit_view(game: &Game, v: &Visit, left: u32) -> DartVisit {
    DartVisit {
        by: game.player_at(v.by),
        hits: v.hits.iter().map(dart_view).collect(),
        bust: v.bust,
        scored: v.scored(),
        left,
    }
}

pub fn view(game: &Game, raw: &Darts) -> DartsView {
    let d = effective(game, raw);
    let owner = game.index_of(Player::Owner);
    let engram = 1 - owner;
    let mut running = [d.start, d.start];
    let visits: Vec<DartVisit> = d
        .visits
        .iter()
        .map(|v| {
            running[v.by] = running[v.by].saturating_sub(v.scored());
            visit_view(game, v, running[v.by])
        })
        .collect();
    DartsView {
        start: d.start,
        left: vec![pending(&d, owner), pending(&d, engram)],
        darts: vec![d.darts_of(owner) as u32, d.darts_of(engram) as u32],
        averages: vec![d.average(owner), d.average(engram)],
        visit: d.visit.iter().map(dart_view).collect(),
        last: visits.last().cloned(),
        visits,
        release: vec![OCHE_M, RELEASE_M, RELEASE_HEIGHT_M, BULL_HEIGHT_M, GRAVITY],
    }
}

pub fn lines(game: &Game, raw: &Darts, n: &Named) -> Vec<String> {
    let d = effective(game, raw);
    let lang = n.lang;
    let me = game.index_of(Player::Engram);
    let them = 1 - me;
    let p = |words: DartWords, extra: &[(&str, &str)]| {
        let mut values = vec![("person", n.person)];
        values.extend_from_slice(extra);
        fill(lang.pick(dart_words(words)), &values)
    };
    let who = |i: usize| {
        if game.player_at(i) == Player::Engram {
            lang.pick(game_words(GameWords::You)).to_string()
        } else {
            n.person.to_string()
        }
    };
    let mut out = vec![
        p(DartWords::Rules, &[("start", &d.start.to_string())]),
        p(DartWords::Mechanics, &[("sx", &SCATTER_MM.0.to_string()), ("sy", &SCATTER_MM.1.to_string())]),
        p(
            DartWords::Left,
            &[("mine", &pending(&d, me).to_string()), ("theirs", &pending(&d, them).to_string())],
        ),
    ];
    if d.turn == me {
        out.push(p(DartWords::Visit, &[("hits", &list(&d.visit, lang))]));
    }
    if let Some(v) = d.visits.last() {
        let mut hits = list(&v.hits, lang);
        if v.bust {
            hits.push_str(&format!(" ({})", lang.pick(dart_words(DartWords::Bust))));
        }
        out.push(p(DartWords::Last, &[("who", &who(v.by)), ("hits", &hits)]));
    }
    out
}

pub fn shot_text(d: &Darts, lang: Lang) -> String {
    d.visit
        .last()
        .or_else(|| d.visits.last().and_then(|v| v.hits.last()))
        .map(|h| dart_text(h, lang))
        .unwrap_or_default()
}

pub fn last_move(game: &Game, d: &Darts, lang: Lang) -> Option<(Player, String)> {
    d.visits.last().map(|v| (game.player_at(v.by), list(&v.hits, lang)))
}
