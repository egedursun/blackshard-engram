import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { MessageView } from "../../src/protocol";
import { LangContext } from "../../src/ui/i18n";
import { CollectiveApiContext, type CollectiveApi, type CollectiveState, type OfferView, type TalkMessage } from "../../src/ui/chat/collective/api";
import { ContactFrame } from "../../src/ui/chat/collective/contact-frame";
import { CollectiveNote } from "../../src/ui/chat/collective/talk-parts";
import { fullTime } from "../../src/ui/chat/clock";
import { msg, rig, settle, snapshot } from "./rig";
import { COLLECTIVE_WORDS } from "../../src/ui/chat/collective/words";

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
  return waitFor(() => {
    const el = document.querySelector(selector);
    if (!el) throw new Error(`missing ${selector}`);
    return el as HTMLElement;
  });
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
  return r;
}

const row = (id: number) => document.querySelector(`li[data-id="${id}"]`) as HTMLElement;

describe("Collective in the world chat", () => {
  it("a mirrored reply shows the person, the file by name only, the offer card and the rating", async () => {
    const api = fakeApi(stateOf());
    await chat(api, [reply()]);
    await screen.findByText("Teklif");
    const head = row(7);
    expect(head.querySelector("[data-author]")).not.toBeNull();
    expect(head.textContent).toContain("Ayşe");
    expect(head.querySelector("[data-collective-badge]")!.textContent).toContain("Obsidian Collective");
    expect(head.querySelector("[data-collective-badge]")!.textContent).toContain("Expert");
    expect(screen.getByText("rapor.pdf")).toBeTruthy();
    expect(head.querySelector('[data-received-file="file"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: /Kabul et · 3,5 kredi/ })).toBeTruthy();
    expect(document.querySelector("[data-rating-picker]")).not.toBeNull();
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
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    await waitFor(() => expect(document.querySelector('[data-offer-state="declined"]')).not.toBeNull());
    expect(api.calls).toEqual([`decline:${"o".repeat(32)}`]);
    expect(screen.queryByRole("button", { name: /Accept/ })).toBeNull();
  });

  it("rating a reply sends the score once", async () => {
    const api = fakeApi(stateOf({ offers: [] }));
    await chat(api, [reply({ collective: { ...reply().collective!, offer_id: null } })]);
    const star = await found('[data-rating-picker] [data-star="4"]');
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

describe("A Collective engram's reply is the agent's reply row", () => {
  const RICH = "Rapor **hazır**; özet aşağıda.\n\n- Ege kıyısı\n- Bodrum\n\n```ts\nconst toplam = 3;\n```";
  const files = [
    { id: "p".repeat(32), name: "kiyi.png", mime: "image/png", size: 2048 },
    { id: "f".repeat(32), name: "rapor.pdf", mime: "application/pdf", size: 900 },
  ];

  it("renders markdown, a code block, images and attachments the way an agent reply does, with copy, the time tooltip and meta", async () => {
    const api = fakeApi(stateOf({ offers: [] }));
    const at = Date.UTC(2026, 11, 24, 9, 0);
    const engram = reply({ text: RICH, created_at: at, usage: { prompt: 1200, completion: 300, total: 1500 }, took_ms: 4200, collective: { ...reply().collective!, offer_id: null, files } });
    const agent = msg({ message_id: 3, seq: 1, text: RICH, created_at: at, usage: { prompt: 1200, completion: 300, total: 1500 }, took_ms: 4200 });
    await chat(api, [agent, engram]);
    await waitFor(() => expect(row(7).querySelector("[data-rating-picker]")).not.toBeNull());
    const mine = row(3);
    const theirs = row(7);
    const body = (li: HTMLElement) => li.querySelector(".pl-8 > div > [data-selectable]")!;
    expect(body(theirs).outerHTML).toBe(body(mine).outerHTML);
    expect(theirs.querySelector("strong")!.textContent).toBe("hazır");
    expect(theirs.querySelector("pre")!.textContent).toContain("const toplam = 3;");
    expect(theirs.querySelectorAll("li").length).toBeGreaterThanOrEqual(2);
    const image = theirs.querySelector('[data-received-file="image"] img') as HTMLImageElement;
    expect(image.getAttribute("src")).toBe("/api/engram-files/7/0");
    expect(theirs.querySelector('[data-received-file="file"]')!.textContent).toContain("rapor.pdf");
    for (const one of [mine, theirs]) {
      expect(one.querySelector('[role="group"] button[aria-label="Kopyala"]')).not.toBeNull();
      expect(one.querySelector("time[data-clock]")!.getAttribute("title")).toBe(fullTime("tr", at));
      expect(one.querySelector("[data-usage]")!.textContent).toBe(mine.querySelector("[data-usage]")!.textContent);
    }
    expect(theirs.querySelector('[role="group"]')!.className).toContain("opacity-100");
  });

  it("shows the error state with a retry the same as an agent reply", async () => {
    const api = fakeApi(stateOf({ offers: [] }));
    const error = { error: { code: "model_failed", tr: "Cevap yazılamadı.", en: "Couldn't write a reply." }, detail: null, retry: true, next_try_at: null } as unknown as MessageView["error"];
    const r = await chat(api, [reply({ status: "error", error, collective: { ...reply().collective!, offer_id: null, files: [] } })]);
    const box = row(7).querySelector('[data-error="error"]')!;
    expect(box.textContent).toContain("Cevap yazılamadı.");
    fireEvent.click(within(box as HTMLElement).getByRole("button", { name: /Yeniden dene/ }));
    expect(r.api.retry).toHaveBeenCalledWith(7);
  });

  it("a silent reply reads like the agent's silence with the person's name", async () => {
    const api = fakeApi(stateOf({ offers: [] }));
    await chat(api, [reply({ status: "silent", text: "", collective: { ...reply().collective!, offer_id: null, files: [] } })]);
    expect(row(7).textContent).toContain("Ayşe sessiz kaldı");
  });

  it("the offer shows that it is loading instead of vanishing", async () => {
    const api = fakeApi(stateOf());
    (api.state as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise(() => undefined));
    await chat(api, [reply()]);
    const slot = row(7).querySelector('[data-offer-slot="loading"]')!;
    expect(slot.getAttribute("role")).toBe("status");
    expect(slot.textContent).toContain(COLLECTIVE_WORDS.tr.offers.loading);
  });

  it("a failed offer load is visible with a retry", async () => {
    const kept = stateOf();
    const api = fakeApi(kept);
    (api.state as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("BlackShard kapalı"));
    await chat(api, [reply()]);
    const failed = await found('[data-offer-error][role="alert"]');
    expect(failed.textContent).toContain("BlackShard kapalı");
    (api.state as ReturnType<typeof vi.fn>).mockImplementation(async () => kept);
    fireEvent.click(within(failed).getByRole("button", { name: /Yeniden dene/ }));
    await screen.findByText("Teklif");
    expect(document.querySelector("[data-offer-error]")).toBeNull();
  });

  it("a failed load on a reply without an offer is visible with a retry", async () => {
    const kept = stateOf({ offers: [] });
    const api = fakeApi(kept);
    (api.state as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("Ulaşılamadı"));
    await chat(api, [reply({ collective: { ...reply().collective!, offer_id: null } })]);
    const failed = await found("[data-collective-error]");
    expect(failed.getAttribute("role")).toBe("alert");
    expect(failed.textContent).toContain("Ulaşılamadı");
    (api.state as ReturnType<typeof vi.fn>).mockImplementation(async () => kept);
    fireEvent.click(within(failed).getByRole("button", { name: /Yeniden dene/ }));
    await waitFor(() => expect(document.querySelector("[data-rating-picker]")).not.toBeNull());
    expect(document.querySelector("[data-collective-error]")).toBeNull();
  });

  it("the person's photo comes with the reply, and without one the Collective photo is asked for", async () => {
    const api = fakeApi(stateOf({ offers: [], conversations: [{ ...stateOf().conversations[0], person: { peer: PEER, name: "Ayşe", photo: "QUJD", saved: false, blocked: false, updatedAt: 1 } }] }));
    await chat(api, [reply({ collective: { ...reply().collective!, offer_id: null } })]);
    await waitFor(() => expect(row(7).querySelector("[data-engram-photo] img")!.getAttribute("src")).toBe("data:image/jpeg;base64,QUJD"));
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
    expect(entry.textContent).not.toContain(COLLECTIVE_WORDS.tr.world.network);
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

  it("shows the exchange in markdown with the full time on hover, and a failed load with a retry", async () => {
    const api = fakeApi(stateOf());
    const input = JSON.stringify({ to: PEER, specters: ["expert"], message: "**Merhaba** Ayşe", price: 1 });
    const result = JSON.stringify({ status: "sent", message_id: "t1", conversation: "conv-1", chat_id: CHAT });
    shown(api, <ContactFrame input={input} result={result} running={false} failed={false} at={Date.UTC(2026, 11, 24, 8)} messages={[reply({ text: "Tabii, *yardım* ederim." })]} />);
    fireEvent.click(await found("[data-contact-frame] button"));
    const dialog = await found("[data-contact-dialog]");
    expect(dialog.querySelector('[data-entry="reply"] em')!.textContent).toBe("yardım");
    expect(dialog.querySelector('[data-entry="sent"] strong')!.textContent).toBe("Merhaba");
    expect(dialog.querySelector('[data-entry="reply"] time[data-clock]')!.getAttribute("title")).toBe(fullTime("tr", Date.UTC(2026, 11, 24, 9, 0)));
    cleanup();
    const broken = fakeApi(stateOf());
    (broken.state as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("Ulaşılamadı"));
    shown(broken, <ContactFrame input={input} result={JSON.stringify({ status: "sent", message_id: "t1", conversation: "conv-1", chat_id: "chatayse03" })} running={false} failed={false} at={1} messages={[]} />);
    const failed = await found("[data-contact-frame] [data-collective-error]");
    expect(failed.textContent).toContain("Ulaşılamadı");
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
