use std::sync::Arc;

use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;

use super::{DrawVerb, GameKind, GameMove, GameStart, PauseBy, Player};
use crate::app::App;
use crate::http::{failure, signed_in};
use crate::text::Code;

#[derive(Deserialize)]
struct Discard {
    #[serde(default)]
    game_id: Option<i64>,
}

#[derive(Deserialize)]
struct Answer {
    #[serde(default)]
    conversation_id: Option<i64>,
}

pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/api/game", get(pane).post(start))
        .route("/api/game/move", post(owner_move))
        .route("/api/game/discard", post(discard))
        .route("/api/game/{verb}", post(act))
        .route("/api/game/offers/{id}/{verb}", post(answer))
}

fn world_of(app: &App, headers: &HeaderMap) -> Result<i64, Response> {
    signed_in(app, headers).map(|(_, s)| s.world_id)
}

async fn run<T: serde::Serialize + Send + 'static>(app: Arc<App>, work: impl FnOnce(&Arc<App>) -> Result<T, Code> + Send + 'static) -> Response {
    match app.blocking(work).await {
        Ok(out) => Json(out).into_response(),
        Err(code) => failure(code),
    }
}

async fn played(
    app: Arc<App>,
    world: i64,
    action: String,
    game: Option<GameKind>,
    work: impl FnOnce(&Arc<App>) -> Result<super::GamePane, Code> + Send + 'static,
) -> Response {
    let done = app.blocking(work).await;
    let kind = game.or_else(|| done.as_ref().ok().and_then(|p| p.game.as_ref().map(|g| g.kind)));
    let input = serde_json::json!({ "action": action, "game": kind.map(GameKind::as_str) });
    match app.person_did(world, super::TOOL, &input, done) {
        Ok(out) => Json(out).into_response(),
        Err(code) => failure(code),
    }
}

async fn pane(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let world = match world_of(&app, &headers) {
        Ok(w) => w,
        Err(r) => return r,
    };
    run(app, move |a| Ok(a.game_pane(world))).await
}

async fn start(State(app): State<Arc<App>>, headers: HeaderMap, body: Result<Json<GameStart>, JsonRejection>) -> Response {
    let world = match world_of(&app, &headers) {
        Ok(w) => w,
        Err(r) => return r,
    };
    let Ok(Json(asked)) = body else { return failure(Code::BadRequest) };
    let kind = asked.kind;
    played(app, world, "start".into(), Some(kind), move |a| a.game_start(world, &asked)).await
}

async fn owner_move(State(app): State<Arc<App>>, headers: HeaderMap, body: Result<Json<GameMove>, JsonRejection>) -> Response {
    let world = match world_of(&app, &headers) {
        Ok(w) => w,
        Err(r) => return r,
    };
    let Ok(Json(asked)) = body else { return failure(Code::BadRequest) };
    played(app, world, "move".into(), None, move |a| a.game_owner_move(world, &asked)).await
}

async fn discard(State(app): State<Arc<App>>, headers: HeaderMap, body: Option<Json<Discard>>) -> Response {
    let world = match world_of(&app, &headers) {
        Ok(w) => w,
        Err(r) => return r,
    };
    let only = body.and_then(|Json(d)| d.game_id);
    let kind = crate::minigames::store::current(&app.db(), world).ok().flatten().map(|g| g.kind);
    played(app, world, "discard".into(), kind, move |a| Ok(a.game_discard(world, only))).await
}

async fn act(State(app): State<Arc<App>>, headers: HeaderMap, Path(verb): Path<String>) -> Response {
    let world = match world_of(&app, &headers) {
        Ok(w) => w,
        Err(r) => return r,
    };
    let action = verb.clone();
    played(app, world, action, None, move |a| {
        match verb.as_str() {
            "roll" => return a.game_roll(world),
            "undo" => return a.game_undo(world),
            "confirm" => return a.game_confirm(world),
            "ask" => return a.game_ask_again(world),
            "pause" => a.game_pause(world, PauseBy::Owner, None)?,
            "resume" => a.game_resume(world, PauseBy::Owner)?,
            "resign" => a.game_resign(world, Player::Owner)?,
            "draw" => a.game_draw(world, Player::Owner, DrawVerb::Offer)?,
            "draw-accept" => a.game_draw(world, Player::Owner, DrawVerb::Accept)?,
            "draw-decline" => a.game_draw(world, Player::Owner, DrawVerb::Decline)?,
            _ => return Err(Code::BadRequest),
        }
        Ok(a.game_pane(world))
    })
    .await
}

async fn answer(State(app): State<Arc<App>>, headers: HeaderMap, Path((id, verb)): Path<(i64, String)>, body: Option<Json<Answer>>) -> Response {
    let world = match world_of(&app, &headers) {
        Ok(w) => w,
        Err(r) => return r,
    };
    let accept = match verb.as_str() {
        "accept" => true,
        "decline" => false,
        _ => return failure(Code::BadRequest),
    };
    let conversation = body.and_then(|Json(a)| a.conversation_id);
    played(app, world, format!("offer_{verb}"), None, move |a| {
        a.game_answer(world, id, accept, conversation)
    })
    .await
}
