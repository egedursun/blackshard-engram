import { act } from "react";
import { vi } from "vitest";

import { ApiError, type Api, type Dial, type SocketState } from "../../src/panel/client";
import type { Deps, PanelController } from "../../src/panel/controller";
import { mountPanel, type Mounted } from "../../src/panel/index";
import { mounted as mounted_ } from "./setup";
import type { ConversationView, EngramView, MessageView, ServerEvent, SetupView, Text } from "../../src/protocol";

export const C1: ConversationView = { conversation_id: 1, title: "Deniz feneri", self_started: false, created_at: 1, updated_at: Date.now() - 60_000, preview: null, unread: false, engram: false, speaker: null, speaker_source: null };
export const C2: ConversationView = { conversation_id: 2, title: "Kendiliğinden", self_started: true, created_at: 1, updated_at: Date.now() - 120_000, preview: null, unread: false, engram: false, speaker: null, speaker_source: null };

export function msg(over: Partial<MessageView>): MessageView {
  return { message_id: 1, conversation_id: 1, seq: 1, role: "agent", text: "", status: "done", created_at: Date.now(), attachments: [], files: [], error: null, job_id: null, usage: null, took_ms: null, origin: null, origin_title: null, robots: null, collective: null, ...over };
}

export const text = (code: string, tr: string): Text => ({ code: code as Text["code"], tr, en: tr });

export const SETUP: SetupView = { listen: "127.0.0.1:7740", mcp_url: "http://127.0.0.1:7740/mcp", default_base_url: "http://127.0.0.1:7731", hook_protocol: 1, connections: [] };

export type Rig = {
  mounted: Mounted;
  c: PanelController;
  api: { [K in keyof Api]: ReturnType<typeof vi.fn> };
  sent: unknown[];
  notified: [string, string][];
  push(event: Record<string, unknown>, seq?: number): void;
  setSocket(s: SocketState): void;
  $(sel: string): HTMLElement | null;
  $$(sel: string): HTMLElement[];
  frames: (() => void)[];
  runFrames(): void;
};

export const settle = async (n = 6) => {
  for (let i = 0; i < n; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};

export type Options = {
  signed?: boolean;
  messages?: MessageView[];
  conversations?: ConversationView[];
  connections?: { connection_id: number; name: string; engram?: EngramView | null }[];
  setup?: SetupView | null;
  session?: () => Promise<boolean | Text>;
  manualFrames?: boolean;
  settings?: Record<string, unknown>;
  deps?: Partial<Deps>;
  voice?: boolean;
  autoSpeak?: boolean;
};

const NATIVE_FETCH = globalThis.fetch;

export function quietBackground(): void {
  if (vi.isMockFunction(globalThis.fetch)) return;
  const before = globalThis.fetch;
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(String(input), "http://world.test");
      const path = url.pathname;
      if (path === "/api/background/wait") return json({ cursor: "0", changed: false, tasks: false });
      if (path === "/api/game") return json({ game: null, offer: null });
      if (path === "/api/made" && url.searchParams.get("kind") === "tasks") return before === NATIVE_FETCH ? json({ kind: "tasks", items: [], total: 0, next_offset: null }) : before(input, init);
      if (path.startsWith("/api/shells/") || path.startsWith("/api/helpers/")) return new Response(JSON.stringify({ error: null }), { status: 404, headers: { "content-type": "application/json" } });
      return before(input, init);
    }),
  );
}

export async function rig(opts: Options = {}): Promise<Rig> {
  quietBackground();
  const sent: unknown[] = [];
  let onEnvelope: (e: { seq: number; server_time: number; event: ServerEvent }) => void = () => {};
  let onState: (s: SocketState) => void = () => {};
  let socket: SocketState = "connecting";
  const dial: Dial = (env, state) => {
    onEnvelope = env;
    onState = (s) => {
      socket = s;
      state(s);
    };
    onState("open");
    return { send: (m) => (sent.push(m), socket === "open"), close: () => {} };
  };
  const conversations = opts.conversations ?? [C1, C2];
  let uploads = 100;
  const person = {
    show_app_chats: false,
    walk_mode: "walk",
    walk_speed: 2,
    copies: 4,
    wake: { enabled: true, every: 5, unit: "minute", quiet_from: 22, quiet_to: 9 },
    summary_every: 5,
    context_tokens: 1000000,
    continuity_limits: { summary_every_min: 1, summary_every_max: 50, context_tokens_min: 200000, context_tokens_max: 1000000, wake_every_max: 999, hour_max: 23, compaction_percent: 80, compact_percent: 35, summary_idle_minutes: 15, wake_recent_days: 7 },
    gender: "other",
    body: null,
    shown_body: "male",
    ...opts.settings,
  };
  const api = {
    session: vi.fn(opts.session ?? (async () => opts.signed ?? true)),
    connections: vi.fn(async () => opts.connections ?? [{ connection_id: 7, name: "Ev" }]),
    login: vi.fn(async () => ({ world_id: 1, connection_id: 7 })),
    logout: vi.fn(async () => undefined),
    conversations: vi.fn(async () => ({ conversations, total: conversations.length, next_offset: null, unread: conversations.filter((x) => x.unread).length })),
    rename: vi.fn(async (id: number, title: string) => ({ ...C1, conversation_id: id, title })),
    createConversation: vi.fn(async () => ({ ...C1, conversation_id: 50, title: "", updated_at: Date.now() })),
    setSpeaker: vi.fn(async (id: number, speaker: string | null) => {
      const name = speaker?.trim().replace(/\s+/g, " ") || null;
      const known = conversations.find((x) => x.conversation_id === id) ?? { ...C1, conversation_id: id, title: "" };
      return { ...known, speaker: name, speaker_source: name ? ("person" as const) : null };
    }),
    remove: vi.fn(async () => undefined),
    working: vi.fn(async () => []),
    messages: vi.fn(async () => ({ messages: opts.messages ?? [], total: (opts.messages ?? []).length, next_offset: null })),
    retry: vi.fn(async () => undefined),
    upload: vi.fn(async (f: File) => ({ attachment_id: uploads++, name: f.name, mime: f.type, size: f.size })),
    transcribe: vi.fn(async () => ({ text: "Yarın sabah toplantı var" })),
    setup: vi.fn(async () => (opts.setup === undefined ? null : opts.setup)),
    addConnection: vi.fn(),
    editConnection: vi.fn(),
    removeConnection: vi.fn(),
    newSecret: vi.fn(),
    checks: vi.fn(),
    settings: vi.fn(async () => ({ ...person })),
    changeSettings: vi.fn(async (p: { wake?: object }) => {
      Object.assign(person, { ...p, wake: { ...person.wake, ...(p.wake ?? {}) } });
      return { ...person };
    }),
    preferences: vi.fn(async () => ({
      sound: true,
      language: null,
      alerts: { waiting: true, triggers: true, proactive: true, robots: true },
      effort: null,
      auto_speak: opts.autoSpeak ?? false,
    })),
    changePreferences: vi.fn(async (p: object) => ({ sound: true, language: null, auto_speak: opts.autoSpeak ?? false, ...p })),
    voice: vi.fn(async () => (opts.voice ? { ready: true, code: null } : { ready: false, code: "no_voice_clone" })),
    speech: vi.fn(async (id: number) => ({ message_id: id, duration_ms: 4_000 })),
    speechPlay: vi.fn(async () => ({ talking: true, start: Date.now(), until: Date.now() + 4_000 })),
    voiceStop: vi.fn(async () => ({ talking: false, start: null, until: null })),
    answering: vi.fn(async () => ({
      chat: null,
      specter: null,
      chat_defaults: { max_turns: 24, query_count: 5, retrieval_size: 10, association: true, association_size: 5 },
      chat_limits: { max_turns_min: 1, max_turns_max: 100, query_count_min: 1, query_count_max: 10, retrieval_size_min: 3, retrieval_size_max: 50, association_size_min: 1, association_size_max: 10 },
    })),
    changeAnswering: vi.fn(async (p: object) => ({
      chat: null,
      specter: null,
      chat_defaults: { max_turns: 24, query_count: 5, retrieval_size: 10, association: true, association_size: 5 },
      chat_limits: { max_turns_min: 1, max_turns_max: 100, query_count_min: 1, query_count_max: 10, retrieval_size_min: 3, retrieval_size_max: 50, association_size_min: 1, association_size_max: 10 },
      ...p,
    })),
    activity: vi.fn(async () => ({ total: 0, offset: 0, next_offset: null, hidden_idle: 0, records: [] })),
    record: vi.fn(),
    clearActivity: vi.fn(async () => ({ deleted: 0 })),
    artifact: vi.fn(async () => "güncel içerik"),
    robots: vi.fn(async () => []),
    answer: vi.fn(async () => undefined),
  };
  const notified: [string, string][] = [];
  const frames: (() => void)[] = [];
  let mounted!: Mounted;
  await act(async () => {
    mounted = mountPanel(document.body, {
      api: api as unknown as Api,
      dial,
      doc: document,
      lang: "tr",
      notify: (a, b) => notified.push([a, b]),
      askPermission: () => {},
      frame: opts.manualFrames ? (run) => frames.push(run) : (run) => run(),
      ...opts.deps,
    });
  });
  mounted_.push({
    unmount: () => {
      mounted.controller.dispose();
      mounted.root.unmount();
    },
  });
  await settle();
  let seq = 0;
  return {
    mounted,
    c: mounted.controller,
    api: api as unknown as Rig["api"],
    sent,
    notified,
    frames,
    runFrames() {
      act(() => {
        for (const f of frames.splice(0)) f();
      });
    },
    push(event, at) {
      seq = at ?? seq + 1;
      act(() => onEnvelope({ seq, server_time: Date.now(), event: event as unknown as ServerEvent }));
    },
    setSocket: (s) => act(() => onState(s)),
    $: (sel) => document.querySelector(sel) as HTMLElement | null,
    $$: (sel) => [...document.querySelectorAll(sel)] as HTMLElement[],
  };
}

export function snapshot(over: Record<string, unknown> = {}) {
  return {
    type: "snapshot",
    world: { world_id: 1, name: "", open: true, reason: null },
    connection: { connection_id: 7, name: "Ev", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: null },
    jobs: [],
    actors: [],
    items: [],
    approvals: [],
    chat: { answering: null, queued: [] },
    limits: { attachments_max: 3, attachments_total_bytes: 1000 },
    ...over,
  };
}

export function named(name: string) {
  return { connection: { connection_id: 7, name: "Ev", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: { name, birth_date: null, photo: null } } };
}

export { ApiError };

export function downloadOf(root: ParentNode): string | undefined {
  const button = [...root.querySelectorAll("button")].find((b) => /[iİ]ndir|^Download /.test(b.getAttribute("aria-label") ?? ""));
  if (!button) return undefined;
  let href: string | undefined;
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    href = this.getAttribute("href") ?? undefined;
  });
  act(() => button.click());
  click.mockRestore();
  return href;
}

export function stepTitles(root: ParentNode = document): string[] {
  return [...root.querySelectorAll("[data-trace-timeline] > li")].map((li) => li.querySelector("button > span:nth-child(2)")?.textContent ?? "");
}

export function openTrace(root: ParentNode = document): void {
  const head = root.querySelector<HTMLElement>("[data-trace] > button");
  if (head && head.getAttribute("aria-expanded") !== "true") act(() => head.click());
}
