use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::rules::minigames::{CHESS_FIFTY_HALFMOVES, CHESS_REPEATS};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Color {
    White,
    Black,
}

impl Color {
    pub fn other(self) -> Color {
        match self {
            Color::White => Color::Black,
            Color::Black => Color::White,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Piece {
    Pawn,
    Knight,
    Bishop,
    Rook,
    Queen,
    King,
}

impl Piece {
    pub fn letter(self) -> char {
        match self {
            Piece::Pawn => 'p',
            Piece::Knight => 'n',
            Piece::Bishop => 'b',
            Piece::Rook => 'r',
            Piece::Queen => 'q',
            Piece::King => 'k',
        }
    }

    pub fn of_letter(c: char) -> Option<Piece> {
        Some(match c.to_ascii_lowercase() {
            'p' => Piece::Pawn,
            'n' => Piece::Knight,
            'b' => Piece::Bishop,
            'r' => Piece::Rook,
            'q' => Piece::Queen,
            'k' => Piece::King,
            _ => return None,
        })
    }

    pub fn worth(self) -> u32 {
        match self {
            Piece::Pawn => 1,
            Piece::Knight | Piece::Bishop => 3,
            Piece::Rook => 5,
            Piece::Queen => 9,
            Piece::King => 0,
        }
    }
}

pub type Square = u8;
pub type Cell = Option<(Color, Piece)>;

pub fn file_of(s: Square) -> i8 {
    (s % 8) as i8
}

pub fn rank_of(s: Square) -> i8 {
    (s / 8) as i8
}

pub fn at(file: i8, rank: i8) -> Option<Square> {
    ((0..8).contains(&file) && (0..8).contains(&rank)).then(|| (rank * 8 + file) as Square)
}

pub fn name(s: Square) -> String {
    format!("{}{}", (b'a' + s % 8) as char, s / 8 + 1)
}

pub fn parse_square(text: &str) -> Option<Square> {
    let b = text.as_bytes();
    if b.len() != 2 {
        return None;
    }
    let f = b[0].to_ascii_lowercase().checked_sub(b'a')? as i8;
    let r = b[1].checked_sub(b'1')? as i8;
    at(f, r)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Move {
    pub from: Square,
    pub to: Square,
    pub promo: Option<Piece>,
}

impl Move {
    pub fn uci(&self) -> String {
        let mut out = format!("{}{}", name(self.from), name(self.to));
        if let Some(p) = self.promo {
            out.push(p.letter());
        }
        out
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Position {
    pub board: [Cell; 64],
    pub turn: Color,
    pub castling: [bool; 4],
    pub ep: Option<Square>,
    pub halfmove: u32,
    pub fullmove: u32,
}

const KNIGHT: [(i8, i8); 8] = [(1, 2), (2, 1), (2, -1), (1, -2), (-1, -2), (-2, -1), (-2, 1), (-1, 2)];
const KING: [(i8, i8); 8] = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)];
const ROOK: [(i8, i8); 4] = [(1, 0), (0, 1), (-1, 0), (0, -1)];
const BISHOP: [(i8, i8); 4] = [(1, 1), (-1, 1), (-1, -1), (1, -1)];
pub const START: &str = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const PROMOS: [Piece; 4] = [Piece::Queen, Piece::Rook, Piece::Bishop, Piece::Knight];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Illegal {
    Unreadable,
    Empty,
    NotYours,
    Unreachable,
    Exposed,
    StillInCheck,
    Promotion,
    Ambiguous,
}

impl Position {
    pub fn start() -> Position {
        Position::from_fen(START).expect("the start position reads")
    }

    pub fn from_fen(fen: &str) -> Option<Position> {
        let mut parts = fen.split_whitespace();
        let placement = parts.next()?;
        let mut board = [None; 64];
        let ranks: Vec<&str> = placement.split('/').collect();
        if ranks.len() != 8 {
            return None;
        }
        for (i, row) in ranks.iter().enumerate() {
            let rank = 7 - i as i8;
            let mut file = 0i8;
            for c in row.chars() {
                if let Some(n) = c.to_digit(10) {
                    file += n as i8;
                } else {
                    let piece = Piece::of_letter(c)?;
                    let color = if c.is_ascii_uppercase() { Color::White } else { Color::Black };
                    board[at(file, rank)? as usize] = Some((color, piece));
                    file += 1;
                }
            }
            if file != 8 {
                return None;
            }
        }
        let turn = match parts.next()? {
            "w" => Color::White,
            "b" => Color::Black,
            _ => return None,
        };
        let rights = parts.next().unwrap_or("-");
        let castling = [rights.contains('K'), rights.contains('Q'), rights.contains('k'), rights.contains('q')];
        let ep = match parts.next().unwrap_or("-") {
            "-" => None,
            s => Some(parse_square(s)?),
        };
        let halfmove = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let fullmove = parts.next().and_then(|s| s.parse().ok()).unwrap_or(1);
        Some(Position {
            board,
            turn,
            castling,
            ep,
            halfmove,
            fullmove,
        })
    }

    fn placement(&self) -> String {
        let mut out = String::new();
        for rank in (0..8).rev() {
            let mut gap = 0;
            for file in 0..8 {
                match self.board[(rank * 8 + file) as usize] {
                    None => gap += 1,
                    Some((color, piece)) => {
                        if gap > 0 {
                            out.push_str(&gap.to_string());
                            gap = 0;
                        }
                        let c = piece.letter();
                        out.push(if color == Color::White { c.to_ascii_uppercase() } else { c });
                    }
                }
            }
            if gap > 0 {
                out.push_str(&gap.to_string());
            }
            if rank > 0 {
                out.push('/');
            }
        }
        out
    }

    fn rights(&self) -> String {
        let marks: String = ['K', 'Q', 'k', 'q'].iter().zip(self.castling).filter(|(_, on)| *on).map(|(c, _)| *c).collect();
        if marks.is_empty() {
            "-".into()
        } else {
            marks
        }
    }

    pub fn fen(&self) -> String {
        format!(
            "{} {} {} {} {} {}",
            self.placement(),
            if self.turn == Color::White { "w" } else { "b" },
            self.rights(),
            self.ep.map(name).unwrap_or_else(|| "-".into()),
            self.halfmove,
            self.fullmove
        )
    }

    pub fn key(&self) -> String {
        let ep = self.ep.filter(|e| {
            self.legal_moves()
                .iter()
                .any(|m| m.to == *e && self.board[m.from as usize].is_some_and(|(_, p)| p == Piece::Pawn))
        });
        format!(
            "{} {} {} {}",
            self.placement(),
            if self.turn == Color::White { "w" } else { "b" },
            self.rights(),
            ep.map(name).unwrap_or_else(|| "-".into())
        )
    }

    pub fn king(&self, color: Color) -> Option<Square> {
        (0..64u8).find(|s| self.board[*s as usize] == Some((color, Piece::King)))
    }

    pub fn attacked(&self, sq: Square, by: Color) -> bool {
        let (f, r) = (file_of(sq), rank_of(sq));
        let has = |s: Option<Square>, pieces: &[Piece]| s.and_then(|s| self.board[s as usize]).is_some_and(|(c, p)| c == by && pieces.contains(&p));
        let back = if by == Color::White { -1 } else { 1 };
        if has(at(f - 1, r + back), &[Piece::Pawn]) || has(at(f + 1, r + back), &[Piece::Pawn]) {
            return true;
        }
        if KNIGHT.iter().any(|(df, dr)| has(at(f + df, r + dr), &[Piece::Knight])) {
            return true;
        }
        if KING.iter().any(|(df, dr)| has(at(f + df, r + dr), &[Piece::King])) {
            return true;
        }
        let ray = |dirs: &[(i8, i8)], pieces: &[Piece]| {
            dirs.iter().any(|(df, dr)| {
                let (mut x, mut y) = (f + df, r + dr);
                while let Some(s) = at(x, y) {
                    if let Some((c, p)) = self.board[s as usize] {
                        return c == by && pieces.contains(&p);
                    }
                    x += df;
                    y += dr;
                }
                false
            })
        };
        ray(&ROOK, &[Piece::Rook, Piece::Queen]) || ray(&BISHOP, &[Piece::Bishop, Piece::Queen])
    }

    pub fn in_check(&self, color: Color) -> bool {
        self.king(color).is_some_and(|k| self.attacked(k, color.other()))
    }

    fn pawn_moves(&self, from: Square, out: &mut Vec<Move>) {
        let me = self.turn;
        let (f, r) = (file_of(from), rank_of(from));
        let dir = if me == Color::White { 1 } else { -1 };
        let start = if me == Color::White { 1 } else { 6 };
        let last = if me == Color::White { 7 } else { 0 };
        let push = |to: Square, out: &mut Vec<Move>| {
            if rank_of(to) == last {
                for p in PROMOS {
                    out.push(Move { from, to, promo: Some(p) });
                }
            } else {
                out.push(Move { from, to, promo: None });
            }
        };
        if let Some(one) = at(f, r + dir).filter(|s| self.board[*s as usize].is_none()) {
            push(one, out);
            if r == start {
                if let Some(two) = at(f, r + 2 * dir).filter(|s| self.board[*s as usize].is_none()) {
                    out.push(Move { from, to: two, promo: None });
                }
            }
        }
        for df in [-1, 1] {
            if let Some(to) = at(f + df, r + dir) {
                let enemy = self.board[to as usize].is_some_and(|(c, _)| c != me);
                if enemy || self.ep == Some(to) {
                    push(to, out);
                }
            }
        }
    }

    pub fn pseudo_moves(&self) -> Vec<Move> {
        let me = self.turn;
        let mut out = Vec::with_capacity(48);
        for from in 0..64u8 {
            let Some((c, piece)) = self.board[from as usize] else { continue };
            if c != me {
                continue;
            }
            let (f, r) = (file_of(from), rank_of(from));
            let step = |dirs: &[(i8, i8)], slide: bool, out: &mut Vec<Move>| {
                for (df, dr) in dirs {
                    let (mut x, mut y) = (f + df, r + dr);
                    while let Some(to) = at(x, y) {
                        match self.board[to as usize] {
                            None => out.push(Move { from, to, promo: None }),
                            Some((oc, _)) => {
                                if oc != me {
                                    out.push(Move { from, to, promo: None });
                                }
                                break;
                            }
                        }
                        if !slide {
                            break;
                        }
                        x += df;
                        y += dr;
                    }
                }
            };
            match piece {
                Piece::Pawn => self.pawn_moves(from, &mut out),
                Piece::Knight => step(&KNIGHT, false, &mut out),
                Piece::Bishop => step(&BISHOP, true, &mut out),
                Piece::Rook => step(&ROOK, true, &mut out),
                Piece::Queen => {
                    step(&ROOK, true, &mut out);
                    step(&BISHOP, true, &mut out);
                }
                Piece::King => {
                    step(&KING, false, &mut out);
                    self.castles(from, &mut out);
                }
            }
        }
        out
    }

    fn castles(&self, from: Square, out: &mut Vec<Move>) {
        let me = self.turn;
        let (home, rights) = if me == Color::White { (4u8, [0usize, 1]) } else { (60u8, [2, 3]) };
        if from != home || self.attacked(from, me.other()) {
            return;
        }
        let empty = |s: u8| self.board[s as usize].is_none();
        let safe = |s: u8| !self.attacked(s, me.other());
        let rook = |s: u8| self.board[s as usize] == Some((me, Piece::Rook));
        if self.castling[rights[0]] && empty(home + 1) && empty(home + 2) && rook(home + 3) && safe(home + 1) && safe(home + 2) {
            out.push(Move {
                from,
                to: home + 2,
                promo: None,
            });
        }
        if self.castling[rights[1]] && empty(home - 1) && empty(home - 2) && empty(home - 3) && rook(home - 4) && safe(home - 1) && safe(home - 2) {
            out.push(Move {
                from,
                to: home - 2,
                promo: None,
            });
        }
    }

    pub fn make(&self, m: Move) -> Position {
        let mut next = self.clone();
        let me = self.turn;
        let Some((_, piece)) = self.board[m.from as usize] else { return next };
        let captured = self.board[m.to as usize];
        next.board[m.from as usize] = None;
        next.board[m.to as usize] = Some((me, m.promo.unwrap_or(piece)));
        if piece == Piece::Pawn && Some(m.to) == self.ep && captured.is_none() {
            let behind = if me == Color::White { m.to - 8 } else { m.to + 8 };
            next.board[behind as usize] = None;
        }
        if piece == Piece::King && (m.to as i8 - m.from as i8).abs() == 2 {
            let (rook_from, rook_to) = if m.to > m.from { (m.from + 3, m.from + 1) } else { (m.from - 4, m.from - 1) };
            next.board[rook_to as usize] = next.board[rook_from as usize].take();
        }
        next.ep = (piece == Piece::Pawn && (m.to as i8 - m.from as i8).abs() == 16).then(|| (m.from + m.to) / 2);
        for (i, corner) in [7u8, 0, 63, 56].iter().enumerate() {
            if m.from == *corner || m.to == *corner {
                next.castling[i] = false;
            }
        }
        if piece == Piece::King {
            let i = if me == Color::White { 0 } else { 2 };
            next.castling[i] = false;
            next.castling[i + 1] = false;
        }
        next.halfmove = if piece == Piece::Pawn || captured.is_some() { 0 } else { self.halfmove + 1 };
        if me == Color::Black {
            next.fullmove += 1;
        }
        next.turn = me.other();
        next
    }

    pub fn legal_moves(&self) -> Vec<Move> {
        self.pseudo_moves().into_iter().filter(|m| !self.make(*m).in_check(self.turn)).collect()
    }

    pub fn perft(&self, depth: u32) -> u64 {
        if depth == 0 {
            return 1;
        }
        let moves = self.legal_moves();
        if depth == 1 {
            return moves.len() as u64;
        }
        moves.iter().map(|m| self.make(*m).perft(depth - 1)).sum()
    }

    pub fn is_capture(&self, m: Move) -> bool {
        self.board[m.to as usize].is_some() || (self.board[m.from as usize].is_some_and(|(_, p)| p == Piece::Pawn) && Some(m.to) == self.ep)
    }

    pub fn san(&self, m: Move) -> String {
        let Some((_, piece)) = self.board[m.from as usize] else { return m.uci() };
        let mut out = String::new();
        if piece == Piece::King && (m.to as i8 - m.from as i8).abs() == 2 {
            out.push_str(if m.to > m.from { "O-O" } else { "O-O-O" });
        } else {
            let capture = self.is_capture(m);
            if piece == Piece::Pawn {
                if capture {
                    out.push((b'a' + m.from % 8) as char);
                }
            } else {
                out.push(piece.letter().to_ascii_uppercase());
                let rivals: Vec<Move> = self
                    .legal_moves()
                    .into_iter()
                    .filter(|o| o.to == m.to && o.from != m.from && self.board[o.from as usize].is_some_and(|(_, p)| p == piece))
                    .collect();
                if !rivals.is_empty() {
                    let same_file = rivals.iter().any(|o| file_of(o.from) == file_of(m.from));
                    let same_rank = rivals.iter().any(|o| rank_of(o.from) == rank_of(m.from));
                    if !same_file {
                        out.push((b'a' + m.from % 8) as char);
                    } else if !same_rank {
                        out.push((b'1' + m.from / 8) as char);
                    } else {
                        out.push_str(&name(m.from));
                    }
                }
            }
            if capture {
                out.push('x');
            }
            out.push_str(&name(m.to));
            if let Some(p) = m.promo {
                out.push('=');
                out.push(p.letter().to_ascii_uppercase());
            }
        }
        let next = self.make(m);
        if next.in_check(next.turn) {
            out.push(if next.legal_moves().is_empty() { '#' } else { '+' });
        }
        out
    }

    pub fn read(&self, text: &str) -> Result<Move, Illegal> {
        let clean: String = text.trim().chars().filter(|c| !matches!(c, '+' | '#' | '!' | '?' | ' ')).collect();
        let legal = self.legal_moves();
        let castle = clean.replace('0', "O").to_ascii_uppercase();
        if castle == "O-O" || castle == "O-O-O" {
            let long = castle == "O-O-O";
            let wanted = self.king(self.turn).map(|k| if long { k.wrapping_sub(2) } else { k + 2 });
            return legal
                .iter()
                .find(|m| Some(m.from) == self.king(self.turn) && Some(m.to) == wanted)
                .copied()
                .ok_or(Illegal::Unreachable);
        }
        if let Some(m) = self.read_coordinates(&clean, &legal)? {
            return Ok(m);
        }
        self.read_san(&clean, &legal)
    }

    fn read_coordinates(&self, clean: &str, legal: &[Move]) -> Result<Option<Move>, Illegal> {
        let plain: String = clean.chars().filter(|c| !matches!(c, '-' | 'x' | '=' | ':')).collect();
        let lower = plain.to_ascii_lowercase();
        if lower.len() < 4 || lower.len() > 5 {
            return Ok(None);
        }
        let (Some(from), Some(to)) = (parse_square(&lower[0..2]), parse_square(&lower[2..4])) else {
            return Ok(None);
        };
        let promo = match lower.chars().nth(4) {
            None => None,
            Some(c) => Some(Piece::of_letter(c).filter(|p| PROMOS.contains(p)).ok_or(Illegal::Unreadable)?),
        };
        let Some((color, _)) = self.board[from as usize] else {
            return Err(Illegal::Empty);
        };
        if color != self.turn {
            return Err(Illegal::NotYours);
        }
        let mv = Move { from, to, promo };
        if legal.contains(&mv) {
            return Ok(Some(mv));
        }
        if promo.is_none() && legal.iter().any(|m| m.from == from && m.to == to && m.promo.is_some()) {
            return Err(Illegal::Promotion);
        }
        Err(self.blocked_reason(from, to))
    }

    fn blocked_reason(&self, from: Square, to: Square) -> Illegal {
        if self.pseudo_moves().iter().any(|m| m.from == from && m.to == to) {
            if self.in_check(self.turn) {
                Illegal::StillInCheck
            } else {
                Illegal::Exposed
            }
        } else {
            Illegal::Unreachable
        }
    }

    fn read_san(&self, clean: &str, legal: &[Move]) -> Result<Move, Illegal> {
        let text: String = clean.chars().filter(|c| !matches!(c, 'x' | ':' | '=' | '-')).collect();
        let mut chars: Vec<char> = text.chars().collect();
        let piece = match chars.first().copied() {
            Some(c) if "KQRBN".contains(c) => {
                chars.remove(0);
                Piece::of_letter(c).ok_or(Illegal::Unreadable)?
            }
            Some(_) => Piece::Pawn,
            None => return Err(Illegal::Unreadable),
        };
        let promo = match chars.last() {
            Some(c) if piece == Piece::Pawn && "QRBNqrn".contains(*c) => {
                let p = Piece::of_letter(*c);
                chars.pop();
                p
            }
            _ => None,
        };
        if chars.len() < 2 || chars.len() > 4 {
            return Err(Illegal::Unreadable);
        }
        let to_text: String = chars[chars.len() - 2..].iter().collect();
        let to = parse_square(&to_text).ok_or(Illegal::Unreadable)?;
        let mut file = None;
        let mut rank = None;
        for c in &chars[..chars.len() - 2] {
            match c {
                'a'..='h' => file = Some((*c as u8 - b'a') as i8),
                '1'..='8' => rank = Some((*c as u8 - b'1') as i8),
                _ => return Err(Illegal::Unreadable),
            }
        }
        let fits = |from: Square| {
            self.board[from as usize] == Some((self.turn, piece)) && file.is_none_or(|f| file_of(from) == f) && rank.is_none_or(|r| rank_of(from) == r)
        };
        let found: Vec<Move> = legal.iter().copied().filter(|m| m.to == to && fits(m.from) && m.promo == promo).collect();
        match found.len() {
            1 => return Ok(found[0]),
            0 => {}
            _ => return Err(Illegal::Ambiguous),
        }
        if promo.is_none() && legal.iter().any(|m| m.to == to && fits(m.from) && m.promo.is_some()) {
            return Err(Illegal::Promotion);
        }
        if !(0..64u8).any(fits) {
            return Err(Illegal::Empty);
        }
        if self.pseudo_moves().iter().any(|m| m.to == to && fits(m.from)) {
            return Err(if self.in_check(self.turn) { Illegal::StillInCheck } else { Illegal::Exposed });
        }
        Err(Illegal::Unreachable)
    }

    pub fn material(&self, color: Color) -> u32 {
        self.board.iter().flatten().filter(|(c, _)| *c == color).map(|(_, p)| p.worth()).sum()
    }

    pub fn insufficient(&self) -> bool {
        let pieces: Vec<(Square, Color, Piece)> = (0..64u8)
            .filter_map(|s| self.board[s as usize].map(|(c, p)| (s, c, p)))
            .filter(|(_, _, p)| *p != Piece::King)
            .collect();
        match pieces.as_slice() {
            [] => true,
            [(_, _, p)] => matches!(p, Piece::Bishop | Piece::Knight),
            many => {
                many.iter().all(|(_, _, p)| *p == Piece::Bishop) && {
                    let shade = |s: Square| (file_of(s) + rank_of(s)) % 2;
                    let first = shade(many[0].0);
                    many.iter().all(|(s, _, _)| shade(*s) == first)
                }
            }
        }
    }

    pub fn diagram(&self) -> String {
        let mut rows = Vec::new();
        for rank in (0..8).rev() {
            let mut row = format!("{} ", rank + 1);
            for file in 0..8 {
                let c = match self.board[(rank * 8 + file) as usize] {
                    None => '.',
                    Some((Color::White, p)) => p.letter().to_ascii_uppercase(),
                    Some((Color::Black, p)) => p.letter(),
                };
                row.push(c);
                if file < 7 {
                    row.push(' ');
                }
            }
            rows.push(row);
        }
        rows.push("  a b c d e f g h".into());
        rows.join("\n")
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum End {
    Checkmate,
    Stalemate,
    Repetition,
    Fifty,
    Material,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Played {
    pub uci: String,
    pub san: String,
    pub by: Color,
    pub capture: Option<char>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Chess {
    pub fen: String,
    pub moves: Vec<Played>,
    pub seen: Vec<String>,
}

impl Default for Chess {
    fn default() -> Self {
        Chess::new()
    }
}

impl Chess {
    pub fn new() -> Chess {
        let start = Position::start();
        Chess {
            fen: start.fen(),
            seen: vec![start.key()],
            moves: Vec::new(),
        }
    }

    pub fn position(&self) -> Position {
        Position::from_fen(&self.fen).unwrap_or_else(Position::start)
    }

    pub fn play(&mut self, text: &str) -> Result<Played, Illegal> {
        let pos = self.position();
        let m = pos.read(text)?;
        Ok(self.apply(&pos, m))
    }

    pub fn apply(&mut self, pos: &Position, m: Move) -> Played {
        let san = pos.san(m);
        let capture = if pos.is_capture(m) {
            Some(pos.board[m.to as usize].map(|(_, p)| p.letter()).unwrap_or('p'))
        } else {
            None
        };
        let next = pos.make(m);
        let played = Played {
            uci: m.uci(),
            san,
            by: pos.turn,
            capture,
        };
        self.fen = next.fen();
        self.seen.push(next.key());
        self.moves.push(played.clone());
        played
    }

    pub fn end(&self) -> Option<End> {
        let pos = self.position();
        if pos.legal_moves().is_empty() {
            return Some(if pos.in_check(pos.turn) { End::Checkmate } else { End::Stalemate });
        }
        if pos.insufficient() {
            return Some(End::Material);
        }
        let last = self.seen.last()?;
        if self.seen.iter().filter(|k| *k == last).count() >= CHESS_REPEATS {
            return Some(End::Repetition);
        }
        if pos.halfmove >= CHESS_FIFTY_HALFMOVES {
            return Some(End::Fifty);
        }
        None
    }

    pub fn captured(&self, by: Color) -> Vec<char> {
        self.moves.iter().filter(|m| m.by == by).filter_map(|m| m.capture).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn perft_counts_match_the_known_tables_for_the_start_and_the_tricky_positions() {
        let start = Position::start();
        assert_eq!([1, 2, 3, 4].map(|d| start.perft(d)), [20, 400, 8_902, 197_281]);
        let kiwipete = Position::from_fen("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1").unwrap();
        assert_eq!([1, 2, 3].map(|d| kiwipete.perft(d)), [48, 2_039, 97_862]);
        let endgame = Position::from_fen("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1").unwrap();
        assert_eq!([1, 2, 3, 4].map(|d| endgame.perft(d)), [14, 191, 2_812, 43_238]);
        let promotions = Position::from_fen("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1").unwrap();
        assert_eq!([1, 2, 3].map(|d| promotions.perft(d)), [6, 264, 9_467]);
        let fifth = Position::from_fen("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8").unwrap();
        assert_eq!([1, 2, 3].map(|d| fifth.perft(d)), [44, 1_486, 62_379]);
    }

    #[test]
    fn the_fen_reads_back_the_same_and_moves_name_themselves_in_san() {
        let start = Position::start();
        assert_eq!(start.fen(), START);
        let mut game = Chess::new();
        for (asked, san) in [
            ("e2e4", "e4"),
            ("e5", "e5"),
            ("Nf3", "Nf3"),
            ("b8c6", "Nc6"),
            ("Bb5", "Bb5"),
            ("a6", "a6"),
            ("O-O", "O-O"),
        ] {
            assert_eq!(game.play(asked).unwrap().san, san, "{asked}");
        }
        assert_eq!(game.position().fen(), "r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 1 4");
        let two_knights = Position::from_fen("k7/8/8/8/8/8/8/1N3N1K w - - 0 1").unwrap();
        let m = two_knights.read("Nd2").unwrap_err();
        assert_eq!(m, Illegal::Ambiguous);
        let m = two_knights.read("Nbd2").unwrap();
        assert_eq!(two_knights.san(m), "Nbd2");
    }

    #[test]
    fn an_illegal_move_is_refused_with_its_reason() {
        let start = Position::start();
        assert_eq!(start.read("e2e5"), Err(Illegal::Unreachable));
        assert_eq!(start.read("e3e4"), Err(Illegal::Empty));
        assert_eq!(start.read("e7e5"), Err(Illegal::NotYours));
        assert_eq!(start.read("hello"), Err(Illegal::Unreadable));
        assert_eq!(start.read("Ke2"), Err(Illegal::Unreachable));
        assert_eq!(start.read("O-O"), Err(Illegal::Unreachable));
        let pinned = Position::from_fen("4k3/8/8/8/8/8/4R3/4K2r w - - 0 1").unwrap();
        assert_eq!(pinned.read("e2d2"), Err(Illegal::StillInCheck));
        let pin = Position::from_fen("4r1k1/8/8/8/8/8/4B3/4K3 w - - 0 1").unwrap();
        assert_eq!(pin.read("e2d3"), Err(Illegal::Exposed));
        let promote = Position::from_fen("8/P6k/8/8/8/8/8/K7 w - - 0 1").unwrap();
        assert_eq!(promote.read("a7a8"), Err(Illegal::Promotion));
        assert_eq!(promote.san(promote.read("a7a8n").unwrap()), "a8=N");
        assert_eq!(promote.read("a8=Q").map(|m| m.promo), Ok(Some(Piece::Queen)));
    }

    #[test]
    fn en_passant_castling_through_check_and_promotion_follow_the_rules() {
        let mut game = Chess {
            fen: "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1".into(),
            moves: vec![],
            seen: vec![],
        };
        let p = game.play("exd6").unwrap();
        assert_eq!((p.san.as_str(), p.capture), ("exd6", Some('p')));
        assert_eq!(game.position().board[35], None);
        let through = Position::from_fen("4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1").unwrap();
        assert!(through.read("O-O").is_err(), "the king can't pass an attacked square");
        assert!(through.read("O-O-O").is_ok());
        let moved = through.make(through.read("a1b1").unwrap());
        assert_eq!(moved.castling, [true, false, false, false]);
    }

    #[test]
    fn mate_stalemate_repetition_fifty_moves_and_bare_kings_end_the_game() {
        let mut fools = Chess::new();
        for m in ["f3", "e5", "g4", "Qh4#"] {
            fools.play(m).unwrap();
        }
        assert_eq!(fools.end(), Some(End::Checkmate));
        assert_eq!(fools.moves.last().unwrap().san, "Qh4#");
        let stale = Chess {
            fen: "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1".into(),
            moves: vec![],
            seen: vec![],
        };
        assert_eq!(stale.end(), Some(End::Stalemate));
        let mut shuffle = Chess::new();
        for m in ["Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1"] {
            shuffle.play(m).unwrap();
            assert_eq!(shuffle.end(), None);
        }
        shuffle.play("Ng8").unwrap();
        assert_eq!(shuffle.end(), Some(End::Repetition));
        let fifty = Chess {
            fen: "4k3/8/8/8/8/8/R7/4K3 w - - 100 80".into(),
            moves: vec![],
            seen: vec!["x".into()],
        };
        assert_eq!(fifty.end(), Some(End::Fifty));
        for (fen, bare) in [
            ("4k3/8/8/8/8/8/8/4K3 w - - 0 1", true),
            ("4k3/8/8/8/8/8/8/4KN2 w - - 0 1", true),
            ("4kb2/8/8/8/8/8/8/2B1K3 w - - 0 1", true),
            ("4k1b1/8/8/8/8/8/8/2B1K3 w - - 0 1", false),
            ("4k3/8/8/8/8/8/8/4KNN1 w - - 0 1", false),
            ("4k3/8/8/8/8/8/P7/4K3 w - - 0 1", false),
        ] {
            assert_eq!(Position::from_fen(fen).unwrap().insufficient(), bare, "{fen}");
        }
    }
}
