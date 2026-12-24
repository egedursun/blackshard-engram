import { memo, useEffect, useMemo, useState } from "react";
import { AudioLines, Ban, Brush, Check, ChevronRight, Loader2, Music, Users, XCircle } from "lucide-react";

import type { ActivityRecord, CrewView } from "../protocol";
import { took } from "../life/format";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Markdown } from "../ui/chat/markdown";
import { Trace, type TraceStep } from "../ui/chat/trace";
import { cn } from "../ui/utils";
import { humanTool } from "../presence/human";
import { useController, usePanel, useTr } from "./hooks";
import { progressKey } from "./store";
import type { Key } from "./strings";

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
          {title && <span className="line-clamp-2 block text-[13px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground/90">{title}</span>}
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

function Elapsed({ from, to }: { from: number; to: number | null }) {
  const c = useController();
  const lang = usePanel((p) => p.ui.lang);
  const [now, setNow] = useState(() => c.now());
  useEffect(() => {
    if (to !== null) return;
    const id = setInterval(() => setNow(c.now()), 1000);
    return () => clearInterval(id);
  }, [c, to]);
  return <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{took(from, to ?? now, lang)}</span>;
}

function RobotSteps({ robot, name }: { robot: CrewView; name: string }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const pushed = usePanel((p) => p.state.steps.get(robot.job_id));
  const [records, setRecords] = useState<ActivityRecord[] | null>(null);
  useEffect(() => {
    let on = true;
    c.api.activity({ job: robot.job_id, kind: "tool", sort: "oldest", limit: 100 }).then(
      (page) => on && setRecords(page.records),
      () => on && setRecords([]),
    );
    return () => {
      on = false;
    };
  }, [c, robot.job_id, robot.status]);
  const all = useMemo(() => {
    const byId = new Map((records ?? []).map((r) => [r.id, r] as const));
    for (const p of pushed ?? []) byId.set(p.id, p);
    return [...byId.values()].sort((a, b) => a.started_at - b.started_at || a.id - b.id);
  }, [records, pushed]);
  const steps: TraceStep[] = all.map((r) => ({ id: r.id, name: r.name, title: humanTool(r.name, lang), status: r.status, took: r.ended_at === null ? null : took(r.started_at, r.ended_at, lang), input: r.input, result: r.result, shortened: r.shortened }));
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="text-[12px] font-medium text-muted-foreground">{tr("crewSteps")}</h3>
        {records === null ? (
          <p role="status" className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {name}
          </p>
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

function robotName(r: CrewView, i: number, tr: (k: Key, v?: Record<string, string | number>) => string): string {
  return r.title.trim() || tr("crewUnnamed", { n: (r.index ?? i) + 1 });
}

const CREW_POLL_MS = 2_500;

export function Crew({ job, live }: { job: string; live: boolean }) {
  const c = useController();
  const tr = useTr();
  const [crew, setCrew] = useState<CrewView[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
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
          (list) => on && setCrew(list),
          () => on && setCrew((x) => x ?? []),
        ),
      crew === null ? 0 : 400,
    );
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [c, job, live, pulse]);
  const working = live || (crew ?? []).some((r) => r.status === "running");
  useEffect(() => {
    if (!working) return;
    let on = true;
    const id = setInterval(
      () =>
        c.api.robots(job).then(
          (list) => on && setCrew(list),
          () => undefined,
        ),
      CREW_POLL_MS,
    );
    return () => {
      on = false;
      clearInterval(id);
    };
  }, [c, job, working]);
  if (!crew?.length) return null;
  const done = crew.filter((r) => r.status !== "running").length;
  const shown = crew.find((r) => r.job_id === open) ?? null;
  return (
    <div data-crew className="w-full max-w-md overflow-hidden rounded-2xl bg-background/30 ring-1 ring-inset ring-border/60">
      <div className="flex items-center gap-2.5 border-b border-border/50 px-3.5 py-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-pink/10 text-brand-pink ring-1 ring-inset ring-brand-pink/25">
          <Users className="size-3.5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 text-[12.5px] font-medium text-foreground/90">
          {tr("crewTitle")} <span className="font-normal text-muted-foreground">· {crew.length === 1 ? tr("crewOne") : tr("crewCount", { n: crew.length })}</span>
        </span>
        <span data-crew-summary className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">
          {tr("crewSummary", { done, n: crew.length })}
        </span>
      </div>
      <ul className="divide-y divide-border/40">
        {crew.map((r, i) => {
          const name = robotName(r, i, tr);
          return (
            <li key={r.job_id}>
              <Button
                variant="ghost"
                data-robot={r.status}
                onClick={() => setOpen(r.job_id)}
                aria-label={tr("crewOpen", { title: name })}
                className="group flex h-auto min-h-11 w-full justify-start gap-2.5 rounded-none px-3.5 py-2 text-left font-normal whitespace-normal hover:bg-accent/30 focus-visible:ring-inset max-md:h-auto"
              >
                <StatusIcon status={r.status} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] leading-5 [overflow-wrap:anywhere] text-foreground/90">{name}</span>
                  <span className={cn("block text-[11px]", r.status === "error" ? "text-destructive" : "text-muted-foreground")}>{tr(STATUS[r.status] ?? "crewStopped")}</span>
                </span>
                <Elapsed from={r.started_at} to={r.ended_at} />
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
              </Button>
            </li>
          );
        })}
      </ul>
      {shown && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent className="max-w-[760px]">
            <div data-robot-dialog className="flex max-h-[86vh] min-h-0 flex-col">
              <div className="flex items-center gap-3 border-b border-border/70 py-4 pr-16 pl-6">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-pink/10 text-brand-pink ring-1 ring-inset ring-brand-pink/25">
                  <Users className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <DialogTitle className="text-[15px] leading-6 [overflow-wrap:anywhere]">{robotName(shown, crew.indexOf(shown), tr)}</DialogTitle>
                  <DialogDescription className="flex items-center gap-1.5 text-[12px]">
                    <StatusIcon status={shown.status} /> {tr(STATUS[shown.status] ?? "crewStopped")}
                  </DialogDescription>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">
                <RobotSteps robot={shown} name={robotName(shown, crew.indexOf(shown), tr)} />
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
