use std::time::Duration;

pub async fn sleep(duration: Duration) {
    #[cfg(test)]
    if let Ok(fake) = FAKE.try_with(std::sync::Arc::clone) {
        fake.asked.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(duration);
        return;
    }
    tokio::time::sleep(duration).await
}

#[cfg(test)]
tokio::task_local! {
    static FAKE: std::sync::Arc<Fake>;
}

#[cfg(test)]
#[derive(Default)]
pub struct Fake {
    asked: std::sync::Mutex<Vec<Duration>>,
}

#[cfg(test)]
impl Fake {
    pub fn new() -> std::sync::Arc<Fake> {
        std::sync::Arc::default()
    }

    pub async fn run<F: std::future::Future>(self: &std::sync::Arc<Self>, work: F) -> F::Output {
        FAKE.scope(std::sync::Arc::clone(self), work).await
    }

    pub fn asked(&self) -> Vec<Duration> {
        self.asked.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_fake_clock_answers_at_once_and_remembers_what_was_asked() {
        let clock = Fake::new();
        let started = std::time::Instant::now();
        clock
            .run(async {
                sleep(Duration::from_secs(3600)).await;
                sleep(Duration::from_secs(2)).await;
            })
            .await;
        assert!(started.elapsed() < Duration::from_secs(1));
        assert_eq!(clock.asked(), vec![Duration::from_secs(3600), Duration::from_secs(2)]);
    }

    #[tokio::test(start_paused = true)]
    async fn outside_a_fake_clock_the_real_tokio_timer_is_used() {
        let started = tokio::time::Instant::now();
        sleep(Duration::from_secs(5)).await;
        assert!(started.elapsed() >= Duration::from_secs(5));
    }
}
