import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { buildProp } from "../../../fx/props";
import { TERRACE_PROPS, terraceLevel } from "../../../fx/props/terrace";
import { TERRACE_ITEMS } from "../../../items/terrace";
import { blend, type Frame } from "../../frame";
import { inHand, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { DIM } from "../../../character/rig";
import { nudge, seatHips } from "../../stance";
import { LAP, body, sitPhase, spotOf, type Seat } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase, Spot } from "../types";
import { fadeHeld, lookTo, near, pivotAt, reachTo, seg, smooth, stand, step } from "../private/util";
import { holdAt, hump, mix3, palmOf, toView, ventOf } from "./common";
import { EMBER_AT, mouthOf, smokeLayer, tipOf } from "./smoke";

const P = TERRACE_PROPS.cigar;
const Q = TERRACE_ITEMS.cigar;

export const CIGAR = {
  enter: 13.6,
  loop: 12.0,
  exit: 5.0,
  enterMarks: [0, 2.4, 3.6, 4.4, 5.2, 6.4, 7.2, 8.0, 8.8, 9.4, 11.0, 11.8, 12.8, 13.6],
  loopMarks: [0, 1.3, 2.6, 3.6, 5.4, 7.6, 8.6, 9.4, 10.3, 12.0],
  exitMarks: [0, 0.24, 0.32, 0.76, 1],
  cutMarks: [0, 0.3, 0.4, 1],
  snip: 0.55,
  lit: 0.4,
  feet: 0.5,
  lean: 0.28,
  side: 0.38,
  sip: [1.3, 2.6, 1.3] as [number, number, number],
  elbowR: [-1, -0.5, -0.2] as Vec3,
  elbowL: [1, -0.5, -0.2] as Vec3,
  arm: { right: 0.33, ahead: 0.16, up: 0.07 },
  chest: { right: 0.0, ahead: 0.3, up: 0.36 },
  grip: { tip: [0, P.palm, P.len / 2], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.02, -0.03] } as Grip,
  lips: { point: "mouth", axis: [0, 0.18, -1], up: [0.2, 1, 0.2] } as Aim,
  gripL: { tip: [0, P.palm, P.len / 2], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.05, -0.065] } as Grip,
  lipsL: { point: "mouth", axis: [0, 0.18, -1], up: [-0.2, 1, 0.2] } as Aim,
  restRot: [0.1, Math.PI + 0.35, 0] as Vec3,
  lay: [0.05, Math.PI / 2 + 0.25, 0] as Vec3,
  flameDown: 0.03,
  pick: 0.05,
  matchLean: 0.55,
  sipEvery: 2,
  sipElbow: [-0.8, -0.8, -0.2] as Vec3,
  sipMarks: [7.6, 8.3, 8.9, 9.6, 10.3, 11.0, 12.0],
  glassGrip: { tip: [0, TERRACE_PROPS.whisky.h, -TERRACE_PROPS.whisky.r], axis: [0, 1, 0], up: [0, 0, -1], grip: [0.03, 0.035, 0] } as Grip,
  glassNear: { point: "mouth", axis: [0, 1, -0.15], up: [0, 0, -1], shift: [0, -0.04, 0.04] } as Aim,
  glassLips: { point: "mouth", axis: [0, 0.7, -0.7], up: [0, 0, -1] } as Aim,
  ashLook: 0.25,
  ashLean: 0.45,
};

const C = CIGAR;
const LAP_ELBOW: Vec3 = [-0.6, -1, -0.4];

type Geo = { s: Spot; seat: Seat; home: Frame; humidor: Vec3; cutter: Vec3; matches: Vec3; ashtray: Vec3; rest: Vec3; glass: Vec3 };

function geo(ctx: Ctx, t: number): Geo {
  const s = spotOf(ctx);
  const seatAt = s.model(Q.chairX, 0, s.place.d / 2 - Q.seatBack);
  const table = (o: [number, number], up: number) => s.model(Q.tableX + o[0], Q.tableH + up, Q.tableZ + o[1]);
  return {
    s,
    seat: { x: seatAt[0], y: seatAt[2], heading: s.poseLook, height: Q.seat, feet: C.feet },
    home: stand(s.stand, s.look, t),
    humidor: table(Q.humidor, Q.lid.h + C.pick),
    cutter: table(Q.cutter, 0.01 + C.pick),
    matches: table(Q.matches, 0.016 + C.pick),
    ashtray: table(Q.ashtray, 0.03 + C.pick + 0.04),
    rest: table(Q.rest, 0.034),
    glass: table(Q.glass, 0),
  };
}

function seatedFrame(g: Geo, t: number, k = 1): Frame {
  const f = sitPhase(g.home, g.seat, k, t);
  return f;
}

const armPalm = (f: Frame): Vec3 => near(f, C.arm.right, C.arm.ahead, Q.arm + C.arm.up);
const lapAt = (f: Frame, side: 1 | -1): Vec3 => body(f, [side * LAP.side, seatHips(Q.seat) + DIM.hipHeight + LAP.up, LAP.ahead]);
const lapL = (f: Frame): Vec3 => lapAt(f, 1);
const lapR = (f: Frame): Vec3 => lapAt(f, -1);
const chestPalm = (f: Frame, right = C.chest.right): Vec3 => near(f, right, C.chest.ahead, Q.seat + C.chest.up);
const restHold = (f: Frame): Hold => inHand(C.grip, armPalm(f), f.heading, C.restRot);
const lipsHold = (f: Frame, aim = C.lips): Hold => toFace(f, aim === C.lipsL ? C.gripL : C.grip, aim);
const across = (f: Frame, p: Vec3, side = 1): Hold => inHand(C.grip, p, f.heading, [0, (side * Math.PI) / 2, 0]);

function lean(f: Frame, k: number): Frame {
  nudge(f.body, "spine", C.lean * k, 0, C.side * k);
  nudge(f.body, "chest", C.lean * 0.6 * k, 0, C.side * 0.6 * k);
  return f;
}

function emberWorld(h: Hold): Vec3 {
  const p = new THREE.Vector3(...EMBER_AT.cigar).applyQuaternion(h.quat).add(new THREE.Vector3(...h.at));
  return [p.x, p.y, p.z];
}

function hold(f: Frame, side: "L" | "R", h: Hold, kind = "cigar", opacity = 1, elbow?: Vec3): Frame {
  reachTo(f, side, h.grip, 1, { elbow: elbow ?? (side === "R" ? C.elbowR : C.elbowL), wrist: side === "R" ? [0.2, 0, 0.3] : [0.2, 0, -0.3] });
  f.held = [...f.held.filter((x) => x.kind !== kind), holdAt(kind, f, h, side, opacity)];
  return f;
}

function relaxL(f: Frame, w = 1): Frame {
  reachTo(f, "L", lapL(f), w, { elbow: [0.6, -1, -0.4], wrist: [0.6, 0, -0.2] });
  return f;
}

function glassHold(f: Frame, base: Vec3): Hold {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, f.heading + Math.PI / 2, 0, "YXZ"));
  const grip = new THREE.Vector3(...C.glassGrip.grip).applyQuaternion(quat).add(new THREE.Vector3(...base));
  return { at: base, quat, grip: [grip.x, grip.y, grip.z] };
}

// The whisky left in the glass: each sip cycle takes a sip as the glass goes back to the table (sipMarks 4), the
// cycles between keep the level the last sip left.
// A whisky is sipped every other cycle, so each sip is a good swallow: near empty after two sips.
export const WHISKY_SIP = { per: 0.45, low: 0.1 };

function whiskyBefore(n: number): number {
  return Math.max(WHISKY_SIP.low, 1 - WHISKY_SIP.per * n);
}

export function whiskyLevel(cycle: number, t: number): number {
  if (!sips(cycle) || t < C.sipMarks[0]) return whiskyBefore(Math.ceil(cycle / C.sipEvery));
  const q = seg(t, C.sipMarks);
  const n = cycle / C.sipEvery;
  const k = q.i < 4 ? 0 : q.i === 4 ? smooth(q.k) : 1;
  return whiskyBefore(n) + (whiskyBefore(n + 1) - whiskyBefore(n)) * k;
}

function sipping(g: Geo, f: Frame, t: number, cycle = 0): Frame {
  const q = seg(t, C.sipMarks);
  const rest = restHold(f);
  const laid = inHand(C.grip, [g.rest[0], g.rest[1] + 0.03, g.rest[2]], f.heading, C.lay);
  const onTable = glassHold(f, g.glass);
  const leanK = q.i === 0 ? smooth(q.k) : q.i === 1 ? 1 : q.i === 2 ? 1 - smooth(q.k) : q.i === 4 ? smooth(q.k) : q.i === 5 ? 1 - smooth(q.k) : 0;
  lean(f, C.ashLean * leanK);
  lookTo(f, mix3(toView(f, 1.5), q.i <= 1 || q.i >= 4 ? g.glass : toView(f, 1.5), C.ashLook), 0.45);
  const nearH = toFace(f, C.glassGrip, C.glassNear);
  const lips = toFace(f, C.glassGrip, C.glassLips);
  if (q.i === 0) return hold(f, "R", mixHold(rest, laid, smooth(q.k)));
  if (q.i === 5) {
    if (q.k < 0.35) {
      reachTo(f, "R", mix3(onTable.grip, laid.grip, q.k / 0.35, 0.04), 1, { elbow: C.elbowR });
      return f;
    }
    return hold(f, "R", mixHold(laid, rest, smooth((q.k - 0.35) / 0.65)));
  }
  let h = onTable;
  if (q.i === 1) {
    if (q.k < 0.6) {
      reachTo(f, "R", mix3(laid.grip, onTable.grip, q.k / 0.6, 0.04), 1, { elbow: C.elbowR });
      return f;
    }
  } else if (q.i === 2) {
    const mid = glassHold(f, near(f, 0.14, 0.4, 0.98));
    h = q.k < 0.5 ? mixHold(onTable, mid, smooth(q.k * 2)) : mixHold(mid, nearH, smooth((q.k - 0.5) * 2));
  }
  else if (q.i === 3) h = q.k < 0.2 ? mixHold(nearH, lips, smooth(q.k / 0.2)) : q.k > 0.85 ? mixHold(lips, nearH, smooth((q.k - 0.85) / 0.15)) : lips;
  else if (q.i === 4) {
    const mid = glassHold(f, near(f, 0.14, 0.4, 0.98));
    h = q.k < 0.5 ? mixHold(nearH, mid, smooth(q.k * 2)) : mixHold(mid, onTable, smooth((q.k - 0.5) * 2));
  }
  return hold(f, "R", h, terraceLevel("whisky_glass", whiskyLevel(cycle, t)), 1, C.sipElbow);
}

export function sips(cycle: number): boolean {
  return cycle % C.sipEvery === 0;
}

function smoking(g: Geo, t: number, cycle = 0): Frame {
  const f = relaxL(seatedFrame(g, t));
  const q = seg(t, C.loopMarks);
  if (sips(cycle) && t >= C.sipMarks[0]) return sipping(g, f, t, cycle);
  const view = toView(f, 1.5);
  const back = q.i === 4 ? hump(q.k, 0, 1) : 0;
  nudge(f.body, "head", -0.12 * back);
  const ash = q.i === 6 || q.i === 7;
  if (ash) lean(f, C.ashLean * (q.i === 6 ? smooth(q.k) : 1));
  if (q.i === 8) lean(f, C.ashLean * (1 - smooth(q.k)));
  lookTo(f, ash ? mix3(view, g.ashtray, C.ashLook) : view, 0.45);
  const rest = restHold(f);
  const lips = lipsHold(f);
  const over = across(f, g.ashtray);
  const tap = across(f, [g.ashtray[0], g.ashtray[1] - 0.025 * hump(q.k, 0.2, 0.8), g.ashtray[2]]);
  let h = rest;
  if (q.i === 0) h = mixHold(rest, lips, smooth(q.k));
  else if (q.i === 1) h = lips;
  else if (q.i === 2) h = mixHold(lips, rest, smooth(q.k));
  else if (q.i === 6) h = mixHold(rest, over, smooth(q.k));
  else if (q.i === 7) h = tap;
  else if (q.i === 8) h = mixHold(over, rest, smooth(q.k));
  return hold(f, "R", h);
}

function enterFrame(g: Geo, t: number): Frame {
  const q = seg(t, C.enterMarks);
  if (q.i === 0) {
    const f = seatedFrame(g, t, Math.min(1, q.k));
    const w = smooth((q.k - 0.85) / 0.15);
    if (w > 0 && f.hands.R && f.hands.L) {
      reachTo(f, "R", mix3(palmOf(f, "R"), armPalm(f), w), 1, { elbow: C.elbowR, wrist: [-0.3, 0, 0.2] });
      reachTo(f, "L", mix3(palmOf(f, "L"), lapL(f), w), 1, { elbow: [0.6, -1, -0.4], wrist: [0.6, 0, -0.2] });
    }
    lookTo(f, g.humidor, 0.4 * smooth((q.k - 0.6) / 0.4));
    return f;
  }
  const f = relaxL(seatedFrame(g, t));
  const lipsL = lipsHold(f, C.lipsL);
  const tip = emberWorld(lipsL);
  const flame: Vec3 = [tip[0], tip[1] - C.flameDown, tip[2]];
  if (q.i === 1) {
    lean(f, q.k <= 0.62 ? smooth(q.k / 0.62) : 1 - smooth((q.k - 0.62) / 0.38));
    lookTo(f, g.humidor, 0.6);
    const out = q.k <= 0.62 ? mix3(armPalm(f), g.humidor, q.k / 0.62, 0.05) : mix3(g.humidor, chestPalm(f, 0.05), (q.k - 0.62) / 0.38, 0.04);
    reachTo(f, "R", out, 1, { elbow: C.elbowR, wrist: [-0.3, 0, 0.2] });
    if (q.k > 0.62) f.held = [holdAt("cigar_fresh", f, across(f, out))];
    return f;
  }
  if (q.i === 2) {
    lookTo(f, chestPalm(f), 0.6);
    const h = across(f, chestPalm(f, 0.05));
    hold(f, "R", h, "cigar_fresh");
    reachTo(f, "L", mix3(lapL(f), chestPalm(f, -0.07), q.k), 1, { elbow: C.elbowL, wrist: [0.3, 0, -0.4] });
    return f;
  }
  const inL = across(f, chestPalm(f, -0.07), -1);
  if (q.i === 3) {
    lookTo(f, g.cutter, 0.5);
    lean(f, smooth(q.k));
    hold(f, "L", inL, "cigar_fresh");
    reachTo(f, "R", mix3(chestPalm(f, 0.05), g.cutter, q.k, 0.05), 1, { elbow: C.elbowR, wrist: [-0.3, 0, 0.2] });
    if (q.k > 0.8) f.held.push({ kind: "cigar_cutter", hand: "R", opacity: 1, rot: [0, 0, 0] });
    return f;
  }
  if (q.i === 4) {
    lookTo(f, chestPalm(f), 0.7);
    lean(f, 1 - smooth(Math.min(1, q.k * 1.6)));
    hold(f, "L", inL, "cigar_fresh");
    const head: Vec3 = [inL.at[0], inL.at[1], inL.at[2]];
    const cut = mix3(g.cutter, [head[0] + 0.02, head[1] - 0.03, head[2]], Math.min(1, q.k * 1.6), 0.04);
    reachTo(f, "R", [cut[0], cut[1] - 0.008 * hump(q.k, C.snip - 0.1, C.snip + 0.1), cut[2]], 1, { elbow: C.elbowR, wrist: [0.2, 0, 0.4] });
    f.held.push({ kind: "cigar_cutter", hand: "R", opacity: 1, rot: [0, Math.PI / 2, 0] });
    return f;
  }
  if (q.i === 5) {
    lookTo(f, g.cutter, 0.5);
    lean(f, smooth(q.k));
    hold(f, "L", inL, "cigar_fresh");
    reachTo(f, "R", mix3([inL.at[0] + 0.02, inL.at[1] - 0.03, inL.at[2]], g.cutter, q.k, 0.05), 1, { elbow: C.elbowR });
    if (q.k < 0.8) f.held.push({ kind: "cigar_cutter", hand: "R", opacity: 1, rot: [0, Math.PI / 2, 0] });
    return f;
  }
  if (q.i === 6) {
    lean(f, 1 - smooth(q.k));
    reachTo(f, "R", mix3(g.cutter, armPalm(f), q.k), 1, { elbow: C.elbowR });
    return hold(f, "L", mixHold(inL, lipsL, smooth(q.k)), "cigar_fresh");
  }
  hold(f, "L", lipsL, q.i >= 9 && (q.i > 9 || q.k >= C.lit) ? "cigar" : "cigar_fresh");
  if (q.i === 7) {
    lookTo(f, g.matches, 0.5);
    lean(f, C.matchLean * smooth(q.k));
    reachTo(f, "R", mix3(armPalm(f), g.matches, q.k, 0.05), 1, { elbow: C.elbowR, wrist: [-0.3, 0, 0.2] });
    if (q.k > 0.8) f.held.push({ kind: "match", hand: "R", opacity: 1, rot: [0, 0, 0] });
    return f;
  }
  if (q.i === 8) {
    lookTo(f, g.matches, 0.5);
    lean(f, C.matchLean);
    const strike = mix3(g.matches, [g.matches[0], g.matches[1] + 0.04, g.matches[2]], q.k);
    reachTo(f, "R", [strike[0] + 0.05 * Math.sin(q.k * Math.PI), strike[1], strike[2]], 1, { elbow: C.elbowR });
    f.held.push({ kind: q.k > 0.45 ? "match_lit" : "match", hand: "R", opacity: 1, rot: [0, 0, 0] });
    return f;
  }
  if (q.i === 9) {
    lookTo(f, tip, 0.35);
    lean(f, C.matchLean * (1 - smooth(Math.min(1, q.k * 2.2))));
    reachTo(f, "R", mix3([g.matches[0], g.matches[1] + 0.04, g.matches[2]], [flame[0] - 0.005, flame[1] - 0.01, flame[2]], Math.min(1, q.k * 2.2), 0.06), 1, { elbow: C.elbowR, wrist: [0, 0, 0.3] });
    f.held.push({ kind: "match_lit", hand: "R", opacity: 1, rot: [0, Math.PI / 2, -0.5] });
    return f;
  }
  if (q.i === 10) {
    const shake = Math.sin(q.k * Math.PI * 6) * 0.04 * hump(q.k, 0, 0.55);
    const wp = near(f, 0.3, 0.32, 0.92);
    const k = (q.k - 0.35) / 0.65;
    reachTo(f, "R", k <= 0 ? [flame[0] + shake, flame[1], flame[2]] : k < 0.5 ? mix3(flame, wp, k * 2) : mix3(wp, g.ashtray, (k - 0.5) * 2), 1, { elbow: C.elbowR });
    lean(f, C.matchLean * smooth((q.k - 0.35) / 0.65));
    if (q.k < 0.88) f.held.push({ kind: q.k < 0.3 ? "match_lit" : "match", hand: "R", opacity: 1, rot: [0, Math.PI / 2, -0.5] });
    return f;
  }
  if (q.i === 11) {
    lean(f, C.matchLean * (1 - smooth(Math.min(1, q.k * 2))));
    const meet = chestPalm(f, 0.0);
    if (q.k < 0.5) {
      hold(f, "L", mixHold(lipsL, across(f, meet, -1), smooth(q.k * 2)));
      reachTo(f, "R", mix3(g.ashtray, [meet[0], meet[1], meet[2]], q.k * 2), 1, { elbow: C.elbowR });
      return f;
    }
    f.held = [];
    const k = (q.k - 0.5) * 2;
    hold(f, "R", mixHold(across(f, meet), restHold(f), smooth(k)));
    reachTo(f, "L", mix3(meet, lapL(f), k), 1, { elbow: [0.6, -1, -0.4], wrist: [0.6, 0, -0.2] });
    return f;
  }
  f.held = [];
  relaxL(f);
  const done = blend(f, smoking(g, 0), smooth(q.k));
  done.held = [];
  return hold(done, "R", restHold(done));
}

function exitFrame(g: Geo, t: number, info: Info): Frame {
  const end = stand(g.s.stand, g.s.look, t);
  if (info.cut) {
    const q = seg(t / C.exit, C.cutMarks);
    const from = info.from ?? smoking(g, 0);
    const seatedNow = from.body.hips[1] < -0.2;
    if (!seatedNow) return step(from, end, smooth(t / C.exit));
    if (q.i === 0) {
      const f = relaxL(seatedFrame(g, t));
      const side = from.held.find((h) => /^cigar/.test(h.kind))?.hand === "L" ? "L" : "R";
      if (side === "L") {
        const lap = lapR(f);
        const sr: Vec3 = from.hands.R ? [from.hands.R.p[0], from.hands.R.p[1] + (from.rootY ?? 0), from.hands.R.p[2]] : lap;
        const sl: Vec3 = from.hands.L ? [from.hands.L.p[0], from.hands.L.p[1] + (from.rootY ?? 0), from.hands.L.p[2]] : lapL(f);
        reachTo(f, "R", mix3(sr, lap, q.k), 1, { elbow: LAP_ELBOW, wrist: [0.6, 0, 0.2] });
        reachTo(f, "L", mix3(sl, lapL(f), q.k), 1, { elbow: [0.6, -1, -0.4], wrist: [0.6, 0, -0.2] });
        f.held = from.held.map((h) => ({ ...h, opacity: h.opacity * (1 - smooth(q.k)) }));
        return f;
      }
      lean(f, smooth(q.k));
      const start: Vec3 = from.hands.R ? [from.hands.R.p[0], from.hands.R.p[1] + (from.rootY ?? 0), from.hands.R.p[2]] : armPalm(f);
      const palm = mix3(start, g.rest, q.k);
      reachTo(f, "R", [palm[0], palm[1] + 0.03, palm[2]], 1, { elbow: C.elbowR });
      f.held = from.held.filter((h) => /^cigar/.test(h.kind)).map((h) => holdAt(h.kind, f, inHand(C.grip, [palm[0], palm[1] + 0.03, palm[2]], f.heading, C.lay), "R", h.opacity * (1 - smooth(q.k))));
      return f;
    }
    if (q.i === 1) {
      const f = relaxL(seatedFrame(g, t));
      if (from.held.find((h) => /^cigar/.test(h.kind))?.hand === "L") return f;
      const lap = lapR(f);
      lean(f, 1 - smooth(q.k));
      reachTo(f, "R", mix3([g.rest[0], g.rest[1] + 0.03, g.rest[2]], lap, q.k, 0.04), 1, { elbow: LAP_ELBOW, wrist: [0.6, 0, 0.2] });
      return f;
    }
    const k = q.k;
    if (k < 0.55) return seatedFrame(g, t, 1 - k / 0.55 * 0.65);
    return step(seatedFrame(g, t, 0.35), end, (k - 0.55) / 0.45);
  }
  const q = seg(t / C.exit, C.exitMarks);
  const f = relaxL(seatedFrame(g, t));
  if (q.i === 0) {
    lean(f, smooth(q.k));
    lookTo(f, g.rest, 0.6);
    return hold(f, "R", mixHold(restHold(f), inHand(C.grip, [g.rest[0], g.rest[1] + 0.03, g.rest[2]], f.heading, C.lay), smooth(q.k)));
  }
  if (q.i === 1) {
    lean(f, 1);
    lookTo(f, g.rest, 0.6);
    reachTo(f, "R", mix3([g.rest[0], g.rest[1] + 0.03, g.rest[2]], lapR(f), q.k, 0.05), 1, { elbow: LAP_ELBOW, wrist: [0.6, 0, 0.2] });
    return f;
  }
  if (q.i === 2) {
    const s = seatedFrame(g, t, 1 - smooth(q.k) * 0.65);
    lean(s, 1 - smooth(q.k));
    return s;
  }
  return step(seatedFrame(g, t, 0.35), end, q.k);
}

function cigarFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx, t);
  if (phase === "enter") return enterFrame(g, t);
  if (phase === "loop") return smoking(g, t, info.cycle);
  return exitFrame(g, t, info);
}

// `left`: how full the glass on the table is.
export type CigarShown = { draw: number; exhale: number; lid: number; cutterDown: boolean; resting: number; half: boolean; smoke: number; glassDown: boolean; burning: boolean; left: number };

export function cigarShown(st: FxState): CigarShown {
  const idle: CigarShown = { draw: 0, exhale: 0, lid: 0, cutterDown: true, resting: 0, half: false, smoke: 0, glassDown: true, burning: false, left: 1 };
  if (st.move !== "cigar" || st.phase === "idle") return st.after > 0 && (!st.cut || !st.stopped || st.stopped.phase !== "enter" || st.stopped.t >= C.enterMarks[12]) ? { ...idle, resting: 1, half: st.cut } : idle;
  if (st.phase === "enter") {
    const q = seg(st.t, C.enterMarks);
    const lit = q.i > 9 || (q.i === 9 && q.k >= C.lit);
    const draw = q.i === 9 && lit ? 0.5 + 0.5 * Math.abs(Math.sin((q.k - C.lit) * 9)) : 0;
    return { ...idle, draw, lid: q.i === 1 ? hump(q.k, 0.05, 0.95) : 0, cutterDown: !(q.i === 3 && q.k > 0.8) && q.i !== 4 && !(q.i === 5 && q.k < 0.8), exhale: q.i === 12 ? q.k : 0, smoke: lit ? 1 : 0 };
  }
  if (st.phase === "loop") {
    const q = seg(st.t, C.loopMarks);
    const left = whiskyLevel(st.cycle, st.t);
    if (sips(st.cycle) && st.t >= C.sipMarks[0]) {
      const p = seg(st.t, C.sipMarks);
      const laid = (p.i === 0 && p.k > 0.9) || (p.i >= 1 && p.i <= 4) || (p.i === 5 && p.k < 0.35);
      return { ...idle, resting: laid ? 1 : 0, burning: laid, smoke: 1, glassDown: !((p.i === 1 && p.k >= 0.6) || p.i === 2 || p.i === 3 || p.i === 4), left };
    }
    return { ...idle, draw: q.i === 1 ? hump(q.k, 0, 1) : 0, exhale: q.i === 3 ? q.k : 0, smoke: 1, left };
  }
  // Out of the loop the glass stays at the level the stop left.
  const left = st.stopped?.phase === "loop" ? whiskyLevel(st.cycle, st.stopped.t) : 1;
  if (st.cut) {
    const q = seg(st.t / C.exit, C.cutMarks);
    const lit = !st.stopped || st.stopped.phase !== "enter" || st.stopped.t >= C.enterMarks[12];
    return { ...idle, resting: lit && q.i >= 1 ? 1 : 0, half: true, smoke: lit && q.i === 0 ? 1 : 0, left };
  }
  const q = seg(st.t / C.exit, C.exitMarks);
  return { ...idle, resting: q.i >= 1 ? 1 : 0, smoke: q.i === 0 ? 1 : 0, left };
}

function cigarFx(live: Live) {
  const smoke = smokeLayer(live.root, ventOf(live));
  const cutter = live.part("cigar_table.cutter");
  const tumbler = live.part("cigar_table.tumbler");
  // The table glass's whisky, drawn as deep as is left (its base stays on the glass's floor).
  const whisky = live.part("cigar_table.whisky") as THREE.Mesh | null;
  const whiskyY = whisky?.position.y ?? 0;
  const whiskyH = whisky ? ((whisky.geometry as THREE.CylinderGeometry).parameters?.height ?? 0) : 0;
  const lidMesh = live.part("cigar_table.lid");
  const x = Q.tableX + Q.humidor[0];
  const z = Q.tableZ + Q.humidor[1];
  const back = new THREE.Vector3(x - Math.sin(Q.lid.turn) * Q.lid.d / 2, Q.tableH + Q.lid.h + 0.012, z - Math.cos(Q.lid.turn) * Q.lid.d / 2);
  const hinge = lidMesh ? pivotAt(lidMesh, back) : null;
  if (hinge) hinge.rotation.order = "YXZ";
  const resting = buildProp("cigar");
  resting.name = "fx.cigar.rest";
  resting.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.name = o.name.startsWith("glow.") ? o.name : "fx.cigar.rest";
  });
  const holder = live.model.parent!;
  holder.updateMatrixWorld(true);
  const restWorld = new THREE.Vector3(Q.tableX + Q.rest[0], Q.tableH + 0.034 + 0.03, Q.tableZ + Q.rest[1]).applyMatrix4(holder.matrixWorld);
  const laid = inHand(C.grip, [restWorld.x, restWorld.y, restWorld.z], live.place.yaw, C.lay);
  resting.position.copy(holder.worldToLocal(new THREE.Vector3(...laid.at)));
  resting.quaternion.copy(new THREE.Quaternion().setFromRotationMatrix(holder.matrixWorld).invert().multiply(laid.quat));
  resting.visible = false;
  live.overlay.add(resting);
  const emberLocal = new THREE.Vector3(...EMBER_AT.cigar);
  return (st: FxState) => {
    const v = cigarShown(st);
    if (cutter) cutter.visible = v.cutterDown;
    if (hinge) {
      hinge.rotation.y = 0;
      hinge.rotation.x = 0;
      hinge.rotateOnAxis(new THREE.Vector3(Math.cos(Q.lid.turn), 0, -Math.sin(Q.lid.turn)), -1.4 * v.lid);
    }
    resting.visible = v.resting > 0;
    resting.scale.set(1, 1, v.burning ? 1 : v.half ? 0.62 : 0.4);
    if (tumbler) tumbler.visible = v.glassDown;
    if (whisky) {
      whisky.scale.y = Math.max(0.01, v.left);
      whisky.position.y = whiskyY - (whiskyH * (1 - whisky.scale.y)) / 2;
    }
    const a = st.actor;
    const tip = a ? tipOf(a, ["cigar"], EMBER_AT.cigar) : null;
    const mouth = a && v.exhale > 0 ? mouthOf(a) : null;
    resting.updateMatrixWorld(true);
    const rest = emberLocal.clone().applyMatrix4(resting.matrixWorld);
    const sources = tip && v.smoke > 0 ? [{ key: "tip", at: tip, k: 0.55 + 0.45 * v.draw }] : v.resting > 0 && st.phase !== "idle" ? [{ key: "rest", at: [rest.x, rest.y, rest.z] as Vec3, k: 0.45 }] : [];
    smoke.update(st.time, sources, mouth ? { ...mouth, k: v.exhale } : null, tip ? { at: tip, k: v.draw } : null);
  };
}

export const CIGAR_KITS: Kit[] = [
  {
    kind: "cigar_chair",
    moves: [
      {
        id: "cigar",
        group: "idle_time",
        item: "cigar_chair",
        held: "cigar",
        enter: C.enter,
        loop: C.loop,
        exit: C.exit,
        facing: "pose",
        allow: [
          { body: /^(hips|thigh\.[LR]|spine)$/, part: /^cigar_chair\.(cushion|base|backcushion|back)$/ },
          { body: /^(forearm|upperArm|hand)\.[LR]$/, part: /^cigar_chair\.(arm|knob)$/ },
          { body: /^hand\.R$/, part: /^cigar_table\.(humidor|lid|cutter|matches|ashtray|ash|top|rim|glass|whisky)$/ },
        ],
        frame: fadeHeld(cigarFrame),
      },
    ],
    fx: cigarFx,
  },
];
