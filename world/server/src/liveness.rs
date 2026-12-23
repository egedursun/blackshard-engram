use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::app::App;
use crate::blackshard::{self, Probe};
use crate::store;

pub fn watch(app: Arc<App>, connection_id: i64) {
    tokio::spawn(async move {
        let every = Duration::from_millis(app.rules.liveness_every_ms);
        while let Some(link) = app.link(connection_id) {
            let started = Instant::now();
            let probe = store::probe_key(&app.db(), connection_id).ok().flatten();
            let key = probe.as_ref().and_then(|(_, sealed)| app.sealer.open(sealed));
            match blackshard::models(&app.http, &link.base_url, key.as_deref(), every).await {
                Probe::Answered(status) => {
                    app.answered(connection_id);
                    if let (reqwest::StatusCode::UNAUTHORIZED, Some((row, _)), true) = (status, &probe, key.is_some()) {
                        app.invalidate_key(*row);
                    }
                }
                Probe::Silent => {}
            }
            app.check_alive(connection_id);
            tokio::time::sleep(every.saturating_sub(started.elapsed())).await;
        }
    });
}

pub fn sweep(app: Arc<App>) {
    tokio::spawn(async move {
        let every = Duration::from_millis(app.rules.body_sweep_every_ms);
        loop {
            tokio::time::sleep(every).await;
            app.body_sweep();
        }
    });
}

pub fn maintain(app: Arc<App>) {
    tokio::spawn(async move {
        let every = Duration::from_millis(app.rules.hook_events_prune_every_ms);
        loop {
            app.prune_events();
            app.prune_leaks();
            tokio::time::sleep(every).await;
        }
    });
}
