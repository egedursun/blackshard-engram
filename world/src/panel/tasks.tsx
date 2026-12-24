import { useEffect, useState } from "react";
import { Check, CheckCircle2, Circle, CircleDashed, CircleDot, ListChecks, Loader2, X, XCircle, type LucideIcon } from "lucide-react";

import { Button } from "../ui/button";
import { IconButton } from "../ui/chat/controls";
import { InlineError } from "../ui/inline-error";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { LoadError } from "../ui/load-error";
import { Segmented } from "../ui/segmented";
import { Delayed, ListSkeleton } from "../ui/skeleton";
import { cn } from "../ui/utils";
import { nameOf } from "./engram";
import { useController, usePanel, useTr } from "./hooks";
import { relative, type Key } from "./strings";
import { ConfirmStop, type Pending } from "./confirm-stop";
import { useBackgroundWait } from "./background";
import { controls, type TaskStatus } from "./controls-api";
import { useControlWords } from "./controls-words";
import { problemOf, sayProblem } from "./library-api";

export type TaskItem = { id: string; title: string; details: string; status: string; due: string | null; updated_at: number; own?: boolean };

const MARK: Record<string, LucideIcon> = { open: CircleDashed, in_progress: Loader2, done: Check, cancelled: X };

function TaskCheck({ task, onStatus }: { task: TaskItem; onStatus: (status: TaskStatus) => void }) {
  const w = useControlWords().activity;
  const Icon = MARK[task.status] ?? CircleDashed;
  const active = ACTIVE.includes(task.status);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      role="checkbox"
      data-task-check
      aria-checked={task.status === "done"}
      aria-label={`${active ? w.markDone : w.reopen}: ${task.title}`}
      title={active ? w.markDone : w.reopen}
      onClick={() => onStatus(active ? "done" : "open")}
      className={cn(
        "mt-px size-[18px] shrink-0 rounded-full p-0 ring-1 ring-inset max-md:size-[18px] hit-44",
        task.status === "done" ? "bg-success text-background ring-success hover:bg-success/90" : task.status === "in_progress" ? "text-brand-cyan ring-brand-cyan/50" : task.status === "cancelled" ? "text-muted-foreground ring-border" : "text-transparent ring-border hover:text-muted-foreground",
      )}
    >
      <Icon className={cn("size-3", task.status === "in_progress" && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
    </Button>
  );
}

type Page = { items: TaskItem[]; total: number; next_offset: number | null };

const ACTIVE = ["open", "in_progress"];

const LOOK: Record<string, { icon: LucideIcon; label: Key; tone: string }> = {
  open: { icon: Circle, label: "taskOpen", tone: "text-muted-foreground" },
  in_progress: { icon: CircleDot, label: "taskDoing", tone: "text-brand-cyan" },
  done: { icon: CheckCircle2, label: "taskDone", tone: "text-success" },
  cancelled: { icon: XCircle, label: "taskCancelled", tone: "text-muted-foreground" },
};

const TASK_PAGE = 100;
const TASK_PAGES = 10;

export async function loadTasks(): Promise<TaskItem[]> {
  const all: TaskItem[] = [];
  let offset: number | null = 0;
  for (let i = 0; i < TASK_PAGES && offset !== null; i++) {
    const r = await fetch(`/api/made?kind=tasks&offset=${offset}&limit=${TASK_PAGE}`, { credentials: "same-origin" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const page = (await r.json()) as Page;
    all.push(...page.items.filter((t) => !all.some((x) => x.id === t.id)));
    offset = page.next_offset;
  }
  return all;
}

export function dueOf(due: string, lang: "tr" | "en"): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(due);
  if (!m) return due;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(lang === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
}

export function TasksDialog({ onClose }: { onClose: () => void }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const c = useController();
  const now = c.now();
  const [tasks, setTasks] = useState<TaskItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const name = usePanel(nameOf);
  const [view, setView] = useState<"active" | "all">("active");
  const [attempt, setAttempt] = useState(0);
  const cw = useControlWords();
  const [pending, setPending] = useState<Pending | null>(null);
  const [changeError, setChangeError] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    setFailed(false);
    loadTasks().then(
      (list) => on && setTasks(list),
      () => on && setFailed(true),
    );
    return () => {
      on = false;
    };
  }, [attempt]);
  useBackgroundWait(() => setAttempt((n) => n + 1));
  const setStatus = (task: TaskItem, status: TaskStatus) =>
    controls.taskStatus(task.id, status).then(() => {
      setTasks((list) => (list ?? []).map((t) => (t.id === task.id ? { ...t, status } : t)));
      setAttempt((n) => n + 1);
    });
  const change = (task: TaskItem, status: TaskStatus) => {
    setChangeError(null);
    setStatus(task, status).catch((err) => setChangeError(sayProblem(problemOf(err), lang)));
  };
  const active = (tasks ?? []).filter((t) => ACTIVE.includes(t.status));
  const shown = view === "active" ? active : (tasks ?? []);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[640px]">
        <div data-tasks className="flex max-h-[80vh] min-h-0 flex-col">
          <div className="flex items-start gap-3 border-b border-border/70 py-4 pr-16 pl-6">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
              <ListChecks className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-[15px] leading-6">{tr("tasksTitle")}</DialogTitle>
              <DialogDescription className="text-[12px]">{name ? tr("tasksHintNamed", { name }) : tr("tasksHint")}</DialogDescription>
            </div>
          </div>
          <div className="border-b border-border/60 px-6 py-3">
            <Segmented<"active" | "all">
              value={view}
              onChange={setView}
              label={tr("tasksTitle")}
              options={[
                { value: "active", label: `${tr("tasksActive")} ${active.length}` },
                { value: "all", label: `${tr("tasksAll")} ${(tasks ?? []).length}` },
              ]}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 scrollbar-thin">
            <InlineError message={changeError} className="mb-3" />
            {failed ? (
              <LoadError compact title={tr("tasksFailed")} onRetry={() => setAttempt((n) => n + 1)} />
            ) : tasks === null ? (
              <Delayed>
                <ListSkeleton rows={4} lines={2} />
              </Delayed>
            ) : shown.length === 0 ? (
              <p data-tasks-empty className="py-8 text-center text-[13px] text-muted-foreground">
                {view === "active" ? tr("tasksNoneActive") : tr("tasksNone")}
              </p>
            ) : (
              <ul className="space-y-2">
                {shown.map((t) => {
                  const look = LOOK[t.status] ?? LOOK.open;
                  const live = ACTIVE.includes(t.status);
                  return (
                    <li key={t.id} data-task={t.status} data-task-own={t.own ? "" : undefined} className="group flex items-start gap-3 rounded-xl bg-background/40 px-3.5 py-3 ring-1 ring-inset ring-border/60">
                      {t.own ? <TaskCheck task={t} onStatus={(status) => change(t, status)} /> : <look.icon className={cn("mt-0.5 size-4 shrink-0", look.tone)} aria-hidden="true" />}
                      <div className="min-w-0 flex-1">
                        <p className={cn("text-[13.5px] leading-5 font-medium [overflow-wrap:anywhere]", t.status === "done" || t.status === "cancelled" ? "text-foreground/60" : "text-foreground/90")}>{t.title}</p>
                        {t.details && <p className="mt-0.5 text-[12.5px] leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap text-muted-foreground">{t.details}</p>}
                        <p className="mt-1 flex flex-wrap gap-x-2 text-[11.5px] text-muted-foreground">
                          <span className={look.tone}>{tr(look.label)}</span>
                          {t.due && ACTIVE.includes(t.status) && <span data-task-due>· {tr("taskDue", { date: dueOf(t.due, lang) })}</span>}
                          {t.updated_at > 0 && <span>· {relative(lang, t.updated_at, now)}</span>}
                        </p>
                      </div>
                      {t.own && live && (
                        <IconButton label={`${cw.activity.cancel}: ${t.title}`} onClick={() => setPending({ kind: "task", name: t.title, run: () => setStatus(t, "cancelled") })} className="size-7 shrink-0 opacity-60 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100">
                          <X className="size-3.5" aria-hidden="true" />
                        </IconButton>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
        <ConfirmStop pending={pending} onClose={() => setPending(null)} />
      </DialogContent>
    </Dialog>
  );
}
