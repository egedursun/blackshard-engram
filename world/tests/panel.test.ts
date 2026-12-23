import { Window } from "happy-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api, type Dial, type SocketState } from "../src/panel/client";
import { Panel } from "../src/panel/panel";
import type { ConversationView, MessageView, ScreenMessage, ServerEnvelope, ServerEvent, Text } from "../src/protocol";

const C1: ConversationView = { conversation_id: 1, title: "Deniz feneri", self_started: false, created_at: 1, updated_at: 2 };
const C2: ConversationView = { conversation_id: 2, title: "Kendiliğinden", self_started: true, created_at: 1, updated_at: 1 };

function msg(over: Partial<MessageView>): MessageView {
  return { message_id: 1, conversation_id: 1, seq: 1, role: "agent", text: "", status: "done", created_at: 1, attachments: [], files: [], error: null, ...over };
}

const text = (code: string, tr: string): Text => ({ code: code as Text["code"], tr, en: tr });

type Rig = {
  panel: Panel;
  doc: Document;
  api: { [K in keyof Api]: ReturnType<typeof vi.fn> };
  sent: ScreenMessage[];
  push(event: Record<string, unknown>, seq?: number): void;
  setSocket(s: SocketState): void;
  notified: [string, string][];
  $(sel: string): HTMLElement | null;
  $$(sel: string): HTMLElement[];
};

const windows: Window[] = [];

afterEach(() => {
  for (const w of windows.splice(0)) w.close();
});

const settle = () => new Promise((r) => setTimeout(r, 0));

async function rig(opts: { signed?: boolean; messages?: MessageView[]; conversations?: ConversationView[] } = {}): Promise<Rig> {
  const win = new Window({ url: "http://127.0.0.1:5393/" });
  windows.push(win);
  const doc = win.document as unknown as Document;
  const sent: ScreenMessage[] = [];
  let onEnvelope: (e: ServerEnvelope) => void = () => {};
  let onState: (s: SocketState) => void = () => {};
  const dial: Dial = (env, state) => {
    onEnvelope = env;
    onState = state;
    state("open");
    return { send: (m) => sent.push(m), close: () => {} };
  };
  const conversations = opts.conversations ?? [C1, C2];
  let uploads = 100;
  const api = {
    session: vi.fn(async () => opts.signed ?? true),
    connections: vi.fn(async () => [{ connection_id: 7, name: "Ev" }]),
    login: vi.fn(async () => ({ world_id: 1, connection_id: 7 })),
    conversations: vi.fn(async () => ({ conversations, total: conversations.length, next_offset: null })),
    rename: vi.fn(async (id: number, title: string) => ({ ...C1, conversation_id: id, title })),
    remove: vi.fn(async () => undefined),
    messages: vi.fn(async () => ({ messages: opts.messages ?? [], total: (opts.messages ?? []).length, next_offset: null })),
    retry: vi.fn(async () => undefined),
    upload: vi.fn(async (f: File) => ({ attachment_id: uploads++, name: f.name, mime: f.type, size: f.size })),
  };
  const notified: [string, string][] = [];
  const panel = new Panel(doc.body as unknown as HTMLElement, {
    api: api as unknown as Api,
    dial,
    doc,
    lang: "tr",
    notify: (a, b) => notified.push([a, b]),
    askPermission: () => {},
  });
  await panel.start();
  for (let i = 0; i < 5; i++) await settle();
  let seq = 0;
  const r: Rig = {
    panel,
    doc,
    api: api as unknown as Rig["api"],
    sent,
    notified,
    push(event, at) {
      seq = at ?? seq + 1;
      onEnvelope({ seq, server_time: Date.now(), event: event as unknown as ServerEvent });
    },
    setSocket: (s) => onState(s),
    $: (sel) => doc.querySelector(sel) as HTMLElement | null,
    $$: (sel) => [...doc.querySelectorAll(sel)] as HTMLElement[],
  };
  return r;
}

function snapshot(over: Record<string, unknown> = {}) {
  return {
    type: "snapshot",
    world: { world_id: 1, name: "", open: true, reason: null },
    connection: { connection_id: 7, name: "Ev", alive: true, hooks: "linked", warning: null },
    jobs: [],
    actors: [],
    items: [],
    approvals: [],
    chat: { answering: null, queued: [] },
    limits: { attachments_max: 3, attachments_total_bytes: 1000 },
    ...over,
  };
}

function type(r: Rig, value: string) {
  const input = r.$(".composer .input") as HTMLTextAreaElement;
  input.value = value;
  input.dispatchEvent(new r.doc.defaultView!.Event("input"));
}

function enter(r: Rig) {
  const input = r.$(".composer .input")!;
  input.dispatchEvent(new r.doc.defaultView!.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
}

describe("the chat panel", () => {
  it("asks for a connection and a key when there is no session and signs in with them", async () => {
    const r = await rig({ signed: false });
    expect(r.$(".login-card")).not.toBeNull();
    expect(r.$$("#login-connection option").map((o) => o.textContent)).toEqual(["Ev"]);
    r.api.login.mockRejectedValueOnce(new ApiError(401, text("invalid_key", "Anahtar geçersiz.")));
    (r.$("#login-key") as HTMLInputElement).value = " bsk_yanlis ";
    r.$(".login-card")!.dispatchEvent(new r.doc.defaultView!.Event("submit"));
    await settle();
    expect(r.api.login).toHaveBeenCalledWith({ connection_id: 7, api_key: "bsk_yanlis" });
    expect(r.$(".login-card .error")!.textContent).toBe("Anahtar geçersiz.");
    (r.$("#login-key") as HTMLInputElement).value = "bsk_dogru";
    r.$(".login-card")!.dispatchEvent(new r.doc.defaultView!.Event("submit"));
    for (let i = 0; i < 5; i++) await settle();
    expect(r.$(".login")!.hidden).toBe(true);
    expect(r.$(".chat")!.hidden).toBe(false);
    expect(r.api.conversations).toHaveBeenCalled();
  });

  it("opens the newest conversation and sends a message into it with Enter", async () => {
    const r = await rig({ messages: [msg({ message_id: 5, role: "person", text: "selam" })] });
    r.push(snapshot());
    expect(r.$$(".list .item").map((b) => b.querySelector(".item-title")!.textContent)).toEqual(["Deniz feneri", "Kendiliğinden"]);
    expect(r.$(".title")!.textContent).toBe("Deniz feneri");
    expect(r.sent).toContainEqual({ type: "conversation_open", conversation_id: 1 });
    type(r, "  merhaba  ");
    enter(r);
    expect(r.sent.at(-1)).toEqual({ type: "send", text: "merhaba", conversation_id: 1 });
    expect((r.$(".composer .input") as HTMLTextAreaElement).value).toBe("");
  });

  it("streams the answer piece by piece and shows the queued message while it is written", async () => {
    const r = await rig();
    r.push(snapshot());
    r.push({ type: "message", ...msg({ message_id: 9, seq: 2, status: "streaming" }) });
    expect(r.$(".msg .typing")).not.toBeNull();
    r.push({ type: "chat_state", answering: { conversation_id: 1, message_id: 9, stopping: false }, queued: [] });
    r.push({ type: "chat_delta", message_id: 9, conversation_id: 1, text: "Mer" });
    r.push({ type: "chat_delta", message_id: 9, conversation_id: 1, text: "haba" });
    expect(r.$('.msg[data-id="9"] .body')!.textContent).toBe("Merhaba");
    expect(r.$('.msg[data-id="9"] .caret')).not.toBeNull();
    expect(r.$(".send")!.textContent).toBe("Sıraya ekle");
    type(r, "bir de bu");
    enter(r);
    expect(r.sent.at(-1)).toMatchObject({ type: "send", text: "bir de bu" });
    r.push({
      type: "chat_state",
      answering: { conversation_id: 1, message_id: 9, stopping: false },
      queued: [msg({ message_id: 10, role: "person", status: "queued", text: "bir de bu" }), msg({ message_id: 11, role: "person", status: "queued", text: "ve bu" })],
    });
    expect(r.$(".queue")!.hidden).toBe(false);
    expect(r.$(".queue .queue-text")!.textContent).toBe("bir de bu");
    expect(r.$(".queue")!.textContent).toContain("ve 1 mesaj daha");
  });

  it("stops the running answer and keeps the partial text with its reason", async () => {
    const r = await rig();
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 9, stopping: false }, queued: [] } }));
    const stop = r.$(".stop") as HTMLButtonElement;
    expect(stop.hidden).toBe(false);
    stop.click();
    expect(r.sent.at(-1)).toEqual({ type: "stop", conversation_id: 1 });
    r.push({ type: "chat_state", answering: { conversation_id: 1, message_id: 9, stopping: true }, queued: [] });
    expect(stop.disabled).toBe(true);
    expect(stop.textContent).toBe("Durduruluyor…");
    r.push({ type: "message", ...msg({ message_id: 9, seq: 2, status: "partial", text: "Yarısı", error: { error: text("person_stopped", "Kişi durdurdu."), detail: null, retry: false, next_try_at: null } }) });
    r.push({ type: "chat_state", answering: null, queued: [] });
    expect(r.$('.msg[data-id="9"] .tag')!.textContent).toBe("Yarım");
    expect(r.$('.msg[data-id="9"] .error-box')!.textContent).toContain("Kişi durdurdu.");
    expect(r.$('.msg[data-id="9"] .retry')).toBeNull();
    expect(stop.hidden).toBe(true);
  });

  it("sends now, which stops the running job and sends the draft at once", async () => {
    const r = await rig();
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 9, stopping: false }, queued: [] } }));
    const now = r.$(".send-now") as HTMLButtonElement;
    expect(now.hidden).toBe(false);
    expect(now.disabled).toBe(true);
    type(r, "vazgeç, şunu yap");
    expect(now.disabled).toBe(false);
    now.click();
    expect(r.sent.at(-1)).toEqual({ type: "send_now", text: "vazgeç, şunu yap", conversation_id: 1 });
  });

  it("shows each error state: retry button, countdown, step limit without retry", async () => {
    const r = await rig();
    r.push(snapshot());
    r.push({
      type: "message",
      ...msg({ message_id: 20, status: "error", error: { error: text("chat_model_error", "Model bir hata verdi."), detail: "Model çöktü.", retry: true, next_try_at: null } }),
    });
    const box = r.$('.msg[data-id="20"] .error-box')!;
    expect(box.textContent).toContain("Model bir hata verdi.");
    expect(box.querySelector(".detail")!.textContent).toBe("Model çöktü.");
    (box.querySelector(".retry") as HTMLButtonElement).click();
    expect(r.api.retry).toHaveBeenCalledWith(20);
    r.push({
      type: "message",
      ...msg({ message_id: 21, seq: 3, status: "streaming", error: { error: text("chat_retrying", "Yeniden denenecek."), detail: "Motor yok.", retry: false, next_try_at: Date.now() + 5_000 } }),
    });
    expect(r.$('.msg[data-id="21"] .countdown')!.textContent).toMatch(/^[45] sn sonra yeniden denenecek$/);
    r.push({
      type: "message",
      ...msg({ message_id: 22, seq: 4, status: "error", text: "yarım", error: { error: text("step_limit", "Adım sınırına ulaştı."), detail: "24 adım", retry: false, next_try_at: null } }),
    });
    expect(r.$('.msg[data-id="22"] .error-box')!.textContent).toContain("Adım sınırına ulaştı.");
    expect(r.$('.msg[data-id="22"] .retry')).toBeNull();
    r.push({ type: "refused", error: text("files_too_large", "Dosyalar çok büyük.") });
    expect(r.$(".banner.notice")!.hidden).toBe(false);
    expect(r.$(".banner.notice")!.textContent).toContain("Dosyalar çok büyük.");
  });

  it("never lets the agent's text run as HTML", async () => {
    const r = await rig();
    r.push(snapshot());
    const evil = `<img src=x onerror="window.hacked=1"><script>window.hacked=2</script>[x](javascript:window.hacked=3) ![y](https://evil.example/t.png)`;
    r.push({ type: "message", ...msg({ message_id: 30, text: evil }) });
    const body = r.$('.msg[data-id="30"] .body')!;
    expect(body.querySelector("img, script")).toBeNull();
    expect(body.querySelectorAll("a").length).toBe(0);
    expect(body.querySelector("[onerror], [href^='javascript']")).toBeNull();
    expect((r.doc.defaultView as unknown as { hacked?: number }).hacked).toBeUndefined();
    r.push({ type: "message", ...msg({ message_id: 31, seq: 2, role: "person", text: "<b>kalın değil</b>" }) });
    expect(r.$('.msg[data-id="31"] .body b')).toBeNull();
    expect(r.$('.msg[data-id="31"] .body')!.textContent).toBe("<b>kalın değil</b>");
  });

  it("refuses too many or too large files on the screen and sends the uploaded ones", async () => {
    const r = await rig();
    r.push(snapshot());
    const win = r.doc.defaultView!;
    const file = (name: string, size: number) => new win.File([new Uint8Array(size)], name, { type: "text/plain" }) as unknown as File;
    await r.panel.attach([file("a", 1), file("b", 1), file("c", 1), file("d", 1)]);
    expect(r.$(".banner.notice")!.textContent).toContain("en fazla 3 dosya");
    expect(r.api.upload).not.toHaveBeenCalled();
    await r.panel.attach([file("büyük", 1001)]);
    expect(r.$(".banner.notice")!.textContent).toContain("MB'ı geçemez");
    await r.panel.attach([file("not.txt", 10), file("liste.txt", 20)]);
    expect(r.$$(".composer .chip .chip-name").map((c) => c.textContent)).toEqual(["not.txt", "liste.txt"]);
    (r.$(".send") as HTMLButtonElement).click();
    expect(r.sent.at(-1)).toEqual({ type: "send", text: "", conversation_id: 1, attachments: [100, 101] });
    expect(r.$$(".composer .chip")).toHaveLength(0);
  });

  it("shows the approval warning and the connection state, and notifies while hidden", async () => {
    const r = await rig();
    r.push(snapshot({ connection: { connection_id: 7, name: "Ev", alive: true, hooks: "setup", warning: text("hooks_setup", "Kancalar kapalı.") } }));
    expect(r.$(".banner.warn")!.textContent).toBe("Kancalar kapalı.");
    expect(r.$(".status")!.textContent).toContain("Sunucuya bağlı");
    Object.defineProperty(r.doc, "hidden", { value: true, configurable: true });
    r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null });
    expect(r.$(".banner.approval")!.hidden).toBe(false);
    expect(r.$(".banner.approval")!.textContent).toContain("shell_run");
    expect(r.notified).toEqual([["Engram World", "Onay bekliyor: shell_run"]]);
    r.push({ type: "message", ...msg({ message_id: 40, conversation_id: 2, text: "Aklıma sen geldin." }) });
    expect(r.notified.at(-1)).toEqual(["Ajan yazdı", "Aklıma sen geldin."]);
    r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "allowed", item: null });
    expect(r.$(".banner.approval")!.hidden).toBe(true);
    r.setSocket("closed");
    expect(r.$(".status")!.textContent).toContain("koptu");
  });

  it("asks for a snapshot when events are skipped and goes back to sign-in when the key is dropped", async () => {
    const r = await rig();
    r.push(snapshot(), 5);
    r.push({ type: "chat_state", answering: null, queued: [] }, 8);
    expect(r.sent.at(-1)).toEqual({ type: "snapshot" });
    r.push({ type: "world_state", world_id: 1, name: "", open: false, reason: text("key_invalidated", "Anahtar artık geçersiz.") });
    for (let i = 0; i < 5; i++) await settle();
    expect(r.$(".login-card")).not.toBeNull();
    expect(r.$(".login-card .error")!.textContent).toBe("Anahtar artık geçersiz.");
  });

  it("renames and deletes a conversation after saying the delete is permanent", async () => {
    const r = await rig();
    r.push(snapshot());
    (r.$(".conv-tools .icon") as HTMLButtonElement).click();
    const input = r.$(".title-edit input") as HTMLInputElement;
    input.value = "Yeni ad";
    r.$(".title-edit")!.dispatchEvent(new r.doc.defaultView!.Event("submit"));
    await settle();
    expect(r.api.rename).toHaveBeenCalledWith(1, "Yeni ad");
    expect(r.$(".title")!.textContent).toBe("Yeni ad");
    (r.$(".conv-tools .danger") as HTMLButtonElement).click();
    expect(r.$(".confirm")!.hidden).toBe(false);
    expect(r.$(".confirm")!.textContent).toContain("BlackShard'daki hafızayı etkilemez");
    (r.$(".confirm .danger-solid") as HTMLButtonElement).click();
    await settle();
    expect(r.api.remove).toHaveBeenCalledWith(1);
    r.push({ type: "conversation_gone", conversation_id: 1 });
    expect(r.$$(".list .item")).toHaveLength(1);
    expect(r.$(".title")!.textContent).toBe("Yeni sohbet");
  });

  it("starts a new conversation and follows it once the server creates it", async () => {
    const r = await rig({ conversations: [] });
    r.push(snapshot());
    expect(r.$(".list .empty")!.textContent).toContain("Henüz sohbet yok");
    type(r, "ilk mesaj");
    enter(r);
    expect(r.sent.at(-1)).toEqual({ type: "send", text: "ilk mesaj" });
    r.push({ type: "conversation", conversation_id: 3, title: "ilk mesaj", self_started: false, created_at: 5, updated_at: 5 });
    r.push({ type: "message", ...msg({ message_id: 50, conversation_id: 3, role: "person", status: "queued", text: "ilk mesaj" }) });
    expect(r.$(".title")!.textContent).toBe("ilk mesaj");
    expect(r.$('.msg[data-id="50"] .tag')!.textContent).toBe("Sırada");
  });
});
