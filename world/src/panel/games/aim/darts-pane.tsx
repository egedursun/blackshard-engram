import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { FastForward } from "lucide-react";
import type { DartView, DartsView, GameView } from "../../../protocol";
import { lookFor } from "../../../character/outfit";
import { character } from "../../../settings/character";
import { Button } from "../../../ui/button";
import { cn } from "../../../ui/utils";
import { useSkillHost } from "../skill3d/use-host";
import { useGame, useGameStore } from "../store";
import { fillIn } from "../words";
import { checkout } from "./checkout";
import { createDartsScene, type DartsFrame, type DartsScene, type Tone } from "./darts-scene";
import { FirstHint, Meter, useFirstHint } from "./hint";
import { dartsRoutine, ease, followRoutine, hashOf, stepAt, type Routine } from "./routine";
import { AIM_BUDGET, DART_INPUT, DART_SCENE, DART_SWAY, RESULT_MS, ROUTINE } from "./rules";
import { cueDart, preloadDarts } from "./sounds";
import { publishPlaying } from "../skill3d/playing";
import { amplitude, makeSway } from "./sway";
import { ImpactLayer, projectTo, useImpacts, type Impact } from "../skill3d/impact";
import { num, useAimWords, type AimWords } from "./words";

type Thrown = DartView & { by: "owner" | "engram"; visit: number; bust: boolean; index: number; last: boolean; slot: number };

type Visit = { by: "owner" | "engram"; hits: DartView[]; bust: boolean; done: boolean };

export function historyOf(game: GameView, view: DartsView): { visits: Visit[]; darts: Thrown[] } {
  const visits: Visit[] = view.visits.map((v) => ({ by: v.by, hits: v.hits, bust: v.bust, done: true }));
  if (view.visit.length) visits.push({ by: game.turn ?? "owner", hits: view.visit, bust: false, done: false });
  const darts: Thrown[] = [];
  visits.forEach((v, vi) => v.hits.forEach((h, k) => darts.push({ ...h, by: v.by, visit: vi, bust: v.bust, index: darts.length, last: k === v.hits.length - 1 && v.done, slot: k })));
  return { visits, darts };
}

export function shownState(view: DartsView, visits: Visit[], shown: number): { left: { owner: number; engram: number }; current: Visit | null; currentHits: DartView[] } {
  const left = { owner: view.start, engram: view.start };
  let count = 0;
  let current: Visit | null = null;
  let currentHits: DartView[] = [];
  for (const v of visits) {
    const take = Math.max(0, Math.min(v.hits.length, shown - count));
    count += v.hits.length;
    if (take === 0) break;
    const hits = v.hits.slice(0, take);
    const all = take === v.hits.length;
    if (all && v.done) {
      if (!v.bust) left[v.by] -= hits.reduce((s, h) => s + h.points, 0);
    } else left[v.by] = Math.max(0, left[v.by] - hits.reduce((s, h) => s + h.points, 0));
    current = v;
    currentHits = hits;
  }
  return { left, current, currentHits };
}

export function label(h: DartView, w: AimWords): string {
  if (h.ring === "bull") return "Bull";
  if (h.ring === "outer_bull") return "25";
  if (h.ring === "miss") return w.miss;
  return `${h.ring === "triple" ? "T" : h.ring === "double" ? "D" : "S"}${h.number}`;
}

export function meterAt(held: number): number {
  const u = (held / DART_INPUT.cycle) % 2;
  return u <= 1 ? u : 2 - u;
}

export function flightOf(power: number): number {
  const speed = DART_INPUT.speed[0] + (DART_INPUT.speed[1] - DART_INPUT.speed[0]) * power;
  return (DART_INPUT.flight * DART_INPUT.natural) / speed;
}

type Play = { dart: Thrown; routine: Routine | null; t0: number; replay: boolean; first: boolean; preset: number | null };

type Input = { phase: "idle" | "charge" | "sent"; px: number; py: number; moved: boolean; aim: [number, number]; pressedAt: number; sentAt: number; sentTo: [number, number]; sentPower: number };

const CHIP = "inline-flex items-center gap-1.5 bg-black/65 px-2 py-1 text-[11px] text-white ring-1 ring-white/15";

const LAUNCH: [number, number, number] = [DART_SCENE.eye[0] + DART_SCENE.hand.pos[0], DART_SCENE.eye[1] + DART_SCENE.hand.pos[1], DART_SCENE.eye[2] + DART_SCENE.hand.pos[2]];

const FRESH: Input = { phase: "idle", px: 0, py: 0, moved: false, aim: [0, 103], pressedAt: 0, sentAt: 0, sentTo: [0, 0], sentPower: 0.5 };

function aimVelocity(out: [number, number, number], to: [number, number], flight: number): [number, number, number] {
  const t = Math.max(0.12, flight);
  out[0] = (to[0] / 1000 - LAUNCH[0]) / t;
  out[1] = (DART_SCENE.bull + to[1] / 1000 - LAUNCH[1] + 4.905 * t * t) / t;
  out[2] = (0 - LAUNCH[2]) / t;
  return out;
}

export function DartsPane({ game, view, name }: { game: GameView; view: DartsView; name: string }) {
  const { w, lang } = useAimWords();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const { visits, darts } = useMemo(() => historyOf(game, view), [game, view]);
  const total = darts.length;
  const [shown, setShown] = useState(total);
  const [marks, setMarks] = useState<Impact[]>([]);
  const [timing, setTiming] = useState<{ text: string; good: boolean; key: number } | null>(null);
  const [bust, setBust] = useState(false);
  const [watching, setWatching] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [charging, setCharging] = useState(false);
  const hint = useFirstHint("darts");
  const shownRef = useRef(total);
  const queue = useRef<Play[]>([]);
  const playing = useRef<Play | null>(null);
  const input = useRef<Input>({ ...FRESH, aim: [...FRESH.aim] });
  const scene = useRef<DartsScene | null>(null);
  const meterFill = useRef<HTMLElement | null>(null);
  const meterZone = useRef<HTMLElement | null>(null);
  const liveText = useRef<HTMLParagraphElement | null>(null);
  const status = game.status;
  const live = status === "playing" || status === "ready";
  const yourTurn = live && game.turn === "owner";
  const seed = game.game_id * 7919;
  const sway = useMemo(() => makeSway(seed + total, DART_SWAY.mm, DART_SWAY.cap, DART_SWAY), [seed, total]);
  const look = useMemo(() => lookFor(character.get()), []);
  const ray = useMemo(() => ({ caster: new THREE.Raycaster(), ndc: new THREE.Vector2(), plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit: new THREE.Vector3() }), []);
  const vel = useRef<[number, number, number]>([0, 0, 0]);
  const stuck = useRef<DartsFrame["stuck"]>([]);
  const canvasEl = useRef<HTMLCanvasElement | null>(null);
  const timers = useRef<number[]>([]);
  const { canvas, host } = useSkillHost({ name: "darts", budget: AIM_BUDGET.darts, shadows: false }, (h) => {
    scene.current = createDartsScene(h, look, { mine: h.tokens.mine, theirs: h.tokens.theirs });
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  });
  const frame = useRef<DartsFrame>({ view: "owner", hand: { from: "aim", to: "aim", k: 0 }, holding: true, reticle: null, stuck: [], flying: null, thrower: null });
  const flying = useRef({ x0: LAUNCH, v: vel.current, t: 0, tone: "mine" as Tone });
  const stepRef = useRef<(now: number) => boolean>(() => false);
  const impacts = useImpacts();
  const spot = useMemo(() => ({ at: new THREE.Vector3(), px: [0, 0] as [number, number] }), []);
  const paint = (s: DartsScene, f: DartsFrame) => {
    s.draw(f);
    const el = canvasEl.current;
    if (!el || !host) return;
    const list = f.view === "owner" || f.view === "land" ? stuck.current : [];
    for (let i = 0; i < impacts.slots.current.length; i++) {
      const m = list[i];
      impacts.place(i, m && projectTo(host.camera, spot.at.set(m.x / 1000, DART_SCENE.bull + m.y / 1000, 0), el.clientWidth, el.clientHeight, spot.px) ? spot.px : null);
    }
  };
  const tick = useMemo(() => (_dt: number, now: number) => stepRef.current(now), []);
  const wake = () => host?.animate(tick);

  const later = (ms: number, f: () => void) => {
    timers.current.push(window.setTimeout(f, ms));
  };

  const restick = (upto: number, fresh = -1) => {
    const s = shownState(view, visits, upto);
    const tone: Tone = s.current?.by === "owner" ? "mine" : "theirs";
    const hits = s.current ? s.currentHits : [];
    stuck.current = hits.map((h) => ({ x: h.x, y: h.y, tone }));
    const first = upto - hits.length;
    setMarks(hits.map((h, i) => ({ key: `${first + i}`, label: label(h, w), points: String(h.points), tone, fresh: first + i === fresh, miss: h.ring === "miss" })));
  };

  const reveal = (d: Thrown, instant: boolean) => {
    if (shownRef.current > d.index) return;
    shownRef.current = d.index + 1;
    setShown(shownRef.current);
    restick(shownRef.current, instant ? -1 : d.index);
    if (instant) return;
    cueDart(d);
    later(RESULT_MS.impact, () => setMarks((list) => (list.some((m) => m.fresh && m.key === `${d.index}`) ? list.map((m) => (m.fresh ? { ...m, fresh: false } : m)) : list)));
    if (d.last && d.bust) {
      setBust(true);
      later(RESULT_MS.card, () => setBust(false));
    }
    if (liveText.current) liveText.current.textContent = fillIn(w.liveDart, { who: d.by === "owner" ? w.you : name, hit: label(d, w), points: d.points, left: "" });
  };

  const startNext = (now: number) => {
    const next = queue.current.shift();
    if (!next) return;
    next.t0 = next.preset ?? now;
    if (next.routine && host?.reduced) next.t0 = now - next.routine.release * 1000 - Math.max(0.12, next.dart.flight || DART_INPUT.flight) * 1000;
    playing.current = next;
    if (next.dart.by === "owner") input.current.phase = "idle";
    setWatching(next.dart.by === "engram");
    setActive(next.replay ? null : next.dart.visit);
  };

  const skip = () => {
    const all = [...(playing.current && !playing.current.replay ? [playing.current] : []), ...queue.current];
    playing.current = null;
    queue.current = [];
    for (const p of all) reveal(p.dart, true);
    setWatching(false);
    setActive(null);
    wake();
  };

  useEffect(() => {
    if (total < shownRef.current) {
      shownRef.current = total;
      queue.current = [];
      playing.current = null;
      setShown(total);
      restick(total);
      setWatching(false);
      setActive(null);
      wake();
      return;
    }
    const have = shownRef.current + queue.current.length + (playing.current && !playing.current.replay ? 1 : 0);
    for (let i = have; i < total; i++) {
      const d = darts[i];
      const first = d.slot === 0;
      const flight = d.flight || DART_INPUT.flight;
      const routine = d.by === "engram" ? (first ? dartsRoutine(hashOf(game.game_id, i), flight) : followRoutine(hashOf(game.game_id, i), flight)) : null;
      const preset = d.by === "owner" && input.current.phase === "sent" ? input.current.sentAt : null;
      if (preset !== null) input.current.phase = "idle";
      queue.current.push({ dart: d, routine, t0: 0, replay: false, first, preset });
    }
    while (queue.current.length > ROUTINE.behind) {
      const q = queue.current.shift();
      if (q) reveal(q.dart, true);
    }
    restick(shownRef.current);
    wake();
  }, [total, host]);

  useEffect(() => {
    restick(shownRef.current);
    wake();
  }, [status, game.turn, host]);

  useEffect(() => {
    wake();
  }, [marks]);

  useEffect(() => {
    preloadDarts();
    const t = timers.current;
    return () => {
      for (const id of t) window.clearTimeout(id);
      publishPlaying(null);
    };
  }, []);

  const pointAim = (inp: Input) => {
    const el = canvasEl.current;
    if (!el || !host || !inp.moved) return;
    inp.moved = false;
    const r = el.getBoundingClientRect();
    ray.ndc.set(((inp.px - r.left) / Math.max(1, r.width)) * 2 - 1, -((inp.py - r.top) / Math.max(1, r.height)) * 2 + 1);
    ray.caster.setFromCamera(ray.ndc, host.camera);
    if (!ray.caster.ray.intersectPlane(ray.plane, ray.hit)) return;
    inp.aim[0] = THREE.MathUtils.clamp(ray.hit.x * 1000, -240, 240);
    inp.aim[1] = THREE.MathUtils.clamp((ray.hit.y - DART_SCENE.bull) * 1000, -240, 240);
  };

  stepRef.current = (now: number): boolean => {
    const s = scene.current;
    if (!s) return false;
    const f = frame.current;
    const inp = input.current;
    const p = playing.current;
    f.stuck = stuck.current;
    f.flying = null;
    if (!p) {
      if (queue.current.length) {
        startNext(now);
        return stepRef.current(now);
      }
      f.thrower = null;
      if (inp.phase === "sent") {
        const t = (now - inp.sentAt) / 1000;
        const flight = flightOf(inp.sentPower);
        f.view = "owner";
        f.reticle = null;
        f.hand = { from: "cocked", to: "pushed", k: Math.min(1, t / 0.12) };
        f.holding = false;
        if (t < flight && !host?.reduced) {
          flying.current.t = t;
          flying.current.tone = "mine";
          aimVelocity(vel.current, inp.sentTo, flight);
          f.flying = flying.current;
        }
        if (now - inp.sentAt > DART_INPUT.wait) inp.phase = "idle";
        paint(s, f);
        return true;
      }
      if (yourTurn) {
        pointAim(inp);
        const held = inp.phase === "charge" ? (now - inp.pressedAt) / 1000 : DART_SWAY.steady;
        const [sx, sy] = sway(now / 1000, held);
        const amp = amplitude(held, DART_SWAY);
        f.view = "owner";
        f.reticle = { x: inp.aim[0] + sx, y: inp.aim[1] + sy, tone: "mine", scale: Math.min(2.2, 0.7 + 0.3 * amp) };
        const v = inp.phase === "charge" ? meterAt(held) : 0;
        f.hand = { from: "aim", to: "cocked", k: inp.phase === "charge" ? Math.min(1, held / 0.25) : 0 };
        f.holding = true;
        if (meterFill.current) meterFill.current.style.width = `${(v * 100).toFixed(1)}%`;
        if (meterZone.current) {
          const zone = inp.phase !== "charge" ? "low" : v >= DART_INPUT.sweet[0] && v <= DART_INPUT.sweet[1] ? "sweet" : v > DART_INPUT.sweet[1] ? "high" : "low";
          if (meterZone.current.dataset.zone !== zone) meterZone.current.dataset.zone = zone;
        }
        paint(s, f);
        return true;
      }
      f.reticle = null;
      f.hand = null;
      if (live && game.turn === "engram") {
        f.view = "engram";
        f.thrower = { back: 0, forward: 0, holding: true };
      } else f.view = "owner";
      paint(s, f);
      return false;
    }
    const reduced = host?.reduced ?? false;
    const t = (now - p.t0) / 1000;
    const d = p.dart;
    const tone: Tone = d.by === "owner" ? "mine" : "theirs";
    const flight = Math.max(0.12, d.flight || DART_INPUT.flight);
    const beat = (reduced ? RESULT_MS.reduced : RESULT_MS.darts) / 1000;
    let landAt = flight;
    if (!p.routine) {
      f.view = "owner";
      f.thrower = null;
      f.reticle = null;
      f.hand = { from: "pushed", to: "aim", k: Math.min(1, t / 0.4) };
      f.holding = false;
    } else {
      const r = p.routine;
      const at = stepAt(r, t);
      landAt = r.release + flight;
      const prev = darts[d.index - 1];
      const [ax, ay] = prev && prev.by === "engram" && prev.visit === d.visit ? [prev.aim_x, prev.aim_y] : [0, 60];
      if (p.first && t < r.release) {
        f.view = at.name === "push" && !reduced ? "push" : "engram";
        const back = at.name === "draw" ? ease(at.k) : at.name === "push" ? 1 - ease(at.k) : 0;
        const forward = at.name === "push" ? ease(at.k) : 0;
        f.thrower = { back, forward, holding: true };
        f.reticle = null;
      } else {
        f.view = "owner";
        f.thrower = null;
        const aimK = at.name === "aim" ? ease(at.k) : at.name === "settle" ? 0 : 1;
        const [sx, sy] = sway(t, 1);
        f.reticle = t < r.release ? { x: ax + (d.aim_x - ax) * aimK + sx * 0.5, y: ay + (d.aim_y - ay) * aimK + sy * 0.5, tone: "theirs", scale: 0.8 } : null;
      }
      f.hand = null;
      f.holding = false;
    }
    const ft = p.routine ? t - p.routine.release : t;
    if (ft >= 0 && ft < flight && !reduced) {
      flying.current.t = ft;
      flying.current.tone = tone;
      aimVelocity(vel.current, [d.x, d.y], flight);
      f.flying = flying.current;
    }
    if (t >= landAt && !p.replay) reveal(d, false);
    if (t >= landAt && p.replay && !stuck.current.some((x) => x.x === d.x && x.y === d.y)) f.stuck = [...stuck.current, { x: d.x, y: d.y, tone }];
    if (t >= landAt + beat) {
      playing.current = null;
      if (queue.current.length) startNext(now);
      else {
        setWatching(false);
        setActive(null);
        restick(shownRef.current);
      }
      return stepRef.current(now);
    }
    paint(s, f);
    return true;
  };

  const canThrow = () => yourTurn && !playing.current && !queue.current.length && input.current.phase === "idle" && !busy;

  const startCharge = () => {
    const inp = input.current;
    inp.phase = "charge";
    inp.pressedAt = performance.now();
    setCharging(true);
    wake();
  };

  const release = () => {
    const inp = input.current;
    if (inp.phase !== "charge") return;
    const now = performance.now();
    const held = (now - inp.pressedAt) / 1000;
    const power = meterAt(held);
    const [sx, sy] = sway(now / 1000, held);
    const shook = held > DART_SWAY.steady + DART_INPUT.shaky;
    const early = power < DART_INPUT.sweet[0];
    const late = power > DART_INPUT.sweet[1];
    setTiming({ text: shook ? w.timingShaky : early ? w.timingEarly : late ? w.timingLate : w.timingSweet, good: !shook && !early && !late, key: now });
    later(RESULT_MS.timing, () => setTiming((t) => (t && t.key === now ? null : t)));
    const x = THREE.MathUtils.clamp(inp.aim[0] + sx, -240, 240);
    const y = THREE.MathUtils.clamp(inp.aim[1] + sy, -240, 240);
    inp.phase = "sent";
    inp.sentAt = now;
    inp.sentTo = [x, y];
    inp.sentPower = power;
    setCharging(false);
    if (hint.open) hint.done();
    wake();
    void store.shoot({ x, y, power }).then((ok) => {
      if (!ok && input.current.phase === "sent") input.current.phase = "idle";
    });
  };

  const cancel = () => {
    const inp = input.current;
    if (inp.phase === "charge") inp.phase = "idle";
    setCharging(false);
    wake();
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const inp = input.current;
    inp.px = e.clientX;
    inp.py = e.clientY;
    inp.moved = true;
    if (yourTurn) wake();
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) {
      cancel();
      return;
    }
    if (!canThrow()) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const inp = input.current;
    inp.px = e.clientX;
    inp.py = e.clientY;
    inp.moved = true;
    startCharge();
  };

  const onUp = () => release();

  const onKey = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === "Enter" && watching) {
      e.preventDefault();
      skip();
      return;
    }
    if (!yourTurn) return;
    const inp = input.current;
    const step = e.shiftKey ? DART_INPUT.keyStep : DART_INPUT.keyCoarse;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      inp.aim[0] = THREE.MathUtils.clamp(inp.aim[0] + moves[e.key][0], -240, 240);
      inp.aim[1] = THREE.MathUtils.clamp(inp.aim[1] + moves[e.key][1], -240, 240);
      inp.moved = false;
      wake();
      return;
    }
    if (e.key === "Escape") {
      cancel();
      return;
    }
    if (e.key === " " && !e.repeat && canThrow()) {
      e.preventDefault();
      startCharge();
    }
  };

  const onKeyUp = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === " ") {
      e.preventDefault();
      release();
    }
  };

  const replay = () => {
    const d = darts[darts.length - 1];
    if (!d || playing.current || queue.current.length) return;
    const routine = d.by === "engram" ? followRoutine(hashOf(game.game_id, d.index), d.flight || DART_INPUT.flight) : null;
    queue.current.push({ dart: d, routine, t0: 0, replay: true, first: false, preset: null });
    wake();
  };

  const st = shownState(view, visits, shown);
  const playingBy = active !== null ? (visits[active]?.by ?? null) : null;
  useEffect(() => {
    publishPlaying(playingBy ? { kind: "darts", by: playingBy, totals: [st.left.owner, st.left.engram] } : null);
  }, [playingBy, st.left.owner, st.left.engram]);
  const ownerAvg = view.averages[0] ?? 0;
  const engramAvg = view.averages[1] ?? 0;
  const activeVisit = active !== null ? visits[active] : null;
  const shownBefore = active !== null ? darts.filter((d) => d.visit < active).length : 0;
  const visitHits = activeVisit ? activeVisit.hits.slice(0, Math.max(0, shown - shownBefore)) : st.currentHits;
  const visitBy: "owner" | "engram" = activeVisit ? activeVisit.by : (st.current?.by ?? game.turn ?? "owner");
  const thrower: "owner" | "engram" = activeVisit ? activeVisit.by : live ? (game.turn ?? "owner") : visitBy;
  const ownRoute = yourTurn && !watching && st.current?.by !== "engram" ? checkout(st.left.owner, 3 - (st.current && !st.current.done && st.current.by === "owner" ? st.currentHits.length : 0)) : null;
  const theirRoute = live && thrower === "engram" ? checkout(st.left.engram, 3 - (st.current && !st.current.done && st.current.by === "engram" ? st.currentHits.length : 0)) : null;
  const route = ownRoute ?? theirRoute;
  const over = status === "over";
  const winner = game.outcome?.winner ?? null;
  const lastVisit = visits.filter((v) => v.done).slice(-1)[0];
  const aiming = yourTurn && !watching;
  return (
    <div data-skill="darts" data-playing={watching ? "yes" : "no"} className="space-y-3">
      <div className="relative overflow-hidden rounded-xl ring-1 ring-border">
        <canvas
          ref={(el) => {
            canvasEl.current = el;
            canvas(el);
          }}
          tabIndex={0}
          aria-label={w.dartsCanvas}
          data-skill-canvas="darts"
          className={cn("block h-[360px] w-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring", aiming && "cursor-none")}
          onPointerMove={onMove}
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerCancel={cancel}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={onKey}
          onKeyUp={onKeyUp}
        />
        <div data-darts-score className="pointer-events-none absolute top-2.5 left-2.5">
          <span className={cn(CHIP, "gap-2 px-2.5 py-1.5")}>
            <span className={cn("size-2.5 shrink-0", thrower === "owner" ? "bg-dart-flight" : "bg-dart-flight-them")} />
            <span className="text-white/80">{thrower === "owner" ? w.you : name}</span>
            <span className="text-white/60">{w.left}</span>
            <b className="text-xl leading-none font-bold tabular-nums">{thrower === "owner" ? st.left.owner : st.left.engram}</b>
          </span>
        </div>
        {route && route.length > 0 && (
          <div className="pointer-events-none absolute top-2.5 right-2.5" data-checkout={route === theirRoute ? "engram" : "owner"}>
            <span className={cn(CHIP, "px-2.5 py-1.5 text-xs ring-2", route === theirRoute ? "ring-dart-flight-them/70" : "animate-think ring-dart-flight/70")}>
              <span className="text-white/75">{route === theirRoute ? fillIn(w.onFinish, { name }) : w.checkout}</span>
              <b className={cn("font-mono text-sm", route === theirRoute ? "text-dart-flight-them" : "text-dart-flight")}>{route.join(" · ")}</b>
            </span>
          </div>
        )}
        {timing && (
          <div key={timing.key} data-timing={timing.good ? "good" : "off"} className="pointer-events-none absolute bottom-[5.5rem] left-3">
            <span className={cn(CHIP, "animate-land-in px-2.5 py-1 text-xs font-semibold motion-reduce:animate-none", timing.good ? "text-success ring-success/60" : "text-warning ring-warning/60")}>{timing.text}</span>
          </div>
        )}
        <ImpactLayer marks={marks} slots={impacts.slots} />
        {bust && (
          <div data-bust className="pointer-events-none absolute inset-x-10 top-1/3 bg-black/75 px-4 py-2.5 text-center ring-1 ring-warning/60">
            <p className="text-xl font-extrabold text-warning">{w.bustTitle}</p>
            <p className="text-xs text-white/80">{w.bustSub}</p>
          </div>
        )}
        {aiming && <Meter className="left-3 right-[42%]" label={w.power} sweet={DART_INPUT.sweet} fill={(el) => {
              meterFill.current = el;
            }} zone={(el) => {
              meterZone.current = el;
            }} />}
        <div data-visit className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-1.5">
          {[0, 1, 2].map((i) => {
            const h = visitHits[i];
            return (
              <span key={i} data-slot={i} className={cn("min-w-[4.5rem] px-2 py-1 text-center font-mono text-sm font-semibold ring-1", h ? (visitBy === "owner" ? "bg-black/70 text-dart-flight ring-dart-flight/60" : "bg-black/70 text-dart-flight-them ring-dart-flight-them/60") : "bg-black/45 text-white/50 ring-white/15", h && i === visitHits.length - 1 && "outline-2 outline-offset-1 outline-warning/70")}>
                {h ? `${label(h, w)} · ${h.points}` : "–"}
              </span>
            );
          })}
          {visitHits.length > 0 && (
            <span data-visit-total className={cn("px-2 py-1 text-sm font-bold tabular-nums", visitBy === "owner" ? "text-dart-flight" : "text-dart-flight-them")}>
              {fillIn(w.visitTotal, { n: visitHits.reduce((a, h) => a + h.points, 0) })}
            </span>
          )}
        </div>
        {!yourTurn && live && game.thinking && !watching && (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 flex justify-center">
            <span className={cn(CHIP, "text-dart-flight-them")}>{fillIn(w.thinking, { name })}</span>
          </div>
        )}
        {watching && (
          <Button size="sm" variant="secondary" className="absolute right-2.5 bottom-12" onClick={skip} aria-label={fillIn(w.skipLabel, { name })} data-action="skip">
            <FastForward aria-hidden="true" />
            {w.skip}
          </Button>
        )}
        {aiming && !charging && hint.open && (
          <FirstHint
            w={w}
            onDone={hint.done}
            rows={[
              { title: w.hintAim, how: w.hintAimHow, key: "← →", icon: "move" },
              { title: w.hintCharge, how: w.hintChargeHow, key: "Space", icon: "hold" },
              { title: w.hintThrow, how: w.hintThrowHow, key: "Space", icon: "release" },
            ]}
          />
        )}
        <p ref={liveText} aria-live="polite" className="sr-only" />
      </div>
      {over && lastVisit && !lastVisit.bust && winner && (
        <p data-result-detail className="text-xs text-muted-foreground">
          {fillIn(winner === "owner" ? w.checkedOut : w.checkedOutThem, { name, left: lastVisit.hits.reduce((s, h) => s + h.points, 0), darts: lastVisit.hits.filter((h) => h.ring !== "miss").map((h) => label(h, w)).join(" · "), avg: num(winner === "owner" ? ownerAvg : engramAvg, lang) })}
        </p>
      )}
      <VisitTable view={view} name={name} w={w} shown={shown} avg={[`${num(ownerAvg, lang)} · ${view.darts[0]}`, `${num(engramAvg, lang)} · ${view.darts[1]}`]} />
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" disabled={!darts.length || watching} onClick={replay} data-action="replay">
          ↺ {w.replay}
        </Button>
      </div>
    </div>
  );
}

function VisitTable({ view, name, w, shown, avg }: { view: DartsView; name: string; w: AimWords; shown: number; avg: [string, string] }) {
  const rows: { owner: { s: string; l: number; bust: boolean } | null; engram: { s: string; l: number; bust: boolean } | null }[] = [];
  let count = 0;
  const idx = { owner: 0, engram: 0 };
  for (const v of view.visits) {
    count += v.hits.length;
    if (count > shown) break;
    const i = idx[v.by]++;
    rows[i] = rows[i] ?? { owner: null, engram: null };
    rows[i][v.by] = { s: v.bust ? "0" : String(v.scored), l: v.left, bust: v.bust };
  }
  const cols = Math.max(6, rows.length + 1);
  const shownCols = Array.from({ length: Math.min(cols, 8) }, (_, i) => Math.max(0, cols - Math.min(cols, 8)) + i);
  return (
    <table data-visits className="w-full border-collapse text-[11px] tabular-nums">
      <caption className="sr-only">{w.visits}</caption>
      <thead>
        <tr>
          <th />
          {shownCols.map((c) => (
            <th key={c} scope="col" className="pb-1 text-center text-[10px] font-normal text-muted-foreground">
              {c + 1}
            </th>
          ))}
          <th scope="col" className="pb-1 pl-2 text-right text-[10px] font-normal text-muted-foreground">
            {w.avg} · {w.darts}
          </th>
        </tr>
      </thead>
      <tbody>
        {(["owner", "engram"] as const).map((who) => (
          <tr key={who}>
            <th scope="row" className={cn("max-w-20 truncate pr-2 text-left text-[11.5px] font-semibold", who === "owner" ? "text-dart-flight" : "text-dart-flight-them")}>
              {who === "owner" ? w.you : name}
            </th>
            {shownCols.map((c) => {
              const v = rows[c]?.[who];
              return (
                <td key={c} className="border border-border/80 px-1 py-0.5 text-center font-mono">
                  {v ? v.s : " "}
                  <small className={cn("block text-[9.5px]", v?.bust ? "text-warning" : "text-muted-foreground")}>{v ? (v.bust ? w.bust : v.l) : " "}</small>
                </td>
              );
            })}
            <td className="pl-2 text-right text-[10.5px] whitespace-nowrap text-muted-foreground">{avg[who === "owner" ? 0 : 1]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
