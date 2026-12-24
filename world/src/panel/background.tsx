import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertCircle, Check, ChevronDown, ChevronRight, CircleStop, Loader2, MessageSquareText, Send, SquareTerminal, Users, Wrench } from "lucide-react";

import { took } from "../life/format";
import { humanTool } from "../presence/human";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { InlineError } from "../ui/inline-error";
import { Input } from "../ui/input";
import { Markdown } from "../ui/chat/markdown";
import { IconButton } from "../ui/chat/controls";
import { cn } from "../ui/utils";
import { ConfirmStop, type Pending } from "./confirm-stop";
import { changed, controls, onChange, type Background, type Helper, type HelperBlock, type HelperStatus, type HelperTranscript, type Job } from "./controls-api";
import { useControlWords, type ControlWords } from "./controls-words";
import { useController, usePanel } from "./hooks";
import { problemOf, sayProblem } from "./library-api";

export const RECENT_MS = 10 * 60_000;
export const QUIET_WAIT_MS = 2_000;
export const OUTPUT_KEEP = 200_000;
export const OUTPUT_POLL_MS = 900;
export const OUTPUT_RETRY_MS = 2_000;
export const TRANSCRIPT_SETTLE_MS = 500;

const EMPTY: Background = { helpers: [], jobs: [] };

export function firstLine(command: string): string {
  return command.split("\n")[0] ?? command;
}

function useNow(active: boolean): number {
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

export function helperLine(h: Helper, now: number, w: ControlWords, lang: "tr" | "en"): string {
  const live = h.status === "running";
  return [w.helper.status[h.status] ?? h.status, h.steps > 0 ? w.helper.steps(h.steps) : null, live && h.tool ? humanTool(h.tool, lang) : null, took(h.started_at, h.finished_at ?? now, lang)].filter(Boolean).join(" · ");
}

export function jobLine(job: Job, now: number, w: ControlWords, lang: "tr" | "en"): string {
  const status = job.status === "running" ? w.activity.jobRunning : job.status === "stopped" ? w.activity.jobStopped : w.activity.jobExited(job.exit_code ?? 0);
  return `${status} · ${took(job.started_at, job.finished_at ?? now, lang)}`;
}

export function HelperStatusIcon({ status, className }: { status: HelperStatus; className?: string }) {
  if (status === "running") return <Loader2 className={cn("size-3.5 shrink-0 animate-spin text-brand-cyan", className)} aria-hidden="true" />;
  if (status === "done") return <Check className={cn("size-3.5 shrink-0 text-success", className)} aria-hidden="true" />;
  if (status === "stopped") return <CircleStop className={cn("size-3.5 shrink-0 text-muted-foreground", className)} aria-hidden="true" />;
  return <AlertCircle className={cn("size-3.5 shrink-0 text-destructive", className)} aria-hidden="true" />;
}

export function useBackground(): { data: Background; loaded: boolean; failed: boolean; reload: () => void } {
  const [data, setData] = useState<Background>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const pulse = usePanel((p) => {
    let n = 0;
    for (const list of p.state.steps.values()) n += list.length * 3 + list.filter((x) => x.status !== "running").length;
    return n;
  });
  const live = useRef(true);
  const reload = useCallback(() => {
    controls.background().then(
      (next) => {
        if (!live.current) return;
        setData(next);
        setLoaded(true);
        setFailed(false);
      },
      () => live.current && setFailed(true),
    );
  }, []);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    reload();
  }, [reload, pulse]);
  useEffect(() => onChange("background", reload), [reload]);
  useEffect(() => {
    if (!loaded) return;
    const stop = new AbortController();
    let cursor: string | null = null;
    let on = true;
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      while (on) {
        const asked = Date.now();
        try {
          const got = await controls.wait(cursor, stop.signal);
          if (!on) return;
          const moved = cursor !== null && got.cursor !== cursor;
          cursor = got.cursor;
          if (got.changed) reload();
          if (got.tasks) changed("tasks");
          if (!moved && !got.changed && !got.tasks && Date.now() - asked < QUIET_WAIT_MS) await pause(QUIET_WAIT_MS);
        } catch {
          return;
        }
      }
    })();
    return () => {
      on = false;
      stop.abort();
    };
  }, [loaded, reload]);
  return { data, loaded, failed, reload };
}

export function JobDialog({ job, onClose }: { job: Job | null; onClose: () => void }) {
  const w = useControlWords();
  const lang = usePanel((p) => p.ui.lang);
  const [output, setOutput] = useState("");
  const [current, setCurrent] = useState<Job | null>(job);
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const read = await controls.output(id, offset.current).catch(() => null);
      if (cancelled) return;
      if (!read) {
        timer = setTimeout(() => void tick(), OUTPUT_RETRY_MS);
        return;
      }
      if (read.output) setOutput((text) => (text + read.output).slice(-OUTPUT_KEEP));
      offset.current = read.offset;
      setCurrent(read.job);
      if (read.more) timer = setTimeout(() => void tick(), 0);
      else if (read.job.status === "running") timer = setTimeout(() => void tick(), OUTPUT_POLL_MS);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id]);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [output]);
  const now = useNow(current?.status === "running");
  const name = current ? firstLine(current.command) : "";
  return (
    <Dialog open={job !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[760px]">
        <div data-job-dialog className="flex h-[min(600px,calc(100vh-6rem))] flex-col">
          <div className="flex shrink-0 items-start gap-3 border-b border-border/70 py-4 pr-14 pl-6">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-brand-cyan/10 text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
              <SquareTerminal className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="font-mono text-[14px] leading-6 [overflow-wrap:anywhere]">{name}</DialogTitle>
              <DialogDescription data-job-line className="mt-0.5 text-[12px] tabular-nums [overflow-wrap:anywhere]">
                {current ? `${jobLine(current, now, w, lang)} · ${current.cwd}` : ""}
              </DialogDescription>
            </div>
            {current?.status === "running" && (
              <Button data-job-stop size="sm" variant="outline" onClick={() => setPending({ kind: "job", name, run: () => controls.stopJob(current.id).then(() => changed("background")) })}>
                <CircleStop /> {w.activity.stop}
              </Button>
            )}
          </div>
          <pre ref={box} data-job-output aria-label={w.activity.output} className="min-h-0 flex-1 overflow-auto bg-background/60 px-6 py-4 font-mono text-[12px] leading-5 whitespace-pre-wrap text-foreground/85 scrollbar-thin [overflow-wrap:anywhere]">
            {output || <span className="text-muted-foreground">{current?.status === "running" ? w.activity.noOutputYet : w.activity.noOutput}</span>}
          </pre>
        </div>
        <ConfirmStop pending={pending} onClose={() => setPending(null)} />
      </DialogContent>
    </Dialog>
  );
}

function Step({ block, w, lang }: { block: HelperBlock; w: ControlWords; lang: "tr" | "en" }) {
  if (block.kind === "text") return <Markdown text={block.text ?? ""} className="text-[13.5px] leading-[1.65]" />;
  if (block.kind === "steer")
    return (
      <div data-helper-note className="ml-auto max-w-[85%] rounded-xl bg-brand-violet/10 px-3 py-2 text-[13px] leading-5 text-foreground ring-1 ring-inset ring-brand-violet/30">
        <span className="mb-0.5 block text-[11px] font-medium text-brand-lavender">{block.from === "clone" ? w.helper.agentNote : w.helper.yourNote}</span>
        <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{block.text}</span>
      </div>
    );
  return (
    <div data-helper-step className="flex items-start gap-2 rounded-lg bg-background/40 px-2.5 py-1.5 ring-1 ring-inset ring-border/50">
      <span className="mt-0.5">
        {block.status === "running" ? <Loader2 className="size-3.5 animate-spin text-brand-cyan" aria-hidden="true" /> : block.status === "error" ? <AlertCircle className="size-3.5 text-destructive" aria-hidden="true" /> : <Wrench className="size-3.5 text-muted-foreground" aria-hidden="true" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] font-medium text-foreground/90">{humanTool(block.name ?? "", lang)}</span>
        {block.summary && <span className="block font-mono text-[11.5px] [overflow-wrap:anywhere] text-muted-foreground">{block.summary}</span>}
      </span>
    </div>
  );
}

export function HelperNote({ run, index, running, onSent }: { run: string; index: number; running: boolean; onSent?: () => void }) {
  const w = useControlWords();
  const lang = usePanel((p) => p.ui.lang);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = (e: FormEvent) => {
    e.preventDefault();
    const text = note.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    controls.note(run, index, text).then(
      () => {
        setBusy(false);
        setNote("");
        changed("background");
        onSent?.();
      },
      (err) => {
        setBusy(false);
        setError(sayProblem(problemOf(err), lang));
      },
    );
  };
  return (
    <div className="shrink-0 border-t border-border/70 px-6 py-3">
      <form data-helper-form onSubmit={send} className="flex items-center gap-2">
        <MessageSquareText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={running ? w.helper.notePlaceholder : w.helper.resumePlaceholder} aria-label={w.helper.note} disabled={busy} className="h-9 min-w-0 flex-1 text-[13px]" />
        <Button data-helper-send size="sm" type="submit" disabled={!note.trim() || busy}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />} {w.helper.sendNote}
        </Button>
      </form>
      <InlineError message={error} className="mt-1.5 pl-6" />
    </div>
  );
}

export function HelperDialog({ target, onClose }: { target: { run: string; index: number } | null; onClose: () => void }) {
  const w = useControlWords();
  const lang = usePanel((p) => p.ui.lang);
  const [data, setData] = useState<HelperTranscript | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Pending | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const run = target?.run ?? null;
  const index = target?.index ?? null;
  const load = useCallback(() => {
    if (run === null || index === null) return;
    controls.transcript(run, index).then(
      (next) => {
        setData(next);
        setError(null);
      },
      (err) => setError(sayProblem(problemOf(err), lang)),
    );
  }, [run, index, lang]);
  useEffect(() => {
    setData(null);
    setError(null);
    load();
  }, [load]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = onChange("background", () => {
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        load();
      }, TRANSCRIPT_SETTLE_MS);
    });
    return () => {
      off();
      if (timer !== null) clearTimeout(timer);
    };
  }, [load]);
  useEffect(() => {
    bottom.current?.scrollIntoView?.({ block: "end" });
  }, [data?.blocks.length]);
  const helper = data?.helper;
  const running = helper?.status === "running";
  const now = useNow(Boolean(running));
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[720px]">
        <div data-helper-dialog className="flex h-[min(640px,calc(100vh-6rem))] flex-col">
          <div className="flex shrink-0 items-start gap-3 border-b border-border/70 py-4 pr-14 pl-6">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-brand-pink/10 text-brand-pink ring-1 ring-inset ring-brand-pink/25">
              <Users className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="leading-6 [overflow-wrap:anywhere]">{helper?.title || w.helper.helper}</DialogTitle>
              <DialogDescription data-helper-line className="mt-0.5 flex items-center gap-1.5 text-[12px] tabular-nums">
                {helper && <HelperStatusIcon status={helper.status} />} {helper ? helperLine(helper, now, w, lang) : error ? "" : w.helper.loading}
              </DialogDescription>
            </div>
            {running && run !== null && index !== null && (
              <Button data-helper-stop size="sm" variant="outline" onClick={() => setConfirming({ kind: "helper", name: helper?.title || w.helper.helper, run: () => controls.stopHelper(run, index).then(() => changed("background")) })}>
                <CircleStop /> {w.helper.stop}
              </Button>
            )}
          </div>
          <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-6 py-4 scrollbar-thin">
            {helper && (
              <details data-helper-brief className="group rounded-lg bg-background/30 ring-1 ring-inset ring-border/50">
                <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-[12px] font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <ChevronRight className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" /> {w.helper.brief}
                </summary>
                <p className="border-t border-border/50 px-3 py-2.5 text-[12.5px] leading-5 whitespace-pre-wrap text-foreground/80 [overflow-wrap:anywhere]">{helper.prompt}</p>
              </details>
            )}
            <InlineError message={error} onRetry={load} />
            {data?.blocks.map((block, i) => <Step key={i} block={block} w={w} lang={lang} />)}
            {helper && helper.status !== "running" && helper.report && (
              <div data-helper-report className={cn("rounded-xl px-3.5 py-3 ring-1 ring-inset", helper.status === "done" ? "bg-success/[0.05] ring-success/25" : "bg-destructive/[0.05] ring-destructive/25")}>
                <p className="mb-1.5 text-[11.5px] font-medium text-muted-foreground">{w.helper.report}</p>
                <Markdown text={helper.report} className="text-[13.5px] leading-[1.65]" />
              </div>
            )}
            {running && (data?.blocks.length ?? 0) === 0 && (
              <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {w.helper.starting}
              </p>
            )}
            <div ref={bottom} />
          </div>
          {helper && run !== null && index !== null && <HelperNote run={run} index={index} running={Boolean(running)} onSent={load} />}
        </div>
        <ConfirmStop pending={confirming} onClose={() => setConfirming(null)} />
      </DialogContent>
    </Dialog>
  );
}

export function RobotControls({ run, index, running, title }: { run: string; index: number; running: boolean; title: string }) {
  const w = useControlWords();
  const [confirming, setConfirming] = useState<Pending | null>(null);
  return (
    <>
      {running && (
        <div className="flex shrink-0 justify-end border-t border-border/70 px-6 pt-3">
          <Button data-robot-stop size="sm" variant="outline" onClick={() => setConfirming({ kind: "helper", name: title, run: () => controls.stopHelper(run, index).then(() => changed("background")) })}>
            <CircleStop /> {w.helper.stop}
          </Button>
        </div>
      )}
      <HelperNote run={run} index={index} running={running} />
      <ConfirmStop pending={confirming} onClose={() => setConfirming(null)} />
    </>
  );
}

export function BackgroundPanel() {
  const w = useControlWords();
  const lang = usePanel((p) => p.ui.lang);
  const { data, loaded } = useBackground();
  const running = data.helpers.some((h) => h.status === "running") || data.jobs.some((j) => j.status === "running");
  const now = useNow(running);
  const helpers = useMemo(() => data.helpers.filter((h) => h.status === "running" || (h.finished_at ?? 0) > now - RECENT_MS).sort((a, b) => a.started_at - b.started_at || a.index - b.index), [data.helpers, now]);
  const jobs = useMemo(() => data.jobs.filter((j) => j.status === "running" || (j.finished_at ?? 0) > now - RECENT_MS), [data.jobs, now]);
  const working = helpers.filter((h) => h.status === "running").length + jobs.filter((j) => j.status === "running").length;
  const [open, setOpen] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [helper, setHelper] = useState<{ run: string; index: number } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const seen = useRef("");
  const signature = String(working);
  useEffect(() => {
    if (!loaded) return;
    if (seen.current && seen.current !== signature && working > 0) setOpen(true);
    seen.current = signature;
  }, [signature, working, loaded]);
  if (helpers.length === 0 && jobs.length === 0) return null;
  return (
    <div data-background className="overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
      <Button
        variant="ghost"
        data-background-toggle
        aria-expanded={open}
        aria-label={w.activity.toggle}
        onClick={() => setOpen((o) => !o)}
        className="flex h-auto w-full justify-start gap-2.5 rounded-none px-3.5 py-2 text-left font-normal hover:bg-accent/30 focus-visible:ring-inset max-md:h-auto"
      >
        {working > 0 ? (
          <span data-background-working className="flex items-center gap-1.5 text-[12.5px] font-medium text-brand-cyan tabular-nums">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {w.activity.working(working)}
          </span>
        ) : (
          <span className="text-[12.5px] text-muted-foreground">{w.activity.finished}</span>
        )}
        <ChevronDown className={cn("ml-auto size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </Button>
      {open && (
        <div data-background-list className="max-h-[min(260px,30vh)] overflow-y-auto border-t border-border/50 px-2 py-2.5 scrollbar-thin">
          <h3 className="px-2 pb-1 text-[11.5px] font-medium tracking-wide text-muted-foreground uppercase">{w.activity.backgroundTitle}</h3>
          <ul className="space-y-0.5">
            {helpers.map((h) => (
              <li key={`${h.run_id}:${h.index}`} data-background-helper={h.status} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-accent/30">
                <Users className="size-4 shrink-0 text-brand-pink" aria-hidden="true" />
                <Button variant="ghost" data-open-helper onClick={() => setHelper({ run: h.run_id, index: h.index })} aria-label={w.activity.openHelper(h.title || w.helper.helper)} className="h-auto min-w-0 flex-1 flex-col items-start gap-0 rounded-md px-1 py-0.5 text-left font-normal whitespace-normal hover:bg-transparent max-md:h-auto">
                  <span className="block text-[13px] [overflow-wrap:anywhere] text-foreground/90">{h.title || w.helper.helper}</span>
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                    <HelperStatusIcon status={h.status} className="size-3" /> {helperLine(h, now, w, lang)}
                  </span>
                </Button>
                {h.status === "running" && (
                  <IconButton label={w.activity.stopNamed(h.title || w.helper.helper)} onClick={() => setPending({ kind: "helper", name: h.title || w.helper.helper, run: () => controls.stopHelper(h.run_id, h.index).then(() => changed("background")) })} className="size-7 shrink-0">
                    <CircleStop className="size-3.5" aria-hidden="true" />
                  </IconButton>
                )}
              </li>
            ))}
            {jobs.map((j) => {
              const name = firstLine(j.command);
              return (
                <li key={j.id} data-background-job={j.status} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-accent/30">
                  <SquareTerminal className="size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
                  <Button variant="ghost" data-open-job onClick={() => setJob(j)} aria-label={w.activity.openJob(name)} className="h-auto min-w-0 flex-1 flex-col items-start gap-0 rounded-md px-1 py-0.5 text-left font-normal whitespace-normal hover:bg-transparent max-md:h-auto">
                    <span className="block font-mono text-[12.5px] [overflow-wrap:anywhere] text-foreground/90">{name}</span>
                    <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                      {j.status === "running" ? <Loader2 className="size-3 animate-spin text-brand-cyan" aria-hidden="true" /> : j.status === "exited" && j.exit_code === 0 ? <Check className="size-3 text-success" aria-hidden="true" /> : <CircleStop className="size-3" aria-hidden="true" />} {jobLine(j, now, w, lang)}
                    </span>
                  </Button>
                  {j.status === "running" && (
                    <IconButton label={w.activity.stopNamed(name)} onClick={() => setPending({ kind: "job", name, run: () => controls.stopJob(j.id).then(() => changed("background")) })} className="size-7 shrink-0">
                      <CircleStop className="size-3.5" aria-hidden="true" />
                    </IconButton>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <JobDialog job={job} onClose={() => setJob(null)} />
      <HelperDialog target={helper} onClose={() => setHelper(null)} />
      <ConfirmStop pending={pending} onClose={() => setPending(null)} />
    </div>
  );
}
