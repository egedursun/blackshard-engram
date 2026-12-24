use tauri::State;

use super::common::{blocking, now_ms, validate_id};
use crate::error::AppResult;
use crate::people::PersonRow;
use crate::state::AppState;
use crate::style::Overview;
use crate::writing::{self, WritingDto};

fn valid_writing(id: &str) -> AppResult<()> {
    validate_id(id, || crate::t!("core.commands.writing.invalid_id"))
}

#[crate::command]
pub async fn style_overview(state: State<'_, AppState>) -> AppResult<Overview> {
    let tenant = state.active_data()?;
    blocking(move || crate::style::overview(&*tenant.conn()?, now_ms())).await
}

#[crate::command]
pub async fn writing_recipients_get(state: State<'_, AppState>, id: String) -> AppResult<Vec<PersonRow>> {
    let tenant = state.active_data()?;
    valid_writing(&id)?;
    blocking(move || writing::recipients(&*tenant.conn()?, &id)).await
}

#[crate::command]
pub async fn writing_recipients_set(state: State<'_, AppState>, id: String, person_ids: Vec<String>) -> AppResult<Vec<PersonRow>> {
    let tenant = state.active_data()?;
    valid_writing(&id)?;
    blocking(move || writing::set_recipients(&*tenant.conn()?, &id, &person_ids)).await
}

#[crate::command]
pub async fn writing_style_set(state: State<'_, AppState>, id: String, channel: Option<String>, target: Option<String>) -> AppResult<WritingDto> {
    let tenant = state.active_data()?;
    valid_writing(&id)?;
    blocking(move || {
        let row = writing::set_style(&*tenant.conn()?, &id, channel.as_deref(), target.as_deref(), "owner")?;
        row.map(WritingDto::from).ok_or_else(|| crate::error::AppError::Validation(crate::t!("core.writing.not_found")))
    })
    .await
}

#[cfg(test)]
mod tests {
    mod integration {
        use serde_json::json;

        use crate::testdir::{Ipc, Signed};

        #[test]
        fn the_style_commands_show_the_matrix_and_keep_a_writings_recipients_and_route() {
            let signed = Signed::new("style-commands");
            let ipc = Ipc::new(&signed.state, tauri::generate_handler![super::super::style_overview, super::super::writing_recipients_get, super::super::writing_recipients_set, super::super::writing_style_set]);
            let data = signed.data();
            let (writing, person) = {
                let conn = data.conn().unwrap();
                let input = crate::writing::WritingInput { category: "diger".into(), title: None, platform: None, written_on: None, body: "Bir.\n\nİki.".into(), source_name: None, source_kind: None, source_format: None, links: Vec::new() };
                let id = crate::commands::common::new_id();
                crate::writing::insert(&conn, &id, &crate::writing::clean(input, None).unwrap(), 1).unwrap();
                let person = crate::people::create(&conn, &crate::people::PersonInput { name: "Cem".into(), rol: Some("alt".into()), yakinlik: Some("yakin".into()), ..Default::default() }, "manual", 1).unwrap();
                (id, person)
            };
            let overview = ipc.call("style_overview", json!({})).unwrap();
            assert_eq!(overview["cells"].as_array().unwrap().len(), 12);
            assert_eq!(overview["self"], json!({ "paragraphs": 0, "sends": false, "units": 0, "needed": 0, "sampled": false }));
            let alt = overview["cells"].as_array().unwrap().iter().find(|c| c["rol"] == "alt" && c["yakinlik"] == "yakin").unwrap().clone();
            assert_eq!(alt["people"], json!(1));
            let set = ipc.call("writing_recipients_set", json!({ "id": writing, "personIds": [person, "f".repeat(32)] })).unwrap();
            assert_eq!(set.as_array().unwrap().iter().map(|p| p["id"].as_str().unwrap().to_string()).collect::<Vec<_>>(), vec![person.clone()]);
            assert_eq!(ipc.call("writing_recipients_get", json!({ "id": writing })).unwrap(), set);
            let routed = ipc.call("writing_style_set", json!({ "id": writing, "channel": "chat", "target": "recipient" })).unwrap();
            assert_eq!((routed["styleChannel"].as_str(), routed["styleTarget"].as_str(), routed["styleBy"].as_str()), (Some("chat"), Some("recipient"), Some("owner")));
            assert!(ipc.call("writing_style_set", json!({ "id": writing, "channel": "mektup", "target": null })).is_err());
            assert!(ipc.call("writing_recipients_get", json!({ "id": "kisa" })).is_err(), "a malformed id is refused");
            assert!(ipc.call("writing_style_set", json!({ "id": "0".repeat(32), "channel": null, "target": null })).is_err());
            signed.state.sign_out().unwrap();
            assert!(ipc.call("style_overview", json!({})).is_err(), "nothing without a profile on screen");
        }
    }
}
