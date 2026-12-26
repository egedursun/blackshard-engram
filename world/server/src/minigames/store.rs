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

pub const DISCARD_UNSTARTED: &str = "
UPDATE games SET status = 'discarded', winner = NULL, points = 0, told = 1,
    state = json_set(state, '$.status', 'discarded', '$.outcome', json('null'), '$.pause', json('null'), '$.told', json('true'))
WHERE status IN ('playing', 'paused', 'over') AND (
    (kind IN ('chess', 'dama', 'tavla') AND json_array_length(state, '$.board.moves') = 0)
    OR (kind = 'darts' AND json_array_length(state, '$.board.visits') = 0 AND json_array_length(state, '$.board.visit') = 0)
    OR (kind = 'pool' AND json_extract(state, '$.board.shots') = 0)
    OR (kind = 'bowling' AND json_array_length(state, '$.board.cards[0].frames') = 0 AND json_array_length(state, '$.board.cards[1].frames') = 0)
    OR (kind = 'archery' AND json_array_length(state, '$.board.ends') = 0 AND json_array_length(state, '$.board.end') = 0)
);
";

pub fn live(conn: &Connection, world: i64) -> Sql<Option<Game>> {
    one(
        conn,
        "SELECT state FROM games WHERE world_id = ?1 AND status IN ('playing', 'paused') ORDER BY id DESC LIMIT 1",
        world,
    )
}

pub fn ready(conn: &Connection, world: i64) -> Sql<Option<Game>> {
    one(
        conn,
        "SELECT state FROM games WHERE world_id = ?1 AND status = 'ready' ORDER BY id DESC LIMIT 1",
        world,
    )
}

pub fn current(conn: &Connection, world: i64) -> Sql<Option<Game>> {
    match live(conn, world)? {
        Some(g) => Ok(Some(g)),
        None => ready(conn, world),
    }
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
    Ok(found.and_then(|s| GameStatus::ALL.into_iter().find(|g| g.as_str() == s)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{migrate, Migration, MIGRATIONS};
    use crate::minigames::chess::Color;
    use crate::minigames::skill::Aim;

    fn saved(conn: &Connection, mut game: Game) -> i64 {
        game.world = 1;
        insert(conn, &mut game).unwrap()
    }

    #[test]
    fn the_migration_discards_every_game_that_never_had_a_move_and_they_stop_counting() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = OFF;").unwrap();
        let before: Vec<Migration> = MIGRATIONS
            .iter()
            .filter(|m| m.version < 21)
            .map(|m| Migration {
                version: m.version,
                sql: m.sql,
            })
            .collect();
        migrate(&conn, None, &before).unwrap();
        let mut idle = Game::fresh(GameKind::Chess, Color::White, Player::Owner, 1);
        idle.status = GameStatus::Playing;
        let idle = saved(&conn, idle);
        let mut early = Game::fresh(GameKind::Chess, Color::White, Player::Owner, 2);
        early.status = GameStatus::Playing;
        early.resign(Player::Owner, 3);
        let early = saved(&conn, early);
        let mut played = Game::fresh(GameKind::Chess, Color::White, Player::Owner, 4);
        played.status = GameStatus::Playing;
        played.play("e4").unwrap();
        played.resign(Player::Engram, 5);
        let played = saved(&conn, played);
        let mut pool = Game::fresh(GameKind::Pool, Color::White, Player::Owner, 6);
        pool.status = GameStatus::Paused;
        let pool = saved(&conn, pool);
        let mut darts = Game::fresh(GameKind::Darts, Color::White, Player::Owner, 7);
        darts.status = GameStatus::Playing;
        darts
            .shoot(
                Aim {
                    x: 0.0,
                    y: 0.0,
                    power: 0.65,
                    spin: 0.0,
                },
                crate::minigames::skill::More::default(),
                None,
            )
            .unwrap();
        let darts = saved(&conn, darts);
        let mut offer = Game::fresh(GameKind::Tavla, Color::White, Player::Engram, 8);
        offer.status = GameStatus::Offered;
        let offer = saved(&conn, offer);
        assert_eq!(score(&conn, 1, GameKind::Chess).unwrap(), Score { owner: 1, engram: 1, draws: 0 });
        migrate(&conn, None, MIGRATIONS).unwrap();
        let status = |id: i64| status_of(&conn, id).unwrap().unwrap();
        assert_eq!(status(idle), GameStatus::Discarded);
        assert_eq!(status(early), GameStatus::Discarded, "a resignation before any move gives nobody a point");
        assert_eq!(status(played), GameStatus::Over);
        assert_eq!(status(pool), GameStatus::Discarded);
        assert_eq!(status(darts), GameStatus::Playing);
        assert_eq!(status(offer), GameStatus::Offered);
        let read = by_id(&conn, 1, early).unwrap().unwrap();
        assert_eq!(
            (read.status, read.outcome, read.told),
            (GameStatus::Discarded, None, true),
            "the stored state agrees with the column"
        );
        assert_eq!(score(&conn, 1, GameKind::Chess).unwrap(), Score { owner: 1, engram: 0, draws: 0 });
        assert_eq!(played_count(&conn, 1, GameKind::Chess), 1);
        assert!(live(&conn, 1).unwrap().is_some_and(|g| g.id == darts));
        assert!(untold(&conn, 1, 10).unwrap().iter().all(|g| g.id == played));
    }

    fn played_count(conn: &Connection, world: i64, kind: GameKind) -> i64 {
        played(conn, world, kind).unwrap()
    }
}
