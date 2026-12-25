import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { TERRACE_PROPS } from "../../../fx/props/terrace";
import { TERRACE_ITEMS } from "../../../items/terrace";
import { blend, restHands, type Frame } from "../../frame";
import { inHand, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { bow } from "../salon/common";
import { easedSpeed, pathOf, spotOf, walkAlong } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase, Spot } from "../types";
import { fadeHeld, lookTo, near, reachTo, seg, smooth, stand } from "../private/util";
import { holdAt, hump, mix3, palmOf, toView } from "./common";
import { DRINKING, restPalms } from "./drink";

const Q = TERRACE_ITEMS.ice;
const P = TERRACE_PROPS.cone;

export const ICE = {
  prepMarks: [0, 0.7, 1.3, 2.1, 2.7, 3.9, 4.6, 5.3, 5.9],
  walk: 2.6,
  loopMarks: [0, 1.2, 2.6, 3.4, 6.0],
  exit: 2.6,
  bow: 0.3,
  closer: 0.15,
  pick: 0.05,
  dip: 0.03,
  pitch: 0.8,
  press: 1.6,
  sip: [1.2, 2.6, 1.0] as [number, number, number],
  coneHold: { right: -0.13, ahead: 0.3, y: 1.02 },
  meet: { right: -0.04, ahead: 0.32, y: 1.04 },
  grip: { tip: [0, P.h + P.scoop * 0.62, -P.scoop], axis: [0, 1, 0], up: [0, 0, -1], grip: [0, 0.045, 0.035] } as Grip,
  near: { point: "mouth", axis: [0, 1, 0.1], up: [0, 0, -1], shift: [0, -0.04, 0.04] } as Aim,
  lips: { point: "mouth", axis: [0, 1, 0.25], up: [0, 0, -1] } as Aim,
  scoopGrip: [0, 0, -TERRACE_PROPS.scoop.len * 0.38] as Vec3,
  scoopBowl: [0, 0, TERRACE_PROPS.scoop.len * 0.3] as Vec3,
  elbowR: [-0.9, -0.6, -0.1] as Vec3,
  elbowL: [0.9, -0.6, -0.1] as Vec3,
};

const C = ICE;

type Geo = { s: Spot; counter: (t: number, d: number) => Frame; at: (x: number, y: number, z: number) => Vec3 };

function geo(ctx: Ctx): Geo {
  const s = spotOf(ctx);
  return {
    s,
    counter: (t, d) => stand({ x: s.pose.x + Math.sin(s.poseLook) * d, y: s.pose.y + Math.cos(s.poseLook) * d }, s.poseLook, t),
    at: (x, y, z) => s.model(x, y, z),
  };
}

function coneIn(f: Frame, palm: Vec3, rotY = 0): Hold {
  return inHand(C.grip, palm, f.heading, [0, rotY, 0]);
}

function scoopHold(f: Frame, bowl: Vec3, pitch: number): Hold {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, f.heading, 0, "YXZ"));
  const at = new THREE.Vector3(...bowl).sub(new THREE.Vector3(...C.scoopBowl).applyQuaternion(quat));
  const grip = new THREE.Vector3(...C.scoopGrip).applyQuaternion(quat).add(at);
  return { at: [at.x, at.y, at.z], quat, grip: [grip.x, grip.y, grip.z] };
}

function prep(g: Geo, t: number): Frame {
  const q = seg(t, C.prepMarks);
  const lean = q.i === 0 ? smooth(q.k) : q.i === 7 ? 1 - smooth((q.k - 0.6) / 0.4) : 1;
  const f = bow(g.counter(t, C.closer * lean), C.bow * lean);
  const rest = restPalms(f);
  const cone = g.at(Q.cones[0], Q.h + 0.1 + C.pick * 0.4, Q.cones[1] + 0.04);
  const hold = near(f, C.coneHold.right, C.coneHold.ahead, C.coneHold.y);
  const meet = near(f, C.meet.right, C.meet.ahead, C.meet.y);
  const lidFront = g.at(0, Q.h + Q.hood + 0.03, Q.lidZ + Q.lid / 2);
  const lidBack = g.at(0, Q.h + Q.hood + 0.03, Q.lidZ + Q.lid / 2 - Q.slide);
  const cup = g.at(Q.scoop[0], Q.h + 0.09, Q.scoop[1]);
  const tub = g.at(Q.tubs[1][0], Q.h + 0.02, Q.tubs[1][1] + 0.06);
  const scoopUp = scoopHold(f, [cup[0], cup[1] + 0.06, cup[2]], C.pitch);
  lookTo(f, q.i <= 1 ? cone : q.i === 4 ? tub : q.i === 5 ? meet : lidFront, 0.6);
  const lHand = (p: Vec3) => reachTo(f, "L", p, 1, { elbow: C.elbowL, wrist: [0, 0, -0.3] });
  const rHand = (p: Vec3, w = 1) => reachTo(f, "R", p, w, { elbow: C.elbowR, wrist: [0, 0, 0.3] });
  if (q.i === 0) {
    lHand(mix3(rest.L, cone, q.k, 0.05));
    return f;
  }
  const coneAt = q.i === 1 ? mix3(cone, hold, q.k, 0.04) : q.i === 5 ? mix3(hold, meet, hump(q.k, 0, 1) > 0 ? smooth(Math.min(1, q.k * 2.5)) : 0) : hold;
  const filled = q.i > 5 || (q.i === 5 && q.k > 0.6);
  const ch = coneIn(f, coneAt);
  lHand(ch.grip);
  f.held = [holdAt(filled ? "ice_cream_cone" : "ice_cream_cone_empty", f, ch, "L")];
  if (q.i === 1) return f;
  if (q.i === 2) {
    rHand(q.k < 0.4 ? mix3(rest.R, lidFront, q.k / 0.4, 0.04) : mix3(lidFront, lidBack, (q.k - 0.4) / 0.6));
    return f;
  }
  if (q.i === 3) {
    if (q.k < 0.6) rHand(mix3(lidBack, scoopUp.grip, q.k / 0.6, 0.05));
    else {
      rHand(scoopUp.grip);
      f.held.push(holdAt("ice_cream_scoop", f, scoopUp));
    }
    return f;
  }
  if (q.i === 4) {
    const dig = hump(q.k, 0.25, 0.85);
    const bowl: Vec3 = q.k < 0.25 ? mix3([cup[0], cup[1] + 0.06, cup[2]], [tub[0], tub[1] + 0.05, tub[2]], q.k / 0.25, 0.04) : [tub[0], tub[1] + 0.05 - C.dip * dig, tub[2] - 0.05 * smooth((q.k - 0.25) / 0.6)];
    const h = scoopHold(f, bowl, C.pitch + 0.5 * dig);
    rHand(h.grip);
    f.held.push(holdAt(q.k > 0.7 ? "ice_cream_scoop_full" : "ice_cream_scoop", f, h));
    return f;
  }
  const top: Vec3 = [ch.at[0], ch.at[1] + P.h + P.scoop * 0.9, ch.at[2]];
  if (q.i === 5) {
    const from: Vec3 = [tub[0], tub[1] + 0.05, tub[2] - 0.05];
    const bowl = mix3(from, top, Math.min(1, q.k * 1.6), 0.05);
    const h = scoopHold(f, bowl, C.pitch + (C.press - C.pitch) * smooth((q.k - 0.55) / 0.35));
    rHand(h.grip);
    f.held.push(holdAt(q.k > 0.6 ? "ice_cream_scoop" : "ice_cream_scoop_full", f, h));
    return f;
  }
  if (q.i === 6) {
    const h = scoopHold(f, mix3(top, [cup[0], cup[1] + 0.06, cup[2]], q.k, 0.05), C.press + (C.pitch - C.press) * smooth(q.k));
    rHand(h.grip);
    if (q.k < 0.85) f.held.push(holdAt("ice_cream_scoop", f, h));
    return f;
  }
  if (q.k < 0.7) rHand(q.k < 0.3 ? mix3(scoopUp.grip, lidBack, q.k / 0.3, 0.04) : mix3(lidBack, lidFront, (q.k - 0.3) / 0.4));
  else {
    const free = restHands(f).R.p;
    rHand(mix3(lidFront, [free[0], free[1] + (f.rootY ?? 0), free[2]], (q.k - 0.7) / 0.3, 0.03));
  }
  return f;
}

function walking(g: Geo, q: number, t: number): Frame {
  const alt = g.s.alt!;
  const path = pathOf([g.s.pose, alt.stand]);
  return walkAlong(path, path.length * smooth(Math.min(1, Math.max(0, q))), t, alt.look, g.s.poseLook, undefined, undefined, easedSpeed(path.length, C.walk));
}

function eating(g: Geo, t: number): Frame {
  const alt = g.s.alt!;
  const f = stand(alt.stand, alt.look, t);
  const q = seg(t, C.loopMarks);
  const view = toView(f, 1.6 + 0.2 * hump(q.k, 0, 1) * (q.i === 3 ? 1 : 0));
  lookTo(f, view, 0.45);
  const rest = coneIn(f, near(f, C.coneHold.right, C.coneHold.ahead, C.coneHold.y));
  const nearH = toFace(f, C.grip, C.near);
  const lips = toFace(f, C.grip, C.lips);
  let h = rest;
  if (q.i === 0) h = mixHold(rest, nearH, smooth(q.k));
  else if (q.i === 1) h = q.k < 0.2 ? mixHold(nearH, lips, smooth(q.k / 0.2)) : q.k > 0.85 ? mixHold(lips, nearH, smooth((q.k - 0.85) / 0.15)) : lips;
  else if (q.i === 2) h = mixHold(nearH, rest, smooth(q.k));
  reachTo(f, "L", h.grip, 1, { elbow: C.elbowL, wrist: [0.2, 0, -0.3] });
  f.held = [holdAt("ice_cream_cone", f, h, "L")];
  return f;
}

export function iceSip(): [number, number, number] {
  const m = C.loopMarks;
  const span = m[2] - m[1];
  return [m[1] + span * 0.2, m[1] + span * 0.85, span * 0.65 - 1e-3];
}

const ENTER = C.prepMarks[C.prepMarks.length - 1] + C.walk;

function iceFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx);
  if (phase === "loop") return eating(g, t);
  if (phase === "enter") {
    const prepEnd = C.prepMarks[C.prepMarks.length - 1];
    if (t < prepEnd) return prep(g, t);
    const f = walking(g, (t - prepEnd) / C.walk, t);
    const ch = coneIn(f, near(f, C.coneHold.right, C.coneHold.ahead, C.coneHold.y));
    reachTo(f, "L", ch.grip, 1, { elbow: C.elbowL, wrist: [0.2, 0, -0.3] });
    f.held = [holdAt("ice_cream_cone", f, ch, "L")];
    return t >= ENTER - 1e-6 ? blend(f, eating(g, 0), 1) : f;
  }
  const from = info.from ?? eating(g, 0);
  const k = Math.min(1, t / C.exit);
  if (info.cut) {
    const f = blend(from, stand({ x: from.x, y: from.y }, from.heading, t), smooth(Math.min(1, k * 2)));
    f.held = from.held.map((x) => ({ ...x, opacity: x.opacity * (1 - smooth(Math.min(1, k * 2))) }));
    return f;
  }
  const f = eating(g, 0);
  const rest = restPalms(f);
  const eat = smooth(Math.min(1, k / 0.7));
  const ch = coneIn(f, near(f, C.coneHold.right, C.coneHold.ahead, C.coneHold.y));
  const lips = toFace(f, C.grip, C.lips);
  const h = mixHold(ch, lips, hump(k, 0, 0.75));
  if (k < 0.75) {
    reachTo(f, "L", h.grip, 1, { elbow: C.elbowL, wrist: [0.2, 0, -0.3] });
    f.held = [{ ...holdAt("ice_cream_cone", f, h, "L"), scale: 1 - 0.6 * eat, opacity: 1 - eat }];
  } else reachTo(f, "L", mix3(palmOf(f, "L"), rest.L, (k - 0.75) / 0.25), 1 - smooth((k - 0.75) / 0.25), { elbow: DRINKING.restElbowL });
  return f;
}

export type IceShown = { lid: number; scoopDown: boolean; cones: number };

export function iceShown(st: FxState): IceShown {
  const idle: IceShown = { lid: 0, scoopDown: true, cones: 3 };
  if (st.move !== "ice_cream" || st.phase !== "enter") return idle;
  const q = seg(st.t, C.prepMarks);
  if (st.t >= C.prepMarks[C.prepMarks.length - 1]) return { ...idle, cones: 2 };
  const lid = q.i === 2 ? smooth((q.k - 0.4) / 0.6) : q.i > 2 && q.i < 7 ? 1 : q.i === 7 ? 1 - smooth((q.k - 0.3) / 0.5) : 0;
  return { lid, scoopDown: !((q.i === 3 && q.k >= 0.6) || q.i === 4 || q.i === 5 || (q.i === 6 && q.k < 0.85)), cones: q.i === 0 ? 3 : 2 };
}

function iceFx(live: Live) {
  const lid = live.part("ice_counter.lid");
  const home = lid ? lid.position.z : 0;
  const scoop = live.part("ice_counter.scoop");
  const cones = live.parts("ice_counter.cone");
  return (st: FxState) => {
    const v = iceShown(st);
    if (lid) lid.position.z = home - Q.slide * v.lid;
    if (scoop) scoop.visible = v.scoopDown;
    cones.forEach((c, i) => (c.visible = i >= 3 - v.cones));
  };
}

export const ICE_KITS: Kit[] = [
  {
    kind: "ice_cream_counter",
    moves: [
      {
        id: "ice_cream",
        group: "idle_time",
        item: "ice_cream_counter",
        held: "ice_cream_cone",
        enter: ENTER,
        loop: C.loopMarks[C.loopMarks.length - 1],
        exit: C.exit,
        stops: ["ice_cream_counter", "ice_cream_counter.alt"],
        facing: "free",
        allow: [{ body: /^hand\.[LR]$/, part: /^ice_counter\.(lid|cone|holder|scoop|handle|bowl|cup|tub|top|pane|post)$/ }],
        frame: fadeHeld(iceFrame),
      },
    ],
    fx: iceFx,
  },
];
