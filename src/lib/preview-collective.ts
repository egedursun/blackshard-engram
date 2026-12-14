import type { CollectiveBalance, CollectiveLedgerItem, CollectiveStatus, Profile } from "@/lib/api";

export const NOT_COLLECTIVE = Symbol("not collective");

const MICRO = 1_000_000;
const day = 86_400_000;
const PREVIEW_KEY = "BSC-7K2M-Q9XD-4HTR-WB6N-3PZA-8FJC";

const status: CollectiveStatus = { configured: true, started: false, running: false, lastSyncAt: null, bytes: 0, note: null, lastError: null, creditKey: null, passwordWaiting: false };
let balanceMicro = 0;
let reservedMicro = 0;
let ledger: CollectiveLedgerItem[] = [];
let openedPassword = "";

const balance = (): CollectiveBalance => ({ balanceMicro, reservedMicro, availableMicro: balanceMicro - reservedMicro });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function seedLedger() {
  const now = Date.now();
  ledger = [{ at: now - 40 * day, kind: "purchase", amountMicro: 60 * MICRO }];
  for (let i = 38; i >= 1; i--) ledger.unshift({ at: now - i * day, kind: i % 2 ? "server_share" : "storage", amountMicro: i % 2 ? -MICRO : -40_000 });
  balanceMicro = ledger.reduce((sum, e) => sum + e.amountMicro, 0);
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
    case "collective_credit_key_verify":
      status.creditKey = PREVIEW_KEY;
      return PREVIEW_KEY;
    case "collective_credit_key_use":
      status.creditKey = String(args?.key).trim().toUpperCase();
      if (ledger.length === 0) seedLedger();
      return status.creditKey;
    case "collective_credits": {
      if (!status.creditKey) return null;
      const offset = Number(args?.offset ?? 0);
      const items = ledger.slice(offset, offset + 10);
      return { balance: balance(), ledger: { items, nextOffset: offset + 10 < ledger.length ? offset + 10 : null, total: ledger.length, pageSize: 10 } };
    }
    case "collective_top_up":
    case "collective_open_top_up": {
      const add = Number(args?.credits ?? 0) * MICRO;
      balanceMicro += add;
      ledger.unshift({ at: Date.now(), kind: "purchase", amountMicro: add });
      return balance();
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
    default:
      return NOT_COLLECTIVE;
  }
}
