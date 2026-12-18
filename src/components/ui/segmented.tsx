import { useRef, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";
import { formatInteger } from "@/lib/format";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
  className,
}: {
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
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
      className={cn("inline-flex max-w-full rounded-lg bg-input p-1 ring-1 ring-inset ring-border max-md:flex max-md:w-full", className)}
    >
      {options.map((option, index) => {
        const active = option.value === value;
        const focusable = active || (activeIndex < 0 && index === 0);
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={focusable ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[13px] whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-md:h-auto max-md:min-h-8 max-md:min-w-0 max-md:flex-1 max-md:justify-center max-md:px-2 max-md:py-1 max-md:text-center max-md:leading-tight max-md:whitespace-normal",
              active ? "bg-accent font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
            {option.count !== undefined && (
              <span className={cn("font-mono text-[11px] tabular-nums", active ? "text-muted-foreground" : "text-muted-foreground/80")}>
                {formatInteger(option.count)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
