mod audio;
mod caller;
mod clock;
mod collective;
mod commands;
mod db;
mod rules;
mod memory;
mod people;
mod post;
mod media;
mod external;
mod vcard;
mod error;
mod identity;
mod photo;
mod profile_photo;
mod model;
mod profiles;
mod state;
mod transcribe;
mod user_data;
mod writing;
mod extract;
mod voice;
mod tts_engine;
mod face;
mod talk;
mod body;
mod dna;
mod imagegen;
mod musicgen;
mod perception;
mod pyengine;
mod seams;
mod verify;
#[cfg(test)]
mod media_harness;
mod search;
mod fetch;
mod procs;
mod vision;
mod agent;
mod chat;
mod vault;
mod tools;
mod experience;
mod brain;
mod engrave;
mod tagging;
mod specters;
mod style;
mod engram;
mod onnx;
mod serve;
mod kept;
mod legacy;
mod alerts;
mod lenient;
mod logs;
mod noted;
#[cfg(test)]
mod persona_seed;
#[cfg(test)]
mod testdir;
#[cfg(test)]
mod testing;
mod tray;
mod desktop;
mod mobile;
mod terms;
mod updater;
pub mod i18n;

pub const VERSION: &str = env!("BLACKSHARD_VERSION");

use tauri::Manager;
pub(crate) use blackshard_command::command;

use state::AppState;

pub fn mcp_bridge_requested() -> bool {
    serve::stdio::requested()
}

pub fn run_mcp_bridge() -> i32 {
    serve::stdio::run()
}

pub fn run() {
    legacy::migrate();
    tools::remote::crypto();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| tray::show(app)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            #[cfg(target_os = "linux")]
            enable_linux_microphone(app)?;
            let data_dir = app.path().app_data_dir()?;
            logs::init(&data_dir);
            updater::start(app.handle());
            if profiles::newer_than_app(&data_dir.join("profiles.db")) {
                app.manage(state::Startup { newer_data: true });
                tray::install(app.handle());
                return Ok(());
            }
            app.manage(state::Startup { newer_data: false });
            let state = AppState::open(data_dir.clone())?;
            collective::server_setting::load(&state);
            tools::computer::room::windows::configure(&data_dir);
            chat::claude::prepare_guard(&data_dir);
            let resources = app.path().resource_dir()?.join("search");
            let paths = search::Paths::new(&state.models_dir, resources, &data_dir);
            let vision_layout = vision::Layout::new(&state.models_dir);
            let registry_state = state.clone();
            let lister: search::ProfileLister = std::sync::Arc::new(move || registry_state.list_profiles().ok().map(|p| p.into_iter().map(|p| p.id).collect()));
            state.tools.configure(app.handle().clone(), paths.engine.clone(), state.search.clone());
            state.serve.configure(app.handle().clone());
            let waking = state.clone();
            tauri::async_runtime::spawn(async move { waking.serve.wait_locked(&waking).await });
            state.search.start(app.handle().clone(), paths, vision_layout, lister);
            state.summaries.start(app.handle().clone());
            state.triggers.start(app.handle().clone());
            app.manage(state);
            tray::install(app.handle());
            desktop::install(app.handle(), tray::installed());
            collective::spawn_scheduler(app.handle().clone());
            external::watch(app.handle().clone());
            mobile::start(app.handle().clone());
            #[cfg(debug_assertions)]
            commands::account::dev_sign_in(app.handle().clone());
            Ok(())
        })
        .on_window_event(tray::on_window_event)
        .invoke_handler(tauri::generate_handler![
            commands::account::startup_status,
            commands::updates::updates_status,
            commands::updates::updates_check,
            commands::updates::updates_install,
            commands::updates::updates_later,
            commands::updates::logs_reveal,
            commands::account::list_profiles,
            commands::account::create_profile,
            commands::account::set_ui_language,
            commands::account::set_profile_language,
            commands::account::sign_in,
            commands::account::change_password,
            commands::account::sign_out,
            commands::account::delete_profile,
            commands::account::active_profile,
            commands::account::profile_runtimes,
            commands::account::lock_profile,
            commands::account::quit_app,
            commands::account::quit_now,
            commands::account::update_birth_date,
            commands::account::update_gender,
            commands::account::update_name,
            commands::speech::model_status,
            commands::speech::download_model,
            commands::speech::download_stop,
            commands::search::vision_status,
            commands::search::vision_install,
            commands::body::body_status,
            commands::dna::dna_status,
            commands::dna::dna_install,
            commands::dna::dna_remove,
            commands::dna::dna_files,
            commands::dna::dna_pick,
            commands::dna::dna_add,
            commands::dna::dna_upload_begin,
            commands::dna::dna_upload_chunk,
            commands::dna::dna_upload_finish,
            commands::dna::dna_upload_abort,
            commands::dna::dna_delete,
            commands::dna::dna_reanalyze,
            commands::dna::dna_section,
            commands::body::body_install,
            commands::generation::generation_status,
            commands::generation::generation_image_install,
            commands::generation::generation_image_set,
            commands::generation::generation_image_remove,
            commands::generation::generation_music_install,
            commands::perception::perception_status,
            commands::perception::perception_install,
            commands::perception::perception_set,
            commands::perception::perception_remove,
            commands::perception::perception_retry,
            commands::generation::generation_music_set,
            commands::generation::generation_music_remove,
            commands::body::body_photos,
            commands::body::save_body_photo,
            commands::body::delete_body_photo,
            commands::body::get_body_clone,
            commands::body::create_body_clone,
            commands::body::delete_body_clone,
            commands::body::cancel_body,
            commands::speech::transcribe_clip,
            commands::answers::list_answers,
            commands::answers::save_recording,
            commands::answers::transcribe_answer,
            commands::answers::save_edit,
            commands::answers::save_answer_text,
            commands::answers::remove_answer_audio,
            commands::answers::delete_answer,
            commands::answers::recording_file,
            commands::answers::recording_peaks,
            commands::memories::list_memories,
            commands::mobile::mobile_overview,
            commands::media::media_pick_paths,
            crate::experience::commands::experience_inspect_files,
            commands::mobile::mobile_invite,
            commands::mobile::mobile_cancel_invite,
            commands::mobile::mobile_set_mode,
            commands::mobile::mobile_unpair,
            commands::mobile::mobile_firewall,
            commands::mobile::mobile_firewall_allow,
            commands::mobile::mobile_firewall_settings,
            commands::memories::memory_save_recording,
            commands::memories::memory_transcribe,
            commands::memories::memory_save_edit,
            commands::memories::memory_save_text,
            commands::memories::memory_set_when,
            commands::memories::memory_remove_audio,
            commands::memories::memory_delete,
            commands::memories::memory_recording_file,
            commands::memories::memory_recording_peaks,
            commands::memories::memory_import_audio,
            commands::memories::list_anecdotes,
            commands::memories::anecdote_save_recording,
            commands::memories::anecdote_import_audio,
            commands::memories::anecdote_transcribe,
            commands::memories::anecdote_save_edit,
            commands::memories::anecdote_save_text,
            commands::memories::anecdote_set_when,
            commands::memories::anecdote_set_teller,
            commands::memories::anecdote_remove_audio,
            commands::memories::anecdote_delete,
            commands::memories::anecdote_recording_file,
            commands::memories::anecdote_recording_peaks,
            commands::answers::import_answer_audio,
            commands::people::people_all,
            commands::people::people_search,
            commands::people::person_get,
            commands::media::media_list,
            commands::media::attachments_add,
            commands::media::media_pick,
            commands::media::media_add_standalone,
            commands::media::media_update_caption,
            commands::media::media_update_date,
            commands::media::media_delete,
            commands::people::person_create,
            commands::people::person_update,
            commands::people::person_delete,
            commands::people::person_set_photo,
            commands::people::vcard_read,
            commands::people::vcard_import,
            commands::people::vcard_discard,
            commands::photos::list_photos,
            commands::photos::save_photo,
            commands::photos::update_photo_caption,
            commands::photos::update_photo_date,
            commands::photos::delete_photo,
            commands::writings::list_writings,
            commands::writings::create_writing,
            commands::writings::update_writing,
            commands::writings::delete_writing,
            commands::style::style_overview,
            commands::style::writing_recipients_get,
            commands::style::writing_recipients_set,
            commands::style::writing_style_set,
            commands::writings::import_formats,
            commands::writings::extract_file,
            commands::voice::voice_model_status,
            commands::voice::install_voice_model,
            commands::voice::get_voice_clone,
            commands::voice::save_voice_clone_recording,
            commands::voice::create_voice_clone_from_entry,
            commands::voice::delete_voice_clone,
            commands::voice::list_voice_samples,
            commands::voice::synthesize_voice,
            commands::voice::cancel_voice,
            commands::voice::delete_voice_sample,
            commands::voice::voice_audio_peaks,
            commands::face::face_status,
            commands::face::face_install,
            commands::face::get_face_clone,
            commands::face::create_face_clone,
            commands::face::delete_face_clone,
            commands::face::cancel_face,
            commands::face::talk_status,
            commands::face::talk_sample,
            commands::face::talk_sample_cached,
            commands::profile_photo::get_profile_photo,
            commands::profile_photo::profile_photo_card,
            commands::profile_photo::save_profile_photo,
            commands::profile_photo::set_profile_photo_crop,
            commands::profile_photo::delete_profile_photo,
            commands::search::search_status,
            commands::search::search_retry,
            commands::search::brain_stats,
            commands::search::brain_card_save,
            commands::chat::chat_settings_get,
            commands::chat::chat_settings_set,
            commands::chat::chat_list_sessions,
            commands::chat::chat_running,
            commands::chat::chat_sessions_page,
            commands::chat::chat_get_session,
            commands::chat::chat_mark_read,
            commands::collective::collective_status,
            commands::specters::specters_get,
            commands::specters::specters_sanctions,
            commands::specters::specters_create,
            commands::specters::specters_delete,
            commands::specters::specters_update,
            commands::specters::specters_set_paused,
            commands::specters::specters_pricing_guide,
            commands::specters::specters_set_pricing_guide,
            commands::specters::specters_set_on,
            commands::specters::specters_lookup,
            commands::specters::specters_readiness,
            commands::specters::specters_schema,
            commands::specters::specters_card,
            commands::specters::specters_hidden,
            commands::specters::specters_set_hidden,
            commands::collective::collective_credit_key_new,
            commands::collective::collective_credit_key_verify,
            commands::collective::collective_credit_key_use,
            commands::collective::collective_credits,
            commands::collective::collective_top_up,
            commands::collective::collective_gift_redeem,
            commands::collective::collective_start,
            commands::collective::collective_sync_now,
            commands::collective::collective_cancel_sync,
            commands::collective::collective_open,
            commands::collective::collective_open_close,
            commands::collective::collective_open_descendants,
            commands::collective::collective_open_delete,
            commands::collective::collective_open_download,
            commands::collective::collective_open_top_up,
            commands::collective::collective_open_gift_redeem,
            commands::collective::collective_prices,
            commands::collective::collective_notices,
            commands::collective::collective_search,
            commands::collective::collective_inspect,
            commands::talk::collective_open_thread,
            commands::rooms::collective_room_create,
            commands::rooms::collective_room,
            commands::rooms::collective_rooms_in,
            commands::rooms::collective_room_change,
            commands::rooms::collective_room_check,
            commands::rooms::collective_room_send,
            commands::rooms::collective_gelen_room,
            commands::rooms::collective_session_working,
            commands::talk::collective_thread,
            commands::talk::collective_thread_specters,
            commands::talk::collective_rate,
            commands::talk::collective_standing,
            commands::talk::collective_callers_standing,
            commands::talk::collective_send,
            commands::talk::collective_cancel,
            commands::talk::collective_people,
            commands::talk::collective_file_peaks,
            commands::talk::collective_block,
            commands::talk::collective_letters,
            commands::talk::collective_report,
            commands::talk::collective_save_person,
            commands::talk::collective_activity,
            commands::talk::collective_set_limits,
            commands::talk::collective_agent_conversations,
            commands::talk::collective_clone_threads,
            commands::talk::collective_pay_limit,
            commands::talk::collective_set_pay_limit,
            commands::talk::collective_offers,
            commands::talk::collective_offer_accept,
            commands::talk::collective_offer_decline,
            commands::talk::collective_offer_withdraw,
            commands::collective::collective_packages,
            commands::collective::collective_server_get,
            commands::collective::collective_server_test,
            commands::collective::collective_server_set,
            commands::collective::collective_purchase,
            commands::collective::collective_credit_key_finish,
            commands::collective::collective_credit_key_drop,
            commands::collective::collective_open_purchase,
            commands::collective::collective_purchase_status,
            commands::collective::collective_simulate_payment,
            commands::collective::collective_payouts,
            commands::collective::collective_payout_account,
            commands::collective::collective_simulate_payout_account,
            commands::collective::collective_payout_quote,
            commands::collective::collective_withdraw,
            commands::collective::collective_payout_status,
            commands::collective::collective_simulate_mature,
            commands::collective::collective_simulate_payout,
            commands::collective::collective_leave_sync,
            commands::collective::collective_running,
            commands::legal::terms_status,
            commands::legal::terms_accept,
            commands::collective::collective_recovery_start,
            commands::collective::collective_recovery_verify,
            commands::collective::collective_recovery_finish,
            commands::collective::collective_recovery_copies,
            commands::collective::collective_recovery_reveal,
            commands::collective::collective_recovery_keys,
            commands::collective::collective_recovery_use,
            commands::collective::collective_recovery_rotate,
            commands::collective::collective_email_change_start,
            commands::collective::collective_email_change,
            commands::collective::collective_email_change_confirm,
            commands::collective::collective_recovery_email,
            commands::chat::chat_unread_count,
            commands::chat::chat_unread_outgoing,
            commands::chat::chat_empty_session,
            commands::chat::chat_create_session,
            commands::chat::chat_rename_session,
            commands::chat::chat_delete_session,
            commands::chat::chat_set_speaker,
            commands::chat::chat_discard_attachment,
            commands::chat::agent_memory_stats,
            commands::automation::tasks_list,
            commands::automation::task_set_status,
            commands::automation::task_delete,
            commands::automation::triggers_list,
            commands::automation::trigger_create,
            commands::automation::trigger_set_enabled,
            commands::automation::trigger_update,
            commands::automation::trigger_runs,
            commands::automation::cron_preview,
            commands::automation::notifications_get,
            commands::automation::notifications_save,
            commands::automation::trigger_delete,
            commands::automation::trigger_run,
            commands::automation::automation_stats,
            commands::chat::chat_rewind_preview,
            commands::chat::chat_rewind,
            commands::data::data_stats,
            commands::data::data_clear,
            commands::data::agent_memory_page,
            commands::data::agent_memory_edit,
            commands::data::agent_memory_remove,
            commands::post::post_page,
            commands::post::post_get,
            commands::post::post_counts,
            commands::post::post_speakers,
            commands::post::post_add,
            commands::post::post_update,
            commands::post::post_remove,
            commands::post::post_forgotten,
            commands::automation::proactive_get,
            commands::automation::proactive_conversations,
            commands::automation::proactive_runs,
            commands::automation::proactive_run_cards,
            commands::automation::proactive_save,
            commands::automation::proactive_run,
            commands::automation::proactive_inner_add,
            commands::automation::proactive_inner_edit,
            commands::automation::proactive_inner_delete,
            commands::tools::chat_questions,
            commands::tools::helpers_list,
            commands::tools::helpers_of_run,
            commands::tools::helper_transcript,
            commands::tools::helper_stop,
            commands::tools::helper_message,
            commands::tools::shell_jobs,
            commands::tools::permissions_get,
            commands::tools::permission_rule_add,
            commands::tools::permission_rule_remove,
            commands::tools::blocked_apps_save,
            commands::tools::shell_job_output,
            commands::tools::shell_job_stop,
            commands::tools::chat_question_answer,
            commands::tools::tools_approvals,
            commands::tools::tools_approval_decide,
            commands::tools::computer_status,
            commands::tools::computer_save,
            commands::tools::computer_request_access,
            commands::tools::pick_folder,
            commands::artifacts::artifacts_list,
            commands::artifacts::artifact_get,
            commands::artifacts::artifact_save,
            commands::artifacts::artifact_restore,
            commands::artifacts::artifact_delete,
            commands::artifacts::artifact_export,
            commands::artifacts::artifact_formats,
            commands::artifacts::sheet_evaluate,
            commands::artifacts::deck_parse,
            commands::artifacts::sheet_set_cell,
            commands::archive::archive_list,
            commands::archive::archive_unmoved,
            commands::archive::archive_item,
            commands::archive::archive_text,
            commands::archive::archive_save_copy,
            commands::archive::archive_reveal,
            commands::archive::archive_drawing_delete,
            commands::archive::archive_song_delete,
            commands::archive::archive_file_forget,
            commands::archive::archive_entries,
            commands::archive::archive_entry_text,
            commands::archive::archive_entry_reveal,
            commands::chat::chat_messages,
            commands::chat::chat_attach,
            commands::chat::chat_send,
            commands::chat::chat_retry,
            commands::chat::chat_stop,
            commands::chat::chat_speak,
            commands::chat::chat_talk,
            commands::chat::cancel_chat_talk,
            commands::chat::chat_talk_warm,
            commands::chat::chat_overview,
            commands::engrave::engrave_status,
            commands::engrave::engrave_start,
            commands::engrave::engrave_resume,
            commands::engrave::engrave_cancel,
            commands::providers::claude_status,
            commands::providers::claude_install,
            commands::providers::claude_login,
            commands::providers::claude_login_cancel,
            commands::providers::claude_logout,
            commands::providers::codex_status,
            commands::providers::codex_install,
            commands::providers::codex_login,
            commands::providers::codex_login_cancel,
            commands::providers::codex_logout,
            commands::providers::codex_models,
            commands::providers::grok_status,
            commands::providers::grok_install,
            commands::providers::grok_login,
            commands::providers::grok_login_cancel,
            commands::providers::grok_logout,
            commands::providers::grok_models,
            commands::providers::api_providers,
            commands::providers::api_connections,
            commands::providers::api_connection_save,
            commands::providers::api_connection_clear_key,
            commands::providers::api_connection_delete,
            commands::providers::api_models,
            commands::providers::api_gateway_status,
            commands::tools::tools_list,
            commands::tools::tools_save,
            commands::tools::tools_test,
            commands::tools::tools_delete,
            commands::tools::tools_set_enabled,
            commands::tools::tools_set_tool,
            commands::tools::tools_set_in_specters,
            commands::tools::tools_set_hook,
            commands::specters::specters_limits,
            commands::specters::specters_set_limits,
            commands::tools::tools_reconnect,
            commands::tools::tools_login,
            commands::tools::tools_login_cancel,
            commands::tools::tools_logout,
            commands::serve::serve_status,
            commands::serve::serve_configure,
            commands::serve::serve_key_create,
            commands::serve::serve_key_update,
            commands::serve::serve_key_revoke,
            commands::serve::serve_key_forget_speaker,
            commands::serve::serve_key_set_person,
            commands::serve::serve_key_set_keep,
            commands::engram::engram_estimate,
            commands::engram::engram_pick_save,
            commands::engram::engram_pick_open,
            commands::engram::engram_export,
            commands::engram::engram_inspect,
            commands::engram::engram_import,
            commands::engram::engram_verify,
            commands::engram::engram_cancel,
            commands::engram::engram_reveal,
            commands::engram::engram_switched_off,
            commands::engram::engram_switched_off_seen,
            experience::commands::experiences_list,
            experience::commands::experience_get,
            experience::commands::experience_pick_files,
            experience::commands::experience_import_file,
            experience::commands::experience_import_text,
            experience::commands::experience_update_when,
            experience::commands::experience_update_segment,
            experience::commands::experience_new_speaker,
            experience::commands::experience_set_speaker,
            experience::commands::experience_delete,
            experience::commands::experience_retry,
            experience::commands::experience_resume,
            experience::commands::experience_search,
            experience::commands::people_list,
        ])
        .build(tauri::generate_context!())
        .expect("BlackShard failed to start")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { has_visible_windows: false, .. } = event {
                tray::show(app);
            }
            if let tauri::RunEvent::ExitRequested { api, .. } = &event {
                tray::on_exit_requested(app, api);
            }
            if let tauri::RunEvent::Exit = event {
                release(app);
                updater::on_exit(app);
            }
        });
}

pub(crate) fn release<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    static RELEASED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if RELEASED.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let Some(state) = app.try_state::<AppState>() else { return };
    state.shut_down();
}

#[cfg(target_os = "linux")]
fn enable_linux_microphone(app: &tauri::App) -> tauri::Result<()> {
    use webkit2gtk::glib::object::Cast;
    use webkit2gtk::{PermissionRequestExt, SettingsExt, UserMediaPermissionRequest, WebViewExt};

    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    window.with_webview(|webview| {
        let view = webview.inner();
        if let Some(settings) = WebViewExt::settings(&view) {
            settings.set_enable_media_stream(true);
        }
        view.connect_permission_request(|_, request| {
            if request.downcast_ref::<UserMediaPermissionRequest>().is_some() {
                request.allow();
                true
            } else {
                false
            }
        });
    })
}

#[cfg(test)]
mod csp_tests {
    fn directives(policy: &str) -> std::collections::HashMap<String, Vec<String>> {
        policy
            .split(';')
            .filter_map(|d| {
                let mut words = d.split_whitespace();
                Some((words.next()?.to_string(), words.map(str::to_string).collect()))
            })
            .collect()
    }

    #[test]
    fn the_window_policy_pins_the_base_and_forbids_framing_and_the_page_still_loads_under_it() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let config: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(root.join("tauri.conf.json")).unwrap()).unwrap();
        for key in ["csp", "devCsp"] {
            let policy = directives(config["app"]["security"][key].as_str().unwrap());
            assert_eq!(policy["base-uri"], ["'self'"], "{key}");
            assert_eq!(policy["frame-ancestors"], ["'none'"], "{key}");
            assert!(!policy["script-src"].iter().any(|s| s == "'unsafe-inline'" || s == "'unsafe-eval'"), "{key}");
        }
        let page = std::fs::read_to_string(root.join("../index.html")).unwrap();
        assert!(!page.to_ascii_lowercase().contains("<base"), "the page sets no base of its own");
        for script in page.split("<script").skip(1) {
            let tag = &script[..script.find('>').unwrap()];
            assert!(tag.contains("src=\"/"), "every script is a same-origin file the policy lets load: {tag}");
            assert!(script[script.find('>').unwrap() + 1..].trim_start().starts_with("</script>"), "no inline script, which script-src would block");
        }
    }
}
