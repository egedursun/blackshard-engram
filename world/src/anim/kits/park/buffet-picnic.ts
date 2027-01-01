import type { Vec3 } from "../../../character/pose";
import { FLUSH } from "../../../items/kit";
import { headingOf, type Point } from "../../../layout";
import { PARK_PROPS } from "../../../fx/props/park";
import { PARK_DIMS } from "../../../station/park/dims";
import type { Meal } from "../../../items/meals";
import { mealKind } from "../../../fx/props/meals";
import { EAT } from "../salon/multistop";
import { blend, dirToWorld, type Frame, type Held } from "../../frame";
import { bodyRot } from "../../face";
import { floorAt, nearestOf } from "../../spots";
import { add3, body, clamp01, easedWalk, lerp3, pathOf, standing } from "../kit";
import { pivot, sm } from "../salon/common";
import { thighDeep } from "../../fit";
import type { Ctx, Info, MoveDef, Phase } from "../types";
import { PICNIC, PICNIC_STEPS, KIOSK, legsOf, paceOf, picnicMove, timesOf, type BuffetOrder } from "./buffet-plan";
import { CARRY, CUT_BLEND, angleGap, blendInto, carriedOf, carrying, from, homeStages, walkOutFrame, type PlaceCut, outStages, playStages, tripOf, wayEndHeading, wayFrame, wayStartHeading, type Stage } from "./buffet-trip";
import { GROUND, PICNIC_AT, SIT, groundSit, kneelAt, onSpread, placeOf, seatRise, sitOnGround, type Place } from "./buffet-ground";
import { BUNDLE_AT, FOLD_COUNT, PANEL_LIFT, bundleCells, bundleOnGround, edgeSpan, flatCells, foldHeld, freeEdge, panelHeld } from "./buffet-fold";
import { baseFromHandle, basketHeld, buckleOf, bundleHeld, bundleOn, dishIn, handleOf, lidEdge, rel, type BasketState } from "./buffet-kiosk";
import { LID_OPEN, mealHeld, toolsInBasket } from "./buffet-robot";
import { ARM, dishGrip, eatUpright, eatsByHand, pieceAtChest, pieceOnPlate, rightRest } from "./buffet-eat";

const EAT_ARM = ARM.R;

// A world-yaw prop lying at a point.
function held(kind: string, at: Vec3, yaw: number): Held {
  return { kind, hand: null, opacity: 1, at, rot: [0, yaw, 0] };
}

// The picnic: the engram takes the packed basket from the kiosk's counter, carries it by its handle to the picnic
// place and sets it on the grass, unstraps the folded blanket from the lid, kneels at the far side of the place and
// opens the blanket out on the grass fold by fold (buffet-fold.ts), moves the basket onto the blanket and sits down
// cross-legged beside it in the middle of the near half. It takes the meal out onto its lap (a plate or a bowl held
// in the left hand, eaten from with the meal's utensil; food eaten by hand held in the hands, its plate put down
// beside) and eats sitting up. Then it packs up: the meal back in the basket, the basket off the blanket, the blanket
// folded up fold by fold from the side each fold starts on, the bundle strapped back on the lid, and carries the
// basket back to the counter, where the buffet robot takes it back to its rack. Every prop comes from somewhere and
// goes back there.

const PB = PARK_PROPS.bundle;

type Geo = {
  p: Place;
  stand: Point;
  kneel: Point;
  shift: Point;
  open: Point;
  fold: { south: Point; west: Point; near: Point; bundle: Point };
  seat: Point;
  // How much looser the sitter's cross is for its body and build (thighDeep, buffet-ground LOOSE).
  deep: number;
  seatStand: Point;
  basket: Vec3;
  basketOn: Vec3;
  yaw: number;
  plate: Vec3;
  chest: Vec3;
};

const geos = new Map<string, Geo>();

function geoOf(ctx: Ctx): Geo {
  const s = tripOf(ctx).place;
  const key = `${s.id}|${ctx.body ?? "male"}|${ctx.build ?? "medium"}`;
  const hit = geos.get(key);
  if (hit) return hit;
  const p = placeOf(s);
  const A = PICNIC_AT;
  const pt = (v: [number, number]) => p.pt(v[0], v[1]);
  const seat = pt(A.sit);
  const deep = thighDeep(ctx.body, ctx.build);
  const upright = eatSeat({ p, seat, deep }, 0);
  const g: Geo = {
    p,
    stand: s.stand,
    kneel: pt(A.kneel),
    shift: pt(A.shift),
    open: pt(A.open),
    fold: { south: pt(A.fold.south), west: pt(A.fold.west), near: pt(A.fold.near), bundle: pt(A.fold.bundle) },
    seat,
    deep,
    seatStand: p.pt(A.sit[0], A.sit[1] + SIT.ahead),
    basket: p.at(A.basket[0], GROUND.lawn + FLUSH, A.basket[1]),
    basketOn: p.at(A.basketOn[0], GROUND.top + FLUSH, A.basketOn[1]),
    // The basket's front (and the lid's opening edge) toward the sitter, its hinge on the far side.
    yaw: p.east,
    plate: drawn(upright, LAP.plate, deep),
    chest: drawn(upright, LAP.chest, deep),
  };
  geos.set(key, g);
  return g;
}

// Where the meal is held while eating, body-local over the seat: the dish or plate on the lap (in the left hand),
// food eaten by hand held at the chest (in the right). Heights over the seat (the root on the blanket, raised by the
// seat a deeper-thighed body sits on, seatRise).
export const LAP = {
  plate: [0.05, 0.27, 0.27] as Vec3,
  chest: [-0.06, 0.47, 0.25] as Vec3,
};

function drawn(f: Frame, v: Vec3, deep: number): Vec3 {
  return body(f, [v[0], (f.rootY ?? 0) + seatRise(deep) + v[1], v[2]]);
}

const OPEN: BasketState = { lid: 0, bundle: false, buckled: 0 };

const at = (p: Point, h: number, t: number) => standing(p.x, p.y, h, t);

function towards(a: Point, b: Point): number {
  return headingOf(b.x - a.x, b.y - a.y);
}

// The two hands on two points, the left one on whichever is further to the body's left.
function bothHands(f: Frame, a: Vec3, b: Vec3, w = 1, out: boolean | number = false): void {
  const left = body(f, [1, 0, 0]);
  const lx = left[0] - f.x;
  const lz = left[2] - f.y;
  const da = (a[0] - f.x) * lx + (a[2] - f.y) * lz;
  const db = (b[0] - f.x) * lx + (b[2] - f.y) * lz;
  const [L, R] = da > db ? [a, b] : [b, a];
  // Reaching down in front (to the grass) the elbows point out and back, never along the arm.
  const o = typeof out === "number" ? clamp01(out) : out ? 1 : 0;
  f.hands.L = { p: L, w, elbow: lerp3([0.7, -1, -0.2], [1, 0.2, -0.4], o), wrist: [-0.2, 0, -0.4] };
  f.hands.R = { p: R, w, elbow: lerp3([-0.7, -1, -0.2], [-1, 0.2, -0.4], o), wrist: [-0.2, 0, 0.4] };
}

// One hand on a point, the elbow out and down (out and back when reaching low).
function oneHand(f: Frame, side: "L" | "R", p: Vec3, w: number): void {
  const s = side === "L" ? 1 : -1;
  const o = lowness(p[1]);
  f.hands[side] = { p, w, elbow: lerp3([0.7 * s, -1, -0.2], [s, 0.2, -0.4], o), wrist: [-0.2, 0, 0.4 * -s] };
}

function lowness(y: number): number {
  return clamp01((0.5 - y) / 0.3);
}

// The folded blanket held at the chest by its two ends.
function bundleAtChest(f: Frame): { base: Vec3; L: Vec3; R: Vec3 } {
  const base = body(f, [0, 0.98 + f.body.hips[1] * 0.5, 0.3]);
  return { base, ...bundleEnds(base, f.heading) };
}

function bundleEnds(base: Vec3, yaw: number): { L: Vec3; R: Vec3 } {
  const a = dirToWorld(yaw, [PB.w / 2 + 0.012, 0, 0]);
  const y = base[1] + PB.h / 2;
  return { L: [base[0] + a[0], y, base[2] + a[2]], R: [base[0] - a[0], y, base[2] - a[2]] };
}

// The body on whatever it stands, kneels or sits on: the place's mown patch (eased in over its edge, so a step's lead
// foot lands on it while the root is still off it), and the spread blanket's top while `spread`.
function ground(g: Geo, f: Frame, spread: boolean): Frame {
  const local = g.p.local(f.x, f.y);
  const b = g.p.spot.box;
  const half = { x: (b[2] - b[0]) / 2, z: (b[3] - b[1]) / 2 };
  const inside = Math.min(half.x - Math.abs(local.x), half.z - Math.abs(local.z));
  const below = floorAt(f.x, f.y);
  let y = (GROUND.lawn - below) * sm(inside, -PATCH_EASE[0], -PATCH_EASE[1]);
  if (spread) y = Math.max(y, (GROUND.top - below) * onSpread(g.p, f.x, f.y));
  f.rootY = Math.max(f.rootY ?? 0, y);
  return f;
}

const PATCH_EASE = [0.45, 0.05];

function bow(f: Frame, k: number): void {
  f.body.joints.spine[0] += 0.35 * k;
  f.body.joints.chest[0] += 0.2 * k;
  // The head lifts a little to keep the eyes on the hands, within the neck's reach.
  f.body.joints.head[0] -= Math.min(0.25, 0.15 * k);
}

// Bent forward from the kneel as far as the hands' targets ask (low and far, all the way), and leaning toward the
// side they are on.
function bowTo(f: Frame, pts: Vec3[], w: number): void {
  if (!pts.length || w <= 0) return;
  const low = Math.min(...pts.map((p) => p[1]));
  const s = Math.sin(f.heading);
  const c = Math.cos(f.heading);
  const ahead = pts.map((p) => (p[0] - f.x) * s + (p[2] - f.y) * c);
  const right = pts.map((p) => (p[0] - f.x) * -c + (p[2] - f.y) * s);
  const far = Math.max(...ahead.map((a, i) => Math.hypot(a, right[i])));
  bow(f, w * KNEEL_BOW * Math.max(clamp01((0.62 - low) / 0.5) * clamp01(0.7 + far / 1.4), clamp01((far - 0.25) / 0.45) * clamp01((0.9 - low) / 0.3)));
  const side = right.reduce((a, b) => a + b, 0) / right.length;
  const lean = w * SIDE_LEAN * Math.sign(side) * clamp01((Math.abs(side) - 0.12) / 0.3);
  f.body.joints.spine[2] += lean;
  f.body.joints.chest[2] += lean * 0.6;
}

const KNEEL_BOW = 3.2;

// A walk's heading eased in from where the body faced before it (a short walk turns as it starts) to the walk's own
// heading along its path at that moment.
function turnInWalk(f: Frame, from: number, _to: number, q: number): Frame {
  const k = sm(q, 0, 0.35);
  if (k >= 1) return f;
  f.heading = from + angleGap(from, f.heading) * k;
  return f;
}

function lookRound(f: Frame, t: number, w = 1): void {
  const sway = Math.sin((t / 9) * Math.PI * 2) * 0.6;
  const p = body({ ...f, heading: f.heading + sway }, [0, 1.0, 3]);
  f.look = { p, w: 0.45 * w };
}

// The look round the park fades in and out over a quiet pause of any length.
function quiet(u: number, pause: number): number {
  const e = Math.min(1, pause / 2);
  return e <= 0 ? 0 : sm(u, 0, e) * (1 - sm(u, pause - e, pause));
}

// Linear progress through a span (arcOver eases each of its own legs).
function lin(u: number, a: number, b: number): number {
  return clamp01((u - a) / (b - a));
}

// Up out of one place, across and down into another, clear of the basket's walls.
function arcOver(a: Vec3, b: Vec3, k: number, top: number, over?: number): Vec3 {
  // Over `over` (a height to clear) when given, else `top` over the higher end.
  const y = over ?? Math.max(a[1], b[1]) + top;
  const up: Vec3 = [a[0], Math.max(a[1], y), a[2]];
  const down: Vec3 = [b[0], Math.max(b[1], y), b[2]];
  if (k < 0.3) return lerp3(a, up, sm(k, 0, 0.3));
  if (k < 0.7) return lerp3(up, down, sm(k, 0.3, 0.7));
  return lerp3(down, b, sm(k, 0.7, 1));
}

function worldRot(r: Vec3, heading: number): Vec3 {
  return [r[0], r[1] + heading, r[2]];
}

// A world-yaw held prop moved from one pose to another along an arc.
function moved(a: Held, b: { kind: string; at: Vec3; rot: Vec3 }, q: number, top: number, over?: number): Held {
  const ra = a.rot ?? [0, 0, 0];
  const rb = b.rot;
  const k = sm(q, 0.2, 0.8);
  return { kind: b.kind, hand: null, opacity: 1, at: arcOver(a.at!, b.at, q, top, over), rot: [ra[0] + (rb[0] - ra[0]) * k, ra[1] + angleGap(ra[1], rb[1]) * k, ra[2] + (rb[2] - ra[2]) * k] };
}

// The dish's rim on the side toward a point (the right shoulder), where the right hand takes it.
function rimToward(base: Vec3, to: Vec3): Vec3 {
  const dx = to[0] - base[0];
  const dz = to[2] - base[2];
  const n = Math.hypot(dx, dz) || 1;
  return [base[0] + (dx / n) * DISH_RIM, base[1] + 0.035, base[2] + (dz / n) * DISH_RIM];
}

const DISH_RIM = 0.11;

// The lid is held by its edge up to this opening angle (the arm's comfortable reach over the basket).
const LID_HOLD = 1.0;

// The right hand from where the seated body rests it (on the knee) to a target and back, `k` of the way there; the
// body leans toward the basket at its right as the hand goes out to it.
function reachR(f: Frame, target: Vec3, k: number): void {
  const rest = f.hands.R!;
  const p = lerp3(rest.p, target, clamp01(k));
  f.hands.R = { ...rest, p, w: 1 };
  const ahead = (p[0] - f.x) * Math.sin(f.heading) + (p[2] - f.y) * Math.cos(f.heading);
  f.body.joints.spine[0] += REACH_LEAN * clamp01((ahead - 0.12) / 0.15) * clamp01((0.3 - p[1]) / 0.15);
  const right = (p[0] - f.x) * -Math.cos(f.heading) + (p[2] - f.y) * Math.sin(f.heading);
  const lean = SIDE_LEAN * clamp01((right - 0.2) / 0.3);
  f.body.joints.spine[2] += lean;
  f.body.joints.chest[2] += lean * 0.6;
}

const REACH_LEAN = 0.35;
const SIDE_LEAN = 0.35;

// Kneeling at the basket on the grass, leaning over it to reach it.
function atBasket(g: Geo, depth: number, t: number): Frame {
  const f = kneelAt(g.kneel, g.p.west, depth, t);
  bow(f, BASKET_BOW * depth);
  return ground(g, f, false);
}

const BASKET_BOW = 2.4;

// --- the place: what lies where at a moment ---------------------------------------------------------------------

// The basket at a base with its state, the blanket's props, and whatever else lies about (all world-yaw).
function scene(g: Geo, base: Vec3 | null, b: BasketState | null, blanket: Held[], more: Held[] = []): Held[] {
  return [...(b && base ? basketHeld(base, g.yaw, b) : []), ...blanket, ...more];
}

// The packed basket's contents (the meal and its cutlery) at a base.
function inside(m: Meal, g: Geo, base: Vec3): Held[] {
  return [...mealHeld(m, dishIn(base, g.yaw), g.yaw), ...toolsInBasket(m, base, g.yaw)];
}

const SPREAD = (g: Geo) => [panelHeld(g.p)];

// --- walking between the places to kneel ----------------------------------------------------------------------------

type Go = { from: Point; via?: Point[]; to: Point; h0: number; h1: number; rise: boolean; kneel: boolean; spread: boolean };

// Up from a kneel (if `rise`), along the way, round to the end heading, down to a kneel (if `kneel`), in `dur`.
function goFrame(g: Geo, w: Go, dur: number, u: number): Frame {
  const R = w.rise ? GO.rise : 0;
  const K = w.kneel ? GO.kneel : 0;
  const pts = [w.from, ...(w.via ?? []), w.to];
  const path = pathOf(pts);
  const last = pts.length >= 2 ? towards(pts[pts.length - 2], pts[pts.length - 1]) : w.h1;
  const first = towards(pts[0], pts[1]);
  const T = Math.abs(angleGap(last, w.h1)) > 0.05 ? GO.turn : 0;
  const W = dur - R - K - T;
  let f: Frame;
  if (u < R) f = kneelAt(w.from, w.h0, 1 - sm(u, 0, R), u);
  else if (u < R + W) f = turnInWalk(easedWalk(path, (u - R) / W, W, u, last), w.h0, first, (u - R) / W);
  else if (u < R + W + T) f = pivot(at(w.to, last, u), last, w.h1, (u - R - W) / T);
  else f = kneelAt(w.to, w.h1, w.kneel ? sm(u, R + W + T, dur) : 0, u);
  return ground(g, f, w.spread);
}

const GO = { rise: 0.7, kneel: 0.7, turn: 0.6 };

// --- the blanket folding and opening ------------------------------------------------------------------------------

type FoldHands = { both: boolean; side?: "L" | "R"; centre: number; spread: number; release: number; inset?: number };

// One fold done (`open` false: from flat to folded over, by its free edge where it lies flat) or undone (`open`
// true: from folded to flat, by its free edge on top of the fold), kneeling at `spot` facing `heading`. The hands take
// the edge, lift it over to `release` (the angle turned when they let go) and the cloth falls the rest of the way.
function foldFrame(g: Geo, k: number, open: boolean, spot: Point, heading: number, hands: FoldHands, dur: number, u: number, more: (f: Frame) => Held[]): Frame {
  // Folding up from spread, the panel fades into the cells while the hands take the edge (laid 1 mm over them).
  const fromPanel = !open && k === 0 ? sm(u, 0, dur * FOLD_T.grab) : 1;
  const a = turned(u, dur, hands.release);
  const phi = open ? Math.PI - a : a;
  const f = kneelAt(spot, heading, 1, u);
  // The hands follow the edge until they let it go, then stay where they let it go as they come off it.
  const held = Math.min(a, hands.release);
  const pts = freeEdge(g.p, k, open ? Math.PI - held : held, hands.centre, hands.spread, open ? "folded" : "flat", hands.inset);
  const grab = sm(u, 0, dur * FOLD_T.grab);
  const let_go = sm(u, dur * FOLD_T.lift, dur * FOLD_T.free);
  const w = grab * (1 - let_go);
  // The hands come off the cloth upward as they let it go.
  const lifted = pts.map((p) => add3(p, [0, 0.06 * let_go, 0])) as [Vec3, Vec3];
  if (hands.both) bothHands(f, lifted[0], lifted[1], w, lowness(Math.min(lifted[0][1], lifted[1][1])));
  else oneHand(f, hands.side ?? "R", lifted[0], w);
  bowTo(f, hands.both ? lifted : [lifted[0]], w);
  f.look = { p: pts[0], w: 0.5 };
  const cloth = fromPanel < 1 ? [...foldHeld(g.p, k, phi, fromPanel), panelHeld(g.p, 1 - fromPanel, PANEL_LIFT)] : foldHeld(g.p, k, phi);
  f.held = rel([...cloth, ...more(f)], f.heading);
  return ground(g, f, false);
}

// The share of the stage the hands take to reach the edge, lift it until, and are off the cloth by; the cloth lands
// at `fall`.
const FOLD_T = { grab: 0.25, lift: 0.6, free: 0.9, fall: 0.95 };

// The angle turned so far: still while the hands take the edge, lifted over to `release`, then falling the rest with
// growing speed (from rest at the release), landing at the stage's `fall` share.
function turned(u: number, dur: number, release: number): number {
  const q = u / dur;
  if (q < FOLD_T.grab) return 0;
  if (q < FOLD_T.lift) return release * sm(q, FOLD_T.grab, FOLD_T.lift);
  const f = clamp01((q - FOLD_T.lift) / (FOLD_T.fall - FOLD_T.lift));
  return release + (Math.PI - release) * f * f;
}

// The hands on each fold: centred on the free edge's middle or toward the kneeler, the release angle the arms reach.
// Opening is the folds undone in reverse (u1 undoes fold 4, u5 fold 0); closing does them in order.
function openHands(k: number): FoldHands {
  const [a, b] = edgeSpan(k);
  const mid = (a + b) / 2;
  if (k === 0) return { both: true, centre: PICNIC_AT.open[0], spread: 0.34, release: 0.8 };
  if (k === 1) return { both: false, side: "L", centre: Math.max(a + 0.08, -0.22), spread: 0, release: 1.35, inset: 0.07 };
  if (k === 2) return { both: false, side: "R", centre: Math.max(a + 0.08, -0.22), spread: 0, release: 1.5 };
  // The far small fold (u2) is let go before upright: past it the edge is beyond the kneeler's reach.
  return { both: true, centre: mid, spread: 0.26, release: k === 3 ? 0.95 : 1.75 };
}

function closeHands(k: number): FoldHands {
  const [a, b] = edgeSpan(k);
  const mid = (a + b) / 2;
  if (k === 0) return { both: true, centre: PICNIC_AT.fold.south[0], spread: 0.34, release: 0.85 };
  if (k === 1) return { both: true, centre: PICNIC_AT.fold.west[1], spread: 0.34, release: 0.95 };
  if (k === 2) return { both: false, side: "R", centre: Math.min(b - 0.1, 0.22), spread: 0, release: 1.75 };
  return { both: true, centre: mid, spread: 0.26, release: 1.75 };
}

// --- the enter at the place -----------------------------------------------------------------------------------------

type Named = Stage & { name: string };

function placeStages(m: Meal, ctx: Ctx, pause: number): Named[] {
  const g = geoOf(ctx);
  const E = PICNIC_STEPS.enter;
  const c = carriedOf({ kind: "picnic", meal: m });
  const { west, north, south } = g.p;
  const grip = handleOf(g.basket, g.yaw);
  const packed = (st: BasketState) => [...inside(m, g, g.basket), ...basketHeld(g.basket, g.yaw, st)];
  const onGrass = () => packed(OPEN);
  const onBlanket = (st: BasketState = OPEN) => scene(g, g.basketOn, st, SPREAD(g), inside(m, g, g.basketOn));
  const seated = (t: number) => groundSit(g.seat, south, t, SIT.lean, g.deep);
  const open = (k: number) => FOLD_COUNT - k;
  const unfold = (name: string, k: number): Named => ({
    name,
    dur: E[name as keyof typeof E],
    frame: (u) => foldFrame(g, k, true, g.open, south, openHands(k), E[name as keyof typeof E], u, () => onGrass()),
  });
  return [
    {
      name: "toBasket",
      dur: E.toBasket,
      frame: (u) => carrying(ground(g, easedWalk(pathOf([g.stand, g.kneel]), u / E.toBasket, E.toBasket, u, west), false), c),
    },
    {
      // Kneel and set the basket on the grass, the hand on its handle until it stands.
      name: "set",
      dur: E.set,
      frame: (u) => {
        const f = atBasket(g, sm(u, 0, E.set * 0.55), u);
        const put = E.set * 0.75;
        if (u < put) {
          const fromP = c.hand(f);
          const p = lerp3(fromP, grip, sm(u, E.set * 0.15, put));
          const yaw = c.yaw(west) + angleGap(c.yaw(west), g.yaw) * sm(u, 0, put * 0.8);
          f.hands.R = { p, w: 1, elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
          f.held = rel(c.at(p, yaw), f.heading);
          return f;
        }
        f.hands.R = { p: add3(grip, [0, 0.03 * sm(u, put, E.set), 0]), w: 1 - sm(u, put, E.set), elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
        f.held = rel(packed({ lid: 0, bundle: true, buckled: 1 }), f.heading);
        return f;
      },
    },
    {
      // Both hands to the buckles; they open and the straps fall open on the lid.
      name: "unstrap",
      dur: E.unstrap,
      frame: (u) => {
        const f = atBasket(g, 1, u);
        const a = buckleOf(g.basket, g.yaw, 1);
        const b = buckleOf(g.basket, g.yaw, -1);
        const pull = sm(u, E.unstrap * 0.45, E.unstrap * 0.7);
        bothHands(f, add3(a, [0, 0.01 + 0.03 * pull, 0]), add3(b, [0, 0.01 + 0.03 * pull, 0]), sm(u, 0, E.unstrap * 0.3));
        f.look = { p: bundleOn(g.basket, g.yaw), w: 0.6 };
        f.held = rel(packed({ lid: 0, bundle: true, buckled: 1 - sm(u, E.unstrap * 0.5, E.unstrap * 0.6) }), f.heading);
        return f;
      },
    },
    {
      // The bundle off the lid by its two ends, up to the chest as the engram stands.
      name: "lift",
      dur: E.lift,
      frame: (u) => {
        const rise = sm(u, E.lift * 0.35, E.lift);
        const f = atBasket(g, 1 - rise, u);
        const on = bundleOn(g.basket, g.yaw);
        const lid = bundleEnds(on, g.yaw);
        const chest = bundleAtChest(f);
        const q = sm(u, E.lift * 0.25, E.lift);
        // From the buckles (where the unstrapping left them) to the bundle's ends, then up with it.
        const a = add3(buckleOf(g.basket, g.yaw, 1), [0, 0.04, 0]);
        const b = add3(buckleOf(g.basket, g.yaw, -1), [0, 0.04, 0]);
        const r = sm(u, 0, E.lift * 0.22);
        const near = (p: Vec3) => (Math.hypot(p[0] - a[0], p[2] - a[2]) < Math.hypot(p[0] - b[0], p[2] - b[2]) ? a : b);
        // The bundle is square to the body (its two ends in the hands); on the lid it lay square to the basket, which
        // faces the kneeler, so the two yaws differ by a half turn the bundle's shape does not show.
        const yaw = f.heading;
        const base = lerp3(on, chest.base, q);
        const ends = bundleEnds(base, yaw);
        const L = q > 0 ? ends.L : lerp3(near(lid.L), lid.L, r);
        const R = q > 0 ? ends.R : lerp3(near(lid.R), lid.R, r);
        bothHands(f, L, R, 1);
        f.held = rel([...basketHeld(g.basket, g.yaw, OPEN), ...inside(m, g, g.basket), bundleHeld(base, yaw)], f.heading);
        return f;
      },
    },
    {
      // Round the place to its far side, the bundle at the chest.
      name: "toOpen",
      dur: E.toOpen,
      frame: (u) => {
        const f = goFrame(g, { from: g.kneel, to: g.open, h0: west, h1: south, rise: false, kneel: false, spread: false }, E.toOpen, u);
        const chest = bundleAtChest(f);
        bothHands(f, chest.L, chest.R);
        f.held = rel([...onGrass(), bundleHeld(chest.base, f.heading)], f.heading);
        return f;
      },
    },
    {
      // Kneel and lay the bundle on the grass at the blanket's far edge; it is the blanket folded, ready to open.
      name: "place",
      dur: E.place,
      frame: (u) => placeFrame(g, E.place, u, onGrass()),
    },
    unfold("u1", open(1)),
    unfold("u2", open(2)),
    unfold("u3", open(3)),
    unfold("u4", open(4)),
    unfold("u5", open(5)),
    {
      // The cloth settles flat: the last fold's cells are the spread blanket.
      name: "smooth",
      dur: E.smooth,
      frame: (u) => smoothFrame(g, E.smooth, u, onGrass()),
    },
    {
      // Up, across the blanket to the basket's side on the grass, facing it.
      name: "toShift",
      dur: E.toShift,
      frame: (u) => {
        const f = goFrame(g, { from: g.open, to: g.shift, h0: south, h1: north, rise: true, kneel: true, spread: true }, E.toShift, u);
        f.held = rel(scene(g, null, null, SPREAD(g), onGrass()), f.heading);
        return f;
      },
    },
    {
      // The basket by its handle from the grass onto the blanket.
      name: "shift",
      dur: E.shift,
      frame: (u) => shiftFrame(m, g, E.shift, u, true),
    },
    {
      // Up, onto the blanket to the place to sit, and round to face the view.
      name: "toSeat",
      dur: E.toSeat,
      frame: (u) => {
        const f = goFrame(g, { from: g.shift, to: g.seatStand, h0: north, h1: south, rise: true, kneel: false, spread: true }, E.toSeat, u);
        f.held = rel(onBlanket(), f.heading);
        return f;
      },
    },
    {
      name: "sit",
      dur: E.sit + pause,
      frame: (u) => {
        if (u >= E.sit) {
          // A quiet while on the blanket, looking round the park; it takes up whatever the way did not use.
          const f = seated(u);
          lookRound(f, u - E.sit, quiet(u - E.sit, pause));
          f.held = rel(onBlanket(), f.heading);
          return f;
        }
        const f = sitOnGround(ground(g, at(g.seatStand, south, u), true), g.seat.x, g.seat.y, south, u / E.sit, u, SIT.lean * sm(u, E.sit * 0.6, E.sit), g.deep);
        f.held = rel(onBlanket(), f.heading);
        return f;
      },
    },
    {
      name: "open",
      dur: E.open,
      frame: (u) => {
        const f = seated(u);
        // Lifted by its edge past upright, the lid falls open on its own; the hand lets it go there.
        const lid = LID_OPEN * sm(u, E.open * 0.3, E.open * 0.85);
        reachR(f, lidEdge(g.basketOn, g.yaw, Math.min(lid, LID_HOLD)), sm(u, 0, E.open * 0.3) * (1 - sm(lid, LID_HOLD * 0.8, LID_OPEN)));
        f.look = { p: g.basketOn, w: 0.5 };
        f.held = rel(onBlanket({ ...OPEN, lid }), f.heading);
        return f;
      },
    },
    {
      // The meal out of the basket by its rim with the right hand, onto the lap, where the left hand takes it.
      name: "dish",
      dur: E.dish,
      frame: (u) => dishFrame(m, g, E.dish, u, true),
    },
    {
      // The utensil out of the basket into the dish (or, for food eaten by hand, the plate put down at the left knee
      // and the food taken up in the hands).
      name: "tools",
      dur: E.tools,
      frame: (u) => toolsFrame(m, g, E.tools, u, true),
    },
    {
      // Sitting up to eat.
      name: "settle",
      dur: E.settle,
      frame: (u) => {
        const k = sm(u, 0, E.settle);
        const f = eatUpright(m, blend(seated(u), eatSeat(g, u), k), 0, g.plate, g.chest);
        f.held = [...f.held, ...rel(scene(g, g.basketOn, { ...OPEN, lid: LID_OPEN }, SPREAD(g), toolsLeft(m, g)), f.heading)];
        return f;
      },
    },
  ];
}

// The cutlery left in the basket while eating: a knife-and-fork meal is eaten with the fork alone on the lap.
function toolsLeft(m: Meal, g: Geo): Held[] {
  return toolsInBasket(m, g.basketOn, g.yaw).slice(eatsByHand(m) ? 0 : 1);
}

// Kneeling at the far edge: the bundle from the chest to the grass, then it fades into the folded blanket's cells.
function placeFrame(g: Geo, D: number, u: number, more: Held[]): Frame {
  const f = kneelAt(g.open, g.p.south, sm(u, 0, D * 0.45), u);
  const chest = bundleAtChest(f);
  const ground_ = bundleOnGround(g.p);
  const q = sm(u, D * 0.2, D * 0.65);
  const base = lerp3(chest.base, ground_, q);
  const ends = bundleEnds(base, g.p.south);
  const w = 1 - sm(u, D * 0.65, D * 0.85);
  const off = sm(u, D * 0.65, D * 0.85) * 0.05;
  bothHands(f, add3(ends.L, [0, off, 0]), add3(ends.R, [0, off, 0]), w, lowness(base[1]));
  bowTo(f, [ends.L, ends.R], w);
  const fade = sm(u, D * 0.7, D);
  const out: Held[] = [...more];
  if (fade < 1) out.push(bundleHeld(base, g.p.south, 0, 1 - fade));
  if (fade > 0) out.push(...bundleCells(g.p, fade));
  f.look = { p: base, w: 0.5 };
  f.held = rel(out, f.heading);
  return ground(g, f, false);
}

// The opened blanket's cells fade into the spread panel (laid 1 mm over them while both show, then down on its
// place), the hands smoothing it.
function smoothFrame(g: Geo, D: number, u: number, more: Held[]): Frame {
  const f = kneelAt(g.open, g.p.south, 1, u);
  const fade = sm(u, 0, D * 0.6);
  const lift = PANEL_LIFT * (1 - sm(u, D * 0.65, D * 0.9));
  const out: Held[] = [...more];
  if (fade < 1) out.push(...flatCells(g.p, 1 - fade));
  out.push(panelHeld(g.p, fade, lift));
  // A hand's pat at the near corner of the cloth as it settles.
  const near = g.p.at(PICNIC_AT.open[0], GROUND.top + 0.012, PICNIC_AT.blanket.z0 + 0.08);
  const w = Math.sin(Math.PI * clamp01(u / D)) * 0.9;
  oneHand(f, "L", near, w);
  bowTo(f, [near], w);
  f.held = rel(out, f.heading);
  return ground(g, f, false);
}

// Kneeling south of the two basket places: the basket by its handle from the grass to the blanket (`on`), or back.
function shiftFrame(m: Meal, g: Geo, D: number, u: number, on: boolean): Frame {
  const f = kneelAt(g.shift, g.p.north, 1, u);
  const [a, b] = on ? [g.basket, g.basketOn] : [g.basketOn, g.basket];
  const q = lin(u, D * 0.3, D * 0.75);
  const base = arcOver(a, b, q, 0.06);
  const hand = handleOf(base, g.yaw);
  const reach = sm(u, 0, D * 0.3) * (1 - sm(u, D * 0.78, D));
  const rest = body(f, [-0.2, 0.55, 0.2]);
  const p = q > 0 && q < 1 ? hand : lerp3(rest, hand, reach);
  const w = Math.max(reach, q > 0 && q < 1 ? 1 : 0);
  f.hands.R = { p, w, elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
  bowTo(f, [p], w);
  f.look = { p: base, w: 0.5 };
  const spread = SPREAD(g);
  f.held = rel(scene(g, base, OPEN, spread, inside(m, g, base)), f.heading);
  return ground(g, f, false);
}

// Seated: the meal from the basket to the lap (`out`) or back. The right hand takes the dish by its rim; on the lap
// the left hand takes its left edge. For food eaten by hand the plate comes with the food on it.
function dishFrame(m: Meal, g: Geo, D: number, u: number, out: boolean): Frame {
  const south = g.p.south;
  const f = groundSit(g.seat, south, u, SIT.lean, g.deep);
  const v = out ? u : D - u;
  const q = lin(v, D * 0.2, D * 0.7);
  const fromP = dishIn(g.basketOn, g.yaw);
  const base = arcOver(fromP, g.plate, q, 0.08);
  const yaw = g.yaw + angleGap(g.yaw, south) * sm(v, D * 0.3, D * 0.65);
  const rim = rimToward(base, body(f, [-0.18, 0, 0]));
  // The right hand holds it out of the basket and to the lap; there the left hand takes it and the right lets go.
  const wR = sm(v, 0, D * 0.2) * (1 - sm(v, D * 0.8, D));
  reachR(f, v < D * 0.2 ? rimToward(fromP, body(f, [-0.18, 0, 0])) : rim, wR);
  const wL = sm(v, D * 0.6, D * 0.75);
  if (wL > 0) {
    const restL = f.hands.L!.p;
    f.hands.L = { p: lerp3(restL, dishGrip(m, { heading: south }, g.plate), wL), w: 1, elbow: [0.9, -1, -0.1], wrist: [0.4, 0, -0.5] };
  }
  f.look = { p: base, w: 0.6 };
  f.held = rel(scene(g, g.basketOn, { ...OPEN, lid: LID_OPEN }, SPREAD(g), [...mealHeld(m, base, yaw), ...toolsInBasket(m, g.basketOn, g.yaw)]), f.heading);
  return f;
}

// Seated with the dish on the lap: the utensil from the basket into the dish (`out`) or back; for food eaten by hand,
// the plate down at the left knee and the food up into the hands, or back.
function toolsFrame(m: Meal, g: Geo, D: number, u: number, out: boolean): Frame {
  const south = g.p.south;
  const f = groundSit(g.seat, south, u, SIT.lean, g.deep);
  const v = out ? u : D - u;
  const lap = { p: dishGrip(m, { heading: south }, g.plate), w: 1, elbow: [0.9, -1, -0.1] as Vec3, wrist: [0.4, 0, -0.5] as Vec3 };
  const basket = scene(g, g.basketOn, { ...OPEN, lid: LID_OPEN }, SPREAD(g));
  if (eatsByHand(m)) {
    // The right hand takes the food off the plate on the lap and up to the chest.
    const take = sm(v, 0, D * 0.35);
    const up = sm(v, D * 0.35, D * 0.9);
    const on = pieceOnPlate(m, f, g.plate);
    const top = pieceAtChest(m, f, g.chest);
    const h = { ...on, at: lerp3(on.at, top.at, up), grip: lerp3(on.grip, top.grip, up), quat: on.quat.clone().slerp(top.quat, up) };
    reachR(f, h.grip, take);
    armR(f, up);
    f.hands.L = lap;
    f.look = { p: h.at, w: 0.6 };
    f.held = rel([...basket, held(mealKind(m, "rest"), g.plate, south)], f.heading);
    f.held.push({ kind: mealKind(m, "piece"), hand: null, opacity: 1, at: h.at, rot: bodyRot(h, f.heading) });
    return f;
  }
  const inB = toolsInBasket(m, g.basketOn, g.yaw);
  const rest = rightRest(m)(f, g.plate, 0);
  const q = lin(v, D * 0.2, D * 0.85);
  // Lifted just clear of the basket's rim, across, and up into the hand's eating hold over the dish.
  const tool = moved(inB[0], { kind: inB[0].kind, at: rest.at, rot: worldRot(bodyRot(rest, south), south) }, q, 0, g.basketOn[1] + PARK_DIMS.basket.h + 0.05);
  const w = sm(v, 0, D * 0.25);
  // The hand on the tool as it lies in the basket, then round to the grip it eats with as the tool comes over.
  const off = lerp3([0, 0.02, 0], [rest.grip[0] - rest.at[0], rest.grip[1] - rest.at[1], rest.grip[2] - rest.at[2]], sm(q, 0, 1));
  reachR(f, add3(tool.at!, off), w);
  armR(f, sm(q, 0.7, 1));
  f.hands.L = lap;
  f.look = { p: tool.at!, w: 0.6 };
  f.held = rel([...basket, ...mealHeld(m, g.plate, south), tool, ...inB.slice(1)], f.heading);
  return f;
}

// The right arm's elbow and wrist from the seated rest (the hand on the knee) to the eating arm's, `k` of the way.
// The elbow turns from pointing back to pointing out and down by way of pointing out, never along the arm.
function armR(f: Frame, k: number): void {
  const h = f.hands.R!;
  const a = h.elbow ?? EAT_ARM.elbow;
  const elbow = k < 0.5 ? lerp3(a, ARM_MID, k * 2) : lerp3(ARM_MID, EAT_ARM.elbow, k * 2 - 1);
  f.hands.R = { ...h, elbow, wrist: lerp3(h.wrist ?? EAT_ARM.wrist, EAT_ARM.wrist, k) };
}

const ARM_MID: Vec3 = [-1, -0.5, -0.5];

// Eating sitting up on the blanket: the back as near upright as at the dining table (the posture the house eats in).
function eatSeat(g: Pick<Geo, "p" | "seat" | "deep">, t: number): Frame {
  return groundSit(g.seat, g.p.south, t, UPRIGHT, g.deep);
}

// The forward lean while eating, over groundSit's own: the trunk within the dining table's seated eating posture.
export const UPRIGHT = -0.06;

// The middle of the house's bite (EAT.bite: up from 0.2 s, down from 1.9 s over 0.4 s).
const BITE_MID = (EAT.bite[0] + EAT.bite[1] + EAT.bite[2]) / 2;

// --- the exit at the place --------------------------------------------------------------------------------------

function packStages(m: Meal, ctx: Ctx, pause: number, info: Info): Named[] {
  const g = geoOf(ctx);
  const X = PICNIC_STEPS.exit;
  const c = carriedOf({ kind: "picnic", meal: m });
  const { west, north, east, south } = g.p;
  const grip = handleOf(g.basket, g.yaw);
  const stopAt = info.stopped?.phase === "loop" ? info.stopped.t : 0;
  const lidOpen = { ...OPEN, lid: LID_OPEN };
  const packedAt = (base: Vec3, st: BasketState) => [...basketHeld(base, g.yaw, st), ...inside(m, g, base)];
  const onGrass = () => packedAt(g.basket, OPEN);
  const F = PICNIC_AT.fold;
  const fold = (name: string, k: number, spot: Point, heading: number): Named => ({
    name,
    dur: X[name as keyof typeof X],
    frame: (u) => foldFrame(g, k, false, spot, heading, closeHands(k), X[name as keyof typeof X], u, () => onGrass()),
  });
  void F;
  return [
    {
      // The bite under way plays back to the rest, and the body leans back to its sitting.
      name: "down",
      dur: X.down,
      frame: (u) => {
        // Before the bite's middle it plays back to its start; past it, it plays on to the cycle's rest.
        const L = PICNIC_STEPS.loop;
        const k = sm(u, 0, X.down * 0.75);
        const t = stopAt > BITE_MID ? stopAt + (L - stopAt) * k : stopAt * (1 - k);
        const e = eatUpright(m, eatSeat(g, u), t, g.plate, g.chest);
        const f = blend(e, groundSit(g.seat, south, u, SIT.lean, g.deep), sm(u, X.down * 0.5, X.down));
        f.hands = e.hands;
        f.held = [...e.held, ...rel(scene(g, g.basketOn, lidOpen, SPREAD(g), toolsLeft(m, g)), f.heading)];
        return f;
      },
    },
    { name: "tools", dur: X.tools, frame: (u) => toolsFrame(m, g, X.tools, u, false) },
    { name: "dish", dur: X.dish, frame: (u) => dishFrame(m, g, X.dish, u, false) },
    {
      name: "close",
      dur: X.close,
      frame: (u) => {
        const f = groundSit(g.seat, south, u, SIT.lean, g.deep);
        // The hand meets the lid as it is tipped back past upright and lays it shut.
        const lid = LID_OPEN * (1 - sm(u, X.close * 0.2, X.close * 0.85));
        reachR(f, lidEdge(g.basketOn, g.yaw, Math.min(lid, LID_HOLD)), sm(lid, LID_OPEN, LID_HOLD * 0.8) * (1 - sm(u, X.close * 0.85, X.close)));
        f.held = rel(scene(g, null, null, SPREAD(g), packedAt(g.basketOn, { ...OPEN, lid })), f.heading);
        return f;
      },
    },
    {
      name: "pause",
      dur: pause,
      frame: (u) => {
        const f = groundSit(g.seat, south, u, SIT.lean, g.deep);
        lookRound(f, u, quiet(u, pause));
        f.held = rel(scene(g, null, null, SPREAD(g), packedAt(g.basketOn, OPEN)), f.heading);
        return f;
      },
    },
    {
      name: "rise",
      dur: X.rise,
      frame: (u) => {
        const f = sitOnGround(ground(g, at(g.seatStand, south, u), true), g.seat.x, g.seat.y, south, 1 - u / X.rise, u, SIT.lean, g.deep);
        f.held = rel(scene(g, null, null, SPREAD(g), packedAt(g.basketOn, OPEN)), f.heading);
        return f;
      },
    },
    {
      // Off the blanket to the basket's side, facing it.
      name: "toShift",
      dur: X.toShift,
      frame: (u) => {
        const f = goFrame(g, { from: g.seatStand, to: g.shift, h0: south, h1: north, rise: false, kneel: true, spread: true }, X.toShift, u);
        f.held = rel(scene(g, null, null, SPREAD(g), packedAt(g.basketOn, OPEN)), f.heading);
        return f;
      },
    },
    // The basket by its handle off the blanket onto the grass.
    { name: "shift", dur: X.shift, frame: (u) => shiftFrame(m, g, X.shift, u, false) },
    {
      // To the blanket's near edge, to fold its near half over.
      name: "toSouth",
      dur: X.toSouth,
      frame: (u) => {
        const f = goFrame(g, { from: g.shift, to: g.fold.south, h0: north, h1: north, rise: true, kneel: true, spread: true }, X.toSouth, u);
        f.held = rel(scene(g, null, null, SPREAD(g), onGrass()), f.heading);
        return f;
      },
    },
    fold("f1", 0, g.fold.south, north),
    {
      // Round to its west edge, clear of the basket.
      name: "toWest",
      dur: X.toWest,
      frame: (u) => {
        const f = goFrame(g, { from: g.fold.south, via: [g.p.pt(-0.4, 0.62)], to: g.fold.west, h0: north, h1: east, rise: true, kneel: true, spread: false }, X.toWest, u);
        f.held = rel([...foldHeld(g.p, 1, 0), ...onGrass()], f.heading);
        return f;
      },
    },
    fold("f2", 1, g.fold.west, east),
    {
      // Back round to the near side of the folded square.
      name: "toNear",
      dur: X.toNear,
      frame: (u) => {
        const f = goFrame(g, { from: g.fold.west, via: [g.p.pt(-0.3, 0.55), g.p.pt(0.2, 0.62)], to: g.fold.near, h0: east, h1: north, rise: true, kneel: true, spread: false }, X.toNear, u);
        f.held = rel([...foldHeld(g.p, 2, 0), ...onGrass()], f.heading);
        return f;
      },
    },
    fold("f3", 2, g.fold.near, north),
    fold("f4", 3, g.fold.near, north),
    fold("f5", 4, g.fold.near, north),
    {
      // A step closer to the folded bundle.
      name: "toBundle",
      dur: X.toBundle,
      frame: (u) => {
        const f = goFrame(g, { from: g.fold.near, to: g.fold.bundle, h0: north, h1: north, rise: true, kneel: true, spread: false }, X.toBundle, u);
        f.held = rel([...bundleCells(g.p), ...onGrass()], f.heading);
        return f;
      },
    },
    {
      // The folded cells are the bundle; taken up by its ends to the chest as the engram stands.
      name: "gather",
      dur: X.gather,
      frame: (u) => {
        const D = X.gather;
        const rise = sm(u, D * 0.6, D);
        const f = kneelAt(g.fold.bundle, north, 1 - rise, u);
        const fade = sm(u, 0, D * 0.3);
        const ground_ = bundleOnGround(g.p);
        const chest = bundleAtChest(f);
        const q = sm(u, D * 0.35, D * 0.7);
        const base = lerp3(ground_, chest.base, q);
        const ends = bundleEnds(base, north);
        const w = sm(u, D * 0.1, D * 0.4);
        const rest = { L: body(f, [0.22, 0.6, 0.2]), R: body(f, [-0.22, 0.6, 0.2]) };
        bothHands(f, lerp3(rest.L, ends.L, w), lerp3(rest.R, ends.R, w), w, lowness(base[1]));
        bowTo(f, [ends.L, ends.R], w * (1 - q));
        const out: Held[] = [...onGrass()];
        if (fade < 1) out.push(...bundleCells(g.p, 1 - fade));
        if (fade > 0) out.push(bundleHeld(base, north, 0, fade));
        f.held = rel(out, f.heading);
        return ground(g, f, false);
      },
    },
    {
      name: "toStrap",
      dur: X.toStrap,
      frame: (u) => {
        const f = goFrame(g, { from: g.fold.bundle, to: g.kneel, h0: north, h1: west, rise: false, kneel: false, spread: false }, X.toStrap, u);
        const chest = bundleAtChest(f);
        bothHands(f, chest.L, chest.R);
        f.held = rel([...onGrass(), bundleHeld(chest.base, f.heading)], f.heading);
        return f;
      },
    },
    {
      // Kneel, lay the bundle on the lid, buckle both straps over it.
      name: "strap",
      dur: X.strap,
      frame: (u) => {
        const f = atBasket(g, sm(u, 0, X.strap * 0.35), u);
        const on = bundleOn(g.basket, g.yaw);
        const chest = bundleAtChest(f);
        const q = sm(u, 0, X.strap * 0.4);
        const lid = bundleEnds(on, g.yaw);
        const buckled = sm(u, X.strap * 0.7, X.strap * 0.8);
        if (u < X.strap * 0.45) {
          const yaw = f.heading;
          const base = lerp3(chest.base, on, q);
          const ends = bundleEnds(base, yaw);
          bothHands(f, ends.L, ends.R);
          f.held = rel([...onGrass(), bundleHeld(base, yaw)], f.heading);
          return f;
        }
        const a = buckleOf(g.basket, g.yaw, 1);
        const b = buckleOf(g.basket, g.yaw, -1);
        const k = sm(u, X.strap * 0.45, X.strap * 0.6);
        const w = 1 - sm(u, X.strap * 0.85, X.strap);
        const near = (p: Vec3) => (Math.hypot(p[0] - a[0], p[2] - a[2]) < Math.hypot(p[0] - b[0], p[2] - b[2]) ? a : b);
        bothHands(f, lerp3(lid.L, add3(near(lid.L), [0, 0.01, 0]), k), lerp3(lid.R, add3(near(lid.R), [0, 0.01, 0]), k), w);
        f.held = rel(packedAt(g.basket, { lid: 0, bundle: true, buckled }), f.heading);
        return f;
      },
    },
    {
      // The basket by its handle, up to the hip as the engram stands.
      name: "take",
      dur: X.take,
      frame: (u) => {
        const rise = sm(u, X.take * 0.4, X.take);
        const f = atBasket(g, 1 - rise, u);
        const grab = X.take * 0.35;
        const yaw0 = g.yaw;
        if (u < grab) {
          f.hands.R = { p: lerp3(body(f, [-0.2, 0.6, 0.2]), grip, sm(u, 0, grab)), w: sm(u, 0, grab * 0.6), elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
          f.held = rel(packedAt(g.basket, { lid: 0, bundle: true, buckled: 1 }), f.heading);
          return f;
        }
        const q = sm(u, grab, X.take);
        const p = lerp3(grip, c.hand(f), q);
        const yaw = yaw0 + angleGap(yaw0, c.yaw(west)) * q;
        f.hands.R = { p, w: 1, elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
        f.held = rel(c.at(p, yaw), f.heading);
        return f;
      },
    },
    {
      name: "toStand",
      dur: X.toStand,
      frame: (u) => carrying(ground(g, turnInWalk(easedWalk(pathOf([g.kneel, g.stand]), u / X.toStand, X.toStand, u, wayStartHeading(ctx, true)), west, towards(g.kneel, g.stand), u / X.toStand), false), c),
    },
  ];
}

void baseFromHandle;
void BUNDLE_AT;

// --- the move -------------------------------------------------------------------------------------------------------

function pauseOf(T: ReturnType<typeof timesOf>, own: number): number {
  return Math.max(0, T.walk - own);
}

export function picnicFrame(m: Meal) {
  const o: BuffetOrder = { kind: "picnic", meal: m };
  const c = carriedOf(o);
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const T = timesOf(o, ctx.walk);
    const trip = tripOf(ctx);
    const g = geoOf(ctx);
    if (phase === "loop") {
      const f = eatUpright(m, eatSeat(g, t), t, g.plate, g.chest);
      f.held = [...f.held, ...rel(scene(g, g.basketOn, { ...OPEN, lid: LID_OPEN }, SPREAD(g), toolsLeft(m, g)), f.heading)];
      return f;
    }
    if (phase === "enter") {
      const firstHeading = wayStartHeading(ctx, false);
      if (t < T.leave) return playStages(outStages(ctx, T, c, firstHeading), t);
      if (t < T.leave + trip.own) return wayFrame(ctx, c, t - T.leave, false, towards(g.stand, g.kneel));
      return playStages(placeStages(m, ctx, pauseOf(T, trip.own)), t - T.leave - trip.own);
    }
    // A cut in the enter packs up from wherever it caught the engram and walks back (a walk-out move); a cut in the
    // loop is the ordinary exit.
    if (info.cut && info.stopped?.phase === "enter") return walkOutFrame(ctx, T, c, info, t, picnicCut(m, ctx, info));
    const pack = T.pack + pauseOf(T, trip.own);
    if (t < pack) return playStages(packStages(m, ctx, pauseOf(T, trip.own), info), t);
    if (t < pack + trip.own) return wayFrame(ctx, c, t - pack, true, wayEndHeading(ctx, true));
    return playStages(homeStages(ctx, c, wayEndHeading(ctx, true)), t - pack - trip.own);
  };
}

// The pack-up stages from the one named on.
function packFrom(stages: Named[], name: string, into = 0): Stage[] {
  const i = stages.findIndex((s) => s.name === name);
  if (i < 0) throw new Error(`no pack stage ${name}`);
  return from(stages.slice(i), into);
}

// Cut at the place `into` seconds after its beats began: carry on in the pack-up from the beat that undoes what was
// under way. A beat in hand (setting the bundle down, setting the basket down) plays back; a fold opening finishes
// (the cloth is already falling, or is let fall) and the pack-up folds it again; a walk is turned into a walk to
// where the pack-up goes on from.
export function picnicCut(m: Meal, ctx: Ctx, info: Info): PlaceCut {
  return (into, cutFrame) => {
    const T = timesOf({ kind: "picnic", meal: m }, ctx.walk);
    const pause = pauseOf(T, tripOf(ctx).own);
    const g = geoOf(ctx);
    const enter = placeStages(m, ctx, pause);
    const pack = packStages(m, ctx, 0, info);
    const X = PICNIC_STEPS.exit;
    let t = into;
    let i = 0;
    while (i < enter.length - 1 && t >= enter[i].dur) {
      t -= enter[i].dur;
      i++;
    }
    const st = enter[i];
    const u = Math.min(t, st.dur);
    const blendTo = (rest: Stage[]): Stage[] => {
      const target = rest[0].frame(0);
      return [{ dur: CUT_BLEND, frame: (k) => blendInto(cutFrame, target, sm(k, 0, CUT_BLEND)) }, ...rest];
    };
    // The rest of this beat as it plays, or played back to its start.
    const onward = (): Stage => ({ dur: st.dur - u, frame: (k) => st.frame(u + k) });
    const back = (): Stage => ({ dur: u, frame: (k) => st.frame(u - k) });
    // A walk from a spot to where a pack-up beat goes on, carrying what that beat starts with.
    const go = (w: Go, dur: number, held: (f: Frame) => Held[], hands?: (f: Frame) => void): Stage => ({
      dur,
      frame: (k) => {
        const f = goFrame(g, w, dur, k);
        hands?.(f);
        f.held = rel(held(f), f.heading);
        return f;
      },
    });
    const bundleHands = (f: Frame) => {
      const chest = bundleAtChest(f);
      bothHands(f, chest.L, chest.R);
    };
    const withBundle = (f: Frame) => [...basketHeld(g.basket, g.yaw, OPEN), ...inside(m, g, g.basket), bundleHeld(bundleAtChest(f).base, f.heading)];
    const grass = () => [...basketHeld(g.basket, g.yaw, OPEN), ...inside(m, g, g.basket)];
    const fromHere = (f: Frame): Point => ({ x: f.x, y: f.y });
    const opened = (name: string) => ["u1", "u2", "u3", "u4", "u5"].indexOf(name);
    const foldSpot = (k: number): { spot: Point; heading: number; name: string; via?: Point[] } =>
      k === 0 ? { spot: g.fold.south, heading: g.p.north, name: "f1", via: [g.p.pt(1.08, 0.3)] } : k === 1 ? { spot: g.fold.west, heading: g.p.east, name: "f2", via: [g.p.pt(-0.72, -0.55)] } : { spot: g.fold.near, heading: g.p.north, name: `f${k + 1}`, via: [g.p.pt(1.08, 0.3)] };
    switch (st.name) {
      case "toBasket":
        return blendTo(packFrom(pack, "toStand", X.toStand - 1e-3));
      case "set":
        return blendTo(packFrom(pack, "take"));
      case "unstrap":
        return blendTo(packFrom(pack, "strap", X.strap * 0.45));
      case "lift":
        return blendTo(packFrom(pack, "strap"));
      case "toOpen": {
        const here = fromHere(cutFrame);
        const w: Go = { from: here, to: g.kneel, h0: cutFrame.heading, h1: g.p.west, rise: false, kneel: false, spread: false };
        return blendTo([go(w, X.toStrap, withBundle, bundleHands), ...packFrom(pack, "strap")]);
      }
      case "place": {
        const w: Go = { from: g.open, via: [g.p.pt(1.08, -0.5), g.p.pt(1.08, 0.75)], to: g.kneel, h0: g.p.south, h1: g.p.west, rise: false, kneel: false, spread: false };
        return [back(), go(w, X.toStrap + 3.2, withBundle, bundleHands), ...packFrom(pack, "strap")];
      }
      case "u1":
      case "u2":
      case "u3":
      case "u4":
      case "u5": {
        // This opening finishes; the fold it opened is the next to fold up again.
        const k = FOLD_COUNT - 1 - opened(st.name);
        const s = foldSpot(k);
        const w: Go = { from: g.open, via: s.via, to: s.spot, h0: g.p.south, h1: s.heading, rise: true, kneel: true, spread: false };
        return [onward(), go(w, X.toNear + 1.2, () => [...foldHeld(g.p, k, 0), ...grass()]), ...packFrom(pack, s.name)];
      }
      case "smooth": {
        const w: Go = { from: g.open, via: [g.p.pt(1.08, -0.5), g.p.pt(1.08, 1.0)], to: g.fold.south, h0: g.p.south, h1: g.p.north, rise: true, kneel: true, spread: false };
        return [onward(), go(w, X.toNear + 1.6, () => [...SPREAD(g), ...grass()]), ...packFrom(pack, "f1")];
      }
      case "toShift": {
        const w: Go = { from: fromHere(cutFrame), to: g.fold.south, h0: cutFrame.heading, h1: g.p.north, rise: false, kneel: true, spread: true };
        return blendTo([go(w, X.toSouth, () => [...SPREAD(g), ...grass()]), ...packFrom(pack, "f1")]);
      }
      case "shift":
        return [back(), ...packFrom(pack, "toSouth")];
      case "toSeat": {
        const w: Go = { from: fromHere(cutFrame), to: g.shift, h0: cutFrame.heading, h1: g.p.north, rise: false, kneel: true, spread: true };
        return blendTo([go(w, X.toShift, () => [...SPREAD(g), ...basketHeld(g.basketOn, g.yaw, OPEN), ...inside(m, g, g.basketOn)]), ...packFrom(pack, "shift")]);
      }
      case "sit":
        return blendTo(packFrom(pack, "rise"));
      case "open":
        return blendTo(packFrom(pack, "close"));
      case "dish":
        return [back(), ...packFrom(pack, "close")];
      case "tools":
        return [back(), ...packFrom(pack, "dish")];
      default:
        return blendTo(packFrom(pack, "down"));
    }
  };
}

export function picnicMoveDef(m: Meal): MoveDef {
  const o: BuffetOrder = { kind: "picnic", meal: m };
  const T = timesOf(o, null);
  const cache = new Map<number, MoveDef>();
  const def: MoveDef = {
    id: picnicMove(m),
    group: "activity",
    item: PICNIC,
    held: "park.basket.body",
    enter: T.enter,
    loop: PICNIC_STEPS.loop,
    exit: T.exit,
    stops: [KIOSK, PICNIC, KIOSK],
    legs: legsOf(o, null),
    paced(walkMms: number): MoveDef {
      const v = paceOf(walkMms);
      const hit = cache.get(v);
      if (hit) return hit;
      const P = timesOf(o, v);
      const out: MoveDef = { ...def, enter: P.enter, exit: P.exit, exitBlend: exitBlendOf(P.exit), legs: legsOf(o, v) };
      cache.set(v, out);
      return out;
    },
    facing: "free",
    exitBlend: exitBlendOf(T.exit),
    walkOut: true,
    startAt: (s) => {
      const k = nearestOf(KIOSK, s.stand);
      return { x: k.stand.x, y: k.stand.y, heading: k.look };
    },
    frame: picnicFrame(m),
  };
  return def;
}

// The engine blends the stopped frame into the exit's first frame over a share of the exit; the exit's frames start
// from the stopped frame themselves (the bite plays back, a cut rises from where it was), so a short blend: this many
// seconds, whatever the exit's length, done before a cut's first turn ends.
export const EXIT_BLEND_S = 0.4;

export function exitBlendOf(exit: number): number {
  return Math.min(1, EXIT_BLEND_S / exit);
}

// The place's beats on the move's clock (enter beats in enter time, pack-up beats in exit time): for the gates.
export function picnicBeats(m: Meal, ctx: Ctx): { enter: { name: string; at: number; dur: number }[]; exit: { name: string; at: number; dur: number }[] } {
  const T = timesOf({ kind: "picnic", meal: m }, ctx.walk);
  const own = tripOf(ctx).own;
  const pause = pauseOf(T, own);
  const list = (stages: Named[], t0: number) => {
    let at = t0;
    return stages.map((s) => {
      const out = { name: s.name, at, dur: s.dur };
      at += s.dur;
      return out;
    });
  };
  return { enter: list(placeStages(m, ctx, pause), T.leave + own), exit: list(packStages(m, ctx, pause, { cycle: 0, cut: false, from: null, stopped: null }), 0) };
}
