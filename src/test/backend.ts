import { emit } from "@tauri-apps/api/event";
import { act } from "@testing-library/react";

import type { ChatMessage, ChatSession } from "@/lib/api";
import { setDeviceLanguage, type Language } from "@/i18n";
import { onCommands, type CommandHandler } from "./ipc";
import base from "./fixtures/backend.json";

export const PROFILE_ID = "0123456789abcdef0123456789abcdef";
export const NOW = 1_797_670_854_241;

type Fixtures = typeof base;

export function fixture<K extends keyof Fixtures>(cmd: K): Fixtures[K] {
  return structuredClone(base[cmd]);
}

export function installBackend(overrides: Record<string, CommandHandler | unknown> = {}): void {
  const defaults: Record<string, unknown> = {};
  for (const key of Object.keys(base) as (keyof Fixtures)[]) defaults[key] = () => fixture(key);
  onCommands({
    ...defaults,
    get_profile_photo: null,
    chat_mark_read: 0,
    chat_unread_count: 0,
    chat_messages: [],
    chat_get_session: null,
    computer_frame: null,
    ...overrides,
  });
}

export async function fire(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    await emit(event, payload);
  });
}

export function inLanguages(run: (lang: Language) => void | Promise<void>): () => Promise<void> {
  return async () => {
    for (const lang of ["tr", "en"] as const) {
      setDeviceLanguage(lang);
      await run(lang);
    }
  };
}

let seq = 0;

export function session(over: Partial<ChatSession> = {}): ChatSession {
  seq += 1;
  return {
    id: over.id ?? seq.toString(16).padStart(32, "s"),
    title: "Babamın dükkânı",
    createdAt: NOW - 3_600_000,
    updatedAt: NOW - 600_000,
    messageCount: 2,
    preview: "Dükkânın kapısı yeşildi.",
    speaker: null,
    speakerSource: null,
    proactive: false,
    connection: false,
    unread: false,
    thread: null,
    peer: null,
    ...over,
  };
}

export function message(over: Partial<ChatMessage> & Pick<ChatMessage, "sessionId">): ChatMessage {
  seq += 1;
  const role = over.role ?? "assistant";
  return {
    id: over.id ?? seq.toString(16).padStart(32, "m"),
    seq: over.seq ?? seq,
    role,
    content: role === "user" ? { text: "Babamın dükkânını hatırlıyor musun?", attachments: [] } : { blocks: [{ type: "text", text: "Evet, kapısı yeşildi ve içi tarçın kokardı." }] },
    status: "done",
    error: null,
    model: role === "assistant" ? "claude-haiku-5-5" : null,
    usage: null,
    audioFile: null,
    specter: null,
    createdAt: NOW - 60_000,
    updatedAt: NOW - 60_000,
    ...over,
  };
}

export function page<T>(items: T[], nextOffset: number | null = null, total = items.length) {
  return { items, nextOffset, total, pageSize: 40 };
}
