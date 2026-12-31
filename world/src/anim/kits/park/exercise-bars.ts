import type { Vec3 } from "../../../character/pose";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { PARK_DIMS } from "../../../station/park/dims";
import { clonePose, toWorld, type Frame } from "../../frame";
import { thighDeep } from "../../fit";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { calmBody, nudge } from "../../stance";
import { CAMERA_HEADING, easedWalk, pathOf, spotOf, standing } from "../kit";
import { reachTo, lookTo, seg } from "../private/util";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../types";
import { footAt, stepBlend } from "./exercise-steps";

// The fitness corner's parallel bars (exercise.park_dips) and stretching rails (exercise.park_stretch). Every hand and
// heel on a bar is placed on the top of the rail PARK_DIMS gives the model, so contact holds by construction.

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const P = PARK_DIMS.parallel;
const S = PARK_DIMS.stretch;

// The palm point (ik.ts palmPoint) rests this far over a rail's top: the hand's own half thickness.
export const PALM_OVER = 0.015;

// `deep`: how much deeper the body's thighs are than the medium body's (fit.ts thighDeep).
type Basis = { s: Spot; o: Point; F: Point; R: Point; heading: number; deep: number };

function basis(s: Spot, deep = 0): Basis {
  return { s, o: s.pose, F: forwardOf(s.poseLook), R: rightOf(s.poseLook), heading: s.poseLook, deep };
}

const at = (b: Basis, right: number, forward: number): Point => ({ x: b.o.x + b.R.x * right + b.F.x * forward, y: b.o.y + b.R.y * right + b.F.y * forward });

// ---- dips -----------------------------------------------------------------------------------------------------------

export const DIPS = {
  enter: 3.6,
  loop: 8.4,
  exit: 3.8,
  enterMarks: [0, 0.42, 0.62, 0.78, 1],
  exitMarks: [0, 0.3, 0.44, 1],
  reps: 3,
  rep: 2.4,
  // The support: shoulders over straight arms (the root's lift that puts them there, from the rig's shoulder height
  // and arm length); the dip lowers them `depth` with the chest leaning forward.
  top: P.height + 0.015 + 0.56 - 1.43,
  depth: 0.27,
  crouch: 0.07,
  lean: 0.34,
  tuck: [0.09, 0.4, -0.36] as Vec3,
  hold: 0.6,
  hover: 0.06,
  // The hands grip the rails a little ahead of the shoulders.
  ahead: 0.02,
};

function railHand(b: Basis, side: "L" | "R", hover = 0): Vec3 {
  const sx = side === "L" ? -1 : 1;
  const p = at(b, sx * (P.gap / 2), DIPS.ahead);
  return [p.x, P.height + PALM_OVER + hover, p.y];
}

// Down in a dip at d in [0, 1]: 0 on straight arms, 1 at the bottom.
function dipAt(t: number): number {
  const reps = DIPS.reps * DIPS.rep;
  if (t >= reps) return 0;
  const k = (t % DIPS.rep) / DIPS.rep;
  return 0.5 - 0.5 * Math.cos(Math.PI * 2 * k);
}

// The body on the bars. `lift` is the root's height (negative: knees bent on the floor before the push), `d` the dip.
function onBars(b: Basis, t: number, lift: number, d: number, hands: number, hover = 0, tucked = smooth(clamp01(lift / (DIPS.top * 0.6)))): Frame {
  const f = standing(b.o.x, b.o.y, b.heading, t, calmBody(t));
  f.rootY = lift;
  const tuck = tucked;
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? 1 : -1;
    const floor: Vec3 = [sx * 0.105, ANKLE - lift, 0];
    const T: Vec3 = [sx * DIPS.tuck[0], DIPS.tuck[1], DIPS.tuck[2]];
    f.feet[side] = { p: [floor[0] + (T[0] - floor[0]) * tuck, floor[1] + (T[1] - floor[1]) * tuck, floor[2] + (T[2] - floor[2]) * tuck], knee: [sx * 0.1, -0.2 * tuck, 1], toe: 0.5 * tuck };
  }
  const lean = DIPS.lean * d;
  nudge(f.body, "hips", 0.5 * lean);
  nudge(f.body, "spine", 0.35 * lean);
  nudge(f.body, "chest", 0.25 * lean);
  nudge(f.body, "head", -0.7 * lean);
  if (hands > 0)
    for (const side of ["L", "R"] as const) {
      const sx = side === "L" ? 1 : -1;
      reachTo(f, side, railHand(b, side, hover), hands, { elbow: [sx * 0.35, -0.2, -1], wrist: [0.2, 0, 0] });
    }
  lookTo(f, toWorld(f, [0, 1.4 + lift, 3]), 0.4);
  return f;
}

function liftOf(h: number, d: number): number {
  return DIPS.top - DIPS.depth * d - (DIPS.top - 0) * (1 - h);
}

// The push from the floor to support: a short knee bend, then up on straight arms as the feet leave the floor.
function pushUp(b: Basis, t: number, k: number): Frame {
  if (k < 0.35) return onBars(b, t, -DIPS.crouch * smooth(k / 0.35), 0, 1);
  const q = smooth((k - 0.35) / 0.65);
  return onBars(b, t, -DIPS.crouch + (DIPS.top + DIPS.crouch) * q, 0, 1);
}

// Walking in between the rails the hands come up over them (the posts under the rails leave no room for swinging arms).
function walkIn(b: Basis, t: number, k: number): Frame {
  const path = pathOf([b.s.stand, b.o]);
  const f = easedWalk(path, k, DIPS.enter * (DIPS.enterMarks[1] - DIPS.enterMarks[0]), t, b.heading);
  const w = smooth(clamp01(k / 0.35));
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? 1 : -1;
    const p = toWorld(f, [sx * (P.gap / 2), 0, DIPS.ahead]);
    reachTo(f, side, [p[0], P.height + DIPS.hover, p[2]], w, { elbow: [sx * 0.35, -0.2, -1], wrist: [0.2, 0, 0] });
  }
  return f;
}

function dipsFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const b = basis(spotOf(ctx));
  // On the bars the legs stay folded back, clear of the floor at the bottom of each dip.
  if (phase === "loop") return onBars(b, t, liftOf(1, dipAt(t)), dipAt(t), 1, 0, 1);
  if (phase === "enter") {
    const q = seg(t / DIPS.enter, DIPS.enterMarks);
    if (q.i === 0) return walkIn(b, t, q.k);
    if (q.i === 1) return onBars(b, t, 0, 0, 1, DIPS.hover * (1 - smooth(q.k)));
    if (q.i === 2) return pushUp(b, t, q.k * 0.35);
    return pushUp(b, t, 0.35 + 0.65 * q.k);
  }
  // The exit picks up wherever the move was stopped: on the bars it lowers to the floor, lets go and steps back out.
  const st = info.stopped;
  const home = standing(b.s.stand.x, b.s.stand.y, b.s.look, t);
  const inside = onBars(b, t, 0, 0, 0);
  let up = { lift: 0, d: 0, hands: 0 };
  if (!st || st.phase === "loop") up = { lift: liftOf(1, st ? dipAt(st.t) : 0), d: st ? dipAt(st.t) : 0, hands: 1 };
  else {
    const q = seg(st.t / DIPS.enter, DIPS.enterMarks);
    if (q.i === 0) {
      // Still walking in: step back out from where it stands.
      const from = info.from ?? inside;
      const here = standing(from.x, from.y, from.heading, t);
      here.feet = from.feet;
      const k = clamp01(t / (DIPS.exit * 0.6));
      return stepBlend(here, home, k);
    }
    if (q.i === 1) up = { lift: 0, d: 0, hands: 1 };
    else {
      const k = q.i === 2 ? q.k * 0.35 : 0.35 + 0.65 * q.k;
      up = { lift: k < 0.35 ? -DIPS.crouch * smooth(k / 0.35) : -DIPS.crouch + (DIPS.top + DIPS.crouch) * smooth((k - 0.35) / 0.65), d: 0, hands: 1 };
    }
  }
  const q = seg(t / DIPS.exit, DIPS.exitMarks);
  if (q.i === 0) {
    const e = smooth(q.k);
    const lift = up.lift + (0 - up.lift) * e;
    // Up on the bars the legs stay folded until the lowering nears the floor.
    const tucked = up.lift > 0 || up.d > 0 ? smooth(clamp01((1 - e) / 0.6)) : undefined;
    return onBars(b, t, lift, up.d * (1 - e), up.hands, 0, tucked);
  }
  if (q.i === 1) return onBars(b, t, 0, 0, up.hands, DIPS.hover * smooth(q.k));
  return walkOut(b, t, q.k, home);
}

// Stepping back out between the rails, the hands lifting off over them and coming down once past the rails' ends.
function walkOut(b: Basis, t: number, k: number, home: Frame): Frame {
  const inside = onBars(b, t, 0, 0, 1, DIPS.hover);
  const f = stepBlend(inside, home, k);
  const w = 1 - smooth(clamp01((k - 0.55) / 0.4));
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? 1 : -1;
    const p = toWorld(f, [sx * (P.gap / 2), 0, DIPS.ahead]);
    reachTo(f, side, [p[0], P.height + DIPS.hover, p[2]], w, { elbow: [sx * 0.35, -0.2, -1], wrist: [0.2, 0, 0] });
  }
  return f;
}

export const DIPS_MOVE: MoveDef = {
  id: "exercise.park_dips",
  group: "activity",
  item: "park_parallel_bars",
  held: null,
  enter: DIPS.enter,
  loop: DIPS.loop,
  exit: DIPS.exit,
  facing: "pose",
  // Out of the bars is a lowering and a walk back between the rails, which no one does in a second: an interrupted
  // dip takes the whole exit.
  walkOut: true,
  exitBlend: 0.06,
  allow: [{ body: /^hand\.[LR]$/, part: /^dips\.rail$/ }],
  frame: dipsFrame,
};

// ---- stretching ---------------------------------------------------------------------------------------------------

export const STRETCH = {
  // The routine: [posture, hold]; each posture is reached in `move` seconds from the one before.
  marks: [] as number[],
  palm: PALM_OVER,
  calf: { root: 0.5, front: 0.24, back: -0.42, spread: 0.1, hands: 0.2, lean: 0.62, bend: 0.04 },
  ham: { root: 0.8, theta: -0.62, side: 0.11, fold: 0.5 },
  // The held foot: the thigh 20° behind upright, the knee folded 150° (inside the house knee limit), the ankle in reach.
  quad: { root: 0.46, foot: [0.09, 0.92, -0.22] as Vec3 },
  bend: { angle: 0.26, hands: 0.2, up: 1.0, period: 3 },
  // A body whose thighs are deeper than the medium body's (Basis.deep) holds the quad stretch's foot `quad` metres
  // further back per metre of that depth, so the heel comes up to the deeper back of the thigh rather than into it,
  // and folds over the raised leg in the hamstring stretch `fold` less per metre.
  deep: { quad: 1.5, fold: 5, lift: 5, ease: 0.3 },
  enter: 1.6,
  exit: 2.4,
};

type Posture = "stand" | "calfL" | "calfR" | "hamL" | "hamR" | "quadA" | "railSide" | "quadB" | "bend";

// The loop: posture, seconds to move into it, seconds held.
const ROUTINE: [Posture, number, number][] = [
  ["calfL", 1.0, 4.0],
  ["calfR", 1.2, 4.0],
  ["hamR", 1.4, 4.0],
  ["hamL", 1.6, 4.0],
  ["quadA", 1.4, 4.0],
  ["railSide", 0.9, 0],
  ["quadB", 0.9, 4.0],
  ["railSide", 0.9, 0],
  ["stand", 0.8, 0.2],
  ["bend", 0.5, 6.0],
  ["stand", 0.6, 0],
];

const ROUTINE_SECONDS = ROUTINE.reduce((a, [, m, h]) => a + m + h, 0);

// The rails' line: the centre point of their tops at floor level, the forward axis toward them.
function railBase(b: Basis): Point {
  const c = b.s.model(0, 0, S.z);
  return { x: c[0], y: c[2] };
}

function railDistance(b: Basis): number {
  const c = railBase(b);
  return (c.x - b.o.x) * b.F.x + (c.y - b.o.y) * b.F.y;
}

const SOLE_Y = -0.061;
const HEEL_Z = -0.06;

// Where the eyes go between the effort's own looks: out toward the live camera's side, a few metres off at standing
// eye height, so the face reads to the camera through the routine (tests/anim/faces.test.ts).
function viewer(f: Frame, up = 1.45): Vec3 {
  const fw = forwardOf(CAMERA_HEADING);
  return [f.x + fw.x * 4, up, f.y + fw.y * 4];
}

function posture(b: Basis, p: Posture, t: number): Frame {
  const rail = railDistance(b);
  const C = STRETCH.calf;
  if (p === "stand") return standing(b.o.x, b.o.y, b.heading, t, calmBody(t));
  if (p === "railSide") {
    const r = at(b, 0, rail - STRETCH.quad.root);
    return standing(r.x, r.y, b.heading, t, calmBody(t));
  }
  if (p === "calfL" || p === "calfR") {
    const lead = p === "calfL" ? "L" : "R";
    const root = at(b, 0, rail - C.root);
    const f = standing(root.x, root.y, b.heading, t, calmBody(t));
    const sx = (s: "L" | "R") => (s === "L" ? -1 : 1);
    for (const side of ["L", "R"] as const) {
      const fwd = side === lead ? C.front : C.back;
      f.feet[side] = footAt(f, side, at(b, sx(side) * C.spread, rail - C.root + fwd), b.heading, { knee: [-sx(side) * 0.1, 0, 1] });
    }
    f.rootY = -C.bend;
    for (const side of ["L", "R"] as const) {
      const ft = f.feet[side]!;
      ft.p = [ft.p[0], ft.p[1] + C.bend, ft.p[2]];
    }
    nudge(f.body, "hips", 0.3 * C.lean);
    nudge(f.body, "spine", 0.3 * C.lean);
    nudge(f.body, "chest", 0.2 * C.lean);
    nudge(f.body, "head", -0.5 * C.lean);
    for (const side of ["L", "R"] as const) {
      const h = at(b, sx(side) * C.hands, rail);
      reachTo(f, side, [h.x, S.high + STRETCH.palm, h.y], 1, { elbow: [-sx(side) * 0.6, -1, -0.2], wrist: [0.3, 0, 0] });
    }
    // Leaning into the rail, the eyes stay up and out over it rather than down at its foot.
    lookTo(f, viewer(f), 0.6);
    return f;
  }
  if (p === "hamL" || p === "hamR") {
    const up = p === "hamL" ? "L" : "R";
    const H = STRETCH.ham;
    const sx = (s: "L" | "R") => (s === "L" ? -1 : 1);
    const root = at(b, 0, rail - H.root);
    const f = standing(root.x, root.y, b.heading, t, calmBody(t));
    const down = up === "L" ? "R" : "L";
    f.feet[down] = footAt(f, down, at(b, sx(down) * 0.12, rail - H.root - 0.02), b.heading, { knee: [-sx(down) * 0.1, 0, 1] });
    // The heel rests on the low rail's top, toes up: the ankle sits where the house gait puts it at a heel strike.
    const th = H.theta;
    const ry = SOLE_Y * Math.cos(th) - HEEL_Z * Math.sin(th);
    const rz = SOLE_Y * Math.sin(th) + HEEL_Z * Math.cos(th);
    const heel = at(b, sx(up) * H.side, rail);
    const plant = { x: heel.x - b.F.x * HEEL_Z, y: heel.y - b.F.y * HEEL_Z };
    const off = HEEL_Z - rz;
    const ankle: Vec3 = [plant.x + b.F.x * off, S.low - ry, plant.y + b.F.y * off];
    const local = toRootLocal(f, ankle);
    f.feet[up] = { p: local, knee: [0, 1, 0.3], toe: th };
    const fold = H.fold * Math.max(0, 1 - STRETCH.deep.fold * b.deep);
    nudge(f.body, "hips", 0.35 * fold);
    nudge(f.body, "spine", 0.35 * fold);
    nudge(f.body, "chest", 0.2 * fold);
    nudge(f.body, "head", -0.5 * fold);
    // Both hands rest on the raised thigh above the knee.
    const hip = toWorld(f, [-sx(up) * 0.09, 0.92, 0]);
    const knee: Vec3 = [hip[0] + (ankle[0] - hip[0]) * 0.4, hip[1] + (ankle[1] - hip[1]) * 0.4 + 0.07, hip[2] + (ankle[2] - hip[2]) * 0.4];
    for (const side of ["L", "R"] as const) {
      const r = rightOf(b.heading);
      const w = 0.07 * (side === "L" ? -1 : 1);
      reachTo(f, side, [knee[0] + r.x * w, knee[1], knee[2] + r.y * w], 1, { elbow: [-(side === "L" ? -1 : 1) * 0.5, -1, 0], wrist: [0.4, 0, 0] });
    }
    // Folded over the raised leg, the head stays long and the eyes go out past the foot, toward the camera's side.
    lookTo(f, viewer(f, 1.2), 0.6);
    return f;
  }
  if (p === "quadA" || p === "quadB") {
    // Side-on to the rails: one hand on the high rail, the other holds the outer foot up behind.
    const Q = STRETCH.quad;
    // Both quad stretches face the camera's side of the rails: the first holds the rail with the near hand, the second
    // stands free beside it, the free arm out for balance, so neither turns the back to the live camera.
    if (p === "quadB") return freeQuad(b, rail, t);
    const heading = b.heading - Math.PI / 2;
    const root = at(b, 0, rail - Q.root);
    const f = standing(root.x, root.y, heading, t, calmBody(t));
    const r = rightOf(heading);
    const railOnRight = r.x * b.F.x + r.y * b.F.y > 0;
    const near: "L" | "R" = railOnRight ? "R" : "L";
    const far: "L" | "R" = near === "R" ? "L" : "R";
    const fx = far === "L" ? 1 : -1;
    f.feet[near] = { p: [-fx * 0.1, ANKLE, 0], knee: [-fx * 0.1, 0, 1] };
    const back = Q.foot[2] - STRETCH.deep.quad * b.deep;
    f.feet[far] = { p: [fx * Q.foot[0], Q.foot[1], back], knee: [fx * 0.05, -1, -0.35], toe: 0.6 };
    const hold = toWorld(f, [fx * Q.foot[0], Q.foot[1] + 0.01, back - 0.03]);
    reachTo(f, far, hold, 1, { elbow: [fx * 0.4, -1, -0.6], wrist: [0, 0, 0] });
    const h = at(b, 0, rail);
    reachTo(f, near, [h.x, S.high + STRETCH.palm, h.y], 1, { elbow: [-fx * 0.6, -1, 0], wrist: [0.3, 0, 0] });
    lookTo(f, viewer(f), 0.5);
    return f;
  }
  // Side bends, hands on the hips.
  const f = standing(b.o.x, b.o.y, b.heading, t, calmBody(t));
  const B = STRETCH.bend;
  const lean = Math.sin(((t % B.period) / B.period) * Math.PI * 2) * B.angle;
  nudge(f.body, "spine", 0, 0, 0.55 * lean);
  nudge(f.body, "chest", 0, 0, 0.45 * lean);
  nudge(f.body, "head", 0, 0, -0.4 * lean);
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? 1 : -1;
    reachTo(f, side, toWorld(f, [sx * B.hands, B.up, 0.02]), 1, { elbow: [sx, -0.1, -0.5], wrist: [0, 0, 0] });
  }
  return f;
}

// The second quad stretch: side-on as the first, facing the same way, the other foot held up behind by its own hand
// and the near arm out to the side for balance.
function freeQuad(b: Basis, rail: number, t: number): Frame {
  const Q = STRETCH.quad;
  const heading = b.heading - Math.PI / 2;
  const root = at(b, 0, rail - Q.root - 0.15);
  const f = standing(root.x, root.y, heading, t, calmBody(t));
  const r = rightOf(heading);
  const railOnRight = r.x * b.F.x + r.y * b.F.y > 0;
  // The first stretch holds the far foot; this one holds the near one.
  const far: "L" | "R" = railOnRight ? "R" : "L";
  const near: "L" | "R" = far === "R" ? "L" : "R";
  const fx = far === "L" ? 1 : -1;
  f.feet[near] = { p: [-fx * 0.1, ANKLE, 0], knee: [-fx * 0.1, 0, 1] };
  const back = Q.foot[2] - STRETCH.deep.quad * b.deep;
  f.feet[far] = { p: [fx * Q.foot[0], Q.foot[1], back], knee: [fx * 0.05, -1, -0.35], toe: 0.6 };
  const hold = toWorld(f, [fx * Q.foot[0], Q.foot[1] + 0.01, back - 0.03]);
  reachTo(f, far, hold, 1, { elbow: [fx * 0.4, -1, -0.6], wrist: [0, 0, 0] });
  reachTo(f, near, toWorld(f, [-fx * 0.55, 1.3, 0.1]), 1, { elbow: [-fx, -0.3, 0], wrist: [0, 0, 0] });
  lookTo(f, viewer(f), 0.5);
  return f;
}

function toRootLocal(f: Frame, w: Vec3): Vec3 {
  const dx = w[0] - f.x;
  const dz = w[2] - f.y;
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return [dx * c - dz * s, w[1] - (f.rootY ?? 0), dx * s + dz * c];
}

// The routine at loop time t: the posture held, or the step from one to the next.
function routine(b: Basis, t: number): Frame {
  let at0 = 0;
  let prev: Posture = ROUTINE[ROUTINE.length - 1][0];
  for (const [p, move, hold] of ROUTINE) {
    if (t < at0 + move) return transition(b, prev, p, (t - at0) / move, t);
    if (t < at0 + move + hold) return posture(b, p, t);
    at0 += move + hold;
    prev = p;
  }
  return posture(b, prev, t);
}

function transition(b: Basis, a: Posture, p: Posture, k: number, t: number): Frame {
  const from = posture(b, a, t);
  const to = posture(b, p, t);
  // The bends ease their swing in from upright.
  const f = stepBlend(from, to, k);
  // Into, out of or between the hamstring stretches a body with deeper thighs straightens its back for the step (all
  // of the fold, eased in over the first STRETCH.deep.ease of the step and out over the last), and between the two
  // it lifts its hands off the thigh too (`lift` metres per metre of depth), so the swinging leg passes the deeper
  // waist and the hands instead of going up into them under a folded back.
  const ham = (x: Posture) => x === "hamL" || x === "hamR";
  if (b.deep > 0 && a !== p && (ham(a) || ham(p))) {
    const D = STRETCH.deep;
    const u = smooth(clamp01(Math.min(k, 1 - k) / D.ease));
    const up = STRETCH.ham.fold * u;
    f.body = clonePose(f.body);
    nudge(f.body, "hips", -0.35 * up);
    nudge(f.body, "spine", -0.35 * up);
    nudge(f.body, "chest", -0.2 * up);
    nudge(f.body, "head", 0.5 * up);
    const off = ham(a) && ham(p) ? D.lift * b.deep * u : 0;
    for (const side of ["L", "R"] as const) {
      const h = f.hands[side];
      if (h) f.hands[side] = { ...h, p: [h.p[0], h.p[1] + off, h.p[2]] };
    }
  }
  return f;
}

function stretchFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const b = basis(spotOf(ctx), thighDeep(ctx.body, ctx.build));
  const home = standing(b.s.stand.x, b.s.stand.y, b.s.look, t);
  if (phase === "loop") return routine(b, t);
  if (phase === "enter") return stepBlend(home, posture(b, "stand", t), t / STRETCH.enter);
  const from = info.from;
  if (!from || !info.stopped || info.stopped.phase === "loop" && info.stopped.t >= ROUTINE_SECONDS - 0.6) return stepBlend(posture(b, "stand", t), home, t / STRETCH.exit);
  // Stopped mid-routine: back to standing at the rail, then out.
  const here = info.stopped.phase === "loop" ? routine(b, info.stopped.t) : stepBlend(home, posture(b, "stand", info.stopped.t), info.stopped.t / STRETCH.enter);
  const k = t / STRETCH.exit;
  if (info.cut) return stepBlend(here, home, k);
  if (k < 0.5) return stepBlend(here, posture(b, "stand", t), k / 0.5);
  return stepBlend(posture(b, "stand", t), home, (k - 0.5) / 0.5);
}

export const STRETCH_MOVE: MoveDef = {
  id: "exercise.park_stretch",
  group: "activity",
  item: "park_stretch",
  held: null,
  enter: STRETCH.enter,
  loop: Math.round(ROUTINE_SECONDS * 100) / 100,
  exit: STRETCH.exit,
  // The quad stretch turns side-on to the rails, so the body faces its item rather than one pose heading.
  facing: "item",
  // Down from a heel on the rail and back out to the stand is a few steps: an interrupted stretch takes the whole exit.
  walkOut: true,
  exitBlend: 0.06,
  allow: [
    { body: /^hand\.[LR]$/, part: /^stretch\.high$/ },
    { body: /^foot\.[LR]$/, part: /^stretch\.low$/ },
  ],
  frame: stretchFrame,
};
