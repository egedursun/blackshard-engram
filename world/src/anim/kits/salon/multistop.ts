import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { SALON_PROPS } from "../../../fx/props/salon";
import { buildModel, extrasOf, itemPlacements, placed, placedExtra } from "../../../items/catalog";
import { SEAT_HEIGHT } from "../../../items/furniture";
import { mealOfMove } from "../../../items/meals";
import { COUNTER_H, SHELF_LOW, TABLE_H } from "../../../items/salon";
import type { Placement } from "../../../items/spec";
import { forwardOf, type Point } from "../../../layout";
import { blend, dirToWorld, type Frame, type Held } from "../../frame";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Grip } from "../../face";
import { fk, jointPoint } from "../../ik";
import { copiesOf, walkRoute } from "../../spots";
import { add3, body, bump, easedWalk, held, lerp3, pathOf, walkSeconds, type Seat } from "../kit";
import { chairAt, chairPlan, deskFrame, type ChairPlan } from "../seat";
import type { Ctx, FxState, Info, LegTime, Live, MoveDef, Phase, Spot, Stopped } from "../types";
import { paceOf, walkMs, type WalkSpec } from "../../paced";
import { bow, FADE, fadeIn, facingTo, show, grip, inStep, mouth, pivot, seatedOn, seg, sitDown, sm, standAt, standUp, stepped } from "./common";
import { HANDHELD } from "./seating";
import { dispensed } from "./synth";
import { BOOK, bookAt, closing, dropOf, holdAt, kindsIn, lookIn, openHands, turnPage } from "./book";
import { BOOK_SIZES, DEFAULT_BOOK } from "../../../items/books";
import * as Facet from "../../../items/facet";

const synthSpot = () => copiesOf("synthesizer_food")[0];
const tableSpot = () => copiesOf("dining_table")[0];
const shelfSpot = () => copiesOf("bookshelf")[0];
const chairSpot = () => copiesOf("armchair")[0];

const EASE = 2.0;
const islandSpot = () => copiesOf("kitchen_island")[0];

function eatPath(): Point[] {
  const b = islandSpot().box;
  const x = b[2] + EAT_CLEAR;
  return [synthSpot().stand, { x, y: b[1] - EAT_CLEAR * 0.5 }, { x, y: b[3] + EAT_CLEAR * 0.5 }, tableSpot().stand];
}

const EAT_CLEAR = 0.45;
const EAT_SPEC: WalkSpec = { easeMm: Math.round(pathOf(eatPath()).length * EASE * 1000), minMs: 0, grainMs: 1 };
const EAT_WALK = walkMs(EAT_SPEC, null) / 1000;

export function eatWalk(walkMms: number | null | undefined): number {
  return walkMs(EAT_SPEC, walkMms) / 1000;
}

export function eatEnter(walkMms: number | null | undefined): number {
  return Math.round((EAT.synth + eatWalk(walkMms) + EAT.dine) * 1000) / 1000;
}
const READ_WALK = walkSeconds(walkRoute(shelfSpot().stand, chairSpot().stand)) * EASE;

export const EAT = {
  synth: 3.4,
  walk: EAT_WALK,
  dine: 4.0,
  loop: 3.2,
  leave: 3.0,
  step: 0.05,
  press: 0.03,
  button: { x: 0.18, y: 1.64, z: 0.29 },
  plate: { x: -0.1325, z: 0.25, form: [0.7, 1.7] as [number, number], slide: [1.5, 2.0] as [number, number] },
  t: { press: [0.15, 0.7], take: [1.9, 2.5], out: [2.4, 3.0], turn: [2.9, 3.4] } as Record<string, [number, number]>,
  carry: { up: 1.06, out: 0.32, side: 0.15 },
  table: { ahead: 0.4, lift: 0.012 },
  fork: { side: -0.1, up: 0.1 },
  sideBack: 0,
  rim: 0.13,
  pinch: 0.03,
  bite: [0.2, 1.9, 0.4] as [number, number, number],
  hold: { tip: [0, SALON_PROPS.fork.bite.y, SALON_PROPS.fork.bite.z], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.02, 0] } as Grip,
  rest: [-0.4, -0.6, 0] as Vec3,
  mouth: { point: "mouth", axis: [0.3, 0.15, -1], up: [0, 1, 0], shift: [0, 0, -0.005] } as Aim,
};

export const READ_BLEND = 0.25;

export const EAT_ENTER = eatEnter(null);

export const READ = {
  pull: 2.2,
  turn: 0.5,
  walk: READ_WALK,
  sit: 3.0,
  loop: 4.0,
  rise: 2.0,
  back: 2.0,
  step: 0.14,
  hold: { up: 0.3, out: 0.3 },
  carry: { up: 0.98, out: 0.08, side: -0.22, wide: 0.6 },
  upend: 0.5,
  front: { side: -0.1, up: 0.95, sink: 0.3, out: 0.32, lean: 0.5, turn: 0.35, grip: 0.03 },
  flip: [2.5, 3.7] as [number, number],
  t: { reach: [0.25, 0.85], lift: [1.0, 1.6], back: [1.7, 2.2] } as Record<string, [number, number]>,
  lean: 0.6,
  arm: { inset: 0.1, top: 0.6, ahead: 0.35, side: 0.3 },
};

export const READ_ENTER = READ.pull + READ.turn + READ.walk + READ.sit;
export const READ_EXIT = READ.rise + READ.turn + READ.walk + READ.back;

function lerpPt(a: Point, b: Point, k: number): Point {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

export function eatPlan(): ChairPlan {
  const p = chairPlan(tableSpot(), 0, SEAT_HEIGHT);
  const st = tableSpot().stand;
  return { ...p, side: { ...p.side, y: st.y + (p.side.y - st.y) * EAT.sideBack }, cutSide: 1, cutWide: 0.5 };
}

function platePoint(s: Spot, slide: number): Vec3 {
  const P = EAT.plate;
  return s.model(P.x, COUNTER_H + 0.085, -0.015 + 0.02 + (P.z - 0.005) * slide);
}

export function tablePlate(plan: ChairPlan): Vec3 {
  const f = forwardOf(plan.work.heading);
  return [plan.work.x + f.x * EAT.table.ahead, TABLE_H + EAT.table.lift, plan.work.y + f.y * EAT.table.ahead];
}

export function carryPoint(f: Frame): Vec3 {
  return body(f, [EAT.carry.side, EAT.carry.up, EAT.carry.out]);
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function rim(f: Pick<Frame, "heading">): Vec3 {
  return add3(dirToWorld(f.heading, [EAT.rim, 0, 0]), [0, EAT.pinch, 0]);
}

function eatHeading(s: Spot): number {
  const b = s.model(EAT.button.x, EAT.button.y, EAT.button.z);
  const p = platePoint(s, 1);
  return facingTo(s.pose, [(b[0] + p[0]) / 2, 0, (b[2] + p[2]) / 2]);
}

function synthStage(s: Spot, t: number, style: EatStyle): Frame {
  const T = EAT.t;
  const h = eatHeading(s);
  const d = EAT.step * (sm(t, 0.6, 1.4) - sm(t, T.out[0], T.out[1])) + EAT.press * (sm(t, 0, 0.4) - sm(t, 0.6, 1.4));
  const f = pivot(inStep(s, h, d, s.look, t), s.look, h, sm(t, 0, 0.5));
  const press = bump(t, T.press[0], T.press[1] + 0.3, 0.2);
  const button = s.model(EAT.button.x, EAT.button.y, EAT.button.z);
  f.hands.R = grip(button, { w: press, elbow: [-0.9, -0.6, -0.2], wrist: [-0.4, 0, 0] });
  const slide = sm(t, EAT.plate.slide[0], EAT.plate.slide[1]);
  const plate = platePoint(s, slide);
  const take = sm(t, T.take[0], T.take[1]);
  const lift = sm(t, T.take[1], T.out[1]);
  const under = add3(plate, rim(f));
  const carry = carryPoint(f);
  const p = lift > 0 ? lerp3(under, carry, lift) : under;
  f.hands.L = grip(p, { w: Math.max(take, lift > 0 ? 1 : 0), elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
  f.look = { p: plate, w: 0.4 * (1 - lift) };
  if (style.forms && t >= EAT.plate.form[0] && t < T.take[1]) {
    const d = dispensed(style.dish, plate, 0, sm(t, EAT.plate.form[0], EAT.plate.form[1]));
    f.held = style.whole(f, plate, d.opacity, d.scale ?? 1);
  }
  if (t >= T.take[1]) f.held = style.whole(f, sub3(p, rim(f)), style.forms ? 1 : fadeIn(t, T.take[1]), 1);
  if (t >= T.turn[0]) {
    const turn = sm(t, T.turn[0], T.turn[1]);
    const path = eatPath();
    const a = pathOf(path);
    const h0 = Math.atan2(a.points[1].x - a.points[0].x, a.points[1].y - a.points[0].y);
    f.heading = f.heading + ((((h0 - f.heading + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI) * turn;
    f.hands.L = grip(carryPoint(f), { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
    f.held = style.whole(f, sub3(carryPoint(f), rim(f)), 1, 1);
  }
  return f;
}

function walkStage(t: number, style: EatStyle, walk: number): Frame {
  const path = eatPath();
  const f = easedWalk(pathOf(path), t / walk, walk, t + EAT.synth, tableSpot().look);
  const p = carryPoint(f);
  f.hands.L = grip(p, { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
  f.held = style.whole(f, sub3(p, rim(f)), 1, 1);
  return f;
}

function eatWork(f: Frame, t: number, plan: ChairPlan): Frame {
  const plate = tablePlate(plan);
  const bite = bump(t, ...EAT.bite);
  const scoop = bump(t, 0.05, 0.5, 0.1);
  const m = mouth(f, 0.04);
  const near = add3(plate, [0, 0.07 - 0.03 * scoop, 0]);
  f.hands.L = grip(add3(plate, dirToWorld(f.heading, [0.2, 0.07, -0.12])), { w: 0.8, elbow: [0.8, -1, -0.3], wrist: [-0.5, 0, -0.3] });
  f.body.joints.head[0] += 0.12 * (1 - bite) - 0.04 * Math.sin(t * 12) * bump(t, 1.9, 3.0);
  f.look = { p: bite > 0.5 ? m : plate, w: 0.6 };
  const rest = inHand(EAT.hold, add3(near, dirToWorld(f.heading, [EAT.fork.side, 0, -0.05])), f.heading, EAT.rest);
  const h = bite > 0 ? mixHold(rest, toFace(f, EAT.hold, EAT.mouth), bite) : rest;
  f.hands.R = grip(h.grip, { elbow: [-0.8, -1, -0.2], wrist: [-0.3, 0, 0.3] });
  f.held = [held("meal", null, 1, { at: plate }), held("fork", null, 1, { at: h.at, rot: bodyRot(h, f.heading) })];
  return f;
}

export type EatStyle = {
  dish: string;
  forms: boolean;
  whole: (f: Frame, at: Vec3, opacity: number, scale: number) => Held[];
  work: (f: Frame, t: number, plan: ChairPlan) => Frame;
  laid: (f: Frame, plan: ChairPlan, q: number) => Held[];
  leaving: (f: Frame, plan: ChairPlan, gone: number) => Held[];
};

const EAT_STYLE: EatStyle = {
  dish: "meal",
  forms: false,
  whole: (_f, at, opacity, scale) => [held("meal", null, opacity, { at, scale })],
  work: eatWork,
  laid: (f, plan, q) => [held("meal", null, 1, { at: tablePlate(plan) }), held("fork", null, sm(q, 0.85, 1), { at: add3(f.hands.R?.p ?? tablePlate(plan), [0, 0.02, 0]) })],
  leaving: (_f, plan, gone) => (gone < 1 ? [held("meal", null, 1 - gone, { at: tablePlate(plan) })] : []),
};

export function mapStop(st: Stopped | null, offset: number): Stopped | null {
  if (!st) return null;
  if (st.phase !== "enter") return st;
  return { phase: "enter", t: st.t - offset };
}

export const eatFrameOf = (style: EatStyle) => (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
  const synth = ctx.stops[0] ?? synthSpot();
  const table = ctx.stops[1] ?? tableSpot();
  const plan = eatPlan();
  const walk = eatWalk(ctx.walk);
  const off = EAT.synth + walk;
  const dine = (g: Frame, lt: number) => style.work(g, lt, plan);
  if (phase === "loop") return deskFrame(table, plan, "loop", t, EAT.dine, EAT.leave, info, dine);
  if (phase === "enter") {
    if (t < EAT.synth) return synthStage(synth, t, style);
    if (t < off) return walkStage(t - EAT.synth, style, walk);
    const lt = t - off;
    const f = deskFrame(table, plan, "enter", lt, EAT.dine, EAT.leave, info, dine);
    const k = lt / EAT.dine;
    const sit = 0.72;
    if (k < sit) {
      const p = carryPoint(f);
      f.hands.L = grip(p, { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
      f.held = style.whole(f, sub3(p, rim(f)), 1, 1);
    } else {
      const q = (k - sit) / (1 - sit);
      const place = sm(q, 0.55, 0.85);
      const down = add3(tablePlate(plan), rim(f));
      const over = add3(down, [0, 0.12, 0]);
      const p = place < 0.5 ? lerp3(carryPoint(f), over, place * 2) : lerp3(over, down, place * 2 - 1);
      if (place < 1) {
        f.hands.L = grip(p, { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
        f.held = style.whole(f, sub3(p, rim(f)), 1, 1);
      } else {
        const lw = f.hands.L;
        if (lw) f.hands.L = { ...lw, p: lerp3(down, lw.p, sm(q, 0.85, 1)) };
        f.held = style.laid(f, plan, q);
      }
    }
    return f;
  }
  const st = info.stopped;
  if (info.cut && st?.phase === "enter" && st.t < off) {
    const from = info.from;
    return standAt(from ? { x: from.x, y: from.y } : synth.stand, from ? from.heading : synth.look, t);
  }
  const k = t / EAT.leave;
  if (!info.cut) {
    const f = deskFrame(table, plan, "enter", EAT.dine * (1 - k), EAT.dine, EAT.leave, { ...info, cut: false, stopped: null }, dine);
    const gone = sm(k, 0, 0.45);
    f.held = style.leaving(f, plan, gone);
    return f;
  }
  return deskFrame(table, plan, "exit", t, EAT.dine, EAT.leave, { ...info, stopped: mapStop(st, off) }, dine);
};

const eatFrame = eatFrameOf(EAT_STYLE);

export function eatLegs(walkMms: number | null): LegTime[] {
  return [
    { phase: "enter", kind: "synth", station: "synthesizer_food", dur: EAT.synth },
    { phase: "enter", kind: "walk", station: "dining_table", dur: eatWalk(walkMms), ease_mm: EAT_SPEC.easeMm, min_ms: EAT_SPEC.minMs, grain_ms: EAT_SPEC.grainMs },
    { phase: "enter", kind: "sit", station: "dining_table", dur: EAT.dine },
    { phase: "exit", kind: "leave", station: "dining_table", dur: EAT.leave },
  ];
}

const pacedEats = new WeakMap<MoveDef, Map<number, MoveDef>>();

function pacedEat(m: MoveDef, walkMms: number): MoveDef {
  const v = paceOf(walkMms);
  let byPace = pacedEats.get(m);
  if (!byPace) pacedEats.set(m, (byPace = new Map()));
  const hit = byPace.get(v);
  if (hit) return hit;
  const out: MoveDef = { ...m, enter: eatEnter(v), legs: eatLegs(v) };
  byPace.set(v, out);
  return out;
}

export const eat: MoveDef = {
  id: "eat",
  group: "activity",
  item: "synthesizer_food",
  held: "meal",
  enter: EAT_ENTER,
  loop: EAT.loop,
  exit: EAT.leave,
  stops: ["synthesizer_food", "dining_table"],
  legs: eatLegs(null),
  paced(walkMms: number): MoveDef {
    return pacedEat(this, walkMms);
  },
  facing: "free",
  exitBlend: 0.25,
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^chair\.(cushion|seat)$/ },
    { body: /^hand\.R$/, part: /^(synth\.button|screen\.synth)$/ },
    { body: /^hand\.L$/, part: /^synth\.(floor|sill)$/ },
    { body: /^(hand|forearm)\.[LR]$/, part: /^table\.(top|runner)$/ },
  ],
  frame: eatFrame,
};

export function eatBuild(place: Placement): { model: THREE.Group; extras: THREE.Group[]; owners: string[] } {
  const table = itemPlacements().find((p) => p.id === tableSpot().id)!;
  const tableGroup = placed(table);
  tableGroup.name = `${table.id}.live`;
  const chairs = extrasOf(table).map((e, k) => placedExtra(e, `${table.id}.extra${k}`));
  return { model: buildModel(place), extras: [tableGroup, ...chairs], owners: [table.id] };
}

export function eating(move: string | null): boolean {
  return move === "eat" || !!mealOfMove(move);
}

export function eatChair(st: FxState): { x: number; y: number; heading: number } {
  const plan = eatPlan();
  const off = EAT.synth + eatWalk(st.walk);
  if (!eating(st.move) || st.phase === "idle") return plan.tucked;
  if (st.phase === "enter") return st.t < off ? plan.tucked : chairAt(plan, "enter", st.t - off, EAT.dine, EAT.leave, { cut: false, stopped: null });
  if (st.phase === "loop") return plan.work;
  if (st.cut && st.stopped?.phase === "enter" && st.stopped.t < off) return plan.tucked;
  const k = st.t / EAT.leave;
  if (!st.cut) return chairAt(plan, "enter", EAT.dine * (1 - k), EAT.dine, EAT.leave, { cut: false, stopped: null });
  return chairAt(plan, "exit", st.t, EAT.dine, EAT.leave, { cut: true, stopped: mapStop(st.stopped, off) });
}

export function eatFx(live: Live) {
  const chair = live.part(`${tableSpot().id}.extra0`);
  const plates = live.parts("table.plate");
  const target = tablePlate(eatPlan());
  let hidden: THREE.Object3D | null = null;
  let best = Infinity;
  const v = new THREE.Vector3();
  live.root.updateMatrixWorld(true);
  for (const p of plates) {
    p.getWorldPosition(v);
    const d = Math.hypot(v.x - target[0], v.z - target[2]);
    if (d < best) {
      best = d;
      hidden = p;
    }
  }
  const synthPlate = [...live.parts("synth.plate"), ...live.parts("synth.food")];
  const ring = live.parts("glow.ring");
  const glowPlate = new THREE.Mesh(Facet.cylinder(0.12, 0.1, 0.02, 24), fxMat("#22d3ee", 1.8, 0.8));
  glowPlate.name = "fx.plate";
  live.overlay.add(glowPlate);
  const food = new THREE.Group();
  food.name = "fx.meal";
  const plateMesh = new THREE.Mesh(Facet.cylinder(0.12, 0.1, 0.014, 24), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.4 }));
  const dome = new THREE.Mesh(Facet.ball(SALON_PROPS.plate.food, 0, Math.PI * 2, 0, Math.PI / 2), fxMat("#fbbf24", 0.45));
  dome.position.y = 0.008;
  dome.scale.set(1.3, 1.5, 1.3);
  const garnish = [
    new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.016, 0.05), fxMat("#f472b6", 0.6)),
    new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.022), fxMat("#34d399", 0.5)),
  ];
  garnish[0].position.y = 0.008 + SALON_PROPS.plate.food * 1.5;
  garnish[1].position.set(0.012, 0.024 + SALON_PROPS.plate.food * 1.5, -0.008);
  for (const m of garnish) m.name = "fx.meal.garnish";
  plateMesh.name = "fx.meal.plate";
  dome.name = "fx.meal.food";
  food.add(plateMesh, dome, ...garnish);
  live.overlay.add(food);
  const w = live.place.w - 0.02;
  void w;
  return (st: FxState) => {
    const c = eatChair(st);
    if (chair) {
      chair.position.set(c.x, 0, c.y);
      chair.rotation.y = c.heading;
    }
    const active = eating(st.move) && st.phase !== "idle";
    const onTable = active && (st.phase === "loop" || st.phase === "exit" || (st.phase === "enter" && st.t > EAT.synth + eatWalk(st.walk)));
    if (hidden) hidden.visible = !onTable;
    const forming = active && st.phase === "enter" && st.t < EAT.t.take[1] + FADE;
    const handed = active && st.phase === "enter" ? 1 - fadeIn(st.t, EAT.t.take[1]) : 0;
    for (const m of synthPlate) m.visible = !active;
    const form = forming ? sm(st.t, EAT.plate.form[0], EAT.plate.form[1]) : 0;
    const slide = forming ? sm(st.t, EAT.plate.slide[0], EAT.plate.slide[1]) : 0;
    const pz = -0.015 + 0.02 + (EAT.plate.z - 0.005) * slide;
    food.position.set(EAT.plate.x, COUNTER_H + 0.085, pz);
    food.scale.setScalar(0.3 + 0.7 * form);
    show(food, forming && st.move === "eat", form * handed);
    glowPlate.position.set(EAT.plate.x, COUNTER_H + 0.09, pz);
    show(glowPlate, forming && form < 0.999, Math.sin(form * Math.PI));
    for (const r of ring) ((r as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = 1.2 + 2.5 * (forming ? bump(st.t, EAT.plate.form[0] - 0.2, EAT.plate.form[1] + 0.2) : 0);
  };
}

function bookCarry(f: Frame, look = DEFAULT_BOOK): Vec3 {
  const S = BOOK_SIZES.standard;
  const wide = Math.max(0, look.size.w - S.w) * READ.carry.wide + Math.max(0, look.size.t - S.t);
  return body(f, [READ.carry.side - wide, READ.carry.up + f.body.hips[1], READ.carry.out]);
}

export function frontCarry(f: Frame): Vec3 {
  const F = READ.front;
  const lean = f.body.joints.spine[0] + f.body.joints.chest[0];
  return body(f, [F.side, F.up + F.sink * f.body.hips[1], F.out + F.lean * Math.max(0, lean)]);
}

function hang(ctx: Ctx, p: Vec3): Vec3 {
  return add3(p, [0, -dropOf(lookIn(ctx)), 0]);
}

export function upright(ctx: Ctx, p: Vec3): Vec3 {
  return add3(p, [0, lookIn(ctx).size.h / 2 - READ.front.grip, 0]);
}

export function sitCarry(ctx: Ctx, f: Frame, k: number): Frame {
  const side = bookCarry(f, lookIn(ctx));
  const front = frontCarry(f);
  const p = lerp3(side, front, k);
  f.hands.R = grip(p, { elbow: [-0.8, -1, -0.2], wrist: [0.2, 0, 0] });
  f.held = [held(kindsIn(ctx).book, null, 1, { at: lerp3(hang(ctx, side), upright(ctx, front), k), rot: [0, (Math.PI / 2) * k, 0] })];
  return f;
}

export function openFrom(hb: number): Vec3 {
  return [BOOK.tilt * hb, (Math.PI / 2) * (1 - hb), (Math.PI / 2) * hb];
}

export function carrying(ctx: Ctx, f: Frame): Frame {
  const p = bookCarry(f, lookIn(ctx));
  f.hands.R = grip(p, { elbow: [-0.8, -1, -0.2], wrist: [0.2, 0, 0] });
  f.held = [held(kindsIn(ctx).book, null, 1, { at: hang(ctx, p) })];
  return f;
}

function stackTop(s: Spot): Vec3 {
  const w = s.place.w;
  const side = 0.035;
  const bay = (w - 2 * side - 2 * side) / 3;
  const split = -w / 2 + 2 * (bay + side) + side;
  const top = split + (w - (split + w / 2)) / 2;
  return s.model(top + 0.01, SHELF_LOW + 0.075, 0.02);
}

function shelfStage(ctx: Ctx, s: Spot, t: number, reverse: boolean): Frame {
  const T = READ.t;
  const k = reverse ? READ.pull - t : t;
  const f = stepped(s, READ.step * (sm(k, 0.1, 0.6) - sm(k, T.back[0], T.back[1])), t);
  bow(f, READ.lean * bump(k, T.reach[0], T.lift[1], 0.5));
  const book = stackTop(s);
  const grab = add3(book, [0, 0.03, 0]);
  const reach = sm(k, T.reach[0], T.reach[1]);
  const lift = sm(k, T.lift[0], T.lift[1]);
  const carry = bookCarry(f, lookIn(ctx));
  const p = k >= T.reach[1] ? lerp3(grab, carry, lift) : lerp3(body(f, [-0.2, 0.9 + f.body.hips[1], 0.06]), grab, reach);
  f.hands.R = grip(p, { w: 1, elbow: [-0.8, -0.8, -0.2], wrist: [0.4 * lift - 0.5 * (1 - lift) * reach, 0, 0] });
  f.look = { p: book, w: 0.7 * (1 - lift) };
  const o = fadeIn(k, T.reach[1]);
  if (o > 0.001) f.held = [held(kindsIn(ctx).book, null, o, { at: lerp3(book, hang(ctx, carry), lift), rot: [(Math.PI / 2) * (1 - sm(lift, 0, READ.upend)), 0, 0] })];
  return f;
}

function readTurn(ctx: Ctx, t: number, back: boolean): Frame {
  const from = back ? chairSpot() : shelfSpot();
  const path = back ? walkRoute(chairSpot().stand, shelfSpot().stand) : walkRoute(shelfSpot().stand, chairSpot().stand);
  const a = pathOf(path);
  const h0 = Math.atan2(a.points[1].x - a.points[0].x, a.points[1].y - a.points[0].y);
  return carrying(ctx, pivot(standAt(from.stand, from.look, t), from.look, h0, t / READ.turn));
}

function readWalk(ctx: Ctx, q: number, t: number, back: boolean): Frame {
  const path = back ? walkRoute(chairSpot().stand, shelfSpot().stand) : walkRoute(shelfSpot().stand, chairSpot().stand);
  return carrying(ctx, easedWalk(pathOf(path), q, READ.walk, t, back ? shelfSpot().look : chairSpot().look));
}

function readHold(ctx: Ctx, f: Frame): Vec3 {
  return holdAt(f, lookIn(ctx), HANDHELD.height + 0.124 + READ.hold.up, READ.hold.out);
}

export function seatedHold(ctx: Ctx, f: Frame, seat: Seat): Vec3 {
  return holdAt(f, lookIn(ctx), seat.height + 0.124 + READ.hold.up, READ.hold.out);
}

export function seatedRead(ctx: Ctx, seat: Seat, t: number, open: number, rest: number): Frame {
  const f = seatedOn(seat, t, 0, rest);
  f.body.joints.spine[0] += 0.08;
  f.body.joints.head[0] += 0.24;
  f.body.joints.head[1] += 0.05 * Math.sin((t / READ.loop) * Math.PI * 4);
  const c = seatedHold(ctx, f, seat);
  openHands(f, c, open, lookIn(ctx));
  f.held = bookAt(ctx, c, open);
  return f;
}

function readPose(ctx: Ctx, t: number, open: number): Frame {
  return seatedRead(ctx, readSeat(), t, open, HANDHELD.rest);
}

function readSit(ctx: Ctx, q: number, t: number): Frame {
  const chair = chairSpot();
  const stand = standAt(chair.stand, chair.look, t);
  const seat = readSeat();
  const H = HANDHELD;
  if (q < H.sit) return sitCarry(ctx, sitDown(stand, seat, q / H.sit, t, H.front), sm(q / H.sit, 0, READ.front.turn));
  const k = (q - H.sit) / (1 - H.sit);
  const top = readPose(ctx, t, sm(k, 0.72, 0.92));
  const f = blend(seatedOn(seat, t, 0, H.rest), top, sm(k, 0, 0.6));
  const to = readHold(ctx, top);
  const hb = sm(k, 0.05, 0.6);
  if (k < 0.6) {
    const from = frontCarry(f);
    const p = lerp3(from, add3(to, dirToWorld(top.heading, [-0.02, -0.01, 0])), hb);
    f.hands.R = grip(p, { elbow: [-0.8, -1, -0.3], wrist: [-0.7 * hb, 0, 0.4 * hb] });
    f.hands.L = grip(lerp3(body(f, [0.12, H.height + 0.124 + 0.1, 0.24]), add3(to, dirToWorld(top.heading, [0.02, -0.01, 0])), sm(k, 0.3, 0.6)), { elbow: [0.8, -1, -0.3], wrist: [-0.7, 0, -0.4] });
    f.held = [held(kindsIn(ctx).book, null, 1, { at: lerp3(upright(ctx, p), to, hb), rot: openFrom(hb) })];
  }
  return f;
}

function readSeat(): Seat {
  const s = chairSpot();
  const f = forwardOf(s.poseLook);
  return { x: s.pose.x + f.x * HANDHELD.seat, y: s.pose.y + f.y * HANDHELD.seat, heading: s.poseLook, height: HANDHELD.height, feet: HANDHELD.rest };
}

export function armRest(seat: Pick<Frame, "x" | "y" | "heading">): Vec3 {
  const s = chairSpot();
  const x = s.place.w / 2 - READ.arm.inset;
  const right = body(seat, [-READ.arm.side, READ.arm.top, 0]);
  const [a, b] = [-1, 1].map((sx) => s.model(sx * x, READ.arm.top, READ.arm.ahead));
  const d = (p: Vec3) => Math.hypot(p[0] - right[0], p[2] - right[2]);
  return d(a) <= d(b) ? a : b;
}

function keep(from: Frame | null, k: number) {
  return (from?.held ?? []).map((h) => held(h.kind, "R", h.opacity * (1 - sm(k, 0, 0.6)), { rot: h.rot })).filter((h) => h.opacity > 0.001);
}

function readFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const shelf = ctx.stops[0] ?? shelfSpot();
  const R = READ;
  const toChair = R.pull + R.turn + R.walk;
  if (phase === "loop") {
    const f = readPose(ctx, t, 1);
    return turnPage(f, ctx, readHold(ctx, f), t, R.flip);
  }
  if (phase === "enter") {
    if (t < R.pull) return shelfStage(ctx, shelf, t, false);
    if (t < R.pull + R.turn) return readTurn(ctx, t - R.pull, false);
    if (t < toChair) return readWalk(ctx, (t - R.pull - R.turn) / R.walk, t, false);
    return readSit(ctx, (t - toChair) / R.sit, t);
  }
  const st = info.stopped;
  if (info.cut) {
    const sitting = !st || st.phase !== "enter" || st.t >= toChair;
    if (!sitting) {
      const from = info.from;
      const f = standAt(from ? { x: from.x, y: from.y } : shelf.stand, from ? from.heading : shelf.look, t);
      const k = sm(t / READ_EXIT, 0, 1);
      const hand = from?.hands.R;
      if (hand) f.hands.R = grip(hand.p, { w: hand.w * (1 - k), elbow: hand.elbow ?? [-0.8, -1, -0.2], wrist: hand.wrist ?? [0, 0, 0] });
      f.held = keep(info.from, k);
      return f;
    }
    const q = st && st.phase === "enter" ? (st.t - toChair) / R.sit : 1;
    const chair = chairSpot();
    const stand = standAt(chair.stand, chair.look, t);
    const k = t / READ_EXIT;
    const H = HANDHELD;
    if (q < H.sit) {
      const f = standUp(stand, readSeat(), 1 - (q / H.sit) * (1 - k), t, H.front);
      f.held = keep(info.from, k);
      return f;
    }
    const pose = readPose(ctx, 0, 1);
    const f = closing(standUp(stand, readSeat(), seg(k, BOOK.cut.rise, 1), t, H.front), ctx, readHold(ctx, pose), pose.heading, k, armRest(pose));
    return f;
  }
  if (t < R.rise) {
    const f = readSit(ctx, 1 - t / R.rise, t);
    return f;
  }
  if (t < R.rise + R.turn) return readTurn(ctx, t - R.rise, true);
  if (t < R.rise + R.turn + R.walk) return readWalk(ctx, (t - R.rise - R.turn) / R.walk, t, true);
  return shelfStage(ctx, shelf, t - R.rise - R.turn - R.walk, true);
}

export const read: MoveDef = {
  id: "read",
  exitBlend: READ_BLEND,
  group: "idle_time",
  item: "bookshelf",
  held: "book",
  enter: READ_ENTER,
  loop: READ.loop,
  exit: READ_EXIT,
  stops: ["bookshelf", "armchair", "bookshelf"],
  facing: "free",
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^armchair\.(seat|arm)$/ },
    { body: /^shin\.[LR]$/, part: /^armchair\.(seat|base)$/ },
    { body: /^(shin|foot|thigh)\.[LR]$/, part: /^armchair\.arm$/ },
    { body: /^(hand|forearm)\.R$/, part: /^shelf\.(pick|books|stack|top)/ },
  ],
  frame: readFrame,
};

export { THREE, lerpPt, fk, jointPoint };
