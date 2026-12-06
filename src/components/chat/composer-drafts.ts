import { useSyncExternalStore } from "react";

import type { ChatAttachment } from "@/lib/api";

export interface Pending {
  key: string;
  name: string;
  status: "uploading" | "ready" | "error";
  attachment?: ChatAttachment;
  preview?: string;
  error?: string;
}

export interface Draft {
  text: string;
  pending: Pending[];
}

const EMPTY: Draft = { text: "", pending: [] };
const NEW_CHAT = "";

let drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();

const keyOf = (sessionId: string | null) => sessionId ?? NEW_CHAT;

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readDraft(sessionId: string | null): Draft {
  return drafts.get(keyOf(sessionId)) ?? EMPTY;
}

export function updateDraft(sessionId: string | null, change: (draft: Draft) => Draft) {
  const key = keyOf(sessionId);
  const next = change(drafts.get(key) ?? EMPTY);
  drafts = new Map(drafts);
  if (next.text === "" && next.pending.length === 0) drafts.delete(key);
  else drafts.set(key, next);
  notify();
}

export function adoptNewChatDraft(sessionId: string) {
  const fresh = drafts.get(NEW_CHAT);
  if (!fresh) return;
  updateDraft(NEW_CHAT, () => EMPTY);
  updateDraft(sessionId, (draft) => ({ text: draft.text || fresh.text, pending: [...draft.pending, ...fresh.pending] }));
}

export function forgetDraft(sessionId: string) {
  const draft = drafts.get(sessionId);
  if (!draft) return;
  draft.pending.forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
  updateDraft(sessionId, () => EMPTY);
}

export function resetComposerDrafts() {
  for (const draft of drafts.values()) draft.pending.forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
  drafts = new Map();
  notify();
}

export function useDraft(sessionId: string | null): Draft {
  return useSyncExternalStore(subscribe, () => readDraft(sessionId));
}
