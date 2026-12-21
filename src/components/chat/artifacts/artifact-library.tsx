import { useCallback, useEffect, useRef, useState } from "react";
import { Library, Loader2, X } from "lucide-react";

import { t } from "@/i18n";
import { api, fileUrl, toBackendError, type ArchiveItem, type ArtifactKind } from "@/lib/api";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SearchField } from "@/components/ui/search-field";
import { IconButton } from "@/pages/chat/controls";
import { kindName } from "@/pages/archive/archive-card";
import { KindIcon, kindLabel } from "./artifact-meta";
import { MadeIcon } from "./made-view";
import { LoadError } from "@/components/ui/load-error";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";

function thumbSrc(item: ArchiveItem): string {
  const path = item.missing ? null : (item.thumb ?? (item.kind === "drawing" ? item.path : null));
  return path ? fileUrl(path) : "";
}

function isPiece(item: ArchiveItem): boolean {
  return !item.written && item.kind !== "drawing" && item.kind !== "song" && item.kind !== "folder";
}

const PAGE = 40;

export function ArtifactLibrary({ activeSessionId, onOpen, onOpenMade, onClose }: { activeSessionId: string | null; onOpen: (id: string) => void; onOpenMade: (id: string) => void; onClose: () => void }) {
  const L = t.chat.artifacts;
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<ArchiveItem[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tick, setTick] = useState(0);
  const loaded = useRef(0);
  const busy = useRef(false);
  const box = useRef<HTMLDivElement | null>(null);
  const sentinel = useRef<HTMLLIElement | null>(null);
  const asked = useRef(query);
  asked.current = query;

  const fetchPage = useCallback((offset: number, limit: number) => api.archiveList({ side: "made", category: "all", query: asked.current.trim(), sort: "updated", speaker: null, unnamed: false, source: null, offset, limit }), []);

  useEffect(() => {
    let cancelled = false;
    const handle = window.setTimeout(
      () => {
        fetchPage(0, Math.max(PAGE, loaded.current))
          .then((page) => {
            if (cancelled) return;
            loaded.current = page.items.length;
            setRows(page.items);
            setNext(page.offset + page.items.length < page.total ? page.offset + page.items.length : null);
            setError(null);
          })
          .catch((err) => !cancelled && setError(toBackendError(err).message));
      },
      query ? 180 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [query, tick, fetchPage, attempt]);

  useEffect(() => {
    loaded.current = 0;
  }, [query]);

  const more = useCallback(() => {
    if (busy.current || next === null) return;
    busy.current = true;
    fetchPage(next, PAGE)
      .then((page) => {
        setRows((old) => {
          const merged = [...(old ?? []), ...page.items.filter((i) => !(old ?? []).some((o) => o.id === i.id))];
          loaded.current = merged.length;
          return merged;
        });
        setNext(page.offset + page.items.length < page.total ? page.offset + page.items.length : null);
      })
      .catch((err) => setError(toBackendError(err).message))
      .finally(() => {
        busy.current = false;
      });
  }, [next, fetchPage]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || next === null) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more(), { root: box.current, rootMargin: "240px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [more, next, rows]);

  useEffect(() => {
    let cancelled = false;
    const offs: (() => void)[] = [];
    for (const listen of [api.onArtifactChanged, api.onDrawingChanged, api.onSongChanged, api.onMadeFileChanged] as ((handler: () => void) => Promise<() => void>)[])
      listen(() => setTick((n) => n + 1))
        .then((fn) => {
          if (cancelled) fn();
          else offs.push(fn);
        })
        .catch(() => undefined);
    return () => {
      cancelled = true;
      offs.forEach((off) => off());
    };
  }, []);

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border/60 pr-3 pl-5">
        <Library className="size-4 shrink-0 text-brand-lavender" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-foreground">{L.library}</p>
          <p className="truncate text-[11.5px] text-muted-foreground">{L.libraryHint}</p>
        </div>
        <IconButton label={L.close} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>
      <div className="shrink-0 px-4 pt-4 pb-2">
        <SearchField value={query} onChange={setQuery} placeholder={L.search} label={L.search} />
      </div>
      <div ref={box} className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 scrollbar-thin">
        {error && rows === null ? (
          <LoadError
            compact
            title={t.ui.loadError.section}
            detail={error}
            onRetry={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
          />
        ) : rows === null ? (
          <Delayed>
            <ListSkeleton rows={5} lines={2} lead className="px-1 pt-1" />
          </Delayed>
        ) : rows.length === 0 ? (
          <p className="mx-auto max-w-[300px] px-2 py-16 text-center text-[13px] leading-relaxed text-muted-foreground">{query.trim() ? L.noMatch : L.empty}</p>
        ) : (
          <ul className="space-y-1">
            {rows.map((row) =>
              isPiece(row) ? (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(row.id)}
                    className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <KindIcon kind={row.kind as ArtifactKind} className="size-9" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-medium text-foreground/90">{row.title}</span>
                        {row.sessionId && row.sessionId === activeSessionId && <span className="size-1.5 shrink-0 rounded-full bg-brand-cyan" aria-hidden="true" />}
                      </span>
                      <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground tabular-nums">
                        {[kindLabel(row.kind as ArtifactKind, row.language), row.lines !== null ? L.lines(row.lines) : null, formatRelative(row.updatedAt), row.speaker, row.source !== "chat" ? L.fromApi : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className={cn("shrink-0 rounded-md bg-accent/60 px-1.5 py-px text-[10.5px] text-muted-foreground tabular-nums", (row.version ?? 1) < 2 && "invisible")}>{L.versionOnly(row.version ?? 1)}</span>
                  </button>
                </li>
              ) : (
                <li key={`m-${row.id}`}>
                  <button
                    type="button"
                    onClick={() => onOpenMade(row.id)}
                    className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {thumbSrc(row) ? <img src={thumbSrc(row)} alt="" loading="lazy" className="size-9 shrink-0 rounded-lg object-cover ring-1 ring-inset ring-border/60" /> : <MadeIcon item={row} className="size-9" />}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-medium text-foreground/90">{row.title}</span>
                        {row.sessionId && row.sessionId === activeSessionId && <span className="size-1.5 shrink-0 rounded-full bg-brand-cyan" aria-hidden="true" />}
                      </span>
                      <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground tabular-nums">
                        {[kindName(row), row.missing ? t.archive.card.missing : null, formatRelative(row.updatedAt), row.speaker, row.source !== "chat" ? L.fromApi : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </button>
                </li>
              ),
            )}
            {next !== null && (
              <li ref={sentinel} className="flex justify-center py-3" role="status" aria-label={L.loading}>
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              </li>
            )}
          </ul>
        )}
      </div>
    </>
  );
}
