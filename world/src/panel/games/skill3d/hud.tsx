import { useCallback, useState, type ReactNode, type Ref } from "react";
import { ArrowDown, FastForward, Hand, Move, MoveHorizontal } from "lucide-react";
import { Button } from "../../../ui/button";
import { Keys } from "../../../ui/kbd";
import { cn } from "../../../ui/utils";
import { HUD } from "./rules";

export type Tone = "mine" | "theirs" | "warn" | "plain";

const ring: Record<Tone, string> = {
  mine: "ring-dart-flight/60",
  theirs: "ring-dart-flight-them/60",
  warn: "ring-warning/60",
  plain: "ring-white/15",
};

const ink: Record<Tone, string> = {
  mine: "text-dart-flight",
  theirs: "text-dart-flight-them",
  warn: "text-warning",
  plain: "text-foreground",
};

export function Chip({ children, tone, data, pulse }: { children: ReactNode; tone?: Tone; data?: string; pulse?: boolean }) {
  return (
    <span data-chip={data} className={cn("inline-flex items-center gap-1.5 rounded-lg bg-black/60 px-2 py-1 text-[11px] font-medium text-foreground ring-1 ring-white/10", tone === "warn" && "text-warning ring-warning/40")}>
      {tone && tone !== "warn" && tone !== "plain" && <span className={cn("size-2 rounded-full", tone === "mine" ? "bg-dart-flight" : "bg-dart-flight-them", pulse && "animate-think")} />}
      {children}
    </span>
  );
}

export function Callout({ text, sub, tone, big, at = "top-12" }: { text: string; sub?: string; tone: Tone; big?: boolean; at?: string }) {
  return (
    <div data-callout className={cn("pointer-events-none absolute inset-x-0 flex justify-center px-4", at)}>
      <div className={cn("animate-land-in rounded-2xl bg-black/70 px-5 py-2.5 text-center ring-2 motion-reduce:animate-none", ring[tone])}>
        <div className={cn("font-bold tracking-wide", big ? "text-2xl uppercase" : "text-base", ink[tone])}>{text}</div>
        {sub && <div className="mt-0.5 text-[11px] text-foreground/85">{sub}</div>}
      </div>
    </div>
  );
}

export function SkipButton({ label, onSkip }: { label: string; onSkip: () => void }) {
  return (
    <Button data-action="skip" variant="secondary" size="sm" onClick={onSkip} className="h-7 gap-1 bg-black/60 px-2 text-[11px] ring-white/10">
      <FastForward className="size-3.5" aria-hidden="true" />
      {label}
    </Button>
  );
}

export type CoachTip = { icon: "drag" | "pull" | "hold" | "move"; label: string; keys?: string[] };

const tipIcon = { drag: MoveHorizontal, pull: ArrowDown, hold: Hand, move: Move };

export function Coach({ tips, at = "top-11" }: { tips: CoachTip[]; at?: string }) {
  return (
    <div data-coach className={cn("pointer-events-none absolute inset-x-0 flex flex-wrap justify-center gap-1 px-3", at)}>
      {tips.map((t) => {
        const Icon = tipIcon[t.icon];
        return (
          <span key={t.label} className="inline-flex animate-nudge items-center gap-1.5 rounded-lg bg-black/70 px-2 py-1 text-[11.5px] font-medium text-foreground ring-1 ring-dart-flight/50 motion-reduce:animate-none">
            <Icon className="size-3.5 text-dart-flight" aria-hidden="true" />
            {t.label}
            {t.keys && <Keys keys={t.keys} className="ml-0.5" />}
          </span>
        );
      })}
    </div>
  );
}

function read(key: string): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(`${HUD.hintKey}${key}`) === "1";
  } catch {
    return false;
  }
}

export function useHint(key: string): [boolean, () => void] {
  const [seen, setSeen] = useState(() => read(key));
  const done = useCallback(() => {
    setSeen(true);
    try {
      localStorage.setItem(`${HUD.hintKey}${key}`, "1");
    } catch {
      return;
    }
  }, [key]);
  return [seen, done];
}

export function fillMeter(rect: SVGRectElement | null, value: number, readout?: HTMLElement | null, text?: string): void {
  if (!rect) return;
  const v = Math.max(0, Math.min(1, value));
  const h = HUD.meter.h * v;
  rect.setAttribute("y", String(HUD.meter.h - h));
  rect.setAttribute("height", String(h));
  if (readout) readout.textContent = text ?? `${Math.round(v * 100)}%`;
}

export function Meter({ label, fill, readout, zone, zoneTone, live, data, onDown }: { label: string; fill: Ref<SVGRectElement>; readout?: Ref<HTMLSpanElement>; zone?: [number, number]; zoneTone?: "warn" | "good"; live: boolean; data: string; onDown?: (e: React.PointerEvent<HTMLDivElement>) => void }) {
  const { w, h } = HUD.meter;
  return (
    <div data-meter={data} onPointerDown={onDown} className={cn("absolute top-1/2 right-2 flex -translate-y-1/2 flex-col items-center gap-1 rounded-xl bg-black/60 px-1.5 pt-1.5 pb-1 ring-1 ring-white/10", live ? "cursor-ns-resize" : "opacity-60")}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="block overflow-visible">
        <rect x="0" y="0" width={w} height={h} rx="3" className="fill-white/10" />
        {zone && <rect x="0" y={h * (1 - zone[1])} width={w} height={h * (zone[1] - zone[0])} rx="2" className={zoneTone === "good" ? "fill-success/35" : "fill-warning/30"} />}
        <rect ref={fill} x="2" y={h} width={w - 4} height="0" rx="2" className="fill-dart-flight" />
        {[0.25, 0.5, 0.75].map((k) => (
          <line key={k} x1="0" x2={w} y1={h * k} y2={h * k} className="stroke-black/40" strokeWidth="1" />
        ))}
      </svg>
      <span className="text-[10px] font-medium text-muted-foreground">{label}</span>
      {readout && <span ref={readout} data-readout className="min-w-8 text-center text-[11px] leading-tight font-semibold whitespace-pre-line text-foreground tabular-nums" />}
    </div>
  );
}
