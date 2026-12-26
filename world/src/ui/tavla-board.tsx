import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { reducedMotion, useBoardDrag } from "./board-drag";
import { BOARD } from "./board-rules";
import { Checker, type PieceShade } from "./game-pieces";
import { cn } from "./utils";

export const BAR = 25;
export const OFF = 0;
const SHOWN = BOARD.stackShown;

export type PointMark = "from" | "target" | "last" | "pick" | "hover" | "hit";

export type Sides = { owner: number[]; engram: number[] };

export type TavlaStep = { who: "owner" | "engram"; from: number; to: number; hit: boolean; after: Sides };

export type TavlaMotion = { key: string; before: Sides; steps: TavlaStep[]; ms: number };

export function flip(p: number): number {
  return p === BAR || p === OFF ? p : 25 - p;
}

export function applyHop(s: Sides, who: "owner" | "engram", from: number, to: number, hit: boolean): Sides {
  const owner = [...s.owner];
  const engram = [...s.engram];
  const mine = who === "owner" ? owner : engram;
  const theirs = who === "owner" ? engram : owner;
  mine[from] = Math.max(0, (mine[from] ?? 0) - 1);
  if (to !== OFF) mine[to] = (mine[to] ?? 0) + 1;
  if (hit && to !== OFF) {
    theirs[25 - to] = 0;
    theirs[BAR] = (theirs[BAR] ?? 0) + 1;
  }
  return { owner, engram };
}

function Stack({ count, shade, down, label }: { count: number; shade: PieceShade; down: boolean; label: string | null }) {
  const shown = Math.min(count, SHOWN);
  return (
    <span className={cn("pointer-events-none absolute inset-x-[6%] flex flex-col items-center", down ? "top-[3%]" : "bottom-[3%] flex-col-reverse")}>
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className={cn("aspect-square w-full", i > 0 && (down ? "-mt-[18%]" : "-mb-[18%]"))}>
          <Checker shade={shade} />
        </span>
      ))}
      {label && <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-background/85 px-1.5 text-[10px] font-semibold tabular-nums text-foreground ring-1 ring-border">{label}</span>}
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
  bind,
  label,
  ownerShade,
  live,
}: {
  n: number;
  owner: number;
  engram: number;
  top: boolean;
  marks: Set<PointMark>;
  onPoint?: (p: number) => void;
  bind?: object;
  label: string;
  ownerShade: PieceShade;
  live: boolean;
}) {
  const engramShade: PieceShade = ownerShade === "light" ? "dark" : "light";
  const count = owner || engram;
  const shade = owner ? ownerShade : engramShade;
  const clickable = live && !!onPoint && (marks.has("from") || marks.has("target") || marks.has("pick"));
  return (
    <button
      type="button"
      data-point={n}
      data-marks={[...marks].filter((m) => m !== "hover").join(" ") || undefined}
      data-over={marks.has("hover") || undefined}
      aria-label={label}
      aria-disabled={!clickable || undefined}
      tabIndex={clickable ? 0 : -1}
      onClick={() => clickable && onPoint?.(n)}
      {...(clickable ? bind : {})}
      className={cn("group relative h-full min-w-0 touch-none outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]", clickable ? "cursor-pointer" : "cursor-default")}
    >
      <svg viewBox="0 0 20 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 size-full">
        <path
          d={top ? "M0.6 0 L19.4 0 L10 92 Z" : "M0.6 100 L19.4 100 L10 8 Z"}
          className={cn(n % 2 === 0 ? "fill-point-a/70" : "fill-point-b/70", marks.has("last") && "fill-board-mark/45", (marks.has("target") || marks.has("hover")) && "fill-board-mark/65")}
        />
      </svg>
      {marks.has("target") && <span aria-hidden="true" className={cn("absolute left-1/2 aspect-square w-[34%] -translate-x-1/2 rotate-45 animate-mark-in bg-board-mark/75 shadow-[0_0_10px_var(--board-mark)] motion-reduce:animate-none", top ? "bottom-[8%]" : "top-[8%]")} />}
      {count > 0 && <Stack count={count} shade={shade} down={top} label={count > SHOWN ? String(count) : null} />}
      {(marks.has("from") || marks.has("pick")) && <span aria-hidden="true" className={cn("absolute inset-x-0 h-[3px]", top ? "top-0" : "bottom-0", marks.has("pick") ? "bg-board-pick shadow-[0_0_10px_var(--board-pick)]" : "bg-board-mark/60 group-hover:bg-board-mark")} />}
    </button>
  );
}

type Spot = { x: number; y: number; size: number };

function slotOf(box: HTMLElement, p: number, side: "owner" | "engram", index: number): Spot | null {
  const el = box.querySelector(`[data-point="${p}"]`) as HTMLElement | null;
  if (!el) return null;
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (p === BAR || p === OFF) {
    const size = Math.min(r.width * 0.8, r.height / 4);
    const y = side === "engram" ? r.top + r.height * 0.25 : r.top + r.height * 0.75;
    return { x: r.left - b.left + r.width / 2, y: y - b.top, size };
  }
  const size = r.width * 0.88;
  const top = p >= 13;
  const step = size * (1 - BOARD.stackOverlap);
  const i = Math.min(index, SHOWN - 1);
  const y = top ? r.top + r.height * 0.03 + size / 2 + i * step : r.bottom - r.height * 0.03 - size / 2 - i * step;
  return { x: r.left - b.left + r.width / 2, y: y - b.top, size };
}

function Flying({ from, to, ms, shade }: { from: Spot; to: Spot; ms: number; shade: PieceShade }) {
  const [gone, setGone] = useState(false);
  useLayoutEffect(() => {
    const raf = requestAnimationFrame(() => setGone(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  const at = gone ? to : from;
  const style: CSSProperties = {
    width: from.size,
    height: from.size,
    transform: `translate(${at.x - from.size / 2}px, ${at.y - from.size / 2}px)`,
    transitionDuration: `${ms}ms`,
  };
  return (
    <span aria-hidden="true" data-flying className="pointer-events-none absolute top-0 left-0 z-20 transition-transform ease-[cubic-bezier(0.22,0.8,0.24,1)] motion-reduce:transition-none" style={style}>
      <Checker shade={shade} className="drop-shadow-[0_12px_10px_color-mix(in_oklab,var(--board-frame)_75%,transparent)]" />
    </span>
  );
}

type Phase = { key: string; k: number; stage: "fly" | "hit" };

function useTavlaMotion(motion: TavlaMotion | null | undefined, win: Window | null): Phase | null {
  const [phase, setPhase] = useState<Phase | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const reduced = reducedMotion(win);
  useEffect(() => {
    if (!motion || reduced || motion.steps.length === 0) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let t = BOARD.settleMs;
    motion.steps.forEach((s, k) => {
      timers.push(setTimeout(() => setPhase({ key: motion.key, k, stage: "fly" }), t));
      t += motion.ms;
      if (s.hit) {
        timers.push(setTimeout(() => setPhase({ key: motion.key, k, stage: "hit" }), t));
        t += BOARD.hitMs;
      }
    });
    timers.push(setTimeout(() => setDone(motion.key), t + BOARD.settleMs));
    return () => timers.forEach(clearTimeout);
  }, [motion?.key, reduced]);
  if (!motion || reduced || motion.steps.length === 0 || done === motion.key) return null;
  return phase?.key === motion.key ? phase : { key: motion.key, k: 0, stage: "fly" };
}

export function TavlaBoard({
  owner,
  engram,
  ownerShade,
  marks,
  onPoint,
  drag,
  motion,
  pointLabel,
  barLabel,
  offLabel,
  label,
  live = true,
}: {
  owner: number[];
  engram: number[];
  ownerShade: PieceShade;
  marks: Map<number, Set<PointMark>>;
  onPoint?: (p: number) => void;
  drag?: { canStart: (p: number) => boolean; onDrop: (from: number, to: number) => boolean; onLift?: (p: number | null) => void; onOver?: (p: number | null) => void };
  motion?: TavlaMotion | null;
  pointLabel: (n: number, owner: number, engram: number) => string;
  barLabel: string;
  offLabel: string;
  label: string;
  live?: boolean;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const win = box.current?.ownerDocument.defaultView ?? (typeof window === "undefined" ? null : window);
  const phase = useTavlaMotion(motion, win);
  const hit = useCallback((x: number, y: number) => {
    const all = box.current ? [...box.current.querySelectorAll<HTMLElement>("[data-point]")] : [];
    for (const el of all) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return Number(el.dataset.point);
    }
    return null;
  }, []);
  const dragging = useBoardDrag({
    enabled: live && !!drag,
    canStart: (p) => !!drag?.canStart(p),
    hit,
    onDrop: (from, to) => (to === null ? false : !!drag?.onDrop(from, to)),
  });
  const lifted = dragging.drag?.from ?? null;
  const over = dragging.drag?.over ?? null;
  const latest = useRef(drag);
  latest.current = drag;
  useEffect(() => latest.current?.onLift?.(lifted), [lifted]);
  useEffect(() => latest.current?.onOver?.(over), [over]);

  let sides: Sides = { owner, engram };
  let flying: { from: Spot; to: Spot; shade: PieceShade; ms: number; key: string } | null = null;
  const engramShade: PieceShade = ownerShade === "light" ? "dark" : "light";
  if (phase && motion && box.current) {
    const step = motion.steps[phase.k];
    const prior = phase.k === 0 ? motion.before : motion.steps[phase.k - 1].after;
    const shownFrom = step.who === "owner" ? step.from : flip(step.from);
    const shownTo = step.who === "owner" ? step.to : flip(step.to);
    const shade = step.who === "owner" ? ownerShade : engramShade;
    if (phase.stage === "fly") {
      const mine = step.who === "owner" ? prior.owner : prior.engram;
      const held = { owner: [...prior.owner], engram: [...prior.engram] };
      const arr = step.who === "owner" ? held.owner : held.engram;
      arr[step.from] = Math.max(0, (arr[step.from] ?? 0) - 1);
      sides = held;
      const fromIndex = Math.max(0, (mine[step.from] ?? 1) - 1);
      const toCount = step.to === OFF ? 0 : step.who === "owner" ? (prior.owner[step.to] ?? 0) : (prior.engram[step.to] ?? 0);
      const a = slotOf(box.current, shownFrom, step.who, fromIndex);
      const b = slotOf(box.current, shownTo, step.who, toCount);
      if (a && b) flying = { from: a, to: b, shade, ms: motion.ms, key: `${phase.key}-${phase.k}-fly` };
    } else {
      const victim = step.who === "owner" ? "engram" : "owner";
      const held = { owner: [...step.after.owner], engram: [...step.after.engram] };
      const arr = victim === "owner" ? held.owner : held.engram;
      arr[BAR] = Math.max(0, (arr[BAR] ?? 0) - 1);
      sides = held;
      const a = slotOf(box.current, shownTo, victim, 0);
      const b = slotOf(box.current, BAR, victim, 0);
      if (a && b) flying = { from: a, to: b, shade: victim === "owner" ? ownerShade : engramShade, ms: BOARD.hitMs, key: `${phase.key}-${phase.k}-hit` };
    }
  }
  const at = (p: number) => ({ owner: sides.owner[p] ?? 0, engram: sides.engram[25 - p] ?? 0 });
  const point = (n: number, top: boolean) => {
    const c = at(n);
    const m = new Set(marks.get(n) ?? []);
    if (over === n) m.add("hover");
    return <Point key={n} n={n} owner={c.owner} engram={c.engram} top={top} marks={m} onPoint={onPoint} bind={dragging.bind(n)} label={pointLabel(n, c.owner, c.engram)} ownerShade={ownerShade} live={live && !phase} />;
  };
  const barMarks = marks.get(BAR) ?? new Set<PointMark>();
  const offMarks = new Set(marks.get(OFF) ?? []);
  if (over === OFF) offMarks.add("hover");
  const ownerOff = 15 - sides.owner.slice(1).reduce((a, b) => a + b, 0);
  const engramOff = 15 - sides.engram.slice(1).reduce((a, b) => a + b, 0);
  const half = (from: number, top: boolean) => <div className="grid h-full grid-cols-6 gap-[3%]">{Array.from({ length: 6 }, (_, i) => point(top ? from + i : from - i, top))}</div>;
  const barClickable = live && !phase && !!onPoint && (barMarks.has("from") || barMarks.has("pick"));
  const offClickable = live && !phase && !!onPoint && offMarks.has("target");
  let ghost = null;
  const ghostOf = dragging.drag ?? dragging.snap;
  if (ghostOf && box.current) {
    const b = box.current.getBoundingClientRect();
    const home = slotOf(box.current, ghostOf.from, "owner", Math.max(0, (sides.owner[ghostOf.from] ?? 1) - 1));
    const size = home?.size ?? 24;
    const back = dragging.snap?.back && !dragging.drag;
    const x = back && home ? home.x - size / 2 : ghostOf.x - b.left - size / 2;
    const y = back && home ? home.y - size / 2 : ghostOf.y - b.top - size / 2;
    ghost = (
      <span aria-hidden="true" data-ghost className={cn("pointer-events-none absolute top-0 left-0 z-20", back && "transition-transform ease-out")} style={{ width: size, height: size, transform: `translate(${x}px, ${y}px) scale(${back ? 1 : BOARD.ghostScale})`, transitionDuration: back ? `${BOARD.snapMs}ms` : undefined }}>
        <Checker shade={ownerShade} className="drop-shadow-[0_14px_10px_color-mix(in_oklab,var(--board-frame)_75%,transparent)]" />
      </span>
    );
  }
  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      data-tavla
      data-review={!live || undefined}
      className={cn(
        "relative grid aspect-[13/10] w-full grid-cols-[1fr_7%_1fr_9%] gap-[1.5%] bg-board-frame p-[2.5%] shadow-[0_24px_60px_-28px_var(--brand-violet),inset_0_0_0_1px_var(--board-edge)] ring-1 ring-board-edge/60 select-none [clip-path:polygon(10px_0,calc(100%-10px)_0,100%_10px,100%_calc(100%-10px),calc(100%-10px)_100%,10px_100%,0_calc(100%-10px),0_10px)]",
        !live && "saturate-[0.8]",
      )}
    >
      <div className="grid grid-rows-[1fr_8%_1fr] bg-felt p-[3%] shadow-[inset_0_0_10px_color-mix(in_oklab,var(--board-frame)_60%,transparent)] ring-1 ring-felt-edge">
        {half(13, true)}
        <span />
        {half(12, false)}
      </div>
      <button
        type="button"
        data-point={BAR}
        data-marks={[...barMarks].join(" ") || undefined}
        aria-label={barLabel}
        aria-disabled={!barClickable || undefined}
        tabIndex={barClickable ? 0 : -1}
        onClick={() => barClickable && onPoint?.(BAR)}
        {...(barClickable ? dragging.bind(BAR) : {})}
        className={cn(
          "relative flex touch-none flex-col items-center justify-between bg-board-edge/30 py-[20%] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]",
          barMarks.has("pick") && "ring-2 ring-board-pick",
          barMarks.has("from") && "cursor-pointer ring-1 ring-board-mark/60",
          barMarks.has("hit") && "ring-2 ring-board-check/70",
        )}
      >
        <span className="w-[80%] space-y-[-40%]">{Array.from({ length: Math.min(sides.engram[BAR] ?? 0, 3) }, (_, i) => <span key={i} className="block aspect-square"><Checker shade={engramShade} /></span>)}</span>
        <span className="w-[80%] space-y-[-40%]">{Array.from({ length: Math.min(sides.owner[BAR] ?? 0, 3) }, (_, i) => <span key={i} className="block aspect-square"><Checker shade={ownerShade} /></span>)}</span>
      </button>
      <div className="grid grid-rows-[1fr_8%_1fr] bg-felt p-[3%] shadow-[inset_0_0_10px_color-mix(in_oklab,var(--board-frame)_60%,transparent)] ring-1 ring-felt-edge">
        {half(19, true)}
        <span />
        {half(6, false)}
      </div>
      <button
        type="button"
        data-point={OFF}
        data-marks={[...offMarks].filter((m) => m !== "hover").join(" ") || undefined}
        data-over={offMarks.has("hover") || undefined}
        aria-label={offLabel}
        aria-disabled={!offClickable || undefined}
        tabIndex={offClickable ? 0 : -1}
        onClick={() => offClickable && onPoint?.(OFF)}
        className={cn(
          "grid grid-rows-2 gap-[4%] bg-felt/80 p-[8%] outline-none ring-1 ring-felt-edge focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]",
          offMarks.has("target") && "cursor-pointer ring-2 ring-board-mark shadow-[0_0_14px_color-mix(in_oklab,var(--board-mark)_45%,transparent)]",
          offMarks.has("hover") && "bg-board-mark/25",
          offMarks.has("last") && "ring-2 ring-board-mark/60",
        )}
      >
        <span className="flex flex-col justify-start gap-[2px]">{Array.from({ length: engramOff }, (_, i) => <span key={i} className={cn("h-[5px] w-full", engramShade === "light" ? "bg-piece-light" : "bg-piece-dark ring-1 ring-piece-dark-edge/50")} />)}</span>
        <span className="flex flex-col justify-end gap-[2px]">{Array.from({ length: ownerOff }, (_, i) => <span key={i} className={cn("h-[5px] w-full", ownerShade === "light" ? "bg-piece-light" : "bg-piece-dark ring-1 ring-piece-dark-edge/50")} />)}</span>
      </button>
      {flying && <Flying key={flying.key} from={flying.from} to={flying.to} ms={flying.ms} shade={flying.shade} />}
      {ghost}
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
      <path d="M18 6H82L94 18V82L82 94H18L6 82V18Z" className="fill-die-face stroke-piece-light-shade" strokeWidth={3} strokeLinejoin="miter" />
      {(PIPS[value] ?? []).map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x - 7.5} y={y - 7.5} width={15} height={15} className="fill-die-pip" />
      ))}
    </svg>
  );
}
