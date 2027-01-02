import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatMessage, ChatToolBlock, OfferState, OfferView, TalkMessage, ToolApproval } from "@/lib/api";
import { formatCredits, formatDateTime } from "@/lib/format";
import { HOUR_MS, RULES } from "@/lib/rules.generated";
import { fire, inLanguages } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { ApprovalBar } from "@/components/chat/approval-bar";
import { ContactFrame } from "./contact-frame";
import { AcceptedMarker, DeliveredStamp, DeliveryChip, OfferCard, OfferHeaderLine, OfferSlot, OfferStateNote, OffersProvider, ReplyOffer, deadlineFor, latestLive, messageAnchor, offerAnchor, refundReason, scrollToAnchor } from "./offers";
import type { RefundReason } from "./offers";

const user = userEvent.setup({ delay: null });
const O = () => t.chat.offers;
const NOW = Date.now();
const ID = "f9".repeat(16);
const SPEC = "## Ne yapılacak\nÜç döngüyü vektörleştir.\n\n- Rapor\n- Düzeltme";
const STATES: OfferState[] = ["open", "accepted", "delivered", "declined", "withdrawn", "expired", "refunded", "abandoned", "unknown"];
const credits = (micro: number) => t.collective.credits(formatCredits(micro));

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

beforeEach(() => {
  setDeviceLanguage("tr");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the offer card", () => {
  test(
    "a caller sees an open offer with its spec, price, delivery time and validity, and can accept after confirming",
    inLanguages(async () => {
      const changed = vi.fn();
      onCommand("collective_offer_accept", (a: { offerId: string }) => offer({ id: a.offerId, state: "accepted" }));
      const view = render(<OfferCard offer={offer()} onChanged={changed} />);
      const card = screen.getByRole("region", { name: `${O().title} · ${O().states.open}` });
      expect(within(card).getByText("Deniz Kaya")).toBeInTheDocument();
      expect(within(card).getByRole("heading", { name: "Ne yapılacak" })).toBeInTheDocument();
      expect(within(card).getByText(credits(120_000_000))).toBeInTheDocument();
      expect(within(card).getByText(O().hours(36))).toBeInTheDocument();
      expect(within(card).getByText(formatDateTime(NOW + 6 * 86_400_000))).toBeInTheDocument();
      expect(within(card).getByText(O().notes.openCaller)).toBeInTheDocument();
      await user.click(within(card).getByRole("button", { name: O().accept(credits(120_000_000)) }));
      const dialog = await screen.findByRole("alertdialog");
      expect(within(dialog).getByText(O().confirm.rule)).toBeInTheDocument();
      expect(within(dialog).getByText(O().confirm.body("Deniz Kaya"))).toBeInTheDocument();
      expect(within(dialog).getByText(credits(120_000_000))).toBeInTheDocument();
      expect(within(dialog).getByText(O().confirm.deadlineHint(O().days((36 * RULES.offerDeadlineFactor) / 24)))).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: O().confirm.action(credits(120_000_000)) }));
      await waitFor(() => expect(commandCalls("collective_offer_accept").at(-1)?.args).toEqual({ offerId: ID }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
      expect(changed).toHaveBeenCalled();
      view.unmount();
    }),
  );

  test("a refused acceptance keeps the dialog open and says why; cancelling closes it without accepting", async () => {
    onCommand("collective_offer_accept", () => Promise.reject({ code: "validation", message: "Bakiye yetmiyor." }));
    render(<OfferCard offer={offer()} />);
    await user.click(screen.getByRole("button", { name: O().accept(credits(120_000_000)) }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: O().confirm.action(credits(120_000_000)) }));
    expect(await within(dialog).findByText("Bakiye yetmiyor.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: t.common.cancel }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(commandCalls("collective_offer_accept")).toHaveLength(1);
  });

  test("an acceptance only gift credit could pay says so in one line and offers to buy credits", async () => {
    const GIFT = "Hediye kredi ücretli cevaplara harcanamaz; kredi satın alabilirsin.";
    onCommand("collective_offer_accept", () => Promise.reject({ code: "gift_only", message: GIFT }));
    onCommand("collective_packages", () => ({ packages: [], checkout: "simulated", customAmounts: false }));
    render(<OfferCard offer={offer()} />);
    await user.click(screen.getByRole("button", { name: O().accept(credits(120_000_000)) }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: O().confirm.action(credits(120_000_000)) }));
    expect(await within(dialog).findByText(GIFT)).toBeInTheDocument();
    expect(dialog.querySelectorAll("[data-gift-only]")).toHaveLength(1);
    await user.click(within(dialog).getByRole("button", { name: t.collective.buy.title }));
    expect(await screen.findByRole("dialog", { name: t.collective.buy.title })).toBeInTheDocument();
    expect(commandCalls("collective_offer_accept")).toHaveLength(1);
  });

  test("the confirmed deadline is twice the delivery time from now", () => {
    expect(deadlineFor(10, 0)).toBe(10 * RULES.offerDeadlineFactor * HOUR_MS);
  });

  test("declining an open offer calls the backend, and a failure is shown on the card", async () => {
    const changed = vi.fn();
    onCommand("collective_offer_decline", () => offer({ state: "declined" }));
    const view = render(<OfferCard offer={offer()} onChanged={changed} />);
    await user.click(screen.getByRole("button", { name: O().decline }));
    await waitFor(() => expect(commandCalls("collective_offer_decline").at(-1)?.args).toEqual({ offerId: ID }));
    expect(changed).toHaveBeenCalled();
    view.unmount();
    onCommand("collective_offer_decline", () => Promise.reject({ code: "validation", message: "Bu teklif artık açık değil." }));
    render(<OfferCard offer={offer()} />);
    await user.click(screen.getByRole("button", { name: O().decline }));
    expect(await screen.findByText("Bu teklif artık açık değil.")).toBeInTheDocument();
  });

  test(
    "the owner sees their clone's open offer read-only and can withdraw it after confirming",
    inLanguages(async () => {
      onCommand("collective_offer_withdraw", () => offer({ direction: "in", state: "withdrawn" }));
      const view = render(<OfferCard offer={offer({ direction: "in", peerName: "Ayşe Demir" })} />);
      expect(screen.getByText(O().mine)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: O().accept(credits(120_000_000)) })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: O().decline })).not.toBeInTheDocument();
      expect(screen.getByText(O().notes.openOwner)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: O().withdraw }));
      const dialog = await screen.findByRole("alertdialog");
      expect(within(dialog).getByText(O().withdrawConfirm.body)).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: O().withdrawConfirm.action }));
      await waitFor(() => expect(commandCalls("collective_offer_withdraw").at(-1)?.args).toEqual({ offerId: ID }));
      view.unmount();
    }),
  );

  test("a failed withdrawal keeps the dialog open with the reason", async () => {
    onCommand("collective_offer_withdraw", () => Promise.reject({ code: "validation", message: "Kabul edilmiş." }));
    render(<OfferCard offer={offer({ direction: "in" })} />);
    await user.click(screen.getByRole("button", { name: O().withdraw }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: O().withdrawConfirm.action }));
    expect(await within(dialog).findByText("Kabul edilmiş.")).toBeInTheDocument();
  });

  test(
    "every state reads with its badge and note on both sides",
    inLanguages(() => {
      for (const direction of ["in", "out"] as const) {
        for (const state of STATES) {
          const view = render(<OfferCard offer={offer({ direction, state, acceptedAt: state === "open" ? null : NOW - HOUR_MS, deadlineAt: NOW + HOUR_MS, closedAt: NOW, refundedMicro: state === "refunded" ? 120_000_000 : null, earnedMicro: state === "delivered" ? 96_000_000 : null })} />);
          const card = screen.getByRole("region", { name: `${O().title} · ${O().states[state]}` });
          const N = O().notes;
          const expected = {
            open: direction === "in" ? N.openOwner : N.openCaller,
            accepted: direction === "in" ? N.acceptedOwner : N.acceptedCaller,
            delivered: direction === "in" ? N.deliveredOwner : N.deliveredCaller,
            declined: N.declined,
            withdrawn: N.withdrawn,
            expired: N.expired,
            refunded: N.refunded[direction === "in" ? "owner" : "caller"].other,
            abandoned: direction === "in" ? N.abandonedOwner : N.abandonedCaller,
            unknown: N.unknown,
          }[state];
          expect(within(card).getByText(expected)).toBeInTheDocument();
          view.unmount();
        }
      }
    }),
  );

  test("an accepted offer shows its deadline and who accepted it", () => {
    const deadline = NOW + 72 * HOUR_MS;
    const view = render(<OfferCard offer={offer({ state: "accepted", acceptedAt: NOW, deadlineAt: deadline, acceptedBy: "agent" })} />);
    expect(screen.getByText(formatDateTime(deadline))).toBeInTheDocument();
    expect(screen.getByText(O().acted.acceptedAgent)).toBeInTheDocument();
    view.unmount();
    const human = render(<OfferCard offer={offer({ state: "accepted", acceptedAt: NOW, deadlineAt: deadline, acceptedBy: "human" })} />);
    expect(screen.getByText(O().acted.acceptedHuman)).toBeInTheDocument();
    human.unmount();
    render(<OfferCard offer={offer({ direction: "in", state: "accepted", acceptedAt: NOW, deadlineAt: deadline, acceptedBy: "agent" })} />);
    expect(screen.getByText(O().acted.callerAgent)).toBeInTheDocument();
  });

  test("a declined offer says who declined it, and an owner sees when the caller accepted", () => {
    const view = render(<OfferCard offer={offer({ state: "declined", declinedBy: "agent", closedAt: NOW })} />);
    expect(screen.getByText(O().acted.declinedAgent)).toBeInTheDocument();
    expect(screen.getByText(O().closed)).toBeInTheDocument();
    view.unmount();
    const mine = render(<OfferCard offer={offer({ state: "declined", declinedBy: "human" })} />);
    expect(screen.getByText(O().acted.declinedHuman)).toBeInTheDocument();
    mine.unmount();
    render(<OfferCard offer={offer({ direction: "in", state: "delivered", acceptedAt: NOW, acceptedBy: "human", earnedMicro: 96_000_000 })} />);
    expect(screen.getByText(O().acted.callerHuman)).toBeInTheDocument();
    expect(screen.getByText(O().earned)).toBeInTheDocument();
    expect(screen.getByText(credits(96_000_000))).toBeInTheDocument();
  });

  test(
    "a refund is told by what really caused it, on the card and in the marker, never all as a missed deadline",
    inLanguages(() => {
      const N = O().notes.refunded;
      const M = O().marker.refunded;
      const causes: [string | null, RefundReason][] = [
        ["expired", "expired"],
        ["owner_dropped", "owner_dropped"],
        ["blocked", "blocked"],
        ["blocked_or_paused", "blocked"],
        ["paused", "paused"],
        ["specter_unavailable", "specter_unavailable"],
        ["copy_deleted", "copy_deleted"],
        ["workspace_off", "workspace_off"],
        ["moon_phase", "other"],
        [null, "other"],
      ];
      for (const [cause, reason] of causes) {
        expect(refundReason(cause)).toBe(reason);
        for (const direction of ["in", "out"] as const) {
          const view = render(<OfferCard offer={offer({ direction, state: "refunded", cause, refundedMicro: 120_000_000, acceptedAt: NOW - HOUR_MS })} />);
          expect(screen.getByText(N[direction === "in" ? "owner" : "caller"][reason])).toBeInTheDocument();
          view.unmount();
        }
        const note = render(
          <ul>
            <OfferStateNote messageId="m" name="Deniz" state="refunded" cause={cause} />
          </ul>,
        );
        expect(screen.getByText(M[reason]("Deniz"))).toBeInTheDocument();
        note.unmount();
      }
      const reasons: RefundReason[] = ["expired", "owner_dropped", "blocked", "paused", "specter_unavailable", "copy_deleted", "workspace_off", "other"];
      for (const who of ["owner", "caller"] as const) {
        expect(new Set(reasons.map((r) => N[who][r])).size).toBe(reasons.length);
      }
      expect(new Set(reasons.map((r) => M[r]("Deniz"))).size).toBe(reasons.length);
      expect(reasons.filter((r) => r !== "expired").every((r) => N.caller[r] !== N.caller.expired && M[r]("Deniz") !== M.expired("Deniz"))).toBe(true);
    }),
  );

  test("a refund shows its amount to both sides", () => {
    const view = render(<OfferCard offer={offer({ state: "refunded", refundedMicro: 120_000_000 })} />);
    expect(screen.getByText(O().refundedToYou)).toBeInTheDocument();
    view.unmount();
    render(<OfferCard offer={offer({ direction: "in", state: "refunded", refundedMicro: 120_000_000 })} />);
    expect(screen.getByText(O().refunded)).toBeInTheDocument();
  });

  test("a delivered offer links to the delivery message, or says it is on its way", async () => {
    const target = document.createElement("li");
    target.id = messageAnchor("dm".repeat(16));
    const scrolled = vi.fn();
    target.scrollIntoView = scrolled;
    document.body.append(target);
    const view = render(<OfferCard offer={offer({ state: "delivered", deliveryChat: "dm".repeat(16) })} />);
    await user.click(screen.getByRole("button", { name: O().deliveredLink }));
    expect(scrolled).toHaveBeenCalled();
    expect(document.activeElement).toBe(target);
    view.unmount();
    target.remove();
    render(<OfferCard offer={offer({ state: "delivered", deliveryChat: null })} />);
    expect(screen.getByText(O().deliveredWaiting)).toBeInTheDocument();
    scrollToAnchor("nowhere");
  });

  test("a missing spec says so, and a long spec folds and opens", async () => {
    const view = render(<OfferCard offer={offer({ spec: null })} />);
    expect(screen.getByText(O().noSpec)).toBeInTheDocument();
    view.unmount();
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(224);
    render(<OfferCard offer={offer({ spec: Array.from({ length: 40 }, (_, i) => `- Madde ${i}`).join("\n") })} />);
    const more = await screen.findByRole("button", { name: O().showAll });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await user.click(more);
    expect(screen.getByRole("button", { name: O().showLess })).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("button", { name: O().showLess }));
    expect(screen.getByRole("button", { name: O().showAll })).toBeInTheDocument();
  });
});

describe("offers in a conversation", () => {
  test("a slot loads the session's offers, waits, says when one hasn't synced and reloads on changes", async () => {
    let list: OfferView[] = [];
    onCommand("collective_offers", () => list);
    render(
      <OffersProvider sessionId={"s1".repeat(16)}>
        <OfferSlot id={ID} />
      </OffersProvider>,
    );
    expect(screen.getByText(O().loading)).toBeInTheDocument();
    expect(await screen.findByText(O().missing)).toBeInTheDocument();
    list = [offer()];
    await fire("collective://threads", null);
    expect(await screen.findByRole("region", { name: `${O().title} · ${O().states.open}` })).toBeInTheDocument();
    expect(commandCalls("collective_offers").at(-1)?.args).toEqual({ sessionId: "s1".repeat(16) });
  });

  test("a slot outside a conversation and a failed load show the waiting note", async () => {
    const view = render(<OfferSlot id={ID} />);
    expect(screen.getByText(O().loading)).toBeInTheDocument();
    view.unmount();
    onCommand("collective_offers", () => Promise.reject({ code: "io", message: "x" }));
    render(
      <OffersProvider sessionId={"s2".repeat(16)}>
        <OfferSlot id={ID} />
      </OffersProvider>,
    );
    expect(await screen.findByText(O().missing)).toBeInTheDocument();
  });

  test(
    "the Outgoing header shows a live offer and takes you to its card",
    inLanguages(async () => {
      const card = document.createElement("section");
      card.id = offerAnchor(ID);
      const scrolled = vi.fn();
      card.scrollIntoView = scrolled;
      document.body.append(card);
      const open = render(<OfferHeaderLine offers={[offer({ state: "declined", id: "d".repeat(32) }), offer()]} />);
      expect(screen.getByText(O().header.open(credits(120_000_000), formatDateTime(NOW + 6 * 86_400_000)))).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(O().header.show) }));
      expect(scrolled).toHaveBeenCalled();
      open.unmount();
      const deadline = NOW + 72 * HOUR_MS;
      const accepted = render(<OfferHeaderLine offers={[offer({ state: "accepted", deadlineAt: deadline })]} />);
      expect(screen.getByText(O().header.accepted(formatDateTime(deadline)))).toBeInTheDocument();
      accepted.unmount();
      const none = render(<OfferHeaderLine offers={[offer({ state: "delivered" }), offer({ direction: "in", id: "e".repeat(32) })]} />);
      expect(none.container).toBeEmptyDOMElement();
      none.unmount();
      card.remove();
    }),
  );

  test("the latest live offer wins", () => {
    const older = offer({ id: "a".repeat(32), createdAt: 1 });
    const newer = offer({ id: "b".repeat(32), createdAt: 2 });
    expect(latestLive([older, newer])?.id).toBe("b".repeat(32));
    expect(latestLive([older, newer], "in")).toBeNull();
  });

  test(
    "markers read for the accepted turn, state notes, deliveries and earnings",
    inLanguages(async () => {
      const M = O().marker;
      const card = document.createElement("section");
      card.id = offerAnchor(ID);
      const scrolled = vi.fn();
      card.scrollIntoView = scrolled;
      document.body.append(card);
      const view = render(
        <ul>
          <AcceptedMarker messageId="m1" name="Ayşe" offerId={ID} />
          <OfferStateNote messageId="m2" name="Deniz" state="withdrawn" />
          <OfferStateNote messageId="m3" name="Deniz" state="expired" />
          <OfferStateNote messageId="m4" name="Deniz" state="refunded" cause="expired" />
          <li>
            <DeliveryChip />
            <DeliveredStamp offerId={ID} earnedCredits={96} />
            <DeliveredStamp offerId={ID} earnedCredits={null} />
          </li>
        </ul>,
      );
      expect(screen.getByText(M.hint)).toBeInTheDocument();
      expect(screen.getByText(M.withdrawn("Deniz"))).toBeInTheDocument();
      expect(screen.getByText(M.expired("Deniz"))).toBeInTheDocument();
      expect(screen.getByText(M.refunded.expired("Deniz"))).toBeInTheDocument();
      expect(screen.getByText(M.delivery)).toBeInTheDocument();
      expect(screen.getByText(M.deliveredPlain)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: M.accepted("Ayşe") }));
      await user.click(screen.getByRole("button", { name: M.delivered(credits(96_000_000)) }));
      expect(scrolled).toHaveBeenCalledTimes(2);
      view.unmount();
      card.remove();
    }),
  );
});

describe("the A2A frame", () => {
  test("an offer that came on this message shows in the frame and the user can decline it", async () => {
    const conversation = "c2".repeat(16);
    const message = "t3".repeat(16);
    const tracked: TalkMessage = { id: message, direction: "out", peer: "00".repeat(16), conversation, sessionId: "ct".repeat(16), chatMessage: null, specters: ["expert"], priceMicro: 2_000_000, heldMicro: 3_000_000, chargedMicro: 2_000_000, state: "answered", reason: null, createdAt: NOW - 2 * HOUR_MS, updatedAt: NOW, rating: 4, ratingState: "sent", ratingBy: "agent", ratingUntil: null };
    const replies: ChatMessage[] = [
      { id: "cr".repeat(16), sessionId: "ct".repeat(16), seq: 3, role: "user", content: { text: "Bunu teklifle yapalım.", attachments: [], origin: { kind: "collective_reply", peer: "00".repeat(16), name: "Deniz Kaya", conversation, message, offer: { offer_id: ID, state: "open", spec: SPEC, price_credits: 120, delivery_hours: 36, valid_until: "", deadline: null }, delivers: ID } }, status: "done", error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: NOW - HOUR_MS, updatedAt: NOW },
      { id: "cn".repeat(16), sessionId: "ct".repeat(16), seq: 4, role: "user", content: { text: "", attachments: [], origin: { kind: "collective_offer", peer: "00".repeat(16), name: "Deniz Kaya", conversation, offer: ID, state: "expired" } }, status: "done", error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: NOW, updatedAt: NOW },
    ];
    onCommands({
      collective_agent_conversations: [{ thread: { direction: "out", peer: "00".repeat(16), conversation, kind: "a2a", sessionId: "ct".repeat(16), specters: ["expert"], createdAt: NOW }, person: { peer: "00".repeat(16), name: "Deniz Kaya", photo: null, saved: true, blocked: false, updatedAt: NOW }, messages: [tracked] }],
      collective_offers: [offer({ conversation, sessionId: "ct".repeat(16) })],
      collective_offer_decline: () => offer({ conversation, state: "declined", declinedBy: "human" }),
      chat_messages: replies,
      collective_rate: tracked,
    });
    const block: ChatToolBlock = { type: "tool", id: "k1", name: "engram_contact", input: { to: "00".repeat(16), specters: ["expert"], message: "Bir iş var." }, status: "done", result: JSON.stringify({ message_id: message, conversation }) };
    render(
      <OffersProvider sessionId={"ct".repeat(16)}>
        <ContactFrame block={block} sessionId={"ct".repeat(16)} />
      </OffersProvider>,
    );
    const card = await screen.findByRole("region", { name: `${O().title} · ${O().states.open}` });
    await user.click(within(card).getByRole("button", { name: O().decline }));
    await waitFor(() => expect(commandCalls("collective_offer_decline").at(-1)?.args).toEqual({ offerId: ID }));
    await user.click(screen.getByRole("button", { name: new RegExp(t.chat.talk.contact.with("Deniz Kaya")) }));
    expect(await screen.findByText(O().marker.expired("Deniz Kaya"))).toBeInTheDocument();
    expect(screen.getByText(O().marker.delivery)).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByRole("region", { name: `${O().title} · ${O().states.open}` })).toBeInTheDocument();
  });

  test("an offer made after a later message doesn't show on an earlier frame", async () => {
    const conversation = "c3".repeat(16);
    const first: TalkMessage = { id: "a1".repeat(16), direction: "out", peer: "00".repeat(16), conversation, sessionId: "cu".repeat(16), chatMessage: null, specters: ["expert"], priceMicro: 0, heldMicro: 0, chargedMicro: 0, state: "answered", reason: null, createdAt: NOW - 3 * HOUR_MS, updatedAt: NOW, rating: null, ratingState: null, ratingBy: null, ratingUntil: null };
    const second: TalkMessage = { ...first, id: "a2".repeat(16), createdAt: NOW - 2 * HOUR_MS };
    onCommands({
      collective_agent_conversations: [{ thread: { direction: "out", peer: "00".repeat(16), conversation, kind: "a2a", sessionId: "cu".repeat(16), specters: ["expert"], createdAt: NOW }, person: null, messages: [first, second] }],
      collective_offers: [offer({ conversation })],
    });
    const block: ChatToolBlock = { type: "tool", id: "k2", name: "engram_contact", input: { to: "00".repeat(16), specters: ["expert"], message: "İlk." }, status: "done", result: JSON.stringify({ message_id: first.id, conversation }) };
    render(
      <OffersProvider sessionId={"cu".repeat(16)}>
        <ContactFrame block={block} sessionId={"cu".repeat(16)} />
      </OffersProvider>,
    );
    await waitFor(() => expect(commandCalls("collective_offers").length).toBeGreaterThan(0));
    await act(async () => undefined);
    expect(screen.queryByRole("region", { name: `${O().title} · ${O().states.open}` })).not.toBeInTheDocument();
  });
});

describe("on a phone", () => {
  test("every offer control is a full touch target and the long ones don't get cut", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(224);
    render(
      <>
        <OfferHeaderLine offers={[offer()]} />
        <OfferCard offer={offer({ spec: Array.from({ length: 40 }, (_, i) => `- Madde ${i}`).join("\n") })} />
        <AcceptedMarker messageId="m1" name="Deniz" offerId={ID} />
      </>,
    );
    const header = screen.getByRole("button", { name: new RegExp(O().header.open(credits(120_000_000), "").split(" · ")[0]) });
    expect(header).toHaveClass("max-md:min-h-11");
    expect(header.querySelector(".max-md\\:line-clamp-2")).not.toBeNull();
    expect(await screen.findByRole("button", { name: O().showAll })).toHaveClass("max-md:min-h-11");
    expect(screen.getByRole("button", { name: O().marker.accepted("Deniz") })).toHaveClass("max-md:min-h-11");
    const accept = screen.getByRole("button", { name: O().accept(credits(120_000_000)) });
    expect(accept.closest("footer")).toHaveClass("max-md:flex-col-reverse", "max-md:items-stretch");
  });
});

describe("an offer under an A2A reply", () => {
  const conversation = "c4".repeat(16);
  const sent: TalkMessage = { id: "a1".repeat(16), direction: "out", peer: "00".repeat(16), conversation, sessionId: "cv".repeat(16), chatMessage: null, specters: ["expert"], priceMicro: 0, heldMicro: 0, chargedMicro: 0, state: "answered", reason: null, createdAt: NOW - 3 * HOUR_MS, updatedAt: NOW, rating: null, ratingState: null, ratingBy: null, ratingUntil: null };
  const scene = (messages: TalkMessage[]) => {
    onCommands({
      collective_agent_conversations: [{ thread: { direction: "out", peer: "00".repeat(16), conversation, kind: "a2a", sessionId: "cv".repeat(16), specters: ["expert"], createdAt: NOW }, person: null, messages }],
      collective_offers: [offer({ conversation })],
    });
    const block: ChatToolBlock = { type: "tool", id: "k3", name: "engram_contact", input: { to: "00".repeat(16), specters: ["expert"], message: "İş." }, status: "done", result: JSON.stringify({ message_id: sent.id, conversation }) };
    render(
      <OffersProvider sessionId={"cv".repeat(16)}>
        <ContactFrame block={block} sessionId={"cv".repeat(16)} />
        <ReplyOffer id={ID} />
      </OffersProvider>,
    );
  };

  test("when the frame shows the card, the reply links to it instead of repeating it", async () => {
    scene([sent]);
    const link = await screen.findByRole("button", { name: `${O().title} · ${O().states.open}` });
    expect(screen.getAllByRole("region", { name: `${O().title} · ${O().states.open}` })).toHaveLength(1);
    await user.click(link);
    expect(document.activeElement?.id).toBe(offerAnchor(ID));
  });

  test("when the frame doesn't show the card, the reply shows it in full", async () => {
    scene([sent, { ...sent, id: "a2".repeat(16), createdAt: NOW - 2 * HOUR_MS }]);
    expect(await screen.findByRole("region", { name: `${O().title} · ${O().states.open}` })).toBeInTheDocument();
    expect(screen.getAllByRole("region", { name: `${O().title} · ${O().states.open}` })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: `${O().title} · ${O().states.open}` })).not.toBeInTheDocument();
  });
});

describe("paying approvals", () => {
  const base: ToolApproval = { id: "ap".repeat(16), sessionId: "ct".repeat(16), scope: "pay", tool: "engram_contact", detail: "Deniz Kaya adlı kişinin Specter'larına yazmak: cevap başına 2 kredi", cwd: null, agent: null, suggestion: "2000000", createdAt: NOW, status: "pending" };

  test(
    "Always says it raises the pay-without-asking limit to that payment",
    inLanguages(async () => {
      const decide = vi.fn(async () => undefined);
      const view = render(<ApprovalBar approval={base} waiting={1} name="Elif" onDecide={decide} />);
      const L = t.chat.approvals;
      expect(screen.getByText(L.payAlwaysHint(formatCredits(2_000_000)))).toBeInTheDocument();
      const always = screen.getByText(L.payAlways(formatCredits(2_000_000)));
      expect(always).not.toHaveClass("truncate");
      expect(always).not.toHaveClass("md:truncate");
      expect(always.closest("button")).toHaveClass("whitespace-normal", "max-md:basis-full");
      expect(always.closest("button")).not.toHaveClass("truncate");
      await user.click(screen.getByRole("button", { name: new RegExp(L.payAlways(formatCredits(2_000_000))) }));
      expect(decide).toHaveBeenCalledWith(base.id, "always", "2000000");
      expect(screen.queryByRole("button", { name: new RegExp(L.session) })).not.toBeInTheDocument();
      view.unmount();
      const accept = render(<ApprovalBar approval={{ ...base, tool: "engram_offer_accept", detail: "Teklif" }} waiting={1} name="Elif" onDecide={decide} />);
      expect(screen.getByText(L.payOfferTitle("Elif"))).toBeInTheDocument();
      expect(screen.getByText(L.payOfferNote("Teklif"))).toBeInTheDocument();
      accept.unmount();
      render(<ApprovalBar approval={{ ...base, suggestion: "paid" }} waiting={1} name="Elif" onDecide={decide} />);
      expect(screen.queryByRole("button", { name: new RegExp(L.payAlways("")) })).not.toBeInTheDocument();
    }),
  );
});
