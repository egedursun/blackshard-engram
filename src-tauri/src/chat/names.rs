use std::collections::HashMap;

pub const MEMORY: &str = "memory";
pub const TOOLS: &str = "tools";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Style {
    Mcp,
    Grok,
}

#[derive(Clone, Debug, Default)]
pub struct ToolNames {
    server_of: HashMap<String, &'static str>,
}

impl ToolNames {
    pub fn new(memory: impl IntoIterator<Item = String>, tools: impl IntoIterator<Item = String>) -> Self {
        let mut server_of = HashMap::new();
        for name in tools {
            server_of.insert(name, TOOLS);
        }
        for name in memory {
            server_of.insert(name, MEMORY);
        }
        Self { server_of }
    }

    pub fn full(&self, name: &str, style: Style) -> Option<String> {
        let server = self.server_of.get(name)?;
        Some(match style {
            Style::Mcp => format!("mcp__{server}__{name}"),
            Style::Grok => format!("{server}__{name}"),
        })
    }

    pub fn engine_input(&self, mut input: super::engine::TurnInput, reminder: &str, style: Style) -> (super::engine::TurnInput, String) {
        input.text = self.qualify(&input.text, style);
        (input, self.qualify(reminder, style))
    }

    pub fn qualify(&self, text: &str, style: Style) -> String {
        if self.server_of.is_empty() {
            return text.to_string();
        }
        let mut out = String::with_capacity(text.len() + 256);
        let mut rest = text;
        while let Some(open) = rest.find('`') {
            out.push_str(&rest[..open]);
            let after = &rest[open + 1..];
            match after.find('`') {
                Some(close) => {
                    let inner = &after[..close];
                    match self.full(inner, style) {
                        Some(full) => {
                            out.push('`');
                            out.push_str(&full);
                            out.push('`');
                        }
                        None => {
                            out.push('`');
                            out.push_str(inner);
                            out.push('`');
                        }
                    }
                    rest = &after[close + 1..];
                }
                None => {
                    out.push_str(&rest[open..]);
                    rest = "";
                }
            }
        }
        out.push_str(rest);
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names() -> ToolNames {
        ToolNames::new(["find_people".to_string(), "memory_search".to_string()], ["memory_store".to_string(), "stay_silent".to_string(), "everything__echo".to_string()])
    }

    #[test]
    fn a_tool_named_in_backticks_gets_the_name_the_engine_shows() {
        let text = "Birini arıyorsan `find_people` kullan; not almak için `memory_store`. Susacaksan `stay_silent` çağır.";
        assert_eq!(names().qualify(text, Style::Mcp), "Birini arıyorsan `mcp__memory__find_people` kullan; not almak için `mcp__tools__memory_store`. Susacaksan `mcp__tools__stay_silent` çağır.");
        assert_eq!(names().qualify("`memory_search`'te ara", Style::Grok), "`memory__memory_search`'te ara");
        assert_eq!(names().qualify("`everything__echo`", Style::Mcp), "`mcp__tools__everything__echo`", "a connected server's tool keeps its own prefix under the tool server");
    }

    #[test]
    fn everything_else_is_left_exactly_as_written() {
        let text = "Kod: `ls -la`, kelime find_people backtick dışında, `bilinmeyen_arac`, tek ` işaret";
        assert_eq!(names().qualify(text, Style::Mcp), text);
        assert_eq!(ToolNames::default().qualify("`find_people`", Style::Mcp), "`find_people`");
        assert_eq!(names().qualify("`mcp__memory__find_people`", Style::Mcp), "`mcp__memory__find_people`", "an already full name is not qualified twice");
        assert_eq!(names().qualify("", Style::Grok), "");
    }
}
