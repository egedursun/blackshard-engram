import type { Vec3 } from "../../../character/pose";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { blend, clonePose, frame, type Frame } from "../../frame";
import { ANKLE, fk, jointPoint } from "../../ik";
import { smooth } from "../../sequence";
import { floorAt } from "../../spots";
import { calmBody, lieBody, nudge } from "../../stance";
import { body, clamp01, seated, standing, type Seat } from "../kit";
import type { Spot } from "../types";
import { proportionsFor, type BodyType, type Build } from "../../../character/outfit";
import { D, GROUND } from "./calm-geo";

// The calm park's bodies at rest: on a bench, sitting and lying on the grass, sitting at the jetty's end.
// Heights are the park's built ones (PARK_DIMS) above the station floor; a frame's root sits on the screen's floor
// (spots.floorAt, which the Actor adds), so `onFloor` sets the root's height above that floor.

export function onFloor(f: Frame, abs: number): Frame {
  f.rootY = abs - floorAt(f.x, f.y);
  return f;
}

// A standing hand's target for a point fixed in the world (a shelf's book, the cubby's pad): hand targets are in root
// space and the screen lifts the root onto the local floor (spots.floorAt), so the target is that much lower; `w`
// blends it in as the hand comes from a body-relative place.
export function reachTo(f: Frame, p: Vec3, w = 1): Vec3 {
  return [p[0], p[1] - floorAt(f.x, f.y) * w, p[2]];
}

// Standing at a point on the local floor (the Actor puts the root on floorAt).
export function upAt(p: Point, heading: number, t: number): Frame {
  return standing(p.x, p.y, heading, t, calmBody(t));
}

// ---- the bench ----------------------------------------------------------------------------------------------------

// `seated(height)` puts the pelvis's underside SEAT_SKIN above `height`; the bench seat sits it SEAT_REST above the
// slats, which the seat-contact gate (tests/park/calm-surfaces.test.ts) holds between 0 and 3 cm.
export const SEAT_SKIN = 0.029;
export const SEAT_REST = 0.006;

export const BENCH = {
  // The root's model z on the seat: the pelvis sits on the slats' back half, the thighs run out over the front edge.
  z: 0.035,
  side: 0,
  feet: 0.46,
  spread: 0.15,
  lean: 0.09,
};

export function benchSeat(s: Spot, side = BENCH.side): Seat {
  const p = s.model(side, 0, BENCH.z);
  return { x: p[0], y: p[2], heading: s.poseLook, height: D.bench.seat - SEAT_SKIN + SEAT_REST - floorAt(p[0], p[2]), feet: BENCH.feet, spread: BENCH.spread };
}

// Sitting back against the bench's leaning back, hands resting on the thighs.
export function onBench(s: Spot, t: number, side = BENCH.side): Frame {
  const seat = benchSeat(s, side);
  const f = seated(seat, t);
  nudge(f.body, "spine", -BENCH.lean);
  nudge(f.body, "neck", BENCH.lean * 0.6);
  return f;
}

// ---- the grass -----------------------------------------------------------------------------------------------------

// Sitting on the grass: the pelvis rests on the turf, the knees up and the feet flat in front, the hands on the
// knees. `ground` is the grass top above the station floor.
export const GRASS = {
  hips: 0.103,
  back: 0.02,
  feet: { x: 0.14, z: 0.5 },
  knee: [0.25, 1, 0.45] as Vec3,
  lean: 0.12,
  hands: { x: 0.13, up: 0.47, z: 0.36 },
  // A body whose thighs are deeper than the medium body's (fit.ts thighDeep) sets its feet `ahead` metres further
  // out per metre of that depth, so the thighs lie flatter and the deeper waist leaning over them meets them no
  // harder than the medium body's does.
  deep: { ahead: 3 },
};

// `lift` raises a body whose seat lies deeper than its build's medium (lieFit seat), so its thighs stay on the grass;
// `deep` is how much deeper its thighs are (GRASS.deep).
export function grassSit(x: number, y: number, heading: number, ground: number, t: number, lift = 0, deep = 0): Frame {
  const p = calmBody(0);
  p.hips = [0, GRASS.hips - 0.95 + lift, -GRASS.back];
  nudge(p, "spine", GRASS.lean);
  nudge(p, "chest", 0.04);
  nudge(p, "neck", -0.08);
  const breath = Math.sin((t / 4.4) * Math.PI * 2);
  nudge(p, "chest", -0.012 * breath);
  const f = frame(x, y, heading, p);
  const z = GRASS.feet.z + GRASS.deep.ahead * deep;
  f.feet = {
    L: { p: [GRASS.feet.x, ANKLE, z], knee: GRASS.knee },
    R: { p: [-GRASS.feet.x, ANKLE, z], knee: [-GRASS.knee[0], GRASS.knee[1], GRASS.knee[2]] },
  };
  f.hands.L = { p: body(f, [GRASS.hands.x, GRASS.hands.up, GRASS.hands.z]), w: 1, elbow: [0.6, -1, -0.2], wrist: [0.4, 0, -0.2] };
  f.hands.R = { p: body(f, [-GRASS.hands.x, GRASS.hands.up, GRASS.hands.z]), w: 1, elbow: [-0.6, -1, -0.2], wrist: [0.4, 0, 0.2] };
  return onFloor(f, ground);
}

// Lying on the back on the grass in the classic way: the shoulder blades and the whole back down on the grass, the
// fingers interlaced under the back of the head with the elbows out to the sides on the grass, and the head resting
// on the hands, which lifts it clear of the turf (long hair included); `knee` raises the left knee.
export const LIE = {
  // The root-relative pelvis height for the reference body (REAR). The chest rolls back a little about its lower
  // edge, which stays on the grass, so the shoulders rise onto the elbows and the neck clears the turf. A waist that
  // sits over `deep` deeper behind than the pelvis (a large build's) tilts the pelvis back `tilt` per metre beyond it,
  // so both rest on the grass.
  hips: 0.112,
  spine: 0,
  chest: 0.08,
  waist: { deep: 0.01, tilt: 6.2 },
  // The head bends forward onto the hands (the neck forward, the head back a little: the occiput on the palms, the face
  // to the sky), turned a little to the camera's side.
  neck: 1.1,
  head: -0.6,
  turn: 0.2,
  // The palms' meeting point under the back of the head, in the head's frame: `side` apart from the middle, `up` from
  // the head block's centre, `back` behind its back face.
  hands: { side: 0.03, up: -0.04, back: 0.03 },
  elbow: [1, -0.17, -0.3] as Vec3,
  // Long hair lain on is pressed flat under the head and shoulders: its fold pushed this far toward the body. A backpack
  // lain on is pressed flat against the back too (chest-layers.ts PACK).
  hair: 0.1,
  knee: { z: 0.42, x: 0.13 },
};

// How far a body's back lies behind its joints: half the part's depth less its forward set (outfit proportions),
// for the pelvis, the waist and the chest, and the head block's size and place; `seat` is how much deeper its seat
// (the pelvis or the thighs, whichever is deeper) lies than its body's medium build's.
export type LieFit = { hips: number; waist: number; chest: number; head: { y: number; z: number; d: number }; seat: number };

type Rear = "hips" | "waist" | "chest" | "thigh";

function rearOf(body: BodyType, build: Build, part: Rear): number {
  const B = proportionsFor(body, build);
  return B[part].d / 2 - (B.ahead?.[part] ?? 0);
}

export function lieFit(body: BodyType = "male", build: Build = "medium"): LieFit {
  const B = proportionsFor(body, build);
  const rear = (part: Rear) => rearOf(body, build, part);
  const seat = (b: Build) => Math.max(rearOf(body, b, "hips"), rearOf(body, b, "thigh"));
  return { hips: rear("hips"), waist: rear("waist"), chest: rear("chest"), head: { y: B.head.y, z: B.head.z, d: B.head.d }, seat: Math.max(0, seat(build) - seat("medium")) };
}

// The body LIE is measured on: every other body lies its own back's depth higher or lower.
const REAR = lieFit("male", "medium");

export function lyingOn(x: number, y: number, heading: number, ground: number, t: number, knee = 0, chest = 0, side = 1, fit: LieFit = REAR): Frame {
  const p = lieBody();
  const deep = Math.max(0, fit.waist - REAR.waist - (fit.hips - REAR.hips) - LIE.waist.deep);
  p.hips = [0, LIE.hips - 0.95 + (fit.hips - REAR.hips), 0];
  nudge(p, "hips", LIE.waist.tilt * deep);
  nudge(p, "spine", -LIE.waist.tilt * deep);
  nudge(p, "neck", 0.18 + LIE.neck, (side * LIE.turn) / 2);
  nudge(p, "head", 0.12 + LIE.head, (side * LIE.turn) / 2);
  nudge(p, "spine", LIE.spine);
  nudge(p, "chest", LIE.chest);
  p.drape = { "hair:long:press": LIE.hair, "pack:press": 1 };
  const breath = Math.sin((t / 4.6) * Math.PI * 2);
  nudge(p, "chest", -0.02 * breath);
  const f = frame(x, y, heading, p);
  const rest: Record<"L" | "R", { p: Vec3; knee: Vec3 }> = {
    L: { p: [0.1, ANKLE + 0.004, 0.9], knee: [0.1, 1, 0] },
    R: { p: [-0.1, ANKLE + 0.004, 0.9], knee: [-0.1, 1, 0] },
  };
  const up: Vec3 = [LIE.knee.x, ANKLE, LIE.knee.z];
  const k = smooth(clamp01(knee));
  f.feet = {
    L: { p: [rest.L.p[0] + (up[0] - rest.L.p[0]) * k, rest.L.p[1] + (up[1] - rest.L.p[1]) * k + 0.06 * Math.sin(Math.PI * k), rest.L.p[2] + (up[2] - rest.L.p[2]) * k], knee: [0.15, 1, 0.3 * k] },
    R: { p: rest.R.p, knee: rest.R.knee },
  };
  // The hands meet under the back of the head (found on the head as posed, so they cradle it whatever its bend);
  // `chest` folds them on the chest instead.
  const H = LIE.hands;
  const sk = fk(p);
  const c = smooth(clamp01(chest));
  for (const [hand, s] of [["L", 1], ["R", -1]] as const) {
    const q = jointPoint(sk, "head", [s * H.side, fit.head.y + H.up, fit.head.z - fit.head.d / 2 - H.back]);
    const head: Vec3 = [q.x, q.y, q.z];
    const lap: Vec3 = [s * 0.05, 0.2, -0.25];
    const at: Vec3 = [head[0] + (lap[0] - head[0]) * c, head[1] + (lap[1] - head[1]) * c, head[2] + (lap[2] - head[2]) * c];
    const e = LIE.elbow;
    f.hands[hand] = { p: body(f, at), w: 1, elbow: [s * e[0] * (1 - c), e[1] + (0.8 - e[1]) * c, e[2] + (0.4 - e[2]) * c], wrist: [0, 0, 0] };
  }
  f.lids = 0;
  return onFloor(f, ground);
}

// ---- the jetty -------------------------------------------------------------------------------------------------

// Sitting at the jetty's end: the pelvis on the deck a little back from the edge, the legs out over the water with
// the heels well above it, the hands flat on the planks beside the hips. The root sits low (HANG) so the feet, which
// are over the water below the deck, stay above the root and the floor clamp never lifts the body off the deck.
export const JETTY = {
  back: 0.3,
  hang: D.pond.water + 0.04,
  heel: 0.06,
  feet: { x: 0.12, z: 0.66 },
  hands: { x: 0.22, back: -0.06 },
  lean: -0.04,
};

export function jettyRoot(s: Spot): Point & { heading: number } {
  const p = s.model(0, 0, D.jetty.end - JETTY.back);
  return { x: p[0], y: p[2], heading: s.poseLook };
}

export function jettySit(s: Spot, t: number, swing = 0): Frame {
  const r = jettyRoot(s);
  const deck = D.jetty.deck - JETTY.hang;
  const p = calmBody(0);
  p.hips = [0, deck + 0.103 - 0.95, -0.02];
  nudge(p, "spine", JETTY.lean);
  const breath = Math.sin((t / 4.4) * Math.PI * 2);
  nudge(p, "chest", -0.012 * breath);
  const f = frame(r.x, r.y, r.heading, p);
  const heel = JETTY.heel;
  for (const [side, sx, ph] of [["L", 1, 0], ["R", -1, Math.PI]] as const) {
    const sw = swing * Math.sin((t / 3.2) * Math.PI * 2 + ph);
    f.feet[side] = { p: [sx * JETTY.feet.x, deck - 0.02 + heel + 0.03 * sw, JETTY.feet.z + 0.03 * sw], knee: [sx * 0.1, 1, 0.4], toe: -0.3 };
  }
  for (const [side, sx] of [["L", 1], ["R", -1]] as const) f.hands[side] = { p: body(f, [sx * JETTY.hands.x, deck + 0.01, JETTY.hands.back]), w: 1, elbow: [sx * 0.6, -0.4, -1], wrist: [0, 0, 0] };
  return onFloor(f, JETTY.hang);
}

// ---- moving between them ---------------------------------------------------------------------------------------------

// Down from standing to sitting on the ground (and back up with k running backwards): a squat with the hands
// reaching back for the grass, then the seat comes down behind the heels.
export function groundDown(stand: Frame, sit: Frame, k: number): Frame {
  const q = clamp01(k);
  const mid = clamp01(q * 1.6);
  const f = blend(stand, sit, smooth(q));
  const dip = Math.sin(Math.PI * mid) * (1 - q);
  f.body = clonePose(f.body);
  nudge(f.body, "spine", 0.35 * dip);
  nudge(f.body, "chest", 0.1 * dip);
  nudge(f.body, "neck", -0.2 * dip);
  return f;
}

export function towards(p: Point, heading: number, d: number, side = 0): Point {
  const fw = forwardOf(heading);
  const r = rightOf(heading);
  return { x: p.x + fw.x * d + r.x * side, y: p.y + fw.y * d + r.y * side };
}

export { GROUND };
