use super::chess::{self, Color, Piece, Position};
use super::facts::{chess_cell, dama_cell, hop_view};
use super::{dama, go, tavla, ChessFrame, DamaFrame, Game, GoFrame, Player, TavlaFrame, TavlaPosition};

pub fn chess_start() -> Vec<String> {
    Position::start().board.iter().map(|c| chess_cell(*c)).collect()
}

pub fn chess_frames(game: &Game, c: &chess::Chess) -> Vec<ChessFrame> {
    let mut pos = Position::start();
    let mut out = Vec::with_capacity(c.moves.len());
    for played in &c.moves {
        let Ok(m) = pos.read(&played.uci) else { break };
        let piece = pos.board[m.from as usize].map(|(_, p)| p).unwrap_or(Piece::Pawn);
        let taken = if pos.board[m.to as usize].is_some() {
            Some(m.to)
        } else if pos.is_capture(m) {
            Some(if pos.turn == Color::White { m.to - 8 } else { m.to + 8 })
        } else {
            None
        };
        let rook = (piece == Piece::King && (m.to as i8 - m.from as i8).abs() == 2).then(|| {
            if m.to > m.from {
                vec![m.from + 3, m.from + 1]
            } else {
                vec![m.from - 4, m.from - 1]
            }
        });
        let next = pos.make(m);
        out.push(ChessFrame {
            by: game.player_of(played.by),
            san: played.san.clone(),
            piece: piece.letter().to_string(),
            from: m.from,
            to: m.to,
            taken,
            captured: played.capture.map(|p| p.to_string()),
            rook,
            promo: m.promo.map(|p| p.letter().to_string()),
            check: next.king(next.turn).filter(|_| next.in_check(next.turn)),
            cells: next.board.iter().map(|x| chess_cell(*x)).collect(),
        });
        pos = next;
    }
    out
}

pub fn dama_start() -> Vec<String> {
    dama::start().iter().map(|c| dama_cell(*c)).collect()
}

pub fn dama_frames(game: &Game, d: &dama::Dama) -> Vec<DamaFrame> {
    let mut board = dama::start();
    let mut turn = Color::White;
    let mut out = Vec::with_capacity(d.moves.len());
    for played in &d.moves {
        let Ok(step) = dama::read(&board, turn, &played.text) else { break };
        board = dama::apply(&board, &step);
        turn = turn.other();
        out.push(DamaFrame {
            by: game.player_of(played.by),
            text: played.text.clone(),
            path: step.path.clone(),
            taken: step.taken.clone(),
            crowned: played.crowned,
            cells: board.iter().map(|x| dama_cell(*x)).collect(),
        });
    }
    out
}

fn position(game: &Game, board: &tavla::Board) -> TavlaPosition {
    TavlaPosition {
        owner: board.side(game.color_of(Player::Owner)).to_vec(),
        engram: board.side(game.color_of(Player::Engram)).to_vec(),
    }
}

pub fn tavla_start(game: &Game) -> TavlaPosition {
    position(game, &tavla::Board::start())
}

pub fn tavla_text(dice: [u8; 2], hops: &[tavla::Hop]) -> String {
    if hops.is_empty() {
        format!("{}-{}: -", dice[0], dice[1])
    } else {
        format!("{}-{}: {}", dice[0], dice[1], tavla::hops_text(hops))
    }
}

pub fn tavla_frames(game: &Game, t: &tavla::Tavla) -> Vec<TavlaFrame> {
    let mut board = tavla::Board::start();
    let mut out = Vec::with_capacity(t.moves.len());
    for played in &t.moves {
        for h in &played.hops {
            if let Ok((next, _, _)) = board.step(played.by, h.from, h.die) {
                board = next;
            }
        }
        out.push(TavlaFrame {
            by: game.player_of(played.by),
            dice: played.dice.to_vec(),
            hops: played.hops.iter().map(hop_view).collect(),
            text: tavla_text(played.dice, &played.hops),
            after: position(game, &board),
        });
    }
    out
}

pub fn go_frames(game: &Game, g: &go::Go) -> Vec<GoFrame> {
    g.moves
        .iter()
        .map(|m| GoFrame {
            by: game.player_of(m.by),
            text: m.text.clone(),
            at: m.at,
            taken: m.taken.clone(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::minigames::{Board, GameKind};

    #[test]
    fn chess_frames_name_the_piece_the_capture_square_the_rook_and_the_check() {
        let mut g = Game::fresh(GameKind::Chess, Color::White, Player::Owner, 0);
        if let Board::Chess(c) = &mut g.board {
            for m in ["e4", "Nf6", "e5", "d5", "exd6", "Nc6", "Nf3", "e6", "Bb5", "Bd7", "O-O", "Bxd6", "Re1", "Bxh2+"] {
                c.play(m).unwrap();
            }
        }
        let Board::Chess(c) = &g.board else { unreachable!() };
        let frames = chess_frames(&g, c);
        assert_eq!(frames.len(), 14);
        assert_eq!(frames[0].by, Player::Owner);
        assert_eq!(frames[1].by, Player::Engram);
        let ep = &frames[4];
        assert_eq!((ep.san.as_str(), ep.piece.as_str(), ep.to, ep.taken), ("exd6", "p", 43, Some(35)));
        assert_eq!(ep.captured.as_deref(), Some("p"));
        assert_eq!(ep.cells[35], "", "the pawn taken en passant leaves its own square");
        let castle = &frames[10];
        assert_eq!(castle.rook, Some(vec![7, 5]));
        assert_eq!(castle.cells[5], "wr");
        let check = &frames[13];
        assert_eq!(check.check, Some(6));
        assert_eq!(check.captured.as_deref(), Some("p"));
        assert_eq!(
            frames.last().unwrap().cells,
            c.position().board.iter().map(|x| crate::minigames::facts::chess_cell(*x)).collect::<Vec<_>>()
        );
        assert_eq!(chess_start()[4], "wk");
    }

    #[test]
    fn go_frames_carry_each_stone_the_passes_and_the_stones_each_move_took() {
        let mut g = Game::fresh(GameKind::Go, Color::White, Player::Owner, 0);
        if let Board::Go(b) = &mut g.board {
            *b = go::Go::from_rows(
                &[
                    ".........",
                    ".........",
                    ".........",
                    ".........",
                    ".........",
                    ".........",
                    ".........",
                    "XO.......",
                    ".........",
                ],
                Color::Black,
            );
            for m in ["pass", "A1", "B1"] {
                let actor = b.turn;
                b.play(m, actor).unwrap();
            }
        }
        let Board::Go(b) = &g.board else { unreachable!() };
        let frames = go_frames(&g, b);
        assert_eq!(frames.len(), 3);
        assert_eq!((frames[0].by, frames[0].text.as_str(), frames[0].at), (Player::Engram, "pass", None));
        assert_eq!(frames[1].by, Player::Owner);
        assert_eq!(frames[1].at, go::parse_point("A1", 9));
        assert_eq!(frames[2].taken, vec![go::parse_point("A1", 9).unwrap()]);
    }

    #[test]
    fn dama_frames_carry_each_jumped_square_in_order_and_tavla_frames_the_position_after_each_turn() {
        let mut g = Game::fresh(GameKind::Dama, Color::Black, Player::Owner, 0);
        if let Board::Dama(d) = &mut g.board {
            for m in ["a3-a4", "a6-a5"] {
                d.play(m).unwrap();
            }
        }
        let Board::Dama(d) = &g.board else { unreachable!() };
        let next = d.legal();
        assert!(next.iter().all(|s| !s.taken.is_empty()), "white must take");
        let mut d2 = d.clone();
        d2.apply(&next[0]);
        let frames = dama_frames(&g, &d2);
        assert_eq!(frames.len(), 3);
        assert_eq!(frames[0].by, Player::Engram);
        assert_eq!(frames[1].by, Player::Owner);
        assert_eq!(frames[2].by, Player::Engram);
        assert_eq!(frames[2].taken, next[0].taken);
        assert_eq!(frames[2].path, next[0].path);
        assert!(frames[2].taken.iter().all(|t| frames[2].cells[*t as usize].is_empty()));
        assert_eq!(dama_start().iter().filter(|c| !c.is_empty()).count(), 32);

        let mut t = Game::fresh(GameKind::Tavla, Color::White, Player::Owner, 0);
        if let Board::Tavla(tv) = &mut t.board {
            *tv = tavla::Tavla::new([3, 1]);
            tv.play("8/5 6/5").unwrap();
            tv.roll([6, 4]);
            tv.play("24/18 18/14").unwrap();
        }
        let Board::Tavla(tv) = &t.board else { unreachable!() };
        let frames = tavla_frames(&t, tv);
        assert_eq!(frames.len(), 2);
        assert_eq!(frames[0].by, Player::Owner);
        assert_eq!(frames[0].text, "3-1: 8/5 6/5");
        assert_eq!(frames[0].after.owner[5], 2);
        assert_eq!(frames[1].by, Player::Engram);
        assert_eq!(frames[1].after.engram[14], 1);
        assert_eq!(frames[1].after.engram[24], 1);
        assert_eq!(frames[1].after.owner, tv.board.side(Color::White).to_vec());
        assert_eq!(tavla_start(&t).owner[13], 5);
    }
}
