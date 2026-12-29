import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { BAR } from "../../../items/bar";
import { buildModel, decorPlacements, placed } from "../../../items/catalog";
import { DRINKS, GLASSES, type Drink } from "../../../items/drinks";
import { blend, type Frame, type Held } from "../../frame";
import { bodyRot, inHand, mixHold, toFace, type Hold } from "../../face";
import { nudge, seatFeet } from "../../stance";
import { spot } from "../../spots";
import { easedWalk, pathOf, seated } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "../types";
import { BAR_LIPS, BAR_MOVE, barGeo, geoOf, glassGrip, prepFrame, restHand, sampleAt, standingOn, timeline, type BarGeo, type Beat } from "./common";
import { drinkKind as levelKind } from "../../../fx/props/bar";
import type { Stopped } from "../types";
import { prepBeats } from "./rituals";
import { angleLerp, sample } from "../../path";
import { pivot } from "../salon/common";
import { clamp01, fadeHeld, lookTo, near, reachTo, seg, smooth, stand, step } from "../private/util";

const plans = new Map<string, { beats: Beat[]; prep: number }>();

function planOf(g: BarGeo, d: Drink): { beats: Beat[]; prep: number } {
  const key = `${g.s.id}:${d.id}`;
  const hit = plans.get(key);
  if (hit && hit.beats.length) return hit;
  const beats = prepBeats(g, d);
  const p = { beats, prep: timeline(beats).total };
  plans.set(key, p);
  return p;
}

const SHAPE: BarGeo = (() => {
  const zero = (): Vec3 => [0, 0, 0];
  const root = () => ({ p: { x: 0, y: 0 }, heading: 0 });
  return {
    s: { model: zero, stand: { x: 0, y: 0 }, look: 0 } as unknown as BarGeo["s"],
    H: BAR.counterH,
    station: zero,
    under: zero,
    counter: root,
    slot: (n: number, kind: string) => ({ at: zero(), root: root(), index: n, kind }),
    seat: { x: 0, y: 0, heading: 0, height: BAR.stool.seat },
    front: 0,
    aside: { x: 0, y: 0 },
    guest: zero(),
    path: [],
    shelf: null,
  };
})();

export function shapeBeats(d: Drink): Beat[] {
  return prepBeats(SHAPE, d);
}

export function prepSeconds(d: Drink): number {
  return timeline(shapeBeats(d)).total;
}

export function enterSeconds(d: Drink): number {
  return prepSeconds(d) + BAR_MOVE.pick + BAR_MOVE.walk + BAR_MOVE.mount;
}

export const BAR_EXIT = BAR_MOVE.place + BAR_MOVE.rise + BAR_MOVE.back;

export const BAR_SIP = { per: 0.2, low: 0.4, away: 0.25 };

export function barLevel(t: number, cycle: number): number {
  const q = seg(t, BAR_MOVE.loopMarks);
  const done = cycle + (q.i > 4 || (q.i === 4 && q.k > BAR_SIP.away) ? 1 : 0);
  return Math.max(BAR_SIP.low, 1 - BAR_SIP.per * done);
}

export function barLeft(stopped: Stopped | null, cycle: number): number {
  return stopped?.phase === "loop" ? barLevel(stopped.t, cycle) : 1;
}

export function drinkKind(d: Drink, level = 1): string {
  return levelKind(d, level);
}

export function glassHold(f: Frame, d: Drink, hand: Vec3): Hold {
  return inHand(glassGrip(d.glass), hand, f.heading, [0, 0, 0]);
}

export function inHandHeld(f: Frame, d: Drink, h: Hold, level = 1): Held {
  return { kind: drinkKind(d, level), hand: "R", opacity: 1, at: h.at, rot: bodyRot(h, f.heading) };
}

export function mix(a: Vec3, b: Vec3, k: number): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q];
}

export function carryPoint(f: Frame): Vec3 {
  const C = BAR_MOVE.carry;
  return near(f, C.side, C.out, C.up);
}

export function putAt(g: BarGeo, d: Drink): Vec3 {
  return [g.guest[0], g.guest[1] + glassGrip(d.glass).grip[1], g.guest[2]];
}

export function restAt(g: BarGeo, d: Drink): Vec3 {
  return [g.guest[0], g.guest[1] + Math.max(glassGrip(d.glass).grip[1], BAR_MOVE.rest.hand), g.guest[2]];
}

export function onStool(g: BarGeo, t: number, turn = 1): Frame {
  const f = seated({ ...g.seat, heading: angleLerp(g.front, g.seat.heading, turn) }, t);
  const F = BAR_MOVE.feet;
  f.feet = seatFeet(F.fwd, F.spread, F.floor);
  nudge(f.body, "spine", BAR_MOVE.lean);
  return f;
}

export function sipping(g: BarGeo, d: Drink, t: number, cycle = 0): Frame {
  const f = onStool(g, t);
  const q = seg(t, BAR_MOVE.loopMarks);
  const rest = glassHold(f, d, restAt(g, d));
  const lifted = glassHold(f, d, near(f, -0.14, 0.3, 1.2));
  const lips = toFace(f, glassGrip(d.glass), BAR_LIPS[d.glass]);
  let h = rest;
  if (q.i === 1) h = mixHold(rest, lifted, smooth(q.k));
  else if (q.i === 2) h = mixHold(lifted, lips, smooth(q.k));
  else if (q.i === 3) h = lips;
  else if (q.i === 4) h = mixHold(lips, rest, smooth(q.k));
  const gaze = q.i === 0 || q.i === 5 ? Math.sin(Math.PI * q.k) : 0;
  const away = q.i === 1 ? 1 - smooth(q.k) : q.i === 4 ? smooth(q.k) : q.i === 0 || q.i === 5 ? 1 : 0;
  lookTo(f, [g.guest[0], g.guest[1] + 0.2 + gaze * 0.3, g.guest[2]], (0.5 + 0.3 * gaze) * away);
  reachTo(f, "R", h.grip, 1, { elbow: BAR_MOVE.elbowR });
  f.held = [inHandHeld(f, d, h, barLevel(t, cycle))];
  return f;
}

export const SIP_WINDOW: [number, number] = [BAR_MOVE.loopMarks[3], BAR_MOVE.loopMarks[4]];

export const BAR_SIPS = GLASSES.map((g) => DRINKS.find((d) => d.glass === g)!.id);

export function mounted(g: BarGeo, t: number, k: number): Frame {
  const S = BAR_MOVE.swivelAt;
  if (k < S) return step(stand(g.aside, g.front, t), onStool(g, t, 0), k / S);
  return onStool(g, t, smooth((k - S) / (1 - S)));
}

export function dismounted(g: BarGeo, t: number, k: number): Frame {
  const S = 1 - BAR_MOVE.swivelAt;
  if (k < S) return onStool(g, t, 1 - smooth(k / S));
  return step(onStool(g, t, 0), stand(g.aside, g.front, t), (k - S) / (1 - S));
}

function serveFrame(g: BarGeo, d: Drink, prep: number, beats: Beat[], t: number): Frame {
  const M = BAR_MOVE;
  const lt = t - prep;
  const home = g.counter(0);
  const served = sampleAt(beats, prep).glass?.at ?? g.station("serve");
  const pickAt: Vec3 = [served[0], served[1] + glassGrip(d.glass).grip[1], served[2]];
  if (lt < M.pick) {
    const f = stand(home.p, home.heading, t);
    const k = lt / M.pick;
    if (k < 0.5) {
      reachTo(f, "R", pickAt, smooth(k / 0.5), { elbow: M.elbowR });
      f.held = [standingOn(drinkKind(d), served, f.heading)];
      return f;
    }
    const p = mix(pickAt, carryPoint(f), (k - 0.5) / 0.5);
    reachTo(f, "R", p, 1, { elbow: M.elbowR });
    f.held = [inHandHeld(f, d, glassHold(f, d, p))];
    return f;
  }
  if (lt < M.pick + M.walk) {
    const path = pathOf(g.path);
    const into = sample(path, 0).heading;
    const f =
      lt < M.pick + M.turn
        ? pivot(stand(home.p, home.heading, t), home.heading, into, (lt - M.pick) / M.turn)
        : easedWalk(path, (lt - M.pick - M.turn) / (M.walk - M.turn), M.walk - M.turn, t, g.front);
    const p = carryPoint(f);
    reachTo(f, "R", p, 1, { elbow: M.elbowR });
    f.held = [inHandHeld(f, d, glassHold(f, d, p))];
    return f;
  }
  const k = clamp01((lt - M.pick - M.walk) / M.mount);
  const f = mounted(g, t, Math.min(1, k / 0.7));
  const p = mix(carryPoint(f), restAt(g, d), (k - M.settle) / (1 - M.settle));
  reachTo(f, "R", p, 1, { elbow: M.elbowR });
  f.held = [inHandHeld(f, d, glassHold(f, d, p))];
  return k >= 1 ? blend(f, sipping(g, d, 0), 1) : f;
}

function exitFrame(g: BarGeo, d: Drink, prep: number, beats: Beat[], t: number, info: Info): Frame {
  const M = BAR_MOVE;
  const altStand = stand(g.s.alt!.stand, g.front, t);
  const aside = stand(g.aside, g.front, t);
  if (info.cut) {
    const st = info.stopped;
    const sitting = !st || st.phase === "loop" || (st.phase === "enter" && st.t > prep + M.pick + M.walk + M.mount * 0.5);
    const k = clamp01(t / BAR_EXIT);
    const from = info.from ?? (sitting ? sipping(g, d, 0) : prepFrame(beats, 0));
    if (!sitting) return settle(from, stand({ x: from.x, y: from.y }, from.heading, t), k);
    const base = dismounted(g, t, k);
    const f = k < M.cutSettle ? blend(from, base, smooth(k / M.cutSettle)) : base;
    nudge(f.body, "spine", M.reachLean * Math.sin(Math.PI * clamp01(k / 0.8)));
    const h = from.hands.R;
    if (h && h.w > 1e-3) {
      const a: Vec3 = [h.p[0], h.p[1] + (from.rootY ?? 0), h.p[2]];
      reachTo(f, "R", mix(a, putAt(g, d), k / M.cutPut[0]), 1 - smooth(clamp01((k - M.cutPut[0]) / (M.cutPut[1] - M.cutPut[0]))), { elbow: h.elbow ?? M.elbowR });
    }
    f.held = from.held.map((x) => ({ ...x, opacity: x.opacity * (1 - smooth(k)) }));
    return f;
  }
  const left = barLeft(info.stopped, info.cycle);
  const glassDown = standingOn(drinkKind(d, left), g.guest, g.seat.heading);
  if (t < M.place) {
    const k = t / M.place;
    const base = blend(info.from ?? sipping(g, d, 0), onStool(g, t), smooth(Math.min(1, k * 2)));
    nudge(base.body, "spine", M.reachLean * Math.sin(Math.PI * clamp01(k / 0.9)));
    const from = info.from?.hands.R ? ([info.from.hands.R.p[0], info.from.hands.R.p[1] + (info.from.rootY ?? 0), info.from.hands.R.p[2]] as Vec3) : restAt(g, d);
    const lapHand = onStool(g, t).hands.R!;
    const p = k < 0.7 ? mix(from, putAt(g, d), k / 0.6) : mix(putAt(g, d), lapHand.p, (k - 0.7) / 0.3);
    const e = clamp01((k - 0.7) / 0.3);
    reachTo(base, "R", p, 1, { elbow: mix(M.elbowR, lapHand.elbow ?? M.elbowR, e), wrist: mix([0, 0, 0], lapHand.wrist ?? [0, 0, 0], e) });
    base.held = [k < 0.7 ? inHandHeld(base, d, glassHold(base, d, p), left) : glassDown];
    return base;
  }
  const lt = t - M.place;
  if (lt < M.rise) {
    const f = dismounted(g, t, lt / M.rise);
    f.held = [glassDown];
    return f;
  }
  const k = clamp01((lt - M.rise) / M.back);
  const f = step(aside, altStand, k);
  f.held = [{ ...glassDown, opacity: 1 - smooth(k) }];
  return f;
}

function settle(from: Frame, to: Frame, k: number): Frame {
  const q = smooth(clamp01(k));
  const f = blend(from, to, q);
  for (const side of ["L", "R"] as const) {
    const h = from.hands[side];
    if (!h || h.w <= 1e-3) continue;
    const a: Vec3 = [h.p[0], h.p[1] + (from.rootY ?? 0), h.p[2]];
    const b = restHand(to, side);
    reachTo(f, side, mix(a, b, q), h.w * (1 - smooth(clamp01((q - 0.7) / 0.3))), { elbow: h.elbow });
  }
  f.held = from.held.map((x) => ({ ...x, opacity: x.opacity * (1 - q) }));
  return f;
}

function drinkOfMove(id: string): Drink {
  const d = DRINKS.find((x) => `bar.${x.id}` === id);
  if (!d) throw new Error(`no drink for ${id}`);
  return d;
}

function barFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = barGeo(ctx);
  const d = drinkOfMove(ctx.move);
  const { beats, prep } = planOf(g, d);
  if (phase === "enter") return t < prep ? prepFrame(beats, t) : serveFrame(g, d, prep, beats, t);
  if (phase === "loop") return sipping(g, d, t, info.cycle);
  return exitFrame(g, d, prep, beats, t, info);
}

export const BAR_ALLOW = [
  { body: /^(hand|forearm)\.[LR]$/, part: /^bar\.(top|edge|tap\..*|drip|ice\..*|shaker|mixing|spoon|blender.*|garnish.*|mat|under.*)$/ },
  { body: /^(hips|thigh\.[LR]|shin\.[LR])$/, part: /^barstool\.(seat|ring|column)$/ },
  { body: /^(foot|shin)\.[LR]$/, part: /^barstool\.(ring|base)$/ },
  { body: /^(hand|forearm)\.[LR]$/, part: /^barshelf\.(bottle|tier|trim|top)$/ },
];

export function barMoves(): MoveDef[] {
  return DRINKS.map((d) => ({
    id: `bar.${d.id}`,
    group: "idle_time" as const,
    item: "bar_counter",
    held: drinkKind(d),
    enter: enterSeconds(d),
    loop: BAR_MOVE.loopMarks[BAR_MOVE.loopMarks.length - 1],
    exit: BAR_EXIT,
    stops: ["bar_counter", "bar_counter.alt"],
    facing: "free" as const,
    exitBlend: 0.1,
    allow: BAR_ALLOW,
    frame: fadeHeld(barFrame),
  }));
}

const TOOL_PART: Record<string, string[]> = {
  "bar.shaker": ["bar.shaker"],
  "bar.mixing": ["bar.mixing"],
  "bar.spoon": ["bar.spoon"],
  "bar.jug": ["bar.blender.jug"],
  "bar.scoop": ["bar.ice.scoop"],
};

export type BarShown = { out: Set<string>; bottle: number | null; pull: number; blend: number };

export function barShown(st: FxState): BarShown {
  const none: BarShown = { out: new Set(), bottle: null, pull: 0, blend: 0 };
  if (!st.move?.startsWith("bar.") || st.phase !== "enter") return none;
  const d = DRINKS.find((x) => `bar.${x.id}` === st.move);
  if (!d) return none;
  const beats = shapeBeats(d);
  if (st.t >= timeline(beats).total) return none;
  const sm = sampleAt(beats, st.t);
  const out = new Set<string>();
  for (const p of [sm.inR, sm.inL]) for (const part of TOOL_PART[p?.kind ?? ""] ?? []) out.add(part);
  const pull = sm.tag === "pull" ? smooth(sm.k) : sm.tag === "fill" ? 1 : sm.tag === "release" ? 1 - smooth(sm.k) : 0;
  return { out, bottle: sm.bottle, pull, blend: sm.tag === "blend" ? 1 : 0 };
}

function barBuild(place: Parameters<NonNullable<Kit["build"]>>[0]) {
  const inner = buildModel(place);
  const decor = decorPlacements().filter((d) => (d.kind === "bar rafi" || d.kind === "bar taburesi") && Math.hypot(d.x - place.x, d.z - place.z) < 4);
  return { model: inner, extras: decor.map((d) => placed(d)), owners: decor.map((d) => d.id) };
}

function barFx(live: Live) {
  const parts = new Map<string, THREE.Object3D[]>();
  for (const name of Object.values(TOOL_PART).flat()) parts.set(name, live.parts(name));
  const handle = live.part("bar.tap.handle");
  const jug = live.parts("bar.blender.jug");
  const jugY = jug.map((j) => j.position.y);
  const bottles: THREE.Object3D[] = [];
  for (const e of live.extras) e.traverse((o) => o.name === "barshelf.bottle" && bottles.push(o));
  const slots = geoOf(spot(live.id)).shelf ? bottles : [];
  return (st: FxState) => {
    const v = barShown(st);
    for (const [name, list] of parts) for (const o of list) o.visible = !v.out.has(name);
    if (handle) handle.rotation.x = -0.45 * v.pull;
    jug.forEach((j, i) => (j.position.y = jugY[i] + (v.blend ? Math.sin(st.time * 60) * 0.002 : 0)));
    slots.forEach((b, i) => (b.visible = v.bottle !== i));
  };
}

export const BAR_KIT: Kit = { kind: "bar_counter", moves: barMoves(), fx: barFx, build: barBuild };
