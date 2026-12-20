import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AudioLines, RotateCcw, SearchX } from "lucide-react";

import type { VoiceSample } from "@/lib/api";
import { formatClock, formatDateTime, formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { locale, t } from "@/i18n";
import { Pagination } from "@/components/ui/pagination";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";

type Sort = "newest" | "oldest" | "longest" | "shortest";

const SORTS: Sort[] = ["newest", "oldest", "longest", "shortest"];

export function VoiceSampleList({
  samples,
  pageSize = 10,
  height = "h-[26rem]",
  emptyText,
  leading,
  trailing,
  expanded,
  highlightId,
}: {
  samples: VoiceSample[];
  pageSize?: number;
  height?: string;
  emptyText: string;
  leading?: (sample: VoiceSample) => ReactNode;
  trailing?: (sample: VoiceSample) => ReactNode;
  expanded?: (sample: VoiceSample) => ReactNode | null;
  highlightId?: string | null;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const [page, setPage] = useState(1);
  const listRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase(locale());
    const list = q ? samples.filter((s) => s.text.toLocaleLowerCase(locale()).includes(q)) : [...samples];
    if (sort === "newest") list.sort((a, b) => b.createdAt - a.createdAt);
    if (sort === "oldest") list.sort((a, b) => a.createdAt - b.createdAt);
    if (sort === "longest") list.sort((a, b) => b.durationMs - a.durationMs);
    if (sort === "shortest") list.sort((a, b) => a.durationMs - b.durationMs);
    return list;
  }, [samples, query, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pageCount);
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize);

  useEffect(() => {
    setPage(1);
  }, [query, sort]);
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [current, query, sort]);

  if (samples.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/80 px-6 py-10 text-center">
        <AudioLines className="size-6 text-muted-foreground" aria-hidden="true" />
        <Text variant="small">{emptyText}</Text>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl bg-background/30 ring-1 ring-inset ring-border/70">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 p-2.5">
        <SearchField value={query} onChange={setQuery} placeholder={t.voice.list.searchPlaceholder} label={t.voice.list.searchLabel} className="min-w-[10rem] flex-1 max-md:basis-full" />
        <div className="w-36 max-md:w-full">
          <Select aria-label={t.voice.list.sortLabel} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {t.voice.list.sorts[s]}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div ref={listRef} className={cn("overflow-y-auto scrollbar-thin", height)}>
        {visible.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <SearchX className="size-6 text-muted-foreground" aria-hidden="true" />
            <Text variant="small">{t.voice.list.noMatch}</Text>
            <button
              type="button"
              onClick={() => setQuery("")}
              className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-brand-cyan outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="size-3.5" /> {t.voice.list.clearSearch}
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-border/50">
            {visible.map((s) => {
              const detail = expanded?.(s) ?? null;
              return (
                <li key={s.id} className={cn("px-3 py-2.5 transition-colors", s.id === highlightId ? "bg-brand-violet/[0.07]" : "hover:bg-accent/30")}>
                  <div className="flex items-center gap-3">
                    {leading?.(s)}
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-1 text-[13px] text-foreground/90" title={s.text}>
                        {s.text}
                      </p>
                      <p className="text-[11.5px] text-muted-foreground tabular-nums">
                        {formatClock(s.durationMs)} · {t.voice.list.chars(s.text.length)} · {formatDateTime(s.createdAt)}
                      </p>
                    </div>
                    {trailing?.(s)}
                  </div>
                  {detail && <div className="mt-3">{detail}</div>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-3 py-2">
        <Text variant="caption" className="tabular-nums" aria-live="polite">
          {filtered.length === 0
            ? t.voice.list.none
            : t.voice.list.range(
                formatInteger((current - 1) * pageSize + 1),
                formatInteger(Math.min(current * pageSize, filtered.length)),
                formatInteger(filtered.length),
              )}
        </Text>
        <Pagination page={current} pageCount={pageCount} onPageChange={setPage} />
      </div>
    </div>
  );
}
