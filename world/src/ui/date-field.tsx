import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";

import { cn } from "./utils";
import { useFloatingContainer } from "./floating-layer";
import { Picker } from "./picker";
import { useLang, useUi } from "./i18n";

let current = "en-GB";
const locale = () => current;

function formatMemoryDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso || "—";
  return new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
  ).toLocaleDateString(current, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

const MIN_YEAR = 1900;
const FUTURE_YEARS = 10;
const PANEL_WIDTH = 312;
const GAP = 8;

function firstDayOfWeek(): number {
  try {
    const loc = new Intl.Locale(locale()) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info) return info.firstDay % 7;
  } catch {
    return 1;
  }
  return locale().endsWith("-US") ? 0 : 1;
}

function calendarNames(weekStart: number) {
  const tag = locale();
  const short = new Intl.DateTimeFormat(tag, { weekday: "short" });
  const long = new Intl.DateTimeFormat(tag, { weekday: "long" });
  const monthName = new Intl.DateTimeFormat(tag, { month: "long" });
  const weekdays = Array.from({ length: 7 }, (_, i) => {
    const day = (weekStart + i) % 7;
    const date = new Date(2026, 0, 4 + day);
    return { day, short: short.format(date), long: long.format(date) };
  });
  const months = Array.from({ length: 12 }, (_, i) =>
    monthName.format(new Date(2026, i, 1)),
  );
  const dayName = (date: Date) => long.format(date);
  return { weekdays, months, dayName };
}

function parseIso(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function toIso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function addMonths(date: Date, months: number): Date {
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const last = new Date(
    target.getFullYear(),
    target.getMonth() + 1,
    0,
  ).getDate();
  return new Date(
    target.getFullYear(),
    target.getMonth(),
    Math.min(date.getDate(), last),
  );
}

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  initialMonth?: string;
  placeholder?: string;
  clearable?: boolean;
  todayShortcut?: boolean;
  disabled?: boolean;
  align?: "left" | "right";
  size?: "default" | "sm";
  className?: string;
}

export function DateField({
  label,
  value,
  onChange,
  min,
  max,
  initialMonth,
  placeholder,
  clearable = false,
  todayShortcut = true,
  disabled = false,
  align = "left",
  size = "default",
  className,
}: Props) {
  const lang = useLang();
  current = lang === "tr" ? "tr-TR" : "en-GB";
  const t = { ui: { dateField: useUi().dateField } };
  placeholder ??= t.ui.dateField.placeholder;
  const floatingContainer = useFloatingContainer();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const dayRefs = useRef(new Map<string, HTMLButtonElement>());
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    maxHeight: number;
  } | null>(null);
  const [cursor, setCursor] = useState<Date>(() => startOfToday());
  const [focusDay, setFocusDay] = useState(false);
  const weekStart = useMemo(firstDayOfWeek, [lang]);
  const names = useMemo(() => calendarNames(weekStart), [weekStart, lang]);

  const selected = parseIso(value);
  const minDate = min ? parseIso(min) : null;
  const maxDate = max ? parseIso(max) : null;
  const today = startOfToday();
  const todayIso = toIso(today);

  const clamp = useCallback(
    (date: Date) => {
      if (minDate && date < minDate) return minDate;
      if (maxDate && date > maxDate) return maxDate;
      return date;
    },
    [minDate?.getTime(), maxDate?.getTime()],
  );

  function isBlocked(date: Date): boolean {
    return (
      (minDate !== null && date < minDate) ||
      (maxDate !== null && date > maxDate)
    );
  }

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const height = panelRef.current
      ? Math.max(panelRef.current.offsetHeight, panelRef.current.scrollHeight)
      : 380;
    const spaceBelow = window.innerHeight - rect.bottom - GAP;
    const top =
      spaceBelow >= height || rect.top < height + GAP
        ? rect.bottom + GAP
        : rect.top - GAP - height;
    const preferred = align === "right" ? rect.right - PANEL_WIDTH : rect.left;
    const left = Math.min(
      Math.max(GAP, preferred),
      window.innerWidth - PANEL_WIDTH - GAP,
    );
    const at = Math.max(GAP, top);
    setPosition({
      top: at,
      left,
      maxHeight: Math.max(0, window.innerHeight - at - GAP),
    });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
  }, [open, place, cursor]);

  useEffect(() => {
    if (!open) return;
    function onPointer(e: MouseEvent) {
      const target = e.target as Node;
      // The month and year pickers open their lists beside the panel, in the same floating layer.
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target) ||
        (target instanceof Element && target.closest("[data-picker-list]"))
      )
        return;
      setOpen(false);
    }
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open || !focusDay || !position) return;
    dayRefs.current.get(toIso(cursor))?.focus();
  }, [open, focusDay, cursor, position]);

  const years = useMemo(() => {
    const reach = Math.max(
      today.getFullYear(),
      cursor.getFullYear(),
      selected?.getFullYear() ?? 0,
      minDate?.getFullYear() ?? 0,
    );
    const top = maxDate
      ? maxDate.getFullYear()
      : reach + (minDate ? FUTURE_YEARS : 0);
    const bottom = minDate
      ? Math.max(MIN_YEAR, minDate.getFullYear())
      : Math.min(MIN_YEAR, cursor.getFullYear());
    const list: number[] = [];
    for (let y = top; y >= bottom; y--) list.push(y);
    return list;
  }, [
    minDate?.getFullYear(),
    maxDate?.getFullYear(),
    today.getFullYear(),
    cursor.getFullYear(),
    selected?.getFullYear(),
  ]);

  const cells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const leading = (first.getDay() - weekStart + 7) % 7;
    const count = new Date(
      cursor.getFullYear(),
      cursor.getMonth() + 1,
      0,
    ).getDate();
    const out: (Date | null)[] = Array.from({ length: leading }, () => null);
    for (let d = 1; d <= count; d++)
      out.push(new Date(cursor.getFullYear(), cursor.getMonth(), d));
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [cursor.getFullYear(), cursor.getMonth(), weekStart]);

  function openPanel(byKeyboard: boolean) {
    if (disabled) return;
    const fallback = initialMonth ? parseIso(`${initialMonth}-01`) : null;
    setCursor(clamp(selected ?? fallback ?? today));
    setFocusDay(byKeyboard);
    setPosition(null);
    setOpen(true);
  }

  function pick(date: Date | null) {
    onChange(date ? toIso(date) : "");
    setOpen(false);
    triggerRef.current?.focus();
  }

  function moveCursor(next: Date) {
    setCursor(clamp(next));
    setFocusDay(true);
  }

  function onGridKey(e: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(cursor, -1),
      ArrowRight: () => addDays(cursor, 1),
      ArrowUp: () => addDays(cursor, -7),
      ArrowDown: () => addDays(cursor, 7),
      PageUp: () => addMonths(cursor, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(cursor, e.shiftKey ? 12 : 1),
      Home: () => addDays(cursor, -((cursor.getDay() - weekStart + 7) % 7)),
      End: () => addDays(cursor, 6 - ((cursor.getDay() - weekStart + 7) % 7)),
    };
    if (moves[e.key]) {
      e.preventDefault();
      moveCursor(moves[e.key]());
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!isBlocked(cursor)) pick(cursor);
    }
  }

  function onPanelTab(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Tab") return;
    const items = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [tabindex="0"]',
      ) ?? [],
    ).filter((el) => el.tabIndex >= 0);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      e.stopPropagation();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      e.stopPropagation();
      first.focus();
    }
  }

  const viewKey = cursor.getFullYear() * 12 + cursor.getMonth();
  const prevDisabled =
    minDate !== null &&
    viewKey <= minDate.getFullYear() * 12 + minDate.getMonth();
  const nextDisabled =
    maxDate !== null &&
    viewKey >= maxDate.getFullYear() * 12 + maxDate.getMonth();
  const cursorIso = toIso(cursor);

  const panel = open
    ? createPortal(
        <div
          ref={panelRef}
          data-floating-panel=""
          role="dialog"
          aria-label={label}
          onKeyDown={onPanelTab}
          style={{
            position: "fixed",
            top: position?.top ?? -9999,
            left: position?.left ?? -9999,
            width: PANEL_WIDTH,
            maxHeight: position?.maxHeight,
            visibility: position ? "visible" : "hidden",
          }}
          className="z-[60] overflow-y-auto overscroll-contain scrollbar-thin rounded-2xl border border-border/80 bg-card/95 p-4 shadow-[0_30px_70px_-20px_rgb(0_0_0/0.75)] ring-1 ring-white/[0.04] backdrop-blur-xl"
        >
          <div className="mb-3 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => moveCursor(addMonths(cursor, -1))}
              disabled={prevDisabled}
              aria-label={t.ui.dateField.previousMonth}
              className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ChevronLeft className="size-4" />
            </button>
            <div className="grid min-w-0 flex-1 grid-cols-[1fr_88px] gap-1.5">
              <Picker
                aria-label={t.ui.dateField.month}
                value={String(cursor.getMonth())}
                options={names.months.map((name, i) => ({ value: String(i), label: name }))}
                onChange={(month) =>
                  setCursor(
                    clamp(
                      new Date(
                        cursor.getFullYear(),
                        Number(month),
                        Math.min(cursor.getDate(), 28),
                      ),
                    ),
                  )
                }
                className="h-8 rounded-lg py-0 pl-2.5 text-[13px]"
              />
              <Picker
                aria-label={t.ui.dateField.year}
                value={String(cursor.getFullYear())}
                options={years.map((y) => ({ value: String(y), label: String(y) }))}
                onChange={(year) =>
                  setCursor(
                    clamp(
                      new Date(
                        Number(year),
                        cursor.getMonth(),
                        Math.min(cursor.getDate(), 28),
                      ),
                    ),
                  )
                }
                className="h-8 rounded-lg py-0 pl-2.5 text-[13px] tabular-nums"
                listClassName="tabular-nums"
              />
            </div>
            <button
              type="button"
              onClick={() => moveCursor(addMonths(cursor, 1))}
              disabled={nextDisabled}
              aria-label={t.ui.dateField.nextMonth}
              className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 pb-1" aria-hidden="true">
            {names.weekdays.map((w) => (
              <span
                key={w.day}
                title={w.long}
                className={cn(
                  "grid h-7 place-items-center text-[11px] font-medium",
                  w.day === 0 || w.day === 6
                    ? "text-muted-foreground/70"
                    : "text-muted-foreground",
                )}
              >
                {w.short}
              </span>
            ))}
          </div>

          <div
            role="grid"
            aria-label={`${names.months[cursor.getMonth()]} ${cursor.getFullYear()}`}
            onKeyDown={onGridKey}
            className="grid grid-cols-7 gap-1"
          >
            {Array.from({ length: cells.length / 7 }, (_, w) => (
              <div key={w} role="row" className="contents">
                {cells.slice(w * 7, w * 7 + 7).map((day, j) => {
                  const i = w * 7 + j;
                  if (day === null)
                    return (
                      <span key={`e${i}`} role="gridcell" className="size-9" />
                    );
                  const iso = toIso(day);
                  const isSelected = iso === value;
                  const isToday = iso === todayIso;
                  const blocked = isBlocked(day);
                  const isCursor = iso === cursorIso;
                  return (
                    <button
                      key={iso}
                      ref={(el) => {
                        if (el) dayRefs.current.set(iso, el);
                        else dayRefs.current.delete(iso);
                      }}
                      type="button"
                      role="gridcell"
                      tabIndex={isCursor ? 0 : -1}
                      onClick={() => pick(day)}
                      onFocus={() => setCursor(day)}
                      disabled={blocked}
                      aria-selected={isSelected}
                      aria-current={isToday ? "date" : undefined}
                      aria-label={`${formatMemoryDate(iso)} ${names.dayName(day)}`}
                      className={cn(
                        "relative grid size-9 cursor-pointer place-items-center rounded-lg text-[13px] tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:text-muted-foreground/30",
                        isSelected
                          ? "bg-gradient-to-br from-primary-from to-primary-to font-semibold text-primary-foreground shadow-[0_8px_18px_-8px_var(--brand-violet)]"
                          : isToday
                            ? "text-brand-cyan ring-1 ring-inset ring-brand-cyan/45 hover:bg-accent"
                            : "text-foreground/90 hover:bg-accent",
                      )}
                    >
                      {day.getDate()}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-border/70 pt-3">
            {todayShortcut ? (
              <button
                type="button"
                onClick={() => pick(today)}
                disabled={isBlocked(today)}
                className="cursor-pointer rounded-md px-2 py-1 text-[12.5px] font-medium text-brand-cyan outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t.ui.dateField.today}
              </button>
            ) : (
              <span className="text-[11.5px] text-muted-foreground">
                {t.ui.dateField.selected}
              </span>
            )}
            <span className="text-[11.5px] text-muted-foreground tabular-nums">
              {selected ? formatMemoryDate(value) : t.ui.dateField.none}
            </span>
          </div>
        </div>,
        floatingContainer,
      )
    : null;

  return (
    <div className={cn("relative", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`${label}: ${selected ? formatMemoryDate(value) : placeholder}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={(e) => (open ? setOpen(false) : openPanel(e.detail === 0))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            openPanel(true);
          } else if (e.key === "Tab" && !e.shiftKey && open) {
            e.preventDefault();
            setFocusDay(true);
            dayRefs.current.get(toIso(cursor))?.focus();
          }
        }}
        className={cn(
          "flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg bg-input pl-3.5 text-left ring-1 ring-inset ring-border outline-none transition-[box-shadow,background-color] hover:ring-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          size === "sm" ? "h-9 text-[13px]" : "h-10 text-sm",
          clearable && selected ? "pr-9" : "pr-3.5",
          open && "ring-2 ring-brand-violet/60 hover:ring-brand-violet/60",
        )}
      >
        <CalendarDays
          className="size-4 shrink-0 text-brand-cyan"
          aria-hidden="true"
        />
        <span
          className={cn(
            "truncate tabular-nums",
            selected ? "text-foreground" : "text-muted-foreground/80",
          )}
        >
          {selected ? formatMemoryDate(value) : placeholder}
        </span>
      </button>
      {clearable && selected && !disabled && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={t.ui.dateField.clear(label)}
          className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" />
        </button>
      )}
      {panel}
    </div>
  );
}
