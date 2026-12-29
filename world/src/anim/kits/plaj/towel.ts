import type { Vec3 } from "../../../character/pose";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { angleLerp } from "../../path";
import { PLAJ_CONTACT as C } from "../../../station/plaj/contact";
import { blend, type Frame, type Held } from "../../frame";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { body, clamp01, held, lerp3, seated, sitPhase, type Seat } from "../kit";
import { lying, reachTo } from "../private/util";
import { bow, grip, kneelTo, sm } from "../salon/common";
import { dirOf } from "../spa/common";
import type { Ctx, MoveDef, Spot } from "../types";
import { HANDOVER, tripMove, upAt, type Stages, type TripTimes } from "./trip";

// Lying on a towel on the sand (plaj_towel): a folded towel from the towel shelf, carried in both hands, laid down
// on the towel place and opened out by its folds, the engram lying on it, then folding it up again and putting it
// back on the shelf. The towel is four square panels along its length, folded in quarters (both ends to the middle,
// then in half): each fold is a panel group turning over a hinge line across the towel, so the towel only ever
// moves as the hands move it, or falls open the last half of a turn once let go.
//
// Towel place frame (Spot.model): +x towards the stand (south), +z towards the feet (west); the towel covers
// x ±0.425, z ±0.9 on the sand.

const T = C.towel;
const LAYER = T.t;
const PANEL = { w: T.w, d: T.len / 4 };
export const TOWEL_PANEL = "plaj.towel.panel";

// The four panels along z (their centres when spread) and the folds, in the order they are made: the west end over
// onto the middle, the east end over, then the east half over onto the west half. A fold's angle runs 0 (open) to
// π (folded); `at` is its hinge line across the towel, `h` the hinge's height over the sand (the top of the layers
// under it), `moves` the panels it turns.
const PANELS = [-0.675, -0.225, 0.225, 0.675];
type Fold = { at: number; h: number; moves: number[] };
const FOLDS: Fold[] = [
  { at: -0.45, h: LAYER, moves: [0] },
  { at: 0.45, h: LAYER, moves: [3] },
  { at: 0, h: 2 * LAYER, moves: [2, 3] },
];

export type Folds = [number, number, number];
export const OPEN: Folds = [0, 0, 0];
export const FOLDED: Folds = [Math.PI, Math.PI, Math.PI];

// A point of panel i (towel frame: x across, y up from the sand, z along, as when spread) carried through the folds
// at angles a: where it is and how far its panel has turned about the towel's x axis.
function foldPoint(i: number, y0: number, z0: number, a: Folds): { y: number; z: number; turn: number } {
  let y = y0;
  let z = z0;
  let turn = 0;
  FOLDS.forEach((f, k) => {
    if (!f.moves.includes(i) || a[k] === 0) return;
    // Everything on the -z side of the hinge turns up and over with +a, the +z side with -a.
    const side = f.moves.reduce((sum, m) => sum + PANELS[m], 0) / f.moves.length < f.at ? 1 : -1;
    const phi = side * a[k];
    const dy = y - f.h;
    const dz = z - f.at;
    y = f.h + dy * Math.cos(phi) - dz * Math.sin(phi);
    z = f.at + dy * Math.sin(phi) + dz * Math.cos(phi);
    turn += phi;
  });
  return { y, z, turn };
}

// Each panel's centre and its turn about the towel's x axis.
export function panelsAt(a: Folds): { at: Vec3; turn: number }[] {
  return PANELS.map((z0, i) => {
    const p = foldPoint(i, LAYER / 2, z0, a);
    return { at: [0, p.y, p.z] as Vec3, turn: p.turn };
  });
}

// A towel frame point to the world: the frame's origin on the sand, turned to `yaw` (+z along forwardOf(yaw)).
function toWorldAt(origin: Vec3, yaw: number, x: number, y: number, z: number): Vec3 {
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  return [origin[0] + x * c + z * n, origin[1] + y, origin[2] - x * n + z * c];
}

// The towel's panels as held props, in a frame at `origin` (the towel frame's origin on the sand) turned to `yaw`.
export function towelHeld(origin: Vec3, yaw: number, heading: number, a: Folds, opacity = 1): Held[] {
  return panelsAt(a).map((p) => held(TOWEL_PANEL, null, opacity, { at: toWorldAt(origin, yaw, p.at[0], p.at[1], p.at[2]), rot: [p.turn, yaw - heading, 0] }));
}

// Which panel's outer edge the hands take to open or close fold k: the west end's, the east end's, or (the half
// fold) the edge of the third panel away from the middle.
const GRIP_EDGE: [number, number][] = [
  [0, -0.9],
  [3, 0.9],
  [2, 0.45],
];

// The folded towel's footprint in the towel frame: z -0.45..0 (its middle at `mid`), four layers.
export const STACK = { mid: -PANEL.d / 2, top: 4 * LAYER };

// ---- at the shelf --------------------------------------------------------------------------------------------------

export const TOWEL_TRIP: TripTimes = { kind: "plaj_towel", source: "plaj_towel_shelf", core: 2.2, grip: 1.1, pivot: 0.6, budget: 11.5, settle: 12.6, leave: 18.2, put: 2.4, release: 1.3, slackAt: "source" };

// The towel is always held by the folded stack's near short edge (its +x end, 0.45 m long, where the towel's
// width folds round), both hands on it: on the shelf that edge faces out, carried it is towards the body with the
// stack held out level in front, and on the sand it is the edge by the kneeling engram, so the towel goes from the
// shelf to the sand without turning in the hands.

// The takeable towel on the shelf: the top of the take stack, its near edge `out` past the shelf's front. Its towel
// frame's origin and yaw (towel +x out of the shelf, towards the stand).
export function shelfTowel(shelf: Spot): { origin: Vec3; yaw: number } {
  const S = C.towelShelf;
  const board = S.boards[S.take.board];
  const below = (S.per - 1) * S.folded.t;
  const yaw = shelf.place.yaw - Math.PI / 2;
  const front = shelf.place.d / 2 + S.out;
  // The stack's centre: its near edge at `front`, centred on its stack's x along the shelf.
  const c = shelf.model(S.stacks[S.take.stack], board + below, front - T.w / 2);
  const back = toWorldAt([0, 0, 0], yaw, 0, 0, STACK.mid);
  return { origin: [c[0] - back[0], c[1], c[2] - back[2]], yaw };
}

const CARRY = { up: 1.0, out: 0.22 };

// Carried level in front by its near edge: the edge's middle at the hands, towel +x back towards the body.
function carriedFrom(f: Frame): { origin: Vec3; yaw: number; hands: [Vec3, Vec3] } {
  const yaw = f.heading + Math.PI / 2;
  const edge = body(f, [0, CARRY.up + f.body.hips[1] * 0.5, CARRY.out]);
  const at = toWorldAt([0, 0, 0], yaw, T.w / 2, STACK.top / 2, STACK.mid);
  const origin: Vec3 = [edge[0] - at[0], edge[1] - at[1], edge[2] - at[2]];
  return { origin, yaw, hands: gripsFor(f, origin, yaw, STACK.top) };
}

// Where the hands hold the folded towel: on its near edge (x +0.425), either side of the edge's middle, `up` above
// its bottom.
const GRIP = { apart: 0.155, inset: 0.05 };

function ends(origin: Vec3, yaw: number, up: number): [Vec3, Vec3] {
  const x = T.w / 2 - GRIP.inset;
  return [toWorldAt(origin, yaw, x, up, STACK.mid - GRIP.apart), toWorldAt(origin, yaw, x, up, STACK.mid + GRIP.apart)];
}

// Two hand points as [the body's left one, its right one].
function leftRight(f: Frame, a: Vec3, b: Vec3): [Vec3, Vec3] {
  const r = rightOf(f.heading);
  return (a[0] - b[0]) * r.x + (a[2] - b[2]) * r.y < 0 ? [a, b] : [b, a];
}

// Hands moving from rest (left, right) to grips (left, right).
function toward(rest: [Vec3, Vec3], grips: [Vec3, Vec3], k: number): [Vec3, Vec3] {
  return [lerp3(rest[0], grips[0], k), lerp3(rest[1], grips[1], k)];
}

// The two hands on (left, right) points.
function holding(f: Frame, hands: [Vec3, Vec3], w = 1): Frame {
  f.hands.L = grip(hands[0], { w, elbow: [0.8, -1, -0.2], wrist: [0, 0, -0.6] });
  f.hands.R = grip(hands[1], { w, elbow: [-0.8, -1, -0.2], wrist: [0, 0, 0.6] });
  return f;
}

// The folded towel's two grips on its near edge, as (left, right) for the body holding it: the edge lies across the
// body whenever the towel is held, so the sides never swap.
function gripsFor(f: Frame, origin: Vec3, yaw: number, up: number): [Vec3, Vec3] {
  const [a, b] = ends(origin, yaw, up);
  return leftRight(f, a, b);
}

function carrying(f: Frame): Frame {
  const c = carriedFrom(f);
  holding(f, c.hands);
  f.held = towelHeld(c.origin, c.yaw, f.heading, FOLDED);
  return f;
}

const SHELF = { step: 0.2 };

// At the shelf: `d` the step in (0..1), `r` the hands reaching to the towel's ends (0..1), `u` the towel lifted off
// the stack and brought to the carry (0..1).
function atShelf(src: Spot, t: number, d: number, r: number, u: number, inHand: boolean): Frame {
  const fw = forwardOf(src.look);
  const f = upAt({ x: src.stand.x + fw.x * SHELF.step * smooth(clamp01(d)), y: src.stand.y + fw.y * SHELF.step * smooth(clamp01(d)) }, src.look, t);
  bow(f, 0.12 * Math.max(clamp01(r), 1 - clamp01(u)));
  const on = shelfTowel(src);
  const carry = carriedFrom(upAt({ x: f.x, y: f.y }, f.heading, t));
  const q = smooth(clamp01(u));
  const lifted: Vec3 = [on.origin[0] + (carry.origin[0] - on.origin[0]) * q, on.origin[1] + (carry.origin[1] - on.origin[1]) * q + 0.05 * Math.sin(Math.PI * q), on.origin[2] + (carry.origin[2] - on.origin[2]) * q];
  const yaw = angleLerp(on.yaw, carry.yaw, q);
  const grips = gripsFor(f, lifted, yaw, STACK.top);
  const rest: [Vec3, Vec3] = [body(f, [0.2, 0.9 + f.body.hips[1], 0.06]), body(f, [-0.2, 0.9 + f.body.hips[1], 0.06])];
  const k = smooth(clamp01(r));
  holding(f, u > 0 || inHand ? grips : toward(rest, grips, k));
  f.look = { p: lifted, w: 0.6 * (1 - q) };
  if (u > 0 || inHand) f.held = towelHeld(lifted, yaw, f.heading, FOLDED);
  return f;
}

function takeTowel(_ctx: Ctx, src: Spot, _s: Spot, lt: number, t: number): Frame {
  const P = TOWEL_TRIP;
  const d = sm(lt, 0, 0.4) - sm(lt, 1.7, 2.1);
  const r = sm(lt, 0.4, P.grip);
  const u = lt < P.grip + HANDOVER ? 0 : sm(lt, P.grip + HANDOVER, 2.0);
  return atShelf(src, t, d, r, u, lt >= P.grip);
}

function putTowel(_ctx: Ctx, src: Spot, _s: Spot, lt: number, t: number): Frame {
  const P = TOWEL_TRIP;
  const d = sm(lt, 0, 0.4) - sm(lt, 1.8, 2.3);
  const u = 1 - sm(lt, 0.2, P.release - HANDOVER);
  const r = 1 - sm(lt, P.release, 1.9);
  const f = atShelf(src, t, d, lt < P.release ? 1 : r, lt < P.release ? Math.max(u, 1e-3) : 0, lt < P.release);
  if (lt >= P.release) f.held = [];
  return f;
}

// ---- at the towel place --------------------------------------------------------------------------------------------

// Where the engram kneels to lay the towel out and fold it: beside its middle, off its near edge, and a step along
// to either end for folding the ends in.
const KNEEL_X = T.w / 2 + 0.16;

function kneelAt(s: Spot, z: number, depth: number, t: number): Frame {
  const p = s.model(KNEEL_X, 0, z);
  const f = upAt({ x: p[0], y: p[2] }, dirOf(s, -Math.PI / 2), t);
  return kneelTo(f, depth);
}

function towelOrigin(s: Spot): { origin: Vec3; yaw: number } {
  const o = s.model(0, C.ground, 0);
  return { origin: o, yaw: s.place.yaw };
}

function onPlace(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, C.ground + y, z);
}

// Where a hand holds fold k's free edge at angles a, across the towel at x.
function edgeOf(s: Spot, k: number, a: Folds, x: number): Vec3 {
  const [i, z0] = GRIP_EDGE[k];
  const p = foldPoint(i, LAYER / 2, z0, a);
  return onPlace(s, x, p.y, p.z);
}

// One fold's open (or close, back) over `q` 0..1: the hands carry the free edge up to upright, then let go and the
// panels fall open the rest of the way (closing, the hands lift the edge from the sand and lay it over).
// The hands reach in from beside the knees over the first fifth, and go back there at the end.
const REACH = 0.2;

function folds(open: number[], q: number, k: number, opening: boolean): { a: Folds; hand: number } {
  const a = [...open] as Folds;
  if (opening) {
    const lead = 0.72;
    const u = clamp01((q - REACH) / (lead - REACH));
    a[k] = q < lead ? Math.PI * (1 - 0.5 * smooth(u)) : (Math.PI / 2) * (1 - smooth((q - lead) / (1 - lead)) ** 2);
    return { a, hand: q < lead ? smooth(clamp01(q / REACH)) : 1 - smooth(clamp01((q - lead) / 0.2)) };
  }
  a[k] = Math.PI * smooth(clamp01((q - REACH) / (0.88 - REACH)));
  return { a, hand: smooth(clamp01(q / REACH)) * (1 - smooth(clamp01((q - 0.88) / 0.12))) };
}

const EDGE = { near: 0.3, far: 0.1 };

// Kneeling at z, the hands on fold k's free edge at angle a[k] (w the hands' weight on it).
function working(s: Spot, z: number, a: Folds, k: number, w: number, t: number, depth = 1): Frame {
  const f = kneelAt(s, z, depth, t);
  bow(f, 0.7);
  // The hands take the edge on its near half, within a kneeling reach.
  // The edge runs away from the kneeling engram: the left hand takes it further along, the right nearer.
  const hands: [Vec3, Vec3] = [edgeOf(s, k, a, EDGE.far), edgeOf(s, k, a, EDGE.near)];
  // Reaching in and letting go, the hands' weight eases between the kneeling arms' own pose and the edge.
  holding(f, hands, w);
  const o = towelOrigin(s);
  f.held = towelHeld(o.origin, o.yaw, f.heading, a);
  f.look = { p: hands[0], w: 0.6 };
  return f;
}

// Lying on the towel: the root over the towel's middle, the head to the east end, as on a lounger.
export const LIE = { root: -0.12, surface: C.ground + T.t, arm: 0.35, neck: 1.0, head: -0.3 };

function lieFrame(s: Spot, t: number, arm: number): Frame {
  const p = s.model(0, 0, LIE.root);
  const f = lying(p[0], p[2], dirOf(s, 0), LIE.surface, t);
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const)
    f.feet[side] = { p: [k * 0.12, LIE.surface + 0.06, 0.92], knee: [k * 0.1, 1, 0.2] };
  const hips = LIE.surface + 0.12;
  reachTo(f, "L", body(f, [0.3, hips - 0.03, 0.12]), 1, { elbow: [1, 0.2, -0.2] });
  const restR = body(f, [-0.3, hips - 0.03, 0.12]);
  const headR = body(f, [-0.18, hips + 0.16, -0.36]);
  reachTo(f, "R", lerp3(restR, headR, smooth(arm)), 1, { elbow: [-1, 0.3 + 0.5 * arm, -0.2] });
  nudge(f.body, "chest", -0.012 * Math.sin((t / 4.8) * Math.PI * 2));
  // Flat on the sand with no pillow, the head rests on its back with the chin a little in.
  nudge(f.body, "neck", LIE.neck);
  nudge(f.body, "head", LIE.head);
  return f;
}

// Sitting on the towel's middle facing its foot (west), the legs out along it, before lying back.
function lieSeat(s: Spot): Seat {
  const p = s.model(0, 0, 0.1);
  return { x: p[0], y: p[2], heading: dirOf(s, 0), height: LIE.surface + 0.04, feet: 0.62 };
}

export const TOWEL_LOOP = 16;

function lieArm(t: number): number {
  return sm(t, 4, 5.6) - sm(t, 11, 12.6);
}

function spread(s: Spot, f: Frame): Frame {
  const o = towelOrigin(s);
  f.held = towelHeld(o.origin, o.yaw, f.heading, OPEN);
  return f;
}

// The settle (q 0..1 over TOWEL_TRIP.settle): kneel, lay the folded towel down, open its three folds, stand up, sit
// down on it and lie back.
const SETTLE: [string, number][] = [
  ["kneel", 1.0],
  ["lay", 1.3],
  ["open2", 1.8],
  ["open0", 1.6],
  ["open1", 1.6],
  ["rise", 0.9],
  ["sit", 2.2],
  ["lie", 2.2],
];

function staged(list: [string, number][], total: number, q: number): { stage: string; k: number } {
  let at = 0;
  const sum = list.reduce((a, [, d]) => a + d, 0);
  const t = q * sum;
  for (const [name, d] of list) {
    if (t < at + d) return { stage: name, k: (t - at) / d };
    at += d;
  }
  void total;
  return { stage: list[list.length - 1][0], k: 1 };
}

function settleTowel(_ctx: Ctx, s: Spot, q: number, t: number): Frame {
  const { stage, k } = staged(SETTLE, TOWEL_TRIP.settle, q);
  const o = towelOrigin(s);
  if (stage === "kneel") {
    const f = carrying(upAt(s.stand, s.look, t));
    const g = kneelAt(s, 0, smooth(k), t);
    const mix = blend(f, g, smooth(k));
    return carrying(mix);
  }
  if (stage === "lay") {
    // Lowered over the first 3/4, then the hands let go and come back beside the knees.
    const f = kneelAt(s, 0, 1, t);
    bow(f, 0.9 * smooth(clamp01(k / 0.75)) * (1 - smooth(clamp01((k - 0.75) / 0.25))));
    const carry = carriedFrom(kneelAt(s, 0, 1, t));
    const kk = smooth(clamp01(k / 0.75));
    const origin = lerp3(carry.origin, o.origin, kk);
    const yaw = angleLerp(carry.yaw, o.yaw, kk);
    const back = smooth(clamp01((k - 0.75) / 0.25));
    holding(f, gripsFor(f, origin, yaw, STACK.top), 1 - back);
    f.held = towelHeld(origin, yaw, f.heading, FOLDED);
    return f;
  }
  if (stage === "open2") {
    const r = folds([Math.PI, Math.PI, Math.PI], k, 2, true);
    return working(s, 0, r.a, 2, r.hand, t);
  }
  if (stage === "open0") {
    const r = folds([Math.PI, Math.PI, 0], k, 0, true);
    return working(s, 0, r.a, 0, r.hand, t);
  }
  if (stage === "open1") {
    const r = folds([0, Math.PI, 0], k, 1, true);
    return working(s, 0, r.a, 1, r.hand, t);
  }
  if (stage === "rise") return spread(s, blend(kneelAt(s, 0, 1, t), upAt(s.stand, s.look, t), smooth(k)));
  if (stage === "sit") return spread(s, sitPhase(upAt(s.stand, s.look, t), lieSeat(s), k, t, true));
  return spread(s, lieBack(s, k, t));
}

// From sitting with the legs out to lying (k 0..1): the back goes down while the head comes into line with it ahead
// of the back (the neck and head joints blend faster), so the head never leads the way down to the towel.
function lieBack(s: Spot, k: number, t: number): Frame {
  const a = seated(lieSeat(s), t);
  const b = lieFrame(s, t, 0);
  const f = blend(a, b, smooth(k));
  const q = smooth(clamp01(k * 1.7));
  for (const j of ["neck", "head"] as const) {
    const ja = a.body.joints[j];
    const jb = b.body.joints[j];
    f.body.joints[j] = [ja[0] + (jb[0] - ja[0]) * q, ja[1] + (jb[1] - ja[1]) * q, ja[2] + (jb[2] - ja[2]) * q];
  }
  return f;
}

// then the east half over, pick the towel up and stand with it.
const LEAVE: [string, number][] = [
  ["sitUp", 2.2],
  ["stand", 2.2],
  ["toEast", 1.0],
  ["kneelE", 0.8],
  ["close1", 1.5],
  ["riseE", 0.7],
  ["toWest", 1.5],
  ["kneelW", 0.8],
  ["close0", 1.5],
  ["riseW", 0.7],
  ["toMid", 1.0],
  ["kneelM", 0.8],
  ["close2", 1.7],
  ["pick", 1.2],
  ["up", 0.6],
];

const END_Z = 0.45;

function leaveTowel(_ctx: Ctx, s: Spot, q: number, t: number): Frame {
  const { stage, k } = staged(LEAVE, TOWEL_TRIP.leave, q);
  const o = towelOrigin(s);
  const standAt = (z: number) => {
    const p = s.model(KNEEL_X, 0, z);
    return upAt({ x: p[0], y: p[2] }, dirOf(s, -Math.PI / 2), t);
  };
  const shown = (f: Frame, a: Folds) => {
    f.held = towelHeld(o.origin, o.yaw, f.heading, a);
    return f;
  };
  switch (stage) {
    case "sitUp":
      return spread(s, lieBack(s, 1 - k, t));
    case "stand":
      return spread(s, sitPhase(upAt(s.stand, s.look, t), lieSeat(s), 1 - k, t, true));
    case "toEast":
      return spread(s, blend(upAt(s.stand, s.look, t), standAt(END_Z), smooth(k)));
    case "kneelE":
      return shown(kneelTo(standAt(END_Z), smooth(k)), OPEN);
    case "close1": {
      const r = folds([0, 0, 0], k, 1, false);
      return working(s, END_Z, r.a, 1, r.hand, t);
    }
    case "riseE":
      return shown(kneelTo(standAt(END_Z), 1 - smooth(k)), [0, Math.PI, 0]);
    case "toWest":
      return shown(blend(standAt(END_Z), standAt(-END_Z), smooth(k)), [0, Math.PI, 0]);
    case "kneelW":
      return shown(kneelTo(standAt(-END_Z), smooth(k)), [0, Math.PI, 0]);
    case "close0": {
      const r = folds([0, Math.PI, 0], k, 0, false);
      return working(s, -END_Z, r.a, 0, r.hand, t);
    }
    case "riseW":
      return shown(kneelTo(standAt(-END_Z), 1 - smooth(k)), [Math.PI, Math.PI, 0]);
    case "toMid":
      return shown(blend(standAt(-END_Z), standAt(0), smooth(k)), [Math.PI, Math.PI, 0]);
    case "kneelM":
      return shown(kneelTo(standAt(0), smooth(k)), [Math.PI, Math.PI, 0]);
    case "close2": {
      const r = folds([Math.PI, Math.PI, 0], k, 2, false);
      return working(s, 0, r.a, 2, r.hand, t);
    }
    case "pick": {
      const f = kneelAt(s, 0, 1 - smooth(k) * 0.4, t);
      const carry = carriedFrom(upAt(s.stand, s.look, t));
      const kk = smooth(k);
      const origin = lerp3(o.origin, carry.origin, kk);
      const yaw = angleLerp(o.yaw, carry.yaw, kk);
      holding(f, gripsFor(f, origin, yaw, STACK.top));
      f.held = towelHeld(origin, yaw, f.heading, FOLDED);
      return f;
    }
    default:
      return carrying(blend(kneelAt(s, 0, 0.6, t), upAt(s.stand, s.look, t), smooth(k)));
  }
}

const STAGES: Stages = {
  take: takeTowel,
  wait: (_ctx, src, _s, _lt, _slack, t) => carrying(upAt(src.stand, src.look, t)),
  carry: (_ctx, f) => carrying(f),
  arrive: (_ctx, s, _lt, _slack, t) => carrying(upAt(s.stand, s.look, t)),
  settle: settleTowel,
  work: (_ctx, s, t) => spread(s, lieFrame(s, t, lieArm(t % TOWEL_LOOP))),
  leave: leaveTowel,
  put: putTowel,
};

// Lying on the towel, long hair lies spread on it behind the head (the hair's block shapes reach a little below the
// towel's top); everything else stays clear of the sand.
const ALLOW = [
  { body: /^body\.hair\..+$/, part: /^floor$/ },
  { body: /^(hips|spine|chest|neck|head|thigh\.[LR]|shin\.[LR]|foot\.[LR]|upperArm\.[LR]|forearm\.[LR]|hand\.[LR]|body\.hair\..+)$/, part: /^towel\./ },
  { body: /^(hand|forearm)\.[LR]$/, part: /^shelf\.(board|towels|carcass)/ },
];

export const plajTowel: MoveDef = tripMove("plaj_towel", TOWEL_TRIP, TOWEL_PANEL, TOWEL_LOOP, STAGES, { allow: ALLOW });

export type { Point };
