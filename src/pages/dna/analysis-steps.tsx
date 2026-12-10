import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";

import type { DnaAnalysisEvent } from "@/lib/api";
import { formatClock, formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const ORDER = ["read", "markers", "clinvar", "lineages", "ancestry", "genotypes", "regions", "drugs"] as const;
type Step = (typeof ORDER)[number];

function stepOf(stage: string | null): Step | "start" {
  if (stage === "impute" || stage === "phase") return "genotypes";
  return (ORDER as readonly string[]).includes(stage ?? "") ? (stage as Step) : "start";
}

function useElapsed(since: number | null): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (since === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [since]);
  return since === null ? 0 : Math.max(0, now - since);
}

export function AnalysisSteps({ event, startedAt }: { event: DnaAnalysisEvent | undefined; startedAt: number | null }) {
  const S = t.dna.files.steps;
  const current = stepOf(event?.stage ?? null);
  const index = current === "start" ? -1 : ORDER.indexOf(current);
  const elapsed = useElapsed(startedAt);
  const part = event?.part ?? null;
  const parts = event?.parts ?? null;
  const genotypeLabel = event?.stage === "phase" ? S.phase : S.impute;

  return (
    <div className="space-y-3 rounded-xl bg-background/40 p-3.5 ring-1 ring-inset ring-border/60">
      <div className="flex items-center justify-between gap-3">
        <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/[0.08]">
          <div className="h-full rounded-full bg-gradient-to-r from-brand-violet to-brand-cyan transition-[width] duration-700" style={{ width: `${Math.round((event?.progress ?? 0) * 100)}%` }} />
        </div>
        <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">{t.dna.files.elapsed(formatClock(elapsed))}</span>
      </div>
      <ol className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        {ORDER.map((step, i) => {
          const done = i < index;
          const active = i === index;
          const label = step === "genotypes" ? genotypeLabel : S[step];
          return (
            <li key={step} aria-current={active ? "step" : undefined} className="flex min-w-0 items-center gap-2.5 text-[12.5px] leading-5">
              <span
                className={cn(
                  "grid size-4.5 shrink-0 place-items-center rounded-full",
                  done ? "bg-success/15 text-success" : active ? "bg-brand-violet/20 text-brand-lavender" : "bg-foreground/[0.06] text-muted-foreground/50",
                )}
              >
                {done ? <Check className="size-3" strokeWidth={3} /> : active ? <Loader2 className="size-3 animate-spin" /> : <span className="size-1 rounded-full bg-current" />}
              </span>
              <span className={cn("min-w-0 truncate", done ? "text-foreground/70" : active ? "font-medium text-foreground" : "text-muted-foreground")}>{label}</span>
              {active && step === "genotypes" && part !== null && parts !== null && (
                <span className="shrink-0 text-[11.5px] tabular-nums text-brand-lavender">{S.chromosome(formatInteger(part), formatInteger(parts))}</span>
              )}
            </li>
          );
        })}
      </ol>
      {current === "genotypes" && part !== null && parts !== null && (
        <div className="space-y-1.5">
          <div className="flex gap-[3px]" aria-hidden="true">
            {Array.from({ length: parts }, (_, i) => (
              <span key={i} className={cn("h-1.5 flex-1 rounded-sm transition-colors", i < part - 1 ? "bg-brand-violet" : i === part - 1 ? "animate-pulse bg-brand-lavender" : "bg-foreground/[0.08]")} />
            ))}
          </div>
          <p className="text-[11.5px] leading-4 text-muted-foreground">{event?.stage === "phase" ? S.phaseHint : S.imputeHint}</p>
        </div>
      )}
    </div>
  );
}
