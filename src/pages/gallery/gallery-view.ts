import type { MediaItem, Photo } from "@/lib/api";
import { formatMemoryDate } from "@/lib/format";
import { memoryYears, type MemoryOwners } from "@/lib/memory-when";
import { QUESTION_BY_ID } from "@/lib/questions";
import { prefs } from "@/lib/utils";
import { locale, t } from "@/i18n";
import { questionNumber } from "@/lib/questions";

export type TabKey = "all" | "standalone" | "answers" | "memories" | "writings" | "experiences" | "people";
export type MediaTab = "photos" | "videos" | "audio";
export const MEDIA_TABS: MediaTab[] = ["photos", "videos", "audio"];
export type CaptionFilter = "any" | "with" | "without";
export type SortKey = "newest" | "oldest" | "question" | "caption";

export const TABS: { key: TabKey; matches: (p: Photo) => boolean }[] = [
  { key: "all", matches: () => true },
  { key: "answers", matches: (p) => p.ownerKind === "answer" },
  { key: "memories", matches: (p) => p.ownerKind === "memory" },
  { key: "writings", matches: (p) => p.ownerKind === "writing" },
  { key: "experiences", matches: (p) => p.ownerKind === "experience" },
  { key: "people", matches: (p) => p.ownerKind === "person" || p.ownerKind === "anecdote" },
  { key: "standalone", matches: (p) => p.ownerKind === "standalone" },
];

export const MEMORY_FILTER = "__memories__";
export const STANDALONE_FILTER = "__standalone__";
export const WRITING_FILTER = "__writings__";
export const NO_DATE = "__nodate__";
export const SORT_KEYS: SortKey[] = ["newest", "oldest", "question", "caption"];
export const PAGE_SIZES = [12, 24, 48] as const;

const OWNER_FILTERS = [MEMORY_FILTER, WRITING_FILTER, STANDALONE_FILTER];

export interface GalleryView {
  media: MediaTab;
  tab: TabKey;
  query: string;
  captionFilter: CaptionFilter;
  partFilter: string;
  year: string;
  sort: SortKey;
  pageSize: number;
  page: number;
}

export interface OwnerTitles {
  writings: Record<string, string>;
  experiences: Record<string, string>;
  memories: MemoryOwners;
  people: Record<string, string>;
  anecdotes: Record<string, string>;
}

export const DEFAULT_VIEW: GalleryView = {
  media: "photos",
  tab: "all",
  query: "",
  captionFilter: "any",
  partFilter: "",
  year: "",
  sort: "newest",
  pageSize: 24,
  page: 1,
};

export const galleryViewKey = (profileId: string) => `blackshard.gallery.view.${profileId}`;

export function openGalleryTab(profileId: string, media: MediaTab) {
  const key = galleryViewKey(profileId);
  prefs.set(key, JSON.stringify({ ...loadView(key), media, page: 1 }));
}

export function showInGallery(profileId: string, media: MediaTab) {
  const key = galleryViewKey(profileId);
  prefs.set(key, JSON.stringify({ ...loadView(key), media, tab: "standalone", query: "", captionFilter: "any", partFilter: "", year: "", page: 1 }));
}

export function loadView(key: string): GalleryView {
  try {
    const raw = prefs.get(key);
    if (!raw) return DEFAULT_VIEW;
    const v = JSON.parse(raw) as Partial<GalleryView>;
    return {
      media: MEDIA_TABS.includes(v.media as MediaTab) ? (v.media as MediaTab) : DEFAULT_VIEW.media,
      tab: TABS.some((x) => x.key === v.tab) ? (v.tab as TabKey) : DEFAULT_VIEW.tab,
      query: typeof v.query === "string" ? v.query : DEFAULT_VIEW.query,
      captionFilter: ["any", "with", "without"].includes(v.captionFilter as string) ? (v.captionFilter as CaptionFilter) : DEFAULT_VIEW.captionFilter,
      partFilter: typeof v.partFilter === "string" ? v.partFilter : DEFAULT_VIEW.partFilter,
      year: typeof v.year === "string" ? v.year : DEFAULT_VIEW.year,
      sort: SORT_KEYS.some((k) => k === v.sort) ? (v.sort as SortKey) : DEFAULT_VIEW.sort,
      pageSize: (PAGE_SIZES as readonly number[]).includes(v.pageSize as number) ? (v.pageSize as number) : DEFAULT_VIEW.pageSize,
      page: Number.isInteger(v.page) && (v.page as number) >= 1 ? (v.page as number) : DEFAULT_VIEW.page,
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

const mediaNames = new Map<string, string>();

export function asGalleryItem(item: MediaItem): Photo {
  mediaNames.set(item.id, item.originalName);
  return {
    id: item.id,
    ownerKind: item.ownerKind,
    ownerKey: item.ownerKey,
    questionId: item.ownerKind === "answer" ? item.ownerKey : "",
    caption: item.caption,
    path: item.path,
    mime: item.mime,
    byteSize: item.byteSize,
    position: item.position,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    takenOn: item.takenOn,
  };
}

export function itemsFor(media: MediaTab, photos: Photo[], all: MediaItem[]): Photo[] {
  if (media === "photos") return photos;
  const kind = media === "videos" ? "video" : "audio";
  return all.filter((m) => m.kind === kind).map(asGalleryItem);
}

export function isYearTab(tab: TabKey): boolean {
  return tab === "memories" || tab === "standalone";
}

export function hasPartFilter(tab: TabKey): boolean {
  return tab === "all" || tab === "answers";
}

export function effectivePart(view: Pick<GalleryView, "tab" | "partFilter">): string {
  if (!hasPartFilter(view.tab)) return "";
  if (view.tab === "answers" && OWNER_FILTERS.includes(view.partFilter)) return "";
  return view.partFilter;
}

export function filtersActive(view: GalleryView): boolean {
  return view.query.trim() !== "" || view.captionFilter !== "any" || effectivePart(view) !== "" || (isYearTab(view.tab) && view.year !== "");
}

function photoYears(p: Photo, titles: OwnerTitles): string[] {
  if (p.ownerKind === "standalone") return p.takenOn ? [p.takenOn.slice(0, 4)] : [];
  if (p.ownerKind !== "memory") return [];
  const span = titles.memories[p.ownerKey];
  return span ? memoryYears({ dateFrom: span.from, dateTo: span.to }).map(String) : [];
}

export function yearsOf(photos: Photo[], kind: "memory" | "standalone", titles: OwnerTitles): string[] {
  const years = new Set<string>();
  for (const p of photos) {
    if (p.ownerKind !== kind) continue;
    for (const y of photoYears(p, titles)) years.add(y);
  }
  return [...years].sort((a, b) => b.localeCompare(a));
}

function sourceKey(p: Photo, titles: OwnerTitles): string {
  if (p.ownerKind === "standalone") return `0:${p.takenOn ?? "9999"}`;
  if (p.ownerKind === "memory") return `1:${titles.memories[p.ownerKey]?.from ?? "9999"}:${titles.memories[p.ownerKey]?.to ?? ""}:${p.ownerKey}`;
  if (p.ownerKind === "answer") return `2:${p.ownerKey}`;
  if (p.ownerKind === "experience") return `4:${p.ownerKey}`;
  if (p.ownerKind === "writing") return `3:${p.ownerKey}`;
  if (p.ownerKind === "person") return `5:${(titles.people[p.ownerKey] ?? "").toLocaleLowerCase(locale())}:${p.ownerKey}`;
  if (p.ownerKind === "anecdote") return `6:${(titles.anecdotes[p.ownerKey] ?? "").toLocaleLowerCase(locale())}:${p.ownerKey}`;
  return unknownKind(p.ownerKind);
}

function unknownKind(kind: never): never {
  throw new Error(`unknown photo owner kind ${String(kind)}`);
}

function compareCaption(a: Photo, b: Photo): number {
  if (a.caption === null && b.caption === null) return 0;
  if (a.caption === null) return 1;
  if (b.caption === null) return -1;
  return a.caption.localeCompare(b.caption, locale());
}

function searchText(p: Photo, titles: OwnerTitles): string {
  switch (p.ownerKind) {
    case "answer":
      return `${p.questionId} ${QUESTION_BY_ID.get(p.questionId)?.text ?? ""}`;
    case "memory":
      return `${t.gallery.searchTerms.memory} ${titles.memories[p.ownerKey]?.label ?? ""} ${titles.memories[p.ownerKey]?.from ?? ""}`;
    case "standalone":
      return `${t.gallery.searchTerms.standalone} ${p.takenOn ?? t.gallery.searchTerms.undated} ${p.takenOn ? formatMemoryDate(p.takenOn) : ""}`;
    case "experience":
      return `${t.gallery.searchTerms.experience} ${titles.experiences[p.ownerKey] ?? ""}`;
    case "writing":
      return `${t.gallery.searchTerms.writing} ${titles.writings[p.ownerKey] ?? ""}`;
    case "person":
      return `${t.gallery.searchTerms.person} ${titles.people[p.ownerKey] ?? ""}`;
    case "anecdote":
      return `${t.gallery.searchTerms.anecdote} ${titles.anecdotes[p.ownerKey] ?? ""}`;
    default:
      return unknownKind(p.ownerKind);
  }
}

export function ownerLabel(p: Photo, titles: OwnerTitles): string {
  switch (p.ownerKind) {
    case "answer":
      return questionNumber(p.questionId);
    case "memory":
      return titles.memories[p.ownerKey]?.label ?? t.gallery.searchTerms.memory;
    case "standalone":
      return p.takenOn ? formatMemoryDate(p.takenOn) : t.gallery.undated;
    case "experience":
      return titles.experiences[p.ownerKey] ?? t.gallery.experience;
    case "writing":
      return titles.writings[p.ownerKey] ?? t.gallery.writing;
    case "person":
      return titles.people[p.ownerKey] ?? t.gallery.person;
    case "anecdote":
      return titles.anecdotes[p.ownerKey] ?? t.gallery.anecdote;
    default:
      return unknownKind(p.ownerKind);
  }
}

function matchesPart(p: Photo, part: string): boolean {
  if (!part) return true;
  if (part === STANDALONE_FILTER) return p.ownerKind === "standalone";
  if (part === MEMORY_FILTER) return p.ownerKind === "memory";
  if (part === WRITING_FILTER) return p.ownerKind === "writing";
  return p.ownerKind === "answer" && QUESTION_BY_ID.get(p.questionId)?.partId === part;
}

function matchesYear(p: Photo, year: string, titles: OwnerTitles): boolean {
  if (!year) return true;
  const years = photoYears(p, titles);
  return year === NO_DATE ? years.length === 0 : years.includes(year);
}

export function filterPhotos(photos: Photo[], view: GalleryView, titles: OwnerTitles): Photo[] {
  const q = view.query.trim().toLocaleLowerCase(locale());
  const tab = TABS.find((x) => x.key === view.tab) ?? TABS[0];
  const part = effectivePart(view);
  const year = isYearTab(view.tab) ? view.year : "";
  const result = photos.filter((p) => {
    if (!tab.matches(p)) return false;
    if (view.captionFilter === "with" && p.caption === null) return false;
    if (view.captionFilter === "without" && p.caption !== null) return false;
    if (!matchesYear(p, year, titles) || !matchesPart(p, part)) return false;
    if (!q) return true;
    return (
      (p.caption ?? "").toLocaleLowerCase(locale()).includes(q) ||
      searchText(p, titles).toLocaleLowerCase(locale()).includes(q) ||
      (mediaNames.get(p.id) ?? "").toLocaleLowerCase(locale()).includes(q)
    );
  });
  switch (view.sort) {
    case "newest":
      return result.sort((a, b) => b.createdAt - a.createdAt);
    case "oldest":
      return result.sort((a, b) => a.createdAt - b.createdAt);
    case "question":
      return result.sort((a, b) => sourceKey(a, titles).localeCompare(sourceKey(b, titles)) || a.position - b.position || a.createdAt - b.createdAt);
    case "caption":
      return result.sort(compareCaption);
  }
}
