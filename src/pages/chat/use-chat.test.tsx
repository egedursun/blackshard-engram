import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type { ChatSession, ChatTab } from "@/lib/api";
import { fire, message, page, PROFILE_ID, session } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { useChat } from "./use-chat";

const ACTIVE = `blackshard.chat.${PROFILE_ID}`;

function setup(list: ChatSession[], over: Record<string, unknown> = {}, props: { query?: string; tab?: ChatTab } = {}) {
  onCommands({
    chat_sessions_page: (a: { query: string | null }) => page(a.query ? list.filter((s) => s.title.includes(String(a.query))) : list),
    chat_running: [],
    chat_messages: [],
    chat_mark_read: 0,
    chat_get_session: null,
    ...over,
  });
  const onTurnDone = vi.fn();
  const onReveal = vi.fn();
  const hook = renderHook((p: { query: string; tab: ChatTab }) => useChat({ profileId: PROFILE_ID, query: p.query, tab: p.tab, onTurnDone, onReveal }), { initialProps: { query: props.query ?? "", tab: props.tab ?? "own" } });
  return { hook, onTurnDone, onReveal };
}

beforeEach(() => localStorage.clear());

describe("chat state", () => {
  test("a remembered chat that is not in the first page is fetched, and a deleted one is forgotten", async () => {
    const far = session({ title: "Eski" });
    localStorage.setItem(ACTIVE, JSON.stringify(far.id));
    const { hook } = setup([], { chat_get_session: far });
    await waitFor(() => expect(hook.result.current.activeSession?.id).toBe(far.id));
    hook.unmount();
    localStorage.setItem(ACTIVE, JSON.stringify("gone".padEnd(32, "0")));
    const second = setup([], { chat_get_session: null });
    await waitFor(() => expect(second.hook.result.current.activeId).toBeNull());
  });

  test("chats already answering when the page opens are marked as running", async () => {
    const a = session();
    const { hook } = setup([a], { chat_running: [a.id] });
    await waitFor(() => expect(hook.result.current.streaming.has(a.id)).toBe(true));
  });

  test("a finished answer in the open chat is read and handed on", async () => {
    const a = session({ unread: true });
    localStorage.setItem(ACTIVE, JSON.stringify(a.id));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    const { hook, onTurnDone } = setup([a]);
    await waitFor(() => expect(hook.result.current.activeSession?.id).toBe(a.id));
    const done = message({ sessionId: a.id, seq: 3 });
    await fire("chat://message", done);
    expect(onTurnDone).toHaveBeenCalledWith(done);
    expect(commandCalls("chat_mark_read").length).toBeGreaterThan(0);
    await fire("chat://session", { ...a, title: "Yeni başlık" });
    expect(hook.result.current.activeSession?.title).toBe("Yeni başlık");
  });

  test("a sending turn cannot be started twice and a send while answering is refused", async () => {
    const a = session();
    localStorage.setItem(ACTIVE, JSON.stringify(a.id));
    let release: (v: unknown) => void = () => undefined;
    const { hook } = setup([a], { chat_send: () => new Promise((resolve) => (release = resolve)) });
    await waitFor(() => expect(hook.result.current.activeSession).not.toBeNull());
    let first: Promise<boolean> = Promise.resolve(false);
    act(() => {
      first = hook.result.current.send("bir", []);
    });
    let second = true;
    await act(async () => {
      second = await hook.result.current.send("iki", []);
    });
    expect(second).toBe(false);
    await act(async () => {
      release({ session: a, user: message({ sessionId: a.id, role: "user", seq: 1 }), assistant: message({ sessionId: a.id, seq: 2, status: "streaming" }) });
      await first;
    });
    expect(hook.result.current.running).toBe(true);
    await act(async () => {
      expect(await hook.result.current.send("üç", [])).toBe(false);
    });
    expect(commandCalls("chat_send")).toHaveLength(1);
  });

  test("a failed new chat, speaker and stop each report their reason", async () => {
    const a = session();
    localStorage.setItem(ACTIVE, JSON.stringify(a.id));
    const { hook } = setup([a], {
      chat_empty_session: () => {
        throw { code: "io", message: "Boş sohbet bulunamadı." };
      },
      chat_set_speaker: () => {
        throw { code: "io", message: "Ad kaydedilemedi." };
      },
      chat_stop: () => {
        throw { code: "io", message: "Durdurulamadı." };
      },
    });
    await waitFor(() => expect(hook.result.current.activeSession).not.toBeNull());
    act(() => hook.result.current.newChat());
    await waitFor(() => expect(hook.result.current.error).toBe("Boş sohbet bulunamadı."));
    let ok = true;
    await act(async () => {
      ok = await hook.result.current.setSpeaker(a.id, "  Deniz   Kaya ");
    });
    expect(ok).toBe(false);
    expect(commandCalls("chat_set_speaker")[0]?.args).toEqual({ sessionId: a.id, speaker: "Deniz Kaya" });
    expect(hook.result.current.error).toBe("Ad kaydedilemedi.");
    act(() => hook.result.current.stop());
    await waitFor(() => expect(hook.result.current.error).toBe("Durdurulamadı."));
  });

  test("a failed delete keeps the chat", async () => {
    const a = session();
    const { hook } = setup([a], {
      chat_delete_session: () => {
        throw { code: "io", message: "Silinemedi." };
      },
    });
    await waitFor(() => expect(hook.result.current.sessions).toHaveLength(1));
    await act(() => hook.result.current.remove(a));
    expect(hook.result.current.sessions).toHaveLength(1);
    expect(hook.result.current.error).toBe("Silinemedi.");
  });

  test("an answer from a stale search is ignored", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const a = session({ title: "Kapadokya" });
      const b = session({ title: "Bodrum" });
      const { hook } = setup([a, b]);
      await waitFor(() => expect(hook.result.current.sessions).toHaveLength(2));
      hook.rerender({ query: "Kapa", tab: "own" });
      hook.rerender({ query: "Bod", tab: "own" });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      await waitFor(() => expect(hook.result.current.sessions.map((s) => s.title)).toEqual(["Bodrum"]));
    } finally {
      vi.useRealTimers();
    }
  });

  test("an attachment's audio file is set on its message", async () => {
    const a = session();
    localStorage.setItem(ACTIVE, JSON.stringify(a.id));
    const reply = message({ sessionId: a.id, seq: 2 });
    const { hook } = setup([a], { chat_messages: [reply] });
    await waitFor(() => expect(hook.result.current.messages).toHaveLength(1));
    act(() => hook.result.current.setAudioFile(reply.id, "/voice/r.wav"));
    expect(hook.result.current.messages[0].audioFile).toBe("/voice/r.wav");
    onCommand("chat_sessions_page", page([]));
  });
});
