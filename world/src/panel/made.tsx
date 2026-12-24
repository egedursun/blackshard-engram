import { memo, useEffect, useMemo, useState } from "react";
import { AudioLines, Ban, Brush, Check, ChevronRight, Loader2, Music, Users, XCircle } from "lucide-react";

import type { ActivityRecord, CrewView } from "../protocol";
import { tookShown } from "../life/format";
import { Disclosure } from "../ui/disclosure";
import { LoadNotice } from "../ui/load-error";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Markdown } from "../ui/chat/markdown";
import { Trace, type TraceStep } from "../ui/chat/trace";
import { cn } from "../ui/utils";
import { humanTool } from "../presence/human";
import { useController, usePanel, useTr } from "./hooks";
import { progressKey } from "./store";
import { allSteps } from "./steps";
import type { Key, Lang } from "./strings";

const STATUS: Record<string, Key> = { running: "crewRunning", done: "crewDone", error: "crewFailed", stopped: "crewStopped", cancelled: "crewStopped" };

function parse(text: string): Record<string, unknown> {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function stageKey(tool: string, stage: string | null): Key {
  if (tool === "compose") {
    if (stage === null) return "songStarting";
    if (stage === "start" || stage === "load") return "songLoading";
    if (stage === "plan") return "songPlanning";
    if (stage === "sing") return "songSinging";
    if (stage === "mix") return "songMixing";
    return "songSaving";
  }
  if (tool === "listen_audio") return stage === null ? "listenStarting" : "listenListening";
  if (stage === null) return "drawStarting";
  if (stage === "load") return "drawLoading";
  if (stage === "save" || stage === "done") return "drawSaving";
  return "drawDrawing";
}

function Ring({ percent }: { percent: number | null }) {
  const r = 16;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative grid size-11 shrink-0 place-items-center" aria-hidden="true">
      <svg viewBox="0 0 40 40" className="absolute inset-0 size-full -rotate-90">
        <circle cx="20" cy="20" r={r} fill="none" strokeWidth="3" className="stroke-border/70" />
        {percent !== null && <circle cx="20" cy="20" r={r} fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-brand-cyan transition-[stroke-dashoffset] duration-500 motion-reduce:transition-none" strokeDasharray={c} strokeDashoffset={c * (1 - percent / 100)} />}
      </svg>
      <span className="text-[10.5px] font-semibold text-foreground/85 tabular-nums">{percent === null ? "" : `${percent}%`}</span>
    </span>
  );
}

export const MadePending = memo(function MadePending({ job, record }: { job: string; record: ActivityRecord }) {
  const tr = useTr();
  const p = usePanel((c) => c.state.progress.get(progressKey(job, record.name)) ?? null);
  const input = useMemo(() => parse(record.input), [record.input]);
  const title = typeof input.title === "string" && input.title.trim() ? input.title.trim() : typeof input.prompt === "string" ? input.prompt.trim() : "";
  const label = tr(stageKey(record.name, p?.stage ?? null));
  const percent = p ? Math.round(p.progress * 100) : null;
  const Icon = record.name === "compose" ? Music : record.name === "listen_audio" ? AudioLines : Brush;
  return (
    <div data-made-pending={record.name} data-stage={p?.stage ?? ""} role="status" aria-label={percent === null ? label : `${label} ${percent}%`} className="relative w-full max-w-md overflow-hidden rounded-2xl bg-card/60 ring-1 ring-inset ring-border/60">
      <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_140%_at_0%_0%,color-mix(in_oklab,var(--brand-violet)_14%,transparent),transparent_60%),radial-gradient(70%_120%_at_100%_100%,color-mix(in_oklab,var(--brand-cyan)_8%,transparent),transparent_60%)]" aria-hidden="true" />
      <div className="relative flex items-center gap-3 px-3.5 py-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <Icon className="size-4 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 space-y-1">
          {title && <span className="line-clamp-2 text-[13px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground/90">{title}</span>}
          <span className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <span>{label}</span>
            {percent !== null && <span className="tabular-nums">{percent}%</span>}
          </span>
          {percent !== null && (
            <span className="block h-1 w-full overflow-hidden rounded-full bg-border/60" aria-hidden="true">
              <span className="block h-full rounded-full bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-pink transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${percent}%` }} />
            </span>
          )}
        </span>
        <Ring percent={percent} />
      </div>
    </div>
  );
});

function StatusIcon({ status }: { status: string }) {
  if (status === "running") return <Loader2 className="size-3.5 shrink-0 animate-spin text-brand-cyan" aria-hidden="true" />;
  if (status === "done") return <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" />;
  if (status === "error") return <XCircle className="size-3.5 shrink-0 text-destructive" aria-hidden="true" />;
  return <Ban className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

type Tr = (k: Key, v?: Record<string, string | number>) => string;

export type RobotWork = { steps: number; tool: string | null };

export function robotLine(r: Pick<CrewView, "status" | "started_at" | "ended_at">, work: RobotWork, now: number, lang: Lang, tr: Tr): string {
  const live = r.status === "running";
  const steps = work.steps > 0 ? (work.steps === 1 ? tr("crewStepOne") : tr("crewStepMany", { n: work.steps })) : null;
  const tool = live && work.tool ? humanTool(work.tool, lang) : null;
  return [tr(STATUS[r.status] ?? "crewStopped"), steps, tool, tookShown(r.started_at, r.ended_at ?? now, lang)].filter(Boolean).join(" · ");
}

function useNow(active: boolean): number {
  const c = useController();
  const [now, setNow] = useState(() => c.now());
  useEffect(() => {
    if (!active) return;
    setNow(c.now());
    const id = setInterval(() => setNow(c.now()), 1000);
    return () => clearInterval(id);
  }, [c, active]);
  return now;
}

function useWork(robot: CrewView | null): RobotWork {
  const pushed = usePanel((p) => (robot ? p.state.steps.get(robot.job_id) : undefined));
  return useMemo(() => {
    const list = pushed ?? [];
    const fromServer = robot?.steps ?? 0;
    const running = [...list].reverse().find((x) => x.status === "running");
    return { steps: Math.max(fromServer, list.length), tool: running?.name ?? robot?.tool ?? null };
  }, [pushed, robot]);
}

function RobotSteps({ robot, name, brief }: { robot: CrewView; name: string; brief: string | null }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const pushed = usePanel((p) => p.state.steps.get(robot.job_id));
  const [records, setRecords] = useState<ActivityRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let on = true;
    allSteps(c.api, robot.job_id).then(
      (list) => {
        if (!on) return;
        setRecords(list);
        setFailed(false);
      },
      () => {
        if (!on) return;
        setRecords((x) => x ?? []);
        setFailed(true);
      },
    );
    return () => {
      on = false;
    };
  }, [c, robot.job_id, robot.status, attempt]);
  const all = useMemo(() => {
    const byId = new Map((records ?? []).map((r) => [r.id, r] as const));
    for (const p of pushed ?? []) byId.set(p.id, p);
    return [...byId.values()].sort((a, b) => a.started_at - b.started_at || a.id - b.id);
  }, [records, pushed]);
  const steps: TraceStep[] = all.map((r) => ({ id: r.id, name: r.name, title: humanTool(r.name, lang), status: r.status, took: tookShown(r.started_at, r.ended_at, lang), input: r.input, result: r.result, shortened: r.shortened }));
  return (
    <div className="space-y-5">
      {brief && (
        <Disclosure label={tr("crewBrief")} tone="muted">
          <p data-robot-brief className="text-[12.5px] leading-5 whitespace-pre-wrap text-foreground/80 [overflow-wrap:anywhere]">
            {brief}
          </p>
        </Disclosure>
      )}
      <section className="space-y-2">
        <h3 className="text-[12px] font-medium text-muted-foreground">{tr("crewSteps")}</h3>
        {records === null ? (
          <p role="status" className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {name}
          </p>
        ) : failed && !steps.length ? (
          <LoadNotice title={tr("crewStepsFailed")} onRetry={() => setAttempt((n) => n + 1)} />
        ) : steps.length ? (
          <Trace steps={steps} live={robot.status === "running"} load={(id) => c.api.record(id).then((r) => ({ input: r.input, result: r.result }))} />
        ) : (
          <p className="text-[12.5px] text-muted-foreground">{tr("crewNoSteps")}</p>
        )}
      </section>
      <section className="space-y-2">
        <h3 className="text-[12px] font-medium text-muted-foreground">{tr("crewReport")}</h3>
        {robot.report ? <Markdown text={robot.report} className="text-[13.5px]" /> : <p className="text-[12.5px] text-muted-foreground">{tr("crewNoReport")}</p>}
      </section>
    </div>
  );
}

function robotName(r: Pick<CrewView, "title" | "index">, i: number, tr: Tr): string {
  return r.title.trim() || tr("crewUnnamed", { n: (r.index ?? i) + 1 });
}

const CREW_POLL_MS = 2_500;

type Task = { title: string; prompt: string | null };

export function tasksOf(runs: readonly ActivityRecord[]): { tasks: Task[]; background: boolean; running: boolean } {
  const tasks: Task[] = [];
  let background = false;
  let running = false;
  for (const r of runs) {
    const input = parse(r.input);
    const list = Array.isArray(input.tasks) ? input.tasks : [];
    for (const t of list) {
      const task = t && typeof t === "object" ? (t as Record<string, unknown>) : {};
      tasks.push({ title: typeof task.title === "string" ? task.title : "", prompt: typeof task.prompt === "string" && task.prompt.trim() ? task.prompt.trim() : null });
    }
    if (r.result && parse(r.result).background === true) background = true;
    if (r.status === "running") running = true;
  }
  return { tasks, background, running };
}

function RobotRow({ robot, index, onOpen }: { robot: CrewView; index: number; onOpen: () => void }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const work = useWork(robot);
  const now = useNow(robot.status === "running");
  const name = robotName(robot, index, tr);
  const line = robotLine(robot, work, now, lang, tr);
  return (
    <li>
      <Button
        variant="ghost"
        data-robot={robot.status}
        onClick={onOpen}
        aria-label={`${tr("crewOpen", { title: name })} · ${line}`}
        className="group flex h-auto min-h-11 w-full justify-start gap-2.5 rounded-none px-3.5 py-2 text-left font-normal whitespace-normal hover:bg-accent/30 focus-visible:ring-inset max-md:h-auto"
      >
        <StatusIcon status={robot.status} />
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] leading-5 [overflow-wrap:anywhere] text-foreground/90">{name}</span>
          <span data-robot-line className={cn("block text-[11px] tabular-nums", robot.status === "error" ? "text-destructive" : "text-muted-foreground")}>
            {line}
          </span>
        </span>
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
      </Button>
    </li>
  );
}

export function Crew({ job, live, runs = [] }: { job: string; live: boolean; runs?: readonly ActivityRecord[] }) {
  const c = useController();
  const tr = useTr();
  const [crew, setCrew] = useState<CrewView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const plan = useMemo(() => tasksOf(runs), [runs]);
  const ids = useMemo(() => new Set((crew ?? []).map((r) => r.job_id)), [crew]);
  const pulse = usePanel((p) => {
    let n = 0;
    for (const [id, list] of p.state.steps) if (ids.has(id)) n += list.length * 3 + list.filter((x) => x.status !== "running").length;
    return n;
  });
  useEffect(() => {
    let on = true;
    const timer = setTimeout(
      () =>
        c.api.robots(job).then(
          (list) => {
            if (!on) return;
            setCrew(list);
            setFailed(false);
          },
          () => {
            if (!on) return;
            setCrew((x) => x ?? []);
            setFailed(true);
          },
        ),
      crew === null ? 0 : 400,
    );
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [c, job, live, pulse, attempt]);
  const working = live || plan.running || (crew ?? []).some((r) => r.status === "running");
  useEffect(() => {
    if (!working) return;
    let on = true;
    const id = setInterval(
      () =>
        c.api.robots(job).then(
          (list) => {
            if (!on) return;
            setCrew(list);
            setFailed(false);
          },
          () => undefined,
        ),
      CREW_POLL_MS,
    );
    return () => {
      on = false;
      clearInterval(id);
    };
  }, [c, job, working]);
  const placeholders = !crew?.length && plan.running ? plan.tasks : [];
  if (!crew?.length && !placeholders.length && !failed) return null;
  const list = crew ?? [];
  const total = list.length || placeholders.length;
  const done = list.filter((r) => r.status !== "running").length;
  const shown = list.find((r) => r.job_id === open) ?? null;
  const brief = shown ? (plan.tasks[shown.index ?? list.indexOf(shown)]?.prompt ?? null) : null;
  return (
    <div data-crew className="w-full max-w-md overflow-hidden rounded-2xl bg-background/30 ring-1 ring-inset ring-border/60">
      <div className="flex items-center gap-2.5 border-b border-border/50 px-3.5 py-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-pink/10 text-brand-pink ring-1 ring-inset ring-brand-pink/25">
          <Users className="size-3.5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 text-[12.5px] font-medium text-foreground/90">
          {tr("crewTitle")}
          {total > 0 && <span className="font-normal text-muted-foreground"> · {total === 1 ? tr("crewOne") : tr("crewCount", { n: total })}</span>}
        </span>
        {plan.background && working && (
          <span data-crew-background className="shrink-0 rounded-full bg-muted px-2 py-px text-[10.5px] font-medium text-muted-foreground ring-1 ring-inset ring-border">
            {tr("crewBackground")}
          </span>
        )}
        {list.length > 0 && (
          <span data-crew-summary className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">
            {tr("crewSummary", { done, n: list.length })}
          </span>
        )}
      </div>
      {failed && !list.length ? (
        <div className="p-2.5">
          <LoadNotice title={tr("crewLoadFailed")} onRetry={() => setAttempt((n) => n + 1)} />
        </div>
      ) : list.length ? (
        <ul className="divide-y divide-border/40">
          {list.map((r, i) => (
            <RobotRow key={r.job_id} robot={r} index={i} onOpen={() => setOpen(r.job_id)} />
          ))}
        </ul>
      ) : (
        <ul className="divide-y divide-border/40">
          {placeholders.map((task, i) => (
            <li key={`t${i}`} data-robot-placeholder className="flex min-h-11 items-center gap-2.5 px-3.5 py-2">
              <StatusIcon status="running" />
              <span className="min-w-0 flex-1">
                <span className="block text-[12.5px] leading-5 [overflow-wrap:anywhere] text-foreground/90">{robotName({ title: task.title, index: i }, i, tr)}</span>
                <span className="block text-[11px] text-muted-foreground">{tr("crewRunning")}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {shown && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent className="max-w-[760px]">
            <div data-robot-dialog className="flex max-h-[86vh] min-h-0 flex-col">
              <div className="flex items-center gap-3 border-b border-border/70 py-4 pr-16 pl-6">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-pink/10 text-brand-pink ring-1 ring-inset ring-brand-pink/25">
                  <Users className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <DialogTitle className="text-[15px] leading-6 [overflow-wrap:anywhere]">{robotName(shown, list.indexOf(shown), tr)}</DialogTitle>
                  <DialogDescription className="flex items-center gap-1.5 text-[12px]">
                    <StatusIcon status={shown.status} /> <DialogLine robot={shown} />
                  </DialogDescription>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">
                <RobotSteps robot={shown} name={robotName(shown, list.indexOf(shown), tr)} brief={brief} />
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function DialogLine({ robot }: { robot: CrewView }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const work = useWork(robot);
  const now = useNow(robot.status === "running");
  return <span className="tabular-nums">{robotLine(robot, work, now, lang, tr)}</span>;
}
