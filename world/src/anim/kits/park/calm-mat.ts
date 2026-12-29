import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { blend, type Frame, type Held } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { floorAt } from "../../spots";
import { nudge } from "../../stance";
import { body, clamp01, held, lerp3, plantedStep, sitPhase } from "../kit";
import { YOGA, yogaAt } from "../hobby/floor";
import { bow, crouchTo, grip, sm } from "../salon/common";
import type { Ctx, MoveDef, Spot } from "../types";
import { D, HANDOVER, MAT_TOP, rackSlot, rackSlotFor, TRIPS } from "./calm-geo";
import { grassSit, onFloor, reachTo, upAt } from "./calm-pose";
import { rotOf, type Pose3 } from "./calm-sketch";
import { lingerTime, tripMove, type Stages } from "./calm-trip";

// Yoga and meditation on the grass: a rolled mat from the rack, carried in both hands, unrolled on the mat place,
// the house's yoga flow or a sitting meditation on it, then rolled up and put back on the rack. The rack's rolls are
// drawn by the stock layer until the hands close on one; the spread mat is the move's own while it lies on the grass.

const M = D.mat;
const R2 = M.roll / 2;
const Y = new THREE.Vector3(0, 1, 0);

export const MAT_MOVE = {
  // Yoga faces along the mat (east, its length), meditation sits across it facing the camera side (south).
  yogaHeading: Math.PI / 2,
  // Kneeling at the mat's west end, `kneel` back from it, to lay the roll down and push it out.
  kneel: 0.3,
  carry: { up: 0.95, out: 0.27, hand: 0.2 },
  reach: 0.2,
  med: 4 * 6,
};

const HEAD = MAT_MOVE.yogaHeading;
// Where the palms hold the roll: on its top, just inside its upper face.
const RACK_UP = 0.9;
const YOGA_LOOP = YOGA.keys[YOGA.keys.length - 1][0];

// The mat lies along the place's length (x), centred on its pose. Its west end, where it unrolls from.
function matEnds(s: Spot): { west: Point; east: Point; mid: Point } {
  const f = forwardOf(HEAD);
  const h = M.len / 2;
  return { west: { x: s.pose.x - f.x * h, y: s.pose.y - f.y * h }, east: { x: s.pose.x + f.x * h, y: s.pose.y + f.y * h }, mid: s.pose };
}

// A roll's rotation: its axis (local y) across the walker (lateral), whichever way the walker faces.
function rollQuat(heading: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromAxisAngle(Y, heading).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2));
}

function rollHeld(f: Pick<Frame, "heading">, at: Vec3, heading: number, k = 1): Held {
  const p: Pose3 = { at, q: rollQuat(heading) };
  return held("mat_roll", null, 1, { at: p.at, rot: rotOf(f, p.q), scale: k, stretch: 1 / k });
}

// The spread part: from the west end `len` metres toward the east, its top at MAT_TOP.
function flatHeld(f: Pick<Frame, "heading">, s: Spot, len: number): Held {
  const { west } = matEnds(s);
  const q = new THREE.Quaternion().setFromAxisAngle(Y, HEAD + Math.PI).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
  return held("mat_flat", null, 1, { at: [west.x, MAT_TOP, west.y], rot: rotOf(f, q), stretch: Math.max(0.002, len) });
}

// ---- at the rack -------------------------------------------------------------------------------------------------

function stock(src: Spot, s: Spot): Vec3 {
  return rackSlot(src, rackSlotFor(s)).at;
}

function carryAt(f: Frame): Vec3 {
  const C = MAT_MOVE.carry;
  return body(f, [0, C.up + f.body.hips[1], C.out]);
}

// Both palms on the roll either side of its strap, on its top (`up` 1 its top face, 0 its middle), the fingers round it.
function hands(f: Frame, centre: Vec3, heading: number, w = 1, up = RACK_UP): Frame {
  const r = rightOf(heading);
  const H = MAT_MOVE.carry.hand;
  const y = centre[1] + up * (R2 - 0.012);
  f.hands.L = grip([centre[0] - r.x * H, y, centre[2] - r.y * H], { w, elbow: [0.8, -1, -0.3], wrist: [0.2, 0, -0.4] });
  f.hands.R = grip([centre[0] + r.x * H, y, centre[2] + r.y * H], { w, elbow: [-0.8, -1, -0.3], wrist: [0.2, 0, 0.4] });
  return f;
}

// The roll is drawn in the world while the hands' targets are in root space, which the screen lifts onto the local
// floor (spots.floorAt): a roll carried at the body rides that much higher, one on the rack or the mat place does not.
function lifted(f: Frame, p: Vec3, k = 1): Vec3 {
  return [p[0], p[1] + floorAt(f.x, f.y) * k, p[2]];
}

function carryRoll(_ctx: Ctx, f: Frame): Frame {
  const c = carryAt(f);
  hands(f, c, f.heading);
  f.held = [rollHeld(f, lifted(f, c), f.heading)];
  return f;
}

// At the rack: `d` the step toward it, `r` the hands' reach, `u` the roll's way out (0 on the shelf, 1 slid out, 2 at
// the carry).
function atRack(src: Spot, s: Spot, t: number, d: number, r: number, u: number, inHand: boolean): Frame {
  const home = stock(src, s);
  const fw = forwardOf(src.look);
  // Step in square in front of the roll, an arm's length back from it.
  const front = { x: home[0] - fw.x * MAT_MOVE.reach, y: home[2] - fw.y * MAT_MOVE.reach };
  const f = plantedStep(upAt(src.stand, src.look, t), upAt(front, src.look, t), clamp01(d));
  bow(f, 0.7 * smooth(clamp01(d)));
  const out: Vec3 = [home[0] - fw.x * 0.2, home[1] + 0.02, home[2] - fw.y * 0.2];
  const carry = carryAt(f);
  let at: Vec3;
  if (u <= 0) at = home;
  else if (u <= 1) at = lerp3(home, out, smooth(u));
  else at = lerp3(out, carry, smooth(u - 1));
  const rest = upAt(src.stand, src.look, t);
  // On the rack and sliding out the roll is at its world place; lifted toward the carry it goes with the body.
  const fixed = u <= 1 ? 1 : 1 - smooth(clamp01(u - 1));
  const hold = reachTo(f, at, fixed);
  if (u <= 0) {
    const reach = smooth(clamp01(r));
    const g = hands(blend(rest, f, 1), hold, src.look, 1, RACK_UP);
    for (const side of ["L", "R"] as const) {
      const h = g.hands[side]!;
      g.hands[side] = { ...h, w: reach };
    }
  } else hands(f, hold, src.look);
  f.look = { p: home, w: 0.6 * (1 - clamp01(u - 1)) };
  if (u > 0 || inHand) f.held = [rollHeld(f, lifted(f, at, 1 - fixed), src.look)];
  return f;
}

const TY = TRIPS.park_yoga;



function take(_ctx: Ctx, src: Spot, s: Spot, lt: number, t: number): Frame {
  const d = sm(lt, 0, 0.6) - sm(lt, 1.5, 2.1);
  const r = sm(lt, 0.5, TY.grip);
  const u = lt < TY.grip + HANDOVER ? 0 : sm(lt, TY.grip + HANDOVER, 1.4) + sm(lt, 1.4, 1.9);
  return atRack(src, s, t, d, r, u, lt >= TY.grip);
}

function put(_ctx: Ctx, src: Spot, s: Spot, lt: number, t: number): Frame {
  const d = sm(lt, 0, 0.55) - sm(lt, 1.6, 2.2);
  const u = 2 - sm(lt, 0.3, 0.85) - sm(lt, 0.85, TY.release - HANDOVER);
  const r = 1 - sm(lt, TY.release, 1.7);
  const f = atRack(src, s, t, d, r, lt < TY.release ? Math.max(u, 1e-3) : 0, lt < TY.release);
  if (lt >= TY.release) f.held = [];
  return f;
}

// ---- laying the mat out ----------------------------------------------------------------------------------------------

function kneelSpot(s: Spot): Point {
  const { west } = matEnds(s);
  const f = forwardOf(HEAD);
  return { x: west.x - f.x * MAT_MOVE.kneel, y: west.y - f.y * MAT_MOVE.kneel };
}

// Unrolling (k 0..1, rolling up runs it back): kneel at the west end with the roll in both hands, set it down on the
// end, push it off; the roll runs east and shrinks as it spreads, the flat mat growing behind it.
function unroll(s: Spot, k: number, t: number): Frame {
  const at = upAt(kneelSpot(s), HEAD, t);
  const kn = sm(k, 0, 0.2) - sm(k, 0.82, 1);
  crouchTo(at, kn);
  const reach = sm(k, 0.1, 0.3) * (1 - sm(k, 0.38, 0.56));
  bow(at, 0.6 * kn + 2.0 * reach);
  const { west } = matEnds(s);
  const fw = forwardOf(HEAD);
  // Heights in the kneeling body's root space (its floor lifted off): the hands' targets; the roll is drawn lifted back.
  const ground = MAT_TOP - floorAt(at.x, at.y);
  const down = sm(k, 0.12, 0.3);
  const spread = sm(k, 0.32, 0.78);
  // The rolled-up part shrinks as the mat comes off it: its section goes from the full roll to the mat's thickness.
  const left = 1 - spread;
  const size = Math.max(0.08, Math.sqrt(left));
  const ahead = R2 * size + spread * M.len;
  const onGround: Vec3 = [west.x + fw.x * ahead, ground + R2 * size, west.y + fw.y * ahead];
  const carry = carryAt(at);
  const roll = k < 0.3 ? lerp3(carry, [west.x + fw.x * R2, ground + R2, west.y + fw.y * R2], down) : onGround;
  // The hands ride the roll down, push it off along the mat, then come back to rest on the thighs.
  const push = sm(k, 0.3, 0.38);
  const start: Vec3 = [west.x + fw.x * R2, ground + R2, west.y + fw.y * R2];
  const pushed: Vec3 = [west.x + fw.x * (R2 + 0.03), ground + R2, west.y + fw.y * (R2 + 0.03)];
  const handsAt: Vec3 = k < 0.3 ? roll : lerp3(start, pushed, push);
  hands(at, handsAt, HEAD, 1, RACK_UP + (1 - RACK_UP) * down);
  const back = sm(k, 0.38, 0.56);
  if (back > 0)
    for (const [side, sx] of [["L", 1], ["R", -1]] as const) {
      const h = at.hands[side]!;
      at.hands[side] = { ...h, p: lerp3(h.p, body(at, [sx * 0.15, 0.98 + at.body.hips[1], 0.32]), back) };
    }
  const list: Held[] = [];
  // The roll gives way to the spread mat: the flat part fades in while it is a sliver, the roll's last turn fades out
  // as it lies down at the far end.
  const rollAlpha = 1 - sm(k, 0.74, 0.78);
  if (rollAlpha > 0.001) list.push({ ...rollHeld(at, lifted(at, roll), HEAD, k < 0.3 ? 1 : size), opacity: rollAlpha });
  if (spread > 0) list.push({ ...flatHeld(at, s, spread * M.len), opacity: sm(k, 0.32, 0.37) });
  at.held = list;
  at.look = { p: onGround, w: 0.7 };
  return at;
}

// ---- yoga --------------------------------------------------------------------------------------------------------

function yogaSpot(s: Spot): Spot {
  return { ...s, pose: s.pose, poseLook: HEAD };
}

const YOGA_LIFT = 0.007;

function onMat(f: Frame): Frame {
  f.rootY = (f.rootY ?? 0) - YOGA_LIFT + MAT_TOP - floorAt(f.x, f.y);
  return f;
}

export function yogaOn(s: Spot, t: number): Frame {
  const f = onMat(yogaAt(yogaSpot(s), t));
  f.held = [flatHeld(f, s, M.len)];
  return f;
}

// Settling in for yoga: from the stand to the west end (..walk), unroll (..mat), stand up and step onto the mat to
// its middle (..1), into the flow's first pose.
const YOGA_IN = { walk: 0.16, mat: 0.68 };

function yogaSettle(s: Spot, q: number, t: number): Frame {
  const stand = upAt(s.stand, s.look, t);
  const kneel = upAt(kneelSpot(s), HEAD, t);
  if (q < YOGA_IN.walk) return carryRoll(null as never, plantedStep(stand, kneel, q / YOGA_IN.walk));
  if (q < YOGA_IN.mat) return unroll(s, (q - YOGA_IN.walk) / (YOGA_IN.mat - YOGA_IN.walk), t);
  const k = (q - YOGA_IN.mat) / (1 - YOGA_IN.mat);
  const centre = onMat(upAt(s.pose, HEAD, t));
  centre.rootY! += YOGA_LIFT;
  const f = k < 0.7 ? plantedStep(unroll(s, 1, t), centre, k / 0.7) : blend(centre, yogaOn(s, 0), smooth((k - 0.7) / 0.3));
  if (k < 0.7) f.rootY = (centre.rootY ?? 0) * smooth(clamp01((k - 0.3) / 0.4));
  f.held = [flatHeld(f, s, M.len)];
  return f;
}

const YOGA_STAGES: Stages = {
  take,
  wait: (_ctx, src, _s, _lt, _slack, t) => carryRoll(_ctx, upAt(src.stand, src.look, t)),
  carry: carryRoll,
  settle: (_ctx, s, q, t) => yogaSettle(s, q, t),
  work: (_ctx, s, t) => yogaOn(s, t),
  linger: (_ctx, s, lt, slack) => yogaOn(s, lingerTime(lt, slack, YOGA_LOOP)),
  leave: (_ctx, s, q, t) => yogaSettle(s, 1 - q, t),
  put,
};

// ---- meditation --------------------------------------------------------------------------------------------------

const MED = { heading: 0, breath: 6, feet: { L: [0.06, 0.24], R: [-0.06, 0.34] } };

export function meditating(s: Spot, t: number): Frame {
  const f = grassSit(s.pose.x, s.pose.y, MED.heading, MAT_TOP, t);
  f.feet = {
    L: { p: [MED.feet.L[0], ANKLE, MED.feet.L[1]], knee: [1, 0.25, 0.4], yaw: -1.2 },
    R: { p: [MED.feet.R[0], ANKLE + 0.01, MED.feet.R[1]], knee: [-1, 0.25, 0.4], yaw: 1.2 },
  };
  const b = Math.sin((t / MED.breath) * Math.PI * 2);
  nudge(f.body, "spine", -0.12 - 0.02);
  nudge(f.body, "chest", -0.03 * b);
  nudge(f.body, "neck", 0.06 + 0.015 * b);
  for (const [side, sx] of [["L", 1], ["R", -1]] as const) f.hands[side] = grip(body(f, [sx * 0.24, 0.22 + 0.006 * b, 0.3]), { elbow: [sx * 0.8, -0.6, -0.3], twist: -sx * 1.2 });
  f.lids = 1;
  f.held = [flatHeld(f, s, M.len)];
  return f;
}

// Settling in to sit: to the west end, unroll, stand, step to the middle facing the camera side and sit down.
const MED_IN = { walk: 0.15, mat: 0.62, step: 0.74 };

function medSettle(s: Spot, q: number, t: number): Frame {
  const stand = upAt(s.stand, s.look, t);
  const kneel = upAt(kneelSpot(s), HEAD, t);
  if (q < MED_IN.walk) return carryRoll(null as never, plantedStep(stand, kneel, q / MED_IN.walk));
  if (q < MED_IN.mat) return unroll(s, (q - MED_IN.walk) / (MED_IN.mat - MED_IN.walk), t);
  const back: Point = { x: s.pose.x - forwardOf(MED.heading).x * 0.2, y: s.pose.y - forwardOf(MED.heading).y * 0.2 };
  const upOn = onFloor(upAt(back, MED.heading, t), MAT_TOP);
  if (q < MED_IN.step) {
    const f = plantedStep(unroll(s, 1, t), upOn, (q - MED_IN.mat) / (MED_IN.step - MED_IN.mat));
    f.held = [flatHeld(f, s, M.len)];
    return f;
  }
  const k = (q - MED_IN.step) / (1 - MED_IN.step);
  const seat = { x: s.pose.x, y: s.pose.y, heading: MED.heading, height: MAT_TOP + 0.02 - floorAt(s.pose.x, s.pose.y), feet: 0.3 };
  const f = k < 0.7 ? sitPhase(upOn, seat, k / 0.7, t) : blend(sitPhase(upOn, seat, 1, t), meditating(s, 0), smooth((k - 0.7) / 0.3));
  f.held = [flatHeld(f, s, M.len)];
  return f;
}

const MED_STAGES: Stages = {
  ...YOGA_STAGES,
  settle: (_ctx, s, q, t) => medSettle(s, q, t),
  work: (_ctx, s, t) => meditating(s, t),
  linger: (_ctx, s, lt, slack) => meditating(s, lingerTime(lt, slack, MAT_MOVE.med)),
  leave: (_ctx, s, q, t) => medSettle(s, 1 - q, t),
};

const MAT_ALLOW = [
  { body: /^(hand|forearm)\.[LR]$/, part: /^rack\.(shelf|top)/ },
  { body: /^(hips|thigh\.[LR]|shin\.[LR]|foot\.[LR])$/, part: /^place\.mat/ },
];

export const parkYoga: MoveDef = tripMove("park_yoga", TY, "mat_roll", YOGA_LOOP, YOGA_STAGES, { allow: MAT_ALLOW });
export const parkMeditation: MoveDef = tripMove("park_meditation", TRIPS.park_meditation, "mat_roll", MAT_MOVE.med, MED_STAGES, { allow: MAT_ALLOW });

export const MAT_MOVES: MoveDef[] = [parkYoga, parkMeditation];
