import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, CircleStop, Loader2, SquareTerminal, Users } from "lucide-react";

import type { ActivityRecord, BackgroundView, CrewView, ShellJobView } from "../protocol";
import { took } from "../life/format";
import { Button } from "../ui/button";
import { ComputerLive, computerAction } from "../ui/chat/computer-live";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { cn } from "../ui/utils";
import { RobotDialog, RobotStatusIcon, robotLine, robotName, rowStatus, useNow } from "./crew";
import { JobStop, useJobOutput } from "./background";
import { onChange } from "./controls-api";
import { useControlWords } from "./controls-words";
import { agentOf } from "./engram";
import { useController, usePanel, useTr } from "./hooks";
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
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-brand-cyan/10 text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
              <SquareTerminal className="size-4" aria-hidden="true" />
            </span>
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

function useBackground(): BackgroundView | null {
  const c = useController();
  const selected = usePanel((p) => p.state.selected);
  const pulse = usePanel((p) => {
    let n = 0;
    for (const list of p.state.steps.values()) n += list.length * 3 + list.filter((x) => x.status !== "running").length;
    return n + (p.state.chat.answering ? 1 : 0);
  });
  const [view, setView] = useState<{ at: number; view: BackgroundView } | null>(null);
  const [tick, setTick] = useState(0);
  const busy = !!view && (view.view.robots.some((r) => r.status === "running") || view.view.jobs.some((j) => j.status === "running"));
  useEffect(() => onChange("background", () => setTick((n) => n + 1)), []);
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
          (v) => on && setView({ at: selected, view: v }),
          () => undefined,
        ),
      400,
    );
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [c, selected, pulse, tick]);
  return view && view.at === selected ? view.view : null;
}

export function BackgroundPanel() {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const view = useBackground();
  const robots = view?.robots ?? [];
  const jobs = view?.jobs ?? [];
  const working = robots.filter((r) => r.status === "running").length + jobs.filter((j) => j.status === "running").length;
  const now = useNow(working > 0);
  const [open, setOpen] = useState(false);
  const [robot, setRobot] = useState<CrewView | null>(null);
  const [job, setJob] = useState<ShellJobView | null>(null);
  const seen = useRef("");
  const signature = `${working}`;
  useEffect(() => {
    if (seen.current && seen.current !== signature && working > 0 && typeof window !== "undefined" && window.innerWidth >= 768) setOpen(true);
    seen.current = signature;
  }, [signature, working]);
  const shownRobot = useMemo(() => (robot ? (robots.find((r) => r.job_id === robot.job_id) ?? robot) : null), [robot, robots]);
  const shownJob = useMemo(() => (job ? (jobs.find((j) => j.id === job.id) ?? job) : null), [job, jobs]);
  if (!robots.length && !jobs.length) return null;
  return (
    <div data-background className="overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
      <Button variant="ghost" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="h-auto w-full justify-start gap-2.5 rounded-none px-3.5 py-2 text-left font-normal hover:bg-accent/30 max-md:h-auto">
        {working > 0 ? (
          <span data-background-working className="flex items-center gap-1.5 text-[12.5px] font-medium text-brand-cyan tabular-nums">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {working === 1 ? tr("bgWorkingOne") : tr("bgWorkingMany", { n: working })}
          </span>
        ) : (
          <span className="text-[12.5px] text-muted-foreground">{tr("bgFinished")}</span>
        )}
        <ChevronDown className={cn("ml-auto size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </Button>
      {open && (
        <div className="max-h-[min(260px,30vh)] overflow-y-auto border-t border-border/50 px-2 py-2.5 scrollbar-thin">
          <section>
            <h3 className="px-2 pb-1 text-[11.5px] font-medium tracking-wide text-muted-foreground uppercase">{tr("bgTitle")}</h3>
            <ul className="space-y-0.5">
              {robots.map((r, i) => {
                const name = robotName(r.title, r.index ?? i, tr);
                return (
                  <li key={r.job_id}>
                    <Button variant="ghost" data-background-robot={r.status} onClick={() => setRobot(r)} className="h-auto w-full justify-start gap-2.5 rounded-lg px-2 py-1.5 text-left font-normal whitespace-normal hover:bg-accent/30 max-md:h-auto">
                      <Users className="size-4 shrink-0 text-brand-pink" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] leading-5 [overflow-wrap:anywhere] text-foreground/90">{name}</span>
                        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                          <RobotStatusIcon status={rowStatus(r.status)} className="size-3" /> {robotLine(r, now, tr, lang)}
                        </span>
                      </span>
                    </Button>
                  </li>
                );
              })}
              {jobs.map((j) => (
                <li key={j.id}>
                  <Button variant="ghost" data-background-job={j.status} onClick={() => setJob(j)} className="h-auto w-full justify-start gap-2.5 rounded-lg px-2 py-1.5 text-left font-normal whitespace-normal hover:bg-accent/30 max-md:h-auto">
                    <SquareTerminal className="size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono text-[12.5px] leading-5 [overflow-wrap:anywhere] text-foreground/90">{firstLine(j.command)}</span>
                      <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                        <JobIcon job={j} /> {jobLine(j, now, tr, lang)}
                      </span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
      {shownRobot && <RobotDialog robot={shownRobot} name={robotName(shownRobot.title, shownRobot.index ?? 0, tr)} onClose={() => setRobot(null)} />}
      {shownJob && <JobDialog job={shownJob} onClose={() => setJob(null)} />}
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
