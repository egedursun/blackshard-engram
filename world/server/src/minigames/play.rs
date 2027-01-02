use std::sync::Arc;
use std::time::Duration;

use rusqlite::{params, Connection};
use serde_json::{json, Value};

use super::chess::Color;
use super::facts::{self, Named};
use super::level::{Level, LevelFrom};
use super::{store, Board, DrawVerb, Game, GameKind, GameMove, GameOptions, GamePane, GameStart, GameStatus, OfferView, Pause, PauseBy, Player, Tried};
use crate::app::App;
use crate::db::now_ms;
use crate::log::Field;
use crate::protocol::{JobKind, MessageStatus, MessageView, Role, ServerEvent};
use crate::request::Sent;
use crate::rules::minigames::{CONTEXT_MESSAGES, ORIGIN, TICK_MS, TOLD_RESULTS, TURN_ASKS};
use crate::text::minigames::{game_words, GameWords};
use crate::text::{fill, Code, Lang};

pub enum Moved {
    Played(String),
    Refused(GameWords),
}

/// What the engram's statement or answer in Never have I ever came to.
#[derive(Debug, PartialEq, Eq)]
pub enum NeverDone {
    /// The statement was written (its kept text) and, when it carried one, the engram's own answer taken; `unanswered`
    /// names why an answer it carried was not taken (no search yet).
    Done {
        written: Option<String>,
        did: Option<bool>,
        unanswered: Option<GameWords>,
    },
    Refused(GameWords),
}

fn never_refusal(r: super::never::Refusal) -> GameWords {
    match r {
        super::never::Refusal::Unreadable => GameWords::NeverUnreadable,
        super::never::Refusal::NotYourStatement => GameWords::NeverNotYourStatement,
        super::never::Refusal::NothingToAnswer => GameWords::NeverNothingToAnswer,
        super::never::Refusal::Over => GameWords::NoGame,
    }
}

/// Whether one of the memory tools (NEVER_MEMORY_TOOLS) ran in `job` at or after `since`, not denied.
fn searched(conn: &Connection, job: &str, since: i64) -> bool {
    let marks = vec!["?"; crate::rules::minigames::NEVER_MEMORY_TOOLS.len()].join(", ");
    let sql = format!("SELECT count(*) FROM activity_log WHERE job_id = ? AND kind = 'tool' AND started_at >= ? AND status NOT IN ('denied', 'declined', ?) AND name IN ({marks})");
    let mut args: Vec<rusqlite::types::Value> = vec![job.to_string().into(), since.into(), crate::rules::STOPPED_STEP.to_string().into()];
    args.extend(
        crate::rules::minigames::NEVER_MEMORY_TOOLS
            .iter()
            .map(|t| rusqlite::types::Value::from(t.to_string())),
    );
    conn.query_row(&sql, rusqlite::params_from_iter(args), |r| r.get::<_, i64>(0)).unwrap_or(0) > 0
}

fn lock<T>(m: &std::sync::Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn clock(app: Arc<App>) {
    crate::app::spawn_off(async move {
        let _looping = app.looping();
        while app.rest_for(Duration::from_millis(TICK_MS)).await {
            app.games_tick();
        }
    });
}

fn live_worlds(conn: &Connection) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = conn.prepare("SELECT DISTINCT world_id FROM games WHERE status IN ('playing', 'paused')")?;
    let rows = stmt.query_map([], |r| r.get(0))?;
    rows.collect()
}

impl App {
    fn game_guard(&self, world: i64) -> Arc<std::sync::Mutex<()>> {
        Arc::clone(lock(&self.games.locks).entry(world).or_default())
    }

    pub fn game_named(&self, game: &Game) -> (String, Lang) {
        let lang = self.lang_of_world(game.world);
        let person = game
            .with
            .clone()
            .or_else(|| self.speaker_in(game.conversation))
            .unwrap_or_else(|| self.person_label(game.world, lang).0);
        (person, lang)
    }

    pub fn game_score(&self, world: i64, kind: GameKind) -> super::Score {
        store::score(&self.db(), world, kind).unwrap_or_default()
    }

    pub fn game_pane(&self, world: i64) -> GamePane {
        let db = self.db();
        let game = store::current(&db, world).ok().flatten().or_else(|| store::latest(&db, world).ok().flatten());
        let offer = store::offer(&db, world).ok().flatten().map(|g| OfferView {
            offer_id: g.id,
            kind: g.kind,
            options: g.options,
            created_at: g.created_at,
        });
        drop(db);
        let game = game.map(|g| {
            let score = self.game_score(world, g.kind);
            let thinking = lock(&self.games.thinking).contains_key(&world);
            let stalled = matches!(g.status, GameStatus::Playing | GameStatus::Ready) && g.turn() == Some(Player::Engram) && g.asks >= TURN_ASKS && !thinking;
            facts::view(&g, score, thinking, stalled)
        });
        GamePane { game, offer }
    }

    pub fn game_emit(&self, world: i64) {
        self.emit(world, ServerEvent::Game(Box::new(self.game_pane(world))));
    }

    fn game_alter<R>(self: &Arc<Self>, world: i64, f: impl FnOnce(&mut Game, i64) -> Result<R, Code>) -> Result<R, Code> {
        self.game_alter_as(world, None, f)
    }

    fn game_alter_as<R>(self: &Arc<Self>, world: i64, actor: Option<Player>, f: impl FnOnce(&mut Game, i64) -> Result<R, Code>) -> Result<R, Code> {
        let guard = self.game_guard(world);
        let held = lock(&guard);
        let mut game = store::current(&self.db(), world).map_err(|_| Code::Storage)?.ok_or(Code::GameNone)?;
        let now = now_ms();
        let out = f(&mut game, now)?;
        game.updated_at = now;
        if game.start_if_moved(now) {
            self.note("game_started", &[("world", Field::Num(world)), ("kind", Field::Word(game.kind.as_str()))]);
        }
        let ended = game.settle(now) || game.status == GameStatus::Over;
        if ended && actor == Some(Player::Engram) {
            game.told = true;
        }
        store::save(&self.db(), &game).map_err(|_| Code::Storage)?;
        drop(held);
        if ended {
            self.game_over(&game);
            // Any end the engram did not make itself (the owner's winning move, throw, shot or frame, the owner's
            // resignation, a draw or a Go count the owner accepted) gives the engram one turn to react to the result, at
            // every game. Its own final move already carries the result in that move's answer (tool.rs), so it gets none.
            if actor != Some(Player::Engram) {
                lock(&self.games.ending).insert(world, game.id);
            }
        }
        self.game_emit(world);
        self.game_stage(world);
        self.game_next(world);
        Ok(out)
    }

    fn game_color(&self, world: i64, kind: GameKind, asked: Option<Color>) -> Color {
        asked.unwrap_or_else(|| {
            let played = store::played(&self.db(), world, kind).unwrap_or(0);
            if played % 2 == 0 {
                Color::White
            } else {
                Color::Black
            }
        })
    }

    fn game_conversation(&self, world: i64, asked: Option<i64>) -> Option<i64> {
        let lang = self.lang_of_world(world);
        let db = self.db();
        asked
            .filter(|c| crate::store::conversation(&db, *c).ok().flatten().is_some_and(|(w, _)| w == world))
            .or_else(|| crate::wake::own_conversation(&db, world, lang).ok())
    }

    pub fn game_start(self: &Arc<Self>, world: i64, start: &GameStart) -> Result<GamePane, Code> {
        let guard = self.game_guard(world);
        let held = lock(&guard);
        if store::live(&self.db(), world).map_err(|_| Code::Storage)?.is_some() {
            return Err(Code::GameGoing);
        }
        let options = start.options.unwrap_or_default().check(start.kind).map_err(|_| Code::BadRequest)?;
        self.game_withdraw(world);
        self.game_drop_ready(world, None);
        let color = self.game_color(world, start.kind, start.color);
        let mut game = Game::fresh(start.kind, color, Player::Owner, now_ms());
        game.status = GameStatus::Ready;
        game.configure(options);
        game.world = world;
        game.conversation = self.game_conversation(world, start.conversation_id);
        game.with = self.speaker_in(game.conversation);
        store::insert(&self.db(), &mut game).map_err(|_| Code::Storage)?;
        drop(held);
        self.note("game_start", &[("world", Field::Num(world)), ("kind", Field::Word(start.kind.as_str()))]);
        self.game_emit(world);
        self.game_stage(world);
        self.game_next(world);
        Ok(self.game_pane(world))
    }

    fn game_drop_ready(&self, world: i64, only: Option<i64>) -> bool {
        let Ok(Some(mut ready)) = store::ready(&self.db(), world) else { return false };
        if only.is_some_and(|id| id != ready.id) {
            return false;
        }
        ready.discard(now_ms());
        store::save(&self.db(), &ready).is_ok()
    }

    pub fn game_discard(self: &Arc<Self>, world: i64, only: Option<i64>) -> GamePane {
        let guard = self.game_guard(world);
        let held = lock(&guard);
        let dropped = self.game_drop_ready(world, only);
        drop(held);
        if dropped {
            self.note("game_discarded", &[("world", Field::Num(world))]);
            self.game_emit(world);
        }
        self.game_pane(world)
    }

    fn game_withdraw(&self, world: i64) {
        let found = store::offer(&self.db(), world);
        if let Ok(Some(mut offer)) = found {
            offer.status = GameStatus::Withdrawn;
            offer.told = true;
            offer.updated_at = now_ms();
            let _ = store::save(&self.db(), &offer);
        }
    }

    pub fn game_answer(self: &Arc<Self>, world: i64, id: i64, accept: bool, conversation: Option<i64>) -> Result<GamePane, Code> {
        let guard = self.game_guard(world);
        let held = lock(&guard);
        let mut offer = store::offer(&self.db(), world)
            .map_err(|_| Code::Storage)?
            .filter(|g| g.id == id)
            .ok_or(Code::GameOfferGone)?;
        if accept && store::live(&self.db(), world).map_err(|_| Code::Storage)?.is_some() {
            return Err(Code::GameGoing);
        }
        if accept {
            self.game_drop_ready(world, None);
        }
        let now = now_ms();
        if accept {
            let mut game = Game::fresh(offer.kind, offer.owner_color, Player::Engram, now);
            game.level = offer.level;
            game.level_from = offer.level_from;
            game.status = GameStatus::Ready;
            game.configure(offer.options);
            game.id = offer.id;
            game.world = world;
            game.conversation = offer.conversation.or_else(|| self.game_conversation(world, conversation));
            game.with = offer.with.clone().or_else(|| self.speaker_in(game.conversation));
            offer = game;
        } else {
            offer.status = GameStatus::Declined;
            offer.ended_at = Some(now);
        }
        offer.updated_at = now;
        store::save(&self.db(), &offer).map_err(|_| Code::Storage)?;
        drop(held);
        self.note("game_offer", &[("world", Field::Num(world)), ("accepted", Field::Num(i64::from(accept)))]);
        self.game_emit(world);
        self.game_stage(world);
        self.game_next(world);
        Ok(self.game_pane(world))
    }

    pub fn game_owner_move(self: &Arc<Self>, world: i64, mv: &GameMove) -> Result<GamePane, Code> {
        // A beer pong ball the owner lands in one of the engram's cups: the engram drinks that cup.
        let mut drank = false;
        self.game_alter(world, |g, now| {
            if g.status == GameStatus::Paused {
                return Err(Code::GamePaused);
            }
            let me = g.color_of(Player::Owner);
            if let Board::Never(n) = &mut g.board {
                // The owner answers the open statement whenever they like, even while the engram thinks; a statement
                // is written in turn.
                return match (mv.did, mv.text.as_deref()) {
                    (Some(did), _) => n.answer(me, did, now).map_err(|_| Code::GameNotYourTurn),
                    (None, Some(text)) => n.say(me, text, now).map_err(|r| match r {
                        super::never::Refusal::Unreadable => Code::GameIllegal,
                        _ => Code::GameNotYourTurn,
                    }),
                    (None, None) => Err(Code::BadRequest),
                };
            }
            if g.turn() != Some(Player::Owner) {
                return Err(Code::GameNotYourTurn);
            }
            match &mut g.board {
                Board::Tavla(t) => match (mv.from, mv.to, &mv.path, &mv.text) {
                    (Some(from), Some(to), _, _) => t.hop(from, to).map_err(|_| Code::GameIllegal),
                    (_, _, Some(path), _) if path.len() >= 2 => path.windows(2).try_for_each(|w| t.hop(w[0], w[1]).map_err(|_| Code::GameIllegal)),
                    (_, _, _, Some(text)) => t.play(text).map(|_| ()).map_err(|_| Code::GameIllegal),
                    _ => Err(Code::BadRequest),
                },
                Board::Go(_) => {
                    let text = mv.text.clone().ok_or(Code::BadRequest)?;
                    g.play(&text).map_err(|_| Code::GameIllegal)?;
                    g.moved(Player::Owner);
                    Ok(())
                }
                Board::Chess(_) | Board::Dama(_) => {
                    let text = match (&mv.text, mv.from, mv.to, &mv.path) {
                        (Some(t), _, _, _) => t.clone(),
                        (_, _, _, Some(path)) if g.kind == GameKind::Dama => path.iter().map(|s| super::chess::name(*s)).collect::<Vec<_>>().join("-"),
                        (_, Some(from), Some(to), _) => format!("{}{}{}", super::chess::name(from), super::chess::name(to), mv.promo.as_deref().unwrap_or("")),
                        _ => return Err(Code::BadRequest),
                    };
                    g.play(&text).map_err(|_| Code::GameIllegal)?;
                    g.moved(Player::Owner);
                    Ok(())
                }
                _ => {
                    let (aim, more) = mv.aim.ok_or(Code::BadRequest)?.split();
                    let landed = g.shoot(aim, more, mv.text.as_deref()).map_err(|_| Code::BadRequest)?;
                    drank = matches!(&landed, super::skill::Landed::Pong(t) if t.landing.hit());
                    g.stamp(now_ms());
                    Ok(())
                }
            }
        })?;
        if drank {
            self.with_stage(world, |st, out| st.life_shot(now_ms(), out));
            self.note("game_cup", &[("world", Field::Num(world))]);
        }
        Ok(self.game_pane(world))
    }

    pub fn game_roll(self: &Arc<Self>, world: i64) -> Result<GamePane, Code> {
        self.game_alter(world, |g, _| {
            if g.status == GameStatus::Paused {
                return Err(Code::GamePaused);
            }
            if g.turn() != Some(Player::Owner) || !g.needs_roll() {
                return Err(Code::GameNotYourTurn);
            }
            roll_for(g);
            Ok(())
        })?;
        Ok(self.game_pane(world))
    }

    pub fn game_undo(self: &Arc<Self>, world: i64) -> Result<GamePane, Code> {
        self.game_alter(world, |g, _| {
            if g.turn() != Some(Player::Owner) {
                return Err(Code::GameNotYourTurn);
            }
            if let Board::Tavla(t) = &mut g.board {
                t.undo();
            }
            Ok(())
        })?;
        Ok(self.game_pane(world))
    }

    pub fn game_confirm(self: &Arc<Self>, world: i64) -> Result<GamePane, Code> {
        self.game_alter(world, |g, _| {
            if g.status == GameStatus::Paused {
                return Err(Code::GamePaused);
            }
            if g.turn() != Some(Player::Owner) {
                return Err(Code::GameNotYourTurn);
            }
            match &mut g.board {
                Board::Tavla(t) => t.confirm().map(|_| ()).map_err(|_| Code::GameIllegal),
                _ => Err(Code::BadRequest),
            }
        })?;
        Ok(self.game_pane(world))
    }

    pub fn game_pause(self: &Arc<Self>, world: i64, by: PauseBy, need: Option<String>) -> Result<(), Code> {
        self.game_alter(world, |g, _| {
            if g.status != GameStatus::Playing {
                return Err(Code::GamePaused);
            }
            g.status = GameStatus::Paused;
            g.pause = Some(Pause { by, need });
            Ok(())
        })?;
        self.note("game_pause", &[("world", Field::Num(world))]);
        Ok(())
    }

    pub fn game_resume(self: &Arc<Self>, world: i64, by: PauseBy) -> Result<(), Code> {
        self.game_alter(world, |g, _| {
            let Some(pause) = &g.pause else { return Err(Code::GameNone) };
            if pause.by == PauseBy::Need && by != PauseBy::Need {
                return Err(Code::GameNeedPause);
            }
            g.status = GameStatus::Playing;
            g.pause = None;
            g.asks = 0;
            Ok(())
        })?;
        self.note("game_resume", &[("world", Field::Num(world))]);
        Ok(())
    }

    pub fn game_resign(self: &Arc<Self>, world: i64, by: Player) -> Result<(), Code> {
        self.game_alter_as(world, Some(by), |g, now| {
            if g.status == GameStatus::Ready {
                g.discard(now);
            } else {
                g.resign(by, now);
            }
            Ok(())
        })
    }

    pub fn game_draw(self: &Arc<Self>, world: i64, by: Player, verb: DrawVerb) -> Result<(), Code> {
        self.game_alter_as(world, Some(by), |g, now| {
            let done = match verb {
                DrawVerb::Offer => g.offer_draw(by),
                DrawVerb::Accept => g.answer_draw(by, true, now),
                DrawVerb::Decline => g.answer_draw(by, false, now),
            };
            if !done {
                return Err(Code::GameDraw);
            }
            Ok(())
        })?;
        if by == Player::Owner && verb == DrawVerb::Offer {
            lock(&self.games.waking).insert(world);
            self.game_next(world);
        }
        self.note("game_draw", &[("world", Field::Num(world))]);
        Ok(())
    }

    pub fn game_ask_again(self: &Arc<Self>, world: i64) -> Result<GamePane, Code> {
        self.game_alter(world, |g, _| {
            g.asks = 0;
            Ok(())
        })?;
        Ok(self.game_pane(world))
    }

    pub fn game_engram_move(self: &Arc<Self>, world: i64, text: &str) -> Result<Moved, Code> {
        let mut refused = None;
        let played = self.game_alter_as(world, Some(Player::Engram), |g, _| {
            if g.status == GameStatus::Paused {
                return Err(Code::GamePaused);
            }
            if g.turn() != Some(Player::Engram) {
                return Err(Code::GameNotYourTurn);
            }
            match g.play(text) {
                Ok(played) => {
                    g.moved(Player::Engram);
                    g.moved_at = Some(now_ms());
                    g.tries = 0;
                    g.tried = None;
                    g.asks = 0;
                    Ok(Some(played))
                }
                Err(reason) => {
                    g.tries += 1;
                    g.tried = Some(Tried {
                        text: text.chars().take(crate::rules::minigames::MOVE_CHARS).collect(),
                        reason: facts::reason_code(reason),
                    });
                    refused = Some(reason);
                    Ok(None)
                }
            }
        })?;
        Ok(match (played, refused) {
            (Some(p), _) => Moved::Played(p),
            (None, Some(r)) => Moved::Refused(r),
            (None, None) => Moved::Refused(GameWords::Unreadable),
        })
    }

    /// The engram's statement (`say`) and/or answer (`did`) in Never have I ever, from its turn `job`. An answer is
    /// taken only once one of the memory tools ran in that turn after the statement was written (for its own statement,
    /// anywhere in the turn). A shot it answers it has drunk makes it drunk.
    pub fn game_engram_never(self: &Arc<Self>, world: i64, job: &str, say: Option<&str>, did: Option<bool>) -> Result<NeverDone, Code> {
        let engram_side = |g: &Game| g.color_of(Player::Engram);
        let done = self.game_alter_as(world, Some(Player::Engram), |g, now| {
            if g.status == GameStatus::Paused {
                return Err(Code::GamePaused);
            }
            let me = engram_side(g);
            let Board::Never(n) = &mut g.board else {
                return Ok(NeverDone::Refused(GameWords::NeverOnlyHere));
            };
            let mut written = None;
            if let Some(text) = say {
                if let Err(r) = n.say(me, text, now) {
                    return Ok(NeverDone::Refused(never_refusal(r)));
                }
                written = n.rounds.last().map(|r| r.text.clone());
            }
            let mut unanswered = None;
            let mut taken = None;
            if let Some(did) = did {
                let since = n.open().filter(|_| n.owes(me)).map(|r| if r.by == me { 0 } else { r.at });
                match since {
                    None => unanswered = Some(GameWords::NeverNothingToAnswer),
                    Some(since) if !searched(&self.db(), job, since) => unanswered = Some(GameWords::NeverSearchFirst),
                    Some(_) => match n.answer(me, did, now) {
                        Ok(()) => taken = Some(did),
                        Err(r) => unanswered = Some(never_refusal(r)),
                    },
                }
                if written.is_none() && taken.is_none() {
                    return Ok(NeverDone::Refused(unanswered.unwrap_or(GameWords::NeverNothingToAnswer)));
                }
            }
            g.moved_at = Some(now);
            g.tries = 0;
            g.tried = None;
            g.asks = 0;
            Ok(NeverDone::Done {
                written,
                did: taken,
                unanswered,
            })
        })?;
        if matches!(done, NeverDone::Done { did: Some(true), .. }) {
            self.with_stage(world, |st, out| st.life_shot(now_ms(), out));
            self.note("game_shot", &[("world", Field::Num(world))]);
        }
        Ok(done)
    }

    pub fn game_engram_shoot(self: &Arc<Self>, world: i64, aim: super::skill::Aim, mut more: super::skill::More, target: Option<&str>) -> Result<Moved, Code> {
        let lang = self.lang_of_world(world);
        // The engram's own hand: at beer pong, what it has drunk widens its throw (pong.rs `drunk_spread`).
        more.drunk = self.with_stage(world, |st, _| st.drunk_level(now_ms()));
        // And what it has played before steadies it (pong.rs `practice`).
        more.practice = self.game_pong_practice(world).unwrap_or(0);
        self.game_alter_as(world, Some(Player::Engram), |g, _| {
            if g.status == GameStatus::Paused {
                return Err(Code::GamePaused);
            }
            if g.turn() != Some(Player::Engram) {
                return Err(Code::GameNotYourTurn);
            }
            if !g.kind.skill() {
                return Ok(Moved::Refused(GameWords::BadAim));
            }
            match g.shoot(aim, more, target) {
                Ok(_) => {
                    g.stamp(now_ms());
                    g.moved_at = Some(now_ms());
                    g.tries = 0;
                    g.tried = None;
                    g.asks = 0;
                    Ok(Moved::Played(super::skillfacts::shot_text(g, lang)))
                }
                Err(reason) => Ok(Moved::Refused(reason)),
            }
        })
    }

    /// The engram's beer pong practice for the live game: the games of it finished before.
    fn game_pong_practice(&self, world: i64) -> Option<u32> {
        let db = self.db();
        let game = store::current(&db, world).ok().flatten().filter(|g| matches!(g.board, Board::Pong(_)))?;
        Some(super::pong::practice(&db, world, game.id))
    }

    pub fn game_level(self: &Arc<Self>, world: i64, level: Level, lang: Lang) -> Result<String, String> {
        let words = |w: GameWords, l: Level| fill(lang.pick(game_words(w)), &[("level", lang.pick(game_words(l.name())))]);
        let set = self.game_alter_as(world, Some(Player::Engram), |g, _| {
            if !super::level::leveled(g.kind) {
                return Ok(Err(lang.pick(game_words(GameWords::LevelNotHere)).to_string()));
            }
            Ok(match g.set_level(level, LevelFrom::Engram) {
                Ok(()) => Ok(words(GameWords::LevelSaved, level)),
                Err(now) => Err(words(GameWords::LevelAlready, now)),
            })
        });
        match set {
            Ok(out) => {
                if out.is_ok() {
                    self.note("game_level", &[("world", Field::Num(world)), ("level", Field::Word(level.as_str()))]);
                    self.life_go_level_refresh(world);
                }
                out
            }
            Err(code) => Err(lang.pick(game_words(super::tool::code_words(code))).to_string()),
        }
    }

    pub fn game_offer(
        self: &Arc<Self>,
        world: i64,
        kind: GameKind,
        conversation: Option<i64>,
        options: GameOptions,
        level: Option<Level>,
    ) -> Result<(), GameWords> {
        let options = options.check(kind)?;
        let guard = self.game_guard(world);
        let held = lock(&guard);
        let db = self.db();
        if store::live(&db, world).ok().flatten().is_some() {
            return Err(GameWords::Going);
        }
        if store::offer(&db, world).ok().flatten().is_some() {
            return Err(GameWords::OfferOpen);
        }
        drop(db);
        let color = self.game_color(world, kind, None);
        let mut offer = Game::fresh(kind, color, Player::Engram, now_ms());
        offer.status = GameStatus::Offered;
        offer.configure(options);
        offer.world = world;
        offer.conversation = conversation;
        offer.with = self.speaker_in(conversation);
        if let Some(l) = level {
            let _ = offer.set_level(l, LevelFrom::Engram);
        }
        store::insert(&self.db(), &mut offer).map_err(|_| GameWords::BadInput)?;
        drop(held);
        self.note("game_offered", &[("world", Field::Num(world)), ("kind", Field::Word(kind.as_str()))]);
        self.game_emit(world);
        Ok(())
    }

    pub fn game_facts(self: &Arc<Self>, world: i64, resumed: bool) -> Option<String> {
        let game = store::current(&self.db(), world)
            .ok()
            .flatten()
            .filter(|g| g.status != GameStatus::Ready || g.turn() == Some(Player::Engram))?;
        let (person, lang) = self.game_named(&game);
        let score = self.game_score(world, game.kind);
        let mut text = facts::turn_text(&game, &score, &Named { person: &person, lang });
        if matches!(game.board, Board::Pong(_)) {
            let level = self.with_stage(world, |st, _| st.drunk_level(now_ms()));
            let practice = self.game_pong_practice(world).unwrap_or(0);
            text = format!("{text}\n{}", super::pong::view::hand_line(practice, lang));
            if let Some(line) = super::pong::view::drunk_line(level, lang) {
                text = format!("{text}\n{line}");
            }
        }
        if !game.level_done && super::level::leveled(game.kind) && game.turn() == Some(Player::Engram) {
            let started = fill(
                lang.pick(game_words(GameWords::Started)),
                &[("person", &person), ("game", facts::game_name(&game, lang))],
            );
            return Some(format!("{started}\n{text}"));
        }
        if resumed && game.status == GameStatus::Playing && game.draw.is_none() {
            let back = lang.pick(game_words(GameWords::Resumed));
            return Some(format!("{back}\n{text}"));
        }
        Some(text)
    }

    pub fn game_note(&self, world: i64, live_too: bool) -> Vec<String> {
        let (untold, current) = {
            let db = self.db();
            let untold = store::untold(&db, world, TOLD_RESULTS).unwrap_or_default();
            let _ = store::mark_told(&db, &untold);
            let current = if live_too {
                [store::live(&db, world).ok().flatten(), store::offer(&db, world).ok().flatten()]
            } else {
                [None, None]
            };
            (untold, current)
        };
        untold
            .iter()
            .chain(current.iter().flatten())
            .map(|g| {
                let (person, lang) = self.game_named(g);
                facts::note_line(g, &Named { person: &person, lang })
            })
            .collect()
    }

    fn game_over(self: &Arc<Self>, game: &Game) {
        let (person, lang) = self.game_named(game);
        let n = Named { person: &person, lang };
        let words = |l: Lang| facts::note_line(game, &Named { person: &person, lang: l });
        let input = json!({ "game": game.kind.as_str(), "with": person });
        let mut result = json!({ "tr": words(Lang::Tr), "en": words(Lang::En), "outcome": game.outcome, "moves": game.ply(), "level": game.level, "level_from": game.level_from });
        if let Board::Never(nv) = &game.board {
            let me = game.color_of(Player::Owner);
            result["shots"] = json!({ "owner": nv.shots(me), "engram": nv.shots(me.other()), "statements": nv.rounds.len() });
        }
        if let Board::Pong(p) = &game.board {
            let (owner, engram) = (game.index_of(Player::Owner), game.index_of(Player::Engram));
            result["cups"] = json!({
                "owner_left": p.racks[owner].cups.len(),
                "engram_left": p.racks[engram].cups.len(),
                "engram_drank": p.hits_by(owner),
                "owner_hits": p.hits_by(owner),
                "engram_hits": p.hits_by(engram),
                "throws": p.throws.len(),
                "overtime": p.overtime,
            });
        }
        let started = game.created_at;
        let ended = game.ended_at.unwrap_or_else(now_ms);
        let db = self.db();
        let logged = db.execute(
            "INSERT INTO activity_log (world_id, job_id, call_id, kind, name, item, actor, source, input, result, status, forced, started_at, ended_at)
             VALUES (?1, NULL, NULL, 'leisure', ?2, NULL, 'agent', ?3, ?4, ?5, 'done', 0, ?6, ?7)",
            params![
                game.world,
                format!("{}_{}", super::TOOL, game.kind.as_str()),
                crate::protocol::JobKind::Game.as_str(),
                crate::db::pack(&input.to_string()),
                crate::db::pack(&result.to_string()),
                started,
                ended,
            ],
        );
        if logged.is_ok() {
            let id = db.last_insert_rowid();
            let _ = crate::activity::index(
                &db,
                id,
                &format!("{} {}", super::TOOL, facts::game_name(game, lang)),
                &input.to_string(),
                &facts::note_line(game, &n),
            );
        }
        drop(db);
        if game.kind == GameKind::Go {
            self.life_go_level_refresh(game.world);
        }
        self.note("game_over", &[("world", Field::Num(game.world)), ("kind", Field::Word(game.kind.as_str()))]);
    }

    pub fn games_tick(self: &Arc<Self>) {
        let worlds = live_worlds(&self.db()).unwrap_or_default();
        for world in worlds {
            self.game_need_check(world);
            self.game_stage(world);
            self.game_next(world);
        }
        let staged: Vec<i64> = lock(&self.games.staged).iter().copied().collect();
        for world in staged {
            self.game_stage(world);
        }
    }

    pub fn game_stage(self: &Arc<Self>, world: i64) {
        if !self.is_open(world) || !self.has_stage(world) {
            return;
        }
        let current = store::live(&self.db(), world).ok().flatten();
        let live = match current {
            Some(g) => Some(g),
            None => finishing(&self.db(), world, now_ms()),
        };
        let want = live
            .as_ref()
            .filter(|g| !g.kind.skill() || crate::life::skill_staged(g.kind.as_str()))
            .map(facts::board_view);
        let seated = live.as_ref().is_some_and(|g| g.pause.is_none());
        if want.is_some() {
            lock(&self.games.staged).insert(world);
        } else if !lock(&self.games.staged).remove(&world) {
            return;
        }
        let hold = self.holding(world);
        let (holder, _) = self.holder_of(world);
        self.with_stage(world, |st, out| st.board_sync(want, seated, now_ms(), holder.as_deref(), hold, out));
    }

    fn game_need_check(self: &Arc<Self>, world: i64) {
        let Ok(Some(game)) = store::live(&self.db(), world) else { return };
        if !self.is_open(world) {
            return;
        }
        let now = now_ms();
        let (values, below) = self.with_stage(world, |st, _| (st.life_values(now), st.life.settings.forced_below));
        let urgent = (below > 0).then(|| crate::needs::lowest_below(&values, below as f64)).flatten();
        match (game.status, &game.pause) {
            (GameStatus::Playing, _) => {
                if let Some(need) = urgent {
                    let key = crate::needs::KEYS[need].to_string();
                    lock(&self.games.waking).insert(world);
                    if self.game_pause(world, PauseBy::Need, Some(key)).is_err() {
                        lock(&self.games.waking).remove(&world);
                    }
                }
            }
            (GameStatus::Paused, Some(Pause { by: PauseBy::Need, need })) => {
                let restored = need
                    .as_deref()
                    .and_then(crate::needs::index)
                    .is_none_or(|i| values[i] >= self.rules.label_mid as f64);
                if urgent.is_none() && restored {
                    lock(&self.games.waking).insert(world);
                    if self.game_resume(world, PauseBy::Need).is_err() {
                        lock(&self.games.waking).remove(&world);
                    }
                }
            }
            _ => {}
        }
    }

    pub fn game_next(self: &Arc<Self>, world: i64) {
        if lock(&self.games.ending).contains_key(&world) {
            self.game_spawn(world);
            return;
        }
        let Ok(Some(game)) = store::current(&self.db(), world) else { return };
        if game.status == GameStatus::Playing && game.turn() == Some(Player::Engram) && game.needs_roll() {
            let _ = self.game_alter(world, |g, _| {
                if g.turn() == Some(Player::Engram) && g.needs_roll() {
                    roll_for(g);
                }
                Ok(())
            });
            return;
        }
        let engram_turn = matches!(game.status, GameStatus::Playing | GameStatus::Ready) && game.turn() == Some(Player::Engram) && game.asks < TURN_ASKS;
        let waking = lock(&self.games.waking).contains(&world);
        if engram_turn && !waking && self.game_held(world, &game) {
            return;
        }
        if engram_turn || waking {
            self.game_spawn(world);
        }
    }

    /// Whether the engram's turn waits a moment yet: a beer pong turn straight after the owner's throw starts once the
    /// owner's ball has had time to land and be seen (`pong_engram_wait_ms`); this sets one wake for then.
    fn game_held(self: &Arc<Self>, world: i64, game: &Game) -> bool {
        let Some(at) = game.wake_at(self.rules.pong_engram_wait_ms) else {
            return false;
        };
        let left = at - now_ms();
        if left <= 0 {
            return false;
        }
        if lock(&self.games.held).insert(world) {
            let app = Arc::clone(self);
            crate::app::spawn_off(async move {
                let slept = app.rest_for(Duration::from_millis(left as u64)).await;
                lock(&app.games.held).remove(&world);
                if slept {
                    app.game_next(world);
                }
            });
        }
        true
    }

    fn game_spawn(self: &Arc<Self>, world: i64) {
        if !self.is_open(world) {
            // A closed world takes no turns. An end turn is dropped rather than kept for later: the result stays untold,
            // so the engram hears it in its next turn once the world is open again (`game_note`), not as a stale comment.
            lock(&self.games.ending).remove(&world);
            return;
        }
        {
            let mut thinking = lock(&self.games.thinking);
            if thinking.contains_key(&world) {
                return;
            }
            thinking.insert(world, String::new());
        }
        let ended = lock(&self.games.ending).remove(&world);
        let woke = ended.is_none() && lock(&self.games.waking).remove(&world);
        self.game_emit(world);
        let app = Arc::clone(self);
        crate::app::spawn_off(async move {
            match ended {
                Some(id) => app.game_turn_end(world, id).await,
                None => app.game_turn(world, woke).await,
            }
        });
    }

    async fn game_turn_end(self: Arc<Self>, world: i64, id: i64) {
        let found = store::by_id(&self.db(), world, id).ok().flatten();
        if let Some(mut game) = found.filter(|g| g.status == GameStatus::Over) {
            let (person, lang) = self.game_named(&game);
            let score = self.game_score(world, game.kind);
            let facts = facts::turn_text(&game, &score, &Named { person: &person, lang });
            game.told = true;
            let _ = store::save(&self.db(), &game);
            let messages = self.game_messages(world, game.conversation, &facts);
            self.note("game_turn_end", &[("world", Field::Num(world)), ("game", Field::Num(game.id))]);
            let asked = self.ask_blackshard(world, JobKind::Game, game.conversation, messages, false).await;
            if let Some(asked) = &asked {
                if let crate::blackshard::Streamed::Done { text, .. } = &asked.streamed {
                    let text = crate::wake::spoken(text);
                    if let Some(conversation) = game.conversation.filter(|_| !text.is_empty()) {
                        self.game_say(world, conversation, &text, &asked.job);
                    }
                }
            }
        }
        lock(&self.games.thinking).remove(&world);
        self.game_emit(world);
        self.game_next(world);
    }

    fn game_messages(&self, world: i64, conversation: Option<i64>, facts: &str) -> Vec<Value> {
        let lang = self.lang_of_world(world);
        let earlier = match conversation {
            Some(c) => {
                let all = crate::store::messages(&self.db(), c).unwrap_or_default();
                let from = all.len().saturating_sub(CONTEXT_MESSAGES);
                all[from..].to_vec()
            }
            None => Vec::new(),
        };
        let asked = MessageView {
            message_id: 0,
            conversation_id: conversation.unwrap_or(0),
            seq: i64::MAX,
            role: Role::Person,
            text: facts.to_string(),
            status: MessageStatus::Done,
            created_at: now_ms(),
            attachments: Vec::new(),
            files: Vec::new(),
            error: None,
            job_id: None,
            origin: None,
            usage: None,
            took_ms: None,
            origin_title: None,
            collective: None,
            robots: None,
        };
        crate::request::messages(
            &earlier,
            None,
            &Sent {
                message: &asked,
                attachments: Vec::new(),
            },
            lang,
        )
    }

    async fn game_turn(self: Arc<Self>, world: i64, woke: bool) {
        let before = store::current(&self.db(), world).ok().flatten();
        let Some(game) = before else {
            lock(&self.games.thinking).remove(&world);
            self.game_emit(world);
            return;
        };
        let ply = game.ply();
        let facts = self.game_facts(world, woke).unwrap_or_default();
        let messages = self.game_messages(world, game.conversation, &facts);
        self.note("game_turn", &[("world", Field::Num(world)), ("game", Field::Num(game.id))]);
        let asked = self.ask_blackshard(world, JobKind::Game, game.conversation, messages, false).await;
        if let Some(asked) = &asked {
            if let crate::blackshard::Streamed::Done { text, .. } = &asked.streamed {
                let text = crate::wake::spoken(text);
                if let Some(conversation) = game.conversation.filter(|_| !text.is_empty()) {
                    self.game_say(world, conversation, &text, &asked.job);
                }
            }
        }
        lock(&self.games.thinking).remove(&world);
        let guard = self.game_guard(world);
        let held = lock(&guard);
        let found = store::current(&self.db(), world);
        if let Ok(Some(mut now)) = found {
            let mut changed = false;
            if now.id == game.id && now.ply() == ply && matches!(now.status, GameStatus::Playing | GameStatus::Ready) && now.turn() == Some(Player::Engram) {
                now.asks += 1;
                changed = true;
            }
            if now.id == game.id && !now.level_done && super::level::leveled(now.kind) {
                now.level_done = true;
                if now.level.is_none() {
                    if let Some(l) = super::level::earlier(&self.db(), world, now.kind, now.id).ok().flatten() {
                        let _ = now.set_level(l, LevelFrom::Earlier);
                    }
                }
                changed = true;
            }
            if changed {
                let _ = store::save(&self.db(), &now);
            }
        }
        drop(held);
        self.game_emit(world);
        self.game_next(world);
    }

    fn game_say(self: &Arc<Self>, world: i64, conversation: i64, text: &str, job: &str) {
        let views = {
            let db = self.db();
            let Ok(message) = crate::store::add_message(&db, conversation, Role::Agent, text, MessageStatus::Done, Some(job)) else {
                return;
            };
            let _ = db.execute("UPDATE messages SET origin = ?2 WHERE id = ?1", params![message, ORIGIN]);
            (
                crate::store::conversation(&db, conversation).ok().flatten().map(|(_, v)| v),
                crate::store::message(&db, message).ok().flatten(),
            )
        };
        if let Some(view) = views.0 {
            self.emit(world, ServerEvent::Conversation(view));
        }
        if let Some(view) = views.1 {
            self.emit(world, ServerEvent::Message(view));
        }
        self.after_turn(conversation);
    }
}

fn finishing(conn: &Connection, world: i64, now: i64) -> Option<Game> {
    store::latest(conn, world).ok().flatten().filter(|g| {
        g.status == GameStatus::Over
            && crate::life::skill_staged(g.kind.as_str())
            && g.board.busy_until().is_some_and(|b| now < b + crate::rules::minigames::STAGE_LINGER_MS)
    })
}

fn roll_for(g: &mut Game) {
    if let Board::Tavla(t) = &mut g.board {
        t.roll(super::tavla::roll());
        t.pass();
    }
}
