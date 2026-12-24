use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

use crate::app::App;
use crate::messages;
use crate::protocol::ServerEvent;
use crate::store;

pub const PROGRESS_TOOLS: [&str; 3] = ["draw", "compose", "listen_audio"];

pub const FEED_PAGE: usize = 200;

pub const DRAIN_PAGES: usize = 64;

fn more(page: &Value) -> bool {
    page.get("more").and_then(Value::as_bool).unwrap_or(false)
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ProgressView {
    pub job_id: String,
    pub call_id: String,
    pub tool: String,
    pub stage: String,
    pub progress: f64,
}

pub struct Watch {
    pub world: i64,
    pub job_id: String,
    pub call_id: String,
    pub tool: String,
    pub conversation: Option<String>,
}

pub fn matches(event: &Value, tool: &str, conversation: Option<&str>) -> Option<(String, f64)> {
    if event.get("kind").and_then(Value::as_str) != Some("tool.progress") {
        return None;
    }
    let data = event.get("data")?;
    if data.get("tool").and_then(Value::as_str) != Some(tool) {
        return None;
    }
    let theirs = event.get("conversation").and_then(Value::as_str)?;
    if conversation.is_some_and(|mine| mine != theirs) {
        return None;
    }
    let stage = data.get("stage").and_then(Value::as_str).unwrap_or("").to_string();
    let progress = data.get("progress").and_then(Value::as_f64).unwrap_or(0.0).clamp(0.0, 1.0);
    Some((stage, progress))
}

impl App {
    pub(crate) fn reach_world(&self, world: i64) -> Option<(String, String)> {
        let (key_row, connection) = {
            let db = self.db();
            (
                messages::world_key(&db, world).ok().flatten()?,
                store::world(&db, world).ok().flatten()?.connection_id,
            )
        };
        Some((self.link(connection)?.base_url, self.key_of(key_row)?))
    }

    pub(crate) fn still_running(&self, job_id: &str, call_id: &str) -> bool {
        self.db()
            .query_row("SELECT status FROM activity_log WHERE job_id = ?1 AND call_id = ?2", [job_id, call_id], |r| {
                r.get::<_, String>(0)
            })
            .map(|s| s == "running")
            .unwrap_or(false)
    }

    pub fn watch_progress(self: &Arc<Self>, watch: Watch) {
        if !PROGRESS_TOOLS.contains(&watch.tool.as_str()) || watch.conversation.is_none() {
            return;
        }
        let app = Arc::clone(self);
        crate::app::spawn_off(async move {
            let Some((base, key)) = app.reach_world(watch.world) else { return };
            let url = format!("{}/v1/events", base.trim_end_matches('/'));
            let started = Instant::now();
            let limit = Duration::from_millis(app.rules.progress_watch_ms);
            let wait = app.rules.progress_wait_s;
            let page = |after: Option<String>, wait: u64| {
                let mut query = vec![
                    ("kinds".to_string(), "tool.progress".to_string()),
                    ("limit".to_string(), FEED_PAGE.to_string()),
                    ("wait".to_string(), wait.to_string()),
                ];
                if let Some(c) = &watch.conversation {
                    query.push(("conversation".to_string(), c.clone()));
                }
                if let Some(a) = after {
                    query.push(("after".to_string(), a));
                }
                let target = reqwest::Url::parse_with_params(&url, &query)
                    .map(|u| u.to_string())
                    .unwrap_or_else(|_| url.clone());
                app.http.get(target).bearer_auth(&key).timeout(Duration::from_secs(wait + 10)).send()
            };
            let mut after: Option<String> = None;
            for _ in 0..DRAIN_PAGES {
                let Ok(r) = page(after.clone(), 0).await else { return };
                let Some(v) = crate::blackshard::json_of(r, app.rules.upstream_json_bytes).await else {
                    return;
                };
                let Some(next) = v.get("next_cursor").and_then(Value::as_str) else { return };
                let moved = after.as_deref() != Some(next);
                after = Some(next.to_string());
                if !(more(&v) && moved) {
                    break;
                }
            }
            while started.elapsed() < limit && app.still_running(&watch.job_id, &watch.call_id) {
                let Ok(response) = page(after.clone(), wait).await else {
                    tokio::time::sleep(Duration::from_secs(2)).await;
                    continue;
                };
                if !response.status().is_success() {
                    return;
                }
                let Some(v) = crate::blackshard::json_of(response, app.rules.upstream_json_bytes).await else {
                    tokio::time::sleep(Duration::from_secs(2)).await;
                    continue;
                };
                if let Some(next) = v.get("next_cursor").and_then(Value::as_str) {
                    after = Some(next.to_string());
                }
                let last = v
                    .get("events")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(|e| matches(e, &watch.tool, watch.conversation.as_deref()))
                    .next_back();
                if let Some((stage, progress)) = last {
                    if app.still_running(&watch.job_id, &watch.call_id) {
                        app.emit(
                            watch.world,
                            ServerEvent::Progress(ProgressView {
                                job_id: watch.job_id.clone(),
                                call_id: watch.call_id.clone(),
                                tool: watch.tool.clone(),
                                stage,
                                progress,
                            }),
                        );
                    }
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_this_tools_progress_in_this_conversation_counts() {
        let e = json!({ "kind": "tool.progress", "conversation": "c1", "data": { "tool": "draw", "stage": "draw", "progress": 0.4 } });
        assert_eq!(matches(&e, "draw", Some("c1")), Some(("draw".into(), 0.4)));
        assert_eq!(matches(&e, "draw", None), Some(("draw".into(), 0.4)));
        let nowhere = json!({ "kind": "tool.progress", "conversation": null, "data": { "tool": "draw", "stage": "draw", "progress": 0.9 } });
        assert_eq!(matches(&nowhere, "draw", Some("c1")), None);
        assert_eq!(matches(&nowhere, "draw", None), None);
        assert_eq!(matches(&e, "compose", Some("c1")), None);
        assert_eq!(matches(&e, "draw", Some("c2")), None);
        assert_eq!(matches(&json!({ "kind": "shell.output" }), "draw", None), None);
        let over = json!({ "kind": "tool.progress", "conversation": "c1", "data": { "tool": "draw", "stage": "save", "progress": 3.0 } });
        assert_eq!(matches(&over, "draw", Some("c1")), Some(("save".into(), 1.0)));
    }
}
