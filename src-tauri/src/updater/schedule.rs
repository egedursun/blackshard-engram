use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::Notify;

use crate::rules::LOCAL;

pub const FIRST: Duration = Duration::from_millis(LOCAL.update_first_ms() as u64);
pub const EVERY: Duration = Duration::from_millis(LOCAL.update_every_ms() as u64);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    Scheduled,
    Triggered,
}

pub async fn run<F, Fut>(trigger: Arc<Notify>, mut tick: F)
where
    F: FnMut(Reason) -> Fut,
    Fut: Future<Output = ()>,
{
    let mut next = tokio::time::Instant::now() + FIRST;
    loop {
        tokio::select! {
            _ = tokio::time::sleep_until(next) => {
                next += EVERY;
                tick(Reason::Scheduled).await;
            }
            _ = trigger.notified() => tick(Reason::Triggered).await,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;

    struct Clock {
        seen: Arc<Mutex<Vec<(Duration, Reason)>>>,
        trigger: Arc<Notify>,
        start: tokio::time::Instant,
    }

    impl Clock {
        async fn start() -> Clock {
            let seen = Arc::new(Mutex::new(Vec::new()));
            let trigger = Arc::new(Notify::new());
            let start = tokio::time::Instant::now();
            let log = seen.clone();
            tokio::spawn(run(trigger.clone(), move |reason| {
                log.lock().unwrap().push((start.elapsed(), reason));
                async {}
            }));
            for _ in 0..8 {
                tokio::task::yield_now().await;
            }
            Clock { seen, trigger, start }
        }

        async fn at(&self, offset: Duration) {
            let target = self.start + offset;
            tokio::time::advance(target.saturating_duration_since(tokio::time::Instant::now())).await;
            for _ in 0..8 {
                tokio::task::yield_now().await;
            }
        }

        fn seen(&self) -> Vec<(Duration, Reason)> {
            self.seen.lock().unwrap().clone()
        }

        fn reasons(&self) -> Vec<Reason> {
            self.seen().into_iter().map(|(_, r)| r).collect()
        }
    }

    const HOUR: Duration = Duration::from_secs(60 * 60);

    #[test]
    fn the_schedule_follows_the_owners_decision() {
        assert_eq!(FIRST, Duration::from_secs(60));
        assert_eq!(EVERY, 6 * HOUR);
    }

    #[tokio::test(start_paused = true)]
    async fn the_first_check_waits_one_minute_after_launch() {
        let clock = Clock::start().await;
        clock.at(FIRST - Duration::from_secs(1)).await;
        assert!(clock.seen().is_empty());
        clock.at(FIRST).await;
        assert_eq!(clock.reasons(), vec![Reason::Scheduled]);
    }

    #[tokio::test(start_paused = true)]
    async fn then_every_six_hours_while_the_app_stays_open() {
        let clock = Clock::start().await;
        clock.at(FIRST).await;
        clock.at(FIRST + EVERY - Duration::from_secs(1)).await;
        assert_eq!(clock.seen().len(), 1);
        clock.at(FIRST + EVERY).await;
        clock.at(FIRST + 2 * EVERY).await;
        clock.at(FIRST + 3 * EVERY).await;
        let times: Vec<Duration> = clock.seen().into_iter().map(|(at, _)| at).collect();
        assert_eq!(times, vec![FIRST, FIRST + EVERY, FIRST + 2 * EVERY, FIRST + 3 * EVERY]);
    }

    #[tokio::test(start_paused = true)]
    async fn a_trigger_checks_at_once_without_moving_the_schedule() {
        let clock = Clock::start().await;
        clock.at(Duration::from_secs(10)).await;
        clock.trigger.notify_one();
        clock.at(Duration::from_secs(10)).await;
        assert_eq!(clock.seen(), vec![(Duration::from_secs(10), Reason::Triggered)]);
        clock.at(FIRST).await;
        clock.at(3 * HOUR).await;
        clock.trigger.notify_one();
        clock.at(3 * HOUR).await;
        clock.at(FIRST + EVERY).await;
        assert_eq!(clock.reasons(), vec![Reason::Triggered, Reason::Scheduled, Reason::Triggered, Reason::Scheduled]);
        assert_eq!(clock.seen()[3].0, FIRST + EVERY);
    }

    #[tokio::test(start_paused = true)]
    async fn many_triggers_at_once_cause_at_most_one_follow_up_check() {
        let clock = Clock::start().await;
        clock.trigger.notify_one();
        clock.trigger.notify_one();
        clock.trigger.notify_one();
        clock.at(Duration::from_secs(1)).await;
        assert_eq!(clock.reasons(), vec![Reason::Triggered, Reason::Triggered]);
    }
}
