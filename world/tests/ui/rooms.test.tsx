import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MessageView } from "../../src/protocol";
import { LangContext } from "../../src/ui/i18n";
import { CollectiveApiContext, CollectiveError, type CollectiveApi, type RoomLine, type RoomPage, type RoomQuery, type RoomsPage, type TalkMessage } from "../../src/ui/chat/collective/api";
import { CollectiveEpoch, CollectiveTick } from "../../src/ui/chat/collective/shared";
import { RoomFrame } from "../../src/ui/chat/collective/room-frame";
import { ROOM_WORDS } from "../../src/ui/chat/collective/room-words";
import { COLLECTIVE_WORDS } from "../../src/ui/chat/collective/words";
import { ReplyNotice } from "../../src/ui/chat/collective/reply-notice";
import { seriousViolations } from "./axe";

const ROOM = "r0".repeat(16);
const AYSE = "a1".repeat(16);
const MERT = "b2".repeat(16);
const CAN = "c3".repeat(16);
let chats = 0;

afterEach(() => cleanup());

function talk(id: string, peer: string, over: Partial<TalkMessage> = {}): TalkMessage {
  return { id, direction: "out", peer, conversation: `conv-${peer.slice(0, 2)}`, sessionId: "chat", chatMessage: null, specters: ["expert"], priceMicro: 1_000_000, heldMicro: 1_000_000, chargedMicro: null, state: "queued", reason: null, createdAt: 10, updatedAt: 10, rating: null, ratingState: null, ratingBy: null, ratingUntil: null, ...over };
}

function world(chat: string, peer: string, name: string, text: string, over: Partial<NonNullable<MessageView["collective"]>> = {}): MessageView {
  const base = replyOf({ message_id: 70 + text.length, text });
  return { ...base, collective: { ...base.collective!, chat_id: chat, peer, name, conversation: `conv-${peer.slice(0, 2)}`, message: "t-ayse", reply: `rep-${text}`, offer_id: null, files: [], room: ROOM, at: 20, ...over } } as MessageView;
}

function replyOf(over: Partial<MessageView>): MessageView {
  return { message_id: 7, conversation_id: 1, seq: 3, role: "engram", text: "", status: "done", created_at: 20, attachments: [], files: [], error: null, job_id: null, origin: null, usage: null, took_ms: null, origin_title: null, robots: null, collective: { chat_id: "chat", kind: "reply", blackshard_id: "bs-1", peer: AYSE, name: "Ayşe Kaya", conversation: "conv-a1", message: null, reply: null, specters: ["expert"], offer: null, offer_id: null, state: null, cause: null, reason: null, delivers: null, files: [], sent: [], room: null, at: null }, ...over } as MessageView;
}

function line(seq: number, over: Partial<RoomLine>): RoomLine {
  return { seq, speaker: null, to: [], text: "", files: 0, kind: "said", message: null, hidden: false, at: seq * 10, asked: [], world: null, ...over };
}

function page(chat: string, over: Partial<RoomPage> = {}): RoomPage {
  return {
    room: { id: ROOM, kind: "a2a", createdAt: 1, updatedAt: 1 },
    people: [
      { peer: AYSE, name: "Ayşe Kaya", conversation: "conv-a1", specters: ["expert"], names: ["Expert"], priceMicro: 1_000_000, removed: false, joinedAt: 1 },
      { peer: MERT, name: "Mert Yıldız", conversation: "conv-b2", specters: ["expert"], names: ["Probe"], priceMicro: 1_000_000, removed: false, joinedAt: 1 },
      { peer: CAN, name: "Can Öztürk", conversation: "conv-c3", specters: ["expert"], names: ["Expert"], priceMicro: 0, removed: true, joinedAt: 1 },
    ],
    messages: [talk("t-ayse", AYSE, { state: "answered", chargedMicro: 1_000_000, heldMicro: 0 }), talk("t-mert", MERT)],
    said: [line(1, { to: [AYSE, MERT], text: "**Önceliğiniz** ne?", asked: ["t-ayse", "t-mert"] }), line(2, { speaker: AYSE, text: "Ölçüm.", message: "rep-Ölçüm.", world: world(chat, AYSE, "Ayşe Kaya", "Ölçüm.") })],
    notes: [],
    moreBefore: false,
    moreAfter: false,
    spentMicro: 1_000_000,
    ...over,
  };
}

type Served = CollectiveApi & { calls: string[]; asked: RoomQuery[]; answer: (q: RoomQuery) => Promise<RoomsPage> };

function api(chat: string, answer: (q: RoomQuery) => Promise<RoomsPage> | RoomsPage): Served {
  const calls: string[] = [];
  const base = {
    calls,
    state: vi.fn(async () => ({ chat_id: chat, conversation_id: 1, conversations: [], offers: [], owner: false, pay_limit_micro: null })),
    accept: vi.fn(),
    decline: vi.fn(),
    rate: vi.fn(async (_c: string, id: string, score: number) => {
      calls.push(`rate:${id}:${score}`);
      return talk(id, AYSE, { state: "answered", rating: score });
    }),
    cancel: vi.fn(async (_c: string, id: string) => {
      calls.push(`cancel:${id}`);
      return talk(id, MERT, { state: "cancelled" });
    }),
    letters: vi.fn(async () => []),
    report: vi.fn(),
    block: vi.fn(),
  };
  const asked: RoomQuery[] = [];
  const served = { ...base, asked, answer: async (q: RoomQuery) => answer(q) } as unknown as Served;
  served.rooms = vi.fn(async (_c: string, q: RoomQuery = {}) => {
    asked.push(q);
    return served.answer(q);
  });
  return served;
}

const pageOf = (chat: string, rooms: RoomPage[], changedAt = 10): RoomsPage => ({ chat_id: chat, conversation_id: 1, rooms, changedAt });

function frame(served: CollectiveApi, chat: string, tool: "engram_room_open" | "engram_room_ask", lang: "tr" | "en" = "tr", tick = 0, epoch = 0) {
  const input = tool === "engram_room_ask" ? { room_id: ROOM, to: "all", message: "Önceliğiniz ne?" } : { add: [{ id: AYSE }, { id: MERT }], remove: [CAN] };
  const result = tool === "engram_room_ask" ? { room_id: ROOM, chat_id: chat, to: [AYSE, MERT], held_credits: 2, messages: { [AYSE]: "t-ayse", [MERT]: "t-mert" } } : { room_id: ROOM, chat_id: chat, people: [{ id: AYSE, name: "Ayşe Kaya" }, { id: MERT, name: "Mert Yıldız" }] };
  const tree = (t: number, e: number) => (
    <LangContext.Provider value={lang}>
      <CollectiveApiContext.Provider value={served}>
        <CollectiveEpoch.Provider value={e}>
          <CollectiveTick.Provider value={() => t}>
            <RoomFrame name={tool} input={JSON.stringify(input)} result={JSON.stringify(result)} failed={false} />
          </CollectiveTick.Provider>
        </CollectiveEpoch.Provider>
      </CollectiveApiContext.Provider>
    </LangContext.Provider>
  );
  const view = render(tree(tick, epoch));
  return { ...view, again: (t: number, e = epoch) => view.rerender(tree(t, e)) };
}

async function opened(): Promise<HTMLElement> {
  fireEvent.click(await waitFor(() => {
    const b = document.querySelector("[data-room-frame] button:not([disabled])") as HTMLElement | null;
    if (!b) throw new Error("not ready");
    return b;
  }));
  return waitFor(() => document.querySelector("[data-room-dialog]") as HTMLElement);
}

const fresh = () => `roomchat${++chats}`;

describe("The room frame in the World chat is BlackShard's room frame", () => {
  for (const lang of ["tr", "en"] as const) {
    const R = ROOM_WORDS[lang];
    it(`an opened room shows who is in it, who joined and who left, and what it cost (${lang})`, async () => {
      const chat = fresh();
      const served = api(chat, () => pageOf(chat, [page(chat)]));
      frame(served, chat, "engram_room_open", lang);
      await screen.findByText(new RegExp(R.frame.people(3)));
      const box = document.querySelector("[data-room-frame]") as HTMLElement;
      expect(box.getAttribute("aria-label")).toBe(R.frame.title);
      expect(box.textContent).toContain(R.frame.spent(COLLECTIVE_WORDS[lang].credits(lang === "tr" ? "1" : "1")));
      expect(box.querySelectorAll("[data-face-stack] > *").length).toBe(2);
      expect(within(box).getByText("Ayşe Kaya", { exact: false })).toBeTruthy();
      expect(within(box).getByText("Can Öztürk", { exact: false })).toBeTruthy();
      expect(within(box).getByText(R.frame.open)).toBeTruthy();
      expect(served.asked[0]).toEqual({ limit: 50 });
    });
  }

  it("a question to the room names whom it went to and how each delivery stands, and a waiting one can be cancelled", async () => {
    const chat = fresh();
    const served = api(chat, () => pageOf(chat, [page(chat)]));
    frame(served, chat, "engram_room_ask");
    await screen.findByText(ROOM_WORDS.tr.toLine("Ayşe Kaya, Mert Yıldız"));
    expect(screen.getByText("Önceliğiniz ne?")).toBeTruthy();
    const box = document.querySelector("[data-room-frame]") as HTMLElement;
    expect(box.querySelectorAll("[data-delivery]").length).toBe(2);
    expect(box.querySelector('[data-delivery="answered"]')).not.toBeNull();
    fireEvent.click(within(box).getByRole("button", { name: COLLECTIVE_WORDS.tr.talk.cancel }));
    await waitFor(() => expect(served.calls).toEqual(["cancel:t-mert"]));
  });

  it("a failed cancel says so in BlackShard's words", async () => {
    const chat = fresh();
    const served = api(chat, () => pageOf(chat, [page(chat)]));
    served.cancel = vi.fn(async () => {
      throw new CollectiveError(409, null, null);
    });
    frame(served, chat, "engram_room_ask");
    fireEvent.click(await screen.findByRole("button", { name: COLLECTIVE_WORDS.tr.talk.cancel }));
    await screen.findByText(ROOM_WORDS.tr.loadFailed.cancel);
  });

  it("the room window shows the engram's question, each reply with its person, the dropped note and the offer note, in order", async () => {
    const chat = fresh();
    const dropped = { ...world(chat, MERT, "Mert Yıldız", ""), message_id: 90, role: "notice", collective: { ...world(chat, MERT, "Mert Yıldız", "").collective!, kind: "dropped", at: 25 } } as MessageView;
    const offered = { ...world(chat, AYSE, "Ayşe Kaya", ""), message_id: 91, role: "notice", collective: { ...world(chat, AYSE, "Ayşe Kaya", "").collective!, kind: "offer", state: "expired", room: null, conversation: "conv-a1", at: 30 } } as MessageView;
    const served = api(chat, () => pageOf(chat, [page(chat, { notes: [offered, dropped] })]));
    frame(served, chat, "engram_room_open");
    const dialog = await opened();
    const entries = [...dialog.querySelectorAll("[data-entry]")].map((e) => e.getAttribute("data-entry"));
    expect(entries).toEqual(["sent", "reply", "note", "note"]);
    const sent = dialog.querySelector('[data-entry="sent"]') as HTMLElement;
    expect(sent.textContent).toContain(`${COLLECTIVE_WORDS.tr.talk.contact.agent} · ${ROOM_WORDS.tr.toLine("Ayşe Kaya, Mert Yıldız")}`);
    expect(sent.querySelector("strong")?.textContent).toBe("Önceliğiniz");
    expect(sent.textContent).toContain("Mert Yıldız:");
    const answer = dialog.querySelector('[data-entry="reply"]') as HTMLElement;
    expect(answer.textContent).toContain("Ayşe Kaya");
    expect(answer.querySelector("[data-peer-bubble]")?.textContent).toContain("Ölçüm.");
    expect(dialog.textContent).toContain(COLLECTIVE_WORDS.tr.talk.originDropped("Mert Yıldız"));
    expect(dialog.querySelector('[data-offer-note="expired"]')).not.toBeNull();
    expect(dialog.textContent).toContain("Ayşe Kaya (Expert) · Mert Yıldız (Probe)");
    expect(dialog.textContent).not.toContain("Can Öztürk (Expert)");
    expect(dialog.querySelector("[data-rating-strip]")).not.toBeNull();
    expect(await seriousViolations(dialog)).toEqual([]);
  });

  it("an empty room says nothing has been said yet, in both languages", async () => {
    for (const lang of ["tr", "en"] as const) {
      const chat = fresh();
      const served = api(chat, () => pageOf(chat, [page(chat, { said: [], messages: [], spentMicro: 0 })]));
      frame(served, chat, "engram_room_open", lang);
      const dialog = await opened();
      expect(dialog.querySelector("[data-room-empty]")?.textContent).toBe(ROOM_WORDS[lang].frame.empty);
      cleanup();
    }
  });

  it("a room that can't be read shows BlackShard's words with a retry, and BlackShard being away shows why", async () => {
    const chat = fresh();
    let fail: CollectiveError | null = new CollectiveError(409, null, null);
    const served = api(chat, () => {
      if (fail) throw fail;
      return pageOf(chat, [page(chat)]);
    });
    frame(served, chat, "engram_room_open");
    await screen.findByText(ROOM_WORDS.tr.loadFailed.room);
    expect(document.querySelector("[data-room-frame] button")).toHaveProperty("disabled", true);
    fail = new CollectiveError(503, { code: "blackshard_locked", tr: "BlackShard kilitli", en: "BlackShard is locked" }, null);
    fireEvent.click(screen.getByRole("button", { name: /Yeniden dene|Tekrar dene|Retry/i }));
    await screen.findByText("BlackShard kilitli");
    fail = null;
    fireEvent.click(screen.getByRole("button", { name: /Yeniden dene|Tekrar dene|Retry/i }));
    await screen.findByText(new RegExp(ROOM_WORDS.tr.frame.people(3)));
    expect(document.querySelector("[data-room-error]")).toBeNull();
    expect(await seriousViolations(document.querySelector("[data-room-frame]") as HTMLElement)).toEqual([]);
  });
});

describe("A person whose name isn't known yet", () => {
  it("is BlackShard's someone on Collective, never an id, while the room can't be read", async () => {
    for (const lang of ["tr", "en"] as const) {
      const chat = fresh();
      const served = api(chat, () => {
        throw new CollectiveError(409, null, null);
      });
      frame(served, chat, "engram_room_ask", lang);
      await screen.findByText(ROOM_WORDS[lang].loadFailed.room);
      const box = document.querySelector("[data-room-frame]") as HTMLElement;
      expect(box.textContent).toContain(ROOM_WORDS[lang].toLine([ROOM_WORDS[lang].someone, ROOM_WORDS[lang].someone].join(", ")));
      expect(box.textContent).not.toMatch(/a1a1|b2b2/);
      cleanup();
    }
  });
});

describe("The room window stays live without gaps or doubles", () => {
  it("a change in the room reads only what came after, merges it and never shows a line twice", async () => {
    const chat = fresh();
    const later = line(3, { speaker: MERT, text: "Hız.", message: "rep-Hız.", world: world(chat, MERT, "Mert Yıldız", "Hız.", { message: "t-mert" }) });
    const served = api(chat, (q) => (q.after_seq === undefined ? pageOf(chat, [page(chat)]) : pageOf(chat, [page(chat, { said: [page(chat).said[1], later], messages: [talk("t-mert", MERT, { state: "answered", chargedMicro: 1_000_000, heldMicro: 0, updatedAt: 40 })], spentMicro: 2_000_000 })], 40)));
    const view = frame(served, chat, "engram_room_open");
    const dialog = await opened();
    await act(async () => view.again(1));
    await waitFor(() => expect(dialog.querySelectorAll('[data-entry="reply"]').length).toBe(2));
    expect(served.asked[1]).toEqual({ limit: 50, after_seq: 2, changed_after: 10 });
    expect([...dialog.querySelectorAll('[data-entry="reply"] [data-peer-bubble]')].map((b) => b.textContent)).toEqual(["Ölçüm.", "Hız."]);
    expect(dialog.querySelectorAll('[data-entry="sent"]').length).toBe(1);
    expect(dialog.querySelector('[data-entry="sent"]')!.querySelectorAll('[data-delivery="answered"]').length).toBe(2);
    await act(async () => view.again(2));
    await waitFor(() => expect(served.asked[2]).toEqual({ limit: 50, after_seq: 3, changed_after: 40 }));
    expect(dialog.querySelectorAll('[data-entry="reply"]').length).toBe(2);
  });

  it("after a reconnect the whole room is read again from the newest page", async () => {
    const chat = fresh();
    const served = api(chat, () => pageOf(chat, [page(chat)]));
    const view = frame(served, chat, "engram_room_open");
    await screen.findByText(new RegExp(ROOM_WORDS.tr.frame.people(3)));
    await act(async () => view.again(0, 1));
    await waitFor(() => expect(served.asked).toEqual([{ limit: 50 }, { limit: 50 }]));
  });

  it("a long room pages back from its oldest line and keeps every line once", async () => {
    const chat = fresh();
    const newest = page(chat, { said: [line(5, { speaker: AYSE, text: "Beşinci.", world: null })], moreBefore: true });
    const older = page(chat, { said: [line(3, { speaker: MERT, text: "Üçüncü.", world: null }), line(4, { speaker: AYSE, text: "Dördüncü.", world: null })], moreBefore: false });
    const served = api(chat, (q) => pageOf(chat, [q.before_seq ? older : newest]));
    frame(served, chat, "engram_room_open");
    const dialog = await opened();
    fireEvent.click(await within(dialog).findByRole("button", { name: ROOM_WORDS.tr.earlier }));
    await waitFor(() => expect([...dialog.querySelectorAll("[data-peer-bubble]")].map((b) => b.textContent)).toEqual(["Üçüncü.", "Dördüncü.", "Beşinci."]));
    expect(served.asked.find((q) => q.before_seq)).toEqual({ limit: 50, before_seq: 5 });
    expect(within(dialog).queryByRole("button", { name: ROOM_WORDS.tr.earlier })).toBeNull();
  });
});

describe("A reply from a room is a notice that opens the room", () => {
  it("says the person replied in the room and opens the room window", async () => {
    const chat = fresh();
    const served = api(chat, () => pageOf(chat, [page(chat)]));
    const m = world(chat, AYSE, "Ayşe Kaya", "Ölçüm.");
    render(
      <LangContext.Provider value="tr">
        <CollectiveApiContext.Provider value={served}>
          <ReplyNotice m={m} messages={[m]} />
        </CollectiveApiContext.Provider>
      </LangContext.Provider>,
    );
    const notice = document.querySelector('[data-reply-notice="room"]') as HTMLElement;
    expect(notice.textContent).toContain(COLLECTIVE_WORDS.tr.talk.replyNotice.inRoom);
    fireEvent.click(notice.querySelector("[data-reply-open]") as HTMLElement);
    const dialog = await waitFor(() => {
      const d = document.querySelector("[data-room-dialog] [data-room-transcript]");
      if (!d) throw new Error("no room window");
      return d as HTMLElement;
    });
    expect(dialog.querySelectorAll('[data-entry="reply"]').length).toBe(1);
    expect(document.querySelector("[data-contact-dialog]")).toBeNull();
  });

  it("names the person who replied, never the person of another thread in the same chat", async () => {
    const chat = fresh();
    const served = api(chat, () => pageOf(chat, [page(chat)]));
    served.state = vi.fn(async () => ({ chat_id: chat, conversation_id: 1, conversations: [{ thread: { direction: "out" as const, peer: AYSE, conversation: "conv-a1", kind: "a2a" as const, sessionId: chat, specters: ["expert"], createdAt: 1 }, person: { peer: AYSE, name: "Ayşe Kaya", photo: null, saved: false, blocked: false, updatedAt: 1 }, messages: [] }], offers: [], owner: false, pay_limit_micro: null }));
    const m = world(chat, MERT, "Mert Yıldız", "Hız.");
    render(
      <LangContext.Provider value="tr">
        <CollectiveApiContext.Provider value={served}>
          <ReplyNotice m={m} messages={[m]} />
        </CollectiveApiContext.Provider>
      </LangContext.Provider>,
    );
    await waitFor(() => expect(served.state).toHaveBeenCalled());
    await act(async () => undefined);
    expect(document.querySelector('[data-reply-notice="room"]')!.textContent).toContain("Mert Yıldız");
    expect(document.querySelector('[data-reply-notice="room"]')!.textContent).not.toContain("Ayşe Kaya");
  });
});
