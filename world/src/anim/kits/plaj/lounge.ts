import type { Vec3 } from "../../../character/pose";
import { forwardOf } from "../../../layout";
import { PLAJ_CONTACT as C } from "../../../station/plaj/contact";
import { blend, dirToWorld, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { add3, body, clamp01, held, lerp3, seated, sitPhase } from "../kit";
import { bookAt, dropOf, halves, kindsIn, lookIn, openHands, turnPage } from "../salon/book";
import { bow, grip, sm } from "../salon/common";
import { carrying, openFrom, upright } from "../salon/multistop";
import { loungeSeat, poolside, reclined, LOUNGE } from "../spa/rest";
import type { Ctx, MoveDef, Spot } from "../types";
import { HANDOVER, tripMove, upAt, type Stages, type TripTimes } from "./trip";

// The lounger: sunbathing (the spa's poolside, on the beach lounger, which has the spa lounger's profile), and
// reading on it with a book from the buffet's book shelf (the house's book: its genre's look, the house's open-book
// hold and page turn). The shelf's copy is drawn by the stock layer until the hand closes on it and again from the
// frame the hand lets it go.

export const plajSunbathe: MoveDef = { ...poolside, id: "plaj_sunbathe", item: "plaj_lounger", allow: poolside.allow };

export const READ_TRIP: TripTimes = { kind: "plaj_lounger", source: "plaj_book_shelf", core: 2.0, grip: 1.1, pivot: 0.6, budget: 15.0, settle: LOUNGE.sit + LOUNGE.swing + 1.6, leave: LOUNGE.sit + LOUNGE.swing + 1.6 + 0.6, put: 2.2, release: 1.2, slackAt: "source" };

export const READ_LOOP = 9.0;
const FLIPS: [number, number][] = [
  [2.6, 3.8],
  [6.8, 8.0],
];

// The book's place on the shelf: standing on the take board at x, its spine `front` in from the shelf's front.
export function bookSlot(shelf: Spot, size: { h: number; w: number }): { at: Vec3; yaw: number } {
  const B = C.bookShelf;
  const board = B.boards[B.take.board];
  return { at: shelf.model(B.take.x, board + size.h / 2, B.take.front - size.w / 2), yaw: shelf.look };
}

const SHELF = { step: 0.2, slide: 0.14, bowAt: 1.25, bowPer: 1.1 };

function grippedAt(ctx: Ctx, src: Spot): { at: Vec3; grip: Vec3; yaw: number } {
  const look = lookIn(ctx);
  const slot = bookSlot(src, { h: look.size.h, w: look.size.w });
  return { ...slot, grip: add3(slot.at, [0, dropOf(look), 0]) };
}

function sideBook(ctx: Ctx, f: Frame): Vec3 {
  return carrying(ctx, f).hands.R!.p;
}

// At the shelf: `d` the step toward it (0..1), `r` the hand's reach to the book (0..1), `u` the book's way out (0 on
// its slot, 1 slid out, 2 at the side carry). The book is in hand whenever `u` > 0 or `inHand` holds.
function atShelf(ctx: Ctx, src: Spot, t: number, d: number, r: number, u: number, inHand: boolean): Frame {
  const slot = grippedAt(ctx, src);
  const fw = forwardOf(src.look);
  const f = upAt({ x: src.stand.x + fw.x * SHELF.step * smooth(clamp01(d)), y: src.stand.y + fw.y * SHELF.step * smooth(clamp01(d)) }, src.look, t);
  const low = clamp01((SHELF.bowAt - slot.grip[1]) / 0.5) * SHELF.bowPer;
  const reaching = Math.max(clamp01(r), u > 0 ? 1 - clamp01(u - 1) : 0);
  bow(f, low * reaching * 0.6);
  const sf = forwardOf(slot.yaw);
  const out = add3(slot.grip, [-sf.x * SHELF.slide, 0, -sf.y * SHELF.slide]);
  const side = sideBook(ctx, upAt({ x: f.x, y: f.y }, f.heading, t));
  let hand: Vec3;
  if (u <= 0) hand = lerp3(body(f, [-0.2, 0.9 + f.body.hips[1], 0.06]), slot.grip, smooth(clamp01(r)));
  else if (u <= 1) hand = lerp3(slot.grip, out, smooth(u));
  else {
    const q = smooth(u - 1);
    hand = add3(lerp3(out, side, q), [0, 0.06 * Math.sin(Math.PI * q), 0]);
  }
  f.hands.R = grip(hand, { w: 1, elbow: [-0.8, -0.8, -0.2], wrist: [-0.3 + 0.5 * smooth(clamp01(u - 1)), 0, 0] });
  f.look = { p: slot.at, w: 0.7 * (1 - clamp01(u - 1)) };
  if (u > 0 || inHand) f.held = [held(kindsIn(ctx).book, null, 1, { at: add3(hand, [0, -dropOf(lookIn(ctx)), 0]) })];
  return f;
}

// The book the current reading play holds, so the shelf's copy is drawn in its look (station/plaj/stock.ts).
export const SHELF_BOOK: { genre: string | null } = { genre: null };

function takeBook(ctx: Ctx, src: Spot, _s: Spot, lt: number, t: number): Frame {
  SHELF_BOOK.genre = ctx.book?.genre ?? null;
  const T = READ_TRIP;
  const d = sm(lt, 0, 0.35) - sm(lt, 1.5, 1.9);
  const r = sm(lt, 0.35, T.grip);
  const u = lt < T.grip + HANDOVER ? 0 : sm(lt, T.grip + HANDOVER, 1.5) + sm(lt, 1.5, 1.85);
  return atShelf(ctx, src, t, d, r, u, lt >= T.grip);
}

function putBook(ctx: Ctx, src: Spot, _s: Spot, lt: number, t: number): Frame {
  SHELF_BOOK.genre = ctx.book?.genre ?? null;
  const T = READ_TRIP;
  const d = sm(lt, 0, 0.4) - sm(lt, 1.6, 2.1);
  const u = 2 - sm(lt, 0.3, 0.8) - sm(lt, 0.8, T.release - HANDOVER);
  const r = 1 - sm(lt, T.release, 1.7);
  const f = atShelf(ctx, src, t, d, r, lt < T.release ? Math.max(u, 1e-3) : 0, lt < T.release);
  if (lt >= T.release) f.held = [];
  return f;
}

// Reading lying back: the book held up over the chest in both hands, its pages to the face. READING.at is the book's
// centre in the reclined body's own frame (x across, y up, z towards the feet).
export const READING = { at: [0, 1.08, 0.02] as Vec3, head: 0.14 };

function readCentre(f: Frame): Vec3 {
  return body(f, READING.at);
}

function readingOn(ctx: Ctx, s: Spot, t: number, flips = true): Frame {
  const f = reclined(s, t, 0);
  const c = readCentre(f);
  openHands(f, c, 1, lookIn(ctx));
  f.held = bookAt(ctx, c, 1);
  f.body.joints.head[0] += READING.head;
  f.look = { p: c, w: 0.9 };
  let g = f;
  if (flips) for (const span of FLIPS) g = turnPage(g, ctx, c, t, span);
  return g;
}

// From sitting on the lounger's side with the book at the lap (q 0) to lying back reading (q 1): the legs swing up as
// the back lies against the raised backrest, then the book comes up and opens.
function settleBook(ctx: Ctx, s: Spot, q: number, t: number, closing = false): Frame {
  const sit = LOUNGE.sit / READ_TRIP.settle;
  const swing = (LOUNGE.sit + LOUNGE.swing) / READ_TRIP.settle;
  const seat = loungeSeat(s);
  const stand = upAt(s.stand, s.look, t);
  if (q < sit) return carrying(ctx, sitPhase(stand, seat, q / sit, t, true));
  if (q < swing) return carrying(ctx, blend(seated(seat, t), reclined(s, t, 0), smooth((q - sit) / (swing - sit))));
  const k = (q - swing) / (1 - swing);
  const f = reclined(s, t, 0);
  const c = readCentre(f);
  const side = sideBook(ctx, reclined(s, t, 0));
  if (k < 0.55) {
    const hb = smooth(k / 0.55);
    const p = lerp3(side, add3(c, dirToWorld(f.heading, [-0.02, -0.01, 0])), hb);
    f.hands.R = grip(p, { elbow: [-0.8, -1, -0.3], wrist: [-0.7 * hb, 0, 0.4 * hb] });
    const to = add3(c, dirToWorld(f.heading, [0.02, -0.01, 0]));
    const l0 = f.hands.L;
    f.hands.L = l0 ? grip(lerp3(l0.p, to, hb), { elbow: [0.8, -1, -0.3], wrist: [-0.7, 0, -0.4] }) : grip(to, { w: hb, elbow: [0.8, -1, -0.3], wrist: [-0.7, 0, -0.4] });
    f.held = [held(kindsIn(ctx).book, null, 1, { at: lerp3(upright(ctx, p), c, hb), rot: openFrom(hb) })];
    f.look = { p: c, w: 0.9 * hb };
    return f;
  }
  if (q >= 0.999) return readingOn(ctx, s, 0, false);
  const open = sm(k, 0.6, 0.95);
  openHands(f, c, open, lookIn(ctx));
  // Opening, the closed book gives way to its two halves (the house's crossfade). Closing after a stop, held things
  // may only fade: the halves fold shut, and the shut halves become the closed book on the frame they close.
  if (!closing) f.held = bookAt(ctx, c, open);
  else f.held = open > 0 ? halves(ctx, c, 1, 1 - open) : [held(kindsIn(ctx).book, null, 1, { at: c, rot: openFrom(1) })];
  f.look = { p: c, w: 0.9 };
  return f;
}

const READ_STAGES: Stages = {
  take: takeBook,
  wait: (ctx, src, _s, _lt, _slack, t) => carrying(ctx, upAt(src.stand, src.look, t)),
  carry: (ctx, f) => carrying(ctx, f),
  arrive: (ctx, s, _lt, _slack, t) => carrying(ctx, upAt(s.stand, s.look, t)),
  settle: settleBook,
  work: (ctx, s, t) => readingOn(ctx, s, t % READ_LOOP),
  linger: (ctx, s, t) => readingOn(ctx, s, t % READ_LOOP, false),
  leave: (ctx, s, q, t) => settleBook(ctx, s, 1 - q, t, true),
  put: putBook,
};

const LOUNGER_ALLOW = [
  ...(poolside.allow ?? []),
  { body: /^(hand|forearm)\.R$/, part: /^shelf\.(board|books|carcass)/ },
];

export const readLounger: MoveDef = tripMove("read.plaj_lounger", READ_TRIP, "book", READ_LOOP, READ_STAGES, { allow: LOUNGER_ALLOW });

