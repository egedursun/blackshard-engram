use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

pub const SETTING: &str = "computer.rules";
const APPS: &str = "computer.apps";

pub const BLOCKED_DEFAULT: [&str; 26] = [
    "1Password", "Bitwarden", "LastPass", "Dashlane", "KeePassXC", "Enpass", "Keeper", "Keychain Access", "Anahtar Zinciri Erişimi", "Passwords", "Parolalar",
    "Coinbase", "Binance", "Kraken", "Exodus", "Ledger Live", "MetaMask", "Trust Wallet", "Robinhood", "Trader Workstation", "Interactive Brokers", "eToro", "Webull", "Revolut", "Wise", "PayPal",
];

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Shell,
    Read,
    Write,
    App,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub id: String,
    pub kind: Kind,
    pub pattern: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Apps {
    pub blocked: Vec<String>,
}

impl Default for Apps {
    fn default() -> Self {
        Self { blocked: BLOCKED_DEFAULT.iter().map(|s| s.to_string()).collect() }
    }
}

pub fn load(data: &UserData) -> AppResult<Vec<Rule>> {
    let raw = crate::db::get_setting(&*data.conn()?, SETTING)?;
    Ok(crate::lenient::list(raw.as_deref()))
}

fn store(data: &UserData, rules: &[Rule]) -> AppResult<()> {
    let text = serde_json::to_string(rules).map_err(|e| AppError::Internal(e.to_string()))?;
    crate::db::set_setting(&*data.conn()?, SETTING, &text)
}

pub fn add(data: &UserData, kind: Kind, pattern: &str, now: i64) -> AppResult<Vec<Rule>> {
    let pattern: String = pattern.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(500).collect();
    if pattern.is_empty() || pattern == "*" || pattern == "**" || pattern == "/**" {
        return Err(AppError::Validation(crate::t!("core.computer.rule_too_wide")));
    }
    let pattern = if matches!(kind, Kind::Read | Kind::Write) { resolved(&pattern) } else { pattern };
    let mut rules = load(data)?;
    if !rules.iter().any(|r| r.kind == kind && r.pattern == pattern) {
        rules.push(Rule { id: crate::chat::store::new_id(), kind, pattern, created_at: now });
        store(data, &rules)?;
    }
    Ok(rules)
}

fn resolved(pattern: &str) -> String {
    let wild = pattern.find('*').unwrap_or(pattern.len());
    let cut = pattern[..wild].rfind(['/', '\\']).map(|i| i + 1).unwrap_or(0);
    let (fixed, rest) = pattern.split_at(cut);
    if fixed.is_empty() || !std::path::Path::new(fixed).is_absolute() {
        return pattern.to_string();
    }
    let mut real = super::real_path(std::path::Path::new(fixed)).to_string_lossy().into_owned();
    if !real.ends_with(['/', '\\']) {
        real.push(std::path::MAIN_SEPARATOR);
    }
    format!("{real}{rest}")
}

pub fn remove(data: &UserData, id: &str) -> AppResult<Vec<Rule>> {
    let mut rules = load(data)?;
    rules.retain(|r| r.id != id);
    store(data, &rules)?;
    Ok(rules)
}

pub fn apps(data: &UserData) -> AppResult<Apps> {
    let raw = crate::db::get_setting(&*data.conn()?, APPS)?;
    let blocked = raw.and_then(|r| serde_json::from_str::<serde_json::Value>(&r).ok()).and_then(|v| v.get("blocked").cloned());
    Ok(blocked.map(|b| Apps { blocked: crate::lenient::items(b) }).unwrap_or_default())
}

pub fn save_apps(data: &UserData, apps: &Apps) -> AppResult<Apps> {
    let mut clean: Vec<String> = Vec::new();
    for name in &apps.blocked {
        let name = name.trim().to_string();
        if !name.is_empty() && !clean.iter().any(|c| c.eq_ignore_ascii_case(&name)) {
            clean.push(name);
        }
    }
    let saved = Apps { blocked: clean };
    let text = serde_json::to_string(&saved).map_err(|e| AppError::Internal(e.to_string()))?;
    crate::db::set_setting(&*data.conn()?, APPS, &text)?;
    Ok(saved)
}

pub fn blocked(apps: &Apps, app: &str) -> bool {
    let name = app.trim().to_lowercase();
    apps.blocked.iter().any(|b| {
        let b = b.trim().to_lowercase();
        !b.is_empty() && (name == b || name.starts_with(&format!("{b} ")))
    })
}

fn glob(pattern: &str, text: &str, slash_bounded: bool) -> bool {
    fn go(p: &[char], t: &[char], bounded: bool) -> bool {
        match p.split_first() {
            None => t.is_empty(),
            Some(('*', rest)) => {
                let (deep, rest) = match rest.split_first() {
                    Some(('*', r)) => (true, r),
                    _ => (!bounded, rest),
                };
                (0..=t.len()).any(|i| (deep || !t[..i].contains(&'/')) && go(rest, &t[i..], bounded))
            }
            Some((c, rest)) => t.first() == Some(c) && go(rest, &t[1..], bounded),
        }
    }
    let p: Vec<char> = pattern.chars().collect();
    let t: Vec<char> = text.chars().collect();
    go(&p, &t, slash_bounded)
}

pub fn parts(command: &str) -> Vec<String> {
    split_command(command, !cfg!(windows))
}

#[derive(Clone, Copy, PartialEq)]
enum Quote {
    Single,
    Double,
    Ansi,
}

fn split_command(command: &str, bash: bool) -> Vec<String> {
    let escape = if bash { '\\' } else { '`' };
    let mut out = Vec::new();
    let mut current = String::new();
    let mut quote: Option<Quote> = None;
    let chars: Vec<char> = command.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let next = chars.get(i + 1).copied();
        let substitution = (c == '$' && next == Some('(')) || (bash && c == '`');
        let escaped = match quote {
            None | Some(Quote::Double) => c == escape,
            Some(Quote::Ansi) => c == '\\',
            Some(Quote::Single) => false,
        };
        if escaped {
            current.push(c);
            if let Some(n) = next {
                current.push(n);
            }
            i += 2;
            continue;
        }
        let split = match quote {
            Some(Quote::Single) | Some(Quote::Ansi) => {
                if c == '\'' {
                    quote = None;
                }
                false
            }
            Some(Quote::Double) => {
                if c == '"' {
                    quote = None;
                }
                substitution
            }
            None if bash && c == '$' && next == Some('\'') => {
                quote = Some(Quote::Ansi);
                current.push(c);
                current.push('\'');
                i += 2;
                continue;
            }
            None if c == '\'' => {
                quote = Some(Quote::Single);
                false
            }
            None if c == '"' => {
                quote = Some(Quote::Double);
                false
            }
            None => matches!(c, ';' | '\n' | '|' | '&' | '(') || substitution,
        };
        if split {
            out.push(std::mem::take(&mut current));
            while i + 1 < chars.len() && matches!(chars[i + 1], '&' | '|') {
                i += 1;
            }
            i += 1;
            continue;
        }
        current.push(c);
        i += 1;
    }
    out.push(current);
    out.into_iter().map(|p| p.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|p| !p.is_empty()).collect()
}

pub fn redirects(command: &str) -> Vec<String> {
    redirect_targets(command, !cfg!(windows))
}

fn redirect_targets(command: &str, bash: bool) -> Vec<String> {
    let escape = if bash { '\\' } else { '`' };
    let chars: Vec<char> = command.chars().collect();
    let mut out = Vec::new();
    let mut quote: Option<Quote> = None;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        match quote {
            Some(Quote::Single) => {
                if c == '\'' {
                    quote = None;
                }
                i += 1;
                continue;
            }
            Some(Quote::Ansi) => {
                if c == '\\' {
                    i += 2;
                    continue;
                }
                if c == '\'' {
                    quote = None;
                }
                i += 1;
                continue;
            }
            Some(Quote::Double) => {
                if c == escape {
                    i += 2;
                    continue;
                }
                if c == '"' {
                    quote = None;
                }
                i += 1;
                continue;
            }
            None => {}
        }
        if c == escape {
            i += 2;
            continue;
        }
        if bash && c == '$' && chars.get(i + 1) == Some(&'\'') {
            quote = Some(Quote::Ansi);
            i += 2;
            continue;
        }
        if c == '\'' {
            quote = Some(Quote::Single);
            i += 1;
            continue;
        }
        if c == '"' {
            quote = Some(Quote::Double);
            i += 1;
            continue;
        }
        if c != '>' {
            i += 1;
            continue;
        }
        i += 1;
        while i < chars.len() && matches!(chars[i], '>' | '|') {
            i += 1;
        }
        if chars.get(i) == Some(&'(') {
            continue;
        }
        if chars.get(i) == Some(&'&') {
            let after = chars.get(i + 1).copied();
            if after.is_some_and(|a| a.is_ascii_digit() || a == '-') {
                i += 2;
                continue;
            }
            i += 1;
        }
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        let mut word = String::new();
        let mut inner: Option<char> = None;
        while i < chars.len() {
            let w = chars[i];
            match inner {
                Some(q) if w == q => inner = None,
                Some(_) => word.push(w),
                None if w == '\'' || w == '"' => inner = Some(w),
                None if w == escape => {
                    if let Some(n) = chars.get(i + 1) {
                        word.push(*n);
                    }
                    i += 1;
                }
                None if w.is_whitespace() || matches!(w, ';' | '|' | '&' | '<' | '>' | '(' | ')') => break,
                None => word.push(w),
            }
            i += 1;
        }
        let discarded = ["/dev/null", "/dev/stdout", "/dev/stderr", "$null", "nul", "NUL"].contains(&word.as_str());
        if !word.is_empty() && !discarded {
            out.push(word);
        }
    }
    out
}

pub fn allows(rules: &[Rule], kind: Kind, subject: &str) -> bool {
    let of_kind: Vec<&Rule> = rules.iter().filter(|r| r.kind == kind).collect();
    if of_kind.is_empty() {
        return false;
    }
    match kind {
        Kind::Shell => {
            let pieces = parts(subject);
            !pieces.is_empty() && pieces.iter().all(|piece| of_kind.iter().any(|r| glob(&r.pattern, piece, false)))
        }
        Kind::Read | Kind::Write => path_allowed(&of_kind, subject, cfg!(windows)),
        Kind::App => of_kind.iter().any(|r| r.pattern.eq_ignore_ascii_case(subject.trim())),
    }
}

fn path_key(path: &str, windows: bool) -> String {
    if windows {
        path.replace('\\', "/").to_lowercase()
    } else {
        path.to_string()
    }
}

fn path_allowed(rules: &[&Rule], subject: &str, windows: bool) -> bool {
    let subject = path_key(subject, windows);
    rules.iter().any(|r| glob(&path_key(&r.pattern, windows), &subject, true))
}

pub fn suggest(kind: Kind, subject: &str) -> Option<String> {
    match kind {
        Kind::Shell => {
            let pieces = parts(subject);
            let first = pieces.first()?;
            let words: Vec<&str> = first.split(' ').collect();
            let lead = words.first()?;
            if pieces.len() > 1 || lead.contains('/') || matches!(*lead, "rm" | "sudo" | "sh" | "bash" | "zsh" | "eval" | "curl" | "wget" | "dd" | "chmod" | "chown") {
                return None;
            }
            let tool_with_sub = matches!(*lead, "git" | "npm" | "npx" | "pnpm" | "yarn" | "cargo" | "brew" | "pip" | "pip3" | "docker" | "uv" | "go");
            match (tool_with_sub, words.get(1)) {
                (true, Some(sub)) if !sub.starts_with('-') => Some(format!("{lead} {sub} *")),
                _ => Some(format!("{lead} *")),
            }
        }
        Kind::Read | Kind::Write => {
            let path = std::path::Path::new(subject);
            let parent = path.parent()?.to_string_lossy().into_owned();
            (parent.len() > 1).then(|| format!("{parent}/**"))
        }
        Kind::App => Some(subject.trim().to_string()).filter(|s| !s.is_empty()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(kind: Kind, pattern: &str) -> Rule {
        Rule { id: "x".into(), kind, pattern: pattern.into(), created_at: 0 }
    }

    #[test]
    fn rules_allow_only_what_they_name() {
        let rules = vec![rule(Kind::Shell, "git status *"), rule(Kind::Shell, "git status"), rule(Kind::Shell, "ls *"), rule(Kind::Write, "/Users/elif/Notlar/**"), rule(Kind::App, "Notes")];
        assert!(allows(&rules, Kind::Shell, "git status --short"));
        assert!(allows(&rules, Kind::Shell, "ls -la && git status"));
        assert!(!allows(&rules, Kind::Shell, "git status && rm -rf ~"), "every part of a command must be allowed");
        assert!(!allows(&rules, Kind::Shell, "ls $(rm -rf ~)"));
        for hidden in ["ls \"$(rm -rf ~)\"", "ls \"`rm -rf ~`\"", "ls <(rm -rf ~)", "ls \\'$(rm -rf ~)\\'", "ls $'\\'' ; rm -rf ~ ; echo ''"] {
            assert!(!split_command(hidden, true).iter().all(|piece| glob("ls *", piece, false)), "bash runs the hidden command in {hidden}");
        }
        for hidden in ["ls (Remove-Item -Recurse ~)", "ls \"$(Remove-Item ~)\"", "ls \"a\\\" ; Remove-Item ~ ; \"", "ls @(Remove-Item ~)"] {
            assert!(!split_command(hidden, false).iter().all(|piece| glob("ls *", piece, false)), "PowerShell runs the hidden command in {hidden}");
        }
        assert_eq!(split_command("python3 -c \"print(1)\" && echo 'a;b'", true), vec!["python3 -c \"print(1)\"", "echo 'a;b'"]);
        assert_eq!(split_command("find . -name x -exec echo {} \\;", true), vec!["find . -name x -exec echo {} \\;"]);
        assert_eq!(redirect_targets("ls > ~/.zshrc 2>&1 && echo 'a > b' >> \"notes/log.txt\" 2>/dev/null", true), vec!["~/.zshrc", "notes/log.txt"], "every file a command writes through a redirection is named");
        assert_eq!(redirect_targets("cat x | tee >(wc -l) &>out.txt; echo \\> plain", true), vec!["out.txt"]);
        assert_eq!(redirect_targets("Get-Process > procs.txt 2>&1; ls *> $null; echo `> x", false), vec!["procs.txt"]);
        assert!(!allows(&rules, Kind::Shell, "git push"));
        assert!(allows(&rules, Kind::Write, "/Users/elif/Notlar/2026/aralik.md"));
        assert!(!allows(&rules, Kind::Write, "/Users/elif/Notlar-eski/a.md"));
        assert!(!allows(&rules, Kind::Read, "/Users/elif/Notlar/a.md"), "a write rule doesn't grant reading other kinds");
        assert!(allows(&rules, Kind::App, "notes"));
        assert_eq!(suggest(Kind::Shell, "git log --oneline").as_deref(), Some("git log *"));
        assert_eq!(suggest(Kind::Shell, "python3 hesapla.py"), Some("python3 *".into()));
        assert_eq!(suggest(Kind::Shell, "rm -rf eski"), None);
        assert_eq!(suggest(Kind::Shell, "ls && rm x"), None);
        assert_eq!(suggest(Kind::Write, "/Users/elif/Notlar/a.md").as_deref(), Some("/Users/elif/Notlar/**"));
        let windows = [rule(Kind::Write, "C:\\Users\\Elif\\Notlar/**")];
        let windows: Vec<&Rule> = windows.iter().collect();
        assert!(path_allowed(&windows, "C:\\Users\\Elif\\Notlar\\2026\\aralik.md", true), "a Windows rule matches whichever separator either side uses");
        assert!(path_allowed(&windows, "c:/users/elif/notlar/a.md", true), "Windows paths match without regard to case");
        assert!(!path_allowed(&windows, "C:\\Users\\Elif\\Notlar-eski\\a.md", true));
        assert!(!path_allowed(&windows, "C:\\Users\\Elif\\Notlar\\a.md", false), "elsewhere a backslash is part of a name");
        let apps = Apps::default();
        assert!(blocked(&apps, "1Password 7") && blocked(&apps, "Keychain Access") && !blocked(&apps, "Notes") && !blocked(&apps, "Wiser"));
    }
}
