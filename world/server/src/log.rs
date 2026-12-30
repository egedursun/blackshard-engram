use serde_json::{Map, Value};

pub trait Sink: Send + Sync {
    fn line(&self, text: String);
}

pub struct Stderr;

impl Sink for Stderr {
    fn line(&self, text: String) {
        eprintln!("{text}");
    }
}

#[cfg(test)]
#[derive(Default)]
pub struct Memory(pub std::sync::Mutex<Vec<String>>);

#[cfg(test)]
impl Memory {
    pub fn all(&self) -> String {
        self.0.lock().unwrap().join("\n")
    }
}

#[cfg(test)]
impl Sink for Memory {
    fn line(&self, text: String) {
        self.0.lock().unwrap().push(text);
    }
}

pub enum Field<'a> {
    Id(&'a str),
    Num(i64),
    Word(&'static str),
    // Code text from the screen (an error message, a stack line, a mesh name): letters, digits and a few code
    // punctuation marks only, at most TEXT_CHARS of them, so nothing typed by a person can pass through.
    Text(&'a str),
}

pub const TEXT_CHARS: usize = 240;

pub fn code_text(text: &str) -> String {
    text.chars()
        .map(|c| if c == '\n' || c == '\t' { ' ' } else { c })
        .filter(|c| c.is_ascii_alphanumeric() || " ._:/()'#=<>+-,|@[]".contains(*c))
        .take(TEXT_CHARS)
        .collect()
}

pub fn write(sink: &dyn Sink, event: &'static str, fields: &[(&'static str, Field)]) {
    let mut line = Map::new();
    for (name, field) in fields {
        let value = match field {
            Field::Id(id) => Value::from(id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect::<String>()),
            Field::Num(n) => Value::from(*n),
            Field::Word(w) => Value::from(*w),
            Field::Text(t) => Value::from(code_text(t)),
        };
        line.insert((*name).into(), value);
    }
    line.insert("at".into(), Value::from(crate::db::now_ms()));
    line.insert("event".into(), Value::from(event));
    sink.line(Value::Object(line).to_string());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_carries_only_ids_numbers_and_fixed_words() {
        let sink = Memory::default();
        write(
            &sink,
            "hook",
            &[
                ("job", Field::Id("0f5e-11 ab\"c")),
                ("ms", Field::Num(12)),
                ("tool", Field::Word("hook_tool_start")),
            ],
        );
        let line: Value = serde_json::from_str(&sink.all()).unwrap();
        assert_eq!(line["event"], "hook");
        assert_eq!(line["job"], "0f5e-11abc");
        assert_eq!(line["ms"], 12);
        assert_eq!(line["tool"], "hook_tool_start");
        let sink = Memory::default();
        write(&sink, "kept", &[("event", Field::Word("lost"))]);
        assert!(sink.all().contains("\"event\":\"kept\""));
    }
}
