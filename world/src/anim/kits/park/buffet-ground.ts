import type { Vec3 } from "../../../character/pose";
import { FLUSH } from "../../../items/kit";
import { headingOf, type Point } from "../../../layout";
import { PARK_DIMS } from "../../../station/park/dims";
import { blend, clonePose, frame, type Frame } from "../../frame";
import { ANKLE } from "../../ik";
import { nudge, seatBody } from "../../stance";
import { floorAt } from "../../spots";
import { body, clamp01, standing } from "../kit";
import { kneelTo, sm } from "../salon/common";
import type { Spot } from "../types";

// The picnic place and sitting on the ground: where the blanket, the basket, the sitter and the dish go on a park
// picnic place, the cross-legged sit on the spread blanket (lowered straight down from standing with crossed feet, the
// way people sit down on the grass), and the blanket in its states as held props.
//
// The place in its own model space (x across, z toward the stand, metres from the place's centre; the place is
// 2.2 x 2.2, its stand 1.55 south of the centre):
//   blanket   x -0.5 .. 0.94, z -0.3 .. 0.9 (1.44 x 1.2, PARK_DIMS.blanket), opened out on the ground fold by fold
//             (buffet-fold.ts) from the bundle at its far edge
//   basket    on the grass west of the blanket while it is spread, then on the blanket at the sitter's right hand,
//             its lid hinged on its far (west) side
//   sitter    in the middle of the blanket's near half, facing the stand's side (the camera's)
// The ground top is the place's mown patch (PARK_DIMS.floor.lawn); the blanket lies 1 mm over it.

const BL = PARK_DIMS.blanket;

export const PICNIC_AT = {
  blanket: { x0: -0.5, z0: -0.3 },
  // The seat (the root while sitting): the sitter, its crossed legs before it, in the middle of the near half.
  sit: [0.2, 0.47] as [number, number],
  // The basket on the grass and where the engram kneels to it (east of it, facing west), and its place on the blanket
  // at the sitter's right, a little forward so the dish and the cutlery in it lie beside and before the sitter.
  basket: [-0.78, 0.5] as [number, number],
  kneel: [-0.33, 0.5] as [number, number],
  basketOn: [-0.3, 0.62] as [number, number],
  // Kneeling south of both basket places, facing north, to move it from the grass onto the blanket and back.
  shift: [-0.52, 0.92] as [number, number],
  // Kneeling at the far edge, facing the near side, to open the blanket out (every fold opens away from it).
  open: [0.48, -0.62] as [number, number],
  // Kneeling to fold it up again: each fold is taken by its free edge, so from the side the fold starts on.
  fold: {
    south: [0.22, 1.14] as [number, number],
    west: [-0.74, 0.0] as [number, number],
    near: [0.62, 0.52] as [number, number],
    bundle: [0.4, 0.14] as [number, number],
  },
};

export const GROUND = {
  lawn: PARK_DIMS.floor.lawn,
  blanket: PARK_DIMS.floor.lawn + FLUSH,
  top: PARK_DIMS.floor.lawn + FLUSH + BL.thick,
};

export type Place = {
  spot: Spot;
  at(x: number, y: number, z: number): Vec3;
  pt(x: number, z: number): Point;
  // A world point in the place's model space (x across, z toward the stand).
  local(x: number, y: number): { x: number; z: number };
  // Headings in the world: toward the stand's side (south in the place's model), toward the far side, west, east.
  south: number;
  north: number;
  west: number;
  east: number;
};

const places = new Map<string, Place>();

export function placeOf(s: Spot): Place {
  const hit = places.get(s.id);
  if (hit) return hit;
  const o = s.model(0, 0, 0);
  const dir = (x: number, z: number) => {
    const p = s.model(x, 0, z);
    return headingOf(p[0] - o[0], p[2] - o[2]);
  };
  const p: Place = {
    spot: s,
    at: (x, y, z) => s.model(x, y, z),
    pt: (x, z) => {
      const q = s.model(x, 0, z);
      return { x: q[0], y: q[2] };
    },
    local: (x, y) => {
      const ex = s.model(1, 0, 0);
      const ez = s.model(0, 0, 1);
      const dx = x - o[0];
      const dz = y - o[2];
      return { x: dx * (ex[0] - o[0]) + dz * (ex[2] - o[2]), z: dx * (ez[0] - o[0]) + dz * (ez[2] - o[2]) };
    },
    south: dir(0, 1),
    north: dir(0, -1),
    west: dir(-1, 0),
    east: dir(1, 0),
  };
  places.set(s.id, p);
  return p;
}

// --- the blanket ---------------------------------------------------------------------------------------------------

export function blanketCentre(p: Place): Vec3 {
  return p.at(PICNIC_AT.blanket.x0 + BL.w / 2, GROUND.blanket, PICNIC_AT.blanket.z0 + BL.d / 2);
}

// Whether a world point is on the spread blanket, eased in over this far inside its edge (a step onto it).
export function onSpread(p: Place, x: number, y: number): number {
  const l = p.local(x, y);
  const A = PICNIC_AT.blanket;
  const inside = Math.min(l.x - A.x0, A.x0 + BL.w - l.x, l.z - A.z0, A.z0 + BL.d - l.z);
  return clamp01((inside + SPREAD_EASE) / (2 * SPREAD_EASE));
}

const SPREAD_EASE = 0.1;

// --- sitting on the ground ------------------------------------------------------------------------------------------

export const SIT = {
  // Hips back of the root, the forward lean while eating, the crossed feet (body-local), knees out.
  back: 0.02,
  lean: 0.16,
  feet: { L: [-0.06, 0.2] as [number, number], R: [0.07, 0.13] as [number, number] },
  knee: { L: [1, 0.5, 0.35] as Vec3, R: [-1, 0.5, 0.35] as Vec3 },
  // How far ahead of the seat the root stands while the sitter lowers itself onto the crossed feet.
  ahead: 0.16,
  hands: { side: 0.27, up: 0.24, ahead: 0.2 },
  roll: 0.025,
};

// A body whose thighs are deeper than the medium body's (a large build's: they deepen at the back) sits a looser
// cross, as heavier people sit cross-legged. Per metre of that extra depth (fit.ts thighDeep): the seat `seat`
// higher on the deeper backs of the thighs, the feet `ahead` further forward and `wide` further across under the
// other leg, and the knees' aim `knee` lower, so they open out to the sides rather than up. Each foot then still
// rests under the other leg's shin, as on the medium body, rather than pressing up into the deeper thigh above it,
// and the deeper backs of the thighs, which face each other near the hips in a tight high-kneed cross, turn down
// onto the blanket instead of into each other. The medium body and the slimmer builds sit SIT's own cross.
// The seat rises in the pose's hips (a seat `seat * deep` high, stance.ts seatBody) over a root on the blanket, so the
// feet stay on the blanket: a raised root with the feet lowered under it read as feet through the floor, and the
// solver's floor clamp (frame.ts floorClamp) lifted the whole body, hands and face a second `seat * deep` off the
// reaches aimed at them.
export const LOOSE = { seat: 1, ahead: 3, wide: 0.25, knee: -7 };

// How much higher a body `deep` (fit.ts thighDeep) sits on the blanket than the medium body: the height of its seat.
export function seatRise(deep: number): number {
  return LOOSE.seat * deep;
}

// The root height that puts the body on the blanket's top whatever floor the place reports.
function onBlanket(x: number, y: number): number {
  return GROUND.top - floorAt(x, y);
}

// Seated cross-legged on the blanket at (x, y) facing `heading`, hands on the knees; `deep` loosens the cross (LOOSE).
export function groundSit(seat: Point, heading: number, t: number, lean = 0, deep = 0): Frame {
  const { x, y } = seat;
  const p = seatBody(seatRise(deep), SIT.back);
  const breath = Math.sin((t / 4.2) * Math.PI * 2);
  nudge(p, "chest", -0.01 * breath);
  nudge(p, "spine", 0.06 + lean);
  nudge(p, "head", 0.05);
  const f = frame(x, y, heading, p);
  f.rootY = onBlanket(x, y);
  f.feet = crossed(0, deep);
  const H = SIT.hands;
  const up = f.rootY + seatRise(deep) + H.up;
  f.hands.L = { p: body(f, [H.side, up, H.ahead]), w: 1, elbow: [0.5, -0.2, -1], wrist: [0.5, 0, -0.3] };
  f.hands.R = { p: body(f, [-H.side, up, H.ahead]), w: 1, elbow: [-0.5, -0.2, -1], wrist: [0.5, 0, 0.3] };
  return f;
}

// The crossed feet on the blanket, `shift` metres back from their seated place (body-local), loosened by `deep`
// (LOOSE).
function crossed(shift: number, deep: number): Frame["feet"] {
  const F = SIT.feet;
  const L = LOOSE;
  const y = ANKLE;
  const z = L.ahead * deep - shift;
  const knee = (k: Vec3): Vec3 => [k[0], k[1] + L.knee * deep, k[2]];
  return {
    L: { p: [F.L[0] - L.wide * deep, y, F.L[1] + z], knee: knee(SIT.knee.L) },
    R: { p: [F.R[0] + L.wide * deep, y, F.R[1] + z], knee: knee(SIT.knee.R) },
  };
}

// Standing over the crossed feet, ready to lower: the root `ahead` of the seat, the feet where they end up (`deep`
// loosens the cross, LOOSE).
export function crossStand(x: number, y: number, heading: number, t: number, deep = 0): Frame {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const f = standing(x + fx * SIT.ahead, y + fz * SIT.ahead, heading, t);
  f.rootY = onBlanket(x + fx * SIT.ahead, y + fz * SIT.ahead);
  f.feet = crossed(SIT.ahead, deep);
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side]!;
    // Knees forward and up while lowering, so they open outward over the feet rather than drop.
    ft.knee = [side === "L" ? 0.4 : -0.4, 1.2, 0.8];
  }
  return f;
}

// From standing (feet apart) to standing over crossed feet to sitting, q 0..1; the reverse plays it backwards.
export const SITTING = { cross: 0.3 };

export function sitOnGround(stand: Frame, x: number, y: number, heading: number, q: number, t: number, lean = 0, deep = 0): Frame {
  const S = SITTING;
  const over = crossStand(x, y, heading, t, deep);
  if (q < S.cross) {
    const k = sm(q, 0, S.cross);
    const f = blend(stand, over, k);
    // Each foot steps over in turn, lifted clear of the blanket.
    const lift = Math.sin(Math.PI * clamp01(k * 2 - (k < 0.5 ? 0 : 1)));
    const side = k < 0.5 ? "L" : "R";
    const ft = f.feet[side];
    if (ft) ft.p = [ft.p[0], ft.p[1] + 0.05 * lift, ft.p[2]];
    return f;
  }
  const k = sm(q, S.cross, 1);
  const sit = groundSit({ x, y }, heading, t, lean, deep);
  const f = blend(over, sit, k);
  // A little forward over the feet while lowering, to balance; the feet roll onto their outer edges as the knees
  // open, which lifts the crossed shins clear of the blanket.
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (ft) ft.p = [ft.p[0], ft.p[1] + SIT.roll * Math.sin(Math.PI * k), ft.p[2]];
  }
  f.body = clonePose(f.body);
  nudge(f.body, "spine", 0.3 * Math.sin(Math.PI * k));
  nudge(f.body, "chest", 0.1 * Math.sin(Math.PI * k));
  return f;
}

// Kneeling on one knee at a spot facing `heading`, `depth` 0..1 of the way down.
export function kneelAt(at: Point, heading: number, depth: number, t: number): Frame {
  return kneelTo(standing(at.x, at.y, heading, t), depth);
}
