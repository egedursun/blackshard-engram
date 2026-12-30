import type { GameApi } from "./games/api";
import type { Alerts, AttachmentView, ConnectionChoice, ConversationView, EngramView, MessageView, ScreenMessage, ServerEnvelope, SetupView, Sort, SpeakerSource, Text } from "../protocol";
import { humanTool } from "../presence/human";
import type { ToastItem, ToastTone } from "../ui/toast";
import { character } from "../settings/character";
import { ApiError, type Api, type Dial, type SocketState, type Wire } from "./client";
import { plain } from "./plain";
import { forgetPreviews } from "./previews";
import { looksLikeImage, prepared, shownImage } from "../media/images";
import { agentOf, nameOf } from "./engram";
import { FORGET_KEY_CODES, SIGN_OUT_CODES, forgetKept, lastConnection, rememberBody, rememberConnection, rememberedBody, type Autostart, type KeyPlace, type KeyTrouble, type Keys } from "./desktop";
import { apply, fileProblem, fresh, limitsKnown, noteUnread, resetUnread, upsertMessage, type State } from "./store";
import { problemText } from "./problem";
import { detect, t, type Key, type Lang } from "./strings";
import { quoteOf } from "../ui/chat/selection-ask";
import { LOCKED_CODE, LOCKED_RETRY_MS, OUTBOX } from "./rules";
import { startup } from "../startup";

const RECOUNT_MS = 300;

export const SEARCH_DEBOUNCE_MS = 250;
export const OFFLINE_RETRY_MS = [2_000, 5_000, 10_000, 20_000, 30_000];
export const LANG_KEY = "engram-world-lang";
export const TOAST_MS = 4_000;
export const SENDING_MS = 10_000;
export const GROUP_MS = 5 * 60_000;

export type Row = { kind: "day"; key: string; at: number } | { kind: "message"; id: number; head: boolean; tail: boolean };

export type Notify = (title: string, body: string, conversation?: number) => void;
export type Frame = (run: () => void) => void;

export type Deps = {
  api: Api;
  dial: Dial;
  doc?: Document;
  lang?: Lang;
  notify?: Notify;
  askPermission?: () => void;
  keys?: Keys;
  onKeyNotKept?: () => void;
  onKeyTrouble?: (trouble: KeyTrouble) => void;
  opener?: (url: string) => Promise<boolean>;
  autostart?: (retry?: boolean) => Promise<Autostart | null>;
  onEvent?: (e: ServerEnvelope) => void;
  frame?: Frame;
  games?: GameApi;
};

export type Pending = { key: number; name: string; size: number; mime: string; view: AttachmentView | null; preview: string | null; error: Text | null };

export type Draft = { text: string; pending: Pending[] };

type Outgoing = { message: ScreenMessage; draft: Draft; conversation: number | null; timer: ReturnType<typeof setTimeout> };

export type ToastInput = { tone?: ToastTone; title: string; body?: string; action?: ToastItem["action"]; ttl?: number };

export type Ui = {
  lang: Lang;
  connections: ConnectionChoice[];
  busyLogin: boolean;
  switching: boolean;
  pending: Pending[];
  setup: SetupView | null;
  local: boolean | null;
  retryAt: number | null;
  listReady: boolean;
  listError: Text | null;
  searching: boolean;
  renaming: number | null;
  removing: number | null;
  settingsOpen: boolean;
  langSaving: boolean;
  langError: string | null;
  activityOpen: boolean;
  settingsTab: string | null;
  setupFocus: number | null;
  setupEdit: boolean;
  draft: string;
  loadingMessages: boolean;
  messagesFailed: boolean;
  toasts: ToastItem[];
  sending: boolean;
  keyPerson: boolean | null;
  editingSpeaker: boolean;
  dictationOff: string | null;
  dictationError: string | null;
  netOff: boolean;
};

export function paired(list: MessageView[]): MessageView[] {
  const firstAnswer = new Map<string, number>();
  for (const m of list) if (m.role === "agent" && m.job_id && !firstAnswer.has(m.job_id)) firstAnswer.set(m.job_id, m.seq);
  if (!firstAnswer.size) return list;
  const held = new Map<string, MessageView[]>();
  const out: MessageView[] = [];
  let moved = false;
  for (const m of list) {
    const answer = m.role === "person" && m.job_id ? firstAnswer.get(m.job_id) : undefined;
    if (answer !== undefined && answer > m.seq && list.some((x) => x.seq > m.seq && x.seq < answer && x.role === "agent")) {
      held.set(m.job_id!, [...(held.get(m.job_id!) ?? []), m]);
      moved = true;
      continue;
    }
    if (m.role === "agent" && m.job_id && held.has(m.job_id)) {
      out.push(...held.get(m.job_id)!);
      held.delete(m.job_id);
    }
    out.push(m);
  }
  for (const rest of held.values()) out.push(...rest);
  return moved ? out : list;
}

function systemNotify(doc: Document): Notify {
  return (title, body) => {
    const w = doc.defaultView as (Window & { Notification?: typeof Notification }) | null;
    const N = w?.Notification;
    if (N && N.permission === "granted") new N(title, { body });
  };
}

function systemPermission(doc: Document): () => void {
  return () => {
    const w = doc.defaultView as (Window & { Notification?: typeof Notification }) | null;
    const N = w?.Notification;
    if (N && N.permission === "default") void N.requestPermission();
  };
}

function defaultFrame(doc: Document): Frame {
  return (run) => {
    const w = doc.defaultView;
    if (!w || doc.hidden || typeof w.requestAnimationFrame !== "function") setTimeout(run, 0);
    else w.requestAnimationFrame(() => run());
  };
}

function storedLang(doc: Document): Lang | null {
  try {
    const v = doc.defaultView?.localStorage.getItem(LANG_KEY);
    return v === "tr" || v === "en" ? v : null;
  } catch {
    return null;
  }
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class PanelController {
  readonly state: State;
  ui: Ui;
  readonly doc: Document;
  private deps: Deps;
  private wire: Wire | null = null;
  private listeners = new Set<() => void>();
  private queue: ServerEnvelope[] = [];
  private scheduled = false;
  private frame: Frame;
  private nextKey = 1;
  private asked = false;
  private failedImages = new Set<number>();
  private unsentImages: ScreenMessage[] = [];
  private told = new Set<number>();
  private announced = new Set<number>();
  private chosen = false;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private offlineTimer: ReturnType<typeof setTimeout> | null = null;
  private offlineTries = 0;
  private lockedTimer: ReturnType<typeof setTimeout> | null = null;
  private idsCache: { from: MessageView[]; ids: number[]; byId: Map<number, MessageView> } = { from: [], ids: [], byId: new Map() };
  private queuedIdsCache: number[] = [];
  private rowsCache: { from: number[]; rows: Row[] } = { from: [], rows: [] };
  private nextToast = 1;
  private sendingTimer: ReturnType<typeof setTimeout> | null = null;
  private recountTimer: ReturnType<typeof setTimeout> | null = null;
  private composer: HTMLTextAreaElement | null = null;
  private snapshots = 0;
  private drafts = new Map<number | null, Draft>();
  private outbox = new Map<string, Outgoing>();
  private reopening = new Set<number>();
  private recovering: Promise<void> | null = null;
  alerts: Alerts = { waiting: true, triggers: true, proactive: true, robots: true };

  constructor(deps: Deps) {
    this.deps = deps;
    this.doc = deps.doc ?? document;
    this.frame = deps.frame ?? defaultFrame(this.doc);
    this.state = fresh();
    this.ui = {
      lang: deps.lang ?? storedLang(this.doc) ?? detect(this.doc.defaultView?.navigator),
      connections: [],
      busyLogin: false,
      switching: false,
      pending: [],
      setup: null,
      local: null,
      retryAt: null,
      listReady: false,
      listError: null,
      searching: false,
      renaming: null,
      removing: null,
      settingsOpen: false,
      langSaving: false,
      langError: null,
      activityOpen: false,
      settingsTab: null,
      setupFocus: null,
      setupEdit: false,
      draft: "",
      loadingMessages: false,
      messagesFailed: false,
      toasts: [],
      sending: false,
      keyPerson: null,
      editingSpeaker: false,
      dictationOff: null,
      dictationError: null,
      netOff: this.doc.defaultView?.navigator?.onLine === false,
    };
    this.doc.documentElement.lang = this.ui.lang;
    this.doc.addEventListener("visibilitychange", () => {
      this.say({ type: "visibility", visible: !this.doc.hidden });
      if (!this.doc.hidden && this.state.selected !== null) this.markRead(this.state.selected);
    });
    const win = this.doc.defaultView;
    win?.addEventListener?.("online", () => this.netBack());
    win?.addEventListener?.("offline", () => this.patch({ netOff: true }));
  }

  private netBack(): void {
    this.patch({ netOff: false });
    if (this.state.phase === "missing") this.retryNow();
    else this.wire?.retry?.();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private patch(next: Partial<Ui>): void {
    this.ui = { ...this.ui, ...next };
    this.emit();
  }

  get opener(): ((url: string) => Promise<boolean>) | null {
    return this.deps.opener ?? null;
  }

  get api(): Api {
    return this.deps.api;
  }

  tr(key: Parameters<typeof t>[1], vars?: Record<string, string | number>): string {
    return t(this.ui.lang, key, vars);
  }

  now(): number {
    return Date.now() + this.state.offset;
  }

  messageIds(): number[] {
    const list = this.state.messages;
    if (list === this.idsCache.from) return this.idsCache.ids;
    const ids = paired(list).map((m) => m.message_id);
    const byId = new Map(list.map((m) => [m.message_id, m] as const));
    this.idsCache = { from: list, ids: sameIds(ids, this.idsCache.ids) ? this.idsCache.ids : ids, byId };
    return this.idsCache.ids;
  }

  message(id: number): MessageView | undefined {
    this.messageIds();
    return this.idsCache.byId.get(id);
  }

  queuedIds(): number[] {
    const ids = this.state.chat.queued.map((m) => m.message_id);
    if (!sameIds(ids, this.queuedIdsCache)) this.queuedIdsCache = ids;
    return this.queuedIdsCache;
  }

  messageRows(): Row[] {
    const ids = this.messageIds();
    if (ids === this.rowsCache.from) return this.rowsCache.rows;
    const rows: Row[] = [];
    let prev: MessageView | undefined;
    let prevRow: Extract<Row, { kind: "message" }> | undefined;
    for (const id of ids) {
      const m = this.idsCache.byId.get(id)!;
      const day = dayKey(m.created_at);
      const head = !prev || prev.role !== m.role || dayKey(prev.created_at) !== day || m.created_at - prev.created_at > GROUP_MS || (m.role === "agent" && prev.job_id !== m.job_id);
      if (head && prevRow) prevRow.tail = true;
      if (!prev || dayKey(prev.created_at) !== day) rows.push({ kind: "day", key: day, at: m.created_at });
      prevRow = { kind: "message", id, head, tail: false };
      rows.push(prevRow);
      prev = m;
    }
    if (prevRow) prevRow.tail = true;
    this.rowsCache = { from: ids, rows };
    return rows;
  }

  toast(input: ToastInput): number {
    const id = this.nextToast++;
    const item: ToastItem = { id, tone: input.tone ?? "default", title: input.title, body: input.body, action: input.action, ttl: input.ttl ?? TOAST_MS };
    this.patch({ toasts: [...this.ui.toasts.slice(-2), item] });
    return id;
  }

  dismissToast = (id: number): void => {
    if (!this.ui.toasts.some((t) => t.id === id)) return;
    this.patch({ toasts: this.ui.toasts.filter((t) => t.id !== id) });
  };

  imageFailed(attachment_id: number, stalled: boolean): void {
    if (this.failedImages.has(attachment_id)) return;
    this.failedImages.add(attachment_id);
    const asked = this.deps.api.attachmentStatus?.(attachment_id) ?? Promise.resolve(null);
    void asked
      .catch(() => null)
      .then((status) => {
        const report: ScreenMessage = { type: "image_failed", attachment_id, status, stalled };
        if (!this.say(report)) this.unsentImages.push(report);
      });
  }

  private say(message: ScreenMessage): boolean {
    return this.wire?.send(message) ?? false;
  }

  private nonce(): string {
    const bytes = new Uint8Array(16);
    const crypto = this.doc.defaultView?.crypto ?? globalThis.crypto;
    if (crypto?.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  private clearOutbox(): void {
    for (const o of this.outbox.values()) clearTimeout(o.timer);
    this.outbox.clear();
  }

  private delivered(nonce: string): void {
    const o = this.outbox.get(nonce);
    if (!o) return;
    clearTimeout(o.timer);
    this.outbox.delete(nonce);
  }

  private giveBack(nonce: string): boolean {
    const o = this.outbox.get(nonce);
    if (!o) return false;
    clearTimeout(o.timer);
    this.outbox.delete(nonce);
    const { text, pending } = o.draft;
    if (o.conversation === this.state.selected) {
      if (this.ui.draft.trim() || this.ui.pending.length) return true;
      this.ui = { ...this.ui, draft: text, pending };
    } else if (!this.drafts.has(o.conversation)) this.drafts.set(o.conversation, { text, pending });
    if (o.conversation === null && this.state.selected === null) this.state.waitingFresh = false;
    return true;
  }

  private undelivered(nonce: string): void {
    if (!this.giveBack(nonce)) return;
    this.doneSending(false);
    this.toast({ tone: "error", title: this.tr("sendLost"), body: this.tr("sendLostBody"), ttl: 10_000 });
  }

  async start(): Promise<void> {
    this.clearOffline();
    this.state.phase = "checking";
    this.emit();
    try {
      const signed = await this.deps.api.session();
      this.offlineTries = 0;
      void this.loadSetup();
      if (signed === true) this.open();
      else {
        const quiet = await this.signInQuietly();
        if (quiet !== true) await this.toLogin(quiet ?? (signed === false ? null : signed));
      }
    } catch {
      this.offline();
    }
  }

  private offline(): void {
    this.wire?.close();
    this.wire = null;
    this.state.phase = "missing";
    const wait = OFFLINE_RETRY_MS[Math.min(this.offlineTries++, OFFLINE_RETRY_MS.length - 1)];
    this.clearOffline();
    this.offlineTimer = setTimeout(() => void this.start(), wait);
    this.patch({ retryAt: Date.now() + wait });
  }

  private clearOffline(): void {
    if (this.offlineTimer) clearTimeout(this.offlineTimer);
    this.offlineTimer = null;
  }

  retryNow(): void {
    this.offlineTries = 0;
    void this.start();
  }

  dispose(): void {
    this.clearOutbox();
    if (this.sendingTimer) clearTimeout(this.sendingTimer);
    if (this.recountTimer) clearTimeout(this.recountTimer);
    this.clearOffline();
    this.clearLocked();
    this.wire?.close();
    if (this.searchTimer) clearTimeout(this.searchTimer);
  }

  private clearLocked(): void {
    if (this.lockedTimer) clearTimeout(this.lockedTimer);
    this.lockedTimer = null;
  }

  private waitForSignIn(connection_id: number, api_key: string): void {
    this.clearLocked();
    this.lockedTimer = setTimeout(() => void this.signInOnceOpen(connection_id, api_key), LOCKED_RETRY_MS);
  }

  private async signInOnceOpen(connection_id: number, api_key: string): Promise<void> {
    this.lockedTimer = null;
    if (this.state.phase !== "login" || this.state.loginError?.code !== LOCKED_CODE || this.ui.busyLogin) return;
    try {
      await this.deps.api.login({ connection_id, api_key });
    } catch (e) {
      if (this.state.phase !== "login" || this.state.loginError?.code !== LOCKED_CODE) return;
      if (e instanceof ApiError && e.text && e.text.code !== LOCKED_CODE) {
        this.state.loginError = e.text;
        this.emit();
        return;
      }
      this.waitForSignIn(connection_id, api_key);
      return;
    }
    this.signedIn(connection_id, api_key);
  }

  private signedIn(connection_id: number, api_key: string): void {
    rememberConnection(this.doc.defaultView, connection_id);
    this.ui = { ...this.ui, switching: false };
    void this.deps.keys?.store(connection_id, api_key).catch(() => this.deps.onKeyNotKept?.());
    this.patch({ busyLogin: false });
    if (this.ui.local) void this.loadSetup();
    this.open();
  }

  async loadSetup(): Promise<void> {
    try {
      const setup = await this.deps.api.setup();
      this.patch({ setup, local: setup !== null });
    } catch {
      this.patch({ local: false });
    }
  }

  private async signInQuietly(): Promise<true | Text | null> {
    const keys = this.deps.keys;
    const connection_id = lastConnection(this.doc.defaultView);
    if (!keys || connection_id === null) return null;
    const api_key = await keys.read(connection_id).catch(() => {
      this.deps.onKeyTrouble?.("keyNotRead");
      return null;
    });
    startup().mark("key");
    if (!api_key) return null;
    try {
      await this.deps.api.login({ connection_id, api_key });
      this.open();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.text?.code === LOCKED_CODE) this.waitForSignIn(connection_id, api_key);
      return e instanceof ApiError ? e.text : null;
    }
  }

  private forgetKey(reason: Text | null): void {
    const connection_id = lastConnection(this.doc.defaultView);
    if (!reason || !FORGET_KEY_CODES.includes(reason.code) || connection_id === null) return;
    void this.deps.keys?.clear(connection_id).catch(() => this.deps.onKeyTrouble?.("keyNotCleared"));
  }

  private forget(): void {
    const { phase, socket } = this.state;
    Object.assign(this.state, fresh(), { phase, socket });
    this.chosen = false;
    this.snapshots = 0;
    if (this.sendingTimer) clearTimeout(this.sendingTimer);
    this.sendingTimer = null;
    this.clearOutbox();
    this.reopening.clear();
    this.clearDrafts();
    this.ui = { ...this.ui, activityOpen: false, pending: [], draft: "", renaming: null, removing: null, listReady: false, listError: null, searching: false, loadingMessages: false, messagesFailed: false, toasts: [], sending: false, keyPerson: null, editingSpeaker: false };
    forgetPreviews();
  }

  private moved(): void {
    const s = this.state;
    s.conversations = [];
    s.total = 0;
    s.nextOffset = null;
    s.selected = null;
    s.messages = [];
    s.olderOffset = null;
    s.waitingFresh = false;
    this.chosen = false;
    this.clearDrafts();
    this.ui = { ...this.ui, renaming: null, removing: null, listReady: false, pending: [], draft: "" };
  }

  private async resync(): Promise<void> {
    this.state.collectiveEpoch += 1;
    this.emit();
    await this.loadList(false);
    const id = this.state.selected;
    if (id === null) return;
    try {
      const page = await this.deps.api.messages(id, 0);
      if (this.state.selected !== id) return;
      let list = this.state.messages;
      for (const m of page.messages) list = upsertMessage(list, m);
      this.state.messages = list;
      if (this.state.olderOffset === null || (page.next_offset !== null && page.next_offset > this.state.olderOffset)) this.state.olderOffset = page.next_offset;
      this.emit();
    } catch (e) {
      this.fail(e);
    }
  }

  private sessionLost(given: Text | null): Promise<void> {
    if (!this.recovering) {
      this.recovering = this.recover(given).finally(() => {
        this.recovering = null;
      });
    }
    return this.recovering;
  }

  private async recover(given: Text | null): Promise<void> {
    const reason = this.signOutReason(given);
    if (reason && SIGN_OUT_CODES.includes(reason.code)) return this.toLogin(reason);
    this.wire?.close();
    this.wire = null;
    const quiet = await this.signInQuietly();
    if (quiet === true) return;
    await this.toLogin(quiet ?? reason);
  }

  private signOutReason(reason: Text | null): Text | null {
    if (reason && SIGN_OUT_CODES.includes(reason.code)) return reason;
    const world = this.state.world;
    if (world && !world.open && world.reason && SIGN_OUT_CODES.includes(world.reason.code)) return world.reason;
    return reason;
  }

  async toLogin(given: Text | null): Promise<void> {
    const reason = this.signOutReason(given);
    this.forgetKey(reason);
    this.wire?.close();
    this.wire = null;
    this.forget();
    this.state.phase = "login";
    this.state.loginError = reason;
    this.emit();
    startup().mark("login");
    try {
      const connections = await this.deps.api.connections();
      this.patch({ connections });
    } catch {
      this.offline();
    }
  }

  async signOut(switching = false): Promise<void> {
    const connection_id = this.state.connection?.connection_id ?? lastConnection(this.doc.defaultView);
    if (connection_id !== null) rememberConnection(this.doc.defaultView, connection_id);
    await this.deps.api.logout().catch(() => {});
    if (this.deps.keys) await forgetKept(this.doc.defaultView, this.deps.keys, (t) => this.deps.onKeyTrouble?.(t));
    if (connection_id !== null) rememberConnection(this.doc.defaultView, connection_id);
    await this.toLogin(null);
    this.patch({ switching });
    if (!switching) this.toast({ tone: "success", title: this.tr("signedOut") });
  }

  async refreshConnections(): Promise<void> {
    try {
      const connections = await this.deps.api.connections();
      this.patch({ connections });
    } catch {
      return;
    }
  }

  async login(connection_id: number, api_key: string): Promise<void> {
    if (this.ui.busyLogin) return;
    this.clearLocked();
    this.state.loginError = null;
    this.patch({ busyLogin: true });
    try {
      await this.deps.api.login({ connection_id, api_key: api_key.trim() });
      this.signedIn(connection_id, api_key.trim());
    } catch (e) {
      this.state.loginError = e instanceof ApiError ? e.text : null;
      if (!this.state.loginError) {
        this.patch({ busyLogin: false });
        this.offline();
        return;
      }
      if (this.state.loginError.code === LOCKED_CODE) this.waitForSignIn(connection_id, api_key.trim());
      this.patch({ busyLogin: false });
    }
  }

  private open(): void {
    this.clearLocked();
    this.wire?.close();
    this.state.phase = "open";
    this.state.loginError = null;
    this.chosen = false;
    this.snapshots = 0;
    this.emit();
    startup().mark("signed_in");
    this.wire = this.deps.dial(
      (env) => this.receive(env),
      (s) => this.socketState(s),
    );
    void this.loadList(false);
    void this.deps.api.preferences().then(
      (p) => {
        if (p?.language && p.language !== this.ui.lang && !storedLang(this.doc)) this.setLang(p.language, false);
        if (p?.alerts) this.alerts = { ...p.alerts };
      },
      () => {},
    );
    void this.deps.api.settings().then(
      (s) => {
        if (s?.body !== undefined) character.apply({ body: s.body }, { gender: s.gender ?? null });
        if (s?.looks) character.serve(s.looks);
        const connection = lastConnection(this.doc.defaultView);
        if (s?.shown_body && connection !== null) rememberBody(this.doc.defaultView, connection, s.shown_body);
        this.patch({ keyPerson: s?.key_person === true });
      },
      () => this.patch({ keyPerson: false }),
    );
  }

  editSpeaker = (on: boolean): void => {
    this.patch({ editingSpeaker: on });
  };

  speakerOf(id: number | null): { name: string; source: SpeakerSource } | null {
    const view = id === null ? undefined : this.state.conversations.find((c) => c.conversation_id === id);
    return view?.speaker ? { name: view.speaker, source: view.speaker_source ?? "agent" } : null;
  }

  private adopt(view: ConversationView): void {
    const s = this.state;
    if (!s.conversations.some((c) => c.conversation_id === view.conversation_id)) {
      s.conversations = [view, ...s.conversations];
      s.total += 1;
    }
    s.selected = view.conversation_id;
    s.messages = [];
    s.olderOffset = null;
    s.waitingFresh = false;
    this.chosen = true;
    this.say({ type: "conversation_open", conversation_id: view.conversation_id });
  }

  private placeConversation(view: ConversationView): void {
    this.state.conversations = this.state.conversations.map((c) => (c.conversation_id === view.conversation_id ? view : c));
  }

  setSpeaker = (name: string | null): Promise<boolean> => this.setSpeakerFor(this.state.selected, name);

  setSpeakerFor = async (given: number | null, name: string | null): Promise<boolean> => {
    const clean = name?.trim().replace(/\s+/g, " ") || null;
    let id = given;
    const before = this.state.conversations.find((c) => c.conversation_id === id);
    try {
      if (id === null) {
        const made = await this.deps.api.createConversation();
        this.adopt(made);
        id = made.conversation_id;
      }
      const target = id;
      this.state.conversations = this.state.conversations.map((c) => (c.conversation_id === target ? { ...c, speaker: clean, speaker_source: clean ? "person" : null } : c));
      this.patch({ editingSpeaker: false });
      this.placeConversation(await this.deps.api.setSpeaker(target, clean));
      this.emit();
      return true;
    } catch {
      if (before) this.placeConversation(before);
      this.toast({ tone: "error", title: this.tr("speakerFailed") });
      return false;
    }
  };

  private socketState(s: SocketState): void {
    this.state.socket = s;
    if (s === "open") this.say({ type: "visibility", visible: !this.doc.hidden });
    if (s === "open" && this.state.selected !== null) this.say({ type: "conversation_open", conversation_id: this.state.selected });
    if (s === "open") for (const o of this.outbox.values()) this.say(o.message);
    if (s === "open") this.unsentImages = this.unsentImages.filter((m) => !this.say(m));
    if (s === "closed" && this.queue.length) this.flush();
    if (s === "closed" && this.state.phase === "open") {
      void this.deps.api.session().then(
        (signed) => {
          if (signed !== true && this.state.phase === "open") void this.sessionLost(signed === false ? null : signed);
        },
        () => {},
      );
    }
    this.emit();
  }

  private dressedOnce = false;

  private redress(): void {
    void this.deps.api.settings().then(
      (s) => {
        if (s?.body !== undefined) character.apply({ body: s.body }, { gender: s.gender ?? null });
        if (s?.looks) character.serve(s.looks);
      },
      () => {},
    );
  }

  receive(env: ServerEnvelope): void {
    this.queue.push(env);
    if (this.scheduled) return;
    this.scheduled = true;
    this.frame(() => this.flush());
  }

  flush(): void {
    this.scheduled = false;
    const batch = this.queue.splice(0);
    if (!batch.length) return;
    let changed = false;
    for (const env of batch) {
      this.deps.onEvent?.(env);
      if (env.event.type === "activity_state" && env.event.activity === "wardrobe" && (env.event.status === "done" || env.event.status === "cut")) this.redress();
      if (env.event.type === "snapshot" && this.dressedOnce) this.redress();
      if (env.event.type === "snapshot") this.dressedOnce = true;
      if (this.ui.sending && (env.event.type === "message" || env.event.type === "chat_state" || env.event.type === "refused" || env.event.type === "conversation")) {
        this.doneSending(false);
        changed = true;
      }
      const fx = apply(this.state, env, this.doc.hidden);
      const ev = env.event;
      if (ev.type === "sent") this.delivered(ev.nonce);
      if (ev.type === "refused" && ev.nonce && this.giveBack(ev.nonce)) changed = true;
      if (ev.type === "message") this.reopening.delete(ev.conversation_id);
      if (fx.reopen !== undefined && !this.reopening.has(fx.reopen) && this.say({ type: "conversation_open", conversation_id: fx.reopen })) this.reopening.add(fx.reopen);
      if (fx.snapshot) this.say({ type: "snapshot" });
      if (fx.read !== undefined) this.say({ type: "read", conversation_id: fx.read });
      if (fx.moved) this.moved();
      if (fx.resync && (fx.moved || ++this.snapshots > 1)) void this.resync();
      if (fx.notify) this.announce(fx.notify);
      if (fx.signOut !== undefined) {
        this.queue.length = 0;
        void this.sessionLost(fx.signOut);
        return;
      }
      const e = env.event;
      const view = e.type === "world_state" ? e : e.type === "snapshot" ? e.world : null;
      if (view && typeof view.key_person === "boolean" && view.key_person !== this.ui.keyPerson) {
        this.ui = { ...this.ui, keyPerson: view.key_person, editingSpeaker: view.key_person ? false : this.ui.editingSpeaker };
        changed = true;
      }
      if (e.type === "message" && e.role === "agent" && e.status === "done" && e.conversation_id !== this.state.selected && !this.told.has(e.message_id) && this.snapshots > 0) {
        this.told.add(e.message_id);
        this.tellWrote(e.conversation_id, e.text);
        changed = true;
      }
      if (e.type === "conversation" || e.type === "conversation_gone" || e.type === "messages_removed" || (e.type === "message" && e.role !== "person" && e.status !== "streaming" && e.status !== "queued")) this.recount();
      if (e.type === "conversation_gone") {
        this.dropDraft(e.conversation_id);
        if (this.ui.removing === e.conversation_id) this.ui = { ...this.ui, removing: null };
      }
      if (fx.changed.size) changed = true;
    }
    if (changed) this.emit();
  }

  private announce(n: NonNullable<ReturnType<typeof apply>["notify"]>): void {
    if (n.kind === "engram" && !this.ui.keyPerson) return;
    const allowed = n.kind === "approval" ? this.alerts.waiting : n.kind === "trigger" ? this.alerts.triggers : n.kind === "robots" ? this.alerts.robots : this.alerts.proactive;
    if (!allowed) return;
    if (n.message !== undefined) {
      if (this.announced.has(n.message)) return;
      this.announced.add(n.message);
    }
    const notify = this.deps.notify ?? systemNotify(this.doc);
    const name = nameOf(this);
    const title = name || (n.kind === "wrote" ? this.tr("notifyWrote", { name: this.tr("agent") }) : this.tr("agent"));
    const body = plain(n.body).replace(/\s+/g, " ").trim().slice(0, 160);
    if (n.kind === "approval") notify(title, this.tr("notifyApproval", { tool: toolLabel(n.body, this.ui.lang) }));
    else if (n.kind === "trigger") notify(title, n.title ? this.tr("notifyTrigger", { title: n.title, body }) : this.tr("notifyTriggerPlain", { body }), n.conversation);
    else if (n.kind === "robots") notify(title, this.tr("notifyRobots", { n: n.count ?? 1 }), n.conversation);
    else if (n.kind === "engram") notify(n.title ? this.tr("notifyEngram", { name: n.title }) : title, body, n.conversation);
    else notify(title, body, n.conversation);
  }

  setLang(lang: Lang, save = true): void {
    this.doc.documentElement.lang = lang;
    try {
      this.doc.defaultView?.localStorage.setItem(LANG_KEY, lang);
    } catch {
      void 0;
    }
    this.patch({ lang, langError: null });
    if (save && this.state.phase === "open") void this.saveLang(lang);
  }

  private async saveLang(lang: Lang): Promise<void> {
    this.patch({ langSaving: true });
    try {
      await this.deps.api.changePreferences({ language: lang });
      this.patch({ langSaving: false });
    } catch (e) {
      const why = t(this.ui.lang, "languageSaveWhy", { reason: problemText(this.ui.lang, e) });
      this.patch({ langSaving: false, langError: why });
      if (!this.ui.settingsOpen) this.toast({ tone: "error", title: t(this.ui.lang, "languageSaveFailed"), body: why });
    }
  }

  setQuery(query: string): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.state.query = query.trim();
      void this.loadList(false);
    }, SEARCH_DEBOUNCE_MS);
  }

  setSort(sort: Sort): void {
    this.state.sort = sort;
    void this.loadList(false);
  }

  async loadList(more: boolean): Promise<void> {
    const s = this.state;
    const offset = more ? (s.nextOffset ?? 0) : 0;
    if (!more) this.patch({ searching: this.ui.listReady });
    try {
      const page = await this.deps.api.conversations({ query: s.query || undefined, sort: s.sort, offset });
      s.conversations = more ? [...s.conversations, ...page.conversations.filter((c) => !s.conversations.some((k) => k.conversation_id === c.conversation_id))] : page.conversations;
      s.total = page.total;
      if (!more) resetUnread(s, page.unread ?? 0, page.conversations);
      else for (const c of page.conversations) if (!s.seenUnread.has(c.conversation_id)) s.seenUnread.set(c.conversation_id, c.unread);
      if (s.selected !== null && !this.doc.hidden) this.markRead(s.selected, false);
      s.nextOffset = page.next_offset;
      this.ui = { ...this.ui, listReady: true, listError: null, searching: false };
      if (!more && s.selected === null && !s.query && page.conversations.length && !s.waitingFresh && s.messages.length === 0 && !this.chosen) {
        this.chosen = true;
        this.emit();
        await this.select(page.conversations[0].conversation_id);
        return;
      }
      this.emit();
    } catch (e) {
      this.ui = { ...this.ui, searching: false, listError: e instanceof ApiError ? e.text : { code: "internal", tr: t("tr", "listFailed"), en: t("en", "listFailed") } };
      this.fail(e);
    }
  }

  fail(e: unknown): void {
    if (e instanceof ApiError && e.status === 401) {
      if (this.queue.length) this.flush();
      if (this.state.phase === "open") void this.sessionLost(e.text);
      return;
    }
    this.state.notice = e instanceof ApiError ? e.text : null;
    this.emit();
  }

  private tellWrote(conversation: number, text: string): void {
    const own = this.state.conversations.find((x) => x.conversation_id === conversation)?.self_started ?? false;
    const preview = text.replace(/\s+/g, " ").trim();
    this.toast({
      tone: "info",
      title: this.tr(own ? "wroteOnItsOwn" : "notifyWrote", { name: agentOf(this) }),
      body: preview.length > 140 ? `${preview.slice(0, 139)}…` : preview || undefined,
      action: { label: this.tr("openChat"), run: () => void this.select(conversation) },
    });
  }

  private clearDrafts(): void {
    for (const d of this.drafts.values()) for (const p of d.pending) revoke(this.doc, p.preview);
    for (const p of this.ui.pending) revoke(this.doc, p.preview);
    this.drafts.clear();
  }

  dropDraft(id: number): void {
    const kept = this.drafts.get(id);
    if (!kept) return;
    for (const p of kept.pending) revoke(this.doc, p.preview);
    this.drafts.delete(id);
  }

  hasDraft(id: number | null): boolean {
    return this.drafts.has(id);
  }

  private swapDraft(from: number | null, to: number | null): void {
    if (from === to) return;
    const text = this.ui.draft;
    const pending = this.ui.pending;
    if (text.trim() || pending.length) this.drafts.set(from, { text, pending });
    else this.drafts.delete(from);
    const next = this.drafts.get(to) ?? { text: "", pending: [] };
    this.drafts.delete(to);
    this.ui = { ...this.ui, draft: next.text, pending: next.pending };
  }

  draftOf(id: number | null): Draft {
    if (id === this.state.selected) return { text: this.ui.draft, pending: this.ui.pending };
    return this.drafts.get(id) ?? { text: "", pending: [] };
  }

  private updatePending(owner: number | null, change: (list: Pending[]) => Pending[]): void {
    if (owner === this.state.selected) {
      this.patch({ pending: change(this.ui.pending) });
      return;
    }
    const kept = this.drafts.get(owner);
    if (!kept) return;
    const pending = change(kept.pending);
    if (!pending.length && !kept.text.trim()) this.drafts.delete(owner);
    else this.drafts.set(owner, { ...kept, pending });
    this.emit();
  }

  async select(id: number | null): Promise<void> {
    const s = this.state;
    this.chosen = true;
    this.swapDraft(s.selected, id);
    s.selected = id;
    s.messages = [];
    s.olderOffset = null;
    s.waitingFresh = false;
    this.patch({ renaming: null, editingSpeaker: false, loadingMessages: id !== null, messagesFailed: false });
    if (id === null) return;
    try {
      const page = await this.deps.api.messages(id, 0);
      if (s.selected !== id) return;
      let list: MessageView[] = [];
      for (const m of [...s.messages, ...page.messages]) list = upsertMessage(list, m);
      s.messages = list;
      s.olderOffset = page.next_offset;
      this.say({ type: "conversation_open", conversation_id: id });
      this.markRead(id, false);
      this.patch({ loadingMessages: false });
    } catch (e) {
      this.ui = { ...this.ui, loadingMessages: false, messagesFailed: true };
      this.fail(e);
    }
  }

  recount(): void {
    if (this.recountTimer) clearTimeout(this.recountTimer);
    this.recountTimer = setTimeout(() => {
      this.recountTimer = null;
      if (this.state.phase !== "open") return;
      this.deps.api.conversations({ offset: 0, limit: 1 }).then(
        (page) => {
          if (page.unread === undefined || page.unread === this.state.unread) return;
          this.state.unread = page.unread;
          this.emit();
        },
        () => undefined,
      );
    }, RECOUNT_MS);
  }

  markRead(id: number, announce = true): void {
    const s = this.state;
    const at = s.conversations.findIndex((c) => c.conversation_id === id);
    const unread = at >= 0 ? s.conversations[at].unread : s.seenUnread.get(id) === true;
    if (!unread) return;
    this.say({ type: "read", conversation_id: id });
    if (at >= 0) s.conversations = s.conversations.map((c, i) => (i === at ? { ...c, unread: false } : c));
    noteUnread(s, id, false);
    if (announce) this.emit();
  }

  waitingIn(id: number): number {
    return this.state.approvals.filter((a) => a.conversation_id === id).length;
  }

  async loadOlder(): Promise<void> {
    const s = this.state;
    if (s.selected === null || s.olderOffset === null) return;
    const id = s.selected;
    try {
      const page = await this.deps.api.messages(id, s.olderOffset);
      if (s.selected !== id) return;
      let list = s.messages;
      for (const m of page.messages) list = upsertMessage(list, m);
      s.messages = list;
      s.olderOffset = page.next_offset;
      this.emit();
    } catch (e) {
      this.fail(e);
    }
  }

  async retry(id: number): Promise<void> {
    try {
      await this.deps.api.retry(id);
    } catch (e) {
      this.fail(e);
    }
  }

  startRename(id: number): void {
    if (this.state.selected !== id) void this.select(id);
    this.patch({ renaming: id });
  }

  cancelRename(): void {
    this.patch({ renaming: null });
  }

  async rename(id: number, title: string): Promise<void> {
    const clean = title.trim().replace(/\s+/g, " ");
    if (!clean) return;
    const before = this.state.conversations;
    this.state.conversations = before.map((c) => (c.conversation_id === id ? { ...c, title: clean } : c));
    this.patch({ renaming: null });
    try {
      const view = await this.deps.api.rename(id, clean);
      this.state.conversations = this.state.conversations.map((c) => (c.conversation_id === id ? view : c));
      this.emit();
    } catch (e) {
      this.state.conversations = this.state.conversations.map((c) => (c.conversation_id === id ? (before.find((b) => b.conversation_id === id) ?? c) : c));
      this.fail(e);
    }
  }

  askRemove(id: number | null): void {
    if (id !== null && this.state.conversations.some((c) => c.conversation_id === id)) this.patch({ removing: id });
  }

  cancelRemove(): void {
    this.patch({ removing: null });
  }

  async remove(id: number): Promise<void> {
    const s = this.state;
    const at = s.conversations.findIndex((c) => c.conversation_id === id);
    try {
      await this.deps.api.remove(id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) void this.sessionLost(e.text);
      throw e;
    }
    this.dropDraft(id);
    if (s.conversations.some((c) => c.conversation_id === id)) {
      s.conversations = s.conversations.filter((c) => c.conversation_id !== id);
      s.total = Math.max(0, s.total - 1);
    }
    if (s.selected === id) {
      const next = s.conversations[Math.min(Math.max(at, 0), s.conversations.length - 1)];
      void this.select(next ? next.conversation_id : null);
    }
    this.patch({ removing: null });
  }

  dismissNotice(): void {
    this.state.notice = null;
    this.emit();
  }

  toggleActivity(open = !this.ui.activityOpen): void {
    this.patch({ activityOpen: open });
  }

  async autostart(retry = false): Promise<Autostart | null> {
    return (await this.deps.autostart?.(retry).catch(() => null)) ?? null;
  }

  get keyPlace(): KeyPlace | null {
    return this.deps.keys?.place ?? null;
  }

  showBodyOf(connection_id: number, engram: EngramView | null): void {
    if (this.state.phase !== "login") return;
    const body = rememberedBody(this.doc.defaultView, connection_id) ?? engram?.body ?? null;
    if (body) character.apply({ body });
  }

  async storedKey(connection_id: number): Promise<string | null> {
    return (
      (await this.deps.keys?.read(connection_id).catch(() => {
        this.deps.onKeyTrouble?.("keyNotRead");
        return null;
      })) ?? null
    );
  }

  openSetup(connection_id: number | null, edit = false): void {
    this.patch({ setupFocus: connection_id, setupEdit: edit });
    this.openSettings("connections");
  }

  async signInSaved(connection_id: number): Promise<void> {
    const key = await this.storedKey(connection_id);
    if (key) await this.login(connection_id, key);
  }

  openSettings(tab: string | null = null): void {
    this.patch({ settingsOpen: true, settingsTab: tab });
    if (this.ui.local) void this.loadSetup();
  }

  closeSettings(): void {
    this.patch({ settingsOpen: false, setupFocus: null, setupEdit: false });
    void this.refreshConnections();
    void this.loadSetup();
  }

  setDraft(draft: string): void {
    if (draft !== this.ui.draft) this.patch({ draft });
  }

  canAttach(): boolean {
    return this.state.phase === "open" && limitsKnown(this.state);
  }

  async attach(files: File[]): Promise<void> {
    if (!files.length) return;
    if (!this.canAttach()) {
      this.state.notice = { code: "world_not_open", tr: t("tr", "attachWait"), en: t("en", "attachWait") };
      this.emit();
      return;
    }
    const owner = this.state.selected;
    const win = this.doc.defaultView;
    const ready = win ? await Promise.all(files.map((f) => prepared(win, f).catch(() => f))) : files;
    const unshown = files.filter((f, i) => looksLikeImage(f) && !shownImage(ready[i].type)).map((f) => f.name);
    if (unshown.length) this.toast({ tone: "info", title: this.tr("imageAsFile"), body: unshown.join(", ") });
    const kept = this.draftOf(owner).pending.filter((p) => !p.error);
    const problem = fileProblem(this.state, [...kept, ...ready.map((f) => ({ size: f.size }))]);
    if (problem) {
      this.state.notice = { code: problem.key === "tooMany" ? "too_many_files" : "files_too_large", tr: t("tr", problem.key, { n: problem.n }), en: t("en", problem.key, { n: problem.n }) };
      this.emit();
      return;
    }
    const added = ready.map((f) => ({ key: this.nextKey++, name: f.name, size: f.size, mime: f.type, view: null as AttachmentView | null, preview: previewOf(this.doc, f), error: null as Text | null, file: f }));
    const chips = added.map(({ file, ...p }) => (void file, p));
    if (owner === this.state.selected) this.patch({ pending: [...this.ui.pending, ...chips] });
    else {
      const draft = this.drafts.get(owner) ?? { text: "", pending: [] };
      this.drafts.set(owner, { ...draft, pending: [...draft.pending, ...chips] });
      this.emit();
    }
    for (const p of added) {
      try {
        const view = await this.deps.api.upload(p.file);
        this.updatePending(owner, (list) => list.map((x) => (x.key === p.key ? { ...x, view } : x)));
      } catch (e) {
        const error = e instanceof ApiError && e.text ? e.text : { code: "storage" as const, tr: t("tr", "uploadFailed"), en: t("en", "uploadFailed") };
        revoke(this.doc, p.preview);
        this.updatePending(owner, (list) => list.map((x) => (x.key === p.key ? { ...x, preview: null, error } : x)));
      }
    }
  }

  clearDictationError(): void {
    if (this.ui.dictationError) this.patch({ dictationError: null });
  }

  async dictate(clip: Blob): Promise<void> {
    const owner = this.state.selected;
    let text: string;
    try {
      text = (await this.deps.api.transcribe(clip, this.ui.lang)).text.trim();
    } catch (e) {
      const known = e instanceof ApiError ? e.text : null;
      const off = known?.code === "speech_model_missing" || known?.code === "transcribe_unsupported";
      const said = known ? known[this.ui.lang] : this.tr("micFailed");
      this.patch(off ? { dictationOff: said, dictationError: null } : { dictationError: said });
      return;
    }
    if (!text) {
      this.patch({ dictationError: this.tr("micHeardNothing") });
      return;
    }
    this.patch({ dictationError: null });
    if (owner === this.state.selected) {
      const rest = this.ui.draft.trim();
      this.patch({ draft: rest ? `${rest} ${text}` : text });
      if (!this.send(false)) this.focusComposer();
      return;
    }
    const kept = this.drafts.get(owner) ?? { text: "", pending: [] };
    this.drafts.set(owner, { ...kept, text: kept.text.trim() ? `${kept.text.trim()} ${text}` : text });
  }

  unpick(key: number): void {
    revoke(this.doc, this.ui.pending.find((p) => p.key === key)?.preview ?? null);
    this.patch({ pending: this.ui.pending.filter((p) => p.key !== key) });
  }

  canSend(): boolean {
    const uploading = this.ui.pending.some((p) => !p.view && !p.error);
    const ready = this.ui.pending.some((p) => p.view);
    return this.state.socket === "open" && (this.ui.draft.trim().length > 0 || ready) && !uploading;
  }

  sendBlock(): Key | null {
    if (this.state.phase !== "open") return null;
    if (this.state.socket !== "open") return this.state.socket === "connecting" ? "blockConnecting" : "blockOffline";
    if (this.state.world && !this.state.world.open) return "blockClosed";
    if (this.ui.pending.some((p) => !p.view && !p.error)) return "blockUploading";
    return null;
  }

  send(now: boolean): boolean {
    const text = this.ui.draft.trim();
    if (!this.canSend()) return false;
    if (!this.asked) {
      this.asked = true;
      (this.deps.askPermission ?? systemPermission(this.doc))();
    }
    const s = this.state;
    const sent = this.ui.pending.filter((p) => p.view);
    const attachments = sent.map((p) => p.view!.attachment_id);
    const nonce = this.nonce();
    const message: ScreenMessage = {
      type: now && s.chat.answering ? "send_now" : "send",
      text,
      ...(s.selected !== null ? { conversation_id: s.selected } : {}),
      ...(attachments.length ? { attachments } : {}),
      nonce,
    };
    if (s.selected === null) s.waitingFresh = true;
    this.outbox.set(nonce, { message, draft: { text: this.ui.draft, pending: sent }, conversation: s.selected, timer: setTimeout(() => this.undelivered(nonce), OUTBOX.waitMs) });
    this.say(message);
    s.notice = null;
    if (this.sendingTimer) clearTimeout(this.sendingTimer);
    this.sendingTimer = setTimeout(() => this.doneSending(), SENDING_MS);
    const failed = this.ui.pending.filter((p) => p.error);
    this.patch({ draft: "", pending: failed, sending: true });
    return true;
  }

  private doneSending(announce = true): void {
    if (this.sendingTimer) clearTimeout(this.sendingTimer);
    this.sendingTimer = null;
    if (!this.ui.sending) return;
    this.ui = { ...this.ui, sending: false };
    if (announce) this.emit();
  }

  quote(text: string, from?: string): void {
    const quoted = quoteOf(text);
    const head = from ? `${this.tr("askFrom", { title: from })}\n` : "";
    const rest = this.ui.draft.trim();
    this.patch({ draft: `${head}${quoted}\n\n${rest}` });
    this.focusComposer();
  }

  startWith(text: string): void {
    const kept = this.ui.draft;
    this.ui = { ...this.ui, draft: text };
    if (this.canSend() && this.send(false)) return;
    this.patch({ draft: kept.trim() ? kept : text });
    this.focusComposer();
  }

  reuse(text: string): void {
    this.patch({ draft: text });
    this.focusComposer();
  }

  setComposer = (el: HTMLTextAreaElement | null): void => {
    this.composer = el;
  };

  focusComposer(): boolean {
    const el = this.composer;
    if (!el || !el.isConnected) return false;
    el.focus();
    const end = el.value.length;
    el.setSelectionRange?.(end, end);
    return true;
  }

  stop(): void {
    const answering = this.state.chat.answering;
    if (!answering) return;
    if (!this.say({ type: "stop", conversation_id: answering.conversation_id })) this.toast({ tone: "error", title: this.tr("stopOffline"), body: this.tr("stopOfflineBody") });
  }

  overlayOpen(): boolean {
    return this.doc.querySelector(OVERLAYS) !== null;
  }

  modalOpen(): boolean {
    return this.doc.querySelector(MODALS) !== null;
  }

  escapeStop(): boolean {
    const answering = this.state.chat.answering;
    if (!answering || answering.stopping || this.overlayOpen() || this.modalOpen() || this.waitingIn(answering.conversation_id) > 0) return false;
    this.stop();
    return true;
  }
}

export const MODALS = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [data-lightbox]';

export const OVERLAYS = `${MODALS}, [data-activity], [data-list-overlay][data-open], [data-artifact-dock]`;

export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function previewOf(doc: Document, f: File): string | null {
  const url = doc.defaultView?.URL;
  if (!f.type.startsWith("image/") || typeof url?.createObjectURL !== "function") return null;
  try {
    return url.createObjectURL(f);
  } catch {
    return null;
  }
}

function revoke(doc: Document, preview: string | null): void {
  if (!preview) return;
  try {
    doc.defaultView?.URL.revokeObjectURL(preview);
  } catch {
    return;
  }
}

export function toolLabel(id: string, lang: Lang): string {
  return humanTool(id, lang);
}

export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
