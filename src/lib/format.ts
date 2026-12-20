import { locale, t } from "@/i18n";
import { MICRO_PER_CREDIT } from "@/lib/rules.generated";

const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

function numberFormat(key: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const id = `n:${locale()}:${key}`;
  let f = cache.get(id) as Intl.NumberFormat | undefined;
  if (!f) {
    f = new Intl.NumberFormat(locale(), options);
    cache.set(id, f);
  }
  return f;
}

function dateFormat(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const id = `d:${locale()}:${key}`;
  let f = cache.get(id) as Intl.DateTimeFormat | undefined;
  if (!f) {
    f = new Intl.DateTimeFormat(locale(), options);
    cache.set(id, f);
  }
  return f;
}

const lead = (): "2-digit" | "numeric" => (locale().startsWith("tr") ? "2-digit" : "numeric");

const decimal = () => numberFormat("decimal", { maximumFractionDigits: 1 });
const integer = () => numberFormat("integer", { maximumFractionDigits: 0 });

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatTotalDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return t.format.hoursMinutes(integer().format(h), String(m));
  if (m > 0) return t.format.minutesSeconds(String(m), s.toString().padStart(2, "0"));
  return t.format.seconds(String(s));
}

export function formatSpeed(audioMs: number, processingMs: number): string {
  if (processingMs <= 0 || audioMs <= 0) return "—";
  return `${decimal().format(audioMs / processingMs)}×`;
}

export function formatDecimal(n: number): string {
  return decimal().format(n);
}

export function formatInteger(n: number): string {
  return integer().format(n);
}

export function formatCredits(micro: number): string {
  return numberFormat("credits", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(micro / MICRO_PER_CREDIT);
}

export function formatLedgerCredits(micro: number): string {
  const credits = Math.abs(micro) / MICRO_PER_CREDIT;
  if (credits > 0 && credits < 0.01) return numberFormat("credits-small", { maximumSignificantDigits: 2 }).format(credits);
  return formatCredits(Math.abs(micro));
}

export function formatDateTime(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return sameYear
    ? dateFormat("dateTime", { day: lead(), month: "short", hour: lead(), minute: "2-digit" }).format(date)
    : dateFormat("dateTimeYear", { day: lead(), month: "short", year: "numeric", hour: lead(), minute: "2-digit" }).format(date);
}

export function formatMonthYear(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  return dateFormat("monthYear", { month: "long", year: "numeric" }).format(new Date(ms));
}

export function formatMemoryDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso || "—";
  return t.format.date(match[1], match[2], match[3]);
}

export function formatCalendarDate(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  const d = new Date(ms);
  return t.format.date(String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0"));
}

export function formatPercent(value: number): string {
  return numberFormat("percent", { style: "percent", maximumFractionDigits: 0 }).format(Number.isFinite(value) ? Math.max(0, Math.min(100, value)) / 100 : 0);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return `${integer().format(0)} KB`;
  const kb = Math.max(1, Math.round(bytes / 1024));
  if (kb < 1024) return `${integer().format(kb)} KB`;
  const mb = Math.round(bytes / (1024 * 1024));
  if (mb < 1024) return `${integer().format(mb)} MB`;
  return `${numberFormat("gb", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(bytes / (1024 * 1024 * 1024))} GB`;
}

export function formatRelative(ms: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - ms) / 1000));
  if (seconds < 10) return t.format.justNow;
  if (seconds < 60) return t.format.secondsAgo(String(seconds));
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t.format.minutesAgo(String(minutes));
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t.format.hoursAgo(String(hours));
  return formatDateTime(ms);
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
