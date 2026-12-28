import type { RoomRefusal } from "./talk";
import type { ArtifactFocus } from "./artifacts";
import { blobBytes, call, subscribe, upload } from "./core";

export type ChatProvider = "claude" | "codex" | "grok" | "api";

export interface TalkPart {
  messageId: string;
  index: number;
  total: number;
  path: string;
  durationMs: number;
  emotion: string;
}

export interface TalkStage {
  messageId: string;
  index: number;
  total: number;
  stage: "voice" | "face";
  chars: number;
  audioMs: number | null;
}

export interface ChatTalk {
  parts: TalkPart[];
  audioPath: string | null;
}

export interface ChatSettings {
  provider: ChatProvider;
  model: string;
  codexModel: string;
  grokModel: string;
  apiModel: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  contextTokens: number;
  maxTurns: number;
  queryCount: number;
  retrievalSize: number;
  association: boolean;
  associationSize: number;
  autoSpeak: boolean;
  talkingFace: boolean | null;
  summaryEvery: number;
  specter: string;
}

export interface ClaudeStatus {
  installed: boolean;
  path: string | null;
  version: string | null;
  loggedIn: boolean;
  authMethod: string | null;
  account?: string | null;
  usage?: GrokUsage | null;
  error: string | null;
}

export interface GrokUsage {
  plan: string;
  period: string | null;
  usedPercent: number | null;
  resetsAt: string | null;
  extra: string | null;
  extraUsedCents: number | null;
  extraLimitCents: number | null;
}

export interface GrokModel {
  id: string;
  name: string;
  default: boolean;
  included: boolean;
}

export type SubscriptionStatus = ClaudeStatus;

export interface CodexModel {
  id: string;
  name: string;
  description: string | null;
  defaultEffort: string | null;
  efforts: string[];
  contextWindow: number | null;
}

export interface ApiProviderInfo {
  kind: string;
  label: string;
  auth: "key" | "url" | "urlkey";
  keyUrl: string | null;
  defaultUrl: string | null;
  example: string;
  local: boolean;
}

export interface ApiConnection {
  kind: string;
  label: string;
  baseUrl: string | null;
  hasKey: boolean;
  keyHint: string | null;
  local: boolean;
  createdAt: number;
}

export interface ApiModel {
  id: string;
  name: string;
  provider: string;
  contextLength: number | null;
  vision: boolean;
  tools: boolean;
  efforts: string[];
  defaultEffort: string | null;
}

export interface GatewayStatus {
  installed: boolean;
  downloading: boolean;
  downloaded: number;
  total: number;
  running: boolean;
  error: string | null;
  version: string;
}

export interface ChatSessionPage {
  items: ChatSession[];
  total: number;
  nextOffset: number | null;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  preview: string | null;
  speaker: string | null;
  speakerSource: "user" | "agent" | null;
  proactive: boolean;
  connection: boolean;
  unread: boolean;
  thread: "h2a" | "in" | null;
  peer: string | null;
  room?: SessionRoom | null;
}

export interface SessionRoom {
  id: string;
  side: "out" | "in";
  caller?: string;
  people: string[];
}

export type AgentMemoryKind = "summary" | "note" | "document" | "image" | "audio" | "video" | "package" | "file";
export type HearingState = "pending" | "ready" | "failed";

export interface AgentMemoryRecord {
  id: string;
  kind: AgentMemoryKind;
  sessionId: string | null;
  speaker: string | null;
  source: string;
  title: string | null;
  content: string;
  mime: string | null;
  byteSize: number;
  chars: number;
  messageCount: number;
  startedAt: number | null;
  lastMessageAt: number | null;
  createdAt: number;
  updatedAt: number;
  heard?: HearingState | null;
  durationMs?: number | null;
}

export interface RewindPreview {
  files: string[];
  messages: number;
}

export type RewindMode = "both" | "chat" | "files";

export interface Rewound {
  text: string;
  restored: string[];
}

export interface AgentMemoryStats {
  summaries: number;
  notes: number;
  documents: number;
  images: number;
  artifacts: number;
  people: number;
  latest: AgentMemoryRecord | null;
}

export interface ChatAttachmentRef {
  id: string;
  kind: "image" | "document" | "video" | "audio" | "package" | "file";
  name: string;
  chars: number | null;
  truncated: boolean;
  path: string;
  bytes?: number;
  missing?: boolean;
}

export interface ChatAttachment extends ChatAttachmentRef {
  mime: string;
  bytes: number;
}

export interface ChatTextBlock {
  type: "text";
  text: string;
}

export interface ChatToolBlock {
  type: "tool";
  id: string;
  name: string;
  input: unknown;
  status: "running" | "done" | "error";
  result?: string;
}

export interface ChatNoteBlock {
  type: "note";
  text: string;
}

export type ChatBlock = ChatTextBlock | ChatNoteBlock | ChatToolBlock;

export interface ChatUsage {
  inputTokens: number;
  outputTokens: number;
  turns: number;
  durationMs: number;
}

export interface RoomOriginLine {
  from: string;
  name: string;
  to: string[];
  text: string;
  files: { id: string; name: string }[];
  delivered: boolean;
  at: number;
}

export interface RoomOrigin {
  id: string;
  me: string;
  people: { id: string; name: string; specters: string[] }[];
  to: string[];
  said: RoomOriginLine[];
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  seq: number;
  role: "user" | "assistant";
  content: { text?: string; attachments?: ChatAttachmentRef[]; blocks?: ChatBlock[]; artifact?: { id: string; title: string; version: number; selection: string }; origin?: { kind: "trigger"; id: string; name: string; trigger: string; event: string | null } | { kind: "proactive" } | { kind: "helpers"; runId: string; titles: string[] } | { kind: "collective"; from: string; name: string; message: string; specters: string[]; room?: RoomOrigin; offer?: { id: string; price_micro: number; deadline_at: number | null; delivery_hours: number | null } } | { kind: "collective_reply"; peer: string; name: string; conversation: string; message: string; specters?: string[]; reply?: string; room?: string; outside?: boolean; pane?: "contact" | "room"; offer?: { offer_id: string; state: string; spec: string | null; price_credits: number; delivery_hours: number; valid_until: string; deadline: string | null }; delivers?: string } | { kind: "collective_dropped"; peer: string; name: string; reason: string; conversation?: string; room?: string } | { kind: "collective_offer"; peer: string; name: string; conversation: string; offer: string; state: string; cause?: string | null } | { kind: "collective_notice"; peer: string; message: string }; offer?: string; delivers?: string; room?: { id: string; to: string[]; refused?: RoomRefusal[] }; silent?: boolean; retry?: { attempt: number; of: number; seconds: number }; issue?: "connection" | "model" | "limit"; limitUntil?: number };
  status: "done" | "streaming" | "stopped" | "error";
  error: string | null;
  model: string | null;
  usage: ChatUsage | null;
  audioFile: string | null;
  specter: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ChatSendResult {
  session: ChatSession;
  user: ChatMessage;
  assistant: ChatMessage;
}

export interface ChatOverview {
  sessions: number;
  messages: number;
  latest: ChatSession | null;
}

export const chatApi = {
  chatSettings: () => call<ChatSettings>("chat_settings_get"),
  saveChatSettings: (settings: ChatSettings) => call<ChatSettings>("chat_settings_set", { settings }),

  claudeStatus: () => call<ClaudeStatus>("claude_status"),
  claudeInstall: () => call<ClaudeStatus>("claude_install"),
  claudeLogin: () => call<string | null>("claude_login"),
  claudeLoginCancel: () => call<void>("claude_login_cancel"),
  claudeLogout: () => call<ClaudeStatus>("claude_logout"),
  codexStatus: () => call<SubscriptionStatus>("codex_status"),
  codexInstall: () => call<SubscriptionStatus>("codex_install"),
  codexLogin: () => call<string | null>("codex_login"),
  codexLoginCancel: () => call<void>("codex_login_cancel"),
  codexLogout: () => call<SubscriptionStatus>("codex_logout"),
  codexModels: () => call<CodexModel[]>("codex_models"),
  grokStatus: () => call<SubscriptionStatus>("grok_status"),
  grokInstall: () => call<SubscriptionStatus>("grok_install"),
  grokLogin: () => call<string | null>("grok_login"),
  grokLoginCancel: () => call<void>("grok_login_cancel"),
  grokLogout: () => call<SubscriptionStatus>("grok_logout"),
  grokModels: () => call<GrokModel[]>("grok_models"),

  apiProviders: () => call<ApiProviderInfo[]>("api_providers"),
  apiConnections: () => call<ApiConnection[]>("api_connections"),
  apiConnectionSave: (kind: string, key: string | null, baseUrl: string | null) => call<ApiConnection[]>("api_connection_save", { kind, key, baseUrl }),
  apiConnectionClearKey: (kind: string) => call<ApiConnection[]>("api_connection_clear_key", { kind }),
  apiConnectionDelete: (kind: string) => call<ApiConnection[]>("api_connection_delete", { kind }),
  apiModels: (refresh: boolean) => call<ApiModel[]>("api_models", { refresh }),
  apiGatewayStatus: () => call<GatewayStatus>("api_gateway_status"),

  chatSessions: () => call<ChatSession[]>("chat_list_sessions"),
  chatSessionsPage: (query: string | null, offset: number, limit: number, tab: "own" | "out" | "in" = "own") => call<ChatSessionPage>("chat_sessions_page", { query, offset, limit, tab }),
  chatGetSession: (sessionId: string) => call<ChatSession | null>("chat_get_session", { sessionId }),
  chatMarkRead: (sessionId: string) => call<number>("chat_mark_read", { sessionId }),
  chatUnreadCount: () => call<number>("chat_unread_count"),
  chatUnreadOutgoing: () => call<number>("chat_unread_outgoing"),
  chatEmptySession: () => call<ChatSession | null>("chat_empty_session"),
  chatRunning: () => call<string[]>("chat_running"),
  createChatSession: () => call<ChatSession>("chat_create_session"),
  renameChatSession: (sessionId: string, title: string) => call<void>("chat_rename_session", { sessionId, title }),
  deleteChatSession: (sessionId: string) => call<void>("chat_delete_session", { sessionId }),
  setChatSpeaker: (sessionId: string, speaker: string | null) => call<ChatSession>("chat_set_speaker", { sessionId, speaker }),
  discardChatAttachment: (sessionId: string, attachmentId: string) => call<void>("chat_discard_attachment", { sessionId, attachmentId }),
  agentMemoryStats: () => call<AgentMemoryStats>("agent_memory_stats"),
  onAgentMemoryChanged: (handler: () => void) => subscribe<null>("agent://changed", () => handler()),
  chatMessages: (sessionId: string) => call<ChatMessage[]>("chat_messages", { sessionId }),
  chatAttach: (sessionId: string, file: File) =>
    upload<ChatAttachment>("chat_attach", () => blobBytes(file), {
      headers: { "x-session": sessionId, "x-file-name": encodeURIComponent(file.name), "x-mime": encodeURIComponent(file.type || "application/octet-stream") },
      preview: { sessionId, name: file.name, mime: file.type, size: file.size },
    }),
  chatSend: (sessionId: string, text: string, attachments: string[], artifact?: ArtifactFocus) => call<ChatSendResult>("chat_send", { sessionId, text, attachments, artifact: artifact ?? null }),
  chatRetry: (messageId: string, restoreFiles = true) => call<ChatMessage>("chat_retry", { messageId, restoreFiles }),
  chatRewindPreview: (messageId: string) => call<RewindPreview>("chat_rewind_preview", { messageId }),
  chatRewind: (messageId: string, mode: RewindMode) => call<Rewound>("chat_rewind", { messageId, mode }),
  chatStop: (sessionId: string) => call<void>("chat_stop", { sessionId }),
  chatSpeak: (messageId: string) => call<{ path: string; durationMs: number }>("chat_speak", { messageId }),
  chatTalk: (messageId: string) => call<ChatTalk>("chat_talk", { messageId }),
  cancelChatTalk: () => call<void>("cancel_chat_talk"),
  chatTalkWarm: () => call<void>("chat_talk_warm"),
  onChatTalkPart: (handler: (p: TalkPart) => void) => subscribe<TalkPart>("chat://talk-part", handler),
  onChatTalkStage: (handler: (s: TalkStage) => void) => subscribe<TalkStage>("chat://talk-stage", handler),
  chatOverview: () => call<ChatOverview>("chat_overview"),
  onChatSession: (handler: (s: ChatSession) => void) => subscribe<ChatSession>("chat://session", handler),
  onChatSessions: (handler: () => void) => subscribe<null>("chat://sessions", () => handler()),
  onChatSettings: (handler: () => void) => subscribe<null>("chat://settings", () => handler()),
  onChatMessage: (handler: (m: ChatMessage) => void) => subscribe<ChatMessage>("chat://message", handler),
};
