import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatToolBlock, TalkMessage, TalkState } from "@/lib/api";
import { commandCalls, onCommands } from "@/test/ipc";
import { BlockButton, DeliveryNote } from "@/pages/chat/talk/talk-parts";
import { CreditsPanel } from "@/pages/collective/credits-panel";
import { CollectiveStates } from "@/pages/collective/collective-states";
import { formatDateTime } from "@/lib/format";
import type { OfferView } from "@/lib/api";
import { OfferCard } from "./offers";
import { ReplyNotice } from "./reply-notice";
import type { ChatSession, RoomView } from "@/lib/api";
import { LoadNotice } from "@/components/ui/load-error";
import { RoomPeople, useInRoom, useRoom } from "@/pages/chat/room/room-view";
import { ContactFrame } from "./contact-frame";
import { RoomFrame } from "./room-frame";

const PEER = "00".repeat(16);
const SESSION = "st".repeat(16);
const CONVERSATION = "c9".repeat(16);
const MESSAGE = "m9".repeat(16);
const NOW = Date.now();

function tracked(over: Partial<TalkMessage> = {}): TalkMessage {
  return { id: MESSAGE, direction: "out", peer: PEER, conversation: CONVERSATION, sessionId: SESSION, chatMessage: null, specters: ["expert"], priceMicro: 2_000_000, heldMicro: 2_000_000, chargedMicro: null, state: "queued", reason: null, createdAt: NOW, updatedAt: NOW, rating: null, ratingState: null, ratingBy: null, ratingUntil: null, ...over };
}

const conversations = () => [{ thread: { direction: "out", peer: PEER, conversation: CONVERSATION, kind: "a2a", sessionId: SESSION, specters: ["expert"], createdAt: NOW }, person: { peer: PEER, name: "Deniz Kaya", photo: null, saved: true, blocked: false, updatedAt: NOW }, messages: [tracked()] }];

const contact: ChatToolBlock = { type: "tool", id: "k1", name: "engram_contact", input: { to: PEER, specters: ["expert"], message: "Bir iş var." }, status: "done", result: JSON.stringify({ message_id: MESSAGE, conversation: CONVERSATION }) };

type CreditsState = Parameters<typeof CreditsPanel>[0]["state"];

function creditsState(items: unknown[] | null, over: Record<string, unknown> = {}): CreditsState {
  const balance = { balanceMicro: 5_000_000, reservedMicro: 0, availableMicro: 5_000_000, copies: 2, bytes: 0, indexBytes: 0, purchasedMicro: 5_000_000, withdrawableMicro: 0, blockedMicro: 0, nextReleaseAt: null, nextReleaseMicro: 0 };
  return {
    status: { configured: true, started: false, running: false, lastSyncAt: NOW, bytes: 0, note: null, lastError: null, creditKey: "BSC-7K2M-Q9XD-4HTR-WB6N-3PZA-8FJC", passwordWaiting: false, waitingKey: null, engineLimit: null },
    checkout: "hosted",
    internal: false,
    progress: null,
    error: null,
    credits: items === null ? null : { balance, ledger: { items, nextOffset: null, total: items.length, pageSize: 50 } },
    prices: { storageMonthMicroPerGb: 1_000_000, serverShareMonthMicro: 30_000_000, trafficMicroPerGb: 4_000_000, reservationMicroPerGb: 3_000_000, indexMonthMicroPerGb: 4_000_000, indexReservationMicroPerGb: 12_000_000, indexDiskPpm: 1_400_000 },
    page: 1,
    setPage: () => undefined,
    pageCount: 1,
    paging: false,
    ledgerPage: 1,
    refresh: async () => undefined,
    ...over,
  } as unknown as CreditsState;
}

const payouts = (items: unknown[]) => ({ provider: "simulated", account: "ready", onboardingUrl: null, rateMicroUsd: 70_000, items, total: items.length, nextOffset: null, pageSize: 20 });

const refused = (text: string) => () => {
  throw new Error(text);
};

beforeEach(() => setDeviceLanguage("en"));

describe("every Collective state says what happened and what to do", () => {
  for (const lang of ["tr", "en"] as const) {
    test(`each delivery state carries its own explanation in ${lang}, and a failed send is a warning`, () => {
      setDeviceLanguage(lang);
      const H = t.chat.talk.statusHint;
      const cases: [Partial<TalkMessage>, string][] = [
        ...(["sending", "queued", "processing", "answered", "dropped", "cancelled"] as TalkState[]).map((state): [Partial<TalkMessage>, string] => [{ state }, H[state]]),
        [{ state: "cancelled", reason: "price_changed" }, H.priceChanged],
        [{ state: "cancelled", reason: "balance" }, H.balance],
        [{ state: "answered", reason: "silent" }, H.silent],
        [{ state: "queued", reason: "away" }, H.away],
      ];
      const hints = new Set(cases.map(([, hint]) => hint));
      expect(hints.size).toBe(cases.length);
      for (const [over, hint] of cases) {
        const { container, unmount } = render(<DeliveryNote message={tracked(over)} onCancel={() => undefined} />);
        expect(container.textContent, JSON.stringify(over)).toContain(hint);
        if (over.reason === "balance" || over.reason === "price_changed" || over.reason === "away" || over.state === "dropped") expect(container.firstElementChild!.className).toContain("text-warning");
        if (over.reason === "away") expect(container.querySelector(".animate-spin"), "someone who can't answer isn't writing a reply").toBeNull();
        unmount();
      }
    });
  }

  for (const lang of ["tr", "en"] as const) {
    test(`a model at its usage limit tells its owner until when messages wait, in ${lang}`, () => {
      setDeviceLanguage(lang);
      const S = t.collective.states.engineLimit;
      const until = NOW + 7 * 3_600_000;
      const limited = (resetKnown: boolean) => creditsState([], { status: { ...creditsState([]).status, engineLimit: { until, resetKnown, engine: "claude", since: NOW } } });
      const known = render(<CollectiveStates state={limited(true)} />);
      expect(known.container.textContent).toContain(S.title);
      expect(known.container.textContent).toContain(S.reset(formatDateTime(until)));
      known.unmount();
      const guessed = render(<CollectiveStates state={limited(false)} />);
      expect(guessed.container.textContent, "without the engine's own reset time it says when BlackShard tries again").toContain(S.retry(formatDateTime(until)));
      guessed.unmount();
      const free = render(<CollectiveStates state={creditsState([])} />);
      expect(free.container.textContent).not.toContain(S.title);
      free.unmount();
    });
  }

  test("a contact frame whose conversation can't be loaded says why and loads again on retry", async () => {
    let fail = true;
    onCommands({
      collective_agent_conversations: () => {
        if (fail) throw new Error("Collective is unreachable");
        return conversations();
      },
      collective_offers: [],
      collective_inspect: { people: [] },
    });
    const user = userEvent.setup();
    render(<ContactFrame block={contact} sessionId={SESSION} />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(t.collective.loadFailed.conversation);
    expect(alert.textContent).not.toContain("Collective is unreachable");
    fail = false;
    await user.click(within(alert).getByRole("button", { name: t.common.retry }));
    expect(await screen.findByText(t.chat.talk.contact.with("Deniz Kaya"))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  test("a cancel that fails says so instead of doing nothing", async () => {
    onCommands({ collective_agent_conversations: conversations(), collective_offers: [], collective_inspect: { people: [] }, collective_cancel: refused("Already answered") });
    const user = userEvent.setup();
    render(<ContactFrame block={contact} sessionId={SESSION} />);
    await user.click(await screen.findByRole("button", { name: t.chat.talk.cancel }));
    expect((await screen.findByRole("alert")).textContent).toContain(t.collective.loadFailed.cancel);
    expect(commandCalls("collective_cancel")[0].args).toEqual({ messageId: MESSAGE });
  });

  test("a transcript that can't be loaded says why instead of showing an empty conversation", async () => {
    onCommands({ collective_agent_conversations: conversations(), collective_offers: [], collective_inspect: { people: [] }, chat_messages: refused("The chat couldn't be read") });
    const user = userEvent.setup();
    render(<ContactFrame block={contact} sessionId={SESSION} />);
    await user.click(await screen.findByRole("button", { name: new RegExp(t.chat.talk.contact.with("Deniz Kaya")) }));
    const dialog = await screen.findByRole("dialog");
    expect((await within(dialog).findByRole("alert")).textContent).toContain(t.collective.loadFailed.transcript);
    expect(dialog.textContent).not.toContain("The chat couldn't be read");
  });

  test("a room frame whose room can't be loaded says why", async () => {
    onCommands({ collective_rooms_in: refused("Rooms are unreachable") });
    const block: ChatToolBlock = { type: "tool", id: "r1", name: "engram_room_open", input: { room_id: "ro".repeat(16) }, status: "done", result: JSON.stringify({ room_id: "ro".repeat(16) }) };
    render(<RoomFrame block={block} sessionId={SESSION} />);
    expect((await screen.findByRole("alert")).textContent).toContain(t.collective.loadFailed.room);
  });

  test("a block that fails keeps its dialog open with the reason, and a failed unblock offers a retry", async () => {
    const user = userEvent.setup();
    const asked: boolean[] = [];
    const onBlock = async (blocked: boolean) => {
      asked.push(blocked);
      throw new Error(blocked ? "Couldn't block" : "Couldn't unblock");
    };
    const { rerender } = render(<BlockButton name="Deniz" blocked={false} onBlock={onBlock} />);
    await user.click(screen.getByRole("button", { name: t.chat.talk.block }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: t.chat.talk.block }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain(t.collective.loadFailed.block);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: t.common.cancel }));
    rerender(<BlockButton name="Deniz" blocked onBlock={onBlock} />);
    await user.click(screen.getByRole("button", { name: t.chat.talk.unblock }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(t.collective.loadFailed.unblock);
    await user.click(within(alert).getByRole("button", { name: t.common.retry }));
    await waitFor(() => expect(asked).toEqual([true, false, false]));
  });

  for (const lang of ["tr", "en"] as const) {
    test(`the credits ledger names another copy by its profile, never by a raw id, in ${lang}`, async () => {
      setDeviceLanguage(lang);
      const C = t.collective.credit;
      const mine = "0".repeat(32);
      const other = "ab".repeat(16);
      const stranger = "cd".repeat(16);
      onCommands({ list_profiles: [{ id: mine, displayName: "Elif" }, { id: other, displayName: "Elif · iş bilgisayarı" }] });
      const items = [
        { at: NOW - 1000, kind: "storage", amountMicro: -1_000_000, copy: other, offer: null, person: null },
        { at: NOW - 2000, kind: "storage", amountMicro: -1_000_000, copy: stranger, offer: null, person: null },
      ];
      const state = creditsState(items);
      render(<CreditsPanel profileId={mine} state={state} />);
      expect(await screen.findByText(C.copyOf("Elif · iş bilgisayarı"))).toBeInTheDocument();
      expect(screen.getByText(C.otherCopy)).toBeInTheDocument();
      const shown = [...document.querySelectorAll("[data-ledger-copy]")].map((n) => n.textContent ?? "").join(" ");
      expect(shown).not.toMatch(/ab|cd|…/);
    });
  }

  for (const lang of ["tr", "en"] as const) {
    test(`the withdrawals list shows its rows, and a failed load says so in words with a retry instead of a skeleton, in ${lang}`, async () => {
      setDeviceLanguage(lang);
      let fail = true;
      const raw = 'no test handler for command "collective_payouts"';
      onCommands({
        list_profiles: [],
        collective_payouts: () => {
          if (fail) throw new Error(raw);
          return payouts([{ id: "p1", creditsMicro: 10_000_000, grossCents: 70, feeCents: 5, netCents: 65, status: "paid", createdAt: NOW - 1000, completedAt: NOW }]);
        },
      });
      const user = userEvent.setup();
      render(<CreditsPanel profileId={"0".repeat(32)} state={creditsState([])} />);
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain(t.collective.loadFailed.payouts);
      expect(alert.textContent).toContain(t.ui.loadError.hint);
      const section = alert.parentElement as HTMLElement;
      expect(section.querySelector('[aria-busy]')).toBeNull();
      expect([...alert.querySelectorAll("p,h3,span")].filter((n) => !n.closest("details")).map((n) => n.textContent).join(" ")).not.toContain(raw);
      fail = false;
      await user.click(within(alert).getByRole("button", { name: t.common.retry }));
      await waitFor(() => expect(screen.queryByText(t.collective.loadFailed.payouts)).toBeNull());
      expect(commandCalls("collective_payouts").length).toBeGreaterThan(1);
    });

    test(`a ledger that can't be loaded says so in words with a retry instead of a skeleton, in ${lang}`, async () => {
      setDeviceLanguage(lang);
      onCommands({ list_profiles: [], collective_payouts: payouts([]) });
      let asked = 0;
      const user = userEvent.setup();
      render(<CreditsPanel profileId={"0".repeat(32)} state={creditsState(null, { error: "network: connection refused", refresh: async () => void asked++ })} />);
      const alert = await screen.findByText(t.collective.loadFailed.ledger);
      const box = alert.closest('[role="alert"]') as HTMLElement;
      await user.click(within(box).getByRole("button", { name: t.common.retry }));
      expect(asked).toBe(1);
    });
  }

  test("Go to the delivery message opens the conversation at the reply that delivered the offer", async () => {
    const OFFER = "f1".repeat(16);
    const CHAT_MESSAGE = "dm".repeat(16);
    const delivered = { key: CHAT_MESSAGE, id: CHAT_MESSAGE, sessionId: SESSION, seq: 4, role: "user", content: { text: "Rapor ekte.", attachments: [], origin: { kind: "collective_reply", peer: PEER, name: "Deniz Kaya", conversation: CONVERSATION, message: MESSAGE, pane: "contact", delivers: OFFER } }, status: "done", error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: NOW, updatedAt: NOW };
    onCommands({ collective_agent_conversations: conversations(), collective_offers: [], collective_inspect: { people: [] }, chat_messages: [delivered] });
    const offer: OfferView = { id: OFFER, conversation: CONVERSATION, direction: "out", peer: PEER, peerName: "Deniz Kaya", specters: ["expert"], priceMicro: 45_000_000, deliveryHours: 12, state: "delivered", createdAt: NOW - 5000, expiresAt: NOW + 5000, acceptedAt: NOW - 4000, deadlineAt: NOW + 4000, closedAt: NOW, acceptedBy: "human", declinedBy: null, spec: "Bir rapor.", sessionId: SESSION, deliveryChat: CHAT_MESSAGE, earnedMicro: null, refundedMicro: null, cause: null, updatedAt: NOW } as OfferView;
    const user = userEvent.setup();
    render(
      <ul>
        <ReplyNotice id={CHAT_MESSAGE} peer={PEER} name="Deniz Kaya" at={NOW} target={{ kind: "contact", sessionId: SESSION, peer: PEER, conversation: CONVERSATION }} />
        <li>
          <OfferCard offer={offer} />
        </li>
      </ul>,
    );
    await user.click(screen.getByRole("button", { name: t.chat.offers.deliveredLink }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Rapor ekte.")).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement?.id).toBe(`offer-delivery-${OFFER}`));
  });

  test("credit counts of one read in the singular in English", () => {
    setDeviceLanguage("en");
    const C = t.collective;
    expect([C.tiles.credits.days(1), C.tiles.credits.days(3), C.buy.lasts(1), C.buy.lastsDays(1), C.standing.people("1"), C.standing.people("12")]).toEqual(["About 1 day at current use", "About 3 days at current use", "≈ 1 month at today's size", "≈ 1 day at today's size", "1 person", "12 people"]);
  });

  const roomSession = (side: "out" | "in"): ChatSession => ({ id: "s0".repeat(16), title: "Oda", createdAt: 1, updatedAt: 1, messageCount: 0, preview: null, speaker: null, speakerSource: null, proactive: false, connection: false, unread: false, thread: null, peer: null, room: { id: "r0".repeat(16), side, people: [PEER] } }) as ChatSession;

  test("a room whose people's Specters can't be loaded says so with a retry instead of pickers that wait for ever", async () => {
    const room: RoomView = { room: { id: "r0".repeat(16), sessionId: "s0".repeat(16), kind: "h2a", createdAt: 1, updatedAt: 1 }, people: [{ peer: PEER, name: "Deniz Kaya", photo: null, conversation: CONVERSATION, specters: ["expert"], names: ["Expert"], priceMicro: 2_000_000, removed: false, joinedAt: 1 }], messages: [], said: [] } as unknown as RoomView;
    let fail = true;
    onCommands({
      collective_room: room,
      collective_inspect: () => {
        if (fail) throw new Error('no test handler for command "collective_inspect"');
        return { people: [{ id: PEER, name: "Deniz Kaya", found: true, specters: [] }] };
      },
    });
    function Room() {
      const state = useRoom(roomSession("out"), new Map());
      return state ? <RoomPeople room={state} offers={[]} me={"e4".repeat(16)} /> : null;
    }
    const user = userEvent.setup();
    render(<Room />);
    const alert = await screen.findByText(t.collective.loadFailed.specterList);
    const box = alert.closest('[role="alert"]') as HTMLElement;
    expect(box.querySelector("details")?.open).toBe(false);
    expect([...box.children].filter((n) => n.tagName !== "DETAILS").map((n) => n.textContent).join(" ")).not.toContain("no test handler");
    expect(screen.queryByText(t.chat.talk.loadingSpecters)).toBeNull();
    fail = false;
    await user.click(within(box).getByRole("button", { name: t.common.retry }));
    await waitFor(() => expect(screen.queryByText(t.collective.loadFailed.specterList)).toBeNull());
  });

  test("an incoming room whose people can't be loaded says so with a retry", async () => {
    let fail = true;
    onCommands({
      collective_gelen_room: () => {
        if (fail) throw new Error("raw backend text");
        return { id: "r0".repeat(16), people: [{ id: PEER, name: "Deniz Kaya", specters: ["Expert"] }] };
      },
    });
    function Incoming() {
      const live = useInRoom(roomSession("in"));
      return live.error ? <LoadNotice title={live.error} detail={live.detail} onRetry={live.reload} /> : <p>{live.value?.people.map((p) => p.name).join(", ")}</p>;
    }
    const user = userEvent.setup();
    render(<Incoming />);
    const box = (await screen.findByText(t.collective.loadFailed.roomPeople)).closest('[role="alert"]') as HTMLElement;
    fail = false;
    await user.click(within(box).getByRole("button", { name: t.common.retry }));
    expect(await screen.findByText("Deniz Kaya")).toBeInTheDocument();
  });
});
