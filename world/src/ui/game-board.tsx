import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

import { useBoardDrag, reducedMotion } from "./board-drag";
import { BOARD } from "./board-rules";
import { cn } from "./utils";

export type Mark = "target" | "capture" | "pick" | "last" | "check" | "path" | "taken" | "hover" | "must";

export type Motion = { key: string; before: (ReactNode | null)[]; path: number[]; taken: (number | null)[]; rook?: number[] | null; ms: number };

const FILES = "abcdefgh";

const CORNERS = [
  "top-0 left-0 [clip-path:polygon(0_0,100%_0,0_100%)]",
  "top-0 right-0 [clip-path:polygon(0_0,100%_0,100%_100%)]",
  "bottom-0 left-0 [clip-path:polygon(0_0,100%_100%,0_100%)]",
  "right-0 bottom-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]",
];

export function squareName(sq: number): string {
  return `${FILES[sq % 8]}${Math.floor(sq / 8) + 1}`;
}

export function place(sq: number, flipped: boolean): { row: number; col: number } {
  const file = sq % 8;
  const rank = Math.floor(sq / 8);
  return flipped ? { row: rank, col: 7 - file } : { row: 7 - rank, col: file };
}

function squareAt(row: number, col: number, flipped: boolean): number {
  return flipped ? row * 8 + (7 - col) : (7 - row) * 8 + col;
}

const at = (sq: number, flipped: boolean): CSSProperties => {
  const { row, col } = place(sq, flipped);
  return { transform: `translate(${col * 100}%, ${row * 100}%)` };
};

export function useMotion<T extends { key: string; path: unknown[]; ms: number }>(motion: T | null | undefined, win: Window | null): { step: number; motion: T | null } {
  const [now, setNow] = useState<{ key: string; k: number } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const reduced = reducedMotion(win);
  useEffect(() => {
    if (!motion || reduced) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const last = motion.path.length - 1;
    for (let k = 1; k <= last; k++) timers.push(setTimeout(() => setNow({ key: motion.key, k }), BOARD.settleMs + (k - 1) * motion.ms));
    timers.push(setTimeout(() => setDone(motion.key), BOARD.settleMs + last * motion.ms + BOARD.settleMs));
    return () => timers.forEach(clearTimeout);
  }, [motion?.key, reduced]);
  if (!motion || reduced || done === motion.key) return { step: -1, motion: null };
  return { step: now?.key === motion.key ? now.k : 0, motion };
}

export function SquareBoard({
  cells,
  flipped = false,
  marks,
  motion,
  onSquare,
  drag,
  onEscape,
  label,
  squareLabel,
  disabled = false,
  review = false,
  className,
}: {
  cells: (ReactNode | null)[];
  flipped?: boolean;
  marks: Map<number, Set<Mark>>;
  motion?: Motion | null;
  onSquare?: (sq: number) => void;
  drag?: { canStart: (sq: number) => boolean; onDrop: (from: number, to: number) => boolean; onLift?: (sq: number | null) => void; onOver?: (sq: number | null) => void };
  onEscape?: () => void;
  label: string;
  squareLabel: (sq: number) => string;
  disabled?: boolean;
  review?: boolean;
  className?: string;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const win = box.current?.ownerDocument.defaultView ?? (typeof window === "undefined" ? null : window);
  const { step, motion: moving } = useMotion(motion, win);
  const clickable = !!onSquare && !disabled;
  const [cursor, setCursor] = useState<number | null>(null);
  const hit = useCallback(
    (x: number, y: number) => {
      const r = box.current?.getBoundingClientRect();
      if (!r || r.width === 0) return null;
      const col = Math.floor(((x - r.left) / r.width) * 8);
      const row = Math.floor(((y - r.top) / r.height) * 8);
      if (col < 0 || col > 7 || row < 0 || row > 7) return null;
      return squareAt(row, col, flipped);
    },
    [flipped],
  );
  const dragging = useBoardDrag({
    enabled: clickable && !!drag,
    canStart: (sq) => !!drag?.canStart(sq),
    hit,
    onDrop: (from, to) => (to === null ? false : !!drag?.onDrop(from, to)),
  });
  const lifted = dragging.drag?.from ?? null;
  const hovering = dragging.drag?.over ?? null;
  const latest = useRef(drag);
  latest.current = drag;
  useEffect(() => latest.current?.onLift?.(lifted), [lifted]);
  useEffect(() => latest.current?.onOver?.(hovering), [hovering]);
  const order = Array.from({ length: 64 }, (_, i) => i).sort((a, b) => {
    const pa = place(a, flipped);
    const pb = place(b, flipped);
    return pa.row - pb.row || pa.col - pb.col;
  });
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!clickable) return;
    const now = cursor ?? order.find((sq) => marks.get(sq)?.has("pick")) ?? order[56];
    const { row, col } = place(now, flipped);
    const go: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (e.key in go) {
      e.preventDefault();
      e.stopPropagation();
      const [dr, dc] = go[e.key];
      const next = squareAt(Math.min(7, Math.max(0, row + dr)), Math.min(7, Math.max(0, col + dc)), flipped);
      setCursor(next);
      (box.current?.querySelector(`[data-square="${squareName(next)}"]`) as HTMLElement | null)?.focus();
    } else if (e.key === "Escape" && onEscape) {
      e.stopPropagation();
      onEscape();
    }
  };
  const tab = clickable ? (cursor ?? order.find((sq) => marks.get(sq)?.has("pick")) ?? order[56]) : null;
  const pieces: ReactNode[] = [];
  if (moving) {
    const hidden = new Set<number>([moving.path[0]]);
    if (moving.rook && moving.rook.length === 2) hidden.add(moving.rook[0]);
    moving.before.forEach((node, sq) => {
      if (!node || hidden.has(sq)) return;
      const k = moving.taken.indexOf(sq);
      const gone = k >= 0 && step > k;
      pieces.push(
        <span key={`p${sq}`} data-piece className={cn("absolute top-0 left-0 grid size-[12.5%] place-items-center transition-opacity ease-out motion-reduce:transition-none", gone && "opacity-0")} style={{ ...at(sq, flipped), transitionDuration: `${BOARD.fadeMs}ms` }}>
          <span className="size-[86%]">{node}</span>
        </span>,
      );
    });
    const mover = moving.before[moving.path[0]];
    const where = moving.path[Math.max(0, step)];
    pieces.push(
      <span key="mover" data-piece data-moving className="absolute top-0 left-0 z-[2] grid size-[12.5%] place-items-center transition-transform ease-[cubic-bezier(0.22,0.8,0.24,1)] motion-reduce:transition-none" style={{ ...at(where, flipped), transitionDuration: `${moving.ms}ms` }}>
        <span className="size-[86%] drop-shadow-[0_10px_8px_color-mix(in_oklab,var(--board-frame)_70%,transparent)]">{mover}</span>
      </span>,
    );
    if (moving.rook && moving.rook.length === 2) {
      pieces.push(
        <span key="rook" data-piece className="absolute top-0 left-0 z-[2] grid size-[12.5%] place-items-center transition-transform ease-out motion-reduce:transition-none" style={{ ...at(step >= 1 ? moving.rook[1] : moving.rook[0], flipped), transitionDuration: `${moving.ms}ms` }}>
          <span className="size-[86%]">{moving.before[moving.rook[0]]}</span>
        </span>,
      );
    }
  } else {
    cells.forEach((node, sq) => {
      if (!node) return;
      const away = sq === lifted || (dragging.snap && dragging.snap.from === sq);
      pieces.push(
        <span key={`p${sq}`} data-piece className={cn("absolute top-0 left-0 grid size-[12.5%] place-items-center", away && "opacity-30")} style={at(sq, flipped)}>
          <span className="size-[86%]">{node}</span>
        </span>,
      );
    });
  }
  const rect = box.current?.getBoundingClientRect();
  const cellPx = rect ? rect.width / 8 : 0;
  let ghost: ReactNode = null;
  const ghostOf = dragging.drag ?? dragging.snap;
  if (ghostOf && rect && cells[ghostOf.from]) {
    let x = ghostOf.x - rect.left - cellPx / 2;
    let y = ghostOf.y - rect.top - cellPx / 2;
    const back = dragging.snap?.back && !dragging.drag;
    if (back) {
      const { row, col } = place(ghostOf.from, flipped);
      x = col * cellPx;
      y = row * cellPx;
    }
    ghost = (
      <span aria-hidden="true" data-ghost className={cn("pointer-events-none absolute top-0 left-0 z-[5] grid place-items-center", back && "transition-transform ease-out")} style={{ width: cellPx, height: cellPx, transform: `translate(${x}px, ${y}px) scale(${back ? 1 : BOARD.ghostScale})`, transitionDuration: back ? `${BOARD.snapMs}ms` : undefined }}>
        <span className="size-[86%] drop-shadow-[0_14px_10px_color-mix(in_oklab,var(--board-frame)_75%,transparent)]">{cells[ghostOf.from]}</span>
      </span>
    );
  }
  const over = dragging.drag?.over ?? null;
  return (
    <div
      ref={box}
      role="grid"
      aria-label={label}
      aria-readonly={!clickable || undefined}
      data-board
      data-review={review || undefined}
      onKeyDown={keys}
      className={cn(
        "relative grid aspect-square w-full touch-none grid-cols-8 grid-rows-8 bg-board-frame shadow-[0_24px_60px_-28px_var(--brand-violet),inset_0_0_0_1px_var(--board-edge)] ring-1 ring-board-edge/60 select-none [clip-path:polygon(10px_0,calc(100%-10px)_0,100%_10px,100%_calc(100%-10px),calc(100%-10px)_100%,10px_100%,0_calc(100%-10px),0_10px)]",
        review && "saturate-[0.8]",
        className,
      )}
    >
      {Array.from({ length: 8 }, (_, r) => (
        <div key={r} role="row" className="contents">
      {order.slice(r * 8, r * 8 + 8).map((sq) => {
        const { row, col } = place(sq, flipped);
        const light = (Math.floor(sq / 8) + (sq % 8)) % 2 === 1;
        const on = new Set(marks.get(sq) ?? []);
        if (over === sq) on.add("hover");
        const filled = !!cells[sq];
        const bound = dragging.bind(sq);
        return (
          <button
            key={sq}
            type="button"
            role="gridcell"
            data-square={squareName(sq)}
            data-marks={[...on].filter((m) => m !== "hover").join(" ") || undefined}
            data-over={on.has("hover") || undefined}
            aria-label={squareLabel(sq)}
            aria-selected={on.has("pick") || undefined}
            aria-disabled={!clickable || undefined}
            tabIndex={sq === tab ? 0 : -1}
            onClick={() => {
              if (!dragging.clicked() || !clickable) return;
              setCursor(sq);
              onSquare?.(sq);
            }}
            onFocus={() => clickable && setCursor(sq)}
            {...(clickable ? bound : {})}
            className={cn(
              "relative isolate outline-none transition-[background-color,box-shadow] duration-200 focus-visible:z-10 focus-visible:shadow-[inset_0_0_0_3px_var(--ring)]",
              clickable ? "cursor-pointer" : "cursor-default",
              light ? "bg-board-light" : "bg-board-dark",
            )}
          >
            {on.has("last") && <span aria-hidden="true" className="absolute inset-0 bg-board-mark/[0.2] shadow-[inset_0_0_0_2px_color-mix(in_oklab,var(--board-mark)_45%,transparent)]" />}
            {on.has("path") && <span aria-hidden="true" className="absolute inset-0 bg-board-pick/[0.18]" />}
            {on.has("must") && <span aria-hidden="true" className="absolute inset-[4%] shadow-[inset_0_0_0_2px_var(--board-pick)]" />}
            {on.has("pick") && <span aria-hidden="true" className="absolute inset-0 bg-board-pick/30 shadow-[inset_0_0_0_2px_var(--board-pick)]" />}
            {on.has("hover") && <span aria-hidden="true" className="absolute inset-0 shadow-[inset_0_0_0_3px_var(--board-mark)]" />}
            {on.has("check") && <span aria-hidden="true" className="absolute inset-0 bg-board-check/25 shadow-[inset_0_0_0_3px_var(--board-check),inset_0_0_18px_var(--board-check)]" />}
            {on.has("taken") && <span aria-hidden="true" className="absolute inset-[30%] rotate-45 border-2 border-board-check/70" />}
            {col === 0 && <span aria-hidden="true" className={cn("pointer-events-none absolute top-0.5 left-1 z-[4] text-[9px] font-semibold tabular-nums", light ? "text-board-dark/80" : "text-board-light")}>{Math.floor(sq / 8) + 1}</span>}
            {row === 7 && <span aria-hidden="true" className={cn("pointer-events-none absolute right-1 bottom-0.5 z-[4] text-[9px] font-semibold", light ? "text-board-dark/80" : "text-board-light")}>{FILES[sq % 8]}</span>}
            {on.has("target") && !filled && <span aria-hidden="true" className="absolute top-1/2 left-1/2 z-[3] size-[24%] -translate-x-1/2 -translate-y-1/2 rotate-45 animate-mark-in bg-board-mark/75 shadow-[0_0_12px_var(--board-mark)] motion-reduce:animate-none" />}
            {(on.has("capture") || (on.has("target") && filled)) &&
              CORNERS.map((c) => <span key={c} aria-hidden="true" className={cn("absolute z-[3] size-[26%] animate-mark-in bg-board-mark/85 motion-reduce:animate-none", c)} />)}
          </button>
        );
      })}
        </div>
      ))}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[2]">
        {pieces}
        {ghost}
      </div>
    </div>
  );
}
