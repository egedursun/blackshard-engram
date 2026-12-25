import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { DESK_HEIGHT } from "../../../items/furniture";
import { EDIT, READER } from "../../../items/library";
import { fxMat } from "../../../fx/glow";
import { buildProp } from "../../../fx/props";
import { REVIEW_PROPS } from "../../../fx/props/review";
import { dirToWorld, type Frame } from "../../frame";
import { headWorld } from "../../face";
import { hunch, nudge } from "../../stance";
import { smooth } from "../../sequence";
import { add3, body, bump, clamp01, held, lerp3, ramp, spotOf } from "../kit";
import { spot } from "../../spots";
import type { Ctx, FxState, Kit, Live, Spot } from "../types";
import { DESK_SIT } from "../seat";
import { HELD_FADE } from "../../play";
import { active, deskRest, deskChair, deskMove, named, pivot, type CutEdge, type DeskOpts, type Edge } from "./common";

const TOP = DESK_HEIGHT;
const PH = REVIEW_PROPS;

export const DESK_MOVES = {
  reader: { workGap: 0.34, extraIn: 0, extraOut: 0 } as DeskOpts,
  edit: { workGap: 0.28, extraIn: 0, extraOut: 0, flip: true } as DeskOpts,
  phones: { workGap: 0.28, extraIn: 1.3, extraOut: 1.2, flip: true } as DeskOpts,
  outline: { loop: 3.0, lens: 0.05, hunch: 0.45, zoom: 1.9 },
  search: { loop: 2.8, turns: 5, run: 1.8, hunch: 0.45, rows: 12 },
  read: { loop: 3.6, lines: 3, span: 1.2, hunch: 0.6, x0: -0.08, x1: 0.15, lineY: 0.035, pitch: 0.034 },
  listen: { loop: 3.2, beat: 0.8, nod: 0.09 },
  video: { loop: 3.6, presses: 3, hunch: 0.35, twist: 0.16 },
  audio: { loop: 2.4, strips: 4, stripW: 0.4, gap: 0.075, y0: TOP + 0.3, z: 0.1 },
  jog: { loop: 3.1, turns: 4, run: 1.9, hunch: 0.4 },
  scrub: { loop: 3.1, stop: 1.9, swings: 3 },
  jogAt: { x: 0.08, z: 0.3, y: 0.036, drop: 0.05, r: 0.045, hand: 0.065 },
  button: { x: 0.23, z: 0.34, y: 0.028, press: 0.008 },
  grab: [0.16, 0.32] as const,
  oneEar: 0.15,
  away: [0.08, 0, 0.08] as Vec3,
  press: { out: 0.02, down: 0.045, ahead: 0.035 },
  face: 1,
  stand: { x: 0.58, z: 0.2, yaw: 0 },
  spinIn: 0.12,
};

let current: Spot | null = null;

function lap(f: Frame, side: 1 | -1): Vec3 {
  if (current) return deskRest(current, f, side);
  return body(f, [side * 0.13, 0.71, 0.34]);
}

function using<T>(s: Spot, fn: () => T): T {
  const prev = current;
  current = s;
  try {
    return fn();
  } finally {
    current = prev;
  }
}

function headLocal(x: number, y: number, z: number): [number, number, number] {
  const a = READER.headTilt;
  const yy = y * Math.cos(a) - z * Math.sin(a);
  const zz = y * Math.sin(a) + z * Math.cos(a);
  return [x, TOP + READER.headY + yy, READER.headZ + READER.shift + zz];
}

function screenPoint(s: Spot, x: number, y: number, out = 0.02): Vec3 {
  const [mx, my, mz] = headLocal(x, y, 0.124 + out);
  return s.model(mx, my, mz);
}

function readerZ(z: number): number {
  return z + READER.shift;
}

function crankKnob(angle: number): [number, number, number] {
  const r = READER.crankArm - 0.005;
  return [READER.crankX + Math.cos(angle) * r, TOP + READER.crankY + 0.08, readerZ(READER.gateZ) - Math.sin(angle) * r];
}

export function spin(t: number, run: number, turns: number): number {
  const u = clamp01(t / run);
  const k = DESK_MOVES.spinIn;
  const eased = u < k ? (u * u) / (2 * k) : u - k / 2;
  return Math.PI * 2 * turns * (eased / (1 - k / 2));
}

function crankAngle(t: number): number {
  return spin(t, DESK_MOVES.search.run, DESK_MOVES.search.turns);
}

function crankSpeed(t: number): number {
  const S = DESK_MOVES.search;
  if (t >= S.run) return 0;
  return clamp01(t / (S.run * DESK_MOVES.spinIn));
}

function outlinePull(t: number): number {
  return smooth(ramp(t, 0.35, 1.0)) - smooth(ramp(t, 2.35, 2.95));
}

function outlineWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const O = DESK_MOVES.outline;
  const pull = outlinePull(t);
  f.body = hunch(f.body, O.hunch - 0.15 * pull);
  const lens = s.model(0.064, TOP + READER.lensY - 0.06, readerZ(READER.lensZ) + O.lens * pull);
  f.hands.R = { p: lens, w: 1, elbow: [-0.9, -0.8, -0.1], wrist: [0, 0, 0.6], twist: 0.3 };
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  f.look = { p: screenPoint(s, 0, 0.02), w: 0.9 };
  return f;
}

function searchWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const S = DESK_MOVES.search;
  const found = bump(t, S.run, S.loop - 0.05, 0.5);
  f.body = hunch(f.body, S.hunch + 0.25 * found);
  const k = crankKnob(crankAngle(t));
  f.hands.R = { p: s.model(k[0], k[1], k[2]), w: 1, elbow: [-1, -0.6, -0.1], wrist: [0.4, 0, 0] };
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  f.look = { p: screenPoint(s, 0, 0.01), w: 0.9 };
  return f;
}

function readLine(t: number): { line: number; u: number; advance: number } {
  const R = DESK_MOVES.read;
  const i = Math.min(R.lines - 1, Math.floor(t / R.span));
  const v = (t - i * R.span) / R.span;
  return { line: i, u: clamp01((v - 0.06) / 0.68), advance: smooth(ramp(v, 0.78, 0.98)) };
}

function readWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const R = DESK_MOVES.read;
  f.body = hunch(f.body, R.hunch);
  const { line, u, advance } = readLine(t);
  const v = (t - line * R.span) / R.span;
  const back = smooth(ramp(v, 0.76, 1));
  const x = R.x0 + (R.x1 - R.x0) * (u - back * u);
  const lift = Math.sin(Math.PI * back) * 0.035;
  f.hands.R = { p: screenPoint(s, x, R.lineY - 0.03, 0.045 + lift), w: 1, elbow: [-0.9, -0.9, -0.1], wrist: [-0.5, 0, 0.2] };
  const turn = (line + advance) * ((Math.PI * 2) / R.lines);
  const reel = s.model(-READER.reelX + Math.cos(turn) * 0.025, TOP + 0.24, readerZ(READER.gateZ) + Math.sin(turn) * 0.025);
  f.hands.L = { p: reel, w: 1, elbow: [1, -0.3, -0.2], wrist: [0.9, 0, 0] };
  f.look = { p: screenPoint(s, x, R.lineY), w: 0.9 };
  return f;
}

function headMatrix(f: Frame, face: number = DESK_MOVES.face): THREE.Matrix4 {
  return headWorld(f, { face });
}

function heldOf(f: Frame, m: THREE.Matrix4, opacity = 1) {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  m.decompose(p, q, new THREE.Vector3());
  const e = new THREE.Euler().setFromQuaternion(q, "YXZ");
  return held("headphones", null, opacity, { at: [p.x, p.y, p.z], rot: [e.x, e.y - f.heading, e.z] });
}

function onProp(m: THREE.Matrix4, local: Vec3): Vec3 {
  const v = new THREE.Vector3(...local).applyMatrix4(m);
  return [v.x, v.y, v.z];
}

function mixMatrix(a: THREE.Matrix4, b: THREE.Matrix4, k: number): THREE.Matrix4 {
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  a.decompose(pa, qa, sc);
  b.decompose(pb, qb, sc);
  return new THREE.Matrix4().compose(pa.lerp(pb, k), qa.slerp(qb, k), new THREE.Vector3(1, 1, 1));
}

function itemYaw(s: Spot): number {
  const a = s.model(0, 0, 0);
  const b = s.model(1, 0, 0);
  return Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
}

export function standMatrix(s: Spot): THREE.Matrix4 {
  const p = s.model(DESK_MOVES.stand.x, TOP + 0.27 - PH.bandTop + PH.bandW / 2, DESK_MOVES.stand.z);
  return new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), itemYaw(s) + Math.PI + DESK_MOVES.stand.yaw), new THREE.Vector3(1, 1, 1));
}

function oneEar(f: Frame, face: number = DESK_MOVES.face): THREE.Matrix4 {
  const c = new THREE.Vector3(-(PH.cupX - PH.cupW * PH.pad.shift - (PH.cupW * PH.pad.w) / 2), PH.cupY, 0);
  const t = new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(new THREE.Matrix4().makeRotationZ(DESK_MOVES.oneEar)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  return headMatrix(f, face).multiply(t);
}

const GRIP: Vec3 = [0, PH.bandTop + PH.bandW / 2 + 0.03, 0];

function cupGrip(side: 1 | -1): Vec3 {
  return [side * (PH.cupX + PH.cupW / 2 + 0.035), PH.cupY, 0];
}

function pressGrip(): Vec3 {
  const P = DESK_MOVES.press;
  return [-(PH.cupX + PH.cupW / 2 + P.out), PH.cupY - P.down, P.ahead];
}

function listenWork(f: Frame, t: number): Frame {
  const L = DESK_MOVES.listen;
  const beat = Math.sin((t / L.beat) * Math.PI * 2);
  nudge(f.body, "head", 0.06 + L.nod * (0.5 + 0.5 * beat), 0, 0.035 * Math.sin((t / (L.beat * 2)) * Math.PI * 2));
  nudge(f.body, "chest", 0, 0.05 * Math.sin((t / (L.beat * 4)) * Math.PI * 2), 0);
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  f.hands.R = { p: lap(f, -1), w: 1, elbow: [-0.6, -1, -0.4], wrist: [0.25, 0, 0.15] };
  f.look = null;
  f.held = [heldOf(f, headMatrix(f))];
  f.lids = 1;
  return f;
}

function scrubAngle(t: number): number {
  const S = DESK_MOVES.scrub;
  return t < S.stop ? Math.sin((t / S.stop) * Math.PI * 2 * S.swings) * 0.6 : 0;
}

function scrubWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const S = DESK_MOVES.scrub;
  const raise = bump(t, S.stop, S.loop - 0.1, 0.45);
  nudge(f.body, "spine", 0.08, 0, 0);
  nudge(f.body, "head", 0.06, -0.1, -0.14);
  f.look = null;
  const ear = oneEar(f);
  f.hands.R = { p: onProp(ear, pressGrip()), w: 1, elbow: [-0.9, -0.7, -0.2], wrist: [0, 0, 0.9] };
  const jog = jogPoint(s, scrubAngle(t), DESK_MOVES.jogAt.r);
  const up = body(f, [0.2, 1.17, 0.36]);
  f.hands.L = { p: lerp3(jog, up, raise), w: 1, elbow: [0.9, -0.8, -0.2], wrist: [-1.1 * raise + 0.5 * (1 - raise), 0, -0.15 * raise] };
  f.held = [heldOf(f, ear)];
  return f;
}

function phonesIn(lead: "R" | "both", faceAt: (k: number) => number = enterFace): Edge {
  return (ctx, f, k) => {
    const s = spotOf(ctx);
    const both = lead === "both";
    const stand = standMatrix(s);
    f.look = k < 0.45 ? { p: onProp(stand, [0, PH.cupY, 0]), w: 0.7 * (1 - ramp(k, 0.25, 0.45)) } : null;
    const done = both ? headMatrix(f, faceAt(k)) : oneEar(f, faceAt(k));
    const q = smooth(ramp(k, 0.24, 0.6));
    const prop = new THREE.Matrix4().makeTranslation(0, 0.08 * Math.sin(Math.PI * q), 0).multiply(mixMatrix(stand, done, q));
    const restL = lap(f, 1);
    const restR = lap(f, -1);
    const endL = f.hands.L ? f.hands.L.p : restL;
    const endR = f.hands.R ? f.hands.R.p : restR;
    const grip = onProp(stand, GRIP);
    const over: Vec3 = [grip[0], grip[1] + 0.06, grip[2]];
    let R: Vec3;
    if (k < 0.16) R = lerp3(restR, over, smooth(k / 0.16));
    else if (k < 0.23) R = lerp3(over, grip, smooth(ramp(k, 0.16, 0.23)));
    else if (k < 0.55) R = onProp(prop, GRIP);
    else if (both && k >= 0.77) R = add3(lerp3(onProp(prop, cupGrip(-1)), endR, smooth(ramp(k, 0.77, 1))), away(f, -1, ramp(k, 0.77, 1)));
    else R = lerp3(onProp(prop, GRIP), onProp(prop, both ? cupGrip(-1) : pressGrip()), smooth(ramp(k, 0.55, both ? 0.75 : 0.82)));
    const cupped = ramp(k, 0.55, both ? 0.75 : 0.82) * (both ? 1 - ramp(k, 0.77, 1) : 1);
    f.hands.R = { p: R, w: 1, elbow: [-0.9, -0.6, -0.2], wrist: [0.4 * (1 - cupped) * ramp(k, 0.1, 0.23), 0, 0.9 * cupped] };
    if (both) {
      let L: Vec3;
      if (k < 0.4) L = restL;
      else if (k < 0.62) L = lerp3(restL, onProp(prop, cupGrip(1)), smooth(ramp(k, 0.4, 0.62)));
      else if (k < 0.77) L = onProp(prop, cupGrip(1));
      else L = lerp3(onProp(prop, cupGrip(1)), endL, smooth(ramp(k, 0.77, 1)));
      f.hands.L = { p: L, w: 1, elbow: [0.9, -0.6, -0.2], wrist: [0, 0, -0.9 * ramp(k, 0.4, 0.62) * (1 - ramp(k, 0.77, 1))] };
      f.lids = ramp(k, 0.84, 1);
    } else {
      const L = lerp3(restL, endL, smooth(ramp(k, 0.5, 0.95)));
      f.hands.L = { ...(f.hands.L ?? { w: 1 }), p: L, w: 1 };
    }
    const o = inHand(k);
    f.held = o > 0.001 ? [heldOf(f, prop, o)] : [];
    return f;
  };
}

function away(f: Frame, side: 1 | -1, k: number): Vec3 {
  const A = DESK_MOVES.away;
  return dirToWorld(f.heading, [side * A[0] * Math.sin(Math.PI * k), A[1], A[2] * Math.sin(Math.PI * k)]);
}

function enterFace(k: number): number {
  const P = DESK_MOVES.phones;
  return DESK_MOVES.face * smooth((DESK_SIT.enter + k * P.extraIn) / (DESK_SIT.enter + P.extraIn));
}

function phonesOut(lead: "R" | "both"): Edge {
  const into = phonesIn(lead, () => 0);
  return (ctx, f, k) => into(ctx, f, 1 - k);
}

const restCut: CutEdge = (ctx, f) => {
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  f.hands.R = { p: lap(f, -1), w: 1, elbow: [-0.6, -1, -0.4], wrist: [0.25, 0, 0.15] };
  f.held = [];
  f.lids = 0;
  void ctx;
  return f;
};

function buttonPoint(s: Spot, down: number): Vec3 {
  const B = DESK_MOVES.button;
  return s.model(B.x, TOP + B.y + 0.04 - down, B.z);
}

function videoPress(t: number): { i: number; press: number; lean: number } {
  const V = DESK_MOVES.video;
  const span = V.loop / V.presses;
  const i = Math.min(V.presses - 1, Math.floor(t / span));
  const u = (t - i * span) / span;
  return { i, press: bump(u, 0.04, 0.2), lean: bump(u, 0.26, 0.92, 0.3) };
}

function videoScreen(s: Spot): Vec3 {
  return s.model(-EDIT.monitorX, TOP + EDIT.monitorY, EDIT.monitorZ + 0.02);
}

function videoWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const V = DESK_MOVES.video;
  const p = videoPress(t);
  f.body = hunch(f.body, V.hunch + 0.5 * p.lean);
  nudge(f.body, "spine", 0, V.twist * 0.4 * p.lean, 0);
  nudge(f.body, "chest", 0, V.twist * 0.6 * p.lean, 0);
  const hover = 0.02 * (1 - p.press) * (1 - p.lean);
  f.hands.R = { p: buttonPoint(s, DESK_MOVES.button.press * p.press - hover), w: 1, elbow: [-0.7, -1, -0.3], wrist: [0.4, 0, 0.1] };
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  f.look = { p: lerp3(buttonPoint(s, 0), videoScreen(s), 0.35 + 0.65 * Math.max(p.lean, 1 - p.press)), w: 0.9 };
  return f;
}

function stripPoint(s: Spot, i: number, out: number, dx = 0): Vec3 {
  const A = DESK_MOVES.audio;
  return s.model(EDIT.monitorX + dx, A.y0 + (A.strips - 1 - i) * A.gap * out + 0.02 * (1 - out), EDIT.monitorZ + 0.03 + (A.z - EDIT.monitorZ - 0.03) * out);
}

function audioOut(t: number): number {
  const A = DESK_MOVES.audio;
  return smooth(ramp(t, 0, 0.4)) - smooth(ramp(t, A.loop - 0.4, A.loop));
}

function audioTouch(t: number): { i: number; touch: number } {
  const span = 0.36;
  const i = Math.min(DESK_MOVES.audio.strips - 1, Math.max(0, Math.floor((t - 0.45) / span)));
  const u = (t - 0.45 - i * span) / span;
  return { i, touch: t < 0.45 || t > 0.45 + span * DESK_MOVES.audio.strips ? 0 : bump(u, 0.1, 0.75, 0.25) };
}

function audioWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const out = audioOut(t);
  f.body = hunch(f.body, 0.45);
  const { i, touch } = audioTouch(t);
  const pt = stripPoint(s, i, out, -0.13 + i * 0.04);
  const near: Vec3 = [pt[0], pt[1], pt[2]];
  const off = s.model(EDIT.monitorX - 0.13 + i * 0.04, DESK_MOVES.audio.y0 + (3 - i) * DESK_MOVES.audio.gap, DESK_MOVES.audio.z + 0.07);
  const reach = smooth(ramp(t, 0.2, 0.5)) * (1 - smooth(ramp(t, DESK_MOVES.audio.loop - 0.55, DESK_MOVES.audio.loop - 0.1)));
  const tip = lerp3(off, near, touch);
  f.hands.R = { p: lerp3(lap(f, -1), tip, reach), w: 1, elbow: [-0.45, -1, -0.1], wrist: [-0.3 * reach, 0, 0.3] };
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  f.look = { p: stripPoint(s, i, out), w: 0.9 };
  return f;
}

function jogPoint(s: Spot, angle = 0, r = 0): Vec3 {
  const J = DESK_MOVES.jogAt;
  return s.model(J.x + Math.cos(angle) * r, TOP + J.y + J.hand, J.z - Math.sin(angle) * r);
}

function jogAngle(t: number): number {
  return spin(t, DESK_MOVES.jog.run, DESK_MOVES.jog.turns);
}

function jogWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const J = DESK_MOVES.jog;
  const a = jogAngle(t);
  const tap = bump(t, J.run, J.run + 0.25);
  const lean = smooth(ramp(t, J.run + 0.15, J.run + 0.5)) - smooth(ramp(t, J.loop - 0.4, J.loop - 0.05));
  f.body = hunch(f.body, J.hunch + 0.45 * lean);
  nudge(f.body, "chest", 0, 0.12 * lean, 0);
  f.hands.R = { p: jogPoint(s, a, DESK_MOVES.jogAt.r), w: 1, elbow: [-0.8, -0.9, -0.2], wrist: [0.5 - 0.2 * tap, 0, 0] };
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  f.look = { p: lerp3(jogPoint(s), videoScreen(s), 0.3 + 0.7 * lean), w: 0.9 };
  return f;
}

function wrapEdge(e: Edge): Edge {
  return (ctx, f, k) => using(spotOf(ctx), () => e(ctx, f, k));
}

function wrapCut(e: CutEdge): CutEdge {
  return (ctx, f) => using(spotOf(ctx), () => e(ctx, f));
}

const reader = DESK_MOVES.reader;
const edit = DESK_MOVES.edit;
const phones = DESK_MOVES.phones;
const REST = wrapCut(restCut);
const SEAT_ALLOW = { body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ };

const doc_outline = deskMove("doc_outline", "microfilm", DESK_MOVES.outline.loop, reader, (ctx, f, t) => using(spotOf(ctx), () => outlineWork(ctx, f, t)), { cut: REST }, { allow: [SEAT_ALLOW, { body: /^hand\.R$/, part: /^reader\.lens$/ }] });
const doc_search = deskMove("doc_search", "microfilm", DESK_MOVES.search.loop, reader, (ctx, f, t) => using(spotOf(ctx), () => searchWork(ctx, f, t)), { cut: REST }, { allow: [SEAT_ALLOW, { body: /^hand\.R$/, part: /^crank\.knob$/ }] });
const doc_read = deskMove("doc_read", "microfilm", DESK_MOVES.read.loop, reader, (ctx, f, t) => using(spotOf(ctx), () => readWork(ctx, f, t)), { cut: REST }, { allow: [SEAT_ALLOW, { body: /^hand\.L$/, part: /^reader\.(hub|reel|film)$/ }] });
const PHONES_ALLOW = [SEAT_ALLOW, { body: /^hand\.R$/, part: /^(headphones\.(cup|band|pole)|fx\.phones)$/ }];
const JOG_ALLOW = { body: /^hand\.[LR]$/, part: /^(console\.(jog|dimple)|glow\.jog)$/ };
const listen_audio = deskMove("listen_audio", "editing_desk", DESK_MOVES.listen.loop, phones, (ctx, f, t) => using(spotOf(ctx), () => listenWork(f, t)), { in: wrapEdge(phonesIn("both")), out: wrapEdge(phonesOut("both")), cut: REST }, { held: "headphones", allow: PHONES_ALLOW });
const describe_video = deskMove("describe_video", "editing_desk", DESK_MOVES.video.loop, edit, (ctx, f, t) => using(spotOf(ctx), () => videoWork(ctx, f, t)), { cut: REST }, { allow: [SEAT_ALLOW, { body: /^hand\.R$/, part: /^fx\.button/ }] });
const describe_audio = deskMove("describe_audio", "editing_desk", DESK_MOVES.audio.loop, edit, (ctx, f, t) => using(spotOf(ctx), () => audioWork(ctx, f, t)), { cut: REST });
const search_video = deskMove("search_video", "editing_desk", DESK_MOVES.jog.loop, edit, (ctx, f, t) => using(spotOf(ctx), () => jogWork(ctx, f, t)), { cut: REST }, { allow: [SEAT_ALLOW, JOG_ALLOW] });
const search_audio = deskMove("search_audio", "editing_desk", DESK_MOVES.scrub.loop, phones, (ctx, f, t) => using(spotOf(ctx), () => scrubWork(ctx, f, t)), { in: wrapEdge(phonesIn("R")), out: wrapEdge(phonesOut("R")), cut: REST }, { held: "headphones", allow: [...PHONES_ALLOW, JOG_ALLOW] });

const INK = {
  bg: "#0a0918",
  head: "#c4b5fd",
  lit: "#8b6cff",
  line: "#22d3ee",
  mark: "#fbbf24",
};

function words(width: number, seed: number): [number, number][] {
  const out: [number, number][] = [];
  let x = 0;
  let k = seed;
  while (x < width - 0.012) {
    const w = Math.min(width - x, 0.022 + 0.04 * ((Math.sin(k * 12.9898) * 43758.5453) % 1 + 1) % 1);
    out.push([x + w / 2, w]);
    x += w + 0.01;
    k++;
  }
  return out;
}

function textRow(width: number, h: number, seed: number, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  for (const [x, w] of words(width, seed)) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.002), mat);
    m.position.x = x;
    m.name = "fx.word";
    g.add(m);
  }
  return g;
}

type OutlineRow = { g: THREE.Group; head: boolean; idx: number; mat: THREE.MeshStandardMaterial };

const OUTLINE = [1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0];

function readerFx(live: Live) {
  const s = spot(live.id);
  const crank = live.part("reader.crank");
  const lens = live.part("reader.lens");
  const lensZ = lens ? lens.position.z : 0;
  const reels = named(live.model, "reader.hub").concat(named(live.model, "reader.film"));
  const head = live.part("reader.head");
  const lines = head ? [...named(head, "glow.lines"), ...named(head, "glow.cursor")] : [];
  const overlay = new THREE.Group();
  overlay.name = "fx.reader";
  if (head) head.add(overlay);
  const Z = 0.1255;
  const bg = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.272, 0.002), new THREE.MeshStandardMaterial({ color: INK.bg, roughness: 0.6, emissive: new THREE.Color(INK.bg), emissiveIntensity: 0.4 }));
  bg.position.set(0, 0.01, Z);
  bg.name = "fx.page";
  overlay.add(bg);
  const outline = new THREE.Group();
  outline.name = "fx.outline";
  overlay.add(outline);
  let hi = 0;
  const orows: OutlineRow[] = OUTLINE.map((h, i) => {
    const mat = h ? fxMat(INK.head, 0.7) : fxMat(INK.line, 0.55, 0.85);
    const g = textRow(h ? 0.2 : 0.3, 1, i * 7 + 3, mat);
    g.name = h ? "fx.heading" : "fx.row";
    outline.add(g);
    return { g, head: !!h, idx: h ? hi++ : -1, mat };
  });
  const bullets = orows.filter((r) => r.head).map(() => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.002), fxMat(INK.mark, 1.8));
    m.name = "fx.bullet";
    outline.add(m);
    return m;
  });
  const stream = new THREE.Group();
  stream.name = "fx.stream";
  overlay.add(stream);
  const streamMat = fxMat(INK.line, 0.7, 1);
  const srows = Array.from({ length: DESK_MOVES.search.rows }, (_, i) => {
    const g = textRow(i % 4 === 0 ? 0.22 : 0.4, 0.009, i * 5 + 1, i % 4 === 0 ? fxMat(INK.head, 0.8) : streamMat);
    g.name = "fx.row";
    stream.add(g);
    return g;
  });
  const smear = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.25, 0.002), fxMat(INK.line, 0.6, 0.2));
  smear.position.set(0, 0.01, Z + 0.004);
  smear.name = "fx.blur";
  overlay.add(smear);
  const found = new THREE.Group();
  found.name = "fx.found";
  for (const [w, h, y] of [[0.44, 0.004, 0.014], [0.44, 0.004, -0.014], [0.004, 0.032, 0]] as const) {
    for (const sx of w > 0.1 ? [0] : [-0.22, 0.22]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.002), fxMat(INK.mark, 2));
      m.position.set(sx, y, 0);
      found.add(m);
    }
  }
  overlay.add(found);
  const read = new THREE.Group();
  read.name = "fx.read";
  overlay.add(read);
  const readMat = fxMat(INK.line, 0.6, 0.9);
  const R = DESK_MOVES.read;
  const rrows = Array.from({ length: 9 }, (_, i) => {
    const g = textRow(0.4, 0.01, (i % 3) * 11 + 2, readMat);
    g.name = "fx.row";
    read.add(g);
    return g;
  });
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.026, 0.002), fxMat(INK.lit, 1.1, 0.45));
  band.position.set(0, R.lineY, Z + 0.001);
  band.name = "fx.line";
  read.add(band);
  const caret = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.03, 0.002), fxMat(INK.mark, 2.2));
  caret.name = "fx.caret";
  read.add(caret);
  const crankArm = READER.crankArm;
  const blur = new THREE.Mesh(new THREE.RingGeometry(crankArm - 0.03, crankArm + 0.012, 40), new THREE.MeshStandardMaterial({ color: INK.head, emissive: new THREE.Color(INK.head), emissiveIntensity: 0.8, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  blur.rotation.x = -Math.PI / 2;
  blur.position.set(READER.crankX, TOP + READER.crankY + 0.012, readerZ(READER.gateZ));
  blur.name = "fx.spin";
  live.model.add(blur);
  const X0 = -0.215;
  return (st: FxState) => {
    deskChair(live, st, s, reader);
    overlay.visible = false;
    outline.visible = false;
    stream.visible = false;
    read.visible = false;
    smear.visible = false;
    found.visible = false;
    blur.visible = false;
    for (const l of lines) l.visible = true;
    if (crank) crank.rotation.y = 0;
    if (lens) lens.position.z = lensZ;
    for (const r of reels) r.rotation.y = 0;
    const id = st.phase === "loop" ? st.move : null;
    if (!id || !(id === "doc_outline" || id === "doc_search" || id === "doc_read") || !active(st, id)) return;
    overlay.visible = true;
    for (const l of lines) l.visible = false;
    const t = st.t;
    if (id === "doc_outline") {
      const O = DESK_MOVES.outline;
      const pull = outlinePull(t);
      if (lens) lens.position.z = lensZ + O.lens * pull;
      outline.visible = true;
      const z = O.zoom - (O.zoom - 1) * pull;
      const pitch = 0.0215 * z;
      let b = 0;
      orows.forEach((r, i) => {
        const y = 0.128 - i * pitch;
        const inside = y > -0.118;
        r.g.visible = inside;
        r.g.position.set(X0 + (r.head ? 0 : 0.02 * z), y, Z + 0.0015);
        r.g.scale.set(Math.min(z, 1.45), (r.head ? 0.014 : 0.007) * z, 1);
        if (r.head) {
          const on = smooth(ramp(t, 1.05 + r.idx * 0.22, 1.25 + r.idx * 0.22)) * (1 - smooth(ramp(t, 2.3, 2.55)));
          r.mat.emissive.set(on > 0.5 ? INK.lit : INK.head);
          r.mat.color.set(on > 0.5 ? INK.head : INK.head);
          r.mat.emissiveIntensity = 0.7 + 2.2 * on;
          const m = bullets[b++];
          m.visible = inside && on > 0.05;
          m.position.set(X0 - 0.012, y, Z + 0.002);
          m.scale.setScalar(0.4 + 0.6 * on);
        }
      });
      for (; b < bullets.length; b++) bullets[b].visible = false;
    }
    if (id === "doc_search") {
      const S = DESK_MOVES.search;
      const a = crankAngle(t);
      if (crank) crank.rotation.y = a;
      for (const r of reels) r.rotation.y = a * 1.6;
      const speed = crankSpeed(t);
      stream.visible = true;
      const pitch = 0.03;
      const span = pitch * S.rows;
      const shift = (a / (Math.PI * 2 * S.turns)) * span;
      srows.forEach((g, i) => {
        const y = ((((0.13 - i * pitch + shift) % span) + span) % span) - span + 0.145;
        g.position.set(X0, y, Z + 0.0015);
        g.visible = y > -0.12 && y < 0.14;
        g.scale.set(1, 1 + 2.2 * speed, 1);
      });
      streamMat.opacity = 1 - 0.55 * speed;
      streamMat.transparent = true;
      smear.visible = speed > 0.02;
      (smear.material as THREE.MeshStandardMaterial).opacity = 0.36 * speed;
      blur.visible = speed > 0.02;
      (blur.material as THREE.MeshStandardMaterial).opacity = 0.45 * speed;
      const flash = bump(t, S.run, S.loop - 0.08, 0.45);
      found.visible = flash > 0.02;
      found.position.set(0, 0.01, Z + 0.003);
      found.children.forEach((m) => (((m as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = 0.6 + 2.2 * flash));
    }
    if (id === "doc_read") {
      const { line, u, advance } = readLine(t);
      const turn = (line + advance) * ((Math.PI * 2) / R.lines);
      for (const r of reels) r.rotation.y = turn;
      read.visible = true;
      const scroll = (line + advance) * R.pitch;
      const span = R.pitch * 9;
      rrows.forEach((g, i) => {
        const y = ((((R.lineY + (4 - i) * R.pitch + scroll) % span) + span) % span) + R.lineY - 4.5 * R.pitch;
        g.position.set(X0, y, Z + 0.0015);
        g.visible = y > -0.12 && y < 0.14;
      });
      const v = (t - line * R.span) / R.span;
      const back = smooth(ramp(v, 0.76, 1));
      const x = R.x0 + (R.x1 - R.x0) * (u - back * u);
      caret.position.set(x, R.lineY, Z + 0.003);
      caret.visible = back < 0.5;
    }
  };
}

function inHand(k: number): number {
  return smooth(ramp(k, DESK_MOVES.grab[0], DESK_MOVES.grab[1]));
}

function wornAt(phase: string, t: number): number {
  const P = DESK_MOVES.phones;
  if (phase === "loop") return 1;
  if (phase === "enter") return inHand(clamp01((t - DESK_SIT.enter) / P.extraIn));
  if (phase === "exit") return t < P.extraOut ? inHand(1 - t / P.extraOut) : 0;
  return 0;
}

function fadeable(root: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const out: THREE.MeshStandardMaterial[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const c = (m.material as THREE.MeshStandardMaterial).clone();
    m.material = c;
    out.push(c);
  });
  return out;
}

function editFx(live: Live) {
  const s = spot(live.id);
  const J = DESK_MOVES.jogAt;
  const B = DESK_MOVES.button;
  const deck = live.part("editing.console");
  const jogParts = deck ? [...named(deck, "console.jog"), ...named(deck, "glow.jog"), ...named(deck, "console.dimple")] : [];
  const jog = deck ? pivot(deck, [EDIT.jogX, 0, EDIT.jogZ], jogParts, "fx.jog") : null;
  const stand = live.part("editing.headphones");
  if (stand) stand.position.set(DESK_MOVES.stand.x, stand.position.y, DESK_MOVES.stand.z);
  const standPhones = stand ? [...named(stand, "headphones.band"), ...named(stand, "headphones.cup")] : [];
  const rest = buildProp("headphones");
  rest.name = "fx.phones";
  const restMats = fadeable(rest);
  live.overlay.add(rest);
  const inv = new THREE.Matrix4();
  const button = new THREE.Group();
  button.name = "fx.button";
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.014, 0.08), new THREE.MeshStandardMaterial({ color: "#1f2633", roughness: 0.45 }));
  base.position.y = 0.007;
  base.name = "fx.button.base";
  const capMat = fxMat("#22d3ee", 1.1);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.016, 24), capMat);
  cap.position.y = 0.022;
  cap.name = "fx.button.cap";
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.003, 8, 28), fxMat("#8b6cff", 1.4));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.0145;
  ring.name = "fx.button.ring";
  button.add(base, cap, ring);
  button.position.set(B.x, TOP, B.z);
  live.model.add(button);
  const monitors = named(live.model, "screen.video");
  const left = monitors.map((m) => m.parent!).find((p) => p.position.x < 0) ?? null;
  const right = monitors.map((m) => m.parent!).find((p) => p.position.x > 0) ?? null;
  const leftContent = left ? [...named(left, "glow.sky"), ...named(left, "glow.ground"), ...named(left, "glow.sun")] : [];
  const rightWave = right ? named(right, "glow.wave") : [];
  const film = new THREE.Group();
  film.name = "fx.film";
  if (left) left.add(film);
  const tones = ["#c4b5fd", "#f472b6", "#34d399", "#8b6cff", "#fbbf24", "#22d3ee"];
  const frames = tones.map((c, i) => {
    const g = new THREE.Group();
    const bg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.2, 0.002), fxMat(c, 0.9));
    const fg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.07, 0.002), fxMat(tones[(i + 2) % tones.length], 1.0));
    fg.position.set(0, -0.065, 0.001);
    bg.name = "fx.frame";
    fg.name = "fx.frame";
    g.add(bg, fg);
    g.position.z = 0.021;
    film.add(g);
    return g;
  });
  const border = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.22, 0.001), fxMat("#ffffff", 2.0));
  border.position.z = 0.0205;
  border.name = "fx.border";
  film.add(border);
  const big = new THREE.Group();
  big.name = "fx.bigframe";
  if (left) left.add(big);
  const bigBg = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.28, 0.002), fxMat(tones[0], 0.9));
  const bigFg = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.1, 0.002), fxMat(tones[2], 1.0));
  bigFg.position.set(0, -0.09, 0.001);
  const bigSun = new THREE.Mesh(new THREE.CircleGeometry(0.035, 20), fxMat("#fbbf24", 1.4));
  bigSun.position.set(0.15, 0.07, 0.002);
  for (const m of [bigBg, bigFg, bigSun]) m.name = "fx.frame";
  big.add(bigBg, bigFg, bigSun);
  big.position.z = 0.021;
  const flashMat = fxMat(tones[0], 1.2);
  const flashBar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.014, 0.034), flashMat);
  flashBar.position.set(0, 0.188, 0);
  flashBar.name = "fx.flash";
  if (left) left.add(flashBar);
  const strips = new THREE.Group();
  strips.name = "fx.strips";
  live.overlay.add(strips);
  const stripTones = ["#22d3ee", "#f472b6", "#8b6cff", "#34d399"];
  const A = DESK_MOVES.audio;
  const stripMeshes = stripTones.map((c, k) => {
    const g = new THREE.Group();
    g.name = "fx.band";
    const n = 16;
    for (let i = 0; i < n; i++) {
      const h = 0.014 + 0.036 * Math.abs(Math.sin(i * 0.9 + k * 1.7)) * (0.5 + 0.5 * Math.abs(Math.cos(i * 0.37 + k)));
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.017, h, 0.006), fxMat(c, 1.3));
      b.position.x = -A.stripW / 2 + A.stripW / n / 2 + i * (A.stripW / n);
      b.name = "fx.strip";
      g.add(b);
    }
    strips.add(g);
    return g;
  });
  return (st: FxState) => {
    deskChair(live, st, s, st.move === "listen_audio" || st.move === "search_audio" ? phones : edit);
    if (jog) {
      jog.position.set(J.x - EDIT.deckX, -J.drop, J.z - EDIT.deckZ);
      jog.rotation.y = 0;
    }
    film.visible = false;
    big.visible = false;
    strips.visible = false;
    flashBar.visible = false;
    cap.position.y = 0.022;
    capMat.emissiveIntensity = 1.1;
    for (const m of leftContent) m.visible = true;
    for (const w of rightWave) w.visible = true;
    for (const p of standPhones) p.visible = false;
    live.model.updateWorldMatrix(true, false);
    inv.copy(live.model.matrixWorld).invert();
    const sm = inv.clone().multiply(standMatrix(s));
    sm.decompose(rest.position, rest.quaternion, rest.scale);
    let shown = 1;
    const id = st.phase === "idle" ? null : st.move;
    if (id === "listen_audio" || id === "search_audio") {
      if (st.phase === "exit" && st.cut) {
        const was = st.stopped ? wornAt(st.stopped.phase, st.stopped.t) : 0;
        shown = 1 - was * (1 - smooth(st.k / HELD_FADE));
      } else shown = 1 - wornAt(st.phase, st.t);
    }
    rest.visible = shown > 0.001;
    for (const m of restMats) {
      m.transparent = shown < 0.999;
      m.opacity = shown;
      m.depthWrite = shown >= 0.999;
    }
    if (id === "listen_audio" && st.phase === "loop") {
      const pulse = 0.5 + 0.5 * Math.sin((st.t / DESK_MOVES.listen.beat) * Math.PI * 2);
      rightWave.forEach((w, i) => (w.scale.y = 0.7 + 0.6 * pulse * (0.5 + 0.5 * Math.sin(i * 1.3 + st.t * 4))));
    } else rightWave.forEach((w) => (w.scale.y = 1));
    if (id === "describe_video" && st.phase === "loop") {
      const p = videoPress(st.t);
      big.visible = true;
      flashBar.visible = true;
      for (const m of leftContent) m.visible = false;
      const c = tones[(p.i + st.cycle * DESK_MOVES.video.presses) % tones.length];
      (bigBg.material as THREE.MeshStandardMaterial).emissive.set(c);
      (bigBg.material as THREE.MeshStandardMaterial).color.set(c);
      const c2 = tones[(p.i + 3 + st.cycle) % tones.length];
      (bigFg.material as THREE.MeshStandardMaterial).emissive.set(c2);
      (bigFg.material as THREE.MeshStandardMaterial).color.set(c2);
      bigSun.position.x = 0.15 - 0.1 * p.i;
      (bigBg.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.9 + 1.2 * p.press;
      flashMat.color.set(c);
      flashMat.emissive.set(c);
      flashMat.emissiveIntensity = 0.8 + 2.4 * p.press;
      cap.position.y = 0.022 - B.press * p.press;
      capMat.emissiveIntensity = 1.1 + 2.4 * p.press;
    }
    if (id === "describe_audio" && st.phase === "loop") {
      strips.visible = true;
      const out = audioOut(st.t);
      const touch = audioTouch(st.t);
      for (const w of rightWave) w.visible = out < 0.05;
      stripMeshes.forEach((g, i) => {
        const p = stripPoint(s, i, out);
        const local = new THREE.Vector3(...p).applyMatrix4(inv);
        g.position.copy(local);
        g.rotation.y = Math.PI;
        g.visible = out > 0.02;
        const lit = i === touch.i ? touch.touch : 0;
        g.scale.set(1 + 0.08 * lit, (0.5 + 0.5 * out) * (1 + 0.6 * lit), 1);
        g.children.forEach((b) => (((b as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = 1.0 + 2.6 * lit));
      });
    }
    if ((id === "search_video" || id === "search_audio") && st.phase === "loop") {
      const a = id === "search_video" ? jogAngle(st.t) : scrubAngle(st.t);
      if (jog) jog.rotation.y = a;
      if (id === "search_video") {
        const run = DESK_MOVES.jog.run;
        film.visible = true;
        for (const m of leftContent) m.visible = false;
        const shift = (a / (Math.PI * 2 * DESK_MOVES.jog.turns)) * 1.08;
        frames.forEach((g, i) => {
          const x = ((((i * 0.18 - shift) % 1.08) + 1.08) % 1.08) - 0.54;
          g.position.x = x;
          g.visible = Math.abs(x) < 0.2;
        });
        border.visible = st.t > run;
        border.position.x = 0;
        if (st.t > run) {
          const off = frames.reduce((best, g) => (Math.abs(g.position.x) < Math.abs(best) ? g.position.x : best), 1);
          frames.forEach((g) => {
            g.position.x -= off;
            g.visible = Math.abs(g.position.x) < 0.2;
          });
        }
      } else {
        const frozen = st.t > DESK_MOVES.scrub.stop;
        rightWave.forEach((w, i) => (w.scale.y = frozen ? 1.25 : 0.6 + 0.6 * Math.abs(Math.sin(i * 0.7 + st.t * 9))));
      }
    }
  };
}

export const READER_KIT: Kit = { kind: "microfilm", face: DESK_MOVES.face, moves: [doc_outline, doc_search, doc_read], fx: readerFx };
export const EDIT_KIT: Kit = { kind: "editing_desk", face: DESK_MOVES.face, moves: [listen_audio, describe_video, describe_audio, search_video, search_audio], fx: editFx };
