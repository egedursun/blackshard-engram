import { useCallback, useState, type ReactNode, type Ref } from "react";
import { FastForward, MousePointer2 } from "lucide-react";
import { Button } from "../../../ui/button";
import { Keys } from "../../../ui/kbd";
import { cn } from "../../../ui/utils";
import { octagon } from "./outline";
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

export type HintRow = { keys?: string[]; mouse?: string; label: string };

export function HintCard({ title, rows, ok, onClose }: { title: string; rows: HintRow[]; ok: string; onClose: () => void }) {
  return (
    <div data-howto className="absolute inset-0 grid place-items-center bg-black/35 p-4">
      <div className="w-full max-w-[300px] animate-result-in rounded-2xl bg-popover/95 p-3.5 ring-1 ring-white/15 motion-reduce:animate-none">
        <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-foreground">
          <svg width="14" height="14" viewBox="-1 -1 2 2" aria-hidden="true">
            <polygon points={octagon(0, 0, 0.95)} className="fill-dart-flight" />
          </svg>
          {title}
        </div>
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li key={r.label} className="flex items-center justify-between gap-3 text-[12px] text-foreground/90">
              <span>{r.label}</span>
              <span className="flex shrink-0 items-center gap-1.5">
                {r.mouse && (
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
                    <MousePointer2 className="size-3" aria-hidden="true" />
                    {r.mouse}
                  </span>
                )}
                {r.keys && <Keys keys={r.keys} />}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex justify-end">
          <Button data-action="hint-ok" size="sm" onClick={onClose} className="h-7 px-3 text-[12px]">
            {ok}
          </Button>
        </div>
      </div>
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

export function fillMeter(rect: SVGRectElement | null, value: number): void {
  if (!rect) return;
  const v = Math.max(0, Math.min(1, value));
  const h = HUD.meter.h * v;
  rect.setAttribute("y", String(HUD.meter.h - h));
  rect.setAttribute("height", String(h));
}

export function Meter({ label, fill, zone, zoneTone, live, data, onDown }: { label: string; fill: Ref<SVGRectElement>; zone?: [number, number]; zoneTone?: "warn" | "good"; live: boolean; data: string; onDown?: (e: React.PointerEvent<HTMLDivElement>) => void }) {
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
    </div>
  );
}
