use std::sync::Arc;
use std::time::Duration;

use tokio::time::Instant;

use crate::app::App;
use crate::log::Field;
use crate::protocol::JobKind;
use crate::store::JobRow;
use crate::text::{say, Code, Lang};

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Told {
    pub activities: Vec<i64>,
    pub leftovers: Vec<i64>,
}

pub struct Said {
    pub text: String,
    pub told: Told,
}

impl Said {
    pub fn text(text: impl Into<String>) -> Said {
        Said {
            text: text.into(),
            told: Told::default(),
        }
    }
}

pub type Part = fn(&App, &JobRow) -> Option<Said>;

pub const LIVE: [Part; 3] = [here, life, game];

pub const PARTS: &[Part] = &[LIVE[0], LIVE[1], LIVE[2], map, summaries, rooms];

pub fn here(app: &App, job: &JobRow) -> Option<Said> {
    let lines = app.here_note(job.world_id);
    let all = match app.lang_of_world(job.world_id) {
        Lang::Tr => lines.tr,
        Lang::En => lines.en,
    };
    (!all.is_empty()).then(|| Said::text(all.join("\n")))
}

pub fn life(app: &App, job: &JobRow) -> Option<Said> {
    let (lines, told) = app.life_note(job.world_id, &job.id, job.kind);
    let all = match app.lang_of_world(job.world_id) {
        Lang::Tr => lines.tr,
        Lang::En => lines.en,
    };
    (!all.is_empty()).then(|| Said { text: all.join("\n"), told })
}

pub fn game(app: &App, job: &JobRow) -> Option<Said> {
    let lines = app.game_note(job.world_id, job.kind != JobKind::Game);
    (!lines.is_empty()).then(|| Said::text(lines.join("\n")))
}

pub fn map(app: &App, job: &JobRow) -> Option<Said> {
    let bearded = crate::wardrobe::has_facial_hair(&app.look_of(job.world_id));
    Some(Said::text(crate::here::map_text(app.lang_of_world(job.world_id), bearded)))
}

fn summaries(app: &App, job: &JobRow) -> Option<Said> {
    let found = crate::messages::other_summaries(&app.db(), job.world_id, job.conversation_id, app.rules.note_summaries).ok()?;
    if found.is_empty() {
        return None;
    }
    let lines: Vec<String> = found.into_iter().map(|(title, text)| format!("- {title}: {}", text.trim())).collect();
    Some(Said::text(format!(
        "{}\n{}",
        say(Code::NoteSummaries, app.lang_of_world(job.world_id)),
        lines.join("\n")
    )))
}

fn rooms(app: &App, job: &JobRow) -> Option<Said> {
    if !matches!(job.kind, JobKind::Chat | JobKind::RobotReport | JobKind::Wake) {
        return None;
    }
    let conversation = job.conversation_id.or_else(|| crate::store::job_conversation(&app.db(), job).ok().flatten())?;
    let found = crate::mirror::rooms_of_conversation(&app.db(), conversation, app.rules.note_rooms).ok()?;
    if found.is_empty() {
        return None;
    }
    let lines: Vec<String> = found.iter().map(|r| format!("- {}: {}", r.room_id, r.names().join(", "))).collect();
    Some(Said::text(format!(
        "{}\n{}",
        say(Code::NoteRooms, app.lang_of_world(job.world_id)),
        lines.join("\n")
    )))
}

pub fn wants_note(kind: JobKind) -> bool {
    !matches!(kind, JobKind::Summary | JobKind::Helper)
}

impl App {
    pub async fn note_for(self: &Arc<Self>, job: &JobRow, deadline: Instant) -> String {
        self.note_until(job, PARTS, deadline).await
    }

    pub async fn note_with(self: &Arc<Self>, job: &JobRow, parts: &[Part]) -> String {
        self.note_until(job, parts, Instant::now() + Duration::from_millis(self.rules.note_ms)).await
    }

    pub async fn note_until(self: &Arc<Self>, job: &JobRow, parts: &[Part], deadline: Instant) -> String {
        if !wants_note(job.kind) {
            return String::new();
        }
        let mut found = Vec::new();
        let began = Instant::now();
        for (n, part) in parts.iter().copied().enumerate() {
            let (app, row) = (Arc::clone(self), job.clone());
            let mut running = tokio::task::spawn_blocking(move || part(&app, &row).filter(|t| !t.text.trim().is_empty()));
            let done = tokio::time::timeout_at(deadline, &mut running).await;
            if done.is_err() || Instant::now() >= deadline {
                running.abort();
                self.note(
                    "note_cut",
                    &[
                        ("job", Field::Id(&job.id)),
                        ("part", Field::Num(n as i64)),
                        ("ms", Field::Num(began.elapsed().as_millis() as i64)),
                    ],
                );
                break;
            }
            match done {
                Ok(Ok(Some(said))) => {
                    self.life_told(job.world_id, &said.told);
                    found.push(said.text);
                }
                Ok(Ok(None)) => {}
                _ => break,
            }
        }
        if found.is_empty() {
            return String::new();
        }
        format!("{}\n\n{}", say(Code::NoteHeader, self.lang_of_world(job.world_id)), found.join("\n\n"))
    }
}
