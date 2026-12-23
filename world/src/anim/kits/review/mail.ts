import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { MAIL, TUBE_CABINET, TUBE_TOP } from "../../../items/library";
import { fxMat } from "../../../fx/glow";
import type { Frame } from "../../frame";
import { hunch, nudge } from "../../stance";
import { calmBody } from "../../stance";
import type { Pose } from "../../../character/pose";
import { body, bump, clamp01, held, lerp3, ramp, spotOf, vec } from "../kit";
import { spot } from "../../spots";
import type { Ctx, FxState, Kit, Live, Spot } from "../types";
import { active, instanceVisible, matrices, named, pivot, standMove } from "./common";

export const MAIL_MOVES = {
  search: { loop: 2.8, inward: 0.0, hips: -0.47, back: -0.06, lean: 0.12, kneeFoot: [-0.11, 0.07, -0.42] as const, frontFoot: [0.13, 0.062, 0.14] as const, twist: 0.75, stroke: 0.56, turns: 0.9, run: [0.25, 2.0] as const, hold: 2.55 },
  list: { loop: 3.4, inward: 0.19, lean: 0.75, side: 0.16 },
  read: { loop: 3.5, inward: 0.2, lean: 0.55, side: -0.1 },
  send: { loop: 3.1, inward: 0.24, lean: 0.55, side: -0.06 },
  hover: 0.075,
  twist: 0.5,
  gripAbove: 0.1,
  glassLift: 0.27,
  glassRamp: 0.6,
  pipeSpeed: 1.6,
  pipeCaps: 3,
  stopY: 1.62,
  sink: 0.13,
};

const H = TUBE_CABINET;
const CHAMBER_Y = H + 0.04;
const PIPE_LOW = CHAMBER_Y + 0.34;
const PIPE_HIGH = TUBE_TOP - 0.12;
const HOLE_Y = H + MAIL.holeY;
const SLOT_CAP_Y = HOLE_Y + 0.05;
const CAPSULE_Y = CHAMBER_Y + MAIL.capsuleY;

function front(s: Spot): number {
  return s.place.d / 2 - 0.03;
}

function dialPoint(s: Spot, out = 0): Vec3 {
  return s.model(MAIL.plateX, MAIL.plateLift + MAIL.dialY, front(s) + MAIL.dialZ + 0.0175 + out);
}

function slotLocal(i: number): [number, number] {
  const r = Math.floor(i / 4);
  const c = i % 4;
  return [MAIL.slotX - 0.15 + c * MAIL.slotPitch, MAIL.slotZ - MAIL.slotRow / 2 + r * MAIL.slotRow];
}

const FILLED = [0, 1, 3, 4, 6, 7];
const SWEEP = [2, 1, 0, 4, 5, 6];

function slotWorld(s: Spot, i: number, y: number): Vec3 {
  const [x, z] = slotLocal(i);
  return s.model(x, y, z);
}

function chamberWorld(s: Spot, dy = 0): Vec3 {
  return s.model(MAIL.tubeX, CAPSULE_Y + dy, MAIL.tubeZ);
}

function dialAngle(t: number): number {
  const S = MAIL_MOVES.search;
  const [a, b] = S.run;
  const span = b - a;
  const u = clamp01((t - a) / span);
  const strokes = span / S.stroke;
  const n = u * strokes;
  const whole = Math.floor(n);
  const part = n - whole;
  const fwd = part < 0.55 ? (1 - Math.cos((part / 0.55) * Math.PI)) / 2 : 1;
  return -(whole + fwd) * S.turns * (t >= b ? 1 : 1);
}

function twistAt(t: number): number {
  const S = MAIL_MOVES.search;
  const [a, b] = S.run;
  if (t < a || t > b) return 0;
  const p = ((t - a) / S.stroke) % 1;
  const env = bump(t, a, b, (b - a) * 0.8);
  return S.twist * env * (p < 0.55 ? Math.sin((p / 0.55) * Math.PI * 0.5) : Math.cos(((p - 0.55) / 0.45) * Math.PI * 0.5));
}

function pipeCapsY(t: number, k: number): number | null {
  const S = MAIL_MOVES.search;
  const [a] = S.run;
  const start = a + k * 0.42;
  const last = k === MAIL_MOVES.pipeCaps - 1;
  const dt = t - start;
  if (dt < 0) return null;
  const travel = PIPE_HIGH - PIPE_LOW;
  if (!last) {
    const y = PIPE_LOW + dt * MAIL_MOVES.pipeSpeed;
    return y > PIPE_HIGH ? null : y;
  }
  const stopAt = (MAIL_MOVES.stopY - PIPE_LOW) / MAIL_MOVES.pipeSpeed;
  if (dt < stopAt) return PIPE_LOW + dt * MAIL_MOVES.pipeSpeed * (1 - 0.35 * (dt / stopAt) ** 2) / (1 - 0.35 / 3);
  const resume = S.hold - start;
  if (dt < resume) return MAIL_MOVES.stopY;
  const y = MAIL_MOVES.stopY + (dt - resume) * MAIL_MOVES.pipeSpeed * 2;
  return y > PIPE_LOW + travel ? null : y;
}

function kneel(): Pose {
  const S = MAIL_MOVES.search;
  const p = calmBody(0);
  p.hips = [0, S.hips, S.back];
  nudge(p, "spine", S.lean);
  nudge(p, "chest", S.lean * 0.6);
  return p;
}

function searchWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const S = MAIL_MOVES.search;
  f.body = kneel();
  f.feet = {
    L: { p: [S.frontFoot[0], S.frontFoot[1], S.frontFoot[2]], knee: [0.2, 1, 0.6] },
    R: { p: [S.kneeFoot[0], S.kneeFoot[1], S.kneeFoot[2]], knee: [0, -0.4, 1], toe: 1.25 },
  };
  f.hands.R = { p: dialPoint(s, 0.035), w: 1, elbow: [-0.7, -0.6, -0.3], twist: twistAt(t), wrist: [0.25, 0, 0.2] };
  f.hands.L = { p: body(f, [0.14, 0.53, 0.33]), w: 1, elbow: [0.8, -0.8, -0.2], wrist: [0.6, 0, -0.2] };
  const up = bump(t, 1.75, S.loop, 0.6);
  const pipe: Vec3 = s.model(MAIL.tubeX, MAIL_MOVES.stopY, MAIL.tubeZ);
  f.look = { p: lerp3(dialPoint(s), pipe, up), w: 0.9 };
  return f;
}

function listHand(s: Spot, t: number, cycle: number): { hand: Vec3; cap: Vec3 | null; from: number; to: number; glow: number } {
  const from = cycle % 2 === 0 ? 4 : 5;
  const to = cycle % 2 === 0 ? 5 : 4;
  const top = SLOT_CAP_Y + 0.058 + MAIL_MOVES.gripAbove;
  const hover: Vec3 = slotWorld(s, 5, top + MAIL_MOVES.hover);
  const sweep = clamp01((t - 0.25) / 0.85);
  const seq = SWEEP;
  const along = sweep * (seq.length - 1);
  const ia = Math.floor(along);
  const ib = Math.min(seq.length - 1, ia + 1);
  const pa = slotWorld(s, seq[ia], top + 0.03);
  const pb = slotWorld(s, seq[ib], top + 0.03);
  const sweepHand = lerp3(pa, pb, along - ia);
  const lift = 0.13;
  const a = slotWorld(s, from, top);
  const aUp = slotWorld(s, from, top + lift);
  const b = slotWorld(s, to, top);
  const bUp = slotWorld(s, to, top + lift);
  const hand = vec(t, [
    [0, hover],
    [0.25, slotWorld(s, seq[0], top + 0.03)],
    [1.1, slotWorld(s, seq[seq.length - 1], top + 0.03)],
    [1.45, aUp],
    [1.7, a],
    [1.85, a],
    [2.15, aUp],
    [2.55, bUp],
    [2.8, b],
    [2.95, b],
    [3.2, hover],
    [3.4, hover],
  ]);
  const h = t >= 0.25 && t <= 1.1 ? sweepHand : hand;
  let cap: Vec3 | null = null;
  if (t >= 1.85 && t <= 2.95) cap = [h[0], h[1] - 0.058 - MAIL_MOVES.gripAbove, h[2]];
  return { hand: h, cap, from, to, glow: sweep > 0 && sweep < 1 ? along : -1 };
}

function listWork(ctx: Ctx, f: Frame, t: number, cycle: number): Frame {
  const s = spotOf(ctx);
  f.body = hunch(f.body, MAIL_MOVES.list.lean);
  const L = listHand(s, t, cycle);
  f.hands.L = { p: L.hand, w: 1, elbow: [0.8, -0.7, -0.2], wrist: [0.5, 0, 0] };
  f.hands.R = { p: body(f, [-0.18, 0.9, 0.12]), w: 1, elbow: [-0.6, -1, -0.3] };
  f.look = { p: slotWorld(s, 2, HOLE_Y), w: 0.8 };
  return f;
}

type Carry = { kind: string; at: Vec3; side: "L" | "R" | null } | null;

function twisted(f: Frame, tw: number): Frame {
  return { ...f, heading: f.heading + tw };
}

function readTwist(t: number): number {
  return MAIL_MOVES.twist * bump(t, 0.6, 3.0, 1.7);
}

function readPlan(s: Spot, f: Frame, t: number): { L: Vec3; R: Vec3; carry: Carry; card: Vec3 | null; inChamber: boolean } {
  const tf = twisted(f, MAIL_MOVES.twist);
  const grip = chamberWorld(s);
  const up = chamberWorld(s, 0.1);
  const out: Vec3 = lerp3(chamberWorld(s, 0.12), body(tf, [0.12, 1.2, 0.3]), 0.45);
  const hold = body(tf, [0.04, 1.17, 0.3]);
  const capR = body(tf, [-0.06, 1.17, 0.3]);
  const eye = body(tf, [-0.02, 1.4, 0.34]);
  const restR = body(f, [-0.2, 0.92, 0.1]);
  const L = vec(t, [
    [0, grip],
    [0.15, grip],
    [0.35, up],
    [0.55, out],
    [0.75, hold],
    [2.85, hold],
    [3.05, out],
    [3.2, up],
    [3.35, grip],
    [3.5, grip],
  ]);
  const R = vec(t, [
    [0, restR],
    [0.6, restR],
    [0.8, capR],
    [1.05, capR],
    [1.45, eye],
    [2.25, eye],
    [2.55, capR],
    [2.85, capR],
    [3.2, restR],
    [3.5, restR],
  ]);
  const inChamber = t < 0.15 || t >= 3.35;
  let carry: Carry = null;
  if (!inChamber) carry = { kind: t >= 1.05 && t < 2.75 ? "mail_capsule_open" : "mail_capsule", at: L, side: "L" };
  const card = t >= 1.05 && t < 2.55 ? R : null;
  return { L, R, carry, card, inChamber };
}

function readWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  f.body = hunch(f.body, MAIL_MOVES.read.lean * (1 - bump(t, 1.2, 2.4, 0.8)));
  const tw = readTwist(t);
  nudge(f.body, "spine", 0, tw * 0.45);
  nudge(f.body, "chest", 0, tw * 0.55);
  const p = readPlan(s, f, t);
  const twist = t > 0.8 && t < 1.05 ? Math.sin(((t - 0.8) / 0.25) * Math.PI * 2) * 0.5 : t > 2.55 && t < 2.85 ? -Math.sin(((t - 2.55) / 0.3) * Math.PI * 2) * 0.5 : 0;
  f.hands.L = { p: p.L, w: 1, elbow: [0.8, -0.8, -0.2], wrist: [0.2, 0, 0] };
  f.hands.R = { p: p.R, w: 1, elbow: [-0.8, -0.8, -0.2], twist, wrist: [0.3 * bump(t, 1.4, 2.3, 0.6), 0, 0] };
  if (p.carry) f.held = [held(p.carry.kind, null, 1, { at: p.carry.at, rot: [0, Math.PI + tw, 0] })];
  if (p.card) f.held.push(held("mail_card", null, 1, { at: p.card, rot: [-1.1 + 0.15 * Math.sin(t * 3), tw, 0.1] }));
  f.look = { p: p.card ? p.card : p.carry ? p.carry.at : chamberWorld(s), w: 0.9 };
  return f;
}

function sendTwist(t: number): number {
  return MAIL_MOVES.twist * bump(t, 1.1, 1.9, 0.4);
}

function sendPlan(s: Spot, f: Frame, t: number): { L: Vec3; R: Vec3; carry: Vec3 | null; drop: number } {
  const tf = twisted(f, MAIL_MOVES.twist);
  const wait = chamberWorld(s, 0.0);
  const up = chamberWorld(s, 0.05);
  const front: Vec3 = lerp3(chamberWorld(s, 0.04), body(f, [0.1, 1.15, 0.25]), 0.5);
  const look = body(tf, [0.06, 1.25, 0.32]);
  const meet = body(f, [-0.02, 1.15, 0.33]);
  const top = SLOT_CAP_Y + 0.058 + MAIL_MOVES.gripAbove;
  const slotUp = slotWorld(s, 2, top + 0.13);
  const slot = slotWorld(s, 2, top);
  const restR = body(f, [-0.18, 0.9, 0.12]);
  const L = vec(t, [
    [0, wait],
    [1.0, wait],
    [1.2, up],
    [1.45, look],
    [1.7, look],
    [1.9, meet],
    [2.0, meet],
    [2.3, front],
    [2.6, wait],
    [3.1, wait],
  ]);
  const R = vec(t, [
    [0, restR],
    [1.7, restR],
    [1.9, meet],
    [2.0, meet],
    [2.25, slotUp],
    [2.4, slot],
    [2.55, slot],
    [2.8, slotUp],
    [3.1, restR],
  ]);
  let carry: Vec3 | null = null;
  if (t >= 1.0 && t < 1.95) carry = L;
  else if (t >= 1.95 && t < 2.5) carry = lerp3(R, [R[0], R[1] - 0.058 - MAIL_MOVES.gripAbove, R[2]], ramp(t, 1.95, 2.25));
  const drop = t >= 2.5 ? clamp01((t - 2.55) / 0.45) : -1;
  return { L, R, carry, drop };
}

function sendWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  f.body = hunch(f.body, MAIL_MOVES.send.lean);
  const tw = sendTwist(t);
  nudge(f.body, "spine", 0, tw * 0.45);
  nudge(f.body, "chest", 0, tw * 0.55);
  const p = sendPlan(s, f, t);
  f.hands.L = { p: p.L, w: 1, elbow: [0.8, -0.8, -0.2], wrist: [0.2, 0, 0] };
  f.hands.R = { p: p.R, w: 1, elbow: [-0.8, -0.8, -0.2], wrist: [0.5 * ramp(t, 1.95, 2.25), 0, 0] };
  const upright = ramp(t, 1.95, 2.25);
  if (p.carry) f.held = [held("mail_capsule", null, 1, { at: p.carry, rot: [0, Math.PI + tw, (Math.PI / 2) * upright] })];
  const descending: Vec3 = s.model(MAIL.tubeX, Math.max(CAPSULE_Y, PIPE_HIGH - (PIPE_HIGH - CAPSULE_Y) * ramp(t, 0, 0.95)), MAIL.tubeZ);
  f.look = { p: t < 1.0 ? descending : p.carry ?? slotWorld(s, 2, HOLE_Y), w: 0.85 };
  return f;
}

const received_search = standMove("received_search", "mail_tube", MAIL_MOVES.search.loop, MAIL_MOVES.search.inward, (ctx, f, t) => searchWork(ctx, f, t), {
  allow: [{ body: /^hand\.R$/, part: /^tube\.(dial|pointer)$/ }],
});
const received_list = standMove("received_list", "mail_tube", MAIL_MOVES.list.loop, MAIL_MOVES.list.inward, (ctx, f, t, info) => listWork(ctx, f, t, info.cycle), {}, MAIL_MOVES.list.side);
const received_read = standMove("received_read", "mail_tube", MAIL_MOVES.read.loop, MAIL_MOVES.read.inward, (ctx, f, t) => readWork(ctx, f, t), {
  held: "mail_capsule",
  allow: [{ body: /^(hand|forearm)\.L$/, part: /^tube\.(capsule|band|cup|chamber)$/ }],
}, MAIL_MOVES.read.side);
const file_send = standMove("file_send", "mail_tube", MAIL_MOVES.send.loop, MAIL_MOVES.send.inward, (ctx, f, t) => sendWork(ctx, f, t), {
  held: "mail_capsule",
  allow: [{ body: /^(hand|forearm)\.L$/, part: /^tube\.(capsule|band|cup|chamber)$/ }],
}, MAIL_MOVES.send.side);

function mailFx(live: Live) {
  const s = spot(live.id);
  const plate = live.part("tube.controls");
  const dial = plate ? named(plate, "tube.dial") : [];
  const pointer = plate ? named(plate, "tube.pointer") : [];
  const dialPivot = plate ? pivot(plate, [0, MAIL.dialY, MAIL.dialZ], [...dial, ...pointer], "fx.dial") : null;
  const chamber = named(live.model, "tube.chamber")[0] ?? null;
  const chamberY0 = chamber ? chamber.position.y : 0;
  const statics = named(live.model, "tube.capsule").filter((m) => !(m as unknown as THREE.InstancedMesh).isInstancedMesh);
  const chamberCaps = [...statics.filter((m) => Math.abs(m.position.x - MAIL.tubeX) < 0.01 && Math.abs(m.position.y - CAPSULE_Y) < 0.02), ...named(live.model, "tube.band")];
  let slotMesh: THREE.InstancedMesh | null = null;
  live.model.traverse((o) => {
    if (o.name === "tube.capsule" && (o as THREE.InstancedMesh).isInstancedMesh) slotMesh = o as THREE.InstancedMesh;
  });
  const slotBase = slotMesh ? matrices(slotMesh) : [];
  const capMat = slotMesh ? ((slotMesh as THREE.InstancedMesh).material as THREE.Material) : fxMat("#9be07a", 1);
  const capGeo = new THREE.CapsuleGeometry(0.028, 0.06, 4, 12);
  const slotCaps = Array.from({ length: 8 }, (_, i) => {
    const m = new THREE.Mesh(capGeo, capMat);
    const [x, z] = slotLocal(i);
    m.position.set(x, SLOT_CAP_Y, z);
    m.name = "tube.slotcap";
    m.visible = false;
    live.overlay.add(m);
    return m;
  });
  const ringGeo = new THREE.RingGeometry(0.034, 0.044, 24);
  const rings = Array.from({ length: 8 }, (_, i) => {
    const m = new THREE.Mesh(ringGeo, fxMat("#ffd45c", 1.6, 0.9));
    const [x, z] = slotLocal(i);
    m.position.set(x, HOLE_Y + 0.002, z);
    m.rotation.x = -Math.PI / 2;
    m.name = "fx.ring";
    m.visible = false;
    live.overlay.add(m);
    return m;
  });
  const pipeGeo = new THREE.CapsuleGeometry(0.045, 0.1, 4, 12);
  const pipeCaps = Array.from({ length: MAIL_MOVES.pipeCaps + 1 }, () => {
    const m = new THREE.Mesh(pipeGeo, fxMat("#9be07a", 1.2));
    m.name = "fx.pipecap";
    m.visible = false;
    live.overlay.add(m);
    return m;
  });
  const inv = new THREE.Matrix4();
  const toModel = (p: Vec3) => {
    live.model.updateWorldMatrix(true, false);
    inv.copy(live.model.matrixWorld).invert();
    return new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(inv);
  };
  return (st: FxState) => {
    for (const c of pipeCaps) c.visible = false;
    for (const r of rings) r.visible = false;
    for (const c of slotCaps) c.visible = false;
    if (slotMesh) instanceVisible(slotMesh, true, slotBase);
    for (const m of chamberCaps) m.visible = true;
    if (dialPivot) dialPivot.rotation.z = 0;
    let lift = 0;
    const id = st.move;
    const glassMoves = id === "received_read" || id === "file_send";
    if (glassMoves && st.phase !== "idle") {
      lift = st.phase === "enter" ? ramp(st.k, 0.3, 1) : st.phase === "exit" ? 1 - ramp(st.k, 0, 0.7) : 1;
    }
    if (chamber) chamber.position.y = chamberY0 + MAIL_MOVES.glassLift * lift;
    if (active(st, "received_search") && st.phase === "loop") {
      if (dialPivot) dialPivot.rotation.z = dialAngle(st.t);
      for (let k = 0; k < MAIL_MOVES.pipeCaps; k++) {
        const y = pipeCapsY(st.t, k);
        if (y === null) continue;
        const c = pipeCaps[k];
        c.visible = true;
        c.position.set(MAIL.tubeX, y, MAIL.tubeZ);
        const stopped = k === MAIL_MOVES.pipeCaps - 1 && Math.abs(y - MAIL_MOVES.stopY) < 1e-6;
        (c.material as THREE.MeshStandardMaterial).emissiveIntensity = stopped ? 2.6 : 1.0;
      }
    }
    if (active(st, "received_list") && slotMesh) {
      instanceVisible(slotMesh, false, slotBase);
      const loop = st.phase === "loop";
      const from = st.cycle % 2 === 0 ? 4 : 5;
      const to = st.cycle % 2 === 0 ? 5 : 4;
      const filled = new Set(FILLED);
      if (st.cycle % 2 === 1) {
        filled.delete(4);
        filled.add(5);
      }
      const L = loop ? listHand(s, st.t, st.cycle) : null;
      slotCaps.forEach((c, i) => {
        if (!filled.has(i) && !(L && L.cap && i === from)) {
          if (!(loop && st.t > 2.95 && i === to)) return;
        }
        c.visible = true;
        const [x, z] = slotLocal(i);
        c.position.set(x, SLOT_CAP_Y, z);
        if (loop && st.t >= 1.85 && i === from && st.t <= 2.95 && L && L.cap) {
          const p = toModel(L.cap);
          c.position.copy(p);
        }
        if (loop && i === from && st.t > 2.95) c.visible = false;
      });
      if (loop && L && L.glow >= 0) {
        const seq = SWEEP;
        seq.forEach((slot, j) => {
          const d = L.glow - j;
          if (d > -0.2 && d < 1.6) {
            rings[slot].visible = true;
            (rings[slot].material as THREE.MeshStandardMaterial).emissiveIntensity = 2.2 * (1 - Math.max(0, d) / 1.6);
          }
        });
      }
    }
    if (active(st, "received_read") && st.phase === "loop") {
      const t = st.t;
      if (!(t < 0.15 || t >= 3.35)) for (const m of chamberCaps) m.visible = false;
    }
    if (active(st, "received_read") && st.phase === "exit" && st.cut) for (const m of chamberCaps) m.visible = true;
    if (active(st, "file_send")) {
      if (st.phase === "loop") {
        for (const m of chamberCaps) m.visible = false;
        const t = st.t;
        if (t < 1.0) {
          const c = pipeCaps[MAIL_MOVES.pipeCaps];
          c.visible = true;
          c.position.set(MAIL.tubeX, Math.max(CAPSULE_Y, PIPE_HIGH - (PIPE_HIGH - CAPSULE_Y) * ramp(t, 0, 0.95)), MAIL.tubeZ);
          c.scale.setScalar(1.07);
        }
        if (t >= 2.5) {
          const c = slotCaps[2];
          c.visible = true;
          const [x, z] = slotLocal(2);
          c.position.set(x, SLOT_CAP_Y - MAIL_MOVES.sink * ramp(t, 2.55, 3.0), z);
          c.scale.setScalar(1 - 0.6 * ramp(t, 2.7, 3.05));
          rings[2].visible = true;
          (rings[2].material as THREE.MeshStandardMaterial).emissiveIntensity = 2.4 * bump(t, 2.5, 3.1, 0.2);
        } else slotCaps[2].scale.setScalar(1);
      } else if (st.phase === "enter") for (const m of chamberCaps) m.visible = st.k < 0.98;
    }
    for (const c of slotCaps) if (c !== slotCaps[2]) c.scale.setScalar(1);
  };
}

export const MAIL_KIT: Kit = { kind: "mail_tube", moves: [received_search, received_list, received_read, file_send], fx: mailFx };
