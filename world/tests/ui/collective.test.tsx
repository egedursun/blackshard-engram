import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { MessageView } from "../../src/protocol";
import { LangContext } from "../../src/ui/i18n";
import { CollectiveApiContext, type CollectiveApi, type CollectiveState, type OfferView, type TalkMessage } from "../../src/ui/chat/collective/api";
import { ContactFrame } from "../../src/ui/chat/collective/contact-frame";
import { CollectiveMessage } from "../../src/ui/chat/collective/engram-message";
import { COLLECTIVE_WORDS } from "../../src/ui/chat/collective/words";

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

describe("Collective in the world chat", () => {
  it("a mirrored reply shows the person, the file by name only, the offer card and the rating", async () => {
    const api = fakeApi(stateOf());
    shown(api, <CollectiveMessage m={reply()} />);
    await screen.findByText("Teklif");
    expect(screen.getByText(/Ayşe · Obsidian Collective/)).toBeTruthy();
    expect(screen.getByText("rapor.pdf")).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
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
    shown(api, <CollectiveMessage m={reply()} />);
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
    shown(api, <CollectiveMessage m={reply()} />, "en");
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    await waitFor(() => expect(document.querySelector('[data-offer-state="declined"]')).not.toBeNull());
    expect(api.calls).toEqual([`decline:${"o".repeat(32)}`]);
    expect(screen.queryByRole("button", { name: /Accept/ })).toBeNull();
  });

  it("rating a reply sends the score once", async () => {
    const api = fakeApi(stateOf({ offers: [] }));
    shown(api, <CollectiveMessage m={reply({ collective: { ...reply().collective!, offer_id: null } })} />);
    const star = await found('[data-rating-picker] [data-star="4"]');
    fireEvent.click(star);
    await waitFor(() => expect(api.calls).toEqual(["rate:t1:4"]));
  });

  it("a note line names what happened to the offer", () => {
    const api = fakeApi(stateOf());
    const note = reply({ role: "notice", text: "x", collective: { ...reply().collective!, kind: "offer", state: "withdrawn", offer_id: "o".repeat(32), files: [] } });
    shown(api, <CollectiveMessage m={note} />);
    expect(screen.getByText(COLLECTIVE_WORDS.tr.offers.marker.withdrawn("Ayşe"))).toBeTruthy();
  });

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

  it("a custom Specter shows its own name, and an unknown one its id", async () => {
    const api = fakeApi(stateOf({ specters: { "custom-law": { kind: "custom", name: "Hukuk danışmanı" } } }));
    const input = JSON.stringify({ to: PEER, specters: ["custom-law", "custom-x", "expert"], message: "Merhaba", price: 1 });
    const result = JSON.stringify({ status: "sent", message_id: "t1", conversation: "conv-1", chat_id: CHAT });
    shown(api, <ContactFrame input={input} result={result} running={false} failed={false} at={1} messages={[]} />);
    await screen.findByText(/Hukuk danışmanı, custom-x, Expert/);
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
