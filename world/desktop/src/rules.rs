use std::time::Duration;

pub const SERVE_WAIT: Duration = Duration::from_secs(2);
pub const TASK_WAIT: Duration = Duration::from_secs(1);
pub const FLUSH_WAIT: Duration = Duration::from_secs(2);

pub const KEY_MAX_CHARS: usize = 4096;
pub const NOTICE_TITLE_CHARS: usize = 120;
pub const NOTICE_INPUT_CHARS: usize = 2000;

pub const LANGUAGE_FILE: &str = ".language";

pub const SCREEN_SHARE: f64 = 0.92;

pub const SCREEN_BACK: [&str; 2] = ["com.apple.screenIsUnlocked", "com.apple.screensaver.didstop"];

pub const SITE: &str = "https://egedursun.github.io/blackshard-engram";

pub const MUSIC_DIR: &str = "music";
pub const MUSIC_TAG: &str = "world-music";
pub const MUSIC_STATE: &str = "/music/state";
pub const MUSIC_RETRY: Duration = Duration::from_secs(60);
pub const MUSIC_CONNECT_WAIT: Duration = Duration::from_secs(20);
pub const MUSIC_READ_WAIT: Duration = Duration::from_secs(30);
