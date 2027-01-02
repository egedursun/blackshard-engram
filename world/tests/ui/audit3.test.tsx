import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LangContext } from "../../src/ui/i18n";
import { MediaProvider, ChatImage } from "../../src/ui/chat/media";
import { Trace } from "../../src/ui/chat/trace";
import { traceHeader } from "../../src/ui/chat/tool-describe";
import { t } from "../../src/panel/strings";
import { ITEMS as ITEM_NAMES } from "../../src/names";
import { C1, C2, msg, rig, settle, snapshot, text } from "./rig";

const ROOT = join(__dirname, "..", "..");

const record = (over: Record<string, unknown>) => ({ id: 1, kind: "tool", name: "shell_run", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j9", started_at: 1_000, ended_at: 1_400, input: "{}", result: null, shortened: false, ...over });

const writing = record({ id: 1, name: "artifact_create", status: "running", ended_at: null, input: JSON.stringify({ title: "Esc testi", kind: "document", content: "# Esc\n\nmetin" }) });
const written = record({ id: 1, name: "artifact_create", status: "done", input: JSON.stringify({ title: "Esc testi", kind: "document", content: "# Esc\n\nmetin" }), result: JSON.stringify({ artifact: { id: "esc1", version: 1, title: "Esc testi", kind: "document" } }) });

const stops = (sent: unknown[]) => sent.filter((m) => (m as { type: string }).type === "stop");

async function writingTurn() {
  const r = await rig({ messages: [msg({ message_id: 1, role: "person", text: "Bir belge yaz" }), msg({ message_id: 2, seq: 2, text: "", status: "streaming", job_id: "j9" })] });
  r.api.activity.mockResolvedValue({ total: 1, offset: 0, next_offset: null, hidden_idle: 0, records: [writing] });
  r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 2, stopping: false }, queued: [] } }));
  await act(() => r.c.select(1));
  await settle();
  return r;
}

describe("B1. Esc closes the docked artifact before it ever stops the job", () => {
  it("closes the auto-opened viewer from the composer, sends no stop, keeps the card closed while it is written as BlackShard does, and stops only once nothing is open", async () => {
    const r = await writingTurn();
    await waitFor(() => expect(r.$("[data-artifact-viewer]")).not.toBeNull());
    const box = r.$("[data-composer] textarea")!;
    box.focus();
    fireEvent.keyDown(box, { key: "Escape" });
    await settle();
    expect(stops(r.sent)).toHaveLength(0);
    expect(r.$("[data-artifact-viewer]")).toBeNull();
    expect(r.$("[data-artifact]")!.hasAttribute("disabled")).toBe(true);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(stops(r.sent)).toEqual([{ type: "stop", conversation_id: 1 }]);
  });

  it("never stops while the docked viewer is open even when its own handler didn't run first", async () => {
    const r = await writingTurn();
    expect(r.c.escapeStop()).toBe(false);
    expect(r.c.overlayOpen()).toBe(true);
    expect(stops(r.sent)).toHaveLength(0);
  });

  it("ignores Escape that an open menu or field already handled", async () => {
    const r = await writingTurn();
    act(() => fireEvent.click(r.$("[data-artifact-viewer]")!.parentElement!.querySelector('button[aria-label="Kapat"]')!));
    await settle();
    const box = r.$("[data-composer] textarea")!;
    const handled = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    handled.preventDefault();
    act(() => void box.dispatchEvent(handled));
    expect(stops(r.sent)).toHaveLength(0);
  });
});

describe("M1. the artifact dock leaves the world visible", () => {
  it("auto-opens beside the chat, never over the whole scene, and closes by itself when the writing ends", async () => {
    const r = await writingTurn();
    const viewer = r.$("[data-artifact-viewer]")!;
    expect(viewer.getAttribute("data-artifact-docked")).toBe("true");
    const dock = r.$("[data-artifact-dock]")!;
    expect(dock.className).toContain("right-[calc(var(--panel-w)+12px)]");
    expect(dock.className).not.toMatch(/(^| )left-4( |$)/);
    expect(dock.className).toMatch(/w-\[min\(460px/);
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull();
    r.api.activity.mockResolvedValue({ total: 1, offset: 0, next_offset: null, hidden_idle: 0, records: [written] });
    r.push({ type: "step", ...written });
    await settle();
    expect(r.$("[data-artifact-viewer]")).toBeNull();
    expect(r.$("[data-artifact]")!.getAttribute("data-artifact-active")).toBeNull();
  });

  it("tells the world how much of it the dock covers, and that nothing is covered once it closes", async () => {
    const seen: number[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent<{ right: number }>).detail.right);
    document.addEventListener("engram-world:scene-inset", listen);
    const r = await writingTurn();
    expect(r.$("[data-artifact-dock]")).not.toBeNull();
    expect(seen.length).toBeGreaterThan(0);
    r.push({ type: "step", ...written });
    await settle();
    expect(r.$("[data-artifact-dock]")).toBeNull();
    expect(seen.at(-1)).toBe(0);
    document.removeEventListener("engram-world:scene-inset", listen);
  });

  it("opens by hand into the same side dock, which stays until it is closed", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "Yazdım.", job_id: "j9" })] });
    r.api.activity.mockResolvedValue({ total: 1, offset: 0, next_offset: null, hidden_idle: 0, records: [written] });
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    expect(r.$("[data-artifact-viewer]")).toBeNull();
    act(() => fireEvent.click(r.$("[data-artifact]")!));
    await settle();
    expect(r.$("[data-artifact-viewer]")!.getAttribute("data-artifact-docked")).toBe("true");
    expect(r.$("[data-artifact-dock]")!.className).toContain("right-[calc(var(--panel-w)+12px)]");
    await act(async () => await new Promise((ok) => setTimeout(ok, 300)));
    expect(r.$("[data-artifact-viewer]")).not.toBeNull();
  });
});

class Width {
  static px = 400;
  constructor(private readonly seen: ResizeObserverCallback) {}
  observe(): void {
    this.seen([{ contentRect: { width: Width.px }, borderBoxSize: [{ inlineSize: Width.px }] } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve(): void {}
  disconnect(): void {}
}

describe("M10. the header at the desktop minimum window", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("folds shortcuts, the guide and the language into one menu and the chat's tasks and made into its options when the panel is narrow", async () => {
    vi.stubGlobal("ResizeObserver", Width);
    const r = await rig({ messages: [msg({ message_id: 2, text: "tamam" })] });
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    const head = r.$("[data-panel-header]")!;
    expect(head.hasAttribute("data-narrow")).toBe(true);
    expect(head.querySelector('[data-action="shortcuts"]')).toBeNull();
    expect(head.querySelector('[data-action="info"]')).toBeNull();
    expect(within(head).queryByRole("button", { name: /^TR · Dil/ })).toBeNull();
    expect(head.querySelector('[data-action="activity"]')).not.toBeNull();
    expect(head.querySelector('[data-action="settings"]')).not.toBeNull();
    const more = head.querySelector<HTMLButtonElement>('[data-action="more"]')!;
    expect(more.getAttribute("aria-label")).toBe("Diğer seçenekler · Dil: Türkçe");
    act(() => {
      fireEvent.pointerDown(more, { button: 0, pointerType: "mouse" });
    });
    await settle();
    const menu = document.querySelector("[data-header-more]") as HTMLElement;
    expect([...menu.querySelectorAll('[role="menuitem"]')].map((x) => x.textContent)).toEqual(["Klavye kısayolları", "Hakkında", "Başka anahtarla gir", "Çıkış yap"]);
    expect([...menu.querySelectorAll('[role="menuitemradio"]')].map((x) => [x.textContent, x.getAttribute("aria-checked")])).toEqual([
      ["Türkçe", "true"],
      ["English", "false"],
    ]);
    act(() => fireEvent.click(within(menu).getByRole("menuitemradio", { name: "English" })));
    await settle();
    expect(r.c.ui.lang).toBe("en");
    const conv = r.$("[data-conversation-header]")!;
    expect(conv.hasAttribute("data-narrow")).toBe(true);
    expect(within(conv).queryByRole("button", { name: "Tasks" })).toBeNull();
    expect(within(conv).queryByRole("button", { name: "Made" })).toBeNull();
    act(() => {
      fireEvent.pointerDown(within(conv).getByRole("button", { name: "Conversation options" }), { button: 0, pointerType: "mouse" });
    });
    await settle();
    expect(screen.getAllByRole("menuitem").map((x) => x.textContent)).toEqual(["Tasks", "Made", "Rename", "Name of the person writing", "Delete"]);
    act(() => fireEvent.click(screen.getByRole("menuitem", { name: "Tasks" })));
    await settle();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("keeps every button in the header when the panel is wide, with only the language and the account in its more menu", async () => {
    Width.px = 560;
    vi.stubGlobal("ResizeObserver", Width);
    const r = await rig({ messages: [msg({ message_id: 2, text: "tamam" })] });
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    const head = r.$("[data-panel-header]")!;
    expect(head.hasAttribute("data-narrow")).toBe(false);
    expect(head.querySelector('[data-action="more"]')).not.toBeNull();
    expect(head.querySelector('[data-action="shortcuts"]')).not.toBeNull();
    expect(head.querySelector('[data-action="info"]')).not.toBeNull();
    expect(within(r.$("[data-conversation-header]")!).getByRole("button", { name: "Görevler" })).not.toBeNull();
    Width.px = 400;
  });
});

const step = (name: string, over: Record<string, unknown> = {}) => ({ name, status: "done", input: "{}", result: "{}", ...over });

describe("minors. the trace says what each step did", () => {
  it("titles ask_user and the photo and face steps with their own BlackShard words, never as a memory search", () => {
    expect(traceHeader([step("ask_user")], false, "tr").title).toBe("Sana sordu");
    expect(traceHeader([step("ask_user")], false, "en").title).toBe("Asked you");
    expect(traceHeader([step("see_own_face")], false, "tr").title).toBe("Kendi yüzüne baktı");
    expect(traceHeader([step("see_own_body")], false, "en").title).toBe("Looked at their own body");
    expect(traceHeader([step("search_photos"), step("search_photos")], false, "tr").title).toBe("Fotoğraflarda aradı");
    expect(traceHeader([step("search_photos"), step("see_own_face")], false, "tr").title).toBe("Fotoğraflarına baktı");
    expect(traceHeader([step("search_photos"), step("see_own_face")], false, "en").title).toBe("Looked at photos");
    for (const steps of [[step("ask_user")], [step("see_own_face")], [step("view_photos"), step("list_photos")], [step("ask_user"), step("search_photos")]]) expect(traceHeader(steps, false, "tr").title).not.toBe("Hafızasında araştırdı");
    expect(traceHeader([step("SearchIndexTool")], false, "tr").title).toBe("Hafızasında araştırdı");
  });

  it("calls a denied approval Reddedildi, not Durduruldu", () => {
    expect(traceHeader([step("shell_run", { status: "denied" })], false, "tr")).toEqual({ title: "Reddedildi", detail: "1 adım" });
    expect(traceHeader([step("shell_run", { status: "denied" })], false, "en").title).toBe("Denied");
    expect(traceHeader([step("shell_run", { status: "cancelled" })], false, "tr").title).toBe("Durduruldu");
  });
});

describe("minors. photo tool pictures", () => {
  const trace = (images: number) => [
    { id: 41, name: "search_photos", title: "Fotoğraflarda arama", status: "done", took: "9 sn", input: '{"query":"deniz"}', result: "{}", shortened: false, images: Array.from({ length: images }, () => ({ mime: "image/jpeg", width: 512, height: 512 })) },
    { id: 42, name: "see_own_face", title: "Kendi yüzüne bakma", status: "done", took: "16 sn", input: "{}", result: "{}", shortened: false, images: [{ mime: "image/png", width: 256, height: 256 }] },
  ];

  it("counts and shows search_photos pictures even when the result lists none, and shows every picture while the trace is folded", () => {
    render(
      <LangContext.Provider value="tr">
        <MediaProvider>
          <Trace live={false} steps={trace(7)} />
        </MediaProvider>
      </LangContext.Provider>,
    );
    const strip = document.querySelector("[data-trace-pictures]")!;
    expect(strip.querySelectorAll("[data-trace-picture] img")).toHaveLength(6);
    expect(within(strip as HTMLElement).getByRole("button", { name: "2 görsel daha, adımları göster" }).textContent).toBe("+2");
    act(() => fireEvent.click(document.querySelector("[data-trace] > button")!));
    expect(document.querySelector("[data-trace-pictures]")).toBeNull();
    const photos = document.querySelector('[data-trace-step="search_photos"]')!;
    expect(photos.querySelector("[data-step-title]")!.textContent).toBe("Fotoğraflarda aradı · 7 fotoğraf");
    act(() => fireEvent.click(photos.querySelector("button")!));
    expect(photos.querySelectorAll("[data-tool-image] img")).toHaveLength(7);
  });

  it("opens a small picture in a lightbox at its own size, as BlackShard does", async () => {
    render(
      <LangContext.Provider value="tr">
        <MediaProvider>
          <ChatImage id="face" url="/api/tool-images/42/0" name="Kendi yüzüne bakma" />
        </MediaProvider>
      </LangContext.Provider>,
    );
    act(() => fireEvent.click(screen.getByRole("button", { name: /Kendi yüzüne bakma/ })));
    const img = await waitFor(() => {
      const found = document.querySelector<HTMLImageElement>("[data-lightbox-image]");
      if (!found) throw new Error("no viewer yet");
      return found;
    });
    Object.defineProperty(img, "naturalWidth", { value: 256 });
    Object.defineProperty(img, "naturalHeight", { value: 256 });
    act(() => fireEvent.load(img));
    expect(Number(img.getAttribute("data-lightbox-width"))).toBe(256);
    expect(img.getAttribute("data-lightbox-ratio")).toBe("1");
  });
});

describe("minors. errors and copy in the right language", () => {
  it("folds BlackShard's raw English detail under Teknik ayrıntı inside a Turkish error", async () => {
    const r = await rig();
    r.push(snapshot());
    await act(() => r.c.select(1));
    r.push({ type: "message", ...msg({ message_id: 30, status: "error", error: { error: text("chat_refused", "BlackShard isteği kabul etmedi."), detail: "Not found.", retry: true, next_try_at: null } }) });
    const box = r.$('li[data-id="30"] [data-error="error"]')!;
    const fold = box.querySelector<HTMLDetailsElement>("details[data-detail]")!;
    expect(fold.open).toBe(false);
    expect(fold.querySelector("summary")!.textContent).toBe("Teknik ayrıntı");
    expect(fold.querySelector("p")!.textContent).toBe("Not found.");
  });

  it("keeps raw tool ids out of the settings copy and names the octagonal table as such", () => {
    for (const lang of ["tr", "en"] as const) expect(t(lang, "memoryTitleHint")).not.toMatch(/chat_history|_/);
    expect(ITEM_NAMES.obsidian_table).toEqual({ tr: "Obsidyen sekizgen masa", en: "Obsidian octagonal table" });
  });
});

describe("minors. nothing is cut off", () => {
  it("wraps the composer footer, keeps every blocked placeholder short and says the full reason below", async () => {
    const source = readFileSync(join(ROOT, "src/ui/chat/composer.tsx"), "utf8");
    expect(source).toMatch(/data-composer-foot className="[^"]*flex-wrap/);
    expect(source).not.toMatch(/data-composer-foot[^>]*>\s*<span className="[^"]*truncate/);
    for (const lang of ["tr", "en"] as const) for (const k of ["placeholderConnecting", "placeholderOffline", "placeholderClosed", "placeholderUploading"] as const) expect([...t(lang, k)].length, `${lang} ${k}`).toBeLessThanOrEqual(40);
    const r = await rig();
    r.push(snapshot({ world: { world_id: 1, name: "", open: false, reason: null } }));
    await settle();
    expect((r.$("[data-composer] textarea") as HTMLTextAreaElement).placeholder).toBe("Evren kapalı, yine de yazabilirsin");
    expect(r.$("[data-composer-status]")!.textContent).toBe(t("tr", "blockClosed"));
  });

  it("keeps the header status short when BlackShard is silent and says it in full to screen readers", async () => {
    const r = await rig();
    r.push(snapshot({ world: { world_id: 1, name: "", open: false, reason: text("world_closed_unreachable", "BlackShard cevap vermiyor, evren kapalı.") }, connection: { connection_id: 7, name: "E2E", alive: false, blackshard: "unreachable", hooks: "linked", warning: null, engram: null } }));
    await settle();
    const status = r.$("[data-status]")!;
    expect(status.querySelector("[data-status-state]")!.textContent).toBe("Ulaşılamıyor");
    expect(status.querySelector("[data-status-state]")!.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(status.querySelector(".sr-only")!.textContent).toBe("BlackShard kapalı ya da ulaşılamıyor · E2E");
    for (const lang of ["tr", "en"] as const) for (const key of ["bsRestartingShort", "bsUnreachableShort", "bsLockedShort", "bsSetupShort"] as const) expect([...t(lang, key)].length).toBeLessThanOrEqual(14);
  });

  it("wraps the offer facts, the owner and the Collective sender instead of truncating them", () => {
    const offers = readFileSync(join(ROOT, "src/ui/chat/collective/offers.tsx"), "utf8");
    const sender = readFileSync(join(ROOT, "src/ui/chat/collective/engram-message.tsx"), "utf8");
    const frame = readFileSync(join(ROOT, "src/ui/chat/collective/contact-frame.tsx"), "utf8");
    for (const file of [offers, sender, frame]) expect(file).not.toMatch(/\btruncate\b/);
  });
});

describe("minors. the list drawer and its toasts", () => {
  it("closes the drawer when the current chat is picked again and moves toasts clear of its search", async () => {
    const r = await rig({ conversations: [C1, C2] });
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    act(() => void r.c.doc.dispatchEvent(new Event("engram-world:show-list")));
    await settle();
    expect(r.$("[data-list-overlay]")!.hasAttribute("data-open")).toBe(true);
    act(() => r.c.toast({ tone: "info", title: "Deniz yazdı" }));
    await settle();
    expect(r.$("[data-toasts]")!.getAttribute("data-place")).toBe("low");
    act(() => fireEvent.click(within(r.$('[data-list-overlay] li[data-conversation="1"]')!).getAllByRole("button")[0]));
    await settle();
    expect(r.$("[data-list-overlay]")!.hasAttribute("data-open")).toBe(false);
    expect(r.$("[data-toasts]")!.getAttribute("data-place")).toBe("top");
  });

  for (const lang of ["tr", "en"] as const) {
    it(`covers the whole chat in ${lang} and leaves nothing under it visible or hittable`, async () => {
      const r = await rig({ conversations: [C1, C2], deps: { lang } });
      r.push(snapshot());
      await settle();
      const chat = r.$('section[aria-label]')!;
      const overlay = r.$("[data-list-overlay]")!;
      expect(overlay.parentElement).toBe(chat.parentElement);
      expect(overlay.className.split(" ")).toEqual(expect.arrayContaining(["absolute", "inset-0", "bg-popover", "hidden"]));
      expect(chat.className).not.toContain("invisible");
      act(() => void r.c.doc.dispatchEvent(new Event("engram-world:show-list")));
      await settle();
      const classes = overlay.className.split(" ");
      expect(classes).toEqual(expect.arrayContaining(["absolute", "inset-0", "bg-popover"]));
      expect(classes.some((c) => /^(w|max-w|right|left|inset-y|inset-x)-/.test(c))).toBe(false);
      expect(classes).not.toContain("hidden");
      expect(chat.className.split(" ")).toContain("invisible");
      expect(chat.hasAttribute("inert")).toBe(true);
      expect([...chat.parentElement!.children].filter((el) => el !== chat && el !== overlay && el.getAttribute("aria-hidden") === "true")).toEqual([]);
      const close = within(overlay).getByRole("button", { name: t(lang, "backToChat") });
      act(() => fireEvent.click(close));
      await settle();
      expect(overlay.hasAttribute("data-open")).toBe(false);
      expect(overlay.className.split(" ")).toContain("hidden");
      expect(chat.className).not.toContain("invisible");
      expect(chat.hasAttribute("inert")).toBe(false);
    });
  }
});

describe("minors. another chat's answer", () => {
  it("shows no stop or send-now in an empty chat while another chat is answering, only the status", async () => {
    const r = await rig({ messages: [msg({ message_id: 1, text: "", status: "streaming" })] });
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 1, stopping: false }, queued: [] } }));
    await act(() => r.c.select(1));
    await settle();
    expect(r.$('[data-action="stop"]')).not.toBeNull();
    expect(r.$('[data-action="send-now"]')).not.toBeNull();
    expect(r.$('[data-action="send-now"]')!.getAttribute("aria-label")).toBe("Şimdi gönder");
    expect(r.$("[data-send-now-label]")!.className).toContain("@max-[26rem]/composer:sr-only");
    expect(r.$("[data-composer]")!.className).toContain("@container/composer");
    await act(() => r.c.select(null));
    await settle();
    expect(r.$('[data-action="stop"]')).toBeNull();
    expect(r.$('[data-action="send-now"]')).toBeNull();
    expect(r.$('[data-action="send"]')).not.toBeNull();
    expect(r.$("[data-composer-status]")!.textContent).toBe(t("tr", "answeringElsewhere"));
    fireEvent.keyDown(r.$("[data-composer] textarea")!, { key: "Escape" });
    expect(r.sent.filter((m) => (m as { type: string }).type === "stop")).toHaveLength(0);
  });
});
