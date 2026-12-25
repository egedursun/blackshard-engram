import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { TERRACE_PROPS } from "../../../fx/props/terrace";
import { TERRACE_ITEMS } from "../../../items/terrace";
import type { Point } from "../../../layout";
import { blend, type Frame, type Held } from "../../frame";
import { mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { easedSpeed, pathOf, sitPhase, spotOf, walkAlong, type Seat } from "../kit";
import type { Ctx, Info, Phase, Spot } from "../types";
import { lookTo, near, pt, reachTo, seg, smooth, stand, step } from "../private/util";
import { bow } from "../salon/common";
import { holdAt, mix3, palmOf, toView } from "./common";

export const DRINKING = {
  sit: 2.4,
  rise: 2.0,
  put: 1.8,
  back: 0.8,
  feet: 0.5,
  carry: { right: -0.06, ahead: 0.3, y: 1.0 },
  lap: { right: -0.06, ahead: 0.3, up: 0.24 },
  saucerUp: 0.022,
  pinch: 0.075,
  closer: 0.11,
  bow: 0.3,
  loopMarks: [0, 1.3, 2.7, 3.8, 6.0, 7.6],
  elbowR: [-0.8, -0.8, -0.2] as Vec3,
  elbowL: [0.8, -0.9, -0.2] as Vec3,
  restElbowR: [-0.45, -1, -0.35] as Vec3,
  restElbowL: [0.45, -1, -0.35] as Vec3,
};

const D = DRINKING;

export type DrinkSpec = {
  id: string;
  vessel: string;
  saucer: string;
  prep: number;
  walk: number;
  via: [number, number][];
  grip: Grip;
  near: Aim;
  lips: Aim;
  setAt: [number, number];
  setUp: number;
  rot: number;
  prepFrame: (g: DrinkGeo, t: number) => Frame;
};

export type DrinkGeo = { s: Spot; spec: DrinkSpec; seat: Seat; counter: (t: number, d?: number) => Frame; path: Point[]; set: Vec3 };

export function drinkGeo(ctx: Ctx, spec: DrinkSpec): DrinkGeo {
  const s = spotOf(ctx);
  const alt = s.alt!;
  const path = [s.pose, ...spec.via.map(([x, y]) => pt(alt.stand.x + x, alt.stand.y + y)), alt.stand];
  return {
    s,
    spec,
    seat: { x: alt.pose.x, y: alt.pose.y, heading: alt.look, height: TERRACE_ITEMS.bench.seat, feet: D.feet },
    counter: (tt: number, d = 0) => stand(pt(s.pose.x + Math.sin(s.poseLook) * d, s.pose.y + Math.cos(s.poseLook) * d), s.poseLook, tt),
    path,
    set: s.model(spec.setAt[0], TERRACE_ITEMS.counter + spec.setUp, spec.setAt[1]),
  };
}

export function drinkEnter(spec: DrinkSpec): number {
  return spec.prep + spec.walk + D.sit;
}

export function drinkExit(spec: DrinkSpec): number {
  return D.rise + spec.walk + D.put + D.back;
}

export function vesselHold(spec: DrinkSpec, base: Vec3, heading: number): Hold {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, heading + spec.rot, 0, "YXZ"));
  const grip = new THREE.Vector3(...spec.grip.grip).applyQuaternion(quat).add(new THREE.Vector3(...base));
  return { at: base, quat, grip: [grip.x, grip.y, grip.z] };
}

export function baseOn(palmL: Vec3): Vec3 {
  return [palmL[0], palmL[1] + D.saucerUp + TERRACE_PROPS.saucer.h, palmL[2]];
}

export function carrySaucer(f: Frame): Vec3 {
  return near(f, D.carry.right, D.carry.ahead, D.carry.y);
}

export function lapSaucer(f: Frame): Vec3 {
  return near(f, D.lap.right, D.lap.ahead, TERRACE_ITEMS.bench.seat + D.lap.up);
}

export function carrying(spec: DrinkSpec, f: Frame, palmL: Vec3, opacity = 1, vessel: Hold | null = null): Frame {
  const saucer: Vec3 = [palmL[0], palmL[1] + D.saucerUp, palmL[2]];
  const h = vessel ?? vesselHold(spec, baseOn(palmL), f.heading);
  reachTo(f, "L", palmL, 1, { elbow: D.elbowL, wrist: [0, 0, -0.2] });
  reachTo(f, "R", h.grip, 1, { elbow: D.elbowR, wrist: [0.2, 0, 0.3] });
  const out: Held[] = [{ kind: spec.saucer, hand: "L", opacity, at: saucer, rot: [0, 0, 0] }, holdAt(spec.vessel, f, h, "R", opacity)];
  f.held = out;
  return f;
}

export function restPalms(f: Frame): { L: Vec3; R: Vec3 } {
  return { L: near(f, -0.2, 0.05, 0.86), R: near(f, 0.2, 0.05, 0.86) };
}

function walking(g: DrinkGeo, q: number, t: number, back = false): Frame {
  const pts = back ? [...g.path].reverse() : g.path;
  const start = back ? g.seat.heading : g.s.poseLook;
  const end = back ? g.s.poseLook : g.seat.heading;
  const path = pathOf(pts);
  return walkAlong(path, path.length * smooth(Math.min(1, Math.max(0, q))), t, end, start, undefined, undefined, easedSpeed(path.length, g.spec.walk));
}

function seatedAt(g: DrinkGeo, t: number, k = 1): Frame {
  return sitPhase(stand(g.s.alt!.stand, g.seat.heading, t), g.seat, k, t);
}

function rising(g: DrinkGeo, t: number, k: number): Frame {
  if (k < 0.55) return seatedAt(g, t, 1 - (k / 0.55) * 0.65);
  return step(seatedAt(g, t, 0.35), stand(g.s.alt!.stand, g.seat.heading, t), (k - 0.55) / 0.45);
}

function sipping(g: DrinkGeo, t: number): Frame {
  const spec = g.spec;
  const f = seatedAt(g, t);
  const q = seg(t, D.loopMarks);
  const view = toView(f, 1.45);
  lookTo(f, view, 0.4);
  const palmL = lapSaucer(f);
  const rest = vesselHold(spec, baseOn(palmL), f.heading);
  const nearH = toFace(f, spec.grip, spec.near);
  const lips = toFace(f, spec.grip, spec.lips);
  let h = rest;
  if (q.i === 0) h = mixHold(rest, nearH, smooth(q.k));
  else if (q.i === 1) h = q.k < 0.25 ? mixHold(nearH, lips, smooth(q.k / 0.25)) : q.k > 0.8 ? mixHold(lips, nearH, smooth((q.k - 0.8) / 0.2)) : lips;
  else if (q.i === 2) h = mixHold(nearH, rest, smooth(q.k));
  return carrying(spec, f, palmL, 1, h);
}

export function drinkSip(): [number, number, number] {
  const m = D.loopMarks;
  const span = m[2] - m[1];
  return [m[1] + span * 0.25, m[1] + span * 0.8, span * 0.55 - 1e-3];
}

export function drinkPhases(spec: DrinkSpec, phase: Phase | "idle" | "done", t: number, cut: boolean): { stage: "prep" | "walk" | "sit" | "loop" | "rise" | "back" | "put" | "step" | "cut" | "idle"; k: number } {
  if (phase === "loop") return { stage: "loop", k: t / D.loopMarks[D.loopMarks.length - 1] };
  if (phase === "enter") {
    if (t < spec.prep) return { stage: "prep", k: t / spec.prep };
    if (t < spec.prep + spec.walk) return { stage: "walk", k: (t - spec.prep) / spec.walk };
    return { stage: "sit", k: (t - spec.prep - spec.walk) / D.sit };
  }
  if (phase !== "exit") return { stage: "idle", k: 0 };
  if (cut) return { stage: "cut", k: t / drinkExit(spec) };
  if (t < D.rise) return { stage: "rise", k: t / D.rise };
  if (t < D.rise + spec.walk) return { stage: "back", k: (t - D.rise) / spec.walk };
  if (t < D.rise + spec.walk + D.put) return { stage: "put", k: (t - D.rise - spec.walk) / D.put };
  return { stage: "step", k: (t - D.rise - spec.walk - D.put) / D.back };
}

export function drinkFrame(spec: DrinkSpec) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const g = drinkGeo(ctx, spec);
    const st = drinkPhases(spec, phase, t, info.cut);
    if (st.stage === "loop") return sipping(g, t);
    if (st.stage === "prep") return spec.prepFrame(g, t);
    if (st.stage === "walk") {
      const f = walking(g, st.k, t);
      return carrying(spec, f, carrySaucer(f));
    }
    if (st.stage === "sit") {
      const k = Math.min(1, st.k);
      const f = seatedAt(g, t, k);
      carrying(spec, f, mix3(carrySaucer(f), lapSaucer(f), smooth((k - 0.55) / 0.45)));
      return k >= 1 ? blend(f, sipping(g, 0), 1) : f;
    }
    if (st.stage === "cut") {
      const from = info.from ?? sipping(g, 0);
      const k = Math.min(1, st.k);
      const fade = 1 - smooth(Math.min(1, k * 2));
      if (from.body.hips[1] > -0.2) {
        const f = blend(from, stand(pt(from.x, from.y), from.heading, t), smooth(Math.min(1, k * 2)));
        f.held = from.held.map((h) => ({ ...h, opacity: h.opacity * fade }));
        return f;
      }
      const f = rising(g, t, k);
      const palm = from.hands.L ? palmOf(from, "L") : lapSaucer(f);
      const carry = carrying(spec, f, mix3(palm, carrySaucer(f), smooth(k)), fade);
      const rest = restPalms(carry);
      const w = 1 - smooth((k - 0.5) / 0.5);
      const r = smooth((k - 0.4) / 0.6);
      reachTo(carry, "L", mix3(palmOf(carry, "L"), rest.L, r), w, { elbow: D.restElbowL });
      reachTo(carry, "R", mix3(palmOf(carry, "R"), rest.R, r), w, { elbow: D.restElbowR });
      carry.held = carry.held.filter((h) => h.opacity > 0.001);
      return carry;
    }
    if (st.stage === "rise") {
      const f = rising(g, t, st.k);
      return carrying(spec, f, mix3(lapSaucer(f), carrySaucer(f), smooth(st.k)));
    }
    if (st.stage === "back") {
      const f = walking(g, st.k, t, true);
      return carrying(spec, f, carrySaucer(f));
    }
    const lean = st.stage === "put" ? Math.sin(Math.PI * Math.min(1, st.k)) : 0;
    const f = bow(g.counter(t, D.closer * lean), D.bow * lean);
    const set = g.set;
    const pinch: Vec3 = [set[0], set[1] + D.pinch, set[2]];
    const rest = restPalms(f);
    if (st.stage === "put") {
      lookTo(f, set, 0.6 * (1 - smooth((st.k - 0.7) / 0.3)));
      if (st.k < 0.6) {
        const k = st.k / 0.6;
        const palm = mix3(carrySaucer(f), pinch, k, 0.03);
        const up = D.saucerUp - (D.saucerUp + D.pinch) * smooth(k);
        const saucer: Vec3 = [palm[0], palm[1] + up, palm[2]];
        const out = carrying(spec, f, palm, 1, vesselHold(spec, [saucer[0], saucer[1] + TERRACE_PROPS.saucer.h, saucer[2]], f.heading));
        out.held[0] = { ...out.held[0], at: saucer };
        if (k > 0.3) reachTo(out, "R", mix3(palmOf(out, "R"), rest.R, (k - 0.3) / 0.7, 0.03), 1, { elbow: D.restElbowR });
        return out;
      }
      const k = (st.k - 0.6) / 0.4;
      reachTo(f, "L", mix3(pinch, rest.L, k, 0.04), 1, { elbow: D.restElbowL });
      reachTo(f, "R", rest.R, 1, { elbow: D.restElbowR });
      return f;
    }
    const k = smooth(st.k);
    reachTo(f, "L", rest.L, 1 - k, { elbow: D.restElbowL });
    reachTo(f, "R", rest.R, 1 - k, { elbow: D.restElbowR });
    return f;
  };
}
