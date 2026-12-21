import { useEffect, useMemo, useState } from "react";
import { Ban, CalendarClock, Check, ListChecks, MessageSquare, NotebookPen, RotateCcw, Trash2, UserRound } from "lucide-react";

import { locale, t } from "@/i18n";
import { api, type AgentTask, type TaskStatus } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PanelError } from "@/components/ui/load-error";
import { ConfirmStop, type Pending } from "@/components/chat/confirm-stop";
import { Button } from "@/components/ui/button";
import { NoResults } from "@/components/ui/no-results";
import { ValueSkeleton } from "@/components/ui/skeleton";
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

const STATUS_FILTERS = ["active", "open", "in_progress", "done", "cancelled", "all"] as const;
const DUE_FILTERS = ["any", "overdue", "today", "week", "none"] as const;
const SORTS = ["due", "newest", "updated", "title"] as const;
const NO_ONE = "__none__";

type StatusFilter = (typeof STATUS_FILTERS)[number];
type DueFilter = (typeof DUE_FILTERS)[number];
type Sort = (typeof SORTS)[number];

interface View {
  query: string;
  status: StatusFilter;
  due: DueFilter;
  person: string;
  sort: Sort;
}

const DEFAULT_VIEW: View = { query: "", status: "active", due: "any", person: "", sort: "due" };
const DAY = 86_400_000;

function dayStart(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function dueDay(task: AgentTask): number | null {
  if (!task.due) return null;
  const at = new Date(task.due.length > 10 ? task.due.replace(" ", "T") : `${task.due}T12:00`).getTime();
  return Number.isNaN(at) ? null : dayStart(at);
}

function dueSort(task: AgentTask): number {
  if (!task.due) return Number.POSITIVE_INFINITY;
  const at = new Date(task.due.length > 10 ? task.due.replace(" ", "T") : `${task.due}T23:59`).getTime();
  return Number.isNaN(at) ? Number.POSITIVE_INFINITY : at;
}

function daysLeft(task: AgentTask, now: number): number | null {
  const day = dueDay(task);
  return day === null ? null : Math.round((day - dayStart(now)) / DAY);
}

function relativeDue(task: AgentTask, now: number): { text: string; tone: "overdue" | "soon" | "plain" } | null {
  const left = daysLeft(task, now);
  if (left === null || !task.due) return null;
  const L = t.automation.tasks;
  const live = isActive(task);
  if (live && left < 0) return { text: left === -1 ? L.dueYesterday : L.overdueBy(-left), tone: "overdue" };
  if (left === 0) return { text: L.dueToday, tone: live ? "soon" : "plain" };
  if (left === 1) return { text: L.dueTomorrow, tone: live ? "soon" : "plain" };
  return { text: dueLabel(task.due), tone: "plain" };
}

const DUE_TONE = { overdue: "text-destructive", soon: "text-warning", plain: "" } as const;

const STATUS_TONE: Record<TaskStatus, string> = {
  open: "bg-brand-violet/12 text-brand-lavender ring-brand-violet/25",
  in_progress: "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/25",
  done: "bg-success/12 text-success ring-success/25",
  cancelled: "bg-muted text-muted-foreground ring-border",
};

const isActive = (task: AgentTask) => task.status === "open" || task.status === "in_progress";

function dueLabel(due: string): string {
  if (due.length > 10) return formatDateTime(new Date(due.replace(" ", "T")).getTime());
  return new Date(`${due}T12:00`).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
}

function StatusChip({ status }: { status: TaskStatus }) {
  return <span className={cn("rounded-full px-2 py-px text-[11px] font-medium ring-1 ring-inset", STATUS_TONE[status])}>{t.automation.tasks.status[status]}</span>;
}

function Check2({ task, onToggle }: { task: AgentTask; onToggle: () => void }) {
  const L = t.automation.tasks;
  const active = isActive(task);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={task.status === "done"}
      aria-label={active ? L.markDone : L.reopen}
      onClick={onToggle}
      className={cn(
        "hit-44 grid size-5 shrink-0 cursor-pointer place-items-center rounded-full ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        task.status === "done" ? "bg-success text-background ring-success" : task.status === "cancelled" ? "text-muted-foreground ring-border" : "text-transparent ring-border hover:text-muted-foreground hover:ring-muted-foreground/60",
      )}
    >
      {task.status === "cancelled" ? <Ban className="size-3" /> : <Check className="size-3" />}
    </button>
  );
}

function TaskDetail({ task, onStatus, onCancel, onDelete, onOpenChat }: { task: AgentTask; onStatus: (status: TaskStatus) => void; onCancel: () => void; onDelete: () => void; onOpenChat: (id: string) => void }) {
  const L = t.automation.tasks;
  const active = isActive(task);
  return (
    <>
      <DetailHeader
        icon={
          <span className="mt-1">
            <Check2 task={task} onToggle={() => onStatus(active ? "done" : "open")} />
          </span>
        }
        title={<span className={cn(!active && "text-muted-foreground line-through decoration-muted-foreground/50")}>{task.title}</span>}
        meta={
          <>
            <StatusChip status={task.status} />
            {isActive(task) && (daysLeft(task, Date.now()) ?? 0) < 0 && <span className="rounded-full bg-destructive/12 px-2 py-px text-[11px] font-medium text-destructive ring-1 ring-inset ring-destructive/25">{L.overdue}</span>}
          </>
        }
        actions={
          <>
            {active ? (
              <Button size="sm" onClick={() => onStatus("done")}>
                <Check /> {L.markDone}
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => onStatus("open")}>
                <RotateCcw /> {L.reopen}
              </Button>
            )}
            {task.sessionId && (
              <Button size="sm" variant="outline" onClick={() => onOpenChat(task.sessionId!)}>
                <MessageSquare /> {L.openChat}
              </Button>
            )}
            {active && (
              <Button size="sm" variant="ghost" onClick={onCancel}>
                <Ban /> {L.cancel}
              </Button>
            )}
            <Button size="sm" variant="ghost" className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={onDelete}>
              <Trash2 /> {L.delete}
            </Button>
          </>
        }
      />
      <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5 scrollbar-thin">
        <div className="rounded-xl bg-background/40 px-4 py-3.5 ring-1 ring-inset ring-border/60">
        <Facts
          items={[
            {
              label: L.facts.due,
              value: task.due ? (
                <span className={cn(DUE_TONE[relativeDue(task, Date.now())?.tone ?? "plain"])}>
                  {dueLabel(task.due)}
                  {relativeDue(task, Date.now())?.tone !== "plain" && ` · ${relativeDue(task, Date.now())?.text}`}
                </span>
              ) : (
                <span className="text-muted-foreground">{L.noDue}</span>
              ),
            },
            { label: L.facts.person, value: task.speaker ?? <span className="text-muted-foreground">{L.everyone}</span> },
            { label: L.facts.created, value: formatDateTime(task.createdAt) },
            { label: L.facts.updated, value: formatDateTime(task.updatedAt) },
          ]}
        />
        </div>
        <Block title={L.details}>
          {task.details ? <p className="text-[13.5px] leading-6 whitespace-pre-wrap text-foreground/85">{task.details}</p> : <p className="text-[12.5px] text-muted-foreground">{L.noDetails}</p>}
        </Block>
        <Block title={L.notesTitle}>
          {task.notes.length === 0 ? (
            <p className="text-[12.5px] text-muted-foreground">{L.noNotes}</p>
          ) : (
            <ol className="space-y-3 border-l border-border/70 pl-4">
              {task.notes.map((n) => (
                <li key={n.seq} className="relative">
                  <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-brand-violet/70 ring-2 ring-background" />
                  <p className="text-[11.5px] text-muted-foreground tabular-nums">{formatDateTime(n.createdAt)}</p>
                  <p className="mt-0.5 text-[13px] leading-5 text-foreground/85">{n.text}</p>
                </li>
              ))}
            </ol>
          )}
        </Block>
      </div>
    </>
  );
}

export function TasksPanel({ tasks, failed = null, onRetry = () => undefined, act, onOpenChat }: { tasks: AgentTask[] | null; failed?: string | null; onRetry?: () => void; act: (fn: () => Promise<unknown>) => Promise<boolean>; onOpenChat: (id: string) => void }) {
  const L = t.automation.tasks;
  const [view, patch] = useStoredView<View>("blackshard.automation.tasks.view", DEFAULT_VIEW, (v) => ({
    query: typeof v.query === "string" ? v.query : "",
    status: pick(v.status, STATUS_FILTERS, DEFAULT_VIEW.status),
    due: pick(v.due, DUE_FILTERS, DEFAULT_VIEW.due),
    person: typeof v.person === "string" ? v.person : "",
    sort: pick(v.sort, SORTS, DEFAULT_VIEW.sort),
  }));
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AgentTask | null>(null);
  const [cancelling, setCancelling] = useState<Pending | null>(null);
  const now = Date.now();

  const people = useMemo(() => [...new Set((tasks ?? []).map((x) => x.speaker).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, locale())), [tasks]);

  const shown = useMemo(() => {
    const q = view.query.trim().toLocaleLowerCase(locale());
    const today = dayStart(Date.now());
    const list = (tasks ?? []).filter((x) => {
      if (view.status === "active" ? !isActive(x) : view.status !== "all" && x.status !== view.status) return false;
      const day = dueDay(x);
      if (view.due === "none" && day !== null) return false;
      if (view.due === "overdue" && !(day !== null && day < today && isActive(x))) return false;
      if (view.due === "today" && day !== today) return false;
      if (view.due === "week" && !(day !== null && day >= today && day < today + 7 * DAY)) return false;
      if (view.person === NO_ONE ? x.speaker !== null : view.person && x.speaker !== view.person) return false;
      return !q || [x.title, x.details, x.speaker ?? "", ...x.notes.map((n) => n.text)].some((text) => text.toLocaleLowerCase(locale()).includes(q));
    });
    const byTitle = (a: AgentTask, b: AgentTask) => a.title.localeCompare(b.title, locale());
    switch (view.sort) {
      case "newest":
        return list.sort((a, b) => b.createdAt - a.createdAt);
      case "updated":
        return list.sort((a, b) => b.updatedAt - a.updatedAt);
      case "title":
        return list.sort(byTitle);
      default:
        return list.sort((a, b) => Number(!isActive(a)) - Number(!isActive(b)) || dueSort(a) - dueSort(b) || b.updatedAt - a.updatedAt);
    }
  }, [tasks, view]);

  useEffect(() => setPage(1), [view]);
  const paged = pageOf(shown, page);
  const selected = shown.find((x) => x.id === selectedId) ?? paged.visible[0] ?? null;
  const setStatus = (task: AgentTask, status: TaskStatus) => void act(() => api.taskSetStatus(task.id, status));
  const filtered = view.query.trim() !== "" || view.status !== DEFAULT_VIEW.status || view.due !== "any" || view.person !== "";
  const narrowed = view.status !== DEFAULT_VIEW.status || view.due !== "any" || view.person !== "";
  const clear = () => patch({ query: "", status: DEFAULT_VIEW.status, due: "any", person: "" });

  if (tasks === null && failed) return <PanelError title={t.automation.loadFailed.tasks} detail={failed} onRetry={onRetry} />;

  return (
    <>
      <MasterDetail
        toolbar={
          <ListControls
            query={view.query}
            onQuery={(query) => patch({ query })}
            placeholder={L.search}
            count={tasks === null ? <ValueSkeleton /> : L.count(shown.length)}
            active={filtered}
            narrowed={narrowed}
            onClear={() => patch({ status: DEFAULT_VIEW.status, due: "any", person: "" })}
            pickers={[
              { label: L.statusLabel, value: view.status, options: STATUS_FILTERS.map((value) => ({ value, label: L.statusFilters[value] })), onChange: (value) => patch({ status: value as StatusFilter }) },
              { label: L.dueLabel, value: view.due, options: DUE_FILTERS.map((value) => ({ value, label: L.dueFilters[value] })), onChange: (value) => patch({ due: value as DueFilter }) },
              { label: L.personLabel, value: view.person, options: [{ value: "", label: L.anyone }, ...people.map((value) => ({ value, label: value })), { value: NO_ONE, label: L.noOne }], onChange: (person) => patch({ person }), searchable: { noun: t.common.nouns.person, pinned: [NO_ONE] } },
              { label: L.sortLabel, value: view.sort, options: SORTS.map((value) => ({ value, label: L.sorts[value] })), onChange: (value) => patch({ sort: value as Sort }) },
            ]}
          />
        }
        list={
          tasks === null ? <ListPending lead /> : shown.length === 0 ? (
            tasks.length === 0 ? <p className="px-4 py-10 text-center text-[12.5px] text-muted-foreground">{L.empty}</p> : <NoResults compact noun={t.common.nouns.task} total={tasks.length} filtered={narrowed} onClear={clear} />
          ) : (
            <ul className="space-y-0.5">
              {paged.visible.map((task) => {
                const due = relativeDue(task, now);
                return (
                  <ListRow key={task.id} selected={selected?.id === task.id} onSelect={() => setSelectedId(task.id)} lead={<Check2 task={task} onToggle={() => setStatus(task, isActive(task) ? "done" : "open")} />}>
                    <span className="min-w-0 flex-1">
                      <span className={cn("line-clamp-2 text-[13px] leading-5", isActive(task) ? "font-medium text-foreground/90" : "text-muted-foreground line-through decoration-muted-foreground/40")}>{task.title}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-muted-foreground tabular-nums">
                        <span className={cn(task.status === "in_progress" && "text-brand-cyan")}>{L.status[task.status]}</span>
                        {due && (
                          <span className={cn("flex items-center gap-1", DUE_TONE[due.tone])}>
                            <CalendarClock className="size-3" /> {due.text}
                          </span>
                        )}
                        {task.speaker && (
                          <span className="flex items-center gap-1">
                            <UserRound className="size-3" /> {task.speaker}
                          </span>
                        )}
                        {task.notes.length > 0 && (
                          <span className="flex items-center gap-1" title={L.notes(task.notes.length)}>
                            <NotebookPen className="size-3" /> {task.notes.length}
                          </span>
                        )}
                      </span>
                    </span>
                  </ListRow>
                );
              })}
            </ul>
          )
        }
        footer={shown.length > 0 ? <ListFooter range={L.range(paged.first, paged.last, shown.length)} page={paged.current} pageCount={paged.pageCount} onPage={setPage} /> : undefined}
        detail={
          tasks === null ? <DetailPending /> : selected ? (
            <TaskDetail
              task={selected}
              onStatus={(status) => setStatus(selected, status)}
              onCancel={() => setCancelling({ kind: "task", name: selected.title, run: () => setStatus(selected, "cancelled") })}
              onDelete={() => setDeleting(selected)}
              onOpenChat={onOpenChat}
            />
          ) : (
            <EmptyState icon={ListChecks} title={(tasks ?? []).length === 0 ? L.empty : L.pick} />
          )
        }
      />
      <ConfirmStop pending={cancelling} onClose={() => setCancelling(null)} />
      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{L.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>{L.deleteBody(deleting?.title ?? "")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                if (deleting) void act(() => api.taskDelete(deleting.id));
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
