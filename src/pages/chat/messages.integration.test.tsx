import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatMessage, ChatSession } from "@/lib/api";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { PROFILE_ID, inLanguages, installBackend, message, session } from "@/test/backend";
import { onCommand } from "@/test/ipc";
import data from "@/test/fixtures/chat-messages.json";

const sessions = data.sessions as ChatSession[];
const messages = data.messages as unknown as Record<string, ChatMessage[]>;
const byTitle = (title: string) => sessions.find((s) => s.title === title)!;

function open(target: ChatSession, extra: Record<string, ChatMessage[]> = {}, list: ChatSession[] = sessions) {
  installBackend({
    chat_sessions_page: { items: list, nextOffset: null, total: list.length },
    chat_messages: (a: { sessionId: string }) => extra[a.sessionId] ?? messages[a.sessionId] ?? [],
  });
  localStorage.setItem(`blackshard.chat.${PROFILE_ID}`, JSON.stringify(target.id));
  return render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
}

function messageList(): HTMLElement {
  return document.querySelector("ol.space-y-7") as HTMLElement;
}

async function expandAll() {
  for (let round = 0; round < 4; round++) {
    const list = messageList();
    const closed = list ? within(list).queryAllByRole("button", { expanded: false }).filter((b) => !b.hasAttribute("aria-haspopup")) : [];
    if (closed.length === 0) return;
    for (const b of closed) if (b.isConnected) fireEvent.click(b);
    await act(async () => undefined);
  }
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
});

afterEach(() => resetComposerDrafts());

describe("assistant messages", () => {
  test(
    "a researched answer shows its steps, the people and photos it looked at and the sources it cites",
    inLanguages(async () => {
      const view = open(byTitle("Kapadokya gezisi"));
      expect(await screen.findByText(/Balonlar gün doğarken/)).toBeInTheDocument();
      const trace = screen.getByRole("button", { name: new RegExp(t.chat.trace.doneWeb) });
      await expandAll();
      expect(trace).toHaveAttribute("aria-expanded", "true");
      expect(messageList().textContent).toMatch(/goreme\.gov\.tr/);
      view.unmount();
    }),
  );

  test("every step of a long answer can be opened without breaking", async () => {
    open(byTitle("Babamın dükkânı"));
    await screen.findAllByRole("button", { expanded: false });
    await expandAll();
    expect(within(messageList()).getAllByRole("button", { expanded: true }).length).toBeGreaterThan(5);
    expect(document.body.textContent).not.toMatch(/undefined|\[object Object\]/);
  });

  test("work done on the computer and by helpers is summarised", async () => {
    open(byTitle("Sabah özeti"));
    await screen.findAllByRole("button", { expanded: false });
    await expandAll();
    expect(document.body.textContent).not.toMatch(/undefined|\[object Object\]/);
  });

  test("a song the clone made on its own is shown with the reaching-out badge", async () => {
    open(byTitle("Kendiliğinden"));
    expect(await screen.findByText(t.chat.originProactive)).toBeInTheDocument();
  });

  for (const title of ["Derleyici uzmanı", "Derleyici sorusu"]) {
    test(`Collective steps render: ${title}`, async () => {
      open(byTitle(title));
      await waitFor(() => expect(messageList()).not.toBeNull());
      await expandAll();
      expect(document.body.textContent).not.toMatch(/undefined|\[object Object\]/);
    });
  }

  test("a failed answer offers to fix the connection and to try again", async () => {
    const s = session({ title: "Hatalı" });
    const ask = message({ sessionId: s.id, role: "user", seq: 1 });
    const failed = message({ sessionId: s.id, seq: 2, status: "error", error: "Claude oturumu kapandı.", content: { blocks: [], issue: "connection" } });
    onCommand("chat_rewind_preview", { files: [], messages: 1 });
    open(s, { [s.id]: [ask, failed] }, [s]);
    const alert = await screen.findByText("Claude oturumu kapandı.");
    const box = alert.closest("[role=alert]") as HTMLElement;
    await userEvent.click(within(box).getByRole("button", { name: new RegExp(t.chat.page.fixConnection) }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("tab", { selected: true })).toHaveTextContent(t.chat.settings.tabs.connection);
  });

  test("a model problem points to the model settings", async () => {
    const s = session({ title: "Model" });
    const failed = message({ sessionId: s.id, seq: 2, status: "error", error: "Model bulunamadı.", content: { blocks: [], issue: "model" } });
    open(s, { [s.id]: [message({ sessionId: s.id, role: "user", seq: 1 }), failed] }, [s]);
    await userEvent.click(await screen.findByRole("button", { name: new RegExp(t.chat.page.changeModel) }));
    expect(within(await screen.findByRole("dialog")).getByRole("tab", { selected: true })).toHaveTextContent(t.chat.settings.tabs.model);
  });

  test("a retrying answer says how long until the next attempt", async () => {
    const s = session({ title: "Bekleyen" });
    const waiting = message({ sessionId: s.id, seq: 2, status: "streaming", content: { blocks: [], retry: { attempt: 2, of: 4, seconds: 8 } } });
    open(s, { [s.id]: [message({ sessionId: s.id, role: "user", seq: 1 }), waiting] }, [s]);
    expect(await screen.findByText(t.chat.page.retrying(8, 2, 4))).toBeInTheDocument();
  });

  test("a silent turn says the clone chose not to answer", async () => {
    const s = session({ title: "Sessiz" });
    const quiet = message({ sessionId: s.id, seq: 2, content: { blocks: [], silent: true } });
    open(s, { [s.id]: [message({ sessionId: s.id, role: "user", seq: 1 }), quiet] }, [s]);
    expect(await screen.findByText(t.chat.silent("Elif"))).toBeInTheDocument();
  });

  test("usage and the answering specter are shown under a finished answer", async () => {
    const s = session({ title: "Kullanım" });
    const done = message({ sessionId: s.id, seq: 2, specter: "legacy", usage: { inputTokens: 1200, outputTokens: 300, turns: 2, durationMs: 4200 } });
    open(s, { [s.id]: [message({ sessionId: s.id, role: "user", seq: 1 }), done] }, [s]);
    await screen.findByText("Evet, kapısı yeşildi ve içi tarçın kokardı.");
    expect(messageList().textContent).toContain(t.chat.page.seconds("4,2"));
    expect(messageList().textContent).toContain(t.chat.page.tokens("1.500"));
  });

  test("copying an answer puts its text on the clipboard", async () => {
    const user = userEvent.setup();
    const s = session({ title: "Kopya" });
    open(s, { [s.id]: [message({ sessionId: s.id, role: "user", seq: 1 }), message({ sessionId: s.id, seq: 2 })] }, [s]);
    await screen.findByText("Evet, kapısı yeşildi ve içi tarçın kokardı.");
    const copies = within(messageList()).getAllByRole("button", { name: t.common.copy });
    await user.click(copies[copies.length - 1]);
    expect(await navigator.clipboard.readText()).toBe("Evet, kapısı yeşildi ve içi tarçın kokardı.");
    expect(await within(messageList()).findByRole("button", { name: t.common.copied })).toBeInTheDocument();
  });

  test("copying without a clipboard says it failed instead of throwing", async () => {
    const s = session({ title: "Panosuz" });
    open(s, { [s.id]: [message({ sessionId: s.id, role: "user", seq: 1 }), message({ sessionId: s.id, seq: 2 })] }, [s]);
    await screen.findByText("Evet, kapısı yeşildi ve içi tarçın kokardı.");
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    try {
      const copies = within(messageList()).getAllByRole("button", { name: t.common.copy });
      copies[copies.length - 1].click();
      expect(await within(messageList()).findByRole("button", { name: t.common.copyFailed })).toBeInTheDocument();
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });
});
