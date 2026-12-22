use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use tokio::sync::{OwnedSemaphorePermit, Semaphore};

pub struct Slots {
    global: Arc<Semaphore>,
    per_key: usize,
    keys: Mutex<HashMap<String, Arc<Semaphore>>>,
}

pub struct Permit {
    _key: OwnedSemaphorePermit,
    _global: OwnedSemaphorePermit,
}

impl Slots {
    pub fn new(global: usize, per_key: usize) -> Arc<Self> {
        Arc::new(Self { global: Arc::new(Semaphore::new(global.max(1))), per_key: per_key.clamp(1, global.max(1)), keys: Mutex::new(HashMap::new()) })
    }

    pub fn standard() -> Arc<Self> {
        Self::new(crate::rules::LOCAL.api_concurrent_requests as usize, crate::rules::LOCAL.api_requests_per_key as usize)
    }

    fn key(&self, key: &str) -> Arc<Semaphore> {
        let mut keys = crate::state::lock(&self.keys);
        Arc::clone(keys.entry(key.to_string()).or_insert_with(|| Arc::new(Semaphore::new(self.per_key))))
    }

    pub async fn acquire(&self, key: &str) -> Option<Permit> {
        let own = self.key(key).acquire_owned().await.ok()?;
        let shared = Arc::clone(&self.global).acquire_owned().await.ok()?;
        Some(Permit { _key: own, _global: shared })
    }

    #[cfg(test)]
    pub fn try_acquire(&self, key: &str) -> Option<Permit> {
        let own = self.key(key).try_acquire_owned().ok()?;
        let shared = Arc::clone(&self.global).try_acquire_owned().ok()?;
        Some(Permit { _key: own, _global: shared })
    }

    #[cfg(test)]
    pub fn free(&self) -> usize {
        self.global.available_permits()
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
