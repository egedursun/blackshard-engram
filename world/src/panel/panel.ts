import type { AttachmentView, ConnectionChoice, MessageView, ScreenMessage, ServerEnvelope, Sort } from "../protocol";
import { ApiError, type Api, type Dial, type SocketState, type Wire } from "./client";
import { render } from "./markdown";
import { answeringHere, apply, fileProblem, fresh, upsertMessage, type State } from "./store";
import { detect, say, t, when, type Key, type Lang } from "./strings";

export const SEARCH_DEBOUNCE_MS = 250;
export const COUNTDOWN_MS = 1000;
export const STICK_TO_BOTTOM_PX = 80;

export type Notify = (title: string, body: string) => void;

export type Deps = {
  api: Api;
  dial: Dial;
  doc?: Document;
  lang?: Lang;
  notify?: Notify;
  askPermission?: () => void;
  onEvent?: (e: ServerEnvelope) => void;
};

type Pending = { key: number; name: string; size: number; view: AttachmentView | null };

type Attrs = Record<string, string | boolean | number | undefined | ((ev: Event) => void)>;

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

export class Panel {
  readonly root: HTMLElement;
  readonly state: State;
  lang: Lang;
  private doc: Document;
  private deps: Deps;
  private wire: Wire | null = null;
  private pending: Pending[] = [];
  private nextKey = 1;
  private asked = false;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private countdown: ReturnType<typeof setInterval> | null = null;
  private renaming = false;
  private confirming = false;
  private connections: ConnectionChoice[] = [];
  private busyLogin = false;
  private els: Record<string, HTMLElement> = {};
  private messageEls = new Map<number, HTMLElement>();

  constructor(host: HTMLElement, deps: Deps) {
    this.deps = deps;
    this.doc = deps.doc ?? host.ownerDocument;
    this.lang = deps.lang ?? detect(this.doc.defaultView?.navigator);
    this.state = fresh();
    this.root = this.el("aside", { class: "panel", "aria-label": "Engram World" });
    host.appendChild(this.root);
    this.build();
    this.doc.addEventListener("visibilitychange", () => this.say({ type: "visibility", visible: !this.doc.hidden }));
  }

  private el(tag: string, attrs: Attrs = {}, children: (Node | string | null | undefined | false)[] = []): HTMLElement {
    const e = this.doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === false) continue;
      if (typeof v === "function") e.addEventListener(k.replace(/^on/, ""), v);
      else if (v === true) e.setAttribute(k, "");
      else e.setAttribute(k, String(v));
    }
    for (const c of children) if (c !== null && c !== undefined && c !== false) e.append(typeof c === "string" ? this.doc.createTextNode(c) : c);
    return e;
  }

  private tr(key: Key, vars?: Record<string, string | number>): string {
    return t(this.lang, key, vars);
  }

  private say(message: ScreenMessage): void {
    this.wire?.send(message);
  }

  async start(): Promise<void> {
    this.state.phase = "checking";
    this.paint();
    try {
      const signed = await this.deps.api.session();
      if (signed) this.open();
      else await this.toLogin(null);
    } catch {
      this.state.phase = "missing";
      this.paint();
    }
  }

  private async toLogin(reason: State["loginError"]): Promise<void> {
    this.wire?.close();
    this.wire = null;
    this.state.phase = "login";
    this.state.loginError = reason;
    this.paint();
    try {
      this.connections = await this.deps.api.connections();
    } catch {
      this.state.phase = "missing";
    }
    this.paint();
  }

  private open(): void {
    this.state.phase = "open";
    this.state.loginError = null;
    this.paint();
    this.wire = this.deps.dial(
      (env) => this.receive(env),
      (s) => this.socketState(s),
    );
    void this.loadList(false);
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
    this.paintStatus();
  }

  receive(env: ServerEnvelope): void {
    this.deps.onEvent?.(env);
    const fx = apply(this.state, env, this.doc.hidden);
    if (fx.snapshot) this.say({ type: "snapshot" });
    if (fx.notify) {
      const notify = this.deps.notify ?? systemNotify(this.doc);
      if (fx.notify.kind === "approval") notify("Engram World", this.tr("notifyApproval", { tool: fx.notify.body }));
      else notify(this.tr("notifyWrote"), fx.notify.body.slice(0, 160));
    }
    if (fx.signOut !== undefined) {
      void this.toLogin(fx.signOut);
      return;
    }
    if (fx.changed.has("status")) this.paintStatus();
    if (fx.changed.has("list")) this.paintList();
    if (fx.changed.has("messages")) this.paintMessages();
    if (fx.changed.has("chat")) {
      this.paintComposer();
      this.paintMessages();
      this.paintList();
    }
    if (fx.changed.has("approvals")) this.paintApprovals();
    if (fx.changed.has("notice")) this.paintNotice();
  }

  private build(): void {
    const langButton = this.el("button", { class: "ghost lang", type: "button", onclick: () => this.switchLang() });
    this.els.lang = langButton;
    this.els.worldName = this.el("span", { class: "world-name" });
    this.els.status = this.el("div", { class: "status", role: "status", "aria-live": "polite" });
    this.els.warning = this.el("div", { class: "banner warn", hidden: true });
    const head = this.el("header", { class: "panel-head" }, [
      this.el("div", { class: "brand" }, [this.el("span", { class: "logo", "aria-hidden": "true" }), this.el("strong", {}, ["Engram World"]), this.els.worldName]),
      langButton,
    ]);
    this.els.login = this.el("section", { class: "login", hidden: true });
    this.els.missing = this.el("section", { class: "missing", hidden: true });
    this.els.chat = this.el("section", { class: "chat", hidden: true });
    this.buildChat();
    this.root.append(head, this.els.status, this.els.warning, this.els.login, this.els.missing, this.els.chat);
  }

  private buildChat(): void {
    const search = this.el("input", {
      class: "search",
      type: "search",
      oninput: () => this.searchSoon(),
      onkeydown: (ev) => {
        if ((ev as KeyboardEvent).key === "Escape") {
          (search as HTMLInputElement).value = "";
          this.searchSoon();
        }
      },
    }) as HTMLInputElement;
    this.els.search = search;
    const sort = this.el("select", { class: "sort", onchange: () => this.resort() }) as HTMLSelectElement;
    this.els.sort = sort;
    this.els.newChat = this.el("button", { class: "secondary new", type: "button", onclick: () => this.select(null) });
    this.els.listTitle = this.el("h2", { class: "section-title", id: "panel-list-title" });
    this.els.count = this.el("span", { class: "count" });
    this.els.list = this.el("ul", { class: "list", "aria-labelledby": "panel-list-title" });
    this.els.more = this.el("button", { class: "ghost more", type: "button", hidden: true, onclick: () => void this.loadList(true) });
    const listBox = this.el("div", { class: "list-box" }, [
      this.el("div", { class: "list-head" }, [this.els.listTitle, this.els.count, this.els.newChat]),
      this.el("div", { class: "list-tools" }, [search, sort]),
      this.els.list,
      this.els.more,
    ]);
    this.els.title = this.el("h2", { class: "title" });
    this.els.titleEdit = this.el("form", { class: "title-edit", hidden: true, onsubmit: (ev) => this.saveTitle(ev) });
    this.els.rename = this.el("button", { class: "ghost icon", type: "button", onclick: () => this.startRename() }, ["✎"]);
    this.els.remove = this.el("button", { class: "ghost icon danger", type: "button", onclick: () => this.askRemove() }, ["🗑"]);
    this.els.dialog = this.el("div", { class: "confirm", role: "alertdialog", "aria-modal": "true", hidden: true });
    const convHead = this.el("div", { class: "conv-head" }, [this.els.title, this.els.titleEdit, this.el("div", { class: "conv-tools" }, [this.els.rename, this.els.remove])]);
    this.els.older = this.el("button", { class: "ghost older", type: "button", hidden: true, onclick: () => void this.loadOlder() });
    this.els.messages = this.el("div", { class: "messages", role: "log", "aria-live": "polite", tabindex: 0 });
    this.els.approvals = this.el("div", { class: "banner approval", role: "alert", hidden: true });
    this.els.queue = this.el("div", { class: "queue", hidden: true });
    this.els.notice = this.el("div", { class: "banner notice", role: "alert", hidden: true });
    this.els.answering = this.el("div", { class: "answering", hidden: true });
    this.els.chips = this.el("ul", { class: "chips" });
    const input = this.el("textarea", {
      class: "input",
      rows: 2,
      oninput: () => this.paintComposer(),
      onkeydown: (ev) => this.keyInInput(ev as KeyboardEvent),
    }) as HTMLTextAreaElement;
    this.els.input = input;
    const picker = this.el("input", { type: "file", multiple: true, hidden: true, onchange: () => void this.pick() }) as HTMLInputElement;
    this.els.picker = picker;
    this.els.attach = this.el("button", { class: "ghost icon attach", type: "button", onclick: () => picker.click() }, ["📎"]);
    this.els.stop = this.el("button", { class: "secondary stop", type: "button", hidden: true, onclick: () => this.stop() });
    this.els.sendNow = this.el("button", { class: "secondary send-now", type: "button", hidden: true, onclick: () => this.send(true) });
    this.els.send = this.el("button", { class: "primary send", type: "submit" });
    const composer = this.el("form", { class: "composer", onsubmit: (ev) => { ev.preventDefault(); this.send(false); } }, [
      this.els.chips,
      input,
      this.el("div", { class: "actions" }, [this.els.attach, picker, this.el("span", { class: "spacer" }), this.els.stop, this.els.sendNow, this.els.send]),
    ]);
    const conv = this.el("div", { class: "conv" }, [convHead, this.els.older, this.els.messages]);
    this.els.chat.append(listBox, conv, this.els.approvals, this.els.answering, this.els.queue, this.els.notice, composer, this.els.dialog);
  }

  private switchLang(): void {
    this.lang = this.lang === "tr" ? "en" : "tr";
    this.messageEls.clear();
    this.els.messages.replaceChildren();
    this.paint();
  }

  private paint(): void {
    this.doc.documentElement.lang = this.lang;
    this.els.lang.textContent = this.tr("language");
    this.els.lang.setAttribute("aria-label", this.tr("languageLabel"));
    const phase = this.state.phase;
    this.els.login.hidden = phase !== "login";
    this.els.missing.hidden = phase !== "missing";
    this.els.chat.hidden = phase !== "open";
    if (phase === "login") this.paintLogin();
    if (phase === "missing") this.paintMissing();
    this.paintStatus();
    if (phase !== "open") return;
    this.els.listTitle.textContent = this.tr("conversations");
    (this.els.search as HTMLInputElement).placeholder = this.tr("search");
    this.els.search.setAttribute("aria-label", this.tr("search"));
    const sort = this.els.sort as HTMLSelectElement;
    const current = this.state.sort;
    sort.replaceChildren(
      this.el("option", { value: "newest", selected: current === "newest" }, [this.tr("newest")]),
      this.el("option", { value: "oldest", selected: current === "oldest" }, [this.tr("oldest")]),
    );
    sort.setAttribute("aria-label", this.tr("sortBy"));
    this.els.newChat.textContent = `＋ ${this.tr("newChat")}`;
    this.els.more.textContent = this.tr("more");
    this.els.older.textContent = this.tr("older");
    this.els.rename.setAttribute("aria-label", this.tr("rename"));
    this.els.rename.title = this.tr("rename");
    this.els.remove.setAttribute("aria-label", this.tr("remove"));
    this.els.remove.title = this.tr("remove");
    this.els.attach.setAttribute("aria-label", this.tr("attach"));
    this.els.attach.title = this.tr("attach");
    (this.els.input as HTMLTextAreaElement).placeholder = this.tr("placeholder");
    this.els.input.setAttribute("aria-label", this.tr("placeholder"));
    this.paintList();
    this.paintMessages();
    this.paintComposer();
    this.paintApprovals();
    this.paintNotice();
  }

  private paintMissing(): void {
    this.els.missing.replaceChildren(
      this.el("div", { class: "card" }, [
        this.el("p", {}, [this.tr("serverMissing")]),
        this.el("button", { class: "primary", type: "button", onclick: () => void this.start() }, [this.tr("retry")]),
      ]),
    );
  }

  private paintLogin(): void {
    const select = this.el("select", { id: "login-connection", required: true }) as HTMLSelectElement;
    for (const c of this.connections) select.append(this.el("option", { value: c.connection_id }, [c.name]));
    const key = this.el("input", { id: "login-key", type: "password", autocomplete: "off", required: true, spellcheck: "false" }) as HTMLInputElement;
    const error = this.state.loginError ? this.el("p", { class: "error", role: "alert" }, [say(this.lang, this.state.loginError)]) : null;
    const submit = this.el("button", { class: "primary", type: "submit", disabled: this.busyLogin || this.connections.length === 0 }, [
      this.busyLogin ? this.tr("signingIn") : this.tr("signIn"),
    ]);
    const form = this.el(
      "form",
      {
        class: "card login-card",
        onsubmit: (ev) => {
          ev.preventDefault();
          void this.login(Number(select.value), key.value);
        },
      },
      [
        this.el("h2", {}, [this.tr("loginTitle")]),
        this.el("p", { class: "muted" }, [this.tr("loginBody")]),
        this.connections.length === 0 ? this.el("p", { class: "error" }, [this.tr("noConnections")]) : null,
        this.el("label", { for: "login-connection" }, [this.tr("connection")]),
        select,
        this.el("label", { for: "login-key" }, [this.tr("key")]),
        key,
        error,
        submit,
        this.el("p", { class: "muted small" }, [this.tr("keyNote")]),
      ],
    );
    this.els.login.replaceChildren(form);
    if (this.connections.length) key.focus();
  }

  private async login(connection_id: number, api_key: string): Promise<void> {
    if (this.busyLogin) return;
    this.busyLogin = true;
    this.paintLogin();
    try {
      await this.deps.api.login({ connection_id, api_key: api_key.trim() });
      this.busyLogin = false;
      this.open();
    } catch (e) {
      this.busyLogin = false;
      this.state.loginError = e instanceof ApiError ? e.text : null;
      if (!this.state.loginError) {
        this.state.phase = "missing";
        this.paint();
        return;
      }
      this.paintLogin();
    }
  }

  private paintStatus(): void {
    const s = this.state;
    this.els.worldName.textContent = s.world?.name ? `· ${s.world.name}` : "";
    if (s.phase !== "open") {
      this.els.status.replaceChildren();
      this.els.warning.hidden = true;
      return;
    }
    const socketKey: Key = s.socket === "open" ? "socketOpen" : s.socket === "connecting" ? "socketConnecting" : "socketClosed";
    const alive = s.connection?.alive ?? false;
    const hooks = s.connection?.hooks ?? "unknown";
    const pills = [
      this.el("span", { class: `pill ${s.socket === "open" ? "ok" : "bad"}` }, [this.el("i", { "aria-hidden": "true" }), this.tr(socketKey)]),
    ];
    if (s.connection) {
      pills.push(
        this.el("span", { class: `pill ${alive ? (hooks === "linked" ? "ok" : "warn") : "bad"}` }, [
          this.el("i", { "aria-hidden": "true" }),
          `${s.connection.name} · ${alive ? (hooks === "unknown" ? this.tr("hooksUnknown") : this.tr("online")) : this.tr("offline")}`,
        ]),
      );
    }
    this.els.status.replaceChildren(...pills);
    const warning = s.connection?.warning ?? (s.world && !s.world.open ? s.world.reason : null);
    this.els.warning.hidden = !warning;
    this.els.warning.textContent = say(this.lang, warning);
  }

  private searchSoon(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.state.query = (this.els.search as HTMLInputElement).value.trim();
      void this.loadList(false);
    }, SEARCH_DEBOUNCE_MS);
  }

  private resort(): void {
    this.state.sort = (this.els.sort as HTMLSelectElement).value as Sort;
    void this.loadList(false);
  }

  async loadList(more: boolean): Promise<void> {
    const s = this.state;
    const offset = more ? (s.nextOffset ?? 0) : 0;
    try {
      const page = await this.deps.api.conversations({ query: s.query || undefined, sort: s.sort, offset });
      s.conversations = more ? [...s.conversations, ...page.conversations.filter((c) => !s.conversations.some((k) => k.conversation_id === c.conversation_id))] : page.conversations;
      s.total = page.total;
      s.nextOffset = page.next_offset;
      if (!more && s.selected === null && !s.query && page.conversations.length && !s.waitingFresh && s.messages.length === 0 && !this.chosen) {
        this.chosen = true;
        await this.select(page.conversations[0].conversation_id);
        return;
      }
      this.paintList();
    } catch (e) {
      this.fail(e);
    }
  }

  private chosen = false;

  private fail(e: unknown): void {
    if (e instanceof ApiError && e.status === 401) {
      void this.toLogin(e.text);
      return;
    }
    this.state.notice = e instanceof ApiError ? e.text : null;
    this.paintNotice();
  }

  private paintList(): void {
    const s = this.state;
    if (s.phase !== "open") return;
    this.els.count.textContent = s.total ? String(s.total) : "";
    const now = Date.now() + s.offset;
    const items = s.conversations.map((c) => {
      const busy = s.chat.answering?.conversation_id === c.conversation_id;
      const queued = s.chat.queued.some((m) => m.conversation_id === c.conversation_id);
      return this.el("li", {}, [
        this.el(
          "button",
          {
            class: "item",
            type: "button",
            "aria-current": s.selected === c.conversation_id ? "true" : undefined,
            onclick: () => void this.select(c.conversation_id),
          },
          [
            this.el("span", { class: "item-title" }, [c.title || this.tr("fresh")]),
            this.el("span", { class: "item-meta" }, [
              busy ? this.el("span", { class: "dot live", title: this.tr("answering") }) : null,
              queued ? this.el("span", { class: "tag" }, [this.tr("queued")]) : null,
              c.self_started ? this.el("span", { class: "tag self" }, [this.tr("selfStarted")]) : null,
              this.el("time", { datetime: new Date(c.updated_at).toISOString() }, [when(this.lang, c.updated_at, now)]),
            ]),
          ],
        ),
      ]);
    });
    if (!items.length) items.push(this.el("li", { class: "empty" }, [s.query ? this.tr("noMatch") : this.tr("empty")]));
    this.els.list.replaceChildren(...items);
    this.els.more.hidden = s.nextOffset === null;
  }

  async select(id: number | null): Promise<void> {
    const s = this.state;
    s.selected = id;
    s.messages = [];
    s.olderOffset = null;
    s.waitingFresh = false;
    this.renaming = false;
    this.messageEls.clear();
    this.els.messages.replaceChildren();
    this.paintList();
    this.paintMessages();
    this.paintComposer();
    if (id === null) {
      (this.els.input as HTMLTextAreaElement).focus();
      return;
    }
    try {
      const page = await this.deps.api.messages(id, 0);
      if (s.selected !== id) return;
      let list: MessageView[] = [];
      for (const m of [...s.messages, ...page.messages]) list = upsertMessage(list, m);
      s.messages = list;
      s.olderOffset = page.next_offset;
      this.say({ type: "conversation_open", conversation_id: id });
      this.paintMessages(true);
    } catch (e) {
      this.fail(e);
    }
  }

  private async loadOlder(): Promise<void> {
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
      this.paintMessages();
    } catch (e) {
      this.fail(e);
    }
  }

  private conversationTitle(): string {
    const s = this.state;
    if (s.selected === null) return this.tr("fresh");
    return s.conversations.find((c) => c.conversation_id === s.selected)?.title || this.tr("fresh");
  }

  private paintMessages(toBottom = false): void {
    const s = this.state;
    if (s.phase !== "open") return;
    const box = this.els.messages;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < STICK_TO_BOTTOM_PX;
    this.els.title.textContent = this.conversationTitle();
    this.els.title.hidden = this.renaming;
    this.els.titleEdit.hidden = !this.renaming;
    this.els.rename.hidden = s.selected === null || this.renaming;
    this.els.remove.hidden = s.selected === null || this.renaming;
    this.els.older.hidden = s.olderOffset === null;
    if (s.selected === null && !s.messages.length) {
      this.messageEls.clear();
      box.replaceChildren(this.el("div", { class: "hint" }, [this.tr("freshHint")]));
      return;
    }
    const seen = new Set<number>();
    let before: Element | null = null;
    for (let i = s.messages.length - 1; i >= 0; i--) {
      const m = s.messages[i];
      seen.add(m.message_id);
      const key = JSON.stringify([m.text, m.status, m.error, m.files, m.attachments, s.chat.answering?.message_id === m.message_id]);
      let node = this.messageEls.get(m.message_id);
      if (!node || node.dataset.key !== key) {
        const fresh = this.message(m);
        fresh.dataset.key = key;
        if (node) node.replaceWith(fresh);
        node = fresh;
        this.messageEls.set(m.message_id, node);
      }
      if (node.nextElementSibling !== before || node.parentElement !== box) box.insertBefore(node, before);
      before = node;
    }
    for (const [id, node] of this.messageEls) {
      if (!seen.has(id)) {
        node.remove();
        this.messageEls.delete(id);
      }
    }
    for (const child of [...box.children]) if (!(child as HTMLElement).dataset.id) child.remove();
    if (toBottom || near) {
      box.scrollTop = box.scrollHeight;
      for (const img of box.querySelectorAll("img")) {
        if (!(img as HTMLImageElement).complete) img.addEventListener("load", () => (box.scrollTop = box.scrollHeight), { once: true });
      }
    }
    this.tick();
  }

  private message(m: MessageView): HTMLElement {
    const mine = m.role === "person";
    const badge: Key | null = m.status === "queued" ? "queued" : m.status === "partial" ? "partial" : m.status === "silent" ? "silent" : null;
    const body = this.el("div", { class: mine ? "body plain" : "body md" });
    if (mine) body.textContent = m.text;
    else if (m.status === "silent") body.append(this.el("em", { class: "muted" }, [this.tr("silent")]));
    else if (m.status === "streaming" && !m.text) body.append(this.el("span", { class: "typing", "aria-label": this.tr("answering") }, [this.el("i"), this.el("i"), this.el("i")]));
    else body.innerHTML = render(m.text, m.files);
    if (m.status === "streaming" && m.text) {
      const last = body.lastElementChild;
      const into = last && /^(P|LI|H\d)$/.test(last.tagName) ? last : (last?.querySelector("li:last-child") ?? body);
      into.append(this.el("span", { class: "caret", "aria-hidden": "true" }));
    }
    const chips = m.attachments.length
      ? this.el(
          "ul",
          { class: "chips sent" },
          m.attachments.map((a) => this.el("li", { class: "chip" }, [this.el("span", { class: "chip-name" }, [a.name]), this.el("span", { class: "chip-size" }, [size(a.size)])])),
        )
      : null;
    const error = m.error ? this.errorBox(m) : null;
    return this.el("article", { class: `msg ${mine ? "mine" : "theirs"} status-${m.status}`, "data-id": m.message_id }, [
      this.el("header", {}, [
        this.el("span", { class: "who" }, [mine ? this.tr("you") : this.tr("agent")]),
        badge ? this.el("span", { class: `tag ${m.status}` }, [this.tr(badge)]) : null,
        this.el("time", { datetime: new Date(m.created_at).toISOString() }, [when(this.lang, m.created_at, Date.now() + this.state.offset)]),
      ]),
      body,
      chips,
      error,
    ]);
  }

  private errorBox(m: MessageView): HTMLElement {
    const e = m.error!;
    const waiting = e.next_try_at !== null;
    const retry =
      e.retry && m.status === "error"
        ? this.el("button", { class: "secondary retry", type: "button", onclick: () => void this.retry(m.message_id) }, [this.tr("retry")])
        : null;
    return this.el("div", { class: `error-box ${waiting ? "waiting" : m.status === "partial" ? "soft" : ""}`, role: m.status === "error" ? "alert" : undefined }, [
      this.el("p", {}, [say(this.lang, e.error)]),
      e.detail ? this.el("p", { class: "detail" }, [e.detail]) : null,
      waiting ? this.el("p", { class: "countdown", "data-at": e.next_try_at! }) : null,
      retry,
    ]);
  }

  private tick(): void {
    const left = [...this.els.messages.querySelectorAll<HTMLElement>(".countdown")];
    const now = Date.now() + this.state.offset;
    for (const c of left) {
      const n = Math.max(0, Math.ceil((Number(c.dataset.at) - now) / 1000));
      c.textContent = this.tr("retryIn", { n });
    }
    if (left.length && !this.countdown) this.countdown = setInterval(() => this.tick(), COUNTDOWN_MS);
    if (!left.length && this.countdown) {
      clearInterval(this.countdown);
      this.countdown = null;
    }
  }

  private async retry(id: number): Promise<void> {
    try {
      await this.deps.api.retry(id);
    } catch (e) {
      this.fail(e);
    }
  }

  private startRename(): void {
    if (this.state.selected === null) return;
    this.renaming = true;
    const input = this.el("input", { class: "title-input", value: this.conversationTitle(), "aria-label": this.tr("rename") }) as HTMLInputElement;
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        this.renaming = false;
        this.paintMessages();
      }
    });
    this.els.titleEdit.replaceChildren(
      input,
      this.el("button", { class: "primary small", type: "submit" }, [this.tr("save")]),
      this.el("button", { class: "ghost small", type: "button", onclick: () => { this.renaming = false; this.paintMessages(); } }, [this.tr("cancel")]),
    );
    this.paintMessages();
    input.focus();
    input.select();
  }

  private async saveTitle(ev: Event): Promise<void> {
    ev.preventDefault();
    const id = this.state.selected;
    const input = this.els.titleEdit.querySelector("input") as HTMLInputElement | null;
    const title = input?.value.trim() ?? "";
    if (id === null || !title) return;
    try {
      const view = await this.deps.api.rename(id, title);
      this.state.conversations = this.state.conversations.map((c) => (c.conversation_id === id ? view : c));
      this.renaming = false;
      this.paintList();
      this.paintMessages();
    } catch (e) {
      this.fail(e);
    }
  }

  private askRemove(): void {
    if (this.state.selected === null) return;
    this.confirming = true;
    const id = this.state.selected;
    const close = () => {
      this.confirming = false;
      this.els.dialog.hidden = true;
      this.els.remove.focus();
    };
    const yes = this.el("button", {
      class: "danger-solid",
      type: "button",
      onclick: async () => {
        close();
        try {
          await this.deps.api.remove(id);
        } catch (e) {
          this.fail(e);
        }
      },
    }, [this.tr("remove")]);
    const card = this.el("div", { class: "card", onkeydown: (ev) => { if ((ev as KeyboardEvent).key === "Escape") close(); } }, [
      this.el("h3", { id: "confirm-title" }, [this.tr("removeTitle")]),
      this.el("p", {}, [this.tr("removeBody")]),
      this.el("div", { class: "row" }, [this.el("button", { class: "ghost", type: "button", onclick: close }, [this.tr("cancel")]), yes]),
    ]);
    this.els.dialog.setAttribute("aria-labelledby", "confirm-title");
    this.els.dialog.replaceChildren(card);
    this.els.dialog.hidden = false;
    yes.focus();
  }

  private paintApprovals(): void {
    const waiting = this.state.approvals;
    this.els.approvals.hidden = waiting.length === 0 || this.state.phase !== "open";
    this.els.approvals.replaceChildren(
      this.el("strong", {}, [`🔒 ${this.tr("approval")}`]),
      this.el("span", { class: "tools" }, [waiting.map((a) => a.tool).join(", ")]),
      this.el("span", { class: "muted small" }, [this.tr("approvalHint")]),
    );
  }

  private paintNotice(): void {
    const n = this.state.notice;
    this.els.notice.hidden = !n;
    this.els.notice.replaceChildren(
      this.el("span", {}, [say(this.lang, n)]),
      this.el("button", { class: "ghost icon", type: "button", "aria-label": this.tr("close"), onclick: () => { this.state.notice = null; this.paintNotice(); } }, ["×"]),
    );
  }

  private paintComposer(): void {
    const s = this.state;
    if (s.phase !== "open") return;
    const answering = s.chat.answering;
    const here = answeringHere(s);
    const text = (this.els.input as HTMLTextAreaElement).value.trim();
    const uploading = this.pending.some((p) => !p.view);
    const ready = (text.length > 0 || this.pending.length > 0) && !uploading;
    this.els.stop.hidden = !answering;
    this.els.stop.textContent = answering?.stopping ? this.tr("stopping") : `■ ${this.tr("stop")}`;
    (this.els.stop as HTMLButtonElement).disabled = !!answering?.stopping;
    this.els.sendNow.hidden = !answering;
    this.els.sendNow.textContent = this.tr("sendNow");
    (this.els.sendNow as HTMLButtonElement).disabled = !ready;
    this.els.send.textContent = answering ? this.tr("enqueue") : this.tr("send");
    (this.els.send as HTMLButtonElement).disabled = !ready;
    this.els.answering.hidden = !answering;
    this.els.answering.textContent = answering ? (here ? this.tr("answering") : this.tr("answeringElsewhere")) : "";
    const queued = s.chat.queued;
    this.els.queue.hidden = queued.length === 0;
    if (queued.length) {
      const first = queued[0];
      const label = first.text || first.attachments.map((a) => a.name).join(", ");
      this.els.queue.replaceChildren(
        this.el("span", { class: "tag" }, [this.tr("next")]),
        this.el("span", { class: "queue-text" }, [label]),
        ...(queued.length > 1 ? [this.el("span", { class: "muted small" }, [this.tr("andMore", { n: queued.length - 1 })])] : []),
      );
    }
    this.els.chips.replaceChildren(
      ...this.pending.map((p) =>
        this.el("li", { class: `chip ${p.view ? "" : "loading"}` }, [
          this.el("span", { class: "chip-name" }, [p.name]),
          this.el("span", { class: "chip-size" }, [size(p.size)]),
          this.el("button", { class: "ghost icon", type: "button", "aria-label": `${this.tr("removeFile")}: ${p.name}`, onclick: () => this.unpick(p.key) }, ["×"]),
        ]),
      ),
    );
  }

  private keyInInput(ev: KeyboardEvent): void {
    if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      this.send(ev.metaKey || ev.ctrlKey ? this.state.chat.answering !== null : false);
    }
  }

  private async pick(): Promise<void> {
    const picker = this.els.picker as HTMLInputElement;
    const files = [...(picker.files ?? [])];
    picker.value = "";
    await this.attach(files);
  }

  async attach(files: File[]): Promise<void> {
    if (!files.length) return;
    const problem = fileProblem(this.state, [...this.pending, ...files.map((f) => ({ size: f.size }))]);
    if (problem) {
      this.state.notice = { code: problem.key === "tooMany" ? "too_many_files" : "files_too_large", tr: t("tr", problem.key, { n: problem.n }), en: t("en", problem.key, { n: problem.n }) };
      this.paintNotice();
      return;
    }
    const added = files.map((f) => ({ key: this.nextKey++, name: f.name, size: f.size, view: null as AttachmentView | null, file: f }));
    this.pending.push(...added);
    this.paintComposer();
    for (const p of added) {
      try {
        p.view = await this.deps.api.upload(p.file);
        const live = this.pending.find((x) => x.key === p.key);
        if (live) live.view = p.view;
      } catch (e) {
        this.pending = this.pending.filter((x) => x.key !== p.key);
        this.state.notice = e instanceof ApiError && e.text ? e.text : { code: "storage", tr: t("tr", "uploadFailed"), en: t("en", "uploadFailed") };
        this.paintNotice();
      }
      this.paintComposer();
    }
  }

  private unpick(key: number): void {
    this.pending = this.pending.filter((p) => p.key !== key);
    this.paintComposer();
  }

  send(now: boolean): void {
    const input = this.els.input as HTMLTextAreaElement;
    const text = input.value.trim();
    if ((!text && !this.pending.length) || this.pending.some((p) => !p.view)) return;
    if (!this.asked) {
      this.asked = true;
      (this.deps.askPermission ?? systemPermission(this.doc))();
    }
    const s = this.state;
    const attachments = this.pending.map((p) => p.view!.attachment_id);
    const message: ScreenMessage = {
      type: now && s.chat.answering ? "send_now" : "send",
      text,
      ...(s.selected !== null ? { conversation_id: s.selected } : {}),
      ...(attachments.length ? { attachments } : {}),
    };
    if (s.selected === null) s.waitingFresh = true;
    this.say(message);
    input.value = "";
    this.pending = [];
    s.notice = null;
    this.paintNotice();
    this.paintComposer();
  }

  stop(): void {
    const answering = this.state.chat.answering;
    if (!answering) return;
    this.say({ type: "stop", conversation_id: answering.conversation_id });
  }

  get busy(): boolean {
    return this.confirming || this.renaming;
  }
}

export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function mountPanel(host: HTMLElement, deps: Deps): Panel {
  const panel = new Panel(host, deps);
  void panel.start();
  return panel;
}
