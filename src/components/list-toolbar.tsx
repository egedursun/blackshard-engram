import { useId, useState, type ReactNode } from "react";
import { ChevronDown, RotateCcw, SlidersHorizontal } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";

export interface ListSort<K extends string> {
  value: K;
  options: { key: K; label: string }[];
  onChange: (key: K) => void;
  label?: string;
}

export interface ListFilters {
  active: number;
  children: ReactNode;
}

export function ListToolbar<K extends string>({
  query,
  onQueryChange,
  placeholder,
  searchLabel,
  sort,
  filters,
  status,
  onClear,
  action,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  placeholder: string;
  searchLabel: string;
  sort?: ListSort<K>;
  filters?: ListFilters;
  status: ReactNode;
  onClear: (() => void) | null;
  action?: ReactNode;
}) {
  const panelId = useId();
  const [open, setOpen] = useState(() => (filters?.active ?? 0) > 0);
  const active = filters?.active ?? 0;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <SearchField value={query} onChange={onQueryChange} placeholder={placeholder} label={searchLabel} className="min-w-0 flex-1" />
        {action && <div className="contents max-md:[&_button]:h-11 max-md:[&_button]:min-w-11 max-md:[&_button]:rounded-xl">{action}</div>}
      </div>
      {(sort || filters) && (
        <div className="flex items-center gap-2">
          {sort && (
            <div className="min-w-0 flex-1">
              <Select aria-label={sort.label ?? t.common.sort} value={sort.value} onChange={(e) => sort.onChange(e.target.value as K)} className="h-9 text-[13px]">
                {sort.options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </div>
          )}
          {filters && (
            <Button
              variant="outline"
              onClick={() => setOpen((now) => !now)}
              aria-expanded={open}
              aria-controls={panelId}
              title={open ? t.common.filtersHide : t.common.filtersShow}
              className={cn("h-9 shrink-0 gap-2 px-3 text-[13px] max-md:h-11 max-md:rounded-xl max-md:text-[14px]", !sort && "flex-1 justify-start", active > 0 && "text-foreground ring-brand-violet/45")}
            >
              <SlidersHorizontal className="size-4" />
              {t.common.filters}
              {active > 0 && <span className="grid size-[18px] place-items-center rounded-full bg-brand-violet/25 font-mono text-[10.5px] tabular-nums text-brand-lavender">{active}</span>}
              <ChevronDown className={cn("size-3.5 text-muted-foreground transition-transform duration-200", !sort && "ml-auto", open && "rotate-180")} />
            </Button>
          )}
        </div>
      )}
      {filters && open && (
        <div id={panelId} className="space-y-2 rounded-xl bg-card p-2 shadow-[0_12px_30px_-18px_rgba(0,0,0,.8)] ring-1 ring-inset ring-border max-md:p-3">
          {filters.children}
        </div>
      )}
      <div className="flex min-h-5 items-center justify-between gap-2 px-0.5">
        <Text variant="caption" className="tabular-nums" aria-live="polite">
          {status}
        </Text>
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="flex cursor-pointer items-center gap-1.5 rounded-md text-[12.5px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="size-3.5" /> {t.common.clearFilters}
          </button>
        )}
      </div>
    </div>
  );
}
