use std::future::Future;
use std::panic::{catch_unwind, resume_unwind, AssertUnwindSafe};
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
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

struct State<T> {
    slot: Slot<T>,
    dropped: bool,
}

type Work<F> = Mutex<Option<Pin<Box<F>>>>;

struct Shared<F: Future> {
    work: Work<F>,
    state: Mutex<State<F::Output>>,
    woken: AtomicBool,
    outer: Mutex<Option<Waker>>,
}

impl<F: Future> Shared<F> {
    fn wake_outer(&self) {
        if let Some(waker) = lock(&self.outer).as_ref() {
            waker.wake_by_ref();
        }
    }

    fn forget_if_dropped(&self) -> bool {
        if !lock(&self.state).dropped {
            return false;
        }
        let gone = lock(&self.work).take();
        drop(gone);
        true
    }
}

struct Pump<F: Future>(Arc<Shared<F>>);

impl<F: Future + Send + 'static> Wake for Pump<F>
where
    F::Output: Send,
{
    fn wake(self: Arc<Self>) {
        self.wake_by_ref();
    }

    fn wake_by_ref(self: &Arc<Self>) {
        self.0.woken.store(true, Ordering::SeqCst);
        self.0.wake_outer();
    }
}

struct Step<F: Future>(Arc<Shared<F>>);

impl<F: Future + Send + 'static> Step<F>
where
    F::Output: Send + 'static,
{
    fn run(self) {
        let shared = &self.0;
        let waker = Waker::from(Arc::new(Pump(Arc::clone(shared))));
        let mut cx = Context::from_waker(&waker);
        let next = {
            let mut work = lock(&shared.work);
            shared.woken.store(false, Ordering::SeqCst);
            match work.as_mut() {
                None => Slot::Taken,
                Some(running) => match catch_unwind(AssertUnwindSafe(|| running.as_mut().poll(&mut cx))) {
                    Ok(Poll::Pending) => Slot::Idle,
                    Ok(Poll::Ready(done)) => {
                        *work = None;
                        Slot::Ready(done)
                    }
                    Err(payload) => {
                        *work = None;
                        Slot::Panicked(payload)
                    }
                },
            }
        };
        {
            let mut state = lock(&shared.state);
            if !state.dropped {
                state.slot = next;
            }
        }
        if !shared.forget_if_dropped() {
            shared.wake_outer();
        }
    }
}

impl<F: Future> Drop for Step<F> {
    fn drop(&mut self) {
        self.0.forget_if_dropped();
    }
}

pub struct OffWorker<F: Future> {
    shared: Arc<Shared<F>>,
    started: bool,
}

impl<F: Future> Unpin for OffWorker<F> {}

impl<F> Future for OffWorker<F>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    type Output = F::Output;

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<F::Output> {
        {
            let mut outer = lock(&self.shared.outer);
            if !outer.as_ref().is_some_and(|w| w.will_wake(cx.waker())) {
                *outer = Some(cx.waker().clone());
            }
        }
        let mut state = lock(&self.shared.state);
        match std::mem::replace(&mut state.slot, Slot::Taken) {
            Slot::Ready(done) => Poll::Ready(done),
            Slot::Panicked(payload) => {
                drop(state);
                resume_unwind(payload)
            }
            Slot::Polling => {
                state.slot = Slot::Polling;
                Poll::Pending
            }
            Slot::Taken => Poll::Pending,
            Slot::Idle => {
                if self.started && !self.shared.woken.load(Ordering::SeqCst) {
                    state.slot = Slot::Idle;
                    return Poll::Pending;
                }
                state.slot = Slot::Polling;
                drop(state);
                self.started = true;
                let step = Step(Arc::clone(&self.shared));
                drop(tokio::task::spawn_blocking(move || step.run()));
                Poll::Pending
            }
        }
    }
}

impl<F: Future> Drop for OffWorker<F> {
    fn drop(&mut self) {
        let polling = {
            let mut state = lock(&self.shared.state);
            state.dropped = true;
            matches!(state.slot, Slot::Polling)
        };
        if !polling {
            self.shared.forget_if_dropped();
        }
    }
}

pub fn off_worker<F>(work: F) -> OffWorker<F>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    OffWorker {
        shared: Arc::new(Shared {
            work: Mutex::new(Some(Box::pin(work))),
            state: Mutex::new(State {
                slot: Slot::Idle,
                dropped: false,
            }),
            woken: AtomicBool::new(false),
            outer: Mutex::new(None),
        }),
        started: false,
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

    #[test]
    fn waiting_work_holds_no_blocking_thread_and_dropped_work_is_dropped() {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .max_blocking_threads(2)
            .enable_all()
            .build()
            .unwrap();
        let gate = Arc::new(tokio::sync::Notify::new());
        let dropped = Arc::new(AtomicUsize::new(0));
        struct Count(Arc<AtomicUsize>);
        impl Drop for Count {
            fn drop(&mut self) {
                self.0.fetch_add(1, Ordering::SeqCst);
            }
        }
        rt.block_on(async {
            let waiting: Vec<_> = (0..64)
                .map(|_| {
                    let (gate, count) = (Arc::clone(&gate), Count(Arc::clone(&dropped)));
                    spawn_off(async move {
                        let _count = count;
                        gate.notified().await;
                    })
                })
                .collect();
            tokio::time::sleep(Duration::from_millis(50)).await;
            let done = tokio::time::timeout(Duration::from_secs(5), off_worker(async { 7 })).await;
            assert_eq!(done.ok(), Some(7), "work still runs while many futures wait");
            for task in &waiting {
                task.abort();
            }
            let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
            while dropped.load(Ordering::SeqCst) < 64 && tokio::time::Instant::now() < deadline {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
            assert_eq!(dropped.load(Ordering::SeqCst), 64, "aborted work is dropped, not leaked");
        });
    }

    #[test]
    fn no_wakeup_is_lost_when_work_is_woken_from_tasks_and_threads_at_once() {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(4)
            .max_blocking_threads(4)
            .enable_all()
            .build()
            .unwrap();
        const ROUNDS: usize = 10_000;
        rt.block_on(async {
            let (ping, mut pinged) = tokio::sync::mpsc::channel::<usize>(1);
            let (pong, mut ponged) = tokio::sync::mpsc::channel::<usize>(1);
            let echo = spawn_off(async move {
                while let Some(n) = pinged.recv().await {
                    if pong.send(n + 1).await.is_err() {
                        break;
                    }
                }
            });
            let player = spawn_off(async move {
                let mut n = 0;
                for _ in 0..ROUNDS {
                    ping.send(n).await.unwrap();
                    n = ponged.recv().await.unwrap();
                }
                n
            });
            let bell = Arc::new(tokio::sync::Notify::new());
            let heard = Arc::new(AtomicUsize::new(0));
            let (ear, counted) = (Arc::clone(&bell), Arc::clone(&heard));
            let listener = spawn_off(async move {
                for _ in 0..ROUNDS {
                    ear.notified().await;
                    counted.fetch_add(1, Ordering::SeqCst);
                }
            });
            let ringer = std::thread::spawn({
                let (bell, heard) = (Arc::clone(&bell), Arc::clone(&heard));
                move || {
                    for i in 0..ROUNDS {
                        bell.notify_one();
                        while heard.load(Ordering::SeqCst) <= i {
                            std::thread::yield_now();
                        }
                    }
                }
            });
            let all = async {
                let n = player.await.unwrap();
                listener.await.unwrap();
                n
            };
            assert_eq!(
                tokio::time::timeout(Duration::from_secs(60), all).await.ok(),
                Some(ROUNDS),
                "a lost wakeup stalls the ping-pong"
            );
            echo.abort();
            ringer.join().unwrap();
        });
    }
}
