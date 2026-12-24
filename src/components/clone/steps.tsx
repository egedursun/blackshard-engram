import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

export function Steps({ label, items }: { label: string; items: { label: string; done: boolean }[] }) {
  const currentIndex = items.findIndex((s) => !s.done);
  return (
    <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3" aria-label={label}>
      {items.map((step, i) => {
        const current = i === currentIndex;
        return (
          <li
            key={step.label}
            aria-current={current ? "step" : undefined}
            className={cn(
              "flex min-w-0 items-center gap-3 rounded-xl px-4 py-3 ring-1 ring-inset transition-colors",
              step.done ? "bg-success/[0.06] ring-success/25" : current ? "bg-brand-violet/[0.08] ring-brand-violet/40" : "bg-background/30 ring-border/70",
            )}
          >
            <span
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold tabular-nums",
                step.done ? "bg-success text-background" : current ? "bg-primary-from text-primary-foreground" : "bg-foreground/[0.07] text-muted-foreground",
              )}
            >
              {step.done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
            </span>
            <span className={cn("min-w-0 text-[13.5px] leading-5 font-medium", step.done || current ? "text-foreground" : "text-muted-foreground")}>{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
