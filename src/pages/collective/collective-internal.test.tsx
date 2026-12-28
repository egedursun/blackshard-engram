import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { CollectiveView } from "@/pages/collective-page";
import { CollectiveStates } from "@/pages/collective/collective-states";
import { CreditsPanel } from "@/pages/collective/credits-panel";
import { SyncSteps } from "@/pages/collective/setup-wizard";
import { CopyActions } from "@/components/profile/collective-open-dialog";

type ViewProps = Parameters<typeof CollectiveView>[0];
type State = ViewProps["state"];
type Card = Parameters<typeof CopyActions>[0]["card"];

const micro = 1_000_000;
const KEY = "BSC-7K2M-Q9XD-4HTR-WB6N-3PZA-8FJC";
const PROFILE = "0".repeat(32);
const noop = () => undefined;

beforeAll(() => {
  setDeviceLanguage("tr");
});

const balance = (available: number) => ({ balanceMicro: available, reservedMicro: 0, availableMicro: available, copies: 1, bytes: 1_000_000_000, indexBytes: 0, purchasedMicro: available, withdrawableMicro: 40 * micro, blockedMicro: 0, nextReleaseAt: null, nextReleaseMicro: 0 });
const prices = { storageMonthMicroPerGb: micro, serverShareMonthMicro: 30 * micro, trafficMicroPerGb: 4 * micro, reservationMicroPerGb: 3 * micro, indexMonthMicroPerGb: 4 * micro, indexReservationMicroPerGb: 12 * micro, indexDiskPpm: 1_400_000 };

function state(checkout: string, status: Record<string, unknown> = {}, available = 0): State {
  return {
    status: { configured: true, started: true, running: false, lastSyncAt: Date.now(), bytes: 1_000_000_000, note: null, lastError: null, creditKey: KEY, passwordWaiting: false, waitingKey: null, engineLimit: null, ...status },
    credits: { balance: balance(available), ledger: { items: [], nextOffset: null, total: 0, pageSize: 50 } },
    prices,
    checkout,
    internal: checkout === "internal",
    progress: null,
    error: null,
    refresh: async () => undefined,
    page: 1,
    setPage: noop,
    pageCount: 1,
    paging: false,
    ledgerPage: 1,
  } as unknown as State;
}

const html = (element: ReactElement) => renderToStaticMarkup(element);

function buyTexts() {
  const C = t.collective;
  return [C.credit.topUp, C.key.waiting.buy, C.buy.title];
}

function expectNoBuying(markup: string, where: string) {
  for (const text of buyTexts()) expect(markup.includes(`${text}<`) || markup.includes(`> ${text}`), `${where}: "${text}" is shown in internal mode`).toBe(false);
  expect(markup.includes(t.collective.buy.waive), `${where}: a purchase step is shown in internal mode`).toBe(false);
}

const hasNote = (markup: string) => markup.includes("data-internal-balance-note") && markup.includes(t.collective.internalNote);
const hasBuy = (markup: string) => markup.includes(t.collective.credit.topUp) || markup.includes(t.collective.key.waiting.buy);

describe("checkout = internal", () => {
  test("the Collective page shows no buy button on any tab and the credits tab carries the note", () => {
    const specters = { book: null, error: null, refresh: async () => undefined, apply: async () => undefined } as unknown as ViewProps["specters"];
    for (const tab of ["sync", "credits", "specters"] as const) {
      for (const note of [null, "balanceOut", "reservationShort"]) {
        const view = (checkout: string) => html(<CollectiveView profileId={PROFILE} onNavigate={noop} state={state(checkout, { note }, 5 * micro)} specters={specters} notices={null as unknown as ViewProps["notices"]} initialTab={tab} />);
        const internal = view("internal");
        expectNoBuying(internal, `page ${tab} ${note}`);
        if (tab === "credits" || note) {
          expect(hasNote(internal), `page ${tab} ${note}: the note replaces the button`).toBe(true);
          expect(hasBuy(view("hosted")), `page ${tab} ${note}: hosted mode still sells credits`).toBe(true);
        }
      }
    }
  });

  test("the balance cards keep the note instead of the button", () => {
    for (const note of ["balanceOut", "reservationShort"]) {
      const internal = html(<CollectiveStates state={state("internal", { note })} onBuy={noop} />);
      expectNoBuying(internal, note);
      expect(hasNote(internal)).toBe(true);
      expect(hasBuy(html(<CollectiveStates state={state("hosted", { note })} onBuy={noop} />))).toBe(true);
    }
  });

  test("key renewal with a short balance shows the note and no buy button", () => {
    const waiting = { waitingKey: "BSC-N3WK-EY2X-PREV-IEW0-MOVE-4K9Q" };
    const internal = html(<CreditsPanel profileId={PROFILE} state={state("internal", waiting, 5 * micro)} onBuy={noop} />);
    expectNoBuying(internal, "credits panel");
    expect(hasNote(internal)).toBe(true);
    expect(internal.includes(`> ${t.collective.earnings.withdraw}<`), "no withdraw button in internal mode").toBe(false);
    const hosted = html(<CreditsPanel profileId={PROFILE} state={state("hosted", waiting, 5 * micro)} onBuy={noop} />);
    expect(hosted).toContain(t.collective.key.waiting.buy);
    expect(hosted).toContain(t.collective.earnings.withdraw);
  });

  test("the setup wizard shortfall keeps the missing amount and shows the note", () => {
    const internal = html(<SyncSteps state={state("internal", { started: false }, 0)} onBuy={noop} onStarted={noop} />);
    expectNoBuying(internal, "wizard");
    expect(hasNote(internal)).toBe(true);
    expect(hasBuy(html(<SyncSteps state={state("hosted", { started: false }, 0)} onBuy={noop} onStarted={noop} />))).toBe(true);
  });

  test("opening a copy from Collective shows the note instead of buying, short or not", () => {
    for (const available of [0, 500 * micro]) {
      const card = { id: "a".repeat(32), deleted: false, name: "Deniz Aksu", lastSyncAt: Date.now(), bytes: 1_283_000_000, balance: balance(available) } as unknown as Card;
      const props = { card, cost: 6 * micro, error: null, onBuy: noop, onRemove: noop, onDownload: noop };
      const internal = html(<CopyActions {...props} internal />);
      expectNoBuying(internal, `open dialog ${available}`);
      expect(hasNote(internal)).toBe(true);
      expect(hasBuy(html(<CopyActions {...props} internal={false} />))).toBe(true);
    }
  });

  test("an administrator's balance reads as added by an administrator", () => {
    expect(t.collective.credit.kinds.correction).toBe("Yönetici tarafından eklendi");
  });
});
