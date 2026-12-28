import { act, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import type { ChatMessage } from "@/lib/api";
import { AssistantMessage, UserMessage } from "@/pages/chat/message-row";
import { clock } from "@/pages/chat/helpers";
import { ChatMediaProvider } from "@/components/chat/chat-media";
import type { MessageView } from "../../src/protocol";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { markdownReady } from "../../src/ui/chat/markdown";
import { asked, resetAnswers } from "./blackshard-api";
import { msg, named, rig, settle, snapshot, type Rig } from "../ui/rig";
import { shape } from "./side";

const AT = new Date(2026, 11, 20, 14, 5).getTime();
const SEED = "engram-world-1";
const NAME = "Lumen";

const ignore = (name: string) => name.startsWith("data-") || name === "id" || name === "datetime";

const REUSE = ['[aria-label="Yeniden düzenle"]', '[aria-label="Edit again"]'].join(", ");

function unwrap(el: Element): Element {
  const copy = el.cloneNode(true) as Element;
  for (const box of [...copy.querySelectorAll("[data-markdown]")]) box.replaceWith(...box.childNodes);
  for (const b of [...copy.querySelectorAll(REUSE)]) (b.parentElement?.matches("span.relative.inline-flex") ? b.parentElement : b).remove();
  return copy;
}

function rowShape(el: Element): string {
  const lines = shape(unwrap(el), ignore);
  lines[0] = lines[0].replace(/^<li/, "<div");
  return lines.join("\n");
}

const bs = (over: Partial<ChatMessage> & { content: ChatMessage["content"] }): ChatMessage => ({ id: "m1", sessionId: "s1", seq: 1, role: "assistant", status: "done", error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: AT, updatedAt: AT, ...over });

function theirsUser(message: ChatMessage, onRewind = () => undefined): HTMLElement {
  const view = render(
    <ChatMediaProvider>
      <ol>
        <UserMessage message={message} onOpenArtifact={() => undefined} canRewind onRewind={onRewind} />
      </ol>
    </ChatMediaProvider>,
  );
  return view.container.querySelector("li")!;
}

function theirsAgent(message: ChatMessage, isLast = true, onRetry = () => undefined, canRegenerate = true): HTMLElement {
  const view = render(
    <ChatMediaProvider>
      <ol>
        <AssistantMessage
          message={message}
          isLast={isLast}
          canRegenerate={canRegenerate}
          speech={null}
          canSpeak={false}
          profileId={SEED}
          name={NAME}
          initial="L"
          specterName={null}
          photos={new Map()}
          labelFor={() => null}
          activeArtifact={null}
          helpers={[]}
          onOpenHelper={() => undefined}
          onRetry={onRetry}
          onSpeak={() => undefined}
          onOpenSettings={() => undefined}
          onOpenArtifact={() => undefined}
        />
      </ol>
    </ChatMediaProvider>,
  );
  return view.container.querySelector("li")!;
}

async function world(messages: MessageView[], lang: "tr" | "en" = "tr"): Promise<Rig> {
  await markdownReady;
  const r = await rig({ messages });
  r.push(snapshot(named(NAME)));
  await act(() => r.c.select(1));
  if (lang === "en") act(() => r.c.setLang("en"));
  await settle();
  return r;
}

const ours = (r: Rig, id: number) => r.$(`li[data-id="${id}"]`)!.firstElementChild!;

function withoutRegenerate(el: Element): Element {
  const copy = el.cloneNode(true) as Element;
  for (const b of [...copy.querySelectorAll('[aria-label="Yeniden üret"], [aria-label="Regenerate"]')]) (b.parentElement?.matches("span.relative.inline-flex") ? b.parentElement : b).remove();
  return copy;
}

function sameTime(theirs: string, lang: "tr" | "en"): string {
  return theirs.split(clock(AT)).join(new Date(AT).toLocaleTimeString(lang === "tr" ? "tr-TR" : "en-GB", { hour: "2-digit", minute: "2-digit" }));
}

let written: string[] = [];

beforeEach(() => {
  written = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn(async (t: string) => void written.push(t)) } });
  resetAnswers();
});

afterEach(() => {
  setDeviceLanguage("en");
  setLanguage("en");
});

for (const lang of ["tr", "en"] as const) {
  describe(`a message row looks the same in World's chat as in BlackShard's (${lang})`, () => {
    beforeEach(() => {
      setDeviceLanguage(lang);
      setLanguage(lang);
    });

    it("the person's message: markdown with line breaks, the time, copy and go back", async () => {
      const text = "Yarın **sabah** toplantı var.\nHatırlat bana.";
      const theirs = theirsUser(bs({ role: "user", content: { text } }));
      const r = await world([msg({ message_id: 1, role: "person", text, created_at: AT })], lang);
      expect(rowShape(ours(r, 1))).toBe(sameTime(rowShape(theirs), lang));
    });

    it("an answer: the head with name and time, the reply and the always-shown actions on the last one", async () => {
      const text = "Tamam, **yarın sabah** hatırlatırım.";
      const theirs = theirsAgent(bs({ content: { blocks: [{ type: "text", text }] } }));
      const r = await world([msg({ message_id: 2, text, created_at: AT })], lang);
      expect(rowShape(ours(r, 2))).toBe(sameTime(rowShape(theirs), lang));
    });

    it("an earlier answer shows its actions only on hover", async () => {
      const theirs = theirsAgent(bs({ content: { blocks: [{ type: "text", text: "Birinci." }] } }), false);
      const r = await world([msg({ message_id: 3, seq: 1, text: "Birinci.", created_at: AT }), msg({ message_id: 4, seq: 2, text: "İkinci.", created_at: AT })], lang);
      expect(rowShape(ours(r, 3))).toBe(sameTime(rowShape(theirs), lang));
    });

    it("a stopped answer carries BlackShard's stopped badge", async () => {
      const theirs = theirsAgent(bs({ status: "stopped", content: { blocks: [{ type: "text", text: "Yarım kaldı" }] } }));
      const r = await world([msg({ message_id: 5, status: "partial", text: "Yarım kaldı", created_at: AT })], lang);
      expect(rowShape(ours(r, 5))).toBe(sameTime(rowShape(theirs), lang));
    });

    it("a silent answer says the engram stayed silent", async () => {
      const theirs = theirsAgent(bs({ content: { silent: true, blocks: [] } }));
      const r = await world([msg({ message_id: 6, status: "silent", text: "", created_at: AT })], lang);
      expect(rowShape(ours(r, 6))).toBe(sameTime(rowShape(theirs), lang));
    });

    it("an answer that reached out on its own carries the reached-out chip, without Regenerate since no message of the person's asked for it", async () => {
      const theirs = theirsAgent(bs({ content: { origin: { kind: "proactive" }, blocks: [{ type: "text", text: "Günaydın!" }] } }));
      const r = await world([msg({ message_id: 7, origin: "reach_out", text: "Günaydın!", created_at: AT })], lang);
      expect(rowShape(ours(r, 7))).toBe(sameTime(rowShape(withoutRegenerate(theirs)), lang));
    });

    it("the newest finished answer offers Regenerate, which asks again for that answer", async () => {
      const onRetry = vi.fn();
      const theirs = theirsAgent(bs({ content: { blocks: [{ type: "text", text: "Bir daha yazayım." }] } }), true, onRetry);
      const r = await world([msg({ message_id: 1, seq: 1, role: "person", text: "Yaz", created_at: AT }), msg({ message_id: 10, seq: 2, text: "Bir daha yazayım.", created_at: AT })], lang);
      expect(rowShape(ours(r, 10))).toBe(sameTime(rowShape(theirs), lang));
      const regenerate = (root: Element) => within(root as HTMLElement).getByRole("button", { name: lang === "tr" ? "Yeniden üret" : "Regenerate" });
      act(() => fireEvent.click(regenerate(theirs)));
      await act(async () => fireEvent.click(regenerate(ours(r, 10))));
      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(r.api.retry).toHaveBeenCalledWith(10);
    });

    it("Regenerate waits while an answer is being written", async () => {
      const theirs = theirsAgent(bs({ content: { blocks: [{ type: "text", text: "Tamam." }] } }), true, () => undefined, false);
      const r = await world([msg({ message_id: 11, text: "Tamam.", created_at: AT })], lang);
      act(() => r.push(snapshot({ ...named(NAME), chat: { answering: { conversation_id: 2, message_id: 99, stopping: false }, queued: [] } })));
      await settle();
      expect(rowShape(ours(r, 11))).toBe(sameTime(rowShape(theirs), lang));
      expect(within(ours(r, 11) as HTMLElement).getByRole("button", { name: lang === "tr" ? "Yeniden üret" : "Regenerate" }).hasAttribute("disabled")).toBe(true);
    });

    it("the time and token use sit beside the actions, with the input and output split on hover", async () => {
      const theirs = theirsAgent(bs({ usage: { inputTokens: 1200, outputTokens: 34, turns: 1, durationMs: 4200 } as ChatMessage["usage"], content: { blocks: [{ type: "text", text: "Bitti." }] } }));
      const r = await world([msg({ message_id: 8, text: "Bitti.", usage: { prompt: 1200, completion: 34, total: 1234 }, took_ms: 4200, created_at: AT })], lang);
      expect(rowShape(ours(r, 8))).toBe(sameTime(rowShape(theirs), lang));
    });

    it("a failed answer shows the error with a retry, and retry asks again", async () => {
      const onRetry = vi.fn();
      const theirs = theirsAgent(bs({ status: "error", error: "Model yanıt vermedi", content: { blocks: [] } }), true, onRetry);
      const r = await world([msg({ message_id: 9, status: "error", text: "", error: { error: { code: "unknown", tr: "Model yanıt vermedi", en: "Model yanıt vermedi" } as never, detail: null, retry: true, next_try_at: null }, created_at: AT })], lang);
      expect(rowShape(ours(r, 9))).toBe(sameTime(rowShape(theirs), lang));
      const retry = (root: Element) => within(root as HTMLElement).getByRole("button", { name: lang === "tr" ? /Yeniden dene/ : /Try again/ });
      act(() => fireEvent.click(retry(theirs)));
      await act(async () => fireEvent.click(retry(ours(r, 9))));
      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(r.api.retry).toHaveBeenCalledWith(9);
    });
  });
}

describe("the row works the same in World's chat as in BlackShard's", () => {
  beforeEach(() => {
    setDeviceLanguage("tr");
    setLanguage("tr");
  });

  it("copy on the person's message and on an answer copies the same text", async () => {
    const theirs = theirsUser(bs({ role: "user", content: { text: "Selam\nnasılsın" } }));
    const answer = theirsAgent(bs({ content: { blocks: [{ type: "text", text: "İyiyim, sen?" }] } }));
    const r = await world([msg({ message_id: 1, seq: 1, role: "person", text: "Selam\nnasılsın", created_at: AT }), msg({ message_id: 2, seq: 2, text: "İyiyim, sen?", created_at: AT })]);
    for (const root of [theirs, ours(r, 1), answer, ours(r, 2)]) await act(async () => fireEvent.click(within(root as HTMLElement).getByRole("button", { name: "Kopyala" })));
    expect(written).toEqual(["Selam\nnasılsın", "Selam\nnasılsın", "İyiyim, sen?", "İyiyim, sen?"]);
  });

  it("go back to here is offered on the person's message in both", async () => {
    const onRewind = vi.fn();
    const theirs = theirsUser(bs({ role: "user", content: { text: "Geri dön" } }), onRewind);
    const r = await world([msg({ message_id: 1, role: "person", text: "Geri dön", created_at: AT })]);
    const theirsButton = within(theirs).getByRole("button", { name: "Buradan geri dön" });
    const oursButton = within(ours(r, 1) as HTMLElement).getByRole("button", { name: "Buradan geri dön" });
    expect(oursButton.hasAttribute("disabled")).toBe(theirsButton.hasAttribute("disabled"));
    act(() => fireEvent.click(theirsButton));
    expect(onRewind).toHaveBeenCalledTimes(1);
  });

  it("the sources list opens and closes the same way and opens a source", async () => {
    const page = { url: "https://example.com/haber", title: "Haber" };
    const block = { type: "tool" as const, id: "t1", name: "web_fetch", input: { url: page.url }, status: "done" as const, result: JSON.stringify({ url: page.url, title: page.title, total_chars: 100 }) };
    const theirsRow = theirsAgent(bs({ content: { blocks: [block, { type: "text", text: "Okudum." }] } }));
    const theirs = [...theirsRow.querySelectorAll("button[aria-expanded]")].pop()!.parentElement!;
    const records = [{ id: 1, kind: "tool", name: "web_fetch", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j1", started_at: 1_000, ended_at: 4_000, input: JSON.stringify({ url: page.url }), result: JSON.stringify({ url: page.url, title: page.title, total_chars: 100 }), shortened: false }];
    await markdownReady;
    const r = await rig({ messages: [msg({ message_id: 2, text: "Okudum.", job_id: "j1", created_at: AT })] });
    r.api.activity.mockResolvedValue({ total: 1, offset: 0, next_offset: null, hidden_idle: 0, records });
    r.push(snapshot(named(NAME)));
    await act(() => r.c.select(1));
    await settle();
    const mine = r.$("[data-sources]")!;
    expect(shape(mine, ignore).join("\n")).toBe(shape(theirs, ignore).join("\n"));
    for (const root of [theirs, mine]) act(() => fireEvent.click(root.querySelector("button[aria-expanded]")!));
    expect(shape(mine, ignore).join("\n")).toBe(shape(theirs, ignore).join("\n"));
    const opened = vi.spyOn(window, "open").mockImplementation(() => null);
    await act(async () => fireEvent.click(within(theirs).getByTitle(page.url)));
    await act(async () => fireEvent.click(within(mine).getByTitle(page.url)));
    expect(asked.filter((a) => a.name === "openExternal").map((a) => a.args[0])).toEqual([page.url]);
    expect(r.c.opener ? true : opened.mock.calls.map((c) => c[0])).toEqual(r.c.opener ? true : [page.url]);
    for (const root of [theirs, mine]) act(() => fireEvent.click(root.querySelector("button[aria-expanded]")!));
    expect(mine.querySelector("ul")).toBeNull();
    expect(theirs.querySelector("ul")).toBeNull();
    opened.mockRestore();
  });

  it("files the person sent sit above the message as in BlackShard", async () => {
    const att = { id: "a".repeat(32), kind: "document" as const, name: "teklif.pdf", chars: null, truncated: false, path: "/data/teklif.pdf", bytes: 2048 };
    const theirs = theirsUser(bs({ role: "user", content: { text: "bak", attachments: [att] } }));
    const r = await world([msg({ message_id: 1, role: "person", text: "bak", attachments: [{ attachment_id: 5, name: "teklif.pdf", mime: "application/pdf", size: 2048, chars: null }], created_at: AT })]);
    const theirsFiles = theirs.firstElementChild!.cloneNode(true) as Element;
    for (const b of [...theirsFiles.querySelectorAll('[aria-label="Klasörde göster"]')]) (b.parentElement?.matches("span.relative.inline-flex") ? b.parentElement : b).remove();
    const ignoreFiles = (name: string, el: Element) => ignore(name) || (el.tagName === "A" && ["href", "download"].includes(name));
    expect(shape(r.$("[data-sent]")!, ignoreFiles).join("\n")).toBe(shape(theirsFiles, ignoreFiles).join("\n"));
  });
});
