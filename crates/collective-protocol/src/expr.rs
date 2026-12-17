use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FieldKind {
    Text,
    Keyword,
    Number,
    Date,
}

pub const META_FIELDS: &[(&str, FieldKind)] = &[
    ("title", FieldKind::Text),
    ("content", FieldKind::Text),
    ("caption", FieldKind::Text),
    ("source", FieldKind::Keyword),
    ("lang", FieldKind::Keyword),
    ("kind", FieldKind::Keyword),
    ("record_id", FieldKind::Keyword),
    ("record_key", FieldKind::Keyword),
    ("chunk_index", FieldKind::Number),
    ("chunk_count", FieldKind::Number),
    ("token_count", FieldKind::Number),
    ("word_count", FieldKind::Number),
    ("section_code", FieldKind::Keyword),
    ("section_title", FieldKind::Text),
    ("question_group", FieldKind::Keyword),
    ("writing_category", FieldKind::Keyword),
    ("writing_platform", FieldKind::Keyword),
    ("writing_source", FieldKind::Keyword),
    ("event_date", FieldKind::Date),
    ("event_end", FieldKind::Date),
    ("event_precision", FieldKind::Keyword),
    ("event_year", FieldKind::Number),
    ("event_time", FieldKind::Keyword),
    ("participants", FieldKind::Text),
    ("origin", FieldKind::Keyword),
    ("teller_name", FieldKind::Text),
    ("teller_id", FieldKind::Keyword),
    ("photo_id", FieldKind::Keyword),
    ("photo_ids", FieldKind::Keyword),
    ("photo_captions", FieldKind::Text),
    ("owner_kind", FieldKind::Keyword),
    ("taken_on", FieldKind::Date),
    ("mime", FieldKind::Keyword),
    ("updated_at", FieldKind::Date),
    ("prestige", FieldKind::Number),
    ("raters", FieldKind::Number),
    ("description", FieldKind::Text),
];

pub fn meta_kind(name: &str) -> Option<FieldKind> {
    META_FIELDS.iter().find(|(n, _)| *n == name).map(|(_, k)| *k)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Target {
    Any,
    Field(u16),
    Meta(String),
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Value {
    Word(String),
    Phrase(String),
    Everything,
    Range { min: Option<String>, max: Option<String>, min_inclusive: bool, max_inclusive: bool },
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Expr {
    Term { value: Value, target: Target },
    And(Vec<Expr>),
    Or(Vec<Expr>),
    Not(Box<Expr>),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ParseError {
    pub at: usize,
    pub problem: Problem,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Problem {
    Empty,
    TooLong,
    Unclosed(char),
    Unexpected(String),
    UnknownField(String),
    RangeNeedsField,
    RangeOnText(String),
    BadRange(String),
    OnlyNot,
}

impl std::fmt::Display for ParseError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let what = match &self.problem {
            Problem::Empty => "the expression is empty".to_string(),
            Problem::TooLong => format!("the expression is longer than {} characters", crate::discovery::MAX_EXPRESSION_CHARS),
            Problem::Unclosed(c) => format!("'{c}' is never closed"),
            Problem::Unexpected(t) => format!("'{t}' is not expected here"),
            Problem::UnknownField(n) => format!("'{n}' is not a field id or a field of the catalog"),
            Problem::RangeNeedsField => "a range needs a number or date field, for example 2015..2018[event_year]".to_string(),
            Problem::RangeOnText(n) => format!("'{n}' holds text; ranges only work on number and date fields"),
            Problem::BadRange(t) => format!("'{t}' is not a range; write a..b, >=a, <=b, >a or <b"),
            Problem::OnlyNot => "an expression can't be only NOT; say what to find too".to_string(),
        };
        write!(f, "{what} (character {})", self.at + 1)
    }
}

pub const PRESTIGE: &str = "prestige";

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bound {
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub min_inclusive: bool,
    pub max_inclusive: bool,
}

impl Bound {
    pub fn holds(&self, value: f64) -> bool {
        let above = match self.min {
            Some(m) if self.min_inclusive => value >= m,
            Some(m) => value > m,
            None => true,
        };
        let below = match self.max {
            Some(m) if self.max_inclusive => value <= m,
            Some(m) => value < m,
            None => true,
        };
        above && below
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PersonProblem {
    InsideOrNot,
    NotANumber(String),
    Alone,
}

impl std::fmt::Display for PersonProblem {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PersonProblem::InsideOrNot => write!(f, "prestige belongs to the person, not to a passage: use it as a criterion of its own or joined with AND, never inside OR or NOT"),
            PersonProblem::NotANumber(t) => write!(f, "'{t}' is not a prestige; prestige is a number from 1 to 5, for example >=4[prestige]"),
            PersonProblem::Alone => write!(f, "prestige only narrows people found by other criteria; add at least one criterion that searches their fields"),
        }
    }
}

fn mentions_prestige(expr: &Expr) -> bool {
    match expr {
        Expr::Term { target: Target::Meta(name), .. } => name == PRESTIGE,
        Expr::Term { .. } => false,
        Expr::And(items) | Expr::Or(items) => items.iter().any(mentions_prestige),
        Expr::Not(inner) => mentions_prestige(inner),
    }
}

fn number(text: &Option<String>) -> Result<Option<f64>, PersonProblem> {
    match text {
        None => Ok(None),
        Some(t) => t.trim().replace(',', ".").parse::<f64>().map(Some).map_err(|_| PersonProblem::NotANumber(t.clone())),
    }
}

fn bound_of(value: &Value) -> Result<Bound, PersonProblem> {
    match value {
        Value::Everything => Ok(Bound { min: None, max: None, min_inclusive: true, max_inclusive: true }),
        Value::Word(t) | Value::Phrase(t) => {
            let exact = number(&Some(t.clone()))?;
            Ok(Bound { min: exact, max: exact, min_inclusive: true, max_inclusive: true })
        }
        Value::Range { min, max, min_inclusive, max_inclusive } => Ok(Bound { min: number(min)?, max: number(max)?, min_inclusive: *min_inclusive, max_inclusive: *max_inclusive }),
    }
}

pub fn split_person(expr: &Expr) -> Result<(Option<Expr>, Vec<Bound>), PersonProblem> {
    match expr {
        Expr::Term { value, target: Target::Meta(name) } if name == PRESTIGE => Ok((None, vec![bound_of(value)?])),
        Expr::And(items) => {
            let mut rest = Vec::new();
            let mut bounds = Vec::new();
            for item in items {
                let (kept, found) = split_person(item)?;
                rest.extend(kept);
                bounds.extend(found);
            }
            let rest = match rest.len() {
                0 => None,
                1 => rest.pop(),
                _ => Some(Expr::And(rest)),
            };
            Ok((rest, bounds))
        }
        other if mentions_prestige(other) => Err(PersonProblem::InsideOrNot),
        other => Ok((Some(other.clone()), Vec::new())),
    }
}

pub fn ranks_by_prestige(expr: &Expr) -> Result<bool, PersonProblem> {
    match expr {
        Expr::Term { target: Target::Meta(name), .. } if name == PRESTIGE => Ok(true),
        other if mentions_prestige(other) => Err(PersonProblem::InsideOrNot),
        _ => Ok(false),
    }
}

pub fn split_all(criteria: &[Expr]) -> Result<(Vec<Expr>, Vec<Bound>), PersonProblem> {
    let mut kept = Vec::new();
    let mut bounds = Vec::new();
    for criterion in criteria {
        let (rest, found) = split_person(criterion)?;
        kept.extend(rest);
        bounds.extend(found);
    }
    if kept.is_empty() && !bounds.is_empty() {
        return Err(PersonProblem::Alone);
    }
    Ok((kept, bounds))
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Token {
    Open,
    Close,
    And,
    Or,
    Not,
    Word(String, Option<String>),
    Phrase(String, Option<String>),
}

fn operator(word: &str) -> Option<Token> {
    match word {
        "AND" | "VE" | "&&" => Some(Token::And),
        "OR" | "VEYA" | "||" => Some(Token::Or),
        "NOT" | "DEĞİL" | "DEGIL" | "!" => Some(Token::Not),
        _ => None,
    }
}

fn lex(text: &str) -> Result<Vec<(usize, Token)>, ParseError> {
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let mut out = Vec::new();
    let mut i = 0;
    let field = |i: &mut usize| -> Result<Option<String>, ParseError> {
        if *i < chars.len() && chars[*i].1 == '[' {
            let start = chars[*i].0;
            let mut name = String::new();
            *i += 1;
            while *i < chars.len() && chars[*i].1 != ']' {
                name.push(chars[*i].1);
                *i += 1;
            }
            if *i >= chars.len() {
                return Err(ParseError { at: start, problem: Problem::Unclosed('[') });
            }
            *i += 1;
            return Ok(Some(name.trim().to_string()));
        }
        Ok(None)
    };
    while i < chars.len() {
        let (at, c) = chars[i];
        match c {
            c if c.is_whitespace() => i += 1,
            '(' => {
                out.push((at, Token::Open));
                i += 1;
            }
            ')' => {
                out.push((at, Token::Close));
                i += 1;
            }
            '"' => {
                let mut phrase = String::new();
                i += 1;
                while i < chars.len() && chars[i].1 != '"' {
                    phrase.push(chars[i].1);
                    i += 1;
                }
                if i >= chars.len() {
                    return Err(ParseError { at, problem: Problem::Unclosed('"') });
                }
                i += 1;
                let f = field(&mut i)?;
                out.push((at, Token::Phrase(phrase.trim().to_string(), f)));
            }
            '[' | ']' => return Err(ParseError { at, problem: Problem::Unexpected(c.to_string()) }),
            _ => {
                let mut word = String::new();
                while i < chars.len() && !chars[i].1.is_whitespace() && !matches!(chars[i].1, '(' | ')' | '"' | '[' | ']') {
                    word.push(chars[i].1);
                    i += 1;
                }
                let f = field(&mut i)?;
                match (operator(&word), &f) {
                    (Some(op), None) => out.push((at, op)),
                    _ => {
                        if let Some(rest) = word.strip_prefix('-').filter(|r| !r.is_empty() && f.is_none() && !r.starts_with(|c: char| c.is_ascii_digit())) {
                            out.push((at, Token::Not));
                            out.push((at + 1, Token::Word(rest.to_string(), None)));
                        } else {
                            out.push((at, Token::Word(word, f)));
                        }
                    }
                }
            }
        }
    }
    Ok(out)
}

fn target_of(name: Option<&str>, at: usize) -> Result<Target, ParseError> {
    let Some(name) = name else { return Ok(Target::Any) };
    if name.is_empty() || name == "*" {
        return Ok(Target::Any);
    }
    if let Ok(id) = name.trim_start_matches(['f', 'F']).parse::<u16>() {
        if name.bytes().all(|b| b.is_ascii_digit()) || (name.len() > 1 && name.starts_with(['f', 'F'])) {
            return Ok(Target::Field(id));
        }
    }
    let lower = name.to_ascii_lowercase();
    if meta_kind(&lower).is_some() {
        return Ok(Target::Meta(lower));
    }
    Err(ParseError { at, problem: Problem::UnknownField(name.to_string()) })
}

fn range_of(word: &str) -> Option<Value> {
    let bound = |s: &str| (!s.is_empty()).then(|| s.to_string());
    if let Some((a, b)) = word.split_once("..") {
        if a.is_empty() && b.is_empty() {
            return None;
        }
        return Some(Value::Range { min: bound(a), max: bound(b), min_inclusive: true, max_inclusive: true });
    }
    for (prefix, lower, inclusive) in [(">=", true, true), ("<=", false, true), (">", true, false), ("<", false, false)] {
        if let Some(rest) = word.strip_prefix(prefix) {
            if rest.is_empty() {
                return None;
            }
            return Some(if lower { Value::Range { min: bound(rest), max: None, min_inclusive: inclusive, max_inclusive: true } } else { Value::Range { min: None, max: bound(rest), min_inclusive: true, max_inclusive: inclusive } });
        }
    }
    None
}

fn looks_like_range(word: &str) -> bool {
    word.contains("..") || word.starts_with(['>', '<'])
}

fn term(at: usize, token: Token) -> Result<Expr, ParseError> {
    match token {
        Token::Phrase(text, field) => {
            let target = target_of(field.as_deref(), at)?;
            if text.is_empty() {
                return Err(ParseError { at, problem: Problem::Empty });
            }
            Ok(Expr::Term { value: Value::Phrase(text), target })
        }
        Token::Word(word, field) => {
            let target = target_of(field.as_deref(), at)?;
            if word == "*" {
                return Ok(Expr::Term { value: Value::Everything, target });
            }
            if looks_like_range(&word) {
                let range = range_of(&word).ok_or_else(|| ParseError { at, problem: Problem::BadRange(word.clone()) })?;
                return match &target {
                    Target::Meta(name) if matches!(meta_kind(name), Some(FieldKind::Number | FieldKind::Date)) => Ok(Expr::Term { value: range, target }),
                    Target::Meta(name) => Err(ParseError { at, problem: Problem::RangeOnText(name.clone()) }),
                    _ => Err(ParseError { at, problem: Problem::RangeNeedsField }),
                };
            }
            Ok(Expr::Term { value: Value::Word(word), target })
        }
        other => Err(ParseError { at, problem: Problem::Unexpected(describe(&other)) }),
    }
}

fn describe(token: &Token) -> String {
    match token {
        Token::Open => "(".into(),
        Token::Close => ")".into(),
        Token::And => "AND".into(),
        Token::Or => "OR".into(),
        Token::Not => "NOT".into(),
        Token::Word(w, _) => w.clone(),
        Token::Phrase(p, _) => format!("\"{p}\""),
    }
}

struct Parser {
    tokens: Vec<(usize, Token)>,
    pos: usize,
    end: usize,
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.pos).map(|(_, t)| t)
    }

    fn at(&self) -> usize {
        self.tokens.get(self.pos).map(|(a, _)| *a).unwrap_or(self.end)
    }

    fn or(&mut self) -> Result<Expr, ParseError> {
        let mut parts = vec![self.and()?];
        while self.peek() == Some(&Token::Or) {
            self.pos += 1;
            parts.push(self.and()?);
        }
        Ok(if parts.len() == 1 { parts.pop().expect("one part") } else { Expr::Or(parts) })
    }

    fn and(&mut self) -> Result<Expr, ParseError> {
        let mut parts = vec![self.unary()?];
        loop {
            match self.peek() {
                Some(Token::And) => {
                    self.pos += 1;
                    parts.push(self.unary()?);
                }
                Some(Token::Open | Token::Not | Token::Word(..) | Token::Phrase(..)) => parts.push(self.unary()?),
                _ => break,
            }
        }
        Ok(if parts.len() == 1 { parts.pop().expect("one part") } else { Expr::And(parts) })
    }

    fn unary(&mut self) -> Result<Expr, ParseError> {
        let at = self.at();
        match self.tokens.get(self.pos).cloned() {
            None => Err(ParseError { at, problem: Problem::Empty }),
            Some((_, Token::Not)) => {
                self.pos += 1;
                Ok(Expr::Not(Box::new(self.unary()?)))
            }
            Some((_, Token::Open)) => {
                self.pos += 1;
                let inner = self.or()?;
                if self.peek() != Some(&Token::Close) {
                    return Err(ParseError { at, problem: Problem::Unclosed('(') });
                }
                self.pos += 1;
                Ok(inner)
            }
            Some((at, token)) => {
                self.pos += 1;
                term(at, token)
            }
        }
    }
}

fn positive(expr: &Expr) -> bool {
    match expr {
        Expr::Term { .. } => true,
        Expr::Not(_) => false,
        Expr::And(parts) => parts.iter().any(positive),
        Expr::Or(parts) => parts.iter().all(positive),
    }
}

pub fn parse(text: &str) -> Result<Expr, ParseError> {
    if text.chars().count() > crate::discovery::MAX_EXPRESSION_CHARS {
        return Err(ParseError { at: 0, problem: Problem::TooLong });
    }
    let tokens = lex(text)?;
    if tokens.is_empty() {
        return Err(ParseError { at: 0, problem: Problem::Empty });
    }
    let mut parser = Parser { tokens, pos: 0, end: text.len() };
    let expr = parser.or()?;
    if let Some((at, token)) = parser.tokens.get(parser.pos) {
        return Err(ParseError { at: *at, problem: Problem::Unexpected(describe(token)) });
    }
    if !positive(&expr) {
        return Err(ParseError { at: 0, problem: Problem::OnlyNot });
    }
    Ok(expr)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn word(w: &str, target: Target) -> Expr {
        Expr::Term { value: Value::Word(w.into()), target }
    }

    #[test]
    fn fields_phrases_and_operators_read_the_way_the_catalog_describes_them() {
        assert_eq!(parse("rust[57]").unwrap(), word("rust", Target::Field(57)));
        assert_eq!(parse("rust[f57]").unwrap(), word("rust", Target::Field(57)));
        assert_eq!(parse("\"machine learning\"[kind]").unwrap(), Expr::Term { value: Value::Phrase("machine learning".into()), target: Target::Meta("kind".into()) });
        assert_eq!(parse("*[12]").unwrap(), Expr::Term { value: Value::Everything, target: Target::Field(12) });
        assert_eq!(parse("a b").unwrap(), Expr::And(vec![word("a", Target::Any), word("b", Target::Any)]), "words next to each other must all match");
        assert_eq!(parse("a OR b c").unwrap(), Expr::Or(vec![word("a", Target::Any), Expr::And(vec![word("b", Target::Any), word("c", Target::Any)])]), "AND binds tighter than OR");
        assert_eq!(parse("(a VEYA b) VE DEĞİL c").unwrap(), Expr::And(vec![Expr::Or(vec![word("a", Target::Any), word("b", Target::Any)]), Expr::Not(Box::new(word("c", Target::Any)))]));
        assert_eq!(parse("a -b").unwrap(), Expr::And(vec![word("a", Target::Any), Expr::Not(Box::new(word("b", Target::Any)))]));
    }

    #[test]
    fn ranges_work_only_on_number_and_date_fields() {
        assert_eq!(parse("2015..2018[event_year]").unwrap(), Expr::Term { value: Value::Range { min: Some("2015".into()), max: Some("2018".into()), min_inclusive: true, max_inclusive: true }, target: Target::Meta("event_year".into()) });
        assert_eq!(parse(">=4[prestige]").unwrap(), Expr::Term { value: Value::Range { min: Some("4".into()), max: None, min_inclusive: true, max_inclusive: true }, target: Target::Meta("prestige".into()) });
        assert_eq!(parse("2015..2018").unwrap_err().problem, Problem::RangeNeedsField);
        assert_eq!(parse("a..b[kind]").unwrap_err().problem, Problem::RangeOnText("kind".into()));
        assert_eq!(parse(">[event_year]").unwrap_err().problem, Problem::BadRange(">".into()));
    }

    #[test]
    fn prestige_is_taken_out_of_the_passages_and_kept_for_the_person() {
        let (rest, bounds) = split_person(&parse("rust[57] AND >=4[prestige]").unwrap()).unwrap();
        assert_eq!(rest, Some(parse("rust[57]").unwrap()));
        assert!(bounds.len() == 1 && bounds[0].holds(4.0) && bounds[0].holds(4.6) && !bounds[0].holds(3.99));
        let (rest, bounds) = split_person(&parse("3..4,5[prestige]").unwrap()).unwrap();
        assert!(rest.is_none() && bounds[0].holds(4.5) && !bounds[0].holds(4.6));
        assert_eq!(split_person(&parse("rust[57] OR >=4[prestige]").unwrap()), Err(PersonProblem::InsideOrNot));
        assert_eq!(split_person(&parse("rust[57] AND NOT >=4[prestige]").unwrap()), Err(PersonProblem::InsideOrNot));
        assert_eq!(split_all(&[parse(">=4[prestige]").unwrap()]), Err(PersonProblem::Alone), "prestige can't find people on its own");
        let (kept, bounds) = split_all(&[parse("rust[57]").unwrap(), parse(">=4[prestige]").unwrap()]).unwrap();
        assert_eq!((kept.len(), bounds.len()), (1, 1));
        assert_eq!(ranks_by_prestige(&parse("*[prestige]").unwrap()), Ok(true));
        assert_eq!(ranks_by_prestige(&parse("rust[57]").unwrap()), Ok(false));
        assert!(Bound { min: None, max: None, min_inclusive: true, max_inclusive: true }.holds(1.0), "*[prestige] keeps anyone who has one");
    }

    #[test]
    fn mistakes_name_what_is_wrong_and_where() {
        assert_eq!(parse("").unwrap_err().problem, Problem::Empty);
        assert_eq!(parse("rust[nope]").unwrap_err(), ParseError { at: 0, problem: Problem::UnknownField("nope".into()) });
        assert_eq!(parse("(a b").unwrap_err().problem, Problem::Unclosed('('));
        assert_eq!(parse("\"open").unwrap_err().problem, Problem::Unclosed('"'));
        assert_eq!(parse("a[kind").unwrap_err().problem, Problem::Unclosed('['));
        assert_eq!(parse("a )").unwrap_err().problem, Problem::Unexpected(")".into()));
        assert_eq!(parse("NOT a").unwrap_err().problem, Problem::OnlyNot);
        assert!(parse("NOT a").unwrap_err().to_string().contains("only NOT"));
        assert!(parse(&"a ".repeat(1500)).is_err());
    }
}
