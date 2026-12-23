use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::time::{Duration, Instant};


use super::{Flag, PhotoPhase, Service};
use crate::error::{AppError, AppResult};
use crate::model::DownloadProgress;

pub const VISION_PROGRESS_EVENT: &str = "vision://download-progress";

impl Service {
    pub fn vision_status(&self) -> Option<crate::vision::Status> {
        let layout = self.0.vision.get()?;
        Some(crate::vision::status(layout, self.0.vision_installing.load(Ordering::SeqCst), self.vision_paused()))
    }

    pub(super) fn vision_paused(&self) -> bool {
        self.0.vision_paused.load(Ordering::SeqCst)
    }

    pub fn resume_vision(&self) {
        self.0.vision_paused.store(false, Ordering::SeqCst);
        if !self.0.vision_installing.load(Ordering::SeqCst) {
            self.0.vision_transfer.begin();
        }
    }

    pub fn vision_installing(&self) -> bool {
        self.0.vision_installing.load(Ordering::SeqCst)
    }

    pub fn stop_vision(&self, discard: bool) {
        self.0.vision_paused.store(true, Ordering::SeqCst);
        if self.0.vision_installing.load(Ordering::SeqCst) {
            self.0.vision_transfer.request(discard);
        } else if discard {
            if let Some(layout) = self.0.vision.get() {
                crate::vision::discard_partial(layout);
            }
            self.publish_vision_idle();
        }
    }

    pub(super) fn install_vision_in_background(&self) {
        if self.vision_paused() || self.0.vision_installing.load(Ordering::SeqCst) {
            return;
        }
        let service = self.clone();
        tauri::async_runtime::spawn(async move {
            let _ = service.install_vision().await;
        });
    }

    fn publish_vision_idle(&self) {
        let Some(layout) = self.0.vision.get().cloned() else { return };
        self.update_shared_photos(|p| {
            if p.phase == PhotoPhase::Installing {
                p.phase = PhotoPhase::Idle;
            }
            p.downloaded_bytes = crate::vision::downloaded_bytes(&layout);
            p.total_bytes = crate::vision::total_bytes();
        });
    }

    pub async fn install_vision(&self) -> AppResult<()> {
        let layout = self.0.vision.get().cloned().ok_or_else(|| AppError::Internal(crate::t!("core.search.vision_paths_missing")))?;
        let _guard = self.0.vision_lock.lock().await;
        if crate::vision::installed(&layout) {
            return Ok(());
        }
        if self.vision_paused() {
            return Err(crate::fetch::stopped());
        }
        self.0.vision_installing.store(true, Ordering::SeqCst);
        let _installing = Flag(&self.0.vision_installing);
        self.update_shared_photos(|p| {
            p.phase = PhotoPhase::Installing;
            p.total_bytes = crate::vision::total_bytes();
            p.downloaded_bytes = crate::vision::downloaded_bytes(&layout);
            p.error = None;
        });
        let app = self.0.app.get().cloned();
        let last = Mutex::new(Instant::now() - Duration::from_secs(1));
        let report = |_stage: &str, done: u64, total: u64| {
            if let Some(app) = &app {
                crate::alerts::emit_global(app, VISION_PROGRESS_EVENT, DownloadProgress { downloaded_bytes: done, total_bytes: total });
            }
            let Ok(mut at) = last.lock() else { return };
            if done != total && at.elapsed() < Duration::from_millis(250) {
                return;
            }
            *at = Instant::now();
            drop(at);
            self.update_shared_photos(|p| {
                p.downloaded_bytes = done;
                p.total_bytes = total;
            });
        };
        let result = crate::vision::install(&layout, &report, Some(&self.0.vision_transfer)).await;
        match &result {
            Ok(()) => {
                self.update_shared_photos(|p| {
                    if p.phase == PhotoPhase::Installing {
                        p.phase = PhotoPhase::Idle;
                    }
                    p.downloaded_bytes = crate::vision::total_bytes();
                    p.total_bytes = crate::vision::total_bytes();
                });
                self.0.photo_notify.notify_one();
            }
            Err(AppError::Cancelled(_)) => {
                if self.0.vision_transfer.discarding() {
                    crate::vision::discard_partial(&layout);
                }
                drop(_installing);
                self.publish_vision_idle();
            }
            Err(e) => {
                let message = e.to_string();
                self.update_shared_photos(|p| {
                    p.phase = PhotoPhase::Failed;
                    p.error = Some(message);
                });
            }
        }
        self.0.vision_transfer.begin();
        result
    }
}
