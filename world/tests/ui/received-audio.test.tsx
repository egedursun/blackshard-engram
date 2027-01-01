import { act, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RECEIVED } from "../../src/audio/rules";
import type { MessageView } from "../../src/protocol";
import type { CollectiveState } from "../../src/ui/chat/collective/api";
import { msg, rig, settle, snapshot } from "./rig";

const PEER = "a".repeat(32);
const CHAT = "chataudio01";

const STATE: CollectiveState = {
  chat_id: CHAT,
  conversation_id: 1,
  conversations: [{ thread: { direction: "out", peer: PEER, conversation: "conv-1", kind: "a2a", sessionId: CHAT, specters: ["expert"], createdAt: 1 }, person: { peer: PEER, name: "Ayşe", photo: null, saved: false, blocked: false, updatedAt: 1 }, messages: [] }],
  offers: [],
  owner: false,
  pay_limit_micro: null,
};

function served() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const path = new URL(String(input), "http://world.test").pathname;
      if (path === "/api/background/wait") return new Response(JSON.stringify({ cursor: "0", changed: false, tasks: false }), { status: 200, headers: { "content-type": "application/json" } });
      if (path.startsWith(`/api/collective/${CHAT}`)) return new Response(JSON.stringify(STATE), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ error: null }), { status: 404, headers: { "content-type": "application/json" } });
    }),
  );
}

function reply(over: Partial<MessageView>): MessageView {
  return {
    ...msg({ role: "engram", text: "Ses notu ekledim.", status: "done" }),
    collective: { chat_id: CHAT, kind: "reply", blackshard_id: "bs-1", peer: PEER, name: "Ayşe", conversation: "conv-1", message: null, reply: "r1", specters: ["expert"], offer: null, offer_id: null, state: null, cause: null, reason: null, delivers: null, files: [], sent: [] },
    ...over,
  } as MessageView;
}

const played: string[] = [];

beforeEach(() => {
  played.length = 0;
  vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    played.push(this.getAttribute("src") ?? "");
    return Promise.resolve();
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const VOICE_NOTE = { id: "a".repeat(32), name: "ses-notu.m4a", mime: "audio/mp4", size: 3_000 };
const SECOND = { id: "b".repeat(32), name: "ikinci.m4a", mime: "audio/mp4", size: 3_000 };

function received(id: number, seq: number, over: { created_at?: number } = {}) {
  const base = reply({ message_id: id, seq, created_at: over.created_at ?? Date.now() });
  return { ...base, collective: { ...base.collective!, offer_id: null, files: [{ id: "f".repeat(32), name: "rapor.pdf", mime: "application/pdf", size: 900 }, VOICE_NOTE, SECOND] } };
}

async function thread(autoSpeak: boolean) {
  served();
  const r = await rig({ autoSpeak, voice: true, messages: [msg({ message_id: 1, seq: 1, role: "person", text: "Merhaba" })] });
  r.push(snapshot());
  await act(() => r.c.select(1));
  await settle();
  return r;
}

async function openPane(id: number) {
  // The reply's card renders after the message arrives and its parts load; the first test to show one waits for the
  // first load (run alone, or first on a slow runner, it was not there yet after settle()).
  const open = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(`li[data-id="${id}"] [data-reply-open]`);
    expect(found).toBeTruthy();
    return found!;
  }, { timeout: 10_000 });
  await act(async () => open.click());
  await settle();
  await waitFor(() => expect(document.querySelector('[role="dialog"] audio')).toBeTruthy());
}

describe("a recording received from a Collective contact plays by itself only in its open conversation, as in BlackShard", () => {
  it("never plays in the chat itself, where the reply is only a notice", async () => {
    const r = await thread(true);
    r.push({ type: "message", ...received(7, 2) });
    await settle();
    expect(played).toEqual([]);
  });

  it("plays the newest reply's first recording when its conversation is opened while it is fresh", async () => {
    const r = await thread(true);
    r.push({ type: "message", ...received(7, 2) });
    await settle();
    await openPane(7);
    await waitFor(() => expect(played).toEqual(["/api/engram-files/7/1"]));
  });

  it("stays quiet when auto speak is off", async () => {
    const r = await thread(false);
    r.push({ type: "message", ...received(7, 2) });
    await settle();
    await openPane(7);
    expect(played).toEqual([]);
  });

  it("never plays an old reply", async () => {
    const r = await thread(true);
    r.push({ type: "message", ...received(7, 2, { created_at: Date.now() - RECEIVED.freshMs - 1_000 }) });
    await settle();
    await openPane(7);
    expect(played).toEqual([]);
  });
});
