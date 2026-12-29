import { cn } from "./utils";

export type PieceShade = "light" | "dark";
export type ChessKind = "p" | "n" | "b" | "r" | "q" | "k";

function ring(cx: number, cy: number, r: number, sides = 8, turn = Math.PI / 8, squash = 1): string {
  const pts = Array.from({ length: sides }, (_, i) => {
    const a = turn + (i * 2 * Math.PI) / sides;
    return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a) * squash).toFixed(2)}`;
  });
  return `M${pts.join("L")}Z`;
}

const BASE = "M11.4 36.5h22.2l1.6 1.6v1.6l-1.6 1.6H11.4l-1.6-1.6v-1.6z";

const SHAPES: Record<ChessKind, string[]> = {
  p: [ring(22.5, 14.4, 5.4), "M17.4 21.2h10.2l1 1.4l-1 1.4h-1.1l1.6 6.2l3.6 6.3H13.3l3.6-6.3l1.6-6.2h-1.1l-1-1.4z"],
  r: ["M12.6 8.6h4.2v3.3h3.4V8.6h4.6v3.3h3.4V8.6h4.2v8.1l-2.2 2.1H14.8l-2.2-2.1z", "M15.6 20.2h13.8l1.4 13.2l2.4 3.1H11.8l2.4-3.1z"],
  b: [ring(22.5, 6.9, 2.5), "M22.5 9.8l5.4 4.6l2 5.3l-1.2 3.6l-1.6 1.4H17.4l-1.6-1.4l-1.2-3.6l2-5.3z", "M17.9 25.9h9.2l1.4 5.3l3.6 5.3H12.9l3.6-5.3z"],
  n: ["M13.4 36.5l-.2-5.8l2.4-4.6l3.4-2.4l-4.6 1.4l-2.4 1.7l-1.6-1.6l-.4-3l4.1-5.6l4.8-4.6l.7-3.6l2.6 2.7l5 .9l3.9 3.4l2.2 4.6l.6 5.4l-.6 6.2l-2 4.9z"],
  q: [
    ring(11.1, 12.6, 2.3, 4, 0),
    ring(17.9, 9.4, 2.3, 4, 0),
    ring(27.1, 9.4, 2.3, 4, 0),
    ring(33.9, 12.6, 2.3, 4, 0),
    ring(22.5, 8.2, 2.3, 4, 0),
    "M11.6 14.6l4.6 9.4l1.6-11.6l4.7 10.4l4.7-10.4l1.6 11.6l4.6-9.4l-2.4 13.6H14z",
    "M14.4 29.6h16.2l1.2 3.6l1.3 3.3H11.9l1.3-3.3z",
  ],
  k: ["M21.4 3.6h2.2v3.2h3.1V9h-3.1v3.6h-2.2V9h-3.1V6.8h3.1z", "M18.2 13.4h8.6l4.4 3l.8 4.4l-1.2 4.4l-2.2 2.4H16.4l-2.2-2.4l-1.2-4.4l.8-4.4z", "M15.6 29h13.8l1.4 4l1.4 3.5H12.8l1.4-3.5z"],
};

const FACETS: Record<ChessKind, string | null> = {
  p: null,
  r: "M14.8 18.8l.8 1.4M30.2 18.8l-.8 1.4",
  b: "M24.7 13.6l-3.9 5.2",
  n: "M24.6 14.8l1.2 1.2l-1.2 1.2l-1.2-1.2z",
  q: "M18.6 28.2l-1.2-6.4M26.4 28.2l1.2-6.4",
  k: "M22.5 13.4v14.2",
};

const SHADE: Record<PieceShade, { body: string; rim: string; mark: string; glow: string; width: number }> = {
  light: {
    body: "fill-piece-light",
    rim: "stroke-piece-light-edge",
    mark: "stroke-piece-light-edge fill-piece-light-edge",
    glow: "drop-shadow-[0_3px_3px_color-mix(in_oklab,var(--board-frame)_80%,transparent)]",
    width: 1.35,
  },
  dark: {
    body: "fill-piece-dark",
    rim: "stroke-piece-dark-rim",
    mark: "stroke-piece-dark-rim fill-piece-dark-rim",
    glow: "drop-shadow-[0_2px_4px_color-mix(in_oklab,var(--board-frame)_70%,transparent)]",
    width: 1,
  },
};

export function ChessPiece({ kind, shade, className }: { kind: ChessKind; shade: PieceShade; className?: string }) {
  const s = SHADE[shade];
  const facet = FACETS[kind];
  return (
    <svg viewBox="0 0 45 45" aria-hidden="true" focusable="false" data-chess-piece={kind} className={cn("size-full", s.glow, className)}>
      <g className={cn(s.body, s.rim)} strokeWidth={s.width} strokeLinejoin="miter">
        {SHAPES[kind].map((d) => (
          <path key={d} d={d} />
        ))}
        <path d={BASE} />
      </g>
      <path d="M13.8 38.2h17.4" className={cn(s.rim, "opacity-40")} strokeWidth={0.8} fill="none" />
      {facet && <path d={facet} className={kind === "n" ? cn(s.mark, "stroke-0") : cn(s.rim, "opacity-50")} strokeWidth={kind === "b" ? 1.6 : 0.9} fill={kind === "n" ? undefined : "none"} />}
    </svg>
  );
}

const DISC_TOP = ring(22.5, 21.5, 15.5, 8, Math.PI / 8, 0.42);
function band(cx: number, cy: number, r: number, squash: number, h: number): string {
  const lower = [3, 2, 1, 0].map((i) => {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a) * squash] as const;
  });
  const top = lower.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`);
  const bottom = [...lower].reverse().map(([x, y]) => `${x.toFixed(2)} ${(y + h).toFixed(2)}`);
  return `M${[...top, ...bottom].join("L")}Z`;
}

const DISC_SIDE = band(22.5, 21.5, 15.5, 0.42, 4);
const DISC_INNER = ring(22.5, 21.5, 9.8, 8, Math.PI / 8, 0.42);

export function DamaPiece({ shade, king, className }: { shade: PieceShade; king: boolean; className?: string }) {
  const s = SHADE[shade];
  return (
    <svg viewBox="0 0 45 45" aria-hidden="true" focusable="false" data-dama-piece={king ? "king" : "man"} className={cn("size-full", s.glow, className)}>
      <path d={DISC_SIDE} className={cn(s.body, s.rim)} strokeWidth={1.3} strokeLinejoin="miter" />
      <path d={DISC_TOP} className={cn(s.body, s.rim)} strokeWidth={1.3} strokeLinejoin="miter" />
      <path d={DISC_INNER} className={cn(s.rim, "opacity-45")} fill="none" strokeWidth={1} />
      {king && <path d="M15.6 22.6l1.8-5.2l3 3.2l2.1-4.6l2.1 4.6l3-3.2l1.8 5.2z" className={s.mark} strokeWidth={0.8} strokeLinejoin="miter" />}
    </svg>
  );
}

const CHECKER_OUT = ring(20, 20, 18);
const CHECKER_MID = ring(20, 20, 12);
const CHECKER_IN = ring(20, 20, 5.4);

export function Checker({ shade, className }: { shade: PieceShade; className?: string }) {
  const s = SHADE[shade];
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false" data-checker={shade} className={cn("size-full", s.glow, className)}>
      <path d={CHECKER_OUT} className={cn(s.body, s.rim)} strokeWidth={1.6} strokeLinejoin="miter" />
      <path d={CHECKER_MID} className={cn(s.rim, "opacity-40")} fill="none" strokeWidth={1.2} />
      <path d={CHECKER_IN} className={cn(s.rim, "opacity-25")} fill="none" strokeWidth={1} />
    </svg>
  );
}

const STONE_OUT = ring(20, 20, 18.4);
const STONE_TOP = ring(20, 17.6, 12.6);
const STONE_GLINT = "M12.6 11.8l4.4-3.2h5.2l-1.4 2.2h-4.4l-2.6 2.6z";

export function GoStone({ shade, className }: { shade: PieceShade; className?: string }) {
  const s = SHADE[shade];
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false" data-go-stone={shade} className={cn("size-full", s.glow, className)}>
      <path d={STONE_OUT} className={cn(s.body, s.rim)} strokeWidth={1.5} strokeLinejoin="miter" />
      <path d={STONE_TOP} className={cn(s.rim, "opacity-30")} fill="none" strokeWidth={1.1} />
      <path d={STONE_GLINT} className={shade === "light" ? "fill-piece-light-shade" : "fill-piece-dark-rim opacity-60"} />
    </svg>
  );
}
