use super::facts::Named;
use super::{archery, bowling, darts, pool, BallView, Board, BowlingView, CardView, Game, GameView, Player, PoolShotView, PoolView, RollView};
use crate::rules::minigames::{BOWL_LANE_M, BOWL_WIDTH_M, POOL_BALL_M, POOL_H_M, POOL_W_M};
use crate::text::minigames::{game_words, GameWords};
use crate::text::{fill, Lang};

fn w(lang: Lang, words: GameWords) -> &'static str {
    lang.pick(game_words(words))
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
        Board::Darts(d) => darts::view::shot_text(d, lang),
        Board::Archery(a) => archery::view::shot_text(a),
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
        Board::Darts(d) => darts::view::last_move(game, d, Lang::En),
        Board::Archery(a) => archery::view::last_move(game, a),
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
        Board::Darts(d) => out.extend(darts::view::lines(game, d, n)),
        Board::Archery(a) => out.extend(archery::view::lines(game, a, n)),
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
        Board::Darts(d) => out.darts = Some(darts::view::view(game, d)),
        Board::Archery(a) => out.archery = Some(archery::view::view(game, a)),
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
