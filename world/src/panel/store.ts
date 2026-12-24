import type { ApprovalView, ChatState, ConnectionView, ConversationView, Limits, MessageView, ServerEnvelope, Sort, Text, WorldView } from "../protocol";
import type { SocketState } from "./client";

export type Phase = "checking" | "login" | "open" | "missing";

export type State = {
  phase: Phase;
  socket: SocketState;
  seq: number;
  offset: number;
  world: WorldView | null;
  connection: ConnectionView | null;
  approvals: ApprovalView[];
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
  };
}

export type Effects = {
  snapshot?: boolean;
  resync?: boolean;
  moved?: boolean;
  signOut?: Text | null;
  notify?: { kind: "approval" | "wrote"; body: string; conversation?: number };
  changed: Set<"status" | "list" | "messages" | "chat" | "approvals" | "notice">;
};

const approvalKey = (a: ApprovalView) => `${a.job_id}/${a.call_id ?? a.tool}`;

export function upsertMessage(list: MessageView[], m: MessageView): MessageView[] {
  const at = list.findIndex((x) => x.message_id === m.message_id);
  const next = at >= 0 ? list.map((x, i) => (i === at ? m : x)) : [...list, m];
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
      if (!e.open && e.reason?.code === "key_invalidated") fx.signOut = e.reason;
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
    case "chat_state":
      s.chat = { answering: e.answering, queued: e.queued };
      fx.changed.add("chat");
      break;
    case "conversation": {
      const known = s.conversations.some((c) => c.conversation_id === e.conversation_id);
      const matches = !s.query || known;
      if (matches) {
        s.conversations = sortList([...s.conversations.filter((c) => c.conversation_id !== e.conversation_id), e], s.sort);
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
      s.conversations = s.conversations.filter((c) => c.conversation_id !== e.conversation_id);
      if (s.selected === e.conversation_id) {
        s.selected = null;
        s.messages = [];
        fx.changed.add("messages");
      }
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
      if (hidden && self && m.role === "agent" && m.status === "done") fx.notify = { kind: "wrote", body: m.text, conversation: m.conversation_id };
      break;
    }
    case "chat_delta": {
      const at = s.messages.findIndex((m) => m.message_id === e.message_id);
      if (at >= 0) {
        const m = s.messages[at];
        s.messages = s.messages.map((x, i) => (i === at ? { ...m, text: m.text + e.text, error: null } : x));
        fx.changed.add("messages");
      }
      break;
    }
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
