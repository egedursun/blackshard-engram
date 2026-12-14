import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export type StateTone = "warning" | "danger" | "info" | "brand";

const TONES: Record<StateTone, { surface: string; line: string; glow: string; icon: string }> = {
  warning: {
    surface: "bg-warning/[0.045] ring-warning/25",
    line: "via-warning/60",
    glow: "bg-warning/[0.10]",
    icon: "bg-warning/12 text-warning ring-warning/30",
  },
  danger: {
    surface: "bg-brand-pink/[0.045] ring-brand-pink/25",
    line: "via-brand-pink/60",
    glow: "bg-brand-pink/[0.10]",
    icon: "bg-brand-pink/12 text-brand-pink ring-brand-pink/30",
  },
  info: {
    surface: "bg-brand-cyan/[0.04] ring-brand-cyan/20",
    line: "via-brand-cyan/55",
    glow: "bg-brand-cyan/[0.08]",
    icon: "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/25",
  },
  brand: {
    surface: "bg-brand-violet/[0.06] ring-brand-violet/30",
    line: "via-brand-violet/70",
    glow: "bg-brand-violet/[0.14]",
    icon: "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35",
  },
};

export function StateCard({ tone, icon: Icon, title, body, actions, children, className }: { tone: StateTone; icon: LucideIcon; title: ReactNode; body?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }) {
  const style = TONES[tone];
  return (
    <section role="status" className={cn("relative overflow-hidden rounded-2xl px-5 py-4 ring-1 ring-inset animate-panel-in", style.surface, className)}>
      <span aria-hidden="true" className={cn("pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent", style.line)} />
      <span aria-hidden="true" className={cn("pointer-events-none absolute -top-20 -left-12 size-48 rounded-full blur-3xl", style.glow)} />
      <div className="relative flex gap-4">
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl ring-1 ring-inset", style.icon)}>
          <Icon className="size-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <h3 className="text-[14.5px] leading-6 font-semibold text-foreground">{title}</h3>
          {body && <p className="mt-0.5 text-[13px] leading-6 text-muted-foreground">{body}</p>}
          {children && <div className="mt-3">{children}</div>}
          {actions && <div className="mt-3.5 flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>
    </section>
  );
}
