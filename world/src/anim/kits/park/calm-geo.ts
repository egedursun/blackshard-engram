import type { Vec3 } from "../../../character/pose";
import type { Point } from "../../../layout";
import { PARK_DIMS } from "../../../station/park/dims";
import { copiesOf, nearestOf, walkRoute } from "../../spots";
import { pathOf } from "../kit";
import { GAIT_IK } from "../../gait";
import type { Path } from "../../path";
import type { Phase, Spot, Stopped } from "../types";
import { STAGE_WALK_MMS, paceOf, walkMs, type WalkSpec } from "../../paced";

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
export const BUDGET = { park_bench: 20.0, park_lawn: 13.0, park_mat: 10.5 } as Record<string, number>;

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

// A bench reader takes the middle shelf's book, a reader on the grass the top shelf's: both at a standing reach.
export function bookSlotFor(s: Spot): number {
  return s.kind === "park_lawn" ? 2 : 1;
}

// The sketchbooks lie flat on the cubby floor, stacked; the pencil lies on the top one. The engram takes the top one.
export const SKETCH = { pencil: { len: 0.17, w: 0.008, along: 0.04 } };

export function sketchStack(shelf: Spot, n: number): Stock {
  const [x, z] = S.sketchSlot;
  // Pads under the top one lie turned round, spiral to the front, so two spirals never share a face.
  const turn = n < S.sketchbook.count - 1 && (S.sketchbook.count - 1 - n) % 2 === 1 ? Math.PI : 0;
  return { at: shelf.model(x, S.cubby + S.sketchbook.t * (n + 0.5), z), yaw: facing(shelf) + turn };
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

// A trip: take the stock copy at the source (`core` s, the hand closing on it at `grip`), turn to the route
// (`pivot`), walk to the spot within the budget (what the walk leaves over is spent at the source), settle in
// (`settle`), the loop, then in the exit linger at the spot (what the walk back will leave over), get up and turn to
// the route (`leave`), walk back, and put the copy back (`put`, the hand letting go at `release`).
export type TripTimes = { kind: Kind; source: "park_book_shelf" | "park_mat_rack"; core: number; grip: number; pivot: number; settle: number; leave: number; put: number; release: number; cutRise?: number; cutTake?: number; slackAt?: "source" | "spot" };

export const TRIPS: Record<string, TripTimes> = {
  "read.park_bench": { kind: "park_bench", source: "park_book_shelf", core: 2.0, grip: 1.1, pivot: 0.6, settle: 3.4, leave: 3.1, put: 2.2, release: 1.2 },
  "read.park_lawn": { kind: "park_lawn", source: "park_book_shelf", core: 2.0, grip: 1.1, pivot: 0.6, settle: 4.2, leave: 4.4, put: 2.2, release: 1.2 },
  park_sketch: { kind: "park_bench", source: "park_book_shelf", core: 3.0, grip: 1.5, pivot: 0.6, settle: 3.6, leave: 3.2, put: 3.0, release: 1.5 },
  // The mat moves get up from the mat at their own pace even when cut (rolling a mat up cannot be hurried), and spend
  // the walk's spare time at the mat place, looking it over, rather than at the rack.
  // A cut in the yoga flow eases out of a lunge or a warrior over a second (cutTake): the arms come down from overhead.
  park_yoga: { kind: "park_mat", source: "park_mat_rack", core: 2.2, grip: 1.0, pivot: 0.6, settle: 6.0, leave: 7.4, put: 2.2, release: 1.2, cutRise: 1, cutTake: 1.0, slackAt: "spot" },
  park_meditation: { kind: "park_mat", source: "park_mat_rack", core: 2.2, grip: 1.0, pivot: 0.6, settle: 6.2, leave: 6.2, put: 2.2, release: 1.2, cutRise: 1, slackAt: "spot" },
};

export function tripOf(id: string | null | undefined): TripTimes | null {
  return id ? (TRIPS[id] ?? null) : null;
}

// The walk leg the server times at the act's pace (anims::paced): the budget at the stage pace, scaled by the pace.
export function walkSpec(trip: TripTimes): WalkSpec {
  return { easeMm: Math.round(budgetOf(trip.kind) * STAGE_WALK_MMS), minMs: 0, grainMs: 1 };
}

export function budgetAt(trip: TripTimes, walk: number | null | undefined): number {
  return walkMs(walkSpec(trip), walk) / 1000;
}

// How much faster or slower than the stage pace the engram walks at this pace.
export function paceScale(walk: number | null | undefined): number {
  return paceOf(walk) / STAGE_WALK_MMS;
}

export function tripEnter(trip: TripTimes, walk: number | null | undefined): number {
  return trip.core + trip.pivot + budgetAt(trip, walk) + trip.settle;
}

export function tripExit(trip: TripTimes, walk: number | null | undefined): number {
  return trip.leave + budgetAt(trip, walk) + trip.put;
}

// A cut runs the whole exit (walkOut) and the copy stays solid in hand until it is put back (play.ts keepsHeld), so a
// cut brings it home briskly: it lets go at CUT.put of the exit, walking back at CUT.pace (scaled by the pace), and
// stands at the source for the rest of the exit.
export const CUT = { put: 0.66, pace: 2.0, take: 0.4, rise: 0.7, turn: 0.9, turnBack: 0.5 };

// The latest a cut's way home reaches the source: up from the spot at the trip's own pace (a mat is rolled up at its
// own pace, CUT.rise or the trip's cutRise), the turn round (at most CUT.turn) and the walk back at CUT.pace scaled
// by the pace over the kind's longest way back (from any copy to its nearest source). At a fast pace the exit
// shrinks with its walk while the rise does not, so the put must wait for the way home, or it would start already
// under way, a step away (park_yoga cut at 3.5 m/s: 0.45 m in a frame).
export function cutHome(trip: TripTimes, walk: number | null | undefined): number {
  const rise = (trip.leave - CUT.turnBack) * (trip.cutRise ?? CUT.rise);
  const metres = longestBack(trip);
  const v = CUT.pace * paceScale(walk);
  const ramp = GAIT_IK.ramp;
  const stroll = metres < v * ramp ? 2 * Math.sqrt((metres * ramp) / v) : metres / v + ramp;
  return rise + CUT.turn + stroll;
}

const backs = new Map<string, number>();

// The longest walk back from any copy of the trip's kind to its nearest source, the one a cut must allow for.
export function longestBack(trip: TripTimes): number {
  const key = `${trip.kind}>${trip.source}`;
  let most = backs.get(key);
  if (most === undefined) {
    const copies = copiesOf(trip.kind);
    most = 0;
    for (const s of copies) most = Math.max(most, route(s.stand, nearestOf(trip.source, s.stand).stand).path.length);
    // Kept once the station's copies are known (the park is a station venue, registered after the house loads).
    if (copies.length) backs.set(key, most);
  }
  return most;
}

export function releaseAt(trip: TripTimes, walk: number | null | undefined, cut: boolean): number {
  if (!cut) return trip.leave + budgetAt(trip, walk) + trip.release;
  // The put waits for the way home, and still ends within the exit the server times.
  const exit = tripExit(trip, walk);
  return Math.min(Math.max(CUT.put * exit, cutHome(trip, walk) + trip.release), exit - trip.put + trip.release);
}

// The hand-over between the stock copy and the held one is a crossfade this long at the copy's place (the hand closed on
// it, nothing moving), so neither copy ever pops: the held copy fades in as the stock copy fades out, and back.
export const HANDOVER = 0.15;

// How much the copy is in hand (0 on its place, 1 in hand) for a play's state; the stock layer draws the rest.
export function inHand(trip: TripTimes, phase: Phase | "idle", t: number, stopped: Stopped | null, cut: boolean, walk: number | null | undefined): number {
  if (phase === "idle") return 0;
  if (phase === "enter") return Math.min(1, Math.max(0, (t - trip.grip) / HANDOVER));
  if (phase === "loop") return 1;
  const took = !stopped || stopped.phase !== "enter" || stopped.t >= trip.grip;
  if (!took) return 0;
  const was = stopped && stopped.phase === "enter" ? Math.min(1, Math.max(0, (stopped.t - trip.grip) / HANDOVER)) : 1;
  return Math.min(was, Math.max(0, (releaseAt(trip, walk, cut) - t) / HANDOVER));
}

export function out(trip: TripTimes, phase: Phase | "idle", t: number, stopped: Stopped | null, cut: boolean, walk: number | null | undefined, exitT: number): boolean {
  if (phase === "idle") return false;
  if (phase === "enter") return t >= trip.grip;
  if (phase === "loop") return true;
  const took = !stopped || stopped.phase !== "enter" || stopped.t >= trip.grip;
  void t;
  return took && exitT < releaseAt(trip, walk, cut);
}

// The book a reading play holds, by destination and start, written by the move as it plays: the stock layer draws the
// shelf's copy in that book's own look, so the copy the hand takes is the copy that stood there.
export const SHELF_BOOKS = new Map<string, string | null>();

// Which stock copy a play on `dest` takes: a shelf book slot, the top sketchbook, or a rack roll.
export type StockPick = { source: Spot; what: "book" | "sketch" | "roll"; slot: number };

export function pickOf(move: string, dest: Spot): StockPick | null {
  const trip = tripOf(move);
  if (!trip) return null;
  if (trip.source === "park_mat_rack") return { source: rackOf(dest), what: "roll", slot: rackSlotFor(dest) };
  return { source: shelfOf(dest), what: move === "park_sketch" ? "sketch" : "book", slot: move === "park_sketch" ? 0 : bookSlotFor(dest) };
}
