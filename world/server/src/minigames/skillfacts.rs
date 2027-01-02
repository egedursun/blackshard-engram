use super::facts::Named;
use super::{archery, bowling, darts, pong, pool, Board, Game, GameView, Player};
use crate::text::minigames::{game_words, GameWords};
use crate::text::Lang;

fn w(lang: Lang, words: GameWords) -> &'static str {
    lang.pick(game_words(words))
}

pub fn shot_text(game: &Game, lang: Lang) -> String {
    match &game.board {
        Board::Darts(d) => darts::view::shot_text(d, lang),
        Board::Archery(a) => archery::view::shot_text(a),
        Board::Bowling(b) => bowling::shot_text(b, lang),
        Board::Pool(p) => pool::shot_text(p, lang),
        Board::Pong(p) => pong::view::shot_text(p, lang),
        _ => String::new(),
    }
}

pub fn last_move(game: &Game) -> Option<(Player, String)> {
    match &game.board {
        Board::Darts(d) => darts::view::last_move(game, d, Lang::En),
        Board::Archery(a) => archery::view::last_move(game, a),
        Board::Bowling(b) => b.last.as_ref().map(|r| (game.player_at(r.by), r.down.len().to_string())),
        Board::Pool(p) => p.last.as_ref().map(|l| (game.player_at(l.by), format!("{:.1}°", l.angle))),
        Board::Pong(p) => pong::view::last_move(game, p, Lang::En),
        _ => None,
    }
}

pub fn lines(game: &Game, n: &Named) -> Vec<String> {
    let lang = n.lang;
    let me = game.index_of(Player::Engram);
    let mut out = Vec::new();
    match &game.board {
        Board::Darts(d) => out.extend(darts::view::lines(game, d, n)),
        Board::Archery(a) => out.extend(archery::view::lines(game, a, n)),
        Board::Bowling(b) => {
            let you = w(lang, GameWords::You);
            out.extend(bowling::facts(b, &bowling::Who { me, person: n.person, you }, lang));
        }
        Board::Pool(pl) => {
            let you = w(lang, GameWords::You);
            out.extend(pool::facts(pl, &pool::Who { me, person: n.person, you }, lang));
        }
        Board::Pong(p) => out.extend(pong::view::lines(game, p, n)),
        _ => {}
    }
    out
}

pub fn fill_view(game: &Game, out: &mut GameView) {
    let owner = game.index_of(Player::Owner);
    match &game.board {
        Board::Darts(d) => out.darts = Some(darts::view::view(game, d)),
        Board::Archery(a) => out.archery = Some(archery::view::view(game, a)),
        Board::Bowling(b) => out.bowling = Some(bowling::view(b, |i| game.player_at(i), owner)),
        Board::Pool(p) => out.pool = Some(pool::view(p, |i| game.player_at(i), owner)),
        Board::Pong(p) => out.pong = Some(pong::view::view(game, p)),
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
                bowling: None,
                archery: None,
                pong: None,
            })
        }
        Board::Pool(p) => Some(SkillStage {
            visits: Vec::new(),
            pool: Some(pool::stage(p, game.index_of(Player::Engram))),
            bowling: None,
            archery: None,
            pong: None,
        }),
        Board::Bowling(b) => Some(SkillStage {
            visits: Vec::new(),
            pool: None,
            bowling: Some(Box::new(bowling::stage(
                b,
                game.index_of(Player::Engram),
                game.created_at,
                game.turn() == Some(Player::Engram),
                game.status == super::GameStatus::Over,
            ))),
            archery: None,
            pong: None,
        }),
        Board::Archery(a) => Some(SkillStage {
            visits: Vec::new(),
            pool: None,
            bowling: None,
            archery: Some(Box::new(archery::view::stage(game, a))),
            pong: None,
        }),
        Board::Pong(p) => Some(SkillStage {
            visits: Vec::new(),
            pool: None,
            bowling: None,
            archery: None,
            pong: Some(Box::new(pong::view::stage(game, p))),
        }),
        _ => None,
    }
}
