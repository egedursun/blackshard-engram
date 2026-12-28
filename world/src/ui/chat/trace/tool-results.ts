import { t } from "../blackshard/i18n";
import type { ChatToolBlock } from "../blackshard/api";
import { safeHref, WEB_ONLY } from "../links";

export interface Hit {
  key: string;
  kind: string;
  title: string | null;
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

export function parseJson(text: string | undefined): unknown {
  if (!text) return null;
  const start = text.indexOf("{");
  if (start === -1) return null;
  try {
    return JSON.parse(text.slice(start));
  } catch {
    return null;
  }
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

export function inputQueries(block: ChatToolBlock): string[] {
  const out: string[] = [];
  let input = block.input as Record<string, unknown> | null;
  if (input && typeof input.body === "string") {
    const lines = (input.body as string).split("\n").filter(Boolean);
    input = {
      body: lines.map((l) => {
        try {
          return JSON.parse(l) as unknown;
        } catch {
          return null;
        }
      }),
    };
  }
  collectQueries(input, out);
  return Array.from(new Set(out.map((q) => q.trim()).filter(Boolean))).slice(0, 12);
}

function clean(snippet: string): string {
  return snippet.replace(/\s+/g, " ").trim();
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === "object") : [];
}

function toHit(raw: Record<string, unknown>, fallback: string): Hit {
  const src = (raw._source && typeof raw._source === "object" ? raw._source : {}) as Record<string, unknown>;
  const highlight = (raw.highlight && typeof raw.highlight === "object" ? raw.highlight : {}) as Record<string, unknown>;
  const fragment = Object.values(highlight).flatMap((v) => (Array.isArray(v) ? v : [])).find((v): v is string => typeof v === "string");
  const content = str(src.content);
  const kind = String(src.kind ?? src.owner_kind ?? "");
  const teller = str(src.teller_name);
  const title = kind === "person" ? str(src.name) : kind === "anecdote" ? (teller ? t.people.anecdote.caption(teller) : null) : (str(src.title) ?? str(src.user_caption));
  return {
    key: raw._id != null ? String(raw._id) : fallback,
    kind,
    title,
    date: str(src.event_date) ?? str(src.taken_on),
    snippet: fragment ? clean(fragment) : content ? clean(content).slice(0, 220) : null,
    score: typeof raw._score === "number" ? raw._score : null,
  };
}

export function searchHits(result: unknown): Hit[] {
  if (!result || typeof result !== "object") return [];
  const r = result as Record<string, unknown>;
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

export function photoHits(block: ChatToolBlock): PhotoHit[] {
  const out =
    block.name === "search_photos" || block.name === "list_photos"
      ? records((parseJson(block.result) as { photos?: unknown } | null)?.photos).map(toPhoto)
      : (block.result ?? "")
          .split("\n")
          .filter((l) => l.trim().startsWith("{"))
          .map((l) => {
            try {
              return toPhoto(JSON.parse(l) as Record<string, unknown>);
            } catch {
              return null;
            }
          });
  const seen = new Set<string>();
  return out.filter((p): p is PhotoHit => p !== null && !seen.has(p.id) && Boolean(seen.add(p.id)));
}

export function webHits(block: ChatToolBlock): WebHit[] {
  if (block.name !== "web_search") return [];
  const parsed = parseJson(block.result) as { results?: unknown } | null;
  const seen = new Set<string>();
  return records(parsed?.results)
    .map((r) => ({ title: str(r.title) ?? "", url: safeHref(str(r.url), WEB_ONLY) ?? "", snippet: str(r.snippet) ?? "", date: str(r.date) }))
    .filter((r) => r.url && !seen.has(r.url) && Boolean(seen.add(r.url)));
}

export function fetched(block: ChatToolBlock): { url: string; title: string | null; total: number | null } | null {
  if (block.name !== "web_fetch") return null;
  const parsed = parseJson(block.result) as { url?: unknown; title?: unknown; total_chars?: unknown } | null;
  const input = block.input as { url?: unknown } | null;
  const url = safeHref(str(parsed?.url) ?? str(input?.url), WEB_ONLY);
  return url ? { url, title: str(parsed?.title), total: typeof parsed?.total_chars === "number" ? parsed.total_chars : null } : null;
}

function joined(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const parts = value.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map(clean);
  return parts.length ? parts.join(" … ") : null;
}

export function passages(block: ChatToolBlock): Passage[] {
  if (block.name !== "doc_search") return [];
  const parsed = parseJson(block.result) as { passages?: unknown; results?: unknown } | null;
  const current = records(parsed?.results).map((p) => ({ name: str(p.name) ?? "", offset: Number(p.offset) || 0, snippet: joined(p.passages) ?? "" }));
  const legacy = records(parsed?.passages).map((p) => ({ name: str(p.name) ?? "", offset: Number(p.offset) || 0, snippet: str(p.snippet) ?? "" }));
  return current.length ? current : legacy;
}

export function agentHits(block: ChatToolBlock): AgentHit[] {
  if (["memory_store", "memory_update", "life_save", "life_update", "person_update"].includes(block.name)) {
    const parsed = parseJson(block.result) as { saved?: unknown; updated?: unknown; kept?: unknown } | null;
    const record = (parsed?.kept ?? parsed?.saved ?? parsed?.updated) as Record<string, unknown> | undefined;
    const content = str((block.input as { content?: unknown; note?: unknown } | null)?.content) ?? str((block.input as { note?: unknown } | null)?.note);
    const id = record?.record_key ?? record?.id;
    if (!record || id == null) return [];
    return [{ id: String(id), kind: String(record.kind ?? "note"), day: str(record.day) ?? str(record.when), person: str(record.with), text: str(record.text) ?? str(record.name) ?? content }];
  }
  if (!["memory_search", "memory_list", "memory_read", "received_search", "received_list", "received_read"].includes(block.name)) return [];
  const parsed = parseJson(block.result) as { results?: unknown; records?: unknown } | null;
  const list = block.name === "memory_search" || block.name === "received_search" ? records(parsed?.results) : records(parsed?.records);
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

export function imageHits(block: ChatToolBlock): ImageHit[] {
  const out =
    block.name === "image_search" || block.name === "image_list"
      ? records((parseJson(block.result) as { images?: unknown } | null)?.images).map(toImage)
      : block.name === "image_view"
        ? (block.result ?? "")
            .split("\n")
            .filter((l) => l.trim().startsWith("{"))
            .map((l) => {
              try {
                return toImage(JSON.parse(l) as Record<string, unknown>);
              } catch {
                return null;
              }
            })
        : [];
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

const MISNAMED = /no such tool available|tool not found|unknown tool/i;

function baseName(name: string): string {
  return name.replace(/^mcp__(memory|tools)__/, "").replace(/^(memory|tools)__/, "");
}

export function withoutMisnamed<B extends { type: string }>(blocks: B[]): B[] {
  const tools = blocks.map((b) => (b.type === "tool" ? (b as unknown as ChatToolBlock) : null));
  return blocks.filter((_, i) => {
    const call = tools[i];
    if (!call || call.status !== "error" || !MISNAMED.test(call.result ?? "")) return true;
    const base = baseName(call.name);
    return !tools.slice(i + 1).some((later) => later !== null && later.status === "done" && baseName(later.name) === base);
  });
}
