use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::text::Text;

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
        }
    }

    pub fn parse(text: &str) -> Option<JobKind> {
        [
            JobKind::Chat,
            JobKind::RobotReport,
            JobKind::AppChat,
            JobKind::Trigger,
            JobKind::Wake,
            JobKind::Helper,
            JobKind::Summary,
            JobKind::BlackshardWake,
        ]
        .into_iter()
        .find(|k| k.as_str() == text)
    }

    pub fn world_kind(text: &str) -> Option<JobKind> {
        JobKind::parse(text).filter(|k| matches!(k, JobKind::Chat | JobKind::Wake | JobKind::Summary | JobKind::RobotReport))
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
pub enum Role {
    Person,
    Agent,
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
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ConnectionView {
    pub connection_id: i64,
    pub name: String,
    pub alive: bool,
    pub hooks: HookState,
    pub warning: Option<Text>,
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

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ActorMove {
    pub actor: String,
    pub path: Vec<Point>,
    pub start: i64,
    pub duration_ms: i64,
    pub teleport: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ActorTeleport {
    pub actor: String,
    pub from: Point,
    pub at: Point,
    pub start: i64,
    pub duration_ms: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct AnimationStart {
    pub actor: String,
    pub animation: String,
    pub item: Option<String>,
    pub start: i64,
    pub first_cycle_ms: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct AnimationStop {
    pub actor: String,
    pub animation: String,
    pub at: i64,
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
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ActorView {
    pub actor: String,
    pub robot: bool,
    pub job_id: Option<String>,
    pub at: Point,
    pub walking: Option<ActorMove>,
    pub animation: Option<AnimationStart>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct Snapshot {
    pub world: WorldView,
    pub connection: ConnectionView,
    pub jobs: Vec<JobView>,
    pub actors: Vec<ActorView>,
    pub items: Vec<ItemState>,
    pub approvals: Vec<ApprovalView>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ConversationView {
    pub conversation_id: i64,
    pub title: String,
    pub self_started: bool,
    pub updated_at: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct MessageView {
    pub message_id: i64,
    pub conversation_id: i64,
    pub role: Role,
    pub text: String,
    pub status: MessageStatus,
    pub created_at: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ChatDelta {
    pub message_id: i64,
    pub conversation_id: i64,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerEvent {
    Snapshot(Snapshot),
    Connection(ConnectionView),
    WorldState(WorldView),
    Conversation(ConversationView),
    Message(MessageView),
    ChatDelta(ChatDelta),
    ActorMove(ActorMove),
    ActorTeleport(ActorTeleport),
    AnimationStart(AnimationStart),
    AnimationStop(AnimationStop),
    ItemState(ItemState),
    Approval(ApprovalView),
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
    },
    SendNow {
        text: String,
        #[serde(default)]
        #[ts(optional)]
        conversation_id: Option<i64>,
    },
    Stop {
        #[serde(default)]
        #[ts(optional)]
        conversation_id: Option<i64>,
    },
    ConversationOpen {
        conversation_id: i64,
    },
    Snapshot,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct LoginRequest {
    pub connection_id: i64,
    pub api_key: String,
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
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct PersonSettings {
    pub show_app_chats: bool,
    pub walk_mode: WalkMode,
    pub walk_speed: f64,
    pub copies: u8,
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
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ErrorAnswer {
    pub error: Text,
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
