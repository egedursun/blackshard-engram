import type { KeyboardEvent } from "react";
import type { LucideIcon } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Bar } from "@/components/ui/skeleton";

export function TabTile({ group, id, active, icon: Icon, label, value, sub, tone, hint, state = "ready", onSelect, onKeyDown }: { group: string; id: string; active: boolean; icon: LucideIcon; label: string; value: string; sub: string; tone?: "muted"; hint?: string; state?: "loading" | "error" | "ready"; onSelect: () => void; onKeyDown: (e: KeyboardEvent) => void }) {
  return (
    <button
      type="button"
      role="tab"
      id={`${group}-tab-${id}`}
      aria-selected={active}
      aria-controls={`${group}-panel-${id}`}
      title={hint}
      tabIndex={active ? 0 : -1}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(
        "flex min-w-0 cursor-pointer items-start gap-3.5 rounded-2xl px-4 py-3.5 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        active ? "bg-brand-violet/[0.09] ring-brand-violet/40" : "bg-card/30 ring-border/70 hover:bg-accent/40",
      )}
    >
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl ring-1 ring-inset", active ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/30" : "bg-accent/60 text-muted-foreground ring-border/60")}>
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] text-muted-foreground">{label}</span>
        {state === "loading" ? (
          <span role="status" aria-label={t.common.loading} className="block">
            <span className="flex h-7 items-center"><Bar className="h-4 w-20" /></span>
            <span className="flex h-4 items-center"><Bar className="h-2.5 w-32 max-w-full" /></span>
          </span>
        ) : state === "error" ? (
          <>
            <span className="block text-[19px] leading-7 font-semibold text-destructive/80">—</span>
            <span className="line-clamp-2 block text-[11.5px] leading-4 text-destructive/80">{t.ui.loadError.valueUnknown}</span>
          </>
        ) : (
          <>
            <span className={cn("block text-[19px] leading-7 font-semibold tabular-nums", tone === "muted" ? "text-muted-foreground" : "text-foreground")}>{value}</span>
            <span className="line-clamp-2 block text-[11.5px] leading-4 text-muted-foreground tabular-nums">{sub}</span>
          </>
        )}
      </span>
    </button>
  );
}

export function useTabKeys<T extends string>(tabs: readonly T[], current: T, group: string, select: (next: T) => void) {
  return (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = tabs[(tabs.indexOf(current) + step + tabs.length) % tabs.length];
    select(next);
    document.getElementById(`${group}-tab-${next}`)?.focus();
  };
}
