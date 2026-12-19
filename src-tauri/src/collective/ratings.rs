use collective_protocol::rules::RULES;
use std::sync::Arc;

use collective_protocol::discovery::Prestige;
use collective_protocol::ratings::{Side, Standing, MAX_CALLERS, MAX_SCORE, MIN_SCORE};
use collective_protocol::ErrorCode;
use tauri::{AppHandle, Manager};

use super::talk::{self, Me};
use super::threads::{self, Tracked};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub const BY_OWNER: &str = "owner";
pub const BY_AGENT: &str = "agent";
pub const BY_CLONE: &str = "clone";

pub fn rateable(tracked: &Tracked) -> bool {
    tracked.state == "answered" && tracked.reason.as_deref() != Some("silent")
}

fn not_found() -> AppError {
    AppError::Validation(crate::t!("core.collective.rating.not_found"))
}

async fn send(state: &AppState, data: &UserData, id: &str, score: u8) -> AppResult<()> {
    let me = Me::for_settings(state, data)?;
    let outcome = talk::rate(&me, id, score).await;
    let conn = data.conn()?;
    match outcome {
        Ok(rating) => threads::rating_settled(&conn, id, "sent", Some(rating.until)),
        Err(fail) => match talk::code_of(&fail) {
            Some(ErrorCode::RatingClosed) => {
                threads::rating_settled(&conn, id, "closed", None)?;
                Err(talk::failure(fail))
            }
            Some(
                ErrorCode::SameCreditKey
                | ErrorCode::NotPermitted
                | ErrorCode::UnknownId
                | ErrorCode::Malformed,
            ) => {
                threads::rating_settled(&conn, id, "refused", None)?;
                Err(talk::failure(fail))
            }
            _ => Ok(()),
        },
    }
}

pub async fn give(
    state: &AppState,
    data: &UserData,
    id: &str,
    score: i64,
    by: &str,
) -> AppResult<Tracked> {
    if !(MIN_SCORE as i64..=MAX_SCORE as i64).contains(&score) {
        return Err(AppError::Validation(crate::t!(
            "core.collective.rating.score"
        )));
    }
    let tracked = threads::tracked(&*data.conn()?, id)?.ok_or_else(not_found)?;
    if !rateable(&tracked) {
        return Err(AppError::Validation(crate::t!(
            "core.collective.rating.not_yet"
        )));
    }
    if tracked
        .rating_until
        .is_some_and(|until| crate::commands::now_ms() > until)
    {
        return Err(AppError::Validation(crate::t!(
            "core.collective.rating.closed"
        )));
    }
    threads::set_rating(&*data.conn()?, id, score, by)?;
    send(state, data, id, score as u8).await?;
    threads::tracked(&*data.conn()?, id)?.ok_or_else(not_found)
}

pub async fn flush(state: &AppState, data: &UserData) {
    let Ok(pending) = data.conn().and_then(|c| threads::pending_ratings(&c)) else {
        return;
    };
    for (id, score) in pending {
        if let Ok(score) = u8::try_from(score) {
            let _ = send(state, data, &id, score).await;
        }
    }
}

fn parse(text: &str) -> Option<u8> {
    text.chars()
        .filter_map(|c| c.to_digit(10))
        .find(|d| (RULES.rating_min..=RULES.rating_max).contains(&i64::from(*d)))
        .map(|d| d as u8)
}

async fn judge(
    state: &AppState,
    data: &Arc<UserData>,
    session: &str,
    side: Side,
    asked: &str,
    answered: &str,
) -> Option<u8> {
    let settings = crate::chat::load_settings(data).ok()?;
    let backend = crate::commands::chat::helper_backend(state, data, &settings)
        .await
        .ok()?;
    let name = crate::commands::common::persona_of(state, &data.profile_id)
        .map(|p| p.name)
        .unwrap_or_default();
    let system = match side {
        Side::Caller => crate::t!("ai.collective.rating.caller", name = name),
        Side::Provider => crate::t!("ai.collective.rating.provider", name = name),
    };
    let input = crate::t!(
        "ai.collective.rating.input",
        asked = asked.trim(),
        answered = answered.trim()
    );
    let done = crate::chat::complete(data, &backend, &system, &input).await?;
    super::incoming::count(data, session, done.tokens);
    parse(&done.text)
}

pub fn spawn_judged<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, id: &str, side: Side, by: &'static str) {
    let app = app.clone();
    let data = Arc::clone(data);
    let id = id.to_string();
    let lang = crate::state::lang_of(&app, &data.profile_id);
    tauri::async_runtime::spawn(crate::i18n::scope(lang, async move {
        let Some(state) = app.try_state::<AppState>() else {
            return;
        };
        let Ok(Some(tracked)) = data.conn().and_then(|c| threads::tracked(&c, &id)) else {
            return;
        };
        if !rateable(&tracked) || tracked.rating.is_some() {
            return;
        }
        let Ok((asked, answered)) = data.conn().and_then(|c| threads::exchange(&c, &id)) else {
            return;
        };
        if answered.trim().is_empty() && asked.trim().is_empty() {
            return;
        }
        if let Some(score) =
            judge(&state, &data, &tracked.session_id, side, &asked, &answered).await
        {
            let _ = give(&state, &data, &id, score as i64, by).await;
            emit(&app);
        }
    }));
}

pub fn emit<R: tauri::Runtime>(app: &AppHandle<R>) {
    crate::alerts::emit_all(app, super::incoming::CHANGED_EVENT, ());
}

pub async fn standing(state: &AppState, data: &UserData) -> AppResult<Standing> {
    let me = Me::for_settings(state, data)?;
    talk::standing(&me).await.map_err(talk::failure)
}

pub async fn callers(
    state: &AppState,
    data: &UserData,
    ids: Vec<String>,
) -> AppResult<Vec<(String, Option<Prestige>)>> {
    let me = Me::for_settings(state, data)?;
    let mut out = Vec::with_capacity(ids.len());
    for chunk in ids.chunks(MAX_CALLERS) {
        let got = talk::callers(&me, chunk.to_vec())
            .await
            .map_err(talk::failure)?;
        out.extend(got.callers.into_iter().map(|c| (c.id, c.standing)));
    }
    Ok(out)
}

pub async fn caller(state: &AppState, data: &UserData, id: &str) -> Option<Option<Prestige>> {
    callers(state, data, vec![id.to_string()])
        .await
        .ok()?
        .into_iter()
        .find(|(c, _)| c == id)
        .map(|(_, s)| s)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_judge_answers_with_the_first_digit_from_one_to_five() {
        assert_eq!(parse("4"), Some(4));
        assert_eq!(parse(" Puan: 5\n"), Some(5));
        assert_eq!(parse("0 then 3"), Some(3));
        assert_eq!(parse("none"), None);
    }
}
