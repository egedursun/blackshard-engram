import type { AttachmentView, ConnectionChoice, MessageView, ScreenMessage, ServerEnvelope, SetupView, Sort, Text } from "../protocol";
import { toolName } from "../names";
import { character } from "../settings/character";
import { ApiError, type Api, type Dial, type SocketState, type Wire } from "./client";
import { FORGET_KEY_CODES, lastConnection, rememberConnection, type Keys } from "./desktop";
import { apply, fileProblem, fresh, upsertMessage, type State } from "./store";
import { detect, t, type Lang } from "./strings";

export const SEARCH_DEBOUNCE_MS = 250;
export const OFFLINE_RETRY_MS = [2_000, 5_000, 10_000, 20_000, 30_000];
export const LANG_KEY = "engram-world-lang";

export type Notify = (title: string, body: string) => void;
export type Frame = (run: () => void) => void;

export type Deps = {
  api: Api;
  dial: Dial;
  doc?: Document;
  lang?: Lang;
  notify?: Notify;
  askPermission?: () => void;
  keys?: Keys;
  onEvent?: (e: ServerEnvelope) => void;
  frame?: Frame;
};

export type Pending = { key: number; name: string; size: number; view: AttachmentView | null };

export type Ui = {
  lang: Lang;
  connections: ConnectionChoice[];
  busyLogin: boolean;
  pending: Pending[];
  setup: SetupView | null;
  local: boolean | null;
  retryAt: number | null;
  listReady: boolean;
  listError: Text | null;
  searching: boolean;
  renaming: number | null;
  deleting: number | null;
  settingsOpen: boolean;
  activityOpen: boolean;
  settingsTab: string | null;
  draft: string;
  loadingMessages: boolean;
};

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
  private chosen = false;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private offlineTimer: ReturnType<typeof setTimeout> | null = null;
  private offlineTries = 0;
  private idsCache: { from: MessageView[]; ids: number[]; byId: Map<number, MessageView> } = { from: [], ids: [], byId: new Map() };
  private queuedIdsCache: number[] = [];

  constructor(deps: Deps) {
    this.deps = deps;
    this.doc = deps.doc ?? document;
    this.frame = deps.frame ?? defaultFrame(this.doc);
    this.state = fresh();
    this.ui = {
      lang: deps.lang ?? storedLang(this.doc) ?? detect(this.doc.defaultView?.navigator),
      connections: [],
      busyLogin: false,
      pending: [],
      setup: null,
      local: null,
      retryAt: null,
      listReady: false,
      listError: null,
      searching: false,
      renaming: null,
      deleting: null,
      settingsOpen: false,
      activityOpen: false,
      settingsTab: null,
      draft: "",
      loadingMessages: false,
    };
    this.doc.documentElement.lang = this.ui.lang;
    this.doc.addEventListener("visibilitychange", () => this.say({ type: "visibility", visible: !this.doc.hidden }));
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
    const ids = list.map((m) => m.message_id);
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

  private say(message: ScreenMessage): void {
    this.wire?.send(message);
  }

  async start(): Promise<void> {
    this.clearOffline();
    this.state.phase = "checking";
    this.emit();
    try {
      const signed = await this.deps.api.session();
      this.offlineTries = 0;
      void this.loadSetup();
      if (signed) this.open();
      else {
        const quiet = await this.signInQuietly();
        if (quiet !== true) await this.toLogin(quiet);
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
    this.clearOffline();
    this.wire?.close();
    if (this.searchTimer) clearTimeout(this.searchTimer);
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
    const api_key = await keys.read(connection_id).catch(() => null);
    if (!api_key) return null;
    try {
      await this.deps.api.login({ connection_id, api_key });
      this.open();
      return true;
    } catch (e) {
      return e instanceof ApiError ? e.text : null;
    }
  }

  private forgetKey(reason: Text | null): void {
    const connection_id = lastConnection(this.doc.defaultView);
    if (!reason || !FORGET_KEY_CODES.includes(reason.code) || connection_id === null) return;
    void this.deps.keys?.clear(connection_id).catch(() => {});
  }

  async toLogin(reason: Text | null): Promise<void> {
    this.forgetKey(reason);
    if (this.ui.activityOpen) this.ui = { ...this.ui, activityOpen: false };
    this.wire?.close();
    this.wire = null;
    this.state.phase = "login";
    this.state.loginError = reason;
    this.emit();
    try {
      const connections = await this.deps.api.connections();
      this.patch({ connections });
    } catch {
      this.offline();
    }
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
    this.state.loginError = null;
    this.patch({ busyLogin: true });
    try {
      await this.deps.api.login({ connection_id, api_key: api_key.trim() });
      rememberConnection(this.doc.defaultView, connection_id);
      void this.deps.keys?.store(connection_id, api_key.trim()).catch(() => {});
      this.patch({ busyLogin: false });
      this.open();
    } catch (e) {
      this.state.loginError = e instanceof ApiError ? e.text : null;
      if (!this.state.loginError) {
        this.patch({ busyLogin: false });
        this.offline();
        return;
      }
      this.patch({ busyLogin: false });
    }
  }

  private open(): void {
    this.state.phase = "open";
    this.state.loginError = null;
    this.chosen = false;
    this.emit();
    this.wire = this.deps.dial(
      (env) => this.receive(env),
      (s) => this.socketState(s),
    );
    void this.loadList(false);
    void this.deps.api.preferences().then(
      (p) => {
        if (p?.language && p.language !== this.ui.lang && !storedLang(this.doc)) this.setLang(p.language, false);
      },
      () => {},
    );
    void this.deps.api.settings().then(
      (s) => {
        if (s?.body !== undefined) character.apply({ body: s.body }, { gender: s.gender ?? null });
      },
      () => {},
    );
  }

  private socketState(s: SocketState): void {
    this.state.socket = s;
    if (s === "open") this.say({ type: "visibility", visible: !this.doc.hidden });
    if (s === "open" && this.state.selected !== null) this.say({ type: "conversation_open", conversation_id: this.state.selected });
    if (s === "closed") {
      void this.deps.api.session().then(
        (signed) => {
          if (!signed && this.state.phase === "open") void this.toLogin(this.state.world?.reason ?? null);
        },
        () => {},
      );
    }
    this.emit();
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
      const fx = apply(this.state, env, this.doc.hidden);
      if (fx.snapshot) this.say({ type: "snapshot" });
      if (fx.notify) {
        const notify = this.deps.notify ?? systemNotify(this.doc);
        if (fx.notify.kind === "approval") notify("Engram World", this.tr("notifyApproval", { tool: toolLabel(fx.notify.body, this.ui.lang) }));
        else notify(this.tr("notifyWrote"), fx.notify.body.slice(0, 160));
      }
      if (fx.signOut !== undefined) {
        this.queue.length = 0;
        void this.toLogin(fx.signOut);
        return;
      }
      if (fx.changed.size) changed = true;
    }
    if (changed) this.emit();
  }

  setLang(lang: Lang, save = true): void {
    this.doc.documentElement.lang = lang;
    try {
      this.doc.defaultView?.localStorage.setItem(LANG_KEY, lang);
    } catch {
      void 0;
    }
    this.patch({ lang });
    if (save && this.state.phase === "open") void this.deps.api.changePreferences({ language: lang }).catch(() => {});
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
      void this.toLogin(e.text);
      return;
    }
    this.state.notice = e instanceof ApiError ? e.text : null;
    this.emit();
  }

  async select(id: number | null): Promise<void> {
    const s = this.state;
    this.chosen = true;
    s.selected = id;
    s.messages = [];
    s.olderOffset = null;
    s.waitingFresh = false;
    this.patch({ renaming: null, loadingMessages: id !== null });
    if (id === null) return;
    try {
      const page = await this.deps.api.messages(id, 0);
      if (s.selected !== id) return;
      let list: MessageView[] = [];
      for (const m of [...s.messages, ...page.messages]) list = upsertMessage(list, m);
      s.messages = list;
      s.olderOffset = page.next_offset;
      this.say({ type: "conversation_open", conversation_id: id });
      this.patch({ loadingMessages: false });
    } catch (e) {
      this.ui = { ...this.ui, loadingMessages: false };
      this.fail(e);
    }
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
    try {
      const view = await this.deps.api.rename(id, clean);
      this.state.conversations = this.state.conversations.map((c) => (c.conversation_id === id ? view : c));
      this.patch({ renaming: null });
    } catch (e) {
      this.fail(e);
    }
  }

  askRemove(id: number | null): void {
    this.patch({ deleting: id });
  }

  async remove(id: number): Promise<void> {
    this.patch({ deleting: null });
    try {
      await this.deps.api.remove(id);
    } catch (e) {
      this.fail(e);
    }
  }

  dismissNotice(): void {
    this.state.notice = null;
    this.emit();
  }

  toggleActivity(open = !this.ui.activityOpen): void {
    this.patch({ activityOpen: open });
  }

  openSettings(tab: string | null = null): void {
    this.patch({ settingsOpen: true, settingsTab: tab });
  }

  closeSettings(): void {
    this.patch({ settingsOpen: false });
    void this.refreshConnections();
    void this.loadSetup();
  }

  setDraft(draft: string): void {
    if (draft !== this.ui.draft) this.patch({ draft });
  }

  async attach(files: File[]): Promise<void> {
    if (!files.length) return;
    const problem = fileProblem(this.state, [...this.ui.pending, ...files.map((f) => ({ size: f.size }))]);
    if (problem) {
      this.state.notice = { code: problem.key === "tooMany" ? "too_many_files" : "files_too_large", tr: t("tr", problem.key, { n: problem.n }), en: t("en", problem.key, { n: problem.n }) };
      this.emit();
      return;
    }
    const added = files.map((f) => ({ key: this.nextKey++, name: f.name, size: f.size, view: null as AttachmentView | null, file: f }));
    this.patch({ pending: [...this.ui.pending, ...added.map(({ key, name, size, view }) => ({ key, name, size, view }))] });
    for (const p of added) {
      try {
        const view = await this.deps.api.upload(p.file);
        this.patch({ pending: this.ui.pending.map((x) => (x.key === p.key ? { ...x, view } : x)) });
      } catch (e) {
        this.state.notice = e instanceof ApiError && e.text ? e.text : { code: "storage", tr: t("tr", "uploadFailed"), en: t("en", "uploadFailed") };
        this.patch({ pending: this.ui.pending.filter((x) => x.key !== p.key) });
      }
    }
  }

  unpick(key: number): void {
    this.patch({ pending: this.ui.pending.filter((p) => p.key !== key) });
  }

  canSend(): boolean {
    const uploading = this.ui.pending.some((p) => !p.view);
    return (this.ui.draft.trim().length > 0 || this.ui.pending.length > 0) && !uploading;
  }

  send(now: boolean): boolean {
    const text = this.ui.draft.trim();
    if (!this.canSend()) return false;
    if (!this.asked) {
      this.asked = true;
      (this.deps.askPermission ?? systemPermission(this.doc))();
    }
    const s = this.state;
    const attachments = this.ui.pending.map((p) => p.view!.attachment_id);
    const message: ScreenMessage = {
      type: now && s.chat.answering ? "send_now" : "send",
      text,
      ...(s.selected !== null ? { conversation_id: s.selected } : {}),
      ...(attachments.length ? { attachments } : {}),
    };
    if (s.selected === null) s.waitingFresh = true;
    this.say(message);
    s.notice = null;
    this.patch({ draft: "", pending: [] });
    return true;
  }

  stop(): void {
    const answering = this.state.chat.answering;
    if (!answering) return;
    this.say({ type: "stop", conversation_id: answering.conversation_id });
  }
}

export function toolLabel(id: string, lang: Lang): string {
  const name = toolName(id);
  return name ? `${name[lang]} (${id})` : id;
}

export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
