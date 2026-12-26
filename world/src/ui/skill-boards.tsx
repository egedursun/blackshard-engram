import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import { ARCHERY, BOWLING, DART, POOL } from "./skill-rules";
import { cn } from "./utils";

export type Point = { x: number; y: number };
export type Landed = { x: number; y: number; mine: boolean; key: string };

function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function usePlayback(key: string | null, ms: number): number {
  const seen = useRef(key);
  const [progress, setProgress] = useState(1);
  useEffect(() => {
    if (key === seen.current) return;
    const before = seen.current;
    seen.current = key;
    if (key === null || ms <= 0 || reducedMotion() || typeof requestAnimationFrame !== "function") {
      setProgress(1);
      return;
    }
    let raf = 0;
    let done = false;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      setProgress(k);
      if (k < 1) raf = requestAnimationFrame(step);
      else done = true;
    };
    setProgress(0);
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      if (!done) seen.current = before;
    };
  }, [key, ms]);
  return progress;
}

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

export type BowlingLaneProps = {
  width: number;
  lane: number;
  pins: number[][];
  standing: boolean[];
  path: number[][] | null;
  down: number[];
  gutter: boolean;
  progress: number;
  mine: boolean;
  release: number | null;
  target: number | null;
  label: string;
  className?: string;
};

export function BowlingLane({ width, lane, pins, standing, path, down, gutter, progress, mine, release, target, label, className }: BowlingLaneProps) {
  const scale = 150 / width;
  const gutterPx = BOWLING.ball * scale * 1.25;
  const w = width * scale + gutterPx * 2 + BOWLING.pad * 2;
  const h = BOWLING.pad * 2 + BOWLING.deckShown + BOWLING.laneShown;
  const sx = (x: number) => w / 2 + x * scale;
  const sy = (y: number) =>
    y >= lane ? BOWLING.pad + (1 - Math.min(1, (y - lane) / BOWLING.deck)) * BOWLING.deckShown : BOWLING.pad + BOWLING.deckShown + (1 - Math.max(0, y) / lane) * BOWLING.laneShown;
  const rolling = progress < 1;
  const roll = path && path.length > 1 ? path : null;
  const at = (() => {
    if (!roll || !rolling) return null;
    const f = Math.min(roll.length - 1, progress * 1.15 * (roll.length - 1));
    const i = Math.floor(f);
    const k = f - i;
    const a = roll[i];
    const b = roll[Math.min(roll.length - 1, i + 1)];
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  })();
  const hit = !rolling || progress * 1.15 >= 1;
  const arrows = [-3, -2, -1, 0, 1, 2, 3];
  const laneTop = sy(lane);
  const laneBottom = sy(0);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className={cn("mx-auto block h-auto w-full max-w-[260px] select-none", className)}>
      <rect x={BOWLING.pad} y={BOWLING.pad - 6} width={w - BOWLING.pad * 2} height={h - BOWLING.pad * 2 + 12} rx={10} className="fill-lane-gutter" />
      <rect x={sx(-width / 2)} y={BOWLING.pad} width={width * scale} height={h - BOWLING.pad * 2} rx={3} className="fill-lane" />
      {Array.from({ length: 9 }, (_, i) => (
        <line key={i} x1={sx(-width / 2 + ((i + 1) * width) / 10)} x2={sx(-width / 2 + ((i + 1) * width) / 10)} y1={BOWLING.pad} y2={h - BOWLING.pad} className="stroke-lane-grain" strokeWidth={1} />
      ))}
      <line x1={sx(-width / 2)} x2={sx(width / 2)} y1={laneTop} y2={laneTop} className="stroke-lane-arrow/60" strokeWidth={1.5} strokeDasharray="4 3" />
      {arrows.map((k) => {
        const x = sx((k * width) / 9);
        const y = sy(lane * 0.28) - Math.abs(k) * 6;
        return <path key={k} d={`M${x - 4} ${y + 6}L${x} ${y}L${x + 4} ${y + 6}Z`} className="fill-lane-arrow" />;
      })}
      <line x1={sx(-width / 2)} x2={sx(width / 2)} y1={laneBottom} y2={laneBottom} className="stroke-pin-band" strokeWidth={2} />
      {roll && (
        <polyline points={roll.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ")} className={cn("fill-none", mine ? "stroke-ball-mine/45" : "stroke-ball-them/45")} strokeWidth={2.4} strokeDasharray={gutter ? "3 3" : undefined} strokeLinecap="round" />
      )}
      {release !== null && target !== null && (
        <g data-bowl-aim className="pointer-events-none">
          <line x1={sx(release)} y1={laneBottom} x2={sx(target)} y2={laneTop} className="stroke-board-mark/80" strokeWidth={1.6} strokeDasharray="5 4" />
          <circle cx={sx(release)} cy={laneBottom} r={5} className="fill-board-mark" />
          <circle cx={sx(target)} cy={laneTop} r={4} className="fill-none stroke-board-mark" strokeWidth={1.6} />
        </g>
      )}
      {pins.map(([x, y], i) => {
        const falls = down.includes(i);
        const up = standing[i] || (falls && !hit);
        const fell = falls && hit;
        if (!up && !fell) return null;
        const r = BOWLING.pin * scale;
        return (
          <g key={i} data-pin={i + 1} data-standing={up ? "yes" : "no"} transform={`translate(${sx(x)} ${sy(y)})`}>
            <g className={cn("origin-center [transform-box:fill-box]", fell && "animate-pin-fall motion-reduce:animate-none")} style={fell ? ({ "--fall": `${x >= 0 ? 80 : -80}deg` } as CSSProperties) : undefined}>
              <circle r={r * 1.2} className="fill-pin stroke-lane-arrow/40" strokeWidth={0.8} opacity={fell ? 0.25 : 1} />
              <circle r={r * 0.62} className="fill-none stroke-pin-band" strokeWidth={1.4} opacity={fell ? 0.25 : 1} />
            </g>
          </g>
        );
      })}
      {at && <circle data-ball cx={sx(at[0])} cy={sy(at[1])} r={BOWLING.ball * scale} className={cn(mine ? "fill-ball-mine" : "fill-ball-them", "stroke-dart-rim/60")} strokeWidth={1} />}
    </svg>
  );
}

export type Ball = { id: number; x: number; y: number };

const BALL_FILL = ["fill-ball-cue", "fill-ball-1", "fill-ball-2", "fill-ball-3", "fill-ball-4", "fill-ball-5", "fill-ball-6", "fill-ball-7", "fill-ball-8"];

function PoolBall({ b, r, clip }: { b: Ball; r: number; clip: string }) {
  const stripe = b.id >= 9;
  const fill = BALL_FILL[stripe ? b.id - 8 : b.id] ?? "fill-ball-cue";
  return (
    <g data-ball={b.id} transform={`translate(${b.x} ${b.y})`}>
      <circle r={r} className={stripe ? "fill-ball-cue" : fill} />
      {stripe && <rect x={-r} y={-r * 0.52} width={r * 2} height={r * 1.04} className={fill} clipPath={`url(#${clip})`} />}
      {b.id !== 0 && <circle r={r * 0.42} className="fill-ball-cue" />}
      <circle r={r} className="fill-none stroke-ball-8/50" strokeWidth={0.25} />
    </g>
  );
}

export type PoolTableProps = {
  width: number;
  height: number;
  ball: number;
  balls: Ball[];
  angle: number | null;
  power: number;
  onAngle?: (deg: number) => void;
  label: string;
  className?: string;
};

export function PoolTable({ width, height, ball, balls, angle, power, onAngle, label, className }: PoolTableProps) {
  const clip = useId().replace(/:/g, "");
  const s = 100;
  const W = width * s;
  const H = height * s;
  const rail = POOL.rail * s;
  const r = ball * s;
  const to = (b: Ball): Ball => ({ id: b.id, x: b.x * s, y: H - b.y * s });
  const cue = balls.find((b) => b.id === 0);
  const live = !!onAngle && !!cue;
  const point = (e: PointerEvent<SVGSVGElement>) => {
    if (!cue) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / Math.max(box.width, 1)) * (W + rail * 2) - rail;
    const y = ((e.clientY - box.top) / Math.max(box.height, 1)) * (H + rail * 2) - rail;
    const c = to(cue);
    const deg = (Math.atan2(c.y - y, x - c.x) * 180) / Math.PI;
    onAngle?.((deg + 360) % 360);
  };
  const pockets: [number, number, number][] = [
    [0, 0, POOL.corner],
    [W / 2, -0.01 * s, POOL.side],
    [W, 0, POOL.corner],
    [0, H, POOL.corner],
    [W / 2, H + 0.01 * s, POOL.side],
    [W, H, POOL.corner],
  ];
  const c = cue ? to(cue) : null;
  const rad = angle === null ? 0 : (angle * Math.PI) / 180;
  const dir = [Math.cos(rad), -Math.sin(rad)];
  const back = r * 1.6 + power * 14;
  return (
    <svg
      viewBox={`${-rail} ${-rail} ${W + rail * 2} ${H + rail * 2}`}
      role={live ? "application" : "img"}
      aria-label={label}
      tabIndex={live ? 0 : undefined}
      onPointerDown={live ? point : undefined}
      onPointerMove={live ? (e) => e.buttons === 1 && point(e) : undefined}
      onKeyDown={
        live
          ? (e) => {
              const d = e.key === "ArrowLeft" || e.key === "ArrowUp" ? 1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? -1 : 0;
              if (!d) return;
              e.preventDefault();
              onAngle?.(((angle ?? 0) + d * (e.shiftKey ? 5 : 0.5) + 360) % 360);
            }
          : undefined
      }
      className={cn("block h-auto w-full touch-none rounded-2xl outline-none select-none focus-visible:ring-2 focus-visible:ring-board-mark/70", live && "cursor-crosshair", className)}
    >
      <defs>
        <clipPath id={clip}>
          <circle r={r} />
        </clipPath>
      </defs>
      <rect x={-rail} y={-rail} width={W + rail * 2} height={H + rail * 2} rx={rail * 0.9} className="fill-pool-rail" />
      <rect x={0} y={0} width={W} height={H} rx={2} className="fill-felt" />
      <rect x={0} y={0} width={W} height={H} rx={2} className="fill-none stroke-felt-edge" strokeWidth={1.2} />
      {[0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875].map((k) => (
        <g key={k} className="fill-piece-light/70">
          <circle cx={W * k} cy={-rail / 2} r={0.7} />
          <circle cx={W * k} cy={H + rail / 2} r={0.7} />
        </g>
      ))}
      <line x1={W / 4} x2={W / 4} y1={0} y2={H} className="stroke-piece-light/10" strokeWidth={0.6} />
      <circle cx={W * 0.75} cy={H / 2} r={0.8} className="fill-piece-light/30" />
      {pockets.map(([x, y, pr], i) => (
        <circle key={i} cx={x} cy={y} r={pr * s * 0.9} className="fill-pool-pocket" />
      ))}
      {live && c && angle !== null && (
        <line data-pool-guide x1={c.x} y1={c.y} x2={c.x + dir[0] * POOL.guide * s} y2={c.y + dir[1] * POOL.guide * s} className="stroke-board-mark/70" strokeWidth={0.7} strokeDasharray="3 2.4" />
      )}
      {balls.map((b) => (
        <PoolBall key={b.id} b={to(b)} r={r} clip={clip} />
      ))}
      {live && c && angle !== null && (
        <line data-pool-cue x1={c.x - dir[0] * back} y1={c.y - dir[1] * back} x2={c.x - dir[0] * (back + POOL.cue * s)} y2={c.y - dir[1] * (back + POOL.cue * s)} className="stroke-pool-cue" strokeWidth={2.2} strokeLinecap="round" />
      )}
    </svg>
  );
}
