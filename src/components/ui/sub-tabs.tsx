import { useRef, type KeyboardEvent } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatInteger } from "@/lib/format";
import { ErrorValue } from "@/components/ui/load-error";
import { ValueSkeleton } from "@/components/ui/skeleton";

export interface SubTab<T extends string> {
  value: T;
  label: string;
  count?: number | null;
  countFailed?: boolean;
  icon?: LucideIcon;
}

function stepOf(key: string, at: number, length: number): number | null {
  if (key === "ArrowRight") return (Math.max(0, at) + 1) % length;
  if (key === "ArrowLeft") return (Math.max(0, at) - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}

export function SubTabs<T extends string>({
  value,
  tabs,
  onChange,
  label,
  disabled,
  className,
  size = "md",
  idPrefix,
  controls,
  phoneFill,
}: {
  value: T;
  tabs: SubTab<T>[];
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
  className?: string;
  size?: "md" | "lg";
  idPrefix?: string;
  controls?: string;
  phoneFill?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const active = tabs.findIndex((tab) => tab.value === value);
  const large = size === "lg";

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    const next = stepOf(e.key, active, tabs.length);
    if (next === null) return;
    e.preventDefault();
    onChange(tabs[next].value);
    ref.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  }

  return (
    <div
      ref={ref}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn("flex min-w-0 items-end overflow-x-auto border-b border-border/60 [scrollbar-width:none]", large ? "gap-7" : "gap-5", phoneFill && "max-md:gap-1", className)}
    >
      {tabs.map((tab, index) => {
        const on = index === active;
        const Icon = tab.icon;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            id={idPrefix ? `${idPrefix}-${tab.value}` : undefined}
            aria-controls={controls}
            aria-selected={on}
            tabIndex={on || (active < 0 && index === 0) ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(tab.value)}
            className={cn(
              "relative -mb-px flex shrink-0 cursor-pointer items-center border-b-2 px-0.5 whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-md:h-11",
              large ? "h-12 gap-2.5 text-[15px] max-md:text-[14px]" : "h-9 gap-1.5 text-[13.5px]",
              phoneFill && "max-md:flex-1 max-md:justify-center max-md:gap-1.5",
              on ? "border-brand-violet font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {Icon && <Icon className={cn("size-4", phoneFill && "max-md:hidden", on ? "text-brand-lavender" : "text-muted-foreground")} aria-hidden="true" />}
            {tab.label}
            {(tab.count !== undefined || tab.countFailed) && (
              <span className={cn("rounded-full px-1.5 py-px text-[11px] tabular-nums", on ? "bg-brand-violet/15 text-brand-lavender" : "bg-muted/60 text-muted-foreground")}>
                {typeof tab.count === "number" ? formatInteger(tab.count) : tab.countFailed ? <ErrorValue className={cn(!on && "text-destructive/70")} /> : <ValueSkeleton className="h-2.5 w-4" />}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
