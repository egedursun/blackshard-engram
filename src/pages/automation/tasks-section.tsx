import { useEffect, useMemo, useState } from "react";
import { Ban, CalendarClock, Check, ListChecks, MessageSquare, RotateCcw, Trash2, UserRound } from "lucide-react";

import { locale, t } from "@/i18n";
import { api, type AgentTask, type TaskStatus } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ConfirmStop, type Pending } from "@/components/chat/confirm-stop";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { Segmented } from "@/components/ui/segmented";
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
import { Block, DetailHeader, EmptyState, Facts, ListFooter, ListRow, MasterDetail, pageOf } from "./panel";

type Filter = "active" | "done" | "all";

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
        "grid size-5 shrink-0 cursor-pointer place-items-center rounded-full ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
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
        meta={<StatusChip status={task.status} />}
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
            <Button size="sm" variant="ghost" className="ml-auto text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onDelete}>
              <Trash2 /> {L.delete}
            </Button>
          </>
        }
      />
      <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5 scrollbar-thin">
        <Facts
          items={[
            { label: L.facts.due, value: task.due ? dueLabel(task.due) : <span className="text-muted-foreground">{L.noDue}</span> },
            { label: L.facts.person, value: task.speaker ?? <span className="text-muted-foreground">{L.everyone}</span> },
            { label: L.facts.created, value: formatDateTime(task.createdAt) },
            { label: L.facts.updated, value: formatDateTime(task.updatedAt) },
          ]}
        />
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

export function TasksPanel({ tasks, act, onOpenChat }: { tasks: AgentTask[] | null; act: (fn: () => Promise<unknown>) => Promise<boolean>; onOpenChat: (id: string) => void }) {
  const L = t.automation.tasks;
  const [filter, setFilter] = useState<Filter>("active");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AgentTask | null>(null);
  const [cancelling, setCancelling] = useState<Pending | null>(null);

  const counts = useMemo(() => {
    const list = tasks ?? [];
    const active = list.filter(isActive).length;
    return { active, done: list.length - active, all: list.length };
  }, [tasks]);

  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return (tasks ?? [])
      .filter((x) => (filter === "active" ? isActive(x) : filter === "done" ? !isActive(x) : true))
      .filter((x) => !q || x.title.toLocaleLowerCase().includes(q) || x.details.toLocaleLowerCase().includes(q) || (x.speaker ?? "").toLocaleLowerCase().includes(q));
  }, [tasks, filter, query]);

  useEffect(() => setPage(1), [filter, query]);
  const paged = pageOf(shown, page);
  const selected = shown.find((x) => x.id === selectedId) ?? paged.visible[0] ?? null;
  const setStatus = (task: AgentTask, status: TaskStatus) => void act(() => api.taskSetStatus(task.id, status));

  return (
    <>
      <MasterDetail
        toolbar={
          <>
            <SearchField value={query} onChange={setQuery} placeholder={L.search} label={L.search} />
            <Segmented value={filter} onChange={setFilter} label={L.title} className="w-full [&>button]:flex-1" options={(["active", "done", "all"] as Filter[]).map((value) => ({ value, label: L.filters[value], count: counts[value] }))} />
          </>
        }
        list={
          tasks === null ? null : shown.length === 0 ? (
            <p className="px-4 py-10 text-center text-[12.5px] text-muted-foreground">{counts.all === 0 ? L.empty : L.noMatch}</p>
          ) : (
            <ul className="space-y-0.5">
              {paged.visible.map((task) => (
                <ListRow key={task.id} selected={selected?.id === task.id} onSelect={() => setSelectedId(task.id)} lead={<Check2 task={task} onToggle={() => setStatus(task, isActive(task) ? "done" : "open")} />}>
                  <span className="min-w-0 flex-1">
                    <span className={cn("line-clamp-2 text-[13px] leading-5", isActive(task) ? "text-foreground/90" : "text-muted-foreground line-through decoration-muted-foreground/40")}>{task.title}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-muted-foreground tabular-nums">
                      <span className={cn(task.status === "in_progress" && "text-brand-cyan")}>{L.status[task.status]}</span>
                      {task.due && (
                        <span className="flex items-center gap-1">
                          <CalendarClock className="size-3" /> {dueLabel(task.due)}
                        </span>
                      )}
                      {task.speaker && (
                        <span className="flex items-center gap-1">
                          <UserRound className="size-3" /> {task.speaker}
                        </span>
                      )}
                    </span>
                  </span>
                </ListRow>
              ))}
            </ul>
          )
        }
        footer={shown.length > 0 ? <ListFooter range={L.range(paged.first, paged.last, shown.length)} page={paged.current} pageCount={paged.pageCount} onPage={setPage} /> : undefined}
        detail={
          selected ? (
            <TaskDetail
              task={selected}
              onStatus={(status) => setStatus(selected, status)}
              onCancel={() => setCancelling({ kind: "task", name: selected.title, run: () => setStatus(selected, "cancelled") })}
              onDelete={() => setDeleting(selected)}
              onOpenChat={onOpenChat}
            />
          ) : (
            <EmptyState icon={ListChecks} title={counts.all === 0 ? L.empty : L.pick} />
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
