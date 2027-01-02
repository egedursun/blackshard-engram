use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub mod archery;
pub mod bowling;
pub mod chess;
pub mod dama;
pub mod darts;
pub mod facts;
pub mod go;
pub mod history;
pub mod level;
pub mod never;
pub mod play;
pub mod pong;
pub mod pool;
pub mod routes;
pub mod skill;
pub mod skillfacts;
pub mod store;
pub mod tavla;
pub mod tool;

use crate::text::minigames::GameWords;
use chess::Color;

pub const TOOL: &str = "game";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum GameKind {
    Chess,
    Dama,
    Tavla,
    Go,
    Darts,
    Pool,
    Bowling,
    Archery,
    NeverHaveIEver,
    BeerPong,
}

impl GameKind {
    pub const ALL: [GameKind; 10] = [
        GameKind::Chess,
        GameKind::Dama,
        GameKind::Tavla,
        GameKind::Go,
        GameKind::Darts,
        GameKind::Pool,
        GameKind::Bowling,
        GameKind::Archery,
        GameKind::NeverHaveIEver,
        GameKind::BeerPong,
    ];

    pub fn skill(self) -> bool {
        matches!(
            self,
            GameKind::Darts | GameKind::Pool | GameKind::Bowling | GameKind::Archery | GameKind::BeerPong
        )
    }

    pub fn as_str(self) -> &'static str {
        match self {
            GameKind::Chess => "chess",
            GameKind::Dama => "dama",
            GameKind::Tavla => "tavla",
            GameKind::Go => "go",
            GameKind::Darts => "darts",
            GameKind::Pool => "pool",
            GameKind::Bowling => "bowling",
            GameKind::Archery => "archery",
            GameKind::NeverHaveIEver => "never_have_i_ever",
            GameKind::BeerPong => "beer_pong",
        }
    }

    pub fn parse(text: &str) -> Option<GameKind> {
        GameKind::ALL.into_iter().find(|k| k.as_str() == text)
    }

    pub fn words(self) -> GameWords {
        match self {
            GameKind::Chess => GameWords::Chess,
            GameKind::Dama => GameWords::Dama,
            GameKind::Tavla => GameWords::Tavla,
            GameKind::Go => GameWords::Go,
            GameKind::Darts => GameWords::Darts,
            GameKind::Pool => GameWords::Pool,
            GameKind::Bowling => GameWords::Bowling,
            GameKind::Archery => GameWords::Archery,
            GameKind::NeverHaveIEver => GameWords::NeverHaveIEver,
            GameKind::BeerPong => GameWords::BeerPong,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Player {
    Owner,
    Engram,
}

impl Player {
    pub fn other(self) -> Player {
        match self {
            Player::Owner => Player::Engram,
            Player::Engram => Player::Owner,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum GameStatus {
    Offered,
    Ready,
    Playing,
    Paused,
    Over,
    Declined,
    Withdrawn,
    Discarded,
}

impl GameStatus {
    pub const ALL: [GameStatus; 8] = [
        GameStatus::Offered,
        GameStatus::Ready,
        GameStatus::Playing,
        GameStatus::Paused,
        GameStatus::Over,
        GameStatus::Declined,
        GameStatus::Withdrawn,
        GameStatus::Discarded,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            GameStatus::Offered => "offered",
            GameStatus::Ready => "ready",
            GameStatus::Playing => "playing",
            GameStatus::Paused => "paused",
            GameStatus::Over => "over",
            GameStatus::Declined => "declined",
            GameStatus::Withdrawn => "withdrawn",
            GameStatus::Discarded => "discarded",
        }
    }

    pub fn live(self) -> bool {
        matches!(self, GameStatus::Playing | GameStatus::Paused)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum PauseBy {
    Owner,
    Engram,
    Need,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Pause {
    pub by: PauseBy,
    pub need: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Outcome {
    pub winner: Option<Player>,
    pub end: String,
    pub points: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Board {
    Chess(chess::Chess),
    Dama(dama::Dama),
    Tavla(tavla::Tavla),
    Go(go::Go),
    Darts(darts::Darts),
    Pool(pool::Pool),
    Bowling(bowling::Bowling),
    Archery(archery::Archery),
    Never(never::Never),
    Pong(pong::Pong),
}

impl Board {
    pub fn busy_until(&self) -> Option<i64> {
        match self {
            Board::Bowling(b) => Some(b.busy_until),
            Board::Archery(a) => a.last_at().map(|t| t + crate::rules::archery::PLAYOUT_MS),
            Board::Pong(p) => p.last_at().map(|t| t + crate::rules::pong::PLAYOUT_MS),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tried {
    pub text: String,
    pub reason: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Game {
    pub id: i64,
    pub world: i64,
    pub kind: GameKind,
    pub status: GameStatus,
    pub owner_color: Color,
    pub started_by: Player,
    pub board: Board,
    pub pause: Option<Pause>,
    pub tries: u32,
    pub tried: Option<Tried>,
    pub asks: u32,
    pub outcome: Option<Outcome>,
    pub conversation: Option<i64>,
    #[serde(default)]
    pub with: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub ended_at: Option<i64>,
    pub told: bool,
    #[serde(default)]
    pub moved_at: Option<i64>,
    #[serde(default)]
    pub draw: Option<DrawOffer>,
    #[serde(default)]
    pub declined: Option<Player>,
    #[serde(default)]
    pub offers: Vec<DrawOffer>,
    #[serde(default)]
    pub level: Option<level::Level>,
    #[serde(default)]
    pub level_from: Option<level::LevelFrom>,
    #[serde(default)]
    pub level_done: bool,
    #[serde(default)]
    pub options: GameOptions,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DrawVerb {
    Offer,
    Accept,
    Decline,
}

impl DrawVerb {
    pub fn parse(text: &str) -> Option<DrawVerb> {
        match text {
            "offer" => Some(DrawVerb::Offer),
            "accept" => Some(DrawVerb::Accept),
            "decline" => Some(DrawVerb::Decline),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct DrawOffer {
    pub by: Player,
    pub ply: u32,
}

impl Game {
    pub fn fresh(kind: GameKind, owner_color: Color, started_by: Player, now: i64) -> Game {
        let board = match kind {
            GameKind::Chess => Board::Chess(chess::Chess::new()),
            GameKind::Dama => Board::Dama(dama::Dama::new()),
            GameKind::Tavla => Board::Tavla(tavla::Tavla::new(tavla::opening())),
            GameKind::Go => Board::Go(go::Go::new(crate::rules::minigames::GO_SIZE)),
            GameKind::Darts => Board::Darts(darts::Darts::new(0)),
            GameKind::Pool => Board::Pool(pool::Pool::new(0)),
            GameKind::Bowling => Board::Bowling(bowling::Bowling::new(0)),
            GameKind::Archery => Board::Archery(archery::Archery::new(0)),
            GameKind::NeverHaveIEver => Board::Never(never::Never::new()),
            GameKind::BeerPong => Board::Pong(pong::Pong::new(0)),
        };
        Game {
            id: 0,
            world: 0,
            kind,
            status: GameStatus::Playing,
            owner_color,
            started_by,
            board,
            pause: None,
            tries: 0,
            tried: None,
            asks: 0,
            outcome: None,
            conversation: None,
            with: None,
            created_at: now,
            updated_at: now,
            ended_at: None,
            told: false,
            moved_at: None,
            draw: None,
            declined: None,
            offers: Vec::new(),
            level: None,
            level_from: None,
            level_done: false,
            options: GameOptions::default(),
        }
    }

    pub fn configure(&mut self, options: GameOptions) {
        self.options = options;
        if let Board::Go(g) = &mut self.board {
            let size = options.size.unwrap_or(crate::rules::minigames::GO_SIZE);
            if g.size != size && g.moves.is_empty() {
                *g = go::Go::new(size);
            }
        }
    }

    pub fn player_of(&self, c: Color) -> Player {
        if c == self.owner_color {
            Player::Owner
        } else {
            Player::Engram
        }
    }

    pub fn color_of(&self, p: Player) -> Color {
        match p {
            Player::Owner => self.owner_color,
            Player::Engram => self.owner_color.other(),
        }
    }

    pub fn to_move(&self) -> Color {
        match &self.board {
            Board::Chess(c) => c.position().turn,
            Board::Dama(d) => d.turn,
            Board::Tavla(t) => t.turn,
            Board::Go(g) => g.to_move(self.owner_color),
            Board::Darts(d) => seat(d.turn),
            Board::Pool(p) => seat(p.turn),
            Board::Bowling(b) => seat(b.turn),
            Board::Archery(a) => seat(a.turn),
            Board::Never(n) => n.to_move(self.owner_color.other()),
            Board::Pong(p) => seat(p.turn),
        }
    }

    pub fn player_at(&self, i: usize) -> Player {
        self.player_of(seat(i))
    }

    pub fn index_of(&self, p: Player) -> usize {
        if self.color_of(p) == Color::White {
            0
        } else {
            1
        }
    }

    pub fn stamp(&mut self, now: i64) {
        match &mut self.board {
            Board::Darts(d) => {
                if let Some(h) = d.visit.last_mut().or_else(|| d.visits.last_mut().and_then(|v| v.hits.last_mut())) {
                    h.at = now;
                }
            }
            Board::Pool(p) => p.stamp(now),
            Board::Bowling(b) => b.stamp(now),
            _ => {}
        }
    }

    pub fn shoot(&mut self, aim: skill::Aim, more: skill::More, target: Option<&str>) -> Result<skill::Landed, GameWords> {
        let by = self.turn().unwrap_or(Player::Owner);
        if let Board::Pong(p) = &mut self.board {
            let aim = skill::clean_pong(aim, target, p.target())?;
            let thrown = p.throw(aim, by, more.drunk, more.practice, &mut skill::Fair { pull: &skill::FAIR }, crate::db::now_ms());
            return Ok(skill::Landed::Pong(Box::new(thrown)));
        }
        let aim = skill::clean(self.kind, aim, target).ok_or(GameWords::BadAim)?;
        let engram = self.turn() == Some(Player::Engram);
        let mut spread = skill::Fair { pull: &skill::FAIR };
        let by = self.turn().unwrap_or(Player::Owner);
        if let Board::Darts(d) = &self.board {
            let synced = darts::view::effective(self, d);
            self.board = Board::Darts(synced);
        }
        let landed = match &mut self.board {
            Board::Darts(d) => skill::Landed::Dart(d.throw(aim, by, &mut spread)),
            Board::Archery(a) => skill::Landed::Arrow(a.shoot(aim, by, &mut spread, crate::db::now_ms())),
            Board::Bowling(b) => skill::Landed::Ball(Box::new(b.bowl(aim, more, &mut spread, engram))),
            Board::Pool(p) => skill::Landed::Shot(Box::new(p.shoot(aim, more, &mut spread, engram)?)),
            _ => return Err(GameWords::BadAim),
        };
        Ok(landed)
    }

    /// Beer pong: when the engram's turn straight after the owner's throw may start (`wait` ms after that throw), or
    /// None when the engram's turn does not follow an owner's throw.
    pub fn wake_at(&self, wait: i64) -> Option<i64> {
        let Board::Pong(p) = &self.board else { return None };
        let last = p.throws.last()?;
        (self.player_at(last.by) == Player::Owner && self.turn() == Some(Player::Engram)).then_some(last.at + wait)
    }

    pub fn turn(&self) -> Option<Player> {
        matches!(self.status, GameStatus::Playing | GameStatus::Ready).then(|| self.player_of(self.to_move()))
    }

    pub fn start_if_moved(&mut self, now: i64) -> bool {
        if self.status != GameStatus::Ready || self.ply() == 0 {
            return false;
        }
        self.status = GameStatus::Playing;
        self.created_at = now;
        true
    }

    pub fn discard(&mut self, now: i64) {
        self.status = GameStatus::Discarded;
        self.outcome = None;
        self.pause = None;
        self.told = true;
        self.ended_at = Some(now);
        self.updated_at = now;
    }

    pub fn ply(&self) -> usize {
        match &self.board {
            Board::Chess(c) => c.moves.len(),
            Board::Dama(d) => d.moves.len(),
            Board::Tavla(t) => t.moves.len(),
            Board::Go(g) => g.moves.len(),
            Board::Darts(d) => d.visits.iter().map(|v| v.hits.len()).sum::<usize>() + d.visit.len(),
            Board::Pool(p) => p.shots as usize,
            Board::Bowling(b) => b.cards.iter().flat_map(|c| c.frames.iter()).map(Vec::len).sum(),
            Board::Archery(a) => a.arrows(),
            Board::Never(n) => n.events(),
            Board::Pong(p) => p.throws.len(),
        }
    }

    pub fn needs_roll(&self) -> bool {
        matches!(&self.board, Board::Tavla(t) if t.dice.is_none())
    }

    pub fn play(&mut self, text: &str) -> Result<String, GameWords> {
        let text = text.trim();
        if text.is_empty() || text.chars().count() > crate::rules::minigames::MOVE_CHARS {
            return Err(GameWords::Unreadable);
        }
        let actor = self.to_move();
        match &mut self.board {
            Board::Chess(c) => c.play(text).map(|p| p.san).map_err(facts::chess_reason),
            Board::Dama(d) => d.play(text).map(|p| p.text).map_err(facts::dama_reason),
            Board::Tavla(t) => t.play(text).map(|p| tavla::hops_text(&p.hops)).map_err(facts::tavla_reason),
            Board::Go(g) => g.play(text, actor).map_err(facts::go_reason),
            _ => Err(GameWords::BadAim),
        }
    }

    pub fn settle(&mut self, now: i64) -> bool {
        if self.status != GameStatus::Playing {
            return false;
        }
        let found = match &self.board {
            Board::Chess(c) => c.end().map(|end| {
                let winner = (end == chess::End::Checkmate).then(|| self.player_of(c.position().turn.other()));
                Outcome {
                    winner,
                    end: serde_plain(&end),
                    points: u32::from(winner.is_some()),
                }
            }),
            Board::Dama(d) => d.end().map(|end| {
                let winner = (end == dama::End::NoMoves).then(|| self.player_of(d.turn.other()));
                Outcome {
                    winner,
                    end: serde_plain(&end),
                    points: u32::from(winner.is_some()),
                }
            }),
            Board::Tavla(t) => t.end().zip(t.winner()).map(|(end, winner)| Outcome {
                winner: Some(self.player_of(winner)),
                end: serde_plain(&end),
                points: end.points(),
            }),
            Board::Go(g) => g.end().map(|end| Outcome {
                winner: Some(self.player_of(g.count().winner())),
                end: serde_plain(&end),
                points: 1,
            }),
            Board::Darts(d) => d.winner.map(|w| Outcome {
                winner: Some(self.player_of(seat(w))),
                end: "checkout".into(),
                points: 1,
            }),
            Board::Pool(p) => p.winner.map(|w| Outcome {
                winner: Some(self.player_of(seat(w))),
                end: "eight".into(),
                points: 1,
            }),
            Board::Bowling(b) => b.over().then(|| {
                let (a, z) = (b.cards[0].total(), b.cards[1].total());
                let winner = (a != z).then(|| self.player_of(seat(if a > z { 0 } else { 1 })));
                Outcome {
                    winner,
                    end: "frames".into(),
                    points: u32::from(winner.is_some()),
                }
            }),
            Board::Archery(a) => a.winner().map(|w| {
                let winner = w.map(|i| self.player_of(seat(i)));
                Outcome {
                    winner,
                    end: "ends".into(),
                    points: u32::from(winner.is_some()),
                }
            }),
            // Never have I ever ends only when a side says enough (resign).
            Board::Never(_) => None,
            Board::Pong(p) => p.winner.map(|w| Outcome {
                winner: Some(self.player_of(seat(w))),
                end: "cups".into(),
                points: 1,
            }),
        };
        let Some(outcome) = found else { return false };
        self.finish(outcome, now);
        true
    }

    pub fn resign(&mut self, by: Player, now: i64) {
        let side = self.color_of(by);
        if let Board::Never(n) = &mut self.board {
            n.end(side);
            self.finish(
                Outcome {
                    winner: None,
                    end: "enough".into(),
                    points: 0,
                },
                now,
            );
            return;
        }
        let points = match &self.board {
            Board::Tavla(t) => {
                let loser = self.color_of(by);
                if t.board.off(loser) == 0 {
                    tavla::End::Mars.points()
                } else {
                    tavla::End::Single.points()
                }
            }
            _ => 1,
        };
        self.finish(
            Outcome {
                winner: Some(by.other()),
                end: "resign".into(),
                points,
            },
            now,
        );
    }

    pub fn set_level(&mut self, level: level::Level, from: level::LevelFrom) -> Result<(), level::Level> {
        if let Some(now) = self.level {
            return Err(now);
        }
        self.level = Some(level);
        self.level_from = Some(from);
        Ok(())
    }

    pub fn drawable(&self) -> bool {
        matches!(self.kind, GameKind::Chess | GameKind::Dama) && self.status == GameStatus::Playing
    }

    pub fn can_offer(&self, by: Player) -> bool {
        self.drawable()
            && self.draw.is_none()
            && self
                .offers
                .iter()
                .rev()
                .find(|o| o.by == by)
                .is_none_or(|o| self.ply() as u32 >= o.ply + crate::rules::minigames::DRAW_RETRY_PLIES)
    }

    pub fn offer_draw(&mut self, by: Player) -> bool {
        if !self.can_offer(by) {
            return false;
        }
        let offer = DrawOffer { by, ply: self.ply() as u32 };
        self.draw = Some(offer);
        self.offers.push(offer);
        self.declined = None;
        true
    }

    pub fn answer_draw(&mut self, by: Player, accept: bool, now: i64) -> bool {
        match self.draw {
            Some(o) if o.by != by && self.status == GameStatus::Playing => {
                self.draw = None;
                if accept {
                    self.finish(
                        Outcome {
                            winner: None,
                            end: "agreed".into(),
                            points: 0,
                        },
                        now,
                    );
                } else {
                    self.declined = Some(by);
                }
                true
            }
            _ => false,
        }
    }

    pub fn moved(&mut self, by: Player) {
        match self.draw {
            Some(o) if o.by != by => {
                self.draw = None;
                self.declined = Some(by);
            }
            _ => self.declined = None,
        }
    }

    fn finish(&mut self, outcome: Outcome, now: i64) {
        self.draw = None;
        self.outcome = Some(outcome);
        self.status = GameStatus::Over;
        self.pause = None;
        self.ended_at = Some(now);
        self.updated_at = now;
    }
}

fn seat(i: usize) -> Color {
    if i == 0 {
        Color::White
    } else {
        Color::Black
    }
}

pub fn serde_plain<T: Serialize>(value: &T) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|v| v.as_str().map(str::to_string))
        .unwrap_or_default()
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, TS)]
pub struct Score {
    pub owner: u32,
    pub engram: u32,
    pub draws: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct ChessMove {
    pub from: u8,
    pub to: u8,
    pub promo: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct ChessView {
    pub cells: Vec<String>,
    pub check: Option<u8>,
    pub last: Option<Vec<u8>>,
    pub moves: Vec<String>,
    pub legal: Vec<ChessMove>,
    pub taken_by_owner: Vec<String>,
    pub taken_by_engram: Vec<String>,
    pub start: Vec<String>,
    pub history: Vec<ChessFrame>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct ChessFrame {
    pub by: Player,
    pub san: String,
    pub piece: String,
    pub from: u8,
    pub to: u8,
    pub taken: Option<u8>,
    pub captured: Option<String>,
    pub rook: Option<Vec<u8>>,
    pub promo: Option<String>,
    pub check: Option<u8>,
    pub cells: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct DamaMove {
    pub path: Vec<u8>,
    pub taken: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct DamaView {
    pub cells: Vec<String>,
    pub last: Vec<u8>,
    pub moves: Vec<String>,
    pub legal: Vec<DamaMove>,
    pub owner: Vec<u32>,
    pub engram: Vec<u32>,
    pub start: Vec<String>,
    pub history: Vec<DamaFrame>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct DamaFrame {
    pub by: Player,
    pub text: String,
    pub path: Vec<u8>,
    pub taken: Vec<u8>,
    pub crowned: bool,
    pub cells: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct HopView {
    pub from: u8,
    pub to: u8,
    pub die: u8,
    pub hit: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct TavlaLast {
    pub by: Player,
    pub dice: Vec<u8>,
    pub hops: Vec<HopView>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct TavlaView {
    pub owner: Vec<u8>,
    pub engram: Vec<u8>,
    pub dice: Option<Vec<u8>>,
    pub left: Vec<u8>,
    pub opening: Option<Vec<u8>>,
    pub hops: Vec<HopView>,
    pub pending: Vec<HopView>,
    pub last: Option<TavlaLast>,
    pub pips: Vec<u32>,
    pub off: Vec<u8>,
    pub can_roll: bool,
    pub can_confirm: bool,
    pub chains: Vec<TavlaChain>,
    pub start: TavlaPosition,
    pub history: Vec<TavlaFrame>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct TavlaChain {
    pub from: u8,
    pub to: u8,
    pub hops: Vec<HopView>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct TavlaPosition {
    pub owner: Vec<u8>,
    pub engram: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct TavlaFrame {
    pub by: Player,
    pub dice: Vec<u8>,
    pub hops: Vec<HopView>,
    pub text: String,
    pub after: TavlaPosition,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct GoFrame {
    pub by: Player,
    pub text: String,
    pub at: Option<u16>,
    pub taken: Vec<u16>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct GoCount {
    pub owner: f64,
    pub engram: f64,
    pub owner_area: u32,
    pub engram_area: u32,
    pub komi: f64,
    pub winner: Player,
    pub margin: f64,
    pub territory: Vec<String>,
    pub dead: Vec<u16>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct GoScoring {
    pub dead: Vec<u16>,
    pub owner_accepted: bool,
    pub engram_accepted: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct GoView {
    pub size: u8,
    pub cells: Vec<String>,
    pub last: Option<u16>,
    pub ko: Option<u16>,
    pub legal: Vec<u16>,
    pub captures: Vec<u32>,
    pub passes: u8,
    pub komi: f64,
    pub moves: Vec<String>,
    pub scoring: Option<GoScoring>,
    pub count: Option<GoCount>,
    pub history: Vec<GoFrame>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct NeverRound {
    pub by: Player,
    pub text: String,
    pub owner: Option<bool>,
    pub engram: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct NeverView {
    pub rounds: Vec<NeverRound>,
    pub owner_shots: u32,
    pub engram_shots: u32,
    /// Who writes the next statement once the open one (if any) has both answers.
    pub writer: Player,
    /// The owner can write a statement now.
    pub can_say: bool,
    /// The owner can answer the open statement now.
    pub can_answer: bool,
    /// Who said enough, once the game is over.
    pub enough: Option<Player>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct GameView {
    pub game_id: i64,
    pub kind: GameKind,
    pub status: GameStatus,
    pub owner_color: Color,
    pub started_by: Player,
    pub turn: Option<Player>,
    pub thinking: bool,
    pub stalled: bool,
    pub draw: Option<DrawOffer>,
    pub declined: Option<Player>,
    pub can_offer_draw: bool,
    pub level: Option<level::Level>,
    pub level_from: Option<level::LevelFrom>,
    pub pause: Option<Pause>,
    pub outcome: Option<Outcome>,
    pub options: GameOptions,
    pub score: Score,
    pub chess: Option<ChessView>,
    pub dama: Option<DamaView>,
    pub tavla: Option<TavlaView>,
    pub go: Option<GoView>,
    pub darts: Option<darts::view::DartsView>,
    pub archery: Option<archery::view::ArcheryView>,
    pub bowling: Option<bowling::BowlingView>,
    pub pool: Option<pool::PoolView>,
    pub never: Option<NeverView>,
    pub pong: Option<pong::view::PongView>,
    pub created_at: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct OfferView {
    pub offer_id: i64,
    pub kind: GameKind,
    pub options: GameOptions,
    pub created_at: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct GamePane {
    pub game: Option<GameView>,
    pub offer: Option<OfferView>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, TS)]
pub struct GameStart {
    pub kind: GameKind,
    #[serde(default)]
    #[ts(optional)]
    pub options: Option<GameOptions>,
    #[serde(default)]
    #[ts(optional)]
    pub color: Option<Color>,
    #[serde(default)]
    #[ts(optional)]
    pub conversation_id: Option<i64>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
pub struct GameOptions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub start: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub size: Option<u8>,
}

impl GameOptions {
    pub fn is_empty(&self) -> bool {
        self.start.is_none() && self.size.is_none()
    }

    pub fn check(self, kind: GameKind) -> Result<GameOptions, GameWords> {
        if let Some(start) = self.start {
            if kind != GameKind::Darts || !crate::rules::minigames::DART_STARTS.contains(&start) {
                return Err(GameWords::BadOptions);
            }
        }
        if let Some(size) = self.size {
            if kind != GameKind::Go || !go::valid_size(size) {
                return Err(GameWords::BadOptions);
            }
        }
        Ok(self)
    }
}

#[derive(Clone, Debug, PartialEq, Deserialize, TS)]
pub struct GameMove {
    #[serde(default)]
    #[ts(optional)]
    pub text: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub from: Option<u8>,
    #[serde(default)]
    #[ts(optional)]
    pub to: Option<u8>,
    #[serde(default)]
    #[ts(optional)]
    pub promo: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub path: Option<Vec<u8>>,
    #[serde(default)]
    #[ts(optional)]
    pub aim: Option<AimIn>,
    /// Never have I ever: the owner's answer to the open statement (true: done it).
    #[serde(default)]
    #[ts(optional)]
    pub did: Option<bool>,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, TS)]
pub struct AimIn {
    pub x: f64,
    pub y: f64,
    pub power: f64,
    #[serde(default)]
    #[ts(optional)]
    pub spin: Option<f64>,
    #[serde(default)]
    #[ts(optional)]
    pub top: Option<f64>,
    #[serde(default)]
    #[ts(optional)]
    pub cue: Option<[f64; 2]>,
    #[serde(default)]
    #[ts(optional)]
    pub pocket: Option<u8>,
    #[serde(default)]
    #[ts(optional)]
    pub stroke: Option<StrokeIn>,
    #[serde(default)]
    #[ts(optional)]
    pub left: Option<bool>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize, TS)]
pub struct StrokeIn {
    #[serde(default)]
    pub steer: f64,
    #[serde(default)]
    pub jerk: f64,
    #[serde(default)]
    pub over: f64,
    #[serde(default)]
    pub timing: f64,
    #[serde(default)]
    pub keys: bool,
}

impl AimIn {
    pub fn split(self) -> (skill::Aim, skill::More) {
        (
            skill::Aim {
                x: self.x,
                y: self.y,
                power: self.power,
                spin: self.spin.unwrap_or(0.0),
            },
            skill::More {
                top: self.top.unwrap_or(0.0),
                cue: self.cue.map(|[x, y]| (x, y)),
                pocket: self.pocket,
                stroke: self.stroke.map(|s| skill::Stroke {
                    steer: s.steer,
                    jerk: s.jerk,
                    over: s.over,
                    timing: s.timing,
                    keys: s.keys,
                }),
                left: self.left,
                drunk: 0,
                practice: 0,
            },
        )
    }
}

#[derive(Default)]
pub struct Games {
    pub thinking: Mutex<HashMap<i64, String>>,
    pub locks: Mutex<HashMap<i64, std::sync::Arc<Mutex<()>>>>,
    pub waking: Mutex<HashSet<i64>>,
    pub ending: Mutex<HashMap<i64, i64>>,
    pub staged: Mutex<HashSet<i64>>,
    /// Worlds whose engram turn waits for the owner's ball to be seen (beer pong), with a wake already set.
    pub held: Mutex<HashSet<i64>>,
}

pub fn export(config: &ts_rs::Config) -> Result<(), String> {
    GameStart::export_all(config).map_err(|e| e.to_string())?;
    GameMove::export_all(config).map_err(|e| e.to_string())?;
    GamePane::export_all(config).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn options_are_checked_per_kind() {
        let darts = GameOptions { start: Some(501), size: None };
        assert_eq!(darts.check(GameKind::Darts), Ok(darts));
        let three = GameOptions { start: Some(301), size: None };
        assert_eq!(three.check(GameKind::Darts), Ok(three));
        assert_eq!(GameOptions { start: Some(401), size: None }.check(GameKind::Darts), Err(GameWords::BadOptions));
        assert_eq!(darts.check(GameKind::Chess), Err(GameWords::BadOptions));
        assert_eq!(GameOptions::default().check(GameKind::Pool), Ok(GameOptions::default()));
        for size in [9, 13, 19] {
            let go = GameOptions { start: None, size: Some(size) };
            assert_eq!(go.check(GameKind::Go), Ok(go));
            assert_eq!(go.check(GameKind::Chess), Err(GameWords::BadOptions), "only Go has a board size");
        }
        assert_eq!(GameOptions { start: None, size: Some(11) }.check(GameKind::Go), Err(GameWords::BadOptions));
        assert!(
            serde_json::from_value::<GameOptions>(serde_json::json!({ "handicap": 2 })).is_err(),
            "an unknown option is refused"
        );
        assert_eq!(serde_json::to_value(GameOptions::default()).unwrap(), serde_json::json!({}));
    }
}
