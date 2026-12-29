import type { Vec3 } from "../../../character/pose";
import { FLUSH } from "../../../items/kit";
import { headingOf, type Point } from "../../../layout";
import { PARK_DIMS } from "../../../station/park/dims";
import { PARK_PROPS } from "../../../fx/props/park";
import type { Meal } from "../../../items/meals";
import { blend, dirToWorld, type Frame, type Held } from "../../frame";
import { bodyRot } from "../../face";
import { floorAt, nearestOf } from "../../spots";
import { add3, body, clamp01, easedWalk, lerp3, pathOf, standing } from "../kit";
import { pivot, sm } from "../salon/common";
import type { Ctx, Info, MoveDef, Phase } from "../types";
import { PICNIC, PICNIC_STEPS, KIOSK, legsOf, paceOf, picnicMove, timesOf, type BuffetOrder } from "./buffet-plan";
import { CARRY, CUT_BLEND, angleGap, at as stageAt, blendInto, carriedOf, carrying, from, homeStages, walkOutFrame, type PlaceCut, outStages, playStages, tripOf, wayEndHeading, wayFrame, wayStartHeading, type Stage } from "./buffet-trip";
import { GROUND, PICNIC_AT, SIT, blanketEdge, edgeHands, groundSit, kneelAt, placeOf, sheetHeld, sitOnGround, type Place } from "./buffet-ground";
import { baseFromHandle, basketHeld, buckleOf, bundleHeld, bundleOn, dishIn, handleOf, lidEdge, rel, type BasketState } from "./buffet-kiosk";
import { LID_OPEN, mealHeld, toolsInBasket } from "./buffet-robot";
import { eatAt, laidTools } from "./buffet-eat";

// The picnic: the engram takes the packed basket from the kiosk's counter, carries it by its handle to the picnic
// place, sets it on the grass, unstraps the folded blanket from the lid, shakes it out and lays it on the grass, sits
// down cross-legged on it, takes the meal and its cutlery out of the basket and eats with the house meal style. Then
// it packs up, folds the blanket, straps it back on the lid and carries the basket back to the counter, where the
// buffet robot takes it back to its rack. Every prop comes from somewhere and goes back there.

const BL = PARK_DIMS.blanket;
const PB = PARK_PROPS.bundle;

type Geo = {
  p: Place;
  stand: Point;
  kneel: Point;
  spread: Point;
  seat: Point;
  seatStand: Point;
  basket: Vec3;
  dish: Vec3;
  edge: Vec3;
  yaw: number;
};

const geos = new Map<string, Geo>();

function geoOf(ctx: Ctx): Geo {
  const s = tripOf(ctx).place;
  const hit = geos.get(s.id);
  if (hit) return hit;
  const p = placeOf(s);
  const A = PICNIC_AT;
  const seat = p.pt(A.sit[0], A.sit[1]);
  const seatStand = p.pt(A.sit[0], A.sit[1] + SIT.ahead);
  const g: Geo = {
    p,
    stand: s.stand,
    kneel: p.pt(A.kneel[0], A.kneel[1]),
    spread: p.pt(A.spread[0], A.spread[1]),
    seat,
    seatStand,
    basket: p.at(A.basket[0], GROUND.lawn + FLUSH, A.basket[1]),
    dish: p.at(A.sit[0], GROUND.top + FLUSH, A.sit[1] + A.dish),
    edge: blanketEdge(p),
    // The basket on the grass: its front (and the lid's opening edge) toward the sitter, its hinge on the far side.
    yaw: p.east,
  };
  geos.set(s.id, g);
  return g;
}

const OPEN: BasketState = { lid: 0, bundle: false, buckled: 0 };

const at = (p: Point, h: number, t: number) => standing(p.x, p.y, h, t);

function towards(a: Point, b: Point): number {
  return headingOf(b.x - a.x, b.y - a.y);
}

function onBlanket(f: Frame, k: number): Frame {
  f.rootY = (GROUND.top - floorAt(f.x, f.y)) * clamp01(k);
  return f;
}

function walkBetween(a: Point, b: Point, endHeading: number, q: number, dur: number, t: number): Frame {
  return easedWalk(pathOf([a, b]), q, dur, t, endHeading);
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

// The folded blanket held at the chest by its two ends.
function bundleAtChest(f: Frame): { base: Vec3; L: Vec3; R: Vec3 } {
  const base = body(f, [0, 0.98 + f.body.hips[1] * 0.5, 0.3]);
  const a = dirToWorld(f.heading, [PB.w / 2 + 0.012, 0, 0]);
  const y = base[1] + PB.h / 2;
  return { base, L: [base[0] + a[0], y, base[2] + a[2]], R: [base[0] - a[0], y, base[2] - a[2]] };
}

// --- the place: what lies where at a moment ---------------------------------------------------------------------

function scene(g: Geo, b: BasketState | null, blanket: number | null, meal: Held[] = []): Held[] {
  return [...(b ? basketHeld(g.basket, g.yaw, b) : []), ...(blanket === null ? [] : sheetHeld(g.p, g.edge, blanket)), ...meal];
}

// --- the enter at the place -----------------------------------------------------------------------------------------

function placeStages(m: Meal, ctx: Ctx, pause: number): Stage[] {
  const g = geoOf(ctx);
  const E = PICNIC_STEPS.enter;
  const c = carriedOf({ kind: "picnic", meal: m });
  const west = g.p.west;
  const north = g.p.north;
  const south = g.p.south;
  const grip = handleOf(g.basket, g.yaw);
  const inside = (st: BasketState) => [...mealHeld(m, dishIn(g.basket, g.yaw), g.yaw), ...toolsInBasket(m, g.basket, g.yaw), ...basketHeld(g.basket, g.yaw, st)];
  const laid = () => laidTools(m, { heading: south }, g.dish);
  const seated = (t: number) => groundSit(g.seat, south, t, SIT.lean);
  const eat0 = (t: number) => eatAt(m, eatSeat(g, t, 0), 0, g.dish);
  void seated;
  return [
    {
      dur: E.toBasket,
      frame: (u) => carrying(walkBetween(g.stand, g.kneel, west, u / E.toBasket, E.toBasket, u), c),
    },
    {
      // Kneel and set the basket on the grass, the hand on its handle until it stands.
      dur: E.set,
      frame: (u) => {
        const f = atBasket(g, sm(u, 0, E.set * 0.55), u);
        const put = E.set * 0.75;
        if (u < put) {
          const from = c.hand(f);
          const p = lerp3(from, grip, sm(u, E.set * 0.15, put));
          const yaw = c.yaw(west) + angleGap(c.yaw(west), g.yaw) * sm(u, 0, put * 0.8);
          f.hands.R = { p, w: 1, elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
          f.held = rel(c.at(p, yaw), f.heading);
          return f;
        }
        f.hands.R = { p: add3(grip, [0, 0.03 * sm(u, put, E.set), 0]), w: 1 - sm(u, put, E.set), elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
        f.held = rel(inside({ lid: 0, bundle: true, buckled: 1 }), f.heading);
        return f;
      },
    },
    {
      // Both hands to the buckles; they open and the straps fall open on the lid.
      dur: E.unstrap,
      frame: (u) => {
        const f = atBasket(g, 1, u);
        const a = buckleOf(g.basket, g.yaw, 1);
        const b = buckleOf(g.basket, g.yaw, -1);
        const pull = sm(u, E.unstrap * 0.45, E.unstrap * 0.7);
        bothHands(f, add3(a, [0, 0.01 + 0.03 * pull, 0]), add3(b, [0, 0.01 + 0.03 * pull, 0]), sm(u, 0, E.unstrap * 0.3));
        f.look = { p: bundleOn(g.basket, g.yaw), w: 0.6 };
        f.held = rel(inside({ lid: 0, bundle: true, buckled: 1 - sm(u, E.unstrap * 0.5, E.unstrap * 0.6) }), f.heading);
        return f;
      },
    },
    {
      // The bundle off the lid by its two ends, up to the chest as the engram stands.
      dur: E.lift,
      frame: (u) => {
        const rise = sm(u, E.lift * 0.35, E.lift);
        const f = atBasket(g, 1 - rise, u);
        const on = bundleOn(g.basket, g.yaw);
        const side = PB.w / 2 + 0.012;
        const lid = { L: add3(on, [0, PB.h / 2, 0]), R: add3(on, [0, PB.h / 2, 0]) };
        const across = add3(body(f, [side, 0, 0]), [-f.x, 0, -f.y]);
        lid.L = add3(lid.L, across);
        lid.R = add3(lid.R, [-across[0], 0, -across[2]]);
        const chest = bundleAtChest(f);
        const q = sm(u, E.lift * 0.25, E.lift);
        // From the buckles (where the unstrapping left them) to the bundle's ends, then up with it.
        const a = add3(buckleOf(g.basket, g.yaw, 1), [0, 0.04, 0]);
        const b = add3(buckleOf(g.basket, g.yaw, -1), [0, 0.04, 0]);
        const r = sm(u, 0, E.lift * 0.22);
        const near = (p: Vec3) => (Math.hypot(p[0] - a[0], p[2] - a[2]) < Math.hypot(p[0] - b[0], p[2] - b[2]) ? a : b);
        const L = q > 0 ? lerp3(lid.L, chest.L, q) : lerp3(near(lid.L), lid.L, r);
        const R = q > 0 ? lerp3(lid.R, chest.R, q) : lerp3(near(lid.R), lid.R, r);
        bothHands(f, L, R, 1);
        const base = lerp3(on, chest.base, q);
        f.held = rel([...basketHeld(g.basket, g.yaw, OPEN), ...mealHeld(m, dishIn(g.basket, g.yaw), g.yaw), ...toolsInBasket(m, g.basket, g.yaw), bundleHeld(base, f.heading)], f.heading);
        return f;
      },
    },
    {
      dur: E.toSpread,
      frame: (u) => {
        const f = turnInWalk(walkBetween(g.kneel, g.spread, north, u / E.toSpread, E.toSpread, u), west, towards(g.kneel, g.spread), u / E.toSpread);
        const chest = bundleAtChest(f);
        bothHands(f, chest.L, chest.R);
        f.held = rel([...inside(OPEN), bundleHeld(chest.base, f.heading)], f.heading);
        return f;
      },
    },
    {
      // Shaken out: the bundle opens to the sheet in two folds, then to its full width, held up by its edge.
      dur: E.unfold,
      frame: (u) => {
        const f = at(g.spread, north, u);
        const chest = bundleAtChest(f);
        const top = PARK_PROPS.hang;
        const full = edgeHands(g.p, g.edge, top);
        const mid: Vec3 = [(full.L[0] + full.R[0]) / 2, full.L[1] + 0.02, (full.L[2] + full.R[2]) / 2];
        const half = { L: lerp3(mid, full.L, 0.62), R: lerp3(mid, full.R, 0.62) };
        const k1 = sm(u, 0, E.unfold * 0.5);
        const k2 = sm(u, E.unfold * 0.5, E.unfold);
        const L = u < E.unfold * 0.5 ? lerp3(chest.L, half.L, k1) : lerp3(half.L, full.L, k2);
        const R = u < E.unfold * 0.5 ? lerp3(chest.R, half.R, k1) : lerp3(half.R, full.R, k2);
        bothHands(f, L, R, 1, sm(u, 0, E.unfold));
        const out: Held[] = [...inside(OPEN)];
        if (k1 < 1) out.push(bundleHeld(lerp3(chest.base, [mid[0], mid[1] - PB.h, mid[2]], k1), f.heading, 0, 1 - k1));
        const hm: Vec3 = [(L[0] + R[0]) / 2, (L[1] + R[1]) / 2 - 0.012, (L[2] + R[2]) / 2];
        if (k1 > 0 && k2 < 1) out.push({ kind: "park.blanket.half", hand: null, opacity: Math.min(k1, 1 - k2), at: hm, rot: [0, north, 0] });
        if (k2 > 0) out.push(...sheetHeld(g.p, g.edge, top, k2));
        f.held = rel(out.filter((h) => h.opacity > 0.001), f.heading);
        return f;
      },
    },
    {
      // A flick, then the edge lowered to the grass while kneeling: the sheet lies down from its far end.
      dur: E.lay,
      frame: (u) => {
        const D = E.lay;
        const top = PARK_PROPS.hang;
        const flick = 0.12 * Math.sin(Math.PI * sm(u, 0, 0.5));
        // Lowered to just over the grass, let go: the edge drops the last hand's breadth on its own.
        const up = top + flick - (top - RELEASE) * sm(u, 0.5, D - 0.6);
        const f = kneelAt(g.spread, north, sm(u, 0.55, 1.5), u);
        bow(f, REACH_BOW * sm(u, 0.6, D - 0.85));
        const hands = edgeHands(g.p, g.edge, Math.min(top, up));
        const let_go = sm(u, D - 0.6, D);
        bothHands(f, add3(hands.L, [0, 0.05 * let_go, 0]), add3(hands.R, [0, 0.05 * let_go, 0]), 1 - let_go, true);
        const sheet = Math.min(top, up) * (1 - sm(u, D - 0.6, D - 0.2));
        f.held = rel([...inside(OPEN), ...sheetHeld(g.p, g.edge, sheet)], f.heading);
        return f;
      },
    },
    {
      // Up, onto the blanket to the place to sit, and round to face the view.
      dur: E.toSeat,
      frame: (u) => {
        const rise = 0.7;
        const turn = 0.7;
        const walk = E.toSeat - rise - turn;
        const dir = towards(g.spread, g.seatStand);
        let f: Frame;
        if (u < rise) {
          f = kneelAt(g.spread, north, 1 - sm(u, 0, rise), u);
          bow(f, REACH_BOW * (1 - sm(u, 0, rise)));
        } else if (u < rise + walk) f = turnInWalk(walkBetween(g.spread, g.seatStand, dir, (u - rise) / walk, walk, u), north, dir, (u - rise) / walk);
        else f = pivot(at(g.seatStand, dir, u), dir, south, (u - rise - walk) / turn);
        onBlanket(f, sm(u, rise + walk * 0.3, rise + walk * 0.7));
        f.held = rel(scene(g, OPEN, 0, [...mealHeld(m, dishIn(g.basket, g.yaw), g.yaw), ...toolsInBasket(m, g.basket, g.yaw)]), f.heading);
        return f;
      },
    },
    {
      dur: E.sit,
      frame: (u) => {
        const f = sitOnGround(onBlanket(at(g.seatStand, south, u), 1), g.seat.x, g.seat.y, south, u / E.sit, u, SIT.lean * sm(u, E.sit * 0.6, E.sit));
        f.held = rel(scene(g, OPEN, 0, [...mealHeld(m, dishIn(g.basket, g.yaw), g.yaw), ...toolsInBasket(m, g.basket, g.yaw)]), f.heading);
        return f;
      },
    },
    {
      // A quiet while on the blanket, looking round the park; it takes up whatever the way did not use.
      dur: pause,
      frame: (u) => {
        const f = groundSit(g.seat, south, u, SIT.lean);
        lookRound(f, u, quiet(u, pause));
        f.held = rel(scene(g, OPEN, 0, [...mealHeld(m, dishIn(g.basket, g.yaw), g.yaw), ...toolsInBasket(m, g.basket, g.yaw)]), f.heading);
        return f;
      },
    },
    {
      dur: E.open,
      frame: (u) => {
        const f = groundSit(g.seat, south, u, SIT.lean);
        // Lifted by its edge past upright, the lid falls open on its own; the hand lets it go there.
        const lid = LID_OPEN * sm(u, E.open * 0.3, E.open * 0.85);
        reachR(f, lidEdge(g.basket, g.yaw, Math.min(lid, LID_HOLD)), sm(u, 0, E.open * 0.3) * (1 - sm(lid, LID_HOLD * 0.8, LID_OPEN)));
        f.look = { p: g.basket, w: 0.5 };
        f.held = rel(scene(g, { ...OPEN, lid }, 0, [...mealHeld(m, dishIn(g.basket, g.yaw), g.yaw), ...toolsInBasket(m, g.basket, g.yaw)]), f.heading);
        return f;
      },
    },
    {
      // The meal out of the basket by its rim and onto the blanket in front.
      dur: E.dish,
      frame: (u) => {
        const f = groundSit(g.seat, south, u, SIT.lean);
        const q = lin(u, E.dish * 0.25, E.dish * 0.85);
        const from = dishIn(g.basket, g.yaw);
        const base = arcOver(from, g.dish, q, 0.22);
        const yaw = g.yaw + angleGap(g.yaw, south) * sm(u, E.dish * 0.35, E.dish * 0.8);
        const rim = rimToward(base, body(f, [-0.18, 0, 0]));
        const w = sm(u, 0, E.dish * 0.25) * (1 - sm(u, E.dish * 0.85, E.dish));
        reachR(f, u < E.dish * 0.25 ? rimToward(from, body(f, [-0.18, 0, 0])) : rim, w);
        f.look = { p: base, w: 0.6 };
        f.held = rel(scene(g, { ...OPEN, lid: LID_OPEN }, 0, [...mealHeld(m, base, yaw), ...toolsInBasket(m, g.basket, g.yaw)]), f.heading);
        return f;
      },
    },
    {
      // The cutlery out of the basket and laid by the dish where the first bite takes it from.
      dur: E.tools,
      frame: (u) => {
        const f = groundSit(g.seat, south, u, SIT.lean);
        const tools = laid();
        const inB = toolsInBasket(m, g.basket, g.yaw);
        const q = lin(u, E.tools * 0.2, E.tools * 0.9);
        const out: Held[] = tools.map((tl, i) => moved(inB[i], { kind: tl.kind, at: tl.hold.at, rot: worldRot(bodyRot(tl.hold, south), south) }, q, 0.15));
        const lead = out[0];
        const w = sm(u, 0, E.tools * 0.3) * (1 - sm(u, E.tools * 0.85, E.tools));
        if (lead) reachR(f, add3(lead.at!, [0, 0.025, 0]), w);
        f.held = rel([...scene(g, { ...OPEN, lid: LID_OPEN }, 0, mealHeld(m, g.dish, south)), ...out], f.heading);
        return f;
      },
    },
    {
      dur: E.settle,
      frame: (u) => {
        const f = blend(groundSit(g.seat, south, u, SIT.lean), eat0(u), sm(u, 0, E.settle));
        f.held = [...eat0(u).held, ...rel(scene(g, { ...OPEN, lid: LID_OPEN }, 0), f.heading)];
        return f;
      },
    },
  ];
}

// Eating from a dish on the blanket the sitter stays bent forward over it (the bite comes up to the mouth, the
// head does not go down to the dish).
function eatSeat(g: Geo, t: number, _bite: number): Frame {
  return groundSit(g.seat, g.p.south, t, SIT.lean + PLATE_LEAN);
}

const PLATE_LEAN = 0.35;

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

// The right hand from where the seated body rests it (on the knee) to a target and back, `k` of the way there.
function reachR(f: Frame, target: Vec3, k: number): void {
  const rest = f.hands.R!;
  const p = lerp3(rest.p, target, clamp01(k));
  f.hands.R = { ...rest, p, w: 1 };
  // Reaching low in front (the dish on the blanket), the body bends forward to it.
  const ahead = (p[0] - f.x) * Math.sin(f.heading) + (p[2] - f.y) * Math.cos(f.heading);
  f.body.joints.spine[0] += PLATE_LEAN * clamp01((ahead - 0.12) / 0.15) * clamp01((0.3 - p[1]) / 0.15);
  // Reaching out to the right (to the basket on the grass), the body leans that way.
  const right = (p[0] - f.x) * -Math.cos(f.heading) + (p[2] - f.y) * Math.sin(f.heading);
  const lean = SIDE_LEAN * clamp01((right - 0.2) / 0.3);
  f.body.joints.spine[2] += lean;
  f.body.joints.chest[2] += lean * 0.6;
}

const SIDE_LEAN = 0.35;

// Kneeling at the basket on the grass, leaning over it to reach it.
function atBasket(g: Geo, depth: number, t: number): Frame {
  const f = kneelAt(g.kneel, g.p.west, depth, t);
  bow(f, BASKET_BOW * depth);
  return patched(g, f);
}

const BASKET_BOW = 2.4;

// Folding forward from the kneel to lay the blanket's edge down (let go a hand's breadth over the grass), and further
// to take it off the grass again.
const REACH_BOW = 2.6;
const GRAB_BOW = 3.2;
const RELEASE = 0.2;

// Standing or kneeling on the place's mown patch: the body on the patch's top, eased in over its edge.
function patched(g: Geo, f: Frame): Frame {
  const local = g.p.local(f.x, f.y);
  const b = g.p.spot.box;
  const half = { x: (b[2] - b[0]) / 2, z: (b[3] - b[1]) / 2 };
  const inside = Math.min(half.x - Math.abs(local.x), half.z - Math.abs(local.z));
  const lawn = (GROUND.lawn - floorAt(f.x, f.y)) * sm(inside, -PATCH_EASE[0], -PATCH_EASE[1]);
  f.rootY = Math.max(f.rootY ?? 0, lawn);
  return f;
}

// Eased in from this far outside the patch's edge to this far outside it: a step's lead foot lands on the patch
// while the root is still off it.
const PATCH_EASE = [0.45, 0.05];

function bow(f: Frame, k: number): void {
  f.body.joints.spine[0] += 0.35 * k;
  f.body.joints.chest[0] += 0.2 * k;
  // The head lifts a little to keep the eyes on the hands, within the neck's reach.
  f.body.joints.head[0] -= Math.min(0.25, 0.15 * k);
}

// A walk's heading eased in from where the body faced before it (a short walk turns as it starts).
function turnInWalk(f: Frame, from: number, to: number, q: number): Frame {
  const k = sm(q, 0, 0.35);
  if (k >= 1) return f;
  f.heading = from + angleGap(from, to) * k;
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
function arcOver(a: Vec3, b: Vec3, k: number, top: number): Vec3 {
  const y = Math.max(a[1], b[1]) + top;
  const up: Vec3 = [a[0], y, a[2]];
  const down: Vec3 = [b[0], y, b[2]];
  if (k < 0.3) return lerp3(a, up, sm(k, 0, 0.3));
  if (k < 0.7) return lerp3(up, down, sm(k, 0.3, 0.7));
  return lerp3(down, b, sm(k, 0.7, 1));
}

function worldRot(r: Vec3, heading: number): Vec3 {
  return [r[0], r[1] + heading, r[2]];
}

// A world-yaw held prop moved from one pose to another along an arc.
function moved(a: Held, b: { kind: string; at: Vec3; rot: Vec3 }, q: number, top: number): Held {
  const ra = a.rot ?? [0, 0, 0];
  const rb = b.rot;
  const k = sm(q, 0.2, 0.8);
  return { kind: b.kind, hand: null, opacity: 1, at: arcOver(a.at!, b.at, q, top), rot: [ra[0] + (rb[0] - ra[0]) * k, ra[1] + angleGap(ra[1], rb[1]) * k, ra[2] + (rb[2] - ra[2]) * k] };
}

// --- the exit at the place --------------------------------------------------------------------------------------

function packStages(m: Meal, ctx: Ctx, pause: number, from: Info): Stage[] {
  const g = geoOf(ctx);
  const X = PICNIC_STEPS.exit;
  const c = carriedOf({ kind: "picnic", meal: m });
  const west = g.p.west;
  const north = g.p.north;
  const south = g.p.south;
  const grip = handleOf(g.basket, g.yaw);
  const stopAt = from.stopped?.phase === "loop" ? from.stopped.t : 0;
  const lidOpen = { ...OPEN, lid: LID_OPEN };
  const toolsOut = () => laidTools(m, { heading: south }, g.dish).map((tl) => ({ kind: tl.kind, at: tl.hold.at, rot: worldRot(bodyRot(tl.hold, south), south) }));
  const packed = (st: BasketState) => [...basketHeld(g.basket, g.yaw, st), ...mealHeld(m, dishIn(g.basket, g.yaw), g.yaw), ...toolsInBasket(m, g.basket, g.yaw)];
  return [
    {
      // The bite under way plays back to the rest: the cutlery lies by the dish again.
      dur: X.down,
      frame: (u) => {
        const t = stopAt * (1 - sm(u, 0, X.down * 0.55));
        const e = eatAt(m, eatSeat(g, u, t), t, g.dish);
        const f = blend(e, groundSit(g.seat, south, u, SIT.lean), sm(u, X.down * 0.5, X.down));
        f.held = [...e.held, ...rel(scene(g, lidOpen, 0), f.heading)];
        return f;
      },
    },
    {
      dur: X.tools,
      frame: (u) => {
        const f = groundSit(g.seat, south, u, SIT.lean);
        const inB = toolsInBasket(m, g.basket, g.yaw);
        const q = lin(u, X.tools * 0.15, X.tools * 0.9);
        const out = toolsOut().map((tl, i) => moved({ kind: tl.kind, hand: null, opacity: 1, at: tl.at, rot: tl.rot }, { kind: inB[i].kind, at: inB[i].at!, rot: inB[i].rot! }, q, 0.15));
        const lead = out[0];
        const w = sm(u, 0, X.tools * 0.25) * (1 - sm(u, X.tools * 0.85, X.tools));
        if (lead) reachR(f, add3(lead.at!, [0, 0.025, 0]), w);
        f.held = rel([...scene(g, lidOpen, 0, mealHeld(m, g.dish, south)), ...out], f.heading);
        return f;
      },
    },
    {
      dur: X.dish,
      frame: (u) => {
        const f = groundSit(g.seat, south, u, SIT.lean);
        const q = lin(u, X.dish * 0.2, X.dish * 0.85);
        const to = dishIn(g.basket, g.yaw);
        const base = arcOver(g.dish, to, q, 0.22);
        const yaw = south + angleGap(south, g.yaw) * sm(u, X.dish * 0.3, X.dish * 0.8);
        const w = sm(u, 0, X.dish * 0.2) * (1 - sm(u, X.dish * 0.85, X.dish));
        reachR(f, rimToward(base, body(f, [-0.18, 0, 0])), w);
        f.held = rel(scene(g, lidOpen, 0, [...mealHeld(m, base, yaw), ...toolsInBasket(m, g.basket, g.yaw)]), f.heading);
        return f;
      },
    },
    {
      dur: X.close,
      frame: (u) => {
        const f = groundSit(g.seat, south, u, SIT.lean);
        // The hand meets the lid as it is tipped back past upright and lays it shut.
        const lid = LID_OPEN * (1 - sm(u, X.close * 0.2, X.close * 0.85));
        reachR(f, lidEdge(g.basket, g.yaw, Math.min(lid, LID_HOLD)), sm(lid, LID_OPEN, LID_HOLD * 0.8) * (1 - sm(u, X.close * 0.85, X.close)));
        f.held = rel(scene(g, null, 0, packed({ ...OPEN, lid })), f.heading);
        return f;
      },
    },
    {
      dur: pause,
      frame: (u) => {
        const f = groundSit(g.seat, south, u, SIT.lean);
        lookRound(f, u, quiet(u, pause));
        f.held = rel(scene(g, null, 0, packed(OPEN)), f.heading);
        return f;
      },
    },
    {
      dur: X.rise,
      frame: (u) => {
        const f = sitOnGround(onBlanket(at(g.seatStand, south, u), 1), g.seat.x, g.seat.y, south, 1 - u / X.rise, u, SIT.lean);
        f.held = rel(scene(g, null, 0, packed(OPEN)), f.heading);
        return f;
      },
    },
    {
      // Off the blanket to its near edge, facing it.
      dur: X.toFold,
      frame: (u) => {
        const t0 = 0.4;
        const t1 = 0.7;
        const walk = X.toFold - t0 - t1;
        const dir = towards(g.seatStand, g.spread);
        let f: Frame;
        if (u < t0) f = pivot(at(g.seatStand, south, u), south, dir, u / t0);
        else if (u < t0 + walk) f = walkBetween(g.seatStand, g.spread, dir, (u - t0) / walk, walk, u);
        else f = pivot(at(g.spread, dir, u), dir, north, (u - t0 - walk) / t1);
        onBlanket(f, 1 - sm(u, t0 + walk * 0.3, t0 + walk * 0.7));
        f.held = rel(scene(g, null, 0, packed(OPEN)), f.heading);
        return f;
      },
    },
    {
      // Kneel, take the edge and stand with the sheet held up.
      dur: X.lift,
      frame: (u) => {
        const D = X.lift;
        const top = PARK_PROPS.hang;
        // Kneel and fold forward to take the edge off the grass, then up with it as the body rises.
        const f = kneelAt(g.spread, north, Math.min(sm(u, 0, 0.45), 1 - sm(u, 0.9, D)), u);
        bow(f, GRAB_BOW * Math.min(sm(u, 0, 0.5), 1 - sm(u, 0.8, D - 0.2)));
        const up = top * sm(u, 0.8, D);
        const hands = edgeHands(g.p, g.edge, up);
        const reach = sm(u, 0.2, 0.8);
        const low = f.body.hips[1];
        const rest = { L: body(f, [0.22, 0.9 + low, 0.15]), R: body(f, [-0.22, 0.9 + low, 0.15]) };
        bothHands(f, lerp3(rest.L, hands.L, reach), lerp3(rest.R, hands.R, reach), sm(u, 0, 0.4), sm(u, 0.1, 0.7));
        f.held = rel(scene(g, null, up, packed(OPEN)), f.heading);
        return f;
      },
    },
    {
      // Folded: the full sheet to two folds to the bundle at the chest.
      dur: X.fold,
      frame: (u) => {
        const f = at(g.spread, north, u);
        const chest = bundleAtChest(f);
        const top = PARK_PROPS.hang;
        const full = edgeHands(g.p, g.edge, top);
        const mid: Vec3 = [(full.L[0] + full.R[0]) / 2, full.L[1] + 0.02, (full.L[2] + full.R[2]) / 2];
        const half = { L: lerp3(mid, full.L, 0.62), R: lerp3(mid, full.R, 0.62) };
        const k1 = sm(u, 0, X.fold * 0.5);
        const k2 = sm(u, X.fold * 0.5, X.fold);
        const L = u < X.fold * 0.5 ? lerp3(full.L, half.L, k1) : lerp3(half.L, chest.L, k2);
        const R = u < X.fold * 0.5 ? lerp3(full.R, half.R, k1) : lerp3(half.R, chest.R, k2);
        bothHands(f, L, R, 1, 1 - sm(u, 0, X.fold));
        const out: Held[] = [...packed(OPEN)];
        if (k1 < 1) out.push(...sheetHeld(g.p, g.edge, top, 1 - k1));
        const hm: Vec3 = [(L[0] + R[0]) / 2, (L[1] + R[1]) / 2 - 0.012, (L[2] + R[2]) / 2];
        if (k1 > 0 && k2 < 1) out.push({ kind: "park.blanket.half", hand: null, opacity: Math.min(k1, 1 - k2), at: hm, rot: [0, north, 0] });
        if (k2 > 0) out.push(bundleHeld(lerp3([mid[0], mid[1] - PB.h, mid[2]], chest.base, k2), f.heading, 0, k2));
        f.held = rel(out.filter((h) => h.opacity > 0.001), f.heading);
        return f;
      },
    },
    {
      dur: X.toStrap,
      frame: (u) => {
        const f = turnInWalk(walkBetween(g.spread, g.kneel, west, u / X.toStrap, X.toStrap, u), north, towards(g.spread, g.kneel), u / X.toStrap);
        const chest = bundleAtChest(f);
        bothHands(f, chest.L, chest.R);
        f.held = rel([...packed(OPEN), bundleHeld(chest.base, f.heading)], f.heading);
        return f;
      },
    },
    {
      // Kneel, lay the bundle on the lid, buckle both straps over it.
      dur: X.strap,
      frame: (u) => {
        const f = atBasket(g, sm(u, 0, X.strap * 0.35), u);
        const on = bundleOn(g.basket, g.yaw);
        const chest = bundleAtChest(f);
        const q = sm(u, 0, X.strap * 0.4);
        const side = PB.w / 2 + 0.012;
        const across = add3(body(f, [side, 0, 0]), [-f.x, 0, -f.y]);
        const lid = { L: add3(add3(on, [0, PB.h / 2, 0]), across), R: add3(add3(on, [0, PB.h / 2, 0]), [-across[0], 0, -across[2]]) };
        const buckled = sm(u, X.strap * 0.7, X.strap * 0.8);
        if (u < X.strap * 0.45) {
          bothHands(f, lerp3(chest.L, lid.L, q), lerp3(chest.R, lid.R, q));
          f.held = rel([...packed(OPEN), bundleHeld(lerp3(chest.base, on, q), f.heading)], f.heading);
          return f;
        }
        const a = buckleOf(g.basket, g.yaw, 1);
        const b = buckleOf(g.basket, g.yaw, -1);
        const k = sm(u, X.strap * 0.45, X.strap * 0.6);
        const w = 1 - sm(u, X.strap * 0.85, X.strap);
        bothHands(f, lerp3(lid.L, add3(a, [0, 0.01, 0]), k), lerp3(lid.R, add3(b, [0, 0.01, 0]), k), w);
        f.held = rel(packed({ lid: 0, bundle: true, buckled }), f.heading);
        return f;
      },
    },
    {
      // The basket by its handle, up to the hip as the engram stands.
      dur: X.take,
      frame: (u) => {
        const rise = sm(u, X.take * 0.4, X.take);
        const f = atBasket(g, 1 - rise, u);
        const grab = X.take * 0.35;
        const yaw0 = g.yaw;
        if (u < grab) {
          f.hands.R = { p: lerp3(body(f, [-0.2, 0.6, 0.2]), grip, sm(u, 0, grab)), w: sm(u, 0, grab * 0.6), elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
          f.held = rel(packed({ lid: 0, bundle: true, buckled: 1 }), f.heading);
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
      dur: X.toStand,
      frame: (u) => carrying(turnInWalk(walkBetween(g.kneel, g.stand, wayStartHeading(ctx, true), u / X.toStand, X.toStand, u), west, towards(g.kneel, g.stand), u / X.toStand), c),
    },
  ];
}

void baseFromHandle;
void BL;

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
      const f = eatAt(m, eatSeat(g, t, t), t, g.dish);
      f.held = [...f.held, ...rel(scene(g, { ...OPEN, lid: LID_OPEN }, 0), f.heading)];
      return f;
    }
    if (phase === "enter") {
      const firstHeading = wayStartHeading(ctx, false);
      if (t < T.leave) return playStages(outStages(ctx, T, c, firstHeading), t);
      if (t < T.leave + trip.own) return wayFrame(ctx, c, t - T.leave, false, towards(g.stand, g.kneel));
      return patched(g, playStages(placeStages(m, ctx, pauseOf(T, trip.own)), t - T.leave - trip.own));
    }
    // A cut in the enter packs up from wherever it caught the engram and walks back (a walk-out move); a cut in the
    // loop is the ordinary exit.
    if (info.cut && info.stopped?.phase === "enter") return patched(g, walkOutFrame(ctx, T, c, info, t, picnicCut(m, ctx, info)));
    const pack = T.pack + pauseOf(T, trip.own);
    if (t < pack) return patched(g, playStages(packStages(m, ctx, pauseOf(T, trip.own), info), t));
    if (t < pack + trip.own) return wayFrame(ctx, c, t - pack, true, wayEndHeading(ctx, true));
    return playStages(homeStages(ctx, c, wayEndHeading(ctx, true)), t - pack - trip.own);
  };
}

// Cut at the place `into` seconds after its beats began: carry on from the pack-up beat that undoes what was under way.
export function picnicCut(m: Meal, ctx: Ctx, info: Info): PlaceCut {
  return (into, cutFrame) => {
    const T = timesOf({ kind: "picnic", meal: m }, ctx.walk);
    const pause = pauseOf(T, tripOf(ctx).own);
    const E = PICNIC_STEPS.enter;
    const names = Object.keys(E);
    const durs = Object.values(E);
    // Which enter beat, and how far into it (the pause after sitting counts as sitting).
    let t = into;
    let stage = names[names.length - 1];
    let u = 0;
    for (let i = 0; i < names.length; i++) {
      const d = durs[i] + (names[i] === "sit" ? pause : 0);
      if (t < d) {
        stage = names[i];
        u = Math.min(t, durs[i]) / durs[i];
        break;
      }
      t -= d;
    }
    const X = PICNIC_STEPS.exit;
    const xn = Object.keys(X);
    const xd = Object.values(X);
    const pack = packStages(m, ctx, 0, info);
    const names2 = [...xn.slice(0, 4), "pause", ...xn.slice(4)];
    const durs2 = [...xd.slice(0, 4), 0, ...xd.slice(4)];
    const at2 = (name: string, k = 0) => stageAt(names2, durs2, name, durs2[names2.indexOf(name)] * k);
    const start: Record<string, number> = {
      toBasket: at2("toStand", 1) - 1e-3,
      set: at2("take"),
      unstrap: at2("strap", 0.45),
      lift: at2("strap"),
      toSpread: u < 0.5 ? at2("strap") : at2("toStrap"),
      unfold: at2("fold", 1 - u),
      lay: at2("lift", 0.4),
      toSeat: at2("toFold"),
      sit: at2("rise"),
      open: at2("close"),
      dish: at2("dish"),
      tools: at2("tools"),
      settle: at2("down"),
    };
    const rest = from(pack, start[stage]);
    const target = rest[0].frame(0);
    return [{ dur: CUT_BLEND, frame: (k) => blendInto(cutFrame, target, sm(k, 0, CUT_BLEND)) }, ...rest];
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
      const out: MoveDef = { ...def, enter: P.enter, exit: P.exit, legs: legsOf(o, v) };
      cache.set(v, out);
      return out;
    },
    facing: "free",
    exitBlend: EXIT_BLEND,
    walkOut: true,
    startAt: (s) => {
      const k = nearestOf(KIOSK, s.stand);
      return { x: k.stand.x, y: k.stand.y, heading: k.look };
    },
    frame: picnicFrame(m),
  };
  return def;
}

// The engine blends the stopped frame into the exit's first frame over this share of the exit; the exit's frames
// start from the stopped frame themselves (the bite plays back, a cut rises from where it was), so a short blend.
export const EXIT_BLEND = 0.02;

