use std::sync::mpsc::RecvTimeoutError;
use std::sync::Arc;
use std::time::{Duration, Instant};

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

pub const PARTS: &[Part] = &[life, summaries];

pub fn life(app: &App, job: &JobRow) -> Option<Said> {
    let (lines, told) = app.life_note(job.world_id, &job.id, job.kind);
    let all = match app.lang_of_world(job.world_id) {
        Lang::Tr => lines.tr,
        Lang::En => lines.en,
    };
    (!all.is_empty()).then(|| Said { text: all.join("\n"), told })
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

pub fn wants_note(kind: JobKind) -> bool {
    !matches!(kind, JobKind::Summary | JobKind::Helper)
}

impl App {
    pub fn note_for(self: &Arc<Self>, job: &JobRow) -> String {
        self.note_with(job, PARTS)
    }

    pub fn note_with(self: &Arc<Self>, job: &JobRow, parts: &[Part]) -> String {
        if !wants_note(job.kind) {
            return String::new();
        }
        let deadline = Instant::now() + Duration::from_millis(self.rules.note_ms);
        let (tx, rx) = std::sync::mpsc::channel::<Option<Said>>();
        let (app, row, list) = (Arc::clone(self), job.clone(), parts.to_vec());
        std::thread::spawn(move || {
            for part in list {
                if Instant::now() >= deadline {
                    break;
                }
                let said = part(&app, &row).filter(|t| !t.text.trim().is_empty());
                if tx.send(said).is_err() {
                    break;
                }
            }
        });
        let mut found = Vec::new();
        loop {
            match rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(Some(said)) if Instant::now() < deadline => {
                    self.life_told(job.world_id, &said.told);
                    found.push(said.text);
                }
                Ok(None) => {}
                Ok(Some(_)) | Err(RecvTimeoutError::Timeout) => {
                    self.note("note_cut", &[("job", Field::Id(&job.id))]);
                    break;
                }
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        if found.is_empty() {
            return String::new();
        }
        format!("{}\n\n{}", say(Code::NoteHeader, self.lang_of_world(job.world_id)), found.join("\n\n"))
    }
}
