import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { CollectiveLedgerItem } from "@/lib/api";
import { CreditsPanel } from "@/pages/collective/credits-panel";

type State = Parameters<typeof CreditsPanel>[0]["state"];

const micro = 1_000_000;
const PROFILE = "0".repeat(32);
const noop = () => undefined;

function state(items: CollectiveLedgerItem[]): State {
  const balance = { balanceMicro: 5 * micro, reservedMicro: 0, availableMicro: 5 * micro, copies: 1, bytes: 1_000_000_000, indexBytes: 0, purchasedMicro: 5 * micro, withdrawableMicro: 0, blockedMicro: 0, nextReleaseAt: null, nextReleaseMicro: 0 };
  return {
    status: { configured: true, started: true, running: false, lastSyncAt: Date.now(), bytes: 1_000_000_000, note: null, lastError: null, creditKey: "BSC-7K2M-Q9XD-4HTR-WB6N-3PZA-8FJC", passwordWaiting: false, waitingKey: null, engineLimit: null },
    credits: { balance, ledger: { items, nextOffset: null, total: items.length, pageSize: 50 } },
    prices: { storageMonthMicroPerGb: micro, serverShareMonthMicro: 30 * micro, trafficMicroPerGb: 4 * micro, reservationMicroPerGb: 3 * micro, indexMonthMicroPerGb: 4 * micro, indexReservationMicroPerGb: 12 * micro, indexDiskPpm: 1_400_000 },
    checkout: "hosted",
    internal: false,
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

describe("offer rows in the credits ledger", () => {
  for (const lang of ["tr", "en"] as const) {
    test(`an offer row is labelled as an offer with the person's name (${lang})`, () => {
      setDeviceLanguage(lang);
      const C = t.collective.credit;
      const markup = renderToStaticMarkup(
        <CreditsPanel
          profileId={PROFILE}
          state={state([
            { at: Date.now() - 1000, kind: "offer", amountMicro: -45 * micro, copy: PROFILE, offer: "f7".repeat(16), person: "Deniz Kaya" },
            { at: Date.now() - 2000, kind: "offer", amountMicro: 96 * micro, copy: PROFILE, offer: null, person: null },
            { at: Date.now() - 3000, kind: "reservation", amountMicro: -45 * micro, copy: PROFILE, offer: "f7".repeat(16), person: "Ayşe Demir" },
          ])}
          onBuy={noop}
        />,
      );
      expect(markup).toContain(C.offerWith("Deniz Kaya"));
      expect(markup).toContain(`>${C.kinds.offer}<`);
      expect(markup).toContain(C.offerWith("Ayşe Demir"));
      expect(markup).toContain(`>${C.reservationHeld}<`);
    });
  }
});

describe("gift rows in the credits ledger", () => {
  for (const lang of ["tr", "en"] as const) {
    test(`a redeemed gift code shows as a gift code credit (${lang})`, () => {
      setDeviceLanguage(lang);
      const markup = renderToStaticMarkup(<CreditsPanel profileId={PROFILE} state={state([{ at: Date.now() - 1000, kind: "gift", amountMicro: 25 * micro, copy: null }])} onBuy={noop} />);
      expect(markup).toContain(`>${t.collective.credit.kinds.gift}<`);
      expect(markup).not.toContain(`>${t.collective.credit.kinds.unknown}<`);
      expect(markup).toMatch(/text-success[^"]*">\+(<!-- -->)?25</);
    });
  }
});
