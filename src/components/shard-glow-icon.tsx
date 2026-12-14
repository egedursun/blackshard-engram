import { useId } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export function ShardGlowIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  const id = `shard-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <span className="shard-glow relative inline-grid">
      <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24" spreadMethod="reflect">
            <stop offset="0" style={{ stopColor: "var(--brand-violet)" }} />
            <stop offset="0.35" style={{ stopColor: "var(--brand-cyan)" }} />
            <stop offset="0.5" style={{ stopColor: "#ffffff" }} />
            <stop offset="0.65" style={{ stopColor: "var(--brand-pink)" }} />
            <stop offset="1" style={{ stopColor: "var(--brand-lavender)" }} />
            <animateTransform attributeName="gradientTransform" type="translate" values="-24 -24; 24 24" dur="2.6s" repeatCount="indefinite" />
          </linearGradient>
        </defs>
      </svg>
      <Icon className={cn(className, "shard-glow-base")} aria-hidden="true" />
      <Icon className={cn(className, "shard-glow-lit absolute inset-0")} color={`url(#${id})`} aria-hidden="true" />
      <svg viewBox="0 0 16 16" className="shard-glint pointer-events-none absolute -top-1.5 -right-2 size-2.5" aria-hidden="true">
        <path d="M8 0 L9.3 6.7 L16 8 L9.3 9.3 L8 16 L6.7 9.3 L0 8 L6.7 6.7 Z" fill="#ffffff" />
      </svg>
    </span>
  );
}
