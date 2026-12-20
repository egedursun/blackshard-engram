import { t } from "@/i18n";

export type MemoKey = "who" | "pending" | "requests" | "happened" | "details" | "decisions" | "answered" | "unverified" | "tone";

export interface MemoSection {
  key: MemoKey | null;
  title: string;
  items: string[];
}

const RAW_ID = /^[0-9a-f]{32}$/i;
const ID_ANYWHERE = /\b[0-9a-f]{32}\b/gi;
const ID_ASIDE = /\s*\((?:id|kimli[gğ]i|kimlik|engram id)\s*[:：]?\s*"?[0-9a-f]{32}"?\)/gi;

const HEADERS: Record<MemoKey, string[]> = {
  who: ["konuştuğum kişi", "konustugum kisi", "the person i talked with", "person i'm talking to", "person i am talking to", "who i talked with", "speaker"],
  pending: ["bekleyen", "pending"],
  requests: ["istekleri ve kuralları", "their requests and rules", "requests and rules"],
  happened: ["olanlar", "what happened", "summary", "özet"],
  details: ["önemli ayrıntılar", "important details"],
  decisions: ["kararlar ve sözlerim", "decisions and my promises", "decisions and promises"],
  answered: ["cevaplanan sorular", "answered questions"],
  unverified: ["doğrulanmamış", "unverified"],
  tone: ["ton ve duygular", "tone and feelings"],
};

function fold(text: string): string {
  return text.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ı/g, "i").replace(/\s+/g, " ").trim();
}

const KNOWN = new Map<string, MemoKey>(Object.entries(HEADERS).flatMap(([key, names]) => names.map((n) => [fold(n), key as MemoKey] as [string, MemoKey])));

export function isRawId(value: string | null | undefined): boolean {
  return Boolean(value && RAW_ID.test(value.trim()));
}

export function displayName(...names: (string | null | undefined)[]): string {
  for (const name of names) {
    const plain = name?.trim();
    if (plain && !isRawId(plain)) return plain;
  }
  return t.human.someoneViaCollective;
}

export function scrubIds(text: string): string {
  return text.replace(ID_ASIDE, "").replace(ID_ANYWHERE, t.human.someoneViaCollective);
}

export function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*(?:[-*+•]|\d+[.)])\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1");
}

function headerOf(line: string): { key: MemoKey | null; title: string; rest: string } | null {
  const plain = line.replace(/^\s*#{1,6}\s*/, "").replace(/\*\*|__/g, "").trim();
  const m = /^([^:\n]{2,60}?)\s*:\s*(.*)$/.exec(plain);
  if (!m) return null;
  const title = m[1].replace(/\s*\([^)]*\)\s*$/, "").trim();
  const key = KNOWN.get(fold(title)) ?? null;
  if (!key) return null;
  return { key, title, rest: m[2].trim() };
}

export function parseMemo(text: string | null | undefined): MemoSection[] | null {
  if (!text) return null;
  const sections: MemoSection[] = [];
  let current: MemoSection | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const head = headerOf(line);
    if (head) {
      current = { key: head.key, title: head.title, items: [] };
      sections.push(current);
      if (head.rest) current.items.push(clean(head.rest));
      continue;
    }
    const item = clean(line);
    if (!item) continue;
    if (!current) {
      current = { key: null, title: "", items: [] };
      sections.push(current);
    }
    current.items.push(item);
  }
  if (!sections.some((s) => s.key !== null)) return null;
  return sections.filter((s) => s.items.length > 0);
}

function clean(line: string): string {
  return scrubIds(stripMarkdown(line)).replace(/\s+/g, " ").trim();
}

export function sectionTitle(section: MemoSection): string {
  return section.key ? t.human.memo[section.key] : section.title;
}

export function memoPreview(text: string | null | undefined): string | null {
  if (!text || !text.trim()) return null;
  const memo = parseMemo(text);
  if (!memo) {
    const plain = clean(text);
    return plain || null;
  }
  const best = memo.find((s) => s.key === "happened") ?? memo.find((s) => s.key !== "who" && s.key !== null) ?? memo.find((s) => s.key === null);
  const line = best?.items.join(" ").replace(/\s+/g, " ").trim();
  return line || null;
}

export interface Voiced {
  speaker: string | null;
  source: string;
  actor?: string;
}

export function whoLabel(item: Voiced): string {
  if (item.speaker && !isRawId(item.speaker)) return item.speaker;
  if (item.speaker) return t.human.someoneViaCollective;
  if (item.source === "api") return t.human.apiClient;
  if (item.source === "mcp") return t.human.mcpClient;
  if (item.source === "collective") return t.human.someoneViaCollective;
  return t.human.you;
}

export function withLabel(item: Voiced): string {
  const who = whoLabel(item);
  return who === t.human.you ? t.human.withYou : t.human.with(who);
}

export function sourceTag(item: Voiced): string {
  if (item.actor === "proactive") return t.human.sources.proactive;
  return (t.human.sources as Record<string, string>)[item.source] ?? item.source;
}

export function informativeTitle(title: string | null | undefined, names: (string | null | undefined)[]): string | null {
  const plain = (title ?? "").replace(/\s+/g, " ").trim();
  if (!plain || isRawId(plain)) return null;
  if (/\s·\s(mcp|api)$/i.test(plain) || /^(kendiliğinden|on its own)(\s·\s.*)?$/i.test(plain)) return null;
  const folded = fold(plain);
  for (const name of names) {
    if (!name || isRawId(name)) continue;
    const who = fold(name);
    if (!who) continue;
    if (folded === who || folded.includes(who) || who.includes(folded)) return null;
  }
  return scrubIds(stripMarkdown(plain));
}
