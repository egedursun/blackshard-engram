pub const CHESS_REPEATS: usize = 3;
pub const CHESS_FIFTY_HALFMOVES: u32 = 100;
pub const DAMA_REPEATS: usize = 3;
pub const DAMA_QUIET_PLIES: u32 = 100;
pub const TAVLA_CHECKERS: u8 = 15;
pub const TAVLA_WIN_POINTS: u32 = 1;
pub const TAVLA_MARS_POINTS: u32 = 2;
pub const ILLEGAL_BEFORE_LIST: u32 = 3;
pub const TURN_ASKS: u32 = 3;
pub const TICK_MS: u64 = 1000;
pub const CONTEXT_MESSAGES: usize = 12;
pub const RECENT_MOVES: usize = 8;
pub const LISTED_MOVES: usize = 60;
pub const MOVE_CHARS: usize = 80;
pub const OFFER_MS: i64 = 30 * 60 * 1000;
pub const TOLD_RESULTS: usize = 5;
pub const ORIGIN: &str = "game";
pub const STAGE_MS: u64 = 4 * 60 * 60 * 1000;
pub const DART_START: u32 = 301;
pub const DART_STARTS: [u32; 2] = [301, 501];
pub const STAGE_VISITS: usize = 3;
pub const STAGE_LINGER_MS: i64 = 2500;
pub const DRAW_RETRY_PLIES: u32 = 10;
pub const GO_SIZE: u8 = 19;
pub const GO_SIZES: [u8; 3] = [9, 13, 19];
pub const GO_KOMI_HALVES: u32 = 15;
pub const GO_ESTIMATE_PLAYOUTS: u32 = 64;
pub const GO_ESTIMATE_DEAD_SHARE: f64 = 0.5;
/// Never have I ever: the longest statement a player writes, in characters.
pub const NEVER_CHARS: usize = 200;
/// The statements the engram's turn facts list, the latest last.
pub const NEVER_RECENT: usize = 8;
/// The tools an answer in Never have I ever is looked up with: the engram's memory (and what it received), its
/// documents and photos, and the World's own records of its chats and what it did. Its answer to a statement is taken
/// only after one of these ran in the same turn, after the statement was written.
pub const NEVER_MEMORY_TOOLS: [&str; 10] = [
    "memory_search",
    "memory_list",
    "memory_read",
    "received_search",
    "received_list",
    "received_read",
    "doc_search",
    "search_photos",
    crate::living::CHAT_HISTORY,
    crate::living::ACTIVITY,
];
