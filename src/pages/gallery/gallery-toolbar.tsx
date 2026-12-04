import { useRef, type KeyboardEvent } from "react";
import { ImagePlus } from "lucide-react";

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
  type CaptionFilter,
  type GalleryView,
  type SortKey,
  type TabKey,
} from "@/pages/gallery/gallery-view";

interface Props {
  view: GalleryView;
  counts: Record<TabKey, number>;
  years: string[];
  onChange: (patch: Partial<GalleryView>) => void;
  onAdd: () => void;
}

export function GalleryToolbar({ view, counts, years, onChange, onAdd }: Props) {
  const tabRefs = useRef<Partial<Record<TabKey, HTMLButtonElement | null>>>({});
  const { tab } = view;

  function onTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (e.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (e.key === "ArrowLeft") next = (index + TABS.length - 1) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    else return;
    e.preventDefault();
    const key = TABS[next].key;
    onChange({ tab: key });
    tabRefs.current[key]?.focus();
  }

  return (
    <div className="flex flex-col gap-5 border-b border-border/60 pt-4">
      <div className="flex items-start justify-between gap-6">
        <div role="tablist" aria-label={t.gallery.categoriesLabel} className="flex min-w-0 gap-x-6 xl:gap-x-7">
          {TABS.map((x, i) => {
            const active = x.key === tab;
            return (
              <button
                key={x.key}
                ref={(el) => {
                  tabRefs.current[x.key] = el;
                }}
                role="tab"
                id={`gallery-tab-${x.key}`}
                aria-selected={active}
                aria-controls="gallery-panel"
                tabIndex={active ? 0 : -1}
                type="button"
                onClick={() => onChange({ tab: x.key })}
                onKeyDown={(e) => onTabKeyDown(e, i)}
                className={cn(
                  "-mb-px flex shrink-0 cursor-pointer items-center gap-2 rounded-t-md border-b-2 pb-3.5 text-[14px] whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "border-brand-violet font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {t.gallery.tabs[x.key]}
                <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] tabular-nums", active ? "bg-brand-violet/15 text-brand-lavender" : "bg-accent text-muted-foreground")}>
                  {formatInteger(counts[x.key])}
                </span>
              </button>
            );
          })}
        </div>
        <Button size="sm" onClick={onAdd} className="-mt-1.5 shrink-0">
          <ImagePlus /> {t.gallery.addPhotoMemory}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 pb-5 md:grid-cols-4 xl:grid-cols-[minmax(0,1fr)_168px_168px_168px_128px] xl:items-center">
        <SearchField value={view.query} onChange={(v) => onChange({ query: v })} placeholder={t.gallery.searchPlaceholder} label={t.gallery.searchLabel} className="col-span-full xl:col-span-1" />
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
            {tab === "all" && <option value={STANDALONE_FILTER}>{t.gallery.tabs.standalone}</option>}
            {tab === "all" && <option value={MEMORY_FILTER}>{t.gallery.tabs.memories}</option>}
            {tab === "all" && <option value={WRITING_FILTER}>{t.gallery.tabs.writings}</option>}
          </Select>
        )}
        <Select aria-label={t.gallery.filterByCaption} value={view.captionFilter} onChange={(e) => onChange({ captionFilter: e.target.value as CaptionFilter })}>
          <option value="any">{t.gallery.allPhotos}</option>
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
  );
}
