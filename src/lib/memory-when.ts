import type { MemoryDto, MemoryPrecision } from "@/lib/api";
import { formatMemoryDate } from "@/lib/format";
import { locale, t } from "@/i18n";

export type Season = "spring" | "summer" | "autumn" | "winter";

export const SEASONS: Season[] = ["spring", "summer", "autumn", "winter"];
export const PRECISIONS: MemoryPrecision[] = ["day", "month", "season", "year", "age", "range"];
export const MAX_AGE = 130;

export type WhenParts =
  | { precision: "day"; date: string }
  | { precision: "month"; year: number; month: number }
  | { precision: "season"; year: number; season: Season }
  | { precision: "year"; year: number }
  | { precision: "age"; from: number; to: number }
  | { precision: "range"; from: number; to: number };

export interface Span {
  from: string;
  to: string;
}

export type MemoryOwners = Record<string, Span & { label: string }>;

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

function iso(y: number, m: number, d: number): string {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

function lastDay(y: number, m: number): number {
  return new Date(y, m, 0).getDate();
}

function validDay(s: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return m >= 1 && m <= 12 && d >= 1 && d <= lastDay(y, m);
}

function year(s: string): number | null {
  if (!/^\d{4}$/.test(s)) return null;
  const y = Number(s);
  return y >= 1800 ? y : null;
}

function age(s: string): number | null {
  if (!/^\d{1,4}$/.test(s)) return null;
  return Number(s);
}

export function parseWhen(raw: string): WhenParts | null {
  const s = raw.trim();
  if (s.startsWith("age:")) {
    const bounds = s.slice(4).split("-");
    if (bounds.length > 2) return null;
    const [a, b = a] = bounds;
    const from = age(a);
    const to = age(b);
    return from !== null && to !== null && from <= to && to <= MAX_AGE ? { precision: "age", from, to } : null;
  }
  if (s.includes("..")) {
    const bounds = s.split("..");
    if (bounds.length !== 2) return null;
    const [a, b] = bounds;
    const from = year(a);
    const to = year(b ?? "");
    return from !== null && to !== null && from < to ? { precision: "range", from, to } : null;
  }
  if (s.length === 4) {
    const y = year(s);
    return y === null ? null : { precision: "year", year: y };
  }
  const dash = s.indexOf("-");
  if (dash !== 4) return null;
  const y = year(s.slice(0, 4));
  const rest = s.slice(5);
  if (y === null) return null;
  if ((SEASONS as string[]).includes(rest)) return { precision: "season", year: y, season: rest as Season };
  if (/^\d{2}$/.test(rest)) {
    const month = Number(rest);
    return month >= 1 && month <= 12 ? { precision: "month", year: y, month } : null;
  }
  return validDay(s) ? { precision: "day", date: s } : null;
}

export function encodeWhen(p: WhenParts): string {
  switch (p.precision) {
    case "day":
      return p.date;
    case "month":
      return `${pad(p.year, 4)}-${pad(p.month)}`;
    case "season":
      return `${pad(p.year, 4)}-${p.season}`;
    case "year":
      return pad(p.year, 4);
    case "age":
      return p.from === p.to ? `age:${p.from}` : `age:${p.from}-${p.to}`;
    case "range":
      return `${pad(p.from, 4)}..${pad(p.to, 4)}`;
  }
}

function addYears(birth: string, years: number): string {
  const [y, m, d] = birth.split("-").map(Number);
  const target = y + years;
  return iso(target, m, Math.min(d, lastDay(target, m)));
}

function dayBefore(s: string): string {
  const [y, m, d] = s.split("-").map(Number);
  const date = new Date(y, m - 1, d - 1);
  return iso(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

function rawSpan(p: WhenParts, birth: string): Span {
  switch (p.precision) {
    case "day":
      return { from: p.date, to: p.date };
    case "month":
      return { from: iso(p.year, p.month, 1), to: iso(p.year, p.month, lastDay(p.year, p.month)) };
    case "season":
      if (p.season === "winter") return { from: iso(p.year - 1, 12, 1), to: iso(p.year, 2, lastDay(p.year, 2)) };
      if (p.season === "spring") return { from: iso(p.year, 3, 1), to: iso(p.year, 5, 31) };
      if (p.season === "summer") return { from: iso(p.year, 6, 1), to: iso(p.year, 8, 31) };
      return { from: iso(p.year, 9, 1), to: iso(p.year, 11, 30) };
    case "year":
      return { from: iso(p.year, 1, 1), to: iso(p.year, 12, 31) };
    case "age":
      return { from: addYears(birth, p.from), to: dayBefore(addYears(birth, p.to + 1)) };
    case "range":
      return { from: iso(p.from, 1, 1), to: iso(p.to, 12, 31) };
  }
}

export type WhenProblem = "invalid" | "future" | "beforeBirth";

export function resolveWhen(spec: string, birth: string, today: string): { span: Span; problem: null } | { span: null; problem: WhenProblem } {
  const parts = parseWhen(spec);
  if (!parts) return { span: null, problem: "invalid" };
  const raw = rawSpan(parts, birth);
  if (raw.from > today) return { span: null, problem: "future" };
  if (raw.to < birth) return { span: null, problem: "beforeBirth" };
  return { span: { from: raw.from < birth ? birth : raw.from, to: raw.to > today ? today : raw.to }, problem: null };
}

export function ageAt(birth: string, day: string): number {
  const [by, bm, bd] = birth.split("-").map(Number);
  const [y, m, d] = day.split("-").map(Number);
  let years = y - by;
  if (m < bm || (m === bm && d < bd)) years -= 1;
  return Math.max(0, years);
}

function monthName(month: number): string {
  return new Intl.DateTimeFormat(locale(), { month: "long" }).format(new Date(2026, month - 1, 1));
}

export function monthNames(): string[] {
  return Array.from({ length: 12 }, (_, i) => monthName(i + 1));
}

function ageLabel(from: number, to: number): string {
  return from === to ? t.memories.when.age(from) : t.memories.when.ages(from, to);
}

export function whenTitle(spec: string): string {
  const p = parseWhen(spec);
  if (p?.precision !== "day") return whenLabel(spec);
  const [y, m, d] = p.date.split("-").map(Number);
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long", year: "numeric" }).format(new Date(y, m - 1, d));
}

export function whenLabel(spec: string): string {
  const p = parseWhen(spec);
  if (!p) return spec || "—";
  switch (p.precision) {
    case "day":
      return formatMemoryDate(p.date);
    case "month":
      return t.memories.when.month(monthName(p.month), p.year);
    case "season":
      return p.season === "winter" ? t.memories.when.winter(p.year - 1, p.year) : t.memories.when.season[p.season](p.year);
    case "year":
      return String(p.year);
    case "age":
      return ageLabel(p.from, p.to);
    case "range":
      return t.memories.when.range(p.from, p.to);
  }
}

export function memoryLabel(m: Pick<MemoryDto, "when">): string {
  return whenLabel(m.when);
}

export function spanContext(spec: string, span: Span, birth: string | null): string | null {
  const p = parseWhen(spec);
  if (!p || p.precision === "day") return null;
  if (p.precision === "age") {
    const a = span.from.slice(0, 4);
    const b = span.to.slice(0, 4);
    return a === b ? a : `${a}–${b}`;
  }
  if (!birth) return null;
  return ageLabel(ageAt(birth, span.from), ageAt(birth, span.to));
}

export function spanText(span: Span): string {
  return span.from === span.to ? formatMemoryDate(span.from) : `${formatMemoryDate(span.from)} – ${formatMemoryDate(span.to)}`;
}

export function seasonOf(month: number, y: number): { season: Season; year: number } {
  if (month >= 3 && month <= 5) return { season: "spring", year: y };
  if (month >= 6 && month <= 8) return { season: "summer", year: y };
  if (month >= 9 && month <= 11) return { season: "autumn", year: y };
  return { season: "winter", year: month === 12 ? y + 1 : y };
}

export function partsFor(precision: MemoryPrecision, anchor: Span, birth: string, today: string): WhenParts {
  const day = anchor.from;
  const [y, m] = day.split("-").map(Number);
  const endYear = Number(anchor.to.slice(0, 4));
  switch (precision) {
    case "day":
      return { precision: "day", date: day };
    case "month":
      return { precision: "month", year: y, month: m };
    case "season":
      return { precision: "season", ...seasonOf(m, y) };
    case "year":
      return { precision: "year", year: y };
    case "age": {
      const a = ageAt(birth, anchor.from);
      const b = Math.max(a, ageAt(birth, anchor.to > today ? today : anchor.to));
      return { precision: "age", from: a, to: b };
    }
    case "range": {
      const thisYear = Number(today.slice(0, 4));
      const from = endYear > y ? y : Math.max(Number(birth.slice(0, 4)), y - 1);
      const to = endYear > y ? endYear : Math.min(thisYear, Math.max(from + 1, y + 1));
      return { precision: "range", from, to: to > from ? to : from + 1 };
    }
  }
}

export function compareMemories(a: Pick<MemoryDto, "dateFrom" | "dateTo" | "createdAt">, b: Pick<MemoryDto, "dateFrom" | "dateTo" | "createdAt">): number {
  return a.dateFrom.localeCompare(b.dateFrom) || a.dateTo.localeCompare(b.dateTo) || a.createdAt - b.createdAt;
}

export function memoryYears(m: Pick<MemoryDto, "dateFrom" | "dateTo">): number[] {
  const a = Number(m.dateFrom.slice(0, 4));
  const b = Number(m.dateTo.slice(0, 4));
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return [];
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

export function overlaps(m: Pick<MemoryDto, "dateFrom" | "dateTo">, from: string, to: string): boolean {
  return (!to || m.dateFrom <= to) && (!from || m.dateTo >= from);
}
