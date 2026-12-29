use serde::{Deserialize, Serialize};

use super::chess::Color;
use crate::life::Seeded;
use crate::rules::minigames::{GO_ESTIMATE_DEAD_SHARE, GO_ESTIMATE_PLAYOUTS, GO_KOMI_HALVES, GO_SIZE, GO_SIZES};

pub type Point = u16;

const LETTERS: &[u8; 19] = b"ABCDEFGHJKLMNOPQRST";
const EMPTY: u8 = b'.';
const HASH_BITS: u64 = (1 << 53) - 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Illegal {
    Unreadable,
    Occupied,
    Suicide,
    Ko,
    Scoring,
    NotScoring,
    NoStone,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Stone(Point),
    Pass,
    Dead(Point),
    Alive(Point),
    Accept,
    Resume,
}

pub fn stone(c: Color) -> u8 {
    match c {
        Color::Black => b'b',
        Color::White => b'w',
    }
}

pub fn color_of(b: u8) -> Option<Color> {
    match b {
        b'b' => Some(Color::Black),
        b'w' => Some(Color::White),
        _ => None,
    }
}

pub fn valid_size(size: u8) -> bool {
    GO_SIZES.contains(&size)
}

pub fn name(p: Point, size: u8) -> String {
    let size = size as usize;
    let p = p as usize;
    format!("{}{}", LETTERS[p % size] as char, p / size + 1)
}

pub fn parse_point(text: &str, size: u8) -> Option<Point> {
    let t = text.trim();
    let mut chars = t.chars();
    let letter = chars.next()?.to_ascii_uppercase();
    let col = LETTERS[..size as usize].iter().position(|l| *l as char == letter)?;
    let row: usize = chars.as_str().parse().ok()?;
    if row == 0 || row > size as usize {
        return None;
    }
    Some(((row - 1) * size as usize + col) as Point)
}

pub fn read(text: &str, size: u8) -> Result<Action, Illegal> {
    let lower = text.trim().to_ascii_lowercase();
    let words: Vec<&str> = lower.split_whitespace().collect();
    match words.as_slice() {
        ["pass"] => Ok(Action::Pass),
        ["accept"] | ["done"] => Ok(Action::Accept),
        ["resume"] => Ok(Action::Resume),
        ["dead", at] => parse_point(at, size).map(Action::Dead).ok_or(Illegal::Unreadable),
        ["alive", at] => parse_point(at, size).map(Action::Alive).ok_or(Illegal::Unreadable),
        [at] => parse_point(at, size).map(Action::Stone).ok_or(Illegal::Unreadable),
        _ => Err(Illegal::Unreadable),
    }
}

fn neighbours(p: usize, size: usize) -> impl Iterator<Item = usize> {
    let (r, c) = (p / size, p % size);
    [
        (r > 0).then(|| p - size),
        (r + 1 < size).then(|| p + size),
        (c > 0).then(|| p - 1),
        (c + 1 < size).then(|| p + 1),
    ]
    .into_iter()
    .flatten()
}

pub fn chain(cells: &[u8], size: usize, from: usize) -> (Vec<usize>, Vec<usize>) {
    let own = cells[from];
    let mut seen = vec![false; cells.len()];
    let mut stones = vec![from];
    let mut libs = Vec::new();
    seen[from] = true;
    let mut i = 0;
    while i < stones.len() {
        for n in neighbours(stones[i], size) {
            if seen[n] {
                continue;
            }
            if cells[n] == own {
                seen[n] = true;
                stones.push(n);
            } else if cells[n] == EMPTY {
                seen[n] = true;
                libs.push(n);
            }
        }
        i += 1;
    }
    (stones, libs)
}

pub fn place(cells: &[u8], size: usize, p: usize, color: Color) -> Result<(Vec<u8>, Vec<usize>), Illegal> {
    if cells[p] != EMPTY {
        return Err(Illegal::Occupied);
    }
    let mut next = cells.to_vec();
    next[p] = stone(color);
    let theirs = stone(color.other());
    let mut taken = Vec::new();
    for n in neighbours(p, size) {
        if next[n] != theirs {
            continue;
        }
        let (stones, libs) = chain(&next, size, n);
        if libs.is_empty() {
            for s in stones {
                next[s] = EMPTY;
                taken.push(s);
            }
        }
    }
    if chain(&next, size, p).1.is_empty() {
        return Err(Illegal::Suicide);
    }
    taken.sort_unstable();
    taken.dedup();
    Ok((next, taken))
}

pub fn hash(cells: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in cells {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    h & HASH_BITS
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Played {
    pub text: String,
    pub by: Color,
    #[serde(default)]
    pub at: Option<Point>,
    #[serde(default)]
    pub taken: Vec<Point>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Scoring {
    pub dead: Vec<Point>,
    pub accepted: Vec<Color>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum End {
    Score,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Count {
    pub black: u32,
    pub white: u32,
    pub komi_halves: u32,
    pub territory: Vec<u8>,
    pub dead: Vec<Point>,
}

impl Count {
    pub fn margin_halves(&self) -> i64 {
        2 * i64::from(self.black) - 2 * i64::from(self.white) - i64::from(self.komi_halves)
    }

    pub fn winner(&self) -> Color {
        if self.margin_halves() > 0 {
            Color::Black
        } else {
            Color::White
        }
    }

    pub fn halves_of(&self, c: Color) -> u32 {
        match c {
            Color::Black => 2 * self.black,
            Color::White => 2 * self.white + self.komi_halves,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Go {
    pub size: u8,
    pub board: String,
    pub turn: Color,
    pub moves: Vec<Played>,
    pub seen: Vec<u64>,
    #[serde(default)]
    pub passes: u8,
    #[serde(default)]
    pub scoring: Option<Scoring>,
    #[serde(default)]
    pub done: bool,
}

impl Default for Go {
    fn default() -> Self {
        Go::new(GO_SIZE)
    }
}

impl Go {
    pub fn new(size: u8) -> Go {
        let size = if valid_size(size) { size } else { GO_SIZE };
        let cells = vec![EMPTY; size as usize * size as usize];
        Go {
            size,
            board: String::from_utf8(cells.clone()).unwrap_or_default(),
            turn: Color::Black,
            moves: Vec::new(),
            seen: vec![hash(&cells)],
            passes: 0,
            scoring: None,
            done: false,
        }
    }

    pub fn from_rows(rows: &[&str], turn: Color) -> Go {
        let size = rows.len() as u8;
        let n = size as usize;
        let mut go = Go::new(GO_SIZE);
        go.size = size;
        let mut cells = vec![EMPTY; n * n];
        for (i, row) in rows.iter().enumerate() {
            let r = n - 1 - i;
            for (c, ch) in row.bytes().filter(|b| !b.is_ascii_whitespace()).enumerate().take(n) {
                cells[r * n + c] = match ch {
                    b'X' | b'x' | b'b' => b'b',
                    b'O' | b'o' | b'w' => b'w',
                    _ => EMPTY,
                };
            }
        }
        go.board = String::from_utf8(cells.clone()).unwrap_or_default();
        go.seen = vec![hash(&cells)];
        go.turn = turn;
        go
    }

    fn n(&self) -> usize {
        self.size as usize
    }

    pub fn cells(&self) -> Vec<u8> {
        let mut out = self.board.as_bytes().to_vec();
        out.resize(self.n() * self.n(), EMPTY);
        out
    }

    pub fn scoring_now(&self) -> bool {
        self.scoring.is_some()
    }

    pub fn to_move(&self, owner: Color) -> Color {
        match &self.scoring {
            Some(s) if !self.done => {
                if s.accepted.contains(&owner) {
                    owner.other()
                } else {
                    owner
                }
            }
            _ => self.turn,
        }
    }

    pub fn try_stone(&self, p: Point) -> Result<(Vec<u8>, Vec<usize>), Illegal> {
        let n = self.n();
        if p as usize >= n * n {
            return Err(Illegal::Unreadable);
        }
        let (next, taken) = place(&self.cells(), n, p as usize, self.turn)?;
        if self.seen.contains(&hash(&next)) {
            return Err(Illegal::Ko);
        }
        Ok((next, taken))
    }

    pub fn legal(&self) -> Vec<Point> {
        if self.scoring.is_some() {
            return Vec::new();
        }
        let cells = self.cells();
        (0..cells.len() as Point)
            .filter(|p| cells[*p as usize] == EMPTY && self.try_stone(*p).is_ok())
            .collect()
    }

    pub fn ko(&self) -> Option<Point> {
        if self.scoring.is_some() {
            return None;
        }
        let last = self.moves.last()?;
        if last.taken.len() != 1 {
            return None;
        }
        let p = last.taken[0];
        matches!(self.try_stone(p), Err(Illegal::Ko)).then_some(p)
    }

    pub fn play(&mut self, text: &str, actor: Color) -> Result<String, Illegal> {
        let action = read(text, self.size)?;
        self.act(action, actor)
    }

    pub fn act(&mut self, action: Action, actor: Color) -> Result<String, Illegal> {
        let size = self.size;
        match (&self.scoring, action) {
            (None, Action::Stone(p)) => {
                let (next, taken) = self.try_stone(p)?;
                let text = name(p, size);
                self.board = String::from_utf8(next.clone()).unwrap_or_default();
                self.seen.push(hash(&next));
                self.moves.push(Played {
                    text: text.clone(),
                    by: self.turn,
                    at: Some(p),
                    taken: taken.into_iter().map(|t| t as Point).collect(),
                });
                self.turn = self.turn.other();
                self.passes = 0;
                Ok(text)
            }
            (None, Action::Pass) => {
                self.moves.push(Played {
                    text: "pass".into(),
                    by: self.turn,
                    at: None,
                    taken: Vec::new(),
                });
                self.turn = self.turn.other();
                self.passes += 1;
                if self.passes >= 2 {
                    self.scoring = Some(Scoring {
                        dead: estimate_dead(&self.cells(), self.n(), self.turn),
                        accepted: Vec::new(),
                    });
                }
                Ok("pass".into())
            }
            (None, _) => Err(Illegal::NotScoring),
            (Some(_), Action::Stone(_) | Action::Pass) => Err(Illegal::Scoring),
            (Some(_), Action::Dead(p) | Action::Alive(p)) => {
                let dead = matches!(action, Action::Dead(_));
                self.mark(p, dead)?;
                Ok(format!("{} {}", if dead { "dead" } else { "alive" }, name(p, size)))
            }
            (Some(_), Action::Accept) => {
                if let Some(s) = self.scoring.as_mut() {
                    if !s.accepted.contains(&actor) {
                        s.accepted.push(actor);
                    }
                    self.done = s.accepted.len() >= 2;
                }
                Ok("accept".into())
            }
            (Some(_), Action::Resume) => {
                self.scoring = None;
                self.passes = 0;
                self.done = false;
                self.turn = actor.other();
                Ok("resume".into())
            }
        }
    }

    fn mark(&mut self, p: Point, dead: bool) -> Result<(), Illegal> {
        let cells = self.cells();
        let n = self.n();
        if p as usize >= cells.len() || cells[p as usize] == EMPTY {
            return Err(Illegal::NoStone);
        }
        let (stones, _) = chain(&cells, n, p as usize);
        let Some(s) = self.scoring.as_mut() else { return Err(Illegal::NotScoring) };
        let before = s.dead.clone();
        s.dead.retain(|d| !stones.contains(&(*d as usize)));
        if dead {
            s.dead.extend(stones.iter().map(|x| *x as Point));
        }
        s.dead.sort_unstable();
        if s.dead != before {
            s.accepted.clear();
        }
        Ok(())
    }

    pub fn end(&self) -> Option<End> {
        self.done.then_some(End::Score)
    }

    pub fn dead(&self) -> Vec<Point> {
        self.scoring.as_ref().map(|s| s.dead.clone()).unwrap_or_default()
    }

    pub fn count(&self) -> Count {
        count(&self.cells(), self.n(), &self.dead())
    }

    pub fn captured_by(&self, c: Color) -> u32 {
        self.moves.iter().filter(|m| m.by == c).map(|m| m.taken.len() as u32).sum()
    }

    pub fn stones(&self, c: Color) -> u32 {
        let s = stone(c);
        self.cells().iter().filter(|b| **b == s).count() as u32
    }

    pub fn diagram(&self) -> String {
        let cells = self.cells();
        let n = self.n();
        let wide = n >= 10;
        let mut rows = Vec::with_capacity(n + 1);
        for r in (0..n).rev() {
            let row: Vec<String> = (0..n)
                .map(|c| {
                    match cells[r * n + c] {
                        b'b' => 'X',
                        b'w' => 'O',
                        _ => '.',
                    }
                    .to_string()
                })
                .collect();
            rows.push(if wide {
                format!("{:>2} {}", r + 1, row.join(" "))
            } else {
                format!("{} {}", r + 1, row.join(" "))
            });
        }
        let letters: Vec<String> = LETTERS[..n].iter().map(|l| (*l as char).to_string()).collect();
        rows.push(format!("{}{}", if wide { "   " } else { "  " }, letters.join(" ")));
        rows.join("\n")
    }
}

pub fn count(cells: &[u8], size: usize, dead: &[Point]) -> Count {
    let mut board = cells.to_vec();
    for d in dead {
        if let Some(c) = board.get_mut(*d as usize) {
            *c = EMPTY;
        }
    }
    let mut territory = vec![EMPTY; board.len()];
    let mut seen = vec![false; board.len()];
    for p in 0..board.len() {
        if board[p] != EMPTY {
            territory[p] = board[p];
            continue;
        }
        if seen[p] {
            continue;
        }
        let mut region = vec![p];
        seen[p] = true;
        let (mut black, mut white) = (false, false);
        let mut i = 0;
        while i < region.len() {
            for nb in neighbours(region[i], size) {
                match board[nb] {
                    b'b' => black = true,
                    b'w' => white = true,
                    _ if !seen[nb] => {
                        seen[nb] = true;
                        region.push(nb);
                    }
                    _ => {}
                }
            }
            i += 1;
        }
        let owner = match (black, white) {
            (true, false) => b'b',
            (false, true) => b'w',
            _ => EMPTY,
        };
        for q in region {
            territory[q] = owner;
        }
    }
    Count {
        black: territory.iter().filter(|b| **b == b'b').count() as u32,
        white: territory.iter().filter(|b| **b == b'w').count() as u32,
        komi_halves: GO_KOMI_HALVES,
        territory,
        dead: dead.to_vec(),
    }
}

fn own_eye(cells: &[u8], size: usize, p: usize, mine: u8) -> bool {
    neighbours(p, size).all(|n| cells[n] == mine)
}

fn playout(cells: &[u8], size: usize, first: Color, rng: &mut Seeded) -> Vec<u8> {
    let mut board = cells.to_vec();
    let mut turn = first;
    let mut passes = 0;
    let limit = board.len() * 3;
    for _ in 0..limit {
        let mine = stone(turn);
        let mut open: Vec<usize> = (0..board.len()).filter(|p| board[*p] == EMPTY && !own_eye(&board, size, *p, mine)).collect();
        let mut placed = false;
        while !open.is_empty() {
            let k = rng.below(open.len());
            let p = open.swap_remove(k);
            if let Ok((next, _)) = place(&board, size, p, turn) {
                board = next;
                placed = true;
                break;
            }
        }
        passes = if placed { 0 } else { passes + 1 };
        if passes >= 2 {
            break;
        }
        turn = turn.other();
    }
    board
}

pub fn estimate_dead(cells: &[u8], size: usize, first: Color) -> Vec<Point> {
    if cells.iter().all(|b| *b == EMPTY) {
        return Vec::new();
    }
    let mut rng = Seeded::new(hash(cells), size as i64);
    let mut lost = vec![0u32; cells.len()];
    for k in 0..GO_ESTIMATE_PLAYOUTS {
        let opening = if k % 2 == 0 { first } else { first.other() };
        let end = playout(cells, size, opening, &mut rng);
        let owners = count(&end, size, &[]).territory;
        for p in 0..cells.len() {
            if cells[p] != EMPTY && owners[p] != cells[p] {
                lost[p] += 1;
            }
        }
    }
    let mut dead = Vec::new();
    let mut seen = vec![false; cells.len()];
    for p in 0..cells.len() {
        if cells[p] == EMPTY || seen[p] {
            continue;
        }
        let (stones, _) = chain(cells, size, p);
        for s in &stones {
            seen[*s] = true;
        }
        let gone: u32 = stones.iter().map(|s| lost[*s]).sum();
        let total = GO_ESTIMATE_PLAYOUTS * stones.len() as u32;
        if f64::from(gone) > f64::from(total) * GO_ESTIMATE_DEAD_SHARE {
            dead.extend(stones.iter().map(|s| *s as Point));
        }
    }
    dead.sort_unstable();
    dead
}

pub fn hoshi(size: u8) -> Vec<Point> {
    let n = size as usize;
    let lines: Vec<usize> = match size {
        9 => vec![2, 6],
        13 => vec![3, 9],
        _ => vec![3, 9, 15],
    };
    let mut out: Vec<Point> = Vec::new();
    for r in &lines {
        for c in &lines {
            if size == 19 || (r != &(n / 2) && c != &(n / 2)) {
                out.push((r * n + c) as Point);
            }
        }
    }
    if size != 19 {
        out.push(((n / 2) * n + n / 2) as Point);
    }
    out.sort_unstable();
    out.dedup();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(go: &Go, text: &str) -> Point {
        parse_point(text, go.size).unwrap()
    }

    fn put(go: &mut Go, moves: &[&str]) {
        for m in moves {
            let actor = go.turn;
            go.play(m, actor).unwrap_or_else(|e| panic!("{m}: {e:?}\n{}", go.diagram()));
        }
    }

    #[test]
    fn points_read_and_name_themselves_without_the_letter_i_on_every_size() {
        assert_eq!(parse_point("A1", 19), Some(0));
        assert_eq!(parse_point("t19", 19), Some(360));
        assert_eq!(parse_point("J1", 19), Some(8), "J follows H; there is no I");
        assert_eq!(parse_point("I5", 19), None);
        assert_eq!(parse_point("K10", 9), None, "off a 9×9 board");
        assert_eq!(parse_point("A0", 9), None);
        assert_eq!(name(360, 19), "T19");
        assert_eq!(name(80, 9), "J9");
        assert_eq!(read("pass", 9), Ok(Action::Pass));
        assert_eq!(read(" Dead  c3 ", 9), Ok(Action::Dead(20)));
        assert_eq!(read("hello world", 9), Err(Illegal::Unreadable));
        for s in GO_SIZES {
            let g = Go::new(s);
            assert_eq!(g.cells().len(), s as usize * s as usize);
            assert_eq!(g.turn, Color::Black, "black plays first");
            assert_eq!(g.legal().len(), s as usize * s as usize);
        }
        assert_eq!(Go::new(7).size, GO_SIZE, "an unknown size falls back to 19×19");
        assert_eq!(hoshi(9).len(), 5);
        assert_eq!(hoshi(13).len(), 5);
        assert_eq!(hoshi(19).len(), 9);
        assert!(hoshi(19).contains(&parse_point("D4", 19).unwrap()) && hoshi(19).contains(&parse_point("K10", 19).unwrap()));
        assert!(hoshi(9).contains(&parse_point("E5", 9).unwrap()) && hoshi(9).contains(&parse_point("C3", 9).unwrap()));
    }

    #[test]
    fn a_stone_with_no_liberty_left_is_taken_and_a_group_goes_all_at_once() {
        let mut g = Go::new(9);
        put(&mut g, &["D5", "E5", "F5", "E4", "E6", "A1", "D4", "A2", "F4", "A3"]);
        assert_eq!(g.cells()[at(&g, "E4") as usize], b'w');
        put(&mut g, &["E3"]);
        let last = g.moves.last().unwrap();
        assert_eq!(last.taken, vec![at(&g, "E4"), at(&g, "E5")], "E4 and E5 had their last liberty at E3");
        assert_eq!(g.captured_by(Color::Black), 2);
        assert_eq!(g.cells()[at(&g, "E5") as usize], b'.');
        let mut big = Go::from_rows(&["....", ".OO.", ".XX.", "...."], Color::Black);
        put(&mut big, &["B4", "A1", "C4", "A2", "A3", "B1", "D3"]);
        assert_eq!(big.moves.last().unwrap().taken.len(), 2, "the two-stone chain goes together");
        assert_eq!(big.stones(Color::White), 3);
    }

    #[test]
    fn suicide_is_refused_unless_it_takes_first_and_an_occupied_point_too() {
        let g = Go::from_rows(&[".X...", "X....", ".....", ".....", "....."], Color::White);
        assert_eq!(g.try_stone(parse_point("A5", 5).unwrap()).map(|_| ()), Err(Illegal::Suicide));
        assert_eq!(g.try_stone(parse_point("B5", 5).unwrap()).map(|_| ()), Err(Illegal::Occupied));
        let take = Go::from_rows(&[".XO..", "XO...", "O....", ".....", "....."], Color::White);
        let (next, taken) = take.try_stone(parse_point("A5", 5).unwrap()).unwrap();
        assert_eq!(taken.len(), 2, "filling the last liberty is legal when it captures first");
        assert_eq!(next[parse_point("A5", 5).unwrap() as usize], b'w');
        let mut multi = Go::from_rows(&["OO...", "XXO..", ".XO..", "XXO..", "OO..."], Color::Black);
        assert_eq!(multi.play("A3", Color::Black), Err(Illegal::Suicide), "a multi-stone suicide is refused too");
    }

    #[test]
    fn a_ko_capture_back_at_once_is_refused_and_allowed_after_a_move_elsewhere() {
        let mut g = Go::from_rows(&[".....", ".XO..", "X.XO.", ".XO..", "....."], Color::White);
        put(&mut g, &["B3"]);
        assert_eq!(g.moves.last().unwrap().taken, vec![parse_point("C3", 5).unwrap()]);
        assert_eq!(g.ko(), Some(parse_point("C3", 5).unwrap()));
        assert_eq!(g.play("C3", Color::Black), Err(Illegal::Ko));
        assert!(!g.legal().contains(&parse_point("C3", 5).unwrap()));
        put(&mut g, &["E1", "E5"]);
        assert_eq!(g.ko(), None);
        put(&mut g, &["C3"]);
        assert_eq!(g.moves.last().unwrap().taken.len(), 1, "after a ko threat the ko is taken back");
    }

    #[test]
    fn positional_superko_refuses_any_earlier_whole_board_position() {
        let mut g = Go::from_rows(&[".....", ".XO..", "X.XO.", ".XO..", "....."], Color::White);
        let start = g.seen[0];
        put(&mut g, &["B3"]);
        assert!(g.seen.contains(&start));
        let cells = g.cells();
        let (next, _) = place(&cells, 5, parse_point("C3", 5).unwrap() as usize, Color::Black).unwrap();
        assert_eq!(hash(&next), start, "taking back recreates the first position exactly");
        assert!(g.seen.iter().all(|h| *h <= HASH_BITS), "the hashes stay exact as JSON numbers");
    }

    #[test]
    fn two_passes_in_a_row_open_the_scoring_and_a_stone_in_between_resets_them() {
        let mut g = Go::new(9);
        put(&mut g, &["E5", "pass", "C3", "pass"]);
        assert!(g.scoring.is_none(), "a pass then a stone then a pass is not two in a row");
        put(&mut g, &["pass"]);
        assert!(g.scoring.is_some());
        assert_eq!(g.play("D4", Color::White), Err(Illegal::Scoring));
        assert_eq!(g.play("pass", Color::White), Err(Illegal::Scoring));
        let mut fresh = Go::new(9);
        assert_eq!(fresh.play("accept", Color::Black), Err(Illegal::NotScoring));
        assert_eq!(fresh.play("dead E5", Color::Black), Err(Illegal::NotScoring));
    }

    #[test]
    fn the_owner_marks_first_a_change_clears_both_acceptances_and_both_accepting_ends_it() {
        let mut g = Go::from_rows(
            &[
                ".........",
                ".........",
                "..X......",
                "XXXXXXXXX",
                ".........",
                "OOOOOOOOO",
                ".........",
                ".........",
                ".........",
            ],
            Color::Black,
        );
        put(&mut g, &["pass", "pass"]);
        let owner = Color::White;
        assert_eq!(g.to_move(owner), owner, "the owner marks first");
        let dead_x = parse_point("C7", 9).unwrap();
        g.play("dead C7", owner).unwrap();
        assert!(g.dead().contains(&dead_x));
        g.play("accept", owner).unwrap();
        assert_eq!(g.to_move(owner), owner.other(), "the engram answers the owner's marking");
        g.play("alive C7", owner.other()).unwrap();
        assert!(g.scoring.as_ref().unwrap().accepted.is_empty(), "a change clears the owner's acceptance");
        assert_eq!(g.to_move(owner), owner);
        g.play("dead C7", owner).unwrap();
        g.play("accept", owner).unwrap();
        g.play("accept", owner.other()).unwrap();
        assert_eq!(g.end(), Some(End::Score));
        assert_eq!(g.play("dead E1", owner), Err(Illegal::NoStone));
    }

    #[test]
    fn resuming_play_hands_the_move_to_the_other_side_and_needs_two_new_passes() {
        let mut g = Go::new(9);
        put(&mut g, &["E5", "pass", "pass"]);
        assert!(g.scoring.is_some());
        g.play("resume", Color::Black).unwrap();
        assert!(g.scoring.is_none() && g.passes == 0);
        assert_eq!(g.turn, Color::White, "the side that did not ask to resume moves first");
        put(&mut g, &["pass"]);
        assert!(g.scoring.is_none());
    }

    #[test]
    fn area_scoring_counts_stones_and_surrounded_points_with_seven_and_a_half_komi() {
        let g = Go::from_rows(
            &[
                ".X.O.....",
                ".X.O.....",
                ".X.O.....",
                ".X.O.....",
                ".X.O.....",
                ".X.O.....",
                ".X.O.....",
                ".X.O.....",
                ".X.O.....",
            ],
            Color::Black,
        );
        let c = g.count();
        assert_eq!((c.black, c.white), (18, 54), "column A is black's, C is neutral, E-J are white's");
        assert_eq!(c.margin_halves(), 2 * 18 - 2 * 54 - 15);
        assert_eq!(c.winner(), Color::White);
        let even = Go::from_rows(
            &[
                "XXXXOOOO.",
                "XXXXOOOO.",
                "XXXXOOOO.",
                "XXXXOOOO.",
                "XXXXOOOO.",
                "XXXXOOOO.",
                "XXXXOOOO.",
                "XXXXOOOO.",
                "XXXXOOOO.",
            ],
            Color::Black,
        );
        let c = even.count();
        assert_eq!((c.black, c.white), (36, 45));
        let tie_by_stones = Go::from_rows(
            &[
                "XXXXX.OOO",
                "XXXXX.OOO",
                "XXXXX.OOO",
                "XXXXX.OOO",
                "XXXXX.OOO",
                "XXXXX.OOO",
                "XXXXX.OOO",
                "XXXXX.OOO",
                "XXXXX.OOO",
            ],
            Color::Black,
        );
        let c = tie_by_stones.count();
        assert_eq!((c.black, c.white), (45, 27));
        assert_eq!(c.winner(), Color::Black, "45 to 27 + 7.5");
        assert_eq!(c.halves_of(Color::White), 2 * 27 + 15);
    }

    #[test]
    fn dead_stones_leave_the_count_and_their_points_go_to_the_side_around_them() {
        let g = Go::from_rows(
            &[
                "....O....",
                "..X.O....",
                "....O....",
                "....O....",
                "....O....",
                "OOOOO....",
                ".........",
                ".........",
                ".........",
            ],
            Color::Black,
        );
        let alive = g.count();
        let dead = count(&g.cells(), 9, &[parse_point("C8", 9).unwrap()]);
        assert_eq!(alive.black, 1, "a lone stone counts only itself while alive");
        assert_eq!(dead.black, 0);
        assert_eq!(dead.white, alive.white + 20, "the corner and the dead stone's point turn white");
        assert_eq!(dead.territory[parse_point("C8", 9).unwrap() as usize], b'w');
    }

    #[test]
    fn the_first_guess_at_dead_stones_finds_a_lone_stone_in_the_others_area_and_leaves_two_eyed_groups_alive() {
        let g = Go::from_rows(
            &[
                ".O.O.X.X.",
                "OOOOOX.X.",
                "..X.OXXXX",
                "....OX...",
                "OOOOOX...",
                "XXXXXX...",
                ".........",
                ".........",
                ".........",
            ],
            Color::Black,
        );
        let dead = estimate_dead(&g.cells(), 9, Color::Black);
        assert_eq!(dead, vec![parse_point("C7", 9).unwrap()], "{}", g.diagram());
        assert_eq!(estimate_dead(&g.cells(), 9, Color::Black), dead, "the guess is the same every time");
        assert!(estimate_dead(&Go::new(9).cells(), 9, Color::Black).is_empty());
        let invaded = Go::from_rows(
            &[
                "....X.O..",
                "....X.O..",
                "....X.O..",
                "....X.O..",
                "..O.X.O..",
                "....X.O..",
                "....X.O..",
                "....X.O..",
                "....X.O..",
            ],
            Color::Black,
        );
        assert_eq!(
            estimate_dead(&invaded.cells(), 9, Color::Black),
            vec![parse_point("C5", 9).unwrap()],
            "a lone invader in an open area is guessed dead, the walls alive"
        );
    }

    #[test]
    fn the_diagram_names_rows_and_columns_with_x_for_black_and_o_for_white() {
        let mut g = Go::new(9);
        put(&mut g, &["E5", "C3"]);
        let d = g.diagram();
        assert!(d.contains("5 . . . . X . . . ."), "{d}");
        assert!(d.contains("3 . . O . . . . . ."), "{d}");
        assert!(d.ends_with("  A B C D E F G H J"), "{d}");
        let big = Go::new(19).diagram();
        assert!(big.starts_with("19 ."), "{big}");
        assert!(big.ends_with("   A B C D E F G H J K L M N O P Q R S T"), "{big}");
    }
}
