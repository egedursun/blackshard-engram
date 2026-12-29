import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

import { useBoardDrag } from "./board-drag";
import { BOARD } from "./board-rules";
import { useMotion } from "./game-board";
import { GoStone } from "./game-pieces";
import { cn } from "./utils";

export type GoMark = "last" | "ko" | "dead" | "target";

export type GoMotion = { key: string; before: string[]; path: number[]; taken: number[]; from: "top" | "bottom"; ms: number };

export const GO_LETTERS = "ABCDEFGHJKLMNOPQRST";

export const BOWL = -1;

export function pointName(p: number, size: number): string {
  return `${GO_LETTERS[p % size]}${Math.floor(p / size) + 1}`;
}

export function hoshi(size: number): number[] {
  const lines = size === 9 ? [2, 6] : size === 13 ? [3, 9] : [3, 9, 15];
  const mid = Math.floor(size / 2);
  const out: number[] = [];
  for (const r of lines) for (const c of lines) if (size === 19 || (r !== mid && c !== mid)) out.push(r * size + c);
  if (size !== 19) out.push(mid * size + mid);
  return [...new Set(out)].sort((a, b) => a - b);
}

function shade(code: string): "light" | "dark" {
  return code === "w" ? "light" : "dark";
}

export function GoBoard({
  size,
  cells,
  marks,
  territory,
  motion,
  own,
  canPlace,
  onPoint,
  drag = false,
  label,
  pointLabel,
  bowlLabel,
  disabled = false,
  review = false,
}: {
  size: number;
  cells: string[];
  marks: Map<number, Set<GoMark>>;
  territory: string[] | null;
  motion?: GoMotion | null;
  own: "b" | "w" | null;
  canPlace: (p: number) => boolean;
  onPoint?: (p: number, how: "drop" | "click") => void;
  drag?: boolean;
  label: string;
  pointLabel: (p: number) => string;
  bowlLabel?: string;
  disabled?: boolean;
  review?: boolean;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const bowl = useRef<HTMLDivElement | null>(null);
  const win = box.current?.ownerDocument.defaultView ?? (typeof window === "undefined" ? null : window);
  const { step, motion: moving } = useMotion(motion, win);
  const clickable = !!onPoint && !disabled;
  const [cursor, setCursor] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const cell = 100 / (size + 1);
  const hit = useCallback(
    (x: number, y: number) => {
      const r = box.current?.getBoundingClientRect();
      if (!r || r.width === 0) return null;
      const step = r.width / (size + 1);
      const col = Math.round((x - r.left) / step - 1);
      const row = size - 1 - Math.round((y - r.top) / step - 1);
      if (col < 0 || col >= size || row < 0 || row >= size) return null;
      return row * size + col;
    },
    [size],
  );
  const dragging = useBoardDrag({
    enabled: clickable && drag && !!own,
    canStart: (k) => k === BOWL,
    hit,
    onDrop: (_from, to) => {
      if (to === null || !canPlace(to)) return false;
      onPoint?.(to, "drop");
      return true;
    },
  });
  useEffect(() => {
    if (!clickable) setHover(null);
  }, [clickable]);
  const at = (p: number): CSSProperties => {
    const c = p % size;
    const r = Math.floor(p / size);
    return { left: `${(c + 0.5) * cell}%`, top: `${(size - 1 - r + 0.5) * cell}%`, width: `${cell}%`, height: `${cell}%` };
  };
  const enter = (from: "top" | "bottom"): CSSProperties => ({ left: `${50 - cell / 2}%`, top: from === "top" ? `${-cell}%` : "100%", width: `${cell}%`, height: `${cell}%` });
  const stones: ReactNode[] = [];
  if (moving) {
    const mover = moving.path[moving.path.length - 1];
    moving.before.forEach((code, p) => {
      if (!code || p === mover) return;
      const gone = moving.taken.includes(p) && step >= 1;
      stones.push(
        <span key={`s${p}`} data-stone={code} className={cn("absolute grid place-items-center transition-opacity ease-out motion-reduce:transition-none", gone && "opacity-0")} style={{ ...at(p), transitionDuration: `${BOARD.fadeMs}ms`, transitionDelay: gone ? `${moving.ms}ms` : undefined }}>
          <span className="size-[92%]">
            <GoStone shade={shade(code)} />
          </span>
        </span>,
      );
    });
    const code = moving.from === "top" ? (own === "b" ? "w" : "b") : (own ?? "b");
    stones.push(
      <span key="mover" data-stone={code} data-moving className="absolute z-[2] grid place-items-center transition-[left,top] ease-[cubic-bezier(0.22,0.8,0.24,1)] motion-reduce:transition-none" style={{ ...(step >= 1 ? at(mover) : enter(moving.from)), transitionDuration: `${moving.ms}ms` }}>
        <span className="size-[92%] drop-shadow-[0_10px_8px_color-mix(in_oklab,var(--board-frame)_70%,transparent)]">
          <GoStone shade={shade(code)} />
        </span>
      </span>,
    );
  } else {
    cells.forEach((code, p) => {
      if (!code) return;
      const dead = marks.get(p)?.has("dead");
      stones.push(
        <span key={`s${p}`} data-stone={code} data-dead={dead || undefined} className={cn("absolute grid place-items-center transition-opacity duration-200", dead && "opacity-45")} style={at(p)}>
          <span className="size-[92%]">
            <GoStone shade={shade(code)} />
          </span>
        </span>,
      );
    });
  }
  const over = dragging.drag?.over ?? null;
  const preview = !moving && clickable && own && !dragging.drag ? (hover ?? cursor) : null;
  const showPreview = preview !== null && !cells[preview] && canPlace(preview);
  const rect = box.current?.getBoundingClientRect();
  const px = rect ? rect.width * (cell / 100) : 0;
  let ghost: ReactNode = null;
  const ghostOf = dragging.drag ?? dragging.snap;
  if (ghostOf && rect && own) {
    let x = ghostOf.x - rect.left - px / 2;
    let y = ghostOf.y - rect.top - px / 2;
    const back = dragging.snap?.back && !dragging.drag;
    if (back) {
      const b = bowl.current?.getBoundingClientRect();
      x = b ? b.left + b.width / 2 - rect.left - px / 2 : x;
      y = b ? b.top + b.height / 2 - rect.top - px / 2 : y;
    }
    ghost = (
      <span aria-hidden="true" data-ghost className={cn("pointer-events-none absolute top-0 left-0 z-[5] grid place-items-center", back && "transition-transform ease-out")} style={{ width: px, height: px, transform: `translate(${x}px, ${y}px) scale(${back ? 1 : BOARD.ghostScale})`, transitionDuration: back ? `${BOARD.snapMs}ms` : undefined }}>
        <span className="size-[92%] drop-shadow-[0_14px_10px_color-mix(in_oklab,var(--board-frame)_75%,transparent)]">
          <GoStone shade={shade(own)} />
        </span>
      </span>
    );
  }
  const order = Array.from({ length: size * size }, (_, i) => i).sort((a, b) => Math.floor(b / size) - Math.floor(a / size) || (a % size) - (b % size));
  const centre = Math.floor(size / 2) * size + Math.floor(size / 2);
  const tab = clickable ? (cursor ?? centre) : null;
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!clickable) return;
    const now = cursor ?? centre;
    const go: Record<string, [number, number]> = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (e.key in go) {
      e.preventDefault();
      e.stopPropagation();
      const [dr, dc] = go[e.key];
      const r = Math.min(size - 1, Math.max(0, Math.floor(now / size) + dr));
      const c = Math.min(size - 1, Math.max(0, (now % size) + dc));
      const next = r * size + c;
      setCursor(next);
      (box.current?.querySelector(`[data-go-point="${next}"]`) as HTMLElement | null)?.focus();
    }
  };
  const lines: ReactNode[] = [];
  for (let i = 0; i < size; i++) {
    const edge = i === 0 || i === size - 1;
    lines.push(<line key={`h${i}`} x1={1} y1={i + 1} x2={size} y2={i + 1} strokeWidth={edge ? 0.07 : 0.04} />);
    lines.push(<line key={`v${i}`} x1={i + 1} y1={1} x2={i + 1} y2={size} strokeWidth={edge ? 0.07 : 0.04} />);
  }
  const small = size >= 19 ? 0.36 : size >= 13 ? 0.32 : 0.28;
  return (
    <div className="space-y-2">
      <div
        ref={box}
        role="grid"
        aria-label={label}
        aria-readonly={!clickable || undefined}
        data-board
        data-go-board={size}
        data-review={review || undefined}
        onKeyDown={keys}
        onPointerMove={(e) => {
          if (!clickable || dragging.drag) return;
          const p = hit(e.clientX, e.clientY);
          setHover((h) => (h === p ? h : p));
        }}
        onPointerLeave={() => setHover(null)}
        className={cn(
          "relative aspect-square w-full touch-none bg-gradient-to-br from-board-light to-board-light/85 shadow-[0_24px_60px_-28px_var(--brand-violet),inset_0_0_0_1px_var(--board-edge)] ring-1 ring-board-edge/60 select-none [clip-path:polygon(10px_0,calc(100%-10px)_0,100%_10px,100%_calc(100%-10px),calc(100%-10px)_100%,10px_100%,0_calc(100%-10px),0_10px)]",
          review && "saturate-[0.8]",
        )}
      >
        <svg viewBox={`0 0 ${size + 1} ${size + 1}`} aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
          <g className="stroke-board-frame/80" strokeLinecap="square">
            {lines}
          </g>
          <g className="fill-board-frame">
            {hoshi(size).map((p) => {
              const c = (p % size) + 1;
              const r = size - Math.floor(p / size);
              const h = size >= 19 ? 0.13 : 0.15;
              return <rect key={p} data-hoshi={p} x={c - h} y={r - h} width={h * 2} height={h * 2} />;
            })}
          </g>
          <g className="fill-board-frame/75 font-semibold" fontSize={small} textAnchor="middle" dominantBaseline="central">
            {Array.from({ length: size }, (_, c) => (
              <text key={`t${c}`} x={c + 1} y={0.36}>
                {GO_LETTERS[c]}
              </text>
            ))}
            {Array.from({ length: size }, (_, c) => (
              <text key={`b${c}`} x={c + 1} y={size + 0.64}>
                {GO_LETTERS[c]}
              </text>
            ))}
            {Array.from({ length: size }, (_, r) => (
              <text key={`l${r}`} x={0.34} y={size - r}>
                {r + 1}
              </text>
            ))}
            {Array.from({ length: size }, (_, r) => (
              <text key={`r${r}`} x={size + 0.66} y={size - r}>
                {r + 1}
              </text>
            ))}
          </g>
        </svg>
        {Array.from({ length: size }, (_, row) => (
          <div key={row} role="row" className="contents">
            {order.slice(row * size, row * size + size).map((p) => {
              const on = marks.get(p) ?? new Set<GoMark>();
              const owner = territory?.[p] ?? "";
              const counted = !!owner && (!cells[p] || on.has("dead"));
              const target = on.has("target") || (over === p && canPlace(p));
              return (
                <button
                  key={p}
                  type="button"
                  role="gridcell"
                  data-go-point={p}
                  data-name={pointName(p, size)}
                  data-marks={[...on].join(" ") || undefined}
                  data-area={counted ? owner : undefined}
                  data-over={over === p || undefined}
                  aria-label={pointLabel(p)}
                  aria-disabled={!clickable || undefined}
                  tabIndex={p === tab ? 0 : -1}
                  onClick={() => {
                    if (!dragging.clicked() || !clickable) return;
                    setCursor(p);
                    onPoint?.(p, "click");
                  }}
                  onFocus={() => clickable && setCursor(p)}
                  onBlur={() => setCursor((c) => (c === p ? null : c))}
                  className={cn("absolute z-[3] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]", clickable ? "cursor-pointer" : "cursor-default")}
                  style={at(p)}
                >
                  {counted && <span aria-hidden="true" data-territory={owner} className={cn("absolute top-1/2 left-1/2 size-[34%] -translate-x-1/2 -translate-y-1/2 ring-1", owner === "b" ? "bg-piece-dark ring-piece-dark-rim" : "bg-piece-light ring-piece-light-edge")} />}
                  {on.has("last") && <span aria-hidden="true" data-last className={cn("absolute top-1/2 left-1/2 z-[4] size-[30%] -translate-x-1/2 -translate-y-1/2 animate-mark-in ring-2 ring-board-mark motion-reduce:animate-none")} />}
                  {on.has("ko") && <span aria-hidden="true" data-ko className="absolute inset-[22%] ring-2 ring-board-check" />}
                  {on.has("dead") && <span aria-hidden="true" data-dead-mark className="absolute top-1/2 left-1/2 z-[4] h-[12%] w-[46%] -translate-x-1/2 -translate-y-1/2 rotate-45 bg-board-check" />}
                  {target && !cells[p] && <span aria-hidden="true" className="absolute inset-[18%] ring-2 ring-board-mark/80" />}
                </button>
              );
            })}
          </div>
        ))}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[2]">
          {stones}
          {showPreview && own && (
            <span data-go-preview={preview} className="absolute grid place-items-center opacity-45" style={at(preview)}>
              <span className="size-[92%]">
                <GoStone shade={shade(own)} />
              </span>
            </span>
          )}
          {ghost}
        </div>
      </div>
      {own && bowlLabel && (
        <div className="flex items-center justify-center">
          <div
            ref={bowl}
            role="img"
            data-bowl
            aria-label={bowlLabel}
            title={bowlLabel}
            {...(clickable && drag ? dragging.bind(BOWL) : {})}
            onClick={() => dragging.clicked()}
            className={cn("grid size-11 touch-none place-items-center bg-board-frame/70 ring-1 ring-board-edge/70 [clip-path:polygon(28%_0,72%_0,100%_28%,100%_72%,72%_100%,28%_100%,0_72%,0_28%)]", clickable && drag ? "cursor-grab active:cursor-grabbing" : "opacity-60")}
          >
            <span className={cn("size-7", dragging.drag && "opacity-30")}>
              <GoStone shade={shade(own)} />
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
