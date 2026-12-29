import type { Vec3 } from "../../../character/pose";
import { FLUSH } from "../../../items/kit";
import { headingOf, type Point } from "../../../layout";
import { PARK_DIMS } from "../../../station/park/dims";
import { PANEL } from "../../../fx/props/park";
import { blend, clonePose, frame, type Frame, type Held } from "../../frame";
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
// The place in its own model space (x across, z toward the stand, metres from the place's centre):
//   blanket   x -0.5 .. 1.1, z -0.3 .. 1.0 (1.6 x 1.3, PARK_DIMS.blanket), spread from its south (stand-side) edge
//   sitter    on the blanket's west part, facing the stand's side (the camera's), the dish in front of it
//   basket    on the grass just west of the blanket, beside the sitter's right hand, its lid hinged on its far side
// The ground top is the place's mown patch (PARK_DIMS.floor.lawn); the blanket lies 1 mm over it.

const BL = PARK_DIMS.blanket;

export const PICNIC_AT = {
  blanket: { x0: -0.5, z0: -0.3 },
  sit: [-0.2, 0.45] as [number, number],
  dish: 0.38,
  basket: [-0.7, 0.45] as [number, number],
  kneel: [-0.25, 0.45] as [number, number],
  spread: [0.3, 1.28] as [number, number],
  // The hands on the blanket's held edge, either side of its middle.
  hands: 0.3,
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

// The middle of the blanket's held (south) edge on the ground, and the yaw it is spread at (its sheet runs north).
export function blanketEdge(p: Place): Vec3 {
  return p.at(PICNIC_AT.blanket.x0 + BL.w / 2, GROUND.blanket, PICNIC_AT.blanket.z0 + BL.d);
}

export function blanketCentre(p: Place): Vec3 {
  return p.at(PICNIC_AT.blanket.x0 + BL.w / 2, GROUND.blanket, PICNIC_AT.blanket.z0 + BL.d / 2);
}

// The spread blanket, or the sheet held up by its edge with the hands `up` metres over the ground: a hanging panel
// from the edge down to the ground and a flat panel from there along the ground, each stretched to its length (the
// edge's line stays where the hands hold it; the far part slides out as it is lowered).
export function sheetHeld(p: Place, edge: Vec3, up: number, opacity = 1): Held[] {
  const t = BL.thick;
  const hang = Math.min(Math.max(0, up), BL.d);
  const lift = Math.max(0, up - BL.d);
  const out: Held[] = [];
  if (hang > t + 0.002) out.push({ kind: "park.blanket", hand: null, opacity, at: [edge[0], GROUND.blanket + t + lift, edge[2]], rot: [0, p.north, 0], stretch: (hang - t) / PANEL });
  const flat = BL.d - hang;
  if (flat > 0.002) out.push({ kind: "park.blanket", hand: null, opacity, at: [edge[0], GROUND.blanket, edge[2]], rot: [Math.PI / 2, p.north, 0], stretch: flat / PANEL });
  return out;
}

// The two hands on the held edge (left hand on the edge's left as the holder faces the sheet).
export function edgeHands(p: Place, edge: Vec3, up: number): { L: Vec3; R: Vec3 } {
  const h = PICNIC_AT.hands;
  const w = p.at(1, 0, 0);
  const o = p.at(0, 0, 0);
  const x: Vec3 = [w[0] - o[0], 0, w[2] - o[2]];
  // Facing north the holder's left is west (-x in the place).
  const y = GROUND.blanket + up + 0.012;
  return { L: [edge[0] - x[0] * h, y, edge[2] - x[2] * h], R: [edge[0] + x[0] * h, y, edge[2] + x[2] * h] };
}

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

// The root height that puts the body on the blanket's top whatever floor the place reports.
function onBlanket(x: number, y: number): number {
  return GROUND.top - floorAt(x, y);
}

// Seated cross-legged on the blanket at (x, y) facing `heading`, hands on the knees.
export function groundSit(seat: Point, heading: number, t: number, lean = 0): Frame {
  const { x, y } = seat;
  const p = seatBody(0, SIT.back);
  const breath = Math.sin((t / 4.2) * Math.PI * 2);
  nudge(p, "chest", -0.01 * breath);
  nudge(p, "spine", 0.06 + lean);
  nudge(p, "head", 0.05);
  const f = frame(x, y, heading, p);
  f.rootY = onBlanket(x, y);
  f.feet = crossed(0);
  const H = SIT.hands;
  f.hands.L = { p: body(f, [H.side, f.rootY + H.up, H.ahead]), w: 1, elbow: [0.5, -0.2, -1], wrist: [0.5, 0, -0.3] };
  f.hands.R = { p: body(f, [-H.side, f.rootY + H.up, H.ahead]), w: 1, elbow: [-0.5, -0.2, -1], wrist: [0.5, 0, 0.3] };
  return f;
}

// The crossed feet, `shift` metres back from their seated place (body-local).
function crossed(shift: number): Frame["feet"] {
  const F = SIT.feet;
  return {
    L: { p: [F.L[0], ANKLE, F.L[1] - shift], knee: SIT.knee.L },
    R: { p: [F.R[0], ANKLE, F.R[1] - shift], knee: SIT.knee.R },
  };
}

// Standing over the crossed feet, ready to lower: the root `ahead` of the seat, the feet where they end up.
export function crossStand(x: number, y: number, heading: number, t: number): Frame {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const f = standing(x + fx * SIT.ahead, y + fz * SIT.ahead, heading, t);
  f.rootY = onBlanket(x + fx * SIT.ahead, y + fz * SIT.ahead);
  f.feet = crossed(SIT.ahead);
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side]!;
    // Knees forward and up while lowering, so they open outward over the feet rather than drop.
    ft.knee = [side === "L" ? 0.4 : -0.4, 1.2, 0.8];
  }
  return f;
}

// From standing (feet apart) to standing over crossed feet to sitting, q 0..1; the reverse plays it backwards.
export const SITTING = { cross: 0.3 };

export function sitOnGround(stand: Frame, x: number, y: number, heading: number, q: number, t: number, lean = 0): Frame {
  const S = SITTING;
  const over = crossStand(x, y, heading, t);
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
  const sit = groundSit({ x, y }, heading, t, lean);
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
