import * as THREE from "three";
import type { Vec3 } from "../../../../character/pose";
import { headingOf, rightOf } from "../../../../layout";
import { WASHER_H } from "../../../../items/private/bath";
import { basketBody } from "../../../../items/chores";
import { blend, type Frame } from "../../../frame";
import { angleLerp } from "../../../path";
import { ANKLE } from "../../../ik";
import { copiesOf, nearestOf } from "../../../spots";
import { crouchBody, nudge } from "../../../stance";
import { spotOf } from "../../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase, Spot } from "../../types";
import { bow } from "../../salon/common";
import { clamp01, fadeHeld, lookTo, near, partsNamed, pt, seg, smooth, stand, step, toCam } from "../../private/util";
import { COMMON, cutStand, glance, hump, local, mix, reachTo, routeSeconds, seamed, shown, walkBetween } from "./common";

const DRUM = { y: 0.38, hinge: 0.214, inset: 0.012, glass: 0.026, latch: [0.429, 0.019] as [number, number], push: [0.43, 0.04] as [number, number], button: [0.02, WASHER_H - 0.165, 0.004] as Vec3, mouth: 0.07 };

export const LAUNDRY = {
  loop: 3.0,
  exit: 1.4,
  depth: 1.0,
  turns: 2,
  roll: 0.16,
  nod: 0.12,
  drum: DRUM.y,
  stage: 0.9,
  watch: 0.3,
  look: [0.55, 0.85],
  view: { face: 2 },
  basketIn: 0.2,
  dipBow: 2.3,
  dipCrouch: 0.45,
  dip: { y: 0.53, spread: 0.07, ahead: 0.17 },
  carry: { y: 1.0, out: 0.3, spread: 0.11 },
  lap: { y: 0.6, out: 0.29, side: -0.05 },
  load: { side: 0.5, back: 0, crouch: 1.12, bow: 0.5, turn: 0.85 },
  open: { pull: 0.55, max: 1.15, follow: 0.78 },
  cross: [-0.4, -1, -0.1] as Vec3,
  marks: { step: 0.8, dip: 0.7, lift: 0.8, turn: 0.6, crouch: 1.0, open: 1.0, load: 1.9, close: 1.0, press: 0.8, settle: 0.8 },
};

const C = LAUNDRY;

function basketSpot(): Spot {
  return copiesOf("laundry_basket")[0];
}

function washerSpot(): Spot {
  return copiesOf("washing_machine")[0];
}

function loadPoint(w: Spot): { x: number; y: number } {
  const p = w.front(C.load.side, 0, -C.load.back);
  return pt(p[0], p[2]);
}

function inPoint(b: Spot): { x: number; y: number } {
  const p = b.front(0, 0, C.basketIn, b.stand, b.look);
  return pt(p[0], p[2]);
}

const WALK = routeSeconds(inPoint(basketSpot()), loadPoint(washerSpot()));

const M = C.marks;
const SPANS = [M.step, M.dip, M.lift, M.turn, WALK, M.crouch, M.open, M.load, M.close, M.press, M.settle];
const MARKS = SPANS.reduce<number[]>((acc, d) => [...acc, acc[acc.length - 1] + d], [0]);

export const LAUNDRY_ENTER = MARKS[MARKS.length - 1];

const P = { Step: 0, Dip: 1, Lift: 2, Turn: 3, Walk: 4, Crouch: 5, Open: 6, Load: 7, Close: 8, Press: 9, Settle: 10 } as const;

type Geo = { b: Spot; w: Spot; inAt: { x: number; y: number }; loadAt: { x: number; y: number }; face: number; hinge: { x: number; z: number }; facing: number; drum: number };

function geo(ctx: Ctx): Geo {
  const w = spotOf(ctx);
  const b = ctx.stops[0] && ctx.stops[0].kind === "laundry_basket" ? ctx.stops[0] : nearestOf("laundry_basket", w.stand);
  const face = w.place.d / 2 - DRUM.inset;
  const loadAt = loadPoint(w);
  const drum = w.model(0, DRUM.y, face);
  return { b, w, inAt: inPoint(b), loadAt, face, hinge: { x: -DRUM.hinge, z: face + DRUM.glass }, facing: w.look, drum: headingOf(drum[0] - loadAt.x, drum[2] - loadAt.y) };
}

export function doorAt(g: Geo, rel: [number, number], angle: number, y: number = DRUM.y): Vec3 {
  const [px, pz] = rel;
  const x = px * Math.cos(angle) - pz * Math.sin(angle);
  const z = px * Math.sin(angle) + pz * Math.cos(angle);
  return g.w.model(g.hinge.x + x, y, g.hinge.z + z);
}

export function doorAngle(t: number): number {
  const O = C.open;
  const open = seg(t, [MARKS[P.Open], MARKS[P.Open + 1]]);
  if (t < MARKS[P.Open]) return 0;
  if (t < MARKS[P.Open + 1]) {
    const pull = smooth(clamp01(open.k / O.pull)) * O.max * O.follow;
    const swing = smooth(clamp01((open.k - O.pull) / (1 - O.pull))) * O.max * (1 - O.follow);
    return pull + swing;
  }
  if (t < MARKS[P.Close]) return O.max;
  if (t < MARKS[P.Close + 1]) return O.max * (1 - smooth(seg(t, [MARKS[P.Close], MARKS[P.Close + 1]]).k));
  return 0;
}

function crouched(g: Geo, t: number, depth: number, turn = 0): Frame {
  const f = bow(stand(g.loadAt, angleLerp(g.facing, g.drum, C.load.turn * turn), t, 0, crouchBody(depth, 0.5)), C.load.bow * (depth / C.load.crouch));
  f.feet = { L: { p: [0.13, ANKLE, 0.0], knee: [0.2, 0.3, 1] }, R: { p: [-0.13, ANKLE, 0.0], knee: [-0.2, 0.3, 1] } };
  return f;
}

export function laundryWork(ctx: Ctx, t: number): Frame {
  const g = geo(ctx);
  const f = stand(g.loadAt, toCam(g.facing, C.stage), t, 0, crouchBody(C.depth, 0.5));
  f.feet = { L: { p: [0.15, ANKLE, 0.0], knee: [0.3, 0.3, 1] }, R: { p: [-0.15, ANKLE, 0.0], knee: [-0.3, 0.3, 1] } };
  const a = (t / C.loop) * C.turns * Math.PI * 2;
  nudge(f.body, "head", C.nod * Math.cos(a), 0, C.roll * Math.sin(a));
  nudge(f.body, "neck", 0, 0.06 * Math.sin(a), 0.05 * Math.sin(a));
  lookTo(f, g.w.model(0, DRUM.y, g.face), C.watch);
  glance(f, hump(t / C.loop, C.look[0], C.look[1]));
  reachTo(f, "L", near(f, -0.15, 0.32, 0.56), 1, { elbow: [1, -0.6, -0.2], wrist: [0.8, 0, 0] });
  reachTo(f, "R", near(f, 0.15, 0.32, 0.56), 1, { elbow: [-1, -0.6, -0.2], wrist: [0.8, 0, 0] });
  return f;
}

function bundleHeld(at: Vec3, opacity = 1, scale?: number): Frame["held"][number] {
  return shown("laundry_bundle", at, [0, 0, 0], opacity, scale);
}

function carry(f: Frame, k = 1): Frame {
  const K = C.carry;
  const center = local(f, 0, K.y, K.out);
  reachTo(f, "L", local(f, -K.spread, K.y + 0.02, K.out - 0.03), k, { elbow: [1, -0.8, -0.3] });
  reachTo(f, "R", local(f, K.spread, K.y + 0.02, K.out - 0.03), k, { elbow: [-1, -0.8, -0.3] });
  f.held = [bundleHeld(center)];
  return f;
}

function atBasket(g: Geo, t: number): Frame {
  const b = g.b;
  const i = t < MARKS[P.Dip] ? P.Step : t < MARKS[P.Lift] ? P.Dip : P.Lift;
  const k = seg(t, [MARKS[i], MARKS[i + 1]]).k;
  const into = i === P.Step ? smooth(k) : 1;
  const lower = i === P.Step ? smooth(clamp01((k - 0.3) / 0.7)) : i === P.Dip ? 1 : 1 - smooth(clamp01((k - 0.25) / 0.75));
  const p = pt(b.stand.x + (g.inAt.x - b.stand.x) * into, b.stand.y + (g.inAt.y - b.stand.y) * into);
  const f = bow(stand(p, b.look, t, 0, crouchBody(C.dipCrouch * lower, 0.4)), C.dipBow * lower);
  if (i === P.Step && k < 0.08) return f;
  const pile = b.model(basketBody(b.place.w).x, C.dip.y, C.dip.ahead);
  const D = C.dip;
  const side = rightOf(b.look);
  const dipL: Vec3 = [pile[0] - side.x * D.spread, pile[1], pile[2] - side.y * D.spread];
  const dipR: Vec3 = [pile[0] + side.x * D.spread, pile[1], pile[2] + side.y * D.spread];
  const restL = local(f, -0.2, 0.86, 0.06);
  const restR = local(f, 0.2, 0.86, 0.06);
  lookTo(f, pile, 0.7 * lower);
  if (i === P.Step) {
    const r = smooth(clamp01((k - 0.4) / 0.6));
    reachTo(f, "L", mix(restL, dipL, r, 0.05), r, { elbow: [1, -0.6, -0.2] });
    reachTo(f, "R", mix(restR, dipR, r, 0.05), r, { elbow: [-1, -0.6, -0.2] });
    return f;
  }
  if (i === P.Dip) {
    const gather = hump(k, 0, 1) * 0.04;
    reachTo(f, "L", [dipL[0] + side.x * gather, dipL[1] - 0.03 * hump(k, 0.1, 0.6), dipL[2] + side.y * gather], 1, { elbow: [1, -0.6, -0.2] });
    reachTo(f, "R", [dipR[0] - side.x * gather, dipR[1] - 0.03 * hump(k, 0.1, 0.6), dipR[2] - side.y * gather], 1, { elbow: [-1, -0.6, -0.2] });
    f.held = [bundleHeld([pile[0], pile[1] + 0.02, pile[2]], smooth(clamp01((k - 0.45) / 0.4)), 0.8 + 0.2 * k)];
    return f;
  }
  const K = C.carry;
  const up = smooth(k);
  const center = mix([pile[0], pile[1] + 0.02, pile[2]], local(f, 0, K.y, K.out), up, 0.04);
  const r = rightOf(f.heading);
  const w = D.spread + (K.spread - D.spread) * up;
  reachTo(f, "L", [center[0] - r.x * w, center[1] + 0.02 * up, center[2] - r.y * w], 1, { elbow: [1, -0.7, -0.25] });
  reachTo(f, "R", [center[0] + r.x * w, center[1] + 0.02 * up, center[2] + r.y * w], 1, { elbow: [-1, -0.7, -0.25] });
  f.held = [bundleHeld(center)];
  return f;
}

function walking(g: Geo, t: number): Frame {
  if (t < MARKS[P.Walk]) {
    const k = seg(t, [MARKS[P.Turn], MARKS[P.Walk]]).k;
    const f = walkBetween(g.inAt, g.loadAt, 0, WALK, t, g.facing);
    const first = f.heading;
    const s = stand(g.inAt, g.b.look, t);
    const turned = stand(g.inAt, first, t);
    return carry(step(s, turned, k));
  }
  const q = seg(t, [MARKS[P.Walk], MARKS[P.Walk + 1]]).k;
  return carry(walkBetween(g.inAt, g.loadAt, q, WALK, t, g.facing));
}

function lapAt(f: Frame): Vec3 {
  return local(f, C.lap.side, C.lap.y, C.lap.out);
}

function atWasher(ctx: Ctx, g: Geo, t: number): Frame {
  const order = [P.Crouch, P.Open, P.Load, P.Close, P.Press, P.Settle];
  const i = order.find((p) => t < MARKS[p + 1]) ?? P.Settle;
  const k = seg(t, [MARKS[i], MARKS[i + 1]]).k;
  const depth = C.load.crouch;
  const angle = doorAngle(t);
  const drum = g.w.model(0, DRUM.y, g.face);
  if (i === P.Settle) return blend(crouched(g, t, depth, 1), laundryWork(ctx, 0), smooth(k));
  if (i === P.Crouch) {
    const f = blend(carry(stand(g.loadAt, g.facing, t)), crouched(g, t, depth), smooth(k));
    const at = mix(local(f, 0, C.carry.y, C.carry.out), lapAt(f), k);
    reachTo(f, "L", mix(local(f, -C.carry.spread, C.carry.y + 0.02, C.carry.out - 0.03), local(f, C.lap.side - 0.11, C.lap.y + 0.02, C.lap.out - 0.04), k), 1, { elbow: [1, -0.6, -0.2] });
    reachTo(f, "R", mix(local(f, C.carry.spread, C.carry.y + 0.02, C.carry.out - 0.03), local(f, C.lap.side + 0.11, C.lap.y + 0.02, C.lap.out - 0.04), k), 1, { elbow: [-1, -0.6, -0.2] });
    f.held = [bundleHeld(at)];
    lookTo(f, drum, 0.6 * k);
    return f;
  }
  const turn = i === P.Open ? 0 : i === P.Load ? smooth(clamp01(k / 0.3)) : 1;
  const f = crouched(g, t, depth, turn);
  lookTo(f, drum, 0.6);
  const restL = local(f, -0.16, C.lap.y + 0.02, 0.22);
  const restR = local(f, 0.16, C.lap.y + 0.02, 0.22);
  if (i === P.Open) {
    const lap = lapAt(f);
    reachTo(f, "L", local(f, C.lap.side - 0.11, C.lap.y + 0.02, C.lap.out - 0.04), 1, { elbow: [1, -0.6, -0.2] });
    f.held = [bundleHeld(lap)];
    const latch = doorAt(g, DRUM.latch, angle);
    const reach = smooth(clamp01(k / 0.25));
    const release = smooth(clamp01((k - C.open.pull) / (1 - C.open.pull)));
    const from = local(f, C.lap.side + 0.11, C.lap.y + 0.02, C.lap.out - 0.04);
    const p = k < 0.25 ? mix(from, latch, reach, 0.04) : release > 0 ? mix(latch, from, release, 0.03) : latch;
    reachTo(f, "R", p, 1, { elbow: C.cross, wrist: [0, 0, 0.3] });
    return f;
  }
  if (i === P.Load) {
    const lap = lapAt(f);
    const mouth = g.w.model(0, DRUM.y + 0.03, g.face + DRUM.mouth + 0.09);
    const inside = g.w.model(0, DRUM.y, g.face - 0.08);
    const center = k < 0.55 ? mix(lap, mouth, k / 0.55, 0.05) : mix(mouth, inside, (k - 0.55) / 0.45);
    const fade = 1 - smooth(clamp01((k - 0.6) / 0.35));
    const push = g.w.model(0, DRUM.y, g.face + DRUM.mouth);
    const handsAt = k < 0.55 ? center : k < 0.72 ? mix(mouth, push, (k - 0.55) / 0.17) : mix(push, mouth, (k - 0.72) / 0.08);
    const wide = 0.09 - 0.02 * smooth(clamp01((k - 0.45) / 0.3));
    const side = rightOf(f.heading);
    const done = smooth(clamp01((k - 0.74) / 0.26));
    reachTo(f, "L", mix([handsAt[0] - side.x * wide, handsAt[1] + 0.03, handsAt[2] - side.y * wide], restL, done), 1, { elbow: [1, -0.5, -0.2] });
    reachTo(f, "R", mix([handsAt[0] + side.x * wide, handsAt[1] + 0.03, handsAt[2] + side.y * wide], restR, done), 1, { elbow: [-1, -0.5, -0.2] });
    if (fade > 0.001) f.held = [bundleHeld(center, fade, 1 - 0.5 * smooth(clamp01((k - 0.5) / 0.5)))];
    return f;
  }
  if (i === P.Close) {
    const push = doorAt(g, DRUM.push, angle);
    const p = k < 0.2 ? mix(restR, doorAt(g, DRUM.push, C.open.max), k / 0.2, 0.03) : k > 0.85 ? mix(push, restR, (k - 0.85) / 0.15) : push;
    reachTo(f, "R", p, 1, { elbow: C.cross, wrist: [0, 0, 0.3] });
    reachTo(f, "L", restL, 1, { elbow: [1, -0.5, -0.2] });
    return f;
  }
  const button = g.w.model(DRUM.button[0], DRUM.button[1], g.face + DRUM.inset + DRUM.button[2] + 0.02);
  const press = hump(k, 0.25, 0.75) * 0.01;
  const p = k < 0.35 ? mix(restR, button, k / 0.35, 0.04) : k > 0.7 ? mix(button, restR, (k - 0.7) / 0.3) : [button[0], button[1], button[2] - press];
  reachTo(f, "R", p as Vec3, 1, { elbow: C.cross, wrist: [0.5, 0, 0] });
  reachTo(f, "L", restL, 1, { elbow: [1, -0.5, -0.2] });
  lookTo(f, button, 0.7);
  return f;
}

function rawEnter(ctx: Ctx, t: number): Frame {
  const g = geo(ctx);
  if (t < MARKS[P.Turn]) return atBasket(g, t);
  if (t < MARKS[P.Crouch]) return walking(g, t);
  return atWasher(ctx, g, t);
}

function enterFrame(ctx: Ctx, t: number): Frame {
  return seamed((u) => rawEnter(ctx, u), MARKS.filter((_, i) => i !== P.Walk && i !== P.Walk + 1))(t);
}

function laundryFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx);
  if (phase === "loop") return laundryWork(ctx, t);
  if (phase === "enter") return enterFrame(ctx, t);
  if (info.cut && info.from) return cutStand(info, [g.b.stand, g.w.stand], t);
  const k = t / C.exit;
  const up = step(stand(g.loadAt, g.facing, t), stand(g.w.stand, g.w.look, t), clamp01((k - 0.45) / 0.55));
  return blend(laundryWork(ctx, 0), up, smooth(clamp01(k / 0.6)));
}

export function laundryShown(st: Pick<FxState, "move" | "phase" | "t" | "cut" | "k" | "stopped">): { door: number; spin: number } {
  if (st.move !== "laundry" || st.phase === "idle") return { door: 0, spin: 0 };
  if (st.phase === "enter") return { door: doorAngle(st.t), spin: st.t >= MARKS[P.Press] ? 1 : 0 };
  if (st.phase === "loop") return { door: 0, spin: 1 };
  const was = st.stopped?.phase === "enter" ? doorAngle(st.stopped.t) : 0;
  return { door: was * (1 - smooth(clamp01(st.k / 0.6))), spin: st.stopped?.phase === "loop" ? 1 - smooth(st.k) : 0 };
}

function laundryFx(live: Live) {
  const clothes = partsNamed(live, "washer.laundry");
  const d = live.place.d;
  const face = d / 2 - DRUM.inset;
  const spin = new THREE.Group();
  spin.name = "washer.spin";
  spin.position.set(0, DRUM.y, d / 2 - 0.026);
  live.overlay.add(spin);
  for (const c of clothes) {
    c.position.sub(spin.position);
    spin.add(c);
  }
  const door = new THREE.Group();
  door.name = "washer.door";
  door.position.set(-DRUM.hinge, DRUM.y, face + DRUM.glass);
  live.overlay.add(door);
  for (const name of ["washer.glass", "washer.ring", "washer.latch"])
    for (const m of partsNamed(live, name)) {
      m.position.sub(door.position);
      door.add(m);
    }
  return (st: FxState) => {
    const v = laundryShown(st);
    door.rotation.y = -v.door;
    const turn = st.phase === "loop" ? (st.t / C.loop) * C.turns * Math.PI * 2 : 0;
    spin.rotation.z = v.spin > 0 ? -turn - st.time * 0.3 * v.spin : 0;
  };
}

const allow = [
  { body: /^hand\./, part: /^(washer\.(ring|glass|latch|gasket|drum|laundry|button|panel|bezel)|screen\.washer)$/ },
  { body: /^forearm\.R$/, part: /^washer\.(ring|glass|latch)$/ },
  { body: /^(hand|forearm)\./, part: /^basket\.(rim|side|floor)$/ },
];

export const LAUNDRY_KITS: Kit[] = [
  {
    kind: "washing_machine",
    moves: [
      {
        id: "laundry",
        group: "chore",
        item: "washing_machine",
        held: "laundry_bundle",
        enter: LAUNDRY_ENTER,
        loop: C.loop,
        exit: C.exit,
        stops: ["laundry_basket", "washing_machine"],
        facing: "item",
        ...C.view,
        allow,
        startAt: (s: Spot) => {
          const b = nearestOf("laundry_basket", s.stand);
          return { x: b.stand.x, y: b.stand.y, heading: b.look };
        },
        frame: fadeHeld(laundryFrame),
      },
    ],
    fx: laundryFx,
  },
];

export const LAUNDRY_MARKS = { marks: MARKS, walk: WALK, near: COMMON.near };
