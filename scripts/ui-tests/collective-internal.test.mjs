import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let vite;
let React;
let render;
let m;

const load = (file) => vite.ssrLoadModule(file);

before(async () => {
  vite = await createServer({
    configFile: false,
    root,
    logLevel: "silent",
    appType: "custom",
    cacheDir: path.join(os.tmpdir(), "blackshard-ui-tests"),
    resolve: { alias: { "@": path.join(root, "src") } },
    define: { __APP_VERSION__: JSON.stringify("0.0.0"), __BUILD_ID__: JSON.stringify("test") },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  React = await import("react");
  render = (await import("react-dom/server")).renderToStaticMarkup;
  const i18n = await load("/src/i18n/index.tsx");
  i18n.setDeviceLanguage("tr");
  m = {
    t: i18n.t,
    page: await load("/src/pages/collective-page.tsx"),
    states: await load("/src/pages/collective/collective-states.tsx"),
    credits: await load("/src/pages/collective/credits-panel.tsx"),
    wizard: await load("/src/pages/collective/setup-wizard.tsx"),
    open: await load("/src/components/profile/collective-open-dialog.tsx"),
  };
});

after(async () => {
  await vite?.close();
});

const MICRO = 1_000_000;
const KEY = "BSC-7K2M-Q9XD-4HTR-WB6N-3PZA-8FJC";
const balance = (available) => ({ balanceMicro: available, reservedMicro: 0, availableMicro: available, copies: 1, bytes: 1_000_000_000, indexBytes: 0, purchasedMicro: available, withdrawableMicro: 40 * MICRO, blockedMicro: 0, nextReleaseAt: null, nextReleaseMicro: 0 });
const prices = { storageMonthMicroPerGb: MICRO, serverShareMonthMicro: 30 * MICRO, trafficMicroPerGb: 4 * MICRO, reservationMicroPerGb: 3 * MICRO, indexMonthMicroPerGb: 4 * MICRO, indexReservationMicroPerGb: 12 * MICRO, indexDiskPpm: 1_400_000 };

function state(checkout, status = {}, available = 0) {
  return {
    status: { configured: true, started: true, running: false, lastSyncAt: Date.now(), bytes: 1_000_000_000, note: null, lastError: null, creditKey: KEY, passwordWaiting: false, waitingKey: null, ...status },
    credits: { balance: balance(available), ledger: { items: [], nextOffset: null, total: 0, pageSize: 50 } },
    prices,
    checkout,
    internal: checkout === "internal",
    progress: null,
    error: null,
    refresh: async () => undefined,
    page: 1,
    setPage: () => undefined,
    pageCount: 1,
    paging: false,
    ledgerPage: 1,
  };
}

const html = (element) => render(element);
const h = (...args) => React.createElement(...args);
const noop = () => undefined;

function buyTexts() {
  const C = m.t.collective;
  return [C.credit.topUp, C.key.waiting.buy, C.buy.title];
}

function assertNoBuying(markup, where) {
  for (const text of buyTexts()) assert.ok(!markup.includes(`${text}<`) && !markup.includes(`> ${text}`), `${where}: "${text}" is shown in internal mode`);
  assert.ok(!markup.includes(m.t.collective.buy.waive), `${where}: a purchase step is shown in internal mode`);
}

const hasNote = (markup) => markup.includes("data-internal-balance-note") && markup.includes(m.t.collective.internalNote);
const hasBuy = (markup) => markup.includes(m.t.collective.credit.topUp) || markup.includes(m.t.collective.key.waiting.buy);

describe("checkout = internal", () => {
  test("the Collective page shows no buy button on any tab and the credits tab carries the note", () => {
    for (const tab of ["sync", "credits", "specters"]) {
      for (const note of [null, "balanceOut", "reservationShort"]) {
        const view = (checkout) => html(h(m.page.CollectiveView, { profileId: "0".repeat(32), onNavigate: noop, state: state(checkout, { note }, 5 * MICRO), specters: { book: null, error: null, refresh: async () => undefined, apply: async () => undefined }, notices: null, initialTab: tab }));
        const internal = view("internal");
        assertNoBuying(internal, `page ${tab} ${note}`);
        if (tab === "credits" || note) assert.ok(hasNote(internal), `page ${tab} ${note}: the note replaces the button`);
        if (tab === "credits" || note) assert.ok(hasBuy(view("hosted")), `page ${tab} ${note}: hosted mode still sells credits`);
      }
    }
  });

  test("the balance cards keep the note instead of the button", () => {
    for (const note of ["balanceOut", "reservationShort"]) {
      const internal = html(h(m.states.CollectiveStates, { state: state("internal", { note }), onBuy: noop }));
      assertNoBuying(internal, note);
      assert.ok(hasNote(internal));
      assert.ok(hasBuy(html(h(m.states.CollectiveStates, { state: state("hosted", { note }), onBuy: noop }))));
    }
  });

  test("key renewal with a short balance shows the note and no buy button", () => {
    const waiting = { waitingKey: "BSC-N3WK-EY2X-PREV-IEW0-MOVE-4K9Q" };
    const internal = html(h(m.credits.CreditsPanel, { profileId: "0".repeat(32), state: state("internal", waiting, 5 * MICRO), onBuy: noop }));
    assertNoBuying(internal, "credits panel");
    assert.ok(hasNote(internal));
    assert.ok(!internal.includes(`> ${m.t.collective.earnings.withdraw}<`), "no withdraw button in internal mode");
    const hosted = html(h(m.credits.CreditsPanel, { profileId: "0".repeat(32), state: state("hosted", waiting, 5 * MICRO), onBuy: noop }));
    assert.ok(hosted.includes(m.t.collective.key.waiting.buy) && hosted.includes(m.t.collective.earnings.withdraw));
  });

  test("the setup wizard shortfall keeps the missing amount and shows the note", () => {
    const internal = html(h(m.wizard.SyncSteps, { state: state("internal", { started: false }, 0), onBuy: noop, onStarted: noop }));
    assertNoBuying(internal, "wizard");
    assert.ok(hasNote(internal));
    assert.ok(hasBuy(html(h(m.wizard.SyncSteps, { state: state("hosted", { started: false }, 0), onBuy: noop, onStarted: noop }))));
  });

  test("opening a copy from Collective shows the note instead of buying, short or not", () => {
    for (const available of [0, 500 * MICRO]) {
      const card = { id: "a".repeat(32), deleted: false, name: "Deniz Aksu", lastSyncAt: Date.now(), bytes: 1_283_000_000, balance: balance(available) };
      const props = { card, cost: 6 * MICRO, error: null, onBuy: noop, onRemove: noop, onDownload: noop };
      const internal = html(h(m.open.CopyActions, { ...props, internal: true }));
      assertNoBuying(internal, `open dialog ${available}`);
      assert.ok(hasNote(internal));
      assert.ok(hasBuy(html(h(m.open.CopyActions, { ...props, internal: false }))));
    }
  });

  test("an administrator's balance reads as added by an administrator", () => {
    assert.equal(m.t.collective.credit.kinds.correction, "Yönetici tarafından eklendi");
  });
});
