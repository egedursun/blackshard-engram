import { useCallback, useRef, useState } from "react";
import { FastForward, Hand, Mouse, Sparkles, type LucideIcon } from "lucide-react";
import { Button } from "../../../ui/button";
import { IconTile, type IconTone } from "../../../ui/icon-tile";
import { Keys } from "../../../ui/kbd";
import { cn } from "../../../ui/utils";
import { fillIn } from "../words";
import { useControlWords, type ControlWords, type SkillKind } from "./control-words";
import { HUD } from "./rules";
import { meterTicker } from "./tick";

export { Callout } from "./hud";

export type Zone = "low" | "sweet" | "high";

export function zoneOf(v: number, sweet: [number, number]): Zone {
  return v < sweet[0] ? "low" : v > sweet[1] ? "high" : "sweet";
}

export type MeterRefs = { root: React.RefObject<HTMLDivElement | null>; fill: React.RefObject<SVGRectElement | null>; readout: React.RefObject<HTMLSpanElement | null> };

export function usePowerMeter(sweet: [number, number]): MeterRefs & { set(v: number, text?: string, zone?: Zone): void } {
  const root = useRef<HTMLDivElement | null>(null);
  const fill = useRef<SVGRectElement | null>(null);
  const readout = useRef<HTMLSpanElement | null>(null);
  const band = useRef(sweet);
  band.current = sweet;
  const tick = useRef<((v: number) => boolean) | null>(null);
  tick.current ??= meterTicker();
  return {
    root,
    fill,
    readout,
    set(v, text, force) {
      const k = Math.max(0, Math.min(1, v));
      tick.current?.(k);
      const h = HUD.meter.h * k;
      fill.current?.setAttribute("y", String(HUD.meter.h - h));
      fill.current?.setAttribute("height", String(h));
      const zone = k <= 0 ? "idle" : (force ?? zoneOf(k, band.current));
      if (root.current && root.current.getAttribute("data-zone") !== zone) root.current.setAttribute("data-zone", zone);
      if (readout.current) readout.current.textContent = text ?? `${Math.round(k * 100)}%`;
    },
  };
}

export function PowerMeter({ kind, sweet, meter, live, onDown, label }: { kind: SkillKind; sweet: [number, number]; meter: MeterRefs; live: boolean; onDown?: (e: React.PointerEvent<HTMLDivElement>) => void; label?: string }) {
  const w = useControlWords();
  const { w: width, h } = HUD.meter;
  return (
    <div
      ref={meter.root}
      data-meter="power"
      data-kind={kind}
      data-zone="idle"
      onPointerDown={onDown}
      className={cn("group flex shrink-0 flex-col items-center gap-1 rounded-xl bg-black/60 px-1.5 pt-1.5 pb-1 ring-1 ring-white/10", live ? (onDown ? "pointer-events-auto cursor-ns-resize" : "") : "opacity-60")}
    >
      {/* Shorter in a narrow HUD (under 384 px), so the meter fits beside the hint card between the top and bottom rows;
          the same scale, drawn into the CSS height. */}
      <svg width={width} viewBox={`0 0 ${width} ${h}`} preserveAspectRatio="none" aria-hidden="true" className="block h-[112px] overflow-visible @sm:h-[150px]">
        <rect x="0" y="0" width={width} height={h} rx="3" className="fill-white/10" />
        <rect data-band x="0" y={h * (1 - sweet[1])} width={width} height={Math.max(2, h * (sweet[1] - sweet[0]))} rx="2" className="fill-success/40" />
        <rect ref={meter.fill} x="2" y={h} width={width - 4} height="0" rx="2" className="fill-white/90 transition-[fill] duration-100 group-data-[zone=high]:fill-warning group-data-[zone=sweet]:fill-success" />
        {[0.25, 0.5, 0.75].map((k) => (
          <line key={k} x1="0" x2={width} y1={h * k} y2={h * k} className="stroke-black/40" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <span className="text-[10px] font-medium text-muted-foreground">{label ?? w.power[kind]}</span>
      <span ref={meter.readout} data-readout className="min-w-8 text-center text-[11px] leading-tight font-semibold whitespace-pre-line text-foreground tabular-nums">
        0%
      </span>
    </div>
  );
}

function seen(kind: SkillKind): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(`${HUD.hintKey}${kind}`) === "1";
  } catch {
    return false;
  }
}

export function useFirstHint(kind: SkillKind): { open: boolean; done: () => void } {
  const [open, setOpen] = useState(() => !seen(kind));
  const done = useCallback(() => {
    setOpen(false);
    try {
      localStorage.setItem(`${HUD.hintKey}${kind}`, "1");
    } catch {
      return;
    }
  }, [kind]);
  return { open, done };
}

export type HintRow = { icon: LucideIcon; tone: IconTone; title: string; how: string; keys: string[] };

export function hintRows(w: ControlWords, kind: SkillKind): HintRow[] {
  const extra = w.extra[kind];
  return [
    { icon: Mouse, tone: "cyan", title: w.aim, how: w.aimHow[kind], keys: ["←", "→"] },
    { icon: Hand, tone: "violet", title: w.power[kind], how: fillIn(w.powerHow, { verb: w.verb[kind] }), keys: [w.space] },
    { icon: Sparkles, tone: "pink", title: extra.title, how: extra.how, keys: extra.keys },
  ];
}

export function HintCard({ kind, onDone }: { kind: SkillKind; onDone: () => void }) {
  const w = useControlWords();
  const rows = hintRows(w, kind);
  return (
    <div data-hint-card data-kind={kind} className="pointer-events-none flex w-full justify-center">
      <div className="w-full max-w-md rounded-xl bg-popover/92 px-2.5 py-2 shadow-lg ring-1 ring-brand-violet/40 @sm:px-3 @sm:py-2.5">
        <p className="text-xs font-semibold text-brand-lavender">{w.title}</p>
        <ol className="mt-1 space-y-1 @sm:mt-1.5 @sm:space-y-1.5">
          {rows.map((r) => (
            <li key={r.title} data-hint-row className="flex items-center gap-2 text-[11px] text-foreground @sm:text-[13px]">
              {/* The icon only decorates the row's title, so a narrow HUD leaves it out to give the words the width. */}
              <IconTile icon={r.icon} tone={r.tone} className="hidden size-6 shrink-0 @sm:grid" />
              <span className="min-w-0 flex-1 leading-tight @sm:leading-snug">
                <span className="font-semibold">{r.title}</span> <span className="text-muted-foreground">{r.how}</span>
              </span>
              {r.keys.length > 0 && <Keys keys={r.keys} className="hidden shrink-0 @sm:inline-flex" />}
            </li>
          ))}
        </ol>
        <div className="mt-1.5 flex items-center justify-end gap-2 @sm:mt-2">
          <p className="hidden min-w-0 flex-1 text-[11px] text-muted-foreground @sm:block">{w.shift}</p>
          <Button size="sm" className="pointer-events-auto h-6 @sm:h-7" onClick={onDone} data-action="hint-done">
            {w.gotIt}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function SkipButton({ onSkip, label }: { onSkip: () => void; label?: string }) {
  const w = useControlWords();
  return (
    <Button data-action="skip" variant="secondary" size="sm" onClick={onSkip} aria-label={label} className="pointer-events-auto h-8 shrink-0 gap-1.5 bg-black/70 px-3 text-xs ring-1 ring-white/15">
      <FastForward className="size-3.5" aria-hidden="true" />
      {w.skip}
    </Button>
  );
}
