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
    pub message_chars: i64,
    pub log_file_kb: i64,
    pub log_files_kept: i64,
    pub speech_input_chars: i64,
    pub feed_summary_chars: i64,
    pub serve_port: i64,
    pub serve_body_mb: i64,
    pub transcription_mb: i64,
    pub serve_keep_alive_seconds: i64,
    pub serve_poll_ms: i64,
    pub serve_settle_ms: i64,
    pub serve_rebind_tries: i64,
    pub serve_rebind_ms: i64,
    pub world_wait_seconds: i64,
    pub mcp_result_chars: i64,
    pub mcp_memory_wait_seconds: i64,
    pub mcp_list_check_seconds: i64,
    pub bridge_connect_seconds: i64,
    pub bridge_retry_seconds: i64,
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
    pub trigger_settle_seconds: i64,
    pub web_engine_stale_hours: i64,
    pub context_min_tokens: i64,
    pub context_max_tokens: i64,
    pub complete_seconds: i64,
    pub association_fragment_chars: i64,
    pub max_image_mb: i64,
    pub max_media_mb: i64,
    pub image_edge_px: i64,
    pub engine_login_seconds: i64,
    pub engine_stderr_kb: i64,
    pub api_max_output_tokens: i64,
    pub api_pending_mb: i64,
    pub max_tool_servers: i64,
    pub max_server_secrets: i64,
    pub remote_stdio_start_seconds: i64,
    pub remote_http_start_seconds: i64,
    pub remote_call_seconds: i64,
    pub remote_login_seconds: i64,
    pub document_embed_chars: i64,
    pub document_section_chars: i64,
    pub document_sections: i64,
    pub card_page_tokens: i64,
    pub collective_list_page: i64,
    pub collective_names_seconds: i64,
    pub web_cache_pages: i64,
    pub web_cache_seconds: i64,
    pub web_link_chars: i64,
    pub web_thin_page_chars: i64,
    pub web_redirects: i64,
    pub web_space_mb: i64,
    pub tool_name_chars: i64,
    pub tool_reconnect_seconds: i64,
    pub tool_turn_wait_seconds: i64,
    pub text_context_lines: i64,
    pub video_page_seconds: i64,
    pub audio_page: i64,
    pub perception_matches: i64,
    pub page_tokens: i64,
    pub checkpoint_mb: i64,
    pub proxy_head_kb: i64,
    pub proxy_head_seconds: i64,
    pub proxy_resolve_seconds: i64,
    pub proxy_connect_seconds: i64,
    pub proxy_accept_seconds: i64,
    pub shell_default_seconds: i64,
    pub shell_max_seconds: i64,
    pub shell_keep_mb: i64,
    pub screen_max_pixels: i64,
    pub screen_settle_ms: i64,
    pub screen_thumb_px: i64,
    pub file_list_depth: i64,
    pub room_pool: i64,
    pub jobs_per_conversation: i64,
    pub job_read_kb: i64,
    pub tool_wait_max_seconds: i64,
    pub proactive_every_max: i64,
    pub proactive_memory_wait_seconds: i64,
    pub proactive_memory_poll_seconds: i64,
    pub busy_wait_seconds: i64,
    pub busy_poll_ms: i64,
    pub question_options: i64,
    pub questions_at_once: i64,
    pub memory_preview_chars: i64,
    pub trigger_missed_days: i64,
    pub trigger_missed_max: i64,
    pub trigger_tick_seconds: i64,
    pub task_page: i64,
    pub helpers_at_once: i64,
    pub index_bulk_mb: i64,
    pub speaker_chars: i64,
    pub note_chars: i64,
    pub digest_items: i64,
    pub watch_min_seconds: i64,
    pub summary_sweep_seconds: i64,
    pub summary_first_sweep_seconds: i64,
    pub summary_sweep_batch: i64,
    pub summary_compact_percent: i64,
    pub api_retry_first_seconds: i64,
    pub api_retry_second_seconds: i64,
    pub api_retry_third_seconds: i64,
    pub page_window_percent: i64,
    pub client_tool_pages: i64,
    pub gateway_stop_seconds: i64,
    pub gateway_probe_seconds: i64,
    pub gateway_start_seconds: i64,
    pub gateway_restart_stop_seconds: i64,
    pub gateway_poll_ms: i64,
    pub gateway_list_seconds: i64,
    pub gateway_ready_seconds: i64,
    pub gateway_ready_poll_ms: i64,
    pub gateway_connect_seconds: i64,
    pub gateway_request_seconds: i64,
    pub api_connect_seconds: i64,
    pub api_warmup_pause_seconds: i64,
    pub api_stream_idle_seconds: i64,
    pub title_seconds: i64,
    pub engine_check_seconds: i64,
    pub engine_command_seconds: i64,
    pub engine_stderr_seconds: i64,
    pub engine_models_seconds: i64,
    pub login_shell_seconds: i64,
    pub engine_install_seconds: i64,
    pub engine_reap_seconds: i64,
    pub engine_login_poll_ms: i64,
    pub live_emit_ms: i64,
    pub proxy_rebind_seconds: i64,
    pub proxy_accept_retry_ms: i64,
    pub proxy_reopen_ms: i64,
    pub proxy_port_poll_ms: i64,
    pub room_check_seconds: i64,
    pub screen_step_ms: i64,
    pub screen_frame_ms: i64,
    pub shell_poll_ms: i64,
    pub shell_note_seconds: i64,
    pub listen_poll_seconds: i64,
    pub remote_login_close_ms: i64,
    pub web_resolve_seconds: i64,
    pub web_connect_seconds: i64,
    pub web_request_seconds: i64,
    pub web_search_seconds: i64,
    pub helper_retry_seconds: i64,
    pub helper_wait_poll_ms: i64,
    pub room_start_seconds: i64,
    pub room_retries: i64,
    pub room_watch_seconds: i64,
    pub room_poll_ms: i64,
    pub engine_login_polls: i64,
    pub helper_send_retries: i64,
    pub gateway_stream_idle_seconds: i64,
    pub web_search_timeout_seconds: i64,
    pub title_excerpt_chars: i64,
    pub title_max_tokens: i64,
    pub document_preview_chars: i64,
    pub dna_page: i64,
    pub page_note_tokens: i64,
    pub screen_drag_steps: i64,
    pub shell_exit_polls: i64,
    pub shell_tail_chars: i64,
    pub binary_sniff_bytes: i64,
    pub api_function_grace_ms: i64,
    pub api_functions_max: i64,
    pub title_max_words: i64,
    pub title_max_chars: i64,
    pub hook_images_kept: i64,
    pub tunnel_check_seconds: i64,
    pub tunnel_log_tail_kb: i64,
    pub tunnel_dns_seconds: i64,
    pub mobile_token_bytes: i64,
    pub mobile_compact_code: i64,
    pub style_wilson_z: i64,
    pub style_half_width_percent: i64,
    pub style_min_sample: i64,
    pub style_max_sample: i64,
    pub style_drift_every: i64,
    pub style_drift_widths: i64,
}

pub const WORLD_AGENT: &str = "engram-world/";
pub const SIGNED_OUT_CODE: &str = "signed_out";
pub const SERVE_WAITING_FILE: &str = "serve-waiting.json";

pub const LOCAL: LocalRules = LocalRules { engram_tokens_per_hour: 1_000_000, total_tokens_per_hour: 3_000_000, concurrent_turns: 4, work_disk_gb: 20, cached_input_divisor: 10, sync_every_minutes: 60, recording_minutes: 15, voice_sample_seconds: 30, experience_audio_hours: 24, summary_idle_minutes: 15, compaction_percent: 80, max_message_files: 10, reach_lookback_days: 7, inner_states: 10, inner_state_chars: 1000, inner_state_wakes: 1_000, update_first_minutes: 1, update_every_hours: 6, api_concurrent_requests: 10, feed_events: 20_000, feed_page: 500, feed_text_chars: 8_000, feed_delta_ms: 250, feed_change_ms: 300, serve_page: 200, serve_wait_seconds: 600, resource_page: 100, shell_output_ms: 300, shell_output_kb: 64, proactive_runs_kept: 500, progress_every_ms: 400, helper_message_chars: 4_000, message_chars: 1_000_000, log_file_kb: 1_000, log_files_kept: 3, speech_input_chars: 4_096, feed_summary_chars: 300, serve_port: 7731, serve_body_mb: 64, transcription_mb: 25, serve_keep_alive_seconds: 10, serve_poll_ms: 500, serve_settle_ms: 300, serve_rebind_tries: 40, serve_rebind_ms: 50, world_wait_seconds: 60, mcp_result_chars: 500_000, mcp_memory_wait_seconds: 20, mcp_list_check_seconds: 2, bridge_connect_seconds: 5, bridge_retry_seconds: 2, api_stream_after_chars: 160, key_name_chars: 60, key_rate_limit_max: 10_000, hook_drain_ms: 5_000, hook_settle_ms: 3_000, hook_job_start_seconds: 5, hook_retry_first_ms: 200, hook_retry_max_ms: 2_000, engine_idle_seconds: 600, claude_tool_timeout_ms: 2_147_483_647, codex_tool_timeout_seconds: 1_000_000_000_000_000_000, grok_tool_timeout_seconds: 2_147_483, engine_start_seconds: 15, engine_catalog_seconds: 600, hook_reconnect_seconds: 60, trigger_settle_seconds: 3, web_engine_stale_hours: 24, context_min_tokens: 200_000, context_max_tokens: 1_000_000, complete_seconds: 600, association_fragment_chars: 220, max_image_mb: 25, max_media_mb: 500, image_edge_px: 1568, engine_login_seconds: 900, engine_stderr_kb: 64, api_max_output_tokens: 8192, api_pending_mb: 8, max_tool_servers: 40, max_server_secrets: 32, remote_stdio_start_seconds: 90, remote_http_start_seconds: 30, remote_call_seconds: 120, remote_login_seconds: 300, document_embed_chars: 30_000, document_section_chars: 6_000, document_sections: 200, card_page_tokens: 6_000, collective_list_page: 10, collective_names_seconds: 600, web_cache_pages: 12, web_cache_seconds: 600, web_link_chars: 2_000, web_thin_page_chars: 300, web_redirects: 6, web_space_mb: 64, tool_name_chars: 52, tool_reconnect_seconds: 45, tool_turn_wait_seconds: 15, text_context_lines: 3, video_page_seconds: 16, audio_page: 10, perception_matches: 10, page_tokens: 20_000, checkpoint_mb: 20, proxy_head_kb: 64, proxy_head_seconds: 30, proxy_resolve_seconds: 8, proxy_connect_seconds: 15, proxy_accept_seconds: 3, shell_default_seconds: 120, shell_max_seconds: 600, shell_keep_mb: 32, screen_max_pixels: 1_150_000, screen_settle_ms: 700, screen_thumb_px: 640, file_list_depth: 2, room_pool: 8, jobs_per_conversation: 8, job_read_kb: 512, tool_wait_max_seconds: 600, proactive_every_max: 999, proactive_memory_wait_seconds: 300, proactive_memory_poll_seconds: 1, busy_wait_seconds: 3600, busy_poll_ms: 800, question_options: 5, questions_at_once: 5, memory_preview_chars: 240, trigger_missed_days: 7, trigger_missed_max: 50, trigger_tick_seconds: 15, task_page: 100, helpers_at_once: 10, index_bulk_mb: 4, speaker_chars: 80, note_chars: 4000, digest_items: 5, watch_min_seconds: 60, summary_sweep_seconds: 120, summary_first_sweep_seconds: 20, summary_sweep_batch: 12, summary_compact_percent: 35, api_retry_first_seconds: 2, api_retry_second_seconds: 4, api_retry_third_seconds: 12, page_window_percent: 80, client_tool_pages: 2, gateway_stop_seconds: 3, gateway_probe_seconds: 3, gateway_start_seconds: 90, gateway_restart_stop_seconds: 2, gateway_poll_ms: 300, gateway_list_seconds: 10, gateway_ready_seconds: 20, gateway_ready_poll_ms: 500, gateway_connect_seconds: 10, gateway_request_seconds: 60, api_connect_seconds: 30, api_warmup_pause_seconds: 1, api_stream_idle_seconds: 300, title_seconds: 60, engine_check_seconds: 15, engine_command_seconds: 20, engine_stderr_seconds: 2, engine_models_seconds: 30, login_shell_seconds: 6, engine_install_seconds: 900, engine_reap_seconds: 5, engine_login_poll_ms: 200, live_emit_ms: 80, proxy_rebind_seconds: 1, proxy_accept_retry_ms: 50, proxy_reopen_ms: 200, proxy_port_poll_ms: 15, room_check_seconds: 60, screen_step_ms: 40, screen_frame_ms: 16, shell_poll_ms: 50, shell_note_seconds: 15, listen_poll_seconds: 1, remote_login_close_ms: 300, web_resolve_seconds: 8, web_connect_seconds: 10, web_request_seconds: 30, web_search_seconds: 45, helper_retry_seconds: 2, helper_wait_poll_ms: 500, room_start_seconds: 20, room_retries: 20, room_watch_seconds: 1, room_poll_ms: 100, engine_login_polls: 40, helper_send_retries: 20, gateway_stream_idle_seconds: 300, web_search_timeout_seconds: 12, title_excerpt_chars: 2_000, title_max_tokens: 2_000, document_preview_chars: 2_000, dna_page: 25, page_note_tokens: 200, screen_drag_steps: 12, shell_exit_polls: 20, shell_tail_chars: 2_000, binary_sniff_bytes: 8_000, api_function_grace_ms: 400, api_functions_max: 128, title_max_words: 5, title_max_chars: 80, tunnel_check_seconds: 20, tunnel_log_tail_kb: 64, tunnel_dns_seconds: 5, mobile_token_bytes: 16, mobile_compact_code: 1, hook_images_kept: 500, style_wilson_z: 3, style_half_width_percent: 5, style_min_sample: 300, style_max_sample: 1_200, style_drift_every: 10, style_drift_widths: 2 };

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

    pub const fn world_wait_ms(&self) -> i64 {
        self.world_wait_seconds * SECOND_MS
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
    assert!(LOCAL.transcription_mb > 0 && LOCAL.transcription_mb <= LOCAL.serve_body_mb);
    assert!(LOCAL.feed_page > 0 && LOCAL.feed_page < LOCAL.feed_events && LOCAL.serve_page > 0 && LOCAL.resource_page > 0);
    assert!(LOCAL.style_wilson_z > 0 && LOCAL.style_half_width_percent > 0 && LOCAL.style_half_width_percent < 50);
    assert!(LOCAL.style_min_sample > 0 && LOCAL.style_min_sample <= LOCAL.style_max_sample && LOCAL.style_drift_every > 0 && LOCAL.style_drift_widths > 0);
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
                    let name = path.strip_prefix(root()).unwrap().components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/");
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
        unit(&[LOCAL.tunnel_check_seconds], &[" seconds"], &[" saniye"]);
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
            format!("Every {} seconds the app checks each tunnel", l.tunnel_check_seconds),
            format!("Uygulama her tüneli {} saniyede bir denetler", l.tunnel_check_seconds),
            format!("(up to {} minutes, rejected if it is silent)", l.recording_minutes),
            format!("A clip can be up to {} MB and {} minutes long, the composer's own length", l.transcription_mb, l.recording_minutes),
            format!("quiet for {} minutes, the memory", l.summary_idle_minutes),
            format!("everyone it talked with in the last {} days", l.reach_lookback_days),
            format!("son {} günde konuştuğu ya da", l.reach_lookback_days),
            format!("passes {}% of the context size", l.compaction_percent),
            format!("rate the other once from {} to {}:", r.rating_min, r.rating_max),
            format!("Rate a reply from {} to {}", r.rating_min, r.rating_max),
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
            format!("Bir kayıt en fazla {} MB ve {} dakika olabilir; bu, yazma alanının kendi süresidir", l.transcription_mb, l.recording_minutes),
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
            format!("arayan dahil en fazla {} kişi", r.room_max_people),
            format!("at most {} people, the caller included", r.room_max_people),
            format!("the Wilson interval at z = {} of every option is at most ±{}%, n is at least {}", l.style_wilson_z, l.style_half_width_percent, l.style_min_sample),
            format!("it always stops at n = {}", grouped(l.style_max_sample, ',')),
            format!("Of the new paragraphs of a stopped form, 1 in {} is labelled", l.style_drift_every),
            format!("leaves {}× the stopped half-width", l.style_drift_widths),
            format!("Her seçeneğin z = {} Wilson aralığı en çok ±%{} olduğunda, n en az {} olduğunda", l.style_wilson_z, l.style_half_width_percent, l.style_min_sample),
            format!("n = {}'de her durumda durur", grouped(l.style_max_sample, '.')),
            format!("yeni paragraflarından {}'da 1'i", l.style_drift_every),
            format!("yarı genişliğin {} katının dışına", l.style_drift_widths),
        ]
    }

    const DOCS_NOT_RULES: [&str; 9] = ["https://img.shields.io/badge/", "**Active for:**", "**Geçerlilik süresi:**", "Only the pieces Collective is missing are uploaded", "A message carries at most", "Bir mesaj en fazla", "missed times of the last seven days", "son yedi günde kaçan zamanlar", "PreventUserIdleSystemSleep"];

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

    const TECHNICAL: [&str; 50] = [
        "RETRY_FIRST_MS", "LIMIT_FIRST_MS", "RETRY_MAX_MS", "RESET_GRACE_MS", "AWAY_AFTER_MS", "AWAY_EVERY_MS",
        "LETTER_ROOM",
        "QUOTE_DELAY_MS",
        "POLL_MS",
        "BOND_DIM",
        "ROOM", "FILE_OVERHEAD", "CLIP_WORDS", "CHECK_EVERY", "WATCH_EVERY", "RETRY_MIN", "RETRY_MAX", "NONCE", "VERSION", "MISSING_BATCH",
        "PARALLEL", "GB", "MANIFEST_FORMAT", "MIN_CHUNK", "AVG_CHUNK", "MAX_CHUNK", "TAG", "HEADROOM", "DEFAULT_PORT",
        "MAX_NAME_CHARS", "MAX_RATE_LIMIT", "BLOCK", "MAX_BODY_BYTES", "UNREACHABLE", "PARSE_ERROR", "RESULT_CHARS", "MEMORY_WAIT", "LIST_CHECK", "MAX_IMAGES",
        "MAX_FILES", "STREAM_AFTER_CHARS", "RESEND_SECONDS", "KEY_PAGE", "PPM", "FIRST", "SHOWN", "PAGE", "EXPERT", "PROBE", "BACKFILL_VERSION",
    ];

    fn is_test_file(name: &str) -> bool {
        let file = name.rsplit(['/', '\\']).next().unwrap_or(name);
        file == "tests.rs" || file.ends_with("_tests.rs") || file.contains(".test.") || name.split(['/', '\\']).any(|part| part == "test" || part == "tests")
    }

    fn production_part(text: &str) -> String {
        let lines: Vec<&str> = text.lines().collect();
        let module = |line: &str| {
            let line = line.trim_start();
            let line = match line.strip_prefix("pub") {
                Some(rest) => rest.strip_prefix('(').and_then(|r| r.split_once(')')).map_or(rest, |(_, r)| r).trim_start(),
                None => line,
            };
            line.starts_with("mod ")
        };
        let cut = lines.windows(2).position(|w| w[0].trim().starts_with("#[cfg(") && w[0].contains("test") && module(w[1])).unwrap_or(lines.len());
        let mut kept: Vec<&str> = Vec::new();
        for (i, line) in lines[..cut].iter().enumerate() {
            let test_only = i > 0 && lines[i - 1].trim() == "#[cfg(test)]";
            kept.push(if test_only { "" } else { line });
        }
        kept.join("\n")
    }

    fn rust_const(line: &str) -> Option<&str> {
        let mut rest = line.trim_start();
        if let Some(after) = rest.strip_prefix("pub") {
            let after = match after.strip_prefix('(') {
                Some(scoped) => scoped.split_once(')')?.1,
                None => after,
            };
            rest = after.strip_prefix(' ')?;
        }
        let rest = rest.strip_prefix("const ")?;
        (!rest.starts_with("fn ") && !rest.starts_with("unsafe ") && !rest.starts_with('{')).then_some(rest)
    }

    fn statement_end(text: &str) -> Option<usize> {
        let mut depth = 0i32;
        for (i, c) in text.char_indices() {
            match c {
                '(' | '[' | '{' => depth += 1,
                ')' | ']' | '}' => depth -= 1,
                ';' if depth <= 0 => return Some(i),
                _ => {}
            }
        }
        None
    }

    fn declarations(text: &str, rust: bool) -> Vec<(usize, String, String)> {
        let lines: Vec<&str> = text.lines().collect();
        let mut out = Vec::new();
        for (i, line) in lines.iter().enumerate() {
            if rust {
                let Some(first) = rust_const(line) else { continue };
                let mut joined = first.to_string();
                let mut shown = line.trim().to_string();
                let mut next = i + 1;
                while statement_end(&joined).is_none() && next < lines.len() {
                    joined.push(' ');
                    joined.push_str(lines[next].trim());
                    shown.push(' ');
                    shown.push_str(lines[next].trim());
                    next += 1;
                }
                let cut = statement_end(&joined).map_or(joined.len(), |end| end + 1);
                joined.truncate(cut);
                out.push((i, joined, shown));
            } else if let Some(rest) = line.strip_prefix("export const ").or_else(|| line.strip_prefix("const ")) {
                out.push((i, rest.to_string(), line.trim().to_string()));
            }
        }
        out
    }

    fn literal_numbers(name: &str, text: &str, rust: bool, exempt: &[&str]) -> Vec<String> {
        if is_test_file(name) {
            return Vec::new();
        }
        let text = if rust { production_part(text) } else { text.to_string() };
        let mut found = Vec::new();
        for (n, rest, shown) in declarations(&text, rust) {
            let constant: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
            let local = !rust && constant.chars().any(|c| c.is_ascii_lowercase());
            if constant.is_empty() || constant == "_" || local || exempt.contains(&constant.as_str()) {
                continue;
            }
            let value = rest.split_once('=').map(|(_, v)| v).unwrap_or("");
            let literal = value.char_indices().any(|(i, c)| c.is_ascii_digit() && !value[..i].chars().last().is_some_and(|p| p.is_ascii_alphanumeric() || p == '_' || p == '.'));
            let derived = value.contains("RULES") || value.contains("LOCAL");
            if literal && !derived && !value.contains('"') && !value.contains('`') {
                found.push(format!("{name}:{}: {shown}", n + 1));
            }
        }
        found
    }

    #[test]
    fn the_rules_scan_reads_production_code_and_leaves_tests_their_fixtures() {
        let rust = "pub const STORAGE_CREDITS: i64 = 2;\nconst FROM_RULES: i64 = RULES.max_custom;\nconst PAGE: usize = 50;\nconst NAME: &str = \"v2\";\n#[cfg(test)]\npub fn at() {}\nconst AFTER_HELPER: i64 = 3;\npub(crate) const LONG_WAIT: Duration =\n    Duration::from_secs(5);\nconst max_items: usize = 7;\n#[cfg(test)]\nmod tests {\n    const FIXTURE: i64 = 1_000_000;\n    const SPLIT: Duration =\n        Duration::from_secs(9);\n}\n";
        let found = literal_numbers("src-tauri/src/collective/x.rs", rust, true, &TECHNICAL);
        assert_eq!(found, ["src-tauri/src/collective/x.rs:1: pub const STORAGE_CREDITS: i64 = 2;", "src-tauri/src/collective/x.rs:7: const AFTER_HELPER: i64 = 3;", "src-tauri/src/collective/x.rs:8: pub(crate) const LONG_WAIT: Duration = Duration::from_secs(5);", "src-tauri/src/collective/x.rs:10: const max_items: usize = 7;"]);
        assert_eq!(literal_numbers("src-tauri/src/collective/x.rs", rust, true, &[]).len(), 5, "without an exempt list PAGE is a finding too");
        assert!(literal_numbers("src-tauri/src/collective/tests.rs", rust, true, &TECHNICAL).is_empty());
        assert!(literal_numbers("src-tauri/src/collective/server_setting/tests.rs", rust, true, &TECHNICAL).is_empty());
        let ts = "export const MAX_SPECTERS = 5;\nconst SHOWN = 8;\nconst LIMIT = RULES.maxSpecters;\nconst pageSize = 3;\n";
        assert_eq!(literal_numbers("src/pages/collective/limits.ts", ts, false, &TECHNICAL), ["src/pages/collective/limits.ts:1: export const MAX_SPECTERS = 5;"]);
        for name in ["src/pages/collective/limits.test.tsx", "src/pages/collective/limits.integration.test.ts", "src/lib/api/test/fixtures.ts"] {
            assert!(literal_numbers(name, ts, false, &TECHNICAL).is_empty(), "{name}");
        }
    }

    const ENGINE_CODE: [&str; 4] = ["src-tauri/src/chat", "src-tauri/src/tools", "src-tauri/src/agent", "src-tauri/src/serve"];

    const ENGINE_TECHNICAL: [(&str, &str, &str); 30] = [
        ("chat/limits.rs", "FURTHEST", "the furthest ahead a usage limit's reset time is trusted: a week and a day"),
        ("chat/claude.rs", "GUARD_SINCE", "the Claude Code version from which the guard plugin is needed"),
        ("chat/grok.rs", "MIN_MAJOR", "the oldest Grok Build major version that speaks this protocol"),
        ("chat/prompt.rs", "NAMES_FIELD", "a field number of a stored record format"),
        ("chat/prompt.rs", "GENDER_FIELD", "a field number of a stored record format"),
        ("tools/hook.rs", "PROTOCOL", "the hook protocol's major version"),
        ("tools/computer/ports.rs", "SOCKET_INFO", "size of the macOS socket_fdinfo struct"),
        ("tools/computer/ports.rs", "PSI", "offset inside the macOS socket_fdinfo struct"),
        ("tools/computer/ports.rs", "KIND", "offset inside the macOS socket_fdinfo struct"),
        ("tools/computer/ports.rs", "PROTO", "offset inside the macOS socket_fdinfo struct"),
        ("tools/computer/ports.rs", "SOCKINFO_TCP", "a macOS libproc constant"),
        ("tools/computer/ports.rs", "TSI_S_LISTEN", "a macOS libproc constant"),
        ("tools/computer/ports.rs", "INI_IPV6", "a macOS libproc constant"),
        ("tools/computer/ports.rs", "PROC_PIDFDSOCKETINFO", "a macOS libproc constant"),
        ("tools/computer/ports.rs", "INSUFFICIENT", "the Windows ERROR_INSUFFICIENT_BUFFER code"),
        ("tools/computer/proxy.rs", "SOCKET_PATH_MAX", "the longest Unix socket path the OS takes"),
        ("tools/computer/room.rs", "BUSY", "the EX_TEMPFAIL exit code"),
        ("tools/computer/room.rs", "RELAY_PORT", "the fixed relay port inside a room's own network"),
        ("tools/computer/room.rs", "NS_GET_USERNS", "the Linux NS_GET_USERNS ioctl request number"),
        ("tools/computer/room.rs", "GB", "bytes in a gigabyte, a unit"),
        ("serve/stdio.rs", "UNREACHABLE", "the JSON-RPC server error code for an unreachable bridge"),
        ("serve/stdio.rs", "PARSE_ERROR", "the JSON-RPC parse error code"),
        ("serve/files.rs", "BLOCK", "the SHA-256 block size HMAC pads its key to"),
        ("agent/drawings.rs", "VERSION", "the schema version of the drawings index"),
        ("agent/images.rs", "VERSION", "the schema version of the images index"),
        ("agent/index.rs", "VERSION", "the schema version of the memory index"),
        ("agent/songs.rs", "VERSION", "the schema version of the songs index"),
        ("agent/person.rs", "BACKFILL_VERSION", "the version of a one-time data backfill"),
        ("agent/deck.rs", "WIDTH", "a 16:9 slide's width in EMU, the PowerPoint unit"),
        ("agent/deck.rs", "HEIGHT", "a 16:9 slide's height in EMU, the PowerPoint unit"),
    ];

    fn leading_number(text: &str) -> Option<u64> {
        let digits: String = text.chars().take_while(|c| c.is_ascii_digit() || *c == '_').filter(char::is_ascii_digit).collect();
        if text.starts_with(|c: char| c.is_ascii_digit()) { digits.parse().ok() } else { None }
    }

    fn literal_range(line: &str) -> bool {
        let statement = line.trim_start();
        let statement = statement.strip_prefix('\'').and_then(|labelled| labelled.split_once(": ")).map_or(statement, |(_, rest)| rest);
        let header = statement.strip_prefix("for ").and_then(|rest| rest.split_once(" in ")).map_or("", |(_, rest)| rest);
        header.match_indices("..").any(|(i, _)| {
            let before = &header[..i];
            let start = before.trim_end_matches(|c: char| c.is_ascii_digit() || c == '_');
            let literal_start = start.len() < before.len() && !start.ends_with(|c: char| c.is_ascii_alphanumeric() || c == '_' || c == '.');
            let after = &header[i + 2..];
            let after = after.strip_prefix('=').unwrap_or(after);
            let digits = after.chars().take_while(|c| c.is_ascii_digit() || *c == '_').filter(char::is_ascii_digit).count();
            literal_start && after.starts_with(|c: char| c.is_ascii_digit()) && digits >= 2
        })
    }

    fn large_argument(line: &str, call: &str, min: u64) -> bool {
        line.match_indices(call).any(|(i, _)| !line[..i].ends_with(|c: char| c.is_ascii_alphanumeric() || c == '_') && leading_number(line[i + call.len()..].trim_start()).is_some_and(|n| n >= min))
    }

    fn timed_field(line: &str) -> bool {
        line.match_indices("\":").any(|(i, _)| {
            let key = line[..i].rsplit('"').next().unwrap_or("").to_ascii_lowercase();
            let timed = key.ends_with("_seconds") || key.ends_with("_secs") || key.ends_with("_ms") || key.contains("timeout");
            timed && line[i + 2..].trim_start().starts_with(|c: char| c.is_ascii_digit())
        })
    }

    fn timeout_assignment(line: &str) -> bool {
        let lower = line.to_ascii_lowercase();
        lower.match_indices("timeout").any(|(i, word)| {
            let after = lower[i + word.len()..].trim_start_matches(|c: char| c.is_ascii_alphanumeric() || c == '_').trim_start();
            after.strip_prefix('=').is_some_and(|value| !value.starts_with('=') && value.trim_start().starts_with(|c: char| c.is_ascii_digit()))
        })
    }

    fn inline_tunable(line: &str) -> bool {
        let duration = ["from_secs(", "from_millis(", "from_micros(", "from_secs_f64(", "from_secs_f32("].iter().any(|unit| line.match_indices(unit).any(|(i, _)| line[i + unit.len()..].trim_start().starts_with(|c: char| c.is_ascii_digit())));
        duration || literal_range(line) || large_argument(line, ".take(", 1000) || large_argument(line, "Some(", 1000) || timed_field(line) || timeout_assignment(line)
    }

    fn inline_numbers(name: &str, text: &str) -> Vec<String> {
        if is_test_file(name) {
            return Vec::new();
        }
        production_part(text).lines().enumerate().filter(|(_, line)| inline_tunable(line)).map(|(n, line)| format!("{name}:{}: {}", n + 1, line.trim())).collect()
    }

    fn engine_technical(name: &str, line: &str) -> bool {
        let name = name.replace('\\', "/");
        ENGINE_TECHNICAL.iter().any(|(file, constant, _)| name.ends_with(file) && line.contains(&format!("const {constant}:")))
    }

    fn lines_found(found: &[String]) -> Vec<usize> {
        found.iter().filter_map(|l| l.split(':').nth(1)?.parse().ok()).collect()
    }

    #[test]
    fn engine_code_takes_its_numbers_from_the_rules() {
        let mut found = Vec::new();
        for dir in ENGINE_CODE {
            for (name, text) in files(dir, "rs") {
                found.extend(literal_numbers(&name, &text, true, &[]).into_iter().filter(|l| !engine_technical(&name, l)));
                found.extend(inline_numbers(&name, &text).into_iter().filter(|l| !engine_technical(&name, l)));
            }
        }
        assert!(found.is_empty(), "a number in chat/, tools/, agent/ or serve/ belongs in LOCAL; a protocol or unit constant goes in ENGINE_TECHNICAL with its reason:\n{}", found.join("\n"));
        for name in ["src-tauri/src/chat/claude.rs", "src-tauri\\src\\chat\\claude.rs", "src-tauri/src/chat\\claude.rs"] {
            assert!(engine_technical(name, "const GUARD_SINCE: [u32; 3] = [2, 1, 317];"), "the exemptions hold whatever the path separator: {name}");
        }
        assert!(files("src-tauri/src/chat", "rs").iter().all(|(name, _)| !name.contains('\\')), "the scan names files with '/' on every system");
        let scan = [
            "const WAIT: Duration = Duration::from_secs(3);",
            "const SLOW: Duration =",
            "    Duration::from_secs(5);",
            "const page_size: usize = 25;",
            "const PAGE: usize = 25;",
            "const NAMES: [&str; 2] = [\"a\", \"b\"];",
            "const KEEP: usize = LOCAL.dna_page as usize;",
            "pub const fn twice(n: u64) -> u64 { n * 2 }",
            "fn f() {",
            "    sleep(Duration::from_millis(80));",
            "    sleep(Duration::from_secs(LOCAL.x as u64));",
            "    for _ in 0..40 {}",
            "    'outer: for _ in 0..=12 {}",
            "    describe(\"look for words in ranges: 2015..2018[event_year]\");",
            "    for _ in 0..LOCAL.polls {}",
            "    for i in 0..n {}",
            "    if (1..=100).contains(&n) {}",
            "    let title: String = text.chars().take(2000).collect();",
            "    let short: String = text.chars().take(80).collect();",
            "    ask(Some(2000));",
            "    ask(Some(5));",
            "    ask(Some(LOCAL.title_max_tokens));",
            "    json!({\"stream_idle_timeout_in_seconds\": 300});",
            "    json!({\"x_seconds\": 300});",
            "    json!({\"count\": 3, \"timeout\": LOCAL.x});",
            "    let py = \"DDGS(timeout=12)\";",
            "    let py = \"DDGS(timeout={timeout})\";",
            "    if timeout == 0 {}",
            "}",
            "#[cfg(test)]",
            "const FAST: u64 = 1;",
            "#[cfg(all(test, unix))]",
            "mod tests {",
            "    const FIXTURE: Duration =",
            "        Duration::from_secs(9);",
            "    const fixture: usize = 25;",
            "    fn g() { sleep(Duration::from_secs(9)); for _ in 0..40 {} let _ = s.take(2000); let _ = Some(2000); let _ = json!({\"x_seconds\": 300}); let _ = \"timeout=12\"; }",
            "}",
        ]
        .join("\n");
        let consts = literal_numbers("src-tauri/src/chat/x.rs", &scan, true, &[]);
        assert_eq!(lines_found(&consts), [1, 2, 4, 5], "a const with a number fails, also when it spans lines or has a lowercase name:\n{}", consts.join("\n"));
        assert_eq!(consts[1], "src-tauri/src/chat/x.rs:2: const SLOW: Duration = Duration::from_secs(5);");
        let inline = inline_numbers("src-tauri/src/tools/x.rs", &scan);
        assert_eq!(lines_found(&inline), [1, 3, 10, 12, 13, 18, 20, 23, 24, 26], "every inline tunable shape fails, test code doesn't:\n{}", inline.join("\n"));
        assert!(inline_numbers("src-tauri/src/tools/tests.rs", &scan).is_empty());
    }

    #[test]
    fn collective_code_takes_its_numbers_from_the_rules() {
        let mut found = Vec::new();
        for dir in COLLECTIVE_CODE {
            for extension in ["rs", "ts", "tsx"] {
                for (name, text) in files(dir, extension) {
                    found.extend(literal_numbers(&name, &text, extension == "rs", &TECHNICAL));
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

