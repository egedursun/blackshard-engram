import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { RotateCcw } from "lucide-react";
import type { GameView } from "../../../protocol";
import type { BowlingView } from "../../../protocol/BowlingView";
import type { RollView } from "../../../protocol/RollView";
import { BOWL_TONES } from "../../../scene/theme";
import { octagon } from "../skill3d/outline";
import { Chip, type Tone } from "../skill3d/hud";
import { Callout, HintCard, PowerMeter, SkipButton, useFirstHint, usePowerMeter } from "../skill3d/controls";
import { useCharge } from "../skill3d/charge";
import { HudFrame } from "../skill3d/hud-frame";
import { publishPlaying } from "../skill3d/playing";
import { Button } from "../../../ui/button";
import { Keys } from "../../../ui/kbd";
import { Segmented } from "../../../ui/segmented";
import { cn } from "../../../ui/utils";
import { usePanel } from "../../hooks";
import { useSkillHost } from "../skill3d/use-host";
import { useGame, useGameStore } from "../store";
import { pinSpots } from "./props";
import { BowlingScene, rackAt, type Phase, type Rack, type Roll } from "./scene";
import { BOWL_PACE, DRAWS, THROW } from "./rules";
import { Sheet, tally } from "./Sheet";
import { kmh, meterAt, throwOf } from "./swing";
import { BOWL_WORDS, type BowlWords } from "./words";

type Props = { game: GameView; view: BowlingView; name: string };

type Toast = { text: string; sub?: string; tone: Tone; big: boolean };

export function nextRackOf(queue: { roll: RollView }[], view: BowlingView): Rack {
  const next = queue[0]?.roll;
  return next ? { standing: next.before, at: rackAt(next.pins[0]) } : { standing: view.standing, at: pinSpots().map((spot, i) => view.pins[i] ?? spot) };
}

function rollOf(r: RollView): Roll {
  return { ball: r.ball, pins: r.pins, pinsFrom: r.pins_from, fps: r.fps, events: r.events, stand: r.stand, left: r.left, by: r.by === "owner" ? "owner" : "engram", before: r.before, after: r.before.map((up, i) => up && !r.down.includes(i)), routine: r.routine_ms / 1000 };
}

export function calloutFor(r: RollView, w: BowlWords, note: string | null): Toast {
  const up = r.before.filter(Boolean).length;
  const down = r.down.length;
  const tone: Tone = r.by === "owner" ? "mine" : "theirs";
  const left = r.before.map((s, i) => (s && !r.down.includes(i) ? i + 1 : 0)).filter(Boolean);
  const pace = w.speedOf(Math.round(r.speed * 3.6));
  const tail = [pace, note].filter(Boolean).join(" · ");
  const sub = [left.length && down > 0 ? w.left(left.join(", ")) : null, tail].filter(Boolean).join(" · ");
  if (down === up && up === 10) return { text: w.strike, sub: tail, tone, big: true };
  if (down === up && down > 0) return { text: w.spare, sub: tail, tone, big: true };
  if (r.gutter && down === 0) return { text: w.gutter, sub: tail, tone: "plain", big: false };
  if (down === 0) return { text: w.miss, sub, tone: "plain", big: false };
  if (r.split) return { text: `${w.split} · ${left.join("–")}`, sub: tail, tone: "warn", big: false };
  return { text: w.pins(down), sub, tone, big: false };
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
    <div data-pins className="shrink-0 rounded-xl bg-black/60 px-2.5 py-1.5 ring-1 ring-white/10">
      <svg width="64" height="44" viewBox="-3.8 -0.8 7.6 4.6" role="img" aria-label={label}>
        {spots.map(([x, y], i) => (
          <polygon key={i} points={octagon(x, y, 0.58)} fill={standing[i] ? BOWL_TONES.pin : "transparent"} stroke={standing[i] ? BOWL_TONES.pin : BOWL_TONES.empty} strokeOpacity={standing[i] ? 1 : 0.33} strokeWidth="0.14" />
        ))}
      </svg>
      <div className="mt-0.5 text-center text-[10px] text-muted-foreground">{label}</div>
    </div>
  );
}

export default function BowlingPane({ game, view, name }: Props) {
  const lang = usePanel((c) => c.ui.lang);
  const w = BOWL_WORDS[lang] ?? BOWL_WORDS.en;
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const scene = useRef<BowlingScene | null>(null);
  const played = useRef<string | null>(null);
  const queue = useRef<{ roll: RollView; before: BowlingView; after: BowlingView }[]>([]);
  const latest = useRef({ view, game });
  latest.current = { view, game };
  const lay = useRef(20);
  const target = useRef(16);
  const drag = useRef<{ kind: "ball" | "aim"; x: number; y: number; lay: number; live: boolean } | null>(null);
  const holding = useRef<number | null>(null);
  const meter = usePowerMeter(THROW.sweet);
  const note = useRef<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [phase, setPhase] = useState<Phase["kind"]>("idle");
  const [left, setLeft] = useState(false);
  const [hook, setHook] = useState(1);
  const [charging, setCharging] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [shown, setShown] = useState<boolean[]>(view.standing);
  const [board, setBoard] = useState<BowlingView>(view);
  const [fresh, setFresh] = useState<{ who: "owner" | "engram"; frame: number } | null>(null);
  const hint = useFirstHint("bowling");
  const rolling = useRef(false);
  const pad = useRef<HTMLDivElement>(null);
  useEffect(() => pad.current?.focus({ preventScroll: true }), []);
  const ready = game.status === "playing" || (game.status as string) === "ready";
  const mine = game.turn === "owner" && ready && phase === "idle" && !game.outcome && !waiting;
  const rollKey = (v: BowlingView) => `${v.owner.frames.flat().length + v.engram.frames.flat().length}`;
  if (played.current === null) played.current = view.last ? rollKey(view) : "0";
  const { canvas, host } = useSkillHost({ name: "bowling", budget: DRAWS }, (h) => {
    const s = new BowlingScene(h, h.tokens.mine, h.tokens.theirs);
    s.onRack = (standing) => setShown(standing);
    s.nextRack = () => nextRackOf(queue.current, latest.current.view);
    s.setRack(view.standing, view.pins);
    s.lay = lay.current;
    s.target = target.current;
    let kind: Phase["kind"] = "idle";
    s.onPhase = (p) => {
      if (p.kind === kind) return;
      kind = p.kind;
      setPhase(p.kind);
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
    s.left = left;
    s.hook = THROW.hooks[hook];
    s.idle(mine, game.turn === "engram" && !game.outcome);
    s.refresh();
  }, [left, hook, mine, game.turn, game.outcome, host]);

  useEffect(() => {
    if (!view.last) return;
    const key = rollKey(view);
    if (played.current === key) return;
    played.current = key;
    queue.current.push({ roll: view.last, before: queue.current.at(-1)?.after ?? board, after: view });
    pump();
  });

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (holding.current !== null) cancelAnimationFrame(holding.current);
      publishPlaying(null);
    },
    [],
  );

  const flashToast = (t: Toast | null) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(t);
    if (t) toastTimer.current = setTimeout(() => setToast(null), BOWL_PACE.toast);
  };

  function pump(): void {
    const s = scene.current;
    if (!s) return;
    if (s.phase.kind !== "idle" && s.phase.kind !== "release") return;
    const next = queue.current.shift();
    if (!next) {
      publishPlaying(null);
      const v = latest.current.view;
      if (s.rack().some((up, i) => up !== v.standing[i])) s.setRack(v.standing, v.pins);
      return;
    }
    const r = next.roll;
    rolling.current = true;
    setWaiting(false);
    flashToast(null);
    publishPlaying({ kind: "bowling", by: r.by === "owner" ? "owner" : "engram", totals: [next.before.owner.total, next.before.engram.total] });
    const settled = next.after;
    const by = r.by === "owner" ? "owner" : "engram";
    const said = by === "owner" ? note.current : null;
    s.onImpact = () => flashToast(calloutFor(r, w, said));
    s.play(rollOf(r), () => {
      rolling.current = false;
      const now = latest.current;
      setBoard(settled);
      setFresh({ who: by, frame: r.frame - 1 });
      s.idle(now.game.turn === "owner" && !now.game.outcome, now.game.turn === "engram" && !now.game.outcome);
      s.refresh();
      pump();
    });
  }

  const thrown = rollKey(view);
  useEffect(() => setWaiting(false), [thrown, game.turn]);

  useEffect(() => {
    if (!rolling.current && phase === "idle" && queue.current.length === 0 && (!view.last || played.current === rollKey(view))) setBoard(view);
  }, [view, phase]);

  const setMeter = (v: number) => meter.set(v, `${Math.round(v * 100)}%\n${w.speedOf(kmh(v))}`);

  const stopHold = () => {
    if (holding.current !== null) cancelAnimationFrame(holding.current);
    holding.current = null;
  };

  const charge = useCharge({
    canStart: () => mine,
    onStart: () => {
      setCharging(true);
      const run = () => {
        if (!charge.active()) return;
        const v = meterAt(charge.held(performance.now()));
        setMeter(v);
        const s = scene.current;
        if (s) {
          s.power = v;
          s.refresh();
        }
        holding.current = requestAnimationFrame(run);
      };
      holding.current = requestAnimationFrame(run);
    },
    onRelease: (_now, held) => {
      stopHold();
      setCharging(false);
      setMeter(0);
      if (held >= THROW.hold) shoot(meterAt(held));
    },
    onCancel: () => {
      stopHold();
      setCharging(false);
      setMeter(0);
    },
  });

  const shoot = (level: number) => {
    const s = scene.current;
    if (busy || !mine) return;
    const t = throwOf(level);
    note.current = t.clean ? null : w.tooHard;
    if (s) {
      s.power = t.power;
      s.release();
    }
    setWaiting(true);
    hint.done();
    const stand = Math.max(1, Math.min(39, lay.current + THROW.offset));
    void store.shoot({ x: stand, y: target.current, power: t.power, spin: THROW.hooks[hook], left, stroke: { steer: 0, jerk: 0, over: 0, timing: t.timing, keys: false } }).then((ok) => {
      if (ok) return;
      setWaiting(false);
      scene.current?.unrelease(latest.current.game.turn === "owner");
    });
  };

  const norm = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { nx: ((e.clientX - r.left) / r.width) * 2 - 1, ny: -(((e.clientY - r.top) / r.height) * 2 - 1) };
  };

  const moveLay = (b: number) => {
    const s = scene.current;
    lay.current = Math.max(THROW.lay[0], Math.min(THROW.lay[1], Math.round(b)));
    if (s) {
      s.lay = lay.current;
      s.refresh();
    }
  };

  const aimTo = (b: number) => {
    const s = scene.current;
    target.current = Math.max(1, Math.min(39, Math.round(b)));
    if (s) {
      s.target = target.current;
      s.refresh();
    }
  };

  const cursor = (c: string) => pad.current?.setAttribute("data-cursor", c);

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!mine || e.button !== 0 || (e.target as HTMLElement).closest("button,[data-meter]")) return;
    const s = scene.current;
    if (!s) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const { nx, ny } = norm(e);
    if (s.nearBall(nx, ny)) {
      drag.current = { kind: "ball", x: e.clientX, y: e.clientY, lay: lay.current, live: true };
      cursor("moving");
      return;
    }
    drag.current = { kind: "aim", x: e.clientX, y: e.clientY, lay: lay.current, live: false };
    cursor("aim");
    charge.start();
  };

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const s = scene.current;
    if (!s) return;
    if (!d || e.buttons === 0 || !mine) {
      drag.current = null;
      cursor(mine ? (s.nearBall(norm(e).nx, norm(e).ny) ? "ball" : "aim") : "none");
      return;
    }
    if (d.kind === "ball") {
      const p = s.laneAt(norm(e).nx, norm(e).ny);
      if (p) moveLay(s.boardOf(p.x));
      return;
    }
    if (!d.live) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < THROW.lock) return;
      d.live = true;
      charge.cancel();
    }
    const t = s.targetFor(norm(e).nx, norm(e).ny);
    if (t !== null) aimTo(t);
  };

  const onUp = () => {
    drag.current = null;
    if (charge.active()) charge.release();
  };

  useEffect(() => {
    const off = () => {
      drag.current = null;
      charge.cancel();
    };
    window.addEventListener("blur", off);
    return () => window.removeEventListener("blur", off);
  });

  const skip = () => scene.current?.skip();

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const k = e.key;
    if (!mine) {
      if ((k === " " || k === "Enter") && phase !== "idle") {
        e.preventDefault();
        skip();
      }
      return;
    }
    const dir = left ? -1 : 1;
    if ((k === "ArrowLeft" || k === "ArrowRight") && !e.shiftKey) {
      e.preventDefault();
      moveLay(lay.current + (k === "ArrowLeft" ? 1 : -1) * dir);
    } else if (k === "a" || k === "A" || k === "d" || k === "D" || ((k === "ArrowLeft" || k === "ArrowRight") && e.shiftKey)) {
      e.preventDefault();
      const l = k === "a" || k === "A" || k === "ArrowLeft";
      aimTo(target.current + (l ? 1 : -1) * dir);
    } else if (k === "h" || k === "H") setHook((h) => (h + 1) % 3);
    else charge.keyDown(e);
  };

  const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    charge.keyUp(e);
  };

  const replay = () => {
    const s = scene.current;
    const last = view.last;
    if (!s || !last || s.phase.kind !== "idle") return;
    s.onImpact = () => flashToast(calloutFor(last, w, null));
    s.play(rollOf(last), () => {
      s.idle(mine, game.turn === "engram");
      s.refresh();
    });
  };

  const current = !game.outcome && game.turn ? { who: game.turn === "owner" ? ("owner" as const) : ("engram" as const), frame: view.frame - 1 } : null;
  const playingBy = phase !== "idle" ? (view.last?.by === "engram" ? "engram" : "owner") : null;
  const chip =
    phase === "approach" ? (
      <Chip tone="theirs" data="approach">{w.bowling(name, view.last?.frame ?? view.frame)}</Chip>
    ) : phase === "roll" || phase === "sweep" || phase === "release" ? (
      <Chip tone={playingBy === "engram" ? "theirs" : "mine"} data="rolling">{playingBy === "engram" ? w.bowling(name, view.last?.frame ?? view.frame) : w.rolling}</Chip>
    ) : mine ? (
      <Chip tone="mine" data="mine">{charging ? w.aiming : w.yourTurn(view.frame, view.ball)}</Chip>
    ) : game.turn === "engram" && !game.outcome ? (
      <Chip tone="theirs" data="waiting" pulse>{w.waiting(name)}</Chip>
    ) : null;
  const over = game.outcome && board === view && phase === "idle";
  const sumOwner = tally(board.owner.frames);
  const sumEngram = tally(board.engram.frames);

  return (
    <div data-skill="bowling" data-phase={phase}>
      <div
        className="relative mt-1 h-[420px] w-full touch-none overflow-hidden rounded-xl bg-black/30 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring data-[cursor=aim]:cursor-crosshair data-[cursor=ball]:cursor-grab data-[cursor=moving]:cursor-grabbing"
        ref={pad}
        tabIndex={0}
        role="application"
        aria-label={`${w.lane}. ${w.keys}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onLostPointerCapture={onUp}
        onKeyDown={onKey}
        onKeyUp={onKeyUp}
      >
        <canvas ref={canvas} className="block h-full w-full" />
        <HudFrame
          topLeft={chip}
          topRight={
            <Button variant="secondary" size="icon-sm" aria-label={w.replay} title={w.replay} onClick={replay} disabled={!view.last || phase !== "idle"} className="pointer-events-auto h-7 w-8 shrink-0 bg-black/60 ring-white/10 disabled:opacity-40">
              <RotateCcw className="size-3.5" />
            </Button>
          }
          center={
            <>
              {toast && <Callout text={toast.text} sub={toast.sub} tone={toast.tone} big={toast.big} />}
              {mine && hint.open && !charging && <HintCard kind="bowling" onDone={hint.done} />}
            </>
          }
          side={(mine || charging) && <PowerMeter kind="bowling" sweet={THROW.sweet} meter={meter} live={mine} />}
          bottomLeft={<PinDiagram standing={shown} w={w} />}
          bottomRight={
            <>
              {phase !== "idle" && phase !== "release" && <SkipButton onSkip={skip} label={w.skip} />}
              {mine && (
                <Button
              data-action="roll"
              size="lg"
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                charge.start();
              }}
              onPointerUp={() => charge.release()}
              onPointerCancel={() => charge.cancel()}
              onLostPointerCapture={() => charge.cancel()}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.repeat) charge.start();
              }}
              onKeyUp={(e) => {
                if (e.key === "Enter") charge.release();
              }}
              className={cn("pointer-events-auto h-10 shrink-0 gap-2 px-5 text-sm font-semibold shadow-lg", charging && "ring-2 ring-success/70")}
            >
              {charging ? w.letGo : w.roll}
              <Keys keys={[w.space]} />
            </Button>
              )}
            </>
          }
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          {w.hook}
          <Segmented<string> label={w.hook} value={String(hook)} options={w.hooks.map((l, i) => ({ value: String(i), label: l }))} onChange={(v) => setHook(Number(v))} />
          <Keys keys={["H"]} />
        </span>
        <span className="flex items-center gap-1.5">
          {w.hand}
          <Segmented<"right" | "left">
            label={w.hand}
            value={left ? "left" : "right"}
            options={[
              { value: "right", label: w.right },
              { value: "left", label: w.leftHand },
            ]}
            onChange={(v) => setLeft(v === "left")}
          />
        </span>
      </div>
      <Sheet owner={board.owner} engram={board.engram} name={name} w={w} current={current} fresh={fresh} />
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
