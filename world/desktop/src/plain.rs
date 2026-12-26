pub const LIMIT: usize = 160;

fn strip_links(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let chars: Vec<char> = line.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let image = chars[i] == '!' && chars.get(i + 1) == Some(&'[');
        let start = if image { i + 1 } else { i };
        if chars[start] == '[' {
            if let Some(close) = chars[start + 1..].iter().position(|&c| c == ']').map(|p| p + start + 1) {
                if chars.get(close + 1) == Some(&'(') {
                    if let Some(end) = chars[close + 2..].iter().position(|&c| c == ')').map(|p| p + close + 2) {
                        out.extend(&chars[start + 1..close]);
                        i = end + 1;
                        continue;
                    }
                }
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

fn strip_tags(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut inside = false;
    for c in line.chars() {
        match c {
            '<' => inside = true,
            '>' if inside => inside = false,
            _ if !inside => out.push(c),
            _ => {}
        }
    }
    out
}

fn underscores(line: &str) -> String {
    let chars: Vec<char> = line.chars().collect();
    let mut out = String::with_capacity(line.len());
    let mut i = 0;
    while i < chars.len() {
        if chars[i] != '_' {
            out.push(chars[i]);
            i += 1;
            continue;
        }
        let start = i;
        while i < chars.len() && chars[i] == '_' {
            i += 1;
        }
        let inside = start > 0 && chars[start - 1].is_alphanumeric() && chars.get(i).is_some_and(|c| c.is_alphanumeric());
        if inside {
            out.extend(&chars[start..i]);
        }
    }
    out
}

pub fn plain(markdown: &str) -> String {
    let mut words: Vec<String> = Vec::new();
    for raw in markdown.lines() {
        let line = raw.trim();
        if line.starts_with("```") || line.starts_with("~~~") || line.chars().all(|c| matches!(c, '-' | '*' | '_' | '=' | ' ')) && line.len() >= 3 {
            continue;
        }
        let line = line.trim_start_matches('>').trim_start();
        let line = line.trim_start_matches('#').trim_start();
        let line = if let Some(rest) = line.strip_prefix("- ").or_else(|| line.strip_prefix("* ")).or_else(|| line.strip_prefix("+ ")) {
            rest
        } else {
            line
        };
        let line = match line.split_once(". ") {
            Some((n, rest)) if !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()) => rest,
            _ => line,
        };
        let line = strip_tags(&strip_links(line));
        let line = underscores(&line);
        let line: String = line.chars().filter(|c| !matches!(c, '*' | '`' | '~' | '|')).collect();
        let line = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if !line.is_empty() {
            words.push(line);
        }
    }
    clip(&words.join(" "), LIMIT)
}

pub fn clip(text: &str, max: usize) -> String {
    let text = text.trim();
    if text.chars().count() <= max {
        return text.to_string();
    }
    let cut: String = text.chars().take(max.saturating_sub(1)).collect();
    format!("{}\u{2026}", cut.trim_end())
}
