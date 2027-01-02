import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { CollectiveBalance } from "@/lib/api";
import { formatCredits } from "@/lib/format";
import { onCommand } from "@/test/ipc";
import { EarningsSection } from "./earnings";
import { SyncSteps } from "./setup-wizard";

const C = 1_000_000;

function balance(over: Partial<CollectiveBalance>): CollectiveBalance {
  return { balanceMicro: 0, reservedMicro: 0, availableMicro: 0, copies: 1, bytes: 0, indexBytes: 0, purchasedMicro: 0, withdrawableMicro: 0, blockedMicro: 0, nextReleaseAt: null, nextReleaseMicro: 0, giftMicro: 0, giftReservedMicro: 0, ...over };
}

function shown(b: CollectiveBalance): string {
  return renderToStaticMarkup(<EarningsSection balance={b} onChanged={() => undefined} internal={false} />);
}

const figure = (label: string, micro: number) => `${label}</span><span class="block text-[20px] leading-7 font-semibold tabular-nums text-foreground/85">${t.collective.credits(formatCredits(micro))}`;

describe.each(["tr", "en"] as const)("gift credit on the Collective page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("a gift shows as its own quiet figure, and purchased credit shows only what was bought", () => {
    const E = t.collective.earnings;
    const markup = shown(balance({ purchasedMicro: 12 * C, giftMicro: 25 * C, availableMicro: 37 * C, balanceMicro: 37 * C }));
    expect(markup).toContain(figure(E.purchased, 12 * C));
    expect(markup).toContain(figure(E.gift, 25 * C));
    expect(markup).toContain(E.giftSub);
    expect(markup).toContain(E.orderGift);
  });

  test("a gift partly holding the storage guarantee still shows in full, with how much of it holds storage", () => {
    const E = t.collective.earnings;
    const markup = shown(balance({ purchasedMicro: 0, giftMicro: 5 * C, giftReservedMicro: 20 * C, reservedMicro: 20 * C, availableMicro: 5 * C, balanceMicro: 25 * C }));
    expect(markup).toContain(figure(E.gift, 25 * C));
    expect(markup).toContain(E.giftHeld(formatCredits(20 * C)));
    expect(markup).not.toContain(E.giftSub);
  });

  test("a gift never hides a debt: withdrawing stays closed while purchased credit and earnings are below zero", () => {
    const E = t.collective.earnings;
    const markup = shown(balance({ purchasedMicro: -100 * C, withdrawableMicro: 5 * C, giftMicro: 300 * C, balanceMicro: 200 * C, availableMicro: 200 * C }));
    expect(markup).toContain(E.inDebt);
    const clear = shown(balance({ purchasedMicro: 10 * C, withdrawableMicro: 5 * C, giftMicro: 300 * C, balanceMicro: 315 * C, availableMicro: 315 * C }));
    expect(clear).not.toContain(E.inDebt);
  });

  test("without a gift there is no gift figure and nothing new to read", () => {
    const E = t.collective.earnings;
    const markup = shown(balance({ purchasedMicro: 12 * C, availableMicro: 12 * C, balanceMicro: 12 * C }));
    expect(markup).toContain(figure(E.purchased, 12 * C));
    expect(markup).not.toContain(E.gift);
    expect(markup).not.toContain(E.giftSub);
    expect(markup).not.toContain(E.orderGift);
  });
});

describe("starting sync with gift credit", () => {
  beforeEach(() => setDeviceLanguage("tr"));

  const prices = { storageMonthMicroPerGb: C, serverShareMonthMicro: 30 * C, trafficMicroPerGb: 4 * C, reservationMicroPerGb: 3 * C, indexMonthMicroPerGb: 4 * C, indexReservationMicroPerGb: 12 * C, indexDiskPpm: 1_400_000 };

  function start(purchased: number, gift: number) {
    onCommand("engram_estimate", { bytes: 2 * 1024 ** 3 });
    const state = {
      status: { configured: true, started: false, running: false, lastSyncAt: null, bytes: 0, note: null, lastError: null, creditKey: "BSC-7K2M-Q9XD-4HTR-WB6N-3PZA-8FJC", passwordWaiting: false, waitingKey: null, engineLimit: null },
      credits: { balance: balance({ availableMicro: purchased + gift, balanceMicro: purchased + gift, purchasedMicro: purchased, giftMicro: gift }), ledger: { items: [], nextOffset: null, total: 0, pageSize: 50 } },
      prices,
      checkout: "simulated",
      internal: false,
      progress: null,
      error: null,
      refresh: async () => undefined,
    } as unknown as Parameters<typeof SyncSteps>[0]["state"];
    return render(<SyncSteps state={state} onBuy={() => undefined} onStarted={() => undefined} />);
  }

  const lead = () => String((t.collective.setup.short("·") as unknown[])[0]);
  const shortfall = () => screen.queryByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith(lead()));

  test("a gift alone can hold the storage guarantee, so a new user with a gift code starts without buying", async () => {
    start(0, 8 * C);
    expect(await screen.findByText((_, el) => el?.tagName === "BUTTON" && el.getAttribute("type") === "submit")).toBeEnabled();
    expect(shortfall()).toBeNull();
  });

  test("when gift and purchased credit together fall short, the shortfall counts both", async () => {
    start(2 * C, 3 * C);
    const short = await screen.findByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith(lead()));
    expect(short.textContent).toContain(formatCredits(1 * C));
  });
});
