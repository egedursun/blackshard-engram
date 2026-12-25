import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { TERRACE_PROPS, TERRACE_TONES } from "../../../fx/props/terrace";
import { G, mat } from "../../../items/kit";
import { TERRACE_ITEMS } from "../../../items/terrace";
import { blend, type Frame } from "../../frame";
import { inHand, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { bow } from "../salon/common";
import { spotOf } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase, Spot } from "../types";
import { fadeHeld, lookTo, near, reachTo, seg, smooth, stand, step } from "../private/util";
import { holdAt, hump, mix3, toView, ventOf } from "./common";
import { EMBER_AT, mouthOf, smokeLayer, tipOf } from "./smoke";

const P = TERRACE_PROPS.cigarette;
const A = TERRACE_ITEMS.ashtray;

export const CIGARETTE = {
  enter: 8.0,
  loop: 9.0,
  exit: 3.6,
  enterMarks: [0, 0.9, 1.7, 2.5, 3.3, 4.2, 5.6, 6.4, 7.2, 8.0],
  loopMarks: [0, 1.1, 2.1, 3.0, 4.6, 5.6, 6.5, 7.4, 9.0],
  exitMarks: [0, 0.9, 1.7, 2.2, 3.6],
  cutMarks: [0, 0.4, 0.55, 1.0],
  lit: 0.45,
  lean: 0.22,
  ashLook: 0.2,
  rail: { ahead: 0.4, y: 1.03, side: -0.2 },
  rest: { right: 0.17, ahead: 0.3, y: 1.04 },
  pick: 0.05,
  tap: 0.09,
  sip: [0.0, 1.0, 0.8] as [number, number, number],
  elbowR: [-0.9, -0.6, -0.1] as Vec3,
  elbowL: [0.9, -0.5, -0.2] as Vec3,
  grip: { tip: [0, P.palm, P.len / 2], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.02, -0.035] } as Grip,
  lips: { point: "mouth", axis: [0, 0.3, -1], up: [0.25, 1, 0.3] } as Aim,
  restRot: [0.25, Math.PI + 0.5, 0] as Vec3,
  lighterUp: 0.1,
};

const C = CIGARETTE;

type Geo = { s: Spot; home: Frame; rail: (t: number) => Frame; caseAt: Vec3; lighterAt: Vec3; bowl: Vec3; stub: Vec3 };

function geo(ctx: Ctx, t: number): Geo {
  const s = spotOf(ctx);
  const rail = (tt: number) => {
    const f = bow(stand(s.pose, s.poseLook, tt), C.lean);
    reachTo(f, "L", near(f, C.rail.side, C.rail.ahead, C.rail.y), 1, { elbow: C.elbowL, wrist: [0.4, 0, -0.3] });
    return f;
  };
  return {
    s,
    home: stand(s.stand, s.look, t),
    rail,
    caseAt: s.model(A.caseAt[0], A.h + 0.012 + C.pick, A.caseAt[1]),
    lighterAt: s.model(A.lighterAt[0], A.h + 0.006 + C.pick, A.lighterAt[1]),
    bowl: s.model(0, A.h + C.tap, 0),
    stub: s.model(A.stubAt[0], A.h + 0.035, A.stubAt[1]),
  };
}

const restPalm = (f: Frame): Vec3 => near(f, C.rest.right, C.rest.ahead, C.rest.y);
const restHold = (f: Frame): Hold => inHand(C.grip, restPalm(f), f.heading, C.restRot);
const lipsHold = (f: Frame): Hold => toFace(f, C.grip, C.lips);
const pickHold = (f: Frame, p: Vec3): Hold => inHand(C.grip, p, f.heading, [0, Math.PI / 2, 0]);

function emberWorld(h: Hold): Vec3 {
  const p = new THREE.Vector3(...EMBER_AT.cigarette).applyQuaternion(h.quat).add(new THREE.Vector3(...h.at));
  return [p.x, p.y, p.z];
}

function holding(f: Frame, h: Hold, kind = "cigarette", hand: "R" | null = "R", opacity = 1): Frame {
  if (hand) reachTo(f, "R", h.grip, 1, { elbow: C.elbowR, wrist: [0.3, 0, 0.3] });
  f.held = [...f.held.filter((x) => x.kind !== kind), holdAt(kind, f, h, hand, opacity)];
  return f;
}

function smoking(g: Geo, t: number): Frame {
  const f = g.rail(t);
  const q = seg(t, C.loopMarks);
  const view = toView(f, 1.6);
  const gaze = q.i === 3 ? hump(q.k, 0, 1) : 0;
  lookTo(f, q.i === 4 || q.i === 5 ? g.bowl : [view[0], view[1] + 0.25 * gaze, view[2]], q.i === 4 || q.i === 5 ? C.ashLook : 0.5);
  const rest = restHold(f);
  const lips = lipsHold(f);
  const over = pickHold(f, g.bowl);
  const tap = pickHold(f, [g.bowl[0], g.bowl[1] - 0.025 * hump(q.k, 0.2, 0.8), g.bowl[2]]);
  let h = rest;
  if (q.i === 0) h = mixHold(rest, lips, smooth(q.k));
  else if (q.i === 1) h = lips;
  else if (q.i === 2) h = mixHold(lips, rest, smooth(q.k));
  else if (q.i === 4) h = mixHold(rest, over, smooth(q.k));
  else if (q.i === 5) h = tap;
  else if (q.i === 6) h = mixHold(over, rest, smooth(q.k));
  return holding(f, h);
}

function enterFrame(g: Geo, t: number): Frame {
  const q = seg(t, C.enterMarks);
  const rail = g.rail(t);
  if (q.i === 0) {
    const f = step(g.home, rail, q.k);
    reachTo(f, "R", mix3(restPalm(f), g.caseAt, q.k), smooth(q.k), { elbow: C.elbowR });
    if (f.hands.L) f.hands.L = { ...f.hands.L, w: smooth(q.k) };
    lookTo(f, g.caseAt, 0.7);
    return f;
  }
  const f = rail;
  if (q.i === 1) {
    lookTo(f, g.caseAt, 0.7);
    reachTo(f, "R", [g.caseAt[0], g.caseAt[1] + 0.015 * hump(q.k, 0.2, 0.7), g.caseAt[2]], 1, { elbow: C.elbowR, wrist: [-0.4, 0, 0] });
    if (q.k > 0.6) f.held = [holdAt("cigarette_fresh", f, pickHold(f, f.hands.R!.p.map((v, i) => (i === 1 ? v + (f.rootY ?? 0) : v)) as Vec3))];
    return f;
  }
  if (q.i === 2) {
    lookTo(f, g.caseAt, 0.6 * (1 - q.k));
    return holding(f, mixHold(pickHold(f, g.caseAt), lipsHold(f), smooth(q.k)), "cigarette_fresh");
  }
  const lips = lipsHold(f);
  const tip = emberWorld(lips);
  const flame: Vec3 = [tip[0], tip[1] - C.lighterUp, tip[2]];
  if (q.i === 3) {
    holding(f, lips, "cigarette_fresh", null);
    lookTo(f, g.lighterAt, 0.5);
    reachTo(f, "R", mix3(lips.grip, g.lighterAt, q.k, -0.04), 1, { elbow: C.elbowR, wrist: [0.3, 0, 0.3] });
    if (q.k > 0.75) f.held.push({ kind: "lighter", hand: "R", opacity: 1, rot: [0, 0, 0] });
    return f;
  }
  if (q.i === 4) {
    holding(f, lips, "cigarette_fresh", null);
    reachTo(f, "R", mix3(g.lighterAt, flame, q.k, 0.05), 1, { elbow: C.elbowR });
    reachTo(f, "L", mix3(near(f, C.rail.side, C.rail.ahead, C.rail.y), [flame[0] + 0.03, flame[1] + 0.01, flame[2]], q.k), 1, { elbow: C.elbowL, wrist: [0.2, 0, -0.6] });
    f.held.push({ kind: "lighter", hand: "R", opacity: 1, rot: [0, 0, 0] });
    lookTo(f, tip, 0.4);
    return f;
  }
  if (q.i === 5) {
    const lit = q.k >= C.lit;
    holding(f, lips, lit ? "cigarette" : "cigarette_fresh", null);
    reachTo(f, "R", flame, 1, { elbow: C.elbowR });
    reachTo(f, "L", [flame[0] + 0.03, flame[1] + 0.01, flame[2]], 1, { elbow: C.elbowL, wrist: [0.2, 0, -0.6] });
    f.held.push({ kind: q.k > 0.08 && q.k < 0.9 ? "lighter_lit" : "lighter", hand: "R", opacity: 1, rot: [0, 0, 0] });
    lookTo(f, tip, 0.4);
    return f;
  }
  if (q.i === 6) {
    holding(f, lips, "cigarette", null);
    reachTo(f, "R", mix3(flame, g.lighterAt, q.k, 0.04), 1, { elbow: C.elbowR });
    reachTo(f, "L", mix3([flame[0] + 0.03, flame[1] + 0.01, flame[2]], near(f, C.rail.side, C.rail.ahead, C.rail.y), q.k), 1, { elbow: C.elbowL, wrist: [0.4, 0, -0.3] });
    if (q.k < 0.85) f.held.push({ kind: "lighter", hand: "R", opacity: 1, rot: [0, 0, 0] });
    lookTo(f, g.lighterAt, 0.5);
    return f;
  }
  if (q.i === 7) {
    const w = smooth(q.k);
    if (q.k < 0.7) {
      holding(f, lips, "cigarette", null);
      const wp = near(f, 0.16, 0.42, 1.2);
      const k = q.k / 0.7;
      reachTo(f, "R", k < 0.5 ? mix3(g.lighterAt, wp, k * 2) : mix3(wp, lips.grip, (k - 0.5) * 2), 1, { elbow: C.elbowR, wrist: [0.3, 0, 0.3] });
    } else holding(f, lips);
    void w;
    return f;
  }
  const done = blend(f, smoking(g, 0), smooth(q.k));
  done.held = [];
  return holding(done, mixHold(lipsHold(done), restHold(done), smooth(q.k)));
}

function exitFrame(g: Geo, t: number, info: Info): Frame {
  if (info.cut) {
    const q = seg(t / C.exit, C.cutMarks);
    const from = info.from ?? smoking(g, 0);
    const end = stand(g.s.stand, g.s.look, t);
    const start: Vec3 = from.hands.R ? [from.hands.R.p[0], from.hands.R.p[1] + (from.rootY ?? 0), from.hands.R.p[2]] : restPalm(from);
    const fade = 1 - smooth(q.i === 0 ? q.k : 1);
    if (q.i === 0) {
      const f = blend(from, g.rail(t), smooth(q.k));
      const palm = mix3(start, g.stub, q.k);
      reachTo(f, "R", palm, 1, { elbow: C.elbowR });
      f.held = from.held.map((h) => (/^cigarette/.test(h.kind) ? holdAt(h.kind, f, pickHold(f, palm), "R", h.opacity * fade) : { ...h, opacity: h.opacity * fade }));
      return f;
    }
    if (q.i === 1) {
      const f = g.rail(t);
      reachTo(f, "R", g.stub, 1 - smooth(q.k), { elbow: C.elbowR });
      return f;
    }
    return step(g.rail(t), end, q.k);
  }
  const q = seg(t, C.exitMarks);
  const f = g.rail(t);
  if (q.i === 0) {
    lookTo(f, g.bowl, 0.7);
    return holding(f, mixHold(restHold(f), pickHold(f, g.stub), smooth(q.k)));
  }
  if (q.i === 1) {
    lookTo(f, g.bowl, 0.7);
    const twist = Math.sin(q.k * Math.PI * 3) * 0.3;
    const h = inHand(C.grip, [g.stub[0], g.stub[1] - 0.01 * q.k, g.stub[2]], f.heading, [0, Math.PI / 2 + twist, 0]);
    return holding(f, h, "cigarette", "R", 1 - smooth((q.k - 0.4) / 0.6));
  }
  if (q.i === 2) {
    reachTo(f, "R", mix3(g.stub, restPalm(f), q.k, 0.03), 1 - smooth(q.k), { elbow: C.elbowR });
    return f;
  }
  return step(f, stand(g.s.stand, g.s.look, t), q.k);
}

function cigaretteFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx, t);
  if (phase === "enter") return enterFrame(g, t);
  if (phase === "loop") return smoking(g, t);
  return exitFrame(g, t, info);
}

export type CigaretteShown = { draw: number; exhale: number; stub: number; caseOpen: number; lighterDown: boolean; smoke: number };

export function cigaretteShown(st: FxState): CigaretteShown {
  const idle: CigaretteShown = { draw: 0, exhale: 0, stub: 0, caseOpen: 0, lighterDown: true, smoke: 0 };
  if (st.move !== "cigarette" || st.phase === "idle") return st.after > 0 ? { ...idle, stub: 1 } : idle;
  if (st.phase === "enter") {
    const q = seg(st.t, C.enterMarks);
    const draw = q.i === 5 && q.k >= C.lit ? hump(q.k, C.lit, 1) : 0;
    return { ...idle, draw, exhale: q.i === 8 ? q.k : 0, caseOpen: q.i === 1 ? hump(q.k, 0, 1) : 0, lighterDown: !(q.i === 3 && q.k > 0.75) && q.i !== 4 && q.i !== 5 && !(q.i === 6 && q.k < 0.85), smoke: q.i > 5 || (q.i === 5 && q.k >= C.lit) ? 1 : 0 };
  }
  if (st.phase === "loop") {
    const q = seg(st.t, C.loopMarks);
    return { ...idle, draw: q.i === 1 ? hump(q.k, 0, 1) : 0, exhale: q.i === 3 ? q.k : 0, smoke: 1 };
  }
  if (st.cut) {
    const q = seg(st.t / C.exit, C.cutMarks);
    return { ...idle, stub: q.i >= 1 || q.k > 0.8 ? 1 : 0, smoke: q.i === 0 ? 1 : 0 };
  }
  const q = seg(st.t, C.exitMarks);
  return { ...idle, stub: q.i >= 2 || (q.i === 1 && q.k > 0.5) ? 1 : 0, smoke: q.i === 0 ? 1 : q.i === 1 ? 1 - q.k : 0 };
}

function cigaretteFx(live: Live) {
  const smoke = smokeLayer(live.root, ventOf(live));
  const lighter = live.part("ashtray.lighter");
  const stub = new THREE.Group();
  stub.name = "fx.ashtray.stub";
  const butt = new THREE.Mesh(G.cyl(P.r, P.r, P.filter + 0.008, 10), mat(TERRACE_TONES.filter, { rough: 0.75 }));
  butt.name = "fx.ashtray.butt";
  butt.rotation.set(Math.PI / 2, 0, 0.7);
  stub.add(butt);
  stub.position.set(A.stubAt[0], A.h + 0.004, A.stubAt[1]);
  stub.visible = false;
  live.overlay.add(stub);
  return (st: FxState) => {
    const v = cigaretteShown(st);
    if (lighter) lighter.visible = v.lighterDown;
    stub.visible = v.stub > 0;
    const a = st.actor;
    const tip = a ? tipOf(a, ["cigarette"], EMBER_AT.cigarette) : null;
    const mouth = a && v.exhale > 0 ? mouthOf(a) : null;
    const world = live.model.parent!;
    world.updateMatrixWorld(true);
    const rest = new THREE.Vector3(A.stubAt[0], A.h + 0.012, A.stubAt[1]).applyMatrix4(world.matrixWorld);
    const sources = tip && v.smoke > 0 ? [{ key: "tip", at: tip, k: 0.5 + 0.5 * v.draw }] : v.stub > 0 && st.phase !== "idle" ? [{ key: "stub", at: [rest.x, rest.y, rest.z] as Vec3, k: 0.4 }] : [];
    smoke.update(st.time, sources, mouth ? { ...mouth, k: v.exhale } : null, tip ? { at: tip, k: v.draw } : null);
  };
}

export const CIGARETTE_KITS: Kit[] = [
  {
    kind: "ashtray_stand",
    moves: [
      {
        id: "cigarette",
        group: "idle_time",
        item: "ashtray_stand",
        held: "cigarette",
        enter: C.enter,
        loop: C.loop,
        exit: C.exit,
        facing: "pose",
        exitBlend: 0.1,
        allow: [{ body: /^hand\.[LR]$/, part: /^(ashtray\.(bowl|sand|case|lighter|tray)|rail\.(top|post|bar))$/ }],
        frame: fadeHeld(cigaretteFrame),
      },
    ],
    fx: cigaretteFx,
  },
];

