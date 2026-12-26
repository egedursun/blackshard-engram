use std::future::Future;
use std::panic::AssertUnwindSafe;
use std::sync::atomic::{AtomicU64, Ordering};

use futures_util::FutureExt;

use crate::error::{AppError, AppResult};

static PANICS: AtomicU64 = AtomicU64::new(0);

pub async fn step<T>(task: &'static str, scope: &str, work: impl Future<Output = T>) -> Option<T> {
    let armed = tripped(task, scope);
    let caught = AssertUnwindSafe(async move {
        if armed {
            panic!("{task} was set to fail in a test");
        }
        work.await
    })
    .catch_unwind()
    .await;
    caught.map_err(|_| panicked(task)).ok()
}

pub async fn run<T>(task: &'static str, scope: &str, work: impl Future<Output = AppResult<T>>) -> AppResult<T> {
    step(task, scope, work).await.unwrap_or_else(|| Err(failure()))
}

pub fn step_blocking<T>(task: &'static str, scope: &str, work: impl FnOnce() -> T) -> Option<T> {
    let armed = tripped(task, scope);
    std::panic::catch_unwind(AssertUnwindSafe(move || {
        if armed {
            panic!("{task} was set to fail in a test");
        }
        work()
    }))
    .map_err(|_| panicked(task))
    .ok()
}

pub fn failure() -> AppError {
    AppError::Internal(crate::t!("core.task.panicked_detail"))
}

pub fn text() -> String {
    crate::t!("core.task.panicked")
}

#[cfg(test)]
pub fn panics() -> u64 {
    PANICS.load(Ordering::SeqCst)
}

fn panicked(task: &'static str) {
    PANICS.fetch_add(1, Ordering::SeqCst);
    crate::logs::line("task_panicked", &[("task", task.into())]);
}

#[cfg(not(test))]
fn tripped(_task: &str, _scope: &str) -> bool {
    false
}

#[cfg(test)]
static ARMED: std::sync::Mutex<Vec<(String, String, u32)>> = std::sync::Mutex::new(Vec::new());

#[cfg(test)]
pub fn arm(task: &str, scope: &str, times: u32) {
    crate::state::lock(&ARMED).push((task.to_string(), scope.to_string(), times));
}

#[cfg(test)]
pub fn armed(task: &str, scope: &str) -> u32 {
    crate::state::lock(&ARMED).iter().filter(|(t, s, _)| t == task && s == scope).map(|(_, _, n)| *n).sum()
}

#[cfg(test)]
fn tripped(task: &str, scope: &str) -> bool {
    let mut armed = crate::state::lock(&ARMED);
    let Some(entry) = armed.iter_mut().find(|(t, s, n)| t == task && s == scope && *n > 0) else { return false };
    entry.2 -= 1;
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_panicking_step_is_caught_counted_and_the_next_one_runs() {
        let scope = uuid::Uuid::new_v4().simple().to_string();
        let before = panics();
        arm("kept_test", &scope, 1);
        assert_eq!(step("kept_test", &scope, async { 1 }).await, None, "the armed step panics and is caught");
        assert!(panics() > before);
        assert_eq!(step("kept_test", &scope, async { 2 }).await, Some(2), "the next step runs");
        assert_eq!(armed("kept_test", &scope), 0);
        arm("kept_test", &scope, 1);
        assert_eq!(run("kept_test", &scope, async { Ok(3) }).await.unwrap_err().to_string(), failure().to_string());
        arm("kept_test", &scope, 1);
        assert_eq!(step_blocking("kept_test", &scope, || 4), None);
        assert_eq!(step_blocking("kept_test", &scope, || 5), Some(5));
        assert_eq!(step("kept_test", "other", async { 6 }).await, Some(6), "an armed panic only hits its own scope");
    }
}
