import { Checker, type PieceShade } from "./game-pieces";
import { cn } from "./utils";

export const BAR = 25;
export const OFF = 0;
const SHOWN = 5;

export type PointMark = "from" | "target" | "last" | "pick";

function Stack({ count, shade, down, label }: { count: number; shade: PieceShade; down: boolean; label: string | null }) {
  const shown = Math.min(count, SHOWN);
  return (
    <span className={cn("pointer-events-none absolute inset-x-[6%] flex flex-col items-center", down ? "top-[3%]" : "bottom-[3%] flex-col-reverse")}>
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className={cn("aspect-square w-full", i > 0 && (down ? "-mt-[18%]" : "-mb-[18%]"))}>
          <Checker shade={shade} />
        </span>
      ))}
      {label && <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-background/80 px-1.5 text-[10px] font-semibold tabular-nums text-foreground ring-1 ring-border">{label}</span>}
    </span>
  );
}

function Point({
  n,
  owner,
  engram,
  top,
  marks,
  onPoint,
  label,
  ownerShade,
}: {
  n: number;
  owner: number;
  engram: number;
  top: boolean;
  marks: Set<PointMark>;
  onPoint?: (p: number) => void;
  label: string;
  ownerShade: PieceShade;
}) {
  const engramShade: PieceShade = ownerShade === "light" ? "dark" : "light";
  const count = owner || engram;
  const shade = owner ? ownerShade : engramShade;
  const clickable = !!onPoint && (marks.has("from") || marks.has("target") || marks.has("pick"));
  return (
    <button
      type="button"
      data-point={n}
      data-marks={[...marks].join(" ") || undefined}
      aria-label={label}
      disabled={!clickable}
      onClick={() => onPoint?.(n)}
      className={cn("group relative h-full min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default", clickable && "cursor-pointer")}
    >
      <svg viewBox="0 0 20 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 size-full">
        <path d={top ? "M0.6 0 L19.4 0 L10 92 Z" : "M0.6 100 L19.4 100 L10 8 Z"} className={cn(n % 2 === 0 ? "fill-point-a/70" : "fill-point-b/70", marks.has("last") && "fill-board-mark/45", marks.has("target") && "fill-board-mark/60")} />
      </svg>
      {marks.has("target") && <span aria-hidden="true" className={cn("absolute left-1/2 aspect-square w-[42%] -translate-x-1/2 animate-mark-in rounded-full bg-board-mark/70 shadow-[0_0_10px_var(--board-mark)] motion-reduce:animate-none", top ? "bottom-[8%]" : "top-[8%]")} />}
      {count > 0 && <Stack count={count} shade={shade} down={top} label={count > SHOWN ? String(count) : null} />}
      {(marks.has("from") || marks.has("pick")) && <span aria-hidden="true" className={cn("absolute inset-x-0 h-[3px] rounded-full", top ? "top-0" : "bottom-0", marks.has("pick") ? "bg-board-pick shadow-[0_0_10px_var(--board-pick)]" : "bg-board-mark/60 group-hover:bg-board-mark")} />}
    </button>
  );
}

export function TavlaBoard({
  owner,
  engram,
  ownerShade,
  marks,
  onPoint,
  pointLabel,
  barLabel,
  offLabel,
  label,
}: {
  owner: number[];
  engram: number[];
  ownerShade: PieceShade;
  marks: Map<number, Set<PointMark>>;
  onPoint?: (p: number) => void;
  pointLabel: (n: number, owner: number, engram: number) => string;
  barLabel: string;
  offLabel: string;
  label: string;
}) {
  const at = (p: number) => ({ owner: owner[p] ?? 0, engram: engram[25 - p] ?? 0 });
  const point = (n: number, top: boolean) => {
    const c = at(n);
    return <Point key={n} n={n} owner={c.owner} engram={c.engram} top={top} marks={marks.get(n) ?? new Set()} onPoint={onPoint} label={pointLabel(n, c.owner, c.engram)} ownerShade={ownerShade} />;
  };
  const engramShade: PieceShade = ownerShade === "light" ? "dark" : "light";
  const barMarks = marks.get(BAR) ?? new Set<PointMark>();
  const offMarks = marks.get(OFF) ?? new Set<PointMark>();
  const ownerOff = 15 - owner.slice(1).reduce((a, b) => a + b, 0);
  const engramOff = 15 - engram.slice(1).reduce((a, b) => a + b, 0);
  const half = (from: number, top: boolean) => (
    <div className="grid h-full grid-cols-6 gap-[3%]">{Array.from({ length: 6 }, (_, i) => point(top ? from + i : from - i, top))}</div>
  );
  return (
    <div role="group" aria-label={label} data-tavla className="relative grid aspect-[13/10] w-full grid-cols-[1fr_7%_1fr_9%] gap-[1.5%] rounded-xl bg-board-frame p-[2.5%] shadow-[0_24px_60px_-28px_var(--brand-violet),inset_0_0_0_1px_var(--board-edge)] ring-1 ring-board-edge/60">
      <div className="grid grid-rows-[1fr_8%_1fr] rounded-lg bg-felt p-[3%] shadow-[inset_0_0_10px_color-mix(in_oklab,var(--board-frame)_60%,transparent)] ring-1 ring-felt-edge">
        {half(13, true)}
        <span />
        {half(12, false)}
      </div>
      <button
        type="button"
        data-point={BAR}
        aria-label={barLabel}
        disabled={!onPoint || !(barMarks.has("from") || barMarks.has("pick"))}
        onClick={() => onPoint?.(BAR)}
        className={cn("relative flex flex-col items-center justify-between rounded-md bg-board-edge/30 py-[20%] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default", barMarks.has("pick") && "ring-2 ring-board-pick", barMarks.has("from") && "cursor-pointer ring-1 ring-board-mark/60")}
      >
        <span className="w-[80%] space-y-[-40%]">{Array.from({ length: Math.min(engram[BAR] ?? 0, 3) }, (_, i) => <span key={i} className="block aspect-square"><Checker shade={engramShade} /></span>)}</span>
        <span className="w-[80%] space-y-[-40%]">{Array.from({ length: Math.min(owner[BAR] ?? 0, 3) }, (_, i) => <span key={i} className="block aspect-square"><Checker shade={ownerShade} /></span>)}</span>
      </button>
      <div className="grid grid-rows-[1fr_8%_1fr] rounded-lg bg-felt p-[3%] shadow-[inset_0_0_10px_color-mix(in_oklab,var(--board-frame)_60%,transparent)] ring-1 ring-felt-edge">
        {half(19, true)}
        <span />
        {half(6, false)}
      </div>
      <button
        type="button"
        data-point={OFF}
        aria-label={offLabel}
        disabled={!onPoint || !offMarks.has("target")}
        onClick={() => onPoint?.(OFF)}
        className={cn("grid grid-rows-2 gap-[4%] rounded-md bg-felt/80 p-[8%] outline-none ring-1 ring-felt-edge focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default", offMarks.has("target") && "cursor-pointer ring-2 ring-board-mark shadow-[0_0_14px_color-mix(in_oklab,var(--board-mark)_45%,transparent)]")}
      >
        <span className="flex flex-col justify-start gap-[2px]">{Array.from({ length: engramOff }, (_, i) => <span key={i} className={cn("h-[5px] w-full rounded-sm", engramShade === "light" ? "bg-piece-light" : "bg-piece-dark ring-1 ring-piece-dark-edge/50")} />)}</span>
        <span className="flex flex-col justify-end gap-[2px]">{Array.from({ length: ownerOff }, (_, i) => <span key={i} className={cn("h-[5px] w-full rounded-sm", ownerShade === "light" ? "bg-piece-light" : "bg-piece-dark ring-1 ring-piece-dark-edge/50")} />)}</span>
      </button>
    </div>
  );
}

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[26, 26], [50, 50], [74, 74]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};

export function Die({ value, used = false, rolling = false, className }: { value: number; used?: boolean; rolling?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" role="img" aria-label={String(value)} className={cn("size-10 drop-shadow-[0_6px_10px_color-mix(in_oklab,var(--board-frame)_90%,transparent)] transition-opacity duration-300", used && "opacity-30", rolling && "animate-die-roll motion-reduce:animate-none", className)}>
      <rect x={6} y={6} width={88} height={88} rx={20} className="fill-die-face stroke-piece-light-shade" strokeWidth={3} />
      {(PIPS[value] ?? []).map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={8.5} className="fill-die-pip" />
      ))}
    </svg>
  );
}
