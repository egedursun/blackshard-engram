use collective_protocol::rules::{DAY_MS, HOUR_MS, MINUTE_MS, SECOND_MS};
use collective_protocol::rules::RULES;
use serde::Serialize;

use crate::i18n::Lang;

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct LocalRules {
    pub engram_tokens_per_hour: i64,
    pub total_tokens_per_hour: i64,
    pub concurrent_turns: i64,
    pub work_disk_gb: i64,
    pub cached_input_divisor: i64,
    pub sync_every_minutes: i64,
    pub recording_minutes: i64,
    pub voice_sample_seconds: i64,
    pub experience_audio_hours: i64,
    pub summary_idle_minutes: i64,
    pub compaction_percent: i64,
    pub max_message_files: i64,
    pub reach_lookback_days: i64,
    pub inner_states: i64,
    pub inner_state_chars: i64,
    pub inner_state_wakes: i64,
    pub update_first_minutes: i64,
    pub update_every_hours: i64,
    pub api_concurrent_requests: i64,
    pub feed_events: i64,
    pub feed_page: i64,
    pub feed_text_chars: i64,
    pub feed_delta_ms: i64,
    pub feed_change_ms: i64,
    pub serve_page: i64,
    pub serve_wait_seconds: i64,
    pub resource_page: i64,
    pub shell_output_ms: i64,
    pub shell_output_kb: i64,
    pub proactive_runs_kept: i64,
    pub progress_every_ms: i64,
    pub helper_message_chars: i64,
    pub feed_summary_chars: i64,
    pub serve_port: i64,
    pub serve_body_mb: i64,
    pub serve_keep_alive_seconds: i64,
    pub serve_poll_ms: i64,
    pub serve_settle_ms: i64,
    pub mcp_result_chars: i64,
    pub mcp_memory_wait_seconds: i64,
    pub mcp_list_check_seconds: i64,
    pub bridge_connect_seconds: i64,
    pub bridge_retry_seconds: i64,
    pub api_max_images: i64,
    pub api_stream_after_chars: i64,
    pub key_name_chars: i64,
    pub key_rate_limit_max: i64,
    pub hook_drain_ms: i64,
    pub hook_settle_ms: i64,
    pub hook_job_start_seconds: i64,
    pub hook_retry_first_ms: i64,
    pub hook_retry_max_ms: i64,
    pub engine_idle_seconds: i64,
    pub claude_tool_timeout_ms: i64,
    pub codex_tool_timeout_seconds: i64,
    pub grok_tool_timeout_seconds: i64,
    pub engine_start_seconds: i64,
    pub engine_catalog_seconds: i64,
    pub hook_reconnect_seconds: i64,
}

pub const LOCAL: LocalRules = LocalRules { engram_tokens_per_hour: 1_000_000, total_tokens_per_hour: 3_000_000, concurrent_turns: 4, work_disk_gb: 20, cached_input_divisor: 10, sync_every_minutes: 60, recording_minutes: 15, voice_sample_seconds: 30, experience_audio_hours: 24, summary_idle_minutes: 15, compaction_percent: 80, max_message_files: 10, reach_lookback_days: 7, inner_states: 10, inner_state_chars: 1000, inner_state_wakes: 1_000, update_first_minutes: 1, update_every_hours: 6, api_concurrent_requests: 10, feed_events: 20_000, feed_page: 500, feed_text_chars: 8_000, feed_delta_ms: 250, feed_change_ms: 300, serve_page: 200, serve_wait_seconds: 600, resource_page: 100, shell_output_ms: 300, shell_output_kb: 64, proactive_runs_kept: 500, progress_every_ms: 400, helper_message_chars: 4_000, feed_summary_chars: 300, serve_port: 7731, serve_body_mb: 64, serve_keep_alive_seconds: 10, serve_poll_ms: 500, serve_settle_ms: 300, mcp_result_chars: 500_000, mcp_memory_wait_seconds: 20, mcp_list_check_seconds: 2, bridge_connect_seconds: 5, bridge_retry_seconds: 2, api_max_images: 10, api_stream_after_chars: 160, key_name_chars: 60, key_rate_limit_max: 10_000, hook_drain_ms: 5_000, hook_settle_ms: 3_000, hook_job_start_seconds: 5, hook_retry_first_ms: 200, hook_retry_max_ms: 2_000, engine_idle_seconds: 600, claude_tool_timeout_ms: 2_147_483_647, codex_tool_timeout_seconds: 1_000_000_000_000_000_000, grok_tool_timeout_seconds: 2_147_483, engine_start_seconds: 15, engine_catalog_seconds: 600, hook_reconnect_seconds: 60 };

impl LocalRules {
    pub const fn sync_every_ms(&self) -> i64 {
        self.sync_every_minutes * MINUTE_MS
    }

    pub const fn recording_ms(&self) -> i64 {
        self.recording_minutes * MINUTE_MS
    }

    pub const fn voice_sample_ms(&self) -> i64 {
        self.voice_sample_seconds * SECOND_MS
    }

    pub const fn experience_audio_ms(&self) -> i64 {
        self.experience_audio_hours * HOUR_MS
    }

    pub const fn summary_idle_ms(&self) -> i64 {
        self.summary_idle_minutes * MINUTE_MS
    }

    pub const fn reach_lookback_ms(&self) -> i64 {
        self.reach_lookback_days * DAY_MS
    }

    pub const fn update_first_ms(&self) -> i64 {
        self.update_first_minutes * MINUTE_MS
    }

    pub const fn update_every_ms(&self) -> i64 {
        self.update_every_hours * HOUR_MS
    }
}

pub fn values(lang: Lang) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    for value in [serde_json::to_value(RULES), serde_json::to_value(LOCAL)].into_iter().flatten() {
        if let serde_json::Value::Object(map) = value {
            out.extend(map.into_iter().map(|(k, v)| (k, v.to_string())));
        }
    }
    let step = format!("{}{}{:02}", RULES.price_step_hundredths / 100, if lang == Lang::Tr { ',' } else { '.' }, RULES.price_step_hundredths % 100);
    out.push(("commission_percent".into(), RULES.commission_percent().to_string()));
    out.push(("price_step".into(), step));
    out
}

pub fn fill(lang: Lang, text: &str) -> String {
    if !text.contains("{rules.") {
        return text.to_string();
    }
    values(lang).into_iter().fold(text.to_string(), |text, (name, value)| text.replace(&format!("{{rules.{name}}}"), &value))
}

const _: () = {
    assert!(RULES.rating_min >= 0 && RULES.rating_max <= 9);
    assert!(LOCAL.engram_tokens_per_hour > 0 && LOCAL.engram_tokens_per_hour <= LOCAL.total_tokens_per_hour);
    assert!(LOCAL.concurrent_turns > 0 && LOCAL.work_disk_gb > 0 && LOCAL.cached_input_divisor > 0);
    assert!(LOCAL.sync_every_ms() <= 24 * HOUR_MS);
    assert!(LOCAL.update_first_minutes > 0 && LOCAL.update_every_hours > 0);
    assert!(LOCAL.api_concurrent_requests > 0);
    assert!(LOCAL.feed_page > 0 && LOCAL.feed_page < LOCAL.feed_events && LOCAL.serve_page > 0 && LOCAL.resource_page > 0);
    assert!(LOCAL.feed_summary_chars > 0 && LOCAL.serve_wait_seconds > 0 && LOCAL.feed_delta_ms > 0 && LOCAL.feed_change_ms > 0 && LOCAL.shell_output_ms > 0 && LOCAL.progress_every_ms > 0);
};

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn camel(name: &str) -> String {
        let mut out = String::new();
        let mut upper = false;
        for c in name.chars() {
            if c == '_' {
                upper = true;
            } else if upper {
                out.extend(c.to_uppercase());
                upper = false;
            } else {
                out.push(c);
            }
        }
        out
    }

    fn object(value: serde_json::Value) -> String {
        let fields: Vec<String> = value.as_object().unwrap().iter().map(|(k, v)| format!("  {}: {},", camel(k), v)).collect();
        format!("{{\n{}\n}} as const", fields.join("\n"))
    }

    fn interface() -> String {
        format!(
            "export const RULES = {};\n\nexport const LOCAL_RULES = {};\n\nexport const MICRO_PER_CREDIT = {};\n\nexport const SECOND_MS = {};\nexport const MINUTE_MS = {};\nexport const HOUR_MS = {};\nexport const DAY_MS = {};\n\nexport const RULES_FINGERPRINT =\n  \"{}\";\n",
            object(serde_json::to_value(RULES).unwrap()),
            object(serde_json::to_value(LOCAL).unwrap()),
            collective_protocol::api::MICRO_PER_CREDIT,
            collective_protocol::rules::SECOND_MS,
            collective_protocol::rules::MINUTE_MS,
            collective_protocol::rules::HOUR_MS,
            collective_protocol::rules::DAY_MS,
            collective_protocol::rules::fingerprint()
        )
    }

    fn root() -> std::path::PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
    }

    fn files(dir: &str, extension: &str) -> Vec<(String, String)> {
        let mut out = Vec::new();
        let mut stack = vec![root().join(dir)];
        while let Some(at) = stack.pop() {
            for entry in std::fs::read_dir(&at).into_iter().flatten().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    stack.push(path);
                } else if path.extension().is_some_and(|e| e == extension) {
                    let name = path.strip_prefix(root()).unwrap().display().to_string();
                    out.push((name, std::fs::read_to_string(&path).unwrap()));
                }
            }
        }
        out.sort();
        out
    }

    fn word(n: i64, lang: Lang) -> Option<&'static str> {
        let en = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
        let tr = ["sıfır", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz", "on", "on bir", "on iki"];
        let i = usize::try_from(n).ok()?;
        match lang {
            Lang::En => en.get(i).copied(),
            Lang::Tr => tr.get(i).copied(),
        }
    }

    fn renderings() -> Vec<String> {
        let r = RULES;
        let mut out: Vec<String> = Vec::new();
        let mut unit = |values: &[i64], en: &[&str], tr: &[&str]| {
            for &n in values {
                for lang in Lang::ALL {
                    let units = if lang == Lang::En { en } else { tr };
                    for u in units {
                        out.push(format!("{n}{u}"));
                        if let Some(w) = word(n, lang) {
                            out.push(format!("{w}{u}"));
                            let mut capital = w.chars();
                            if let Some(first) = capital.next() {
                                out.push(format!("{}{}{u}", first.to_uppercase(), capital.as_str()));
                            }
                        }
                    }
                }
            }
        };
        unit(&[r.earning_block_days, r.balance_grace_days, r.stale_after_days, r.max_queue_ttl_days], &[" days", "-day", " day"], &[" gün"]);
        unit(&[r.rating_window_months, r.rating_history_months], &[" months", "-month"], &[" ay"]);
        unit(&[r.code_minutes, r.lock_max_minutes], &[" minutes", "-minute"], &[" dakika"]);
        unit(&[r.lock_base_seconds], &[" seconds"], &[" saniye"]);
        unit(&[r.queue_ttl_hours], &[" hours", "-hour"], &[" saat"]);
        unit(&[r.max_message_mb], &[" MB"], &[]);
        unit(&[r.server_share_credits_per_month, r.storage_reservation_credits_per_gb, r.index_reservation_credits_per_gb, r.index_credits_per_gb_month, r.traffic_credits_per_gb], &[" credits"], &[" kredi"]);
        unit(&[r.max_custom], &[" Custom"], &[]);
        unit(&[r.max_specters], &[" Specters"], &[]);
        unit(&[r.search_per_minute], &[" a minute", " requests", " searches"], &[]);
        unit(&[LOCAL.concurrent_turns], &[" conversations", " at a time"], &[" konuşma"]);
        unit(&[LOCAL.recording_minutes, LOCAL.summary_idle_minutes], &[" minutes"], &[" dakika"]);
        unit(&[LOCAL.voice_sample_seconds], &[" seconds"], &[" saniye"]);
        unit(&[LOCAL.max_message_files], &[" files"], &[" dosya"]);
        unit(&[LOCAL.reach_lookback_days], &[" days"], &[" gün"]);
        unit(&[r.max_inspect], &[" people"], &[" kişi"]);
        unit(&[r.results_per_page], &[" results", " a page"], &[" sonuç"]);
        unit(&[r.max_criteria], &[" criteria"], &[" kriter"]);
        unit(&[r.max_rank_terms], &[" ranking", " terms"], &[" sıralama"]);
        unit(&[r.queue_per_engram, r.queue_total, r.max_queue], &[" messages", " waiting"], &[" mesaj", " bekleyen"]);
        unit(&[LOCAL.experience_audio_hours], &[" hours"], &[" saat"]);
        unit(&[LOCAL.update_every_hours], &[" hours"], &[" saat"]);
        unit(&[r.lock_free_attempts], &[" free", " wrong"], &[" deneme", " yanlış"]);
        out.push(format!("aynı anda {}", LOCAL.concurrent_turns));
        for max in [r.name_max_chars, r.specter_name_max_chars] {
            out.extend([format!("1 to {max}"), format!("1–{max}"), format!("1 ile {max}")]);
        }
        for lang in Lang::ALL {
            for unit in [" quotes", " alıntı"] {
                out.push(format!("{}{unit}", r.max_quotes));
                if let Some(w) = word(r.max_quotes, lang) {
                    out.push(format!("{w}{unit}"));
                }
            }
        }
        out.extend([format!("{} records", grouped(r.top_docs, ',')), format!("{} kayd", grouped(r.top_docs, '.'))]);
        for p in [r.owner_share_percent, r.commission_percent(), LOCAL.compaction_percent] {
            out.extend([format!("{p}%"), format!("%{p}"), format!("yüzde {p}")]);
        }
        out.push(format!("dakikada {}", r.search_per_minute));
        for (a, b) in [(r.rating_min, r.rating_max), (r.description_min_chars, r.description_max_chars)] {
            out.extend([format!("{a} to {b}"), format!("{a} ile {b}"), format!("{a}–{b}"), format!("{a}-{b}")]);
        }
        let step = values(Lang::En).into_iter().chain(values(Lang::Tr)).filter(|(k, _)| k == "price_step").map(|(_, v)| v);
        out.extend(step.flat_map(|v| [format!("{v} credit"), format!("{v} kredi")]));
        if LOCAL.sync_every_minutes == 60 {
            out.extend(["every hour".to_string(), "saatte bir".to_string()]);
        }
        if LOCAL.cached_input_divisor == 10 {
            out.extend(["a tenth".to_string(), "onda bir".to_string()]);
        }
        out.sort();
        out.dedup();
        out
    }

    fn written(text: &str, rendering: &str) -> Vec<usize> {
        text.match_indices(rendering)
            .map(|(i, _)| i)
            .filter(|&i| !text[..i].chars().last().is_some_and(|c| c.is_alphanumeric() || c == '.' || c == ','))
            .filter(|&i| !text[i + rendering.len()..].chars().next().is_some_and(|c| c.is_ascii_digit()))
            .collect()
    }

    fn line_of(text: &str, at: usize) -> String {
        let start = text[..at].rfind('\n').map_or(0, |i| i + 1);
        let end = text[at..].find('\n').map_or(text.len(), |i| at + i);
        text[start..end].trim().to_string()
    }

    const NOT_RULES: [(&str, &str, &str); 18] = [
        ("chat.ts", "lastWeek", "date group of the conversation list"),
        ("core.json", "too_many_attachments", "attachments of a chat message"),
        ("dna.ts", "bandRange", "population bands of a polygenic score"),
        ("dna.ts", "statAlarming", "population band of a polygenic score"),
        ("automation.ts", "cronPlaceholder", "cron example"),
        ("automation.ts", "fieldsHelp", "cron syntax"),
        ("automation.ts", "Seçtiğin gün ve saatte bir", "a trigger's chosen day and hour"),
        ("automation.ts", "her 3 saatte bir", "a trigger interval example"),
        ("ai.json", "\"hour\"", "a trigger interval unit"),
        ("chat.ts", "validityOptions", "API key lifetimes the user picks"),
        ("about.ts", "API and MCP connections safe", "API key lifetimes the user picks"),
        ("about.ts", "API ve MCP bağlantıları güvenli", "API key lifetimes the user picks"),
        ("people.ts", "noUpcoming", "the upcoming days window of the people page"),
        ("legal.ts", "BlackShard's liability is limited", "liability period of the terms"),
        ("legal.ts", "sorumluluğu doğrudan zararlarla", "liability period of the terms"),
        ("legal.ts", "free of charge within 30 days", "statutory answer period for data requests"),
        ("legal.ts", "en geç 30 gün içinde", "statutory answer period for data requests"),
        ("core.json", "handshake_timeout", "network timeout"),
    ];
    const FORCE_MAJEURE: [&str; 2] = ["events outside their control", "Doğal afet, salgın"];

    #[test]
    fn no_text_writes_a_rule_value_by_hand() {
        let mut texts = files("src/i18n/locales", "ts");
        texts.retain(|(name, _)| !name.ends_with("rule-words.ts"));
        texts.extend(files("src-tauri/locales", "json"));
        texts.extend(files("src-tauri/prompts", "md"));
        let mut found = Vec::new();
        for (name, text) in &texts {
            for rendering in renderings() {
                for at in written(text, &rendering) {
                    let line = line_of(text, at);
                    let unrelated = NOT_RULES.iter().any(|(file, part, _)| name.ends_with(file) && line.contains(part)) || (name.ends_with("legal.ts") && FORCE_MAJEURE.iter().any(|p| line.contains(p)));
                    if !unrelated {
                        found.push(format!("{name}: [{rendering}] {}", line.chars().take(160).collect::<String>()));
                    }
                }
            }
        }
        assert!(found.is_empty(), "write rule values from RULES (TS: @/lib/rules.generated, ./rule-words; JSON: {{rules.name}}); an unrelated number goes in NOT_RULES with its reason:\n{}", found.join("\n"));
    }

    #[test]
    fn every_rule_placeholder_is_filled() {
        for lang in Lang::ALL {
            for (name, text) in files("src-tauri/locales", "json").into_iter().chain(files("src-tauri/prompts", "md")) {
                let filled = fill(lang, &text);
                assert!(!filled.contains("{rules."), "{name} names a rule that doesn't exist: {}", filled[filled.find("{rules.").unwrap()..].chars().take(40).collect::<String>());
            }
        }
        assert_eq!(crate::i18n::t_in(Lang::En, "core.collective.rating.score"), format!("A rating is a whole number from {} to {}.", RULES.rating_min, RULES.rating_max));
    }

    fn usd_rate() -> String {
        format!("${}.{:03},", RULES.payout_micro_usd_per_credit / 1_000_000, RULES.payout_micro_usd_per_credit / 1000 % 1000)
    }

    fn cap(lang: Lang) -> String {
        let hundredths = 10_000 / RULES.owner_share_percent;
        format!("{}{}{:02}", hundredths / 100, if lang == Lang::Tr { ',' } else { '.' }, hundredths % 100)
    }

    fn sync_words(lang: Lang) -> String {
        let (m, h) = (LOCAL.sync_every_minutes, LOCAL.sync_every_minutes / 60);
        match (lang, m % 60 == 0, h) {
            (Lang::En, true, 1) => "every hour".into(),
            (Lang::En, true, _) => format!("every {h} hours"),
            (Lang::En, false, _) => format!("every {m} minutes"),
            (Lang::Tr, true, 1) => "saatte bir".into(),
            (Lang::Tr, true, _) => format!("{h} saatte bir"),
            (Lang::Tr, false, _) => format!("{m} dakikada bir"),
        }
    }

    fn update_words(lang: Lang) -> (String, String) {
        let (m, h) = (LOCAL.update_first_minutes, LOCAL.update_every_hours);
        match lang {
            Lang::En => (if m == 1 { "1 minute".into() } else { format!("{m} minutes") }, if h == 1 { "every hour".into() } else { format!("every {h} hours") }),
            Lang::Tr => (format!("{m} dakika"), if h == 1 { "saatte bir".into() } else { format!("{h} saatte bir") }),
        }
    }

    fn told() -> Vec<String> {
        let (r, l) = (RULES, LOCAL);
        let step_tr = values(Lang::Tr).into_iter().find(|(k, _)| k == "price_step").map(|(_, v)| v).unwrap_or_default();
        let step_en = if r.price_step_hundredths == 1 { "in hundredths of a credit".to_string() } else { format!("in steps of {} credits", r.price_step_hundredths as f64 / 100.0) };
        let hold_en = if r.reply_traffic_hold_credits == 1 { "1 credit".to_string() } else { format!("{} credits", r.reply_traffic_hold_credits) };
        let (first_en, every_en) = update_words(Lang::En);
        let (first_tr, every_tr) = update_words(Lang::Tr);
        vec![
            format!("The app checks {first_en} after it starts and then {every_en} while it stays open"),
            format!("Uygulama açıldıktan {first_tr} sonra, sonra açık kaldığı sürece {every_tr} denetler"),
            format!("(up to {} minutes, rejected if it is silent)", l.recording_minutes),
            format!("quiet for {} minutes, the memory", l.summary_idle_minutes),
            format!("everyone it talked with in the last {} days", l.reach_lookback_days),
            format!("son {} günde konuştuğu ya da", l.reach_lookback_days),
            format!("passes {}% of the context size", l.compaction_percent),
            format!("rate the other once from {} to {}:", r.rating_min, r.rating_max),
            format!("together: {} a minute per engram", r.search_per_minute),
            format!("a description ({} to {} characters:", r.description_min_chars, r.description_max_chars),
            format!("the unweighted {}–{} spread of votes and the value at the end of each of the last {} months", r.rating_min, r.rating_max, r.rating_history_months),
            format!("{} are free, then the wait starts at {} seconds and doubles up to {} minutes", r.lock_free_attempts, r.lock_base_seconds, r.lock_max_minutes),
            format!("and up to {} Customs", r.max_custom),
            format!("pays the owner {}% (held {} days) and Collective {}%", r.owner_share_percent, r.earning_block_days, r.commission_percent()),
            format!("is at most {} MB in both directions", r.max_message_mb),
            format!("doesn't fit in {} MB is named", r.max_message_mb),
            format!("each copy holds a reservation per GB, the storage cost of the {} days after", r.balance_grace_days),
            format!("synced in the last {} days", r.stale_after_days),
            format!("may spend at most the owner's {}% of what", r.owner_share_percent),
            format!("If no credits arrive within {} days", r.balance_grace_days),
            format!("the renewed key wasn't entered within {} days", r.balance_grace_days),
            format!("if the new key isn't entered within {} days", r.balance_grace_days),
            format!("{} at a time)", l.concurrent_turns),
            format!("counts as 1/{} toward the token limits", l.cached_input_divisor),
            format!("Sync runs {} while the profile is open", sync_words(Lang::En)),
            format!("({} months after the reply)", r.rating_window_months),
            format!("ratings over the last {} months", r.rating_window_months),
            format!("price per reply {step_en}"),
            format!("the message's traffic and {hold_en} for the reply's traffic"),
            format!("sends up to {} files, drawings", l.max_message_files),
            format!("A page holds {} people", r.results_per_page),
            format!("so the owner keeps {}% and Collective {}%", r.owner_share_percent, r.commission_percent()),
            format!("böylece sahibe yüzde {}, Collective'e yüzde {} kalır", r.owner_share_percent, r.commission_percent()),
            format!("earnings whose {}-day block has ended", r.earning_block_days),
            format!("{} günlük blokajı bitmiş kazanç", r.earning_block_days),
            format!("at most the earner's {}% each", r.owner_share_percent),
            format!("her kazanandan en fazla yüzde {}", r.owner_share_percent),
            format!("credits × {} the provider's fee", usd_rate()),
            format!("kredi × {} sağlayıcının ücreti", usd_rate()),
            format!("A quote holds {} minutes", r.quote_minutes),
            format!("Bir teklif {} dakika geçerlidir", r.quote_minutes),
            format!("({} × what Collective keeps", cap(Lang::En)),
            format!("tutarının {} katı)", cap(Lang::Tr)),
            format!("a name (1 to {} characters", r.specter_name_max_chars),
            format!("bir ad (1–{} karakter", r.specter_name_max_chars),
            format!("up to {} quotes from their Specter cards", r.max_quotes),
            format!("en fazla {} alıntı", r.max_quotes),
            format!("Bir sayfada {} kişi vardır", r.results_per_page),
            format!("The best {} records of each criterion", grouped(r.top_docs, ',')),
            format!("Her kriterin en iyi {} kaydı", grouped(r.top_docs, '.')),
            format!("en fazla {} dosya, çizim", l.max_message_files),
            format!("the {}-day rule at query time, and allows {} searches and inspections a minute per engram", r.stale_after_days, r.search_per_minute),
            format!("After {} wrong passwords, sign-in is locked for {} seconds, and the lock doubles with every further failure up to {} minutes", r.lock_free_attempts, r.lock_base_seconds, r.lock_max_minutes),
            format!("{} free attempts, then a wait from {} seconds doubling up to {} minutes", r.lock_free_attempts, r.lock_base_seconds, r.lock_max_minutes),
            format!("bağlam boyutunda yüzde {} sınırını aşınca", l.compaction_percent),
            format!("(en fazla {} dakika; sessizse reddedilir)", l.recording_minutes),
            format!("konuşma {} dakika sessiz kalınca", l.summary_idle_minutes),
            format!("sahibine %{} ({} gün blokajlı) ve Collective'e %{} öder", r.owner_share_percent, r.earning_block_days, r.commission_percent()),
            format!("ödediğinden sahibe kalan payı (yüzde {}) harcayabilir", r.owner_share_percent),
            format!("; {step_tr} kredi hassasiyetle cevap başına fiyat"),
            format!("birbirini bir kez {} ile {} arasında puanlayabilir", r.rating_min, r.rating_max),
            format!("bir açıklama ({}–{} karakter:", r.description_min_chars, r.description_max_chars),
            format!("ikisi de ağırlıksız {}–{} oy dağılımını ve son {} ayın her ayının sonundaki değeri", r.rating_min, r.rating_max, r.rating_history_months),
            format!("ilk {} deneme serbesttir, sonra bekleme {} saniyeden başlar ve her seferinde ikiye katlanarak en fazla {} dakikaya çıkar", r.lock_free_attempts, r.lock_base_seconds, r.lock_max_minutes),
            format!("en fazla {} Custom'ı vardır", r.max_custom),
            format!("en fazla {} MB'tır", r.max_message_mb),
            format!("{} MB'a sığmayanların", r.max_message_mb),
            format!("Her kopya GB başına bir rezervasyon, yani bakiye bittikten sonraki {} günün", r.balance_grace_days),
            format!("son {} günde sync yapmış", r.stale_after_days),
            format!("{} gün içinde kredi gelmezse", r.balance_grace_days),
            format!("yeni anahtar {} gün içinde girilmediği için", r.balance_grace_days),
            format!("yeni anahtar {} gün içinde girilmezse", r.balance_grace_days),
            format!("engram başına dakikada {} ile sınırlıdır", r.search_per_minute),
            format!("aynı anda {})", l.concurrent_turns),
            format!("token sınırlarına 1/{} oranında sayılır", l.cached_input_divisor),
            format!("Sync profil açıkken {},", sync_words(Lang::Tr)),
            format!("(cevaptan sonra {} ay)", r.rating_window_months),
            format!("son {} ayda verdiği", r.rating_window_months),
            format!("mesajın trafiği ve cevabın trafiği için {} kredi ayrılır", r.reply_traffic_hold_credits),
            format!("{} yanlış şifreden sonra giriş {} saniye kilitlenir; sonraki her hatada süre iki katına çıkar, en fazla {} dakikaya kadar", r.lock_free_attempts, r.lock_base_seconds, r.lock_max_minutes),
            format!("ilk {} deneme serbesttir, sonra bekleme {} saniyeden başlar ve ikiye katlanarak en fazla {} dakikaya çıkar", r.lock_free_attempts, r.lock_base_seconds, r.lock_max_minutes),
            format!("bakiyeyi ve {} gün kuralını sorgu anında uygular; engram başına dakikada {} arama ve incelemeye izin verir", r.stale_after_days, r.search_per_minute),
        ]
    }

    const DOCS_NOT_RULES: [&str; 8] = ["**Active for:**", "**Geçerlilik süresi:**", "Only the pieces Collective is missing are uploaded", "A message carries at most", "Bir mesaj en fazla", "missed times of the last seven days", "son yedi günde kaçan zamanlar", "PreventUserIdleSystemSleep"];

    fn grouped(n: i64, mark: char) -> String {
        let text = n.to_string();
        let mut out = String::new();
        for (i, c) in text.chars().enumerate() {
            if i > 0 && (text.len() - i).is_multiple_of(3) {
                out.push(mark);
            }
            out.push(c);
        }
        out
    }

    #[test]
    fn the_docs_tell_the_rules_as_they_are() {
        let mut docs = files("docs/en", "md");
        docs.extend(files("docs/tr", "md"));
        docs.extend(files("docs/api", "yaml"));
        let told = told();
        let all: String = docs.iter().map(|(_, t)| t.as_str()).collect();
        let missing: Vec<&String> = told.iter().filter(|t| !all.contains(t.as_str())).collect();
        assert!(missing.is_empty(), "the docs no longer tell these rules as they are: {missing:?}");
        let mut found = Vec::new();
        for (name, text) in &docs {
            for rendering in renderings() {
                for at in written(text, &rendering) {
                    let covered = told.iter().any(|t| text.match_indices(t.as_str()).any(|(i, _)| i <= at && at < i + t.len())) || DOCS_NOT_RULES.iter().any(|p| line_of(text, at).contains(p));
                    if !covered {
                        found.push(format!("{name}: [{rendering}] {}", line_of(text, at).chars().take(160).collect::<String>()));
                    }
                }
            }
        }
        assert!(found.is_empty(), "a rule written in the docs must be one of the renderings in told():\n{}", found.join("\n"));
    }

    const COLLECTIVE_CODE: [&str; 6] = ["src-tauri/src/collective", "src-tauri/src/specters", "src-tauri/src/serve", "src/pages/collective", "src/components/chat/collective", "src/lib/api"];

    const TECHNICAL: [&str; 42] = [
        "QUOTE_DELAY_MS",
        "POLL_MS",
        "BOND_DIM",
        "ROOM", "FILE_OVERHEAD", "CLIP_WORDS", "CHECK_EVERY", "WATCH_EVERY", "RETRY_MIN", "RETRY_MAX", "NONCE", "VERSION", "MISSING_BATCH",
        "PARALLEL", "GB", "MANIFEST_FORMAT", "MIN_CHUNK", "AVG_CHUNK", "MAX_CHUNK", "TAG", "HEADROOM", "DEFAULT_PORT",
        "MAX_NAME_CHARS", "MAX_RATE_LIMIT", "BLOCK", "MAX_BODY_BYTES", "UNREACHABLE", "PARSE_ERROR", "RESULT_CHARS", "MEMORY_WAIT", "LIST_CHECK", "MAX_IMAGES",
        "MAX_FILES", "STREAM_AFTER_CHARS", "RESEND_SECONDS", "KEY_PAGE", "PPM", "FIRST", "SHOWN", "PAGE", "EXPERT", "PROBE",
    ];

    fn is_test_file(name: &str) -> bool {
        let file = name.rsplit(['/', '\\']).next().unwrap_or(name);
        file == "tests.rs" || file.ends_with("_tests.rs") || file.contains(".test.") || name.split(['/', '\\']).any(|part| part == "test" || part == "tests")
    }

    fn production_part(text: &str) -> String {
        let lines: Vec<&str> = text.lines().collect();
        let cut = lines.windows(2).position(|w| w[0].trim() == "#[cfg(test)]" && w[1].trim_start().starts_with("mod ")).unwrap_or(lines.len());
        lines[..cut].join("\n")
    }

    fn literal_numbers(name: &str, text: &str, rust: bool) -> Vec<String> {
        if is_test_file(name) {
            return Vec::new();
        }
        let text = if rust { production_part(text) } else { text.to_string() };
        let mut found = Vec::new();
        for (n, line) in text.lines().enumerate() {
            let declared = if rust { line.trim().strip_prefix("pub(crate) const ").or_else(|| line.trim().strip_prefix("pub const ")).or_else(|| line.trim().strip_prefix("const ")) } else { line.strip_prefix("export const ").or_else(|| line.strip_prefix("const ")) };
            let Some(rest) = declared else { continue };
            let constant: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
            if constant.is_empty() || constant.chars().any(|c| c.is_ascii_lowercase()) || TECHNICAL.contains(&constant.as_str()) {
                continue;
            }
            let value = rest.split_once('=').map(|(_, v)| v).unwrap_or("");
            let literal = value.char_indices().any(|(i, c)| c.is_ascii_digit() && !value[..i].chars().last().is_some_and(|p| p.is_ascii_alphanumeric() || p == '_' || p == '.'));
            let derived = value.contains("RULES") || value.contains("LOCAL");
            if literal && !derived && !value.contains('"') && !value.contains('`') {
                found.push(format!("{name}:{}: {}", n + 1, line.trim()));
            }
        }
        found
    }

    #[test]
    fn the_rules_scan_reads_production_code_and_leaves_tests_their_fixtures() {
        let rust = "pub const STORAGE_CREDITS: i64 = 2;\nconst FROM_RULES: i64 = RULES.max_custom;\nconst PAGE: usize = 50;\nconst NAME: &str = \"v2\";\n#[cfg(test)]\npub fn at() {}\nconst AFTER_HELPER: i64 = 3;\n#[cfg(test)]\nmod tests {\n    const FIXTURE: i64 = 1_000_000;\n}\n";
        let found = literal_numbers("src-tauri/src/collective/x.rs", rust, true);
        assert_eq!(found, ["src-tauri/src/collective/x.rs:1: pub const STORAGE_CREDITS: i64 = 2;", "src-tauri/src/collective/x.rs:7: const AFTER_HELPER: i64 = 3;"]);
        assert!(literal_numbers("src-tauri/src/collective/tests.rs", rust, true).is_empty());
        assert!(literal_numbers("src-tauri/src/collective/server_setting/tests.rs", rust, true).is_empty());
        let ts = "export const MAX_SPECTERS = 5;\nconst SHOWN = 8;\nconst LIMIT = RULES.maxSpecters;\n";
        assert_eq!(literal_numbers("src/pages/collective/limits.ts", ts, false), ["src/pages/collective/limits.ts:1: export const MAX_SPECTERS = 5;"]);
        for name in ["src/pages/collective/limits.test.tsx", "src/pages/collective/limits.integration.test.ts", "src/lib/api/test/fixtures.ts"] {
            assert!(literal_numbers(name, ts, false).is_empty(), "{name}");
        }
    }

    #[test]
    fn collective_code_takes_its_numbers_from_the_rules() {
        let mut found = Vec::new();
        for dir in COLLECTIVE_CODE {
            for extension in ["rs", "ts", "tsx"] {
                for (name, text) in files(dir, extension) {
                    found.extend(literal_numbers(&name, &text, extension == "rs"));
                }
            }
        }
        assert!(found.is_empty(), "a Collective number belongs in RULES (shared) or LOCAL (BlackShard only); a technical one goes in TECHNICAL:\n{}", found.join("\n"));
    }

    mod integration {
        use super::*;

        #[test]
        fn the_interface_reads_the_rules_from_here() {
            let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/lib/rules.generated.ts");
            if std::env::var_os("BLACKSHARD_WRITE_RULES").is_some() {
                std::fs::write(&path, interface()).unwrap();
            }
            let written = std::fs::read_to_string(&path).unwrap_or_default();
            assert_eq!(written, interface(), "src/lib/rules.generated.ts is behind the rules; run BLACKSHARD_WRITE_RULES=1 cargo test the_interface_reads_the_rules_from_here");
        }
    }
}

