pub mod archery;
pub mod bar;
pub mod beverages;
pub mod books;
pub mod bowling;
pub mod calendar;
pub mod chores;
pub mod cinema;
pub mod cooking;
pub mod dance;
pub mod darts;
pub mod drones;
pub mod games;
pub mod greenhouse;
pub mod hobby;
pub mod karaoke;
pub mod meals;
pub mod minigames;
pub mod mops;
pub mod music;
pub mod plaj;
pub mod pong;
pub mod pool;
pub mod snacks;
pub mod spa;
pub mod station;
pub mod tv;
pub mod wardrobe;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rules {
    pub hook_protocol: u64,
    pub listen_host: &'static str,
    pub listen_port: u16,
    pub dev_screen_port: u16,
    pub default_base_url: &'static str,
    pub model: &'static str,
    pub liveness_every_ms: u64,
    pub liveness_dead_ms: u64,
    pub liveness_retry_ms: u64,
    pub restart_grace_ms: u64,
    pub login_check_ms: u64,
    pub screen_grace_ms: u64,
    pub hook_events_keep_ms: i64,
    pub hook_events_prune_every_ms: u64,
    pub login_failures: usize,
    pub login_window_ms: u64,
    pub mcp_keep_alive_ms: u64,
    pub mcp_notify_ms: u64,
    pub mcp_body_bytes: usize,
    pub api_body_bytes: usize,
    pub title_chars: usize,
    pub secret_bytes: usize,
    pub master_key_bytes: usize,
    pub nonce_bytes: usize,
    pub zstd_level: i32,
    pub db_busy_ms: u64,
    pub priority_chat: u8,
    pub priority_robot_report: u8,
    pub priority_app_chat: u8,
    pub priority_trigger: u8,
    pub priority_wake: u8,
    pub priority_engram_reply: u8,
    pub mirror_page: usize,
    pub mirror_fetch_ms: u64,
    pub collective_fetch_ms: u64,
    pub collective_accept_ms: u64,
    pub engram_file_bytes: usize,
    pub collective_wait_s: u64,
    pub collective_retry_ms: u64,
    pub grid_mm: u64,
    pub actor_radius_mm: u64,
    pub grid_margin_mm: u64,
    pub bucket_mm: u64,
    pub snap_cells: u64,
    pub door_front_mm: u64,
    pub stand_clear_mm: u64,
    pub wait_gap_mm: u64,
    pub at_copy_mm: u64,
    pub walk_speed_mms: u64,
    pub walk_speed_min_mms: u64,
    pub walk_speed_max_mms: u64,
    pub teleport_ms: u64,
    pub copies: u8,
    pub copies_min: u8,
    pub copies_max: u8,
    pub exit_cut_ms: u64,
    pub turn_allow_ms: u64,
    pub turn_back_ms: u64,
    pub turn_allow_deg: u64,
    pub tool_turn_min_ms: u64,
    pub tool_turn_max_ms: u64,
    pub body_sweep_every_ms: u64,
    /// How often the house looks for a chore to resume after a restart or for a neglected one an idle robot takes
    /// over (`App::chores_auto`). Day and night alike.
    pub chore_auto_every_ms: u64,
    pub body_wake_slack_ms: i64,
    pub settle_keep_ms: i64,
    pub pace_permille: u64,
    pub stop_wait_ms: u64,
    pub job_end_wait_ms: u64,
    pub retry_after_default_ms: u64,
    pub retry_after_max_ms: u64,
    pub unavailable_retry_ms: [u64; 3],
    pub note_ms: u64,
    pub hook_ack_ms: u64,
    pub hook_ack_grace_ms: u64,
    pub health_db_ms: u64,
    pub note_summaries: usize,
    pub note_rooms: usize,
    pub page_default: usize,
    pub page_max: usize,
    pub attachments_max: usize,
    pub attachments_total_bytes: usize,
    pub request_body_bytes: usize,
    pub rename_chars: usize,
    pub file_fetch_ms: u64,
    pub file_fetch_bytes: usize,
    pub upstream_json_bytes: usize,
    pub file_idle_ms: u64,
    pub cli_call_ms: u64,
    pub world_files_bytes: i64,
    pub backup_every_ms: i64,
    pub hook_job_silent_ms: i64,
    pub transcribe_bytes: usize,
    pub transcribe_ms: u64,
    pub speech_bytes: usize,
    pub speech_ms: u64,
    pub voice_check_ms: u64,
    pub need_full: u64,
    pub forced_below: u64,
    pub forced_below_max: u64,
    pub decay_min_ms: u64,
    pub decay_max_ms: u64,
    pub label_high: u64,
    pub label_mid: u64,
    pub label_low: u64,
    pub sleep_full_ms: u64,
    pub exercise_full_ms: u64,
    pub minutes_min: u64,
    pub sleep_minutes_max: u64,
    pub exercise_minutes_max: u64,
    pub nap_minutes_min: u64,
    pub nap_minutes_max: u64,
    pub nap_minutes: u64,
    pub live_max: usize,
    pub leisure_gap_min_ms: u64,
    pub leisure_gap_max_ms: u64,
    pub leisure_gap_floor_ms: u64,
    pub leisure_gap_ceiling_ms: u64,
    pub clock_gap_ms: i64,
    pub life_write_ms: i64,
    pub life_tick_ms: u64,
    pub life_pace_permille: u64,
    pub list_limit: usize,
    pub list_limit_max: usize,
    pub preview_chars: usize,
    pub step_chars: usize,
    pub approval_value_chars: usize,
    pub progress_watch_ms: u64,
    pub progress_wait_s: u64,
    pub question_wait_s: u64,
    pub question_poll_ms: u64,
    pub profile_every_ms: u64,
    pub profile_read_ms: u64,
    pub summary_every: u32,
    pub summary_every_min: u32,
    pub summary_every_max: u32,
    pub summary_idle_ms: i64,
    pub summary_sweep_ms: u64,
    pub summary_batch: usize,
    pub compaction_percent: usize,
    pub compact_percent: usize,
    pub persona_tokens: usize,
    pub context_tokens: u32,
    pub context_tokens_min: u32,
    pub context_tokens_max: u32,
    pub wake_every: u32,
    pub wake_every_max: u32,
    pub quiet_from: u32,
    pub quiet_to: u32,
    pub hours_in_day: u32,
    pub wake_recent_ms: i64,
    pub wake_tick_ms: u64,
    pub wake_errors: u32,
    pub wake_backoff_ms: u64,
    pub wake_pace_permille: u64,
    pub helper_title_chars: usize,
    pub links_reload_ms: u64,
    pub cli_probe_ms: u64,
    pub tls_handshake_ms: u64,
    pub tls_backlog: usize,
    pub header_read_ms: u64,
    pub connections_max: usize,
    pub stream_idle_ms: u64,
    pub stream_open_ms: u64,
    pub connect_ms: u64,
    pub stream_line_bytes: usize,
    pub stream_text_bytes: usize,
    pub session_idle_ms: u64,
    pub ended_reason_ms: u64,
    pub ended_reasons_max: usize,
    pub screen_queue: usize,
    pub snapshot_tries: usize,
    pub send_nonce_ms: u64,
    pub send_nonces_max: usize,
    pub send_nonce_chars: usize,
    pub screen_ping_ms: u64,
    pub screen_idle_ms: u64,
    pub screen_message_bytes: usize,
    pub halted_keep_ms: u64,
    pub upload_keep_ms: i64,
    pub life_seed: u64,
    pub leisure_repeat_window: usize,
    pub leisure_spot_window: usize,
    pub leisure_rooms_window: usize,
    pub leisure_same_room_permille: u64,
    pub cook_permille: u64,
    pub leisure_recent_room_permille: u64,
    pub leisure_near_mm: u64,
    /// How many of a venue's own pastimes an outing the engine chose stays for, at least and at most: a few minutes
    /// each with the walks and pauses between, so 15-45 minutes out (DISARI.md "Kim karar verir").
    pub outing_picks: (usize, usize),
    pub leisure_long_ms: u64,
    pub leisure_long_gap_ms: i64,
    pub beat_gap_min_ms: u64,
    pub beat_gap_max_ms: u64,
    pub beat_slot_ms: u64,
    pub idle_static_max_ms: u64,
    pub idle_spot_max_ms: u64,
    pub wander_near_mm: u64,
    pub wander_min_mm: u64,
    pub window_near_mm: u64,
    pub visit_rest_ms: u64,
    pub spot_rest_ms: u64,
    pub face_spread_deg: u64,
    pub face_clear_mm: u64,
    pub face_step_mm: u64,
    pub face_wait_ms: u64,
    pub control_fetch_ms: u64,
    pub background_wait_s: u64,
    pub background_feed_page: usize,
    pub chat_max_turns: u32,
    pub chat_max_turns_min: u32,
    pub chat_max_turns_max: u32,
    pub chat_query_count: u32,
    pub chat_query_count_min: u32,
    pub chat_query_count_max: u32,
    pub chat_retrieval_size: u32,
    pub chat_retrieval_size_min: u32,
    pub chat_retrieval_size_max: u32,
    pub chat_association_size: u32,
    pub chat_association_size_min: u32,
    pub chat_association_size_max: u32,
    pub specter_id_chars: usize,
    pub helper_note_chars: usize,
    pub here_beside_mm: u64,
    pub here_near_mm: u64,
    pub here_items_max: usize,
    /// Beer pong: the engram's turn that follows the owner's throw starts this long after that throw, so the owner's
    /// ball has flown, landed and been seen on the pane (about its flight and what the engram does next) before the
    /// engram is asked to throw, however quick its answer.
    pub pong_engram_wait_ms: i64,
}

pub const RULES: Rules = Rules {
    hook_protocol: 1,
    listen_host: "127.0.0.1",
    listen_port: 7740,
    dev_screen_port: 5390,
    default_base_url: "http://127.0.0.1:7731",
    model: "blackshard",
    liveness_every_ms: 10_000,
    liveness_dead_ms: 30_000,
    liveness_retry_ms: 2_000,
    restart_grace_ms: 90_000,
    login_check_ms: 10_000,
    screen_grace_ms: 30_000,
    hook_events_keep_ms: 24 * 60 * 60 * 1000,
    hook_events_prune_every_ms: 60 * 60 * 1000,
    login_failures: 5,
    login_window_ms: 60_000,
    mcp_keep_alive_ms: 15_000,
    mcp_notify_ms: 5_000,
    mcp_body_bytes: 64 * 1024 * 1024,
    api_body_bytes: 1024 * 1024,
    title_chars: 60,
    secret_bytes: 32,
    master_key_bytes: 32,
    nonce_bytes: 12,
    zstd_level: 3,
    db_busy_ms: 5_000,
    priority_chat: 1,
    priority_robot_report: 1,
    priority_app_chat: 2,
    priority_trigger: 3,
    priority_wake: 4,
    priority_engram_reply: 1,
    mirror_page: 100,
    mirror_fetch_ms: 15_000,
    collective_fetch_ms: 30_000,
    collective_accept_ms: 30 * 60_000,
    engram_file_bytes: 260 * 1024 * 1024,
    collective_wait_s: 20,
    collective_retry_ms: 5_000,
    grid_mm: 100,
    actor_radius_mm: 300,
    grid_margin_mm: 500,
    bucket_mm: 1000,
    snap_cells: 30,
    door_front_mm: 800,
    stand_clear_mm: 600,
    wait_gap_mm: 600,
    at_copy_mm: 150,
    walk_speed_mms: 2000,
    walk_speed_min_mms: 500,
    walk_speed_max_mms: ROOT_FRAME_MM * FRAME_HZ * 1000 / WALK_PEAK_PERMILLE,
    teleport_ms: 1000,
    copies: 4,
    copies_min: 1,
    copies_max: 4,
    exit_cut_ms: 1000,
    turn_allow_ms: 300,
    turn_back_ms: 600,
    turn_allow_deg: 90,
    tool_turn_min_ms: 2000,
    tool_turn_max_ms: 4000,
    body_sweep_every_ms: 60_000,
    chore_auto_every_ms: 10_000,
    body_wake_slack_ms: 50,
    settle_keep_ms: 60_000,
    pace_permille: 1000,
    stop_wait_ms: 5_000,
    job_end_wait_ms: 2_000,
    retry_after_default_ms: 1_000,
    retry_after_max_ms: 120_000,
    unavailable_retry_ms: [2_000, 5_000, 15_000],
    note_ms: 1_000,
    hook_ack_ms: 1_000,
    hook_ack_grace_ms: 100,
    health_db_ms: 1_000,
    note_summaries: 5,
    note_rooms: 5,
    page_default: 20,
    page_max: 100,
    attachments_max: 10,
    attachments_total_bytes: 45 * 1024 * 1024,
    request_body_bytes: 64 * 1024 * 1024,
    rename_chars: 200,
    file_fetch_ms: 30_000,
    file_fetch_bytes: 64 * 1024 * 1024,
    upstream_json_bytes: 16 * 1024 * 1024,
    file_idle_ms: 30_000,
    cli_call_ms: 30_000,
    world_files_bytes: 256 * 1024 * 1024 * 1024,
    backup_every_ms: 24 * 60 * 60 * 1000,
    hook_job_silent_ms: 6 * 60 * 60 * 1000,
    transcribe_bytes: 25 * 1024 * 1024,
    transcribe_ms: 120_000,
    speech_bytes: 256 * 1024 * 1024,
    speech_ms: 30 * 60 * 1000,
    voice_check_ms: 5_000,
    need_full: 100,
    forced_below: 10,
    forced_below_max: 24,
    decay_min_ms: 10 * 60 * 1000,
    decay_max_ms: 7 * 24 * 60 * 60 * 1000,
    label_high: 75,
    label_mid: 50,
    label_low: 25,
    sleep_full_ms: 60 * 60 * 1000,
    exercise_full_ms: 5 * 60 * 1000,
    minutes_min: 1,
    sleep_minutes_max: 60,
    exercise_minutes_max: 5,
    nap_minutes_min: 5,
    nap_minutes_max: 30,
    nap_minutes: 15,
    live_max: 7,
    leisure_gap_min_ms: 60 * 1000,
    leisure_gap_max_ms: 3 * 60 * 1000,
    leisure_gap_floor_ms: 60 * 1000,
    leisure_gap_ceiling_ms: 60 * 60 * 1000,
    clock_gap_ms: 60 * 1000,
    life_write_ms: 5 * 1000,
    life_tick_ms: 100,
    life_pace_permille: 1000,
    list_limit: 20,
    list_limit_max: 100,
    preview_chars: 300,
    step_chars: 4_000,
    approval_value_chars: 2_000,
    progress_watch_ms: 30 * 60_000,
    progress_wait_s: 10,
    question_wait_s: 2,
    question_poll_ms: 500,
    profile_every_ms: 5 * 60 * 1000,
    profile_read_ms: 10_000,
    summary_every: 5,
    summary_every_min: 1,
    summary_every_max: 50,
    summary_idle_ms: 15 * 60 * 1000,
    summary_sweep_ms: 2 * 60 * 1000,
    summary_batch: 12,
    compaction_percent: 80,
    compact_percent: 35,
    persona_tokens: 60_000,
    context_tokens: 1_000_000,
    context_tokens_min: 200_000,
    context_tokens_max: 1_000_000,
    wake_every: 5,
    wake_every_max: 999,
    quiet_from: 22,
    quiet_to: 9,
    hours_in_day: 24,
    wake_recent_ms: 7 * 24 * 60 * 60 * 1000,
    wake_tick_ms: 1_000,
    wake_errors: 3,
    wake_backoff_ms: 30 * 60 * 1000,
    wake_pace_permille: 1000,
    helper_title_chars: 120,
    links_reload_ms: 1_000,
    cli_probe_ms: 1_000,
    tls_handshake_ms: 10_000,
    tls_backlog: 64,
    header_read_ms: 15_000,
    connections_max: 512,
    stream_idle_ms: 60_000,
    stream_open_ms: 120_000,
    connect_ms: 10_000,
    stream_line_bytes: 8 * 1024 * 1024,
    stream_text_bytes: 32 * 1024 * 1024,
    session_idle_ms: 7 * 24 * 60 * 60 * 1000,
    ended_reason_ms: 10 * 60 * 1000,
    ended_reasons_max: 256,
    screen_queue: 1024,
    snapshot_tries: 8,
    send_nonce_ms: 10 * 60 * 1000,
    send_nonces_max: 4096,
    send_nonce_chars: 64,
    screen_ping_ms: 20_000,
    screen_idle_ms: 75_000,
    screen_message_bytes: 4 * 1024 * 1024,
    halted_keep_ms: 60 * 60 * 1000,
    upload_keep_ms: 24 * 60 * 60 * 1000,
    life_seed: 0x9e37_79b9_7f4a_7c15,
    leisure_repeat_window: 10,
    leisure_spot_window: 14,
    leisure_rooms_window: 2,
    leisure_same_room_permille: 40,
    cook_permille: crate::rules::cooking::COOK_PERMILLE,
    leisure_recent_room_permille: 350,
    leisure_near_mm: 12_000,
    outing_picks: (4, 10),
    leisure_long_ms: 5 * 60 * 1000,
    leisure_long_gap_ms: 60 * 60 * 1000,
    beat_gap_min_ms: 9_000,
    beat_gap_max_ms: 18_000,
    beat_slot_ms: 5_000,
    idle_static_max_ms: 22_000,
    idle_spot_max_ms: 40_000,
    wander_near_mm: 6_000,
    wander_min_mm: 1_500,
    window_near_mm: 2_000,
    visit_rest_ms: 10 * 60 * 1000,
    spot_rest_ms: 4 * 60 * 1000,
    face_spread_deg: 40,
    face_clear_mm: 1_000,
    face_step_mm: 1_000,
    face_wait_ms: 1_500,
    control_fetch_ms: 15_000,
    background_wait_s: 25,
    background_feed_page: 200,
    chat_max_turns: 24,
    chat_max_turns_min: 1,
    chat_max_turns_max: 100,
    chat_query_count: 5,
    chat_query_count_min: 1,
    chat_query_count_max: 10,
    chat_retrieval_size: 10,
    chat_retrieval_size_min: 3,
    chat_retrieval_size_max: 50,
    chat_association_size: 5,
    chat_association_size_min: 1,
    chat_association_size_max: 10,
    specter_id_chars: 64,
    helper_note_chars: 4_000,
    here_beside_mm: 1_500,
    here_near_mm: 4_000,
    here_items_max: 10,
    pong_engram_wait_ms: 2_500,
};

pub const TITLE_MORE: &str = "…";

pub const DAY_PARTS: [(u32, u32); 4] = [(0, 6), (6, 12), (12, 18), (18, 24)];

pub const LEISURE_WEIGHTS: [(&str, [u32; 4]); 116] = [
    ("coffee", [1, 9, 5, 2]),
    ("snack", [2, 3, 5, 4]),
    ("fruit", [1, 6, 5, 3]),
    ("lounge", [3, 3, 5, 7]),
    ("spin", [2, 4, 5, 4]),
    ("puzzle", [3, 4, 6, 6]),
    ("listen_music", [3, 4, 5, 8]),
    ("stargaze", [9, 1, 2, 8]),
    ("plants", [1, 8, 5, 2]),
    ("handheld", [4, 3, 5, 7]),
    ("read", [5, 5, 5, 7]),
    ("wine", [3, 0, 1, 8]),
    ("bar", [1, 0, 2, 7]),
    ("wardrobe", [1, 7, 3, 3]),
    ("mirror", [1, 7, 3, 3]),
    ("aquarium", [5, 4, 5, 5]),
    ("swing", [3, 4, 6, 6]),
    ("telescope", [9, 1, 2, 7]),
    ("chess", [3, 4, 6, 6]),
    ("planet", [5, 4, 5, 5]),
    ("gallery", [2, 5, 6, 4]),
    ("garden", [2, 7, 6, 4]),
    ("water_wall", [4, 5, 5, 5]),
    ("showcase", [2, 5, 5, 4]),
    ("view_sculpture", [2, 5, 5, 4]),
    ("window_seat", [6, 5, 5, 7]),
    ("bench", [2, 4, 5, 4]),
    ("console", [2, 4, 5, 4]),
    ("planter", [1, 6, 5, 3]),
    ("tv", [2, 3, 5, 9]),
    ("guitar", [2, 3, 6, 7]),
    ("violin", [1, 4, 5, 6]),
    ("piano", [2, 4, 5, 7]),
    ("harp", [2, 3, 5, 6]),
    ("flute", [1, 5, 5, 4]),
    ("cigarette", [2, 2, 3, 4]),
    ("cigar", [2, 0, 1, 6]),
    ("tea", [2, 6, 6, 5]),
    ("turkish_coffee", [1, 7, 4, 2]),
    ("ice_cream", [0, 2, 6, 3]),
    ("face_wash", [0, 6, 3, 5]),
    ("shave", [0, 6, 2, 1]),
    ("beard_trim", [0, 3, 3, 2]),
    ("hair_comb", [0, 6, 3, 3]),
    ("hair_dry", [0, 5, 2, 3]),
    ("face_mask", [0, 1, 3, 5]),
    ("cream", [1, 5, 2, 5]),
    ("makeup", [0, 6, 3, 4]),
    ("nail_clip", [0, 2, 4, 3]),
    ("nail_polish", [0, 2, 4, 4]),
    ("perfume", [0, 6, 2, 5]),
    ("video_game", [1, 1, 4, 6]),
    ("pool", [0, 1, 4, 6]),
    ("darts", [0, 1, 3, 5]),
    ("foosball", [0, 1, 3, 5]),
    ("table_tennis", [0, 1, 4, 4]),
    ("arcade", [0, 1, 3, 5]),
    ("pinball", [0, 1, 3, 5]),
    ("go", [0, 1, 3, 5]),
    ("knitting", [0, 2, 3, 4]),
    ("sewing", [0, 2, 3, 3]),
    ("jewellery", [0, 2, 3, 3]),
    ("calligraphy", [0, 3, 3, 2]),
    ("origami", [0, 2, 3, 3]),
    ("pottery", [0, 2, 4, 3]),
    ("scale_model", [0, 2, 3, 4]),
    ("wood_carving", [0, 2, 3, 3]),
    ("painting", [0, 3, 4, 3]),
    ("run_model_train", [0, 2, 3, 4]),
    ("jigsaw", [0, 2, 3, 4]),
    ("block_building", [0, 2, 3, 3]),
    ("juggling", [0, 2, 3, 2]),
    ("yoga", [0, 6, 2, 2]),
    ("meditation", [1, 5, 2, 4]),
    ("film", [1, 1, 3, 8]),
    ("series", [1, 2, 4, 7]),
    ("documentary", [1, 3, 4, 4]),
    ("popcorn", [1, 1, 3, 5]),
    ("water_plants", [0, 7, 5, 2]),
    ("prune", [0, 5, 5, 1]),
    ("sow", [0, 6, 4, 1]),
    ("repot", [0, 4, 5, 1]),
    ("harvest", [0, 5, 6, 2]),
    ("pick_flowers", [0, 5, 5, 2]),
    ("gauges", [0, 3, 3, 2]),
    ("plant_walk", [0, 2, 3, 2]),
    ("dance", [0, 3, 4, 3]),
    ("dance_practice", [0, 3, 3, 2]),
    ("karaoke", [0, 1, 3, 6]),
    ("swim", [0, 4, 3, 2]),
    ("poolside", [0, 2, 4, 3]),
    ("sauna", [0, 1, 3, 4]),
    ("steam_room", [0, 1, 3, 3]),
    ("jacuzzi", [0, 1, 3, 5]),
    ("massage", [0, 1, 3, 4]),
    // The park: out in the day and the early evening, little at night (the pavilion follows the real sky).
    ("park_walk", [1, 6, 6, 5]),
    ("park_bench", [1, 4, 5, 5]),
    ("park_lawn", [0, 3, 6, 3]),
    ("park_sketch", [0, 4, 5, 3]),
    ("park_yoga", [0, 7, 3, 2]),
    ("park_meditation", [2, 6, 3, 5]),
    ("park_listen_music", [2, 3, 5, 6]),
    ("park_pond", [2, 4, 5, 6]),
    // The gallery: an afternoon and evening outing, a little in the morning, rarely at night.
    ("galeri_view_artwork", [1, 3, 5, 5]),
    ("galeri_view_own_drawing", [1, 3, 5, 5]),
    ("galeri_view_sculpture", [0, 3, 5, 4]),
    ("galeri_sit_bench", [1, 2, 4, 5]),
    ("galeri_sit_pool", [1, 2, 4, 6]),
    ("plaj_sunbathe", plaj::WEIGHTS[0].1),
    ("plaj_towel", plaj::WEIGHTS[1].1),
    ("plaj_sandcastle", plaj::WEIGHTS[2].1),
    ("plaj_sunset", plaj::WEIGHTS[3].1),
    ("plaj_skip", plaj::WEIGHTS[4].1),
    // The camp: the fire in the evening and at night, the hammock in the afternoon.
    ("kamp_marshmallow", [3, 0, 2, 8]),
    ("kamp_guitar", [3, 0, 3, 7]),
    ("kamp_hammock", [1, 2, 7, 4]),
];

pub const BEAT_WEIGHTS: [(&str, u32); 9] = [
    ("stay", 3),
    ("wander", 4),
    ("stretch", 2),
    ("yawn", 2),
    ("look_around", 2),
    ("hands_in_pockets", 2),
    ("sit_brief.bench", 2),
    ("sit_brief.sofa", 1),
    ("sit_brief.window_seat", 1),
];
pub const CAMERA_HEADING: f64 = std::f64::consts::FRAC_PI_4;
pub const WINDOW_IN_MM: [u64; 3] = [900, 1_200, 1_500];
pub const GLAZING: [&str; 1] = ["glass_wall"];
pub const NAP_SEATS: [&str; 5] = ["sofa", "armchair", "swivel_chair", "hanging_chair", "window_seat"];
pub const CARE_KINDS: [&str; 11] = [
    "face_wash",
    "shave",
    "beard_trim",
    "hair_comb",
    "hair_dry",
    "face_mask",
    "cream",
    "makeup",
    "nail_clip",
    "nail_polish",
    "perfume",
];
pub const FACIAL_HAIR_KINDS: [&str; 2] = ["shave", "beard_trim"];
pub const CARE_MS_MIN: u64 = 3 * 60 * 1000;
pub const CARE_MS_MAX: u64 = 10 * 60 * 1000;
pub const WOKEN_BY_A_JOB: [&str; 2] = ["sleep", "nap"];
/// A sleep cut after it started keeps the share of its whole planned gain it had slept, but
/// never less than this share. Every other started need activity counts in full when cut.
/// Owner rule of 29 Dec 2026.
pub const SLEEP_CUT_FLOOR: f64 = 0.2;
pub const HERE_ROBOTS_LISTED: usize = 8;
pub const BEAT_PLAN_GRIDS: usize = 8;
pub const CLEAR_PROBE_MM: u64 = 250;

pub const BEAT_REST_MS: [(&str, u64); 9] = [
    ("stay", 40_000),
    ("wander", 20_000),
    ("stretch", 4 * 60 * 1000),
    ("yawn", 4 * 60 * 1000),
    ("look_around", 4 * 60 * 1000),
    ("hands_in_pockets", 4 * 60 * 1000),
    ("sit_brief.bench", 5 * 60 * 1000),
    ("sit_brief.sofa", 5 * 60 * 1000),
    ("sit_brief.window_seat", 5 * 60 * 1000),
];
pub const PLEASANT_SPOTS: [&str; 7] = [
    "window_seat",
    "garden_bench",
    "planet_model",
    "glass_wall",
    "aquarium",
    "water_wall",
    "plant_wall",
];

pub const NEED_DECAY_MS: [(&str, u64); 7] = [
    ("hunger", 2 * 60 * 60 * 1000),
    ("thirst", 60 * 60 * 1000),
    ("sleep", 8 * 60 * 60 * 1000),
    ("hygiene", 6 * 60 * 60 * 1000),
    ("oral", 3 * 60 * 60 * 1000),
    ("toilet", 60 * 60 * 1000),
    ("movement", 4 * 60 * 60 * 1000),
];

pub const LIFE_MS: [(&str, u64); 7] = [
    ("eat", 2 * 60 * 1000),
    ("drink", 15 * 1000),
    ("sleep", 60 * 60 * 1000),
    ("shower", 60 * 1000),
    ("brush", 30 * 1000),
    ("toilet", 30 * 1000),
    ("exercise", 5 * 60 * 1000),
];

pub const LEISURE_MS: [(&str, u64); 116] = [
    ("coffee", 45 * 1000),
    ("snack", 30 * 1000),
    ("fruit", 30 * 1000),
    ("lounge", 60 * 1000),
    ("spin", 20 * 1000),
    ("puzzle", 60 * 1000),
    ("listen_music", 45 * 1000),
    ("stargaze", 45 * 1000),
    ("plants", 30 * 1000),
    ("handheld", 60 * 1000),
    ("read", 2 * 60 * 1000),
    ("wine", 2 * 60 * 1000),
    ("bar", 4 * 60 * 1000),
    ("wardrobe", 9 * 1000),
    ("mirror", 20 * 1000),
    ("aquarium", 45 * 1000),
    ("swing", 60 * 1000),
    ("telescope", 45 * 1000),
    ("chess", 90 * 1000),
    ("planet", 30 * 1000),
    ("gallery", 45 * 1000),
    ("garden", 60 * 1000),
    ("water_wall", 30 * 1000),
    ("showcase", 30 * 1000),
    ("view_sculpture", 20 * 1000),
    ("window_seat", 60 * 1000),
    ("bench", 30 * 1000),
    ("console", 20 * 1000),
    ("planter", 30 * 1000),
    ("tv", TV_MS),
    ("guitar", 60 * 1000),
    ("violin", 60 * 1000),
    ("piano", 90 * 1000),
    ("harp", 75 * 1000),
    ("flute", 45 * 1000),
    ("cigarette", 4 * 60 * 1000),
    ("cigar", 15 * 60 * 1000),
    ("tea", 2 * 60 * 1000),
    ("turkish_coffee", 2 * 60 * 1000),
    ("ice_cream", 60 * 1000),
    ("face_wash", 3 * 60 * 1000),
    ("shave", 6 * 60 * 1000),
    ("beard_trim", 5 * 60 * 1000),
    ("hair_comb", 3 * 60 * 1000),
    ("hair_dry", 5 * 60 * 1000),
    ("face_mask", 10 * 60 * 1000),
    ("cream", 3 * 60 * 1000),
    ("makeup", 8 * 60 * 1000),
    ("nail_clip", 4 * 60 * 1000),
    ("nail_polish", 9 * 60 * 1000),
    ("perfume", 3 * 60 * 1000),
    ("video_game", GAME_MS),
    ("pool", GAME_MS),
    ("darts", GAME_MS),
    ("foosball", GAME_MS),
    ("table_tennis", GAME_MS),
    ("arcade", GAME_MS),
    ("pinball", GAME_MS),
    ("go", GAME_MS),
    ("knitting", HOBBY_MS),
    ("sewing", HOBBY_MS),
    ("jewellery", HOBBY_MS),
    ("calligraphy", HOBBY_MS),
    ("origami", HOBBY_MS),
    ("pottery", HOBBY_MS),
    ("scale_model", HOBBY_MS),
    ("wood_carving", HOBBY_MS),
    ("painting", HOBBY_MS),
    ("run_model_train", HOBBY_MS),
    ("jigsaw", HOBBY_MS),
    ("block_building", HOBBY_MS),
    ("juggling", HOBBY_MS),
    ("yoga", HOBBY_MS),
    ("meditation", HOBBY_MS),
    ("film", TV_MS),
    ("series", TV_MS),
    ("documentary", TV_MS),
    ("popcorn", cinema::POPCORN_MS),
    ("water_plants", GARDEN_MS),
    ("prune", GARDEN_MS),
    ("sow", GARDEN_MS),
    ("repot", GARDEN_MS),
    ("harvest", GARDEN_MS),
    ("pick_flowers", GARDEN_MS),
    ("gauges", 60 * 1000),
    ("plant_walk", 50 * 1000),
    ("dance", DANCE_MS),
    ("dance_practice", DANCE_MS),
    ("karaoke", karaoke::BASE_MS),
    ("swim", spa::base_min(0) * 60 * 1000),
    ("poolside", spa::base_min(1) * 60 * 1000),
    ("sauna", spa::base_min(2) * 60 * 1000),
    ("steam_room", spa::base_min(3) * 60 * 1000),
    ("jacuzzi", spa::base_min(4) * 60 * 1000),
    ("massage", spa::base_min(5) * 60 * 1000),
    ("park_walk", 3 * 60 * 1000),
    ("park_bench", 60 * 1000),
    ("park_lawn", 2 * 60 * 1000),
    ("park_sketch", 2 * 60 * 1000),
    ("park_yoga", 2 * 60 * 1000),
    ("park_meditation", 2 * 60 * 1000),
    ("park_listen_music", 2 * 60 * 1000),
    ("park_pond", 90 * 1000),
    ("galeri_view_artwork", 60 * 1000),
    ("galeri_view_own_drawing", 60 * 1000),
    ("galeri_view_sculpture", 90 * 1000),
    ("galeri_sit_bench", 2 * 60 * 1000),
    ("galeri_sit_pool", 2 * 60 * 1000),
    ("plaj_sunbathe", plaj::base_min(0) * 60 * 1000),
    ("plaj_towel", plaj::base_min(1) * 60 * 1000),
    ("plaj_sandcastle", plaj::base_min(2) * 60 * 1000),
    ("plaj_sunset", plaj::base_min(3) * 60 * 1000),
    ("plaj_skip", plaj::base_min(4) * 60 * 1000),
    // The camp is a long walk from home: a stay there is the park's length, the fire's a little longer.
    ("kamp_marshmallow", 2 * 60 * 1000),
    ("kamp_guitar", 150 * 1000),
    ("kamp_hammock", 3 * 60 * 1000),
];

const TV_MS: u64 = 2 * 60 * 1000;

const GAME_MS: u64 = games::MINUTES_DEFAULT * 60 * 1000;
const GAME_SPAN: (u64, u64) = (games::MINUTES_MIN * 60 * 1000, games::MINUTES_MAX * 60 * 1000);
const HOBBY_MS: u64 = hobby::MINUTES_DEFAULT * 60 * 1000;
const HOBBY_SPAN: (u64, u64) = (hobby::MINUTES_MIN * 60 * 1000, hobby::MINUTES_MAX * 60 * 1000);
const GARDEN_MS: u64 = greenhouse::MINUTES_DEFAULT * 60 * 1000;
const GARDEN_SPAN: (u64, u64) = (greenhouse::MINUTES_MIN * 60 * 1000, greenhouse::MINUTES_MAX * 60 * 1000);
const DANCE_MS: u64 = 10 * 60 * 1000;
const DANCE_SPAN: (u64, u64) = (dance::MINUTES_MIN * 60 * 1000, dance::MINUTES_MAX * 60 * 1000);

pub const LEISURE_SPAN_MS: [(&str, u64, u64); 44] = [
    ("cigarette", 3 * 60 * 1000, 5 * 60 * 1000),
    ("cigar", 10 * 60 * 1000, 20 * 60 * 1000),
    ("video_game", GAME_SPAN.0, GAME_SPAN.1),
    ("pool", GAME_SPAN.0, GAME_SPAN.1),
    ("darts", GAME_SPAN.0, GAME_SPAN.1),
    ("foosball", GAME_SPAN.0, GAME_SPAN.1),
    ("table_tennis", GAME_SPAN.0, GAME_SPAN.1),
    ("arcade", GAME_SPAN.0, GAME_SPAN.1),
    ("pinball", GAME_SPAN.0, GAME_SPAN.1),
    ("go", GAME_SPAN.0, GAME_SPAN.1),
    ("knitting", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("sewing", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("jewellery", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("calligraphy", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("origami", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("pottery", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("scale_model", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("wood_carving", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("painting", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("run_model_train", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("jigsaw", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("block_building", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("juggling", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("yoga", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("meditation", HOBBY_SPAN.0, HOBBY_SPAN.1),
    ("water_plants", GARDEN_SPAN.0, GARDEN_SPAN.1),
    ("prune", GARDEN_SPAN.0, GARDEN_SPAN.1),
    ("sow", GARDEN_SPAN.0, GARDEN_SPAN.1),
    ("repot", GARDEN_SPAN.0, GARDEN_SPAN.1),
    ("harvest", GARDEN_SPAN.0, GARDEN_SPAN.1),
    ("pick_flowers", GARDEN_SPAN.0, GARDEN_SPAN.1),
    ("dance", DANCE_SPAN.0, DANCE_SPAN.1),
    ("dance_practice", DANCE_SPAN.0, DANCE_SPAN.1),
    ("swim", spa::SPANS_MIN[0].1 * 60 * 1000, spa::SPANS_MIN[0].2 * 60 * 1000),
    ("poolside", spa::SPANS_MIN[1].1 * 60 * 1000, spa::SPANS_MIN[1].2 * 60 * 1000),
    ("sauna", spa::SPANS_MIN[2].1 * 60 * 1000, spa::SPANS_MIN[2].2 * 60 * 1000),
    ("steam_room", spa::SPANS_MIN[3].1 * 60 * 1000, spa::SPANS_MIN[3].2 * 60 * 1000),
    ("jacuzzi", spa::SPANS_MIN[4].1 * 60 * 1000, spa::SPANS_MIN[4].2 * 60 * 1000),
    ("massage", spa::SPANS_MIN[5].1 * 60 * 1000, spa::SPANS_MIN[5].2 * 60 * 1000),
    ("plaj_sunbathe", plaj::SPANS_MIN[0].1 * 60 * 1000, plaj::SPANS_MIN[0].2 * 60 * 1000),
    ("plaj_towel", plaj::SPANS_MIN[1].1 * 60 * 1000, plaj::SPANS_MIN[1].2 * 60 * 1000),
    ("plaj_sandcastle", plaj::SPANS_MIN[2].1 * 60 * 1000, plaj::SPANS_MIN[2].2 * 60 * 1000),
    ("plaj_sunset", plaj::SPANS_MIN[3].1 * 60 * 1000, plaj::SPANS_MIN[3].2 * 60 * 1000),
    ("plaj_skip", plaj::SPANS_MIN[4].1 * 60 * 1000, plaj::SPANS_MIN[4].2 * 60 * 1000),
];

#[derive(Clone, Copy, Debug)]
pub struct QueryBudget {
    pub path: &'static str,
    pub statements: usize,
    pub rows: usize,
}

#[derive(Clone, Copy, Debug)]
pub struct QueryHistory {
    pub conversations: usize,
    pub jobs: usize,
}

pub const QUERY_HISTORY: QueryHistory = QueryHistory {
    conversations: 200,
    jobs: 4_000,
};
pub const QUERY_QUIET_MS: u64 = 60 * 60 * 1000;
pub const QUERY_QUIET_STEP_MS: u64 = 150;
pub const QUERY_QUIET_TRIES: usize = 100;
pub const QUERY_LARGE_TABLES: [&str; 10] = [
    "messages",
    "jobs",
    "activity_log",
    "conversations",
    "hook_events",
    "robot_reports",
    "summary_parts",
    "files",
    "attachments",
    "life_activities",
];
pub const QUERY_BUDGETS: [QueryBudget; 9] = [
    QueryBudget {
        path: "hook_job",
        statements: 120,
        rows: 100,
    },
    QueryBudget {
        path: "life_tick",
        statements: 8,
        rows: 20,
    },
    QueryBudget {
        path: "wake_tick",
        statements: 6,
        rows: 20,
    },
    QueryBudget {
        path: "session",
        statements: 2,
        rows: 4,
    },
    QueryBudget {
        path: "settings",
        statements: 14,
        rows: 20,
    },
    QueryBudget {
        path: "conversations",
        statements: 170,
        rows: 260,
    },
    QueryBudget {
        path: "messages",
        statements: 140,
        rows: 80,
    },
    QueryBudget {
        path: "activity",
        statements: 6,
        rows: 40,
    },
    QueryBudget {
        path: "made",
        statements: 4,
        rows: 10,
    },
];

pub const COOKIE: &str = "engram_world";
pub const APP_ID: &str = "engram-world";
pub const MCP_PATH: &str = "/mcp";
pub const SIGNED_OUT_STATUS: u16 = 503;
pub const SIGNED_OUT_CODE: &str = "signed_out";
pub const USER_AGENT: &str = concat!("engram-world/", env!("CARGO_PKG_VERSION"));
pub const KEYCHAIN_SERVICE: &str = "Engram World";
pub const KEYCHAIN_USER: &str = "master-key";
pub const SEAL_CONTEXT: &[u8] = b"engram-world/api-key";
pub const DATA_ENV: &str = "ENGRAM_WORLD_DATA";
pub const DB_FILE: &str = "world.db";
pub const KEPT_BACKUPS: usize = 3;
pub const SEARCH_CHARS_MAX: usize = 500;
pub const SEARCH_WORDS_MAX: usize = 32;
pub const FILTER_NAMES_MAX: usize = 100;
pub const ISO_YEAR_MAX: i64 = 9999;
pub const ISO_OFFSET_MINUTES_MAX: i64 = 14 * 60;
pub const MESSAGE_CHARS_MAX: usize = 200_000;
pub const API_KEY_CHARS_MAX: usize = 4096;
pub const STEPS_TABLE: &str = "schema_steps";
pub const TASK_LIFE: &str = "life_clock";
pub const TASK_WAKE: &str = "wake_clock";
pub const TASK_LIVENESS: &str = "liveness";
pub const TASK_SWEEP: &str = "body_sweep";
pub const TASK_PRUNE_EVENTS: &str = "prune_events";
pub const TASK_PRUNE_LEAKS: &str = "prune_leaks";
pub const TASK_SILENT_JOBS: &str = "silent_jobs";
pub const TASK_BACKUP: &str = "daily_backup";
pub const TASK_SCREEN: &str = "screen";
pub const TASK_CHAT: &str = "chat_answer";
pub const TASK_DRIVE: &str = "actor_drive";
pub const TASK_WAKE_RUN: &str = "wake_run";
pub const TASK_COLLECTIVE: &str = "collective_watch";
pub const DAILY_BACKUP: &str = "daily.bak";
pub const AGE_LIMIT: u32 = 150;
pub const ADMIN_FILE: &str = "admin.token";
pub const ADMIN_HEADER: &str = "x-engram-world-admin";
pub const SEC_FETCH_SITE: &str = "sec-fetch-site";
pub const SAME_ORIGIN: &str = "same-origin";
pub const META_JOB: &str = "blackshard/job";
pub const PRIVATE_FILE_MODE: u32 = 0o600;
pub const MASTER_FILE: &str = "master.key";
pub const PRIVATE_DIR_MODE: u32 = 0o700;
pub const AGENT: &str = "agent";
pub const ROBOT_PREFIX: &str = "robot:";
pub const AGENT_HOME: &str = "cryo_pod";
pub const ROBOT_HOME: &str = "robot_bay";
pub const DOCK_LANE_MM: u64 = 700;
pub const DOCK_STAGGER_MS: i64 = 400;
pub const PLASMA_CORE: &str = "plasma_core";
pub const EXTERNAL_MARK: &str = "__";
pub const CODEX_PREFIX: &str = "codex_";
pub const AGENT_TOOL_PREFIX: &str = "agent_";
pub const RESTING_ON: [&str; 3] = ["tezgah", "sarj", "sinema basamagi"];
pub const FILES_DIR: &str = "files";
pub const FILES_ROUTE: &str = "/api/files/";
pub const BLACKSHARD_FILES: &str = "/v1/files/";
pub const BLACKSHARD_CONVERSATIONS: &str = "/v1/conversations/";
pub const BLACKSHARD_COLLECTIVE: &str = "/v1/collective/";
pub const BLACKSHARD_EVENTS: &str = "/v1/events";
pub const CHANGED_KIND: &str = "resource.changed";
pub const COLLECTIVE_RESOURCE: &str = "collective";
pub const COLLECTIVE_ROUTE: &str = "/api/collective/";
pub const ENGRAM_FILES_ROUTE: &str = "/api/engram-files/";
pub const CONTACT_TOOL: &str = "engram_contact";
pub const ROOM_OPEN_TOOL: &str = "engram_room_open";
pub const ROOM_ASK_TOOL: &str = "engram_room_ask";
pub const ROOM_PEOPLE_MAX: usize = 9;
pub const APP_PERSON_ROLE: &str = "app_person";
pub const CHAT_ID_MAX: usize = 128;
pub const MICRO_PER_CREDIT: f64 = 1_000_000.0;
pub const RATING_MIN: i64 = 1;
pub const RATING_MAX: i64 = 5;
pub const BLACKSHARD_TRANSCRIBE: &str = "/v1/audio/transcriptions";
pub const BLACKSHARD_SPEECH: &str = "/v1/audio/speech";
pub const BLACKSHARD_VOICE: &str = "/v1/audio/voice";
pub const VOICE_DIR: &str = "voice";
pub const BACKGROUND_KINDS: &str = "shell,helper,resource.changed";
pub const BLACKSHARD_STATE: &str = "/v1/state/";
pub const BLACKSHARD_MADE: &str = "/v1/made";
pub const BLACKSHARD_SHELLS: &str = "/v1/shells/";
pub const BLACKSHARD_HELPERS: &str = "/v1/helpers/";
pub const BLACKSHARD_TASKS: &str = "/v1/tasks/";
pub const BLACKSHARD_REWIND: &str = "/v1/rewind";
pub const BLACKSHARD_SPECTERS: &str = "/v1/specters";
pub const BLACKSHARD_PERMISSIONS: &str = "/v1/permissions";
pub const BLACKSHARD_ARTIFACTS: &str = "/v1/artifacts/";
pub const TASKS_RESOURCE: &str = "tasks";
pub const SPEAKER_MAX_CHARS: usize = 80;
pub const SPEAKER_TOOL: &str = "speaker_set";
pub const SPEAKER_HEARD: &str = "talking_with";
pub const SELF_SOURCE: &str = "self";
pub const LOOP_SETTLE_STEP_MS: u64 = 10;
pub const LOOP_SETTLE_MS: u64 = 1_500;
pub const STOPPED_STEP: &str = "cancelled";
pub const KEPT_INPUT_KEYS: [&str; 5] = ["book", "channel", "change", "watch", "game"];
pub const PLACE_KEY: &str = "place";
pub const PANEL_SOURCE: &str = "panel";
pub const PERSON: &str = "person";
pub const UNTOLD_RESULT_KEYS: [&str; 1] = ["gained"];
pub const NONE_AFFECTED: &str = "none";
pub const PROFILE_URI: &str = "blackshard://profile";
pub const EXPIRED_KEY_CODE: &str = "expired_api_key";
pub const BLOCKER_NO_MODEL: &str = "no_api_model";
pub const API_SUFFIXES: [&str; 3] = ["/v1/models", "/v1", "/mcp"];
pub const MCP_REFUSED_RECENT_MS: u64 = 60_000;
pub const MCP_REFUSALS_KEPT: usize = 32;
pub const NOWHERE_KEPT: usize = 256;
pub const PROFILE_KEYS_MAX: usize = 5;
pub const INVALID_KEY_CODE: &str = "invalid_api_key";
pub const NOT_FOUND_CODE: &str = "not_found";
pub const KEY_CHECK_EVERY_MS: u64 = 60_000;
pub const MOVE_KEYS_MAX: usize = 5;
pub const VERIFY_KEYS_MAX: usize = 3;
pub const MOVE_KEY_ENV: &str = "ENGRAM_WORLD_API_KEY";
pub const PROFILE_PHOTO_URI: &str = "blackshard://profile/photo";
pub const PROFILE_PHOTO_FULL_URI: &str = "blackshard://profile/photo/full";
pub const SMALL_PHOTO_STAMP: &str = "-256";
pub const ENGRAM_DIR: &str = "engram";
pub const ENGRAM_ROUTE: &str = "/api/engram/";
pub const PHOTO_MAX_BYTES: usize = 2 * 1024 * 1024;
pub const PHOTO_CACHE_SECONDS: u64 = 300;
pub const WAKE_UNIT: &str = "minute";
pub const WAKE_UNITS: [(&str, u64); 5] = [
    ("minute", 60 * 1000),
    ("hour", 60 * 60 * 1000),
    ("day", 24 * 60 * 60 * 1000),
    ("week", 7 * 24 * 60 * 60 * 1000),
    ("month", 30 * 24 * 60 * 60 * 1000),
];
pub const ROBOT_REFUSED: [&str; 1] = ["wake_settings"];
pub const BLACKSHARD_APPROVALS: &str = "/v1/approvals/";
pub const APPROVAL_CHOICES: [&str; 4] = ["deny", "once", "session", "always"];
pub const APPROVAL_GONE: &str = "approval_gone";
pub const BLACKSHARD_KEEP_ALIVE_MS: u64 = 10_000;

const _: () = {
    assert!(RULES.priority_chat == RULES.priority_robot_report);
    assert!(RULES.priority_chat < RULES.priority_app_chat);
    assert!(RULES.priority_app_chat < RULES.priority_trigger);
    assert!(RULES.priority_trigger < RULES.priority_wake);
    assert!(RULES.priority_engram_reply == RULES.priority_chat && RULES.mirror_page > 0 && RULES.mirror_fetch_ms > 0);
    assert!(RULES.collective_fetch_ms < RULES.collective_accept_ms && RULES.engram_file_bytes > RULES.attachments_total_bytes);
    assert!(RULES.liveness_dead_ms > RULES.liveness_every_ms * 2);
    assert!(RULES.liveness_retry_ms < RULES.liveness_every_ms && RULES.restart_grace_ms > RULES.liveness_dead_ms);
    assert!(RULES.screen_grace_ms > 0 && RULES.login_failures > 0);
    assert!(RULES.walk_speed_min_mms <= RULES.walk_speed_mms && RULES.walk_speed_mms <= RULES.walk_speed_max_mms);
    assert!(RULES.walk_speed_max_mms * WALK_PEAK_PERMILLE <= ROOT_FRAME_MM * FRAME_HZ * 1000 && WALK_PEAK_PERMILLE >= 1000);
    assert!(RULES.copies_min <= RULES.copies && RULES.copies <= RULES.copies_max);
    assert!(RULES.tool_turn_min_ms < RULES.tool_turn_max_ms);
    assert!(RULES.grid_mm > 0 && RULES.actor_radius_mm > RULES.grid_mm);
    assert!(RULES.mcp_keep_alive_ms > 0 && RULES.pace_permille > 0);
    assert!(RULES.mcp_notify_ms > 0 && RULES.mcp_notify_ms < RULES.mcp_keep_alive_ms);
    assert!(RULES.unavailable_retry_ms[0] < RULES.unavailable_retry_ms[1] && RULES.unavailable_retry_ms[1] < RULES.unavailable_retry_ms[2]);
    assert!(RULES.attachments_total_bytes / 3 * 4 < RULES.request_body_bytes);
    assert!(RULES.page_default <= RULES.page_max && RULES.attachments_max > 0);
    assert!(
        RULES.note_ms > 0
            && RULES.hook_ack_ms > 0
            && RULES.health_db_ms > 0
            && RULES.stop_wait_ms > 0
            && RULES.retry_after_default_ms <= RULES.retry_after_max_ms
    );
    assert!(RULES.title_chars <= RULES.rename_chars);
    assert!(RULES.label_low < RULES.label_mid && RULES.label_mid < RULES.label_high && RULES.label_high < RULES.need_full);
    assert!(RULES.forced_below <= RULES.forced_below_max && RULES.forced_below_max < RULES.label_low);
    assert!(RULES.decay_min_ms < RULES.decay_max_ms && RULES.life_pace_permille > 0);
    assert!(RULES.leisure_gap_floor_ms <= RULES.leisure_gap_min_ms && RULES.leisure_gap_min_ms <= RULES.leisure_gap_max_ms);
    assert!(RULES.leisure_gap_max_ms <= RULES.leisure_gap_ceiling_ms);
    assert!(RULES.clock_gap_ms > RULES.life_write_ms && RULES.list_limit <= RULES.list_limit_max);
    assert!(RULES.nap_minutes_min <= RULES.nap_minutes && RULES.nap_minutes <= RULES.nap_minutes_max && RULES.nap_minutes_max <= RULES.sleep_minutes_max);
    assert!(RULES.sleep_minutes_max * 60 * 1000 == RULES.sleep_full_ms && RULES.exercise_minutes_max * 60 * 1000 == RULES.exercise_full_ms);
    assert!(RULES.summary_every_min <= RULES.summary_every && RULES.summary_every <= RULES.summary_every_max);
    assert!(RULES.context_tokens_min <= RULES.context_tokens && RULES.context_tokens <= RULES.context_tokens_max);
    assert!(RULES.compact_percent < RULES.compaction_percent && RULES.compaction_percent < 100);
    assert!(RULES.wake_every >= 1 && RULES.wake_every <= RULES.wake_every_max);
    assert!(RULES.quiet_from < RULES.hours_in_day && RULES.quiet_to < RULES.hours_in_day);
    assert!(RULES.session_idle_ms > RULES.screen_grace_ms && RULES.screen_queue > 0);
    assert!(RULES.screen_ping_ms > 0 && RULES.screen_ping_ms * 2 < RULES.screen_idle_ms && RULES.screen_message_bytes >= RULES.api_body_bytes);
    assert!(RULES.halted_keep_ms > RULES.stop_wait_ms && RULES.upload_keep_ms > 0);
    assert!(RULES.beat_gap_min_ms < RULES.beat_gap_max_ms && RULES.beat_gap_max_ms < RULES.idle_static_max_ms);
    assert!(RULES.idle_static_max_ms < RULES.leisure_gap_min_ms && RULES.wander_min_mm < RULES.wander_near_mm);
    assert!(RULES.beat_slot_ms > 0 && RULES.beat_slot_ms <= RULES.beat_gap_min_ms && RULES.idle_static_max_ms < RULES.idle_spot_max_ms);
    assert!(RULES.window_near_mm > 0 && RULES.window_near_mm < RULES.wander_near_mm);
    assert!(WINDOW_IN_MM[0] < WINDOW_IN_MM[1] && WINDOW_IN_MM[1] < WINDOW_IN_MM[2] && WINDOW_IN_MM[2] + RULES.actor_radius_mm < RULES.window_near_mm);
    assert!(RULES.spot_rest_ms < RULES.visit_rest_ms && RULES.face_spread_deg < 90 && RULES.face_step_mm >= 350);
    assert!(RULES.face_clear_mm > 0 && RULES.face_wait_ms < RULES.beat_gap_min_ms);
    assert!(RULES.leisure_same_room_permille < RULES.leisure_recent_room_permille && RULES.leisure_recent_room_permille < 1000);
    assert!(RULES.leisure_repeat_window < LEISURE_MS.len() && RULES.leisure_rooms_window > 0);
    assert!(CARE_MS_MIN <= CARE_MS_MAX);
    assert!(RULES.upstream_json_bytes > 0 && RULES.file_idle_ms > 0 && RULES.cli_call_ms > RULES.cli_probe_ms);
    assert!(
        RULES.world_files_bytes > RULES.attachments_total_bytes as i64 && RULES.backup_every_ms > 0 && RULES.hook_job_silent_ms > RULES.liveness_dead_ms as i64
    );
    assert!(RULES.stream_idle_ms > RULES.mcp_keep_alive_ms && RULES.links_reload_ms > 0 && RULES.tls_backlog > 0);
    assert!(RULES.header_read_ms > 0 && RULES.connections_max > RULES.tls_backlog);
    assert!(
        RULES.stream_open_ms >= RULES.stream_idle_ms
            && RULES.connect_ms > 0
            && RULES.stream_line_bytes > 0
            && RULES.stream_line_bytes <= RULES.stream_text_bytes
    );
    assert!(RULES.wake_errors > 0 && RULES.wake_pace_permille > 0 && RULES.summary_sweep_ms > 0 && RULES.profile_every_ms > 0);
};

pub const ROOT_FRAME_MM: u64 = 80;
/// A walk whose path starts further than this from where the actor's last planned walk leaves it gets the missing leg
/// routed in front (the segment boundary rule). Below it, the screen joins the walk from where it draws the body.
pub const REJOIN_M: f64 = 0.5;
/// A zero-length teleport shorter than this is a halt where the actor stands (the screen draws it as a stop).
pub const HALT_M: f64 = 0.05;
pub const FRAME_HZ: u64 = 60;
pub const WALK_PEAK_PERMILLE: u64 = 1000;
pub const WALK_RAMP_MS: u64 = 500;
pub const WALK_RAMP_MIN_MS: u64 = 250;
pub const WALK_RAMP_BRISK_MS: u64 = 100;
pub const WALK_TOP_MMS: u64 = 2150;
pub const WALK_MIN_MS: u64 = 200;

const _: () = assert!(WALK_RAMP_BRISK_MS < WALK_RAMP_MIN_MS && WALK_RAMP_MIN_MS < WALK_RAMP_MS && 2 * WALK_RAMP_MS > WALK_MIN_MS);

pub fn stride_ms(metres: f64, speed_mms: u64) -> i64 {
    if metres <= 1e-6 {
        return 0;
    }
    let speed = speed_mms as f64 / 1000.0;
    let ramp = WALK_RAMP_MS as f64 / 1000.0;
    let seconds = if metres < speed * ramp {
        2.0 * (metres * ramp / speed).sqrt()
    } else {
        metres / speed + ramp
    };
    ((seconds * 1000.0 - 1e-6).ceil() as i64).max(WALK_MIN_MS as i64)
}

pub const ALCOHOL_KINDS: [&str; 3] = ["wine", "cigar", "bar"];
pub const DRUNK_STEP_MS: u64 = 15 * 60 * 1000;
pub const DRUNK_TOP: u64 = 3;
pub const DRUNK_SLOW_STEP_PERMILLE: u64 = 50;
pub const DRUNK_RECALL_MS: u64 = 24 * 60 * 60 * 1000;

const _: () = assert!(DRUNK_TOP * DRUNK_SLOW_STEP_PERMILLE < 1000 && DRUNK_TOP * DRUNK_STEP_MS < DRUNK_RECALL_MS);

pub const DOOR_PROBE_MM: u64 = 300;
pub const HOUSE_MAP_TOKENS: (usize, usize) = (400, 1_100);
