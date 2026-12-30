import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, CircleStop, ExternalLink, ListChecks, Loader2, SquareTerminal, Users, X } from "lucide-react";

import type { ActivityRecord, BackgroundView, CrewView, ShellJobView } from "../protocol";
import { took } from "../life/format";
import { Button } from "../ui/button";
import { ComputerLive, computerAction } from "../ui/chat/computer-live";
import { IconButton } from "../ui/chat/controls";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { InlineError } from "../ui/inline-error";
import { ScrollFit } from "../ui/scroll-fit";
import { cn } from "../ui/utils";
import { RobotDialog, RobotStatusIcon, robotLine, robotName, rowStatus } from "./crew";
import { JobStop, useBackgroundWait, useJobOutput } from "./background";
import { ConfirmStop, type Pending } from "./confirm-stop";
import { changed, controls, onChange, type TaskStatus } from "./controls-api";
import { useControlWords } from "./controls-words";
import { agentOf } from "./engram";
import { IconTile } from "../ui/icon-tile";
import { useController, useNow, usePanel, useTr } from "./hooks";
import { problemOf, sayProblem } from "./library-api";
import { TasksOpen } from "./made-buttons";
import { ACTIVE, dueOf, loadTasks, TASK_ORDER, TaskCheck, type TaskItem } from "./task-parts";
import type { Key, Lang } from "./strings";

type Tr = (k: Key, v?: Record<string, string | number>) => string;

export function lastImage(record: ActivityRecord): string | null {
  const images = (record as ActivityRecord & { images?: unknown }).images;
  if (!Array.isArray(images) || !images.length) return null;
  const last = images[images.length - 1] as unknown;
  if (typeof last === "string") return last;
  if (last && typeof last === "object" && typeof (last as { url?: unknown }).url === "string") return (last as { url: string }).url;
  return `/api/tool-images/${record.id}/${images.length - 1}`;
}

export function ComputerNow() {
  const c = useController();
  const name = usePanel(() => agentOf(c));
  const answering = usePanel((p) => (p.state.chat.answering && p.state.chat.answering.conversation_id === p.state.selected ? p.state.chat.answering : null));
  const record = usePanel((p) => {
    const a = p.state.chat.answering;
    if (!a || a.conversation_id !== p.state.selected) return null;
    const job = p.state.messages.find((m) => m.message_id === a.message_id)?.job_id;
    const list = job ? p.state.steps.get(job) : undefined;
    const last = list ? [...list].reverse().find((r) => r.name === "computer") : undefined;
    return last && last.status === "running" ? last : null;
  });
  if (!answering || !record) return null;
  return <ComputerLive name={name} action={computerAction(record.input)} image={lastImage(record)} stopping={answering.stopping} onStop={() => c.stop()} />;
}

export function jobLine(job: ShellJobView, now: number, tr: Tr, lang: Lang): string {
  const status = job.status === "running" ? tr("jobRunning") : job.status === "stopped" ? tr("jobStopped") : (job.exit_code ?? 0) === 0 ? tr("jobDone") : tr("jobExit", { code: job.exit_code ?? 0 });
  return `${status} · ${took(job.started_at, job.ended_at ?? Math.max(now, job.started_at), lang)}`;
}

function firstLine(text: string): string {
  return text.split("\n")[0];
}

function JobIcon({ job, className }: { job: ShellJobView; className?: string }) {
  if (job.status === "running") return <Loader2 className={cn("size-3 animate-spin text-brand-cyan", className)} aria-hidden="true" />;
  if (job.status === "exited" && (job.exit_code ?? 0) === 0) return <Check className={cn("size-3 text-success", className)} aria-hidden="true" />;
  return <CircleStop className={cn("size-3", className)} aria-hidden="true" />;
}

export function JobDialog({ job, onClose }: { job: ShellJobView; onClose: () => void }) {
  const tr = useTr();
  const w = useControlWords();
  const lang = usePanel((p) => p.ui.lang);
  const full = useJobOutput(job.id);
  const shown: ShellJobView = full ? { ...job, status: full.status, exit_code: full.exit_code, ended_at: full.ended_at ?? job.ended_at } : job;
  const output = full ? full.text : job.output;
  const now = useNow(shown.status === "running");
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [output]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[760px]">
        <div data-job-dialog data-job-source={full ? "blackshard" : "seen"} className="flex h-[min(600px,calc(100vh-6rem))] flex-col">
          <div className="flex shrink-0 items-start gap-3 border-b border-border/70 py-4 pr-14 pl-6">
            <IconTile icon={SquareTerminal} tone="cyan" className="mt-0.5 size-8" />
            <div className="min-w-0 flex-1">
              <DialogTitle className="font-mono text-[14px] leading-6 [overflow-wrap:anywhere]">{firstLine(job.command)}</DialogTitle>
              <DialogDescription data-job-line className="mt-0.5 text-[12px] [overflow-wrap:anywhere] tabular-nums">{[jobLine(shown, now, tr, lang), job.cwd].filter(Boolean).join(" · ")}</DialogDescription>
            </div>
            {shown.status === "running" && <JobStop id={job.id} name={firstLine(job.command)} />}
          </div>
          <p className="shrink-0 px-6 pt-3 pb-1 text-[11.5px] font-medium text-muted-foreground">{full ? w.activity.output : tr("jobOutputSeen")}</p>
          <pre ref={box} data-job-output className="min-h-0 flex-1 overflow-auto bg-background/60 px-6 py-3 font-mono text-[12px] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere] text-foreground/85 scrollbar-thin">
            {output || <span className="text-muted-foreground">{shown.status === "running" ? tr("jobNoOutputYet") : tr("jobNoOutput")}</span>}
          </pre>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Background = { view: BackgroundView | null; tasks: TaskItem[]; error: string | null; retry: () => void; reloadTasks: () => void };

function useBackground(): Background {
  const c = useController();
  const w = useControlWords();
  const selected = usePanel((p) => p.state.selected);
  const pulse = usePanel((p) => {
    let n = 0;
    for (const list of p.state.steps.values()) n += list.length * 3 + list.filter((x) => x.status !== "running").length;
    return n + (p.state.chat.answering ? 1 : 0);
  });
  const [view, setView] = useState<{ at: number; view: BackgroundView } | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [failed, setFailed] = useState({ background: false, tasks: false });
  const [tick, setTick] = useState(0);
  const [round, setRound] = useState(0);
  const busy = !!view && (view.view.robots.some((r) => r.status === "running") || view.view.jobs.some((j) => j.status === "running"));
  useEffect(() => onChange("background", () => setTick((n) => n + 1)), []);
  useBackgroundWait(() => setRound((n) => n + 1));
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => setTick((n) => n + 1), 5000);
    return () => clearInterval(id);
  }, [busy]);
  useEffect(() => {
    if (selected === null || !c.api.background) return;
    let on = true;
    const timer = setTimeout(
      () =>
        c.api.background!(selected).then(
          (v) => {
            if (!on) return;
            setView({ at: selected, view: v });
            setFailed((f) => ({ ...f, background: false }));
          },
          () => on && setFailed((f) => ({ ...f, background: true })),
        ),
      400,
    );
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [c, selected, pulse, tick]);
  useEffect(() => {
    let on = true;
    loadTasks().then(
      (list) => {
        if (!on) return;
        setTasks(list.filter((t) => t.own));
        setFailed((f) => ({ ...f, tasks: false }));
      },
      () => on && setFailed((f) => ({ ...f, tasks: true })),
    );
    return () => {
      on = false;
    };
  }, [round]);
  const asked = view && view.at === selected ? view.view.tasks : undefined;
  const missing = (asked ?? []).filter((id) => !tasks.some((t) => t.id === id)).join(",");
  useEffect(() => {
    if (missing) setRound((n) => n + 1);
  }, [missing]);
  const retry = useCallback(() => {
    setTick((n) => n + 1);
    setRound((n) => n + 1);
  }, []);
  const reloadTasks = useCallback(() => setRound((n) => n + 1), []);
  return { view: view && view.at === selected ? view.view : null, tasks, error: failed.background || failed.tasks ? w.activity.failed : null, retry, reloadTasks };
}

function TaskLine({ task, lang, onStatus, onCancel }: { task: TaskItem; lang: Lang; onStatus: (status: TaskStatus) => void; onCancel: () => void }) {
  const tr = useTr();
  const w = useControlWords().activity;
  const active = ACTIVE.includes(task.status);
  return (
    <li data-background-task={task.status} className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-accent/30">
      <TaskCheck task={task} onStatus={onStatus} />
      <span className={cn("min-w-0 flex-1 truncate text-[13px]", active ? "text-foreground/90" : "text-muted-foreground line-through decoration-muted-foreground/50")} title={task.title}>
        {task.title}
      </span>
      {task.due && active && <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{tr("taskDue", { date: dueOf(task.due, lang) })}</span>}
      {active && (
        <IconButton label={`${w.cancel}: ${task.title}`} onClick={onCancel} className="size-6 shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100">
          <X className="size-3.5" aria-hidden="true" />
        </IconButton>
      )}
    </li>
  );
}

function RobotTime({ robot, lang }: { robot: CrewView; lang: Lang }) {
  const tr = useTr();
  const now = useNow(rowStatus(robot.status) === "running");
  return <>{robotLine(robot, now, tr, lang)}</>;
}

function JobTime({ job, lang }: { job: ShellJobView; lang: Lang }) {
  const tr = useTr();
  const now = useNow(job.status === "running");
  return <>{jobLine(job, now, tr, lang)}</>;
}

export function BackgroundPanel() {
  const tr = useTr();
  const w = useControlWords();
  const lang = usePanel((p) => p.ui.lang);
  const yielding = usePanel((p) => p.state.approvals.length > 0 || p.state.questions.some((q) => q.conversation_id == null || q.conversation_id === p.state.selected));
  const { view, tasks, error, retry, reloadTasks } = useBackground();
  const robots = view?.robots ?? [];
  const jobs = view?.jobs ?? [];
  const working = robots.filter((r) => r.status === "running").length + jobs.filter((j) => j.status === "running").length;
  const [open, setOpen] = useState(false);
  const [robot, setRobot] = useState<CrewView | null>(null);
  const [job, setJob] = useState<ShellJobView | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [allTasks, setAllTasks] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  const chatTasks = view?.tasks;
  const shownTasks = useMemo(() => tasks.filter((t) => chatTasks?.includes(t.id)).sort((a, b) => (TASK_ORDER[a.status] ?? 1) - (TASK_ORDER[b.status] ?? 1) || a.updated_at - b.updated_at), [tasks, chatTasks]);
  const openTasks = shownTasks.filter((t) => ACTIVE.includes(t.status)).length;
  const doneTasks = shownTasks.length - openTasks;
  const seen = useRef("");
  const signature = `${openTasks}:${working}`;
  useEffect(() => {
    if (seen.current && seen.current !== signature && (openTasks > 0 || working > 0) && !yielding && typeof window !== "undefined" && window.innerWidth >= 768) setOpen(true);
    seen.current = signature;
  }, [signature, openTasks, working, yielding]);
  useEffect(() => {
    if (yielding) setOpen(false);
  }, [yielding]);
  const shownRobot = useMemo(() => (robot ? (robots.find((r) => r.job_id === robot.job_id) ?? robot) : null), [robot, robots]);
  const shownJob = useMemo(() => (job ? (jobs.find((j) => j.id === job.id) ?? job) : null), [job, jobs]);
  const setStatus = (task: TaskItem, status: TaskStatus) => controls.taskStatus(task.id, status).then(reloadTasks);
  const change = (task: TaskItem, status: TaskStatus) => {
    setChangeError(null);
    setStatus(task, status).catch((err) => setChangeError(sayProblem(problemOf(err), lang)));
  };
  const message = changeError ?? error;
  const dialogs = (
    <>
      {shownRobot && <RobotDialog robot={shownRobot} name={robotName(shownRobot.title, shownRobot.index ?? 0, tr)} onClose={() => setRobot(null)} />}
      {shownJob && <JobDialog job={shownJob} onClose={() => setJob(null)} />}
      {allTasks && <TasksOpen onClose={() => setAllTasks(false)} />}
      <ConfirmStop pending={pending} onClose={() => setPending(null)} />
    </>
  );
  if (!shownTasks.length && !robots.length && !jobs.length)
    return (
      <>
        <InlineError message={message} onRetry={retry} className="px-1" />
        {dialogs}
      </>
    );
  return (
    <div data-background className="overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
      <Button variant="ghost" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="h-auto w-full justify-start gap-2.5 rounded-none px-3.5 py-2 text-left font-normal hover:bg-accent/30 max-md:h-auto">
        {shownTasks.length > 0 && (
          <span data-background-tasks className="flex shrink-0 items-center gap-1.5 text-[12.5px] font-medium text-foreground/85 tabular-nums">
            <ListChecks className="size-4 text-brand-lavender" aria-hidden="true" /> {w.activity.tasks(doneTasks, shownTasks.length)}
          </span>
        )}
        {working > 0 ? (
          <span data-background-working className="flex shrink-0 items-center gap-1.5 text-[12.5px] font-medium text-brand-cyan tabular-nums">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {working === 1 ? tr("bgWorkingOne") : tr("bgWorkingMany", { n: working })}
          </span>
        ) : (
          (robots.length > 0 || jobs.length > 0) && <span className="shrink-0 text-[12.5px] text-muted-foreground">{tr("bgFinished")}</span>
        )}
        {!open && openTasks > 0 && <span data-background-next className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">{shownTasks.find((t) => ACTIVE.includes(t.status))?.title}</span>}
        <ChevronDown className={cn("ml-auto size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </Button>
      <InlineError message={message} onRetry={retry} className="border-t border-border/50 px-3.5 py-1.5" />
      {open && (
        <ScrollFit fit={false} data-background-scroll className="max-h-[min(260px,30vh)] border-t border-border/50 px-2 py-2.5" contentClassName="space-y-3">
          {shownTasks.length > 0 && (
            <section>
              <div className="flex items-center justify-between px-2 pb-1">
                <h3 className="text-[11.5px] font-medium tracking-wide text-muted-foreground uppercase">{w.activity.tasksTitle}</h3>
                <Button variant="ghost" size="sm" data-background-all-tasks onClick={() => setAllTasks(true)} className="h-auto gap-1 px-1 py-0 text-[11.5px] font-normal max-md:h-auto max-md:px-1 max-md:text-[11.5px]">
                  {tr("tasksAll")} <ExternalLink className="size-3" aria-hidden="true" />
                </Button>
              </div>
              <ul>
                {shownTasks.map((t) => (
                  <TaskLine key={t.id} task={t} lang={lang} onStatus={(status) => change(t, status)} onCancel={() => setPending({ kind: "task", name: t.title, run: () => setStatus(t, "cancelled") })} />
                ))}
              </ul>
            </section>
          )}
          {(robots.length > 0 || jobs.length > 0) && (
            <section>
              <h3 className="px-2 pb-1 text-[11.5px] font-medium tracking-wide text-muted-foreground uppercase">{tr("bgTitle")}</h3>
              <ul className="space-y-0.5">
                {robots.map((r, i) => {
                  const name = robotName(r.title, r.index ?? i, tr);
                  const run = r.run_id;
                  const index = r.index;
                  return (
                    <li key={r.job_id} className="flex items-center gap-1">
                      <Button variant="ghost" data-background-robot={r.status} aria-label={w.activity.openHelper(name)} onClick={() => setRobot(r)} className="h-auto min-w-0 flex-1 justify-start gap-2.5 rounded-lg px-2 py-1.5 text-left font-normal whitespace-normal hover:bg-accent/30 max-md:h-auto">
                        <Users className="size-4 shrink-0 text-brand-pink" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] leading-5 [overflow-wrap:anywhere] text-foreground/90">{name}</span>
                          <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                            <RobotStatusIcon status={rowStatus(r.status)} className="size-3" /> <RobotTime robot={r} lang={lang} />
                          </span>
                        </span>
                      </Button>
                      {r.status === "running" && run && index !== null && (
                        <IconButton label={w.activity.stopNamed(name)} onClick={() => setPending({ kind: "helper", name, run: () => controls.stopHelper(run, index).then(() => changed("background")) })} className="shrink-0">
                          <CircleStop className="size-3.5" aria-hidden="true" />
                        </IconButton>
                      )}
                    </li>
                  );
                })}
                {jobs.map((j) => (
                  <li key={j.id} className="flex items-center gap-1">
                    <Button variant="ghost" data-background-job={j.status} aria-label={w.activity.openJob(firstLine(j.command))} onClick={() => setJob(j)} className="h-auto min-w-0 flex-1 justify-start gap-2.5 rounded-lg px-2 py-1.5 text-left font-normal whitespace-normal hover:bg-accent/30 max-md:h-auto">
                      <SquareTerminal className="size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-mono text-[12.5px] leading-5 [overflow-wrap:anywhere] text-foreground/90">{firstLine(j.command)}</span>
                        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                          <JobIcon job={j} /> <JobTime job={j} lang={lang} />
                        </span>
                      </span>
                    </Button>
                    {j.status === "running" && (
                      <IconButton label={w.activity.stopNamed(firstLine(j.command))} onClick={() => setPending({ kind: "job", name: firstLine(j.command), run: () => controls.stopJob(j.id).then(() => changed("background")) })} className="shrink-0">
                        <CircleStop className="size-3.5" aria-hidden="true" />
                      </IconButton>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </ScrollFit>
      )}
      {dialogs}
    </div>
  );
}

export function LiveWork() {
  return (
    <>
      <ComputerNow />
      <BackgroundPanel />
    </>
  );
}
