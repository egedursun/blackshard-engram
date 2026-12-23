import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { heldMatrix, palmWorld } from "../../../fx/held";
import { CAN } from "../../../fx/props/corridor";
import { CONSOLE_TOP, PAINTING, PLANET, PLANTER_HEIGHT, SHOWCASE_BASE, SHOWCASE_GLASS } from "../../../items/corridor";
import { forwardOf } from "../../../layout";
import { houseGrid } from "../../../nav";
import { isFree } from "../../planner";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { leanBody, nudge } from "../../stance";
import { body, bump, held, num, ramp, spotOf, stepBetween, vec } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { ahead, local, modelPoint, origin, posed, sidestep, stand, towards, travel } from "./common";

export const BEHIND_BACK = { side: 0.06, up: 0.98, back: -0.17, elbow: [1, -0.5, -0.9] as Vec3 };

export const GALLERY = { enter: 0.7, loop: 6.4, exit: 0.7, back: 0.42, tilt: 0.17, lookW: 0.9 };
export const SHOWCASE = { enter: 0.7, loop: 6.6, exit: 0.8, bend: 1.15, dip: 0.1, back: 0.13, wipeY: 1.12, wipeGap: 0.04, wipeSpan: 0.15, knees: { side: 0.11, up: 0.69, ahead: 0.26 } };
export const WATER = { enter: 0.9, loop: 5.4, exit: 0.9, step: 0.22, y: 1.12, right: 0.12, sink: 0.012, droplets: 6, see: 0.1 };
export const PLANET_MOVE = { enter: 0.9, loop: 6.4, exit: 0.9, reach: 0.8, swipeY: 0.17, swipeX: 0.13, gap: 0.03, ringGap: 0.012, idleSpin: 0.25, pushSpin: 3.6, coastSpin: 2.4, table: 0.005 };
export const CONSOLE_MOVE = { enter: 0.6, loop: 8.0, exit: 0.8, gap: 0.33, dip: 0.05, lean: 1.05, bloom: 0.06, lampSide: 0.2 };
export const PLANTER_MOVE = { enter: 0.9, loop: 12.0, exit: 1.0, gap: 0.45, end: 0.4, step: 0.36, pourY: 0.9, pourAhead: 0.4, tilt: 0.75, lean: 0.55, dip: 0.07, drops: 12, fall: 0.45, leafLean: 1.0, leafDip: 0.2, leafY: 0.8 };
export const SCULPTURE_MOVE = { enter: 0.6, loop: 12.0, exit: 0.8, radius: 0.82, arcPoints: 24 };

function moveDef(id: string, item: string, spans: { enter: number; loop: number; exit: number }, frame: MoveDef["frame"], extra: Partial<MoveDef> = {}): MoveDef {
  return { id, group: "idle_time", item, held: null, enter: spans.enter, loop: spans.loop, exit: spans.exit, facing: "pose", frame, ...extra };
}

export const SETTLE_NEAR = 0.35;

export function settleTo(s: Spot, from: Frame | null) {
  const st = stand(s);
  if (!from || Math.hypot(from.x - st.x, from.y - st.y) <= SETTLE_NEAR) return { home: true, at: st };
  return { home: false, at: origin(from.x, from.y, from.heading) };
}

function framed(ctx: Ctx, phase: Phase, t: number, spans: { enter: number; exit: number }, loop: (s: Spot, t: number) => Frame, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return loop(s, t);
  const st = stand(s);
  const work = loop(s, 0);
  if (phase === "enter") return stepBetween(posed(st, t), work, spans.enter > 0 ? t / spans.enter : 1);
  const end = settleTo(s, info.from);
  const k = spans.exit > 0 ? t / spans.exit : 1;
  if (!end.home) return posed(end.at, t);
  return stepBetween(info.from ? posed(origin(info.from.x, info.from.y, info.from.heading), t) : work, posed(st, t), k);
}

function behindBack(f: Frame, w = 1): Frame {
  const B = BEHIND_BACK;
  f.hands.L = { p: body(f, [B.side, B.up, B.back]), w, elbow: [B.elbow[0], B.elbow[1], B.elbow[2]], wrist: [0.3, 0, -0.4] };
  f.hands.R = { p: body(f, [-B.side, B.up, B.back]), w, elbow: [-B.elbow[0], B.elbow[1], B.elbow[2]], wrist: [0.3, 0, 0.4] };
  return f;
}

function depth(s: Spot, from: { x: number; y: number; heading: number }, lz: number): number {
  const p = modelPoint(s, 0, lz);
  const f = forwardOf(from.heading);
  return (p.x - from.x) * f.x + (p.y - from.y) * f.y;
}

function dip(f: Frame, amount: number): Frame {
  f.body.hips = [f.body.hips[0], f.body.hips[1] - amount, f.body.hips[2]];
  return f;
}

function galleryLoop(s: Spot, t: number): Frame {
  const G = GALLERY;
  const home = stand(s);
  const back = ahead(home, -G.back);
  let f: Frame;
  if (t >= 2.1 && t < 3.0) f = stepBetween(posed(home, t), posed(back, t), (t - 2.1) / 0.9);
  else if (t >= 3.0 && t < 4.5) f = posed(back, t);
  else if (t >= 4.5 && t < 5.4) f = stepBetween(posed(back, t), posed(home, t), (t - 4.5) / 0.9);
  else f = posed(home, t);
  behindBack(f);
  const tilt = num(t, [
    [0, 0],
    [0.9, 0],
    [1.5, G.tilt],
    [2.1, G.tilt * 0.4],
    [3.2, -G.tilt],
    [4.4, -G.tilt],
    [5.4, 0],
    [G.loop, 0],
  ]);
  nudge(f.body, "head", 0, 0, tilt);
  nudge(f.body, "neck", 0, 0, tilt * 0.3);
  const side = num(t, [
    [0, 0],
    [1.0, 0.25],
    [2.0, 0.25],
    [3.4, -0.2],
    [4.4, -0.2],
    [5.4, 0],
    [G.loop, 0],
  ]);
  f.look = { p: s.model(side, PAINTING.y + 0.05, 0.02), w: G.lookW };
  return f;
}

export const gallery = moveDef("gallery", "gallery", GALLERY, (ctx, phase, t, info) => framed(ctx, phase, t, GALLERY, galleryLoop, info));

function onKnees(f: Frame, w: number): Frame {
  const K = SHOWCASE.knees;
  f.hands.L = { p: body(f, [K.side, K.up, K.ahead]), w, elbow: [0.7, -0.3, -0.6], wrist: [0.4, 0, 0] };
  f.hands.R = { p: body(f, [-K.side, K.up, K.ahead]), w, elbow: [-0.7, -0.3, -0.6], wrist: [0.4, 0, 0] };
  return f;
}

function showcaseLoop(s: Spot, t: number): Frame {
  const S = SHOWCASE;
  const home = stand(s);
  const bend = Math.max(bump(t, 0, 2.9, 1.3), bump(t, 4.8, S.loop, 1.0));
  const f = stepBetween(posed(home, t), posed(ahead(home, -S.back), t), bend);
  f.body = leanBody(f.body, S.bend * bend);
  dip(f, S.dip * bend);
  if (bend > 0.01) onKnees(f, bend);
  const front = s.place.d / 2 - 0.015 + S.wipeGap;
  const d = depth(s, home, front);
  const wipe = bump(t, 2.95, 4.75, 1.1);
  if (wipe > 0) {
    const u = (t - 2.95) / 1.8;
    const sweep = Math.sin(u * Math.PI * 4) * S.wipeSpan;
    const p = local(f, 0.12 + sweep, S.wipeY + 0.03 * Math.cos(u * Math.PI * 8), d);
    f.hands.R = { p, w: wipe, elbow: [-1, 0.1, 0.2], wrist: [0, 0, 1.0] };
  }
  const scan = Math.sin(t * 1.3) * 0.35;
  f.look = { p: s.model(scan, SHOWCASE_BASE + SHOWCASE_GLASS * 0.4, 0), w: 0.85 };
  return f;
}

export const showcase = moveDef("showcase", "showcase", SHOWCASE, (ctx, phase, t, info) => framed(ctx, phase, t, SHOWCASE, showcaseLoop, info));

function showcaseFx(live: Live) {
  const shine = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.2), fxMat("#ffffff", 0.6, 0.5));
  shine.name = "fx.shine";
  shine.position.set(0, SHOWCASE_BASE + SHOWCASE.wipeY - SHOWCASE_BASE + 0.0, live.place.d / 2 - 0.012);
  shine.position.y = SHOWCASE.wipeY;
  live.overlay.add(shine);
  return (st: FxState) => {
    const k = st.move === "showcase" && st.phase === "loop" ? Math.max(0, bump(st.t, 3.0, 6.0, 0.8)) : 0;
    fade(shine, 0.55 * k);
  };
}

function waterHome(s: Spot) {
  return ahead(stand(s), WATER.step);
}

function waterLoop(s: Spot, t: number): Frame {
  const W = WATER;
  const home = waterHome(s);
  const f = posed(home, t);
  const face = depth(s, home, 0.028 - W.sink);
  const reach = bump(t, 0.1, 2.9, 1.4);
  const sway = Math.sin(t * 2.4) * 0.03 * reach;
  const inWater = local(f, W.right + sway, W.y + sway * 0.5, face);
  const chest = local(f, W.right + 0.02, 1.12, 0.3);
  const shake = bump(t, 3.0, 4.5, 1.0);
  const flick = Math.sin(t * 34) * shake;
  const out = reach > 0 ? inWater : chest;
  const w = Math.max(reach, shake);
  const p = reach > 0 ? out : [chest[0], chest[1] + 0.03 * flick, chest[2]];
  f.hands.R = { p: [p[0], p[1], p[2]], w: Math.max(w, 0), elbow: [-0.6, -1, -0.2], wrist: [reach > 0 ? -0.2 : 0.2 * flick, 0, shake * 0.7 * flick] };
  f.body = leanBody(f.body, 0.25 * reach);
  f.look = { p: s.model(0, W.y, 0.03), w: 0.6 };
  return f;
}

export const waterWall = moveDef("water_wall", "water_wall", WATER, (ctx, phase, t, info) => framed(ctx, phase, t, WATER, waterLoop, info), {
  allow: [{ body: /^hand\.R$/, part: /^face\.water$/ }],
});

function waterFx(live: Live) {
  const sheet = fxMat("#e8fbff", 1.6, 0.85);
  sheet.side = THREE.DoubleSide;
  const parts = [-1, 1].map((sx) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.3), sheet);
    m.name = "fx.part";
    m.userData.side = sx;
    live.overlay.add(m);
    return m;
  });
  const drops = Array.from({ length: WATER.droplets }, (_, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), fxMat("#9fe6ff", 1.2, 0.9));
    m.name = "fx.drop";
    m.userData.i = i;
    live.overlay.add(m);
    return m;
  });
  const v = new THREE.Vector3();
  const sheets = ["panel.back", "face.water", "fx.streaks", "fx.pool"].map((n) => live.part(n) as THREE.Mesh | null).filter((m): m is THREE.Mesh => !!m).map((m) => {
    const mat = m.material as THREE.MeshStandardMaterial;
    return { mat, base: mat.opacity, transparent: mat.transparent };
  });
  return (st: FxState) => {
    const used = st.move === "water_wall" && st.phase !== "idle" ? 1 : 0;
    for (const sh of sheets) {
      sh.mat.transparent = sh.transparent || used > 0;
      sh.mat.opacity = used ? Math.min(sh.base, WATER.see) : sh.base;
      sh.mat.depthWrite = !sh.mat.transparent;
    }
    const on = st.move === "water_wall" && st.phase === "loop" && st.actor;
    const reach = on ? bump(st.t, 0.9, 2.9, 1.4) : 0;
    const shake = on ? bump(st.t, 3.0, 4.5, 1.0) : 0;
    live.root.updateMatrixWorld(true);
    if (on && st.actor) {
      v.copy(palmWorld(st.actor, "R"));
      live.overlay.worldToLocal(v);
    }
    for (const m of parts) {
      m.position.set(v.x + m.userData.side * (0.05 + 0.03 * reach), v.y - 0.17, 0.04);
      m.rotation.set(0, 0, m.userData.side * 0.35 * reach);
      fade(m, reach);
    }
    for (const m of drops) {
      const i = m.userData.i as number;
      const ph = ((st.t * 1.8 + i / WATER.droplets) % 1 + 1) % 1;
      m.position.set(v.x + (i - WATER.droplets / 2) * 0.012, v.y - 0.04 - ph * ph * 0.5, v.z + 0.02 * Math.sin(i));
      fade(m, shake * (1 - ph));
    }
  };
}

function planetHome(s: Spot) {
  const c = modelPoint(s, 0, 0);
  const st = stand(s);
  const h = towards(st, c);
  const f = forwardOf(h);
  return origin(c.x - f.x * PLANET_MOVE.reach, c.y - f.y * PLANET_MOVE.reach, h);
}

function surface(x: number, y: number, gap: number): Vec3 {
  const z = Math.sqrt(Math.max(0, PLANET.r * PLANET.r - x * x - y * y));
  const n = new THREE.Vector3(x, y, z).normalize().multiplyScalar(PLANET.r + gap);
  return [n.x, PLANET.y + n.y, n.z];
}

function planetLoop(s: Spot, t: number): Frame {
  const P = PLANET_MOVE;
  const home = planetHome(s);
  const f = posed(home, t);
  const swipe = bump(t, 0.2, 1.75, 0.6);
  const sweep = ramp(t, 0.9, 1.45);
  const sx = P.swipeX - 2 * P.swipeX * sweep;
  const onPlanet = s.model(...surface(sx, P.swipeY, P.gap));
  const touch = bump(t, 3.3, 4.6, 0.45);
  const ring = s.model(0.02, PLANET.y, PLANET.ring + P.ringGap + 0.05);
  if (swipe > 0) f.hands.R = { p: onPlanet, w: swipe, elbow: [-0.8, -1, -0.2], wrist: [0.4, 0, 0.3] };
  else if (touch > 0) f.hands.R = { p: ring, w: touch, elbow: [-0.8, -1, -0.2], wrist: [0.2, 0, 0] };
  f.body = leanBody(f.body, 0.2 * Math.max(swipe, touch));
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

export const planet = moveDef("planet", "planet_model", PLANET_MOVE, (ctx, phase, t, info) => framed(ctx, phase, t, PLANET_MOVE, planetLoop, info), {
  allow: [{ body: /^(hand|forearm)\.R$/, part: /^planet\.(body|spot|band|ring|ringline)$/ }],
});

function planetFx(live: Live) {
  const axis = live.part("planet.axis");
  if (axis) axis.rotation.order = "ZYX";
  return (st: FxState) => {
    if (!axis) return;
    const angle = st.move === "planet" && st.phase === "loop" ? planetAngle(st.t, st.cycle) : st.move === "planet" && st.phase === "exit" ? planetAngle(0, st.cycle + 1) + PLANET_MOVE.idleSpin * st.t : st.time * PLANET_MOVE.idleSpin;
    axis.rotation.set(0, angle, PLANET.tilt);
  };
}

function consoleSpots(s: Spot) {
  const C = CONSOLE_MOVE;
  const w = s.place.w;
  const z = s.place.d / 2 + C.gap;
  const vx = -w / 2 + 0.32;
  const lx = w / 2 - 0.3;
  const vase = modelPoint(s, vx, z);
  const lamp = modelPoint(s, lx - C.lampSide, z);
  const hv = towards(vase, modelPoint(s, vx, 0));
  return { vx, lx, vase: origin(vase.x, vase.y, hv), lamp: origin(lamp.x, lamp.y, hv) };
}

function consoleLoop(s: Spot, t: number): Frame {
  const C = CONSOLE_MOVE;
  const p = consoleSpots(s);
  const home = stand(s);
  let f: Frame;
  if (t < 1.2) f = travel(home, p.vase, t / 1.2, t);
  else if (t < 3.0) f = posed(p.vase, t);
  else if (t < 4.5) f = travel(p.vase, p.lamp, (t - 3.0) / 1.5, t);
  else if (t < 6.3) f = posed(p.lamp, t);
  else f = travel(p.lamp, home, (t - 6.3) / 1.4, t);
  const fix = bump(t, 1.2, 3.0, 0.9);
  if (fix > 0) {
    const nudgeX = Math.sin((t - 1.2) * 7) * 0.015;
    f.hands.R = { p: s.model(p.vx + C.bloom * 0.5 + nudgeX, CONSOLE_TOP + 0.46, 0.06), w: fix, elbow: [-0.8, -1, -0.2], wrist: [0.3, 0, 0.2] };
    f.look = { p: s.model(p.vx, CONSOLE_TOP + 0.4, 0), w: 0.8 };
  }
  const sw = bump(t, 4.5, 6.3, 1.2);
  if (sw > 0) {
    const press = Math.max(bump(t, 4.9, 5.25), bump(t, 5.6, 5.95));
    f.body = leanBody(f.body, C.lean * sw);
    dip(f, C.dip * sw);
    f.hands.R = { p: s.model(p.lx, CONSOLE_TOP + 0.085 - 0.012 * press, 0.1), w: sw, elbow: [-0.8, -1, -0.2], wrist: [0.5, 0, 0] };
    f.look = { p: s.model(p.lx, CONSOLE_TOP + 0.3, 0), w: 0.8 };
  }
  return f;
}

export const consoleMove = moveDef("console", "console", CONSOLE_MOVE, (ctx, phase, t, info) => framed(ctx, phase, t, CONSOLE_MOVE, consoleLoop, info), {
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
  const ex = w / 2 - P.end;
  const h = s.look;
  const a = modelPoint(s, -ex, z);
  const b = modelPoint(s, ex, z);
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

function planterLoop(s: Spot, t: number): Frame {
  const P = PLANTER_MOVE;
  const p = planterSpots(s);
  const home = stand(s);
  let f: Frame;
  if (t < 1.8) f = travel(home, p.left, t / 1.8, t);
  else if (t < 2.2) f = posed(p.left, t);
  else if (t < 7.8) f = sidestep(p.left, p.right, (t - 2.2) / 5.6, t);
  else if (t < 8.1) f = posed(p.right, t);
  else if (t < 9.8) f = travel(p.right, home, (t - 8.1) / 1.7, t);
  else f = posed(home, t);
  const pour = bump(t, 2.0, 8.0, 5.2);
  f.body = leanBody(f.body, P.lean * pour);
  dip(f, P.dip * pour);
  const carry = local(f, 0.2, 0.86, 0.12);
  const over = local(f, 0.12, P.pourY, P.pourAhead);
  f.hands.R = { p: [carry[0] + (over[0] - carry[0]) * pour, carry[1] + (over[1] - carry[1]) * pour, carry[2] + (over[2] - carry[2]) * pour], w: 1, elbow: [-0.9, -1, -0.1], wrist: [0, 0, 0] };
  canHeld(f, P.tilt * pour);
  const leaf = bump(t, 9.9, 11.7, 0.8);
  if (leaf > 0) {
    f.body = leanBody(f.body, P.leafLean * leaf);
    dip(f, P.leafDip * leaf);
    const sway = Math.sin((t - 9.9) * 6) * 0.02;
    f.hands.L = { p: local(f, -0.1 + sway, P.leafY, depth(s, stand(s), s.place.d / 2 - 0.04)), w: leaf, elbow: [0.8, -1, -0.2], wrist: [0.4, 0, -0.2] };
  }
  f.look = { p: s.model(0, PLANTER_HEIGHT + 0.1, 0), w: 0.6 };
  if (t < 1.8 || (t > 8.1 && t < 9.8)) f.look = null;
  return f;
}

export const planter = moveDef("planter", "planter", PLANTER_MOVE, (ctx, phase, t, info) => {
  const f = framed(ctx, phase, t, PLANTER_MOVE, planterLoop, info);
  if (phase === "enter") f.held = [held("watering_can", "R", smooth(t / PLANTER_MOVE.enter))];
  if (phase === "exit") f.held = [held("watering_can", "R", 1 - smooth(t / PLANTER_MOVE.exit))];
  return f;
}, { facing: "free", held: "watering_can", allow: [{ body: /^hand\.L$/, part: /^plant/ }] });

function planterFx(live: Live) {
  const drops = Array.from({ length: PLANTER_MOVE.drops }, (_, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), fxMat("#6fd0ff", 1.8, 0.95));
    m.scale.set(1, 2.6, 1);
    m.name = "fx.drop";
    m.userData.i = i;
    live.overlay.add(m);
    return m;
  });
  const spout = new THREE.Vector3();
  return (st: FxState) => {
    const can = st.actor?.held.find((h) => h.kind === "watering_can");
    const pour = st.move === "planter" && st.phase === "loop" ? bump(st.t, 2.3, 7.9, 5.2) : 0;
    live.root.updateMatrixWorld(true);
    if (st.actor && can) {
      spout.set(...CAN.spout).applyMatrix4(heldMatrix(st.actor, can));
      live.overlay.worldToLocal(spout);
    }
    for (const m of drops) {
      const i = m.userData.i as number;
      const ph = ((st.t * 2.2 + i / PLANTER_MOVE.drops) % 1 + 1) % 1;
      const fall = Math.max(0, spout.y - PLANTER_HEIGHT);
      m.position.set(spout.x + 0.01 * Math.sin(i * 2.1), spout.y - ph * fall, spout.z + ph * 0.05);
      fade(m, pour > 0.5 && can ? 1 - ph * 0.6 : 0);
    }
  };
}

function arc(s: Spot, from: number, to: number): { x: number; y: number }[] {
  const c = modelPoint(s, 0, 0);
  const r = SCULPTURE_MOVE.radius;
  const n = SCULPTURE_MOVE.arcPoints;
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    out.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
  }
  return out;
}

function sculptureFrames(s: Spot) {
  const c = modelPoint(s, 0, 0);
  const st = stand(s);
  const a0 = Math.atan2(st.y - c.y, st.x - c.x);
  const r = SCULPTURE_MOVE.radius;
  const home = origin(c.x + Math.cos(a0) * r, c.y + Math.sin(a0) * r, towards({ x: c.x + Math.cos(a0) * r, y: c.y + Math.sin(a0) * r }, c));
  const dir = sculptureSide(s, a0);
  const a1 = a0 + Math.PI * dir;
  const far = { x: c.x + Math.cos(a1) * r, y: c.y + Math.sin(a1) * r };
  return { c, a0, a1, home, far: origin(far.x, far.y, towards(far, c)) };
}

function sculptureSide(s: Spot, a0: number): number {
  const c = modelPoint(s, 0, 0);
  const g = houseGrid();
  const free = (d: number) => {
    let n = 0;
    for (let i = 1; i < SCULPTURE_MOVE.arcPoints; i++) {
      const a = a0 + (Math.PI * d * i) / SCULPTURE_MOVE.arcPoints;
      if (isFree(g, { x: c.x + Math.cos(a) * SCULPTURE_MOVE.radius, y: c.y + Math.sin(a) * SCULPTURE_MOVE.radius })) n++;
    }
    return n;
  };
  return free(1) >= free(-1) ? 1 : -1;
}

function imitate(f: Frame, k: number): Frame {
  const up = vec(k, [
    [0, [-0.21, 0.86, 0.04]],
    [0.55, [-0.42, 1.48, 0.22]],
    [1, [-0.38, 1.94, 0.04]],
  ]);
  f.hands.R = { p: body(f, up), w: Math.min(1, k * 5), elbow: [-1, -0.4, 0], wrist: [-0.2 * k, 0, 0.3 * k] };
  f.hands.L = { p: body(f, [0.25, 0.98, 0.16]), w: k, elbow: [1, -0.6, -0.3], wrist: [0.6, 0, -0.3] };
  nudge(f.body, "chest", 0, 0, 0.07 * k);
  nudge(f.body, "head", 0.05 * k, 0, -0.08 * k);
  f.body.hips = [f.body.hips[0] + 0.03 * k, f.body.hips[1] - 0.01 * k, f.body.hips[2]];
  const fr = f.feet.R;
  if (fr) {
    fr.p = [fr.p[0] - 0.05 * k, fr.p[1], fr.p[2] + 0.12 * k];
    fr.yaw = -0.3 * k;
  }
  return f;
}

function sculptureLoop(s: Spot, t: number): Frame {
  const g = sculptureFrames(s);
  const out = arc(s, g.a0, g.a1);
  const back = [...out].reverse();
  let f: Frame;
  if (t < 3.8) f = travel(g.home, g.far, t / 3.8, t, out.slice(1, -1));
  else if (t < 5.2) f = posed(g.far, t);
  else if (t < 9.0) f = travel(g.far, g.home, (t - 5.2) / 3.8, t, back.slice(1, -1));
  else f = posed(g.home, t);
  const clasp = bump(t, 3.7, 5.3, 0.9);
  if (clasp > 0) behindBack(f, clasp);
  const pose = bump(t, 9.0, 11.8, 1.6);
  if (pose > 0) imitate(f, pose);
  const statue = s.model(0, 1.55, 0);
  f.look = { p: statue, w: t < 0.6 || (t > 3.4 && t < 5.6) || t > 8.6 ? 0.8 : 0.3 };
  return f;
}

export const sculpture = moveDef(
  "sculpture",
  "sculpture",
  SCULPTURE_MOVE,
  (ctx, phase, t, info) => {
    const s = spotOf(ctx);
    if (phase === "loop") return sculptureLoop(s, t);
    if (phase === "enter") return stepBetween(posed(stand(s), t), sculptureLoop(s, 0), t / SCULPTURE_MOVE.enter);
    const end = settleTo(s, info.from);
    if (!end.home) return posed(end.at, t);
    return stepBetween(info.from ? posed(origin(info.from.x, info.from.y, info.from.heading), t) : sculptureLoop(s, 0), posed(sculptureFrames(s).home, t), t / SCULPTURE_MOVE.exit);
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

