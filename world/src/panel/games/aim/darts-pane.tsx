import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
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
import { dartsRoutine, ease, hashOf, stepAt, type Routine } from "./routine";
import { AIM_BUDGET, DART_INPUT, DART_SCENE, DART_SWAY, RESULT_MS, ROUTINE, SWAY } from "./rules";
import { cueDart, preloadDarts } from "./sounds";
import { publishShown } from "./shown";
import { makeSway } from "./sway";
import { num, useAimWords, type AimWords } from "./words";

type Thrown = DartView & { by: "owner" | "engram"; visit: number; bust: boolean; index: number; last: boolean };

type Visit = { by: "owner" | "engram"; hits: DartView[]; bust: boolean; done: boolean };

export function historyOf(game: GameView, view: DartsView): { visits: Visit[]; darts: Thrown[] } {
  const visits: Visit[] = view.visits.map((v) => ({ by: v.by, hits: v.hits, bust: v.bust, done: true }));
  if (view.visit.length) visits.push({ by: game.turn ?? "owner", hits: view.visit, bust: false, done: false });
  const darts: Thrown[] = [];
  visits.forEach((v, vi) => v.hits.forEach((h, k) => darts.push({ ...h, by: v.by, visit: vi, bust: v.bust, index: darts.length, last: k === v.hits.length - 1 && v.done })));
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

function label(h: DartView, w: AimWords): string {
  if (h.ring === "bull") return "Bull";
  if (h.ring === "outer_bull") return "25";
  if (h.ring === "miss") return w.miss;
  return `${h.ring === "triple" ? "T" : h.ring === "double" ? "D" : "S"}${h.number}`;
}

type Play = { dart: Thrown; routine: Routine | null; t0: number; replay: boolean };

type Input = {
  phase: "idle" | "press" | "draw" | "keys";
  pressedAt: number;
  startY: number;
  lastX: number;
  lastY: number;
  samples: { t: number; x: number; y: number }[];
  aim: [number, number];
  pointer: "mouse" | "touch" | "pen" | null;
  pushAt: number;
};

const CHIP = "inline-flex items-center gap-1.5 rounded-lg bg-black/60 px-2 py-1 text-[11px] text-white ring-1 ring-white/10 backdrop-blur-sm";

const FRESH: Input = { phase: "idle", pressedAt: 0, startY: 0, lastX: 0, lastY: 0, samples: [], aim: [0, 103], pointer: null, pushAt: 0 };

export function DartsPane({ game, view, name }: { game: GameView; view: DartsView; name: string }) {
  const { w, lang } = useAimWords();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const { visits, darts } = useMemo(() => historyOf(game, view), [game, view]);
  const total = darts.length;
  const [shown, setShown] = useState(total);
  const shownRef = useRef(total);
  const queue = useRef<Play[]>([]);
  const playing = useRef<Play | null>(null);
  const input = useRef<Input>({ ...FRESH });
  const scene = useRef<DartsScene | null>(null);
  const hud = useRef<{ hold: HTMLElement | null; holdBar: HTMLElement | null; tempo: HTMLElement | null; live: HTMLElement | null; pop: HTMLElement | null }>({ hold: null, holdBar: null, tempo: null, live: null, pop: null });
  const [phase, setPhase] = useState<"idle" | "aim" | "engram" | "push" | "land">("idle");
  const [pop, setPop] = useState<{ text: string; sub: string; tone: Tone } | null>(null);
  const status = game.status;
  const live = status === "playing" || status === "ready";
  const mine = live && game.turn === "owner" && phase !== "engram" && phase !== "push" && !playing.current;
  const seed = game.game_id * 7919;
  const sway = useMemo(() => makeSway(seed + total, DART_SWAY.mm, DART_SWAY.cap, { settle: SWAY.settle, steady: SWAY.steady, grow: SWAY.grow }), [seed, total]);
  const look = useMemo(() => lookFor(character.get()), []);
  const { canvas, host } = useSkillHost({ name: "darts", budget: AIM_BUDGET.darts, shadows: false }, (h) => {
    scene.current = createDartsScene(h, look, { mine: h.tokens.mine, theirs: h.tokens.theirs });
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  });
  const frame = useRef<DartsFrame>({ view: "owner", hand: { from: "aim", to: "aim", k: 0 }, holding: true, reticle: null, stuck: [], flying: null, thrower: null });

  useEffect(() => {
    if (total < shownRef.current || !host) {
      shownRef.current = total;
      setShown(total);
      return;
    }
    for (let i = shownRef.current + queue.current.length + (playing.current && !playing.current.replay ? 1 : 0); i < total; i++) {
      const d = darts[i];
      const routine = d.by === "engram" ? dartsRoutine(hashOf(game.game_id, i), d.flight || 0.34) : null;
      queue.current.push({ dart: d, routine, t0: 0, replay: false });
    }
    host?.request();
    if (queue.current.length && !playing.current) startNext();
  }, [total, darts, host]);

  const stuckFor = (upto: number) => {
    const s = shownState(view, visits, upto);
    if (!s.current || (s.current.done && s.currentHits.length === s.current.hits.length && !playing.current)) return [];
    return s.currentHits.map((h) => ({ x: h.x, y: h.y, tone: (s.current!.by === "owner" ? "mine" : "theirs") as Tone }));
  };

  const startNext = () => {
    const next = queue.current.shift();
    if (!next || !host) return;
    playing.current = next;
    next.t0 = performance.now();
    setPhase(next.dart.by === "engram" ? "engram" : "aim");
    host.animate((_dt, now) => step(now));
  };

  const velocity = (from: [number, number, number], d: DartView): [number, number, number] => {
    const t = Math.max(0.12, d.flight || 0.34);
    const to = [d.x / 1000, DART_SCENE.bull + d.y / 1000, 0];
    return [(to[0] - from[0]) / t, (to[1] - from[1] + 4.905 * t * t) / t, (to[2] - from[2]) / t];
  };

  const finish = (p: Play) => {
    if (!p.replay) {
      shownRef.current = Math.max(shownRef.current, p.dart.index + 1);
      setShown(shownRef.current);
    }
    setPop({ text: label(p.dart, w), sub: p.dart.points ? String(p.dart.points) : "", tone: p.dart.by === "owner" ? "mine" : "theirs" });
    if (hud.current.live) hud.current.live.textContent = fillIn(w.liveDart, { who: p.dart.by === "owner" ? w.you : name, hit: label(p.dart, w), points: p.dart.points, left: "" });
  };

  const step = (now: number): boolean => {
    const p = playing.current;
    const s = scene.current;
    if (!s) return false;
    const f = frame.current;
    if (!p) {
      const inp = input.current;
      ownerFrame(now);
      s.draw(f);
      return inp.phase !== "idle" || mine;
    }
    const reduced = host?.reduced ?? false;
    const t = (now - p.t0) / 1000;
    const d = p.dart;
    const tone: Tone = d.by === "owner" ? "mine" : "theirs";
    f.stuck = p.replay ? stuckFor(d.index) : stuckFor(shownRef.current);
    if (d.by === "owner" || !p.routine) {
      const flight = Math.max(0.12, d.flight || 0.34);
      const beat = (reduced ? RESULT_MS.reduced : RESULT_MS.darts) / 1000;
      f.view = t < flight ? "owner" : "land";
      f.focus = [d.x, d.y];
      f.thrower = null;
      f.reticle = null;
      f.hand = { from: "pushed", to: "aim", k: Math.min(1, t / 0.4) };
      f.holding = false;
      if (t < flight && !reduced) {
        const from = s.release();
        f.flying = { x0: from, v: velocity(from, d), t, tone };
      } else {
        f.flying = null;
        if (!f.stuck.some((x) => x.x === d.x && x.y === d.y)) f.stuck = [...f.stuck, { x: d.x, y: d.y, tone }];
      }
      if (t >= flight && !p.replay && shownRef.current <= d.index) {
        cueDart(d);
        finish(p);
      }
      if (t >= flight + beat) return advance();
      s.draw(f);
      return true;
    }
    const r = p.routine;
    const at = stepAt(r, t);
    f.view = at.name === "beat" ? "land" : at.name === "aim" && t - r.steps[1].from < ROUTINE.pushIn ? "push" : "engram";
    if (reduced && f.view === "push") f.view = "engram";
    f.focus = [d.x, d.y];
    f.hand = null;
    const prev = darts[d.index - 1];
    const [ax, ay] = prev && prev.by === "engram" ? [prev.aim_x, prev.aim_y] : [0, 60];
    const aimK = at.name === "settle" ? 0 : at.name === "aim" ? ease(at.k) : 1;
    const over = at.name === "aim" ? Math.sin(at.k * Math.PI) * 6 : 0;
    const swayNow = sway(t, 1);
    f.reticle = at.name === "flight" || at.name === "beat" ? null : { x: ax + (d.aim_x - ax) * aimK + over + swayNow[0] * 0.5, y: ay + (d.aim_y - ay) * aimK + swayNow[1] * 0.5, tone: "theirs" };
    const back = at.name === "draw" ? ease(at.k) : at.name === "push" ? 1 - ease(at.k) : 0;
    const forward = at.name === "push" ? ease(at.k) : at.name === "flight" ? 1 - ease(at.k) * 0.5 : 0;
    f.thrower = { back, forward, holding: at.name !== "flight" && at.name !== "beat" };
    if (at.name === "flight" && !reduced) {
      const from = s.release();
      const ft = t - r.release;
      f.flying = { x0: from, v: velocity(from, d), t: ft, tone };
    } else f.flying = null;
    if (at.name === "beat") {
      if (!f.stuck.some((x) => x.x === d.x && x.y === d.y)) f.stuck = [...f.stuck, { x: d.x, y: d.y, tone }];
      if (!p.replay && shownRef.current <= d.index) {
        cueDart(d);
        finish(p);
      }
    }
    if (t >= r.total) return advance();
    s.draw(f);
    return true;
  };

  const advance = (): boolean => {
    const p = playing.current;
    playing.current = null;
    setPop(null);
    if (p && !p.replay) {
      shownRef.current = Math.max(shownRef.current, p.dart.index + 1);
      setShown(shownRef.current);
    }
    if (queue.current.length) {
      startNext();
      return false;
    }
    setPhase(game.turn === "owner" ? "aim" : "engram");
    input.current = { ...FRESH, aim: input.current.aim };
    host?.request();
    return mine;
  };

  const ownerFrame = (now: number) => {
    const f = frame.current;
    const inp = input.current;
    const yourTurn = live && game.turn === "owner";
    f.flying = null;
    f.stuck = stuckFor(shownRef.current);
    if (!yourTurn) {
      const last = darts[shownRef.current - 1];
      if (!live && last) {
        f.view = "land";
        f.focus = [last.x, last.y];
        f.hand = null;
        f.reticle = null;
        f.thrower = null;
        const v = visits[last.visit];
        f.stuck = v ? v.hits.map((h) => ({ x: h.x, y: h.y, tone: (v.by === "owner" ? "mine" : "theirs") as Tone })) : [];
        return;
      }
      f.view = "engram";
      f.hand = null;
      f.reticle = null;
      f.thrower = { back: 0, forward: 0, holding: true };
      return;
    }
    f.view = "owner";
    f.thrower = null;
    const hold = inp.phase === "idle" ? 0 : (now - inp.pressedAt) / 1000;
    const [sx, sy] = inp.phase === "idle" ? sway(now / 1000, SWAY.start) : sway(now / 1000, hold);
    f.reticle = { x: inp.aim[0] + sx, y: inp.aim[1] + sy, tone: "mine" };
    const cock = inp.phase === "draw" ? Math.min(1, Math.max(0, (inp.lastY - inp.startY) / (DART_INPUT.drawPx * 3))) : inp.phase === "keys" ? Math.min(1, hold / 0.35) : 0;
    f.hand = { from: "aim", to: "cocked", k: cock };
    f.holding = true;
    if (hud.current.holdBar) {
      const share = Math.min(1, hold / (SWAY.steady + SWAY.grow * 1.5));
      hud.current.holdBar.style.width = `${share * 100}%`;
      hud.current.holdBar.dataset.level = hold > SWAY.steady + SWAY.grow ? "high" : hold > SWAY.steady ? "mid" : "low";
    }
    if (hud.current.hold) hud.current.hold.textContent = `${num(hold, lang)} s`;
    if (hud.current.tempo && inp.phase === "keys") {
      const e = ((((now - inp.pressedAt) / 1000) % DART_INPUT.pulse) / DART_INPUT.pulse) * 100;
      hud.current.tempo.style.width = `${e}%`;
    }
  };

  const boardPoint = (cx: number, cy: number, el: HTMLCanvasElement): [number, number] | null => {
    if (!host) return null;
    const r = el.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, host.camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit)) return null;
    return [THREE.MathUtils.clamp(hit.x * 1000, -240, 240), THREE.MathUtils.clamp((hit.y - DART_SCENE.bull) * 1000, -240, 240)];
  };

  const loop = () => host?.animate((_dt, now) => step(now));

  const throwNow = (power: number, lateral: number) => {
    const inp = input.current;
    const hold = (performance.now() - inp.pressedAt) / 1000;
    const [sx, sy] = sway(performance.now() / 1000, hold);
    const x = inp.aim[0] + sx + lateral;
    const y = inp.aim[1] + sy;
    input.current = { ...FRESH, aim: inp.aim };
    frame.current.hand = { from: "cocked", to: "pushed", k: 1 };
    void store.shoot({ x: THREE.MathUtils.clamp(x, -240, 240), y: THREE.MathUtils.clamp(y, -240, 240), power: THREE.MathUtils.clamp(power, 0, 1) });
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!mine || busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const inp = input.current;
    const touch = e.pointerType !== "mouse";
    if (touch) {
      const p = boardPoint(e.clientX, e.clientY - DART_INPUT.touchLift, e.currentTarget);
      if (p) inp.aim = p;
    }
    input.current = { ...inp, phase: "press", pressedAt: performance.now(), startY: e.clientY, lastX: e.clientX, lastY: e.clientY, samples: [{ t: performance.now(), x: e.clientX, y: e.clientY }], pointer: e.pointerType as Input["pointer"] };
    loop();
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!mine) return;
    const inp = input.current;
    if (inp.phase === "idle") {
      if (e.pointerType === "mouse") {
        const p = boardPoint(e.clientX, e.clientY, e.currentTarget);
        if (p) inp.aim = p;
        host?.request();
        loop();
      }
      return;
    }
    const now = performance.now();
    inp.samples.push({ t: now, x: e.clientX, y: e.clientY });
    while (inp.samples.length > 2 && now - inp.samples[0].t > 400) inp.samples.shift();
    if (inp.phase === "press") {
      const recent = inp.samples.filter((s) => now - s.t < DART_INPUT.drawMs);
      if (e.clientY - inp.startY > DART_INPUT.drawPx && recent.length && e.clientY - recent[0].y > DART_INPUT.drawPx * 0.6) {
        inp.phase = "draw";
      } else {
        const r = e.currentTarget.getBoundingClientRect();
        const mmPerPx = 480 / r.height;
        inp.aim = [inp.aim[0] + (e.clientX - inp.lastX) * mmPerPx * DART_INPUT.gain, inp.aim[1] - (e.clientY - inp.lastY) * mmPerPx * DART_INPUT.gain];
      }
    }
    if (inp.phase === "draw") inp.startY = Math.min(inp.startY, inp.startY);
    inp.lastX = e.clientX;
    inp.lastY = e.clientY;
  };

  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const inp = input.current;
    if (inp.phase !== "draw" && inp.phase !== "press") return;
    const now = performance.now();
    const recent = inp.samples.filter((s) => now - s.t <= DART_INPUT.flickMs);
    const h = e.currentTarget.getBoundingClientRect().height || 1;
    if (inp.phase !== "draw" || recent.length < 2) {
      input.current = { ...FRESH, aim: inp.aim };
      host?.request();
      return;
    }
    const a = recent[0];
    const b = recent[recent.length - 1];
    const dt = Math.max(0.016, (b.t - a.t) / 1000);
    const up = (a.y - b.y) / h / dt;
    if (up < DART_INPUT.minSpeed) {
      input.current = { ...FRESH, aim: inp.aim };
      host?.request();
      return;
    }
    const tempo = up / DART_INPUT.tempo.ideal - 1;
    const side = (b.x - a.x) / Math.max(1, a.y - b.y);
    throwNow(0.5 + tempo * DART_INPUT.tempo.band * 0.38, side * DART_INPUT.lateral * 100);
  };

  const onKey = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (!mine) return;
    const inp = input.current;
    const step = e.shiftKey ? DART_INPUT.keyCoarse : DART_INPUT.keyStep;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      inp.aim = [inp.aim[0] + moves[e.key][0], inp.aim[1] + moves[e.key][1]];
      loop();
      return;
    }
    if (e.key === "Escape") {
      input.current = { ...FRESH, aim: inp.aim };
      host?.request();
      return;
    }
    if ((e.key === " " || e.key === "Enter") && e.type === "keydown" && !e.repeat && inp.phase === "idle" && !busy) {
      e.preventDefault();
      input.current = { ...inp, phase: "keys", pressedAt: performance.now() };
      loop();
    }
  };

  const onKeyUp = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const inp = input.current;
    if ((e.key === " " || e.key === "Enter") && inp.phase === "keys") {
      e.preventDefault();
      const held = (performance.now() - inp.pressedAt) / 1000;
      const err = (held % DART_INPUT.pulse) / DART_INPUT.pulse - 0.5;
      throwNow(0.5 + err * 0.2, 0);
    }
  };

  useEffect(() => preloadDarts(), []);

  useEffect(() => {
    if (!host) return;
    loop();
  }, [host, mine, status]);

  const replay = () => {
    const d = darts[darts.length - 1];
    if (!d || playing.current) return;
    const routine = d.by === "engram" ? dartsRoutine(hashOf(game.game_id, d.index), d.flight || 0.34) : null;
    queue.current.push({ dart: d, routine, t0: 0, replay: true });
    startNext();
  };

  const st = shownState(view, visits, shown);
  useEffect(() => {
    publishShown({ kind: "darts", values: [st.left.owner, st.left.engram] });
  }, [st.left.owner, st.left.engram]);
  useEffect(() => () => publishShown(null), []);
  const ownerAvg = view.averages[0] ?? 0;
  const engramAvg = view.averages[1] ?? 0;
  const yourTurn = live && game.turn === "owner";
  const settled = !!st.current?.done && st.currentHits.length === st.current.hits.length && !playing.current;
  const visitHits = st.current && !settled ? st.currentHits : [];
  const visitBy = settled ? (game.turn ?? "owner") : (st.current?.by ?? "owner");
  const route = yourTurn && st.current?.by !== "engram" ? checkout(st.left.owner, 3 - (st.current && !st.current.done && st.current.by === "owner" ? st.currentHits.length : 0)) : null;
  const over = status === "over";
  const winner = game.outcome?.winner ?? null;
  const lastVisit = visits.filter((v) => v.done).slice(-1)[0];
  return (
    <div data-skill="darts" data-playing={playing.current ? "yes" : "no"} className="space-y-3">
      <div className="relative overflow-hidden rounded-xl ring-1 ring-border">
        <canvas
          ref={canvas}
          tabIndex={0}
          aria-label={w.dartsCanvas}
          data-skill-canvas="darts"
          className="block h-[340px] w-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => (input.current = { ...FRESH, aim: input.current.aim })}
          onKeyDown={onKey}
          onKeyUp={onKeyUp}
        />
        {yourTurn && !playing.current && (
          <div className="pointer-events-none absolute top-2.5 left-2.5 grid gap-1.5">
            <span className={CHIP}>
              <span className="text-muted-foreground">{w.hold}</span>
              <span className="relative h-1.5 w-20 overflow-hidden rounded-full bg-white/15">
                <i ref={(el) => {
                  hud.current.holdBar = el;
                }} data-level="low" className="absolute inset-y-0 left-0 w-0 rounded-full bg-success data-[level=high]:bg-destructive data-[level=mid]:bg-warning" />
              </span>
              <b ref={(el) => {
                  hud.current.hold = el;
                }} className="tabular-nums">0 s</b>
            </span>
            <span className={CHIP}>
              <span className="text-muted-foreground">{w.tempo}</span>
              <span className="relative h-1.5 w-20 rounded-full bg-white/15">
                <span className="absolute inset-y-0 left-[40%] w-[20%] bg-success/40" />
                <span ref={(el) => {
                  hud.current.tempo = el;
                }} className="absolute inset-y-0 left-0" style={{ width: "50%" }}>
                  <span className="absolute -top-0.5 right-0 h-2.5 w-0.5 translate-x-1/2 rounded bg-white" />
                </span>
              </span>
            </span>
          </div>
        )}
        {pop && (
          <div className={cn("pointer-events-none absolute top-2.5 left-3.5 text-2xl font-extrabold tracking-tight drop-shadow", pop.tone === "mine" ? "text-dart-flight" : "text-dart-flight-them")} data-pop>
            {pop.text}
            {pop.sub && <small className="block text-[11px] font-semibold text-muted-foreground">{pop.sub}</small>}
          </div>
        )}
        <div className={cn("pointer-events-none absolute inset-x-2.5 bottom-2.5 flex justify-center", !live && "hidden")}>
          <span className={cn(CHIP, !yourTurn && "text-dart-flight-them")}>{yourTurn ? `${w.dartsHint}` : live ? `${name} ${playing.current ? w.throwing : w.aiming}` : ""}</span>
        </div>
        <p ref={(el) => {
                  hud.current.live = el;
                }} aria-live="polite" className="sr-only" />
      </div>
      {over && (
        <div className="rounded-xl bg-success/10 p-3 ring-1 ring-success/40" data-result>
          <p className="text-sm font-semibold text-foreground">{winner === "owner" ? w.wonYou : winner === "engram" ? fillIn(w.wonThem, { name }) : w.draw_}</p>
          {lastVisit && !lastVisit.bust && winner && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {fillIn(winner === "owner" ? w.checkedOut : w.checkedOutThem, { name, left: lastVisit.hits.reduce((s, h) => s + h.points, 0), darts: lastVisit.hits.map((h) => label(h, w)).join(" · "), avg: num(winner === "owner" ? ownerAvg : engramAvg, lang) })}
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5" data-visit>
        <span className="mr-1 text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">{w.visit}</span>
        {[0, 1, 2].map((i) => {
          const h = visitHits[i];
          return (
            <span key={i} data-slot={i} className={cn("min-w-16 rounded-lg px-2 py-1 text-center font-mono text-xs ring-1", h ? (visitBy === "owner" ? "bg-dart-flight/12 ring-dart-flight/45" : "bg-dart-flight-them/12 ring-dart-flight-them/45") : "bg-accent text-muted-foreground ring-border", h && i === visitHits.length - 1 && "outline-2 outline-offset-1 outline-warning/70")}>
              {h ? `${label(h, w)} · ${h.points}` : "–"}
            </span>
          );
        })}
        {st.current?.done && st.current.bust && !settled && <span className="text-xs font-semibold text-warning">{w.bust}</span>}
        {route !== null && !over && (
          <span data-checkout className="ml-auto text-[11px] text-muted-foreground">
            {w.checkout}: <b className="font-mono text-foreground">{route.join(" · ")}</b>
          </span>
        )}
      </div>
      <VisitTable view={view} name={name} w={w} shown={shown} avg={[`${num(ownerAvg, lang)} · ${view.darts[0]}`, `${num(engramAvg, lang)} · ${view.darts[1]}`]} />
      <div className="flex gap-2">
        {over && (
          <Button className="flex-1" data-action="new-game" onClick={() => { store.pick(game.kind); document.querySelector("[data-game-picker]")?.scrollIntoView({ behavior: host?.reduced ? "auto" : "smooth" }); }}>
            {w.newGame}
          </Button>
        )}
        <Button variant="secondary" className="flex-1" disabled={!darts.length || !!playing.current} onClick={replay} data-action="replay">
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
