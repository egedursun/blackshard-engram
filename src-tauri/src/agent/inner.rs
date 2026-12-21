use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{AppError, AppResult};
use crate::rules::LOCAL;
use crate::user_data::UserData;

pub const SETTING: &str = "proactive_inner";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Thought,
    Feeling,
    Intent,
    Curiosity,
    Action,
}

impl Kind {
    pub fn key(self) -> &'static str {
        match self {
            Kind::Thought => "thought",
            Kind::Feeling => "feeling",
            Kind::Intent => "intent",
            Kind::Curiosity => "curiosity",
            Kind::Action => "action",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Inner {
    pub id: String,
    pub kind: Kind,
    pub text: String,
    #[serde(default)]
    pub wakes: Option<u32>,
    #[serde(default, skip_serializing)]
    pub once: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    pub kind: Kind,
    pub text: String,
    #[serde(default)]
    pub wakes: Option<u32>,
}

fn guard() -> &'static Mutex<()> {
    static GUARD: Mutex<()> = Mutex::new(());
    &GUARD
}

pub fn load(data: &UserData) -> AppResult<Vec<Inner>> {
    let raw = crate::db::get_setting(&*data.conn()?, SETTING)?;
    let items: Vec<Value> = raw.as_deref().and_then(|r| serde_json::from_str(r).ok()).unwrap_or_default();
    Ok(items.into_iter().filter_map(|v| serde_json::from_value::<Inner>(v).ok()).map(settle).filter(|i| !i.text.trim().is_empty()).take(LOCAL.inner_states as usize).collect())
}

fn store(data: &UserData, items: &[Inner]) -> AppResult<()> {
    let text = serde_json::to_string(items).map_err(|e| AppError::Internal(e.to_string()))?;
    crate::db::set_setting(&*data.conn()?, SETTING, &text)
}

fn change(data: &UserData, edit: impl FnOnce(&mut Vec<Inner>) -> AppResult<()>) -> AppResult<Vec<Inner>> {
    let _held = crate::state::lock(guard());
    let mut items = load(data)?;
    edit(&mut items)?;
    store(data, &items)?;
    Ok(items)
}

fn settle(mut item: Inner) -> Inner {
    if item.once && item.wakes.is_none() {
        item.wakes = Some(1);
    }
    item.once = false;
    item
}

fn wakes(draft: &Draft) -> AppResult<Option<u32>> {
    match draft.wakes {
        Some(n) if n == 0 || i64::from(n) > LOCAL.inner_state_wakes => Err(AppError::Validation(crate::t!("core.proactive.inner.wakes", max = LOCAL.inner_state_wakes))),
        other => Ok(other),
    }
}

fn clean(text: &str) -> AppResult<String> {
    let text = text.trim();
    if text.is_empty() {
        return Err(AppError::Validation(crate::t!("core.proactive.inner.empty")));
    }
    if text.chars().count() > LOCAL.inner_state_chars as usize {
        return Err(AppError::Validation(crate::t!("core.proactive.inner.too_long", max = LOCAL.inner_state_chars)));
    }
    Ok(text.to_string())
}

pub fn add(data: &UserData, draft: &Draft, now: i64) -> AppResult<Vec<Inner>> {
    let text = clean(&draft.text)?;
    let wakes = wakes(draft)?;
    change(data, |items| {
        if items.len() >= LOCAL.inner_states as usize {
            return Err(AppError::Validation(crate::t!("core.proactive.inner.full", max = LOCAL.inner_states)));
        }
        items.push(Inner { id: crate::chat::store::new_id(), kind: draft.kind, text, wakes, once: false, created_at: now, updated_at: now });
        Ok(())
    })
}

pub fn edit(data: &UserData, id: &str, draft: &Draft, now: i64) -> AppResult<Vec<Inner>> {
    let text = clean(&draft.text)?;
    let wakes = wakes(draft)?;
    change(data, |items| {
        let item = items.iter_mut().find(|i| i.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.proactive.inner.not_found")))?;
        item.kind = draft.kind;
        item.text = text;
        item.wakes = wakes;
        item.updated_at = now;
        Ok(())
    })
}

pub fn remove(data: &UserData, id: &str) -> AppResult<Vec<Inner>> {
    change(data, |items| {
        items.retain(|i| i.id != id);
        Ok(())
    })
}

pub fn spend(data: &UserData, used: &[Inner]) -> AppResult<()> {
    if !used.iter().any(|i| i.wakes.is_some()) {
        return Ok(());
    }
    change(data, |items| {
        for item in items.iter_mut() {
            if used.iter().any(|u| u.wakes.is_some() && u.id == item.id && u.updated_at == item.updated_at) {
                item.wakes = item.wakes.map(|n| n.saturating_sub(1));
            }
        }
        items.retain(|i| i.wakes != Some(0));
        Ok(())
    })
    .map(|_| ())
}

fn section(items: &[Inner], intro: &str) -> String {
    if items.is_empty() {
        return String::new();
    }
    format!("\n\n{}\n\n{}", crate::i18n::t(intro), crate::t!("ai.proactive.inner.body"))
}

fn wrap(items: &[Inner]) -> String {
    let lines = items
        .iter()
        .map(|i| {
            let tag = crate::i18n::t(&format!("ai.proactive.inner.tags.{}", i.kind.key()));
            format!("<{tag}>{}</{tag}>", i.text.trim())
        })
        .collect::<Vec<_>>()
        .join("\n");
    crate::t!("ai.proactive.inner.block", items = lines)
}

pub fn rules(items: &[Inner]) -> String {
    section(items, "ai.proactive.inner.wake")
}

pub fn tail(items: &[Inner]) -> String {
    if items.is_empty() {
        return String::new();
    }
    format!("\n\n{}", wrap(items))
}

pub struct Chat {
    pub rules: String,
    pub tail: String,
}

pub fn chat(data: &UserData) -> Chat {
    let items = load(data).unwrap_or_default();
    if items.is_empty() {
        return Chat { rules: String::new(), tail: String::new() };
    }
    Chat { rules: section(&items, "ai.proactive.inner.chat"), tail: tail(&items) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::i18n::{t_in, tf_in, Lang};

    fn item(id: &str, kind: Kind, wakes: Option<u32>) -> Inner {
        Inner { id: id.into(), kind, text: format!("{id} metni"), wakes, once: false, created_at: 1, updated_at: 1 }
    }

    #[test]
    fn every_inner_state_reaches_the_turn_in_its_own_tag_and_the_rules_name_every_tag() {
        assert_eq!(tail(&[]), "");
        assert_eq!(rules(&[]), "");
        for lang in Lang::ALL {
            let rules = t_in(lang, "ai.proactive.inner.body");
            let wrapped = tf_in(lang, "ai.proactive.inner.block", &[("items", &"ITEMS")]);
            assert!(wrapped.contains("ITEMS") && !wrapped.contains("{items}"), "{lang:?}");
            let open = wrapped.split('\n').next().unwrap_or_default().to_string();
            for intro in ["wake", "chat"] {
                assert!(t_in(lang, &format!("ai.proactive.inner.{intro}")).contains(&open), "{lang:?} {intro}");
            }
            for kind in [Kind::Thought, Kind::Feeling, Kind::Intent, Kind::Curiosity, Kind::Action] {
                let tag = t_in(lang, &format!("ai.proactive.inner.tags.{}", kind.key()));
                assert!(!tag.is_empty() && !tag.contains(' ') && rules.contains(&format!("<{tag}>")), "{lang:?} {kind:?}");
            }
            for key in ["empty", "not_found"] {
                let key = format!("core.proactive.inner.{key}");
                assert_ne!(t_in(lang, &key), key);
            }
            for key in ["too_long", "full"] {
                let text = tf_in(lang, &format!("core.proactive.inner.{key}"), &[("max", &7)]);
                assert!(text.contains('7') && !text.contains("{max}"), "{lang:?} {key}");
            }
        }
    }

    mod integration {
        use super::*;

        #[test]
        fn a_one_time_state_is_spent_after_one_wake_and_a_lasting_one_stays_within_the_limits() {
            let root = crate::testing::TempDir::new("inner");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let draft = |kind, text: &str, wakes: Option<u32>| Draft { kind, text: text.into(), wakes };
            assert!(add(&data, &draft(Kind::Feeling, "   ", None), 1).is_err());
            assert!(add(&data, &draft(Kind::Feeling, &"a".repeat(LOCAL.inner_state_chars as usize + 1), None), 1).is_err());
            assert!(add(&data, &draft(Kind::Feeling, &"ş".repeat(LOCAL.inner_state_chars as usize), None), 1).is_ok());
            let once = add(&data, &draft(Kind::Intent, "ona şarkı yap", Some(1)), 2).unwrap().pop().unwrap();
            for i in 2..LOCAL.inner_states {
                add(&data, &draft(Kind::Thought, &format!("düşünce {i}"), None), 3).unwrap();
            }
            assert!(add(&data, &draft(Kind::Curiosity, "bir fazla", None), 4).is_err());
            let chat = chat(&data);
            assert!(!chat.rules.is_empty() && chat.tail.contains("düşünce 2") && chat.tail.contains("ona şarkı yap"), "counted and repeating states both reach conversations");
            let used = load(&data).unwrap();
            let edited = edit(&data, &used[0].id, &draft(Kind::Curiosity, "değişti", None), 5).unwrap();
            assert_eq!(edited[0].kind, Kind::Curiosity);
            spend(&data, &used).unwrap();
            let left = load(&data).unwrap();
            assert_eq!(left.len(), LOCAL.inner_states as usize - 1);
            assert!(!left.iter().any(|i| i.id == once.id));
            let later = edit(&data, &left[1].id, &draft(Kind::Thought, "tek sefer oldu", Some(1)), 6).unwrap();
            spend(&data, &[item(&later[1].id, Kind::Thought, Some(1))]).unwrap();
            assert!(load(&data).unwrap().iter().any(|i| i.id == later[1].id), "a state edited after the wake began is not spent");
            assert_eq!(remove(&data, &later[0].id).unwrap().len(), LOCAL.inner_states as usize - 2);
        }

        #[test]
        fn a_counted_state_lasts_its_wakes_and_old_one_time_states_become_one_wake() {
            let root = crate::testing::TempDir::new("inner-count");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let draft = |wakes: Option<u32>| Draft { kind: Kind::Action, text: "Deniz'e mektup yazdım".into(), wakes };
            assert!(add(&data, &draft(Some(0)), 1).is_err());
            assert!(add(&data, &draft(Some(LOCAL.inner_state_wakes as u32 + 1)), 1).is_err());
            assert!(add(&data, &draft(Some(LOCAL.inner_state_wakes as u32)), 1).is_ok());
            remove(&data, &load(&data).unwrap()[0].id).unwrap();
            add(&data, &draft(Some(3)), 1).unwrap();
            assert!(chat(&data).tail.contains("mektup"), "a counted state reaches conversations too");
            for _ in 0..5 {
                chat(&data);
            }
            assert_eq!(load(&data).unwrap()[0].wakes, Some(3), "chat messages never count");
            for left in [2, 1] {
                spend(&data, &load(&data).unwrap()).unwrap();
                assert_eq!(load(&data).unwrap()[0].wakes, Some(left));
            }
            spend(&data, &load(&data).unwrap()).unwrap();
            assert!(load(&data).unwrap().is_empty(), "spent after its last wake");
            let legacy = r#"[{"id":"a","kind":"feeling","text":"eski","once":true,"createdAt":1,"updatedAt":1},{"id":"b","kind":"thought","text":"kalıcı","once":false,"createdAt":1,"updatedAt":1}]"#;
            crate::db::set_setting(&*data.conn().unwrap(), SETTING, legacy).unwrap();
            let read = load(&data).unwrap();
            assert_eq!((read[0].wakes, read[1].wakes), (Some(1), None));
            let stored = crate::db::get_setting(&*data.conn().unwrap(), SETTING).unwrap();
            assert!(stored.is_some());
            add(&data, &draft(None), 2).unwrap();
            let rewritten = crate::db::get_setting(&*data.conn().unwrap(), SETTING).unwrap().unwrap();
            assert!(!rewritten.contains("\"once\"") && rewritten.contains("\"wakes\":1"), "{rewritten}");
        }
    }
}
