import type { Vec3 } from "../../../character/pose";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { blend, clonePose, frame, type Frame } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { floorAt } from "../../spots";
import { calmBody, lieBody, nudge } from "../../stance";
import { body, clamp01, seated, standing, type Seat } from "../kit";
import type { Spot } from "../types";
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
};

export function grassSit(x: number, y: number, heading: number, ground: number, t: number): Frame {
  const p = calmBody(0);
  p.hips = [0, GRASS.hips - 0.95, -GRASS.back];
  nudge(p, "spine", GRASS.lean);
  nudge(p, "chest", 0.04);
  nudge(p, "neck", -0.08);
  const breath = Math.sin((t / 4.4) * Math.PI * 2);
  nudge(p, "chest", -0.012 * breath);
  const f = frame(x, y, heading, p);
  f.feet = {
    L: { p: [GRASS.feet.x, ANKLE, GRASS.feet.z], knee: GRASS.knee },
    R: { p: [-GRASS.feet.x, ANKLE, GRASS.feet.z], knee: [-GRASS.knee[0], GRASS.knee[1], GRASS.knee[2]] },
  };
  f.hands.L = { p: body(f, [GRASS.hands.x, GRASS.hands.up, GRASS.hands.z]), w: 1, elbow: [0.6, -1, -0.2], wrist: [0.4, 0, -0.2] };
  f.hands.R = { p: body(f, [-GRASS.hands.x, GRASS.hands.up, GRASS.hands.z]), w: 1, elbow: [-0.6, -1, -0.2], wrist: [0.4, 0, 0.2] };
  return onFloor(f, ground);
}

// Lying on the back on the grass, the head on the hands behind it, the face to the sky; `knee` raises the left knee.
export const LIE = {
  hips: 0.118,
  head: 0.3,
  neck: 0.3,
  hands: { side: 0.12, back: -0.65, up: 0.08 },
  // The upper back eases off the grass a little and the head turns to the side: long hair then falls beside the
  // head instead of through the turf under it.
  flex: 0.09,
  turn: 1.1,
  knee: { z: 0.42, x: 0.13 },
};

export function lyingOn(x: number, y: number, heading: number, ground: number, t: number, knee = 0, chest = 0, side = 1): Frame {
  const p = lieBody();
  p.hips = [0, LIE.hips - 0.95, 0];
  nudge(p, "neck", 0.18 + LIE.neck, (side * LIE.turn) / 2);
  nudge(p, "head", 0.12 + LIE.head, (side * LIE.turn) / 2);
  nudge(p, "spine", LIE.flex);
  nudge(p, "chest", LIE.flex);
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
  // Hands under the back of the head, elbows out; `chest` folds them on the chest instead.
  const H = LIE.hands;
  const c = smooth(clamp01(chest));
  for (const [side, s] of [["L", 1], ["R", -1]] as const) {
    const head: Vec3 = [s * H.side, H.up, H.back];
    const lap: Vec3 = [s * 0.05, 0.2, -0.25];
    const at: Vec3 = [head[0] + (lap[0] - head[0]) * c, head[1] + (lap[1] - head[1]) * c, head[2] + (lap[2] - head[2]) * c];
    f.hands[side] = { p: body(f, at), w: 1, elbow: [s * (1 - c), 0.2 + 0.6 * c, -0.4 + 0.8 * c], wrist: [0, 0, 0] };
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
