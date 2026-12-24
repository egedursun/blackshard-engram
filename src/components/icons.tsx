import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { useIsPhone } from "@/lib/use-phone";

export function ShardMark({ className }: { className?: string }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}brand/gem.svg`}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn("select-none object-contain", className)}
    />
  );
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

export function ShardAvatar({
  seed,
  initial,
  className,
}: {
  seed: string;
  initial: string;
  className?: string;
}) {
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

export function RingProgress({
  value,
  size = 96,
  stroke = 6,
  children,
  className,
}: {
  value: number;
  size?: number;
  stroke?: number;
  children?: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className={cn("relative grid place-items-center", className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-ring`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--brand-violet)" />
            <stop offset="1" stopColor="var(--brand-cyan)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${id}-ring)`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          className="transition-[stroke-dashoffset] duration-500 ease-out"
          style={{ filter: "drop-shadow(0 0 6px color-mix(in oklab, var(--brand-cyan) 55%, transparent))" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

export function ArcGauge({
  value,
  max,
  label,
  display,
  size = 120,
  className,
}: {
  value: number;
  max: number;
  label: string;
  display: string;
  size?: number;
  className?: string;
}) {
  const id = useId();
  const stroke = 9;
  const r = (size - stroke) / 2 - 2;
  const cx = size / 2;
  const cy = size / 2;
  const arc = (from: number, to: number) => {
    const p = (a: number) => {
      const rad = ((180 + a * 180) * Math.PI) / 180;
      return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
    };
    const [x1, y1] = p(from);
    const [x2, y2] = p(to);
    return `M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`;
  };
  const frac = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const angle = 180 + frac * 180;
  const rad = (angle * Math.PI) / 180;
  const nx = cx + r * Math.cos(rad);
  const ny = cy + r * Math.sin(rad);
  return (
    <div className={cn("flex flex-col items-center", className)} style={{ width: size }}>
      <svg width={size} height={size * 0.62} viewBox={`0 0 ${size} ${size * 0.62}`} aria-hidden="true" className="overflow-visible">
        <defs>
          <linearGradient id={`${id}-arc`} gradientUnits="userSpaceOnUse" x1={cx - r} y1={cy} x2={cx + r} y2={cy}>
            <stop offset="0" stopColor="var(--brand-violet)" />
            <stop offset="0.6" stopColor="var(--brand-cyan)" />
            <stop offset="1" stopColor="var(--brand-pink)" />
          </linearGradient>
        </defs>
        <path d={arc(0, 1)} fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth={stroke} strokeLinecap="round" />
        {frac > 0 && (
          <path
            d={arc(0, frac)}
            fill="none"
            stroke={`url(#${id}-arc)`}
            strokeWidth={stroke}
            strokeLinecap="round"
            style={{ filter: "drop-shadow(0 0 6px color-mix(in oklab, var(--brand-violet) 60%, transparent))" }}
          />
        )}
        <circle cx={nx} cy={ny} r={3} fill="white" style={{ filter: "drop-shadow(0 0 4px var(--brand-cyan))" }} />
      </svg>
      <div className="-mt-2 text-center">
        <div className="text-[20px] leading-none font-semibold tabular-nums text-foreground">{display}</div>
        <div className="mt-1.5 text-[11px] tracking-[0.12em] text-muted-foreground uppercase">{label}</div>
      </div>
    </div>
  );
}

export type MosaicStatus = "none" | "recorded" | "transcribed" | "edited";

const MOSAIC_CLASS: Record<MosaicStatus, string> = {
  none: "bg-foreground/[0.07] ring-1 ring-inset ring-foreground/15 hover:bg-foreground/20",
  recorded: "bg-warning shadow-[0_0_6px_var(--warning)]",
  transcribed: "bg-success shadow-[0_0_6px_var(--success)]",
  edited: "bg-success shadow-[0_0_6px_var(--success)]",
};

const mosaicStatusLabel = (status: MosaicStatus): string =>
  ({ none: t.ui.mosaic.none, recorded: t.ui.mosaic.recorded, transcribed: t.ui.mosaic.saved, edited: t.ui.mosaic.saved })[status];

export function CoverageMosaic({
  cells,
  selectedId,
  onSelect,
  cell = 3.5,
  gap = 1,
}: {
  cells: { id: string; label: string; status: MosaicStatus }[];
  selectedId: string;
  onSelect: (id: string) => void;
  cell?: number;
  gap?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const phone = useIsPhone();
  const selectedIndex = cells.findIndex((c) => c.id === selectedId);
  const [focusIndex, setFocusIndex] = useState(Math.max(0, selectedIndex));

  useEffect(() => {
    if (selectedIndex >= 0) setFocusIndex(selectedIndex);
  }, [selectedIndex]);

  function columnCount(): number {
    const el = containerRef.current;
    if (!el || el.children.length < 2) return 1;
    const top = (el.children[0] as HTMLElement).offsetTop;
    let count = 0;
    for (const child of Array.from(el.children)) {
      if ((child as HTMLElement).offsetTop !== top) break;
      count += 1;
    }
    return Math.max(1, count);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const cols = columnCount();
    const last = cells.length - 1;
    const moves: Record<string, number> = {
      ArrowRight: focusIndex + 1,
      ArrowLeft: focusIndex - 1,
      ArrowDown: focusIndex + cols,
      ArrowUp: focusIndex - cols,
      Home: 0,
      End: last,
    };
    if (!(e.key in moves)) return;
    e.preventDefault();
    const next = Math.min(last, Math.max(0, moves[e.key]));
    setFocusIndex(next);
    (containerRef.current?.children[next] as HTMLElement | undefined)?.focus();
  }

  if (phone) {
    return (
      <div aria-hidden="true" className="pointer-events-none grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${cell}px, 1fr))`, gap: `${gap}px` }}>
        {cells.map((c) => (
          <span key={c.id} className={cn("aspect-square rounded-[2px]", MOSAIC_CLASS[c.status], c.id === selectedId && "ring-1 ring-white ring-offset-1 ring-offset-card")} />
        ))}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      role="group"
      data-roving=""
      aria-label={t.ui.mosaic.label}
      onKeyDown={onKeyDown}
      className="grid"
      style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${cell}px, 1fr))`, gap: `${gap}px` }}
    >
      {cells.map((c, i) => (
        <button
          key={c.id}
          type="button"
          tabIndex={i === focusIndex ? 0 : -1}
          title={`${c.label} · ${mosaicStatusLabel(c.status)}`}
          aria-label={`${c.label}. ${mosaicStatusLabel(c.status)}`}
          aria-current={c.id === selectedId ? "true" : undefined}
          onClick={() => onSelect(c.id)}
          onFocus={() => setFocusIndex(i)}
          className={cn(
            "aspect-square cursor-pointer rounded-[2px] transition-transform duration-150 hover:scale-150 focus-visible:z-10 focus-visible:scale-[1.8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
            MOSAIC_CLASS[c.status],
            c.id === selectedId && "ring-1 ring-white ring-offset-1 ring-offset-card",
          )}
        />
      ))}
    </div>
  );
}
