import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function badgeCount(n: number): string {
  return n > 99 ? "99+" : String(n);
}

export function BadgeAnchor({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("relative inline-grid shrink-0 place-items-center", className)}>{children}</span>;
}

export function NavBadge({ count, ring = "ring-card", label, className }: { count: number; ring?: string; label?: string; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      data-nav-badge
      aria-hidden={label ? undefined : true}
      aria-label={label}
      title={label}
      className={cn("pointer-events-none absolute -top-1.5 left-[calc(100%-8px)] z-10 grid h-4 min-w-4 place-items-center rounded-full bg-destructive-deep px-[4px] text-[10px] leading-none font-semibold whitespace-nowrap text-white tabular-nums ring-2", ring, className)}
    >
      {badgeCount(count)}
    </span>
  );
}

export function NavDot({ tone = "destructive", pulse = false, ring = "ring-card", label, className }: { tone?: "destructive" | "cyan"; pulse?: boolean; ring?: string; label?: string; className?: string }) {
  const color = tone === "cyan" ? "bg-brand-cyan" : "bg-destructive";
  return (
    <span data-nav-dot aria-hidden={label ? undefined : true} aria-label={label} title={label} className={cn("pointer-events-none absolute -top-0.5 left-[calc(100%-4px)] z-10 flex size-2", className)}>
      {pulse && <span className="absolute inset-0 animate-ping rounded-full bg-brand-cyan/70 motion-reduce:animate-none" />}
      <span className={cn("relative size-2 rounded-full ring-2", color, ring)} />
    </span>
  );
}
