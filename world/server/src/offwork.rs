use std::future::Future;
use std::panic::{catch_unwind, resume_unwind, AssertUnwindSafe};
use std::pin::{pin, Pin};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Wake, Waker};

use crate::app::lock;

enum Slot<T> {
    Idle,
    Polling,
    Ready(T),
    Panicked(Box<dyn std::any::Any + Send>),
    Taken,
}

struct Shared<T> {
    slot: Mutex<Slot<T>>,
    woken: AtomicBool,
    outer: Mutex<Option<Waker>>,
}

impl<T> Shared<T> {
    fn wake_outer(&self) {
        if let Some(waker) = lock(&self.outer).as_ref() {
            waker.wake_by_ref();
        }
    }
}

struct Pump<T>(Arc<Shared<T>>);

impl<T: Send + 'static> Wake for Pump<T> {
    fn wake(self: Arc<Self>) {
        self.wake_by_ref();
    }

    fn wake_by_ref(self: &Arc<Self>) {
        self.0.woken.store(true, Ordering::SeqCst);
        self.0.wake_outer();
    }
}

type Launch<T> = Box<dyn FnOnce(Arc<Shared<T>>) -> mpsc::Sender<()> + Send>;

pub struct OffWorker<T> {
    shared: Arc<Shared<T>>,
    launch: Option<Launch<T>>,
    ask: Option<mpsc::Sender<()>>,
}

impl<T> Future for OffWorker<T> {
    type Output = T;

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<T> {
        {
            let mut outer = lock(&self.shared.outer);
            if !outer.as_ref().is_some_and(|w| w.will_wake(cx.waker())) {
                *outer = Some(cx.waker().clone());
            }
        }
        let mut slot = lock(&self.shared.slot);
        match std::mem::replace(&mut *slot, Slot::Taken) {
            Slot::Ready(done) => Poll::Ready(done),
            Slot::Panicked(payload) => {
                drop(slot);
                resume_unwind(payload)
            }
            Slot::Polling => {
                *slot = Slot::Polling;
                Poll::Pending
            }
            Slot::Taken => {
                *slot = Slot::Taken;
                Poll::Pending
            }
            Slot::Idle => {
                if self.ask.is_some() && !self.shared.woken.load(Ordering::SeqCst) {
                    *slot = Slot::Idle;
                    return Poll::Pending;
                }
                *slot = Slot::Polling;
                drop(slot);
                if let Some(launch) = self.launch.take() {
                    self.ask = Some(launch(Arc::clone(&self.shared)));
                }
                if self.ask.as_ref().is_none_or(|ask| ask.send(()).is_err()) {
                    *lock(&self.shared.slot) = Slot::Taken;
                }
                Poll::Pending
            }
        }
    }
}

pub fn off_worker<F>(work: F) -> OffWorker<F::Output>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    let shared = Arc::new(Shared {
        slot: Mutex::new(Slot::Idle),
        woken: AtomicBool::new(false),
        outer: Mutex::new(None),
    });
    let launch: Launch<F::Output> = Box::new(move |pumped: Arc<Shared<F::Output>>| {
        let (ask, asked) = mpsc::channel::<()>();
        tokio::task::spawn_blocking(move || {
            let waker = Waker::from(Arc::new(Pump(Arc::clone(&pumped))));
            let mut cx = Context::from_waker(&waker);
            let mut work = pin!(work);
            while asked.recv().is_ok() {
                pumped.woken.store(false, Ordering::SeqCst);
                let next = match catch_unwind(AssertUnwindSafe(|| work.as_mut().poll(&mut cx))) {
                    Ok(Poll::Ready(done)) => Some(Slot::Ready(done)),
                    Ok(Poll::Pending) => None,
                    Err(payload) => Some(Slot::Panicked(payload)),
                };
                let finished = next.is_some();
                *lock(&pumped.slot) = next.unwrap_or(Slot::Idle);
                pumped.wake_outer();
                if finished {
                    return;
                }
            }
        });
        ask
    });
    OffWorker {
        shared,
        launch: Some(launch),
        ask: None,
    }
}

pub fn spawn_off<F>(work: F) -> tokio::task::JoinHandle<F::Output>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    tokio::spawn(off_worker(work))
}

#[cfg(test)]
mod tests {
    use std::future::Future;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::task::Poll;
    use std::time::Duration;

    use super::{off_worker, spawn_off};

    fn runtime() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap()
    }

    #[test]
    fn work_off_the_workers_gives_its_value_its_panic_and_stops_when_aborted() {
        let rt = runtime();
        assert_eq!(
            rt.block_on(off_worker(async {
                tokio::time::sleep(Duration::from_millis(10)).await;
                7
            })),
            7
        );
        let failed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| rt.block_on(off_worker(async { panic!("kırıldı") }))));
        assert!(failed.is_err(), "a panic in the work reaches its caller");
        let ticks = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&ticks);
        rt.block_on(async {
            let running = spawn_off(async move {
                loop {
                    counted.fetch_add(1, Ordering::SeqCst);
                    tokio::time::sleep(Duration::from_millis(5)).await;
                }
            });
            tokio::time::sleep(Duration::from_millis(50)).await;
            running.abort();
            tokio::time::sleep(Duration::from_millis(20)).await;
            let stopped = ticks.load(Ordering::SeqCst);
            tokio::time::sleep(Duration::from_millis(100)).await;
            assert_eq!(ticks.load(Ordering::SeqCst), stopped, "an aborted task is not polled again");
            assert!(stopped > 1);
        });
    }

    #[test]
    fn work_off_the_workers_never_resumes_once_its_runtime_starts_shutting_down() {
        let rt = runtime();
        let resumed = Arc::new(AtomicBool::new(false));
        let stalling = Arc::new(AtomicBool::new(false));
        let waiting = Arc::new(AtomicBool::new(false));
        let stall_waker = Arc::new(std::sync::Mutex::new(None::<std::task::Waker>));
        let (keep, broken) = tokio::sync::oneshot::channel::<()>();
        rt.block_on(async {
            tokio::spawn(async move {
                let _keep = keep;
                std::future::pending::<()>().await
            });
            let (late, waits) = (Arc::clone(&resumed), Arc::clone(&waiting));
            let mut off = Box::pin(off_worker(async move {
                waits.store(true, Ordering::SeqCst);
                if broken.await.is_err() {
                    late.store(true, Ordering::SeqCst);
                }
            }));
            let (stall, stored) = (Arc::clone(&stalling), Arc::clone(&stall_waker));
            tokio::spawn(std::future::poll_fn(move |cx| {
                let _ = off.as_mut().poll(cx);
                *stored.lock().unwrap() = Some(cx.waker().clone());
                if stall.load(Ordering::SeqCst) {
                    std::thread::sleep(Duration::from_millis(300));
                }
                Poll::<()>::Pending
            }));
            while !waiting.load(Ordering::SeqCst) {
                tokio::time::sleep(Duration::from_millis(1)).await;
            }
        });
        stalling.store(true, Ordering::SeqCst);
        if let Some(waker) = stall_waker.lock().unwrap().take() {
            waker.wake();
        }
        std::thread::sleep(Duration::from_millis(30));
        rt.shutdown_timeout(Duration::from_secs(2));
        assert!(
            !resumed.load(Ordering::SeqCst),
            "work whose sibling task was dropped by the shutdown ran on and acted on it"
        );
    }
}
