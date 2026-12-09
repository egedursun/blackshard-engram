import { useId, useState, type ReactNode } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";

import { formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";

const remembered = new Map<string, boolean>();

export type FoldTone = "allow" | "block" | "neutral" | "warning";

const TONE: Record<FoldTone, { badge: string; card: string }> = {
  allow: { badge: "bg-success/10 text-success ring-success/25", card: "ring-success/20" },
  block: { badge: "bg-destructive/10 text-destructive ring-destructive/25", card: "ring-destructive/20" },
  neutral: { badge: "bg-brand-violet/10 text-brand-lavender ring-brand-violet/25", card: "ring-border/60" },
  warning: { badge: "bg-warning/10 text-warning ring-warning/30", card: "ring-warning/25" },
};

export function Fold({
  id,
  icon: Icon,
  tone,
  title,
  count,
  summary,
  summaryTone,
  children,
}: {
  id: string;
  icon: LucideIcon;
  tone: FoldTone;
  title: string;
  count?: number;
  summary?: ReactNode;
  summaryTone?: "warning";
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => remembered.get(id) ?? false);
  const panel = useId();
  const style = TONE[tone];
  const toggle = () => {
    remembered.set(id, !open);
    setOpen(!open);
  };

  return (
    <section className={cn("overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset transition-colors", style.card)} aria-label={title}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={panel}
        className="group flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg ring-1 ring-inset", style.badge)}>
          <Icon className="size-3.5" />
        </span>
        <span className="shrink-0 text-[13px] font-medium text-foreground">{title}</span>
        {count !== undefined && <span className={cn("shrink-0 rounded-full px-1.5 py-px text-[10.5px] font-medium tabular-nums ring-1 ring-inset", style.badge)}>{formatInteger(count)}</span>}
        <span className={cn("min-w-0 flex-1 truncate text-right text-[12px]", summaryTone === "warning" ? "font-medium text-warning" : "text-muted-foreground")}>{summary}</span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:text-foreground motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </button>
      <div id={panel} className={cn("grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")} inert={!open}>
        <div className="min-h-0 overflow-hidden">
          <div className="border-t border-border/50 pt-2.5">{children}</div>
        </div>
      </div>
    </section>
  );
}
