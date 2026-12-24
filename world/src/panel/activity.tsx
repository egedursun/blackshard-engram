import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Coffee, HeartPulse, History, ScrollText, Trash2, Wrench, X, type LucideIcon } from "lucide-react";

import type { ActivityPage, ActivityRecord } from "../protocol";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../ui/alert-dialog";
import { Badge } from "../ui/badge";
import { CodeBlock } from "../ui/chat/code-block";
import { IconButton } from "../ui/chat/controls";
import { Markdown } from "../ui/chat/markdown";
import { FloatingLayerContext } from "../ui/floating-layer";
import { Button } from "../ui/button";
import { LoadError } from "../ui/load-error";
import { Block, DetailHeader, DetailPending, EmptyState, Facts, ListControls, ListFooter, ListPending, ListRow, MasterDetail, SPLIT_MAX, SPLIT_MIN, type Picker } from "../ui/master-detail";
import { RowMenu } from "../ui/row-menu";
import { DateField } from "../ui/date-field";
import { Disclosure } from "../ui/disclosure";
import { ReadableWords, Section } from "../ui/chat/trace";
import { keyLabel, valueLabel } from "./words";
import { Toggle } from "../ui/toggle";
import { cn } from "../ui/utils";
import { ACTIVITIES, activityName, ITEMS, itemName, TOOLS, toolName } from "../names";
import { humanTool } from "../presence/human";
import { blank, clock, oneLine, PAGE, pageLabel, pretty, queryOf, took, type Filters } from "../life/format";
import { label, options, say, type Lang } from "../life/words";
import { ApiError } from "./client";
import { useController, usePanel } from "./hooks";
import { say as sayText, t } from "./strings";

export const SEARCH_DEBOUNCE_MS = 250;

const KIND: Record<string, { icon: LucideIcon; tile: string }> = {
  tool: { icon: Wrench, tile: "bg-brand-violet/12 text-brand-lavender ring-brand-violet/25" },
  life: { icon: HeartPulse, tile: "bg-brand-cyan/10 text-brand-cyan ring-brand-cyan/25" },
  leisure: { icon: Coffee, tile: "bg-brand-pink/10 text-brand-pink ring-brand-pink/25" },
};

const STATUS: Record<string, "success" | "cyan" | "destructive" | "warning" | "default"> = {
  done: "success",
  running: "cyan",
  error: "destructive",
  denied: "destructive",
  cut: "warning",
  cancelled: "default",
};

const STATUS_TEXT: Record<string, string> = {
  done: "text-success",
  running: "text-brand-cyan",
  error: "text-destructive",
  denied: "text-destructive",
  cut: "text-warning",
  cancelled: "text-muted-foreground",
};

function kindOf(kind: string) {
  return KIND[kind] ?? KIND.tool;
}

function KindTile({ kind, large = false }: { kind: string; large?: boolean }) {
  const k = kindOf(kind);
  const Icon = k.icon;
  return (
    <span className={cn("grid shrink-0 place-items-center ring-1 ring-inset", large ? "mt-0.5 size-10 rounded-xl" : "size-8 rounded-lg", k.tile)}>
      <Icon className={large ? "size-[18px]" : "size-4"} aria-hidden="true" />
    </span>
  );
}

export function peekOf(input: string, lang: Lang = "en"): string {
  const human = valueLabel(lang);
  try {
    const v = JSON.parse(input) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const parts = Object.entries(v as Record<string, unknown>)
        .filter(([k, x]) => !/(^|_)(id|ids|call|job)$/i.test(k) && (typeof x === "string" || typeof x === "number") && String(x).trim() !== "")
        .map(([, x]) => human(String(x)).replace(/\s+/g, " ").trim());
      return oneLine(parts.join(" · "), 80);
    }
  } catch {
    return oneLine(input, 80);
  }
  return "";
}

export function recordTitle(r: Pick<ActivityRecord, "kind" | "name">, lang: Lang): { title: string; id: string | null } {
  const name = r.kind === "tool" ? (toolName(r.name) ?? activityName(r.name)) : (activityName(r.name) ?? toolName(r.name));
  return { title: name ? name[lang] : humanTool(r.name, lang), id: null };
}

const Row = memo(function Row({ r, selected, lang, onPick }: { r: ActivityRecord; selected: boolean; lang: Lang; onPick: (id: number) => void }) {
  const peek = peekOf(r.input, lang);
  const head = recordTitle(r, lang);
  const item = itemName(r.item);
  return (
    <ListRow selected={selected} onSelect={() => onPick(r.id)} lead={<KindTile kind={r.kind} />} className="[&>div]:py-2.5">
      <span data-record={r.id} className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span data-title className="truncate text-[13.5px] font-medium text-foreground/90">{head.title}</span>
          {item && <span data-item className="truncate text-[11.5px] text-muted-foreground">{item[lang]}</span>}
        </span>
        <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11.5px] text-muted-foreground tabular-nums">
          <span className={STATUS_TEXT[r.status] ?? "text-muted-foreground"}>{label("status", r.status, lang)}</span>
          <span aria-hidden="true">·</span>
          <span>{clock(r.started_at, lang)}</span>
          {r.ended_at !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span>{took(r.started_at, r.ended_at, lang)}</span>
            </>
          )}
          {r.forced && <span className="rounded-full bg-warning/10 px-1.5 py-px text-[10.5px] font-medium text-warning ring-1 ring-inset ring-warning/25">{say("forced", lang)}</span>}
        </span>
        {peek && <span data-peek className="mt-1 block truncate text-[12px] text-muted-foreground">{peek}</span>}
      </span>
    </ListRow>
  );
});

function Body({ label, text, empty, result }: { label: string; text: string | null; empty: string; result?: boolean }) {
  if (text === null || text.trim() === "" || text.trim() === "{}") {
    return (
      <Block title={label}>
        <p className="text-[12.5px] text-muted-foreground">{empty}</p>
      </Block>
    );
  }
  const json = pretty(text) !== text || /^\s*[[{]/.test(text);
  if (!json) {
    return (
      <Block title={label}>
        <div className="rounded-xl bg-background/40 px-4 py-3 ring-1 ring-inset ring-border/60">
          <Markdown text={text} className="text-[13.5px] leading-[1.65]" />
        </div>
      </Block>
    );
  }
  return (
    <div data-readable className="rounded-xl bg-background/40 px-4 py-3.5 ring-1 ring-inset ring-border/60">
      <Section label={label} text={text} empty={empty} result={result} />
    </div>
  );
}

function Raw({ record, lang }: { record: ActivityRecord; lang: Lang }) {
  const parts = [record.input, record.result].filter((x): x is string => !!x && x.trim() !== "" && x.trim() !== "{}").map((x) => pretty(x));
  if (!parts.length) return null;
  return (
    <Disclosure label={say("raw", lang)} tone="muted">
      <CodeBlock code={parts.join("\n\n")} wrap />
    </Disclosure>
  );
}

function Detail({ record, lang }: { record: ActivityRecord; lang: Lang }) {
  const head = recordTitle(record, lang);
  const facts = [
    { label: say("actor", lang), value: label("actor", record.actor, lang) },
    { label: say("source", lang), value: label("source", record.source, lang) },
    { label: say("started", lang), value: clock(record.started_at, lang) },
    { label: say("ended", lang), value: record.ended_at === null ? say("running", lang) : clock(record.ended_at, lang) },
    { label: say("took", lang), value: took(record.started_at, record.ended_at, lang) },
    ...(itemName(record.item) ? [{ label: say("item", lang), value: itemName(record.item)![lang] }] : []),
  ];
  return (
    <div data-detail={record.id} className="flex min-h-0 flex-1 flex-col">
      <DetailHeader
        icon={<KindTile kind={record.kind} large />}
        title={head.title}
        meta={
          <>
            <Badge variant="violet">{label("kind", record.kind, lang)}</Badge>
            <Badge variant={STATUS[record.status] ?? "default"}>{label("status", record.status, lang)}</Badge>
            {record.forced && <Badge variant="warning">{say("forced", lang)}</Badge>}
          </>
        }
      />
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5 scrollbar-thin">
        <div className="rounded-xl bg-background/40 px-4 py-3.5 ring-1 ring-inset ring-border/60">
          <Facts items={facts} />
        </div>
        <ReadableWords keyLabel={keyLabel(lang)} valueLabel={valueLabel(lang)}>
          <Body label={say("input", lang)} text={record.input} empty={say("noInput", lang)} />
          <Body label={say("result", lang)} text={record.result} empty={say("noResult", lang)} result />
        </ReadableWords>
        <Raw record={record} lang={lang} />
      </div>
    </div>
  );
}

function errorText(e: unknown, lang: Lang): string {
  if (e instanceof ApiError && e.status === 401) return say("signedOut", lang);
  if (e instanceof ApiError && e.text) return sayText(lang, e.text);
  return say("failed", lang);
}

const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);

export function namesFor(kind: string, lang: Lang): { value: string; label: string }[] {
  const tools = Object.entries(TOOLS).map(([id, n]) => ({ value: id, label: n[lang] }));
  const acts = Object.entries(ACTIVITIES)
    .filter(([id]) => !id.includes(".") && !id.startsWith("robot_"))
    .map(([id, n]) => ({ value: id, label: n[lang] }));
  return (kind === "tool" ? tools : kind ? acts : [...tools, ...acts]).sort(byName);
}

export function itemsFor(lang: Lang): { value: string; label: string }[] {
  return Object.entries(ITEMS)
    .map(([id, n]) => ({ value: id, label: n[lang] }))
    .sort(byName);
}

export const PRESETS = ["lastHour", "today", "yesterday", "last7"] as const;
type Preset = (typeof PRESETS)[number];

function local(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function presetRange(p: Preset, now = new Date()): { from: string; to: string } {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  if (p === "lastHour") return { from: local(new Date(now.getTime() - 3_600_000)), to: "" };
  if (p === "today") return { from: local(day), to: "" };
  if (p === "yesterday") {
    const y = new Date(day.getTime() - 86_400_000);
    return { from: local(y), to: local(new Date(day.getTime() - 60_000)) };
  }
  return { from: local(new Date(day.getTime() - 6 * 86_400_000)), to: "" };
}

export const SPLIT_KEY = "engram-world-activity-split";
export const SPLIT_DEFAULT = 380;

function storedSplit(doc: Document): number {
  try {
    const v = Number(doc.defaultView?.localStorage.getItem(SPLIT_KEY));
    return Number.isFinite(v) && v >= SPLIT_MIN && v <= SPLIT_MAX ? v : SPLIT_DEFAULT;
  } catch {
    return SPLIT_DEFAULT;
  }
}

export function ActivityWindow() {
  const c = useController();
  const open = usePanel((p) => p.ui.activityOpen);
  if (!open) return null;
  return createPortal(<Activity onClose={() => c.toggleActivity(false)} />, c.doc.body);
}

function Activity({ onClose }: { onClose: () => void }) {
  const c = useController();
  const lang = usePanel((p) => p.ui.lang);
  const [filters, setFilters] = useState<Filters>(blank);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState<ActivityPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [record, setRecord] = useState<ActivityRecord | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [split, setSplit] = useState(() => storedSplit(c.doc));
  const [preset, setPreset] = useState<Preset | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const typing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const round = useRef(0);

  const load = useCallback(
    async (f: Filters) => {
      const mine = ++round.current;
      try {
        const next = await c.api.activity(queryOf(f));
        if (mine !== round.current) return;
        setPage(next);
        setError(null);
      } catch (e) {
        if (mine === round.current) setError(errorText(e, lang));
      }
    },
    [c, lang],
  );

  useEffect(() => {
    void load(filters);
  }, [filters, load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || asking || c.ui.settingsOpen) return;
      if (c.doc.querySelector("[data-lightbox], [role=alertdialog]")) return;
      const inDetail = detailRef.current?.contains(c.doc.activeElement);
      if (inDetail) {
        e.preventDefault();
        listRef.current?.querySelector<HTMLElement>("[aria-current] button, li[data-selected] button, [aria-current=true]")?.focus();
        return;
      }
      onClose();
    };
    c.doc.addEventListener("keydown", onKey);
    return () => c.doc.removeEventListener("keydown", onKey);
  }, [c, asking, onClose]);

  const resize = (w: number) => {
    setSplit(w);
    try {
      c.doc.defaultView?.localStorage.setItem(SPLIT_KEY, String(w));
    } catch {
      void 0;
    }
  };

  useEffect(() => () => {
    if (typing.current) clearTimeout(typing.current);
  }, []);

  const set = (change: Partial<Filters>) => setFilters((f) => ({ ...f, ...change, offset: 0 }));

  const latest = useRef<number | null>(null);
  const pick = useCallback(
    async (id: number) => {
      latest.current = id;
      setChosen(id);
      setRecord(null);
      setRecordError(null);
      try {
        const r = await c.api.record(id);
        if (latest.current === id) setRecord(r);
      } catch (e) {
        if (latest.current === id) setRecordError(errorText(e, lang));
      }
    },
    [c, lang],
  );

  const search = (v: string) => {
    setQuery(v);
    if (typing.current) clearTimeout(typing.current);
    typing.current = setTimeout(() => set({ query: v }), SEARCH_DEBOUNCE_MS);
  };

  const all = say("all", lang);
  const choice = (group: "kind" | "actor" | "source" | "status") => [{ value: "", label: `${say(group, lang)}: ${all}` }, ...options(group).map((o) => ({ value: o, label: label(group, o, lang) }))];
  const sorts = options("sort").filter((o) => o !== "relevance" || filters.query.trim());
  const pickers: Picker[] = [
    ...(filters.idle ? [] : [{ label: say("kind", lang), value: filters.kind, options: choice("kind"), onChange: (v: string) => set({ kind: v }) }]),
    ...(filters.idle ? [] : [{ label: say("source", lang), value: filters.source, options: choice("source"), onChange: (v: string) => set({ source: v }) }]),
    { label: say("name", lang), value: filters.name, options: [{ value: "", label: `${say("name", lang)}: ${all}` }, ...namesFor(filters.idle ? "leisure" : filters.kind, lang)], onChange: (v: string) => set({ name: v }) },
    { label: say("item", lang), value: filters.item, options: [{ value: "", label: `${say("item", lang)}: ${all}` }, ...itemsFor(lang)], onChange: (v: string) => set({ item: v }) },
    { label: say("actor", lang), value: filters.actor, options: choice("actor"), onChange: (v) => set({ actor: v }) },
    { label: say("status", lang), value: filters.status, options: choice("status"), onChange: (v) => set({ status: v }) },
    ...(filters.idle
      ? []
      : [
          {
            label: say("forced", lang),
            value: filters.forced,
            options: [
              { value: "", label: `${say("forced", lang)}: ${all}` },
              { value: "true", label: say("forcedYes", lang) },
              { value: "false", label: say("forcedNo", lang) },
            ],
            onChange: (v: string) => set({ forced: v as Filters["forced"] }),
          },
        ]),
    {
      label: say("sort", lang),
      value: filters.sort,
      options: [{ value: "", label: label("sort", filters.query.trim() ? "relevance" : "newest", lang) }, ...sorts.map((o) => ({ value: o, label: label("sort", o, lang) }))],
      onChange: (v) => set({ sort: v }),
    },
  ];
  const active = Boolean(filters.query || filters.kind || filters.name || filters.item || filters.source || filters.actor || filters.status || filters.forced || filters.sort || filters.from || filters.to);
  const pageCount = page ? Math.max(1, Math.ceil(page.total / PAGE)) : 1;
  const current = page ? Math.floor(page.offset / PAGE) + 1 : 1;
  const hidden = page && !filters.idle ? page.hidden_idle : 0;
  const rows = useMemo(() => page?.records ?? [], [page]);

  const step = (delta: number, edge?: "first" | "last") => {
    if (!rows.length) return;
    const at = rows.findIndex((r) => r.id === chosen);
    const next = edge === "first" ? 0 : edge === "last" ? rows.length - 1 : at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + delta));
    const id = rows[next].id;
    void pick(id);
    requestAnimationFrame(() => {
      const el = listRef.current?.querySelector<HTMLElement>(`[data-record="${id}"]`)?.closest("button");
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "nearest" });
    });
  };

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === "ArrowDown" || e.key === "j") step(1);
    else if (e.key === "ArrowUp" || e.key === "k") step(-1);
    else if (e.key === "Home") step(0, "first");
    else if (e.key === "End") step(0, "last");
    else if (e.key === "Enter" && chosen !== null) detailRef.current?.focus();
    else return;
    e.preventDefault();
  };

  const clear = async () => {
    setAsking(false);
    try {
      const done = await c.api.clearActivity();
      setNote(null);
      c.toast({ tone: "success", title: say("removed2", lang), body: `${done.deleted} ${say("removed", lang)}` });
      setChosen(null);
      setRecord(null);
      await load(filters);
    } catch (e) {
      setNote(errorText(e, lang));
    }
  };

  const choosePreset = (p: Preset) => {
    if (preset === p) {
      setPreset(null);
      set({ from: "", to: "" });
    } else {
      setPreset(p);
      set(presetRange(p));
    }
  };
  const dates = (
    <div data-dates className="space-y-2">
      <div role="group" aria-label={say("when", lang)} className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <Button
            key={p}
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={preset === p}
            data-preset={p}
            onClick={() => choosePreset(p)}
            className={cn("h-7 rounded-full px-2.5 text-[11.5px]", preset === p && "bg-brand-violet/15 text-brand-lavender ring-brand-violet/40")}
          >
            {say(p, lang)}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <span className="block text-[11.5px] text-muted-foreground">{say("from", lang)}</span>
          <DateField label={say("from", lang)} value={filters.from.slice(0, 10)} onChange={(d) => {
              setPreset(null);
              set({ from: d ? `${d}T00:00` : "" });
            }} max={filters.to.slice(0, 10) || undefined} clearable size="sm" />
        </div>
        <div className="space-y-1">
          <span className="block text-[11.5px] text-muted-foreground">{say("to", lang)}</span>
          <DateField label={say("to", lang)} value={filters.to.slice(0, 10)} onChange={(d) => {
              setPreset(null);
              set({ to: d ? `${d}T23:59` : "" });
            }} min={filters.from.slice(0, 10) || undefined} clearable size="sm" align="right" />
        </div>
      </div>
    </div>
  );

  return (
    <section
      ref={setLayer}
      data-activity
      role="dialog"
      aria-modal="false"
      aria-labelledby="activity-title"
      className="fixed top-4 bottom-4 left-4 z-40 flex w-[calc(100%-var(--panel-w)-32px)] max-w-[1280px] animate-panel-in flex-col overflow-hidden rounded-2xl border border-border bg-popover/95 shadow-2xl backdrop-blur-xl motion-reduce:animate-none"
    >
      <FloatingLayerContext.Provider value={layer}>
        <header className="flex shrink-0 items-start gap-3.5 border-b border-border/70 px-6 pt-5 pb-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-violet/30 to-brand-cyan/20 text-brand-lavender ring-1 ring-inset ring-white/10">
            <History className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="activity-title" className="text-[17px] font-semibold tracking-tight text-foreground">
              {say("activityTitle", lang)}
            </h2>
            <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{say("activityBody", lang)}</p>
          </div>
          <div className="flex shrink-0 items-center gap-3 pt-1">
            <div data-idle className="flex items-center gap-2 rounded-lg bg-background/40 py-1.5 pr-2.5 pl-2 ring-1 ring-inset ring-border/60">
              <Toggle checked={filters.idle} onChange={(v) => set({ idle: v })} label={say("idleShow", lang)} />
              {hidden > 0 && (
                <span className="rounded-full bg-accent px-1.5 py-px text-[10.5px] text-muted-foreground tabular-nums">
                  {hidden} {say("idleHidden", lang)}
                </span>
              )}
            </div>
            <RowMenu label={say("more", lang)} items={[{ icon: Trash2, label: `${say("remove", lang)}…`, danger: true, onSelect: () => setAsking(true) }]} className="size-8" />
            <span aria-hidden="true" className="h-5 w-px bg-border/70" />
            <IconButton label={say("close", lang)} keys={["Esc"]} onClick={onClose} className="size-8">
              <X className="size-4" />
            </IconButton>
          </div>
        </header>
        {note && (
          <p role="status" className="border-b border-border/60 bg-success/[0.06] px-6 py-2 text-[12.5px] text-success">
            {note}
          </p>
        )}
        <div className="flex min-h-0 flex-1 flex-col p-4">
          <MasterDetail
            className="min-h-0 flex-1"
            listWidth={split}
            onListWidth={resize}
            splitLabel={say("resize", lang)}
            toolbar={
              <ListControls
                query={query}
                onQuery={search}
                placeholder={say("search", lang)}
                pickers={pickers}
                count={page && page.total > 0 ? `${page.total.toLocaleString(lang === "tr" ? "tr-TR" : "en-US")} ${say("records", lang)}` : ""}
                active={active}
                onClear={() => {
                  setPreset(null);
                  setQuery("");
                  setFilters((f) => ({ ...blank(), idle: f.idle }));
                }}
                extra={dates}
              />
            }
            list={
              error && !page ? (
                <LoadError compact title={say("listFailed", lang)} detail={error} onRetry={() => void load(filters)} />
              ) : !page ? (
                <ListPending lead />
              ) : rows.length === 0 ? (
                <EmptyState icon={ScrollText} title={active || filters.idle ? say("noMatch", lang) : say("none", lang)} body={active ? undefined : say("noneBody", lang)} />
              ) : (
                <ul className="space-y-0.5" ref={listRef} onKeyDown={onListKey} aria-label={say("activityTitle", lang)}>
                  {rows.map((r) => (
                    <Row key={r.id} r={r} selected={r.id === chosen} lang={lang} onPick={(id) => void pick(id)} />
                  ))}
                </ul>
              )
            }
            footer={page && page.total > 0 ? <ListFooter range={pageLabel(page)} page={current} pageCount={pageCount} onPage={(n) => setFilters((f) => ({ ...f, offset: (n - 1) * PAGE }))} /> : undefined}
            detail={
              chosen === null ? (
                <EmptyState icon={ScrollText} title={say("pickTitle", lang)} body={say("pick", lang)} />
              ) : recordError ? (
                <LoadError compact title={say("failed", lang)} detail={recordError} onRetry={() => void pick(chosen)} />
              ) : !record ? (
                <DetailPending />
              ) : (
                <div ref={detailRef} tabIndex={-1} data-detail-region className="flex min-h-0 flex-1 flex-col outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <Detail record={record} lang={lang} />
                </div>
              )
            }
          />
        </div>
        <AlertDialog open={asking} onOpenChange={setAsking}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{say("remove", lang)}</AlertDialogTitle>
              <AlertDialogDescription>{say("removeAsk", lang)}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t(lang, "cancel")}</AlertDialogCancel>
              <AlertDialogAction onClick={() => void clear()}>{say("remove", lang)}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </FloatingLayerContext.Provider>
    </section>
  );
}
