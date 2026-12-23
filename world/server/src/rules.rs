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
    pub login_check_ms: u64,
    pub screen_grace_ms: u64,
    pub hook_events_keep_ms: i64,
    pub hook_events_prune_every_ms: u64,
    pub login_failures: usize,
    pub login_window_ms: u64,
    pub mcp_keep_alive_ms: u64,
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
    pub tool_turn_min_ms: u64,
    pub tool_turn_max_ms: u64,
    pub body_sweep_every_ms: u64,
    pub settle_keep_ms: i64,
    pub pace_permille: u64,
    pub stop_wait_ms: u64,
    pub job_end_wait_ms: u64,
    pub retry_after_default_ms: u64,
    pub retry_after_max_ms: u64,
    pub unavailable_retry_ms: [u64; 3],
    pub note_ms: u64,
    pub note_summaries: usize,
    pub page_default: usize,
    pub page_max: usize,
    pub attachments_max: usize,
    pub attachments_total_bytes: usize,
    pub request_body_bytes: usize,
    pub rename_chars: usize,
    pub file_fetch_ms: u64,
    pub file_fetch_bytes: usize,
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
    login_check_ms: 10_000,
    screen_grace_ms: 30_000,
    hook_events_keep_ms: 24 * 60 * 60 * 1000,
    hook_events_prune_every_ms: 60 * 60 * 1000,
    login_failures: 5,
    login_window_ms: 60_000,
    mcp_keep_alive_ms: 15_000,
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
    walk_speed_max_mms: 5000,
    teleport_ms: 1000,
    copies: 4,
    copies_min: 1,
    copies_max: 4,
    exit_cut_ms: 1000,
    tool_turn_min_ms: 2000,
    tool_turn_max_ms: 4000,
    body_sweep_every_ms: 60_000,
    settle_keep_ms: 60_000,
    pace_permille: 1000,
    stop_wait_ms: 5_000,
    job_end_wait_ms: 2_000,
    retry_after_default_ms: 1_000,
    retry_after_max_ms: 120_000,
    unavailable_retry_ms: [2_000, 5_000, 15_000],
    note_ms: 1_000,
    note_summaries: 5,
    page_default: 20,
    page_max: 100,
    attachments_max: 10,
    attachments_total_bytes: 45 * 1024 * 1024,
    request_body_bytes: 64 * 1024 * 1024,
    rename_chars: 200,
    file_fetch_ms: 30_000,
    file_fetch_bytes: 64 * 1024 * 1024,
};

pub const COOKIE: &str = "engram_world";
pub const MCP_PATH: &str = "/mcp";
pub const KEYCHAIN_SERVICE: &str = "Engram World";
pub const KEYCHAIN_USER: &str = "master-key";
pub const SEAL_CONTEXT: &[u8] = b"engram-world/api-key";
pub const DATA_ENV: &str = "ENGRAM_WORLD_DATA";
pub const DB_FILE: &str = "world.db";
pub const META_JOB: &str = "blackshard/job";
pub const PRIVATE_FILE_MODE: u32 = 0o600;
pub const PRIVATE_DIR_MODE: u32 = 0o700;
pub const AGENT: &str = "agent";
pub const ROBOT_PREFIX: &str = "robot:";
pub const AGENT_HOME: &str = "cryo_pod";
pub const ROBOT_HOME: &str = "robot_bay";
pub const PLASMA_CORE: &str = "plasma_core";
pub const EXTERNAL_MARK: &str = "__";
pub const CODEX_PREFIX: &str = "codex_";
pub const RESTING_ON: [&str; 2] = ["tezgah", "sarj"];
pub const FILES_DIR: &str = "files";
pub const FILES_ROUTE: &str = "/api/files/";
pub const BLACKSHARD_FILES: &str = "/v1/files/";

const _: () = {
    assert!(RULES.priority_chat == RULES.priority_robot_report);
    assert!(RULES.priority_chat < RULES.priority_app_chat);
    assert!(RULES.priority_app_chat < RULES.priority_trigger);
    assert!(RULES.priority_trigger < RULES.priority_wake);
    assert!(RULES.liveness_dead_ms > RULES.liveness_every_ms * 2);
    assert!(RULES.screen_grace_ms > 0 && RULES.login_failures > 0);
    assert!(RULES.walk_speed_min_mms <= RULES.walk_speed_mms && RULES.walk_speed_mms <= RULES.walk_speed_max_mms);
    assert!(RULES.copies_min <= RULES.copies && RULES.copies <= RULES.copies_max);
    assert!(RULES.tool_turn_min_ms < RULES.tool_turn_max_ms);
    assert!(RULES.grid_mm > 0 && RULES.actor_radius_mm > RULES.grid_mm);
    assert!(RULES.mcp_keep_alive_ms > 0 && RULES.pace_permille > 0);
    assert!(RULES.unavailable_retry_ms[0] < RULES.unavailable_retry_ms[1] && RULES.unavailable_retry_ms[1] < RULES.unavailable_retry_ms[2]);
    assert!(RULES.attachments_total_bytes / 3 * 4 < RULES.request_body_bytes);
    assert!(RULES.page_default <= RULES.page_max && RULES.attachments_max > 0);
    assert!(RULES.note_ms > 0 && RULES.stop_wait_ms > 0 && RULES.retry_after_default_ms <= RULES.retry_after_max_ms);
    assert!(RULES.title_chars <= RULES.rename_chars);
};
