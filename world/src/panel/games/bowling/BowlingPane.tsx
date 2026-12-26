import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Eye, RotateCcw } from "lucide-react";
import type { GameView } from "../../../protocol";
import type { BowlingView } from "../../../protocol/BowlingView";
import type { RollView } from "../../../protocol/RollView";
import { BOWL_TONES } from "../../../scene/theme";
import { facetedArc, octagon } from "../skill3d/outline";
import { Button } from "../../../ui/button";
import { Segmented } from "../../../ui/segmented";
import { cn } from "../../../ui/utils";
import { usePanel } from "../../hooks";
import { useSkillHost } from "../skill3d/use-host";
import { useGame, useGameStore } from "../store";
import { BowlingScene, type Phase, type Roll } from "./scene";
import { DRAWS, SWING } from "./rules";
import { Sheet, tally } from "./Sheet";
import { SwingMeter, keySwing, type SwingResult } from "./swing";
import { BOWL_WORDS, type BowlWords } from "./words";

type Props = { game: GameView; view: BowlingView; name: string };

const ARROWS = [5, 10, 15, 20, 25, 30, 35];

function rollOf(r: RollView): Roll {
  return { ball: r.ball, pins: r.pins, pinsFrom: r.pins_from, fps: r.fps, events: r.events, stand: r.stand, left: r.left, by: r.by === "owner" ? "owner" : "engram", before: r.before };
}

function Chip({ children, tone, data }: { children: ReactNode; tone?: "mine" | "theirs"; data?: string }) {
  return (
    <span data-chip={data} className="inline-flex items-center gap-1.5 rounded-lg bg-black/55 px-2 py-1 text-[11px] font-medium text-foreground ring-1 ring-white/10 backdrop-blur">
      {tone && <span className={cn("size-2 rounded-full", tone === "mine" ? "bg-dart-flight" : "bg-dart-flight-them")} />}
      {children}
    </span>
  );
}

function PinDiagram({ standing, w }: { standing: boolean[]; w: BowlWords }) {
  const spots = [
    [0, 3],
    [-1, 2],
    [1, 2],
    [-2, 1],
    [0, 1],
    [2, 1],
    [-3, 0],
    [-1, 0],
    [1, 0],
    [3, 0],
  ];
  const up = standing.map((s, i) => (s ? i + 1 : 0)).filter(Boolean);
  const label = up.length === 10 ? w.full : w.standing(up.join(", ") || "–");
  return (
    <div data-pins className="absolute right-2 bottom-2 rounded-xl bg-black/55 px-2.5 py-2 ring-1 ring-white/10 backdrop-blur">
      <svg width="64" height="44" viewBox="-3.8 -0.8 7.6 4.6" role="img" aria-label={label}>
        {spots.map(([x, y], i) => (
          <polygon key={i} points={octagon(x, y, 0.58)} fill={standing[i] ? BOWL_TONES.pin : "transparent"} stroke={standing[i] ? BOWL_TONES.pin : BOWL_TONES.empty} strokeOpacity={standing[i] ? 1 : 0.33} strokeWidth="0.14" />
        ))}
      </svg>
      <div className="mt-0.5 text-center text-[10px] text-muted-foreground">{label}</div>
    </div>
  );
}

function SwingArc({ at, w }: { at: number; w: BowlWords }) {
  const a = (v: number) => Math.PI * (1 - v);
  const p = (v: number, r = 38) => [50 + Math.cos(a(v)) * r, 46 - Math.sin(a(v)) * r * 0.9];
  const arc = (v0: number, v1: number) => facetedArc((v) => p(v), v0, v1, Math.max(1, Math.round((v1 - v0) * 6)));
  const centre = SWING.releaseAt;
  const half = SWING.window / 1000 / SWING.approachS;
  const [bx, by] = p(Math.max(0, Math.min(1, at)));
  return (
    <div data-arc className="absolute right-2 bottom-2 rounded-xl bg-black/55 px-2 pt-1.5 pb-1 ring-1 ring-white/10 backdrop-blur">
      <svg width="100" height="52" aria-hidden="true">
        <polyline points={arc(0, 1)} fill="none" stroke="white" strokeOpacity="0.18" strokeWidth="5" strokeLinejoin="bevel" />
        <polyline points={arc(centre - half, centre + half)} fill="none" stroke="var(--dart-flight)" strokeOpacity="0.9" strokeWidth="5" strokeLinejoin="bevel" />
        <polygon points={octagon(bx, by, 5.8)} fill="var(--dart-flight)" stroke={BOWL_TONES.diagramEdge} strokeWidth="1.5" />
      </svg>
      <div className="text-center text-[10px] text-muted-foreground">{w.release}</div>
    </div>
  );
}

export default function BowlingPane({ game, view, name }: Props) {
  const lang = usePanel((c) => c.ui.lang);
  const w = BOWL_WORDS[lang] ?? BOWL_WORDS.en;
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const scene = useRef<BowlingScene | null>(null);
  const meter = useRef(new SwingMeter());
  const played = useRef<string | null>(null);
  const queue = useRef<RollView[]>([]);
  const keyStart = useRef<number | null>(null);
  const [phase, setPhase] = useState<Phase["kind"]>("idle");
  const [progress, setProgress] = useState(0);
  const [stand, setStand] = useState(25);
  const [target, setTarget] = useState(10);
  const [left, setLeft] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [hook, setHook] = useState(1);
  const [note, setNote] = useState<string | null>(null);
  const [shown, setShown] = useState<boolean[]>(view.standing);
  const [board, setBoard] = useState<BowlingView>(view);
  const rolling = useRef(false);
  const ready = game.status === "playing" || (game.status as string) === "ready";
  const mine = game.turn === "owner" && ready && phase === "idle" && !game.outcome;
  const rollKey = (v: BowlingView) => `${v.owner.frames.flat().length + v.engram.frames.flat().length}`;
  if (played.current === null) played.current = view.last ? rollKey(view) : "0";
  const { canvas, host } = useSkillHost({ name: "bowling", budget: DRAWS }, (h) => {
    const s = new BowlingScene(h, h.tokens.mine, h.tokens.theirs);
    s.setRack(view.standing, view.pins);
    s.onPhase = (p) => {
      setPhase(p.kind);
      if (p.kind === "approach") setProgress(p.t / p.total);
    };
    scene.current = s;
    s.idle(game.turn === "owner", game.turn === "engram");
    s.snap();
    return () => {
      s.dispose();
      scene.current = null;
    };
  });

  useEffect(() => {
    const s = scene.current;
    if (!s || s.phase.kind !== "idle") return;
    s.stand = stand;
    s.target = target;
    s.left = left;
    s.idle(mine, game.turn === "engram" && !game.outcome);
    s.refresh();
  }, [stand, target, left, mine, game.turn, game.outcome, host]);

  useEffect(() => {
    if (!view.last) return;
    const key = rollKey(view);
    if (played.current === key) return;
    played.current = key;
    queue.current.push(view.last);
    pump();
  });

  function pump(): void {
    const s = scene.current;
    if (!s) return;
    if (s.phase.kind !== "idle" && s.phase.kind !== "approach") return;
    const next = queue.current.shift();
    if (!next) {
      s.setRack(view.standing, view.pins);
      setShown(view.standing);
      return;
    }
    setShown(next.before);
    rolling.current = true;
    const settled = view;
    if (next.by === "engram") {
      s.stand = next.stand;
      s.left = false;
    }
    s.play(rollOf(next), () => {
      rolling.current = false;
      s.setRack(view.standing, view.pins);
      setShown(view.standing);
      setBoard(settled);
      s.idle(game.turn === "owner", game.turn === "engram");
      pump();
    });
  }

  useEffect(() => {
    if (!rolling.current && phase === "idle" && queue.current.length === 0 && (!view.last || played.current === rollKey(view))) setBoard(view);
  }, [view, phase]);

  const shoot = (r: SwingResult) => {
    if (busy) return;
    const late = r.timing > SWING.window ? w.late : r.timing < -SWING.window ? w.early : w.onTime;
    setNote(late);
    const spin = r.keys ? r.spin : Math.max(-1, Math.min(1, SWING.keyHooks[hook] + r.spin));
    void store.shoot({ x: stand, y: target, power: r.power, spin, left, stroke: { steer: r.steer, jerk: 0, over: 0, timing: r.timing, keys: r.keys } });
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!mine || (e.target as HTMLElement).closest("button")) return;
    const s = scene.current;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((e.clientY - r.top) / r.height) * 2 - 1);
    if (ny > -0.2 && s) {
      const b = s.boardAtScreen(nx, ny);
      if (b) {
        setTarget(b);
        return;
      }
    }
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    meter.current.begin({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    s?.beginApproach(false, SWING.approachS);
  };

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const m = meter.current;
    if (!m.active) return;
    m.move({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    if (scene.current) scene.current.swing = m.progress(e.timeStamp);
  };

  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const m = meter.current;
    if (!m.active) return;
    const res = m.release({ t: e.timeStamp, x: e.clientX, y: e.clientY }, left);
    if (res) shoot(res);
    else {
      scene.current?.idle(mine, false);
      setPhase("idle");
    }
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!mine && keyStart.current === null) return;
    const k = e.key;
    if (k === "ArrowLeft" || k === "ArrowRight") {
      e.preventDefault();
      const d = (k === "ArrowLeft" ? 1 : -1) * (left ? -1 : 1);
      if (e.shiftKey) setTarget((t) => Math.max(1, Math.min(39, t + d)));
      else setStand((s) => Math.max(1, Math.min(39, s + d)));
    } else if (k === "ArrowUp" || k === "ArrowDown") {
      e.preventDefault();
      setSpeed((s) => Math.max(0, Math.min(2, s + (k === "ArrowUp" ? 1 : -1))));
    } else if (k === "h" || k === "H") setHook((h) => (h + 1) % 3);
    else if (k === " ") {
      e.preventDefault();
      if (keyStart.current === null) {
        keyStart.current = performance.now();
        scene.current?.beginApproach(false, SWING.approachS);
      } else {
        const start = keyStart.current;
        keyStart.current = null;
        shoot(keySwing(start, performance.now(), SWING.keyPowers[speed], SWING.keyHooks[hook]));
      }
    }
  };

  const replay = () => {
    const s = scene.current;
    if (!s || !view.last || s.phase.kind !== "idle") return;
    setShown(view.last.before);
    s.play(rollOf(view.last), () => {
      s.setRack(view.standing, view.pins);
      setShown(view.standing);
      s.idle(mine, game.turn === "engram");
    });
  };

  const arrow = ARROWS.indexOf(target);
  const current = !game.outcome && game.turn ? { who: game.turn === "owner" ? ("owner" as const) : ("engram" as const), frame: view.frame - 1 } : null;
  const chip =
    phase === "approach" ? (
      <Chip tone={view.last?.by === "engram" || game.turn === "engram" ? "theirs" : "mine"} data="approach">{game.turn === "engram" ? w.bowling(name, view.frame) : progress > 0.6 ? w.letGo : w.swing}</Chip>
    ) : phase === "sweep" ? (
      <Chip data="sweep">{w.sweep}</Chip>
    ) : phase === "roll" ? (
      view.last?.by === "engram" ? <Chip tone="theirs">{w.bowling(name, view.last.frame)}</Chip> : <Chip tone="mine">{note ?? w.follow}</Chip>
    ) : mine ? (
      <Chip tone="mine" data="mine">{w.yourTurn(view.frame, view.ball)}</Chip>
    ) : game.turn === "engram" && !game.outcome ? (
      <Chip tone="theirs" data="waiting">{w.waiting(name)}</Chip>
    ) : null;
  const over = game.outcome && board === view && phase === "idle";
  const sumOwner = tally(board.owner.frames);
  const sumEngram = tally(board.engram.frames);

  return (
    <div data-skill="bowling" data-phase={phase}>
      <div
        className="relative mt-1 h-[360px] w-full overflow-hidden rounded-xl bg-black/30 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        tabIndex={0}
        role="application"
        aria-label={`${w.lane}. ${w.keys}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
        style={{ touchAction: "none" }}
      >
        <canvas ref={canvas} className="block h-full w-full" />
        <div className="absolute top-2 left-2 flex flex-col items-start gap-1">
          {chip}
          {mine && <Chip data="stance">{w.stance(stand, target, arrow >= 0 ? w.arrowName(arrow + 1) : `${target}`)}</Chip>}
        </div>
        <div className="absolute top-2 right-2 flex gap-1">
          <span className="inline-flex h-7 items-center gap-1 rounded-lg bg-black/55 px-2 text-[11px] text-muted-foreground ring-1 ring-white/10 backdrop-blur">
            <Eye className="size-3.5" aria-hidden="true" /> {phase === "roll" ? w.follow : phase === "sweep" ? w.pins : w.behind}
          </span>
          <Button variant="secondary" size="icon-sm" aria-label={w.replay} title={w.replay} onClick={replay} disabled={!view.last || phase !== "idle"} className="h-7 w-8 bg-black/55 ring-white/10 backdrop-blur disabled:opacity-40">
            <RotateCcw className="size-3.5" />
          </Button>
        </div>
        {phase === "approach" && game.turn === "owner" ? <SwingArc at={progress} w={w} /> : <PinDiagram standing={shown} w={w} />}
      </div>
      {mine && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            {w.speed}
            <Segmented<string> label={w.speed} value={String(speed)} options={w.speeds.map((l, i) => ({ value: String(i), label: l }))} onChange={(v) => setSpeed(Number(v))} />
          </span>
          <span className="flex items-center gap-1.5">
            {w.hook}
            <Segmented<string> label={w.hook} value={String(hook)} options={w.hooks.map((l, i) => ({ value: String(i), label: l }))} onChange={(v) => setHook(Number(v))} />
          </span>
          <span className="flex items-center gap-1.5">
            {w.hand}
            <Segmented<"right" | "left">
              label={w.hand}
              value={left ? "left" : "right"}
              options={[
                { value: "right", label: w.right },
                { value: "left", label: w.left },
              ]}
              onChange={(v) => setLeft(v === "left")}
            />
          </span>
        </div>
      )}
      <Sheet owner={board.owner} engram={board.engram} name={name} w={w} current={current} />
      {over && (
        <div data-summary className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
          <div className="rounded-lg bg-background/40 px-2 py-1.5 ring-1 ring-border/60">
            {w.you}: {w.summary(sumOwner.strikes, sumOwner.spares, sumOwner.opens)}
          </div>
          <div className="rounded-lg bg-background/40 px-2 py-1.5 ring-1 ring-border/60">
            {name}: {w.summary(sumEngram.strikes, sumEngram.spares, sumEngram.opens)}
          </div>
        </div>
      )}
      {mine && <p className="mt-2 text-[11px] leading-snug text-muted-foreground">{w.help}</p>}
    </div>
  );
}
