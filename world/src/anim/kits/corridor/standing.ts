import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { heldMatrix, palmWorld } from "../../../fx/held";
import { CAN } from "../../../fx/props/corridor";
import { CONSOLE_TOP, PAINTING, PLANET, PLANTER_HEIGHT, SHOWCASE_BASE, SHOWCASE_GLASS } from "../../../items/corridor";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { houseGrid } from "../../../nav";
import { isFree } from "../../planner";
import { cutSeconds } from "../../play";
import { toRoot, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { leanBody, nudge } from "../../stance";
import { body, bump, CAMERA_HEADING, clamp01, held, lerp3, num, ramp, spotOf, vec } from "../kit";
import { spot } from "../../spots";
import type { Ctx, FxState, Info, Live, MoveDef, Origin, Phase, Spot } from "../types";
import { camward, local, modelPoint, origin, plantStep, posed, sidestep, stand, towards, travel, turned } from "./common";
import * as Facet from "../../../items/facet";

const BACK_STEP = 0.36;

export const BEHIND_BACK = { side: 0.06, up: 0.98, back: -0.17, elbow: [1, -0.5, -0.9] as Vec3 };

export const GALLERY = { enter: 0.7, loop: 6.4, exit: 0.7, back: 0.28, tilt: 0.22, lookW: 0.9 };
export const SHOWCASE = { keep: (55 * Math.PI) / 180, enter: 0.7, loop: 6.6, exit: 0.8, bend: 0.55, peerY: 0.6, ahead: -0.05, close: 0.07, wipeLean: 0.55, wipeY: 1.13, wipeGap: 0.035, wipeSpan: 0.09, reach: 0.24, thigh: { side: 0.11, up: 0.86, ahead: 0.14 } };
export const WATER = { enter: 1.5, loop: 5.4, exit: 1.8, y: 1.3, right: 0.12, ahead: 0.5, edge: 0.34, face: 0.028, back: 0.006, tips: 0.055, lean: 0.2, droplets: 8, spray: 6, split: { depth: 0.5, width: 0.16 } };
export const PLANET_MOVE = { keep: (65 * Math.PI) / 180, enter: 0.9, loop: 6.4, exit: 0.9, reach: 0.83, swipeY: 0.18, swipeX: 0.1, gap: 0.025, ringGap: 0.006, lean: 0.45, idleSpin: 0.25, pushSpin: 3.6, coastSpin: 2.4, table: 0.005 };
export const CONSOLE_MOVE = { enter: 0.6, loop: 8.0, exit: 0.8, gap: 0.33, lampGap: 0.28, lean: 1.0, bloom: 0.06, lampSide: 0.2 };
export const PLANTER_MOVE = { enter: 0.9, loop: 12.0, exit: 1.0, gap: 0.34, end: 0.4, span: 0.9, pourY: 0.95, pourAhead: 0.4, tilt: 1.0, lean: 0.5, drops: 12, drift: 0.05, leafLean: 1.15, leafY: 0.92 };
export const SCULPTURE_MOVE = { enter: 0.6, loop: 12.0, exit: 1.0, radius: 1.0, quarter: Math.PI / 2, arcPoints: 24 };

function moveDef(id: string, item: string, spans: { enter: number; loop: number; exit: number }, frame: MoveDef["frame"], extra: Partial<MoveDef> = {}): MoveDef {
  return { id, group: "idle_time", item, held: null, enter: spans.enter, loop: spans.loop, exit: spans.exit, facing: "pose", frame, ...extra };
}

function exitSpan(exit: number, info: Info): number {
  return info.cut ? cutSeconds({ exit }) : exit;
}

function backSteps(a: Origin, home: Origin, k: number, t: number): Frame {
  const d = Math.hypot(home.x - a.x, home.y - a.y);
  const n = Math.max(1, Math.ceil(d / BACK_STEP));
  const q = clamp01(k) * n;
  const i = Math.min(n - 1, Math.floor(q));
  const at = (j: number) => origin(a.x + ((home.x - a.x) * j) / n, a.y + ((home.y - a.y) * j) / n, a.heading + (((((home.heading - a.heading) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * (j / n));
  return plantStep(posed(at(i), t), posed(at(i + 1), t), q - i);
}

export function goHome(home: Origin, from: Frame, k: number, t: number, seconds: number, via: Point[] = [], back = false): Frame {
  const a = origin(from.x, from.y, from.heading);
  const d = Math.hypot(home.x - a.x, home.y - a.y);
  if (via.length === 0 && d < 0.3) return plantStep(posed(a, t), posed(home, t), k);
  const f = back && via.length === 0 ? backSteps(a, home, k, t) : travel(a, home, k, t, via, seconds, d / seconds > 1.1);
  const e = smooth(clamp01(k / 0.6));
  for (const [side, sign] of [["L", 1], ["R", -1]] as const) {
    const h = from.hands[side];
    if (!h || h.w < 0.999 || f.hands[side]) continue;
    const q = lerp3(toRoot(from, h.p), [0.2 * sign, 0.86, 0.03], e);
    f.hands[side] = { p: body(f, q), w: 1, elbow: lerp3(h.elbow ?? [sign, -1, -0.3], [sign, -1, -0.3], e), wrist: h.wrist ? lerp3(h.wrist, [0, 0, 0], e) : undefined };
  }
  return f;
}

function framed(ctx: Ctx, phase: Phase, t: number, spans: { enter: number; exit: number }, loop: (s: Spot, t: number) => Frame, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return loop(s, t);
  const work = loop(s, 0);
  if (phase === "enter") return plantStep(posed(stand(s), t), work, spans.enter > 0 ? t / spans.enter : 1);
  return goHome(stand(s), info.from ?? work, spans.exit > 0 ? t / spans.exit : 1, t, exitSpan(spans.exit, info));
}

function hinge(p: Frame["body"], amount: number): Frame["body"] {
  const q = leanBody(p, amount);
  q.hips = [q.hips[0], q.hips[1] + 0.03 * amount, q.hips[2]];
  return q;
}

function behindBack(f: Frame, w = 1): Frame {
  const B = BEHIND_BACK;
  f.hands.L = { p: body(f, [B.side, B.up, B.back]), w, elbow: [B.elbow[0], B.elbow[1], B.elbow[2]], wrist: [0.3, 0, -0.4] };
  f.hands.R = { p: body(f, [-B.side, B.up, B.back]), w, elbow: [-B.elbow[0], B.elbow[1], B.elbow[2]], wrist: [0.3, 0, 0.4] };
  return f;
}

function modelXZ(s: Spot, p: Point): Point {
  const o = s.model(0, 0, 0);
  const ex = s.model(1, 0, 0);
  const ez = s.model(0, 0, 1);
  const dx = p.x - o[0];
  const dz = p.y - o[2];
  return { x: dx * (ex[0] - o[0]) + dz * (ex[2] - o[2]), y: dx * (ez[0] - o[0]) + dz * (ez[2] - o[2]) };
}

function onPlane(s: Spot, f: Frame, from: Vec3, lz: number): Vec3 {
  const o = s.model(0, 0, lz);
  const z1 = s.model(0, 0, lz + 1);
  const n = [z1[0] - o[0], z1[2] - o[2]];
  const fw = forwardOf(f.heading);
  const den = fw.x * n[0] + fw.y * n[1];
  const d = Math.abs(den) < 1e-6 ? 0 : ((o[0] - from[0]) * n[0] + (o[2] - from[2]) * n[1]) / den;
  return [from[0] + fw.x * d, from[1], from[2] + fw.y * d];
}

function galleryLoop(s: Spot, t: number): Frame {
  const G = GALLERY;
  const home = turned(stand(s));
  const fw = forwardOf(home.heading);
  const back = origin(home.x - fw.x * G.back, home.y - fw.y * G.back, home.heading);
  let f: Frame;
  if (t >= 2.1 && t < 2.9) f = plantStep(posed(home, t), posed(back, t), (t - 2.1) / 0.8);
  else if (t >= 2.9 && t < 4.5) f = posed(back, t);
  else if (t >= 4.5 && t < 5.3) f = plantStep(posed(back, t), posed(home, t), (t - 4.5) / 0.8);
  else f = posed(home, t);
  behindBack(f);
  const tilt = num(t, [
    [0, 0],
    [0.8, 0],
    [1.4, G.tilt],
    [2.1, G.tilt * 0.3],
    [3.2, -G.tilt * 0.8],
    [4.3, -G.tilt * 0.8],
    [5.3, 0],
    [G.loop, 0],
  ]);
  nudge(f.body, "head", 0, 0, tilt);
  nudge(f.body, "neck", 0, 0, tilt * 0.35);
  nudge(f.body, "chest", 0, 0, tilt * 0.15);
  const side = num(t, [
    [0, 0],
    [1.0, 0.22],
    [2.0, 0.22],
    [3.4, -0.18],
    [4.4, -0.18],
    [5.4, 0],
    [G.loop, 0],
  ]);
  f.look = { p: s.model(side, PAINTING.y + 0.05, 0.02), w: G.lookW * (1 - 0.65 * Math.min(1, Math.abs(tilt) / G.tilt)) };
  return f;
}

export const gallery = moveDef("gallery", "gallery", GALLERY, (ctx, phase, t, info) => framed(ctx, phase, t, GALLERY, galleryLoop, info), { facing: "item", face: 1 });

function onThighs(f: Frame, w: number): Frame {
  const K = SHOWCASE.thigh;
  f.hands.L = { p: body(f, [K.side, K.up, K.ahead]), w, elbow: [0.8, -0.6, -0.5], wrist: [0.5, 0, 0] };
  f.hands.R = { p: body(f, [-K.side, K.up, K.ahead]), w, elbow: [-0.8, -0.6, -0.5], wrist: [0.5, 0, 0] };
  return f;
}

export function showcaseWipe(t: number): number {
  return bump(t, 2.5, 4.7, 1.5);
}

export function camSide(heading: number): "L" | "R" {
  const r = rightOf(heading);
  const c = forwardOf(CAMERA_HEADING);
  return r.x * c.x + r.y * c.y >= 0 ? "R" : "L";
}


function showcaseHome(s: Spot): Origin {
  const o = s.model(0, 0, 0);
  const z = s.model(0, 0, 1);
  const h = turned(stand(s), SHOWCASE.keep);
  return origin(h.x + (o[0] - z[0]) * SHOWCASE.close, h.y + (o[2] - z[2]) * SHOWCASE.close, h.heading);
}

function showcaseLoop(s: Spot, t: number): Frame {
  const S = SHOWCASE;
  const home = showcaseHome(s);
  const f = posed(home, t);
  const peer = Math.max(bump(t, 0.4, 2.5, 1.2), 0.8 * bump(t, 4.6, 6.4, 1.0));
  const wipe = showcaseWipe(t);
  f.body = hinge(f.body, Math.max(S.bend * peer, S.wipeLean * wipe));
  if (peer > 0.01) onThighs(f, peer);
  if (wipe > 0) {
    const u = clamp01((t - 2.5) / 2.2);
    const sweep = Math.sin(u * Math.PI * 4) * S.wipeSpan * smooth(Math.min(1, wipe * 2));
    const side = camSide(home.heading);
    const k = side === "R" ? 1 : -1;
    const r = rightOf(home.heading);
    const fw = forwardOf(home.heading);
    const me = modelXZ(s, { x: home.x + r.x * S.reach * k * 0.3 + fw.x * S.ahead, y: home.y + r.y * S.reach * k * 0.3 + fw.y * S.ahead });
    const lim = s.place.w / 2 - 0.12;
    const p = s.model(Math.max(-lim, Math.min(lim, me.x + sweep)), S.wipeY + 0.025 * Math.cos(u * Math.PI * 8), s.place.d / 2 + S.wipeGap);
    f.hands[side] = { p, w: wipe, elbow: [-k, 0.15, 0.1], wrist: [0, 0, 1.1 * k], twist: 0.6 * k };
  }
  const me = modelXZ(s, home);
  const scan = me.x + 0.45 + Math.sin(t * 1.1) * 0.25;
  f.look = { p: s.model(Math.max(-s.place.w / 2 + 0.1, Math.min(s.place.w / 2 - 0.1, scan)), SHOWCASE_BASE + SHOWCASE_GLASS * S.peerY, 0), w: 0.85 };
  return f;
}

export const showcase = moveDef("showcase", "showcase", SHOWCASE, (ctx, phase, t, info) => framed(ctx, phase, t, SHOWCASE, showcaseLoop, info), { facing: "item", face: 1.7 });

function showcaseFx(live: Live) {
  const shine = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.2), fxMat("#ffffff", 0.6, 0.5));
  shine.name = "fx.shine";
  shine.position.set(0, SHOWCASE.wipeY, live.place.d / 2 + 0.002);
  live.overlay.add(shine);
  const v = new THREE.Vector3();
  const side = camSide(showcaseHome(spot(live.id)).heading);
  return (st: FxState) => {
    const on = st.move === "showcase" && st.phase === "loop" && st.actor;
    const k = on ? bump(st.t, 2.7, 5.6, 1.2) : 0;
    if (on && st.actor) {
      live.root.updateMatrixWorld(true);
      v.copy(palmWorld(st.actor, side));
      live.overlay.worldToLocal(v);
      if (st.t < 4.7) shine.position.x = v.x;
    }
    fade(shine, 0.55 * k);
  };
}

function waterHand(s: Spot, reach: number, t: number): Vec3 {
  const W = WATER;
  const home = waterHome(s);
  const r = rightOf(home.heading);
  const fw = forwardOf(home.heading);
  const sway = Math.sin(t * 2.2) * 0.025 * reach;
  const z = W.face + W.tips;
  const me = modelXZ(s, home);
  const ahead = modelXZ(s, { x: home.x + fw.x, y: home.y + fw.y });
  const side = modelXZ(s, { x: home.x + r.x, y: home.y + r.y });
  const dz = ahead.y - me.y;
  const k = Math.abs(dz) < 1e-6 ? 0 : Math.max(0, (z - me.y) / dz);
  const x = me.x + (ahead.x - me.x) * k * W.ahead + (side.x - me.x) * W.right;
  const lim = s.place.w / 2 - W.edge;
  return s.model(Math.max(-lim, Math.min(lim, x)) + sway, W.y + sway * 0.4, z);
}

export function waterReach(t: number): number {
  return bump(t, 0.25, 2.9, 1.5);
}

export function waterShake(t: number): number {
  return bump(t, 3.0, 4.7, 1.1);
}

function waterHome(s: Spot): Origin {
  return origin(s.pose.x, s.pose.y, s.poseLook);
}

function waterLoop(s: Spot, t: number): Frame {
  const W = WATER;
  const home = waterHome(s);
  const f = posed(home, t);
  const reach = waterReach(t);
  const shake = waterShake(t);
  f.body = hinge(f.body, W.lean * Math.min(1, reach * 2));
  const flick = Math.sin(t * 40) * shake;
  if (reach > 0) {
    f.hands.R = { p: waterHand(s, reach, t), w: reach, elbow: [-0.7, -1, -0.1], wrist: [-0.25, 0, 0.1], twist: 0.2 };
  } else if (shake > 0) {
    const p = local(f, 0.18, 1.18 + 0.025 * flick, 0.3);
    f.hands.R = { p, w: shake, elbow: [-0.7, -1, -0.2], wrist: [0.3 * flick, 0, 0.7 * flick], twist: 0.4, keyed: true };
  }
  f.look = { p: reach > 0.2 ? waterHand(s, 1, t) : shake > 0 ? local(f, 0.18, 1.2, 0.35) : s.model(0, W.y + 0.2, W.face), w: 0.7 };
  return f;
}

function waterFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return waterLoop(s, t);
  if (phase === "enter") return travel(stand(s), waterHome(s), t / WATER.enter, t, [], WATER.enter);
  return goHome(stand(s), info.from ?? waterLoop(s, 0), t / WATER.exit, t, exitSpan(WATER.exit, info), [], true);
}

export const waterWall = moveDef("water_wall", "water_wall", WATER, waterFrame, {
  face: 1,
  exitBlend: 0.6,
  allow: [{ body: /^(hand|forearm)\.R$/, part: /^(face\.water|fx\.streaks)$/ }],
});

function splitGeo(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, -1, -1, 0, 1, -1, 0], 3));
  g.setIndex([0, 1, 2]);
  g.computeVertexNormals();
  return g;
}

function waterFx(live: Live) {
  const W = WATER;
  const split = new THREE.Group();
  split.name = "fx.split";
  const gap = new THREE.Mesh(splitGeo(), fxMat("#0b3c52", 0.25, 0.85));
  gap.name = "fx.split";
  (gap.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  split.add(gap);
  const foamMat = fxMat("#e8fbff", 1.4, 0.95);
  const edges = [-1, 1].map((sx) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.016, 1, 0.006), foamMat);
    m.name = "fx.foam";
    m.userData.side = sx;
    split.add(m);
    return m;
  });
  live.overlay.add(split);
  const spray = Array.from({ length: W.spray }, (_, i) => {
    const m = new THREE.Mesh(Facet.ball(0.011), fxMat("#9fe6ff", 1.3, 0.95));
    m.name = "fx.spray";
    m.userData.i = i;
    live.overlay.add(m);
    return m;
  });
  const drops = Array.from({ length: W.droplets }, (_, i) => {
    const m = new THREE.Mesh(Facet.ball(0.012), fxMat("#9fe6ff", 1.3, 0.95));
    m.name = "fx.drop";
    m.userData.i = i;
    live.overlay.add(m);
    return m;
  });
  const v = new THREE.Vector3();
  const tip = new THREE.Vector3();
  return (st: FxState) => {
    const on = st.move === "water_wall" && st.phase === "loop" && !!st.actor;
    const reach = on ? waterReach(st.t) : 0;
    const shake = on ? waterShake(st.t) : 0;
    const open = on ? ramp(st.t, 0.9, 1.5) * (1 - ramp(st.t, 2.6, 3.0)) : 0;
    live.root.updateMatrixWorld(true);
    if (on && st.actor) {
      v.copy(palmWorld(st.actor, "R"));
      live.overlay.worldToLocal(v);
      if (reach > 0.5) tip.copy(v);
    }
    const d = W.split.depth * (0.35 + 0.65 * open);
    const w = W.split.width * open;
    split.position.set(tip.x, tip.y - 0.03, W.back);
    gap.scale.set(Math.max(0.001, w), d, 1);
    const len = Math.hypot(w, d);
    const ang = Math.atan2(w, d);
    for (const m of edges) {
      const sx = m.userData.side as number;
      m.scale.set(1, len, 1);
      m.position.set((sx * w) / 2, -d / 2, 0.003);
      m.rotation.set(0, 0, sx * ang);
    }
    fade(split, open);
    for (const m of spray) {
      const i = m.userData.i as number;
      const ph = (((st.t * 1.6 + i / W.spray) % 1) + 1) % 1;
      const sx = i % 2 === 0 ? 1 : -1;
      const out = 0.04 + 0.12 * ph;
      m.position.set(tip.x + sx * out, tip.y - 0.02 + 0.06 * Math.sin(ph * Math.PI) - 0.08 * ph * ph, W.back - 0.01 - 0.05 * ph);
      fade(m, open * (1 - ph));
    }
    for (const m of drops) {
      const i = m.userData.i as number;
      const ph = (((st.t * 1.8 + i / W.droplets) % 1) + 1) % 1;
      m.position.set(v.x + (i - W.droplets / 2) * 0.01, v.y - 0.04 - ph * ph * 0.6, v.z + 0.02 * Math.sin(i));
      fade(m, shake * (1 - ph));
    }
  };
}

function planetCenter(s: Spot): Point {
  return modelPoint(s, 0, 0);
}

function planetHome(s: Spot): Origin {
  const c = planetCenter(s);
  const st = stand(s);
  const h = camward(towards(st, c), PLANET_MOVE.keep);
  const f = forwardOf(h);
  return origin(c.x - f.x * PLANET_MOVE.reach, c.y - f.y * PLANET_MOVE.reach, h);
}

function planetPoint(s: Spot, home: Origin, lateral: number, up: number, radius: number): Vec3 {
  const c = planetCenter(s);
  const f = forwardOf(home.heading);
  const r = rightOf(home.heading);
  const inward = Math.sqrt(Math.max(0, radius * radius - lateral * lateral - up * up));
  return [c.x - f.x * inward + r.x * lateral, PLANET.y + up, c.y - f.y * inward + r.y * lateral];
}

function ringPoint(s: Spot, home: Origin, gap: number): Vec3 {
  const c = planetCenter(s);
  const f = forwardOf(home.heading);
  const o = s.model(0, 0, 0);
  const ex = s.model(1, 0, 0);
  const ux = -(f.x * (ex[0] - o[0]) + f.y * (ex[2] - o[2]));
  const R = PLANET.ring + gap;
  return [c.x - f.x * R, PLANET.y + R * ux * Math.sin(PLANET.tilt) + 0.01, c.y - f.y * R];
}

export function planetTouch(t: number): number {
  return bump(t, 3.3, 4.6, 0.45);
}

function planetLoop(s: Spot, t: number): Frame {
  const P = PLANET_MOVE;
  const home = planetHome(s);
  const f = posed(home, t);
  const swipe = ramp(t, 0.02, 0.3) * (1 - ramp(t, 2.05, 2.35));
  const sweep = ramp(t, 0.9, 1.45);
  const sx = P.swipeX * (1.6 - 1.8 * sweep);
  const touch = planetTouch(t);
  const side = local(f, 0.2, 0.95, 0.12);
  const above = planetPoint(s, home, P.swipeX * 1.6, 0.3, PLANET.ring + 0.08);
  const lift = planetPoint(s, home, sx, 0.3, PLANET.ring + 0.08);
  if (swipe > 0) {
    const on = planetPoint(s, home, sx, P.swipeY, PLANET.r + P.gap);
    const p = t < 0.55 ? lerp3(side, above, ramp(t, 0.05, 0.55)) : t < 0.88 ? lerp3(above, on, ramp(t, 0.55, 0.88)) : t < 1.5 ? on : t < 1.8 ? lerp3(on, lift, ramp(t, 1.5, 1.8)) : lerp3(lift, side, ramp(t, 1.8, 2.35));
    f.hands.R = { p, w: swipe, elbow: [-1, 0.1, -0.2], wrist: [0.4, 0, 0.3] };
  }
  else if (touch > 0) f.hands.R = { p: ringPoint(s, home, P.ringGap), w: touch, elbow: [-0.8, -1, -0.2], wrist: [0.3, 0, 0], twist: 0.3 };
  f.body = hinge(f.body, P.lean * Math.max(swipe, touch));
  const watch = Math.sin(t * 2.2) * 0.12 * ramp(t, 1.6, 2.4) * (1 - ramp(t, 3.0, 3.4));
  f.look = { p: s.model(watch, PLANET.y, 0), w: 0.8 };
  return f;
}

const spinTable = (() => {
  const P = PLANET_MOVE;
  const speed = (t: number) =>
    num(t, [
      [0, P.idleSpin],
      [0.95, P.idleSpin],
      [1.45, P.pushSpin],
      [3.6, P.coastSpin],
      [3.95, 0],
      [4.9, 0],
      [P.loop, P.idleSpin],
    ]);
  const n = Math.ceil(P.loop / P.table);
  const out = new Float64Array(n + 1);
  for (let i = 1; i <= n; i++) out[i] = out[i - 1] + speed((i - 0.5) * P.table) * P.table;
  return out;
})();

export function planetAngle(t: number, cycle: number): number {
  const P = PLANET_MOVE;
  const full = spinTable[spinTable.length - 1];
  const i = Math.min(spinTable.length - 1, Math.max(0, Math.floor(t / P.table)));
  return cycle * full + spinTable[i];
}

function planetFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") return travel(stand(s), planetHome(s), t / PLANET_MOVE.enter, t, [], PLANET_MOVE.enter);
  return framed(ctx, phase, t, PLANET_MOVE, planetLoop, info);
}

export const planet = moveDef("planet", "planet_model", PLANET_MOVE, planetFrame, {
  facing: "item",
  face: 1,
  allow: [{ body: /^(hand|forearm)\.R$/, part: /^planet\.(body|spot|band|ring|ringline)$/ }],
});

function planetFx(live: Live) {
  const axis = live.part("planet.axis");
  if (axis) axis.rotation.order = "ZYX";
  return (st: FxState) => {
    if (!axis) return;
    const angle = st.move === "planet" && st.phase === "loop" ? planetAngle(st.t, st.cycle) : st.move === "planet" && st.phase === "exit" ? planetAngle(0, st.cycle + 1) + PLANET_MOVE.idleSpin * st.t : st.time * PLANET_MOVE.idleSpin;
    axis.rotation.set(0, PLANET.turn * angle, PLANET.tilt);
  };
}

function consoleSpots(s: Spot) {
  const C = CONSOLE_MOVE;
  const w = s.place.w;
  const z = s.place.d / 2 + C.gap;
  const vx = -w / 2 + 0.32;
  const lx = w / 2 - 0.3;
  const vase = modelPoint(s, vx, z);
  const lamp = modelPoint(s, lx - C.lampSide, s.place.d / 2 + C.lampGap);
  const hv = towards(vase, modelPoint(s, vx, 0));
  return { vx, lx, vase: origin(vase.x, vase.y, hv), lamp: origin(lamp.x, lamp.y, hv) };
}

function consoleLoop(s: Spot, t: number): Frame {
  const C = CONSOLE_MOVE;
  const p = consoleSpots(s);
  const home = stand(s);
  let f: Frame;
  if (t < 1.2) f = travel(home, p.vase, t / 1.2, t, [], 1.2);
  else if (t < 3.0) f = posed(p.vase, t);
  else if (t < 4.5) f = travel(p.vase, p.lamp, (t - 3.0) / 1.5, t, [], 1.5);
  else if (t < 6.3) f = posed(p.lamp, t);
  else f = travel(p.lamp, home, (t - 6.3) / 1.4, t, [], 1.4);
  const fix = bump(t, 1.2, 3.0, 0.9);
  if (fix > 0) {
    const nudgeX = Math.sin((t - 1.2) * 7) * 0.015;
    f.body = hinge(f.body, 0.3 * fix);
    f.hands.R = { p: s.model(p.vx + C.bloom * 0.5 + nudgeX, CONSOLE_TOP + 0.46, 0.06), w: fix, elbow: [-0.8, -1, -0.2], wrist: [0.3, 0, 0.2] };
    f.look = { p: s.model(p.vx, CONSOLE_TOP + 0.4, 0), w: 0.8 };
  }
  const sw = bump(t, 4.5, 6.3, 1.2);
  if (sw > 0) {
    const press = Math.max(bump(t, 4.9, 5.25), bump(t, 5.6, 5.95));
    f.body = hinge(f.body, C.lean * sw);
    f.hands.R = { p: s.model(p.lx, CONSOLE_TOP + 0.085 - 0.012 * press, 0.1), w: sw, elbow: [-0.8, -1, -0.2], wrist: [0.5, 0, 0] };
    f.look = { p: s.model(p.lx, CONSOLE_TOP + 0.3, 0), w: 0.8 };
  }
  return f;
}

function consoleFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase !== "exit") return framed(ctx, phase, t, CONSOLE_MOVE, consoleLoop, info);
  const from = info.from ?? consoleLoop(s, 0);
  return goHome(stand(s), from, t / CONSOLE_MOVE.exit, t, exitSpan(CONSOLE_MOVE.exit, info));
}

export const consoleMove = moveDef("console", "console", CONSOLE_MOVE, consoleFrame, {
  facing: "free",
  allow: [{ body: /^hand\.R$/, part: /^(console\.(bloom|stem|leaves)|lamp\.base)$/ }],
});

export function lampOn(t: number): number {
  return 1 - Math.min(1, ramp(t, 5.0, 5.12) * (1 - ramp(t, 5.7, 5.82)));
}

function consoleFx(live: Live) {
  const bulb = live.part("glow.bulb") as THREE.Mesh | null;
  const shade = live.part("lamp.shade") as THREE.Mesh | null;
  const blooms = live.parts("console.bloom");
  const stems = live.parts("console.stem");
  const bloom = blooms[0];
  const stem = stems[0];
  const base = bloom ? bloom.position.clone() : null;
  const stemBase = stem ? { p: stem.position.clone(), r: stem.rotation.clone() } : null;
  const mats = [bulb, shade].map((m) => (m ? (m.material as THREE.MeshStandardMaterial) : null));
  const glow = mats.map((m) => (m ? m.emissiveIntensity : 0));
  return (st: FxState) => {
    const on = st.move === "console" && st.phase === "loop" ? lampOn(st.t) : 1;
    mats.forEach((m, i) => {
      if (m) m.emissiveIntensity = glow[i] * (0.05 + 0.95 * on);
    });
    const up = st.move === "console" && st.phase === "loop" ? ramp(st.t, 1.6, 2.6) * (1 - ramp(st.t, 4.0, 7.8)) : 0;
    const vx = -live.place.w / 2 + 0.32;
    if (bloom && base) bloom.position.set(vx + (base.x - vx) * (1 - 0.8 * up), base.y + 0.02 * up, base.z * (1 - 0.8 * up));
    if (stem && stemBase) {
      stem.position.copy(stemBase.p);
      stem.rotation.set(stemBase.r.x * (1 - 0.8 * up), stemBase.r.y, stemBase.r.z * (1 - 0.8 * up));
    }
  };
}

function planterSpots(s: Spot) {
  const P = PLANTER_MOVE;
  const w = s.place.w;
  const z = s.place.d / 2 + P.gap;
  const me = modelXZ(s, s.stand).x;
  const lim = w / 2 - P.end;
  const lo = Math.max(-lim, me - P.span);
  const hi = Math.min(lim, me + P.span);
  const h = s.look;
  const a = modelPoint(s, lo, z);
  const b = modelPoint(s, hi, z);
  const st = stand(s);
  const aFirst = Math.hypot(a.x - st.x, a.y - st.y) <= Math.hypot(b.x - st.x, b.y - st.y) + 1e-9;
  const left = aFirst ? a : b;
  const right = aFirst ? b : a;
  return { left: origin(left.x, left.y, h), right: origin(right.x, right.y, h), z };
}

function canHeld(f: Frame, tilt: number, opacity = 1): Frame {
  f.held = [held("watering_can", "R", opacity, { rot: [tilt, 0, 0] })];
  return f;
}

export function planterPour(t: number): number {
  return bump(t, 1.4, 7.8, 5.6);
}

export function planterLeaf(t: number): number {
  return bump(t, 9.2, 11.6, 1.0);
}

function planterLoop(s: Spot, t: number): Frame {
  const P = PLANTER_MOVE;
  const p = planterSpots(s);
  const home = stand(s);
  let f: Frame;
  if (t < 1.2) f = travel(home, p.left, t / 1.2, t, [], 1.2);
  else if (t < 1.6) f = posed(p.left, t);
  else if (t < 7.6) f = sidestep(p.left, p.right, (t - 1.6) / 6.0, t);
  else if (t < 8.0) f = posed(p.right, t);
  else if (t < 9.2) f = travel(p.right, home, (t - 8.0) / 1.2, t, [], 1.2);
  else f = posed(home, t);
  const pour = planterPour(t);
  f.body = hinge(f.body, P.lean * pour);
  const carry = local(f, 0.2, 0.86, 0.12);
  const over = local(f, 0.12, P.pourY, P.pourAhead);
  f.hands.R = { p: lerp3(carry, over, pour), w: 1, elbow: [-0.9, -1, -0.1], wrist: [0, 0, 0] };
  canHeld(f, P.tilt * pour);
  const leaf = planterLeaf(t);
  if (leaf > 0) {
    f.body = hinge(f.body, P.leafLean * leaf);
    const sway = Math.sin((t - 9.2) * 6) * 0.02;
    const at = local(f, -0.1 + sway, P.leafY, 0);
    f.hands.L = { p: onPlane(s, f, at, s.place.d / 2 + 0.02), w: leaf, elbow: [0.8, -1, -0.2], wrist: [0.4, 0, -0.2] };
  }
  f.look = { p: s.model(0, PLANTER_HEIGHT + 0.1, 0), w: 0.6 };
  if (leaf > 0.2) f.look = { p: f.hands.L!.p, w: 0.8 };
  if (t < 1.2 || (t > 8.0 && t < 9.2)) f.look = null;
  return f;
}

export const planter = moveDef(
  "planter",
  "planter",
  PLANTER_MOVE,
  (ctx, phase, t, info) => {
    const f = framed(ctx, phase, t, PLANTER_MOVE, planterLoop, info);
    if (phase === "enter") f.held = [held("watering_can", "R", smooth(t / PLANTER_MOVE.enter))];
    if (phase === "exit") f.held = [held("watering_can", "R", 1 - smooth(t / PLANTER_MOVE.exit))];
    return f;
  },
  { facing: "free", held: "watering_can", allow: [{ body: /^hand\.L$/, part: /^plant/ }] },
);

function planterFx(live: Live) {
  const drops = Array.from({ length: PLANTER_MOVE.drops }, (_, i) => {
    const m = new THREE.Mesh(Facet.ball(0.014), fxMat("#6fd0ff", 1.8, 0.95));
    m.scale.set(1, 2.6, 1);
    m.name = "fx.drop";
    m.userData.i = i;
    live.overlay.add(m);
    return m;
  });
  const spout = new THREE.Vector3();
  const neck = new THREE.Vector3();
  const flow = new THREE.Vector3();
  return (st: FxState) => {
    const can = st.actor?.held.find((h) => h.kind === "watering_can");
    const pour = st.move === "planter" && st.phase === "loop" ? bump(st.t, 1.7, 7.7, 5.2) : 0;
    live.root.updateMatrixWorld(true);
    if (st.actor && can) {
      const m = heldMatrix(st.actor, can);
      spout.set(...CAN.spout).applyMatrix4(m);
      neck.set(CAN.spout[0], CAN.spout[1], 0).applyMatrix4(m);
      live.overlay.worldToLocal(spout);
      live.overlay.worldToLocal(neck);
      flow.set(spout.x - neck.x, 0, spout.z - neck.z);
      if (flow.lengthSq() > 1e-9) flow.normalize();
    }
    for (const m of drops) {
      const i = m.userData.i as number;
      const ph = ((st.t * 2.2 + i / PLANTER_MOVE.drops) % 1 + 1) % 1;
      const fall = Math.max(0, spout.y - PLANTER_HEIGHT);
      const ahead = ph * PLANTER_MOVE.drift;
      m.position.set(spout.x + flow.x * ahead + 0.01 * Math.sin(i * 2.1), spout.y - ph * fall, spout.z + flow.z * ahead);
      fade(m, pour > 0.5 && can ? 1 - ph * 0.6 : 0);
    }
  };
}

function arcPoints(c: Point, from: number, to: number): Point[] {
  const r = SCULPTURE_MOVE.radius;
  const n = Math.max(2, Math.ceil((SCULPTURE_MOVE.arcPoints * Math.abs(to - from)) / Math.PI));
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    out.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
  }
  return out;
}

function at(c: Point, a: number): Origin {
  const r = SCULPTURE_MOVE.radius;
  const p = { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
  return origin(p.x, p.y, towards(p, c));
}

function sculptureFrames(s: Spot) {
  const c = modelPoint(s, 0, 0);
  const st = stand(s);
  const a0 = Math.atan2(st.y - c.y, st.x - c.x);
  const g = houseGrid();
  const reach = (d: number) => {
    let ok = 0;
    for (let i = 1; i <= 12; i++) {
      const a = a0 + (SCULPTURE_MOVE.quarter * d * i) / 12;
      if (!isFree(g, { x: c.x + Math.cos(a) * SCULPTURE_MOVE.radius, y: c.y + Math.sin(a) * SCULPTURE_MOVE.radius })) break;
      ok = i;
    }
    return (SCULPTURE_MOVE.quarter * ok) / 12;
  };
  const p = reach(1);
  const q = reach(-1);
  return { c, a0, a1: a0 + p, a2: a0 - q, home: at(c, a0) };
}

const SC = { out: [0.4, 1.9] as const, half: [2.2, 5.3] as const, back: [5.6, 7.2] as const, turn: [7.2, 7.65] as const, mimic: [7.65, 11.4] as const, turnBack: [11.4, 11.95] as const, clasp: [[1.8, 2.5], [5.2, 5.8]] as const };

function arcAt(s: Spot, t: number): number {
  const g = sculptureFrames(s);
  const e = (a: number, b: number, k: number) => a + (b - a) * smooth(clamp01(k));
  if (t < SC.out[1]) return e(g.a0, g.a1, (t - SC.out[0]) / (SC.out[1] - SC.out[0]));
  if (t < SC.half[1]) return e(g.a1, g.a2, (t - SC.half[0]) / (SC.half[1] - SC.half[0]));
  return e(g.a2, g.a0, (t - SC.back[0]) / (SC.back[1] - SC.back[0]));
}

function imitate(f: Frame, k: number): Frame {
  const up = vec(k, [
    [0, [0.2, 0.93, 0.05]],
    [0.5, [0.44, 1.5, 0.06]],
    [1, [0.24, 1.97, 0.02]],
  ]);
  f.hands.L = { p: body(f, up), w: k, elbow: vec(k, [[0, [1, -1, -0.3]], [0.5, [1, -0.2, -0.3]], [1, [1, 0.3, -0.1]]]), wrist: [0, 0, -0.2 * k] };
  f.hands.R = { p: body(f, [-0.2, 0.93, 0.05]), w: k, elbow: [-1, -1, -0.3] };
  nudge(f.body, "chest", 0, 0, -0.05 * k);
  nudge(f.body, "head", -0.04 * k, 0.08 * k, 0.05 * k);
  f.body.hips = [f.body.hips[0] - 0.025 * k, f.body.hips[1] - 0.006 * k, f.body.hips[2]];
  const fl = f.feet.L;
  if (fl) {
    fl.p = [fl.p[0] + 0.02 * k, fl.p[1], fl.p[2] + 0.1 * k];
    fl.yaw = 0.15 * k;
  }
  return f;
}

export function sculptureMimic(t: number): number {
  return bump(t, SC.mimic[0], SC.mimic[1], 0.7);
}

function sculptureLoop(s: Spot, t: number): Frame {
  const g = sculptureFrames(s);
  const seg = (a: number, b: number, k: number, secs: number) => {
    const pts = arcPoints(g.c, a, b);
    return travel(at(g.c, a), at(g.c, b), k, t, pts.slice(1, -1), secs);
  };
  let f: Frame;
  if (t < SC.out[0]) f = posed(g.home, t);
  else if (t < SC.out[1]) f = seg(g.a0, g.a1, (t - SC.out[0]) / (SC.out[1] - SC.out[0]), SC.out[1] - SC.out[0]);
  else if (t < SC.half[0]) f = posed(at(g.c, g.a1), t);
  else if (t < SC.half[1]) f = seg(g.a1, g.a2, (t - SC.half[0]) / (SC.half[1] - SC.half[0]), SC.half[1] - SC.half[0]);
  else if (t < SC.back[0]) f = posed(at(g.c, g.a2), t);
  else if (t < SC.back[1]) f = seg(g.a2, g.a0, (t - SC.back[0]) / (SC.back[1] - SC.back[0]), SC.back[1] - SC.back[0]);
  else {
    const turned = origin(g.home.x, g.home.y, statueYaw(s));
    if (t >= SC.turn[0] && t < SC.turn[1]) f = plantStep(posed(g.home, t), posed(turned, t), (t - SC.turn[0]) / (SC.turn[1] - SC.turn[0]));
    else if (t >= SC.turn[1] && t < SC.turnBack[0]) f = posed(turned, t);
    else if (t >= SC.turnBack[0] && t < SC.turnBack[1]) f = plantStep(posed(turned, t), posed(g.home, t), (t - SC.turnBack[0]) / (SC.turnBack[1] - SC.turnBack[0]));
    else f = posed(g.home, t);
  }
  const clasp = Math.max(bump(t, SC.clasp[0][0], SC.clasp[0][1], 0.3), bump(t, SC.clasp[1][0], SC.clasp[1][1], 0.3));
  if (clasp > 0) behindBack(f, clasp);
  const pose = sculptureMimic(t);
  if (pose > 0) imitate(f, pose);
  const side = ramp(t, SC.turn[0], SC.turn[1]) * (1 - ramp(t, SC.turnBack[0], SC.turnBack[1]));
  f.look = side > 0.5 ? { p: local(f, 0, 1.5, 2.5), w: 0.6 } : { p: s.model(0, pose > 0.3 ? 1.45 : 1.3, 0), w: 0.8 };
  return f;
}

function statueYaw(s: Spot): number {
  const o = s.model(0, 0, 0);
  const z = s.model(0, 0, 1);
  return Math.atan2(z[0] - o[0], z[2] - o[2]);
}

function sculptureExit(s: Spot, t: number, info: Info): Frame {
  const g = sculptureFrames(s);
  const span = SCULPTURE_MOVE.exit;
  const from = info.from ?? sculptureLoop(s, 0);
  const k = t / span;
  const secs = exitSpan(span, info);
  const st = info.stopped;
  const cur = st && st.phase === "loop" ? arcAt(s, st.t) : g.a0;
  if (Math.abs(cur - g.a0) < 0.25) return goHome(g.home, from, k, t, secs);
  const pts = arcPoints(g.c, cur, g.a0);
  return goHome(g.home, from, k, t, secs, pts.slice(1, -1));
}

export const sculpture = moveDef(
  "view_sculpture",
  "sculpture",
  SCULPTURE_MOVE,
  (ctx, phase, t, info) => {
    const s = spotOf(ctx);
    if (phase === "loop") return sculptureLoop(s, t);
    if (phase === "enter") return plantStep(posed(stand(s), t), sculptureLoop(s, 0), t / SCULPTURE_MOVE.enter);
    return sculptureExit(s, t, info);
  },
  { facing: "free" },
);

export function applyTints(live: Live): void {
  live.model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const tints = mesh.userData?.tints as string[] | undefined;
    if (!mesh.isMesh || !Array.isArray(tints) || !tints.length || Array.isArray(mesh.material)) return;
    const m = (mesh.material as THREE.MeshStandardMaterial).clone();
    m.color.set(tints[live.place.index % tints.length]);
    mesh.material = m;
  });
}

function galleryFx(live: Live) {
  applyTints(live);
  return () => {};
}

export const STANDING_FX: Record<string, (live: Live) => (st: FxState) => void> = {
  gallery: galleryFx,
  showcase: showcaseFx,
  water_wall: waterFx,
  planet_model: planetFx,
  console: consoleFx,
  planter: planterFx,
};
