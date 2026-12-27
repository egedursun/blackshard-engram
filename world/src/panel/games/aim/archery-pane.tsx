import { useEffect, useMemo, useRef, useState } from "react";
import type { ArcheryView, ArrowView, GameView } from "../../../protocol";
import { lookFor } from "../../../character/outfit";
import { character } from "../../../settings/character";
import { usePresence } from "../../presence-context";
import { Button } from "../../../ui/button";
import { cn } from "../../../ui/utils";
import { useSkillHost } from "../skill3d/use-host";
import { useGame, useGameStore } from "../store";
import { fillIn } from "../words";
import { createArcheryScene, type ArcheryScene, type BowFrame, type Flight, type Season, type Tone } from "./archery-scene";
import { airOf, clonePlan, flightIn, makePlan, predict, speedOf, type Plan } from "./flight";
import { PushChip, useGauge, WindGauge, type Push } from "./wind-gauge";
import { Callout, HintCard, PowerMeter, SkipButton, useFirstHint, usePowerMeter } from "../skill3d/controls";
import { useCharge } from "../skill3d/charge";
import { bowRoutine, ease, hashOf, stepAt, type Routine } from "./routine";
import { AIM_BUDGET, BOW_INPUT, BOW_SCENE, BOW_SWAY, RESULT_MS, ROUTINE } from "./rules";
import { publishPlaying } from "../skill3d/playing";
import { ambience, cue, preloadArchery } from "./sounds";
import { amplitude, makeSway } from "./sway";
import { ImpactLayer, projectTo, useImpacts, type Impact } from "../skill3d/impact";
import { HudFrame } from "../skill3d/hud-frame";
import * as THREE from "three";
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

type Play = { shot: Shot; routine: Routine | null; t0: number; replay: boolean; preset: number | null; cued: Set<string>; plan: Plan; alt: Plan | null; takeover: number; built: boolean };

type Input = { phase: "idle" | "draw" | "sent"; px: number; py: number; has: boolean; target: [number, number]; aim: [number, number]; pressedAt: number; fullAt: number; draw: number; last: number; sentAt: number; sentTo: [number, number]; sentPower: number; pred: Plan };

const CHIP = "inline-flex items-center gap-1.5 bg-black/65 px-2 py-1 text-[11px] text-white ring-1 ring-white/15";

const REACH = 75;

const FRESH: Omit<Input, "pred"> = { phase: "idle", px: 0, py: 0, has: false, target: [0, 0], aim: [0, 0], pressedAt: 0, fullAt: 0, draw: 0, last: 0, sentAt: 0, sentTo: [0, 0], sentPower: 1 };

const BLEND_MS = 220;

export function pushOf(a: ArrowView): { x: number; y: number } {
  return { x: a.push_x ?? 0, y: a.push_y ?? 0 };
}

function arrowLabel(a: ArrowView): string {
  return a.points === 0 ? "M" : a.inner ? "X" : String(a.points);
}

export function drawAt(held: number): number {
  return ease(Math.min(1, held / BOW_INPUT.drawTime));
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
  const [marks, setMarks] = useState<Impact[]>([]);
  const [banner, setBanner] = useState<{ text: string; tone: "mine" | "theirs" | "plain" } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [watching, setWatching] = useState(false);
  const [active, setActive] = useState<"owner" | "engram" | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [inFlight, setInFlight] = useState(false);
  const hint = useFirstHint("archery");
  const shownRef = useRef(total);
  const queue = useRef<Play[]>([]);
  const playing = useRef<Play | null>(null);
  const input = useRef<Input>({ ...FRESH, target: [0, 0], aim: [0, 0], sentTo: [0, 0], pred: makePlan() });
  const scene = useRef<ArcheryScene | null>(null);
  const receivedAt = useRef(performance.now());
  const meter = usePowerMeter([BOW_INPUT.full, 1]);
  const ring = useRef<HTMLElement | null>(null);
  const windText = useRef<HTMLElement | null>(null);
  const gauge = useGauge();
  const sentCues = useMemo(() => new Set<string>(), []);
  const liveText = useRef<HTMLParagraphElement | null>(null);
  const canvasEl = useRef<HTMLCanvasElement | null>(null);
  const stuck = useRef<BowFrame["stuck"]>([]);
  const timers = useRef<number[]>([]);
  const shownWind = useRef("");
  const live = game.status === "playing" || game.status === "ready";
  const yourTurn = live && game.turn === "owner";
  const sway = useMemo(() => makeSway(game.game_id * 104729 + total, BOW_SWAY.cm, BOW_SWAY.cap, { settle: BOW_SWAY.settle, steady: BOW_SWAY.steady, grow: BOW_SWAY.grow, sag: BOW_SWAY.sag, sagFrom: BOW_SWAY.sagFrom }), [game.game_id, total]);
  const look = useMemo(() => lookFor(character.get()), []);
  const sound = useRef<ReturnType<typeof ambience> | null>(null);
  const { canvas, host } = useSkillHost({ name: "archery", budget: AIM_BUDGET.archery, shadows: false, far: true }, (h) => {
    scene.current = createArcheryScene(h, look, { mine: h.tokens.mine, theirs: h.tokens.theirs }, season);
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  });
  const frame = useRef<BowFrame>({ view: "aim", draw: 0, aim: [0, 0], nocked: true, stuck: [], flying: null, archer: null, wind: { speed: 0, from: 0 }, time: 0, still: false });
  const flyingRef = useRef<Flight>({ plan: makePlan(), alt: null, mix: 1, t: 0, tone: "mine", from: "owner" });
  const trailRef = useRef<{ flight: Flight; fade: number }>({ flight: flyingRef.current, fade: 0 });
  const quiverRef = useRef<{ index: number; t: number }>({ index: 0, t: 0 });
  const archerRef = useRef<NonNullable<BowFrame["archer"]>>({ raise: 0, draw: 0, nocked: true });
  const stepRef = useRef<(now: number) => boolean>(() => false);
  const tick = useMemo(() => (_dt: number, now: number) => stepRef.current(now), []);
  const wake = () => host?.animate(tick);
  const impacts = useImpacts();
  const spot = useMemo(() => ({ at: new THREE.Vector3(), px: [0, 0] as [number, number], focus: [0, 0] as [number, number] }), []);
  const paint = (s: ArcheryScene, f: BowFrame) => {
    s.draw(f);
    const el = canvasEl.current;
    if (!el || !host) return;
    const list = f.view === "chase" ? [] : stuck.current;
    for (let i = 0; i < impacts.slots.current.length; i++) {
      const m = list[i];
      impacts.place(i, m && projectTo(host.camera, s.faceInto(spot.at, m.x, m.y), el.clientWidth, el.clientHeight, spot.px) ? spot.px : null);
    }
  };

  useEffect(() => {
    receivedAt.current = performance.now();
  }, [view.wind]);

  useEffect(() => {
    wake();
  }, [marks]);

  const later = (ms: number, f: () => void) => {
    timers.current.push(window.setTimeout(f, ms));
  };

  useEffect(() => {
    preloadArchery();
    sound.current = ambience();
    const t = timers.current;
    return () => {
      for (const id of t) window.clearTimeout(id);
      sound.current?.stop();
      sound.current = null;
      publishPlaying(null);
    };
  }, []);

  const card = cardOf(view, shots, shown);
  useEffect(() => {
    publishPlaying(active ? { kind: "archery", by: active, totals: [card.totals[0], card.totals[1]] } : null);
  }, [active, card.totals[0], card.totals[1]]);

  const restick = (upto: number, fresh = -1) => {
    const last = shots[upto - 1];
    const end = last ? shots.slice(0, upto).filter((s) => s.set === last.set && s.off === last.off) : [];
    stuck.current = end.map((s) => ({ x: s.x, y: s.y, tone: (s.by === "owner" ? "mine" : "theirs") as Tone }));
    setMarks(end.map((s) => ({ key: `${s.index}`, label: arrowLabel(s), points: s.inner ? "10" : undefined, tone: s.by === "owner" ? "mine" : "theirs", fresh: s.index === fresh, miss: s.points === 0 })));
  };

  const reveal = (shot: Shot, instant: boolean) => {
    if (shownRef.current > shot.index) return;
    shownRef.current = shot.index + 1;
    setShown(shownRef.current);
    restick(shownRef.current, instant ? -1 : shot.index);
    if (instant) return;
    cue("hit", { gain: 0.6 });
    later(RESULT_MS.impact, () => setMarks((list) => (list.some((m) => m.fresh && m.key === `${shot.index}`) ? list.map((m) => (m.fresh ? { ...m, fresh: false } : m)) : list)));
    if (liveText.current) liveText.current.textContent = fillIn(w.liveArrow, { who: shot.by === "owner" ? w.you : name, points: shot.points, x: shot.inner ? " X" : "" });
    const set = view.sets[shot.set];
    if (!shot.off && set) {
      const after = shots.slice(0, shownRef.current).filter((s) => !s.off && s.set === shot.set);
      if (after.length === view.arrows * 2 && set.points) {
        setBanner(set.points[0] > set.points[1] ? { text: w.setWon, tone: "mine" } : set.points[0] < set.points[1] ? { text: fillIn(w.setLost, { name }), tone: "theirs" } : { text: w.setTied, tone: "plain" });
        later(RESULT_MS.card, () => setBanner(null));
      }
    }
  };

  const startNext = (now: number) => {
    const next = queue.current.shift();
    if (!next) return;
    next.t0 = next.preset ?? now;
    next.takeover = now;
    const flight = Math.max(0.3, next.shot.flight || 0.93);
    if (host?.reduced) next.t0 = now - ((next.routine?.release ?? 0) + flight) * 1000;
    playing.current = next;
    setWatching(next.shot.by === "engram");
    setActive(next.replay ? null : next.shot.by);
  };

  const skip = () => {
    const all = [...(playing.current && !playing.current.replay ? [playing.current] : []), ...queue.current];
    playing.current = null;
    queue.current = [];
    for (const p of all) reveal(p.shot, true);
    setWatching(false);
    setInFlight(false);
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
      setInFlight(false);
      setActive(null);
      wake();
      return;
    }
    const have = shownRef.current + queue.current.length + (playing.current && !playing.current.replay ? 1 : 0);
    for (let i = have; i < total; i++) {
      const s = shots[i];
      const preset = s.by === "owner" && input.current.phase === "sent" ? input.current.sentAt : null;
      const alt = preset !== null ? clonePlan(input.current.pred) : null;
      if (preset !== null) input.current.phase = "idle";
      queue.current.push({ shot: s, routine: s.by === "engram" ? bowRoutine(hashOf(game.game_id, i), s.flight || 0.93) : null, t0: 0, replay: false, preset, cued: new Set(), plan: makePlan(), alt, takeover: 0, built: false });
    }
    while (queue.current.length > ROUTINE.behind) {
      const q = queue.current.shift();
      if (q) reveal(q.shot, true);
    }
    restick(shownRef.current);
    wake();
  }, [total, host]);

  useEffect(() => {
    wake();
  }, [live, game.turn, host]);

  const once = (cued: Set<string>, key: string, f: () => void) => {
    if (cued.has(key)) return;
    cued.add(key);
    f();
  };

  const pointTarget = (inp: Input) => {
    const el = canvasEl.current;
    if (!el || !inp.has) return;
    const r = el.getBoundingClientRect();
    const scale = REACH / Math.max(1, r.width / 2);
    inp.target[0] = Math.max(-89, Math.min(89, (inp.px - r.left - r.width / 2) * scale));
    inp.target[1] = Math.max(-89, Math.min(89, -(inp.py - r.top - r.height / 2) * scale));
  };

  const build = (sc: ArcheryScene, out: Plan, who: "owner" | "engram", a: ArrowView) => {
    const push = pushOf(a);
    sc.launch(who, out.from);
    sc.faceInto(out.to, a.x, a.y);
    sc.faceInto(out.still, a.x - push.x, a.y - push.y);
    out.speed = a.speed > 1 ? a.speed : speedOf(a.draw || 1);
    out.head = a.head ?? 0;
    out.time = Math.max(0.3, a.flight || flightIn(out.speed, out.head));
    return out;
  };

  const flying = (plan: Plan, alt: Plan | null, mix: number, t: number, tone: Tone, from: "owner" | "engram") => {
    const fl = flyingRef.current;
    fl.plan = plan;
    fl.alt = alt;
    fl.mix = mix;
    fl.t = Math.min(t, plan.time);
    fl.tone = tone;
    fl.from = from;
    return fl;
  };

  const flightView = (f: BowFrame, fl: Flight, ft: number, who: "owner" | "engram", aim: [number, number], reduced: boolean) => {
    const hold = BOW_SCENE.loose.hold;
    f.flying = reduced ? null : fl;
    f.trail = null;
    if (ft < hold && !reduced) {
      if (who === "owner") {
        const k = ease(ft / hold);
        f.view = "aim";
        f.aim = aim;
        f.draw = 0;
        f.nocked = false;
        f.loose = ft;
        f.fov = BOW_INPUT.drawFov + (BOW_SCENE.loose.fov - BOW_INPUT.drawFov) * k;
        f.archer = null;
      } else {
        f.view = "engram";
        archerRef.current.raise = 1;
        archerRef.current.draw = 0;
        archerRef.current.nocked = false;
        archerRef.current.after = ft;
        f.archer = archerRef.current;
      }
      return;
    }
    f.view = "chase";
    f.archer = null;
  };

  stepRef.current = (now: number): boolean => {
    const s = scene.current;
    if (!s) return false;
    const f = frame.current;
    const inp = input.current;
    const reduced = host?.reduced ?? false;
    const dt = inp.last ? Math.min(0.05, (now - inp.last) / 1000) : 0;
    inp.last = now;
    const wn = windAt(view.wind, (view.wind.elapsed + (now - receivedAt.current)) / 1000);
    f.wind.speed = wn.speed;
    f.wind.from = wn.from;
    f.time = now / 1000;
    f.still = reduced;
    f.stuck = stuck.current;
    f.flying = null;
    f.trail = null;
    f.quiver = null;
    f.loose = -1;
    f.fov = undefined;
    f.orbit = undefined;
    archerRef.current.after = -1;
    const shownSpeed = num(wn.speed, lang);
    if (windText.current && shownWind.current !== shownSpeed) {
      shownWind.current = shownSpeed;
      windText.current.textContent = view.wind.speed < 0.05 ? w.calm : `${shownSpeed} m/s`;
    }
    if (view.wind.speed >= 0.05) gauge.live.set(wn.speed, wn.from);
    sound.current?.set(wn.speed);
    const p = playing.current;
    if (!p) {
      if (queue.current.length) {
        startNext(now);
        return stepRef.current(now);
      }
      f.archer = null;
      if (inp.phase === "sent") {
        const ft = (now - inp.sentAt) / 1000;
        const plan = inp.pred;
        if (ft > 0.08) once(sentCues, "whoosh", () => cue("whoosh"));
        if (ft < plan.time) flightView(f, flying(plan, null, 1, ft, "mine", "owner"), ft, "owner", inp.sentTo, reduced);
        else {
          f.view = "close";
          f.focus = inp.sentTo;
          f.nocked = false;
        }
        if (now - inp.sentAt > BOW_INPUT.wait) {
          inp.phase = "idle";
          setInFlight(false);
        }
        paint(s, f);
        return true;
      }
      if (yourTurn) {
        pointTarget(inp);
        const k = 1 - Math.exp(-dt * BOW_INPUT.follow);
        inp.aim[0] += (inp.target[0] - inp.aim[0]) * k;
        inp.aim[1] += (inp.target[1] - inp.aim[1]) * k;
        if (inp.phase === "draw") {
          inp.draw = drawAt((now - inp.pressedAt) / 1000);
          if (inp.draw >= BOW_INPUT.full && !inp.fullAt) {
            inp.fullAt = now;
            cue("clicker");
          }
        }
        const hold = inp.fullAt ? (now - inp.fullAt) / 1000 : 0;
        const [sx, sy] = inp.draw > 0.2 ? sway(now / 1000, hold) : [0, 0];
        const amp = inp.draw > 0.2 ? amplitude(hold, { settle: BOW_SWAY.settle, steady: BOW_SWAY.steady, grow: BOW_SWAY.grow }) : 1;
        f.view = "aim";
        f.draw = inp.draw;
        f.fov = BOW_INPUT.aimFov + (BOW_INPUT.drawFov - BOW_INPUT.aimFov) * inp.draw;
        f.aim = [inp.aim[0] + sx * inp.draw, inp.aim[1] + sy * inp.draw];
        f.nocked = true;
        meter.set(inp.draw, undefined, hold > BOW_SWAY.steady ? "high" : undefined);
        if (ring.current) ring.current.style.width = `${Math.round(Math.min(64, 14 + 10 * amp * Math.max(0.3, inp.draw)))}px`;
        paint(s, f);
        return true;
      }
      const last = shots[shownRef.current - 1];
      f.nocked = false;
      if (!live && last) {
        f.view = "close";
        f.focus = [last.x, last.y];
        paint(s, f);
        return false;
      }
      f.view = live ? "engram" : "close";
      f.focus = [0, 0];
      archerRef.current.raise = 0.15;
      archerRef.current.draw = 0;
      archerRef.current.nocked = true;
      f.archer = live ? archerRef.current : null;
      paint(s, f);
      return live && !reduced;
    }
    const t = (now - p.t0) / 1000;
    const shot = p.shot;
    const who = shot.by;
    const tone: Tone = who === "owner" ? "mine" : "theirs";
    const beat = (reduced ? RESULT_MS.reduced : RESULT_MS.archery) / 1000;
    if (!p.built) {
      build(s, p.plan, who, shot);
      if (p.alt) p.alt.from.copy(p.plan.from);
      p.built = true;
    }
    const flight = p.plan.time;
    let release = 0;
    const aim: [number, number] = p.preset !== null ? [inp.sentTo[0], inp.sentTo[1]] : [shot.aim_x, shot.aim_y];
    if (p.routine) {
      const r = p.routine;
      release = r.release;
      if (t < r.release) {
        const at = stepAt(r, t);
        const raise = at.name === "nock" ? 0 : at.name === "raise" ? ease(at.k) : 1;
        const draw = at.name === "nock" || at.name === "raise" ? 0 : at.name === "draw" ? ease(at.k) : 1;
        if (at.name === "nock") once(p.cued, "nock", () => cue("nock"));
        if (at.name === "draw") once(p.cued, "draw", () => cue("draw", { gain: 0.45 }));
        archerRef.current.raise = raise;
        archerRef.current.draw = draw;
        archerRef.current.nocked = true;
        f.archer = archerRef.current;
        f.nocked = false;
        f.view = "engram";
        f.focus = [0, 0];
      }
    }
    const ft = t - release;
    if (ft >= 0) {
      if (p.routine) once(p.cued, "loose", () => cue("loose"));
      if (ft > 0.08 && !(p.preset !== null && sentCues.has("whoosh"))) once(p.cued, "whoosh", () => cue("whoosh"));
    }
    if (ft >= 0 && ft < flight) {
      const mix = p.alt ? ease((now - p.takeover) / BLEND_MS) : 1;
      flightView(f, flying(p.plan, p.alt, mix, ft, tone, who), ft, who, aim, reduced);
    }
    if (ft >= flight) {
      const k = reduced ? 1 : ease(Math.min(1, (ft - flight) / BOW_SCENE.close.zoomIn));
      spot.focus[0] = shot.x;
      spot.focus[1] = shot.y;
      f.view = "close";
      f.focus = spot.focus;
      f.fov = BOW_SCENE.close.fov + (BOW_SCENE.close.zoomFov - BOW_SCENE.close.fov) * k;
      f.orbit = k;
      f.archer = null;
      f.nocked = false;
      if (!reduced && ft - flight < BOW_SCENE.trail.linger) {
        trailRef.current.flight = flying(p.plan, null, 1, flight, tone, who);
        trailRef.current.fade = (ft - flight) / BOW_SCENE.trail.linger;
        f.trail = trailRef.current;
      }
    }
    if (ft >= flight && !p.replay) reveal(shot, false);
    if (ft >= flight && p.replay && !stuck.current.some((x) => x.x === shot.x && x.y === shot.y)) f.stuck = [...stuck.current, { x: shot.x, y: shot.y, tone }];
    if (ft >= flight && ft - flight < BOW_SCENE.quiver.time) {
      const list = f.stuck;
      const index = list.findIndex((x) => x.x === shot.x && x.y === shot.y);
      if (index >= 0) {
        quiverRef.current.index = index;
        quiverRef.current.t = ft - flight;
        f.quiver = quiverRef.current;
      }
    }
    if (ft >= flight + beat) {
      playing.current = null;
      setInFlight(false);
      if (queue.current.length) startNext(now);
      else {
        setWatching(false);
        setActive(null);
      }
      return stepRef.current(now);
    }
    paint(s, f);
    return true;
  };

  const canShoot = () => yourTurn && !playing.current && !queue.current.length && input.current.phase === "idle" && !busy;

  const startDraw = (now: number) => {
    const inp = input.current;
    inp.phase = "draw";
    inp.pressedAt = now;
    inp.fullAt = 0;
    inp.draw = 0;
    cue("draw", { gain: 0.5 });
    setDrawing(true);
    setNote(null);
    wake();
  };

  const letDown = () => {
    const inp = input.current;
    if (inp.phase !== "draw") return;
    inp.phase = "idle";
    inp.draw = 0;
    inp.fullAt = 0;
    meter.set(0);
    setDrawing(false);
    setNote(w.letDown);
    later(1200, () => setNote(null));
    wake();
  };

  const loose = (now: number) => {
    const inp = input.current;
    if (inp.phase !== "draw") return;
    inp.draw = Math.max(inp.draw, drawAt((now - inp.pressedAt) / 1000));
    if (inp.draw < BOW_INPUT.letDown) {
      letDown();
      return;
    }
    if (inp.draw >= BOW_INPUT.full && !inp.fullAt) inp.fullAt = inp.pressedAt + BOW_INPUT.drawTime * 1000;
    const hold = inp.fullAt ? (now - inp.fullAt) / 1000 : 0;
    const [sx, sy] = sway(now / 1000, hold);
    const power = inp.draw >= BOW_INPUT.full ? 1 : inp.draw;
    const x = Math.max(-89, Math.min(89, inp.aim[0] + sx * inp.draw));
    const y = Math.max(-89, Math.min(89, inp.aim[1] + sy * inp.draw));
    inp.phase = "sent";
    inp.sentAt = now;
    inp.sentTo = [x, y];
    inp.sentPower = power;
    sentCues.clear();
    const sc = scene.current;
    if (sc) {
      const wn = windAt(view.wind, (view.wind.elapsed + (now - receivedAt.current)) / 1000);
      const guess = predict([x, y], power, airOf(wn.speed, wn.from));
      sc.launch("owner", inp.pred.from);
      sc.faceInto(inp.pred.still, ...guess.still);
      sc.faceInto(inp.pred.to, ...guess.to);
      inp.pred.time = guess.time;
      inp.pred.speed = guess.speed;
      inp.pred.head = guess.head;
    }
    inp.draw = 0;
    inp.fullAt = 0;
    meter.set(0);
    setDrawing(false);
    setInFlight(true);
    if (power < 1) {
      setNote(w.weak);
      later(1200, () => setNote(null));
    }
    if (hint.open) hint.done();
    cue("loose");
    wake();
    void store.shoot({ x, y, power }).then((ok) => {
      if (!ok && input.current.phase === "sent") {
        input.current.phase = "idle";
        setInFlight(false);
      }
    });
  };

  const charge = useCharge({ canStart: canShoot, onStart: startDraw, onRelease: loose, onCancel: letDown });

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const inp = input.current;
    inp.px = e.clientX;
    inp.py = e.clientY;
    inp.has = true;
    if (yourTurn) wake();
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const inp = input.current;
    inp.px = e.clientX;
    inp.py = e.clientY;
    inp.has = true;
    if (charge.pointerDown(e) && e.button === 0) e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onKey = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === "Enter" && watching) {
      e.preventDefault();
      skip();
      return;
    }
    if (!yourTurn) return;
    const inp = input.current;
    const step = e.shiftKey ? BOW_INPUT.keyStep : BOW_INPUT.keyStep * 3;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      inp.has = false;
      inp.target[0] = Math.max(-89, Math.min(89, inp.target[0] + moves[e.key][0]));
      inp.target[1] = Math.max(-89, Math.min(89, inp.target[1] + moves[e.key][1]));
      wake();
      return;
    }
    charge.keyDown(e);
  };

  const onKeyUp = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    charge.keyUp(e);
  };

  const replay = () => {
    const s = shots[shots.length - 1];
    if (!s || playing.current || queue.current.length) return;
    queue.current.push({ shot: s, routine: s.by === "engram" ? bowRoutine(hashOf(game.game_id, s.index), s.flight || 0.93) : null, t0: 0, replay: true, preset: null, cued: new Set(), plan: makePlan(), alt: null, takeover: 0, built: false });
    wake();
  };

  const over = game.status === "over";
  const winner = game.outcome?.winner ?? null;
  const lastShown = shots[shown - 1];
  const setIndex = lastShown ? lastShown.set : 0;
  const setNo = Math.min(view.sets.length, setIndex + 1);
  const shownSet = card.sets[card.sets.length - 1];
  const turnOf = watching ? "engram" : (game.turn ?? "owner");
  const arrowNo = shownSet ? Math.min(view.arrows, shownSet[turnOf].length + 1) : 1;
  const aiming = yourTurn && !watching && !inFlight;
  const lastPush: Push | null = lastShown && lastShown.speed > 1 ? { ...pushOf(lastShown), by: lastShown.by } : null;
  const setArrows = (who: "owner" | "engram") => (card.off ? card.off[who] : (shownSet?.[who] ?? []));
  return (
    <div data-skill="archery" data-playing={watching ? "yes" : "no"} className="space-y-3">
      <div className="relative overflow-hidden rounded-xl ring-1 ring-border">
        <canvas
          ref={(el) => {
            canvasEl.current = el;
            canvas(el);
          }}
          tabIndex={0}
          aria-label={w.bowCanvas}
          data-skill-canvas="archery"
          className={cn("block h-[360px] w-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring", aiming && "cursor-none")}
          onPointerMove={onMove}
          onPointerDown={onDown}
          onPointerUp={() => charge.release()}
          onPointerCancel={() => charge.cancel()}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={onKey}
          onKeyUp={onKeyUp}
        />
        {aiming && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <span ref={(el) => {
                ring.current = el;
              }} data-sight className="aspect-square w-[18px] rotate-45 ring-2 ring-dart-flight/90" />
          </div>
        )}
        <ImpactLayer marks={marks} slots={impacts.slots} />
        <HudFrame
          topLeft={
            <div className="flex max-w-full min-w-0 flex-col items-start gap-1">
              <span data-set-chip className={cn(CHIP, "max-w-full min-w-0 px-2.5 py-1.5 text-xs font-semibold")}>
                <span className="min-w-0 truncate">{card.off ? w.shootOff : `${fillIn(w.setN, { n: setNo })} · ${fillIn(w.arrowOf, { n: arrowNo, of: view.arrows })}`}</span>
              </span>
              <PushChip push={lastPush} w={w} />
            </div>
          }
          topRight={
            <WindGauge
              wind={view.wind}
              w={w}
              lang={lang}
              gauge={gauge}
              speedText={(el) => {
                windText.current = el;
              }}
            />
          }
          sub={
            !yourTurn && live && game.thinking && !watching && !inFlight && (
              <span className={cn(CHIP, "max-w-full min-w-0 text-dart-flight-them")} title={fillIn(w.thinking, { name })}>
                <span className="min-w-0 truncate">{fillIn(w.thinking, { name })}</span>
              </span>
            )
          }
          center={
            <>
              {banner && <Callout text={banner.text} tone={banner.tone} big />}
              {note && <span className={cn(CHIP, "max-w-full min-w-0 text-warning")}><span className="min-w-0 truncate">{note}</span></span>}
              {aiming && !drawing && hint.open && <HintCard kind="archery" onDone={hint.done} />}
            </>
          }
          side={aiming && <PowerMeter kind="archery" sweet={[BOW_INPUT.full, 1]} meter={meter} live />}
          bottomLeft={
            <div data-set-arrows className="flex max-w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
              {(["owner", "engram"] as const).map((who) => (
                <span key={who} className="flex items-center gap-1" title={who === "owner" ? w.you : name}>
                  <span className={cn("size-2.5", who === "owner" ? "bg-dart-flight" : "bg-dart-flight-them")} />
                  {Array.from({ length: card.off ? 1 : view.arrows }, (_, i) => {
                    const a = setArrows(who)[i];
                    return (
                      <span key={i} className={cn("min-w-7 px-1 py-0.5 text-center font-mono text-sm font-semibold ring-1", a ? (who === "owner" ? "bg-black/70 text-dart-flight ring-dart-flight/60" : "bg-black/70 text-dart-flight-them ring-dart-flight-them/60") : "bg-black/45 text-white/50 ring-white/15")}>
                        {a ? arrowLabel(a) : "·"}
                      </span>
                    );
                  })}
                </span>
              ))}
              <span className={cn(CHIP, "text-xs")}>
                {w.setScore} <b className="text-dart-flight tabular-nums">{card.points[0]}</b>–<b className="text-dart-flight-them tabular-nums">{card.points[1]}</b>
              </span>
            </div>
          }
          bottomRight={watching && <SkipButton onSkip={skip} label={fillIn(w.skipLabel, { name })} />}
        />
        <p ref={liveText} aria-live="polite" className="sr-only" />
      </div>
      {over && winner && <p data-result-detail className="text-xs text-muted-foreground">{fillIn(winner === "owner" ? w.wonMatch : w.lostMatch, { name, a: Math.max(card.points[0], card.points[1]), b: Math.min(card.points[0], card.points[1]) })}</p>}
      <div className="flex items-center justify-between text-[10.5px]">
        <span className="font-medium text-muted-foreground">{card.off ? w.shootOff : `${fillIn(w.setN, { n: setNo })} · ${fillIn(w.arrowOf, { n: arrowNo, of: view.arrows })}`}</span>
        <span className="text-muted-foreground">{fillIn(w.firstTo, { n: view.to_win })}</span>
      </div>
      <SetTable card={card} w={w} name={name} arrows={view.arrows} />
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" disabled={!shots.length || watching} onClick={replay} data-action="replay">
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
