import { useMemo } from "react";

import gem from "./brand/gem.svg";
import worldMark from "./brand/world-mark.svg";
import { cn } from "./utils";

export function ShardMark({ className }: { className?: string }) {
  return <img src={gem} alt="" aria-hidden="true" draggable={false} className={cn("select-none object-contain", className)} />;
}

export function WorldMark({ className }: { className?: string }) {
  return <img src={worldMark} alt="" aria-hidden="true" draggable={false} className={cn("select-none object-contain", className)} />;
}

const TONES: [string, string][] = [
  ["var(--brand-violet-deep)", "var(--brand-cyan-deep)"],
  ["var(--brand-pink-deep)", "var(--brand-violet-deep)"],
  ["var(--brand-cyan-deep)", "var(--success-deep)"],
  ["var(--warning-deep)", "var(--brand-pink-deep)"],
  ["var(--success-deep)", "var(--brand-violet-deep)"],
];

function hash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function ShardAvatar({ seed, initial, className }: { seed: string; initial: string; className?: string }) {
  const h = useMemo(() => hash(seed), [seed]);
  const [a, b] = TONES[h % TONES.length];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl text-[15px] font-semibold text-white shadow-[0_8px_20px_-10px_rgb(0_0_0/0.8)]",
        className,
      )}
      style={{ backgroundImage: `linear-gradient(135deg, ${a}, ${b})` }}
    >
      <span className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/10 to-transparent" />
      <span className="relative drop-shadow-[0_1px_2px_rgb(0_0_0/0.35)]">{initial}</span>
    </span>
  );
}

export function ToiletIcon({ className }: { className?: string }) {
  return (
    <svg data-icon="toilet" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={cn("size-4", className)} aria-hidden="true">
      <path d="M5 3h4a1 1 0 0 1 1 1v8H4V4a1 1 0 0 1 1-1z" />
      <path d="M4 12h16a6 6 0 0 1-6 6H9a5 5 0 0 1-5-5z" />
      <path d="M10 18l-1 3h7l-1-3" />
    </svg>
  );
}
