import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlarmClock, CalendarClock, Check, CircleMinus, FolderSearch, Loader2, MessageSquare, Pencil, Plus, Radar, Trash2, Webhook, X, Zap } from "lucide-react";

import { locale, t } from "@/i18n";
import { api, type AgentTrigger, type TriggerKind, type TriggerRun } from "@/lib/api";
import { formatDateTime, formatTotalDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CodeBlock } from "@/components/code";
import { Endpoint, EndpointExample } from "@/components/endpoint";
import { CronFields, describeCron } from "@/pages/automation/cron-field";
import { Toggle } from "@/components/chat/toggle";
import { IconButton } from "@/pages/chat/controls";
import { Button } from "@/components/ui/button";
import { NoResults } from "@/components/ui/no-results";
import { Delayed, ListSkeleton, ValueSkeleton } from "@/components/ui/skeleton";
import { LoadError, PanelError } from "@/components/ui/load-error";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Block, DetailHeader, EmptyState, Facts, ListControls, DetailPending, ListFooter, ListPending, ListRow, MasterDetail, pageOf, pick, useStoredView } from "./panel";
import { TriggerDialog } from "./trigger-dialog";
import { useAction } from "@/lib/use-action";

const KINDS = ["all", "at", "cron", "webhook", "folder", "watch"] as const;
const STATES = ["all", "enabled", "paused", "failed"] as const;
const SORTS = ["next", "last", "name", "newest"] as const;

interface View {
  query: string;
  kind: (typeof KINDS)[number];
  state: (typeof STATES)[number];
  sort: (typeof SORTS)[number];
}

const DEFAULT_VIEW: View = { query: "", kind: "all", state: "all", sort: "next" };

const ICONS: Record<TriggerKind, typeof AlarmClock> = { at: CalendarClock, cron: AlarmClock, webhook: Webhook, folder: FolderSearch, watch: Radar };
const STATUS_TONE = { running: "text-brand-cyan", done: "text-success", error: "text-destructive", skipped: "text-muted-foreground", ended: "text-muted-foreground" } as const;
const RUN_ICON = { running: Loader2, done: Check, error: X, skipped: CircleMinus } as const;

function scheduleOf(trigger: AgentTrigger): string | null {
  if (trigger.kind === "cron" && trigger.spec.cron) return trigger.spec.cron;
  if (trigger.kind === "at" && trigger.spec.at) return formatDateTime(new Date(trigger.spec.at.replace(" ", "T")).getTime());
  if (trigger.kind === "folder" && trigger.spec.folder) return trigger.spec.folder;
  if (trigger.kind === "watch") return trigger.spec.command ?? trigger.spec.url ?? null;
  return null;
}

function endedWatch(trigger: AgentTrigger): boolean {
  return trigger.kind === "watch" && !trigger.enabled && trigger.lastStatus === "ended";
}

function KindIcon({ trigger, size = "md" }: { trigger: AgentTrigger; size?: "md" | "lg" }) {
  const Icon = ICONS[trigger.kind];
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-xl bg-gradient-to-br ring-1 ring-inset ring-white/10",
        size === "lg" ? "size-10" : "size-8",
        trigger.enabled ? "from-brand-pink/25 to-brand-violet/15 text-brand-pink" : "from-muted to-muted text-muted-foreground",
      )}
    >
      <Icon className={size === "lg" ? "size-5" : "size-4"} />
    </span>
  );
}

const RUN_PAGE = 30;

function Runs({ trigger, onOpenChat }: { trigger: AgentTrigger; onOpenChat: (id: string) => void }) {
  const L = t.automation.triggers;
  const [runs, setRuns] = useState<TriggerRun[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const loading = useAction();
  const { run } = loading;
  const loaded = useRef(0);
  const busy = useRef(false);
  const box = useRef<HTMLOListElement | null>(null);
  const sentinel = useRef<HTMLLIElement | null>(null);
  const shownId = useRef(trigger.id);
  shownId.current = trigger.id;
  const load = useCallback(() => {
    const id = trigger.id;
    void run(() =>
      api.triggerRuns(id, 0, Math.max(RUN_PAGE, loaded.current)).then((page) => {
        if (shownId.current !== id) return;
        loaded.current = page.items.length;
        setRuns(page.items);
        setNext(page.nextOffset);
      }),
    );
  }, [trigger.id, run]);
  useEffect(() => {
    loaded.current = 0;
    setRuns(null);
    setNext(null);
  }, [trigger.id]);
  useEffect(() => load(), [load, trigger.runs, trigger.lastStatus]);
  const more = useCallback(() => {
    if (busy.current || next === null) return;
    busy.current = true;
    const id = trigger.id;
    void run(() =>
      api.triggerRuns(id, next, RUN_PAGE).then((page) => {
        if (shownId.current !== id) return;
        setRuns((old) => {
          const merged = [...(old ?? []), ...page.items.filter((r) => !(old ?? []).some((o) => o.id === r.id))];
          loaded.current = merged.length;
          return merged;
        });
        setNext(page.nextOffset);
      }),
    ).finally(() => {
      busy.current = false;
    });
  }, [trigger.id, next, run]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || next === null) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more(), { root: box.current, rootMargin: "160px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [more, next, runs]);
  if (loading.error) return <LoadError compact title={t.automation.loadFailed.runs} detail={loading.error} onRetry={load} className="rounded-xl ring-1 ring-inset ring-border/50" />;
  if (runs === null)
    return (
      <Delayed>
        <ListSkeleton rows={3} lines={1} lead className="rounded-xl bg-background/40 ring-1 ring-inset ring-border/50" />
      </Delayed>
    );
  if (runs.length === 0) return <p className="text-[12.5px] text-muted-foreground">{L.noRuns}</p>;
  return (
    <ol ref={box} className="max-h-80 divide-y divide-border/40 overflow-y-auto rounded-xl bg-background/40 ring-1 ring-inset ring-border/50 scrollbar-thin">
      {runs.map((run) => {
        const Icon = RUN_ICON[run.status];
        const took = run.finishedAt && run.status !== "skipped" ? formatTotalDuration(run.finishedAt - run.startedAt) : null;
        return (
          <li key={run.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <Icon className={cn("size-4 shrink-0", STATUS_TONE[run.status], run.status === "running" && "animate-spin")} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-3 text-[12.5px] tabular-nums">
                <span className="text-foreground/90">{formatDateTime(run.dueAt ?? run.startedAt)}</span>
                <span className={cn("font-medium", STATUS_TONE[run.status])}>{L.lastStatus[run.status]}</span>
                <span className="text-muted-foreground">{L.reasons[run.reason]}</span>
                {took && <span className="text-muted-foreground">{took}</span>}
              </p>
              {run.error && <p className="mt-0.5 text-[11.5px] text-muted-foreground">{run.error}</p>}
              {run.event && run.reason === "watch" && (
                <figure className="mt-1.5">
                  <figcaption className="mb-1 text-[11px] text-muted-foreground">{L.told}</figcaption>
                  <pre className="max-h-28 overflow-auto rounded-md bg-background/60 px-2.5 py-1.5 font-mono text-[11px] leading-4 whitespace-pre-wrap text-foreground/75 ring-1 ring-inset ring-border/50 scrollbar-thin">{run.event}</pre>
                </figure>
              )}
            </div>
            {run.sessionId && run.status !== "skipped" && (
              <IconButton label={L.openChat} onClick={() => onOpenChat(run.sessionId!)}>
                <MessageSquare className="size-3.5" />
              </IconButton>
            )}
          </li>
        );
      })}
      {next !== null && (
        <li ref={sentinel} className="flex justify-center py-2.5" role="status" aria-label={t.common.loading}>
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
        </li>
      )}
    </ol>
  );
}

function TriggerDetail({ trigger, act, onOpenChat, onEdit, onDelete }: { trigger: AgentTrigger; act: (fn: () => Promise<unknown>) => Promise<boolean>; onOpenChat: (id: string) => void; onEdit: () => void; onDelete: () => void }) {
  const L = t.automation.triggers;
  const running = trigger.lastStatus === "running";
  const schedule = scheduleOf(trigger);
  return (
    <>
      <DetailHeader
        icon={<KindIcon trigger={trigger} size="lg" />}
        title={trigger.name}
        meta={
          <>
            <span className="rounded-full bg-muted px-2 py-px text-[11px] font-medium text-muted-foreground ring-1 ring-inset ring-border">{L.kinds[trigger.kind]}</span>
            {!trigger.enabled && <span className="text-[12px] text-muted-foreground">{endedWatch(trigger) ? L.ended : L.paused}</span>}
          </>
        }
        actions={
          <>
            <Button size="sm" onClick={() => void act(() => api.triggerRun(trigger.id))} disabled={running}>
              {running ? <Loader2 className="animate-spin" /> : <Zap />} {L.runNow}
            </Button>
            <Button size="sm" variant="outline" onClick={onEdit}>
              <Pencil /> {L.edit}
            </Button>
            {trigger.sessionId && (
              <Button size="sm" variant="outline" onClick={() => onOpenChat(trigger.sessionId!)}>
                <MessageSquare /> {L.openChat}
              </Button>
            )}
          </>
        }
        corner={
          <>
            <div className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 ring-1 ring-inset ring-border/70">
              <span className="text-[12.5px] text-foreground/85">{L.enabled}</span>
              <Toggle checked={trigger.enabled} onChange={(on) => void act(() => api.triggerSetEnabled(trigger.id, on))} label={trigger.enabled ? L.pause : L.resume} hideLabel />
            </div>
            <Button size="icon-sm" variant="ghost" aria-label={L.delete} title={L.delete} className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={onDelete}>
              <Trash2 />
            </Button>
          </>
        }
      />
      <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5 scrollbar-thin">
        <Facts
          items={[
            ...(schedule && (trigger.kind === "at" || trigger.kind === "cron") ? [{ label: L.facts.schedule, value: trigger.kind === "cron" ? <span className="font-medium">{describeCron(schedule) ?? <span className="font-mono text-[12.5px]">{schedule}</span>}</span> : schedule }] : []),
            {
              label: L.facts.next,
              value:
                trigger.enabled && trigger.nextRunAt ? (
                  formatDateTime(trigger.nextRunAt)
                ) : (
                  <span className="text-muted-foreground">{endedWatch(trigger) ? L.none : !trigger.enabled ? L.paused : trigger.kind === "at" || trigger.kind === "cron" ? L.none : L.onEvent}</span>
                ),
            },
            { label: L.facts.last, value: trigger.lastRunAt ? formatDateTime(trigger.lastRunAt) : <span className="text-muted-foreground">{L.never}</span> },
            {
              label: L.facts.status,
              value: trigger.lastStatus ? <span className={cn("font-medium", STATUS_TONE[trigger.lastStatus])}>{L.lastStatus[trigger.lastStatus]}</span> : <span className="text-muted-foreground">{L.none}</span>,
            },
            { label: L.facts.runs, value: String(trigger.runs) },
          ]}
        />
        {schedule && trigger.kind === "cron" && !describeCron(schedule) && <CronFields expr={schedule} />}
        {schedule && (trigger.kind === "watch" || trigger.kind === "folder") && (
          <Block title={L.facts.watched}>
            <CodeBlock code={schedule} lang={trigger.kind === "watch" && trigger.spec.command ? "bash" : null} wrap />
          </Block>
        )}
        {endedWatch(trigger) && <p className="rounded-lg bg-muted/40 px-3 py-2 text-[12.5px] leading-5 text-muted-foreground ring-1 ring-inset ring-border/60">{L.endedHint}</p>}
        {trigger.lastStatus === "error" && trigger.lastError && <p className="rounded-lg bg-destructive/[0.06] px-3 py-2 text-[12.5px] leading-5 text-destructive ring-1 ring-inset ring-destructive/20">{trigger.lastError}</p>}
        <Block title={L.prompt}>
          <p className="rounded-xl bg-background/40 px-4 py-3 text-[13.5px] leading-6 whitespace-pre-wrap text-foreground/85 ring-1 ring-inset ring-border/50">{trigger.prompt}</p>
        </Block>
        {trigger.kind === "webhook" && (
          <Block title={L.url}>
            {trigger.url ? (
              <div className="space-y-3">
                <Endpoint url={trigger.url} />
                <EndpointExample url={trigger.url} sample={t.automation.dialog.webhookSample} title={t.automation.dialog.webhookTry} />
              </div>
            ) : (
              <p className="text-[12.5px] text-warning">{L.urlNeedsServer}</p>
            )}
          </Block>
        )}
        <Block title={L.history}>
          <Runs trigger={trigger} onOpenChat={onOpenChat} />
        </Block>
      </div>
    </>
  );
}

export function TriggersPanel({ triggers, failed = null, act, onOpenChat, onChanged }: { triggers: AgentTrigger[] | null; failed?: string | null; act: (fn: () => Promise<unknown>) => Promise<boolean>; onOpenChat: (id: string) => void; onChanged: () => void }) {
  const L = t.automation.triggers;
  const [view, patch] = useStoredView<View>("blackshard.automation.triggers.view", DEFAULT_VIEW, (v) => ({
    query: typeof v.query === "string" ? v.query : "",
    kind: pick(v.kind, KINDS, "all"),
    state: pick(v.state, STATES, "all"),
    sort: pick(v.sort, SORTS, "next"),
  }));
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AgentTrigger | null>(null);
  const [deleting, setDeleting] = useState<AgentTrigger | null>(null);

  const shown = useMemo(() => {
    const q = view.query.trim().toLocaleLowerCase(locale());
    const list = (triggers ?? []).filter((x) => {
      if (view.kind !== "all" && x.kind !== view.kind) return false;
      if (view.state === "enabled" && !x.enabled) return false;
      if (view.state === "paused" && x.enabled) return false;
      if (view.state === "failed" && x.lastStatus !== "error") return false;
      return !q || [x.name, x.prompt, x.speaker ?? ""].some((text) => text.toLocaleLowerCase(locale()).includes(q));
    });
    const byName = (a: AgentTrigger, b: AgentTrigger) => a.name.localeCompare(b.name, locale());
    switch (view.sort) {
      case "last":
        return list.sort((a, b) => (b.lastRunAt ?? 0) - (a.lastRunAt ?? 0) || byName(a, b));
      case "name":
        return list.sort(byName);
      case "newest":
        return list.sort((a, b) => b.createdAt - a.createdAt);
      default:
        return list.sort((a, b) => Number(!a.enabled) - Number(!b.enabled) || (a.nextRunAt ?? Number.POSITIVE_INFINITY) - (b.nextRunAt ?? Number.POSITIVE_INFINITY) || byName(a, b));
    }
  }, [triggers, view]);
  useEffect(() => setPage(1), [view]);
  const filtered = view.query.trim() !== "" || view.kind !== "all" || view.state !== "all";
  const paged = pageOf(shown, page);
  const selected = shown.find((x) => x.id === selectedId) ?? paged.visible[0] ?? null;
  const clear = () => patch({ query: "", kind: "all", state: "all" });

  if (triggers === null && failed) return <PanelError title={t.automation.loadFailed.triggers} detail={failed} onRetry={onChanged} />;

  return (
    <>
      <MasterDetail
        toolbar={
          <ListControls
            query={view.query}
            onQuery={(query) => patch({ query })}
            placeholder={L.search}
            count={triggers === null ? <ValueSkeleton /> : L.count(shown.length)}
            active={filtered}
            narrowed={view.kind !== "all" || view.state !== "all"}
            onClear={() => patch({ kind: "all", state: "all" })}
            action={
              <Button size="sm" className="h-9 shrink-0" onClick={() => setCreating(true)}>
                <Plus /> {L.addShort}
              </Button>
            }
            pickers={[
              { label: L.kindLabel, value: view.kind, options: KINDS.map((value) => ({ value, label: value === "all" ? L.allKinds : L.kinds[value] })), onChange: (value) => patch({ kind: value as View["kind"] }) },
              { label: L.stateLabel, value: view.state, options: STATES.map((value) => ({ value, label: L.stateFilters[value] })), onChange: (value) => patch({ state: value as View["state"] }) },
              { label: L.sortLabel, value: view.sort, options: SORTS.map((value) => ({ value, label: L.sorts[value] })), onChange: (value) => patch({ sort: value as View["sort"] }) },
            ]}
          />
        }
        list={
          triggers === null ? <ListPending lead /> : shown.length === 0 ? (
            triggers.length === 0 ? <p className="px-4 py-10 text-center text-[12.5px] text-muted-foreground">{L.empty}</p> : <NoResults compact noun={t.common.nouns.trigger} total={triggers.length} filtered={view.kind !== "all" || view.state !== "all"} onClear={clear} />
          ) : (
            <ul className="space-y-0.5">
              {paged.visible.map((trigger) => (
                <ListRow key={trigger.id} selected={selected?.id === trigger.id} onSelect={() => setSelectedId(trigger.id)}>
                  <KindIcon trigger={trigger} />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-[13px] font-medium", trigger.enabled ? "text-foreground/90" : "text-muted-foreground")}>{trigger.name}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 truncate text-[11.5px] text-muted-foreground tabular-nums">
                      {trigger.lastStatus === "running" && <Loader2 className="size-3 animate-spin text-brand-cyan" />}
                      {endedWatch(trigger) ? L.ended : !trigger.enabled ? L.paused : trigger.nextRunAt ? L.next(formatDateTime(trigger.nextRunAt)) : L.kinds[trigger.kind]}
                    </span>
                  </span>
                  {trigger.lastStatus === "error" && <span role="img" className="mt-1.5 size-2 shrink-0 rounded-full bg-destructive" aria-label={L.lastFailed} title={L.lastFailed} />}
                </ListRow>
              ))}
            </ul>
          )
        }
        footer={shown.length > 0 ? <ListFooter range={L.range(paged.first, paged.last, shown.length)} page={paged.current} pageCount={paged.pageCount} onPage={setPage} /> : undefined}
        detail={
          triggers === null ? <DetailPending /> : selected ? (
            <TriggerDetail trigger={selected} act={act} onOpenChat={onOpenChat} onEdit={() => setEditing(selected)} onDelete={() => setDeleting(selected)} />
          ) : (
            <EmptyState
              icon={AlarmClock}
              title={(triggers ?? []).length === 0 ? L.emptyTitle : L.pick}
              body={(triggers ?? []).length === 0 ? L.empty : undefined}
              action={
                (triggers ?? []).length === 0 ? (
                  <Button size="sm" onClick={() => setCreating(true)}>
                    <Plus /> {L.add}
                  </Button>
                ) : undefined
              }
            />
          )
        }
      />
      <TriggerDialog open={creating} onOpenChange={setCreating} onCreated={onChanged} />
      <TriggerDialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} onCreated={onChanged} editing={editing} />
      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{L.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>{L.deleteBody(deleting?.name ?? "")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                if (deleting) void act(() => api.triggerDelete(deleting.id));
                setDeleting(null);
              }}
            >
              {L.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
