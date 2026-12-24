import { memo, useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, ChevronRight, CircleStop, Loader2, Users } from "lucide-react";

import type { ActivityRecord, CrewView } from "../protocol";
import { tookShown } from "../life/format";
import { LoadNotice } from "../ui/load-error";
import { allSteps } from "./steps";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Markdown } from "../ui/chat/markdown";
import { Trace, type TraceStep } from "../ui/chat/trace";
import { cn } from "../ui/utils";
import { humanTool } from "../presence/human";
import { useController, usePanel, useTr } from "./hooks";
import { HelperNote, RobotStop } from "./background";
import { onChange } from "./controls-api";
import type { Key, Lang } from "./strings";

const CREW_POLL_MS = 2_500;

type Tr = (k: Key, v?: Record<string, string | number>) => string;

export type RowStatus = "running" | "done" | "error" | "stopped";

export type CrewRow = { key: string; robot: CrewView | null; index: number; title: string; status: RowStatus; report: string | null };

const WORD: Record<RowStatus, Key> = { running: "crewRunning", done: "crewDone", error: "crewFailed", stopped: "crewStopped" };

export function rowStatus(status: string): RowStatus {
  if (status === "running" || status === "done" || status === "error") return status;
  if (status === "stopped" || status === "cancelled" || status === "cut") return "stopped";
  return "error";
}

function parse(text: string | null): Record<string, unknown> {
  if (!text) return {};
  try {
    const v = JSON.parse(text.slice(Math.max(0, text.indexOf("{")))) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function runIdOf(record: ActivityRecord): string | null {
  const id = parse(record.result).run_id;
  return typeof id === "string" && id ? id : null;
}

function titlesOf(record: ActivityRecord): string[] {
  const tasks = parse(record.input).tasks;
  return Array.isArray(tasks) ? tasks.map((t) => (t && typeof t === "object" && typeof (t as { title?: unknown }).title === "string" ? ((t as { title: string }).title) : "")) : [];
}

export function robotName(title: string, index: number, tr: Tr): string {
  return title.trim() || tr("crewUnnamed", { n: index + 1 });
}

export function rowsOf(record: ActivityRecord, crew: readonly CrewView[]): CrewRow[] {
  const runId = runIdOf(record);
  const titles = titlesOf(record);
  let ofRun: CrewView[] = [];
  if (runId) ofRun = crew.filter((r) => r.run_id === runId);
  else if (record.status === "running") {
    const latest = crew.filter((r) => titles.includes(r.title)).sort((a, b) => b.started_at - a.started_at)[0];
    ofRun = latest ? crew.filter((r) => r.run_id === latest.run_id) : [];
  }
  if (ofRun.length) {
    return [...ofRun].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((r, i) => ({ key: r.job_id, robot: r, index: r.index ?? i, title: r.title, status: rowStatus(r.status), report: r.report }));
  }
  if (record.status === "running") return titles.map((title, index) => ({ key: `t${index}`, robot: null, index, title, status: "running", report: null }));
  const reports = parse(record.result).reports;
  if (!Array.isArray(reports)) return [];
  return reports.map((raw, i) => {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const status: RowStatus = r.status === "stopped" ? "stopped" : r.ok ? "done" : r.status === "running" ? "running" : "error";
    return { key: `r${i}`, robot: null, index: typeof r.index === "number" ? r.index : i, title: String(r.title ?? ""), status, report: typeof r.report === "string" ? r.report : null };
  });
}

export function RobotStatusIcon({ status, className }: { status: RowStatus; className?: string }) {
  if (status === "running") return <Loader2 className={cn("size-3.5 shrink-0 animate-spin text-brand-cyan", className)} aria-hidden="true" />;
  if (status === "done") return <Check className={cn("size-3.5 shrink-0 text-success", className)} aria-hidden="true" />;
  if (status === "stopped") return <CircleStop className={cn("size-3.5 shrink-0 text-muted-foreground", className)} aria-hidden="true" />;
  return <AlertCircle className={cn("size-3.5 shrink-0 text-destructive", className)} aria-hidden="true" />;
}

export function useNow(active: boolean): number {
  const c = useController();
  const [now, setNow] = useState(() => c.now());
  useEffect(() => {
    setNow(c.now());
    if (!active) return;
    const id = setInterval(() => setNow(c.now()), 1000);
    return () => clearInterval(id);
  }, [c, active]);
  return now;
}

export function robotLine(r: CrewView, now: number, tr: Tr, lang: Lang): string {
  const status = rowStatus(r.status);
  const live = status === "running";
  return [tr(WORD[status]), r.steps > 0 ? (r.steps === 1 ? tr("crewStepOne") : tr("crewStepMany", { n: r.steps })) : null, live && r.tool ? humanTool(r.tool, lang) : null, tookShown(r.started_at, r.ended_at ?? Math.max(now, r.started_at), lang)].filter(Boolean).join(" · ");
}

function Brief({ text }: { text: string }) {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  return (
    <div data-robot-brief className="rounded-lg bg-background/30 ring-1 ring-inset ring-border/50">
      <Button variant="ghost" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="h-auto w-full justify-start gap-1.5 rounded-lg px-3 py-2 text-[12px] font-medium text-muted-foreground hover:bg-accent/30 max-md:h-auto">
        <ChevronRight className={cn("size-3.5 transition-transform motion-reduce:transition-none", open && "rotate-90")} aria-hidden="true" /> {tr("crewBrief")}
      </Button>
      {open && <p className="border-t border-border/50 px-3 py-2.5 text-[12.5px] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere] text-foreground/80">{text}</p>}
    </div>
  );
}

function RobotSteps({ robot }: { robot: CrewView }) {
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
  const running = robot.status === "running";
  if (records === null)
    return (
      <p role="status" className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {tr("crewLoading")}
      </p>
    );
  if (failed && !steps.length) return <LoadNotice title={tr("crewStepsFailed")} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!steps.length)
    return running ? (
      <p role="status" className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {tr("crewStarting")}
      </p>
    ) : (
      <p className="text-[12.5px] text-muted-foreground">{tr("crewNoSteps")}</p>
    );
  return <Trace steps={steps} live={running} load={(id) => c.api.record(id).then((r) => ({ input: r.input, result: r.result }))} />;
}

export function RobotDialog({ robot, name, onClose }: { robot: CrewView; name: string; onClose: () => void }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const status = rowStatus(robot.status);
  const now = useNow(status === "running");
  const controls = robot.run_id !== null && robot.index !== null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[720px]">
        <div data-robot-dialog className="flex max-h-[min(640px,calc(100vh-6rem))] min-h-0 flex-col">
          <div className="flex shrink-0 items-start gap-3 border-b border-border/70 py-4 pr-14 pl-6">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-brand-pink/10 text-brand-pink ring-1 ring-inset ring-brand-pink/25">
              <Users className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-[15px] leading-6 [overflow-wrap:anywhere]">{name}</DialogTitle>
              <DialogDescription data-robot-line className="mt-0.5 flex items-center gap-1.5 text-[12px] tabular-nums">
                <RobotStatusIcon status={status} /> {robotLine(robot, now, tr, lang)}
              </DialogDescription>
            </div>
            {controls && status === "running" && <RobotStop run={robot.run_id!} index={robot.index!} title={name} />}
          </div>
          <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-6 py-4 scrollbar-thin">
            {robot.prompt && <Brief text={robot.prompt} />}
            <RobotSteps robot={robot} />
            {status !== "running" && robot.report && (
              <div data-robot-report={status} className={cn("rounded-xl px-3.5 py-3 ring-1 ring-inset", status === "done" ? "bg-success/[0.05] ring-success/25" : "bg-destructive/[0.05] ring-destructive/25")}>
                <p className="mb-1.5 text-[11.5px] font-medium text-muted-foreground">{tr("crewReportBox")}</p>
                <Markdown text={robot.report} className="text-[13.5px] leading-[1.65]" />
              </div>
            )}
            {status !== "running" && !robot.report && <p className="text-[12.5px] text-muted-foreground">{tr("crewNoReport")}</p>}
          </div>
          {controls && <HelperNote run={robot.run_id!} index={robot.index!} running={status === "running"} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AgentRow({ row, now, onOpen }: { row: CrewRow; now: number; onOpen: (r: CrewView) => void }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const [open, setOpen] = useState(false);
  const live = row.robot !== null;
  const inline = !live && row.status !== "running" && !!row.report;
  const name = robotName(row.title, row.index, tr);
  const line = row.robot ? robotLine(row.robot, now, tr, lang) : tr(WORD[row.status]);
  return (
    <li data-robot-row={row.status} className="rounded-lg bg-background/40 ring-1 ring-inset ring-border/50">
      <Button
        variant="ghost"
        data-robot={row.status}
        disabled={!live && !inline}
        aria-expanded={inline ? open : undefined}
        aria-label={live ? `${tr("crewOpen", { title: name })} · ${line}` : undefined}
        onClick={() => (row.robot ? onOpen(row.robot) : inline && setOpen((o) => !o))}
        className={cn("h-auto w-full justify-start gap-2.5 rounded-lg px-2.5 py-2 text-left font-normal whitespace-normal disabled:opacity-100 max-md:h-auto", live || inline ? "hover:bg-accent/40" : "")}
      >
        <RobotStatusIcon status={row.status} />
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground/90">{name}</span>
          <span data-robot-line className={cn("block text-[11px] tabular-nums", row.status === "error" ? "text-destructive" : "text-muted-foreground")}>{line}</span>
        </span>
        {live && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
        {inline && <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-90")} aria-hidden="true" />}
      </Button>
      {inline && open && row.report && (
        <div data-robot-inline-report className="border-t border-border/50 px-3 py-2.5">
          <Markdown text={row.report} className="text-[13px] leading-[1.65]" />
        </div>
      )}
    </li>
  );
}

export function AgentRunCard({ rows, background }: { rows: CrewRow[]; background: boolean }) {
  const tr = useTr();
  const [open, setOpen] = useState<CrewView | null>(null);
  const running = rows.some((r) => r.status === "running");
  const now = useNow(running);
  if (!rows.length) return null;
  const finished = rows.filter((r) => r.status !== "running").length;
  const title = running ? (rows.length === 1 ? tr("crewWorkingOne") : tr("crewWorkingMany", { n: rows.length })) : finished === 1 ? tr("crewFinishedOne") : tr("crewFinishedMany", { n: finished });
  const shown = open ? (rows.find((r) => r.robot?.job_id === open.job_id)?.robot ?? open) : null;
  return (
    <div data-crew data-agent-run className="w-full max-w-xl rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-brand-pink/10 text-brand-pink ring-1 ring-inset ring-brand-pink/25">
          <Users className="size-3.5" aria-hidden="true" />
        </span>
        <p data-crew-title className="min-w-0 flex-1 text-[12.5px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground/85">
          {title}
        </p>
        {background && running && (
          <span data-crew-background className="shrink-0 rounded-full bg-muted px-2 py-px text-[10.5px] font-medium text-muted-foreground ring-1 ring-inset ring-border">
            {tr("crewInBackground")}
          </span>
        )}
      </div>
      <ul className="space-y-1.5 p-2.5">
        {rows.map((row) => (
          <AgentRow key={row.key} row={row} now={now} onOpen={setOpen} />
        ))}
      </ul>
      {shown && <RobotDialog robot={shown} name={robotName(shown.title, shown.index ?? 0, tr)} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function useCrew(job: string, live: boolean): { crew: CrewView[] | null; failed: boolean; retry: () => void } {
  const c = useController();
  const [crew, setCrew] = useState<CrewView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const ids = useMemo(() => new Set((crew ?? []).map((r) => r.job_id)), [crew]);
  const working = live || !!crew?.some((r) => r.status === "running");
  const pulse = usePanel((p) => {
    let n = 0;
    for (const [id, list] of p.state.steps) if (ids.has(id) || id === job) n += list.length * 3 + list.filter((x) => x.status !== "running").length;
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
  useEffect(
    () =>
      onChange("background", () =>
        c.api.robots(job).then(
          (list) => setCrew(list),
          () => undefined,
        ),
      ),
    [c, job],
  );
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
  return { crew, failed, retry: () => setAttempt((n) => n + 1) };
}

export const AgentRuns = memo(function AgentRuns({ job, live, records }: { job: string; live: boolean; records: readonly ActivityRecord[] }) {
  const tr = useTr();
  const { crew, failed, retry } = useCrew(job, live);
  const cards = useMemo(() => {
    const list = crew ?? [];
    const claimed = new Set<string>();
    const out = records.map((record) => {
      const rows = rowsOf(record, list);
      for (const r of rows) if (r.robot) claimed.add(r.robot.job_id);
      const background = parse(record.result).background === true || parse(record.input).background === true || rows.some((r) => r.robot?.background);
      return { key: `a${record.id}`, rows, background };
    });
    const rest = list.filter((r) => !claimed.has(r.job_id));
    if (rest.length) out.push({ key: "rest", rows: rest.map((r, i) => ({ key: r.job_id, robot: r, index: r.index ?? i, title: r.title, status: rowStatus(r.status), report: r.report })), background: rest.some((r) => r.background) });
    return out.filter((card) => card.rows.length);
  }, [crew, records]);
  if (failed && !crew?.length)
    return (
      <div data-crew data-crew-failed className="w-full max-w-xl">
        <LoadNotice title={tr("crewLoadFailed")} onRetry={retry} />
      </div>
    );
  if (!cards.length) return null;
  return (
    <div data-agent-runs className="flex flex-col gap-2">
      {cards.map((card) => (
        <AgentRunCard key={card.key} rows={card.rows} background={card.background} />
      ))}
    </div>
  );
});
