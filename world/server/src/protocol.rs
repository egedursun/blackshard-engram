use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::text::{Lang, Text};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum JobKind {
    Chat,
    RobotReport,
    AppChat,
    Trigger,
    Wake,
    Helper,
    Summary,
    BlackshardWake,
    EngramReply,
    Game,
}

impl JobKind {
    pub fn as_str(self) -> &'static str {
        match self {
            JobKind::Chat => "chat",
            JobKind::RobotReport => "robot_report",
            JobKind::AppChat => "app_chat",
            JobKind::Trigger => "trigger",
            JobKind::Wake => "wake",
            JobKind::Helper => "helper",
            JobKind::Summary => "summary",
            JobKind::BlackshardWake => "blackshard_wake",
            JobKind::EngramReply => "engram_reply",
            JobKind::Game => "game",
        }
    }

    pub const ALL: [JobKind; 10] = [
        JobKind::Chat,
        JobKind::RobotReport,
        JobKind::AppChat,
        JobKind::Trigger,
        JobKind::Wake,
        JobKind::Helper,
        JobKind::Summary,
        JobKind::BlackshardWake,
        JobKind::EngramReply,
        JobKind::Game,
    ];

    pub const WORLD: [JobKind; 5] = [JobKind::Chat, JobKind::Wake, JobKind::Summary, JobKind::RobotReport, JobKind::Game];

    pub fn parse(text: &str) -> Option<JobKind> {
        JobKind::ALL.into_iter().find(|k| k.as_str() == text)
    }

    pub fn is_world(self) -> bool {
        JobKind::WORLD.contains(&self)
    }

    pub fn world_kind(text: &str) -> Option<JobKind> {
        JobKind::parse(text).filter(|k| k.is_world())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Body {
    Agent,
    Robot,
    None,
}

impl Body {
    pub fn as_str(self) -> &'static str {
        match self {
            Body::Agent => "agent",
            Body::Robot => "robot",
            Body::None => "none",
        }
    }

    pub fn parse(text: &str) -> Body {
        match text {
            "agent" => Body::Agent,
            "robot" => Body::Robot,
            _ => Body::None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum HookState {
    Unknown,
    Linked,
    Setup,
    Reconnect,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum BlackShardState {
    Ready,
    Restarting,
    Unreachable,
    Locked,
    Setup,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Person,
    Agent,
    Robots,
    Engram,
    Notice,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct CollectiveFile {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub size: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct CollectiveOffer {
    pub offer_id: String,
    pub state: String,
    pub spec: Option<String>,
    pub price_credits: f64,
    pub delivery_hours: i64,
    pub valid_until: Option<String>,
    pub deadline: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct CollectiveSent {
    pub text: String,
    pub message_id: Option<String>,
    pub files: i64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct CollectiveView {
    pub chat_id: String,
    pub kind: String,
    pub blackshard_id: String,
    pub peer: Option<String>,
    pub name: Option<String>,
    pub conversation: Option<String>,
    pub message: Option<String>,
    pub reply: Option<String>,
    pub specters: Vec<String>,
    pub offer: Option<CollectiveOffer>,
    pub offer_id: Option<String>,
    pub state: Option<String>,
    pub cause: Option<String>,
    pub reason: Option<String>,
    pub delivers: Option<String>,
    pub files: Vec<CollectiveFile>,
    #[serde(default)]
    pub sent: Vec<CollectiveSent>,
    #[serde(default)]
    pub room: Option<String>,
    #[serde(default)]
    pub at: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct CollectiveChanged {
    pub conversation_id: i64,
    pub chat_id: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum MessageStatus {
    Queued,
    Streaming,
    Done,
    Partial,
    Silent,
    Error,
}

impl MessageStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            MessageStatus::Queued => "queued",
            MessageStatus::Streaming => "streaming",
            MessageStatus::Done => "done",
            MessageStatus::Partial => "partial",
            MessageStatus::Silent => "silent",
            MessageStatus::Error => "error",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct WorldView {
    pub world_id: i64,
    pub name: String,
    pub open: bool,
    pub reason: Option<Text>,
    pub key_person: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct EngramView {
    pub name: String,
    pub age: Option<u32>,
    pub photo: Option<String>,
    pub body: Physique,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ConnectionView {
    pub connection_id: i64,
    pub name: String,
    pub alive: bool,
    pub blackshard: BlackShardState,
    pub hooks: HookState,
    pub warning: Option<Text>,
    pub engram: Option<EngramView>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct JobView {
    pub job_id: String,
    pub kind: JobKind,
    pub embodied: Body,
    pub title: Option<String>,
    pub started_at: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum WalkMode {
    Walk,
    Teleport,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ApprovalState {
    Waiting,
    Allowed,
    Denied,
    Cancelled,
}

impl ApprovalState {
    pub fn parse(text: &str) -> Option<ApprovalState> {
        match text {
            "waiting" => Some(ApprovalState::Waiting),
            "allowed" => Some(ApprovalState::Allowed),
            "denied" => Some(ApprovalState::Denied),
            "cancelled" => Some(ApprovalState::Cancelled),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ApprovalScope {
    Shell,
    Read,
    Write,
    Screen,
    App,
    Pay,
    Open,
}

impl ApprovalScope {
    pub fn parse(text: &str) -> Option<ApprovalScope> {
        match text {
            "shell" => Some(ApprovalScope::Shell),
            "read" => Some(ApprovalScope::Read),
            "write" => Some(ApprovalScope::Write),
            "screen" => Some(ApprovalScope::Screen),
            "app" => Some(ApprovalScope::App),
            "pay" => Some(ApprovalScope::Pay),
            "open" => Some(ApprovalScope::Open),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ActorMove {
    pub actor: String,
    pub path: Vec<Point>,
    pub start: i64,
    pub duration_ms: i64,
    pub hold_ms: i64,
    pub teleport: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ActorTeleport {
    pub actor: String,
    pub from: Point,
    pub at: Point,
    pub start: i64,
    pub duration_ms: i64,
    pub hold_ms: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct AnimationStart {
    pub actor: String,
    pub animation: String,
    pub item: Option<String>,
    pub start: i64,
    pub first_cycle_ms: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub people: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub lit: Option<Vec<u32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub tv: Option<TvView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub book: Option<BookView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub board: Option<BoardView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub dress: Option<crate::wardrobe::DressView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub track: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub dish: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub walk_mms: Option<u32>,
    /// The tablet the engram uses its tools on outside the house (body/tablet.rs): set on the `tablet` play only.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub tablet: Option<TabletView>,
    /// A play held under the tablet going on from where it stopped, at `start`: how far into its own clock it is
    /// then (ms), so the screen draws it from there with no enter.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub resumed: Option<i64>,
}

/// What the tablet shows and what it is held over. The screen is representational: it names the tool (and through it
/// the tool group's screen), never the tool's input or result.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct TabletView {
    /// The tool on the screen (its move id, as the station's play would name it); none between tools.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub tool: Option<String>,
    /// The play the tablet is held over (a paused activity's, as it was sent), drawn still at `hold_from`; none when
    /// the engram stands.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub base: Option<Box<AnimationStart>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub hold_from: Option<i64>,
    /// What the screen waits for: an approval or the person's answer.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub waiting: Option<TabletWait>,
    /// When the tool on the screen started (its taps and swipes run from here).
    pub since: i64,
    /// The held play's hands set what they hold down beside the body first, and pick it up again after (TABLET.md
    /// "Eli doluysa", the owner's decision of 30 Dec 2026).
    pub set_down: bool,
    /// The held play is a lap: the body stands where the lap was held instead of keeping its stride.
    pub standing: bool,
    /// The held play is a swim: the engram swims to the lane's nearest edge, climbs out there and stands on the deck.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub swim: Option<SwimOut>,
}

/// Where a swim held for the tablet climbs out: the deck point at the lane's nearest edge, the heading it stands at,
/// and how long the swim there takes (the swim move's `edges` table, animations.json).
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct SwimOut {
    pub at: Point,
    pub heading: f64,
    pub swim_ms: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum TabletWait {
    Approval,
    Answer,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct BoardMove {
    pub at: i64,
    pub from: u16,
    pub to: u16,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct BoardView {
    pub game: String,
    pub color: String,
    pub cells: Vec<String>,
    // Tavla: the engram's and the owner's checkers on each point. Go: the stones the engram and the owner have
    // captured (one entry each, capped at 255).
    pub mine: Vec<u8>,
    pub theirs: Vec<u8>,
    pub moved: Option<BoardMove>,
    pub ply: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub skill: Option<SkillStage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub never: Option<NeverStage>,
}

/// Never have I ever at the bar counter: when each shot was drunk (ms), the engram's and the owner's, so the engram's
/// glass is drunk and filled again and the owner's glasses are emptied and turned over in order.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct NeverStage {
    pub engram: Vec<i64>,
    pub owner: Vec<i64>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct SkillStage {
    pub visits: Vec<VisitStage>,
    pub pool: Option<PoolStage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub bowling: Option<Box<BowlStage>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub archery: Option<Box<ArcheryStage>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pong: Option<Box<PongStage>>,
}

/// Beer pong at the terrace table (minigames/pong/view.rs `stage`): the last throws as the engine played them, with both
/// racks before the first of them and as they are now. A cup is `[label, x_mm, y_mm]` in the frame of the side that
/// throws at it (x toward its right, y in from the far end); `owner`/`engram` are the cups each side defends.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct PongStage {
    pub game: i64,
    pub from: i64,
    pub over: bool,
    pub next_engram: bool,
    /// The game's index of the first throw sent.
    pub first: u32,
    /// The cups the engram had drunk before the first throw sent (they stand on its stack of empties).
    pub drunk_before: u32,
    pub owner_before: Vec<[i32; 3]>,
    pub engram_before: Vec<[i32; 3]>,
    pub owner: Vec<[i32; 3]>,
    pub engram: Vec<[i32; 3]>,
    pub throws: Vec<PongShotStage>,
}

/// One beer pong throw: its launch (mrad, mm/s) and flight to the rim plane, where it came down, the cup it went into
/// or whose rim it touched, where it hopped to off a rim, and the defender's cups after it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct PongShotStage {
    pub engram: bool,
    pub index: u32,
    pub at: i64,
    pub flight_ms: u32,
    pub pitch_mrad: i32,
    pub yaw_mrad: i32,
    pub speed_mms: i32,
    pub x_mm: i32,
    pub y_mm: i32,
    pub landing: String,
    pub cup: Option<[i32; 3]>,
    pub rim: Option<[i32; 3]>,
    pub hop: Option<[i32; 2]>,
    pub rerack: bool,
    pub then: String,
    pub left: Vec<[i32; 3]>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct ArcheryStage {
    pub game: i64,
    pub from: i64,
    pub over: bool,
    pub next_engram: bool,
    pub face_mm: i32,
    pub arrows: Vec<ArrowStage>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct ArrowStage {
    pub engram: bool,
    pub index: u32,
    pub end: u32,
    pub x_mm: i32,
    pub y_mm: i32,
    pub at: i64,
    pub flight_ms: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct VisitStage {
    pub engram: bool,
    pub from: i64,
    pub darts: Vec<DartStage>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct DartStage {
    pub x_mm: i32,
    pub y_mm: i32,
    pub at: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct PoolStage {
    pub width_mm: i32,
    pub height_mm: i32,
    pub balls: Vec<[i32; 3]>,
    pub shot: Option<PoolShotStage>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct PoolShotStage {
    pub engram: bool,
    pub at: i64,
    pub angle_cdeg: i32,
    pub fps: u32,
    pub frames: Vec<Vec<i32>>,
    pub hits: Vec<PoolHitStage>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct PoolHitStage {
    pub t_ms: i32,
    pub hit: String,
    pub speed_mms: i32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct BowlStage {
    pub from: i64,
    pub over: bool,
    pub next_engram: bool,
    pub frame: u32,
    pub ball: u32,
    pub standing: Vec<bool>,
    pub score: BowlScore,
    pub before: Option<BowlScore>,
    pub last: Option<BowlRollStage>,
    pub prev: Option<BowlMark>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct BowlScore {
    pub owner: BowlCardStage,
    pub engram: BowlCardStage,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct BowlCardStage {
    pub frames: Vec<Vec<u32>>,
    pub total: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct BowlRollStage {
    pub engram: bool,
    pub at: i64,
    pub routine_ms: u32,
    pub seconds_ms: u32,
    pub fps: u32,
    pub pins_from_ms: u32,
    pub hit_ms: Option<u32>,
    pub gutter: bool,
    pub before: Vec<bool>,
    pub left: Vec<bool>,
    pub ball: Vec<i32>,
    pub pins: Vec<Vec<i32>>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct BowlMark {
    pub engram: bool,
    pub at: i64,
    pub routine_ms: u32,
    pub pins_from_ms: u32,
    pub ball_frames: u32,
    pub pin_frames: u32,
    pub x_mm: i32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct BookView {
    pub title: String,
    pub genre: Option<String>,
}

impl From<&crate::books::Book> for BookView {
    fn from(b: &crate::books::Book) -> BookView {
        BookView {
            title: b.title.clone(),
            genre: b.genre.clone(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct TvLines {
    pub tr: Vec<String>,
    pub en: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct TvView {
    pub channel: String,
    pub program: String,
    pub lines: TvLines,
}

impl From<&crate::tv::Show> for TvView {
    fn from(s: &crate::tv::Show) -> TvView {
        TvView {
            channel: s.channel.to_string(),
            program: s.program.to_string(),
            lines: TvLines {
                tr: s.lines.tr.clone(),
                en: s.lines.en.clone(),
            },
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct AnimationStop {
    pub actor: String,
    pub animation: String,
    pub at: i64,
    pub cut: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct CopyView {
    pub item_id: String,
    pub owner: Option<String>,
    pub lit: bool,
    pub lock: bool,
    pub active: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ItemState {
    pub kind: String,
    pub copies: Vec<CopyView>,
    pub queue: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ApprovalView {
    pub actor: Option<String>,
    pub job_id: String,
    pub call_id: Option<String>,
    pub tool: String,
    pub state: ApprovalState,
    pub item: Option<String>,
    pub input: Option<String>,
    pub conversation_id: Option<i64>,
    pub robot: Option<String>,
    pub approval_id: Option<String>,
    pub suggestion: Option<String>,
    pub scope: Option<ApprovalScope>,
    pub cwd: Option<String>,
    pub lang: Lang,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum QuestionState {
    Waiting,
    Answered,
    Gone,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct QuestionChoice {
    pub label: String,
    pub description: Option<String>,
    pub preview: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct QuestionItem {
    pub question: String,
    pub header: Option<String>,
    pub options: Vec<QuestionChoice>,
    pub multi_select: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct QuestionView {
    pub question_id: String,
    pub job_id: String,
    pub call_id: Option<String>,
    pub conversation_id: Option<i64>,
    pub state: QuestionState,
    pub questions: Vec<QuestionItem>,
    pub asked_at: i64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct QuestionReply {
    #[serde(default)]
    pub choices: Vec<String>,
    #[serde(default)]
    pub other: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct QuestionAnswer {
    pub answers: Vec<QuestionReply>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ToolImage {
    pub mime: String,
    pub width: Option<i64>,
    pub height: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ActorView {
    pub actor: String,
    pub robot: bool,
    pub job_id: Option<String>,
    pub at: Point,
    pub walking: Option<ActorMove>,
    pub animation: Option<AnimationStart>,
    pub title: Option<String>,
    /// The actor's last stopped play (its start and its stop), so a screen that connects during or after its exit, or
    /// as the next play takes over from it, draws the body where a watching screen does.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub ended: Option<EndedPlay>,
    /// The actor's last walk (unless it is `walking`) and the walks and halts it took over while they were still under
    /// way, oldest first, so a screen that connects replays the same last segments a watching screen drew.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub replanned: Option<Vec<ActorMove>>,
}

/// A play and the stop that ended it, as the screen was sent them.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct EndedPlay {
    pub start: AnimationStart,
    pub stop: AnimationStop,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum DockLight {
    Docked,
    OnDuty,
    Stopped,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum DockMoveKind {
    Fetch,
    Exit,
    Store,
    Settle,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct DockMove {
    pub kind: DockMoveKind,
    pub actor: Option<String>,
    pub start: i64,
    pub duration_ms: i64,
    pub title: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct RobotState {
    pub dock: String,
    pub index: usize,
    pub light: DockLight,
    pub occupied: bool,
    pub robots: Vec<String>,
    pub moves: Vec<DockMove>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum MopLegKind {
    Undock,
    Travel,
    Scan,
    Mop,
    Aside,
    Wait,
    Dock,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct MopLeg {
    pub kind: MopLegKind,
    pub path: Vec<Point>,
    pub start: i64,
    pub duration_ms: i64,
    pub room: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct MopView {
    pub index: usize,
    pub dock: String,
    pub ready_at: i64,
    pub legs: Vec<MopLeg>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, TS)]
pub struct MopsView {
    pub robots: Vec<MopView>,
    pub frozen_at: Option<i64>,
    pub quiet: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum CapsuleColor {
    Blue,
    Green,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct Capsule {
    pub color: CapsuleColor,
    pub from: String,
    pub to: String,
    pub start: i64,
    pub tube: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct NeedView {
    pub need: String,
    pub value: f64,
    pub tr: String,
    pub en: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct NeedsView {
    pub open: bool,
    pub at: i64,
    pub needs: Vec<NeedView>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct ChoreView {
    pub chore: String,
    pub since: i64,
    pub stages: Vec<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub done: Option<u8>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, TS)]
pub struct ChoresView {
    pub chores: Vec<ChoreView>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum LifeStatus {
    Planned,
    Walking,
    Running,
    Done,
    Cancelled,
    Cut,
}

impl LifeStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            LifeStatus::Planned => "planned",
            LifeStatus::Walking => "walking",
            LifeStatus::Running => "running",
            LifeStatus::Done => "done",
            LifeStatus::Cancelled => "cancelled",
            LifeStatus::Cut => "cut",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ActivityView {
    pub activity_id: i64,
    pub activity: String,
    pub variant: Option<String>,
    pub leisure: bool,
    pub animation: String,
    pub status: LifeStatus,
    pub item: Option<String>,
    pub stops: Vec<Point>,
    pub forced: bool,
    pub engine: bool,
    pub source: String,
    pub started_at: Option<i64>,
    pub ends_at: Option<i64>,
    pub gained: Option<f64>,
    pub at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub dressing: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub restyle: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct Snapshot {
    pub world: WorldView,
    pub connection: ConnectionView,
    pub jobs: Vec<JobView>,
    pub actors: Vec<ActorView>,
    pub items: Vec<ItemState>,
    pub approvals: Vec<ApprovalView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub questions: Option<Vec<QuestionView>>,
    pub docks: Vec<RobotState>,
    pub needs: Option<NeedsView>,
    pub activity: Option<Box<ActivityView>>,
    pub chat: ChatState,
    pub limits: Limits,
    pub calendar: CalendarView,
    pub chores: ChoresView,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub greenhouse: Option<GreenhouseView>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub hobby: Option<HobbyView>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub mops: Option<MopsView>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub drones: Option<DronesView>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub plaj: Option<PlajView>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub camp: Option<CampView>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct WorkView {
    pub display: String,
    pub slot: u8,
    pub hobby: String,
    pub work: String,
    pub colour: String,
    pub made_at: i64,
}

/// The camp's fire (server ms): when the engram lit it, when it starts to die down after the engram left the camp
/// and when it is out. None while it has never been lit or once it is out.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CampView {
    pub lit_at: Option<i64>,
    pub dim_at: Option<i64>,
    pub out_at: Option<i64>,
}

/// The beach's lasting state: the sandcastle on the sand, while it stands.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PlajView {
    pub castle: Option<CastleView>,
}

/// A built sandcastle: the place it stands on, when its build ended, until when it stands (two hours later; after
/// that the screen drops it the next time its place is out of view), how long the build's play ran, and how long of
/// that was spent building past the move's enter at the act's walking speed, so the screen shows the castle as far
/// as it was built.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CastleView {
    pub item: String,
    pub built_at: i64,
    pub until: i64,
    pub ran_ms: i64,
    pub loop_ms: i64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct HobbyView {
    pub works: Vec<WorkView>,
    pub making: Option<WorkView>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PlantView {
    pub id: String,
    pub stage: u8,
    pub watered_at: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum DroneMission {
    Mist,
    Check,
    Inspect,
    Greet,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum DroneWorkKind {
    Mist,
    Scan,
    Hologram,
    Wave,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct DroneWork {
    pub kind: DroneWorkKind,
    pub start: i64,
    pub end: i64,
    pub aim: [f64; 3],
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct DroneFlight {
    pub mission: DroneMission,
    pub room: String,
    pub target: String,
    pub points: Vec<[f64; 3]>,
    pub times: Vec<i64>,
    pub works: Vec<DroneWork>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct DroneView {
    pub dock: usize,
    pub docked_at: i64,
    pub flight: Option<DroneFlight>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct DronesView {
    pub drones: Vec<DroneView>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct GreenhouseView {
    pub plants: Vec<PlantView>,
    pub vase: Vec<String>,
    pub basket: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Season {
    Winter,
    Spring,
    Summer,
    Autumn,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum DayPart {
    Morning,
    Noon,
    Evening,
    Night,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, TS)]
pub struct SeasonMix {
    pub winter: f64,
    pub spring: f64,
    pub summer: f64,
    pub autumn: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct CalendarView {
    pub date: String,
    pub time: String,
    pub weekday: u8,
    pub zone: String,
    pub offset_minutes: i32,
    pub season: Season,
    pub part: DayPart,
    pub mix: SeasonMix,
    pub daylight: f64,
    pub dusk: f64,
    pub day_fraction: f64,
    pub station: StationView,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum BatteryState {
    Charging,
    Discharging,
    Full,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, TS)]
pub struct StationView {
    pub water: f64,
    pub oxygen: f64,
    pub battery: f64,
    pub solar_kw: f64,
    pub draw_kw: f64,
    pub state: BatteryState,
    pub water_normal: f64,
    pub oxygen_normal: f64,
    pub battery_normal: f64,
    pub solar_normal_kw: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, TS)]
pub struct Limits {
    pub attachments_max: usize,
    pub attachments_total_bytes: usize,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ConversationView {
    pub conversation_id: i64,
    pub title: String,
    pub self_started: bool,
    pub created_at: i64,
    pub updated_at: i64,
    pub preview: Option<PreviewView>,
    pub unread: bool,
    pub engram: bool,
    pub speaker: Option<String>,
    pub speaker_source: Option<SpeakerSource>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum SpeakerSource {
    Person,
    Agent,
}

impl SpeakerSource {
    pub fn as_str(self) -> &'static str {
        match self {
            SpeakerSource::Person => "person",
            SpeakerSource::Agent => "agent",
        }
    }

    pub fn parse(raw: &str) -> Option<SpeakerSource> {
        match raw {
            "person" => Some(SpeakerSource::Person),
            "agent" => Some(SpeakerSource::Agent),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct SpeakerPatch {
    pub speaker: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct PreviewView {
    pub role: Role,
    pub text: String,
    pub status: MessageStatus,
    pub files: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
pub struct UsageView {
    pub prompt: i64,
    pub completion: i64,
    pub total: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct AttachmentView {
    pub attachment_id: i64,
    pub name: String,
    pub mime: String,
    pub size: i64,
    #[serde(default)]
    pub chars: Option<i64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum FileKind {
    Image,
    Audio,
    Document,
}

impl FileKind {
    pub fn as_str(self) -> &'static str {
        match self {
            FileKind::Image => "image",
            FileKind::Audio => "audio",
            FileKind::Document => "document",
        }
    }

    pub fn parse(text: &str) -> FileKind {
        match text {
            "image" => FileKind::Image,
            "audio" => FileKind::Audio,
            _ => FileKind::Document,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct FileView {
    pub file_id: String,
    pub url: String,
    pub kind: FileKind,
    pub name: String,
    pub mime: String,
    pub size: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct MessageError {
    pub error: Text,
    pub detail: Option<String>,
    pub retry: bool,
    pub next_try_at: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct MessageView {
    pub message_id: i64,
    pub conversation_id: i64,
    pub seq: i64,
    pub role: Role,
    pub text: String,
    pub status: MessageStatus,
    pub created_at: i64,
    pub attachments: Vec<AttachmentView>,
    pub files: Vec<FileView>,
    pub error: Option<MessageError>,
    pub job_id: Option<String>,
    pub origin: Option<String>,
    pub usage: Option<UsageView>,
    pub took_ms: Option<i64>,
    pub origin_title: Option<String>,
    pub collective: Option<Box<CollectiveView>>,
    pub robots: Option<RobotsView>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct RobotsView {
    pub quiet: bool,
    pub items: Vec<RobotItemView>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct RobotItemView {
    pub title: String,
    pub status: Option<String>,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct Answering {
    pub conversation_id: i64,
    pub message_id: i64,
    pub stopping: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, TS)]
pub struct ChatState {
    pub answering: Option<Answering>,
    pub queued: Vec<MessageView>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ConversationGone {
    pub conversation_id: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct MessagesRemoved {
    pub conversation_id: i64,
    pub from_seq: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct Refusal {
    pub error: Text,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub nonce: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct SentView {
    pub nonce: String,
    pub conversation_id: i64,
    pub message_id: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ChatDelta {
    pub message_id: i64,
    pub conversation_id: i64,
    pub text: String,
    pub at: usize,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerEvent {
    Snapshot(Box<Snapshot>),
    Connection(ConnectionView),
    WorldState(WorldView),
    Conversation(ConversationView),
    Message(MessageView),
    ChatDelta(ChatDelta),
    ActorMove(ActorMove),
    ActorTeleport(ActorTeleport),
    AnimationStart(Box<AnimationStart>),
    AnimationStop(AnimationStop),
    ItemState(ItemState),
    Approval(ApprovalView),
    Question(QuestionView),
    ChatState(ChatState),
    ConversationGone(ConversationGone),
    MessagesRemoved(MessagesRemoved),
    Refused(Refusal),
    Needs(NeedsView),
    ActivityState(ActivityView),
    RobotState(RobotState),
    Capsule(Capsule),
    Step(ActivityRecord),
    Progress(crate::progress::ProgressView),
    Collective(CollectiveChanged),
    Calendar(CalendarView),
    Station(StationView),
    Game(Box<crate::minigames::GamePane>),
    Greenhouse(GreenhouseView),
    Drones(DronesView),
    Hobby(HobbyView),
    Plaj(PlajView),
    Sent(SentView),
    Chores(ChoresView),
    Mops(MopsView),
    Camp(CampView),
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ServerEnvelope {
    pub seq: u64,
    pub server_time: i64,
    pub event: ServerEvent,
}

#[derive(Clone, Debug, PartialEq, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ScreenMessage {
    Visibility {
        visible: bool,
    },
    Send {
        text: String,
        #[serde(default)]
        #[ts(optional)]
        conversation_id: Option<i64>,
        #[serde(default)]
        #[ts(optional)]
        attachments: Option<Vec<i64>>,
        #[serde(default)]
        #[ts(optional)]
        nonce: Option<String>,
    },
    SendNow {
        text: String,
        #[serde(default)]
        #[ts(optional)]
        conversation_id: Option<i64>,
        #[serde(default)]
        #[ts(optional)]
        attachments: Option<Vec<i64>>,
        #[serde(default)]
        #[ts(optional)]
        nonce: Option<String>,
    },
    Stop {
        #[serde(default)]
        #[ts(optional)]
        conversation_id: Option<i64>,
    },
    ConversationOpen {
        conversation_id: i64,
    },
    Read {
        conversation_id: i64,
    },
    ImageFailed {
        attachment_id: i64,
        status: Option<u16>,
        stalled: bool,
    },
    Snapshot,
    // The person's own body in the world (DUNYAYA-GIRIS.md): where it stands on the floor, its heading (radians,
    // the rig's), and later the item it is at and what it does there. Sent on entering, on moving, and as a
    // heartbeat; the server keeps it in memory only.
    Presence {
        x: f64,
        y: f64,
        yaw: f64,
        #[serde(default)]
        #[ts(optional)]
        item: Option<String>,
        #[serde(default)]
        #[ts(optional)]
        activity: Option<String>,
    },
    // The person left the world ("Çık").
    PresenceGone,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct LoginRequest {
    pub connection_id: i64,
    pub api_key: String,
    #[serde(default)]
    #[ts(optional)]
    pub time_zone: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct LoginAnswer {
    pub world_id: i64,
    pub connection_id: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct ConnectionChoice {
    pub connection_id: i64,
    pub name: String,
    pub engram: Option<EngramView>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct NeedSetting {
    pub need: String,
    pub minutes: u64,
    pub value: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct NeedMinutes {
    pub need: String,
    pub minutes: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct LifeLimits {
    pub minutes_min: u64,
    pub minutes_max: u64,
    pub forced_below_max: u64,
    pub gap_min: u64,
    pub gap_max: u64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Gender {
    Male,
    Female,
    #[default]
    Other,
}

impl Gender {
    pub fn parse(text: &str) -> Option<Gender> {
        match text.trim() {
            "male" => Some(Gender::Male),
            "female" => Some(Gender::Female),
            "other" => Some(Gender::Other),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Gender::Male => "male",
            Gender::Female => "female",
            Gender::Other => "other",
        }
    }

    pub fn physique(self) -> Physique {
        match self {
            Gender::Female => Physique::Female,
            Gender::Male | Gender::Other => Physique::Male,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Physique {
    Male,
    Female,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum WakeUnit {
    #[default]
    Minute,
    Hour,
    Day,
    Week,
    Month,
}

impl WakeUnit {
    pub const ALL: [WakeUnit; 5] = [WakeUnit::Minute, WakeUnit::Hour, WakeUnit::Day, WakeUnit::Week, WakeUnit::Month];

    pub fn as_str(self) -> &'static str {
        match self {
            WakeUnit::Minute => "minute",
            WakeUnit::Hour => "hour",
            WakeUnit::Day => "day",
            WakeUnit::Week => "week",
            WakeUnit::Month => "month",
        }
    }

    pub fn parse(text: &str) -> Option<WakeUnit> {
        let text = text.trim().to_lowercase();
        WakeUnit::ALL.into_iter().find(|u| u.as_str() == text.trim_end_matches('s'))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct WakeSettings {
    pub enabled: bool,
    pub every: u32,
    pub unit: WakeUnit,
    pub quiet_from: u32,
    pub quiet_to: u32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct WakePatch {
    #[serde(default)]
    #[ts(optional)]
    pub enabled: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub every: Option<u32>,
    #[serde(default)]
    #[ts(optional)]
    pub unit: Option<WakeUnit>,
    #[serde(default)]
    #[ts(optional)]
    pub quiet_from: Option<u32>,
    #[serde(default)]
    #[ts(optional)]
    pub quiet_to: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct ContinuityLimits {
    pub summary_every_min: u32,
    pub summary_every_max: u32,
    pub context_tokens_min: u32,
    pub context_tokens_max: u32,
    pub wake_every_max: u32,
    pub hour_max: u32,
    pub compaction_percent: u32,
    pub compact_percent: u32,
    pub summary_idle_minutes: u32,
    pub wake_recent_days: u32,
}

fn nullable<'de, D, T>(d: D) -> Result<Option<Option<T>>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(d).map(Some)
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct PersonSettings {
    pub show_app_chats: bool,
    pub walk_mode: WalkMode,
    pub walk_speed: f64,
    pub copies: u8,
    pub needs: Vec<NeedSetting>,
    pub needs_open: bool,
    pub forced_below: u64,
    pub leisure: bool,
    pub leisure_gap_min: u64,
    pub leisure_gap_max: u64,
    pub life_limits: LifeLimits,
    pub wake: WakeSettings,
    pub summary_every: u32,
    pub context_tokens: u32,
    pub continuity_limits: ContinuityLimits,
    pub gender: Gender,
    pub body: Option<Physique>,
    pub shown_body: Physique,
    #[ts(optional)]
    pub time_zone: Option<String>,
    #[ts(optional)]
    pub database_bytes: Option<i64>,
    #[ts(optional)]
    pub key_person: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub looks: Option<crate::wardrobe::BodyLooks>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct SettingsPatch {
    #[serde(default)]
    #[ts(optional)]
    pub show_app_chats: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub walk_mode: Option<WalkMode>,
    #[serde(default)]
    #[ts(optional)]
    pub walk_speed: Option<f64>,
    #[serde(default)]
    #[ts(optional)]
    pub copies: Option<u8>,
    #[serde(default)]
    #[ts(optional)]
    pub need_minutes: Option<Vec<NeedMinutes>>,
    #[serde(default)]
    #[ts(optional)]
    pub forced_below: Option<u64>,
    #[serde(default)]
    #[ts(optional)]
    pub leisure: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub leisure_gap_min: Option<u64>,
    #[serde(default)]
    #[ts(optional)]
    pub leisure_gap_max: Option<u64>,
    #[serde(default)]
    #[ts(optional)]
    pub wake: Option<WakePatch>,
    #[serde(default)]
    #[ts(optional)]
    pub summary_every: Option<u32>,
    #[serde(default)]
    #[ts(optional)]
    pub context_tokens: Option<u32>,
    #[serde(default, deserialize_with = "nullable")]
    #[ts(optional = nullable, as = "Option<Physique>")]
    pub body: Option<Option<Physique>>,
    #[serde(default)]
    #[ts(optional)]
    pub time_zone: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ActivityRecord {
    pub id: i64,
    pub kind: String,
    pub name: String,
    pub item: Option<String>,
    pub actor: String,
    pub source: String,
    pub status: String,
    pub forced: bool,
    pub job_id: Option<String>,
    pub started_at: i64,
    pub ended_at: Option<i64>,
    pub input: String,
    pub result: Option<String>,
    pub shortened: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub summary: Option<StepSummary>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub images: Option<Vec<ToolImage>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub robot_title: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, TS)]
pub struct StepSummary {
    pub count: Option<u32>,
    pub exit_code: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ActivityPage {
    pub total: i64,
    pub offset: i64,
    pub next_offset: Option<i64>,
    pub hidden_idle: i64,
    pub records: Vec<ActivityRecord>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct ActivityQuery {
    #[serde(default)]
    #[ts(optional)]
    pub id: Option<i64>,
    #[serde(default)]
    #[ts(optional)]
    pub query: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub from: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub to: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub kind: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub names: Option<Vec<String>>,
    #[serde(default)]
    #[ts(optional)]
    pub items: Option<Vec<String>>,
    #[serde(default)]
    #[ts(optional)]
    pub actor: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub source: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub status: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub forced: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub job: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub sort: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub offset: Option<i64>,
    #[serde(default)]
    #[ts(optional)]
    pub limit: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct Deleted {
    pub deleted: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ErrorAnswer {
    pub error: Text,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Sort {
    #[default]
    Newest,
    Oldest,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct ConversationQuery {
    #[serde(default)]
    #[ts(optional)]
    pub query: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub sort: Option<Sort>,
    #[serde(default)]
    #[ts(optional)]
    pub offset: Option<usize>,
    #[serde(default)]
    #[ts(optional)]
    pub limit: Option<usize>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ConversationPage {
    pub conversations: Vec<ConversationView>,
    pub total: i64,
    pub next_offset: Option<i64>,
    pub unread: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct MessagePage {
    pub messages: Vec<MessageView>,
    pub total: i64,
    pub next_offset: Option<i64>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct ConversationPatch {
    pub title: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct NewConversation {
    #[serde(default)]
    #[ts(optional)]
    pub title: Option<String>,
}

pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let config = ts_rs::Config::new().with_out_dir(dir).with_large_int("number");
    ServerEnvelope::export_all(&config).map_err(|e| e.to_string())?;
    ScreenMessage::export_all(&config).map_err(|e| e.to_string())?;
    LoginRequest::export_all(&config).map_err(|e| e.to_string())?;
    LoginAnswer::export_all(&config).map_err(|e| e.to_string())?;
    ConnectionChoice::export_all(&config).map_err(|e| e.to_string())?;
    PersonSettings::export_all(&config).map_err(|e| e.to_string())?;
    SettingsPatch::export_all(&config).map_err(|e| e.to_string())?;
    ErrorAnswer::export_all(&config).map_err(|e| e.to_string())?;
    ConversationQuery::export_all(&config).map_err(|e| e.to_string())?;
    ConversationPage::export_all(&config).map_err(|e| e.to_string())?;
    MessagePage::export_all(&config).map_err(|e| e.to_string())?;
    ConversationPatch::export_all(&config).map_err(|e| e.to_string())?;
    NewConversation::export_all(&config).map_err(|e| e.to_string())?;
    SpeakerPatch::export_all(&config).map_err(|e| e.to_string())?;
    AttachmentView::export_all(&config).map_err(|e| e.to_string())?;
    ActivityPage::export_all(&config).map_err(|e| e.to_string())?;
    ActivityQuery::export_all(&config).map_err(|e| e.to_string())?;
    Deleted::export_all(&config).map_err(|e| e.to_string())?;
    QuestionAnswer::export_all(&config).map_err(|e| e.to_string())?;
    crate::setup::export(&config)?;
    crate::prefs::export(&config)?;
    crate::crew::export(&config)?;
    crate::speech::export(&config)?;
    crate::diagnostics::export(&config)?;
    crate::karaoke::export(&config)?;
    crate::wardrobe::export(&config, dir)?;
    crate::rules::bar::export(dir)?;
    crate::rules::meals::export(dir)?;
    crate::rules::cooking::export(dir)?;
    crate::rules::pong::export(dir)?;
    crate::rules::beverages::export(dir)?;
    crate::minigames::export(&config)?;
    crate::rules::greenhouse::export(dir)?;
    crate::rules::hobby::export(dir)?;
    crate::rules::snacks::export(dir)?;
    crate::life::export(dir)?;
    crate::places::export(dir)?;
    crate::body::drones::export(dir)?;
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().to_str().and_then(|n| n.strip_suffix(".ts")).map(str::to_string))
        .filter(|n| n != "index")
        .collect();
    names.sort();
    let index: String = names.iter().map(|n| format!("export type {{ {n} }} from \"./{n}\";\n")).collect();
    std::fs::write(dir.join("index.ts"), index).map_err(|e| e.to_string())
}
