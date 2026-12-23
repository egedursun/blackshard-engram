import { call, subscribe } from "./core";

export type TaskStatus = "open" | "in_progress" | "done" | "cancelled";

export interface TaskNote {
  seq: number;
  text: string;
  createdAt: number;
}

export interface AgentTask {
  id: string;
  title: string;
  details: string;
  status: TaskStatus;
  due: string | null;
  sessionId: string | null;
  speaker: string | null;
  source: string;
  createdAt: number;
  updatedAt: number;
  notes: TaskNote[];
}

export interface CronPreview {
  next: number[];
  error: string | null;
}

export type TriggerKind = "at" | "cron" | "webhook" | "folder" | "watch";

export interface AgentTrigger {
  id: string;
  name: string;
  kind: TriggerKind;
  spec: { at?: string; cron?: string; folder?: string; command?: string; url?: string };
  prompt: string;
  enabled: boolean;
  sessionId: string | null;
  speaker: string | null;
  nextRunAt: number | null;
  lastRunAt: number | null;
  lastStatus: "running" | "done" | "error" | "skipped" | "ended" | null;
  lastError: string | null;
  runs: number;
  createdAt: number;
  updatedAt: number;
  url: string | null;
}

export interface TriggerInput {
  name: string;
  kind: TriggerKind;
  prompt: string;
  at?: string | null;
  cron?: string | null;
  folder?: string | null;
  command?: string | null;
  url?: string | null;
}

export interface AutomationStats {
  openTasks: number;
  activeTriggers: number;
  nextRunAt: number | null;
  proactive: boolean;
  reached: number;
}

export interface QuestionChoice {
  label: string;
  description: string | null;
  preview: string | null;
}

export interface QuestionItem {
  question: string;
  header: string | null;
  options: QuestionChoice[];
  multiSelect: boolean;
}

export interface ChatQuestion {
  id: string;
  sessionId: string;
  questions: QuestionItem[];
  createdAt: number;
  status: "pending" | "answered" | "cancelled";
}

export interface QuestionReply {
  choices: string[];
  other: string | null;
}

export interface QuestionAnswer {
  answers: QuestionReply[];
}

export type ProactiveUnit = "minute" | "hour" | "day" | "week" | "month";

export interface ProactiveSettings {
  enabled: boolean;
  every: number;
  unit: ProactiveUnit;
  quietFrom: number;
  quietTo: number;
}

export type InnerKind = "thought" | "feeling" | "intent" | "curiosity" | "action";

export interface InnerState {
  id: string;
  kind: InnerKind;
  text: string;
  wakes: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface InnerDraft {
  kind: InnerKind;
  text: string;
  wakes: number | null;
}

export interface ProactiveView {
  settings: ProactiveSettings;
  sessionId: string | null;
  nextAt: number | null;
  lastAt: number | null;
  lastOutcome: "spoke" | "silent" | "error" | null;
  lastError: string | null;
  lastReasons: { person: string | null; reason: string }[];
  checks: number;
  reached: number;
  running: boolean;
  inner: InnerState[];
}

export interface ProactiveConversationPage {
  items: ProactiveConversation[];
  total: number;
  nextOffset: number | null;
}

export interface ProactiveStep {
  type: "tool" | "text" | "note";
  id?: string;
  name?: string;
  input?: unknown;
  status?: "running" | "done" | "error";
  result?: string;
  text?: string;
}

export interface ProactiveCheck {
  person: string | null;
  sessionId: string | null;
  status: "running" | "spoke" | "silent" | "error" | "busy";
  blocks: ProactiveStep[];
  text: string | null;
  reason: string | null;
  error: string | null;
}

export interface ProactiveRun {
  id: string;
  startedAt: number;
  finishedAt: number | null;
  status: "running" | "spoke" | "silent" | "error";
  error: string | null;
  checks: ProactiveCheck[];
}

export interface ProactiveRunPage {
  items: ProactiveRun[];
  total: number;
  nextOffset: number | null;
}

export interface ProactiveConversation {
  sessionId: string;
  person: string | null;
  messages: number;
  updatedAt: number;
}

export interface HelperView {
  runId: string;
  index: number;
  sessionId: string;
  title: string;
  prompt: string;
  status: "running" | "done" | "error" | "stopped";
  steps: number;
  tool: string | null;
  report: string | null;
  startedAt: number;
  finishedAt: number | null;
}

export type AgentProgress = HelperView;

export interface HelperBlock {
  type: "tool" | "text" | "steer";
  id?: string;
  name?: string;
  input?: unknown;
  status?: "running" | "done" | "error";
  result?: string;
  text?: string;
  from?: "clone" | "person";
}

export interface HelperTranscript {
  helper: HelperView;
  blocks: HelperBlock[];
}

export interface ShellJob {
  id: string;
  sessionId: string;
  command: string;
  cwd: string;
  status: "running" | "exited" | "stopped";
  exitCode: number | null;
  startedAt: number;
  finishedAt: number | null;
  bytes: number;
}

export interface ShellJobOutput {
  job: ShellJob;
  output: string;
  offset: number;
  more: boolean;
}

export interface TriggerRun {
  id: string;
  reason: "schedule" | "missed" | "manual" | "webhook" | "folder" | "watch";
  status: "running" | "done" | "error" | "skipped";
  error: string | null;
  event: string | null;
  sessionId: string | null;
  dueAt: number | null;
  startedAt: number;
  finishedAt: number | null;
}

export interface NotificationSettings {
  waiting: boolean;
  triggers: boolean;
  proactive: boolean;
  helpers: boolean;
}

export type RuleKind = "shell" | "read" | "write" | "app";

export interface PermissionRule {
  id: string;
  kind: RuleKind;
  pattern: string;
  createdAt: number;
}

export interface Permissions {
  rules: PermissionRule[];
  apps: { blocked: string[] };
  blockedDefault: string[];
}

export interface DataStats {
  summaries: number;
  notes: number;
  documents: number;
  images: number;
  audio: number;
  videos: number;
  packages: number;
  files: number;
  sessions: number;
  messages: number;
  artifacts: number;
  drawings: number;
  songs: number;
  tasks: number;
  triggers: number;
}

export type DataScope = "memory" | "sent" | "chats" | "artifacts" | "tasks" | "triggers" | "all";

export type ApprovalScope = "shell" | "read" | "write" | "screen" | "app" | "pay" | "open";

export interface ToolApproval {
  id: string;
  sessionId: string;
  scope: ApprovalScope;
  tool: string;
  detail: string;
  cwd: string | null;
  agent: string | null;
  suggestion: string | null;
  createdAt: number;
  status: "pending" | "allowed" | "denied" | "cancelled";
}

export type ApprovalChoice = "once" | "session" | "always" | "deny";

export type ComputerMode = "ask" | "workspace" | "full";

export interface ComputerSettings {
  workspace: string;
  mode: ComputerMode;
  network: boolean;
}

export interface ComputerStatus {
  settings: ComputerSettings;
  sandbox: boolean;
  access: { screen: boolean; input: boolean; macos: boolean };
}

export interface ComputerFrame {
  sessionId: string;
  action: string;
  image: string;
}

export const automationApi = {
  tasks: () => call<AgentTask[]>("tasks_list"),
  taskSetStatus: (id: string, status: TaskStatus) => call<void>("task_set_status", { id, status }),
  taskDelete: (id: string) => call<void>("task_delete", { id }),
  triggers: () => call<AgentTrigger[]>("triggers_list"),
  triggerCreate: (input: TriggerInput) => call<AgentTrigger>("trigger_create", { input }),
  triggerSetEnabled: (id: string, enabled: boolean) => call<AgentTrigger>("trigger_set_enabled", { id, enabled }),
  triggerDelete: (id: string) => call<void>("trigger_delete", { id }),
  triggerRun: (id: string) => call<void>("trigger_run", { id }),
  automationStats: () => call<AutomationStats>("automation_stats"),
  pickFolder: (start?: string) => call<string | null>("pick_folder", { start: start ?? null }),
  toolApprovals: () => call<ToolApproval[]>("tools_approvals"),
  toolApprovalDecide: (id: string, choice: ApprovalChoice, pattern?: string | null) => call<boolean>("tools_approval_decide", { id, choice, pattern: pattern ?? null }),
  computerStatus: () => call<ComputerStatus>("computer_status"),
  computerSave: (settings: ComputerSettings) => call<ComputerStatus>("computer_save", { settings }),
  computerRequestAccess: (kind: "screen" | "input") => call<ComputerStatus["access"]>("computer_request_access", { kind }),
  onTasksChanged: (handler: () => void) => subscribe<null>("tasks://changed", handler),
  onTriggersChanged: (handler: () => void) => subscribe<null>("triggers://changed", handler),
  onAgentProgress: (handler: (p: AgentProgress) => void) => subscribe<AgentProgress>("agents://progress", handler),
  helpersList: (sessionId: string) => call<HelperView[]>("helpers_list", { sessionId }),
  helpersOfRun: (runId: string) => call<HelperView[]>("helpers_of_run", { runId }),
  helperTranscript: (runId: string, index: number) => call<HelperTranscript | null>("helper_transcript", { runId, index }),
  helperStop: (runId: string, index?: number) => call<number>("helper_stop", { runId, index: index ?? null }),
  helperMessage: (runId: string, index: number, text: string) => call<boolean>("helper_message", { runId, index, text }),
  shellJobs: (sessionId: string) => call<ShellJob[]>("shell_jobs", { sessionId }),
  shellJobOutput: (id: string, since?: number) => call<ShellJobOutput | null>("shell_job_output", { id, since: since ?? 0 }),
  shellJobStop: (id: string) => call<boolean>("shell_job_stop", { id }),
  onShellJob: (handler: (job: ShellJob) => void) => subscribe<ShellJob>("shell://job", handler),
  triggerUpdate: (id: string, input: TriggerInput) => call<AgentTrigger>("trigger_update", { id, input }),
  triggerRuns: (id: string, offset: number, limit: number) => call<{ items: TriggerRun[]; nextOffset: number | null }>("trigger_runs", { id, offset, limit }),
  cronPreview: (expr: string) => call<CronPreview>("cron_preview", { expr }),
  notifications: () => call<NotificationSettings>("notifications_get"),
  notificationsSave: (settings: NotificationSettings) => call<NotificationSettings>("notifications_save", { settings }),
  permissions: () => call<Permissions>("permissions_get"),
  permissionRuleAdd: (kind: RuleKind, pattern: string) => call<Permissions>("permission_rule_add", { kind, pattern }),
  permissionRuleRemove: (id: string) => call<Permissions>("permission_rule_remove", { id }),
  blockedAppsSave: (blocked: string[]) => call<Permissions>("blocked_apps_save", { blocked }),
  dataStats: () => call<DataStats>("data_stats"),
  dataClear: (scope: DataScope) => call<DataStats>("data_clear", { scope }),
  agentMemoryPage: (kind: string | null, query: string, offset: number, limit = 30) => call<{ items: import("./chat").AgentMemoryRecord[]; total: number }>("agent_memory_page", { kind, query, offset, limit }),
  agentMemoryEdit: (id: string, content: string) => call<import("./chat").AgentMemoryRecord>("agent_memory_edit", { id, content }),
  agentMemoryRemove: (id: string) => call<void>("agent_memory_remove", { id }),
  onDataReset: (handler: () => void) => subscribe<null>("data://reset", handler),
  onToolApproval: (handler: (a: ToolApproval) => void) => subscribe<ToolApproval>("tools://approval", handler),
  onComputerFrame: (handler: (f: ComputerFrame) => void) => subscribe<ComputerFrame>("computer://frame", handler),
  chatQuestions: () => call<ChatQuestion[]>("chat_questions"),
  chatQuestionAnswer: (id: string, answer: QuestionAnswer) => call<boolean>("chat_question_answer", { id, answer }),
  onChatQuestion: (handler: (q: ChatQuestion) => void) => subscribe<ChatQuestion>("chat://question", handler),
  proactive: () => call<ProactiveView>("proactive_get"),
  proactiveSave: (settings: ProactiveSettings) => call<ProactiveView>("proactive_save", { settings }),
  proactiveRun: () => call<void>("proactive_run"),
  innerAdd: (draft: InnerDraft) => call<ProactiveView>("proactive_inner_add", { draft }),
  innerEdit: (id: string, draft: InnerDraft) => call<ProactiveView>("proactive_inner_edit", { id, draft }),
  innerDelete: (id: string) => call<ProactiveView>("proactive_inner_delete", { id }),
  onProactiveChanged: (handler: () => void) => subscribe<null>("proactive://changed", handler),
  proactiveConversations: (offset: number, limit: number) => call<ProactiveConversationPage>("proactive_conversations", { offset, limit }),
  proactiveRuns: (offset: number, limit: number) => call<ProactiveRunPage>("proactive_runs", { offset, limit }),
  proactiveRunCards: (offset: number, limit: number) => call<ProactiveRunPage>("proactive_run_cards", { offset, limit }),
  onProactiveRun: (handler: (run: ProactiveRun) => void) => subscribe<ProactiveRun>("proactive://run", handler),
};

export function cardPage(runs: ProactiveRun[], offset: number, limit: number): ProactiveRunPage {
  const items: ProactiveRun[] = [];
  let total = 0;
  for (const run of runs) {
    const start = total;
    total += Math.max(1, run.checks.length);
    const from = Math.max(offset, start);
    const to = Math.min(offset + limit, total);
    if (from < to) items.push({ ...run, checks: run.checks.slice(from - start, to - start) });
  }
  const shown = Math.min(offset + limit, total);
  return { items, total, nextOffset: shown < total ? shown : null };
}
