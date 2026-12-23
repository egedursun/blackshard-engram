import { memo, useEffect, useState } from "react";
import { AlertCircle, Check, ChevronDown, Loader2, Sparkles, Wrench, type LucideIcon } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { CodeBlock } from "./code-block";

export type TraceStep = {
  id: number;
  name: string;
  title: string;
  status: string;
  took: string | null;
  input: string;
  result: string | null;
  shortened: boolean;
  icon?: LucideIcon;
};

export type StepBody = { input: string; result: string | null };

export function pretty(text: string): { code: string; lang: string | null } {
  const trimmed = text.trim();
  if (/^[[{]/.test(trimmed)) {
    try {
      return { code: JSON.stringify(JSON.parse(trimmed), null, 2), lang: "json" };
    } catch {
      return { code: text, lang: null };
    }
  }
  return { code: text, lang: null };
}

function Body({ label, text, empty }: { label: string; text: string | null; empty: string }) {
  const shown = text === null || text.trim() === "" ? null : pretty(text);
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
      {shown ? <CodeBlock code={shown.code} lang={shown.lang} wrap className="[&_pre]:max-h-60 [&_pre]:text-[11.5px] [&_pre]:leading-[18px]" /> : <p className="text-[12px] text-muted-foreground italic">{empty}</p>}
    </div>
  );
}

const Step = memo(function Step({ step, load }: { step: TraceStep; load?: (id: number) => Promise<StepBody> }) {
  const t = useUi();
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState<StepBody | null>(null);
  const running = step.status === "running";
  const failed = step.status === "error" || step.status === "denied";
  useEffect(() => {
    if (!open || !step.shortened || full || !load) return;
    let live = true;
    load(step.id).then(
      (b) => live && setFull(b),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [open, step.id, step.shortened, full, load]);
  const body = full ?? { input: step.input, result: step.result };
  const Icon = step.icon ?? Wrench;
  return (
    <li data-trace-step={step.name} data-state={step.status} className="relative">
      <div className="rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[12.5px] outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className={cn("grid size-6 shrink-0 place-items-center rounded-md ring-1 ring-inset", failed ? "bg-destructive/10 text-destructive ring-destructive/30" : "bg-brand-violet/10 text-brand-lavender ring-brand-violet/25")}>
            <Icon className="size-3.5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1 truncate text-foreground/85">
            {step.title}
            <code className="ml-1.5 font-mono text-[11px] text-muted-foreground">{step.name}</code>
          </span>
          {step.took && <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{step.took}</span>}
          {running ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-brand-cyan" aria-label={t.trace.running} />
          ) : failed ? (
            <AlertCircle className="size-3.5 shrink-0 text-destructive" aria-label={t.trace.failed} />
          ) : (
            <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" />
          )}
          <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
        </button>
        {open && (
          <div className="space-y-3 border-t border-border/50 px-3 py-3">
            <Body label={t.trace.input} text={body.input} empty="—" />
            <Body label={t.trace.result} text={body.result} empty={running ? t.trace.noResult : "—"} />
          </div>
        )}
      </div>
    </li>
  );
});

export function Trace({ steps, live, load, error }: { steps: TraceStep[]; live: boolean; load?: (id: number) => Promise<StepBody>; error?: boolean }) {
  const t = useUi();
  const [open, setOpen] = useState(false);
  if (!steps.length && !error) return null;
  const running = steps.find((s) => s.status === "running");
  const failed = steps.filter((s) => s.status === "error" || s.status === "denied").length;
  const title = running ? running.title : live ? t.trace.working : t.trace.worked;
  const detail = [t.trace.steps(steps.length), failed ? t.trace.errors(failed) : null].filter(Boolean).join(" · ");
  return (
    <div data-trace className="rounded-xl bg-background/25 ring-1 ring-inset ring-border/60">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left outline-none transition-colors hover:bg-accent/25 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-gradient-to-br from-brand-violet/25 to-brand-cyan/20 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          {running || live ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="size-3.5" aria-hidden="true" />}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/85">
          {error ? t.trace.loadFailed : title}
          {!error && <span className="text-muted-foreground"> · {detail}</span>}
        </span>
        <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && steps.length > 0 && (
        <ol className="relative space-y-2 border-t border-border/50 px-3 py-3">
          {steps.map((s) => (
            <Step key={s.id} step={s} load={load} />
          ))}
        </ol>
      )}
    </div>
  );
}
