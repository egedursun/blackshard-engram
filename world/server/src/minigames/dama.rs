use serde::{Deserialize, Serialize};

use super::chess::{at, file_of, name, parse_square, rank_of, Color, Square};
use crate::rules::minigames::{DAMA_QUIET_PLIES, DAMA_REPEATS};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct Man {
    pub color: Color,
    pub king: bool,
}

pub type Board = [Option<Man>; 64];

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Step {
    pub path: Vec<Square>,
    pub taken: Vec<Square>,
}

impl Step {
    pub fn from(&self) -> Square {
        self.path[0]
    }

    pub fn to(&self) -> Square {
        *self.path.last().unwrap_or(&self.path[0])
    }

    pub fn text(&self) -> String {
        let sep = if self.taken.is_empty() { "-" } else { "x" };
        self.path.iter().map(|s| name(*s)).collect::<Vec<_>>().join(sep)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Illegal {
    Unreadable,
    Empty,
    NotYours,
    MustCapture,
    MustCaptureMore,
    Backward,
    Unreachable,
    Ambiguous,
}

const DIRS: [(i8, i8); 4] = [(0, 1), (1, 0), (0, -1), (-1, 0)];

fn forward(color: Color) -> i8 {
    if color == Color::White {
        1
    } else {
        -1
    }
}

fn last_rank(color: Color) -> i8 {
    if color == Color::White {
        7
    } else {
        0
    }
}

pub fn start() -> Board {
    let mut board = [None; 64];
    for file in 0..8 {
        for (rank, color) in [(1, Color::White), (2, Color::White), (5, Color::Black), (6, Color::Black)] {
            board[at(file, rank).unwrap() as usize] = Some(Man { color, king: false });
        }
    }
    board
}

fn dirs_of(man: Man) -> Vec<(i8, i8)> {
    if man.king {
        DIRS.to_vec()
    } else {
        let f = forward(man.color);
        vec![(0, f), (1, 0), (-1, 0)]
    }
}

fn captures_from(board: &Board, from: Square, man: Man, came: Option<(i8, i8)>, path: &mut Vec<Square>, taken: &mut Vec<Square>, out: &mut Vec<Step>) {
    let mut further = false;
    for (df, dr) in dirs_of(man) {
        if came.is_some_and(|(cf, cr)| cf == -df && cr == -dr) {
            continue;
        }
        let (f, r) = (file_of(from), rank_of(from));
        let mut x = f + df;
        let mut y = r + dr;
        let mut victim = None;
        while let Some(s) = at(x, y) {
            match board[s as usize] {
                None if man.king => {}
                None => break,
                Some(o) if o.color != man.color => {
                    victim = Some(s);
                    break;
                }
                Some(_) => break,
            }
            x += df;
            y += dr;
        }
        let Some(victim) = victim else { continue };
        let (mut lx, mut ly) = (file_of(victim) + df, rank_of(victim) + dr);
        while let Some(land) = at(lx, ly) {
            if board[land as usize].is_some() {
                break;
            }
            further = true;
            let mut next = *board;
            next[victim as usize] = None;
            next[from as usize] = None;
            next[land as usize] = Some(man);
            path.push(land);
            taken.push(victim);
            captures_from(&next, land, man, Some((df, dr)), path, taken, out);
            path.pop();
            taken.pop();
            if !man.king {
                break;
            }
            lx += df;
            ly += dr;
        }
    }
    if !further && !taken.is_empty() {
        out.push(Step {
            path: path.clone(),
            taken: taken.clone(),
        });
    }
}

pub fn legal(board: &Board, turn: Color) -> Vec<Step> {
    let mut captures = Vec::new();
    for from in 0..64u8 {
        let Some(man) = board[from as usize].filter(|m| m.color == turn) else {
            continue;
        };
        let mut path = vec![from];
        captures_from(board, from, man, None, &mut path, &mut Vec::new(), &mut captures);
    }
    if let Some(most) = captures.iter().map(|s| s.taken.len()).max() {
        captures.retain(|s| s.taken.len() == most);
        captures.dedup();
        return captures;
    }
    let mut quiet = Vec::new();
    for from in 0..64u8 {
        let Some(man) = board[from as usize].filter(|m| m.color == turn) else {
            continue;
        };
        for (df, dr) in dirs_of(man) {
            let (mut x, mut y) = (file_of(from) + df, rank_of(from) + dr);
            while let Some(to) = at(x, y) {
                if board[to as usize].is_some() {
                    break;
                }
                quiet.push(Step {
                    path: vec![from, to],
                    taken: vec![],
                });
                if !man.king {
                    break;
                }
                x += df;
                y += dr;
            }
        }
    }
    quiet
}

pub fn apply(board: &Board, step: &Step) -> Board {
    let mut next = *board;
    let Some(mut man) = board[step.from() as usize] else { return next };
    for t in &step.taken {
        next[*t as usize] = None;
    }
    next[step.from() as usize] = None;
    if rank_of(step.to()) == last_rank(man.color) {
        man.king = true;
    }
    next[step.to() as usize] = Some(man);
    next
}

pub fn read(board: &Board, turn: Color, text: &str) -> Result<Step, Illegal> {
    let squares: Option<Vec<Square>> = text
        .split(['-', 'x', 'X', ':', '*', ' ', ',', '>'])
        .filter(|p| !p.is_empty())
        .map(parse_square)
        .collect();
    let squares = squares.filter(|s| s.len() >= 2).ok_or(Illegal::Unreadable)?;
    let from = squares[0];
    let Some(man) = board[from as usize] else { return Err(Illegal::Empty) };
    if man.color != turn {
        return Err(Illegal::NotYours);
    }
    let all = legal(board, turn);
    let exact: Vec<&Step> = all.iter().filter(|s| s.path == squares).collect();
    if exact.len() == 1 {
        return Ok(exact[0].clone());
    }
    let ends: Vec<&Step> = all.iter().filter(|s| s.from() == from && s.to() == *squares.last().unwrap()).collect();
    match ends.len() {
        1 if squares.len() == 2 => return Ok(ends[0].clone()),
        n if n > 1 && squares.len() == 2 => return Err(Illegal::Ambiguous),
        _ => {}
    }
    let capturing = all.first().is_some_and(|s| !s.taken.is_empty());
    if capturing {
        let mut partial = Vec::new();
        let mut path = vec![from];
        captures_from(board, from, man, None, &mut path, &mut Vec::new(), &mut partial);
        let prefix = |s: &Step| s.path.len() >= squares.len() && s.path[..squares.len()] == squares[..];
        if partial.iter().any(prefix) || all.iter().any(prefix) {
            return Err(Illegal::MustCaptureMore);
        }
        return Err(Illegal::MustCapture);
    }
    let to = squares[1];
    if !man.king && squares.len() == 2 && file_of(to) == file_of(from) && (rank_of(to) - rank_of(from)) * forward(man.color) < 0 {
        return Err(Illegal::Backward);
    }
    Err(Illegal::Unreachable)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum End {
    NoMoves,
    BareKings,
    Repetition,
    Quiet,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Played {
    pub text: String,
    pub by: Color,
    pub path: Vec<Square>,
    pub taken: usize,
    pub crowned: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Dama {
    pub board: Vec<Option<Man>>,
    pub turn: Color,
    pub moves: Vec<Played>,
    pub quiet: u32,
    pub seen: Vec<String>,
}

impl Default for Dama {
    fn default() -> Self {
        Dama::new()
    }
}

pub fn key(board: &Board, turn: Color) -> String {
    let mut out: String = board
        .iter()
        .map(|c| match c {
            None => '.',
            Some(Man {
                color: Color::White,
                king: false,
            }) => 'w',
            Some(Man {
                color: Color::White,
                king: true,
            }) => 'W',
            Some(Man {
                color: Color::Black,
                king: false,
            }) => 'b',
            Some(Man {
                color: Color::Black,
                king: true,
            }) => 'B',
        })
        .collect();
    out.push(if turn == Color::White { 'w' } else { 'b' });
    out
}

impl Dama {
    pub fn new() -> Dama {
        let board = start();
        Dama {
            board: board.to_vec(),
            turn: Color::White,
            moves: Vec::new(),
            quiet: 0,
            seen: vec![key(&board, Color::White)],
        }
    }

    pub fn from_board(board: Board, turn: Color) -> Dama {
        Dama {
            board: board.to_vec(),
            turn,
            moves: Vec::new(),
            quiet: 0,
            seen: vec![key(&board, turn)],
        }
    }

    pub fn grid(&self) -> Board {
        let mut out = [None; 64];
        for (i, c) in self.board.iter().take(64).enumerate() {
            out[i] = *c;
        }
        out
    }

    pub fn legal(&self) -> Vec<Step> {
        legal(&self.grid(), self.turn)
    }

    pub fn play(&mut self, text: &str) -> Result<Played, Illegal> {
        let board = self.grid();
        let step = read(&board, self.turn, text)?;
        Ok(self.apply(&step))
    }

    pub fn apply(&mut self, step: &Step) -> Played {
        let board = self.grid();
        let man = board[step.from() as usize];
        let next = apply(&board, step);
        let crowned = man.is_some_and(|m| !m.king) && next[step.to() as usize].is_some_and(|m| m.king);
        let played = Played {
            text: step.text(),
            by: self.turn,
            path: step.path.clone(),
            taken: step.taken.len(),
            crowned,
        };
        let progress = !step.taken.is_empty() || man.is_some_and(|m| !m.king);
        self.quiet = if progress { 0 } else { self.quiet + 1 };
        self.board = next.to_vec();
        self.turn = self.turn.other();
        self.seen.push(key(&next, self.turn));
        self.moves.push(played.clone());
        played
    }

    pub fn count(&self, color: Color) -> (usize, usize) {
        let mine: Vec<&Man> = self.board.iter().flatten().filter(|m| m.color == color).collect();
        (mine.iter().filter(|m| !m.king).count(), mine.iter().filter(|m| m.king).count())
    }

    pub fn end(&self) -> Option<End> {
        if self.legal().is_empty() {
            return Some(End::NoMoves);
        }
        let (wm, wk) = self.count(Color::White);
        let (bm, bk) = self.count(Color::Black);
        if wm == 0 && bm == 0 && wk == 1 && bk == 1 {
            return Some(End::BareKings);
        }
        let last = self.seen.last()?;
        if self.seen.iter().filter(|k| *k == last).count() >= DAMA_REPEATS {
            return Some(End::Repetition);
        }
        if self.quiet >= DAMA_QUIET_PLIES {
            return Some(End::Quiet);
        }
        None
    }

    pub fn diagram(&self) -> String {
        let board = self.grid();
        let mut rows = Vec::new();
        for rank in (0..8).rev() {
            let cells: Vec<String> = (0..8)
                .map(|file| {
                    match board[(rank * 8 + file) as usize] {
                        None => '.',
                        Some(Man {
                            color: Color::White,
                            king: false,
                        }) => 'w',
                        Some(Man {
                            color: Color::White,
                            king: true,
                        }) => 'W',
                        Some(Man {
                            color: Color::Black,
                            king: false,
                        }) => 'b',
                        Some(Man {
                            color: Color::Black,
                            king: true,
                        }) => 'B',
                    }
                    .to_string()
                })
                .collect();
            rows.push(format!("{} {}", rank + 1, cells.join(" ")));
        }
        rows.push("  a b c d e f g h".into());
        rows.join("\n")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sq(s: &str) -> Square {
        parse_square(s).unwrap()
    }

    fn board(white: &[(&str, bool)], black: &[(&str, bool)]) -> Board {
        let mut b = [None; 64];
        for (s, king) in white {
            b[sq(s) as usize] = Some(Man {
                color: Color::White,
                king: *king,
            });
        }
        for (s, king) in black {
            b[sq(s) as usize] = Some(Man {
                color: Color::Black,
                king: *king,
            });
        }
        b
    }

    fn texts(steps: &[Step]) -> Vec<String> {
        let mut out: Vec<String> = steps.iter().map(Step::text).collect();
        out.sort();
        out
    }

    #[test]
    fn the_start_has_sixteen_men_a_side_and_only_the_front_row_moves_forward() {
        let game = Dama::new();
        assert_eq!(game.count(Color::White), (16, 0));
        assert_eq!(game.count(Color::Black), (16, 0));
        assert_eq!(game.legal().len(), 8, "eight front men step one square forward; sideways is blocked");
        assert!(game.legal().iter().all(|s| rank_of(s.to()) == 3));
    }

    #[test]
    fn men_step_forward_or_sideways_never_back_and_capture_orthogonally() {
        let b = board(&[("d4", false)], &[("a8", false)]);
        assert_eq!(texts(&legal(&b, Color::White)), vec!["d4-c4", "d4-d5", "d4-e4"]);
        assert_eq!(read(&b, Color::White, "d4-d3"), Err(Illegal::Backward));
        assert_eq!(read(&b, Color::White, "d4-f4"), Err(Illegal::Unreachable));
        let take = board(&[("d4", false)], &[("d5", false), ("e4", false), ("d3", false)]);
        assert_eq!(texts(&legal(&take, Color::White)), vec!["d4xd6", "d4xf4"], "a man never captures backwards");
        assert_eq!(read(&take, Color::White, "d4-c4"), Err(Illegal::MustCapture));
    }

    #[test]
    fn the_longest_capture_is_compulsory_and_pieces_leave_the_board_as_they_are_jumped() {
        let b = board(&[("b2", false)], &[("b3", false), ("c4", false), ("e4", false), ("a3", false)]);
        let all = legal(&b, Color::White);
        assert_eq!(texts(&all), vec!["b2xb4xd4xf4"]);
        assert_eq!(all[0].taken.len(), 3);
        assert_eq!(read(&b, Color::White, "b2xb4"), Err(Illegal::MustCaptureMore));
        assert_eq!(read(&b, Color::White, "b2xf4").map(|s| s.taken.len()), Ok(3));
        let after = apply(&b, &all[0]);
        assert_eq!(after.iter().flatten().filter(|m| m.color == Color::Black).count(), 1);
        let around = board(&[("c3", true)], &[("c5", false), ("e6", false), ("e3", false), ("c2", false)]);
        let longest = legal(&around, Color::White);
        assert!(longest.iter().all(|s| s.taken.len() == longest[0].taken.len()));
        assert!(longest[0].taken.len() >= 2);
    }

    #[test]
    fn a_flying_king_lands_anywhere_beyond_and_never_turns_back_mid_capture() {
        let b = board(&[("a1", true)], &[("a4", false), ("h8", false)]);
        assert_eq!(texts(&legal(&b, Color::White)), vec!["a1xa5", "a1xa6", "a1xa7", "a1xa8"]);
        let turn = board(&[("d1", true)], &[("d3", false), ("d6", false)]);
        let all = legal(&turn, Color::White);
        assert!(all.iter().all(|s| s.taken.len() == 2), "{:?}", texts(&all));
        let no_reverse = board(&[("d4", true)], &[("d6", false), ("d2", false)]);
        let all = legal(&no_reverse, Color::White);
        assert!(
            all.iter().all(|s| s.taken.len() == 1),
            "jumping d6 then back over d2 would be a 180° turn: {:?}",
            texts(&all)
        );
        let slide = board(&[("d4", true)], &[("h8", false)]);
        assert_eq!(legal(&slide, Color::White).len(), 14);
    }

    #[test]
    fn a_man_reaching_the_last_row_is_crowned_and_a_side_with_no_move_loses() {
        let mut game = Dama::from_board(board(&[("c7", false), ("a1", false)], &[("h5", false)]), Color::White);
        let p = game.play("c7-c8").unwrap();
        assert!(p.crowned);
        assert_eq!(game.count(Color::White), (1, 1));
        let stuck = Dama::from_board(board(&[("a8", false)], &[("a1", false), ("b2", false)]), Color::Black);
        assert!(!stuck.legal().is_empty());
        let mut wipe = Dama::from_board(board(&[("d4", false)], &[("d5", false)]), Color::White);
        wipe.play("d4xd6").unwrap();
        assert_eq!(wipe.end(), Some(End::NoMoves));
        let kings = Dama::from_board(board(&[("a1", true)], &[("h8", true)]), Color::White);
        assert_eq!(kings.end(), Some(End::BareKings));
    }

    #[test]
    fn a_text_that_names_no_board_square_is_unreadable_and_the_other_sides_man_is_not_yours() {
        let game = Dama::new();
        let b = game.grid();
        assert_eq!(read(&b, Color::White, "hello"), Err(Illegal::Unreadable));
        assert_eq!(read(&b, Color::White, "a4-a5"), Err(Illegal::Empty));
        assert_eq!(read(&b, Color::White, "a7-a6"), Err(Illegal::NotYours));
        assert_eq!(read(&b, Color::White, "a3 a4").map(|s| s.text()), Ok("a3-a4".into()));
    }
}
