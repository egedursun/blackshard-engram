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
