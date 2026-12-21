use std::collections::HashMap;
use std::fmt::Display;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::OnceLock;

use serde_json::Value;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Lang {
    Tr,
    En,
}

impl Lang {
    pub const ALL: [Lang; 2] = [Lang::Tr, Lang::En];

    pub fn code(self) -> &'static str {
        match self {
            Lang::Tr => "tr",
            Lang::En => "en",
        }
    }

    pub fn native_name(self) -> &'static str {
        match self {
            Lang::Tr => "Türkçe",
            Lang::En => "English",
        }
    }

    pub fn parse(code: &str) -> Option<Lang> {
        Self::ALL.into_iter().find(|l| l.code() == code)
    }

    pub fn index(self) -> usize {
        Self::ALL.iter().position(|l| *l == self).unwrap_or(0)
    }
}

pub const DEFAULT: Lang = Lang::Tr;

static CURRENT: AtomicU8 = AtomicU8::new(0);

thread_local! {
    static WITHIN: std::cell::Cell<Option<Lang>> = const { std::cell::Cell::new(None) };
}

tokio::task_local! {
    static SCOPED: Lang;
}

pub fn current() -> Lang {
    if let Ok(lang) = SCOPED.try_with(|lang| *lang) {
        return lang;
    }
    WITHIN.with(std::cell::Cell::get).unwrap_or_else(interface)
}

pub fn interface() -> Lang {
    Lang::ALL.get(CURRENT.load(Ordering::Relaxed) as usize).copied().unwrap_or(DEFAULT)
}

pub async fn scope<F: std::future::Future>(lang: Lang, work: F) -> F::Output {
    SCOPED.scope(lang, work).await
}

pub fn within<R>(lang: Lang, work: impl FnOnce() -> R) -> R {
    struct Restore(Option<Lang>);
    impl Drop for Restore {
        fn drop(&mut self) {
            WITHIN.with(|cell| cell.set(self.0));
        }
    }
    let _restore = Restore(WITHIN.with(|cell| cell.replace(Some(lang))));
    work()
}

pub fn set(lang: Lang) {
    CURRENT.store(lang.index() as u8, Ordering::Relaxed);
}

pub fn parse_or_default(code: &str) -> Lang {
    Lang::parse(code).unwrap_or(DEFAULT)
}

pub fn system_prompt(lang: Lang) -> &'static str {
    match lang {
        Lang::Tr => include_str!("../prompts/system.tr.md"),
        Lang::En => include_str!("../prompts/system.en.md"),
    }
}

pub fn mcp_prompt(lang: Lang) -> &'static str {
    match lang {
        Lang::Tr => include_str!("../prompts/mcp.tr.md"),
        Lang::En => include_str!("../prompts/mcp.en.md"),
    }
}

pub fn engrave_prompt(lang: Lang) -> &'static str {
    match lang {
        Lang::Tr => include_str!("../prompts/engrave.tr.md"),
        Lang::En => include_str!("../prompts/engrave.en.md"),
    }
}

pub fn spectral_prompt(lang: Lang) -> &'static str {
    match lang {
        Lang::Tr => include_str!("../prompts/spectral.tr.md"),
        Lang::En => include_str!("../prompts/spectral.en.md"),
    }
}

pub fn question_set(lang: Lang) -> &'static str {
    match lang {
        Lang::Tr => include_str!("../../src/data/question_set.json"),
        Lang::En => include_str!("../../src/data/question_set.en.json"),
    }
}

const SOURCES: &[(Lang, &[(&str, &str)])] = &[
    (Lang::Tr, &[("core", include_str!("../locales/tr/core.json")), ("ai", include_str!("../locales/tr/ai.json"))]),
    (Lang::En, &[("core", include_str!("../locales/en/core.json")), ("ai", include_str!("../locales/en/ai.json"))]),
];

fn flatten(lang: Lang, prefix: &str, value: &Value, out: &mut HashMap<String, String>) {
    match value {
        Value::Object(map) => {
            for (k, v) in map {
                flatten(lang, &format!("{prefix}.{k}"), v, out);
            }
        }
        Value::String(s) => {
            out.insert(prefix.to_string(), crate::rules::fill(lang, s));
        }
        other => {
            out.insert(prefix.to_string(), other.to_string());
        }
    }
}

fn catalogs() -> &'static Vec<HashMap<String, String>> {
    static CATALOGS: OnceLock<Vec<HashMap<String, String>>> = OnceLock::new();
    CATALOGS.get_or_init(|| {
        Lang::ALL
            .iter()
            .map(|lang| {
                let mut out = HashMap::new();
                if let Some((_, files)) = SOURCES.iter().find(|(l, _)| l == lang) {
                    for (ns, raw) in files.iter() {
                        let value: Value = serde_json::from_str(raw).unwrap_or(Value::Null);
                        flatten(*lang, ns, &value, &mut out);
                    }
                }
                out
            })
            .collect()
    })
}

pub fn t_in(lang: Lang, key: &str) -> String {
    let all = catalogs();
    all[lang.index()]
        .get(key)
        .or_else(|| all[DEFAULT.index()].get(key))
        .cloned()
        .unwrap_or_else(|| key.to_string())
}

pub fn t(key: &str) -> String {
    t_in(current(), key)
}

pub fn tf_in(lang: Lang, key: &str, args: &[(&str, &dyn Display)]) -> String {
    let mut text = t_in(lang, key);
    for (name, value) in args {
        text = text.replace(&format!("{{{name}}}"), &value.to_string());
    }
    text
}

pub fn tf(key: &str, args: &[(&str, &dyn Display)]) -> String {
    tf_in(current(), key, args)
}

#[macro_export]
macro_rules! t {
    ($key:literal) => {
        $crate::i18n::t($key)
    };
    ($key:literal, $($name:ident = $value:expr),+ $(,)?) => {
        {
            let text: String = $crate::i18n::tf($key, &[$((stringify!($name), &$value as &dyn std::fmt::Display)),+]);
            text
        }
    };
}

#[macro_export]
macro_rules! tf_in {
    ($lang:expr, $key:literal, $($name:ident = $value:expr),+ $(,)?) => {
        {
            let text: String = $crate::i18n::tf_in($lang, $key, &[$((stringify!($name), &$value as &dyn std::fmt::Display)),+]);
            text
        }
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    fn placeholders(text: &str) -> BTreeSet<String> {
        let mut out = BTreeSet::new();
        let mut rest = text;
        while let Some(start) = rest.find('{') {
            let after = &rest[start + 1..];
            match after.find('}') {
                Some(end) if after[..end].chars().all(|c| c.is_ascii_alphanumeric() || c == '_') && end > 0 => {
                    out.insert(after[..end].to_string());
                    rest = &after[end + 1..];
                }
                _ => rest = after,
            }
        }
        out
    }

    #[test]
    fn a_profile_language_overrides_the_interface_language_only_where_it_is_set() {
        set(Lang::Tr);
        assert_eq!(current(), Lang::Tr);
        assert_eq!(within(Lang::En, || within(Lang::Tr, current)), Lang::Tr);
        assert_eq!(within(Lang::En, current), Lang::En);
        assert_eq!(current(), Lang::Tr, "the interface language comes back after the work");
        let runtime = tokio::runtime::Builder::new_current_thread().build().unwrap();
        let seen = runtime.block_on(scope(Lang::En, async { (current(), within(Lang::Tr, current)) }));
        assert_eq!(seen, (Lang::En, Lang::En), "a task's language wins over the thread's");
        assert_eq!(interface(), Lang::Tr);
    }

    const GRAMMAR: &[(&str, &str)] = &[("ai.style.block.line", "suffix")];

    #[test]
    fn catalogs_match_across_languages() {
        let all = catalogs();
        let base = &all[DEFAULT.index()];
        for lang in Lang::ALL {
            let cat = &all[lang.index()];
            let missing: Vec<_> = base.keys().filter(|k| !cat.contains_key(*k)).collect();
            let extra: Vec<_> = cat.keys().filter(|k| !base.contains_key(*k)).collect();
            assert!(missing.is_empty() && extra.is_empty(), "{}: missing {missing:?} extra {extra:?}", lang.code());
            for (k, v) in base {
                let grammar: BTreeSet<String> = GRAMMAR.iter().filter(|(key, _)| key == k).map(|(_, name)| name.to_string()).collect();
                let own = |text: &str| placeholders(text).difference(&grammar).cloned().collect::<BTreeSet<_>>();
                assert_eq!(own(v), own(&cat[k]), "{} {k}", lang.code());
            }
        }
    }

    #[test]
    fn every_used_key_exists() {
        let base = &catalogs()[DEFAULT.index()];
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut stack = vec![root];
        let mut missing = Vec::new();
        while let Some(dir) = stack.pop() {
            for entry in std::fs::read_dir(&dir).unwrap().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    stack.push(path);
                    continue;
                }
                if path.extension().and_then(|e| e.to_str()) != Some("rs") {
                    continue;
                }
                let text = std::fs::read_to_string(&path).unwrap();
                for marker in ["t!(\"", "i18n::t(\"", "i18n::tf(\"", "i18n::t_in(", "i18n::tf_in(", "tf_in!("] {
                    let mut rest = text.as_str();
                    while let Some(pos) = rest.find(marker) {
                        let standalone = !rest[..pos].ends_with(|c: char| c.is_alphanumeric() || c == '_');
                        rest = &rest[pos + marker.len()..];
                        if !standalone {
                            continue;
                        }
                        let slice = match rest.find('"') {
                            Some(q) if marker.ends_with('(') => &rest[q + 1..],
                            _ => rest,
                        };
                        if let Some(end) = slice.find('"') {
                            let key = &slice[..end];
                            if key.contains('.') && !key.contains(' ') && !key.contains('{') && !base.contains_key(key) {
                                missing.push(format!("{}: {key}", path.display()));
                            }
                        }
                    }
                }
            }
        }
        assert!(missing.is_empty(), "missing keys: {missing:?}");
    }
}
