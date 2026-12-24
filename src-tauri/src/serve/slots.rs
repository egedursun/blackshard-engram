use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};

use tokio::sync::oneshot;

#[derive(Default)]
struct Queue {
    free: usize,
    turns: VecDeque<String>,
    waiting: HashMap<String, VecDeque<oneshot::Sender<Permit>>>,
}

pub struct Slots {
    queue: Mutex<Queue>,
}

pub struct Permit {
    slots: Option<Arc<Slots>>,
}

impl Drop for Permit {
    fn drop(&mut self) {
        if let Some(slots) = self.slots.take() {
            Slots::give_back(&slots);
        }
    }
}

impl Slots {
    pub fn new(total: usize) -> Arc<Self> {
        Arc::new(Self { queue: Mutex::new(Queue { free: total.max(1), ..Default::default() }) })
    }

    pub fn standard() -> Arc<Self> {
        Self::new(crate::rules::LOCAL.api_concurrent_requests as usize)
    }

    fn give_back(slots: &Arc<Slots>) {
        let mut queue = crate::state::lock(&slots.queue);
        while let Some(key) = queue.turns.pop_front() {
            let Some(line) = queue.waiting.get_mut(&key) else { continue };
            let mut handed = false;
            while let Some(waiter) = line.pop_front() {
                let permit = Permit { slots: Some(Arc::clone(slots)) };
                match waiter.send(permit) {
                    Ok(()) => {
                        handed = true;
                        break;
                    }
                    Err(mut back) => back.slots = None,
                }
            }
            if line.is_empty() {
                queue.waiting.remove(&key);
            } else {
                queue.turns.push_back(key);
            }
            if handed {
                return;
            }
        }
        queue.free += 1;
    }

    pub async fn acquire(self: &Arc<Self>, key: &str) -> Option<Permit> {
        let rx = {
            let mut queue = crate::state::lock(&self.queue);
            if queue.free > 0 && queue.turns.is_empty() {
                queue.free -= 1;
                return Some(Permit { slots: Some(Arc::clone(self)) });
            }
            let (tx, rx) = oneshot::channel();
            let line = queue.waiting.entry(key.to_string()).or_default();
            let first = line.is_empty();
            line.push_back(tx);
            if first {
                queue.turns.push_back(key.to_string());
            }
            rx
        };
        rx.await.ok()
    }

    pub fn try_acquire(self: &Arc<Self>) -> Option<Permit> {
        let mut queue = crate::state::lock(&self.queue);
        if queue.free > 0 && queue.turns.is_empty() {
            queue.free -= 1;
            return Some(Permit { slots: Some(Arc::clone(self)) });
        }
        None
    }

    #[cfg(test)]
    pub fn free(&self) -> usize {
        crate::state::lock(&self.queue).free
    }
}

pub struct Lease {
    slots: Arc<Slots>,
    key: String,
    held: Mutex<Option<Permit>>,
}

impl Lease {
    pub async fn take(slots: &Arc<Slots>, key: &str) -> Option<Arc<Lease>> {
        let permit = slots.acquire(key).await?;
        Some(Arc::new(Lease { slots: Arc::clone(slots), key: key.to_string(), held: Mutex::new(Some(permit)) }))
    }

    pub fn try_take(slots: &Arc<Slots>, key: &str) -> Option<Arc<Lease>> {
        let permit = slots.try_acquire()?;
        Some(Arc::new(Lease { slots: Arc::clone(slots), key: key.to_string(), held: Mutex::new(Some(permit)) }))
    }

    pub fn release(&self) {
        crate::state::lock(&self.held).take();
    }

    pub fn holds(&self) -> bool {
        crate::state::lock(&self.held).is_some()
    }

    pub async fn resume(&self) {
        if self.holds() {
            return;
        }
        if let Some(permit) = self.slots.acquire(&self.key).await {
            *crate::state::lock(&self.held) = Some(permit);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[tokio::test]
    async fn one_key_may_use_every_slot_the_next_waits_and_a_second_key_is_never_starved() {
        let slots = Slots::standard();
        let total = crate::rules::LOCAL.api_concurrent_requests as usize;
        assert_eq!(total, 10);
        let mut held: Vec<Permit> = Vec::new();
        for _ in 0..total {
            held.push(tokio::time::timeout(Duration::from_secs(1), slots.acquire("tek")).await.unwrap().expect("a lone key gets every slot"));
        }
        assert_eq!(slots.free(), 0);
        let eleventh = {
            let slots = Arc::clone(&slots);
            tokio::spawn(async move { slots.acquire("tek").await })
        };
        let later = {
            let slots = Arc::clone(&slots);
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(50)).await;
                slots.acquire("tek").await
            })
        };
        tokio::time::sleep(Duration::from_millis(100)).await;
        let other = {
            let slots = Arc::clone(&slots);
            tokio::spawn(async move { slots.acquire("ikinci").await })
        };
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(!eleventh.is_finished() && !other.is_finished(), "the eleventh request waits");
        held.pop();
        let first = tokio::time::timeout(Duration::from_secs(1), eleventh).await.unwrap().unwrap().expect("the first in line goes first");
        held.pop();
        let second = tokio::time::timeout(Duration::from_secs(1), other).await.unwrap().unwrap().expect("the waiting second key gets the next slot before the first key's next request");
        assert!(!later.is_finished(), "the busy key waits for its turn again");
        drop((first, second));
        let third = tokio::time::timeout(Duration::from_secs(1), later).await.unwrap().unwrap();
        assert!(third.is_some());
        drop(held);
        drop(third);
        assert_eq!(slots.free(), total, "every slot comes back");
        assert_eq!(crate::collective::incoming::CONCURRENT, 4, "Collective's own limit stays four");
    }

    #[tokio::test]
    async fn a_waiter_that_leaves_gives_its_turn_to_the_next() {
        let slots = Slots::new(1);
        let held = slots.acquire("a").await.unwrap();
        let gone = {
            let slots = Arc::clone(&slots);
            tokio::spawn(async move { slots.acquire("b").await })
        };
        tokio::time::sleep(Duration::from_millis(30)).await;
        gone.abort();
        let _ = gone.await;
        let next = {
            let slots = Arc::clone(&slots);
            tokio::spawn(async move { slots.acquire("c").await })
        };
        tokio::time::sleep(Duration::from_millis(30)).await;
        drop(held);
        assert!(tokio::time::timeout(Duration::from_secs(1), next).await.unwrap().unwrap().is_some());
    }
}
