import { useRef, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";
import { formatInteger } from "@/lib/format";

export interface SubTab<T extends string> {
  value: T;
  label: string;
  count?: number;
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };

export function SubTabs<T extends string>({ value, tabs, onChange, label, disabled, className }: { value: T; tabs: SubTab<T>[]; onChange: (value: T) => void; label: string; disabled?: boolean; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const active = tabs.findIndex((tab) => tab.value === value);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (disabled || !(e.key in STEP)) return;
    e.preventDefault();
    const next = (Math.max(0, active) + STEP[e.key] + tabs.length) % tabs.length;
    onChange(tabs[next].value);
    ref.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  }

  return (
    <div ref={ref} role="tablist" aria-label={label} onKeyDown={onKeyDown} className={cn("flex items-end gap-5 border-b border-border/60", className)}>
      {tabs.map((tab, index) => {
        const on = index === active;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on || (active < 0 && index === 0) ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(tab.value)}
            className={cn(
              "relative -mb-px flex h-9 max-md:h-11 cursor-pointer items-center gap-1.5 border-b-2 px-0.5 text-[13.5px] whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
              on ? "border-brand-violet font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
            {tab.count !== undefined && <span className={cn("rounded-full px-1.5 py-px font-mono text-[11px] tabular-nums", on ? "bg-brand-violet/15 text-brand-lavender" : "bg-muted/60 text-muted-foreground")}>{formatInteger(tab.count)}</span>}
          </button>
        );
      })}
    </div>
  );
}
