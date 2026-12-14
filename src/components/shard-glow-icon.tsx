import { useId } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export function ShardGlowIcon({ icon: Icon, className, lit = false }: { icon: LucideIcon; className?: string; lit?: boolean }) {
  const id = `shard-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const paint = `url(#${id})`;
  return (
    <span className={cn("shard-glow relative inline-grid", lit && "shard-lit")}>
      <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24" spreadMethod="reflect">
            <stop offset="0" style={{ stopColor: "var(--brand-violet)" }} />
            <stop offset="0.35" style={{ stopColor: "var(--brand-cyan)" }} />
            <stop offset="0.5" style={{ stopColor: "#ffffff" }} />
            <stop offset="0.65" style={{ stopColor: "var(--brand-pink)" }} />
            <stop offset="1" style={{ stopColor: "var(--brand-lavender)" }} />
            <animateTransform attributeName="gradientTransform" type="translate" values="-24 -24; 24 24" dur="3.2s" repeatCount="indefinite" />
          </linearGradient>
        </defs>
      </svg>
      <Icon className={cn(className, "shard-glow-base")} aria-hidden="true" />
      <span className="shard-aura-wrap pointer-events-none absolute inset-0" aria-hidden="true">
        <Icon className={cn(className, "shard-aura")} color={paint} strokeWidth={3} />
      </span>
      <Icon className={cn(className, "shard-glow-lit absolute inset-0")} color={paint} aria-hidden="true" />
      <span className="shard-glint-wrap pointer-events-none absolute -top-1.5 -right-2 size-2.5" aria-hidden="true">
        <svg viewBox="0 0 16 16" className="shard-glint size-full">
          <path d="M8 0 C8.4 5.6 10.4 7.6 16 8 C10.4 8.4 8.4 10.4 8 16 C7.6 10.4 5.6 8.4 0 8 C5.6 7.6 7.6 5.6 8 0 Z" fill="#ffffff" />
        </svg>
      </span>
    </span>
  );
}
