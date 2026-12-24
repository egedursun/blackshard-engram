import type { ActivityPage, ActivityQuery } from "../protocol";
import { say, type Lang } from "./words";

export const PAGE = 20;

export type Filters = {
  query: string;
  kind: string;
  actor: string;
  source: string;
  status: string;
  forced: "" | "true" | "false";
  name: string;
  item: string;
  sort: string;
  from: string;
  to: string;
  offset: number;
  idle: boolean;
};

export function blank(): Filters {
  return { query: "", kind: "", actor: "", source: "", status: "", forced: "", name: "", item: "", sort: "", from: "", to: "", offset: 0, idle: false };
}

function isoOf(local: string): string | undefined {
  if (!local) return undefined;
  const t = new Date(local).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
}

export function queryOf(f: Filters): ActivityQuery {
  const q: ActivityQuery = { offset: f.offset, limit: PAGE };
  const text = f.query.trim();
  if (text) q.query = text;
  if (f.idle) {
    q.kind = "leisure";
    q.source = "self";
    q.forced = false;
  } else {
    if (f.kind) q.kind = f.kind;
    if (f.source) q.source = f.source;
    if (f.forced) q.forced = f.forced === "true";
  }
  if (f.name) q.names = [f.name];
  if (f.item) q.items = [f.item];
  if (f.actor) q.actor = f.actor;
  if (f.status) q.status = f.status;
  if (f.sort && (f.sort !== "relevance" || text)) q.sort = f.sort;
  const from = isoOf(f.from);
  const to = isoOf(f.to);
  if (from) q.from = from;
  if (to) q.to = to;
  return q;
}

export function searchOf(q: ActivityQuery): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === "") continue;
    p.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function span(ms: number, lang: Lang): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} ${say("seconds", lang)}`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} ${say("minutes", lang)} ${s % 60} ${say("seconds", lang)}` : `${m} ${say("minutes", lang)}`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} ${say("hours", lang)} ${m % 60} ${say("minutes", lang)}` : `${h} ${say("hours", lang)}`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} ${say("days", lang)} ${h % 24} ${say("hours", lang)}` : `${d} ${say("days", lang)}`;
}

export function took(started: number, ended: number | null, lang: Lang): string {
  return ended === null ? say("running", lang) : span(ended - started, lang);
}

export const SHORTEST_SHOWN_MS = 1000;

export function tookShown(started: number, ended: number | null, lang: Lang): string | null {
  if (ended === null || ended - started < SHORTEST_SHOWN_MS) return null;
  return span(ended - started, lang);
}

export function clock(ms: number, lang: Lang, timeZone?: string): string {
  return new Intl.DateTimeFormat(lang === "tr" ? "tr-TR" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone,
  }).format(new Date(ms));
}

export function pageLabel(page: ActivityPage): string {
  if (page.total === 0) return "0 / 0";
  const first = page.offset + 1;
  const last = page.offset + page.records.length;
  return `${first}–${last} / ${page.total}`;
}

export function prevOffset(page: ActivityPage): number | null {
  return page.offset > 0 ? Math.max(0, page.offset - PAGE) : null;
}

export function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export function falls(minutes: number, lang: Lang): string {
  return span(minutes * 60_000, lang);
}

export function oneLine(text: string | null, max = 140): string {
  if (!text) return "";
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
