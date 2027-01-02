//! What beer pong shows: the pane's view of both racks and every throw, the engram's turn facts (tr and en, facts
//! only), the short text of a throw, and the World's stage (the terrace table's cups and the balls in flight).

use serde::Serialize;
use ts_rs::TS;

use super::{physics, Cup, Landing, Pong, Rack, Then, Throw};
use crate::minigames::facts::Named;
use crate::minigames::{Game, GameStatus, Player};
use crate::rules::pong::{triangle, BACK_MM, CLEAN_MM, CUPS, CUP_RIM_MM, ENGRAM_NOISE, RELEASE_BACK_M, SPEED_MAX, SPEED_MIN, SPEED_NATURAL, TABLE_M};
use crate::text::pong::{pong_words, PongWords};
use crate::text::{fill, Lang};

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct PongCup {
    pub n: u8,
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct PongThrowView {
    pub by: Player,
    pub at: i64,
    pub aim_x: f64,
    pub aim_y: f64,
    pub power: f64,
    pub pitch: f64,
    pub yaw: f64,
    pub speed: f64,
    pub flight: f64,
    pub x: f64,
    pub y: f64,
    /// cup, rim, next, out, table, long, wide.
    pub landing: String,
    pub cup: Option<PongCup>,
    pub rim: Option<PongCup>,
    pub hop: Option<Vec<f64>>,
    pub drunk: u32,
    pub rebuttal: bool,
    pub overtime: u32,
    pub rerack: bool,
    /// again, next, back, rebuttal, overtime, over.
    pub then: String,
    /// The defending side's cups after it.
    pub left: Vec<PongCup>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct PongView {
    /// The owner's cups (the engram throws at them) and the engram's (the owner throws at them), each in the frame of
    /// the side that throws at it.
    pub owner: Vec<PongCup>,
    pub engram: Vec<PongCup>,
    /// Whether each side's one re-rack is used: owner, engram.
    pub reracked: Vec<bool>,
    pub throws: Vec<PongThrowView>,
    /// Throws made and gone in, in the turn so far.
    pub thrown: u32,
    pub hits: u32,
    pub rebuttal: bool,
    pub overtime: u32,
    /// The cups each side lost (the other side hit): owner, engram. The engram drank each of its own.
    pub lost: Vec<u32>,
    /// Throws each side made: owner, engram.
    pub throws_by: Vec<u32>,
}

fn cup_view(c: &Cup) -> PongCup {
    PongCup { n: c.n, x: c.x, y: c.y }
}

fn throw_view(game: &Game, t: &Throw) -> PongThrowView {
    PongThrowView {
        by: game.player_at(t.by),
        at: t.at,
        aim_x: t.aim_x,
        aim_y: t.aim_y,
        power: t.power,
        pitch: t.pitch,
        yaw: t.yaw,
        speed: t.speed,
        flight: t.flight,
        x: t.x,
        y: t.y,
        landing: crate::minigames::serde_plain(&t.landing),
        cup: t.cup.as_ref().map(cup_view),
        rim: t.rim.as_ref().map(cup_view),
        hop: t.hop.map(|(x, y)| vec![x, y]),
        drunk: t.drunk as u32,
        rebuttal: t.rebuttal,
        overtime: t.overtime,
        rerack: t.rerack,
        then: crate::minigames::serde_plain(&t.then),
        left: t.left.iter().map(cup_view).collect(),
    }
}

pub fn view(game: &Game, p: &Pong) -> PongView {
    let owner = game.index_of(Player::Owner);
    let engram = 1 - owner;
    PongView {
        owner: p.racks[owner].cups.iter().map(cup_view).collect(),
        engram: p.racks[engram].cups.iter().map(cup_view).collect(),
        reracked: vec![p.racks[owner].reracked, p.racks[engram].reracked],
        throws: p.throws.iter().map(|t| throw_view(game, t)).collect(),
        thrown: u32::from(p.thrown),
        hits: u32::from(p.hits),
        rebuttal: p.rebuttal,
        overtime: p.overtime,
        lost: vec![p.hits_by(engram) as u32, p.hits_by(owner) as u32],
        throws_by: vec![p.throws_by(owner) as u32, p.throws_by(engram) as u32],
    }
}

fn mm(v: f64) -> String {
    format!("{v:.0}")
}

fn two(v: f64, lang: Lang) -> String {
    let s = format!("{v:.2}");
    if lang == Lang::Tr {
        s.replace('.', ",")
    } else {
        s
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

fn w(lang: Lang, words: PongWords) -> &'static str {
    lang.pick(pong_words(words))
}

/// How a throw came down, in words: "in cup 5", "off the rim of cup 3 and out", "long, past the end of the table".
pub fn landing_text(t: &Throw, lang: Lang) -> String {
    let n = |c: &Option<Cup>| c.map(|c| c.n.to_string()).unwrap_or_default();
    let words = match t.landing {
        Landing::Cup => PongWords::Cup,
        Landing::Rim => PongWords::Rim,
        Landing::Next => PongWords::Next,
        Landing::Out => PongWords::Out,
        Landing::Table => PongWords::Table,
        Landing::Long => PongWords::Long,
        Landing::Wide => PongWords::Wide,
    };
    let mut out = fill(w(lang, words), &[("cup", &n(&t.cup)), ("rim", &n(&t.rim))]);
    if t.rerack {
        out.push_str(w(lang, PongWords::Reracked));
    }
    match t.then {
        Then::Back => out.push_str(w(lang, PongWords::ThenBack)),
        Then::Rebuttal => out.push_str(w(lang, PongWords::ThenRebuttal)),
        Then::Overtime => out.push_str(w(lang, PongWords::ThenOvertime)),
        _ => {}
    }
    out
}

/// A throw in short, for the tool's answer and the last move: how it came down and where.
pub fn throw_text(t: &Throw, lang: Lang) -> String {
    format!("{} ({}, {})", landing_text(t, lang), mm(t.x), mm(t.y))
}

fn cups_text(r: &Rack) -> String {
    if r.cups.is_empty() {
        return "-".into();
    }
    r.cups
        .iter()
        .map(|c| format!("{} ({}, {})", c.n, mm(c.x), mm(c.y)))
        .collect::<Vec<_>>()
        .join(", ")
}

fn labels(r: &Rack) -> String {
    if r.cups.is_empty() {
        return "-".into();
    }
    r.cups.iter().map(|c| c.n.to_string()).collect::<Vec<_>>().join(", ")
}

/// The rack as the thrower sees it, the back row on top, each cup that is gone a dot: the full triangle's slots, or the
/// small one's after a re-rack.
pub fn diagram(r: &Rack) -> String {
    let slots = triangle(if r.reracked { crate::rules::pong::RERACK_AT } else { CUPS });
    let mut rows: Vec<(f64, Vec<(f64, String)>)> = Vec::new();
    for (n, x, y) in slots {
        let mark = if r.cup(n).is_some() { format!("{n:>2}") } else { " ·".into() };
        match rows.iter_mut().find(|(ry, _)| (ry - y).abs() < 1.0) {
            Some((_, row)) => row.push((x, mark)),
            None => rows.push((y, vec![(x, mark)])),
        }
    }
    rows.sort_by(|a, b| a.0.total_cmp(&b.0));
    let widest = rows.iter().map(|(_, r)| r.len()).max().unwrap_or(0);
    rows.into_iter()
        .map(|(_, mut row)| {
            row.sort_by(|a, b| a.0.total_cmp(&b.0));
            let pad = " ".repeat((widest - row.len()) * 2);
            format!("{pad}{}", row.into_iter().map(|(_, m)| m).collect::<Vec<_>>().join("  "))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// The engram's hand's variation at the natural speed at the rack's middle, sideways and along the table (millimetres),
/// at its practice's level, sober.
pub fn spread_mm(practice: u32) -> (f64, f64) {
    let k = super::hand_spread(super::hand_of(practice));
    let (x, y) = (0.0, BACK_MM + 1.5 * crate::rules::pong::row_mm());
    let aimed = physics::solve(x, y, SPEED_NATURAL);
    let at = |l: physics::Launch| physics::fly(l);
    let base = at(aimed);
    let side = at(physics::Launch {
        yaw: aimed.yaw + ENGRAM_NOISE.yaw * k,
        ..aimed
    });
    let up = at(physics::Launch {
        pitch: aimed.pitch + ENGRAM_NOISE.pitch * k,
        ..aimed
    });
    let fast = at(physics::Launch {
        speed: aimed.speed * (1.0 + ENGRAM_NOISE.speed * k),
        ..aimed
    });
    let along = (up.y - base.y).hypot(fast.y - base.y);
    ((side.x - base.x).abs(), along)
}

pub fn lines(game: &Game, p: &Pong, n: &Named) -> Vec<String> {
    let lang = n.lang;
    let me = game.index_of(Player::Engram);
    let them = 1 - me;
    let person = n.person;
    let pw = |words: PongWords, extra: &[(&str, &str)]| {
        let mut values = vec![("person", person)];
        values.extend_from_slice(extra);
        fill(w(lang, words), &values)
    };
    let full = triangle(CUPS);
    let point = full.iter().map(|c| c.2).fold(0.0, f64::max);
    let natural = physics::solve(0.0, BACK_MM + 1.5 * crate::rules::pong::row_mm(), SPEED_NATURAL);
    let mut out = vec![
        pw(PongWords::Rules, &[]),
        pw(
            PongWords::Frame,
            &[
                ("back", &mm(BACK_MM)),
                ("point", &mm(point)),
                ("mouth", &mm(CUP_RIM_MM * 2.0)),
                ("table", &mm(TABLE_M * 1000.0)),
                ("release", &mm(RELEASE_BACK_M * 1000.0)),
            ],
        ),
        pw(
            PongWords::Mechanics,
            &[
                ("flight", &one(physics::fly(natural).t, lang)),
                ("apex", &one(physics::apex(natural), lang)),
                ("clean", &mm(CLEAN_MM)),
                ("min", &one(SPEED_MIN, lang)),
                ("max", &one(SPEED_MAX, lang)),
                ("natural", &one(SPEED_NATURAL, lang)),
            ],
        ),
        pw(
            PongWords::Theirs,
            &[("n", &p.racks[them].cups.len().to_string()), ("cups", &cups_text(&p.racks[them]))],
        ),
        pw(PongWords::Diagram, &[("diagram", &diagram(&p.racks[them]))]),
        pw(PongWords::Mine, &[("n", &p.racks[me].cups.len().to_string()), ("cups", &labels(&p.racks[me]))]),
        pw(PongWords::Drank, &[("n", &p.hits_by(them).to_string()), ("theirs", &p.hits_by(me).to_string())]),
    ];
    if p.overtime > 0 {
        out.push(pw(PongWords::Overtime, &[("n", &p.overtime.to_string())]));
    }
    if !p.over() && game.status != GameStatus::Over {
        if p.turn == me {
            if p.rebuttal {
                out.push(pw(PongWords::RebuttalYou, &[]));
            } else if p.thrown == 0 && p.throws.last().is_some_and(|t| t.by == me && t.then == Then::Back) {
                out.push(pw(PongWords::BallsBack, &[]));
            } else if p.thrown == 0 {
                out.push(pw(PongWords::TurnFirst, &[]));
            } else if let Some(first) = p.throws.last() {
                out.push(pw(PongWords::TurnSecond, &[("first", &landing_text(first, lang))]));
            }
        } else if p.rebuttal {
            out.push(pw(PongWords::RebuttalThem, &[]));
        } else {
            out.push(pw(PongWords::TheirTurn, &[]));
        }
    }
    if let Some(t) = p.throws.iter().rev().find(|t| t.by == me) {
        out.push(pw(
            PongWords::LastMine,
            &[
                ("aim_x", &mm(t.aim_x)),
                ("aim_y", &mm(t.aim_y)),
                ("power", &two(t.power, lang)),
                ("x", &mm(t.x)),
                ("y", &mm(t.y)),
                ("landing", &landing_text(t, lang)),
            ],
        ));
    }
    if let Some(t) = p.throws.last().filter(|t| t.by == them) {
        out.push(pw(
            PongWords::LastTheirs,
            &[("x", &mm(t.x)), ("y", &mm(t.y)), ("landing", &landing_text(t, lang))],
        ));
    }
    out
}

/// The engram's beer pong level as a fact of its turn: what its practice has made of its hand.
pub fn hand_line(practice: u32, lang: Lang) -> String {
    let level = super::hand_of(practice);
    let (sx, sy) = spread_mm(practice);
    let next = crate::rules::pong::PRACTICE.iter().find(|&&n| n > practice);
    let name = lang.pick(crate::text::minigames::game_words(level.name())).to_lowercase();
    let words = if next.is_some() { PongWords::Hand } else { PongWords::HandTop };
    fill(
        w(lang, words),
        &[
            ("level", &name),
            ("games", &practice.to_string()),
            ("sx", &format!("{:.0}", (sx / 5.0).round() * 5.0)),
            ("sy", &format!("{:.0}", (sy / 5.0).round() * 5.0)),
            ("next", &next.map(|n| n.to_string()).unwrap_or_default()),
        ],
    )
}

/// The engram's drunk level as a fact of its turn: what it does to its hand (none when sober).
pub fn drunk_line(level: u64, lang: Lang) -> Option<String> {
    (level > 0).then(|| {
        let pct = (super::drunk_spread(level) - 1.0) * 100.0;
        fill(w(lang, PongWords::Drunk), &[("level", &level.to_string()), ("pct", &format!("{pct:.0}"))])
    })
}

pub fn shot_text(p: &Pong, lang: Lang) -> String {
    p.throws.last().map(|t| throw_text(t, lang)).unwrap_or_default()
}

pub fn last_move(game: &Game, p: &Pong, lang: Lang) -> Option<(Player, String)> {
    p.throws.last().map(|t| (game.player_at(t.by), throw_text(t, lang)))
}

/// The cups the winner had left, for the result's words.
pub fn end_left(p: &Pong, lang: Lang) -> Option<String> {
    let w0 = p.winner?;
    Some(fill(w(lang, PongWords::EndLeft), &[("n", &p.racks[w0].cups.len().to_string())]))
}

fn staged_cup(c: &Cup) -> [i32; 3] {
    [i32::from(c.n), c.x.round() as i32, c.y.round() as i32]
}

/// The World's table: the last throws (each as the engine played it, in integers: mm, mrad, mm/s, ms) with both racks
/// before the first of them and now, so the move puts every cup where it stood and takes each off as its ball lands.
pub fn stage(game: &Game, p: &Pong) -> crate::protocol::PongStage {
    use crate::protocol::{PongShotStage, PongStage};
    let owner = game.index_of(Player::Owner);
    let engram = 1 - owner;
    let keep = p.throws.len().saturating_sub(crate::rules::pong::STAGE_THROWS);
    // Both racks before the first kept throw: from the start, replayed.
    let mut before = [Rack::full().cups, Rack::full().cups];
    for t in &p.throws[..keep] {
        if t.then == Then::Overtime {
            before = [triangle_cups(), triangle_cups()];
        } else {
            before[1 - t.by] = t.left.clone();
        }
    }
    let mrad = |v: f64| (v * 1000.0).round() as i32;
    PongStage {
        game: game.id,
        from: game.created_at,
        over: p.over() || game.status == GameStatus::Over,
        next_engram: matches!(game.status, GameStatus::Playing | GameStatus::Ready) && game.turn() == Some(Player::Engram),
        first: keep as u32,
        drunk_before: p.throws[..keep].iter().filter(|t| t.by == owner && t.landing.hit()).count() as u32,
        owner_before: before[owner].iter().map(staged_cup).collect(),
        engram_before: before[engram].iter().map(staged_cup).collect(),
        owner: p.racks[owner].cups.iter().map(staged_cup).collect(),
        engram: p.racks[engram].cups.iter().map(staged_cup).collect(),
        throws: p.throws[keep..]
            .iter()
            .enumerate()
            .map(|(i, t)| PongShotStage {
                engram: t.by == engram,
                index: (keep + i) as u32,
                at: t.at,
                flight_ms: (t.flight * 1000.0).round().max(0.0) as u32,
                pitch_mrad: mrad(t.pitch),
                yaw_mrad: mrad(t.yaw),
                speed_mms: (t.speed * 1000.0).round() as i32,
                x_mm: t.x.round() as i32,
                y_mm: t.y.round() as i32,
                landing: crate::minigames::serde_plain(&t.landing),
                cup: t.cup.as_ref().map(staged_cup),
                rim: t.rim.as_ref().map(staged_cup),
                hop: t.hop.map(|(x, y)| [x.round() as i32, y.round() as i32]),
                rerack: t.rerack,
                then: crate::minigames::serde_plain(&t.then),
                left: t.left.iter().map(staged_cup).collect(),
            })
            .collect(),
    }
}

fn triangle_cups() -> Vec<Cup> {
    triangle(crate::rules::pong::OVERTIME_CUPS)
        .into_iter()
        .map(|(n, x, y)| Cup { n, x, y })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::minigames::skill::Aim;
    use crate::minigames::GameKind;

    fn game() -> Game {
        Game::fresh(GameKind::BeerPong, crate::minigames::chess::Color::Black, Player::Owner, 0)
    }

    #[test]
    fn the_facts_give_the_rules_the_frame_the_cups_and_the_turn_in_both_languages_with_no_steering() {
        let mut g = game();
        let crate::minigames::Board::Pong(p) = &mut g.board else { panic!() };
        assert_eq!(p.turn, 0, "white throws first: the engram here");
        let c = *p.target().cup(5).unwrap();
        let mut rng = super::super::tests::Seeded(5);
        p.throw(
            Aim {
                x: c.x,
                y: c.y,
                power: 0.5,
                spin: 0.0,
            },
            Player::Engram,
            2,
            0,
            &mut rng,
            10,
        );
        let p = p.clone();
        for (lang, parts) in [
            (
                Lang::En,
                vec![
                    "Beer pong, one on one",
                    "x across to your right",
                    "aim.power 0–1",
                    "Your cups: 10 left",
                    "Seen from where you throw, back row on top:\n 7   8   9  10",
                    "Your last throw: aimed at (0, 140) with power 0.50",
                ],
            ),
            (
                Lang::Tr,
                vec![
                    "Beer pong, bire bir",
                    "x sağına doğru",
                    "Senin bardakların: 10 tane",
                    "Son atışın: (0, 140) noktasına 0,50 güçle",
                ],
            ),
        ] {
            let text = lines(&g, &p, &Named { person: "Deniz", lang }).join("\n");
            for part in parts {
                assert!(text.contains(part), "{part} missing from:\n{text}");
            }
            for advice in ["should", "try", "öneri", "dene", "strategy", "strateji", "best", "en iyi"] {
                assert!(!text.to_lowercase().contains(advice), "facts only: {advice}\n{text}");
            }
        }
        let text = lines(
            &g,
            &p,
            &Named {
                person: "Deniz",
                lang: Lang::En,
            },
        )
        .join("\n");
        assert!(text.contains("It is your turn: throw 2 of 2 (your first ball: "), "{text}");
        assert_eq!(drunk_line(0, Lang::En), None);
        assert_eq!(
            drunk_line(2, Lang::En).unwrap(),
            "Your drunk level is 2 of 3: your hand's variation is 20% wider."
        );
        let (sx, sy) = spread_mm(0);
        assert!((55.0..75.0).contains(&sx) && (85.0..125.0).contains(&sy), "a beginner's hand: {sx} {sy}");
        let (mx, my) = spread_mm(1000);
        assert!(mx < sx * 0.7 && my < sy * 0.7, "a master's is steadier: {mx} {my}");
        assert_eq!(
            hand_line(0, Lang::En),
            "Your beer pong level is beginner (0 games of it finished before this one): at power 0.5 your throw varies by about 65 mm sideways and 105 mm along the table (one standard deviation). It steadies as you play: the next level comes at 3 games."
        );
        assert!(hand_line(40, Lang::Tr).contains("usta"), "{}", hand_line(40, Lang::Tr));
    }

    #[test]
    fn the_diagram_shows_the_triangle_back_row_on_top_with_the_gone_cups_as_dots() {
        let mut r = Rack::full();
        r.cups.retain(|c| c.n != 5 && c.n != 8);
        assert_eq!(diagram(&r), " 7   ·   9  10\n   4   ·   6\n     2   3\n       1");
        r.cups.retain(|c| c.n <= 3);
        r.rerack();
        r.cups.retain(|c| c.n != 2);
        assert_eq!(diagram(&r), " ·   3\n   1");
    }

    #[test]
    fn the_stage_carries_both_racks_before_its_first_throw_and_each_throw_in_integers() {
        let mut g = game();
        g.id = 7;
        let crate::minigames::Board::Pong(p) = &mut g.board else { panic!() };
        let mut rng = super::super::tests::Seeded(9);
        for k in 0..(crate::rules::pong::STAGE_THROWS + 4) {
            let by = if p.turn == 0 { Player::Engram } else { Player::Owner };
            let c = p.target().cups[0];
            p.throw(
                Aim {
                    x: c.x,
                    y: c.y,
                    power: 0.5,
                    spin: 0.0,
                },
                by,
                0,
                0,
                &mut rng,
                1000 * k as i64,
            );
        }
        let p = p.clone();
        let s = stage(&g, &p);
        assert_eq!(s.first as usize, p.throws.len() - crate::rules::pong::STAGE_THROWS);
        assert_eq!(s.throws.len(), crate::rules::pong::STAGE_THROWS);
        assert_eq!(s.throws[0].index, s.first);
        let mut racks = [s.owner_before.clone(), s.engram_before.clone()];
        for t in &s.throws {
            let defender = usize::from(!t.engram);
            if t.then == "overtime" {
                racks = [t.left.clone(), t.left.clone()];
            } else {
                racks[defender] = t.left.clone();
            }
        }
        assert_eq!(
            racks,
            [s.owner.clone(), s.engram.clone()],
            "replaying the kept throws on the racks before them gives the racks now"
        );
        let t = &p.throws[s.first as usize];
        let st = &s.throws[0];
        assert_eq!(
            (st.x_mm, st.y_mm, st.flight_ms),
            (t.x.round() as i32, t.y.round() as i32, (t.flight * 1000.0).round() as u32)
        );
    }
}
