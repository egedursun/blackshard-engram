import { Check, Eye, EyeOff, Lightbulb } from "lucide-react";

import type { SpecterMode } from "@/lib/api";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

export function ModePicker({ value, disabled, onChange }: { value: SpecterMode; disabled?: boolean; onChange: (mode: SpecterMode) => void }) {
  const V = t.collective.specters.view;
  return (
    <div className="space-y-3">
      <p id="specter-mode-question" className="text-[13px] font-medium text-foreground">
        {V.question}
      </p>
      <div role="radiogroup" aria-labelledby="specter-mode-question" className="grid gap-2.5 sm:grid-cols-2">
        {(["soft", "hard"] as const).map((mode) => {
          const chosen = mode === value;
          const Icon = mode === "soft" ? Eye : EyeOff;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={chosen}
              disabled={disabled}
              onClick={() => !chosen && onChange(mode)}
              className={cn(
                "flex min-w-0 cursor-pointer gap-3 rounded-xl px-4 py-3.5 text-left outline-none ring-1 ring-inset transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
                chosen ? "bg-brand-violet/[0.1] ring-brand-violet/50" : "bg-background/40 ring-border/70 hover:ring-border",
              )}
            >
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg ring-1 ring-inset", chosen ? "bg-brand-violet/20 text-brand-lavender ring-brand-violet/40" : "bg-accent/40 text-muted-foreground ring-border/60")}>
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-baseline gap-2">
                    <span className="text-[14px] font-semibold text-foreground">{V[mode].title}</span>
                    <span className="text-[11px] text-muted-foreground">{V[mode].tag}</span>
                  </span>
                  <span className={cn("grid size-5 shrink-0 place-items-center rounded-full ring-1 ring-inset", chosen ? "bg-primary-from text-primary-foreground ring-primary-from" : "ring-border")}>{chosen && <Check className="size-3" />}</span>
                </span>
                <span className="mt-1 block text-[12.5px] leading-5 text-muted-foreground">{V[mode].body}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex gap-3 rounded-xl bg-background/40 px-4 py-3 ring-1 ring-inset ring-border/60">
        <Lightbulb className="mt-0.5 size-4 shrink-0 text-amber-300/90" aria-hidden="true" />
        <p className="text-[12.5px] leading-5 text-muted-foreground">
          {V.example} <span className="font-medium text-foreground">{value === "soft" ? V.exampleSoft : V.exampleHard}</span>
        </p>
      </div>
    </div>
  );
}
