use crate::games::{Draws, Form};

pub const VIDEO_GAME: &str = "video_game";
pub const POOL: &str = "pool";
pub const DARTS: &str = "darts";
pub const FOOSBALL: &str = "foosball";
pub const TABLE_TENNIS: &str = "table_tennis";
pub const ARCADE: &str = "arcade";
pub const PINBALL: &str = "pinball";
pub const GO: &str = "go";
pub const KINDS: [&str; 8] = [VIDEO_GAME, POOL, DARTS, FOOSBALL, TABLE_TENNIS, ARCADE, PINBALL, GO];
pub const DUELS: [&str; 4] = [POOL, TABLE_TENNIS, FOOSBALL, GO];
pub const DUEL: &str = "duel";
pub const ROBOT_SIDE: &str = "robot";
pub const OPPONENT: &str = "opponent-";
pub const CHANNEL: &str = "game";
pub const MINUTES_MIN: u64 = 5;
pub const MINUTES_MAX: u64 = 15;
pub const MINUTES_DEFAULT: u64 = 10;
pub const TITLE_CHARS: usize = 80;

pub const TABLE_TENNIS_TO: u32 = 11;
pub const FOOSBALL_TO: u32 = 10;
pub const POOL_BALLS: u32 = 7;
pub const BOUNCES: (u32, u32) = (200, 900);
pub const POTTED: (u32, u32) = (10, 40);
pub const SHOTS: (u32, u32) = (5, 30);

pub const DARTS_FORMS: [(Form, u64); 3] = [(Form::Checkout, 5), (Form::Max, 1), (Form::Best, 4)];
pub const CHECKOUT_DARTS: (u32, u32) = (12, 30);
pub const BEST_VISIT: (u32, u32) = (60, 140);

pub const ARCADE_FORMS: [(Form, u64); 3] = [(Form::Level, 4), (Form::Points, 5), (Form::Record, 1)];
pub const ARCADE_LEVEL: (u32, u32) = (2, 9);
pub const ARCADE_POINTS: (u32, u32) = (500, 25_000);
pub const PINBALL_FORMS: [(Form, u64); 2] = [(Form::Points, 9), (Form::Record, 1)];
pub const PINBALL_POINTS: (u32, u32) = (20_000, 500_000);
pub const POINTS_STEP: u32 = 10;

pub const GO_SIZES: [(u8, u64); 3] = [(9, 3), (13, 3), (19, 4)];
pub const GO_LEVEL_DEFAULT: usize = 2;
pub const GO_EDGE_PER_LEVEL: f64 = 0.9;
pub const GO_MARGIN_HALVES: [(u8, u32); 3] = [(9, 40), (13, 80), (19, 160)];
pub const GO_RESIGN_PERMILLE: (u32, u32) = (150, 400);
pub const GO_RESIGN_GAP: usize = 2;
pub const GO_PROBLEMS: (u32, u32) = (4, 18);

pub const SPORTS_FORMS: [(Form, u64); 3] = [(Form::Beat, 2), (Form::Lost, 2), (Form::Draw, 1)];
pub const SPORTS_GOALS: u32 = 5;
pub const SPORTS_DRAW_GOALS: u32 = 3;
pub const FIGHT_ROUNDS: u32 = 2;
pub const CARD_GAMES: u32 = 3;

pub const GENRES: [(&str, Draws); 18] = [
    ("platform", Draws::Range(Form::Level, 2, 12)),
    ("racing", Draws::Range(Form::Place, 1, 8)),
    ("action", Draws::Duel),
    ("adventure", Draws::Range(Form::Count, 2, 6)),
    ("rpg", Draws::Range(Form::Level, 3, 40)),
    ("strategy", Draws::Duel),
    ("simulation", Draws::Range(Form::Count, 3, 30)),
    ("farming", Draws::Range(Form::Count, 5, 40)),
    ("city_building", Draws::Points(1_000, 50_000)),
    ("sports", Draws::Sports),
    ("fighting", Draws::Rounds(FIGHT_ROUNDS)),
    ("shooter", Draws::Range(Form::Count, 2, 25)),
    ("survival", Draws::Range(Form::Count, 2, 30)),
    ("horror", Draws::Range(Form::Level, 2, 8)),
    ("puzzle", Draws::Range(Form::Count, 5, 40)),
    ("rhythm", Draws::Range(Form::Count, 70, 100)),
    ("card", Draws::Rounds(CARD_GAMES)),
    ("retro_arcade", Draws::Points(1_000, 99_990)),
];
