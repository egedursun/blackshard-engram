use std::collections::HashMap;
use std::io::Write;

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", content = "value", rename_all = "lowercase")]
pub enum V {
    Empty,
    Number(f64),
    Text(String),
    Bool(bool),
    Error(String),
}

impl V {
    fn number(&self) -> Result<f64, V> {
        match self {
            V::Empty => Ok(0.0),
            V::Number(n) => Ok(*n),
            V::Bool(b) => Ok(if *b { 1.0 } else { 0.0 }),
            V::Text(t) => t.trim().parse::<f64>().map_err(|_| V::Error("#VALUE!".into())),
            V::Error(_) => Err(self.clone()),
        }
    }

    fn text(&self) -> Result<String, V> {
        match self {
            V::Empty => Ok(String::new()),
            V::Number(n) => Ok(format_number(*n)),
            V::Text(t) => Ok(t.clone()),
            V::Bool(b) => Ok(if *b { "TRUE".into() } else { "FALSE".into() }),
            V::Error(_) => Err(self.clone()),
        }
    }

    fn truth(&self) -> Result<bool, V> {
        match self {
            V::Bool(b) => Ok(*b),
            V::Error(_) => Err(self.clone()),
            V::Text(t) if t.eq_ignore_ascii_case("true") => Ok(true),
            V::Text(t) if t.eq_ignore_ascii_case("false") => Ok(false),
            other => other.number().map(|n| n != 0.0),
        }
    }

    pub fn display(&self) -> String {
        match self {
            V::Empty => String::new(),
            V::Number(n) => format_number(*n),
            V::Text(t) => t.clone(),
            V::Bool(b) => if *b { "TRUE".into() } else { "FALSE".into() },
            V::Error(e) => e.clone(),
        }
    }
}

fn format_number(n: f64) -> String {
    if n.fract() == 0.0 && n.abs() < 1e15 {
        format!("{}", n as i64)
    } else {
        let s = format!("{:.10}", n);
        s.trim_end_matches('0').trim_end_matches('.').to_string()
    }
}

pub fn delimiter(text: &str) -> char {
    let first = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    let (mut commas, mut semicolons, mut quoted, mut depth) = (0, 0, false, 0i32);
    for c in first.chars() {
        match c {
            '"' => quoted = !quoted,
            '(' if !quoted => depth += 1,
            ')' if !quoted => depth -= 1,
            ',' if !quoted && depth <= 0 => commas += 1,
            ';' if !quoted && depth <= 0 => semicolons += 1,
            _ => {}
        }
    }
    if semicolons > commas { ';' } else { ',' }
}

pub fn parse_csv(text: &str) -> Vec<Vec<String>> {
    parse_with(text, delimiter(text))
}

fn parse_with(text: &str, delimiter: char) -> Vec<Vec<String>> {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut cell = String::new();
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    let mut touched = false;
    while let Some(c) = chars.next() {
        touched = true;
        if quoted {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    cell.push('"');
                    chars.next();
                } else {
                    quoted = false;
                }
            } else {
                cell.push(c);
            }
            continue;
        }
        match c {
            '"' if cell.is_empty() => quoted = true,
            c if c == delimiter => row.push(std::mem::take(&mut cell)),
            '\r' => {}
            '\n' => {
                row.push(std::mem::take(&mut cell));
                rows.push(std::mem::take(&mut row));
                touched = false;
            }
            _ => cell.push(c),
        }
    }
    if touched || !cell.is_empty() || !row.is_empty() {
        row.push(cell);
        rows.push(row);
    }
    rows
}

pub fn to_csv(rows: &[Vec<String>]) -> String {
    write_with(rows, ',')
}

fn write_with(rows: &[Vec<String>], delimiter: char) -> String {
    rows.iter()
        .map(|row| {
            row.iter()
                .map(|cell| if cell.contains([delimiter, '"', '\n', '\r']) || cell.starts_with(' ') || cell.ends_with(' ') { format!("\"{}\"", cell.replace('"', "\"\"")) } else { cell.clone() })
                .collect::<Vec<_>>()
                .join(&delimiter.to_string())
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn set_cell(text: &str, row: usize, col: usize, value: &str) -> String {
    let split = delimiter(text);
    let mut rows = parse_with(text, split);
    while rows.len() <= row {
        rows.push(Vec::new());
    }
    let width = rows.iter().map(Vec::len).max().unwrap_or(0).max(col + 1);
    for r in rows.iter_mut() {
        if r.len() < width && !r.is_empty() {
            r.resize(width, String::new());
        }
    }
    if rows[row].len() < width {
        rows[row].resize(width, String::new());
    }
    rows[row][col] = value.replace(['\r', '\n'], " ");
    while rows.last().is_some_and(|r| r.iter().all(|c| c.is_empty())) {
        rows.pop();
    }
    write_with(&rows, split)
}

pub fn column_name(mut index: usize) -> String {
    let mut name = String::new();
    loop {
        name.insert(0, (b'A' + (index % 26) as u8) as char);
        if index < 26 {
            break;
        }
        index = index / 26 - 1;
    }
    name
}

fn parse_ref(text: &str) -> Option<(usize, usize)> {
    let t = text.replace('$', "").to_ascii_uppercase();
    let split = t.find(|c: char| c.is_ascii_digit())?;
    let (letters, digits) = t.split_at(split);
    if letters.is_empty() || !letters.chars().all(|c| c.is_ascii_uppercase()) || !digits.chars().all(|c| c.is_ascii_digit()) || letters.len() > 3 {
        return None;
    }
    let col = letters.chars().fold(0usize, |acc, c| acc * 26 + (c as usize - 'A' as usize + 1)) - 1;
    let row: usize = digits.parse().ok()?;
    (row >= 1).then_some((row - 1, col))
}

#[derive(Debug, Clone, PartialEq)]
enum Tok {
    Num(f64),
    Str(String),
    Ident(String),
    Op(String),
    Open,
    Close,
    Sep,
}

fn tokens(src: &str) -> Result<Vec<Tok>, String> {
    let chars: Vec<char> = src.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
        } else if c.is_ascii_digit() || (c == '.' && chars.get(i + 1).is_some_and(|d| d.is_ascii_digit())) {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                i += 1;
            }
            if i < chars.len() && (chars[i] == 'e' || chars[i] == 'E') && chars.get(i + 1).is_some_and(|d| d.is_ascii_digit() || *d == '-' || *d == '+') {
                i += 2;
                while i < chars.len() && chars[i].is_ascii_digit() {
                    i += 1;
                }
            }
            let text: String = chars[start..i].iter().collect();
            out.push(Tok::Num(text.parse().map_err(|_| "#VALUE!".to_string())?));
        } else if c == '"' {
            let mut s = String::new();
            i += 1;
            loop {
                match chars.get(i) {
                    None => return Err("#VALUE!".into()),
                    Some('"') if chars.get(i + 1) == Some(&'"') => {
                        s.push('"');
                        i += 2;
                    }
                    Some('"') => {
                        i += 1;
                        break;
                    }
                    Some(ch) => {
                        s.push(*ch);
                        i += 1;
                    }
                }
            }
            out.push(Tok::Str(s));
        } else if c.is_ascii_alphabetic() || c == '$' || c == '_' {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '$' || chars[i] == '_' || chars[i] == '.' || chars[i] == ':') {
                i += 1;
            }
            out.push(Tok::Ident(chars[start..i].iter().collect()));
        } else if c == '(' {
            out.push(Tok::Open);
            i += 1;
        } else if c == ')' {
            out.push(Tok::Close);
            i += 1;
        } else if c == ',' || c == ';' {
            out.push(Tok::Sep);
            i += 1;
        } else {
            let two: String = chars[i..chars.len().min(i + 2)].iter().collect();
            if ["<=", ">=", "<>"].contains(&two.as_str()) {
                out.push(Tok::Op(two));
                i += 2;
            } else if "+-*/^&=<>%".contains(c) {
                out.push(Tok::Op(c.to_string()));
                i += 1;
            } else {
                return Err("#NAME?".into());
            }
        }
    }
    Ok(out)
}

#[derive(Debug, Clone)]
enum Expr {
    Value(V),
    Cell(usize, usize),
    Range((usize, usize), (usize, usize)),
    Unary(String, Box<Expr>),
    Binary(String, Box<Expr>, Box<Expr>),
    Call(String, Vec<Expr>),
    Percent(Box<Expr>),
}

struct Parser {
    toks: Vec<Tok>,
    at: usize,
}

impl Parser {
    fn peek(&self) -> Option<&Tok> {
        self.toks.get(self.at)
    }

    fn next(&mut self) -> Option<Tok> {
        let t = self.toks.get(self.at).cloned();
        self.at += 1;
        t
    }

    fn binding(op: &str) -> Option<u8> {
        Some(match op {
            "=" | "<>" | "<" | ">" | "<=" | ">=" => 1,
            "&" => 2,
            "+" | "-" => 3,
            "*" | "/" => 4,
            "^" => 5,
            _ => return None,
        })
    }

    fn expr(&mut self, min: u8) -> Result<Expr, String> {
        let mut left = self.unary()?;
        while let Some(Tok::Op(op)) = self.peek().cloned() {
            if op == "%" {
                self.next();
                left = Expr::Percent(Box::new(left));
                continue;
            }
            let Some(power) = Self::binding(&op) else { break };
            if power < min {
                break;
            }
            self.next();
            let right = self.expr(if op == "^" { power } else { power + 1 })?;
            left = Expr::Binary(op, Box::new(left), Box::new(right));
        }
        Ok(left)
    }

    fn unary(&mut self) -> Result<Expr, String> {
        if let Some(Tok::Op(op)) = self.peek().cloned() {
            if op == "-" || op == "+" {
                self.next();
                let inner = self.unary()?;
                return Ok(Expr::Unary(op, Box::new(inner)));
            }
        }
        self.primary()
    }

    fn primary(&mut self) -> Result<Expr, String> {
        match self.next() {
            Some(Tok::Num(n)) => Ok(Expr::Value(V::Number(n))),
            Some(Tok::Str(s)) => Ok(Expr::Value(V::Text(s))),
            Some(Tok::Open) => {
                let e = self.expr(0)?;
                match self.next() {
                    Some(Tok::Close) => Ok(e),
                    _ => Err("#VALUE!".into()),
                }
            }
            Some(Tok::Ident(name)) => {
                if self.peek() == Some(&Tok::Open) {
                    self.next();
                    let mut args = Vec::new();
                    if self.peek() == Some(&Tok::Close) {
                        self.next();
                    } else {
                        loop {
                            args.push(self.expr(0)?);
                            match self.next() {
                                Some(Tok::Sep) => continue,
                                Some(Tok::Close) => break,
                                _ => return Err("#VALUE!".into()),
                            }
                        }
                    }
                    return Ok(Expr::Call(name.to_ascii_uppercase(), args));
                }
                let upper = name.to_ascii_uppercase();
                if upper == "TRUE" || upper == "FALSE" {
                    return Ok(Expr::Value(V::Bool(upper == "TRUE")));
                }
                if let Some((a, b)) = name.split_once(':') {
                    let (Some(from), Some(to)) = (parse_ref(a), parse_ref(b)) else { return Err("#REF!".into()) };
                    return Ok(Expr::Range((from.0.min(to.0), from.1.min(to.1)), (from.0.max(to.0), from.1.max(to.1))));
                }
                parse_ref(&name).map(|(r, c)| Expr::Cell(r, c)).ok_or_else(|| "#NAME?".into())
            }
            _ => Err("#VALUE!".into()),
        }
    }
}

fn parse_formula(src: &str) -> Result<Expr, String> {
    let mut parser = Parser { toks: tokens(src)?, at: 0 };
    let e = parser.expr(0)?;
    if parser.at != parser.toks.len() {
        return Err("#VALUE!".into());
    }
    Ok(e)
}

fn literal(raw: &str, decimal_comma: bool) -> V {
    let t = raw.trim();
    if t.is_empty() {
        return V::Empty;
    }
    let normalized = if decimal_comma && t.matches(',').count() == 1 && !t.contains('.') { t.replace(',', ".") } else { t.to_string() };
    if let Ok(n) = normalized.parse::<f64>() {
        if n.is_finite() {
            return V::Number(n);
        }
    }
    match t.to_ascii_uppercase().as_str() {
        "TRUE" => V::Bool(true),
        "FALSE" => V::Bool(false),
        _ => V::Text(raw.to_string()),
    }
}

struct Book<'a> {
    cells: &'a [Vec<String>],
    decimal_comma: bool,
    done: HashMap<(usize, usize), V>,
    visiting: Vec<(usize, usize)>,
}

impl Book<'_> {
    fn raw(&self, r: usize, c: usize) -> &str {
        self.cells.get(r).and_then(|row| row.get(c)).map(String::as_str).unwrap_or("")
    }

    fn cell(&mut self, r: usize, c: usize) -> V {
        if let Some(v) = self.done.get(&(r, c)) {
            return v.clone();
        }
        if self.visiting.contains(&(r, c)) {
            return V::Error("#CIRCULAR!".into());
        }
        let raw = self.raw(r, c).to_string();
        let value = match raw.trim_start().strip_prefix('=') {
            Some(src) => {
                self.visiting.push((r, c));
                let v = match parse_formula(src) {
                    Ok(e) => self.eval(&e),
                    Err(e) => V::Error(e),
                };
                self.visiting.pop();
                v
            }
            None => literal(&raw, self.decimal_comma),
        };
        self.done.insert((r, c), value.clone());
        value
    }

    fn flat(&mut self, args: &[Expr]) -> Vec<V> {
        let mut out = Vec::new();
        for a in args {
            match a {
                Expr::Range(from, to) => {
                    for r in from.0..=to.0 {
                        for c in from.1..=to.1 {
                            out.push(self.cell(r, c));
                        }
                    }
                }
                other => out.push(self.eval(other)),
            }
        }
        out
    }

    fn numbers(&mut self, args: &[Expr]) -> Result<Vec<f64>, V> {
        let mut out = Vec::new();
        for a in args {
            let from_range = matches!(a, Expr::Range(..));
            for v in self.flat(std::slice::from_ref(a)) {
                match v {
                    V::Error(_) => return Err(v),
                    V::Number(n) => out.push(n),
                    V::Empty | V::Text(_) | V::Bool(_) if from_range => {}
                    other => out.push(other.number()?),
                }
            }
        }
        Ok(out)
    }

    fn eval(&mut self, e: &Expr) -> V {
        match e {
            Expr::Value(v) => v.clone(),
            Expr::Cell(r, c) => self.cell(*r, *c),
            Expr::Range(..) => V::Error("#VALUE!".into()),
            Expr::Percent(inner) => match self.eval(inner).number() {
                Ok(n) => V::Number(n / 100.0),
                Err(e) => e,
            },
            Expr::Unary(op, inner) => match self.eval(inner).number() {
                Ok(n) => V::Number(if op == "-" { -n } else { n }),
                Err(e) => e,
            },
            Expr::Binary(op, a, b) => {
                let (a, b) = (self.eval(a), self.eval(b));
                if let V::Error(_) = a {
                    return a;
                }
                if let V::Error(_) = b {
                    return b;
                }
                match op.as_str() {
                    "&" => match (a.text(), b.text()) {
                        (Ok(x), Ok(y)) => V::Text(x + &y),
                        (Err(e), _) | (_, Err(e)) => e,
                    },
                    "=" | "<>" | "<" | ">" | "<=" | ">=" => {
                        let ordering = match (&a, &b) {
                            (V::Text(x), V::Text(y)) => x.to_lowercase().cmp(&y.to_lowercase()),
                            _ => match (a.number(), b.number()) {
                                (Ok(x), Ok(y)) => x.partial_cmp(&y).unwrap_or(std::cmp::Ordering::Equal),
                                _ => a.display().to_lowercase().cmp(&b.display().to_lowercase()),
                            },
                        };
                        V::Bool(match op.as_str() {
                            "=" => ordering.is_eq(),
                            "<>" => !ordering.is_eq(),
                            "<" => ordering.is_lt(),
                            ">" => ordering.is_gt(),
                            "<=" => ordering.is_le(),
                            _ => ordering.is_ge(),
                        })
                    }
                    _ => match (a.number(), b.number()) {
                        (Ok(x), Ok(y)) => match op.as_str() {
                            "+" => V::Number(x + y),
                            "-" => V::Number(x - y),
                            "*" => V::Number(x * y),
                            "/" if y == 0.0 => V::Error("#DIV/0!".into()),
                            "/" => V::Number(x / y),
                            _ => V::Number(x.powf(y)),
                        },
                        (Err(e), _) | (_, Err(e)) => e,
                    },
                }
            }
            Expr::Call(name, args) => self.call(name, args),
        }
    }

    fn call(&mut self, name: &str, args: &[Expr]) -> V {
        let wrap = |r: Result<f64, V>| match r {
            Ok(n) if n.is_finite() => V::Number(n),
            Ok(_) => V::Error("#NUM!".into()),
            Err(e) => e,
        };
        match name {
            "SUM" => wrap(self.numbers(args).map(|v| v.iter().sum())),
            "PRODUCT" => wrap(self.numbers(args).map(|v| v.iter().product())),
            "AVERAGE" | "AVG" => wrap(self.numbers(args).and_then(|v| if v.is_empty() { Err(V::Error("#DIV/0!".into())) } else { Ok(v.iter().sum::<f64>() / v.len() as f64) })),
            "MIN" => wrap(self.numbers(args).map(|v| v.iter().cloned().fold(f64::INFINITY, f64::min)).map(|m| if m.is_infinite() { 0.0 } else { m })),
            "MAX" => wrap(self.numbers(args).map(|v| v.iter().cloned().fold(f64::NEG_INFINITY, f64::max)).map(|m| if m.is_infinite() { 0.0 } else { m })),
            "MEDIAN" => wrap(self.numbers(args).and_then(|mut v| {
                if v.is_empty() {
                    return Err(V::Error("#NUM!".into()));
                }
                v.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
                let mid = v.len() / 2;
                Ok(if v.len() % 2 == 0 { (v[mid - 1] + v[mid]) / 2.0 } else { v[mid] })
            })),
            "COUNT" => V::Number(self.flat(args).iter().filter(|v| matches!(v, V::Number(_))).count() as f64),
            "COUNTA" => V::Number(self.flat(args).iter().filter(|v| !matches!(v, V::Empty)).count() as f64),
            "ABS" | "ROUND" | "ROUNDUP" | "ROUNDDOWN" | "INT" | "SQRT" => {
                let Some(first) = args.first() else { return V::Error("#VALUE!".into()) };
                let x = match self.eval(first).number() {
                    Ok(n) => n,
                    Err(e) => return e,
                };
                let digits = match args.get(1).map(|d| self.eval(d).number()) {
                    Some(Ok(d)) => d as i32,
                    Some(Err(e)) => return e,
                    None => 0,
                };
                let scale = 10f64.powi(digits);
                wrap(Ok(match name {
                    "ABS" => x.abs(),
                    "ROUND" => (x * scale).round() / scale,
                    "ROUNDUP" => (x * scale).abs().ceil().copysign(x) / scale,
                    "ROUNDDOWN" => (x * scale).trunc() / scale,
                    "INT" => x.floor(),
                    _ if x < 0.0 => return V::Error("#NUM!".into()),
                    _ => x.sqrt(),
                }))
            }
            "IF" => {
                let Some(test) = args.first() else { return V::Error("#VALUE!".into()) };
                match self.eval(test).truth() {
                    Ok(true) => args.get(1).map(|a| self.eval(a)).unwrap_or(V::Bool(true)),
                    Ok(false) => args.get(2).map(|a| self.eval(a)).unwrap_or(V::Bool(false)),
                    Err(e) => e,
                }
            }
            "AND" | "OR" => {
                let mut values = Vec::new();
                for v in self.flat(args) {
                    match v.truth() {
                        Ok(b) => values.push(b),
                        Err(e) => return e,
                    }
                }
                V::Bool(if name == "AND" { values.iter().all(|b| *b) } else { values.iter().any(|b| *b) })
            }
            "NOT" => match args.first().map(|a| self.eval(a).truth()) {
                Some(Ok(b)) => V::Bool(!b),
                Some(Err(e)) => e,
                None => V::Error("#VALUE!".into()),
            },
            "CONCAT" | "CONCATENATE" => {
                let mut out = String::new();
                for v in self.flat(args) {
                    match v.text() {
                        Ok(t) => out.push_str(&t),
                        Err(e) => return e,
                    }
                }
                V::Text(out)
            }
            "LEN" | "UPPER" | "LOWER" | "TRIM" => match args.first().map(|a| self.eval(a).text()) {
                Some(Ok(t)) => match name {
                    "LEN" => V::Number(t.chars().count() as f64),
                    "UPPER" => V::Text(t.to_uppercase()),
                    "LOWER" => V::Text(t.to_lowercase()),
                    _ => V::Text(t.split_whitespace().collect::<Vec<_>>().join(" ")),
                },
                Some(Err(e)) => e,
                None => V::Error("#VALUE!".into()),
            },
            _ => V::Error("#NAME?".into()),
        }
    }
}

pub fn evaluate_text(text: &str) -> (Vec<Vec<String>>, Vec<Vec<V>>) {
    let cells = parse_csv(text);
    let values = compute(&cells, delimiter(text) == ';');
    (cells, values)
}

fn compute(cells: &[Vec<String>], decimal_comma: bool) -> Vec<Vec<V>> {
    let mut book = Book { cells, decimal_comma, done: HashMap::new(), visiting: Vec::new() };
    (0..cells.len()).map(|r| (0..cells[r].len()).map(|c| book.cell(r, c)).collect()).collect()
}

pub fn computed_note(text: &str) -> Option<String> {
    let (cells, values) = evaluate_text(text);
    let mut lines = Vec::new();
    for (r, row) in cells.iter().enumerate() {
        for (c, raw) in row.iter().enumerate() {
            if raw.trim_start().starts_with('=') {
                lines.push(format!("{}{} {} → {}", column_name(c), r + 1, raw.trim(), values[r][c].display()));
            }
        }
    }
    (!lines.is_empty()).then(|| lines.join("\n"))
}

pub fn values_csv(text: &str) -> String {
    let (_, values) = evaluate_text(text);
    to_csv(&values.iter().map(|row| row.iter().map(V::display).collect()).collect::<Vec<_>>())
}

fn xml(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() || matches!(c, '\t' | '\n' | '\r'))
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn stored_formula(src: &str) -> String {
    let mut out = String::new();
    let mut quoted = false;
    for c in src.chars() {
        if c == '"' {
            quoted = !quoted;
        }
        out.push(if c == ';' && !quoted { ',' } else { c });
    }
    out
}

pub fn xlsx(text: &str, sheet_name: &str) -> std::io::Result<Vec<u8>> {
    let (cells, values) = evaluate_text(text);
    let header = cells.first().is_some_and(|row| row.iter().all(|c| !c.trim().is_empty() && c.trim().parse::<f64>().is_err() && !c.trim_start().starts_with('=')));
    let mut rows = String::new();
    for (r, row) in cells.iter().enumerate() {
        rows.push_str(&format!("<row r=\"{}\">", r + 1));
        for (c, raw) in row.iter().enumerate() {
            let at = format!("{}{}", column_name(c), r + 1);
            let style = if header && r == 0 { " s=\"1\"" } else { "" };
            let value = &values[r][c];
            if let Some(src) = raw.trim_start().strip_prefix('=') {
                let (kind, cached) = match value {
                    V::Number(n) => ("", format!("<v>{}</v>", format_number(*n))),
                    V::Bool(b) => (" t=\"b\"", format!("<v>{}</v>", *b as u8)),
                    V::Text(t) => (" t=\"str\"", format!("<v>{}</v>", xml(t))),
                    V::Error(e) => (" t=\"e\"", format!("<v>{}</v>", xml(e))),
                    V::Empty => ("", String::new()),
                };
                rows.push_str(&format!("<c r=\"{at}\"{style}{kind}><f>{}</f>{cached}</c>", xml(&stored_formula(src.trim()))));
                continue;
            }
            match value {
                V::Empty => {}
                V::Number(n) => rows.push_str(&format!("<c r=\"{at}\"{style}><v>{}</v></c>", format_number(*n))),
                V::Bool(b) => rows.push_str(&format!("<c r=\"{at}\"{style} t=\"b\"><v>{}</v></c>", *b as u8)),
                _ => rows.push_str(&format!("<c r=\"{at}\"{style} t=\"inlineStr\"><is><t xml:space=\"preserve\">{}</t></is></c>", xml(raw))),
            }
        }
        rows.push_str("</row>");
    }
    let widest = cells.iter().map(Vec::len).max().unwrap_or(0);
    let mut widths = String::new();
    for c in 0..widest {
        let longest = cells.iter().filter_map(|row| row.get(c)).map(|raw| raw.chars().count()).max().unwrap_or(8).clamp(8, 60);
        widths.push_str(&format!("<col min=\"{0}\" max=\"{0}\" width=\"{1}\" customWidth=\"1\"/>", c + 1, longest + 2));
    }
    let cols = if widths.is_empty() { String::new() } else { format!("<cols>{widths}</cols>") };
    let sheet = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">{cols}<sheetData>{rows}</sheetData></worksheet>");
    let name: String = xml(&sheet_name.chars().filter(|c| !"[]:*?/\\".contains(*c)).take(31).collect::<String>());
    let name = if name.trim().is_empty() { "Sheet1".to_string() } else { name };
    let files: [(&str, String); 6] = [
        ("[Content_Types].xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/></Types>".into()),
        ("_rels/.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>".into()),
        ("xl/workbook.xml", format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"{name}\" sheetId=\"1\" r:id=\"rId1\"/></sheets><calcPr fullCalcOnLoad=\"1\"/></workbook>")),
        ("xl/_rels/workbook.xml.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>".into()),
        ("xl/styles.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts><fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills><borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs><cellXfs count=\"2\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/><xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/></cellXfs><cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles></styleSheet>".into()),
        ("xl/worksheets/sheet1.xml", sheet),
    ];
    package(&files)
}

pub fn package(files: &[(&str, String)]) -> std::io::Result<Vec<u8>> {
    let mut buffer = std::io::Cursor::new(Vec::new());
    {
        let mut zip = zip::ZipWriter::new(&mut buffer);
        let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (name, body) in files {
            zip.start_file(*name, options).map_err(std::io::Error::other)?;
            zip.write_all(body.as_bytes())?;
        }
        zip.finish().map_err(std::io::Error::other)?;
    }
    Ok(buffer.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_spreadsheet_function_answers_and_bad_input_gives_its_error() {
        let row = |formulas: &[&str]| compute(&parse_csv(&format!("3,4,-2.5,metin\n{}", formulas.join(","))), false).remove(1);
        let n = |x: f64| V::Number(x);
        let e = |x: &str| V::Error(x.into());
        assert_eq!(row(&["=PRODUCT(A1:B1)", "=MIN(A1:C1)", "=MAX(A1:C1)", "=MEDIAN(A1:C1)", "=MEDIAN(A1:B1)", "=COUNT(A1:D1)", "=COUNTA(A1:D1)", "=AVG(A1:B1)"]), vec![n(12.0), n(-2.5), n(4.0), n(3.0), n(3.5), n(3.0), n(4.0), n(3.5)]);
        assert_eq!(row(&["=MIN(D1:D1)", "=MAX(D1:D1)", "=MEDIAN(D1:D1)", "=AVERAGE(D1:D1)", "=SUM(D1)"]), vec![n(0.0), n(0.0), e("#NUM!"), e("#DIV/0!"), e("#VALUE!")], "a range skips text, a single cell of text is an error");
        assert_eq!(row(&["=ABS(C1)", "=ROUND(2.345;2)", "=ROUNDUP(C1)", "=ROUNDDOWN(2.99;1)", "=INT(C1)", "=SQRT(16)", "=SQRT(C1)", "=ABS()", "=ROUND(1;D1)", "=ABS(D1)"]), vec![n(2.5), n(2.35), n(-3.0), n(2.9), n(-3.0), n(4.0), e("#NUM!"), e("#VALUE!"), e("#VALUE!"), e("#VALUE!")]);
        assert_eq!(row(&["=IF(A1>B1;1;2)", "=IF(A1<B1)", "=IF(A1>B1)", "=IF()", "=IF(D1;1;2)", "=AND(A1>1;B1>1)", "=OR(A1>9;B1>9)", "=AND(D1)", "=NOT(A1>B1)", "=NOT()", "=NOT(D1)"]), vec![n(2.0), V::Bool(true), V::Bool(false), e("#VALUE!"), e("#VALUE!"), V::Bool(true), V::Bool(false), e("#VALUE!"), V::Bool(true), e("#VALUE!"), e("#VALUE!")]);
        assert_eq!(row(&["=LEN(D1)", "=UPPER(D1)", "=LOWER(\"ABC\")", "=TRIM(\"  a   b \")", "=LEN()", "=CONCATENATE(A1;D1)", "=LEN(1/0)", "=CONCAT(1/0)"]), vec![n(5.0), V::Text("METIN".into()), V::Text("abc".into()), V::Text("a b".into()), e("#VALUE!"), V::Text("3metin".into()), e("#DIV/0!"), e("#DIV/0!")]);
    }

    #[test]
    fn formulas_compute_like_a_spreadsheet_and_errors_and_loops_are_named() {
        let text = "Ürün,Adet,Fiyat,Tutar\nÇay,2,15.5,=B2*C2\n\"Simit, susamlı\",3,10,=B3*C3\nToplam,=SUM(B2:B3),,=SUM(D2:D3)\nOrtalama,,,=ROUND(AVERAGE(D2:D3);1)\nPahalı mı,,,\"=IF(D4>50,\"\"evet\"\",\"\"hayır\"\")\"\nHata,,,=D2/0\nDöngü,,,=D8+1\nAd,,,=CONCAT(A2;\" & \";A3)\nYüzde,,,=50%*D4";
        let cells = parse_csv(text);
        assert_eq!(cells[2][0], "Simit, susamlı", "quoted commas stay inside the cell");
        let v = compute(&cells, false);
        assert_eq!(v[1][3], V::Number(31.0));
        assert_eq!(v[3][1], V::Number(5.0));
        assert_eq!(v[3][3], V::Number(61.0));
        assert_eq!(v[4][3], V::Number(30.5));
        assert_eq!(v[5][3], V::Text("evet".into()));
        assert_eq!(v[6][3], V::Error("#DIV/0!".into()));
        assert_eq!(v[7][3], V::Error("#CIRCULAR!".into()));
        assert_eq!(v[8][3], V::Text("Çay & Simit, susamlı".into()));
        assert_eq!(v[9][3], V::Number(30.5));
        assert_eq!(compute(&parse_csv("=2+3*4^2,=-2^2,=(1+2)*3,=1/3"), false)[0], vec![V::Number(50.0), V::Number(4.0), V::Number(9.0), V::Number(1.0 / 3.0)]);
        assert_eq!(compute(&parse_csv("=NOPE(1),=A9999,=B1+\"x\""), false)[0], vec![V::Error("#NAME?".into()), V::Empty, V::Error("#VALUE!".into())]);
        assert_eq!(column_name(0), "A");
        assert_eq!(column_name(27), "AB");
        assert_eq!(parse_ref("$AB$12"), Some((11, 27)));
        let round_trip = parse_csv(&to_csv(&cells));
        assert_eq!(round_trip, cells, "writing and reading back keeps every cell");
        assert!(computed_note(text).unwrap().contains("D4 =SUM(D2:D3) → 61"));
        assert!(values_csv(text).lines().nth(3).unwrap().starts_with("Toplam,5,,61"));
        assert_eq!(set_cell("A,B\n1,2", 1, 3, "=A2+B2"), "A,B,,\n1,2,,=A2+B2", "a cell past the edge widens every row");
        assert_eq!(set_cell("A,B\n1,2", 0, 1, "Bir, iki"), "A,\"Bir, iki\"\n1,2");
        let turkish = "Ürün;Fiyat\nKitap;45,5\nDefter;25\nToplam;=SUM(B2:B3)\nOrt;=ROUND(AVERAGE(B2:B3),1)";
        assert_eq!(delimiter(turkish), ';');
        let (_, v) = evaluate_text(turkish);
        assert_eq!((v[1][1].clone(), v[3][1].clone(), v[4][1].clone()), (V::Number(45.5), V::Number(70.5), V::Number(35.3)), "in a semicolon sheet a decimal comma is a number, as in Turkish Excel");
        let plain = "Ürün;Fiyat\nKitap;45\nDefter;25\nToplam;=SUM(B2:B3)\nOrt;=ROUND(AVERAGE(B2:B3),1)";
        let (_, v) = evaluate_text(plain);
        assert_eq!((v[3][1].clone(), v[4][1].clone()), (V::Number(70.0), V::Number(35.0)), "a sheet written with semicolons between cells reads the same");
        assert_eq!(set_cell(plain, 1, 1, "50"), "Ürün;Fiyat\nKitap;50\nDefter;25\nToplam;=SUM(B2:B3)\nOrt;\"=ROUND(AVERAGE(B2:B3),1)\"".replace("\"=ROUND(AVERAGE(B2:B3),1)\"", "=ROUND(AVERAGE(B2:B3),1)"), "editing keeps the sheet's own separator");
        assert_eq!(delimiter("=ROUND(A1,2),x"), ',', "commas inside a function don't count");
    }

    #[test]
    fn the_xlsx_holds_formulas_with_their_values_and_opens_as_a_zip() {
        let bytes = xlsx("Ad,Puan\nDeniz,4\nAli,=B2*2\nOrt,\"=ROUND(AVERAGE(B2:B3);1)&\"\";\"\"\"\n", "Notlar / 2026").unwrap();
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        let mut sheet = String::new();
        std::io::Read::read_to_string(&mut zip.by_name("xl/worksheets/sheet1.xml").unwrap(), &mut sheet).unwrap();
        assert!(sheet.contains("<f>B2*2</f><v>8</v>") && sheet.contains("<t xml:space=\"preserve\">Deniz</t>") && sheet.contains("s=\"1\""));
        assert!(sheet.contains("<f>ROUND(AVERAGE(B2:B3),1)&amp;&quot;;&quot;</f>"), "Office files always separate arguments with commas; a ; inside text stays: {sheet}");
        let mut book = String::new();
        std::io::Read::read_to_string(&mut zip.by_name("xl/workbook.xml").unwrap(), &mut book).unwrap();
        assert!(book.contains("name=\"Notlar  2026\""), "sheet names lose the characters Excel forbids");
    }
}
