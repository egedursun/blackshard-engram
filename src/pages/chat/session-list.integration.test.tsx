import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatSession } from "@/lib/api";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { NOW, PROFILE_ID, installBackend, message, page, session } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";

const user = userEvent.setup({ delay: null });
const P = () => t.chat.page;

function renderWith(list: ChatSession[], over: Record<string, unknown> = {}) {
  installBackend({
    chat_sessions_page: (a: { offset: number; limit: number }) => page(list.slice(a.offset, a.offset + a.limit), a.offset + a.limit < list.length ? a.offset + a.limit : null, list.length),
    chat_set_speaker: (a: { sessionId: string; speaker: string | null }) => ({ ...list.find((s) => s.id === a.sessionId)!, speaker: a.speaker, speakerSource: a.speaker ? "user" : null }),
    chat_rename_session: null,
    ...over,
  });
  return render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
}

async function menuOf(title: string) {
  const row = (await screen.findAllByText(title))[0].closest("li") as HTMLElement;
  await user.click(within(row).getByRole("button", { name: P().options }));
  return row;
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
});

afterEach(() => resetComposerDrafts());

describe("chat list", () => {
  test("a chat is renamed from its menu, and a failed rename puts the old name back", async () => {
    const a = session({ title: "Eski ad" });
    renderWith([a], { chat_rename_session: () => {
      throw { code: "io", message: "Ad kaydedilemedi." };
    } });
    await menuOf("Eski ad");
    await user.click(await screen.findByRole("menuitem", { name: P().rename }));
    const box = screen.getByRole("textbox", { name: P().chatName });
    await user.clear(box);
    await user.type(box, "  Yeni   ad {Enter}");
    await waitFor(() => expect(commandCalls("chat_rename_session")[0]?.args).toEqual({ sessionId: a.id, title: "Yeni ad" }));
    expect(await screen.findByText("Ad kaydedilemedi.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText("Eski ad").length).toBeGreaterThan(0));
  });

  test("Escape cancels a rename", async () => {
    const a = session({ title: "Aynı kalsın" });
    renderWith([a]);
    await menuOf("Aynı kalsın");
    await user.click(await screen.findByRole("menuitem", { name: P().rename }));
    await user.type(screen.getByRole("textbox", { name: P().chatName }), "x{Escape}");
    expect(commandCalls("chat_rename_session")).toHaveLength(0);
  });

  test("the person writing can be named from the menu and is shown on the chat", async () => {
    const a = session({ title: "Kimle" });
    renderWith([a]);
    const row = await menuOf("Kimle");
    await user.click(await screen.findByRole("menuitem", { name: P().speaker.button }));
    await user.type(within(row).getByRole("textbox", { name: P().speaker.inputLabel }), "Deniz Kaya{Enter}");
    await waitFor(() => expect(commandCalls("chat_set_speaker")[0]?.args).toEqual({ sessionId: a.id, speaker: "Deniz Kaya" }));
  });

  test("an empty chat asks who is writing and suggestions start a conversation", async () => {
    const a = session({ title: "", messageCount: 0 });
    onCommand("chat_send", (x: { text: string }) => ({ session: a, user: message({ sessionId: a.id, role: "user", content: { text: x.text, attachments: [] } }), assistant: message({ sessionId: a.id, status: "streaming", content: { blocks: [] } }) }));
    localStorage.setItem(`blackshard.chat.${PROFILE_ID}`, JSON.stringify(a.id));
    renderWith([a]);
    const who = await screen.findByRole("textbox", { name: P().speaker.inputLabel });
    await user.type(who, "Mert{Enter}");
    await waitFor(() => expect(commandCalls("chat_set_speaker")[0]?.args).toEqual({ sessionId: a.id, speaker: "Mert" }));
    expect(await screen.findByText(P().speaker.remembered("Mert"))).toBeInTheDocument();
    const suggestion = P().suggestions[0];
    await waitFor(() => expect(screen.getByRole("button", { name: suggestion })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: suggestion }));
    await waitFor(() => expect(commandCalls("chat_send")[0]?.args).toMatchObject({ sessionId: a.id, text: suggestion }));
  });

  test("a long list loads the next page when its end comes into view", async () => {
    const observers: IntersectionObserverCallback[] = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: IntersectionObserverCallback) {
          observers.push(cb);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      },
    );
    const many = Array.from({ length: 55 }, (_, i) => session({ title: `Sohbet ${i + 1}`, updatedAt: NOW - i * 60_000 }));
    renderWith(many);
    await screen.findAllByText("Sohbet 1");
    expect(screen.queryByText("Sohbet 50")).not.toBeInTheDocument();
    await act(async () => {
      for (const cb of observers) cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    expect(await screen.findByText("Sohbet 50")).toBeInTheDocument();
    expect(commandCalls("chat_sessions_page").some((c) => c.args?.offset === 40)).toBe(true);
  });
});

describe("chat list states", () => {
  test("while chats load the list and the twin card never say there are none or that nothing is connected", async () => {
    let release: (value: ReturnType<typeof page>) => void = () => undefined;
    const list = [session({ title: "Dünkü sohbet" })];
    renderWith(list, {
      chat_sessions_page: () => new Promise((resolve) => (release = resolve)),
      claude_status: () => new Promise(() => undefined),
    });
    expect((await screen.findAllByRole("status", { name: t.common.loading })).length).toBeGreaterThan(0);
    expect(screen.queryByText(P().emptyList)).not.toBeInTheDocument();
    expect(screen.queryByText(P().noChatsYet)).not.toBeInTheDocument();
    expect(screen.queryByText(P().twin.notConnected)).not.toBeInTheDocument();
    expect(screen.getByText(P().twin.checking)).toBeInTheDocument();
    release(page(list, null, list.length));
    expect(await screen.findByText("Dünkü sohbet")).toBeInTheDocument();
    expect(screen.getByText(P().chatCount(1))).toBeInTheDocument();
  });

  test("a list that fails to load says so with a retry instead of an empty list", async () => {
    let fail = true;
    const list = [session({ title: "Kurtarılan sohbet" })];
    renderWith(list, {
      chat_sessions_page: () => {
        if (fail) throw { code: "io", message: "Veritabanı kilitli." };
        return page(list, null, list.length);
      },
    });
    expect(await screen.findByText(P().listFailed)).toBeInTheDocument();
    expect(screen.getByText("Veritabanı kilitli.")).toBeInTheDocument();
    expect(screen.queryByText(P().emptyList)).not.toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: t.common.retry }));
    expect(await screen.findByText("Kurtarılan sohbet")).toBeInTheDocument();
    expect(screen.queryByText(P().listFailed)).not.toBeInTheDocument();
  });

  test("a search with no match offers to clear the search", async () => {
    const list = [session({ title: "Tatil planı" })];
    renderWith(list, {
      chat_sessions_page: (a: { query: string | null }) => (a.query ? page([], null, 0) : page(list, null, list.length)),
    });
    await screen.findByText("Tatil planı");
    await user.type(screen.getByRole("searchbox", { name: P().searchChats }), "yokböyle");
    expect(await screen.findByText(t.ui.noResults.searched(t.common.nouns.chat))).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: t.ui.noResults.clearSearch }).at(-1)!);
    expect(await screen.findByText("Tatil planı")).toBeInTheDocument();
  });
});
