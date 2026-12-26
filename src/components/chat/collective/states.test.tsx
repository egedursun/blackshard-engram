import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatToolBlock, TalkMessage, TalkState } from "@/lib/api";
import { commandCalls, onCommands } from "@/test/ipc";
import { BlockButton, DeliveryNote } from "@/pages/chat/talk/talk-parts";
import { CreditsPanel } from "@/pages/collective/credits-panel";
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
      ];
      const hints = new Set(cases.map(([, hint]) => hint));
      expect(hints.size).toBe(cases.length);
      for (const [over, hint] of cases) {
        const { container, unmount } = render(<DeliveryNote message={tracked(over)} onCancel={() => undefined} />);
        expect(container.textContent, JSON.stringify(over)).toContain(hint);
        if (over.reason === "balance" || over.reason === "price_changed" || over.state === "dropped") expect(container.firstElementChild!.className).toContain("text-warning");
        unmount();
      }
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
    expect(alert.textContent).toContain("Collective is unreachable");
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
    expect((await screen.findByRole("alert")).textContent).toContain("Already answered");
    expect(commandCalls("collective_cancel")[0].args).toEqual({ messageId: MESSAGE });
  });

  test("a transcript that can't be loaded says why instead of showing an empty conversation", async () => {
    onCommands({ collective_agent_conversations: conversations(), collective_offers: [], collective_inspect: { people: [] }, chat_messages: refused("The chat couldn't be read") });
    const user = userEvent.setup();
    render(<ContactFrame block={contact} sessionId={SESSION} />);
    await user.click(await screen.findByRole("button", { name: new RegExp(t.chat.talk.contact.with("Deniz Kaya")) }));
    const dialog = await screen.findByRole("dialog");
    expect((await within(dialog).findByRole("alert")).textContent).toContain("The chat couldn't be read");
  });

  test("a room frame whose room can't be loaded says why", async () => {
    onCommands({ collective_rooms_in: refused("Rooms are unreachable") });
    const block: ChatToolBlock = { type: "tool", id: "r1", name: "engram_room_open", input: { room_id: "ro".repeat(16) }, status: "done", result: JSON.stringify({ room_id: "ro".repeat(16) }) };
    render(<RoomFrame block={block} sessionId={SESSION} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Rooms are unreachable");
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
    expect((await within(dialog).findByRole("alert")).textContent).toContain("Couldn't block");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: t.common.cancel }));
    rerender(<BlockButton name="Deniz" blocked onBlock={onBlock} />);
    await user.click(screen.getByRole("button", { name: t.chat.talk.unblock }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Couldn't unblock");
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
      const state = { status: { configured: true, started: false, running: false, lastSyncAt: NOW, bytes: 0, note: null, lastError: null, creditKey: "BSC-7K2M-Q9XD-4HTR-WB6N-3PZA-8FJC", passwordWaiting: false, waitingKey: null }, checkout: "hosted", internal: false, progress: null, error: null, credits: { balance: { balanceMicro: 5_000_000, reservedMicro: 0, availableMicro: 5_000_000, copies: 2, bytes: 0, indexBytes: 0, purchasedMicro: 5_000_000, withdrawableMicro: 0, blockedMicro: 0, nextReleaseAt: null, nextReleaseMicro: 0 }, ledger: { items, nextOffset: null, total: 2, pageSize: 50 } }, prices: { storageMonthMicroPerGb: 1_000_000, serverShareMonthMicro: 30_000_000, trafficMicroPerGb: 4_000_000, reservationMicroPerGb: 3_000_000, indexMonthMicroPerGb: 4_000_000, indexReservationMicroPerGb: 12_000_000, indexDiskPpm: 1_400_000 }, page: 1, setPage: () => undefined, pageCount: 1, paging: false, ledgerPage: 1, refresh: async () => undefined } as unknown as Parameters<typeof CreditsPanel>[0]["state"];
      render(<CreditsPanel profileId={mine} state={state} />);
      expect(await screen.findByText(C.copyOf("Elif · iş bilgisayarı"))).toBeInTheDocument();
      expect(screen.getByText(C.otherCopy)).toBeInTheDocument();
      const shown = [...document.querySelectorAll("[data-ledger-copy]")].map((n) => n.textContent ?? "").join(" ");
      expect(shown).not.toMatch(/ab|cd|…/);
    });
  }
});
