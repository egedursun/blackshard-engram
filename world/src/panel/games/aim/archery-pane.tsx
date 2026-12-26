import { useEffect, useMemo, useRef, useState } from "react";
import type { ArcheryView, ArrowView, GameView } from "../../../protocol";
import { lookFor } from "../../../character/outfit";
import { character } from "../../../settings/character";
import { usePresence } from "../../status";
import { Button } from "../../../ui/button";
import { cn } from "../../../ui/utils";
import { useSkillHost } from "../skill3d/use-host";
import { useGame, useGameStore } from "../store";
import { fillIn } from "../words";
import { createArcheryScene, type ArcheryScene, type BowFrame, type Season, type Tone } from "./archery-scene";
import { bowRoutine, ease, hashOf, stepAt, type Routine } from "./routine";
import { AIM_BUDGET, BOW_INPUT, BOW_SWAY, RESULT_MS, WIND_STEP } from "./rules";
import { publishShown } from "./shown";
import { ambience, cue, preloadArchery } from "./sounds";
import { makeSway } from "./sway";
import { windAt } from "./wind";
import { num, useAimWords, type AimWords } from "./words";

export type Shot = ArrowView & { by: "owner" | "engram"; set: number; off: boolean; index: number };

export function shotsOf(view: ArcheryView): Shot[] {
  const out: Omit<Shot, "index">[] = [];
  view.sets.forEach((s, si) => {
    for (const a of s.owner) out.push({ ...a, by: "owner", set: si, off: false });
    for (const a of s.engram) out.push({ ...a, by: "engram", set: si, off: false });
  });
  if (view.shoot_off) {
    for (const a of view.shoot_off.owner) out.push({ ...a, by: "owner", set: view.sets.length, off: true });
    for (const a of view.shoot_off.engram) out.push({ ...a, by: "engram", set: view.sets.length, off: true });
  }
  return out
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.at - b.s.at || a.i - b.i)
    .map(({ s }, index) => ({ ...s, index }));
}

export type Card = { sets: { owner: ArrowView[]; engram: ArrowView[]; totals: [number, number]; points: [number, number] | null }[]; points: [number, number]; totals: [number, number]; off: { owner: ArrowView[]; engram: ArrowView[] } | null };

export function cardOf(view: ArcheryView, shots: Shot[], shown: number): Card {
  const seen = shots.slice(0, shown);
  const card: Card = { sets: [], points: [0, 0], totals: [0, 0], off: null };
  view.sets.forEach((s, si) => {
    const owner = seen.filter((x) => !x.off && x.set === si && x.by === "owner");
    const engram = seen.filter((x) => !x.off && x.set === si && x.by === "engram");
    const totals: [number, number] = [owner.reduce((a, b) => a + b.points, 0), engram.reduce((a, b) => a + b.points, 0)];
    const done = owner.length >= view.arrows && engram.length >= view.arrows;
    const points = done && s.points ? ([s.points[0], s.points[1]] as [number, number]) : null;
    if (points) {
      card.points[0] += points[0];
      card.points[1] += points[1];
    }
    card.totals[0] += totals[0];
    card.totals[1] += totals[1];
    card.sets.push({ owner, engram, totals, points });
  });
  if (view.shoot_off) {
    const owner = seen.filter((x) => x.off && x.by === "owner");
    const engram = seen.filter((x) => x.off && x.by === "engram");
    card.off = { owner, engram };
    card.totals[0] += owner.reduce((a, b) => a + b.points, 0);
    card.totals[1] += engram.reduce((a, b) => a + b.points, 0);
  }
  return card;
}

type Play = { shot: Shot; routine: Routine | null; t0: number; replay: boolean };

type Input = { phase: "idle" | "draw" | "anchored" | "keys"; pressedAt: number; anchorAt: number; startY: number; anchorY: number; lastX: number; lastY: number; draw: number; aim: [number, number]; samples: { t: number; x: number; y: number }[]; keys: Set<string> };

const FRESH: Input = { phase: "idle", pressedAt: 0, anchorAt: 0, startY: 0, anchorY: 0, lastX: 0, lastY: 0, draw: 0, aim: [0, 0], samples: [], keys: new Set() };

const CHIP = "inline-flex items-center gap-1.5 rounded-lg bg-black/60 px-2 py-1 text-[11px] text-white ring-1 ring-white/10 backdrop-blur-sm";

function arrowLabel(a: ArrowView): string {
  return a.points === 0 ? "M" : a.inner ? "X" : String(a.points);
}

export function ArcheryPane({ game, view, name }: { game: GameView; view: ArcheryView; name: string }) {
  const { w, lang } = useAimWords();
  const store = useGameStore();
  const busy = useGame((s) => s.busy);
  const presence = usePresence();
  const season: Season = (presence.calendar?.season as Season | undefined) ?? "summer";
  const shots = useMemo(() => shotsOf(view), [view]);
  const total = shots.length;
  const [shown, setShown] = useState(total);
  const shownRef = useRef(total);
  const queue = useRef<Play[]>([]);
  const playing = useRef<Play | null>(null);
  const input = useRef<Input>({ ...FRESH, keys: new Set() });
  const scene = useRef<ArcheryScene | null>(null);
  const receivedAt = useRef(performance.now());
  const hud = useRef<{ draw: HTMLElement | null; hold: HTMLElement | null; holdNeedle: HTMLElement | null; wind: HTMLElement | null; live: HTMLElement | null }>({ draw: null, hold: null, holdNeedle: null, wind: null, live: null });
  const [, setTick] = useState(0);
  const [pop, setPop] = useState<{ text: string; sub: string; tone: Tone } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const windDir = useRef(Math.round(((view.wind.from + 180) % 360) / WIND_STEP) * WIND_STEP);
  const [toward, setToward] = useState(windDir.current);
  const live = game.status === "playing" || game.status === "ready";
  const yourTurn = live && game.turn === "owner";
  const mine = yourTurn && !playing.current;
  const sway = useMemo(() => makeSway(game.game_id * 104729 + total, BOW_SWAY.cm, BOW_SWAY.cap, { settle: BOW_SWAY.settle, steady: BOW_SWAY.steady, grow: BOW_SWAY.grow, sag: BOW_SWAY.sag, sagFrom: BOW_SWAY.sagFrom }), [game.game_id, total]);
  const look = useMemo(() => lookFor(character.get()), []);
  const sound = useRef<ReturnType<typeof ambience> | null>(null);
  const { canvas, host } = useSkillHost({ name: "archery", budget: AIM_BUDGET.archery, shadows: true }, (h) => {
    scene.current = createArcheryScene(h, look, { mine: h.tokens.mine, theirs: h.tokens.theirs }, season);
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  });
  useEffect(() => {
    receivedAt.current = performance.now();
  }, [view.wind]);
  const windNow = (now: number) => windAt(view.wind, (view.wind.elapsed + (now - receivedAt.current)) / 1000);
  const frame = useRef<BowFrame>({ view: "rest", draw: 0, aim: [0, 0], nocked: true, stuck: [], flying: null, archer: null, wind: { speed: 0, from: 0 }, time: 0, still: false });

  useEffect(() => {
    preloadArchery();
    sound.current = ambience();
    return () => {
      sound.current?.stop();
      sound.current = null;
      publishShown(null);
    };
  }, []);

  const card = cardOf(view, shots, shown);
  useEffect(() => {
    publishShown({ kind: "archery", values: [card.totals[0], card.totals[1]] });
  }, [card.totals[0], card.totals[1]]);

  const currentSet = () => {
    const s = shots[shownRef.current - 1];
    return s ? s.set : 0;
  };

  const stuckFor = (upto: number) => {
    const last = shots[upto - 1];
    if (!last) return [];
    return shots
      .slice(0, upto)
      .filter((s) => s.set === last.set && s.off === last.off)
      .map((s) => ({ x: s.x, y: s.y, tone: (s.by === "owner" ? "mine" : "theirs") as Tone }));
  };

  useEffect(() => {
    if (total < shownRef.current || !host) {
      shownRef.current = total;
      setShown(total);
      return;
    }
    for (let i = shownRef.current + queue.current.length + (playing.current && !playing.current.replay ? 1 : 0); i < total; i++) {
      const s = shots[i];
      queue.current.push({ shot: s, routine: s.by === "engram" ? bowRoutine(hashOf(game.game_id, i), s.flight || 0.93) : null, t0: 0, replay: false });
    }
    if (queue.current.length && !playing.current) startNext();
    else host?.request();
  }, [total, shots, host]);

  const startNext = () => {
    const next = queue.current.shift();
    if (!next || !host) return;
    playing.current = next;
    next.t0 = performance.now();
    setTick((t) => t + 1);
    if (next.shot.by === "owner") cue("loose");
    host.animate((_dt, now) => step(now));
  };

  const reveal = (p: Play) => {
    if (p.replay || shownRef.current > p.shot.index) return;
    shownRef.current = p.shot.index + 1;
    setShown(shownRef.current);
    cue("hit", { gain: 0.6 });
    setPop({ text: arrowLabel(p.shot), sub: p.shot.off ? w.shootOff : fillIn(w.setN, { n: p.shot.set + 1 }), tone: p.shot.by === "owner" ? "mine" : "theirs" });
    if (hud.current.live) hud.current.live.textContent = fillIn(w.liveArrow, { who: p.shot.by === "owner" ? w.you : name, points: p.shot.points, x: p.shot.inner ? " X" : "" });
    const set = view.sets[p.shot.set];
    if (!p.shot.off && set) {
      const after = shots.slice(0, shownRef.current).filter((s) => !s.off && s.set === p.shot.set);
      if (after.length === view.arrows * 2 && set.points) setBanner(set.points[0] > set.points[1] ? w.setWon : set.points[0] < set.points[1] ? fillIn(w.setLost, { name }) : w.setTied);
    }
  };

  const step = (now: number): boolean => {
    const s = scene.current;
    if (!s) return false;
    const f = frame.current;
    const reduced = host?.reduced ?? false;
    const wn = windNow(now);
    f.wind = { speed: wn.speed, from: wn.from };
    f.time = now / 1000;
    f.still = reduced;
    if (hud.current.wind) hud.current.wind.textContent = `${num(wn.speed, lang)} m/s`;
    const toward = Math.round(((wn.from + 180) % 360) / WIND_STEP) * WIND_STEP;
    if (toward !== windDir.current) {
      windDir.current = toward;
      setToward(toward);
    }
    sound.current?.set(wn.speed);
    const p = playing.current;
    if (!p) {
      ownerFrame(now);
      s.draw(f);
      return yourTurn && !reduced;
    }
    const t = (now - p.t0) / 1000;
    const shot = p.shot;
    const tone: Tone = shot.by === "owner" ? "mine" : "theirs";
    f.stuck = stuckFor(p.replay ? shot.index : shownRef.current);
    const beat = (reduced ? RESULT_MS.reduced : RESULT_MS.archery) / 1000;
    const flight = Math.max(0.3, shot.flight || 0.93);
    if (!p.routine) {
      f.archer = null;
      f.nocked = false;
      if (t < flight) {
        f.view = reduced ? "rest" : "chase";
        f.flying = reduced ? null : { to: [shot.x, shot.y], s: t / flight, tone, from: "owner" };
        if (!reduced && t > flight * 0.25 && t - 1 / 60 <= flight * 0.25) cue("whoosh");
      } else {
        f.view = "close";
        f.focus = [shot.x, shot.y];
        f.flying = null;
        reveal(p);
        if (!f.stuck.some((x) => x.x === shot.x && x.y === shot.y)) f.stuck = [...f.stuck, { x: shot.x, y: shot.y, tone }];
      }
      if (t >= flight + beat) return advance();
      s.draw(f);
      return true;
    }
    const r = p.routine;
    const at = stepAt(r, t);
    const raise = at.name === "nock" ? 0 : at.name === "raise" ? ease(at.k) : 1;
    const draw = at.name === "nock" || at.name === "raise" ? 0 : at.name === "draw" ? ease(at.k) : at.name === "hold" ? 1 : 0;
    if (at.name === "nock" && t < 1 / 30) cue("nock");
    if (at.name === "draw" && at.k < 0.05) cue("draw", { gain: 0.45 });
    if (at.name === "loose" && at.k < 0.5) cue("loose");
    f.archer = { raise, draw, nocked: at.name !== "flight" && at.name !== "beat" && at.name !== "loose" };
    f.nocked = false;
    if (at.name === "flight") {
      const k = (t - r.release) / flight;
      f.view = reduced ? "engram" : k < 0.12 ? "engram" : "chase";
      f.flying = reduced ? null : { to: [shot.x, shot.y], s: Math.min(1, k), tone, from: "engram" };
    } else if (at.name === "beat") {
      f.view = "close";
      f.focus = [shot.x, shot.y];
      f.flying = null;
      reveal(p);
      if (!f.stuck.some((x) => x.x === shot.x && x.y === shot.y)) f.stuck = [...f.stuck, { x: shot.x, y: shot.y, tone }];
    } else {
      f.view = "engram";
      f.flying = null;
    }
    if (t >= r.total) return advance();
    s.draw(f);
    return true;
  };

  const advance = (): boolean => {
    const p = playing.current;
    playing.current = null;
    if (p) reveal(p);
    setPop(null);
    setTimeout(() => setBanner(null), 1400);
    setTick((t) => t + 1);
    if (queue.current.length) {
      startNext();
      return false;
    }
    input.current = { ...FRESH, aim: input.current.aim, keys: new Set() };
    return true;
  };

  const ownerFrame = (now: number) => {
    const f = frame.current;
    const inp = input.current;
    f.flying = null;
    f.stuck = stuckFor(shownRef.current);
    if (!yourTurn) {
      const last = shots[shownRef.current - 1];
      if (!live && last) {
        f.view = "close";
        f.focus = [last.x, last.y];
        f.archer = null;
        f.nocked = false;
        return;
      }
      f.view = live ? "engram" : "rest";
      f.archer = live ? { raise: 0.15, draw: 0, nocked: true } : null;
      f.nocked = false;
      return;
    }
    f.archer = null;
    f.nocked = true;
    const hold = inp.phase === "anchored" || (inp.phase === "keys" && inp.draw >= 1) ? (now - inp.anchorAt) / 1000 : 0;
    if (inp.phase === "keys") {
      inp.draw = Math.min(1, (now - inp.pressedAt) / 1000 / BOW_INPUT.keyDraw);
      if (inp.draw >= 1 && inp.anchorAt === 0) {
        inp.anchorAt = now;
        cue("clicker");
      }
    }
    const [sx, sy] = inp.draw > 0.2 ? sway(now / 1000, hold) : [0, 0];
    const k = ease(inp.draw);
    f.view = inp.draw > 0.02 ? "aim" : "rest";
    f.draw = inp.draw;
    f.aim = [(inp.aim[0] + sx) * k, -40 + (inp.aim[1] + sy + 40) * k];
    if (hud.current.draw) hud.current.draw.style.width = `${Math.round(inp.draw * 100)}%`;
    if (hud.current.hold) hud.current.hold.textContent = `${num(hold, lang)} s`;
    if (hud.current.holdNeedle) hud.current.holdNeedle.style.width = `${Math.min(100, (hold / (BOW_SWAY.steady + BOW_SWAY.grow)) * 100)}%`;
  };

  const loose = (pluckX: number, pluckY: number) => {
    const inp = input.current;
    const now = performance.now();
    const hold = inp.anchorAt ? (now - inp.anchorAt) / 1000 : 0;
    const [sx, sy] = sway(now / 1000, hold);
    const power = inp.draw >= BOW_INPUT.anchor ? 1 : inp.draw;
    const x = inp.aim[0] + sx + pluckX;
    const y = inp.aim[1] + sy + pluckY;
    input.current = { ...FRESH, aim: inp.aim, keys: new Set() };
    void store.shoot({ x: Math.max(-89, Math.min(89, x)), y: Math.max(-89, Math.min(89, y)), power: Math.max(0, Math.min(1, power)) });
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!mine || busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const now = performance.now();
    input.current = { ...input.current, phase: "draw", pressedAt: now, anchorAt: 0, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, draw: 0, samples: [{ t: now, x: e.clientX, y: e.clientY }] };
    cue("draw", { gain: 0.5 });
    host?.animate((_dt, n) => step(n));
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const inp = input.current;
    if (inp.phase !== "draw" && inp.phase !== "anchored") return;
    const now = performance.now();
    inp.samples.push({ t: now, x: e.clientX, y: e.clientY });
    while (inp.samples.length > 2 && now - inp.samples[0].t > 300) inp.samples.shift();
    const h = e.currentTarget.getBoundingClientRect().height || 1;
    if (inp.phase === "draw") {
      const u = Math.max(0, (e.clientY - inp.startY) / (h * BOW_INPUT.drawPx));
      inp.draw = Math.min(1, 1 - Math.pow(Math.max(0, 1 - u), BOW_INPUT.curve));
      if (inp.draw >= BOW_INPUT.anchor) {
        inp.phase = "anchored";
        inp.draw = 1;
        inp.anchorAt = now;
        inp.anchorY = e.clientY;
        cue("clicker");
      }
    } else {
      const cmPerPx = BOW_INPUT.gain * 1.6;
      inp.aim = [inp.aim[0] + (e.clientX - inp.lastX) * cmPerPx, inp.aim[1] - (e.clientY - inp.lastY) * cmPerPx];
      const lift = inp.anchorY - e.clientY - 60;
      inp.draw = lift > 0 ? Math.max(BOW_INPUT.letDown, 1 - (lift / (h * BOW_INPUT.drawPx)) * BOW_INPUT.creep) : 1;
    }
    inp.lastX = e.clientX;
    inp.lastY = e.clientY;
  };

  const onUp = () => {
    const inp = input.current;
    if (inp.phase !== "draw" && inp.phase !== "anchored") return;
    if (inp.draw < BOW_INPUT.letDown) {
      input.current = { ...FRESH, aim: inp.aim, keys: new Set() };
      host?.request();
      return;
    }
    const now = performance.now();
    const recent = inp.samples.filter((s) => now - s.t <= 80);
    let px = 0;
    let py = 0;
    if (recent.length >= 2) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      const dt = Math.max(0.016, (b.t - a.t) / 1000);
      px = ((b.x - a.x) / dt) * BOW_INPUT.pluck;
      py = (-(b.y - a.y) / dt) * BOW_INPUT.pluck * 0.5;
    }
    loose(px, py);
  };

  const onKey = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (!mine) return;
    const inp = input.current;
    const stepCm = e.shiftKey ? BOW_INPUT.keyStep * 3 : BOW_INPUT.keyStep;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-stepCm, 0], ArrowRight: [stepCm, 0], ArrowUp: [0, stepCm], ArrowDown: [0, -stepCm] };
    if (moves[e.key]) {
      e.preventDefault();
      inp.keys.add(e.key);
      inp.aim = [inp.aim[0] + moves[e.key][0], inp.aim[1] + moves[e.key][1]];
      host?.animate((_dt, n) => step(n));
      return;
    }
    if (e.key === "Escape") {
      input.current = { ...FRESH, aim: inp.aim, keys: new Set() };
      host?.request();
      return;
    }
    if ((e.key === " " || e.key === "Enter") && !e.repeat && inp.phase === "idle" && !busy) {
      e.preventDefault();
      input.current = { ...inp, phase: "keys", pressedAt: performance.now(), anchorAt: 0, draw: 0 };
      cue("draw", { gain: 0.5 });
      host?.animate((_dt, n) => step(n));
    }
  };

  const onKeyUp = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const inp = input.current;
    if (e.key.startsWith("Arrow")) inp.keys.delete(e.key);
    if ((e.key === " " || e.key === "Enter") && inp.phase === "keys") {
      e.preventDefault();
      inp.draw = Math.max(inp.draw, Math.min(1, (performance.now() - inp.pressedAt) / 1000 / BOW_INPUT.keyDraw));
      if (inp.draw < BOW_INPUT.letDown) {
        input.current = { ...FRESH, aim: inp.aim, keys: new Set() };
        return;
      }
      const lx = inp.keys.has("ArrowLeft") ? -BOW_INPUT.keyPluck : inp.keys.has("ArrowRight") ? BOW_INPUT.keyPluck : 0;
      const ly = inp.keys.has("ArrowDown") ? -BOW_INPUT.keyPluck : inp.keys.has("ArrowUp") ? BOW_INPUT.keyPluck : 0;
      loose(lx, ly);
    }
  };

  useEffect(() => {
    if (!host) return;
    host.animate((_dt, n) => step(n));
  }, [host, mine, live]);

  const replay = () => {
    const s = shots[shots.length - 1];
    if (!s || playing.current) return;
    queue.current.push({ shot: s, routine: s.by === "engram" ? bowRoutine(hashOf(game.game_id, s.index), s.flight || 0.93) : null, t0: 0, replay: true });
    startNext();
  };

  const over = game.status === "over";
  const winner = game.outcome?.winner ?? null;
  const setNo = Math.min(view.sets.length, currentSet() + 1);
  const shownSet = card.sets[card.sets.length - 1];
  const turnOf = playing.current ? playing.current.shot.by : (game.turn ?? "owner");
  const arrowNo = shownSet ? Math.min(view.arrows, shownSet[turnOf].length + 1) : 1;
  const wn = windNow(performance.now());
  return (
    <div data-skill="archery" data-playing={playing.current ? "yes" : "no"} className="space-y-3">
      <div className="relative overflow-hidden rounded-xl ring-1 ring-border">
        <canvas
          ref={canvas}
          tabIndex={0}
          aria-label={w.bowCanvas}
          data-skill-canvas="archery"
          className="block h-[340px] w-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => (input.current = { ...FRESH, aim: input.current.aim, keys: new Set() })}
          onKeyDown={onKey}
          onKeyUp={onKeyUp}
        />
        <div className="pointer-events-none absolute top-2.5 right-2.5" data-wind>
          <span className={CHIP}>
            <span className="text-white/70">{w.wind}</span>
            <span aria-hidden="true" className="inline-block text-[13px] text-warning" style={{ transform: `rotate(${toward}deg)` }}>
              ↑
            </span>
            <b ref={(el) => {
                  hud.current.wind = el;
                }} className="tabular-nums">{view.wind.speed < 0.05 ? w.calm : `${num(wn.speed, lang)} m/s`}</b>
            <span className="text-white/70">{w.gust} ±{Math.round(view.wind.gust * 100)}%</span>
          </span>
        </div>
        {yourTurn && !playing.current && (
          <div className="pointer-events-none absolute top-2.5 left-2.5 grid gap-1.5">
            <span className={CHIP}>
              <span className="text-white/70">{w.draw}</span>
              <span className="relative h-1.5 w-20 overflow-hidden rounded-full bg-white/15">
                <i ref={(el) => {
                  hud.current.draw = el;
                }} className="absolute inset-y-0 left-0 w-0 rounded-full bg-success" />
              </span>
            </span>
            <span className={CHIP}>
              <span className="text-white/70">{w.holdBow}</span>
              <span className="relative h-1.5 w-20 rounded-full bg-white/15">
                <span className="absolute inset-y-0 bg-success/40" style={{ left: `${(BOW_SWAY.settle[1] / (BOW_SWAY.steady + BOW_SWAY.grow)) * 100}%`, width: `${((BOW_SWAY.steady - BOW_SWAY.settle[1]) / (BOW_SWAY.steady + BOW_SWAY.grow)) * 100}%` }} />
                <span ref={(el) => {
                  hud.current.holdNeedle = el;
                }} className="absolute inset-y-0 left-0" style={{ width: "0%" }}>
                  <span className="absolute -top-0.5 right-0 h-2.5 w-0.5 translate-x-1/2 rounded bg-white" />
                </span>
              </span>
              <b ref={(el) => {
                  hud.current.hold = el;
                }} className="tabular-nums">0 s</b>
            </span>
          </div>
        )}
        {pop && (
          <div data-pop className={cn("pointer-events-none absolute top-2.5 left-3.5 text-3xl font-extrabold tracking-tight drop-shadow", pop.tone === "mine" ? "text-dart-flight" : "text-dart-flight-them")}>
            {pop.text}
            <small className="block text-[11px] font-semibold tracking-wide text-white/80 uppercase">{pop.sub}</small>
          </div>
        )}
        {banner && <div data-banner className="pointer-events-none absolute inset-x-0 top-1/3 mx-auto w-fit rounded-xl bg-black/65 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/10">{banner}</div>}
        <div className={cn("pointer-events-none absolute inset-x-2.5 bottom-2.5 flex justify-center", !live && !playing.current && "hidden")}>
          <span className={cn(CHIP, (playing.current ? playing.current.shot.by === "engram" : !yourTurn) && "text-dart-flight-them")}>{playing.current ? (playing.current.shot.by === "engram" ? `${name} ${w.drawing}` : fillIn(w.flight, { s: num(playing.current.shot.flight || 0.93, lang, 2) })) : yourTurn ? w.bowHint : live ? `${name} ${w.aiming}` : ""}</span>
        </div>
        <p ref={(el) => {
                  hud.current.live = el;
                }} aria-live="polite" className="sr-only" />
      </div>
      {over && (
        <div className="rounded-xl bg-success/10 p-3 ring-1 ring-success/40" data-result>
          <p className="text-sm font-semibold text-foreground">{winner === "owner" ? w.wonYou : winner === "engram" ? fillIn(w.wonThem, { name }) : w.draw_}</p>
          {winner && <p className="mt-0.5 text-xs text-muted-foreground">{fillIn(winner === "owner" ? w.wonMatch : w.lostMatch, { name, a: Math.max(card.points[0], card.points[1]), b: Math.min(card.points[0], card.points[1]) })}</p>}
        </div>
      )}
      <div className="flex items-center justify-between text-[10.5px]">
        <span className="font-semibold tracking-wide text-muted-foreground uppercase">{card.off ? w.shootOff : `${fillIn(w.setN, { n: setNo })} · ${fillIn(w.arrowOf, { n: arrowNo, of: view.arrows })}`}</span>
        <span className="text-muted-foreground">{fillIn(w.firstTo, { n: view.to_win })}</span>
      </div>
      <SetTable card={card} w={w} name={name} arrows={view.arrows} />
      <div className="flex gap-2">
        {over && (
          <Button className="flex-1" data-action="new-game" onClick={() => { store.pick(game.kind); document.querySelector("[data-game-picker]")?.scrollIntoView({ behavior: host?.reduced ? "auto" : "smooth" }); }}>
            {w.newGame}
          </Button>
        )}
        <Button variant="secondary" className="flex-1" disabled={!shots.length || !!playing.current} onClick={replay} data-action="replay">
          ↺ {w.replayArrow}
        </Button>
      </div>
    </div>
  );
}

function SetTable({ card, w, name, arrows }: { card: Card; w: AimWords; name: string; arrows: number }) {
  const cols = Math.max(5, card.sets.length);
  const cell = (list: ArrowView[], totals: number, points: number | null, current: boolean, key: string) => (
    <td key={key} className={cn("border border-border/80 px-1 py-0.5 text-center font-mono", current && "bg-warning/10")}>
      {list.length ? Array.from({ length: arrows }, (_, i) => (list[i] ? arrowLabel(list[i]) : "·")).join(" ") : " "}
      <small className="block text-[9.5px] text-muted-foreground">
        {list.length ? totals : " "}
        {points !== null && <span className={cn("ml-1 inline-block rounded px-1 text-[9.5px] font-bold text-foreground", points === 2 ? "bg-success/25" : points === 1 ? "bg-warning/25" : "bg-white/5 text-muted-foreground")}>+{points}</span>}
      </small>
    </td>
  );
  return (
    <table data-sets className="w-full border-collapse text-[11px] tabular-nums">
      <caption className="sr-only">{w.setPoints}</caption>
      <thead>
        <tr>
          <th />
          {Array.from({ length: cols }, (_, i) => (
            <th key={i} scope="col" className="pb-1 text-center text-[10px] font-normal text-muted-foreground">
              {w.set} {i + 1}
            </th>
          ))}
          <th scope="col" className="pb-1 text-center text-[10px] font-normal text-muted-foreground">{w.so}</th>
          <th scope="col" className="pb-1 text-center text-[10px] font-normal text-muted-foreground">{w.total}</th>
          <th scope="col" className="pb-1 text-center text-[10px] font-normal text-muted-foreground">{w.setPoints}</th>
        </tr>
      </thead>
      <tbody>
        {(["owner", "engram"] as const).map((who, wi) => (
          <tr key={who}>
            <th scope="row" className={cn("max-w-20 truncate pr-2 text-left text-[11.5px] font-semibold", who === "owner" ? "text-dart-flight" : "text-dart-flight-them")}>
              {who === "owner" ? w.you : name}
            </th>
            {Array.from({ length: cols }, (_, i) => {
              const s = card.sets[i];
              return s ? cell(s[who], s.totals[wi], s.points ? s.points[wi] : null, i === card.sets.length - 1 && !s.points && !card.off, `s${i}`) : <td key={`s${i}`} className="border border-border/80" />;
            })}
            <td className="border border-border/80 px-1 text-center font-mono">{card.off?.[who][0] ? arrowLabel(card.off[who][0]) : " "}</td>
            <td className="px-1 text-center">{card.totals[wi]}</td>
            <td className={cn("px-1 text-center text-sm font-bold", who === "owner" ? "text-dart-flight" : "text-dart-flight-them")}>{card.points[wi]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
