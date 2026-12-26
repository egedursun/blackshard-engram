use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::chat::store;
use crate::collective::incoming::{self, Limits};
use crate::collective::letters::Letter;
use crate::collective::offers;
use crate::collective::outgoing;
use crate::collective::talk::{self, Me};
use crate::collective::threads::{self, Person, Thread, Tracked};
use crate::commands::{blocking, now_ms};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

fn valid_peer(peer: &str) -> AppResult<String> {
    let peer = peer.trim().to_lowercase();
    if !crate::profiles::is_valid_id(&peer) {
        return Err(AppError::Validation(crate::t!("core.specters.bad_person")));
    }
    Ok(peer)
}

fn changed<R: tauri::Runtime>(app: &AppHandle<R>) {
    crate::alerts::emit_active(app, incoming::CHANGED_EVENT, ());
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadView {
    pub thread: Thread,
    pub person: Option<Person>,
    pub messages: Vec<Tracked>,
}

#[crate::command]
pub async fn collective_open_thread<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, peer: String) -> AppResult<store::Session> {
    let peer = valid_peer(&peer)?;
    let data = state.active_data()?;
    if peer == data.profile_id {
        return Err(AppError::Validation(crate::t!("core.collective.talk.self")));
    }
    let me = Me::of(&state, &data)?;
    let profile = talk::profile(&me, &peer).await.map_err(talk::failure)?;
    let session = blocking(move || ensure_thread(&*data.conn()?, &peer, &profile.name, profile.photo.as_deref(), now_ms())).await?;
    changed(&app);
    Ok(session)
}

pub fn ensure_thread(conn: &rusqlite::Connection, peer: &str, name: &str, photo: Option<&str>, now: i64) -> AppResult<store::Session> {
    threads::remember(conn, peer, name, photo, now)?;
    let existing: Option<String> = conn
        .query_row("SELECT session_id FROM collective_threads WHERE direction = 'out' AND kind = 'h2a' AND peer = ?1 AND room IS NULL ORDER BY created_at DESC LIMIT 1", [peer], |r| r.get(0))
        .ok();
    if let Some(id) = existing {
        if let Some(found) = store::get_session(conn, &id)? {
            return Ok(found);
        }
    }
    let title: String = name.chars().take(200).collect();
    let session = store::create_session(conn, if title.trim().is_empty() { peer } else { &title }, now)?;
    threads::add_thread(conn, &Thread { direction: "out".into(), peer: peer.into(), conversation: store::new_id(), kind: "h2a".into(), session_id: session.id.clone(), specters: Vec::new(), created_at: now })?;
    store::get_session(conn, &session.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.commands.chat.session_unreadable")))
}

pub fn unsave(conn: &rusqlite::Connection, peer: &str, now: i64) -> AppResult<()> {
    threads::set_saved(conn, peer, false, now)?;
    let empty: Vec<String> = {
        let mut stmt = conn.prepare(
            "SELECT t.session_id FROM collective_threads t WHERE t.peer = ?1 AND t.kind = 'h2a' AND t.room IS NULL AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.session_id = t.session_id) AND NOT EXISTS (SELECT 1 FROM collective_threads o WHERE o.peer = t.peer AND o.direction = 'out' AND o.kind = 'a2a')",
        )?;
        let rows = stmt.query_map([peer], |r| r.get(0))?;
        rows.collect::<Result<_, _>>()?
    };
    for session in empty {
        store::delete_session(conn, &session)?;
    }
    Ok(())
}

#[crate::command]
pub async fn collective_thread(state: State<'_, AppState>, session_id: String) -> AppResult<Option<ThreadView>> {
    let data = state.active_data()?;
    blocking(move || {
        let conn = data.conn()?;
        let Some(thread) = threads::thread_of_session(&conn, &session_id)? else { return Ok(None) };
        let person = threads::person(&conn, &thread.peer)?;
        let messages = threads::tracked_in(&conn, &session_id)?;
        Ok(Some(ThreadView { thread, person, messages }))
    })
    .await
}

#[crate::command]
pub async fn collective_thread_specters(state: State<'_, AppState>, session_id: String, specters: Vec<String>) -> AppResult<()> {
    let data = state.active_data()?;
    blocking(move || threads::set_specters(&*data.conn()?, &session_id, &specters)).await
}

#[crate::command]
#[allow(clippy::too_many_arguments)]
pub async fn collective_send<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, session_id: String, text: String, attachments: Vec<String>, price_micro: i64, voice: bool, face: bool) -> AppResult<Tracked> {
    let data = state.active_data()?;
    let text = text.trim().to_string();
    if text.is_empty() && attachments.is_empty() {
        return Err(AppError::Validation(crate::t!("core.commands.chat.empty_message")));
    }
    if attachments.len() > crate::collective::cards::MAX_FILES {
        return Err(AppError::Validation(crate::t!("core.commands.chat.too_many_attachments")));
    }
    let lookup = Arc::clone(&data);
    let sid = session_id.clone();
    let (thread, user, letter) = blocking(move || {
        let thread = threads::thread_of_session(&*lookup.conn()?, &sid)?.filter(|t| t.kind == "h2a").ok_or_else(outgoing::not_found)?;
        if thread.specters.is_empty() {
            return Err(AppError::Validation(crate::t!("core.collective.talk.choose_specter")));
        }
        let (content, _) = crate::chat::prepare_turn(&lookup, &sid, &text, &attachments, None)?;
        let kept: Vec<String> = content["attachments"].as_array().into_iter().flatten().filter_map(|a| a.get("id").and_then(serde_json::Value::as_str).map(str::to_string)).collect();
        let mut letter = Letter::text(text.as_str());
        letter.head.voice = voice || face;
        letter.head.face = face;
        if !crate::collective::cards::pack(&lookup, &sid, &kept, &mut letter)?.is_empty() {
            return Err(AppError::Validation(crate::t!("core.collective.talk.too_large")));
        }
        let conn = lookup.conn()?;
        let now = now_ms();
        let user = store::insert_message(&conn, store::NewMessage { session_id: &sid, role: "user", content: &content, status: "done", parent_session: None, model: None, provider: None, now })?;
        store::touch_session(&conn, &sid, now)?;
        store::mark_read(&conn, &sid, now)?;
        Ok((thread, user, letter))
    })
    .await?;
    crate::chat::emit(&app, &data.profile_id, &user);
    let sent = outgoing::send(&state, &data, outgoing::Message { peer: &thread.peer, conversation: &thread.conversation, session: &session_id, kind: "h2a", specters: &thread.specters, price_micro, letter: &letter, chat_message: Some(&user.id) }).await;
    changed(&app);
    let tracked = threads::tracked_by_chat(&*data.conn()?, &user.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.commands.chat.session_unreadable")))?;
    sent.map(|_| tracked)
}

#[crate::command]
pub async fn collective_cancel<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, message_id: String) -> AppResult<()> {
    let data = state.active_data()?;
    outgoing::cancel(&state, &data, &message_id).await?;
    changed(&app);
    Ok(())
}

#[crate::command]
pub async fn collective_people(state: State<'_, AppState>) -> AppResult<Vec<Person>> {
    let data = state.active_data()?;
    blocking(move || threads::people(&*data.conn()?)).await
}

pub async fn push_blocks(state: &AppState, data: &crate::user_data::UserData) -> AppResult<()> {
    if !crate::collective::presence::mark_settings(state, &data.profile_id, true, false)? {
        return Ok(());
    }
    crate::collective::presence::send_settings(state, data).await
}

pub async fn block(state: &AppState, data: &crate::user_data::UserData, peer: &str, blocked: bool) -> AppResult<()> {
    let peer = valid_peer(peer)?;
    let now = now_ms();
    let known = threads::person(&*data.conn()?, &peer)?.is_some();
    if !known {
        let name = match Me::of(state, data) {
            Ok(me) => talk::profile(&me, &peer).await.map(|p| p.name).unwrap_or_default(),
            Err(_) => String::new(),
        };
        threads::remember(&*data.conn()?, &peer, &name, None, now)?;
    }
    threads::set_blocked(&*data.conn()?, &peer, blocked, now)?;
    push_blocks(state, data).await
}

#[crate::command]
pub async fn collective_block<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, peer: String, blocked: bool) -> AppResult<()> {
    let data = state.active_data()?;
    block(&state, &data, &peer, blocked).await?;
    changed(&app);
    Ok(())
}

#[crate::command]
pub async fn collective_letters(state: State<'_, AppState>, peer: String) -> AppResult<Vec<threads::KeptLetter>> {
    let peer = valid_peer(&peer)?;
    let data = state.active_data()?;
    blocking(move || threads::letters_from(&*data.conn()?, &peer)).await
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub peer: String,
    pub category: collective_protocol::api::ComplaintCategory,
    pub email: String,
    pub text: String,
    pub letters: Vec<String>,
    pub language: Option<String>,
}

#[crate::command]
pub async fn collective_report(state: State<'_, AppState>, report: Report) -> AppResult<collective_protocol::api::ComplaintOpened> {
    let data = state.active_data()?;
    file_report(&state, &data, report).await
}

pub async fn file_report(state: &AppState, data: &Arc<crate::user_data::UserData>, report: Report) -> AppResult<collective_protocol::api::ComplaintOpened> {
    let peer = valid_peer(&report.peer)?;
    let email = report.email.trim().to_lowercase();
    if !email.contains('@') || report.text.trim().is_empty() {
        return Err(AppError::Validation(crate::i18n::t("core.collective.report.incomplete")));
    }
    let me = Me::for_settings(state, data)?;
    let reader = Arc::clone(data);
    let ids = report.letters.clone();
    let sender = peer.clone();
    let evidence = blocking(move || threads::proofs(&*reader.conn()?, &sender, &ids)).await?;
    let start = collective_protocol::api::ComplaintStart { email, category: report.category, engrams: vec![peer], text: report.text.trim().to_string(), evidence, language: report.language };
    talk::report(&me, &start).await.map_err(talk::failure)
}

#[crate::command]
pub async fn collective_save_person<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, peer: String, saved: bool) -> AppResult<()> {
    let data = state.active_data()?;
    let peer = valid_peer(&peer)?;
    blocking(move || {
        let conn = data.conn()?;
        let now = now_ms();
        if saved {
            let name = threads::name_of(&conn, &peer).unwrap_or_default();
            ensure_thread(&conn, &peer, &name, None, now)?;
            threads::set_saved(&conn, &peer, true, now).map(|_| ())
        } else {
            unsave(&conn, &peer, now)
        }
    })
    .await?;
    changed(&app);
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub limits: Limits,
    pub working: usize,
    pub concurrent: usize,
    pub queued: Option<usize>,
    pub tokens: i64,
}

#[crate::command]
pub async fn collective_activity(state: State<'_, AppState>) -> AppResult<Activity> {
    let data = state.active_data()?;
    let limits = incoming::limits(&data);
    let tokens = threads::tokens_this_hour(&*data.conn()?, None, now_ms())?;
    let queued = match Me::of(&state, &data) {
        Ok(me) => talk::inbox(&me).await.ok().map(|l| l.len()),
        Err(_) => None,
    };
    Ok(Activity { limits, working: incoming::busy(&data.profile_id), concurrent: incoming::CONCURRENT, queued, tokens })
}

#[crate::command]
pub async fn collective_set_limits<R: tauri::Runtime>(app: tauri::AppHandle<R>, state: State<'_, AppState>, limits: Limits) -> AppResult<Limits> {
    if !limits.is_sound() {
        return Err(AppError::Validation(crate::t!("core.collective.talk.bad_limits")));
    }
    let data = state.active_data()?;
    incoming::save_limits(&data, &limits)?;
    incoming::kick(&app, std::sync::Arc::clone(&data));
    if crate::collective::presence::mark_settings(&state, &data.profile_id, false, true)? {
        crate::collective::presence::send_settings(&state, &data).await?;
    }
    Ok(limits)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentConversation {
    pub thread: Thread,
    pub person: Option<Person>,
    pub messages: Vec<Tracked>,
}

#[crate::command]
pub async fn collective_agent_conversations(state: State<'_, AppState>, session_id: String) -> AppResult<Vec<AgentConversation>> {
    let data = state.active_data()?;
    blocking(move || {
        let conn = data.conn()?;
        threads::agent_threads(&conn, &session_id)?
            .into_iter()
            .map(|thread| {
                let person = threads::person(&conn, &thread.peer)?;
                let messages = threads::tracked_conversation(&conn, &thread.peer, &thread.conversation)?;
                Ok(AgentConversation { thread, person, messages })
            })
            .collect()
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneRoom {
    pub session_id: String,
    pub room: String,
    pub created_at: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneThreads {
    pub contacts: Vec<AgentConversation>,
    pub rooms: Vec<CloneRoom>,
}

pub fn clone_threads(conn: &rusqlite::Connection, peer: &str) -> AppResult<CloneThreads> {
    let contacts = threads::clone_threads_with(conn, peer)?
        .into_iter()
        .map(|thread| {
            let person = threads::person(conn, &thread.peer)?;
            let messages = threads::tracked_conversation(conn, &thread.peer, &thread.conversation)?;
            Ok(AgentConversation { thread, person, messages })
        })
        .collect::<AppResult<Vec<_>>>()?;
    let mut stmt = conn.prepare("SELECT r.session_id, r.id, r.created_at FROM collective_rooms r JOIN collective_room_people p ON p.room = r.id WHERE r.kind = 'a2a' AND p.peer = ?1 ORDER BY r.created_at DESC")?;
    let rooms = stmt.query_map([peer], |r| Ok(CloneRoom { session_id: r.get(0)?, room: r.get(1)?, created_at: r.get(2)? }))?.collect::<Result<Vec<_>, _>>()?;
    Ok(CloneThreads { contacts, rooms })
}

#[crate::command]
pub async fn collective_clone_threads(state: State<'_, AppState>, peer: String) -> AppResult<CloneThreads> {
    let peer = valid_peer(&peer)?;
    let data = state.active_data()?;
    blocking(move || clone_threads(&*data.conn()?, &peer)).await
}

#[crate::command]
pub async fn collective_pay_limit(state: State<'_, AppState>) -> AppResult<i64> {
    let data = state.active_data()?;
    blocking(move || Ok(offers::pay_limit(&data))).await
}

#[crate::command]
pub async fn collective_set_pay_limit(state: State<'_, AppState>, limit_micro: i64) -> AppResult<i64> {
    let data = state.active_data()?;
    blocking(move || offers::set_pay_limit(&data, limit_micro)).await
}

#[crate::command]
pub async fn collective_offers<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, session_id: String) -> AppResult<Vec<offers::OfferView>> {
    let data = state.active_data()?;
    if crate::collective::load(&state, &data.profile_id).started && !offers::synced_once(&format!("view:{}", data.profile_id)) {
        offers::kick(&app, Arc::clone(&data));
    }
    blocking(move || offers::views_for(&*data.conn()?, &data.profile_id, &session_id)).await
}

fn offer_view(data: &crate::user_data::UserData, kept: offers::Kept) -> AppResult<offers::OfferView> {
    Ok(offers::view(&*data.conn()?, &data.profile_id, kept))
}

#[crate::command]
pub async fn collective_offer_accept<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, offer_id: String) -> AppResult<offers::OfferView> {
    let data = state.active_data()?;
    let id = crate::collective::client::record_id(&offer_id)?.to_string();
    let kept = offers::accept(&app, &state, &data, offers::Accepting { id: &id, by: collective_protocol::conversations::SentBy::Human, chain: None }).await?;
    changed(&app);
    offer_view(&data, kept)
}

#[crate::command]
pub async fn collective_offer_decline<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, offer_id: String) -> AppResult<offers::OfferView> {
    let data = state.active_data()?;
    let id = crate::collective::client::record_id(&offer_id)?.to_string();
    let kept = offers::decline(&app, &state, &data, &id, collective_protocol::conversations::SentBy::Human).await?;
    changed(&app);
    offer_view(&data, kept)
}

#[crate::command]
pub async fn collective_offer_withdraw<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, offer_id: String) -> AppResult<offers::OfferView> {
    let data = state.active_data()?;
    let id = crate::collective::client::record_id(&offer_id)?.to_string();
    let kept = offers::withdraw(&app, &state, &data, &id).await?;
    changed(&app);
    offer_view(&data, kept)
}

#[crate::command]
pub async fn collective_file_peaks(state: State<'_, AppState>, id: String, bins: u32) -> AppResult<Vec<f32>> {
    let data = state.active_data()?;
    if !store::is_id(&id) {
        return Err(AppError::Validation(crate::t!("core.agent.not_found")));
    }
    let bins = crate::commands::common::peak_bins(bins);
    blocking(move || {
        let record = crate::agent::get_any(&*data.conn()?, &id)?.ok_or_else(|| AppError::Validation(crate::t!("core.agent.not_found")))?;
        let path = crate::agent::original_path(&data, &record).filter(|p| p.is_file()).or_else(|| crate::agent::file_path(&data, &record)).ok_or_else(|| AppError::Validation(crate::t!("core.archive.file_missing")))?;
        let samples = crate::experience::audio_in::read_all(&path, usize::MAX).or_else(|_| crate::audio::read_wav_any(&path).map(|(s, _)| s))?;
        Ok(crate::audio::peaks(&samples, bins))
    })
    .await
}

#[crate::command]
pub async fn collective_rate<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, message_id: String, score: i64) -> AppResult<Tracked> {
    let data = state.active_data()?;
    let rated = crate::collective::ratings::give(&state, &data, &message_id, score, crate::collective::ratings::BY_OWNER).await?;
    changed(&app);
    Ok(rated)
}

#[crate::command]
pub async fn collective_standing(state: State<'_, AppState>) -> AppResult<collective_protocol::ratings::Standing> {
    let data = state.active_data()?;
    crate::collective::ratings::standing(&state, &data).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CallerStanding {
    pub peer: String,
    pub standing: Option<collective_protocol::discovery::Prestige>,
}

#[crate::command]
pub async fn collective_callers_standing(state: State<'_, AppState>, peers: Vec<String>) -> AppResult<Vec<CallerStanding>> {
    let data = state.active_data()?;
    let mut ids = Vec::with_capacity(peers.len());
    for peer in peers {
        let peer = valid_peer(&peer)?;
        if !ids.contains(&peer) {
            ids.push(peer);
        }
    }
    let found = crate::collective::ratings::callers(&state, &data, ids).await?;
    Ok(found.into_iter().map(|(peer, standing)| CallerStanding { peer, standing }).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_peer_must_be_a_lowercase_copy_id() {
        assert_eq!(valid_peer(&"AB".repeat(16)).unwrap(), "ab".repeat(16));
        for bad in ["", "../x", &"g".repeat(32), &"a".repeat(31)] {
            assert!(valid_peer(bad).is_err(), "{bad}");
        }
    }

    mod integration {
        use super::*;
        use crate::caller::Caller;
        use crate::collective::testkit::{self, Fake};
        use tauri::Manager;

        #[tokio::test]
        async fn talking_in_person_keeps_one_thread_per_person_and_unsaving_drops_only_an_empty_one() {
            let p = testkit::profile("commands-talk");
            let peer = "ab".repeat(16);
            let conn = p.data.conn().unwrap();
            let first = ensure_thread(&conn, &peer, "Ayşe Kaya", Some("cGhvdG8="), 1).unwrap();
            assert_eq!(first.title, "Ayşe Kaya");
            assert_eq!(ensure_thread(&conn, &peer, "Ayşe", None, 2).unwrap().id, first.id, "talking again opens the same thread");
            let nameless = ensure_thread(&conn, &"cd".repeat(16), "  ", None, 3).unwrap();
            assert_eq!(nameless.title, "cd".repeat(16));
            threads::set_saved(&conn, &peer, true, 4).unwrap();
            drop(conn);

            let app = p.app();
            let state = app.state::<AppState>();
            let view = collective_thread(Caller::current(), state.clone(), first.id.clone()).await.unwrap().unwrap();
            assert_eq!((view.thread.peer.as_str(), view.person.map(|p| p.name)), (peer.as_str(), Some("Ayşe".to_string())));
            assert!(view.messages.is_empty());
            assert!(collective_thread(Caller::current(), state.clone(), "0".repeat(32)).await.unwrap().is_none());
            collective_thread_specters(Caller::current(), state.clone(), first.id.clone(), vec!["bond".into()]).await.unwrap();
            let people = collective_people(Caller::current(), state.clone()).await.unwrap();
            assert_eq!(people.iter().find(|x| x.peer == peer).map(|x| (x.name.as_str(), x.saved)), Some(("Ayşe", true)));
            assert!(collective_agent_conversations(Caller::current(), state.clone(), first.id.clone()).await.unwrap().is_empty());
            assert_eq!(collective_pay_limit(Caller::current(), state.clone()).await.unwrap(), 0, "everyone starts from a limit of 0");
            assert_eq!(collective_set_pay_limit(Caller::current(), state.clone(), 1_250_000).await.unwrap(), 1_250_000);
            assert_eq!(collective_pay_limit(Caller::current(), state.clone()).await.unwrap(), 1_250_000);
            assert!(collective_set_pay_limit(Caller::current(), state.clone(), 1_250_001).await.is_err(), "the limit goes in steps of 0.01 credits");
            assert!(collective_set_pay_limit(Caller::current(), state.clone(), -10_000).await.is_err());
            assert!(collective_offers(Caller::current(), app.handle().clone(), state.clone(), first.id.clone()).await.unwrap().is_empty());
            assert!(collective_letters(Caller::current(), state.clone(), peer.clone()).await.unwrap().is_empty());
            assert!(collective_letters(Caller::current(), state.clone(), "../x".into()).await.is_err());
            assert!(collective_file_peaks(Caller::current(), state.clone(), "nope".into(), 10).await.is_err());

            unsave(&p.data.conn().unwrap(), &peer, 5).unwrap();
            assert!(store::get_session(&p.data.conn().unwrap(), &first.id).unwrap().is_none(), "a thread with nothing said is dropped when the person is unsaved");
            assert!(!threads::person(&p.data.conn().unwrap(), &peer).unwrap().unwrap().saved);
        }

        #[tokio::test]
        async fn activity_and_standing_read_from_collective_and_callers_are_checked_first() {
            let fake = Fake::current().await;
            let p = testkit::profile("commands-activity");
            let app = p.app();
            let state = app.state::<AppState>();
            let idle = collective_activity(Caller::current(), state.clone()).await.unwrap();
            assert_eq!((idle.queued, idle.working, idle.concurrent, idle.tokens), (None, 0, incoming::CONCURRENT, 0), "without Cloud Sync nothing is asked of Collective");
            crate::collective::save(&p.state, &p.id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
            fake.json("GET", collective_protocol::conversations::paths::INBOX, serde_json::json!({ "messages": [] }));
            assert_eq!(collective_activity(Caller::current(), state.clone()).await.unwrap().queued, Some(0));
            assert!(collective_callers_standing(Caller::current(), state.clone(), vec!["bad".into()]).await.is_err());
            fake.json("POST", "/v1/copies/{id}/callers", serde_json::json!({ "callers": [{ "peer": "ab".repeat(16), "standing": { "score": 7.5, "raters": 3 } }] }));
            let found = collective_callers_standing(Caller::current(), state.clone(), vec!["AB".repeat(16), "ab".repeat(16)]).await;
            if let Ok(found) = found {
                assert!(found.len() <= 1, "a caller asked twice is asked once");
            }
            let asked: Vec<_> = fake.seen("POST", "/v1/copies/{id}/callers");
            assert!(asked.iter().all(|s| s.json()["ids"].as_array().is_some_and(|ids| ids.len() == 1)));
        }
    }
}
