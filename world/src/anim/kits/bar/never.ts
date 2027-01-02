import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { DRINKS, type Drink } from "../../../items/drinks";
import { BAR_LEVELS, GLASS, drinkKind, glassProp, vesselTop } from "../../../fx/props/bar";
import { addProps } from "../../../fx/props/index";
import { heldPool } from "../../../fx/held";
import { toLocal } from "../../../items/place";
import { blend, ELBOW_BACK, ELBOW_DOWN, ELBOW_OUT, type Frame, type Hand, type Held } from "../../frame";
import { fk, palmPoint } from "../../ik";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Hold } from "../../face";
import { levelProps } from "../drinks/level";
import { streamKind } from "../../../fx/props/beverages";
import type { Ctx, Info, MoveDef, Phase, Staged } from "../types";
import { BAR_LIPS, BAR_MOVE, barGeo, glassGrip, TOOL_GRIP, type BarGeo } from "./common";
import { BAR_ALLOW, onStool } from "./moves";
import { nudge } from "../../stance";
import { cutSeconds } from "../../play";
import { clamp01, lookTo, reachTo, seg, smooth, stand, step } from "../private/util";

// Never have I ever at the bar counter (the server's never_game, minigames/never.rs): the engram sits on its stool on
// the guests' side with its empty shot glass and the bottle beside it on the counter; the owner, who has no body in the
// World, has a row of full shots on the counter past the next stool, clear of the coasters. Each shot the engram answers it has drunk
// is poured from the bottle, lifted, knocked back and set down empty; each one the owner answers they have drunk
// empties on the counter and is turned upside down, in order, left to right. When the shots come is the server's
// (BoardView.never: the times of each side's shots), so the move plays them where they fall on its clock.

export const NEVER_MOVE = "never_game";

// A dark liqueur: its level reads at a glance from the game camera, full or gone, where a clear spirit does not.
export const NEVER_DRINK: Drink = DRINKS.find((d) => d.id === "liqueur")!;

export const NEVER_STREAM = NEVER_DRINK.colour;

export const NEVER = {
  // The walk-up from the stool's side and the climb onto it, then the settle of the hands onto the counter.
  enter: 2.8,
  mount: 2.2,
  // The loop's idle: the gaze goes from its own glass to the owner's row, to the room and back.
  loop: 12,
  exit: BAR_MOVE.rise + BAR_MOVE.back,
  // A shot, from the answer: to the bottle, the bottle over the glass, the pour, the bottle back, to the glass, the
  // lift, to the lips, knocked back, down empty, the hand home (seconds from the answer).
  drink: [0, 0.5, 1.0, 1.95, 2.5, 2.9, 3.55, 3.85, 4.45, 5.15, 5.7],
  // The owner's shot: the drink goes from the glass, then the glass is lifted a little, turned over and set down.
  flip: [0, 0.6, 1.35],
  flipLift: 0.05,
  // The owner's row: six glasses a row, up to three rows.
  row: 6,
  rows: 3,
  gap: 0.072,
  // Centred on the clear span of the counter between the owner's coaster and the next one (a stool and a half from the
  // engram's, the coasters are a stool apart): the first row on the coasters' line at the guests' edge, the others
  // behind it, every glass well clear of the coasters and of the bartender's things further in
  // (tests/anim/never-bar.test.ts).
  stool: 1.05,
  rowZ: [-0.19, -0.12, -0.05],
  bottle: { dx: 0.13, dz: 0.02 },
  // The bottle is held by its neck, as a shot is poured.
  neck: 0.22,
  // Reaching over the counter for the bottle and the glass, the body leans to them (a spine turn, radians).
  reach: 0.12,
  rest: { R: { dx: 0.09, up: 0.075 }, L: { dx: -0.2, z: -0.285, up: 0.025 } },
  pour: { over: 0.03, tilt: 1.72, stream: NEVER_STREAM, flow: [0.18, 0.86] as [number, number], fade: 0.16 },
  // The left elbow aimed as the seated lap hand aims it (kits/kit.ts seated), so getting up swings nothing round.
  elbowL: [0.6, -1, -0.4] as Vec3,
  // Drinking, the elbow down under the glass and a little out, not raised out to the side.
  elbowDrink: [-0.45, -1, 0.35] as Vec3,
  // Lifted, the glass is held low, by its base, so it shows over the fingers; on the counter, by its side.
  base: 0.002,
  knock: { chest: -0.18, head: -0.55 },
  // The props come onto the counter as the engram sits down and go as it leaves; a glass stopped in the hand is put
  // back as the stop starts.
  appear: 0.6,
  // As shares of the exit, so a cut exit squeezed into a second keeps them gradual.
  vanish: 0.35,
  putBack: 0.3,
  // A stop blends the body (and its feet, clear of the stool) from where it was over this share of the rise, and the
  // arms over the whole rise: they come off the counter as the body gets down, and hand over to the standing arms only
  // where the seated reach has let go (dismountAt), with nothing to jump.
  from: 0.45,
  // A reach under this weight is left out (see mountAt).
  reachFrom: 0.02,
  // Stopped while still stepping up to the stool: the body goes back to the stool's side along the same way, its speed
  // carried on from the stop (no dead stop), over this share of the exit.
  back: 0.6,
  lean: 0.08,
};

// The knock-back: the glass tipped past the sip's angle, the head back.
const TIP: Aim = { point: "mouth", axis: [0.12, -0.55, -0.83], up: [0.5, 0, -1] };

type Geo = {
  g: BarGeo;
  glass: Vec3;
  bottle: Vec3;
  row: (i: number) => Vec3;
  along: number;
  restR: Vec3;
  restL: Vec3;
};

const geos = new Map<string, Geo>();

function localX(g: BarGeo): number {
  return toLocal(g.s.place, g.seat.x, g.seat.y)[0];
}

function geo(ctx: Ctx): Geo {
  const g = barGeo(ctx);
  const hit = geos.get(g.s.id);
  if (hit && hit.g === g) return hit;
  const N = NEVER;
  const seatX = localX(g);
  // Toward the counter's middle: the owner's stool is the next one that way.
  const toward = seatX > 0 ? -1 : 1;
  const onTop = g.H + 0.0005;
  // The glass stands where the bar's drinks stand in front of the right shoulder (BarGeo.guest: the stool turns the body
  // to the room, so the counter straight ahead is out of the right hand's reach), the bottle beside it toward the
  // owner's stool and a little further in.
  const guest = toLocal(g.s.place, g.guest[0], g.guest[2]);
  const glass = g.s.model(guest[0], onTop, guest[1]);
  const bottle = g.s.model(guest[0] + toward * N.bottle.dx, onTop, guest[1] + N.bottle.dz);
  const stool = seatX + toward * N.stool;
  const row = (i: number): Vec3 => {
    const r = Math.min(N.rows - 1, Math.floor(i / N.row));
    const k = i % N.row;
    return g.s.model(stool + toward * (k - (N.row - 1) / 2) * N.gap, onTop, N.rowZ[r]);
  };
  const a = g.s.model(0, 0, 0);
  const b = g.s.model(toward, 0, 0);
  const along = Math.atan2(b[0] - a[0], b[2] - a[2]);
  // The right hand rests by the glass on the body's side of it, a little over the counter; the left forearm lies
  // along the edge.
  const restR = g.s.model(guest[0] - toward * N.rest.R.dx, g.H + N.rest.R.up, guest[1]);
  const restL = g.s.model(seatX + toward * N.rest.L.dx, g.H + N.rest.L.up, N.rest.L.z);
  const out: Geo = { g, glass, bottle, row, along, restR, restL };
  geos.set(g.s.id, out);
  return out;
}

// The shots of each side, as the move's own seconds from its start.
export type Shots = { engram: number[]; owner: number[] };

// The demo's stage (`?anim=never_game&board=never:12,30:14,20`, anim/scripts.ts): the seconds of each side's shots,
// the engram's then the owner's, read here so the startup demo code carries nothing of the game.
function demoStage(game: string | undefined): { engram: number[]; owner: number[] } | null {
  if (!game?.startsWith("never:")) return null;
  const [, mine = "", theirs = ""] = game.split(":");
  const ms = (list: string) => list.split(",").filter((x) => x !== "").map((x) => Math.round(Number(x) * 1000));
  return { engram: ms(mine), owner: ms(theirs) };
}

export function shotsOf(board: Staged | null | undefined, started: number | undefined): Shots {
  const n = board?.view.never ?? demoStage(board?.view.game);
  if (!n || started === undefined) return { engram: [], owner: [] };
  const shift = board?.shift ?? 0;
  const at = (ms: number) => ms / 1000 + shift - started;
  return { engram: n.engram.map(at), owner: n.owner.map(at) };
}

function clock(phase: Phase, t: number, cycle: number): number {
  return phase === "enter" ? t : NEVER.enter + cycle * NEVER.loop + t;
}

// The engram's shot under way at `u` (move seconds): its index and the time into it, or none.
export function drinking(shots: Shots, u: number): { i: number; t: number } | null {
  const end = NEVER.drink[NEVER.drink.length - 1];
  for (let i = shots.engram.length - 1; i >= 0; i--) {
    const t = u - shots.engram[i];
    if (t >= 0 && t < end) return { i, t };
  }
  return null;
}

// How far (0 full .. 1 turned over) the owner's glass `i` is at `u`, and how much drink is left in it.
export function ownerGlass(shots: Shots, i: number, u: number): { level: number; turn: number } {
  const at = shots.owner[i];
  if (at === undefined || u < at) return { level: 1, turn: 0 };
  const [, drained, over] = NEVER.flip;
  const t = u - at;
  // The drink goes at an even pace (its stepped level props cross-fade at a steady rate), the turn over eases.
  return { level: 1 - clamp01(t / drained), turn: smooth(clamp01((t - drained) / (over - drained))) };
}

function levelled(kind: (level: number) => string, level: number, put: (kind: string) => Held): Held[] {
  return levelProps(level, BAR_LEVELS, kind).map((p) => ({ ...put(p.kind), opacity: p.opacity, ...(p.blend ? { blend: p.blend } : {}) }));
}

const drinkAt = (level: number) => drinkKind(NEVER_DRINK, level);

// The owner's glasses are the same glasses under names of their own (registered below), so each is its own vessel to
// the level gates (tests/anim/levels.ts tells vessels apart by name), never the engram's glass in another place. Each is
// drawn as one glass mesh (glassProp `whole`): eighteen of them stand on the counter late in a game.
export const ROW = "bar.row";
const rowAt = (level: number) => drinkAt(level).replace(/^bar\.(drink|glass)\./, `${ROW}.$1.`);

addProps(
  Object.fromEntries(
    Array.from({ length: BAR_LEVELS + 1 }, (_, n) => {
      const level = n / BAR_LEVELS;
      const kind = rowAt(level);
      return [kind, () => glassProp("shot", level > 0 ? NEVER_DRINK : null, (GLASS.shot.fill * n) / BAR_LEVELS, kind, true)];
    }),
  ),
);

function standing(kind: string, at: Vec3, heading: number, pitch = 0, yaw = 0): Held {
  return { kind, hand: null, opacity: 1, at, rot: [pitch, yaw - heading, 0] };
}

const H_SHOT = vesselTop("shot");

// An owner's glass standing at `base`, turned `turn` (0..1) over about its middle, lifted on the way.
// Scratch for the row, drawn every frame for up to eighteen glasses.
const ROW_Q = new THREE.Quaternion();
const ROW_E = new THREE.Euler(0, 0, 0, "YXZ");
const ROW_HALF = new THREE.Vector3();

function rowGlass(x: Geo, base: Vec3, level: number, turn: number, heading: number): Held[] {
  const a = Math.PI * turn;
  const lift = NEVER.flipLift * Math.sin(Math.PI * turn);
  const q = ROW_Q.setFromEuler(ROW_E.set(a, x.along, 0, "YXZ"));
  const half = ROW_HALF.set(0, -H_SHOT / 2, 0).applyQuaternion(q);
  const at: Vec3 = [base[0] + half.x, base[1] + H_SHOT / 2 + lift + half.y, base[2] + half.z];
  return levelled(rowAt, level, (kind) => standing(kind, at, heading, a, x.along));
}

// How many of the owner's glasses stand on the counter at `u`: a row of six, and the next row once the last glass of
// the rows out is the next to go.
function rowCount(shots: Shots, u: number): number {
  const drunk = shots.owner.filter((t) => t <= u).length;
  return Math.min(NEVER.rows, Math.max(1, Math.ceil((drunk + 1) / NEVER.row))) * NEVER.row;
}

function ownerRow(x: Geo, shots: Shots, u: number, heading: number): Held[] {
  const out: Held[] = [];
  for (let i = 0, n = rowCount(shots, u); i < n; i++) {
    const s = ownerGlass(shots, i, u);
    out.push(...rowGlass(x, x.row(i), s.level, s.turn, heading));
  }
  return out;
}

// The most props of each kind the move ever holds at once, for the held layer to build as the move starts
// (fx/held.ts heldPool): the owner's row through a game of more shots than it has glasses, sampled through each
// glass's drink going, and the engram's glass at every level, its bottle and its pour. The exit puts a glass and the
// bottle back over the ones at rest, so those two count twice.
export function neverPool(): Record<string, number> {
  const most: Record<string, number> = {};
  const keep = (counts: Map<string, number>) => {
    for (const [k, n] of counts) most[k] = Math.max(most[k] ?? 0, n);
  };
  const glasses = NEVER.row * NEVER.rows;
  const shots: Shots = { engram: [], owner: Array.from({ length: glasses + 2 }, (_, i) => i * 10) };
  const over = NEVER.flip[2];
  for (const at of shots.owner)
    for (let t = -0.05; t <= over + 0.05; t += 0.025) {
      const u = at + t;
      const counts = new Map<string, number>();
      for (let i = 0, n = rowCount(shots, u); i < n; i++)
        for (const p of levelProps(ownerGlass(shots, i, u).level, BAR_LEVELS, rowAt)) counts.set(p.kind, (counts.get(p.kind) ?? 0) + 1);
      keep(counts);
    }
  for (let n = 0; n <= BAR_LEVELS; n++) most[drinkAt(n / BAR_LEVELS)] = 1;
  most[drinkAt(0)] = 2;
  most["bar.bottle"] = 2;
  const top = H_SHOT + NEVER.pour.over;
  for (let level = 0; level <= 1.0001; level += 0.01) most[streamKind(NEVER.pour.stream, top - 0.008 - (H_SHOT - 0.008) * 0.72 * level)] = 1;
  return most;
}

const SIDE = glassGrip("shot");
const GRIP = { ...SIDE, grip: [0, NEVER.base, 0] as Vec3 };
const BOTTLE = { ...TOOL_GRIP["bar.bottle"], grip: [0, NEVER.neck, 0] as Vec3 };

function glassAt(f: Frame, hand: Vec3, grip = GRIP): Hold {
  return inHand(grip, hand, f.heading, [0, 0, 0]);
}

function heldGlass(f: Frame, h: Hold, level: number): Held[] {
  const rot = bodyRot(h, f.heading);
  return levelled(drinkAt, level, (kind) => ({ kind, hand: "R", opacity: 1, at: h.at, rot }));
}

// The bottle tilted `tilt` toward the glass from `base` (standing: 0), as a hold whose grip the hand takes.
function bottleHold(x: Geo, base: Vec3, tilt: number, pour: boolean): Hold {
  const dir = Math.atan2(x.glass[0] - x.bottle[0], x.glass[2] - x.bottle[2]);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, dir, 0, "YXZ"));
  if (!pour) {
    const grip = new THREE.Vector3(...BOTTLE.grip).applyQuaternion(q).add(new THREE.Vector3(...base));
    return { at: base, quat: q, grip: [grip.x, grip.y, grip.z] };
  }
  // Poured: the bottle's lip over the glass's mouth, a little above its rim.
  const lip = new THREE.Vector3(x.glass[0], x.glass[1] + H_SHOT + NEVER.pour.over, x.glass[2]);
  const at = lip.clone().sub(new THREE.Vector3(...BOTTLE.tip).applyQuaternion(q));
  const grip = new THREE.Vector3(...BOTTLE.grip).applyQuaternion(q).add(at);
  return { at: [at.x, at.y, at.z], quat: q, grip: [grip.x, grip.y, grip.z] };
}

// The spirit running from the bottle's lip down to the drink in the glass.
function streamOf(x: Geo, f: Frame, level: number): Held {
  const top = x.glass[1] + H_SHOT + NEVER.pour.over;
  const surface = x.glass[1] + 0.008 + (H_SHOT - 0.008) * 0.72 * level;
  return { kind: streamKind(NEVER.pour.stream, top - surface), hand: null, opacity: 1, at: [x.glass[0], top, x.glass[2]], rot: [0, -f.heading, 0] };
}

function bottleHeld(f: Frame, h: Hold, hand: "R" | null): Held {
  return { kind: "bar.bottle", hand, opacity: 1, at: h.at, rot: bodyRot(h, f.heading) };
}

function lerp3(a: Vec3, b: Vec3, k: number): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q];
}

// Sitting at the counter: forearms on its edge, the right hand by the glass, the gaze moving over the bar.
function sat(x: Geo, t: number, u: number): Frame {
  const f = onStool(x.g, t);
  // Leant on the counter, a little more than the bar's sipping seat.
  nudge(f.body, "spine", NEVER.lean);
  reachTo(f, "R", x.restR, 1, { elbow: BAR_MOVE.elbowR });
  reachTo(f, "L", x.restL, 1, { elbow: NEVER.elbowL });
  const q = (u % NEVER.loop) / NEVER.loop;
  const spots: Vec3[] = [x.glass, x.row(2), [x.g.guest[0], x.g.guest[1] + 0.45, x.g.guest[2]], x.row(3)];
  const at = q * spots.length;
  const i = Math.floor(at);
  const k = at - i;
  const a = spots[i % spots.length];
  const b = spots[(i + 1) % spots.length];
  lookTo(f, lerp3(a, b, smooth(clamp01((k - 0.6) / 0.4))), 0.55);
  return f;
}

// The engram's shot, `t` seconds into it, over the sitting frame `f`.
function shot(x: Geo, f: Frame, t: number): Frame {
  const m = seg(t, NEVER.drink);
  // At the mouth the head is where the glass is put to it: no gaze turns it, before the glass is placed or after.
  if (m.i >= 5 && m.i <= 8) f.look = null;
  // Knocked back: the chest comes up and the head goes back with the glass, and forward again as it comes down.
  const back = m.i === 7 ? smooth(m.k) : m.i === 8 ? 1 - smooth(clamp01(m.k * 1.6)) : 0;
  if (back > 0) {
    nudge(f.body, "chest", NEVER.knock.chest * back);
    nudge(f.body, "head", NEVER.knock.head * back);
  }
  // Leaning in to the counter while the hand is out at the bottle and the glass, upright again to drink.
  const lean = m.i === 0 ? smooth(m.k) : m.i <= 4 ? 1 : m.i === 5 ? 1 - smooth(m.k) : m.i === 8 ? smooth(m.k) : m.i === 9 ? 1 - smooth(m.k) : 0;
  if (lean > 0) nudge(f.body, "spine", NEVER.reach * lean);
  const rest = glassAt(f, [x.glass[0], x.glass[1] + SIDE.grip[1], x.glass[2]], SIDE);
  const lifted = glassAt(f, [f.x + (x.glass[0] - f.x) * 0.5, x.g.H + 0.26, f.y + (x.glass[2] - f.y) * 0.5]);
  const lips = toFace(f, GRIP, BAR_LIPS.shot);
  const tip = toFace(f, GRIP, TIP);
  const standBottle = bottleHold(x, x.bottle, 0, false);
  const pouring = bottleHold(x, x.bottle, NEVER.pour.tilt, true);
  const overGlass = bottleHold(x, x.bottle, 0.35, true);
  const glassDown = (level: number) => levelled(drinkAt, level, (kind) => standing(kind, x.glass, f.heading));
  const bottleDown = bottleHeld(f, standBottle, null);
  let hand: Vec3 | null = null;
  let held: Held[] = [];
  let look: Vec3 | null = null;
  switch (m.i) {
    case 0: {
      hand = lerp3(x.restR, standBottle.grip, m.k);
      held = [...glassDown(0), bottleDown];
      look = x.bottle;
      break;
    }
    case 1: {
      const h = mixHold(standBottle, overGlass, smooth(m.k));
      hand = h.grip;
      held = [...glassDown(0), bottleHeld(f, h, "R")];
      look = x.glass;
      break;
    }
    case 2: {
      const [a, b] = NEVER.pour.flow;
      const tilt = smooth(clamp01(m.k / a)) * (1 - smooth(clamp01((m.k - b) / (1 - b))));
      const h = mixHold(overGlass, pouring, tilt);
      hand = h.grip;
      const level = clamp01((m.k - a) / (b - a));
      held = [...glassDown(level), bottleHeld(f, h, "R")];
      const F = NEVER.pour.fade;
      const flow = clamp01((m.k - a) / F) * (1 - clamp01((m.k - b + F) / F));
      if (flow > 0.001) held.push({ ...streamOf(x, f, level), opacity: flow });
      look = x.glass;
      break;
    }
    case 3: {
      const h = mixHold(overGlass, standBottle, smooth(m.k));
      hand = h.grip;
      held = [...glassDown(1), bottleHeld(f, h, "R")];
      look = x.glass;
      break;
    }
    case 4: {
      hand = lerp3(standBottle.grip, rest.grip, m.k);
      held = [...glassDown(1), bottleDown];
      look = x.glass;
      break;
    }
    case 5: {
      const h = mixHold(rest, lifted, smooth(m.k));
      hand = h.grip;
      held = [...heldGlass(f, h, 1), bottleDown];
      break;
    }
    case 6: {
      const h = mixHold(lifted, lips, smooth(m.k));
      hand = h.grip;
      held = [...heldGlass(f, h, 1), bottleDown];
      break;
    }
    case 7: {
      const h = mixHold(lips, tip, smooth(m.k));
      hand = h.grip;
      held = [...heldGlass(f, h, 1 - m.k), bottleDown];
      break;
    }
    case 8: {
      const h = mixHold(tip, rest, smooth(m.k));
      hand = h.grip;
      held = [...heldGlass(f, h, 0), bottleDown];
      break;
    }
    default: {
      hand = lerp3(rest.grip, x.restR, m.k);
      held = [...glassDown(0), bottleDown];
    }
  }
  const lift = m.i === 5 ? smooth(m.k) : m.i === 8 ? 1 - smooth(m.k) : m.i === 6 || m.i === 7 ? 1 : 0;
  reachTo(f, "R", hand, 1, { elbow: lerp3(BAR_MOVE.elbowR, NEVER.elbowDrink, lift) });
  if (look) lookTo(f, look, 0.6);
  f.held = held;
  return f;
}

// The engram's glass empty on its coaster and the bottle standing by it.
function engramAtRest(x: Geo, heading: number): Held[] {
  return [standing(drinkAt(0), x.glass, heading), bottleHeld({ heading } as Frame, bottleHold(x, x.bottle, 0, false), null)];
}

// The frame at the counter: sitting, the engram's glass and bottle, the owner's row, and a shot under way. The owner's
// row is drawn apart (`row`), so a stop can put the engram's things back while the row stays as it is.
function atCounter(ctx: Ctx, x: Geo, t: number, u: number): Frame {
  const shots = shotsOf(ctx.board, ctx.started);
  const f = sat(x, t, u);
  const d = drinking(shots, u);
  const g = d ? shot(x, f, d.t) : f;
  if (!d) g.held = engramAtRest(x, f.heading);
  g.held = [...g.held, ...ownerRow(x, shots, u, f.heading)];
  return g;
}

function elbowDefault(side: "L" | "R"): Vec3 {
  return [side === "L" ? ELBOW_OUT : -ELBOW_OUT, -ELBOW_DOWN, -ELBOW_BACK];
}

// The way the arm's own elbow bends in the pose `f` (root space), as a reach's elbow aim: a reach of no weight aimed so
// solves to the arm's own pose, so it comes in and lets go without turning the arm (the solver bends the arm to the
// reach's target whatever its weight; only the hand and the forearm's twist go by the weight).
function ownElbow(f: Frame, side: "L" | "R"): Vec3 {
  const sk = fk(f.body);
  const sh = new THREE.Vector3().setFromMatrixPosition(sk[`upperArm.${side}`]);
  const el = new THREE.Vector3().setFromMatrixPosition(sk[`forearm.${side}`]);
  const line = palmPoint(sk, side).sub(sh);
  const arm = el.sub(sh);
  const pole = arm.clone().sub(line.lengthSq() > 1e-9 ? arm.clone().projectOnVector(line) : new THREE.Vector3());
  if (pole.lengthSq() < 1e-8) return elbowDefault(side);
  pole.normalize();
  return [pole.x, pole.y, pole.z];
}

// A reach at a share `w` of its weight over the pose `f`: its elbow aim and its wrist's turn go toward the arm's own
// with it, so coming in from nothing and letting go of it never turns the arm or the hand at once.
function weighed(f: Frame, side: "L" | "R", h: Hand, w: number): Hand {
  const own = ownElbow(f, side);
  const e = h.elbow ?? elbowDefault(side);
  const elbow: Vec3 = [own[0] + (e[0] - own[0]) * w, own[1] + (e[1] - own[1]) * w, own[2] + (e[2] - own[2]) * w];
  return { ...h, w: h.w * w, elbow, twist: (h.twist ?? 0) * w, ...(h.wrist ? { wrist: [h.wrist[0] * w, h.wrist[1] * w, h.wrist[2] * w] as Vec3 } : {}) };
}

// Onto the stool from its side: the seated hands come in by weight as the body turns onto the seat, so the arms never
// jump to a reach (a blend with a reach on one side only holds the hand at full weight).
function mountAt(g: BarGeo, t: number, k: number): Frame {
  const S = BAR_MOVE.swivelAt;
  if (k >= S) return onStool(g, t, smooth((k - S) / (1 - S)));
  const seat = onStool(g, t, 0);
  const f = step(stand(g.aside, g.front, t), seat, k / S);
  const w = smooth(k / S);
  f.hands = {};
  // With no weight yet there is no reach at all, so a walk hands over to the climb with nothing in the arms to blend.
  if (w > NEVER.reachFrom) for (const side of ["L", "R"] as const) if (seat.hands[side]) f.hands[side] = weighed(f, side, seat.hands[side]!, w);
  return f;
}

// Off the stool, the reverse: the seated hands let go by weight as the body steps down.
function dismountAt(g: BarGeo, t: number, k: number): Frame {
  const S = 1 - BAR_MOVE.swivelAt;
  if (k < S) return onStool(g, t, 1 - smooth(k / S));
  const seat = onStool(g, t, 0);
  const q = (k - S) / (1 - S);
  const f = step(seat, stand(g.aside, g.front, t), q);
  const w = 1 - smooth(q);
  f.hands = {};
  for (const side of ["L", "R"] as const) if (seat.hands[side] && w > 0) f.hands[side] = weighed(f, side, seat.hands[side]!, w);
  return f;
}

function enterFrame(ctx: Ctx, x: Geo, t: number): Frame {
  const k = clamp01(t / NEVER.mount);
  const base = atCounter(ctx, x, t, t);
  if (k >= 1) {
    const f = blend(mountAt(x.g, t, 1), base, smooth(clamp01((t - NEVER.mount) / (NEVER.enter - NEVER.mount))));
    f.held = base.held;
    return f;
  }
  const f = mountAt(x.g, t, k);
  f.held = base.held;
  return f;
}

function fade(held: Held[], k: number): Held[] {
  return held.map((h) => ({ ...h, opacity: h.opacity * k })).filter((h) => h.opacity > 0.001);
}

// Up and away. The owner's row goes on from where the stop found it (a glass turning over finishes); what the engram
// had in hand (the glass, the bottle, the pour) goes back to rest on the counter as it gets up.
function exitFrame(ctx: Ctx, x: Geo, t: number, info: Info): Frame {
  const M = BAR_MOVE;
  let f: Frame;
  const st0 = info.stopped;
  const k0 = st0?.phase === "enter" ? st0.t / NEVER.mount : 1;
  if (k0 < BAR_MOVE.swivelAt) {
    // The climb's own clock backwards, a cubic from the stop's place and speed to the stool's side at rest. A cut exit
    // runs its whole span in cutSeconds, so the speed is carried over at that pace.
    const span = NEVER.exit * (info.cut ? 1 : NEVER.back);
    const pace = info.cut ? NEVER.exit / cutSeconds({ exit: NEVER.exit }) : 1;
    const v = (1 / NEVER.mount / pace) * span;
    const u = clamp01(t / span);
    const k = k0 * (2 * u ** 3 - 3 * u ** 2 + 1) + v * (u ** 3 - 2 * u ** 2 + u);
    f = u < 1 ? mountAt(x.g, t, Math.max(0, Math.min(BAR_MOVE.swivelAt - 1e-3, k))) : stand(x.g.aside, x.g.front, t);
  } else if (t < M.rise) {
    const k = t / M.rise;
    const base = dismountAt(x.g, t, k);
    f = info.from && k < NEVER.from ? blend(info.from, base, smooth(k / NEVER.from)) : base;
    if (info.from) f.hands = blend(info.from, base, smooth(k)).hands;
  } else f = step(stand(x.g.aside, x.g.front, t), stand(x.g.s.alt!.stand, x.g.front, t), (t - M.rise) / M.back);
  const shots = shotsOf(ctx.board, ctx.started);
  const st = info.stopped;
  const stop = st ? clock(st.phase === "exit" ? "loop" : st.phase, st.t, info.cycle) : NEVER.enter + (info.cycle + 1) * NEVER.loop;
  const share = t / NEVER.exit;
  const q = clamp01(share / NEVER.putBack);
  const d = drinking(shots, stop);
  const rest = engramAtRest(x, f.heading);
  // A cut fades everything from where the cut found it (the play's own held fade); a stop in time puts the glass and
  // the bottle back on the counter as the engram gets up.
  const was = d ? shot(x, sat(x, st?.t ?? 0, stop), d.t).held : rest;
  const mine = !d ? rest : info.cut ? was : [...fade(was, 1 - q), ...fade(rest, q)];
  // Stopped while the props were still coming onto the counter, they go from as far as they had come.
  const came = st?.phase === "enter" ? smooth(clamp01(st.t / NEVER.appear)) : 1;
  const gone = came * (1 - clamp01((share - (1 - NEVER.vanish)) / NEVER.vanish));
  f.held = fade([...mine, ...rowAfter(x, shots, stop, info.cut ? null : t, f.heading)], gone);
  return f;
}

// The owner's row after a stop. A stop in time (`t`, seconds) lets a glass turning over finish as it would have; a cut
// exit, squeezed into a second, keeps the row as the cut found it while it fades.
function rowAfter(x: Geo, shots: Shots, stop: number, t: number | null, heading: number): Held[] {
  return ownerRow(x, shots, stop + (t ?? 0), heading);
}

function neverFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const x = geo(ctx);
  if (phase === "enter") {
    const f = enterFrame(ctx, x, t);
    f.held = fade(f.held, smooth(clamp01(t / NEVER.appear)));
    return f;
  }
  if (phase === "exit") return exitFrame(ctx, x, t, info);
  return atCounter(ctx, x, t, clock(phase, t, info.cycle));
}

export const NEVER_ALLOW = [
  ...BAR_ALLOW,
  { body: /^(hand|forearm)\.[LR]$/, part: /^bar\.(coaster|top|edge)$/ },
];

heldPool(NEVER_MOVE, neverPool);

export const neverGame: MoveDef = {
  id: NEVER_MOVE,
  group: "idle_time",
  item: "bar_counter",
  held: drinkKind(NEVER_DRINK),
  enter: NEVER.enter,
  loop: NEVER.loop,
  exit: NEVER.exit,
  stops: ["bar_counter.alt"],
  facing: "free",
  // The exit starts from the stop itself (see exitFrame: a stop in the climb goes back with its speed carried on, a
  // seated stop blends from the stopped frame), so the play's own blend from the frozen stop frame is kept to a frame.
  exitBlend: 0.001,
  allow: NEVER_ALLOW,
  startAt: (s) => ({ x: s.alt!.stand.x, y: s.alt!.stand.y, heading: s.alt!.look }),
  frame: neverFrame,
};

// When the move's sounds fall in loop `cycle` (seconds into it): the engram's shot (the pour, the bottle set down, the
// gulp at its lips, the empty glass set down) and each of the owner's glasses landing turned over.
export type NeverHit = { t: number; cue: "gulp" | "set" | "pour" | "bottle" | "flip" };

export function neverHits(board: Staged | null | undefined, started: number | undefined, cycle: number): NeverHit[] {
  const shots = shotsOf(board, started);
  const from = NEVER.enter + cycle * NEVER.loop;
  const out: NeverHit[] = [];
  const add = (t: number, cue: NeverHit["cue"]) => {
    const at = t - from;
    if (at >= 0 && at < NEVER.loop) out.push({ t: at, cue });
  };
  const D = NEVER.drink;
  for (const s of shots.engram) {
    add(s + D[2] + 0.2, "pour");
    add(s + D[4] - 0.05, "bottle");
    add(s + D[7] + 0.1, "gulp");
    add(s + D[9] - 0.05, "set");
  }
  for (const s of shots.owner) add(s + NEVER.flip[2] - 0.04, "flip");
  return out.sort((a, b) => a.t - b.t);
}

