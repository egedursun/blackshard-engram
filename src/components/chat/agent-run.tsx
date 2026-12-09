import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, Check, ChevronRight, CircleStop, Loader2, MessageSquareText, Send, Users, Wrench } from "lucide-react";

import { t } from "@/i18n";
import { api, type ChatToolBlock, type HelperBlock, type HelperTranscript, type HelperView } from "@/lib/api";
import { formatTotalDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Markdown } from "@/components/chat/markdown";
import { parseJson } from "@/components/chat/trace/tool-results";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ConfirmStop, type Pending } from "@/components/chat/confirm-stop";
import { InlineError } from "@/components/ui/inline-error";
import { useAction } from "@/lib/use-action";

export function helperKey(h: { runId: string; index: number }): string {
  return `${h.runId}:${h.index}`;
}

export function HelperStatusIcon({ status, className }: { status: HelperView["status"]; className?: string }) {
  if (status === "running") return <Loader2 className={cn("size-3.5 shrink-0 animate-spin text-brand-cyan", className)} />;
  if (status === "done") return <Check className={cn("size-3.5 shrink-0 text-success", className)} />;
  if (status === "stopped") return <CircleStop className={cn("size-3.5 shrink-0 text-muted-foreground", className)} />;
  return <AlertCircle className={cn("size-3.5 shrink-0 text-destructive", className)} />;
}

export function toolLabel(name: string | null): string | null {
  return name ? ((t.chat.toolTitles as Record<string, string>)[name] ?? name) : null;
}

export function helperLine(h: HelperView, now: number): string {
  const L = t.chat.agentsRun;
  const live = h.status === "running";
  const elapsed = formatTotalDuration((h.finishedAt ?? now) - h.startedAt);
  return [L.status[h.status], h.steps > 0 ? L.steps(h.steps) : null, live ? toolLabel(h.tool) : null, elapsed].filter(Boolean).join(" · ");
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

function inputSummary(input: unknown): string | null {
  if (!input || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  for (const key of ["query", "command", "path", "url", "title", "name", "id", "action"]) {
    const v = o[key];
    if (typeof v === "string" && v.trim()) return v.trim().split("\n")[0];
  }
  return null;
}

function Step({ block }: { block: HelperBlock }) {
  const L = t.chat.agentsRun;
  if (block.type === "text") return <Markdown text={block.text ?? ""} className="text-[13.5px] leading-[1.65]" />;
  if (block.type === "steer")
    return (
      <div className="ml-auto max-w-[85%] rounded-xl bg-brand-violet/10 px-3 py-2 text-[13px] leading-5 text-foreground ring-1 ring-inset ring-brand-violet/30">
        <span className="mb-0.5 block text-[11px] font-medium text-brand-lavender">{block.from === "clone" ? L.cloneNote : L.yourNote}</span>
        <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{block.text}</span>
      </div>
    );
  const summary = inputSummary(block.input);
  return (
    <div className="flex items-start gap-2 rounded-lg bg-background/40 px-2.5 py-1.5 ring-1 ring-inset ring-border/50">
      <span className="mt-0.5">{block.status === "running" ? <Loader2 className="size-3.5 animate-spin text-brand-cyan" /> : block.status === "error" ? <AlertCircle className="size-3.5 text-destructive" /> : <Wrench className="size-3.5 text-muted-foreground" />}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] font-medium text-foreground/90">{toolLabel(block.name ?? null)}</span>
        {summary && <span className="block truncate font-mono text-[11.5px] text-muted-foreground" title={summary}>{summary}</span>}
      </span>
    </div>
  );
}

export function HelperDialog({ target, onClose }: { target: { runId: string; index: number } | null; onClose: () => void }) {
  const L = t.chat.agentsRun;
  const [data, setData] = useState<HelperTranscript | null>(null);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState<Pending | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const pending = useRef<number | null>(null);
  const loading = useAction();
  const sender = useAction();
  const sending = sender.busy;
  const { run: runLoad, clear: clearLoad } = loading;
  const { clear: clearSend } = sender;

  const load = useCallback(() => {
    if (!target) return;
    void runLoad(() => api.helperTranscript(target.runId, target.index).then(setData));
  }, [target, runLoad]);

  useEffect(() => {
    setData(null);
    setNote("");
    clearLoad();
    clearSend();
    if (!target) return;
    load();
    let cancelled = false;
    let off: (() => void) | undefined;
    api
      .onAgentProgress((p) => {
        if (p.runId !== target.runId || p.index !== target.index || pending.current !== null) return;
        pending.current = window.setTimeout(() => {
          pending.current = null;
          load();
        }, 500);
      })
      .then((fn) => (cancelled ? fn() : (off = fn)))
      .catch(() => undefined);
    return () => {
      cancelled = true;
      off?.();
      if (pending.current !== null) window.clearTimeout(pending.current);
      pending.current = null;
    };
  }, [target, load, clearLoad, clearSend]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [data?.blocks.length]);

  const helper = data?.helper;
  const running = helper?.status === "running";
  const now = useNow(Boolean(running));

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!target || !note.trim() || sending) return;
    let delivered = false;
    await sender.run(async () => {
      delivered = await api.helperMessage(target.runId, target.index, note.trim());
    });
    if (delivered) {
      setNote("");
      load();
    }
  };

  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[720px]">
        <div className="flex h-[min(640px,calc(100vh-6rem))] flex-col">
          <div className="flex shrink-0 items-start gap-3 border-b border-border/70 px-6 py-4 pr-14">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-brand-pink/10 text-brand-pink ring-1 ring-inset ring-brand-pink/25">
              <Users className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate">{helper?.title ?? L.helper}</DialogTitle>
              <DialogDescription className="mt-0.5 flex items-center gap-1.5 text-[12px] tabular-nums">
                {helper && <HelperStatusIcon status={helper.status} />} {helper ? helperLine(helper, now) : loading.error ? "" : L.loading}
              </DialogDescription>
            </div>
            {running && target && (
              <Button size="sm" variant="outline" onClick={() => setConfirming({ kind: "helper", name: helper?.title ?? L.helper, run: () => api.helperStop(target.runId, target.index) })}>
                <CircleStop /> {L.stop}
              </Button>
            )}
          </div>
          <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-6 py-4 scrollbar-thin">
            {helper && (
              <details className="group rounded-lg bg-background/30 ring-1 ring-inset ring-border/50">
                <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-[12px] font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" /> {L.brief}
                </summary>
                <p className="border-t border-border/50 px-3 py-2.5 text-[12.5px] leading-5 whitespace-pre-wrap text-foreground/80 [overflow-wrap:anywhere]">{helper.prompt}</p>
              </details>
            )}
            <InlineError message={loading.error} onRetry={load} />
            {data?.blocks.map((block, i) => <Step key={i} block={block} />)}
            {helper && helper.status !== "running" && helper.report && (
              <div className={cn("rounded-xl px-3.5 py-3 ring-1 ring-inset", helper.status === "done" ? "bg-success/[0.05] ring-success/25" : "bg-destructive/[0.05] ring-destructive/25")}>
                <p className="mb-1.5 text-[11.5px] font-medium text-muted-foreground">{L.report}</p>
                <Markdown text={helper.report} className="text-[13.5px] leading-[1.65]" />
              </div>
            )}
            {running && (data?.blocks.length ?? 0) === 0 && (
              <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> {L.starting}
              </p>
            )}
            <div ref={bottom} />
          </div>
          {helper && (
            <div className="shrink-0 border-t border-border/70 px-6 py-3">
            <form onSubmit={(e) => void send(e)} className="flex items-center gap-2">
              <MessageSquareText className="size-4 shrink-0 text-muted-foreground" />
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={running ? L.notePlaceholder : L.resumePlaceholder}
                aria-label={L.note}
                disabled={sending}
                className="h-9 min-w-0 flex-1 rounded-lg bg-background/70 px-3 text-[13px] text-foreground ring-1 ring-inset ring-border/60 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button size="sm" type="submit" disabled={!note.trim() || sending}>
                {sending ? <Loader2 className="animate-spin" /> : <Send />} {L.sendNote}
              </Button>
            </form>
            <InlineError message={sender.error} className="mt-1.5 pl-6" />
            </div>
          )}
        </div>
        <ConfirmStop pending={confirming} onClose={() => setConfirming(null)} />
      </DialogContent>
    </Dialog>
  );
}

type Row = { key: string; runId: string | null; index: number; title: string; status: HelperView["status"]; view: HelperView | null; report: string | null };

function rowsOf(block: ChatToolBlock, helpers: HelperView[]): Row[] {
  const parsed = parseJson(block.result) as { run_id?: unknown; reports?: unknown } | null;
  const runId = typeof parsed?.run_id === "string" ? parsed.run_id : null;
  const tasks = ((block.input as { tasks?: unknown } | null)?.tasks as { title?: unknown }[] | undefined) ?? [];
  const titles = tasks.map((task) => (typeof task.title === "string" ? task.title : ""));
  const ofRun = runId
    ? helpers.filter((h) => h.runId === runId)
    : block.status === "running"
      ? (() => {
          const latest = helpers.filter((h) => titles.includes(h.title)).sort((a, b) => b.startedAt - a.startedAt)[0];
          return latest ? helpers.filter((h) => h.runId === latest.runId) : [];
        })()
      : [];
  if (ofRun.length > 0) {
    return [...ofRun].sort((a, b) => a.index - b.index).map((h) => ({ key: helperKey(h), runId: h.runId, index: h.index, title: h.title, status: h.status, view: h, report: h.report }));
  }
  if (block.status === "running") return titles.map((title, index) => ({ key: `t${index}`, runId: null, index, title, status: "running", view: null, report: null }));
  const reports = ((parsed?.reports as { index?: unknown; title?: unknown; ok?: unknown; status?: unknown; report?: unknown }[] | undefined) ?? []);
  return reports.map((r, i) => ({
    key: `r${i}`,
    runId,
    index: typeof r.index === "number" ? r.index : i,
    title: String(r.title ?? ""),
    status: r.status === "stopped" ? "stopped" : r.ok ? "done" : r.status === "running" ? "running" : "error",
    view: null,
    report: typeof r.report === "string" ? r.report : null,
  }));
}

function AgentRow({ row, now, onOpen }: { row: Row; now: number; onOpen: (target: { runId: string; index: number }) => void }) {
  const L = t.chat.agentsRun;
  const [open, setOpen] = useState(false);
  const live = row.runId !== null && row.view !== null;
  const inline = !live && row.status !== "running" && Boolean(row.report);
  return (
    <li className="rounded-lg bg-background/40 ring-1 ring-inset ring-border/50">
      <button
        type="button"
        disabled={!live && !inline}
        aria-expanded={inline ? open : undefined}
        onClick={() => (live && row.runId ? onOpen({ runId: row.runId, index: row.index }) : inline && setOpen((o) => !o))}
        className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", live || inline ? "cursor-pointer hover:bg-accent/40" : "cursor-default")}
      >
        <HelperStatusIcon status={row.status} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-medium text-foreground/90">{row.title}</span>
          <span className="block truncate text-[11px] text-muted-foreground tabular-nums">{row.view ? helperLine(row.view, now) : L.status[row.status]}</span>
        </span>
        {live && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
        {inline && <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />}
      </button>
      {inline && open && row.report && (
        <div className="border-t border-border/50 px-3 py-2.5">
          <Markdown text={row.report} className="text-[13px] leading-[1.65]" />
        </div>
      )}
    </li>
  );
}

export function AgentRunCard({ block, helpers, onOpen }: { block: ChatToolBlock; helpers: HelperView[]; onOpen: (target: { runId: string; index: number }) => void }) {
  const L = t.chat.agentsRun;
  const list = rowsOf(block, helpers);
  const running = list.some((r) => r.status === "running");
  const now = useNow(running);
  if (list.length === 0) return null;
  const finished = list.filter((r) => r.status !== "running").length;
  const background = (parseJson(block.result) as { background?: unknown } | null)?.background === true;
  return (
    <div className="max-w-xl rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <span className="grid size-6 place-items-center rounded-md bg-brand-pink/10 text-brand-pink ring-1 ring-inset ring-brand-pink/25">
          <Users className="size-3.5" />
        </span>
        <p className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-foreground/85">{running ? L.title(list.length) : L.done(finished)}</p>
        {background && running && <span className="shrink-0 rounded-full bg-muted px-2 py-px text-[10.5px] font-medium text-muted-foreground ring-1 ring-inset ring-border">{L.inBackground}</span>}
      </div>
      <ul className="space-y-1.5 p-2.5">
        {list.map((row) => (
          <AgentRow key={row.key} row={row} now={now} onOpen={onOpen} />
        ))}
      </ul>
    </div>
  );
}
