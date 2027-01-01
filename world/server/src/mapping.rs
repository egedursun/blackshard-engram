use serde::Deserialize;
use serde_json::Value;

use crate::protocol::{Body, JobKind};
use crate::rules::Rules;

#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
pub struct Owner {
    #[serde(rename = "type", default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub key_id: Option<String>,
    #[serde(default)]
    pub person_id: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
pub struct Helper {
    #[serde(default)]
    pub run_id: Option<String>,
    #[serde(default)]
    pub index: Option<i64>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub parent_job_id: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
pub struct Trigger {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct WireJob {
    pub id: String,
    pub source: String,
    #[serde(default)]
    pub owner: Owner,
    #[serde(default)]
    pub conversation_id: Option<String>,
    #[serde(default)]
    pub metadata: Option<Value>,
    #[serde(default)]
    pub trigger: Option<Trigger>,
    #[serde(default)]
    pub helper: Option<Helper>,
}

impl WireJob {
    pub fn world_job(&self) -> Option<&str> {
        self.metadata.as_ref()?.get("world_job")?.as_str()
    }

    pub fn title(&self) -> Option<String> {
        self.helper
            .as_ref()
            .and_then(|h| h.title.clone())
            .or_else(|| self.trigger.as_ref().and_then(|t| t.name.clone()))
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Who {
    Ours(String),
    Person(String),
    Key(String),
    Profile,
    Engram(i64),
    Nobody,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Plan {
    pub kind: JobKind,
    pub who: Who,
    pub parent: Option<String>,
}

pub fn owner_of(owner: &Owner) -> Who {
    if owner.kind.as_deref() == Some("profile") {
        return Who::Profile;
    }
    match (&owner.person_id, &owner.key_id) {
        (Some(person), _) if !person.is_empty() => Who::Person(person.clone()),
        (_, Some(key)) if !key.is_empty() => Who::Key(key.clone()),
        _ => Who::Nobody,
    }
}

pub fn plan(job: &WireJob, ours: impl Fn(&str) -> Option<JobKind>) -> Plan {
    let theirs = |kind: JobKind| Plan {
        kind,
        who: owner_of(&job.owner),
        parent: None,
    };
    match job.source.as_str() {
        "api" => match job.world_job().and_then(|w| ours(w).map(|kind| (w, kind))) {
            Some((world_job, kind)) => Plan {
                kind,
                who: Who::Ours(world_job.to_string()),
                parent: None,
            },
            None => theirs(JobKind::AppChat),
        },
        "trigger" => theirs(JobKind::Trigger),
        "helper" => Plan {
            parent: job.helper.as_ref().and_then(|h| h.parent_job_id.clone()),
            ..theirs(JobKind::Helper)
        },
        "wake" => theirs(JobKind::BlackshardWake),
        _ => theirs(JobKind::AppChat),
    }
}

pub fn body_of(kind: JobKind, show_app_chats: bool) -> Body {
    match kind {
        JobKind::Chat | JobKind::RobotReport | JobKind::Trigger | JobKind::Wake | JobKind::BlackshardWake | JobKind::EngramReply => Body::Agent,
        JobKind::AppChat if show_app_chats => Body::Agent,
        JobKind::Helper => Body::Robot,
        JobKind::AppChat | JobKind::Summary | JobKind::Game => Body::None,
    }
}

/// A wake turn (World's own or BlackShard's) takes the agent's body only when it first calls something that needs it
/// (`App::claim_body`): it starts with no body, so the pastime going on is not cut for a turn that stays silent.
pub fn defers_body(kind: JobKind) -> bool {
    matches!(kind, JobKind::Wake | JobKind::BlackshardWake)
}

pub fn priority(rules: &Rules, kind: JobKind) -> u8 {
    match kind {
        JobKind::Chat => rules.priority_chat,
        JobKind::RobotReport => rules.priority_robot_report,
        JobKind::EngramReply => rules.priority_engram_reply,
        JobKind::AppChat => rules.priority_app_chat,
        JobKind::Trigger => rules.priority_trigger,
        _ => rules.priority_wake,
    }
}

pub fn takes_body(rules: &Rules, holder: Option<JobKind>, arriving: JobKind) -> bool {
    match holder {
        None => true,
        Some(holder) => priority(rules, arriving) < priority(rules, holder),
    }
}

pub fn successor<'a>(rules: &Rules, running: &'a [(String, JobKind, i64)]) -> Option<&'a str> {
    running
        .iter()
        .min_by_key(|(_, kind, started)| (priority(rules, *kind), *started))
        .map(|(id, _, _)| id.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::RULES;
    use serde_json::json;

    fn job(value: Value) -> WireJob {
        serde_json::from_value(value).unwrap()
    }

    fn ours(world_job: &str) -> Option<JobKind> {
        match world_job {
            "w-chat" => Some(JobKind::Chat),
            "w-wake" => Some(JobKind::Wake),
            "w-summary" => Some(JobKind::Summary),
            "w-report" => Some(JobKind::RobotReport),
            _ => None,
        }
    }

    fn key_owner() -> Value {
        json!({ "type": "key", "key_id": "k1", "person_id": "p1", "name": "telefon" })
    }

    #[test]
    fn an_api_job_with_our_pending_world_job_takes_our_kind_and_our_person() {
        for (world_job, kind) in [
            ("w-chat", JobKind::Chat),
            ("w-wake", JobKind::Wake),
            ("w-summary", JobKind::Summary),
            ("w-report", JobKind::RobotReport),
        ] {
            let p = plan(
                &job(json!({ "id": "j", "source": "api", "owner": key_owner(), "metadata": { "world_job": world_job, "world_kind": kind.as_str() } })),
                ours,
            );
            assert_eq!(
                p,
                Plan {
                    kind,
                    who: Who::Ours(world_job.into()),
                    parent: None
                }
            );
        }
    }

    #[test]
    fn an_api_job_without_a_match_is_another_apps_chat_owned_by_the_person_or_else_the_key() {
        let unmatched = plan(
            &job(json!({ "id": "j", "source": "api", "owner": key_owner(), "metadata": { "world_job": "w-old", "world_kind": "chat" } })),
            ours,
        );
        assert_eq!(
            unmatched,
            Plan {
                kind: JobKind::AppChat,
                who: Who::Person("p1".into()),
                parent: None
            }
        );
        let bare = plan(&job(json!({ "id": "j", "source": "api", "owner": { "type": "key", "key_id": "k9" } })), ours);
        assert_eq!(
            bare,
            Plan {
                kind: JobKind::AppChat,
                who: Who::Key("k9".into()),
                parent: None
            }
        );
    }

    #[test]
    fn chat_trigger_helper_and_wake_follow_the_source_table() {
        let chat = plan(
            &job(json!({ "id": "j", "source": "chat", "owner": { "type": "person", "person_id": "p2", "name": "Ada" } })),
            ours,
        );
        assert_eq!(
            chat,
            Plan {
                kind: JobKind::AppChat,
                who: Who::Person("p2".into()),
                parent: None
            }
        );
        let trigger = plan(
            &job(json!({ "id": "j", "source": "trigger", "owner": key_owner(), "trigger": { "id": "t", "name": "sabah" } })),
            ours,
        );
        assert_eq!(
            trigger,
            Plan {
                kind: JobKind::Trigger,
                who: Who::Person("p1".into()),
                parent: None
            }
        );
        let helper = plan(
            &job(
                json!({ "id": "j", "source": "helper", "owner": key_owner(), "helper": { "run_id": "r", "index": 0, "title": "araştır", "parent_job_id": "parent" } }),
            ),
            ours,
        );
        assert_eq!(
            helper,
            Plan {
                kind: JobKind::Helper,
                who: Who::Person("p1".into()),
                parent: Some("parent".into())
            }
        );
        let wake = plan(
            &job(json!({ "id": "j", "source": "wake", "owner": { "type": "profile", "name": "Ege" } })),
            ours,
        );
        assert_eq!(
            wake,
            Plan {
                kind: JobKind::BlackshardWake,
                who: Who::Profile,
                parent: None
            }
        );
    }

    #[test]
    fn robots_and_triggers_never_match_on_the_old_world_job_they_carry() {
        let old = json!({ "world_job": "w-chat", "world_kind": "chat" });
        let helper = plan(
            &job(json!({ "id": "j", "source": "helper", "owner": key_owner(), "metadata": old, "helper": { "parent_job_id": "x" } })),
            ours,
        );
        assert_eq!(helper.kind, JobKind::Helper);
        assert_eq!(helper.who, Who::Person("p1".into()));
        let trigger = plan(&job(json!({ "id": "j", "source": "trigger", "owner": key_owner(), "metadata": old })), ours);
        assert_eq!(trigger.kind, JobKind::Trigger);
        assert_eq!(trigger.who, Who::Person("p1".into()));
    }

    #[test]
    fn a_profile_owner_goes_to_the_world_that_shows_app_chats_and_no_owner_goes_nowhere() {
        assert_eq!(
            plan(&job(json!({ "id": "j", "source": "chat", "owner": { "type": "profile" } })), ours).who,
            Who::Profile
        );
        assert_eq!(
            plan(&job(json!({ "id": "j", "source": "chat", "owner": { "type": "person", "name": "Ada" } })), ours).who,
            Who::Nobody
        );
        assert_eq!(plan(&job(json!({ "id": "j", "source": "chat" })), ours).who, Who::Nobody);
        assert_eq!(
            plan(&job(json!({ "id": "j", "source": "mcp", "owner": key_owner() })), ours).kind,
            JobKind::AppChat
        );
    }

    #[test]
    fn only_world_kinds_can_be_ours() {
        assert_eq!(JobKind::world_kind("chat"), Some(JobKind::Chat));
        assert_eq!(JobKind::world_kind("robot_report"), Some(JobKind::RobotReport));
        assert_eq!(JobKind::world_kind("trigger"), None);
        assert_eq!(JobKind::world_kind("helper"), None);
    }

    #[test]
    fn only_a_wake_turn_waits_to_take_the_body_until_it_calls_something_that_needs_it() {
        assert!(defers_body(JobKind::Wake) && defers_body(JobKind::BlackshardWake));
        for kind in [
            JobKind::Chat,
            JobKind::RobotReport,
            JobKind::Trigger,
            JobKind::EngramReply,
            JobKind::AppChat,
            JobKind::Helper,
            JobKind::Summary,
            JobKind::Game,
        ] {
            assert!(!defers_body(kind), "{kind:?} takes its body up front");
        }
    }

    #[test]
    fn bodies_follow_the_kind_table_and_app_chats_need_the_setting() {
        assert_eq!(body_of(JobKind::Chat, false), Body::Agent);
        assert_eq!(body_of(JobKind::RobotReport, false), Body::Agent);
        assert_eq!(body_of(JobKind::Trigger, false), Body::Agent);
        assert_eq!(body_of(JobKind::Wake, false), Body::Agent);
        assert_eq!(body_of(JobKind::AppChat, false), Body::None);
        assert_eq!(body_of(JobKind::AppChat, true), Body::Agent);
        assert_eq!(body_of(JobKind::Helper, false), Body::Robot);
        assert_eq!(body_of(JobKind::Summary, true), Body::None);
        assert_eq!(
            body_of(JobKind::BlackshardWake, false),
            body_of(JobKind::Wake, false),
            "a wake has one body, whoever scheduled it"
        );
        assert_eq!(priority(&RULES, JobKind::BlackshardWake), priority(&RULES, JobKind::Wake));
    }

    #[test]
    fn only_a_higher_priority_takes_a_held_body_and_the_best_oldest_job_inherits_it() {
        assert!(takes_body(&RULES, None, JobKind::Wake));
        assert!(takes_body(&RULES, Some(JobKind::Trigger), JobKind::Chat));
        assert!(!takes_body(&RULES, Some(JobKind::Chat), JobKind::Trigger));
        assert!(
            !takes_body(&RULES, Some(JobKind::Chat), JobKind::RobotReport),
            "equal priority does not take it"
        );
        let running = vec![
            ("wake".to_string(), JobKind::Wake, 1),
            ("late".to_string(), JobKind::Trigger, 9),
            ("early".to_string(), JobKind::Trigger, 5),
        ];
        assert_eq!(successor(&RULES, &running), Some("early"));
        assert_eq!(successor(&RULES, &[]), None);
    }
}
