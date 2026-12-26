import type { CSSProperties, ReactNode } from "react";

import { cn } from "./utils";

export type Mark = "target" | "capture" | "pick" | "last" | "check" | "path";

export type Slide = { from: number; to: number; key: string };

const FILES = "abcdefgh";

export function squareName(sq: number): string {
  return `${FILES[sq % 8]}${Math.floor(sq / 8) + 1}`;
}

function place(sq: number, flipped: boolean): { row: number; col: number } {
  const file = sq % 8;
  const rank = Math.floor(sq / 8);
  return flipped ? { row: rank, col: 7 - file } : { row: 7 - rank, col: file };
}

export function SquareBoard({
  cells,
  flipped = false,
  marks,
  slide,
  onSquare,
  label,
  squareLabel,
  disabled = false,
  className,
}: {
  cells: (ReactNode | null)[];
  flipped?: boolean;
  marks: Map<number, Set<Mark>>;
  slide?: Slide | null;
  onSquare?: (sq: number) => void;
  label: string;
  squareLabel: (sq: number) => string;
  disabled?: boolean;
  className?: string;
}) {
  const order = Array.from({ length: 64 }, (_, i) => i).sort((a, b) => {
    const pa = place(a, flipped);
    const pb = place(b, flipped);
    return pa.row - pb.row || pa.col - pb.col;
  });
  return (
    <div
      role="grid"
      aria-label={label}
      data-board
      className={cn(
        "relative grid aspect-square w-full grid-cols-8 grid-rows-8 overflow-hidden rounded-xl bg-board-frame p-0 shadow-[0_24px_60px_-28px_var(--brand-violet),inset_0_0_0_1px_var(--board-edge)] ring-1 ring-board-edge/60",
        className,
      )}
    >
      {order.map((sq) => {
        const { row, col } = place(sq, flipped);
        const light = (Math.floor(sq / 8) + (sq % 8)) % 2 === 1;
        const on = marks.get(sq) ?? new Set<Mark>();
        const piece = cells[sq];
        const moving = slide && slide.to === sq ? slide : null;
        const from = moving ? place(moving.from, flipped) : null;
        const shift = from ? ({ "--from-x": `${(from.col - col) * 100}%`, "--from-y": `${(from.row - row) * 100}%` } as CSSProperties) : undefined;
        const clickable = !!onSquare && !disabled;
        return (
          <button
            key={sq}
            type="button"
            role="gridcell"
            data-square={squareName(sq)}
            data-marks={[...on].join(" ") || undefined}
            aria-label={squareLabel(sq)}
            aria-selected={on.has("pick") || undefined}
            tabIndex={clickable ? 0 : -1}
            disabled={!clickable}
            onClick={() => onSquare?.(sq)}
            className={cn(
              "relative isolate grid place-items-center outline-none transition-[background-color,box-shadow] duration-200 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default",
              clickable && "cursor-pointer",
              light ? "bg-board-light" : "bg-board-dark",
            )}
          >
            {on.has("last") && <span aria-hidden="true" className="absolute inset-0 bg-board-mark/[0.16] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--board-mark)_35%,transparent)]" />}
            {on.has("path") && <span aria-hidden="true" className="absolute inset-0 bg-brand-pink/[0.14]" />}
            {on.has("pick") && <span aria-hidden="true" className="absolute inset-0 bg-board-pick/30 shadow-[inset_0_0_0_2px_var(--board-pick)]" />}
            {on.has("check") && <span aria-hidden="true" className="absolute inset-[6%] rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--board-check)_70%,transparent)_0%,transparent_70%)]" />}
            {col === 0 && <span aria-hidden="true" className={cn("pointer-events-none absolute top-0.5 left-1 text-[9px] font-semibold tabular-nums", light ? "text-board-dark/80" : "text-board-light")}>{Math.floor(sq / 8) + 1}</span>}
            {row === 7 && <span aria-hidden="true" className={cn("pointer-events-none absolute right-1 bottom-0.5 text-[9px] font-semibold", light ? "text-board-dark/80" : "text-board-light")}>{FILES[sq % 8]}</span>}
            {piece && (
              <span key={moving?.key ?? "still"} data-piece className={cn("relative z-[1] size-[86%] motion-reduce:animate-none", moving && "z-[2] animate-piece-slide")} style={shift}>
                {piece}
              </span>
            )}
            {on.has("target") && !piece && <span aria-hidden="true" className="absolute z-[3] size-[28%] animate-mark-in rounded-full bg-board-mark/70 shadow-[0_0_12px_var(--board-mark)] motion-reduce:animate-none" />}
            {(on.has("capture") || (on.has("target") && piece)) && <span aria-hidden="true" className="absolute inset-[5%] z-[3] animate-mark-in rounded-full ring-[3px] ring-board-mark/80 ring-inset motion-reduce:animate-none" />}
          </button>
        );
      })}
    </div>
  );
}
