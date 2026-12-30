import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { buildProp } from "../../../fx/props";
import { snackProp } from "../../../fx/props/snacks";
import { PANTRY, bayOf } from "../../../items/pantry";
import { SNACKS, coverOf, kindOf, moveId, snackOfMove, type Snack } from "../../../items/snacks";
import { dirToWorld, type Frame, type Held } from "../../frame";
import { angleLerp } from "../../path";
import { bodyRot, inHand, mixHold, placed, toFace, type Aim, type Grip, type Hold } from "../../face";
import { add3, body, bump, held, lerp3, spotOf } from "../kit";
import type { Allow, Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { FRIDGE_FIT, SNACK, cabinetEnter, chestHold, doorSlide, type Fit } from "./fridge";
import { FRUIT, basketPoint, fruitEnter, fruitHold, fruitRestL, fruitSeatFrame } from "./seating";
import { grip, posed, sm } from "./common";
import { geoBox } from "../../../scene/geometry";

export const SNACKING = {
  prep: { tear: 1.9, lid: 1.9, wrap: 1.7, peel: 2.4, citrus: 2.6, none: 0.8 },
  loop: { pick: 3.2, bite: 3.0, spoon: 3.2 },
  bite: {
    pick: [0.5, 1.75, 0.38] as [number, number, number],
    bite: [0.3, 1.5, 0.36] as [number, number, number],
    spoon: [0.65, 1.9, 0.38] as [number, number, number],
  },
  chew: { from: 0.2, to: 1.3, nod: 0.03, rate: 14 },
  hold: {
    R: [-0.06, 0, 0.28] as Vec3,
    L: [0.08, -0.01, 0.28] as Vec3,
    up: 0.06,
  },
  standing: 1.16,
  seated: 1.184,
  pinch: [0, -0.008, 0.046] as Vec3,
  shift: [0, 0, -0.004] as Vec3,
  dip: { lift: 0.03, pitch: -Math.PI / 2, spoon: -1.15, rest: -0.55, depth: 0.012, above: 0.055 },
  tilt: -0.18,
  pull: { strip: [-0.09, 0.08, 0.02] as Vec3, lid: [-0.08, 0.09, 0.03] as Vec3, wrap: [-0.05, 0.1, 0.02] as Vec3 },
  strokes: 3,
  handoff: 0.45,
  fade: 0.2,
  turnBack: [0.35, 1] as [number, number],
};

export type Src = {
  item: string;
  enter: number;
  exit: number;
  level: number;
  enterFrame(s: Spot, t: number, info: Info, place: (p: Vec3, opacity: number, rot: Vec3, f: Frame) => Held[]): Frame;
  base(s: Spot, t: number, info: Info, work: (f: Frame, t: number) => Frame): Frame;
  exitFrame(s: Spot, t: number, info: Info, work: (f: Frame, t: number) => Frame): Frame;
  restL(f: Frame): Vec3;
  allow: Allow[];
  exitBlend?: number;
  // Where the pack is held as its opening begins, when not the house's own (the beach lounger's seated chest).
  chest?: (f: Frame) => Vec3;
};

function standRestL(f: Frame): Vec3 {
  return body(f, [0.17, 0.92 + f.body.hips[1], 0.0]);
}

function standRestR(f: Frame): Vec3 {
  return body(f, [-0.2, 0.9 + f.body.hips[1], 0.05]);
}

function pantryTake(s: Spot): Vec3 {
  return s.model(PANTRY.stock.x, PANTRY.split + PANTRY.stock.y + 0.05, PANTRY.stock.z);
}

function door(s: Spot): Spot {
  if (s.kind !== "pantry") return s;
  const shift = bayOf(s.place.w);
  return { ...s, model: (x, y, z) => s.model(x + shift, y, z), place: { ...s.place, w: PANTRY.bay } };
}

function cabinet(item: string, take: (s: Spot) => Vec3, allow: Allow[], fit: Fit): Src {
  return {
    item,
    enter: SNACK.enter,
    exit: SNACK.exit,
    level: SNACKING.standing,
    enterFrame: (s, t, _info, place) => cabinetEnter(door(s), t, take(door(s)), place, fit),
    base: (s, t, _info, work) => work(posed(s, s.poseLook, t), t),
    exitFrame: (s, t, info, work) => {
      const atDoor = info.cut && info.stopped?.phase === "enter" && info.stopped.t < SNACK.t.turn[0];
      const heading = atDoor ? angleLerp(s.look, s.poseLook, sm(t / SNACK.exit, SNACKING.turnBack[0], SNACKING.turnBack[1])) : s.poseLook;
      return work(posed(s, heading, t), t);
    },
    restL: standRestL,
    allow,
  };
}

function island(take?: (s: Spot) => Vec3): Src {
  return {
    item: "kitchen_island",
    enter: FRUIT.enter,
    exit: FRUIT.exit,
    level: SNACKING.seated,
    enterFrame: (s, t, info, place) => fruitEnter(s, t, info, (p, opacity, f) => place(p, opacity, [0, 0, 0], f), take),
    base: (s, t, info, work) => fruitSeatFrame(s, "loop", t, info, work),
    exitFrame: (s, t, info, work) => fruitSeatFrame(s, "exit", t, info, work),
    restL: fruitRestL,
    allow: [
      { body: /^(hips|thigh\.[LR])$/, part: /^stool\.(cushion|seat)$/ },
      { body: /^(hand|forearm)\.[LR]$/, part: /^island\.(fruit|bowl)$/ },
    ],
    exitBlend: 0.25,
  };
}

const SOURCES: Record<string, Src> = {
  fridge: cabinet("fridge", (s) => s.model(0.12, 1.24 + 0.018 + 0.05, 0.18), [
    { body: /^hand\.[LR]$/, part: /^fridge\.(handle|mount)$/ },
    { body: /^hand\.R$/, part: /^fridge\.(snack|floor)$/ },
  ], FRIDGE_FIT),
  pantry: cabinet("pantry", pantryTake, [
    { body: /^hand\.[LR]$/, part: /^pantry\.(handle|mount)$/ },
    { body: /^hand\.R$/, part: /^pantry\.(floor|stock)$/ },
  ], PANTRY.fit),
  kitchen_island: island(),
  basket: island(basketPoint),
};

type Shape = { grip: Grip; open: Vec3; span: number; stick: boolean };

const shapes = new Map<string, Shape>();

function meshes(o: THREE.Object3D, name: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh && m.name === name) out.push(m);
  });
  return out;
}

function centre(m: THREE.Mesh): THREE.Vector3 {
  m.geometry.computeBoundingBox();
  return geoBox(m.geometry).getCenter(new THREE.Vector3()).applyMatrix4(m.matrixWorld);
}

function support(m: THREE.Mesh, dir: THREE.Vector3): THREE.Vector3 {
  const inv = new THREE.Matrix3().setFromMatrix4(m.matrixWorld).transpose();
  const d = dir.clone().applyMatrix3(inv);
  const b = geoBox(m.geometry);
  return new THREE.Vector3(d.x >= 0 ? b.max.x : b.min.x, d.y >= 0 ? b.max.y : b.min.y, d.z >= 0 ? b.max.z : b.min.z).applyMatrix4(m.matrixWorld);
}

function arr(v: THREE.Vector3): Vec3 {
  return [v.x, v.y, v.z];
}

export function shapeOf(kind: string, palm?: Vec3): Shape {
  const key = `${kind}:${palm ?? ""}`;
  const hit = shapes.get(key);
  if (hit) return hit;
  const o = buildProp(kind);
  o.updateMatrixWorld(true);
  const data = snackProp(o);
  const tip = meshes(o, "prop.tip")[0];
  const handle = meshes(o, "prop.handle")[0];
  let g: Grip;
  if (tip && handle) {
    const tc = centre(tip);
    const hc = centre(handle);
    const axis = tc.clone().sub(hc).normalize();
    const along = support(tip, axis);
    const end = tc.clone().addScaledVector(axis, along.clone().sub(tc).dot(axis));
    const up = Math.abs(axis.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    g = { tip: arr(end), axis: arr(axis), up: arr(up), grip: palm ?? data.grip };
  } else if (tip) {
    const c = centre(tip);
    const r = geoBox(tip.geometry).getSize(new THREE.Vector3()).x / 2;
    g = { tip: [c.x, c.y, c.z - r], axis: [0, 0, -1], up: [0, 1, 0], grip: palm ?? data.grip };
  } else {
    g = { tip: data.open, axis: [0, 0, -1], up: [0, 1, 0], grip: palm ?? data.grip };
  }
  const out = { grip: g, open: data.open, span: data.span, stick: !!(tip && handle) };
  shapes.set(key, out);
  return out;
}

const AIM: Aim = { point: "mouth", axis: [0, 0, -1], up: [0, 1, 0], shift: SNACKING.shift };

export function prepOf(s: Snack): number {
  const P = SNACKING.prep;
  switch (coverOf(s)) {
    case "strip":
      return P.tear;
    case "lid":
      return P.lid;
    case "wrap":
      return P.wrap;
    case "peel":
      return s.eat === "pick" ? P.citrus : P.peel;
    default:
      return P.none;
  }
}

function level(src: Src, f: Frame, local: Vec3): Vec3 {
  return body(f, [local[0], src.level + local[1], local[2]]);
}

function heldAt(kind: string, h: Hold, f: Frame, opacity: number): Held {
  return held(kind, null, opacity, { at: h.at, rot: bodyRot(h, f.heading) });
}

function holdL(src: Src, f: Frame, s: Snack): Hold {
  const sh = shapeOf(kindOf(s));
  return inHand(sh.grip, level(src, f, SNACKING.hold.L), f.heading, [SNACKING.tilt, 0, 0]);
}

function inRight(f: Frame, s: Snack, p: Vec3, rot: Vec3): Hold {
  const sh = shapeOf(kindOf(s));
  const lifted: Vec3 = s.eat === "bite" ? p : add3(p, dirToWorld(f.heading, [sh.span, 0, 0]));
  return inHand(sh.grip, lifted, f.heading, rot);
}

function biteRest(src: Src, f: Frame, s: Snack): Hold {
  const sh = shapeOf(kindOf(s));
  return inHand(sh.grip, level(src, f, SNACKING.hold.R), f.heading, [sh.stick ? Math.PI / 2 : 0, 0, 0]);
}

function worldOf(h: Hold, local: Vec3): Vec3 {
  const v = new THREE.Vector3(local[0], local[1], local[2]).applyQuaternion(h.quat);
  return [h.at[0] + v.x, h.at[1] + v.y, h.at[2] + v.z];
}

function byTip(g: Grip, tip: Vec3, quat: THREE.Quaternion): Hold {
  const v = new THREE.Vector3(g.tip[0], g.tip[1], g.tip[2]).applyQuaternion(quat);
  const at: Vec3 = [tip[0] - v.x, tip[1] - v.y, tip[2] - v.z];
  const gv = new THREE.Vector3(g.grip[0], g.grip[1], g.grip[2]).applyQuaternion(quat);
  return { at, quat: quat.clone(), grip: [at[0] + gv.x, at[1] + gv.y, at[2] + gv.z] };
}

function quatOf(f: Frame, rot: Vec3): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], f.heading + rot[1], rot[2], "YXZ"));
}

function chew(f: Frame, t: number, from: number): void {
  const C = SNACKING.chew;
  const k = bump(t, from + C.from, from + C.to + 1);
  f.body.joints.head[0] += C.nod * k * Math.sin(t * C.rate);
}

function hand(p: Vec3, side: "L" | "R"): ReturnType<typeof grip> {
  return grip(p, side === "L" ? { w: 1, elbow: [0.8, -0.9, -0.2], wrist: [-0.2, 0, -0.3] } : { w: 1, elbow: [-0.8, -0.9, -0.2], wrist: [-0.2, 0, 0.3] });
}

function pickRest(f: Frame, s: Snack, c: Hold): Vec3 {
  const open = worldOf(c, shapeOf(kindOf(s)).open);
  return add3(open, add3(dirToWorld(f.heading, [-0.05, 0, 0.02]), [0, SNACKING.hold.up, 0]));
}

function dipHold(f: Frame, s: Snack, c: Hold): Hold {
  const piece = shapeOf(kindOf(s, "piece"), SNACKING.pinch);
  const open = worldOf(c, shapeOf(kindOf(s)).open);
  return placed(piece.grip, add3(open, [0, SNACKING.dip.lift + SNACKING.pinch[2] - 0.02, 0]), quatOf(f, [SNACKING.dip.pitch, 0, 0]));
}

function pickLoop(src: Src, f: Frame, s: Snack, t: number): Frame {
  const B = SNACKING.bite.pick;
  const c = holdL(src, f, s);
  const rest = pickRest(f, s, c);
  const dip = dipHold(f, s, c);
  const piece = shapeOf(kindOf(s, "piece"), SNACKING.pinch);
  const face = toFace(f, piece.grip, AIM, { face: 1 });
  const bite = bump(t, ...B);
  const edge = (B[1] - B[0] - B[2]) / 2;
  const eaten = B[1] - edge;
  let p: Vec3;
  let h: Hold | null = null;
  if (t < B[0]) p = lerp3(rest, dip.grip, sm(t, 0, B[0]));
  else if (t < B[1]) {
    h = mixHold(dip, face, bite);
    p = h.grip;
  } else p = lerp3(dip.grip, rest, sm(t, B[1], B[1] + 0.55));
  f.hands.L = hand(c.grip, "L");
  f.hands.R = hand(p, "R");
  const out: Held[] = [heldAt(kindOf(s), c, f, 1)];
  const o = sm(t, B[0] - SNACKING.fade, B[0]) * (1 - sm(t, eaten, eaten + SNACKING.fade));
  if (o > 0.001) out.push(heldAt(kindOf(s, "piece"), h ?? dip, f, o));
  f.held = out;
  chew(f, t, eaten);
  return f;
}

function biteLoop(src: Src, f: Frame, s: Snack, t: number): Frame {
  const B = SNACKING.bite.bite;
  const sh = shapeOf(kindOf(s));
  const rest = biteRest(src, f, s);
  const face = toFace(f, sh.grip, AIM, { face: 1 });
  const bite = bump(t, ...B);
  const h = bite > 0 ? mixHold(rest, face, bite) : rest;
  f.hands.R = hand(h.grip, "R");
  f.hands.L = hand(src.restL(f), "L");
  f.held = [heldAt(kindOf(s), h, f, 1)];
  chew(f, t, B[1] - (B[1] - B[0] - B[2]) / 2);
  return f;
}

function spoonRest(f: Frame, s: Snack, c: Hold): Hold {
  const sp = shapeOf(kindOf(s, "spoon"));
  const open = worldOf(c, shapeOf(kindOf(s)).open);
  return byTip(sp.grip, add3(open, [0, SNACKING.dip.above, 0]), quatOf(f, [SNACKING.dip.rest, -0.5, 0]));
}

function spoonDip(f: Frame, s: Snack, c: Hold): Hold {
  const sp = shapeOf(kindOf(s, "spoon"));
  const open = worldOf(c, shapeOf(kindOf(s)).open);
  return byTip(sp.grip, add3(open, [0, -SNACKING.dip.depth, 0]), quatOf(f, [SNACKING.dip.spoon, -0.5, 0]));
}

function spoonLoop(src: Src, f: Frame, s: Snack, t: number): Frame {
  const B = SNACKING.bite.spoon;
  const c = holdL(src, f, s);
  const sp = shapeOf(kindOf(s, "spoon"));
  const rest = spoonRest(f, s, c);
  const dip = spoonDip(f, s, c);
  const face = toFace(f, sp.grip, AIM, { face: 1 });
  const bite = bump(t, ...B);
  let h: Hold;
  if (t < B[0]) h = mixHold(rest, dip, sm(t, 0, B[0] - 0.1));
  else if (t < B[1]) h = mixHold(dip, face, bite);
  else h = mixHold(dip, rest, sm(t, B[1], B[1] + 0.6));
  f.hands.L = hand(c.grip, "L");
  f.hands.R = hand(h.grip, "R");
  f.held = [heldAt(kindOf(s), c, f, 1), heldAt(kindOf(s, "spoon"), h, f, 1)];
  chew(f, t, B[1] - (B[1] - B[0] - B[2]) / 2);
  return f;
}

export function loopWork(src: Src, s: Snack, f: Frame, t: number): Frame {
  if (s.eat === "pick") return pickLoop(src, f, s, t);
  if (s.eat === "spoon") return spoonLoop(src, f, s, t);
  return biteLoop(src, f, s, t);
}

export function startHold(src: Src, f: Frame, s: Snack): Hold {
  const p = src.chest ? src.chest(f) : src.item === "kitchen_island" ? fruitHold(f) : chestHold(f);
  return inRight(f, s, p, [0, 0, 0]);
}

export function prepWork(src: Src, s: Snack, f: Frame, t: number): Frame {
  const P = prepOf(s);
  const cover = coverOf(s);
  const start = startHold(src, f, s);
  const k = t / P;
  if (s.eat === "bite") {
    const end = biteRest(src, f, s);
    const out: Held[] = [];
    if (cover !== "wrap" && cover !== "peel") {
      const h = mixHold(start, end, sm(t, 0, Math.min(0.6, P * 0.4)));
      f.hands.R = hand(h.grip, "R");
      f.hands.L = hand(src.restL(f), "L");
      f.held = [heldAt(kindOf(s), h, f, 1)];
      f.look = { p: worldOf(h, shapeOf(kindOf(s)).grip.tip), w: 0.6 };
      return f;
    }
    const sh = shapeOf(kindOf(s));
    const steady = inHand(sh.grip, level(src, f, SNACKING.hold.L), f.heading, [sh.stick ? Math.PI / 2 : 0, 0, 0]);
    const give = SNACKING.handoff;
    const h = t < P - give ? mixHold(start, steady, sm(t, 0, give)) : mixHold(steady, end, sm(t, P - give, P));
    const lOn = sm(t, 0, give * 0.8) * (1 - sm(t, P - give * 0.4, P));
    f.hands.L = hand(lerp3(src.restL(f), h.grip, lOn), "L");
    const tipW = worldOf(h, sh.grip.tip);
    const work0 = give;
    const work1 = P - give;
    let rp: Vec3 = h.grip;
    let main = 1;
    if (cover === "wrap") {
      const pull = sm(t, work0 + 0.15, work1 - 0.1);
      const off = dirToWorld(f.heading, SNACKING.pull.wrap);
      const at = lerp3([0, 0, 0], off, pull);
      const grab = add3(tipW, at);
      if (t >= work0 && t < work1) rp = lerp3(h.grip, grab, sm(t, work0, work0 + 0.15));
      else if (t >= work1) rp = lerp3(add3(tipW, off), h.grip, sm(t, work1, P - give * 0.4));
      out.push(held(kindOf(s, "cover"), null, 1 - sm(t, work1 - 0.2, work1 + 0.1), { at: add3(h.at, at), rot: bodyRot(h, f.heading) }));
    } else {
      const n = SNACKING.strokes;
      const q = sm(t, work0 + 0.1, work1 - 0.05);
      const stroke = (q * n) % 1;
      const down = lerp3(tipW, worldOf(h, sh.grip.grip), 0.7);
      const path = lerp3(tipW, down, Math.sin(stroke * Math.PI));
      if (t >= work0 && t < work1) rp = lerp3(h.grip, path, sm(t, work0, work0 + 0.15));
      else if (t >= work1) rp = lerp3(tipW, h.grip, sm(t, work1, P - give * 0.4));
      main = q;
      out.push(held(kindOf(s, "cover"), null, 1 - q, { at: h.at, rot: bodyRot(h, f.heading) }));
    }
    f.hands.R = hand(rp, "R");
    out.unshift(heldAt(kindOf(s), h, f, main));
    f.held = out;
    f.look = { p: tipW, w: 0.6 };
    return f;
  }
  const c = holdL(src, f, s);
  const move = sm(t, 0, Math.min(0.55, P * 0.3));
  const box = mixHold(start, c, move);
  const sh = shapeOf(kindOf(s));
  const rightSide = worldOf(box, [-sh.span, 0, 0]);
  f.hands.L = hand(lerp3(src.restL(f), box.grip, sm(t, 0, 0.35)), "L");
  const out: Held[] = [];
  let main = 1;
  const open = worldOf(box, sh.open);
  const rest = s.eat === "spoon" ? spoonRest(f, s, c).grip : pickRest(f, s, c);
  const hand0 = Math.min(0.55, P * 0.5);
  let rp: Vec3 = t < hand0 ? rightSide : lerp3(rightSide, rest, sm(t, hand0, P));
  if (cover === "strip" || cover === "lid") {
    const pull = sm(t, 0.75, 1.3);
    const off = dirToWorld(f.heading, cover === "strip" ? SNACKING.pull.strip : SNACKING.pull.lid);
    const at = add3(box.at, lerp3([0, 0, 0], off, pull));
    const grabAt = add3(open, dirToWorld(f.heading, [-sh.span * 0.35, 0.012, 0]));
    if (t >= 0.5) rp = t < 0.75 ? lerp3(rightSide, grabAt, sm(t, 0.5, 0.75)) : t < 1.3 ? add3(grabAt, lerp3([0, 0, 0], off, pull)) : lerp3(add3(grabAt, off), rest, sm(t, 1.3, P));
    out.push(held(kindOf(s, "cover"), null, 1 - sm(t, 1.15, 1.45), { at, rot: bodyRot(box, f.heading) }));
  } else if (cover === "peel") {
    const n = SNACKING.strokes;
    const q = sm(t, 0.6, P - 0.3);
    const stroke = (q * n) % 1;
    const top = add3(open, [0, 0.01, 0]);
    const side = add3(worldOf(box, [-sh.span, sh.open[1] * 0.4, 0]), dirToWorld(f.heading, [-0.01, 0, 0]));
    if (t >= 0.5) rp = t < P - 0.3 ? lerp3(top, side, Math.sin(stroke * Math.PI)) : lerp3(top, rest, sm(t, P - 0.3, P));
    if (t >= 0.5 && t < 0.6) rp = lerp3(rightSide, top, sm(t, 0.5, 0.6));
    main = q;
    out.push(held(kindOf(s, "cover"), null, 1 - q, { at: box.at, rot: bodyRot(box, f.heading) }));
  }
  if (s.eat === "spoon") {
    const sp = spoonRest(f, s, c);
    const o = sm(t, P - 0.45, P - 0.15);
    if (o > 0.001) out.push(heldAt(kindOf(s, "spoon"), sp, f, o));
    if (t >= P - 0.45) rp = lerp3(rp, sp.grip, sm(t, P - 0.45, P - 0.15));
  }
  f.hands.R = hand(rp, "R");
  out.unshift(heldAt(kindOf(s), box, f, main));
  f.held = out;
  f.look = { p: open, w: 0.6 * Math.min(1, k * 3) };
  return f;
}

function takenAt(s: Snack): (p: Vec3, opacity: number, rot: Vec3, f: Frame) => Held[] {
  return (p, opacity, rot, f) => {
    const h = inRight(f, s, p, rot);
    const out = [heldAt(kindOf(s), h, f, coverOf(s) === "peel" ? 0 : opacity)];
    if (coverOf(s)) out.push(heldAt(kindOf(s, "cover"), h, f, opacity));
    return out;
  };
}

function snackFrame(src: Src, s: Snack, P: number) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const spot = spotOf(ctx);
    if (phase === "enter" && t < src.enter) return src.enterFrame(spot, t, info, takenAt(s));
    if (phase === "enter") return src.base(spot, t - src.enter, info, (f, lt) => prepWork(src, s, f, Math.min(lt, P)));
    if (phase === "loop") return src.base(spot, t, info, (f, lt) => loopWork(src, s, f, lt));
    if (info.cut) return src.exitFrame(spot, t, info, (f) => f);
    return src.exitFrame(spot, t, info, (f) => {
      const g = loopWork(src, s, f, 0);
      const k = t / src.exit;
      const fade = src.item === "kitchen_island" ? 1 - sm(k, 0, 0.3) : 1 - sm(k, 0, 0.8);
      g.held = g.held.map((h) => ({ ...h, opacity: h.opacity * fade }));
      if (src.item !== "kitchen_island") {
        const r = sm(k, 0, 1);
        if (g.hands.R) g.hands.R = { ...hand(lerp3(g.hands.R.p, standRestR(g), r), "R"), w: 1 - r };
        if (g.hands.L) g.hands.L = { ...hand(lerp3(g.hands.L.p, standRestL(g), r), "L"), w: 1 - r };
      }
      return g;
    });
  };
}

export function snackMove(s: Snack): MoveDef {
  const src = SOURCES[s.source === "basket" ? "basket" : s.item];
  const P = prepOf(s);
  return {
    id: moveId(s),
    group: "idle_time",
    item: s.item,
    held: kindOf(s),
    enter: src.enter + P,
    loop: SNACKING.loop[s.eat],
    exit: src.exit,
    facing: "pose",
    face: 1,
    exitBlend: src.exitBlend,
    allow: src.allow,
    frame: snackFrame(src, s, P),
  };
}

export function snackMoves(item: string): MoveDef[] {
  return SNACKS.filter((s) => s.item === item).map(snackMove);
}

export function contactWindow(s: Snack): [number, number] {
  const b = SNACKING.bite[s.eat];
  const edge = (b[1] - b[0] - b[2]) / 2;
  return [b[0] + edge, b[1] - edge];
}

export function contactKind(s: Snack): string {
  if (s.eat === "pick") return kindOf(s, "piece");
  if (s.eat === "spoon") return kindOf(s, "spoon");
  return kindOf(s);
}

export function pantryFx(live: Live) {
  const door = live.part("pantry.door");
  const base = door ? door.position.x : 0;
  return (st: FxState) => {
    const active = snackOfMove(st.move)?.item === "pantry";
    let slide = active ? doorSlide(st.phase, st.t, PANTRY.fit.travel) : 0;
    if (active && st.phase === "exit" && st.stopped?.phase === "enter") slide = doorSlide("enter", st.stopped.t, PANTRY.fit.travel) * (1 - sm(st.k, SNACK.shut[0], SNACK.shut[1]));
    if (door) door.position.x = base + slide;
  };
}
