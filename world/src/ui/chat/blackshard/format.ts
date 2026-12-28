import { locale } from "./i18n";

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
