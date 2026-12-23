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

const _: () = {
    assert!(RULES.priority_chat == RULES.priority_robot_report);
    assert!(RULES.priority_chat < RULES.priority_app_chat);
    assert!(RULES.priority_app_chat < RULES.priority_trigger);
    assert!(RULES.priority_trigger < RULES.priority_wake);
    assert!(RULES.liveness_dead_ms > RULES.liveness_every_ms * 2);
    assert!(RULES.screen_grace_ms > 0 && RULES.login_failures > 0);
};
