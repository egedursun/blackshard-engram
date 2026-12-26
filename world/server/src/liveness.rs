use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::app::App;
use crate::blackshard::{self, Probe};
use crate::rules::{TASK_BACKUP, TASK_LIVENESS, TASK_PRUNE_EVENTS, TASK_PRUNE_LEAKS, TASK_SILENT_JOBS, TASK_SWEEP};

pub fn watch(app: Arc<App>, connection_id: i64) {
    crate::app::spawn_off(async move {
        let every = Duration::from_millis(app.rules.liveness_every_ms);
        while let Some(link) = app.link(connection_id) {
            let started = Instant::now();
            let answered = matches!(blackshard::models(&app.http, &link.base_url, None, every).await, Probe::Answered(_));
            app.steady(TASK_LIVENESS, || {
                if answered {
                    app.answered(connection_id);
                }
                app.check_alive(connection_id);
            });
            tokio::time::sleep(every.saturating_sub(started.elapsed())).await;
        }
    });
}

pub fn sweep(app: Arc<App>) {
    crate::app::spawn_off(async move {
        let every = Duration::from_millis(app.rules.body_sweep_every_ms);
        loop {
            tokio::time::sleep(every).await;
            app.steady(TASK_SWEEP, || app.body_sweep());
        }
    });
}

pub fn maintain(app: Arc<App>) {
    crate::app::spawn_off(async move {
        let every = Duration::from_millis(app.rules.hook_events_prune_every_ms);
        loop {
            app.steady(TASK_PRUNE_EVENTS, || app.prune_events());
            app.steady(TASK_PRUNE_LEAKS, || app.prune_leaks());
            app.steady(TASK_SILENT_JOBS, || app.close_silent_jobs());
            app.steady(TASK_BACKUP, || app.backup_daily());
            tokio::time::sleep(every).await;
        }
    });
}
