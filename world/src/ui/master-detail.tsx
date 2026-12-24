import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronDown, ChevronLeft, RotateCcw, SlidersHorizontal } from "lucide-react";

import { useUi } from "./i18n";
import { cn } from "./utils";
import { Button } from "./button";
import { Pagination } from "./pagination";
import { SearchField } from "./search-field";
import { Select } from "./select";
import { Delayed, DetailSkeleton, ListSkeleton } from "./skeleton";

export const SPLIT_MIN = 280;
export const SPLIT_MAX = 640;
export const LIST_MIN = 300;
export const DETAIL_MIN = 400;

const ShowDetail = createContext<(() => void) | null>(null);

function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.offsetWidth);
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width];
}

function Splitter({ width, onWidth, label }: { width: number; onWidth: (w: number) => void; label: string }) {
  const clamp = (w: number) => Math.round(Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, w)));
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={SPLIT_MIN}
      aria-valuemax={SPLIT_MAX}
      aria-valuenow={width}
      tabIndex={0}
      data-splitter
      onPointerDown={(e) => {
        e.preventDefault();
        const start = e.clientX;
        const from = width;
        const move = (ev: PointerEvent) => onWidth(clamp(from + ev.clientX - start));
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        if (e.key === "ArrowLeft") onWidth(clamp(width - step));
        else if (e.key === "ArrowRight") onWidth(clamp(width + step));
        else if (e.key === "Home") onWidth(SPLIT_MIN);
        else if (e.key === "End") onWidth(SPLIT_MAX);
        else return;
        e.preventDefault();
      }}
      className="group absolute inset-y-0 z-10 -ml-1.5 w-3 cursor-col-resize outline-none"
      style={{ left: width }}
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border/60 transition-colors group-hover:bg-brand-violet/60 group-focus-visible:bg-brand-violet group-active:bg-brand-violet" />
    </div>
  );
}

export function MasterDetail({ toolbar, list, footer, detail, className, listWidth, onListWidth, splitLabel = "" }: { toolbar: ReactNode; list: ReactNode; footer?: ReactNode; detail: ReactNode; className?: string; listWidth?: number; onListWidth?: (w: number) => void; splitLabel?: string }) {
  const t = useUi();
  const resizable = listWidth !== undefined && onListWidth !== undefined;
  const [box, width] = useWidth();
  const narrow = width > 0 && width < (resizable ? listWidth : LIST_MIN) + DETAIL_MIN;
  const [open, setOpen] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  const was = useRef(false);
  useEffect(() => {
    if (narrow && open) back.current?.focus({ preventScroll: true });
    else if (narrow && was.current) box.current?.querySelector<HTMLElement>("[data-master-list] [aria-current]")?.focus({ preventScroll: true });
    was.current = narrow && open;
  }, [narrow, open, box]);
  const one = narrow ? (open ? "detail" : "list") : null;
  return (
    <ShowDetail.Provider value={narrow ? () => setOpen(true) : null}>
      <div
        ref={box}
        data-master-detail={one ?? "both"}
        className={cn("relative grid min-h-0 overflow-hidden rounded-2xl bg-card/30 ring-1 ring-inset ring-border/70", narrow ? "grid-cols-1" : !resizable && "grid-cols-[minmax(300px,380px)_minmax(0,1fr)]", className)}
        style={resizable && !narrow ? { gridTemplateColumns: `${listWidth}px minmax(0,1fr)` } : undefined}
      >
        {resizable && !narrow && <Splitter width={listWidth} onWidth={onListWidth} label={splitLabel} />}
        <div data-master-list className={cn("flex min-h-0 flex-col", !resizable && !narrow && "border-r border-border/60", one === "detail" && "hidden")}>
          <div className="space-y-2.5 border-b border-border/60 p-3">{toolbar}</div>
          <div className="min-h-[160px] flex-1 overflow-y-auto p-2 scrollbar-thin [mask-image:linear-gradient(to_bottom,transparent,black_12px)]">{list}</div>
          {footer && <div className="border-t border-border/60 px-3 py-2">{footer}</div>}
        </div>
        <div
          data-master-detail-pane
          className={cn("flex min-h-0 min-w-0 flex-col", one === "list" && "hidden")}
          onKeyDown={
            one === "detail"
              ? (e) => {
                  if (e.key !== "Escape" || e.defaultPrevented) return;
                  e.preventDefault();
                  setOpen(false);
                }
              : undefined
          }
        >
          {one === "detail" && (
            <div className="border-b border-border/60 px-2 py-1.5">
              <Button ref={back} data-master-back variant="ghost" size="sm" onClick={() => setOpen(false)}>
                <ChevronLeft aria-hidden="true" /> {t.masterDetail.back}
              </Button>
            </div>
          )}
          {detail}
        </div>
      </div>
    </ShowDetail.Provider>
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
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11.5px] text-muted-foreground tabular-nums">{range}</span>
      <Pagination page={page} pageCount={pageCount} onPageChange={onPage} className="[&_button]:h-7 [&_button]:min-w-7 [&_button]:text-[12px]" />
    </div>
  );
}

export function ListRow({ selected, onSelect, children, lead, aside, className }: { selected: boolean; onSelect: () => void; children: ReactNode; lead?: ReactNode; aside?: ReactNode; className?: string }) {
  const show = useContext(ShowDetail);
  return (
    <li className={cn("group flex items-start rounded-lg transition-colors [contain-intrinsic-size:auto_64px] [content-visibility:auto]", selected ? "bg-accent ring-1 ring-inset ring-border" : "hover:bg-accent/50", aside && "items-center pr-2", className)}>
      {lead && <div className="shrink-0 py-2.5 pl-3">{lead}</div>}
      <button
        type="button"
        onClick={() => {
          onSelect();
          show?.();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && show) show();
        }}
        aria-current={selected || undefined} className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-lg py-2.5 pr-3 pl-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {children}
      </button>
      {aside}
    </li>
  );
}

export function DetailHeader({ icon, title, meta, actions, corner }: { icon: ReactNode; title: ReactNode; meta?: ReactNode; actions?: ReactNode; corner?: ReactNode }) {
  return (
    <div className="border-b border-border/60 px-6 py-5">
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
    <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-4", items.length % 3 === 0 || items.length === 5 ? "xl:grid-cols-3" : "xl:grid-cols-4")}>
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

export interface Choice<T extends string> {
  value: T;
  label: string;
}

export interface Picker<T extends string = string> {
  label: string;
  value: T;
  options: Choice<T>[];
  onChange: (value: T) => void;
}

export function ListControls({ query, onQuery, placeholder, pickers, count, active, onClear, action, extra }: { query: string; onQuery: (q: string) => void; placeholder: string; pickers: Picker[]; count: ReactNode; active: boolean; onClear: () => void; action?: ReactNode; extra?: ReactNode }) {
  const t = useUi();
  const sort = pickers[pickers.length - 1];
  const filters = pickers.slice(0, -1);
  const changed = filters.filter((p) => p.value !== p.options[0]?.value).length;
  const [open, setOpen] = useState(changed > 0);
  const select = (p: Picker) => (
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
          <Button variant="outline" onClick={() => setOpen((v) => !v)} aria-expanded={open} title={open ? t.filters.hide : t.filters.show} className={cn("h-9 shrink-0 gap-2 px-3 text-[13px]", changed > 0 && "text-foreground ring-brand-violet/45")}>
            <SlidersHorizontal className="size-4" />
            {t.filters.filters}
            {changed > 0 && <span className="grid size-[18px] place-items-center rounded-full bg-brand-violet/25 text-[10.5px] tabular-nums text-brand-lavender">{changed}</span>}
            <ChevronDown className={cn("size-3.5 text-muted-foreground transition-transform duration-200", open && "rotate-180")} />
          </Button>
        )}
      </div>
      {open && (filters.length > 0 || extra) && (
        <div data-filters className="space-y-2 rounded-xl bg-card p-2 ring-1 ring-inset ring-border">
          {filters.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              {filters.map((p, i) => (
                <div key={p.label} className={cn("min-w-0", filters.length % 2 === 1 && i === filters.length - 1 && "col-span-2")}>
                  {select(p)}
                </div>
              ))}
            </div>
          )}
          {extra}
        </div>
      )}
      <div className="flex min-h-5 items-center justify-between gap-2">
        {active ? (
          <button type="button" onClick={onClear} className="flex cursor-pointer items-center gap-1.5 rounded text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <RotateCcw className="size-3.5" /> {t.filters.clear}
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
