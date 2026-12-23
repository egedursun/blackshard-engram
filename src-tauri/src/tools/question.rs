use std::collections::HashMap;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Runtime};
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

pub const EVENT: &str = "chat://question";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub label: String,
    pub description: Option<String>,
    pub preview: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub question: String,
    pub header: Option<String>,
    pub options: Vec<Choice>,
    pub multi_select: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Question {
    pub id: String,
    pub session_id: String,
    pub questions: Vec<Item>,
    pub created_at: i64,
    pub status: &'static str,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    pub choices: Vec<String>,
    pub other: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Answer {
    pub answers: Vec<Reply>,
}

impl Reply {
    fn clean(self, item: &Item) -> Option<Reply> {
        let mut choices: Vec<String> = Vec::new();
        for choice in self.choices {
            if item.options.iter().any(|o| o.label == choice) && !choices.contains(&choice) {
                choices.push(choice);
            }
        }
        if !item.multi_select {
            choices.truncate(1);
        }
        let other = self.other.map(|o| o.trim().to_string()).filter(|o| !o.is_empty());
        if choices.is_empty() && other.is_none() {
            return None;
        }
        if !item.multi_select && other.is_some() {
            choices.clear();
        }
        Some(Reply { choices, other })
    }
}

impl Answer {
    pub fn clean(self, question: &Question) -> Option<Answer> {
        if self.answers.len() != question.questions.len() {
            return None;
        }
        let answers = self.answers.into_iter().zip(&question.questions).map(|(r, item)| r.clean(item)).collect::<Option<Vec<_>>>()?;
        Some(Answer { answers })
    }
}

#[derive(Default)]
pub struct Questions {
    pending: Mutex<HashMap<String, (Question, oneshot::Sender<Answer>)>>,
    owner: Mutex<String>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl Questions {
    pub fn set_owner(&self, profile: &str) {
        *lock(&self.owner) = profile.to_string();
    }

    pub async fn ask<R: Runtime>(&self, app: &AppHandle<R>, question: Question, cancel: CancellationToken) -> Option<Answer> {
        let (tx, rx) = oneshot::channel();
        let id = question.id.clone();
        lock(&self.pending).insert(id.clone(), (question.clone(), tx));
        let owner = lock(&self.owner).clone();
        let on_screen = owner.is_empty() || crate::alerts::shown(app, &owner);
        if owner.is_empty() {
            crate::alerts::emit_desktop(app, EVENT, &question);
        } else {
            crate::alerts::emit_shown(app, &owner, EVENT, &question);
        }
        if !on_screen || crate::alerts::unfocused(app) {
            crate::alerts::send(app, &owner, crate::alerts::Kind::Waiting, "BlackShard", &crate::t!("core.questions.waiting"));
        }
        let answer = tokio::select! {
            a = rx => a.ok(),
            _ = cancel.cancelled() => None,
        };
        lock(&self.pending).remove(&id);
        let settled = Question { status: if answer.is_some() { "answered" } else { "cancelled" }, ..question };
        if owner.is_empty() {
            crate::alerts::emit_desktop(app, EVENT, settled);
        } else {
            crate::alerts::emit_shown(app, &owner, EVENT, settled);
        }
        answer
    }

    pub fn answer(&self, id: &str, answer: Answer) -> bool {
        let mut pending = lock(&self.pending);
        let Some(clean) = pending.get(id).and_then(|(q, _)| answer.clean(q)) else { return false };
        match pending.remove(id) {
            Some((_, tx)) => tx.send(clean).is_ok(),
            None => false,
        }
    }

    pub fn pending(&self) -> Vec<Question> {
        let mut list: Vec<Question> = lock(&self.pending).values().map(|(q, _)| q.clone()).collect();
        list.sort_by_key(|q| q.created_at);
        list
    }

    pub fn clear(&self) {
        lock(&self.pending).clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(text: &str, multi: bool) -> Item {
        Item { question: text.into(), header: None, options: vec![Choice { label: "Çay".into(), description: None, preview: None }, Choice { label: "Kahve".into(), description: Some("sade".into()), preview: None }], multi_select: multi }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn questions_wait_for_a_complete_valid_answer_and_end_with_the_turn() {
        use tauri::Listener;
        let app = tauri::test::mock_builder().plugin(tauri_plugin_notification::init()).build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        let questions = std::sync::Arc::new(Questions::default());
        let asked = std::sync::Arc::new(tokio::sync::Notify::new());
        {
            let questions = std::sync::Arc::clone(&questions);
            let asked = std::sync::Arc::clone(&asked);
            app.listen_any(EVENT, move |event| {
                let q: serde_json::Value = serde_json::from_str(event.payload()).unwrap();
                if q["status"] == "pending" && q["questions"][0]["question"] == "Ne zaman?" {
                    asked.notify_one();
                }
                if q["status"] == "pending" && q["questions"][0]["question"] == "Hangisi?" {
                    let id = q["id"].as_str().unwrap();
                    let one = |choices: Vec<&str>| Reply { choices: choices.into_iter().map(String::from).collect(), other: None };
                    assert!(!questions.answer(id, Answer { answers: vec![one(vec!["Çay"])] }), "every question needs an answer");
                    assert!(!questions.answer(id, Answer { answers: vec![one(vec!["Yok"]), one(vec!["Çay"])] }), "an unknown choice is not an answer");
                    assert!(questions.answer(id, Answer { answers: vec![one(vec!["Çay", "Kahve"]), one(vec!["Çay", "Kahve"])] }));
                }
            });
        }
        let question = |text: &str, items: Vec<Item>| Question { id: crate::chat::store::new_id(), session_id: "s".repeat(32), questions: items.into_iter().enumerate().map(|(i, mut it)| { if i == 0 { it.question = text.into(); } it }).collect(), created_at: 0, status: "pending" };
        let answer = questions.ask(app.handle(), question("Hangisi?", vec![item("", false), item("İkisi?", true)]), CancellationToken::new()).await.unwrap();
        assert_eq!(answer.answers[0].choices, vec!["Çay".to_string()], "one choice when only one may be picked");
        assert_eq!(answer.answers[1].choices.len(), 2);
        let cancel = CancellationToken::new();
        let waiting = {
            let questions = std::sync::Arc::clone(&questions);
            let handle = app.handle().clone();
            let cancel = cancel.clone();
            let q = question("Ne zaman?", vec![item("", false)]);
            tokio::spawn(async move { questions.ask(&handle, q, cancel).await })
        };
        asked.notified().await;
        assert_eq!(questions.pending().len(), 1);
        cancel.cancel();
        assert_eq!(waiting.await.unwrap(), None);
        assert!(questions.pending().is_empty());
        assert_eq!(Reply { choices: vec!["Çay".into()], other: Some("  ıhlamur ".into()) }.clean(&item("x", false)), Some(Reply { choices: vec![], other: Some("ıhlamur".into()) }));
    }
}
