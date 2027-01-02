import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished } from "vitest";

import { ApiError, C1, C2, msg, rig, settle, snapshot, text, type Rig } from "./rig";
import { pick } from "./pick";

function type(r: Rig, value: string) {
  fireEvent.change(r.$("[data-composer] textarea")!, { target: { value } });
}

function enter(r: Rig, init: KeyboardEventInit = {}) {
  fireEvent.keyDown(r.$("[data-composer] textarea")!, { key: "Enter", ...init });
}

const row = (id: number) => document.querySelector(`li[data-id="${id}"]`) as HTMLElement | null;

const watched: { el: Element; fire: () => void }[] = [];

class Watching {
  constructor(private readonly seen: IntersectionObserverCallback) {}
  observe(el: Element): void {
    watched.push({ el, fire: () => this.seen([{ isIntersecting: true, target: el } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver) });
  }
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return [];
  }
}

function scrolledTo(el: Element): void {
  [...watched].reverse().find((w) => w.el === el)?.fire();
}

async function openMenu(name: string, root?: HTMLElement) {
  const trigger = (root ? within(root) : screen).getByRole("button", { name });
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  await settle(2);
}

describe("the chat panel", () => {
  it("asks for a connection and a key when there is no session and signs in with them", async () => {
    const r = await rig({ signed: false });
    expect(r.$("[data-login]")).not.toBeNull();
    expect(r.$("[data-login-connection]")!.textContent).toBe("Ev");
    r.api.login.mockRejectedValueOnce(new ApiError(401, text("invalid_key", "Anahtar geçersiz.")));
    fireEvent.change(r.$("#login-key")!, { target: { value: " bsk_yanlis " } });
    fireEvent.submit(r.$("[data-login]")!);
    await settle();
    expect(r.api.login).toHaveBeenCalledWith({ connection_id: 7, api_key: "bsk_yanlis" });
    expect(r.$("[data-login-error]")!.textContent).toBe("Anahtar geçersiz.");
    for (const [code, words] of [
      ["unreachable", "BlackShard'a ulaşılamıyor."],
      ["rate_limited", "Çok fazla hatalı deneme."],
    ]) {
      r.api.login.mockRejectedValueOnce(new ApiError(code === "rate_limited" ? 429 : 503, text(code, words)));
      fireEvent.submit(r.$("[data-login]")!);
      await settle();
      expect(r.$("[data-login-error]")!.textContent).toBe(words);
    }
    fireEvent.change(r.$("#login-key")!, { target: { value: "bsk_dogru" } });
    fireEvent.submit(r.$("[data-login]")!);
    await settle();
    expect(r.$("[data-login]")).toBeNull();
    expect(r.$("[data-composer]")).not.toBeNull();
    expect(r.api.conversations).toHaveBeenCalled();
  });

  it("opens the newest conversation and sends a message into it with Enter", async () => {
    const r = await rig({ messages: [msg({ message_id: 5, role: "person", text: "selam" })] });
    r.push(snapshot());
    expect(r.$$("[data-conversation] [data-title]").map((b) => b.textContent)).toEqual(["Deniz feneri", "Kendiliğinden"]);
    expect(r.$("[data-conversation-title]")!.textContent).toBe("Deniz feneri");
    expect(r.$('[data-conversation="1"] button')!.getAttribute("aria-current")).toBe("true");
    expect(r.sent).toContainEqual({ type: "conversation_open", conversation_id: 1 });
    type(r, "  merhaba  ");
    enter(r);
    expect(r.sent.at(-1)).toEqual({ type: "send", text: "merhaba", conversation_id: 1, nonce: expect.any(String) });
    expect((r.$("[data-composer] textarea") as HTMLTextAreaElement).value).toBe("");
  });

  it("streams the answer piece by piece and shows the queued message while it is written", async () => {
    const r = await rig();
    r.push(snapshot());
    r.push({ type: "message", ...msg({ message_id: 9, seq: 2, status: "streaming" }) });
    expect(within(row(9)!).getByRole("status").textContent).toBe("Hatırlamaya çalışıyor");
    r.push({ type: "chat_state", answering: { conversation_id: 1, message_id: 9, stopping: false }, queued: [] });
    r.push({ type: "chat_delta", message_id: 9, conversation_id: 1, text: "Mer", at: 0 });
    r.push({ type: "chat_delta", message_id: 9, conversation_id: 1, text: "haba", at: 3 });
    expect(row(9)!.querySelector("p")!.textContent).toBe("Merhaba");
    expect(row(9)!.querySelector("[data-caret]")).not.toBeNull();
    expect(r.$('[data-action="send"]')!.getAttribute("aria-label")).toBe("Sıraya ekle");
    type(r, "bir de bu");
    enter(r);
    expect(r.sent.at(-1)).toMatchObject({ type: "send", text: "bir de bu" });
    r.push({
      type: "chat_state",
      answering: { conversation_id: 1, message_id: 9, stopping: false },
      queued: [msg({ message_id: 10, role: "person", status: "queued", text: "bir de bu" }), msg({ message_id: 11, role: "person", status: "queued", text: "ve bu" })],
    });
    expect(r.$("[data-queue-text]")!.textContent).toBe("bir de bu");
    expect(r.$("[data-queue]")!.textContent).toContain("ve 1 mesaj daha");
  });

  it("stops the running answer and keeps the partial text with its reason", async () => {
    const r = await rig();
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 9, stopping: false }, queued: [] } }));
    const stop = () => r.$('[data-action="stop"]') as HTMLButtonElement | null;
    expect(stop()).not.toBeNull();
    fireEvent.click(stop()!);
    expect(r.sent.at(-1)).toEqual({ type: "stop", conversation_id: 1 });
    r.push({ type: "chat_state", answering: { conversation_id: 1, message_id: 9, stopping: true }, queued: [] });
    expect(stop()!.disabled).toBe(true);
    expect(stop()!.getAttribute("aria-label")).toBe("Durduruluyor…");
    r.push({ type: "message", ...msg({ message_id: 9, seq: 2, status: "partial", text: "Yarısı", error: { error: text("person_stopped", "Kişi durdurdu."), detail: null, retry: false, next_try_at: null } }) });
    r.push({ type: "chat_state", answering: null, queued: [] });
    expect(row(9)!.querySelector("[data-badge]")!.textContent).toBe("Durduruldu");
    expect(row(9)!.querySelector('[data-error="soft"]')!.textContent).toContain("Kişi durdurdu.");
    expect(within(row(9)!).queryByRole("button", { name: /Yeniden dene/ })).toBeNull();
    expect(stop()).toBeNull();
  });

  it("sends now, which stops the running job and sends the draft at once", async () => {
    const r = await rig();
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 9, stopping: false }, queued: [] } }));
    const now = () => r.$('[data-action="send-now"]') as HTMLButtonElement;
    expect(now().disabled).toBe(true);
    type(r, "vazgeç, şunu yap");
    expect(now().disabled).toBe(false);
    fireEvent.click(now());
    expect(r.sent.at(-1)).toEqual({ type: "send_now", text: "vazgeç, şunu yap", conversation_id: 1, nonce: expect.any(String) });
    type(r, "bir daha");
    enter(r, { ctrlKey: true });
    expect(r.sent.at(-1)).toEqual({ type: "send_now", text: "bir daha", conversation_id: 1, nonce: expect.any(String) });
  });

  it("shows each error state: retry button, countdown, step limit without retry", async () => {
    const r = await rig();
    r.push(snapshot());
    r.push({ type: "message", ...msg({ message_id: 20, status: "error", error: { error: text("chat_model_error", "Model bir hata verdi."), detail: "Model çöktü.", retry: true, next_try_at: null } }) });
    const box = row(20)!.querySelector('[data-error="error"]')!;
    expect(box.textContent).toContain("Model bir hata verdi.");
    expect(box.querySelector("[data-detail] summary")!.textContent).toBe("Teknik ayrıntı");
    expect(box.querySelector("[data-detail] p")!.textContent).toBe("Model çöktü.");
    fireEvent.click(within(row(20)!).getByRole("button", { name: /Yeniden dene/ }));
    expect(r.api.retry).toHaveBeenCalledWith(20);
    r.push({ type: "message", ...msg({ message_id: 21, seq: 3, status: "streaming", error: { error: text("chat_retrying", "Yeniden denenecek."), detail: "Motor yok.", retry: false, next_try_at: Date.now() + 5_000 } }) });
    expect(row(21)!.querySelector("[data-countdown]")!.textContent).toMatch(/^[45] sn sonra yeniden denenecek$/);
    r.push({ type: "message", ...msg({ message_id: 22, seq: 4, status: "error", text: "yarım", error: { error: text("step_limit", "Adım sınırına ulaştı."), detail: "24 adım", retry: false, next_try_at: null } }) });
    expect(row(22)!.querySelector('[data-error="error"]')!.textContent).toContain("Adım sınırına ulaştı.");
    expect(within(row(22)!).queryByRole("button", { name: /Yeniden dene/ })).toBeNull();
    r.push({ type: "refused", error: text("files_too_large", "Dosyalar çok büyük.") });
    expect(document.body.textContent).toContain("Dosyalar çok büyük.");
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    expect(document.body.textContent).not.toContain("Dosyalar çok büyük.");
  });

  it("shows a robot report as one line and keeps its text out of the panel", async () => {
    const r = await rig();
    r.push(snapshot());
    r.push({ type: "message", ...msg({ message_id: 40, seq: 2, role: "robots", text: "(Your helpers have finished) ### Deniz (done) rapor" }) });
    const line = row(40)!;
    expect(line.getAttribute("data-role")).toBe("robots");
    expect(line.querySelector("[data-robots]")!.textContent).toContain("Robot raporunu getirdi");
    expect(line.textContent).not.toContain("Deniz");
  });

  it("says the robots reported only on a line that carries a report, not on a message a robot sent while it works", async () => {
    const r = await rig();
    r.push(snapshot());
    r.push({ type: "message", ...msg({ message_id: 41, seq: 2, role: "robots", text: "(One of your helpers sent you a message) ### Deniz yarısı", origin: "robot_message" }) });
    r.push({ type: "message", ...msg({ message_id: 42, seq: 3, role: "robots", text: "(Your helpers have finished) ### Deniz (done) rapor", origin: "robot_report" }) });
    expect(row(41)!.querySelector("[data-robots]")!.textContent).toContain("Bir robot çalışırken yazdı");
    expect(row(41)!.textContent).not.toContain("raporunu getirdi");
    expect(row(42)!.querySelector("[data-robots]")!.textContent).toContain("Robot raporunu getirdi");
    expect(document.querySelectorAll("[data-robots]").length).toBe(2);
    expect([...document.querySelectorAll("[data-robots]")].filter((x) => x.textContent!.includes("raporunu getirdi")).length).toBe(1);
  });

  it("never lets the agent's text run as HTML", async () => {
    const r = await rig();
    r.push(snapshot());
    const evil = `<img src=x onerror="window.hacked=1"><script>window.hacked=2</script>[x](javascript:window.hacked=3) ![y](https://evil.example/t.png)`;
    r.push({ type: "message", ...msg({ message_id: 30, text: evil }) });
    const body = row(30)!;
    expect(body.querySelector("img, script")).toBeNull();
    expect([...body.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["https://evil.example/t.png"]);
    expect(body.querySelector("[onerror], [href^='javascript']")).toBeNull();
    expect((window as unknown as { hacked?: number }).hacked).toBeUndefined();
    r.push({ type: "message", ...msg({ message_id: 31, seq: 2, role: "person", text: "<b>kalın değil</b>" }) });
    expect(row(31)!.querySelector("[data-body] b")).toBeNull();
    expect(row(31)!.querySelector("[data-body]")!.textContent).toBe("kalın değil");
  });

  it("refuses too many or too large files on the screen and sends the uploaded ones", async () => {
    const r = await rig();
    r.push(snapshot());
    const file = (name: string, size: number) => new File([new Uint8Array(size)], name, { type: "text/plain" });
    await act(() => r.c.attach([file("a", 1), file("b", 1), file("c", 1), file("d", 1)]));
    expect(document.body.textContent).toContain("en fazla 3 dosya");
    expect(r.api.upload).not.toHaveBeenCalled();
    await act(() => r.c.attach([file("büyük", 1001)]));
    expect(document.body.textContent).toContain("MB'ı geçemez");
    await act(() => r.c.attach([file("not.txt", 10), file("liste.txt", 20)]));
    expect(r.$$("[data-composer] [data-chip-name]").map((c) => c.textContent)).toEqual(["not.txt", "liste.txt"]);
    fireEvent.click(r.$('[data-action="send"]')!);
    expect(r.sent.at(-1)).toEqual({ type: "send", text: "", conversation_id: 1, attachments: [100, 101], nonce: expect.any(String) });
    expect(r.$$("[data-composer] [data-chip]")).toHaveLength(0);
  });

  it("shows the approval warning and the connection state, and notifies while hidden", async () => {
    const r = await rig();
    r.push(snapshot({ connection: { connection_id: 7, name: "Ev", alive: true, blackshard: "ready", hooks: "setup", warning: text("hooks_setup", "Kancalar kapalı.") } }));
    expect(r.$("[data-warning]")!.textContent).toBe("Kancalar kapalı.");
    expect(r.$("[data-status] .sr-only")!.textContent).toBe("Kancalar kapalı. · Ev");
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    try {
      r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null });
      expect(r.$("[data-approval]")!.textContent).not.toContain("shell_run");
      expect(r.notified).toEqual([["Engram", "Onay bekliyor: Komut çalıştırma"]]);
      expect(r.$("[data-approval-title]")!.textContent).toBe("Engram bir komut çalıştırmak istiyor");
      expect(r.$("[data-approval]")!.textContent).not.toContain("Komut çalıştırma");
      r.push({ type: "message", ...msg({ message_id: 40, conversation_id: 2, text: "Aklıma sen geldin." }) });
      expect(r.notified.at(-1)).toEqual(["Engram yazdı", "Aklıma sen geldin."]);
    } finally {
      Object.defineProperty(document, "hidden", { value: false, configurable: true });
    }
    r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "allowed", item: null });
    expect(r.$("[data-approval]")).toBeNull();
    r.setSocket("closed");
    expect(r.$("[data-status]")!.textContent).toContain("koptu");
  });

  it("asks for a snapshot when events are skipped and goes back to sign-in when the key is dropped", async () => {
    const r = await rig();
    r.push(snapshot(), 5);
    r.push({ type: "chat_state", answering: null, queued: [] }, 8);
    expect(r.sent.at(-1)).toEqual({ type: "snapshot" });
    r.push({ type: "world_state", world_id: 1, name: "", open: false, reason: text("key_invalidated", "Anahtar artık geçersiz.") });
    await settle();
    expect(r.$("[data-login]")).not.toBeNull();
    expect(r.$("[data-login-error]")!.textContent).toBe("Anahtar artık geçersiz.");
  });

  it("renames from the options menu and deletes only after asking, staying open with the error when it fails", async () => {
    const r = await rig();
    r.push(snapshot());
    await openMenu("Sohbet seçenekleri");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Adını değiştir" }));
    const input = r.$("[data-rename] input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Yeni ad" } });
    fireEvent.submit(r.$("[data-rename]")!);
    expect(r.$("[data-conversation-title]")!.textContent).toBe("Yeni ad");
    await settle();
    expect(r.api.rename).toHaveBeenCalledWith(1, "Yeni ad");
    await openMenu("Sohbet seçenekleri");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sil" }));
    await settle();
    let dialog = await screen.findByRole("alertdialog");
    expect(dialog.hasAttribute("data-delete-chat")).toBe(true);
    expect(within(dialog).getByRole("heading").textContent).toBe("Sohbet silinsin mi?");
    expect(dialog.textContent).toContain("“Yeni ad” sohbeti; ekleri, cevaplardaki dosyalar ve sohbet özetiyle birlikte kalıcı olarak silinir.");
    expect(dialog.textContent).toContain("Engramın bu sohbette BlackShard'a kendi kaydettiği anılar ve yaptığı yapıtlar kalır");
    expect(dialog.textContent).toContain("BlackShard'ın hafızası etkilenmez.");
    expect(dialog.textContent).not.toContain("engram konuşması");
    expect(r.$("[data-toast]")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
    await settle();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(r.api.remove).not.toHaveBeenCalled();
    expect(r.$$("[data-conversation]")).toHaveLength(2);

    r.api.remove.mockRejectedValueOnce(new ApiError(500, text("storage", "Kayıt yazılamadı.")));
    await openMenu("Sohbet seçenekleri");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sil" }));
    await settle();
    dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sil" }));
    await settle();
    dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByRole("alert").textContent).toBe("Kayıt yazılamadı.");
    expect(r.$$("[data-conversation]")).toHaveLength(2);
    expect(r.$("[data-conversation-title]")!.textContent).toBe("Yeni ad");

    let finish!: () => void;
    r.api.remove.mockImplementationOnce(() => new Promise<void>((ok) => (finish = ok)));
    const confirm = within(dialog).getByRole("button", { name: "Sil" });
    fireEvent.click(confirm);
    await settle(2);
    expect(confirm.hasAttribute("disabled")).toBe(true);
    expect(confirm.getAttribute("aria-busy")).toBe("true");
    expect((within(dialog).getByRole("button", { name: "Vazgeç" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).queryByRole("alert")).toBeNull();
    await act(async () => finish());
    await settle();
    expect(r.api.remove).toHaveBeenCalledTimes(2);
    expect(r.api.remove).toHaveBeenLastCalledWith(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(r.$$("[data-conversation]")).toHaveLength(1);
    expect(r.$("[data-conversation-title]")!.textContent).toBe("Kendiliğinden");
    r.push({ type: "conversation_gone", conversation_id: 1 });
    expect(r.$$("[data-conversation]")).toHaveLength(1);
  });

  it("warns before deleting a chat with accepted Collective work, from its header or from the list, as BlackShard does", async () => {
    const r = await rig({ conversations: [{ ...C1, engram: true }, { ...C2, engram: true }] });
    r.api.working.mockImplementation(async (id: number) =>
      id === 2
        ? [
            { peer: "p".repeat(64), name: "Ayşe Yılmaz-Karaköseoğlu", offer: "a" },
            { peer: "q".repeat(64), name: null, offer: "b" },
          ]
        : [],
    );
    r.push(snapshot());
    await settle();
    await openMenu("Sohbet seçenekleri");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sil" }));
    await settle();
    let dialog = await screen.findByRole("alertdialog");
    expect(r.api.working).toHaveBeenLastCalledWith(1);
    expect(dialog.querySelector("[data-delete-working]")).toBeNull();
    expect(dialog.textContent).toContain("BlackShard'daki engram konuşması silinmez.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /^Sohbetleri göster/ }));
    await settle();
    await openMenu("Sohbet seçenekleri", r.$('li[data-conversation="2"]') as HTMLElement);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sil" }));
    await settle();
    dialog = await screen.findByRole("alertdialog");
    expect(r.api.working).toHaveBeenLastCalledWith(2);
    expect(dialog.textContent).toContain("“Kendiliğinden” sohbeti;");
    const warning = await within(dialog).findByText(/ile kabul edilmiş bir iş var/);
    expect(warning.closest("[data-delete-working]")).not.toBeNull();
    expect(warning.textContent).toBe("Ayşe Yılmaz-Karaköseoğlu, qqqqqq…qqqq ile kabul edilmiş bir iş var. Silersen ya da engellersen parası iade edilmez.");
  });

  it("starts a new conversation and follows it once the server creates it", async () => {
    const r = await rig({ conversations: [] });
    r.push(snapshot());
    expect(r.$("[data-fresh]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sohbetleri göster" }));
    expect(document.body.textContent).toContain("İlk mesajını yazdığında sohbetlerin burada listelenir.");
    type(r, "ilk mesaj");
    enter(r);
    expect(r.sent.at(-1)).toEqual({ type: "send", text: "ilk mesaj", nonce: expect.any(String) });
    r.push({ type: "conversation", conversation_id: 3, title: "ilk mesaj", self_started: false, created_at: 5, updated_at: 5 });
    r.push({ type: "message", ...msg({ message_id: 50, conversation_id: 3, role: "person", status: "queued", text: "ilk mesaj" }) });
    expect(r.$("[data-conversation-title]")!.textContent).toBe("ilk mesaj");
    expect(row(50)!.querySelector("[data-badge]")!.textContent).toBe("Sırada");
  });

  it("searches, sorts and loads more conversations", async () => {
    const before = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = Watching as unknown as typeof IntersectionObserver;
    onTestFinished(() => {
      globalThis.IntersectionObserver = before;
    });
    const r = await rig({ conversations: [C1, C2] });
    r.push(snapshot());
    fireEvent.click(screen.getByRole("button", { name: "Sohbetleri göster" }));
    r.api.conversations.mockResolvedValueOnce({ conversations: [C1], total: 3, next_offset: 1 });
    await pick(screen.getByRole("combobox", { name: "Sırala" }), "oldest");
    await settle();
    expect(r.api.conversations).toHaveBeenLastCalledWith({ query: undefined, sort: "oldest", offset: 0 });
    r.api.conversations.mockResolvedValueOnce({ conversations: [C2], total: 3, next_offset: null });
    act(() => scrolledTo(r.$("[data-list-more]")!));
    await settle();
    expect(r.api.conversations).toHaveBeenLastCalledWith({ query: undefined, sort: "oldest", offset: 1 });
    expect(r.$$("[data-conversation]")).toHaveLength(2);
    r.api.conversations.mockResolvedValueOnce({ conversations: [], total: 0, next_offset: null });
    fireEvent.change(screen.getByRole("searchbox", { name: "Sohbetlerde ara" }), { target: { value: "yok" } });
    await act(() => new Promise((res) => setTimeout(res, 300)));
    await settle();
    expect(r.api.conversations).toHaveBeenLastCalledWith({ query: "yok", sort: "oldest", offset: 0 });
    expect(document.body.textContent).toContain("Aramana uyan sohbet yok");
  });

  it("switches the language of every label at once", async () => {
    const r = await rig();
    r.push(snapshot());
    expect(r.$("[data-composer] textarea")!.getAttribute("placeholder")).toBe("Bir şey sor ya da anlat…");
    act(() => r.c.setLang("en"));
    expect(r.$("[data-composer] textarea")!.getAttribute("placeholder")).toBe("Ask or tell me anything…");
    expect(document.documentElement.lang).toBe("en");
    expect(r.api.changePreferences).toHaveBeenCalledWith({ language: "en" });
  });
});

