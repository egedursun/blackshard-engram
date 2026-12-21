import { api, type FormatGroup, type PersonRecord, type SourceKind, type StyleChannel, type StyleTarget, type WritingCategory, type WritingDto, type WritingInput } from "@/lib/api";
import { t } from "@/i18n";
import { isWritingCategory } from "@/lib/writings";

export type DateMode = "none" | "year" | "date";

export interface Source {
  name: string;
  kind: SourceKind;
  format: string;
}

export interface StyleChoice {
  channel: StyleChannel | null;
  target: StyleTarget | null;
}

export interface Form {
  category: WritingCategory | null;
  title: string;
  platform: string;
  dateMode: DateMode;
  year: string;
  date: string;
  body: string;
  links: string[];
  source: Source | null;
  recipients: PersonRecord[] | null;
  style: StyleChoice | null;
}

export const EMPTY_FORM: Form = {
  category: null,
  title: "",
  platform: "",
  dateMode: "none",
  year: "",
  date: "",
  body: "",
  links: [],
  source: null,
  recipients: null,
  style: null,
};
export const MAX_LINKS = 10;
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

let formatsPromise: Promise<FormatGroup[]> | null = null;
export function loadFormats(): Promise<FormatGroup[]> {
  formatsPromise ??= api.importFormats().catch(() => {
    formatsPromise = null;
    return [];
  });
  return formatsPromise;
}

export function draftPrefix(profileId: string): string {
  return `blackshard.writings.draft.${profileId}.`;
}

export function draftKey(profileId: string, writingId: string): string {
  return `${draftPrefix(profileId)}${writingId}`;
}

export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formFromWriting(writing: WritingDto | undefined): Form {
  if (!writing) return EMPTY_FORM;
  const written = writing.writtenOn;
  return {
    category: writing.category,
    title: writing.title ?? "",
    platform: writing.platform ?? "",
    dateMode: !written ? "none" : written.length === 4 ? "year" : "date",
    year: written ? written.slice(0, 4) : "",
    date: written && written.length === 10 ? written : "",
    body: writing.body,
    links: writing.links,
    source:
      writing.sourceName && writing.sourceKind
        ? { name: writing.sourceName, kind: writing.sourceKind, format: writing.sourceFormat ?? "" }
        : null,
    recipients: null,
    style: null,
  };
}

const CHANNELS: readonly string[] = ["chat", "long"];
const TARGETS: readonly string[] = ["self", "public", "recipient"];

function parseRecipients(value: unknown): PersonRecord[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((p): p is PersonRecord => Boolean(p) && typeof p === "object" && typeof (p as PersonRecord).id === "string" && typeof (p as PersonRecord).name === "string");
}

function parseStyle(value: unknown): StyleChoice | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  return {
    channel: typeof v.channel === "string" && CHANNELS.includes(v.channel) ? (v.channel as StyleChannel) : null,
    target: typeof v.target === "string" && TARGETS.includes(v.target) ? (v.target as StyleTarget) : null,
  };
}

export function recipientsMatter(category: WritingCategory | null, target: StyleTarget | null): boolean {
  return category === "mesaj" || category === "mektup" || (category === "diger" && target === "recipient");
}

export function sameRecipients(a: PersonRecord[], b: PersonRecord[]): boolean {
  return a.length === b.length && a.every((p, i) => p.id === b[i].id);
}

export function ownerStyle(writing: WritingDto | undefined): StyleChoice {
  return writing?.styleBy === "owner" ? { channel: writing.styleChannel ?? null, target: writing.styleTarget ?? null } : { channel: null, target: null };
}

export function shownStyle(form: Form, writing: WritingDto | undefined): StyleChoice {
  return form.style ?? { channel: writing?.styleChannel ?? null, target: writing?.styleTarget ?? null };
}

export function styleChanged(form: Form, writing: WritingDto | undefined): boolean {
  if (form.style === null || form.category !== "diger") return false;
  const saved = ownerStyle(writing);
  return form.style.channel !== saved.channel || form.style.target !== saved.target;
}

export function parseDraft(raw: string | null): Form | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Form>;
    const source = v.source && typeof v.source.name === "string" && ["text", "code", "document"].includes(v.source.kind)
      ? { name: v.source.name, kind: v.source.kind, format: typeof v.source.format === "string" ? v.source.format : "" }
      : null;
    return {
      category: isWritingCategory(v.category) ? v.category : null,
      title: typeof v.title === "string" ? v.title : "",
      platform: typeof v.platform === "string" ? v.platform : "",
      dateMode: v.dateMode === "year" || v.dateMode === "date" ? v.dateMode : "none",
      year: typeof v.year === "string" ? v.year : "",
      date: typeof v.date === "string" ? v.date : "",
      body: typeof v.body === "string" ? v.body : "",
      links: Array.isArray(v.links) ? v.links.filter((l): l is string => typeof l === "string").slice(0, MAX_LINKS) : [],
      source,
      recipients: parseRecipients(v.recipients),
      style: parseStyle(v.style),
    };
  } catch {
    return null;
  }
}

export function cleanLinks(links: string[]): string[] {
  return links.map((l) => l.trim()).filter(Boolean);
}

export function sameForm(a: Form, b: Form): boolean {
  return (
    a.category === b.category &&
    a.title.trim() === b.title.trim() &&
    a.platform.trim() === b.platform.trim() &&
    a.dateMode === b.dateMode &&
    (a.dateMode !== "year" || a.year === b.year) &&
    (a.dateMode !== "date" || a.date === b.date) &&
    a.body.trim() === b.body.trim() &&
    JSON.stringify(cleanLinks(a.links)) === JSON.stringify(cleanLinks(b.links)) &&
    JSON.stringify(a.source) === JSON.stringify(b.source)
  );
}

export function isBlank(form: Form): boolean {
  return (
    form.category === null &&
    !form.title.trim() &&
    !form.platform.trim() &&
    form.dateMode === "none" &&
    !form.body.trim() &&
    cleanLinks(form.links).length === 0 &&
    (form.recipients?.length ?? 0) === 0
  );
}

export function isValidLink(value: string): boolean {
  const url = value.trim();
  if (!url) return true;
  if (/\s/.test(url) || url.length > 2000) return false;
  const match = /^https?:\/\/([^/?#]+)/i.exec(url);
  if (!match) return false;
  const host = match[1].toLowerCase();
  return host.length >= 3 && (host.includes(".") || host.startsWith("localhost"));
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function suggestCategory(source: Source): WritingCategory | null {
  if (source.kind === "code") return "eser";
  if (/E-posta|Outlook|E-?mail/i.test(source.format)) return "mektup";
  if (/tablo|sunu|şablon|spreadsheet|presentation|template/i.test(source.format)) return "belge";
  return null;
}

export function titleFromFile(source: Source): string {
  if (source.kind === "code") return source.name;
  const dot = source.name.lastIndexOf(".");
  return (dot > 0 ? source.name.slice(0, dot) : source.name).replace(/[_-]+/g, " ").trim();
}

export function sourceLabel(source: Source): string {
  if (source.kind === "code") return t.writings.codeOf(source.format);
  return source.format;
}

export function writtenOn(form: Form): string | null {
  if (form.dateMode === "year") return form.year || null;
  if (form.dateMode === "date") return form.date || null;
  return null;
}

export function toInput(form: Form & { category: WritingCategory }): WritingInput {
  return {
    category: form.category,
    title: form.title.trim() || null,
    platform: form.platform.trim() || null,
    writtenOn: writtenOn(form),
    body: form.body,
    sourceName: form.source?.name ?? null,
    sourceKind: form.source?.kind ?? null,
    sourceFormat: form.source?.format || null,
    links: cleanLinks(form.links),
  };
}
