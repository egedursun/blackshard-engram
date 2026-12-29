import type { Vec3 } from "../../../character/pose";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { angleLerp, sample, type Path } from "../../path";
import { PLAJ_CONTACT as C } from "../../../station/plaj/contact";
import { blend, type Frame, type Held } from "../../frame";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { body, clamp01, held, lerp3, pathOf, seated, sitPhase, type Seat } from "../kit";
import { lying, reachTo } from "../private/util";
import { bow, grip, pivot, sm } from "../salon/common";
import { kneelLow, leanTo, restHand } from "./pose";
import { dirOf } from "../spa/common";
import type { Ctx, MoveDef, Spot, Stopped } from "../types";
import { HANDOVER, route, stroll, tripEnter, tripMove, upAt, type Stages, type TripTimes } from "./trip";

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

export const TOWEL_ROLL = "plaj.towel.roll";

// The towel's panels as held props, in a frame at `origin` (the towel frame's origin on the sand) turned to `yaw`.
// The head panel is always drawn by the roll prop, flat at state 0 and rolled up to `roll` (0..1, the towel open),
// so rolling it never swaps one prop for another.
export function towelHeld(origin: Vec3, yaw: number, heading: number, a: Folds, roll = 0, opacity = 1): Held[] {
  return panelsAt(a).map((p, i) => {
    const place = { at: toWorldAt(origin, yaw, p.at[0], p.at[1], p.at[2]), rot: [p.turn, yaw - heading, 0] as Vec3 };
    if (i === 0) return held(TOWEL_ROLL, null, opacity, { ...place, pose: roll * ROLL_STATES });
    return held(TOWEL_PANEL, null, opacity, place);
  });
}

// How many steps the roll prop has between flat (0) and rolled (ROLL_STATES).
export const ROLL_STATES = C.towel.roll.states;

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

export const TOWEL_TRIP: TripTimes = { kind: "plaj_towel", source: "plaj_towel_shelf", core: 2.2, grip: 1.1, pivot: 0.6, budget: 11.5, settle: 29.3, leave: 33.5, put: 2.4, release: 1.3, slackAt: "source", undoSeconds: (q, s) => towelUndoSeconds(q, s) };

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

// Where the engram works on the towel (towel frame), down on both knees. Kneeling, a hand reaches the sand only about
// below its shoulder, so each place is set with what the hands take from the sand just there: at the stand side
// beside the folded towel (KM) to lay it down, pick it up and open the half fold and the head end's fold, beside the
// foot half (KP) to open the foot end's fold and close the half fold, and beyond each end, facing along the towel, to
// roll and unroll the pillow and fold the head end in (KH), and to fold the foot end in (KE). A fold's free edge is
// lifted from the sand to upright over its hinge and let go, and the panels fall over by themselves. Every move between
// them is a walk with steps round the towel: up, a turn to the way, the walk, down again.
const EDGE = { x: T.w / 2 - 0.05, ahead: 0.43, apart: 0.19 };
const KX = EDGE.x + EDGE.ahead;
const ZE = T.len / 2 + 0.4;

type At = { x: number; z: number };
const KM: At = { x: KX, z: STACK.mid };
const KP: At = { x: KX, z: -STACK.mid };
const KH: At = { x: 0, z: -ZE };
const KE: At = { x: 0, z: ZE };

function ptOf(s: Spot, p: At): Point {
  const w = s.model(p.x, 0, p.z);
  return { x: w[0], y: w[2] };
}

// Facing the towel from its stand side, along it from its head end towards its foot, and from its foot towards its head.
const side = (s: Spot) => dirOf(s, -Math.PI / 2);
const along = (s: Spot) => dirOf(s, 0);
const back = (s: Spot) => dirOf(s, Math.PI);

// The heading kneeling at a place.
function facingAt(s: Spot, p: At): number {
  return p === KH ? along(s) : p === KE ? back(s) : side(s);
}

// Kneeling at p facing `heading`, down `depth`, leant forward `pitch`.
function kneelOn(s: Spot, p: At, heading: number, depth: number, pitch: number, t: number): Frame {
  return kneelLow(upAt(ptOf(s, p), heading, t), depth, pitch);
}

// The lean that brings a hand to a world point from kneeling at p facing `heading` (the shoulder on the point's side).
function leanFor(s: Spot, p: At, heading: number, target: Vec3): number {
  const at = ptOf(s, p);
  const r = rightOf(heading);
  const across = (target[0] - at.x) * r.x + (target[2] - at.y) * r.y;
  return leanTo(at, heading, target, Math.sign(across));
}

function towelOrigin(s: Spot): { origin: Vec3; yaw: number } {
  const o = s.model(0, C.ground, 0);
  return { origin: o, yaw: s.place.yaw };
}

// The lean of the body between working moves at a kneeling place: down over the towel's near edge (at the head end,
// over the head edge), the free hand on the sand.
function restLean(s: Spot, p: At): number {
  if (p === KH || p === KE) return leanFor(s, p, facingAt(s, p), onPlace(s, 0, 0.024, Math.sign(p.z) * (T.len / 2)));
  return leanFor(s, p, side(s), onPlace(s, EDGE.x, 0.05, p.z));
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

// One fold's open (or close) over `q` 0..1: the hand carries the free edge up to upright, then lets go and the
// panels fall over the rest of the way.
// The hand reaches in over the first fifth, and comes back at the end.
const REACH = 0.2;

function folds(open: number[], q: number, k: number, opening: boolean): { a: Folds; hand: number } {
  const a = [...open] as Folds;
  if (opening) {
    const lead = 0.72;
    const u = clamp01((q - REACH) / (lead - REACH));
    a[k] = q < lead ? Math.PI * (1 - 0.5 * smooth(u)) : (Math.PI / 2) * (1 - smooth((q - lead) / (1 - lead)) ** 2);
    return { a, hand: q < lead ? smooth(clamp01(q / REACH)) : 1 - smooth(clamp01((q - lead) / 0.2)) };
  }
  // Closing: the edge picked up from the sand and lifted to upright, then let go to fall over.
  const lead = 0.62;
  const u = clamp01((q - REACH) / (lead - REACH));
  a[k] = q < lead ? (Math.PI / 2) * smooth(u) : (Math.PI / 2) * (1 + smooth((q - lead) / (1 - lead)) ** 2);
  return { a, hand: q < lead ? smooth(clamp01(q / REACH)) : 1 - smooth(clamp01((q - lead) / 0.2)) };
}

// From the side, a fold's free edge is taken by its corner at the towel's near edge with one hand (the hand on the side
// the edge starts from); from an end, with both hands, either side of its middle. A hand not on the towel rests on the
// sand below its shoulder while the body leans down, and a hand that lets go comes back to its rest the same way, so
// neither hand ever drops out of reach or swings free.

// Both hands at their rests for kneeling at p facing `heading`, leant `pitch`, weight w on them.
function resting(s: Spot, f: Frame, p: At, heading: number, pitch: number, w: number): Frame {
  const at = ptOf(s, p);
  f.hands.L = grip(restHand(at, heading, pitch, -1, C.ground), { w, elbow: [0.6, -1, 0] });
  f.hands.R = grip(restHand(at, heading, pitch, 1, C.ground), { w, elbow: [-0.6, -1, 0] });
  return f;
}

// Going down to (or up from) kneeling at p, depth d: the hands come to their rests as the body gets down.
function lowAt(s: Spot, p: At, heading: number, d: number, pitch: number, t: number): Frame {
  return resting(s, kneelOn(s, p, heading, d, pitch, t), p, heading, pitch * d, d);
}

function working(s: Spot, p: At, a: Folds, k: number, w: number, t: number, start: Folds): Frame {
  if (p === KH || p === KE) return endWork(s, p, a, k, w, t);
  const target = edgeOf(s, k, a, EDGE.x);
  const at = ptOf(s, p);
  const h = side(s);
  const r = rightOf(h);
  const from = edgeOf(s, k, start, EDGE.x);
  const use: "L" | "R" = (from[0] - at.x) * r.x + (from[2] - at.y) * r.y > 0 ? "R" : "L";
  const lean = leanFor(s, p, h, target) * w + restLean(s, p) * (1 - w);
  const f = resting(s, kneelOn(s, p, h, 1, lean, t), p, h, lean, 1);
  const rest = f.hands[use]!.p;
  f.hands[use] = grip(lerp3(rest, target, smooth(w)), { w: 1, elbow: use === "L" ? [0.8, -1, -0.2] : [-0.8, -1, -0.2] });
  const o = towelOrigin(s);
  f.held = towelHeld(o.origin, o.yaw, f.heading, a);
  f.look = { p: target, w: 0.6 };
  return f;
}

// Both hands on fold k's free edge from an end.
function endWork(s: Spot, p: At, a: Folds, k: number, w: number, t: number): Frame {
  const h = facingAt(s, p);
  const mid = edgeOf(s, k, a, 0);
  const lean = leanFor(s, p, h, mid) * w + restLean(s, p) * (1 - w);
  const f = resting(s, kneelOn(s, p, h, 1, lean, t), p, h, lean, 1);
  const hands = leftRight(f, edgeOf(s, k, a, EDGE.apart), edgeOf(s, k, a, -EDGE.apart));
  holding(f, [lerp3(f.hands.L!.p, hands[0], smooth(w)), lerp3(f.hands.R!.p, hands[1], smooth(w))], 1);
  const o = towelOrigin(s);
  f.held = towelHeld(o.origin, o.yaw, f.heading, a);
  f.look = { p: mid, w: 0.6 };
  return f;
}

// The head end rolled into a low pillow (towel frame): `len` of the towel rolled up from its edge into a square roll
// `side` high. The roll prop draws the head panel's flat rest and the roll for each of its states.
export const ROLL = { len: C.towel.roll.len, side: C.towel.roll.side, apart: EDGE.apart };

// The roll's middle (towel frame z, and its top) at roll r 0..1.
function rollAt(r: number): { z: number; top: number } {
  const side = ROLL.side * Math.sqrt(clamp01(r));
  return { z: -T.len / 2 + ROLL.len * clamp01(r) - side / 2, top: side };
}

// Kneeling at the head end, the hands on top of the roll (w their weight on it) as it is rolled to r.
function rolling(s: Spot, r: number, w: number, t: number): Frame {
  const at = rollAt(r);
  const y = Math.max(at.top, 0.012) + 0.012;
  const mid = onPlace(s, 0, y, at.z);
  const lean = leanFor(s, KH, along(s), mid) * w + restLean(s, KH) * (1 - w);
  const f = resting(s, kneelOn(s, KH, along(s), 1, lean, t), KH, along(s), lean, 1);
  const hands = leftRight(f, onPlace(s, ROLL.apart, y, at.z), onPlace(s, -ROLL.apart, y, at.z));
  holding(f, [lerp3(f.hands.L!.p, hands[0], smooth(w)), lerp3(f.hands.R!.p, hands[1], smooth(w))], 1);
  const o = towelOrigin(s);
  f.held = towelHeld(o.origin, o.yaw, f.heading, OPEN, r);
  f.look = { p: lerp3(hands[0], hands[1], 0.5), w: 0.6 };
  return f;
}

// Lying on the towel: the root over the towel's middle, the shoulders tipped up a little and the back of the head on
// the roll at the head end (the skull on its top; long hair settles into it), as on a lounger.
export const LIE = { root: -0.1, surface: C.ground + T.t, arm: 0.35, spine: 0.05, chest: 0.05, neck: 0.5, head: -0.2 };

function lieFrame(s: Spot, t: number, arm: number): Frame {
  const p = s.model(0, 0, LIE.root);
  const f = lying(p[0], p[2], dirOf(s, 0), LIE.surface, t);
  for (const [sd, k] of [
    ["L", 1],
    ["R", -1],
  ] as const)
    f.feet[sd] = { p: [k * 0.12, LIE.surface + 0.06, 0.92], knee: [k * 0.1, 1, 0.2] };
  const hips = LIE.surface + 0.12;
  reachTo(f, "L", body(f, [0.27, hips - 0.01, 0.1]), 1, { elbow: [1, 0.2, -0.2] });
  const restR = body(f, [-0.27, hips - 0.01, 0.1]);
  const headR = body(f, [-0.18, hips + 0.16, -0.36]);
  reachTo(f, "R", lerp3(restR, headR, smooth(arm)), 1, { elbow: [-1, 0.3 + 0.5 * arm, -0.2] });
  nudge(f.body, "chest", -0.012 * Math.sin((t / 4.8) * Math.PI * 2));
  // The shoulders and head rest raised on the roll at the head end: the chest tips up from the spine, the head
  // level on top of the roll, the chin a little in.
  nudge(f.body, "spine", LIE.spine);
  nudge(f.body, "chest", LIE.chest);
  nudge(f.body, "neck", LIE.neck);
  nudge(f.body, "head", LIE.head);
  return f;
}

// Sitting on the towel's middle facing its foot, the legs out along it, before lying back.
function lieSeat(s: Spot): Seat {
  const p = s.model(0, 0, 0.1);
  return { x: p[0], y: p[2], heading: dirOf(s, 0), height: LIE.surface + 0.04, feet: 0.62 };
}

export const TOWEL_LOOP = 16;

function lieArm(t: number): number {
  return sm(t, 4, 5.6) - sm(t, 11, 12.6);
}

function spread(s: Spot, f: Frame, roll = 1): Frame {
  const o = towelOrigin(s);
  f.held = towelHeld(o.origin, o.yaw, f.heading, OPEN, roll);
  return f;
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
  // The hands come down flat on the towel beside the hips as the body starts back and stay there, propping it; they
  // move out to where they rest lying as it lies down.
  const hips = LIE.surface + 0.12;
  // From the lap (where sitting leaves them) the hands go down beside the hips over the first third.
  const w = smooth(clamp01(k / 0.3));
  const out = 0.22 + 0.05 * smooth(k);
  for (const [side, x, elbow] of [
    ["L", out, [1, 0.2, -0.2]],
    ["R", -out, [-1, 0.3, -0.2]],
  ] as const) {
    const lap = a.hands[side];
    const lying = b.hands[side];
    const beside = body(f, [x, hips - 0.01, 0.1]);
    const to = lying ? lerp3(beside, lying.p, smooth(k)) : beside;
    const bend: Vec3 = lap?.elbow ? lerp3(lap.elbow, [...elbow] as Vec3, w) : ([...elbow] as Vec3);
    f.hands[side] = { p: lap ? lerp3(lap.p, to, w) : to, w: 1, elbow: bend };
  }
  return f;
}

// A walk between two places round the towel, k 0..1 over `secs`: a turn on the spot to the way, then the walk with its
// own steps along the walking grid's route (round the towel and whatever stands near it), its end turning to `h1`.
const TURN = 0.3;
const END_TURN = 0.6;

function walkAround(s: Spot, from: At, to: At, h0: number, h1: number, k: number, secs: number, t: number): Frame {
  return walkWay(wayOf(s, from, to), h0, h1, k, secs, t);
}

function wayOf(s: Spot, from: At, to: At): Path {
  return route(from === HOME ? s.stand : ptOf(s, from), to === HOME ? s.stand : ptOf(s, to)).path;
}

function walkWay(way: Path, h0: number, h1: number, k: number, secs: number, t: number): Frame {
  // The heading the walk's first frame has: the way's, already turning to h1 when the whole walk is within the
  // track's end turn (pathTrack turns over the last 0.6 m), so the turn on the spot ends exactly there.
  const s0 = sample(way, 0).heading;
  const out = way.length < END_TURN ? angleLerp(s0, h1, smooth(1 - way.length / END_TURN)) : s0;
  const turnK = TURN / secs;
  const p = way.points[0];
  if (k < turnK) return pivot(upAt(p, h0, t), h0, out, k / turnK);
  return stroll(way, (k - turnK) / (1 - turnK), secs - TURN, t, h1);
}

// The place's stand, as a walk's end.
const HOME: At = { x: NaN, z: NaN };

// The stages laying the towel out, in order, each with its length in seconds. A stop while settling in plays them
// back from where it got.
export type Stage = { name: string; dur: number };
export const SETTLE: Stage[] = [
  { name: "approach", dur: 1.4 },
  { name: "kneel", dur: 0.9 },
  { name: "lay", dur: 1.6 },
  { name: "open2", dur: 1.8 },
  { name: "open0", dur: 1.6 },
  { name: "riseM", dur: 0.7 },
  { name: "toP", dur: 1.3 },
  { name: "kneelP", dur: 0.8 },
  { name: "open1", dur: 1.6 },
  { name: "riseP", dur: 0.7 },
  { name: "toHead", dur: 4.5 },
  { name: "kneelH", dur: 0.8 },
  { name: "roll", dur: 1.8 },
  { name: "riseH", dur: 0.7 },
  { name: "toStand", dur: 4.7 },
  { name: "sit", dur: 2.2 },
  { name: "lie", dur: 2.2 },
];

// Folding it up from lying on it: sit up, stand, unroll the pillow and fold the head end in from beyond the head,
// fold the foot end in from beyond the foot, the half fold from beside the foot half, pick the towel up from beside
// it and go back to the stand with it.
const LEAVE: Stage[] = [
  { name: "sitUp", dur: 2.2 },
  { name: "standUp", dur: 2.2 },
  { name: "toHead", dur: 4.7 },
  { name: "kneelH", dur: 0.8 },
  { name: "unroll", dur: 1.8 },
  { name: "close0", dur: 1.6 },
  { name: "riseH", dur: 0.7 },
  { name: "toFoot", dur: 4.6 },
  { name: "kneelE", dur: 0.8 },
  { name: "close1", dur: 1.6 },
  { name: "riseE", dur: 0.7 },
  { name: "toP", dur: 2.6 },
  { name: "kneelP", dur: 0.8 },
  { name: "close2", dur: 1.7 },
  { name: "riseP", dur: 0.7 },
  { name: "toM", dur: 1.3 },
  { name: "kneelM", dur: 0.8 },
  { name: "pick", dur: 1.6 },
  { name: "rise", dur: 0.9 },
  { name: "toStand", dur: 1.4 },
];

const sum = (list: Stage[]) => list.reduce((a, x) => a + x.dur, 0);
// Their lengths, TOWEL_TRIP.settle and TOWEL_TRIP.leave (tests/plaj/towel.test.ts holds them equal).
export const SETTLE_SECONDS = sum(SETTLE);
export const LEAVE_SECONDS = sum(LEAVE);

function stageAt(list: Stage[], q: number): { name: string; k: number; dur: number } {
  let at = 0;
  const t = clamp01(q) * sum(list);
  for (const x of list) {
    if (t < at + x.dur) return { name: x.name, k: (t - at) / x.dur, dur: x.dur };
    at += x.dur;
  }
  const last = list[list.length - 1];
  return { name: last.name, k: 1, dur: last.dur };
}

const LAID: Folds = FOLDED;
const ENDS_IN: Folds = [Math.PI, Math.PI, 0];
const HEAD_OPEN: Folds = [0, Math.PI, 0];
const HEAD_IN: Folds = [Math.PI, 0, 0];

// A walk stage as progress k over `secs`, or played back (walked forwards the other way) for a stop.
// Played back, the walk goes back along the very way it came (so a stop mid-walk turns back where it stands).
function walkStage(s: Spot, from: At, to: At, h0: number, h1: number, k: number, secs: number, t: number, back: boolean): Frame {
  if (!back) return walkAround(s, from, to, h0, h1, k, secs, t);
  const fwd = wayOf(s, from, to);
  return walkWay(pathOf([...fwd.points].reverse()), h1, h0, 1 - k, secs, t);
}

// The settle's frame at stage `name`, progress k; `back` plays it back for a stop at the same k (a fold put back as
// it came).
function settleStage(s: Spot, name: string, k: number, dur: number, t: number, bk: boolean): Frame {
  const o = towelOrigin(s);
  const shown = (f: Frame, a: Folds, roll = 0) => {
    f.held = towelHeld(o.origin, o.yaw, f.heading, a, roll);
    return f;
  };
  const open = (start: Folds, fold: number) => folds(start, k, fold, true);
  switch (name) {
    case "approach":
      return carrying(walkStage(s, HOME, KM, s.look, side(s), k, dur, t, bk));
    case "kneel":
      return carrying(kneelOn(s, KM, side(s), smooth(k), 0, t));
    case "lay":
      return laying(s, k, t);
    case "open2": {
      const r = open(LAID, 2);
      return working(s, KM, r.a, 2, r.hand, t, LAID);
    }
    case "open0": {
      const r = open(ENDS_IN, 0);
      return working(s, KM, r.a, 0, r.hand, t, ENDS_IN);
    }
    case "riseM":
      return shown(lowAt(s, KM, side(s), 1 - smooth(k), restLean(s, KM), t), HEAD_OPEN);
    case "toP":
      return shown(walkStage(s, KM, KP, side(s), side(s), k, dur, t, bk), HEAD_OPEN);
    case "kneelP":
      return shown(lowAt(s, KP, side(s), smooth(k), restLean(s, KP), t), HEAD_OPEN);
    case "open1": {
      const r = open(HEAD_OPEN, 1);
      return working(s, KP, r.a, 1, r.hand, t, HEAD_OPEN);
    }
    case "riseP":
      return shown(lowAt(s, KP, side(s), 1 - smooth(k), restLean(s, KP), t), OPEN);
    case "toHead":
      return shown(walkStage(s, KP, KH, side(s), along(s), k, dur, t, bk), OPEN);
    case "kneelH":
      return shown(lowAt(s, KH, along(s), smooth(k), restLean(s, KH), t), OPEN);
    case "roll":
      return rollStage(s, k, t);
    case "riseH":
      return shown(lowAt(s, KH, along(s), 1 - smooth(k), restLean(s, KH), t), OPEN, 1);
    case "toStand":
      return shown(walkStage(s, KH, HOME, along(s), s.look, k, dur, t, bk), OPEN, 1);
    case "sit":
      return spread(s, sitPhase(upAt(s.stand, s.look, t), lieSeat(s), k, t, true));
    default:
      return spread(s, lieBack(s, k, t));
  }
}

// The roll stage, k 0..1 (rolling; played backwards it unrolls): the hands come to the edge, roll it, come back.
function rollStage(s: Spot, k: number, t: number): Frame {
  const r = smooth(clamp01((k - 0.15) / 0.7));
  const w = smooth(clamp01(k / 0.15)) * (1 - smooth(clamp01((k - 0.85) / 0.15)));
  return rolling(s, r, w, t);
}

// Laying the folded towel down from the carry (k 0..1; backwards it is picked up): lowered over the first 4/5, the
// body leaning down with it; then the hands let go and come back to their rests.
function laying(s: Spot, k: number, t: number): Frame {
  const o = towelOrigin(s);
  const kk = smooth(clamp01(k / 0.8));
  const carry = carriedFrom(kneelOn(s, KM, side(s), 1, 0, t));
  const origin = lerp3(carry.origin, o.origin, kk);
  const yaw = angleLerp(carry.yaw, o.yaw, kk);
  const hand = 1 - smooth(clamp01((k - 0.8) / 0.2));
  const g = gripsFor(kneelOn(s, KM, side(s), 1, 0, t), origin, yaw, STACK.top);
  const mid = lerp3(g[0], g[1], 0.5);
  const lean = leanFor(s, KM, side(s), mid) * hand * smooth(clamp01(k / 0.25)) + restLean(s, KM) * (1 - hand);
  const f = resting(s, kneelOn(s, KM, side(s), 1, lean, t), KM, side(s), lean, 1);
  const g2 = gripsFor(f, origin, yaw, STACK.top);
  holding(f, [lerp3(f.hands.L!.p, g2[0], hand), lerp3(f.hands.R!.p, g2[1], hand)], 1);
  f.held = towelHeld(origin, yaw, f.heading, LAID);
  return f;
}

// The leave's frame at stage `name`, progress k.
function leaveStage(s: Spot, name: string, k: number, dur: number, t: number): Frame {
  const o = towelOrigin(s);
  const shown = (f: Frame, a: Folds, roll = 0) => {
    f.held = towelHeld(o.origin, o.yaw, f.heading, a, roll);
    return f;
  };
  switch (name) {
    case "sitUp":
      return spread(s, lieBack(s, 1 - k, t));
    case "standUp":
      return spread(s, sitPhase(upAt(s.stand, s.look, t), lieSeat(s), 1 - k, t, true));
    case "toHead":
      return shown(walkAround(s, HOME, KH, s.look, along(s), k, dur, t), OPEN, 1);
    case "kneelH":
      return shown(lowAt(s, KH, along(s), smooth(k), restLean(s, KH), t), OPEN, 1);
    case "unroll":
      return rollStage(s, 1 - k, t);
    case "close0": {
      const r = folds(OPEN, k, 0, false);
      return working(s, KH, r.a, 0, r.hand, t, OPEN);
    }
    case "riseH":
      return shown(lowAt(s, KH, along(s), 1 - smooth(k), restLean(s, KH), t), HEAD_IN);
    case "toFoot":
      return shown(walkAround(s, KH, KE, along(s), back(s), k, dur, t), HEAD_IN);
    case "kneelE":
      return shown(lowAt(s, KE, back(s), smooth(k), restLean(s, KE), t), HEAD_IN);
    case "close1": {
      const r = folds(HEAD_IN, k, 1, false);
      return working(s, KE, r.a, 1, r.hand, t, HEAD_IN);
    }
    case "riseE":
      return shown(lowAt(s, KE, back(s), 1 - smooth(k), restLean(s, KE), t), ENDS_IN);
    case "toP":
      return shown(walkAround(s, KE, KP, back(s), side(s), k, dur, t), ENDS_IN);
    case "kneelP":
      return shown(lowAt(s, KP, side(s), smooth(k), restLean(s, KP), t), ENDS_IN);
    case "close2": {
      const r = folds(ENDS_IN, k, 2, false);
      return working(s, KP, r.a, 2, r.hand, t, ENDS_IN);
    }
    case "riseP":
      return shown(lowAt(s, KP, side(s), 1 - smooth(k), restLean(s, KP), t), LAID);
    case "toM":
      return shown(walkAround(s, KP, KM, side(s), side(s), k, dur, t), LAID);
    case "kneelM":
      return shown(lowAt(s, KM, side(s), smooth(k), restLean(s, KM), t), LAID);
    case "pick":
      return laying(s, 1 - k, t);
    case "rise":
      return carrying(kneelOn(s, KM, side(s), 1 - smooth(k), 0, t));
    default:
      return carrying(walkAround(s, KM, HOME, side(s), s.look, k, dur, t));
  }
}

// Every walk the towel's settle and leave make round the towel at a copy, with the seconds its route takes at a
// stroll and the stage's own length less the turn before it (tests/plaj/towel.test.ts holds the first within the
// second, so no walk round the towel hurries).
export function towelWalks(s: Spot): { stage: string; seconds: number; budget: number }[] {
  const at = (p: At) => (p === HOME ? s.stand : ptOf(s, p));
  const walks: [Stage[], string, At, At][] = [
    [SETTLE, "approach", HOME, KM],
    [SETTLE, "toP", KM, KP],
    [SETTLE, "toHead", KP, KH],
    [SETTLE, "toStand", KH, HOME],
    [LEAVE, "toHead", HOME, KH],
    [LEAVE, "toFoot", KH, KE],
    [LEAVE, "toP", KE, KP],
    [LEAVE, "toM", KP, KM],
    [LEAVE, "toStand", KM, HOME],
  ];
  return walks.map(([list, stage, a, b]) => ({ stage: `${list === SETTLE ? "settle" : "leave"} ${stage}`, seconds: route(at(a), at(b)).seconds, budget: list.find((x) => x.name === stage)!.dur - TURN }));
}

function settleTowel(_ctx: Ctx, s: Spot, q: number, t: number): Frame {
  const { name, k, dur } = stageAt(SETTLE, q);
  return settleStage(s, name, k, dur, t, false);
}

// The leave (q 0..1). After a stop while settling in, the trip calls it from 1 - (where the settle got) to 1: the
// settle played back from there.

// ---- folding up after a stop while laying out -----------------------------------------------------------------------

// A step of the fold-up after a stop, its length and its frame at k 0..1.
type Step = { dur: number; frame: (k: number, t: number) => Frame };

// How the towel lies at a point of the settle: its folds, how far its head end is rolled, and whether it is on the
// sand at all (before that it is still carried or being laid down).
function towelAt(name: string, k: number): { a: Folds; roll: number; down: boolean } {
  const i = SETTLE.findIndex((x) => x.name === name);
  const at = (n: string) => SETTLE.findIndex((x) => x.name === n);
  if (i < at("lay") || (name === "lay" && k < 0.8)) return { a: LAID, roll: 0, down: false };
  if (name === "lay") return { a: LAID, roll: 0, down: true };
  if (name === "open2") return { a: folds(LAID, k, 2, true).a, roll: 0, down: true };
  if (name === "open0") return { a: folds(ENDS_IN, k, 0, true).a, roll: 0, down: true };
  if (i < at("open1")) return { a: HEAD_OPEN, roll: 0, down: true };
  if (name === "open1") return { a: folds(HEAD_OPEN, k, 1, true).a, roll: 0, down: true };
  if (i < at("roll")) return { a: OPEN, roll: 0, down: true };
  if (name === "roll") return { a: OPEN, roll: smooth(clamp01((k - 0.15) / 0.7)), down: true };
  return { a: OPEN, roll: 1, down: true };
}

const OPEN_LEAD = 0.72;
const ROLL_STEP = 1.8;

// The fold-up from a stop at settle progress q0. Before the towel is down: the settle played back (the towel is still
// in the hands). After: whatever is moving is first finished the way it was going (an edge still in the hand is laid
// back down, one already let go falls the rest of the way, a half-rolled pillow is unrolled with both hands), the
// engram gets up (or back up from sitting or lying), then, as when folding it up after lying on it, it unrolls the
// pillow and folds the head end in from beyond the head, the foot end from beyond the foot, the half fold from beside
// the foot half, picks the towel up from beside it and walks back to the stand with it, doing only what is undone.
function undoPlan(s: Spot, q0: number): Step[] {
  const at = stageAt(SETTLE, q0);
  const lie = towelAt(at.name, at.k);
  if (!lie.down) return [{ dur: q0 * SETTLE_SECONDS, frame: (k, t) => settleTowelBack(s, q0 * (1 - k), t) }];
  const steps: Step[] = [];
  let a = lie.a;
  let roll = lie.roll;
  const shown = (f: Frame, folds: Folds, r: number) => {
    const o = towelOrigin(s);
    f.held = towelHeld(o.origin, o.yaw, f.heading, folds, r);
    return f;
  };
  // 1. Finish what is moving, and get up.
  let place: At | null = null;
  let point: Point | null = null;
  let heading = s.look;
  const name = at.name;
  const k0 = at.k;
  const span = (from: number, to: number, dur: number, f: (k: number, t: number) => Frame) => steps.push({ dur: Math.abs(to - from) * dur, frame: (k, t) => f(from + (to - from) * k, t) });
  const fold = (st: string): [number, At, Folds] | null =>
    st === "open2" ? [2, KM, LAID] : st === "open0" ? [0, KM, ENDS_IN] : st === "open1" ? [1, KP, HEAD_OPEN] : null;
  const f0 = fold(name);
  if (name === "lay") {
    span(k0, 1, stageDur("lay"), (k, t) => laying(s, k, t));
    place = KM;
  } else if (f0) {
    const [n, p, start] = f0;
    const dur = stageDur(name);
    if (k0 < OPEN_LEAD) {
      span(k0, 0, dur, (k, t) => working(s, p, folds(start, k, n, true).a, n, folds(start, k, n, true).hand, t, start));
      a = start;
    } else {
      span(k0, 1, dur, (k, t) => working(s, p, folds(start, k, n, true).a, n, folds(start, k, n, true).hand, t, start));
      a = folds(start, 1, n, true).a;
    }
    place = p;
  } else if (name === "roll") {
    span(k0, 0, ROLL_STEP, (k, t) => rollStage(s, k, t));
    roll = 0;
    place = KH;
  } else if (name === "kneelH" || name === "kneelP") {
    const p = name === "kneelH" ? KH : KP;
    const now = a;
    span(k0, 1, stageDur(name), (k, t) => shown(lowAt(s, p, facingAt(s, p), smooth(k), restLean(s, p), t), now, roll));
    place = p;
  } else if (name === "riseM" || name === "riseP" || name === "riseH") {
    const p = name === "riseM" ? KM : name === "riseP" ? KP : KH;
    const now = a;
    const r = roll;
    span(k0, 1, stageDur(name), (k, t) => shown(lowAt(s, p, facingAt(s, p), 1 - smooth(k), restLean(s, p), t), now, r));
    point = ptOf(s, p);
    heading = facingAt(s, p);
  } else if (name === "toP" || name === "toHead" || name === "toStand") {
    // Walking on: the walk carries on to where it was going.
    const to = name === "toP" ? KP : name === "toHead" ? KH : HOME;
    const now = a;
    const r = roll;
    span(k0, 1, stageDur(name), (k, t) => shown(settleStage(s, name, k, stageDur(name), t, false), now, r));
    point = to === HOME ? s.stand : ptOf(s, to);
    heading = to === HOME ? s.look : facingAt(s, to);
  } else {
    // Sitting down or lying back on it: back up to standing at the stand.
    if (name === "lie") span(k0, 0, stageDur("lie"), (k, t) => spread(s, lieBack(s, k, t)));
    const from = name === "lie" ? 1 : k0;
    span(from, 0, stageDur("sit"), (k, t) => spread(s, sitPhase(upAt(s.stand, s.look, t), lieSeat(s), k, t, true)));
    point = s.stand;
    heading = s.look;
  }
  // A kneeling place reached above stays kneeling for the next action there, or gets up.
  const needs: [At, string][] = [];
  if (roll > 0) needs.push([KH, "unroll"]);
  if (a[0] < Math.PI - 1e-6) needs.push([KH, "close0"]);
  if (a[1] < Math.PI - 1e-6) needs.push([KE, "close1"]);
  if (a[2] < Math.PI - 1e-6) needs.push([KP, "close2"]);
  needs.push([KM, "pick"]);
  const rise = (p: At, folds: Folds, r: number) => steps.push({ dur: 0.7, frame: (k, t) => shown(lowAt(s, p, facingAt(s, p), 1 - smooth(k), restLean(s, p), t), folds, r) });
  for (const [p, act] of needs) {
    if (place !== p) {
      if (place) {
        rise(place, a, roll);
        point = ptOf(s, place);
        heading = facingAt(s, place);
        place = null;
      }
      // Walk round the towel to the place, and kneel.
      const from = point!;
      const way = route(from, ptOf(s, p)).path;
      const dur = Math.max(1.0, way.length / PACE_ROUND + TURN);
      const h0 = heading;
      const folds0 = a;
      const r0 = roll;
      steps.push({ dur, frame: (k, t) => shown(walkWay(way, h0, facingAt(s, p), k, dur, t), folds0, r0) });
      steps.push({ dur: 0.8, frame: (k, t) => shown(lowAt(s, p, facingAt(s, p), smooth(k), restLean(s, p), t), folds0, r0) });
      place = p;
    }
    const start = a;
    if (act === "unroll") {
      steps.push({ dur: ROLL_STEP, frame: (k, t) => rollStage(s, 1 - k, t) });
      roll = 0;
    } else if (act === "close0" || act === "close1" || act === "close2") {
      const n = Number(act.slice(-1));
      steps.push({ dur: n === 2 ? 1.7 : 1.6, frame: (k, t) => working(s, p, folds(start, k, n, false).a, n, folds(start, k, n, false).hand, t, start) });
      a = folds(start, 1, n, false).a;
    } else {
      steps.push({ dur: 1.6, frame: (k, t) => laying(s, 1 - k, t) });
      steps.push({ dur: 0.9, frame: (k, t) => carrying(kneelOn(s, KM, side(s), 1 - smooth(k), 0, t)) });
      const way = route(ptOf(s, KM), s.stand).path;
      const dur = Math.max(1.0, way.length / PACE_ROUND + TURN);
      steps.push({ dur, frame: (k, t) => carrying(walkWay(way, side(s), s.look, k, dur, t)) });
    }
  }
  return steps;
}

// The pace of the walks round the towel in a fold-up (m/s), as the settle's own.
const PACE_ROUND = 1.2;

function stageDur(name: string): number {
  return SETTLE.find((x) => x.name === name)!.dur;
}

function settleTowelBack(s: Spot, q: number, t: number): Frame {
  const { name, k, dur } = stageAt(SETTLE, q);
  return settleStage(s, name, k, dur, t, true);
}

function planFrame(steps: Step[], e: number, t: number): Frame {
  let at = 0;
  for (const st of steps) {
    if (e < at + st.dur) return st.frame(clamp01((e - at) / Math.max(1e-6, st.dur)), t);
    at += st.dur;
  }
  const last = steps[steps.length - 1];
  return last.frame(1, t);
}

const plans = new Map<string, { steps: Step[]; total: number }>();

function planOf(s: Spot, q0: number): { steps: Step[]; total: number } {
  const key = `${s.id}|${q0.toFixed(5)}`;
  let p = plans.get(key);
  if (!p) {
    const steps = undoPlan(s, q0);
    p = { steps, total: steps.reduce((a, x) => a + x.dur, 0) };
    if (plans.size > 256) plans.clear();
    plans.set(key, p);
  }
  return p;
}

// The fold-up's length after a stop at settle progress q (TOWEL_TRIP.undoSeconds).
export function towelUndoSeconds(q: number, s: Spot): number {
  return planOf(s, q).total;
}

function leaveTowel(ctx: Ctx, s: Spot, q: number, t: number, stopped?: Stopped | null): Frame {
  if (stopped && stopped.phase === "enter") {
    // The trip calls the leave from 1 - q0 to 1 over the undo: its progress through the fold-up plan.
    const q0 = clamp01((stopped.t - (tripEnter(TOWEL_TRIP, ctx.walk) - TOWEL_TRIP.settle)) / TOWEL_TRIP.settle);
    const plan = planOf(s, q0);
    const e = q0 > 0 ? ((q - (1 - q0)) / q0) * plan.total : 0;
    return planFrame(plan.steps, clamp01(e / Math.max(1e-6, plan.total)) * plan.total, t);
  }
  const { name, k, dur } = stageAt(LEAVE, q);
  return leaveStage(s, name, k, dur, t);
}

const STAGES: Stages = {
  undo: "leave",
  seamless: true,
  take: takeTowel,
  wait: (_ctx, src, _s, _lt, _slack, t) => carrying(upAt(src.stand, src.look, t)),
  carry: (_ctx, f) => carrying(f),
  arrive: (_ctx, s, _lt, _slack, t) => carrying(upAt(s.stand, s.look, t)),
  settle: settleTowel,
  work: (_ctx, s, t) => spread(s, lieFrame(s, t, lieArm(t % TOWEL_LOOP))),
  leave: leaveTowel,
  put: putTowel,
};

// Where hair may rest into what the head and back lie on, measured over the whole lying loop for every hair style on
// both bodies (tests/plaj/towel.test.ts holds it). The head rests on the soft rolled towel; hair presses into it as
// into the spa lounger's cushion, at most `roll` deep. Long hair lies between the upper back and the towel, hidden by
// the body, at most `under.depth` deep and only within `under` (towel frame: across x, along z, between the shoulders
// and the shoulder blades). Nowhere else: not into the sand, not beside the head, not beside the body.
export const HAIR_REST = { roll: 0.0715, under: { x: 0.15, z: [-0.6, -0.51] as [number, number], depth: 0.0135 } };

// Lying on the towel, the body lies on it and the hands rest on it; kneeling, the hands are on the sand by the towel.
// The head rests on the rolled pillow, so hair never reaches the sand (tests/plaj/towel.test.ts measures it).
const ALLOW = [
  { body: /^(hips|spine|chest|neck|head|thigh\.[LR]|shin\.[LR]|foot\.[LR]|upperArm\.[LR]|forearm\.[LR]|hand\.[LR])$/, part: /^towel\./ },
  { body: /^(hand|forearm)\.[LR]$/, part: /^shelf\.(board|towels|carcass)/ },
];

// Every exit starts on the very frame the stop was made on (the leave from the loop, the fold-up from the settle), so
// the play's blend from the stopped frame is kept to a few frames: a longer one would let the hands lag the towel.
export const plajTowel: MoveDef = tripMove("plaj_towel", TOWEL_TRIP, TOWEL_PANEL, TOWEL_LOOP, STAGES, { allow: ALLOW, exitBlend: 0.002 });

export type { Point };
