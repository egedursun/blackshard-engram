import { useRef, type KeyboardEvent } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatInteger } from "@/lib/format";
import { Tip } from "@/components/ui/tip";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  count?: number;
  icon?: LucideIcon;
  iconClassName?: string;
  hint?: string;
  dot?: string;
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
  fill = false,
  className,
}: {
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
  fill?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const even = options.length <= 4;
  const activeIndex = options.findIndex((o) => o.value === value);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (disabled || options.length === 0) return;
    const current = Math.max(0, activeIndex);
    let next = -1;
    if (e.key in STEP) next = (current + STEP[e.key] + options.length) % options.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = options.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next].value);
    ref.current?.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus();
  }

  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      onKeyDown={onKeyDown}
      className={cn(
        "max-w-full gap-1 rounded-lg bg-input p-1 ring-1 ring-inset ring-border",
        even ? cn("auto-cols-fr grid-flow-col max-md:grid max-md:w-full", fill ? "grid w-full" : "inline-grid") : cn("max-md:flex max-md:w-full max-md:flex-wrap", fill ? "flex w-full" : "inline-flex"),
        className,
      )}
    >
      {options.map((option, index) => {
        const active = option.value === value;
        const focusable = active || (activeIndex < 0 && index === 0);
        const Icon = option.icon;
        const button = (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={focusable ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex h-7 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-[13px] whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-md:h-11 max-md:px-3",
              !even && (fill ? "flex-1" : "max-md:shrink-0 max-md:grow"),
              active ? "bg-accent font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {Icon && <Icon className={cn("size-3.5 shrink-0", active && option.iconClassName)} aria-hidden="true" />}
            {option.label}
            {option.count !== undefined && (
              <span className={cn("font-mono text-[11px] tabular-nums", active ? "text-muted-foreground" : "text-muted-foreground/80")}>
                {formatInteger(option.count)}
              </span>
            )}
            {option.dot && !active && <span role="img" aria-label={option.dot} className="size-1.5 shrink-0 rounded-full bg-brand-pink shadow-[0_0_6px_color-mix(in_oklab,var(--color-brand-pink)_70%,transparent)]" />}
          </button>
        );
        return option.hint ? (
          <Tip key={option.value} content={option.hint} className="min-w-0 [&>button]:w-full">
            {button}
          </Tip>
        ) : (
          button
        );
      })}
    </div>
  );
}
