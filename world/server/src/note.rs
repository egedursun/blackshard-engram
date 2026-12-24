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
    pub fn note_for(&self, job: &JobRow) -> String {
        self.note_with(job, PARTS)
    }

    pub fn note_with(&self, job: &JobRow, parts: &[Part]) -> String {
        if !wants_note(job.kind) {
            return String::new();
        }
        let started = Instant::now();
        let budget = Duration::from_millis(self.rules.note_ms);
        let mut found = Vec::new();
        for part in parts {
            if started.elapsed() >= budget {
                self.note("note_cut", &[("job", Field::Id(&job.id))]);
                break;
            }
            if let Some(said) = part(self, job).filter(|t| !t.text.trim().is_empty()) {
                if started.elapsed() < budget {
                    self.life_told(job.world_id, &said.told);
                    found.push(said.text);
                }
            }
        }
        if found.is_empty() {
            return String::new();
        }
        format!("{}\n\n{}", say(Code::NoteHeader, self.lang_of_world(job.world_id)), found.join("\n\n"))
    }
}
