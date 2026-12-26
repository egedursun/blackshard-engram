use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::app::{lock, App};
use crate::http::{failure, signed_in};
use crate::log::Field;
use crate::protocol::{QuestionAnswer, QuestionChoice, QuestionItem, QuestionState, QuestionView, ServerEvent};
use crate::store::{self, JobRow};
use crate::text::Code;

pub const ASK: &str = "ask_user";
pub const QUESTIONS: &str = "/v1/questions";

pub fn is_ask(name: &str) -> bool {
    name.rsplit("__").next() == Some(ASK)
}

#[derive(Deserialize)]
struct WireChoice {
    label: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    preview: Option<String>,
}

#[derive(Deserialize)]
struct WireItem {
    question: String,
    #[serde(default)]
    header: Option<String>,
    #[serde(default)]
    options: Vec<WireChoice>,
    #[serde(default, alias = "multiSelect")]
    multi_select: bool,
}

#[derive(Deserialize)]
struct Listed {
    id: String,
    #[serde(default)]
    conversation: Option<String>,
    #[serde(default, rename = "sessionId")]
    session_id: Option<String>,
    #[serde(default)]
    questions: Vec<WireItem>,
}

fn items_of(list: Vec<WireItem>) -> Vec<QuestionItem> {
    list.into_iter()
        .map(|i| QuestionItem {
            question: i.question,
            header: i.header.filter(|h| !h.trim().is_empty()),
            options: i
                .options
                .into_iter()
                .map(|o| QuestionChoice {
                    label: o.label,
                    description: o.description.filter(|d| !d.trim().is_empty()),
                    preview: o.preview.filter(|p| !p.trim().is_empty()),
                })
                .collect(),
            multi_select: i.multi_select,
        })
        .collect()
}

pub fn first_asked(input: &Value) -> Option<String> {
    let first = input.get("questions").and_then(Value::as_array).and_then(|l| l.first()).unwrap_or(input);
    first.get("question").and_then(Value::as_str).map(str::to_string)
}

pub fn pick(page: &Value, conversation: Option<&str>, asked: Option<&str>, known: &dyn Fn(&str) -> bool) -> Option<(String, Vec<QuestionItem>)> {
    let listed: Vec<Listed> = page
        .get("questions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|q| serde_json::from_value(q.clone()).ok())
        .filter(|q: &Listed| !q.questions.is_empty() && !known(&q.id))
        .filter(|q| match (conversation, q.conversation.as_deref().or(q.session_id.as_deref())) {
            (Some(mine), Some(theirs)) => mine == theirs,
            _ => true,
        })
        .collect();
    let at = listed
        .iter()
        .position(|q| asked.is_some_and(|a| q.questions[0].question == a))
        .unwrap_or(listed.len().saturating_sub(1));
    listed.into_iter().nth(at).map(|q| (q.id, items_of(q.questions)))
}

pub fn complete(answer: &QuestionAnswer, items: &[QuestionItem]) -> bool {
    answer.answers.len() == items.len()
        && answer.answers.iter().zip(items).all(|(r, item)| {
            let known = r.choices.iter().all(|c| item.options.iter().any(|o| &o.label == c));
            let said = !r.choices.is_empty() || r.other.as_deref().is_some_and(|o| !o.trim().is_empty());
            known && said && (item.multi_select || r.choices.len() <= 1)
        })
}

#[derive(Clone)]
struct Asked {
    world_id: i64,
    view: QuestionView,
}

#[derive(Default)]
pub struct Asking(Mutex<HashMap<String, Asked>>);

impl Asking {
    pub fn add(&self, world_id: i64, view: QuestionView) -> bool {
        let mut all = lock(&self.0);
        if all.contains_key(&view.question_id) {
            return false;
        }
        all.insert(view.question_id.clone(), Asked { world_id, view });
        true
    }

    pub fn known(&self, id: &str) -> bool {
        lock(&self.0).contains_key(id)
    }

    pub fn get(&self, id: &str) -> Option<(i64, QuestionView)> {
        lock(&self.0).get(id).map(|a| (a.world_id, a.view.clone()))
    }

    pub fn take(&self, id: &str) -> Option<(i64, QuestionView)> {
        lock(&self.0).remove(id).map(|a| (a.world_id, a.view))
    }

    pub fn take_where(&self, keep: impl Fn(&QuestionView) -> bool) -> Vec<(i64, QuestionView)> {
        let mut all = lock(&self.0);
        let gone: Vec<String> = all.iter().filter(|(_, a)| !keep(&a.view)).map(|(k, _)| k.clone()).collect();
        gone.into_iter().filter_map(|k| all.remove(&k)).map(|a| (a.world_id, a.view)).collect()
    }

    pub fn of(&self, world_id: i64) -> Vec<QuestionView> {
        let mut found: Vec<QuestionView> = lock(&self.0).values().filter(|a| a.world_id == world_id).map(|a| a.view.clone()).collect();
        found.sort_by(|a, b| a.asked_at.cmp(&b.asked_at).then_with(|| a.question_id.cmp(&b.question_id)));
        found
    }
}

pub struct Watch {
    pub job: JobRow,
    pub call_id: String,
    pub conversation: Option<String>,
    pub input: Value,
}

impl App {
    async fn listed_questions(&self, base: &str, key: &str) -> Option<Value> {
        let url = format!("{}{QUESTIONS}?limit=50", base.trim_end_matches('/'));
        let response = self
            .http
            .get(url)
            .bearer_auth(key)
            .timeout(Duration::from_millis(self.rules.file_fetch_ms))
            .send()
            .await
            .ok()?;
        if !response.status().is_success() {
            return None;
        }
        crate::blackshard::json_of(response, self.rules.upstream_json_bytes).await
    }

    async fn changed_after(&self, base: &str, key: &str, after: Option<String>, wait: u64) -> Option<Option<String>> {
        let url = format!("{}/v1/events", base.trim_end_matches('/'));
        let mut query = vec![
            ("kinds".to_string(), "resource.changed".to_string()),
            ("limit".to_string(), "50".to_string()),
            ("wait".to_string(), wait.to_string()),
        ];
        if let Some(a) = after {
            query.push(("after".to_string(), a));
        }
        let target = reqwest::Url::parse_with_params(&url, &query).ok()?;
        let response = self
            .http
            .get(target)
            .bearer_auth(key)
            .timeout(Duration::from_secs(wait + 10))
            .send()
            .await
            .ok()?;
        if !response.status().is_success() {
            return None;
        }
        let page: Value = crate::blackshard::json_of(response, self.rules.upstream_json_bytes).await?;
        Some(page.get("next_cursor").and_then(Value::as_str).map(str::to_string))
    }

    pub fn watch_question(self: &Arc<Self>, watch: Watch) {
        let app = Arc::clone(self);
        crate::app::spawn_off(async move {
            let Some((base, key)) = app.reach_world(watch.job.world_id) else { return };
            let conversation_id = store::job_conversation(&app.db(), &watch.job).ok().flatten();
            let asked = first_asked(&watch.input);
            let started = Instant::now();
            let limit = Duration::from_millis(app.rules.progress_watch_ms);
            let mut after = app.changed_after(&base, &key, None, 0).await.flatten();
            while started.elapsed() < limit && app.still_running(&watch.job.id, &watch.call_id) {
                if let Some(page) = app.listed_questions(&base, &key).await {
                    let known = |id: &str| app.asking.known(id);
                    if let Some((id, questions)) = pick(&page, watch.conversation.as_deref(), asked.as_deref(), &known) {
                        let view = QuestionView {
                            question_id: id,
                            job_id: watch.job.id.clone(),
                            call_id: Some(watch.call_id.clone()),
                            conversation_id,
                            state: QuestionState::Waiting,
                            questions,
                            asked_at: crate::db::now_ms(),
                        };
                        if app.still_running(&watch.job.id, &watch.call_id) {
                            app.question_waits(watch.job.world_id, view);
                        }
                        return;
                    }
                }
                match app.changed_after(&base, &key, after.clone(), app.rules.question_wait_s).await {
                    Some(next) => after = next.or(after),
                    None => tokio::time::sleep(Duration::from_millis(app.rules.question_poll_ms)).await,
                }
            }
        });
    }

    fn question_waits(self: &Arc<Self>, world: i64, view: QuestionView) {
        if !self.asking.add(world, view.clone()) {
            return;
        }
        self.note("question_waits", &[("job", Field::Id(&view.job_id))]);
        self.body_asking(world, &view.job_id, view.call_id.as_deref(), true);
        self.emit(world, ServerEvent::Question(view));
    }

    fn question_settled(self: &Arc<Self>, world: i64, mut view: QuestionView, state: QuestionState) {
        view.state = state;
        self.body_asking(world, &view.job_id, view.call_id.as_deref(), false);
        self.emit(world, ServerEvent::Question(view));
    }

    pub fn question_call_ended(self: &Arc<Self>, job_id: &str, call_id: &str, status: &str) {
        let state = if status == "done" { QuestionState::Answered } else { QuestionState::Gone };
        for (world, view) in self.asking.take_where(|v| !(v.job_id == job_id && v.call_id.as_deref() == Some(call_id))) {
            self.question_settled(world, view, state);
        }
    }

    pub fn questions_job_ended(self: &Arc<Self>, job_id: &str) {
        for (world, view) in self.asking.take_where(|v| v.job_id != job_id) {
            self.question_settled(world, view, QuestionState::Gone);
        }
    }

    pub async fn answer_question(self: &Arc<Self>, session: &crate::app::Session, id: &str, answer: &QuestionAnswer) -> Result<(), Code> {
        let Some((world, view)) = self.asking.get(id).filter(|(w, _)| *w == session.world_id) else {
            return Err(Code::QuestionGone);
        };
        if !complete(answer, &view.questions) {
            return Err(Code::BadRequest);
        }
        let asked = session.clone();
        let reach = self.blocking(move |app| app.reach(&asked)).await.ok_or(Code::WorldClosedNoKey)?;
        let url = format!("{}{QUESTIONS}/{}/answer", reach.base_url.trim_end_matches('/'), urlencoding(id));
        let sent = self
            .http
            .post(url)
            .bearer_auth(&reach.key)
            .timeout(Duration::from_millis(self.rules.file_fetch_ms))
            .json(&json!({ "answers": answer.answers }))
            .send()
            .await
            .map_err(|_| Code::Unreachable)?;
        let status = sent.status().as_u16();
        let body = crate::blackshard::json_of(sent, self.rules.upstream_json_bytes).await.unwrap_or(Value::Null);
        let outcome = match status {
            200..=299 => Ok(QuestionState::Answered),
            404 | 409 | 410 => Err(Code::QuestionGone),
            400 | 422 => Err(Code::AnswerRefused),
            _ => Err(crate::controls::refused(status, &body)),
        };
        self.note("question_answer", &[("job", Field::Id(&view.job_id)), ("status", Field::Num(status as i64))]);
        let settled = match outcome {
            Ok(state) => Some(state),
            Err(Code::QuestionGone) => Some(QuestionState::Gone),
            Err(_) => None,
        };
        if let Some(state) = settled {
            if let Some((_, taken)) = self.asking.take(id) {
                self.question_settled(world, taken, state);
            }
        }
        outcome.map(|_| ())
    }
}

fn urlencoding(id: &str) -> String {
    id.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')).collect()
}

pub async fn answer(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, body: Result<Json<QuestionAnswer>, JsonRejection>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let Ok(Json(answer)) = body else { return failure(Code::BadRequest) };
    match app.answer_question(&session, &id, &answer).await {
        Ok(()) => Json(json!({ "answered": true })).into_response(),
        Err(code) => failure(code),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::QuestionReply;

    fn item(multi: bool) -> QuestionItem {
        QuestionItem {
            question: "Çay mı kahve mi?".into(),
            header: None,
            options: vec![
                QuestionChoice {
                    label: "Çay".into(),
                    description: None,
                    preview: None,
                },
                QuestionChoice {
                    label: "Kahve".into(),
                    description: Some("sade".into()),
                    preview: None,
                },
            ],
            multi_select: multi,
        }
    }

    #[test]
    fn the_question_of_this_conversation_is_picked_in_either_spelling_of_the_list() {
        let page = json!({ "questions": [
            { "id": "q-other", "conversation": "work-b", "questions": [{ "question": "Başka?", "options": [] }], "created_at": 1 },
            { "id": "q-old", "sessionId": "work-a", "questions": [{ "question": "Eski?", "options": [{ "label": "A" }], "multiSelect": true }], "createdAt": 2 },
            { "id": "q-mine", "conversation": "work-a", "sessionId": "work-a", "questions": [{ "question": "Çay mı kahve mi?", "header": " ", "options": [{ "label": "Çay", "description": "" }], "multi_select": false }], "created_at": 3 },
            { "id": "q-empty", "conversation": "work-a", "questions": [] }
        ] });
        let none = |_: &str| false;
        let (id, items) = pick(&page, Some("work-a"), Some("Çay mı kahve mi?"), &none).unwrap();
        assert_eq!(id, "q-mine");
        assert_eq!(items[0].header, None);
        assert_eq!(items[0].options[0].description, None);
        let (id, items) = pick(&page, Some("work-a"), Some("Hiç sorulmadı"), &none).unwrap();
        assert_eq!(id, "q-mine", "the newest of this conversation when the text doesn't match");
        assert!(items[0].options.len() == 1);
        let skip = |id: &str| id == "q-mine";
        let (id, items) = pick(&page, Some("work-a"), Some("Çay mı kahve mi?"), &skip).unwrap();
        assert_eq!(id, "q-old");
        assert!(items[0].multi_select, "camelCase multiSelect is read too");
        assert_eq!(pick(&page, Some("work-c"), None, &none), None);
        assert_eq!(pick(&json!({}), None, None, &none), None);
        assert_eq!(first_asked(&json!({ "questions": [{ "question": "Q1" }] })).as_deref(), Some("Q1"));
        assert_eq!(first_asked(&json!({ "question": "Q2" })).as_deref(), Some("Q2"));
    }

    #[test]
    fn only_a_whole_answer_with_known_choices_is_sent() {
        let reply = |choices: &[&str], other: Option<&str>| QuestionReply {
            choices: choices.iter().map(|c| c.to_string()).collect(),
            other: other.map(str::to_string),
        };
        let one = [item(false)];
        assert!(complete(
            &QuestionAnswer {
                answers: vec![reply(&["Çay"], None)]
            },
            &one
        ));
        assert!(complete(
            &QuestionAnswer {
                answers: vec![reply(&[], Some("Ihlamur"))]
            },
            &one
        ));
        assert!(!complete(
            &QuestionAnswer {
                answers: vec![reply(&[], Some("  "))]
            },
            &one
        ));
        assert!(!complete(
            &QuestionAnswer {
                answers: vec![reply(&["Su"], None)]
            },
            &one
        ));
        assert!(!complete(
            &QuestionAnswer {
                answers: vec![reply(&["Çay", "Kahve"], None)]
            },
            &one
        ));
        assert!(!complete(&QuestionAnswer { answers: vec![] }, &one));
        assert!(complete(
            &QuestionAnswer {
                answers: vec![reply(&["Çay", "Kahve"], None)]
            },
            &[item(true)]
        ));
    }

    #[test]
    fn questions_are_kept_per_world_and_settled_once() {
        let asking = Asking::default();
        let view = |id: &str, job: &str, at: i64| QuestionView {
            question_id: id.into(),
            job_id: job.into(),
            call_id: Some(format!("c-{id}")),
            conversation_id: Some(1),
            state: QuestionState::Waiting,
            questions: vec![item(false)],
            asked_at: at,
        };
        assert!(asking.add(1, view("b", "j1", 2)));
        assert!(asking.add(1, view("a", "j2", 1)));
        assert!(asking.add(2, view("c", "j3", 1)));
        assert!(!asking.add(1, view("a", "j2", 1)));
        assert_eq!(asking.of(1).iter().map(|v| v.question_id.as_str()).collect::<Vec<_>>(), vec!["a", "b"]);
        assert_eq!(asking.take_where(|v| v.job_id != "j1").len(), 1);
        assert!(asking.take("b").is_none());
        assert_eq!(asking.take("a").map(|(w, _)| w), Some(1));
        assert_eq!(asking.of(2).len(), 1);
        assert!(is_ask("ask_user") && is_ask("blackshard__ask_user") && !is_ask("ask_users"));
    }
}
