use serde::Serialize;
use ts_rs::TS;

use super::{physics, Archery, Arrow, Wind};
use crate::minigames::facts::Named;
use crate::minigames::{Game, Player};
use crate::rules::archery::{ARROWS, DISTANCE_M, FACE_CM, GUST, GUST_PERIODS_S, GUST_WEIGHTS, MATCH_POINTS, SPREAD_CM, WOBBLE_DEG};
use crate::text::archery::{archery_words, ArcheryWords};
use crate::text::minigames::{game_words, GameWords};
use crate::text::{fill, Lang};

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ArrowView {
    pub x: f64,
    pub y: f64,
    pub points: u32,
    pub inner: bool,
    pub at: i64,
    pub aim_x: f64,
    pub aim_y: f64,
    pub draw: f64,
    pub speed: f64,
    pub wind: f64,
    pub flight: f64,
    pub head: f64,
    pub push_x: f64,
    pub push_y: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct WindView {
    pub speed: f64,
    pub from: f64,
    pub gust: f64,
    pub phases: Vec<f64>,
    pub periods: Vec<f64>,
    pub weights: Vec<f64>,
    pub wobble: f64,
    pub elapsed: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct SetView {
    pub first: Player,
    pub owner: Vec<ArrowView>,
    pub engram: Vec<ArrowView>,
    pub totals: Vec<u32>,
    pub points: Option<Vec<u32>>,
    pub wind: WindView,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ShootOffView {
    pub owner: Vec<ArrowView>,
    pub engram: Vec<ArrowView>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct LastArrow {
    pub by: Player,
    pub arrow: ArrowView,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ArcheryView {
    pub sets: Vec<SetView>,
    pub points: Vec<u32>,
    pub totals: Vec<u32>,
    pub shoot_off: Option<ShootOffView>,
    pub wind: WindView,
    pub last: Option<LastArrow>,
    pub arrows: u32,
    pub to_win: u32,
    pub distance: f64,
    pub face: f64,
}

fn arrow_view(a: &Arrow) -> ArrowView {
    ArrowView {
        x: a.x,
        y: a.y,
        points: a.points,
        inner: a.inner,
        at: a.at,
        aim_x: a.loosed.aim_x,
        aim_y: a.loosed.aim_y,
        draw: a.loosed.draw,
        speed: a.loosed.speed,
        wind: a.loosed.wind,
        flight: a.loosed.flight,
        head: a.loosed.head,
        push_x: a.loosed.push_x,
        push_y: a.loosed.push_y,
    }
}

fn wind_view(w: &Wind, now: i64) -> WindView {
    WindView {
        speed: w.speed,
        from: w.from,
        gust: GUST,
        phases: w.phases.to_vec(),
        periods: GUST_PERIODS_S.to_vec(),
        weights: GUST_WEIGHTS.to_vec(),
        wobble: WOBBLE_DEG,
        elapsed: (now - w.since).max(0),
    }
}

fn last_arrow(a: &Archery) -> Option<(usize, Arrow)> {
    let mut best: Option<(usize, Arrow)> = None;
    let mut consider = |seat: usize, arrow: &Arrow| {
        if best.as_ref().is_none_or(|(_, b)| arrow.at >= b.at) {
            best = Some((seat, *arrow));
        }
    };
    let pools = a.sets.iter().map(|s| &s.arrows).chain(a.shoot_off.iter());
    for arrows in pools {
        for (seat, seated) in arrows.iter().enumerate() {
            if let Some(x) = seated.last() {
                consider(seat, x);
            }
        }
    }
    best
}

pub fn view(game: &Game, a: &Archery) -> ArcheryView {
    let now = crate::db::now_ms();
    let owner = game.index_of(Player::Owner);
    let engram = 1 - owner;
    ArcheryView {
        sets: a
            .sets
            .iter()
            .map(|s| SetView {
                first: game.player_at(s.first),
                owner: s.arrows[owner].iter().map(arrow_view).collect(),
                engram: s.arrows[engram].iter().map(arrow_view).collect(),
                totals: vec![s.total(owner), s.total(engram)],
                points: s.points.map(|p| vec![p[owner], p[engram]]),
                wind: wind_view(&s.wind, now),
            })
            .collect(),
        points: vec![a.points[owner], a.points[engram]],
        totals: vec![a.totals[owner], a.totals[engram]],
        shoot_off: a.shoot_off.as_ref().map(|o| ShootOffView {
            owner: o[owner].iter().map(arrow_view).collect(),
            engram: o[engram].iter().map(arrow_view).collect(),
        }),
        wind: wind_view(&a.wind(), now),
        last: last_arrow(a).map(|(seat, arrow)| LastArrow {
            by: game.player_at(seat),
            arrow: arrow_view(&arrow),
        }),
        arrows: ARROWS as u32,
        to_win: MATCH_POINTS,
        distance: DISTANCE_M,
        face: FACE_CM * 2.0,
    }
}

pub fn arrow_text(a: &Arrow) -> String {
    format!("{}{} ({:.1}, {:.1})", a.points, if a.inner { " X" } else { "" }, a.x, a.y)
}

fn list(arrows: &[Arrow]) -> String {
    if arrows.is_empty() {
        "-".into()
    } else {
        arrows.iter().map(arrow_text).collect::<Vec<_>>().join(", ")
    }
}

fn direction(from: f64) -> ArcheryWords {
    let f = from.rem_euclid(360.0);
    if !(45.0..315.0).contains(&f) {
        ArcheryWords::FromFront
    } else if f < 135.0 {
        ArcheryWords::FromRight
    } else if f < 225.0 {
        ArcheryWords::FromBehind
    } else {
        ArcheryWords::FromLeft
    }
}

fn one(v: f64, lang: Lang) -> String {
    let s = format!("{v:.1}");
    if lang == Lang::Tr {
        s.replace('.', ",")
    } else {
        s
    }
}

pub fn lines(game: &Game, a: &Archery, n: &Named) -> Vec<String> {
    let lang = n.lang;
    let now = crate::db::now_ms();
    let me = game.index_of(Player::Engram);
    let them = 1 - me;
    let p = |words: ArcheryWords, extra: &[(&str, &str)]| {
        let mut values = vec![("person", n.person)];
        values.extend_from_slice(extra);
        fill(lang.pick(archery_words(words)), &values)
    };
    let full = physics::speed_of(1.0);
    let low = physics::low_cm(physics::speed_of(0.99));
    let mut out = vec![
        p(ArcheryWords::Rules, &[]),
        p(
            ArcheryWords::Mechanics,
            &[
                ("low", &format!("{low:.0}")),
                ("flight", &one(physics::flight(full), lang)),
                ("drift", &one(physics::drift_cm(full, 1.0), lang)),
                ("head", &one(-physics::push_cm(full, physics::Air { cross: 0.0, head: 1.0 }).1, lang)),
                ("spread", &SPREAD_CM.0.to_string()),
            ],
        ),
    ];
    let w = a.wind();
    if w.speed < 0.05 {
        out.push(p(ArcheryWords::Calm, &[]));
    } else {
        let (speed_now, _) = w.at(now);
        let (low, high) = w.gusts();
        out.push(p(
            ArcheryWords::Wind,
            &[
                ("speed", &one(w.speed, lang)),
                ("dir", lang.pick(archery_words(direction(w.from)))),
                ("deg", &format!("{:.0}", w.from)),
                ("gust", &format!("{:.0}", GUST * 100.0)),
                ("low", &one(low, lang)),
                ("high", &one(high, lang)),
                ("wobble", &format!("{WOBBLE_DEG:.0}")),
                ("now", &one(speed_now, lang)),
            ],
        ));
        let mean = w.mean_air();
        let air = w.air(now);
        out.push(p(
            ArcheryWords::WindParts,
            &[
                ("cross", &one(mean.cross, lang)),
                (
                    "side",
                    lang.pick(archery_words(if mean.cross < 0.0 {
                        ArcheryWords::TowardLeft
                    } else {
                        ArcheryWords::TowardRight
                    })),
                ),
                ("along", &one(mean.head, lang)),
                (
                    "along_dir",
                    lang.pick(archery_words(if mean.head < 0.0 { ArcheryWords::Tailwind } else { ArcheryWords::Headwind })),
                ),
                ("cross_now", &one(air.cross, lang)),
                ("along_now", &one(air.head, lang)),
            ],
        ));
    }
    out.push(p(
        ArcheryWords::Points,
        &[
            ("mine", &a.points[me].to_string()),
            ("theirs", &a.points[them].to_string()),
            ("mine_total", &a.totals[me].to_string()),
            ("their_total", &a.totals[them].to_string()),
        ],
    ));
    if let Some(o) = &a.shoot_off {
        out.push(p(ArcheryWords::ShootOff, &[("mine", &list(&o[me])), ("theirs", &list(&o[them]))]));
    } else if let Some(s) = a.sets.last() {
        out.push(p(
            ArcheryWords::Set,
            &[
                ("n", &a.sets.len().to_string()),
                ("mine", &list(&s.arrows[me])),
                ("theirs", &list(&s.arrows[them])),
            ],
        ));
    }
    if let Some((seat, arrow)) = last_arrow(a) {
        let who = if game.player_at(seat) == Player::Engram {
            lang.pick(game_words(GameWords::You)).to_string()
        } else {
            n.person.to_string()
        };
        out.push(p(ArcheryWords::Last, &[("who", &who), ("arrow", &arrow_text(&arrow))]));
        let l = arrow.loosed;
        out.push(p(
            ArcheryWords::LastPush,
            &[
                ("aim_x", &format!("{:.1}", l.aim_x)),
                ("aim_y", &format!("{:.1}", l.aim_y)),
                ("push_x", &format!("{:.1}", l.push_x)),
                ("push_y", &format!("{:.1}", l.push_y)),
            ],
        ));
    }
    out
}

pub fn shot_text(a: &Archery) -> String {
    last_arrow(a).map(|(_, x)| arrow_text(&x)).unwrap_or_default()
}

pub fn last_move(game: &Game, a: &Archery) -> Option<(Player, String)> {
    last_arrow(a).map(|(seat, x)| (game.player_at(seat), arrow_text(&x)))
}

pub fn stage(game: &Game, a: &Archery) -> crate::protocol::ArcheryStage {
    use crate::protocol::{ArcheryStage, ArrowStage};
    let owner = game.index_of(Player::Owner);
    let engram = 1 - owner;
    let ends: Vec<&[Vec<Arrow>; 2]> = a.sets.iter().map(|s| &s.arrows).chain(a.shoot_off.iter()).collect();
    let mut shots: Vec<(usize, bool, &Arrow)> = Vec::new();
    for (end, arrows) in ends.iter().enumerate() {
        for seat in [owner, engram] {
            shots.extend(arrows[seat].iter().map(|x| (end, seat == engram, x)));
        }
    }
    shots.sort_by_key(|(_, _, x)| x.at);
    let keep = ends.len().saturating_sub(crate::rules::archery::STAGE_ENDS);
    let mm = |cm: f64| (cm * 10.0).round() as i32;
    ArcheryStage {
        game: game.id,
        from: game.created_at,
        over: a.over() || game.status == crate::minigames::GameStatus::Over,
        next_engram: matches!(game.status, crate::minigames::GameStatus::Playing | crate::minigames::GameStatus::Ready) && game.turn() == Some(Player::Engram),
        face_mm: mm(FACE_CM * 2.0),
        arrows: shots
            .iter()
            .enumerate()
            .filter(|(_, (end, _, _))| *end >= keep)
            .map(|(index, (end, mine, x))| ArrowStage {
                engram: *mine,
                index: index as u32,
                end: *end as u32,
                x_mm: mm(x.x),
                y_mm: mm(x.y),
                at: x.at,
                flight_ms: (x.loosed.flight * 1000.0).round().max(0.0) as u32,
            })
            .collect(),
    }
}
