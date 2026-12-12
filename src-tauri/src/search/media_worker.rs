use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use tauri::Manager;

use super::{photos, MediaPhase, Service};
use crate::error::AppError;
use crate::perception::worker::{self, Gate};
use crate::perception::{Probe, Runner};
use crate::state::AppState;
use crate::user_data::UserData;

impl Service {
    pub(super) async fn media_stage(&self, data: &Arc<UserData>) {
        let Some(app) = self.0.app.get().cloned() else { return };
        let runner = Runner::of(&app);
        if !crate::perception::switched_on(data) || !runner.ready() {
            self.update_media(&data.profile_id, |m| {
                m.phase = MediaPhase::Off;
                m.stage = None;
                m.done = 0;
                m.total = 0;
            });
            return;
        }
        let service = self.clone();
        let data = Arc::clone(data);
        let check = runner.clone();
        let outcome = tauri::async_runtime::spawn_blocking({
            let data = Arc::clone(&data);
            move || service.media_run(&app, &runner, &data)
        })
        .await;
        if let Ok(Err(e)) = outcome {
            if !crate::perception::switched_on(&data) || !check.ready() {
                self.update_media(&data.profile_id, |m| {
                    m.phase = MediaPhase::Off;
                    m.stage = None;
                    m.error = None;
                });
            } else if !matches!(e, AppError::Cancelled(_)) {
                self.update_media(&data.profile_id, |m| {
                    m.phase = MediaPhase::Failed;
                    m.error = Some(e.to_string());
                });
            }
        }
    }

    fn photos_can_progress(&self) -> bool {
        crate::vision::supported() && !self.vision_paused() && self.0.vision.get().is_some_and(crate::vision::installed)
    }

    fn media_run(&self, app: &tauri::AppHandle, runner: &Runner, data: &Arc<UserData>) -> crate::error::AppResult<()> {
        let profile = data.profile_id.clone();
        let keep_going = || !self.stopping() && self.is_open(&profile) && crate::perception::switched_on(data);
        let state = app.state::<AppState>();
        let wait_turn = || loop {
            if !keep_going() {
                return false;
            }
            if !runner.engine.waiting() && !state.music_engine.busy() && !state.image_engine.busy() {
                self.update_media(&data.profile_id, |m| m.phase = MediaPhase::Indexing);
                return true;
            }
            self.update_media(&data.profile_id, |m| m.phase = MediaPhase::Waiting);
            std::thread::sleep(Duration::from_millis(500));
        };
        let gate = Gate { keep_going: &keep_going, wait_turn: &wait_turn };
        let stats = || data.conn().ok().and_then(|c| worker::stats(data, &c).ok());
        {
            let conn = data.conn()?;
            for scope in [crate::perception::store::Scope::Engram, crate::perception::store::Scope::Agent] {
                crate::perception::store::sweep(data, &conn, scope)?;
            }
        }
        let work = worker::pending(data, &*data.conn()?)?;
        if work.is_empty() {
            let stats = stats();
            self.update_media(&data.profile_id, |m| {
                m.phase = MediaPhase::Ready;
                m.stage = None;
                m.done = 0;
                m.total = 0;
                m.stats = stats;
                m.error = None;
            });
            return Ok(());
        }
        let mut probes: HashMap<String, Probe> = HashMap::new();
        for (stage, items) in work {
            let total = items.len();
            self.update_media(&data.profile_id, |m| {
                m.phase = MediaPhase::Indexing;
                m.stage = Some(stage.as_str().into());
                m.done = 0;
                m.total = total;
                m.current = 0.0;
                m.error = None;
            });
            for (done, item) in items.iter().enumerate() {
                if self.photos_can_progress() && photos::pending(data).map(|(w, _)| !w.embed.is_empty() || !w.caption.is_empty()).unwrap_or(false) {
                    runner.release();
                    self.0.photo_notify.notify_one();
                    return Err(AppError::Cancelled(String::new()));
                }
                if !wait_turn() {
                    runner.release();
                    return Err(AppError::Cancelled(String::new()));
                }
                let probe = match probes.get(&item.id) {
                    Some(p) => *p,
                    None => match runner.probe(&item.path) {
                        Ok(p) => {
                            probes.insert(item.id.clone(), p);
                            p
                        }
                        Err(e) => {
                            let _ = crate::perception::store::fail(&*data.conn()?, item.scope, &item.id, stage.as_str(), &e.to_string(), crate::commands::now_ms());
                            continue;
                        }
                    },
                };
                let mut progress = |value: f64| self.update_media(&data.profile_id, |m| m.current = value.clamp(0.0, 1.0));
                match worker::process(runner, data, item, stage, &probe, &gate, &mut progress) {
                    Ok(()) => {}
                    Err(AppError::Cancelled(_)) => {
                        runner.release();
                        return Err(AppError::Cancelled(String::new()));
                    }
                    Err(e) => {
                        let message = e.to_string();
                        crate::perception::store::fail(&*data.conn()?, item.scope, &item.id, stage.as_str(), &message, crate::commands::now_ms())?;
                        if message == crate::t!("core.perception.memory") {
                            runner.release();
                            return Err(e);
                        }
                    }
                }
                let stats = stats();
                self.update_media(&data.profile_id, |m| {
                    m.done = done + 1;
                    m.current = 0.0;
                    m.stats = stats;
                });
            }
            runner.release();
            self.0.notify.notify_one();
        }
        let stats = stats();
        self.update_media(&data.profile_id, |m| {
            m.phase = MediaPhase::Ready;
            m.stage = None;
            m.done = 0;
            m.total = 0;
            m.stats = stats;
        });
        Ok(())
    }
}
