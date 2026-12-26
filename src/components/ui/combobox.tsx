import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Loader2, RotateCcw, Search, X } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { toBackendError } from "@/lib/api";
import { useIsPhone } from "@/lib/use-phone";
import { useFloatingContainer } from "@/components/ui/floating-layer";
import { Button } from "@/components/ui/button";
import { Bar } from "@/components/ui/skeleton";

export interface ComboPage<T> {
  items: T[];
  total: number;
}

export interface ComboPinned {
  key: string;
  label: ReactNode;
  hint?: string;
  icon?: ReactNode;
  tone?: "brand" | "plain";
  onSelect: () => void;
}

type Pinned = ComboPinned[] | ((query: string) => ComboPinned[]);

export interface ComboPanelProps<T> {
  search: (query: string, offset: number, limit: number) => Promise<ComboPage<T>>;
  itemKey: (item: T) => string;
  renderRow: (item: T, active: boolean) => ReactNode;
  onChoose: (item: T) => void;
  label: string;
  searchPlaceholder?: string;
  pinned?: Pinned;
  trailing?: Pinned;
  emptyText?: string;
  noMatchText?: string;
  pageSize?: number;
  autoFocus?: boolean;
  onEscape?: () => void;
  className?: string;
  listClassName?: string;
}

function resolve(list: Pinned | undefined, query: string): ComboPinned[] {
  if (!list) return [];
  return typeof list === "function" ? list(query) : list;
}

export function ComboPanel<T>({ search, itemKey, renderRow, onChoose, label, searchPlaceholder, pinned, trailing, emptyText, noMatchText, pageSize = 50, autoFocus = true, onEscape, className, listClassName }: ComboPanelProps<T>) {
  const C = t.ui.combobox;
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const turn = useRef(0);

  const fetchPage = useCallback(
    async (q: string, offset: number) => {
      const mine = ++turn.current;
      setLoading(true);
      setError(null);
      try {
        const page = await search(q, offset, pageSize);
        if (mine !== turn.current) return;
        setItems((now) => (offset === 0 ? page.items : [...now, ...page.items]));
        setTotal(page.total);
      } catch (err) {
        if (mine === turn.current) setError(toBackendError(err).message);
      } finally {
        if (mine === turn.current) setLoading(false);
      }
    },
    [search, pageSize],
  );

  useEffect(() => {
    turn.current++;
    setLoading(true);
    const timer = window.setTimeout(() => void fetchPage(query, 0), query ? 150 : 0);
    setActive(0);
    return () => window.clearTimeout(timer);
  }, [query, fetchPage]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const head = resolve(pinned, query.trim());
  const tail = resolve(trailing, query.trim());
  const options: ({ pinned: ComboPinned } | { item: T })[] = [...head.map((p) => ({ pinned: p })), ...items.map((item) => ({ item })), ...tail.map((p) => ({ pinned: p }))];

  function choose(index: number) {
    const option = options[index];
    if (!option) return;
    if ("pinned" in option) option.pinned.onSelect();
    else onChoose(option.item);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!loading) choose(active);
    } else if (e.key === "Escape" && onEscape) {
      e.preventDefault();
      e.stopPropagation();
      onEscape();
    }
  }

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function onScroll() {
    const el = listRef.current;
    if (!el || loading || items.length >= total) return;
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 120) void fetchPage(query, items.length);
  }

  function pinnedRow(p: ComboPinned, index: number, edge: string | false) {
    const on = index === active;
    return (
      <li
        key={`pinned-${p.key}`}
        id={`${listId}-${index}`}
        data-index={index}
        role="option"
        aria-selected={on}
        onMouseEnter={() => setActive(index)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => choose(index)}
        className={cn("mx-1 flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2", on ? (p.tone === "plain" ? "bg-accent" : "bg-brand-violet/10") : "hover:bg-accent/50", edge)}
      >
        {p.icon && <span className={cn("grid size-8 shrink-0 place-items-center rounded-full ring-1 ring-inset [&_svg]:size-4", p.tone === "plain" ? "bg-muted text-muted-foreground ring-border" : "bg-brand-violet/15 text-brand-lavender ring-brand-violet/25")}>{p.icon}</span>}
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-[13.5px]", p.tone === "plain" ? "text-foreground" : "font-medium text-brand-lavender")}>{p.label}</span>
          {p.hint && <span className="block truncate text-[12px] text-muted-foreground">{p.hint}</span>}
        </span>
      </li>
    );
  }

  const nothing = !loading && !error && items.length === 0;

  return (
    <div className={cn("flex min-h-0 flex-col", className)} onKeyDown={onKeyDown}>
      <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={options.length ? `${listId}-${active}` : undefined}
          aria-label={searchPlaceholder ?? C.search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={searchPlaceholder ?? C.search}
          spellCheck={false}
          className="h-9 min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground/70"
        />
        {loading && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />}
      </div>
      <ul ref={listRef} id={listId} role="listbox" aria-label={label} onScroll={onScroll} className={cn("min-h-0 flex-1 overflow-y-auto py-1 scrollbar-thin", listClassName)}>
        {head.map((p, i) => pinnedRow(p, i, i === head.length - 1 && "mb-1"))}
        {items.map((item, i) => {
          const index = head.length + i;
          const on = index === active;
          return (
            <li
              key={itemKey(item)}
              id={`${listId}-${index}`}
              data-index={index}
              role="option"
              aria-selected={on}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(index)}
              className={cn("mx-1 flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2", on ? "bg-accent" : "hover:bg-accent/50")}
            >
              {renderRow(item, on)}
            </li>
          );
        })}
        {loading && items.length === 0 && !error &&
          Array.from({ length: 4 }, (_, i) => (
            <li key={`sk-${i}`} aria-hidden="true" className="mx-1 flex items-center gap-3 px-2.5 py-2">
              <Bar className="size-8 rounded-full" />
              <span className="flex-1 space-y-1.5">
                <Bar className="h-3 w-2/5" />
                <Bar className="h-2.5 w-1/4" />
              </span>
            </li>
          ))}
        {nothing && (
          <li className="flex flex-col items-center gap-2 px-4 py-5 text-center text-[13px] text-muted-foreground">
            {query ? (noMatchText ?? C.noMatch) : (emptyText ?? C.empty)}
            {query && tail.length === 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
              >
                {C.clearSearch}
              </Button>
            )}
          </li>
        )}
        {error && (
          <li role="alert" className="flex flex-col items-center gap-2 px-4 py-5 text-center text-[13px] text-muted-foreground">
            {C.error}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void fetchPage(query, 0);
                inputRef.current?.focus();
              }}
            >
              <RotateCcw /> {C.retry}
            </Button>
          </li>
        )}
        {tail.map((p, i) => pinnedRow(p, head.length + items.length + i, i === 0 && items.length > 0 && "mt-1"))}
      </ul>
    </div>
  );
}

export interface ComboboxProps<T> {
  value: T | null;
  onChange: (value: T | null) => void;
  search: (query: string, offset: number, limit: number) => Promise<ComboPage<T>>;
  itemKey: (item: T) => string;
  renderRow: (item: T, active: boolean) => ReactNode;
  renderValue: (item: T) => ReactNode;
  label: string;
  placeholder: string;
  empty?: ReactNode;
  searchPlaceholder?: string;
  pinned?: Pinned;
  trailing?: Pinned;
  emptyText?: string;
  noMatchText?: string;
  clearLabel?: string;
  disabled?: boolean;
  className?: string;
  pageSize?: number;
  size?: "field" | "toolbar";
}

const GAP = 6;
const WIDTH = 380;
const HEIGHT = 420;

export function Combobox<T>({ value, onChange, search, itemKey, renderRow, renderValue, label, placeholder, empty, searchPlaceholder, pinned, trailing, emptyText, noMatchText, clearLabel, disabled, className, pageSize, size = "field" }: ComboboxProps<T>) {
  const C = t.ui.combobox;
  const phone = useIsPhone();
  const floating = useFloatingContainer();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top?: number; bottom?: number; left: number; width: number; maxHeight: number } | null>(null);

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(Math.max(rect.width, WIDTH), window.innerWidth - GAP * 2);
    const left = Math.min(Math.max(GAP, rect.left), window.innerWidth - width - GAP);
    const below = window.innerHeight - rect.bottom - GAP * 2;
    const above = rect.top - GAP * 2;
    if (below >= HEIGHT || below >= above) setPosition({ top: rect.bottom + GAP, left, width, maxHeight: Math.min(HEIGHT, below) });
    else setPosition({ bottom: window.innerHeight - rect.top + GAP, left, width, maxHeight: Math.min(HEIGHT, above) });
  }, []);

  useLayoutEffect(() => {
    if (open && !phone) place();
  }, [open, phone, place]);

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointer(e: MouseEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onEscape(e: globalThis.KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    }
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onEscape, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onEscape, true);
    };
  }, [open, place, close]);

  const wrap = (list: Pinned | undefined): Pinned | undefined => {
    if (!list) return undefined;
    return (q: string) =>
      resolve(list, q).map((p) => ({
        ...p,
        onSelect: () => {
          p.onSelect();
          close();
        },
      }));
  };

  const body = (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={label}
      className={cn("flex flex-col overflow-hidden bg-popover shadow-[0_24px_60px_-24px_rgb(0_0_0/0.9)] ring-1 ring-border/70", phone ? "fixed inset-x-0 bottom-0 z-[160] max-h-[80vh] rounded-t-2xl pb-[max(var(--safe-bottom),0.5rem)]" : "fixed z-[160] rounded-xl")}
      style={phone ? undefined : position ? { top: position.top, bottom: position.bottom, left: position.left, width: position.width, maxHeight: position.maxHeight } : { visibility: "hidden" }}
    >
      <ComboPanel
        search={search}
        itemKey={itemKey}
        renderRow={renderRow}
        onChoose={(item) => {
          onChange(item);
          close();
        }}
        label={label}
        searchPlaceholder={searchPlaceholder}
        pinned={wrap(pinned)}
        trailing={wrap(trailing)}
        emptyText={emptyText}
        noMatchText={noMatchText}
        pageSize={pageSize}
        onEscape={close}
      />
    </div>
  );

  return (
    <div className={cn("relative w-full max-w-[420px]", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          "flex w-full cursor-pointer items-center gap-2.5 rounded-lg bg-input pr-9 text-left ring-1 ring-inset ring-border outline-none transition-[box-shadow] hover:ring-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          size === "toolbar" ? "h-9 py-0 pl-2 text-[13px] max-md:h-11 max-md:rounded-xl max-md:pl-2.5 max-md:text-[15px]" : "min-h-11 py-1.5 pl-2.5 text-[13.5px]",
        )}
      >
        {value ? renderValue(value) : (empty ?? <span className="px-1 text-muted-foreground">{placeholder}</span>)}
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      </button>
      {value && !disabled && (
        <button type="button" aria-label={clearLabel ?? C.clear} title={clearLabel ?? C.clear} onClick={() => onChange(null)} className="absolute top-1/2 right-8 grid size-6 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-3.5" />
        </button>
      )}
      {open &&
        createPortal(
          phone ? (
            <>
              <div aria-hidden="true" className="fixed inset-0 z-[150] bg-black/50" onClick={close} />
              {body}
            </>
          ) : (
            body
          ),
          floating,
        )}
    </div>
  );
}
