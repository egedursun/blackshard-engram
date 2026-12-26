use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub mod chess;
pub mod dama;
pub mod facts;
pub mod play;
pub mod routes;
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
}

impl GameKind {
    pub const ALL: [GameKind; 3] = [GameKind::Chess, GameKind::Dama, GameKind::Tavla];

    pub fn as_str(self) -> &'static str {
        match self {
            GameKind::Chess => "chess",
            GameKind::Dama => "dama",
            GameKind::Tavla => "tavla",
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
    Playing,
    Paused,
    Over,
    Declined,
    Withdrawn,
}

impl GameStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            GameStatus::Offered => "offered",
            GameStatus::Playing => "playing",
            GameStatus::Paused => "paused",
            GameStatus::Over => "over",
            GameStatus::Declined => "declined",
            GameStatus::Withdrawn => "withdrawn",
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

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Board {
    Chess(chess::Chess),
    Dama(dama::Dama),
    Tavla(tavla::Tavla),
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tried {
    pub text: String,
    pub reason: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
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
    pub created_at: i64,
    pub updated_at: i64,
    pub ended_at: Option<i64>,
    pub told: bool,
    #[serde(default)]
    pub moved_at: Option<i64>,
}

impl Game {
    pub fn fresh(kind: GameKind, owner_color: Color, started_by: Player, now: i64) -> Game {
        let board = match kind {
            GameKind::Chess => Board::Chess(chess::Chess::new()),
            GameKind::Dama => Board::Dama(dama::Dama::new()),
            GameKind::Tavla => Board::Tavla(tavla::Tavla::new(tavla::opening())),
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
            created_at: now,
            updated_at: now,
            ended_at: None,
            told: false,
            moved_at: None,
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
        }
    }

    pub fn turn(&self) -> Option<Player> {
        (self.status == GameStatus::Playing).then(|| self.player_of(self.to_move()))
    }

    pub fn ply(&self) -> usize {
        match &self.board {
            Board::Chess(c) => c.moves.len(),
            Board::Dama(d) => d.moves.len(),
            Board::Tavla(t) => t.moves.len(),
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
        match &mut self.board {
            Board::Chess(c) => c.play(text).map(|p| p.san).map_err(facts::chess_reason),
            Board::Dama(d) => d.play(text).map(|p| p.text).map_err(facts::dama_reason),
            Board::Tavla(t) => t.play(text).map(|p| tavla::hops_text(&p.hops)).map_err(facts::tavla_reason),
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
        };
        let Some(outcome) = found else { return false };
        self.finish(outcome, now);
        true
    }

    pub fn resign(&mut self, by: Player, now: i64) {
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

    fn finish(&mut self, outcome: Outcome, now: i64) {
        self.outcome = Some(outcome);
        self.status = GameStatus::Over;
        self.pause = None;
        self.ended_at = Some(now);
        self.updated_at = now;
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
    pub pause: Option<Pause>,
    pub outcome: Option<Outcome>,
    pub score: Score,
    pub chess: Option<ChessView>,
    pub dama: Option<DamaView>,
    pub tavla: Option<TavlaView>,
    pub created_at: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct OfferView {
    pub offer_id: i64,
    pub kind: GameKind,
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
    pub color: Option<Color>,
    #[serde(default)]
    #[ts(optional)]
    pub conversation_id: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, TS)]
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
}

#[derive(Default)]
pub struct Games {
    pub thinking: Mutex<HashMap<i64, String>>,
    pub locks: Mutex<HashMap<i64, std::sync::Arc<Mutex<()>>>>,
    pub waking: Mutex<HashSet<i64>>,
    pub staged: Mutex<HashSet<i64>>,
}

pub fn export(config: &ts_rs::Config) -> Result<(), String> {
    GameStart::export_all(config).map_err(|e| e.to_string())?;
    GameMove::export_all(config).map_err(|e| e.to_string())?;
    GamePane::export_all(config).map_err(|e| e.to_string())
}
