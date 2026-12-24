use std::collections::HashMap;
use std::sync::Mutex;

use crate::db::now_ms;
use crate::protocol::ApprovalState;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WaitingApproval {
    pub world_id: i64,
    pub job_id: String,
    pub call_id: Option<String>,
    pub tool: String,
    pub since_ms: i64,
    pub conversation_id: Option<i64>,
}

#[derive(Default)]
pub struct Waiting(Mutex<HashMap<String, WaitingApproval>>);

impl Waiting {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, WaitingApproval>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn note(&self, world_id: i64, job_id: &str, call_id: Option<&str>, tool: &str, state: ApprovalState, conversation_id: Option<i64>) {
        let key = format!("{job_id}/{}", call_id.unwrap_or(tool));
        let mut all = self.lock();
        if state != ApprovalState::Waiting {
            all.remove(&key);
            return;
        }
        all.entry(key).or_insert_with(|| WaitingApproval {
            world_id,
            job_id: job_id.to_string(),
            call_id: call_id.map(str::to_string),
            tool: tool.to_string(),
            since_ms: now_ms(),
            conversation_id,
        });
    }

    pub fn end_job(&self, job_id: &str) {
        self.lock().retain(|_, w| w.job_id != job_id);
    }

    pub fn of(&self, world_id: i64) -> Vec<WaitingApproval> {
        let mut found: Vec<WaitingApproval> = self.lock().values().filter(|w| w.world_id == world_id).cloned().collect();
        found.sort_by(|a, b| a.since_ms.cmp(&b.since_ms).then_with(|| a.job_id.cmp(&b.job_id)));
        found
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waiting_approvals_are_kept_per_world_until_answered_or_their_job_ends() {
        let w = Waiting::default();
        w.note(1, "j1", Some("c1"), "shell_run", ApprovalState::Waiting, Some(7));
        w.note(1, "j1", Some("c1"), "shell_run", ApprovalState::Waiting, Some(7));
        w.note(1, "j2", None, "file_write", ApprovalState::Waiting, None);
        w.note(2, "j3", Some("c3"), "shell_run", ApprovalState::Waiting, Some(9));
        let one = w.of(1);
        assert_eq!(one.len(), 2);
        assert_eq!((one[0].job_id.as_str(), one[0].conversation_id), ("j1", Some(7)));
        assert_eq!(w.of(2).len(), 1);
        w.note(1, "j1", Some("c1"), "shell_run", ApprovalState::Allowed, Some(7));
        assert_eq!(w.of(1).iter().map(|a| a.job_id.as_str()).collect::<Vec<_>>(), ["j2"]);
        w.end_job("j2");
        assert!(w.of(1).is_empty());
        w.note(2, "j3", Some("c3"), "shell_run", ApprovalState::Denied, Some(9));
        assert!(w.of(2).is_empty());
    }
}
