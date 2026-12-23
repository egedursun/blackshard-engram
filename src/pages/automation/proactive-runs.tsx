import { useCallback, useEffect, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type ChatNoteBlock, type ChatToolBlock, type ProactiveCheck, type ProactiveRun } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ResearchTrace } from "@/components/chat/trace/research-trace";
import { ErrorNote } from "@/components/chat/shared";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ShowMore, useShowMore } from "@/components/ui/show-more";
import { Text } from "@/components/ui/typography";

const PAGE = 10;
export const PEOPLE_PAGE = 3;
const TONE = { running: "text-brand-cyan", spoke: "text-success", silent: "text-muted-foreground", error: "text-destructive", busy: "text-muted-foreground" } as const;
const NO_PHOTOS = new Map();

export function stepsOf(check: ProactiveCheck): (ChatToolBlock | ChatNoteBlock)[] {
  return check.blocks.flatMap((b): (ChatToolBlock | ChatNoteBlock)[] => {
    if (b.type === "tool") return [{ type: "tool", id: b.id ?? "", name: b.name ?? "", input: b.input ?? {}, status: b.status ?? "done", result: b.result }];
    return b.text?.trim() ? [{ type: "note", text: b.text }] : [];
  });
}

export function merge(list: ProactiveRun[], run: ProactiveRun): ProactiveRun[] {
  const at = list.findIndex((r) => r.id === run.id);
  if (at >= 0) return list.map((r, i) => (i === at ? run : r));
  return [run, ...list];
}

function Check({ check, live }: { check: ProactiveCheck; live: boolean }) {
  const L = t.automation.proactive;
  const steps = stepsOf(check);
  const who = check.person ?? L.you;
  const label = check.status === "spoke" ? L.runs.wrote : check.status === "silent" ? L.runs.silent : check.status === "error" ? L.runs.failed : check.status === "busy" ? L.runs.busy : L.runs.running;
  return (
    <li className="space-y-2 rounded-xl bg-muted/10 px-3.5 py-3 ring-1 ring-inset ring-border/50">
      <div className="flex min-w-0 items-center gap-2.5">
        <Avatar seed={check.person ?? "self"} name={check.person} className="size-6 rounded-full text-[11px]" />
        <p className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-foreground">{who}</p>
        <span className={cn("shrink-0 text-[12px] font-medium", TONE[check.status])}>{label}</span>
      </div>
      {steps.length > 0 && <ResearchTrace blocks={steps} photos={NO_PHOTOS} live={live && check.status === "running"} />}
      {check.text && <p className="rounded-lg bg-background/40 px-3 py-2 text-[13px] leading-5 text-foreground/90 ring-1 ring-inset ring-border/50 [overflow-wrap:anywhere]">{check.text}</p>}
      {check.reason && <p className="text-[12.5px] leading-5 text-muted-foreground italic [overflow-wrap:anywhere]">{check.reason}</p>}
      {check.error && <ErrorNote>{check.error}</ErrorNote>}
    </li>
  );
}

function Checks({ run }: { run: ProactiveRun }) {
  const L = t.automation.proactive;
  const paged = useShowMore(run.checks, PEOPLE_PAGE);
  if (run.checks.length === 0) return null;
  return (
    <>
      <ul className="space-y-2">
        {paged.visible.map((check, i) => (
          <Check key={`${run.id}-${i}`} check={check} live={run.status === "running"} />
        ))}
      </ul>
      <ShowMore paged={paged} more={L.showMore} less={L.showLess} />
    </>
  );
}

export function ProactiveRuns() {
  const L = t.automation.proactive;
  const [runs, setRuns] = useState<ProactiveRun[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback((offset: number) => {
    setLoading(true);
    api
      .proactiveRuns(offset, PAGE)
      .then((page) => {
        setRuns((old) => (offset === 0 ? page.items : [...(old ?? []), ...page.items.filter((r) => !(old ?? []).some((o) => o.id === r.id))]));
        setNext(page.nextOffset);
        setError(null);
      })
      .catch((err) => setError(toBackendError(err).message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load(0);
    let off: (() => void) | undefined;
    let cancelled = false;
    api
      .onProactiveRun((run) => setRuns((old) => merge(old ?? [], run)))
      .then((fn) => (cancelled ? fn() : (off = fn)))
      .catch(() => undefined);
    return () => {
      cancelled = true;
      off?.();
    };
  }, [load]);

  return (
    <section aria-label={L.runs.title} className="border-t border-border/50 pt-4 pb-5">
      <div className="mb-3">
        <Text variant="label">{L.runs.title}</Text>
        <Text variant="caption">{L.runs.hint}</Text>
      </div>
      {runs === null ? (
        error ? <ErrorNote>{error}</ErrorNote> : <div role="status" aria-label={L.runs.loading} className="flex justify-center py-3"><Loader2 className="size-4 animate-spin text-muted-foreground" /></div>
      ) : runs.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">{L.runs.empty}</p>
      ) : (
        <ol className="space-y-3">
          {runs.map((run) => (
            <li key={run.id} className="space-y-2">
              <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground tabular-nums">
                {run.status === "running" ? <Loader2 className="size-3.5 animate-spin text-brand-cyan" /> : <Sparkles className="size-3.5 text-brand-lavender" />}
                {formatDateTime(run.startedAt)}
                <span className={cn("font-medium", TONE[run.status])}>· {run.status === "running" ? L.runs.running : L.outcomes[run.status]}</span>
              </p>
              <Checks run={run} />
              {run.error && run.checks.length === 0 && <ErrorNote>{run.error}</ErrorNote>}
            </li>
          ))}
        </ol>
      )}
      {next !== null && (
        <div className="mt-3 flex justify-center">
          <Button size="sm" variant="outline" disabled={loading} onClick={() => load(next)}>
            {loading && <Loader2 className="animate-spin" />} {L.runs.more}
          </Button>
        </div>
      )}
    </section>
  );
}
