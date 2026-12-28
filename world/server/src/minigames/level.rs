use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{Game, GameKind};
use crate::store::Sql;
use crate::text::minigames::GameWords;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Level {
    Beginner,
    Casual,
    Intermediate,
    Advanced,
    Master,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum LevelFrom {
    Engram,
    Earlier,
}

impl Level {
    pub const ALL: [Level; 5] = [Level::Beginner, Level::Casual, Level::Intermediate, Level::Advanced, Level::Master];

    pub fn as_str(self) -> &'static str {
        match self {
            Level::Beginner => "beginner",
            Level::Casual => "casual",
            Level::Intermediate => "intermediate",
            Level::Advanced => "advanced",
            Level::Master => "master",
        }
    }

    pub fn parse(text: &str) -> Option<Level> {
        let text = text.trim().to_ascii_lowercase();
        Level::ALL.into_iter().find(|l| l.as_str() == text)
    }

    pub fn name(self) -> GameWords {
        match self {
            Level::Beginner => GameWords::LevelBeginner,
            Level::Casual => GameWords::LevelCasual,
            Level::Intermediate => GameWords::LevelIntermediate,
            Level::Advanced => GameWords::LevelAdvanced,
            Level::Master => GameWords::LevelMaster,
        }
    }

    pub fn meaning(self) -> GameWords {
        match self {
            Level::Beginner => GameWords::LevelBeginnerMeans,
            Level::Casual => GameWords::LevelCasualMeans,
            Level::Intermediate => GameWords::LevelIntermediateMeans,
            Level::Advanced => GameWords::LevelAdvancedMeans,
            Level::Master => GameWords::LevelMasterMeans,
        }
    }
}

pub fn leveled(kind: GameKind) -> bool {
    matches!(kind, GameKind::Chess | GameKind::Dama | GameKind::Tavla | GameKind::Go)
}

pub fn earlier(conn: &Connection, world: i64, kind: GameKind, before: i64) -> Sql<Option<Level>> {
    let mut stmt =
        conn.prepare("SELECT state FROM games WHERE world_id = ?1 AND kind = ?2 AND id < ?3 AND status IN ('playing', 'paused', 'over') ORDER BY id DESC")?;
    let rows = stmt.query_map(params![world, kind.as_str(), before], |r| r.get::<_, String>(0))?;
    for row in rows {
        let Ok(state) = row else { continue };
        if let Some(level) = serde_json::from_str::<Game>(&state).ok().and_then(|g| g.level) {
            return Ok(Some(level));
        }
    }
    Ok(None)
}
