use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

pub fn settings<T: Serialize + DeserializeOwned + Default>(raw: Option<&str>, valid: impl Fn(&T) -> bool) -> T {
    over(T::default(), raw, valid)
}

pub fn over<T: Serialize + DeserializeOwned>(base: T, raw: Option<&str>, valid: impl Fn(&T) -> bool) -> T {
    let Some(stored) = raw.and_then(|r| serde_json::from_str::<Value>(r).ok()) else { return base };
    let accept = |v: &Value| serde_json::from_value::<T>(v.clone()).is_ok_and(|t| valid(&t));
    if accept(&stored) {
        if let Ok(whole) = serde_json::from_value(stored.clone()) {
            return whole;
        }
    }
    let Value::Object(fields) = stored else { return base };
    let Ok(mut kept) = serde_json::to_value(&base) else { return base };
    let mut pending: Vec<(String, Value)> = fields.into_iter().collect();
    loop {
        let before = pending.len();
        pending.retain(|(key, value)| !absorb(&mut kept, std::slice::from_ref(key), value, &accept));
        if pending.is_empty() || pending.len() == before {
            break;
        }
    }
    serde_json::from_value(kept).unwrap_or(base)
}

fn absorb(kept: &mut Value, path: &[String], value: &Value, accept: &dyn Fn(&Value) -> bool) -> bool {
    let mut candidate = kept.clone();
    if let Some(slot) = slot(&mut candidate, path) {
        *slot = value.clone();
        if accept(&candidate) {
            *kept = candidate;
            return true;
        }
    }
    let (Value::Object(fields), Some(Value::Object(_))) = (value, slot(kept, path)) else { return false };
    let mut any = false;
    for (key, inner) in fields {
        let deeper: Vec<String> = path.iter().cloned().chain([key.clone()]).collect();
        any |= absorb(kept, &deeper, inner, accept);
    }
    any
}

fn slot<'a>(root: &'a mut Value, path: &[String]) -> Option<&'a mut Value> {
    let (last, parents) = path.split_last()?;
    let mut node = root;
    for key in parents {
        node = node.as_object_mut()?.get_mut(key)?;
    }
    Some(node.as_object_mut()?.entry(last.clone()).or_insert(Value::Null))
}

pub fn list<T: DeserializeOwned>(raw: Option<&str>) -> Vec<T> {
    raw.and_then(|r| serde_json::from_str::<Value>(r).ok()).map(items).unwrap_or_default()
}

pub fn items<T: DeserializeOwned>(value: Value) -> Vec<T> {
    match value {
        Value::Array(items) => items.into_iter().filter_map(|item| serde_json::from_value(item).ok()).collect(),
        _ => Vec::new(),
    }
}

pub fn values(raw: &str) -> Vec<Value> {
    if let Ok(Value::Array(all)) = serde_json::from_str::<Value>(raw) {
        return all;
    }
    let Some(mut rest) = raw.trim_start().strip_prefix('[') else { return Vec::new() };
    let mut out = Vec::new();
    loop {
        rest = rest.trim_start();
        let mut stream = serde_json::Deserializer::from_str(rest).into_iter::<Value>();
        let Some(Ok(value)) = stream.next() else { break };
        out.push(value);
        rest = rest[stream.byte_offset()..].trim_start();
        match rest.strip_prefix(',') {
            Some(next) => rest = next,
            None => break,
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use serde::{Deserialize, Serialize};

    #[derive(Serialize, Deserialize, Debug, PartialEq)]
    #[serde(default)]
    struct Sample {
        name: String,
        limit: u32,
        mode: Mode,
        inner: Inner,
    }

    #[derive(Serialize, Deserialize, Debug, PartialEq, Default)]
    #[serde(default)]
    struct Inner {
        on: bool,
        hours: u32,
    }

    #[derive(Serialize, Deserialize, Debug, PartialEq, Default)]
    enum Mode {
        #[default]
        Ask,
        Auto,
    }

    impl Default for Sample {
        fn default() -> Self {
            Sample { name: "default".into(), limit: 10, mode: Mode::Ask, inner: Inner::default() }
        }
    }

    #[test]
    fn one_broken_field_or_entry_only_loses_itself() {
        let kept: Sample = super::settings(Some(r#"{"name":"mine","limit":500,"mode":"Removed","inner":{"on":true,"hours":"bad"}}"#), |s: &Sample| s.limit <= 100);
        assert_eq!(kept, Sample { name: "mine".into(), limit: 10, mode: Mode::Ask, inner: Inner { on: true, hours: 0 } });
        let whole: Sample = super::settings(Some(r#"{"name":"mine","limit":50,"mode":"Auto"}"#), |_| true);
        assert_eq!(whole, Sample { name: "mine".into(), limit: 50, mode: Mode::Auto, inner: Inner::default() });
        let list: Vec<Sample> = super::list(Some(r#"[{"name":"a"},{"limit":"bad"},{"name":"c"}]"#));
        assert_eq!(list.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["a", "c"]);
        assert_eq!(super::values(r#"[{"a":1}, {"b":2}, {"c":"#).len(), 2);
    }
}
