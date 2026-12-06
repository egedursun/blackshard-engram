use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use super::{backoff, indexer, photos, Phase, PhotoPhase, PhotoProgress, Service};
use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

const PHOTO_INTERVAL: Duration = Duration::from_secs(120);
const CAPTION_BATCH: usize = 8;

impl Service {
    fn photo_blocked(&self) -> bool {
        self.0.photo_backoff.lock().ok().and_then(|b| *b).map(|(until, _)| Instant::now() < until).unwrap_or(false)
    }

    pub(super) async fn photo_worker(&self) {
        loop {
            tokio::select! {
                _ = self.0.photo_notify.notified() => {}
                _ = tokio::time::sleep(PHOTO_INTERVAL) => {}
            }
            if self.stopping() {
                return;
            }
            if self.status().phase != Phase::Ready || self.photo_blocked() {
                continue;
            }
            let Some(data) = self.active_data() else { continue };
            let Some(client) = self.client() else { continue };
            let isolated = self.0.isolated_for.lock().map(|i| i.as_ref().map(|a| a.as_deref() == Some(data.profile_id.as_str())).unwrap_or(false)).unwrap_or(false);
            if !isolated {
                continue;
            }
            match self.photo_stage(&client, &data).await {
                Ok(()) => {
                    if let Ok(mut b) = self.0.photo_backoff.lock() {
                        *b = None;
                    }
                }
                Err(e) => {
                    if self.stopping() || !self.same_profile(&data.profile_id) {
                        continue;
                    }
                    let attempt = self.0.photo_backoff.lock().ok().and_then(|b| b.map(|(_, a)| a)).unwrap_or(0) + 1;
                    let wait = backoff(attempt);
                    if let Ok(mut b) = self.0.photo_backoff.lock() {
                        *b = Some((Instant::now() + wait, attempt));
                    }
                    self.update_photos(|p| {
                        p.phase = PhotoPhase::Failed;
                        p.error = Some(e.to_string());
                    });
                }
            }
        }
    }

    async fn sync_images(&self, client: &indexer::Client, data: &Arc<UserData>) -> AppResult<photos::PhotoStats> {
        let stats = photos::sync(client, data).await?;
        crate::agent::images::sync(client, data).await?;
        Ok(stats)
    }

    fn same_profile(&self, profile: &str) -> bool {
        !self.stopping() && self.active_profile().as_deref() == Some(profile) && self.alive()
    }

    async fn photo_stage(&self, client: &indexer::Client, data: &Arc<UserData>) -> AppResult<()> {
        let layout = self.0.vision.get().cloned().ok_or_else(|| AppError::Internal(crate::t!("core.search.vision_paths_missing")))?;
        let profile = data.profile_id.clone();
        let keep_going = || self.same_profile(&profile);
        let (work, _) = photos::pending(data)?;
        let ready = |stats: photos::PhotoStats| {
            move |p: &mut PhotoProgress| {
                p.phase = PhotoPhase::Ready;
                p.stats = Some(stats);
                p.error = None;
                p.done = 0;
                p.total = 0;
            }
        };
        if work.embed.is_empty() && work.caption.is_empty() {
            let stats = self.sync_images(client, data).await?;
            if keep_going() {
                self.update_photos(ready(stats));
            }
            return Ok(());
        }
        if !crate::vision::supported() {
            let stats = self.sync_images(client, data).await?;
            self.update_photos(|p| {
                p.phase = PhotoPhase::Unsupported;
                p.stats = Some(stats);
            });
            return Ok(());
        }
        if !crate::vision::installed(&layout) {
            self.update_photos(|p| {
                p.phase = PhotoPhase::Installing;
                p.total_bytes = crate::vision::total_bytes();
                p.downloaded_bytes = crate::vision::downloaded_bytes(&layout);
                p.error = None;
            });
            let last = Mutex::new(Instant::now() - Duration::from_secs(1));
            let report = |_stage: &str, done: u64, total: u64| {
                let Ok(mut at) = last.lock() else { return };
                if done != total && at.elapsed() < Duration::from_millis(250) {
                    return;
                }
                *at = Instant::now();
                drop(at);
                self.update_photos(|p| {
                    p.downloaded_bytes = done;
                    p.total_bytes = total;
                });
            };
            crate::vision::install(&layout, &report).await?;
            if !keep_going() {
                return Ok(());
            }
        }
        if self.embedder().is_none() {
            let l = layout.clone();
            let loaded = tauri::async_runtime::spawn_blocking(move || crate::vision::Embedder::load(&l))
                .await
                .map_err(|e| AppError::Internal(e.to_string()))??;
            if let Ok(mut slot) = self.0.embedder.lock() {
                *slot = Some(Arc::new(loaded));
            }
        }
        let embedder = self.embedder().ok_or_else(|| AppError::Internal(crate::t!("core.search.embedder_missing")))?;
        if !work.embed.is_empty() {
            let total = work.embed.len();
            self.update_photos(|p| {
                p.phase = PhotoPhase::Embedding;
                p.done = 0;
                p.total = total;
                p.error = None;
            });
            let tick = |done: usize| self.update_photos(|p| p.done = done);
            photos::embed_all(data, &embedder, &work.embed, &keep_going, &tick).await?;
            if !keep_going() {
                return Ok(());
            }
            let stats = self.sync_images(client, data).await?;
            self.update_photos(|p| p.stats = Some(stats));
        }
        if !work.caption.is_empty() {
            let total = work.caption.len();
            self.update_photos(|p| {
                p.phase = PhotoPhase::Captioning;
                p.done = 0;
                p.total = total;
                p.error = None;
            });
            let logs = self.paths().map(|p| p.logs).unwrap_or_else(|| layout.root.join("logs"));
            let mut captioner = crate::vision::Captioner::start(&layout, &logs).await?;
            let mut finished = 0usize;
            let mut outcome: AppResult<()> = Ok(());
            for batch in work.caption.chunks(CAPTION_BATCH) {
                if !keep_going() {
                    break;
                }
                let base = finished;
                let tick = |done: usize| self.update_photos(|p| p.done = base + done);
                if let Err(e) = photos::caption_all(data, &mut captioner, batch, &keep_going, &tick).await {
                    outcome = Err(e);
                    break;
                }
                finished += batch.len();
                if keep_going() {
                    match self.sync_images(client, data).await {
                        Ok(stats) => self.update_photos(|p| p.stats = Some(stats)),
                        Err(e) => {
                            outcome = Err(e);
                            break;
                        }
                    }
                }
            }
            let _ = tauri::async_runtime::spawn_blocking(move || captioner.stop()).await;
            outcome?;
            if !keep_going() {
                return Ok(());
            }
        }
        let stats = self.sync_images(client, data).await?;
        if keep_going() {
            self.update_photos(ready(stats));
        }
        Ok(())
    }
}
