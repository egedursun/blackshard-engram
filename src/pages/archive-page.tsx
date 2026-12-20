import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Inbox, Loader2, RotateCcw, SearchX, Sparkles } from "lucide-react";

import { api, type ArchiveItem } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { cn, prefs } from "@/lib/utils";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { t } from "@/i18n";
import { PageHeader } from "@/components/page-header";
import { PAGE_CONTAINER, useEdgeFade } from "@/components/layout/page";
import { useIsPhone } from "@/lib/use-phone";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";
import { ArchiveCard } from "@/pages/archive/archive-card";
import { ArchiveDetail } from "@/pages/archive/archive-detail";
import { ArchiveToolbar } from "@/pages/archive/archive-toolbar";
import { CATEGORY_ICONS, PAGE_SIZES, archiveOpenKey, archiveViewKey, filtersActive, loadView, useArchive, type ArchiveView } from "@/pages/archive/archive-view";
import { errorText } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";
import { LoadError } from "@/components/ui/load-error";
import { NoResults } from "@/components/ui/no-results";
import { Delayed, GridSkeleton } from "@/components/ui/skeleton";

export function ArchivePage({ profileId, onOpenChat, onOpenWriting }: { profileId: string; onOpenChat: (sessionId: string) => void; onOpenWriting?: (artifactId: string) => void }) {
  const A = t.archive;
  const storageKey = archiveViewKey(profileId);
  const scrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.archive`);
  const [fadeRef, fadeStyle] = useEdgeFade(true, scrollRef);
  const [view, setView] = useState<ArchiveView>(() => loadView(storageKey));
  const [opened, setOpened] = useState<ArchiveItem | null>(null);
  const { page, asked, last, loading, error, reload } = useArchive(view);
  const openedId = opened?.id ?? null;
  const [openError, setOpenError] = useState<string | null>(null);
  const [unmoved, setUnmoved] = useState<{ count: number; folders: string[] } | null>(null);

  useEffect(() => {
    let live = true;
    api.archiveUnmoved().then(
      (found) => live && setUnmoved(found.count > 0 ? found : null),
      () => live && setUnmoved(null),
    );
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    prefs.set(storageKey, JSON.stringify(view));
  }, [view, storageKey]);

  useEffect(() => {
    const key = archiveOpenKey(profileId);
    const wanted = prefs.get(key);
    if (!wanted) return;
    prefs.remove(key);
    api.archiveItem(wanted).then(
      (item) => item && setOpened(item),
      (err) => setOpenError(errorText(err)),
    );
  }, [profileId]);

  useEffect(() => {
    if (!openedId || !last) return;
    const fresh = last.items.find((i) => i.id === openedId);
    if (fresh) {
      setOpened(fresh);
      return;
    }
    let live = true;
    api.archiveItem(openedId).then(
      (item) => live && setOpened((now) => (now?.id === openedId ? item : now)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [last, openedId]);

  useEffect(() => {
    if (!page || asked !== (view.page - 1) * view.pageSize) return;
    const wanted = Math.floor(page.offset / view.pageSize) + 1;
    if (wanted !== view.page) setView((prev) => ({ ...prev, page: wanted }));
  }, [page, asked, view.page, view.pageSize]);

  const patch = useCallback(
    (next: Partial<ArchiveView>) => {
      setView((prev) => ({ ...prev, ...next, page: next.page ?? 1 }));
      scrollRef.current?.scrollTo({ top: 0 });
    },
    [scrollRef],
  );

  const close = () => setOpened(null);

  const total = page?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / view.pageSize));
  const current = Math.min(view.page, pageCount);
  const pageStart = (current - 1) * view.pageSize;
  const active = filtersActive(view);
  const items = page?.items ?? [];
  const resetFilters = () => patch({ query: "", person: "", source: "" });
  const sideCounts = last ? { sent: last.counts.sent.all, made: last.counts.made.all } : null;
  const chips = page?.counts.shown ?? last?.counts[view.side] ?? null;
  const sideEmpty = sideCounts !== null && sideCounts[view.side] === 0;
  const EmptyIcon = active ? SearchX : sideEmpty ? (view.side === "sent" ? Inbox : Sparkles) : CATEGORY_ICONS[view.category];
  const phone = useIsPhone();
  const waiting = !page || (loading && items.length === 0);
  const toolbar = (
      <div className={cn(PAGE_CONTAINER, "flex shrink-0 flex-col pt-5 md:pt-12 short:pt-5")}>
        <PageHeader title={A.title} description={A.description} />
        <ArchiveToolbar view={view} sideCounts={sideCounts} counts={chips} failed={Boolean(error) && !last} speakers={page?.speakers ?? []} names={page?.names ?? {}} sources={page?.sources ?? []} onChange={patch} />
        <InlineError message={openError} className="mb-2" />
        {unmoved && view.side === "sent" && (
          <p role="status" className="mb-2 flex items-start gap-2 rounded-lg bg-warning/[0.07] px-3 py-2 text-[12.5px] leading-5 text-warning ring-1 ring-inset ring-warning/25">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {A.unmoved(unmoved.count)} <span className="font-mono text-[11.5px] text-foreground/80 select-all">{unmoved.folders.join(" · ")}</span>
            </span>
          </p>
        )}
        <div className="flex h-6 items-center justify-between gap-4">
          <Text variant="caption" className="flex items-center gap-2 tabular-nums">
            {page ? A.count(total) : " "}
            {page && total > 0 && ` · ${A.showing(formatInteger(pageStart + 1), formatInteger(Math.min(pageStart + view.pageSize, total)))}`}
            {loading && page && <Loader2 className="size-3.5 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />}
          </Text>
          <div className="flex items-center gap-4">
            {error && page && (
              <button type="button" onClick={() => void reload()} className="flex cursor-pointer items-center gap-1.5 rounded-md text-[12.5px] text-warning outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <AlertTriangle className="size-3.5" /> {A.refreshFailed}
              </button>
            )}
            {page && view.side === "sent" && page.listening > 0 && (
              <span role="status" className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin text-brand-cyan motion-reduce:animate-none" aria-hidden="true" />
                {A.listening(page.listening)}
              </span>
            )}
            {active && (
              <button
                type="button"
                onClick={resetFilters}
                className="flex cursor-pointer items-center gap-1.5 rounded-md text-[12.5px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RotateCcw className="size-3.5" /> {A.clearFilters}
              </button>
            )}
          </div>
        </div>
      </div>
  );

  return (
    <div className="flex h-full flex-col">
      {!phone && toolbar}
      <div ref={fadeRef} style={fadeStyle} id="archive-panel" role="tabpanel" aria-labelledby={`archive-side-${view.side}`} aria-busy={loading} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        {phone && toolbar}
        <div className={cn(PAGE_CONTAINER, "pt-4 pb-16 md:pt-6")}>
          {error && !page ? (
            <LoadError title={A.loadFailed} detail={error} onRetry={() => void reload()} />
          ) : waiting ? (
            <Delayed>
              <GridSkeleton count={8} className="lg:grid-cols-4" />
            </Delayed>
          ) : items.length === 0 && active ? (
            <NoResults noun={t.common.nouns.item} total={sideCounts?.[view.side]} filtered={Boolean(view.person || view.source)} onClear={resetFilters} className={cn(loading && "opacity-50")} />
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-20 text-center">
              <EmptyIcon className="size-8 text-muted-foreground" aria-hidden="true" />
              <Text variant="h3">{sideEmpty ? A.empty[view.side].title : A.categories[view.category]}</Text>
              <Text variant="small" className="max-w-xl">
                {sideEmpty ? A.empty[view.side].body : A.empty.category(A.categories[view.category])}
              </Text>
            </div>
          ) : (
            <ul className={cn("grid grid-cols-2 gap-x-3 gap-y-6 transition-opacity md:gap-x-4 md:gap-y-6 lg:grid-cols-4", loading && "opacity-50")}>
              {items.map((item) => (
                <li key={`${item.side}:${item.id}`}>
                  <ArchiveCard item={item} onOpen={setOpened} />
                </li>
              ))}
            </ul>
          )}

          {page && !waiting && total > 0 && (
            <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
              <Select aria-label={A.perPage} value={view.pageSize} onChange={(e) => patch({ pageSize: Number(e.target.value) })} className="w-36">
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {A.perPageOption(n)}
                  </option>
                ))}
              </Select>
              <Pagination page={current} pageCount={pageCount} onPageChange={(p) => patch({ page: p })} />
              <span className="w-36 max-sm:hidden" aria-hidden="true" />
            </div>
          )}
        </div>
      </div>
      <ArchiveDetail
        item={opened}
        onClose={close}
        onOpenChat={(sessionId) => {
          close();
          onOpenChat(sessionId);
        }}
        onOpenWriting={
          onOpenWriting &&
          ((id) => {
            close();
            onOpenWriting(id);
          })
        }
      />
    </div>
  );
}
