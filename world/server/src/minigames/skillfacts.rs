use super::facts::Named;
use super::{
    archery, bowling, darts, pool, ArcheryEnd, ArcheryView, ArrowView, BallView, Board, BowlingView, CardView, DartView, DartVisit, DartsView, Game, GameView,
    Player, PoolShotView, PoolView, RollView,
};
use crate::rules::minigames::{ARCHERY_ENDS, BOWL_LANE_M, BOWL_WIDTH_M, POOL_BALL_M, POOL_H_M, POOL_W_M};
use crate::text::minigames::{game_words, GameWords};
use crate::text::{fill, Lang};

fn w(lang: Lang, words: GameWords) -> &'static str {
    lang.pick(game_words(words))
}

pub fn dart_text(h: &darts::Hit) -> String {
    let ring = match h.ring {
        darts::Ring::Bull => "bull".to_string(),
        darts::Ring::OuterBull => "25".to_string(),
        darts::Ring::Miss => "miss".to_string(),
        darts::Ring::Triple => format!("T{}", h.number),
        darts::Ring::Double => format!("D{}", h.number),
        darts::Ring::Single => format!("S{}", h.number),
    };
    format!("{ring} = {} ({:.0}, {:.0})", h.points, h.x, h.y)
}

fn darts_list(hits: &[darts::Hit]) -> String {
    if hits.is_empty() {
        "-".into()
    } else {
        hits.iter().map(dart_text).collect::<Vec<_>>().join(", ")
    }
}

pub fn arrow_text(a: &archery::Arrow) -> String {
    format!("{}{} ({:.1}, {:.1})", a.points, if a.inner { "X" } else { "" }, a.x, a.y)
}

fn arrows_list(arrows: &[archery::Arrow]) -> String {
    if arrows.is_empty() {
        "-".into()
    } else {
        arrows.iter().map(arrow_text).collect::<Vec<_>>().join(", ")
    }
}

fn frames_text(card: &bowling::Card) -> String {
    if card.frames.is_empty() {
        return "-".into();
    }
    card.frames
        .iter()
        .map(|f| f.iter().map(u32::to_string).collect::<Vec<_>>().join("/"))
        .collect::<Vec<_>>()
        .join(" ")
}

fn group_word(g: Option<pool::Group>, lang: Lang) -> &'static str {
    match (g, lang) {
        (Some(pool::Group::Solids), Lang::Tr) => "düz (1–7)",
        (Some(pool::Group::Solids), Lang::En) => "solids (1–7)",
        (Some(pool::Group::Stripes), Lang::Tr) => "çizgili (9–15)",
        (Some(pool::Group::Stripes), Lang::En) => "stripes (9–15)",
        (None, _) => "-",
    }
}

fn foul_word(f: pool::Foul, lang: Lang) -> &'static str {
    match (f, lang) {
        (pool::Foul::Scratch, Lang::Tr) => "beyaz top cebe girdi",
        (pool::Foul::Scratch, Lang::En) => "the cue ball went in",
        (pool::Foul::NoContact, Lang::Tr) => "beyaz hiçbir topa değmedi",
        (pool::Foul::NoContact, Lang::En) => "the cue ball hit nothing",
        (pool::Foul::WrongBall, Lang::Tr) => "önce yanlış topa vuruldu",
        (pool::Foul::WrongBall, Lang::En) => "the wrong ball was hit first",
    }
}

pub fn shot_text(game: &Game, lang: Lang) -> String {
    match &game.board {
        Board::Darts(d) => d
            .visit
            .last()
            .or_else(|| d.visits.last().and_then(|v| v.hits.last()))
            .map(dart_text)
            .unwrap_or_default(),
        Board::Archery(a) => a
            .end
            .last()
            .or_else(|| a.ends.last().and_then(|e| e.arrows.last()))
            .map(arrow_text)
            .unwrap_or_default(),
        Board::Bowling(b) => b
            .last
            .as_ref()
            .map(|r| {
                if r.gutter {
                    if lang == Lang::Tr {
                        "oluk".to_string()
                    } else {
                        "gutter".to_string()
                    }
                } else {
                    r.down.len().to_string()
                }
            })
            .unwrap_or_default(),
        Board::Pool(p) => p
            .last
            .as_ref()
            .map(|l| {
                let potted: Vec<String> = l.shot.potted.iter().map(usize::to_string).collect();
                let foul = l.foul.map(|f| format!(", {}", foul_word(f, lang))).unwrap_or_default();
                format!(
                    "{} {}{}",
                    if potted.is_empty() { "-".to_string() } else { potted.join(" ") },
                    if lang == Lang::Tr { "sokuldu" } else { "potted" },
                    foul
                )
            })
            .unwrap_or_default(),
        _ => String::new(),
    }
}

pub fn last_move(game: &Game) -> Option<(Player, String)> {
    match &game.board {
        Board::Darts(d) => d.visits.last().map(|v| (game.player_at(v.by), darts_list(&v.hits))),
        Board::Archery(a) => a.ends.last().map(|e| (game.player_at(e.by), arrows_list(&e.arrows))),
        Board::Bowling(b) => b.last.as_ref().map(|r| (game.player_at(r.by.unwrap_or(0)), r.down.len().to_string())),
        Board::Pool(p) => p.last.as_ref().map(|l| (game.player_at(l.by), format!("{:.1}°", l.angle))),
        _ => None,
    }
}

pub fn lines(game: &Game, n: &Named) -> Vec<String> {
    let lang = n.lang;
    let me = game.index_of(Player::Engram);
    let them = 1 - me;
    let p = |words: GameWords, extra: &[(&str, &str)]| {
        let mut values = vec![("person", n.person)];
        values.extend_from_slice(extra);
        fill(w(lang, words), &values)
    };
    let who = |i: usize| {
        if game.player_at(i) == Player::Engram {
            w(lang, GameWords::You).to_string()
        } else {
            n.person.to_string()
        }
    };
    let mut out = Vec::new();
    match &game.board {
        Board::Darts(d) => {
            out.push(p(GameWords::DartsRules, &[]));
            let pending: u32 = d.visit.iter().map(|h| h.points).sum();
            let left = |i: usize| if d.turn == i { d.left[i].saturating_sub(pending) } else { d.left[i] };
            out.push(p(GameWords::DartsLeft, &[("mine", &left(me).to_string()), ("theirs", &left(them).to_string())]));
            if d.turn == me {
                out.push(p(GameWords::DartsVisit, &[("hits", &darts_list(&d.visit))]));
            }
            if let Some(v) = d.visits.last() {
                let mut hits = darts_list(&v.hits);
                if v.bust {
                    hits.push_str(" (bust)");
                }
                out.push(p(GameWords::DartsLast, &[("who", &who(v.by)), ("hits", &hits)]));
            }
        }
        Board::Archery(a) => {
            out.push(p(GameWords::ArcheryRules, &[]));
            out.push(p(
                GameWords::ArcheryTotals,
                &[("mine", &a.totals[me].to_string()), ("theirs", &a.totals[them].to_string())],
            ));
            if a.turn == me {
                out.push(p(GameWords::ArcheryEnd, &[("arrows", &arrows_list(&a.end))]));
            }
            if let Some(e) = a.ends.last() {
                out.push(p(GameWords::ArcheryLast, &[("who", &who(e.by)), ("arrows", &arrows_list(&e.arrows))]));
            }
        }
        Board::Bowling(b) => {
            out.push(p(GameWords::BowlingRules, &[]));
            out.push(p(
                GameWords::BowlingCard,
                &[
                    ("mine", &b.cards[me].scored().to_string()),
                    ("frames", &frames_text(&b.cards[me])),
                    ("theirs", &b.cards[them].scored().to_string()),
                    ("their_frames", &frames_text(&b.cards[them])),
                ],
            ));
            let standing: Vec<String> = (0..bowling::PINS).filter(|i| b.standing[*i]).map(|i| (i + 1).to_string()).collect();
            out.push(p(GameWords::BowlingStanding, &[("pins", &standing.join(", "))]));
            if let Some(r) = &b.last {
                let gutter = if r.gutter {
                    if lang == Lang::Tr {
                        ", top oluğa düştü"
                    } else {
                        ", into the gutter"
                    }
                } else {
                    ""
                };
                let by = r.by.map(&who).unwrap_or_default();
                out.push(p(
                    GameWords::BowlingLast,
                    &[("who", &by), ("down", &r.down.len().to_string()), ("gutter", gutter)],
                ));
            }
        }
        Board::Pool(pl) => {
            out.push(p(GameWords::PoolRules, &[]));
            let balls: Vec<String> = pl
                .balls
                .iter()
                .enumerate()
                .filter(|(_, b)| b.on)
                .map(|(i, b)| format!("{}: {:.3}, {:.3}", if i == 0 { "0 (beyaz/cue)".to_string() } else { i.to_string() }, b.x, b.y))
                .collect();
            out.push(p(GameWords::PoolBalls, &[("balls", &balls.join("; "))]));
            if pl.groups[me].is_some() {
                out.push(p(
                    GameWords::PoolGroups,
                    &[("mine", group_word(pl.groups[me], lang)), ("theirs", group_word(pl.groups[them], lang))],
                ));
            } else {
                out.push(p(GameWords::PoolNoGroups, &[]));
            }
            if let Some(l) = &pl.last {
                let first = l.shot.first.map(|f| f.to_string()).unwrap_or_else(|| "-".into());
                let potted: Vec<String> = l.shot.potted.iter().map(usize::to_string).collect();
                out.push(p(
                    GameWords::PoolLast,
                    &[
                        ("who", &who(l.by)),
                        ("first", &first),
                        ("potted", &if potted.is_empty() { "-".into() } else { potted.join(", ") }),
                    ],
                ));
                if let Some(f) = l.foul {
                    out.push(p(GameWords::PoolFoul, &[("foul", foul_word(f, lang))]));
                }
            }
        }
        _ => {}
    }
    out
}

fn dart_view(h: &darts::Hit) -> DartView {
    DartView {
        x: h.x,
        y: h.y,
        points: h.points,
        ring: super::serde_plain(&h.ring),
        number: h.number,
    }
}

fn arrow_view(a: &archery::Arrow) -> ArrowView {
    ArrowView {
        x: a.x,
        y: a.y,
        points: a.points,
        inner: a.inner,
    }
}

fn card_view(c: &bowling::Card) -> CardView {
    CardView {
        frames: c.frames.clone(),
        total: c.scored(),
        running: c.running(),
    }
}

pub fn fill_view(game: &Game, out: &mut GameView) {
    let owner = game.index_of(Player::Owner);
    let engram = 1 - owner;
    match &game.board {
        Board::Darts(d) => {
            let pending: u32 = d.visit.iter().map(|h| h.points).sum();
            let left = |i: usize| if d.turn == i { d.left[i].saturating_sub(pending) } else { d.left[i] };
            out.darts = Some(DartsView {
                left: vec![left(owner), left(engram)],
                visit: d.visit.iter().map(dart_view).collect(),
                last: d.visits.last().map(|v| DartVisit {
                    by: game.player_at(v.by),
                    hits: v.hits.iter().map(dart_view).collect(),
                    bust: v.bust,
                }),
            });
        }
        Board::Archery(a) => {
            out.archery = Some(ArcheryView {
                totals: vec![a.totals[owner], a.totals[engram]],
                end: a.end.iter().map(arrow_view).collect(),
                last: a.ends.last().map(|e| ArcheryEnd {
                    by: game.player_at(e.by),
                    arrows: e.arrows.iter().map(arrow_view).collect(),
                }),
                ends: (a.ends.len() / 2) as u32,
                of: ARCHERY_ENDS as u32,
            });
        }
        Board::Bowling(b) => {
            out.bowling = Some(BowlingView {
                owner: card_view(&b.cards[owner]),
                engram: card_view(&b.cards[engram]),
                standing: b.standing.to_vec(),
                pins: bowling::pin_spots().iter().map(|(x, y)| vec![*x, *y]).collect(),
                last: b.last.as_ref().map(|r| RollView {
                    by: game.player_at(r.by.unwrap_or(0)),
                    path: r.path.iter().map(|(x, y)| vec![*x, *y]).collect(),
                    gutter: r.gutter,
                    down: r.down.iter().map(|d| *d as u32).collect(),
                }),
                lane: BOWL_LANE_M,
                width: BOWL_WIDTH_M,
            });
        }
        Board::Pool(p) => {
            out.pool = Some(PoolView {
                shots: p.shots,
                balls: p
                    .balls
                    .iter()
                    .enumerate()
                    .filter(|(_, b)| b.on)
                    .map(|(i, b)| BallView { id: i as u32, x: b.x, y: b.y })
                    .collect(),
                groups: vec![
                    p.groups[owner].map(|g| super::serde_plain(&g)),
                    p.groups[engram].map(|g| super::serde_plain(&g)),
                ],
                last: p.last.as_ref().map(|l| PoolShotView {
                    by: game.player_at(l.by),
                    frames: l
                        .shot
                        .frames
                        .iter()
                        .map(|f| f.iter().flat_map(|(i, x, y)| [*i as f32, *x, *y]).collect())
                        .collect(),
                    first: l.shot.first.map(|f| f as u32),
                    potted: l.shot.potted.iter().map(|i| *i as u32).collect(),
                    foul: l.foul.map(|f| super::serde_plain(&f)),
                }),
                width: POOL_W_M,
                height: POOL_H_M,
                ball: POOL_BALL_M,
            });
        }
        _ => {}
    }
}

fn mm(v: f64) -> i32 {
    (v * 1000.0).round() as i32
}

pub fn stage(game: &Game) -> Option<crate::protocol::SkillStage> {
    use crate::protocol::{DartStage, PoolShotStage, PoolStage, SkillStage, VisitStage};
    match &game.board {
        Board::Darts(d) => {
            let dart = |h: &darts::Hit| DartStage {
                x_mm: h.x.round() as i32,
                y_mm: h.y.round() as i32,
                at: h.at,
            };
            let mut visits: Vec<VisitStage> = Vec::new();
            let mut from = game.created_at;
            for v in &d.visits {
                visits.push(VisitStage {
                    engram: game.player_at(v.by) == Player::Engram,
                    from,
                    darts: v.hits.iter().map(dart).collect(),
                });
                from = v.hits.last().map(|h| h.at).filter(|a| *a > 0).unwrap_or(from);
            }
            if game.status == super::GameStatus::Playing || !d.visit.is_empty() {
                visits.push(VisitStage {
                    engram: game.player_at(d.turn) == Player::Engram,
                    from,
                    darts: d.visit.iter().map(dart).collect(),
                });
            }
            let keep = visits.len().saturating_sub(crate::rules::minigames::STAGE_VISITS);
            Some(SkillStage {
                visits: visits.split_off(keep),
                pool: None,
            })
        }
        Board::Pool(p) => Some(SkillStage {
            visits: Vec::new(),
            pool: Some(PoolStage {
                width_mm: mm(POOL_W_M),
                height_mm: mm(POOL_H_M),
                balls: p
                    .balls
                    .iter()
                    .enumerate()
                    .filter(|(_, b)| b.on)
                    .map(|(i, b)| [i as i32, mm(b.x), mm(b.y)])
                    .collect(),
                shot: p.last.as_ref().map(|l| PoolShotStage {
                    engram: game.player_at(l.by) == Player::Engram,
                    at: l.at,
                    angle_cdeg: (l.angle * 100.0).round() as i32,
                    fps: (1.0 / crate::rules::minigames::POOL_FRAME_S).round() as u32,
                    frames: l
                        .shot
                        .frames
                        .iter()
                        .map(|f| f.iter().flat_map(|(i, x, y)| [*i as i32, mm(*x as f64), mm(*y as f64)]).collect())
                        .collect(),
                }),
            }),
        }),
        _ => None,
    }
}
