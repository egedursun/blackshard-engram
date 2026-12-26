use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use super::chess::Color;
use crate::rules::minigames::{TAVLA_CHECKERS, TAVLA_MARS_POINTS, TAVLA_WIN_POINTS};

pub const BAR: u8 = 25;
pub const OFF: u8 = 0;

#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct Board {
    pub white: [u8; 26],
    pub black: [u8; 26],
}

impl Board {
    pub fn start() -> Board {
        let mut side = [0u8; 26];
        side[24] = 2;
        side[13] = 5;
        side[8] = 3;
        side[6] = 5;
        Board { white: side, black: side }
    }

    pub fn side(&self, c: Color) -> &[u8; 26] {
        match c {
            Color::White => &self.white,
            Color::Black => &self.black,
        }
    }

    fn side_mut(&mut self, c: Color) -> &mut [u8; 26] {
        match c {
            Color::White => &mut self.white,
            Color::Black => &mut self.black,
        }
    }

    pub fn off(&self, c: Color) -> u8 {
        let on: u8 = self.side(c)[1..=BAR as usize].iter().sum();
        TAVLA_CHECKERS - on
    }

    pub fn pips(&self, c: Color) -> u32 {
        self.side(c).iter().enumerate().map(|(p, n)| p as u32 * *n as u32).sum()
    }

    fn blocked(&self, c: Color, point: u8) -> bool {
        (1..=24).contains(&point) && self.side(c.other())[25 - point as usize] >= 2
    }

    fn home(&self, c: Color) -> bool {
        self.side(c)[7..=BAR as usize].iter().all(|n| *n == 0)
    }

    pub fn step(&self, c: Color, from: u8, die: u8) -> Result<(Board, u8, bool), Refusal> {
        let me = self.side(c);
        if from > BAR || from == OFF || me[from as usize] == 0 {
            return Err(Refusal::Empty);
        }
        if me[BAR as usize] > 0 && from != BAR {
            return Err(Refusal::BarFirst);
        }
        let to = if die >= from {
            if !self.home(c) {
                return Err(Refusal::NotHome);
            }
            if die > from && me[from as usize + 1..=6].iter().any(|n| *n > 0) {
                return Err(Refusal::NotHighest);
            }
            OFF
        } else {
            from - die
        };
        if to != OFF && self.blocked(c, to) {
            return Err(Refusal::Blocked);
        }
        let mut next = self.clone();
        next.side_mut(c)[from as usize] -= 1;
        let mut hit = false;
        if to != OFF {
            next.side_mut(c)[to as usize] += 1;
            let theirs = 25 - to as usize;
            if next.side(c.other())[theirs] == 1 {
                next.side_mut(c.other())[theirs] = 0;
                next.side_mut(c.other())[BAR as usize] += 1;
                hit = true;
            }
        }
        Ok((next, to, hit))
    }

    pub fn diagram(&self, c: Color) -> String {
        let me = self.side(c);
        let them = self.side(c.other());
        let mut cells = Vec::new();
        for p in (1..=24u8).rev() {
            let mine = me[p as usize];
            let theirs = them[25 - p as usize];
            let cell = if mine > 0 {
                format!("{p}:+{mine}")
            } else if theirs > 0 {
                format!("{p}:-{theirs}")
            } else {
                format!("{p}:0")
            };
            cells.push(cell);
        }
        cells.join(" ")
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    Unreadable,
    Empty,
    BarFirst,
    Blocked,
    NotHome,
    NotHighest,
    NoDie,
    TooFew,
    Larger,
    NoRoll,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct Hop {
    pub from: u8,
    pub to: u8,
    pub die: u8,
    pub hit: bool,
}

pub fn point_text(p: u8) -> String {
    match p {
        BAR => "bar".into(),
        OFF => "off".into(),
        n => n.to_string(),
    }
}

pub fn hops_text(hops: &[Hop]) -> String {
    hops.iter()
        .map(|h| format!("{}/{}{}", point_text(h.from), point_text(h.to), if h.hit { "*" } else { "" }))
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn dice_list(dice: [u8; 2]) -> Vec<u8> {
    if dice[0] == dice[1] {
        vec![dice[0]; 4]
    } else {
        vec![dice[0], dice[1]]
    }
}

fn walk(board: &Board, c: Color, left: &[u8], done: &mut Vec<Hop>, out: &mut Vec<(Vec<Hop>, Board)>) {
    let mut moved = false;
    let mut tried = BTreeSet::new();
    for (i, die) in left.iter().enumerate() {
        if !tried.insert(*die) {
            continue;
        }
        for from in (1..=BAR).rev() {
            if let Ok((next, to, hit)) = board.step(c, from, *die) {
                moved = true;
                let mut rest = left.to_vec();
                rest.remove(i);
                done.push(Hop { from, to, die: *die, hit });
                walk(&next, c, &rest, done, out);
                done.pop();
            }
        }
    }
    if !moved {
        out.push((done.clone(), board.clone()));
    }
}

pub struct Plays {
    pub most: usize,
    pub larger: Option<u8>,
    pub ends: BTreeSet<Board>,
    pub all: Vec<Vec<Hop>>,
}

pub fn plays(board: &Board, c: Color, dice: [u8; 2]) -> Plays {
    let mut out = Vec::new();
    walk(board, c, &dice_list(dice), &mut Vec::new(), &mut out);
    let most = out.iter().map(|(h, _)| h.len()).max().unwrap_or(0);
    out.retain(|(h, _)| h.len() == most);
    let mut larger = None;
    if most == 1 && dice[0] != dice[1] {
        let big = dice[0].max(dice[1]);
        if out.iter().any(|(h, _)| h[0].die == big) {
            out.retain(|(h, _)| h[0].die == big);
            larger = Some(big);
        }
    }
    let ends: BTreeSet<Board> = out.iter().map(|(_, b)| b.clone()).collect();
    let mut seen = BTreeSet::new();
    let mut all = Vec::new();
    for (h, b) in out {
        if seen.insert(b) {
            all.push(h);
        }
    }
    Plays { most, larger, ends, all }
}

fn point_of(text: &str) -> Option<u8> {
    match text.trim().to_ascii_lowercase().as_str() {
        "bar" | "b" | "25" => Some(BAR),
        "off" | "o" | "0" => Some(OFF),
        n => n.parse::<u8>().ok().filter(|p| (1..=24).contains(p)),
    }
}

pub fn parse(text: &str) -> Result<Vec<(u8, u8)>, Refusal> {
    let mut out = Vec::new();
    for part in text.split(|c: char| c.is_whitespace() || c == ',').filter(|p| !p.is_empty()) {
        let (body, times) = match part.split_once('(') {
            Some((b, t)) => (b, t.trim_end_matches(')').parse::<usize>().map_err(|_| Refusal::Unreadable)?),
            None => (part, 1),
        };
        let points: Option<Vec<u8>> = body.split(['/', '-']).map(|p| point_of(p.trim_end_matches('*'))).collect();
        let points = points.filter(|p| p.len() >= 2).ok_or(Refusal::Unreadable)?;
        for _ in 0..times.max(1) {
            for pair in points.windows(2) {
                out.push((pair[0], pair[1]));
            }
        }
    }
    if out.is_empty() {
        return Err(Refusal::Unreadable);
    }
    Ok(out)
}

fn route(board: &Board, c: Color, from: u8, to: u8, left: &[u8]) -> Result<(Board, Vec<Hop>, Vec<u8>), Refusal> {
    if from <= to {
        return Err(Refusal::Unreadable);
    }
    let gap = from - to;
    let mut last = Refusal::NoDie;
    for (i, die) in left.iter().enumerate() {
        let fits = *die == gap || (to == OFF && *die > gap);
        if !fits {
            continue;
        }
        match board.step(c, from, *die) {
            Ok((next, _, hit)) => {
                let mut rest = left.to_vec();
                rest.remove(i);
                return Ok((next, vec![Hop { from, to, die: *die, hit }], rest));
            }
            Err(e) => last = e,
        }
    }
    let mut tried = BTreeSet::new();
    for (i, die) in left.iter().enumerate() {
        if *die >= gap || !tried.insert(*die) {
            continue;
        }
        if let Ok((next, mid, hit)) = board.step(c, from, *die) {
            let mut rest = left.to_vec();
            rest.remove(i);
            if let Ok((end, more, rest)) = route(&next, c, mid, to, &rest) {
                let mut hops = vec![Hop { from, to: mid, die: *die, hit }];
                hops.extend(more);
                return Ok((end, hops, rest));
            }
        } else if let Err(e) = board.step(c, from, *die) {
            last = e;
        }
    }
    Err(last)
}

pub fn read(board: &Board, c: Color, dice: [u8; 2], text: &str) -> Result<(Board, Vec<Hop>), Refusal> {
    let legal = plays(board, c, dice);
    let wanted = parse(text)?;
    let mut now = board.clone();
    let mut left = dice_list(dice);
    let mut hops = Vec::new();
    for (from, to) in wanted {
        let (next, more, rest) = route(&now, c, from, to, &left)?;
        now = next;
        hops.extend(more);
        left = rest;
    }
    if legal.ends.contains(&now) {
        return Ok((now, hops));
    }
    if hops.len() < legal.most {
        return Err(Refusal::TooFew);
    }
    if legal.larger.is_some() {
        return Err(Refusal::Larger);
    }
    Err(Refusal::TooFew)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum End {
    Single,
    Mars,
}

impl End {
    pub fn points(self) -> u32 {
        match self {
            End::Single => TAVLA_WIN_POINTS,
            End::Mars => TAVLA_MARS_POINTS,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Played {
    pub by: Color,
    pub dice: [u8; 2],
    pub hops: Vec<Hop>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tavla {
    pub board: Board,
    pub turn: Color,
    pub dice: Option<[u8; 2]>,
    pub opening: Option<[u8; 2]>,
    pub moves: Vec<Played>,
    #[serde(default)]
    pub pending: Vec<Hop>,
    #[serde(default)]
    pub before: Option<Board>,
}

fn furthest(board: &Board, c: Color, left: &[u8]) -> usize {
    let mut out = Vec::new();
    walk(board, c, left, &mut Vec::new(), &mut out);
    out.iter().map(|(h, _)| h.len()).max().unwrap_or(0)
}

impl Tavla {
    pub fn new(opening: [u8; 2]) -> Tavla {
        let turn = if opening[0] > opening[1] { Color::White } else { Color::Black };
        Tavla {
            board: Board::start(),
            turn,
            dice: Some(opening),
            opening: Some(opening),
            moves: Vec::new(),
            pending: Vec::new(),
            before: None,
        }
    }

    pub fn left(&self) -> Vec<u8> {
        let mut left = self.dice.map(dice_list).unwrap_or_default();
        for h in &self.pending {
            if let Some(i) = left.iter().position(|d| *d == h.die) {
                left.remove(i);
            }
        }
        left
    }

    fn turn_start(&self) -> Board {
        self.before.clone().unwrap_or_else(|| self.board.clone())
    }

    pub fn next_hops(&self) -> Vec<Hop> {
        let Some(dice) = self.dice else { return Vec::new() };
        let legal = plays(&self.turn_start(), self.turn, dice);
        let left = self.left();
        let mut out = Vec::new();
        let mut tried = BTreeSet::new();
        for (i, die) in left.iter().enumerate() {
            if !tried.insert(*die) || legal.larger.is_some_and(|big| big != *die) {
                continue;
            }
            for from in (1..=BAR).rev() {
                let Ok((next, to, hit)) = self.board.step(self.turn, from, *die) else {
                    continue;
                };
                let mut rest = left.clone();
                rest.remove(i);
                if self.pending.len() + 1 + furthest(&next, self.turn, &rest) == legal.most {
                    out.push(Hop { from, to, die: *die, hit });
                }
            }
        }
        out.sort_by_key(|h| (std::cmp::Reverse(h.from), h.die));
        out
    }

    pub fn hop(&mut self, from: u8, to: u8) -> Result<(), Refusal> {
        self.dice.ok_or(Refusal::NoRoll)?;
        let found = self.next_hops().into_iter().filter(|h| h.from == from && h.to == to).min_by_key(|h| h.die);
        let Some(hop) = found else {
            let left = self.left();
            return Err(match left.iter().find_map(|d| self.board.step(self.turn, from, *d).err()) {
                Some(e) => e,
                None => Refusal::TooFew,
            });
        };
        let (next, _, _) = self.board.step(self.turn, from, hop.die)?;
        if self.before.is_none() {
            self.before = Some(self.board.clone());
        }
        self.board = next;
        self.pending.push(hop);
        Ok(())
    }

    pub fn complete(&self) -> bool {
        let Some(dice) = self.dice else { return false };
        let most = plays(&self.turn_start(), self.turn, dice).most;
        most > 0 && self.pending.len() == most
    }

    pub fn confirm(&mut self) -> Result<Played, Refusal> {
        let dice = self.dice.ok_or(Refusal::NoRoll)?;
        if !self.complete() {
            return Err(Refusal::TooFew);
        }
        let hops = std::mem::take(&mut self.pending);
        self.before = None;
        Ok(self.finish(self.board.clone(), hops, dice))
    }

    pub fn undo(&mut self) {
        let Some(start) = self.before.clone() else {
            self.pending.clear();
            return;
        };
        self.pending.pop();
        let mut board = start;
        for h in &self.pending {
            if let Ok((next, _, _)) = board.step(self.turn, h.from, h.die) {
                board = next;
            }
        }
        self.board = board;
        if self.pending.is_empty() {
            self.before = None;
        }
    }

    pub fn undo_all(&mut self) {
        if let Some(b) = self.before.take() {
            self.board = b;
        }
        self.pending.clear();
    }

    pub fn roll(&mut self, dice: [u8; 2]) {
        self.dice = Some(dice);
    }

    pub fn plays(&self) -> Option<Plays> {
        self.dice.map(|d| plays(&self.board, self.turn, d))
    }

    pub fn blocked(&self) -> bool {
        self.plays().is_some_and(|p| p.most == 0)
    }

    pub fn play(&mut self, text: &str) -> Result<Played, Refusal> {
        let dice = self.dice.ok_or(Refusal::NoRoll)?;
        self.undo_all();
        let (next, hops) = read(&self.board, self.turn, dice, text)?;
        Ok(self.finish(next, hops, dice))
    }

    pub fn pass(&mut self) -> Option<Played> {
        let dice = self.dice?;
        if !self.blocked() {
            return None;
        }
        Some(self.finish(self.board.clone(), Vec::new(), dice))
    }

    fn finish(&mut self, next: Board, hops: Vec<Hop>, dice: [u8; 2]) -> Played {
        let played = Played { by: self.turn, dice, hops };
        self.board = next;
        self.moves.push(played.clone());
        self.dice = None;
        self.opening = None;
        if self.end().is_none() {
            self.turn = self.turn.other();
        }
        played
    }

    pub fn winner(&self) -> Option<Color> {
        [Color::White, Color::Black].into_iter().find(|c| self.board.off(*c) == TAVLA_CHECKERS)
    }

    pub fn end(&self) -> Option<End> {
        let winner = self.winner()?;
        Some(if self.board.off(winner.other()) == 0 { End::Mars } else { End::Single })
    }
}

pub fn fair_die(bytes: &mut dyn Iterator<Item = u8>) -> u8 {
    loop {
        let Some(b) = bytes.next() else { return 1 };
        if b < 252 {
            return b % 6 + 1;
        }
    }
}

const UUID_FIXED: [usize; 2] = [6, 8];

pub fn roll() -> [u8; 2] {
    let mut bytes = std::iter::repeat_with(|| *uuid::Uuid::new_v4().as_bytes())
        .flat_map(|b| b.into_iter().enumerate().filter(|(i, _)| !UUID_FIXED.contains(i)).map(|(_, v)| v));
    [fair_die(&mut bytes), fair_die(&mut bytes)]
}

pub fn opening() -> [u8; 2] {
    loop {
        let d = roll();
        if d[0] != d[1] {
            return d;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn side(points: &[(u8, u8)]) -> [u8; 26] {
        let mut s = [0u8; 26];
        for (p, n) in points {
            s[*p as usize] = *n;
        }
        s
    }

    #[test]
    fn the_opening_position_has_fifteen_each_and_the_classic_moves_are_legal() {
        let b = Board::start();
        assert_eq!((b.off(Color::White), b.off(Color::Black)), (0, 0));
        assert_eq!(b.pips(Color::White), 167);
        let p = plays(&b, Color::White, [3, 1]);
        assert_eq!(p.most, 2);
        assert_eq!(p.all.len(), 16, "3-1 from the opening has sixteen distinct results");
        assert_eq!(
            plays(&b, Color::White, [6, 6]).all.len(),
            11,
            "6-6 moves four checkers among 24, 13 and 8; 18, 7 and 2 go no further"
        );
        assert!(read(&b, Color::White, [3, 1], "8/5 6/5").is_ok());
        assert!(
            read(&b, Color::White, [6, 5], "24/13").is_ok(),
            "a run through 18 is one checker using both dice"
        );
        assert!(read(&b, Color::White, [6, 6], "24/18(2) 13/7(2)").is_ok());
        assert_eq!(read(&b, Color::White, [6, 5], "13/7"), Err(Refusal::TooFew));
        assert_eq!(read(&b, Color::White, [6, 5], "12/6 13/8"), Err(Refusal::Empty));
        assert_eq!(read(&b, Color::White, [5, 2], "13/11 13/8 6/1"), Err(Refusal::NoDie));
        assert_eq!(read(&b, Color::White, [6, 5], "hello"), Err(Refusal::Unreadable));
    }

    #[test]
    fn a_blocked_point_and_the_bar_come_first() {
        let b = Board {
            white: side(&[(25, 1), (6, 14)]),
            black: side(&[(6, 2), (5, 2), (24, 11)]),
        };
        assert_eq!(read(&b, Color::White, [6, 2], "6/4 6/0"), Err(Refusal::BarFirst));
        assert_eq!(read(&b, Color::White, [6, 5], "bar/19"), Err(Refusal::Blocked));
        let entered = read(&b, Color::White, [3, 1], "bar/22 6/5").unwrap();
        assert_eq!(entered.0.white[22], 1);
        let shut = Board {
            white: side(&[(25, 1), (6, 14)]),
            black: side(&[(1, 2), (2, 2), (3, 2), (4, 2), (5, 2), (6, 2), (24, 3)]),
        };
        let t = Tavla {
            board: shut,
            turn: Color::White,
            dice: Some([4, 2]),
            opening: None,
            moves: vec![],
            pending: vec![],
            before: None,
        };
        assert!(t.blocked(), "a closed board leaves no entry");
    }

    #[test]
    fn a_hit_sends_the_lone_checker_to_the_bar() {
        let b = Board {
            white: side(&[(13, 15)]),
            black: side(&[(15, 1), (1, 14)]),
        };
        let (after, hops) = read(&b, Color::White, [3, 1], "13/10 13/12").unwrap();
        assert!(hops[0].hit);
        assert_eq!(after.black[BAR as usize], 1);
        assert_eq!(after.black[15], 0);
        assert_eq!(hops_text(&hops), "13/10* 13/12");
    }

    #[test]
    fn bearing_off_needs_every_checker_home_and_a_high_die_takes_the_highest() {
        let away = Board {
            white: side(&[(7, 1), (3, 14)]),
            black: side(&[(24, 15)]),
        };
        assert_eq!(read(&away, Color::White, [3, 1], "3/off 3/2"), Err(Refusal::NotHome));
        let home = Board {
            white: side(&[(5, 1), (2, 14)]),
            black: side(&[(24, 15)]),
        };
        assert_eq!(read(&home, Color::White, [6, 4], "2/off 2/off"), Err(Refusal::NotHighest));
        let (after, _) = read(&home, Color::White, [6, 4], "5/off 2/off").unwrap();
        assert_eq!(after.off(Color::White), 2);
    }

    #[test]
    fn both_dice_are_used_when_they_can_be_and_otherwise_the_larger() {
        let b = Board {
            white: side(&[(14, 1), (1, 14)]),
            black: side(&[(22, 2), (23, 13)]),
        };
        let p = plays(&b, Color::White, [5, 6]);
        assert_eq!(p.most, 1);
        assert_eq!(p.larger, Some(6));
        assert_eq!(read(&b, Color::White, [5, 6], "14/9"), Err(Refusal::Larger));
        assert!(read(&b, Color::White, [5, 6], "14/8").is_ok());
    }

    #[test]
    fn the_last_checker_off_wins_and_a_loser_with_none_off_is_mars() {
        let mut t = Tavla {
            board: Board {
                white: side(&[(1, 1)]),
                black: side(&[(24, 15)]),
            },
            turn: Color::White,
            dice: Some([2, 1]),
            opening: None,
            moves: vec![],
            pending: vec![],
            before: None,
        };
        assert_eq!(t.board.off(Color::White), 14);
        t.play("1/off").unwrap();
        assert_eq!(t.winner(), Some(Color::White));
        assert_eq!(t.end(), Some(End::Mars));
        assert_eq!(End::Mars.points(), 2);
        assert_eq!(End::Single.points(), 1);
    }

    #[test]
    fn the_owner_moves_one_checker_at_a_time_and_only_hops_that_keep_a_full_play_are_offered() {
        let mut t = Tavla::new([6, 5]);
        assert_eq!(t.turn, Color::White);
        let first = t.next_hops();
        assert!(first.iter().any(|h| h.from == 24 && h.to == 18));
        assert!(first.iter().all(|h| !(h.from == 13 && h.to == 7 && h.die == 5)));
        t.hop(24, 18).unwrap();
        assert_eq!(t.left(), vec![5]);
        assert!(!t.complete());
        assert_eq!(t.confirm(), Err(Refusal::TooFew));
        assert!(t.next_hops().iter().any(|h| h.from == 18 && h.to == 13));
        t.undo();
        assert_eq!(t.board, Board::start());
        assert_eq!(t.left(), vec![6, 5]);
        t.hop(24, 18).unwrap();
        t.hop(18, 13).unwrap();
        assert!(t.complete());
        assert_eq!(t.turn, Color::White, "the play waits for the owner to confirm it");
        t.undo();
        assert_eq!(t.left(), vec![5], "undo takes back only the last hop");
        assert_eq!(t.pending.len(), 1);
        t.hop(18, 13).unwrap();
        let done = t.confirm().unwrap();
        assert_eq!(hops_text(&done.hops), "24/18 18/13");
        assert_eq!(t.turn, Color::Black);
        assert_eq!(t.dice, None);
        let b = Board {
            white: side(&[(14, 1), (1, 14)]),
            black: side(&[(22, 2), (23, 13)]),
        };
        let only = Tavla {
            board: b,
            turn: Color::White,
            dice: Some([5, 6]),
            opening: None,
            moves: vec![],
            pending: vec![],
            before: None,
        };
        assert_eq!(
            only.next_hops().iter().map(|h| (h.from, h.to)).collect::<Vec<_>>(),
            vec![(14, 8)],
            "only the larger die is offered"
        );
    }

    #[test]
    fn the_dice_are_fair_and_never_out_of_range() {
        let mut counts = [0u32; 6];
        let mut bytes = (0..=255u8).cycle();
        for _ in 0..2520 {
            counts[fair_die(&mut bytes) as usize - 1] += 1;
        }
        assert_eq!(counts, [420; 6], "every byte under 252 maps to exactly one face, 42 bytes per face");
        for _ in 0..200 {
            let d = roll();
            assert!(d.iter().all(|x| (1..=6).contains(x)));
            let o = opening();
            assert_ne!(o[0], o[1]);
        }
    }
}
