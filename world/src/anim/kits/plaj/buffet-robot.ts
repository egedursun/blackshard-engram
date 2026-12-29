import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import "../../../fx/props/plaj-buffet";
import { TRAY, TRAY_FOOD, plajEmptyKind } from "../../../fx/props/plaj-buffet";
import { coverOf, kindOf, type Snack } from "../../../items/snacks";
import { lookOf, mealKind } from "../../../fx/props/meals";
import type { Meal } from "../../../items/meals";
import { MEAL } from "../salon/meals";
import "../../../fx/props/terrace";
import type { Point } from "../../../layout";
import { dirToWorld, type Frame, type Held } from "../../frame";
import { bodyRot, inHand, mixHold, type Hold } from "../../face";
import { add3, lerp3, standing, stepBetween } from "../kit";
import { sm } from "../salon/common";
import { shapeOf } from "../salon/snacks";
import { KIT, carryOf, gripOrder, moveSeconds, moveSteps, operate, path3, pathLength, play, putOn, turnTime, type Kitchen, type Step } from "../kafe/kitchen";
import { itemHeld, type Order } from "../kafe/order";
import { crouch, eyes, turnFrame, walkEnd, walkFrame, walkStart } from "../kafe/robot";
import { BUFFET_DIMS } from "./buffet-dims";
import { BEACH_MEAL_IDS, ROBOT, WEST_TRAYS, clearSeconds, dished, drinkStation, robotSteps, trayDoorOf, type PlajOrder } from "./buffet-plan";

// The beach buffet's robot: it works along the kiosk's back fitting facing north and turns round to the counter.
// Every order is made in view from things that are always there: a glass off the shelf filled at the fountain or
// poured from the blender jar (the café barista's own beats, kafe/kitchen.ts); the meal's empty plate, board or bowl
// off the shelf onto the prep board, its cold tray out of the cold cabinet and the food turned out of it onto the
// vessel, the tray back; a snack off the cabinet's snack shelf. The order is set on the counter's middle, where the
// engram's move takes it. After the guest has set the empties back down there, the robot takes them into the dish
// bin. A pure function of time: the same order always plays the same way.

export type Kiosk = {
  back: [number, number, number, number];
  drinks: [number, number, number, number];
  counter: [number, number, number, number];
  end: [number, number, number, number];
  bin: { x: number; w: number; d: number; depth: number };
  glasses: number;
  ice: { x: number; cup: number };
  board: { x: number; w: number; d: number };
  cutlery: number;
  plates: number;
  bowls: number;
  cabinet: { box: [number, number, number, number]; split: number; height: number };
  post: [number, number];
  work: number;
  walk: number;
};

export const NORTH = Math.PI;
export const SOUTH = 0;

// The cold cabinet's inside: its walls, the shelves the trays stand on (three, four trays to each, in BEACH_MEAL_IDS
// order) and the snack shelf; the doors' tracks in front, the west door on the back track. A door slides by `slide`
// to open, its pull bar `pull` in from its outer edge at `bar` high.
export const CABINET = {
  wall: 0.04,
  // The tray shelves (the lowest a rack over the cabinet's floor, clear of the door track), two trays to each, side by side in the door's opening:
  // three behind the west door, two behind the east door, below and above its snack shelf. None is higher than the
  // robot reaches in level.
  shelves: { west: [0.98, 1.16, 1.34], east: [0.98, 1.34] },
  cols: 2,
  pitch: 0.22,
  // The tray's front stands this far behind the cabinet's front face.
  inset: 0.05,
  snack: { y: 1.12, inset: 0.12 },
  // A door slides `slide` to open: the opening is as wide, beside the cabinet's side wall, and the robot works it
  // from in front of the opening, its right hand on the bar.
  door: { t: 0.016, back: 0.035, front: 0.015, slide: { west: 0.7, east: 0.62 }, pull: 0.12, bar: 1.32, h: 0.895 },
};

// The work top's stacks: three plates, two bowls, the top one taken; the glasses two by two on a tray.
export const STACK = { plate: 0.013, plates: 3, bowl: 0.061, bowls: 2, z: 0.12, rack: 0.012, glass: { dx: 0.065, front: 0.22, back: 0.09 } };

// The robot's side of the counter, and the order's place on it.
export function counterSpot(k: Kiosk): Vec3 {
  const c = k.counter;
  const S = BUFFET_DIMS.counter;
  return [(c[0] + c[2]) / 2 + S.set.x, S.top + S.clear, (c[1] + c[3]) / 2 + S.set.z];
}

// Where the guest sets the empties down: the counter's west end.
export function returnSpot(k: Kiosk): Vec3 {
  const c = k.counter;
  const S = BUFFET_DIMS.counter;
  return [(c[0] + c[2]) / 2 + S.back.x, S.top + S.clear, (c[1] + c[3]) / 2 + S.back.z];
}

// The order stands on the counter turned to the guest, who faces north there.
export const COUNTER_YAW = NORTH;

// The café kitchen's measures applied to the kiosk, for the café's beats (kafe/kitchen.ts): the drinks line is its
// drinks station; the carried order rises over the counter as the robot crosses from the working line.
export function kitchenOf(k: Kiosk): Kitchen {
  return {
    drinks: k.drinks,
    cook: k.drinks,
    island: k.counter,
    barista: k.post,
    chef: k.post,
    work: k.work,
    walk: k.work + 0.8,
    west: k.post[0],
    east: k.post[0],
    pass: { y: k.counter[1], top: BUFFET_DIMS.counter.top, spots: [] },
  };
}

const cx = (b: [number, number, number, number]) => (b[0] + b[2]) / 2;
const cz = (b: [number, number, number, number]) => (b[1] + b[3]) / 2;

// The back fitting's middle line, from which everything on the work top but the drinks line is placed. The drinks
// line is placed from its own (café) station box, `drinks`, which stands a little forward of it so the café's
// fountain and blender beats reach from the robot's working line as they do in the café.
function topZ(k: Kiosk): number {
  return cz(k.back);
}

// --- where things are ----------------------------------------------------------------------------------------

// The glass the robot takes: the front row's west one, on the glass tray between the blender and the fountain.
export function glassesBase(k: Kiosk): Vec3 {
  return [k.glasses - STACK.glass.dx, KIT.top + STACK.rack + KIT.clear, topZ(k) + STACK.glass.front];
}

export function fillBase(k: Kiosk, o: Extract<PlajOrder, { kind: "drink" }>): Vec3 {
  const st = drinkStation(o.drink);
  const D = k.drinks;
  if (st === "blender") return [cx(D) + KIT.drinks.blender + KIT.pourAside, KIT.top + KIT.clear, cz(D) + KIT.front];
  return [cx(D) + KIT.drinks.fountain, KIT.top + KIT.grate + KIT.clear, cz(D) + KIT.front];
}

type Dished = Extract<PlajOrder, { kind: "meal" | "ice" }>;

export function bowlish(o: Dished): boolean {
  return o.meal.family === "bowl" || o.meal.family === "pot";
}

// The top plate or bowl of its stack on the work top (the robot takes the top one).
export function vesselShelf(k: Kiosk, o: Dished): Vec3 {
  const b = bowlish(o);
  return [b ? k.bowls : k.plates, KIT.top + (b ? STACK.bowl * (STACK.bowls - 1) : STACK.plate * (STACK.plates - 1)) + KIT.clear, topZ(k) + STACK.z];
}

export function boardBase(k: Kiosk): Vec3 {
  return [k.board.x, KIT.top + KIT.boardH + KIT.clear, topZ(k) + KIT.front];
}

// A meal's cold tray in its slot: on its shelf, its front `inset` behind the cabinet's front.
export function traySlot(k: Kiosk, id: string): Vec3 {
  const i = BEACH_MEAL_IDS.indexOf(id);
  if (i < 0) throw new Error(`no tray for ${id}`);
  const side = trayDoorOf(id);
  const j = side === "west" ? i : i - WEST_TRAYS;
  const col = j % CABINET.cols;
  const row = Math.floor(j / CABINET.cols);
  const mid = openingMid(k, side);
  return [mid + (col - (CABINET.cols - 1) / 2) * CABINET.pitch, CABINET.shelves[side][row] + KIT.clear, k.cabinet.box[3] - CABINET.inset - TRAY.d / 2];
}

// The middle of a door's opening once it is open: beside the cabinet's side wall, as wide as the door slides.
export function openingMid(k: Kiosk, side: "west" | "east"): number {
  const C = k.cabinet.box;
  const W = CABINET.wall;
  const D = CABINET.door;
  return side === "west" ? C[0] + W + D.slide.west / 2 : C[2] - W - D.slide.east / 2;
}

// Where a snack is taken from: the middle of the snack shelf behind the east door's opening.
export function snackSlot(k: Kiosk): Vec3 {
  const C = k.cabinet.box;
  return [openingMid(k, "east"), CABINET.snack.y + KIT.clear, C[3] - CABINET.snack.inset];
}

// Where the robot stands to work a door and reach through its opening.
export function doorStand(k: Kiosk, side: "west" | "east"): Point {
  return { x: openingMid(k, side), y: k.work };
}

// The doors: the west one (back track) slides east to open, the east one (front track) slides west. `open` 0..1.
export function doorX(k: Kiosk, side: "west" | "east", open: number): number {
  const C = k.cabinet.box;
  const D = CABINET.door;
  return side === "west" ? (C[0] + k.cabinet.split) / 2 + D.slide.west * open : (k.cabinet.split + C[2]) / 2 - D.slide.east * open;
}

// A door's pull bar, on its outer edge (west door: west edge; east door: east edge).
export function pullOf(k: Kiosk, side: "west" | "east", open: number): Vec3 {
  const C = k.cabinet.box;
  const D = CABINET.door;
  const half = side === "west" ? (k.cabinet.split - C[0]) / 2 : (C[2] - k.cabinet.split) / 2;
  const x = doorX(k, side, open) + (side === "west" ? -1 : 1) * (half - D.pull);
  const z = C[3] - (side === "west" ? D.back : D.front) + D.t / 2 + 0.03;
  return [x, D.bar, z];
}


// --- what is held ------------------------------------------------------------------------------------------------

function asCafe(o: Exclude<PlajOrder, { kind: "snack" }>): Order {
  return dished(o) ? { kind: "meal", meal: o.meal } : { kind: "drink", drink: o.drink };
}

// A snack in its pack, standing with its base at `base`, turned to the world yaw `yaw`, for a body facing `heading`.
export function snackHeld(s: Snack, base: Vec3, yaw: number, heading: number, opacity = 1): Held {
  return { kind: kindOf(s), hand: null, opacity, at: base, rot: [0, yaw - heading, 0] };
}

// The robot's right hand on a snack's pack standing at `base`: the house snack's own grip point (salon/snacks.ts).
export function snackGrip(s: Snack, base: Vec3, yaw: number): Vec3 {
  const g = shapeOf(kindOf(s)).grip;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, "YXZ"));
  const v = new THREE.Vector3(g.grip[0], g.grip[1], g.grip[2]).applyQuaternion(q);
  return [base[0] + v.x, base[1] + v.y, base[2] + v.z];
}

// The utensil a meal is eaten with on the lap (a knife-and-fork meal with its fork alone), and whether it has one.
export function toolGripOf(m: Pick<Meal, "utensil">) {
  return m.utensil === "spoon" ? MEAL.spoon : m.utensil === "chopsticks" ? MEAL.sticks : MEAL.fork;
}

export function hasTool(o: PlajOrder): boolean {
  return dished(o) && o.meal.utensil !== "hands";
}

// The utensil resting in the dish standing at `plate` (the house meal's rest: MEAL.rest, MEAL.aim), for a dish
// turned to `yaw`; `scoop` dips its tip into the food.
export function toolRest(m: Meal, yaw: number, plate: Vec3, scoop = 0): Hold {
  const g = toolGripOf(m);
  const rot = MEAL.rest;
  const surface = MEAL.surface[lookOf(m.id).vessel];
  const reach = new THREE.Vector3(g.tip[0] - g.grip[0], g.tip[1] - g.grip[1], g.tip[2] - g.grip[2]);
  const aim = add3(plate, add3(dirToWorld(yaw, MEAL.aim), [0, surface - MEAL.dip * scoop, 0]));
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], yaw + rot[1], rot[2], "YXZ"));
  const r = reach.clone().applyQuaternion(q);
  return inHand(g, [aim[0] - r.x, aim[1] - r.y, aim[2] - r.z], yaw, rot);
}

// The order's props for a body facing `heading` (its fill for a drink); a dish with its utensil laid in it unless
// `tool` is false (before the robot lays it).
export function orderHeld(o: PlajOrder, base: Vec3, yaw: number, heading: number, fill = 1, opacity = 1, tool = true): Held[] {
  if (o.kind === "snack") {
    // A pack still shut wears its cover (the house snack's own strip, lid or wrap: salon/snacks.ts takenAt).
    const pack = snackHeld(o.snack, base, yaw, heading, opacity);
    return coverOf(o.snack) ? [pack, { ...pack, kind: kindOf(o.snack, "cover") }] : [pack];
  }
  const out = itemHeld(asCafe(o), base, yaw, heading, fill, opacity);
  if (tool && hasTool(o) && dished(o)) {
    const r = toolRest(o.meal, yaw, base);
    out.push({ kind: mealKind(o.meal, "tool"), hand: null, opacity, at: r.at, rot: bodyRot(r, heading) });
  }
  return out;
}

// The cutlery pot beside the board, and a utensil standing in it as the robot draws it out.
export function cutleryBase(k: Kiosk): Vec3 {
  return [k.cutlery, KIT.top + KIT.clear, topZ(k) + KIT.front];
}

function inPot(k: Kiosk, m: Meal, heading: number, lift: number): Hold {
  const g = toolGripOf(m);
  const top = add3(cutleryBase(k), [0, 0.13 + 0.12 * lift, 0]);
  return inHand(g, top, heading, [-Math.PI / 2 + 0.25, 0, 0]);
}

function emptyHeld(o: Dished, base: Vec3, yaw: number, heading: number, opacity = 1): Held[] {
  return [{ kind: plajEmptyKind(o.meal.id), hand: null, opacity, at: base, rot: [0, yaw - heading, 0] }];
}

// A tray and its food, standing at `base` turned to the world yaw `yaw`, tipped by `tilt` about its long side.
export function trayHeld(id: string, base: Vec3, yaw: number, heading: number, tilt = 0): Held[] {
  const rot: Vec3 = [0, yaw - heading, -tilt];
  return [
    { kind: "plaj.tray", hand: null, opacity: 1, at: base, rot },
    { kind: "plaj.tray.food", hand: null, opacity: 1, at: base, rot, tint: TRAY_FOOD[id] },
  ];
}

// The hands on a tray's two ears.
function trayEars(base: Vec3, yaw: number, tilt: number): { L: Vec3; R: Vec3 } {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, -tilt, "YXZ"));
  const ear = (x: number): Vec3 => {
    const v = new THREE.Vector3(x, TRAY.h - TRAY.ear.h / 2, 0).applyQuaternion(q);
    return [base[0] + v.x, base[1] + v.y, base[2] + v.z];
  };
  const w = TRAY.w / 2 + TRAY.ear.w * 0.6;
  // Facing north with the tray across the body, the robot's left hand is on its west ear.
  return { L: ear(w), R: ear(-w) };
}

const ARM = { L: { elbow: [0.7, -1, -0.2] as Vec3, wrist: [-0.2, 0, -0.4] as Vec3 }, R: { elbow: [-0.7, -1, -0.2] as Vec3, wrist: [-0.2, 0, 0.4] as Vec3 } };

// --- moving along the fitting ----------------------------------------------------------------------------------

// A move along the back fitting in a fixed budget: a side-step (facing the fitting) when it is short, else the café
// kitchen's turn, walk and turn; the rest of the budget is a pause at the end.
const SIDE = { max: KIT.side, base: 0.5, per: 0.55 };

export function sideSeconds(len: number): number {
  return SIDE.base + SIDE.per * len;
}

function along(a: Point, b: Point, heading: number, budget: number, t: number, hold: (f: Frame) => void): Step[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len > SIDE.max * 2) return moveSteps([a, b], heading, heading, budget, t, hold);
  const wait = (p: Point, dur: number): Step => ({
    dur,
    frame: (u) => {
      const f = eyes(standing(p.x, p.y, heading, t + u));
      hold(f);
      return f;
    },
  });
  if (len < 1e-3) return [wait(a, budget)];
  // Up to the café's side-step (KIT.side) in one step, up to twice it in two.
  const n = len > SIDE.max ? 2 : 1;
  const dur = sideSeconds(len / n);
  const at = (q: number): Point => ({ x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q });
  const steps: Step[] = [];
  for (let i = 0; i < n; i++) {
    const p = at(i / n);
    const q = at((i + 1) / n);
    steps.push({
      dur,
      frame: (u) => {
        const f = eyes(stepBetween(standing(p.x, p.y, heading, t + u), standing(q.x, q.y, heading, t + u), u / dur));
        hold(f);
        return f;
      },
    });
  }
  return [...steps, wait(b, budget - dur * n)];
}

export function alongSeconds(a: Point, b: Point, heading: number): number {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  return len > SIDE.max * 2 ? moveSeconds([a, b], heading, heading) : len < 1e-3 ? 0 : len > SIDE.max ? 2 * sideSeconds(len / 2) : sideSeconds(len);
}

// Carrying a cold tray between the cabinet and the board: a step back from the fitting, side-steps along, a step in,
// so the tray held out in front never passes through the cabinet's front.
export const TRAY_BACK = 0.24;
export const TRAY_HOLD = 0.34;

function trayWay(a: Point, b: Point, budget: number, t: number, hold: (f: Frame) => void): Step[] {
  const a1 = { x: a.x, y: a.y + TRAY_BACK };
  const b1 = { x: b.x, y: b.y + TRAY_BACK };
  const back = sideSeconds(TRAY_BACK);
  const mid = alongSeconds(a1, b1, NORTH);
  return [...along(a, a1, NORTH, back, t, hold), ...along(a1, b1, NORTH, mid, t, hold), ...along(b1, b, NORTH, budget - back - mid, t, hold)];
}

// A carry in a fixed budget: the café kitchen's turn, walk and turn (kafe/kitchen.ts moveSteps), but turning at
// `CARRY_TURN` times its pace, so an order held out in front never swings round faster than the hands may move.
export const CARRY_TURN = 1.8;

function carryTurn(from: number, to: number): number {
  return turnTime(from, to) * CARRY_TURN;
}

export function carrySteps(points: Point[], start: number, end: number, budget: number, t: number, hold: (f: Frame) => void): Step[] {
  const a = points[0];
  const z = points[points.length - 1];
  const held = (f: Frame) => {
    hold(f);
    return f;
  };
  const walk = pathLength(points) / KIT.speed;
  const dir = walkStart(points);
  const out = walkEnd(points);
  const t0 = carryTurn(start, dir);
  const t1 = carryTurn(out, end);
  return [
    ...(t0 > 0 ? [{ dur: t0, frame: (u: number) => held(turnFrame(a, start, dir, u / t0, t + u)) }] : []),
    { dur: walk, frame: (u: number) => held(walkFrame(points, u / walk, walk, t + u, undefined)) },
    ...(t1 > 0 ? [{ dur: t1, frame: (u: number) => held(turnFrame(z, out, end, u / t1, t + u)) }] : []),
    { dur: budget - t0 - t1 - walk, frame: (u: number) => held(eyes(standing(z.x, z.y, end, t + u))) },
  ];
}

export function carryMoveSeconds(points: Point[], start: number, end: number): number {
  return carryTurn(start, walkStart(points)) + pathLength(points) / KIT.speed + carryTurn(walkEnd(points), end);
}

// From the working line, round to the counter's middle (it turns as it goes and ends facing south).
export function carryPath(k: Kiosk, from: Point): Point[] {
  const spot = counterSpot(k);
  return [from, { x: spot[0], y: k.walk }];
}

export function carrySeconds(k: Kiosk, from: Point): number {
  return carryMoveSeconds(carryPath(k, from), NORTH, SOUTH);
}

// At the counter line the robot steps up to the counter, and back from it before it turns to go.
export const APPROACH = 0.2;

function atCounter(k: Kiosk, x = counterSpot(k)[0]): Point {
  return { x, y: k.walk + APPROACH };
}

function approachStep(k: Kiosk, t: number, hold: (f: Frame) => void, back = false, x = counterSpot(k)[0]): Step {
  const a = { x, y: k.walk };
  const b = atCounter(k, x);
  const [p, q] = back ? [b, a] : [a, b];
  return {
    dur: ROBOT.step,
    frame: (u) => {
      const f = eyes(stepBetween(standing(p.x, p.y, SOUTH, t + u), standing(q.x, q.y, SOUTH, t + u), u / ROBOT.step));
      hold(f);
      return f;
    },
  };
}

// --- the cabinet doors ------------------------------------------------------------------------------------------

export type Doors = { west: number; east: number };

// Sliding a door: from in front of its opening a hand reaches the pull bar, slides the door and lets go: the right
// hand for the west door (its bar travels left to right), the left for the east door (right to left).
// `from` and `to` are the door's openness at the start and the end.
function slideDoor(k: Kiosk, side: "west" | "east", from: number, to: number, dur: number, t: number, doors: Doors, hold: (f: Frame) => void): Step {
  const at = doorStand(k, side);
  return {
    dur,
    frame: (u) => {
      const reach = sm(u, 0, 0.3);
      const slide = sm(u, 0.3, dur - 0.3);
      const off = sm(u, dur - 0.25, dur);
      const open = from + (to - from) * slide;
      doors[side] = open;
      const f = eyes(standing(at.x, at.y, NORTH, t + u));
      const hand = side === "west" ? "R" : "L";
      f.hands[hand] = { p: pullOf(k, side, open), w: reach * (1 - off), ...ARM[hand] };
      hold(f);
      return f;
    },
  };
}

// --- one order ---------------------------------------------------------------------------------------------------

export type RobotAt = {
  frame: Frame;
  // What the robot holds (the order, the tray) and the tools it has moved (the blender jar), drawn with its body.
  held: Held[];
  // The order standing on the counter once it is made, in world yaw (heading 0).
  onCounter: Held[];
  doors: Doors;
  // The ice cream well's lid, slid back 0..1.
  lid: number;
  // The cold tray that is out of its slot, by meal id (the cabinet layer leaves its slot empty).
  trayOut: string | null;
  // Whether the blender jar or the ice cream scoop is off its rest: the kiosk's layer draws both at rest in its own
  // static mesh, and while either is out the robot's frame draws both itself (`held`, the one at rest as it rests).
  toolsOut: boolean;
  done: boolean;
};

// The kiosk's two lit strips, in the kiosk's coordinates (x, height, y; min then max): the drinks fountain's panel
// and the strip under the cold cabinet's top. The back fitting's model draws them (station/plaj/buffet-models.ts,
// in the station's batches); the kiosk's layer keeps them among its pieces for the clearance tests.
export function kioskStrips(k: Kiosk): { fountain: [number, number, number, number, number, number]; cabinet: [number, number, number, number, number, number] } {
  const D = k.drinks;
  const fx = cx(D) + KIT.drinks.fountain;
  const zd = cz(D) + 0.021;
  const C = k.cabinet.box;
  const W = CABINET.wall;
  const ch = k.cabinet.height - KIT.top - 0.02;
  const back = C[1] + 0.035;
  const y = KIT.top;
  return {
    fountain: [fx - 0.13, 1.3, zd - 0.005, fx + 0.13, 1.33, zd + 0.005],
    cabinet: [C[0] + W + 0.02, y + ch - W - 0.018, back + 0.06, C[2] - W - 0.02, y + ch - W - 0.004, back + 0.09],
  };
}

// The tools the robot's layer draws where they rest: the blender jar on its base (as the café's barista draws it) and
// the ice cream scoop in its cup of water.
function rest(k: Kiosk, heading: number, jar: boolean, scoop: boolean): Held[] {
  const D = k.drinks;
  const out: Held[] = [];
  if (jar) out.push({ kind: "bev.jar", hand: null, opacity: 1, at: [cx(D) + KIT.drinks.blender, KIT.top + KIT.blender.base, cz(D) + KIT.blender.z], rot: [0, -heading, 0] });
  if (scoop) {
    const h = scoopHold({ heading: NORTH } as Frame, scoopRest(k), ICE.pitch);
    out.push({ kind: "ice_cream_scoop", hand: null, opacity: 1, at: h.at, rot: bodyRot(h, heading) });
  }
  return out;
}

export function restHeld(k: Kiosk, heading: number): Held[] {
  return rest(k, heading, true, true);
}

// --- the ice cream well ------------------------------------------------------------------------------------------

// The house ice cream counter's well (items/terrace.ts TERRACE_ITEMS.ice, anim/kits/terrace/icecream.ts): three tubs
// under a glass hood whose lid slides back, the scoop resting in a cup of water at the front, held and dug the house
// way.
export const ICE = {
  tubs: [-0.15, 0, 0.15],
  tubZ: 0.04,
  hood: 0.16,
  lid: 0.26,
  lidZ: 0.02,
  slide: 0.06,
  cupZ: 0.2,
  serveZ: 0.27,
  cupH: 0.07,
  scoop: { len: 0.17, grip: -0.17 * 0.38, bowl: 0.17 * 0.3 },
  pitch: 0.8,
  press: 1.6,
  dip: 0.03,
  // The robot stands between the well and the board, reaching both.
  stand: 0.2,
};

function iceZ(k: Kiosk, z: number): number {
  return topZ(k) + z;
}

// Where the ice cream's bowl stands while it is filled: on the top in front of the well.
export function iceServe(k: Kiosk): Vec3 {
  return [k.ice.x, KIT.top + KIT.clear, iceZ(k, ICE.serveZ)];
}

export function scoopRest(k: Kiosk): Vec3 {
  return [k.ice.cup, KIT.top + 0.09 + 0.06, iceZ(k, ICE.cupZ)];
}

export function tubAt(k: Kiosk): Vec3 {
  return [k.ice.x + ICE.tubs[1], KIT.top + 0.02 + 0.05, iceZ(k, ICE.tubZ + 0.06)];
}

export function lidFront(k: Kiosk, open: number): Vec3 {
  return [k.ice.x, KIT.top + ICE.hood + 0.03, iceZ(k, ICE.lidZ + ICE.lid / 2 - ICE.slide * open)];
}

function scoopHold(f: Pick<Frame, "heading">, bowl: Vec3, pitch: number): Hold {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, f.heading, 0, "YXZ"));
  const at = new THREE.Vector3(...bowl).sub(new THREE.Vector3(0, 0, ICE.scoop.bowl).applyQuaternion(quat));
  const grip = new THREE.Vector3(0, 0, ICE.scoop.grip).applyQuaternion(quat).add(at);
  return { at: [at.x, at.y, at.z], quat, grip: [grip.x, grip.y, grip.z] };
}

export function postOf(k: Kiosk): Point {
  return { x: k.post[0], y: k.post[1] };
}

export function idleFrame(k: Kiosk, t: number): Frame {
  return eyes(standing(k.post[0], k.post[1], NORTH, t));
}

// Back from the counter to the post after setting an order down: a step back, round and along to the post.
export function homeSeconds(_k: Kiosk): number {
  return ROBOT.step + ROBOT.home;
}

export function homeFrame(k: Kiosk, s: number, t: number): Frame {
  const x = counterSpot(k)[0];
  const steps: Step[] = [approachStep(k, t, () => {}, true, x), ...moveSteps([{ x, y: k.walk }, postOf(k)], SOUTH, NORTH, ROBOT.home, t, () => {})];
  const { frame } = play(steps, s);
  frame.held = [];
  return frame;
}

function drinkSteps(k: Kiosk, o: Extract<PlajOrder, { kind: "drink" }>, t: number, s: { item: Held[]; tools: Held[] }): Step[] {
  const K = kitchenOf(k);
  const c = asCafe(o) as Extract<Order, { kind: "drink" }>;
  const st = drinkStation(o.drink);
  const yaw = COUNTER_YAW;
  const shelfBase = glassesBase(k);
  const shelfStand = { x: shelfBase[0], y: k.work };
  const base = fillBase(k, o);
  const fillStand = { x: base[0], y: k.work };
  const spot = counterSpot(k);
  let fill = 0;
  const holdItem = (f: Frame, at: Vec3, w = 1) => {
    gripOrder(f, c, at, f.heading + (yaw - SOUTH), w);
    s.item = itemHeld(c, at, f.heading + (yaw - SOUTH), f.heading, fill);
  };
  const carried = (f: Frame) => holdItem(f, carryOf(c, f, K));
  const R = ROBOT;
  const path = carryPath(k, fillStand);
  return [
    ...along(postOf(k), shelfStand, NORTH, R.mid, t, () => (s.item = [])),
    {
      dur: R.take,
      frame: (u) => {
        const f = crouch(eyes(standing(shelfStand.x, shelfStand.y, NORTH, t + u)), KIT.lean * (sm(u, 0, R.take * 0.4) - sm(u, R.take * 0.55, R.take)));
        if (u < R.take * 0.45) {
          s.item = [];
          gripOrder(f, c, shelfBase, yaw + Math.PI, sm(u, 0, R.take * 0.45));
        } else holdItem(f, lerp3(shelfBase, carryOf(c, f), sm(u, R.take * 0.5, R.take)));
        return f;
      },
    },
    ...along(shelfStand, fillStand, NORTH, R.near, t, (f) => holdItem(f, carryOf(c, f))),
    {
      dur: R.set,
      frame: (u) => {
        const f = crouch(eyes(standing(fillStand.x, fillStand.y, NORTH, t + u)), KIT.lean * sm(u, 0, R.set * 0.6));
        holdItem(f, lerp3(carryOf(c, standing(fillStand.x, fillStand.y, NORTH, 0)), base, sm(u, 0, R.set * 0.8)), 1 - sm(u, R.set * 0.8, R.set));
        return f;
      },
    },
    {
      dur: R.operate[st],
      frame: (u) =>
        operate(
          K,
          c,
          st,
          fillStand,
          base,
          u,
          t,
          (f, level) => {
            fill = level;
            s.item = itemHeld(c, base, NORTH + (yaw - SOUTH), f.heading, fill);
          },
          s.tools,
        ),
    },
    {
      dur: R.pick,
      frame: (u) => {
        fill = 1;
        s.tools.length = 0;
        const f = crouch(eyes(standing(fillStand.x, fillStand.y, NORTH, t + u)), KIT.lean * (1 - sm(u, R.pick * 0.4, R.pick)));
        if (u < R.pick * 0.35) {
          s.item = itemHeld(c, base, NORTH + (yaw - SOUTH), f.heading, 1);
          gripOrder(f, c, base, NORTH + (yaw - SOUTH), sm(u, 0, R.pick * 0.35));
        } else holdItem(f, lerp3(base, carryOf(c, standing(fillStand.x, fillStand.y, NORTH, 0)), sm(u, R.pick * 0.35, R.pick)));
        return f;
      },
    },
    ...carrySteps(path, NORTH, SOUTH, R.carry.drink, t, carried),
    approachStep(k, t, carried),
    {
      dur: R.put,
      frame: (u) => {
        const end = atCounter(k);
        const f = eyes(standing(end.x, end.y, SOUTH, t + u));
        s.item = putOn(f, c, spot, f.heading + yaw, u, carryOf(c, f, K));
        return f;
      },
    },
  ];
}

function mealSteps(k: Kiosk, o: Extract<PlajOrder, { kind: "meal" }>, t: number, s: { item: Held[]; tools: Held[]; doors: Doors; tray: string | null }): Step[] {
  const K = kitchenOf(k);
  const c = asCafe(o) as Extract<Order, { kind: "meal" }>;
  const R = ROBOT;
  const yaw = COUNTER_YAW;
  const id = o.meal.id;
  const shelfBase = vesselShelf(k, o);
  const shelfStand = { x: shelfBase[0], y: k.work };
  const board = boardBase(k);
  const boardStand = { x: board[0], y: k.work };
  const slot = traySlot(k, id);
  const side = trayDoorOf(id);
  const slotStand = doorStand(k, side);
  const east = side === "east";
  // The robot bends to a tray on a low shelf, and reaches level into a high one.
  const stoop = slot[1] < 1.1 ? KIT.lean * 0.6 : slot[1] < 1.2 ? KIT.lean * 0.3 : 0;
  const spot = counterSpot(k);
  // The tray is held across the body, its long side north-south, ears east and west.
  const trayYaw = NORTH;
  // Held over the vessel's far side, so tipping it towards the robot turns the food out onto the vessel.
  const over = add3(board, [0, 0.16, -0.06]);
  const itemYaw = (f: Frame) => f.heading + (yaw - SOUTH);
  const holdEmpty = (f: Frame, at: Vec3, w = 1) => {
    gripOrder(f, c, at, itemYaw(f), w);
    s.item = emptyHeld(o, at, itemYaw(f), f.heading);
  };
  const holdDish = (f: Frame, at: Vec3, w = 1) => {
    gripOrder(f, c, at, itemYaw(f), w);
    s.item = orderHeld(o, at, itemYaw(f), f.heading);
  };
  const onBoardEmpty = (f: Frame) => (s.item = emptyHeld(o, board, NORTH + (yaw - SOUTH), f.heading));
  const holdTray = (f: Frame, at: Vec3, tilt: number, w = 1) => {
    const ears = trayEars(at, trayYaw, tilt);
    f.hands.L = { p: ears.L, w, ...ARM.L };
    f.hands.R = { p: ears.R, w, ...ARM.R };
    s.tools = trayHeld(id, at, trayYaw, f.heading, tilt);
    s.tray = id;
  };
  // Carried in front of the robot at waist height, its long side across.
  const trayCarry = (f: Frame): Vec3 => add3([f.x, 1.02, f.y], dirToWorld(f.heading, [0, 0, TRAY_HOLD]));
  const path = carryPath(k, boardStand);
  return [
    ...along(postOf(k), shelfStand, NORTH, R.mid, t, () => (s.item = [])),
    {
      dur: R.take,
      frame: (u) => {
        const f = crouch(eyes(standing(shelfStand.x, shelfStand.y, NORTH, t + u)), KIT.lean * (sm(u, 0, R.take * 0.4) - sm(u, R.take * 0.55, R.take)));
        if (u < R.take * 0.45) {
          s.item = [];
          gripOrder(f, c, shelfBase, NORTH + (yaw - SOUTH), sm(u, 0, R.take * 0.45));
        } else holdEmpty(f, lerp3(shelfBase, carryOf(c, f), sm(u, R.take * 0.5, R.take)));
        return f;
      },
    },
    ...along(shelfStand, boardStand, NORTH, R.near, t, (f) => holdEmpty(f, carryOf(c, f))),
    {
      dur: R.set,
      frame: (u) => {
        const f = crouch(eyes(standing(boardStand.x, boardStand.y, NORTH, t + u)), KIT.lean * sm(u, 0, R.set * 0.6));
        holdEmpty(f, lerp3(carryOf(c, standing(boardStand.x, boardStand.y, NORTH, 0)), board, sm(u, 0, R.set * 0.8)), 1 - sm(u, R.set * 0.8, R.set));
        return f;
      },
    },
    ...along(boardStand, slotStand, NORTH, east ? R.far : R.near, t, onBoardEmpty),
    slideDoor(k, side, 0, 1, R.open, t, s.doors, onBoardEmpty),
    {
      dur: R.lift,
      frame: (u) => {
        const f = crouch(eyes(standing(slotStand.x, slotStand.y, NORTH, t + u)), stoop * (1 - sm(u, R.lift * 0.5, R.lift)));
        onBoardEmpty(f);
        const reach = sm(u, 0, R.lift * 0.4);
        if (u < R.lift * 0.4) {
          s.tray = null;
          s.tools = [];
          const ears = trayEars(slot, trayYaw, 0);
          f.hands.L = { p: ears.L, w: reach, ...ARM.L };
          f.hands.R = { p: ears.R, w: reach, ...ARM.R };
        } else {
          s.tray = id;
          // Straight out of the slot towards the robot first, then up to the carry.
          const k1 = sm(u, R.lift * 0.4, R.lift * 0.7);
          const out = add3(slot, [0, 0.01, 0.26]);
          const at = k1 < 1 ? lerp3(slot, out, k1) : lerp3(out, trayCarry(standing(slotStand.x, slotStand.y, NORTH, 0)), sm(u, R.lift * 0.7, R.lift));
          holdTray(f, at, 0);
        }
        return f;
      },
    },
    ...trayWay(slotStand, boardStand, east ? R.trayFar : R.tray, t, (f) => {
      onBoardEmpty(f);
      holdTray(f, trayCarry(f), 0);
    }),
    {
      dur: R.plate,
      frame: (u) => {
        const D = R.plate;
        const f = crouch(eyes(standing(boardStand.x, boardStand.y, NORTH, t + u)), KIT.lean);
        const carry = trayCarry(standing(boardStand.x, boardStand.y, NORTH, 0));
        const tilt = 0.95 * sm(u, 1.0, 1.6) * (1 - sm(u, D - 1.5, D - 1.0));
        const at = u < D / 2 ? path3(carry, over, sm(u, 0, 0.9)) : path3(over, carry, sm(u, D - 0.9, D));
        holdTray(f, at, tilt);
        const served = sm(u, 1.3, 2.1);
        const y = NORTH + (yaw - SOUTH);
        s.item = [...(served < 1 ? emptyHeld(o, board, y, f.heading) : []), ...orderHeld(o, board, y, f.heading, 1, served, false).filter((h) => h.opacity > 0.001)];
        // One portion out of a tray that holds many: the tray stays full.
        f.look = { p: board, w: 0.6 };
        return f;
      },
    },
    ...trayWay(boardStand, slotStand, east ? R.trayFar : R.tray, t, (f) => {
      s.item = orderHeld(o, board, NORTH + (yaw - SOUTH), f.heading, 1, 1, false);
      holdTray(f, trayCarry(f), 0);
    }),
    {
      dur: R.stow,
      frame: (u) => {
        const f = crouch(eyes(standing(slotStand.x, slotStand.y, NORTH, t + u)), stoop * sm(u, 0, R.stow * 0.5));
        s.item = orderHeld(o, board, NORTH + (yaw - SOUTH), f.heading, 1, 1, false);
        const out = add3(slot, [0, 0.01, 0.26]);
        const k1 = sm(u, 0, R.stow * 0.3);
        const at = k1 < 1 ? lerp3(trayCarry(standing(slotStand.x, slotStand.y, NORTH, 0)), out, k1) : lerp3(out, slot, sm(u, R.stow * 0.3, R.stow * 0.6));
        const w = 1 - sm(u, R.stow * 0.6, R.stow);
        if (u < R.stow * 0.6) {
          holdTray(f, at, 0, 1);
          s.tray = id;
        } else {
          // Back in its slot: the cabinet's layer draws it there again, and the hands let go of its ears.
          const ears = trayEars(slot, trayYaw, 0);
          f.hands.L = { p: ears.L, w, ...ARM.L };
          f.hands.R = { p: ears.R, w, ...ARM.R };
          s.tools = [];
          s.tray = null;
        }
        return f;
      },
    },
    slideDoor(k, side, 1, 0, R.close, t, s.doors, (f) => (s.item = orderHeld(o, board, NORTH + (yaw - SOUTH), f.heading, 1, 1, false))),
    ...along(slotStand, boardStand, NORTH, east ? R.far : R.near, t, (f) => {
      s.item = orderHeld(o, board, NORTH + (yaw - SOUTH), f.heading, 1, 1, false);
      s.tools = [];
      s.tray = null;
    }),
    ...(hasTool(o) ? toolSteps(k, o, boardStand, board, NORTH + (yaw - SOUTH), t, s) : []),
    {
      dur: R.pick,
      frame: (u) => {
        const f = crouch(eyes(standing(boardStand.x, boardStand.y, NORTH, t + u)), KIT.lean * (1 - sm(u, R.pick * 0.6, R.pick)));
        if (u < R.pick * 0.35) {
          s.item = orderHeld(o, board, NORTH + (yaw - SOUTH), f.heading);
          gripOrder(f, c, board, NORTH + (yaw - SOUTH), sm(u, 0, R.pick * 0.35));
        } else holdDish(f, lerp3(board, carryOf(c, standing(boardStand.x, boardStand.y, NORTH, 0)), sm(u, R.pick * 0.35, R.pick)));
        return f;
      },
    },
    ...carrySteps(path, NORTH, SOUTH, R.carry.meal, t, (f) => holdDish(f, carryOf(c, f, K))),
    approachStep(k, t, (f) => holdDish(f, carryOf(c, f, K))),
    {
      dur: R.put,
      frame: (u) => {
        const end = atCounter(k);
        const f = eyes(standing(end.x, end.y, SOUTH, t + u));
        s.item = putOn(f, c, spot, f.heading + yaw, u, carryOf(c, f, K));
        return f;
      },
    },
  ];
}

// The ice cream: a bowl off the shelf onto the board, the well's lid slid back, the scoop out of its cup, a scoop dug
// from the middle tub and turned out into the bowl (the dish fades in over the empty bowl as the scoop presses it
// out), the scoop back in its cup, the lid forward again, and the bowl carried to the counter.
function iceSteps(k: Kiosk, o: Extract<PlajOrder, { kind: "ice" }>, t: number, s: State): Step[] {
  const K = kitchenOf(k);
  const c = asCafe(o) as Extract<Order, { kind: "meal" }>;
  const R = ROBOT;
  const yaw = COUNTER_YAW;
  const shelfBase = vesselShelf(k, o);
  const shelfStand = { x: shelfBase[0], y: k.work };
  // The bowl stands in front of the well, the robot between the well and the cutlery pot.
  const board = iceServe(k);
  const iceStand = { x: k.ice.x + ICE.stand, y: k.work };
  const boardStand = iceStand;
  const spot = counterSpot(k);
  const tub = tubAt(k);
  const cup = scoopRest(k);
  const into = add3(board, [0, 0.11, 0]);
  void boardBase;
  const itemYaw = (f: Frame) => f.heading + (yaw - SOUTH);
  const onBoard = NORTH + (yaw - SOUTH);
  const holdEmpty = (f: Frame, at: Vec3, w = 1) => {
    gripOrder(f, c, at, itemYaw(f), w);
    s.item = emptyHeld(o, at, itemYaw(f), f.heading);
  };
  const holdDish = (f: Frame, at: Vec3, w = 1) => {
    gripOrder(f, c, at, itemYaw(f), w);
    s.item = orderHeld(o, at, itemYaw(f), f.heading);
  };
  const rHand = (f: Frame, p: Vec3, w = 1) => (f.hands.R = { p, w, ...ARM.R });
  const scoopIn = (f: Frame, bowl: Vec3, pitch: number, full: boolean) => {
    const h = scoopHold(f, bowl, pitch);
    rHand(f, h.grip);
    s.scoop = true;
    s.tools = [{ kind: full ? "ice_cream_scoop_full" : "ice_cream_scoop", hand: null, opacity: 1, at: h.at, rot: bodyRot(h, f.heading) }];
  };
  const emptyOnBoard = (f: Frame) => (s.item = emptyHeld(o, board, onBoard, f.heading));
  const at = (p: { x: number; y: number }, u: number, lean = 0) => crouch(eyes(standing(p.x, p.y, NORTH, t + u)), lean);
  const path = carryPath(k, boardStand);
  return [
    ...along(postOf(k), shelfStand, NORTH, R.mid, t, () => (s.item = [])),
    {
      dur: R.take,
      frame: (u) => {
        const f = at(shelfStand, u, KIT.lean * (sm(u, 0, R.take * 0.4) - sm(u, R.take * 0.55, R.take)));
        if (u < R.take * 0.45) {
          s.item = [];
          gripOrder(f, c, shelfBase, onBoard, sm(u, 0, R.take * 0.45));
        } else holdEmpty(f, lerp3(shelfBase, carryOf(c, f), sm(u, R.take * 0.5, R.take)));
        return f;
      },
    },
    ...along(shelfStand, boardStand, NORTH, R.near, t, (f) => holdEmpty(f, carryOf(c, f))),
    {
      dur: R.set,
      frame: (u) => {
        const f = at(boardStand, u, KIT.lean * sm(u, 0, R.set * 0.6));
        holdEmpty(f, lerp3(carryOf(c, standing(boardStand.x, boardStand.y, NORTH, 0)), board, sm(u, 0, R.set * 0.8)), 1 - sm(u, R.set * 0.8, R.set));
        return f;
      },
    },
    {
      dur: R.lid,
      frame: (u) => {
        const f = at(iceStand, u, REACH_DOWN * sm(u, 0, 0.4));
        emptyOnBoard(f);
        const open = sm(u, 0.35, R.lid - 0.35);
        s.lid = open;
        rHand(f, lidFront(k, open), sm(u, 0, 0.35) * (1 - sm(u, R.lid - 0.3, R.lid - 0.15)));
        return f;
      },
    },
    {
      dur: R.scoop.take,
      frame: (u) => {
        const f = at(iceStand, u, REACH_DOWN);
        emptyOnBoard(f);
        s.lid = 1;
        const h = scoopHold(f, cup, ICE.pitch);
        if (u < R.scoop.take * 0.5) {
          rHand(f, h.grip, sm(u, 0, R.scoop.take * 0.5));
          s.scoop = false;
        } else scoopIn(f, lerp3(cup, add3(cup, [0, 0.05, 0]), sm(u, R.scoop.take * 0.5, R.scoop.take)), ICE.pitch, false);
        return f;
      },
    },
    {
      dur: R.scoop.dig,
      frame: (u) => {
        const D = R.scoop.dig;
        const f = at(iceStand, u, REACH_DOWN);
        emptyOnBoard(f);
        s.lid = 1;
        const from = add3(cup, [0, 0.05, 0]);
        const q = u / D;
        const dig = Math.sin(Math.PI * Math.min(1, Math.max(0, (q - 0.25) / 0.6)));
        const bowl: Vec3 = q < 0.25 ? lerp3(from, tub, sm(q, 0, 0.25)) : [tub[0], tub[1] - ICE.dip * dig, tub[2] - 0.05 * sm(q, 0.25, 0.85)];
        scoopIn(f, bowl, ICE.pitch + 0.5 * dig, q > 0.7);
        f.look = { p: tub, w: 0.5 };
        return f;
      },
    },
    {
      dur: R.scoop.serve,
      frame: (u) => {
        const D = R.scoop.serve;
        const f = at(iceStand, u, REACH_DOWN);
        s.lid = 1;
        const from: Vec3 = [tub[0], tub[1], tub[2] - 0.05];
        const bowl = path3(from, into, sm(u, 0, D * 0.55));
        const press = sm(u, D * 0.55, D * 0.85);
        scoopIn(f, bowl, ICE.pitch + (ICE.press - ICE.pitch) * press, press < 0.5);
        const served = sm(u, D * 0.6, D * 0.85);
        s.item = [...(served < 1 ? emptyHeld(o, board, onBoard, f.heading) : []), ...orderHeld(o, board, onBoard, f.heading, 1, served, false).filter((h) => h.opacity > 0.001)];
        f.look = { p: board, w: 0.5 };
        return f;
      },
    },
    {
      dur: R.scoop.back,
      frame: (u) => {
        const D = R.scoop.back;
        const f = at(iceStand, u, REACH_DOWN);
        s.lid = 1;
        s.item = orderHeld(o, board, onBoard, f.heading, 1, 1, false);
        const k1 = sm(u, 0, D * 0.6);
        if (u < D * 0.6) scoopIn(f, lerp3(into, add3(cup, [0, 0.05, 0]), k1), ICE.press + (ICE.pitch - ICE.press) * k1, false);
        else {
          // Back in its cup, the hand lets go.
          const h = scoopHold(f, lerp3(add3(cup, [0, 0.05, 0]), cup, sm(u, D * 0.6, D * 0.8)), ICE.pitch);
          rHand(f, h.grip, 1 - sm(u, D * 0.8, D));
          s.scoop = true;
          s.tools = [{ kind: "ice_cream_scoop", hand: null, opacity: 1, at: h.at, rot: bodyRot(h, f.heading) }];
        }
        return f;
      },
    },
    {
      dur: R.lid,
      frame: (u) => {
        const f = at(iceStand, u, REACH_DOWN * (1 - sm(u, R.lid - 0.15, R.lid)));
        s.item = orderHeld(o, board, onBoard, f.heading, 1, 1, false);
        s.scoop = false;
        s.tools = [];
        const open = 1 - sm(u, 0.35, R.lid - 0.35);
        s.lid = open;
        rHand(f, lidFront(k, open), sm(u, 0, 0.35) * (1 - sm(u, R.lid - 0.3, R.lid - 0.15)));
        return f;
      },
    },
    ...toolSteps(k, o, boardStand, board, onBoard, t, s),
    {
      dur: R.pick,
      frame: (u) => {
        const f = at(boardStand, u, KIT.lean * (1 - sm(u, R.pick * 0.6, R.pick)));
        if (u < R.pick * 0.35) {
          s.item = orderHeld(o, board, onBoard, f.heading);
          gripOrder(f, c, board, onBoard, sm(u, 0, R.pick * 0.35));
        } else holdDish(f, lerp3(board, carryOf(c, standing(boardStand.x, boardStand.y, NORTH, 0)), sm(u, R.pick * 0.35, R.pick)));
        return f;
      },
    },
    ...carrySteps(path, NORTH, SOUTH, R.carry.meal, t, (f) => holdDish(f, carryOf(c, f, K))),
    approachStep(k, t, (f) => holdDish(f, carryOf(c, f, K))),
    {
      dur: R.put,
      frame: (u) => {
        const end = atCounter(k);
        const f = eyes(standing(end.x, end.y, SOUTH, t + u));
        s.item = putOn(f, c, spot, f.heading + yaw, u, carryOf(c, f, K));
        return f;
      },
    },
  ];
}

// Laying the utensil in the dish on the board: a side-step to the cutlery pot, the left hand draws the utensil up
// out of it (it is the order's from the moment the hand closes on it), a side-step back to the board carrying it,
// and it goes down into its resting place in the dish. The dish stands on the board throughout.
export const TOOL = { take: 0.9, lay: 1.2 };

// How far the robot bends to reach the far side of a dish or the well's lid on the top (the café's KIT.lean bends to
// what stands at the top's front).
export const REACH_DOWN = 0.85;

// The lean over the counter as a pack is set down on it or the empties are taken off it.
export const OVER = 0.35;

function potStand(k: Kiosk): Point {
  return { x: k.cutlery + 0.15, y: k.work };
}

function toolSteps(k: Kiosk, o: Extract<PlajOrder, { kind: "meal" | "ice" }>, stand: Point, board: Vec3, yaw: number, t: number, s: { item: Held[] }): Step[] {
  const at = potStand(k);
  const side = (ROBOT.tool - TOOL.take - TOOL.lay) / 2;
  const dish = (f: Frame) => (s.item = orderHeld(o, board, yaw, f.heading, 1, 1, false));
  const withTool = (f: Frame, h: Hold) => {
    f.hands.L = { p: h.grip, w: 1, ...ARM.L };
    s.item = [...orderHeld(o, board, yaw, f.heading, 1, 1, false), { kind: mealKind(o.meal, "tool"), hand: null, opacity: 1, at: h.at, rot: bodyRot(h, f.heading) }];
  };
  // Held up in front of the body once drawn out of the pot, the way it is carried along to the dish.
  const raised = (f: Frame) => inHand(toolGripOf(o.meal), add3([f.x, 0, f.y], dirToWorld(f.heading, [0.1, 1.15, 0.3])), f.heading, [-Math.PI / 2 + 0.25, 0, 0]);
  return [
    ...along(stand, at, NORTH, side, t, dish),
    {
      dur: TOOL.take,
      frame: (u) => {
        const f = crouch(eyes(standing(at.x, at.y, NORTH, t + u)), KIT.lean * 0.7);
        dish(f);
        if (u < TOOL.take * 0.45) {
          f.hands.L = { p: inPot(k, o.meal, f.heading, 0).grip, w: sm(u, 0, TOOL.take * 0.45), ...ARM.L };
          return f;
        }
        const q = sm(u, TOOL.take * 0.45, TOOL.take);
        withTool(f, q < 0.5 ? inPot(k, o.meal, f.heading, q * 2) : mixHold(inPot(k, o.meal, f.heading, 1), raised(standing(at.x, at.y, NORTH, 0)), q * 2 - 1));
        return f;
      },
    },
    ...along(at, stand, NORTH, side, t, (f) => withTool(f, raised(f))),
    {
      dur: TOOL.lay,
      frame: (u) => {
        const f = crouch(eyes(standing(stand.x, stand.y, NORTH, t + u)), REACH_DOWN * sm(u, 0, TOOL.lay * 0.5) * (1 - sm(u, TOOL.lay * 0.8, TOOL.lay)));
        const h = mixHold(raised(f), toolRest(o.meal, yaw, board), sm(u, 0, TOOL.lay * 0.7));
        withTool(f, h);
        f.hands.L = { ...f.hands.L!, w: 1 - sm(u, TOOL.lay * 0.75, TOOL.lay) };
        f.look = { p: board, w: 0.5 };
        return f;
      },
    },
  ];
}

// Setting a snack down on the counter: over it, down onto it, the hand up and back before it lets go.
function putSnack(f: Frame, o: Extract<PlajOrder, { kind: "snack" }>, spot: Vec3, yaw: number, u: number, carry: Vec3): Held[] {
  const sn = o.snack;
  const D = ROBOT.put;
  const over = add3(spot, [0, KIT.over, 0]);
  const k = sm(u, 0, D * 0.55);
  const base = k < 0.5 ? lerp3(carry, over, k * 2) : lerp3(over, spot, k * 2 - 1);
  const back = sm(u, D * 0.55, D * 0.92);
  const w = 1 - sm(u, D * 0.9, D);
  const grip = snackGrip(sn, base, yaw);
  const up = add3(grip, [0, 0.1, 0]);
  const clear = add3([f.x, 0, f.y], dirToWorld(f.heading, [-0.12, KIT.carry.high, 0.16]));
  const p = back <= 0 ? grip : back < 0.4 ? lerp3(grip, up, back / 0.4) : lerp3(up, clear, (back - 0.4) / 0.6);
  f.hands.R = { p, w, ...ARM.R };
  return orderHeld(o, base, yaw, f.heading);
}

function snackSteps(k: Kiosk, o: Extract<PlajOrder, { kind: "snack" }>, t: number, s: { item: Held[]; tools: Held[]; doors: Doors }): Step[] {
  const R = ROBOT;
  const K = kitchenOf(k);
  const sn = o.snack;
  const yaw = COUNTER_YAW;
  const slot = snackSlot(k);
  const takeStand = doorStand(k, "east");
  const spot = counterSpot(k);
  // Carried in the right hand at waist height, standing upright, rising over the counter on the way to it: the left
  // hand is the one that slides the east door shut.
  const carry = (f: Pick<Frame, "x" | "y" | "heading">): Vec3 => {
    const c = carryOf({ kind: "drink", drink: { vessel: "tumbler" } } as never, f, K);
    return add3(c, dirToWorld(f.heading, [-0.1, 0.06, -0.06]));
  };
  const holdAt = (f: Frame, base: Vec3, w = 1) => {
    const y = f.heading + (yaw - SOUTH);
    f.hands.R = { p: snackGrip(sn, base, y), w, ...ARM.R };
    s.item = orderHeld(o, base, y, f.heading);
  };
  const path = carryPath(k, takeStand);
  return [
    ...along(postOf(k), takeStand, NORTH, R.far, t, () => (s.item = [])),
    slideDoor(k, "east", 0, 1, R.open, t, s.doors, () => (s.item = [])),
    {
      dur: R.grab,
      frame: (u) => {
        const f = crouch(eyes(standing(takeStand.x, takeStand.y, NORTH, t + u)), KIT.lean * 0.5 * (1 - sm(u, R.grab * 0.5, R.grab)));
        const reach = sm(u, 0, R.grab * 0.4);
        if (u < R.grab * 0.4) {
          // The hand goes into the cabinet; the pack is the order's from the moment the hand closes on it.
          s.item = [];
          f.hands.R = { p: snackGrip(sn, slot, f.heading + (yaw - SOUTH)), w: reach, ...ARM.R };
        } else holdAt(f, lerp3(slot, carry(standing(takeStand.x, takeStand.y, NORTH, 0)), sm(u, R.grab * 0.45, R.grab)));
        return f;
      },
    },
    slideDoor(k, "east", 1, 0, R.close, t, s.doors, (f) => holdAt(f, carry(f))),
    ...carrySteps(path, NORTH, SOUTH, R.carry.snack, t, (f) => holdAt(f, carry(f))),
    approachStep(k, t, (f) => holdAt(f, carry(f))),
    {
      dur: R.put,
      frame: (u) => {
        const end = atCounter(k);
        const f = crouch(eyes(standing(end.x, end.y, SOUTH, t + u)), OVER * Math.sin(Math.PI * Math.min(1, u / R.put)));
        s.item = putSnack(f, o, spot, f.heading + yaw, u, carry(f));
        return f;
      },
    },
  ];
}

// The robot's frame `s` seconds into an order's preparation (0 when the engram has ordered).
type State = { item: Held[]; tools: Held[]; doors: Doors; tray: string | null; scoop: boolean; lid: number };

function stepsOf(k: Kiosk, o: PlajOrder, t: number, st: State): Step[] {
  if (o.kind === "drink") return drinkSteps(k, o, t, st);
  if (o.kind === "meal") return mealSteps(k, o, t, st);
  if (o.kind === "ice") return iceSteps(k, o, t, st);
  return snackSteps(k, o, t, st);
}

function fresh(): State {
  return { item: [], tools: [], doors: { west: 0, east: 0 }, tray: null, scoop: false, lid: 0 };
}

// How far the cabinet's doors and the well's lid are open `s` into an order's preparation: shut until its open step,
// sliding with the robot's hand through it (the same profile slideDoor and the lid's step play), open until its close
// step, sliding shut through that.
export const SLIDE = { door: [0.3, 0.3] as [number, number], lid: [0.35, 0.35] as [number, number] };

export function openness(o: PlajOrder, s: number): { doors: Doors; lid: number } {
  const out = { doors: { west: 0, east: 0 }, lid: 0 };
  if (o.kind === "drink") return out;
  const steps = robotSteps(o);
  const span = (id: string) => {
    let at = 0;
    for (const x of steps) {
      if (x.id === id) return { at, dur: x.dur };
      at += x.dur;
    }
    throw new Error(`no step ${id}`);
  };
  const op = span("open");
  const cl = span("close");
  const [a, b] = o.kind === "ice" ? SLIDE.lid : SLIDE.door;
  const v = s < op.at ? 0 : s < op.at + op.dur ? sm(s - op.at, a, op.dur - b) : s < cl.at ? 1 : s < cl.at + cl.dur ? 1 - sm(s - cl.at, a, cl.dur - b) : 0;
  if (o.kind === "ice") out.lid = v;
  else if (o.kind === "meal") out.doors[trayDoorOf(o.meal.id)] = v;
  else out.doors.east = v;
  return out;
}

export function robotFrame(k: Kiosk, o: PlajOrder, s: number, t: number): RobotAt {
  const st = fresh();
  const { frame, done } = play(stepsOf(k, o, t, st), s);
  const jarOut = st.tools.some((h) => h.kind === "bev.jar");
  const toolsOut = jarOut || st.scoop;
  frame.held = [...(toolsOut ? rest(k, frame.heading, !jarOut, !st.scoop) : []), ...st.tools.filter((h) => toolsOut || (h.kind !== "bev.jar" && !h.kind.startsWith("ice_cream_scoop"))), ...(done ? [] : st.item)];
  return {
    frame,
    held: frame.held,
    onCounter: done ? orderHeld(o, counterSpot(k), COUNTER_YAW, 0) : [],
    ...openness(o, s),
    trayOut: st.tray,
    toolsOut,
    done,
  };
}

// The sum of the order's steps is its preparation (buffet-plan.ts robotSteps): this is the robot's own count of its
// steps' budgets, for the tests to hold the two together.
export function stepsSeconds(k: Kiosk, o: PlajOrder): number {
  return stepDurations(k, o).reduce((a, x) => a + x, 0);
}

export function stepDurations(k: Kiosk, o: PlajOrder): number[] {
  return stepsOf(k, o, 0, fresh()).map((x) => x.dur);
}

// --- clearing the counter ----------------------------------------------------------------------------------------

// What the guest left on the counter: the order as it was left (the glass with what is left in it, the plate with its
// utensil, the opened pack). The house's meals and packs stay whole, as the café's do on the table.
export function emptiesHeld(o: PlajOrder, base: Vec3, yaw: number, heading: number, fill = 1, opacity = 1): Held[] {
  // An opened pack has lost its cover (the house snack's opening takes it off).
  if (o.kind === "snack") return [snackHeld(o.snack, base, yaw, heading, opacity)];
  return orderHeld(o, base, yaw, heading, fill, opacity);
}

// The dish return: a closed steel box on the work top with a slot in its front, `depth` high, `d` deep. The robot
// slides the empties into it through the slot; once inside, past its front wall, they are out of sight.
export const BIN = { slot: [0.1, 0.32] as [number, number], wall: 0.012, inside: 0.17 };

export function binFront(k: Kiosk): number {
  return topZ(k) + KIT.front + k.bin.d / 2;
}

// Where an item stands to go in: on the slot's sill, just out in front of the box; and where it goes to inside.
export function binMouth(k: Kiosk): Vec3 {
  return [k.bin.x, KIT.top + BIN.slot[0] + KIT.clear, binFront(k) + 0.14];
}

export function binInside(k: Kiosk): Vec3 {
  return [k.bin.x, KIT.top + BIN.slot[0] + KIT.clear, binFront(k) - BIN.inside - 0.06];
}

// From the post round to the counter, take the empties, back to the bin and down into it, home. `s` from the moment
// the guest let go of them.
export type Place = "set" | "back";

export function placeSpot(k: Kiosk, place: Place): Vec3 {
  return place === "back" ? returnSpot(k) : counterSpot(k);
}

export function clearFrame(k: Kiosk, o: PlajOrder, fill: number, place: Place, s: number, t: number, empty = true): { frame: Frame; held: Held[]; onCounter: Held[]; done: boolean } {
  // The empties, or an order taken back untouched (a pack still shut, a full glass).
  const what = (base: Vec3, yaw: number, heading: number) => (empty ? emptiesHeld(o, base, yaw, heading, fill) : orderHeld(o, base, yaw, heading, fill));
  const R = ROBOT.clear;
  const K = kitchenOf(k);
  const spot = placeSpot(k, place);
  const x = spot[0];
  const mouth = binMouth(k);
  const inside = binInside(k);
  const binStand = { x: mouth[0], y: k.work };
  let item: Held[] = [];
  let left: Held[] = what(spot, COUNTER_YAW, 0);
  const asOrder: Order = dished(o) ? { kind: "meal", meal: o.meal } : { kind: "drink", drink: o.kind === "drink" ? o.drink : ({ vessel: "tumbler" } as never) };
  const grip = (f: Frame, at: Vec3, w = 1) => {
    const y = f.heading + (COUNTER_YAW - SOUTH);
    if (o.kind === "snack") f.hands.R = { p: snackGrip(o.snack, at, y), w, ...ARM.R };
    else gripOrder(f, asOrder, at, y, w);
  };
  const hold = (f: Frame, at: Vec3, w = 1) => {
    grip(f, at, w);
    item = what(at, f.heading + (COUNTER_YAW - SOUTH), f.heading);
  };
  const carry = (f: Pick<Frame, "x" | "y" | "heading">) => carryOf(asOrder, f, K);
  const out = [postOf(k), { x: spot[0], y: k.walk }];
  const back = [{ x: spot[0], y: k.walk }, binStand];
  const steps: Step[] = [
    ...moveSteps(out, NORTH, SOUTH, R.out, t, () => {}),
    approachStep(k, t, () => {}, false, x),
    {
      dur: R.take,
      frame: (u) => {
        const end = atCounter(k, x);
        const f = crouch(eyes(standing(end.x, end.y, SOUTH, t + u)), OVER * Math.sin(Math.PI * Math.min(1, u / R.take)));
        if (u < R.take * 0.4) grip(f, spot, sm(u, 0, R.take * 0.4));
        else {
          left = [];
          hold(f, lerp3(spot, carry(f), sm(u, R.take * 0.45, R.take)));
        }
        return f;
      },
    },
    approachStep(k, t, (f) => hold(f, carry(f)), true, x),
    ...carrySteps(back, SOUTH, NORTH, R.back, t, (f) => hold(f, carry(f))),
    {
      dur: R.drop,
      frame: (u) => {
        const f = crouch(eyes(standing(binStand.x, binStand.y, NORTH, t + u)), KIT.lean * sm(u, 0, R.drop * 0.5));
        const from = carry(standing(binStand.x, binStand.y, NORTH, 0));
        // Down to the slot's sill in front of the box, then slid in through the slot.
        const k1 = sm(u, 0, R.drop * 0.35);
        const k2 = sm(u, R.drop * 0.35, R.drop * 0.7);
        const at = k2 <= 0 ? lerp3(from, mouth, k1) : lerp3(mouth, inside, k2);
        const w = 1 - sm(u, R.drop * 0.7, R.drop);
        grip(f, at, w);
        // Past the box's front wall the empties are inside it: no longer drawn.
        item = at[2] < binFront(k) - BIN.inside ? [] : what(at, f.heading + (COUNTER_YAW - SOUTH), f.heading);
        return f;
      },
    },
    ...along(binStand, postOf(k), NORTH, R.home, t, () => (item = [])),
  ];
  const { frame, done } = play(steps, s);
  frame.held = done ? [] : item;
  return { frame, held: frame.held, onCounter: done ? [] : left, done };
}

export { clearSeconds };

// The robot's sounds for an order, in seconds since it started making it: from the house sound set, as the café's
// kitchen plays them (kafe/kitchen.ts kitchenMoments). The cold cabinet's doors open and shut with the house fridge's
// sounds, the tray is set back on its shelf (cup-set), the ice cream is dug with the house scoop sound, a snack's
// pack rustles (wrapper). Silent by design: the food sliding out of the tray (as the café's pan turning out), the
// utensil laid in the dish (a few grams on food), the well's lid gliding back (a glass lid on felt runners).
export type RobotMoment = { at: number; sound: string; gain: number };

export function robotMoments(o: PlajOrder): RobotMoment[] {
  const steps = robotSteps(o);
  const at = (id: string, k = 0) => {
    let t = 0;
    for (const s of steps) {
      if (s.id === id) return t + s.dur * k;
      t += s.dur;
    }
    throw new Error(`no step ${id}`);
  };
  if (o.kind === "drink") {
    const st = drinkStation(o.drink);
    const run: RobotMoment[] =
      st === "fountain"
        ? [
            { at: at("operate", 0) + 0.3, sound: "tap-pull", gain: 0.24 },
            { at: at("operate", 0) + 0.7, sound: o.drink.prep === "can" || o.drink.prep === "bottle" || o.drink.prep === "tin" ? "pour-fizzy" : "pour-glass", gain: 0.28 },
          ]
        : [
            { at: at("operate", 0) + 0.1, sound: "blender", gain: 0.28 },
            { at: at("operate", 0) + 3.3, sound: "pour-glass", gain: 0.26 },
          ];
    return [{ at: at("take", 0.5), sound: "glass-set", gain: 0.14 }, { at: at("set", 0.8), sound: "glass-set", gain: 0.18 }, ...run, { at: at("put", 0.7), sound: "glass-set", gain: 0.2 }];
  }
  if (o.kind === "ice")
    return [
      { at: at("take", 0.5), sound: "cup-set", gain: 0.14 },
      { at: at("set", 0.8), sound: "cup-set", gain: 0.18 },
      { at: at("dig", 0.3), sound: "scoop", gain: 0.22 },
      { at: at("scoopBack", 0.7), sound: "dish-clink", gain: 0.12 },
      { at: at("put", 0.7), sound: "cup-set", gain: 0.2 },
    ];
  if (o.kind === "meal")
    return [
      { at: at("take", 0.5), sound: "cup-set", gain: 0.14 },
      { at: at("set", 0.8), sound: "cup-set", gain: 0.18 },
      { at: at("open", 0.35), sound: "fridge-open", gain: 0.16 },
      { at: at("stow", 0.55), sound: "cup-set", gain: 0.16 },
      { at: at("close", 0.7), sound: "fridge-close", gain: 0.16 },
      { at: at("put", 0.7), sound: "cup-set", gain: 0.2 },
    ];
  return [
    { at: at("open", 0.35), sound: "fridge-open", gain: 0.16 },
    { at: at("grab", 0.45), sound: "wrapper", gain: 0.14 },
    { at: at("close", 0.7), sound: "fridge-close", gain: 0.16 },
    { at: at("put", 0.7), sound: "wrapper", gain: 0.14 },
  ];
}

export const BUFFET_SOUNDS = ["glass-set", "cup-set", "tap-pull", "pour-fizzy", "pour-glass", "blender", "fridge-open", "fridge-close", "wrapper", "scoop", "dish-clink"];

export function clearMoments(o: PlajOrder): RobotMoment[] {
  const R = ROBOT.clear;
  const set = o.kind === "drink" ? "glass-set" : dished(o) ? "cup-set" : "wrapper";
  return [
    { at: R.out + R.take * 0.45, sound: set, gain: 0.16 },
    { at: R.out + R.take + R.back + R.drop * 0.6, sound: set, gain: 0.18 },
  ];
}

export function holdOf(h: Hold, heading: number): Vec3 {
  return bodyRot(h, heading);
}

export { inHand };
