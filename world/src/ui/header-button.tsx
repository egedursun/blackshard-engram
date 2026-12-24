import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "./utils";
import { Tip } from "./tip";

export function HeaderButton({ icon: Icon, label, hint, onClick, pressed, showLabel = false, className, ...rest }: { icon: LucideIcon; label: string; hint?: ReactNode; onClick: () => void; pressed?: boolean; showLabel?: boolean; className?: string; "data-action"?: string }) {
  return (
    <Tip content={hint ?? label}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-pressed={pressed}
        data-action={rest["data-action"]}
        className={cn(
          "shrink-0 cursor-pointer items-center rounded-lg ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
          showLabel ? "inline-flex h-8 gap-1.5 px-2.5 text-[12.5px] font-medium" : "grid size-8 place-items-center",
          pressed ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35" : "text-muted-foreground ring-border/80 hover:bg-accent/60 hover:text-foreground",
          className,
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
        {showLabel && label}
      </button>
    </Tip>
  );
}
