use std::collections::BTreeMap;
use std::sync::Mutex;

use serde::Serialize;

use crate::app::lock;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Tokens {
    pub prompt: i64,
    pub completion: i64,
    pub total: i64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Counts {
    pub holds: i64,
    pub held_ms: i64,
    pub held_max_ms: i64,
    pub api_errors: BTreeMap<String, i64>,
    pub wakes: BTreeMap<String, i64>,
    pub queue: BTreeMap<i64, i64>,
    pub tokens: BTreeMap<String, Tokens>,
    pub unreadable_texts: i64,
    pub store_failures: BTreeMap<String, i64>,
    pub panics: BTreeMap<String, i64>,
}

#[derive(Default)]
pub struct Metrics(Mutex<Counts>);

impl Metrics {
    pub fn held(&self, ms: i64) {
        let mut c = lock(&self.0);
        c.holds += 1;
        c.held_ms += ms;
        c.held_max_ms = c.held_max_ms.max(ms);
    }

    pub fn api_error(&self, code: &str) {
        *lock(&self.0).api_errors.entry(code.to_string()).or_default() += 1;
    }

    pub fn store_failed(&self, site: &str) {
        *lock(&self.0).store_failures.entry(site.to_string()).or_default() += 1;
    }

    pub fn panicked(&self, task: &str) {
        *lock(&self.0).panics.entry(task.to_string()).or_default() += 1;
    }

    pub fn wake(&self, outcome: &str) {
        *lock(&self.0).wakes.entry(outcome.to_string()).or_default() += 1;
    }

    pub fn queue(&self, world: i64, length: i64) {
        lock(&self.0).queue.insert(world, length);
    }

    pub fn tokens(&self, person: &str, prompt: i64, completion: i64, total: i64) {
        let mut c = lock(&self.0);
        let t = c.tokens.entry(person.to_string()).or_default();
        t.prompt += prompt;
        t.completion += completion;
        t.total += total;
    }

    pub fn counts(&self) -> Counts {
        Counts {
            unreadable_texts: crate::db::unreadable(),
            ..lock(&self.0).clone()
        }
    }
}
