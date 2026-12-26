use rusqlite::{params, Connection, OptionalExtension};

use super::{Game, GameKind, GameStatus, Player, Score};
use crate::store::Sql;

pub const SCHEMA: &str = "
CREATE TABLE games (
    id INTEGER PRIMARY KEY,
    world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    winner TEXT,
    points INTEGER NOT NULL DEFAULT 0,
    told INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    ended_at INTEGER
);
CREATE INDEX games_world_status ON games(world_id, status);
";

fn winner_word(g: &Game) -> Option<&'static str> {
    g.outcome.as_ref().and_then(|o| o.winner).map(|w| match w {
        Player::Owner => "owner",
        Player::Engram => "engram",
    })
}

pub fn insert(conn: &Connection, game: &mut Game) -> Sql<i64> {
    conn.execute(
        "INSERT INTO games (world_id, kind, status, state, created_at, updated_at) VALUES (?1, ?2, ?3, '{}', ?4, ?4)",
        params![game.world, game.kind.as_str(), game.status.as_str(), game.created_at],
    )?;
    game.id = conn.last_insert_rowid();
    save(conn, game)?;
    Ok(game.id)
}

pub fn save(conn: &Connection, game: &Game) -> Sql<()> {
    let state = serde_json::to_string(game).unwrap_or_else(|_| "{}".into());
    conn.execute(
        "UPDATE games SET status = ?2, winner = ?3, points = ?4, told = ?5, state = ?6, updated_at = ?7, ended_at = ?8 WHERE id = ?1",
        params![
            game.id,
            game.status.as_str(),
            winner_word(game),
            game.outcome.as_ref().map(|o| o.points).unwrap_or(0),
            game.told as i64,
            state,
            game.updated_at,
            game.ended_at,
        ],
    )
    .map(|_| ())
}

fn read(state: String) -> Option<Game> {
    serde_json::from_str(&state).ok()
}

fn one(conn: &Connection, sql: &str, world: i64) -> Sql<Option<Game>> {
    let state: Option<String> = conn.query_row(sql, [world], |r| r.get(0)).optional()?;
    Ok(state.and_then(read))
}

pub fn live(conn: &Connection, world: i64) -> Sql<Option<Game>> {
    one(
        conn,
        "SELECT state FROM games WHERE world_id = ?1 AND status IN ('playing', 'paused') ORDER BY id DESC LIMIT 1",
        world,
    )
}

pub fn offer(conn: &Connection, world: i64) -> Sql<Option<Game>> {
    one(
        conn,
        "SELECT state FROM games WHERE world_id = ?1 AND status = 'offered' ORDER BY id DESC LIMIT 1",
        world,
    )
}

pub fn latest(conn: &Connection, world: i64) -> Sql<Option<Game>> {
    one(
        conn,
        "SELECT state FROM games WHERE world_id = ?1 AND status IN ('playing', 'paused', 'over') ORDER BY id DESC LIMIT 1",
        world,
    )
}

pub fn by_id(conn: &Connection, world: i64, id: i64) -> Sql<Option<Game>> {
    let state: Option<String> = conn
        .query_row("SELECT state FROM games WHERE world_id = ?1 AND id = ?2", params![world, id], |r| r.get(0))
        .optional()?;
    Ok(state.and_then(read))
}

pub fn score(conn: &Connection, world: i64, kind: GameKind) -> Sql<Score> {
    let mut stmt = conn.prepare("SELECT winner, points FROM games WHERE world_id = ?1 AND kind = ?2 AND status = 'over'")?;
    let rows = stmt.query_map(params![world, kind.as_str()], |r| Ok((r.get::<_, Option<String>>(0)?, r.get::<_, i64>(1)?)))?;
    let mut out = Score::default();
    for row in rows {
        let (winner, points) = row?;
        let points = points.max(0) as u32;
        match winner.as_deref() {
            Some("owner") => out.owner += points,
            Some("engram") => out.engram += points,
            _ => out.draws += 1,
        }
    }
    Ok(out)
}

pub fn played(conn: &Connection, world: i64, kind: GameKind) -> Sql<i64> {
    conn.query_row(
        "SELECT count(*) FROM games WHERE world_id = ?1 AND kind = ?2 AND status IN ('playing', 'paused', 'over')",
        params![world, kind.as_str()],
        |r| r.get(0),
    )
}

pub fn untold(conn: &Connection, world: i64, most: usize) -> Sql<Vec<Game>> {
    let mut stmt = conn.prepare("SELECT state FROM games WHERE world_id = ?1 AND told = 0 AND status IN ('over', 'declined') ORDER BY id DESC LIMIT ?2")?;
    let rows = stmt.query_map(params![world, most as i64], |r| r.get::<_, String>(0))?;
    let mut out: Vec<Game> = rows.filter_map(|r| r.ok()).filter_map(read).collect();
    out.reverse();
    Ok(out)
}

pub fn mark_told(conn: &Connection, games: &[Game]) -> Sql<()> {
    for g in games {
        let mut told = g.clone();
        told.told = true;
        save(conn, &told)?;
    }
    Ok(())
}

pub fn status_of(conn: &Connection, id: i64) -> Sql<Option<GameStatus>> {
    let found: Option<String> = conn.query_row("SELECT status FROM games WHERE id = ?1", [id], |r| r.get(0)).optional()?;
    Ok(found.and_then(|s| {
        [
            GameStatus::Offered,
            GameStatus::Playing,
            GameStatus::Paused,
            GameStatus::Over,
            GameStatus::Declined,
            GameStatus::Withdrawn,
        ]
        .into_iter()
        .find(|g| g.as_str() == s)
    }))
}
