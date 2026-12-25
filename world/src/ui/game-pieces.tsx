import { cn } from "./utils";

export type PieceShade = "light" | "dark";
export type ChessKind = "p" | "n" | "b" | "r" | "q" | "k";

const BASE = "M10.5 36.5h24a1.6 1.6 0 0 1 1.6 1.6v1.3a1.6 1.6 0 0 1-1.6 1.6h-24a1.6 1.6 0 0 1-1.6-1.6v-1.3a1.6 1.6 0 0 1 1.6-1.6z";

const SHAPES: Record<ChessKind, string[]> = {
  p: ["M22.5 9.2a5.2 5.2 0 1 1 0 10.4a5.2 5.2 0 1 1 0-10.4z", "M17.2 21.2h10.6a1.4 1.4 0 0 1 0 2.8h-1.3c.7 4.4 2.9 8.2 5.6 12.5H12.9c2.7-4.3 4.9-8.1 5.6-12.5h-1.3a1.4 1.4 0 0 1 0-2.8z"],
  r: ["M12.6 8.6h4.2v3.3h3.4V8.6h4.6v3.3h3.4V8.6h4.2v8.1l-2.2 2.1H14.8l-2.2-2.1z", "M15.6 20.2h13.8l1.4 13.2l2.4 3.1H11.8l2.4-3.1z"],
  b: ["M22.5 4.6a2.4 2.4 0 1 1 0 4.8a2.4 2.4 0 1 1 0-4.8z", "M22.5 9.8c4.9 3.6 7.8 7.9 7.2 11.9c-.3 1.6-1.2 2.6-2.4 3H17.7c-1.2-.4-2.1-1.4-2.4-3c-.6-4 2.3-8.3 7.2-11.9z", "M17.9 25.9h9.2c.6 3.8 2.6 7.2 5 10.6H12.9c2.4-3.4 4.4-6.8 5-10.6z"],
  n: ["M13.4 36.5c-.4-5.6 1.6-9.6 5.6-12.8c-2.8.5-5.2 1.4-7 3.1c-1.4-1.1-1.9-2.8-1.2-4.6c1.8-4.4 5.6-8 9-10.2l.7-3.6l2.6 2.7c6.7.2 11 5.4 11.4 12.6c.3 4.9-.9 9.4-2.7 12.8z"],
  q: ["M8.8 12.6a2.3 2.3 0 1 1 4.6 0a2.3 2.3 0 1 1-4.6 0zM15.6 9.4a2.3 2.3 0 1 1 4.6 0a2.3 2.3 0 1 1-4.6 0zM24.8 9.4a2.3 2.3 0 1 1 4.6 0a2.3 2.3 0 1 1-4.6 0zM31.6 12.6a2.3 2.3 0 1 1 4.6 0a2.3 2.3 0 1 1-4.6 0zM20.2 8.2a2.3 2.3 0 1 1 4.6 0a2.3 2.3 0 1 1-4.6 0z", "M11.6 14.6l4.6 9.4l1.6-11.6l4.7 10.4l4.7-10.4l1.6 11.6l4.6-9.4l-2.4 13.6H14z", "M14.4 29.6h16.2c.4 2.6 1.4 4.9 2.5 6.9H11.9c1.1-2 2.1-4.3 2.5-6.9z"],
  k: ["M21.4 3.6h2.2v3.2h3.1V9h-3.1v3.6h-2.2V9h-3.1V6.8h3.1z", "M22.5 13.4c5.6 0 9.6 3.4 9.1 8.2c-.3 2.6-1.4 4.6-3 6H16.4c-1.6-1.4-2.7-3.4-3-6c-.5-4.8 3.5-8.2 9.1-8.2z", "M15.6 29h13.8c.4 2.7 1.5 5.2 2.8 7.5H12.8c1.3-2.3 2.4-4.8 2.8-7.5z"],
};

const EYE: Record<ChessKind, string | null> = { p: null, r: null, b: "M24.7 13.6l-3.9 5.2", n: "M24.6 14.8a1.1 1.1 0 1 1 0 2.2a1.1 1.1 0 1 1 0-2.2z", q: null, k: null };

function Shades() {
  return (
    <defs>
      <linearGradient id="piece-light-fill" x1="0" y1="0" x2="0.35" y2="1">
        <stop offset="0" className="[stop-color:var(--piece-light)]" />
        <stop offset="1" className="[stop-color:var(--piece-light-shade)]" />
      </linearGradient>
      <linearGradient id="piece-dark-fill" x1="0" y1="0" x2="0.35" y2="1">
        <stop offset="0" className="[stop-color:var(--piece-dark)]" />
        <stop offset="1" className="[stop-color:var(--piece-dark-shade)]" />
      </linearGradient>
    </defs>
  );
}

const SHADE: Record<PieceShade, { body: string; rim: string; mark: string; glow: string }> = {
  light: {
    body: "fill-[url(#piece-light-fill)]",
    rim: "stroke-piece-light-edge",
    mark: "stroke-piece-light-edge fill-piece-light-edge",
    glow: "drop-shadow-[0_3px_3px_color-mix(in_oklab,var(--board-frame)_80%,transparent)]",
  },
  dark: {
    body: "fill-[url(#piece-dark-fill)]",
    rim: "stroke-piece-dark-edge",
    mark: "stroke-piece-dark-edge fill-piece-dark-edge",
    glow: "drop-shadow-[0_3px_3px_color-mix(in_oklab,var(--board-frame)_90%,transparent)]",
  },
};

export function ChessPiece({ kind, shade, className }: { kind: ChessKind; shade: PieceShade; className?: string }) {
  const s = SHADE[shade];
  const eye = EYE[kind];
  return (
    <svg viewBox="0 0 45 45" aria-hidden="true" focusable="false" className={cn("size-full", s.glow, className)}>
      <Shades />
      <g className={cn(s.body, s.rim)} strokeWidth={1.35} strokeLinejoin="round">
        {SHAPES[kind].map((d) => (
          <path key={d} d={d} />
        ))}
        <path d={BASE} />
      </g>
      <path d="M13.8 38.2h17.4" className={cn(s.rim, "opacity-40")} strokeWidth={0.8} strokeLinecap="round" fill="none" />
      {eye && <path d={eye} className={kind === "n" ? cn(s.mark, "stroke-0") : cn(s.rim)} strokeWidth={1.6} strokeLinecap="round" fill={kind === "n" ? undefined : "none"} />}
    </svg>
  );
}

export function DamaPiece({ shade, king, className }: { shade: PieceShade; king: boolean; className?: string }) {
  const s = SHADE[shade];
  return (
    <svg viewBox="0 0 45 45" aria-hidden="true" focusable="false" className={cn("size-full", s.glow, className)}>
      <Shades />
      <ellipse cx={22.5} cy={26} rx={15.5} ry={6.5} className={cn(s.body, s.rim)} strokeWidth={1.3} />
      <path d="M7 22v4c0 3.6 6.9 6.5 15.5 6.5S38 29.6 38 26v-4" className={cn(s.body, s.rim)} strokeWidth={1.3} />
      <ellipse cx={22.5} cy={22} rx={15.5} ry={6.5} className={cn(s.body, s.rim)} strokeWidth={1.3} />
      <ellipse cx={22.5} cy={22} rx={10} ry={4} className={cn(s.rim, "opacity-45")} fill="none" strokeWidth={1} />
      {king && <path d="M15.6 22.6l1.8-5.2l3 3.2l2.1-4.6l2.1 4.6l3-3.2l1.8 5.2z" className={s.mark} strokeWidth={0.8} strokeLinejoin="round" />}
    </svg>
  );
}

export function Checker({ shade, className }: { shade: PieceShade; className?: string }) {
  const s = SHADE[shade];
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false" className={cn("size-full", s.glow, className)}>
      <Shades />
      <circle cx={20} cy={20} r={17.5} className={cn(s.body, s.rim)} strokeWidth={1.6} />
      <circle cx={20} cy={20} r={11.5} className={cn(s.rim, "opacity-40")} fill="none" strokeWidth={1.2} />
      <circle cx={20} cy={20} r={5} className={cn(s.rim, "opacity-25")} fill="none" strokeWidth={1} />
    </svg>
  );
}
