import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ChevronDown, RotateCcw, SlidersHorizontal, type LucideIcon } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useIsPhone } from "@/lib/use-phone";
import { Delayed, DetailSkeleton, ListSkeleton } from "@/components/ui/skeleton";
import { FadeScroll } from "@/components/layout/page";
import { ChoiceCombobox } from "@/components/ui/choice-combobox";

export const LIST_PAGE = 10;

const OpenSheet = createContext<(() => void) | null>(null);

export function MasterDetail({ toolbar, list, footer, detail }: { toolbar: ReactNode; list: ReactNode; footer?: ReactNode; detail: ReactNode }) {
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);
  return (
    <OpenSheet.Provider value={phone ? () => setOpen(true) : null}>
      <div className="grid overflow-hidden rounded-2xl bg-card/30 ring-1 ring-inset ring-border/70 lg:min-h-[600px] lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)]">
        <div className={cn("flex min-h-0 flex-col", !phone && "border-b border-border/60 lg:border-r lg:border-b-0")}>
          <div className="space-y-2.5 border-b border-border/60 p-3">{toolbar}</div>
          {phone ? <div className="min-h-[160px] flex-1 p-2">{list}</div> : <FadeScroll className="max-h-[520px] min-h-[160px] flex-1 overflow-y-auto p-2 scrollbar-thin">{list}</FadeScroll>}
          {footer && <div className="border-t border-border/60 px-3 py-2">{footer}</div>}
        </div>
        {!phone && <div className="flex min-w-0 flex-col">{detail}</div>}
      </div>
      {phone && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle className="sr-only">{t.common.details}</DialogTitle>
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-thin">{detail}</div>
          </DialogContent>
        </Dialog>
      )}
    </OpenSheet.Provider>
  );
}

export function ListPending({ lines = 2, lead = false }: { lines?: 1 | 2 | 3; lead?: boolean }) {
  return (
    <Delayed>
      <ListSkeleton rows={6} lines={lines} lead={lead} />
    </Delayed>
  );
}

export function DetailPending() {
  return (
    <Delayed>
      <DetailSkeleton className="px-6 py-5" fields={["w-full h-16", "w-2/3", "w-full h-24"]} />
    </Delayed>
  );
}

export function ListFooter({ range, page, pageCount, onPage }: { range: string; page: number; pageCount: number; onPage: (page: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 max-md:h-auto max-md:flex-col max-md:items-center max-md:gap-2 max-md:py-2.5">
      <span className="text-[11.5px] text-muted-foreground tabular-nums">{range}</span>
      <Pagination page={page} pageCount={pageCount} onPageChange={onPage} className="[&_button]:h-7 [&_button]:min-w-7 [&_button]:text-[12px]" />
    </div>
  );
}

export function ListRow({ selected, onSelect, children, lead, aside }: { selected: boolean; onSelect: () => void; children: ReactNode; lead?: ReactNode; aside?: ReactNode }) {
  const openSheet = useContext(OpenSheet);
  return (
    <li className={cn("group flex items-start rounded-lg transition-colors", selected ? "bg-accent ring-1 ring-inset ring-border" : "hover:bg-accent/50", aside && "items-center pr-2")}>
      {lead && <div className="shrink-0 py-2.5 pl-3">{lead}</div>}
      <button type="button" onClick={() => { onSelect(); openSheet?.(); }} aria-current={selected || undefined} className={cn("flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-lg py-2.5 pr-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", lead ? "pl-3" : "pl-3")}>
        {children}
      </button>
      {aside}
    </li>
  );
}

export function EmptyState({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 py-16 text-center">
      <span className="grid size-11 place-items-center rounded-2xl bg-brand-violet/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
        <Icon className="size-5" />
      </span>
      <p className="mt-1 text-[14px] font-medium text-foreground/90">{title}</p>
      {body && <p className="max-w-sm text-[12.5px] leading-5 text-muted-foreground">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function DetailHeader({ icon, title, meta, actions, corner }: { icon: ReactNode; title: ReactNode; meta?: ReactNode; actions?: ReactNode; corner?: ReactNode }) {
  return (
    <div className="border-b border-border/60 px-6 py-5 max-md:px-5 max-md:pt-4">
      <div className="flex items-start gap-3.5">
        {icon}
        <div className="min-w-0 flex-1">
          <h3 className="text-[17px] leading-7 font-semibold text-foreground [overflow-wrap:anywhere]">{title}</h3>
          {meta && <div className="mt-1 flex flex-wrap items-center gap-2">{meta}</div>}
        </div>
        {corner && <div className="-mt-1 -mr-2 flex shrink-0 items-center gap-1">{corner}</div>}
      </div>
      {actions && <div className="mt-4 flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Facts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-4 sm:grid-cols-2", items.length % 3 === 0 || items.length === 5 ? "xl:grid-cols-3" : "xl:grid-cols-4")}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-[11.5px] text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5 text-[13px] text-foreground/90 tabular-nums [overflow-wrap:anywhere]">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Block({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-[12.5px] font-medium text-foreground/90">{title}</h4>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function pageOf<T>(items: T[], page: number): { visible: T[]; pageCount: number; current: number; first: number; last: number } {
  const pageCount = Math.max(1, Math.ceil(items.length / LIST_PAGE));
  const current = Math.min(page, pageCount);
  const first = items.length ? (current - 1) * LIST_PAGE + 1 : 0;
  const last = Math.min(items.length, current * LIST_PAGE);
  return { visible: items.slice((current - 1) * LIST_PAGE, current * LIST_PAGE), pageCount, current, first, last };
}

export interface Choice<T extends string> {
  value: T;
  label: string;
}

export interface Picker<T extends string = string> {
  label: string;
  value: T;
  options: Choice<T>[];
  onChange: (value: T) => void;
  searchable?: { noun: { one: string; other: string }; pinned?: string[] };
}

export function ListControls({ query, onQuery, placeholder, pickers, count, active, narrowed = true, onClear, action }: { query: string; onQuery: (q: string) => void; placeholder: string; pickers: Picker[]; count: ReactNode; active: boolean; narrowed?: boolean; onClear: () => void; action?: ReactNode }) {
  const sort = pickers[pickers.length - 1];
  const filters = pickers.slice(0, -1);
  const changed = filters.filter((p) => p.value !== p.options[0]?.value).length;
  const [open, setOpen] = useState(changed > 0);
  const select = (p: Picker) => p.searchable ? (
    <ChoiceCombobox
      label={p.label}
      value={p.value}
      onChange={p.onChange}
      allLabel={p.options[0]?.label ?? p.label}
      choices={p.options.slice(1).filter((o) => !p.searchable?.pinned?.includes(o.value)).map((o) => ({ key: o.value, label: o.label }))}
      pinned={p.options.filter((o) => p.searchable?.pinned?.includes(o.value)).map((o) => ({ key: o.value, label: o.label }))}
      noun={p.searchable.noun}
      className="max-w-none"
    />
  ) : (
    <Select aria-label={p.label} title={p.label} value={p.value} onChange={(e) => p.onChange(e.target.value)}>
      {p.options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  );
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <SearchField value={query} onChange={onQuery} placeholder={placeholder} label={placeholder} className="min-w-0 flex-1" />
        {action}
      </div>
      <div className="flex items-center gap-2">
        {sort && <div className="min-w-0 flex-1">{select(sort)}</div>}
        {filters.length > 0 && (
          <Button variant="outline" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={cn("h-9 shrink-0 gap-2 px-3 text-[13px]", changed > 0 && "text-foreground ring-brand-violet/45")}>
            <SlidersHorizontal className="size-4" />
            {t.common.filters}
            {changed > 0 && <span className="grid size-[18px] place-items-center rounded-full bg-brand-violet/25 text-[10.5px] tabular-nums text-brand-lavender">{changed}</span>}
            <ChevronDown className={cn("size-3.5 text-muted-foreground transition-transform duration-200", open && "rotate-180")} />
          </Button>
        )}
      </div>
      {open && filters.length > 0 && (
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-card p-2 ring-1 ring-inset ring-border">
          {filters.map((p, i) => (
            <div key={p.label} className={cn("min-w-0", filters.length % 2 === 1 && i === filters.length - 1 && "col-span-2")}>
              {select(p)}
            </div>
          ))}
        </div>
      )}
      <div className="flex min-h-5 items-center justify-between gap-2">
        {active && narrowed ? (
          <button type="button" onClick={onClear} className="flex cursor-pointer items-center gap-1.5 rounded text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <RotateCcw className="size-3.5" /> {t.common.clearFilters}
          </button>
        ) : (
          <span />
        )}
        <span className="text-[12px] text-muted-foreground tabular-nums" aria-live="polite">
          {count}
        </span>
      </div>
    </div>
  );
}

export function useStoredView<T extends object>(key: string, fallback: T, valid: (raw: Partial<T>) => T): [T, (patch: Partial<T>) => void] {
  const [view, setView] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? valid({ ...fallback, ...(JSON.parse(raw) as Partial<T>) }) : fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(view));
    } catch {
      return;
    }
  }, [key, view]);
  return [view, (patch) => setView((v) => ({ ...v, ...patch }))];
}

export function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}
