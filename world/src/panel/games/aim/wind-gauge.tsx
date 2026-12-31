import { useRef } from "react";
import type { WindView } from "../../../protocol";
import { cn } from "../../../ui/utils";
import { fillIn } from "../words";
import { WIND_HUD as H } from "./rules";
import { num, type AimWords } from "./words";

export type Push = { x: number; y: number; by: "owner" | "engram" };

export type GaugeLive = { set(speed: number, from: number): void };

export function towardDeg(from: number): number {
  return (((from + 180) % 360) + 360) % 360;
}

export function strength(speed: number): number {
  return Math.max(0, Math.min(H.bars, Math.ceil((speed / H.full) * H.bars - 1e-9)));
}

export function arrowLength(speed: number): number {
  return 0.35 + 0.65 * Math.min(1, speed / H.full);
}

export function towardWord(w: AimWords, from: number): string {
  const list = w.toward.split(",");
  const i = Math.round(((towardDeg(from) + 90) % 360) / 45) % 8;
  return list[i];
}

export function pushWords(w: AimWords, p: { x: number; y: number }): string {
  const x = Math.round(Math.abs(p.x));
  const y = Math.round(Math.abs(p.y));
  const parts: string[] = [];
  if (x >= 1) parts.push(fillIn(p.x < 0 ? w.pushLeft : w.pushRight, { n: x }));
  if (y >= 1) parts.push(fillIn(p.y < 0 ? w.pushLow : w.pushHigh, { n: y }));
  return parts.join(" · ") || "0 cm";
}

export function useGauge(): { live: GaugeLive; refs: { arrow: React.MutableRefObject<SVGGElement | null>; speed: React.MutableRefObject<HTMLElement | null>; bars: React.MutableRefObject<HTMLElement | null> } } {
  const arrow = useRef<SVGGElement | null>(null);
  const speedEl = useRef<HTMLElement | null>(null);
  const bars = useRef<HTMLElement | null>(null);
  const shown = useRef({ text: "", deg: -1, len: -1, bars: -1 });
  const live: GaugeLive = {
    set(speed, from) {
      const s = shown.current;
      const deg = Math.round(towardDeg(from));
      const len = Math.round(arrowLength(speed) * 100) / 100;
      if (arrow.current && (deg !== s.deg || len !== s.len)) {
        s.deg = deg;
        s.len = len;
        arrow.current.setAttribute("transform", `rotate(${deg}) scale(1 ${len})`);
      }
      const text = speed.toFixed(1);
      if (speedEl.current && text !== s.text) {
        s.text = text;
        speedEl.current.dataset.speed = text;
      }
      const b = strength(speed);
      if (bars.current && b !== s.bars) {
        s.bars = b;
        bars.current.dataset.bars = String(b);
        Array.from(bars.current.children).forEach((c, i) => (i >= b ? c.setAttribute("data-off", "") : c.removeAttribute("data-off")));
      }
    },
  };
  return { live, refs: { arrow, speed: speedEl, bars } };
}

export function WindGauge({ wind, w, lang, gauge, speedText }: { wind: WindView; w: AimWords; lang: "tr" | "en"; gauge: ReturnType<typeof useGauge>; speedText: (el: HTMLElement | null) => void }) {
  const calm = wind.speed < 0.05;
  const lo = wind.speed * (1 - wind.gust);
  const hi = wind.speed * (1 + wind.gust);
  const r = H.ring;
  const len = arrowLength(wind.speed);
  return (
    <div data-wind className="pointer-events-none flex flex-col items-end gap-1" role="img" aria-label={calm ? w.calm : fillIn(w.windGauge, { speed: num(wind.speed, lang), dir: towardWord(w, wind.from) })}>
      {/* Below a 384 px HUD (a narrow pane) the gauge is one compact strip: a smaller compass, the label, speed and
          bars on one line and the gusts under them, so the wind, the hint card and the power meter fit the canvas. */}
      <div className="flex items-center gap-1.5 bg-black/70 py-1 pr-2 pl-1 text-white ring-1 ring-white/15 @sm:gap-2 @sm:py-1.5 @sm:pr-2.5 @sm:pl-1.5">
        <svg data-wind-compass viewBox={`${-r - 4} ${-r - 4} ${2 * r + 8} ${2 * r + 8}`} className="size-8 shrink-0 @sm:size-12" aria-hidden="true">
          <circle r={r} fill="black" fillOpacity="0.35" stroke="white" strokeOpacity="0.35" strokeWidth="1.5" />
          {[0, 90, 180, 270].map((a) => (
            <rect key={a} x={-0.9} y={-r} width={1.8} height={4} fill="white" fillOpacity="0.5" transform={`rotate(${a})`} />
          ))}
          <g transform={`translate(0 ${-r + 1})`}>
            <circle r={4.2} className="fill-white" stroke="black" strokeWidth="0.6" />
            <circle r={2.6} className="fill-sky-500" />
            <circle r={1.2} className="fill-warning" />
          </g>
          <rect x={-2.4} y={r - 4.5} width={4.8} height={4.8} className="fill-dart-flight" transform={`rotate(45 0 ${r - 2.1})`} />
          {!calm && (
            <g
              ref={(el) => {
                gauge.refs.arrow.current = el;
              }}
              data-wind-arrow
              transform={`rotate(${Math.round(towardDeg(wind.from))}) scale(1 ${len})`}
            >
              <path d={`M -2.6 ${r * 0.62} L 2.6 ${r * 0.62} L 2.6 ${-r * 0.28} L 6.5 ${-r * 0.28} L 0 ${-r * 0.82} L -6.5 ${-r * 0.28} L -2.6 ${-r * 0.28} Z`} className="fill-warning" stroke="black" strokeOpacity="0.6" strokeWidth="1" />
            </g>
          )}
        </svg>
        <div className="flex flex-col items-start leading-none">
          <div className="flex items-end gap-1.5 @sm:flex-col @sm:items-start @sm:gap-0">
          <span className="text-[10px] font-medium tracking-wide text-white/65 uppercase">{w.wind}</span>
          <b
            ref={(el) => {
              gauge.refs.speed.current = el;
              speedText(el);
            }}
            className="text-[13px] font-bold tabular-nums @sm:mt-1 @sm:text-[15px]"
          >
            {calm ? w.calm : `${num(wind.speed, lang)} m/s`}
          </b>
          <span
            ref={(el) => {
              gauge.refs.bars.current = el;
            }}
            data-wind-bars
            className="flex items-end gap-[2px] @sm:mt-1"
          >
            {Array.from({ length: H.bars }, (_, i) => (
              <span key={i} data-off={i >= strength(wind.speed) ? "" : undefined} className="w-[5px] bg-warning data-[off]:opacity-25" style={{ height: `${4 + i * 2}px` }} />
            ))}
          </span>
          </div>
          {!calm && (
            <span data-wind-gusts className="mt-0.5 text-[9.5px] text-white/70 tabular-nums @sm:mt-1">
              {fillIn(w.gustRange, { lo: num(lo, lang), hi: num(hi, lang), deg: Math.round(wind.wobble) })}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export function PushChip({ push, w }: { push: Push | null; w: AimWords }) {
  if (!push) return null;
  return (
    <span data-wind-push className={cn("bg-black/60 px-2 py-0.5 text-[10.5px] tabular-nums ring-1 ring-white/10", push.by === "owner" ? "text-dart-flight" : "text-dart-flight-them")}>
      {w.lastPush}: {pushWords(w, push)}
    </span>
  );
}
