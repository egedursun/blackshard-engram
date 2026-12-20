import { useEffect, useId, useRef, useState, type MouseEvent } from "react";

import { Brain } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";

import { BrainCanvas, type BrainCanvasState } from "./brain-canvas";
import { useBrain } from "./brain-provider";
import { percentLabel } from "./fill";
import { useOrbMode } from "./live";

export const BRAIN_BOX = 112;

const R = 23;
const E = BRAIN_BOX - 1;
const OUTLINE = `M ${BRAIN_BOX / 2} 1 H ${E - R} A ${R} ${R} 0 0 1 ${E} ${1 + R} V ${E - R} A ${R} ${R} 0 0 1 ${E - R} ${E} H ${1 + R} A ${R} ${R} 0 0 1 1 ${E - R} V ${1 + R} A ${R} ${R} 0 0 1 ${1 + R} 1 Z`;

export function BrainWidget() {
  const { fill, loaded, open, openBrain } = useBrain();
  const orb = useOrbMode();
  const [state, setState] = useState<BrainCanvasState>("loading");
  const [replayKey, setReplayKey] = useState(0);
  const pending = useRef<number | null>(null);
  const gradient = useId();

  useEffect(
    () => () => {
      if (pending.current !== null) window.clearTimeout(pending.current);
    },
    [],
  );

  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (pending.current !== null) window.clearTimeout(pending.current);
    pending.current = null;
    if (e.detail === 0) {
      openBrain();
      return;
    }
    if (e.detail >= 3) {
      setReplayKey((k) => k + 1);
      return;
    }
    pending.current = window.setTimeout(() => {
      pending.current = null;
      openBrain();
    }, 240);
  };
  const pct = loaded ? fill.overall : 0;
  const label = percentLabel(pct);
  const dash = Math.max(0, Math.min(100, pct * 100));

  return (
    <div className="group/brain pointer-events-auto relative">
      <button
        type="button"
        onClick={onClick}
        aria-label={t.brain.widget.label(label)}
        className="relative block cursor-pointer rounded-[24px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        style={{ width: BRAIN_BOX, height: BRAIN_BOX }}
      >
        <span className="absolute inset-0 rounded-[24px] bg-[radial-gradient(120%_90%_at_50%_30%,rgba(44,52,110,.55),rgba(10,12,28,.82)_62%)] shadow-[0_18px_40px_-18px_rgba(0,0,0,.9)] transition-transform duration-300 group-hover/brain:scale-[1.02]" />
        <BrainCanvas
          className="absolute inset-[3px] rounded-[21px]"
          units={fill.units}
          pulse={fill.pulse}
          orb={orb}
          active={!open}
          stride={3}
          tilt={-0.32}
          contain={1.04}
          replayKey={replayKey}
          onState={setState}
        />
        {state !== "ready" && (
          <span className="absolute inset-0 grid place-items-center">
            {state === "unsupported" ? (
              <span className="text-[18px] font-semibold tabular-nums text-foreground">{label}</span>
            ) : (
              <span className="size-12 animate-pulse rounded-full bg-[radial-gradient(circle,rgba(139,92,246,.35),transparent_70%)]" />
            )}
          </span>
        )}
        <svg className="pointer-events-none absolute inset-0 overflow-visible" viewBox={`0 0 ${BRAIN_BOX} ${BRAIN_BOX}`} width={BRAIN_BOX} height={BRAIN_BOX} aria-hidden="true">
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#a78bfa" />
              <stop offset="0.55" stopColor="#22d3ee" />
              <stop offset="1" stopColor="#f472b6" />
            </linearGradient>
          </defs>
          <path d={OUTLINE} fill="none" stroke="rgba(255,255,255,.09)" strokeWidth="1.5" />
          {dash > 0 && (
            <path
              d={OUTLINE}
              fill="none"
              stroke={`url(#${gradient})`}
              strokeWidth="2"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${dash} ${100 - dash}`}
              className="transition-[stroke-dasharray] duration-1000 ease-out [filter:drop-shadow(0_0_3px_rgba(34,211,238,.55))]"
            />
          )}
        </svg>
        {orb > 0 && (
          <span className={cn("absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full px-2 py-px text-[10px] font-medium tracking-wide backdrop-blur", orb === 2 ? "bg-amber-400/15 text-amber-200" : "bg-fuchsia-400/15 text-fuchsia-200")}>
            {orb === 2 ? t.brain.orb.speaking : t.brain.orb.listening}
          </span>
        )}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute top-full right-0 z-10 mt-2 translate-y-1 whitespace-nowrap rounded-lg bg-popover/95 px-2.5 py-1.5 text-[12px] text-popover-foreground opacity-0 shadow-lg ring-1 ring-border transition-all duration-150 group-focus-within/brain:translate-y-0 group-focus-within/brain:opacity-100 group-hover/brain:translate-y-0 group-hover/brain:opacity-100"
      >
        {t.brain.widget.tooltip(
          <span key="pct" className="font-semibold tabular-nums">
            {label}
          </span>,
        )}
      </span>
    </div>
  );
}

export function BrainChip() {
  const { fill, loaded, openBrain } = useBrain();
  const label = percentLabel(loaded ? fill.overall : 0);
  return (
    <button
      type="button"
      onClick={() => openBrain()}
      aria-label={t.brain.widget.label(label)}
      className="hit-44 inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-background/60 px-2.5 text-[14px] font-semibold tabular-nums text-foreground ring-1 ring-inset ring-white/10 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Brain className="size-4 text-brand-lavender" aria-hidden="true" />
      {label}
    </button>
  );
}
