import { safeLink } from "./files";

export interface Hit {
  key: string;
  kind: string;
  title: string | null;
  teller: string | null;
  date: string | null;
  snippet: string | null;
  score: number | null;
}

export interface PhotoHit {
  id: string;
  caption: string | null;
  aiCaption: string | null;
  date: string | null;
  score: number | null;
}

export interface WebHit {
  title: string;
  url: string;
  snippet: string;
  date: string | null;
}

export interface FetchedPage {
  url: string;
  title: string | null;
  total: number | null;
}

export interface Passage {
  name: string;
  offset: number;
  snippet: string;
}

export interface AgentHit {
  id: string;
  kind: string;
  day: string | null;
  person: string | null;
  text: string | null;
}

export interface ImageHit {
  id: string;
  name: string | null;
  caption: string | null;
  person: string | null;
  day: string | null;
  score: number | null;
}

export interface WebSource {
  url: string;
  title: string;
  host: string;
  snippet: string | null;
  date: string | null;
}

export interface StepLike {
  name: string;
  input: string;
  result: string | null;
  status: string;
}

export function parseJson(text: string | null | undefined): unknown {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  const start = /^[[{]/.test(trimmed) ? 0 : trimmed.indexOf("{");
  if (start === -1) return null;
  try {
    return JSON.parse(trimmed.slice(start)) as unknown;
  } catch {
    return null;
  }
}

function object(text: string | null | undefined): Record<string, unknown> | null {
  const value = parseJson(text);
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function clean(snippet: string): string {
  return snippet.replace(/\s+/g, " ").trim();
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v)) : [];
}

function lines(text: string | null): Record<string, unknown>[] {
  return (text ?? "")
    .split("\n")
    .filter((l) => l.trim().startsWith("{"))
    .map((l) => {
      try {
        return JSON.parse(l) as unknown;
      } catch {
        return null;
      }
    })
    .filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v));
}

function webOnly(url: string | null): string | null {
  const safe = safeLink(url);
  return safe && /^https?:\/\//i.test(safe) ? safe : null;
}

function collectQueries(value: unknown, out: string[], depth = 0) {
  if (!value || typeof value !== "object" || depth > 24 || out.length > 64) return;
  if (Array.isArray(value)) {
    value.forEach((v) => collectQueries(v, out, depth + 1));
    return;
  }
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (key === "query" && typeof v === "string") out.push(v);
    else if (key === "record_key" && typeof v === "string") out.push(v);
    else if ((key === "match" || key === "match_phrase" || key === "term") && v && typeof v === "object") {
      for (const inner of Object.values(v as Record<string, unknown>)) {
        if (typeof inner === "string") out.push(inner);
        else collectQueries(inner, out, depth + 1);
      }
    } else collectQueries(v, out, depth + 1);
  }
}

export function inputQueries(_name: string, input: string, _result: string | null = null): string[] {
  const out: string[] = [];
  let parsed: unknown = parseJson(input);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && typeof (parsed as { body?: unknown }).body === "string") {
    const body = (parsed as { body: string }).body.split("\n").filter(Boolean);
    parsed = {
      body: body.map((l) => {
        try {
          return JSON.parse(l) as unknown;
        } catch {
          return null;
        }
      }),
    };
  }
  collectQueries(parsed, out);
  return Array.from(new Set(out.map((q) => q.trim()).filter(Boolean))).slice(0, 12);
}

function toHit(raw: Record<string, unknown>, fallback: string): Hit {
  const src = (raw._source && typeof raw._source === "object" ? raw._source : {}) as Record<string, unknown>;
  const highlight = (raw.highlight && typeof raw.highlight === "object" ? raw.highlight : {}) as Record<string, unknown>;
  const fragment = Object.values(highlight)
    .flatMap((v) => (Array.isArray(v) ? v : []))
    .find((v): v is string => typeof v === "string");
  const content = str(src.content);
  const kind = String(src.kind ?? src.owner_kind ?? "");
  const teller = kind === "anecdote" ? str(src.teller_name) : null;
  const title = kind === "person" ? str(src.name) : kind === "anecdote" ? null : (str(src.title) ?? str(src.user_caption));
  return {
    key: raw._id != null ? String(raw._id) : fallback,
    kind,
    title,
    teller,
    date: str(src.event_date) ?? str(src.taken_on),
    snippet: fragment ? clean(fragment) : content ? clean(content).slice(0, 220) : null,
    score: typeof raw._score === "number" ? raw._score : null,
  };
}

export function isSearchTool(name: string): boolean {
  return name === "SearchIndexTool" || name === "MsearchTool";
}

export function searchHits(name: string, _input: string, result: string | null): Hit[] {
  if (!isSearchTool(name)) return [];
  const r = object(result);
  if (!r) return [];
  const groups = Array.isArray(r.responses) ? records(r.responses) : [r];
  const seen = new Set<string>();
  const out: Hit[] = [];
  groups.forEach((g, gi) => {
    const hits = records(g.hits && typeof g.hits === "object" ? (g.hits as Record<string, unknown>).hits : null);
    hits.forEach((h, hi) => {
      const hit = toHit(h, `${gi}:${hi}`);
      if (!seen.has(hit.key)) {
        seen.add(hit.key);
        out.push(hit);
      }
    });
  });
  return out;
}

function toPhoto(p: Record<string, unknown>): PhotoHit | null {
  if (p.photo_id == null) return null;
  return { id: String(p.photo_id), caption: str(p.user_caption), aiCaption: str(p.ai_caption), date: str(p.taken_on), score: typeof p.score === "number" ? p.score : null };
}

export function photoHits(name: string, _input: string, result: string | null): PhotoHit[] {
  if (!["search_photos", "list_photos", "view_photos"].includes(name)) return [];
  const out = name === "view_photos" ? lines(result).map(toPhoto) : records(object(result)?.photos).map(toPhoto);
  const seen = new Set<string>();
  return out.filter((p): p is PhotoHit => p !== null && !seen.has(p.id) && Boolean(seen.add(p.id)));
}

export function webHits(name: string, _input: string, result: string | null): WebHit[] {
  if (name !== "web_search") return [];
  const seen = new Set<string>();
  return records(object(result)?.results)
    .map((r) => ({ title: str(r.title) ?? "", url: webOnly(str(r.url)) ?? "", snippet: str(r.snippet) ?? "", date: str(r.date) }))
    .filter((r) => r.url && !seen.has(r.url) && Boolean(seen.add(r.url)));
}

export function fetched(name: string, input: string, result: string | null): FetchedPage | null {
  if (name !== "web_fetch") return null;
  const parsed = object(result);
  const url = webOnly(str(parsed?.url) ?? str(object(input)?.url));
  return url ? { url, title: str(parsed?.title), total: typeof parsed?.total_chars === "number" ? parsed.total_chars : null } : null;
}

function joined(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const parts = value.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map(clean);
  return parts.length ? parts.join(" … ") : null;
}

export function passages(name: string, _input: string, result: string | null): Passage[] {
  if (name !== "doc_search") return [];
  const parsed = object(result);
  const current = records(parsed?.results).map((p) => ({ name: str(p.name) ?? "", offset: Number(p.offset) || 0, snippet: joined(p.passages) ?? "" }));
  const legacy = records(parsed?.passages).map((p) => ({ name: str(p.name) ?? "", offset: Number(p.offset) || 0, snippet: str(p.snippet) ?? "" }));
  return current.length ? current : legacy;
}

const SAVES = ["memory_store", "memory_update", "life_save", "life_update", "person_update"];
const RECALLS = ["memory_search", "memory_list", "memory_read", "received_search", "received_list", "received_read"];

export function agentHits(name: string, input: string, result: string | null): AgentHit[] {
  if (SAVES.includes(name)) {
    const parsed = object(result);
    const record = (parsed?.kept ?? parsed?.saved ?? parsed?.updated) as Record<string, unknown> | undefined;
    const given = object(input);
    const content = str(given?.content) ?? str(given?.note);
    if (!record || typeof record !== "object") return [];
    const id = record.record_key ?? record.id;
    if (id == null) return [];
    return [{ id: String(id), kind: String(record.kind ?? "note"), day: str(record.day) ?? str(record.when), person: str(record.with), text: str(record.text) ?? str(record.name) ?? content }];
  }
  if (!RECALLS.includes(name)) return [];
  const parsed = object(result);
  const list = name === "memory_search" || name === "received_search" ? records(parsed?.results) : records(parsed?.records);
  return list
    .filter((r) => r.id != null)
    .map((r) => ({
      id: String(r.id),
      kind: String(r.kind ?? ""),
      day: str(r.day),
      person: str(r.with) ?? (r.kind === "contact" ? str(r.name) : null),
      text: joined(r.passages) ?? str(r.text) ?? str(r.preview) ?? str(r.name) ?? str(r.opening),
    }));
}

function toImage(r: Record<string, unknown>): ImageHit | null {
  if (r.image_id == null) return null;
  return { id: String(r.image_id), name: str(r.name), caption: str(r.ai_caption), person: str(r.shown_by) ?? str(r.sent_by), day: str(r.shown_on) ?? str(r.sent_on), score: typeof r.score === "number" ? r.score : null };
}

export function imageHits(name: string, _input: string, result: string | null): ImageHit[] {
  const out = name === "image_search" || name === "image_list" ? records(object(result)?.images).map(toImage) : name === "image_view" ? lines(result).map(toImage) : [];
  const seen = new Set<string>();
  return out.filter((p): p is ImageHit => p !== null && !seen.has(p.id) && Boolean(seen.add(p.id)));
}

export function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function readableUrl(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

export function sourcesOf(steps: readonly StepLike[]): WebSource[] {
  const seen = new Set<string>();
  const out: WebSource[] = [];
  const add = (s: WebSource) => {
    if (seen.has(s.url)) return;
    seen.add(s.url);
    out.push(s);
  };
  for (const step of steps) {
    if (step.status !== "done") continue;
    if (step.name === "web_search") {
      for (const hit of webHits(step.name, step.input, step.result)) add({ url: hit.url, title: hit.title || host(hit.url), host: host(hit.url), snippet: hit.snippet || null, date: hit.date });
    } else if (step.name === "web_fetch") {
      const page = fetched(step.name, step.input, step.result);
      if (page) add({ url: page.url, title: page.title ?? host(page.url), host: host(page.url), snippet: null, date: null });
    }
  }
  return out;
}

const MISNAMED = /no such tool available|tool not found|unknown tool/i;

function baseName(name: string): string {
  return name.replace(/^mcp__(memory|tools)__/, "").replace(/^(memory|tools)__/, "");
}

export function withoutMisnamed<S extends { name: string; status: string; result: string | null }>(steps: readonly S[]): S[] {
  return steps.filter((step, i) => {
    if (step.status !== "error" || !MISNAMED.test(step.result ?? "")) return true;
    const base = baseName(step.name);
    return !steps.slice(i + 1).some((later) => later.status === "done" && baseName(later.name) === base);
  });
}
