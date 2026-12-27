import type { ActivityRecord, ProgressView, ApprovalView, QuestionView, ChatState, ConnectionView, ConversationView, Limits, MessageView, PreviewView, ServerEnvelope, Sort, Text, WorldView } from "../protocol";
import type { SocketState } from "./client";
import { SIGN_OUT_CODES } from "./desktop";

export type Phase = "checking" | "login" | "open" | "missing";

export type State = {
  phase: Phase;
  socket: SocketState;
  seq: number;
  offset: number;
  world: WorldView | null;
  connection: ConnectionView | null;
  approvals: ApprovalView[];
  questions: QuestionView[];
  chat: ChatState;
  limits: Limits;
  conversations: ConversationView[];
  total: number;
  nextOffset: number | null;
  query: string;
  sort: Sort;
  selected: number | null;
  messages: MessageView[];
  olderOffset: number | null;
  waitingFresh: boolean;
  notice: Text | null;
  loginError: Text | null;
  unread: number;
  seenUnread: Map<number, boolean>;
  steps: Map<string, ActivityRecord[]>;
  progress: Map<string, ProgressView>;
  collective: Map<string, number>;
  collectiveEpoch: number;
  removed: number;
};

export const NO_LIMITS: Limits = { attachments_max: 0, attachments_total_bytes: 0 };

export function fresh(): State {
  return {
    phase: "checking",
    socket: "connecting",
    seq: 0,
    offset: 0,
    world: null,
    connection: null,
    approvals: [],
    questions: [],
    chat: { answering: null, queued: [] },
    limits: NO_LIMITS,
    conversations: [],
    total: 0,
    nextOffset: null,
    query: "",
    sort: "newest",
    selected: null,
    messages: [],
    olderOffset: null,
    waitingFresh: false,
    notice: null,
    loginError: null,
    unread: 0,
    seenUnread: new Map(),
    steps: new Map(),
    progress: new Map(),
    collective: new Map(),
    collectiveEpoch: 0,
    removed: 0,
  };
}

export function progressKey(job: string, tool: string): string {
  return `${job}/${tool}`;
}

export const STEP_JOBS = 200;

export function upsertStep(s: State, r: ActivityRecord): void {
  if (!r.job_id) return;
  const list = s.steps.get(r.job_id) ?? [];
  const at = list.findIndex((x) => x.id === r.id);
  const next = at >= 0 ? list.map((x, i) => (i === at ? r : x)) : [...list, r].sort((a, b) => a.started_at - b.started_at || a.id - b.id);
  s.steps = new Map(s.steps).set(r.job_id, next);
  if (s.steps.size > STEP_JOBS) s.steps.delete(s.steps.keys().next().value!);
}

const FINAL = new Set(["done", "silent", "partial", "error"]);

export function previewText(text: string): string {
  return text.replace(/[*`#>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

export function previewOf(m: MessageView): PreviewView {
  return { role: m.role, text: previewText(m.text), status: m.status, files: m.attachments.length + m.files.length };
}

export function noteUnread(s: State, id: number, unread: boolean): void {
  const before = s.seenUnread.get(id);
  s.seenUnread.set(id, unread);
  if (before === undefined) {
    if (unread) s.unread += 1;
  } else if (before !== unread) s.unread += unread ? 1 : -1;
  s.unread = Math.max(0, s.unread);
}

export function resetUnread(s: State, total: number, list: ConversationView[]): void {
  s.unread = total;
  s.seenUnread = new Map(list.map((c) => [c.conversation_id, c.unread]));
}

export type Effects = {
  snapshot?: boolean;
  resync?: boolean;
  moved?: boolean;
  signOut?: Text | null;
  notify?: { kind: "approval" | "wrote" | "trigger" | "robots" | "engram"; body: string; title?: string | null; conversation?: number; count?: number; message?: number };
  read?: number;
  reopen?: number;
  changed: Set<"status" | "list" | "messages" | "chat" | "approvals" | "questions" | "notice" | "steps" | "progress" | "collective">;
};

const approvalKey = (a: ApprovalView) => `${a.job_id}/${a.call_id ?? a.tool}`;

function merged(old: MessageView, m: MessageView): MessageView {
  if (old.status !== "streaming" || m.status !== "streaming") return m;
  if (old.text.length <= m.text.length || !old.text.startsWith(m.text)) return m;
  return { ...m, text: old.text };
}

export function upsertMessage(list: MessageView[], m: MessageView): MessageView[] {
  const at = list.findIndex((x) => x.message_id === m.message_id);
  const next = at >= 0 ? list.map((x, i) => (i === at ? merged(x, m) : x)) : [...list, m];
  return next.sort((a, b) => a.seq - b.seq);
}

function sortList(list: ConversationView[], sort: Sort): ConversationView[] {
  const sign = sort === "newest" ? -1 : 1;
  return [...list].sort((a, b) => sign * (a.updated_at - b.updated_at) || sign * (a.conversation_id - b.conversation_id));
}

export function apply(s: State, env: ServerEnvelope, hidden: boolean): Effects {
  const fx: Effects = { changed: new Set() };
  const e = env.event;
  if (e.type !== "snapshot" && env.seq > s.seq + 1 && s.seq > 0) fx.snapshot = true;
  if (env.seq > s.seq) s.seq = env.seq;
  s.offset = env.server_time - Date.now();
  switch (e.type) {
    case "snapshot":
      fx.resync = true;
      if (s.world !== null && s.world.world_id !== e.world.world_id) fx.moved = true;
      s.seq = env.seq;
      s.world = e.world;
      s.connection = e.connection;
      s.approvals = e.approvals.filter((a) => a.state === "waiting");
      s.questions = (e.questions ?? []).filter((q) => q.state === "waiting");
      s.chat = e.chat;
      s.limits = e.limits;
      fx.changed.add("status").add("approvals").add("chat");
      break;
    case "connection":
      s.connection = e;
      fx.changed.add("status");
      break;
    case "world_state":
      s.world = e;
      if (!e.open && e.reason && SIGN_OUT_CODES.includes(e.reason.code)) fx.signOut = e.reason;
      fx.changed.add("status");
      break;
    case "approval": {
      const key = approvalKey(e);
      s.approvals = s.approvals.filter((a) => approvalKey(a) !== key);
      if (e.state === "waiting") {
        s.approvals.push(e);
        if (hidden) fx.notify = { kind: "approval", body: e.tool };
      }
      fx.changed.add("approvals");
      break;
    }
    case "question":
      s.questions = [...s.questions.filter((q) => q.question_id !== e.question_id), ...(e.state === "waiting" ? [e] : [])];
      fx.changed.add("questions");
      break;
    case "chat_state":
      s.chat = { answering: e.answering, queued: e.queued };
      fx.changed.add("chat");
      break;
    case "conversation": {
      const { type, ...view } = e;
      void type;
      const known = s.conversations.some((c) => c.conversation_id === e.conversation_id);
      const matches = !s.query || known;
      const here = s.selected === e.conversation_id && !hidden;
      const conv = here && view.unread ? { ...view, unread: false } : view;
      if (here && view.unread) fx.read = e.conversation_id;
      noteUnread(s, conv.conversation_id, conv.unread);
      if (matches) {
        s.conversations = sortList([...s.conversations.filter((c) => c.conversation_id !== e.conversation_id), conv], s.sort);
        if (!known) s.total += 1;
      }
      if (s.waitingFresh && s.selected === null && !known) {
        s.selected = e.conversation_id;
        s.messages = [];
        s.olderOffset = null;
        s.waitingFresh = false;
        fx.changed.add("messages");
      }
      fx.changed.add("list");
      break;
    }
    case "conversation_gone":
      if (s.conversations.some((c) => c.conversation_id === e.conversation_id)) s.total = Math.max(0, s.total - 1);
      noteUnread(s, e.conversation_id, false);
      s.seenUnread.delete(e.conversation_id);
      s.conversations = s.conversations.filter((c) => c.conversation_id !== e.conversation_id);
      if (s.selected === e.conversation_id) {
        s.selected = null;
        s.messages = [];
        fx.changed.add("messages");
      }
      fx.changed.add("list");
      break;
    case "messages_removed":
      if (s.selected === e.conversation_id) {
        s.messages = s.messages.filter((m) => m.seq < e.from_seq);
        fx.changed.add("messages");
      }
      s.removed += 1;
      fx.changed.add("list");
      break;
    case "message": {
      const { type, ...m } = e;
      void type;
      if (m.conversation_id === s.selected) {
        s.messages = upsertMessage(s.messages, m);
        fx.changed.add("messages");
      }
      const self = s.conversations.find((c) => c.conversation_id === m.conversation_id)?.self_started ?? false;
      if (hidden && m.status === "done" && m.text) {
        if (m.role === "robots") {
          if (m.origin === "robot_report" && !m.robots?.quiet) fx.notify = { kind: "robots", body: "", count: m.robots?.items.filter((i) => i.status !== null).length || 1, conversation: m.conversation_id, message: m.message_id };
        }
        else if (m.role === "engram") fx.notify = { kind: "engram", body: m.text, title: m.collective?.name ?? null, conversation: m.conversation_id, message: m.message_id };
        else if (m.role === "agent" && m.origin === "trigger") fx.notify = { kind: "trigger", body: m.text, title: m.origin_title, conversation: m.conversation_id, message: m.message_id };
        else if (m.role === "agent" && (self || m.origin === "wake" || m.origin === "reach_out")) fx.notify = { kind: "wrote", body: m.text, conversation: m.conversation_id, message: m.message_id };
      }
      const final = FINAL.has(m.status);
      const shown = !(m.status === "streaming" && !m.text);
      const fresh = m.role !== "person" && final;
      const here = m.conversation_id === s.selected && !hidden;
      if (fresh && here) fx.read = m.conversation_id;
      const at = s.conversations.findIndex((c) => c.conversation_id === m.conversation_id);
      if (at >= 0 && shown) {
        const c = s.conversations[at];
        const unread = fresh && !here ? true : c.unread;
        if (unread !== c.unread) noteUnread(s, c.conversation_id, unread);
        s.conversations = sortList(
          s.conversations.map((x, i) => (i === at ? { ...c, preview: previewOf(m), unread, updated_at: Math.max(c.updated_at, m.created_at) } : x)),
          s.sort,
        );
        fx.changed.add("list");
      } else if (at < 0 && fresh && !here) noteUnread(s, m.conversation_id, true);
      break;
    }
    case "chat_delta": {
      const at = s.messages.findIndex((m) => m.message_id === e.message_id);
      if (at >= 0) {
        const m = s.messages[at];
        const have = m.text.length;
        if (e.at > have) fx.reopen = e.conversation_id;
        else if (e.at + e.text.length > have) {
          s.messages = s.messages.map((x, i) => (i === at ? { ...m, text: m.text + e.text.slice(have - e.at), error: null } : x));
          fx.changed.add("messages");
        }
      }
      break;
    }
    case "step": {
      const { type, ...r } = e;
      void type;
      upsertStep(s, r);
      fx.changed.add("steps");
      break;
    }
    case "progress": {
      const { type, ...p } = e;
      void type;
      s.progress = new Map(s.progress).set(progressKey(p.job_id, p.tool), p);
      if (s.progress.size > STEP_JOBS) s.progress.delete(s.progress.keys().next().value!);
      fx.changed.add("progress");
      break;
    }
    case "collective":
      s.collective = new Map(s.collective).set(e.chat_id, (s.collective.get(e.chat_id) ?? 0) + 1);
      fx.changed.add("collective");
      break;
    case "refused":
      s.notice = e.error;
      fx.changed.add("notice");
      break;
    default:
      break;
  }
  return fx;
}

export function answeringHere(s: State): boolean {
  return s.chat.answering !== null && s.chat.answering.conversation_id === s.selected;
}

export function totalBytes(files: { size: number }[]): number {
  return files.reduce((a, f) => a + f.size, 0);
}

export function limitsKnown(s: State): boolean {
  return s.limits !== NO_LIMITS && s.limits.attachments_max > 0;
}

export function fileProblem(s: State, files: { size: number }[]): { key: "tooMany" | "tooLarge"; n: number } | null {
  if (files.length > s.limits.attachments_max) return { key: "tooMany", n: s.limits.attachments_max };
  if (totalBytes(files) > s.limits.attachments_total_bytes) return { key: "tooLarge", n: Math.round(s.limits.attachments_total_bytes / (1024 * 1024)) };
  return null;
}
