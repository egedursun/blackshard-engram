import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Loader2, MessageCircleHeart, MessageSquare, Sparkles } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type ProactiveConversation, type ProactiveSettings, type ProactiveUnit, type ProactiveView } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorNote } from "@/components/chat/shared";
import { Toggle } from "@/components/chat/toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";
import { Advanced } from "./inner-states";
import { COMPACT, PEOPLE_PAGE, ProactiveRuns } from "./proactive-runs";
import { EmptyState } from "./panel";
import { LoadError, PanelError } from "@/components/ui/load-error";
import { Bar, Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { Avatar } from "@/components/ui/avatar";
import { Pagination, usePaged } from "@/components/ui/pagination";

const UNITS: ProactiveUnit[] = ["minute", "hour", "day", "week", "month"];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const OUTCOME_TONE = { spoke: "text-success", silent: "text-muted-foreground", error: "text-destructive" } as const;

function hour(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

export function useProactive() {
  const [view, setView] = useState<ProactiveView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(() => {
    api
      .proactive()
      .then((next) => {
        setView(next);
        setLoadError(null);
      })
      .catch((err) => setLoadError(toBackendError(err).message));
  }, []);
  useEffect(() => {
    load();
    let off: (() => void) | undefined;
    let cancelled = false;
    api
      .onProactiveChanged(load)
      .then((fn) => (cancelled ? fn() : (off = fn)))
      .catch(() => undefined);
    const timer = window.setInterval(load, 30_000);
    return () => {
      cancelled = true;
      off?.();
      window.clearInterval(timer);
    };
  }, [load]);
  return { view, setView, error, setError, loadError, load };
}

function Row({ label, hint, children, error, extra }: { label: string; hint?: string; children: React.ReactNode; error?: string | null; extra?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border/50 py-4 last:border-0">
      <div className="min-w-0 flex-1 basis-56 space-y-1">
        <Text variant="label">{label}</Text>
        {hint && <Text variant="caption">{hint}</Text>}
        {extra}
        {error && <p className="text-[12px] text-destructive">{error}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

function Reasons({ reasons }: { reasons: ProactiveView["lastReasons"] }) {
  const L = t.automation.proactive;
  const paged = usePaged(reasons, PEOPLE_PAGE);
  return (
    <section aria-label={L.reasonsTitle} className="border-t border-border/50 pt-4 pb-5">
      <div className="mb-3">
        <Text variant="label">{L.reasonsTitle}</Text>
        <Text variant="caption">{L.reasonsHint}</Text>
      </div>
      <ul className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr))]">
        {paged.visible.map((r, i) => {
          const who = r.person ?? L.you;
          return (
            <li key={`${who}-${i}`} className="flex min-w-0 gap-3 rounded-xl bg-muted/15 px-3.5 py-3 ring-1 ring-inset ring-border/60">
              <Avatar seed={r.person ?? "self"} name={r.person} className="size-7 rounded-full text-[12px]" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-medium text-foreground">{who}</p>
                <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{r.reason}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <Pagination page={paged.page} pageCount={paged.pageCount} onPageChange={paged.setPage} className={cn("mt-2", COMPACT)} />
    </section>
  );
}

export function ProactivePanel({ name, state, onOpenChat }: { name: string; state: ReturnType<typeof useProactive>; onOpenChat: (sessionId: string) => void }) {
  const L = t.automation.proactive;
  const { view, setView, error, setError, loadError, load } = state;
  const [count, setCount] = useState("");
  const [countError, setCountError] = useState<string | null>(null);
  const settings = view?.settings;
  const every = settings?.every;

  useEffect(() => {
    if (every !== undefined) setCount(String(every));
  }, [every]);

  const save = (patch: Partial<ProactiveSettings>) => {
    if (!view) return;
    const next = { ...view.settings, ...patch };
    setView({ ...view, settings: next });
    api
      .proactiveSave(next)
      .then((saved) => {
        setView(saved);
        setError(null);
      })
      .catch((err) => {
        setError(toBackendError(err).message);
        load();
      });
  };

  const commitCount = () => {
    if (!settings) return;
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1 || n > 999) {
      setCountError(L.invalidEvery);
      return;
    }
    setCountError(null);
    if (n !== settings.every) save({ every: n });
  };

  const runNow = () => {
    if (!view) return;
    setView({ ...view, running: true });
    api.proactiveRun().catch((err) => {
      setError(toBackendError(err).message);
      load();
    });
  };

  if (!view || !settings) {
    return loadError ? (
      <PanelError title={t.automation.loadFailed.proactive} detail={loadError} onRetry={load} />
    ) : (
      <Delayed>
        <div role="status" aria-label={t.common.loading} className="grid overflow-hidden rounded-2xl bg-card/30 ring-1 ring-inset ring-border/70 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="divide-y divide-border/50 px-6 py-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between gap-6 py-4">
                <span className="flex flex-1 flex-col gap-2">
                  <Bar className="h-3.5 w-40" />
                  <Bar className="h-3 w-72 max-w-full" />
                </span>
                <Bar className={cn("h-9 shrink-0", i === 0 ? "w-11 rounded-full" : "w-40")} />
              </div>
            ))}
          </div>
          <div className="border-t border-border/60 p-3 lg:border-t-0 lg:border-l">
            <ListSkeleton rows={3} lines={2} lead />
          </div>
        </div>
      </Delayed>
    );
  }
  const reasons = view.lastReasons ?? [];

  return (
    <div className="grid overflow-hidden rounded-2xl bg-card/30 ring-1 ring-inset ring-border/70 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="px-6 py-2">
        <Row label={L.enable} hint={settings.enabled ? L.enableOn : L.enableHint}>
          <Toggle checked={settings.enabled} onChange={(enabled) => save({ enabled })} label={L.enable} hideLabel />
        </Row>
        <div className={cn(!settings.enabled && "pointer-events-none opacity-45")} aria-disabled={!settings.enabled}>
          <Row label={L.every} hint={L.everyHint} error={countError}>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={999}
              value={count}
              aria-label={L.everyCount}
              aria-invalid={countError ? true : undefined}
              disabled={!settings.enabled}
              onChange={(e) => setCount(e.target.value)}
              onBlur={commitCount}
              onKeyDown={(e) => e.key === "Enter" && commitCount()}
              className="h-9 w-20 text-center tabular-nums"
            />
            <Select aria-label={L.everyUnit} className="w-32" value={settings.unit} disabled={!settings.enabled} onChange={(e) => save({ unit: e.target.value as ProactiveUnit })}>
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {L.units[u]}
                </option>
              ))}
            </Select>
          </Row>
          <Row label={L.quiet} hint={L.quietHint}>
            <Select aria-label={L.quietFrom} className="w-24" value={settings.quietFrom} disabled={!settings.enabled} onChange={(e) => save({ quietFrom: Number(e.target.value) })}>
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hour(h)}
                </option>
              ))}
            </Select>
            <span className="text-muted-foreground" aria-hidden="true">
              –
            </span>
            <Select aria-label={L.quietTo} className="w-24" value={settings.quietTo} disabled={!settings.enabled} onChange={(e) => save({ quietTo: Number(e.target.value) })}>
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hour(h)}
                </option>
              ))}
            </Select>
          </Row>
          <Row
            label={L.status}
            hint={view.running ? L.thinking(name) : view.nextAt ? L.next(formatDateTime(view.nextAt)) : undefined}
            extra={
              view.lastAt && view.lastOutcome ? (
                <p className="text-[12px] text-muted-foreground tabular-nums">
                  {L.last(formatDateTime(view.lastAt))} <span className={cn("font-medium", OUTCOME_TONE[view.lastOutcome])}>{L.outcomes[view.lastOutcome]}</span>
                </p>
              ) : undefined
            }
          >
            <Button size="sm" variant="outline" onClick={runNow} disabled={view.running || !settings.enabled}>
              {view.running ? <Loader2 className="animate-spin" /> : <Sparkles />} {L.runNow}
            </Button>
          </Row>
        </div>
        {!view.running && view.lastOutcome === "silent" && reasons.length > 0 && <Reasons reasons={reasons} />}
        <ProactiveRuns />
        <Advanced name={name} items={view.inner ?? []} onView={setView} />
        {(error || (view.lastOutcome === "error" && view.lastError)) && <div className="pb-4">{<ErrorNote>{error ?? view.lastError}</ErrorNote>}</div>}
      </div>
      <div className="flex flex-col border-t border-border/60 lg:m-3 lg:self-start lg:rounded-xl lg:border-t-0 lg:bg-background/30 lg:ring-1 lg:ring-inset lg:ring-border/60">
        <div className="border-b border-border/60 px-5 py-4">
          <h3 className="text-[13.5px] font-semibold text-foreground">{L.conversations}</h3>
          <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">{L.conversationsHint}</p>
        </div>
        <Conversations onOpenChat={onOpenChat} />
      </div>
    </div>
  );
}

const PAGE = 30;

function Conversations({ onOpenChat }: { onOpenChat: (sessionId: string) => void }) {
  const L = t.automation.proactive;
  const [items, setItems] = useState<ProactiveConversation[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const sentinel = useRef<HTMLLIElement | null>(null);
  const shown = useRef(0);
  const busy = useRef(false);

  const refresh = useCallback(() => {
    api.proactiveConversations(0, Math.max(PAGE, shown.current)).then(
      (page) => {
        shown.current = page.items.length;
        setItems(page.items);
        setNext(page.nextOffset);
        setError(null);
      },
      (err) => setError(toBackendError(err).message),
    );
  }, []);

  const more = useCallback(() => {
    if (busy.current || next === null) return;
    busy.current = true;
    setLoading(true);
    api
      .proactiveConversations(next, PAGE)
      .then(
        (page) => {
          setItems((old) => {
            const merged = [...(old ?? []), ...page.items.filter((c) => !(old ?? []).some((o) => o.sessionId === c.sessionId))];
            shown.current = merged.length;
            return merged;
          });
          setNext(page.nextOffset);
          setError(null);
        },
        (err) => setError(toBackendError(err).message),
      )
      .finally(() => {
        busy.current = false;
        setLoading(false);
      });
  }, [next]);

  useEffect(() => {
    refresh();
    let off: (() => void) | undefined;
    let cancelled = false;
    api
      .onProactiveChanged(refresh)
      .then((fn) => (cancelled ? fn() : (off = fn)))
      .catch(() => undefined);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      cancelled = true;
      off?.();
      window.clearInterval(timer);
    };
  }, [refresh]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || next === null) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more(), { root: box.current, rootMargin: "240px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [more, next, items]);

  if (items === null) {
    return error ? (
      <LoadError compact title={t.automation.loadFailed.writings} detail={error} onRetry={refresh} />
    ) : (
      <Delayed>
        <ListSkeleton rows={3} lines={2} lead className="p-2" />
      </Delayed>
    );
  }
  if (items.length === 0) return <EmptyState icon={MessageCircleHeart} title={L.noConversations} />;
  return (
    <div className="min-h-0">
      <div ref={box} className="max-h-[420px] overflow-y-auto p-2 scrollbar-thin">
        <ul className="space-y-0.5">
          {items.map((c) => (
            <li key={c.sessionId}>
              <button type="button" onClick={() => onOpenChat(c.sessionId)} className="group flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
                  <MessageSquare className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-foreground/90">{c.person ?? L.you}</span>
                  <span className="block text-[11.5px] text-muted-foreground tabular-nums">
                    {L.messageCount(c.messages)} · {formatDateTime(c.updatedAt)}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
              </button>
            </li>
          ))}
          {next !== null && (
            <li ref={sentinel} className="flex justify-center py-3" role="status" aria-label={L.loadingConversations}>
              {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
            </li>
          )}
        </ul>
        {error && (
          <div className="px-2 pb-2">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
      </div>
    </div>
  );
}
