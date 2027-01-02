use std::sync::Arc;

use rmcp::model::{CallToolResult, ContentBlock as Content, Tool};
use serde_json::{json, Map, Value};

use super::facts::{self, Named};
use super::level::Level;
use super::play::{Moved, NeverDone};
use super::skill::Aim;
use super::{store, DrawVerb, GameKind, PauseBy, Player, TOOL};
use crate::app::App;
use crate::protocol::{Body, JobKind};
use crate::rules::minigames::{ILLEGAL_BEFORE_LIST, MOVE_CHARS, NEVER_CHARS};
use crate::text::minigames::{game_words, GameWords};
use crate::text::{fill, Code, Lang};

pub const ACTIONS: [&str; 12] = [
    "move", "shoot", "state", "offer", "level", "draw", "pause", "resume", "resign", "say", "reply", "end",
];
pub const DRAW_ANSWERS: [&str; 3] = ["offer", "accept", "decline"];

fn level_text(lang: Lang) -> String {
    let each: Vec<String> = Level::ALL
        .iter()
        .map(|l| format!("{} ({}): {}", l.as_str(), lang.pick(game_words(l.name())), lang.pick(game_words(l.meaning()))))
        .collect();
    format!("{} {}", lang.pick(game_words(GameWords::LevelField)), each.join("; "))
}

/// The game tool's description, its games listed from the game kinds with where each is played (places.rs).
pub fn description(lang: Lang) -> String {
    let games: Vec<String> = GameKind::ALL
        .iter()
        .map(|k| {
            let item = crate::life::STAGED
                .iter()
                .find(|(s, _)| *s == crate::life::staged_for(k.as_str()))
                .map(|(_, i)| *i)
                .unwrap_or_default();
            format!(
                "{} ({}; {})",
                lang.pick(game_words(k.words())),
                k.as_str(),
                crate::places::value_name(item, lang)
            )
        })
        .collect();
    let boards: Vec<String> = GameKind::ALL
        .iter()
        .filter(|k| crate::body::tablet::board_on_tablet(crate::life::staged_for(k.as_str())))
        .map(|k| format!("{} ({})", lang.pick(game_words(k.words())), k.as_str()))
        .collect();
    let outside = lang
        .pick(crate::text::minigames::OUTSIDE)
        .replace("{station}", lang.pick(crate::places::STATION))
        .replace("{boards}", &boards.join(", "));
    format!(
        "{} {} {outside}",
        lang.pick(game_words(GameWords::Description)).replace("{games}", &games.join(", ")),
        lang.pick(crate::text::minigames::NEVER)
    )
}

pub fn tool(lang: Lang) -> Tool {
    let kinds: Vec<&str> = GameKind::ALL.iter().map(|k| k.as_str()).collect();
    let levels: Vec<&str> = Level::ALL.iter().map(|l| l.as_str()).collect();
    let schema = json!({
        "type": "object",
        "properties": {
            "action": { "type": "string", "enum": ACTIONS },
            "move": { "type": "string", "maxLength": MOVE_CHARS },
            "game": { "type": "string", "enum": kinds },
            "options": {
                "type": "object",
                "description": lang.pick(game_words(GameWords::OptionsField)),
                "properties": {
                    "start": { "type": "integer", "enum": crate::rules::minigames::DART_STARTS },
                    "size": { "type": "integer", "enum": crate::rules::minigames::GO_SIZES }
                },
                "additionalProperties": false
            },
            "aim": {
                "type": "object",
                "properties": {
                    "x": { "type": "number" },
                    "y": { "type": "number" },
                    "power": { "type": "number", "minimum": 0, "maximum": 1 },
                    "spin": { "type": "number", "minimum": -1, "maximum": 1 },
                    "top": { "type": "number", "minimum": -1, "maximum": 1 },
                    "cue": { "type": "object", "properties": { "x": { "type": "number" }, "y": { "type": "number" } }, "required": ["x", "y"] },
                    "pocket": { "type": "integer", "minimum": 1, "maximum": 6 }
                },
                "required": ["x", "y", "power"]
            },
            "target": { "type": "string", "maxLength": MOVE_CHARS },
            "answer": { "type": "string", "enum": DRAW_ANSWERS },
            "statement": { "type": "string", "maxLength": NEVER_CHARS, "description": lang.pick(game_words(GameWords::NeverStatementField)) },
            "did": { "type": "boolean", "description": lang.pick(game_words(GameWords::NeverDidField)) },
            "level": { "type": "string", "enum": levels, "description": level_text(lang) }
        },
        "required": ["action"]
    });
    let map: Map<String, Value> = schema.as_object().cloned().unwrap_or_default();
    Tool::new(TOOL, description(lang), Arc::new(map))
}

fn words(lang: Lang, w: GameWords) -> String {
    lang.pick(game_words(w)).to_string()
}

fn refusal(lang: Lang, w: GameWords) -> CallToolResult {
    CallToolResult::error(vec![Content::text(words(lang, w))])
}

/// A Never have I ever refusal, its placeholders filled (the memory tools, the statement's length).
fn never_words(lang: Lang, w: GameWords) -> String {
    fill(&words(lang, w), &[("tools", &super::never::view::tools()), ("chars", &NEVER_CHARS.to_string())])
}

pub(super) fn code_words(code: Code) -> GameWords {
    match code {
        Code::GameNone => GameWords::NoGame,
        Code::GameNotYourTurn => GameWords::NotYourMove,
        Code::GamePaused => GameWords::Paused,
        Code::GameGoing => GameWords::Going,
        Code::GameNeedPause => GameWords::Paused,
        Code::GameDraw => GameWords::NoDraw,
        _ => GameWords::BadInput,
    }
}

impl App {
    pub async fn game_call(self: &Arc<Self>, connection_id: i64, args: &Value, meta: Option<&Value>) -> Result<CallToolResult, Code> {
        let job = self.caller(connection_id, meta).await?;
        let lang = self.lang(connection_id);
        if job.kind == JobKind::Helper || job.embodied == Body::Robot {
            return Err(Code::LiveRobot);
        }
        let world = job.world_id;
        let action = args.get("action").and_then(Value::as_str).unwrap_or("");
        let args = args.clone();
        let conversation = job.conversation_id;
        let action = action.to_string();
        let job = job.id.clone();
        Ok(self.blocking(move |app| app.game_act(world, &job, &action, &args, conversation, lang)).await)
    }

    fn game_never(self: &Arc<Self>, world: i64, job: &str, say: Option<&str>, did: Option<bool>, lang: Lang) -> CallToolResult {
        match self.game_engram_never(world, job, say, did) {
            Ok(NeverDone::Done { written, did, unanswered }) => {
                let mut out = json!({});
                if let Some(text) = written {
                    out["written"] = json!(fill(&words(lang, GameWords::NeverWritten), &[("text", &text)]));
                }
                if let Some(did) = did {
                    let answer = words(lang, if did { GameWords::NeverDidYes } else { GameWords::NeverDidNo });
                    let mut said = fill(&words(lang, GameWords::NeverReplied), &[("answer", &answer)]);
                    if did {
                        said = format!("{said} {}", words(lang, GameWords::NeverDrank));
                    }
                    out["answer"] = json!(said);
                }
                if let Some(why) = unanswered {
                    out["unanswered"] = json!(never_words(lang, why));
                }
                if let Some(facts) = self.game_after_move(world, lang) {
                    out["state"] = json!(facts);
                }
                CallToolResult::structured(out)
            }
            Ok(NeverDone::Refused(why)) => CallToolResult::error(vec![Content::text(never_words(lang, why))]),
            Err(code) => refusal(lang, code_words(code)),
        }
    }

    fn game_act(self: &Arc<Self>, world: i64, job: &str, action: &str, args: &Value, conversation: Option<i64>, lang: Lang) -> CallToolResult {
        let state = |app: &Arc<App>| -> CallToolResult {
            match app.game_facts(world, false) {
                Some(text) => CallToolResult::structured(json!({ "state": text })),
                None => refusal(lang, GameWords::NoGame),
            }
        };
        let level = args.get("level").and_then(Value::as_str).and_then(Level::parse);
        if args.get("level").is_some_and(|v| !v.is_null()) && level.is_none() {
            return refusal(lang, GameWords::BadInput);
        }
        match action {
            "state" => state(self),
            "move" => {
                let Some(text) = args.get("move").and_then(Value::as_str).filter(|t| !t.trim().is_empty()) else {
                    return refusal(lang, GameWords::BadInput);
                };
                let leveled = level.map(|l| self.game_level(world, l, lang));
                match self.game_engram_move(world, text) {
                    Ok(Moved::Played(played)) => {
                        let mut out = json!({ "played": fill(&words(lang, GameWords::Played), &[("move", &played)]) });
                        if let Some(said) = leveled {
                            out["level"] = json!(said.unwrap_or_else(|e| e));
                        }
                        if let Some(facts) = self.game_after_move(world, lang) {
                            out["state"] = json!(facts);
                        }
                        CallToolResult::structured(out)
                    }
                    Ok(Moved::Refused(reason)) => {
                        let mut text = fill(
                            &words(lang, GameWords::Tried),
                            &[("move", text.trim()), ("reason", lang.pick(game_words(reason)))],
                        );
                        let found = store::current(&self.db(), world).ok().flatten();
                        if let Some(game) = found.filter(|g| g.tries >= ILLEGAL_BEFORE_LIST) {
                            let (person, _) = self.game_named(&game);
                            text = format!("{text}\n{}", facts::listed(&game, &Named { person: &person, lang }));
                        }
                        CallToolResult::error(vec![Content::text(text)])
                    }
                    Err(code) => refusal(lang, code_words(code)),
                }
            }
            "shoot" => {
                let num = |k: &str| args.get("aim").and_then(|a| a.get(k)).and_then(Value::as_f64);
                let target = args.get("target").and_then(Value::as_str);
                let (x, y) = match (num("x"), num("y"), target) {
                    (Some(x), Some(y), _) => (x, y),
                    (_, _, Some(_)) => (0.0, 0.0),
                    _ => return refusal(lang, GameWords::BadAim),
                };
                let Some(power) = num("power") else {
                    return refusal(lang, GameWords::BadAim);
                };
                let aim = Aim {
                    x,
                    y,
                    power,
                    spin: num("spin").unwrap_or(0.0),
                };
                let field = |k: &str| args.get("aim").and_then(|a| a.get(k));
                let more = super::skill::More {
                    top: num("top").unwrap_or(0.0),
                    cue: field("cue").and_then(|c| Some((c.get("x")?.as_f64()?, c.get("y")?.as_f64()?))),
                    pocket: field("pocket").and_then(Value::as_u64).and_then(|p| u8::try_from(p).ok()),
                    stroke: None,
                    left: None,
                    drunk: 0,
                    practice: 0,
                };
                match self.game_engram_shoot(world, aim, more, target) {
                    Ok(Moved::Played(shot)) => {
                        let mut out = json!({ "shot": fill(&words(lang, GameWords::Shot), &[("shot", &shot)]) });
                        if let Some(facts) = self.game_after_move(world, lang) {
                            out["state"] = json!(facts);
                        }
                        CallToolResult::structured(out)
                    }
                    Ok(Moved::Refused(reason)) => refusal(lang, reason),
                    Err(code) => refusal(lang, code_words(code)),
                }
            }
            "level" => match level {
                Some(l) => match self.game_level(world, l, lang) {
                    Ok(said) => CallToolResult::structured(json!({ "level": said })),
                    Err(said) => CallToolResult::error(vec![Content::text(said)]),
                },
                None => refusal(lang, GameWords::BadInput),
            },
            "offer" => {
                let Some(kind) = args.get("game").and_then(Value::as_str).and_then(GameKind::parse) else {
                    return refusal(lang, GameWords::BadInput);
                };
                if level.is_some() && !super::level::leveled(kind) {
                    return refusal(lang, GameWords::LevelNotHere);
                }
                let conversation = conversation.or_else(|| crate::wake::own_conversation(&self.db(), world, lang).ok());
                let options = match args.get("options").filter(|v| !v.is_null()) {
                    Some(v) => match serde_json::from_value::<super::GameOptions>(v.clone()) {
                        Ok(o) => o,
                        Err(_) => return refusal(lang, GameWords::BadOptions),
                    },
                    None => super::GameOptions::default(),
                };
                match self.game_offer(world, kind, conversation, options, level) {
                    Ok(()) => {
                        let offered = store::offer(&self.db(), world).ok().flatten();
                        let (person, _) = match &offered {
                            Some(g) => self.game_named(g),
                            None => (self.person_label_in(world, conversation, lang).0, lang),
                        };
                        let name = lang.pick(game_words(kind.words()));
                        CallToolResult::structured(json!({ "offer": fill(&words(lang, GameWords::OfferWaiting), &[("person", &person), ("game", name)]) }))
                    }
                    Err(w) => refusal(lang, w),
                }
            }
            "pause" => match self.game_pause(world, PauseBy::Engram, None) {
                Ok(()) => state(self),
                Err(code) => refusal(lang, code_words(code)),
            },
            "resume" => match self.game_resume(world, PauseBy::Engram) {
                Ok(()) => state(self),
                Err(Code::GameNone) => refusal(lang, GameWords::NotPaused),
                Err(code) => refusal(lang, code_words(code)),
            },
            "say" => {
                let Some(text) = args.get("statement").and_then(Value::as_str).filter(|t| !t.trim().is_empty()) else {
                    return refusal(lang, GameWords::BadInput);
                };
                let did = args.get("did").and_then(Value::as_bool);
                self.game_never(world, job, Some(text), did, lang)
            }
            "reply" => {
                let Some(did) = args.get("did").and_then(Value::as_bool) else {
                    return refusal(lang, GameWords::BadInput);
                };
                self.game_never(world, job, None, Some(did), lang)
            }
            "end"
                if store::current(&self.db(), world)
                    .ok()
                    .flatten()
                    .is_some_and(|g| g.kind != GameKind::NeverHaveIEver) =>
            {
                refusal(lang, GameWords::NeverOnlyHere)
            }
            "resign" | "end" => match self.game_resign(world, Player::Engram).map(|_| store::latest(&self.db(), world).ok().flatten()) {
                Ok(found) => match found {
                    Some(g) => {
                        let (person, _) = self.game_named(&g);
                        CallToolResult::structured(
                            json!({ "over": facts::over_line(&g, g.outcome.as_ref().and_then(|o| o.winner), &Named { person: &person, lang }) }),
                        )
                    }
                    None => refusal(lang, GameWords::NoGame),
                },
                Err(code) => refusal(lang, code_words(code)),
            },
            "draw" => {
                let Some(verb) = args.get("answer").and_then(Value::as_str).and_then(DrawVerb::parse) else {
                    return refusal(lang, GameWords::BadInput);
                };
                match self.game_draw(world, Player::Engram, verb) {
                    Ok(()) => match self.game_after_move(world, lang) {
                        Some(text) => CallToolResult::structured(json!({ "state": text })),
                        None => refusal(lang, GameWords::NoGame),
                    },
                    Err(code) => refusal(lang, code_words(code)),
                }
            }
            _ => refusal(lang, GameWords::BadInput),
        }
    }

    fn game_after_move(self: &Arc<Self>, world: i64, lang: Lang) -> Option<String> {
        if let Some(text) = self.game_facts(world, false) {
            return Some(text);
        }
        // The engram's own move ended the game: the answer is the finished game's facts (that it is over, the last
        // move, the final board or score, who won and how), so it reacts in this same turn and gets no end turn.
        let g = store::latest(&self.db(), world).ok().flatten()?;
        let (person, _) = self.game_named(&g);
        let score = self.game_score(world, g.kind);
        Some(facts::turn_text(&g, &score, &Named { person: &person, lang }))
    }
}
