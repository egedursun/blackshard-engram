import * as THREE from "three";
import "../../../fx/props/cooking";
import { addProps } from "../../../fx/props/index";
import { lookOf, vessel } from "../../../fx/props/meals";
import { SERVED } from "../../../items/meals";
import type { Vec3 } from "../../../character/pose";
import { streamKind, TOOL, VESSEL } from "../../../fx/props/beverages";
import type { Meal } from "../../../items/meals";
import type { Box } from "../../../house";
import type { Point } from "../../../layout";
import { dirToWorld, type Frame, type Held } from "../../frame";
import { bodyRot, inHand } from "../../face";
import { toolGrip } from "../drinks/plan";
import { add3, lerp3, standing, stepBetween } from "../kit";
import { sm } from "../salon/common";
import { SERVE } from "./plan";
import { itemHeld, type Order } from "./order";
import { crouch, eyes, turnFrame, walkEnd, walkFrame, walkStart } from "./robot";
import { PREP, cookingOf, prepKind, prepSeconds, stationOf, type Station } from "./times";

// The café kitchen: a barista robot at the drinks station and a cook robot at the cook station, both behind the
// kitchen pass. Every order is made in front of the guest's eyes from things that are always there (cups and
// glasses on the drinks shelf, plates and bowls on the cook's shelf, the blender jar, the kettle, the pan and the
// pot), and set down on the pass for the service robot. Each robot is a pure function of time; a preparation
// takes the same time every time for the same order.

export type Kitchen = {
  drinks: Box;
  cook: Box;
  island: Box;
  barista: [number, number];
  chef: [number, number];
  work: number;
  walk: number;
  west: number;
  east: number;
  pass: { y: number; top: number; spots: { robot: string; x: number }[] };
};

// Equipment along each station, in metres from the station's centre (x east, z south toward the robot).
export const KIT = {
  top: 0.9,
  front: 0.13,
  grate: 0.012,
  boardH: 0.012,
  // Whatever is set down stands this far over the surface, so no face of it lies on the surface's face.
  clear: 0.001,
  // The top of the stacks of plates and bowls on the cook's shelf, above the shelf.
  stack: { plates: 0.026, bowls: 0.061 },
  stand: 0.55,
  side: 0.5,
  sideTime: 0.8,
  approach: 0.1,
  shelf: { y: 1.415, z: 0.12, cook: 0.06, t: 0.03 },
  corner: 0.5,
  drinks: { blender: -0.95, fountain: -0.15, machine: 0.55, kettle: 1.25, glasses: -0.6, cups: 0.95 },
  spout: { fountain: 1.18, machine: 1.165 },
  button: [0.17, 1.27, 0.11] as Vec3,
  handle: { fountain: [0, 1.3, 0.17] as Vec3 },
  blender: { base: 0.12, w: 0.16, z: 0.04 },
  kettle: { base: 0.03, z: 0.06 },
  // The pan's burner west of the board and the pot's east of it; the cook stands between the board and the
  // burner it uses.
  cook: { pan: -0.35, pot: 0.35, board: 0, sink: 1.45, plates: 0.75, bowls: 1.1 },
  // The pan and the pot stand 1 mm over the burner plate (no shared face with it).
  burner: { h: 0.025, z: 0.08 },
  sink: { depth: 0.16 },
  speed: 0.9,
  over: 0.12,
  // A drink is held round its body this high up it, the palm this far off its side.
  hold: { up: 0.55, palm: 0.02 },
  // A glass filled from the blender jar or the kettle stands this far beside it.
  pourAside: 0.24,
  // Carrying: the order at waist height, raised over the pass ledge as the robot turns to it.
  carry: { meal: [0, 1.0, 0.32] as Vec3, drink: [0, 0.98, 0.3] as Vec3, high: 1.27 },
  pour: 0.06,
  lean: 0.6,
};

// --- geometry ---------------------------------------------------------------------------------------------

const cx = (b: Box) => (b[0] + b[2]) / 2;
const cz = (b: Box) => (b[1] + b[3]) / 2;

function at(b: Box, x: number, y: number, z: number): Vec3 {
  return [cx(b) + x, y, cz(b) + z];
}

function standAt(b: Box, x: number): Point {
  return { x: cx(b) + x, y: cz(b) + KIT.stand };
}

const NORTH = Math.PI;
const SOUTH = 0;

// --- what is held ---------------------------------------------------------------------------------------------

// A meal's own vessel with nothing on it yet (station/kafe/props.ts): the dish crossfades over it as the food is
// turned out of the pan or the pot, so only the food is new.
export function emptyKind(m: Pick<Meal, "id">): string {
  return `kafe.empty.${m.id}`;
}

addProps(
  Object.fromEntries(
    SERVED.map((m) => [
      emptyKind(m),
      () => {
        const o = new THREE.Group();
        o.name = emptyKind(m);
        const l = lookOf(m.id);
        vessel(o, l.vessel, l.tone);
        return o;
      },
    ]),
  ),
);

export function emptyHeld(o: Order, base: Vec3, yaw: number, heading: number, opacity = 1): Held[] {
  if (o.kind === "drink") return itemHeld(o, base, yaw, heading, 0, opacity);
  return [{ kind: emptyKind(o.meal), hand: null, opacity, at: base, rot: [0, yaw - heading, 0] }];
}

// Hands on the order: a drink held round its body on the side facing the robot (its handle, if it has one, faces
// the service robot that takes it from the pass), a dish by both sides of its rim.
export function gripOrder(f: Frame, o: Order, base: Vec3, _yaw: number, w = 1): void {
  if (o.kind === "drink") {
    const v = VESSEL[o.drink.vessel];
    const r = Math.max(v.rim, v.base);
    const p = add3(base, dirToWorld(f.heading, [0, v.h * KIT.hold.up, -(r + KIT.hold.palm)]));
    f.hands.R = { p, w, elbow: [-0.35, -1, -0.35], wrist: [-0.2, 0, 0.4] };
    return;
  }
  const rim = 0.13;
  const pinch = 0.055;
  f.hands.L = { p: add3(base, dirToWorld(f.heading, [rim, pinch, 0])), w, elbow: [0.35, -1, -0.35], wrist: [-0.2, 0, -0.4] };
  f.hands.R = { p: add3(base, dirToWorld(f.heading, [-rim, pinch, 0])), w, elbow: [-0.35, -1, -0.35], wrist: [-0.2, 0, 0.4] };
}

// Set the order down on the pass and let go: over the ledge, down onto it, then the hands come up and back to
// in front of the chest (behind the ledge) before they let go, so they never sweep through it.
export function putOn(f: Frame, o: Order, pass: Vec3, yaw: number, u: number, carry: Vec3): Held[] {
  const D = PREP.put;
  const over = add3(pass, [0, KIT.over, 0]);
  const k = sm(u, 0, D * 0.55);
  const base = k < 0.5 ? lerp3(carry, over, k * 2) : lerp3(over, pass, k * 2 - 1);
  gripOrder(f, o, base, yaw, 1);
  const back = sm(u, D * 0.6, D * 0.85);
  const w = 1 - sm(u, D * 0.85, D);
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (!h) continue;
    const up = add3(h.p, [0, 0.1, 0]);
    const clear = add3([f.x, 0, f.y], dirToWorld(f.heading, [side === "L" ? 0.12 : -0.12, KIT.carry.high, 0.16]));
    const p = back < 0.4 ? lerp3(h.p, up, back / 0.4) : lerp3(up, clear, (back - 0.4) / 0.6);
    f.hands[side] = { ...h, p, w };
  }
  return itemHeld(o, base, yaw, f.heading);
}

// Carried in front of the robot at waist height; near the pass, as the robot turns to face it, the order rises
// above the ledge before it swings over it.
export function carryOf(o: Order, f: Pick<Frame, "x" | "y" | "heading">, K?: Kitchen): Vec3 {
  const C = KIT.carry;
  const local: Vec3 = o.kind === "meal" ? [...C.meal] : [...C.drink];
  if (K) {
    local[1] += (C.high - local[1]) * sm(f.y, K.walk - 0.8, K.walk - 0.05);
  }
  const d = dirToWorld(f.heading, local);
  return [f.x + d[0], d[1], f.y + d[2]];
}

// A tool (the blender jar, the kettle) by its handle side, tilted by `tilt` toward the vessel.
function toolHold(kind: "jar" | "teapot", base: Vec3, heading: number, tilt: number) {
  const g = toolGrip(kind);
  const T = TOOL[kind] as { grip: number; r: number };
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, heading, -tilt, "YXZ"));
  const grip = new THREE.Vector3(-(T.r + 0.012), T.grip, 0).applyQuaternion(q);
  const p: Vec3 = [base[0] + grip.x, base[1] + grip.y, base[2] + grip.z];
  return { hold: inHand(g, p, heading, [0, 0, -tilt]), at: base };
}

function toolMouth(kind: "jar" | "teapot", base: Vec3, heading: number, tilt: number): Vec3 {
  const m = TOOL[kind].mouth;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, heading, -tilt, "YXZ"));
  const v = new THREE.Vector3(m[0], m[1], m[2]).applyQuaternion(q);
  return [base[0] + v.x, base[1] + v.y, base[2] + v.z];
}

// --- the kitchen at rest ---------------------------------------------------------------------------------------

// The equipment each kitchen robot draws while it is not in its hands: the barista the blender jar and the
// kettle, the cook the pan and the pot (each with the food that is cooking in it).
export function restTools(K: Kitchen, heading: number, who: "barista" | "chef"): Held[] {
  const D = K.drinks;
  const C = K.cook;
  const jar = at(D, KIT.drinks.blender, KIT.top + KIT.blender.base, KIT.blender.z);
  const kettle = at(D, KIT.drinks.kettle, KIT.top + KIT.kettle.base, KIT.kettle.z);
  const pan = at(C, KIT.cook.pan, KIT.top + KIT.burner.h, KIT.burner.z);
  const pot = at(C, KIT.cook.pot, KIT.top + KIT.burner.h, KIT.burner.z);
  const rel = -heading;
  if (who === "barista")
    return [
      { kind: "bev.jar", hand: null, opacity: 1, at: jar, rot: [0, rel, 0] },
      { kind: "bev.teapot", hand: null, opacity: 1, at: kettle, rot: [0, rel, 0] },
    ];
  return [...panHeld(pan, heading, 0), ...potHeld(pot, heading, 0)];
}

const PAN = { r: 0.105, h: 0.03, ear: 0.117, earY: 0.022 };
const POT = { r: 0.084, h: 0.068, ear: 0.094, earY: 0.056 };

function panHeld(base: Vec3, heading: number, tilt: number): Held[] {
  return [
    { kind: "cook.pan", hand: null, opacity: 1, at: base, rot: [0, -heading, -tilt] },
    { kind: "cook.bits", hand: null, opacity: 1, at: tipped(base, [0, 0.014, 0], tilt), rot: [0, -heading, -tilt], tint: "#c98a3a", scale: 0.8 },
  ];
}

function potHeld(base: Vec3, heading: number, tilt: number): Held[] {
  return [
    { kind: "cook.pot", hand: null, opacity: 1, at: base, rot: [0, -heading, -tilt] },
    { kind: "cook.liquid", hand: null, opacity: 1, at: tipped(base, [0, 0.05, 0], tilt), rot: [0, -heading, -tilt], tint: "#b5552e", scale: 0.9 },
  ];
}

// Where the cook stands for a dish: halfway between the board and the burner.
export function workOf(how: "pan" | "pot"): number {
  return (KIT.cook[how] + KIT.cook.board) / 2;
}

// A point of the pan or the pot (local to its base, x east) once it is tipped by `tilt` (east when positive).
function tipped(base: Vec3, local: Vec3, tilt: number): Vec3 {
  const v = new THREE.Vector3(local[0], local[1], local[2]).applyEuler(new THREE.Euler(0, 0, -tilt, "YXZ"));
  return [base[0] + v.x, base[1] + v.y, base[2] + v.z];
}

// The cook's hands on the two handles of the pan or the pot.
function handlesOf(how: "pan" | "pot", base: Vec3, tilt: number): { L: Vec3; R: Vec3 } {
  const q = how === "pan" ? PAN : POT;
  const west = tipped(base, [-q.ear, q.earY, 0], tilt);
  const east = tipped(base, [q.ear, q.earY, 0], tilt);
  // Facing north, the robot's left hand is on the west handle.
  return { L: west, R: east };
}

// Up off the hob, across and down: lifted clear of everything standing on the counter on the way.
export function path3(a: Vec3, b: Vec3, k: number): Vec3 {
  const top = Math.max(a[1], b[1]) + 0.1;
  const up: Vec3 = [a[0], top, a[2]];
  const down: Vec3 = [b[0], top, b[2]];
  if (k < 0.3) return lerp3(a, up, sm(k, 0, 0.3));
  if (k < 0.7) return lerp3(up, down, sm(k, 0.3, 0.7));
  return lerp3(down, b, sm(k, 0.7, 1));
}

// --- steps ------------------------------------------------------------------------------------------------------

export type Step = { dur: number; frame: (s: number) => Frame };

export function play(steps: Step[], s: number): { frame: Frame; done: boolean } {
  let t = s;
  for (const st of steps) {
    if (t < st.dur) return { frame: st.frame(t), done: false };
    t -= st.dur;
  }
  const last = steps[steps.length - 1];
  return { frame: last.frame(last.dur), done: true };
}

// A move inside the kitchen, in a fixed time budget: a short one is a side-step that keeps the robot facing the
// station; a longer one turns in place to the walk, walks at KIT.speed (turning to `end` over the last stretch)
// and waits out the rest of the budget at the end.
// Turning in place takes longer the further the robot turns, so a carried order never swings round too fast.
export function turnTime(from: number, to: number): number {
  const gap = Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from)));
  return gap < 1e-3 ? 0 : 0.3 + (0.5 * gap) / Math.PI;
}

export function moveSteps(points: Point[], start: number, end: number, budget: number, t: number, hold?: (f: Frame) => void): Step[] {
  const a = points[0];
  const z = points[points.length - 1];
  const len = pathLength(points);
  const held = (f: Frame) => {
    hold?.(f);
    return f;
  };
  const wait = (p: Point, h: number, dur: number): Step => ({ dur, frame: (u) => held(eyes(standing(p.x, p.y, h, t + u))) });
  if (len < 1e-3) return [wait(a, end, budget)];
  if (len < KIT.side) {
    const dur = KIT.sideTime;
    return [{ dur, frame: (u) => held(eyes(stepBetween(standing(a.x, a.y, start, t + u), standing(z.x, z.y, end, t + u), u / dur))) }, wait(z, end, budget - dur)];
  }
  const walk = len / KIT.speed;
  const dir = walkStart(points);
  const out = walkEnd(points);
  const t0 = turnTime(start, dir);
  const t1 = turnTime(out, end);
  return [
    ...(t0 > 0 ? [{ dur: t0, frame: (u: number) => held(turnFrame(a, start, dir, u / t0, t + u)) }] : []),
    { dur: walk, frame: (u) => held(walkFrame(points, u / walk, walk, t + u, undefined)) },
    ...(t1 > 0 ? [{ dur: t1, frame: (u: number) => held(turnFrame(z, out, end, u / t1, t + u)) }] : []),
    wait(z, end, budget - t0 - t1 - walk),
  ];
}

export function moveSeconds(points: Point[], start: number, end: number): number {
  const len = pathLength(points);
  return len < 1e-3 ? 0 : len < KIT.side ? KIT.sideTime : turnTime(start, walkStart(points)) + len / KIT.speed + turnTime(walkEnd(points), end);
}

// The walk from the station to the order's spot on the pass, around the island's end, padded to the fixed carry
// budget by a pause at the station.
function passWalk(K: Kitchen, from: Point, side: "west" | "east", spotX: number): Point[] {
  const x = side === "west" ? K.west : K.east;
  return rounded([from, { x, y: K.work }, { x, y: K.walk }, { x: spotX, y: K.walk }], KIT.corner);
}

// Corners rounded off (a quadratic curve over `r` either side), so a carried order swings round them smoothly.
function rounded(points: Point[], r: number): Point[] {
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const ab = Math.hypot(b.x - a.x, b.y - a.y);
    const bc = Math.hypot(c.x - b.x, c.y - b.y);
    const q = Math.min(r, ab / 2, bc / 2);
    if (q < 1e-3) {
      out.push(b);
      continue;
    }
    const p1 = { x: b.x - ((b.x - a.x) / ab) * q, y: b.y - ((b.y - a.y) / ab) * q };
    const p2 = { x: b.x + ((c.x - b.x) / bc) * q, y: b.y + ((c.y - b.y) / bc) * q };
    for (let k = 0; k <= 6; k++) {
      const u = k / 6;
      out.push({ x: (1 - u) * (1 - u) * p1.x + 2 * u * (1 - u) * b.x + u * u * p2.x, y: (1 - u) * (1 - u) * p1.y + 2 * u * (1 - u) * b.y + u * u * p2.y });
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

// At the end of the walkway the robot, now facing the pass, steps up to it (and back before it turns to go).
function atPass(walk: Point[]): Point {
  const end = walk[walk.length - 1];
  return { x: end.x, y: end.y + KIT.approach };
}

function approach(walk: Point[], t: number, hold: (f: Frame) => void): Step {
  const end = walk[walk.length - 1];
  const to = atPass(walk);
  return {
    dur: PREP.step,
    frame: (u) => {
      const f = eyes(stepBetween(standing(end.x, end.y, SOUTH, t + u), standing(to.x, to.y, SOUTH, t + u), u / PREP.step));
      hold(f);
      return f;
    },
  };
}

export function pathLength(p: Point[]): number {
  let n = 0;
  for (let i = 1; i < p.length; i++) n += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
  return n;
}

export type KitchenFrame = { frame: Frame; tools: Held[]; item: Held[]; onPass: Held[]; done: boolean };

// The order's spot on the pass: its base on the ledge and its yaw there, chosen by the service robot's rail.
export type Spot = { at: Vec3; yaw: number };

export function passBase(_K: Kitchen, spot: Spot, _o: Order): Vec3 {
  return spot.at;
}

// The barista: cup or glass from the shelf, set under the machine, the fountain tap, the kettle or the blender,
// filled, carried round the island's west end and set on the pass.
export function baristaFrame(K: Kitchen, o: Extract<Order, { kind: "drink" }>, spot: Spot, s: number, t: number): KitchenFrame {
  const D = K.drinks;
  const st = stationOf(o.drink);
  const P = PREP;
  const hot = o.drink.served === "hot";
  const home: Point = { x: K.barista[0], y: K.barista[1] };
  const shelfX = hot ? KIT.drinks.cups : KIT.drinks.glasses;
  const eqX = KIT.drinks[st];
  const shelfStand = standAt(D, shelfX);
  const shelfBase = at(D, shelfX, KIT.shelf.y + KIT.shelf.t / 2, KIT.shelf.z);
  const fillBase = st === "blender" || st === "kettle" ? at(D, eqX + (st === "blender" ? KIT.pourAside : -KIT.pourAside), KIT.top + KIT.clear, KIT.front) : at(D, eqX, KIT.top + KIT.grate + KIT.clear, KIT.front);
  const fillStand = standAt(D, fillBase[0] - cx(D));
  const yaw = spot.yaw;
  let item: Held[] = [];
  let fill = 0;
  const carryWalk = passWalk(K, fillStand, "west", spot.at[0]);
  const pass = passBase(K, spot, o);
  const holdItem = (f: Frame, base: Vec3, w = 1) => {
    gripOrder(f, o, base, f.heading + (yaw - SOUTH), w);
    item = itemHeld(o, base, f.heading + (yaw - SOUTH), f.heading, fill);
  };
  const carried = (f: Frame) => holdItem(f, carryOf(o, f, K));
  const toolOut: Held[] = [];
  const steps: Step[] = [
    ...moveSteps([home, shelfStand], NORTH, NORTH, P.walk, t),
    {
      dur: P.take,
      frame: (u) => {
        const f = eyes(standing(shelfStand.x, shelfStand.y, NORTH, t + u));
        const reach = sm(u, 0, P.take * 0.45);
        const lift = sm(u, P.take * 0.5, P.take);
        const base = lerp3(shelfBase, carryOf(o, f), lift);
        // The hand reaches the front of the row on the shelf; the cup or glass is the order's from the moment
        // the hand closes on it.
        if (u < P.take * 0.45) {
          item = [];
          gripOrder(f, o, shelfBase, yaw + Math.PI, reach);
        } else holdItem(f, base);
        return f;
      },
    },
    ...moveSteps([shelfStand, fillStand], NORTH, NORTH, P.walk, t, carried),
    {
      dur: P.set,
      frame: (u) => {
        const f = crouch(eyes(standing(fillStand.x, fillStand.y, NORTH, t + u)), KIT.lean * sm(u, 0, P.set * 0.6));
        holdItem(f, lerp3(carryOf(o, standing(fillStand.x, fillStand.y, NORTH, 0)), fillBase, sm(u, 0, P.set * 0.8)), 1 - sm(u, P.set * 0.8, P.set));
        return f;
      },
    },
    {
      dur: P.operate[st],
      frame: (u) =>
        operate(
          K,
          o,
          st,
          fillStand,
          fillBase,
          u,
          t,
          (f, level) => {
            fill = level;
            item = itemHeld(o, fillBase, NORTH + (yaw - SOUTH), f.heading, fill);
          },
          toolOut,
        ),
    },
    {
      dur: P.pick,
      frame: (u) => {
        fill = 1;
        const f = crouch(eyes(standing(fillStand.x, fillStand.y, NORTH, t + u)), KIT.lean * (1 - sm(u, P.pick * 0.4, P.pick)));
        const k = sm(u, P.pick * 0.35, P.pick);
        const base = lerp3(fillBase, carryOf(o, standing(fillStand.x, fillStand.y, NORTH, 0)), k);
        if (u < P.pick * 0.35) {
          item = itemHeld(o, fillBase, NORTH + (yaw - SOUTH), f.heading, 1);
          gripOrder(f, o, fillBase, NORTH + (yaw - SOUTH), sm(u, 0, P.pick * 0.35));
        } else holdItem(f, base);
        return f;
      },
    },
    ...moveSteps(carryWalk, NORTH, SOUTH, P.carry, t, carried),
    approach(carryWalk, t, carried),
    {
      dur: P.put,
      frame: (u) => {
        const end = atPass(carryWalk);
        const f = eyes(standing(end.x, end.y, SOUTH, t + u));
        item = putOn(f, o, pass, f.heading + yaw, u, carryOf(o, f, K));
        return f;
      },
    },
  ];
  const { frame, done } = play(steps, s);
  const tools = restTools(K, frame.heading, "barista");
  const used = new Set(toolOut.map((h) => h.kind));
  frame.held = [...tools.filter((h) => !used.has(h.kind)), ...toolOut, ...(done ? [] : item)];
  return { frame, tools: [...tools.filter((h) => !used.has(h.kind)), ...toolOut], item: done ? [] : item, onPass: done ? itemHeld(o, pass, yaw, 0, 1) : [], done };
}

// Working the drinks equipment: the vessel stands under the spout (machine, fountain) or beside the kettle or the
// blender, and fills as the stream runs.
export function operate(K: Kitchen, o: Extract<Order, { kind: "drink" }>, st: Station, stand: Point, base: Vec3, u: number, t: number, filled: (f: Frame, level: number) => void, toolOut: Held[]): Frame {
  const D = K.drinks;
  const dur = PREP.operate[st];
  const f = crouch(eyes(standing(stand.x, stand.y, NORTH, t + u)), KIT.lean);
  toolOut.length = 0;
  const colour = o.drink.colour;
  const rim = base[1] + VESSEL[o.drink.vessel].h;
  if (st === "machine" || st === "fountain") {
    const spoutY = KIT.spout[st];
    const press = st === "machine" ? at(D, KIT.drinks.machine + KIT.button[0], KIT.button[1], KIT.button[2]) : at(D, KIT.drinks.fountain + KIT.handle.fountain[0], KIT.handle.fountain[1], KIT.handle.fountain[2]);
    const on = sm(u, 0.2, 0.6) * (1 - sm(u, dur - 0.6, dur - 0.2));
    // The machine's button is pressed once and let go; the fountain's lever is held down while it pours.
    f.hands.R = { p: press, w: st === "machine" ? sm(u, 0.05, 0.45) * (1 - sm(u, 0.9, 1.4)) : on, elbow: [-0.7, -1, -0.2], wrist: [-0.2, 0, 0.4] };
    const level = sm(u, 0.7, dur - 0.5);
    filled(f, level);
    if (u > 0.6 && u < dur - 0.4) toolOut.push({ kind: streamKind(colour, spoutY - rim), hand: null, opacity: 1, at: [base[0], spoutY, base[2]], rot: [0, 0, 0] });
    f.look = { p: base, w: 0.5 };
    return f;
  }
  const kind = st === "blender" ? "jar" : "teapot";
  const restBase = st === "blender" ? at(D, KIT.drinks.blender, KIT.top + KIT.blender.base, KIT.blender.z) : at(D, KIT.drinks.kettle, KIT.top + KIT.kettle.base, KIT.kettle.z);
  const run = st === "blender" ? 1.6 : 0;
  const lift = sm(u, run + 0.2, run + 1.0) * (1 - sm(u, dur - 1.0, dur - 0.2));
  const tilt = (st === "blender" ? 1.6 : 0.95) * sm(u, run + 1.1, run + 1.7) * (1 - sm(u, dur - 1.6, dur - 1.0));
  const heading = f.heading + (st === "blender" ? -Math.PI / 2 : Math.PI / 2);
  const over = add3(base, [0, (TOOL[kind] as { lip: number }).lip + KIT.pour - 0.02, 0]);
  const aside = st === "blender" ? -0.12 : 0.12;
  const hover = add3(over, dirToWorld(f.heading, [aside, 0, 0]));
  const toolBase = lerp3(restBase, hover, lift);
  const jitter = st === "blender" && u < run ? Math.sin(u * 60) * 0.002 * sm(u, 0.2, 0.4) : 0;
  const { hold } = toolHold(kind, [toolBase[0] + jitter, toolBase[1], toolBase[2]], heading, tilt);
  const pressing = st === "blender" && u < run ? sm(u, 0, 0.3) * (1 - sm(u, run - 0.3, run)) : 0;
  if (pressing > 0) f.hands.L = { p: add3(restBase, [0, -0.05, 0.08]), w: pressing, elbow: [0.7, -1, -0.2], wrist: [-0.2, 0, -0.4] };
  const grip = sm(u, run, run + 0.25) * (1 - sm(u, dur - 0.25, dur));
  f.hands.R = { p: hold.grip, w: grip, elbow: [-0.7, -1, -0.2], wrist: [-0.2, 0, 0.4] };
  toolOut.push({ kind: kind === "jar" ? "bev.jar" : "bev.teapot", hand: null, opacity: 1, at: hold.at, rot: bodyRot(hold, f.heading) });
  const pouring = tilt > 0.7;
  const level = sm(u, run + 1.6, dur - 1.6);
  filled(f, level);
  if (pouring) {
    const mouth = toolMouth(kind, [toolBase[0], toolBase[1], toolBase[2]], heading, tilt);
    toolOut.push({ kind: streamKind(colour, Math.max(0.05, mouth[1] - rim)), hand: null, opacity: 1, at: mouth, rot: [0, 0, 0] });
  }
  f.look = { p: base, w: 0.5 };
  return f;
}

// The cook: an empty plate or bowl from the shelf onto the board, the pan shaken or the pot stirred on the hob,
// the food turned out onto it from the pan or the pot, and the dish carried round the island's east end to the
// pass.
export function cookFrame(K: Kitchen, o: Extract<Order, { kind: "meal" }>, spot: Spot, s: number, t: number): KitchenFrame {
  const C = K.cook;
  const how = cookingOf(o.meal);
  const P = PREP;
  const home: Point = { x: K.chef[0], y: K.chef[1] };
  const bowlish = how === "pot";
  const shelfX = bowlish ? KIT.cook.bowls : KIT.cook.plates;
  const shelfStand = standAt(C, shelfX);
  const burnerX = how === "pan" ? KIT.cook.pan : KIT.cook.pot;
  const boardStand = standAt(C, workOf(how));
  const burnerStand = boardStand;
  // Which way the pan or the pot tips to turn the food out onto the board: east for the pan, west for the pot.
  const dir = Math.sign(KIT.cook.board - burnerX);
  const shelfBase = at(C, shelfX, KIT.shelf.y + KIT.shelf.t / 2 + (bowlish ? KIT.stack.bowls : KIT.stack.plates), KIT.shelf.cook);
  const board = at(C, KIT.cook.board, KIT.top + KIT.boardH + KIT.clear, KIT.front);
  const burner = at(C, burnerX, KIT.top + KIT.burner.h, KIT.burner.z);
  const yaw = spot.yaw;
  const pass = passBase(K, spot, o);
  let item: Held[] = [];
  let toolOut: Held[] = [];
  const holdDish = (f: Frame, base: Vec3, w = 1) => {
    const y = f.heading + (yaw - SOUTH);
    gripOrder(f, o, base, y, w);
    item = itemHeld(o, base, y, f.heading);
  };
  const holdEmpty = (f: Frame, base: Vec3, w = 1) => {
    const y = f.heading + (yaw - SOUTH);
    gripOrder(f, o, base, y, w);
    item = emptyHeld(o, base, y, f.heading);
  };
  const carryWalk = passWalk(K, boardStand, "east", spot.at[0]);
  const potOrPan = (base: Vec3, heading: number, tilt: number) => (how === "pan" ? panHeld(base, heading, tilt) : potHeld(base, heading, tilt));
  const steps: Step[] = [
    ...moveSteps([home, shelfStand], NORTH, NORTH, P.walk, t),
    {
      dur: P.take,
      frame: (u) => {
        const f = eyes(standing(shelfStand.x, shelfStand.y, NORTH, t + u));
        if (u < P.take * 0.45) {
          item = [];
          gripOrder(f, o, shelfBase, NORTH + (yaw - SOUTH), sm(u, 0, P.take * 0.45));
        } else holdEmpty(f, lerp3(shelfBase, carryOf(o, f), sm(u, P.take * 0.5, P.take)));
        return f;
      },
    },
    ...moveSteps([shelfStand, boardStand], NORTH, NORTH, P.walk, t, (f) => holdEmpty(f, carryOf(o, f))),
    {
      dur: P.set,
      frame: (u) => {
        const f = crouch(eyes(standing(boardStand.x, boardStand.y, NORTH, t + u)), KIT.lean * sm(u, 0, P.set * 0.6));
        holdEmpty(f, lerp3(carryOf(o, standing(boardStand.x, boardStand.y, NORTH, 0)), board, sm(u, 0, P.set * 0.8)), 1 - sm(u, P.set * 0.8, P.set));
        return f;
      },
    },
    {
      dur: P.cook.stir,
      frame: (u) => {
        const f = crouch(eyes(standing(burnerStand.x, burnerStand.y, NORTH, t + u)), KIT.lean);
        item = emptyHeld(o, board, NORTH + (yaw - SOUTH), f.heading);
        const shake = Math.sin(u * 9) * 0.012 * sm(u, 0.3, 0.6) * (1 - sm(u, P.cook.stir - 0.5, P.cook.stir - 0.2));
        const base = add3(burner, dirToWorld(f.heading, [0, how === "pan" ? Math.abs(shake) : 0, how === "pan" ? shake : 0]));
        // The hands stay on the handles from here until the food is out (plating follows straight on).
        const w = sm(u, 0, 0.35);
        const ears = handlesOf(how, base, 0);
        f.hands.L = { p: ears.L, w, elbow: [0.7, -1, -0.2], wrist: [-0.2, 0, -0.4] };
        f.hands.R = { p: ears.R, w, elbow: [-0.7, -1, -0.2], wrist: [-0.2, 0, 0.4] };
        toolOut = potOrPan(base, f.heading, 0);
        f.look = { p: burner, w: 0.6 };
        return f;
      },
    },
    {
      dur: P.cook.plate,
      frame: (u) => {
        const D = P.cook.plate;
        const f = crouch(eyes(standing(burnerStand.x, burnerStand.y, NORTH, t + u)), KIT.lean);
        // Held over the plate's near edge, so tipping it turns the food out onto the plate.
        const over = add3(board, [-0.13 * dir, 0.15, 0]);
        const tilt = dir * 0.9 * sm(u, 1.1, 1.6) * (1 - sm(u, D - 1.6, D - 1.2));
        const pan = u < D / 2 ? path3(burner, over, sm(u, 0.1, 1.0)) : path3(over, burner, sm(u, D - 1.1, D - 0.2));
        const w = 1 - sm(u, D - 0.2, D);
        const ears = handlesOf(how, pan, tilt);
        f.hands.L = { p: ears.L, w, elbow: [0.7, -1, -0.2], wrist: [-0.2, 0, -0.4] };
        f.hands.R = { p: ears.R, w, elbow: [-0.7, -1, -0.2], wrist: [-0.2, 0, 0.4] };
        toolOut = potOrPan(pan, f.heading, tilt);
        const served = sm(u, 1.4, 2.2);
        const y = NORTH + (yaw - SOUTH);
        // The food comes out of the pan or the pot: the dish (the same vessel with the food on it) fades in over
        // the empty vessel, which is dropped only once the dish is fully there.
        item = [...(served < 1 ? emptyHeld(o, board, y, f.heading) : []), ...itemHeld(o, board, y, f.heading, 1, served).filter((h) => h.opacity > 0.001)];
        f.look = { p: board, w: 0.6 };
        return f;
      },
    },
    {
      dur: P.pick,
      frame: (u) => {
        const f = crouch(eyes(standing(boardStand.x, boardStand.y, NORTH, t + u)), KIT.lean * (1 - sm(u, P.pick * 0.4, P.pick)));
        if (u < P.pick * 0.35) {
          item = itemHeld(o, board, NORTH + (yaw - SOUTH), f.heading);
          gripOrder(f, o, board, NORTH + (yaw - SOUTH), sm(u, 0, P.pick * 0.35));
        } else holdDish(f, lerp3(board, carryOf(o, standing(boardStand.x, boardStand.y, NORTH, 0)), sm(u, P.pick * 0.35, P.pick)));
        return f;
      },
    },
    ...moveSteps(carryWalk, NORTH, SOUTH, P.carry, t, (f) => holdDish(f, carryOf(o, f, K))),
    approach(carryWalk, t, (f) => holdDish(f, carryOf(o, f, K))),
    {
      dur: P.put,
      frame: (u) => {
        const end = atPass(carryWalk);
        const f = eyes(standing(end.x, end.y, SOUTH, t + u));
        item = putOn(f, o, pass, f.heading + yaw, u, carryOf(o, f, K));
        return f;
      },
    },
  ];
  toolOut = [];
  const { frame, done } = play(steps, s);
  const tools = restTools(K, frame.heading, "chef");
  const moved = new Set(toolOut.map((h) => h.kind));
  const rest = tools.filter((h) => !moved.has(h.kind) && !(moved.has("cook.pan") && h.kind === "cook.bits") && !(moved.has("cook.pot") && h.kind === "cook.liquid"));
  frame.held = [...rest, ...toolOut, ...(done ? [] : item)];
  return { frame, tools: [...rest, ...toolOut], item: done ? [] : item, onPass: done ? itemHeld(o, pass, yaw, 0) : [], done };
}

// Back to the post after a delivery: a step back from the pass, round the island's end and along the station.
function homePath(K: Kitchen, who: "barista" | "chef", spotX: number): Point[] {
  const homeP: Point = who === "barista" ? { x: K.barista[0], y: K.barista[1] } : { x: K.chef[0], y: K.chef[1] };
  const side = who === "barista" ? K.west : K.east;
  return rounded([{ x: spotX, y: K.walk }, { x: side, y: K.walk }, { x: side, y: K.work }, homeP], KIT.corner);
}

export function homeFrame(K: Kitchen, who: "barista" | "chef", spotX: number, s: number, t: number): { frame: Frame; done: boolean } {
  const path = homePath(K, who, spotX);
  const from = atPass(path.slice(0, 1));
  if (s < PREP.step) return { frame: eyes(stepBetween(standing(from.x, from.y, SOUTH, t), standing(path[0].x, path[0].y, SOUTH, t), s / PREP.step)), done: false };
  const total = moveSeconds(path, SOUTH, NORTH);
  const u = s - PREP.step;
  const r = play(moveSteps(path, SOUTH, NORTH, total, t - u), u);
  return { frame: r.frame, done: r.done };
}

export function homeSecondsOf(K: Kitchen, who: "barista" | "chef", spotX: number): number {
  return PREP.step + moveSeconds(homePath(K, who, spotX), SOUTH, NORTH);
}

export function kitchenIdle(K: Kitchen, who: "barista" | "chef", t: number): Frame {
  const p = who === "barista" ? K.barista : K.chef;
  return eyes(standing(p[0], p[1], NORTH, t));
}

export function longestCarry(K: Kitchen): number {
  let n = 0;
  for (const sp of K.pass.spots) {
    for (const x of [KIT.drinks.machine, KIT.drinks.fountain, KIT.drinks.kettle - KIT.pourAside, KIT.drinks.blender + KIT.pourAside]) n = Math.max(n, moveSeconds(passWalk(K, standAt(K.drinks, x), "west", sp.x), NORTH, SOUTH));
    for (const how of ["pan", "pot"] as const) n = Math.max(n, moveSeconds(passWalk(K, standAt(K.cook, workOf(how)), "east", sp.x), NORTH, SOUTH));
  }
  return n;
}

// The longest move along a station: from the post to a shelf, or from a shelf to the equipment.
export function longestMove(K: Kitchen): number {
  let n = 0;
  const D = KIT.drinks;
  const fills = [D.machine, D.fountain, D.kettle - KIT.pourAside, D.blender + KIT.pourAside];
  for (const shelf of [D.glasses, D.cups]) {
    n = Math.max(n, moveSeconds([{ x: K.barista[0], y: K.barista[1] }, standAt(K.drinks, shelf)], NORTH, NORTH));
    for (const x of fills) n = Math.max(n, moveSeconds([standAt(K.drinks, shelf), standAt(K.drinks, x)], NORTH, NORTH));
  }
  for (const shelf of [KIT.cook.plates, KIT.cook.bowls]) {
    n = Math.max(n, moveSeconds([{ x: K.chef[0], y: K.chef[1] }, standAt(K.cook, shelf)], NORTH, NORTH));
    for (const how of ["pan", "pot"] as const) n = Math.max(n, moveSeconds([standAt(K.cook, shelf), standAt(K.cook, workOf(how))], NORTH, NORTH));
  }
  return n;
}

// The kitchen's sounds for an order, in seconds since the guest began to sit, all from the house sound set: the
// cup, glass or plate taken off the shelf and set down, the machine, the tap, the kettle's pour or the blender,
// the pan's sizzle or the soup poured from the pot, and the order set on the pass. The cook holding the pot
// still on the hob is silent (no spoon in it); so is the pan tipped onto the plate (the food slides out).
export type KitchenMoment = { at: number; sound: string; gain: number };

export function kitchenMoments(o: Order): KitchenMoment[] {
  const P = PREP;
  const start = SERVE.sit;
  const kind = prepKind(o);
  const taken = start + P.walk + P.take * 0.5;
  const set = start + P.walk + P.take + P.walk + P.set * 0.8;
  const work = start + P.walk + P.take + P.walk + P.set;
  const passed = start + prepSeconds(kind) - P.put * 0.3;
  if (o.kind === "meal") {
    const turned = work + P.cook.stir;
    const cook: KitchenMoment[] = kind === "pan" ? [{ at: work + 0.5, sound: "sizzle", gain: 0.3 }] : [{ at: turned + 1.4, sound: "pour-cup", gain: 0.26 }];
    return [{ at: taken, sound: "cup-set", gain: 0.14 }, { at: set, sound: "cup-set", gain: 0.18 }, ...cook, { at: passed, sound: "cup-set", gain: 0.2 }];
  }
  const glass = o.drink.served === "hot" ? "cup-set" : "glass-set";
  const st = kind as Station;
  const run: KitchenMoment[] =
    st === "machine"
      ? [{ at: work + 0.5, sound: "espresso", gain: 0.34 }]
      : st === "fountain"
        ? [
            { at: work + 0.3, sound: "tap-pull", gain: 0.24 },
            { at: work + 0.7, sound: o.drink.prep === "can" || o.drink.prep === "bottle" || o.drink.prep === "tin" ? "pour-fizzy" : "pour-glass", gain: 0.28 },
          ]
        : st === "kettle"
          ? [{ at: work + 1.7, sound: "pour-cup", gain: 0.3 }]
          : [
              { at: work + 0.1, sound: "blender", gain: 0.28 },
              { at: work + 3.3, sound: "pour-glass", gain: 0.26 },
            ];
  return [{ at: taken, sound: glass, gain: 0.14 }, { at: set, sound: glass, gain: 0.18 }, ...run, { at: passed, sound: glass, gain: 0.2 }];
}

export const KITCHEN_SOUNDS = ["cup-set", "glass-set", "espresso", "tap-pull", "pour-glass", "pour-fizzy", "pour-cup", "blender", "sizzle"];
