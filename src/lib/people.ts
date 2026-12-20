import type { AnecdoteDto, Photo, PersonDate, PersonInput, PersonRecord } from "@/lib/api";
import { locale } from "@/i18n";

export const EMPTY_PERSON: PersonInput = { name: "", nickname: null, relation: null, title: null, organization: null, description: null, rol: null, yakinlik: null, dates: [], contacts: [] };

export function toInput(p: PersonRecord | PersonInput): PersonInput {
  return { name: p.name, nickname: p.nickname, relation: p.relation, title: p.title, organization: p.organization, description: p.description, rol: p.rol ?? null, yakinlik: p.yakinlik ?? null, dates: p.dates, contacts: p.contacts };
}

export function initialOf(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? first.toLocaleUpperCase(locale()) : "?";
}

export function fold(text: string): string {
  return text
    .toLocaleLowerCase(locale())
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i");
}

export function personHaystack(p: PersonRecord | PersonInput): string {
  return fold(
    [p.name, p.nickname, p.relation, p.title, p.organization, p.description, ...p.contacts.map((c) => c.value), ...p.dates.map((d) => d.label)]
      .filter(Boolean)
      .join(" \u0001 "),
  );
}

export function digits(text: string): string {
  return text.replace(/\D/g, "");
}

export function matchesQuery(haystack: string, rawDigits: string, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const queryDigits = digits(query);
  if (queryDigits.length >= 4 && rawDigits.includes(queryDigits)) return true;
  return words.every((w) => haystack.includes(w));
}

export function photoOf(photos: Photo[], kind: "person" | "anecdote"): Map<string, Photo> {
  const map = new Map<string, Photo>();
  for (const p of photos) if (p.ownerKind === kind && !map.has(p.ownerKey)) map.set(p.ownerKey, p);
  return map;
}

export function compareNames(a: string, b: string): number {
  return a.localeCompare(b, locale(), { sensitivity: "base" });
}

export function subtitle(p: PersonRecord | PersonInput): string {
  const work = [p.title, p.organization].filter(Boolean).join(" · ");
  return [p.relation, p.nickname ? `“${p.nickname}”` : null, work || null].filter(Boolean).join(" · ");
}

function daysInMonth(month: number, year: number | null): number {
  if (month === 2) return year === null || (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function validDate(d: PersonDate): boolean {
  if (d.month < 1 || d.month > 12 || d.day < 1) return false;
  if (d.year !== null && (d.year < 1800 || d.year > 9999)) return false;
  return d.day <= daysInMonth(d.month, d.year);
}

export function formatPersonDate(d: PersonDate): string {
  const sample = new Date(Date.UTC(d.year ?? 2000, d.month - 1, d.day));
  const options: Intl.DateTimeFormatOptions = d.year === null ? { day: "numeric", month: "long", timeZone: "UTC" } : { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" };
  return new Intl.DateTimeFormat(locale(), options).format(sample);
}

export function daysUntil(d: PersonDate, today: Date): number {
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  for (const year of [today.getFullYear(), today.getFullYear() + 1]) {
    const day = Math.min(d.day, daysInMonth(d.month, year));
    const at = Date.UTC(year, d.month - 1, day);
    if (at >= start) return Math.round((at - start) / 86_400_000);
  }
  return 366;
}

export function monthNames(): string[] {
  const fmt = new Intl.DateTimeFormat(locale(), { month: "long", timeZone: "UTC" });
  return Array.from({ length: 12 }, (_, i) => fmt.format(new Date(Date.UTC(2000, i, 1))));
}

export function anecdoteText(a: AnecdoteDto): string {
  return a.editedText ?? a.rawText ?? "";
}

export function sameInput(a: PersonInput, b: PersonInput): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function cleanInput(p: PersonInput): PersonInput {
  const text = (v: string | null) => {
    const s = (v ?? "").replace(/\s+/g, " ").trim();
    return s ? s : null;
  };
  return {
    name: (p.name ?? "").replace(/\s+/g, " ").trim(),
    nickname: text(p.nickname),
    relation: text(p.relation),
    title: text(p.title),
    organization: text(p.organization),
    description: (p.description ?? "").trim() || null,
    rol: p.rol ?? null,
    yakinlik: p.yakinlik ?? null,
    dates: p.dates.map((d) => ({ ...d, label: d.label.replace(/\s+/g, " ").trim() })),
    contacts: p.contacts
      .map((c) => ({ ...c, label: text(c.label), value: c.kind === "address" ? c.value.split("\n").map((l) => l.trim()).filter(Boolean).join("\n") : c.value.replace(/\s+/g, " ").trim() }))
      .filter((c) => c.value),
  };
}

const PEOPLE_CHANGED = "blackshard:people-changed";

export function notifyPeopleChanged() {
  window.dispatchEvent(new Event(PEOPLE_CHANGED));
}

export function onPeopleChanged(handler: () => void): () => void {
  window.addEventListener(PEOPLE_CHANGED, handler);
  return () => window.removeEventListener(PEOPLE_CHANGED, handler);
}
