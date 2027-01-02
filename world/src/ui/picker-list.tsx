import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MutableRefObject, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Check, Search } from "lucide-react";

import { cn } from "./utils";
import { useFloatingContainer } from "./floating-layer";
import { useLang } from "./i18n";
import type { Opening, PickerOption, PickerProps } from "./picker";

// The open list of the kit's Picker (picker.tsx), loaded the first time a picker opens so the screen's first load stays
// small. Its words live here with it, in both languages, for the same reason.
const WORDS = {
  en: { search: "Search…", noMatch: (query: string) => `Nothing matches “${query}”`, empty: "Nothing to choose yet" },
  tr: { search: "Ara…", noMatch: (query: string) => `“${query}” ile eşleşen bir şey yok`, empty: "Henüz seçilecek bir şey yok" },
};

// Case and diacritic blind, the Turkish way: "Işık", "ışık", "isik" and "ISIK" all match each other.
export function fold(text: string): string {
  return text.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ı/g, "i").trim();
}

const GAP = 6;
const MIN_WIDTH = 220;
const MAX_HEIGHT = 360;
const TYPEAHEAD_MS = 600;

type Place = { top: number; left: number; width: number; maxHeight: number; above: boolean };

// Lists this long or longer show the search field; shorter ones open as a plain list.
export const SEARCH_FROM = 7;

export interface PickerListProps<T extends string> {
  picker: PickerProps<T>;
  id: string;
  trigger: RefObject<HTMLButtonElement | null>;
  keys: MutableRefObject<((e: KeyboardEvent) => void) | null>;
  opening: Opening;
  onClose: () => void;
}

function firstEnabled<T extends string>(list: PickerOption<T>[], from: number, step: 1 | -1): number {
  for (let i = from; i >= 0 && i < list.length; i += step) if (!list[i].disabled) return i;
  return -1;
}

export default function PickerList<T extends string>({ picker, id, trigger, keys, opening, onClose }: PickerListProps<T>) {
  const { value, options, onChange, searchPlaceholder, disabled, listClassName: className, "aria-label": label, "aria-labelledby": labelledBy } = picker;
  const searchable = picker.search ?? options.length >= SEARCH_FROM;
  const w = WORDS[useLang()];
  const floating = useFloatingContainer();
  const popRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [query, setQuery] = useState(searchable ? opening.text : "");
  const [place, setPlace] = useState<Place | null>(null);
  const [origin, setOrigin] = useState({ top: 0, left: 0 });

  const shown = useMemo(() => {
    const needle = fold(query);
    if (!needle) return options;
    return options.filter((o) => fold(`${o.label} ${o.hint ?? ""} ${o.keywords ?? ""}`).includes(needle));
  }, [options, query]);

  const [active, setActive] = useState(() => {
    if (searchable && opening.text) return 0;
    const chosen = options.findIndex((o) => o.value === value);
    const start = opening.at === "Home" ? firstEnabled(options, 0, 1) : opening.at === "End" ? firstEnabled(options, options.length - 1, -1) : chosen >= 0 ? chosen : firstEnabled(options, 0, 1);
    return Math.max(0, start);
  });

  const close = useCallback(
    (focus = true) => {
      if (focus) trigger.current?.focus();
      onClose();
    },
    [trigger, onClose],
  );

  const measure = useCallback(() => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    // A dialog or window the list portals into can hold fixed children relative to itself (a transform, a blur);
    // the probe at 0,0 says where that origin sits, so the list lands by the trigger either way.
    const zero = probeRef.current?.getBoundingClientRect();
    setOrigin({ top: zero?.top ?? 0, left: zero?.left ?? 0 });
    const width = Math.min(Math.max(rect.width, MIN_WIDTH), window.innerWidth - GAP * 2);
    const left = Math.min(Math.max(GAP, rect.left), window.innerWidth - width - GAP);
    const below = window.innerHeight - rect.bottom - GAP * 2;
    const above = rect.top - GAP * 2;
    const down = below >= Math.min(MAX_HEIGHT, 240) || below >= above;
    setPlace({ top: down ? rect.bottom + GAP : rect.top - GAP, left, width, maxHeight: Math.max(120, Math.min(MAX_HEIGHT, down ? below : above)), above: !down });
  }, [trigger]);

  function choose(index: number) {
    const option = shown[index];
    if (!option || option.disabled) return;
    close();
    if (option.value !== value) onChange(option.value);
  }

  function move(to: number | "first" | "last", step: 1 | -1 = 1) {
    if (shown.length === 0) return;
    const from = to === "first" ? 0 : to === "last" ? shown.length - 1 : Math.min(shown.length - 1, Math.max(0, to));
    const next = firstEnabled(shown, from, to === "last" ? -1 : to === "first" ? 1 : step);
    if (next >= 0) setActive(next);
  }

  // Jumps to the next option starting with what was typed in the last moment, as a native list does.
  function typeAhead(key: string, from = active) {
    const now = Date.now();
    const text = (now - typed.current.at < TYPEAHEAD_MS ? typed.current.text : "") + key;
    typed.current = { text, at: now };
    const needle = fold(text);
    const hit = [...shown.keys()].map((i) => (from + (text.length === 1 ? 1 : 0) + i) % shown.length).find((i) => !shown[i].disabled && fold(shown[i].label).startsWith(needle));
    if (hit !== undefined) setActive(hit);
  }

  function onKey(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    const steps: Record<string, () => void> = {
      ArrowDown: () => !e.altKey && move(active + 1, 1),
      ArrowUp: () => (e.altKey ? choose(active) : move(active - 1, -1)),
      PageDown: () => move(active + 10, 1),
      PageUp: () => move(active - 10, -1),
      Home: () => move("first"),
      End: () => move("last"),
      Enter: () => choose(active),
    };
    if (steps[e.key]) {
      e.preventDefault();
      steps[e.key]();
    } else if (e.key === "Tab") {
      // Back on the trigger before the browser moves focus, so Tab goes on from the field, as it does from a select.
      close();
    } else if (!searchable && e.key === " " && !typed.current.text) {
      e.preventDefault();
      choose(active);
    } else if (!searchable && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      typeAhead(e.key);
    }
  }
  keys.current = onKey;

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const button = trigger.current;
    if (!searchable && opening.text) typeAhead(opening.text, -1);
    function onPointer(e: MouseEvent) {
      const target = e.target as Node;
      if (button?.contains(target) || popRef.current?.contains(target)) return;
      close(false);
    }
    // On window, in the capture phase: before a dialog or date panel around the picker hears the Escape and closes.
    function onEscape(e: globalThis.KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close();
    }
    function onScroll(e: Event) {
      if (!popRef.current?.contains(e.target as Node)) measure();
    }
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("keydown", onEscape, true);
    document.addEventListener("mousedown", onPointer);
    return () => {
      keys.current = null;
      button?.removeAttribute("aria-activedescendant");
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onEscape, true);
      document.removeEventListener("mousedown", onPointer);
    };
    // Set up once per opening.
  }, []);

  useEffect(() => {
    if (disabled) close(false);
  }, [disabled, close]);

  useEffect(() => {
    if (active >= shown.length && shown.length > 0) setActive(Math.max(0, firstEnabled(shown, 0, 1)));
  }, [active, shown]);

  const optionId = (i: number) => `${id}-${i}`;
  const activeId = shown[active] ? optionId(active) : undefined;

  // With no search field the trigger keeps focus and points at the active row, as a select-only combobox does.
  useEffect(() => {
    if (searchable) return;
    if (activeId) trigger.current?.setAttribute("aria-activedescendant", activeId);
    else trigger.current?.removeAttribute("aria-activedescendant");
  }, [searchable, activeId, trigger]);

  // Focus moves to the search once the list is placed and shown; a hidden field cannot take it.
  const shownOnce = place !== null;
  useEffect(() => {
    if (shownOnce && searchable) inputRef.current?.focus({ preventScroll: true });
  }, [shownOnce, searchable]);

  useEffect(() => {
    if (place) listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [place, active]);

  // The list is named like its field: by the field's aria-label, or the <label> tied to the trigger.
  const named = label ?? (labelledBy ? undefined : trigger.current?.labels?.[0]?.textContent?.trim() || trigger.current?.title || undefined);

  return createPortal(
    <>
      <span ref={probeRef} aria-hidden="true" className="pointer-events-none fixed top-0 left-0 size-0" />
      <div
        ref={popRef}
        data-picker-list=""
        data-floating-panel=""
        onKeyDown={onKey}
        className="fixed z-[160] flex flex-col overflow-hidden rounded-xl bg-popover shadow-lg ring-1 ring-border/70 outline-none"
        style={
          place
            ? { top: place.top - origin.top, left: place.left - origin.left, width: place.width, maxHeight: place.maxHeight, transform: place.above ? "translateY(-100%)" : undefined }
            : { top: 0, left: 0, visibility: "hidden" }
        }
      >
        {searchable && (
          <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={id}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              aria-label={searchPlaceholder ?? w.search}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              placeholder={searchPlaceholder ?? w.search}
              spellCheck={false}
              autoComplete="off"
              data-picker-search=""
              className="h-9 min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground/70"
            />
          </div>
        )}
        <ul ref={listRef} id={id} role="listbox" aria-label={named} aria-labelledby={label ? undefined : labelledBy} className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 scrollbar-thin", className)}>
          {shown.map((o, i) => {
            const on = i === active;
            const picked = o.value === value;
            return (
              <li
                key={o.value}
                id={optionId(i)}
                data-index={i}
                data-value={o.value}
                role="option"
                aria-selected={picked}
                aria-disabled={o.disabled || undefined}
                data-active={on || undefined}
                onMouseMove={() => !o.disabled && !on && setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
                className={cn("flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-foreground/90 select-none transition-colors", on && "bg-accent text-foreground", o.disabled && "cursor-not-allowed opacity-45")}
              >
                {o.icon}
                <span className="min-w-0 flex-1">
                  <span data-label="" className={cn("block truncate", picked && "font-medium text-foreground")}>{o.label}</span>
                  {o.hint && <span data-hint="" className="block truncate text-[11.5px] text-muted-foreground">{o.hint}</span>}
                </span>
                <span className="grid size-4 shrink-0 place-items-center">{picked && <Check className="size-4 text-brand-lavender" aria-hidden="true" />}</span>
              </li>
            );
          })}
          {shown.length === 0 && (
            <li role="presentation" data-picker-empty="" className="px-3 py-5 text-center text-[12.5px] text-muted-foreground">
              {query.trim() ? w.noMatch(query.trim()) : w.empty}
            </li>
          )}
        </ul>
      </div>
    </>,
    floating,
  );
}
