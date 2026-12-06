pub const VIEW_CHARS: usize = 30_000;
const CONTEXT_LINES: usize = 3;

#[derive(Debug, PartialEq, Eq)]
pub enum EditError {
    Empty,
    NotFound,
    Ambiguous { count: usize, lines: Vec<usize> },
    PastEnd { total: usize },
    OutOfRange { total: usize },
}

#[derive(Debug)]
pub struct Edit {
    pub text: String,
    pub first_line: usize,
    pub last_line: usize,
}

fn lines_of(text: &str) -> Vec<&str> {
    if text.is_empty() {
        return Vec::new();
    }
    let mut lines: Vec<&str> = text.split('\n').collect();
    if text.ends_with('\n') {
        lines.pop();
    }
    lines
}

pub fn line_count(text: &str) -> usize {
    lines_of(text).len()
}

fn line_at(text: &str, byte: usize) -> usize {
    text[..byte].matches('\n').count() + 1
}

pub fn replace(text: &str, old: &str, new: &str) -> Result<Edit, EditError> {
    if old.is_empty() {
        return Err(EditError::Empty);
    }
    let found: Vec<usize> = text.match_indices(old).map(|(i, _)| i).collect();
    match found.as_slice() {
        [] => Err(EditError::NotFound),
        [at] => {
            let updated = format!("{}{}{}", &text[..*at], new, &text[at + old.len()..]);
            let first_line = line_at(&updated, *at);
            Ok(Edit { first_line, last_line: first_line + new.matches('\n').count(), text: updated })
        }
        many => Err(EditError::Ambiguous { count: many.len(), lines: many.iter().take(20).map(|i| line_at(text, *i)).collect() }),
    }
}

pub fn insert(text: &str, after_line: usize, addition: &str) -> Result<Edit, EditError> {
    let total = line_count(text);
    if after_line > total {
        return Err(EditError::PastEnd { total });
    }
    let mut lines: Vec<&str> = if text.is_empty() { Vec::new() } else { text.split('\n').collect() };
    let added: Vec<&str> = addition.split('\n').collect();
    let count = added.len();
    lines.splice(after_line..after_line, added);
    Ok(Edit { text: lines.join("\n"), first_line: after_line + 1, last_line: after_line + count })
}

pub fn numbered(lines: &[&str], first: usize) -> String {
    let width = (first + lines.len()).to_string().len().max(4);
    lines.iter().enumerate().map(|(i, l)| format!("{:>width$}\t{l}", first + i)).collect::<Vec<_>>().join("\n")
}

pub fn around(text: &str, first: usize, last: usize) -> String {
    let lines: Vec<&str> = text.split('\n').collect();
    let start = first.saturating_sub(CONTEXT_LINES + 1);
    let end = (last + CONTEXT_LINES).min(lines.len());
    numbered(&lines[start..end], start + 1)
}

pub struct View {
    pub start: usize,
    pub stop: usize,
    pub end: usize,
    pub total: usize,
    pub text: String,
    pub cut_line: Option<usize>,
}

impl View {
    pub fn lines_label(&self) -> String {
        if self.total == 0 {
            "0 of 0".into()
        } else {
            format!("{}-{} of {}", self.start, self.stop, self.total)
        }
    }

    pub fn cut_note(&self) -> Option<String> {
        self.cut_line.map(|line| format!("Line {line} is longer than {VIEW_CHARS} characters and was cut there. Change it with a str_replace on a short part that appears only once."))
    }

    pub fn continue_note(&self) -> Option<String> {
        (self.stop < self.end).then(|| format!("Shown up to line {}; continue with view_range [{}, {}].", self.stop, self.stop + 1, if self.end == self.total { -1 } else { self.end as i64 }))
    }
}

pub fn view(text: &str, range: Option<(i64, i64)>) -> Result<View, EditError> {
    let lines = lines_of(text);
    let total = lines.len();
    if total == 0 {
        return Ok(View { start: 0, stop: 0, end: 0, total, text: String::new(), cut_line: None });
    }
    let (start, end) = match range {
        Some((s, e)) => {
            let s = s.max(1) as usize;
            let e = if e < 0 { total } else { (e as usize).min(total) };
            if s > total || e < s {
                return Err(EditError::OutOfRange { total });
            }
            (s, e)
        }
        None => (1, total),
    };
    let mut shown = 0usize;
    let mut stop = start - 1;
    for line in &lines[start - 1..end] {
        let size = line.chars().count() + 8;
        if stop >= start && shown + size > VIEW_CHARS {
            break;
        }
        shown += size;
        stop += 1;
    }
    let mut cut_line = None;
    let picked: Vec<String> = lines[start - 1..stop]
        .iter()
        .enumerate()
        .map(|(i, line)| {
            if line.chars().count() > VIEW_CHARS {
                cut_line = Some(start + i);
                line.chars().take(VIEW_CHARS).collect()
            } else {
                line.to_string()
            }
        })
        .collect();
    let refs: Vec<&str> = picked.iter().map(String::as_str).collect();
    Ok(View { start, stop, end, total, text: numbered(&refs, start), cut_line })
}

pub fn view_range(args: &serde_json::Value) -> Option<(i64, i64)> {
    let list = args.get("view_range")?.as_array()?;
    let parse = |v: &serde_json::Value| v.as_i64().or_else(|| v.as_str()?.trim().parse().ok());
    let start = parse(list.first()?)?;
    let end = list.get(1).and_then(parse).unwrap_or(-1);
    Some((start, end))
}

pub fn clip(text: &str, limit: usize) -> (String, bool) {
    let total = text.chars().count();
    if total <= limit {
        return (text.to_string(), false);
    }
    let head: String = text.chars().take(limit / 2).collect();
    let tail: String = text.chars().skip(total - limit / 2).collect();
    (format!("{head}\n\n[… {} characters cut from the middle …]\n\n{tail}", total - limit), true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edits_are_exact_unique_and_report_their_lines() {
        assert_eq!(replace("a\nb\na", "a", "c").unwrap_err(), EditError::Ambiguous { count: 2, lines: vec![1, 3] });
        assert_eq!(replace("a", "x", "y").unwrap_err(), EditError::NotFound);
        let done = replace("bir\niki\nüç", "iki", "iki\nbuçuk").unwrap();
        assert_eq!((done.text.as_str(), done.first_line, done.last_line), ("bir\niki\nbuçuk\nüç", 2, 3));
        assert_eq!(insert("a\nb", 0, "x").unwrap().text, "x\na\nb");
        assert_eq!(insert("a\nb", 3, "x").unwrap_err(), EditError::PastEnd { total: 2 });
        let long: String = (1..=5000).map(|i| format!("satır {i}")).collect::<Vec<_>>().join("\n");
        let shown = view(&long, None).unwrap();
        assert!(shown.stop < 5000 && shown.continue_note().unwrap().contains(&format!("[{}, -1]", shown.stop + 1)));
        let wide = "x".repeat(VIEW_CHARS * 2);
        assert_eq!(view(&wide, None).unwrap().cut_line, Some(1));
        assert!(clip(&"y".repeat(100), 40).1);
        assert_eq!(line_count("süt\nekmek\nerik\n"), 3, "a final line break doesn't make an extra line");
        assert_eq!(insert("a\nb\n", 2, "c").unwrap().text, "a\nb\nc\n");
        assert_eq!(view("a\nb\n", None).unwrap().total, 2);
    }
}
