import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { MessageView } from "../../src/protocol";
import { LangContext } from "../../src/ui/i18n";
import { CollectiveApiContext, type CollectiveApi, type CollectiveState, type OfferView, type TalkMessage } from "../../src/ui/chat/collective/api";
import { ContactFrame, entriesOf } from "../../src/ui/chat/collective/contact-frame";
import { CollectiveNote } from "../../src/ui/chat/collective/talk-parts";
import { clockText } from "../../src/ui/chat/collective/shared";
import { msg, rig, settle, snapshot } from "./rig";
import { COLLECTIVE_WORDS } from "../../src/ui/chat/collective/words";
import { LAZY, present } from "./present";

const BLACKSHARD = import.meta.glob<string>(["../../../src/components/chat/collective/transcript-dialog.tsx", "../../../src/pages/chat/talk/talk-parts.tsx", "../../../src/pages/chat/message-row.tsx", "../../../src/components/chat/collective/offers.tsx"], { query: "?raw", import: "default", eager: true });

const PEER = "a".repeat(32);
const CHAT = "chatayse01";

export function tracked(over: Partial<TalkMessage> = {}): TalkMessage {
  return { id: "t1", direction: "out", peer: PEER, conversation: "conv-1", sessionId: CHAT, chatMessage: null, specters: ["expert"], priceMicro: 1_000_000, heldMicro: 0, chargedMicro: 1_000_000, state: "answered", reason: null, createdAt: 1, updatedAt: 1, rating: null, ratingState: null, ratingBy: null, ratingUntil: null, ...over };
}

export function offer(over: Partial<OfferView> = {}): OfferView {
  return { id: "o".repeat(32), conversation: "conv-1", direction: "out", peer: PEER, peerName: "Ayşe", specters: ["expert"], priceMicro: 3_500_000, deliveryHours: 4, state: "open", createdAt: 2, expiresAt: Date.UTC(2026, 11, 26), acceptedAt: null, deadlineAt: null, closedAt: null, acceptedBy: null, declinedBy: null, spec: "Bir rapor yaz.", sessionId: CHAT, deliveryChat: null, earnedMicro: null, refundedMicro: null, cause: null, updatedAt: 2, ...over };
}

export function stateOf(over: Partial<CollectiveState> = {}): CollectiveState {
  return {
    chat_id: CHAT,
    conversation_id: 1,
    conversations: [{ thread: { direction: "out", peer: PEER, conversation: "conv-1", kind: "a2a", sessionId: CHAT, specters: ["expert"], createdAt: 1 }, person: { peer: PEER, name: "Ayşe", photo: null, saved: false, blocked: false, updatedAt: 1 }, messages: [tracked()] }],
    offers: [offer()],
    owner: false,
    pay_limit_micro: null,
    ...over,
  };
}

export function fakeApi(state: CollectiveState): CollectiveApi & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    state: vi.fn(async () => state),
    accept: vi.fn(async (_c, id) => {
      calls.push(`accept:${id}`);
      return offer({ state: "accepted", acceptedBy: "human", acceptedAt: 3, deadlineAt: Date.UTC(2026, 11, 25) });
    }),
    decline: vi.fn(async (_c, id) => {
      calls.push(`decline:${id}`);
      return offer({ state: "declined", declinedBy: "human", closedAt: 3 });
    }),
    rate: vi.fn(async (_c, id, score) => {
      calls.push(`rate:${id}:${score}`);
      return tracked({ rating: score, ratingBy: "owner", ratingState: "pending" });
    }),
    cancel: vi.fn(async (_c, id) => {
      calls.push(`cancel:${id}`);
      return tracked({ state: "cancelled" });
    }),
    letters: vi.fn(async () => []),
    report: vi.fn(async () => ({ reference: "R-1", verified: 0 })),
    block: vi.fn(async () => undefined),
    rooms: vi.fn(async () => ({ chat_id: CHAT, conversation_id: 1, rooms: [], changedAt: 0 })),
    search: vi.fn(async () => ({ total: 0, partial: false, criteria: 0, page: 0, pages: 0, people: [] })),
    inspect: vi.fn(async () => ({ people: [] })),
  };
}

export function reply(over: Partial<MessageView> = {}): MessageView {
  return {
    message_id: 7,
    conversation_id: 1,
    seq: 3,
    role: "engram",
    text: "Bunu yaparım.",
    status: "done",
    created_at: Date.UTC(2026, 11, 24, 9, 0),
    attachments: [],
    files: [],
    error: null,
    job_id: null,
    origin: null,
    usage: null,
    took_ms: null,
    origin_title: null,
    collective: { chat_id: CHAT, kind: "reply", blackshard_id: "bs-1", peer: PEER, name: "Ayşe", conversation: "conv-1", message: "t1", reply: "r1", specters: ["expert"], offer: null, offer_id: "o".repeat(32), state: null, cause: null, reason: null, delivers: null, files: [{ id: "f".repeat(32), name: "rapor.pdf", mime: "application/pdf", size: 900 }], sent: [] },
    ...over,
  } as MessageView;
}

function found(selector: string): Promise<HTMLElement> {
  return waitFor(() => present(document.querySelector<HTMLElement>(selector), selector), LAZY);
}

function shown(api: CollectiveApi, node: React.ReactNode, lang: "tr" | "en" = "tr") {
  return render(
    <LangContext.Provider value={lang}>
      <CollectiveApiContext.Provider value={api}>{node}</CollectiveApiContext.Provider>
    </LangContext.Provider>,
  );
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function served(api: CollectiveApi): ReturnType<typeof vi.fn> {
  vi.unstubAllGlobals();
  const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(String(input), "http://world.test").pathname;
    if (path === "/api/background/wait") return json({ cursor: "0", changed: false, tasks: false });
    if (path.startsWith("/api/shells/") || path.startsWith("/api/helpers/") || path.startsWith("/api/collective-photos/")) return json({ error: null }, 404);
    const hit = /^\/api\/collective\/([^/]+)(?:\/(offers|replies)\/([^/]+)\/(\w+))?$/.exec(path);
    if (!hit) return json({}, 404);
    const [, chat, kind, id, verb] = hit;
    try {
      if (!kind) return json(await api.state(chat));
      if (kind === "offers") {
        const done = await (verb === "accept" ? api.accept(chat, id) : api.decline(chat, id));
        const kept = await api.state(chat);
        kept.offers = kept.offers.map((o) => (o.id === done.id ? done : o));
        return json({ offer: done });
      }
      if (verb === "rate") return json({ message: await api.rate(chat, id, (JSON.parse(String(init?.body)) as { score: number }).score) });
      return json({ message: await api.cancel(chat, id) });
    } catch (err) {
      return json({ error: { code: "collective_refused", tr: "BlackShard'a ulaşılamadı", en: "Couldn't reach BlackShard" }, detail: (err as Error).message }, 503);
    }
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

let chats = 0;

async function chat(api: CollectiveApi, messages: MessageView[], lang: "tr" | "en" = "tr") {
  served(api);
  const id = `chatworld${++chats}`;
  const r = await rig({ messages: messages.map((m) => (m.collective ? { ...m, collective: { ...m.collective, chat_id: id } } : m)), deps: { lang } });
  r.push(snapshot());
  await act(() => r.c.select(1));
  await settle();
  return Object.assign(r, { chat: id });
}

const row = (id: number) => document.querySelector(`li[data-id="${id}"]`) as HTMLElement;

async function pane(id: number): Promise<HTMLElement> {
  fireEvent.click(await waitFor(() => present(row(id).querySelector<HTMLElement>("[data-reply-open]"), "the reply's open button"), LAZY));
  return found("[data-contact-dialog]");
}

describe("Collective in the world chat", () => {
  it("a mirrored reply opens from its notice and shows the person, the file by name only, the offer card and the rating there", async () => {
    const api = fakeApi(stateOf());
    await chat(api, [reply()]);
    const dialog = await pane(7);
    await within(dialog).findByText("Teklif");
    expect(dialog.textContent).toContain("Ayşe");
    expect(within(dialog).getByText("rapor.pdf")).toBeTruthy();
    expect(dialog.querySelector("[data-received] [data-file-card]")).not.toBeNull();
    expect(within(dialog).getByRole("button", { name: /Kabul et · 3,5 kredi/ })).toBeTruthy();
    expect(dialog.querySelector("[data-rating-strip], [data-rating-picker]")).not.toBeNull();
  });

  it("accepting asks first with the price, the deadline and the no-refund rule, and a double press sends one request", async () => {
    const api = fakeApi(stateOf());
    let release: () => void = () => undefined;
    (api.accept as ReturnType<typeof vi.fn>).mockImplementation(async (_c: string, id: string) => {
      api.calls.push(`accept:${id}`);
      await new Promise<void>((r) => (release = r));
      return offer({ state: "accepted", acceptedBy: "human", acceptedAt: 3, deadlineAt: Date.UTC(2026, 11, 25) });
    });
    await chat(api, [reply()]);
    await pane(7);
    fireEvent.click(await screen.findByRole("button", { name: /Kabul et · 3,5 kredi/ }));
    const dialog = await found("[data-accept-dialog]");
    expect(dialog.textContent).toContain(COLLECTIVE_WORDS.tr.offers.confirm.rule);
    expect(dialog.textContent).toContain("3,5 kredi");
    expect(dialog.textContent).toContain(COLLECTIVE_WORDS.tr.offers.confirm.deadline);
    const confirm = dialog.querySelector("[data-accept-confirm]") as HTMLButtonElement;
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(document.querySelector("[data-waiting]")).not.toBeNull(), { timeout: 4000 });
    expect(api.calls.filter((c) => c.startsWith("accept"))).toHaveLength(1);
    await act(async () => release());
    await waitFor(() => expect(document.querySelector('[data-offer-state="accepted"]')).not.toBeNull());
    expect(screen.queryByRole("button", { name: /Kabul et · 3,5 kredi/ })).toBeNull();
    expect(document.querySelector("[data-offer-decline]")).toBeNull();
  });

  it("declining closes the buttons and the card reads declined", async () => {
    const api = fakeApi(stateOf());
    await chat(api, [reply()], "en");
    await pane(7);
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    await waitFor(() => expect(document.querySelector('[data-offer-state="declined"]')).not.toBeNull());
    expect(api.calls).toEqual([`decline:${"o".repeat(32)}`]);
    expect(screen.queryByRole("button", { name: /Accept/ })).toBeNull();
  });

  it("rating a reply sends the score once", async () => {
    const api = fakeApi(stateOf({ offers: [] }));
    await chat(api, [reply({ collective: { ...reply().collective!, offer_id: null } })]);
    await pane(7);
    const star = await found('[data-rating-strip] [data-star="4"], [data-rating-picker] [data-star="4"]');
    fireEvent.click(star);
    await waitFor(() => expect(api.calls).toEqual(["rate:t1:4"]));
  });

  it("a note line names what happened to the offer", async () => {
    const api = fakeApi(stateOf());
    const note = reply({ role: "notice", text: "x", collective: { ...reply().collective!, kind: "offer", state: "withdrawn", offer_id: "o".repeat(32), files: [] } });
    await chat(api, [note]);
    expect(screen.getByText(COLLECTIVE_WORDS.tr.offers.marker.withdrawn("Ayşe"))).toBeTruthy();
  });

  it("a dropped message and a note from Collective read as BlackShard's pills", async () => {
    const api = fakeApi(stateOf());
    const base = { ...reply().collective!, offer_id: null, files: [] };
    await chat(api, [reply({ message_id: 8, role: "notice", text: "", collective: { ...base, kind: "dropped" } }), reply({ message_id: 9, seq: 4, role: "notice", text: "Ayşe bir süre yanıt veremeyecek.", collective: { ...base, kind: "notice" } })]);
    const dropped = row(8).querySelector('[data-notice="dropped"] > span')!;
    expect(dropped.className).toContain("bg-warning/10");
    expect(dropped.className).toContain("text-warning");
    expect(dropped.querySelector("svg")).not.toBeNull();
    expect(dropped.textContent).toBe(COLLECTIVE_WORDS.tr.talk.originDropped("Ayşe"));
    const notice = row(9).querySelector('[data-notice="notice"]')!;
    expect(notice.getAttribute("role")).toBe("status");
    expect(notice.querySelector("span")!.className).toContain("bg-warning/[0.08]");
    expect(notice.textContent).toBe("Ayşe bir süre yanıt veremeyecek.");
  });
});

describe("A Collective engram's reply in the chat is a notice that opens its conversation", () => {
  const RICH = "Rapor **hazır**; özet aşağıda.\n\n- Ege kıyısı\n- Bodrum\n\n```ts\nconst toplam = 3;\n```";
  const files = [
    { id: "p".repeat(32), name: "kiyi.png", mime: "image/png", size: 2048 },
    { id: "f".repeat(32), name: "rapor.pdf", mime: "application/pdf", size: 900 },
  ];

  for (const lang of ["tr", "en"] as const) {
    it(`is a compact notice with the person, "replied" and an open action, never a message row (${lang})`, async () => {
      const api = fakeApi(stateOf({ offers: [] }));
      const engram = reply({ text: RICH, collective: { ...reply().collective!, offer_id: null, files } });
      await chat(api, [msg({ message_id: 3, seq: 1, text: "Ayşe'ye sordum." }), engram], lang);
      const notice = await waitFor(() => present(row(7).querySelector<HTMLElement>("[data-reply-notice]"), "the reply notice"), LAZY);
      expect(notice.textContent).toContain("Ayşe");
      expect(notice.textContent).toContain(COLLECTIVE_WORDS[lang].talk.replyNotice.replied);
      expect(within(notice).getByRole("button", { name: new RegExp(COLLECTIVE_WORDS[lang].talk.replyNotice.open) })).toBeTruthy();
      expect(row(7).querySelector("[data-author]")).toBeNull();
      expect(row(7).querySelector("[data-selectable]")).toBeNull();
      expect(row(7).querySelector("[data-received-file]")).toBeNull();
      expect(row(7).querySelector("[data-offer-slot]")).toBeNull();
      expect(row(7).textContent).not.toContain("Ege kıyısı");
      expect(row(3).textContent).toContain("Ayşe'ye sordum.");
    });
  }

  it("the conversation it opens renders the reply in markdown with its images and files", async () => {
    const api = fakeApi(stateOf({ offers: [] }));
    const engram = reply({ text: RICH, collective: { ...reply().collective!, offer_id: null, files } });
    await chat(api, [engram]);
    const dialog = await pane(7);
    const entry = dialog.querySelector('[data-entry="reply"]')!;
    expect(entry.querySelector("strong")!.textContent).toBe("hazır");
    expect(entry.querySelector("pre")!.textContent).toContain("const toplam = 3;");
    expect((entry.querySelector("[data-received] img") as HTMLImageElement).getAttribute("src")).toBe("/api/engram-files/7/0");
    expect(entry.querySelector("[data-received] [data-file-card]")!.textContent).toContain("rapor.pdf");
  });

  it("the offer in the conversation shows that it is loading instead of vanishing", async () => {
    const api = fakeApi(stateOf());
    (api.state as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise(() => undefined));
    await chat(api, [reply()]);
    const dialog = await pane(7);
    const slot = dialog.querySelector('[data-offer-slot="loading"]')!;
    expect(slot.getAttribute("role")).toBe("status");
    expect(slot.textContent).toContain(COLLECTIVE_WORDS.tr.offers.loading);
  });

  it("a failed offer load in the conversation is visible with a retry", async () => {
    const kept = stateOf();
    const api = fakeApi(kept);
    (api.state as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("BlackShard kapalı"));
    await chat(api, [reply()]);
    await pane(7);
    const failed = await found('[data-offer-error][role="alert"]');
    expect(failed.textContent).toContain("BlackShard kapalı");
    (api.state as ReturnType<typeof vi.fn>).mockImplementation(async () => kept);
    fireEvent.click(within(failed).getByRole("button", { name: /Yeniden dene/ }));
    await screen.findByText("Teklif");
    expect(document.querySelector("[data-offer-error]")).toBeNull();
  });

  it("the person's photo comes with the notice", async () => {
    const api = fakeApi(stateOf({ offers: [], conversations: [{ ...stateOf().conversations[0], person: { peer: PEER, name: "Ayşe", photo: "QUJD", saved: false, blocked: false, updatedAt: 1 } }] }));
    await chat(api, [reply({ collective: { ...reply().collective!, offer_id: null } })]);
    await waitFor(() => expect(row(7).querySelector("[data-reply-notice] img")!.getAttribute("src")).toBe("data:image/jpeg;base64,QUJD"));
  });

  it("the conversation it opens starts with what the agent asked when the contact is in the chat", async () => {
    const api = fakeApi(stateOf({ offers: [] }));
    const input = JSON.stringify({ to: PEER, specters: ["expert"], message: "Ayşe, rapor hazır mı?", price: 1 });
    const r = await chat(api, [reply({ collective: { ...reply().collective!, offer_id: null, files: [] } })]);
    const result = JSON.stringify({ status: "sent", message_id: "t1", conversation: "conv-1", chat_id: r.chat });
    shown(api, <ContactFrame input={input} result={result} running={false} failed={false} at={1} messages={[]} />);
    await found("[data-contact-frame]");
    const dialog = await pane(7);
    expect(dialog.querySelector('[data-entry="sent"]')!.textContent).toContain("Ayşe, rapor hazır mı?");
    expect(dialog.querySelector('[data-entry="reply"]')!.textContent).toContain("Bunu yaparım.");
  });
});

describe("The contact frame", () => {
  it("the contact frame opens the whole exchange and offers block and the pay limit only to the owner", async () => {
    const owner = fakeApi(stateOf({ owner: true, pay_limit_micro: 2_000_000, conversations: [{ ...stateOf().conversations[0], messages: [tracked({ id: "m-1", state: "queued", heldMicro: 1_000_000 })] }] }));
    const input = JSON.stringify({ to: PEER, specters: ["expert"], message: "Merhaba Ayşe", price: 1 });
    const result = JSON.stringify({ status: "sent", message_id: "m-1", conversation: "conv-1", chat_id: CHAT });
    const view = shown(owner, <ContactFrame input={input} result={result} running={false} failed={false} at={Date.UTC(2026, 11, 24, 8)} messages={[reply()]} />);
    await screen.findByText(/Ayşe ile konuşuyor|Ayşe/);
    fireEvent.click(await screen.findByRole("button", { name: "İptal" }));
    await waitFor(() => expect(owner.calls).toEqual(["cancel:m-1"]));
    fireEvent.click(view.container.querySelector("[data-contact-frame] button") as HTMLElement);
    const dialog = await found("[data-contact-dialog]");
    expect(dialog.querySelectorAll('[data-entry="sent"]').length).toBe(1);
    expect(dialog.querySelectorAll('[data-entry="reply"]').length).toBe(1);
    expect(dialog.querySelector("[data-block]")).not.toBeNull();
    expect(dialog.querySelector("[data-pay-limit]")?.textContent).toContain("2");
    expect(dialog.querySelector("[data-report]")).not.toBeNull();
    view.unmount();
    const person = fakeApi(stateOf());
    shown(person, <ContactFrame input={input} result={result} running={false} failed={false} at={1} messages={[reply()]} />);
    fireEvent.click(await found("[data-contact-frame] button"));
    const second = await found("[data-contact-dialog]");
    expect(second.querySelector("[data-block]")).toBeNull();
    expect(second.querySelector("[data-pay-limit]")).toBeNull();
  });

  it("a message to someone who can't answer right now says so as a warning, not as a reply being written", async () => {
    const away = fakeApi(stateOf({ conversations: [{ ...stateOf().conversations[0], messages: [tracked({ id: "m-1", state: "queued", reason: "away", heldMicro: 1_000_000 })] }] }));
    const input = JSON.stringify({ to: PEER, specters: ["expert"], message: "Merhaba Ayşe", price: 1 });
    const result = JSON.stringify({ status: "sent", message_id: "m-1", conversation: "conv-1", chat_id: CHAT });
    shown(away, <ContactFrame input={input} result={result} running={false} failed={false} at={1} messages={[reply()]} />);
    const note = await found('[data-delivery="queued"]');
    expect(note.textContent).toContain(COLLECTIVE_WORDS.tr.talk.status.away);
    expect(note.textContent).toContain(COLLECTIVE_WORDS.tr.talk.statusHint.away);
    expect(note.className).toContain("text-warning");
    expect(note.querySelector(".animate-spin")).toBeNull();
    expect(note.querySelector("[data-cancel]")).not.toBeNull();
  });

  it("a reply in the contact dialog is framed like BlackShard's transcript: the peer's avatar beside the PeerBubble", async () => {
    const input = JSON.stringify({ to: PEER, specters: ["expert"], message: "Merhaba", price: 1 });
    const result = JSON.stringify({ status: "sent", message_id: "t1", conversation: "conv-1", chat_id: CHAT });
    shown(fakeApi(stateOf()), <ContactFrame input={input} result={result} running={false} failed={false} at={1} messages={[reply()]} />);
    fireEvent.click(await found("[data-contact-frame] button"));
    const entry = (await found("[data-contact-dialog]")).querySelector('[data-entry="reply"]') as HTMLElement;
    const transcript = BLACKSHARD["../../../src/components/chat/collective/transcript-dialog.tsx"];
    const talk = BLACKSHARD["../../../src/pages/chat/talk/talk-parts.tsx"];
    expect(transcript).toContain(`<div key={e.key} className="${entry.className.trim()}">`);
    const avatar = entry.firstElementChild as HTMLElement;
    expect(transcript).toContain('className="mt-0.5 size-7 rounded-full text-[11px]"');
    for (const c of ["mt-0.5", "size-7", "rounded-full", "text-[11px]"]) expect(avatar.className.split(" ")).toContain(c);
    const bubble = entry.querySelector("[data-peer-bubble]") as HTMLElement;
    expect(bubble.textContent).toContain("Bunu yaparım.");
    expect(talk).toContain('"w-fit max-w-[85%] rounded-2xl rounded-tl-md bg-card/70 text-foreground ring-1 ring-inset ring-border/70 [overflow-wrap:anywhere]"');
    expect(bubble.className).toContain("w-fit max-w-[85%] rounded-2xl rounded-tl-md bg-card/70 text-foreground ring-1 ring-inset ring-border/70 [overflow-wrap:anywhere]");
    expect(entry.querySelector(".space-y-1")!.textContent).toContain("Ayşe");
    expect(entry.textContent).not.toContain("Obsidian Collective");
  });

  it("a Collective notice and an offer note keep BlackShard's pill and notice framing", async () => {
    const view = shown(fakeApi(stateOf()), <><CollectiveNote kind="notice" state="" cause={null} text="Bağlantı koptu" name="Ayşe" /><CollectiveNote kind="offer" state="expired" cause={null} text="" name="Ayşe" /></>);
    const row = BLACKSHARD["../../../src/pages/chat/message-row.tsx"];
    const notice = view.container.querySelector('[data-notice="notice"] > span') as HTMLElement;
    expect(row).toContain(`<span className="${notice.className}">`);
    const pill = view.container.querySelector("span.ring-inset.text-\\[11\\.5px\\]") as HTMLElement;
    const bsOffers = BLACKSHARD["../../../src/components/chat/collective/offers.tsx"];
    expect(bsOffers).toContain('muted: "bg-accent/60 text-muted-foreground ring-border/60"');
    for (const c of ["inline-flex", "w-fit", "items-center", "gap-1.5", "px-3", "py-1", "text-[11.5px]", "font-medium", "ring-1", "ring-inset", "bg-accent/60", "text-muted-foreground", "ring-border/60"]) {
      expect(bsOffers).toContain(c);
      expect(pill.className.split(" ")).toContain(c);
    }
  });

  it("a custom Specter shows its own name, and an unknown one its id", async () => {
    const api = fakeApi(stateOf({ specters: { "custom-law": { kind: "custom", name: "Hukuk danışmanı" } } }));
    const input = JSON.stringify({ to: PEER, specters: ["custom-law", "custom-x", "expert"], message: "Merhaba", price: 1 });
    const result = JSON.stringify({ status: "sent", message_id: "t1", conversation: "conv-1", chat_id: CHAT });
    shown(api, <ContactFrame input={input} result={result} running={false} failed={false} at={1} messages={[]} />);
    await screen.findByText(/Hukuk danışmanı, custom-x, Expert/);
  });

  it("shows the exchange in markdown with the time of each message, and a failed load with a retry", async () => {
    const api = fakeApi(stateOf());
    const input = JSON.stringify({ to: PEER, specters: ["expert"], message: "**Merhaba** Ayşe", price: 1 });
    const result = JSON.stringify({ status: "sent", message_id: "t1", conversation: "conv-1", chat_id: CHAT });
    shown(api, <ContactFrame input={input} result={result} running={false} failed={false} at={Date.UTC(2026, 11, 24, 8)} messages={[reply({ text: "Tabii, *yardım* ederim." })]} />);
    fireEvent.click(await found("[data-contact-frame] button"));
    const dialog = await found("[data-contact-dialog]");
    expect(dialog.querySelector('[data-entry="reply"] em')!.textContent).toBe("yardım");
    expect(dialog.querySelector('[data-entry="sent"] strong')!.textContent).toBe("Merhaba");
    expect(dialog.querySelector('[data-entry="reply"] p')!.textContent).toContain(clockText(Date.UTC(2026, 11, 24, 9, 0), "tr"));
    cleanup();
    const broken = fakeApi(stateOf());
    (broken.state as ReturnType<typeof vi.fn>).mockRejectedValue(new TypeError("Failed to fetch"));
    shown(broken, <ContactFrame input={input} result={JSON.stringify({ status: "sent", message_id: "t1", conversation: "conv-1", chat_id: "chatayse03" })} running={false} failed={false} at={1} messages={[]} />);
    const failed = await found("[data-contact-frame] [data-collective-error]");
    expect(failed.textContent).toContain("Evren sunucusuna ulaşılamadı. Bağlantı dönünce yeniden dene.");
    expect(failed.textContent).not.toContain("Failed to fetch");
    (broken.state as ReturnType<typeof vi.fn>).mockImplementation(async () => stateOf());
    fireEvent.click(within(failed).getByRole("button", { name: /Yeniden dene/ }));
    await waitFor(() => expect(document.querySelector("[data-collective-error]")).toBeNull());
  });

  it("every Collective string exists in Turkish and English", () => {
    const walk = (a: unknown, b: unknown, path: string): string[] => {
      if (typeof a === "function") return typeof b === "function" ? [] : [path];
      if (typeof a === "string") return typeof b === "string" && b.trim() ? [] : [path];
      if (a && typeof a === "object") return Object.keys(a).flatMap((k) => walk((a as Record<string, unknown>)[k], (b as Record<string, unknown> | undefined)?.[k], `${path}.${k}`));
      return [];
    };
    expect(walk(COLLECTIVE_WORDS.en, COLLECTIVE_WORDS.tr, "")).toEqual([]);
    expect(walk(COLLECTIVE_WORDS.tr, COLLECTIVE_WORDS.en, "")).toEqual([]);
  });
});

const MIRROR = Object.values(import.meta.glob<string>("../../server/src/mirror.rs", { query: "?raw", import: "default", eager: true }))[0];

const SERVER_KINDS = [...new Set([...MIRROR.matchAll(/(?:view\.kind = |kind: )"(\w+)"\.into\(\)/g)].map((m) => m[1]))].sort();

type Place = "reply" | "sent" | "typed" | "offer" | "problem";

const PLACES: Record<string, Place> = { reply: "reply", agent: "sent", typed: "typed", offer: "offer", decision: "offer", dropped: "problem", notice: "problem" };

const TYPED = { tr: "iyi geceler aşkım", en: "good night, my love" };
const BUBBLE = "max-w-[80%] rounded-2xl rounded-br-md bg-gradient-to-br from-brand-violet/[0.2] to-brand-violet/[0.1] px-4 py-2.5 text-foreground ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]";

function kindMessage(kind: string, id: number): MessageView {
  const base = reply().collective!;
  const role = kind === "reply" ? "engram" : kind === "agent" ? "agent" : kind === "typed" ? "person" : "notice";
  return reply({
    message_id: id,
    seq: id,
    role,
    text: kind === "typed" ? TYPED.tr : `${kind} text`,
    collective: { ...base, kind, files: [], offer_id: null, state: kind === "offer" || kind === "decision" ? "accepted" : null, sent: kind === "agent" ? [{ text: "Merhaba", message_id: "t1", files: 0 }] : [] },
  } as Partial<MessageView>);
}

function warned(el: Element): boolean {
  return [el, ...el.querySelectorAll("*")].some((n) => String(n.getAttribute("class") ?? "").includes("warning"));
}

function kindNote(kind: string, lang: "tr" | "en" = "tr") {
  return render(
    <LangContext.Provider value={lang}>
      <CollectiveApiContext.Provider value={fakeApi(stateOf())}>
        <CollectiveNote kind={kind} state={kind === "offer" || kind === "decision" ? "accepted" : ""} cause={null} text={kind === "typed" ? TYPED[lang] : `${kind} text`} name="Ayşe" at={Date.UTC(2026, 11, 26, 21, 40)} />
      </CollectiveApiContext.Provider>
    </LangContext.Provider>,
  ).container;
}

describe("Every Collective kind World can receive has its own place, and only a real problem looks like one", () => {
  it("the kinds the mirror writes are exactly the kinds the UI places", () => {
    expect(SERVER_KINDS.length).toBeGreaterThan(0);
    expect(SERVER_KINDS).toEqual(Object.keys(PLACES).sort());
  });

  it("the contact dialog puts each kind in its place and never turns a reply, a sent line or a typed message into a note", () => {
    const sides = entriesOf(SERVER_KINDS.map((k, i) => kindMessage(k, i + 1)), CHAT, []).map((e) => [e.side === "note" ? e.kind : e.text === TYPED.tr ? "typed" : e.side === "reply" ? "reply" : "agent", e.side]);
    expect(Object.fromEntries(sides)).toEqual({ reply: "reply", agent: "sent", typed: "typed", offer: "note", decision: "note", dropped: "note", notice: "note" });
  });

  for (const lang of ["tr", "en"] as const) {
    it(`each kind that becomes a note has its own markup, and only a dropped message or a Collective notice is a warning (${lang})`, () => {
      for (const kind of SERVER_KINDS.filter((k) => PLACES[k] !== "reply" && PLACES[k] !== "sent")) {
        const view = kindNote(kind, lang);
        const place = PLACES[kind];
        if (place === "problem") {
          expect(warned(view), kind).toBe(true);
          expect(view.querySelector(`[data-notice="${kind}"] svg`), kind).not.toBeNull();
        } else {
          expect(warned(view), kind).toBe(false);
        }
        if (place === "offer") expect(view.querySelector("[data-offer-note]"), kind).not.toBeNull();
        if (place === "typed") {
          expect(view.querySelector("[data-typed]")!.textContent).toContain(COLLECTIVE_WORDS[lang].world.typed);
          expect(view.querySelector("[data-typed]")!.textContent).toContain(TYPED[lang]);
          expect(view.querySelector("svg")).toBeNull();
          expect(view.querySelector('[role="status"]')).toBeNull();
        }
      }
    });

    it(`a message the owner typed in BlackShard reads as theirs in the contact dialog, with BlackShard's bubble and the label, never as a warning (${lang})`, async () => {
      const input = JSON.stringify({ to: PEER, specters: ["expert"], message: "Merhaba", price: 1 });
      const result = JSON.stringify({ status: "sent", message_id: "t1", conversation: "conv-1", chat_id: CHAT });
      const typed = { ...kindMessage("typed", 9), text: TYPED[lang], created_at: Date.UTC(2026, 11, 26, 21, 40) };
      const view = shown(fakeApi(stateOf()), <ContactFrame input={input} result={result} running={false} failed={false} at={1} messages={[reply(), typed]} />, lang);
      fireEvent.click(await waitFor(() => present(view.container.querySelector<HTMLElement>("[data-contact-frame] button"), "the contact frame's button"), LAZY));
      const entry = await waitFor(() => present(document.querySelector<HTMLElement>('[data-contact-dialog] [data-entry="typed"]'), "the typed entry"), LAZY);
      expect(entry).not.toBeNull();
      expect(document.querySelectorAll('[data-contact-dialog] [data-entry="note"]').length).toBe(0);
      expect(entry.querySelector("p")!.textContent).toContain(COLLECTIVE_WORDS[lang].world.typed);
      expect(entry.querySelector("time[data-clock]")).not.toBeNull();
      const bubble = [...entry.querySelectorAll("div")].find((d) => d.className === BUBBLE)!;
      expect(bubble.textContent).toContain(TYPED[lang]);
      expect(BLACKSHARD["../../../src/pages/chat/message-row.tsx"]).toContain(`<div className="${BUBBLE}">`);
      expect(BLACKSHARD["../../../src/pages/chat/message-row.tsx"]).toContain('<Markdown text={text} breaks className="text-[14.5px] leading-[1.65] text-foreground" />');
      expect(bubble.querySelector("[data-markdown] > div")!.className).toContain("text-[14.5px] leading-[1.65] text-foreground");
      expect(warned(entry)).toBe(false);
      expect(entry.querySelector("svg")).toBeNull();
      view.unmount();
    });
  }

  it("in the world chat a typed message is the person's own message, not a notice", async () => {
    await chat(fakeApi(stateOf()), [kindMessage("typed", 8)]);
    expect(row(8).getAttribute("data-role")).toBe("person");
    expect(row(8).textContent).toContain(TYPED.tr);
    expect(row(8).querySelector("[data-notice]")).toBeNull();
    expect(warned(row(8))).toBe(false);
  });

  it("a kind World doesn't know yet shows its text calmly, not as a warning", () => {
    const view = kindNote("someday");
    expect(view.textContent).toContain("someday text");
    expect(warned(view)).toBe(false);
  });
});
