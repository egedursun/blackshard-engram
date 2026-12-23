import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { DESK_HEIGHT } from "../../../items/furniture";
import { EDIT, READER } from "../../../items/library";
import { fxMat } from "../../../fx/glow";
import type { Frame } from "../../frame";
import { hunch } from "../../stance";
import { fk } from "../../ik";
import { toWorld } from "../../frame";
import { REVIEW_PROPS } from "../../../fx/props/review";
import { body, bump, clamp01, held, lerp3, ramp, spotOf, vec } from "../kit";
import { spot } from "../../spots";
import type { Ctx, FxState, Kit, Live, Spot } from "../types";
import { DESK_SIT } from "../seat";
import { active, deskRest, deskChair, deskMove, headPoint, named, pivot, type DeskOpts, type Edge } from "./common";

const TOP = DESK_HEIGHT;

export const DESK_MOVES = {
  reader: { workGap: 0.34, extraIn: 0, extraOut: 0 } as DeskOpts,
  edit: { workGap: 0.28, extraIn: 0, extraOut: 0 } as DeskOpts,
  phones: { workGap: 0.28, extraIn: 1.3, extraOut: 1.1 } as DeskOpts,
  outline: { loop: 3.0, lens: 0.05, hunch: 0.7 },
  search: { loop: 2.8, turns: 3, run: 1.9, hunch: 0.65 },
  read: { loop: 3.5, lines: 3, span: 0.96, hunch: 0.9, x0: -0.16, x1: 0.14 },
  listen: { loop: 3.2, beat: 0.8, nod: 0.12 },
  video: { loop: 3.5, presses: 3, hunch: 0.55, lean: 0.95 },
  audio: { loop: 2.4, strips: 4, stripW: 0.42, stripH: 0.05, gap: 0.07, y0: 1.04, z: 0.1, out: 0.32 },
  jog: { loop: 3.1, turns: 4, run: 1.9, hunch: 0.6 },
  scrub: { loop: 3.1, stop: 1.95, hunch: 0.45 },
  lap: { side: 0.13, up: 0.71, ahead: 0.34 },
  phonesScale: 0.45,
  grab: 0.42,
  earScale: 1,
  ear: { side: 0.165, up: 0.13, roll: -0.6, out: 0.07, below: 0.03, ahead: 0.0 },
  cupOut: 0.22,
  cupDown: 0.06,
  cupAhead: 0.09,
  spinIn: 0.12,
  bandUp: 0.08,
};

let current: Spot | null = null;

function lap(f: Frame, side: 1 | -1): Vec3 {
  if (current) return deskRest(current, f, side);
  const L = DESK_MOVES.lap;
  return body(f, [side * L.side, L.up, L.ahead]);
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

function outlineWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const O = DESK_MOVES.outline;
  f.body = hunch(f.body, O.hunch);
  const pull = ramp(t, 0.5, 1.1) - ramp(t, 2.3, 2.9);
  const lens = s.model(0.064, TOP + READER.lensY - 0.06, readerZ(READER.lensZ) + O.lens * pull);
  f.hands.R = { p: lens, w: 1, elbow: [-0.9, -0.8, -0.1], wrist: [0, 0, 0.6], twist: 0.3 };
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  f.look = { p: screenPoint(s, 0, 0), w: 0.9 };
  return f;
}

function searchWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const S = DESK_MOVES.search;
  f.body = hunch(f.body, S.hunch);
  const k = crankKnob(crankAngle(t));
  f.hands.R = { p: s.model(k[0], k[1], k[2]), w: 1, elbow: [-1, -0.6, -0.1], wrist: [0.4, 0, 0] };
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  const stopped = ramp(t, S.run, S.run + 0.2);
  f.look = { p: screenPoint(s, 0, -0.05), w: 0.9 };
  f.body.joints.head = [f.body.joints.head[0] - 0.08 * stopped, f.body.joints.head[1], f.body.joints.head[2]];
  return f;
}

function readLine(t: number): { line: number; u: number; advance: number } {
  const R = DESK_MOVES.read;
  const i = Math.min(R.lines - 1, Math.floor(t / R.span));
  const u = clamp01((t - i * R.span) / (R.span * 0.82));
  const advance = clamp01((t - R.lines * R.span) / (R.loop - R.lines * R.span));
  return { line: i, u, advance };
}

function readWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const R = DESK_MOVES.read;
  f.body = hunch(f.body, R.hunch);
  const { line, u, advance } = readLine(t);
  const ly = -0.04 - line * 0.04;
  const back = t >= line * R.span + R.span * 0.82 ? clamp01((t - line * R.span - R.span * 0.82) / (R.span * 0.18)) : 0;
  const x = advance > 0 ? R.x0 : R.x0 + (R.x1 - R.x0) * (u - back * u);
  const lastY = -0.04 - R.lines * 0.04;
  const nextY = advance > 0 ? lastY + (-0.04 - lastY) * advance : back > 0 ? ly - 0.04 * back : ly;
  const lift = Math.sin(Math.PI * back) * 0.025 + Math.sin(Math.PI * advance) * 0.03;
  f.hands.R = { p: screenPoint(s, x, nextY, 0.03 + lift), w: 1, elbow: [-0.9, -0.9, -0.1], wrist: [-0.3, 0, 0.2] };
  const reelA = t * 2.4;
  const reel = s.model(-READER.reelX + Math.cos(reelA) * 0.035, TOP + 0.23, readerZ(READER.gateZ) + Math.sin(reelA) * 0.035);
  f.hands.L = { p: reel, w: 1, elbow: [1, -0.4, -0.1], wrist: [0.7, 0, 0] };
  f.look = { p: screenPoint(s, x, nextY), w: 0.9 };
  return f;
}

function cupPoint(f: Frame, side: 1 | -1, scale = 1): Vec3 {
  const h = headPoint(f, [0, 0.13, 0.008]);
  const c = Math.cos(f.heading);
  const sn = Math.sin(f.heading);
  const x = side * (DESK_MOVES.cupOut * scale);
  const fw = DESK_MOVES.cupAhead * scale;
  return [h.p[0] + x * c + fw * sn, h.p[1] - DESK_MOVES.cupDown, h.p[2] - x * sn + fw * c];
}

function onHead(f: Frame): { at: Vec3; rot: Vec3 } {
  const h = headPoint(f, [0, 0.13, 0.008]);
  return { at: h.p, rot: h.rot };
}

function phonesStand(s: Spot): Vec3 {
  return s.model(EDIT.phonesX, TOP + 0.27 + DESK_MOVES.bandUp, EDIT.phonesZ);
}

function listenWork(f: Frame, t: number): Frame {
  const L = DESK_MOVES.listen;
  const settle = bump(t, 0.15, 2.9, 2.0);
  const beat = Math.sin((t / L.beat) * Math.PI * 2);
  f.body.joints.head = [f.body.joints.head[0] + 0.08 + L.nod * Math.max(0, beat), f.body.joints.head[1], f.body.joints.head[2] + 0.04 * Math.sin((t / (L.beat * 2)) * Math.PI * 2)];
  f.body.joints.chest = [f.body.joints.chest[0], f.body.joints.chest[1] + 0.05 * Math.sin((t / (L.beat * 4)) * Math.PI * 2), f.body.joints.chest[2]];
  const hp = onHead(f);
  f.hands.L = { p: lerp3(lap(f, 1), cupPoint(f, 1), settle), w: 1, elbow: [0.9, -0.5, -0.2], wrist: [0, 0, -0.8 * settle] };
  f.hands.R = { p: lap(f, -1), w: 1, elbow: [-0.6, -1, -0.4], wrist: [0.25, 0, 0.15] };
  f.held = [held("headphones", null, 1, { at: hp.at, rot: hp.rot })];
  return f;
}

function earHold(f: Frame): { hand: Vec3; at: Vec3; rot: Vec3 } {
  const E = DESK_MOVES.ear;
  const sk = fk(f.body);
  const head = new THREE.Matrix4().extractRotation(sk.head);
  const q = new THREE.Quaternion().setFromRotationMatrix(head).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, E.roll)));
  const ear = new THREE.Vector3(E.side, E.up, 0.01).applyMatrix4(sk.head);
  const cup = new THREE.Vector3(REVIEW_PROPS.cupX * DESK_MOVES.earScale, 0, 0).applyQuaternion(q);
  const at = ear.clone().sub(cup);
  const hand = ear.clone().add(new THREE.Vector3(E.out, -E.below, E.ahead).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(head)));
  const e = new THREE.Euler().setFromQuaternion(q, "YXZ");
  return { hand: toWorld(f, [hand.x, hand.y, hand.z]), at: toWorld(f, [at.x, at.y, at.z]), rot: [e.x, e.y, e.z] };
}

function phonesIn(lead: "L" | "both"): Edge {
  return (ctx, f, k) => {
    const s = spotOf(ctx);
    const P = DESK_MOVES;
    const stand = phonesStand(s);
    const both = lead === "both";
    const hp = onHead(f);
    const final = both ? cupPoint(f, 1) : earHold(f).hand;
    const above = lerp3(stand, hp.at, 0.5);
    const L = vec(k, [
      [0, lap(f, 1)],
      [0.32, stand],
      [0.42, stand],
      [0.7, [above[0], above[1] + 0.04, above[2]]],
      [0.84, final],
      [1, both ? lap(f, 1) : final],
    ]);
    f.hands.L = { p: L, w: 1, elbow: [0.9, -0.6, -0.2], wrist: [0, 0, both ? -0.6 * bump(k, 0.6, 1, 0.1) : -0.9 * ramp(k, 0.6, 0.84)] };
    if (both) {
      const Rp = vec(k, [
        [0, lap(f, -1)],
        [0.55, lap(f, -1)],
        [0.84, cupPoint(f, -1)],
        [1, lap(f, -1)],
      ]);
      f.hands.R = { p: Rp, w: 1, elbow: [-0.9, -0.5, -0.2], wrist: [0, 0, 0.8 * bump(k, 0.6, 1, 0.1)] };
    }
    const sc = P.phonesScale + (1 - P.phonesScale) * ramp(k, 0.55, 0.84);
    const band: Vec3 = [L[0], L[1] - P.bandUp - 0.18 * sc, L[2]];
    if (k < P.grab) f.held = [];
    else if (both) f.held = [k < 0.84 ? held("headphones", null, 1, { at: band, rot: [0, 0, 0], scale: sc }) : held("headphones", null, 1, { at: hp.at, rot: hp.rot })];
    else {
      const q = ramp(k, 0.7, 0.84);
      const h = earHold(f);
      f.held = [held("headphones", null, 1, { at: lerp3(band, h.at, q), rot: [h.rot[0] * q, h.rot[1] * q, h.rot[2] * q], scale: sc * (1 - q) + P.earScale * q })];
    }
    f.look = { p: stand, w: 0.7 * (1 - ramp(k, 0.5, 0.8)) };
    return f;
  };
}

function phonesOut(lead: "L" | "both"): Edge {
  const into = phonesIn(lead);
  return (ctx, f, k) => into(ctx, f, 1 - k);
}

function keyPoint(s: Spot, k: number, down: number): Vec3 {
  return s.model(EDIT.deckX + EDIT.keyX + k * EDIT.keyStep, TOP + EDIT.keyY + 0.035 - down, EDIT.deckZ + EDIT.keyZ);
}

function videoPress(t: number): { i: number; press: number; lean: number } {
  const V = DESK_MOVES.video;
  const span = V.loop / V.presses;
  const i = Math.floor(t / span) % V.presses;
  const u = (t - i * span) / span;
  return { i, press: bump(u, 0.05, 0.22), lean: bump(u, 0.25, 0.92, 0.25) };
}

function videoWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const V = DESK_MOVES.video;
  const p = videoPress(t);
  f.body = hunch(f.body, V.hunch + 0.45 * p.lean);
  f.body.joints.chest = [f.body.joints.chest[0], f.body.joints.chest[1] + 0.18 * p.lean, f.body.joints.chest[2]];
  f.hands.R = { p: keyPoint(s, p.i % 2, 0.022 * p.press), w: 1, elbow: [-0.8, -0.9, -0.2], wrist: [0.35, 0, 0] };
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  const screen = s.model(-EDIT.monitorX, TOP + EDIT.monitorY, EDIT.monitorZ + 0.02);
  f.look = { p: lerp3(keyPoint(s, 1, 0), screen, 0.25 + 0.75 * Math.max(p.lean, 1 - p.press)), w: 0.9 };
  return f;
}

function stripPoint(s: Spot, i: number, out: number, dx = 0): Vec3 {
  const A = DESK_MOVES.audio;
  return s.model(EDIT.monitorX + dx, A.y0 + (A.strips - 1 - i) * A.gap + 0.0 * out, EDIT.monitorZ + 0.03 + (A.z - EDIT.monitorZ - 0.03) * out);
}

function audioOut(t: number): number {
  const A = DESK_MOVES.audio;
  return ramp(t, 0, 0.35) - ramp(t, A.loop - 0.4, A.loop);
}

function audioTouch(t: number): { i: number; touch: number } {
  const span = 0.38;
  const i = Math.min(DESK_MOVES.audio.strips - 1, Math.max(0, Math.floor((t - 0.4) / span)));
  const u = (t - 0.4 - i * span) / span;
  return { i, touch: t < 0.4 || t > 0.4 + span * DESK_MOVES.audio.strips ? 0 : bump(u, 0.1, 0.8, 0.2) };
}

function audioWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const out = audioOut(t);
  f.body = hunch(f.body, 0.6);
  const { i, touch } = audioTouch(t);
  const pt = stripPoint(s, i, out, -0.06 + i * 0.04);
  const ready = lerp3(lap(f, -1), [pt[0], pt[1], pt[2]], Math.min(1, out * 1.2));
  const tip = lerp3(ready, [pt[0], pt[1], pt[2]], 1);
  const rel = lerp3(tip, s.model(EDIT.monitorX - 0.05, DESK_MOVES.audio.y0 + 0.06, DESK_MOVES.audio.z + 0.09), (1 - touch) * 0.6 * out);
  f.hands.R = { p: out < 0.98 ? ready : rel, w: 1, elbow: [-0.9, -0.8, -0.1], wrist: [-0.2, 0, 0.3] };
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  f.look = { p: stripPoint(s, i, out), w: 0.9 };
  return f;
}

function jogCenter(s: Spot, angle = 0, r = 0): Vec3 {
  const x = EDIT.deckX + EDIT.jogX + Math.cos(angle) * r;
  const z = EDIT.deckZ + EDIT.jogZ - Math.sin(angle) * r;
  return s.model(x, TOP + EDIT.jogY + 0.045, z);
}

function jogAngle(t: number, run: number, turns: number): number {
  return spin(t, run, turns);
}

function jogWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const J = DESK_MOVES.jog;
  f.body = hunch(f.body, J.hunch);
  const a = jogAngle(t, J.run, J.turns);
  const tap = bump(t, J.run, J.run + 0.25);
  const lean = ramp(t, J.run + 0.2, J.run + 0.5) - ramp(t, J.loop - 0.35, J.loop);
  f.body = hunch(f.body, 0.4 * lean);
  f.hands.R = { p: jogCenter(s, a, 0.045), w: 1, elbow: [-0.8, -0.9, -0.2], wrist: [0.5 - 0.2 * tap, 0, 0] };
  f.hands.L = { p: lap(f, 1), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.25, 0, -0.15] };
  f.look = { p: lerp3(jogCenter(s), s.model(-EDIT.monitorX, TOP + EDIT.monitorY, EDIT.monitorZ), 0.35 + 0.65 * lean), w: 0.9 };
  return f;
}

function scrubWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const S = DESK_MOVES.scrub;
  f.body = hunch(f.body, S.hunch);
  f.body.joints.head = [f.body.joints.head[0] + 0.05, f.body.joints.head[1] - 0.12, f.body.joints.head[2] + 0.12];
  const hold = earHold(f);
  f.hands.L = { p: hold.hand, w: 1, elbow: [1, -0.6, -0.1], wrist: [0, 0, -0.9] };
  const scrubbing = t < S.stop ? Math.sin(t * 7) * 0.5 : 0;
  const raise = bump(t, S.stop, S.loop - 0.15, 0.4);
  const jog = jogCenter(s, scrubbing, 0.045);
  const up = body(f, [-0.16, 1.18, 0.34]);
  f.hands.R = { p: lerp3(jog, up, raise), w: 1, elbow: [-0.9, -0.8, -0.2], wrist: [-0.9 * raise + 0.5 * (1 - raise), 0, 0.2 * raise] };
  f.held = [held("headphones", null, 1, { at: hold.at, rot: hold.rot, scale: DESK_MOVES.earScale })];
  f.look = { p: s.model(EDIT.monitorX, TOP + EDIT.monitorY, EDIT.monitorZ), w: 0.8 * (0.4 + 0.6 * raise) };
  return f;
}

function wrapEdge(e: Edge): Edge {
  return (ctx, f, k) => using(spotOf(ctx), () => e(ctx, f, k));
}

const reader = DESK_MOVES.reader;
const edit = DESK_MOVES.edit;
const phones = DESK_MOVES.phones;

const doc_outline = deskMove("doc_outline", "microfilm", DESK_MOVES.outline.loop, reader, (ctx, f, t) => using(spotOf(ctx), () => outlineWork(ctx, f, t)), {}, { allow: [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }, { body: /^hand\.R$/, part: /^reader\.lens$/ }] });
const doc_search = deskMove("doc_search", "microfilm", DESK_MOVES.search.loop, reader, (ctx, f, t) => using(spotOf(ctx), () => searchWork(ctx, f, t)), {}, { allow: [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }, { body: /^hand\.R$/, part: /^crank\.knob$/ }] });
const doc_read = deskMove("doc_read", "microfilm", DESK_MOVES.read.loop, reader, (ctx, f, t) => using(spotOf(ctx), () => readWork(ctx, f, t)), {}, { allow: [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }, { body: /^hand\.L$/, part: /^reader\.(hub|reel|film)$/ }] });
const PHONES_ALLOW = [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }, { body: /^hand\.L$/, part: /^headphones\.(cup|band|pole)$/ }];
const listen_audio = deskMove("listen_audio", "editing_desk", DESK_MOVES.listen.loop, phones, (ctx, f, t) => using(spotOf(ctx), () => listenWork(f, t)), { in: wrapEdge(phonesIn("both")), out: wrapEdge(phonesOut("both")) }, { held: "headphones", allow: PHONES_ALLOW });
const describe_video = deskMove("describe_video", "editing_desk", DESK_MOVES.video.loop, edit, (ctx, f, t) => using(spotOf(ctx), () => videoWork(ctx, f, t)), {}, { allow: [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }, { body: /^hand\.R$/, part: /^(console\.(body|jog|face)|glow\.keys)$/ }] });
const describe_audio = deskMove("describe_audio", "editing_desk", DESK_MOVES.audio.loop, edit, (ctx, f, t) => using(spotOf(ctx), () => audioWork(ctx, f, t)));
const search_video = deskMove("search_video", "editing_desk", DESK_MOVES.jog.loop, edit, (ctx, f, t) => using(spotOf(ctx), () => jogWork(ctx, f, t)), {}, { allow: [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }, { body: /^hand\.R$/, part: /^console\.(jog|dimple)$/ }] });
const search_audio = deskMove("search_audio", "editing_desk", DESK_MOVES.scrub.loop, phones, (ctx, f, t) => using(spotOf(ctx), () => scrubWork(ctx, f, t)), { in: wrapEdge(phonesIn("L")), out: wrapEdge(phonesOut("L")) }, { held: "headphones", allow: [...PHONES_ALLOW, { body: /^hand\.R$/, part: /^console\.(jog|dimple)$/ }] });

function readerFx(live: Live) {
  const s = spot(live.id);
  const crank = live.part("reader.crank");
  const lens = live.part("reader.lens");
  const lensZ = lens ? lens.position.z : 0;
  const reels = named(live.model, "reader.hub").concat(named(live.model, "reader.film"));
  const head = live.part("reader.head");
  const lines = head ? named(head, "glow.lines") : [];
  const overlay = new THREE.Group();
  overlay.name = "fx.reader";
  if (head) head.add(overlay);
  const header = Array.from({ length: 4 }, (_, k) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 0.002), fxMat("#fbbf24", 1.6));
    m.position.set(-0.12, 0.13 - k * 0.075, 0.127);
    m.name = "fx.header";
    overlay.add(m);
    return m;
  });
  const rows = Array.from({ length: 9 }, (_, k) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.008, 0.002), new THREE.MeshStandardMaterial({ color: "#bfefff", emissive: "#59d6e8", emissiveIntensity: 0.6, roughness: 0.5, transparent: true }));
    m.position.set(0, 0.14 - k * 0.04, 0.126);
    m.name = "fx.row";
    overlay.add(m);
    return m;
  });
  const mark = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.002), fxMat("#59d6e8", 1.2, 0.55));
  mark.name = "fx.found";
  overlay.add(mark);
  return (st: FxState) => {
    deskChair(live, st, s, reader);
    overlay.visible = false;
    for (const l of lines) l.visible = true;
    if (crank) crank.rotation.y = 0;
    if (lens) lens.position.z = lensZ;
    for (const r of reels) r.rotation.y = 0;
    for (const h of header) h.visible = false;
    mark.visible = false;
    if (active(st, "doc_outline") && st.phase === "loop") {
      const O = DESK_MOVES.outline;
      const pull = ramp(st.t, 0.5, 1.1) - ramp(st.t, 2.3, 2.9);
      if (lens) lens.position.z = lensZ + O.lens * pull;
      overlay.visible = true;
      for (const l of lines) l.visible = false;
      rows.forEach((r, k) => {
        r.visible = true;
        const fit = 1 - 0.45 * pull;
        r.position.y = (0.14 - k * 0.04) * fit + 0.01;
        r.scale.set(fit * (0.6 + 0.4 * ((k * 7) % 5) / 5), 1, 1);
      });
      header.forEach((h, k) => {
        const on = ramp(st.t, 1.15 + k * 0.25, 1.35 + k * 0.25) * (1 - ramp(st.t, 2.3, 2.6));
        h.visible = on > 0.01;
        h.position.y = (0.14 - k * 2 * 0.04) * (1 - 0.45 * pull) + 0.01;
        (h.material as THREE.MeshStandardMaterial).emissiveIntensity = 2 * on;
      });
    }
    if (active(st, "doc_search") && st.phase === "loop") {
      const a = crankAngle(st.t);
      if (crank) crank.rotation.y = a;
      for (const r of reels) r.rotation.y = a * 1.6;
      overlay.visible = true;
      for (const l of lines) l.visible = false;
      const speed = st.t < DESK_MOVES.search.run ? 1 - 0.7 * ramp(st.t, DESK_MOVES.search.run * 0.6, DESK_MOVES.search.run) : 0;
      rows.forEach((r, k) => {
        r.visible = true;
        const y = (((0.14 - k * 0.04 + a * 0.02) % 0.36) + 0.36) % 0.36 - 0.18;
        r.position.y = y;
        r.scale.set(0.8, 1 + 3 * speed, 1);
        (r.material as THREE.MeshStandardMaterial).opacity = 1 - 0.6 * speed;
      });
      mark.visible = st.t > DESK_MOVES.search.run;
      mark.position.set(0, 0.0, 0.127);
      (mark.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.8 * bump(st.t, DESK_MOVES.search.run, DESK_MOVES.search.loop, 0.4);
    }
    if (active(st, "doc_read") && st.phase === "loop") {
      const { line, advance } = readLine(st.t);
      for (const r of reels) r.rotation.y = st.t * 2.4;
      overlay.visible = true;
      for (const l of lines) l.visible = false;
      rows.forEach((r, k) => {
        r.visible = k < 7;
        r.position.y = 0.12 - k * 0.04 + 0.04 * advance;
        r.scale.set(0.85, 1, 1);
        (r.material as THREE.MeshStandardMaterial).opacity = 1;
      });
      mark.visible = true;
      mark.position.set(0, -0.04 - line * 0.04 + 0.04 * advance, 0.127);
      (mark.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.0;
    }
  };
}

function editFx(live: Live) {
  const s = spot(live.id);
  const deck = live.part("editing.console");
  const jogParts = deck ? [...named(deck, "console.jog"), ...named(deck, "glow.jog"), ...named(deck, "console.dimple")] : [];
  const jog = deck ? pivot(deck, [EDIT.jogX, 0, EDIT.jogZ], jogParts, "fx.jog") : null;
  const stand = live.part("editing.headphones");
  const standPhones = stand ? [...named(stand, "headphones.band"), ...named(stand, "headphones.cup")] : [];
  const monitors = named(live.model, "screen.video");
  const left = monitors.map((m) => m.parent!).find((p) => p.position.x < 0) ?? null;
  const right = monitors.map((m) => m.parent!).find((p) => p.position.x > 0) ?? null;
  const leftContent = left ? [...named(left, "glow.sky"), ...named(left, "glow.ground"), ...named(left, "glow.sun")] : [];
  const rightWave = right ? named(right, "glow.wave") : [];
  const film = new THREE.Group();
  film.name = "fx.film";
  if (left) left.add(film);
  const tones = ["#c4b5fd", "#f472b6", "#34d399", "#8b6cff", "#fbbf24", "#59d6e8"];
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
  const bigSun = new THREE.Mesh(new THREE.CircleGeometry(0.035, 20), fxMat("#ffd9a8", 1.4));
  bigSun.position.set(0.15, 0.07, 0.002);
  for (const m of [bigBg, bigFg, bigSun]) m.name = "fx.frame";
  big.add(bigBg, bigFg, bigSun);
  big.position.z = 0.021;
  const strips = new THREE.Group();
  strips.name = "fx.strips";
  live.overlay.add(strips);
  const stripTones = ["#59d6e8", "#f472b6", "#8b6cff", "#34d399"];
  const A = DESK_MOVES.audio;
  const stripMeshes = stripTones.map((c) => {
    const g = new THREE.Group();
    for (let i = 0; i < 18; i++) {
      const h = 0.01 + 0.03 * Math.abs(Math.sin(i * 0.9 + c.length));
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.014, h, 0.004), fxMat(c, 1.3, 0.9));
      b.position.x = -A.stripW / 2 + 0.012 + i * (A.stripW / 18);
      b.name = "fx.strip";
      g.add(b);
    }
    strips.add(g);
    return g;
  });
  const keys = deck ? named(deck, "glow.keys") : [];
  return (st: FxState) => {
    deskChair(live, st, s, st.move === "listen_audio" || st.move === "search_audio" ? phones : edit);
    if (jog) jog.rotation.y = 0;
    film.visible = false;
    big.visible = false;
    strips.visible = false;
    for (const m of leftContent) m.visible = true;
    for (const w of rightWave) w.visible = true;
    for (const p of standPhones) p.visible = true;
    void keys;
    const id = st.phase === "idle" ? null : st.move;
    if (id === "listen_audio" || id === "search_audio") {
      const extra = phones;
      const enterBase = DESK_MOVES.phones.extraIn;
      let worn = st.phase === "loop";
      if (st.phase === "enter") worn = clamp01((st.t - DESK_SIT.enter) / enterBase) >= DESK_MOVES.grab;
      if (st.phase === "exit") worn = !st.cut && st.t < extra.extraOut && 1 - st.t / extra.extraOut >= DESK_MOVES.grab;
      for (const p of standPhones) p.visible = !worn;
      if (st.phase === "exit" && st.cut) for (const p of standPhones) p.visible = true;
    }
    if (id === "listen_audio" && st.phase === "loop") {
      const pulse = 0.5 + 0.5 * Math.sin((st.t / DESK_MOVES.listen.beat) * Math.PI * 2);
      rightWave.forEach((w, i) => (w.scale.y = 0.7 + 0.6 * pulse * (0.5 + 0.5 * Math.sin(i * 1.3 + st.t * 4))));
    } else rightWave.forEach((w) => (w.scale.y = 1));
    if (id === "describe_video" && st.phase === "loop") {
      const p = videoPress(st.t);
      big.visible = true;
      for (const m of leftContent) m.visible = false;
      const c = tones[(p.i + st.cycle * DESK_MOVES.video.presses) % tones.length];
      (bigBg.material as THREE.MeshStandardMaterial).emissive.set(c);
      (bigBg.material as THREE.MeshStandardMaterial).color.set(c);
      const c2 = tones[(p.i + 3 + st.cycle) % tones.length];
      (bigFg.material as THREE.MeshStandardMaterial).emissive.set(c2);
      (bigFg.material as THREE.MeshStandardMaterial).color.set(c2);
      bigSun.position.x = 0.15 - 0.1 * p.i;
      (bigBg.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.9 + 1.2 * p.press;
    }
    if (id === "describe_audio" && st.phase === "loop") {
      strips.visible = true;
      const out = audioOut(st.t);
      const touch = audioTouch(st.t);
      for (const w of rightWave) w.visible = out < 0.05;
      stripMeshes.forEach((g, i) => {
        const p = stripPoint(s, i, out);
        live.model.updateWorldMatrix(true, false);
        const local = new THREE.Vector3(...p).applyMatrix4(live.model.matrixWorld.clone().invert());
        g.position.copy(local);
        const lit = i === touch.i ? touch.touch : 0;
        g.scale.set(1 + 0.08 * lit, 1 + 0.5 * lit, 1);
        g.children.forEach((b) => ((((b as THREE.Mesh).material) as THREE.MeshStandardMaterial).emissiveIntensity = 1.0 + 2.0 * lit));
      });
    }
    if ((id === "search_video" || id === "search_audio") && st.phase === "loop") {
      const J = DESK_MOVES.jog;
      const a = id === "search_video" ? jogAngle(st.t, J.run, J.turns) : st.t < DESK_MOVES.scrub.stop ? Math.sin(st.t * 7) * 0.5 : 0;
      if (jog) jog.rotation.y = a;
      if (id === "search_video") {
        film.visible = true;
        for (const m of leftContent) m.visible = false;
        const shift = a * 0.06;
        frames.forEach((g, i) => {
          const x = ((((i * 0.18 - shift) % 1.08) + 1.08) % 1.08) - 0.54;
          g.position.x = x;
          g.visible = Math.abs(x) < 0.2;
        });
        border.visible = st.t > J.run;
        border.position.x = 0;
        const settle = st.t > J.run ? 1 : 0;
        if (settle) {
          const off = frames.reduce((best, g) => (Math.abs(g.position.x) < Math.abs(best) ? g.position.x : best), 1);
          frames.forEach((g) => (g.position.x -= off));
        }
      } else {
        const frozen = st.t > DESK_MOVES.scrub.stop;
        rightWave.forEach((w, i) => (w.scale.y = frozen ? 1.25 : 0.6 + 0.6 * Math.abs(Math.sin(i * 0.7 + st.t * 9))));
      }
    }
  };
}

export const READER_KIT: Kit = { kind: "microfilm", moves: [doc_outline, doc_search, doc_read], fx: readerFx };
export const EDIT_KIT: Kit = { kind: "editing_desk", moves: [listen_audio, describe_video, describe_audio, search_video, search_audio], fx: editFx };
