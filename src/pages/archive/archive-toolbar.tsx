import { useRef, type KeyboardEvent } from "react";
import { Inbox, Sparkles } from "lucide-react";

import type { ArchiveCategory, ArchiveSide } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { CATEGORIES, CATEGORY_ICONS, PAGE_SIZES, SIDES, SORTS, UNNAMED, type ArchiveView } from "@/pages/archive/archive-view";

interface Props {
  view: ArchiveView;
  sideCounts: Record<ArchiveSide, number>;
  counts: Record<string, number>;
  speakers: string[];
  names: Record<string, string>;
  sources: string[];
  onChange: (patch: Partial<ArchiveView>) => void;
}

const SIDE_ICONS = { sent: Inbox, made: Sparkles } as const;

function step(e: KeyboardEvent<HTMLButtonElement>, index: number, length: number): number | null {
  if (e.key === "ArrowRight") return (index + 1) % length;
  if (e.key === "ArrowLeft") return (index + length - 1) % length;
  if (e.key === "Home") return 0;
  if (e.key === "End") return length - 1;
  return null;
}

export function ArchiveToolbar({ view, sideCounts, counts, speakers, names, sources, onChange }: Props) {
  const A = t.archive;
  const sideRefs = useRef<Partial<Record<ArchiveSide, HTMLButtonElement | null>>>({});
  const categoryRefs = useRef<Partial<Record<ArchiveCategory, HTMLButtonElement | null>>>({});
  const categories = CATEGORIES;
  const pickSide = (side: ArchiveSide) => onChange({ side, category: "all", person: "", source: "" });

  function onSideKey(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = step(e, index, SIDES.length);
    if (next === null) return;
    e.preventDefault();
    pickSide(SIDES[next]);
    sideRefs.current[SIDES[next]]?.focus();
  }

  function onCategoryKey(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = step(e, index, categories.length);
    if (next === null) return;
    e.preventDefault();
    onChange({ category: categories[next] });
    categoryRefs.current[categories[next]]?.focus();
  }

  return (
    <div className="flex flex-col gap-4 border-b border-border/60 pt-4">
      <div role="tablist" aria-label={A.sidesLabel} className="flex min-w-0 gap-x-7 border-b border-border/60">
        {SIDES.map((side, i) => {
          const active = side === view.side;
          const Icon = SIDE_ICONS[side];
          return (
            <button
              key={side}
              ref={(el) => {
                sideRefs.current[side] = el;
              }}
              role="tab"
              id={`archive-side-${side}`}
              aria-selected={active}
              aria-controls="archive-panel"
              tabIndex={active ? 0 : -1}
              type="button"
              onClick={() => pickSide(side)}
              onKeyDown={(e) => onSideKey(e, i)}
              className={cn(
                "-mb-px flex shrink-0 cursor-pointer items-center gap-2.5 rounded-t-md border-b-2 pb-3.5 text-[15px] whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                active ? "border-brand-violet font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className={cn("size-4", active ? "text-brand-lavender" : "text-muted-foreground")} />
              {A.sides[side]}
              <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] tabular-nums", active ? "bg-brand-violet/15 text-brand-lavender" : "bg-accent text-muted-foreground")}>
                {formatInteger(sideCounts[side])}
              </span>
            </button>
          );
        })}
      </div>

      <div role="radiogroup" aria-label={A.categoriesLabel} className="flex flex-wrap gap-2">
        {categories.map((category, i) => {
          const active = category === view.category;
          const Icon = CATEGORY_ICONS[category];
          return (
            <button
              key={category}
              ref={(el) => {
                categoryRefs.current[category] = el;
              }}
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              type="button"
              onClick={() => onChange({ category })}
              onKeyDown={(e) => onCategoryKey(e, i)}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-full py-1.5 pr-1.5 pl-3 text-[13px] whitespace-nowrap ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                active ? "bg-brand-violet/15 font-medium text-foreground ring-brand-violet/40" : "bg-card/40 text-muted-foreground ring-border/70 hover:bg-accent/60 hover:text-foreground",
              )}
            >
              <Icon className={cn("size-3.5", active ? "text-brand-lavender" : "text-muted-foreground")} aria-hidden="true" />
              {A.categories[category]}
              <span className={cn("min-w-6 rounded-full px-1.5 py-0.5 text-center text-[11px] tabular-nums", active ? "bg-brand-violet/25 text-brand-lavender" : "bg-accent text-muted-foreground")}>
                {formatInteger(counts[category] ?? 0)}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3 pb-5 md:grid-cols-4 xl:grid-cols-[minmax(0,1fr)_176px_150px_150px_128px] xl:items-center">
        <SearchField value={view.query} onChange={(query) => onChange({ query })} placeholder={A.searchPlaceholder[view.side]} label={A.searchLabel} className="col-span-full xl:col-span-1" />
        <Select aria-label={A.person.label} value={view.person} onChange={(e) => onChange({ person: e.target.value })}>
          <option value="">{A.person.all}</option>
          <option value={UNNAMED}>{A.person.unnamed}</option>
          {view.person && view.person !== UNNAMED && !speakers.includes(view.person) && <option value={view.person}>{names[view.person] ?? view.person}</option>}
          {speakers.map((s) => (
            <option key={s} value={s}>
              {names[s] ?? s}
            </option>
          ))}
        </Select>
        <Select aria-label={A.source.label} value={view.source} onChange={(e) => onChange({ source: e.target.value })}>
          <option value="">{A.source.all}</option>
          {[...new Set([...sources, ...(view.source ? [view.source] : [])])].map((s) => (
            <option key={s} value={s}>
              {A.source[s] ?? s}
            </option>
          ))}
        </Select>
        <Select aria-label={A.sortLabel} value={view.sort} onChange={(e) => onChange({ sort: e.target.value as ArchiveView["sort"] })}>
          {SORTS.map((s) => (
            <option key={s} value={s}>
              {A.sorts[s]}
            </option>
          ))}
        </Select>
        <Select aria-label={A.perPage} value={view.pageSize} onChange={(e) => onChange({ pageSize: Number(e.target.value) })}>
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {A.perPageOption(n)}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}
