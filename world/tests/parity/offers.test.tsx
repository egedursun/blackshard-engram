import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { messagesFor, setDeviceLanguage } from "@/i18n";
import type { OfferView as BlackshardOffer } from "@/lib/api";
import { DeliveryChip as BlackshardChip, OfferCard as BlackshardCard, OfferSlot as BlackshardSlot, OfferStateNote as BlackshardNote, OffersScope as BlackshardScope, ReplyOffer as BlackshardReplyOffer, StateBadge as BlackshardBadge } from "@/components/chat/collective/offers";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { LangContext, type Lang } from "../../src/ui/i18n";
import { CollectiveApiContext, CollectiveError, type CollectiveApi, type CollectiveState, type OfferView } from "../../src/ui/chat/collective/api";
import { DeliveryChip, OfferCard, OfferSlot, OfferStateNote, OffersScope, ReplyOffer, StateBadge, useFramed } from "../../src/ui/chat/collective/offers";
import type { Loaded } from "../../src/ui/chat/collective/shared";
import { COLLECTIVE_WORDS } from "../../src/ui/chat/collective/words";
import { answers, asked, resetAnswers } from "./blackshard-api";
import { shape } from "./side";

const NOW = Date.now();
const ID = "f9".repeat(16);
const SPEC = "## What to do\nVectorise the three loops.\n\n- Report\n- Fix";

function offer(over: Partial<OfferView> = {}): OfferView {
  return {
    id: ID,
    conversation: "c1".repeat(16),
    direction: "out",
    peer: "00".repeat(16),
    peerName: "Deniz Kaya",
    specters: ["expert"],
    priceMicro: 120_000_000,
    deliveryHours: 36,
    state: "open",
    createdAt: NOW - 3_600_000,
    expiresAt: NOW + 6 * 86_400_000,
    acceptedAt: null,
    deadlineAt: null,
    closedAt: null,
    acceptedBy: null,
    declinedBy: null,
    spec: SPEC,
    sessionId: "s1".repeat(16),
    deliveryChat: null,
    earnedMicro: null,
    refundedMicro: null,
    cause: null,
    updatedAt: NOW,
    ...over,
  };
}

const ignore = (name: string, el: Element) => name.startsWith("data-") || name === "aria-controls" || (name === "id" && el.tagName !== "SECTION") || name.startsWith("aria-labelledby") || name.startsWith("aria-describedby");

function unwrap(el: Element): Element {
  const copy = el.cloneNode(true) as Element;
  for (const md of [...copy.querySelectorAll("[data-markdown]")]) md.replaceWith(...md.childNodes);
  return copy;
}

function fake(over: Partial<CollectiveApi> = {}): CollectiveApi & { calls: string[] } {
  const calls: string[] = [];
  const no = async () => {
    throw new Error("not in this test");
  };
  return {
    calls,
    state: no,
    accept: async (_c, o) => {
      calls.push(`accept ${o}`);
      return offer({ state: "accepted", acceptedAt: NOW, acceptedBy: "human", deadlineAt: NOW + 72 * 3_600_000 });
    },
    decline: async (_c, o) => {
      calls.push(`decline ${o}`);
      return offer({ state: "declined", declinedBy: "human", closedAt: NOW });
    },
    rate: no,
    cancel: no,
    letters: no,
    report: no,
    block: no,
    rooms: no,
    ...over,
  };
}

function language(lang: Lang) {
  setDeviceLanguage(lang);
  setLanguage(lang);
}

afterEach(() => {
  cleanup();
  resetAnswers();
  language("en");
});

async function draw(node: ReactElement, lang: Lang, api: CollectiveApi = fake()): Promise<Element> {
  const view = render(
    <LangContext.Provider value={lang}>
      <CollectiveApiContext.Provider value={api}>
        <div data-side>{node}</div>
      </CollectiveApiContext.Provider>
    </LangContext.Provider>,
  );
  await act(async () => {});
  await act(async () => {});
  const shown = unwrap(view.container.querySelector("[data-side]")!.firstElementChild!);
  view.unmount();
  return shown;
}

async function same(theirs: ReactElement, mine: ReactElement, lang: Lang = "en", api?: CollectiveApi) {
  language(lang);
  const b = await draw(theirs, lang);
  const w = await draw(mine, lang, api);
  expect(inBlackshardWords(shape(w, ignore).join("\n"), lang)).toBe(shape(b, ignore).join("\n"));
}

const asBlackshard = (o: OfferView) => o as BlackshardOffer;

const ENGRAM = "World calls the person's clone or agent their engram.";

const WORLD_WORDING: Record<string, string> = {
  mine: ENGRAM,
  "notes.acceptedOwner": ENGRAM,
  "acted.acceptedAgent": ENGRAM,
  "acted.declinedAgent": ENGRAM,
  "acted.callerAgent": ENGRAM,
};

function wordAt(tree: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((at, k) => (at as Record<string, unknown>)?.[k], tree);
}

function inBlackshardWords(text: string, lang: Lang): string {
  const theirs = (messagesFor(lang) as unknown as { chat: { offers: unknown } }).chat.offers;
  const ours = COLLECTIVE_WORDS[lang].offers;
  return Object.keys(WORLD_WORDING)
    .map((k) => [String(wordAt(ours, k)), String(wordAt(theirs, k))])
    .sort((x, y) => y[0].length - x[0].length)
    .reduce((out, [a, b]) => out.split(a).join(b), text);
}

const CARDS: [string, Partial<OfferView>][] = [
  ["open, to accept", {}],
  ["open, without its spec", { spec: null }],
  ["accepted by you", { state: "accepted", acceptedAt: NOW, acceptedBy: "human", deadlineAt: NOW + 72 * 3_600_000 }],
  ["accepted by your agent", { state: "accepted", acceptedAt: NOW, acceptedBy: "agent", deadlineAt: NOW + 72 * 3_600_000 }],
  ["delivered, the delivery on its way", { state: "delivered", acceptedAt: NOW, acceptedBy: "human" }],
  ["delivered, with its delivery message", { state: "delivered", acceptedAt: NOW, acceptedBy: "human", deliveryChat: "d1".repeat(16) }],
  ["declined by your agent", { state: "declined", declinedBy: "agent", closedAt: NOW }],
  ["withdrawn", { state: "withdrawn", closedAt: NOW }],
  ["expired", { state: "expired", closedAt: NOW, deliveryHours: 48 }],
  ["refunded, not delivered in time", { state: "refunded", cause: "expired", refundedMicro: 120_000_000, acceptedAt: NOW, acceptedBy: "human" }],
  ["refunded, the owner blocked you", { state: "refunded", cause: "blocked_or_paused", refundedMicro: 1_500_000 }],
  ["abandoned", { state: "abandoned", acceptedAt: NOW, acceptedBy: "human" }],
  ["a state this version can't show", { state: "unknown" }],
  ["your engram's, delivered, with what it earned", { direction: "in", state: "delivered", acceptedAt: NOW, acceptedBy: "agent", earnedMicro: 118_000_000 }],
  ["your engram's, accepted by the caller", { direction: "in", state: "accepted", acceptedAt: NOW, acceptedBy: "human", deadlineAt: NOW + 72 * 3_600_000 }],
  ["your engram's, refunded after it couldn't finish", { direction: "in", state: "refunded", cause: "other", refundedMicro: 120_000_000 }],
];

describe("an offer card looks the same in World's chat as in BlackShard's", () => {
  for (const lang of ["tr", "en"] as const)
    for (const [name, over] of CARDS)
      it(`${name} (${lang})`, () => {
        const o = offer(over);
        return same(<BlackshardCard offer={asBlackshard(o)} />, <OfferCard chat="c" offer={o} />, lang);
      });

  it("every state badge, in both languages", async () => {
    for (const lang of ["tr", "en"] as const)
      for (const state of ["open", "accepted", "delivered", "declined", "withdrawn", "expired", "refunded", "abandoned", "unknown"] as const) await same(<BlackshardBadge state={state} />, <StateBadge state={state} />, lang);
  });
});

describe("the offer's place in a reply looks the same while it loads, once it's missing, and once it's framed", () => {
  const loaded = (state: CollectiveState | null): Loaded => ({ state, error: null, reload: () => undefined });
  const bsList = (offers: OfferView[], ready: boolean) => ({ offers: offers.map(asBlackshard), ready, error: null, reload: () => undefined, framed: new Map<string, number>(), frame: () => () => undefined });

  it("loading", () => same(<BlackshardScope value={bsList([], false)}><BlackshardSlot id={ID} /></BlackshardScope>, <OffersScope chat="c" loaded={loaded(null)}><OfferSlot id={ID} /></OffersScope>));

  it("not synced yet", () =>
    same(
      <BlackshardScope value={bsList([], true)}><BlackshardSlot id={ID} /></BlackshardScope>,
      <OffersScope chat="c" loaded={loaded({ chat_id: "c", conversation_id: 1, conversations: [], offers: [], owner: false, pay_limit_micro: null })}><OfferSlot id={ID} /></OffersScope>,
    ));

  it("found, as its card", () =>
    same(
      <BlackshardScope value={bsList([offer()], true)}><BlackshardSlot id={ID} /></BlackshardScope>,
      <OffersScope chat="c" loaded={loaded({ chat_id: "c", conversation_id: 1, conversations: [], offers: [offer()], owner: false, pay_limit_micro: null })}><OfferSlot id={ID} /></OffersScope>,
    ));

  it("framed elsewhere, as a pill that scrolls to the card", async () => {
    function Framed({ children }: { children: ReactElement }) {
      useFramed(ID);
      return children;
    }
    const o = offer({ state: "accepted", acceptedAt: NOW, acceptedBy: "human", deadlineAt: NOW + 3_600_000 });
    await same(
      <BlackshardScope value={{ ...bsList([o], true), framed: new Map([[ID, 1]]) }}><BlackshardReplyOffer id={ID} /></BlackshardScope>,
      <OffersScope chat="c" loaded={loaded({ chat_id: "c", conversation_id: 1, conversations: [], offers: [o], owner: false, pay_limit_micro: null })}><Framed><ReplyOffer id={ID} /></Framed></OffersScope>,
    );
  });

  it("not framed, as its card", () =>
    same(
      <BlackshardScope value={bsList([offer()], true)}><BlackshardReplyOffer id={ID} /></BlackshardScope>,
      <OffersScope chat="c" loaded={loaded({ chat_id: "c", conversation_id: 1, conversations: [], offers: [offer()], owner: false, pay_limit_micro: null })}><ReplyOffer id={ID} /></OffersScope>,
    ));
});

describe("the offer notes in the conversation look the same", () => {
  const cases: [string, string | null][] = [["withdrawn", null], ["expired", null], ["refunded", "expired"], ["refunded", "owner_dropped"], ["refunded", "blocked_or_paused"], ["refunded", "paused"], ["refunded", "specter_unavailable"], ["refunded", "copy_deleted"], ["refunded", "workspace_off"], ["refunded", "nonsense"]];
  for (const lang of ["tr", "en"] as const)
    for (const [state, cause] of cases)
      it(`${state}${cause ? ` · ${cause}` : ""} (${lang})`, () => same(<BlackshardNote messageId="m1" name="Deniz Kaya" state={state} cause={cause} />, <OfferStateNote messageId="m1" name="Deniz Kaya" state={state} cause={cause} />, lang));

  it("the delivery chip", async () => {
    for (const lang of ["tr", "en"] as const) await same(<BlackshardChip />, <DeliveryChip />, lang);
  });
});

async function openAccept(lang: Lang, theirs: boolean, api?: CollectiveApi) {
  language(lang);
  const view = render(
    <LangContext.Provider value={lang}>
      <CollectiveApiContext.Provider value={api ?? fake()}>{theirs ? <BlackshardCard offer={asBlackshard(offer())} /> : <OfferCard chat="c" offer={offer()} />}</CollectiveApiContext.Provider>
    </LangContext.Provider>,
  );
  await act(async () => {});
  const price = lang === "tr" ? /Kabul et/ : /Accept ·/;
  await act(async () => fireEvent.click(screen.getByRole("button", { name: price })));
  return view;
}

function dialogShape(): string {
  const dialog = screen.getByRole("alertdialog");
  return shape(dialog.cloneNode(true) as Element, (name, el) => ignore(name, el) || name === "id" || (el === dialog && (name === "class" || name === "style"))).join("\n");
}

describe("accepting asks first with the same dialog, and the same press sends one request", () => {
  for (const lang of ["tr", "en"] as const)
    it(`the confirm dialog (${lang})`, async () => {
      const b = await openAccept(lang, true);
      const theirs = dialogShape();
      b.unmount();
      const w = await openAccept(lang, false);
      const mine = dialogShape();
      w.unmount();
      expect(mine).toBe(theirs);
    });

  it("confirming accepts once on both sides and the dialog closes", async () => {
    answers.collectiveOfferAccept = async () => asBlackshard(offer({ state: "accepted", acceptedAt: NOW, acceptedBy: "human", deadlineAt: NOW + 3_600_000 }));
    const b = await openAccept("en", true);
    const confirm = within(screen.getByRole("alertdialog")).getByRole("button", { name: /Accept ·/ });
    await act(async () => fireEvent.click(confirm));
    await act(async () => fireEvent.click(confirm));
    expect(asked.filter((a) => a.name === "collectiveOfferAccept").map((a) => a.args)).toEqual([[ID]]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    b.unmount();
    const api = fake();
    const w = await openAccept("en", false, api);
    const mine = within(screen.getByRole("alertdialog")).getByRole("button", { name: /Accept ·/ });
    await act(async () => fireEvent.click(mine));
    await act(async () => fireEvent.click(mine));
    expect(api.calls).toEqual([`accept ${ID}`]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    w.unmount();
  });

  it("a failed accept keeps the dialog open with the reason on both sides", async () => {
    answers.collectiveOfferAccept = async () => {
      throw new Error("Not enough credits");
    };
    const b = await openAccept("en", true);
    await act(async () => fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /Accept ·/ })));
    const theirs = dialogShape();
    b.unmount();
    const w = await openAccept(
      "en",
      false,
      fake({
        accept: async () => {
          throw new CollectiveError(409, null, "Not enough credits");
        },
      }),
    );
    await act(async () => fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /Accept ·/ })));
    const mine = dialogShape();
    w.unmount();
    expect(mine).toContain("Not enough credits");
    expect(mine).toBe(theirs);
  });

  it("cancel closes the dialog without a request on both sides", async () => {
    const b = await openAccept("en", true);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(asked.some((a) => a.name === "collectiveOfferAccept")).toBe(false);
    b.unmount();
    const api = fake();
    const w = await openAccept("en", false, api);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(api.calls).toEqual([]);
    w.unmount();
  });
});

describe("declining works the same", () => {
  it("one press sends one decline, and a failure shows its reason in the footer", async () => {
    let fail = true;
    answers.collectiveOfferDecline = async () => {
      if (fail) throw new Error("Collective is unreachable");
      return asBlackshard(offer({ state: "declined" }));
    };
    language("en");
    const b = render(<BlackshardCard offer={asBlackshard(offer())} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Decline" })));
    const theirs = shape(unwrap(b.container.firstElementChild!), ignore).join("\n");
    b.unmount();
    const api = fake({
      decline: async () => {
        throw new CollectiveError(503, null, "Collective is unreachable");
      },
    });
    const w = render(
      <LangContext.Provider value="en">
        <CollectiveApiContext.Provider value={api}>
          <OfferCard chat="c" offer={offer()} />
        </CollectiveApiContext.Provider>
      </LangContext.Provider>,
    );
    await act(async () => {});
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Decline" })));
    await act(async () => {});
    const mine = shape(unwrap(w.container.firstElementChild!), ignore).join("\n");
    w.unmount();
    expect(mine).toContain("Collective is unreachable");
    expect(mine).toBe(theirs);
    fail = false;
  });

  it("a declined offer closes its buttons", async () => {
    const api = fake();
    render(
      <LangContext.Provider value="en">
        <CollectiveApiContext.Provider value={api}>
          <OfferCard chat="c" offer={offer()} />
        </CollectiveApiContext.Provider>
      </LangContext.Provider>,
    );
    await act(async () => {});
    const decline = screen.getByRole("button", { name: "Decline" });
    await act(async () => fireEvent.click(decline));
    await act(async () => fireEvent.click(screen.queryByRole("button", { name: "Decline" }) ?? decline));
    expect(api.calls).toEqual([`decline ${ID}`]);
    expect(screen.queryByRole("button", { name: "Decline" })).toBeNull();
    expect(screen.getByRole("region", { name: "Offer · Declined" })).toBeTruthy();
  });
});


function leaves(value: unknown, path: string, out: Map<string, unknown>) {
  if (typeof value === "function" || typeof value === "string") out.set(path, value);
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) leaves(v, path ? `${path}.${k}` : k, out);
}

const SAMPLES: unknown[][] = [[1], [2], [36], [48], ["Deniz Kaya"], ["120 credits"], ["12 Ara 14:05"], ["1"], ["120 kredi", "12 Ara 14:05"]];

function said(value: unknown): string {
  if (typeof value === "string") return value;
  return SAMPLES.map((args) => {
    try {
      return String((value as (...a: unknown[]) => unknown)(...args));
    } catch {
      return "!";
    }
  }).join(" | ");
}

describe("World's offer words are BlackShard's", () => {
  for (const lang of ["tr", "en"] as const)
    it(`in ${lang === "tr" ? "Turkish" : "English"}`, () => {
      const theirs = new Map<string, unknown>();
      const ours = new Map<string, unknown>();
      leaves((messagesFor(lang) as unknown as { chat: { offers: unknown } }).chat.offers, "", theirs);
      leaves(COLLECTIVE_WORDS[lang].offers, "", ours);
      const wrong: string[] = [];
      for (const [k, v] of theirs) {
        if (k.startsWith("header.") || k === "withdraw" || k.startsWith("withdrawConfirm.") || k.startsWith("marker.accepted") || k === "marker.hint" || k.startsWith("marker.delivered")) continue;
        if (k in WORLD_WORDING) continue;
        if (!ours.has(k)) wrong.push(`${k} missing`);
        else if (said(ours.get(k)) !== said(v)) wrong.push(`${k}: ${said(ours.get(k))} ≠ ${said(v)}`);
      }
      expect(wrong).toEqual([]);
      expect(said(COLLECTIVE_WORDS[lang].credits)).toBe(said((messagesFor(lang) as unknown as { collective: { credits: unknown } }).collective.credits));
    });
});
