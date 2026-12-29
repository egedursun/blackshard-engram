import type { Vec3 } from "../../../character/pose";
import type { Point } from "../../../layout";
import { PARK_DIMS } from "../../../station/park/dims";
import { copiesOf, nearestOf, walkRoute } from "../../spots";
import { pathOf } from "../kit";
import type { Path } from "../../path";
import type { Phase, Spot, Stopped } from "../types";

// The calm park moves' shared geometry and timelines. The moves (calm-*.ts) and the stock layer that draws the
// shelf's and rack's movable copies (station/park/calm.ts) both read these, so the frame a hand takes a book and the
// frame the shelf stops drawing it are one number.

export const D = PARK_DIMS;

// The park's ground: a lawn place's grass top (bodies rest on it) and a mat place's patch (the spread mat lies on it).
export const GROUND = { lawn: D.floor.lawn, mat: D.floor.mat, turf: D.floor.turf };

// The spread mat floats this far over its patch: never coplanar with it, never a visible gap.
export const MAT_LIFT = 0.0015;
export const MAT_TOP = GROUND.mat + MAT_LIFT + D.mat.thick;

// A stroll with something in hand: the average pace of the eased walks between a source and a spot (m/s).
export const PACE = 1.4;

// Every trip's walk has a fixed time budget, so a move lasts the same at every copy and the server reads one number.
// The budget covers the longest route of the kind (the gate tests/park/calm-trips.test.ts checks every copy); a
// nearer copy walks at the same pace and spends what is left where a person would: leafing through the book at the
// shelf, finishing the page before getting up, or a last look over the grass before unrolling the mat.
export const BUDGET = { park_bench: 17.5, park_lawn: 11.0, park_mat: 5.0 } as Record<string, number>;

export type Kind = "park_bench" | "park_lawn" | "park_mat";

const routes = new Map<string, { path: Path; seconds: number }>();

export function route(a: Point, b: Point): { path: Path; seconds: number } {
  const key = `${a.x.toFixed(3)},${a.y.toFixed(3)}>${b.x.toFixed(3)},${b.y.toFixed(3)}`;
  let r = routes.get(key);
  if (!r) {
    const path = pathOf(walkRoute(a, b));
    r = { path, seconds: path.length / PACE };
    routes.set(key, r);
  }
  return r;
}

export function budgetOf(kind: string): number {
  const b = BUDGET[kind];
  if (b === undefined) throw new Error(`no walk budget for ${kind}`);
  return b;
}

// What is left of the budget at this copy once its walk is done (never negative: the gate checks the budget).
export function slackOf(source: Spot, s: Spot): number {
  return Math.max(0, budgetOf(s.kind) - route(source.stand, s.stand).seconds);
}

export function shelfOf(s: Spot): Spot {
  return nearestOf("park_book_shelf", s.stand);
}

export function rackOf(s: Spot): Spot {
  return nearestOf("park_mat_rack", s.stand);
}

// Which copy of a kind this is (0-based), so every copy takes its own stock item and two spots never share one.
export function copyIndex(s: Spot): number {
  return Math.max(0, copiesOf(s.kind).findIndex((c) => c.id === s.id));
}

// ---- stock places -------------------------------------------------------------------------------------------------

export type Stock = { at: Vec3; yaw: number };

// The heading of someone standing at the source's stand and facing it: the stock copies are laid out square to it,
// so a held copy that takes over keeps the same transform with a zero turn in the hand.
export function facing(source: Spot): number {
  return source.look;
}

const S = D.bookShelf;

// The upright book on shelf k (one takeable book per shelf), standing on the board, its spine flush with the slot's
// front and turned to the reader. Its size is the book's own (BookView genre), so its depth runs back from the front.
export function bookSlot(shelf: Spot, k: number, size: { h: number; w: number }): Stock {
  const [x, z] = S.slots[k];
  const front = z + S.book.d / 2;
  return { at: shelf.model(x, S.shelves[k] + size.h / 2, front - size.w / 2), yaw: facing(shelf) };
}

export function bookSlotFor(s: Spot): number {
  return copyIndex(s) % S.slots.length;
}

// The sketchbooks lie flat on the cubby floor, stacked; the pencil lies on the top one. The engram takes the top one.
export const SKETCH = { pencil: { len: 0.17, w: 0.008, along: 0.04 } };

export function sketchStack(shelf: Spot, n: number): Stock {
  const [x, z] = S.sketchSlot;
  return { at: shelf.model(x, S.cubby + S.sketchbook.t * (n + 0.5), z), yaw: facing(shelf) };
}

export function pencilOn(pad: Stock): Stock {
  return { at: [pad.at[0], pad.at[1] + S.sketchbook.t / 2 + SKETCH.pencil.w / 2, pad.at[2]], yaw: pad.yaw };
}

// The rolled mats on the rack: rolls lie along x, side by side across the depth. A mat place takes a roll from the
// upper shelf (waist height), the nearest to the stand first, one roll per place, so two places never share a roll.
const R = D.matRack;

export function rackSlot(rack: Spot, k: number): Stock {
  const [x, y, z] = R.slots[k];
  return { at: rack.model(x, y, z), yaw: facing(rack) };
}

export function rackSlotFor(s: Spot): number {
  const rack = rackOf(s);
  const top = Math.max(...R.slots.map((q) => q[1]));
  const near = R.slots
    .map((q, k) => ({ k, top: q[1] === top, d: Math.hypot(rackSlot(rack, k).at[0] - rack.stand.x, rackSlot(rack, k).at[2] - rack.stand.y) }))
    .sort((a, b) => Number(b.top) - Number(a.top) || a.d - b.d);
  return near[copyIndex(s) % near.length].k;
}

// ---- the shared trip timeline ----------------------------------------------------------------------------------------

// A trip move takes its stock copy at `take` s into its enter and puts it back at `put` s into its exit, whatever the
// copy, the pace or a cut: the exit always runs whole (walkOut), so the copy always comes home.
export type Trip = { take: number; put: number };

export function out(trip: Trip, phase: Phase | "idle", t: number, stopped: Stopped | null): boolean {
  if (phase === "idle") return false;
  if (phase === "enter") return t >= trip.take;
  if (phase === "loop") return true;
  const took = !stopped || stopped.phase !== "enter" || stopped.t >= trip.take;
  return took && t < trip.put;
}
