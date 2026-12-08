import { useCallback, useEffect, useRef, useState } from "react";
import { AudioLines, Code2, File, FileText, Film, Images, LayoutGrid, Package, PenLine, type LucideIcon } from "lucide-react";

import { api, toBackendError, type ArchiveCategory, type ArchivePage, type ArchiveSide, type ArchiveSort } from "@/lib/api";
import { prefs } from "@/lib/utils";

export const SIDES: ArchiveSide[] = ["sent", "made"];
export const CATEGORIES: Record<ArchiveSide, ArchiveCategory[]> = {
  sent: ["all", "documents", "images", "audio", "videos", "packages", "other"],
  made: ["all", "writings", "code", "images"],
};
export const CATEGORY_ICONS: Record<ArchiveCategory, LucideIcon> = {
  all: LayoutGrid,
  documents: FileText,
  images: Images,
  audio: AudioLines,
  videos: Film,
  packages: Package,
  other: File,
  writings: PenLine,
  code: Code2,
};
export const SORTS: ArchiveSort[] = ["newest", "oldest", "updated", "name", "largest"];
export const PAGE_SIZES = [12, 24, 48] as const;
export const UNNAMED = "\u0001";

export interface ArchiveView {
  side: ArchiveSide;
  category: ArchiveCategory;
  query: string;
  sort: ArchiveSort;
  person: string;
  source: string;
  pageSize: number;
  page: number;
}

const DEFAULT_VIEW: ArchiveView = { side: "sent", category: "all", query: "", sort: "newest", person: "", source: "", pageSize: 24, page: 1 };

export function archiveViewKey(profileId: string): string {
  return `blackshard.archive.${profileId}`;
}

export function archiveOpenKey(profileId: string): string {
  return `blackshard.archive.${profileId}.open`;
}

export function loadView(key: string): ArchiveView {
  try {
    const v = JSON.parse(prefs.get(key) ?? "{}") as Partial<Record<keyof ArchiveView, unknown>>;
    const side = SIDES.includes(v.side as ArchiveSide) ? (v.side as ArchiveSide) : DEFAULT_VIEW.side;
    return {
      side,
      category: CATEGORIES[side].includes(v.category as ArchiveCategory) ? (v.category as ArchiveCategory) : "all",
      query: typeof v.query === "string" ? v.query : "",
      sort: SORTS.includes(v.sort as ArchiveSort) ? (v.sort as ArchiveSort) : DEFAULT_VIEW.sort,
      person: typeof v.person === "string" ? v.person : "",
      source: typeof v.source === "string" ? v.source : "",
      pageSize: (PAGE_SIZES as readonly number[]).includes(v.pageSize as number) ? (v.pageSize as number) : DEFAULT_VIEW.pageSize,
      page: Number.isInteger(v.page) && (v.page as number) >= 1 ? (v.page as number) : 1,
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

export function filtersActive(view: ArchiveView): boolean {
  return view.query.trim() !== "" || view.person !== "" || view.source !== "";
}

function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function useArchive(view: ArchiveView) {
  const [result, setResult] = useState<{ side: ArchiveSide; page: ArchivePage } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const query = useDebounced(view.query, 220);
  const settling = query !== view.query;
  const ticket = useRef(0);
  const { side, category, sort, person, source, pageSize } = view;
  const offset = (view.page - 1) * view.pageSize;

  const load = useCallback(
    async (silent: boolean) => {
      const mine = ++ticket.current;
      if (!silent) setLoading(true);
      try {
        const next = await api.archiveList({
          side,
          category,
          query,
          sort,
          speaker: person && person !== UNNAMED ? person : null,
          unnamed: person === UNNAMED,
          source: source || null,
          offset,
          limit: pageSize,
        });
        if (mine !== ticket.current) return;
        setResult({ side, page: next });
        setError(null);
      } catch (err) {
        if (mine === ticket.current) setError(toBackendError(err).message);
      } finally {
        if (mine === ticket.current) setLoading(false);
      }
    },
    [side, category, query, sort, person, source, offset, pageSize],
  );

  useEffect(() => {
    if (settling) return;
    void load(false);
  }, [load, settling]);

  useEffect(() => {
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(true), 250);
    };
    const offs = [api.onAgentMemoryChanged(refresh), api.onArtifactChanged(refresh)];
    return () => {
      window.clearTimeout(timer);
      for (const off of offs) void off.then((stop) => stop());
    };
  }, [load]);

  const page = result && result.side === view.side ? result.page : null;
  return { page, last: result?.page ?? null, loading: loading || settling || (result !== null && result.side !== view.side), error, reload: () => load(false) };
}
