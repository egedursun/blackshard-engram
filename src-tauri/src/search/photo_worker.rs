use std::sync::Arc;
use std::time::{Duration, Instant};

use super::{backoff, indexer, photos, Phase, PhotoPhase, PhotoProgress, Service};
use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

const PHOTO_INTERVAL: Duration = Duration::from_secs(120);
const CAPTION_BATCH: usize = 8;

impl Service {
    pub(super) fn photo_blocked(&self) -> bool {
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
            if self.status().phase != Phase::Ready {
                continue;
            }
            let Some(client) = self.client() else { continue };
            for scope in self.scopes() {
                if self.stopping() {
                    return;
                }
                let data = Arc::clone(&scope.data);
                let isolated = self.0.isolated_for.lock().map(|i| i.as_ref().is_some_and(|open| open.iter().any(|o| *o == data.profile_id))).unwrap_or(false);
                if scope.closed() || !isolated {
                    continue;
                }
                crate::i18n::scope(scope.lang(), self.photo_round(&client, &data)).await;
            }
        }
    }

    pub(super) async fn photo_round(&self, client: &indexer::Client, data: &Arc<UserData>) {
        if !self.photo_blocked() {
            match self.photo_stage(client, data).await {
                Ok(()) => {
                    if let Ok(mut b) = self.0.photo_backoff.lock() {
                        *b = None;
                    }
                }
                Err(e) => {
                    if self.stopping() || !self.same_profile(&data.profile_id) {
                        return;
                    }
                    let attempt = self.0.photo_backoff.lock().ok().and_then(|b| b.map(|(_, a)| a)).unwrap_or(0) + 1;
                    let wait = backoff(attempt);
                    if let Ok(mut b) = self.0.photo_backoff.lock() {
                        *b = Some((Instant::now() + wait, attempt));
                    }
                    self.update_photos(&data.profile_id, |p| {
                        p.phase = PhotoPhase::Failed;
                        p.error = Some(e.to_string());
                    });
                }
            }
        }
        if !self.stopping() && self.same_profile(&data.profile_id) {
            self.media_stage(data).await;
        }
    }

    async fn sync_images(&self, client: &indexer::Client, data: &Arc<UserData>) -> AppResult<photos::PhotoStats> {
        let stats = photos::sync(client, data, self.tagger().as_ref()).await?;
        crate::agent::images::sync(client, data).await?;
        crate::agent::drawings::sync(client, data).await?;
        Ok(stats)
    }

    fn same_profile(&self, profile: &str) -> bool {
        !self.stopping() && self.is_open(profile) && self.alive()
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
                self.update_photos(&data.profile_id, ready(stats));
            }
            return Ok(());
        }
        if !crate::vision::supported() {
            let stats = self.sync_images(client, data).await?;
            self.update_photos(&data.profile_id, |p| {
                p.phase = PhotoPhase::Unsupported;
                p.stats = Some(stats);
            });
            return Ok(());
        }
        if !crate::vision::installed(&layout) {
            if self.vision_paused() {
                let stats = self.sync_images(client, data).await?;
                self.update_photos(&data.profile_id, |p| {
                    p.phase = PhotoPhase::Idle;
                    p.stats = Some(stats);
                });
                return Ok(());
            }
            match self.install_vision().await {
                Err(AppError::Cancelled(_)) => return Ok(()),
                other => other?,
            }
            if !keep_going() {
                return Ok(());
            }
        }
        let embedder = self.ready_embedder().await.map_err(AppError::Model)?;
        if !work.embed.is_empty() {
            let total = work.embed.len();
            self.update_photos(&data.profile_id, |p| {
                p.phase = PhotoPhase::Embedding;
                p.done = 0;
                p.total = total;
                p.error = None;
            });
            let tick = |done: usize| self.update_photos(&data.profile_id, |p| p.done = done);
            photos::embed_all(data, &embedder, &work.embed, &keep_going, &tick).await?;
            if !keep_going() {
                return Ok(());
            }
            let stats = self.sync_images(client, data).await?;
            self.update_photos(&data.profile_id, |p| p.stats = Some(stats));
        }
        if !work.caption.is_empty() {
            let total = work.caption.len();
            self.update_photos(&data.profile_id, |p| {
                p.phase = PhotoPhase::Captioning;
                p.done = 0;
                p.total = total;
                p.error = None;
            });
            let logs = self.paths().map(|p| p.logs).unwrap_or_else(|| layout.root.join("logs"));
            let mut slot = self.0.captioner.lock().await;
            let mut kept = slot.take().map(|(captioner, _)| captioner);
            let healthy = kept.as_mut().is_some_and(|c| c.alive());
            let mut captioner = match kept {
                Some(captioner) if healthy => captioner,
                stale => {
                    if let Some(dead) = stale {
                        let _ = tauri::async_runtime::spawn_blocking(move || dead.stop()).await;
                    }
                    crate::vision::Captioner::start(&layout, &logs).await?
                }
            };
            let mut finished = 0usize;
            let mut outcome: AppResult<()> = Ok(());
            for batch in work.caption.chunks(CAPTION_BATCH) {
                if !keep_going() {
                    break;
                }
                let base = finished;
                let tick = |done: usize| self.update_photos(&data.profile_id, |p| p.done = base + done);
                if let Err(e) = photos::caption_all(data, &mut captioner, batch, &keep_going, &tick).await {
                    outcome = Err(e);
                    break;
                }
                finished += batch.len();
                if keep_going() {
                    match self.sync_images(client, data).await {
                        Ok(stats) => self.update_photos(&data.profile_id, |p| p.stats = Some(stats)),
                        Err(e) => {
                            outcome = Err(e);
                            break;
                        }
                    }
                }
            }
            if outcome.is_ok() || captioner.alive() {
                *slot = Some((captioner, Instant::now()));
            } else {
                let _ = tauri::async_runtime::spawn_blocking(move || captioner.stop()).await;
            }
            drop(slot);
            outcome?;
            if !keep_going() {
                return Ok(());
            }
        }
        let stats = self.sync_images(client, data).await?;
        if keep_going() {
            self.update_photos(&data.profile_id, ready(stats));
        }
        Ok(())
    }
}
