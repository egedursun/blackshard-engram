use std::sync::{Arc, Mutex};
use std::time::Duration;

use rmcp::model::{CallToolResult, ContentBlock as Content, Tool};
use serde_json::{json, Map, Value};
use tokio_util::sync::CancellationToken;

pub const MAX: usize = crate::rules::LOCAL.api_functions_max as usize;
const GRACE: Duration = Duration::from_millis(crate::rules::LOCAL.api_function_grace_ms as u64);

#[derive(Debug, Clone, PartialEq)]
pub struct Function {
    pub name: String,
    pub description: Option<String>,
    pub parameters: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Call {
    pub id: String,
    pub name: String,
    pub arguments: String,
}

impl Call {
    pub fn json(&self) -> Value {
        json!({ "id": self.id, "type": "function", "function": { "name": self.name, "arguments": self.arguments } })
    }
}

pub struct Functions {
    list: Vec<Function>,
    parallel: bool,
    calls: Mutex<Vec<Call>>,
    stop: CancellationToken,
}

pub fn valid_name(name: &str) -> bool {
    let length = name.chars().count();
    (1..=crate::rules::LOCAL.tool_name_chars as usize).contains(&length) && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn schema(parameters: &Map<String, Value>) -> Map<String, Value> {
    let mut schema = parameters.clone();
    schema.entry("type").or_insert_with(|| json!("object"));
    if schema.get("type") == Some(&json!("object")) {
        schema.entry("properties").or_insert_with(|| json!({}));
    }
    schema
}

impl Functions {
    pub fn new(list: Vec<Function>, parallel: bool, stop: CancellationToken) -> Arc<Self> {
        Arc::new(Self { list, parallel, calls: Mutex::new(Vec::new()), stop })
    }

    pub fn names(&self) -> Vec<String> {
        self.list.iter().map(|f| f.name.clone()).collect()
    }

    pub fn has(&self, name: &str) -> bool {
        self.list.iter().any(|f| f.name == name)
    }

    pub fn tools(&self) -> Vec<Tool> {
        self.list
            .iter()
            .map(|f| {
                let described = f.description.clone().filter(|d| !d.trim().is_empty()).unwrap_or_else(|| f.name.clone());
                let description = format!("{described}\n\n{}", crate::t!("ai.api.function_note"));
                Tool::new(f.name.clone(), description, Arc::new(schema(&f.parameters)))
            })
            .collect()
    }

    pub fn handed(&self) -> bool {
        !crate::state::lock(&self.calls).is_empty()
    }

    pub fn calls(&self) -> Vec<Call> {
        crate::state::lock(&self.calls).clone()
    }

    pub fn call(&self, name: &str, arguments: &Value) -> CallToolResult {
        let mut calls = crate::state::lock(&self.calls);
        if !self.parallel && !calls.is_empty() {
            return CallToolResult::error(vec![Content::text(crate::t!("ai.api.function_one"))]);
        }
        let first = calls.is_empty();
        let arguments = match arguments {
            Value::Object(_) => arguments.to_string(),
            _ => "{}".to_string(),
        };
        calls.push(Call { id: format!("call_{}", crate::chat::store::new_id()), name: name.to_string(), arguments });
        drop(calls);
        if first && !self.parallel {
            self.stop.cancel();
        } else if first {
            let stop = self.stop.clone();
            tokio::spawn(async move {
                tokio::select! {
                    _ = stop.cancelled() => {}
                    _ = tokio::time::sleep(GRACE) => stop.cancel(),
                }
            });
        }
        CallToolResult::success(vec![Content::text(crate::t!("ai.api.function_handed"))])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn weather() -> Function {
        Function { name: "get_weather".into(), description: Some("Hava durumu".into()), parameters: json!({ "type": "object", "properties": { "city": { "type": "string" } }, "required": ["city"] }).as_object().unwrap().clone() }
    }

    #[test]
    fn function_names_follow_what_every_engine_accepts() {
        assert!(valid_name("get_weather") && valid_name("a-b_9"));
        assert!(!valid_name("") && !valid_name("hava durumu") && !valid_name("şehir") && !valid_name("a.b"));
        assert!(!valid_name(&"x".repeat(crate::rules::LOCAL.tool_name_chars as usize + 1)), "the engines' own prefixes must still fit");
    }

    #[tokio::test]
    async fn the_first_call_hands_the_turn_back_and_parallel_calls_come_along() {
        let stop = CancellationToken::new();
        let functions = Functions::new(vec![weather()], true, stop.clone());
        assert!(!functions.handed());
        let tool = &functions.tools()[0];
        assert_eq!(tool.input_schema.get("required"), Some(&json!(["city"])));
        let first = functions.call("get_weather", &json!({ "city": "İzmir" }));
        assert_ne!(first.is_error, Some(true));
        assert!(!stop.is_cancelled(), "a short wait lets calls made at once join");
        functions.call("get_weather", &json!({ "city": "Bursa" }));
        tokio::time::timeout(Duration::from_secs(5), stop.cancelled()).await.expect("the turn ends after the wait");
        let calls = functions.calls();
        assert_eq!(calls.len(), 2);
        assert_eq!(serde_json::from_str::<Value>(&calls[0].arguments).unwrap()["city"], "İzmir");
        assert!(calls[0].id.starts_with("call_") && calls[0].id != calls[1].id);
        assert_eq!(calls[1].json()["function"]["name"], "get_weather");

        let stop = CancellationToken::new();
        let single = Functions::new(vec![weather()], false, stop.clone());
        single.call("get_weather", &json!("bozuk"));
        assert!(stop.is_cancelled(), "without parallel calls the turn ends at once");
        assert_eq!(single.call("get_weather", &json!({})).is_error, Some(true));
        assert_eq!(single.calls().len(), 1);
        assert_eq!(single.calls()[0].arguments, "{}");
        let bare = Functions::new(vec![Function { name: "ping".into(), description: None, parameters: Map::new() }], true, CancellationToken::new());
        assert_eq!(bare.tools()[0].input_schema.get("properties"), Some(&json!({})));
    }
}
