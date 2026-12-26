import { type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import { ARCHERY, DART } from "./skill-rules";
import { cn } from "./utils";

export type Point = { x: number; y: number };
export type Landed = { x: number; y: number; mine: boolean; key: string };

const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

function nudge(e: KeyboardEvent, p: Point, step: number): Point | null {
  const d = KEYS[e.key];
  if (!d) return null;
  e.preventDefault();
  const k = e.shiftKey ? 4 : 1;
  return { x: p.x + d[0] * step * k, y: p.y + d[1] * step * k };
}

function fromPointer(e: PointerEvent<SVGSVGElement>, half: number): Point {
  const r = e.currentTarget.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) / Math.max(r.width, 1)) * 2 * half - half,
    y: half - ((e.clientY - r.top) / Math.max(r.height, 1)) * 2 * half,
  };
}

function polar(r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [r * Math.sin(a), -r * Math.cos(a)];
}

function wedge(r0: number, r1: number, a0: number, a1: number): string {
  const [x0, y0] = polar(r1, a0);
  const [x1, y1] = polar(r1, a1);
  const [x2, y2] = polar(r0, a1);
  const [x3, y3] = polar(r0, a0);
  return `M${x0} ${y0}A${r1} ${r1} 0 0 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 0 0 ${x3} ${y3}Z`;
}

function Aim({ at, size }: { at: Point; size: number }) {
  return (
    <g data-aim transform={`translate(${at.x} ${-at.y})`} className="pointer-events-none">
      <circle r={size} className="fill-none stroke-board-mark" strokeWidth={size * 0.16} />
      <path d={`M${-size * 1.7} 0H${-size * 0.45}M${size * 0.45} 0H${size * 1.7}M0 ${-size * 1.7}V${-size * 0.45}M0 ${size * 0.45}V${size * 1.7}`} className="stroke-board-mark" strokeWidth={size * 0.12} strokeLinecap="round" />
    </g>
  );
}

type FaceProps = { aim: Point | null; landed: Landed[]; onAim?: (p: Point) => void; label: string; className?: string };

function Face({ half, step, aim, onAim, label, className, children }: { half: number; step: number; aim: Point | null; onAim?: (p: Point) => void; label: string; className?: string; children: ReactNode }) {
  const live = !!onAim;
  return (
    <svg
      viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}
      role={live ? "application" : "img"}
      aria-label={label}
      tabIndex={live ? 0 : undefined}
      onPointerDown={live ? (e) => onAim?.(fromPointer(e, half)) : undefined}
      onPointerMove={live ? (e) => e.buttons === 1 && onAim?.(fromPointer(e, half)) : undefined}
      onKeyDown={
        live
          ? (e) => {
              const next = nudge(e, aim ?? { x: 0, y: 0 }, step);
              if (next) onAim?.(next);
            }
          : undefined
      }
      className={cn("block aspect-square w-full touch-none rounded-full outline-none select-none focus-visible:ring-2 focus-visible:ring-board-mark/70", live && "cursor-crosshair", className)}
    >
      {children}
    </svg>
  );
}

function Mark({ at, mine, r, shaft }: { at: Landed; mine: boolean; r: number; shaft: number }) {
  return (
    <g data-landed={mine ? "mine" : "theirs"} transform={`translate(${at.x} ${-at.y})`}>
      <g className="origin-center animate-land-in [transform-box:fill-box] motion-reduce:animate-none">
        <line x1={0} y1={0} x2={shaft * 0.7} y2={shaft} className="stroke-dart-black" strokeWidth={r * 0.55} strokeLinecap="round" />
        <circle r={r * 1.5} className={mine ? "fill-dart-flight/35" : "fill-dart-flight-them/35"} />
        <circle r={r} className={cn("stroke-dart-rim", mine ? "fill-dart-flight" : "fill-dart-flight-them")} strokeWidth={r * 0.3} />
      </g>
    </g>
  );
}

export function DartBoard({ aim, landed, onAim, label, className }: FaceProps) {
  const seg = DART.order.map((n, i) => ({ n, i, a0: i * 18 - 9, a1: i * 18 + 9 }));
  return (
    <Face half={DART.view} step={DART.nudge} aim={aim} onAim={onAim} label={label} className={className}>
      <circle r={DART.view - 2} className="fill-dart-rim" />
      <circle r={DART.board + 3} className="fill-dart-black" />
      {seg.map(({ n, i, a0, a1 }) => (
        <g key={n} data-segment={n}>
          <path d={wedge(DART.outer, DART.triple[0], a0, a1)} className={i % 2 ? "fill-dart-cream" : "fill-dart-black"} />
          <path d={wedge(DART.triple[0], DART.triple[1], a0, a1)} className={i % 2 ? "fill-dart-green" : "fill-dart-red"} />
          <path d={wedge(DART.triple[1], DART.double[0], a0, a1)} className={i % 2 ? "fill-dart-cream" : "fill-dart-black"} />
          <path d={wedge(DART.double[0], DART.double[1], a0, a1)} className={i % 2 ? "fill-dart-green" : "fill-dart-red"} />
        </g>
      ))}
      <circle r={DART.outer} className="fill-dart-green" />
      <circle r={DART.bull} className="fill-dart-red" />
      <g className="fill-none stroke-dart-wire/70" strokeWidth={0.8}>
        {[DART.bull, DART.outer, ...DART.triple, ...DART.double].map((r) => (
          <circle key={r} r={r} />
        ))}
        {seg.map(({ n, a0 }) => {
          const [x0, y0] = polar(DART.outer, a0);
          const [x1, y1] = polar(DART.double[1], a0);
          return <line key={n} x1={x0} y1={y0} x2={x1} y2={y1} />;
        })}
      </g>
      {seg.map(({ n, i }) => {
        const [x, y] = polar(DART.numbers, i * 18);
        return (
          <text key={n} x={x} y={y} dy="0.35em" textAnchor="middle" className="fill-dart-cream font-semibold" fontSize={17}>
            {n}
          </text>
        );
      })}
      {landed.map((l) => (
        <Mark key={l.key} at={l} mine={l.mine} r={4.2} shaft={12} />
      ))}
      {aim && onAim && <Aim at={aim} size={9} />}
    </Face>
  );
}

const RING_FILL = ["fill-target-white", "fill-target-white", "fill-target-black", "fill-target-black", "fill-target-blue", "fill-target-blue", "fill-target-red", "fill-target-red", "fill-target-gold", "fill-target-gold"];

export function ArcheryTarget({ aim, landed, onAim, label, className }: FaceProps) {
  const width = ARCHERY.face / ARCHERY.rings;
  return (
    <Face half={ARCHERY.view} step={ARCHERY.nudge} aim={aim} onAim={onAim} label={label} className={cn("rounded-2xl", className)}>
      <rect x={-ARCHERY.view} y={-ARCHERY.view} width={ARCHERY.view * 2} height={ARCHERY.view * 2} rx={10} className="fill-lane-grain" />
      <circle r={ARCHERY.face + 3} className="fill-lane" />
      {RING_FILL.map((fill, i) => (
        <circle key={i} data-ring={i + 1} r={ARCHERY.face - i * width} className={cn(fill, i >= 2 && i < 4 ? "stroke-target-white/40" : "stroke-target-line")} strokeWidth={0.25} />
      ))}
      <circle r={ARCHERY.inner} className="fill-none stroke-target-black/50" strokeWidth={0.2} strokeDasharray="0.6 0.5" />
      <path d="M-1 0H1M0 -1V1" className="stroke-target-black/50" strokeWidth={0.2} />
      {landed.map((l) => (
        <Mark key={l.key} at={l} mine={l.mine} r={1.3} shaft={4} />
      ))}
      {aim && onAim && <Aim at={aim} size={3} />}
    </Face>
  );
}
