use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::app::App;
use crate::blackshard::{self, Probe};
use crate::protocol::BlackShardState;
use crate::rules::{TASK_BACKUP, TASK_LIVENESS, TASK_PRUNE_EVENTS, TASK_PRUNE_LEAKS, TASK_SILENT_JOBS, TASK_SWEEP};
use crate::text::Code;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Reach {
    pub locked: bool,
    pub silent_since: Option<Instant>,
    pub answered: bool,
}

impl Reach {
    pub fn heard(&mut self, status: u16) {
        self.answered = true;
        self.silent_since = None;
        self.locked = status == crate::rules::SIGNED_OUT_STATUS;
    }

    pub fn missed(&mut self, now: Instant) {
        self.locked = false;
        self.silent_since.get_or_insert(now);
    }
}

pub fn state_at(reach: &Reach, warning: Option<Code>, restart: Duration, now: Instant) -> BlackShardState {
    if reach.locked {
        return BlackShardState::Locked;
    }
    match reach.silent_since {
        Some(since) if reach.answered && now.saturating_duration_since(since) < restart => BlackShardState::Restarting,
        Some(_) => BlackShardState::Unreachable,
        None if matches!(warning, Some(Code::HooksSetup | Code::HooksReconnect)) => BlackShardState::Setup,
        None => BlackShardState::Ready,
    }
}

pub fn cadence(state: BlackShardState, every: Duration, retry: Duration) -> Duration {
    match state {
        BlackShardState::Ready | BlackShardState::Setup => every,
        _ => retry.min(every),
    }
}

pub fn watch(app: Arc<App>, connection_id: i64) {
    crate::app::spawn_off(async move {
        let _looping = app.looping();
        let every = Duration::from_millis(app.rules.liveness_every_ms);
        let retry = Duration::from_millis(app.rules.liveness_retry_ms);
        while let Some(link) = app.link(connection_id).filter(|_| !app.stopping()) {
            let started = Instant::now();
            let before = app.blackshard_state(&link);
            let probe = blackshard::models(&app.http, &link.base_url, None, every).await;
            let after = app
                .steady(TASK_LIVENESS, || {
                    match probe {
                        Probe::Answered(status) => app.answered(connection_id, status.as_u16()),
                        Probe::Silent => app.missed(connection_id),
                    }
                    app.check_alive(connection_id);
                    let after = app.link(connection_id).map(|l| app.blackshard_state(&l)).unwrap_or(before);
                    if after != before {
                        app.blackshard_moved(connection_id, before, after);
                    }
                    after
                })
                .unwrap_or(before);
            if !app.rest_for(cadence(after, every, retry).saturating_sub(started.elapsed())).await {
                break;
            }
        }
    });
}

pub fn sweep(app: Arc<App>) {
    crate::app::spawn_off(async move {
        let _looping = app.looping();
        let every = Duration::from_millis(app.rules.body_sweep_every_ms);
        while app.rest_for(every).await {
            app.steady(TASK_SWEEP, || app.body_sweep());
        }
    });
}

pub fn maintain(app: Arc<App>) {
    crate::app::spawn_off(async move {
        let _looping = app.looping();
        let every = Duration::from_millis(app.rules.hook_events_prune_every_ms);
        loop {
            app.steady(TASK_PRUNE_EVENTS, || app.prune_events());
            app.steady(TASK_PRUNE_LEAKS, || app.prune_leaks());
            app.steady(TASK_SILENT_JOBS, || app.close_silent_jobs());
            app.steady(TASK_BACKUP, || app.backup_daily());
            if !app.rest_for(every).await {
                break;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_probe_outcome_names_one_blackshard_state() {
        let restart = Duration::from_secs(90);
        let t0 = Instant::now();
        let mut reach = Reach::default();
        assert_eq!(state_at(&reach, None, restart, t0), BlackShardState::Ready);
        reach.missed(t0);
        assert_eq!(
            state_at(&reach, None, restart, t0),
            BlackShardState::Unreachable,
            "never heard since the start is not a restart"
        );
        reach.heard(401);
        assert_eq!(state_at(&reach, None, restart, t0), BlackShardState::Ready);
        assert_eq!(state_at(&reach, Some(Code::HooksSetup), restart, t0), BlackShardState::Setup);
        assert_eq!(state_at(&reach, Some(Code::HooksReconnect), restart, t0), BlackShardState::Setup);
        assert_eq!(state_at(&reach, Some(Code::HooksVersion), restart, t0), BlackShardState::Ready);
        reach.missed(t0);
        reach.missed(t0 + Duration::from_secs(5));
        assert_eq!(reach.silent_since, Some(t0), "the first miss starts the clock");
        assert_eq!(state_at(&reach, None, restart, t0 + Duration::from_secs(89)), BlackShardState::Restarting);
        assert_eq!(state_at(&reach, None, restart, t0 + restart), BlackShardState::Unreachable);
        reach.heard(crate::rules::SIGNED_OUT_STATUS);
        assert_eq!(
            state_at(&reach, Some(Code::HooksSetup), restart, t0),
            BlackShardState::Locked,
            "a locked BlackShard is named before any setup step"
        );
        reach.missed(t0);
        assert_eq!(
            state_at(&reach, None, restart, t0),
            BlackShardState::Restarting,
            "a locked BlackShard that goes quiet is restarting"
        );
        reach.heard(200);
        assert_eq!(state_at(&reach, None, restart, t0), BlackShardState::Ready);
    }

    #[test]
    fn a_blackshard_that_isnt_ready_is_asked_again_sooner() {
        let (every, retry) = (Duration::from_secs(10), Duration::from_secs(2));
        assert_eq!(cadence(BlackShardState::Ready, every, retry), every);
        assert_eq!(cadence(BlackShardState::Setup, every, retry), every);
        for state in [BlackShardState::Locked, BlackShardState::Restarting, BlackShardState::Unreachable] {
            assert_eq!(cadence(state, every, retry), retry);
        }
        assert_eq!(cadence(BlackShardState::Locked, Duration::from_millis(100), retry), Duration::from_millis(100));
    }
}
