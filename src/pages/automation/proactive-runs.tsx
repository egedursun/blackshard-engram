import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type ChatNoteBlock, type ChatToolBlock, type ProactiveCheck, type ProactiveRun } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ResearchTrace } from "@/components/chat/trace/research-trace";
import { ErrorNote } from "@/components/chat/shared";
import { Avatar } from "@/components/ui/avatar";
import { Pagination, usePaged } from "@/components/ui/pagination";
import { Text } from "@/components/ui/typography";

export const RUNS_PAGE = 5;
export const PEOPLE_PAGE = 3;
export const COMPACT = "[&_button]:h-7 [&_button]:min-w-7 [&_button]:text-[12px]";
const TONE = { running: "text-brand-cyan", spoke: "text-success", silent: "text-muted-foreground", error: "text-destructive", busy: "text-muted-foreground" } as const;
const NO_PHOTOS = new Map();

export function stepsOf(check: ProactiveCheck): (ChatToolBlock | ChatNoteBlock)[] {
  return check.blocks.flatMap((b): (ChatToolBlock | ChatNoteBlock)[] => {
    if (b.type === "tool") return [{ type: "tool", id: b.id ?? "", name: b.name ?? "", input: b.input ?? {}, status: b.status ?? "done", result: b.result }];
    return b.text?.trim() ? [{ type: "note", text: b.text }] : [];
  });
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
  const paged = usePaged(run.checks, PEOPLE_PAGE);
  if (run.checks.length === 0) return null;
  return (
    <>
      <ul className="space-y-2">
        {paged.visible.map((check, i) => (
          <Check key={`${run.id}-${i}`} check={check} live={run.status === "running"} />
        ))}
      </ul>
      <Pagination page={paged.page} pageCount={paged.pageCount} onPageChange={paged.setPage} className={COMPACT} />
    </>
  );
}

export function onPage(list: ProactiveRun[], run: ProactiveRun, first: boolean): { list: ProactiveRun[]; added: boolean } {
  if (list.some((r) => r.id === run.id)) return { list: list.map((r) => (r.id === run.id ? run : r)), added: false };
  if (!first) return { list, added: true };
  return { list: [run, ...list].slice(0, RUNS_PAGE), added: true };
}

export function ProactiveRuns() {
  const L = t.automation.proactive;
  const [runs, setRuns] = useState<ProactiveRun[] | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const pageRef = useRef(1);

  const load = useCallback((target: number) => {
    setLoading(true);
    api
      .proactiveRuns((target - 1) * RUNS_PAGE, RUNS_PAGE)
      .then((result) => {
        const pages = Math.max(1, Math.ceil(result.total / RUNS_PAGE));
        if (target > pages) {
          pageRef.current = pages;
          setPage(pages);
          load(pages);
          return;
        }
        pageRef.current = target;
        setPage(target);
        setRuns(result.items);
        setTotal(result.total);
        setError(null);
      })
      .catch((err) => setError(toBackendError(err).message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load(1);
    let off: (() => void) | undefined;
    let cancelled = false;
    api
      .onProactiveRun((run) =>
        setRuns((old) => {
          const next = onPage(old ?? [], run, pageRef.current === 1);
          if (next.added) setTotal((n) => n + 1);
          return next.list;
        }),
      )
      .then((fn) => (cancelled ? fn() : (off = fn)))
      .catch(() => undefined);
    return () => {
      cancelled = true;
      off?.();
    };
  }, [load]);

  const pageCount = Math.max(1, Math.ceil(total / RUNS_PAGE));

  return (
    <section aria-label={L.runs.title} aria-busy={loading || undefined} className="border-t border-border/50 pt-4 pb-5">
      <div className="mb-3">
        <Text variant="label">{L.runs.title}</Text>
        <Text variant="caption">{L.runs.hint}</Text>
      </div>
      {runs === null ? (
        error ? <ErrorNote>{error}</ErrorNote> : <div role="status" aria-label={L.runs.loading} className="flex justify-center py-3"><Loader2 className="size-4 animate-spin text-muted-foreground" /></div>
      ) : runs.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">{L.runs.empty}</p>
      ) : (
        <ol className={cn("space-y-3 transition-opacity", loading && "opacity-60")}>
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
      {runs !== null && runs.length > 0 && error && <ErrorNote>{error}</ErrorNote>}
      <Pagination page={page} pageCount={pageCount} onPageChange={(p) => !loading && p >= 1 && p <= pageCount && load(p)} className={cn("mt-3", COMPACT)} />
    </section>
  );
}
