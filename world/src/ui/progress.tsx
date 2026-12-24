import { type HTMLAttributes } from "react";

import { cn } from "./utils";

export type ProgressTone = "brand" | "ok" | "mid" | "low";

export const TONE: Record<Exclude<ProgressTone, "brand">, { fill: string; text: string; tile: string }> = {
  ok: { fill: "bg-gradient-to-r from-brand-violet to-brand-cyan", text: "text-muted-foreground", tile: "bg-foreground/[0.06] text-foreground/90 ring-border/80" },
  mid: { fill: "bg-warning", text: "text-warning", tile: "bg-foreground/[0.06] text-foreground/90 ring-warning/45" },
  low: { fill: "bg-brand-pink", text: "text-brand-pink", tile: "bg-brand-pink/15 text-foreground ring-brand-pink/55 shadow-[0_0_0_3px_color-mix(in_oklab,var(--brand-pink)_14%,transparent)]" },
};

const FILL: Record<ProgressTone, string> = {
  brand: "bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-violet bg-[length:200%_100%] animate-shimmer motion-reduce:animate-none",
  ok: TONE.ok.fill,
  mid: TONE.mid.fill,
  low: TONE.low.fill,
};

export function Progress({ value, max = 100, tone = "brand", role = "progressbar", className, ...rest }: { value: number; max?: number; tone?: ProgressTone } & HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string | boolean | undefined>) {
  const raw = Number.isFinite(value) && max > 0 ? (value / max) * 100 : 0;
  const pct = Math.min(100, Math.max(0, raw));
  return (
    <div data-slot="progress" data-tone={tone} role={role} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(Number.isFinite(value) ? value : 0)} className={cn("relative h-1.5 w-full overflow-hidden rounded-full bg-muted", className)} {...rest}>
      <div data-slot="progress-indicator" className={cn("h-full rounded-full transition-transform duration-500 ease-out motion-reduce:transition-none", FILL[tone])} style={{ transform: `translateX(-${100 - pct}%)` }} />
    </div>
  );
}
