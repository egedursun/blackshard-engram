import { useRef, useState, type KeyboardEvent } from "react";
import { AudioLines, SlidersHorizontal, BookHeart, Contact, Film, ImagePlus, Images, LayoutGrid, MessagesSquare, ScrollText, Waves, type LucideIcon } from "lucide-react";

import { formatInteger } from "@/lib/format";
import { QUESTION_TREE } from "@/lib/questions";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import {
  MEMORY_FILTER,
  NO_DATE,
  PAGE_SIZES,
  SORT_KEYS,
  STANDALONE_FILTER,
  TABS,
  WRITING_FILTER,
  effectivePart,
  hasPartFilter,
  isYearTab,
  MEDIA_TABS,
  type CaptionFilter,
  type MediaTab,
  type GalleryView,
  type SortKey,
  type TabKey,
} from "@/pages/gallery/gallery-view";

interface Props {
  view: GalleryView;
  mediaCounts: Record<MediaTab, number>;
  counts: Record<TabKey, number>;
  years: string[];
  onChange: (patch: Partial<GalleryView>) => void;
  onAdd: () => void;
}

const MEDIA_ICONS = { photos: Images, videos: Film, audio: AudioLines } as const;
const SOURCE_ICONS: Record<Exclude<TabKey, "standalone">, LucideIcon> = { all: LayoutGrid, answers: MessagesSquare, memories: BookHeart, writings: ScrollText, experiences: Waves, people: Contact };

export function GalleryToolbar({ view, mediaCounts, counts, years, onChange, onAdd }: Props) {
  const mediaRefs = useRef<Partial<Record<MediaTab, HTMLButtonElement | null>>>({});
  const sourceRefs = useRef<Partial<Record<TabKey, HTMLButtonElement | null>>>({});
  const { tab } = view;
  const [more, setMore] = useState(false);
  const refined = [view.year, view.partFilter, view.captionFilter !== "any" ? view.captionFilter : ""].filter(Boolean).length;

  function step(e: KeyboardEvent<HTMLButtonElement>, index: number, length: number): number | null {
    if (e.key === "ArrowRight") return (index + 1) % length;
    if (e.key === "ArrowLeft") return (index + length - 1) % length;
    if (e.key === "Home") return 0;
    if (e.key === "End") return length - 1;
    return null;
  }

  function onMediaKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = step(e, index, MEDIA_TABS.length);
    if (next === null) return;
    e.preventDefault();
    const key = MEDIA_TABS[next];
    onChange({ media: key, partFilter: "", year: "" });
    mediaRefs.current[key]?.focus();
  }

  function onSourceKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = step(e, index, TABS.length);
    if (next === null) return;
    e.preventDefault();
    const key = TABS[next].key;
    onChange({ tab: key });
    sourceRefs.current[key]?.focus();
  }

  const AddIcon = view.media === "videos" ? Film : view.media === "audio" ? AudioLines : ImagePlus;
  const sourceLabel = (key: TabKey) => (key === "standalone" ? t.gallery.standaloneTab[view.media] : t.gallery.tabs[key]);

  return (
    <div className="flex flex-col gap-4 border-b border-border/60 pt-4">
      <div className="flex flex-col-reverse gap-3 border-b border-border/60 md:flex-row md:items-end md:justify-between md:gap-6">
        <div role="tablist" aria-label={t.gallery.mediaTabsLabel} className="flex min-w-0 gap-x-7 overflow-x-auto [scrollbar-width:none] max-md:gap-x-1">
          {MEDIA_TABS.map((m, i) => {
            const active = m === view.media;
            const Icon = MEDIA_ICONS[m];
            return (
              <button
                key={m}
                ref={(el) => {
                  mediaRefs.current[m] = el;
                }}
                role="tab"
                id={`gallery-media-${m}`}
                aria-selected={active}
                aria-controls="gallery-panel"
                tabIndex={active ? 0 : -1}
                type="button"
                onClick={() => onChange({ media: m, partFilter: "", year: "" })}
                onKeyDown={(e) => onMediaKeyDown(e, i)}
                className={cn(
                  "-mb-px flex shrink-0 cursor-pointer items-center gap-2.5 rounded-t-md border-b-2 pb-3.5 text-[15px] whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:flex-1 max-md:justify-center max-md:gap-1.5 max-md:text-[14px]",
                  active ? "border-brand-violet font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className={cn("size-4 max-md:hidden", active ? "text-brand-lavender" : "text-muted-foreground")} />
                {t.gallery.mediaTabs[m]}
                <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] tabular-nums", active ? "bg-brand-violet/15 text-brand-lavender" : "bg-accent text-muted-foreground")}>
                  {formatInteger(mediaCounts[m])}
                </span>
              </button>
            );
          })}
        </div>
        <Button size="sm" onClick={onAdd} className="shrink-0 self-end md:mb-2.5">
          <AddIcon /> {t.gallery.addMemory[view.media]}
        </Button>
      </div>
      <div role="radiogroup" aria-label={t.gallery.categoriesLabel} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 scrollbar-none max-md:[mask-image:linear-gradient(to_right,transparent,black_16px,black_calc(100%-32px),transparent)] md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0">
        {TABS.map((x, i) => {
          const active = x.key === tab;
          const Icon = x.key === "standalone" ? MEDIA_ICONS[view.media] : SOURCE_ICONS[x.key];
          const empty = counts[x.key] === 0 && !active;
          return (
            <button
              key={x.key}
              ref={(el) => {
                sourceRefs.current[x.key] = el;
              }}
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              type="button"
              onClick={() => onChange({ tab: x.key })}
              onKeyDown={(e) => onSourceKeyDown(e, i)}
              className={cn(
                "flex shrink-0 cursor-pointer items-center gap-2 rounded-full py-1.5 pr-1.5 pl-3 text-[13px] whitespace-nowrap ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11",
                active ? "bg-brand-violet/15 font-medium text-foreground ring-brand-violet/40" : "bg-card/40 text-muted-foreground ring-border/70 hover:bg-accent/60 hover:text-foreground",
                empty && "opacity-80",
              )}
            >
              <Icon className={cn("size-3.5", active ? "text-brand-lavender" : "text-muted-foreground")} aria-hidden="true" />
              {sourceLabel(x.key)}
              <span className={cn("min-w-6 rounded-full px-1.5 py-0.5 text-center text-[11px] tabular-nums", active ? "bg-brand-violet/25 text-brand-lavender" : "bg-accent text-muted-foreground")}>
                {formatInteger(counts[x.key])}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3 pb-4 md:grid-cols-4 md:pb-5 xl:grid-cols-[minmax(0,1fr)_168px_168px_168px_128px] xl:items-center">
        <div className="col-span-full flex gap-2 xl:col-span-1">
          <SearchField value={view.query} onChange={(v) => onChange({ query: v })} placeholder={t.gallery.searchPlaceholder[view.media]} label={t.gallery.searchLabel} className="min-w-0 flex-1" />
          <button
            type="button"
            onClick={() => setMore((v) => !v)}
            aria-expanded={more}
            aria-label={t.common.filters}
            className={cn("relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:hidden", more || refined > 0 ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/40" : "bg-card/40 text-muted-foreground ring-border/70")}
          >
            <SlidersHorizontal className="size-4" />
            {refined > 0 && <span className="absolute -top-1 -right-1 grid size-4 place-items-center rounded-full bg-brand-violet text-[10px] font-semibold text-white tabular-nums">{refined}</span>}
          </button>
        </div>
        <div className={cn("col-span-full grid grid-cols-2 gap-3 md:contents", !more && "max-md:hidden")}>
        {isYearTab(tab) ? (
          <Select aria-label={t.gallery.filterByYear} value={view.year} onChange={(e) => onChange({ year: e.target.value })}>
            <option value="">{t.gallery.allYears}</option>
            {view.year && view.year !== NO_DATE && !years.includes(view.year) && <option value={view.year}>{view.year}</option>}
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
            {tab === "standalone" && <option value={NO_DATE}>{t.gallery.undated}</option>}
          </Select>
        ) : (
          <Select aria-label={t.gallery.filterByPart} value={effectivePart(view)} onChange={(e) => onChange({ partFilter: e.target.value })} disabled={!hasPartFilter(tab)}>
            <option value="">{t.gallery.allParts}</option>
            {QUESTION_TREE.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id} · {p.title}
              </option>
            ))}
            {tab === "all" && <option value={STANDALONE_FILTER}>{t.gallery.standaloneTab[view.media]}</option>}
            {tab === "all" && <option value={MEMORY_FILTER}>{t.gallery.tabs.memories}</option>}
            {tab === "all" && <option value={WRITING_FILTER}>{t.gallery.tabs.writings}</option>}
          </Select>
        )}
        <Select aria-label={t.gallery.filterByCaption} value={view.captionFilter} onChange={(e) => onChange({ captionFilter: e.target.value as CaptionFilter })}>
          <option value="any">{t.gallery.allItems[view.media]}</option>
          <option value="with">{t.gallery.withCaption}</option>
          <option value="without">{t.gallery.withoutCaption}</option>
        </Select>
        <Select aria-label={t.gallery.sort} value={view.sort} onChange={(e) => onChange({ sort: e.target.value as SortKey })}>
          {SORT_KEYS.map((k) => (
            <option key={k} value={k}>
              {t.gallery.sorts[k]}
            </option>
          ))}
        </Select>
        <Select aria-label={t.gallery.perPage} value={view.pageSize} onChange={(e) => onChange({ pageSize: Number(e.target.value) })}>
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {t.gallery.perPageOption(n)}
            </option>
          ))}
        </Select>
        </div>
      </div>
    </div>
  );
}
