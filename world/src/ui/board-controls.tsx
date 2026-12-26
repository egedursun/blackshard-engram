import type { ReactNode, Ref } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "./utils";

export function PlyButton({ ply, on, label, onClick, children, ref }: { ply: number; on: boolean; label: string; onClick: () => void; children: ReactNode; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button
      ref={ref}
      type="button"
      data-ply={ply}
      aria-current={on ? "step" : undefined}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "min-w-0 px-1.5 py-0.5 text-left font-mono text-xs break-words whitespace-normal tabular-nums outline-none hover:bg-accent focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]",
        on ? "bg-brand-violet/25 text-foreground" : "text-foreground/85",
      )}
    >
      {children}
    </button>
  );
}

export function InlineAction({ onClick, children, action }: { onClick: () => void; children: ReactNode; action: string }) {
  return (
    <button type="button" onClick={onClick} data-action={action} className="shrink-0 text-brand-lavender underline underline-offset-2 outline-none focus-visible:shadow-[0_0_0_2px_var(--ring)]">
      {children}
    </button>
  );
}

export function MoreBelow({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      data-more-below
      onClick={onClick}
      className="flex h-6 shrink-0 items-center justify-center gap-1 border-t border-border/40 text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]"
    >
      <ChevronDown className="size-3.5" aria-hidden="true" />
      {children}
    </button>
  );
}

export function DiceButton({ enabled, label, onClick, children }: { enabled: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      data-dice
      aria-label={label}
      aria-disabled={!enabled || undefined}
      onClick={() => enabled && onClick()}
      className={cn("flex items-center gap-2 outline-none focus-visible:shadow-[0_0_0_2px_var(--ring)]", enabled ? "cursor-pointer" : "cursor-default")}
    >
      {children}
    </button>
  );
}
