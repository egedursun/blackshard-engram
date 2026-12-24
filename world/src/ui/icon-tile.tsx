import { type LucideIcon } from "lucide-react";

import { cn } from "./utils";

export type IconTone = "violet" | "cyan" | "pink" | "warning" | "muted";

const TONES: Record<IconTone, string> = {
  violet: "bg-gradient-to-br from-brand-violet/25 to-brand-cyan/15 text-brand-lavender ring-brand-violet/25",
  cyan: "bg-gradient-to-br from-brand-cyan/25 to-brand-cyan/5 text-brand-cyan ring-brand-cyan/30",
  pink: "bg-gradient-to-br from-brand-pink/25 to-brand-pink/5 text-brand-pink ring-brand-pink/30",
  warning: "bg-gradient-to-br from-warning/25 to-warning/5 text-warning ring-warning/30",
  muted: "bg-background/40 text-muted-foreground ring-border/60",
};

export function IconTile({ icon: Icon, tone = "violet", className, ...rest }: { icon: LucideIcon; tone?: IconTone; className?: string } & Record<`data-${string}`, string | boolean | undefined>) {
  return (
    <span {...rest} className={cn("grid shrink-0 place-items-center rounded-lg ring-1 ring-inset", TONES[tone], className)} aria-hidden="true">
      <Icon className="size-[55%]" aria-hidden="true" />
    </span>
  );
}
