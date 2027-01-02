import type { CollectiveBalance, CollectiveCheckout, CollectiveLedgerItem, CollectiveServer, CollectiveServerTest, CollectivePayout, CollectivePayoutAccountStatus, CollectivePayoutProvider, CollectiveStatus, Profile, Specter, SpecterBook, SpecterSchema } from "@/lib/api";
import { language, t } from "@/i18n";
import { RULES } from "@/lib/rules.generated";
import { normalizeGiftCode } from "@/lib/gift-code";
import guideTr from "../../src-tauri/prompts/pricing.tr.md?raw";
import guideEn from "../../src-tauri/prompts/pricing.en.md?raw";

export const NOT_COLLECTIVE = Symbol("not collective");

const guides = new Map<string, string>();

const MICRO = 1_000_000;
const day = 86_400_000;
const PREVIEW_KEY = "BSC-7K2M-Q9XD-4HTR-WB6N-3PZA-8FJC";

const previewNote = new URLSearchParams(window.location.search).get("note") as CollectiveStatus["note"];
const previewSynced = new URLSearchParams(window.location.search).get("sync") === "on";
const status: CollectiveStatus = { configured: !["none", "nodefault"].includes(new URLSearchParams(window.location.search).get("server") ?? ""), started: previewSynced, running: false, lastSyncAt: previewSynced ? Date.now() - 20 * 60_000 : null, bytes: previewSynced ? 1_283_000_000 : 0, note: previewNote, lastError: null, creditKey: previewNote === "keyRotated" || previewSynced || new URLSearchParams(window.location.search).has("key") ? PREVIEW_KEY : null, passwordWaiting: false, waitingKey: new URLSearchParams(window.location.search).has("waiting") ? "BSC-N3WK-EY2X-PREV-IEW0-MOVE-4K9Q" : null, engineLimit: new URLSearchParams(window.location.search).has("limit") ? { until: Date.now() + 7 * 3_600_000, resetKnown: true, engine: "claude", since: Date.now() - 600_000 } : null };
let recoveryEmail = "d••••@blackshard.test";
let balanceMicro = 0;
let reservedMicro = 0;
let ledger: CollectiveLedgerItem[] = [];
let openedPassword = "";
let waitingMicro = 0;

const params = new URLSearchParams(window.location.search);
let giftMicro = Number(params.get("giftcredit") ?? 0) * MICRO;
const PAYOUT_PAGE = 20;
const OFFICIAL_URL = "https://collective.blackshard.app";
const previewCheckout = (params.get("checkout") as CollectiveCheckout | null) ?? "simulated";
const serverMode = params.get("server") ?? "official";
const SYNC_NAMES: Record<string, string[]> = { sync: ["Elif Aksoy"], sync3: ["Elif Aksoy", "Ahmet Aksoy", "Deniz Aksu"] };
let previewServer: CollectiveServer = {
  url: serverMode === "none" || serverMode === "nodefault" ? null : serverMode === "custom" || serverMode === "env" ? "https://collective.kurum.example" : OFFICIAL_URL,
  source: serverMode === "env" ? "env" : serverMode === "custom" ? "user" : serverMode === "none" || serverMode === "nodefault" ? "none" : "default",
  defaultUrl: serverMode === "nodefault" ? null : OFFICIAL_URL,
  lockedBySync: SYNC_NAMES[serverMode] ?? [],
};
const healthOf = (): CollectiveServerTest => {
  const health = params.get("health");
  if (health && health !== "connected") return { ok: false, checkout: null, error: health as CollectiveServerTest["error"] };
  return { ok: true, checkout: null, error: null };
};
function testServer(url: string): CollectiveServerTest {
  const fail = (error: CollectiveServerTest["error"]) => ({ ok: false, checkout: null, error });
  if (url.startsWith("http://")) return fail("insecure");
  if (/yanlis|wrong|unreachable/.test(url)) return fail("unreachable");
  if (/selfsigned|certificate/.test(url)) return fail("certificate");
  if (/notcollective|example\.org/.test(url)) return fail("not_collective");
  if (/eski|serverold/.test(url)) return fail("server_old");
  if (/yeni|appold/.test(url)) return fail("app_old");
  if (/satis|hosted/.test(url) || url === OFFICIAL_URL) return { ok: true, checkout: "hosted", error: null };
  if (/kapali|unavailable/.test(url)) return { ok: true, checkout: "unavailable", error: null };
  return { ok: true, checkout: "internal", error: null };
}
const PREVIEW_ANNOUNCEMENTS = [
  { id: 901, title: { tr: "Planlı bakım", en: "Planned maintenance" }, body: { tr: "Cumartesi 03:00–04:00 arasında kısa bir bakım yapılacak; bu sürede sync bekletilir, ücret işlemez.", en: "A short maintenance runs on Saturday 03:00–04:00; sync waits meanwhile and nothing is charged." }, starts_at: Date.now() - 3_600_000, ends_at: Date.now() + 4 * day },
  { id: 902, title: { tr: "Endeks ve trafik fiyatları değişiyor", en: "Index and traffic prices are changing" }, body: { tr: "Endeks depolaması GB başına aylık 5, trafik GB başına 5 kredi olacak. Mevcut kopyalar için yeni fiyat 30 gün sonra geçerli; o güne kadar bugünkü fiyat işler ve kredi ekranındaki tahminler yeni fiyata göre güncellenir.", en: "Index storage becomes 5 per GB a month and traffic 5 credits per GB. For existing copies the new price takes effect in 30 days; until then today's price applies and the estimates on the credits screen follow the new price." }, starts_at: Date.now() - 2 * day, ends_at: null },
  { id: 903, title: { tr: "Duyuru: güvenlik", en: "Notice: security" }, body: { tr: "Kurtarma e-postanı güncel tut.", en: "Keep your recovery email up to date." }, starts_at: Date.now() - 9 * day, ends_at: null },
  { id: 904, title: { tr: "Yeni arama sayfası", en: "A new search page" }, body: { tr: "Collective aramasında sonuçlar artık sayfa sayfa gelir.", en: "Collective search results now come in pages." }, starts_at: Date.now() - 12 * day, ends_at: null },
];
let blocked: { opens: number; micro: number }[] = [];
let matureMicro = 0;
let payoutAccount: CollectivePayoutAccountStatus = (params.get("payout") as CollectivePayoutAccountStatus | null) ?? "missing";
const payoutProvider: CollectivePayoutProvider = (params.get("payouts") as CollectivePayoutProvider | null) ?? "simulated";
let payouts: CollectivePayout[] = [];

function earningsSplit() {
  const now = Date.now();
  for (const b of blocked.filter((x) => x.opens <= now)) matureMicro += b.micro;
  blocked = blocked.filter((x) => x.opens > now);
  let blockedMicro = blocked.reduce((sum, b) => sum + b.micro, 0);
  let withdrawable = matureMicro;
  let purchased = balanceMicro - withdrawable - blockedMicro;
  if (purchased < 0) {
    const taken = Math.min(withdrawable, -purchased);
    withdrawable -= taken;
    purchased += taken;
  }
  if (purchased < 0) {
    const taken = Math.min(blockedMicro, -purchased);
    blockedMicro -= taken;
    purchased += taken;
  }
  const next = blocked.length ? Math.min(...blocked.map((b) => b.opens)) : null;
  return { purchasedMicro: purchased, withdrawableMicro: withdrawable, blockedMicro, nextReleaseAt: next, nextReleaseMicro: next === null ? 0 : blocked.filter((b) => b.opens === next).reduce((sum, b) => sum + b.micro, 0) };
}

const bare = (micro: number): CollectiveBalance => ({ balanceMicro: micro, reservedMicro: 0, availableMicro: micro, copies: 0, bytes: 0, indexBytes: 0, purchasedMicro: micro, withdrawableMicro: 0, blockedMicro: 0, nextReleaseAt: null, nextReleaseMicro: 0, giftMicro: 0, giftReservedMicro: 0 });

const balance = (): CollectiveBalance => {
  const others = ledger.some((e) => e.copy === OTHER_COPY) ? 1 : 0;
  const own = status.started ? 1 : 0;
  return { balanceMicro: balanceMicro + giftMicro, reservedMicro, availableMicro: balanceMicro + giftMicro - reservedMicro, copies: own + others, bytes: own * status.bytes + others * 2_400_000_000, indexBytes: own * 12_000_000, ...earningsSplit(), giftMicro, giftReservedMicro: 0 };
};

async function payoutMessage(key: string): Promise<{ code: string; message: string }> {
  const core = language() === "tr" ? (await import("../../src-tauri/locales/tr/core.json")).default : (await import("../../src-tauri/locales/en/core.json")).default;
  const text = (core.collective.payouts as Record<string, string>)[key] ?? key;
  return { code: "validation", message: text.replace("{rules.earning_block_days}", String(RULES.earningBlockDays)) };
}

async function coreError(key: string): Promise<string> {
  const core = language() === "tr" ? (await import("../../src-tauri/locales/tr/core.json")).default : (await import("../../src-tauri/locales/en/core.json")).default;
  return (core.collective.errors as Record<string, string>)[key] ?? key;
}

function payoutQuote(creditsMicro: number) {
  const gross = Math.floor((creditsMicro * RULES.payoutMicroUsdPerCredit) / MICRO / 10_000);
  const fee = Math.ceil((gross * 25) / 10_000) + 25;
  return { creditsMicro, rateMicroUsd: RULES.payoutMicroUsdPerCredit, grossCents: gross, feeCents: fee, netCents: gross - fee, expiresAt: Date.now() + RULES.quoteMinutes * 60_000 };
}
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
    if (i === 6) entries.unshift({ at: now - i * day, kind: "reservation", amountMicro: -45 * MICRO, copy: profile, offer: "f7".repeat(16), person: "Deniz Kaya" });
    if (i === 3) {
      entries.unshift({ at: now - i * day, kind: "reservation", amountMicro: 45 * MICRO, copy: profile, offer: "f7".repeat(16), person: "Deniz Kaya" });
      entries.unshift({ at: now - i * day + 1, kind: "offer", amountMicro: -45 * MICRO, copy: profile, offer: "f7".repeat(16), person: "Deniz Kaya" });
    }
    if (i === 2) entries.unshift({ at: now - i * day, kind: "earning", amountMicro: 96 * MICRO, copy: profile, offer: "f8".repeat(16), person: "Ayşe Demir" });
    if (i % 4 === 2) {
      const price = (20 + (i % 5) * 5) * MICRO;
      entries.unshift({ at: now - i * day - 1_800_000, kind: "earning", amountMicro: price, copy: profile });
      entries.unshift({ at: now - i * day - 1_799_000, kind: "commission", amountMicro: -(price * (100 - RULES.ownerSharePercent)) / 100, copy: profile });
      const share = (price * RULES.ownerSharePercent) / 100;
      if (i > RULES.earningBlockDays) matureMicro += share;
      else blocked.push({ opens: now - i * day - 1_800_000 + RULES.earningBlockDays * day, micro: share });
    }
  }
  ledger = previewCheckout === "internal" ? [{ at: now - 3 * 3_600_000, kind: "correction", amountMicro: 250 * MICRO, copy: null }, ...entries.map((e): CollectiveLedgerItem => (e.kind === "purchase" ? { ...e, kind: "correction" } : e))] : entries;
  balanceMicro = ledger.reduce((sum, e) => sum + e.amountMicro, 0);
  const many = params.has("many");
  payouts = Array.from({ length: Number(params.get("payouts_n")) || (many ? 1000 : 2) }, (_, i) => {
    const q = payoutQuote((10 + (i % 7) * 5) * MICRO);
    const at = now - (i + 1) * (many ? 3_600_000 : 14 * day);
    return { id: (i + 4096).toString(16).padStart(32, "0"), creditsMicro: q.creditsMicro, grossCents: q.grossCents, feeCents: q.feeCents, netCents: q.netCents, status: i === 0 ? "requested" : i % 9 === 4 ? "failed" : i % 11 === 7 ? "rejected" : "paid", createdAt: at, completedAt: i === 0 ? null : at + 2 * 3_600_000, reason: i % 11 === 7 ? t.collective.withdraw.previewReason : null };
  });
  if (params.get("earnings") === "debt") {
    ledger.unshift({ at: now - day, kind: "chargeback", amountMicro: -(balanceMicro + 140 * MICRO), copy: null });
    balanceMicro = -140 * MICRO;
  }
}

const PACKAGES = [
  { id: "credits-500", credits: 500, priceCents: 4490, currency: "USD" },
  { id: "credits-1000", credits: 1000, priceCents: 7990, currency: "USD" },
  { id: "credits-2000", credits: 2000, priceCents: 14990, currency: "USD" },
];
const purchases = new Map<string, { package: (typeof PACKAGES)[number]; status: "pending" | "paid" | "failed"; key: string | null; declined: "card" | "three_d_secure" | null }>();

function purchase(pkg: string, key: string | null) {
  const found = PACKAGES.find((p) => p.id === pkg) ?? PACKAGES[0];
  const id = Math.random().toString(16).slice(2).padEnd(32, "0").slice(0, 32);
  purchases.set(id, { package: found, status: "pending", key, declined: null });
  return { id, status: "pending", package: found, checkoutUrl: null, declined: null };
}

const GIFT_MICRO = 25 * MICRO;
const redeemedGifts = new Set<string>();

async function redeemGift(code: string, key: string | null) {
  await sleep(params.has("slow") ? 60_000 : 450);
  const canonical = normalizeGiftCode(code);
  const refusal = params.get("gift");
  if (!canonical || refusal === "invalid") throw { code: "validation", message: await coreError("gift_code_invalid") };
  if (refusal) throw { code: "validation", message: await coreError(`gift_code_${refusal}`) };
  if (redeemedGifts.has(canonical)) throw { code: "validation", message: await coreError("gift_code_redeemed") };
  redeemedGifts.add(canonical);
  if (key && key === status.waitingKey) {
    waitingMicro += GIFT_MICRO;
    return { creditsMicro: GIFT_MICRO, balance: balance() };
  }
  giftMicro += GIFT_MICRO;
  ledger.unshift({ at: Date.now(), kind: "gift", amountMicro: GIFT_MICRO, copy: null });
  return { creditsMicro: GIFT_MICRO, balance: balance() };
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

const previewEngraved = ["done", "stale"].includes(new URLSearchParams(window.location.search).get("engrave") ?? "");
const preset = (kind: Specter["kind"]): Specter => ({ id: kind, kind, name: null, description: null, fields: [], mode: kind === "legacy" ? null : "soft", on: false, priceMicro: 0, everyone: false, people: [], workspace: false, card: kind === "legacy" || previewEngraved });
const book: SpecterBook = { paused: false, specters: (["legacy", "bond", "expert", "probe"] as const).map(preset).map((x) => (x.kind === "bond" && new URLSearchParams(window.location.search).get("specters") === "nobody" ? { ...x, on: true, card: true } : x)), maxCustom: 16, maxNameChars: 40, priceStepMicro: 10_000, workspaceSupported: true };
if (new URLSearchParams(window.location.search).has("many")) {
  const bond = book.specters.find((x) => x.kind === "bond");
  if (bond) bond.people = Array.from({ length: 1000 }, (_, i) => ({ id: (i + 8192).toString(16).padStart(8, "0").repeat(4), priceMicro: null }));
}
const hidden = new Set<string>();
let schema: SpecterSchema | null = null;

async function loadSchema(): Promise<SpecterSchema> {
  if (schema) return schema;
  const raw = (await import("../../src-tauri/engrave/schema.json")).default as { sections: { title: { tr: string; en: string }; fields: { id: number; label: { tr: string; en: string }; note?: { tr: string; en: string } }[] }[] };
  const presets = (await import("../../src-tauri/engrave/specters.json")).default as { bond: number[]; expert: number[]; probe: number[] };
  const counters: Record<string, number> = {};
  const sections = raw.sections.map((section, i) => {
    const part = (section as unknown as { part: string }).part;
    counters[part] = (counters[part] ?? 0) + 1;
    return { key: `${part}.${String(counters[part]).padStart(2, "0")}` || String(i), title: section.title, fields: section.fields.map((f) => ({ id: f.id, label: f.label, note: f.note ?? null })) };
  });
  schema = { sections, presets: { legacy: sections.flatMap((s) => s.fields.map((f) => f.id)), bond: presets.bond, expert: presets.expert, probe: presets.probe } };
  return schema;
}

const PEOPLE: Record<string, { name: string; photo: string | null }> = {};
const NAMES = ["Elif Kaya", "Mert Demir", "Selin Arslan", "Can Yıldız", "Zeynep Şahin"];

export function previewSpecterGate(id: string): { legacy: boolean; workspace: boolean } | null {
  const found = book.specters.find((x) => x.id === id);
  if (!found) return null;
  return { legacy: found.kind === "legacy", workspace: found.workspace && book.workspaceSupported };
}

async function spectersPreview(cmd: string, args: Record<string, unknown> | undefined): Promise<unknown> {
  const s = await loadSchema();
  const withFields = (): SpecterBook => ({ ...book, specters: book.specters.map((x) => ({ ...x, fields: x.kind === "custom" ? x.fields : s.presets[x.kind as "legacy"] })) });
  const fail = (message: string) => Promise.reject({ code: "validation", message });
  const find = (id: unknown) => book.specters.find((x) => x.id === id);
  switch (cmd) {
    case "specters_get":
      return withFields();
    case "specters_schema":
      return s;
    case "specters_create": {
      const name = String(args?.name ?? "").trim();
      if (!name) return fail("Bir ad yaz.");
      if (book.specters.some((x) => x.name?.toLowerCase() === name.toLowerCase())) return fail("Bu adda bir Specter zaten var.");
      book.specters.push({ id: Math.random().toString(16).slice(2).padEnd(32, "0").slice(0, 32), kind: "custom", name, description: String(args?.description ?? "").trim() || null, fields: (args?.fields as number[]) ?? [], mode: (args?.mode as Specter["mode"]) ?? "soft", on: false, priceMicro: 0, everyone: false, people: [], workspace: false, card: false });
      return withFields();
    }
    case "specters_delete":
      book.specters = book.specters.filter((x) => x.id !== args?.id || x.kind !== "custom");
      return withFields();
    case "specters_update": {
      const target = find(args?.id);
      if (target) Object.assign(target, args?.patch ?? {});
      return withFields();
    }
    case "specters_sanctions":
      return new URLSearchParams(window.location.search).get("sanction") === "1" ? { locks: [{ specter: "expert", reason: "Sahte uzmanlık iddiası doğrulandı." }], suspension: { until: Date.now() + 9 * 86_400_000, reason: "Taciz şikâyeti inceleniyor." } } : { locks: [], suspension: null };
    case "specters_set_paused":
      book.paused = Boolean(args?.paused);
      return withFields();
    case "specters_set_on": {
      const target = find(args?.id);
      if (target && args?.on && (!status.started || !target.card)) return fail(!status.started ? "Önce Cloud Sync'i başlat." : "Bu Specter'ın kartı henüz yazılmadı.");
      if (target) target.on = Boolean(args?.on);
      return withFields();
    }
    case "specters_readiness": {
      const target = find(args?.id);
      return { started: status.started, tagging: new URLSearchParams(window.location.search).get("tagging") !== "missing", connection: null, engraved: true, card: target?.card ?? false };
    }
    case "specters_lookup": {
      const id = String(args?.id ?? "").trim().toLowerCase();
      if (!/^[0-9a-f]{32}$/.test(id)) return fail("Bu bir BlackShard ID'si değil.");
      if (id.startsWith("0000")) return fail("Collective'de bu ID'de bir profil yok.");
      PEOPLE[id] ??= { name: NAMES[Object.keys(PEOPLE).length % NAMES.length], photo: null };
      return { id, ...PEOPLE[id] };
    }
    case "specters_card": {
      const target = find(args?.id);
      if (!target?.card) return null;
      if (new URLSearchParams(window.location.search).get("card") === "blank") return "";
      const name = target.kind === "custom" ? target.name : target.kind[0].toUpperCase() + target.kind.slice(1);
      return `## Kimlik, Aile Kökeni ve Yaşam Öyküsü\n\n### Kimlik ve aidiyet\n\n- **Diller:** Türkçe ana dilin; İngilizceyi iş için akıcı konuşursun.\n\n## İş ve Kariyer\n\n### İş ve kariyer\n\n- **Şu anki iş:** 2024'ten beri bir yazılım şirketinde ekip lideri olarak çalışıyorsun.\n- **Çalışma biçimi:**\n  - Sabahları derin işe, öğleden sonraları toplantılara ayırırsın.\n  - Yazılı ve kısa iletişimi seversin.\n\n_${name}_`;
    }
    case "specters_pricing_guide":
    case "specters_set_pricing_guide": {
      const template = language() === "tr" ? guideTr : guideEn;
      const id = String(args?.id ?? "");
      if (cmd === "specters_set_pricing_guide") {
        const text = typeof args?.text === "string" ? args.text : null;
        if (text === null || text.trim() === "" || text.trim() === guideTr.trim() || text.trim() === guideEn.trim()) guides.delete(id);
        else guides.set(id, text);
      }
      const custom = guides.get(id);
      return { text: custom ?? template, custom: custom !== undefined, template };
    }
    case "specters_hidden":
      return [...hidden].sort();
    case "specters_set_hidden":
      if (args?.hidden) hidden.add(String(args?.recordKey));
      else hidden.delete(String(args?.recordKey));
      return [...hidden].sort();
    default:
      return NOT_COLLECTIVE;
  }
}

export async function collectivePreview(cmd: string, args: Record<string, unknown> | undefined, emit: (event: string, payload: unknown) => void, profileId: () => string, adopt: (name: string, password: string) => Profile): Promise<unknown> {
  if ((previewSynced || params.has("funds")) && ledger.length === 0) seedLedger(profileId());
  if (cmd.startsWith("specters_")) return spectersPreview(cmd, args);
  switch (cmd) {
    case "collective_status":
      if (params.get("lasterror") && !status.lastError) status.lastError = await coreError(String(params.get("lasterror")));
      return { ...status };
    case "collective_notices":
      return { maintenance: null, announcements: PREVIEW_ANNOUNCEMENTS.slice(0, Number(params.get("announcements")) || 0), supportAddress: null };
    case "collective_prices":
      return { storageMonthMicroPerGb: MICRO, serverShareMonthMicro: 30 * MICRO, trafficMicroPerGb: 4 * MICRO, reservationMicroPerGb: 3 * MICRO, indexMonthMicroPerGb: 4 * MICRO, indexReservationMicroPerGb: 12 * MICRO, indexDiskPpm: 1_400_000 };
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
    case "collective_gift_redeem":
    case "collective_open_gift_redeem":
      return redeemGift(String(args?.code ?? ""), args?.key ? String(args.key) : null);
    case "collective_packages":
      return { packages: previewCheckout === "internal" ? [] : PACKAGES, checkout: previewCheckout, customAmounts: previewCheckout !== "internal" };
    case "collective_server_get":
      return { ...previewServer, lockedBySync: [...previewServer.lockedBySync] };
    case "collective_server_test": {
      await sleep(params.has("slow") ? 60_000 : 700);
      return args?.versionOnly ? healthOf() : testServer(String(args?.url ?? "").trim().replace(/\/+$/, ""));
    }
    case "collective_server_set": {
      await sleep(params.has("slowsave") ? 60_000 : 300);
      const url = args?.url ? String(args.url).trim().replace(/\/+$/, "") : null;
      previewServer = { ...previewServer, url: url ?? previewServer.defaultUrl, source: url ? "user" : previewServer.defaultUrl ? "default" : "none" };
      status.configured = previewServer.url !== null;
      return { ...previewServer };
    }
    case "collective_purchase":
    case "collective_open_purchase":
      return purchase(String(args?.package), args?.key ? String(args.key) : null);
    case "collective_purchase_status":
    case "collective_simulate_payment": {
      const found = purchases.get(String(args?.id));
      if (!found) return NOT_COLLECTIVE;
      if (cmd === "collective_simulate_payment" && found.status === "pending") {
        found.status = args?.approve && args?.authenticated ? "paid" : "failed";
        found.declined = found.status === "paid" ? null : args?.approve ? "three_d_secure" : "card";
        if (found.status === "paid" && found.key && found.key === status.waitingKey) waitingMicro += found.package.credits * MICRO;
        else if (found.status === "paid") credit(found.package.credits * MICRO);
      }
      return { id: args?.id, status: found.status, package: found.package, checkoutUrl: null, declined: found.declined };
    }
    case "collective_start":
      if (params.get("starterror")) throw { code: "validation", message: await coreError(String(params.get("starterror"))) };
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
        for (const x of book.specters) x.on = false;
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
      if (new URLSearchParams(window.location.search).has("many")) return Array.from({ length: 23 }, (_, i) => ({ keyId: (i + 16).toString(16).padStart(2, "0").repeat(32), creditKey: `BSC-${(1000 + i).toString(36).toUpperCase()}Q-2LMX-T5ZD-K7NB-9VHC-4EYP`, balance: bare((i + 1) * MICRO), inThisProfile: i === 0 }));
      return [
        { keyId: "a1".repeat(32), creditKey: status.creditKey ?? PREVIEW_KEY, balance: balance(), inThisProfile: status.creditKey !== null },
        { keyId: "b2".repeat(32), creditKey: "BSC-R8QW-2LMX-T5ZD-K7NB-9VHC-4EYP", balance: bare(42 * MICRO), inThisProfile: false },
      ];
    case "collective_recovery_use":
      status.creditKey = PREVIEW_KEY;
      if (ledger.length === 0) seedLedger(profileId());
      return { key: PREVIEW_KEY, waiting: false };
    case "collective_payouts": {
      const offset = Number(args?.offset ?? 0);
      const items = payouts.slice(offset, offset + PAYOUT_PAGE);
      return { provider: payoutProvider, account: payoutAccount, onboardingUrl: null, rateMicroUsd: RULES.payoutMicroUsdPerCredit, items, total: payouts.length, nextOffset: offset + PAYOUT_PAGE < payouts.length ? offset + PAYOUT_PAGE : null, pageSize: PAYOUT_PAGE };
    }
    case "collective_payout_account":
      if (payoutAccount !== "ready") payoutAccount = "pending";
      if (payoutProvider === "hosted") setTimeout(() => (payoutAccount = "ready"), 4000);
      return { status: payoutAccount, onboardingUrl: payoutProvider === "hosted" ? "https://payouts.example.invalid/onboarding" : null };
    case "collective_simulate_payout_account":
      payoutAccount = args?.approve ? "ready" : "declined";
      return { status: payoutAccount, onboardingUrl: null };
    case "collective_payout_quote":
    case "collective_withdraw": {
      const micro = Number(args?.creditsMicro ?? 0);
      const split = balance();
      if (payoutAccount !== "ready") return Promise.reject(await payoutMessage("account_missing"));
      if (balanceMicro <= 0 || micro <= 0 || micro > split.withdrawableMicro) return Promise.reject(await payoutMessage("insufficient"));
      const q = payoutQuote(micro);
      if (q.netCents <= 0) return Promise.reject(await payoutMessage("below_fee"));
      if (cmd === "collective_payout_quote") return q;
      if (Number(args?.netCents) !== q.netCents) return Promise.reject(await payoutMessage("quote_changed"));
      matureMicro -= micro;
      balanceMicro -= micro;
      ledger.unshift({ at: Date.now(), kind: "withdrawal", amountMicro: -micro, copy: null });
      const payout: CollectivePayout = { id: Math.random().toString(16).slice(2).padEnd(32, "0").slice(0, 32), creditsMicro: micro, grossCents: q.grossCents, feeCents: q.feeCents, netCents: q.netCents, status: "requested", createdAt: Date.now(), completedAt: null };
      payouts.unshift(payout);
      return payout;
    }
    case "collective_simulate_mature":
      for (const b of blocked) b.opens = Date.now() - 1;
      return undefined;
    case "collective_payout_status":
      return payouts.find((p) => p.id === args?.id) ?? NOT_COLLECTIVE;
    case "collective_simulate_payout": {
      const found = payouts.find((p) => p.id === args?.id);
      if (!found || found.status !== "pending") return Promise.reject(await payoutMessage("not_permitted"));
      found.status = args?.paid ? "paid" : "failed";
      found.completedAt = Date.now();
      if (!args?.paid) {
        matureMicro += found.creditsMicro;
        balanceMicro += found.creditsMicro;
        ledger.unshift({ at: Date.now(), kind: "withdrawal_returned", amountMicro: found.creditsMicro, copy: null });
      }
      return undefined;
    }
    case "collective_recovery_rotate": {
      const renewed = "BSC-W4NE-W7KE-Y2RE-NEW3-D9XA-5TQM";
      status.creditKey = renewed;
      ledger.unshift({ at: Date.now(), kind: "transfer", amountMicro: balanceMicro, copy: null });
      return { key: renewed, adopted: true, adoptError: null, balance: balance() };
    }
    default:
      return NOT_COLLECTIVE;
  }
}
