import { locale, t } from "@/i18n";
import type { ChatBlock, ChatMessage, ChatNoteBlock, ChatSession, ChatToolBlock } from "@/lib/api";

type Segment = { kind: "text"; text: string } | { kind: "tools"; blocks: (ChatToolBlock | ChatNoteBlock)[] };

export function segment(blocks: ChatBlock[]): Segment[] {
  const out: Segment[] = [];
  for (const b of blocks) {
    if (b.type === "tool" || b.type === "note") {
      if (b.type === "note" && !b.text.trim()) continue;
      const last = out[out.length - 1];
      if (last?.kind === "tools") last.blocks.push(b);
      else out.push({ kind: "tools", blocks: [b] });
    } else if (b.text.trim()) {
      out.push({ kind: "text", text: b.text });
    }
  }
  return out;
}

export function messageText(m: ChatMessage): string {
  if (m.role === "user") return m.content.text ?? "";
  return (m.content.blocks ?? [])
    .map((b) => (b.type === "text" ? b.text : ""))
    .filter(Boolean)
    .join("\n\n");
}

export function hasSpokenText(m: ChatMessage): boolean {
  return (m.content.blocks ?? []).some((b) => b.type === "text" && b.text.trim().length > 0);
}

export function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
}

function progress(m: ChatMessage): number {
  return (m.content.blocks ?? []).reduce((n, b) => n + 1 + (b.type === "tool" ? (b.status === "running" ? 0 : 1) : b.text.length), 0);
}

function fresher(a: ChatMessage, b: ChatMessage): ChatMessage {
  const aFinal = a.status !== "streaming";
  const bFinal = b.status !== "streaming";
  if (aFinal !== bFinal) return aFinal ? a : b;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  if (!aFinal) return progress(a) >= progress(b) ? a : b;
  return b;
}

export function mergeMessages(local: ChatMessage[], incoming: ChatMessage[], sessionId: string): ChatMessage[] {
  const own = local.filter((m) => m.sessionId === sessionId);
  const byId = new Map(own.map((m) => [m.id, m]));
  const merged = incoming.map((m) => {
    const l = byId.get(m.id);
    if (!l) return m;
    const pick = fresher(l, m);
    return pick === m ? { ...m, audioFile: m.audioFile ?? l.audioFile } : l;
  });
  const lastSeq = merged[merged.length - 1]?.seq ?? 0;
  const ids = new Set(merged.map((m) => m.id));
  const extra = own.filter((m) => !ids.has(m.id) && m.seq > lastSeq);
  return [...merged, ...extra].sort((a, b) => a.seq - b.seq);
}

export function upsertMessage(list: ChatMessage[], incoming: ChatMessage): ChatMessage[] {
  const index = list.findIndex((m) => m.id === incoming.id);
  if (index === -1) return [...list, incoming].sort((a, b) => a.seq - b.seq);
  const next = list.slice();
  next[index] = { ...incoming, audioFile: incoming.audioFile ?? list[index].audioFile };
  return next;
}

export function groupSessions(list: ChatSession[]): [string, ChatSession[]][] {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  const day = 86_400_000;
  const G = t.chat.page.groups;
  const buckets: [string, (ms: number) => boolean][] = [
    [G.today, (ms) => ms >= today],
    [G.yesterday, (ms) => ms >= today - day && ms < today],
    [G.lastWeek, (ms) => ms >= today - 7 * day && ms < today - day],
    [G.older, (ms) => ms < today - 7 * day],
  ];
  return buckets.map(([label, test]) => [label, list.filter((s) => test(s.updatedAt))] as [string, ChatSession[]]).filter(([, items]) => items.length > 0);
}

const CONNECTION_ERROR = /bağlı değil|bağlantısı yok|bağlantılar bölümü|giriş|oturumun süresi|anahtar|isn['’]t connected|not connected|session has expired|sign in|sign-in|log in|api key|no api connection|under connections/i;
const MODEL_ERROR = /\bmodel/i;

type ErrorAction = "connection" | "model" | null;

export function errorAction(message: string): ErrorAction {
  if (CONNECTION_ERROR.test(message)) return "connection";
  if (MODEL_ERROR.test(message)) return "model";
  return null;
}
