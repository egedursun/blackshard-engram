import type { Vec3 } from "../../../character/pose";
import { COUNTER, FRIDGE_STUDIO, FRYER_UNIT, OVEN, PANTRY, SINK, STOVE, TOP } from "../../../items/mutfak/dims";
import { BAR_BOTTLE } from "../../../items/bar";
import { DRAIN_STEPS, drainKind } from "../../../fx/props/beverages";
import type { Frame, Held } from "../../frame";
import { smooth } from "../../sequence";
import { bump, clamp01, held, lerp3 } from "../kit";
import { levelProps } from "../drinks/level";
import { origin, plantStep, posed } from "../corridor/common";
import { hold, lookAt } from "../plant/common";
import { bow } from "../salon/common";
import type { Origin } from "../types";
import { BOARD_SCALE, BOARD_TOP, FLOOR, L, lidHeld, raw, PAN_SCALE, POT_SCALE, basketFloor, basketGrip, basketRest, boardAt, bowlAt, burner, dishHeld, drawScene, food, frontZ, loadHeld, oilAt, place, plateAt, stationYaw, trayAt, trayHeld, vesselFor, vesselHeld, type Sc, type Scene } from "./scene";

export type StepFrame = (sc: Sc, t: number, s: Scene, o: Origin, here: string) => Frame;

export type StepDef = { id: string; dur: number; frame: StepFrame };

const ease = (t: number, a: number, b: number) => smooth(clamp01((t - a) / Math.max(1e-6, b - a)));
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const up = (a: Vec3, y: number): Vec3 => [a[0], a[1] + y, a[2]];
const rel = (f: Pick<Frame, "heading">, p: Vec3, dx: number, dy: number, dz: number): Vec3 => [p[0] - Math.cos(f.heading) * dx + Math.sin(f.heading) * dz, p[1] + dy, p[2] + Math.sin(f.heading) * dx + Math.cos(f.heading) * dz];
const S = (x: number, y: number, z: number) => L("studio_stove", x, y, z);
const FR = (x: number, y: number, z: number) => L("fryer", x, y, z);

export function fryerKnob(): Vec3 {
  const U = FRYER_UNIT;
  return FR(U.x - 0.11, TOP + U.body.y + U.h + 0.07, U.body.z + U.d / 2 - U.panel.d / 2);
}

function base(o: Origin, t: number, lean: number): Frame {
  const f = posed(o, t);
  return lean > 0 ? bow(f, lean) : f;
}

function finish(f: Frame, items: Held[]): Frame {
  f.held = [...f.held, ...items];
  return f;
}

const board = () => up(boardAt("counter"), BOARD_TOP);

type Pourer = { tip: Vec3; grip: Vec3; scale: number };

export const POURERS: Record<string, Pourer> = {
  "bar.bottle": { tip: [0, BAR_BOTTLE.lip, 0], grip: [0, BAR_BOTTLE.body * 0.55, 0], scale: 1 },
  "bev.jug": { tip: [0.0306, 0.11, 0], grip: [-0.044, 0.06, 0], scale: 1.6 },
};
// The jug at every level it drains to (beverages.ts drainKind) pours from the same spout.
for (let n = 1; n < DRAIN_STEPS; n++) POURERS[drainKind("bev.jug", n / DRAIN_STEPS)] = POURERS["bev.jug"];

// How much of the jug the pot's water takes.
const JUG_POURED = 0.6;

export const POUR_TILT = 2.1;

export function pourPose(kind: string, center: Vec3, side: Vec3, lift: number, tilt: number): { base: Vec3; grip: Vec3; tip: Vec3; yaw: number; scale: number } {
  const P = POURERS[kind];
  const k = P.scale;
  const yaw = Math.atan2(side[2], -side[0]);
  const turn = (v: Vec3, a: number): Vec3 => {
    const x1 = v[0] * Math.cos(-a) - v[1] * Math.sin(-a);
    const y1 = v[0] * Math.sin(-a) + v[1] * Math.cos(-a);
    return [(x1 * Math.cos(yaw) + v[2] * Math.sin(yaw)) * k, y1 * k, (-x1 * Math.sin(yaw) + v[2] * Math.cos(yaw)) * k];
  };
  const reach = turn([P.tip[0] - P.grip[0], P.tip[1] - P.grip[1], P.tip[2] - P.grip[2]], POUR_TILT);
  const grip: Vec3 = [center[0] - reach[0], center[1] + lift - reach[1], center[2] - reach[2]];
  const g0 = turn(P.grip, tilt);
  const base: Vec3 = [grip[0] - g0[0], grip[1] - g0[1], grip[2] - g0[2]];
  const t0 = turn(P.tip, tilt);
  return { base, grip, tip: [base[0] + t0[0], base[1] + t0[1], base[2] + t0[2]], yaw, scale: k };
}

function pourHeld(f: Frame, kind: string, p: ReturnType<typeof pourPose>, tilt: number, opacity: number): Held {
  return place(f, kind, p.base, p.yaw, { rot: [0, 0, -tilt], scale: p.scale, opacity });
}

function stream(f: Frame, from: Vec3, toY: number, tint: string, opacity: number): Held[] {
  const h = from[1] - toY;
  if (h <= 0.01 || opacity <= 0.01) return [];
  const s = 0.08;
  return [place(f, "cook.liquid", [from[0], toY, from[2]], f.heading, { tint, scale: s, stretch: h / (0.006 * s), opacity })];
}

const rightOf = (o: Origin): Vec3 => [-Math.cos(o.heading), 0, Math.sin(o.heading)];
const KNIFE = (_f: Frame, opacity = 1): Held => held("meal.knife", "R", opacity, { rot: [-0.5, -0.25, Math.PI / 2], scale: 1.45 });
const cy = () => stationYaw("studio_counter");

function chopAt(f: Frame, top: Vec3, t: number, rate: number, w: number): void {
  const k = Math.abs(Math.sin(t * Math.PI * rate)) * 0.045;
  hold(f, "R", [top[0], top[1] + 0.07 + k, top[2]], w, [-1, -0.6, -0.1]);
}

export const TAKE = { open: [0.1, 0.6], close: [3.45, 4.05], reach: [0.55, 2.3], step: 0.13, stepIn: [0.62, 1.05], stepOut: [2.4, 2.83] };

function stepIn(o: Origin, t: number, by: number, toward: Vec3): Frame {
  if (by <= 0) return posed(o, t);
  const dx = toward[0] - o.x;
  const dz = toward[2] - o.y;
  const n = Math.hypot(dx, dz) || 1;
  const near = origin(o.x + (dx / n) * by, o.y + (dz / n) * by, o.heading);
  const k = (a: number, b: number) => clamp01((t - a) / (b - a));
  if (t < TAKE.stepIn[0] || t >= TAKE.stepOut[1]) return posed(o, t);
  if (t < TAKE.stepIn[1]) return plantStep(posed(o, t), posed(near, t), k(TAKE.stepIn[0], TAKE.stepIn[1]));
  if (t < TAKE.stepOut[0]) return posed(near, t);
  return plantStep(posed(near, t), posed(o, t), k(TAKE.stepOut[0], TAKE.stepOut[1]));
}

export function takeShelf(src: string): Vec3 {
  const sp = raw(src);
  return src === "studio_pantry" ? sp.model(PANTRY.take.x, PANTRY.take.y + 0.04, frontZ(sp) - PANTRY.take.depth) : sp.model(0.04, FRIDGE_STUDIO.take.y + 0.04, frontZ(sp) - FRIDGE_STUDIO.take.depth);
}

const take: StepFrame = (sc, t, s, o) => {
  const D = 3.6;
  const src = sc.dish.source;
  const lean = (src === "studio_pantry" ? 0.22 : 0.32) * bump(t, 0.6, 2.4, 1.0);
  const shelf = takeShelf(src);
  const g = stepIn(o, t, src === "studio_pantry" ? TAKE.step : 0, shelf);
  const f = lean > 0 ? bow(g, lean) : g;
  const chestL: Vec3 = rel(f, f.hands.L?.p ?? [o.x, 1.0, o.y], 0, 0, 0);
  const reach = bump(t, TAKE.reach[0], TAKE.reach[1], 0.8);
  hold(f, "R", shelf, reach);
  hold(f, "L", lerp3(up(shelf, -0.02), add([o.x + Math.sin(o.heading) * 0.22, 1.0, o.y + Math.cos(o.heading) * 0.22], [Math.cos(o.heading) * 0.12, 0, -Math.sin(o.heading) * 0.12]), ease(t, 1.6, 2.6)), ease(t, 1.1, 1.6));
  lookAt(f, shelf, 0.8 * (1 - ease(t, 2.8, D)));
  const carry: Vec3 = [o.x + Math.sin(o.heading) * 0.22, 1.0, o.y + Math.cos(o.heading) * 0.22];
  const side: Vec3 = [Math.cos(o.heading) * 0.12, 0, -Math.sin(o.heading) * 0.12];
  const at = lerp3(shelf, carry, ease(t, 1.6, 2.6));
  void chestL;
  if (t > 1.2) finish(f, food(f, sc, "cook.whole", up(at, -0.04), o.heading, ease(t, 1.2, 1.5), 0.75, 0.04));
  const home: Vec3 = [carry[0] - side[0], carry[1], carry[2] - side[2]];
  if (t > 1.6) hold(f, "R", lerp3(shelf, home, ease(t, 1.6, 2.6)), Math.max(reach, ease(t, 1.6, 2.2)));
  return finish(f, drawScene(f, sc, s));
};

export const WASH = { on: [0.25, 0.55], off: [2.65, 2.95] };

export function streamAt(y: number): Vec3 {
  return L("studio_sink", SINK.tap.x, y, SINK.tap.z + SINK.tap.reach);
}

const wash: StepFrame = (sc, t, s, o) => {
  const f = base(o, t, 0.3 * bump(t, 0.2, 3.2, 2.2));
  const lever = L("studio_sink", SINK.tap.x + 0.05, TOP + 0.025 + SINK.tap.h * 0.62, SINK.tap.z + 0.08);
  const pull = bump(t, 0.05, 0.75, 0.3) + bump(t, 2.5, 3.2, 0.3);
  const under = streamAt(TOP + 0.13);
  const carry: Vec3 = [o.x + Math.sin(o.heading) * 0.3, 1.0, o.y + Math.cos(o.heading) * 0.3];
  const into = ease(t, 0.4, 1.0) * (1 - ease(t, 2.7, 3.3));
  const turn = Math.sin(t * 5) * 0.025 * bump(t, 1.0, 2.6, 1.2);
  const item = lerp3(carry, [under[0] + turn, under[1], under[2]], into);
  const side = (k: number): Vec3 => rel(f, item, k * 0.05, 0.02, -0.02);
  hold(f, "L", side(-1), ease(t, 0, 0.3));
  hold(f, "R", pull > 0.01 ? lerp3(side(1), lever, Math.min(1, pull)) : side(1), ease(t, 0, 0.3));
  lookAt(f, under, 0.85);
  return finish(f, [...food(f, sc, "cook.whole", up(item, -0.03), o.heading + t * 0.6, 1, 0.75, 0.035), ...drawScene(f, sc, s)]);
};

const setDown: StepFrame = (sc, t, s, o) => {
  const f = base(o, t, 0.42 * bump(t, 0, 2.4, 1.6));
  const dough = sc.method === "dough";
  const target = rel(f, dough ? up(bowlAt(), 0.03) : board(), 0, 0.06, -0.07);
  const carry: Vec3 = [o.x + Math.sin(o.heading) * 0.28, 1.02, o.y + Math.cos(o.heading) * 0.28];
  const k = ease(t, 0.3, 1.5);
  const at = up(lerp3(carry, target, k), 0.08 * Math.sin(Math.PI * k));
  const right: Vec3 = [-Math.cos(o.heading) * 0.07, 0, Math.sin(o.heading) * 0.07];
  hold(f, "L", up(add(at, [-right[0], 0, -right[2]]), 0.03), 1 - ease(t, 1.6, 2.3));
  hold(f, "R", up(add(at, right), 0.03), 1 - ease(t, 1.6, 2.3));
  lookAt(f, target, 0.8);
  const items: Held[] = [];
  const cyv = cy();
  if (dough) {
    items.push(place(f, "cook.deep_bowl", bowlAt(), cyv, { opacity: ease(t, 0, 0.4) }));
    items.push(...food(f, sc, "cook.whole", up(at, -0.02), o.heading, 1 - ease(t, 1.1, 1.7), 0.75, 0.04));
    items.push(place(f, "cook.liquid", up(bowlAt(), FLOOR["cook.deep_bowl"] + 0.0005), cyv, { tint: sc.colors[0], opacity: ease(t, 1.3, 1.8), scale: 0.9 }));
  } else {
    items.push(place(f, "cook.board", boardAt("counter"), cyv, { scale: BOARD_SCALE, opacity: ease(t, 0, 0.4) }));
    items.push(...food(f, sc, "cook.whole", up(at, -0.02), t < 1.5 ? o.heading : cyv, 1, 0.9, 0.05));
  }
  return finish(f, [...items, ...drawScene(f, sc, s)]);
};

const chop: StepFrame = (sc, t, s, o) => {
  const D = 4.0;
  const f = base(o, t, 0.32);
  const top = board();
  const work = bump(t, 0.2, D - 0.2, D - 1.6);
  chopAt(f, rel(f, top, 0.03, 0, 0), t, 3.2, work);
  hold(f, "L", rel(f, top, -0.07, 0.05, -0.04), work, [0.9, -0.7, -0.2]);
  lookAt(f, top, 0.9);
  const k = ease(t, 0.6, D - 0.6);
  const items: Held[] = [KNIFE(f, Math.max(work, 0.001)), ...loadHeld(f, sc, "whole", top, cy(), 1 - k), ...loadHeld(f, sc, "bits", top, cy(), k)];
  return finish(f, [...items, ...drawScene(f, sc, { ...s, board: s.board ? { ...s.board, load: null } : null })]);
};

const vesselOn: StepFrame = (sc, t, s, o) => {
  const f = base(o, t, 0.2 * bump(t, 0.2, 3.2, 2));
  const kind = vesselFor(sc);
  const at = burner();
  const from: Vec3 = [o.x + Math.sin(o.heading) * 0.3 + Math.cos(o.heading) * 0.14, 1.0, o.y + Math.cos(o.heading) * 0.3 - Math.sin(o.heading) * 0.14];
  const k = ease(t, 0.3, 1.4);
  const pos = lerp3(from, at, k);
  hold(f, "L", up(pos, 0.06), ease(t, 0, 0.4) * (1 - ease(t, 1.4, 1.9)));
  const knob = S(-0.135, STOVE.knob.y, frontZ(raw("studio_stove")) + 0.03);
  const pk = sc.method === "pot" ? "bev.jug" : "bar.bottle";
  const tilt = 0.25 + (POUR_TILT - 0.25) * ease(t, 2.45, 2.85) * (1 - ease(t, 3.05, 3.35));
  const pp = pourPose(pk, at, rightOf(o), 0.12, tilt);
  const turn = bump(t, 1.3, 2.4, 0.3);
  const pour = bump(t, 2.1, 3.4, 0.3);
  hold(f, "R", lerp3(knob, pp.grip, ease(t, 2.0, 2.6)), Math.max(turn, pour), [-1, -0.7, -0.2]);
  lookAt(f, at, 0.85);
  const load = sc.method === "pot" ? "water" : "oil";
  const v = { kind, load, lid: false } as NonNullable<Scene["vessel"]>;
  const items: Held[] = [];
  if (k < 1) items.push(place(f, kind, pos, cy(), { scale: kind === "cook.pot" ? POT_SCALE : kind === "cook.pan" ? PAN_SCALE : 1 }));
  else items.push(...vesselHeld(f, sc, v, at, cy(), 0, 0, ease(t, 2.4, 3.3)));
  // The jug's own water goes down while it pours (the bottle's oil does not show): evenly over the whole stream, the
  // jug's levels on either side of it cross-faded (drinks/level.ts levelProps). Stepped through its levels in 0.35 s,
  // each level's jug came and went at full opacity in two or three frames (the snaps gate's prop pop).
  const left = 1 - JUG_POURED * clamp01((t - 2.75) / 0.5);
  const shown = pk === "bev.jug" ? levelProps(left, DRAIN_STEPS, (l) => drainKind(pk, l)) : [{ kind: pk, opacity: 1 }];
  if (pour > 0) for (const x of shown) items.push({ ...pourHeld(f, x.kind, pp, tilt, pour * x.opacity), ...("blend" in x && x.blend ? { blend: x.blend } : {}) });
  items.push(...stream(f, pp.tip, at[1] + 0.02, load === "water" ? "#bfd9e6" : "#e2b542", ease(t, 2.75, 2.85) * (1 - ease(t, 3.05, 3.25))));
  return finish(f, [...items, ...drawScene(f, sc, { ...s, vessel: null })]);
};

const pour: StepFrame = (sc, t, s, o, here) => {
  const f = base(o, t, 0.22);
  if (sc.method === "prep") {
    const toast = s.board?.load === "toast";
    const bowl = toast ? board() : up(bowlAt(), 0.04);
    const k = bump(t, 0.3, 2.7, 1.2);
    const tilt = 0.25 + (POUR_TILT - 0.25) * ease(t, 0.9, 1.3) * (1 - ease(t, 2.1, 2.5));
    const pp = pourPose("bar.bottle", bowl, rightOf(o), 0.14, tilt);
    hold(f, "R", pp.grip, k);
    hold(f, "L", rel(f, bowl, -0.1, toast ? 0.02 : 0.08, 0.02), k * 0.8);
    lookAt(f, bowl, 0.85);
    const tint = sc.colors[sc.colors.length - 1];
    const drip = place(f, "cook.liquid", up(bowlAt(), FLOOR["cook.deep_bowl"] + 0.0005), cy(), { tint, opacity: ease(t, 1.3, 2.2) * 0.7, scale: 0.6 });
    return finish(f, [pourHeld(f, "bar.bottle", pp, tilt, k), ...stream(f, pp.tip, bowl[1] + 0.01, tint, ease(t, 1.25, 1.35) * (1 - ease(t, 2.0, 2.1))), ...(toast ? [] : [drip]), ...drawScene(f, sc, s)]);
  }
  void here;
  const at = burner();
  const tilt = bump(t, 0.6, 2.6, 0.9);
  const brd = rel(f, at, 0.06, 0.12 + 0.05 * tilt, -0.1);
  hold(f, "L", rel(f, brd, -0.1, 0, 0), ease(t, 0, 0.5) * (1 - ease(t, 2.4, 3.0)));
  hold(f, "R", rel(f, brd, 0.1, 0, 0), ease(t, 0, 0.5) * (1 - ease(t, 2.4, 3.0)));
  lookAt(f, at, 0.9);
  const k = ease(t, 0.9, 2.3);
  const v = s.vessel ?? { kind: vesselFor(sc), load: "oil", lid: false };
  const items: Held[] = [
    place(f, "cook.board", brd, cy(), { scale: BOARD_SCALE, rot: [tilt * 0.7, 0, 0], opacity: 1 - ease(t, 2.6, 3.0) }),
    ...loadHeld(f, sc, "bits", up(brd, BOARD_TOP), cy(), 1 - k),
    ...vesselHeld(f, sc, { ...v, load: k > 0.15 ? "raw" : v.load }, at, cy()),
  ];
  if (v.kind !== "cook.pot" && k > 0.15) items.push(place(f, "cook.liquid", [at[0], at[1] + 0.016, at[2]], cy(), { tint: "#e2b542", scale: 1.1, opacity: 0.7 * (1 - ease(t, 0.9, 2.0)) }));
  return finish(f, [...items, ...drawScene(f, sc, { ...s, vessel: null, board: null })]);
};

function stirIn(_sc: Sc, t: number, _s: Scene, o: Origin, tool: string, center: Vec3, r: number, D: number): Frame {
  const f = base(o, t, 0.24);
  const w = bump(t, 0.1, D - 0.1, D - 1.6);
  const a = t * Math.PI * 2 * 0.9;
  hold(f, "R", [center[0] + Math.cos(a) * r, center[1] + 0.09, center[2] + Math.sin(a) * r], w, [-1, -0.6, -0.2]);
  hold(f, "L", rel(f, center, -0.16, 0.02, 0.06), w * 0.8);
  lookAt(f, center, 0.9);
  return finish(f, [held(tool, "R", w, { rot: [0.5, 0, 0], scale: tool === "cook.spoon" ? 1.5 : 1 })]);
}

const stir: StepFrame = (sc, t, s, o) => {
  const D = 4.0;
  if (sc.method === "prep") {
    const bowl = bowlAt();
    const f = stirIn(sc, t, s, o, "cook.whisk", up(bowl, 0.04), 0.035, D);
    const fromBoard = !s.bowl;
    const k = fromBoard ? ease(t, 0.2, 1.4) : 1;
    const items: Held[] = [];
    if (fromBoard) items.push(...loadHeld(f, sc, "bits", board(), cy(), 1 - k));
    items.push(place(f, "cook.deep_bowl", bowl, cy()));
    items.push(...food(f, sc, "cook.bits", up(bowl, FLOOR["cook.deep_bowl"] + 0.0005 + (s.bowl === "mix" ? 0.006 : 0)), cy() + t * 0.8, k, 1.25, 0.035));
    if (s.bowl === "mix") items.push(place(f, "cook.liquid", up(bowl, FLOOR["cook.deep_bowl"] + 0.0005), cy(), { tint: sc.colors[sc.colors.length - 1], scale: 0.8, opacity: 0.6 * ease(t, 0.5, 2.5) }));
    return finish(f, [...items, ...drawScene(f, sc, { ...s, bowl: null, board: s.board ? { ...s.board, load: null } : null })]);
  }
  const at = burner();
  const v = s.vessel ?? { kind: vesselFor(sc), load: "raw", lid: false };
  const f = stirIn(sc, t, s, o, "cook.spoon", up(at, 0.02), 0.04, D);
  const k = ease(t, 0.5, D);
  return finish(f, [...vesselHeld(f, sc, { ...v, load: k > 0.5 ? "cooking" : v.load }, at, cy()), ...drawScene(f, sc, { ...s, vessel: null })]);
};

const flip: StepFrame = (sc, t, s, o) => {
  const D = 4.0;
  const f = base(o, t, 0.2);
  const at = burner();
  const v = s.vessel ?? { kind: vesselFor(sc), load: "raw", lid: false };
  if (sc.method === "grill") {
    const w = bump(t, 0.2, D - 0.2, D - 1.6);
    const reach = add(at, [0.03, 0.12 + 0.06 * bump(t, 1.2, 2.6), 0]);
    hold(f, "R", reach, w, [-1, -0.6, -0.2]);
    hold(f, "L", S(-0.4, TOP + 0.05, 0.25), w * 0.6);
    lookAt(f, at, 0.9);
    const pop = bump(t, 1.2, 2.6);
    const items: Held[] = [held("cook.tongs", "R", w, { rot: [0.9, 0, 0] }), ...vesselHeld(f, sc, { ...v, load: "cooking" }, at, cy())];
    const top = items.slice(2);
    for (const h of top) if (h.at) h.at = [h.at[0], h.at[1] + pop * 0.06, h.at[2]];
    return finish(f, [...items, ...drawScene(f, sc, { ...s, vessel: null })]);
  }
  const lift = bump(t, 0.6, 3.2, 1.6);
  const toss = Math.max(0, Math.sin(clamp01((t - 1.6) / 0.8) * Math.PI));
  const handle = add(at, [-0.2 * Math.cos(o.heading) * 0 + 0.0, 0.05 + 0.08 * lift, 0.12]);
  hold(f, "L", handle, (0.4 + 0.6 * ease(t, 0.3, 0.9)) * ease(t, 0, 0.5) * (1 - ease(t, 3.4, 3.95)), [0.9, -0.7, -0.2]);
  hold(f, "R", S(0.2, TOP + 0.08, 0.3), 0.5 * ease(t, 0, 0.5) * (1 - ease(t, 3.4, 3.95)));
  lookAt(f, at, 0.9);
  const items = vesselHeld(f, sc, { ...v, load: "cooking" }, at, cy(), -0.25 * toss, 0.08 * lift);
  for (const h of items.slice(1)) if (h.at) h.at = [h.at[0], h.at[1] + toss * 0.12, h.at[2]];
  return finish(f, [...items, ...drawScene(f, sc, { ...s, vessel: null })]);
};

const knob: StepFrame = (sc, t, s, o) => {
  const fry = sc.method === "fry";
  const f = base(o, t, fry ? 0 : 0.15);
  const p = fry ? fryerKnob() : S(-0.135, STOVE.knob.y, frontZ(raw("studio_stove")) + 0.03);
  const w = bump(t, 0.1, 2.2, 0.2);
  hold(f, "R", p, w);
  lookAt(f, fry ? oilAt() : burner(), 0.8);
  const next = fry ? { ...s } : { ...s, vessel: s.vessel ? { ...s.vessel, load: ease(t, 0.9, 1.6) > 0.5 ? ("cooked" as const) : s.vessel.load } : null };
  return finish(f, drawScene(f, sc, next));
};

const stirWait: StepFrame = (sc, t, s, o) => {
  const D = 5.0;
  const at = burner();
  const v = s.vessel ?? { kind: "cook.pot" as const, load: "raw" as const, lid: false };
  if (t < 2.0) {
    const f = stirIn(sc, t, s, o, "cook.ladle", up(at, 0.05), 0.04, 2.0);
    return finish(f, [...vesselHeld(f, sc, { ...v, load: "cooking" }, at, cy()), ...drawScene(f, sc, { ...s, vessel: null })]);
  }
  const f = base(o, t, 0.12 * (1 - ease(t, 3.0, 3.6)));
  const lid = ease(t, 2.4, 3.0);
  hold(f, "L", up(lerp3(rel(f, at, 0, 0, 0.3), [at[0], at[1] + FLOOR.rim, at[2]], lid), 0.03 + 0.04 * Math.sin(Math.PI * lid)), ease(t, 2.0, 2.5) * (1 - ease(t, 2.9, 3.4)));
  lookAt(f, at, 0.7);
  const boil = bump(t, 3.0, D, 1.4);
  const items = vesselHeld(f, sc, { ...v, load: "cooking", lid: false }, at, cy());
  const rest = up(rel(f, at, 0, 0, 0.3), 0.004);
  const lidAt = lerp3(rest, [at[0], at[1] + FLOOR.rim + boil * 0.003 * Math.max(0, Math.sin(t * 20)), at[2]], lid);
  items.push(...lidHeld(f, up(lidAt, 0.004 * Math.sin(Math.PI * lid) * 10), cy()));
  return finish(f, [...items, ...drawScene(f, sc, { ...s, vessel: null })]);
};

const ladle: StepFrame = (sc, t, s, o) => {
  const f = base(o, t, 0.24);
  const at = burner();
  const plate = plateAt("stove");
  const scoop = ease(t, 0.3, 1.4);
  const over = ease(t, 1.4, 2.4);
  const tip = lerp3(up(at, 0.08), up(plate, 0.12), over);
  hold(f, "R", up(tip, 0.1), bump(t, 0.1, 3.4, 2.6));
  hold(f, "L", rel(f, plate, -0.08, 0.03, 0.05), ease(t, 1.0, 1.6) * (1 - ease(t, 3.0, 3.5)));
  lookAt(f, tip, 0.85);
  const v = s.vessel ?? { kind: "cook.pot" as const, load: "cooked" as const, lid: false };
  void scoop;
  return finish(f, [held("cook.ladle", "R", bump(t, 0.1, 3.4, 2.6), { rot: [0.6, 0, 0] }), dishHeld(f, sc, plate, cy(), ease(t, 0.2, 0.6) * 1), ...vesselHeld(f, sc, v, at, cy()), ...drawScene(f, sc, { ...s, vessel: null, plate: null })]);
};

const arrange: StepFrame = (sc, t, s, o) => {
  const D = 4.0;
  const f = base(o, t, 0.3);
  const k = ease(t, 0.4, D - 0.4);
  const hop = Math.abs(Math.sin(t * Math.PI * 1.4)) * 0.05;
  if (sc.method === "grill") {
    const at = burner();
    const brd = boardAt("stove");
    hold(f, "R", lerp3(up(brd, 0.05 + hop), up(at, 0.05 + hop), 0.5 - 0.5 * Math.cos(t * Math.PI * 1.4)), bump(t, 0.2, D - 0.2, D - 1.6));
    hold(f, "L", rel(f, brd, -0.04, 0.02, 0.02), 0.8);
    lookAt(f, at, 0.9);
    const v = s.vessel ?? { kind: "cook.grill_pan" as const, load: "oil" as const, lid: false };
    const lumps = sc.dish.id === "kebab" ? "skewers" : "shaped";
    return finish(f, [place(f, "cook.board", brd, cy(), { scale: BOARD_SCALE, opacity: 1 - ease(t, D - 0.5, D) }), ...loadHeld(f, sc, lumps, up(brd, BOARD_TOP), cy(), 1 - k), ...vesselHeld(f, sc, { ...v, load: "oil" }, at, cy()), ...loadHeld(f, sc, lumps, up(at, FLOOR["cook.grill_pan"]), cy(), k), ...drawScene(f, sc, { ...s, vessel: null, board: null })]);
  }
  const top = board();
  if (sc.method === "oven") {
    const tray = trayAt("counter");
    hold(f, "R", lerp3(up(top, 0.05 + hop), up(tray, 0.05 + hop), 0.5 - 0.5 * Math.cos(t * Math.PI * 1.6)), bump(t, 0.2, D - 0.2, D - 1.6));
    hold(f, "L", rel(f, tray, -0.1, 0.02, 0.05), 0.8);
    lookAt(f, tray, 0.9);
    return finish(f, [...trayHeld(f, sc, "raw", tray, cy(), ease(t, 0, 0.4)), ...loadHeld(f, sc, "bits", top, cy(), 1 - k), ...drawScene(f, sc, { ...s, board: s.board ? { ...s.board, load: null } : null, tray: null })]);
  }
  hold(f, "R", up(rel(f, top, 0.04 * Math.sin(t * 3), 0, 0), 0.05 + hop), bump(t, 0.2, D - 0.2, D - 1.6));
  hold(f, "L", rel(f, top, -0.1, 0.03, 0.04), 0.8);
  lookAt(f, top, 0.9);
  const before = sc.method === "wrap" ? "sheet" : "bits";
  const after = sc.method === "wrap" ? "filled" : "toast";
  return finish(f, [...loadHeld(f, sc, before, top, cy(), 1 - k), ...loadHeld(f, sc, after, top, cy(), k), ...drawScene(f, sc, { ...s, board: s.board ? { ...s.board, load: null } : null })]);
};

const ovenIn: StepFrame = (sc, t, s, o) => {
  const f = base(o, t, 0.12 * bump(t, 1.4, 3.2, 0.8));
  const open = 1.35 * smooth(clamp01(bump(t, 0.3, 3.3, 1.8)));
  const r = OVEN.door.h - 0.05;
  const handle = raw("studio_oven").model(0, OVEN.hinge + r * Math.cos(open), frontZ(raw("studio_oven")) + 0.11 + r * Math.sin(open));
  hold(f, "L", handle, bump(t, 0.1, 1.5, 0.4));
  const carry: Vec3 = [o.x + Math.sin(o.heading) * 0.3, 1.0, o.y + Math.cos(o.heading) * 0.3];
  const at = lerp3(carry, trayAt("oven"), ease(t, 1.2, 2.6));
  hold(f, "R", up(at, 0.03), 1 - ease(t, 2.5, 3.0));
  lookAt(f, trayAt("oven"), 0.85);
  return finish(f, [held("cook.oven_mitt", "R", 1 - ease(t, 3.0, 3.6), { rot: [0, 0, 0] }), ...trayHeld(f, sc, "raw", at, cy()), ...drawScene(f, sc, { ...s, tray: null, board: null })]);
};

const watch: StepFrame = (sc, t, s, o) => {
  const D = 4.4;
  const f = base(o, t, 0.35 * bump(t, 0.3, D - 0.3, D - 1.6));
  const glass = raw("studio_oven").model(0, OVEN.cavity.y + 0.15, frontZ(raw("studio_oven")));
  lookAt(f, glass, 0.95);
  hold(f, "L", rel(f, glass, 0, -0.3, 0.32), 0.5 * bump(t, 0.6, D - 0.6, D - 2));
  return finish(f, [...trayHeld(f, sc, "baking", trayAt("oven"), cy()), ...drawScene(f, sc, { ...s, tray: null })]);
};

const ovenOut: StepFrame = (sc, t, s, o) => {
  const f = base(o, t, 0.12 * bump(t, 0.6, 2.4, 0.8));
  const inside = trayAt("oven");
  const shelf = trayAt("shelf");
  const k1 = ease(t, 0.6, 1.6);
  const k2 = ease(t, 1.6, 2.6);
  const at = k2 > 0 ? lerp3(lerp3(inside, [o.x, 1.0, o.y], 0.5), shelf, k2) : lerp3(inside, lerp3(inside, [o.x, 1.0, o.y], 0.5), k1);
  const slice = bump(t, 2.9, 4.2, 0.4);
  const cut = Math.abs(Math.sin(t * Math.PI * 2.2)) * 0.045 * slice;
  hold(f, "R", lerp3(up(at, 0.03), [shelf[0], shelf[1] + 0.11 + cut, shelf[2]], ease(t, 2.5, 3.1)), Math.max(1 - ease(t, 2.6, 3.0), slice));
  hold(f, "L", up(rel(f, at, 0.1, 0, 0), 0.03), (1 - ease(t, 2.5, 3.0)) * 0.9);
  lookAt(f, at, 0.85);
  const load = t > 3.6 ? "cut" : "cooked";
  return finish(f, [held("cook.oven_mitt", "R", 1 - ease(t, 2.7, 3.0)), ...(slice > 0 ? [KNIFE(f, slice)] : []), ...trayHeld(f, sc, load, at, cy()), ...drawScene(f, sc, { ...s, tray: null })]);
};

const shape: StepFrame = (sc, t, s, o) => {
  const D = 4.2;
  const f = base(o, t, 0.32);
  const top = board();
  const roll = Math.sin(t * 8) * 0.025 * bump(t, 0.3, D - 0.3, D - 1.6);
  hold(f, "R", rel(f, top, 0.04 + roll, 0.06, -0.04), bump(t, 0.2, D - 0.2, D - 1.6));
  hold(f, "L", rel(f, top, -0.04 - roll, 0.07, -0.04), bump(t, 0.2, D - 0.2, D - 1.6));
  lookAt(f, top, 0.9);
  const k = ease(t, 0.5, D - 0.5);
  const after = sc.dish.id === "kebab" ? "skewers" : "shaped";
  return finish(f, [...loadHeld(f, sc, "bits", top, cy(), 1 - k), ...loadHeld(f, sc, after, top, cy(), k), ...drawScene(f, sc, { ...s, board: s.board ? { ...s.board, load: null } : null })]);
};

const lift: StepFrame = (sc, t, s, o) => {
  const f = base(o, t, 0.22);
  const at = burner();
  const plate = plateAt("stove");
  const k = ease(t, 0.5, 2.4);
  const tip = lerp3(up(at, 0.06), up(plate, 0.06), (0.5 - 0.5 * Math.cos(t * Math.PI * 1.6)) * (k < 1 ? 1 : 0));
  hold(f, "R", up(tip, 0.1), bump(t, 0.2, 3.0, 2.2), [-1, -0.6, -0.2]);
  hold(f, "L", rel(f, plate, -0.1, 0.03, 0.05), 0.7);
  lookAt(f, plate, 0.85);
  const v = s.vessel ?? { kind: "cook.grill_pan" as const, load: "cooked" as const, lid: false };
  const lumps = loadHeld(f, sc, sc.dish.id === "kebab" ? "skewers" : "shaped", up(at, FLOOR["cook.grill_pan"]), cy(), 1 - k);
  return finish(f, [held("cook.tongs", "R", bump(t, 0.2, 3.0, 2.2), { rot: [0.9, 0, 0] }), ...vesselHeld(f, sc, { ...v, load: "oil" }, at, cy(), 0, 0, k), ...lumps, dishHeld(f, sc, plate, cy(), ease(t, 0.4, 2.4)), ...drawScene(f, sc, { ...s, vessel: null, plate: null })]);
};

const knead: StepFrame = (sc, t, s, o) => {
  const D = 4.4;
  const f = base(o, t, 0.34);
  const bowl = up(bowlAt(), 0.06);
  const push = Math.max(0, Math.sin(t * 5)) * 0.04;
  const w = bump(t, 0.2, D - 0.2, D - 1.6);
  hold(f, "R", rel(f, bowl, 0.04, 0.07 - push, -0.03), w);
  hold(f, "L", rel(f, bowl, -0.04, 0.07 - push * 0.6, -0.04), w);
  lookAt(f, bowl, 0.9);
  const k = ease(t, 0.4, D - 0.4);
  return finish(f, [place(f, "cook.deep_bowl", bowlAt(), cy()), place(f, "cook.liquid", up(bowlAt(), FLOOR["cook.deep_bowl"] + 0.0005), cy(), { tint: sc.colors[0], opacity: 1 - k, scale: 0.9 }), place(f, "cook.lump", up(bowlAt(), FLOOR["cook.deep_bowl"] + 0.0005), cy(), { tint: sc.colors[0], opacity: k, scale: 1.2, stretch: 1 - push * 3 }), ...drawScene(f, sc, { ...s, bowl: null })]);
};

const rollOut: StepFrame = (sc, t, s, o) => {
  const D = 4.2;
  const f = base(o, t, 0.34);
  const top = board();
  const k = ease(t, 0.5, D - 0.5);
  const roll = Math.sin(t * 4) * 0.06 * bump(t, 0.5, D - 0.3, D - 1.2);
  const pin = rel(f, top, 0, 0.05, roll);
  const w = bump(t, 0.2, D - 0.2, D - 1.6);
  hold(f, "R", rel(f, pin, 0.17, 0.0, 0), w);
  hold(f, "L", rel(f, pin, -0.17, 0.0, 0), w);
  lookAt(f, top, 0.9);
  const items: Held[] = [place(f, "cook.board", boardAt("counter"), cy(), { scale: BOARD_SCALE, opacity: ease(t, 0, 0.3) }), place(f, "cook.rolling_pin", pin, cy(), { opacity: Math.min(1, w * 3) })];
  items.push(place(f, "cook.lump", top, cy(), { tint: sc.colors[0], opacity: 1 - k, stretch: 1 - k * 0.8 }));
  items.push(place(f, "cook.sheet", top, cy(), { tint: sc.colors[0], opacity: k, scale: 0.5 + 0.5 * k }));
  const gone = 1 - ease(t, 0.1, 0.9);
  items.push(place(f, "cook.deep_bowl", bowlAt(), cy(), { opacity: gone }));
  return finish(f, [...items, ...drawScene(f, sc, { ...s, bowl: null, board: null })]);
};

const fill: StepFrame = (sc, t, s, o) => {
  const D = 4.2;
  const f = base(o, t, 0.32);
  const top = board();
  const cut = bump(t, 0.2, 1.6, 0.6);
  const spoon = bump(t, 1.6, 3.0, 0.6);
  const pinch = bump(t, 3.0, D - 0.1, 0.4);
  if (cut > 0) chopAt(f, top, t, 2.6, cut);
  if (spoon > 0) hold(f, "R", up(rel(f, top, 0.03 * Math.sin(t * 6), 0, 0), 0.07), spoon);
  if (pinch > 0) hold(f, "R", up(top, 0.04), pinch);
  hold(f, "L", rel(f, top, -0.09, 0.04, 0.03), 0.8);
  lookAt(f, top, 0.9);
  const k = ease(t, 2.9, D - 0.2);
  const items: Held[] = [...(cut > 0 ? [KNIFE(f, cut)] : []), ...(spoon > 0 ? [held("cook.spoon", "R", spoon, { rot: [0.5, 0, 0], scale: 1.4 })] : [])];
  items.push(...loadHeld(f, sc, "sheet", top, cy(), 1 - k), ...food(f, { ...sc, colors: sc.colors.slice(1) }, "cook.bits", [top[0], top[1] + 0.006, top[2]], cy(), ease(t, 1.6, 2.6) * (1 - k), 0.8, 0.03), ...loadHeld(f, sc, "shaped", top, cy(), k));
  return finish(f, [...items, ...drawScene(f, sc, { ...s, board: s.board ? { ...s.board, load: null } : null })]);
};

const fin: StepFrame = (sc, t, s, o) => {
  const D = 4.6;
  const f = base(o, t, 0.2);
  const at = burner();
  const kind = vesselFor(sc);
  const on = ease(t, 0.1, 0.9);
  const drop = ease(t, 1.0, 2.4);
  const brd = boardAt("stove");
  hold(f, "R", lerp3(up(brd, 0.05), up(at, 0.08), 0.5 - 0.5 * Math.cos(t * Math.PI * 1.8)), bump(t, 0.9, 2.6, 1.0));
  hold(f, "L", rel(f, brd, -0.04, 0.02, 0.02), 0.8 * (1 - ease(t, 2.6, 3.0)));
  const st2 = bump(t, 2.8, D - 0.1, 1.0);
  if (st2 > 0) hold(f, "R", up(rel(f, at, 0.03 * Math.cos(t * 6), 0, 0.03 * Math.sin(t * 6)), 0.1), st2);
  lookAt(f, at, 0.9);
  const v = { kind, load: kind === "cook.pot" ? "water" : "oil", lid: false } as NonNullable<Scene["vessel"]>;
  const inside: Vec3 = [at[0], at[1] + (kind === "cook.pot" ? FLOOR["cook.pot"] + 0.05 : FLOOR["cook.pan"] + 0.0005), at[2]];
  return finish(f, [...vesselHeld(f, sc, v, at, cy()).map((h) => ({ ...h, opacity: h.opacity * on })), ...food(f, sc, "cook.bits", inside, cy(), drop, 1.1, 0.035), place(f, "cook.board", brd, cy(), { scale: BOARD_SCALE, opacity: 1 - ease(t, 2.6, 3.0) }), ...loadHeld(f, sc, "shaped", up(brd, BOARD_TOP), cy(), 1 - drop), ...(st2 > 0 ? [held("cook.spoon", "R", st2, { rot: [0.5, 0, 0], scale: 1.5 })] : []), ...drawScene(f, sc, { ...s, vessel: null, board: null })]);
};

const laySheet: StepFrame = (sc, t, s, o) => {
  const D = 3.0;
  const f = base(o, t, 0.3);
  const top = board();
  const k = ease(t, 0.4, D - 0.6);
  const from = up(rel(f, top, 0, 0, 0.12), 0.12);
  const at = lerp3(from, top, k);
  hold(f, "R", rel(f, at, 0.1, 0.02, 0), ease(t, 0, 0.5) * (1 - ease(t, D - 0.6, D - 0.1)));
  hold(f, "L", rel(f, at, -0.1, 0.02, 0), ease(t, 0, 0.5) * (1 - ease(t, D - 0.6, D - 0.1)));
  lookAt(f, top, 0.9);
  return finish(f, [place(f, "cook.sheet", at, cy(), { tint: sc.colors[0], scale: 0.8 + 0.2 * k }), ...loadHeld(f, sc, "bits", rel(f, top, 0.2, 0, -0.06), cy(), 1), ...drawScene(f, sc, { ...s, board: s.board ? { ...s.board, load: null } : null })]);
};

const rollUp: StepFrame = (sc, t, s, o) => {
  const D = 3.8;
  const f = base(o, t, 0.32);
  const top = board();
  const k = ease(t, 0.4, D - 0.4);
  const front = rel(f, top, 0, 0.04, 0.08 - 0.16 * k);
  hold(f, "R", rel(f, front, 0.09, 0, 0), bump(t, 0.2, D - 0.2, D - 1.6));
  hold(f, "L", rel(f, front, -0.09, 0, 0), bump(t, 0.2, D - 0.2, D - 1.6));
  lookAt(f, top, 0.9);
  return finish(f, [...loadHeld(f, sc, "filled", top, cy(), 1 - k), ...loadHeld(f, sc, "roll", top, cy(), k), ...drawScene(f, sc, { ...s, board: s.board ? { ...s.board, load: null } : null })]);
};

const slice: StepFrame = (sc, t, s, o) => {
  const D = 4.0;
  const f = base(o, t, 0.3);
  const top = board();
  const w = bump(t, 0.3, D - 0.3, D - 1.6);
  if (sc.method === "prep") {
    hold(f, "R", up(top, 0.08 + Math.abs(Math.sin(t * 6)) * 0.02), w);
    hold(f, "L", rel(f, top, -0.1, 0.03, 0.03), w * 0.8);
    lookAt(f, top, 0.9);
    return finish(f, [...loadHeld(f, sc, "toast", top, cy()), ...drawScene(f, sc, { ...s, board: s.board ? { ...s.board, load: null } : null })]);
  }
  const x = -0.08 + 0.16 * ease(t, 0.4, D - 0.4);
  chopAt(f, rel(f, top, x, 0, 0), t, 2.2, w);
  hold(f, "L", rel(f, top, x - 0.08, 0.04, 0.02), w);
  lookAt(f, top, 0.9);
  const k = ease(t, 0.8, D - 0.6);
  return finish(f, [KNIFE(f, Math.max(w, 0.001)), ...loadHeld(f, sc, "roll", top, cy(), 1 - k), ...loadHeld(f, sc, "cut", top, cy(), k), ...drawScene(f, sc, { ...s, board: s.board ? { ...s.board, load: null } : null })]);
};

const press: StepFrame = (sc, t, s, o) => {
  const D = 4.0;
  const f = base(o, t, 0.3);
  const top = board();
  const w = bump(t, 0.3, D - 0.3, D - 1.6);
  const p = Math.max(0, Math.sin(t * 3)) * 0.015;
  hold(f, "R", rel(f, top, 0.06, 0.05 - p, 0), w);
  hold(f, "L", rel(f, top, -0.06, 0.05 - p, 0), w);
  lookAt(f, top, 0.9);
  const load = sc.method === "wrap" ? "roll" : "toast";
  return finish(f, [...loadHeld(f, sc, load, top, cy()), ...drawScene(f, sc, { ...s, board: s.board ? { ...s.board, load: null } : null })]);
};

const basketDown: StepFrame = (sc, t, s, o) => {
  const D = 3.2;
  const f = base(o, t, 0.2);
  const brd = up(boardAt("fryer"), BOARD_TOP);
  const rest = basketRest();
  const oil = oilAt();
  const fillK = ease(t, 0.2, 1.4);
  const down = ease(t, 1.6, D - 0.3);
  const at = lerp3(rest, oil, down);
  hold(f, "L", rel(f, brd, 0.02, 0.04, 0), bump(t, 0.1, 1.5, 0.8));
  hold(f, "R", basketGrip(at), ease(t, 1.2, 1.6));
  lookAt(f, at, 0.9);
  return finish(f, [place(f, "cook.board", boardAt("fryer"), cy(), { scale: BOARD_SCALE, opacity: 1 - ease(t, 1.6, 2.2) }), ...loadHeld(f, sc, "bits", brd, cy(), 1 - fillK), place(f, "cook.basket", at, stationYaw("fryer")), ...food(f, sc, "cook.bits", basketFloor(at), stationYaw("fryer"), fillK, 1.1, 0.02), ...drawScene(f, sc, { ...s, board: null }, { fry: true })]);
};

const shake: StepFrame = (sc, t, s, o) => {
  const D = 3.6;
  const f = base(o, t, 0.15);
  const oil = oilAt();
  const jig = bump(t, 1.4, 2.6, 0.6) * Math.sin(t * 22) * 0.02;
  const at = up(oil, bump(t, 1.4, 2.6, 0.6) * 0.04 + jig);
  hold(f, "R", basketGrip(at), 1);
  lookAt(f, oil, 0.85 * bump(t, 0.2, D - 0.2, D - 1.6));
  return finish(f, [place(f, "cook.basket", at, stationYaw("fryer")), ...food(f, sc, "cook.bits", basketFloor(at), stationYaw("fryer"), 1, 1.1, 0.02), ...drawScene(f, sc, s, { fry: true })]);
};

const drain: StepFrame = (sc, t, s, o) => {
  const D = 3.6;
  const f = base(o, t, 0.15);
  const oil = oilAt();
  const rest = basketRest();
  const k = ease(t, 0.3, 1.2);
  const at = lerp3(oil, rest, k);
  const salt = bump(t, 1.9, D - 0.1, 0.4);
  hold(f, "R", basketGrip(at), 1 - ease(t, 1.5, 1.9));
  if (salt > 0) hold(f, "R", up(rest, 0.2 + Math.sin(t * 14) * 0.01), salt);
  lookAt(f, at, 0.85);
  const sprinkle = salt > 0 ? [place(f, "cook.bits", up(rest, 0.12 - ((t * 0.6) % 0.1)), cy(), { tint: "#f7f4ee", scale: 0.35, opacity: salt })] : [];
  return finish(f, [place(f, "cook.basket", at, stationYaw("fryer")), ...food(f, sc, "cook.bits", basketFloor(at), stationYaw("fryer"), 1, 1.1, 0.02), ...sprinkle, ...drawScene(f, sc, s, { fry: true })]);
};

function platePoint(here: string): Vec3 {
  return plateAt(here === "studio_stove" ? "stove" : here === "fryer" ? "fryer" : here === "studio_oven" ? "shelf" : "counter");
}

const plate: StepFrame = (sc, t, s, o, here) => {
  const D = 3.4;
  const f = base(o, t, 0.25);
  const p = platePoint(here);
  const k = ease(t, 0.8, 2.4);
  const src = here === "studio_stove" ? burner() : here === "fryer" ? basketRest() : here === "studio_oven" ? trayAt("shelf") : board();
  hold(f, "L", rel(f, p, -0.12, 0.04, -0.04), ease(t, 0.2, 1.6), [0.8, -1, -0.2]);
  hold(f, "R", lerp3(up(src, 0.1), up(p, 0.1), bump(t, 0.6, 2.8, 0.6)), bump(t, 0.4, D - 0.2, 1.4));
  lookAt(f, p, 0.85);
  const tool = here === "studio_stove" ? (sc.method === "grill" ? "cook.tongs" : "cook.spoon") : here === "fryer" ? "cook.tongs" : "meal.knife";
  const items: Held[] = [held(tool, "R", bump(t, 0.4, D - 0.2, 1.4), { rot: [0.6, 0, 0], scale: tool === "cook.spoon" ? 1.5 : 1 }), dishHeld(f, sc, p, cy(), Math.max(s.plate ? 1 : 0, k))];
  return finish(f, [...items, ...drawScene(f, sc, { ...s, plate: null })]);
};

const garnish: StepFrame = (sc, t, s, o, here) => {
  const D = 2.8;
  const f = base(o, t, 0.22);
  const p = platePoint(here);
  const w = bump(t, 0.1, D - 0.1, D - 1.4);
  const fingers = up(p, 0.16 + Math.sin(t * 10) * 0.01);
  hold(f, "R", fingers, w);
  hold(f, "L", rel(f, p, -0.1, 0.03, 0.06), 0.8 * (1 - ease(t, D - 0.8, D)));
  lookAt(f, p, 0.9);
  const fall = (t * 1.6) % 1;
  const herb = sc.colors.includes("#4d9a3e") ? "#4d9a3e" : sc.colors[sc.colors.length - 1];
  return finish(f, [dishHeld(f, sc, p, cy()), place(f, "cook.bits", [fingers[0], fingers[1] - 0.04 - fall * 0.08, fingers[2]], cy(), { tint: herb, scale: 0.4, opacity: w })].concat(drawScene(f, sc, { ...s, plate: null })));
};

export const STEPS: Record<string, StepDef> = {
  take: { id: "take", dur: 3.6, frame: take },
  wash: { id: "wash", dur: 3.4, frame: wash },
  set_down: { id: "set_down", dur: 2.4, frame: setDown },
  chop: { id: "chop", dur: 4.0, frame: chop },
  vessel_on: { id: "vessel_on", dur: 3.4, frame: vesselOn },
  pour: { id: "pour", dur: 3.0, frame: pour },
  stir: { id: "stir", dur: 4.0, frame: stir },
  flip: { id: "flip", dur: 4.0, frame: flip },
  knob: { id: "knob", dur: 2.2, frame: knob },
  stir_wait: { id: "stir_wait", dur: 5.0, frame: stirWait },
  ladle: { id: "ladle", dur: 3.6, frame: ladle },
  arrange: { id: "arrange", dur: 4.0, frame: arrange },
  oven_in: { id: "oven_in", dur: 3.8, frame: ovenIn },
  watch: { id: "watch", dur: 4.4, frame: watch },
  oven_out: { id: "oven_out", dur: 4.2, frame: ovenOut },
  shape: { id: "shape", dur: 4.2, frame: shape },
  lift: { id: "lift", dur: 3.2, frame: lift },
  knead: { id: "knead", dur: 4.4, frame: knead },
  roll_out: { id: "roll_out", dur: 4.2, frame: rollOut },
  fill: { id: "fill", dur: 4.2, frame: fill },
  finish: { id: "finish", dur: 4.6, frame: fin },
  lay_sheet: { id: "lay_sheet", dur: 3.0, frame: laySheet },
  roll_up: { id: "roll_up", dur: 3.8, frame: rollUp },
  slice: { id: "slice", dur: 4.0, frame: slice },
  press: { id: "press", dur: 4.0, frame: press },
  basket_down: { id: "basket_down", dur: 3.2, frame: basketDown },
  shake: { id: "shake", dur: 3.6, frame: shake },
  drain: { id: "drain", dur: 3.6, frame: drain },
  plate: { id: "plate", dur: 3.4, frame: plate },
  garnish: { id: "garnish", dur: 2.8, frame: garnish },
};

export const SHARED = ["chop", "stir", "flip"];

export { COUNTER };
