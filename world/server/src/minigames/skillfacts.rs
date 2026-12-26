use super::facts::Named;
use super::{archery, bowling, darts, pool, ArcheryEnd, ArcheryView, ArrowView, Board, DartView, DartVisit, DartsView, Game, GameView, Player};
use crate::rules::minigames::ARCHERY_ENDS;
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
        Board::Bowling(b) => bowling::shot_text(b, lang),
        Board::Pool(p) => pool::shot_text(p, lang),
        _ => String::new(),
    }
}

pub fn last_move(game: &Game) -> Option<(Player, String)> {
    match &game.board {
        Board::Darts(d) => d.visits.last().map(|v| (game.player_at(v.by), darts_list(&v.hits))),
        Board::Archery(a) => a.ends.last().map(|e| (game.player_at(e.by), arrows_list(&e.arrows))),
        Board::Bowling(b) => b.last.as_ref().map(|r| (game.player_at(r.by), r.down.len().to_string())),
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
            let you = w(lang, GameWords::You);
            out.extend(bowling::facts(b, &bowling::Who { me, person: n.person, you }, lang));
        }
        Board::Pool(pl) => {
            let you = w(lang, GameWords::You);
            out.extend(pool::facts(pl, &pool::Who { me, person: n.person, you }, lang));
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
        Board::Bowling(b) => out.bowling = Some(bowling::view(b, |i| game.player_at(i), owner)),
        Board::Pool(p) => out.pool = Some(pool::view(p, |i| game.player_at(i), owner)),
        _ => {}
    }
}

pub fn stage(game: &Game) -> Option<crate::protocol::SkillStage> {
    use crate::protocol::{DartStage, SkillStage, VisitStage};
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
            pool: Some(pool::stage(p, game.index_of(Player::Engram))),
        }),
        _ => None,
    }
}
