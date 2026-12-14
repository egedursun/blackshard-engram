import type { CollectiveBalance, CollectiveLedgerItem, CollectiveStatus, Profile } from "@/lib/api";

export const NOT_COLLECTIVE = Symbol("not collective");

const MICRO = 1_000_000;
const day = 86_400_000;
const PREVIEW_KEY = "BSC-7K2M-Q9XD-4HTR-WB6N-3PZA-8FJC";

const previewNote = new URLSearchParams(window.location.search).get("note") as CollectiveStatus["note"];
const status: CollectiveStatus = { configured: true, started: false, running: false, lastSyncAt: null, bytes: 0, note: previewNote, lastError: null, creditKey: previewNote === "keyRotated" ? PREVIEW_KEY : null, passwordWaiting: false, waitingKey: null };
let recoveryEmail = "d••••@blackshard.test";
let balanceMicro = 0;
let reservedMicro = 0;
let ledger: CollectiveLedgerItem[] = [];
let openedPassword = "";
let waitingMicro = 0;

const balance = (): CollectiveBalance => {
  const others = ledger.some((e) => e.copy === OTHER_COPY) ? 1 : 0;
  const own = status.started ? 1 : 0;
  return { balanceMicro, reservedMicro, availableMicro: balanceMicro - reservedMicro, copies: own + others, bytes: own * status.bytes + others * 2_400_000_000 };
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const OTHER_COPY = "5e1f".repeat(8);

function seedLedger(profile: string) {
  const now = Date.now();
  const entries: CollectiveLedgerItem[] = [{ at: now - 40 * day, kind: "purchase", amountMicro: 1000 * MICRO, copy: null }];
  for (let i = 38; i >= 1; i--) {
    entries.unshift({ at: now - i * day - 3_600_000, kind: "server_share", amountMicro: -MICRO, copy: profile });
    entries.unshift({ at: now - i * day - 3_500_000, kind: "storage", amountMicro: -40_000, copy: profile });
    if (i % 3 === 0) entries.unshift({ at: now - i * day - 3_400_000, kind: "server_share", amountMicro: -MICRO, copy: OTHER_COPY });
    if (i === 21) entries.unshift({ at: now - i * day, kind: "download", amountMicro: -4_780_000, copy: OTHER_COPY });
    if (i === 12) entries.unshift({ at: now - i * day, kind: "purchase", amountMicro: 500 * MICRO, copy: null });
    if (i === 9) entries.unshift({ at: now - i * day, kind: "refund", amountMicro: 1_200_000, copy: profile });
  }
  ledger = entries;
  balanceMicro = ledger.reduce((sum, e) => sum + e.amountMicro, 0);
}

const PACKAGES = [
  { id: "credits-500", credits: 500, priceCents: 4490, currency: "USD" },
  { id: "credits-1000", credits: 1000, priceCents: 7990, currency: "USD" },
  { id: "credits-2000", credits: 2000, priceCents: 14990, currency: "USD" },
];
const purchases = new Map<string, { package: (typeof PACKAGES)[number]; status: "pending" | "paid" | "failed"; key: string | null }>();

function purchase(pkg: string, key: string | null) {
  const found = PACKAGES.find((p) => p.id === pkg) ?? PACKAGES[0];
  const id = Math.random().toString(16).slice(2).padEnd(32, "0").slice(0, 32);
  purchases.set(id, { package: found, status: "pending", key });
  return { id, status: "pending", package: found, checkoutUrl: null };
}

function credit(micro: number) {
  balanceMicro += micro;
  ledger.unshift({ at: Date.now(), kind: "purchase", amountMicro: micro, copy: null });
}

async function runSync(emit: (event: string, payload: unknown) => void, profileId: string) {
  status.running = true;
  emit("collective://sync", { profileId, phase: "scan", done: 0, total: 0 });
  await sleep(900);
  const total = status.lastSyncAt ? 4 : 184;
  for (let done = 0; done <= total; done += Math.max(1, Math.round(total / 24))) {
    emit("collective://sync", { profileId, phase: "upload", done, total });
    await sleep(120);
  }
  emit("collective://sync", { profileId, phase: "commit", done: total, total });
  await sleep(500);
  status.running = false;
  status.lastSyncAt = Date.now();
  status.bytes = 1_283_000_000;
  if (reservedMicro === 0) ledger.unshift({ at: Date.now(), kind: "reservation", amountMicro: -Math.ceil(1.2 * 3 * MICRO), copy: profileId });
  reservedMicro = Math.ceil(1.2 * 3 * MICRO);
  emit("collective://sync", { profileId, phase: "done", done: total, total });
}

export async function collectivePreview(cmd: string, args: Record<string, unknown> | undefined, emit: (event: string, payload: unknown) => void, profileId: () => string, adopt: (name: string, password: string) => Profile): Promise<unknown> {
  switch (cmd) {
    case "collective_status":
      return { ...status };
    case "collective_prices":
      return { storageMonthMicroPerGb: MICRO, serverShareMonthMicro: 30 * MICRO, trafficMicroPerGb: 4 * MICRO, reservationMicroPerGb: 3 * MICRO };
    case "collective_credit_key_new":
      return undefined;
    case "collective_credit_key_verify": {
      const key = status.creditKey ? "BSC-N3WK-EY2X-PREV-IEW0-MOVE-4K9Q" : PREVIEW_KEY;
      if (status.started) {
        status.waitingKey = key;
        waitingMicro = 0;
        return { key, waiting: true };
      }
      status.creditKey = key;
      return { key, waiting: false };
    }
    case "collective_credit_key_use":
      if (status.note === "keyRotated") status.note = null;
      status.creditKey = String(args?.key).trim().toUpperCase();
      status.waitingKey = null;
      if (ledger.length === 0) seedLedger(profileId());
      return { key: status.creditKey, waiting: false };
    case "collective_credit_key_finish": {
      const key = status.waitingKey ?? "";
      if (waitingMicro < reservedMicro || waitingMicro <= 0) return { key, waiting: true };
      status.creditKey = key;
      status.waitingKey = null;
      balanceMicro = waitingMicro;
      ledger = [{ at: Date.now(), kind: "purchase", amountMicro: waitingMicro, copy: null }];
      return { key, waiting: false };
    }
    case "collective_credit_key_drop":
      status.waitingKey = null;
      return undefined;
    case "collective_credits": {
      if (!status.creditKey || status.note === "keyRotated") return null;
      const offset = Number(args?.offset ?? 0);
      const items = ledger.slice(offset, offset + 10);
      return { balance: balance(), ledger: { items, nextOffset: offset + 10 < ledger.length ? offset + 10 : null, total: ledger.length, pageSize: 10 } };
    }
    case "collective_top_up":
    case "collective_open_top_up":
      if (args?.key && args.key === status.waitingKey) {
        waitingMicro += Number(args?.credits ?? 0) * MICRO;
        return balance();
      }
      credit(Number(args?.credits ?? 0) * MICRO);
      return balance();
    case "collective_packages":
      return { packages: PACKAGES, checkout: "simulated", customAmounts: true };
    case "collective_purchase":
    case "collective_open_purchase":
      return purchase(String(args?.package), args?.key ? String(args.key) : null);
    case "collective_purchase_status":
    case "collective_simulate_payment": {
      const found = purchases.get(String(args?.id));
      if (!found) return NOT_COLLECTIVE;
      if (cmd === "collective_simulate_payment" && found.status === "pending") {
        found.status = args?.approve ? "paid" : "failed";
        if (found.status === "paid" && found.key && found.key === status.waitingKey) waitingMicro += found.package.credits * MICRO;
        else if (found.status === "paid") credit(found.package.credits * MICRO);
      }
      return { id: args?.id, status: found.status, package: found.package, checkoutUrl: null };
    }
    case "collective_start":
      status.started = true;
      status.note = null;
      void runSync(emit, profileId());
      return { ...status, running: true };
    case "collective_sync_now":
      if (!status.running) void runSync(emit, profileId());
      return { ...status, running: true };
    case "collective_cancel_sync":
      return undefined;
    case "collective_leave_sync":
      if (!status.started) return [];
      if (!status.running) void runSync(emit, profileId());
      return [profileId()];
    case "collective_running":
      return status.running ? (args?.profiles as string[]) : [];
    case "collective_open":
      openedPassword = String(args?.password ?? "");
      return { id: String(args?.id), deleted: false, name: "Deniz Aksu", lastSyncAt: Date.now() - 2 * 3_600_000, bytes: 1_283_000_000, balance: balance() };
    case "collective_open_close":
      return undefined;
    case "collective_open_descendants":
      return 2;
    case "collective_open_delete":
      if (args?.id === profileId()) {
        status.started = false;
        status.lastSyncAt = null;
        status.bytes = 0;
        reservedMicro = 0;
      }
      return 2;
    case "collective_open_download": {
      const total = 1_283_000_000;
      for (let done = 0; done <= total; done += total / 20) {
        emit("collective://download", { id: args?.id, done, total });
        await sleep(110);
      }
      return adopt("Deniz Aksu", openedPassword);
    }
    case "collective_recovery_start":
    case "collective_recovery_verify":
    case "collective_recovery_finish":
    case "collective_email_change_start":
    case "collective_email_change":
      return undefined;
    case "collective_recovery_email":
      return status.creditKey ? recoveryEmail : null;
    case "collective_email_change_confirm":
      recoveryEmail = "y••••@blackshard.test";
      return recoveryEmail;
    case "collective_recovery_reveal":
      return [
        { id: "9c41a7e2b85d4f0396e1c7a25b8d3f60", card: { id: "9c41a7e2b85d4f0396e1c7a25b8d3f60", deleted: false, name: "Deniz Aksu", lastSyncAt: Date.now() - 2 * 3_600_000, bytes: 1_283_000_000, balance: balance() }, error: null },
        { id: OTHER_COPY, card: null, error: null },
      ];
    case "collective_recovery_copies":
      return [
        { id: "9c41a7e2b85d4f0396e1c7a25b8d3f60", bytes: 1_283_000_000, lastSyncAt: Date.now() - 2 * 3_600_000 },
        { id: OTHER_COPY, bytes: 2_400_000_000, lastSyncAt: Date.now() - 19 * day },
      ];
    case "collective_recovery_keys":
      return [
        { keyId: "a1".repeat(32), creditKey: status.creditKey ?? PREVIEW_KEY, balance: balance(), inThisProfile: status.creditKey !== null },
        { keyId: "b2".repeat(32), creditKey: "BSC-R8QW-2LMX-T5ZD-K7NB-9VHC-4EYP", balance: { balanceMicro: 42 * MICRO, reservedMicro: 0, availableMicro: 42 * MICRO, copies: 0, bytes: 0 }, inThisProfile: false },
      ];
    case "collective_recovery_use":
      status.creditKey = PREVIEW_KEY;
      if (ledger.length === 0) seedLedger(profileId());
      return { key: PREVIEW_KEY, waiting: false };
    case "collective_recovery_rotate": {
      const renewed = "BSC-W4NE-W7KE-Y2RE-NEW3-D9XA-5TQM";
      status.creditKey = renewed;
      ledger.unshift({ at: Date.now(), kind: "transfer", amountMicro: balanceMicro, copy: null });
      return { key: renewed, adopted: true, balance: balance() };
    }
    default:
      return NOT_COLLECTIVE;
  }
}
