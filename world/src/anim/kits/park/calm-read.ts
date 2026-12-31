import type { Vec3 } from "../../../character/pose";
import { forwardOf } from "../../../layout";
import { blend, dirToWorld, type Frame } from "../../frame";
import { thighDeep } from "../../fit";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { add3, body, bump, clamp01, held, lerp3, sitPhase } from "../kit";
import { bookAt, dropOf, holdAt, kindsIn, lookIn, openHands, turnPage } from "../salon/book";
import { bow, grip, sm } from "../salon/common";
import { openFrom, READ, upright } from "../salon/multistop";
import type { Ctx, MoveDef, Spot } from "../types";
import { bookSlot, bookSlotFor, D, GROUND, HANDOVER, SHELF_BOOKS, TRIPS } from "./calm-geo";
import { BENCH_REST, gaze } from "./calm-rest";
import { benchSeat, grassSit, groundDown, lieFit, onFloor, reachTo, towards, upAt } from "./calm-pose";
import { lawnRoot } from "./calm-rest";
import { lingerTime, tripMove, type Stages } from "./calm-trip";

// Reading in the park: a book from the book-exchange shelf, read on a bench or sitting on the grass, put back. The book
// is the house's (BookView: its genre's look, the house's open-book hold and page turn); the shelf's copy is drawn by
// the stock layer until the hand closes on it, and the shelf draws it again from the frame the hand lets go.

export function noteBook(ctx: Ctx): void {
  if (ctx.spot && ctx.started !== undefined) SHELF_BOOKS.set(`${ctx.spot.id}|${ctx.started}`, ctx.book?.genre ?? null);
}

export const SHELF = {
  // How far the reader steps toward the shelf to reach a book, and how far the book slides out before it turns.
  step: 0.22,
  slide: 0.14,
  // A low shelf is reached with a bow; the bow grows as the book's grip drops under `bowAt`.
  bowAt: 1.25,
  bowPer: 1.1,
};

export const READ_LOOP = 8.0;
const FLIPS: [number, number][] = [
  [2.5, 3.7],
  [6.4, 7.6],
];

// The book's centre on its slot, and the grip a hand closes on (the house carry holds a book `drop` below its top).
function slotOf(ctx: Ctx, src: Spot, s: Spot) {
  const look = lookIn(ctx);
  const at = bookSlot(src, bookSlotFor(s), { h: look.size.h, w: look.size.w });
  return { at: at.at, yaw: at.yaw, grip: add3(at.at, [0, dropOf(look), 0]) };
}

function sideCarry(ctx: Ctx, f: Frame): Vec3 {
  const look = lookIn(ctx);
  const wide = Math.max(0, look.size.w - 0.15) * READ.carry.wide + Math.max(0, look.size.t - 0.03);
  return body(f, [READ.carry.side - wide, READ.carry.up + f.body.hips[1], READ.carry.out]);
}

function carryBook(ctx: Ctx, f: Frame): Frame {
  const p = sideCarry(ctx, f);
  f.hands.R = grip(p, { elbow: [-0.8, -1, -0.2], wrist: [0.2, 0, 0] });
  f.held = [held(kindsIn(ctx).book, null, 1, { at: add3(p, [0, -dropOf(lookIn(ctx)), 0]) })];
  return f;
}

// At the shelf. `d` the step toward it (0..1), `r` the hand's reach to the book (0..1), `u` the book's way out:
// 0 on its slot, 1 slid out, 2 at the side carry. The book is in hand whenever `u` > 0 or `inHand` holds.
function atShelf(ctx: Ctx, src: Spot, s: Spot, t: number, d: number, r: number, u: number, inHand: boolean): Frame {
  const slot = slotOf(ctx, src, s);
  const f = upAt(towards(src.stand, src.look, SHELF.step * smooth(clamp01(d))), src.look, t);
  const lowness = clamp01((SHELF.bowAt - slot.grip[1]) / 0.5) * SHELF.bowPer;
  const reaching = Math.max(clamp01(r), u > 0 ? 1 - clamp01(u - 1) : 0);
  bow(f, lowness * reaching * 0.6);
  const fw = forwardOf(slot.yaw);
  const out = add3(slot.grip, [-fw.x * SHELF.slide, 0, -fw.y * SHELF.slide]);
  const side = sideCarry(ctx, f);
  let hand: Vec3;
  if (u <= 0) hand = lerp3(body(f, [-0.2, 0.9 + f.body.hips[1], 0.06]), slot.grip, smooth(clamp01(r)));
  else if (u <= 1) hand = lerp3(slot.grip, out, smooth(u));
  else {
    const q = smooth(u - 1);
    hand = add3(lerp3(out, side, q), [0, 0.06 * Math.sin(Math.PI * q), 0]);
  }
  // The hand is on the book on its shelf (a world place) from the reach until it lifts the book toward the body.
  const fixed = u <= 0 ? smooth(clamp01(r)) : 1 - smooth(clamp01(u - 1));
  f.hands.R = grip(reachTo(f, hand, fixed), { w: 1, elbow: [-0.8, -0.8, -0.2], wrist: [-0.3 + 0.5 * smooth(clamp01(u - 1)), 0, 0] });
  f.look = { p: slot.at, w: 0.7 * (1 - clamp01(u - 1)) };
  if (u > 0 || inHand) f.held = [held(kindsIn(ctx).book, null, 1, { at: add3(hand, [0, -dropOf(lookIn(ctx)), 0]) })];
  return f;
}

function takeBook(ctx: Ctx, src: Spot, s: Spot, lt: number, t: number): Frame {
  noteBook(ctx);
  const T = TRIPS["read.park_bench"];
  const d = sm(lt, 0, 0.35) - sm(lt, 1.5, 1.9);
  const r = sm(lt, 0.35, T.grip);
  const u = lt < T.grip + HANDOVER ? 0 : sm(lt, T.grip + HANDOVER, 1.5) + sm(lt, 1.5, 1.85);
  return atShelf(ctx, src, s, t, d, r, u, lt >= T.grip);
}

function putBook(ctx: Ctx, src: Spot, s: Spot, lt: number, t: number): Frame {
  noteBook(ctx);
  const T = TRIPS["read.park_bench"];
  const d = sm(lt, 0, 0.4) - sm(lt, 1.6, 2.1);
  const u = 2 - sm(lt, 0.3, 0.8) - sm(lt, 0.8, T.release - HANDOVER);
  const r = 1 - sm(lt, T.release, 1.7);
  const f = atShelf(ctx, src, s, t, d, r, lt < T.release ? Math.max(u, 1e-3) : 0, lt < T.release);
  if (lt >= T.release) f.held = [];
  return f;
}

// Turning from carrying at the side to reading in both hands (q 0..1), at the reading centre `c`: the book comes to
// the front upright, then opens as the left hand joins, the house's way of opening a book.
function toReading(ctx: Ctx, f: Frame, c: Vec3, q: number): Frame {
  const side = sideCarry(ctx, f);
  const front = add3(c, dirToWorld(f.heading, [0, -0.05, -0.05]));
  if (q < 0.45) {
    const k = smooth(q / 0.45);
    const p = lerp3(side, front, k);
    f.hands.R = grip(p, { elbow: [-0.8, -1, -0.2], wrist: [0.2, 0, 0] });
    f.held = [held(kindsIn(ctx).book, null, 1, { at: lerp3(add3(side, [0, -dropOf(lookIn(ctx)), 0]), upright(ctx, front), k), rot: [0, (Math.PI / 2) * k, 0] })];
    f.look = { p: front, w: 0.5 * k };
    return f;
  }
  const k = (q - 0.45) / 0.55;
  if (k >= 0.7) {
    // Open in both hands: the closed book gives way to its two halves as it opens (the house's bookAt crossfade).
    const open = sm(k, 0.72, 0.95);
    openHands(f, c, open, lookIn(ctx));
    f.held = bookAt(ctx, c, open);
    return f;
  }
  const hb = smooth(clamp01(k / 0.7));
  const p = lerp3(front, add3(c, dirToWorld(f.heading, [-0.02, -0.01, 0])), hb);
  f.hands.R = grip(p, { elbow: [-0.8, -1, -0.3], wrist: [-0.7 * hb, 0, 0.4 * hb] });
  // The left hand comes up from rest to the book's other side (its weight eases in from the resting arm).
  const to = add3(c, dirToWorld(f.heading, [0.02, -0.01, 0]));
  const l0 = f.hands.L;
  const kl = smooth(clamp01(k / 0.7));
  f.hands.L = l0 ? grip(lerp3(l0.p, to, kl), { elbow: [0.8, -1, -0.3], wrist: [-0.7, 0, -0.4] }) : grip(to, { w: kl, elbow: [0.8, -1, -0.3], wrist: [-0.7, 0, -0.4] });
  f.held = [held(kindsIn(ctx).book, null, 1, { at: lerp3(upright(ctx, p), c, hb), rot: openFrom(hb) })];
  f.look = { p: c, w: 0.9 * hb };
  return f;
}

// Reading: the head bent to the page, a page turned twice a loop, once a look up over the book at the view.
function reading(ctx: Ctx, f: Frame, c: Vec3, t: number, flips = true): Frame {
  openHands(f, c, 1, lookIn(ctx));
  f.held = bookAt(ctx, c, 1);
  f.body.joints.head[0] += 0.22;
  const up = bump(t, 4.3, 5.9, 0.6);
  f.look = up > 0 ? { p: lerp3(c, gaze(f, 0.15, 6, 1.3), up), w: 0.9 } : { p: c, w: 0.9 };
  let g = f;
  if (flips) for (const span of FLIPS) g = turnPage(g, ctx, c, t, span);
  return g;
}

// ---- on a bench ------------------------------------------------------------------------------------------------------

const BENCH_HOLD = { up: 0.3, out: 0.3 };

function benchCentre(ctx: Ctx, s: Spot, f: Frame): Vec3 {
  const seat = benchSeat(s);
  return holdAt(f, lookIn(ctx), seat.height + 0.124 + BENCH_HOLD.up, BENCH_HOLD.out);
}

function benchSat(s: Spot, t: number): Frame {
  return sitPhase(upAt(s.stand, s.look, t), benchSeat(s), 1, t, true);
}

function benchRead(ctx: Ctx, s: Spot, t: number): Frame {
  const f = benchSat(s, t);
  nudge(f.body, "spine", 0.06);
  return reading(ctx, f, benchCentre(ctx, s, f), t);
}

function benchSettle(ctx: Ctx, s: Spot, q: number, t: number): Frame {
  const sit = BENCH_REST.settle[0];
  const seat = benchSeat(s);
  const stand = upAt(s.stand, s.look, t);
  if (q < sit) return carryBook(ctx, sitPhase(stand, seat, q / sit, t, true));
  const f = benchSat(s, t);
  nudge(f.body, "spine", 0.06 * smooth((q - sit) / (1 - sit)));
  const g = toReading(ctx, f, benchCentre(ctx, s, f), (q - sit) / (1 - sit));
  if (q >= 0.999) return benchRead(ctx, s, 0);
  return g;
}

const BENCH_STAGES: Stages = {
  take: takeBook,
  wait: (ctx, src, _s, lt, slack, t) => standLeaf(ctx, src, lt, slack, t),
  carry: (ctx, f) => carryBook(ctx, f),
  settle: benchSettle,
  work: (ctx, s, t) => benchRead(ctx, s, t),
  linger: (ctx, s, lt, slack) => benchRead(ctx, s, lingerTime(lt, slack, READ_LOOP)),
  leave: (ctx, s, q, t) => benchSettle(ctx, s, 1 - q, t),
  put: putBook,
};

// ---- with the book at the shelf --------------------------------------------------------------------------------------

// What a reader does with time to spare at the shelf: opens the book there and reads a little standing, then closes it
// for the walk. Too little time and the book just stays at the side.
const LEAF = { least: 2.8, open: 1.0, close: 0.9, up: 1.12, out: 0.3 };

function standLeaf(ctx: Ctx, src: Spot, lt: number, slack: number, t: number): Frame {
  const f = upAt(src.stand, src.look, t);
  if (slack < LEAF.least) return carryBook(ctx, f);
  const c = holdAt(f, lookIn(ctx), LEAF.up, LEAF.out);
  const q = lt < LEAF.open ? lt / LEAF.open : lt > slack - LEAF.close ? (slack - lt) / LEAF.close : 1;
  if (q >= 1) return reading(ctx, f, c, lt, false);
  return toReading(ctx, f, c, q);
}

// ---- on the grass ----------------------------------------------------------------------------------------------------

const GRASS_HOLD = { up: 0.6, out: 0.34 };
const LAWN_READ = { walk: 0.22, sit: 0.68 };

function grassRead(ctx: Ctx, s: Spot, t: number): Frame {
  const r = lawnRoot(s);
  const f = grassSit(r.x, r.y, r.heading, GROUND.lawn, t, lieFit(ctx.body, ctx.build).seat, thighDeep(ctx.body, ctx.build));
  const c = grassCentre(ctx, f);
  return reading(ctx, f, c, t);
}

// The root sits on the grass (calm-pose onFloor), so heights over the root are heights over the grass.
function grassCentre(ctx: Ctx, f: Frame): Vec3 {
  return holdAt(f, lookIn(ctx), GRASS_HOLD.up, GRASS_HOLD.out);
}

function grassSettle(ctx: Ctx, s: Spot, q: number, t: number): Frame {
  const r = lawnRoot(s);
  const W = LAWN_READ.walk;
  const stand = upAt(s.stand, s.look, t);
  const at = onFloor(upAt(r, r.heading, t), GROUND.lawn);
  if (q < W) return carryBook(ctx, blend(stand, at, smooth(q / W)));
  const sit = grassSit(r.x, r.y, r.heading, GROUND.lawn, t, lieFit(ctx.body, ctx.build).seat, thighDeep(ctx.body, ctx.build));
  if (q < LAWN_READ.sit) return carryBook(ctx, groundDown(at, sit, (q - W) / (LAWN_READ.sit - W)));
  if (q >= 0.999) return grassRead(ctx, s, 0);
  return toReading(ctx, sit, grassCentre(ctx, sit), (q - LAWN_READ.sit) / (1 - LAWN_READ.sit));
}

const LAWN_STAGES: Stages = {
  ...BENCH_STAGES,
  settle: grassSettle,
  work: (ctx, s, t) => grassRead(ctx, s, t),
  linger: (ctx, s, lt, slack) => grassRead(ctx, s, lingerTime(lt, slack, READ_LOOP)),
  leave: (ctx, s, q, t) => grassSettle(ctx, s, 1 - q, t),
};

const READ_ALLOW = [
  { body: /^(hips|thigh\.[LR]|spine)$/, part: /^bench\.(seat|slat)/ },
  { body: /^(hand|forearm)\.R$/, part: /^shelf\.(board|books|carcass)/ },
];

export const readBench: MoveDef = tripMove("read.park_bench", TRIPS["read.park_bench"], "book", READ_LOOP, BENCH_STAGES, { allow: READ_ALLOW });
export const readLawn: MoveDef = tripMove("read.park_lawn", TRIPS["read.park_lawn"], "book", READ_LOOP, LAWN_STAGES, { allow: READ_ALLOW });

export const READ_MOVES: MoveDef[] = [readBench, readLawn];

export { D };
