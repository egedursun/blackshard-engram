import type { Vec3 } from "../../../character/pose";
import { rightOf } from "../../../layout";
import { PLAJ_CONTACT as C } from "../../../station/plaj/contact";
import { blend, type Frame, type Held } from "../../frame";
import { thighDeep } from "../../fit";
import { smooth } from "../../sequence";
import { easedElbow } from "../arms";
import { body, clamp01, held, lerp3 } from "../kit";
import { grip, kneelTo, sm } from "../salon/common";
import { dirOf } from "../spa/common";
import { kneelReach, leanLow, leanSmooth, restHand } from "./pose";
import { HANDOVER, tripMove, upAt, type Stages, type TripTimes } from "./trip";
import type { Ctx, MoveDef, Spot } from "../types";

// Building a sandcastle (plaj_sandcastle): the pail and spade from the toy rack, carried to the sandcastle place,
// the spot smoothed (an old castle there is levelled), then one piece a loop: three spadefuls of damp sand from the
// pit into the pail, patted down, the pail turned over onto its place, tapped and lifted off, leaving a square tower;
// four corner towers, the keep in two storeys in the middle, then the walls laid and patted between the towers.
// Every piece is square, nothing round. After a stop the piece in hand is finished, then the pail and spade go back.
//
// Castle place frame (Spot.model): +z north (towards the stand, where the engram kneels), +x west (the engram's
// right as it faces the castle, south); the castle stands round the place's centre.

const K = C.castle;
const P = C.pail;
export const PAIL = "plaj.pail";
export const SPADE = "plaj.spade";

// The pieces in build order, one a loop: where each stands (castle frame x, z), how high its base is and whether
// it is turned out of the pail (a tower block) or laid with the spade (the walls).
export type Piece = { x: number; z: number; base: number; pail: boolean };

export const PIECES: Piece[] = [
  { x: K.tower.at, z: K.tower.at, base: 0, pail: true },
  { x: -K.tower.at, z: K.tower.at, base: 0, pail: true },
  { x: K.tower.at, z: -K.tower.at, base: 0, pail: true },
  { x: -K.tower.at, z: -K.tower.at, base: 0, pail: true },
  { x: 0, z: 0, base: 0, pail: true },
  { x: 0, z: 0, base: K.tower.h, pail: true },
  { x: 0, z: 0, base: 0, pail: false },
];

// One loop's beats: three scoops, the pat, the spade set down, the pail turned over and placed, tapped, lifted off,
// set back upright by the knees and the spade taken up again. The walls' loop lays four spadefuls instead.
export const CASTLE = {
  loop: 13,
  scoops: [
    [0.0, 1.9],
    [1.9, 3.8],
    [3.8, 5.7],
  ] as [number, number][],
  pat: [5.7, 7.1] as [number, number],
  set: [7.1, 7.8] as [number, number],
  turn: [7.8, 9.9] as [number, number],
  tap: [9.9, 11.0] as [number, number],
  lift: [11.0, 11.6] as [number, number],
  back: [11.6, 12.4] as [number, number],
  take: [12.4, 13.0] as [number, number],
  walls: [
    [0.0, 3.2],
    [3.2, 6.4],
    [6.4, 9.6],
    [9.6, 12.8],
  ] as [number, number][],
};

/// How many pieces stand after `loop` seconds of building (a piece counts from the start of its loop, since a stop
/// finishes it), and how far the walls are along (0..4 walls laid).
export function builtAt(loop: number): { pieces: number; walls: number } {
  const c = Math.floor(Math.max(0, loop) / CASTLE.loop);
  const pieces = Math.min(PIECES.length, c + 1);
  return { pieces, walls: pieces === PIECES.length ? 4 : 0 };
}

/// What a castle shows at loop time `now` of a build that will stop (or stopped) at loop time `stop`: each tower and
/// storey from the moment the pail lifts off it, each wall from its lay, never more than the build makes.
export function shownAt(now: number, stop: number): { towers: number; walls: number } {
  const most = builtAt(stop);
  let towers = 0;
  PIECES.forEach((p, i) => {
    if (p.pail && i < most.pieces && now >= i * CASTLE.loop + CASTLE.lift[0]) towers = i + 1;
  });
  const w0 = (PIECES.length - 1) * CASTLE.loop;
  const walls = most.walls ? Math.min(4, CASTLE.walls.filter(([a]) => now >= w0 + a + 1.0).length + (now >= w0 + CASTLE.loop ? 4 : 0)) : 0;
  return { towers, walls };
}

// ---- where things are -------------------------------------------------------------------------------------------

export const KNEEL_Z = 0.52;

// A body whose thighs are deeper than the medium body's (fit.ts thighDeep), per metre of that depth: kneels with its
// front foot `wide` metres further out and the front knee aimed `knee` further out, so leaning far out over it its
// chest goes down inside the knee instead of into the deeper thigh; sets the pail down `pail` further forward, in
// front of that knee, so the hands carry it there and back in front of the knee rather than across it; and rests the
// free left hand on the sand in front of the knee (`rest` further out, `restAhead` further forward).
export const KNEEL_DEEP = { wide: 5, knee: 40, pail: 12, rest: 3, restAhead: 10 };

function kneelAt(s: Spot, depth: number, t: number): Frame {
  const p = s.model(0, 0, KNEEL_Z);
  return kneelTo(upAt({ x: p[0], y: p[2] }, dirOf(s, Math.PI), t), depth);
}

// Kneeling low over the castle (kneelReach), the front knee set out for the body (KNEEL_DEEP).
function kneelLow(s: Spot, t: number, lean: number, deep: number): Frame {
  const f = kneelReach(kneelAt(s, 0, t), 1, lean);
  const L = f.feet.L;
  if (deep > 0 && L) f.feet.L = { ...L, p: [L.p[0] + KNEEL_DEEP.wide * deep, L.p[1], L.p[2]], knee: [(L.knee?.[0] ?? 0) + KNEEL_DEEP.knee * deep, L.knee?.[1] ?? 1, L.knee?.[2] ?? 0] };
  return f;
}

// The pail's place beside the knees (on the engram's left) and the spade's when it is set down (on its right).
// It stands clear of the near tower on that side, which is built where the pail would otherwise stand.
const PAIL_HOME = { x: -0.3, z: 0.41 };

// The pail's place for a body (KNEEL_DEEP): set down further forward, in front of a front knee that is set out.
function pailAt(deep: number): { x: number; z: number } {
  return deep > 0 ? { x: PAIL_HOME.x, z: PAIL_HOME.z - KNEEL_DEEP.pail * deep } : PAIL_HOME;
}
const SPADE_AT = { x: 0.26, z: 0.42 };

function pailHeld(s: Spot, x: number, y: number, z: number, full: boolean, over = 0, opacity = 1): Held {
  return held(PAIL, null, opacity, { at: s.model(x, C.ground + y, z), rot: [Math.PI * over, s.place.yaw, 0], pose: full ? 1 : 0 });
}

// The spade stuck upright in the sand at its place, its blade a few centimetres in, the grip up at a kneeling hand's
// height. (Rendered yaw is the kneeling heading's: the castle frame faces the kneeling engram square on.)
const STUCK = 0.08;

function stuckGrip(s: Spot): Vec3 {
  return s.model(SPADE_AT.x, C.ground - STUCK + C.spade.blade.len + C.spade.shaft.len + C.spade.grip.t / 2, SPADE_AT.z);
}

function spadeDown(s: Spot): Held {
  const g = stuckGrip(s);
  return spadeIn(g, [g[0], g[1] - 0.45, g[2] + 1e-4], false, 0);
}

// The spade in the right hand at `hand`, its blade at `tip`: oriented along the line between them.
// A spade standing straight up or down has no yaw of its own from its line: `upright` gives it one (the blade's
// width along that heading's x).
export function spadeIn(hand: Vec3, tip: Vec3, loaded: boolean, heading: number, upright?: number): Held {
  const dx = tip[0] - hand[0];
  const dy = tip[1] - hand[1];
  const dz = tip[2] - hand[2];
  const len = Math.hypot(dx, dy, dz);
  const L = C.spade.shaft.len / 2 + C.spade.blade.len / 2;
  // The prop's blade lies at its -z end: its +z axis points from the blade to the grip.
  const yaw = Math.hypot(dx, dz) < 1e-3 && upright !== undefined ? upright : Math.atan2(-dx, -dz);
  const pitch = Math.asin(Math.max(-1, Math.min(1, dy / Math.max(1e-6, len))));
  const centre: Vec3 = [hand[0] + (dx / len) * (len - L) * 0, hand[1], hand[2]];
  void centre;
  const mid: Vec3 = [hand[0] + (dx / len) * (C.spade.shaft.len / 2 + C.spade.grip.t / 2), hand[1] + (dy / len) * (C.spade.shaft.len / 2 + C.spade.grip.t / 2), hand[2] + (dz / len) * (C.spade.shaft.len / 2 + C.spade.grip.t / 2)];
  return held(SPADE, null, 1, { at: mid, rot: [pitch, yaw - heading, 0], pose: loaded ? 1 : 0 });
}

export function pit(s: Spot, y: number): Vec3 {
  return s.model(K.pit.x, C.ground + y, K.pit.z);
}


// ---- the build ----------------------------------------------------------------------------------------------------

// Where the spade's blade points from a hand at `hand`: ahead of the body and `drop` down.
function spadeTip(f: Frame, hand: Vec3, drop: number): Vec3 {
  const ahead = body(f, [0, 0, 0.3]);
  return [hand[0] + (ahead[0] - f.x) * 0.9, hand[1] - drop, hand[2] + (ahead[2] - f.y) * 0.9];
}

// The right hand with the spade, its blade ahead of the hand and `tipDrop` down.
function spading(f: Frame, hand: Vec3, tipDrop: number, loaded: boolean): Frame {
  f.hands.R = grip(hand, { w: 1, elbow: [-0.8, -0.6, -0.3], wrist: [0.3, 0, 0] });
  f.held.push(spadeIn(hand, spadeTip(f, hand, tipDrop), loaded, f.heading));
  return f;
}

// One spadeful (q 0..1) from `from` (where the last left the spade: over the pit, or over the pail or a wall):
// over to the pit and into it (0..0.4), lifted loaded (..0.58), to `to` (..0.86), tipped out (..1).
function scoop(s: Spot, f: Frame, q: number, from: Vec3, to: Vec3, tipAt = 0.25): Frame {
  const above = pit(s, 0.42);
  const inPit = pit(s, 0.38);
  const hand = q < 0.2 ? lerp3(from, above, smooth(q / 0.2)) : q < 0.4 ? lerp3(above, inPit, smooth((q - 0.2) / 0.2)) : q < 0.58 ? lerp3(inPit, above, smooth((q - 0.4) / 0.18)) : q < 0.86 ? lerp3(above, to, smooth((q - 0.58) / 0.28)) : to;
  // Steep into the pit, flatter to carry the sand, tipped over at the end.
  const drop = q < 0.58 ? 0.46 : tipAt + 0.1 * (q > 0.86 ? smooth((q - 0.86) / 0.14) : 0);
  return spading(f, hand, drop, q >= 0.4 && q < 0.93);
}

// Where the spade is held to tip a spadeful into the pail: high over it, the blade reaching down to just above its
// rim, so the hand reaching across from the pit on the right stays within the arm.
function overPail(s: Spot, deep: number): Vec3 {
  const pail = pailAt(deep);
  // A little towards the engram's right (+x) and towards it (+z) of the pail's middle: the blade over the pail.
  return s.model(pail.x + 0.09, C.ground + P.h + 0.02 + 0.42, pail.z + 0.04);
}

// A frame of the build at loop time t of loop c (the pieces' pail work, or the walls).
function buildingFrame(s: Spot, t: number, c: number, deep: number): Frame {
  const pail = pailAt(deep);
  const f = kneelLow(s, t, 0.55, deep);
  f.held = [];
  // A free left hand, where the front knee is set out, rests on the sand in front of that knee rather than hanging
  // beside it into the thigh (KNEEL_DEEP.restAhead).
  if (deep > 0) f.hands.L = grip(leftRest(f, KNEEL_REST, deep), { w: 1, elbow: [1, 0, -0.4] });
  const piece = PIECES[Math.min(c, PIECES.length)];
  const B = CASTLE;
  const pailRest = (full: boolean) => pailHeld(s, pail.x, 0, pail.z, full);
  // Past the last piece, it pats the castle smooth with the spade: no more sand.
  if (!piece || !piece.pail) {
    const done = !piece;
    f.held.push(pailRest(false));
    const lay = B.walls.findIndex(([a, b]) => t >= a && t < b);
    if (lay < 0) return spading(f, pit(s, 0.42), 0.3, false);
    const [a, b] = B.walls[lay];
    const q = (t - a) / (b - a);
    if (done) {
      // Patting along the walls, one side a lay: the spade's back pressed on the wall's top, lifted, pressed.
      const w = wallMid(s, lay, K.wall.h + 0.02 + 0.04 * Math.abs(Math.sin(q * Math.PI * 3)));
      return spading(f, [w[0], w[1] + 0.34, w[2]], 0.3, false);
    }
    const w = wallMid(s, lay, K.wall.h + 0.05);
    const prev = lay === 0 ? pit(s, 0.42) : (() => { const p = wallMid(s, lay - 1, K.wall.h + 0.05); return [p[0], p[1] + 0.34, p[2]] as Vec3; })();
    if (q < 0.55) return scoop(s, f, q / 0.55, prev, [w[0], w[1] + 0.34, w[2]], 0.3);
    const tapping = 0.03 * Math.abs(Math.sin(((q - 0.75) / 0.25) * Math.PI * 2));
    return spading(f, [w[0], w[1] + 0.34 + (q > 0.75 ? tapping : 0), w[2]], 0.3, q < 0.7);
  }
  if (t < B.pat[0]) {
    const i = B.scoops.findIndex(([a, b]) => t >= a && t < b);
    const [a, b] = B.scoops[Math.max(0, i)];
    f.held.push(pailRest(t >= B.scoops[2][0] + 1.6));
    return scoop(s, f, (t - a) / (b - a), i <= 0 ? pit(s, 0.42) : overPail(s, deep), overPail(s, deep));
  }
  if (t < B.set[0]) {
    f.held.push(pailRest(true));
    const tap = 0.05 * Math.abs(Math.sin(((t - B.pat[0]) / (B.pat[1] - B.pat[0])) * Math.PI * 2));
    // Patting the sand in the pail down with the spade's back, from where the last spadeful was tipped (the hand
    // eases down 5 cm and the blade from its tipping angle to flat on the sand).
    const o = overPail(s, deep);
    const e = smooth(clamp01((t - B.pat[0]) / 0.3));
    return spading(f, [o[0], o[1] - 0.05 * e + tap, o[2]], 0.35 + 0.05 * e, false);
  }
  if (t < B.set[1]) {
    // The spade is stood upright in the sand by the knees on the right, and let go.
    f.held.push(pailRest(true));
    const q = smooth((t - B.set[0]) / (B.set[1] - B.set[0]));
    const g = stuckGrip(s);
    const o = overPail(s, deep);
    const from: Vec3 = [o[0], o[1] - 0.05, o[2]];
    const hand = lerp3(from, g, Math.min(1, q / 0.75));
    const flat = spadeTip(f, from, 0.4);
    const tip = lerp3(flat, [g[0], g[1] - 0.45, g[2] + 1e-4], Math.min(1, q / 0.75));
    const tipHere: Vec3 = [hand[0] + (tip[0] - from[0]), hand[1] + (tip[1] - from[1]), hand[2] + (tip[2] - from[2])];
    f.held.push(q < 0.75 ? spadeIn(hand, tipHere, false, f.heading) : spadeDown(s));
    f.hands.R = grip(hand, { w: 1 - smooth(clamp01((q - 0.75) / 0.25)), elbow: [-0.8, -0.6, -0.3] });
    return f;
  }
  f.held.push(spadeDown(s));
  const spot = s.model(piece.x, 0, piece.z);
  const handsOn = (centre: Vec3, top: number, w = 1, wR = w) => {
    const L = body(f, [0.12, 0, 0]);
    const R = body(f, [-0.12, 0, 0]);
    const dx = (L[0] - R[0]) / 2;
    const dz = (L[2] - R[2]) / 2;
    f.hands.L = grip([centre[0] + dx, top, centre[2] + dz], { w, elbow: [0.8, -1, -0.2] });
    f.hands.R = grip([centre[0] - dx, top, centre[2] - dz], { w: wR, elbow: [-0.8, -1, -0.2] });
  };
  if (t < B.turn[1]) {
    // Lifted by its sides, turned over and set down on its place, base up.
    const q = (t - B.turn[0]) / (B.turn[1] - B.turn[0]);
    // The hands close on the pail as it starts up, so they never hold it still at the sand's far reach.
    const reachIn = sm(q, 0, 0.24);
    const lift = sm(q, 0.18, 0.36);
    const over = sm(q, 0.2, 0.75);
    const move = sm(q, 0.25, 0.9);
    const down = sm(q, 0.85, 1);
    const from = s.model(pail.x, 0, pail.z);
    // Carried across to a far place, the pail comes in towards the chest on its way, so the arms stay bent.
    const o = s.model(0, 0, 0);
    const toward = s.model(0, 0, 1);
    // Only for a far place: to a near one the pail is carried straight, the arms already bent.
    const far = clamp01((KNEEL_Z - piece.z - 0.4) / 0.3);
    const pull = CARRY_IN * far * Math.sin(Math.PI * move);
    const x = from[0] + (spot[0] - from[0]) * move + (toward[0] - o[0]) * pull;
    const z = from[2] + (spot[2] - from[2]) * move + (toward[2] - o[2]) * pull;
    const y0 = C.castle.patch + piece.base;
    const h = 0.25 * lift * (1 - down);
    // Turned over, the pail's base is up: its origin (the base) is P.h above the place.
    const baseY = y0 + h + P.h * over;
    f.held.push(held(PAIL, null, 1, { at: [x, baseY, z], rot: [Math.PI * over, s.place.yaw, 0], pose: 1 }));
    // The hands hold the pail by its sides at its middle, which turns over with it. The left hand, on the pail's
    // side, takes it up; the right joins it once it is up and coming across in front.
    handsOn([x, 0, z], baseY + (P.h / 2) * Math.cos(Math.PI * over), reachIn, reachIn * sm(q, 0.28, 0.42));
    return f;
  }
  const y0 = C.castle.patch + piece.base;
  if (t < B.tap[1]) {
    const q = (t - B.tap[0]) / (B.tap[1] - B.tap[0]);
    const tap = 0.04 * Math.abs(Math.sin(q * Math.PI * 2));
    f.held.push(held(PAIL, null, 1, { at: [spot[0], y0 + P.h, spot[2]], rot: [Math.PI, s.place.yaw, 0], pose: 1 }));
    // From the sides up onto the upturned base to tap it, and back down to its sides to lift it off.
    const onTop = sm(q, 0, 0.25) - sm(q, 0.75, 1);
    handsOn(spot, y0 + P.h / 2 + (P.h / 2 + 0.01) * onTop + tap * onTop);
    return f;
  }
  if (t < B.lift[1]) {
    // Lifted straight up, empty: the tower stands where the sand was.
    const q = smooth((t - B.lift[0]) / (B.lift[1] - B.lift[0]));
    const y = y0 + P.h + 0.3 * q;
    f.held.push(held(PAIL, null, 1, { at: [spot[0], y, spot[2]], rot: [Math.PI, s.place.yaw, 0], pose: 0 }));
    handsOn(spot, y - P.h / 2);
    return f;
  }
  if (t < B.back[1]) {
    // Turned back upright and set down by the knees.
    const q = (t - B.back[0]) / (B.back[1] - B.back[0]);
    const to = s.model(pail.x, 0, pail.z);
    const k = smooth(q);
    const x = spot[0] + (to[0] - spot[0]) * k;
    const z = spot[2] + (to[2] - spot[2]) * k;
    const over = 1 - sm(q, 0.1, 0.7);
    const y = (y0 + P.h + 0.3) * (1 - k) + C.ground * k + P.h * over * k;
    f.held.push(held(PAIL, null, 1, { at: [x, y, z], rot: [Math.PI * over, s.place.yaw, 0], pose: 0 }));
    // The right hand lets go while it is still in front; the left sets it down by the knees.
    handsOn([x, 0, z], y + (P.h / 2) * Math.cos(Math.PI * over), 1 - sm(q, 0.55, 1), 1 - sm(q, 0.2, 0.6));
    return f;
  }
  // The spade pulled up again from the sand and brought over the pit.
  const q = smooth((t - B.take[0]) / (B.take[1] - B.take[0]));
  f.held = f.held.filter((h) => h.kind !== SPADE);
  f.held.push(pailRest(false));
  const g = stuckGrip(s);
  if (q < 0.4) {
    f.held.push(spadeDown(s));
    f.hands.R = grip(g, { w: smooth(q / 0.4), elbow: [-0.8, -0.6, -0.3], wrist: [0.3, 0, 0] });
    return f;
  }
  const k = smooth((q - 0.4) / 0.6);
  const hand = lerp3(g, pit(s, 0.42), k);
  // The blade swings from straight down to the digging angle as it comes over the pit.
  const down: Vec3 = [hand[0], hand[1] - 0.45, hand[2] + 1e-4];
  const tip = lerp3(down, spadeTip(f, hand, 0.4), k);
  f.hands.R = grip(hand, { w: 1, elbow: [-0.8, -0.6, -0.3], wrist: [0.3, 0, 0] });
  f.held.push(spadeIn(hand, tip, false, f.heading));
  return f;
}

// Turning a piece out of the pail (the pail picked up from beside the knees, turned over onto its place, tapped,
// lifted off and set back) is done leaning far out over the front thigh, the hips sunk and forward, as far as the
// pail's place needs: kneeling upright a hand reaches the sand only by the knee. The lean comes while the spade is
// stood in the sand, before the pail is taken, and goes while the spade is taken up, after the pail is set back.
function lowAt(t: number): number {
  const B = CASTLE;
  return smooth(clamp01((t - B.set[0]) / (B.set[1] - B.set[0]))) * (1 - smooth(clamp01((t - B.take[0]) / (B.take[1] - B.take[0]))));
}

// Holding the pail out over the castle the elbows stay bent: the lean keeps each shoulder this close to its hand.
const PAIL_REACH = 0.42;
const CARRY_IN = 0.15;

function building(s: Spot, t: number, c: number, deep = 0): Frame {
  const pail = pailAt(deep);
  const f = buildingFrame(s, t, c, deep);
  const u = lowAt(t);
  const piece = PIECES[Math.min(c, PIECES.length)];
  if (u <= 0 || !piece || !piece.pail) return f;
  // The body leans so the shoulders bring both hands within reach of the pail they hold.
  // The lean the hands need: the deeper of the holding hands' own leans, eased in by how firmly they hold from the
  // lean that keeps the pail by the knees in reach (so the lean never jumps between one grip and the next, and never
  // stays deeper than the hands need once they hold).
  // At rest by the knees the pail is held by its two sides, so the ready lean is the one both hands need there.
  const root = { x: f.x, y: f.y };
  const r = rightOf(f.heading);
  const rest = s.model(pail.x, C.ground + P.h / 2, pail.z);
  const sideOf = (k: number): Vec3 => [rest[0] + r.x * k * 0.12, rest[1], rest[2] + r.y * k * 0.12];
  const ready = Math.max(leanSmooth(root, f.heading, sideOf(-1), -1, PAIL_REACH), leanSmooth(root, f.heading, sideOf(1), 1, PAIL_REACH));
  let need = 0;
  let hold = 0;
  for (const [side, sgn] of [
    ["L", -1],
    ["R", 1],
  ] as const) {
    const h = f.hands[side];
    if (!h || h.w <= 0) continue;
    need = Math.max(need, leanSmooth(root, f.heading, h.p, sgn, PAIL_REACH));
    hold = Math.max(hold, clamp01(h.w));
  }
  const pitch = need * hold + ready * (1 - hold);
  const g = kneelLow(s, t, 0.55 * (1 - u), deep);
  leanLow(g, u, pitch);
  f.body = g.body;
  f.feet = g.feet;
  // Leaning out, the arms hang down to the pail: the elbows point out and back (a pole straight down would lie along
  // the arm and let the elbow flip). A hand that holds nothing, or lets go, goes to its rest below its shoulder
  // (on the sand when the lean brings it there) instead of swinging back to the standing arm.
  for (const [side, out, sgn] of [
    ["L", 1, -1],
    ["R", -1, 1],
  ] as const) {
    const h = f.hands[side];
    const rest = side === "L" && deep > 0 ? leftRest(f, pitch, deep) : restHand(root, f.heading, pitch, sgn, C.ground);
    const want: Vec3 = [out, 0, -0.4];
    if (!h) {
      // Appearing at weight 0, the hand starts on the pose's own elbow pole (the wanted one turned the upper arm in a frame).
      f.hands[side] = grip(rest, { w: u, elbow: easedElbow(f, side, want, u) });
      continue;
    }
    const e = h.elbow ?? ([out * 0.8, -1, -0.2] as Vec3);
    const held = lerp3(rest, h.p, h.w);
    f.hands[side] = { ...h, p: lerp3(h.p, held, u), w: h.w + (1 - h.w) * u, elbow: [e[0] + (want[0] - e[0]) * u, e[1] + (want[1] - e[1]) * u, e[2] + (want[2] - e[2]) * u] };
  }
  return f;
}

// The pitch the free hand's rest is found at while kneeling at the build's own lean.
const KNEEL_REST = 0.4;

// Where the free left hand rests on the sand for a body whose front knee is set out: below its shoulder (leant
// `pitch`), `rest` further out and `restAhead` further forward per metre of the thighs' extra depth (KNEEL_DEEP).
function leftRest(f: Frame, pitch: number, deep: number): Vec3 {
  const down = restHand({ x: f.x, y: f.y }, f.heading, pitch, -1, C.ground);
  const r = rightOf(f.heading);
  const aside = KNEEL_DEEP.rest * deep;
  const fw = KNEEL_DEEP.restAhead * deep;
  return [down[0] - r.x * aside + Math.sin(f.heading) * fw, down[1], down[2] - r.y * aside + Math.cos(f.heading) * fw];
}

// The middle of wall i (between two towers, round the castle), at height y over the patch.
function wallMid(s: Spot, i: number, y: number): Vec3 {
  const a = K.tower.at;
  const mids: [number, number][] = [
    [0, a],
    [a, 0],
    [0, -a],
    [-a, 0],
  ];
  const [x, z] = mids[i % 4];
  return s.model(x, C.castle.patch + y, z);
}

// ---- the trip -----------------------------------------------------------------------------------------------------

// The rack: the pails on its shelf, the spades on their hooks above them.
export function rackPail(rack: Spot): Vec3 {
  const R = C.toyRack;
  return rack.model(R.sets[R.take], R.shelf, 0);
}

export function rackSpade(rack: Spot): { hand: Vec3; tip: Vec3 } {
  const R = C.toyRack;
  const hook = rack.model(R.sets[R.take] + 0.1, R.hooks, 0.02);
  return { hand: hook, tip: [hook[0], hook[1] - C.spade.shaft.len - C.spade.blade.len / 2, hook[2]] };
}

// Carrying: the pail by its handle in the left hand, the spade in the right, blade down.
function carrying(f: Frame): Frame {
  const l = body(f, [0.21, 0.9 + f.body.hips[1], 0.1]);
  f.hands.L = grip(l, { w: 1, elbow: [0.4, -1, -0.1], wrist: [0, 0, -0.3] });
  const r = body(f, [-0.22, 0.92 + f.body.hips[1], 0.14]);
  f.hands.R = grip(r, { w: 1, elbow: [-0.4, -1, -0.1] });
  f.held = [pailFrom(l), spadeIn(r, [r[0], r[1] - 0.45, r[2] + 0.001], false, f.heading)];
  return f;
}

export const CASTLE_TRIP: TripTimes = { kind: "plaj_sandcastle", source: "plaj_toy_rack", core: 2.4, grip: 1.2, pivot: 0.6, budget: 27.0, settle: 3.2, leave: 4.0, put: 2.6, release: 1.4, slackAt: "place" };

function atRack(rack: Spot, t: number, r: number, inHand: boolean): Frame {
  const k = smooth(clamp01(r));
  // A step in to the rack and a bow down to the pail on its low shelf.
  const fw = { x: Math.sin(rack.look), y: Math.cos(rack.look) };
  const f = upAt({ x: rack.stand.x + fw.x * 0.3 * k, y: rack.stand.y + fw.y * 0.3 * k }, rack.look, t);
  kneelReach(f, 0.8 * k, 0.7);
  const carried = carrying(upAt(rack.stand, rack.look, t));
  const pailH = rackPail(rack);
  // The handle's bar, where pailFrom hangs the pail from the hand: so the held pail is the rack's pail exactly.
  const handle: Vec3 = [pailH[0], pailH[1] + P.h + P.handle.h - 0.04, pailH[2]];
  const sp = rackSpade(rack);
  f.hands.L = grip(lerp3(carried.hands.L!.p, handle, k), { w: 1, elbow: [0.4, -1, -0.1] });
  f.hands.R = grip(lerp3(carried.hands.R!.p, sp.hand, k), { w: 1, elbow: [-0.6, -0.6, -0.2] });
  if (inHand) f.held = [pailFrom(f.hands.L.p), spadeIn(f.hands.R.p, lerp3([f.hands.R.p[0], f.hands.R.p[1] - 0.45, f.hands.R.p[2] + 0.001], sp.tip, k), false, f.heading, rack.place.yaw)];
  f.look = { p: pailH, w: 0.6 * k };
  return f;
}

function take(_ctx: Ctx, src: Spot, _s: Spot, lt: number, t: number): Frame {
  const T = CASTLE_TRIP;
  const r = lt < T.grip ? sm(lt, 0.2, T.grip) : 1 - sm(lt, T.grip + HANDOVER, T.core);
  return atRack(src, t, r, lt >= T.grip);
}

function put(_ctx: Ctx, src: Spot, _s: Spot, lt: number, t: number): Frame {
  const T = CASTLE_TRIP;
  const r = lt < T.release ? sm(lt, 0.1, T.release - 0.1) : 1 - sm(lt, T.release + HANDOVER, T.put);
  return atRack(src, t, r, lt < T.release);
}

// The pail hanging from the left hand by its handle, at the hand `l`.
function pailFrom(l: Vec3, opacity = 1): Held {
  return held(PAIL, null, opacity, { at: [l[0], l[1] - P.h - P.handle.h + 0.04, l[2]], rot: [0, 0, 0], pose: 0 });
}

// On arrival there is time to spare: it kneels and smooths the place flat with the back of the spade (levelling an
// old castle), the pail still in the left hand, and stands again, all within the spare time.
function prepare(s: Spot, lt: number, slack: number, t: number, deep = 0): Frame {
  const down = Math.min(1.2, slack / 4);
  const k = smooth(clamp01(lt / down)) * (1 - smooth(clamp01((lt - (slack - down)) / down)));
  const low = kneelLow(s, t, 0.55, deep);
  const f = carrying(blend(upAt(s.stand, s.look, t), low, k));
  if (k <= 0.001) return f;
  const sweep = Math.sin(((lt - down) / Math.max(1, slack - 2 * down)) * Math.PI * 4);
  const on = s.model(0.14 * sweep, C.castle.patch + 0.42, 0.32);
  const carried = f.hands.R!.p;
  // The spade comes down once the knees are down.
  const hand = lerp3(carried, on, smooth(clamp01((k - 0.75) / 0.25)));
  f.held = f.held.filter((h) => h.kind !== SPADE);
  return spading(f, hand, 0.34 * k + 0.45 * (1 - k), false);
}

// Kneeling down with the pail and spade (q 0..1): down on the knees (..0.45), the pail lowered by its handle to its
// place by the knees (..0.8), the spade brought to the ready over the pit (..1), where the loop's first frame is.
function settle(ctx: Ctx, s: Spot, q: number, t: number): Frame {
  const deep = thighDeep(ctx.body, ctx.build);
  const pail = pailAt(deep);
  const low = (lean: number) => kneelLow(s, t, lean, deep);
  if (q < 0.45) return carrying(blend(upAt(s.stand, s.look, t), low(0), smooth(q / 0.45)));
  // Leaning well down while the pail goes down to the sand, then back to the build's own lean.
  const lean = 0.55 * smooth(clamp01((q - 0.45) / 0.25)) + 0.65 * Math.sin(Math.PI * clamp01((q - 0.45) / 0.45));
  const f = low(lean);
  const first = building(s, 0, 0, deep);
  const carried = carrying(low(lean));
  const k = smooth(clamp01((q - 0.45) / 0.35));
  const rest = s.model(pail.x, C.ground + P.h + P.handle.h - 0.04, pail.z);
  const l = lerp3(carried.hands.L!.p, rest, k);
  // Letting go of the pail, the left arm goes back to the pose's own elbow pole by the time its weight is 0.
  const wL = 1 - smooth(clamp01((q - 0.8) / 0.2));
  f.hands.L = grip(l, { w: wL, elbow: easedElbow(f, "L", [0.4, -1, -0.1], wL) });
  f.held = [q < 0.8 ? pailFrom(l) : pailHeld(s, pail.x, 0, pail.z, false)];
  const r = lerp3(carried.hands.R!.p, first.hands.R!.p, smooth(clamp01((q - 0.6) / 0.4)));
  return spading(f, r, 0.12 + 0.33 * (1 - smooth(clamp01((q - 0.6) / 0.4))), false);
}

function leave(_ctx: Ctx, s: Spot, q: number, t: number): Frame {
  return settle(_ctx, s, 1 - q, t);
}

const STAGES: Stages = {
  take,
  wait: (_ctx, src, _s, _lt, _slack, t) => carrying(upAt(src.stand, src.look, t)),
  carry: (_ctx, f) => carrying(f),
  arrive: (ctx, s, lt, slack, t) => prepare(s, lt, slack, t, thighDeep(ctx.body, ctx.build)),
  settle,
  work: (ctx, s, t, cycle) => building(s, t % CASTLE.loop, cycle, thighDeep(ctx.body, ctx.build)),
  // After a stop the piece in hand is finished (the loop's own time runs on to the loop's end), then it pats.
  linger: (ctx, s, t, cycle) => building(s, Math.min(t, CASTLE.loop - 1e-3), cycle, thighDeep(ctx.body, ctx.build)),
  leave,
  put,
};

export const plajSandcastle: MoveDef = tripMove("plaj_sandcastle", CASTLE_TRIP, PAIL, CASTLE.loop, STAGES, {
  allow: [
    { body: /^(foot|shin|thigh)\.[LR]$/, part: /^castle\./ },
    { body: /^(hand|forearm)\.[LR]$/, part: /^rack\./ },
  ],
});

