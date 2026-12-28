import { locale, t } from "./i18n";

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

function dayOf(input: string | number | Date): Date | null {
  if (input instanceof Date) return Number.isFinite(input.getTime()) ? input : null;
  if (typeof input === "number") return Number.isFinite(input) ? new Date(input) : null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(input);
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const parsed = Date.parse(input);
  return Number.isFinite(parsed) ? new Date(parsed) : null;
}

export function formatInteger(n: number): string {
  return numberFormat("integer", { maximumFractionDigits: 0 }).format(n);
}

export function formatDate(input: string | number | Date): string {
  const date = dayOf(input);
  if (!date) return typeof input === "string" && input ? input : "—";
  return dateFormat("date", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

export function formatMemoryDate(iso: string): string {
  if (!/^(\d{4})-(\d{2})-(\d{2})/.test(iso)) return iso || "—";
  return formatDate(iso);
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return `${formatInteger(0)} KB`;
  const kb = Math.max(1, Math.round(bytes / 1024));
  if (kb < 1024) return `${formatInteger(kb)} KB`;
  const mb = Math.round(bytes / (1024 * 1024));
  if (mb < 1024) return `${formatInteger(mb)} MB`;
  return `${numberFormat("gb", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(bytes / (1024 * 1024 * 1024))} GB`;
}

const lead = (): "2-digit" | "numeric" => (locale().startsWith("tr") ? "2-digit" : "numeric");

export function formatDateTimeFull(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  return dateFormat("dateTimeYear", { day: "numeric", month: "short", year: "numeric", hour: lead(), minute: "2-digit" }).format(new Date(ms));
}

export function formatDateTime(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return sameYear ? dateFormat("dateTime", { day: "numeric", month: "short", hour: lead(), minute: "2-digit" }).format(date) : formatDateTimeFull(ms);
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
