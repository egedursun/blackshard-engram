import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, CircleDashed, CircleStop, ExternalLink, ListChecks, Loader2, SquareTerminal, Users, X } from "lucide-react";

import { t } from "@/i18n";
import { api, type AgentTask, type HelperView, type ShellJob, type TaskStatus } from "@/lib/api";
import { formatTotalDuration } from "@/lib/format";
import { locale } from "@/i18n";
import { cn } from "@/lib/utils";
import { useIsPhone } from "@/lib/use-phone";
import { HelperStatusIcon, helperKey, helperLine } from "@/components/chat/agent-run";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ConfirmStop, type Pending } from "@/components/chat/confirm-stop";
import { InlineError } from "@/components/ui/inline-error";
import { useAction } from "@/lib/use-action";

const RECENT_MS = 10 * 60_000;


function subscribeAll(subscribers: (() => Promise<() => void>)[]): () => void {
  let cancelled = false;
  const offs: (() => void)[] = [];
  for (const subscribe of subscribers) {
    subscribe()
      .then((fn) => (cancelled ? fn() : offs.push(fn)))
      .catch(() => undefined);
  }
  return () => {
    cancelled = true;
    offs.forEach((fn) => fn());
  };
}

export function useBackground(sessionId: string | null) {
  const [helpers, setHelpers] = useState<HelperView[]>([]);
  const [jobs, setJobs] = useState<ShellJob[]>([]);
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const session = useRef(sessionId);
  session.current = sessionId;
  const load = useAction();
  const { run, clear } = load;

  const fetchTasks = useCallback(async (sid: string) => {
    const list = await api.tasks();
    if (session.current === sid) setTasks(list.filter((x) => x.sessionId === sid));
  }, []);

  const loadTasks = useCallback(() => {
    const sid = session.current;
    if (!sid) return setTasks([]);
    void run(() => fetchTasks(sid));
  }, [run, fetchTasks]);

  const reload = useCallback(() => {
    const sid = session.current;
    if (!sid) return;
    void run(() =>
      Promise.all([
        api.helpersList(sid).then((list) => session.current === sid && setHelpers(list)),
        api.shellJobs(sid).then((list) => session.current === sid && setJobs(list)),
        fetchTasks(sid),
      ]),
    );
  }, [run, fetchTasks]);

  useEffect(() => {
    setHelpers([]);
    setJobs([]);
    setTasks([]);
    clear();
    if (!sessionId) return;
    reload();
    return subscribeAll([
      () =>
        api.onAgentProgress((p) => {
          if (p.sessionId !== session.current) return;
          setHelpers((list) => [p, ...list.filter((h) => helperKey(h) !== helperKey(p))]);
        }),
      () =>
        api.onShellJob((job) => {
          if (job.sessionId !== session.current) return;
          setJobs((list) => [...list.filter((j) => j.id !== job.id), job].sort((a, b) => a.startedAt - b.startedAt));
        }),
      () => api.onTasksChanged(loadTasks),
    ]);
  }, [sessionId, loadTasks, reload, clear]);

  return { helpers, jobs, tasks, reloadTasks: loadTasks, error: load.error, reload };
}

const TASK_ICON: Record<TaskStatus, typeof Check> = { open: CircleDashed, in_progress: Loader2, done: Check, cancelled: X };

function TaskLine({ task, onStatus, onCancel }: { task: AgentTask; onStatus: (status: TaskStatus) => void; onCancel: () => void }) {
  const L = t.chat.activity;
  const Icon = TASK_ICON[task.status];
  const active = task.status === "open" || task.status === "in_progress";
  return (
    <li className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-accent/30">
      <button
        type="button"
        role="checkbox"
        aria-checked={task.status === "done"}
        aria-label={active ? L.markDone : L.reopen}
        title={active ? L.markDone : L.reopen}
        onClick={() => onStatus(active ? "done" : "open")}
        className={cn(
          "grid size-[18px] shrink-0 cursor-pointer place-items-center rounded-full ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
          task.status === "done" ? "bg-success text-background ring-success" : task.status === "in_progress" ? "text-brand-cyan ring-brand-cyan/50" : task.status === "cancelled" ? "text-muted-foreground ring-border" : "text-transparent ring-border hover:text-muted-foreground",
        )}
      >
        <Icon className={cn("size-3", task.status === "in_progress" && "animate-spin")} />
      </button>
      <span className={cn("min-w-0 flex-1 truncate text-[13px]", active ? "text-foreground/90" : "text-muted-foreground line-through decoration-muted-foreground/50")} title={task.title}>
        {task.title}
      </span>
      {task.due && active && <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{L.due(new Date(`${task.due.slice(0, 10)}T12:00`).toLocaleDateString(locale(), { day: "numeric", month: "short" }))}</span>}
      {active && (
        <button type="button" aria-label={L.cancel} title={L.cancel} onClick={onCancel} className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground opacity-0 outline-none transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-3.5" />
        </button>
      )}
    </li>
  );
}

function jobLine(job: ShellJob, now: number): string {
  const L = t.chat.activity;
  const elapsed = formatTotalDuration((job.finishedAt ?? now) - job.startedAt);
  const status = job.status === "running" ? L.jobRunning : job.status === "stopped" ? L.jobStopped : L.jobExited(job.exitCode ?? 0);
  return `${status} · ${elapsed}`;
}

export function JobDialog({ job, onClose }: { job: ShellJob | null; onClose: () => void }) {
  const L = t.chat.activity;
  const [output, setOutput] = useState("");
  const [current, setCurrent] = useState<ShellJob | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const offset = useRef(0);
  const box = useRef<HTMLPreElement>(null);
  const id = job?.id ?? null;

  useEffect(() => {
    setOutput("");
    setCurrent(job);
    offset.current = 0;
    if (!id) return;
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      const read = await api.shellJobOutput(id, offset.current).catch(() => null);
      if (cancelled) return;
      if (!read) {
        timer = window.setTimeout(() => void tick(), 2000);
        return;
      }
      if (read.output) setOutput((text) => (text + read.output).slice(-200_000));
      offset.current = read.offset;
      setCurrent(read.job);
      if (read.more) timer = window.setTimeout(() => void tick(), 0);
      else if (read.job.status === "running") timer = window.setTimeout(() => void tick(), 900);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [id, job]);

  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [output]);

  const now = Date.now();
  return (
    <Dialog open={job !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[760px]">
        <div className="flex h-[min(600px,calc(100vh-6rem))] flex-col">
          <div className="flex shrink-0 items-start gap-3 border-b border-border/70 px-6 py-4 pr-14">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-brand-cyan/10 text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
              <SquareTerminal className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate font-mono text-[14px]">{current?.command.split("\n")[0] ?? ""}</DialogTitle>
              <DialogDescription className="mt-0.5 truncate text-[12px] tabular-nums">{current ? `${jobLine(current, now)} · ${current.cwd}` : ""}</DialogDescription>
            </div>
            {current?.status === "running" && (
              <Button size="sm" variant="outline" onClick={() => setPending({ kind: "job", name: current.command.split("\n")[0], run: () => api.shellJobStop(current.id) })}>
                <CircleStop /> {L.stop}
              </Button>
            )}
          </div>
          <pre ref={box} className="min-h-0 flex-1 overflow-auto bg-background/60 px-6 py-4 font-mono text-[12px] leading-5 whitespace-pre-wrap text-foreground/85 scrollbar-thin [overflow-wrap:anywhere]">
            {output || <span className="text-muted-foreground">{current?.status === "running" ? L.noOutputYet : L.noOutput}</span>}
          </pre>
        </div>
        <ConfirmStop pending={pending} onClose={() => setPending(null)} />
      </DialogContent>
    </Dialog>
  );
}

export function ActivityPanel({
  tasks,
  helpers,
  jobs,
  onTaskStatus,
  onOpenHelper,
  onOpenJob,
  onOpenTasks,
  yielding = false,
  error,
  onRetry,
  onError,
}: {
  yielding?: boolean;
  tasks: AgentTask[];
  helpers: HelperView[];
  jobs: ShellJob[];
  error: string | null;
  onRetry: () => void;
  onError: (err: unknown) => void;
  onTaskStatus: (task: AgentTask, status: TaskStatus) => Promise<void>;
  onOpenHelper: (target: { runId: string; index: number }) => void;
  onOpenJob: (job: ShellJob) => void;
  onOpenTasks: () => void;
}) {
  const L = t.chat.activity;
  const [now, setNow] = useState(() => Date.now());
  const running = helpers.some((h) => h.status === "running") || jobs.some((j) => j.status === "running");
  useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const shownHelpers = useMemo(() => helpers.filter((h) => h.status === "running" || (h.finishedAt ?? 0) > now - RECENT_MS).sort((a, b) => a.startedAt - b.startedAt || a.index - b.index), [helpers, now]);
  const shownJobs = useMemo(() => jobs.filter((j) => j.status === "running" || (j.finishedAt ?? 0) > now - RECENT_MS), [jobs, now]);
  const sortedTasks = useMemo(() => {
    const order: Record<TaskStatus, number> = { in_progress: 0, open: 1, done: 2, cancelled: 3 };
    return [...tasks].sort((a, b) => order[a.status] - order[b.status] || a.createdAt - b.createdAt);
  }, [tasks]);
  const openTasks = tasks.filter((x) => x.status === "open" || x.status === "in_progress").length;
  const doneTasks = tasks.filter((x) => x.status === "done" || x.status === "cancelled").length;
  const working = shownHelpers.filter((h) => h.status === "running").length + shownJobs.filter((j) => j.status === "running").length;
  const [open, setOpen] = useState(false);
  const phone = useIsPhone();
  const [pending, setPending] = useState<Pending | null>(null);
  const seen = useRef("");
  const signature = `${openTasks}:${working}`;
  useEffect(() => {
    if (seen.current && seen.current !== signature && (openTasks > 0 || working > 0) && !yielding && !phone) setOpen(true);
    seen.current = signature;
  }, [signature, openTasks, working, yielding, phone]);

  useEffect(() => {
    if (yielding) setOpen(false);
  }, [yielding]);

  if (tasks.length === 0 && shownHelpers.length === 0 && shownJobs.length === 0) return <InlineError message={error} onRetry={onRetry} className="px-1" />;

  return (
    <div className="overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring">
        {tasks.length > 0 && (
          <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-foreground/85 tabular-nums">
            <ListChecks className="size-4 text-brand-lavender" /> {L.tasks(doneTasks, tasks.length)}
          </span>
        )}
        {working > 0 ? (
          <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-brand-cyan tabular-nums">
            <Loader2 className="size-3.5 animate-spin" /> {L.working(working)}
          </span>
        ) : (
          (shownHelpers.length > 0 || shownJobs.length > 0) && <span className="text-[12.5px] text-muted-foreground">{L.finished}</span>
        )}
        {!open && tasks.length > 0 && openTasks > 0 && <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">{sortedTasks.find((x) => x.status === "in_progress" || x.status === "open")?.title}</span>}
        <ChevronDown className={cn("ml-auto size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      <InlineError message={error} onRetry={onRetry} className="border-t border-border/50 px-3.5 py-1.5" />
      {open && (
        <div className="max-h-[min(260px,30vh)] space-y-3 overflow-y-auto border-t border-border/50 px-2 py-2.5 scrollbar-thin">
          {sortedTasks.length > 0 && (
            <section>
              <div className="flex items-center justify-between px-2 pb-1">
                <h3 className="text-[11.5px] font-medium tracking-wide text-muted-foreground uppercase">{L.tasksTitle}</h3>
                <button type="button" onClick={onOpenTasks} className="flex cursor-pointer items-center gap-1 rounded px-1 text-[11.5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                  {L.allTasks} <ExternalLink className="size-3" />
                </button>
              </div>
              <ul>
                {sortedTasks.map((task) => (
                  <TaskLine key={task.id} task={task} onStatus={(status) => void onTaskStatus(task, status).catch(onError)} onCancel={() => setPending({ kind: "task", name: task.title, run: () => onTaskStatus(task, "cancelled") })} />
                ))}
              </ul>
            </section>
          )}
          {(shownHelpers.length > 0 || shownJobs.length > 0) && (
            <section>
              <h3 className="px-2 pb-1 text-[11.5px] font-medium tracking-wide text-muted-foreground uppercase">{L.backgroundTitle}</h3>
              <ul className="space-y-0.5">
                {shownHelpers.map((h) => (
                  <li key={helperKey(h)} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-accent/30">
                    <Users className="size-4 shrink-0 text-brand-pink" />
                    <button type="button" onClick={() => onOpenHelper({ runId: h.runId, index: h.index })} className="min-w-0 flex-1 cursor-pointer text-left outline-none focus-visible:underline">
                      <span className="block truncate text-[13px] text-foreground/90">{h.title}</span>
                      <span className="flex items-center gap-1.5 truncate text-[11px] text-muted-foreground tabular-nums">
                        <HelperStatusIcon status={h.status} className="size-3" /> {helperLine(h, now)}
                      </span>
                    </button>
                    {h.status === "running" && (
                      <button type="button" aria-label={L.stop} title={L.stop} onClick={() => setPending({ kind: "helper", name: h.title, run: () => api.helperStop(h.runId, h.index) })} className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                        <CircleStop className="size-3.5" />
                      </button>
                    )}
                  </li>
                ))}
                {shownJobs.map((job) => (
                  <li key={job.id} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-accent/30">
                    <SquareTerminal className="size-4 shrink-0 text-brand-cyan" />
                    <button type="button" onClick={() => onOpenJob(job)} className="min-w-0 flex-1 cursor-pointer text-left outline-none focus-visible:underline">
                      <span className="block truncate font-mono text-[12.5px] text-foreground/90">{job.command.split("\n")[0]}</span>
                      <span className="flex items-center gap-1.5 truncate text-[11px] text-muted-foreground tabular-nums">
                        {job.status === "running" ? <Loader2 className="size-3 animate-spin text-brand-cyan" /> : job.status === "exited" && job.exitCode === 0 ? <Check className="size-3 text-success" /> : <CircleStop className="size-3" />} {jobLine(job, now)}
                      </span>
                    </button>
                    {job.status === "running" && (
                      <button type="button" aria-label={L.stop} title={L.stop} onClick={() => setPending({ kind: "job", name: job.command.split("\n")[0], run: () => api.shellJobStop(job.id) })} className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                        <CircleStop className="size-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      <ConfirmStop pending={pending} onClose={() => setPending(null)} />
    </div>
  );
}
