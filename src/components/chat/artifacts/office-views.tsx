import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Loader2, StickyNote } from "lucide-react";

import { locale, t } from "@/i18n";
import { api, type DeckBlock, type DeckSlide, type SheetValue } from "@/lib/api";
import { cn } from "@/lib/utils";
import { errorText } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";

function useParsed<T>(text: string, parse: (text: string) => Promise<T>): { value: T | null; error: string | null; retry: () => void } {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      parse(text).then(
        (v) => {
          if (!live) return;
          setValue(v);
          setError(null);
        },
        (err) => live && setError(errorText(err)),
      );
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [text, parse, attempt]);
  return { value, error, retry: () => setAttempt((n) => n + 1) };
}

function Inline({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    const token = match[0];
    if (token.startsWith("**")) parts.push(<strong key={at}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith("`")) parts.push(<code key={at} className="rounded-[0.25em] bg-black/[0.06] px-[0.3em] font-mono text-[0.88em]">{token.slice(1, -1)}</code>);
    else if (token.startsWith("[")) parts.push(<span key={at} className="text-[#2563eb]">{token.slice(1, token.indexOf("]"))}</span>);
    else parts.push(<em key={at}>{token.slice(1, -1)}</em>);
    last = at + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

function Block({ block }: { block: DeckBlock }) {
  if (block.type === "code") return <pre className="overflow-hidden rounded-[0.4em] bg-black/[0.04] px-[0.8em] py-[0.5em] font-mono text-[0.7em] leading-snug whitespace-pre-wrap text-[#4a5160]">{block.text}</pre>;
  if (block.type === "para") {
    return (
      <p className="text-[0.9em] leading-snug text-[#1f2330]">
        <Inline text={block.text} />
      </p>
    );
  }
  const numbered = /^(\d+)\.\s+(.*)$/.exec(block.text);
  return (
    <div className="flex gap-[0.5em]" style={{ paddingLeft: `${block.level * 1.4}em` }}>
      <span aria-hidden="true" className={cn("shrink-0 select-none text-[#7c5cff] tabular-nums", block.level > 0 ? "text-[0.85em]" : "text-[0.95em]")}>{numbered ? `${numbered[1]}.` : block.level === 0 ? "•" : "–"}</span>
      <p className={cn("min-w-0 leading-snug text-[#1f2330]", block.level > 0 ? "text-[0.85em]" : "text-[0.95em]")}>
        <Inline text={numbered ? numbered[2] : block.text} />
      </p>
    </div>
  );
}

function Stage({ slide, scale = 1 }: { slide: DeckSlide; scale?: number }) {
  const cover = slide.title !== null && slide.body.every((b) => b.type === "para") && slide.body.length <= 2;
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-white text-left shadow-sm ring-1 ring-black/10" style={{ fontSize: `${scale}rem` }}>
      <div className={cn("absolute inset-0 flex flex-col px-[5%] py-[4.5%]", cover && "justify-center")}>
        {slide.title && (
          <h2 className={cn("font-bold tracking-tight text-[#1f2330]", cover ? "text-[2.4em] leading-tight" : "mb-[0.6em] text-[1.7em] leading-tight")}>
            <Inline text={slide.title} />
          </h2>
        )}
        <div className={cn("min-h-0 space-y-[0.45em] overflow-hidden", cover && "text-[1.2em] text-[#4a5160]")}>
          {slide.body.map((block, i) => (
            <Block key={i} block={block} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function SlidesView({ text }: { text: string }) {
  const L = t.chat.artifacts.slides;
  const parsed = useParsed(text, api.deckParse);
  const slides = parsed.value;
  const [index, setIndex] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const count = slides?.length ?? 0;
  const at = Math.min(index, Math.max(0, count - 1));

  useEffect(() => {
    strip.current?.querySelector<HTMLElement>(`[data-slide="${at}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [at]);

  if (!slides && parsed.error) return <InlineError message={parsed.error} onRetry={parsed.retry} className="p-8" />;
  if (!slides) {
    return (
      <p className="flex items-center gap-2 p-8 text-[13px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t.common.loading}
      </p>
    );
  }
  if (count === 0) return <p className="p-8 text-[13px] text-muted-foreground">{L.empty}</p>;
  const slide = slides[at];
  const go = (delta: number) => setIndex(Math.max(0, Math.min(count - 1, at + delta)));
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "PageDown") {
      e.preventDefault();
      go(1);
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      go(-1);
    }
  };
  return (
    <div className="flex min-h-full flex-col gap-4 p-5 outline-none" tabIndex={0} onKeyDown={onKey} aria-label={L.label} aria-roledescription="carousel">
      <div aria-live="polite" aria-label={L.of(at + 1, count)}>
        <Stage slide={slide} />
      </div>
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => go(-1)} disabled={at === 0} aria-label={L.previous} className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-40">
          <ChevronLeft className="size-4" />
        </button>
        <span className="text-[12px] text-muted-foreground tabular-nums">{L.of(at + 1, count)}</span>
        <button type="button" onClick={() => go(1)} disabled={at === count - 1} aria-label={L.next} className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-40">
          <ChevronRight className="size-4" />
        </button>
      </div>
      {slide.notes && (
        <div className="rounded-xl bg-background/50 px-4 py-3 ring-1 ring-inset ring-border/60">
          <p className="mb-1 flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground">
            <StickyNote className="size-3.5" /> {L.notes}
          </p>
          <p className="text-[13px] leading-6 whitespace-pre-wrap text-foreground/85">{slide.notes}</p>
        </div>
      )}
      {count > 1 && (
        <div ref={strip} className="flex gap-2.5 overflow-x-auto pb-1 scrollbar-thin" role="tablist" aria-label={L.all}>
          {slides.map((s, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              data-slide={i}
              aria-selected={i === at}
              aria-label={L.goTo(i + 1, s.title ?? "")}
              onClick={() => setIndex(i)}
              className={cn("w-36 shrink-0 cursor-pointer rounded-lg p-0.5 outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring", i === at ? "ring-2 ring-brand-violet" : "ring-1 ring-border/60 hover:ring-border")}
            >
              <Stage slide={s} scale={0.22} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function columnName(index: number): string {
  let name = "";
  let n = index;
  for (;;) {
    name = String.fromCharCode(65 + (n % 26)) + name;
    if (n < 26) return name;
    n = Math.floor(n / 26) - 1;
  }
}

function delimiterOf(text: string): string {
  const first = text.split("\n").find((l) => l.trim() !== "") ?? "";
  let commas = 0;
  let semicolons = 0;
  let quoted = false;
  let depth = 0;
  for (const c of first) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === "(") depth++;
    else if (!quoted && c === ")") depth--;
    else if (!quoted && depth <= 0 && c === ",") commas++;
    else if (!quoted && depth <= 0 && c === ";") semicolons++;
  }
  return semicolons > commas ? ";" : ",";
}

export function parseRows(text: string): string[][] {
  const split = delimiterOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let touched = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    touched = true;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
      continue;
    }
    if (c === '"' && cell === "") quoted = true;
    else if (c === split) {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      touched = false;
    } else if (c !== "\r") cell += c;
  }
  if (touched || cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function shown(value: SheetValue | undefined): string {
  if (!value || value.type === "empty") return "";
  if (value.type === "number") return value.value.toLocaleString(locale(), { maximumFractionDigits: 10 });
  if (value.type === "bool") return value.value ? "TRUE" : "FALSE";
  return value.value;
}

export function SheetView({ text, onEditCell }: { text: string; onEditCell?: (row: number, col: number, value: string) => Promise<void> }) {
  const L = t.chat.artifacts.sheet;
  const evaluated = useParsed(text, api.sheetEvaluate);
  const values = evaluated.value;
  const raw = useMemo(() => parseRows(text), [text]);
  const [selected, setSelected] = useState<[number, number]>([0, 0]);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const rows = Math.max(raw.length, values?.length ?? 0) + (onEditCell ? 1 : 0);
  const cols = Math.max(1, ...raw.map((r) => r.length)) + (onEditCell ? 1 : 0);
  const [r, c] = selected;
  const current = raw[r]?.[c] ?? "";

  const commit = async (value: string) => {
    if (!onEditCell || value === current) {
      setEditing(null);
      return;
    }
    setSaving(true);
    try {
      await onEditCell(r, c, value);
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  const move = (dr: number, dc: number) => setSelected(([y, x]) => [Math.max(0, Math.min(rows - 1, y + dr)), Math.max(0, Math.min(cols - 1, x + dc))]);
  const onKey = (e: KeyboardEvent) => {
    if (editing !== null) return;
    const keys: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Tab: [0, e.shiftKey ? -1 : 1] };
    if (keys[e.key]) {
      e.preventDefault();
      move(...keys[e.key]);
    } else if ((e.key === "Enter" || e.key === "F2") && onEditCell) {
      e.preventDefault();
      setEditing(current);
    } else if ((e.key === "Delete" || e.key === "Backspace") && onEditCell && current) {
      e.preventDefault();
      void commit("");
    } else if (onEditCell && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      setEditing(e.key);
    }
  };

  return (
    <div className="flex min-h-full flex-col">
      <InlineError message={evaluated.error} onRetry={evaluated.retry} className="px-4 py-2" />
      <div className="sticky top-0 z-20 flex items-center gap-2 border-b border-border/60 bg-card px-3 py-1.5">
        <span className="w-12 shrink-0 rounded-md bg-background/60 px-1.5 py-0.5 text-center font-mono text-[11.5px] text-muted-foreground ring-1 ring-inset ring-border/60">{`${columnName(c)}${r + 1}`}</span>
        <span className="font-mono text-[12px] text-muted-foreground italic">fx</span>
        {editing !== null ? (
          <input
            autoFocus
            value={editing}
            disabled={saving}
            onChange={(e) => setEditing(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void commit(editing).then(() => move(1, 0));
              } else if (e.key === "Escape") {
                e.preventDefault();
                setEditing(null);
              }
            }}
            onBlur={() => void commit(editing)}
            aria-label={L.cell(`${columnName(c)}${r + 1}`)}
            className="min-w-0 flex-1 rounded-md bg-background px-2 py-1 font-mono text-[12.5px] text-foreground ring-1 ring-inset ring-brand-violet/50 outline-none"
          />
        ) : (
          <span className="min-w-0 flex-1 truncate px-2 py-1 font-mono text-[12.5px] text-foreground/85" title={current}>
            {current || <span className="text-muted-foreground/60">{onEditCell ? L.editHint : ""}</span>}
          </span>
        )}
        {saving && <Loader2 className="size-3.5 animate-spin text-brand-cyan" />}
      </div>
      <div className="overflow-auto outline-none scrollbar-thin" tabIndex={0} onKeyDown={onKey} role="grid" aria-label={L.label} aria-rowcount={rows} aria-colcount={cols}>
        <table className="border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th className="sticky top-0 left-0 z-10 h-7 w-10 border-r border-b border-border/60 bg-muted/60" />
              {Array.from({ length: cols }, (_, x) => (
                <th key={x} className={cn("sticky top-0 h-7 min-w-24 border-r border-b border-border/60 bg-muted/60 px-2 text-[11px] font-medium text-muted-foreground", x === c && "bg-brand-violet/15 text-foreground")}>
                  {columnName(x)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }, (_, y) => (
              <tr key={y}>
                <th className={cn("sticky left-0 h-7 w-10 border-r border-b border-border/60 bg-muted/60 px-2 text-right text-[11px] font-medium text-muted-foreground", y === r && "bg-brand-violet/15 text-foreground")}>{y + 1}</th>
                {Array.from({ length: cols }, (_, x) => {
                  const value = values?.[y]?.[x];
                  const isFormula = (raw[y]?.[x] ?? "").trimStart().startsWith("=");
                  const active = y === r && x === c;
                  return (
                    <td
                      key={x}
                      role="gridcell"
                      aria-selected={active}
                      onClick={() => setSelected([y, x])}
                      onDoubleClick={() => {
                        setSelected([y, x]);
                        if (onEditCell) setEditing(raw[y]?.[x] ?? "");
                      }}
                      title={isFormula ? raw[y]?.[x] : undefined}
                      className={cn(
                        "h-7 max-w-72 cursor-cell truncate border-r border-b border-border/40 px-2",
                        value?.type === "number" ? "text-right tabular-nums" : "text-left",
                        value?.type === "error" ? "text-destructive" : "text-foreground/90",
                        y === 0 && value?.type === "text" && "font-semibold",
                        isFormula && "bg-brand-cyan/[0.04]",
                        active && "relative outline-2 -outline-offset-2 outline-brand-violet",
                      )}
                    >
                      {shown(value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
