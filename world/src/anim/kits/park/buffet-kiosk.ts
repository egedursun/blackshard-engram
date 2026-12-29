import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { FLUSH } from "../../../items/kit";
import { headingOf, type Point } from "../../../layout";
import { PARK_DIMS } from "../../../station/park/dims";
import { PARK_PROPS, cupKind } from "../../../fx/props/park";
import type { Held } from "../../frame";
import type { Spot } from "../types";

// Where things are in and around the park kiosk, in the world, from the kiosk's spot and its built sizes
// (station/park/dims.ts PARK_DIMS.kiosk), and the basket and the thermos as held props in any state. Shared by the
// buffet robot (buffet-robot.ts) and the engram's moves, so a hand-over between them is at the same transform by
// construction. Held props here carry their WORLD yaw in rot[1]; `rel` turns them to the body that draws them.

const K = PARK_DIMS.kiosk;
const B = PARK_DIMS.basket;
const PP = PARK_PROPS;

export type Kiosk = {
  spot: Spot;
  // Headings: facing the prep line (into the kiosk, the way the guest faces it) and facing the counter (out).
  toPrep: number;
  toCounter: number;
  at(x: number, y: number, z: number): Vec3;
  pt(x: number, z: number): Point;
};

const cache = new Map<string, Kiosk>();

export function kioskOf(s: Spot): Kiosk {
  const hit = cache.get(s.id);
  if (hit) return hit;
  const o = s.model(0, 0, 0);
  const back = s.model(0, 0, -1);
  const toPrep = headingOf(back[0] - o[0], back[2] - o[2]);
  const k: Kiosk = {
    spot: s,
    toPrep,
    toCounter: toPrep + Math.PI,
    at: (x, y, z) => s.model(x, y, z),
    pt: (x, z) => {
      const p = s.model(x, 0, z);
      return { x: p[0], y: p[2] };
    },
  };
  cache.set(s.id, k);
  return k;
}

// --- the robot's places ------------------------------------------------------------------------------------------

export const ROBOT_AT = {
  post: -0.05,
  // How far in front of the prep line's stock line the robot's hands work at waist height when it carries.
  carry: { up: 1.0, out: 0.34 },
};

export function postOf(k: Kiosk): { p: Point; heading: number } {
  return { p: k.pt(0, ROBOT_AT.post), heading: k.toCounter };
}

export function workAt(k: Kiosk, x: number): Point {
  return k.pt(x, K.robotZ);
}

export function serveAt(k: Kiosk): Point {
  return k.pt(K.hand.x, K.serveZ);
}

// --- where things stand -----------------------------------------------------------------------------------------------

// A basket or a thermos on the rack, on the prep line, on the counter: the base point (FLUSH over the surface).
export function rackBasket(k: Kiosk, i: number): Vec3 {
  return k.at(K.baskets[i], K.rack.y + FLUSH, K.stockZ);
}

export function rackThermos(k: Kiosk, i: number): Vec3 {
  return k.at(K.thermoses[i], K.rack.y + FLUSH, K.stockZ);
}

export function packSpot(k: Kiosk): Vec3 {
  return k.at(K.pack, K.prep + FLUSH, K.stockZ);
}

export function counterSpot(k: Kiosk): Vec3 {
  return k.at(K.hand.x, K.counter + FLUSH, K.hand.z);
}

// The yaw a basket or thermos keeps in the kiosk: its front toward the robot at the prep line (its back to the wall),
// so the lid's hinge is on the wall side. The robot carries it at that yaw relative to itself, so on the counter its
// front faces the robot and its hinge the guest.
export function stockYaw(k: Kiosk): number {
  return k.toCounter;
}

export function counterYaw(k: Kiosk): number {
  return k.toPrep;
}

// The thermos while it fills: on the machine's grate, or beside the kettle.
export function fillSpot(k: Kiosk, filler: "machine" | "kettle"): Vec3 {
  return filler === "machine" ? k.at(K.coffee.x, K.prep + K.coffee.grate.h + FLUSH, K.coffee.grate.z) : k.at(K.kettle.x - FILL_ASIDE, K.prep + FLUSH, K.stockZ);
}

export const FILL_ASIDE = 0.24;

// Where the cup waits on the prep line while the thermos is open: beside the thermos, toward the robot's right.
export function cupAside(k: Kiosk, filler: "machine" | "kettle"): Vec3 {
  const f = fillSpot(k, filler);
  // At the machine the cup waits in front of its left side, clear of the group head.
  const m = filler === "machine" ? k.at(K.coffee.x - 0.22, K.prep + FLUSH, K.coffee.grate.z + 0.1) : k.at(K.kettle.x - FILL_ASIDE - 0.12, K.prep + FLUSH, K.stockZ + 0.1);
  return [m[0], filler === "machine" ? f[1] - K.coffee.grate.h : f[1], m[2]];
}

export function kettleRest(k: Kiosk): Vec3 {
  return k.at(K.kettle.x, K.prep + K.kettle.base + FLUSH, K.kettle.z);
}

export function burner(k: Kiosk, how: "pan" | "pot"): Vec3 {
  return k.at(K.hob[how], K.prep + K.hob.h + FLUSH, K.stockZ);
}

export function stackTop(k: Kiosk, bowls: boolean): Vec3 {
  const s = bowls ? K.bowls : K.plates;
  return k.at(s.x, K.prep + s.top + FLUSH, K.stockZ);
}

export function trayAt(k: Kiosk): Vec3 {
  return k.at(K.cutlery.x, K.prep + K.cutlery.h, K.stockZ);
}

// --- the basket as held props -------------------------------------------------------------------------------------

export type BasketState = {
  // The lid's opening angle (0 closed), whether the folded blanket is on the lid, and how buckled its straps are (1
  // buckled, 0 open; between, the two looks cross-fade, as every swap of a prop's look does).
  lid: number;
  bundle: boolean;
  buckled: number;
  opacity?: number;
};

export const CLOSED: BasketState = { lid: 0, bundle: true, buckled: 1 };

function turn(local: Vec3, yaw: number, pitch = 0): Vec3 {
  const v = new THREE.Vector3(local[0], local[1], local[2]).applyEuler(new THREE.Euler(pitch, yaw, 0, "YXZ"));
  return [v.x, v.y, v.z];
}

function plus(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

// The lid's hinge over the basket's base.
export function hingeOf(base: Vec3, yaw: number): Vec3 {
  return plus(base, turn([0, PP.basket.body, -B.d / 2], yaw));
}

// The basket standing with its base at `base`, turned to world yaw `yaw`, as world-yaw held props.
export function basketHeld(base: Vec3, yaw: number, st: BasketState): Held[] {
  const o = st.opacity ?? 1;
  const hinge = hingeOf(base, yaw);
  const pitch = -st.lid;
  const out: Held[] = [
    { kind: "park.basket.body", hand: null, opacity: o, at: base, rot: [0, yaw, 0] },
  ];
  const b = Math.min(1, Math.max(0, st.buckled));
  if (b > 0.001) out.push({ kind: "park.basket.lid", hand: null, opacity: o * b, at: hinge, rot: [pitch, yaw, 0] });
  if (b < 0.999) out.push({ kind: "park.basket.lid.open", hand: null, opacity: o * (1 - b), at: hinge, rot: [pitch, yaw, 0] });
  if (st.bundle) out.push(bundleHeld(bundleOn(base, yaw, st.lid), yaw, st.lid, o));
  return out;
}

// The folded blanket's base where it lies strapped on the lid.
export function bundleOn(base: Vec3, yaw: number, lid = 0): Vec3 {
  return plus(hingeOf(base, yaw), turn([0, PP.basket.lid, B.d / 2], yaw, -lid));
}

export function bundleHeld(at: Vec3, yaw: number, pitch = 0, opacity = 1): Held {
  return { kind: "park.blanket.folded", hand: null, opacity, at, rot: [-pitch, yaw, 0] };
}

// The handle's grip point (the middle of its bar, the palm on top of it) with the lid closed.
export function handleOf(base: Vec3, yaw: number): Vec3 {
  const K2 = PP.basket;
  return plus(base, turn([0, K2.body + K2.lid + B.handle + HANDLE_PALM, 0], yaw));
}

export const HANDLE_PALM = 0.012;

// The base of a basket hung from a hand at `hand` (its palm on the handle's bar), at world yaw `yaw`.
export function baseFromHandle(hand: Vec3, yaw: number): Vec3 {
  const K2 = PP.basket;
  return plus(hand, turn([0, -(K2.body + K2.lid + B.handle + HANDLE_PALM), 0], yaw));
}

// The lid's front edge (where a hand lifts it), at an opening angle.
export function lidEdge(base: Vec3, yaw: number, lid: number): Vec3 {
  return plus(hingeOf(base, yaw), turn([0, PP.basket.lid + 0.01, B.d + PP.basket.over - 0.02], yaw, -lid));
}

// A buckle of the straps (side -1 or 1) on the closed lid.
export function buckleOf(base: Vec3, yaw: number, side: number): Vec3 {
  return plus(bundleOn(base, yaw), turn([side * PP.basket.strap.x, PP.bundle.h + 0.012, 0], yaw));
}

// Inside the basket: the dish's base on the floor (its centre left of the middle, the cutlery to the right).
export const INSIDE = { dish: [-0.04, 0, 0] as Vec3, tools: [0.165, 0, 0] as Vec3, toolGap: 0.03 };

export function dishIn(base: Vec3, yaw: number): Vec3 {
  return plus(base, turn([INSIDE.dish[0], PP.basket.floor + FLUSH, INSIDE.dish[2]], yaw));
}

export function toolsIn(base: Vec3, yaw: number, k: number): Vec3 {
  return plus(base, turn([INSIDE.tools[0] + (k - 0.5) * INSIDE.toolGap, PP.basket.floor + 0.006, INSIDE.tools[2]], yaw));
}

// --- the thermos as held props ----------------------------------------------------------------------------------

export function thermosHeld(base: Vec3, yaw: number, closed: boolean, opacity = 1, tilt: Vec3 = [0, 0, 0]): Held {
  return { kind: closed ? "park.thermos" : "park.thermos.open", hand: null, opacity, at: base, rot: [tilt[0], yaw + tilt[1], tilt[2]] };
}

export function cupHeld(id: string | null, level: number, base: Vec3, yaw: number, opacity = 1, flip = 0): Held {
  return { kind: cupKind(id, level), hand: null, opacity, at: base, rot: [flip, yaw, 0] };
}

// The cup placed by its centre (half its height over its bottom when upright), turned over by `flip` about its own
// x axis: a cup turned in the hand turns about its middle, so its centre is where the hand moves it.
export function cupAtCentre(id: string | null, level: number, centre: Vec3, yaw: number, flip = 0, opacity = 1): Held {
  const half = turn([0, PP.cup.h / 2, 0], yaw, flip);
  return cupHeld(id, level, [centre[0] - half[0], centre[1] - half[1], centre[2] - half[2]], yaw, opacity, flip);
}

// The cup's centre for a cup standing upright with its bottom at `base`, or upside down with its bottom at `top`.
export function cupCentre(base: Vec3, flipped = false): Vec3 {
  return [base[0], base[1] + (flipped ? -1 : 1) * (PP.cup.h / 2), base[2]];
}

export const THERMOS_AT = {
  // The neck's mouth over the thermos's base, the cap's top when closed, the height a hand holds its body at.
  mouth: PP.flask.body + PP.flask.neckH,
  top: PARK_DIMS.thermos.h,
  hold: 0.13,
  // The closed cap: the cup sits upside down with its rim on the shoulder; its bottom is the thermos's top.
  capRim: PP.flask.body - 0.012,
};

// Held props are drawn turned with the body that draws them: world yaw to body-relative.
export function rel(held: Held[], heading: number): Held[] {
  return held.map((h) => ({ ...h, rot: [h.rot?.[0] ?? 0, (h.rot?.[1] ?? 0) - heading, h.rot?.[2] ?? 0] }));
}
