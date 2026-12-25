import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { MAIL, TUBE_CABINET, TUBE_TOP } from "../../../items/library";
import { C } from "../../../items/kit";
import { fade, fxMat } from "../../../fx/glow";
import { HELD_FADE } from "../../play";
import { toRoot, type Frame } from "../../frame";
import { nudge } from "../../stance";
import { smooth } from "../../sequence";
import { body, bump, clamp01, held, lerp3, ramp, spotOf, vec } from "../kit";
import { spot } from "../../spots";
import type { Ctx, FxState, Kit, Live, Spot } from "../types";
import { active, instanceVisible, matrices, named, pivot, standMove } from "./common";

export const MAIL_MOVES = {
  dial: { inward: -0.028, side: 0.172, turn: 0.87 },
  near: { inward: 0.119, side: 0.061 },
  tube: { inward: 0.407, side: -0.311 },
  search: { loop: 3.4, bow: 0.3, strokes: 3, run: [0.2, 1.9] as const, rise: [2.15, 2.7] as const, back: [2.62, 3.2] as const, hold: 3.0, twist: 0.75 },
  list: { loop: 3.8, per: 0.8, lean: 1.5, order: [1, 3, 0, 2], sink: [3.2, 3.7] as const, lift: 0.12, elbow: [0.8, -0.7, -0.2] as [number, number, number], turn: -0.55, cross: [0, -0.15] as const, lead: 0.4, taps: 8, split: [0.45, 0.55] as const },
  read: { loop: 3.9, lean: 0.7 },
  send: { loop: 3.4, lean: 0.8, fall: [0.1, 1.1] as const },
  ages: ["#22d3ee", "#34d399", "#c4b5fd", "#8b6cff"],
  glows: [2.6, 2.0, 1.3, 0.9],
  hover: 0.075,
  twist: 0.5,
  gripAbove: 0.1,
  glassLift: 0.2,
  pipeSpeed: 1.6,
  pipeCaps: 3,
  stopY: 1.62,
  sink: 0.13,
  fade: 0.22,
};

const H = TUBE_CABINET;
const CHAMBER_Y = H + 0.04;
const PIPE_LOW = CHAMBER_Y + 0.34;
const PIPE_HIGH = TUBE_TOP - 0.12;
const HOLE_Y = H + MAIL.holeY;
const SLOT_CAP_Y = HOLE_Y + 0.05;
const CAPSULE_Y = CHAMBER_Y + MAIL.capsuleY;
const GRIP_Y = SLOT_CAP_Y + 0.058 + MAIL_MOVES.gripAbove;

function front(s: Spot): number {
  return s.place.d / 2 - 0.03;
}

function dialPoint(s: Spot, out = 0): Vec3 {
  const n = MAIL.dialZ + 0.0175 + out;
  const c = Math.cos(MAIL.tilt);
  const k = Math.sin(MAIL.tilt);
  return s.model(MAIL.plateX + MAIL.dialX, MAIL.plateLift + MAIL.dialY * c + n * k, front(s) - MAIL.dialY * k + n * c);
}

function slotLocal(i: number): [number, number] {
  const r = Math.floor(i / 4);
  const c = i % 4;
  return [MAIL.slotX - 0.15 + c * MAIL.slotPitch, MAIL.slotZ - MAIL.slotRow / 2 + r * MAIL.slotRow];
}

const FILLED = [0, 1, 3, 4, 6, 7];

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
  const n = clamp01((t - a) / (b - a)) * S.strokes;
  const whole = Math.floor(n);
  const part = n - whole;
  const fwd = part < 0.55 ? (1 - Math.cos((part / 0.55) * Math.PI)) / 2 : 1;
  return -((whole + fwd) / S.strokes) * Math.PI * 2;
}

function twistAt(t: number): number {
  const S = MAIL_MOVES.search;
  const [a, b] = S.run;
  if (t < a || t > b) return 0;
  const p = (((t - a) / (b - a)) * S.strokes) % 1;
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
  if (!last) {
    const y = PIPE_LOW + dt * MAIL_MOVES.pipeSpeed;
    return y > PIPE_HIGH ? null : y;
  }
  const stopAt = (MAIL_MOVES.stopY - PIPE_LOW) / MAIL_MOVES.pipeSpeed;
  if (dt < stopAt) return PIPE_LOW + (dt * MAIL_MOVES.pipeSpeed * (1 - 0.35 * (dt / stopAt) ** 2)) / (1 - 0.35 / 3);
  const resume = S.hold - start;
  if (dt < resume) return MAIL_MOVES.stopY;
  const y = MAIL_MOVES.stopY + (dt - resume) * MAIL_MOVES.pipeSpeed * 2;
  return y > PIPE_HIGH ? null : y;
}

function bowAmount(t: number): number {
  const S = MAIL_MOVES.search;
  return 1 - 0.8 * smooth(ramp(t, S.rise[0], S.rise[1])) + 0.8 * smooth(ramp(t, S.back[0], S.back[1]));
}

function bow(f: Frame, b: number): void {
  const a = b * MAIL_MOVES.search.bow;
  nudge(f.body, "hips", 0.92 * a);
  nudge(f.body, "spine", 0.17 * a);
  nudge(f.body, "chest", 0.11 * a);
  nudge(f.body, "head", -0.12 * a);
  f.body.hips = [f.body.hips[0], f.body.hips[1] - 0.012 * a, f.body.hips[2] - 0.075 * a];
}

function searchWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const a = bowAmount(t);
  const up = 1 - (a - 0.2) / 0.8;
  bow(f, a);
  const knob = dialPoint(s, 0.045);
  const dial: Vec3 = [knob[0], knob[1] + 0.06, knob[2]];
  const rest = lerp3(body(f, [-0.16, 0.86, 0.16]), body(f, [-0.2, 0.92, 0.1]), clamp01(up));
  const out = dialPoint(s, 0.12);
  const away: Vec3 = [out[0], out[1] + 0.07, out[2]];
  const hand = t < 2.75 ? (t < 2.05 ? lerp3(dial, away, smooth(ramp(t, 1.85, 2.05))) : lerp3(away, rest, smooth(ramp(t, 2.05, 2.4)))) : t < 3.2 ? lerp3(rest, away, smooth(ramp(t, 2.75, 3.2))) : lerp3(away, dial, smooth(ramp(t, 3.2, 3.38)));
  f.hands.R = { p: hand, w: 1, elbow: [-0.7, -0.6, -0.3], twist: twistAt(t), wrist: [0.25, 0, 0.2] };
  f.hands.L = { p: body(f, [0.18, 0.86 + 0.06 * up, 0.12 - 0.02 * up]), w: 1, elbow: [0.8, -0.8, -0.2], wrist: [0.4, 0, -0.2] };
  const pipe: Vec3 = s.model(MAIL.tubeX, MAIL_MOVES.stopY, MAIL.tubeZ);
  f.look = { p: lerp3(dialPoint(s), pipe, 0.6 + 0.4 * smooth(clamp01(up * 1.2))), w: 0.9 };
  return f;
}

type ListPlan = { hand: Vec3; carry: { rank: number; at: Vec3 } | null; slots: { rank: number; grow: number }[]; ring: { slot: number; k: number } | null };

function listPlan(s: Spot, t: number): ListPlan {
  const L = MAIL_MOVES.list;
  const hover: Vec3 = lerp3(slotWorld(s, 5, GRIP_Y + 0.1), slotWorld(s, 6, GRIP_Y + 0.1), 0.5);
  const up = (i: number) => slotWorld(s, i, GRIP_Y + L.lift);
  const at = (i: number) => slotWorld(s, i, GRIP_Y);
  const slots = Array.from({ length: 8 }, () => ({ rank: -1, grow: 0 }));
  let hand = hover;
  let carry: ListPlan["carry"] = null;
  let ring: ListPlan["ring"] = null;
  const k = Math.min(3, Math.floor(t / L.per));
  const u = t < 4 * L.per ? (t - k * L.per) / L.per : 1;
  for (let j = 0; j < 4; j++) {
    const src = 4 + L.order[j];
    const placed = j < k || (j === k && u >= 0.72) || t >= 4 * L.per;
    const taken = j < k || (j === k && u >= 0.35) || t >= 4 * L.per;
    if (!taken) slots[src] = { rank: j, grow: 1 };
    if (placed) slots[j] = { rank: j, grow: 1 };
  }
  if (t < 4 * L.per) {
    const src = 4 + L.order[k];
    const prev = k === 0 ? hover : up(k - 1);
    hand = vec(u, [
      [0, prev],
      [0.25, up(src)],
      [0.35, at(src)],
      [0.45, up(src)],
      [0.6, up(k)],
      [0.72, at(k)],
      [0.85, at(k)],
      [1, up(k)],
    ]);
    if (u >= 0.35 && u < 0.72) carry = { rank: k, at: [hand[0], hand[1] - 0.058 - MAIL_MOVES.gripAbove, hand[2]] };
    if (u >= 0.72) ring = { slot: k, k: bump(u, 0.72, 1, 0.1) };
  } else {
    hand = lerp3(up(3), hover, smooth(ramp(t, 4 * L.per, 4 * L.per + 0.35)));
    const q = smooth(ramp(t, L.sink[0], L.sink[1]));
    for (let j = 0; j < 4; j++) {
      slots[j] = { rank: j, grow: 1 - q };
      slots[4 + L.order[j]] = { rank: j, grow: q };
    }
  }
  return { hand, carry, slots, ring };
}

function lean(f: Frame, a: number): void {
  nudge(f.body, "hips", 0.34 * a);
  nudge(f.body, "spine", 0.1 * a);
  nudge(f.body, "chest", 0.06 * a);
  nudge(f.body, "head", -0.08 * a);
  f.body.hips = [f.body.hips[0], f.body.hips[1] - 0.006 * a, f.body.hips[2] - 0.05 * a];
}

function listTurn(s: Spot, f: Frame, t: number): number {
  const L = MAIL_MOVES.list;
  let across = 0;
  for (let i = -L.taps; i <= L.taps; i++) {
    const at = (((t + (L.lead * i) / L.taps) % L.loop) + L.loop) % L.loop;
    across += (toRoot(f, listPlan(s, at).hand)[0] * (L.taps + 1 - Math.abs(i))) / (L.taps + 1) ** 2;
  }
  return L.turn * smooth(clamp01((L.cross[0] - across) / (L.cross[0] - L.cross[1])));
}

function listWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const L = MAIL_MOVES.list;
  lean(f, L.lean);
  const tw = listTurn(s, f, t);
  nudge(f.body, "spine", 0, tw * L.split[0]);
  nudge(f.body, "chest", 0, tw * L.split[1]);
  const P = listPlan(s, t);
  f.hands.L = { p: P.hand, w: 1, elbow: L.elbow, wrist: [0.5, 0, 0] };
  f.hands.R = { p: body(twisted(f, tw), [-0.18, 0.9, 0.12]), w: 1, elbow: [-0.6, -1, -0.3] };
  f.look = { p: P.carry ? P.carry.at : lerp3(slotWorld(s, 1, HOLE_Y), slotWorld(s, 6, HOLE_Y), 0.5), w: 0.8 };
  return f;
}

type Carry = { kind: string; at: Vec3; o: number };

function twisted(f: Frame, tw: number): Frame {
  return { ...f, heading: f.heading + tw };
}

function readTwist(t: number): number {
  return MAIL_MOVES.twist * bump(t, 0.8, 3.2, 1.7);
}

const fin = (t: number, a: number) => smooth(ramp(t, a, a + MAIL_MOVES.fade));

const READ = { take: 0.36, open: 1.14, card: 1.2, stow: 2.68, shut: 2.86, back: 3.36 };

function readTaken(t: number): number {
  return fin(t, READ.take) - fin(t, READ.back);
}

function readPlan(s: Spot, f: Frame, t: number): { L: Vec3; R: Vec3; carry: Carry[]; card: { at: Vec3; o: number } | null } {
  const tf = twisted(f, MAIL_MOVES.twist);
  const grip = chamberWorld(s);
  const up = chamberWorld(s, 0.1);
  const out: Vec3 = lerp3(chamberWorld(s, 0.12), body(tf, [-0.12, 1.2, 0.3]), 0.45);
  const hold = body(tf, [-0.04, 1.17, 0.3]);
  const capL = body(tf, [0.06, 1.17, 0.3]);
  const eye = body(tf, [0.02, 1.4, 0.34]);
  const restL = body(f, [0.2, 0.92, 0.1]);
  const restR = body(f, [-0.18, 0.92, 0.14]);
  const way: Vec3 = [grip[0] + (restR[0] - grip[0]) * 0.35, grip[1] + 0.03, grip[2] + (restR[2] - grip[2]) * 0.35];
  const R = vec(t, [
    [0, restR],
    [0.2, way],
    [0.35, grip],
    [0.45, grip],
    [0.6, up],
    [0.78, out],
    [0.95, hold],
    [3.05, hold],
    [3.2, out],
    [3.35, up],
    [3.5, grip],
    [3.55, grip],
    [3.7, way],
    [3.9, restR],
  ]);
  const L = vec(t, [
    [0, restL],
    [0.8, restL],
    [1.0, capL],
    [1.25, capL],
    [1.65, eye],
    [2.45, eye],
    [2.75, capL],
    [3.05, capL],
    [3.4, restL],
    [3.9, restL],
  ]);
  const open = fin(t, READ.open) - fin(t, READ.shut);
  const taken = readTaken(t);
  const carry: Carry[] = [
    { kind: "mail_capsule", at: R, o: taken * (1 - open) },
    { kind: "mail_capsule_open", at: R, o: open },
  ].filter((c) => c.o > 0.001);
  const co = fin(t, READ.card) - fin(t, READ.stow);
  return { L, R, carry, card: co > 0.001 ? { at: L, o: co } : null };
}

function readWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  lean(f, MAIL_MOVES.read.lean * (1 - 0.8 * bump(t, 0.6, 3.3, 2.1)));
  const tw = readTwist(t);
  nudge(f.body, "spine", 0, tw * 0.45);
  nudge(f.body, "chest", 0, tw * 0.55);
  const p = readPlan(s, f, t);
  const twist = t > 1.0 && t < 1.25 ? -Math.sin(((t - 1.0) / 0.25) * Math.PI * 2) * 0.5 : t > 2.75 && t < 3.05 ? Math.sin(((t - 2.75) / 0.3) * Math.PI * 2) * 0.5 : 0;
  f.hands.R = { p: p.R, w: 1, elbow: [-0.8, -0.8, -0.2], wrist: [0.2, 0, 0] };
  f.hands.L = { p: p.L, w: 1, elbow: [0.8, -0.8, -0.2], twist, wrist: [0.3 * bump(t, 1.6, 2.5, 0.6), 0, 0] };
  f.held = p.carry.map((c) => held(c.kind, null, c.o, { at: c.at, rot: [0, tw, 0] }));
  if (p.card) f.held.push(held("mail_card", null, p.card.o, { at: p.card.at, rot: [-1.1 + 0.15 * Math.sin(t * 3), tw, -0.1] }));
  f.look = { p: p.card ? p.card.at : p.carry.length ? p.carry[0].at : chamberWorld(s), w: 0.9 };
  return f;
}

function sendTwist(t: number): number {
  return MAIL_MOVES.twist * bump(t, 1.35, 2.3, 0.45);
}

function fallY(t: number): number {
  const [a, b] = MAIL_MOVES.send.fall;
  const q = ramp(t, a, b);
  return PIPE_HIGH + 0.25 - (PIPE_HIGH + 0.25 - CAPSULE_Y) * q * q;
}

const SEND_SLOT = 5;

const SEND = { take: 1.16, drop: 2.7 };

function sendHeld(t: number): number {
  return fin(t, SEND.take) - fin(t, SEND.drop);
}

function sendPlan(s: Spot, f: Frame, t: number): { L: Vec3; R: Vec3; carry: Vec3 | null } {
  const tf = twisted(f, MAIL_MOVES.twist);
  const restR = body(f, [-0.18, 0.92, 0.14]);
  const restL = body(f, [0.18, 0.9, 0.12]);
  const grip = chamberWorld(s, 0.0);
  const up = chamberWorld(s, 0.1);
  const look = body(tf, [-0.05, 1.25, 0.32]);
  const meet = body(tf, [0.05, 1.23, 0.32]);
  const slotUp = slotWorld(s, SEND_SLOT, GRIP_Y + 0.13);
  const slot = slotWorld(s, SEND_SLOT, GRIP_Y);
  const R = vec(t, [
    [0, restR],
    [0.9, restR],
    [1.08, [grip[0] + (restR[0] - grip[0]) * 0.35, grip[1] + 0.03, grip[2] + (restR[2] - grip[2]) * 0.35]],
    [1.2, grip],
    [1.3, grip],
    [1.5, up],
    [1.75, look],
    [2.25, look],
    [2.55, slotUp],
    [2.7, slot],
    [2.85, slot],
    [3.05, slotUp],
    [3.22, [(slotUp[0] + restR[0]) / 2, slotUp[1], (slotUp[2] + restR[2]) / 2]],
    [3.4, restR],
  ]);
  const L = vec(t, [
    [0, restL],
    [1.7, restL],
    [1.9, meet],
    [2.2, meet],
    [2.45, restL],
    [3.4, restL],
  ]);
  let carry: Vec3 | null = null;
  if (t < 2.25) carry = R;
  else carry = lerp3(R, [R[0], R[1] - 0.058 - MAIL_MOVES.gripAbove, R[2]], ramp(t, 2.25, 2.55));
  return { L, R, carry: sendHeld(t) > 0.001 ? carry : null };
}

function sendWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  lean(f, MAIL_MOVES.send.lean * (0.5 + 0.5 * bump(t, 0.9, 1.6, 0.2) + 0.5 * bump(t, 2.4, 3.1, 0.2)));
  const tw = sendTwist(t);
  nudge(f.body, "spine", 0, tw * 0.45);
  nudge(f.body, "chest", 0, tw * 0.55);
  const p = sendPlan(s, f, t);
  f.hands.R = { p: p.R, w: 1, elbow: [-0.8, -0.8, -0.2], wrist: [0.5 * ramp(t, 2.25, 2.55), 0, 0] };
  f.hands.L = { p: p.L, w: 1, elbow: [0.8, -0.8, -0.2], wrist: [0.2, 0, -0.3 * bump(t, 1.7, 2.45, 0.3)] };
  const upright = ramp(t, 2.25, 2.55);
  if (p.carry) f.held = [held("mail_capsule_new", null, sendHeld(t), { at: p.carry, rot: [0, tw, (Math.PI / 2) * upright] })];
  const falling: Vec3 = s.model(MAIL.tubeX, Math.max(CAPSULE_Y, fallY(t)), MAIL.tubeZ);
  f.look = { p: t < 1.2 ? falling : p.carry ?? slotWorld(s, SEND_SLOT, HOLE_Y), w: 0.85 };
  return f;
}

const received_search = standMove("received_search", "mail_tube", MAIL_MOVES.search.loop, MAIL_MOVES.dial.inward, (ctx, f, t) => searchWork(ctx, f, t), {
  facing: "item",
  allow: [{ body: /^hand\.R$/, part: /^tube\.(dial|pointer)$/ }],
}, MAIL_MOVES.dial.side, MAIL_MOVES.dial.turn);
const received_list = standMove("received_list", "mail_tube", MAIL_MOVES.list.loop, MAIL_MOVES.near.inward, (ctx, f, t) => listWork(ctx, f, t), {
  allow: [{ body: /^hand\.L$/, part: /^fx\.slotcap$/ }],
}, MAIL_MOVES.near.side);
const received_read = standMove("received_read", "mail_tube", MAIL_MOVES.read.loop, MAIL_MOVES.tube.inward, (ctx, f, t) => readWork(ctx, f, t), {
  held: "mail_capsule",
  allow: [{ body: /^(hand|forearm)\.R$/, part: /^tube\.(capsule|band|cup|chamber)$/ }],
}, MAIL_MOVES.tube.side);
const file_send = standMove("file_send", "mail_tube", MAIL_MOVES.send.loop, MAIL_MOVES.tube.inward, (ctx, f, t) => sendWork(ctx, f, t), {
  held: "mail_capsule_new",
  allow: [{ body: /^(hand|forearm)\.R$/, part: /^(tube\.(capsule|band|cup|chamber)|fx\.arrive|fx\.slotcap)$/ }],
}, MAIL_MOVES.tube.side);

function capMat(color: string, glow: number): THREE.MeshStandardMaterial {
  return fxMat(color, glow);
}

function mailFx(live: Live) {
  const s = spot(live.id);
  const plate = live.part("tube.controls");
  const dial = plate ? named(plate, "tube.dial") : [];
  const pointer = plate ? named(plate, "tube.pointer") : [];
  const dialPivot = plate ? pivot(plate, [MAIL.dialX, MAIL.dialY, MAIL.dialZ], [...dial, ...pointer], "fx.dial") : null;
  const chamber = named(live.model, "tube.chamber")[0] ?? null;
  const chamberY0 = chamber ? chamber.position.y : 0;
  const statics = named(live.model, "tube.capsule").filter((m) => !(m as unknown as THREE.InstancedMesh).isInstancedMesh);
  const chamberCaps = [...statics.filter((m) => Math.abs(m.position.x - MAIL.tubeX) < 0.01 && Math.abs(m.position.y - CAPSULE_Y) < 0.02), ...named(live.model, "tube.band")];
  for (const m of chamberCaps) if (!Array.isArray(m.material)) m.material = m.material.clone();
  let slotMesh: THREE.InstancedMesh | null = null;
  live.model.traverse((o) => {
    if (o.name === "tube.capsule" && (o as THREE.InstancedMesh).isInstancedMesh) slotMesh = o as THREE.InstancedMesh;
  });
  const slotBase = slotMesh ? matrices(slotMesh) : [];
  const capGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.09, 16);
  const idleColor = C.glowSoft;
  const slotCaps = Array.from({ length: 8 }, (_, i) => {
    const m = new THREE.Mesh(capGeo, capMat(idleColor, 0.9));
    const [x, z] = slotLocal(i);
    m.position.set(x, SLOT_CAP_Y, z);
    m.name = "fx.slotcap";
    m.visible = false;
    live.overlay.add(m);
    return m;
  });
  const carried = new THREE.Mesh(capGeo, capMat(idleColor, 1));
  carried.name = "fx.slotcap";
  carried.visible = false;
  live.overlay.add(carried);
  const ringGeo = new THREE.RingGeometry(0.034, 0.046, 24);
  const rings = Array.from({ length: 8 }, (_, i) => {
    const m = new THREE.Mesh(ringGeo, fxMat("#fbbf24", 1.6, 0.9));
    const [x, z] = slotLocal(i);
    m.position.set(x, HOLE_Y + 0.002, z);
    m.rotation.x = -Math.PI / 2;
    m.name = "fx.ring";
    m.visible = false;
    live.overlay.add(m);
    return m;
  });
  const pipeGeo = new THREE.CapsuleGeometry(0.045, 0.1, 4, 12);
  const pipeCaps = Array.from({ length: MAIL_MOVES.pipeCaps }, () => {
    const m = new THREE.Mesh(pipeGeo, fxMat("#34d399", 1.2));
    m.name = "fx.pipecap";
    m.visible = false;
    live.overlay.add(m);
    return m;
  });
  const arrive = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.11, 4, 14), fxMat("#f472b6", 2.2));
  arrive.name = "fx.arrive";
  arrive.visible = false;
  live.overlay.add(arrive);
  const trail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.012, 0.34, 12), fxMat("#f472b6", 1.6, 0.35));
  trail.name = "fx.trail";
  trail.visible = false;
  live.overlay.add(trail);
  const flash = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.008, 8, 32), fxMat("#f472b6", 2.4, 0.9));
  flash.rotation.x = Math.PI / 2;
  flash.position.set(MAIL.tubeX, CHAMBER_Y + 0.04, MAIL.tubeZ);
  flash.name = "fx.flash";
  flash.visible = false;
  live.overlay.add(flash);
  const inv = new THREE.Matrix4();
  const toModel = (p: Vec3) => {
    live.overlay.updateWorldMatrix(true, false);
    inv.copy(live.overlay.matrixWorld).invert();
    return new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(inv);
  };
  const paint = (m: THREE.Mesh, rank: number) => {
    const mat = m.material as THREE.MeshStandardMaterial;
    const c = rank < 0 ? idleColor : MAIL_MOVES.ages[rank];
    mat.color.set(c);
    mat.emissive.set(c);
    mat.emissiveIntensity = rank < 0 ? 0.9 : MAIL_MOVES.glows[rank];
  };
  const place = (m: THREE.Mesh, i: number, grow: number) => {
    const [x, z] = slotLocal(i);
    m.visible = grow > 0.02;
    m.position.set(x, SLOT_CAP_Y - MAIL_MOVES.sink * (1 - grow), z);
    m.scale.set(1, Math.max(0.05, grow), 1);
  };
  return (st: FxState) => {
    for (const c of pipeCaps) c.visible = false;
    for (const r of rings) r.visible = false;
    for (const c of slotCaps) {
      fade(c, 1);
      c.visible = false;
    }
    carried.visible = false;
    fade(arrive, 1);
    arrive.visible = false;
    trail.visible = false;
    flash.visible = false;
    if (slotMesh) instanceVisible(slotMesh, true, slotBase);
    let rest = 1;
    if (dialPivot) dialPivot.rotation.z = 0;
    let lift = 0;
    const id = st.move;
    const glassMoves = id === "received_read" || id === "file_send";
    if (glassMoves && st.phase !== "idle") {
      lift = st.phase === "enter" ? ramp(st.k, 0.3, 1) : st.phase === "exit" ? 1 - ramp(st.k, 0, 0.7) : 1;
      if (id === "file_send") lift = st.phase === "loop" ? smooth(ramp(st.t, 0.95, 1.2)) - smooth(ramp(st.t, 2.3, 2.7)) : 0;
    }
    if (chamber) chamber.position.y = chamberY0 + MAIL_MOVES.glassLift * clamp01(lift);
    if (active(st, "received_search") && st.phase === "loop") {
      if (dialPivot) dialPivot.rotation.z = dialAngle(st.t);
      for (let k = 0; k < MAIL_MOVES.pipeCaps; k++) {
        const y = pipeCapsY(st.t, k);
        if (y === null) continue;
        const c = pipeCaps[k];
        c.visible = true;
        c.position.set(MAIL.tubeX, y, MAIL.tubeZ);
        const stopped = k === MAIL_MOVES.pipeCaps - 1 && Math.abs(y - MAIL_MOVES.stopY) < 1e-6;
        const mat = c.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = stopped ? 2.8 : 1.0;
        mat.color.set(stopped ? "#fbbf24" : "#34d399");
        mat.emissive.set(stopped ? "#fbbf24" : "#34d399");
      }
    }
    if (active(st, "received_list") && slotMesh) {
      instanceVisible(slotMesh, false, slotBase);
      if (st.phase === "loop") {
        const P = listPlan(s, st.t);
        P.slots.forEach((q, i) => {
          if (q.rank < 0) return;
          paint(slotCaps[i], q.rank);
          place(slotCaps[i], i, q.grow);
        });
        if (P.carry) {
          carried.visible = true;
          paint(carried, P.carry.rank);
          carried.position.copy(toModel(P.carry.at));
          carried.scale.set(1, 1, 1);
        }
        if (P.ring) {
          rings[P.ring.slot].visible = true;
          (rings[P.ring.slot].material as THREE.MeshStandardMaterial).emissiveIntensity = 2.6 * P.ring.k;
        }
      } else {
        const k = st.phase === "enter" ? st.k : st.cut ? 1 - smooth(clamp01(st.k / 0.6)) : 1 - st.k;
        const idle = 1 - smooth(ramp(k, 0.1, 0.5));
        const mine = smooth(ramp(k, 0.5, 0.95));
        for (const i of FILLED) {
          if (idle <= 0.02) continue;
          paint(slotCaps[i], -1);
          place(slotCaps[i], i, idle);
        }
        MAIL_MOVES.list.order.forEach((c, j) => {
          if (mine <= 0.02) return;
          paint(slotCaps[4 + c], j);
          place(slotCaps[4 + c], 4 + c, mine);
        });
      }
    }
    const back = smooth(st.k / HELD_FADE);
    if (active(st, "received_read")) {
      if (st.phase === "loop") rest = 1 - readTaken(st.t);
      if (st.phase === "exit" && st.cut && st.stopped?.phase === "loop") rest = 1 - readTaken(st.stopped.t) * (1 - back);
    }
    if (active(st, "file_send")) {
      const gone = (k: number) => smooth(ramp(k, 0.6, 1));
      if (st.phase === "enter") rest = 1 - gone(st.k);
      if (st.phase === "loop") rest = 0;
      if (st.phase === "exit") {
        const was = st.stopped?.phase === "enter" ? 1 - gone(st.stopped.t / file_send.enter) : 0;
        rest = st.cut ? was + (1 - was) * back : smooth(ramp(st.k, 0.3, 1));
      }
      if (st.phase === "loop") {
        const t = st.t;
        if (t < SEND.take + MAIL_MOVES.fade) {
          const y = Math.max(CAPSULE_Y, fallY(t));
          arrive.visible = y < PIPE_HIGH + 0.2;
          if (arrive.visible) fade(arrive, 1 - fin(t, SEND.take));
          arrive.position.set(MAIL.tubeX, y, MAIL.tubeZ);
          trail.visible = arrive.visible && t < MAIL_MOVES.send.fall[1];
          trail.position.set(MAIL.tubeX, y + 0.24, MAIL.tubeZ);
          const f = bump(t, MAIL_MOVES.send.fall[1] - 0.05, 1.3, 0.05);
          flash.visible = f > 0.02;
          flash.scale.setScalar(1 + 0.25 * f);
          (flash.material as THREE.MeshStandardMaterial).emissiveIntensity = 3 * f;
        }
        if (t >= SEND.drop) {
          const c = slotCaps[SEND_SLOT];
          fade(c, fin(t, SEND.drop));
          paint(c, 0);
          const mat = c.material as THREE.MeshStandardMaterial;
          mat.color.set("#f472b6");
          mat.emissive.set("#f472b6");
          const [x, z] = slotLocal(SEND_SLOT);
          c.position.set(x, SLOT_CAP_Y - MAIL_MOVES.sink * ramp(t, 2.85, 3.3), z);
          c.scale.set(1, 1 - 0.9 * ramp(t, 3.0, 3.35), 1);
          c.visible = t < 3.34 && fin(t, SEND.drop) > 0.01;
          rings[SEND_SLOT].visible = true;
          (rings[SEND_SLOT].material as THREE.MeshStandardMaterial).emissiveIntensity = 2.4 * bump(t, 2.8, 3.4, 0.2);
        }
      }
    }
    for (const c of slotCaps) if (!c.visible) c.scale.set(1, 1, 1);
    for (const m of chamberCaps) fade(m, rest);
  };
}

export const MAIL_KIT: Kit = { kind: "mail_tube", face: 2, upright: 1, moves: [received_search, received_list, received_read, file_send], fx: mailFx };
