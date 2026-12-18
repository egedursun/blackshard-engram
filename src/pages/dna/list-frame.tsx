import { useEffect, useMemo, useState, type ReactNode } from "react";
import { RotateCcw, SearchX } from "lucide-react";

import { formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { locale, t } from "@/i18n";
import { Pagination } from "@/components/ui/pagination";
import { Text } from "@/components/ui/typography";

export const PAGE_SIZE = 20;

export function usePage<T>(items: T[], resetKey: unknown) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [resetKey]);
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const visible = useMemo(() => items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE), [items, current]);
  return { page: current, pageCount, setPage, visible, total: items.length };
}

export function matches(query: string, ...fields: (string | null | undefined)[]): boolean {
  const q = query.trim().toLocaleLowerCase(locale());
  if (!q) return true;
  return fields.some((f) => (f ?? "").toLocaleLowerCase(locale()).includes(q));
}

export interface Chip<T extends string> {
  value: T;
  label: string;
  count: number;
}

export function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: Chip<T>[]; onChange: (value: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [mask-image:linear-gradient(to_right,black_92%,transparent)] scrollbar-none">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full py-0.5 pr-0.5 pl-2.5 text-[12px] whitespace-nowrap ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              active ? "bg-brand-violet/15 font-medium text-foreground ring-brand-violet/40" : "bg-card/40 text-muted-foreground ring-border/70 hover:bg-accent/60 hover:text-foreground",
            )}
          >
            {o.label}
            <span className={cn("min-w-5 rounded-full px-1.5 py-px text-center text-[10.5px] tabular-nums", active ? "bg-brand-violet/25 text-brand-lavender" : "bg-accent text-muted-foreground")}>
              {formatInteger(o.count)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function ListFrame({
  toolbar,
  chips,
  cards,
  page,
  pageCount,
  total,
  noun,
  onPage,
  onClear,
  children,
}: {
  toolbar?: ReactNode;
  chips?: ReactNode;
  cards?: boolean;
  page: number;
  pageCount: number;
  total: number;
  noun: (n: number) => string;
  onPage: (page: number) => void;
  onClear?: () => void;
  children: ReactNode;
}) {
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);
  return (
    <div className="overflow-hidden rounded-xl border border-border/70 bg-background/30">
      {(toolbar || chips) && (
        <div className="space-y-2.5 border-b border-border/70 p-3">
          {toolbar && <div className="flex min-w-0 items-center gap-2 max-md:flex-col max-md:items-stretch max-md:[&>*]:w-full">{toolbar}</div>}
          {chips}
        </div>
      )}
      {total === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
          <SearchX className="size-6 text-muted-foreground" aria-hidden="true" />
          <Text variant="small">{t.dna.list.noMatch}</Text>
          {onClear && (
            <button type="button" onClick={onClear} className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-brand-cyan outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              <RotateCcw className="size-3.5" /> {t.dna.list.clear}
            </button>
          )}
        </div>
      ) : (
        <ul className={cn(cards ? "space-y-2 p-3" : "divide-y divide-border/50")}>{children}</ul>
      )}
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-3 border-t border-border/70 px-3 py-2 max-md:h-auto max-md:flex-col max-md:items-center max-md:gap-2 max-md:py-2.5">
        <Text variant="caption" className="tabular-nums" aria-live="polite">
          {total === 0 ? t.dna.list.none : t.dna.list.range(formatInteger(from), formatInteger(to), formatInteger(total), noun(total))}
        </Text>
        <Pagination page={page} pageCount={pageCount} onPageChange={onPage} />
      </div>
    </div>
  );
}
