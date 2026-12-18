import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Beacon({
  strength,
  label,
  onClick,
  disabled,
  tooltipSide = "right",
  className,
  children,
}: {
  strength: "strong" | "soft";
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tooltipSide?: "right" | "bottom";
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className="group/beacon relative inline-flex">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        data-strength={strength}
        className={cn("beacon relative grid cursor-pointer place-items-center outline-none transition-transform duration-200 hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50", className)}
      >
        {children}
        <span className="beacon-sheen" aria-hidden="true" />
        <svg viewBox="0 0 16 16" className="beacon-glint" aria-hidden="true">
          <path d="M8 0 C8.4 5.6 10.4 7.6 16 8 C10.4 8.4 8.4 10.4 8 16 C7.6 10.4 5.6 8.4 0 8 C5.6 7.6 7.6 5.6 8 0 Z" fill="#ffffff" />
        </svg>
      </button>
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute z-50 whitespace-nowrap rounded-lg bg-popover/95 px-2.5 py-1.5 text-[12px] font-medium text-popover-foreground opacity-0 shadow-lg ring-1 ring-border transition-opacity duration-150 group-focus-within/beacon:opacity-100 group-hover/beacon:opacity-100",
          tooltipSide === "right" ? "top-1/2 left-full ml-3 -translate-y-1/2" : "top-full left-1/2 mt-3 -translate-x-1/2",
        )}
      >
        {label}
      </span>
    </span>
  );
}
