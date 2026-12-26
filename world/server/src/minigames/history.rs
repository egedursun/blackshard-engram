use super::chess::{self, Color, Piece, Position};
use super::facts::{chess_cell, dama_cell, hop_view};
use super::{dama, tavla, ChessFrame, DamaFrame, Game, Player, TavlaFrame, TavlaPosition};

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
