use std::collections::HashMap;

use serde_json::Value;

use crate::protocol::JobKind;
use crate::rules::{AGENT_TOOL_PREFIX, CODEX_PREFIX, EXTERNAL_MARK, PLASMA_CORE};
use crate::text::Code;

pub const ITEM_TOOLS: &[(&str, &[&str])] = &[
    (
        "orb_cabinet",
        &["ListIndexTool", "IndexMappingTool", "SearchIndexTool", "MsearchTool", "CountTool"],
    ),
    ("orb_bench", &["life_save", "life_update", "life_forget"]),
    ("hologram", &["find_people", "read_person", "speaker_set", "person_update"]),
    ("scan_cabin", &["see_own_face", "see_own_body"]),
    ("light_table", &["search_photos", "list_photos", "view_photos"]),
    ("magnet_board", &["image_search", "image_list", "image_view"]),
    ("mail_tube", &["received_search", "received_list", "received_read", "file_send"]),
    ("microfilm", &["doc_outline", "doc_search", "doc_read"]),
    (
        "editing_desk",
        &["listen_audio", "describe_video", "describe_audio", "search_video", "search_audio"],
    ),
    (
        "dna_helix",
        &[
            "dna_overview",
            "dna_traits",
            "dna_health_risks",
            "dna_clinvar",
            "dna_drug_response",
            "dna_lookup",
        ],
    ),
    ("drawing_table", &["draw", "drawing_search", "drawing_list", "drawing_view"]),
    ("synthesizer", &["compose", "song_search", "song_list", "song_open"]),
    ("kanban", &["task_create", "task_update", "task_list"]),
    (
        "switch_panel",
        &["trigger_create", "trigger_update", "trigger_list", "trigger_history", "trigger_delete"],
    ),
    ("robot_station", &["agent_run"]),
    (
        "hacker_station",
        &[
            "shell_run",
            "shell_output",
            "shell_stop",
            "file_view",
            "file_create",
            "file_str_replace",
            "file_insert",
            "file_move",
            "file_delete",
            "file_open",
            "computer",
            "web_search",
            "web_fetch",
        ],
    ),
    (
        "obsidian_table",
        &[
            "engram_search",
            "engram_inspect",
            "engram_card",
            "engram_contact",
            "engram_save",
            "engram_list",
            "engram_delete",
            "engram_block",
            "engram_offer_make",
            "engram_offer_deliver",
            "engram_offer_accept",
            "engram_offer_decline",
            "engram_room_open",
            "engram_room_ask",
        ],
    ),
];

pub const ARTIFACT_TOOLS: [&str; 6] = [
    "artifact_create",
    "artifact_view",
    "artifact_str_replace",
    "artifact_insert",
    "artifact_list",
    "artifact_export",
];
pub const TYPEWRITER: &str = "typewriter";
pub const WHITEBOARD: &str = "whiteboard";
pub const BOARD_KINDS: [&str; 5] = ["code", "html", "svg", "slides", "sheet"];
pub const PHONE_TOOLS: [&str; 5] = ["ask_user", "stay_silent", "reach_out", "reach_out_list", "proactive_update"];
pub const PARENT_MESSAGE: &str = "parent_message";
pub const RESULT_PAGE: &str = "result_page";
pub const EXTERNAL_ANIM: &str = "external_mcp";
pub const CODEX_ANIM: &str = "codex";
pub const WORLD_PHONE: [(&str, &str); 2] = [("chat_history", "reach_out_list"), ("wake_settings", "proactive_update")];

pub fn agent_in_place(tool: &str) -> bool {
    tool.starts_with(AGENT_TOOL_PREFIX) && tool != crate::robots::AGENT_RUN
}

pub fn phone_of(tool: &str) -> Option<&'static str> {
    WORLD_PHONE.iter().find(|(t, _)| *t == tool).map(|(_, anim)| *anim)
}
pub const DENIED_IN_WORLD: [(&str, Code); 3] = [
    ("reach_out", Code::DenyReachOut),
    ("reach_out_list", Code::DenyReachOutList),
    ("proactive_update", Code::DenyProactiveUpdate),
];

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Rule {
    Item { kind: &'static str, anim: String },
    Codex { kind: &'static str, anim: String },
    InPlace { anim: String },
    Continue,
    Deny(Code),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Mapped {
    pub rule: Rule,
    pub unknown: bool,
}

impl Mapped {
    pub fn item(&self) -> Option<&'static str> {
        match &self.rule {
            Rule::Item { kind, .. } | Rule::Codex { kind, .. } => Some(kind),
            _ => None,
        }
    }
}

pub fn item_of(tool: &str) -> Option<&'static str> {
    ITEM_TOOLS.iter().find(|(_, tools)| tools.contains(&tool)).map(|(kind, _)| *kind)
}

pub fn artifact_kind(input: &Value, artifacts: &HashMap<String, String>) -> Option<String> {
    if let Some(kind) = input.get("kind").and_then(Value::as_str) {
        return Some(kind.to_string());
    }
    let id = input.get("id").and_then(Value::as_str)?;
    artifacts.get(id).cloned()
}

pub fn desk_of(kind: Option<&str>) -> &'static str {
    match kind {
        Some(k) if BOARD_KINDS.contains(&k) => WHITEBOARD,
        _ => TYPEWRITER,
    }
}

pub fn map(name: &str, input: &Value, job: JobKind, artifacts: &HashMap<String, String>) -> Mapped {
    let known = |rule| Mapped { rule, unknown: false };
    if matches!(job, JobKind::Chat | JobKind::Wake | JobKind::RobotReport) {
        if let Some((_, code)) = DENIED_IN_WORLD.iter().find(|(t, _)| *t == name) {
            return known(Rule::Deny(*code));
        }
    }
    if name == RESULT_PAGE {
        return known(Rule::Continue);
    }
    if let Some(anim) = phone_of(name) {
        return known(Rule::InPlace { anim: anim.to_string() });
    }
    if name == crate::living::LIVE && job != JobKind::Helper && !crate::living::robot_chores(input).is_empty() {
        if let Some(kind) = item_of(crate::robots::AGENT_RUN) {
            return known(Rule::Item {
                kind,
                anim: crate::robots::AGENT_RUN.to_string(),
            });
        }
    }
    if [crate::living::LIVE, crate::living::ACTIVITY, crate::minigames::TOOL].contains(&name) {
        return known(Rule::Continue);
    }
    if PHONE_TOOLS.contains(&name) || agent_in_place(name) || name == PARENT_MESSAGE {
        return known(Rule::InPlace { anim: name.to_string() });
    }
    if ARTIFACT_TOOLS.contains(&name) {
        let kind = if name == "artifact_list" { None } else { artifact_kind(input, artifacts) };
        let desk = desk_of(kind.as_deref());
        return known(Rule::Item {
            kind: desk,
            anim: format!("{name}.{desk}"),
        });
    }
    if let Some(kind) = item_of(name) {
        return known(Rule::Item { kind, anim: name.to_string() });
    }
    if name.starts_with(CODEX_PREFIX) {
        return known(Rule::Codex {
            kind: "hacker_station",
            anim: CODEX_ANIM.to_string(),
        });
    }
    let external = name.contains(EXTERNAL_MARK);
    Mapped {
        rule: Rule::Item {
            kind: PLASMA_CORE,
            anim: EXTERNAL_ANIM.to_string(),
        },
        unknown: !external,
    }
}

pub fn learn_artifacts(result: &str, artifacts: &mut HashMap<String, String>) {
    fn walk(value: &Value, artifacts: &mut HashMap<String, String>) {
        match value {
            Value::Object(map) => {
                if let (Some(id), Some(kind)) = (map.get("id").and_then(Value::as_str), map.get("kind").and_then(Value::as_str)) {
                    artifacts.insert(id.to_string(), kind.to_string());
                }
                map.values().for_each(|v| walk(v, artifacts));
            }
            Value::Array(list) => list.iter().for_each(|v| walk(v, artifacts)),
            _ => {}
        }
    }
    match serde_json::from_str::<Value>(result) {
        Ok(value) => walk(&value, artifacts),
        Err(_) => {
            for part in result.split("\"id\":").skip(1) {
                let Some(id) = part.trim_start().strip_prefix('"').and_then(|r| r.split('"').next()) else {
                    continue;
                };
                let object = part.split('}').next().unwrap_or("");
                let Some(kind) = object
                    .split("\"kind\":")
                    .nth(1)
                    .and_then(|k| k.trim_start().strip_prefix('"'))
                    .and_then(|k| k.split('"').next())
                else {
                    continue;
                };
                artifacts.insert(id.to_string(), kind.to_string());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::RULES;
    use serde_json::json;

    fn rule(name: &str, input: Value, job: JobKind) -> Rule {
        map(name, &input, job, &HashMap::new()).rule
    }

    fn every_tool() -> Vec<&'static str> {
        let mut all: Vec<&'static str> = ITEM_TOOLS.iter().flat_map(|(_, t)| t.iter().copied()).collect();
        all.extend(ARTIFACT_TOOLS);
        all.extend(PHONE_TOOLS);
        all.push(PARENT_MESSAGE);
        all
    }

    #[test]
    fn item_tools_walk_to_their_item_and_agent_run_to_the_robot_station() {
        assert_eq!(
            rule("web_search", json!({}), JobKind::Chat),
            Rule::Item {
                kind: "hacker_station",
                anim: "web_search".into()
            }
        );
        assert_eq!(
            rule("SearchIndexTool", json!({}), JobKind::Helper),
            Rule::Item {
                kind: "orb_cabinet",
                anim: "SearchIndexTool".into()
            }
        );
        assert_eq!(
            rule("agent_run", json!({}), JobKind::Chat),
            Rule::Item {
                kind: "robot_station",
                anim: "agent_run".into()
            }
        );
        assert_eq!(
            every_tool().len(),
            every_tool().iter().collect::<std::collections::HashSet<_>>().len(),
            "every tool is mapped once"
        );
    }

    #[test]
    fn handing_a_chore_to_a_robot_walks_to_the_robot_station_like_agent_run_and_other_live_calls_stay_put() {
        let station = Rule::Item {
            kind: "robot_station",
            anim: "agent_run".into(),
        };
        let chores = json!({ "activities": [{ "type": "dishes", "robot": true }, { "type": "trash", "robot": true }] });
        for job in [JobKind::Chat, JobKind::Wake, JobKind::RobotReport, JobKind::Trigger] {
            assert_eq!(rule("live", chores.clone(), job), station, "{job:?}");
        }
        assert_eq!(
            rule(
                "live",
                json!({ "activities": [{ "type": "coffee" }, { "type": "sweep", "robot": true }] }),
                JobKind::Chat
            ),
            station
        );
        assert_eq!(rule("live", json!({ "activities": [{ "type": "sweep" }] }), JobKind::Chat), Rule::Continue);
        assert_eq!(
            rule("live", json!({ "activities": [{ "type": "coffee", "robot": true }] }), JobKind::Chat),
            Rule::Continue
        );
        assert_eq!(
            rule("live", chores, JobKind::Helper),
            Rule::Continue,
            "a helper's live is refused where it stands"
        );
        assert_eq!(rule("agent_run", json!({}), JobKind::Chat), station);
    }

    #[test]
    fn phones_other_agent_tools_and_parent_message_play_in_place_and_result_page_continues() {
        for name in [
            "ask_user",
            "stay_silent",
            "agent_wait",
            "agent_stop",
            "agent_message",
            "agent_list",
            "agent_status",
            "parent_message",
        ] {
            assert_eq!(rule(name, json!({}), JobKind::Trigger), Rule::InPlace { anim: name.into() }, "{name}");
        }
        assert!(agent_in_place("agent_cancel_all") && !agent_in_place("agent_run") && !agent_in_place("takvim__agent_wait"));
        assert_eq!(rule("result_page", json!({ "id": "x" }), JobKind::Chat), Rule::Continue);
        for name in ["live", "activity"] {
            assert_eq!(rule(name, json!({}), JobKind::Chat), Rule::Continue, "{name} plays nothing and goes nowhere");
        }
    }

    #[test]
    fn another_servers_tools_named_like_the_worlds_own_go_to_the_plasma_core() {
        for name in ["takvim__chat_history", "takvim__live", "takvim__activity", "takvim__wake_settings"] {
            let mapped = map(name, &json!({}), JobKind::Chat, &HashMap::new());
            assert_eq!(
                mapped,
                Mapped {
                    rule: Rule::Item {
                        kind: PLASMA_CORE,
                        anim: EXTERNAL_ANIM.into()
                    },
                    unknown: false
                },
                "{name}"
            );
        }
    }

    #[test]
    fn chat_history_plays_the_phones_reach_out_list_and_wake_settings_its_proactive_update() {
        for job in [JobKind::Chat, JobKind::Helper, JobKind::Trigger] {
            assert_eq!(rule("chat_history", json!({}), job), Rule::InPlace { anim: "reach_out_list".into() });
            assert_eq!(
                rule("wake_settings", json!({}), job),
                Rule::InPlace {
                    anim: "proactive_update".into()
                }
            );
        }
        let mapped = map("chat_history", &json!({}), JobKind::Chat, &HashMap::new());
        assert!(!mapped.unknown && mapped.item().is_none());
        for (_, anim) in WORLD_PHONE {
            assert!(crate::anims::get(anim).is_some_and(|a| a.group == "tool"), "{anim}");
        }
    }

    #[test]
    fn world_writing_tools_are_denied_only_in_world_jobs() {
        for job in [JobKind::Chat, JobKind::Wake, JobKind::RobotReport] {
            assert_eq!(rule("reach_out", json!({}), job), Rule::Deny(Code::DenyReachOut));
            assert_eq!(rule("reach_out_list", json!({}), job), Rule::Deny(Code::DenyReachOutList));
            assert_eq!(rule("proactive_update", json!({}), job), Rule::Deny(Code::DenyProactiveUpdate));
        }
        for job in [JobKind::AppChat, JobKind::Trigger, JobKind::Helper, JobKind::BlackshardWake] {
            assert_eq!(rule("reach_out", json!({}), job), Rule::InPlace { anim: "reach_out".into() });
        }
    }

    #[test]
    fn outside_tools_and_unknown_built_ins_go_to_the_plasma_core_and_codex_tools_to_the_hacker_station() {
        let outside = map("takvim__events", &json!({}), JobKind::Chat, &HashMap::new());
        assert_eq!((outside.item(), outside.unknown), (Some("plasma_core"), false));
        let unknown = map("brand_new", &json!({}), JobKind::Chat, &HashMap::new());
        assert_eq!((unknown.item(), unknown.unknown), (Some("plasma_core"), true));
        assert_eq!(
            rule("codex_shell", json!({}), JobKind::AppChat),
            Rule::Codex {
                kind: "hacker_station",
                anim: CODEX_ANIM.into()
            }
        );
    }

    #[test]
    fn artifacts_go_to_the_typewriter_or_the_board_by_kind() {
        let mut known = HashMap::new();
        assert_eq!(
            map("artifact_create", &json!({ "kind": "document" }), JobKind::Chat, &known).item(),
            Some(TYPEWRITER)
        );
        for kind in BOARD_KINDS {
            assert_eq!(
                map("artifact_create", &json!({ "kind": kind }), JobKind::Chat, &known).item(),
                Some(WHITEBOARD),
                "{kind}"
            );
        }
        assert_eq!(
            map("artifact_view", &json!({ "id": "a1" }), JobKind::Chat, &known).item(),
            Some(TYPEWRITER),
            "unknown kinds use the typewriter"
        );
        learn_artifacts(&json!({ "artifact": { "id": "a1", "kind": "sheet" } }).to_string(), &mut known);
        learn_artifacts(
            &json!({ "total": 2, "artifacts": [{ "id": "a2", "kind": "code" }, { "id": "a3", "kind": "document" }] }).to_string(),
            &mut known,
        );
        learn_artifacts(
            "{\"artifact\":{\"id\":\"a4\",\"title\":\"x\",\"kind\":\"svg\",\"lines\":3}, \"text\": \"cut off",
            &mut known,
        );
        assert_eq!(
            map("artifact_view", &json!({ "id": "a1" }), JobKind::Chat, &known).rule,
            Rule::Item {
                kind: WHITEBOARD,
                anim: "artifact_view.whiteboard".into()
            }
        );
        assert_eq!(map("artifact_export", &json!({ "id": "a2" }), JobKind::Chat, &known).item(), Some(WHITEBOARD));
        assert_eq!(map("artifact_insert", &json!({ "id": "a3" }), JobKind::Chat, &known).item(), Some(TYPEWRITER));
        assert_eq!(
            map("artifact_str_replace", &json!({ "id": "a4" }), JobKind::Chat, &known).item(),
            Some(WHITEBOARD)
        );
        assert_eq!(
            map("artifact_list", &json!({ "kind": "code" }), JobKind::Chat, &known).item(),
            Some(TYPEWRITER),
            "artifact_list uses the typewriter"
        );
    }

    #[test]
    fn acceptance_30_every_ek_b_tool_has_a_timed_animation_and_every_item_is_in_the_layout() {
        assert_eq!(
            crate::anims::problems(crate::anims::all(), RULES.tool_turn_min_ms, RULES.tool_turn_max_ms),
            Vec::<String>::new()
        );
        let mut anims: Vec<String> = Vec::new();
        for name in every_tool() {
            match map(name, &json!({}), JobKind::Trigger, &HashMap::new()).rule {
                Rule::Item { anim, .. } | Rule::Codex { anim, .. } | Rule::InPlace { anim } => anims.push(anim),
                other => panic!("{name}: {other:?}"),
            }
        }
        for name in ARTIFACT_TOOLS {
            for desk in [TYPEWRITER, WHITEBOARD] {
                anims.push(format!("{name}.{desk}"));
            }
        }
        anims.extend([EXTERNAL_ANIM.to_string(), CODEX_ANIM.to_string()]);
        for id in anims {
            let a = crate::anims::get(&id).unwrap_or_else(|| panic!("no animation for {id}"));
            assert_eq!(a.group, "tool", "{id}");
            let turn = crate::anims::timing(&id).first_ms - (a.enter.unwrap_or(0.0) * 1000.0).round() as i64;
            assert!(
                (RULES.tool_turn_min_ms as i64..=RULES.tool_turn_max_ms as i64).contains(&turn),
                "{id}: {turn} ms"
            );
            if let Some(item) = a.item.as_deref().filter(|i| *i != "in_place") {
                assert!(crate::layout::house().copies_of(item).next().is_some(), "{id}: {item} is not in the layout");
            }
        }
        for general in crate::anims::GENERAL {
            assert!(crate::anims::get(general).is_some_and(|a| a.group == "general"), "{general}");
        }
    }
}
