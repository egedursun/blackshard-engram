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
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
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
  searchPlaceholder?: string;
  pinned?: ComboPinned[];
  emptyText?: string;
  noMatchText?: string;
  clearLabel?: string;
  disabled?: boolean;
  className?: string;
  pageSize?: number;
}

const GAP = 6;
const WIDTH = 380;
const HEIGHT = 420;

export function Combobox<T>({ value, onChange, search, itemKey, renderRow, renderValue, label, placeholder, searchPlaceholder, pinned = [], emptyText, noMatchText, clearLabel, disabled, className, pageSize = 50 }: ComboboxProps<T>) {
  const C = t.ui.combobox;
  const phone = useIsPhone();
  const floating = useFloatingContainer();
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null);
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
    if (!open) return;
    const timer = window.setTimeout(() => void fetchPage(query, 0), query ? 150 : 0);
    setActive(0);
    return () => window.clearTimeout(timer);
  }, [open, query, fetchPage]);

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(Math.max(rect.width, WIDTH), window.innerWidth - GAP * 2);
    const below = window.innerHeight - rect.bottom - GAP;
    const top = below >= HEIGHT || rect.top < HEIGHT ? rect.bottom + GAP : rect.top - GAP - HEIGHT;
    setPosition({ top: Math.max(GAP, top), left: Math.min(Math.max(GAP, rect.left), window.innerWidth - width - GAP), width });
  }, []);

  useLayoutEffect(() => {
    if (open && !phone) place();
  }, [open, phone, place]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    function onPointer(e: MouseEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onEscape(e: globalThis.KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      setQuery("");
      triggerRef.current?.focus();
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
  }, [open, place]);

  const options = [...pinned.map((p) => ({ pinned: p as ComboPinned, item: null as T | null })), ...items.map((item) => ({ pinned: null as ComboPinned | null, item }))];

  function close() {
    setOpen(false);
    setQuery("");
    triggerRef.current?.focus();
  }

  function choose(index: number) {
    const option = options[index];
    if (!option) return;
    if (option.pinned) option.pinned.onSelect();
    else onChange(option.item);
    close();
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
      choose(active);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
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

  const body = (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={label}
      className={cn("flex flex-col overflow-hidden bg-popover shadow-[0_24px_60px_-24px_rgb(0_0_0/0.9)] ring-1 ring-border/70", phone ? "fixed inset-x-0 bottom-0 z-[160] max-h-[80vh] rounded-t-2xl pb-[max(var(--safe-bottom),0.5rem)]" : "fixed z-[160] rounded-xl")}
      style={phone ? undefined : position ? { top: position.top, left: position.left, width: position.width, maxHeight: HEIGHT } : { visibility: "hidden" }}
      onKeyDown={onKeyDown}
    >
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
          className="h-9 min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground/70"
        />
        {loading && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />}
      </div>
      <ul ref={listRef} id={listId} role="listbox" aria-label={label} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto py-1 scrollbar-thin">
        {options.map((option, index) => {
          const on = index === active;
          const key = option.pinned ? `pinned-${option.pinned.key}` : itemKey(option.item as T);
          return (
            <li
              key={key}
              id={`${listId}-${index}`}
              data-index={index}
              role="option"
              aria-selected={on}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(index)}
              className={cn("mx-1 flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2", on ? "bg-accent" : "hover:bg-accent/50", option.pinned && index === pinned.length - 1 && "mb-1")}
            >
              {option.pinned ? (
                <span className="flex items-center gap-2.5 text-[13.5px] font-medium text-brand-lavender">
                  {option.pinned.icon}
                  {option.pinned.label}
                </span>
              ) : (
                renderRow(option.item as T, on)
              )}
            </li>
          );
        })}
        {loading && items.length === 0 && !error &&
          Array.from({ length: 5 }, (_, i) => (
            <li key={`sk-${i}`} aria-hidden="true" className="mx-1 flex items-center gap-3 px-2.5 py-2">
              <Bar className="size-8 rounded-full" />
              <span className="flex-1 space-y-1.5">
                <Bar className="h-3 w-2/5" />
                <Bar className="h-2.5 w-1/4" />
              </span>
            </li>
          ))}
        {!loading && !error && items.length === 0 && (
          <li className="flex flex-col items-center gap-2 px-4 py-6 text-center text-[13px] text-muted-foreground">
            {query ? (noMatchText ?? C.noMatch) : (emptyText ?? C.empty)}
            {query && (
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
          <li role="alert" className="flex flex-col items-center gap-2 px-4 py-6 text-center text-[13px] text-muted-foreground">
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
      </ul>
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
        className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg bg-input py-1.5 pr-9 pl-2.5 text-left text-[13.5px] ring-1 ring-inset ring-border outline-none transition-[box-shadow] hover:ring-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
      >
        {value ? renderValue(value) : <span className="px-1 text-muted-foreground">{placeholder}</span>}
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      </button>
      {value && !disabled && (
        <button type="button" aria-label={clearLabel ?? C.clear} title={clearLabel ?? C.clear} onClick={() => onChange(null)} className="absolute top-1/2 right-8 grid size-6 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-3.5" />
        </button>
      )}
      {open && createPortal(phone ? (
        <>
          <div aria-hidden="true" className="fixed inset-0 z-[150] bg-black/50" onClick={close} />
          {body}
        </>
      ) : body, floating)}
    </div>
  );
}
