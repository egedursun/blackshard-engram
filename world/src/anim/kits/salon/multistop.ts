import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { SALON_PROPS } from "../../../fx/props/salon";
import { buildModel, extrasOf, itemPlacements, placed, placedExtra } from "../../../items/catalog";
import { SEAT_HEIGHT } from "../../../items/furniture";
import { COUNTER_H, READ_BOOK, TABLE_H } from "../../../items/salon";
import type { Placement } from "../../../items/spec";
import { forwardOf, type Point } from "../../../layout";
import { blend, dirToWorld, type Frame } from "../../frame";
import { fk, jointPoint } from "../../ik";
import { copiesOf, walkRoute } from "../../spots";
import { add3, body, bump, held, lerp3, pathOf, sitPhase, walkAlong, walkSeconds, type Seat } from "../kit";
import { chairAt, chairPlan, deskFrame, type ChairPlan } from "../seat";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot, Stopped } from "../types";
import { ghostLive, screens, show, grip, mouth, seatedOn, sitDown, sm, standAt, stepped } from "./common";

const synthSpot = () => copiesOf("synthesizer_food")[0];
const tableSpot = () => copiesOf("dining_table")[0];
const shelfSpot = () => copiesOf("bookshelf")[0];
const chairSpot = () => copiesOf("armchair")[0];

const EAT_WALK = walkSeconds(walkRoute(synthSpot().stand, tableSpot().stand));
const READ_WALK = walkSeconds(walkRoute(shelfSpot().stand, chairSpot().stand));

export const EAT = {
  synth: 3.4,
  walk: EAT_WALK,
  dine: 4.0,
  loop: 3.2,
  leave: 3.0,
  step: 0.22,
  press: 0.1,
  button: { x: 0.18, y: 1.64, z: 0.29 },
  plate: { x: -0.1325, z: 0.25, form: [0.7, 1.7] as [number, number], slide: [1.5, 2.0] as [number, number] },
  t: { press: [0.15, 0.7], take: [1.9, 2.5], out: [2.4, 3.0], turn: [2.9, 3.4] } as Record<string, [number, number]>,
  carry: { up: 1.06, out: 0.32, side: 0.15 },
  table: { ahead: 0.4, lift: 0.012 },
  fork: { side: -0.1, up: 0.1 },
  sideBack: 0,
  rim: 0.13,
  pinch: 0.03,
};

export const SETTLE = 0.3;
export const READ_BLEND = 0.3;
export const DINE_SIT = { pull: 0.38, turn: 0.35 };
export const EAT_CUT = { scoot: 0.42, rise: 0.69 };

export const EAT_ENTER = EAT.synth + EAT.walk + EAT.dine;

export const READ = {
  pull: 2.2,
  walk: READ_WALK,
  sit: 2.4,
  loop: 4.0,
  rise: 1.6,
  back: 2.0,
  step: 0.14,
  seat: 0.18,
  front: 0.56,
  feet: 0.62,
  height: 0.43,
  hold: { up: 0.37, out: 0.3 },
  carry: { up: 0.98, out: 0.08, side: -0.22 },
  flip: [2.5, 3.7] as [number, number],
  ghost: 0.1,
  t: { reach: [0.2, 0.8], slide: [0.8, 1.4], lift: [1.4, 1.9], back: [1.7, 2.2] } as Record<string, [number, number]>,
};

export const READ_ENTER = READ.pull + READ.walk + READ.sit;
export const READ_EXIT = READ.rise + READ.walk + READ.back;

function lerpPt(a: Point, b: Point, k: number): Point {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

function walkFrame(points: Point[], d: number, t: number, endHeading: number): Frame {
  return walkAlong(pathOf(points), d, t, endHeading);
}

function eatPlan(): ChairPlan {
  const p = chairPlan(tableSpot(), 0, SEAT_HEIGHT);
  const st = tableSpot().stand;
  return { ...p, side: { ...p.side, y: st.y + (p.side.y - st.y) * EAT.sideBack } };
}

function platePoint(s: Spot, slide: number): Vec3 {
  const P = EAT.plate;
  return s.model(P.x, COUNTER_H + 0.085, -0.015 + 0.02 + (P.z - 0.005) * slide);
}

function tablePlate(plan: ChairPlan): Vec3 {
  const f = forwardOf(plan.work.heading);
  return [plan.work.x + f.x * EAT.table.ahead, TABLE_H + EAT.table.lift, plan.work.y + f.y * EAT.table.ahead];
}

function carryPoint(f: Frame): Vec3 {
  return body(f, [EAT.carry.side, EAT.carry.up, EAT.carry.out]);
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function rim(f: Pick<Frame, "heading">): Vec3 {
  return add3(dirToWorld(f.heading, [EAT.rim, 0, 0]), [0, EAT.pinch, 0]);
}

function synthStage(s: Spot, t: number): Frame {
  const T = EAT.t;
  const f = stepped(s, EAT.step * (sm(t, 0.6, 1.4) - sm(t, T.out[0], T.out[1])) + EAT.press * (sm(t, 0, 0.4) - sm(t, 0.6, 1.4)), t);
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
  if (t >= T.take[1]) f.held = [held("meal", null, 1, { at: sub3(p, rim(f)) })];
  if (t >= T.turn[0]) {
    const turn = sm(t, T.turn[0], T.turn[1]);
    const path = walkRoute(s.stand, tableSpot().stand);
    const a = pathOf(path);
    const h0 = Math.atan2(a.points[1].x - a.points[0].x, a.points[1].y - a.points[0].y);
    f.heading = f.heading + ((((h0 - f.heading + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI) * turn;
    f.hands.L = grip(carryPoint(f), { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
    f.held = [held("meal", null, 1, { at: sub3(carryPoint(f), rim(f)) })];
  }
  return f;
}

function settled(path: Point[], d: number, t: number, heading: number, left: number): Frame {
  const f = walkFrame(path, d, t, heading);
  if (left >= SETTLE) return f;
  const end = path[path.length - 1];
  const b = blend(f, standAt(end, heading, t), sm(SETTLE - left, 0, SETTLE));
  b.x = f.x;
  b.y = f.y;
  b.heading = f.heading;
  return b;
}

function walkStage(t: number): Frame {
  const path = walkRoute(synthSpot().stand, tableSpot().stand);
  const f = settled(path, t * 2, t + EAT.synth, tableSpot().look, EAT.walk - t);
  const p = carryPoint(f);
  f.hands.L = grip(p, { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
  f.held = [held("meal", null, 1, { at: sub3(p, rim(f)) })];
  return f;
}

function eatWork(f: Frame, t: number, plan: ChairPlan): Frame {
  const plate = tablePlate(plan);
  const bite = bump(t, 0.2, 1.9, 0.4);
  const scoop = bump(t, 0.05, 0.5, 0.1);
  const m = mouth(f, 0.04);
  const near = add3(plate, [0, 0.07 - 0.03 * scoop, 0]);
  const p = lerp3(add3(near, dirToWorld(f.heading, [EAT.fork.side, 0, -0.05])), add3(m, [0, -0.03, 0]), bite);
  f.hands.R = grip(p, { elbow: [-0.8, -1, -0.2], wrist: [-0.3, 0, 0.3] });
  f.hands.L = grip(add3(plate, dirToWorld(f.heading, [0.2, 0.07, -0.12])), { w: 0.8, elbow: [0.8, -1, -0.3], wrist: [-0.5, 0, -0.3] });
  f.body.joints.head[0] += 0.12 * (1 - bite) - 0.04 * Math.sin(t * 12) * bump(t, 1.9, 3.0);
  f.held = [held("meal", null, 1, { at: plate }), held("fork", null, 1, { at: add3(p, [0, 0.02, 0]), rot: [-0.4 - 0.6 * bite, -0.6, 0] })];
  f.look = { p: bite > 0.5 ? m : plate, w: 0.6 };
  return f;
}

function mapStop(st: Stopped | null, offset: number): Stopped | null {
  if (!st) return null;
  if (st.phase !== "enter") return st;
  return { phase: "enter", t: st.t - offset };
}

function eatFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const synth = ctx.stops[0] ?? synthSpot();
  const table = ctx.stops[1] ?? tableSpot();
  const plan = eatPlan();
  const off = EAT.synth + EAT.walk;
  const dine = (g: Frame, lt: number) => eatWork(g, lt, plan);
  if (phase === "loop") return deskFrame(table, plan, "loop", t, EAT.dine, EAT.leave, info, dine);
  if (phase === "enter") {
    if (t < EAT.synth) return synthStage(synth, t);
    if (t < off) return walkStage(t - EAT.synth);
    const lt = t - off;
    const f = deskFrame(table, plan, "enter", lt, EAT.dine, EAT.leave, info, dine);
    const k = lt / EAT.dine;
    const sit = 0.72;
    if (k < sit) {
      const p = carryPoint(f);
      f.hands.L = grip(p, { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
      f.held = [held("meal", null, 1, { at: sub3(p, rim(f)) })];
    } else {
      const q = (k - sit) / (1 - sit);
      const place = sm(q, 0.55, 0.92);
      const down = add3(tablePlate(plan), rim(f));
      const over = add3(down, [0, 0.12, 0]);
      const p = place < 0.5 ? lerp3(carryPoint(f), over, place * 2) : lerp3(over, down, place * 2 - 1);
      if (place < 1) {
        f.hands.L = grip(p, { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
        f.held = [held("meal", null, 1, { at: sub3(p, rim(f)) })];
      } else {
        const lw = f.hands.L;
        if (lw) f.hands.L = { ...lw, p: lerp3(down, lw.p, sm(q, 0.92, 1)) };
        f.held = [held("meal", null, 1, { at: tablePlate(plan) }), held("fork", null, sm(q, 0.92, 1), { at: add3(f.hands.R?.p ?? tablePlate(plan), [0, 0.02, 0]) })];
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
    f.held = gone < 1 ? [held("meal", null, 1 - gone, { at: tablePlate(plan) })] : [];
    return f;
  }
  const ms = mapStop(st, off);
  const side = standAt({ x: plan.side.x, y: plan.side.y }, plan.side.heading, t);
  if (ms && ms.phase === "enter" && ms.t / EAT.dine < DINE_SIT.pull) {
    const from = info.from;
    return standAt(from ? { x: from.x, y: from.y } : side, from ? from.heading : side.heading, t);
  }
  const at = ms ? chairAt(plan, ms.phase, ms.t, EAT.dine, EAT.leave, { cut: false, stopped: null }) : plan.work;
  const seatNow = (o: { x: number; y: number; heading: number }): Seat => ({ x: o.x, y: o.y, heading: o.heading, height: plan.height });
  if (k < EAT_CUT.scoot) return seatedOn(seatNow(lerpOrigin(at, plan.out, sm(k, 0, EAT_CUT.scoot))), t);
  if (k < EAT_CUT.rise) return sitPhase(side, seatNow(plan.out), 1 - (1 - DINE_SIT.turn) * ((k - EAT_CUT.scoot) / (EAT_CUT.rise - EAT_CUT.scoot)), t);
  return sitPhase(side, seatNow(plan.out), DINE_SIT.turn * (1 - (k - EAT_CUT.rise) / (1 - EAT_CUT.rise)), t);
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

function eatChair(st: FxState): { x: number; y: number; heading: number } {
  const plan = eatPlan();
  const off = EAT.synth + EAT.walk;
  if (st.move !== "eat" || st.phase === "idle") {
    const ms = mapStop(st.stopped, off);
    if (st.move === "eat" && st.cut && st.stopped && !(st.stopped.phase === "enter" && st.stopped.t < off) && !(ms && ms.phase === "enter" && ms.t / EAT.dine < DINE_SIT.pull)) return lerpOrigin(plan.out, plan.tucked, sm(st.after, 0, 0.9));
    return plan.tucked;
  }
  if (st.phase === "enter") return st.t < off ? plan.tucked : chairAt(plan, "enter", st.t - off, EAT.dine, EAT.leave, { cut: false, stopped: null });
  if (st.phase === "loop") return plan.work;
  if (st.cut && st.stopped?.phase === "enter" && st.stopped.t < off) return plan.tucked;
  const k = st.t / EAT.leave;
  if (!st.cut) return chairAt(plan, "enter", EAT.dine * (1 - k), EAT.dine, EAT.leave, { cut: false, stopped: null });
  const ms = mapStop(st.stopped, off);
  const at = ms ? chairAt(plan, ms.phase, ms.t, EAT.dine, EAT.leave, { cut: false, stopped: null }) : plan.work;
  if (ms && ms.phase === "enter" && ms.t / EAT.dine < DINE_SIT.pull) return lerpOrigin(at, plan.tucked, sm(k, 0.2, 1));
  return lerpOrigin(at, plan.out, sm(k, 0, EAT_CUT.scoot));
}

function lerpOrigin(a: { x: number; y: number; heading: number }, b: { x: number; y: number; heading: number }, k: number) {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, heading: a.heading + (b.heading - a.heading) * k };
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
  const glowPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.02, 24), fxMat("#a8ecf5", 1.6, 0.6));
  glowPlate.name = "fx.plate";
  live.overlay.add(glowPlate);
  const food = new THREE.Group();
  food.name = "fx.meal";
  const plateMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.014, 24), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.4 }));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(SALON_PROPS.plate.food, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#fbbf24", roughness: 0.7 }));
  dome.position.y = 0.008;
  plateMesh.name = "fx.meal.plate";
  dome.name = "fx.meal.food";
  food.add(plateMesh, dome);
  live.overlay.add(food);
  const w = live.place.w - 0.02;
  void w;
  return (st: FxState) => {
    const c = eatChair(st);
    if (chair) {
      chair.position.set(c.x, 0, c.y);
      chair.rotation.y = c.heading;
    }
    const active = st.move === "eat" && st.phase !== "idle";
    const onTable = active && (st.phase === "loop" || st.phase === "exit" || (st.phase === "enter" && st.t > EAT.synth + EAT.walk));
    if (hidden) hidden.visible = !onTable;
    const forming = active && st.phase === "enter" && st.t < EAT.t.take[1];
    for (const m of synthPlate) m.visible = !active;
    const form = forming ? sm(st.t, EAT.plate.form[0], EAT.plate.form[1]) : 0;
    const slide = forming ? sm(st.t, EAT.plate.slide[0], EAT.plate.slide[1]) : 0;
    const pz = -0.015 + 0.02 + (EAT.plate.z - 0.005) * slide;
    food.position.set(EAT.plate.x, COUNTER_H + 0.085, pz);
    food.scale.setScalar(0.3 + 0.7 * form);
    show(food, forming, form);
    glowPlate.position.set(EAT.plate.x, COUNTER_H + 0.09, pz);
    show(glowPlate, forming && form < 0.999, Math.sin(form * Math.PI));
    for (const r of ring) ((r as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = 1.2 + 2.5 * (forming ? bump(st.t, EAT.plate.form[0] - 0.2, EAT.plate.form[1] + 0.2) : 0);
  };
}

function bookPoint(s: Spot, out: number): Vec3 {
  return s.model(READ_BOOK.x, 1.22 + READ_BOOK.h / 2, 0.21 - READ_BOOK.d / 2 - READ_BOOK.inset + out);
}

function readSeat(): Seat {
  const s = chairSpot();
  const f = forwardOf(s.poseLook);
  return { x: s.pose.x + f.x * READ.seat, y: s.pose.y + f.y * READ.seat, heading: s.poseLook, height: READ.height, feet: READ.feet };
}

function readHold(f: Frame): Vec3 {
  return body(f, [0, READ.height + 0.124 + READ.hold.up, READ.hold.out]);
}

function bookCarry(f: Frame): Vec3 {
  return body(f, [READ.carry.side, READ.carry.up + f.body.hips[1], READ.carry.out]);
}

function shelfStage(s: Spot, t: number, reverse: boolean): Frame {
  const T = READ.t;
  const k = reverse ? READ.pull - t : t;
  const f = stepped(s, READ.step * (sm(k, 0, 0.5) - sm(k, T.back[0], T.back[1])), t);
  const reach = sm(k, T.reach[0], T.reach[1]);
  const slide = sm(k, T.slide[0], T.slide[1]);
  const lift = sm(k, T.lift[0], T.lift[1]);
  const spine = add3(bookPoint(s, 0.16 * slide), [0, READ_BOOK.h / 2 - 0.03, 0]);
  const p = lift > 0 ? lerp3(spine, bookCarry(f), lift) : spine;
  f.hands.R = grip(p, { w: Math.max(reach, lift > 0 ? 1 : 0), elbow: [-0.8, -0.8, -0.2], wrist: [0.4, 0, 0] });
  f.look = { p: bookPoint(s, 0), w: 0.7 * (1 - lift) };
  if (k >= T.reach[1]) f.held = [held("book", null, 1, { at: add3(p, [0, -(READ_BOOK.h / 2 - 0.03), 0]) })];
  return f;
}

function readWalk(d: number, t: number, back: boolean): Frame {
  const path = back ? walkRoute(chairSpot().stand, shelfSpot().stand) : walkRoute(shelfSpot().stand, chairSpot().stand);
  const total = pathOf(path).length;
  const f = settled(path, d, t, back ? shelfSpot().look : chairSpot().look, (total - d) / 2);
  const p = bookCarry(f);
  f.hands.R = grip(p, { elbow: [-0.8, -1, -0.2], wrist: [0.2, 0, 0] });
  f.held = [held("book", null, 1, { at: add3(p, [0, -(READ_BOOK.h / 2 - 0.03), 0]) })];
  return f;
}

function readPose(t: number, open: number): Frame {
  const seat = readSeat();
  const f = seatedOn(seat, t, 0, READ.feet);
  f.body.joints.spine[0] += 0.1;
  f.body.joints.head[0] += 0.28;
  f.body.joints.head[1] += 0.05 * Math.sin((t / READ.loop) * Math.PI * 4);
  const c = readHold(f);
  const half = 0.08 * open + 0.02;
  f.hands.L = grip(add3(c, dirToWorld(f.heading, [half, -0.01, 0])), { elbow: [0.8, -1, -0.3], wrist: [-0.7, 0, -0.4] });
  f.hands.R = grip(add3(c, dirToWorld(f.heading, [-half, -0.01, 0])), { elbow: [-0.8, -1, -0.3], wrist: [-0.7, 0, 0.4] });
  f.look = { p: c, w: 0.9 };
  f.held = open > 0.5 ? [held("open_book", null, 1, { at: c, rot: [0.75, 0, 0] })] : [held("book", null, 1, { at: c, rot: [0.75, 0, Math.PI / 2] })];
  return f;
}

function readFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const shelf = ctx.stops[0] ?? shelfSpot();
  const chair = chairSpot();
  const seat = readSeat();
  if (phase === "loop") {
    const f = readPose(t, 1);
    const [f0, f1] = READ.flip;
    const turnEnd = f0 + (f1 - f0) * 0.6;
    if (t > f0 && t < f1) {
      const c = readHold(f);
      const flip = sm(t, f0, turnEnd);
      const a = 0.12 + (Math.PI - 0.24) * flip;
      if (t < turnEnd + 0.05) f.held.push(held("page", null, 1, { at: add3(c, [0, 0.006, 0]), rot: [0.75, 0, a] }));
      const arc = add3(c, dirToWorld(f.heading, [-Math.cos(a) * 0.12, Math.sin(a) * 0.1, 0]));
      const home = f.hands.R!.p;
      const p = t < turnEnd ? lerp3(home, arc, sm(t, f0, f0 + 0.15)) : lerp3(arc, home, sm(t, turnEnd, f1));
      f.hands.R = grip(p, { elbow: [-0.8, -1, -0.3], wrist: [-0.7, 0, 0.4] });
    }
    return f;
  }
  if (phase === "enter") {
    if (t < READ.pull) return shelfStage(shelf, t, false);
    if (t < READ.pull + READ.walk) return readWalk((t - READ.pull) * 2, t, false);
    const k = (t - READ.pull - READ.walk) / READ.sit;
    const stand = standAt(chair.stand, chair.look, t);
    if (k < 0.7) {
      const f = sitDown(stand, seat, k / 0.7, t, READ.front);
      const p = bookCarry(f);
      f.hands.R = grip(p, { elbow: [-0.8, -1, -0.2], wrist: [0.2, 0, 0] });
      f.held = [held("book", null, 1, { at: add3(p, [0, -(READ_BOOK.h / 2 - 0.03), 0]) })];
      return f;
    }
    const q = sm(k, 0.7, 1);
    return q < 0.5 ? blend(readSeatedCarry(t, 1 - q * 2), readPose(t, 0), q * 2) : blend(readPose(t, 0), readPose(t, 1), q * 2 - 1);
  }
  const st = info.stopped;
  if (info.cut) {
    const seatedNow = !st || st.phase !== "enter" || st.t >= READ.pull + READ.walk + READ.sit * 0.7;
    if (!seatedNow) {
      const from = info.from;
      return standAt(from ? { x: from.x, y: from.y } : shelf.stand, from ? from.heading : shelf.look, t);
    }
    const stand = standAt(chair.stand, chair.look, t);
    return sitDown(stand, seat, 1 - t / READ_EXIT, t, READ.front);
  }
  if (t < READ.rise) {
    const k = t / READ.rise;
    if (k < 0.35) return blend(readPose(t, 1), readSeatedCarry(t, sm(k, 0.15, 0.35)), sm(k, 0, 0.2));
    const stand = standAt(chair.stand, chair.look, t);
    const f = sitDown(stand, seat, 1 - (k - 0.35) / 0.65, t, READ.front);
    const p = bookCarry(f);
    f.hands.R = grip(p, { elbow: [-0.8, -1, -0.2], wrist: [0.2, 0, 0] });
    f.held = [held("book", null, 1, { at: add3(p, [0, -(READ_BOOK.h / 2 - 0.03), 0]) })];
    return f;
  }
  if (t < READ.rise + READ.walk) return readWalk((t - READ.rise) * 2, t, true);
  return shelfStage(shelf, t - READ.rise - READ.walk, true);
}

function readSeatedCarry(t: number, side: number): Frame {
  const f = seatedOn(readSeat(), t, 0, READ.feet);
  const c = readHold(f);
  const p = lerp3(add3(c, dirToWorld(f.heading, [-0.02, -0.01, 0])), bookCarry(f), side);
  f.hands.R = grip(p, { elbow: [-0.8, -1, -0.3], wrist: [-0.7 * (1 - side), 0, 0.4 * (1 - side)] });
  f.held = [held("book", null, 1, { at: side > 0.5 ? add3(p, [0, -(READ_BOOK.h / 2 - 0.03), 0]) : c, rot: side > 0.5 ? [0, 0, 0] : [0.75, 0, Math.PI / 2] })];
  return f;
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
    { body: /^(hips|thigh\.[LR])$/, part: /^armchair\.seat$/ },
    { body: /^shin\.[LR]$/, part: /^armchair\.(seat|base)$/ },
    { body: /^(hand|forearm)\.R$/, part: /^shelf\.(pick|books)/ },
  ],
  frame: readFrame,
};

export function readFx(live: Live) {
  const pick = live.part("shelf.pick");
  return (st: FxState) => {
    ghostLive(live, st, READ.ghost);
    if (!pick) return;
    const active = st.move === "read" && st.phase !== "idle";
    let out = false;
    if (active && st.phase === "enter") out = st.t >= READ.t.reach[1];
    else if (active && st.phase === "loop") out = true;
    else if (active && st.phase === "exit") out = st.cut ? true : st.t < READ.rise + READ.walk + (READ.pull - READ.t.reach[1]);
    show(pick, !out || (st.cut && st.phase === "exit"), (screens(live, st) ? READ.ghost : 1) * (st.cut && st.phase === "exit" ? st.k : 1));
  };
}

export { THREE, lerpPt, fk, jointPoint };
